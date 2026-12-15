import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import { sourceUrlFromExternalId } from '../src/adapters/platforms/index.mjs';
import { isHttpOrHttpsUrl } from '../public/components/format.js';

function startMockKb(docs) {
  const server = http.createServer((req, res) => {
    const m = /^\/api\/v1\/docs\/([^/?]+)$/.exec(req.url);
    if (m && req.method === 'GET') {
      const d = docs[decodeURIComponent(m[1])];
      if (!d) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'NOT_FOUND' } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(d));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'NOT_FOUND' } }));
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ baseUrl: `http://127.0.0.1:${port}/api/v1`, close: () => new Promise((r) => server.close(() => r())) });
    });
  });
}

test('W260-1: sourceUrlFromExternalId 能从 external_id 拼回原帖链接', () => {
  assert.equal(
    sourceUrlFromExternalId('xiaohongshu', 'xhs_6b06fdb20000000024031a0f'),
    'https://www.xiaohongshu.com/explore/6b06fdb20000000024031a0f'
  );
  assert.equal(sourceUrlFromExternalId('douyin', 'dy_7689131743694421369'), 'https://www.douyin.com/video/7689131743694421369');
  assert.equal(sourceUrlFromExternalId('bilibili', 'bili_34098b246cffd30c'), null, 'B 站 external_id 是哈希，拼不出 BV 号就返回 null');
  assert.equal(sourceUrlFromExternalId('xiaohongshu', 'xhs_bad'), null);
  assert.equal(sourceUrlFromExternalId('', 'xhs_6b06fdb20000000024031a0f'), null);
});

test('W260-2: 详情接口 source_url 为空时用 external_id 兜底；已有 source_url 不被覆盖', async () => {
  const kb = await startMockKb({
    src_xhs_empty: {
      doc_id: 'src_xhs_empty',
      frontmatter: {
        title: '别对AI说如何搞钱做副业，4步指令照抄',
        source_platform: 'xiaohongshu',
        external_id: 'xhs_6b06fdb20000000024031a0f',
      },
      body: '正文',
    },
    src_xhs_has: {
      doc_id: 'src_xhs_has',
      frontmatter: {
        title: '有原文链接的一条',
        source_platform: 'xiaohongshu',
        source_url: 'https://www.xiaohongshu.com/explore/aaaaaaaaaaaaaaaaaaaaaaaa',
      },
      body: '正文',
    },
  });
  const env = await createTestEnv({ kbBaseUrl: kb.baseUrl });
  try {
    const admin = await loginRole(env.port, env.keys.adminKey);
    const r1 = await httpRequest({
      port: env.port,
      path: '/api/kb/inspirations/src_xhs_empty/detail',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.json.source_url, 'https://www.xiaohongshu.com/explore/6b06fdb20000000024031a0f');
    assert.equal(r1.json.external_id, 'xhs_6b06fdb20000000024031a0f');
    assert.equal(
      r1.json.frontmatter.source_url,
      'https://www.xiaohongshu.com/explore/6b06fdb20000000024031a0f',
      'frontmatter.source_url 也要带上兜底值，弹窗底部按钮读的是这个'
    );
    assert.ok(isHttpOrHttpsUrl(r1.json.source_url), '「看原文」按钮只认 http(s) 链接');

    const r2 = await httpRequest({
      port: env.port,
      path: '/api/kb/inspirations/src_xhs_has/detail',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(r2.status, 200);
    assert.equal(r2.json.source_url, 'https://www.xiaohongshu.com/explore/aaaaaaaaaaaaaaaaaaaaaaaa', '已有 source_url 保持不变');
  } finally {
    await env.cleanup();
    await kb.close();
  }
});
