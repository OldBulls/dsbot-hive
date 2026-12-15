import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import { isHttpOrHttpsUrl } from '../public/components/format.js';
import {
  readAllFrontendJs,
  readFrontendFile,
  countNonTokenBareColorLines,
} from './helpers/frontend-sources.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLATFORMS_DEFAULT = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'rules/platforms.default.json'), 'utf8')
);

const UA_SAMPLES = {
  iphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  android:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  harmonyNext:
    'Mozilla/5.0 (Phone; OpenHarmony 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36 ArkWeb/4.1.6.1 Mobile HuaweiBrowser/5.0.4.303',
  harmonyCompat:
    'Mozilla/5.0 (Linux; Android 12; HarmonyOS; ALN-AL00; HMSCore 6.13.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 HuaweiBrowser/14.0 Mobile Safari/537.36',
  desktopMac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
};

function startMockKbDetailServer() {
  const state = {
    mode: 'ok',
    requestedDocIds: [],
  };

  const docs = {
    doc_rich_001: {
      doc_id: 'doc_rich_001',
      rel_path: '02-素材池/AI工作流拆解.md',
      frontmatter: {
        title: 'AI Agent 自动排期与知识库联动实战',
        summary: '拆解如何用知识库沉淀高价值选题，并自动流转到自媒体生产排期。',
        source_platform: 'wechat',
        source_url: 'https://mp.weixin.qq.com/s/example-article-001',
        captured_at: '2026-12-14T18:30:00+08:00',
        value_score: 9.2,
        tags: ['AI工作流', '知识库', '内容增长'],
        entities: ['Obsidian', 'MCP'],
        author: '行业观察笔记',
        media_kind: 'text',
      },
      summary: '拆解如何用知识库沉淀高价值选题，并自动流转到自媒体生产排期。',
      body: [
        '# 核心结论',
        '',
        '> 选题效率的瓶颈不在写作，而在素材结构化沉淀。',
        '',
        '- 第一步：统一收藏入库',
        '- 第二步：抽取**关键论据**与 `MCP` 契约',
        '',
        '![流程图](assets/flow-01.png)',
        '',
        '详见 [参考文档](https://example.com/guide)。',
      ].join('\n'),
      content_sha256: 'sha_rich_001_abcdef',
      updated_at: '2026-12-14T19:00:00+08:00',
    },
    doc_local_fm_002: {
      doc_id: 'doc_local_fm_002',
      rel_path: 'inbox/local-note.md',
      title: '本地笔记含 YAML 头',
      body_markdown: '---\ntitle: 本地笔记含 YAML 头\ntags: [测试]\n---\n\n## 正文第一段\n\n这是去掉头之后的正文。',
      content_sha256: 'sha_local_002',
      updated_at: '2026-12-14T20:00:00+08:00',
    },
  };

  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/api/v1/health')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', version: '0.3.0' }));
      return;
    }

    const docMatch = /^\/api\/v1\/docs\/([^/?]+)$/.exec(req.url);
    if (docMatch && req.method === 'GET') {
      const id = decodeURIComponent(docMatch[1]);
      state.requestedDocIds.push(id);

      if (state.mode === 'forbidden') {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'FORBIDDEN', message: 'denied' } }));
        return;
      }
      if (state.mode === 'error500') {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'INTERNAL', message: 'boom' } }));
        return;
      }

      const d = docs[id];
      if (!d) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'not found' } }));
        return;
      }

      res.writeHead(200, { 'Content-Type': 'application/json', ETag: `"${d.content_sha256}"` });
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

