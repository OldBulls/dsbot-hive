import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readAllFrontendJs, readAllFrontendCss } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();

test('W133 发稿排期日历暖色系与排版契约：零冷蓝撞色、保留日期数字另标今、空档日不显示·', () => {
  // 1. 排期日历 CSS 绝不再使用 --info-bg 或 --info-bd-strong
  const calHasWorks = APP_CSS.match(/\.cal-cell\.has-works\s*\{([^}]*)\}/);
  assert.ok(calHasWorks, '应存在 .cal-cell.has-works');
  assert.match(calHasWorks[1], /background:\s*var\(--card\)/);
  assert.match(calHasWorks[1], /border-color:\s*var\(--line2\)/);
  assert.equal(calHasWorks[1].includes('--info-bg'), false, '有稿日不得再用冷蓝底');
  assert.equal(calHasWorks[1].includes('--info-bd-strong'), false, '有稿日不得再用冷蓝边');

  const calToday = APP_CSS.match(/\.cal-cell\.is-today\s*\{([^}]*)\}/);
  assert.ok(calToday, '应存在 .cal-cell.is-today');
  assert.match(calToday[1], /background:\s*var\(--cta-soft\)/);
  assert.match(calToday[1], /border-color:\s*var\(--cta\)/);
  assert.equal(calToday[1].includes('--info-bg'), false, '今天格不得再冷蓝底配红边');

  const pillToday = APP_CSS.match(/\.cal-pill\.is-today\s*\{([^}]*)\}/);
  assert.ok(pillToday);
  assert.equal(pillToday[1].includes('--info-bg'), false, '.cal-pill.is-today 亦不得再用冷蓝底');

  // 2. 顶部「共 N 篇」不再用冷蓝 chip-info，改为暖色中性 chip-cal-total
  assert.match(APP_JS, /class:\s*'chip chip-cal-total',\s*text:\s*`共 \$\{totalCount\} 篇`/);
  assert.match(APP_CSS, /\.chip-cal-total\s*\{[^}]*background:\s*var\(--surface-tint\)/);

  // 3. 今天格保留日期数字 String(dayNum) 并单独标记「今」
  assert.match(APP_JS, /class:\s*'cal-cell-num',\s*text:\s*String\(dayNum\)/);
  assert.match(APP_JS, /isToday\s*\?\s*el\('span',\s*\{\s*class:\s*'cal-today-tag',\s*text:\s*'今'\s*\}\)\s*:\s*null/);
  assert.equal(APP_JS.includes("text: isToday ? '今' : String(dayNum)"), false, '不得再用「今」覆盖日期数字');

  // 4. 空档日不再显示孤零零的「·」
  assert.equal(APP_JS.includes("text: hasWorks ? `${day.works.length}篇` : '·'"), false, '空档日不得再渲染「·」');

  // 5. 桌面端格高调到 60-64px，提示文案收至网格区右上角
  const cellRule = APP_CSS.match(/\.cal-cell\s*\{([^}]*)\}/);
  assert.ok(cellRule);
  const mh = cellRule[1].match(/min-height:\s*(\d+)px/);
  assert.ok(mh && Number(mh[1]) >= 60 && Number(mh[1]) <= 64, '桌面端格高须在 60–64px 之间');
  assert.match(APP_JS, /class:\s*'cal-grid-hint',\s*text:\s*'点击任意日期单日聚焦'/);
});
