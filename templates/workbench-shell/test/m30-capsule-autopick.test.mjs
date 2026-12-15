import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';

import { readAllFrontendJs, readAllFrontendCss } from './helpers/frontend-sources.mjs';
const execFileAsync = promisify(execFile);

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function startAutoPickMockKb() {
  const nowIso = new Date().toISOString();
  const threeDaysAgoIso = new Date(Date.now() - 2 * 24 * 3600 * 1000).toISOString();
  const fortyDaysAgoIso = new Date(Date.now() - 40 * 24 * 3600 * 1000).toISOString();

  const docs = {
    doc_done_kb: {
      doc_id: 'doc_done_kb',
      title: 'KB 侧已转化过的素材（必须跳过）',
      source_platform: 'douyin',
      media_kind: 'video',
      captured_at: nowIso,
      content_sha256: 'sha_done_kb',
      converted_to_topic: true,
      linked_work_id: 'wk_already_kb',
    },
    doc_linked_kb: {
      doc_id: 'doc_linked_kb',
      title: 'KB 侧带 linked_work_id 的素材（必须跳过）',
      source_platform: 'bilibili',
      media_kind: 'video',
      captured_at: nowIso,
      content_sha256: 'sha_linked_kb',
      converted_to_topic: false,
      linked_work_id: 'wk_already_linked',
    },
    doc_ignored_local: {
      doc_id: 'doc_ignored_local',
      title: '本地已忽略的高分 AI 知识库素材（必须跳过）',
      source_platform: 'douyin',
      media_kind: 'video',
      deep_watch: 'done',
      captured_at: nowIso,
      content_sha256: 'sha_ignored_local',
      converted_to_topic: false,
      linked_work_id: null,
    },
    doc_local_converted: {
      doc_id: 'doc_local_converted',
      title: '本地 works 表已存在的高分 AI 素材（必须跳过）',
      source_platform: 'wechat',
      media_kind: 'text',
      captured_at: nowIso,
      content_sha256: 'sha_local_conv',
      converted_to_topic: false,
      linked_work_id: null,
    },
    doc_top_video: {
      doc_id: 'doc_top_video',
      title: 'AI 智能体 + Obsidian 知识库防盗加密课程变现实战',
      summary: '完整拆解个人与机构如何用 DeepSeek Harness + 私有化知识库 MCP 实现加密课程防盗与自动化内容工作流。',
      source_platform: 'douyin',
      media_kind: 'video',
      deep_watch: 'done',
      captured_at: nowIso,
      content_sha256: 'sha_top_video',
      converted_to_topic: false,
      linked_work_id: null,
    },
    doc_second_xhs: {
      doc_id: 'doc_second_xhs',
      title: '个人知识库与网盘资料整理自动化效率工作流',
      summary: '新手也能跟着搭的个人知识整理与效率提升方案，覆盖网页剪藏和日常学习复盘。',
      source_platform: 'xiaohongshu',
      media_kind: 'text',
      captured_at: threeDaysAgoIso,
      content_sha256: 'sha_second_xhs',
      converted_to_topic: false,
      linked_work_id: null,
    },
    doc_third_old: {
      doc_id: 'doc_third_old',
      title: '普通随手记录备忘',
      summary: '一条较早的常规观察记录。',
      source_platform: 'web',
      media_kind: 'text',
      captured_at: fortyDaysAgoIso,
      content_sha256: 'sha_third_old',
      converted_to_topic: false,
      linked_work_id: null,
    },
  };

  const state = {
    mode: 'ok', // 'ok' | 'offline500'
    patchCalls: [],
    docs,
  };

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const body = raw ? JSON.parse(raw) : null;

      if (state.mode === 'offline500') {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'KB_UNAVAILABLE' } }));
        return;
      }

      if (req.url.startsWith('/api/v1/inspirations')) {
        // Deliberately include duplicate doc_top_video to test dedup
        const list = [
          docs.doc_done_kb,
          docs.doc_linked_kb,
          docs.doc_ignored_local,
          docs.doc_local_converted,
          docs.doc_third_old,
          docs.doc_top_video,
          { ...docs.doc_top_video },
          docs.doc_second_xhs,
        ];
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ items: list }));
        return;
      }

      const docGetMatch = /^\/api\/v1\/docs\/([^/?]+)$/.exec(req.url);
      if (docGetMatch && req.method === 'GET') {
        const d = docs[decodeURIComponent(docGetMatch[1])];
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

      const wfMatch = /^\/api\/v1\/docs\/([^/?]+)\/workflow$/.exec(req.url);
      if (wfMatch && req.method === 'PATCH') {
        const docId = decodeURIComponent(wfMatch[1]);
        const d = docs[docId];
        if (!d) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 'NOT_FOUND' } }));
          return;
        }
        state.patchCalls.push({ docId, body, ifMatch: req.headers['if-match'] });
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
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

