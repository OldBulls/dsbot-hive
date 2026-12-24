// 2.14.0 · 本地 ONNX 嵌入（bge-small-zh-v1.5，512d）：模型安装/状态 + venv 管理 + 查询嵌入 worker 客户端（LRU 64、超时 3000ms、并发≤2）
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {platformKey} from './kb-vector.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..', '..');
export const EMBED_HOME = process.env.KB_EMBED_HOME || path.join(os.homedir(), '.dsbot-hive', 'kb-embed');
export const MODEL_NAME = 'bge-small-zh-v1.5';
export const MODEL_DIR = path.join(EMBED_HOME, 'models', MODEL_NAME);
export const VENV_DIR = path.join(EMBED_HOME, 'venv');
export const EMBED_PY = path.join(ROOT, 'scripts', 'lib', 'kb-embed.py');
export const MANIFEST = path.join(ROOT, 'assets', 'kb-embed', 'manifest.json');
export const DIM = 512;
export const VENV_MARKER = path.join(VENV_DIR, '.hive-managed');
export const VENV_LOCK = path.join(ROOT, 'assets', 'kb-embed', 'venv-lock.json');

const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

export const venvPython = () => (process.platform === 'win32' ? path.join(VENV_DIR, 'Scripts', 'python.exe') : path.join(VENV_DIR, 'bin', 'python'));

// venv-lock 按设计用 win32-x64；kb-vector.platformKey() 对 Windows 返回 win32-amd64，这里做唯一映射。
export function venvLockKey(platform = process.platform, arch = process.arch) {
  const k = platformKey(platform, arch);
  if (k === 'win32-amd64') return 'win32-x64';
  // kb-vector.platformKey() 对 x64 用 x86_64，而 venv-lock 设计键名用 x64。
  return k.endsWith('-x86_64') ? k.slice(0, -'-x86_64'.length) + '-x64' : k;
}
export function readVenvLock() {
  try {
    const data = JSON.parse(fs.readFileSync(VENV_LOCK, 'utf8'));
    return data && data.schema === 1 && data.platforms && typeof data.platforms === 'object' ? data : null;
  } catch { return null; }
}
export function venvSpec(platform = process.platform, arch = process.arch) {
  const key = venvLockKey(platform, arch);
  const lock = readVenvLock();
  const hit = lock && lock.platforms[key];
  if (hit && ['onnxruntime', 'tokenizers', 'numpy'].every((k) => typeof hit[k] === 'string' && hit[k])) {
    return {key, pinned: true, versions: hit,
      pipSpecs: ['onnxruntime', 'tokenizers', 'numpy'].map((k) => `${k}==${hit[k]}`)};
  }
  return {key, pinned: false, venvUnpinned: true, warning: 'KB_EMBED_PIP_UNPINNED',
    versions: {onnxruntime: '>=1.23,<1.33', tokenizers: '>=0.20,<0.22', numpy: '>=2,<3'},
    pipSpecs: ['onnxruntime>=1.23,<1.33', 'tokenizers>=0.20,<0.22', 'numpy>=2,<3']};
}

function readVenvMarker() {
  try {
    const raw = fs.readFileSync(VENV_MARKER, 'utf8');
    try { const j = JSON.parse(raw); return j && typeof j === 'object' ? j : {}; } catch { return {legacy: raw.trim() === '1'}; }
  } catch { return null; }
}
function writeVenvMarker(meta) {
  try { fs.writeFileSync(VENV_MARKER, JSON.stringify(meta), { mode: 0o600 }); } catch {}
}
export function probeVenv(py = venvPython()) {
  if (!fs.existsSync(py)) return {ok: false, present: false, reason: 'VENV_MISSING'};
  const code = [
    "import json, onnxruntime, tokenizers, numpy",
    "from importlib.metadata import version",
    "print(json.dumps({'onnxruntime': version('onnxruntime'), 'tokenizers': version('tokenizers'), 'numpy': version('numpy')}))",
  ].join('; ');
  const r = spawnSync(py, ['-I', '-X', 'utf8', '-c', code], {encoding: 'utf8', timeout: 15000, windowsHide: true});
  if (r.status !== 0) return {ok: false, present: true, reason: 'VENV_IMPORT_FAILED', detail: String(r.stderr || r.error || '').slice(-300)};
  try { return {ok: true, present: true, versions: JSON.parse(String(r.stdout || '').trim().split('\n').pop())}; }
  catch { return {ok: false, present: true, reason: 'VENV_IMPORT_FAILED', detail: '模块版本文本无法解析'}; }
}

