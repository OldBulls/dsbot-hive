import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readAllFrontendJs, readAllFrontendCss } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();

test('W130 选题弹药库列表卡片化：独立卡片、标题2行截断、元信息独立一行、按钮落底部右侧且36px', () => {
  // 1. 外层容器保留 #insp-list-anchor 锚点，不再套外层 .panel 白卡
  assert.match(APP_JS, /class:\s*'insp-list-panel',\s*id:\s*'insp-list-anchor'/);
  assert.equal(APP_JS.includes("class: 'panel insp-list-panel'"), false, '不得再白卡套白卡');

  // 2. DOM 结构：标题独占一行 + .insp-row-meta-line 独立于标题下方 + 底部操作区
  const cardMatch = APP_JS.match(/return el\('article', \{ class: 'insp-row' \}, \[[\s\S]*?\]\);/);
  assert.ok(cardMatch, '应存在 .insp-row 卡片渲染块');
  assert.ok(cardMatch[0].includes("class: 'insp-row-top'"));
  assert.ok(cardMatch[0].includes("class: 'insp-row-title'"));
  assert.ok(cardMatch[0].includes("class: 'insp-row-meta-line'"));
  assert.ok(cardMatch[0].includes("class: 'insp-row-actions'"));
  assert.equal(cardMatch[0].includes('insp-row-head'), false, '标题与元信息不得再挤在同一 .insp-row-head 行');

  // 3. 卡片视觉令牌（W134 统一可见描边风）：var(--card) + 1px solid var(--line2) + 18px 圆角 + 轻投影 + 12-16px 间距
  const rowRule = APP_CSS.match(/\.insp-row\s*\{([^}]*)\}/);
  assert.ok(rowRule);
  assert.match(rowRule[1], /background:\s*var\(--card\)/);
  assert.match(rowRule[1], /border:\s*1px solid var\(--line2\)/);
  assert.match(rowRule[1], /border-radius:\s*var\(--r-card\)/);
  assert.match(rowRule[1], /box-shadow:\s*var\(--sh-sm\)/);
  assert.equal(/border-bottom:/.test(rowRule[1]), false, '不再使用连续列表底部分隔线');

  const listRule = APP_CSS.match(/\.insp-list\s*\{([^}]*)\}/);
  assert.ok(listRule);
  const gapMatch = listRule[1].match(/gap:\s*(\d+)px/);
  assert.ok(gapMatch && Number(gapMatch[1]) >= 12 && Number(gapMatch[1]) <= 16, '卡片间距须在 12–16px 之间');

  // 4. 标题 15px / 600 + 2 行截断省略号
  const titleRule = APP_CSS.match(/\.insp-row-title\s*\{([^}]*)\}/);
  assert.ok(titleRule);
  assert.match(titleRule[1], /font-size:\s*15px/);
  assert.match(titleRule[1], /font-weight:\s*600/);
  assert.match(titleRule[1], /-webkit-line-clamp:\s*2/);
  assert.match(titleRule[1], /text-overflow:\s*ellipsis/);

  // 5. 摘要 13px / 1.6 / var(--t2) + 2 行截断省略号
  const sumRule = APP_CSS.match(/\.insp-row-summary\s*\{([^}]*)\}/);
  assert.ok(sumRule);
  assert.match(sumRule[1], /font-size:\s*13px/);
  assert.match(sumRule[1], /line-height:\s*1\.6/);
  assert.match(sumRule[1], /color:\s*var\(--t2\)/);
  assert.match(sumRule[1], /-webkit-line-clamp:\s*2/);
  assert.match(sumRule[1], /text-overflow:\s*ellipsis/);

  // 6. 底部按钮区右对齐 + 36px 标准档位高度
  const actRule = APP_CSS.match(/\.insp-row-actions\s*\{([^}]*)\}/);
  assert.ok(actRule);
  assert.match(actRule[1], /justify-content:\s*flex-end/);
  assert.match(actRule[1], /margin-top:\s*auto/);
  assert.match(APP_CSS, /\.insp-row-actions\s+\.btn\s*\{[^}]*min-height:\s*36px/);
});
