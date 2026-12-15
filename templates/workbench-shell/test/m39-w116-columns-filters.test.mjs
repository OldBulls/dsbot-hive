/**
 * W116 / W126 P1-1 · 作品页 1440 三列瀑布流 + 筛选与分段激活态统一深墨
 * 静态契约：锁死三列瀑布流与 P1-1 深墨激活态（砖红只留给主操作按钮）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { readAllFrontendJs, readAllFrontendCss } from './helpers/frontend-sources.mjs';
const ROOT = process.cwd();
const APP_CSS = readAllFrontendCss();
const APP_JS = readAllFrontendJs();

test('瀑布流：大屏 1440 是 3 列最短列分配，移动端保持 2 列，全站不再有 4 列', () => {
  assert.match(
    APP_CSS,
    /\.wall\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/,
    '海报墙基准应为 3 列 grid 容器'
  );
  assert.match(
    APP_CSS,
    /\.wall-col\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;/,
    '每列容器 .wall-col 必须为 flex column'
  );
  const large = APP_CSS.match(/@media\s*\(min-width:\s*1400px\)\s*\{[\s\S]*?\n\}/);
  assert.ok(large, '应保留 ≥1400px 的大屏断点');
  assert.match(
    large[0],
    /\.wall\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/,
    '≥1400px 必须是 3 列'
  );
  assert.ok(
    !/column-count\s*:\s*4\s*;/.test(APP_CSS) && !/\.wall\s*\{[^}]*repeat\(4,/.test(APP_CSS),
    '海报墙不允许再出现 4 列'
  );
  assert.match(
    APP_CSS,
    /@media\s*\(max-width:\s*679px\)[\s\S]*?\.wall\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\);/,
    '移动端必须保持 2 列'
  );
});

test('作品/选题筛选胶囊：激活态统一深墨 var(--t1) + 白字，不再与砖红主按钮撞色', () => {
  const triageOn = [...APP_CSS.matchAll(/\.triage-tab\.on\s*\{[^}]*\}/g)].map((m) => m[0]);
  assert.ok(triageOn.length >= 1, '应有 .triage-tab.on 规则');
  for (const rule of triageOn) {
    assert.match(rule, /background:\s*var\(--t1\)/, '激活态底色必须是深墨 var(--t1)');
    assert.match(rule, /color:\s*(?:var\(--on-fill\)|var\(--on-t1\)|#ffffff)/i, '激活态文字必须是白色（浅色 --on-t1 为 #ffffff）');
    assert.match(rule, /box-shadow:\s*var\(--sh-ink-soft\)/, '激活态阴影必须复用 --sh-ink-soft');
    assert.ok(!/var\(--cta\)/.test(rule), '筛选激活态不允许再使用砖红 --cta');
  }
  // 计数胶囊反白，保证 ≥4.5:1 对比度
  assert.match(APP_CSS, /\.triage-tab\.on\s+\.cnt\s*\{[^}]*background:\s*var\(--card\)[^}]*color:\s*var\(--t1\)/);
});

test('知乎题池 / 日历 / 通用分段控件：激活态统一深墨 var(--t1) + 白字', () => {
  assert.match(APP_CSS, /\.seg\s+button\.on\s*\{[^}]*background:\s*var\(--t1\)[^}]*color:\s*var\(--(?:on-fill|on-t1)\)/, '通用 .seg 激活态应统一深墨白字');
  assert.match(APP_CSS, /\.seg\.filter-seg\s+button\.on\s*\{[^}]*background:\s*var\(--t1\)[^}]*color:\s*var\(--(?:on-fill|on-t1)\)/, 'filter-seg 激活态应统一深墨白字');
  const used = (APP_JS.match(/class:\s*'seg filter-seg'/g) || []).length;
  assert.equal(used, 2, '知乎题池与日历状态筛选两处都应带 filter-seg');
});