// 最小 child_env（照 local-asr.childEnv 范式）：白名单变量、不继承任何凭据、运行期 HF_HUB_OFFLINE=1
export function embedChildEnv(extra = {}) {
  const keep = ['HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'SYSTEMROOT', 'WINDIR', 'TMP', 'TEMP', 'TMPDIR', 'LANG', 'LC_ALL', 'PROGRAMDATA', 'PROGRAMFILES', 'XDG_CACHE_HOME'];
  const out = {};
  for (const k of keep) if (process.env[k] !== undefined) out[k] = process.env[k];
  out.PATH = process.env.PATH || '';
  out.PYTHONUTF8 = '1';
  out.PYTHONDONTWRITEBYTECODE = '1';
  out.HF_HUB_OFFLINE = '1';
  out.HF_HUB_DISABLE_TELEMETRY = '1';
  out.HF_HUB_DISABLE_IMPLICIT_TOKEN = '1';
  out.PIP_NO_INPUT = '1';
  out.PIP_DISABLE_PIP_VERSION_CHECK = '1';
  return {...out, ...extra};
}

export function readEmbedManifest() { try { return JSON.parse(fs.readFileSync(process.env.KB_EMBED_MANIFEST || MANIFEST, 'utf8')); } catch { return null; } }
const manifestHasFiles = (man) => !!(man && man.files && Object.keys(man.files).length > 0);

export function embedStatus() {
  const man = readEmbedManifest();
  const need = ['model.onnx', 'tokenizer.json'];
  const modelInstalled = need.every((f) => fs.existsSync(path.join(MODEL_DIR, f)));
  const py = venvPython();
  const probe = probeVenv(py);
  const venvReady = probe.ok;
  const onnxVersion = probe.versions?.onnxruntime || null;
  const marker = readVenvMarker() || {};
  const spec = venvSpec();
  const manifestOk = manifestHasFiles(man);
  return {ok: true, model: MODEL_NAME, modelInstalled, venvReady, onnxVersion, dim: DIM, manifest: manifestOk,
    versions: probe.versions || null, pipSource: marker.pipSource || null,
    venvUnpinned: marker.venvUnpinned === true || marker.venvUnpinned === 1 || spec.venvUnpinned === true,
    venvReason: probe.present && !probe.ok ? (probe.reason || 'VENV_IMPORT_FAILED') : null,
    manifestFiles: manifestOk ? Object.keys(man.files).length : 0,
    vectorMode: modelInstalled && venvReady ? 'ready' : 'fts'};
}

export function embedAvailable() {
  const s = embedStatus();
  return s.modelInstalled && s.venvReady;
}

// ---- 专用 venv：python -m venv + pip install onnxruntime tokenizers（.hive-managed 标记）----
export function pickBasePython() {
  const cands = [process.env.KB_EMBED_PYTHON, 'python3', 'python'].filter(Boolean);
  for (const c of cands) {
    try { const r = spawnSync(c, ['-I', '--version'], {encoding: 'utf8', timeout: 10000, windowsHide: true}); if (r.status === 0 && /Python 3\.\d+/.test((r.stdout || '') + (r.stderr || ''))) return c; } catch {}
  }
  return null;
}

function buildVenv({pipIndex, timeoutMs, sourceTimeoutMs}) {
  const py = venvPython();
  const base = pickBasePython();
  if (!base) return {ok: false, reason: 'KB_EMBED_PYTHON_MISSING', hint: '需系统 python3 创建专用 venv（可设 KB_EMBED_PYTHON）'};
  fs.mkdirSync(path.dirname(VENV_DIR), {recursive: true, mode: 0o700});
  let r = spawnSync(base, ['-I', '-m', 'venv', VENV_DIR], {encoding: 'utf8', timeout: Math.min(timeoutMs, 120000), windowsHide: true});
  if (r.status !== 0) return {ok: false, reason: 'KB_EMBED_VENV_CREATE_FAILED', stderr: String(r.stderr || r.error || '').slice(-200)};
  const spec = venvSpec();
  const provisional = {schema: 1, status: 'installing', platform: spec.key, versions: spec.versions, venvUnpinned: !spec.pinned};
  writeVenvMarker(provisional);
  // 源顺序：显式 KB_EMBED_PIP_INDEX → 阿里云 → pypi；每源独立总预算，超时/失败就换下一个。
  const indexes = [];
  for (const idx of [pipIndex, 'https://mirrors.aliyun.com/pypi/simple', 'https://pypi.org/simple']) if (idx && !indexes.includes(idx)) indexes.push(idx);
  let lastErr = '';
  for (const idx of indexes) {
    const args = ['-I', '-m', 'pip', '--isolated', 'install', '--no-input', '--no-cache-dir', '--only-binary=:all:',
      '--timeout', '30', '--retries', '2', '--index-url', idx, ...spec.pipSpecs];
    r = spawnSync(py, args, {encoding: 'utf8', timeout: sourceTimeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024});
    if (r.status === 0) {
      writeVenvMarker({...provisional, status: 'installed', pipSource: idx});
      return {ok: true, python: py, pipSource: idx, pipIndex: idx, versions: spec.versions,
        pipSpecs: spec.pipSpecs, venvUnpinned: !spec.pinned};
    }
    lastErr = String(r.stderr || r.error || '').slice(-300);
  }
  return {ok: false, reason: 'KB_EMBED_PIP_FAILED', stderr: lastErr, pipSource: null, venvUnpinned: !spec.pinned};
}

export function ensureVenv({pipIndex = process.env.KB_EMBED_PIP_INDEX || null, timeoutMs = 900000,
  sourceTimeoutMs = Math.min(180000, timeoutMs)} = {}) {
  const py = venvPython();
  const first = probeVenv(py);
  const spec = venvSpec();
  if (first.ok) {
    const marker = readVenvMarker() || {};
    return {ok: true, created: false, python: py, versions: first.versions,
      pipSource: marker.pipSource || null, pipIndex: marker.pipSource || null,
      pipSpecs: spec.pipSpecs, venvUnpinned: spec.venvUnpinned === true || marker.venvUnpinned === true,
      ...(spec.venvUnpinned ? {warning: spec.warning} : {})};
  }
  if (first.present) {
    if (!readVenvMarker()) {
      return {ok: false, reason: 'VENV_IMPORT_FAILED', detail: first.detail || first.reason,
        vendored: false, hint: 'venv 缺 import 自检且不是 .hive-managed 自建目录，拒绝删除重建'};
    }
    // created:false 时也必须做 import 自检；半成品只在 .hive-managed 标记下允许删掉重建一次。
    try { fs.rmSync(VENV_DIR, {recursive: true, force: true}); } catch (e) {
      return {ok: false, reason: 'VENV_IMPORT_FAILED', detail: String(e.message || e)};
    }
  }
  const built = buildVenv({pipIndex, timeoutMs, sourceTimeoutMs});
  if (!built.ok) return built;
  const after = probeVenv(py);
  if (!after.ok) return {ok: false, reason: 'VENV_IMPORT_FAILED', detail: after.detail || after.reason,
    created: true, pipSource: built.pipSource, versions: built.versions};
  const marker = readVenvMarker() || {};
  writeVenvMarker({...marker, status: 'ready', versions: after.versions, pipSource: built.pipSource,
    platform: spec.key, venvUnpinned: built.venvUnpinned === true});
  return {ok: true, created: true, python: py, pipSource: built.pipSource, pipIndex: built.pipSource,
    versions: after.versions, pipSpecs: spec.pipSpecs, venvUnpinned: built.venvUnpinned === true,
    ...(built.venvUnpinned ? {warning: spec.warning} : {})};
}

// ---- 真下载：https.get 流式 → .part → 逐文件 SHA-256 校验 → 原子改名。socket 空闲超时 30s、重试 2 次 ----
function httpDownload(url, tmp, {timeoutMs = 30000, redirects = 5} = {}) {
  return new Promise((resolve) => {
    let u; try { u = new URL(url); } catch { return resolve({ok: false, reason: 'KB_EMBED_DOWNLOAD_BAD_URL'}); }
    const mod = u.protocol === 'http:' ? http : https;
    let req;
    try {
      req = mod.get(u, {headers: {'User-Agent': 'dsbot-hive-kb/2.14.0'}}, (res) => {
        const sc = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(sc) && res.headers.location && redirects > 0) {
          res.resume();
          resolve(httpDownload(new URL(res.headers.location, url).toString(), tmp, {timeoutMs, redirects: redirects - 1}));
          return;
        }
        if (sc !== 200) { res.resume(); resolve({ok: false, reason: 'KB_EMBED_DOWNLOAD_HTTP_' + sc}); return; }
        const ws = fs.createWriteStream(tmp, {mode: 0o600});
        let got = 0;
        res.on('data', (c) => { got += c.length; });
        res.on('error', (e) => { try { ws.destroy(); } catch {} resolve({ok: false, reason: 'KB_EMBED_DOWNLOAD_FAILED: ' + String(e.message || e).slice(0, 100)}); });
        ws.on('error', (e) => resolve({ok: false, reason: 'KB_EMBED_DOWNLOAD_FAILED: ' + String(e.message || e).slice(0, 100)}));
        ws.on('finish', () => ws.close(() => resolve({ok: true, bytes: got})));
        res.pipe(ws);
      });
    } catch (e) { return resolve({ok: false, reason: 'KB_EMBED_DOWNLOAD_FAILED: ' + String(e.message || e).slice(0, 100)}); }
    req.setTimeout(timeoutMs, () => { try { req.destroy(new Error('KB_EMBED_DOWNLOAD_TIMEOUT')); } catch {} });
    req.on('error', (e) => resolve({ok: false, reason: 'KB_EMBED_DOWNLOAD_FAILED: ' + String(e.message || e).slice(0, 100)}));
  });
}

