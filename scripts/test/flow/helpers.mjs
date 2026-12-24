/**
 * test/helpers — 临时 _flow home、CLI 调用、mock UI（A23 / A5 / A30 用）
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DEFAULT_CONFIG, ensureFlowHome, writeJson, readJson, isoNow } from '../../lib/flow/store.mjs';
import { computePlan } from '../../lib/flow/plan.mjs';
import { sha256Text } from '../../lib/flow/canonical.mjs';

export const SCRIPTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FLOW_DIR = SCRIPTS_DIR;
export const FLOW_LIB_DIR = path.join(SCRIPTS_DIR, 'lib', 'flow');
export const CLI = path.join(SCRIPTS_DIR, 'flow-media.mjs');

export function hasFfmpeg() {
  const r = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8', timeout: 5000 });
  return r.status === 0;
}

export const PROJECT = '2026-12-24-早班';

export function newHome(overrides = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-test-'));
  const home = path.join(root, '_flow');
  fs.mkdirSync(home, { recursive: true });
  const config = { ...JSON.parse(JSON.stringify(DEFAULT_CONFIG)), ...(overrides.config || {}) };
  if (overrides.config?.budget) config.budget = { ...DEFAULT_CONFIG.budget, ...overrides.config.budget };
  if (overrides.config?.gates) config.gates = { ...DEFAULT_CONFIG.gates, ...overrides.config.gates };
  // 单测默认不启用「首跑冒烟封顶」；只有显式传 gates.firstRunSmokeOnly=true 才测它
  if (overrides.config?.gates?.firstRunSmokeOnly === undefined) config.gates.firstRunSmokeOnly = false;
  writeJson(path.join(home, 'config.json'), config);
  if (overrides.balance) writeJson(path.join(home, 'balance.json'), overrides.balance);
  if (overrides.cycle) writeJson(path.join(home, 'cycle.json'), overrides.cycle);
  return { root, home, config };
}

export function seedBalance(home, { total = 10050, dailyRemaining = 50, monthlyRemaining = 10000, monthlyResetAt = '2027-01-17T22:10:00+08:00', planTier = 'ultra', capturedAt = isoNow() } = {}) {
  const b = { capturedAt, total, dailyRemaining, monthlyRemaining, monthlyResetAt, planTier };
  writeJson(path.join(home, 'balance.json'), b);
  return b;
}

export function seedCycle(home, { monthlyBudgetCredits = 0, cycleEndAt = '2027-01-17T22:10:00+08:00' } = {}) {
  const c = { cycleId: `cycle:${cycleEndAt}`, cycleStartAt: '2026-12-17T22:10:00+08:00', cycleEndAt, monthlyBudgetCredits };
  writeJson(path.join(home, 'cycle.json'), c);
  return c;
}

/** 生成一个合法的 flow job 对象（flow-jobs.json 的一条） */
export function mkJob(over = {}) {
  const jobId = over.jobId || 'e030';
  const prompt = over.prompt || 'A lone commuter walks through a rainy city crosswalk at dusk, slow dolly-in.';
  return {
    jobId,
    eventId: jobId,
    segmentId: 'SEG12',
    slug: over.slug || 'rainy-crosswalk',
    prompt,
    promptSha256: over.promptSha256 || sha256Text(prompt),
    durationS: over.durationS ?? 8,
    aspect: over.aspect || '16:9',
    priority: over.priority || 'normal',
    allow360p: over.allow360p === undefined ? true : over.allow360p,
    minDurationS: over.minDurationS ?? 4,
    count: over.count ?? 1,
    attempt: over.attempt ?? 1,
    retryOf: over.retryOf ?? null,
    useMonthly: over.useMonthly === true,
    match: over.match || 'MT.SCENE',
    needClass: over.needClass || 'NEED.NONE',
    search: over.search || ['rainy street b-roll', 'crosswalk night'],
    eligible: over.eligible !== false,
    ineligibleReason: over.ineligibleReason ?? null,
    why: over.why || '泛指场景空镜',
  };
}

export function seedJobs(home, project, jobs) {
  const flowDir = path.join(path.dirname(home), project, 'flow');
  fs.mkdirSync(flowDir, { recursive: true });
  const doc = { schemaVersion: 1, project, aspect: '16:9', jobs };
  writeJson(path.join(flowDir, 'flow-jobs.json'), doc);
  return doc;
}

