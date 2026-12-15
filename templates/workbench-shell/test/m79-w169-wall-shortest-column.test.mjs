import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { readAllFrontendJs, readAllFrontendCss, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();

function stripCssComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('W169 作品墙改三列最短列分配：均衡列高、保持每列原顺序、移动端两列、零外框与裸色门禁', () => {
  const css = stripCssComments(APP_CSS);

  // 1. CSS：.wall 为 3 列 grid（移动端 2 列，无 column-count），.wall-col 为 flex column 且无边框无阴影
  const wallMatch = css.match(/\.wall\s*\{([^}]*)\}/);
  assert.ok(wallMatch, '应存在 .wall 基础规则');
  assert.match(wallMatch[1], /display:\s*grid;/);
  assert.match(wallMatch[1], /grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/);
  assert.match(wallMatch[1], /gap:\s*18px;/);
  assert.match(wallMatch[1], /align-items:\s*start;/);
  assert.equal(/column-count/.test(wallMatch[1]), false, '.wall 不得再使用 column-count');

  const colMatch = css.match(/\.wall-col\s*\{([^}]*)\}/);
  assert.ok(colMatch, '应存在 .wall-col 列容器规则');
  assert.match(colMatch[1], /display:\s*flex;/);
  assert.match(colMatch[1], /flex-direction:\s*column;/);
  assert.match(colMatch[1], /gap:\s*18px;/);
  assert.equal(/border|box-shadow|background/.test(colMatch[1]), false, '.wall-col 只做布局包裹，不得画边框或阴影');

  assert.match(
    css,
    /@media\s*\(max-width:\s*679px\)[\s\S]*?\.wall\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/,
    '移动端必须保持 2 列'
  );

  // 2. JS 行为单测：运行 assignWallColumns 验证 1440 / 1024 / 390 列高差 ≤ 60px、4 张无封面卡不堆同列、待发 4 分布三列、每列顺序严格递增
  const fnStart = APP_JS.indexOf('function assignWallColumns(');
  const fnEnd = APP_JS.indexOf('function layoutWallColumns(');
  assert.ok(fnStart > 0 && fnEnd > fnStart, '应定义 assignWallColumns');
  const ctx = {};
  vm.runInNewContext(APP_JS.slice(fnStart, fnEnd), ctx);

  const checkSpread = (heights, cols, gap, maxAllowed) => {
    const colOf = ctx.assignWallColumns(heights, cols, gap);
    assert.equal(colOf.length, heights.length);
    const colH = new Array(cols).fill(0);
    const colItems = Array.from({ length: cols }, () => []);
    colOf.forEach((c, idx) => {
      colH[c] += (colItems[c].length > 0 ? gap : 0) + heights[idx];
      colItems[c].push(idx);
    });
    for (const arr of colItems) {
      for (let i = 1; i < arr.length; i += 1) {
        assert.ok(arr[i] > arr[i - 1], '同一列内作品顺序必须严格保持原序');
      }
    }
    const spread = Math.max(...colH) - Math.min(...colH);
    assert.ok(spread <= maxAllowed, `列高差应 ≤ ${maxAllowed}px，实际 ${spread}px (${colH.join('/')})`);
    return { colOf, colH, colItems, spread };
  };

  // 1440 实盘 20 卡高度样本
  const r1440 = checkSpread(
    [201, 221, 201, 221, 365, 365, 308, 593, 345, 345, 633, 365, 365, 653, 593, 365, 365, 345, 308, 308],
    3,
    18,
    60
  );
  assert.equal(new Set(r1440.colOf.slice(0, 4)).size, 3, '前 4 张无封面卡必须分散到全部 3 列，不得堆在左列');

  // 1024 实盘 20 卡高度样本
  checkSpread(
    [221, 221, 201, 221, 304, 304, 262, 466, 304, 304, 537, 304, 304, 653, 466, 304, 304, 304, 262, 262],
    3,
    18,
    60
  );

  // 390 实盘 20 卡高度样本（2 列）
  checkSpread(
    [205, 205, 188, 205, 205, 205, 181, 293, 205, 205, 353, 205, 205, 417, 293, 205, 205, 205, 181, 181],
    2,
    10,
    60
  );

  // 待发 4（1440 下 3 列）：分布到全部 3 列（2+1+1），不再出现右侧整列空洞
  const pendingCols = ctx.assignWallColumns([201, 221, 201, 221], 3, 18);
  assert.equal(new Set(pendingCols).size, 3, '待发 4 在 3 列下必须覆盖全部 3 列，不能留空整列');

  // 3. 断点自适应列数存在
  assert.ok(APP_JS.includes('function resolveWallColumnCount('), 'JS 必须按断点取列数');
  assert.ok(APP_JS.includes("matchMedia('(min-width: 1024px)')"), '断点应区分 ≥1024px 3 列与更窄 2 列');

  // 4. :root 外裸色值严格维持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
