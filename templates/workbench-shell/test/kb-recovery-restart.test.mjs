// 2.11.0 · P10：kb-recovery 重启复位（R1）8 条断言。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {openDb} from '../src/db.mjs';
import {KbRecovery} from '../src/lib/kb-recovery.mjs';

const OPT = {warmupMs: 0, failuresToTrigger: 3, maxAttempts: 3, backoffMs: 0, verifyTimeoutMs: 20, verifyEveryMs: 5};

function mkDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kbr-'));
  return openDb(path.join(dir, 'wb.sqlite'));
}
function readState(db) {
  const r = db.prepare('SELECT value_json FROM workbench_kv WHERE key = ?').get('kb_recovery_state');
  return r ? JSON.parse(String(r.value_json)) : null;
}
function mkCtx(db, isHealthy, restart) {
  return {
    db,
    kb: {health: async () => ({status: isHealthy() ? 'ok' : 'offline'})},
    audit: {record() {}},
    adapters: {supervisor: {mode: 'launchd', restart}},
  };
}
function seedFailed(db, extra = {}) {
  const rec = new KbRecovery(mkCtx(db, () => false, async () => ({ok: true})), OPT);
  Object.assign(rec._state, {status: 'failed', attempts: 3, failures: 3, tripped: true, run_id: 'old-run-id', ...extra});
  rec._save();
  return readState(db);
}

test('A7-①② failed/3 → 新例复位 attempts=0、boot_resets 计 1、run_id 落库已换，supervisor.restart 被调一次', async () => {
  const db = mkDb();
  seedFailed(db);
  let restarts = 0;
  const rec = new KbRecovery(mkCtx(db, () => false, async () => { restarts += 1; return {ok: true}; }), OPT);
  const st = rec.getStatus();
  assert.equal(st.attempts, 0);
  assert.equal(st.failures, 0);
  assert.equal(st.status, 'recovering');
  assert.equal(st.boot_resets.length, 1);
  const persisted = readState(db);
  assert.equal(persisted.run_id, st.run_id);
  assert.notEqual(persisted.run_id, 'old-run-id');
  assert.equal(persisted.boot_resets.length, 1);
  await rec.tick(); await rec.tick(); await rec.tick();
  assert.equal(restarts, 1, '失败重启复位后第一次恢复尝试应调用 supervisor.restart');
});

test('A7-③ 同一进程到 3 次仍 failed，随后短路不再重启', async () => {
  const db = mkDb();
  seedFailed(db);
  let restarts = 0;
  const rec = new KbRecovery(mkCtx(db, () => false, async () => { restarts += 1; return {ok: true}; }), OPT);
  for (let i = 0; i < 30 && rec.getStatus().status !== 'failed'; i++) await rec.tick();
  assert.equal(rec.getStatus().status, 'failed');
  assert.equal(rec.getStatus().attempts, 3);
  const n = restarts;
  await rec.tick();
  assert.equal(restarts, n, '同进程 failed/3 短路，不再发新重启');
});

test('A7-④ 24h 内第 4 次 failed 重启不复位（保持 failed，last_error=重启复位达上限）', () => {
  const db = mkDb();
  const now = Date.now();
  seedFailed(db, {boot_resets: [now - 1000, now - 2000, now - 3000]});
  const rec = new KbRecovery(mkCtx(db, () => false, async () => ({ok: true})), OPT);
  assert.equal(rec.getStatus().status, 'failed');
  assert.equal(rec.getStatus().attempts, 3);
  assert.equal(rec.getStatus().last_error, '重启复位达上限');
  assert.equal(rec.getStatus().boot_resets.length, 3);
});

test('A7-⑤ 窗内 <3 次允许复位；窗外旧计数不占额度', () => {
  const db = mkDb();
  const now = Date.now();
  seedFailed(db, {boot_resets: [now - 1000, now - 2000]});
  const a = new KbRecovery(mkCtx(db, () => false, async () => ({ok: true})), OPT);
  assert.equal(a.getStatus().attempts, 0);
  assert.equal(a.getStatus().boot_resets.length, 3);

  const db2 = mkDb();
  seedFailed(db2, {boot_resets: [now - 25 * 3600 * 1000, now - 26 * 3600 * 1000, now - 27 * 3600 * 1000]});
  const b = new KbRecovery(mkCtx(db2, () => false, async () => ({ok: true})), OPT);
  assert.equal(b.getStatus().attempts, 0, '24h 窗外的旧计数不算额度');
  assert.equal(b.getStatus().boot_resets.length, 1);
});

test('A7-⑥ 连续 3 次健康重启不耗额度：之后 failed 重启仍能复位', () => {
  const db = mkDb();
  const ctx = mkCtx(db, () => true, async () => ({ok: true}));
  let rec = new KbRecovery(ctx, OPT);
  for (let i = 0; i < 3; i++) rec = new KbRecovery(ctx, OPT);
  assert.equal(rec.getStatus().status, 'ok');
  assert.equal((rec.getStatus().boot_resets || []).length, 0, '健康重启不 push boot_resets');
  Object.assign(rec._state, {status: 'failed', attempts: 3, failures: 3, tripped: true});
  rec._save();
  const after = new KbRecovery(ctx, OPT);
  assert.equal(after.getStatus().attempts, 0, '健康重启不耗额度，failed 重启仍复位');
  assert.equal(after.getStatus().boot_resets.length, 1);
});

test('A7-⑦ 健康恢复后 boot_resets 清空', async () => {
  const db = mkDb();
  seedFailed(db);
  let healthy = false;
  const rec = new KbRecovery(mkCtx(db, () => healthy, async () => ({ok: true})), OPT);
  assert.equal(rec.getStatus().boot_resets.length, 1);
  healthy = true;
  await rec.tick();
  assert.equal(rec.getStatus().status, 'ok');
  assert.deepEqual(rec.getStatus().boot_resets, []);
  assert.deepEqual(readState(db).boot_resets, []);
});

test('A7-⑧ 首次初始化（attempts=0）不计 boot_resets', () => {
  const db = mkDb();
  const rec = new KbRecovery(mkCtx(db, () => true, async () => ({ok: true})), OPT);
  assert.equal(rec.getStatus().attempts, 0);
  assert.equal(rec.getStatus().status, 'ok');
  assert.deepEqual(rec.getStatus().boot_resets, []);
});

test('A7-补充 缺 serviceName（skipped no_service_name）不再永久 failed，按退避受 maxAttempts 约束', async () => {
  const db = mkDb();
  const ctx = mkCtx(db, () => false, async () => ({ok: false, skipped: 'no_service_name'}));
  const rec = new KbRecovery(ctx, OPT);
  await rec.tick(); await rec.tick(); await rec.tick();
  assert.equal(rec.getStatus().attempts, 1);
  assert.notEqual(rec.getStatus().status, 'failed', 'no_service_name 不应一步到 failed');
  assert.equal(rec.getStatus().last_error, '未配置守护服务，跳过自动重启');
  for (let i = 0; i < 20 && rec.getStatus().status !== 'failed'; i++) await rec.tick();
  assert.equal(rec.getStatus().attempts, 3);
  assert.equal(rec.getStatus().status, 'failed');
});
