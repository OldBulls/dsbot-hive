import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import { isInternalNonInspirationDoc } from '../src/api/kb.mjs';

function startMixedKbServer(pages) {
  const docsById = new Map();
  for (const p of pages) {
    for (const it of p.items) {
      docsById.set(it.doc_id, it);
    }
  }

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const body = raw ? JSON.parse(raw) : null;

      if (req.url.startsWith('/api/v1/inspirations')) {
        const u = new URL(req.url, 'http://127.0.0.1');
        const cursor = u.searchParams.get('cursor');
        const idx = cursor ? Number(cursor.replace(/^page_/, '')) || 0 : 0;
        const page = pages[idx] || { items: [], next_cursor: null };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(page));
        return;
      }

      const getM = /^\/api\/v1\/docs\/([^/?]+)$/.exec(req.url);
      if (getM && req.method === 'GET') {
        const d = docsById.get(decodeURIComponent(getM[1]));
        if (!d) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 'NOT_FOUND' } }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json', ETag: `"${d.content_sha256 || 'sha_ok'}"` });
        res.end(
          JSON.stringify({
            doc_id: d.doc_id,
            frontmatter: { title: d.title },
            content_sha256: d.content_sha256 || 'sha_ok',
          })
        );
        return;
      }

      const wfM = /^\/api\/v1\/docs\/([^/?]+)\/workflow$/.exec(req.url);
      if (wfM && req.method === 'PATCH') {
        const d = docsById.get(decodeURIComponent(wfM[1]));
        if (!d) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { code: 'NOT_FOUND' } }));
          return;
        }
        d.converted_to_topic = Boolean(body?.converted_to_topic);
        d.linked_work_id = body?.linked_work_id || null;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ doc_id: d.doc_id, content_sha256: d.content_sha256 || 'sha_ok' }));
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
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

test('W289-1: isInternalNonInspirationDoc excludes wiki/project/digest/retro docs and preserves valid inspirations', () => {
  const cfg = { retro_file_prefix: '团队复盘' };

  // Excluded cases
  assert.equal(isInternalNonInspirationDoc({ doc_id: 'wiki_01M9TEST000000000000000001', title: '概念词条' }, cfg), true);
  assert.equal(isInternalNonInspirationDoc({ doc_id: 'prj_01M9TEST000000000000000001', title: '项目总览' }, cfg), true);
  assert.equal(isInternalNonInspirationDoc({ doc_id: 'dig_01M9TEST000000000000000001', title: '今日消化卡' }, cfg), true);
  assert.equal(isInternalNonInspirationDoc({ doc_id: 'digest_01M9TEST00000000000000001', title: '违规留档' }, cfg), true);
  assert.equal(isInternalNonInspirationDoc({ doc_id: 'doc_any_1', doc_type: 'wiki', title: '普通标题' }, cfg), true);
  assert.equal(isInternalNonInspirationDoc({ doc_id: 'doc_any_2', kind: 'project', title: '普通标题' }, cfg), true);
  assert.equal(isInternalNonInspirationDoc({ doc_id: 'doc_any_3', rel_path: '10_Wiki/_Proposed/a.md', title: '普通标题' }, cfg), true);
  assert.equal(isInternalNonInspirationDoc({ doc_id: 'doc_any_4', rel_path: '20_Projects/demo/00.md', title: '普通标题' }, cfg), true);
  assert.equal(isInternalNonInspirationDoc({ doc_id: 'doc_any_5', rel_path: 'workbench-notes/retro.md', title: '普通标题' }, cfg), true);
  assert.equal(isInternalNonInspirationDoc({ doc_id: 'src_man_01', title: '团队复盘｜douyin｜作品标题', source_platform: 'manual' }, cfg), true);
  assert.equal(isInternalNonInspirationDoc({ doc_id: 'src_man_02', title: '复盘｜video｜默认前缀回灌', source_platform: 'manual' }, cfg), true);
  assert.equal(isInternalNonInspirationDoc({ doc_id: 'src_man_03', title: '自定义前缀复盘｜note｜回灌记录', source_platform: 'manual', source_url: null }, cfg), true);
  assert.equal(isInternalNonInspirationDoc({ doc_id: 'src_man_04', title: '发布复盘｜article｜测试', source_platform: 'manual' }, cfg), true);
  assert.equal(isInternalNonInspirationDoc({ doc_id: 'src_man_05', title: 'wk_01M9J8WQJXV547DH4XHXPQ1QBZ（作品复盘）', source_platform: 'manual' }, cfg), true);
  assert.equal(isInternalNonInspirationDoc({ doc_id: 'src_man_06', title: '复盘：留档记录', source_platform: null }, cfg), true);

  // Preserved legitimate inspirations
  assert.equal(
    isInternalNonInspirationDoc(
      {
        doc_id: 'src_xhs_01',
        doc_type: 'source',
        source_platform: 'xiaohongshu',
        source_url: 'https://example.com/note/1',
        title: 'VibeCoding 10 个实用微动效',
      },
      cfg
    ),
    false
  );
  // External creator's post naturally titled with 复盘｜ must NOT be falsely filtered
  assert.equal(
    isInternalNonInspirationDoc(
      {
        doc_id: 'src_dy_02',
        doc_type: 'source',
        source_platform: 'douyin',
        source_url: 'https://example.com/video/2',
        title: '复盘｜我做 AI 副业 3 个月涨粉 10 万的方法',
      },
      cfg
    ),
    false
  );
  // Legitimate manual external inspiration without retro title
  assert.equal(
    isInternalNonInspirationDoc(
      {
        doc_id: 'src_man_valid_01',
        doc_type: 'source',
        source_platform: 'manual',
        source_url: null,
        title: '0基础，教你做出电影感 AI 视频',
      },
      cfg
    ),
    false
  );
});

