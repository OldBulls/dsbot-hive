import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import { measurePlatformTitleLen, normalizeTitleForPlatform } from '../src/lib/title-spec.mjs';
import { runComplianceCheck } from '../src/rules/engine.mjs';
import { addDays, todayShanghai } from '../src/lib/time.mjs';

import { readAllFrontendJs, readAllFrontendCss, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();

const CHANNELS_80_TITLE =
  '示例长标题开源项目效率合集清单，覆盖十个本地工具演示，全部支持离线运行与本地索引：涵盖文档检索、批量脚本编排与自动同步流程的实测对比汇总指南与入门清单说明演示篇';

function stripCssComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

function startGapMockKb(initialDocs) {
  const docs = { ...initialDocs };
  const state = { empty: false, patchCalls: [] };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const body = raw ? JSON.parse(raw) : null;

      if (req.url.startsWith('/api/v1/inspirations')) {
        const items = state.empty ? [] : Object.values(docs);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ items }));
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
        res.end(
          JSON.stringify({
            doc_id: d.doc_id,
            frontmatter: { title: d.title },
            content_sha256: d.content_sha256,
          })
        );
        return;
      }

      const wfM = /^\/api\/v1\/docs\/([^/?]+)\/workflow$/.exec(req.url);
      if (wfM && req.method === 'PATCH') {
        const docId = decodeURIComponent(wfM[1]);
        const d = docs[docId];
        if (!d) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 'NOT_FOUND' } }));
          return;
        }
        state.patchCalls.push({ docId, body });
        d.converted_to_topic = Boolean(body.converted_to_topic);
        d.linked_work_id = body.linked_work_id || null;
        d.content_sha256 = `sha_patched_${state.patchCalls.length}`;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ doc_id: docId, content_sha256: d.content_sha256 }));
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
        state,
        docs,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

