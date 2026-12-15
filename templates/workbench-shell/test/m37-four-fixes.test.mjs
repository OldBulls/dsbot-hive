import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { WORK_STATUS_LABELS, COMPLIANCE_LEVEL_LABELS } from '../src/lib/zh-codes.mjs';
import {
  statusLabelOfWork,
  complianceLabelOfWork,
  levelChip,
} from '../public/components/chip.js';
import { isHeroLongTitle, resolveHeroPrimaryCta } from '../public/components/viz.js';
import { splitMultiEntryTitle } from '../public/components/format.js';
import {
  registerPlatformsConfig,
  bucketArClassOfSize,
  coverArClassOfPlatform,
  coverTierClassOfWorkPlatform as coverTierClassOfPlatform,
  coverTierClassOfSize,
} from '../public/components/platforms.js';

import { readAllFrontendJs, readAllFrontendCss } from './helpers/frontend-sources.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLATFORMS_DEFAULT = JSON.parse(
  fs.readFileSync(path.join(REPO_ROOT, 'rules/platforms.default.json'), 'utf8')
);
registerPlatformsConfig({ platforms: PLATFORMS_DEFAULT });

const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();

function loadStatusLabelFn() {
  return statusLabelOfWork;
}

test('A: statusLabelOfWork returns 红灯待修 for active red works and preserves yellow/published/archived', () => {
  const statusLabelOfWork = loadStatusLabelFn();

  for (const st of ['drafting', 'ready', 'awaiting_publish', 'scheduled']) {
    assert.equal(
      statusLabelOfWork({ status: st, compliance_level: 'red', review_archived: false }),
      '红灯待修',
      `red + ${st} must display 红灯待修`
    );
  }
  assert.equal(
    statusLabelOfWork({ status: 'awaiting_publish', compliance_level: 'yellow', review_archived: false }),
    '待人工发布',
    'yellow awaiting_publish keeps 待人工发布'
  );
  assert.equal(
    statusLabelOfWork({ status: 'awaiting_publish', compliance_level: 'green', review_archived: false }),
    '待人工发布',
    'green awaiting_publish keeps 待人工发布'
  );
  assert.equal(
    statusLabelOfWork({ status: 'published', compliance_level: 'red', review_archived: false }),
    WORK_STATUS_LABELS.published,
    'published red work keeps original published label'
  );
  assert.equal(
    statusLabelOfWork({ status: 'restricted', compliance_level: 'red', review_archived: false }),
    WORK_STATUS_LABELS.restricted,
    'restricted red work keeps original restricted label'
  );
  assert.equal(
    statusLabelOfWork({ status: 'awaiting_publish', compliance_level: 'red', review_archived: true }),
    '待人工发布',
    'review_archived red work keeps original status label'
  );

  // 全站不得残留 statusChip(w.status) 调用，首页待人工发布队列必须排除 red
  assert.equal(/statusChip\(\s*w\.status\s*\)/.test(APP_JS), false, 'all work status renders must pass full work object to statusChip(w)');
  const awaitingMatch = APP_JS.match(/const awaitingWorks = works\.filter\([\s\S]*?\);/);
  assert.ok(awaitingMatch, 'awaitingWorks filter must exist');
  assert.ok(
    /compliance_level\s*!==\s*['"]red['"]/.test(awaitingMatch[0]),
    'awaitingWorks must exclude compliance_level === red'
  );
});

test('B: px-hero-title has no line-clamp and mobile hero thumbnail hides overlay tagz', () => {
  const titleBlocks = [...APP_CSS.matchAll(/\.px-hero-title\s*\{([^}]*)\}/g)];
  assert.ok(titleBlocks.length >= 2, 'desktop and mobile .px-hero-title blocks should exist');
  for (const [, body] of titleBlocks) {
    assert.equal(/-webkit-line-clamp\s*:/.test(body), false, '.px-hero-title must not use -webkit-line-clamp');
  }
  assert.match(
    APP_CSS,
    /\.px-hero-stage\s+\.cv\s+\.tagz\s*\{[^}]*display\s*:\s*none\s*;/,
    'mobile 78px hero thumbnail must hide .tagz overlay'
  );
});

test('C: nav-badge-count is absolute positioned, clears stale badges, and never leaks into nav dual labels', () => {
  const badgeBlock = APP_CSS.match(/\.nav-badge-count\s*\{([^}]*)\}/);
  assert.ok(badgeBlock, '.nav-badge-count CSS block must exist');
  assert.match(badgeBlock[1], /position\s*:\s*absolute\s*;/, '.nav-badge-count must be position: absolute');

  const updateFn = APP_JS.match(/function updateOpsNavBadge\([\s\S]*?\n\}/);
  assert.ok(updateFn, 'updateOpsNavBadge must exist');
  assert.ok(
    updateFn[0].includes("querySelectorAll('.nav-badge-count')"),
    'updateOpsNavBadge must remove existing badges before appending'
  );
  assert.ok(updateFn[0].includes("'aria-label'"), 'nav badge must include aria-label');

  const dualFn = APP_JS.match(/function ensureNavDualLabels\([\s\S]*?\n\}/);
  assert.ok(dualFn && dualFn[0].includes('getNavPureLabel('), 'ensureNavDualLabels must extract pure label excluding badge count');
});

test('D: mobile insp-row-actions removes 44px left indent and right-aligns; insp-row-summary uses standard 2-line clamp with ellipsis', () => {
  const mobileActions = APP_CSS.match(/\.insp-row-actions\s*\{[^}]*width\s*:\s*100%[^}]*\}/);
  assert.ok(mobileActions, 'mobile .insp-row-actions block must exist');
  assert.equal(/padding-left\s*:\s*44px/.test(mobileActions[0]), false, 'mobile .insp-row-actions must not have 44px left padding');
  assert.match(mobileActions[0], /padding-left\s*:\s*0\s*;/, 'mobile .insp-row-actions must set padding-left: 0');
  assert.match(mobileActions[0], /justify-content\s*:\s*flex-end\s*;/, 'mobile .insp-row-actions must align right');

  const summaryBlock = APP_CSS.match(/\.insp-row-summary\s*\{([^}]*)\}/);
  assert.ok(summaryBlock, '.insp-row-summary block must exist');
  assert.match(summaryBlock[1], /-webkit-line-clamp\s*:\s*2/, '.insp-row-summary must clamp cleanly at 2 lines');
  assert.match(summaryBlock[1], /text-overflow\s*:\s*ellipsis/, '.insp-row-summary must show ellipsis when clamped');
  assert.equal(/max-height\s*:/.test(summaryBlock[1]), false, '.insp-row-summary must not hard-cut via fixed max-height');
  assert.equal(/white-space\s*:\s*nowrap/.test(summaryBlock[1]), false, '.insp-row-summary must allow wrapping up to 2 lines');
});

