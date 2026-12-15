import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';

// Exact KB 0.2.0 OpenAPI allowed field whitelists (extra="forbid")
const PATCH_WORKFLOW_KEYS = new Set(['converted_to_topic', 'linked_work_id', 'workflow_note', 'expected_updated_at']);
const INGEST_KEYS = new Set(['kind', 'url', 'title', 'body_markdown', 'project_scope', 'sensitivity', 'priority']);

function startStrictMockKb() {
  const docs = {
    kb_doc_001: {
      doc_id: 'kb_doc_001',
      title: '防盗链与企业知识库实操灵感',
      content_sha256: 'sha_v1_0001',
      converted_to_topic: false,
      linked_work_id: null,
      workflow_note: null,
    },
    kb_doc_002: {
      doc_id: 'kb_doc_002',
      title: 'AI 资料包变现闭环拆解',
      content_sha256: 'sha_v1_0002',
      converted_to_topic: false,
      linked_work_id: null,
      workflow_note: null,
    },
  };

  const state = {
    mode: 'ok', // 'ok' | 'conflict_once' | 'forbidden'
    patchCalls: 0,
    ingestCalls: 0,
    lastPatchBody: null,
    lastIngestBody: null,
    lastAuthHeader: null,
    lastInspirationsUrl: null,
    docs,
  };

  const server = http.createServer((req, res) => {
    state.lastAuthHeader = req.headers.authorization || null;
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const body = raw ? JSON.parse(raw) : null;

      if (req.url.startsWith('/api/v1/health')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok', version: '0.2.0', nas: true, open_alerts: 0 }));
        return;
      }

      if (state.mode === 'forbidden') {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'FORBIDDEN', message: 'denied' } }));
        return;
      }

      if (req.url.startsWith('/api/v1/inspirations')) {
        state.lastInspirationsUrl = req.url;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            items: [
              { doc_id: 'wiki_static_001', title: '静态项目文档', source_platform: null },
              { doc_id: 'src_man_static_001', title: '手动外部选题灵感', source_platform: null },
              ...Object.values(docs).map((d) => ({
                doc_id: d.doc_id,
                title: d.title,
                source_platform: d.doc_id === 'kb_doc_002' ? 'douyin' : 'wechat',
              })),
            ],
          })
        );
        return;
      }

      const docGetMatch = /^\/api\/v1\/docs\/([^/?]+)$/.exec(req.url);
      if (docGetMatch && req.method === 'GET') {
        const d = docs[decodeURIComponent(docGetMatch[1])];
        if (!d) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'not found' } }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json', ETag: `"${d.content_sha256}"` });
        res.end(
          JSON.stringify({
            doc_id: d.doc_id,
            frontmatter: { title: d.title },
            content_sha256: d.content_sha256,
            updated_at: '2026-12-10T22:00:00+08:00',
          })
        );
        return;
      }

      const wfMatch = /^\/api\/v1\/docs\/([^/?]+)\/workflow$/.exec(req.url);
      if (wfMatch && req.method === 'PATCH') {
        state.patchCalls += 1;
        state.lastPatchBody = body;
        const d = docs[decodeURIComponent(wfMatch[1])];
        if (!d) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 'NOT_FOUND' } }));
          return;
        }
        // Strict extra="forbid" check matching real KB 0.2.0
        for (const k of Object.keys(body || {})) {
          if (!PATCH_WORKFLOW_KEYS.has(k)) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: { code: 'INVALID_FIELD', message: `extra_forbidden: ${k}` } }));
            return;
          }
        }
        const ifMatch = String(req.headers['if-match'] || '').replace(/^"|"$/g, '');
        if (!ifMatch) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 'INVALID_REQUEST', message: 'If-Match required' } }));
          return;
        }
        if (state.mode === 'conflict_once' && state.patchCalls === 1) {
          // Simulate concurrent update on KB side changing content_sha256
          d.content_sha256 = 'sha_v2_0001';
          res.writeHead(409, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 'CONFLICT', message: 'sha mismatch' } }));
          return;
        }
        if (ifMatch !== d.content_sha256) {
          res.writeHead(409, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 'CONFLICT', message: 'sha mismatch' } }));
          return;
        }
        d.converted_to_topic = Boolean(body.converted_to_topic);
        d.linked_work_id = body.linked_work_id ?? null;
        d.workflow_note = body.workflow_note ?? null;
        d.content_sha256 = `sha_v3_${state.patchCalls}`;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            doc_id: d.doc_id,
            content_sha256: d.content_sha256,
            updated_at: '2026-12-10T22:01:00+08:00',
          })
        );
        return;
      }

      if (req.url === '/api/v1/ingest' && req.method === 'POST') {
        state.ingestCalls += 1;
        state.lastIngestBody = body;
        // Strict extra="forbid" + required kind check matching real KB 0.2.0
        for (const k of Object.keys(body || {})) {
          if (!INGEST_KEYS.has(k)) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: { code: 'INVALID_FIELD', message: `extra_forbidden: ${k}` } }));
            return;
          }
        }
        if (!['wechat_url', 'web_url', 'manual_note'].includes(body?.kind)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 'INVALID_FIELD', message: 'kind required' } }));
          return;
        }
        res.writeHead(202, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ job_id: `job_retro_${state.ingestCalls}`, status: 'queued' }));
        return;
      }

      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'NOT_FOUND' } }));
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({
        port,
        baseUrl: `http://127.0.0.1:${port}/api/v1`,
        state,
        close: () =>
          new Promise((r) => {
            server.closeAllConnections?.();
            server.close(() => r());
          }),
      });
    });
  });
}