test('W180-1: 标题字数规范与语义截断（视频号 6-16 字 / 小红书 ≤20 / B站 ≤80）及审计留痕', async () => {
  // 1. 实盘 80 字视频号案例：语义断点在中文逗号前截断，生成 15 字不劈词短标题
  const chNorm = normalizeTitleForPlatform(CHANNELS_80_TITLE, 'channels');
  assert.equal(chNorm.originalLen, 80);
  assert.equal(chNorm.truncated, true);
  assert.equal(chNorm.tooShort, false);
  assert.equal(chNorm.passesTitleLen, true);
  assert.equal(chNorm.shortTitle, '示例长标题开源项目效率合集清单');
  assert.equal(chNorm.resultLen, 15);
  assert.ok(chNorm.resultLen >= 6 && chNorm.resultLen <= 16);

  // 无标点混排英文词不劈词
  const noPunct = normalizeTitleForPlatform('教你用OpenClaw和ClaudeCode快速搭建私有知识库', 'channels');
  assert.equal(noPunct.truncated, true);
  assert.ok(noPunct.resultLen >= 6 && noPunct.resultLen <= 16);
  assert.equal(/Claude(?!Code)|Open(?!Claw)/.test(noPunct.shortTitle), false, '不得在英文词中间劈开');

  // 短于 min（视频号 < 6 字）：保留原文且标记 tooShort
  const shortCh = normalizeTitleForPlatform('AI工具', 'channels');
  assert.equal(shortCh.truncated, false);
  assert.equal(shortCh.tooShort, true);
  assert.equal(shortCh.passesTitleLen, false);
  assert.equal(shortCh.shortTitle, 'AI工具');

  // 小红书超 20 字截断并通过合规 TITLE_LEN
  const xhsLong = normalizeTitleForPlatform(
    '一个人跑通12个平台：选题写稿剪辑发布全交给AI工作流实战分享',
    'xhs_note'
  );
  assert.equal(xhsLong.truncated, true);
  assert.ok(measurePlatformTitleLen('xhs_note', xhsLong.workTitle) <= 20);
  assert.ok(measurePlatformTitleLen('xhs_note', xhsLong.shortTitle) <= 20);

  // B站超 80 字截断且 short_title <= 40 满足 DB CHECK
  const biliLong = normalizeTitleForPlatform(
    '从零搭建私有化知识库与多平台自动化内容增长工作台完整复盘：涵盖抖音视频号小红书B站知乎公众号六端防盗加密交付、合规预检门禁、数据采样与 AI 自动拆解全流程实操指南',
    'bilibili'
  );
  assert.equal(biliLong.truncated, true);
  assert.ok([...biliLong.workTitle].length <= 80);
  assert.ok([...biliLong.shortTitle].length <= 40);

  // 2. 端到端走 POST /api/kb/inspirations/:docId/convert，验证入库 short_title、TITLE_LEN 通过、审计写 title_truncated / title_too_short
  const nowIso = new Date().toISOString();
  const kb = await startGapMockKb({
    doc_ch_80: {
      doc_id: 'doc_ch_80',
      title: CHANNELS_80_TITLE,
      source_platform: 'channels',
      media_kind: 'video',
      captured_at: nowIso,
      content_sha256: 'sha_ch_80',
    },
    doc_ch_short: {
      doc_id: 'doc_ch_short',
      title: 'AI工具',
      source_platform: 'channels',
      media_kind: 'video',
      captured_at: nowIso,
      content_sha256: 'sha_ch_short',
    },
  });
  const env = await createTestEnv({ kbBaseUrl: kb.baseUrl });
  try {
    const admin = await loginRole(env.port, env.keys.adminKey);

    const r1 = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/kb/inspirations/doc_ch_80/convert',
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf, 'Idempotency-Key': 'w180_idem_ch_80' },
      body: { platform: 'channels', line: 'B' },
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.json.work.short_title, '示例长标题开源项目效率合集清单');
    assert.equal([...r1.json.work.short_title].length, 15);
    assert.equal(r1.json.title_check.truncated, true);

    // 跑合规预检确认 TITLE_LEN 直接 pass
    const dbRow = env.app.ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(r1.json.work.id);
    const comp = await runComplianceCheck(dbRow, env.cfg);
    const tlItem = comp.result.checklist.find((c) => c.item === 'TITLE_LEN');
    assert.equal(tlItem?.status, 'pass', `视频号转换后 TITLE_LEN 必须 pass，实际: ${JSON.stringify(tlItem)}`);

    // 查审计 title_truncated
    const truncAudit = env.app.ctx.db
      .prepare("SELECT * FROM audit_logs WHERE action = 'title_truncated' AND target_id = ?")
      .get(r1.json.work.id);
    assert.ok(truncAudit, '超过平台上限必须写 title_truncated 审计记录');
    const truncDetail = JSON.parse(truncAudit.detail_json);
    assert.equal(truncDetail.original_len, 80);
    assert.equal(truncDetail.result_len, 15);
    assert.equal(truncDetail.short_title, '示例长标题开源项目效率合集清单');

    // 短于 min：保留原文并写 title_too_short 审计提示
    const r2 = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/kb/inspirations/doc_ch_short/convert',
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf, 'Idempotency-Key': 'w180_idem_ch_short' },
      body: { platform: 'channels', line: 'B' },
    });
    assert.equal(r2.status, 200);
    assert.equal(r2.json.work.short_title, 'AI工具');
    assert.equal(r2.json.title_check.too_short, true);
    const shortAudit = env.app.ctx.db
      .prepare("SELECT * FROM audit_logs WHERE action = 'title_too_short' AND target_id = ?")
      .get(r2.json.work.id);
    assert.ok(shortAudit, '短于平台下限时应写 title_too_short 审计提示');
  } finally {
    await env.cleanup();
    await kb.close();
  }
});

// 注：原 W180-2（依赖 src/private/gap-fill-scheduler.mjs）已拆至 src/private/gap-fill-scheduler.test.mjs，
// 确保公开母版不含 src/private/** 时 test/** 全量可运行。

