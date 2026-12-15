import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import vm from 'node:vm';

import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import { isHttpOrHttpsUrl } from '../public/components/format.js';
import {
  readAllFrontendJs,
  readFrontendFile,
  countNonTokenBareColorLines,
} from './helpers/frontend-sources.mjs';

function startMockKbWithWikiServer() {
  const state = {
    failWikis: false,
    requestedDocIds: [],
  };

  const docs = {
    src_video_001: {
      doc_id: 'src_video_001',
      rel_path: '00_Inbox/codex-video-source.md',
      frontmatter: {
        title: 'codex装这4个技能，做视频5小时压缩到5分钟',
        summary: '视频介绍通过 Codex 串联 4 个技能实现视频自动化生产。',
        source_platform: 'xiaohongshu',
        source_url: 'https://www.xiaohongshu.com/explore/demo001',
        captured_at: '2026-12-15T02:40:00+08:00',
        media_kind: 'video',
        deep_watch: 'done',
        value_score: 8.5,
        tags: ['视频自动化', 'Codex'],
      },
      summary: '视频介绍通过 Codex 串联 4 个技能实现视频自动化生产。',
      body: '[00:00] 大家好，今天分享四个技能...\n[00:18] 第一个叫 HyperFrames...',
      links_in: [
        { src_doc_id: 'wiki_main_001', kind: 'cites' },
        { src_doc_id: 'wiki_main_001', kind: 'duplicate_link' },
        { src_doc_id: 'wiki_entity_002', kind: 'cites' },
        { src_doc_id: 'src_other_non_wiki', kind: 'mentions' },
        { src_doc_id: 'wiki_missing_404', kind: 'cites' },
      ],
      content_sha256: 'sha_src_001',
      updated_at: '2026-12-15T02:49:12+08:00',
    },
    wiki_main_001: {
      doc_id: 'wiki_main_001',
      rel_path: '00_Inbox/待审/20261215-concept-Codex-四技能视频自动化流水线.md',
      frontmatter: {
        doc_type: 'wiki',
        title: 'Codex 四技能视频自动化流水线',
        summary: '',
        value_score: 3,
      },
      summary: '',
      body: [
        '---',
        'doc_type: wiki',
        'title: Codex 四技能视频自动化流水线',
        '---',
        '# Codex 四技能视频自动化流水线',
        '',
        '## 概述',
        '由 HyperFrames、ElevenLabs、Remotion、Captions 四个 skill 组成。',
        '',
        '## 分工',
        '| 环节 | 技能 | 职责 |',
        '| --- | --- | --- |',
        '| 想 | HyperFrames | 整理脚本与分镜 |',
        '| 动 | Remotion | 代码渲染画面 |',
        '',
        '## 出处',
        '- [[codex装这4个技能，做视频5小时压缩到5分钟]] L64–L64：「一条自动流水线」',
      ].join('\n'),
      content_sha256: 'sha_wiki_001',
      updated_at: '2026-12-15T02:49:12+08:00',
    },
    wiki_entity_002: {
      doc_id: 'wiki_entity_002',
      rel_path: '00_Inbox/待审/20261215-entity-HyperFrames.md',
      frontmatter: {
        doc_type: 'wiki',
        title: 'HyperFrames',
        summary: '',
      },
      summary: '',
      body: '# HyperFrames\n\n负责「想」的 skill：先把内容整理成脚本与分镜。\n\n## 出处\n- [[codex装这4个技能，做视频5小时压缩到5分钟]] L64',
      content_sha256: 'sha_wiki_002',
      updated_at: '2026-12-15T02:49:12+08:00',
    },
    src_other_non_wiki: {
      doc_id: 'src_other_non_wiki',
      rel_path: '00_Inbox/other-source.md',
      frontmatter: {
        doc_type: 'source',
        title: '另一篇原始收藏（不应混入 wiki_docs）',
      },
      body: '原始收藏内容',
    },
    src_plain_no_wiki: {
      doc_id: 'src_plain_no_wiki',
      rel_path: '00_Inbox/plain-article.md',
      frontmatter: {
        title: '普通图文收藏（未做深度看片）',
        summary: '只有原始摘要与正文。',
        deep_watch: 'none',
      },
      summary: '只有原始摘要与正文。',
      body: '## 正文\n\n这是一篇普通图文收藏，没有 links_in。',
      links_in: [],
      content_sha256: 'sha_plain_001',
      updated_at: '2026-12-15T03:00:00+08:00',
    },
  };

  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/api/v1/health')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', version: '0.3.0' }));
      return;
    }
    const m = /^\/api\/v1\/docs\/([^/?]+)$/.exec(req.url);
    if (m && req.method === 'GET') {
      const id = decodeURIComponent(m[1]);
      state.requestedDocIds.push(id);
      if (state.failWikis && id.startsWith('wiki_')) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'INTERNAL' } }));
        return;
      }
      const d = docs[id];
      if (!d) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'NOT_FOUND' } }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: `"${d.content_sha256 || 'sha'}"` });
      res.end(JSON.stringify(d));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 'NOT_FOUND' } }));
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}/api/v1`,
        state,
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

function createMarkdownHarness() {
  const src = readFrontendFile('views/inspirations.js')
    .replace(/^import\s[^\n]*$/gm, '')
    .replace(/^export\s+(async\s+function|function|const|let)\s/gm, '$1 ');

  let innerHtmlWrites = 0;

  function makeNode(tag, attrs = {}, children = []) {
    const node = {
      nodeType: 1,
      tag: String(tag).toLowerCase(),
      attrs: { ...(attrs || {}) },
      text: attrs?.text ?? '',
      children: [],
      appendChild(child) {
        if (child === null || child === undefined || child === false) return;
        if (Array.isArray(child)) {
          for (const c of child) this.appendChild(c);
          return;
        }
        this.children.push(child);
      },
    };
    Object.defineProperty(node, 'innerHTML', {
      get() {
        return '';
      },
      set() {
        innerHtmlWrites += 1;
        throw new Error('innerHTML is forbidden');
      },
    });
    if (children !== undefined && children !== null) node.appendChild(children);
    return node;
  }

  const sandbox = {
    el: makeNode,
    labelOf: (m, k, fb = '') => (m && m[k] !== undefined ? m[k] : fb),
    document: { createTextNode: (t) => ({ nodeType: 3, text: String(t) }) },
    isHttpOrHttpsUrl,
    DEEP_WATCH_RESULT_MESSAGES: {},
    DEEP_WATCH_STATE_LABELS: {},
    PLATFORM_LABELS: {},
    SOURCE_LABELS: {},
    showToast() {},
    rescueToastFromDialog: () => false,
    restoreToastAfterDialogMutation() {},
    closingDialogs: new WeakMap(),
    cancelDialogClosing() {},
    closeDialogWithAnimation() {},
    attachSheetDragToDismiss() {},
    openModalDialog() {},
    makeEmpty() {},
    renderPager() {},
    cleanTitle: (t) => String(t || ''),
    fmtTime: (ms) => String(ms || ''),
    fmtHHMM: () => '',
    formatActionErrorZh: (a) => `${a}失败`,
    makeIconTile() {},
    makePastelCard() {},
    getSyncFamilies: () => [],
    getDefaultConvertPlatform: () => '',
    getDefaultConvertLine: () => 'B',
    getDefaultPlatformLabel: () => '',
    getExtraInspirationSources: () => [],
    state: {},
    withBusyButton() {},
    confirmDialog() {},
    apiFetch() {},
    makeMobileTopicSeg() {},
    refreshFaults() {},
    renderRoute() {},
  };

  vm.runInNewContext(
    `${src}
