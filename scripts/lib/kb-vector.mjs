// 2.14.0 · sqlite-vec 扩展：三级取得（随包平台资产 → 显式 ext install → fail-open 回 FTS5）+ SHA-256 校验。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import https from 'node:https';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..', '..');
export const ASSET_DIR = path.join(ROOT, 'assets', 'sqlite-vec');
export const EXT_HOME = process.env.KB_EMBED_HOME ? path.join(process.env.KB_EMBED_HOME, 'ext') : path.join(os.homedir(), '.dsbot-hive', 'kb-embed', 'ext');

const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

export function platformKey(platform = process.platform, arch = process.arch) {
  const a = arch === 'x64' ? 'x86_64' : arch === 'arm64' ? 'arm64' : arch;
  if (platform === 'darwin') return 'darwin-' + a;
  if (platform === 'linux') return 'linux-' + a;
  if (platform === 'win32') return 'win32-' + (arch === 'x64' ? 'amd64' : a);
  return platform + '-' + a;
}
export function extFileName(platform = process.platform) {
  return platform === 'win32' ? 'vec0.dll' : platform === 'darwin' ? 'vec0.dylib' : 'vec0.so';
}

export function readManifest() {
  try { return JSON.parse(fs.readFileSync(path.join(ASSET_DIR, 'manifest.json'), 'utf8')); } catch { return null; }
}

function statOk(file) {
  try { const st = fs.lstatSync(file); return st.isFile() && !st.isSymbolicLink() && st.nlink === 1; } catch { return false; }
}

// 候选顺序：env KB_VEC_EXT → ~/.dsbot-hive/kb-embed/ext（ext install）→ 随包 assets
export function candidateExtFiles(opts = {}) {
  if (process.env.KB_VEC_DISABLE === '1') return [];            // 测试注入：无扩展
  const pk = platformKey();
  const fn = extFileName();
  if (process.env.KB_VEC_EXT_ONLY === '1') return process.env.KB_VEC_EXT ? [process.env.KB_VEC_EXT] : []; // 测试注入：只认指定文件（可造假扩展）
  const out = [];
  if (opts.extFile) out.push(opts.extFile);
  if (process.env.KB_VEC_EXT) out.push(process.env.KB_VEC_EXT);
  out.push(path.join(EXT_HOME, pk, fn));
  out.push(path.join(ASSET_DIR, pk, fn));
  return out;
}

export function resolveExtFile(opts = {}) {
  const man = readManifest();
  for (const f of candidateExtFiles(opts)) {
    if (!statOk(f)) continue;
    let b; try { b = fs.readFileSync(f); } catch { continue; }
    const h = sha256(b);
    const want = man && man.platforms && man.platforms[platformKey()] && man.platforms[platformKey()].sha256;
    if (want && h !== want) continue; // 哈希不符 → 不用（fail-open）
    return {file: f, sha256: h, size: b.length, verified: !!want};
  }
  return null;
}

export function vecStatus(opts = {}) {
  const r = resolveExtFile(opts);
  const man = readManifest();
  return {available: !!r, platform: platformKey(), file: r ? r.file : null, sha256: r ? r.sha256 : null,
    version: man && man.version ? man.version : 'none'};
}

// 在已打开的 DatabaseSync 上尝试加载 sqlite-vec；任何失败都返回 {ok:false}，绝不抛给基础检索。
export function loadVec(db, opts = {}) {
  const r = resolveExtFile(opts);
  if (!r) return {ok: false, reason: 'KB_VEC_EXT_UNAVAILABLE'};
  try {
    db.loadExtension(r.file);
    let version = null;
    try { version = db.prepare('SELECT vec_version() v').get().v; } catch {}
    return {ok: true, file: r.file, sha256: r.sha256, version: version || (readManifest() || {}).version || ''};
  } catch (e) {
    return {ok: false, reason: 'KB_VEC_EXT_LOAD_FAILED: ' + String(e.message || e).slice(0, 120)};
  }
}

// 写一批向量：vec_chunks（元数据）+ vec0_chunks（向量）。rows: [{chunk_id,path,dim,model,sha256}], vecs: Float32Array[]
export function vecInsertBatch(db, rows, vecs) {
  const insMeta = db.prepare('INSERT OR REPLACE INTO vec_chunks(chunk_id,path,dim,model,sha256,created_at) VALUES (?,?,?,?,?,?)');
  const insVec = db.prepare('INSERT OR REPLACE INTO vec0_chunks(chunk_id, embedding) VALUES (?,?)');
  const now = Date.now();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]; const v = vecs[i];
    insMeta.run(r.chunk_id, r.path, r.dim, r.model, r.sha256, now);
    insVec.run(BigInt(r.chunk_id), Buffer.from(v.buffer, v.byteOffset, v.byteLength));
  }
  return rows.length;
}

export function vecDeleteByPath(db, rel) {
  try {
    const ids = db.prepare('SELECT chunk_id FROM vec_chunks WHERE path=?').all(rel).map((x) => x.chunk_id);
    for (const id of ids) { try { db.prepare('DELETE FROM vec0_chunks WHERE chunk_id=?').run(id); } catch {} }
    db.prepare('DELETE FROM vec_chunks WHERE path=?').run(rel);
  } catch {}
}

