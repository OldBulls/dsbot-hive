import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readJson } from '../../lib/flow/store.mjs';
import { LEDGER_KINDS, appendLedger, readLedger, summarizeLedger } from '../../lib/flow/ledger.mjs';
import { createApproval, readApproval } from '../../lib/flow/approval.mjs';
import { runFlowRun } from '../../lib/flow/run.mjs';
import { validateFlowAudioPolicy, flowVideoProps, audioQaFlowCheck } from '../../lib/flow/render-guard.mjs';
import { newHome, seedBalance, seedCycle, seedJobs, seedPlan, mkJob, makeMockUi, PROJECT, FLOW_DIR, FLOW_LIB_DIR, CLI, hasFfmpeg, runCli } from './helpers.mjs';

test('A8 ledger：kind 闭合枚举 7 个 + appendLedger 拒绝非法 kind', () => {
  assert.deepEqual([...LEDGER_KINDS].sort(), ['adjustment', 'charge', 'charge_mismatch', 'failed_charged', 'generate_clicked', 'no_charge_failure', 'pending']);
  const { home } = newHome();
  assert.throws(() => appendLedger(home, { kind: 'whatever' }));
  appendLedger(home, { kind: 'adjustment', credits: 1 });
  assert.equal(readLedger(home).length, 1);
});

test('A8 charge = before − after；funding.daily/monthly 来自余额差；--cycle 过滤', async () => {
  const jobs = [mkJob({ jobId: 'e030', durationS: 8 })];
  const { root, home } = newHome();
  seedBalance(home); seedCycle(home, { monthlyBudgetCredits: 0 }); seedJobs(home, PROJECT, jobs);
  const plan = seedPlan(home, PROJECT, jobs);
  const config = readJson(path.join(home, 'config.json'));
  createApproval({ home, plan, maxCredits: 24, by: 'tester', allowMonthly: false, config });
  const ui = makeMockUi({ home, project: PROJECT, balance: { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 } });
  await runFlowRun({ home, project: PROJECT, planId: plan.planId, execute: true, ui });
  const charge = readLedger(home).find((e) => e.kind === 'charge');
  assert.equal(charge.credits, 24);
  assert.equal(charge.balanceBefore - charge.balanceAfter, 24);
  assert.deepEqual(charge.funding, { daily: 24, monthly: 0 });
  const s = summarizeLedger(readLedger(home), { cycleId: plan.cycle.cycleId });
  assert.equal(s.totalCredits, 24);
  const empty = summarizeLedger(readLedger(home), { cycleId: 'cycle:other' });
  assert.equal(empty.totalCredits, 0);
  const byMonth = summarizeLedger(readLedger(home), { month: charge.ts.slice(0, 7) });
  assert.equal(byMonth.totalCredits, 24);
});

test('A8 charge_mismatch：实扣 ≠ 估算 → FLOW_CHARGE_MISMATCH，记 charge_mismatch、停 run', async () => {
  const jobs = [mkJob({ jobId: 'e030', durationS: 8 })];
  const { root, home } = newHome();
  seedBalance(home); seedCycle(home); seedJobs(home, PROJECT, jobs);
  const plan = seedPlan(home, PROJECT, jobs);
  const config = readJson(path.join(home, 'config.json'));
  createApproval({ home, plan, maxCredits: 24, by: 'tester', allowMonthly: false, config });
  const ui = makeMockUi({ home, project: PROJECT, balance: { total: 10050, dailyRemaining: 50, monthlyRemaining: 10000 }, onDownload: (ctx, st) => { st.balance.total -= 1; } });
  await assert.rejects(() => runFlowRun({ home, project: PROJECT, planId: plan.planId, execute: true, ui }), (e) => e.code === 'FLOW_CHARGE_MISMATCH');
  const led = readLedger(home);
  assert.ok(led.some((e) => e.kind === 'charge_mismatch'));
  assert.equal(led.filter((e) => e.kind === 'charge').length, 0);
});

test('A9 静态守卫：无 batchexecute / cookie 导出 / 危险点击词；host 白名单覆盖 UI 脚本全部域名', async () => {
  const files = [...fs.readdirSync(FLOW_LIB_DIR).map((f) => path.join(FLOW_LIB_DIR, f)), CLI].filter((f) => f.endsWith('.mjs'));
  const src = files.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  for (const banned of ['batchexecute', 'storageState', 'document.cookie']) {
    assert.equal(src.includes(banned), false, banned);
  }
  // 危险词只允许出现在 guard.mjs（护栏的同源正则），运行时检查见 a09_guard_runtime.test.mjs
  assert.ok(fs.readFileSync(path.join(FLOW_LIB_DIR, 'guard.mjs'), 'utf8').toLowerCase().includes('upgrade'));
  const ui = fs.readFileSync(path.join(FLOW_LIB_DIR, 'ui.mjs'), 'utf8');
  const hosts = [...new Set([...ui.matchAll(/https:\/\/([a-z0-9.-]+)/g)].map((m) => m[1]))];
  const { DEFAULT_CONFIG: config } = await import('../../lib/flow/store.mjs');
  for (const h of hosts) assert.ok(config.ui.allowedHosts.includes(h), `host 不在白名单：${h}`);
  assert.ok(hosts.includes('flow.google.com'));
});

test('A10 dry-run：不加 --execute 不打开浏览器；有 --execute 但无 approval 也不打开', async () => {
  const jobs = [mkJob({ jobId: 'e030', durationS: 8 })];
  const { root, home } = newHome();
  seedBalance(home); seedCycle(home); seedJobs(home, PROJECT, jobs);
  const plan = seedPlan(home, PROJECT, jobs);
  const dry = await runFlowRun({ home, project: PROJECT, planId: plan.planId, execute: false, ui: null });
  assert.equal(dry.action, 'dry-run');
  assert.equal(dry.totalEstimate, 24);
  let touched = false;
  const ui = { readBalance: async () => { touched = true; throw new Error('不应调用'); } };
  await assert.rejects(() => runFlowRun({ home, project: PROJECT, planId: plan.planId, execute: true, ui }), (e) => e.code === 'FLOW_APPROVAL_REQUIRED');
  assert.equal(touched, false);
  const cli = runCli(home, ['run', '--project', PROJECT, '--plan', plan.planId]);
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(cli.json.action, 'dry-run');
});

test('A20 渲染静音硬约束：flow.muted:true；flowVideoProps → muted:true/audio:false；带 Flow 原声的渲染 audio_qa 失败', () => {
  const manifest = { segments: [{ id: 'SEG03', visual_route: 'optional_gen_media', audio: 'muted', source_file: 'flow/x.mp4', flow: { muted: true } }] };
  assert.equal(validateFlowAudioPolicy(manifest).ok, true);
  assert.deepEqual(flowVideoProps(manifest.segments[0]), { muted: true, audio: false, src: 'flow/x.mp4' });
  assert.equal(audioQaFlowCheck({ manifest }).ok, true);
  const mixed = audioQaFlowCheck({ manifest, mixedFlowAudio: true });
  assert.equal(mixed.ok, false);
  assert.equal(mixed.code, 'FLOW_AUDIO_MIXED');
  const bad = { segments: [{ id: 'SEG03', visual_route: 'optional_gen_media', audio: 'original', flow: { muted: false } }] };
  assert.equal(validateFlowAudioPolicy(bad).ok, false);
  assert.throws(() => flowVideoProps(bad.segments[0]), (e) => e.code === 'FLOW_AUDIO_NOT_MUTED');
});