test('W97: mobile hero stacks a full-width landscape cover above the copy, keeps 2-col flow, and demotes secondary CTA to text link', () => {
  assert.match(
    APP_CSS,
    /\.px-hero\.has-stage\s*\{\s*grid-template-columns\s*:\s*minmax\(0,\s*1fr\)\s*;\s*gap\s*:\s*14px\s*;/,
    'mobile .px-hero.has-stage must stack the cover above the copy in one column'
  );
  assert.match(
    APP_CSS,
    /\.px-hero-stage\s+\.cv\s*\{[^}]*max-width\s*:\s*100%\s*;/,
    'mobile hero cover must span the full card width'
  );
  assert.match(
    APP_CSS,
    /\.px-flow\s*\{[^}]*grid-template-columns\s*:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/,
    'mobile .px-flow must use compact 2-column grid'
  );
  assert.match(
    APP_CSS,
    /\.px-hero-actions\s+\.px-hero-secondary-link[\s\S]*?background\s*:\s*transparent\s*;/,
    'mobile secondary official-backend action must be demoted to transparent text link'
  );
  assert.ok(APP_JS.includes('px-hero-secondary-link'), 'app.js must tag secondary official-backend link');
});

test('W98: desktop hero enlarges cover to 220-260px, keeps single-row 2-step flow, and aligns desktop/mobile hierarchy', () => {
  const cvMatch = APP_CSS.match(/\.px-hero-stage\s+\.cv\s*\{[^}]*width\s*:\s*(\d+)px\s*;/);
  assert.ok(cvMatch, 'desktop .px-hero-stage .cv width must be declared');
  const cvMax = APP_CSS.match(/\.px-hero-stage\s+\.cv\s*\{[^}]*max-width\s*:\s*(\d+)px\s*;/);
  assert.ok(cvMax, 'desktop hero cover must declare a max width');
  const cvW = Number(cvMax[1]);
  assert.ok(cvW >= 360 && cvW <= 420, `desktop hero cover max width must be in 360-420px (got ${cvW})`);
  assert.match(APP_CSS, /\.px-hero-stage\s+\.cv\s*\{[^}]*aspect-ratio\s*:\s*16 \/ 9\s*;/, 'desktop hero cover must default to a 16:9 landscape frame');

  assert.match(
    APP_CSS,
    /\.px-hero\s*\{[^}]*grid-template-columns\s*:\s*minmax\(0,\s*1fr\)\s*;/,
    'desktop .px-hero without stage must span single full column to avoid empty right gutter'
  );
  assert.match(
    APP_CSS,
    /\.px-hero\.has-stage\s*\{[^}]*grid-template-columns\s*:\s*minmax\(240px,\s*420px\)\s+minmax\(0,\s*1fr\)/,
    'desktop .px-hero.has-stage must put a 240-420px landscape cover on the left and copy on the right'
  );
  assert.match(
    APP_CSS,
    /\.px-flow\s*\{\s*display\s*:\s*grid;\s*grid-template-columns\s*:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)\s*;/,
    'desktop .px-flow (>=1024px) must stay single-row 2-step horizontal grid'
  );
  assert.match(
    APP_CSS,
    /\.px-hero-actions\s+\.px-hero-secondary-link\s*\{[^}]*background\s*:\s*transparent\s*;/,
    'desktop secondary official-backend CTA must be demoted to text link'
  );
  assert.match(
    APP_CSS,
    /\.works-ledger-tw\s+th/,
    'desktop works ledger table must prevent column squeeze wrapping at 1024px'
  );
});

test('W99: idea and archived works never render red/yellow compliance chips anywhere', () => {
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement: (tag) => ({
      tag,
      class: '',
      text: '',
      children: [],
      setAttribute(k, v) { this[k] = v; },
      appendChild(c) { this.children.push(c); },
      addEventListener() {},
      get textContent() { return this.text; },
      set textContent(v) { this.text = v; },
      get className() { return this.class; },
      set className(v) { this.class = v; },
    }),
  };
  try {
    for (const lvl of ['red', 'yellow', 'green', '', null]) {
      assert.equal(complianceLabelOfWork({ status: 'idea', compliance_level: lvl }), '选题期免检');
      const chip = levelChip({ status: 'idea', compliance_level: lvl });
      assert.equal(chip.text, '选题期免检', `idea work with ${lvl} must render 选题期免检`);
      assert.equal(chip.class, 'chip chip-muted', 'idea work compliance chip must be neutral muted');
    }
    const archWrap = levelChip({ status: 'published', compliance_level: 'red', review_archived: true });
    const archChip = archWrap.class === 'chip-inline' ? archWrap.children[0] : archWrap;
    assert.equal(archChip.text, '复盘留档', 'archived red work must render 复盘留档 instead of red chip');
    assert.equal(archChip.class, 'chip chip-muted');

    // 非 idea 未归档作品保持正常分级
    assert.equal(levelChip({ status: 'awaiting_publish', compliance_level: 'yellow' }).text, COMPLIANCE_LEVEL_LABELS.yellow);
    assert.equal(levelChip({ status: 'awaiting_publish', compliance_level: 'green' }).text, COMPLIANCE_LEVEL_LABELS.green);
  } finally {
    globalThis.document = prevDoc;
  }

  // 全站不得残留绕过对象判断的 levelChip(w.compliance_level) 或 levelChip(cur.compliance_level)
  assert.equal(
    /levelChip\(\s*(?:w|cur)\.compliance_level\s*\)/.test(APP_JS),
    false,
    'all work-level compliance renders must pass full work object to levelChip(w)'
  );
});