test('M3.0: POST /api/inspiration/auto-pick enforces auth, validation, real-data filtering, dryRun, KB writeback, and idempotency', async () => {
  const kb = await startAutoPickMockKb();
  const env = await createTestEnv({ kbBaseUrl: kb.baseUrl });
  try {
    const admin = await loginRole(env.port, env.keys.adminKey);
    const ro = await loginRole(env.port, env.keys.readonlyKey);
    const botName = env.cfg.bot_names[0];

    // Seed local ignored mark & local already-converted work + existing douyin works to test balance
    env.app.ctx.db
      .prepare("INSERT INTO inspiration_marks(doc_id, mark, created_by, created_at) VALUES (?, 'ignored', 'admin', 1000)")
      .run('doc_ignored_local');
    env.app.ctx.db
      .prepare(
        `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, source_kb_doc_id, kb_sync_state, version, created_by, created_at, updated_at)
         VALUES ('wk_existing_local', 'kb:doc_local_converted', 'douyin', 'B', '已有选题', 'idea', '2026-12-11', 'doc_local_converted', 'synced', 1, 'admin', 1000, 1000)`
      )
      .run();

    // 1. Auth checks
    const rUnauth = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/inspiration/auto-pick',
      body: { limit: 2, dryRun: true },
    });
    assert.equal(rUnauth.status, 401);

    const rRo = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/inspiration/auto-pick',
      headers: { Cookie: ro.cookie, 'X-CSRF-Token': ro.csrf },
      body: { limit: 2, dryRun: true },
    });
    assert.equal(rRo.status, 403);

    const rNoCsrf = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/inspiration/auto-pick',
      headers: { Cookie: admin.cookie },
      body: { limit: 2, dryRun: true },
    });
    assert.equal(rNoCsrf.status, 403);

    const rBadBot = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/inspiration/auto-pick',
      headers: { Authorization: `Bearer ${env.keys.botKey}`, 'X-Bot-Name': 'unknown_bot' },
      body: { limit: 2, dryRun: true },
    });
    assert.equal(rBadBot.status, 403);

    // 2. Input validation
    for (const badBody of [
      { limit: 0, dryRun: true },
      { limit: 6, dryRun: true },
      { limit: 1.5, dryRun: true },
      { limit: 2, dryRun: 'yes' },
      { limit: 2, dryRun: true, platforms: [] },
      { limit: 2, dryRun: true, platforms: ['tiktok'] },
    ]) {
      const rBad = await httpRequest({
        port: env.port,
        method: 'POST',
        path: '/api/inspiration/auto-pick',
        headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
        body: badBody,
      });
      assert.equal(rBad.status, 400, `Expected 400 for ${JSON.stringify(badBody)}`);
    }

    // 3. Admin dryRun=true: returns top 2 real unconverted items, zero DB writes, zero KB patches
    const rDry = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/inspiration/auto-pick',
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
      body: { limit: 2, dryRun: true },
    });
    assert.equal(rDry.status, 200);
    assert.equal(rDry.json.dry_run, true);
    assert.equal(rDry.json.eligible, 2);
    assert.equal(rDry.json.picked_count, 2);
    assert.equal(rDry.json.converted_count, 0);
    assert.deepEqual(
      rDry.json.items.map((x) => x.doc_id),
      ['doc_top_video', 'doc_second_xhs']
    );
    assert.equal(rDry.json.items[0].line, 'B');
    assert.equal(rDry.json.items[1].line, 'C');
    assert.equal(kb.state.patchCalls.length, 0);
    assert.equal(Number(env.app.ctx.db.prepare('SELECT COUNT(*) AS c FROM works').get().c), 1);

    // 4. Bot Bearer dryRun=false: converts top 2, writes back converted_to_topic=true & linked_work_id
    const rExec = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/inspiration/auto-pick',
      headers: {
        Authorization: `Bearer ${env.keys.botKey}`,
        'X-Bot-Name': botName,
      },
      body: { limit: 2, dryRun: false, platforms: ['bilibili', 'xhs_note'] },
    });
    assert.equal(rExec.status, 200);
    assert.equal(rExec.json.dry_run, false);
    assert.equal(rExec.json.picked_count, 2);
    assert.equal(rExec.json.converted_count, 2);
    assert.equal(rExec.json.kb_synced_count, 2);
    assert.equal(rExec.json.items[0].platform, 'bilibili');
    assert.equal(rExec.json.items[1].platform, 'xhs_note');
    assert.equal(kb.state.patchCalls.length, 2);
    assert.equal(kb.state.docs.doc_top_video.converted_to_topic, true);
    assert.equal(kb.state.docs.doc_top_video.linked_work_id, rExec.json.items[0].work_id);
    assert.equal(kb.state.docs.doc_second_xhs.converted_to_topic, true);
    assert.equal(kb.state.docs.doc_second_xhs.linked_work_id, rExec.json.items[1].work_id);

    // 5. Re-run dryRun=false -> doc_third_old 无变现锚点（C 档）→ 直接淘汰，eligible 0（不再 pickup）
    const rSecond = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/inspiration/auto-pick',
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
      body: { limit: 2, dryRun: false },
    });
    assert.equal(rSecond.status, 200);
    assert.equal(rSecond.json.eligible, 0);
    assert.equal(rSecond.json.picked_count, 0);
    assert.equal(rSecond.json.converted_count, 0);

    // 6. Third run -> 0 eligible, returns empty cleanly with zero fake data
    const rEmpty = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/inspiration/auto-pick',
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
      body: { limit: 2, dryRun: false },
    });
    assert.equal(rEmpty.status, 200);
    assert.equal(rEmpty.json.eligible, 0);
    assert.equal(rEmpty.json.picked_count, 0);
    assert.deepEqual(rEmpty.json.items, []);

    // 7. KB offline -> 503 KB_OFFLINE (no fake data)
    kb.state.mode = 'offline500';
    const rOff = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/inspiration/auto-pick',
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
      body: { limit: 2, dryRun: true },
    });
    assert.equal(rOff.status, 503);
    assert.equal(rOff.json.error.code, 'KB_OFFLINE');
  } finally {
    await env.cleanup();
    await kb.close();
  }
});

