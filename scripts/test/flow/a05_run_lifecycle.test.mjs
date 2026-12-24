import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { mergeConfig, readJson, writeJson } from '../../lib/flow/store.mjs';
import { createApproval, readApproval } from '../../lib/flow/approval.mjs';
import { runFlowRun } from '../../lib/flow/run.mjs';
import { readLedger } from '../../lib/flow/ledger.mjs';
import { readSources } from '../../lib/flow/sources.mjs';
import { newHome, seedBalance, seedCycle, seedJobs, seedPlan, mkJob, makeMockUi, PROJECT } from './helpers.mjs';

function setup({ jobs, balance = { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 }, config = {}, cycle = { monthlyBudgetCredits: 0 } } = {}) {
  const { root, home } = newHome({ config });
  seedBalance(home, balance);
  seedCycle(home, cycle);
  const jj = jobs || [mkJob({ jobId: 'e030', durationS: 8 }), mkJob({ jobId: 'e031', durationS: 6, slug: 'subway-crowd' }), mkJob({ jobId: 'e032', durationS: 8, slug: 'desk-night' })];
  seedJobs(home, PROJECT, jj);
  const plan = seedPlan(home, PROJECT, jj);
  return { root, home, plan, config: readJson(path.join(home, 'config.json')) };
}

test('A5 一个 approval 三个 job 全跑完；job1 charge 后 digest 不变 → job2 继续；consumedAt 只在整 run 结束写一次', async () => {
  const { home, plan, config } = setup();
  assert.equal(plan.jobs[0].estimate, 24);
  assert.equal(plan.jobs[1].estimate, 18);
  assert.equal(plan.jobs[2].estimate, 8);
  assert.equal(plan.totalEstimate, 50);
  assert.equal(plan.jobs[2].choice.resolution, '360p');

  const approval = createApproval({ home, plan, maxCredits: 50, by: 'tester', allowMonthly: false, config });
  assert.equal(approval.state, 'active');
  let digestAfterJob1 = null;
  const ui = makeMockUi({
    home, project: PROJECT, balance: { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 },
    onPrepare: (ctx) => {
      if (ctx.job.jobId === 'e031') {
        digestAfterJob1 = readJson(path.join(path.dirname(home), PROJECT, 'flow', 'flow-plan.json')).planDigest;
        const ap = readApproval(home, approval.approvalId);
        assert.equal(ap.state, 'in_progress');
        assert.equal(ap.consumedAt, null);
      }
    },
  });
  const res = await runFlowRun({ home, project: PROJECT, planId: plan.planId, execute: true, ui });
  assert.equal(res.state, 'done');
  const after = readJson(path.join(path.dirname(home), PROJECT, 'flow', 'flow-plan.json'));
  assert.equal(after.planDigest, plan.planDigest);
  assert.equal(digestAfterJob1, plan.planDigest);
  const ap = readApproval(home, approval.approvalId);
  assert.equal(ap.state, 'consumed');
  assert.equal(ap.spentCredits, 50);
  assert.ok(ap.consumedAt);
  assert.equal(ap.consumedRunId, res.runId);
  const ledger = readLedger(home);
  assert.deepEqual(ledger.filter((e) => e.kind === 'charge').map((e) => e.credits), [24, 18, 8]);
  assert.equal(ledger.filter((e) => e.kind === 'generate_clicked').length, 3);
  assert.equal(ledger.filter((e) => e.kind === 'pending').length, 3);
  const src = readSources(home, PROJECT);
  assert.equal(src.assets.length, 3);
  assert.deepEqual(src.assets.map((a) => a.outputIndex), [1, 1, 1]);
  assert.ok(src.assets.every((a) => a.usable === false && a.qc.verdict === 'pending'));
});

test('A5 过期 → 拒新开跑（FLOW_APPROVAL_EXPIRED）；不打开浏览器', async () => {
  const { home, plan, config } = setup();
  const approval = createApproval({ home, plan, maxCredits: 50, by: 'tester', allowMonthly: false, config });
  approval.expiresAt = '2020-01-01T00:00:00+08:00';
  writeJson(path.join(home, 'approvals', `${approval.approvalId}.json`), approval);
  let uiCalled = false;
  const ui = { readBalance: async () => { uiCalled = true; throw new Error('不应调用'); } };
  await assert.rejects(() => runFlowRun({ home, project: PROJECT, planId: plan.planId, execute: true, ui }), (e) => e.code === 'FLOW_APPROVAL_EXPIRED');
  assert.equal(uiCalled, false);
});

