import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildJobs } from '../../lib/flow/jobs.mjs';
import { runFlowPlan } from '../../lib/flow/plan.mjs';
import { applyPreflight } from '../../lib/flow/preflight.mjs';
import { createApproval, readApproval } from '../../lib/flow/approval.mjs';
import { runFlowRun } from '../../lib/flow/run.mjs';
import { runQc } from '../../lib/flow/qc.mjs';
import { readLedger, monthlySpentForCycle } from '../../lib/flow/ledger.mjs';
import { readSources } from '../../lib/flow/sources.mjs';
import { readJson, writeJson, mergeConfig } from '../../lib/flow/store.mjs';
import { sha256File } from '../../lib/flow/canonical.mjs';
import { newHome, seedBalance, seedCycle, makeMockUi, PROJECT, FLOW_DIR } from './helpers.mjs';

const DCS_DIR = process.env.DIRECTOR_CUT_STUDIO_DIR || path.join(os.homedir(), '.agents', 'skills', 'director-cut-studio');
const GATE = path.join(DCS_DIR, 'scripts', 'component-gate.mjs');
const CATALOG = path.join(DCS_DIR, 'assets', 'mechanisms', 'catalog.json');

function ev(id, over = {}) {
  return {
    id, t: 0, end: 8, content: [], why: '泛指场景空镜',
    asset: {
      make: 'MK.AIV', match: 'MT.SCENE', producible: 'PR.GEN',
      search: ['rainy street b-roll', 'crosswalk night'],
      flow: {
        slug: 'rainy-crosswalk', prompt: 'A lone commuter walks through a rainy city crosswalk at dusk, slow dolly-in.',
        durationS: 8, priority: 'normal', allow360p: true, minDurationS: 4, needClass: 'NEED.NONE',
        useMonthly: false, attempt: 1, retryOf: null,
      },
      ...(over.asset || {}),
    },
    ...(over.content ? { content: over.content } : {}),
  };
}

test('A23 端到端干跑（mock UI）：plan.resolved → jobs build → plan → preflight → approve → run → qc → storyboard gate', async () => {
  const { root, home } = newHome();
  seedBalance(home, { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 });
  seedCycle(home, { monthlyBudgetCredits: 0 });
  const projDir = path.join(root, PROJECT);
  fs.mkdirSync(projDir, { recursive: true });
  fs.writeFileSync(path.join(projDir, 'plan.resolved.json'), JSON.stringify({
    events: [ev('e030'), ev('e040', { content: ['GFX.CHART'] })],
  }, null, 2));

  const jobsDoc = buildJobs({ home, project: PROJECT });
  assert.equal(jobsDoc.jobs.length, 2);
  assert.equal(jobsDoc.jobs[0].eligible, true);
  assert.equal(jobsDoc.jobs[1].eligible, false);
  assert.equal(jobsDoc.jobs[1].ineligibleReason, 'FLOW_SHOT_NOT_ELIGIBLE');

  const plan = runFlowPlan({ home, project: PROJECT });
  assert.equal(plan.verdict, 'awaiting_approval');
  assert.equal(plan.totalEstimate, 24);
  assert.equal(plan.jobs.length, 1);

  const config = readJson(path.join(home, 'config.json'));
  const cycle = readJson(path.join(home, 'cycle.json'));
  const live = readJson(path.join(home, 'balance.json'));
  const uiReadout = { capturedAt: live.capturedAt, items: [{ jobId: 'e030', text: 'Generating will use 24 credits', credits: 24, matchesEstimate: true }] };
  const pf = applyPreflight({ plan, live: { ...live, capturedAt: '2026-12-24T20:05:00+08:00' }, uiReadout, config, cycle, monthlySpent: 0, hasPending: false, approval: null });
  assert.equal(pf.error, undefined);
  writeJson(path.join(projDir, 'flow', 'flow-plan.json'), pf.plan);

  const approval = createApproval({ home, plan: pf.plan, maxCredits: 24, by: 'tester', allowMonthly: false, config });
  const ui = makeMockUi({ home, project: PROJECT, balance: { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 } });
  const run = await runFlowRun({ home, project: PROJECT, planId: pf.plan.planId, execute: true, ui });
  assert.equal(run.state, 'done');
  assert.equal(readApproval(home, approval.approvalId).state, 'consumed');

  const src = readSources(home, PROJECT);
  assert.equal(src.assets.length, 1);
  const a = src.assets[0];
  assert.equal(a.usable, false);
  assert.equal(a.audio, 'muted');
  assert.equal(a.aiGenerated, true);
  assert.equal(a.license, 'google-flow-output');
  assert.equal(a.credits, 24);
  assert.equal(a.creditsTotal, 24);
  assert.equal(a.flowProjectId, 'proj-e030');
  assert.equal(a.outputIndex, 1);
  assert.equal(a.attempt, 1);
  assert.ok(a.width > 0 && a.height > 0 && a.fps > 0);

  runQc({ home, project: PROJECT, assetId: a.id });
  runQc({ home, project: PROJECT, assetId: a.id, crop: 'auto' });
  runQc({ home, project: PROJECT, assetId: a.id, verdict: 'pass', reviewedBy: 'tester' });
  const src2 = readSources(home, PROJECT);
  assert.equal(src2.assets[0].usable, true);
  assert.equal(src2.assets[0].qc.verdict, 'pass');

  const ledger = readLedger(home);
  assert.deepEqual([...new Set(ledger.map((e) => e.kind))].sort(), ['charge', 'generate_clicked', 'pending']);
  assert.equal(monthlySpentForCycle(ledger, cycle.cycleId), 0);

  // storyboard manifest（含 1 条 Flow 段）→ component-gate plan / keyframes 都 exit 0
  const kfRel = `flow/qc/${a.id}/frames/f01.png`;
  const manifest = {
    schemaVersion: 1,
    project_id: 'a23-e2e',
    structure_id: 'myth-vs-truth-split',
    aspect_ratio: '16:9',
    audio_master: { duration_sec: 8, script_segments: [{ id: 'S03', start_s: 0, end_s: 8, text: '雨夜路口行人撑伞走过斑马线。' }] },
    segments: [{
      id: 'SEG03', script_segment_id: 'S03', start_s: 0, end_s: 8,
      visual_route: 'optional_gen_media', beat_id: 'common-trap-expose',
      visible_action: '雨夜路口行人撑伞走过斑马线，镜头缓慢推近',
      source_file: `flow/${a.file}`, audio: 'muted',
      flow: { jobId: a.jobId, attempt: a.attempt, outputIndex: a.outputIndex, assetId: a.id, approvalId: approval.approvalId, muted: true },
      keyframe: { path: kfRel, sha256: sha256File(path.join(projDir, kfRel)), human_reviewed: false },
    }],
  };
  fs.writeFileSync(path.join(projDir, 'storyboard-manifest.json'), JSON.stringify(manifest, null, 2));
  if (fs.existsSync(GATE) && fs.existsSync(CATALOG)) {
    for (const stage of ['plan', 'keyframes']) {
      const r = spawnSync(process.execPath, [GATE, 'check', '--manifest', path.join(projDir, 'storyboard-manifest.json'), '--catalog', CATALOG, '--mode', 'legacy-knowledge', '--stage', stage, '--json'], { encoding: 'utf8' });
      assert.equal(r.status, 0, `${stage}: ${r.stdout.slice(0, 500)} ${r.stderr}`);
    }
  } else {
    assert.equal(manifest.segments[0].visual_route, 'optional_gen_media');
    assert.equal(manifest.segments[0].flow.muted, true);
  }
});
