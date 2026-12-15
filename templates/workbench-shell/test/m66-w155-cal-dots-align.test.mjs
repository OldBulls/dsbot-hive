import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readAllFrontendJs, readAllFrontendCss, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();

function stripCssComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('W155 发稿排期日历平台色点对齐：PC 最多 3 点 + +N、手机 2 点 + +N、全行左对齐且固定点行基线高度', () => {
  // 1. JS 点数上限由 4 降为 3，并为手机端输出 2 点余数 cal-dot-more-mob 与第 3 点 dot-sw-pc-only
  assert.match(APP_JS, /const visiblePlats = allUniqPlats\.slice\(0,\s*3\);/, 'PC 点数上限必须为 3');
  assert.match(APP_JS, /const mobileExtraCount = Math\.max\(0,\s*allUniqPlats\.length - 2\);/, '手机端按 2 点算余数');
  assert.ok(APP_JS.includes('dot-sw-pc-only'), '第 3 个色点应标记 dot-sw-pc-only 供移动端隐藏');
  assert.ok(APP_JS.includes("class: 'cal-dot-more'"), 'PC 端保留 cal-dot-more');
  assert.ok(APP_JS.includes("class: 'cal-dot-more-mob'"), '手机端提供 cal-dot-more-mob');

  // 2. CSS 左对齐同轴 + 固定点行高度消除带/不带 +N 的基线错位
  const cellRule = APP_CSS.match(/\.cal-cell\s*\{([^}]*)\}/);
  assert.ok(cellRule);
  assert.match(cellRule[1], /align-items:\s*flex-start;/, '日历格内容需统一左对齐同轴');
  assert.match(cellRule[1], /min-height:\s*64px;/, '保持 64px 格高与空档日等高');

  const dotsRule = APP_CSS.match(/\.cal-cell-dots\s*\{([^}]*)\}/);
  assert.ok(dotsRule);
  assert.match(dotsRule[1], /justify-content:\s*flex-start;/, '点行需左对齐');
  assert.match(dotsRule[1], /height:\s*10px;/, '点行需固定高度保证带/不带 +N 同一水平基线');

  // 3. 移动端（≤767px）隐藏第 3 点与 PC +N、显示 2 点 + 手机 +N，固定 9px 点行高
  const mobIdx = APP_CSS.indexOf('.cal-cell-dots .dot-sw.dot-sw-pc-only');
  assert.ok(mobIdx > 0, '移动端应隐藏 dot-sw-pc-only 与 cal-dot-more');
  const mobSlice = APP_CSS.slice(mobIdx, mobIdx + 260);
  assert.match(mobSlice, /display:\s*none;/);
  assert.match(mobSlice, /\.cal-dot-more-mob\s*\{[^}]*display:\s*inline;/);

  // 4. 保留 W133 暖色系与 :root 外裸色值 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
