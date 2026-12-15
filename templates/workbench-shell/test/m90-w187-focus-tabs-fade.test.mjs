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

test('W187: 移动端横滑胶囊轨右缘渐隐遮罩、滑到底末枚完整可读、全站 ext-strip 同步修复与零新增裸色', () => {
  const maskExpr =
    'linear-gradient(to right, var(--m-mask-solid) 0, var(--m-mask-solid) calc(100% - 26px), transparent 100%)';

  // 1. 移动端焦点卡横滑轨 .m-focus-tabs：26px 右缘渐隐 + 28px 右侧留白 + padding-box 锚定 + 滚动态类
  const focusRule = APP_CSS.match(/\.m-focus-tabs\s*\{([^}]*)\}/);
  assert.ok(focusRule, '应存在 .m-focus-tabs 规则');
  assert.match(focusRule[1], /padding-right:\s*28px;/, '右侧留白需 >= 26px 渐隐带，确保滑到底末枚不被遮罩淡出');
  assert.ok(focusRule[1].includes(`mask-image: ${maskExpr};`), '.m-focus-tabs 必须使用 26px 右缘渐隐遮罩');
  assert.ok(focusRule[1].includes(`-webkit-mask-image: ${maskExpr};`), '.m-focus-tabs 必须包含 -webkit-mask-image');
  assert.match(focusRule[1], /mask-origin:\s*padding-box;/);
  assert.match(focusRule[1], /mask-clip:\s*padding-box;/);
  assert.match(APP_CSS, /\.m-focus-tabs\.is-scroll-mid\s*\{[^}]*mask-image:\s*linear-gradient\(/);
  assert.match(APP_CSS, /\.m-focus-tabs\.is-scroll-end\s*\{[^}]*var\(--m-mask-solid\)\s*100%\)/);
  assert.match(APP_CSS, /\.m-focus-tabs\.is-no-overflow\s*\{[^}]*mask-image:\s*none;/);

  // 2. 同类硬切点一并修复：移动端 #/ops 采集段 .ext-strip（仅 ≤679px）与 T3 .px-hero-topbar .ctabs.on-dark（仅 768–1023px）
  const extRule = APP_CSS.match(/\.ops-seg-panel\s+\.ext-strip\s*\{([^}]*)\}/);
  assert.ok(extRule, '应存在移动端 .ops-seg-panel .ext-strip 规则');
  assert.match(extRule[1], /padding-right:\s*28px;/);
  assert.ok(extRule[1].includes(`mask-image: ${maskExpr};`), '移动端 .ext-strip 必须带右缘渐隐遮罩');
  assert.match(APP_CSS, /\.ops-seg-panel\s+\.ext-strip\.is-scroll-end\s*\{/);

  const t3Start = APP_CSS.indexOf('/* ============ T3 平板竖屏档');
  const t4Start = APP_CSS.indexOf('T4 预留位');
  const t3Css = APP_CSS.slice(t3Start, t4Start);
  assert.match(t3Css, /\.px-hero-topbar\s+\.ctabs\.on-dark\s*\{[^}]*padding-right:\s*28px;/);
  assert.ok(t3Css.includes(`mask-image: ${maskExpr};`), 'T3 平板竖屏 .ctabs.on-dark 必须带 26px 右缘渐隐');
  assert.match(t3Css, /\.px-hero-topbar\s+\.ctabs\.on-dark\.is-scroll-end\s*\{/);

  // 3. JS 滚动态联动绑定到 3 条横滑轨
  assert.ok(APP_JS.includes('function bindHorizontalScrollFade('), 'app.js 必须定义 bindHorizontalScrollFade');
  assert.ok(APP_JS.includes('bindHorizontalScrollFade(mobileFocusTabsEl, { scrollActiveIntoView: true })'));
  assert.ok(APP_JS.includes('bindHorizontalScrollFade(ctabs, { scrollActiveIntoView: true })'));
  assert.ok(APP_JS.includes('bindHorizontalScrollFade(extStripEl)'));

  // 4. :root 外裸色值严格维持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
