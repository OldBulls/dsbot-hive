#!/usr/bin/env node
// 2.14.0 · 编译子进程：pending 推算 → 分批小事务写 vec_chunks/vec0_chunks；compile.lock（崩溃回收）。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const lockPath = (stateDir) => path.join(path.resolve(stateDir), 'compile.lock');
const nowMs = () => Date.now();
export const STALE_MS = 120_000;

export function readLock(stateDir) {
  try { return JSON.parse(fs.readFileSync(lockPath(stateDir), 'utf8')); } catch { return null; }
}

function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return !(e && e.code === 'ESRCH'); }
}

export function isStale(lock, now = nowMs()) {
  if (!lock) return false;
  if (!lock.pid || !pidAlive(lock.pid)) return true;                       // ① pid 已死
  if (Number(now) - Number(lock.heartbeatAt || 0) > STALE_MS) return true;  // ② 心跳过期 120s
  if (Number(lock.startedAt || 0) < Number(now) - os.uptime() * 1000) return true; // ③ 重启前旧锁
  return false;
}

// 获取编译锁：O_CREAT|O_EXCL|O_NOFOLLOW 写 JSON；EEXIST → stale 判定 → rename 旧锁 + 重建（token 校验，重试一次）
export function acquireCompileLock(stateDir, {now = nowMs(), token = crypto.randomBytes(8).toString('hex')} = {}) {
  fs.mkdirSync(path.resolve(stateDir), {recursive: true, mode: 0o700});
  const lp = lockPath(stateDir);
  const payload = () => JSON.stringify({pid: process.pid, startedAt: now, heartbeatAt: now, token});
  const create = () => { try { const fd = fs.openSync(lp, fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY | (fs.constants.O_NOFOLLOW || 0), 0o600); fs.writeFileSync(fd, payload()); fs.closeSync(fd); return true; } catch (e) { if (e.code === 'EEXIST') return false; throw e; } };
  if (create()) return {ok: true, token, path: lp};
  const cur = readLock(stateDir);
  if (cur && !isStale(cur, now)) return {ok: false, reason: 'KB_COMPILE_BUSY', holder: cur};
  // 锁文件损坏（半写/坏 JSON → readLock null 但文件仍在）：当 stale 接管，不能永久 BUSY 死锁（W1840 P2-5）
  if (!cur && fs.existsSync(lp)) {
    try { fs.renameSync(lp, lp + '.stale.' + now); } catch {}
    if (create()) return {ok: true, token, path: lp, tookOver: true, corrupt: true};
    return {ok: false, reason: 'KB_COMPILE_BUSY'};
  }
  // stale → 原子接管：rename 走旧锁，再重建（最多重试一次）
  try { if (cur) fs.renameSync(lp, lp + '.stale.' + now); } catch {}
  if (create()) return {ok: true, token, path: lp, tookOver: true};
  return {ok: false, reason: 'KB_COMPILE_BUSY'};
}

export function releaseCompileLock(stateDir, token) {
  try {
    const cur = readLock(stateDir);
    if (cur && cur.token === token) fs.unlinkSync(lockPath(stateDir));
  } catch {}
}

export function heartbeatCompileLock(stateDir, token, now = nowMs()) {
  try {
    const cur = readLock(stateDir);
    if (!cur || cur.token !== token) return false;
    cur.heartbeatAt = now;
    fs.writeFileSync(lockPath(stateDir), JSON.stringify(cur));
    return true;
  } catch { return false; }
}

export function pruneStale(stateDir, keep = 3) {
  try {
    const dir = path.resolve(stateDir);
    const names = fs.readdirSync(dir).filter((n) => n.startsWith('compile.lock.stale.')).sort();
    while (names.length > keep) { try { fs.unlinkSync(path.join(dir, names.shift())); } catch {} }
  } catch {}
}

export function pendingRows(db, limit = 100000) {
  try {
    return db.prepare(`SELECT c.chunk_id, c.path, c.heading, c.text, f.sha256
      FROM chunks c JOIN files f ON f.path = c.path
      LEFT JOIN vec_chunks v ON v.chunk_id = c.chunk_id AND v.path = c.path AND v.sha256 = f.sha256
      WHERE v.chunk_id IS NULL ORDER BY c.chunk_id LIMIT ?`).all(limit);
  } catch { return []; }
}

