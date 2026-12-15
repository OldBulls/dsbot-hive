import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readAllFrontendJs } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP_JS = readAllFrontendJs();

function extractFn(source, name) {
  const sig = `function ${name}(`;
  const start = source.indexOf(sig);
  assert.ok(start >= 0, `未找到 ${sig}`);
  const paramsEnd = source.indexOf(')', start);
  const bodyStart = source.indexOf('{', paramsEnd);
  let depth = 0;
  for (let i = bodyStart; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`无法定位函数 ${name} 结束位置`);
}

test('W136 toast 迁移不关闭 popover 且 showToastPopover 幂等（消除弹窗重绘动画重播）', () => {
  // 1. showToastPopover 幂等：只在未打开时 showPopover()，严禁先 hidePopover 再 showPopover
  const showFn = extractFn(APP_JS, 'showToastPopover');
  assert.match(showFn, /if\s*\(\s*!t\.matches\(':popover-open'\)\s*\)\s*t\.showPopover\(\)/);
  assert.equal(showFn.includes('hidePopover'), false, 'showToastPopover 内不得再先 hidePopover 再 showPopover');

  // 2. moveToastTo 优先使用 Element.moveBefore() 原子迁移，降级路径才 hide + appendChild
  const moveFn = extractFn(APP_JS, 'moveToastTo');
  assert.match(moveFn, /typeof host\.moveBefore === 'function'/);
  assert.match(moveFn, /host\.moveBefore\(t,\s*null\)/);
  assert.match(moveFn, /hideToastPopover\(t\)/, '应保留老浏览器降级路径');
  assert.match(moveFn, /host\.appendChild\(t\)/);

  // 3. rescueToastFromDialog 与 syncToastHost 统一走 moveToastTo，不在迁移前无条件 hideToastPopover
  const rescueFn = extractFn(APP_JS, 'rescueToastFromDialog');
  assert.match(rescueFn, /moveToastTo\(document\.body\)/);
  assert.equal(rescueFn.includes('hideToastPopover'), false, 'rescueToastFromDialog 不得直接关 popover');

  const syncFn = extractFn(APP_JS, 'syncToastHost');
  assert.match(syncFn, /moveToastTo\(targetHost\)/);
  assert.match(syncFn, /if\s*\(\s*show\s*&&\s*!isToastPopoverOpen\(t\)\s*\)/);
  assert.equal(syncFn.includes('hideToastPopover'), false, 'syncToastHost 不得直接关 popover');

  // 4. 重绘/关闭恢复路径只在不打开时才补 show，不再无条件 syncToastHost({ show: true })
  const restoreFn = extractFn(APP_JS, 'restoreToastAfterDialogMutation');
  assert.match(restoreFn, /syncToastHost\(\{\s*show:\s*!isToastPopoverOpen\(t\)\s*\}\)/);
  assert.equal(APP_JS.includes('if (hadToast) syncToastHost({ show: true })'), false);
  assert.equal(APP_JS.includes('if (hadToastBeforeSwap) syncToastHost({ show: true })'), false);
  assert.equal(APP_JS.includes('if (hadLoadingToast) syncToastHost({ show: true })'), false);
});
