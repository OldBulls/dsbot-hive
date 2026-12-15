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

test('知识库引擎卡补底部操作：与另两卡同高对齐，移动端回到标题行右侧', () => {
  const engineBlock = APP_JS.slice(
    APP_JS.indexOf('const buildEngineNodes = () =>'),
    APP_JS.indexOf('// Row 6 (Low Frequency')
  );
  assert.ok(engineBlock.length > 0, '应存在 buildEngineNodes 定义');

  // 1. 知识库引擎卡也要挂 has-foot（这样 PC 才能按钮沉底、移动端才走两列网格）
  assert.ok(
    engineBlock.includes("const kbCard = el('article', { class: isAdmin ? 'panel has-foot' : 'panel', id: 'card-kb' });"),
    '知识库引擎卡必须挂 has-foot，否则按钮无法沉底、移动端也不会回到标题行'
  );

  // 2. 底部操作存在且文案是「重新检测」
  const kbFoot = engineBlock.slice(
    engineBlock.indexOf("kbCard.appendChild(\n        el('div', { class: 'ops-card-foot' }"),
    engineBlock.indexOf('sysGrid3.appendChild(kbCard)')
  );
  assert.ok(kbFoot.length > 0, '知识库引擎卡必须有 .ops-card-foot 区块');
  assert.ok(kbFoot.includes("text: '重新检测'"), '底部按钮文案应为「重新检测」');
  assert.ok(
    kbFoot.includes('/api/system/health?force=1'),
    '按钮必须强制复检引擎健康状态（带 force=1）'
  );
  assert.ok(
    kbFoot.includes("refreshFaults({ force: true })"),
    '复检后必须刷新待关注事项，避免状态灯与实际不同步'
  );

  // 3. 三张卡的 .ops-card-foot 都挂在 sysGrid3 三卡容器内（同一栅格，才能等高对齐）
  const footCount = (engineBlock.match(/class:\s*'ops-card-foot'/g) || []).length;
  assert.equal(footCount, 3, '三张引擎卡必须各有一处 .ops-card-foot');

  // 4. CSS：PC 沉底规则对所有 has-foot 生效；移动端 has-foot 走两列网格（按钮回标题行右侧）
  const css = stripCssComments(APP_CSS);
  assert.match(
    css,
    /\.ops-card-foot\s*\{[^}]*margin-top:\s*auto/,
    'PC 端 .ops-card-foot 必须 margin-top: auto 才能沉底'
  );
  assert.match(
    css,
    /\.ops-engine-grid\s*>\s*\.panel\.has-foot\s*\{[^}]*grid-template-areas:\s*'head action'\s*'body body'/,
    '移动端 has-foot 卡必须是「标题行 + 操作」两列网格，按钮回到标题行右侧'
  );

  // 5. 裸色值门禁：tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17，当前 ${bareCount}`);
});
