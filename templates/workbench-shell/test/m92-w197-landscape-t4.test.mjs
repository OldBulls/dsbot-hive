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

test('W197: 手机横屏矮屏档与 T4 平板横屏触控档（严格隔离 PC/鼠标端 + 触控热区 ≥36px + 裸色守恒）', () => {
  const cleanCss = stripCssComments(APP_CSS);

  // 1. 共享精简积木样式覆盖手机横屏与 T4 平板横屏触控
  assert.match(
    cleanCss,
    /@media \(max-width:\s*679px\),\s*\(min-width:\s*680px\) and \(max-width:\s*767px\),\s*\(orientation:\s*landscape\) and \(max-height:\s*500px\) and \(max-width:\s*1023px\),\s*\(min-width:\s*1024px\) and \(max-width:\s*1279px\) and \(pointer:\s*coarse\)\s*\{/,
    '共享精简积木样式必须同时覆盖 T1 / T2 / 手机横屏 / T4 触控档'
  );

  // 2. T4 平板横屏触控档：必须带 pointer: coarse，Hero 左封面 148px + 2 行标题 + 40px 按钮 + 启用脉冲卡
  const t4Idx = APP_CSS.indexOf('W197-2: T4 平板横屏触控档');
  const landIdx = APP_CSS.indexOf('W197-1: 手机横屏矮屏档');
  const w189Idx = APP_CSS.indexOf('W189: 移动端首页质感优化');
  assert.ok(t4Idx > 0 && landIdx > t4Idx && w189Idx > landIdx, '样式段顺序应为 T3 → T4 → 手机横屏 → W189');

  const t4Css = APP_CSS.slice(t4Idx, landIdx);
  assert.match(t4Css, /@media \(min-width:\s*1024px\) and \(max-width:\s*1279px\) and \(pointer:\s*coarse\)\s*\{/);
  assert.match(t4Css, /grid-template-columns:\s*148px minmax\(0,\s*1fr\);/);
  assert.match(t4Css, /\.cv-placeholder\s*\{[^}]*width:\s*148px;[^}]*height:\s*196px;/);
  assert.match(t4Css, /\.px-hero-title\s*\{[^}]*font-size:\s*18px;[^}]*line-height:\s*1\.25;/);
  assert.match(t4Css, /\.px-hero-actions\s+\.btn\s*\{[^}]*height:\s*40px;[^}]*min-height:\s*40px;/);
  assert.match(t4Css, /\.m-pulse-card\s*\{[^}]*display:\s*block;/);
  assert.match(t4Css, /\.m-t2-split,\s*\.m-sched-sec\s*\{\s*display:\s*none;\s*\}/, 'T4 不得显示移动端双列分栏或移动排期条');
  assert.match(t4Css, /\.px-sec-metrics\s+\.px-kpi-grid\s*\{\s*display:\s*none;\s*\}/);

  // 3. 手机横屏矮屏档：严格限定 max-width: 1023px，隐藏底栏保留顶导航，顶栏 ≤44px，脉冲 ≤88px，焦点 ≤200px，按钮 ≥36px
  const landCss = APP_CSS.slice(landIdx, w189Idx);
  assert.match(landCss, /@media \(orientation:\s*landscape\) and \(max-height:\s*500px\) and \(max-width:\s*1023px\)\s*\{/);
  assert.match(landCss, /#mobile-tabbar,[\s\S]*?display:\s*none;/);
  assert.match(landCss, /#main-nav-wrap\s*\{[^}]*display:\s*flex;/);
  assert.match(landCss, /\.top\s*\{[^}]*height:\s*42px;[^}]*min-height:\s*42px;/);
  assert.match(landCss, /\.m-greet-date\s*\{\s*display:\s*none;\s*\}/);
  assert.match(landCss, /\.m-pulse-banner\s*\{[^}]*min-height:\s*32px;[^}]*height:\s*32px;/);
  assert.match(landCss, /\.m-pulse-lab,\s*\.m-pulse-sub\s*\{\s*display:\s*none;\s*\}/);
  assert.match(landCss, /\.m-focus-thumb\s*\{[^}]*width:\s*48px;[^}]*height:\s*62px;/);
  assert.match(landCss, /\.m-focus-meta\s*\{\s*display:\s*none;\s*\}/);
  assert.match(landCss, /\.m-btn-primary-cta\s*\{[^}]*height:\s*36px;[^}]*min-height:\s*36px;/);
  assert.match(landCss, /\.m-ftab\s*\{[^}]*height:\s*36px;[^}]*min-height:\s*36px;/);
  assert.match(landCss, /\.nav a\s*\{[^}]*min-height:\s*36px;/);

  // 4. 硬门禁：零内联样式 + :root 外裸色严格维持 17 行
  assert.equal(/\bstyle\s*:|\.style\./.test(APP_JS), false, 'app.js 不得引入任何内联 style');
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
