import test from 'node:test';
import assert from 'node:assert/strict';

import {
  readFrontendFile,
  countNonTokenBareColorLines,
} from './helpers/frontend-sources.mjs';

const OVERVIEW_CSS = readFrontendFile('styles/overview.css');
const MOBILE_CSS = readFrontendFile('mobile.css');

test('W246-1: desktop .px-hero and .px-hero.has-stage align-items: start so trim & topbar stay fixed at 0px delta across tabs', () => {
  const heroRule = OVERVIEW_CSS.match(/^\.px-hero\s*\{([^}]*)\}/m);
  assert.ok(heroRule, '应存在基础 .px-hero 规则');
  assert.match(heroRule[1], /align-items:\s*start;/, '.px-hero 必须顶对齐，避免彩色条和顶栏随封面高度上下抖动');

  const stageHeroRule = OVERVIEW_CSS.match(/^\.px-hero\.has-stage\s*\{([^}]*)\}/m);
  assert.ok(stageHeroRule, '应存在 .px-hero.has-stage 规则');
  assert.match(stageHeroRule[1], /align-items:\s*start;/, '.px-hero.has-stage 必须顶对齐，锁定右侧主区起点');

  const stageRule = OVERVIEW_CSS.match(/^\.px-hero-stage\s*\{([^}]*)\}/m);
  assert.ok(stageRule, '应存在 .px-hero-stage 规则');
  assert.match(stageRule[1], /align-items:\s*center;/, '.px-hero-stage 内部应垂直居中矮封面');
});

test('W246-2: >=1200px locks .px-hero-stage and .px-hero-main to unified 380px box while preserving all cover aspect ratios & view-transition', () => {
  const wideStart = OVERVIEW_CSS.indexOf('@media (min-width: 1200px)');
  assert.ok(wideStart > 0, 'overview.css 应含 @media (min-width: 1200px)');
  const wideBlock = OVERVIEW_CSS.slice(wideStart);

  assert.match(
    wideBlock,
    /\.px-hero\.has-stage\s+\.px-hero-stage\s*\{[^}]*min-height:\s*380px;[^}]*align-items:\s*center;[^}]*align-self:\s*center;/,
    '>=1200px .px-hero-stage 必须锁定 min-height: 380px 并垂直居中'
  );
  assert.match(
    wideBlock,
    /\.px-hero\.has-stage\s+\.px-hero-main\s*\{[^}]*min-height:\s*380px;/,
    '>=1200px .px-hero-main 必须锁定同值 min-height: 380px 防止整卡及下方待办跳动'
  );
  assert.match(
    wideBlock,
    /\.px-hero\.has-stage\s+\.px-hero-foot\s*\{[^}]*margin-top:\s*auto;/,
    '>=1200px .px-hero-foot 应贴底锚定'
  );
  assert.match(
    wideBlock,
    /\.px-hero-stage\.is-placeholder\s*\{[^}]*align-items:\s*center;/,
    '>=1200px 占位卡舞台也应垂直居中'
  );

  // 既有封面比例规格与 view-transition 完整保留
  assert.match(OVERVIEW_CSS, /\.px-hero-stage\s+\.cv\.is-portrait-cover\.ar-9x16,[\s\S]*?height:\s*372px;/);
  assert.match(OVERVIEW_CSS, /\.px-hero-stage\s+\.cv\.is-portrait-cover\.ar-3x4,[\s\S]*?width:\s*246px;/);
  assert.match(OVERVIEW_CSS, /\.px-hero-stage\s+\.cv\.is-square-cover\s*\{[^}]*width:\s*268px;/);
  assert.match(OVERVIEW_CSS, /\.px-hero-stage\s+\.cv\.is-landscape-cover\s*\{[^}]*max-width:\s*360px;/);
  assert.match(OVERVIEW_CSS, /view-transition-name:\s*hero-cover;/);
});

test('W246-3: 768-1199px medium PC and <=767px mobile/foldable .m-focus-card eliminate border & title-line height jitter', () => {
  // 中屏 768-1199px（含 1024）
  const midStart = MOBILE_CSS.indexOf('/* 中号断点（平板/小笔记本）');
  assert.ok(midStart > 0);
  const midBlock = MOBILE_CSS.slice(midStart, midStart + 1800);
  assert.match(
    midBlock,
    /\.px-hero-stage\s*\{[^}]*width:\s*152px;[^}]*min-height:\s*244px;[^}]*align-items:\s*center;[^}]*align-self:\s*center;/
  );
  assert.match(midBlock, /\.px-hero\.has-stage\s+\.px-hero-main\s*\{[^}]*min-height:\s*344px;/);

  // 移动端/折叠屏 .m-focus-card：透明 1px 边框占位防 is-red 位移，.m-focus-body 锁定 92px 防 1 行/2 行标题抖动
  const focusCardRule = MOBILE_CSS.match(/\.m-focus-card\s*\{([^}]*)\}/);
  assert.ok(focusCardRule, '应存在 .m-focus-card 规则');
  assert.match(focusCardRule[1], /border:\s*1px solid transparent;/, '.m-focus-card 必须预留 1px 透明描边避免 .is-red 切换位移');

  const focusBodyRule = MOBILE_CSS.match(/\.m-focus-body\s*\{([^}]*)\}/);
  assert.ok(focusBodyRule, '应存在 .m-focus-body 规则');
  assert.match(focusBodyRule[1], /min-height:\s*92px;/, '.m-focus-body 必须锁定 min-height: 92px 容纳 2 行标题防卡片高度抖动');

  // 裸色守恒
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