export function seedPlan(home, project, jobs, opts = {}) {
  const config = readJson(path.join(home, 'config.json')) || DEFAULT_CONFIG;
  const balance = readJson(path.join(home, 'balance.json'));
  const cycle = readJson(path.join(home, 'cycle.json')) || seedCycle(home);
  const plan = computePlan({ project, jobsDoc: { project, aspect: '16:9', jobs }, config, balance, cycle, monthlySpent: opts.monthlySpent || 0, hasPending: opts.hasPending || false });
  const flowDir = path.join(path.dirname(home), project, 'flow');
  fs.mkdirSync(flowDir, { recursive: true });
  writeJson(path.join(flowDir, 'flow-plan.json'), plan);
  return plan;
}

export function runCli(home, args) {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    encoding: 'utf8', env: { ...process.env, FLOW_HOME: home }, timeout: 60000,
  });
  let json = null;
  try { json = JSON.parse(r.stdout); } catch { /* 文本输出 */ }
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, json };
}

/** 用 ffmpeg 生成一段小视频（测试素材） */
export function makeVideo(outPath, { w = 320, h = 180, dur = 1, fps = 24 } = {}) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `testsrc=size=${w}x${h}:rate=${fps}:duration=${dur}`, '-pix_fmt', 'yuv420p', outPath], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg 生成测试视频失败：${r.stderr}`);
  return outPath;
}

/**
 * 有状态 mock UI：可注入 quote、失败点、余额变化。
 * 与 runFlowRun 的 ui 接口一致。
 */
export function makeMockUi({ home, project, balance, onPrepare = null, onDownload = null, failAt = null, video = null }) {
  const st = { balance: { ...balance }, calls: [], downloads: 0 };
  const videoOpts = video || { w: 320, h: 180, dur: 1 };
  const ui = {
    state: st,
    async readBalance() {
      st.calls.push('readBalance');
      return { ...st.balance, capturedAt: isoNow() };
    },
    async preflightQuotes({ plan }) {
      st.calls.push('preflightQuotes');
      return {
        models: ['Omni 1.2 Flash', 'Veo 3.1 - Lite'],
        items: plan.jobs.filter((j) => j.decision === 'ok').map((j) => ({ jobId: j.jobId, text: `Generating will use ${j.estimate} credits`, credits: j.estimate })),
      };
    },
    async prepare(ctx) {
      st.calls.push(`prepare:${ctx.job.jobId}`);
      if (onPrepare) onPrepare(ctx, st);
      if (failAt === 'prepare') throw Object.assign(new Error('mock prepare fail'), { code: 'FLOW_UI_MISMATCH' });
      return {
        projectId: `proj-${ctx.job.jobId}`,
        quoteText: `Generating will use ${ctx.job.estimate} credits`,
        quoteCredits: ctx.job.estimate,
        mediaBefore: { count: 0 },
        balanceBefore: { ...st.balance },
      };
    },
    async clickGenerate(ctx) {
      st.calls.push(`click:${ctx.job.jobId}`);
    },
    async waitMedia(ctx) {
      st.calls.push(`wait:${ctx.job.jobId}`);
      if (failAt === 'wait') throw Object.assign(new Error('mock wait fail'), { code: 'FLOW_UI_MISMATCH' });
      return { count: ctx.expectedCount };
    },
    async downloadMedia(ctx) {
      st.calls.push(`download:${ctx.job.jobId}`);
      const out = [];
      for (let i = 0; i < ctx.count; i += 1) {
        const p = ctx.destPaths[i];
        makeVideo(p, videoOpts);
        out.push({ outputIndex: i + 1, path: p, projectId: `proj-${ctx.job.jobId}` });
      }
      st.downloads += ctx.count;
      // 扣余额（模拟 UI 读到的 after）
      const est = Number(ctx.job.estimate);
      st.balance.total -= est;
      const dailyPart = Math.min(Number(st.balance.dailyRemaining), Number(ctx.job.funding?.daily ?? est));
      st.balance.dailyRemaining -= dailyPart;
      st.balance.monthlyRemaining -= (est - dailyPart);
      if (onDownload) onDownload(ctx, st);
      return out;
    },
    async close() {},
  };
  return ui;
}