test('M3-G3 strict KB 0.2.0 contract: GET /docs title+sha, 409 retry, idempotent re-convert, retro ingest, offline 202', async () => {
  const mockKb = await startStrictMockKb();
  const env = await createTestEnv({ kbBaseUrl: mockKb.baseUrl });
  try {
    const { port, keys, app } = env;
    const admin = await loginRole(port, keys.adminKey);

    // 1. GET /api/kb/inspirations -> 200, includes global in project_scope, prioritizes real platform sources, never leaks ckb_ token
    const insp = await httpRequest({ port, path: '/api/kb/inspirations', headers: { Cookie: admin.cookie } });
    assert.equal(insp.status, 200);
    assert.equal(insp.json.kb_state, 'ok');
    assert.equal(insp.json.items.length, 3);
    assert.equal(insp.text.includes('ckb_'), false);
    assert.equal(mockKb.state.lastAuthHeader, `Bearer ${keys.kbToken}`);
    const inspQs = new URL(mockKb.state.lastInspirationsUrl, 'http://127.0.0.1').searchParams;
    const requestedScopes = String(inspQs.get('project_scope') || '').split(',');
    assert.ok(requestedScopes.includes('global'), `Expected project_scope to include global, got ${inspQs.get('project_scope')}`);
    const expectedScope = Array.isArray(env.cfg.kb.project_scope)
      ? env.cfg.kb.project_scope[0] || 'default'
      : env.cfg.kb.project_scope || 'default';
    assert.ok(
      requestedScopes.includes(expectedScope),
      `Expected project_scope to include ${expectedScope}, got ${inspQs.get('project_scope')}`
    );
    assert.equal(inspQs.get('limit'), '50');
    // wiki_ static docs are filtered out; real source_platform items sort ahead of manual platformless inspirations
    assert.equal(insp.json.items.some((x) => String(x.doc_id).startsWith('wiki_')), false);
    assert.ok(insp.json.items[0].source_platform, 'Real source_platform item should rank before platformless docs');
    assert.equal(insp.json.items[2].doc_id, 'src_man_static_001');
    assert.equal(insp.json.items[2].source_platform, null);

    // 1b. GET /api/kb/inspirations?source=douyin&limit=100 clamps upstream limit<=50 and filters cleanly to douyin items
    const inspDy = await httpRequest({ port, path: '/api/kb/inspirations?source=douyin&limit=100', headers: { Cookie: admin.cookie } });
    assert.equal(inspDy.status, 200);
    assert.equal(inspDy.json.kb_state, 'ok');
    assert.equal(inspDy.json.items.length, 1);
    assert.equal(inspDy.json.items[0].doc_id, 'kb_doc_002');
    assert.equal(inspDy.json.items[0].source_platform, 'douyin');
    const dyQs = new URL(mockKb.state.lastInspirationsUrl, 'http://127.0.0.1').searchParams;
    assert.equal(dyQs.get('limit'), '50');

    // 2. P0-1 & P1-1: Convert WITHOUT body.title -> fetches title & content_sha256 from GET /docs, retries once on 409
    mockKb.state.mode = 'conflict_once';
    const conv1 = await httpRequest({
      port,
      method: 'POST',
      path: '/api/kb/inspirations/kb_doc_001/convert',
      headers: {
        Cookie: admin.cookie,
        'X-CSRF-Token': admin.csrf,
        'Idempotency-Key': 'conv_idem_001',
      },
      body: {
        platform: 'zhihu_article',
        line: 'B',
      },
    });
    assert.equal(conv1.status, 200);
    assert.equal(conv1.json.kb_sync, 'done');
    assert.equal(conv1.json.work.title, '防盗链与企业知识库实操灵感');
    assert.equal(mockKb.state.patchCalls, 2);
    assert.equal(mockKb.state.docs.kb_doc_001.converted_to_topic, true);
    assert.equal(mockKb.state.docs.kb_doc_001.linked_work_id, conv1.json.work.id);

    // 3. P1-1: Second convert on SAME doc_id with a NEW Idempotency-Key -> idempotent 200 returning existing work
    const convDup = await httpRequest({
      port,
      method: 'POST',
      path: '/api/kb/inspirations/kb_doc_001/convert',
      headers: {
        Cookie: admin.cookie,
        'X-CSRF-Token': admin.csrf,
        'Idempotency-Key': 'conv_idem_001_second_click',
      },
      body: {
        platform: 'zhihu_article',
        line: 'B',
      },
    });
    assert.equal(convDup.status, 200);
    assert.equal(convDup.json.deduplicated, true);
    assert.equal(convDup.json.work.id, conv1.json.work.id);

    // 4. P0-1 & P2-3: Retro ingest strict IngestRequestIn, Asia/Shanghai +08:00, lead count only, zero lead text
    const workId = conv1.json.work.id;
    app.ctx.db
      .prepare("UPDATE works SET status = 'published', published_at = 1796900000000, url = 'https://zhuanlan.zhihu.com/p/1' WHERE id = ?")
      .run(workId);
    app.ctx.db
      .prepare(
        `INSERT INTO leads(id, ext_key, work_id, platform, kind, author_display, content, intent, intent_score, suggested_reply, reply_ok, status, captured_at, created_by, created_at, updated_at)
         VALUES ('L1', 'lead:1', ?, 'zhihu_article', 'comment', '私密昵称_SECRET_NICK', '私密评论_SECRET_COMMENT', 'anti_piracy', 90, '私信发你清单', 1, 'new', 1, 'social_ops', 1, 1)`
      )
      .run(workId);

    mockKb.state.mode = 'ok';
    const retro1 = await httpRequest({
      port,
      method: 'POST',
      path: `/api/works/${workId}/retro`,
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
      body: { summary: '首日转化良好' },
    });
    assert.equal(retro1.status, 200);
    assert.equal(retro1.json.kb_sync, 'done');
    assert.equal(mockKb.state.ingestCalls, 1);
    assert.equal(mockKb.state.lastIngestBody.kind, 'manual_note');
    assert.ok(mockKb.state.lastIngestBody.body_markdown.includes('+08:00'));
    assert.ok(mockKb.state.lastIngestBody.body_markdown.includes('https://zhuanlan.zhihu.com/p/1'));
    assert.ok(mockKb.state.lastIngestBody.body_markdown.includes('共 1 条'));
    assert.equal(mockKb.state.lastIngestBody.body_markdown.includes('SECRET_NICK'), false);
    assert.equal(mockKb.state.lastIngestBody.body_markdown.includes('SECRET_COMMENT'), false);

    // Second retro call deduplicated
    const retro2 = await httpRequest({
      port,
      method: 'POST',
      path: `/api/works/${workId}/retro`,
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
      body: { summary: '首日转化良好' },
    });
    assert.equal(retro2.status, 200);
    assert.equal(retro2.json.deduplicated, true);
    assert.equal(mockKb.state.ingestCalls, 1);

    // 5. KB 403 passthrough
    mockKb.state.mode = 'forbidden';
    const forb = await httpRequest({ port, path: '/api/kb/inspirations', headers: { Cookie: admin.cookie } });
    assert.equal(forb.status, 403);
    assert.equal(forb.json.error.code, 'KB_FORBIDDEN');

    // 6. KB offline -> graceful 200 on GET, 202 pending outbox on convert
    await mockKb.close();
    const offInsp = await httpRequest({ port, path: '/api/kb/inspirations', headers: { Cookie: admin.cookie } });
    assert.equal(offInsp.status, 200);
    assert.equal(offInsp.json.kb_state, 'offline');

    const offConv = await httpRequest({
      port,
      method: 'POST',
      path: '/api/kb/inspirations/kb_doc_002/convert',
      headers: {
        Cookie: admin.cookie,
        'X-CSRF-Token': admin.csrf,
        'Idempotency-Key': 'conv_idem_002',
      },
      body: {
        platform: 'douyin',
        line: 'C',
        title: 'AI 资料包变现闭环',
      },
    });
    assert.equal(offConv.status, 202);
    assert.equal(offConv.json.kb_sync, 'pending');
    const outboxRow = app.ctx.db.prepare('SELECT state FROM kb_outbox WHERE id = ?').get(offConv.json.outbox_id);
    assert.equal(outboxRow.state, 'pending');
  } finally {
    await env.cleanup();
    await mockKb.close();
  }
});
