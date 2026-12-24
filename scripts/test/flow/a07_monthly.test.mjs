import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeConfig } from '../../lib/flow/store.mjs';
import { computePlan } from '../../lib/flow/plan.mjs';
import { monthlySpentForCycle } from '../../lib/flow/ledger.mjs';
import { makeCycle } from '../../lib/flow/store.mjs';
import { mkJob, PROJECT } from './helpers.mjs';

const CYCLE = { cycleId: 'cycle:2027-01-17T22:10:00+08:00', cycleStartAt: '2026-12-17T22:10:00+08:00', cycleEndAt: '2027-01-17T22:10:00+08:00', monthlyBudgetCredits: 1000 };

function cfg({ monthlyAllow = true, monthlyBudgetCredits = 1000, ...rest } = {}) {
  const c = mergeConfig({});
  c.budget.monthlyAllow = monthlyAllow;
  c.budget.monthlyBudgetCredits = monthlyBudgetCredits;
  Object.assign(c.budget, rest);
  return c;
}

function bal(daily, monthly) {
  return { capturedAt: '2026-12-24T20:01:40+08:00', total: daily + monthly, dailyRemaining: daily, monthlyRemaining: monthly, monthlyResetAt: '2027-01-17T22:10:00+08:00', planTier: 'ultra' };
}

function run(jobs, { balance, config = cfg(), cycle = CYCLE, monthlySpent = 0, hasPending = false }) {
  return computePlan({ project: PROJECT, jobsDoc: { project: PROJECT, aspect: '16:9', jobs }, config, balance, cycle, monthlySpent, hasPending });
}

test('A7 daily=20 + hero useMonthly:true → 走月额轮（不花 daily）', () => {
  const p = run([mkJob({ jobId: 'e033', priority: 'hero', allow360p: false, useMonthly: true })], { balance: bal(20, 1000) });
  assert.equal(p.jobs[0].decision, 'ok');
  assert.deepEqual(p.jobs[0].funding, { daily: 0, monthly: 24 });
  assert.equal(p.jobs[0].estimate, 24);
});

test('A7 daily=50 + hero useMonthly:true → 仍走月额轮', () => {
  const p = run([mkJob({ jobId: 'e033', priority: 'hero', allow360p: false, useMonthly: true })], { balance: bal(50, 1000) });
  assert.deepEqual(p.jobs[0].funding, { daily: 0, monthly: 24 });
});

test('A7 monthlyAllow=false → useMonthly job flow_deferred（不回落 daily）', () => {
  const p = run([mkJob({ jobId: 'e033', priority: 'hero', allow360p: false, useMonthly: true })], { balance: bal(50, 10000), config: cfg({ monthlyAllow: false }) });
  assert.equal(p.jobs[0].decision, 'deferred');
  assert.equal(p.jobs[0].reason, 'FLOW_MONTHLY_NOT_AUTHORIZED');
  assert.equal(p.jobs[0].estimate, 0);
  assert.equal(p.verdict, 'deferred');
});

test('A7 daily=50 + hero useMonthly:false → 走 daily 轮（allow360p 缺省 false → 720p）', () => {
  const p = run([mkJob({ jobId: 'e033', priority: 'hero', allow360p: false })], { balance: bal(50, 10000) });
  assert.equal(p.jobs[0].choice.resolution, '720p');
  assert.deepEqual(p.jobs[0].funding, { daily: 24, monthly: 0 });
});

test('A7 daily=2 + hero + 月额允许 → 第 2 轮成功（daily 2 + monthly 22）', () => {
  const p = run([mkJob({ jobId: 'e033', priority: 'hero', allow360p: false })], { balance: bal(2, 1000) });
  assert.equal(p.jobs[0].decision, 'ok');
  assert.equal(p.jobs[0].estimate, 24);
  assert.deepEqual(p.jobs[0].funding, { daily: 2, monthly: 22 });
});

test('A7 M1：monthlyAllow=false 或 cycle 月预算 0 → 月额不可用', () => {
  const p1 = run([mkJob({ jobId: 'h', priority: 'hero', allow360p: false })], { balance: bal(2, 1000), config: cfg({ monthlyAllow: false }) });
  assert.equal(p1.jobs[0].decision, 'deferred');
  const p2 = run([mkJob({ jobId: 'h', priority: 'hero', allow360p: false })], { balance: bal(2, 1000), cycle: { ...CYCLE, monthlyBudgetCredits: 0 } });
  assert.equal(p2.jobs[0].decision, 'deferred');
});

