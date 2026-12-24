// 2.13.0 · 本地知识库引擎（Tier 2 最小闭环）：SQLite FTS5 全文索引 / 检索 / 消化卡候选。
// 索引与 vault 物理分离：~/.dsbot-hive/kb/index.sqlite（0700 目录 / 0600 文件含 -wal/-shm）。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {parseFrontmatter, fmString, fmScore} from './kb-frontmatter.mjs';
import {assertVault, isInside, safeRelPath, safeSlug, openExclusiveNoFollow, listVaultFiles, obsDocId, KbPathError} from './kb-path.mjs';
import {loadVec, validVecCount, vec0RowCount, hasVecTable, vecDeleteByPath} from './kb-vector.mjs';
import {assertPrivateVault} from './kb-private.mjs';
import {ensureStateFilesStrict, privateStatus} from './private-fs.mjs';

let DatabaseSync = null;
let sqliteErr = null;
try { ({DatabaseSync} = await import('node:sqlite')); } catch (e) { sqliteErr = e; }
// R9 §4.4：同一进程内首次两段都通过后，后续写不再起 Python；不设 TTL，进程退出即失。
const ensured = new Map();

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

export function assertSqlite() {
  if (!DatabaseSync) throw new Error('KB_ENGINE_NO_SQLITE: 需要 Node ≥22.19 的 node:sqlite（当前不可用）');
}

export function probeFts5() {
  if (process.env.KB_ENGINE_FORCE_SCAN === '1') return false;
  try {
    assertSqlite();
    const db = new DatabaseSync(':memory:');
    db.exec("CREATE VIRTUAL TABLE t USING fts5(c, tokenize='trigram')");
    db.prepare('INSERT INTO t(c) VALUES (?)').run('知识库检索测试');
    const r = db.prepare("SELECT rowid FROM t WHERE t MATCH ?").all('知识库');
    db.close();
    return r.length > 0;
  } catch { return false; }
}

function chmodDb(p) {
  for (const s of ['', '-wal', '-shm']) {
    const f = p + s;
    try { if (fs.existsSync(f)) fs.chmodSync(f, 0o600); } catch {}
  }
}