test('W289-2: GET /api/kb/inspirations (cursor + offset) and POST /api/inspiration/auto-pick filter wiki & internal retros', async () => {
  const nowIso = new Date().toISOString();
  const mockKb = await startMixedKbServer([
    {
      items: [
        {
          doc_id: 'wiki_01M9BAD0000000000000000001',
          title: '网盘防盗加密卖课体系词条',
          summary: '含全部变现锚点词但属于 wiki 词条，必须被排除。',
          source_platform: null,
          value_score: 5,
          captured_at: nowIso,
          content_sha256: 'sha_w1',
        },
        {
          doc_id: 'src_man_01M9RETRO00000000000001',
          title: '工作室复盘｜douyin｜卖课防盗网盘流量费复盘',
          summary: '工作台回灌复盘文档，必须被排除。',
          source_platform: 'manual',
          source_url: null,
          value_score: 5,
          captured_at: nowIso,
          content_sha256: 'sha_r1',
        },
        {
          doc_id: 'src_xhs_01M9VALID00000000000001',
          title: '网盘资料库直读实战：5 年 PDF 一句话翻完',
          summary: '真实外部小红书灵感，命中网盘资料库变现锚点。',
          source_platform: 'xiaohongshu',
          source_url: 'https://example.com/xhs/1',
          media_kind: 'image',
          value_score: 4,
          captured_at: nowIso,
          content_sha256: 'sha_v1',
        },
      ],
      next_cursor: 'page_1',
    },
    {
      items: [
        {
          doc_id: 'prj_01M9BAD0000000000000000002',
          title: '项目定位与定价总览',
          summary: '项目文档必须被排除。',
          source_platform: null,
          value_score: 5,
          captured_at: nowIso,
          content_sha256: 'sha_p1',
        },
        {
          doc_id: 'src_man_01M9WK00000000000000001',
          title: 'wk_01M9J8WQJXV547DH4XHXPQ1QBZ（卖课防盗复盘）',
          summary: 'wk_ 开头内部复盘，必须被排除。',
          source_platform: 'manual',
          source_url: null,
          value_score: 5,
          captured_at: nowIso,
          content_sha256: 'sha_wk1',
        },
        {
          doc_id: 'src_dy_01M9VALID000000000000002',
          title: '复盘｜博主卖课避坑：如何降低云点播流量费与防盗转存',
          summary: '外部博主分享，标题含复盘｜但属于真实外部采集灵感。',
          source_platform: 'douyin',
          source_url: 'https://example.com/dy/2',
          media_kind: 'video',
          deep_watch: 'done',
          value_score: 4,
          captured_at: nowIso,
          content_sha256: 'sha_v2',
        },
        {
          doc_id: 'src_man_01M9VALID00000000000003',
          title: '手动整理：256G 电脑囤满课件如何让 AI 直接查',
          summary: '合法手动外部灵感，命中课件与 256G 锚点。',
          source_platform: 'manual',
          source_url: null,
          value_score: 3,
          captured_at: nowIso,
          content_sha256: 'sha_v3',
        },
      ],
      next_cursor: null,
    },
  ]);

  const env = await createTestEnv({ kbBaseUrl: mockKb.baseUrl });
  try {
    const { port, keys } = env;
    const admin = await loginRole(port, keys.adminKey);

    // 1) Cursor mode via Bot Bearer auth (page 0 only)
    const curRes = await httpRequest({
      port,
      path: '/api/kb/inspirations?limit=50',
      headers: {
        Authorization: `Bearer ${keys.botKey}`,
        'X-Bot-Name': 'growth',
      },
    });
    assert.equal(curRes.status, 200);
    assert.equal(curRes.json.kb_state, 'ok');
    assert.deepEqual(
      curRes.json.items.map((x) => x.doc_id),
      ['src_xhs_01M9VALID00000000000001']
    );

    // 2) Offset mode across both upstream pages via Browser auth
    const off1 = await httpRequest({
      port,
      path: '/api/kb/inspirations?offset=0&limit=2',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(off1.status, 200);
    assert.equal(off1.json.total, 3);
    assert.equal(off1.json.has_more, true);
    assert.deepEqual(
      off1.json.items.map((x) => x.doc_id),
      ['src_xhs_01M9VALID00000000000001', 'src_dy_01M9VALID000000000000002']
    );

    const off2 = await httpRequest({
      port,
      path: '/api/kb/inspirations?offset=2&limit=2',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(off2.status, 200);
    assert.equal(off2.json.total, 3);
    assert.equal(off2.json.has_more, false);
    assert.deepEqual(
      off2.json.items.map((x) => x.doc_id),
      ['src_man_01M9VALID00000000000003']
    );

    // 3) POST /api/inspiration/auto-pick must never pick wiki_ or internal retros
    const pickRes = await httpRequest({
      port,
      method: 'POST',
      path: '/api/inspiration/auto-pick',
      headers: {
        Authorization: `Bearer ${keys.botKey}`,
        'X-Bot-Name': 'growth',
      },
      body: { limit: 3, dry_run: true },
    });
    assert.equal(pickRes.status, 200);
    assert.equal(pickRes.json.items.length, 1);
    assert.equal(pickRes.json.items[0].doc_id, 'src_xhs_01M9VALID00000000000001');
  } finally {
    await env.cleanup();
    await mockKb.close();
  }
});
