// 2.14.0 · 本地 ONNX 嵌入（bge-small-zh-v1.5，512d）：模型安装/状态 + venv 管理 + 查询嵌入 worker 客户端（LRU 64、超时 3000ms、并发≤2）
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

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

const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

export const venvPython = () => (process.platform === 'win32' ? path.join(VENV_DIR, 'Scripts', 'python.exe') : path.join(VENV_DIR, 'bin', 'python'));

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
  const venvReady = fs.existsSync(py);
  let onnxVersion = null;
  if (venvReady) {
    try { const r = spawnSync(py, ['-c', 'import onnxruntime as o;print(o.__version__)'], {encoding: 'utf8', timeout: 15000, windowsHide: true}); if (r.status === 0) onnxVersion = (r.stdout || '').trim(); } catch {}
  }
  const manifestOk = manifestHasFiles(man);
  return {ok: true, model: MODEL_NAME, modelInstalled, venvReady, onnxVersion, dim: DIM, manifest: manifestOk,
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

export function ensureVenv({pipIndex = process.env.KB_EMBED_PIP_INDEX || null, timeoutMs = 900000} = {}) {
  const py = venvPython();
  if (fs.existsSync(py)) return {ok: true, created: false, python: py};
  const base = pickBasePython();
  if (!base) return {ok: false, reason: 'KB_EMBED_PYTHON_MISSING', hint: '需系统 python3 创建专用 venv（可设 KB_EMBED_PYTHON）'};
  fs.mkdirSync(path.dirname(VENV_DIR), {recursive: true, mode: 0o700});
  let r = spawnSync(base, ['-I', '-m', 'venv', VENV_DIR], {encoding: 'utf8', timeout: timeoutMs, windowsHide: true});
  if (r.status !== 0) return {ok: false, reason: 'KB_EMBED_VENV_CREATE_FAILED', stderr: String(r.stderr || r.error || '').slice(-200)};
  try { fs.writeFileSync(VENV_MARKER, '1', {mode: 0o600}); } catch {}
  // pip 源：显式 KB_EMBED_PIP_INDEX 优先；否则 pypi.org → 国内备用源逐个试（设计：国内镜像可配）
  const indexes = pipIndex ? [pipIndex] : ['https://pypi.org/simple', 'https://mirrors.aliyun.com/pypi/simple'];
  let lastErr = '';
  for (const idx of indexes) {
    const args = ['-I', '-m', 'pip', '--isolated', 'install', '--no-input', '--no-cache-dir', '--only-binary=:all:', '--index-url', idx, 'onnxruntime', 'tokenizers>=0.20,<0.22', 'numpy'];
    r = spawnSync(py, args, {encoding: 'utf8', timeout: timeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024});
    if (r.status === 0) return {ok: true, created: true, python: py, pipIndex: idx};
    lastErr = String(r.stderr || r.error || '').slice(-300);
  }
  return {ok: false, reason: 'KB_EMBED_PIP_FAILED', stderr: lastErr};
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
      const src = path.join(file, name);
      if (!fs.existsSync(src)) return {ok: false, reason: 'KB_EMBED_FILE_MISSING', file: name};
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
