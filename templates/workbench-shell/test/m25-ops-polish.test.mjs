import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/server.mjs';
import { defaultConfig } from '../src/config.mjs';
import { randomToken, sha256Hex } from '../src/lib/hash.mjs';
import { describeCodeZh } from '../src/lib/zh-codes.mjs';

function startFakeKb(handler) {
  return new Promise((resolve) => {
    const calls = [];
    const srv = http.createServer((req, res) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let body = null;
        try {
          body = raw ? JSON.parse(raw) : null;
        } catch {
          body = raw;
        }
        calls.push({ method: req.method, url: req.url, body });
        handler(req, res, body, calls);
      });
    });
    srv.listen(0, '127.0.0.1', () => resolve({ server: srv, port: srv.address().port, calls }));
  });
}

function makeEnv(kbPort) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-m25-'));
  const tokenFile = path.join(dir, 'wb.token');
  fs.writeFileSync(tokenFile, 'ckb_fake_m25\n', { mode: 0o600 });
  const adminKey = randomToken(16);
  const readonlyKey = randomToken(16);
  const botKey = randomToken(16);
  const cfg = defaultConfig({
    admin_sha256: sha256Hex(adminKey),
    readonly_sha256: sha256Hex(readonlyKey),
    bot_sha256: sha256Hex(botKey),
  });
  cfg.home_dir = dir;
  cfg.db_path = path.join(dir, 'wb.sqlite');
  cfg.logs_dir = path.join(dir, 'logs');
  cfg.exports_dir = path.join(dir, 'exports');
  cfg.listen.port = 0;
  cfg.kb.base_url = `http://127.0.0.1:${kbPort}/api/v1`;
  cfg.kb.token_file = tokenFile;
  cfg.kb.timeout_ms = 3000;
  cfg.adapters = {
    ...(cfg.adapters || {}),
    kb: { mode: 'http', http: { baseUrl: cfg.kb.base_url, tokenFile, timeoutMs: 3000 } },
    session: { mode: 'kb-engine' },
    videoAi: { mode: 'kb-engine' },
  };
  return { dir, cfg, adminKey, readonlyKey };
}