test('A5 run 前外部扣费（live < starting − spent）→ FLOW_BALANCE_DRIFT', async () => {
  const { home, plan, config } = setup();
  const approval = createApproval({ home, plan, maxCredits: 50, by: 'tester', allowMonthly: false, config });
  const ui = makeMockUi({ home, project: PROJECT, balance: { total: 10000, dailyRemaining: 0, monthlyRemaining: 10000 } });
  await assert.rejects(() => runFlowRun({ home, project: PROJECT, planId: plan.planId, execute: true, ui }), (e) => e.code === 'FLOW_BALANCE_DRIFT');
  assert.equal(readApproval(home, approval.approvalId).state, 'active');
});

test('A5 崩溃 → approval 仍 in_progress → --resume 不被过期拒（expiresAt 已过）→ 续跑完成', async () => {
  const { home, plan, config } = setup();
  const approval = createApproval({ home, plan, maxCredits: 50, by: 'tester', allowMonthly: false, config });
  const ui1 = makeMockUi({ home, project: PROJECT, balance: { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 }, onPrepare: (ctx) => { if (ctx.job.jobId === 'e031') throw Object.assign(new Error('模拟崩溃'), { code: 'FLOW_UI_MISMATCH' }); } });
  await assert.rejects(() => runFlowRun({ home, project: PROJECT, planId: plan.planId, execute: true, ui: ui1 }));
  const ap1 = readApproval(home, approval.approvalId);
  assert.equal(ap1.state, 'in_progress');
  assert.equal(ap1.spentCredits, 24);
  const runId = ap1.runId;
  assert.ok(runId);

  // 过期后 --resume 仍可续跑
  ap1.expiresAt = '2020-01-01T00:00:00+08:00';
  writeJson(path.join(home, 'approvals', `${approval.approvalId}.json`), ap1);
  const ui2 = makeMockUi({ home, project: PROJECT, balance: { total: 10026, dailyRemaining: 26, monthlyRemaining: 10000 } });
  const res = await runFlowRun({ home, project: PROJECT, planId: plan.planId, resume: runId, ui: ui2 });
  assert.equal(res.state, 'done');
  const ap2 = readApproval(home, approval.approvalId);
  assert.equal(ap2.state, 'consumed');
  assert.equal(ap2.spentCredits, 50);
  assert.equal(ui2.state.calls.filter((c) => c.startsWith('prepare:')).length, 2);
});

test('A5 --abandon 把 in_progress approval 置 consumed', async () => {
  const { home, plan, config } = setup();
  const approval = createApproval({ home, plan, maxCredits: 50, by: 'tester', allowMonthly: false, config });
  const ui = makeMockUi({ home, project: PROJECT, balance: { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 }, onPrepare: (ctx) => { if (ctx.job.jobId === 'e031') throw Object.assign(new Error('模拟崩溃'), { code: 'FLOW_UI_MISMATCH' }); } });
  await assert.rejects(() => runFlowRun({ home, project: PROJECT, planId: plan.planId, execute: true, ui }));
  const ap = readApproval(home, approval.approvalId);
  const res = await runFlowRun({ home, project: PROJECT, planId: plan.planId, abandon: ap.runId });
  assert.equal(res.ok, true);
  assert.equal(readApproval(home, approval.approvalId).state, 'consumed');
});

test('A28 上限：allowMonthly=true + cycle 1000 → maxCredits 74 通过；allowMonthly=false → 51 超 cap', () => {
  const jobs = [
    mkJob({ jobId: 'e033', slug: 'city-dawn', priority: 'hero', allow360p: false, useMonthly: true }),
    mkJob({ jobId: 'e030', durationS: 8 }),
    mkJob({ jobId: 'e031', durationS: 6, slug: 'subway-crowd' }),
    mkJob({ jobId: 'e032', durationS: 8, slug: 'desk-night' }),
  ];
  const { home, plan, config } = setup({ jobs, config: { budget: { monthlyAllow: true, monthlyBudgetCredits: 1000 } }, cycle: { monthlyBudgetCredits: 1000 }, balance: { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 } });
  assert.equal(plan.totalEstimate, 74);
  assert.equal(plan.jobs.find((j) => j.jobId === 'e033').funding.monthly, 24);
  const a = createApproval({ home, plan, maxCredits: 74, by: 'tester', allowMonthly: true, config });
  assert.equal(a.maxCredits, 74);
  assert.throws(() => createApproval({ home, plan, maxCredits: 51, by: 'tester', allowMonthly: false, config }), (e) => e.code === 'FLOW_APPROVAL_OVER_CAP');
});

