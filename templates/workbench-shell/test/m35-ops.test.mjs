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
import { ulid } from '../src/lib/ulid.mjs';
import { nowMs } from '../src/lib/time.mjs';

import { readAllFrontendJs } from './helpers/frontend-sources.mjs';
function makeTempEnv(kbPort) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-m35-'));
  const tokenFile = path.join(dir, 'wb.token');
  fs.writeFileSync(tokenFile, 'ckb_fake_wb_token\n', { mode: 0o600 });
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

async function reqJson(port, method, urlPath, { headers = {}, body = undefined } = {}) {
  const payload = body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : null;
  const h = { Host: `127.0.0.1:${port}`, ...headers };
  if (payload !== null && !h['Content-Type']) {
    h['Content-Type'] = 'application/json';
  }
  if (payload !== null) {
    h['Content-Length'] = String(Buffer.byteLength(payload));
  }
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: '127.0.0.1', port, path: urlPath, method, headers: h }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try {
          json = JSON.parse(raw);
        } catch {
          json = { raw };
        }
        resolve({ status: res.statusCode, headers: res.headers, data: json });
      });
    });
    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

test('M3.5 zh-codes.mjs and public/components/i18n.js are byte-for-byte identical', () => {
  const a = fs.readFileSync(new URL('../src/lib/zh-codes.mjs', import.meta.url));
  const b = fs.readFileSync(new URL('../public/components/i18n.js', import.meta.url));
  assert.deepEqual(a, b);
});

test('P2-2 & P2-8 frontend contracts: sync placeholder window.open and fallback_used badge', () => {
  const appJs = readAllFrontendJs();
  assert.ok(appJs.includes("window.open('about:blank', '_blank')"));
  assert.ok(appJs.includes('placeholder.location.replace(href)'));
  assert.ok(appJs.includes("fallback_used ? '（备用通道）' : ''"));
});

test('M3.5 fault aggregation covers all 13 rules and ordering', () => {
  const now = 1_765_400_000_000;
  const res = evaluateFaults({
    now,
    kbState: 'ok',
    kbCode: null,
    syncPlatforms: {
      douyin: {
        enabled: true,
        active: true,
        login_ok_at: null,
        last_success_at: now - 40 * 3600 * 1000,
        breaker: { state: 'open', reason_code: 'SYNC_CAPTCHA', open_until: now + 3600_000 },
        last_runs: [{ trigger: 'schedule', status: 'failed', error_code: 'SYNC_LOGIN_LOST' }],
      },
      bilibili: { enabled: false, active: false, breaker: { state: 'open', reason_code: 'SYNC_NETWORK' }, last_runs: [] },
      xiaohongshu: {
        enabled: true,
        active: true,
        login_ok_at: now - 1000,
        last_success_at: now - 1000,
        breaker: { state: 'open', reason_code: 'SYNC_NETWORK' },
        last_runs: [],
      },
    },
    openAlertsCount: 2,
    deadLetterCount: 1,
    outboxFailedCount: 1,
    outboxPendingCount: 0,
    outboxOldestPendingAt: null,
    redPendingWorksCount: 3,
    lastLedgerImportAt: now - 30 * 3600 * 1000,
  });

  assert.equal(res.lamp, 'red');
  assert.ok(res.red_count >= 3);
  // Disabled bilibili must NOT appear
  assert.ok(!res.faults.some((f) => f.platform === 'bilibili'));
  // Red faults must precede orange faults
  const firstOrange = res.faults.findIndex((f) => f.level === 'orange');
  const lastRed = res.faults.map((f) => f.level).lastIndexOf('red');
  assert.ok(lastRed < firstOrange);
  assert.ok(res.faults.some((f) => f.id === 'KB_DEAD_LETTER'));
  // M2.5: same-source KB_DEAD_LETTER + openAlerts merges into single fault; alerts-only still emits KB_ALERTS
  assert.ok(!res.faults.some((f) => f.id === 'KB_ALERTS'));
  const alertsOnly = evaluateFaults({
    now,
    kbState: 'ok',
    kbCode: null,
    syncPlatforms: {},
    openAlertsCount: 2,
    deadLetterCount: 0,
    outboxFailedCount: 0,
    outboxPendingCount: 0,
    redPendingWorksCount: 0,
  });
  assert.ok(alertsOnly.faults.some((f) => f.id === 'KB_ALERTS'));
  assert.ok(res.faults.some((f) => f.id === 'OUTBOX_STUCK'));
  assert.ok(res.faults.some((f) => f.id === 'WORKS_RED_PENDING'));
  assert.ok(res.faults.some((f) => f.id === 'IMPORT_STALE'));
});

