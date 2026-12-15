import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/server.mjs';
import { defaultConfig } from '../src/config.mjs';
import { randomToken, sha256Hex } from '../src/lib/hash.mjs';
import { VIDEO_PRIVATE_POLICY_LABELS, describeCodeZh } from '../src/lib/zh-codes.mjs';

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-m26-'));
  const tokenFile = path.join(dir, 'wb.token');
  fs.writeFileSync(tokenFile, 'ckb_fake_m26\n', { mode: 0o600 });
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

test('M2.6 BFF: daily_cap & private_video_policy validation, forwarding, and i18n labels', async () => {
  assert.ok(!describeCodeZh('PRIVATE_CLOUD_CONFIRM_REQUIRED').includes('未登记'));
  assert.equal(VIDEO_PRIVATE_POLICY_LABELS.local_offline, '仅本机离线（默认）');

  const fakeKb = await startFakeKb((req, res, body) => {
    if (req.url === '/api/v1/video-mode' && req.method === 'POST') {
      if (body.private_video_policy === 'allow_cloud_opt_in' && !body.confirm_private_cloud) {
        res.writeHead(409, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'PRIVATE_CLOUD_CONFIRM_REQUIRED', message: '需二次确认' } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          mode: body.mode,
          daily_cap: body.daily_cap,
          private_video_policy: body.private_video_policy || 'local_offline',
          confirm_private_cloud: Boolean(body.confirm_private_cloud),
        })
      );
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok' }));
  });

  const env = makeEnv(fakeKb.port);
  const app = createApp(env.cfg, { startTimers: false });
  const { port } = await app.listen(0);
  const origin = `http://127.0.0.1:${port}`;

  try {
    const loginAdmin = await httpReq(port, 'POST', '/api/auth/login', {
      headers: { Origin: origin },
      body: { key: env.adminKey },
    });
    const adminCookie = loginAdmin.headers['set-cookie'][0].split(';')[0];
    const adminH = { Cookie: adminCookie, 'X-CSRF-Token': loginAdmin.data.csrf_token, Origin: origin };

    // Invalid daily_cap & policy rejected locally with 0 upstream calls
    const before = fakeKb.calls.length;
    assert.equal((await httpReq(port, 'POST', '/api/ops/video-mode', { headers: adminH, body: { mode: 'hybrid_watch', daily_cap: -1 } })).status, 400);
    assert.equal((await httpReq(port, 'POST', '/api/ops/video-mode', { headers: adminH, body: { mode: 'hybrid_watch', daily_cap: 501 } })).status, 400);
    assert.equal((await httpReq(port, 'POST', '/api/ops/video-mode', { headers: adminH, body: { mode: 'hybrid_watch', daily_cap: 12.5 } })).status, 400);
    assert.equal(
      (await httpReq(port, 'POST', '/api/ops/video-mode', { headers: adminH, body: { mode: 'hybrid_watch', private_video_policy: 'bad_pol' } })).status,
      400
    );
    assert.equal(fakeKb.calls.length, before);

    // allow_cloud_opt_in without confirm -> upstream 409 propagated
    const r409 = await httpReq(port, 'POST', '/api/ops/video-mode', {
      headers: adminH,
      body: { mode: 'hybrid_watch', private_video_policy: 'allow_cloud_opt_in' },
    });
    assert.equal(r409.status, 409);

    // Valid daily_cap=0 (unlimited) + allow_cloud_opt_in + confirm_private_cloud=true -> 200
    const r200 = await httpReq(port, 'POST', '/api/ops/video-mode', {
      headers: adminH,
      body: {
        mode: 'hybrid_watch',
        daily_cap: 0,
        private_video_policy: 'allow_cloud_opt_in',
        confirm_private_cloud: true,
      },
    });
    assert.equal(r200.status, 200);
    assert.equal(r200.data.daily_cap, 0);
    assert.equal(r200.data.private_video_policy, 'allow_cloud_opt_in');
    assert.equal(r200.data.confirm_private_cloud, true);
  } finally {
    await app.close();
    fakeKb.server.close();
    fs.rmSync(env.dir, { recursive: true, force: true });
  }
});
