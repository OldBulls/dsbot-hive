import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import { selectHeroWorks, isHeroEligibleWork, publishedDateShanghai } from '../src/api/overview.mjs';
import { todayShanghai, parseShanghaiDateTime, addDays } from '../src/lib/time.mjs';
import { ulid } from '../src/lib/ulid.mjs';
import { registerPlatformsConfig, makeBrandLogo } from '../public/components/platforms.js';
import { calcHorizontalTabScrollLeft, scrollActiveTabIntoView, bindHorizontalScrollFade } from '../public/components/api.js';
import { readFrontendFile, readAllFrontendJs, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function withMockDocument(fn) {
  const prevDoc = globalThis.document;
  function makeNode(tag, ns = null) {
    return {
      tagName: tag,
      namespaceURI: ns,
      attrs: {},
      children: [],
      textContent: '',
      setAttribute(k, v) {
        this.attrs[k] = String(v);
      },
      appendChild(c) {
        this.children.push(c);
        return c;
      },
      addEventListener() {},
    };
  }
  globalThis.document = {
    createElement: (tag) => makeNode(tag),
    createElementNS: (ns, tag) => makeNode(tag, ns),
    createTextNode: (t) => ({ nodeType: 3, textContent: String(t) }),
  };
  try {
    return fn();
  } finally {
    globalThis.document = prevDoc;
  }
}

test('W241-1: 全部 6 个平台家族图标与默认兜底均为矢量路径（无 glyph <text>，知乎/小红书采用官方矢量 logo）', () => {
  const cfgPath = path.join(ROOT, 'rules', 'platforms.default.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  const families = cfg.families || [];
  assert.equal(families.length, 6, '应有 6 个默认平台家族');

  for (const fam of families) {
    assert.ok(fam.icon && typeof fam.icon === 'object', `${fam.id} 必须定义 icon`);
    assert.equal(fam.icon.glyph || null, null, `${fam.id} 不得使用 glyph 文字图标`);
    assert.ok(
      (typeof fam.icon.d === 'string' && fam.icon.d.length > 20) ||
        (typeof fam.icon.stroke === 'string' && fam.icon.stroke.length > 20),
      `${fam.id} 必须提供矢量 d 或 stroke`
    );
  }

  const zhihu = families.find((f) => f.id === 'zhihu');
  assert.ok(typeof zhihu.icon.d === 'string' && zhihu.icon.d.startsWith('M5.721 0') && zhihu.icon.d.length > 500, '知乎应使用 Simple Icons 官方矢量路径');

  const xhs = families.find((f) => f.id === 'xiaohongshu');
  assert.ok(typeof xhs.icon.d === 'string' && xhs.icon.d.length > 2000, '小红书应保持官方矢量字标路径');

  // 实测 makeBrandLogo：所有 6 家族 + 未知兜底 + 无图标新家族均渲染 <path>，严禁渲染 <text>
  registerPlatformsConfig({
    platforms: {
      families: [
        ...families,
        { id: 'custom_no_icon', label: '测试新平台', colorSlot: 2, members: ['custom_no_icon'] },
      ],
      variants: cfg.variants || [],
    },
  });

  withMockDocument(() => {
    for (const id of [...families.map((f) => f.id), 'custom_no_icon', 'unknown_plat']) {
      const node = makeBrandLogo(id, 'md');
      const svg = node.children[0];
      assert.equal(svg.tagName, 'svg');
      assert.equal(svg.children.length, 1);
      assert.equal(svg.children[0].tagName, 'path', `${id} 必须渲染矢量 <path> 而非 <text>`);
      assert.ok(svg.children[0].attrs.d && svg.children[0].attrs.d.length > 20);
    }
  });
});

test('W241-2: selectHeroWorks 严格按今日+待发布过滤、排除历史已上线与非今日选题、全空时返回空数组且前端不兜底塞回旧文', async () => {
  const today = '2026-12-15';

  // 跨 UTC 日界线测试：2026-12-14T16:30:00Z 是上海 2026-12-15 00:30
  assert.equal(publishedDateShanghai('2026-12-14T16:30:00Z'), '2026-12-15');
  assert.equal(publishedDateShanghai('2026-12-14T15:30:00Z'), '2026-12-14');
  assert.equal(publishedDateShanghai(Math.floor(parseShanghaiDateTime(today, '11:00') / 1000)), today);
  assert.equal(publishedDateShanghai(null), null);

  const todayTs = parseShanghaiDateTime(today, '10:00');
  const yesterdayTs = parseShanghaiDateTime('2026-12-14', '21:00');

  // 1. 逐项判定 isHeroEligibleWork
  assert.equal(isHeroEligibleWork({ status: 'ready', plan_date: '2026-12-16', review_archived: 0 }, today), true, '明日待发布必须保留');
  assert.equal(isHeroEligibleWork({ status: 'awaiting_publish', plan_date: '2026-12-12', review_archived: 0 }, today), true, '逾期待发布必须保留');
  assert.equal(isHeroEligibleWork({ status: 'scheduled', plan_date: '2026-12-18', review_archived: 0 }, today), true, '定时发布必须保留');
  assert.equal(isHeroEligibleWork({ status: 'idea', plan_date: today, review_archived: 0 }, today), true, '今日选题保留');
  assert.equal(isHeroEligibleWork({ status: 'drafting', plan_date: today, review_archived: 0 }, today), true, '今日制作中保留');
  assert.equal(isHeroEligibleWork({ status: 'published', plan_date: '2026-12-14', published_at: todayTs, review_archived: 0 }, today), true, '昨日计划今天补发上线保留');
  assert.equal(isHeroEligibleWork({ status: 'restricted', plan_date: today, published_at: todayTs, review_archived: 0 }, today), true, '今日受限上线保留');
  assert.equal(isHeroEligibleWork({ status: 'published', plan_date: today, published_at: null, review_archived: 0 }, today), true, '无 published_at 回退 plan_date=today');

  assert.equal(isHeroEligibleWork({ status: 'published', plan_date: '2026-12-14', published_at: yesterdayTs, review_archived: 0 }, today), false, '昨日已上线排除');
  assert.equal(isHeroEligibleWork({ status: 'published', plan_date: today, published_at: yesterdayTs, review_archived: 0 }, today), false, '昨日提前发布排除');
  assert.equal(isHeroEligibleWork({ status: 'idea', plan_date: '2026-12-14', review_archived: 0 }, today), false, '过期选题排除');
  assert.equal(isHeroEligibleWork({ status: 'drafting', plan_date: '2026-12-16', review_archived: 0 }, today), false, '未来制作中排除');
  assert.equal(isHeroEligibleWork({ status: 'ready', plan_date: today, review_archived: 1 }, today), false, '已归档排除');

  // 2. 全历史旧文 → 返回 []
  const onlyOld = [
    { id: 'old1', status: 'published', plan_date: '2026-12-14', published_at: yesterdayTs, review_archived: 0 },
    { id: 'old2', status: 'published', plan_date: '2026-12-13', published_at: yesterdayTs - 86400_000, review_archived: 0 },
    { id: 'old3', status: 'idea', plan_date: '2026-12-12', review_archived: 0 },
  ];
  assert.deepEqual(selectHeroWorks(onlyOld, 12, today), []);

  // 3. 集成验证：空今日数据时 /api/overview 返回 hero_work_ids: []
  const env = await createTestEnv();
  try {
    const { app, port, keys } = env;
    const admin = await loginRole(port, keys.adminKey);
    const now = Date.now();
    const yesterday = addDays(todayShanghai(now), -1);
    const yPubAt = parseShanghaiDateTime(yesterday, '16:00');
    app.ctx.db
      .prepare(
        `INSERT INTO works(id, ext_key, platform, line, title, status, compliance_level, plan_date, published_at, review_archived, version, created_by, created_at, updated_at)
         VALUES (?, ?, 'xhs_note', 'C', '旧已上线作品', 'published', 'green', ?, ?, 0, 1, 'test', ?, ?)`
      )
      .run(`wk_${ulid()}`, 'ext:old_live', yesterday, yPubAt, now, now);

    const ov = await httpRequest({ port, path: '/api/overview', headers: { Cookie: admin.cookie } });
    assert.equal(ov.status, 200);
    assert.deepEqual(ov.json.hero_work_ids, [], '全为往日已上线作品时 hero_work_ids 必须为空数组');
  } finally {
    await env.cleanup();
  }

  // 4. 前端契约：直接信任后端 Array.isArray(ov.hero_work_ids)，空数组时显示今日空态而非兜底塞回全库旧文
  const ovJs = readFrontendFile('views/overview.js');
  assert.ok(ovJs.includes('if (Array.isArray(ov.hero_work_ids)) {'), '前端必须信任后端返回的空 hero_work_ids 数组');
  assert.equal(ovJs.includes('if (!heroPool.length) {'), false, '禁止在 hero_work_ids 为空时再把全库 works 塞回 heroPool');
  assert.ok(ovJs.includes('今日暂无待发或已上线作品'), '应包含桌面与移动空态主标题');
  assert.ok(ovJs.includes('今日清空'), '移动端空态缩略图不得再显示待出封面');
});

test('W241-3: 胶囊自动居中滚动算法（前/中/尾/遮罩边/ResizeObserver）与 switchHero 同步居中防闪回 0', () => {
  // 构造 12 枚胶囊的模拟横滑轨：每枚宽 100px + gap 10px，总宽 1310px，容器可视宽 400px
  const makeMockTrack = ({ clientWidth, tabCount, activeIndex }) => {
    const classes = new Set(['ctabs', 'on-dark']);
    const listeners = {};
    const tabW = 100;
    const gap = 10;
    const rawContentW = tabCount * tabW + Math.max(0, tabCount - 1) * gap;
    const track = {
      clientWidth,
      scrollLeft: 0,
      get scrollWidth() {
        return rawContentW + (classes.has('is-overflow') ? 28 : 0);
      },
      classList: {
        contains: (c) => classes.has(c),
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        toggle: (c, force) => (force ? classes.add(c) : classes.delete(c)),
      },
      getBoundingClientRect() {
        return { left: 20, width: this.clientWidth, right: 20 + this.clientWidth };
      },
      addEventListener(ev, fn) {
        listeners[ev] = fn;
      },
      querySelector(sel) {
        if (sel !== '.on' || activeIndex < 0 || activeIndex >= tabCount) return null;
        const leftInTrack = activeIndex * (tabW + gap);
        return {
          offsetLeft: leftInTrack,
          offsetWidth: tabW,
          getBoundingClientRect: () => ({
            left: 20 + leftInTrack - track.scrollLeft,
            width: tabW,
            right: 20 + leftInTrack - track.scrollLeft + tabW,
          }),
        };
      },
    };
    return track;
  };

  const prevRaf = globalThis.requestAnimationFrame;
  const prevGcs = globalThis.getComputedStyle;
  const prevRO = globalThis.ResizeObserver;
  const rafQueue = [];
  const roCallbacks = [];
  globalThis.requestAnimationFrame = (cb) => rafQueue.push(cb);
  globalThis.getComputedStyle = (el) => ({ paddingRight: el.classList.contains('is-overflow') ? '28px' : '0px' });
  globalThis.ResizeObserver = class {
    constructor(cb) {
      roCallbacks.push(cb);
    }
    observe() {}
  };

  try {
    // 1. 点第 1 枚（idx=0）→ 贴左 0
    const t0 = makeMockTrack({ clientWidth: 400, tabCount: 12, activeIndex: 0 });
    bindHorizontalScrollFade(t0, { scrollActiveIntoView: true });
    while (rafQueue.length) rafQueue.shift()();
    assert.equal(t0.scrollLeft, 0);
    assert.equal(t0.classList.contains('is-overflow'), true);
    assert.equal(t0.classList.contains('is-scroll-mid'), false);

    // 2. 点第 5 枚（idx=4，位置 440..540，原先超出 400 可视区）→ 居中于轨道中点（centerTarget = 490 - 200 = 290）
    const t4 = makeMockTrack({ clientWidth: 400, tabCount: 12, activeIndex: 4 });
    bindHorizontalScrollFade(t4, { scrollActiveIntoView: true });
    while (rafQueue.length) rafQueue.shift()();
    assert.equal(t4.scrollLeft, 290, '中段胶囊必须精确居中滚动');
    assert.equal(t4.classList.contains('is-scroll-mid'), true);
    assert.equal(t4.classList.contains('is-scroll-end'), false);
    const r4 = t4.querySelector('.on').getBoundingClientRect();
    const tr4 = t4.getBoundingClientRect();
    assert.ok(r4.left >= tr4.left + 20 && r4.right <= tr4.right - 28, '活动胶囊必须完整落在渐隐遮罩带之内');

    // 3. 点最后一枚（idx=11）→ 滚至 maxScroll 并触发 is-scroll-end 消除右缘渐隐
    const t11 = makeMockTrack({ clientWidth: 400, tabCount: 12, activeIndex: 11 });
    bindHorizontalScrollFade(t11, { scrollActiveIntoView: true });
    while (rafQueue.length) rafQueue.shift()();
    const maxScroll11 = t11.scrollWidth - t11.clientWidth;
    assert.equal(t11.scrollLeft, maxScroll11, '末尾胶囊必须滚到底部 maxScroll');
    assert.equal(t11.classList.contains('is-scroll-end'), true, '末尾必须标 is-scroll-end 取消右缘渐隐');
    const r11 = t11.querySelector('.on').getBoundingClientRect();
    const tr11 = t11.getBoundingClientRect();
    assert.ok(r11.left >= tr11.left && r11.right <= tr11.right, '最后一枚必须完整可见');

    // 4. 初始隐藏（clientWidth=0）→ ResizeObserver 变为 400 后自动补滚居中
    const tHidden = makeMockTrack({ clientWidth: 0, tabCount: 12, activeIndex: 7 });
    bindHorizontalScrollFade(tHidden, { scrollActiveIntoView: true });
    while (rafQueue.length) rafQueue.shift()();
    assert.equal(tHidden.scrollLeft, 0);
    tHidden.clientWidth = 400;
    roCallbacks.at(-1)();
    assert.equal(tHidden.scrollLeft, calcHorizontalTabScrollLeft(tHidden, tHidden.querySelector('.on')));
    assert.ok(tHidden.scrollLeft > 400, '容器由隐藏变为可见时必须自动居中活动胶囊');

    // 5. 仅 3 枚不溢出 → 不滚动且标 is-no-overflow
    const t3 = makeMockTrack({ clientWidth: 400, tabCount: 3, activeIndex: 2 });
    bindHorizontalScrollFade(t3, { scrollActiveIntoView: true });
    while (rafQueue.length) rafQueue.shift()();
    assert.equal(t3.scrollLeft, 0);
    assert.equal(t3.classList.contains('is-no-overflow'), true);
    assert.equal(scrollActiveTabIntoView(t3), false);
  } finally {
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.getComputedStyle = prevGcs;
    globalThis.ResizeObserver = prevRO;
  }

  // 6. overview.js switchHero 必须 await renderRoute({ preserveScroll: true }) 并同步居中，不违背零内联/裸色红线
  const ovJs = readFrontendFile('views/overview.js');
  assert.ok(ovJs.includes('const apply = async () => {'), 'switchHero apply 必须为 async 以供 startViewTransition 等待');
  assert.ok(ovJs.includes('await renderRoute({ preserveScroll: true });'), 'switchHero 必须等待 renderRoute 且保住纵向滚动');
  assert.ok(ovJs.includes('syncHeroTabTracks({ smooth: false });'), '新 DOM 挂入后、ViewTransition 拍新帧前必须同步居中活动胶囊');
  assert.equal(/\bstyle\s*:|\.style\./.test(readAllFrontendJs()), false, '保持零内联 style');
  assert.ok(countNonTokenBareColorLines() <= 17, '保持除 tokens.css 外裸色守恒 <= 17');
});
