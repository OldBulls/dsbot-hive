// 2.14.0 · 本机回环只读 HTTP（接 workbench HttpKbAdapter）：/health /search /docs/:id /inspirations
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import {searchIndex, getDoc, listInspirations, statusIndex} from './kb-index.mjs';
import {KbPathError, assertVault} from './kb-path.mjs';
import {assertPrivateVault} from './kb-private.mjs';
import {ensureStateFilesStrict, privateStatus, hardenPrivate} from './private-fs.mjs';

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1']);
const VERSION = '2.15.0';

export function ensureToken(stateDir, tokenFile = null) {
  const file = path.resolve(tokenFile || path.join(path.resolve(stateDir), 'token'));
  fs.mkdirSync(path.dirname(file), {recursive: true, mode: 0o700});
  if (!fs.existsSync(file)) {
    const old = process.umask(0o077);
    try {
      const tok = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(file, tok, {mode: 0o600, flag: 'wx'});
    } finally { process.umask(old); }
  }
  try { fs.chmodSync(file, 0o600); } catch {}
  if (process.platform === 'win32') {
    hardenPrivate(file);
    const st = privateStatus([file]);
    if (st.ok !== true) throw new KbPathError('KB_TOKEN_UNSAFE','知识库访问令牌未通过私有 ACL 校验');
  }
  return file;
}

function authOk(req, token) {
  const h = String(req.headers.authorization || '');
  const m = h.match(/^Bearer\s+(.+)$/i);
  if (!m) return false;
  const a = Buffer.from(m[1].trim());
  const b = Buffer.from(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function send(res, status, obj, extraHeaders = {}) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, ...extraHeaders});
  res.end(body);
}

export function createKbServer({stateDir, vault, state = null, tokenFile = null, host = '127.0.0.1', port = 8790, mode = 'public', embedder: embedderIn = null}) {
  if (!LOOPBACK.has(String(host))) throw new Error('KB_HTTP_BAD_HOST: 只允许绑定 127.0.0.1（回环）');
  // §4.1 全局不变量：与 CLI 同一入口校验（含 privateVaultPath 双向隔离），不能只靠调用方。
  // 2.14.0：private serve 走 assertPrivateVault（精确 realpath），不经过 assertVault。
  const vaultReal = mode === 'private' ? assertPrivateVault(vault, state) : assertVault(vault, state);
  const stateDirAbs = path.resolve(stateDir);
  fs.mkdirSync(stateDirAbs, {recursive: true, mode: 0o700});
  const tfPrelude = path.resolve(tokenFile || path.join(stateDirAbs, 'token'));
  if (process.platform === 'win32') {
    const se = ensureStateFilesStrict(stateDirAbs, { extra: [tfPrelude] });
    if (se.ok !== true) throw new KbPathError('KB_STATE_DIR_UNSAFE','知识库状态目录未通过私有 ACL 校验');
  }
  const tf = ensureToken(stateDirAbs, tokenFile);
  const token = fs.readFileSync(tf, 'utf8').trim();
  let embedder = embedderIn;
  const server = http.createServer((req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      const p = url.pathname;
      // /health 也要 Bearer（HttpKbAdapter 带 token 调用）；无 token 一律 401
      if (!authOk(req, token)) return send(res, 401, {error: {code: 'KB_UNAUTHORIZED', message: '需要 Bearer token'}});
      if (req.method === 'GET' && p === '/health') {
        const st = statusIndex({stateDir, vault: vaultReal, state, perms: true});
        return send(res, 200, {status: st.ok ? 'ok' : 'degraded', version: VERSION, queue: st.queue || {pending: 0},
          vector: st.vector || null, open_alerts: 0, sync: null, nas: null});
      }
      if (req.method === 'POST' && p === '/search') {
        let buf = '';
        req.on('data', (c) => { buf += c; if (buf.length > 1e6) req.destroy(); });
        req.on('end', async () => {
          try {
            const b = JSON.parse(buf || '{}');
            const q = b.query ?? b.q ?? '';
            let qvec = null;
            const vectorMode = b.vector ?? 'auto';
            if (vectorMode !== 'off') {
              try {
                const stt = statusIndex({stateDir, vault: vaultReal});
                if (stt.vector && stt.vector.mode === 'hybrid') {
                  if (!embedder) {
                    const emb = await import('./kb-embed.mjs');
                    if (emb.embedAvailable()) embedder = new emb.QueryEmbedder({stateDir});
                  }
                  if (embedder && typeof embedder.query === 'function') qvec = await embedder.query(q);
                }
              } catch { qvec = null; }
            }
            const out = searchIndex({stateDir, query: q, limit: b.limit ?? 10, vector: vectorMode, qvec, mode});
            return send(res, 200, {items: out.hits, total: out.total, mode: out.mode});
          } catch (e) { return send(res, 400, {error: {code: 'KB_BAD_REQUEST', message: String(e.message || e)}}); }
        });
        return;
      }
      if (req.method === 'GET' && p.startsWith('/docs/')) {
        let id;
        try { id = decodeURIComponent(p.slice('/docs/'.length)); } catch { return send(res, 400, {error: {code: 'KB_BAD_REQUEST', message: 'id 解码失败'}}); }
        try {
          const d = getDoc(stateDir, id, {vault: vaultReal, state, mode});
          return send(res, 200, d, {ETag: '"' + d.content_sha256 + '"'});
        } catch (e) {
          if (e instanceof KbPathError) return send(res, e.code === 'KB_NOT_FOUND' ? 404 : 400, {error: {code: e.code, message: e.message}});
          return send(res, 500, {error: {code: 'KB_INTERNAL', message: String(e.message || e)}});
        }
      }
      if (req.method === 'GET' && p === '/inspirations' && mode !== 'private') {
        const limit = Number(url.searchParams.get('limit') || 50);
        const out = listInspirations({vault: vaultReal, limit, state});
        return send(res, 200, out);
      }
      return send(res, 404, {error: {code: 'KB_UNSUPPORTED', message: '本机只读知识库引擎不提供此接口'}});
    } catch (e) {
      return send(res, 500, {error: {code: 'KB_INTERNAL', message: String(e.message || e)}});
    }
  });
  return {server, tokenFile: tf};
}

export function startKbServer(opts) {
  return new Promise((resolve, reject) => {
    const {server, tokenFile} = createKbServer(opts);
    server.on('error', reject);
    server.listen(opts.port ?? 8790, opts.host || '127.0.0.1', () => {
      const a = server.address();
      resolve({server, port: a.port, host: a.address, tokenFile});
    });
  });
}