export function openIndex(stateDir, {readOnly = false} = {}) {
  assertSqlite();
  const dir = path.resolve(stateDir);
  const alreadyEnsured = !readOnly && process.platform === 'win32' && ensured.has(dir);
  if (!readOnly) {
    fs.mkdirSync(dir, {recursive: true, mode: 0o700});
    try { fs.chmodSync(dir, 0o700); } catch {}
  }
  const file = path.join(dir, 'index.sqlite');
  if (readOnly && !fs.existsSync(file)) return null;
  let strictPre = null;
  if (!readOnly && process.platform === 'win32' && !alreadyEnsured) {
    strictPre = ensureStateFilesStrict(dir);
    if (strictPre.ok !== true) throw new KbPathError('KB_STATE_DIR_UNSAFE','知识库索引目录未通过私有 ACL 校验（需 NTFS；或把 --state 指到用户目录内）');
  }
  let strictPost = null;
  const oldUmask = process.umask(0o077);
  let db;
  try {
    db = new DatabaseSync(file, {readOnly, allowExtension: true});
  } finally { process.umask(oldUmask); }
  if (!readOnly) {
    db.exec('PRAGMA journal_mode=WAL');
    db.exec('PRAGMA synchronous=NORMAL');
    db.exec('PRAGMA busy_timeout=3000');
    db.exec(`CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS files(
        path TEXT PRIMARY KEY, sha256 TEXT NOT NULL, size INTEGER NOT NULL, mtime_ms INTEGER NOT NULL,
        title TEXT NOT NULL DEFAULT '', doc_type TEXT NOT NULL DEFAULT '', value_score INTEGER,
        sensitivity TEXT NOT NULL DEFAULT 'internal');
      CREATE TABLE IF NOT EXISTS chunks(
        chunk_id INTEGER PRIMARY KEY, path TEXT NOT NULL, ord INTEGER NOT NULL,
        heading TEXT NOT NULL DEFAULT '', text TEXT NOT NULL, char_start INTEGER NOT NULL, char_end INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS chunks_path ON chunks(path);`);
    // 2.14.0 v1→v2：只加表与 meta 键（vec_chunks 元数据表；vec0_chunks 仅扩展加载成功时建）
    db.exec(`CREATE TABLE IF NOT EXISTS vec_chunks(
      chunk_id INTEGER PRIMARY KEY, path TEXT NOT NULL, dim INTEGER NOT NULL, model TEXT NOT NULL,
      sha256 TEXT NOT NULL, created_at INTEGER NOT NULL);`);
    if (probeFts5()) {
      try { db.exec("CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(heading, text, tokenize='trigram')"); } catch {}
    }
    // 2.14.0 §5.1 rule3：读旧状态（可能被 2.13.0 写回 user_version=1/schema=1/engine=2.13.0）→ 降级 fts + needsRebuild
    let prevUv = 1; try { prevUv = Number(db.prepare('PRAGMA user_version').get().user_version) || 0; } catch {}
    const prevEngine = getMeta(db, 'engine_version');
    const prevSchema = Number(getMeta(db, 'schema_version') || 0);
    const downgraded = prevUv < 2 || (prevEngine && prevEngine !== '2.14.0') || (prevSchema && prevSchema < 2);
    let vec = {ok: false};
    try { vec = loadVec(db); } catch {}
    if (vec.ok) {
      try { db.exec("CREATE VIRTUAL TABLE IF NOT EXISTS vec0_chunks USING vec0(chunk_id INTEGER PRIMARY KEY, embedding float[512] distance_metric=cosine)"); }
      catch { vec = {ok: false}; }
    }
    setMeta(db, 'vector_extension', vec.ok ? String(vec.version || 'sqlite-vec') : 'none');
    if (downgraded) { setMeta(db, 'vector_mode', 'fts'); setMeta(db, 'vector_needs_rebuild', '1'); }
    else if (!getMeta(db, 'vector_mode')) setMeta(db, 'vector_mode', 'fts');
    if (!getMeta(db, 'vector_model')) setMeta(db, 'vector_model', 'none');
    if (!getMeta(db, 'vector_dim')) setMeta(db, 'vector_dim', '0');
    if (!getMeta(db, 'vector_built_chunks')) setMeta(db, 'vector_built_chunks', '0');
    db.exec('PRAGMA user_version=2');
    if (process.platform === 'win32') {
      if (alreadyEnsured) {
        strictPost = ensured.get(dir);
      } else {
        strictPost = ensureStateFilesStrict(dir);
        if (strictPost.ok !== true) { try { db.close(); } catch {} throw new KbPathError('KB_STATE_DIR_UNSAFE','知识库索引目录未通过私有 ACL 校验（需 NTFS；或把 --state 指到用户目录内）'); }
        ensured.set(dir, strictPost);
      }
    }
  } else {
    try { loadVec(db); } catch {}   // readOnly 也要加载扩展才能读 vec0_chunks（hybrid/verify）
  }
  chmodDb(file);
  const o = {db, file, dir};
  if (!readOnly) o.strictEvidence = process.platform === 'win32' ? strictPost : {ok: null, mode: 'n/a', files: []};
  return o;
}

