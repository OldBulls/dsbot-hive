import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/server.mjs';
import { defaultConfig } from '../src/config.mjs';
import { randomToken, sha256Hex } from '../src/lib/hash.mjs';

import { readAllFrontendJs } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-w119-'));
  const tokenFile = path.join(dir, 'wb.token');
  fs.writeFileSync(tokenFile, 'ckb_fake_w119\n', { mode: 0o600 });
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

test('W119 POST /api/ops/video-keywords: 校验、去重、trim、清空、非 hybrid_watch 409、完整快照转发与审计', async () => {
  const kbSnap = {
    mode: 'hybrid_watch',
    backend_id: 'glm-4.6v',
    reasoning_effort: 'medium',
    private_video_policy: 'allow_cloud_opt_in',
    today_deep_watch: { used: 2, cap: 20 },
    deep_keywords: ['AI', '实操'],
  };

  const fakeKb = await startFakeKb((req, res, body) => {
    if (req.url === '/api/v1/video-mode' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(kbSnap));
      return;
    }
    if (req.url === '/api/v1/video-mode' && req.method === 'POST') {
      kbSnap.deep_keywords = Array.isArray(body?.deep_keywords) ? [...body.deep_keywords] : [];
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ...kbSnap,
          mode: body.mode,
          backend_id: body.backend_id,
          reasoning_effort: body.reasoning_effort,
          deep_keywords: kbSnap.deep_keywords,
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

    // 鉴权与 CSRF 守卫
    assert.equal(
      (await httpReq(port, 'POST', '/api/ops/video-keywords', { headers: roH, body: { keywords: ['AI'] } })).status,
      403
    );
    assert.equal(
      (
        await httpReq(port, 'POST', '/api/ops/video-keywords', {
          headers: { Cookie: adminCookie, Origin: origin },
          body: { keywords: ['AI'] },
        })
      ).status,
      403
    );

    // 1. 31 个词 -> 400 + 中文错误，且零上游调用
    const calls0 = fakeKb.calls.length;
    const r31 = await httpReq(port, 'POST', '/api/ops/video-keywords', {
      headers: adminH,
      body: { keywords: Array.from({ length: 31 }, (_, i) => `词${i}`) },
    });
    assert.equal(r31.status, 400);
    assert.equal(r31.data?.error?.code, 'INVALID_REQUEST');
    assert.match(r31.data?.error?.message || '', /[\u4e00-\u9fa5]/);
    assert.equal(fakeKb.calls.length, calls0);

    // 超过 40 字 / 非数组 -> 400 + 中文错误
    const rTooLong = await httpReq(port, 'POST', '/api/ops/video-keywords', {
      headers: adminH,
      body: { keywords: ['a'.repeat(41)] },
    });
    assert.equal(rTooLong.status, 400);
    assert.equal(rTooLong.data?.error?.code, 'INVALID_REQUEST');
    assert.match(rTooLong.data?.error?.message || '', /[\u4e00-\u9fa5]/);

    const rNotArr = await httpReq(port, 'POST', '/api/ops/video-keywords', {
      headers: adminH,
      body: { keywords: 'AI' },
    });
    assert.equal(rNotArr.status, 400);
    assert.equal(rNotArr.data?.error?.code, 'INVALID_REQUEST');

    // 2. trim + 大小写不敏感去重（保留首次原始大小写）+ 完整快照字段转发
    const rDedup = await httpReq(port, 'POST', '/api/ops/video-keywords', {
      headers: adminH,
      body: { keywords: ['  AI  ', 'ai', 'DeepSeek', '\tdeepseek\n', ' 工作台 '] },
    });
    assert.equal(rDedup.status, 200);
    assert.deepEqual(rDedup.data.deep_keywords, ['AI', 'DeepSeek', '工作台']);
    assert.equal(rDedup.data.message_zh, '关键词已保存');

    const postCall = fakeKb.calls.filter((c) => c.method === 'POST' && c.url === '/api/v1/video-mode').at(-1);
    assert.ok(postCall, '应转发 POST /api/v1/video-mode 给 KB');
    assert.equal(postCall.body.mode, 'hybrid_watch');
    assert.equal(postCall.body.backend_id, 'glm-4.6v');
    assert.equal(postCall.body.reasoning_effort, 'medium');
    assert.equal(postCall.body.daily_cap, 20);
    assert.equal(postCall.body.private_video_policy, 'allow_cloud_opt_in');
    assert.equal(postCall.body.confirm_proxy, true);
    assert.equal(postCall.body.confirm_private_cloud, true);
    assert.deepEqual(postCall.body.deep_keywords, ['AI', 'DeepSeek', '工作台']);

    // 审计日志记录 action = 'video_keywords_switch'
    const auditRow = app.ctx.db
      .prepare("SELECT action, result FROM audit_logs WHERE action = 'video_keywords_switch' ORDER BY id DESC LIMIT 1")
      .get();
    assert.ok(auditRow);
    assert.equal(auditRow.result, 'ok');

    // 3. 空数组 -> 允许（清空全部关键词）
    const rEmpty = await httpReq(port, 'POST', '/api/ops/video-keywords', {
      headers: adminH,
      body: { keywords: [] },
    });
    assert.equal(rEmpty.status, 200);
    assert.deepEqual(rEmpty.data.deep_keywords, []);
    const postEmpty = fakeKb.calls.filter((c) => c.method === 'POST' && c.url === '/api/v1/video-mode').at(-1);
    assert.deepEqual(postEmpty.body.deep_keywords, []);

    // 4. 当前 mode 不是 hybrid_watch -> 409 + 中文说明，且不发 POST 给 KB
    kbSnap.mode = 'offline_ocr';
    const postCountBefore409 = fakeKb.calls.filter((c) => c.method === 'POST').length;
    const r409 = await httpReq(port, 'POST', '/api/ops/video-keywords', {
      headers: adminH,
      body: { keywords: ['AI'] },
    });
    assert.equal(r409.status, 409);
    assert.ok(
      (r409.data?.error?.message || '').includes('当前不是「日常离线 + 重点深看」模式，关键词不会生效'),
      `实际错误：${r409.data?.error?.message}`
    );
    assert.equal(fakeKb.calls.filter((c) => c.method === 'POST').length, postCountBefore409);
  } finally {
    await app.close();
    fakeKb.server.close();
    fs.rmSync(env.dir, { recursive: true, force: true });
  }
});

test('W119 前端静态契约：增删关键词自动调用 /api/ops/video-keywords（非 switchVideoMode 分支），带 1200ms 防抖与离页 flush', () => {
  const src = readAllFrontendJs();

  // 必须包含 /api/ops/video-keywords 调用
  const kwApiIdx = src.indexOf("'/api/ops/video-keywords'");
  assert.ok(kwApiIdx > 0, 'public/app.js 必须调用 /api/ops/video-keywords');

  // 不在 triggerSwitch（/api/ops/video-mode 切换模式分支）内
  const switchStart = src.indexOf('const triggerSwitch = async');
  const switchEnd = src.indexOf('const triggerRepair = async');
  assert.ok(switchStart > 0 && switchEnd > switchStart, '应能定位 triggerSwitch 分支');
  assert.ok(
    kwApiIdx < switchStart || kwApiIdx > switchEnd,
    '/api/ops/video-keywords 调用必须在 switchVideoMode(triggerSwitch) 分支之外'
  );

  // 防抖 1200ms
  assert.match(src, /VIDEO_KEYWORDS_DEBOUNCE_MS\s*=\s*1200/);

  // 「添加」与「删除」之后均触发 scheduleVideoKeywordsSave()
  const addStart = src.indexOf('const addKeyword = () =>');
  const addEnd = src.indexOf('kwInput.addEventListener', addStart);
  assert.ok(addStart > 0 && addEnd > addStart);
  assert.ok(
    src.slice(addStart, addEnd).includes('scheduleVideoKeywordsSave()'),
    'addKeyword 添加后必须触发 scheduleVideoKeywordsSave()'
  );

  const delIdx = src.indexOf('kwList.splice(idx, 1);');
  assert.ok(delIdx > 0);
  assert.ok(
    src.slice(delIdx, delIdx + 200).includes('scheduleVideoKeywordsSave()'),
    '删除关键词后必须触发 scheduleVideoKeywordsSave()'
  );

  // 离开运维页时 flush 未发出的防抖任务
  assert.ok(src.includes('flushVideoKeywordsSave('), '必须提供 flushVideoKeywordsSave() 清理未发出的防抖任务');
});