function createPlatformsHarness({ userAgent = UA_SAMPLES.iphone, isMobile = true } = {}) {
  const platformsSrc = readFrontendFile('components/platforms.js')
    .replace(/^import\s[^\n]*$/gm, '')
    .replace(/^export\s+(async\s+function|function|const|let)\s/gm, '$1 ');

  const navigations = [];
  const openedWindows = [];
  const toasts = [];
  const dialogs = [];

  const doc = {
    visibilityState: 'visible',
    body: {
      appendChild(node) {
        dialogs.push(node);
      },
    },
    addEventListener() {},
    removeEventListener() {},
  };

  const win = {
    location: {
      _href: 'https://127.0.0.1:8788/#/qa',
      get href() {
        return this._href;
      },
      set href(v) {
        this._href = String(v);
        navigations.push(String(v));
      },
    },
    matchMedia() {
      return { matches: isMobile };
    },
    open(u, target, features) {
      openedWindows.push({ url: u, target, features });
    },
    addEventListener() {},
    removeEventListener() {},
    setTimeout() {
      return 1;
    },
    clearTimeout() {},
  };

  function el(tag, attrs = {}, children = []) {
    return {
      tag,
      attrs: { ...attrs },
      text: attrs.text || '',
      children: Array.isArray(children) ? children : [children],
      appendChild(c) {
        this.children.push(c);
      },
      addEventListener() {},
      click() {
        if (typeof this.attrs.onClick === 'function') return this.attrs.onClick();
        return undefined;
      },
    };
  }

  const sandbox = {
    navigator: {
      userAgent,
      clipboard: { async writeText() {} },
    },
    window: win,
    document: doc,
    el,
    showToast(msg) {
      toasts.push(String(msg));
    },
    openModalDialog() {},
    closeDialogWithAnimation() {},
    setCoverProfiles() {},
    coverTierOfRatio(r) {
      return r < 0.95 ? 'portrait' : r < 1.6 ? 'square' : 'landscape';
    },
    svgEl(tag, attrs = {}) {
      return el(tag, attrs);
    },
    isHttpOrHttpsUrl,
    encodeURIComponent,
    PLATFORMS_DEFAULT,
  };

  vm.runInNewContext(
    `${platformsSrc}
registerPlatformsConfig({ platforms: PLATFORMS_DEFAULT });
globalThis.__w244 = {
  applyDeeplinkUrlTemplates,
  resolveDeepLinkPlan,
  openExternalLink,
  openExternalGuide,
  platformFromUrl,
};`,
    sandbox
  );

  return {
    api: sandbox.__w244,
    navigations,
    openedWindows,
    toasts,
    dialogs,
  };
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
        throw new Error('innerHTML write is forbidden');
      },
    });
    if (children !== undefined && children !== null) {
      node.appendChild(children);
    }
    return node;
  }

  const sandbox = {
    el: makeNode,
    labelOf: (map, key, fallback = '') => (map && map[key] !== undefined ? map[key] : fallback),
    document: {
      createTextNode(text) {
        return { nodeType: 3, text: String(text) };
      },
    },
    isHttpOrHttpsUrl,
    DEEP_WATCH_RESULT_MESSAGES: {},
    DEEP_WATCH_STATE_LABELS: {},
    PLATFORM_LABELS: {},
    SOURCE_LABELS: {},
    showToast() {},
    rescueToastFromDialog() {
      return false;
    },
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
globalThis.__md = {
  parseInspirationInlineTokens,
  parseInspirationMarkdownBlocks,
  renderInspirationMarkdown,
};`,
    sandbox
  );

  return {
    md: sandbox.__md,
    getInnerHtmlWrites: () => innerHtmlWrites,
  };
}

test('W244-1: GET /api/kb/inspirations/:docId/detail calls ctx.kb.getDoc, maps full fields, enforces auth & handles 404/403/offline', async () => {
  const kb = await startMockKbDetailServer();
  const env = await createTestEnv({ kbBaseUrl: kb.baseUrl });
  try {
    const { port, keys } = env;
    const admin = await loginRole(port, keys.adminKey);
    const viewer = await loginRole(port, keys.readonlyKey);

    // 1. 未登录必须 401
    const unauth = await httpRequest({ port, path: '/api/kb/inspirations/doc_rich_001/detail' });
    assert.equal(unauth.status, 401);

    // 2. 管理员读取：命中 /api/v1/docs/doc_rich_001 并完整映射字段
    const okAdmin = await httpRequest({
      port,
      path: '/api/kb/inspirations/doc_rich_001/detail',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(okAdmin.status, 200);
    assert.equal(okAdmin.json.kb_state, 'ok');
    assert.equal(okAdmin.json.doc_id, 'doc_rich_001');
    assert.equal(okAdmin.json.rel_path, '02-素材池/AI工作流拆解.md');
    assert.equal(okAdmin.json.title, 'AI Agent 自动排期与知识库联动实战');
    assert.equal(okAdmin.json.source_platform, 'wechat');
    assert.equal(okAdmin.json.source_url, 'https://mp.weixin.qq.com/s/example-article-001');
    assert.equal(okAdmin.json.captured_at, '2026-12-14T18:30:00+08:00');
    assert.equal(okAdmin.json.value_score, 9.2);
    assert.deepEqual(okAdmin.json.tags, ['AI工作流', '知识库', '内容增长']);
    assert.deepEqual(okAdmin.json.entities, ['Obsidian', 'MCP']);
    assert.equal(okAdmin.json.content_sha256, 'sha_rich_001_abcdef');
    assert.equal(okAdmin.json.updated_at, '2026-12-14T19:00:00+08:00');
    assert.ok(okAdmin.json.body.includes('# 核心结论'));
    assert.ok(okAdmin.json.body.includes('![流程图](assets/flow-01.png)'));
    assert.equal(okAdmin.json.frontmatter.source_url, 'https://mp.weixin.qq.com/s/example-article-001');
    assert.deepEqual(kb.state.requestedDocIds, ['doc_rich_001']);

    // 3. 只读访客与本地 YAML frontmatter 剥离
    const okViewer = await httpRequest({
      port,
      path: '/api/kb/inspirations/doc_local_fm_002/detail',
      headers: { Cookie: viewer.cookie },
    });
    assert.equal(okViewer.status, 200);
    assert.equal(okViewer.json.body.startsWith('## 正文第一段'), true, '应剥离前端 YAML frontmatter');
    assert.equal(okViewer.json.body.includes('title: 本地笔记'), false);

    // 4. Bot Bearer 只读访问也允许
    const okBot = await httpRequest({
      port,
      path: '/api/kb/inspirations/doc_rich_001/detail',
      headers: {
        Authorization: `Bearer ${keys.botKey}`,
        'X-Bot-Name': env.cfg.bot_names[0],
      },
    });
    assert.equal(okBot.status, 200);
    assert.equal(okBot.json.doc_id, 'doc_rich_001');

    // 5. KB 404 → 404 NOT_FOUND
    const notFound = await httpRequest({
      port,
      path: '/api/kb/inspirations/doc_missing_999/detail',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(notFound.status, 404);
    assert.equal(notFound.json.error.code, 'NOT_FOUND');

    // 6. KB 403 → 403 KB_FORBIDDEN
    kb.state.mode = 'forbidden';
    const forb = await httpRequest({
      port,
      path: '/api/kb/inspirations/doc_rich_001/detail',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(forb.status, 403);
    assert.equal(forb.json.error.code, 'KB_FORBIDDEN');

    // 7. KB 500 → 503 KB_OFFLINE
    kb.state.mode = 'error500';
    const err500 = await httpRequest({
      port,
      path: '/api/kb/inspirations/doc_rich_001/detail',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(err500.status, 503);
    assert.equal(err500.json.error.code, 'KB_OFFLINE');

    // 8. KB 彻底断开 → 503 KB_OFFLINE
    await kb.close();
    const offline = await httpRequest({
      port,
      path: '/api/kb/inspirations/doc_rich_001/detail',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(offline.status, 503);
    assert.equal(offline.json.error.code, 'KB_OFFLINE');
  } finally {
    try {
      await kb.close();
    } catch {
      // already closed
    }
    await env.cleanup();
  }
});

test('W244-2: safe Markdown DOM renderer parses headings/quotes/lists/code/tables/images without innerHTML and blocks unsafe URLs', () => {
  const { md, getInnerHtmlWrites } = createMarkdownHarness();

  const sampleMd = [
    '# 主标题',
    '',
    '> 引用第一行',
    '> 引用第二行',
    '',
    '- 列表一：**重点**与 `inline_code`',
    '- 列表二：含 [合法外链](https://example.com/a) 和 [危险链接](javascript:alert(1))',
    '',
    '1. 步骤一',
    '2. 步骤二 ![小图](assets/inline.png)',
    '',
    '![封面示意图](assets/cover-demo.png)',
    '',
    '| 维度 | 说明 |',
    '| --- | --- |',
    '| 方案 | 纯 DOM |',
    '',
    '```js',
    'const x = 1 < 2 ? "<script>" : "ok";',
    '```',
  ].join('\n');

  const blocks = md.parseInspirationMarkdownBlocks(sampleMd);
  assert.deepEqual(
    Array.from(blocks, (b) => b.type),
    ['heading', 'quote', 'ul', 'ol', 'image', 'table', 'code']
  );

  const article = md.renderInspirationMarkdown(sampleMd);
  assert.equal(getInnerHtmlWrites(), 0, '严禁调用 innerHTML');
  assert.equal(article.tag, 'div');
  assert.equal(article.attrs.class, 'insp-md-article');

  // 收集所有渲染出的节点标签，确认 assets 相对图走 /api/kb/asset 代理且无 javascript: 链接
  const flatNodes = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    flatNodes.push(n);
    if (Array.isArray(n.children)) n.children.forEach(walk);
  };
  walk(article);

  const imgs = flatNodes.filter((n) => n.tag === 'img');
  assert.equal(imgs.length, 2, '合法 assets/ 相对图片应渲染为 <img> 并走 /api/kb/asset 代理');
  assert.ok(
    imgs.every((n) => typeof n.attrs?.src === 'string' && n.attrs.src.startsWith('/api/kb/asset?path=')),
    '所有渲染图片 src 必须走 /api/kb/asset?path= 同源代理'
  );
  assert.ok(
    imgs.some((n) => n.attrs.src === '/api/kb/asset?path=assets%2Fcover-demo.png' && n.attrs.loading === 'lazy'),
    '独立图片行应渲染带 loading=lazy 的代理图片'
  );
  assert.ok(
    imgs.some((n) => n.attrs.src === '/api/kb/asset?path=assets%2Finline.png' && n.attrs.alt === '小图'),
    '行内 assets 图片应渲染代理图片并保留 alt'
  );

  const links = flatNodes.filter((n) => n.tag === 'a');
  assert.equal(links.length, 1, '仅合法 http(s) 链接可渲染为 <a>，javascript: 必须降级为纯文本');
  assert.equal(links[0].attrs.href, 'https://example.com/a');
  assert.equal(links[0].attrs['data-ego-open'], '1');
});