test('W180-3: GET /api/works/production-queue 分组契约 + 前端待制作卡点与筛选 + 零新增裸色', async () => {
  const env = await createTestEnv();
  try {
    const db = env.app.ctx.db;
    const today = todayShanghai();
    const dMinus2 = addDays(today, -2);
    const dPlus2 = addDays(today, 2);
    const dPlus3 = addDays(today, 3);
    const now = Date.now();

    const ins = db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, review_archived, version, created_by, created_at, updated_at)
       VALUES (?, ?, ?, 'B', ?, ?, ?, ?, 1, 'admin', ?, ?)`
    );
    ins.run('01M9PQ00000000000000000001', 'ext:pq1', 'douyin', '逾期2天抖音选题', 'idea', dMinus2, 0, now, now);
    ins.run('01M9PQ00000000000000000002', 'ext:pq2', 'douyin', '今日抖音选题', 'idea', today, 0, now + 1, now + 1);
    ins.run('01M9PQ00000000000000000003', 'ext:pq3', 'channels', '两天后视频号选题', 'idea', dPlus2, 0, now + 2, now + 2);
    ins.run('01M9PQ00000000000000000004', 'ext:pq4', 'bilibili', '三天后远期选题(不应入列)', 'idea', dPlus3, 0, now + 3, now + 3);
    ins.run('01M9PQ00000000000000000005', 'ext:pq5', 'xhs_note', '已在制作中(不应入列)', 'drafting', today, 0, now + 4, now + 4);
    ins.run('01M9PQ00000000000000000006', 'ext:pq6', 'wechat_mp', '已归档选题(不应入列)', 'idea', dMinus2, 1, now + 5, now + 5);

    // 未登录 401
    const rUnauth = await httpRequest({ port: env.port, path: '/api/works/production-queue' });
    assert.equal(rUnauth.status, 401);

    // 浏览器鉴权 + Bot Bearer 鉴权均放行
    const admin = await loginRole(env.port, env.keys.adminKey);
    const rAdmin = await httpRequest({
      port: env.port,
      path: '/api/works/production-queue',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(rAdmin.status, 200);
    assert.equal(rAdmin.json.total, 3);
    assert.equal(rAdmin.json.cutoff_date, dPlus2);
    assert.equal(rAdmin.json.max_overdue_days, 2);
    assert.equal(rAdmin.json.by_platform.douyin.length, 2);
    assert.equal(rAdmin.json.by_platform.channels.length, 1);
    assert.equal(rAdmin.json.by_platform.bilibili, undefined);
    assert.equal(rAdmin.json.by_platform.xhs_note, undefined);
    assert.deepEqual(
      Object.keys(rAdmin.json.by_platform.douyin[0]).sort(),
      ['dispatched', 'dispatched_at', 'dispatched_to', 'id', 'overdue_days', 'plan_date', 'platform', 'short_title', 'suggested_assignee', 'title']
    );
    assert.equal(rAdmin.json.by_platform.douyin[0].overdue_days, 2);
    assert.equal(rAdmin.json.by_platform.douyin[1].overdue_days, 0);

    const rBot = await httpRequest({
      port: env.port,
      path: '/api/works/production-queue',
      headers: { Authorization: `Bearer ${env.keys.botKey}`, 'X-Bot-Name': env.cfg.bot_names[0] },
    });
    assert.equal(rBot.status, 200);
    assert.equal(rBot.json.total, 3);

    // 前端契约：待制作作品卡点排在逾期未发之后、待人工发布之前；支持 #/works?needs_production=1
    const idxRed = APP_JS.indexOf("label: '红灯待发作品'");
    const idxOverdue = APP_JS.indexOf("label: '逾期未发作品'");
    const idxProd = APP_JS.indexOf("label: '待制作作品'");
    const idxGap = APP_JS.indexOf("label: '今日排期缺位'");
    const idxAwaiting = APP_JS.indexOf("label: '待人工发布作品'");
    assert.ok(
      idxRed > 0 && idxOverdue > idxRed && idxProd > idxOverdue && idxGap > idxProd && idxAwaiting > idxGap,
      '待推进事项顺序必须为：红灯 -> 逾期未发 -> 待制作作品 -> 今日排期缺位 -> 待人工发布'
    );
    assert.ok(APP_JS.includes("#/works?needs_production=1"), '待制作作品卡点必须跳转 #/works?needs_production=1');
    assert.ok(APP_JS.includes("query.get('needs_production') === '1'"), '作品墙必须支持 needs_production=1 筛选');
    assert.ok(APP_JS.includes('/api/works/production-queue'), '总览页应接入 /api/works/production-queue');

    // 零新增裸色门禁（保持 17）
    // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
    const bareCount = countNonTokenBareColorLines();
    assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
  } finally {
    await env.cleanup();
  }
});
