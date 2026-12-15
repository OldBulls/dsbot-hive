import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readAllFrontendCss, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP_CSS = readAllFrontendCss();

function stripCssComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('W157 交互元素禁选与禁长按菜单、正文保留可选、复选框点击无背景块且键盘聚焦暖砖红 ring', () => {
  // 1. 不得用通配符 * 一刀切禁选
  const starRule = APP_CSS.match(/^\*\s*\{([^}]*)\}/m);
  assert.ok(starRule, '应存在全局 * 基础规则');
  assert.equal(starRule[1].includes('user-select'), false, '严禁给 * 一刀切设置 user-select: none');

  // 2. 定位 W157 交互禁选块，校验必选选择器与三属性完整
  const noSelStart = APP_CSS.indexOf('/* W157: 全站交互元素统一禁选');
  const proseStart = APP_CSS.indexOf('/* 正文、标题、摘要、错误提示', noSelStart);
  const selBgStart = APP_CSS.indexOf('img::selection,', proseStart);
  assert.ok(noSelStart > 0 && proseStart > noSelStart && selBgStart > proseStart);

  const noSelBlock = APP_CSS.slice(noSelStart, proseStart);
  const requiredInteractive = [
    'button',
    '.btn',
    '.chip',
    '.st-chip',
    '.seg',
    '.seg *',
    '.filter-seg',
    '.ops-seg',
    '.triage-tab',
    '.media-deep-opt',
    '.media-deep-opt *',
    'input[type="checkbox"]',
    '.vm-effort-seg',
    '.vm-cap-pill',
    '.vm-privacy-seg',
    '.plat-mode-seg',
    '.ext-chip',
    '.cal-pill',
    '.cal-cell',
    '.vm-fold-trigger',
    '.ops-runs-fold > summary',
    '.work-more-summary',
    '.ui-pager-btn',
    '.ui-pager-num',
  ];
  for (const sel of requiredInteractive) {
    assert.ok(noSelBlock.includes(sel), `交互禁选块必须覆盖 ${sel}`);
  }
  assert.match(noSelBlock, /-webkit-user-select:\s*none;/);
  assert.match(noSelBlock, /user-select:\s*none;/);
  assert.match(noSelBlock, /-webkit-touch-callout:\s*none;/);

  // 3. 正文、标题、摘要、错误提示、toast 与表格文字显式保留可选
  const proseBlock = APP_CSS.slice(proseStart, selBgStart);
  for (const sel of [
    '.poster-tx h3',
    '.px-hero-title',
    '.insp-row-title',
    '.insp-row-summary',
    '.media-ingest-hint',
    '#toast',
    '.tw td',
    '.tw a',
  ]) {
    assert.ok(proseBlock.includes(sel), `正文保留块必须覆盖 ${sel}`);
  }
  assert.match(proseBlock, /user-select:\s*text;/);
  assert.match(proseBlock, /input:not\(\[type="checkbox"\]\)/, 'input 文本可选规则不得误覆写 checkbox');

  // 4. 复选框焦点规则：点击不触发 input:focus 背景块，键盘聚焦统一 var(--focus-ring) 暖砖红
  assert.match(APP_CSS, /input:not\(\[type="checkbox"\]\):not\(\[type="radio"\]\):focus/);
  assert.match(APP_CSS, /input\[type="checkbox"\]:focus:not\(:focus-visible\)[\s\S]*?box-shadow:\s*none;/);
  assert.match(APP_CSS, /input\[type="checkbox"\]:focus-visible[\s\S]*?box-shadow:\s*var\(--focus-ring\);/);

  // 5. :root 外裸色值严格保持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