test('W101: hero decouples site-wide blocker, uses 3-state CTA with zero red for non-red works, 2-step flow, long title sizing, and moves KB status to topbar', () => {
  const INDEX_HTML = fs.readFileSync(path.join(REPO_ROOT, 'public/index.html'), 'utf8');

  // 1. 3-state primary CTA + zero red class for non-red works
  const ctaRedCur = resolveHeroPrimaryCta(
    { status: 'awaiting_publish', compliance_level: 'red', review_archived: false },
    1
  );
  assert.equal(ctaRedCur.text, '修复这篇的红灯 →');
  assert.equal(ctaRedCur.cls, 'btn btn-coral');
  assert.equal(ctaRedCur.isRed, true);

  const ctaGreenCurWithSiteRed = resolveHeroPrimaryCta(
    { status: 'awaiting_publish', compliance_level: 'green', review_archived: false },
    1
  );
  assert.equal(ctaGreenCurWithSiteRed.text, '查看全站红灯 →');
  assert.equal(ctaGreenCurWithSiteRed.cls, 'btn btn-coral');
  assert.equal(ctaGreenCurWithSiteRed.isRed, false);
  assert.equal(APP_JS.includes('btn-hero-neutral'), false, 'hero CTA must fall back to the baseline coral button');

  const ctaIdeaWithSiteRed = resolveHeroPrimaryCta(
    { status: 'idea', compliance_level: 'red', review_archived: false },
    1
  );
  assert.equal(ctaIdeaWithSiteRed.text, '查看全站红灯 →');
  assert.equal(ctaIdeaWithSiteRed.isRed, false);

  const ctaZeroRed = resolveHeroPrimaryCta(
    { status: 'awaiting_publish', compliance_level: 'green', review_archived: false },
    0
  );
  assert.equal(ctaZeroRed.text, '打开素材与预检 →');
  assert.equal(ctaZeroRed.cls, 'btn btn-coral');
  assert.equal(ctaZeroRed.isRed, false);

  // 2. Long title helper (>88 chars -> is-long)
  assert.equal(isHeroLongTitle('短标题测试'), false);
  assert.equal(isHeroLongTitle('中'.repeat(88)), false);
  assert.equal(isHeroLongTitle('中'.repeat(89)), true);
  assert.match(APP_CSS, /\.px-hero-title\.is-long\s*\{[^}]*font-size\s*:\s*21px\s*;/, 'desktop long title must step down to 21px');
  assert.match(APP_CSS, /\.px-hero-title\.is-long\s*\{[^}]*font-size\s*:\s*15px\s*;/, 'mobile long title must step down to 15px');
  for (const [, body] of APP_CSS.matchAll(/\.px-hero-title(?:\.is-long)?\s*\{([^}]*)\}/g)) {
    assert.equal(/-webkit-line-clamp\s*:/.test(body), false, 'hero title and is-long must never use line-clamp');
  }

  // 3. Secondary link demoted to 13px + opacity 0.72 + hover 0.95
  assert.match(
    APP_CSS,
    /\.px-hero-actions\s+\.px-hero-secondary-link\s*\{[^}]*opacity\s*:\s*0\.72\s*;[^}]*font-size\s*:\s*13px\s*;/,
    'secondary link must use 13px and opacity 0.72'
  );
  assert.match(
    APP_CSS,
    /\.px-hero-actions\s+\.px-hero-secondary-link:hover\s*\{[^}]*opacity\s*:\s*0\.95\s*;/,
    'secondary link hover must raise opacity to 0.95'
  );

  // 4. 知识库状态组件已整体移除（程臻：只显示一个状态、没有操作价值）
  const footMatch = APP_JS.match(/el\('div',\s*\{\s*class:\s*'px-hero-foot'\s*\},\s*\[[\s\S]*?\]\)/);
  assert.ok(footMatch, '.px-hero-foot render block must exist');
  assert.equal(footMatch[0].includes('知识库'), false, 'hero footer must not contain 知识库 status');
  assert.equal(INDEX_HTML.includes('id="light-kb"'), false, 'topbar #light-kb must be removed');
  assert.equal(INDEX_HTML.includes('实时知识库'), false, 'public/index.html must not contain 实时知识库');
  assert.equal(APP_JS.includes('updateKbTopStatus'), false, 'public/app.js must not reference updateKbTopStatus');
  assert.equal(APP_CSS.includes('kb-top-status'), false, 'public/app.css must not contain kb-top-status styles');
  assert.equal(INDEX_HTML.includes('知识库实时在线'), false, 'public/index.html must not contain 知识库实时在线');

  // 5. Hero flow keeps only 2 steps (no 下一步) and explicitly labels 全站; done card desaturated
  const flowMatch = APP_JS.match(/el\('div',\s*\{\s*class:\s*'px-flow'\s*\},\s*\[[\s\S]*?\]\s*\),\s*el\('div',\s*\{\s*class:\s*'px-hero-actions'/);
  assert.ok(flowMatch, '.px-flow block must exist in renderOverview');
  const stepCount = (flowMatch[0].match(/class:\s*(?:'px-step |`px-step )/g) || []).length;
  assert.equal(stepCount, 2, 'hero .px-flow must contain exactly 2 steps');
  assert.equal(flowMatch[0].includes('下一步'), false, 'hero .px-flow must not contain duplicate 下一步 step');
  assert.ok(APP_JS.includes("stepBlockLabel = '全站卡点'"), 'site blocker step must explicitly label 全站卡点');
  // 程臻拍板：hero 配色回退到基线版本 —— 状态块回到浅色柔和块，主按钮回到珊瑚色（结构与密度保持大改后版本）
  assert.match(APP_CSS, /\.px-step\.is-done\s*\{[^}]*var\(--tint-sky-bg\)/, 'done step must keep the baseline sky-tint surface');
  assert.match(APP_CSS, /\.px-step\.is-site-scope\.is-clear\s*\{[^}]*var\(--tint-mint-bg\)/, 'clear step must keep the baseline mint-tint surface');
  assert.match(APP_CSS, /\.px-step\.is-site-scope\.is-site-warn\s*\{[^}]*var\(--tint-amber-bg\)/, 'warn step must keep the baseline amber-tint surface');
  assert.match(
    APP_CSS,
    /\.px-hero\s*\{[^}]*radial-gradient\(50% 70% at 12% 100%, rgba\(204,\s*70,\s*60,\s*0\.12\)/,
    'hero base background must keep the baseline warm-red radial glow'
  );
  assert.match(
    APP_CSS,
    /\.px-hero-trim\s*\{[^}]*linear-gradient\(90deg, var\(--cta\) 0 34%, var\(--highlight-yellow\) 34% 68%, var\(--info\) 68% 100%\)/,
    'hero trim must keep the baseline red-amber-blue gradient'
  );
});

test('W103/W126 P1-4: vm-privacy-seg uses single-row scrollable 999px pill and no column/wrapping container uses 999px pill radius', () => {
  // 1. Mobile (<=679px) .vm-privacy-seg stays single-row horizontal scrollable 999px pill (no 3-row edge stacking)
  const mobileMediaMatch = APP_CSS.match(
    /\.vm-privacy-seg\s*\{([^}]*flex-direction\s*:\s*row[^}]*)\}\s*\.vm-privacy-seg\s+button\s*\{([^}]*)\}/
  );
  assert.ok(mobileMediaMatch, 'mobile <=679px single-row .vm-privacy-seg and .vm-privacy-seg button rules must exist');
  const [, mobileSegBody, mobileBtnBody] = mobileMediaMatch;
  assert.match(mobileSegBody, /flex-wrap\s*:\s*nowrap\s*;/, 'mobile .vm-privacy-seg must stay single-row nowrap');
  assert.match(mobileSegBody, /overflow-x\s*:\s*auto\s*;/, 'mobile .vm-privacy-seg must scroll horizontally when needed');
  assert.match(mobileSegBody, /border-radius\s*:\s*(?:999px|var\(--r-pill\))\s*;/, 'mobile .vm-privacy-seg uses pill radius');
  assert.match(mobileBtnBody, /border-radius\s*:\s*(?:999px|var\(--r-pill\))\s*;/, 'mobile .vm-privacy-seg button uses pill radius');
  assert.match(mobileBtnBody, /min-height\s*:\s*36px\s*;/, 'mobile .vm-privacy-seg button keeps >=36px touch target');

  // 2. Base .vm-privacy-seg uses single-row nowrap pill syntax
  const baseSegMatch = APP_CSS.match(/\.vm-privacy-seg\s*\{([^}]*overflow-x\s*:\s*auto[^}]*)\}/);
  assert.ok(baseSegMatch, 'base .vm-privacy-seg rule must exist');
  assert.match(baseSegMatch[1], /flex-wrap\s*:\s*nowrap\s*;/, 'base .vm-privacy-seg must stay single-row nowrap');
  assert.match(baseSegMatch[1], /border-radius\s*:\s*(?:999px|var\(--r-pill\))\s*;/, 'base .vm-privacy-seg uses pill radius');

  // 3. .cal-pill (76px tall flex-direction: column calendar day cell) must not use 999px
  const calPillMatch = APP_CSS.match(/\.cal-pill\s*\{([^}]*)\}/);
  assert.ok(calPillMatch, '.cal-pill rule must exist');
  assert.equal(/border-radius\s*:\s*(?:999px|var\(--r-pill\))/.test(calPillMatch[1]), false, '.cal-pill column card must never use 999px');
  assert.match(calPillMatch[1], /border-radius\s*:\s*(?:12|14|18)px\s*;/, '.cal-pill must use compact card radius (12/14/18px)');

  // 4. Global anti-regression scan: NO single CSS rule block with flex-direction: column or flex-wrap: wrap may declare border-radius: 999px / --r-pill
  const ruleBlocks = [...APP_CSS.matchAll(/([^{}@]+)\{([^{}]+)\}/g)];
  const offenders = [];
  for (const [, rawSel, body] of ruleBlocks) {
    const hasPill = /border-radius\s*:\s*(?:999px|var\(--r-pill\))/.test(body);
    if (!hasPill) continue;
    const isMultiRow = /flex-direction\s*:\s*column|flex-wrap\s*:\s*wrap/.test(body);
    if (isMultiRow) {
      offenders.push(rawSel.trim().replace(/\s+/g, ' '));
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `vertical/wrapping containers must never use border-radius: 999px (found: ${offenders.join(', ')})`
  );
});

