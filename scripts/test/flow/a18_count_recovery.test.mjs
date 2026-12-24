import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readJson, writeJson } from '../../lib/flow/store.mjs';
import { createApproval, readApproval } from '../../lib/flow/approval.mjs';
import { runFlowRun, pendingClickFor } from '../../lib/flow/run.mjs';
import { readLedger } from '../../lib/flow/ledger.mjs';
import { readSources } from '../../lib/flow/sources.mjs';
import { retryJob } from '../../lib/flow/jobs.mjs';
import { runFlowPlan } from '../../lib/flow/plan.mjs';
import { MODELS } from '../../lib/flow/pricing.mjs';
import { newHome, seedBalance, seedCycle, seedJobs, seedPlan, mkJob, makeMockUi, makeVideo, PROJECT } from './helpers.mjs';

const TOKEN = MODELS['omni-1.2-flash'].token;

function setup(jobs, { balance = { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 } } = {}) {
  const { root, home } = newHome();
  seedBalance(home, balance);
  seedCycle(home, { monthlyBudgetCredits: 0 });
  seedJobs(home, PROJECT, jobs);
  const plan = seedPlan(home, PROJECT, jobs);
  return { root, home, plan };
}

test('A18 count=2 → 两条 sources（outputIndex 1,2）、nn 01/02、两条 QC 各算各的 usable', async () => {
  const jobs = [mkJob({ jobId: 'e030', count: 2 })];
  const { home, plan } = setup(jobs);
  assert.equal(plan.jobs[0].estimate, 48);
  assert.equal(plan.jobs[0].choice.count, 2);
  const config = readJson(path.join(home, 'config.json'));
  const approval = createApproval({ home, plan, maxCredits: 48, by: 'tester', allowMonthly: false, config });
  const ui = makeMockUi({ home, project: PROJECT, balance: { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 } });
  await runFlowRun({ home, project: PROJECT, planId: plan.planId, execute: true, ui });
  const src = readSources(home, PROJECT);
  assert.equal(src.assets.length, 2);
  assert.deepEqual(src.assets.map((a) => a.outputIndex), [1, 2]);
  assert.deepEqual(src.assets.map((a) => a.attempt), [1, 1]);
  assert.ok(src.assets[0].file.endsWith('_720p_8s_01.mp4'));
  assert.ok(src.assets[1].file.endsWith('_720p_8s_02.mp4'));
  assert.ok(src.assets[0].file.includes(TOKEN));
  assert.match(src.assets[0].file, /^flow_\d{8}_rainy-crosswalk_.+_720p_8s_01\.mp4$/);
  // P2-4：count>1 时 credits 按条分摊，creditsTotal 记整笔；flowProjectId 不能恒 null
  assert.equal(src.assets[0].credits, 24);
  assert.equal(src.assets[0].creditsTotal, 48);
  assert.equal(src.assets[1].credits, 24);
  assert.equal(src.assets[0].flowProjectId, 'proj-e030');
  assert.equal(src.assets[0].usable, false);
});

test('A18 count=4 → 四条（outputIndex 1..4，nn 01..04）', async () => {
  const jobs = [mkJob({ jobId: 'e030', count: 4 })];
  const { home, plan } = setup(jobs);
  assert.equal(plan.jobs[0].choice.count, 4);
  assert.equal(plan.jobs[0].choice.resolution, '360p');
  assert.equal(plan.jobs[0].estimate, 32);
  const config = readJson(path.join(home, 'config.json'));
  createApproval({ home, plan, maxCredits: 32, by: 'tester', allowMonthly: false, config });
  const ui = makeMockUi({ home, project: PROJECT, balance: { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 } });
  await runFlowRun({ home, project: PROJECT, planId: plan.planId, execute: true, ui });
  const src = readSources(home, PROJECT);
  assert.equal(src.assets.length, 4);
  assert.deepEqual(src.assets.map((a) => a.outputIndex), [1, 2, 3, 4]);
  assert.ok(src.assets[3].file.endsWith('_360p_8s_04.mp4'));
  // 幂等键唯一
  const keys = new Set(src.assets.map((a) => `${a.jobId}#${a.attempt}#${a.outputIndex}`));
  assert.equal(keys.size, 4);
});

