import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readAllFrontendJs, readAllFrontendCss, readFrontendFile, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();

test('W205: Hero placeholder aligns with real cover aspect ratio across desktop/1024/mobile without polluting non-Hero placeholders', () => {
  const phFn = APP_JS.slice(
    APP_JS.indexOf('function makeHeroCoverPlaceholder('),
    APP_JS.indexOf('function makeHeroStage(')
  );
  assert.ok(phFn.includes('heroCoverArClassOfWork(work)'), '占位卡必须复用 heroCoverArClassOfWork(work)');
  assert.ok(phFn.includes('heroCoverTierClassOfWork(work)'), '占位卡必须复用 heroCoverTierClassOfWork(work)');
  assert.ok(phFn.includes("class: 'cv-ph-watermark'"), '占位卡内部水印结构不动');
  assert.ok(phFn.includes("class: 'cv-ph-orb'"), '占位卡内部 orb 结构不动');

  const overviewCss = readFrontendFile('styles/overview.css');
  const mobileCss = readFrontendFile('mobile.css');
  const w205Idx = overviewCss.indexOf('/* ============ W205:');
  assert.ok(w205Idx > 0, '必须存在 W205 专属样式段');
  const w205Css = overviewCss.slice(w205Idx);

  // 所有 W205 占位卡规则必须限定在 .px-hero-stage / .px-hero.has-stage 内，不污染全局 .cv-placeholder
  const barePlaceholderSelectors = w205Css
    .split('\n')
    .filter((l) => /^\s*\.cv-placeholder\b/.test(l));
  assert.equal(barePlaceholderSelectors.length, 0, 'W205 规则不得使用裸 .cv-placeholder 选择器污染非 Hero 位置');

  // 12 档比例类与四档核心尺寸规则完整
  for (const ar of ['ar-9x16', 'ar-2x3', 'ar-3x4', 'ar-4x5', 'ar-6x7', 'ar-1x1', 'ar-16x9', 'ar-235x1']) {
    assert.ok(w205Css.includes(`.px-hero-stage .cv-placeholder.${ar}`), `缺少 .px-hero-stage .cv-placeholder.${ar}`);
  }
  assert.match(w205Css, /\.px-hero-stage \.cv-placeholder\.is-portrait-cover\.ar-9x16,[\s\S]*?height:\s*372px;/);
  assert.match(w205Css, /\.px-hero-stage \.cv-placeholder\.is-portrait-cover\.ar-3x4,[\s\S]*?width:\s*246px;/);
  assert.match(w205Css, /\.px-hero-stage \.cv-placeholder\.is-square-cover\s*\{[^}]*width:\s*268px;/);
  assert.match(w205Css, /\.px-hero-stage \.cv-placeholder\.is-landscape-cover\s*\{[^}]*max-width:\s*360px;/);
  assert.ok(mobileCss.includes('@media (min-width: 768px) and (max-width: 1199px)'), '必须覆盖 1024px 中屏断点');
  assert.ok(mobileCss.includes('@media (max-width: 679px)'), '必须覆盖 ≤679px 移动断点');

  // 零内联 style 与 :root 外裸色值严格维持 17 行
  assert.equal(/\bstyle\s*:|\.style\./.test(APP_JS), false);
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