test('W104: covers use real aspect-ratio buckets (zero crop) and WeChat multi-entry titles split into blocks', () => {
  // 1) 真实封面尺寸 → 比例桶（抖音 9:16 / B站与知乎 16:9 / 视频号 6:7 / 公众号 2.35:1 / 小红书 3:4）
  assert.equal(bucketArClassOfSize(1080, 1920), 'ar-9x16');
  assert.equal(bucketArClassOfSize(1920, 1080), 'ar-16x9');
  assert.equal(bucketArClassOfSize(1080, 608), 'ar-16x9');
  assert.equal(bucketArClassOfSize(1080, 1260), 'ar-6x7');
  assert.equal(bucketArClassOfSize(900, 383), 'ar-235x1');
  assert.equal(bucketArClassOfSize(1242, 1660), 'ar-3x4');
  assert.equal(bucketArClassOfSize(900, 900), 'ar-1x1');
  assert.equal(bucketArClassOfSize(0, 0), null);
  assert.equal(coverArClassOfPlatform('douyin'), 'ar-9x16');
  assert.equal(coverArClassOfPlatform('wechat_mp'), 'ar-235x1');

  // 2) 容器按桶套 aspect-ratio，图片一律 contain（绝不用 cover 再裁主体）
  for (const [cls, ratio] of [
    ['ar-9x16', '9 / 16'],
    ['ar-3x4', '3 / 4'],
    ['ar-6x7', '6 / 7'],
    ['ar-1x1', '1 / 1'],
    ['ar-16x9', '16 / 9'],
    ['ar-235x1', '2.35 / 1'],
  ]) {
    const re = new RegExp(`\\.poster-media\\.${cls}\\s*\\{[^}]*aspect-ratio\\s*:\\s*${ratio.replace('/', '\\/')}\\s*;`);
    assert.match(APP_CSS, re, `.poster-media.${cls} must declare aspect-ratio: ${ratio}`);
  }
  const posterImg = APP_CSS.match(/\.poster-img\s*\{([^}]*)\}/);
  assert.ok(posterImg, '.poster-img block must exist');
  assert.match(posterImg[1], /object-fit\s*:\s*contain\s*;/, '.poster-img must contain instead of cropping');
  assert.equal(/object-fit\s*:\s*cover/.test(posterImg[1]), false, '.poster-img must never fall back to cover');
  assert.match(APP_CSS, /\.px-hero-stage\s+\.cv\s+\.cv-img\s*\{[^}]*object-fit\s*:\s*contain\s*;/, 'hero cover must contain');
  assert.match(APP_CSS, /\.px-hero-stage\s+\.cv\s+\.cv-bg\s*\{[^}]*filter\s*:\s*blur\(/, 'hero letterbox must be filled by blurred backdrop');
  assert.match(APP_CSS, /\.wall\s*\{[^}]*display\s*:\s*grid\s*;[^}]*grid-template-columns\s*:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)\s*;/, 'poster wall must be a 3-column grid masonry container');
  assert.match(APP_CSS, /\.wall-col\s*\{[^}]*display\s*:\s*flex\s*;[^}]*flex-direction\s*:\s*column\s*;/, 'each masonry column must stack cards via flex column');
  assert.match(APP_CSS, /@media\s*\(max-width:\s*679px\)[\s\S]*?\.wall\s*\{[^}]*grid-template-columns\s*:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)\s*;/, 'mobile poster wall must remain 2 columns');
  assert.ok(APP_JS.includes('syncCoverArClass(mediaNode, coverImg)'), 'poster wall must correct container ratio after image load');

  // 3) 公众号多条目标题拆分：头条主标题 + 次条降一档带小标签，超过 2 条折成 + 另 N 条
  const two = splitMultiEntryTitle('头条：199 的课被 9.9 倒卖 / 次条：256G 资料别硬翻');
  assert.equal(two.length, 2);
  assert.equal(two[0].label, '头条');
  assert.equal(two[1].text, '256G 资料别硬翻');
  assert.equal(splitMultiEntryTitle('MCP该怎么用？（知乎问题 1907530092617367610）'), null);
  assert.equal(splitMultiEntryTitle('单条目普通标题'), null);
  const three = splitMultiEntryTitle('头条：A / 次条：B / 三条：C');
  assert.equal(three.length, 3);

  assert.ok(APP_JS.includes('px-hero-entries'), 'hero must render multi-entry title blocks');
  assert.ok(APP_JS.includes('heroTitleEntries') && APP_JS.includes('is-multi-entry'), 'hero must tag multi-entry works');
  assert.match(APP_CSS, /\.px-hero-entries\s*\{[^}]*gap\s*:\s*8px\s*;/, 'entries must be spaced 8px');
  // 头条：主标题最多 3 行（标题允许省略号，不是正文）
  assert.match(
    APP_CSS,
    /\.px-hero-title\.is-entry-main\s*\{[^}]*-webkit-line-clamp\s*:\s*3\s*;/,
    'lead entry title must clamp to 3 lines'
  );
  // 次条：紧凑单行列表 + 小徽标 + 发丝线，最多 4 行并给出折叠提示
  assert.match(APP_CSS, /\.px-hero-sub-list\s*\{[^}]*list-style\s*:\s*none\s*;/, 'sub entries must render as a compact list');
  assert.match(APP_CSS, /\.px-hero-sub-item\s*\{[^}]*border-top\s*:\s*1px solid/, 'sub entries must be separated by hairline rules');
  assert.match(APP_CSS, /\.px-hero-sub-text\s*\{[^}]*white-space\s*:\s*nowrap\s*;/, 'sub entry titles must stay on one line');
  assert.match(APP_CSS, /\.px-hero-sub-text\s*\{[^}]*text-overflow\s*:\s*ellipsis\s*;/, 'overlong sub entry titles use ellipsis');
  assert.ok(APP_JS.includes('`次条 ${idx + 1}`'), 'sub entries must carry the 次条 N badge');
  assert.ok(APP_JS.includes('const MAX_SUB_ROWS = 4;'), 'sub entry list must cap at 4 rows');
  assert.ok(APP_JS.includes('篇次条'), 'overflow sub entries must collapse into 另有 N 篇次条');
  assert.match(APP_JS, /另有 \$\{subCount - MAX_SUB_ROWS\} 篇次条/, 'overflow hint must report the hidden sub-entry count');
  assert.ok(APP_JS.includes('今日 1 头条 · ${subCount} 次条'), 'multi-article works must show the 头条/次条 capsule stat');
  // 标签区横排
  assert.match(APP_CSS, /\.px-hero-tags\s*\{[^}]*flex-wrap\s*:\s*wrap\s*;/, 'hero tags must flow horizontally and wrap');
  assert.match(APP_CSS, /\.px-hero-tags\s*\{[^}]*gap\s*:\s*6px 8px\s*;/, 'hero tags must use 6-8px gaps');
  assert.ok(APP_JS.includes("class: 'px-hero-tags'") && APP_JS.includes("class: 'px-hero-views'"), 'hero must split tags row from the views line');
});

