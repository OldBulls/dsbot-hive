import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import { selectHeroWorks } from '../src/api/overview.mjs';
import { bindHorizontalScrollFade } from '../public/components/api.js';
import { ulid } from '../src/lib/ulid.mjs';
import { todayShanghai, parseShanghaiDateTime, addDays } from '../src/lib/time.mjs';

import { readAllFrontendJs, readAllFrontendCss, readFrontendFile, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();

test('W227-1: selectHeroWorks caps at 12, filters to today+ready pool, and enforces tier order (ready/awaiting/scheduled -> today published/restricted -> today idea/drafting)', () => {
  const today = '2026-12-15';
  const todayPubTs = parseShanghaiDateTime(today, '10:30');
  const oldPubTs = parseShanghaiDateTime('2026-12-14', '20:00');
  const works = [
    // 已归档（必须排除）
    { id: 'arch_1', status: 'published', compliance_level: 'red', plan_date: today, published_at: todayPubTs, updated_at: 9999, review_archived: 1 },
    { id: 'arch_2', status: 'ready', compliance_level: 'green', plan_date: today, updated_at: 100, review_archived: 1 },
    // 非今日已上线与非今日选题（W241 必须排除）
    { id: 'pub_yesterday', status: 'published', compliance_level: 'green', plan_date: '2026-12-14', published_at: oldPubTs, updated_at: 800, review_archived: 0 },
    { id: 'idea_future', status: 'idea', compliance_level: 'green', plan_date: '2026-12-18', updated_at: 300, review_archived: 0 },
    { id: 'drafting_od', status: 'drafting', compliance_level: 'green', plan_date: '2026-12-13', updated_at: 200, review_archived: 0 },
    // Tier 2: 今日选题/制作中（plan_date === today）
    { id: 'draft_today_red', status: 'drafting', compliance_level: 'red', plan_date: today, updated_at: 100, review_archived: 0 },
    { id: 'idea_today_1', status: 'idea', compliance_level: 'green', plan_date: today, updated_at: 500, review_archived: 0 },
    { id: 'idea_today_2', status: 'idea', compliance_level: 'green', plan_date: today, updated_at: 400, review_archived: 0 },
    { id: 'idea_today_3', status: 'idea', compliance_level: 'green', plan_date: today, updated_at: 300, review_archived: 0 },
    { id: 'idea_today_4', status: 'idea', compliance_level: 'green', plan_date: today, updated_at: 200, review_archived: 0 },
    // Tier 1: 今日已上线（published / restricted，published_at 落今天）
    { id: 'pub_today_1', status: 'published', compliance_level: 'green', plan_date: today, published_at: todayPubTs, updated_at: 500, review_archived: 0 },
    { id: 'pub_today_2', status: 'published', compliance_level: 'green', plan_date: today, published_at: todayPubTs, updated_at: 400, review_archived: 0 },
    { id: 'pub_today_3', status: 'published', compliance_level: 'green', plan_date: today, published_at: todayPubTs, updated_at: 300, review_archived: 0 },
    { id: 'pub_today_4', status: 'published', compliance_level: 'green', plan_date: today, published_at: todayPubTs, updated_at: 200, review_archived: 0 },
    { id: 'rest_today', status: 'restricted', compliance_level: 'yellow', plan_date: '2026-12-14', published_at: todayPubTs, updated_at: 900, review_archived: 0 },
    // Tier 0: 待人工发布（不限日期，红灯 > 逾期 > plan_date 升序）
    { id: 'ready_future', status: 'ready', compliance_level: 'green', plan_date: '2026-12-17', updated_at: 400, review_archived: 0 },
    { id: 'sched_today', status: 'scheduled', compliance_level: 'green', plan_date: today, scheduled_at: 1000, updated_at: 400, review_archived: 0 },
    { id: 'await_od', status: 'awaiting_publish', compliance_level: 'green', plan_date: '2026-12-13', updated_at: 400, review_archived: 0 },
    { id: 'ready_red', status: 'ready', compliance_level: 'red', plan_date: '2026-12-19', updated_at: 100, review_archived: 0 },
  ];

  const picked = selectHeroWorks(works, undefined, today);
  assert.equal(picked.length, 12, '14 条符合今日/待发口径的作品应截断为上限 12 条');
  assert.deepEqual(
    picked.map((w) => w.id),
    [
      // 0 待人工发布：红灯 > 逾期 > plan_date 升序
      'ready_red',
      'await_od',
      'sched_today',
      'ready_future',
      // 1 今日已上线：plan_date 降序 -> updated_at 降序
      'pub_today_1',
      'pub_today_2',
      'pub_today_3',
      'pub_today_4',
      'rest_today',
      // 2 今日选题/制作中：红灯优先 -> updated_at 降序（截断到 12 条）
      'draft_today_red',
      'idea_today_1',
      'idea_today_2',
    ]
  );
  // 排除项绝不混入
  const allEligible = selectHeroWorks(works, 20, today);
  assert.equal(allEligible.length, 14);
  for (const excluded of ['arch_1', 'arch_2', 'pub_yesterday', 'idea_future', 'drafting_od']) {
    assert.equal(allEligible.some((w) => w.id === excluded), false, `${excluded} 不得进入今日 Hero 池`);
  }
});

test('W227-2: GET /api/overview returns up to 12 today/pending hero_work_ids in exact tier order and excludes old/archived works', async () => {
  const env = await createTestEnv();
  try {
    const { app, port, keys } = env;
    const admin = await loginRole(port, keys.adminKey);
    const now = Date.now();
    const today = todayShanghai(now);
    const yesterday = addDays(today, -1);
    const tomorrow = addDays(today, 1);
    const dayAfter = addDays(today, 2);
    const threeDaysAgo = addDays(today, -3);
    const todayPubAt = parseShanghaiDateTime(today, '09:30');
    const oldPubAt = parseShanghaiDateTime(yesterday, '18:00');
    const ins = app.ctx.db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, compliance_level, plan_date, published_at, review_archived, version, created_by, created_at, updated_at)
       VALUES (?, ?, ?, 'C', ?, ?, ?, ?, ?, ?, 1, 'test', ?, ?)`
    );

    const rows = [
      // 应排除：已归档、昨日已上线、昨日过期制作中
      { id: `wk_${ulid()}`, tag: 'arch', plat: 'douyin', status: 'published', level: 'green', date: today, pubAt: todayPubAt, arch: 1, upd: now },
      { id: `wk_${ulid()}`, tag: 'pub_old', plat: 'channels', status: 'published', level: 'green', date: yesterday, pubAt: oldPubAt, arch: 0, upd: now },
      { id: `wk_${ulid()}`, tag: 'draft_old', plat: 'bilibili', status: 'drafting', level: 'green', date: yesterday, pubAt: null, arch: 0, upd: now },
      // 应入选（8 条）：3 待发 + 3 今日已上线 + 2 今日选题/制作中
      { id: `wk_${ulid()}`, tag: 'idea_today', plat: 'zhihu_article', status: 'idea', level: 'green', date: today, pubAt: null, arch: 0, upd: now - 2000 },
      { id: `wk_${ulid()}`, tag: 'draft_today', plat: 'bilibili', status: 'drafting', level: 'green', date: today, pubAt: null, arch: 0, upd: now - 1000 },
      { id: `wk_${ulid()}`, tag: 'pub_today_1', plat: 'wechat_mp', status: 'published', level: 'green', date: today, pubAt: todayPubAt, arch: 0, upd: now - 500 },
      { id: `wk_${ulid()}`, tag: 'pub_today_2', plat: 'channels', status: 'published', level: 'green', date: today, pubAt: todayPubAt, arch: 0, upd: now - 1500 },
      { id: `wk_${ulid()}`, tag: 'pub_today_3', plat: 'douyin', status: 'restricted', level: 'yellow', date: yesterday, pubAt: todayPubAt, arch: 0, upd: now },
      { id: `wk_${ulid()}`, tag: 'ready', plat: 'xhs_note', status: 'ready', level: 'green', date: tomorrow, pubAt: null, arch: 0, upd: now },
      { id: `wk_${ulid()}`, tag: 'await_od', plat: 'xhs_video', status: 'awaiting_publish', level: 'green', date: threeDaysAgo, pubAt: null, arch: 0, upd: now },
      { id: `wk_${ulid()}`, tag: 'red', plat: 'douyin', status: 'awaiting_publish', level: 'red', date: dayAfter, pubAt: null, arch: 0, upd: now },
    ];
    for (const r of rows) {
      ins.run(r.id, `ext:${r.tag}`, r.plat, `作品-${r.tag}`, r.status, r.level, r.date, r.pubAt, r.arch, now, r.upd);
    }

    const ov = await httpRequest({ port, path: '/api/overview', headers: { Cookie: admin.cookie } });
    assert.equal(ov.status, 200);
    assert.equal(ov.json.hero_work_ids.length, 8, '8 条今日/待发作品应全部进入 hero_work_ids，3 条旧文/归档应排除');

    const tagById = new Map(rows.map((r) => [r.id, r.tag]));
    assert.deepEqual(
      ov.json.hero_work_ids.map((id) => tagById.get(id)),
      ['red', 'await_od', 'ready', 'pub_today_1', 'pub_today_2', 'pub_today_3', 'draft_today', 'idea_today']
    );
  } finally {
    await env.cleanup();
  }
});

test('W227-3: frontend removes .slice(0, 4), desktop .ctabs scrolls horizontally with 26px fade, and bindHorizontalScrollFade toggles overflow/mid/end', () => {
  // 1. 前端已移除 heroPool .slice(0, 4)，改用最多 12 条
  const heroSectionStart = APP_JS.indexOf('let heroPool = [];');
  const heroSectionEnd = APP_JS.indexOf('if (state.heroIdx >= heroPool.length)', heroSectionStart);
  assert.ok(heroSectionStart > 0 && heroSectionEnd > heroSectionStart);
  const heroSection = APP_JS.slice(heroSectionStart, heroSectionEnd);
  assert.equal(heroSection.includes('.slice(0, 4)'), false, '前端 heroPool 不得再截断为 4 条');
  assert.ok(heroSection.includes('.slice(0, 12)'), '前端兜底池应与后端一致最多 12 条');

  // 2. CSS .ctabs 具备横滑、26px 右缘渐隐、滚动状态类与靠右对齐
  const ctabsRule = APP_CSS.match(/^\.ctabs\s*\{([^}]*)\}/m);
  assert.ok(ctabsRule, '应存在基础 .ctabs 规则');
  assert.match(ctabsRule[1], /flex-wrap:\s*nowrap;/);
  assert.match(ctabsRule[1], /overflow-x:\s*auto;/);
  assert.match(ctabsRule[1], /scrollbar-width:\s*none;/);
  assert.match(ctabsRule[1], /justify-content:\s*safe flex-end;/);
  assert.ok(ctabsRule[1].includes('calc(100% - 26px), transparent 100%'), '.ctabs 必须包含 26px 右缘渐隐');
  assert.match(APP_CSS, /^\.ctabs\.is-overflow\s*\{[^}]*padding-right:\s*28px;/m);
  assert.match(APP_CSS, /^\.ctabs\.is-scroll-mid\s*\{[^}]*mask-image:\s*linear-gradient\(/m);
  assert.match(APP_CSS, /^\.ctabs\.is-scroll-end\s*\{[^}]*var\(--m-mask-solid\)\s*100%\)/m);
  assert.match(APP_CSS, /^\.ctabs\.is-no-overflow\s*\{[^}]*mask-image:\s*none;/m);

  // 3. 直接实测 components/api.js 导出的 bindHorizontalScrollFade 状态机（4 条不溢出 vs 8 条溢出/中段/滑到底）
  const rafQueue = [];
  const prevRaf = globalThis.requestAnimationFrame;
  const prevGcs = globalThis.getComputedStyle;
  globalThis.requestAnimationFrame = (cb) => rafQueue.push(cb);
  globalThis.getComputedStyle = (el) => ({ paddingRight: el.classList.contains('is-overflow') ? '28px' : '0px' });
  try {
    function makeTrack({ clientWidth, contentWidth }) {
      const classes = new Set(['ctabs', 'on-dark']);
      const listeners = {};
      const track = {
        clientWidth,
        scrollLeft: 0,
        get scrollWidth() {
          return contentWidth + (classes.has('is-overflow') ? 28 : 0);
        },
        classList: {
          contains: (c) => classes.has(c),
          add: (...cs) => cs.forEach((c) => classes.add(c)),
          remove: (...cs) => cs.forEach((c) => classes.delete(c)),
          toggle: (c, force) => (force ? classes.add(c) : classes.delete(c)),
        },
        addEventListener(ev, fn) {
          listeners[ev] = fn;
        },
        querySelector() {
          return null;
        },
        emitScroll() {
          listeners.scroll?.();
        },
      };
      return track;
    }

    // 仅 4 条不溢出 → is-no-overflow（无遮罩、无滚动条）
    const track4 = makeTrack({ clientWidth: 500, contentWidth: 360 });
    bindHorizontalScrollFade(track4);
    while (rafQueue.length) rafQueue.shift()();
    assert.equal(track4.classList.contains('is-no-overflow'), true, '4 条不溢出时应标记 is-no-overflow');
    assert.equal(track4.classList.contains('is-overflow'), false);

    // 8 条溢出 → 起点有 is-overflow（右缘 26px 渐隐）→ 中段 is-scroll-mid → 滑到底 is-scroll-end（右缘渐隐消失）
    const track8 = makeTrack({ clientWidth: 500, contentWidth: 820 });
    bindHorizontalScrollFade(track8);
    while (rafQueue.length) rafQueue.shift()();
    assert.equal(track8.classList.contains('is-no-overflow'), false);
    assert.equal(track8.classList.contains('is-overflow'), true);
    assert.equal(track8.classList.contains('is-scroll-mid'), false);
    assert.equal(track8.classList.contains('is-scroll-end'), false);

    track8.scrollLeft = 150;
    track8.emitScroll();
    assert.equal(track8.classList.contains('is-scroll-mid'), true);
    assert.equal(track8.classList.contains('is-scroll-end'), false);

    track8.scrollLeft = track8.scrollWidth - track8.clientWidth;
    track8.emitScroll();
    assert.equal(track8.classList.contains('is-scroll-mid'), false);
    assert.equal(track8.classList.contains('is-scroll-end'), true, '滑到底必须标记 is-scroll-end 消除右缘渐隐');
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.getComputedStyle = prevGcs;
  }

  // 4. 静态红线：零内联 style、:root 外裸色守恒 17
  assert.equal(/\bstyle\s*:|\.style\./.test(APP_JS), false);
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