test('M3.0: CLI node bin/wb.mjs inspiration auto-pick --dry-run works end-to-end against real config/DB', async (t) => {
  const cliPath = path.join(REPO_ROOT, 'bin/wb.mjs');
  if (!fs.existsSync(cliPath)) {
    t.skip('公开母版不含私有 CLI bin/wb.mjs');
    return;
  }
  const kb = await startAutoPickMockKb();
  const env = await createTestEnv({ kbBaseUrl: kb.baseUrl });
  try {
    const { stdout: outDry } = await execFileAsync(
      process.execPath,
      [path.join(REPO_ROOT, 'bin/wb.mjs'), 'inspiration', 'auto-pick', '--limit', '2', '--dry-run'],
      {
        cwd: REPO_ROOT,
        env: { ...process.env, WB_HOME: env.tmpDir },
        encoding: 'utf8',
      }
    );
    const parsedDry = JSON.parse(outDry);
    assert.equal(parsedDry.ok, true);
    assert.equal(parsedDry.dry_run, true);
    assert.equal(parsedDry.picked_count, 2);
    assert.equal(parsedDry.converted_count, 0);
    assert.equal(kb.state.patchCalls.length, 0);

    const { stdout: outExec } = await execFileAsync(
      process.execPath,
      [path.join(REPO_ROOT, 'bin/wb.mjs'), 'inspiration', 'auto-pick', '--limit', '1'],
      {
        cwd: REPO_ROOT,
        env: { ...process.env, WB_HOME: env.tmpDir },
        encoding: 'utf8',
      }
    );
    const parsedExec = JSON.parse(outExec);
    assert.equal(parsedExec.ok, true);
    assert.equal(parsedExec.dry_run, false);
    assert.equal(parsedExec.converted_count, 1);
    assert.equal(parsedExec.kb_synced_count, 1);
    assert.equal(parsedExec.items[0].doc_id, 'doc_top_video');
  } finally {
    await env.cleanup();
    await kb.close();
  }
});

test('M3.0: 3-part pure-GPU rounded capsule and fast nav follow contracts in frontend', () => {
  const html = fs.readFileSync(path.join(REPO_ROOT, 'public/index.html'), 'utf8');
  const css = readAllFrontendCss();
  const js = readAllFrontendJs();

  assert.ok(html.includes('nav-cap-left') && html.includes('nav-cap-body') && html.includes('nav-cap-right'));
  assert.ok(css.includes('.nav-cap-left') && css.includes('.nav-cap-right') && css.includes('border-radius: 50%'));
  assert.ok(css.includes('.nav-cap-body') && css.includes('width: 64px'));
  assert.ok(js.includes('ensureNavIndicatorParts'));
  assert.ok(js.includes('animateNavScrollTo'));
  assert.ok(js.includes('scrollsnapchanging') && js.includes('scrollsnapchange'));
  assert.ok(js.includes('NAV_FOLLOW_DURATION_MS = 270'));
  assert.ok(
    js.includes('0.12 * dL') &&
      js.includes('0.3 * dR') &&
      js.includes('0.37 * dL') &&
      js.includes('0.63 * dR') &&
      js.includes('0.7 * dL') &&
      js.includes('0.88 * dR')
  );
});
