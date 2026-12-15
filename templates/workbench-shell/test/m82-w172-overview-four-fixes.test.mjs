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

test('W172 总览页 4 条修复：KPI 副标题不截断 / 折线非缩放描边+DOM正圆 / 曝光条10px圆角+2px缝 / 今日排期暖色无撞色', () => {
  const css = stripCssComments(APP_CSS);

  // 1. KPI 卡副标题取消单行省略、允许自然换行 + 768–1199 隐藏右侧箭头
  const kpiSub = css.match(/(?:^|\n)\.px-kpi-sub\s*\{([^}]*)\}/);
  assert.ok(kpiSub, '应存在 .px-kpi-sub 公共规则');
  assert.match(kpiSub[1], /white-space:\s*normal;/);
  assert.match(kpiSub[1], /overflow-wrap:\s*break-word;/);
  assert.equal(kpiSub[1].includes('text-overflow: ellipsis'), false, '.px-kpi-sub 不得再省略号截断口径文字');
  assert.equal(kpiSub[1].includes('white-space: nowrap'), false, '.px-kpi-sub 不得再强制 nowrap');
  assert.match(
    css,
    /@media\s*\(min-width:\s*768px\)\s+and\s+\(max-width:\s*1199px\)\s*\{\s*\.px-kpi-chev\s*\{\s*display:\s*none;\s*\}\s*\}/,
    '768–1199 区间必须隐藏 .px-kpi-chev 为副标题腾出宽度'
  );

  // 2. 趋势折线：non-scaling-stroke + 末端改 DOM .sp-dot（移除 SVG <circle>）
  const vizJs = readFrontendFile('components/viz.js');
  const sparkFn = vizJs.slice(
    vizJs.indexOf('function makeSparkSvg('),
    vizJs.indexOf('export const HERO_TILT')
  );
  assert.match(sparkFn, /'vector-effect':\s*'non-scaling-stroke'/, '折线 path 必须带 vector-effect="non-scaling-stroke"');
  assert.equal(sparkFn.includes("svgEl('circle'"), false, '折线末端不得再使用会被拉伸的 SVG <circle>');
  assert.match(sparkFn, /el\('i',\s*\{\s*class:\s*'sp-dot',\s*'data-y':\s*String\(peak\)/, '折线末端必须渲染独立 DOM .sp-dot');

  const spRule = css.match(/(?:^|\n)\.pc\s+\.sp\s*\{([^}]*)\}/);
  assert.ok(spRule && /position:\s*relative;/.test(spRule[1]), '.pc .sp 必须 position: relative 以定位末端圆点');
  const dotRule = css.match(/\.pc\s+\.sp\s+\.sp-dot\s*\{([^}]*)\}/);
  assert.ok(dotRule, '应存在 .pc .sp .sp-dot 规则');
  assert.match(dotRule[1], /width:\s*6px;/);
  assert.match(dotRule[1], /height:\s*6px;/);
  assert.match(dotRule[1], /border-radius:\s*50%;/);
  for (let y = 4; y <= 22; y += 1) {
    assert.ok(
      css.includes(`.pc .sp .sp-dot[data-y="${y}"]`),
      `.sp-dot 必须覆盖 data-y="${y}" 的纵坐标定位`
    );
  }

  // 3. 曝光占比条：固定 10px 高 + var(--r-pill) 圆角裁剪 + 段间 2px non-scaling-stroke 缝隙
  const mixSvgRule = css.match(/\.px-mix-strip\s+\.seg-svg\s*\{([^}]*)\}/);
  assert.ok(mixSvgRule, '应存在 .px-mix-strip .seg-svg 规则');
  assert.match(mixSvgRule[1], /width:\s*100%;/);
  assert.match(mixSvgRule[1], /height:\s*10px;/);
  assert.match(mixSvgRule[1], /display:\s*block;/);
  assert.match(mixSvgRule[1], /border-radius:\s*var\(--r-pill\);/);
  assert.match(mixSvgRule[1], /overflow:\s*hidden;/);

  const segFn = APP_JS.slice(
    APP_JS.indexOf('function makeSegmentedSvg('),
    APP_JS.indexOf('function makeSparkSvg(')
  );
  assert.match(segFn, /svgEl\('line'[\s\S]*?'stroke-width':\s*'2'[\s\S]*?'vector-effect':\s*'non-scaling-stroke'/, '曝光条段间必须绘制 2px non-scaling-stroke 缝隙');

  // 4. 今日排期卡：有稿暖砖红边、空档暖琥珀底+边+字+点，非今日卡不动
  const todayRule = css.match(/(?:^|\n)\.px-tl-item\.is-today\s*\{([^}]*)\}/);
  assert.ok(todayRule, '应存在 .px-tl-item.is-today 规则');
  assert.equal(todayRule[1].includes('--info-bd-strong'), false, '今日排期卡不得再使用冷灰蓝 --info-bd-strong 边框');
  assert.match(todayRule[1], /border-color:\s*var\(--cta-border\);/);

  const emptyTodayRule = css.match(/\.px-tl-item\.is-today\.is-empty\s*\{([^}]*)\}/);
  assert.ok(emptyTodayRule, '应存在 .px-tl-item.is-today.is-empty 空档今日规则');
  assert.match(emptyTodayRule[1], /background:\s*var\(--warn-bg\);/);
  assert.match(emptyTodayRule[1], /border-color:\s*var\(--tint-amber-bd\);/);
  assert.match(css, /\.px-tl-item\.is-today\.is-empty\s+\.px-tl-date\s*\{\s*color:\s*var\(--warn\);\s*\}/);
  assert.match(css, /\.px-tl-item\.is-today\.is-empty\s+\.px-tl-dot\s*\{\s*background:\s*var\(--warn\);\s*\}/);
  assert.ok(
    APP_JS.includes("'px-tl-item is-today has-works'") && APP_JS.includes("'px-tl-item is-today is-empty'"),
    'JS 必须区分有稿今日卡与空档今日卡类名，且非今日卡保持 px-tl-item'
  );

  // 5. :root 外裸色值严格维持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
