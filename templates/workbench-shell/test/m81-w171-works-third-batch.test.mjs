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

test('W171 内容与把关页第三批 3 处收口：无封面卡暖调标签 / PC 页头三控件 36px / 封面底边 1px 分界 + 零新增裸色', () => {
  const css = stripCssComments(APP_CSS);

  // 1. 无封面卡右上角业务线标签改为中性暖调 .chip-tint-line（复盘留档已过审锁窗仍保留 chip-info）
  const fbHeadBlock = APP_JS.slice(
    APP_JS.indexOf("class: 'poster-fallback-head'"),
    APP_JS.indexOf("class: 'poster-fallback-summary'")
  );
  assert.ok(
    fbHeadBlock.includes("class: 'chip chip-tint-line'"),
    '无封面卡业务线标签必须改用 chip chip-tint-line'
  );
  assert.equal(
    fbHeadBlock.includes('chip-info'),
    false,
    '无封面卡业务线标签不得再使用冷蓝 chip-info'
  );
  assert.ok(
    APP_JS.includes("el('span', { class: 'chip chip-info', text: winLabel })"),
    '复盘留档已过审锁窗标签必须保留 chip-info'
  );

  const tintMatch = css.match(/\.poster-fallback-head\s+\.chip-tint-line\s*\{([^}]*)\}/);
  assert.ok(tintMatch, '应存在 .poster-fallback-head .chip-tint-line 规则');
  assert.match(tintMatch[1], /background:\s*var\(--card\);/);
  assert.match(tintMatch[1], /color:\s*var\(--t2\);/);
  assert.match(tintMatch[1], /border:\s*1px solid var\(--line\);/);
  assert.match(tintMatch[1], /box-shadow:\s*none;/);

  // 2. 桌面端（≥768px）页头右侧三控件统一 36px，不侵入 ≤679px 移动端断点
  assert.match(
    css,
    /@media\s*\(min-width:\s*768px\)\s*\{[\s\S]*?\.works-head-controls\s+\.seg\s+button\s*\{\s*min-height:\s*30px;\s*\}[\s\S]*?\.works-head-controls\s+\.btn-coral\s*\{\s*height:\s*36px;\s*min-height:\s*36px;\s*\}[\s\S]*?\.help-btn\.works-help-btn\s*\{\s*width:\s*36px;\s*height:\s*36px;\s*min-width:\s*36px;\s*min-height:\s*36px;\s*\}/,
    '桌面端页头三控件必须统一至 36px 并限定在 min-width: 768px 内'
  );

  // 3. .poster-media 公共规则补 1px solid var(--line) 底边，且 .is-text-card 保留 W159 契约（同值覆盖为单条 1px）
  const baseMedia = css.match(/(?:^|\n)\.poster-media\s*\{([^}]*)\}/);
  assert.ok(baseMedia, '应存在 .poster-media 公共规则');
  assert.match(
    baseMedia[1],
    /border-bottom:\s*1px solid var\(--line\);/,
    '.poster-media 公共规则必须补上 border-bottom: 1px solid var(--line)'
  );
  const textMedia = css.match(/\.poster-media\.is-text-card\s*\{([^}]*)\}/);
  assert.ok(
    textMedia && /border-bottom:\s*1px solid var\(--line\);/.test(textMedia[1]),
    '.poster-media.is-text-card 应保持同值 1px solid var(--line)（无双重边且 W159 通过）'
  );

  // 4. :root 外裸色值严格维持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
