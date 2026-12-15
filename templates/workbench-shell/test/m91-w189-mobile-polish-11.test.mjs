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

test('W189: 移动端首页质感优化 11 条（P0×4 / P1×6 / P2×1 + PC 零改动 + 零内联样式 + 裸色守恒）', () => {
  // P0-1: 顶栏卸除手机黑块 + 日期仅保留日期星期（删掉与待推进重复的 AI 跟进文案）
  const t1Css = APP_CSS.slice(
    APP_CSS.indexOf('/* ============ T1 手机档'),
    APP_CSS.indexOf('/* ============ T2 折叠方屏档')
  );
  assert.match(t1Css, /\.top\s+\.logo\s*\{\s*display:\s*none;\s*\}/, 'P0-1: 手机端应隐藏顶栏黑块 .top .logo');
  const greetFn = APP_JS.slice(
    APP_JS.indexOf('function syncMobileTopbarGreet('),
    APP_JS.indexOf('function updateMobileTabBadges(')
  );
  assert.equal(greetFn.includes('AI 跟进'), false, 'P0-1: 移动端顶栏副标不得再拼接 AI 跟进状态');
  assert.ok(greetFn.includes('WEEK_NAMES_ZH[d.getDay()]'), 'P0-1: 顶栏副标仅保留日期与星期');

  // P0-2: 焦点卡标题清洗尾部 #话题 标签，详情与 PC 保留原文
  assert.ok(APP_JS.includes('function cleanMobileFocusTitle('), 'P0-2: 必须定义 cleanMobileFocusTitle');
  assert.ok(APP_JS.includes('cleanMobileFocusTitle(heroTitleText)'), 'P0-2: .m-focus-title 必须调用 cleanMobileFocusTitle');
  assert.ok(
    APP_JS.includes("heroHeadTitleNode = heroTitleEntries ? makeHeroEntryBlocks(heroTitleEntries) : el('h2', { class: heroTitleCls, text: heroTitleText })"),
    'P0-2: PC 端 .px-hero-title 必须保持原始完整标题'
  );

  // P0-3: ≤1023px 折线替换为诚实占比条（纯 CSS 十位/个位精确宽度，零内联 style）
  assert.ok(APP_JS.includes("class: 'm-pc-meter'"), 'P0-3: 六平台卡必须渲染 .m-pc-meter');
  assert.ok(APP_JS.includes("'data-w': String(meterPct)"), 'P0-3: .m-pc-meter-fill 必须带 data-w 属性');
  const w189Css = APP_CSS.slice(APP_CSS.indexOf('W189: 移动端首页质感优化'));
  assert.match(w189Css, /\.m-pc-meter,[\s\S]*?\.m-mix-strip\s*\{\s*display:\s*none;\s*\}/, 'P0-3/4: 桌面端默认隐藏 .m-pc-meter 与 .m-mix-strip');
  assert.ok(
    APP_CSS.indexOf('.pc-foot-short {') < APP_CSS.indexOf('/* ============ T1 手机档'),
    'P1-9: .pc-foot-short 默认隐藏声明必须位于 T1 断点之前，防止覆盖手机端 display: inline'
  );
  assert.match(w189Css, /@media \(max-width:\s*1023px\)[\s\S]*?\.pc\s+\.sp\s*\{\s*display:\s*none;\s*\}/);
  assert.match(w189Css, /\.m-pc-meter-fill\.is-zero\s*\{\s*width:\s*0;\s*min-width:\s*0;\s*\}/);
  assert.match(w189Css, /width:\s*calc\(\(var\(--wt,\s*0\)\s*\*\s*10\s*\+\s*var\(--wo,\s*0\)\)\s*\*\s*1%\);/);

  // P0-4: ≤1023px 占比构成条降序 + 第 4 名起 <6% 聚合 + 图例 + 宽度 100% 不裁切
  assert.ok(APP_JS.includes("class: 'm-mix-strip'"), 'P0-4: 必须渲染移动端构成条 .m-mix-strip');
  assert.ok(APP_JS.includes('if (idx < 3 || item.exactPct >= 6)'), 'P0-4: 前 3 名保留，第 4 名起 <6% 聚合');
  assert.ok(APP_JS.includes('其余 ${mobileMixOther.length} 平台'), 'P0-4: 聚合段文案为「其余 N 平台」');
  assert.match(w189Css, /\.px-mix-strip\s*\{\s*display:\s*none;\s*\}/);
  assert.match(w189Css, /\.m-mix-bar\s+\.seg-svg\s*\{[^}]*width:\s*100%;[^}]*height:\s*8px;[^}]*display:\s*block;/);

  // P1-5: 待推进列表行内 mint 降饱和 + 次级钮 .is-subtle
  assert.match(
    APP_CSS,
    /\.m-action-list-card\s+\.m-action-ico\.mint\s*\{[^}]*background:\s*var\(--tint-mint-bg\);[^}]*color:\s*var\(--tint-mint-fg\);/
  );
  assert.match(
    APP_CSS,
    /\.m-action-pill-btn\.is-subtle\s*\{[^}]*background:\s*var\(--fill-muted\);[^}]*border-color:\s*transparent;[^}]*color:\s*var\(--t2\);/
  );

  // P1-6: 焦点卡主按钮语义图标（常规 file / 红灯 shield，不再用 play 三角）
  assert.ok(
    APP_JS.includes("makeSvgIcon(heroCta.isRed || heroCta.action === 'view_site_red' ? 'shield' : 'file')"),
    'P1-6: 焦点卡主按钮必须区分 file / shield 语义图标'
  );

  // P1-7: 排期格彩点 4px + 右侧 N台计数
  assert.ok(APP_JS.includes("class: 'm-sched-plat-cnt', text: `${allUniqPlats.length}渠道`"));
  assert.match(APP_CSS, /\.m-sched-dots\s*\{[^}]*height:\s*14px;/);
  assert.match(APP_CSS, /\.m-sdot\s*\{[^}]*width:\s*4px;[^}]*height:\s*4px;/);
  assert.match(APP_CSS, /\.m-sched-plat-cnt\s*\{[^}]*font-size:\s*10px;/);

  // P1-8: 手机首页三档呼吸间距（10 / 16 / 22+分隔线），且仅作用于总览页
  assert.match(t1Css, /\.pager-pane\[data-route="overview"\]\s+\.pager-pane-inner\s*\{\s*gap:\s*0;\s*\}/);
  assert.match(t1Css, /\.m-focus-sec-head\s*\{\s*display:\s*none;\s*\}/, 'P1-10: T1 手机端必须隐藏 .m-focus-sec-head，避免压扁首屏并出现重复 1/4');
  assert.match(t1Css, /\.m-focus-card\s*\{\s*margin-top:\s*10px;\s*\}/);
  assert.match(t1Css, /\.m-action-sec,\s*\.m-sched-sec\s*\{\s*margin-top:\s*16px;\s*\}/);
  assert.match(t1Css, /\.px-sec-metrics\s*\{[^}]*margin-top:\s*22px;[^}]*padding-top:\s*16px;[^}]*border-top:\s*1px solid var\(--line\);/);

  // P1-9: 六平台卡底栏单行去孤点 + 维度分段收口 fit-content
  assert.match(t1Css, /\.pc-foot\s*\{[^}]*justify-content:\s*space-between;[^}]*flex-wrap:\s*nowrap;/);
  assert.match(t1Css, /\.pc-foot-sep,\s*\.pc-foot-full\s*\{\s*display:\s*none;\s*\}/);
  assert.match(t1Css, /\.plat-mode-seg\s*\{[^}]*width:\s*fit-content;[^}]*height:\s*34px;/);
  assert.match(t1Css, /\.follower-summary-strip\s*\{[^}]*padding:\s*8px 12px;[^}]*font-size:\s*12px;/);

  // P1-10: 720 折叠方屏双列顶底对齐（左补 .m-focus-sec + stretch + flex: 1 + 隐藏卡内重复 .m-focus-idx）
  const t2Css = APP_CSS.slice(
    APP_CSS.indexOf('/* ============ T2 折叠方屏档'),
    APP_CSS.indexOf('/* ============ T3 平板竖屏档')
  );
  assert.ok(APP_JS.includes("class: 'm-focus-sec'"), 'P1-10: 左焦点卡需包裹 .m-focus-sec');
  assert.match(t2Css, /\.m-t2-split\s*\{[^}]*align-items:\s*stretch;/);
  assert.match(t2Css, /\.m-t2-split\s+\.m-focus-sec-head\s*\{\s*display:\s*flex;\s*\}/);
  assert.match(t2Css, /\.m-t2-split\s+\.m-focus-card,\s*\.m-t2-split\s+\.m-action-list-card,\s*\.m-t2-split\s+\.m-action-clear-card\s*\{\s*flex:\s*1;\s*\}/);
  assert.match(t2Css, /\.m-t2-split\s+\.m-focus-card\s+\.m-focus-idx\s*\{\s*display:\s*none;\s*\}/);

  // P2-11: 820 平板占位卡 160px + 提示不折孤字 + 水印 opacity 0.05
  const t3Css = APP_CSS.slice(
    APP_CSS.indexOf('/* ============ T3 平板竖屏档'),
    APP_CSS.indexOf('T4 预留位')
  );
  assert.match(t3Css, /grid-template-columns:\s*160px minmax\(0,\s*1fr\);/);
  assert.match(t3Css, /\.cv-placeholder\s+\.cv-ph-watermark\s*\{\s*opacity:\s*0\.05;\s*\}/);
  assert.match(t3Css, /\.cv-placeholder\s+\.cv-ph-hint\s*\{[^}]*font-size:\s*10px;[^}]*letter-spacing:\s*-0\.01em;/);

  // 硬门禁：零内联样式 + :root 外裸色严格 17 行
  assert.equal(/\bstyle\s*:|\.style\./.test(APP_JS), false, 'app.js 不得引入任何内联 style');
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