test('A18/A3 attempt 2 续 nn：retry 后新 job 只排新 attempt，文件名 03/04', async () => {
  const jobs = [mkJob({ jobId: 'e030', count: 2 })];
  const { home, plan } = setup(jobs);
  const config = readJson(path.join(home, 'config.json'));
  createApproval({ home, plan, maxCredits: 48, by: 'tester', allowMonthly: false, config });
  const ui = makeMockUi({ home, project: PROJECT, balance: { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 } });
  await runFlowRun({ home, project: PROJECT, planId: plan.planId, execute: true, ui });

  const src0 = readSources(home, PROJECT);
  const r = retryJob({ home, project: PROJECT, assetId: src0.assets[0].id, reason: 'qc reject', maxAttempts: 2 });
  assert.equal(r.created, true);
  assert.equal(r.job.attempt, 2);
  assert.equal(r.job.retryOf, 'e030');
  assert.equal(r.job.slug, 'rainy-crosswalk');

  // 重新 plan：旧 (e030,1) 已有资产 → 排除；只排新 attempt
  const plan2 = runFlowPlan({ home, project: PROJECT });
  assert.equal(plan2.jobs.length, 1);
  assert.equal(plan2.jobs[0].attempt, 2);
  assert.equal(plan2.jobs[0].jobId, 'e030~a2');
  assert.equal(plan2.jobs[0].estimate, 48);

  // 模拟 flow preflight 后的余额快照（上一轮花了 48）
  seedBalance(home, { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 });
  const plan2b = runFlowPlan({ home, project: PROJECT });
  const approval2 = createApproval({ home, plan: plan2b, maxCredits: 48, by: 'tester', allowMonthly: false, config });
  const ui2 = makeMockUi({ home, project: PROJECT, balance: { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 } });
  await runFlowRun({ home, project: PROJECT, planId: plan2b.planId, execute: true, ui: ui2 });
  const src = readSources(home, PROJECT);
  assert.equal(src.assets.length, 4);
  assert.ok(src.assets[2].file.endsWith('_720p_8s_03.mp4'));
  assert.ok(src.assets[3].file.endsWith('_720p_8s_04.mp4'));
  assert.equal(src.assets[2].attempt, 2);
  assert.equal(src.assets[2].retryOf, 'e030');
});

test('A21 pendingClickFor：有 generate_clicked 无结果 → 返回点击记录；有 charge → null', () => {
  const job = { jobId: 'e030', attempt: 1 };
  const led = [
    { kind: 'generate_clicked', jobId: 'e030', attempt: 1 },
    { kind: 'pending', jobId: 'e030', attempt: 1 },
  ];
  assert.ok(pendingClickFor(led, job));
  assert.equal(pendingClickFor([...led, { kind: 'charge', jobId: 'e030', attempt: 1 }], job), null);
});

