import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeConfig } from '../../lib/flow/store.mjs';
import { computePlan } from '../../lib/flow/plan.mjs';
import { applyPreflight } from '../../lib/flow/preflight.mjs';
import { mkJob, PROJECT } from './helpers.mjs';

const RESET = '2027-01-17T22:10:00+08:00';
const cycle = (b = 0) => ({ cycleId: `cycle:${RESET}`, cycleStartAt: '2026-12-17T22:10:00+08:00', cycleEndAt: RESET, monthlyBudgetCredits: b });
const bal = (daily, monthly) => ({ capturedAt: '2026-12-24T20:01:40+08:00', total: daily + monthly, dailyRemaining: daily, monthlyRemaining: monthly, monthlyResetAt: RESET, planTier: 'ultra' });
const live = (daily, monthly, capturedAt = '2026-12-24T20:05:00+08:00') => ({ capturedAt, total: daily + monthly, dailyRemaining: daily, monthlyRemaining: monthly, monthlyResetAt: RESET, planTier: 'ultra' });

function mkPlan(jobs, { balance = bal(50, 10000), config = mergeConfig({}), cyc = cycle(0) } = {}) {
  return computePlan({ project: PROJECT, jobsDoc: { project: PROJECT, aspect: '16:9', jobs }, config, balance, cycle: cyc, monthlySpent: 0, hasPending: false });
}
const readout = (p) => ({ capturedAt: p.createdAt, items: p.jobs.filter((j) => j.decision === 'ok').map((j) => ({ jobId: j.jobId, text: `Generating will use ${j.estimate} credits`, credits: j.estimate, matchesEstimate: true })) });

test('A30 ① approve 前：daily 变 4 → 重跑 ladder → 360p 4s → 新 digest', () => {
  const p = mkPlan([mkJob({ jobId: 'e030' })]);
  assert.equal(p.jobs[0].estimate, 24);
  const r = applyPreflight({ plan: p, live: live(4, 0), uiReadout: readout(p), config: mergeConfig({}), cycle: cycle(0), monthlySpent: 0, hasPending: false, approval: null });
  assert.equal(r.error, undefined);
  assert.equal(r.plan.jobs[0].choice.resolution, '360p');
  assert.equal(r.plan.jobs[0].choice.durationS, 4);
  assert.equal(r.plan.jobs[0].estimate, 4);
  assert.notEqual(r.plan.planDigest, p.planDigest);
  assert.equal(r.plan.balanceSnapshot.total, 4);
});

test('A30 ① approve 前：daily 变 2 且 allowMonthly=false → FLOW_CREDITS_INSUFFICIENT', () => {
  const p = mkPlan([mkJob({ jobId: 'e030' })]);
  const r = applyPreflight({ plan: p, live: live(2, 0), uiReadout: readout(p), config: mergeConfig({}), cycle: cycle(0), monthlySpent: 0, hasPending: false, approval: null });
  assert.equal(r.error, 'FLOW_CREDITS_INSUFFICIENT');
  assert.equal(r.plan.verdict, 'deferred');
});

test('A30 ② approve 后 total 减少 → FLOW_BALANCE_DRIFT（不是回 G1）', () => {
  const p = mkPlan([mkJob({ jobId: 'e030' })]);
  const approval = { state: 'active', startingBalance: { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 }, spentCredits: 0, allowMonthly: false, snapshotId: p.snapshotId, planDigest: p.planDigest };
  const r = applyPreflight({ plan: p, live: live(4, 10000), uiReadout: readout(p), config: mergeConfig({}), cycle: cycle(0), monthlySpent: 0, hasPending: false, approval });
  assert.equal(r.error, 'FLOW_BALANCE_DRIFT');
});

test('A30 ③ approve 后 total 不减少、choice 变 → 回 G1 新 digest → FLOW_APPROVAL_EXPIRED', () => {
  const p = mkPlan([mkJob({ jobId: 'e030' })]);
  const approval = { state: 'active', startingBalance: { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 }, spentCredits: 0, allowMonthly: false, snapshotId: p.snapshotId, planDigest: p.planDigest };
  const r = applyPreflight({ plan: p, live: live(20, 10030), uiReadout: readout(p), config: mergeConfig({}), cycle: cycle(0), monthlySpent: 0, hasPending: false, approval });
  assert.equal(r.error, 'FLOW_APPROVAL_EXPIRED');
  assert.equal(r.plan.verdict, 'needs_replan');
});

test('A30 ④ funding-only（total ↑ daily 刷新）：digest / snapshotId 不变 → 旧 approval 仍有效 → 走 daily', () => {
  const config = mergeConfig({});
  config.budget.monthlyAllow = true;
  config.budget.monthlyBudgetCredits = 1000;
  const cyc = cycle(1000);
  const p = mkPlan([mkJob({ jobId: 'e033', priority: 'hero', allow360p: false })], { balance: bal(0, 10000), config, cyc });
  assert.deepEqual(p.jobs[0].funding, { daily: 0, monthly: 24 });
  const approval = { state: 'active', startingBalance: { total: 10000, dailyRemaining: 0, monthlyRemaining: 10000 }, spentCredits: 0, allowMonthly: true, snapshotId: p.snapshotId, planDigest: p.planDigest };
  const r = applyPreflight({ plan: p, live: live(50, 10000), uiReadout: readout(p), config, cycle: cyc, monthlySpent: 0, hasPending: false, approval });
  assert.equal(r.error, undefined);
  assert.deepEqual(r.plan.jobs[0].funding, { daily: 24, monthly: 0 });
  assert.equal(r.plan.planDigest, p.planDigest);
  assert.equal(r.plan.snapshotId, p.snapshotId);
  assert.equal(r.plan.snapshotId, approval.snapshotId);
  assert.equal(r.plan.jobs[0].choice.resolution, '720p');
});

test('A30 ④ allowMonthly=false 且 preflight 后 funding.monthly>0 → FLOW_MONTHLY_NOT_AUTHORIZED', () => {
  const config = mergeConfig({});
  config.budget.monthlyAllow = true;
  config.budget.monthlyBudgetCredits = 1000;
  const cyc = cycle(1000);
  // approve 时 daily 50 → funding daily 24
  const p = mkPlan([mkJob({ jobId: 'e033', priority: 'hero', allow360p: false })], { balance: bal(50, 10000), config, cyc });
  assert.deepEqual(p.jobs[0].funding, { daily: 24, monthly: 0 });
  const approval = { state: 'active', startingBalance: { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 }, spentCredits: 0, allowMonthly: false, snapshotId: p.snapshotId, planDigest: p.planDigest };
  // live: daily 0 monthly 10050 → total 不变（不 drift）→ 第 1 轮失败 → hero 第 2 轮 → funding monthly 24
  const r = applyPreflight({ plan: p, live: live(0, 10050), uiReadout: readout(p), config, cycle: cyc, monthlySpent: 0, hasPending: false, approval });
  assert.equal(r.error, 'FLOW_MONTHLY_NOT_AUTHORIZED');
});

test('A30 UI 报价 ≠ 估算 → FLOW_PRICE_MISMATCH', () => {
  const p = mkPlan([mkJob({ jobId: 'e030' })]);
  const bad = readout(p);
  bad.items[0].credits = 25;
  bad.items[0].matchesEstimate = false;
  const r = applyPreflight({ plan: p, live: live(50, 10000), uiReadout: bad, config: mergeConfig({}), cycle: cycle(0), monthlySpent: 0, hasPending: false, approval: null });
  assert.equal(r.error, 'FLOW_PRICE_MISMATCH');
});