test('W244-3: config-driven deeplink urlTemplates resolve Zhihu question/answer/article URLs on iOS, HarmonyOS NEXT & Android with clean fallback', () => {
  const { api } = createPlatformsHarness();

  // 1. 真实生产 URL：知乎问题页 → zhihu://questions/264621520
  const qUrl = 'https://www.zhihu.com/question/264621520';
  for (const [label, ua, expectedOs] of [
    ['iOS', UA_SAMPLES.iphone, 'ios'],
    ['HarmonyOS NEXT', UA_SAMPLES.harmonyNext, 'harmony_next'],
  ]) {
    const plan = api.resolveDeepLinkPlan('zhihu', qUrl, ua);
    assert.equal(plan.os, expectedOs, label);
    assert.equal(plan.matchedTemplate, true, `${label} 应命中问题深链模板`);
    assert.equal(plan.steps[0].target, 'zhihu://questions/264621520', `${label} 应直达对应问题页`);
    assert.equal(plan.matchedPathLabel, '直达知乎 App 对应问题页');
  }
  for (const ua of [UA_SAMPLES.android, UA_SAMPLES.harmonyCompat]) {
    const adPlan = api.resolveDeepLinkPlan('zhihu', qUrl, ua);
    assert.equal(adPlan.os, 'android');
    assert.equal(adPlan.matchedTemplate, true);
    assert.equal(
      adPlan.steps[0].target,
      `intent://questions/264621520#Intent;scheme=zhihu;package=com.zhihu.android;S.browser_fallback_url=${encodeURIComponent(qUrl)};end`
    );
  }

  // 2. 回答页（更具体路径必须优先于 question 匹配）→ zhihu://answers/<answer_id>
  const ansUrl = 'https://www.zhihu.com/question/264621520/answer/3512345678';
  const ansIos = api.resolveDeepLinkPlan('zhihu', ansUrl, UA_SAMPLES.iphone);
  assert.equal(ansIos.steps[0].target, 'zhihu://answers/3512345678');
  const ansAndroid = api.resolveDeepLinkPlan('zhihu', ansUrl, UA_SAMPLES.android);
  assert.equal(
    ansAndroid.steps[0].target,
    `intent://answers/3512345678#Intent;scheme=zhihu;package=com.zhihu.android;S.browser_fallback_url=${encodeURIComponent(ansUrl)};end`
  );

  // 3. 专栏文章 → zhihu://articles/<article_id>
  const artUrl = 'https://zhuanlan.zhihu.com/p/689012345';
  const artIos = api.resolveDeepLinkPlan('zhihu', artUrl, UA_SAMPLES.iphone);
  assert.equal(artIos.steps[0].target, 'zhihu://articles/689012345');
  const artAndroid = api.resolveDeepLinkPlan('zhihu', artUrl, UA_SAMPLES.android);
  assert.equal(
    artAndroid.steps[0].target,
    `intent://articles/689012345#Intent;scheme=zhihu;package=com.zhihu.android;S.browser_fallback_url=${encodeURIComponent(artUrl)};end`
  );

  // 4. 未匹配模板（创作者后台/热榜等）→ 安全回退默认 scheme，不报错
  const creatorUrl = 'https://www.zhihu.com/creator/manage/creation/all';
  const fbIos = api.resolveDeepLinkPlan('zhihu', creatorUrl, UA_SAMPLES.iphone);
  assert.equal(fbIos.matchedTemplate, false);
  assert.equal(fbIos.steps[0].target, 'zhihu://');
  const fbAndroid = api.resolveDeepLinkPlan('zhihu', creatorUrl, UA_SAMPLES.android);
  assert.equal(
    fbAndroid.steps[0].target,
    `intent://#Intent;scheme=zhihu;package=com.zhihu.android;S.browser_fallback_url=${encodeURIComponent(creatorUrl)};end`
  );

  // 5. 异常正则在 urlTemplates 中安全跳过，不抛异常
  const safeRes = api.applyDeeplinkUrlTemplates(
    [
      { match: '[invalid-regex(', scheme: 'bad://$1' },
      { match: 'example\\.com/item/(\\d+)', scheme: 'demo://items/$1' },
    ],
    'https://example.com/item/42'
  );
  assert.deepEqual({ ...safeRes }, { scheme: 'demo://items/42', androidPath: 'items/42', pathLabel: null });
});

