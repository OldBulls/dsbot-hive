import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  registerPlatformsConfig,
  heroCoverArClassOfWork,
  heroCoverTierClassOfWork,
  syncCoverArClass,
} from '../public/components/platforms.js';
import {
  readAllFrontendJs,
  readFrontendFile,
  countNonTokenBareColorLines,
} from './helpers/frontend-sources.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLATFORMS_DEFAULT = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'rules/platforms.default.json'), 'utf8')
);
registerPlatformsConfig({ platforms: PLATFORMS_DEFAULT });

function makeMockEl(initialClasses = [], { heroAncestor = null } = {}) {
  const classes = new Set(initialClasses);
  const node = {
    _heroAncestor: heroAncestor,
    classList: {
      toggle(cls, force) {
        if (force) classes.add(cls);
        else classes.delete(cls);
        return classes.has(cls);
      },
      contains(cls) {
        return classes.has(cls);
      },
    },
    closest(sel) {
      if (sel === '.px-hero') return node._heroAncestor;
      return null;
    },
    get className() {
      return [...classes].join(' ');
    },
  };
  return node;
}

function makeMockImg({ src, complete = false, naturalWidth = 0, naturalHeight = 0 } = {}) {
  const listeners = new Map();
  return {
    src,
    complete,
    naturalWidth,
    naturalHeight,
    getAttribute(attr) {
      return attr === 'src' ? src : null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    triggerLoad(w, h) {
      this.complete = true;
      this.naturalWidth = w;
      this.naturalHeight = h;
      for (const fn of listeners.get('load') || []) fn();
    },
  };
}

test('W251-1: syncCoverArClass keeps hero tier class locked to cv tier on cached hits, detached mounts, and repeated switches', async () => {
  // 场景 A：缓存命中（img.complete=true），且初始因错误的 cover_portrait_path 标成了 portrait → 必须同步改正 hero 和 cv
  const heroA = makeMockEl(['px-hero', 'has-stage', 'is-portrait-cover']);
  const cvA = makeMockEl(['cv', 'ar-3x4', 'is-portrait-cover'], { heroAncestor: heroA });
  const imgA = makeMockImg({
    src: '/api/assets/test-w251-cached-landscape.png',
    complete: true,
    naturalWidth: 1200,
    naturalHeight: 675,
  });

  syncCoverArClass(cvA, imgA, heroA);
  assert.equal(cvA.classList.contains('ar-16x9'), true, 'cv 应同步为 ar-16x9');
  assert.equal(cvA.classList.contains('is-landscape-cover'), true, 'cv 应同步为 is-landscape-cover');
  assert.equal(cvA.classList.contains('is-portrait-cover'), false, 'cv 不得残留 is-portrait-cover');
  assert.equal(heroA.classList.contains('is-landscape-cover'), true, '缓存命中时 hero 必须同步切换为 is-landscape-cover');
  assert.equal(heroA.classList.contains('is-portrait-cover'), false, '缓存命中时 hero 不得残留 is-portrait-cover');

  // 场景 B：未传 heroEl 且调用时还未挂进 .px-hero（脱离 DOM）→ 挂载后微任务自动补齐 hero
  const heroB = makeMockEl(['px-hero', 'has-stage', 'is-portrait-cover']);
  const cvB = makeMockEl(['cv', 'ar-3x4', 'is-portrait-cover'], { heroAncestor: null });
  const imgB = makeMockImg({
    src: '/api/assets/test-w251-detached-landscape.png',
    complete: true,
    naturalWidth: 1200,
    naturalHeight: 675,
  });
  syncCoverArClass(cvB, imgB);
  cvB._heroAncestor = heroB;
  await Promise.resolve();
  assert.equal(heroB.classList.contains('is-landscape-cover'), true, '脱离调用后挂载进 .px-hero 应自动补齐 hero tier');
  assert.equal(heroB.classList.contains('is-portrait-cover'), false);

  // 场景 C：磁盘缓存切换瞬间（img.complete 暂时 false），借助已测尺寸缓存立即可见同步，无首帧误缩
  const heroC = makeMockEl(['px-hero', 'has-stage', 'is-portrait-cover']);
  const cvC = makeMockEl(['cv', 'ar-3x4', 'is-portrait-cover'], { heroAncestor: heroC });
  const imgC = makeMockImg({
    src: '/api/assets/test-w251-cached-landscape.png',
    complete: false,
    naturalWidth: 0,
    naturalHeight: 0,
  });
  syncCoverArClass(cvC, imgC, heroC);
  assert.equal(heroC.classList.contains('is-landscape-cover'), true, '二次切回即使 img.complete 暂为 false 也应按已测缓存立即对齐 hero');
  assert.equal(cvC.classList.contains('ar-16x9'), true);
  assert.equal(cvC.classList.contains('is-landscape-cover'), true);

  // 场景 D：首次未缓存异步加载完成后，hero 和 cv 同步切为竖版
  const heroD = makeMockEl(['px-hero', 'has-stage', 'is-landscape-cover']);
  const cvD = makeMockEl(['cv', 'ar-16x9', 'is-landscape-cover'], { heroAncestor: heroD });
  const imgD = makeMockImg({
    src: '/api/assets/test-w251-async-portrait.png',
    complete: false,
    naturalWidth: 0,
    naturalHeight: 0,
  });
  syncCoverArClass(cvD, imgD, heroD);
  imgD.triggerLoad(900, 1200);
  assert.equal(cvD.classList.contains('ar-3x4'), true);
  assert.equal(cvD.classList.contains('is-portrait-cover'), true);
  assert.equal(heroD.classList.contains('is-portrait-cover'), true);
  assert.equal(heroD.classList.contains('is-landscape-cover'), false);
});

test('W251-2: same-path cover_portrait_path does not force portrait on landscape platforms, while distinct portrait cover still works', () => {
  // 真实线上数据形态：知乎文章 cover_portrait_path 与 cover_path 指向同一张横版图
  const zhihuSame = {
    platform: 'zhihu_article',
    cover_path: '视觉海报/2026-12-16/zhihu-01-cover.png',
    cover_portrait_path: '视觉海报/2026-12-16/zhihu-01-cover.png',
  };
  assert.equal(heroCoverArClassOfWork(zhihuSame), 'ar-16x9');
  assert.equal(heroCoverTierClassOfWork(zhihuSame), 'is-landscape-cover');

  // 小红书同路径仍是竖版平台默认 3:4
  const xhsSame = {
    platform: 'xhs_note',
    cover_path: '视觉海报/2026-12-16/xhs-01-cover-3x4.png',
    cover_portrait_path: '视觉海报/2026-12-16/xhs-01-cover-3x4.png',
  };
  assert.equal(heroCoverArClassOfWork(xhsSame), 'ar-3x4');
  assert.equal(heroCoverTierClassOfWork(xhsSame), 'is-portrait-cover');

  // 公众号双封面（独立竖版图）：依然优先竖版 3:4
  const wxDual = {
    platform: 'wechat_mp',
    cover_path: '视觉海报/2026-12-16/wx-wide.png',
    cover_portrait_path: '视觉海报/2026-12-16/wx-portrait.png',
  };
  assert.equal(heroCoverArClassOfWork(wxDual), 'ar-3x4');
  assert.equal(heroCoverTierClassOfWork(wxDual), 'is-portrait-cover');
});

test('W251-3: overview.js invokes syncCoverArClass after heroSection assembly with heroSection reference and keeps all redlines', () => {
  const ovJs = readFrontendFile('views/overview.js');
  const heroCreateIdx = ovJs.indexOf("const heroSection = el('section'");
  const syncCallIdx = ovJs.indexOf('syncCoverArClass(cvNode, cvImg, heroSection)');
  assert.ok(heroCreateIdx > 0, 'heroSection 组装语句必须存在');
  assert.ok(syncCallIdx > heroCreateIdx, 'syncCoverArClass 必须在 heroSection 组装之后调用并传入 heroSection');

  const allJs = readAllFrontendJs();
  assert.equal(/\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b/.test(allJs), false);
  assert.equal(/\.style\.|\bstyle\s*=/.test(allJs), false);
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