// 核心：runCompile。embedBatch(texts)=>Promise<Float32Array[]> 可注入（测试用假嵌入）。
export async function runCompile({stateDir, embedBatch = null, batch = 64, limit = null, now = nowMs(), model = 'bge-small-zh-v1.5', dim = 512} = {}) {
  const t0 = nowMs();
  const kb = await import('./lib/kb-index.mjs');
  const {openIndex, setMeta, getMeta} = kb;
  let o;
  try { o = openIndex(stateDir); } catch (e) { return {ok: false, reason: 'KB_INDEX_OPEN_FAILED: ' + String(e.message || e).slice(0, 100), pending: 0, done: 0, failed: 0, skipped: 0, durationMs: 0}; }
  const {db} = o;
  try {
    const ext = getMeta(db, 'vector_extension');
    let hasVec0 = false; try { hasVec0 = !!db.prepare("SELECT name FROM sqlite_master WHERE name='vec0_chunks'").get(); } catch {}
    if (!hasVec0) { db.close(); return {ok: false, reason: 'KB_VECTOR_UNAVAILABLE', pending: 0, done: 0, failed: 0, skipped: 0, durationMs: nowMs() - t0}; }
    const lock = acquireCompileLock(stateDir, {now});
    if (!lock.ok) { db.close(); return {ok: false, reason: lock.reason, pending: 0, done: 0, failed: 0, skipped: 0, durationMs: nowMs() - t0}; }
    const token = lock.token;
    try {
      if (!embedBatch) return {ok: false, reason: 'KB_VECTOR_UNAVAILABLE', pending: pendingRows(db, limit || 100000).length, done: 0, failed: 0, skipped: 0, durationMs: nowMs() - t0};
      // 2.14.0 §5.1 rule3：compile 以 sha 判 stale 全量重建 —— 先清掉三重校验不通过的 vec_chunks 行与孤儿 vec0 行
      try {
        const validIds = new Set(db.prepare(`SELECT v.chunk_id id FROM vec_chunks v JOIN chunks c ON c.chunk_id=v.chunk_id AND c.path=v.path
          JOIN files f ON f.path=c.path AND v.sha256=f.sha256`).all().map((r) => Number(r.id)));
        const allVecIds = db.prepare('SELECT chunk_id id FROM vec0_chunks').all().map((r) => Number(r.id));
        for (const id of allVecIds) if (!validIds.has(id)) { try { db.prepare('DELETE FROM vec0_chunks WHERE chunk_id=?').run(BigInt(id)); } catch {} }
        const allMeta = db.prepare('SELECT chunk_id id FROM vec_chunks').all().map((r) => Number(r.id));
        for (const id of allMeta) if (!validIds.has(id)) { try { db.prepare('DELETE FROM vec_chunks WHERE chunk_id=?').run(id); } catch {} }
      } catch {}
      let rows = pendingRows(db, limit || 100000);
      const pending0 = rows.length;
      let done = 0, failed = 0;
      for (let i = 0; i < rows.length; i += batch) {
        const chunk = rows.slice(i, i + batch);
        let vecs;
        try { vecs = await embedBatch(chunk.map((r) => (r.heading ? r.heading + '\n' : '') + r.text)); } catch (e) {
          if (String(e && e.message || e).includes('KB_VECTOR_UNAVAILABLE')) return {ok: false, reason: 'KB_VECTOR_UNAVAILABLE', pending: pending0, done, failed: failed + chunk.length, skipped: 0, durationMs: nowMs() - t0};
          failed += chunk.length; heartbeatCompileLock(stateDir, token); continue;
        }
        if (!Array.isArray(vecs) || vecs.length !== chunk.length) { failed += chunk.length; continue; }
        db.exec('BEGIN IMMEDIATE');
        try {
          const insMeta = db.prepare('INSERT OR REPLACE INTO vec_chunks(chunk_id,path,dim,model,sha256,created_at) VALUES (?,?,?,?,?,?)');
          const insVec = db.prepare('INSERT INTO vec0_chunks(chunk_id, embedding) VALUES (?,?)');
          const delVec = db.prepare('DELETE FROM vec0_chunks WHERE chunk_id=?');
          for (let j = 0; j < chunk.length; j++) {
            const r = chunk[j]; const v = vecs[j];
            insMeta.run(r.chunk_id, r.path, dim, model, r.sha256, nowMs());
            try { delVec.run(BigInt(r.chunk_id)); } catch {}   // vec0 不支持 INSERT OR REPLACE：先删旧行
            insVec.run(BigInt(r.chunk_id), Buffer.from(v.buffer, v.byteOffset, v.byteLength));
          }
          db.exec('COMMIT'); done += chunk.length;
        } catch (e) { try { db.exec('ROLLBACK'); } catch {} failed += chunk.length; }
        heartbeatCompileLock(stateDir, token);   // 每批之间显式心跳（不做定时器）
        await new Promise((r) => setImmediate(r));
      }
      // 完成：有效向量数=built → vector_mode hybrid；否则若仍有 pending 则保持 fts
      const valid = kb.effectiveVectorState(db).validChunks;
      if (failed === 0) {
        setMeta(db, 'schema_version', '2'); setMeta(db, 'engine_version', '2.14.0');
        setMeta(db, 'vector_model', model); setMeta(db, 'vector_dim', String(dim));
        setMeta(db, 'vector_built_chunks', String(valid));
        setMeta(db, 'vector_mode', valid > 0 ? 'hybrid' : 'fts');
        setMeta(db, 'vector_needs_rebuild', '0');
      } else { setMeta(db, 'vector_mode', 'fts'); setMeta(db, 'vector_needs_rebuild', '1'); }
      return {ok: failed === 0, pending: pending0, done, failed, skipped: 0, durationMs: nowMs() - t0};
    } finally { releaseCompileLock(stateDir, token); db.close(); }
  } catch (e) { try { db.close(); } catch {} return {ok: false, reason: String(e.message || e).slice(0, 120), pending: 0, done: 0, failed: 0, skipped: 0, durationMs: nowMs() - t0}; }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
  const stateDir = opt('--state', path.join(os.homedir(), '.dsbot-hive', 'kb'));
  const batch = Number(opt('--batch', '64'));
  const limit = opt('--limit', null) ? Number(opt('--limit')) : null;
  const embed = await import('./lib/kb-embed.mjs');
  const eb = (() => { try { return embed.embedAvailable() ? embed.embedBatchViaWorker : null; } catch { return null; } })();
  const r = await runCompile({stateDir, batch, limit, embedBatch: eb || null, model: embed.MODEL_NAME, dim: embed.DIM});
  console.log(JSON.stringify(r));
  process.exit(0);
}
