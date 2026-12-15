import test from 'node:test';
import assert from 'node:assert/strict';

import { readFrontendFile, readAllFrontendJs, readAllFrontendCss, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';

const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();

function stripCssComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('W243-1: 待推进事项计数回退为单纯「N 篇/条/个平台」（无 / total 分母），清理 ratio/pctWidthClass 死代码', () => {
  const ovJs = readFrontendFile('views/overview.js');
  const start = ovJs.indexOf('const todoItems = [];');
  const end = ovJs.indexOf('// Section B: Deep Charcoal Single-Focus Hero Card', start);
  assert.ok(start > 0 && end > start, '应定位到 todoItems 构建段');
  const block = ovJs.slice(start, end);

  // 单纯计数口径：N 篇 / N 条 / N 个平台 / N 项 / 离线，不得含分母
  assert.ok(block.includes('count: `${redWorks.length} 篇`'));
  assert.ok(block.includes('count: `${overdueWorks.length} 篇`'));
  assert.ok(block.includes('count: `${prodItems.length} 篇`'));
  assert.ok(block.includes('count: `${gapUnfillable.length} 个平台`'));
  assert.ok(block.includes("count: '离线'"));
  assert.ok(block.includes('count: `${kbHumanCount} 条`'));
  assert.ok(block.includes('count: `${attAuto.length} 项`'));
  assert.ok(block.includes('count: `${awaitingWorks.length} 篇`'));
  assert.ok(block.includes('count: `${yellowWorks.length} 篇`'));
  assert.ok(block.includes('count: `${pendingLeads} 条`'));
  assert.ok(block.includes('count: `${outboxBacklog} 条`'));
  assert.equal(block.includes('formatRatioCount'), false, 'todoItems 不得再拼接 / totalWorks 分母');
  assert.equal(/\bpct\s*:/.test(block), false, 'todoItems 不再需要进度条 pct 字段');

  // 死代码已清理
  assert.equal(/\bfunction\s+(?:calcWorkRatioPct|formatRatioCount|pctWidthClass)\b/.test(APP_JS), false, '应清理无用 ratio/pctWidthClass 死代码');
});

test('W243-2: 彻底移除待推进事项进度条 .px-bar，两端采用标题+语义计数胶囊重排且底部说明不截断', () => {
  const ovJs = readFrontendFile('views/overview.js');
  const ovCss = stripCssComments(readFrontendFile('styles/overview.css'));
  const mobCss = stripCssComments(readFrontendFile('mobile.css'));

  // 1. JS 与 CSS 均零 .px-bar 渲染与样式残留
  assert.equal(ovJs.includes('px-bar'), false, 'overview.js 不得再渲染 .px-bar 进度条');
  assert.equal(/\.px-bar\b/.test(ovCss), false, 'overview.css 应清理 .px-bar 进度条规则');
  assert.equal(/\.px-bar\b/.test(mobCss), false, 'mobile.css 应清理 .px-bar 进度条规则');

  // 2. PC 端：标题 + 语义计数胶囊（.px-task-head / .px-task-cnt.is-*），1/2/3 卡均平衡，meta 禁止 ellipsis 截断
  assert.ok(ovJs.includes("class: 'px-task-head'"), 'PC 端待推进卡应使用 .px-task-head 组合标题与计数胶囊');
  assert.ok(ovJs.includes('class: `px-task-cnt is-${it.tone || \'sky\'}`'), 'PC 端计数应渲染语义色胶囊');
  const metaRule = ovCss.match(/\.px-task-meta\s*\{([^}]*)\}/);
  assert.ok(metaRule, '应存在 .px-task-meta 规则');
  assert.equal(/text-overflow:\s*ellipsis/.test(metaRule[1]), false, 'PC 端 .px-task-meta 不得使用 ellipsis 截断文字');
  assert.equal(/white-space:\s*nowrap/.test(metaRule[1]), false, 'PC 端 .px-task-meta 应允许自然换行，不得截断或劈词');
  assert.match(ovCss, /\.px-task-grid\.is-single\s+\.px-task-card\s*\{[^}]*flex-direction:\s*row;/);
  assert.match(ovCss, /\.px-task-cnt\.is-sky\s*\{[^}]*var\(--tint-sky-bg\)/);

  // 3. 移动端：.m-action-head 组合独立标题与不折行计数胶囊 .m-action-cnt，避免「· N 篇」孤字折行
  assert.ok(ovJs.includes("class: 'm-action-head'"), '移动端待推进卡应使用 .m-action-head');
  assert.ok(ovJs.includes('class: `m-action-cnt is-${it.tone || \'sky\'}`'), '移动端计数应使用独立语义胶囊 .m-action-cnt');
  assert.equal(ovJs.includes('`${it.label} · ${it.count}`'), false, '移动端不再硬拼 label · count 导致折行孤字');
  assert.match(mobCss, /\.m-action-cnt\s*\{[^}]*white-space:\s*nowrap;/);
  assert.match(mobCss, /\.m-action-cnt\.is-sky\s*\{[^}]*var\(--tint-sky-bg\)/);
});

test('W232-3: Hero 顶部 kicker 与标签保持 24px 间距 + 零内联 style + 裸色守恒 <= 17 行', () => {
  const css = stripCssComments(APP_CSS);

  // 保留 W232 Hero 顶部 gap 拉开至 24px 的契约
  const topbarMatch = css.match(/\.px-hero-topbar\s*\{([^}]*)\}/);
  assert.ok(topbarMatch);
  assert.match(topbarMatch[1], /gap:\s*24px;/, '桌面 .px-hero-topbar gap 应保持 24px');

  // 安全与裸色红线
  assert.equal(/\binnerHTML\b/.test(APP_JS), false);
  assert.equal(/\.style\./.test(APP_JS), false);
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