async function downloadWithRetry(url, tmp, {timeoutMs = 30000, retries = 2} = {}) {
  let last = {ok: false, reason: 'KB_EMBED_DOWNLOAD_FAILED'};
  for (let i = 0; i <= retries; i++) {
    try { fs.rmSync(tmp, {force: true}); } catch {}
    const r = await httpDownload(url, tmp, {timeoutMs});
    if (r.ok) return r;
    last = r;
  }
  try { fs.rmSync(tmp, {force: true}); } catch {}
  return last;
}

function mirrorUrl(man, meta, name, mirror) {
  if (meta.urls && meta.urls[mirror]) return meta.urls[mirror];
  const base = man.mirrors && man.mirrors[mirror];
  if (base) return base.replace(/\/+$/, '') + '/' + (meta.path || name);
  return null;
}

// 模型安装：--file <本地目录> 或 --mirror hf-mirror|modelscope（显式动作才联网）；逐文件 SHA-256 对 manifest 校验，原子改名。
// 一并把专用 venv 建好（ensureVenv，pip install onnxruntime + tokenizers）；withVenv:false 可跳过。
export async function modelInstall({mirror = 'hf-mirror', file = null, force = false, timeoutMs = 30000, retries = 2, withVenv = true, pipIndex = undefined, venvTimeoutMs = 900000} = {}) {
  const man = readEmbedManifest();
  if (!manifestHasFiles(man)) return {ok: false, reason: 'KB_EMBED_MANIFEST_MISSING', hint: '无 assets/kb-embed/manifest.json 或 files 为空（需两镜像各下一次逐文件一致才写）'};
  fs.mkdirSync(MODEL_DIR, {recursive: true, mode: 0o700});
  const files = Object.entries(man.files);
  let bytes = 0; let downloaded = 0; let reused = 0;
  for (const [name, meta] of files) {
    const dst = path.join(MODEL_DIR, name);
    const tmp = dst + '.part';
    if (!force && fs.existsSync(dst)) {
      const h = sha256(fs.readFileSync(dst));
      if (!meta.sha256 || h === meta.sha256) { bytes += fs.statSync(dst).size; reused++; continue; }
    }
    if (file) {
      const expected = String(meta.path || name);
      const relCandidates = [...new Set([expected, path.basename(expected), name])].filter(Boolean);
      if (path.isAbsolute(expected) || relCandidates.some((r) => r.split(/[\\/]/).includes('..'))) {
        return {ok: false, reason: 'KB_EMBED_FILE_BAD_PATH', file: name, expected};
      }
      const src = relCandidates.map((r) => path.join(file, r)).find((p) => fs.existsSync(p) && fs.statSync(p).isFile());
      if (!src) {
        return {ok: false, reason: 'KB_EMBED_FILE_MISSING', file: name, expected,
          expectedPaths: [expected, path.basename(expected)],
          message: `缺少 ${name}：期望路径 ${expected} 或 ${path.basename(expected)}`};
      }
      const buf = fs.readFileSync(src);
      const h = sha256(buf);
      if (meta.sha256 && h !== meta.sha256) return {ok: false, reason: 'KB_EMBED_SHA_MISMATCH', file: name, expected: meta.sha256, got: h};
      fs.writeFileSync(tmp, buf, {mode: 0o600}); fs.renameSync(tmp, dst);
      bytes += buf.length; downloaded++;
      continue;
    }
    if (mirror === 'local') return {ok: false, reason: 'KB_EMBED_FILE_REQUIRED', hint: 'local 模式须给 --file <本地模型目录>'};
    const url = mirrorUrl(man, meta, name, mirror);
    if (!url) return {ok: false, reason: 'KB_EMBED_MIRROR_UNKNOWN', mirror, file: name};
    const r = await downloadWithRetry(url, tmp, {timeoutMs, retries});
    if (!r.ok) return {ok: false, reason: r.reason || 'KB_EMBED_DOWNLOAD_FAILED', file: name, mirror, url};
    const h = sha256(fs.readFileSync(tmp));
    if (meta.sha256 && h !== meta.sha256) { try { fs.rmSync(tmp, {force: true}); } catch {} return {ok: false, reason: 'KB_EMBED_SHA_MISMATCH', file: name, expected: meta.sha256, got: h}; }
    fs.renameSync(tmp, dst);
    bytes += r.bytes || fs.statSync(dst).size; downloaded++;
  }
  const out = {ok: true, model: MODEL_NAME, dim: DIM, sha256: (man.files['model.onnx'] || {}).sha256 || null,
    license: man.license || 'Apache-2.0', mirror: file ? 'local' : mirror, bytes, downloaded, reused};
  if (withVenv) {
    const v = ensureVenv(pipIndex ? {pipIndex, timeoutMs: venvTimeoutMs} : {timeoutMs: venvTimeoutMs});
    out.venv = v;
    if (!v.ok) { out.ok = false; out.reason = v.reason || 'KB_EMBED_VENV_FAILED'; }
  }
  return out;
}

