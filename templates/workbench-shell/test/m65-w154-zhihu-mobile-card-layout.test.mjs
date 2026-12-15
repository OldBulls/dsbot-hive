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

test('W154 / W162 知乎题池移动端卡片布局：标题 / 变现线（无前缀）/ 浏览+状态三行顺序与两行截断', () => {
  const block = APP_CSS.slice(
    APP_CSS.indexOf('/* QA question pool card (W154'),
    APP_CSS.indexOf('.media-ingest-controls {', APP_CSS.indexOf('/* QA question pool card (W154'))
  );
  assert.ok(block.length > 0, '应能定位问答移动端卡片样式块');

  // 1. 纠正后的三行网格区域：title / line / views+status
  assert.match(
    block,
    /grid-template-areas:\s*'title title'\s*'line line'\s*'views status';/,
    '移动端题池卡片必须采用 title / line / views+status 三行网格'
  );
  assert.match(block, /align-items:\s*center;/, 'views 与 status 同行必须垂直居中');

  // 2. 标题 2 行截断带省略号，右上角蓝海分位置不变
  assert.match(
    block,
    /\.qa-compact-tw td\[data-col='question'\] > a,\s*\.qa-compact-tw td\[data-col='question'\] > span\s*\{[^}]*-webkit-line-clamp:\s*2;[^}]*text-overflow:\s*ellipsis;/
  );
  assert.match(
    block,
    /\.qa-compact-tw td\[data-label='蓝海分'\]\s*\{[^}]*position:\s*absolute;[^}]*top:\s*10px;[^}]*right:\s*12px;/
  );

  // 3. 保留浏览/答前缀；变现线清空 ::before（不显示「变现线」或「·」），完整换行不截断
  assert.match(block, /\.qa-compact-tw td\[data-label='浏览 \/ 回答'\]::before\s*\{[^}]*content:\s*'浏览\/答';/);
  assert.match(
    block,
    /\.qa-compact-tw td\[data-label='变现线'\]::before\s*\{[^}]*content:\s*none;/,
    '变现线 ::before 必须置为 content: none，不得显示「变现线」前缀'
  );
  assert.equal(/td\[data-label='变现线'\]::before\s*\{[^}]*content:\s*'变现线'/.test(block), false, '不得残留「变现线」三字前缀');
  assert.equal(/td\[data-label='变现线'\]::before\s*\{[^}]*content:\s*'·'/.test(block), false, '不得残留孤立圆点前缀');
  assert.match(block, /\.qa-compact-tw td\[data-label='变现线'\]\s*\{[^}]*display:\s*block;[^}]*overflow-wrap:\s*anywhere;/);

  // 4. 状态下拉高度仍为 36px，右对齐
  assert.match(block, /\.qa-compact-tw td\[data-label='状态'\]\s*\{[^}]*grid-area:\s*status;[^}]*justify-self:\s*end;/);
  assert.match(block, /\.qa-compact-tw td\[data-label='状态'\] \.sel-compact\s*\{[^}]*height:\s*36px;[^}]*min-height:\s*36px;/);

  // 5. :root 外裸色值严格维持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
