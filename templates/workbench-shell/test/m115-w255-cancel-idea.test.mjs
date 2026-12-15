import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import { readFrontendFile, readAllFrontendCss } from './helpers/frontend-sources.mjs';

function startMockKb() {
  const state = { patchCalls: [], failPatch: false };
  const docs = { doc_cancel_1: { doc_id: 'doc_cancel_1', content_sha256: 'sha_1' } };

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const body = raw ? JSON.parse(raw) : null;
      const gm = /^\/api\/v1\/docs\/([^/?]+)$/.exec(req.url);
      if (gm && req.method === 'GET') {
        const d = docs[decodeURIComponent(gm[1])];
        if (!d) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 'NOT_FOUND' } }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json', ETag: `"${d.content_sha256}"` });
        res.end(JSON.stringify({ doc_id: d.doc_id, frontmatter: {}, content_sha256: d.content_sha256 }));
        return;
      }
      const wm = /^\/api\/v1\/docs\/([^/?]+)\/workflow$/.exec(req.url);
      if (wm && req.method === 'PATCH') {
        if (state.failPatch) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 'BOOM' } }));
          return;
        }
        state.patchCalls.push({ docId: decodeURIComponent(wm[1]), body });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ doc_id: decodeURIComponent(wm[1]), content_sha256: 'sha_2' }));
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

function insertWork(db, { id, status = 'idea', docId = null }) {
  const now = Date.now();
  db.prepare(
    `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date,
        source_kb_doc_id, kb_sync_state, version, created_by, created_at, updated_at)
     VALUES (?, ?, 'douyin', 'B', ?, ?, '2026-12-15', ?, 'synced', 1, 'admin', ?, ?)`
  ).run(id, `ext:${id}`, '取消选题测试', status, docId, now, now);
}

test('W255-1: 取消选题：删除 idea 作品，并把知识库那条恢复为「未转选题」', async () => {
  const kb = await startMockKb();
  const env = await createTestEnv({ kbBaseUrl: kb.baseUrl });
  try {
    const db = env.app.ctx.db;
    const admin = await loginRole(env.port, env.keys.adminKey);
    const wid = '01M9W2550000000000000000A1';
    insertWork(db, { id: wid, docId: 'doc_cancel_1' });
    db.prepare(
      `INSERT INTO metric_samples(work_id, sampled_at, views, source, created_by, created_at)
       VALUES (?, ?, 10, 'manual', 'admin', ?)`
    ).run(wid, Date.now(), Date.now());

    const res = await httpRequest({
      port: env.port,
      method: 'POST',
      path: `/api/works/${wid}/cancel-idea`,
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
      body: {},
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.cancelled, true);
    assert.equal(res.json.kb_restored, true);

    assert.equal(db.prepare('SELECT id FROM works WHERE id = ?').get(wid), undefined, '作品行应被删除');
    assert.equal(
      db.prepare('SELECT COUNT(*) AS n FROM metric_samples WHERE work_id = ?').get(wid).n,
      0,
      'metric_samples 应随外键级联清掉'
    );
    assert.equal(kb.state.patchCalls.length, 1);
    assert.equal(kb.state.patchCalls[0].body.converted_to_topic, false, '知识库那条要恢复成未转选题');
    assert.equal(kb.state.patchCalls[0].body.linked_work_id, null, 'linked_work_id 要清空');
    const audit = db.prepare("SELECT * FROM audit_logs WHERE action = 'work_cancel_idea' AND target_id = ?").get(wid);
    assert.ok(audit, '取消选题要写审计');
  } finally {
    await env.cleanup();
    await kb.close();
  }
});

test('W255-2: 非 idea 状态拒绝（409）；知识库恢复失败时不删本地（502）', async () => {
  const kb = await startMockKb();
  const env = await createTestEnv({ kbBaseUrl: kb.baseUrl });
  try {
    const db = env.app.ctx.db;
    const admin = await loginRole(env.port, env.keys.adminKey);

    const drafting = '01M9W2550000000000000000A2';
    insertWork(db, { id: drafting, status: 'drafting' });
    const r1 = await httpRequest({
      port: env.port,
      method: 'POST',
      path: `/api/works/${drafting}/cancel-idea`,
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
      body: {},
    });
    assert.equal(r1.status, 409, '只有选题中（idea）才能取消');
    assert.ok(db.prepare('SELECT id FROM works WHERE id = ?').get(drafting), '非 idea 不得被删');

    const idea = '01M9W2550000000000000000A3';
    insertWork(db, { id: idea, docId: 'doc_cancel_1' });
    kb.state.failPatch = true;
    const r2 = await httpRequest({
      port: env.port,
      method: 'POST',
      path: `/api/works/${idea}/cancel-idea`,
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
      body: {},
    });
    assert.equal(r2.status, 502, '知识库恢复失败应报错');
    assert.ok(db.prepare('SELECT id FROM works WHERE id = ?').get(idea), '知识库没恢复成功就不能删本地作品');
  } finally {
    await env.cleanup();
    await kb.close();
  }
});

test('W255-3: 前端有「取消选题」按钮并调新接口；回填上线表单网格已放宽不再截断占位文字', () => {
  const js = readFrontendFile('views/work-sheet.js');
  assert.ok(js.includes('取消选题'), '作品详情须有取消选题按钮');
  assert.ok(js.includes('/cancel-idea'), '按钮须调用 /api/works/:id/cancel-idea');
  assert.ok(js.includes("if (w.status === 'idea')"), '取消选题只对选题中显示');

  const css = readAllFrontendCss().replace(/\/\*[\s\S]*?\*\//g, '');
  const form = css.match(/\.record-live-form\s*\{([^}]*)\}/);
  assert.ok(form, '应有 .record-live-form 规则');
  assert.match(form[1], /grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/);
  assert.equal(/auto/.test(form[1].match(/grid-template-columns:[^;]*;/)?.[0] || ''), false, '不再把保存按钮挤在同一行');
  const submit = css.match(/\.record-live-submit\s*\{([^}]*)\}/);
  assert.match(submit[1], /grid-column:\s*1\s*\/\s*-1;/, '保存按钮单独占一行');
});
