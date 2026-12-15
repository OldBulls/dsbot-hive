import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readAllFrontendJs, readAllFrontendCss } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const INDEX_HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();

test('W132 弹窗内全局 toast Top Layer 层级与 2 行折行省略契约', () => {
  // 1. HTML 中 #toast 声明 popover="manual"
  assert.match(
    INDEX_HTML,
    /<div id="toast"[^>]*popover="manual"[^>]*role="status"/,
    '#toast 必须声明 popover="manual" 以便进入浏览器 Top Layer'
  );

  // 2. JS 侧具备顶层 open dialog 挂载 + popover="manual" 栈顶推进 + 关闭/重绘保护
  assert.match(APP_JS, /function getTopOpenDialog\(\)/);
  assert.match(APP_JS, /function syncToastHost\(/);
  assert.match(APP_JS, /function rescueToastFromDialog\(dlg\)/);
  assert.match(APP_JS, /function hideToast\(\)/);
  assert.match(APP_JS, /t\.showPopover\(\)/);
  assert.match(APP_JS, /t\.hidePopover\(\)/);
  assert.match(APP_JS, /openModalDialog\(dlg\)\s*\{[\s\S]{0,400}trackDialogForToast\(dlg\)/);

  // 3. #work-detail-sheet 关闭与重渲染前保护 #toast 不被误删
  assert.match(APP_JS, /function closeWorkDetailSheet[\s\S]{0,300}rescueToastFromDialog\(existing\)/);
  assert.match(APP_JS, /const hadToastBeforeSwap = rescueToastFromDialog\(dlg\);/);

  // 4. CSS 清除 [popover] UA 默认居中/边框样式，底部居中，支持 2 行折行 + 省略号 + 16px 圆角
  const toastRule = APP_CSS.match(/\.toast\s*\{([^}]*)\}/);
  assert.ok(toastRule, '应存在 .toast 样式规则');
  assert.match(toastRule[1], /inset:\s*auto\s*;/, '必须清除 [popover] UA 默认 inset: 0');
  assert.match(toastRule[1], /margin:\s*0\s*;/, '必须清除 [popover] UA 默认 margin: auto');
  assert.match(toastRule[1], /border:\s*0\s*;/, '必须清除 [popover] UA 默认 border: solid');
  assert.match(toastRule[1], /white-space:\s*normal\s*;/);
  assert.match(toastRule[1], /text-align:\s*left\s*;/);
  assert.match(toastRule[1], /border-radius:\s*16px\s*;/);
  assert.match(APP_CSS, /\.toast:popover-open\s*\{[^}]*display:\s*inline-flex\s*;/);

  const textRule = APP_CSS.match(/\.toast-text\s*\{([^}]*)\}/);
  assert.ok(textRule, '应存在 .toast-text 规则');
  assert.match(textRule[1], /display:\s*-webkit-box\s*;/);
  assert.match(textRule[1], /-webkit-line-clamp:\s*2\s*;/);
  assert.match(textRule[1], /-webkit-box-orient:\s*vertical\s*;/);
  assert.match(textRule[1], /overflow:\s*hidden\s*;/);
  assert.match(textRule[1], /text-overflow:\s*ellipsis\s*;/);

  // 5. JS 不再把长错误提示暴力砍成 14 字
  assert.equal(/const TOAST_MAX_ZH = 14;/.test(APP_JS), false, '不得再把未登记长提示硬截成 14 字');
});
