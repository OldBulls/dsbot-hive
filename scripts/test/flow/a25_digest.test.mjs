import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { mergeConfig } from '../../lib/flow/store.mjs';
import { computePlan, planDigestOf, planDigestPayload, snapshotIdOf, balanceSnapshotOf } from '../../lib/flow/plan.mjs';
import { canonicalJsonString, canonicalizeJsonValue, sha256Canonical, sha256Text } from '../../lib/flow/canonical.mjs';
import { mkJob, PROJECT } from './helpers.mjs';

const BAL = { capturedAt: '2026-12-24T20:01:40+08:00', total: 10050, dailyRemaining: 50, monthlyRemaining: 10000, monthlyResetAt: '2027-01-17T22:10:00+08:00', planTier: 'ultra' };
const CYCLE = { cycleId: 'cycle:2027-01-17T22:10:00+08:00', cycleStartAt: '2026-12-17T22:10:00+08:00', cycleEndAt: '2027-01-17T22:10:00+08:00', monthlyBudgetCredits: 0 };

function planWith(jobs, { balance = BAL, config = mergeConfig({}), cycle = CYCLE } = {}) {
  return computePlan({ project: PROJECT, jobsDoc: { project: PROJECT, aspect: '16:9', jobs }, config, balance, cycle, monthlySpent: 0, hasPending: false });
}

test('A31 canonical：代理对键 fixture 区分 UTF-16 码元序与码点序', () => {
  const v = { '😀': 1, '\uFFFD': 2 };
  const utf16 = Object.keys(v).sort();
  const codepoint = Object.keys(v).sort((a, b) => a.codePointAt(0) - b.codePointAt(0));
  assert.deepEqual(utf16, ['😀', '\uFFFD']);
  assert.deepEqual(codepoint, ['\uFFFD', '😀']);
  assert.notDeepEqual(utf16, codepoint);

  // 固定向量（与 official-assets.mjs 的 canonicalizeJsonValue 同实现）
  assert.equal(canonicalJsonString(v), '{"😀":1,"\uFFFD":2}');
  assert.equal(sha256Canonical(v), 'fd8b688bfa8b71822975ab3519e20b09e43b67d382a9f32831bfa384df21a82d');
  assert.equal(planDigestOf({ pricingVersion: 'x', jobIds: [], totalEstimate: 0, jobs: [] }).startsWith('sha256:'), true);
});

test('A31 canonical 与 official-assets 同实现：同一输入同一 sha', async () => {
  const offPath = path.join(process.env.DIRECTOR_CUT_STUDIO_DIR || path.join(os.homedir(), '.agents', 'skills', 'director-cut-studio'), 'scripts', 'lib', 'official-assets.mjs');
  if (!fs.existsSync(offPath)) return;
  const mod = await import(pathToFileURL(offPath).href);
  const v = { '😀': 1, '\uFFFD': 2, list: [1, { b: 2, a: 1 }], z: null };
  assert.equal(canonicalJsonString(v), mod.canonicalJsonString(v));
  assert.equal(sha256Canonical(v), mod.canonicalJsonSha256FromObject(v));
  assert.deepEqual(canonicalizeJsonValue(v), mod.canonicalizeJsonValue(v));
});

test('A25 snapshotId = sha256(canonical(balanceSnapshot))，快照内不含 snapshotId', () => {
  const snap = balanceSnapshotOf(BAL);
  assert.equal('snapshotId' in snap, false);
  assert.equal(snapshotIdOf(snap), sha256Canonical(snap));
  assert.equal(snapshotIdOf(snap), snapshotIdOf(balanceSnapshotOf(BAL)));
  assert.equal(snapshotIdOf(snap).length, 64);
});

test('A26 planDigest 覆盖字段与不含字段', () => {
  const p = planWith([mkJob({ jobId: 'e030' })]);
  const payload = planDigestPayload(p);
  assert.deepEqual(Object.keys(payload).sort(), ['jobIds', 'jobs', 'pricingVersion', 'totalEstimate']);
  const keys = Object.keys(payload.jobs[0]).sort();
  assert.deepEqual(keys, ['allow360p', 'attempt', 'choice', 'downgrades', 'estimate', 'jobId', 'match', 'minDurationS', 'needClass', 'priority', 'promptSha256', 'retryOf', 'search', 'useMonthly'].sort());
  for (const banned of ['balanceSnapshot', 'snapshotId', 'liveBalance', 'uiReadout', 'cycle', 'funding', 'planId', 'createdAt']) {
    assert.equal(JSON.stringify(payload).includes(`"${banned}"`), false, banned);
  }
  assert.equal(p.planDigest, planDigestOf(p));
  assert.match(p.planDigest, /^sha256:[0-9a-f]{64}$/);
});

