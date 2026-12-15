import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
import {
  runPublishedAutomationTick,
  acquireLease,
  releaseLease,
  parsePublishedAt,
  hasMark,
  PublishedAutomationWorker,
} from '../src/lib/published-automation.mjs';

import { readAllFrontendJs, readAllFrontendCss } from './helpers/frontend-sources.mjs';
function makeDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-test-'));
  return { db: openDb(path.join(dir, 'wb.sqlite')), dir };
}

function insertWork(db, { id, status = 'published', publishedAt, compliance = 'green', platform = 'bilibili' }) {
  const now = Date.now();
  db.prepare(
    `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, published_at, compliance_level, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, `ext-${id}`, platform, 'C', `标题 ${id}`, status, '2026-12-01', publishedAt, compliance, 'test', now, now);
}

function makeCtx(db) {
  const audits = [];
  const queued = [];
  return {
    db,
    audits,
    queued,
    audit: { record: (row) => audits.push(row) },
    outbox: { enqueue: (row) => queued.push(row) },
  };
}

test('parsePublishedAt understands ISO, space-separated and epoch values', () => {
  const iso = parsePublishedAt('2026-12-10T13:40:00+08:00');
  assert.equal(typeof iso, 'number');
  assert.equal(parsePublishedAt('2026-12-10 13:40'), iso);
  assert.equal(parsePublishedAt(String(iso)), iso);
  assert.equal(parsePublishedAt(''), null);
  assert.equal(parsePublishedAt('not-a-date'), null);
});

test('24h/72h sampling is idempotent and stale points are marked skipped_stale', () => {
  const { db } = makeDb();
  const now = Date.now();
  const fresh = new Date(now - 80 * 3600 * 1000).toISOString(); // 80h ago
  const stale = new Date(now - 10 * 24 * 3600 * 1000).toISOString(); // 10 days ago
  insertWork(db, { id: 'w1', publishedAt: fresh });
  insertWork(db, { id: 'w2', publishedAt: stale });
  const ctx = makeCtx(db);

  const first = runPublishedAutomationTick(ctx, { now });
  assert.equal(first.counts.sampled24, 1);
  assert.equal(first.counts.sampled72, 1);
  assert.equal(hasMark(db, 'w1', 'sample_24h'), true);
  assert.equal(hasMark(db, 'w1', 'sample_72h'), true);
  assert.equal(first.counts.staleSkipped, 2, '7 天外的 24h/72h 取样点都标 skipped_stale');

  const second = runPublishedAutomationTick(ctx, { now: now + 1000 });
  assert.equal(second.counts.sampled24, 0, 'second tick must not duplicate samples');
  assert.equal(second.counts.sampled72, 0);
  const rows = db.prepare("SELECT COUNT(*) AS c FROM metric_samples WHERE work_id = 'w1'").get();
  assert.equal(Number(rows.c), 2, 'exactly 24h + 72h sample rows');
});

test('a work published 2 days ago with no samples gets 24h/72h samples and a retro card', () => {
  const { db } = makeDb();
  const now = Date.now();
  insertWork(db, { id: 'w2d', publishedAt: new Date(now - 50 * 3600 * 1000).toISOString() });
  const ctx = makeCtx(db);

  const run = runPublishedAutomationTick(ctx, { now });
  assert.equal(run.counts.sampled24, 1);
  assert.equal(run.counts.sampled72, 0, '50h 未到 72h，不应提前生成 72h 取样');
  assert.equal(run.counts.retroQueued, 0, 'need 72h before a retro card');

  const later = runPublishedAutomationTick(ctx, { now: now + 30 * 3600 * 1000 });
  assert.equal(later.counts.sampled72, 1);
  assert.equal(later.counts.retroQueued, 1);
  assert.equal(ctx.queued.length, 1);
  assert.equal(ctx.queued[0].op, 'retro_ingest');
  assert.match(ctx.queued[0].payload.body_markdown, /## 里程碑数据/);
  assert.match(ctx.queued[0].payload.body_markdown, /24h：播放\/阅读/);

  const again = runPublishedAutomationTick(ctx, { now: now + 31 * 3600 * 1000 });
  assert.equal(again.counts.retroQueued, 0, 'retro card must be idempotent');
  assert.equal(ctx.queued.length, 1);
});

test('yellow works cool down to 上线后观察 after 24h, red works respect 3-day edit window before auto-archive', () => {
  const { db } = makeDb();
  const now = Date.now();
  insertWork(db, { id: 'y1', publishedAt: new Date(now - 26 * 3600 * 1000).toISOString(), compliance: 'yellow' });
  insertWork(db, { id: 'y2', publishedAt: new Date(now - 2 * 3600 * 1000).toISOString(), compliance: 'yellow' });
  insertWork(db, { id: 'r1', publishedAt: new Date(now - 5 * 3600 * 1000).toISOString(), compliance: 'red' });
  insertWork(db, { id: 'r2', publishedAt: new Date(now - 4 * 24 * 3600 * 1000).toISOString(), compliance: 'red' });
  const ctx = makeCtx(db);

  const run = runPublishedAutomationTick(ctx, { now });
  assert.equal(run.counts.observing, 1, 'only the 26h-old yellow work cools down');
  assert.equal(db.prepare("SELECT observe_state FROM works WHERE id = 'y1'").get().observe_state, 'observed');
  assert.equal(db.prepare("SELECT observe_state FROM works WHERE id = 'y2'").get().observe_state, null);
  assert.equal(run.counts.archived, 1, 'only the 4-day-old published red work is archived');
  const r1 = db.prepare("SELECT review_archived, edit_window_state FROM works WHERE id = 'r1'").get();
  const r2 = db.prepare("SELECT review_archived, edit_window_state FROM works WHERE id = 'r2'").get();
  assert.equal(r1.review_archived, 0, 'red work inside 3-day window stays unarchived');
  assert.equal(r1.edit_window_state, 'editable', 'red work inside 3-day window becomes editable');
  assert.equal(r2.review_archived, 1, 'red work past 3-day window is archived');
  assert.equal(r2.edit_window_state, 'expired', 'red work past 3-day window becomes expired');

  const again = runPublishedAutomationTick(ctx, { now: now + 1000 });
  assert.equal(again.counts.observing, 0, 'cool-down is idempotent');
});

test('lease lock lets only one tick run at a time', () => {
  const { db } = makeDb();
  const a = acquireLease(db, { owner: 'server', now: 1000, ttlMs: 90_000 });
  assert.equal(a, true);
  const b = acquireLease(db, { owner: 'cli', now: 2000, ttlMs: 90_000 });
  assert.equal(b, false, 'second owner must not steal an unexpired lease');
  releaseLease(db);
  const c = acquireLease(db, { owner: 'cli', now: 3000, ttlMs: 90_000 });
  assert.equal(c, true, 'expired/released lease can be taken');

  // 持锁期间 tick 直接跳过
  acquireLease(db, { owner: 'other', now: 500_000, ttlMs: 90_000 });
  const ctx = makeCtx(db);
  const res = runPublishedAutomationTick(ctx, { now: 500_000 });
  assert.equal(res.skipped, 'lease_held');
});

test('worker exposes the scheduler status used by the ops panel', () => {
  const { db } = makeDb();
  const ctx = makeCtx(db);
  const worker = new PublishedAutomationWorker(ctx, { intervalMs: 60_000 });
  const st = worker.getStatus();
  assert.equal(st.interval_sec, 60);
  assert.equal(typeof st.next_run_at, 'number');
  assert.equal(st.outbox_backlog, 0);
});

test('W115: ops automation panel is read-only and wired to the scheduler status endpoint', async () => {
  const appJs = readAllFrontendJs();
  const appCss = readAllFrontendCss();
  const router = fs.readFileSync(path.join(ROOT, 'src/http/router.mjs'), 'utf8');
  const ops = fs.readFileSync(path.join(ROOT, 'src/api/ops.mjs'), 'utf8');

  assert.match(router, /'\/api\/ops\/automation'/, 'automation status route must be registered');
  assert.match(ops, /export async function handleOpsAutomation/, 'handler must exist');
  assert.match(appJs, /apiFetch\('\/api\/ops\/automation'\)/, 'ops page must fetch the scheduler status');
  assert.match(appJs, /class: 'panel vm-auto-panel', id: 'card-automation'/, 'panel must be mounted with a stable id');
  assert.match(appJs, /text: '下次检查'/, 'panel must show the next check time in Chinese');
  assert.match(appJs, /补发队列/, 'panel must show the outbox backlog');
  assert.match(appJs, /上线后观察/, 'panel must show how many works cooled down');
  // 只读：面板里不允许出现按钮
  const block = appJs.slice(appJs.indexOf('function buildAutomationCard('), appJs.indexOf('// —— 自动化调度面板：原地刷新'));
  assert.equal(/el\('button'/.test(block), false, 'automation panel must be read-only (no buttons)');
  assert.match(appCss, /\.vm-auto-panel\s*\{[^}]*border-radius/, 'panel must have its own styles');
});


test('W117: cooled-down works show a neutral 上线后观察 chip instead of a yellow warning', () => {
  const appJs = readAllFrontendJs();
  assert.match(appJs, /workOrLevel\.observe_state === 'observed'/, 'level chip must honour the cool-down flag');
  assert.match(appJs, /text: '上线后观察'/, 'cooled-down works must render the neutral label');
  // 该分支必须在 yellow 判断之前，避免又冒出黄灯
  const idxObserve = appJs.indexOf("workOrLevel.observe_state === 'observed'");
  const idxYellow = appJs.indexOf("level === 'yellow'");
  assert.ok(idxObserve > 0 && (idxYellow === -1 || idxObserve < idxYellow), 'observe branch must win over the yellow chip');
});


test('W118: “today” is computed in Asia/Shanghai, never from UTC ISO slices', () => {
  const appJs = readAllFrontendJs();
  assert.match(appJs, /function todayShanghaiStr\(ms = Date\.now\(\)\)/, 'frontend must own a Shanghai day helper');
  // 取「今天」的两处已改掉 UTC 写法
  const todayUsages = appJs.match(/new Date\(\)\.toISOString\(\)\.slice\(0, ?10\)/g) || [];
  assert.equal(todayUsages.length, 0, 'no “today” may come from a UTC ISO slice');
  assert.match(appJs, /Date\.parse\(`\$\{todayShanghaiStr\(\)\}T00:00:00\+08:00`\)/, 'calendar today must be parsed as +08:00');
});

test('W122: kb auto-recovery only kicks in after 3 consecutive failures and backs off', async () => {
  const mod = await import('../src/lib/kb-recovery.mjs');
  const { db } = makeDb();
  const audits = [];
  let healthy = false;
  const ctx = {
    db,
    kb: { health: async () => ({ status: healthy ? 'ok' : 'offline' }) },
    audit: { record: (r) => audits.push(r) },
  };
  const rec = new mod.KbRecovery(ctx, { warmupMs: 0, failuresToTrigger: 3, maxAttempts: 2, backoffMs: 0, verifyTimeoutMs: 60, verifyEveryMs: 10 });

  await rec.tick();
  await rec.tick();
  assert.equal(rec.getStatus().status, 'ok', 'jitter must not trigger a restart');
  assert.equal(rec.getStatus().failures, 2);

  // 第三次失败 → 判定掉线；本机是 macOS 但 label 不存在，kickstart 会失败 → 进入退避/重试
  await rec.tick();
  const st = rec.getStatus();
  assert.notEqual(st.status, 'ok', 'three failures must leave the ok state');
  assert.ok(st.attempts >= 1, 'a recovery attempt must be recorded');

  // 健康时绝不重启
  healthy = true;
  await rec.tick();
  assert.equal(rec.getStatus().status, 'ok');
  assert.equal(rec.getStatus().failures, 0);
  assert.ok(audits.some((a) => a.action === 'kb_auto_recover'), 'recovery attempts must be audited');
});


test('W123: kb recovery uses 30s probes, a 45s verify window, and records who healed it', async () => {
  const mod = await import('../src/lib/kb-recovery.mjs');
  const { db } = makeDb();
  let healthy = false;
  const ctx = { db, kb: { health: async () => ({ state: healthy ? 'ok' : 'offline' }) }, audit: { record() {} } };
  const rec = new mod.KbRecovery(ctx, { warmupMs: 0, verifyTimeoutMs: 60, verifyEveryMs: 10, backoffMs: 0, maxAttempts: 2 });
  const st0 = rec.getStatus();
  assert.equal(st0.status, 'ok');

  // 默认参数：30s 探测、连续 3 次、45s 验证窗口
  const src = fs.readFileSync(path.join(ROOT, 'src/lib/kb-recovery.mjs'), 'utf8');
  assert.match(src, /intervalMs = 30_000/, 'probe interval must be 30s');
  assert.match(src, /failuresToTrigger = 3/, 'three consecutive failures must be required');
  assert.match(src, /verifyTimeoutMs = 45_000/, 'verify window must be 45s');

  await rec.tick();
  assert.equal(rec.getStatus().status, 'ok', 'a single failure is jitter only');

  // 单次抖动后恢复：不归因（收紧后的语义，见 W125）
  healthy = true;
  await rec.tick();
  assert.equal(rec.getStatus().last_recovered_by, null, 'jitter recovery must not be attributed');
});

test('W125: only a real trip (failures >= 3) is attributed; jitter keeps 正常', async () => {
  const mod = await import('../src/lib/kb-recovery.mjs');
  const { db } = makeDb();
  let healthy = false;
  const ctx = { db, kb: { health: async () => ({ state: healthy ? 'ok' : 'offline' }) }, audit: { record() {} } };

  // 场景 A：单次抖动 → 恢复后不写 by
  const a = new mod.KbRecovery(ctx, { warmupMs: 0, failuresToTrigger: 3 });
  await a.tick();
  healthy = true;
  await a.tick();
  assert.equal(a.getStatus().status, 'ok');
  assert.equal(a.getStatus().last_recovered_by, null, 'jitter must not be attributed');

  // 场景 B：判定过掉线后由外部（launchd）救起
  healthy = false;
  const b = new mod.KbRecovery(ctx, { warmupMs: 0, failuresToTrigger: 3, maxAttempts: 0, backoffMs: 0 });
  b._state.tripped = true; // 模拟已判定掉线、但恢复不是我们触发的
  b._state.failures = 3;
  healthy = true;
  await b.tick();
  assert.equal(b.getStatus().last_recovered_by, 'launchd', 'a real trip healed externally must be attributed to launchd');
});

test('W124: startup warm-up suppresses failures for 60s, then normal tripping resumes', async () => {
  const mod = await import('../src/lib/kb-recovery.mjs');
  const { db } = makeDb();
  const ctx = { db, kb: { health: async () => ({ state: 'offline' }) }, audit: { record() {} } };
  const rec = new mod.KbRecovery(ctx, { warmupMs: 120, verifyTimeoutMs: 20, verifyEveryMs: 5, backoffMs: 0, maxAttempts: 2 });

  // warm-up 内：失败不累加
  await rec.tick();
  await rec.tick();
  const warm = rec.getStatus();
  assert.equal(warm.failures, 0, 'warm-up failures must not accumulate');
  assert.equal(warm.status, 'ok', 'warm-up must not flip to recovering');
  assert.ok(Number(warm.warmup_until) > 0, 'warmup_until must be recorded for the UI');
  assert.ok(Number(warm.warmup_skip_at) > 0, 'skipped probes must be recorded');

  // warm-up 结束后：连续 3 次失败照常触发
  await new Promise((r) => setTimeout(r, 160));
  await rec.tick();
  await rec.tick();
  await rec.tick();
  const after = rec.getStatus();
  assert.ok(after.attempts >= 1 || after.status !== 'ok', 'after warm-up three failures must trip recovery');
});


test('W126: KB panel label decays back to 正常 after the recovery window', () => {
  const appJs = readAllFrontendJs();
  assert.match(appJs, /function kbRecoveryLabel\(rec\)/, 'panel label must be a pure helper');
  assert.match(appJs, /启动观察中/, 'warm-up state must read 启动观察中');
  assert.match(appJs, /已恢复（工作台）/, 'workbench-healed state must be labelled');
  assert.match(appJs, /已自愈（launchd）/, 'launchd-healed state must be labelled');
  assert.match(appJs, /Date\.now\(\) - 3 \* 60_000/, 'attribution must decay after 3 minutes');
});