test('A21 崩溃后 --resume：有 pending → 走 recoverPending 认领，不重新 Generate（不写第二条 generate_clicked）', async () => {
  const jobs = [mkJob({ jobId: 'e030', durationS: 8 }), mkJob({ jobId: 'e031', durationS: 6, slug: 'subway-crowd' })];
  const { home, plan } = setup(jobs);
  const config = readJson(path.join(home, 'config.json'));
  const approval = createApproval({ home, plan, maxCredits: 50, by: 'tester', allowMonthly: false, config });

  // 第 1 轮：job1 点完 Generate 后 waitMedia 抛错（模拟崩溃）
  const ui1 = makeMockUi({ home, project: PROJECT, balance: { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 }, failAt: 'wait' });
  await assert.rejects(() => runFlowRun({ home, project: PROJECT, planId: plan.planId, execute: true, ui: ui1 }));
  const ap = readApproval(home, approval.approvalId);
  assert.equal(ap.state, 'in_progress');
  assert.equal(ap.spentCredits, 0);
  assert.equal(readLedger(home).filter((e) => e.kind === 'generate_clicked').length, 1);

  // 第 2 轮：resume；mock 实现 recoverPending（差集 == count）
  const ui2 = makeMockUi({ home, project: PROJECT, balance: { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 } });
  const outFile = path.join(path.dirname(home), PROJECT, 'flow', 'flow_20261224_rainy-crosswalk_' + TOKEN + '_720p_8s_01.mp4');
  ui2.recoverPending = async () => ({ count: 1, items: [{ outputIndex: 1, path: outFile }] });
  makeVideo(outFile, { w: 320, h: 180, dur: 1 });
  const res = await runFlowRun({ home, project: PROJECT, planId: plan.planId, resume: ap.runId, ui: ui2 });
  assert.equal(res.state, 'done');
  assert.equal(readLedger(home).filter((e) => e.kind === 'generate_clicked' && e.jobId === 'e030').length, 1); // 没有第二次 Generate
  assert.equal(ui2.state.calls.filter((c) => c.startsWith('click:e030')).length, 0);
  assert.equal(readLedger(home).filter((e) => e.kind === 'charge' && e.jobId === 'e030').length, 1);
  assert.equal(readSources(home, PROJECT).assets.length, 2);
});

test('A21 差集 count ≠ choice.count → unknown 不下载、不登记（FLOW_UI_MISMATCH）', async () => {
  const jobs = [mkJob({ jobId: 'e030', durationS: 8 })];
  const { home, plan } = setup(jobs);
  const config = readJson(path.join(home, 'config.json'));
  const approval = createApproval({ home, plan, maxCredits: 50, by: 'tester', allowMonthly: false, config });
  const ui1 = makeMockUi({ home, project: PROJECT, balance: { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 }, failAt: 'wait' });
  await assert.rejects(() => runFlowRun({ home, project: PROJECT, planId: plan.planId, execute: true, ui: ui1 }));
  const ap = readApproval(home, approval.approvalId);
  const ui2 = makeMockUi({ home, project: PROJECT, balance: { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 } });
  ui2.recoverPending = async () => ({ count: 0, items: [] });
  await assert.rejects(() => runFlowRun({ home, project: PROJECT, planId: plan.planId, resume: ap.runId, ui: ui2 }), (e) => e.code === 'FLOW_UI_MISMATCH');
  assert.equal(readSources(home, PROJECT).assets.length, 0);
});

test('P2-1 charged==null 兜底分支（count=2）：每条 credits=estimate/2，creditsTotal=estimate，creditsSource=estimate', async () => {
  const jobs = [mkJob({ jobId: 'e030', count: 2 })];
  const { home, plan } = setup(jobs);
  assert.equal(plan.jobs[0].estimate, 48);
  const config = readJson(path.join(home, 'config.json'));
  createApproval({ home, plan, maxCredits: 48, by: 'tester', allowMonthly: false, config });
  const ui = makeMockUi({ home, project: PROJECT, balance: { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 } });
  const origPrepare = ui.prepare;
  ui.prepare = async (ctx) => {
    const res = await origPrepare(ctx);
    return { ...res, balanceBefore: { total: null, dailyRemaining: null, monthlyRemaining: null } };
  };
  await runFlowRun({ home, project: PROJECT, planId: plan.planId, execute: true, ui });
  const src = readSources(home, PROJECT);
  assert.equal(src.assets.length, 2);
  assert.equal(src.assets[0].credits, 24);
  assert.equal(src.assets[1].credits, 24);
  assert.equal(src.assets[0].creditsTotal, 48);
  assert.equal(src.assets[0].creditsSource, 'estimate');
  const charge = readLedger(home).find((e) => e.kind === 'charge');
  assert.equal(charge.fundingSource, 'estimate');
  assert.equal(charge.credits, 48);
});