test('W244-4: mobile openExternalLink for Zhihu question opens guide with question deeplink & keeps desktop direct open', () => {
  const qUrl = 'https://www.zhihu.com/question/264621520';

  // 桌面端：直接开原网页，不弹引导面板
  const hPc = createPlatformsHarness({ userAgent: UA_SAMPLES.desktopMac, isMobile: false });
  hPc.api.openExternalLink(qUrl);
  assert.equal(hPc.dialogs.length, 0);
  assert.equal(hPc.openedWindows.length, 1);
  assert.equal(hPc.openedWindows[0].url, qUrl);

  // 手机 iOS：点第一项直达 zhihu://questions/264621520，第三项「仍然打开网页」保持原 URL
  const hMob = createPlatformsHarness({ userAgent: UA_SAMPLES.iphone, isMobile: true });
  hMob.api.openExternalLink(qUrl);
  assert.equal(hMob.dialogs.length, 1);
  const body = hMob.dialogs[0].children[0];
  const opts = body.children.filter((n) => n.attrs.class === 'ext-guide-opt');
  assert.equal(opts.length, 3);
  assert.equal(opts[0].children[0].text, '在 知乎 App 里打开');
  assert.equal(opts[0].children[1].text, '直达知乎 App 对应问题页');
  opts[0].click();
  assert.deepEqual(hMob.navigations, ['zhihu://questions/264621520']);

  // 「仍然打开网页」打开原始网页链接
  opts[2].click();
  assert.equal(hMob.openedWindows[0].url, qUrl);
});

test('W244-5: frontend invariants preserved (zero innerHTML, zero inline style, row click guards action buttons, bare colors <= 17)', () => {
  const allJs = readAllFrontendJs();
  assert.equal(/\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b/.test(allJs), false);
  assert.equal(/\.style\.|\bstyle\s*=/.test(allJs), false);

  const inspJs = readFrontendFile('views/inspirations.js');
  assert.ok(inspJs.includes('/api/kb/inspirations/${encodeURIComponent(docId)}/detail'));
  assert.ok(inspJs.includes("ev.target.closest('button, a, input, select, textarea, label, .insp-row-actions')"));
  assert.ok(inspJs.includes('openModalDialog(dlg)'));
  assert.ok(inspJs.includes('closeDialogWithAnimation('));

  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