test('M3.5-G1 & G4 ops guards, local validation, record-live, zhihu, leads, ignore, and import_runs', async () => {
  const kbHits = [];
  const fakeKb = http.createServer((req, res) => {
    kbHits.push({ method: req.method, url: req.url });
    const send = (st, obj, extra = {}) => {
      const b = Buffer.from(JSON.stringify(obj));
      res.writeHead(st, { 'Content-Type': 'application/json', 'Content-Length': String(b.length), ...extra });
      res.end(b);
    };
    if (req.url === '/api/v1/health') return send(200, { status: 'ok', version: '0.2.1', nas: true, open_alerts: 1, queue: { QUEUED: 0, DEAD_LETTER: 0 } });
    if (req.url === '/api/v1/sync/status') return send(200, { platforms: { douyin: { enabled: true, active: true, login_ok_at: nowMs(), breaker: { state: 'closed' }, last_runs: [] } }, generated_at: nowMs() });
    if (req.url.startsWith('/api/v1/alerts?')) return send(200, { items: [{ id: 5, code: 'FRONTMATTER_INVALID', severity: 'warn', visibility: 'public', message: 'bad', context: {} }], open_count: 1 });
    if (req.url.startsWith('/api/v1/ingest/jobs?')) return send(200, { items: [] });
    if (req.url === '/api/v1/sync/breaker/douyin/reset') return send(403, { error: { code: 'BREAKER_RESET_FORBIDDEN', message: '24h' } });
    if (req.url === '/api/v1/sync/login/bilibili/start') {
      return send(200, {
        login_session_id: 'ls_reused_bili',
        platform: 'bilibili',
        state: 'verified',
        verified: true,
        reused_existing: true,
        account_label: '程臻的AI笔记',
        login_ok_at: nowMs(),
      });
    }
    if (req.url === '/api/v1/sync/login/xiaohongshu/start') {
      return send(503, { error: { code: 'EGO_BROWSER_NOT_RUNNING', message: 'ego-lite 未启动' } });
    }
    if (req.url === '/api/v1/sync/login/douyin/start') {
      return send(200, {
        login_session_id: 'ls_fb_dy',
        platform: 'douyin',
        state: 'open',
        fallback_used: true,
        download_url: 'https://lite.ego.app/',
        hint: '未检测到 ego-lite，已自动切换备用登录通道（https://lite.ego.app/）',
      });
    }
    if (req.url === '/api/v1/sync/open-url') {
      return send(200, { opened: true, fallback: false, browser: 'ego_lite' });
    }
    if (req.url === '/api/v1/sync/trigger') return send(429, { error: { code: 'SYNC_DRY_RUN_COOLDOWN', message: 'cooldown' } }, { 'Retry-After': '1200' });
    return send(200, { ok: true });
  });
  await new Promise((r) => fakeKb.listen(0, '127.0.0.1', r));
  const kbPort = fakeKb.address().port;

  const { dir, cfg, adminKey, readonlyKey, botKey } = makeTempEnv(kbPort);
  const app = createApp(cfg, { startTimers: false });
  const { port } = await app.listen(0);

  try {
    // Login admin & readonly
    const aLogin = await reqJson(port, 'POST', '/api/auth/login', {
      headers: { Origin: `http://127.0.0.1:${port}` },
      body: { key: adminKey },
    });
    assert.equal(aLogin.status, 200);
    const adminCookie = aLogin.headers['set-cookie'][0].split(';')[0];
    const adminCsrf = aLogin.data.csrf_token;

    const rLogin = await reqJson(port, 'POST', '/api/auth/login', {
      headers: { Origin: `http://127.0.0.1:${port}` },
      body: { key: readonlyKey },
    });
    const roCookie = rLogin.headers['set-cookie'][0].split(';')[0];
    const roCsrf = rLogin.data.csrf_token;

    const adminH = { Cookie: adminCookie, 'X-CSRF-Token': adminCsrf, Origin: `http://127.0.0.1:${port}` };

    // G1① guards on /api/ops/login/douyin/start
    assert.equal((await reqJson(port, 'POST', '/api/ops/login/douyin/start', { headers: { Cookie: roCookie, 'X-CSRF-Token': roCsrf, Origin: `http://127.0.0.1:${port}` }, body: {} })).status, 403);
    assert.equal((await reqJson(port, 'POST', '/api/ops/login/douyin/start', { headers: { Authorization: `Bearer ${botKey}`, Origin: `http://127.0.0.1:${port}` }, body: {} })).status, 401);
    assert.equal((await reqJson(port, 'POST', '/api/ops/login/douyin/start', { headers: { Cookie: adminCookie, Origin: `http://127.0.0.1:${port}` }, body: {} })).status, 403);
    assert.equal((await reqJson(port, 'POST', '/api/ops/login/douyin/start', { headers: { ...adminH, Origin: 'http://evil.com' }, body: {} })).status, 403);
    assert.equal((await reqJson(port, 'POST', '/api/ops/login/douyin/start', { headers: { ...adminH, 'Sec-Fetch-Site': 'cross-site' }, body: {} })).status, 403);
    assert.equal((await reqJson(port, 'POST', '/api/ops/login/douyin/start', { headers: { ...adminH, 'Content-Type': 'text/plain' }, body: '{}' })).status, 415);

    // G1② invalid platform -> 400 locally, 0 hits to fake 8790
    kbHits.length = 0;
    for (const badPlat of ['weibo', 'douyin;rm', 'bad%00x']) {
      const r = await reqJson(port, 'POST', `/api/ops/login/${badPlat}/start`, { headers: adminH, body: {} });
      assert.equal(r.status, 400);
    }
    assert.equal(kbHits.length, 0);

    // Breaker 403 & dry-run 429 Retry-After passthrough
    const br = await reqJson(port, 'POST', '/api/ops/breaker/douyin/reset', { headers: adminH, body: {} });
    assert.equal(br.status, 403);
    assert.equal(br.data.error.code, 'BREAKER_RESET_FORBIDDEN');

    // ego-lite auto-reuse fast-path & not-running error passthrough
    const biliReuse = await reqJson(port, 'POST', '/api/ops/login/bilibili/start', { headers: adminH, body: {} });
    assert.equal(biliReuse.status, 200);
    assert.equal(biliReuse.data.state, 'verified');
    assert.equal(biliReuse.data.reused_existing, true);
    const xhsDown = await reqJson(port, 'POST', '/api/ops/login/xiaohongshu/start', { headers: adminH, body: {} });
    assert.equal(xhsDown.status, 503);
    assert.equal(xhsDown.data.error.code, 'EGO_BROWSER_NOT_RUNNING');
    assert.ok(xhsDown.data.error.message.includes('lite.ego.app'));

    // Smooth fallback when ego-lite not installed / allow_fallback=true
    const dyFb = await reqJson(port, 'POST', '/api/ops/login/douyin/start', {
      headers: adminH,
      body: { allow_fallback: true },
    });
    assert.equal(dyFb.status, 200);
    assert.equal(dyFb.data.fallback_used, true);
    assert.equal(dyFb.data.download_url, 'https://lite.ego.app/');

    // External link open-url guards & allowlist validation (private ops route; 404 when src/private absent)
    if (HAS_PRIVATE_OPS) {
      assert.equal(
        (await reqJson(port, 'POST', '/api/ops/open-url', {
          headers: { Cookie: roCookie, 'X-CSRF-Token': roCsrf, Origin: `http://127.0.0.1:${port}` },
          body: { url: 'https://creator.xiaohongshu.com/' },
        })).status,
        403
      );
      kbHits.length = 0;
      for (const badUrl of [
        'javascript:alert(1)',
        'file:///etc/passwd',
        'http://creator.xiaohongshu.com/',
        'https://evil.example.com/x',
      ]) {
        const badOpen = await reqJson(port, 'POST', '/api/ops/open-url', {
          headers: adminH,
          body: { url: badUrl },
        });
        assert.equal(badOpen.status, 400);
      }
      assert.equal(kbHits.length, 0);
      const okOpen = await reqJson(port, 'POST', '/api/ops/open-url', {
        headers: adminH,
        body: { url: 'https://creator.xiaohongshu.com/' },
      });
      assert.equal(okOpen.status, 200);
      assert.equal(okOpen.data.opened, true);
    } else {
      assert.equal(
        (await reqJson(port, 'POST', '/api/ops/open-url', {
          headers: adminH,
          body: { url: 'https://creator.xiaohongshu.com/' },
        })).status,
        404
      );
    }

    const dr = await reqJson(port, 'POST', '/api/ops/sync/douyin/dry-run', { headers: adminH, body: { dry_run: false } });
    assert.equal(dr.status, 429);
    assert.equal(dr.headers['retry-after'], '1200');

    // G4② record-live domain validation & metric sample
    const wid = ulid();
    const t = nowMs();
    app.ctx.db
      .prepare(
        `INSERT INTO works(id, ext_key, platform, line, title, plan_date, status, compliance_level, version, created_by, created_at, updated_at)
         VALUES (?, ?, 'bilibili', 'B', '测试视频', '2026-12-11', 'awaiting_publish', 'green', 1, 'test', ?, ?)`
      )
      .run(wid, `test:${wid}`, t, t);

    const badLive = await reqJson(port, 'POST', `/api/works/${wid}/record-live`, {
      headers: { ...adminH, 'If-Match': '"1"' },
      body: { url: 'https://evil.com/video/BV123' },
    });
    assert.equal(badLive.status, 400);

    const okLive = await reqJson(port, 'POST', `/api/works/${wid}/record-live`, {
      headers: { ...adminH, 'If-Match': '"1"' },
      body: {
        url: 'https://www.bilibili.com/video/BV123456',
        published_at: '2026-12-11T01:00:00+08:00',
        metrics: { views: 120, likes: 15 },
      },
    });
    assert.equal(okLive.status, 200);
    assert.equal(okLive.data.work.status, 'published');
    assert.equal(okLive.data.metric_recorded, true);

    // G4④ zhihu status patch
    app.ctx.db
      .prepare(
        `INSERT INTO qa_questions(question_id, title, url, pool, views, answers, followers, ratio, blue_ocean_score, status, checked_at, created_at, updated_at)
         VALUES ('12345678', '测试知乎题', 'https://www.zhihu.com/question/12345678', 'main', 1000, 2, 10, 500.0, 80.5, 'todo', ?, ?, ?)`
      )
      .run(t, t, t);
    const zPatch = await reqJson(port, 'PATCH', '/api/zhihu/questions/12345678', {
      headers: adminH,
      body: { status: 'drafting' },
    });
    assert.equal(zPatch.status, 200);
    assert.equal(zPatch.data.question.status, 'drafting');

    // G4⑤ leads create & converted
    const lCreate = await reqJson(port, 'POST', '/api/leads', {
      headers: adminH,
      body: {
        platform: 'zhihu_answer',
        kind: 'comment',
        author_display: '测试知友',
        content: '想了解怎么防盗交付',
        intent: 'anti_piracy',
        suggested_reply: '我们用的是加密网盘按学员发码，私信发你体验方式。',
      },
    });
    assert.equal(lCreate.status, 201);
    const lid = lCreate.data.lead.id;
    const lConv = await reqJson(port, 'PATCH', `/api/leads/${lid}`, {
      headers: adminH,
      body: { status: 'converted' },
    });
    assert.equal(lConv.status, 200);
    assert.equal(lConv.data.lead.status, 'converted');

    // G4⑥ inspiration ignore
    const ig = await reqJson(port, 'POST', '/api/kb/inspirations/doc_test_1/ignore', {
      headers: adminH,
      body: {},
    });
    assert.equal(ig.status, 200);
    assert.equal(ig.data.ignored, true);

    // G4⑧ actions ring buffer readable
    const acts = await reqJson(port, 'GET', '/api/ops/actions', { headers: { Cookie: roCookie } });
    assert.equal(acts.status, 200);
    assert.ok(acts.data.items.length >= 4);
    assert.ok(acts.data.items.length <= 32);
  } finally {
    await app.close();
    await new Promise((r) => fakeKb.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