export function setMeta(db, k, v) {
  db.prepare('INSERT INTO meta(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v));
}
export function getMeta(db, k) {
  try { const r = db.prepare('SELECT value FROM meta WHERE key=?').get(k); return r ? r.value : null; } catch { return null; }
}

export function getUserVersion(db) { try { return Number(db.prepare('PRAGMA user_version').get().user_version) || 0; } catch { return 0; } }

export function pendingCount(db) {
  if (!hasVecTable(db)) return 0;
  try {
    return db.prepare(`SELECT COUNT(*) c FROM chunks c JOIN files f ON f.path=c.path
      LEFT JOIN vec_chunks v ON v.chunk_id=c.chunk_id AND v.path=c.path AND v.sha256=f.sha256
      WHERE v.chunk_id IS NULL`).get().c;
  } catch { return 0; }
}

// 2.14.0 §5.1 生效向量状态：三条全成立且 pending=0 才 hybrid，否则一律 fts
export function effectiveVectorState(db) {
  const uv = getUserVersion(db);
  const engine = getMeta(db, 'engine_version') || '';
  const schema = Number(getMeta(db, 'schema_version') || 0) || 0;
  const stored = getMeta(db, 'vector_mode') || 'fts';
  const built = Number(getMeta(db, 'vector_built_chunks') || 0) || 0;
  const flag = getMeta(db, 'vector_needs_rebuild') === '1';
  const valid = validVecCount(db); const v0 = vec0RowCount(db); const pending = pendingCount(db);
  const needsRebuild = flag || uv < 2 || (engine && engine !== '2.14.0') || (schema && schema < 2);
  let mode = 'fts';
  if (!needsRebuild && stored === 'hybrid' && built === valid && valid > 0 && v0 === valid && pending === 0) mode = 'hybrid';
  return {mode, storedMode: stored, needsRebuild, extension: getMeta(db, 'vector_extension') || 'none',
    model: getMeta(db, 'vector_model') || 'none', dim: Number(getMeta(db, 'vector_dim') || 0) || 0,
    builtChunks: built, validChunks: valid, vec0Rows: v0, pending};
}

// ---- 切片：按 Markdown 标题切块；>1200 字符按空行再分 ----
export function chunkMarkdown(body) {
  const text = String(body || '');
  const out = [];
  const heads = [];
  const re = /^(#{1,3})[ \t]+(.+?)\s*$/gm;
  let m;
  while ((m = re.exec(text)) !== null) heads.push({at: m.index, end: m.index + m[0].length, title: m[2].trim()});
  const sections = [];
  if (!heads.length) sections.push({heading: '', start: 0, content: text});
  else {
    if (heads[0].at > 0) sections.push({heading: '', start: 0, content: text.slice(0, heads[0].at)});
    for (let i = 0; i < heads.length; i++) {
      const s = heads[i].end;
      const e = i + 1 < heads.length ? heads[i + 1].at : text.length;
      sections.push({heading: heads[i].title, start: s, content: text.slice(s, e)});
    }
  }
  let ord = 0;
  for (const sec of sections) {
    const content = sec.content.replace(/^\r?\n/, '');
    if (!content.trim()) continue;
    if (content.length <= 1200) {
      out.push({heading: sec.heading, text: content.trim(), char_start: sec.start, char_end: sec.start + content.length, ord: ord++});
    } else {
      const parts = content.split(/\n\s*\n/);
      let buf = ''; let bufStart = sec.start;
      const push = (b, st) => { if (b.trim()) { out.push({heading: sec.heading, text: b.trim(), char_start: st, char_end: st + b.length, ord: ord++}); } };
      let curStart = sec.start;
      for (const p of parts) {
        if (buf && (buf.length + p.length + 2) > 1200) { push(buf, curStart); curStart = curStart + buf.length; buf = p; }
        else buf = buf ? buf + '\n\n' + p : p;
      }
      if (buf) push(buf, curStart);
    }
  }
  return out;
}

// ---- 索引 ----
export function indexVault({vault, stateDir, includeInbox = false, state = null, mode = 'public'}) {
  const vaultReal = mode === 'private' ? assertPrivateVault(vault, state) : assertVault(vault, state);
  const o = openIndex(stateDir);
  const {db, file} = o;
  const strictEvidence = o.strictEvidence;
  const t0 = Date.now();
  const fts = probeFts5();
  const scan = listVaultFiles(vaultReal, {includeInbox});
  const warnings = [...scan.warnings];
  const seen = new Map();
  let skipped = 0;
  for (const rel of scan.files) {
    let raw; let st;
    try { st = fs.statSync(path.join(vaultReal, rel)); raw = fs.readFileSync(path.join(vaultReal, rel)); } catch { continue; }
    const {data, body} = parseFrontmatter(raw.toString('utf8'));
    if (mode !== 'private' && String(data.sensitivity || '').toLowerCase() === 'private') { skipped++; continue; }
    seen.set(rel, {sha: sha(raw), size: st.size, mtime: Math.round(st.mtimeMs), data, body});
  }
  const prev = new Map(db.prepare('SELECT path,sha256,size,mtime_ms FROM files').all().map((r) => [r.path, r]));
  let added = 0, updated = 0, removed = 0;
  const delChunks = (rel) => {
    if (fts) db.prepare('DELETE FROM chunks_fts WHERE rowid IN (SELECT chunk_id FROM chunks WHERE path=?)').run(rel);
    db.prepare('DELETE FROM chunks WHERE path=?').run(rel);
    try { vecDeleteByPath(db, rel); } catch {}   // 2.14.0 §5.1 rule2：改/删 chunk 同步清 vec 行
  };
  const insFile = db.prepare('INSERT INTO files(path,sha256,size,mtime_ms,title,doc_type,value_score,sensitivity) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(path) DO UPDATE SET sha256=excluded.sha256,size=excluded.size,mtime_ms=excluded.mtime_ms,title=excluded.title,doc_type=excluded.doc_type,value_score=excluded.value_score,sensitivity=excluded.sensitivity');
  const insChunk = db.prepare('INSERT INTO chunks(path,ord,heading,text,char_start,char_end) VALUES (?,?,?,?,?,?)');
  const insFts = fts ? db.prepare('INSERT INTO chunks_fts(rowid, heading, text) VALUES (?,?,?)') : null;
  let chunkCount = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const [rel, rec] of seen) {
      const p = prev.get(rel);
      const meta = {title: fmString(rec.data.title), doc_type: fmString(rec.data.doc_type) || 'note', score: fmScore(rec.data.value_score), sens: fmString(rec.data.sensitivity) || 'internal'};
      if (p && p.sha256 === rec.sha) {
        if (p.mtime_ms !== rec.mtime) db.prepare('UPDATE files SET mtime_ms=? WHERE path=?').run(rec.mtime, rel);
        continue;
      }
      if (p) { delChunks(rel); updated++; } else added++;
      insFile.run(rel, rec.sha, rec.size, rec.mtime, meta.title, meta.doc_type, meta.score, meta.sens);
      for (const c of chunkMarkdown(rec.body)) {
        const r = insChunk.run(rel, c.ord, c.heading, c.text, c.char_start, c.char_end);
        if (fts) insFts.run(Number(r.lastInsertRowid), c.heading, c.text);
        chunkCount++;
      }
    }
    for (const rel of prev.keys()) if (!seen.has(rel)) { delChunks(rel); db.prepare('DELETE FROM files WHERE path=?').run(rel); removed++; }
    setMeta(db, 'schema_version', '2'); setMeta(db, 'engine_version', '2.14.0');
    if (mode === 'private') setMeta(db, 'private', '1'); else if (getMeta(db, 'private') === null) setMeta(db, 'private', '0');
    setMeta(db, 'vault_path', vaultReal); setMeta(db, 'built_at', String(Date.now()));
    setMeta(db, 'fts5', fts ? '1' : '0'); setMeta(db, 'last_index_ms', String(Date.now() - t0));
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    db.close(); throw e;
  }
  const totalChunks = db.prepare('SELECT COUNT(*) c FROM chunks').get().c;
  db.close();
  chmodDb(file);
  return {ok: true, added, updated, removed, skipped, chunks: totalChunks, fts5: fts, mode: fts ? 'fts' : 'scan', durationMs: Date.now() - t0, vault: vaultReal, warnings, strict: strictEvidence};
}

