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

test('W153 视频画面理解卡维护条统一跨两列全宽（含在线/离线与手机端），保留 W118 触控契约', () => {
  const gridBlock = APP_CSS.slice(
    APP_CSS.indexOf('/* 块 3：视频画面理解模式'),
    APP_CSS.indexOf('/* 块 4 手机端单行横滑胶囊带')
  );
  assert.ok(gridBlock.length > 0, '应能定位块 3 栅格样式段');

  // 1. .vm-config-grid .vm-maintenance 必须跨两列 1 / -1、置底、100% 宽度并保留 padding-top: 6px
  assert.match(
    gridBlock,
    /\.vm-config-grid \.vm-maintenance\s*\{[^}]*grid-column:\s*1 \/ -1;[^}]*order:\s*9;[^}]*width:\s*100%;[^}]*align-self:\s*stretch;[^}]*padding-top:\s*6px;/,
    '维护条必须统一跨两列全宽并贴底，手机端同步 stretch 铺满全宽'
  );

  // 2. 不再把维护条塞进 grid-column: 2，也不留冗余的 .is-offline 重复跨列规则
  assert.equal(/\.vm-config-grid \.vm-maintenance\s*\{[^}]*grid-column:\s*2;/.test(gridBlock), false);
  assert.equal(/\.vm-config-grid\.is-offline \.vm-maintenance\s*\{/.test(gridBlock), false, '应清理冗余的 is-offline 维护条规则');

  // 3. 中屏（680-1199px）点名深看框同样跨两列，保持两列高度平衡、维护条居中页脚
  assert.match(
    gridBlock,
    /@media \(min-width: 680px\) and \(max-width: 1199px\)[\s\S]*?\.vm-config-grid \.vm-spot-box\s*\{\s*grid-column:\s*1 \/ -1;\s*\}/
  );

  // 4. 保留 W118 热区契约与 :root 外裸色值 17 行
  assert.match(APP_CSS, /\.vm-maint-link\s*\{[^}]*height:\s*26px/);
  assert.match(APP_CSS, /\.vm-maint-link::after\s*\{[^}]*top:\s*-5px[^}]*bottom:\s*-5px/);
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
