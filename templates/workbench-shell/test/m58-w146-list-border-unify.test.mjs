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

test('W146 全站列表与分页描边统一：撤除 .works-board 外框，全站卡片/分页/表格行收口到 --line2 + --r-card + --sh-sm', () => {
  // 1. .works-board 无外框、无圆角、无底色，不私有覆写 .ui-pager
  const boardCss = APP_CSS.match(/\n\.works-board\s*\{([^}]*)\}/);
  assert.ok(boardCss, '应保留 .works-board 布局包裹层');
  assert.equal(/border\s*:/.test(boardCss[1]), false, '.works-board 不得设外框 border');
  assert.equal(/border-radius\s*:/.test(boardCss[1]), false, '.works-board 不得设圆角');
  assert.equal(/background(?:-color)?\s*:/.test(boardCss[1]), false, '.works-board 不得设底色');
  assert.equal(/\.works-board\s+\.ui-pager\s*\{/.test(APP_CSS), false, '作品墙分页应直接复用全局 .ui-pager');

  // 2. .ui-pager 与卡片同基准，卡片内嵌分页重置四周边框仅留顶部分隔线
  const globalPager = APP_CSS.match(/\n\.ui-pager\s*\{([^}]*)\}/);
  assert.ok(globalPager, '缺少全局 .ui-pager 规则');
  assert.match(globalPager[1], /background:\s*var\(--card\)/);
  assert.match(globalPager[1], /border:\s*1px solid var\(--line2\)/);
  assert.match(globalPager[1], /border-radius:\s*var\(--r-card\)/);
  assert.match(globalPager[1], /box-shadow:\s*var\(--sh-sm\)/);
  assert.equal(/var\(--shadow\)/.test(globalPager[1]), false, '.ui-pager 不得继续使用重阴影 var(--shadow)');

  const embeddedPager = APP_CSS.match(/\.panel > \.ui-pager,\s*\.ops-pager-slot > \.ui-pager\s*\{([^}]*)\}/);
  assert.ok(embeddedPager, '缺少卡片内嵌分页规则');
  assert.match(embeddedPager[1], /border:\s*0;/, '卡片内嵌分页须清零四周边框防止漏边');
  assert.match(embeddedPager[1], /border-top:\s*1px solid var\(--line\)/, '卡片内嵌分页应保留顶部分隔线');

  // 3. 核心卡片类统一到 1px solid var(--line2) + var(--r-card) + var(--sh-sm)
  for (const [label, re] of [
    ['.panel', /\n\.panel\s*\{([^}]*)\}/],
    ['.poster', /\n\.poster\s*\{([^}]*)\}/],
    ['.insp-row', /\n\.insp-row\s*\{([^}]*)\}/],
    ['.review-archive-card', /\n\.review-archive-card\s*\{([^}]*)\}/],
    ['.px-kpi-card', /\n\.px-kpi-card\s*\{([^}]*)\}/],
    ['.vm-auto-panel', /\n\.vm-auto-panel\s*\{([^}]*)\}/],
  ]) {
    const m = APP_CSS.match(re);
    assert.ok(m, `缺少 ${label} 样式规则`);
    assert.match(m[1], /border:\s*1px solid var\(--line2\)/, `${label} 描边须对齐 var(--line2)`);
    assert.match(m[1], /border-radius:\s*var\(--r-card\)/, `${label} 圆角须对齐 var(--r-card)`);
    assert.match(m[1], /box-shadow:\s*var\(--sh-sm\)/, `${label} 投影须对齐 var(--sh-sm)`);
    assert.equal(/var\(--shadow\)/.test(m[1]), false, `${label} 不得使用重阴影 var(--shadow)`);
  }

  // 4. 次级列表卡片与表格行统一到 var(--line2)
  assert.match(APP_CSS, /\n\.ext-chip\s*\{[^}]*border:\s*1px solid var\(--line2\)[^}]*box-shadow:\s*var\(--sh-sm\)/);
  assert.match(APP_CSS, /\n\.lead-card\s*\{[^}]*border:\s*1px solid var\(--line2\)/);
  assert.match(APP_CSS, /\n\.row-item\.att-auto-row\s*\{[^}]*border:\s*1px solid var\(--line2\)/);
  assert.match(APP_CSS, /\n\.record-live-collapse\s*\{[^}]*border:\s*1px solid var\(--line2\)/);
  assert.match(APP_CSS, /th,\s*td\s*\{[^}]*border-bottom:\s*1px solid var\(--line2\)/);
  assert.match(APP_CSS, /\n\.cal-row\s*\{[^}]*border-bottom:\s*1px solid var\(--line2\)/);

  // 5. :root 外裸色值严格维持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
