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

test('W163 Hero PC 占位卡补挂状态标签、文案区状态胶囊去重、斜向扫光与移动端零回归', () => {
  // 1. 占位卡与有封面卡均挂同结构 tagz + cv-sheen
  const phFn = APP_JS.slice(
    APP_JS.indexOf('function makeHeroCoverPlaceholder('),
    APP_JS.indexOf('function makeHeroStage(')
  );
  const stageFn = APP_JS.slice(
    APP_JS.indexOf('function makeHeroStage('),
    APP_JS.indexOf('const heroClasses =')
  );
  const tagzExpr = "class: `tagz a tagz-${curIsRed ? 'restricted' : work.status || 'published'}`";
  assert.ok(phFn.includes(tagzExpr), '占位卡必须按 makeHeroStage 同样规则渲染 .tagz.a 状态标签');
  assert.ok(phFn.includes('statusLabelOfWork(work)'), '占位卡状态标签必须调用 statusLabelOfWork(work)');
  assert.ok(phFn.includes("class: 'cv-sheen'"), '占位卡必须包含扫光裁切层 .cv-sheen');
  assert.ok(stageFn.includes(tagzExpr), '有封面卡应保持原 .tagz.a 规则不变');
  assert.ok(stageFn.includes("class: 'cv-sheen'"), '有封面卡必须包含扫光裁切层 .cv-sheen');

  // 2. 文案区 .px-hero-tags 仅把 statusChip(cur) 包进 .px-hero-status-slot，保留合规与变现线
  const tagsBlock = APP_JS.slice(
    APP_JS.indexOf("class: 'px-hero-tags'"),
    APP_JS.indexOf("class: 'px-hero-views'")
  );
  assert.ok(
    tagsBlock.includes("el('span', { class: 'px-hero-status-slot' }, [statusChip(cur)])"),
    '.px-hero-tags 必须仅给 statusChip(cur) 包裹 .px-hero-status-slot'
  );
  assert.ok(tagsBlock.includes('levelChip(cur)'), '.px-hero-tags 必须保留合规门禁 levelChip(cur)');
  assert.ok(tagsBlock.includes('LINE_LABELS'), '.px-hero-tags 必须保留变现线胶囊');

  // 3. CSS 契约：PC 端隐藏文案区状态胶囊、移动端隐藏封面 tagz 与扫光、扫光层裁切且 pointer-events: none、无 backdrop-filter
  const w163Idx = APP_CSS.indexOf('/* ============ W163:');
  assert.ok(w163Idx > 0, '应存在 W163 专属样式段');
  const w163Block = stripCssComments(APP_CSS.slice(w163Idx));

  assert.match(w163Block, /\.px-hero-status-slot\s*\{\s*display:\s*contents;\s*\}/);
  assert.match(
    w163Block,
    /@media\s*\(min-width:\s*768px\)\s*\{[\s\S]*?\.px-hero-status-slot\s*\{\s*display:\s*none;\s*\}/,
    'PC 端（≥768px）必须隐藏 .px-hero-status-slot'
  );
  assert.match(
    w163Block,
    /@media\s*\(max-width:\s*679px\)\s*\{[\s\S]*?\.px-hero-stage\s+\.cv-placeholder\s+\.tagz,[\s\S]*?\.px-hero-stage\s+\.cv-sheen\s*\{\s*display:\s*none;\s*\}/,
    '移动端（≤679px）必须隐藏占位卡 .tagz 与 .cv-sheen'
  );

  const sheenRule = w163Block.match(/\.px-hero-stage\s+\.cv-sheen\s*\{([^}]*)\}/);
  assert.ok(sheenRule, '应定义 .px-hero-stage .cv-sheen');
  assert.match(sheenRule[1], /border-radius:\s*inherit;/, '扫光容器必须继承卡片圆角');
  assert.match(sheenRule[1], /overflow:\s*hidden;/, '扫光容器必须 overflow: hidden 裁切溢出');
  assert.match(sheenRule[1], /pointer-events:\s*none;/, '扫光容器必须 pointer-events: none 不挡点击');
  assert.equal(/backdrop-filter/i.test(sheenRule[1]), false, '扫光层不得带 backdrop-filter 避免拍平 3D');

  const sheenAfterRule = w163Block.match(/\.px-hero-stage\s+\.cv-sheen::after\s*\{([^}]*)\}/);
  assert.ok(sheenAfterRule, '应定义 .px-hero-stage .cv-sheen::after');
  assert.match(sheenAfterRule[1], /pointer-events:\s*none;/);
  assert.match(sheenAfterRule[1], /linear-gradient\(\s*120deg,/);
  assert.match(sheenAfterRule[1], /var\(--cv-sheen-peak\)/);
  assert.equal(/backdrop-filter/i.test(sheenAfterRule[1]), false);

  assert.match(w163Block, /@keyframes\s+heroCoverSheen\s*\{[\s\S]*?55%[\s\S]*?75%/, '扫光动画必须带停顿节拍');
  assert.match(
    w163Block,
    /@media\s*\(min-width:\s*768px\)\s*\{[\s\S]*?\.px-hero-stage\s+\.cv-sheen::after\s*\{\s*animation:\s*heroCoverSheen\s+5s\s+infinite;\s*\}/,
    '仅 PC 端启用 heroCoverSheen 动画'
  );
  assert.match(
    w163Block,
    /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?\.px-hero-stage\s+\.cv-sheen::after\s*\{[^}]*animation:\s*none;/,
    'prefers-reduced-motion 下扫光必须停止'
  );

  // 4. :root 令牌存在且 :root 外裸色值严格维持 17 行
  assert.match(APP_CSS, /--cv-sheen-soft:/);
  assert.match(APP_CSS, /--cv-sheen-peak:/);
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