test('A7 M3：normal 第 1 轮失败不能动月额（hero/useMonthly 才行）', () => {
  const p = run([mkJob({ jobId: 'n', priority: 'normal' })], { balance: bal(2, 1000) });
  assert.equal(p.jobs[0].decision, 'deferred');
  assert.equal(p.jobs[0].reason, 'FLOW_CREDITS_INSUFFICIENT');
});

test('A7 M5：月预算已用尽 → 月额不可用', () => {
  const p = run([mkJob({ jobId: 'e033', priority: 'hero', allow360p: false, useMonthly: true })], { balance: bal(50, 10000), monthlySpent: 1000 });
  assert.equal(p.jobs[0].decision, 'deferred');
  assert.equal(p.jobs[0].reason, 'FLOW_MONTHLY_BUDGET_EXHAUSTED');
});

test('A7 M6：有 pending 未对账 → 月额不可用', () => {
  const p = run([mkJob({ jobId: 'e033', priority: 'hero', allow360p: false, useMonthly: true })], { balance: bal(50, 10000), hasPending: true });
  assert.equal(p.jobs[0].decision, 'deferred');
});

test('A7 跨周期：monthlyResetAt 变 → 新 cycleId、monthlySpentThisCycle=0', () => {
  const oldCycle = CYCLE;
  const entries = [{ kind: 'charge', cycleId: oldCycle.cycleId, funding: { monthly: 24, daily: 0 } }];
  assert.equal(monthlySpentForCycle(entries, oldCycle.cycleId), 24);
  const newReset = '2027-02-17T22:10:00+08:00';
  const nc = makeCycle(newReset, 1000);
  assert.notEqual(nc.cycleId, oldCycle.cycleId);
  assert.equal(monthlySpentForCycle(entries, nc.cycleId), 0);
  assert.equal(nc.cycleStartAt, '2027-01-17T22:10:00+08:00');
});

test('A7 月额 80% 警告 / 100% 停', () => {
  const p80 = run([mkJob({ jobId: 'e033', priority: 'hero', allow360p: false, useMonthly: true })], { balance: bal(50, 10000), monthlySpent: 776 });
  assert.equal(p80.jobs[0].decision, 'ok');
  assert.ok(p80.warnings.some((w) => w.code === 'FLOW_MONTHLY_80PCT'));
  const p100 = run([mkJob({ jobId: 'e033', priority: 'hero', allow360p: false, useMonthly: true })], { balance: bal(50, 10000), monthlySpent: 1000 });
  assert.equal(p100.jobs[0].decision, 'deferred');
});

test('A7/§3.6 首跑冒烟：firstRunSmokeOnly && 无 charge → 只允许 Omni 360p 3s ×1 = 3 积分', async () => {
  const { newHome, seedBalance, seedCycle, seedJobs, mkJob: mk, PROJECT: P } = await import('./helpers.mjs');
  const { readJson: rj } = await import('../../lib/flow/store.mjs');
  const { runFlowPlan } = await import('../../lib/flow/plan.mjs');
  const { createApproval } = await import('../../lib/flow/approval.mjs');
  const { root, home } = newHome({ config: { gates: { firstRunSmokeOnly: true, smokeMaxCredits: 3 } } });
  seedBalance(home, { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 });
  seedCycle(home, { monthlyBudgetCredits: 0 });
  const smoke = mk({ jobId: 'smoke-01', slug: 'smoke', durationS: 3, minDurationS: 3, prompt: 'A calm sunrise over a misty mountain lake, slow push in.' });
  const big = mk({ jobId: 'big-01', slug: 'big', durationS: 8 });
  seedJobs(home, P, [smoke, big]);
  const plan = runFlowPlan({ home, project: P });
  assert.equal(plan.totalEstimate, 3);
  const j = plan.jobs.find((x) => x.jobId === 'smoke-01');
  assert.equal(j.choice.resolution, '360p');
  assert.equal(j.choice.durationS, 3);
  assert.equal(j.choice.count, 1);
  assert.equal(j.funding.daily, 3);
  assert.equal(plan.jobs.find((x) => x.jobId === 'big-01').decision, 'deferred');
  const config = rj(`${home}/config.json`);
  assert.throws(() => createApproval({ home, plan, maxCredits: 24, by: 'tester', allowMonthly: false, config }), (e) => e.code === 'FLOW_FIRST_RUN_SMOKE_ONLY');
  const ap = createApproval({ home, plan, maxCredits: 3, by: 'tester', allowMonthly: false, config });
  assert.equal(ap.maxCredits, 3);
});
