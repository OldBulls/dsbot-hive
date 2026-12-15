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

test('W151 移动端（≤679px）隐藏所有页面与容器滚动条，保留滚动能力且不影响桌面防抖动', () => {
  // 1. html, body 原有防切页抖动的 overflow-y: scroll 保持未删
  const htmlBodyRule = APP_CSS.match(/html,\s*\nbody\s*\{([^}]*)\}/);
  assert.ok(htmlBodyRule, 'html, body 基础规则必须存在');
  assert.match(htmlBodyRule[1], /overflow-y:\s*scroll;/, '不得删除 html, body 的 overflow-y: scroll 防抖动规则');

  // 2. .pager-pane 仍保留 overflow-y: auto 滚动能力
  const paneRule = APP_CSS.match(/\.pager-pane\s*\{([^}]*)\}/);
  assert.ok(paneRule, '.pager-pane 规则必须存在');
  assert.match(paneRule[1], /overflow-y:\s*auto;/, '.pager-pane 必须保留 overflow-y: auto 滚动能力');

  // 3. W151 规则严格限定在 @media (max-width: 679px) 内，覆盖 html/body/#view-root/.pager-pane 与 * 兜底
  const w151Block = APP_CSS.slice(APP_CSS.indexOf('/* ============ W151:'));
  assert.ok(w151Block.length > 0, 'app.css 应包含 W151 专属段落');
  assert.match(w151Block, /@media \(max-width:\s*679px\)/, '隐藏滚动条规则必须严格限定在移动端 ≤679px 媒体查询内');
  assert.match(w151Block, /html,[\s\S]*?body,[\s\S]*?#view-root,[\s\S]*?\.pager-pane,[\s\S]*?\*\s*\{[^}]*scrollbar-width:\s*none;[^}]*-ms-overflow-style:\s*none;/);
  assert.match(w151Block, /html::-webkit-scrollbar,[\s\S]*?body::-webkit-scrollbar,[\s\S]*?\.pager-pane::-webkit-scrollbar,[\s\S]*?\*::-webkit-scrollbar\s*\{[^}]*width:\s*0;[^}]*height:\s*0;[^}]*display:\s*none;/);
  assert.equal(/overflow-y:\s*hidden/.test(w151Block), false, 'W151 不得把 overflow-y 改成 hidden 破坏滚动能力');

  // 4. :root 外裸色值严格维持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
