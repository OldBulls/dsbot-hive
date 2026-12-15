import test from 'node:test';
import assert from 'node:assert/strict';

import { readFrontendFile } from './helpers/frontend-sources.mjs';

const APP_CSS = readFrontendFile('app.css');
const OVERVIEW_JS = readFrontendFile('views/overview.js');

test('W253-1: switchHero 两个方向都给 startViewTransition 打 hero-cover-swap type（不再只限横版→竖版）', () => {
  assert.match(OVERVIEW_JS, /vt\.types\.add\('hero-cover-swap'\)/, '切 tab 的 View Transition 需要挂 hero-cover-swap type');
  assert.equal(
    /fromPortrait/.test(OVERVIEW_JS),
    false,
    '不再按方向分流：横→竖、竖→横两个方向都要走同一套 settle 动画（W258）'
  );
});

test('W253-2: hero-cover-swap 停掉默认整框变形，旧封面瞬隐，新封面只从 0.94 轻微回弹到 1', () => {
  assert.match(
    APP_CSS,
    /:active-view-transition-type\(hero-cover-swap\)::view-transition-group\(hero-cover\)\s*\{[^}]*animation:\s*none;/,
    'hero-cover-swap 下必须停掉 ::view-transition-group(hero-cover) 的默认变形'
  );
  assert.match(
    APP_CSS,
    /:active-view-transition-type\(hero-cover-swap\)::view-transition-new\(hero-cover\)\s*\{[^}]*animation:\s*hero-cover-settle/,
    '新封面必须走 hero-cover-settle 动画'
  );
  assert.match(APP_CSS, /@keyframes hero-cover-settle\s*\{[^}]*transform:\s*scale\(0\.94\)/s, '起始 scale 必须收到 0.94');
  const oldRule = APP_CSS.match(
    /:active-view-transition-type\(hero-cover-swap\)::view-transition-old\(hero-cover\)\s*\{([^}]*)\}/
  );
  assert.ok(oldRule, '应有旧封面的规则');
  assert.match(oldRule[1], /animation:\s*none;/, '旧封面不能走任何过渡动画（默认变形会把竖版拉扁成残影）');
  assert.match(oldRule[1], /opacity:\s*0;/, '旧封面应瞬隐，不留一大块残影');
  assert.equal(/hero-cover-fade-out/.test(APP_CSS), false, '旧封面已改瞬隐，不应残留 fade-out 关键帧');
});
