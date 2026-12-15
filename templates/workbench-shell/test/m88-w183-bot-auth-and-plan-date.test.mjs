import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import { todayShanghai } from '../src/lib/time.mjs';

import { readAllFrontendCss, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';
const execFileAsync = promisify(execFile);
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP_CSS = readAllFrontendCss();

function stripCssComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

function startMockKb() {
  const nowIso = new Date().toISOString();
  const docs = {
    doc_bot_conv: {
      doc_id: 'doc_bot_conv',
      title: 'Bot 双鉴权转选题测试素材',
      summary: 'AI Agent 知识库自动化工作流验证。',
      source_platform: 'douyin',
      media_kind: 'video',
      captured_at: nowIso,
      content_sha256: 'sha_bot_conv',
      converted_to_topic: false,
      linked_work_id: null,
    },
    doc_ui_conv: {
      doc_id: 'doc_ui_conv',
      title: '浏览器 Cookie 转选题测试素材',
      summary: '浏览器会话回归验证。',
      source_platform: 'bilibili',
      media_kind: 'video',
      captured_at: nowIso,
      content_sha256: 'sha_ui_conv',
      converted_to_topic: false,
      linked_work_id: null,
    },
    doc_pick_tomorrow: {
      doc_id: 'doc_pick_tomorrow',
      title: 'AI 智能体知识库自动排期到明天的测试选题',
      summary: 'DeepSeek Harness 私有化知识库防盗加密课程变现实战。',
      source_platform: 'douyin',
      media_kind: 'video',
      deep_watch: 'done',
      captured_at: nowIso,
      content_sha256: 'sha_pick_tomorrow',
      converted_to_topic: false,
      linked_work_id: null,
    },
    doc_pick_today: {
      doc_id: 'doc_pick_today',
      title: 'AI 知识库默认排期今天的向后兼容测试选题',
      summary: '不传 plan-date 时默认落到今天的网盘资料库兼容回归验证。',
      source_platform: 'xiaohongshu',
      media_kind: 'text',
      captured_at: nowIso,
      content_sha256: 'sha_pick_today',
      converted_to_topic: false,
      linked_work_id: null,
    },
  };

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const body = raw ? JSON.parse(raw) : null;

      if (req.url.startsWith('/api/v1/inspirations')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ items: Object.values(docs) }));
        return;
      }

      const getM = /^\/api\/v1\/docs\/([^/?]+)$/.exec(req.url);
      if (getM && req.method === 'GET') {
        const d = docs[decodeURIComponent(getM[1])];
        if (!d) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 'NOT_FOUND' } }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json', ETag: `"${d.content_sha256}"` });
        res.end(JSON.stringify({ doc_id: d.doc_id, frontmatter: { title: d.title }, content_sha256: d.content_sha256 }));
        return;
      }

      const wfM = /^\/api\/v1\/docs\/([^/?]+)\/workflow$/.exec(req.url);
      if (wfM && req.method === 'PATCH') {
        const d = docs[decodeURIComponent(wfM[1])];
        if (!d) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 'NOT_FOUND' } }));
          return;
        }
        d.converted_to_topic = Boolean(body?.converted_to_topic);
        d.linked_work_id = body?.linked_work_id || null;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ doc_id: d.doc_id, content_sha256: d.content_sha256 }));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'NOT_FOUND' } }));
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}/api/v1`,
        docs,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

test('W183-1: 4 个接口支持 Bot Bearer + 浏览器双鉴权，无凭证 401，非法 Bot 名 403，convert 落 Bot 审计', async () => {
  const kb = await startMockKb();
  const env = await createTestEnv({ kbBaseUrl: kb.baseUrl });
  try {
    const admin = await loginRole(env.port, env.keys.adminKey);
    const botHeaders = { Authorization: `Bearer ${env.keys.botKey}`, 'X-Bot-Name': 'shiyi' };
    const badBotHeaders = { Authorization: `Bearer ${env.keys.botKey}`, 'X-Bot-Name': 'unknown_bot' };

    for (const p of ['/api/overview', '/api/kb/inspirations', '/api/works']) {
      assert.equal((await httpRequest({ port: env.port, path: p })).status, 401, `${p} 无凭证应 401`);
      assert.equal((await httpRequest({ port: env.port, path: p, headers: badBotHeaders })).status, 403, `${p} 非法 X-Bot-Name 应 403`);
      assert.equal((await httpRequest({ port: env.port, path: p, headers: { Authorization: 'Bearer bad_token', 'X-Bot-Name': 'shiyi' } })).status, 401, `${p} 错 token 应 401`);
      assert.equal((await httpRequest({ port: env.port, path: p, headers: botHeaders })).status, 200, `${p} Bot Bearer 应 200`);
      assert.equal((await httpRequest({ port: env.port, path: p, headers: { Cookie: admin.cookie } })).status, 200, `${p} 浏览器 Cookie 应 200`);
    }

    // POST /api/kb/inspirations/:docId/convert 无凭证 401、非法 Bot 名 403、Bot 200 + 落审计、浏览器 200
    assert.equal(
      (
        await httpRequest({
          port: env.port,
          method: 'POST',
          path: '/api/kb/inspirations/doc_bot_conv/convert',
          headers: { 'Idempotency-Key': 'w183_unauth_01' },
          body: { platform: 'douyin', line: 'B' },
        })
      ).status,
      401
    );
    assert.equal(
      (
        await httpRequest({
          port: env.port,
          method: 'POST',
          path: '/api/kb/inspirations/doc_bot_conv/convert',
          headers: { ...badBotHeaders, 'Idempotency-Key': 'w183_badbot_01' },
          body: { platform: 'douyin', line: 'B' },
        })
      ).status,
      403
    );

    const rBotConv = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/kb/inspirations/doc_bot_conv/convert',
      headers: { ...botHeaders, 'Idempotency-Key': 'w183_bot_conv_01' },
      body: { platform: 'douyin', line: 'B', plan_date: '2026-12-15' },
    });
    assert.equal(rBotConv.status, 200);
    assert.equal(rBotConv.json.work.created_by, 'shiyi');
    assert.equal(rBotConv.json.work.plan_date, '2026-12-15');

    const auditRow = env.app.ctx.db
      .prepare("SELECT actor_role, actor_label, action, target_id FROM audit_logs WHERE action = 'kb_convert_inspiration' AND target_id = ?")
      .get(rBotConv.json.work.id);
    assert.ok(auditRow, 'Bot 调用 convert 必须落审计');
    assert.equal(auditRow.actor_role, 'bot');
    assert.equal(auditRow.actor_label, 'shiyi');
    assert.equal(auditRow.action, 'kb_convert_inspiration');

    const rUiConv = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/kb/inspirations/doc_ui_conv/convert',
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf, 'Idempotency-Key': 'w183_ui_conv_01' },
      body: { platform: 'bilibili', line: 'B' },
    });
    assert.equal(rUiConv.status, 200);
  } finally {
    await env.cleanup();
    await kb.close();
  }
});

test('W183-2: autoPickInspirations HTTP 与 CLI 支持 --plan-date、默认今天、非法日期 400 + 零新增裸色', async () => {
  const kb = await startMockKb();
  const env = await createTestEnv({ kbBaseUrl: kb.baseUrl });
  try {
    const botHeaders = { Authorization: `Bearer ${env.keys.botKey}`, 'X-Bot-Name': 'shiyi' };
    const today = todayShanghai();

    // HTTP 非法 plan_date 返回 400
    const rBad = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/inspiration/auto-pick',
      headers: botHeaders,
      body: { limit: 1, dryRun: true, plan_date: '2026-13-99' },
    });
    assert.equal(rBad.status, 400);
    assert.equal(rBad.json.error.code, 'INVALID_REQUEST');

    const cliPath = path.join(ROOT, 'bin/wb.mjs');
    if (fs.existsSync(cliPath)) {
      // CLI --plan-date 2026-12-15 转出作品 plan_date 精确为 2026-12-15
      const { stdout: outTomorrow } = await execFileAsync(
        process.execPath,
        [cliPath, 'inspiration', 'auto-pick', '--limit', '1', '--plan-date', '2026-12-15'],
        { cwd: ROOT, env: { ...process.env, WB_HOME: env.tmpDir }, encoding: 'utf8' }
      );
      const parsedTomorrow = JSON.parse(outTomorrow);
      assert.equal(parsedTomorrow.ok, true);
      assert.equal(parsedTomorrow.plan_date, '2026-12-15');
      assert.equal(parsedTomorrow.items[0].work.plan_date, '2026-12-15');

      // CLI 不传 --plan-date 向后兼容默认今天
      const { stdout: outToday } = await execFileAsync(
        process.execPath,
        [cliPath, 'inspiration', 'auto-pick', '--limit', '1'],
        { cwd: ROOT, env: { ...process.env, WB_HOME: env.tmpDir }, encoding: 'utf8' }
      );
      const parsedToday = JSON.parse(outToday);
      assert.equal(parsedToday.ok, true);
      assert.equal(parsedToday.plan_date, today);
      assert.equal(parsedToday.items[0].work.plan_date, today);

      // CLI 非法 --plan-date 2026-13-99 退出非 0 且报非法日期错误
      let cliErr = null;
      try {
        await execFileAsync(
          process.execPath,
          [cliPath, 'inspiration', 'auto-pick', '--limit', '1', '--plan-date', '2026-13-99'],
          { cwd: ROOT, env: { ...process.env, WB_HOME: env.tmpDir }, encoding: 'utf8' }
        );
      } catch (e) {
        cliErr = e;
      }
      assert.ok(cliErr && cliErr.code !== 0, '非法 --plan-date 必须非零退出');
      assert.match(String(cliErr.stderr || cliErr.message), /YYYY-MM-DD/);
    }

    // 零新增裸色门禁（17）
    // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
    const bareCount = countNonTokenBareColorLines();
    assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
  } finally {
    await env.cleanup();
    await kb.close();
  }
});