// ---- 查询嵌入 LRU（进程内、64 条、键 sha256(normalizedQuery + '\0' + modelSha)）----
export function modelShaFromManifest() {
  const man = readEmbedManifest();
  return (man && man.files && man.files['model.onnx'] && man.files['model.onnx'].sha256) || '';
}

export class QueryEmbedder {
  constructor({stateDir = null, timeoutMs = Number(process.env.KB_QUERY_EMBED_TIMEOUT_MS || 3000), maxInflight = 2, maxQueue = 8, workerCmd = null} = {}) {
    this.timeoutMs = Math.min(5000, Math.max(100, Number(timeoutMs) || 3000));
    this.maxInflight = maxInflight; this.maxQueue = maxQueue;
    this.cache = new Map(); this.cacheMax = 64;
    this.worker = null; this.seq = 0; this.pending = new Map();
    this.inflight = 0; this.queue = []; this.coldStarted = false;
    this.workerCmd = workerCmd; // 测试注入：[cmd, ...args]；缺省 = 专用 venv 的 kb-embed.py --worker
  }
  _cacheKey(q) { return sha256(q.replace(/\s+/g, ' ').toLowerCase() + '\0' + modelShaFromManifest()); }
  _cacheGet(k) { if (!this.cache.has(k)) return null; const v = this.cache.get(k); this.cache.delete(k); this.cache.set(k, v); return v; }
  _cachePut(k, v) { if (this.cache.has(k)) this.cache.delete(k); this.cache.set(k, v); if (this.cache.size > this.cacheMax) this.cache.delete(this.cache.keys().next().value); }
  async query(text) {
    const q = String(text || '').trim(); if (!q) return null;
    const key = this._cacheKey(q);
    const hit = this._cacheGet(key); if (hit) return hit;
    if (this.inflight >= this.maxInflight) {
      if (this.queue.length >= this.maxQueue) { const e = new Error('KB_QUERY_EMBED_BUSY'); e.code = 'KB_QUERY_EMBED_BUSY'; throw e; }
      await new Promise((res) => this.queue.push(res));
    }
    this.inflight++;
    try {
      const v = await this._ask(q);
      if (!v) return null;
      this._cachePut(key, v); return v;
    } finally { this.inflight--; if (this.queue.length) this.queue.shift()(); }
  }
  _ask(text) {
    return new Promise((resolve) => {
      const id = ++this.seq; let done = false;
      // 复审非阻断提示 2：首次拉起 worker（onnxruntime import + 模型加载）给独立冷启动预算，不计入 3s 单请求超时
      const budget = this.coldStarted ? this.timeoutMs : Math.max(this.timeoutMs, 15000);
      const timer = setTimeout(() => { if (done) return; done = true; this.pending.delete(id); this._killWorker(); resolve(null); }, budget);
      this.pending.set(id, (msg) => { if (done) return; done = true; clearTimeout(timer); this.pending.delete(id); if (msg && msg.ok) this.coldStarted = true; resolve(msg && msg.ok ? Float32Array.from(msg.values) : null); });
      this._ensureWorker();
      if (!this.worker) { clearTimeout(timer); this.pending.delete(id); resolve(null); return; }
      try { this.worker.stdin.write(JSON.stringify({id, text}) + '\n'); } catch { clearTimeout(timer); this.pending.delete(id); resolve(null); }
    });
  }
  _ensureWorker() {
    if (this.worker) return;
    try {
      const [cmd, ...args] = this.workerCmd || (() => {
        if (!fs.existsSync(venvPython())) return [null];
        return [venvPython(), EMBED_PY, '--worker'];
      })();
      if (!cmd) return;
      this.worker = spawn(cmd, args, {stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, env: embedChildEnv({KB_EMBED_MODEL_DIR: MODEL_DIR})});
      let buf = '';
      this.worker.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(line); const f = this.pending.get(m.id); if (f) { this.pending.delete(m.id); f(m); } } catch {} } });
      this.worker.on('exit', () => { this.worker = null; this.coldStarted = false; for (const [k, f] of this.pending) { this.pending.delete(k); f(null); } });
      this.worker.on('error', () => { this.worker = null; this.coldStarted = false; for (const [k, f] of this.pending) { this.pending.delete(k); f(null); } });
    } catch { this.worker = null; }
  }
  _killWorker() { try { if (this.worker) this.worker.kill('SIGKILL'); } catch {} this.worker = null; this.coldStarted = false; }
  close() { this._killWorker(); }
}

