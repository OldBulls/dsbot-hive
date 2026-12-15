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

test('W166 移动端（≤679px）合规自动巡检时间展开区重排，PC 保持 W164 不受影响', () => {
  const w164Idx = APP_CSS.indexOf('.rcs-collapse .record-live-body');
  const w166Idx = APP_CSS.indexOf('/* ============ W166:');
  assert.ok(w164Idx > 0, '应保留 W164 基础规则');
  assert.ok(w166Idx > w164Idx, 'W166 移动端覆盖规则必须位于 W164 规则之后，确保层叠生效');

  const w166Block = stripCssComments(APP_CSS.slice(w166Idx));
  assert.match(w166Block, /^@media\s*\(max-width:\s*679px\)\s*\{/m, 'W166 必须隔离在 @media (max-width: 679px) 内，绝不影响 PC');

  // 1. 展开区上内边距与行间距收紧
  assert.match(w166Block, /\.rcs-collapse\s+\.record-live-body\s*\{[^}]*padding-top:\s*10px;/);
  assert.match(
    w166Block,
    /\.rcs-collapse\s+\.record-live-body\s*>\s*\.flex-row\s*\{[^}]*flex-wrap:\s*wrap;[^}]*gap:\s*8px;[^}]*margin-bottom:\s*12px;/
  );

  // 2. 上次运行独占一行且清掉 4px 右间距，两个操作按钮均分等宽
  assert.match(
    w166Block,
    /\.rcs-collapse\s+\.record-live-body\s*>\s*\.flex-row\s*>\s*\.muted\s*\{[^}]*flex:\s*0 0 100%;[^}]*margin-right:\s*0;/
  );
  assert.match(
    w166Block,
    /\.rcs-collapse\s+\.record-live-body\s*>\s*\.flex-row\s*>\s*\.btn\s*\{[^}]*flex:\s*1 1 0;[^}]*min-width:\s*0;/
  );

  // 3. 时段标签独占一行、时段行间距收紧、时间胶囊可压缩自适应
  assert.match(w166Block, /\.rcs-collapse\s+\.rcs-times-row\s*\{[^}]*gap:\s*8px;[^}]*margin-bottom:\s*12px;/);
  assert.match(w166Block, /\.rcs-collapse\s+\.rcs-times-label\s*\{[^}]*flex:\s*0 0 100%;/);
  assert.match(w166Block, /\.rcs-collapse\s+\.rcs-time-chip\s*\{[^}]*flex:\s*1 1 138px;[^}]*min-width:\s*0;/);

  // 4. :root 外裸色值严格维持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