test('A29 cycle 单一真源：cycle.json 无 monthlySpentThisCycle；charge 后读时汇总变；ledger --cycle 过滤', async () => {
  const { home, plan, config } = setup();
  const cyc = readJson(path.join(home, 'cycle.json'));
  assert.equal('monthlySpentThisCycle' in cyc, false);
  const { monthlySpentForCycle, appendLedger } = await import('../../lib/flow/ledger.mjs');
  const before = monthlySpentForCycle(readLedger(home), cyc.cycleId);
  assert.equal(before, 0);
  appendLedger(home, { kind: 'charge', cycleId: cyc.cycleId, project: PROJECT, model: 'omni-1.2-flash', credits: 24, funding: { daily: 0, monthly: 24 } });
  const after = monthlySpentForCycle(readLedger(home), cyc.cycleId);
  assert.equal(after, 24);
  const { summarizeLedger } = await import('../../lib/flow/ledger.mjs');
  const s = summarizeLedger(readLedger(home), { cycleId: cyc.cycleId });
  assert.equal(s.totalCredits, 24);
  assert.equal(s.monthlyCredits, 24);
});

test('A5b 文件锁：已有活锁 → FLOW_BUSY；释放后可再抢', async () => {
  const { acquireLock } = await import('../../lib/flow/store.mjs');
  const { home } = setup();
  const l1 = acquireLock(home, { runId: 'r1' });
  assert.throws(() => acquireLock(home, { runId: 'r2' }), (e) => e.code === 'FLOW_BUSY');
  l1.release();
  const l2 = acquireLock(home, { runId: 'r3' });
  l2.release();
});

test('P1-2 结束时间戳单调性：run.finishedAt 与 approval.consumedAt 严格晚于或等于 generate_clicked 与 charge', async () => {
  const jobs = [mkJob({ jobId: 'e030', durationS: 8 })];
  const { home, plan, config } = setup({ jobs });
  const approval = createApproval({ home, plan, maxCredits: 24, by: 'tester', allowMonthly: false, config });
  const ui = makeMockUi({
    home,
    project: PROJECT,
    balance: { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 },
  });
  const origClick = ui.clickGenerate;
  ui.clickGenerate = async (ctx) => {
    await new Promise((r) => setTimeout(r, 1100));
    return origClick(ctx);
  };
  const res = await runFlowRun({ home, project: PROJECT, planId: plan.planId, execute: true, ui });
  assert.equal(res.state, 'done');
  const runRec = readJson(path.join(home, 'runs', `${res.runId}.json`));
  const ap = readApproval(home, approval.approvalId);
  const genStep = runRec.steps.find((s) => s.step === 'generate_clicked');
  const chargeStep = runRec.steps.find((s) => s.step === 'charge');
  assert.ok(genStep && chargeStep);
  const tStart = Date.parse(runRec.startedAt);
  const tGen = Date.parse(genStep.ts);
  const tCharge = Date.parse(chargeStep.ts);
  const tFinish = Date.parse(runRec.finishedAt);
  const tConsumed = Date.parse(ap.consumedAt);
  assert.ok(tGen >= tStart, `gen ${genStep.ts} < start ${runRec.startedAt}`);
  assert.ok(tCharge >= tGen, `charge ${chargeStep.ts} < gen ${genStep.ts}`);
  assert.ok(tFinish >= tCharge, `finishedAt ${runRec.finishedAt} < charge ${chargeStep.ts}`);
  assert.ok(tFinish > tStart, `finishedAt ${runRec.finishedAt} <= startedAt ${runRec.startedAt}`);
  assert.ok(tConsumed >= tCharge, `consumedAt ${ap.consumedAt} < charge ${chargeStep.ts}`);
  assert.ok(tConsumed > Date.parse(ap.startedAt), `consumedAt ${ap.consumedAt} <= approval.startedAt ${ap.startedAt}`);
});
