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

test('W144 知乎题池状态下拉移动端同步启用自绘箭头（right 14px）、保留五态底色与暖红焦点光环', () => {
  // 1. 基础规则（非 hover/fine 媒体查询内）直接启用 appearance: none + 自绘箭头 + right 14px
  const baseSel = APP_CSS.match(/\nselect\.sel-compact\s*\{([^}]*)\}/);
  assert.ok(baseSel, '缺少 select.sel-compact 基础样式规则');
  assert.match(baseSel[1], /appearance:\s*none/, '基础 select.sel-compact 须启用 appearance: none');
  assert.match(baseSel[1], /-webkit-appearance:\s*none/, '基础 select.sel-compact 须启用 -webkit-appearance: none');
  assert.match(baseSel[1], /padding:\s*0 28px 0 12px/, '基础 select.sel-compact 须留出 28px 右侧箭头内边距');
  assert.match(baseSel[1], /background-image:\s*url\("\/icons\/chevron-down\.svg"\)/, '基础 select.sel-compact 须挂载自绘箭头');
  assert.match(baseSel[1], /background-repeat:\s*no-repeat/, '基础 select.sel-compact 须设置 no-repeat');
  assert.match(baseSel[1], /background-position:\s*right 14px center/, '箭头距右侧须为 14px');
  assert.match(baseSel[1], /background-size:\s*10px 10px/, '箭头尺寸须为 10px 10px');

  // 2. 不再将 select.sel-compact 自绘箭头锁在 hover/fine 媒体查询里，仅保留 :hover
  assert.equal(
    /@media \(hover: hover\) and \(pointer: fine\) \{\s*select\.sel-compact\s*\{/.test(APP_CSS),
    false,
    '不得再把 select.sel-compact 自绘箭头规则限制在 hover/fine 媒体查询内'
  );
  assert.match(
    APP_CSS,
    /@media \(hover: hover\) and \(pointer: fine\) \{\s*select\.sel-compact:hover\s*\{/,
    'select.sel-compact:hover 仍须受限于 hover/fine 媒体查询'
  );

  // 3. 五态着色只能用 background-color（不得用 background 简写冲掉 background-image）
  for (const st of ['todo', 'drafting', 'draft_ready', 'answered', 'skip']) {
    const m = APP_CSS.match(new RegExp(`select\\.sel-compact\\[data-status="${st}"\\]\\s*\\{([^}]*)\\}`));
    assert.ok(m, `缺少 data-status="${st}" 规则`);
    assert.match(m[1], /background-color:\s*var\(--/, `${st} 须通过 background-color 设语义底色`);
    assert.equal(/(?:^|[\s;])background\s*:/.test(m[1]), false, `${st} 不得使用 background 简写覆盖自绘箭头`);
  }

  // 4. 聚焦态禁原生蓝框，保留暖砖红光环
  assert.match(
    APP_CSS,
    /select\.sel-compact:focus,\s*select\.sel-compact:focus-visible\s*\{[^}]*outline:\s*none[^}]*box-shadow:\s*var\(--focus-ring-soft\)/
  );

  // 5. :root 外裸色值严格维持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
