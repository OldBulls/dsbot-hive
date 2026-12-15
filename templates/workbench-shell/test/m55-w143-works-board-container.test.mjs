import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readAllFrontendJs, readAllFrontendCss, readFrontendFile, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();

function stripCssComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('W143 海报墙统一容器 .works-board 收口卡片群与分页，不影响台账表与全站分页，零新增裸色', () => {
  // 1. 仅海报墙分支包入 .works-board，台账表视图保持 .panel 不套 .works-board
  const worksJs = readFrontendFile('views/works.js');
  const wallStart = worksJs.indexOf("if (state.worksMode === 'wall')");
  const tableStart = worksJs.indexOf("const tbody = el(", wallStart);
  assert.ok(wallStart > 0 && tableStart > wallStart);

  const wallBlock = worksJs.slice(wallStart, tableStart);
  const tableBlock = worksJs.slice(tableStart);
  assert.ok(wallBlock.includes("class: 'works-board', id: 'works-list-anchor'"), '海报墙应包在 .works-board#works-list-anchor 内');
  assert.ok(wallBlock.includes('wallNode') && wallBlock.includes('worksPagerNode'), '海报墙 .works-board 必须同时包裹瀑布流与分页');
  assert.equal(tableBlock.includes('works-board'), false, '台账表视图不得误套 .works-board');

  // 2. .works-board 与作用域内 .ui-pager 样式契约（不得全局修改 .ui-pager）
  const boardCss = APP_CSS.match(/\.works-board\s*\{([^}]*)\}/);
  assert.ok(boardCss, '应定义 .works-board 样式');
  // 用户否决过「给作品墙加外框」：参考知乎题池（.tw 只是 overflow-x:auto，视觉边框来自表格行线），
  // 全站列表靠卡片自身 var(--line2) 描边区分，容器层不再重复画框。
  assert.equal(/border:\s*/.test(boardCss[1]), false, '.works-board 不得再画外框（用户已否决）');
  assert.equal(/border-radius:\s*/.test(boardCss[1]), false, '.works-board 不得再设圆角（无框即无圆角）');
  assert.equal(/background:\s*(var\(--card\)|var\(--card-soft\))\s*;/.test(boardCss[1]), false, '.works-board 不得有底色');

  // W146: .works-board 不再覆写 .ui-pager，作品墙底部分页与全站统一 .ui-pager 白卡（--line2 + --r-card + --sh-sm）保持一致
  assert.equal(/\.works-board\s+\.ui-pager\s*\{/.test(APP_CSS), false, '.works-board 不应再另写私有分页覆写样式');

  const globalPager = APP_CSS.match(/\n\.ui-pager\s*\{([^}]*)\}/);
  assert.ok(globalPager);
  assert.match(globalPager[1], /background:\s*var\(--card\)/);
  assert.match(globalPager[1], /border:\s*1px solid var\(--line2\)/);
  assert.match(globalPager[1], /border-radius:\s*var\(--r-card\)/);
  assert.match(globalPager[1], /box-shadow:\s*var\(--sh-sm\)/);

  // 3. :root 外裸色值严格维持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
