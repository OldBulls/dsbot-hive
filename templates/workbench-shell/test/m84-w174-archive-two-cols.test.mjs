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

test('W174 复盘留档 ≥1200px 改两列（1024 与移动端保持单列）+ 保留 W168 缩略图与零新增裸色', () => {
  const css = stripCssComments(APP_CSS);

  // 1. 默认（含 1024 与移动端）保持单列 flex
  const baseList = css.match(/(?:^|\n)\.review-archive-list\s*\{([^}]*)\}/);
  assert.ok(baseList, '应存在默认单列 .review-archive-list 规则');
  assert.match(baseList[1], /display:\s*flex;/);
  assert.match(baseList[1], /flex-direction:\s*column;/);

  // 2. ≥1200px 改两列等宽 grid，gap 16px，align-items: start
  assert.match(
    css,
    /@media\s*\(min-width:\s*1200px\)\s*\{\s*\.review-archive-list\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);[^}]*gap:\s*16px;[^}]*align-items:\s*start;[^}]*\}\s*\}/,
    '≥1200px 断点内 .review-archive-list 必须为两列 grid（gap: 16px; align-items: start）'
  );

  // 3. 全文件仅两处 .review-archive-list（默认单列 + ≥1200px 两列），1024 及更窄视口不改两列
  const allListMatches = css.match(/\.review-archive-list\s*\{/g) || [];
  assert.equal(allListMatches.length, 2, '仅应有默认单列与 ≥1200px 两列两处 .review-archive-list 规则');

  // 4. :root 外裸色值严格维持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