globalThis.__w248 = {
  parseInspirationInlineTokens,
  parseInspirationMarkdownBlocks,
  renderInspirationMarkdown,
  stripInspDuplicateHeading,
};`,
    sandbox
  );

  return { api: sandbox.__w248, getInnerHtmlWrites: () => innerHtmlWrites };
}

test('W248-1: GET /api/kb/inspirations/:docId/detail fetches linked wiki docs concurrently, filters non-wiki & deduplicates, and degrades silently on failure', async () => {
  const kb = await startMockKbWithWikiServer();
  const env = await createTestEnv({ kbBaseUrl: kb.baseUrl });
  try {
    const { port, keys } = env;
    const admin = await loginRole(port, keys.adminKey);

    // 1. 带 2 篇 wiki + 重复 link + 1 篇非 wiki + 1 篇 404 → 精准返回 2 篇 wiki_docs
    const res = await httpRequest({
      port,
      path: '/api/kb/inspirations/src_video_001/detail',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(res.status, 200);
    assert.equal(res.json.doc_id, 'src_video_001');
    assert.ok(Array.isArray(res.json.wiki_docs));
    assert.equal(res.json.wiki_docs.length, 2, '应只保留 2 篇 wiki，去重且过滤非 wiki 与 404');
    assert.equal(res.json.wiki_docs[0].doc_id, 'wiki_main_001');
    assert.equal(res.json.wiki_docs[0].title, 'Codex 四技能视频自动化流水线');
    assert.equal(res.json.wiki_docs[0].summary, '', 'summary 为空时正常保留 title 与 body');
    assert.equal(res.json.wiki_docs[0].body.startsWith('# Codex 四技能视频自动化流水线'), true, 'wiki body 须剥离 YAML frontmatter');
    assert.equal(res.json.wiki_docs[1].doc_id, 'wiki_entity_002');
    assert.equal(res.json.wiki_docs[1].title, 'HyperFrames');

    // 验证 getDoc 被去重调用（src_video_001 + 4 个去重后的 links_in）
    assert.equal(kb.state.requestedDocIds.filter((id) => id === 'wiki_main_001').length, 1, '重复 link 不应重复请求 getDoc');

    // 2. 无 wiki 的普通文档 → wiki_docs 为空数组
    const plain = await httpRequest({
      port,
      path: '/api/kb/inspirations/src_plain_no_wiki/detail',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(plain.status, 200);
    assert.deepEqual(plain.json.wiki_docs, []);
    assert.ok(plain.json.body.includes('普通图文收藏'));

    // 3. 拉取 wiki 全部 500 失败 → 主接口照样 200，wiki_docs 静默降级为 []
    kb.state.failWikis = true;
    const degraded = await httpRequest({
      port,
      path: '/api/kb/inspirations/src_video_001/detail',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(degraded.status, 200);
    assert.deepEqual(degraded.json.wiki_docs, []);
    assert.ok(degraded.json.body.includes('[00:00]'));
  } finally {
    await kb.close();
    await env.cleanup();
  }
});

test('W248-2: pure DOM Markdown renderer formats Obsidian [[wikilink]], ![[embed]], tables, strips duplicate H1 without innerHTML', () => {
  const { api, getInnerHtmlWrites } = createMarkdownHarness();

  // 1. 剥离与卡片标题一致的首行 # 标题，不误剥普通正文
  assert.equal(
    api.stripInspDuplicateHeading('# Codex 四技能视频自动化流水线\n\n## 概述\n内容', 'Codex 四技能视频自动化流水线'),
    '## 概述\n内容'
  );
  assert.equal(
    api.stripInspDuplicateHeading('# 不同标题\n\n正文', 'Codex 四技能视频自动化流水线'),
    '# 不同标题\n\n正文'
  );

  // 2. Obsidian [[wikilink]] / [[target|alias]] / ![[embed]] / 带空格图片路径安全渲染
  const md = [
    '## 出处',
    '- [[codex装这4个技能，做视频5小时压缩到5分钟]] L64：「自动化流水线」',
    '- 参考 [[内部文档#小节|别名显示]] 与 ![[assets/clip-frame.png]]',
    '',
    '![带空格配图](assets/my flow chart.png)',
    '',
    '![[assets/cover embed.png]]',
  ].join('\n');

  const article = api.renderInspirationMarkdown(md);
  assert.equal(getInnerHtmlWrites(), 0, '严禁调用 innerHTML');

  const flat = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    flat.push(n);
    if (Array.isArray(n.children)) n.children.forEach(walk);
  };
  walk(article);

  const imgs = flat.filter((n) => n.tag === 'img');
  assert.equal(imgs.length, 1, '合法相对 assets 图片走 /api/kb/asset 代理渲染，Obsidian ![[embed]] 不渲染 <img>');
  assert.equal(
    imgs[0].attrs.src,
    '/api/kb/asset?path=assets%2Fmy%20flow%20chart.png',
    '含空格路径必须经过 encodeURIComponent 编码'
  );
  const wikiSpans = flat.filter((n) => n.attrs?.class === 'insp-md-wikilink');
  assert.equal(wikiSpans.length, 2);
  assert.equal(wikiSpans[0].text, 'codex装这4个技能，做视频5小时压缩到5分钟');
  assert.equal(wikiSpans[1].text, '别名显示');

  const imageNotes = flat.filter((n) => n.attrs?.class === 'insp-md-image-note');
  assert.equal(imageNotes.length, 1, '独立 Obsidian ![[embed]] 仍保持安全文字说明块');

  // 确认渲染后的纯文本节点里不含原始 [[ 或 ]]
  const rawTextNodes = flat.filter((n) => n.nodeType === 3).map((n) => n.text).join('');
  assert.equal(rawTextNodes.includes('[['), false);
  assert.equal(rawTextNodes.includes(']]'), false);
});

test('W248-3: detail dialog renders wiki tab & source tab with zero innerHTML, zero inline style, and bare colors <= 17', () => {
  const allJs = readAllFrontendJs();
  assert.equal(/\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b/.test(allJs), false);
  assert.equal(/\.style\.|\bstyle\s*=/.test(allJs), false);

  const inspJs = readFrontendFile('views/inspirations.js');
  assert.ok(inspJs.includes('doc?.wiki_docs'));
  assert.ok(inspJs.includes("'整理图文'"));
  assert.ok(inspJs.includes("'原始收藏'"));
  assert.ok(inspJs.includes('insp-wiki-card'));

  const mobileCss = readFrontendFile('mobile.css');
  assert.ok(
    mobileCss.includes('.insp-detail-dlg .insp-md-table thead') &&
      mobileCss.includes('display: table-header-group;') &&
      mobileCss.includes('.insp-detail-dlg .insp-md-table td::before'),
    'mobile.css 须保护弹窗内 Markdown 表格不被全局 table 卡片化规则劫持'
  );

  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