test('W105: pagination lands on the list anchor with instant scroll after the new DOM is in place', () => {
  const fn = APP_JS.match(/function scrollAnchorIntoView\(target\)\s*\{[\s\S]*?\n\}/);
  assert.ok(fn, 'scrollAnchorIntoView must exist');
  assert.match(fn[0], /behavior: 'auto'/, 'anchor scroll must be instant so a following re-render cannot cancel it');
  assert.match(fn[0], /stickyHeadOffset\(\)/, 'anchor scroll must subtract the sticky header height');
  assert.match(fn[0], /scroller\.scrollTop = /, 'anchor scroll must also handle inner scroll containers (mobile panes)');
  assert.match(
    APP_JS,
    /onChange: \(\{ page, pageSize, scrollTarget \}\) => \{/,
    'pager must hand the anchor back to the caller instead of scrolling pre-render DOM'
  );
});

test('W106: hero tab switch rebuilds the cover tier on the first paint (no default frame flash)', () => {
  // 首帧就按平台映射定档（有竖版封面优先走竖版，无封面也同步带上朝向档以防占位切真图跳动）：hero 类在渲染时同步带上朝向档
  assert.match(
    APP_JS,
    /if \(cur && !heroCoverPathOfWork\(cur\)\) heroClasses\.push\('is-no-cover', heroCoverTierClassOfWork\(cur\)\);\s*\n\s*else if \(cur\) heroClasses\.push\(heroCoverTierClassOfWork\(cur\)\);/,
    'hero must carry the cover tier class on the first render pass'
  );
  assert.match(
    APP_JS,
    /class: `cv \$\{heroCoverArClassOfWork\(work\)\} \$\{heroCoverTierClassOfWork\(work\)\}`/,
    'cover node must carry both the ratio bucket and the tier class before the image loads'
  );

  // 切 tab 走 View Transitions，不支持时有降级；减少动效直接即时切换
  assert.match(APP_JS, /function switchHero\(|const switchHero = \(idx\) =>/, 'switchHero must exist');
  assert.match(APP_JS, /document\.startViewTransition\(apply\)/, 'tab switch must use View Transitions when available');
  assert.match(APP_JS, /prefers-reduced-motion: reduce/, 'tab switch must honour reduced motion');
  assert.match(APP_JS, /const prevRect = prevCover \? prevCover\.getBoundingClientRect\(\) : null;/, 'fallback must measure the old cover rect before re-render (FLIP first step)');
  assert.match(APP_JS, /nextCover\.animate\(\s*\[/, 'fallback must animate the inverted transform back to identity via WAAPI');
  assert.match(APP_JS, /translate\(\$\{dx\.toFixed\(1\)\}px, \$\{dy\.toFixed\(1\)\}px\) scale\(/, 'FLIP must compose translate + scale only (no layout properties)');

  // 三档判定与平台映射：抖音/小红书=竖，视频号=竖(6:7)，B站/知乎=横，公众号=横
  assert.equal(coverTierClassOfPlatform('douyin'), 'is-portrait-cover');
  assert.equal(coverTierClassOfPlatform('xhs_video'), 'is-portrait-cover');
  assert.equal(coverTierClassOfPlatform('channels'), 'is-portrait-cover');
  assert.equal(coverTierClassOfPlatform('bilibili'), 'is-landscape-cover');
  assert.equal(coverTierClassOfPlatform('zhihu_answer'), 'is-landscape-cover');
  assert.equal(coverTierClassOfPlatform('wechat_mp'), 'is-landscape-cover');
  assert.equal(coverTierClassOfSize(1080, 1920), 'is-portrait-cover');
  assert.equal(coverTierClassOfSize(1080, 1260), 'is-portrait-cover');
  assert.equal(coverTierClassOfSize(900, 900), 'is-square-cover');
  assert.equal(coverTierClassOfSize(1920, 1080), 'is-landscape-cover');
  assert.equal(coverTierClassOfSize(900, 383), 'is-landscape-cover');

  // 手机端只收敛竖版，横版/方形仍满宽
  assert.match(APP_CSS, /\.px-hero-stage \.cv\.is-portrait-cover\.ar-6x7\s*\{[^}]*height:\s*min\(220px,\s*55vw\)/, 'mobile 6:7 cover must be height-capped');
  assert.match(APP_CSS, /\.px-hero-stage \.cv\.is-portrait-cover\.ar-9x16[\s\S]{0,160}height:\s*min\(220px,\s*45vw\)/, 'mobile 9:16 cover must be height-capped');
  assert.match(APP_CSS, /\.px-hero-stage \.cv,\s*\n\s*\.px-hero-stage \.cv\.is-landscape-cover,\s*\n\s*\.px-hero-stage \.cv\.is-square-cover\s*\{[^}]*width:\s*100%/, 'mobile landscape/square covers stay full width');
});

test('W107: hero cover tilt follows the whole hero block with Maitian-matched angles', () => {
  const from = APP_JS.indexOf('const HERO_TILT');
  const to = APP_JS.indexOf('function makeHeroEntryBlocks');
  assert.ok(from > 0 && to > from, 'hero tilt block must exist');
  const fn = [APP_JS.slice(from, to)];
  // 监听挂在 hero 容器上（不是封面本身），这是「灵敏」的关键
  assert.match(fn[0], /const hero = cvNode\.closest\('\.px-hero'\)/, 'tilt must attach to the hero container');
  assert.match(fn[0], /hero\.addEventListener\('pointermove'/, 'pointermove must be bound on the hero container');
  // 角度对齐麦田：左右 ±11°（总幅 22）、上下 ±7°（总幅 14）
  assert.match(fn[0], /maxX:\s*7/);
  assert.match(fn[0], /maxY:\s*11/);
  assert.match(fn[0], /HERO_TILT\.maxY/, 'horizontal range must use the 22deg total amplitude');
  assert.match(fn[0], /HERO_TILT\.maxX/, 'vertical range must use the 14deg total amplitude');
  // 用 WAAPI 从「当前姿态」补间到目标姿态，等价 CSS transition（零内联样式）
  assert.match(fn[0], /getComputedStyle\(cvNode\)\.transform/, 'tilt must start from the currently rendered transform');
  assert.match(fn[0], /duration: HERO_TILT\.ms/, 'tilt must use the 500ms chase duration');
  assert.match(fn[0], /easing: HERO_TILT\.ease/, 'tilt must use the Maitian easing curve');
  assert.match(fn[0], /pointerleave/, 'leaving the hero must ease back to the base pose');
  // 触屏与减少动效不绑定
  assert.match(fn[0], /prefers-reduced-motion: reduce/, 'reduced motion must disable the tilt');
  assert.match(fn[0], /pointer: fine/, 'touch devices must not bind the tilt');
  // 与麦田一致的 .5s 缓动
  assert.match(APP_CSS, /\.px-hero-stage \.cv \{[^}]*transition:\s*transform 0\.5s cubic-bezier\(0\.2, 0\.8, 0\.2, 1\)/, 'cover transition must match Maitian (.5s ease-out-quint)');
});

test('W108: vision handshake re-runs automatically whenever the effective model changes', () => {
  const from = APP_JS.indexOf('const handshakeAutoKey =');
  assert.ok(from > 0, 'handshakeAutoKey must exist');
  const block = APP_JS.slice(from, from + 900);
  assert.match(block, /localStorage\.getItem\('vm-handshake-model'\) !== handshakeAutoKey/, 'handshake must compare against the last verified model');
  assert.match(block, /localStorage\.setItem\('vm-handshake-model', handshakeAutoKey\)/, 'verified model must be persisted for the next comparison');
  assert.match(block, /queueMicrotask\(\(\) => \{/, 'auto re-verification must not block rendering');
  assert.match(
    block,
    /triggerRepair\('recheck',\s*null,\s*null,\s*\{\s*auto:\s*true\s*\}\)/,
    'auto re-verification must reuse the dependency recheck with auto: true'
  );
  // 切换模型/模式成功后同样自动重验
  assert.match(
    APP_JS,
    /const handshakeKey = `\$\{targetMode\}:\$\{targetBackendId \|\| ''\}`;[\s\S]{0,320}localStorage\.setItem\('vm-handshake-model', handshakeKey\);[\s\S]{0,140}triggerRepair\('recheck',\s*null,\s*null,\s*\{\s*auto:\s*true\s*\}\);/,
    'a successful switch must immediately re-run the vision handshake with auto: true'
  );
  // 维护类入口的状态提示与禁用逻辑存在（loading 态）
  assert.match(APP_JS, /const switchBusy = Boolean\(state\.videoSwitching\);/, 'maintenance actions must share the switching busy state');
  assert.match(APP_JS, /class: 'vm-switch-status', role: 'status'/, 'long-running maintenance must show a live status line');
});

test('W109: 识图握手改为自动重验，常驻状态卡移除，仅失败时提示', () => {
  const from = APP_JS.indexOf('// 识图握手：模型/模式一变就自动重验');
  const to = APP_JS.indexOf('// M2.5: 3-in-1 Spot Deep Watch bar');
  assert.ok(from > 0 && to > from, 'handshake block must exist');
  const block = APP_JS.slice(from, to);
  // 2026-12-13 程臻定：不再常驻四态卡，只在「失败」时提示，避免页面常驻一块告警
  assert.match(block, /if \(isAdmin && handshakeState === 'failed'\)/, 'card renders only when verification failed');
  assert.ok(!/verifying: \{ title:/.test(block), '常驻四态文案应已删除');
  assert.match(block, /handshake\.reason_zh/, 'failed state must surface the human-readable reason');
  assert.match(block, /state\.handshakeLocal = 'verifying'/, 'retry must optimistically flip to verifying');
  assert.match(block, /triggerRepair\('recheck'\)/, 'retry must reuse the dependency recheck');
});

test('W110: no-cover hero keeps a framed placeholder card (not bare text)', () => {
  assert.match(APP_JS, /class: 'cv-ph-texture', 'aria-hidden': 'true'/, 'placeholder must include a texture layer');
  assert.match(APP_JS, /class: 'cv-ph-mark'/, 'placeholder must show a framed platform mark');
  assert.match(APP_JS, /class: 'cv-ph-watermark', 'aria-hidden': 'true'/, 'placeholder must carry a low-opacity watermark');
  assert.match(APP_JS, /本条未上传封面/, 'placeholder must state that no cover was uploaded');
  assert.match(APP_JS, /可在素材里补挂封面/, 'in-production placeholder must hint how to fix it');
  // 文案按状态三分支：选题中 / 在产待发 / 已上线
  assert.match(APP_JS, /if \(status === 'idea'\) return \{ head: '尚未生产封面素材', hint: '选题阶段 · 封面待成片后生成' \};/, 'idea works must not be told to upload a cover');
  assert.match(APP_JS, /hint: '可在素材里补挂封面'/, 'in-production works must be told they can add the cover');
  assert.match(APP_JS, /head: '本条未上传封面', hint: '该条上线时未上传封面'/, 'published works must state the fact instead of instructing');

  const card = APP_CSS.match(/\.cv-placeholder\s*\{([^}]*position:\s*relative[^}]*)\}/);
  assert.ok(card, '.cv-placeholder rule must exist');
  assert.match(card[1], /height:\s*180px\s*;/, 'desktop placeholder card must be 180px tall');
  assert.match(card[1], /border:\s*1px solid/, 'placeholder must have a visible boundary');
  assert.match(card[1], /background:/, 'placeholder must paint a dark gradient surface');
  assert.match(APP_CSS, /\.cv-ph-texture\s*\{[^}]*repeating-linear-gradient/, 'placeholder texture must be a CSS-only stripe');
  assert.match(APP_CSS, /\.cv-ph-watermark\s*\{[^}]*opacity:\s*0\.07\s*;/, 'watermark must be very faint');

  // 手机端满宽 132px，虚线框已去掉（W186 手机断点统一收束至 ≤679px）
  const mobile = APP_CSS.match(/@media \(max-width: 679px\) \{\s*\.px-hero\.has-stage,[\s\S]*?\.cv-placeholder\s*\{([^}]*)\}/);
  assert.ok(mobile, 'mobile placeholder override must exist');
  assert.match(mobile[1], /height:\s*132px\s*;/, 'mobile placeholder must be 132px tall');
  assert.equal(/dashed/.test(mobile[1]), false, 'mobile placeholder must not use a dashed border');

  // 海报墙文字卡共用同一套细纹语言
  assert.match(APP_CSS, /\.poster-media\.is-text-card\s*\{[^}]*repeating-linear-gradient/, 'poster fallback must share the placeholder texture language');
});

test('W111: switching a strategy shows an inline spinner, disables the group, and announces progress', () => {
  assert.match(APP_JS, /videoSwitchingTarget: ''/, 'switching target must be tracked');
  assert.match(APP_JS, /state\.videoSwitchingTarget = opts\.target \|\| '';/, 'picking an option must record which one is switching');
  assert.match(APP_JS, /state\.videoSwitchingTarget = '';/, 'the marker must be cleared when the switch settles');
  assert.match(APP_JS, /class: 'vm-opt-spinner'/, 'the clicked option must render an inline spinner');
  assert.match(APP_JS, /正在切换…/, 'the clicked option must say 正在切换…');
  assert.match(APP_JS, /'aria-busy': switchBusy \? 'true' : 'false'/, 'the option group must expose aria-busy');
  assert.match(APP_CSS, /\.vm-opt-spinner\s*\{[^}]*animation:\s*vmOptSpin/, 'spinner must animate');
  assert.match(APP_CSS, /@media \(prefers-reduced-motion: reduce\) \{\s*\n\s*\.vm-opt-spinner,/, 'reduced motion must freeze the spinner');
});

test('W112/W225: mobile outbound links open a three-choice guide (including zhihu) while desktop opens directly', () => {
  const famById = Object.fromEntries(PLATFORMS_DEFAULT.families.map((f) => [f.id, f]));
  for (const [key, scheme] of [
    ['wechat_mp', 'wx50a3272e1669f0c0://'],
    ['channels', 'weixin://'],
    ['douyin', 'snssdk1128://'],
    ['xiaohongshu', 'xhsdiscover://'],
    ['bilibili', 'bilibili://'],
    ['zhihu', 'zhihu://'],
  ]) {
    assert.ok(famById[key]?.deeplink, `rules/platforms.default.json deeplink must cover ${key}`);
    const dl = famById[key].deeplink;
    const primary = dl.chain ? dl.chain[0].scheme : dl.scheme;
    assert.equal(primary, scheme, `rules/platforms.default.json deeplink for ${key} must use ${scheme}`);
  }
  assert.match(APP_JS, /function openExternalLink\(url, platformKey = null\)/, 'unified external link opener must exist');
  assert.match(APP_JS, /if \(!isMobileViewport\(\) \|\| !getDeeplinkMeta\(key\)\) \{/, 'desktop must open directly while all configured mobile platforms enter guide');
  assert.match(APP_JS, /function openExternalGuide\(url, platformKey\)/, 'mobile guide sheet must exist');
  assert.ok(APP_JS.includes('复制链接，发到电脑上打开') && APP_JS.includes('仍然打开网页'), 'guide must offer copy + open-anyway');
  assert.match(APP_JS, /class: 'ext-guide', 'aria-labelledby': 'ext-guide-title'/, 'guide must be a labelled dialog');
  assert.match(APP_JS, /dlg\.addEventListener\('cancel'/, 'guide must close on Esc');
  assert.match(APP_JS, /if \(ev\.target === dlg\) close\(\);/, 'guide must close on backdrop tap');
  assert.match(APP_JS, /function installExternalLinkGuard\(\)/, 'external links must be intercepted on mobile only');
  assert.match(APP_CSS, /dialog\.ext-guide\s*\{[^}]*inset:\s*auto 0 0 0/, 'guide must dock to the bottom on mobile');
  assert.match(APP_CSS, /@media \(prefers-reduced-motion: reduce\) \{\s*\n\s*\.ext-guide-body \{ animation: none; \}/, 'reduced motion must disable the sheet animation');
});

test('W113/W132: bottom toast uses TOAST_COPY, caps at 2 lines with ellipsis, and auto-dismisses', () => {
  assert.match(APP_JS, /const TOAST_COPY = \{/, 'toast copy must live in one map');
  assert.match(APP_JS, /'链接已复制，可在电脑上打开': '链接已复制'/, 'long copy must be shortened');
  assert.match(APP_JS, /'依赖重新检测完成': '检测完成'/, 'recheck copy must be shortened');
  assert.match(APP_JS, /setTimeout\(\(\) => hideToast\(\), 2400\)/, 'toast auto-dismisses after 2.4s');
  assert.match(APP_JS, /t\.onclick = \(ev\) => \{[\s\S]*?hideToast\(\)/, 'tapping the toast closes it');
  assert.match(APP_JS, /class: 'toast-ico'/, 'toast must render a leading status icon');

  const css = APP_CSS.match(/\.toast\s*\{([^}]*)\}/);
  assert.ok(css, '.toast rule must exist');
  assert.match(css[1], /white-space:\s*normal\s*;/, 'W132: toast allows wrapping up to 2 lines instead of hard clipping');
  assert.match(css[1], /border-radius:\s*16px\s*;/, 'W132: 2-line toast uses 16px radius');
  assert.match(css[1], /max-width:\s*min\(92vw,\s*480px\)\s*;/, 'toast must cap its width');
  const txtCss = APP_CSS.match(/\.toast-text\s*\{([^}]*)\}/);
  assert.ok(txtCss, '.toast-text rule must exist');
  assert.match(txtCss[1], /-webkit-line-clamp:\s*2/, 'toast text must clamp to 2 lines');
  assert.match(txtCss[1], /text-overflow:\s*ellipsis/, 'toast text must end with ellipsis on overflow');
  assert.match(APP_CSS, /@media \(prefers-reduced-motion: reduce\) \{\s*\n\s*\.toast \{ animation: none; \}/, 'reduced motion must drop the toast animation');
});

test('W114: WeChat guide names 公众号助手, and deep links fall back after 2s', () => {
  const platRaw = fs.readFileSync(path.join(REPO_ROOT, 'rules/platforms.default.json'), 'utf8');
  const famById = Object.fromEntries(PLATFORMS_DEFAULT.families.map((f) => [f.id, f]));
  assert.equal(famById.wechat_mp.deeplink.app, '公众号助手', 'the WeChat app must be called 公众号助手');
  assert.equal(platRaw.includes('订阅号助手'), false, 'the wrong app name must be gone');
  assert.equal(APP_JS.includes('订阅号助手'), false, 'the wrong app name must be gone');
  assert.match(APP_JS, /function tryDeepLink\(scheme, fallbackUrl\)/, 'deep link helper must exist');
  assert.match(APP_JS, /window\.setTimeout\(\(\) => \{[\s\S]{0,220}window\.open\(fallbackUrl/, 'deep link must fall back after 2s');
  assert.equal(famById.bilibili.deeplink.scheme, 'bilibili://', 'Bilibili must use the official scheme');
  assert.equal(famById.bilibili.deeplink.fallback, 'https://app.bilibili.com/', 'Bilibili must ship a fallback link');
  assert.ok(String(famById.bilibili.deeplink.path || '').includes('B站 App → 我的 → 创作中心'), 'Bilibili in-app path must be spelled out');
});

test('W116: 这是什么 help buttons use one HELP_COPY map and a dialog with close paths', () => {
  assert.match(APP_JS, /const HELP_COPY = \{/, 'help copy must live in one map');
  for (const key of ['worksKpis', 'automationPanel', 'editLock', 'reviewArchive', 'heroStatus']) {
    assert.ok(APP_JS.includes(`${key}: {`), `HELP_COPY must cover ${key}`);
  }
  assert.match(APP_JS, /function openHelpDialog\(key/, 'help dialog opener must exist');
  assert.match(APP_JS, /class: 'help-dialog', 'aria-labelledby': 'help-title'/, 'help must be a labelled dialog');
  assert.match(APP_JS, /lastHelpTrigger\.focus\(\)/, 'closing the help must return focus to the trigger');
  assert.match(APP_JS, /dlg\.addEventListener\('cancel'/, 'help must close on Esc');
  assert.match(APP_JS, /if \(ev\.target === dlg\) close\(\);/, 'help must close on backdrop tap');
  assert.ok(APP_JS.includes('知道了'), 'help dialog only has a 知道了 button');
  // 四个挂载点
  assert.match(APP_JS, /helpButton\('worksKpis'/, 'works KPI row must expose the help button');
  assert.match(APP_JS, /helpButton\('automationPanel'/, 'automation panel must expose the help button');
  assert.match(APP_JS, /helpButton\('reviewArchive'/, 'review archive chip must expose the help button');
  assert.match(APP_JS, /helpButton\('editLock'/, 'edit-lock chip must expose the help button');
  assert.match(APP_JS, /'heroStatus'/, 'hero status card must wire the help key');
  assert.match(APP_CSS, /dialog\.help-dialog\s*\{/, 'help dialog must be styled');
  assert.match(APP_CSS, /@media \(max-width: 679px\) \{\s*\n\s*dialog\.help-dialog/, 'mobile help must become a bottom sheet');
});

test('W119: work detail sheet demotes manual actions into a collapsed 更多操作 block', () => {
  assert.match(APP_JS, /const moreActions = \[\];/, 'detail sheet must collect secondary actions separately');
  assert.equal((APP_JS.match(/moreActions\.push\(/g) || []).length, 3, 'retro / move-back / archive belong in moreActions');
  assert.match(APP_JS, /class: 'work-more-actions mb-12'/, 'more actions must render inside a collapsible block');
  assert.match(APP_JS, /el\('summary', \{ class: 'work-more-summary' \}/, 'the block must be a <details> with summary');
  assert.match(APP_JS, /text: '更多操作'/, 'summary label must read 更多操作');
  assert.match(APP_JS, /已自动归档 · 查看原因/, 'archived works get a read-only status action');
  assert.match(APP_JS, /已回流知识库 · 查看复盘卡/, 'synced works get a read-only status action');
  assert.match(APP_CSS, /\.work-more-actions\s*\{/, 'collapsed block must be styled');
  assert.match(APP_CSS, /\.work-more-actions\[open\] \.work-more-summary/, 'expanded state must be styled');
});

test('W120: 已过审锁窗 / 复盘留档 chips open the shared help copy', () => {
  assert.match(APP_JS, /helpButton\('editLock'/, 'edit-lock chip must open the help dialog');
  assert.match(APP_JS, /helpButton\('reviewArchive'/, 'review archive chip must open the help dialog');
  // 复用同一份 HELP_COPY，不新写一套
  assert.match(APP_JS, /editLock: \{[\s\S]{0,80}title: '「已过审锁窗」是什么意思'/, 'editLock copy must live in HELP_COPY');
  assert.match(APP_JS, /reviewArchive: \{[\s\S]{0,80}title: '「复盘留档」是什么'/, 'reviewArchive copy must live in HELP_COPY');
});

test('W121: 说明 pills read 说明 ? and the help icon trails the number, never between label and count', () => {
  assert.match(APP_JS, /text: '说明 \?'/, 'compliance legend must read 说明 ?');
  assert.equal(APP_JS.includes("text: '? 说明'"), false, 'the old ? 说明 order must be gone');
  // 计数胶囊：label → 数字（W142 起 worksKpis 问号按钮已独立移至 page-head 头部右侧，不再混在「全部」胶囊内）
  const tabs = APP_JS.slice(APP_JS.indexOf('tabsDef.map'), APP_JS.indexOf('const items = buckets'));
  const order = [
    tabs.indexOf('label,'),
    tabs.indexOf('text: String(buckets[k].length)'),
  ];
  assert.ok(order[0] >= 0 && order[0] < order[1], 'count badge must come after label');
  assert.equal(tabs.includes("helpButton('worksKpis'"), false, 'worksKpis help icon must live in page-head rather than inside triage-tab');
  // 调度面板：标题 → 间隔胶囊 → 问号
  const autoHead = APP_JS.slice(APP_JS.indexOf("class: 'vm-auto-head'"), APP_JS.indexOf("class: 'vm-auto-grid'"));
  const headOrder = [
    autoHead.indexOf('自动化调度'),
    autoHead.indexOf('vm-auto-badge'),
    autoHead.indexOf("helpButton('automationPanel'"),
  ];
  assert.ok(headOrder[0] < headOrder[1] && headOrder[1] < headOrder[2], 'help icon must follow the interval pill');
});