// ---- 检索 ----
function likeEscape(s) { return String(s).replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_'); }

function mapHit(h) {
  return {doc_id: obsDocId(h.path), path: h.path, title: h.title || '', heading: h.heading || '',
    snippet: h.snip || '', score: Number(h.score) || 0, sha256: h.sha256 || '', doc_type: h.doc_type || ''};
}

// §6.7 hybrid 排序（写死）：K=max(40,limit*4)；score = 0.6/(60+rank_f) + 0.4/(60+rank_v)；三重校验后才计分
function hybridMerge(db, ftsRows, qvec, K, lim) {
  const vr = loadVec(db);
  if (!vr.ok) return null;
  const bytes = Buffer.from(qvec.buffer, qvec.byteOffset, qvec.byteLength);
  const vrows = db.prepare('SELECT chunk_id, distance FROM vec0_chunks WHERE embedding MATCH ? AND k = ?').all(bytes, Math.max(K * 2, 100));
  const q = db.prepare(`SELECT c.chunk_id, c.path, c.heading, c.text, f.sha256, f.doc_type, f.title
      FROM chunks c JOIN files f ON f.path = c.path
      JOIN vec_chunks v ON v.chunk_id = c.chunk_id AND v.path = c.path AND v.sha256 = f.sha256
     WHERE c.chunk_id = ?`);
  const vtop = [];
  for (const r of vrows) { const x = q.get(r.chunk_id); if (x) vtop.push(x); if (vtop.length >= K) break; }
  if (!vtop.length) return null;
  const fRank = new Map(); ftsRows.forEach((r, i) => { if (!fRank.has(r.chunk_id)) fRank.set(r.chunk_id, i + 1); });
  const vRank = new Map(); vtop.forEach((r, i) => vRank.set(r.chunk_id, i + 1));
  const byId = new Map(); for (const r of ftsRows) byId.set(r.chunk_id, r);
  for (const r of vtop) if (!byId.has(r.chunk_id)) byId.set(r.chunk_id, r);
  const merged = [];
  for (const id of new Set([...fRank.keys(), ...vRank.keys()])) {
    const fr = fRank.has(id) ? fRank.get(id) : Infinity;
    const vrr = vRank.has(id) ? vRank.get(id) : Infinity;
    const score = (fr < Infinity ? 0.6 / (60 + fr) : 0) + (vrr < Infinity ? 0.4 / (60 + vrr) : 0);
    merged.push({id, fr, vrr, score, min: Math.min(fr, vrr), path: byId.get(id).path});
  }
  merged.sort((a, b) => (b.score - a.score) || (a.min - b.min) || String(a.path).localeCompare(String(b.path)));
  return merged.slice(0, lim).map((m) => {
    const h = byId.get(m.id);
    return {...mapHit(h), score: Number(m.score.toFixed(6)), hybrid_score: Number(m.score.toFixed(6)),
      fts_rank: m.fr === Infinity ? null : m.fr, vec_rank: m.vrr === Infinity ? null : m.vrr};
  });
}

export function searchIndex({stateDir, query, limit = 10, vector = 'auto', qvec = null, mode: accessMode = 'public', vault = null, state = null}) {
  if (accessMode === 'private' && vault) assertPrivateVault(vault, state);
  const lim = Math.max(1, Math.min(50, Number(limit) || 10));
  const q = String(query || '').trim();
  if (!q) return {query: q, mode: 'scan', total: 0, hits: []};
  const o = openIndex(stateDir, {readOnly: true});
  if (!o) return {query: q, mode: 'scan', total: 0, hits: []};
  const {db} = o;
  const fts5 = getMeta(db, 'fts5') === '1';
  let mode = 'scan';
  let rows = [];
  let vs = null; try { vs = effectiveVectorState(db); } catch {}
  const hybridWanted = vector !== 'off' && vs && vs.mode === 'hybrid' && qvec && fts5 && q.length >= 3;
  const K = hybridWanted ? Math.max(40, lim * 4) : lim;
  if (fts5 && q.length >= 3) {
    try {
      const phrase = '"' + q.replace(/"/g, '""') + '"';
      rows = db.prepare(`SELECT c.chunk_id, c.path, c.heading, c.text, f.sha256, f.doc_type, f.title,
        bm25(chunks_fts, 1.5, 1.0) AS score, snippet(chunks_fts, -1, '「', '」', '…', 24) AS snip
        FROM chunks_fts JOIN chunks c ON c.chunk_id = chunks_fts.rowid LEFT JOIN files f ON f.path = c.path
        WHERE chunks_fts MATCH ? ORDER BY score LIMIT ?`).all(phrase, K);
      if (rows.length) mode = 'fts';
    } catch { /* fall through to LIKE */ }
  }
  if (mode === 'scan') {
    const pat = '%' + likeEscape(q) + '%';
    const rows2 = db.prepare(`SELECT c.chunk_id, c.path, c.heading, c.text, f.sha256, f.doc_type, f.title
      FROM chunks c LEFT JOIN files f ON f.path = c.path
      WHERE (c.heading || char(10) || c.text) LIKE ? ESCAPE '\\' ORDER BY c.path, c.ord LIMIT ?`).all(pat, lim);
    rows = rows2.map((r) => {
      const text = r.text || '';
      const i = text.toLowerCase().indexOf(q.toLowerCase());
      const snip = i >= 0 ? (i > 12 ? '…' : '') + text.slice(Math.max(0, i - 12), i + 24) + '…' : text.slice(0, 60) + '…';
      return {...r, score: 0, snip};
    });
  }
  let out = null; const warnings = [];
  if (mode === 'fts' && hybridWanted) {
    try { const hy = hybridMerge(db, rows, qvec, K, lim); if (hy) { out = hy; mode = 'hybrid'; } }
    catch (e) { warnings.push('KB_HYBRID_FALLBACK: ' + String(e.message || e).slice(0, 120)); }
  }
  if (!out) out = rows.slice(0, lim).map(mapHit);
  db.close();
  const res = {query: q, mode, total: out.length, hits: out};
  if (warnings.length) res.warnings = warnings;
  return res;
}

export function verifyIndex(stateDir) {
  const o = openIndex(stateDir, {readOnly: true});
  if (!o) return {ok: false, integrity: 'missing', files: 0, chunks: 0, ftsRows: 0, fts5: false, userVersion: 0, vector: null};
  const {db} = o;
  let integrity = 'ok';
  try { integrity = db.prepare('PRAGMA integrity_check').get().integrity_check; } catch (e) { integrity = String(e.message || e); }
  const files = db.prepare('SELECT COUNT(*) c FROM files').get().c;
  const chunks = db.prepare('SELECT COUNT(*) c FROM chunks').get().c;
  const fts5 = getMeta(db, 'fts5') === '1';
  let ftsRows = 0; let ftsOk = true;
  try { if (fts5) ftsRows = db.prepare('SELECT COUNT(*) c FROM chunks_fts').get().c; } catch { ftsOk = false; }
  let vs = null; try { vs = effectiveVectorState(db); } catch {}
  const uv = getUserVersion(db);
  db.close();
  const baseOk = integrity === 'ok' && (!fts5 || (ftsOk && ftsRows === chunks));
  let vectorOk = true;
  if (vs && vs.storedMode === 'hybrid') vectorOk = vs.builtChunks === vs.validChunks && vs.vec0Rows === vs.builtChunks && vs.pending === 0;
  return {ok: baseOk && vectorOk, integrity, files, chunks, ftsRows, fts5, userVersion: uv,
    vector: vs ? {mode: vs.mode, storedMode: vs.storedMode, builtChunks: vs.builtChunks, validChunks: vs.validChunks, vec0Rows: vs.vec0Rows, needsRebuild: vs.needsRebuild} : null};
}


export function statusIndex({stateDir, vault = null, state = null, perms = false}) {
  const file = path.join(path.resolve(stateDir), 'index.sqlite');
  const exists = fs.existsSync(file);
  let info = {path: file, exists, bytes: exists ? fs.statSync(file).size : 0, files: 0, chunks: 0, builtAt: null, integrity: 'missing'};
  let fts5 = false; let warnings = []; let ok = false;
  let vector = {mode: 'fts', extension: 'none', model: 'none', dim: 0, builtChunks: 0, needsRebuild: false};
  let queue = {pending: 0};
  if (exists) {
    try {
      const o = openIndex(stateDir, {readOnly: true}); const {db} = o;
      info.files = db.prepare('SELECT COUNT(*) c FROM files').get().c;
      info.chunks = db.prepare('SELECT COUNT(*) c FROM chunks').get().c;
      info.builtAt = Number(getMeta(db, 'built_at') || 0) || null;
      fts5 = getMeta(db, 'fts5') === '1';
      try { info.integrity = db.prepare('PRAGMA integrity_check').get().integrity_check; } catch (e) { info.integrity = String(e.message || e); }
      let ftsOk = true;
      if (fts5) { try { ftsOk = db.prepare('SELECT COUNT(*) c FROM chunks_fts').get().c === info.chunks; } catch { ftsOk = false; } }
      ok = info.integrity === 'ok' && ftsOk;
      try { const vs = effectiveVectorState(db); vector = {mode: vs.mode, extension: vs.extension, model: vs.model, dim: vs.dim, builtChunks: vs.builtChunks, needsRebuild: vs.needsRebuild}; queue = {pending: vs.pending}; } catch {}
      db.close();
    } catch (e) { warnings.push(String(e.message || e)); }
  }
  const isWin = process.platform === 'win32';
  const permsArr = exists && !isWin ? ['', '-wal', '-shm'].filter((s) => fs.existsSync(file + s)).map((s) => {
    try { return (fs.statSync(file + s).mode & 0o777).toString(8); } catch { return '?'; }
  }) : [];
  let permsChecked = false, permsOk = null, permsMode = 'n/a', permsSource = null, permsFiles = [], permWarning = null;
  if (exists && perms) {
    permsChecked = true;
    const targets = ['', '-wal', '-shm'].filter((s) => fs.existsSync(file + s)).map((s) => file + s).concat(exists ? [path.dirname(file)] : []);
    const ps = privateStatus(targets);
    permsOk = ps.ok; permsMode = ps.mode; permsSource = ps.ok === null ? 'unavailable' : ps.mode;
    permsFiles = ps.files || []; if (ps.warning) { permWarning = ps.warning; warnings.push(ps.warning); }
  } else if (exists && !perms) {
    permsOk = null; permsMode = 'n/a';
  }
  return {ok, version: '2.15.0', vault, index: info, fts5, mode: fts5 ? 'fts' : 'scan', vector, queue,
    private: {configured: !!(state && (state.privateVaultPath || state.private_vault_path))},
    perms: permsArr, permsChecked, permsOk, permsMode, permsSource, permsFiles, warnings};
}

// ---- 文档 ----
export function getDoc(stateDir, id, {vault = null, state = null, mode = 'public'} = {}) {
  if (!vault) throw new KbPathError('KB_VAULT_MISSING', '缺 vault 路径');
  const vaultReal = mode === 'private' ? assertPrivateVault(vault, state) : assertVault(vault, state);
  const o = openIndex(stateDir, {readOnly: true});
  if (!o) throw new KbPathError('KB_NOT_FOUND', '索引不存在');
  const {db} = o;
  let rel = null;
  try {
    if (typeof id === 'string' && /^obs_[0-9a-f]{16}$/.test(id)) {
      for (const r of db.prepare('SELECT path FROM files').all()) if (obsDocId(r.path) === id) { rel = r.path; break; }
    } else rel = safeRelPath(String(id));
  } catch (e) { db.close(); throw e; }
  if (!rel) { db.close(); throw new KbPathError('KB_NOT_FOUND', '文档不存在'); }
  const row = db.prepare('SELECT * FROM files WHERE path=?').get(rel);
  db.close();
  if (!row) throw new KbPathError('KB_NOT_FOUND', '未索引文档');
  const full = path.resolve(vaultReal, rel);
  if (!isInside(full, vaultReal)) throw new KbPathError('KB_BAD_PATH', '路径越界');
  const st = fs.lstatSync(full);
  if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1) throw new KbPathError('KB_BAD_PATH', '非普通文件');
  const real = fs.realpathSync(full);
  if (!isInside(real, vaultReal)) throw new KbPathError('KB_BAD_PATH', 'realpath 越界');
  const raw = fs.readFileSync(full);
  const {data, body} = parseFrontmatter(raw.toString('utf8'));
  const content_sha256 = sha(raw);
  return {
    doc_id: obsDocId(rel), rel_path: rel, path: rel, title: row.title || fmString(data.title) || rel,
    doc_type: row.doc_type || 'note', summary: fmString(data.summary), content_sha256,
    frontmatter: {title: fmString(data.title), summary: fmString(data.summary), source_platform: fmString(data.source_platform),
      source_url: fmString(data.source_url), captured_at: fmString(data.captured_at), tags: data.tags || [],
      entities: data.entities || [], value_score: row.value_score ?? fmScore(data.value_score),
      author: fmString(data.author), media_kind: fmString(data.media_kind)},
    source_platform: fmString(data.source_platform), source_url: fmString(data.source_url),
    external_id: fmString(data.external_id), captured_at: fmString(data.captured_at),
    updated_at: fmString(data.updated_at), value_score: row.value_score ?? fmScore(data.value_score),
    tags: data.tags || [], entities: data.entities || [], body_markdown: body, content: body,
  };
}

// ---- 消化卡候选 ----
function readNote(vaultReal, rel) {
  const raw = fs.readFileSync(path.join(vaultReal, rel));
  const {data, body} = parseFrontmatter(raw.toString('utf8'));
  return {data, body, sha: sha(raw)};
}

export function digestCandidates({vault, stateDir = null, date = null, limit = 20, state = null}) {
  const vaultReal = assertVault(vault, state);
  const day = date || new Date().toISOString().slice(0, 10);
  // 与 index 同一边界：复用 listVaultFiles（lstat 不跟链接、nlink===1、realpath 在 vault 内、只收 .md）。
  // allowProposed 只为读 _Proposed 去重集合；indexVault 仍排除 _Proposed。
  const scan = listVaultFiles(vaultReal, {includeInbox: true, allowProposed: true});
  const inbox = scan.files.filter((f) => f.startsWith('00_Inbox/'));
  const wikiFiles = scan.files.filter((f) => f.startsWith('10_Wiki/Digests/') || f.startsWith('10_Wiki/_Proposed/'));
  // 去重集合：Digests 与 _Proposed 的 source_url / external_id / linked_work_id
  const seen = new Set();
  for (const p of wikiFiles) {
    try { const {data} = readNote(vaultReal, p); for (const k of ['source_url', 'external_id', 'linked_work_id']) if (data[k]) seen.add(k + ':' + String(data[k])); } catch {}
  }
  const cands = []; const deduped = [];
  for (const rel of inbox) {
    let n; try { n = readNote(vaultReal, rel); } catch { continue; }
    if (String(n.data.sensitivity || '').toLowerCase() === 'private') continue;
    const dt = fmString(n.data.doc_type) || 'note';
    if (!['source', 'concept'].includes(dt)) continue;
    if (fmString(n.data.status) && fmString(n.data.status) !== 'raw') continue;
    const vs = fmScore(n.data.value_score) ?? 3;
    if (vs < 3) continue;
    const item = {path: rel, title: fmString(n.data.title) || rel, value_score: vs, summary: fmString(n.data.summary),
      topics: Array.isArray(n.data.topics) ? n.data.topics : [], sha256: n.sha,
      source_url: fmString(n.data.source_url), external_id: fmString(n.data.external_id), captured_at: fmString(n.data.captured_at)};
    const dup = ['source_url', 'external_id', 'linked_work_id'].some((k) => n.data[k] && seen.has(k + ':' + String(n.data[k])));
    if (dup) { deduped.push(item); continue; } // 已有 Digest/_Proposed 同源 → 不再列为候选
    cands.push(item);
  }
  cands.sort((a, b) => (b.value_score - a.value_score) || String(b.captured_at).localeCompare(String(a.captured_at)) || a.path.localeCompare(b.path));
  const existing = wikiFiles.filter((p) => p.startsWith('10_Wiki/_Proposed/') && p.includes('digest-' + day));
  const lim = Math.max(1, Math.min(50, Number(limit) || 20));
  return {date: day, candidates: cands.slice(0, lim), existing, deduped};
}

export function writeProposals({vault, date = null, limit = 3, state = null}) {
  const vaultReal = assertVault(vault, state);
  const day = date || new Date().toISOString().slice(0, 10);
  const {candidates, deduped} = digestCandidates({vault, date: day, limit: 50, state});
  const propDir = path.join(vaultReal, '10_Wiki', '_Proposed');
  let st; try { st = fs.lstatSync(propDir); } catch { st = null; }
  if (st && (st.isSymbolicLink() || !st.isDirectory())) throw new KbPathError('KB_BAD_PATH', '_Proposed 必须是真实目录');
  if (!st) fs.mkdirSync(propDir, {recursive: true, mode: 0o700});
  const propReal = fs.realpathSync(propDir);
  if (!isInside(propReal, vaultReal)) throw new KbPathError('KB_BAD_PATH', '_Proposed 越界');
  const written = []; const skipped = [];
  for (const c of candidates.slice(0, Math.max(1, Math.min(50, Number(limit) || 3)))) {
    const slug = safeSlug(c.title, c.path);
    const name = `digest-${day}-${slug}.md`;
    const fm = ['---', 'doc_type: digest', 'schema_version: 1', 'status: raw', `value_score: ${c.value_score}`,
      'summary: ""', 'topics: []', 'converted_to_topic: false',
      c.source_url ? `source_url: ${JSON.stringify(c.source_url)}` : null,
      c.external_id ? `external_id: ${JSON.stringify(c.external_id)}` : null,
      `source_path: ${JSON.stringify(c.path)}`, `created: ${day}`, '---', ''].filter((x) => x !== null).join('\n');
    const body = `# ${day}-${c.title}\n\n## 一句话结论\n\n## 要点\n\n## 出处\n\n- ${c.path}\n`;
    try {
      const ok = openExclusiveNoFollow(propReal, name, Buffer.from(fm + body, 'utf8'));
      if (ok) written.push('10_Wiki/_Proposed/' + name); else skipped.push('10_Wiki/_Proposed/' + name);
    } catch (e) { skipped.push('10_Wiki/_Proposed/' + name + ' (' + (e.code || e.message) + ')'); }
  }
  // 已被 Digests/_Proposed 去重的候选不写；同日同名提案已存在时仍按「已存在 → skip」报出（幂等可观测）。
  for (const d of deduped) {
    const name = `digest-${day}-${safeSlug(d.title, d.path)}.md`;
    if (fs.existsSync(path.join(propReal, name))) skipped.push('10_Wiki/_Proposed/' + name);
  }
  return {written, skipped, deduped: deduped.length};
}

// ---- /inspirations 集合：00_Inbox 未 private 的笔记，按 value_score 降序 ----
export function listInspirations({vault, limit = 50, state = null}) {
  const vaultReal = assertVault(vault, state);
  const scan = listVaultFiles(vaultReal, {includeInbox: true});
  const items = [];
  for (const rel of scan.files.filter((f) => f.startsWith('00_Inbox/'))) {
    let n; try { n = readNote(vaultReal, rel); } catch { continue; }
    if (String(n.data.sensitivity || '').toLowerCase() === 'private') continue;
    const vs = fmScore(n.data.value_score) ?? 3;
    items.push({doc_id: obsDocId(rel), id: obsDocId(rel), path: rel, title: fmString(n.data.title) || rel,
      summary: fmString(n.data.summary), value_score: vs, source_platform: fmString(n.data.source_platform),
      source_url: fmString(n.data.source_url), external_id: fmString(n.data.external_id),
      captured_at: fmString(n.data.captured_at), topics: Array.isArray(n.data.topics) ? n.data.topics : [],
      doc_type: fmString(n.data.doc_type) || 'note'});
  }
  items.sort((a, b) => (b.value_score - a.value_score) || String(b.captured_at).localeCompare(String(a.captured_at)) || a.path.localeCompare(b.path));
  const lim = Math.max(1, Math.min(50, Number(limit) || 50));
  return {items: items.slice(0, lim), next_cursor: null};
}
