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

test('W135/W144 知乎题池状态下拉折叠态胶囊：36px、999px、五态语义着色、全端统一自绘箭头、零新增裸色', () => {
  // 1. JS 通过 data-status 驱动状态色（零内联样式），onChange 同步更新且失败回滚
  assert.match(APP_JS, /'data-status':\s*initStatus/);
  assert.match(APP_JS, /sel\.setAttribute\('data-status',\s*nextStatus\)/);
  assert.match(APP_JS, /sel\.setAttribute\('data-status',\s*lastStatus\)/);

  // 2. 基础样式：36px 高度、var(--r-pill) 圆角、1px solid var(--line2) 边框，全端统一自绘箭头（W144）
  const baseSel = APP_CSS.match(/select\.sel-compact\s*\{([^}]*)\}/);
  assert.ok(baseSel, '应存在 select.sel-compact 基础样式');
  assert.match(baseSel[1], /height:\s*36px/);
  assert.match(baseSel[1], /min-height:\s*36px/);
  assert.match(baseSel[1], /border:\s*1px solid var\(--line2\)/);
  assert.match(baseSel[1], /border-radius:\s*var\(--r-pill\)/);
  assert.match(baseSel[1], /appearance:\s*none/);
  assert.match(baseSel[1], /padding:\s*0 28px 0 12px/);
  assert.match(baseSel[1], /background-image:\s*url\("\/icons\/chevron-down\.svg"\)/);
  assert.match(baseSel[1], /background-position:\s*right 14px center/);
  assert.match(baseSel[1], /background-size:\s*10px 10px/);

  // 3. hover 仍限定在 @media (hover: hover) and (pointer: fine) 内
  const desktopHover = APP_CSS.match(
    /@media \(hover: hover\) and \(pointer: fine\) \{\s*select\.sel-compact:hover \{([^}]*)\}/
  );
  assert.ok(desktopHover, 'select.sel-compact:hover 须包裹在 @media (hover: hover) and (pointer: fine) 内');

  // 4. 聚焦使用全站统一暖砖红 focus ring，无原生蓝框
  assert.match(
    APP_CSS,
    /select\.sel-compact:focus,\s*select\.sel-compact:focus-visible\s*\{[^}]*outline:\s*none[^}]*box-shadow:\s*var\(--focus-ring-soft\)/
  );

  // 5. 五种状态各自独立着色且全部使用现有令牌
  const expected = {
    todo: ['var(--warn-bg)', 'var(--warn)'],
    drafting: ['var(--info-bg)', 'var(--info)'],
    draft_ready: ['var(--purple-bg)', 'var(--purple)'],
    answered: ['var(--good-bg)', 'var(--good)'],
    skip: ['var(--card-soft)', 'var(--t3)'],
  };
  for (const [st, [bg, fg]] of Object.entries(expected)) {
    const m = APP_CSS.match(new RegExp(`select\\.sel-compact\\[data-status="${st}"\\]\\s*\\{([^}]*)\\}`));
    assert.ok(m, `缺少状态 ${st} 的样式规则`);
    assert.ok(m[1].includes(`background-color: ${bg}`), `${st} 底色应为 ${bg}`);
    assert.ok(m[1].includes(`color: ${fg}`), `${st} 字色应为 ${fg}`);
  }

  // 6. :root 外裸色值行数严格不增（维持 17 行）
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