test('A26 改 prompt → promptSha256 变 → digest 变', () => {
  const j1 = mkJob({ jobId: 'e030' });
  const p1 = planWith([j1]);
  const j2 = { ...j1, prompt: j1.prompt + ' Slight push in.', promptSha256: sha256Text(j1.prompt + ' Slight push in.') };
  const p2 = planWith([j2]);
  assert.notEqual(p1.planDigest, p2.planDigest);
});

test('A26 改 aspect → digest 变', () => {
  const j1 = mkJob({ jobId: 'e030' });
  const p1 = planWith([j1]);
  const p2 = planWith([{ ...j1, aspect: '9:16' }]);
  assert.notEqual(p1.planDigest, p2.planDigest);
  assert.equal(p2.jobs[0].choice.aspect, '9:16');
});

test('A26 改 match / needClass / search → digest 变', () => {
  const j1 = mkJob({ jobId: 'e030' });
  const p1 = planWith([j1]);
  assert.notEqual(p1.planDigest, planWith([{ ...j1, match: 'MT.METAPHOR' }]).planDigest);
  assert.notEqual(p1.planDigest, planWith([{ ...j1, needClass: 'NEED.MOOD' }]).planDigest);
  assert.notEqual(p1.planDigest, planWith([{ ...j1, search: ['a', 'b', 'c'] }]).planDigest);
});

test('A26 余额变化（choice/estimate 不变）不改 digest；funding 不进 digest', () => {
  const j1 = mkJob({ jobId: 'e030' });
  const p1 = planWith([j1], { balance: BAL });
  const p2 = planWith([j1], { balance: { ...BAL, total: 10045, dailyRemaining: 45, monthlyRemaining: 10000 } });
  assert.equal(p1.jobs[0].choice.resolution, '720p');
  assert.equal(p1.jobs[0].estimate, 24);
  assert.equal(p2.jobs[0].estimate, 24);
  assert.equal(p1.planDigest, p2.planDigest);
  assert.equal(JSON.stringify(planDigestPayload(p1)).includes('funding'), false);
});

test('A25 approve 前 preflight 更新 snapshot → snapshotId 变；approve 后只写 liveBalance → snapshotId 不变', async () => {
  const { applyPreflight } = await import('../../lib/flow/preflight.mjs');
  const config = mergeConfig({});
  const p = planWith([mkJob({ jobId: 'e030' })]);
  const live = { ...BAL, capturedAt: '2026-12-24T20:05:00+08:00', total: 10050 };
  const uiReadout = { capturedAt: live.capturedAt, items: [{ jobId: 'e030', text: 'Generating will use 24 credits', credits: 24, matchesEstimate: true }] };
  const r1 = applyPreflight({ plan: p, live, uiReadout, config, cycle: CYCLE, monthlySpent: 0, hasPending: false, approval: null });
  assert.equal(r1.error, undefined);
  assert.notEqual(r1.plan.snapshotId, p.snapshotId);
  assert.equal(r1.plan.snapshotId, snapshotIdOf(r1.plan.balanceSnapshot));
  assert.equal(r1.plan.balanceSnapshot.capturedAt, live.capturedAt);
  assert.equal(r1.plan.liveBalance.capturedAt, live.capturedAt);
  assert.equal(r1.plan.uiReadout.capturedAt, live.capturedAt);

  const approval = { state: 'active', startingBalance: { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 }, spentCredits: 0, allowMonthly: false, snapshotId: r1.plan.snapshotId, planDigest: r1.plan.planDigest };
  const live2 = { ...live, capturedAt: '2026-12-24T20:06:00+08:00' };
  const r2 = applyPreflight({ plan: r1.plan, live: live2, uiReadout: { ...uiReadout, capturedAt: live2.capturedAt }, config, cycle: CYCLE, monthlySpent: 0, hasPending: false, approval });
  assert.equal(r2.error, undefined);
  assert.equal(r2.plan.snapshotId, r1.plan.snapshotId);
  assert.equal(r2.plan.snapshotId, approval.snapshotId);
  assert.equal(r2.plan.liveBalance.capturedAt, live2.capturedAt);
  assert.equal(r2.plan.balanceSnapshot.capturedAt, live.capturedAt);
});