// 三重校验后的有效向量行计数（§5.1）
export function validVecCount(db) {
  try {
    return db.prepare(`SELECT COUNT(*) c FROM vec_chunks v JOIN chunks c ON c.chunk_id=v.chunk_id AND c.path=v.path
      JOIN files f ON f.path=c.path AND v.sha256=f.sha256`).get().c;
  } catch { return 0; }
}
export function vec0RowCount(db) {
  try { return db.prepare('SELECT COUNT(*) c FROM vec0_chunks').get().c; } catch { return 0; }
}
export function hasVecTable(db) {
  try { return !!db.prepare("SELECT name FROM sqlite_master WHERE name='vec0_chunks'").get(); } catch { return false; }
}

// ---- 显式按需镜像下载：ext install --mirror github|cn（W1840 P2-7）----
const RELEASE = 'v0.1.9';
const ASSET_SUFFIX = {'darwin-arm64': 'macos-aarch64', 'darwin-x86_64': 'macos-x86_64', 'linux-x86_64': 'linux-x86_64', 'linux-aarch64': 'linux-aarch64', 'win32-amd64': 'windows-x86_64'};
export function extAssetName(pk = platformKey()) { const s = ASSET_SUFFIX[pk]; return s ? `sqlite-vec-0.1.9-loadable-${s}.tar.gz` : null; }
export function extMirrorUrl(mirror, pk = platformKey()) {
  const n = extAssetName(pk); if (!n) return null;
  if (mirror === 'github') return `https://github.com/asg017/sqlite-vec/releases/download/${RELEASE}/${n}`;
  if (mirror === 'cn') return `https://gh-proxy.com/https://github.com/asg017/sqlite-vec/releases/download/${RELEASE}/${n}`;
  return null;
}

function httpGetBuf(url, redirects = 5) {
  return new Promise((resolve) => {
    let req;
    try {
      req = https.get(url, {headers: {'User-Agent': 'dsbot-hive-kb/2.14.0'}}, (res) => {
        const sc = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(sc) && res.headers.location && redirects > 0) { res.resume(); resolve(httpGetBuf(new URL(res.headers.location, url).toString(), redirects - 1)); return; }
        if (sc !== 200) { res.resume(); resolve({ok: false, reason: 'KB_EXT_DOWNLOAD_HTTP_' + sc}); return; }
        const chunks = []; res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ok: true, buf: Buffer.concat(chunks)}));
        res.on('error', (e) => resolve({ok: false, reason: 'KB_EXT_DOWNLOAD_FAILED: ' + String(e.message || e).slice(0, 80)}));
      });
    } catch (e) { return resolve({ok: false, reason: 'KB_EXT_DOWNLOAD_FAILED: ' + String(e.message || e).slice(0, 80)}); }
    req.setTimeout(30000, () => { try { req.destroy(new Error('KB_EXT_DOWNLOAD_TIMEOUT')); } catch {} });
    req.on('error', (e) => resolve({ok: false, reason: 'KB_EXT_DOWNLOAD_FAILED: ' + String(e.message || e).slice(0, 80)}));
  });
}

function tarGzFind(buf, basename) {
  let tar; try { tar = zlib.gunzipSync(buf); } catch { return null; }
  let off = 0;
  while (off + 512 <= tar.length) {
    const h = tar.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const name = h.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const size = parseInt(h.subarray(124, 136).toString('ascii').replace(/\0.*$/, '').trim() || '0', 8) || 0;
    const start = off + 512;
    if (path.basename(name) === basename) return tar.subarray(start, start + size);
    off = start + Math.ceil(size / 512) * 512;
  }
  return null;
}

export async function extInstallFromMirror({mirror = 'github'} = {}) {
  const pk = platformKey(); const fn = extFileName();
  const url = extMirrorUrl(mirror, pk);
  if (!url) return {ok: false, reason: 'KB_EXT_MIRROR_UNSUPPORTED', mirror, platform: pk};
  let r = null;
  for (let i = 0; i < 3; i++) { r = await httpGetBuf(url); if (r.ok) break; }
  if (!r || !r.ok) return {ok: false, reason: (r && r.reason) || 'KB_EXT_DOWNLOAD_FAILED', mirror, platform: pk, url};
  const bin = tarGzFind(r.buf, fn);
  if (!bin) return {ok: false, reason: 'KB_EXT_ARCHIVE_NO_BINARY', mirror, platform: pk};
  const h = sha256(bin);
  const man = readManifest();
  const want = man && man.platforms && man.platforms[pk] && man.platforms[pk].sha256;
  if (!want || h !== want) return {ok: false, reason: 'KB_EXT_SHA_MISMATCH', expected: want || null, got: h, mirror, platform: pk};
  const dst = path.join(EXT_HOME, pk, fn);
  fs.mkdirSync(path.dirname(dst), {recursive: true, mode: 0o700});
  fs.writeFileSync(dst + '.tmp', bin, {mode: 0o600}); fs.renameSync(dst + '.tmp', dst);
  return {ok: true, platform: pk, sha256: h, path: dst, mirror};
}