// CLI 单次查询：同样走 stdin JSON 协议（不把 query 放 argv）；无 worker 则返回 null（调用方 fail-open 回 FTS5）
export function queryEmbedOnce(text, opts = {}) {
  const e = new QueryEmbedder({timeoutMs: opts.timeoutMs || 3000});
  return e.query(text).finally(() => e.close());
}

// 编译期批量嵌入（kb-compile 用）：经同一 stdio worker 协议（stdin text→values）。
export async function embedBatchViaWorker(texts) {
  if (!embedAvailable()) throw new Error('KB_VECTOR_UNAVAILABLE');
  const py = venvPython();
  const out = await new Promise((resolve) => {
    const c = spawn(py, [EMBED_PY, '--worker'], {stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, env: embedChildEnv({KB_EMBED_MODEL_DIR: MODEL_DIR})});
    let buf = ''; const got = new Map(); let want = texts.length;
    c.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); try { const m = JSON.parse(l); if (m.ok) got.set(m.id, Float32Array.from(m.values)); else got.set(m.id, null); if (got.size >= want) { c.kill(); resolve(texts.map((_, k) => got.get(k) || null)); } } catch {} } });
    c.on('error', () => resolve(null)); c.on('exit', () => resolve(texts.map((_, k) => got.get(k) || null)));
    texts.forEach((t, i) => c.stdin.write(JSON.stringify({id: i, text: t}) + '\n'));
    c.stdin.end();
    setTimeout(() => { try { c.kill(); } catch {} resolve(texts.map((_, k) => got.get(k) || null)); }, 120000);
  });
  if (!out || out.some((v) => !v)) throw new Error('KB_EMBED_BATCH_FAILED');
  return out;
}
