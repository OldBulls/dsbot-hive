import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import { isHttpOrHttpsUrl } from '../public/components/format.js';
import {
  readAllFrontendJs,
  readFrontendFile,
  countNonTokenBareColorLines,
} from './helpers/frontend-sources.mjs';

// Minimal valid 1x1 WebP (VP8L) and PNG bytes for authentic asset responses
const SAMPLE_WEBP = Buffer.from(
  'UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
  'base64'
);
const SAMPLE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

function createTempVaultWithAssets() {
  const vaultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-kb-vault-'));
  const monthDir = path.join(vaultDir, 'assets', '2026-12');
  const srcDir = path.join(vaultDir, '30_Sources');
  fs.mkdirSync(monthDir, { recursive: true });
  fs.mkdirSync(srcDir, { recursive: true });

  fs.writeFileSync(path.join(monthDir, 'fa45edf4b63b134d.webp'), SAMPLE_WEBP);
  fs.writeFileSync(path.join(monthDir, '封面 示意图.png'), SAMPLE_PNG);
  fs.writeFileSync(path.join(monthDir, 'readme.md'), '# not an image');
  fs.writeFileSync(path.join(monthDir, 'xss.svg'), '<svg xmlns="http://www.w3.org/2000/svg"></svg>');
  fs.writeFileSync(path.join(srcDir, 'note.md'), '# private note');
  fs.writeFileSync(path.join(vaultDir, 'outside-secret.webp'), SAMPLE_WEBP);

  // Symlink escaping assets/ to vault root & symlink disguising a .md as .webp
  fs.symlinkSync(path.join(vaultDir, 'outside-secret.webp'), path.join(monthDir, 'escape-link.webp'));
  fs.symlinkSync(path.join(monthDir, 'readme.md'), path.join(monthDir, 'disguised-md.webp'));

  return {
    vaultDir,
    cleanup: () => fs.rmSync(vaultDir, { recursive: true, force: true }),
  };
}

