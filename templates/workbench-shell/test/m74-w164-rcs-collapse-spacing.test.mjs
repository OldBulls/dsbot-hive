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

test('W164 合规巡检卡展开区垂直呼吸：提示条不再紧贴时段行', () => {
  const css = stripCssComments(APP_CSS);

  // 1. 展开区顶部内边距由 4px 提到 12px（基础规则仍是 4px，作用域内覆盖）
  assert.match(
    css,
    /\.rcs-collapse\s+\.record-live-body\s*\{[^}]*padding-top:\s*12px/,
    '巡检卡展开区顶部内边距必须提到 12px'
  );

  // 2. 第一行（上次运行 + 两个操作按钮）与时段行之间 16px
  assert.match(
    css,
    /\.rcs-collapse\s+\.record-live-body\s*>\s*\.flex-row\s*\{[^}]*margin-bottom:\s*16px/,
    '第一行与时段行之间必须留 16px'
  );

  // 3. 时段行与绿色提示条之间 14px —— 这是原来最严重的 0 间距
  assert.match(
    css,
    /\.rcs-collapse\s+\.rcs-times-row\s*\{[^}]*margin-bottom:\s*14px/,
    '时段行与同步提示条之间必须留 14px，不能贴在一起'
  );

  // 4. 说明文字与按钮组之间形成分组呼吸
  assert.match(
    css,
    /\.rcs-collapse\s+\.record-live-body\s*>\s*\.flex-row\s*>\s*\.muted\s*\{[^}]*margin-right:\s*4px/,
    '「上次运行」说明文字与操作按钮之间需要额外 4px 分组间距'
  );

  // 5. 基础 .record-live-body 的 padding-top 不能被全局改动（其他卡片依赖 4px）
  assert.match(
    css,
    /\.record-live-body\s*\{\s*padding:\s*4px\s+16px\s+16px;/,
    '基础 .record-live-body 的 padding 不能被全局修改，只能在 .rcs-collapse 作用域内覆盖'
  );

  // 6. 裸色值门禁：tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17，当前 ${bareCount}`);
});
