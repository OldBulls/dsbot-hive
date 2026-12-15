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

test('W139 状态下拉箭头左移 + 全站弹窗统一收起动画与手机端拖拽关闭契约', () => {
  // 1. 状态下拉箭头：全端统一 right 14px center + padding-right 28px（W144 将移动端一并纳入自绘箭头）
  const baseArrow = APP_CSS.match(/select\.sel-compact\s*\{([^}]*)\}/);
  assert.ok(baseArrow, 'select.sel-compact 自绘箭头基础规则必须存在');
  assert.match(baseArrow[1], /padding:\s*0 28px 0 12px/);
  assert.match(baseArrow[1], /background-position:\s*right 14px center/);

  // 2. 通用关闭函数 closeDialogWithAnimation：防重入、reduced-motion 直关、animationend + 兜底超时、toast 保护
  assert.ok(APP_JS.includes('function closeDialogWithAnimation('), '必须抽离通用关闭函数 closeDialogWithAnimation');
  assert.ok(APP_JS.includes('const closingDialogs = new WeakMap()'), '必须用 WeakMap 防重入');
  assert.ok(APP_JS.includes('function cancelDialogClosing(dlg)'), '必须提供 cancelDialogClosing 防止快速重开冲突');
  assert.ok(APP_JS.includes('prefersReducedMotion()'), '必须支持 prefers-reduced-motion 直关');
  assert.ok(APP_JS.includes("dlg.addEventListener('animationend', stateEntry.onAnimEnd)"), '必须监听 animationend');
  assert.ok(APP_JS.includes('window.setTimeout(finalize, 220)'), '必须提供兜底超时避免卡死');

  // 3. 仅 closeDialogWithAnimation / openWorkDetailSheet 急停替换内部调用原生 .close()，其余弹窗全部走通用函数
  const dlgCloseMatches = APP_JS.match(/\b(?:dlg|existing)\.close\(\)/g) || [];
  assert.equal(dlgCloseMatches.length, 2, `业务代码不得直接裸调 dlg.close()，应全走 closeDialogWithAnimation（实际 ${dlgCloseMatches.length} 处）`);

  // 4. 居中弹窗与底部抽屉动画区分：居中弹窗用 dialog-pop-out，不误用底部 sheet-out
  assert.match(APP_CSS, /@keyframes dialog-pop-out\s*\{[\s\S]*?scale\(0\.96\)/, '居中弹窗应有轻缩放淡出动画');
  assert.match(APP_CSS, /dialog\.wb-dialog:not\(\.model-sheet\)\.is-closing[\s\S]*?animation:\s*dialog-pop-out/, '居中 .wb-dialog 关闭使用 dialog-pop-out');
  assert.match(APP_CSS, /dialog\.is-closing:has\(> \.sheet-handle\)[\s\S]*?animation:\s*sheet-out/, '底部抽屉关闭使用 sheet-out');
  assert.match(APP_CSS, /dialog\.ext-guide\.is-closing[\s\S]*?animation:\s*sheet-out/, '移动端外跳抽屉关闭使用 sheet-out');

  // 5. 手机端 .sheet-handle 拖拽关闭：仅 touch-action: none 加在 .sheet-handle 上，桌面不绑定
  assert.ok(APP_JS.includes('function attachSheetDragToDismiss('), '必须实现 .sheet-handle 向下拖拽关闭');
  assert.ok(APP_JS.includes("window.matchMedia('(pointer: coarse)').matches"), '拖拽手势须限定移动端/粗指针');
  assert.match(APP_CSS, /\.sheet-handle\s*\{[^}]*touch-action:\s*none/, 'touch-action: none 仅加在 .sheet-handle 上');

  // 6. :root 外裸色值严格维持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