function httpReq(port, method, urlPath, { headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body !== null ? Buffer.from(JSON.stringify(body), 'utf8') : null;
    const h = { Host: `127.0.0.1:${port}`, Accept: 'application/json', ...headers };
    if (payload) {
      h['Content-Type'] = 'application/json';
      h['Content-Length'] = String(payload.length);
    }
    const req = http.request({ hostname: '127.0.0.1', port, path: urlPath, method, headers: h }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let data = null;
        try {
          data = text ? JSON.parse(text) : null;
        } catch {
          data = { raw: text };
        }
        resolve({ status: res.statusCode, headers: res.headers, data });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test('M2.5 BFF: alerts/ack-all, deep_keywords forwarding, deep-watch-url SSRF allowlist, and Chinese codes', async () => {
  assert.ok(!describeCodeZh('COMPILER_BAD_JSON').includes('未登记'));
  assert.ok(!describeCodeZh('COMPILER_TIMEOUT').includes('未登记'));

  const fakeKb = await startFakeKb((req, res, body) => {
    if (req.url === '/api/v1/alerts/ack-all' && req.method === 'POST') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ acked_count: 4, open_count: 0 }));
      return;
    }
    if (req.url === '/api/v1/video-mode' && req.method === 'POST') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ mode: body.mode, backend_id: body.backend_id, deep_keywords: body.deep_keywords || [] }));
      return;
    }
    if (req.url === '/api/v1/media/deep-watch-url' && req.method === 'POST') {
      res.writeHead(202, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ doc_id: 'src_dy_01M9H5F960ME43WBPJ01MFMQ30', code: 'queued', message_zh: '已加入深看队列' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok' }));
  });

  const env = makeEnv(fakeKb.port);
  const app = createApp(env.cfg, { startTimers: false });
  const { port } = await app.listen(0);

  try {
    const origin = `http://127.0.0.1:${port}`;
    const loginAdmin = await httpReq(port, 'POST', '/api/auth/login', {
      headers: { Origin: origin },
      body: { key: env.adminKey },
    });
    const adminCookie = loginAdmin.headers['set-cookie'][0].split(';')[0];
    const adminCsrf = loginAdmin.data.csrf_token;
    const adminH = { Cookie: adminCookie, 'X-CSRF-Token': adminCsrf, Origin: origin };

    const loginRo = await httpReq(port, 'POST', '/api/auth/login', {
      headers: { Origin: origin },
      body: { key: env.readonlyKey },
    });
    const roCookie = loginRo.headers['set-cookie'][0].split(';')[0];
    const roCsrf = loginRo.data.csrf_token;
    const roH = { Cookie: roCookie, 'X-CSRF-Token': roCsrf, Origin: origin };

    // 1. Readonly blocked (403) on ack-all & deep-watch-url
    assert.equal((await httpReq(port, 'POST', '/api/ops/alerts/ack-all', { headers: roH, body: {} })).status, 403);
    assert.equal(
      (await httpReq(port, 'POST', '/api/ops/media/deep-watch-url', { headers: roH, body: { url_text: 'https://www.douyin.com/video/123' } })).status,
      403
    );

    // 2. Missing CSRF blocked (403)
    assert.equal(
      (await httpReq(port, 'POST', '/api/ops/alerts/ack-all', { headers: { Cookie: adminCookie, Origin: `http://127.0.0.1:${port}` }, body: {} })).status,
      403
    );

    // 3. ack-all succeeds
    const rAck = await httpReq(port, 'POST', '/api/ops/alerts/ack-all', { headers: adminH, body: {} });
    assert.equal(rAck.status, 200);
    assert.equal(rAck.data.acked_count, 4);

    // 4. deep_keywords validation (>30 rejected locally with 0 upstream calls) + valid forwarding
    const callsBefore = fakeKb.calls.length;
    const rTooMany = await httpReq(port, 'POST', '/api/ops/video-mode', {
      headers: adminH,
      body: { mode: 'hybrid_watch', deep_keywords: Array.from({ length: 31 }, (_, i) => `词${i}`) },
    });
    assert.equal(rTooMany.status, 400);
    assert.equal(fakeKb.calls.length, callsBefore);

    const rKw = await httpReq(port, 'POST', '/api/ops/video-mode', {
      headers: adminH,
      body: { mode: 'hybrid_watch', backend_id: 'magpie-glm-5.3-flash', deep_keywords: [' AI ', 'ai', '自媒体'] },
    });
    assert.equal(rKw.status, 200);
    assert.deepEqual(rKw.data.deep_keywords, ['AI', '自媒体']);

    // 5. deep-watch-url SSRF guard blocks localhost & tailscale/private hosts with 0 upstream calls
    const beforeSsrf = fakeKb.calls.length;
    assert.equal(
      (await httpReq(port, 'POST', '/api/ops/media/deep-watch-url', { headers: adminH, body: { url_text: 'http://127.0.0.1:8790/admin' } })).status,
      400
    );
    assert.equal(
      (await httpReq(port, 'POST', '/api/ops/media/deep-watch-url', { headers: adminH, body: { url_text: 'https://mac-mini.ts.net/watch?v=1' } })).status,
      400
    );
    assert.equal(fakeKb.calls.length, beforeSsrf);

    // 6. Valid Douyin share text forwards cleanly
    const rOk = await httpReq(port, 'POST', '/api/ops/media/deep-watch-url', {
      headers: adminH,
      body: { url_text: '长按复制此条消息，打开抖音 https://v.douyin.com/abc123/ 查看' },
    });
    assert.equal(rOk.status, 202);
    assert.equal(rOk.data.code, 'queued');
  } finally {
    await app.close();
    fakeKb.server.close();
    fs.rmSync(env.dir, { recursive: true, force: true });
  }
});