function createW250MarkdownHarness() {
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
      parentNode: null,
      children: [],
      appendChild(child) {
        if (child === null || child === undefined || child === false) return;
        if (Array.isArray(child)) {
          for (const c of child) this.appendChild(c);
          return;
        }
        if (typeof child === 'object') child.parentNode = this;
        this.children.push(child);
      },
      replaceChild(newChild, oldChild) {
        const idx = this.children.indexOf(oldChild);
        if (idx >= 0) {
          if (newChild && typeof newChild === 'object') newChild.parentNode = this;
          oldChild.parentNode = null;
          this.children.splice(idx, 1, newChild);
        }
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
globalThis.__w250 = {
  resolveInspKbAssetUrl,
  parseInspirationMarkdownBlocks,
  renderInspirationMarkdown,
};`,
    sandbox
  );

  return { api: sandbox.__w250, getInnerHtmlWrites: () => innerHtmlWrites };
}

test('W250-1: GET /api/kb/asset enforces auth, serves vault assets/ images with private cache & ETag, and blocks traversal/symlinks/non-images with 404', async () => {
  const vault = createTempVaultWithAssets();
  const env = await createTestEnv({ kbVaultDir: vault.vaultDir });
  try {
    const { port, keys } = env;
    const admin = await loginRole(port, keys.adminKey);
    const viewer = await loginRole(port, keys.readonlyKey);

    // 1. 未登录 401
    const unauth = await httpRequest({
      port,
      path: '/api/kb/asset?path=assets%2F2026-12%2Ffa45edf4b63b134d.webp',
    });
    assert.equal(unauth.status, 401);

    // 2. 缺 path 参数 400
    const missingParam = await httpRequest({
      port,
      path: '/api/kb/asset',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(missingParam.status, 400);

    // 3. 正常返回 image/webp + private cache + nosniff + ETag + 304 + HEAD
    const okWebp = await httpRequest({
      port,
      path: '/api/kb/asset?path=assets%2F2026-12%2Ffa45edf4b63b134d.webp',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(okWebp.status, 200);
    assert.equal(okWebp.headers['content-type'], 'image/webp');
    assert.equal(okWebp.headers['cache-control'], 'private, max-age=300');
    assert.equal(okWebp.headers['x-content-type-options'], 'nosniff');
    assert.ok(okWebp.headers.etag, '应返回 ETag');
    assert.deepEqual(okWebp.buf, SAMPLE_WEBP);

    const notModified = await httpRequest({
      port,
      path: '/api/kb/asset?path=assets%2F2026-12%2Ffa45edf4b63b134d.webp',
      headers: { Cookie: viewer.cookie, 'If-None-Match': okWebp.headers.etag },
    });
    assert.equal(notModified.status, 304);
    assert.equal(notModified.buf.length, 0);

    const headRes = await httpRequest({
      port,
      method: 'HEAD',
      path: '/api/kb/asset?path=assets%2F2026-12%2Ffa45edf4b63b134d.webp',
      headers: { Cookie: viewer.cookie },
    });
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers['content-type'], 'image/webp');
    assert.equal(headRes.buf.length, 0);

    // 4. 含空格与中文文件名正常返回 image/png
    const cnPath = encodeURIComponent('assets/2026-12/封面 示意图.png');
    const okPng = await httpRequest({
      port,
      path: `/api/kb/asset?path=${cnPath}`,
      headers: { Cookie: admin.cookie },
    });
    assert.equal(okPng.status, 200);
    assert.equal(okPng.headers['content-type'], 'image/png');
    assert.deepEqual(okPng.buf, SAMPLE_PNG);

    // 5. 越界 / 非 assets 目录 / 非图片 / SVG / 软链逃逸 / 软链伪装扩展名 / 不存在 → 全部 404
    const forbiddenOrMissingPaths = [
      '../outside-secret.webp',
      'assets/../outside-secret.webp',
      'assets/2026-12/../../outside-secret.webp',
      '/etc/passwd',
      '30_Sources/note.md',
      'outside-secret.webp',
      'assets/2026-12/readme.md',
      'assets/2026-12/xss.svg',
      'assets/2026-12/escape-link.webp',
      'assets/2026-12/disguised-md.webp',
      'assets/2026-12/not-exists.webp',
      'assets/2026-12\\fa45edf4b63b134d.webp',
    ];
    for (const badPath of forbiddenOrMissingPaths) {
      const res = await httpRequest({
        port,
        path: `/api/kb/asset?path=${encodeURIComponent(badPath)}`,
        headers: { Cookie: admin.cookie },
      });
      assert.equal(res.status, 404, `路径 ${badPath} 必须返回 404，实际 ${res.status}`);
    }

    // 6. 未配置 vaultDir 时安全返回 404
    env.cfg.kb.vault_dir = '';
    env.cfg.adapters.kb.vaultDir = '';
    const noVault = await httpRequest({
      port,
      path: '/api/kb/asset?path=assets%2F2026-12%2Ffa45edf4b63b134d.webp',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(noVault.status, 404);
  } finally {
    await env.cleanup();
    vault.cleanup();
  }
});

test('W250-2: frontend resolveInspKbAssetUrl encodes spaces/CJK, rejects unsafe paths/SVG/embeds, and onError falls back to text placeholder', () => {
  const { api, getInnerHtmlWrites } = createW250MarkdownHarness();

  // 1. 合法相对 assets 路径
  assert.equal(
    api.resolveInspKbAssetUrl('assets/2026-12/fa45edf4b63b134d.webp'),
    '/api/kb/asset?path=assets%2F2026-12%2Ffa45edf4b63b134d.webp'
  );
  assert.equal(
    api.resolveInspKbAssetUrl('./assets/2026-12/封面 示意图.png'),
    `/api/kb/asset?path=${encodeURIComponent('assets/2026-12/封面 示意图.png')}`
  );
  assert.equal(
    api.resolveInspKbAssetUrl('<assets/2026-12/my chart.jpg>'),
    '/api/kb/asset?path=assets%2F2026-12%2Fmy%20chart.jpg'
  );
  assert.equal(
    api.resolveInspKbAssetUrl('assets/2026-12/demo.gif "图片标题"'),
    '/api/kb/asset?path=assets%2F2026-12%2Fdemo.gif'
  );

  // 2. 越界 / 外链 / 绝对路径 / SVG / 非图片全部返回 null
  for (const bad of [
    '',
    '../outside.webp',
    'assets/../outside.webp',
    '/assets/2026-12/a.webp',
    'https://example.com/a.webp',
    'javascript:alert(1)',
    'data:image/png;base64,AAA',
    'assets/2026-12/xss.svg',
    'assets/2026-12/note.md',
    '30_Sources/pic.png',
    'assets/2026-12/a.webp?foo=1',
  ]) {
    assert.equal(api.resolveInspKbAssetUrl(bad), null, `不安全/非白名单路径必须拒绝：${bad}`);
  }

  // 3. Markdown 渲染：合法 assets 图渲染 <figure> + <img>，embed 与 SVG 回退文字占位，onError 无缝回退
  const md = [
    '![图 1](assets/2026-12/fa45edf4b63b134d.webp)',
    '',
    '![[assets/2026-12/obsidian-embed.webp]]',
    '',
    '![SVG 不放行](assets/2026-12/xss.svg)',
  ].join('\n');

  const article = api.renderInspirationMarkdown(md);
  assert.equal(getInnerHtmlWrites(), 0, '严禁调用 innerHTML');
  assert.equal(article.children.length, 3);

  const fig = article.children[0];
  assert.equal(fig.tag, 'figure');
  assert.equal(fig.attrs.class, 'insp-md-figure');
  const btn = fig.children[0];
  assert.equal(btn.tag, 'button');
  const img = btn.children[0];
  assert.equal(img.tag, 'img');
  assert.equal(img.attrs.src, '/api/kb/asset?path=assets%2F2026-12%2Ffa45edf4b63b134d.webp');
  assert.equal(img.attrs.alt, '图 1');
  assert.equal(img.attrs.loading, 'lazy');
  assert.equal(typeof img.attrs.onError, 'function');

  // 触发 onError：figure 就地替换为文字占位 .insp-md-image-note
  img.attrs.onError();
  assert.equal(article.children[0].attrs.class, 'insp-md-image-note');
  assert.equal(article.children[0].children[1].text, '图 1');

  // 第 2、3 块始终为文字占位，不渲染 <img>
  assert.equal(article.children[1].attrs.class, 'insp-md-image-note');
  assert.equal(article.children[2].attrs.class, 'insp-md-image-note');
});

test('W250-3: frontend redlines hold (zero innerHTML, zero inline style, bare colors <= 17, responsive image styles)', () => {
  const allJs = readAllFrontendJs();
  assert.equal(/\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b/.test(allJs), false);
  assert.equal(/\.style\.|\bstyle\s*=/.test(allJs), false);

  const inspCss = readFrontendFile('styles/inspirations.css');
  assert.ok(inspCss.includes('.insp-md-img') && inspCss.includes('max-width: 100%;'));
  assert.ok(inspCss.includes('.insp-img-lightbox'));

  const mobileCss = readFrontendFile('mobile.css');
  assert.ok(mobileCss.includes('.insp-md-figure') && mobileCss.includes('.insp-img-lightbox'));

  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
