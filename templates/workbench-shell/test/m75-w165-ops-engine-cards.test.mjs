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

test('W165 运维引擎段：入库失败 0 条紧凑状态条 + PC 三卡操作按钮沉底 + 移动端保持头部右侧', () => {
  const engineBlock = APP_JS.slice(
    APP_JS.indexOf('const buildEngineNodes = () =>'),
    APP_JS.indexOf('// Row 6 (Low Frequency')
  );
  assert.ok(engineBlock.length > 0, '应存在 buildEngineNodes 定义');

  // 1. 三卡容器挂 .ops-engine-grid，三张卡都将操作按钮放入 .ops-card-foot
  //    （W165 时只有离线补发与台账同步两卡；后续知识库引擎卡也补了「重新检测」，故为 3 处）
  assert.ok(engineBlock.includes("class: 'ops-grid-3 ops-engine-grid'"), '引擎三卡容器必须挂 .ops-engine-grid');
  assert.ok(engineBlock.includes("id: 'card-outbox'") && engineBlock.includes("class: isAdmin ? 'panel has-foot' : 'panel'"));
  assert.equal((engineBlock.match(/class:\s*'ops-card-foot'/g) || []).length, 3, '知识库引擎、离线补发、台账同步三张卡各有一处 .ops-card-foot');

  // 2. 入库失败任务卡仅在 jItems && jItems.length === 0 时挂 ops-jobs-card is-empty，不动 jItems === null 分支
  assert.ok(
    engineBlock.includes("class: jItems && jItems.length === 0 ? 'panel ops-compact-empty ops-jobs-card is-empty' : 'panel ops-jobs-card'"),
    '入库失败任务卡必须在 0 条时挂 ops-jobs-card is-empty，有失败或读取失败时不挂 is-empty'
  );
  assert.ok(engineBlock.includes("if (jItems === null)"), '必须保留 jItems === null 读取失败分支');
  assert.ok(engineBlock.includes("class: 'ops-jobs-heading'") && engineBlock.includes("class: 'muted ops-jobs-sub'"));

  // 3. CSS 契约：紧凑态 24x24 图标 + 单行标题副标题；PC 沉底（margin-top: auto + padding-top >= 12px）；移动端 grid 保持头部右侧
  const w165Idx = APP_CSS.indexOf('/* ============ W165:');
  assert.ok(w165Idx > 0, '应存在 W165 专属样式段');
  const w165Block = stripCssComments(APP_CSS.slice(w165Idx));

  assert.match(w165Block, /\.ops-jobs-card\.is-empty\s*\{\s*padding:\s*11px 18px;\s*\}/);
  assert.match(w165Block, /\.ops-jobs-card\.is-empty\s+\.ico-tile\.sm\s*\{[^}]*width:\s*24px;[^}]*height:\s*24px;/);
  assert.match(w165Block, /\.ops-jobs-card\.is-empty\s+\.ops-jobs-heading\s*\{[^}]*display:\s*flex;/);
  assert.match(w165Block, /\.ops-jobs-card\.is-empty\s+\.ops-jobs-sub\s*\{[^}]*font-size:\s*12px;[^}]*color:\s*var\(--t3\);/);

  assert.match(
    w165Block,
    /@media\s*\(min-width:\s*680px\)\s*\{[\s\S]*?\.ops-engine-grid\s+\.ph\s*\{[^}]*align-items:\s*center;[^}]*min-height:\s*32px;[\s\S]*?\.ops-engine-grid\s+\.ops-card-foot\s*\{[^}]*margin-top:\s*auto;[^}]*padding-top:\s*14px;/,
    'PC 端必须等高对齐三卡头部并将按钮区沉底留足 ≥12px 间距'
  );
  assert.match(
    w165Block,
    /@media\s*\(max-width:\s*679px\)\s*\{[\s\S]*?\.ops-engine-grid\s*>\s*\.panel\.has-foot\s*\{[^}]*display:\s*grid;[^}]*'head action'[\s\S]*?\.ops-engine-grid\s*>\s*\.panel\.has-foot\s*>\s*\.ops-card-foot\s*\{[^}]*grid-area:\s*action;[^}]*justify-self:\s*end;/,
    '移动端（≤679px）必须将操作按钮留在卡片头右侧'
  );

  // 4. :root 外裸色值严格维持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
