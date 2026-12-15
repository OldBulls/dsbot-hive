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

test('W167 极端竖版封面高度上限（仅 PC）', () => {
  const css = stripCssComments(APP_CSS);

  // 1. 只在 PC 断点内设上限，移动端不设
  const pcBlock = css.match(/@media\s*\(min-width:\s*768px\)\s*\{[\s\S]*?\.poster-media\s*\{[^}]*max-height:\s*520px/);
  assert.ok(pcBlock, 'PC 断点内必须给 .poster-media 设 max-height: 520px');

  // 2. 超出部分按 cover 居中裁切，而不是拉伸或留白
  //    注意：选择器可以是「.poster-media > .poster-img, .poster-media.portrait > .poster-img {」这种多选择器形式
  assert.match(
    css,
    /\.poster-media\s*>\s*\.poster-img[\s\S]{0,160}?\{[^}]*object-fit:\s*cover[^}]*object-position:\s*center/,
    '超出上限的封面必须 object-fit: cover + 居中裁切'
  );

  // 2b. portrait 竖版封面必须同样被 cover 覆盖
  //     （既有 .poster-media.portrait .poster-img { object-fit: contain } 特异性 0,3,0，
  //      不显式覆盖会让 ar-9x16 / ar-3x4 的封面仍是 contain 缩小、左右露出渐变底）
  assert.match(
    css,
    /\.poster-media\.portrait\s*>\s*\.poster-img[\s\S]{0,160}?\{[^}]*object-fit:\s*cover/,
    'portrait 竖版封面必须显式覆盖为 object-fit: cover，否则会左右留白'
  );

  // 3. 不能改掉基础 .poster-img 的 contain（横图/方图依赖它保持完整）
  assert.match(
    css,
    /\.poster-img\s*\{\s*width:\s*100%;\s*height:\s*100%;\s*object-fit:\s*contain;/,
    '基础 .poster-img 必须仍是 object-fit: contain，不能被全局改成 cover'
  );

  // 4. 移动端不得出现封面高度上限（390 下最长仅 313px，设了反而会裁正常竖图）
  const mobileBlocks = css.match(/@media\s*\(max-width:\s*679px\)\s*\{[\s\S]*?\n\}/g) || [];
  for (const block of mobileBlocks) {
    assert.ok(
      !/\.poster-media\s*\{[^}]*max-height/.test(block),
      '移动端断点内不得给 .poster-media 设 max-height'
    );
  }

  // 5. 裸色值门禁：tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17，当前 ${bareCount}`);
});
