import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/server.mjs';
import { defaultConfig } from '../src/config.mjs';

const HAS_PRIVATE_OPS = fs.existsSync(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/private/ops-private.mjs')
);
import { evaluateFaults } from '../src/lib/faults.mjs';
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
        calls.push({ method: req.method, url: req.url, body, headers: req.headers });
        handler(req, res, body, calls);
      });
    });
    srv.listen(0, '127.0.0.1', () => {
      resolve({ server: srv, port: srv.address().port, calls });
    });
  });
}

function makeTempEnv(kbPort) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-m22-'));
  const tokenFile = path.join(dir, 'wb.token');
  fs.writeFileSync(tokenFile, 'ckb_fake_m22_token\n', { mode: 0o600 });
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
  return { dir, cfg, adminKey, readonlyKey, botKey };
}

async function httpReq(port, method, urlPath, { headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body !== null ? Buffer.from(JSON.stringify(body), 'utf8') : null;
    const reqHeaders = {
      Host: `127.0.0.1:${port}`,
      Accept: 'application/json',
      ...headers,
    };
    if (payload) {
      reqHeaders['Content-Type'] = 'application/json';
      reqHeaders['Content-Length'] = String(payload.length);
    }
    const req = http.request(
      { hostname: '127.0.0.1', port, path: urlPath, method, headers: reqHeaders },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = text ? JSON.parse(text) : null;
          } catch {
            json = { raw: text };
          }
          resolve({ status: res.statusCode, headers: res.headers, data: json });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test('M2.2 faults rules: VIDEO_BASE_DEPS, VIDEO_BACKEND_DOWN, VIDEO_PROXY_BACKEND', () => {
  const baseSnap = {
    now: Date.now(),
    kbState: 'ok',
    kbCode: null,
    syncPlatforms: {},
    openAlertsCount: 0,
    deadLetterCount: 0,
    outboxFailedCount: 0,
    outboxPendingCount: 0,
    redPendingWorksCount: 0,
  };

  // 1) VIDEO_BASE_DEPS -> red
  const r1 = evaluateFaults({
    ...baseSnap,
    videoMode: {
      mode: 'offline_ocr',
      backend_id: 'magpie-qwen3.8-flash',
      mode_checks: [{ id: 'ffmpeg_fps_mode', ok: false }],
      backends: [],
      backend_breaker: { state: 'closed' },
    },
  });
  assert.equal(r1.lamp, 'red');
  assert.ok(r1.faults.some((f) => f.id === 'VIDEO_BASE_DEPS' && f.level === 'red'));

  // 2) VIDEO_BACKEND_DOWN (breaker open) -> orange
  const r2 = evaluateFaults({
    ...baseSnap,
    videoMode: {
      mode: 'hybrid_watch',
      backend_id: 'magpie-qwen3.8-flash',
      mode_checks: [{ id: 'ffmpeg_fps_mode', ok: true }],
      backends: [{ id: 'magpie-qwen3.8-flash', status: 'green', requires_proxy: false }],
      backend_breaker: { state: 'open' },
    },
  });
  assert.equal(r2.lamp, 'orange');
  assert.ok(r2.faults.some((f) => f.id === 'VIDEO_BACKEND_DOWN' && f.level === 'orange'));

  // 3) M2.5: healthy overseas proxy backend does NOT emit noisy permanent VIDEO_PROXY_BACKEND banner
  const r3 = evaluateFaults({
    ...baseSnap,
    videoMode: {
      mode: 'full_video_ai',
      backend_id: 'gemini-native',
      mode_checks: [{ id: 'ffmpeg_fps_mode', ok: true }],
      backends: [{ id: 'gemini-native', status: 'green', requires_proxy: true }],
      backend_breaker: { state: 'closed' },
    },
  });
  assert.equal(r3.lamp, 'green');
  assert.ok(!r3.faults.some((f) => f.id === 'VIDEO_PROXY_BACKEND'));

  // 4) M2.3: cold-window orange & uninstalled inactive backends NEVER trigger VIDEO_BACKEND_DOWN
  const r4 = evaluateFaults({
    ...baseSnap,
    videoMode: {
      mode: 'hybrid_watch',
      backend_id: 'magpie-glm-5.3-flash',
      mode_checks: [{ id: 'ffmpeg_fps_mode', ok: true }],
      backends: [
        { id: 'magpie-glm-5.3-flash', kind: 'openai_compat', installed: true, status: 'orange', requires_proxy: false },
        { id: 'cli-codebuddy', kind: 'local_cli', installed: false, status: 'uninstalled', requires_proxy: false },
      ],
      backend_breaker: { state: 'closed' },
    },
  });
  assert.equal(r4.lamp, 'green');
  assert.equal(r4.faults.length, 0);

  // 5) M2.3: active uninstalled backend in deep mode triggers VIDEO_BACKEND_UNINSTALLED (NOT VIDEO_BACKEND_DOWN)
  const r5 = evaluateFaults({
    ...baseSnap,
    videoMode: {
      mode: 'hybrid_watch',
      backend_id: 'cli-codebuddy',
      mode_checks: [{ id: 'ffmpeg_fps_mode', ok: true }],
      backends: [
        { id: 'cli-codebuddy', kind: 'local_cli', installed: false, status: 'uninstalled', requires_proxy: false },
      ],
      backend_breaker: { state: 'closed' },
    },
  });
  assert.ok(r5.faults.some((f) => f.id === 'VIDEO_BACKEND_UNINSTALLED'));
  assert.ok(!r5.faults.some((f) => f.id === 'VIDEO_BACKEND_DOWN'));
});

test('M2.2-G5③ BFF guards: readonly 403, missing CSRF 403, invalid backend_id 400 w/ 0 upstream calls', async () => {
  const fakeKb = await startFakeKb((req, res, body) => {
    if (req.url === '/api/v1/video-mode' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          mode: 'offline_ocr',
          backend_id: 'magpie-qwen3.8-flash',
          backends: [
            {
              id: 'magpie-qwen3.8-flash',
              name_zh: '通义千问 3.8 Flash（经本机 magpie）',
              egress: 'cloud_cn',
              requires_proxy: false,
              input: 'frames',
              status: 'green',
              checks: [],
            },
          ],
          mode_checks: [],
          backend_breaker: { state: 'closed' },
          repair: { state: 'idle' },
          today_deep_watch: { used: 0, cap: 10 },
          privacy_note: '私密库内容始终只在本机处理',
        })
      );
      return;
    }
    if (req.url === '/api/v1/video-mode' && req.method === 'POST') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ mode: body.mode, backend_id: body.backend_id || 'magpie-qwen3.8-flash' }));
      return;
    }
    if (req.url === '/api/v1/video-mode/repair' && req.method === 'POST') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ action: body.action, state: 'ok', snapshot: {mode_checks:[{ok:true}]}, hint_zh: 'brew install ffmpeg' }));
      return;
    }
    if (req.url.startsWith('/api/v1/media/deep-watch/') && req.method === 'POST') {
      res.writeHead(202, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: 'queued', message_zh: '已加入深看队列', job_id: 'job_01ARZ3NDEKTSV4RRFFQ69G5FAV' }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, status: 'ok', version: '0.3.0', platforms: {}, items: [], open_count: 0 }));
  });

  const { dir, cfg, adminKey, readonlyKey } = makeTempEnv(fakeKb.port);
  const app = createApp(cfg, { startTimers: false });
  const { port: wbPort } = await app.listen(0);

  try {
    // Login as readonly
    const roLogin = await httpReq(wbPort, 'POST', '/api/auth/login', {
      headers: { Origin: `http://127.0.0.1:${wbPort}` },
      body: { key: readonlyKey },
    });
    assert.equal(roLogin.status, 200);
    const roCookie = roLogin.headers['set-cookie'][0].split(';')[0];
    const roCsrf = roLogin.data.csrf_token;

    // readonly can GET /api/ops/video-mode
    const roGet = await httpReq(wbPort, 'GET', '/api/ops/video-mode', {
      headers: { Cookie: roCookie },
    });
    assert.equal(roGet.status, 200);
    assert.equal(roGet.data.mode, 'offline_ocr');
    if (!HAS_PRIVATE_OPS) assert.equal(roGet.data.extended_repair, false);

    // readonly POST /api/ops/video-mode -> 403
    const callsBeforeRo = fakeKb.calls.length;
    const roPost = await httpReq(wbPort, 'POST', '/api/ops/video-mode', {
      headers: { Cookie: roCookie, 'X-CSRF-Token': roCsrf, Origin: `http://127.0.0.1:${wbPort}` },
      body: { mode: 'hybrid_watch', backend_id: 'magpie-qwen3.8-flash' },
    });
    assert.equal(roPost.status, 403);
    assert.equal(fakeKb.calls.length, callsBeforeRo);

    // Login as admin
    const admLogin = await httpReq(wbPort, 'POST', '/api/auth/login', {
      headers: { Origin: `http://127.0.0.1:${wbPort}` },
      body: { key: adminKey },
    });
    assert.equal(admLogin.status, 200);
    const admCookie = admLogin.headers['set-cookie'][0].split(';')[0];
    const admCsrf = admLogin.data.csrf_token;

    // Missing CSRF -> 403
    const noCsrf = await httpReq(wbPort, 'POST', '/api/ops/video-mode', {
      headers: { Cookie: admCookie, Origin: `http://127.0.0.1:${wbPort}` },
      body: { mode: 'hybrid_watch', backend_id: 'magpie-qwen3.8-flash' },
    });
    assert.equal(noCsrf.status, 403);

    // Invalid backend_id ('../x' & 'http://evil') -> 400 and ZERO calls to fake 8790!
    const callsBeforeBad = fakeKb.calls.length;
    for (const badId of ['../x', 'http://evil', 'A_UPPER', 'x']) {
      const badRes = await httpReq(wbPort, 'POST', '/api/ops/video-mode', {
        headers: { Cookie: admCookie, 'X-CSRF-Token': admCsrf, Origin: `http://127.0.0.1:${wbPort}` },
        body: { mode: 'hybrid_watch', backend_id: badId },
      });
      assert.equal(badRes.status, 400, `Expected 400 for backend_id=${badId}`);
    }
    // Bad repair action (private ops route) & bad docId -> 400 (or 404 when src/private absent) and ZERO calls to fake 8790!
    const badRep = await httpReq(wbPort, 'POST', '/api/ops/video-mode/repair', {
      headers: { Cookie: admCookie, 'X-CSRF-Token': admCsrf, Origin: `http://127.0.0.1:${wbPort}` },
      body: { action: 'exec_shell' },
    });
    assert.equal(badRep.status, HAS_PRIVATE_OPS ? 400 : 404);
    const badDoc = await httpReq(wbPort, 'POST', '/api/kb/inspirations/not-a-valid-id/deep-watch', {
      headers: { Cookie: admCookie, 'X-CSRF-Token': admCsrf, Origin: `http://127.0.0.1:${wbPort}` },
      body: {},
    });
    assert.equal(badDoc.status, 400);
    assert.equal(fakeKb.calls.length, callsBeforeBad, 'Invalid requests must never hit upstream 8790');

    const recheck = (cookie, token, body) => httpReq(wbPort, 'POST', '/api/ops/video-mode/recheck', {
      headers: { Cookie: cookie, 'X-CSRF-Token': token, Origin: `http://127.0.0.1:${wbPort}` }, body,
    });
    assert.equal((await recheck(roCookie, roCsrf, {action:'recheck'})).status,403);
    assert.equal((await recheck(admCookie, admCsrf, {action:'clean_temp'})).status,400);
    assert.equal((await recheck(admCookie, admCsrf, {action:'recheck',auto:true})).status,400);
    assert.equal(fakeKb.calls.length,callsBeforeBad);
    const checked = await recheck(admCookie,admCsrf,{action:'recheck'});
    assert.equal(checked.status,200);
    assert.equal(checked.data.passed,true);
    assert.deepEqual(fakeKb.calls.at(-1).body,{action:'recheck'});

    // Valid switch strips extra unknown fields and forwards cleanly
    const okSwitch = await httpReq(wbPort, 'POST', '/api/ops/video-mode', {
      headers: { Cookie: admCookie, 'X-CSRF-Token': admCsrf, Origin: `http://127.0.0.1:${wbPort}` },
      body: { mode: 'hybrid_watch', backend_id: 'magpie-qwen3.8-flash', base_url: 'http://evil.invalid' },
    });
    assert.equal(okSwitch.status, 200);
    const lastCall = fakeKb.calls[fakeKb.calls.length - 1];
    assert.equal(lastCall.body.base_url, undefined);

    // Valid repair (private ops route, including M2.3 target='cli' & recheck with backend_id) & valid deep-watch
    if (HAS_PRIVATE_OPS) {
      const okRep = await httpReq(wbPort, 'POST', '/api/ops/video-mode/repair', {
        headers: { Cookie: admCookie, 'X-CSRF-Token': admCsrf, Origin: `http://127.0.0.1:${wbPort}` },
        body: { action: 'install_hint', target: 'cli' },
      });
      assert.equal(okRep.status, 200);
      assert.equal(fakeKb.calls[fakeKb.calls.length - 1].body.target, 'cli');

      const okRecheckOne = await httpReq(wbPort, 'POST', '/api/ops/video-mode/repair', {
        headers: { Cookie: admCookie, 'X-CSRF-Token': admCsrf, Origin: `http://127.0.0.1:${wbPort}` },
        body: { action: 'recheck', backend_id: 'cli-agy-gemini-4-hydrogen' },
      });
      assert.equal(okRecheckOne.status, 200);
      assert.equal(fakeKb.calls[fakeKb.calls.length - 1].body.backend_id, 'cli-agy-gemini-4-hydrogen');

      const callsBeforeBadRepId = fakeKb.calls.length;
      const badRepId = await httpReq(wbPort, 'POST', '/api/ops/video-mode/repair', {
        headers: { Cookie: admCookie, 'X-CSRF-Token': admCsrf, Origin: `http://127.0.0.1:${wbPort}` },
        body: { action: 'recheck', backend_id: '../evil' },
      });
      assert.equal(badRepId.status, 400);
      assert.equal(fakeKb.calls.length, callsBeforeBadRepId);
    }

    const okDw = await httpReq(
      wbPort,
      'POST',
      '/api/kb/inspirations/src_bili_01ARZ3NDEKTSV4RRFFQ69G5FAV/deep-watch',
      {
        headers: { Cookie: admCookie, 'X-CSRF-Token': admCsrf, Origin: `http://127.0.0.1:${wbPort}` },
        body: {},
      }
    );
    assert.equal(okDw.status, 202);
    assert.equal(okDw.data.code, 'queued');
  } finally {
    await app.close();
    await new Promise((r) => fakeKb.server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
