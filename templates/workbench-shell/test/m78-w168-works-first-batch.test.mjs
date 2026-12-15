import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readAllFrontendJs, readAllFrontendCss, readFrontendFile, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();

function stripCssComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('W168 内容与把关页第一批 4 处修复：台账平台不折行 / 无封面卡去重收紧 / 复盘缩略图不裁字 / 留档隐藏视图切换器', () => {
  const css = stripCssComments(APP_CSS);

  // 1. 台账表平台列桌面端不折行
  assert.match(
    css,
    /@media\s*\(min-width:\s*680px\)\s*\{[\s\S]*?\.works-ledger-tw\s+td:nth-child\(2\)\s+\.flex-row\s*\{\s*flex-wrap:\s*nowrap;\s*gap:\s*6px;\s*\}/,
    '桌面端台账表平台列 .flex-row 必须 flex-wrap: nowrap; gap: 6px'
  );

  // 2. 无封面卡：移除 .poster-fallback-head 重复平台图标、按媒体类型区分 18 字内摘要、收紧高度与居中分布（且保留 W159 契约）
  const fbHeadBlock = APP_JS.slice(
    APP_JS.indexOf("class: 'poster-fallback-head'"),
    APP_JS.indexOf("class: 'poster-fallback-summary'")
  );
  assert.equal(fbHeadBlock.includes('makeBrandLogo('), false, '.poster-fallback-head 内不得再重复渲染平台图标');
  assert.ok(fbHeadBlock.includes("class: 'poster-fallback-stage'"), '.poster-fallback-head 必须放阶段小标');
  assert.ok(fbHeadBlock.includes("class: 'chip chip-tint-line'"), '.poster-fallback-head 必须保留业务线标签');

  const worksJs = readFrontendFile('views/works.js');
  const snippetFn = worksJs.slice(worksJs.indexOf('function buildTextCardSnippet('));
  assert.ok(snippetFn.length > 0 && snippetFn.includes('isVideoTextCardPlatform('), '视频/图文无封面卡摘要须由平台配置驱动');
  assert.equal(snippetFn.includes('纯文字稿件'), false, '不得再对视频/图文一刀切输出「纯文字稿件」');
  assert.ok(snippetFn.includes('尚未生产封面素材 · 点击查看脚本与预检'), '视频类缺省摘要应为脚本口径');
  assert.ok(snippetFn.includes('尚未生产封面素材 · 点击查看文案与预检'), '图文类缺省摘要应为文案口径');

  const mediaMatch = css.match(/\.poster-media\.is-text-card\s*\{([^}]*)\}/);
  assert.ok(mediaMatch && /min-height:\s*(?:72|88)px;/.test(mediaMatch[1]), '无封面卡 min-height 应保持紧凑（W231 收紧至 72px）');
  const fbMatch = css.match(/\.poster-media\.is-text-card\s+\.poster-fallback\s*\{([^}]*)\}/);
  assert.ok(
    fbMatch && /justify-content:\s*flex-start;/.test(fbMatch[1]) && /gap:\s*8px;/.test(fbMatch[1]),
    '无封面卡 .poster-fallback 应顶对齐 justify-content: flex-start; gap: 8px 消掉上下空带（W231 更新）'
  );

  // 3. 复盘留档缩略图 88×88 + 1px 边框 + --card-soft 底 + object-fit: contain 不裁字
  const thumbMatch = css.match(/\.review-archive-thumb\s*\{([^}]*)\}/);
  assert.ok(thumbMatch, '应存在 .review-archive-thumb 规则');
  assert.match(thumbMatch[1], /width:\s*88px;/);
  assert.match(thumbMatch[1], /height:\s*88px;/);
  assert.match(thumbMatch[1], /border:\s*1px solid var\(--line\);/);
  assert.match(thumbMatch[1], /background:\s*var\(--card-soft\);/);
  const thumbImgMatch = css.match(/\.review-archive-thumb\s+img\s*\{([^}]*)\}/);
  assert.ok(thumbImgMatch && /object-fit:\s*contain;/.test(thumbImgMatch[1]), '复盘留档缩略图必须 object-fit: contain 不裁字');

  // 4. 复盘留档隐藏 [海报墙 | 台账表] 视图切换器
  assert.ok(
    APP_JS.includes("isArchiveTab ? 'seg works-mode-seg is-hidden' : 'seg works-mode-seg'"),
    '复盘留档分流时必须给视图切换分段器挂 is-hidden 隐藏'
  );
  assert.match(css, /\.seg\.works-mode-seg\.is-hidden\s*\{\s*display:\s*none;\s*\}/);

  // 5. :root 外裸色值严格维持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
