import test from 'node:test';
import assert from 'node:assert/strict';

import { readFrontendFile } from './helpers/frontend-sources.mjs';

const APP_CSS = readFrontendFile('app.css');
const OVERVIEW_JS = readFrontendFile('views/overview.js');

test('W253-1: switchHero 只在「横版 → 竖版」时给 startViewTransition 打 hero-cover-swap type', () => {
  assert.match(OVERVIEW_JS, /vt\.types\.add\('hero-cover-swap'\)/, '切 tab 的 View Transition 需要挂 hero-cover-swap type');
  assert.match(OVERVIEW_JS, /const fromPortrait = heroCoverTierClassOfWork\(heroPool\[state\.heroIdx\]\) === 'is-portrait-cover'/, '必须按旧封面的 tier 判方向');
  assert.match(OVERVIEW_JS, /const toPortrait = heroCoverTierClassOfWork\(heroPool\[idx\]\) === 'is-portrait-cover'/, '必须按新封面的 tier 判方向');
  assert.match(OVERVIEW_JS, /!fromPortrait && toPortrait\)\s*\{\s*\n\s*vt\.types\.add\('hero-cover-swap'\)/, '只有横版→竖版才挂 type；竖版→横版沿用浏览器默认变形');
});

test('W253-2: hero-cover-swap 停掉默认整框变形，新封面只从 0.94 轻微回弹到 1', () => {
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
  assert.match(
    APP_CSS,
    /:active-view-transition-type\(hero-cover-swap\)::view-transition-old\(hero-cover\)\s*\{[^}]*hero-cover-fade-out/,
    '旧封面应快速淡出'
  );
});
