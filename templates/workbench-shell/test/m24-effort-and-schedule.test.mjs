import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/server.mjs';
import { defaultConfig } from '../src/config.mjs';
import { randomToken, sha256Hex } from '../src/lib/hash.mjs';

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
    srv.listen(0, '127.0.0.1', () => {
      resolve({ server: srv, port: srv.address().port, calls });
    });
  });
}

function makeTempEnv(kbPort) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-m24-'));
  const tokenFile = path.join(dir, 'wb.token');
  fs.writeFileSync(tokenFile, 'ckb_fake_m24_token\n', { mode: 0o600 });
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

function reqJson(port, method, relPath, { body = null, cookie = null, csrf = null, origin = null } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { Host: `127.0.0.1:${port}` };
    if (cookie) headers.Cookie = cookie;
    if (csrf) headers['X-CSRF-Token'] = csrf;
    if (origin) headers.Origin = origin;
    let payload = null;
    if (body !== null) {
      payload = Buffer.from(JSON.stringify(body), 'utf8');
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(payload.length);
    }
    const req = http.request({ hostname: '127.0.0.1', port, path: relPath, method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let data = null;
        try {
          data = raw ? JSON.parse(raw) : null;
        } catch {
          data = raw;
        }
        resolve({ status: res.statusCode, headers: res.headers, data });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function login(port, key) {
  const res = await reqJson(port, 'POST', '/api/auth/login', {
    body: { key },
    origin: `http://127.0.0.1:${port}`,
  });
  assert.equal(res.status, 200);
  const cookie = String((res.headers['set-cookie'] || [])[0] || '').split(';')[0];
  return { cookie, csrf: res.data.csrf_token };
}

test('M2.4 video-mode reasoning_effort forwarding & validation + red-check-schedule CRUD & scheduler tick', async () => {
  const kb = await startFakeKb((req, res, body) => {
    if (req.url === '/api/v1/video-mode' && req.method === 'POST') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          mode: body.mode,
          backend_id: body.backend_id || 'cli-agy-gemini-4-neon',
          reasoning_effort: body.reasoning_effort || 'medium',
          backends: [],
          mode_checks: [],
        })
      );
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok' }));
  });

  const env = makeTempEnv(kb.port);
  const app = createApp(env.cfg, { startTimers: false });
  const { port } = await app.listen(0);
  const origin = `http://127.0.0.1:${port}`;

  try {
    const admin = await login(port, env.adminKey);
    const ro = await login(port, env.readonlyKey);

    // 1. Invalid reasoning_effort -> 400 with 0 upstream calls
    const badEff = await reqJson(port, 'POST', '/api/ops/video-mode', {
      body: { mode: 'hybrid_watch', backend_id: 'cli-agy-gemini-4-neon', reasoning_effort: 'ultra' },
      cookie: admin.cookie,
      csrf: admin.csrf,
      origin,
    });
    assert.equal(badEff.status, 400);
    assert.equal(kb.calls.length, 0);

    // 2. Valid reasoning_effort forwarded upstream
    const okEff = await reqJson(port, 'POST', '/api/ops/video-mode', {
      body: { mode: 'hybrid_watch', backend_id: 'cli-agy-gemini-4-neon', reasoning_effort: 'high', confirm_proxy: true },
      cookie: admin.cookie,
      csrf: admin.csrf,
      origin,
    });
    assert.equal(okEff.status, 200);
    assert.equal(okEff.data.reasoning_effort, 'high');
    assert.equal(kb.calls.length, 1);
    assert.equal(kb.calls[0].body.reasoning_effort, 'high');

    // 3. Default red-check-schedule readable by both readonly & admin
    const defSched = await reqJson(port, 'GET', '/api/ops/red-check-schedule', { cookie: ro.cookie });
    assert.equal(defSched.status, 200);
    assert.equal(defSched.data.enabled, true);
    assert.deepEqual(defSched.data.times, ['09:00', '18:00']);
    assert.equal(defSched.data.default_synced, true);

    // 4. Readonly & missing CSRF rejected with 403
    const roPost = await reqJson(port, 'POST', '/api/ops/red-check-schedule', {
      body: { enabled: true, times: ['10:30'] },
      cookie: ro.cookie,
      csrf: ro.csrf,
      origin,
    });
    assert.equal(roPost.status, 403);

    const noCsrf = await reqJson(port, 'POST', '/api/ops/red-check-schedule', {
      body: { enabled: true, times: ['10:30'] },
      cookie: admin.cookie,
      origin,
    });
    assert.equal(noCsrf.status, 403);

    // 5. Invalid times rejected with 400
    for (const badBody of [
      { enabled: true, times: [] },
      { enabled: true, times: ['25:00'] },
      { enabled: true, times: ['08:00', '10:00', '12:00', '14:00', '16:00'] },
    ]) {
      const r = await reqJson(port, 'POST', '/api/ops/red-check-schedule', {
        body: badBody,
        cookie: admin.cookie,
        csrf: admin.csrf,
        origin,
      });
      assert.equal(r.status, 400);
    }

    // 6. Deduplicate, sort, persist, and mark default_synced=false
    const upd = await reqJson(port, 'POST', '/api/ops/red-check-schedule', {
      body: { enabled: true, times: ['20:00', '10:30', '10:30'] },
      cookie: admin.cookie,
      csrf: admin.csrf,
      origin,
    });
    assert.equal(upd.status, 200);
    assert.deepEqual(upd.data.times, ['10:30', '20:00']);
    assert.equal(upd.data.default_synced, false);

    // 7. Scheduler tick fires once on matching Asia/Shanghai time (10:30 CST = 02:30 UTC) and deduplicates same minute
    const ran1 = await app.ctx.redCheckScheduler.tick(new Date('2026-12-11T02:30:10Z'));
    assert.equal(ran1, true);
    const ran2 = await app.ctx.redCheckScheduler.tick(new Date('2026-12-11T02:30:40Z'));
    assert.equal(ran2, false);
    const ranMiss = await app.ctx.redCheckScheduler.tick(new Date('2026-12-11T02:31:00Z'));
    assert.equal(ranMiss, false);

    const actions = app.ctx.actions.list();
    assert.ok(actions.some((a) => a.action === 'red_check_auto' && a.ok === true));
    assert.ok(actions.some((a) => a.action === 'red_check_schedule_update' && a.ok === true));
  } finally {
    await app.close();
    kb.server.close();
    fs.rmSync(env.dir, { recursive: true, force: true });
  }
});
