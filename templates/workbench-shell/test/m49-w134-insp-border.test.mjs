import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readAllFrontendCss } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP_CSS = readAllFrontendCss();

test('W134 选题弹药库卡片可见描边风 + 知乎题池行描边强度统一', () => {
  // 1. .insp-row 改用 --line2 描边 + --sh-sm 轻投影 + --r-card 圆角，不再使用大阴影 var(--shadow)
  const rowRule = APP_CSS.match(/\.insp-row\s*\{([^}]*)\}/);
  assert.ok(rowRule, '应存在 .insp-row 规则');
  assert.match(rowRule[1], /border:\s*1px solid var\(--line2\)/);
  assert.match(rowRule[1], /box-shadow:\s*var\(--sh-sm\)/);
  assert.equal(/box-shadow:\s*var\(--shadow\)/.test(rowRule[1]), false, '不得再使用大范围浮卡投影 var(--shadow)');
  assert.match(rowRule[1], /border-radius:\s*var\(--r-card\)/);

  // 2. 悬停态在 @media (hover: hover) and (pointer: fine) 内，靠边框加深而非放大阴影
  const hoverBlock = APP_CSS.match(/@media \(hover: hover\) and \(pointer: fine\) \{\s*\.insp-row:hover \{([^}]*)\}/);
  assert.ok(hoverBlock, '.insp-row:hover 必须在 hover 媒体查询内');
  assert.match(hoverBlock[1], /border-color:\s*var\(--cta-border\)/);
  assert.equal(/var\(--shadow-h\)/.test(hoverBlock[1]), false, '悬停态不得再放大为重投影 var(--shadow-h)');

  // 3. 知乎题池表格桌面行底边与手机端卡片边框均对齐 var(--line2)
  assert.match(APP_CSS, /\.qa-compact-tw th,\s*\.qa-compact-tw td\s*\{[^}]*border-bottom-color:\s*var\(--line2\)/);
  assert.match(APP_CSS, /\.qa-compact-tw tr\s*\{[^}]*border-color:\s*var\(--line2\)/);
});
