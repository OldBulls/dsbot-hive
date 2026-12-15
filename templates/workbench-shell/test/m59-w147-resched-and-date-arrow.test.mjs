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

test('W147 排期改期按钮弱化等高 + 日期选择与全站原生控件统一自绘箭头（right 14px）', () => {
  // 1. 「改期」按钮降级为无空心边框的轻量文字操作钮（视觉高 24px 与状态胶囊等高），保留手机端 ≥36px 热区与 aria-expanded
  const btnCss = APP_CSS.match(/\n\.cal-resched-btn\s*\{([^}]*)\}/);
  assert.ok(btnCss, '缺少 .cal-resched-btn 基础样式');
  assert.match(btnCss[1], /height:\s*24px/, '桌面端视觉高度须收口到 24px 与状态胶囊等高');
  assert.match(btnCss[1], /border:\s*0;/, '应弱化为空心无边框文字按钮，不再画大号空心胶囊');
  assert.match(btnCss[1], /background:\s*transparent;/, '默认背景应透明不抢主状态胶囊');
  assert.ok(APP_JS.includes("'aria-expanded': 'false'"), '改期按钮应带 aria-expanded 反映展开态');

  // 2. 全站原生 select 与 input[type="date"] 统一对齐 W144 箭头规范（right 14px center · 10×10px）
  const unifiedArrow = APP_CSS.match(/select,\s*input\[type="date"\]\s*\{([^}]*)\}/);
  assert.ok(unifiedArrow, '应存在 select 与 input[type="date"] 统一自绘箭头规则');
  assert.match(unifiedArrow[1], /appearance:\s*none/);
  assert.match(unifiedArrow[1], /background-image:\s*url\("\/icons\/chevron-down\.svg"\)/);
  assert.match(unifiedArrow[1], /background-position:\s*right 14px center/);
  assert.match(unifiedArrow[1], /background-size:\s*10px 10px/);
  assert.match(unifiedArrow[1], /padding:\s*0 32px 0 12px/);

  // 3. 隐藏原生 calendar-picker-indicator 视觉图标但保留全胶囊可点触发原生选择器
  const indCss = APP_CSS.match(/input\[type="date"\]::-webkit-calendar-picker-indicator\s*\{([^}]*)\}/);
  assert.ok(indCss, '必须定制 ::-webkit-calendar-picker-indicator 隐藏原生重影并保留点击热区');
  assert.match(indCss[1], /position:\s*absolute/);
  assert.match(indCss[1], /inset:\s*0/);
  assert.match(indCss[1], /opacity:\s*0/);

  // 4. .cal-row-resched input[type="date"] 保持 36px 胶囊高度与统一箭头位置
  const reschedDate = APP_CSS.match(/\.cal-row-resched input\[type="date"\]\s*\{([^}]*)\}/);
  assert.ok(reschedDate);
  assert.match(reschedDate[1], /height:\s*36px/);
  assert.match(reschedDate[1], /padding:\s*0 32px 0 12px/);
  assert.match(reschedDate[1], /background-position:\s*right 14px center/);

  // 5. :root 外裸色值严格维持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
