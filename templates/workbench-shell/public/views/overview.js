/**
 * 今日作战台总览视图（views/overview.js）
 */
import { el, labelOf } from '../components/dom.js';
import { LINE_LABELS, PLATFORM_LABELS, WORK_STATUS_LABELS } from '../components/i18n.js';
import { showToast } from '../components/toast.js';
import { ACTIVE_RED_STATUSES, isRedBlockedWork, statusLabelOfWork, statusChip, complianceLabelOfWork, levelChip } from '../components/chip.js';
import { splitMultiEntryTitle, todayShanghaiStr, overdueDaysOfWork, isVisibleOnSchedule, isNeedsProductionWork, cleanTitle, cleanMobileFocusTitle, formatActionErrorZh } from '../components/format.js';
import { makeSvgIcon, makeIconTile, makePastelCard, makeSegmentedSvg, makeSparkSvg, isHeroLongTitle, resolveHeroPrimaryCta, attachHeroCoverTilt, makeHeroEntryBlocks } from '../components/viz.js';
import { platMetaOf, getFollowerFamilies, heroCoverPathOfWork, heroCoverArClassOfWork, heroCoverTierClassOfWork, syncCoverArClass, familyOf, makeBrandLogo, getQaPageLabel, getQaPoolLabel } from '../components/platforms.js';
import { state, WEEK_NAMES_ZH, makeGreetingText, withBusyButton, apiFetch, assetUrl, navigateTarget, updateMobileTabBadges, performOverviewRefresh, performLiveConfirm, bindHorizontalScrollFade, scrollActiveTabIntoView, renderRoute } from '../components/api.js';

export function buildOverviewSchedule(works, todayStr = todayShanghaiStr()) {
  const today = todayStr || todayShanghaiStr();
  const byPlanDate = new Map();
  for (const w of Array.isArray(works) ? works : []) {
    if (!isVisibleOnSchedule(w)) continue;
    const d = w.plan_date || today;
    if (!byPlanDate.has(d)) byPlanDate.set(d, []);
    byPlanDate.get(d).push(w);
  }
  const sortedDates = [...byPlanDate.keys()].sort();
  if (!sortedDates.includes(today)) {
    sortedDates.push(today);
    sortedDates.sort();
  }
  const tlDates = sortedDates.slice(-4);
  while (tlDates.length < 4) {
    const last = new Date(`${tlDates[tlDates.length - 1] || today}T12:00:00+08:00`);
    last.setUTCDate(last.getUTCDate() + 1);
    tlDates.push(last.toISOString().slice(0, 10));
  }
  const todayList = byPlanDate.get(today) || [];
  const days = tlDates.map((ds) => {
    const list = byPlanDate.get(ds) || [];
    const pubN = list.filter((w) => w.status === 'published' || w.status === 'restricted').length;
    const pendN = list.length - pubN;
    const allUniqPlats = [...new Set(list.map((w) => familyOf(w.platform)))];
    return {
      date: ds,
      isToday: ds === today,
      list,
      count: list.length,
      pubN,
      pendN,
      allUniqPlats,
      desktopDots: allUniqPlats.slice(0, 5),
    };
  });
  return { byPlanDate, tlDates, todayList, todayEmpty: todayList.length === 0, days };
}

export function buildSortedMixPlatforms(platforms, totalViews) {
  return (Array.isArray(platforms) ? platforms : [])
    .map((p) => {
      const meta = platMetaOf(p.platform);
      const v = Number(p.latest_views || 0);
      return {
        platform: p.platform,
        meta,
        value: v,
        exactPct: totalViews > 0 ? (v / totalViews) * 100 : 0,
      };
    })
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value);
}

export async function renderOverview(root) {
  const [ovRes, worksRes, sysRes, redSchedSettled, prodQueueSettled] = await Promise.all([
    apiFetch('/api/overview'),
    apiFetch('/api/works?limit=50&include_archived=1'),
    apiFetch('/api/system/health'),
    apiFetch('/api/ops/red-check-schedule').catch(() => ({
      data: { enabled: true, times: ['09:00', '18:00'], last_run_at: null, default_synced: true },
    })),
    apiFetch('/api/works/production-queue').catch(() => ({ data: null })),
  ]);
  const ov = ovRes.data;
  const works = worksRes.data.items || [];
  const sys = sysRes.data;
  const redSched = redSchedSettled?.data || { enabled: true, times: ['09:00', '18:00'], default_synced: true };
  const prodQueue = prodQueueSettled?.data || null;
  const isAdmin = state.role === 'admin';

  // Section A: Greeting header with warm yellow underline + compact refresh icon button
  const headActions = [];
  if (isAdmin) {
    headActions.push(
      el('button', {
        class: 'btn btn-sm btn-coral-outline live-confirm-btn',
        type: 'button',
        text: '今天发完了，去确认',
        onClick: (e) => withBusyButton(e.currentTarget, '确认中…', () => performLiveConfirm()),
      })
    );
    headActions.push(
      el(
        'button',
        {
          class: 'btn btn-sm btn-soft btn-compact-refresh',
          type: 'button',
          title: '刷新台账与题池',
          'aria-label': '刷新台账与题池',
          onClick: (e) => withBusyButton(e.currentTarget, '刷新…', performOverviewRefresh),
        },
        [makeSvgIcon('history'), el('span', { text: '刷新' })]
      )
    );
  }

  root.appendChild(
    el('header', { class: 'greet-head' }, [
      el('div', null, [
        el('h1', { class: 'greet-title', text: makeGreetingText() }),
        el('p', { class: 'greet-sub' }, [
          '今日在用平台发稿与引流动态，',
          el('span', { class: 'u-mark', text: '一眼看清卡点与下一步' }),
        ]),
      ]),
      el('div', { class: 'flex-row' }, headActions),
    ])
  );
  if (isAdmin && state.liveConfirmSummary) {
    root.appendChild(
      el('div', { class: 'live-confirm-result', role: 'status' }, [
        el('span', { class: 'live-confirm-status', text: state.liveConfirmSummary }),
      ])
    );
  }

  // Operational queues (待修红灯严格只统计在产/待发环节且未归入复盘留档的作品，排除 idea 选题期)
  const RED_ELIGIBLE_STATUSES = new Set(['drafting', 'ready', 'awaiting_publish', 'scheduled']);
  const isUnpub = (w) => w.status !== 'published' && w.status !== 'restricted' && !w.review_archived;
  const isRedEligible = (w) => RED_ELIGIBLE_STATUSES.has(w.status) && !w.review_archived;
  const todayStr = ov.today || todayShanghaiStr();
  const redWorks = works.filter((w) => isRedEligible(w) && w.compliance_level === 'red');
  const overdueWorks = works.filter((w) => !w.review_archived && overdueDaysOfWork(w, todayStr) > 0);
  const yellowWorks = works.filter(
    (w) => ['ready', 'awaiting_publish', 'scheduled'].includes(w.status) && !w.review_archived && w.compliance_level === 'yellow'
  );
  const awaitingWorks = works.filter(
    (w) => (w.status === 'awaiting_publish' || w.status === 'ready') && !w.review_archived && w.compliance_level !== 'red'
  );
  const pendingLeads = Number(ov.totals.pending_leads || 0);
  const kbOffline = sys.kb?.state === 'offline';
  const att = state.attention || null;
  const attHuman = Array.isArray(att?.human) ? att.human : [];
  const attAuto = Array.isArray(att?.auto) ? att.auto : [];
  const kbHumanCount = attHuman.filter((x) => x.source === 'kb').length;
  const outboxBacklog = Number(sys.outbox?.pending || 0) + Number(sys.outbox?.failed || 0);

  const todoItems = [];
  if (redWorks.length > 0) {
    const schedTimesText = Array.isArray(redSched.times) && redSched.times.length ? redSched.times.join(' / ') : '09:00 / 18:00';
    todoItems.push({
      tone: 'coral',
      icon: 'alert',
      label: '红灯待发作品',
      badge: redSched.enabled ? `AI 每日 ${schedTimesText} 自动修稿重检` : '自动巡检已暂停 · 需手动查看',
      badgeCls: redSched.enabled ? 'chip chip-info' : 'chip chip-yellow',
      sub: '合规门禁拦截，仅改草稿绝不代发',
      count: `${redWorks.length} 篇`,
      meta: '打开作品列表定位红灯项改稿重检',
      ctaText: '去查看 →',
      ctaCls: 'btn btn-coral-outline',
      onClick: () => navigateTarget('#/works?level=red'),
    });
  }
  if (overdueWorks.length > 0) {
    const maxOverdueDays = Math.max(...overdueWorks.map((w) => overdueDaysOfWork(w, todayStr)));
    todoItems.push({
      tone: 'coral',
      icon: 'alert',
      label: '逾期未发作品',
      sub: `${overdueWorks.length} 篇已过计划日期仍未上线`,
      count: `${overdueWorks.length} 篇`,
      meta: `最长已逾期 ${maxOverdueDays} 天 · 点击前往处理或改期`,
      ctaText: '去处理 →',
      ctaCls: 'btn btn-coral-outline',
      onClick: () => navigateTarget('#/works?overdue=1'),
    });
  }
  const prodItems = Array.isArray(prodQueue?.items)
    ? prodQueue.items
    : works.filter((w) => !w.review_archived && isNeedsProductionWork(w, todayStr)).map((w) => ({
        id: w.id,
        platform: w.platform,
        plan_date: w.plan_date,
        title: w.title,
        overdue_days: overdueDaysOfWork(w, todayStr),
      }));
  if (prodItems.length > 0) {
    const prodMaxOverdue = Math.max(0, ...prodItems.map((x) => Number(x.overdue_days || 0)));
    const prodPlatforms = new Set(prodItems.map((x) => x.platform));
    let prodDueHint = '最近一条今日到期';
    if (prodMaxOverdue > 0) {
      prodDueHint = `最近一条 ${prodMaxOverdue} 天前到期`;
    } else {
      const sortedDates = prodItems
        .map((x) => x.plan_date)
        .filter(Boolean)
        .sort();
      const earliest = sortedDates[0] || todayStr;
      const daysUntil = Math.round(
        (Date.parse(`${earliest}T00:00:00+08:00`) - Date.parse(`${todayStr}T00:00:00+08:00`)) / 86400000
      );
      prodDueHint = daysUntil > 0 ? `最近一条 ${daysUntil} 天后到期` : '最近一条今日到期';
    }
    todoItems.push({
      tone: 'coral',
      icon: 'alert',
      label: '待制作作品',
      sub: `${prodItems.length} 篇选题已排期但还没开始制作，${prodDueHint}`,
      count: `${prodItems.length} 篇`,
      meta: `覆盖 ${prodPlatforms.size} 个平台 · 点击筛出待制作清单`,
      ctaText: '去制作 →',
      ctaCls: 'btn btn-coral-outline',
      onClick: () => navigateTarget('#/works?needs_production=1'),
    });
  }
  const gapUnfillable = Array.isArray(ov.gap_unfillable) ? ov.gap_unfillable : [];
  if (gapUnfillable.length > 0) {
    const gapNames = gapUnfillable
      .map((g) => g.platform_label || labelOf(PLATFORM_LABELS, g.platform, g.platform))
      .join('、');
    todoItems.push({
      tone: 'coral',
      icon: 'alert',
      label: '今日排期缺位',
      sub: `${gapNames} 今日无待发稿且选题库无同平台候选`,
      count: `${gapUnfillable.length} 个平台`,
      meta: '请补充同平台选题或手动调整排期',
      ctaText: '去选题库 →',
      ctaCls: 'btn btn-coral-outline',
      onClick: () => navigateTarget('#/inspirations'),
    });
  }
  if (kbOffline) {
    todoItems.push({
      tone: 'coral',
      icon: 'wrench',
      label: '知识库服务离线',
      sub: '离线期间转选题和复盘会自动进补发队列',
      count: '离线',
      meta: '点击查看重启命令与引擎状态',
      onClick: () => navigateTarget('#/ops#card-kb'),
    });
  } else if (kbHumanCount > 0) {
    todoItems.push({
      tone: 'coral',
      icon: 'alert',
      label: '提醒中心 · 需你处理',
      sub: '仅列出必须真人介入的卡点（扫码/风控/代理），处理后自动核销',
      count: `${kbHumanCount} 条`,
      meta: '前往提醒中心直达处理',
      onClick: () => navigateTarget('#/ops#card-alerts'),
    });
  } else if (attAuto.length > 0) {
    todoItems.push({
      tone: 'mint',
      icon: 'shield',
      label: 'AI 自动跟进中',
      badge: '无需操作',
      badgeCls: 'chip chip-green',
      sub: '定时自检并修复后台异常，恢复后自动核销',
      count: `${attAuto.length} 项`,
      meta: '无需手动确认，想看进度可点进提醒中心',
      ctaText: '看进度 →',
      ctaCls: 'btn btn-sm btn-soft',
      onClick: () => navigateTarget('#/ops#card-alerts'),
    });
  }
  if (awaitingWorks.length > 0) {
    todoItems.push({
      tone: 'sky',
      icon: 'play',
      label: '待人工发布作品',
      sub: '已就绪，待在官方创作者后台确认发布',
      count: `${awaitingWorks.length} 篇`,
      meta: '工作台绝不代点发布，请核验后手动发出',
      onClick: () => {
        state.worksTab = 'pending';
        navigateTarget('#/works');
      },
    });
  }
  if (yellowWorks.length > 0) {
    todoItems.push({
      tone: 'amber',
      icon: 'bolt',
      label: '黄灯提醒待发作品',
      badge: '无需处理 · 照常发稿',
      badgeCls: 'chip chip-green',
      sub: '不阻断流程，发布前抽空瞄一眼确认即可',
      count: `${yellowWorks.length} 篇`,
      meta: '定时与待发清单',
      ctaText: '瞄一眼 →',
      ctaCls: 'btn btn-sm btn-soft',
      onClick: () => {
        state.worksTab = 'scheduled';
        navigateTarget('#/works');
      },
    });
  }
  if (pendingLeads > 0) {
    todoItems.push({
      tone: 'amber',
      icon: 'spark',
      label: '待跟进高意向线索',
      sub: '口语回复已过红线校验，可一键复制',
      count: `${pendingLeads} 条`,
      meta: `前往${getQaPageLabel()}页跟进转化`,
      onClick: () => navigateTarget('#/qa'),
    });
  }
  if (outboxBacklog > 0) {
    todoItems.push({
      tone: 'sky',
      icon: 'history',
      label: '离线补发队列',
      sub: '知识库恢复后可一键补写回流记录',
      count: `${outboxBacklog} 条`,
      meta: '进入补发队列立即重试',
      onClick: () => navigateTarget('#/ops#card-outbox'),
    });
  }

  // Section B: Deep Charcoal Single-Focus Hero Card (.px-hero)
  // W241 口径：仅展示今日待办 + 未归档待发布 + 今日已上线（最多 12 条，可横滑）
  const worksById = new Map(works.map((w) => [w.id, w]));
  const isHeroEligibleLocal = (w) => {
    if (!w || w.review_archived) return false;
    if (w.status === 'awaiting_publish' || w.status === 'ready' || w.status === 'scheduled') return true;
    if (w.status === 'published' || w.status === 'restricted') {
      if (w.published_at !== null && w.published_at !== undefined && w.published_at !== '') {
        const raw = String(w.published_at).trim();
        if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw === todayStr;
        const n = Number(raw);
        const ms = Number.isFinite(n) && n > 0 ? (n < 1e12 ? n * 1000 : n) : Date.parse(raw);
        if (Number.isFinite(ms) && !Number.isNaN(ms)) return todayShanghaiStr(ms) === todayStr;
      }
      return String(w.plan_date || '') === todayStr;
    }
    return String(w.plan_date || '') === todayStr;
  };
  let heroPool = [];
  if (Array.isArray(ov.hero_work_ids)) {
    heroPool = ov.hero_work_ids.map((id) => worksById.get(id)).filter(Boolean);
  } else {
    const tierOf = (w) => {
      if (w.review_archived) return 3;
      if (w.status === 'awaiting_publish' || w.status === 'ready' || w.status === 'scheduled') return 0;
      if (w.status === 'published' || w.status === 'restricted') return 1;
      return 2;
    };
    heroPool = works
      .filter(isHeroEligibleLocal)
      .sort((a, b) => {
        const ta = tierOf(a);
        const tb = tierOf(b);
        if (ta !== tb) return ta - tb;
        if (ta === 0 || ta === 2) {
          const ra = a.compliance_level === 'red' ? 0 : 1;
          const rb = b.compliance_level === 'red' ? 0 : 1;
          if (ra !== rb) return ra - rb;
          const oa = overdueDaysOfWork(a, todayStr) > 0 ? 0 : 1;
          const ob = overdueDaysOfWork(b, todayStr) > 0 ? 0 : 1;
          if (oa !== ob) return oa - ob;
          const pa = String(a.plan_date || '9999-99-99');
          const pb = String(b.plan_date || '9999-99-99');
          if (pa !== pb) return pa.localeCompare(pb);
          const sa = a.scheduled_at ? Number(a.scheduled_at) : Number.MAX_SAFE_INTEGER;
          const sb = b.scheduled_at ? Number(b.scheduled_at) : Number.MAX_SAFE_INTEGER;
          if (sa !== sb) return sa - sb;
          return Number(b.updated_at || 0) - Number(a.updated_at || 0);
        }
        const pa = String(a.plan_date || '');
        const pb = String(b.plan_date || '');
        if (pa !== pb) return pb.localeCompare(pa);
        return Number(b.updated_at || 0) - Number(a.updated_at || 0);
      })
      .slice(0, 12);
  }
  if (state.heroIdx >= heroPool.length) state.heroIdx = 0;
  const cur = heroPool[state.heroIdx] || null;

  const totalViews = ov.platforms.reduce((s, p) => s + Number(p.latest_views || 0), 0);
  const totalLikes = ov.platforms.reduce((s, p) => s + Number(p.latest_likes || 0), 0);
  const totalComments = ov.platforms.reduce((s, p) => s + Number(p.latest_comments || 0), 0);
  const totalInter = totalLikes + totalComments;
  const interRate = totalViews > 0 ? `${((totalInter / totalViews) * 100).toFixed(1)}%` : '暂无';

  const curPlatRow = cur ? ov.platforms.find((p) => familyOf(p.platform) === familyOf(cur.platform)) : null;
  const curPlatMeta = platMetaOf(cur?.platform);
  const curViews = Number(curPlatRow?.latest_views || 0);
  const curInter = Number(curPlatRow?.latest_likes || 0) + Number(curPlatRow?.latest_comments || 0);
  const curRate = curViews > 0 ? `${((curInter / curViews) * 100).toFixed(1)}%` : '暂无';

  const stepDoneText = `已上线 ${ov.totals.published} 篇 · 共 ${ov.totals.works} 篇`;
  let stepBlockCls = 'is-site-scope is-clear';
  let stepBlockLabel = '全站状态';
  let stepBlockText = attAuto.length > 0 ? `AI 自动跟进中 ${attAuto.length} 项` : '待发作品零红灯，全通道平稳';
  let stepBlockAction = () => navigateTarget('#/ops#card-alerts');
  if (redWorks.length > 0) {
    stepBlockCls = 'is-site-scope is-site-warn';
    stepBlockLabel = '全站卡点';
    stepBlockText = `${redWorks.length} 篇待发作品命中红灯`;
    stepBlockAction = () => navigateTarget('#/works?level=red');
  } else if (kbOffline) {
    stepBlockCls = 'is-site-scope is-site-warn';
    stepBlockLabel = '全站卡点';
    stepBlockText = '知识库引擎离线，请先检查服务';
    stepBlockAction = () => navigateTarget('#/ops#card-kb');
  } else if (attHuman.length > 0) {
    stepBlockCls = 'is-site-scope is-site-warn';
    stepBlockLabel = '全站待处理';
    stepBlockText = attHuman[0].title_zh;
    stepBlockAction = () => navigateTarget(attHuman[0].target || '#/ops#card-alerts');
  } else if (pendingLeads > 0) {
    stepBlockCls = 'is-site-scope is-site-warn';
    stepBlockLabel = '全站线索';
    stepBlockText = `${pendingLeads} 条高意向线索待回复`;
    stepBlockAction = () => navigateTarget('#/qa');
  }

  const syncHeroTabTracks = ({ smooth = false } = {}) => {
    for (const sel of ['.px-hero .ctabs', '.m-focus-tabs']) {
      const track = document.querySelector(sel);
      if (!track || Number(track.clientWidth || 0) <= 0) continue;
      scrollActiveTabIntoView(track, { smooth });
    }
  };

  // 切重点作品：优先 View Transitions 让封面框与标题平滑变形；
  // apply 必须返回 async Promise，待新 DOM 挂入后在拍新帧前同步居中活动胶囊，避免闪回 scrollLeft=0
  const switchHero = (idx) => {
    if (idx === state.heroIdx) return;
    const reduceMotion =
      typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const apply = async () => {
      state.heroIdx = idx;
      await renderRoute({ preserveScroll: true });
      syncHeroTabTracks({ smooth: false });
      requestAnimationFrame(() => syncHeroTabTracks({ smooth: false }));
    };
    if (reduceMotion) {
      apply();
      return;
    }
    if (typeof document.startViewTransition === 'function') {
      const vt = document.startViewTransition(apply);
      if (vt && vt.types && typeof vt.types.add === 'function') vt.types.add('hero-cover-swap');
      if (vt && vt.finished && typeof vt.finished.then === 'function') {
        vt.finished.then(() => syncHeroTabTracks({ smooth: false })).catch(() => {});
      }
      return;
    }
    // 降级：手写 FLIP —— 切前量旧框、渲染后量新框，用 WAAPI 从反向变换回到 identity
    const prevCover = document.querySelector('.px-hero-stage .cv, .px-hero-stage .cv-placeholder');
    const prevRect = prevCover ? prevCover.getBoundingClientRect() : null;
    apply().then(() => {
      const nextCover = document.querySelector('.px-hero-stage .cv, .px-hero-stage .cv-placeholder');
      if (nextCover && prevRect && typeof nextCover.animate === 'function') {
        const nextRect = nextCover.getBoundingClientRect();
        const dx = prevRect.left + prevRect.width / 2 - (nextRect.left + nextRect.width / 2);
        const dy = prevRect.top + prevRect.height / 2 - (nextRect.top + nextRect.height / 2);
        const sx = prevRect.width / Math.max(1, nextRect.width);
        const sy = prevRect.height / Math.max(1, nextRect.height);
        nextCover.animate(
          [
            { transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`, opacity: 0.55 },
            { transform: 'none', opacity: 1 },
          ],
          { duration: 240, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)' }
        );
      }
      const titleNode = document.querySelector('.px-hero-head-body');
      if (titleNode && typeof titleNode.animate === 'function') {
        titleNode.animate(
          [
            { opacity: 0, transform: 'translateY(6px)' },
            { opacity: 1, transform: 'none' },
          ],
          { duration: 140, easing: 'ease-out' }
        );
      }
    });
  };

  const curIsRed = Boolean(cur && isRedBlockedWork(cur));
  const heroCta = resolveHeroPrimaryCta(cur, redWorks.length);
  const heroPrimaryCtaText = !cur && heroCta.action === 'open_current' ? '前往作品库排期 →' : heroCta.text;
  const heroTitleText = cur ? cleanTitle(cur.title) : '今日暂无待发或已上线作品';
  const heroTitleCls = isHeroLongTitle(heroTitleText) ? 'px-hero-title is-long' : 'px-hero-title';
  const heroTitleEntries = cur ? splitMultiEntryTitle(heroTitleText) : null;
  const heroHeadTitleNode = heroTitleEntries ? makeHeroEntryBlocks(heroTitleEntries) : el('h2', { class: heroTitleCls, text: heroTitleText });

  const formatHeroTabLabels = (pool) => {
    const platCounts = new Map();
    const baseLabels = pool.map((w) => labelOf(PLATFORM_LABELS, w.platform, w.platform));
    for (const lbl of baseLabels) platCounts.set(lbl, (platCounts.get(lbl) || 0) + 1);
    const withDate = pool.map((w, idx) => {
      const lbl = baseLabels[idx];
      if ((platCounts.get(lbl) || 0) <= 1) return lbl;
      const mmdd = typeof w.plan_date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(w.plan_date) ? w.plan_date.slice(5, 10) : '';
      return mmdd ? `${lbl} · ${mmdd}` : lbl;
    });
    const dupCounts = new Map();
    for (const lbl of withDate) dupCounts.set(lbl, (dupCounts.get(lbl) || 0) + 1);
    const seen = new Map();
    return withDate.map((lbl) => {
      if ((dupCounts.get(lbl) || 0) <= 1) return lbl;
      const n = (seen.get(lbl) || 0) + 1;
      seen.set(lbl, n);
      return `${lbl} #${n}`;
    });
  };
  const heroTabLabels = heroPool.length > 1 ? formatHeroTabLabels(heroPool) : [];
  const heroTabDisplayLabels = heroPool.map((w, i) => {
    const base = heroTabLabels[i] || labelOf(PLATFORM_LABELS, w.platform, w.platform);
    const od = overdueDaysOfWork(w, todayStr);
    return od > 0 ? `${base} · 逾期${od}天` : base;
  });

  const ctabs =
    heroPool.length > 1
      ? el(
          'div',
          { class: 'ctabs on-dark' },
          heroPool.map((w, i) => {
            const od = overdueDaysOfWork(w, todayStr);
            const dotCls =
              w.status === 'idea' || w.review_archived
                ? od > 0
                  ? 'crit'
                  : ''
                : w.compliance_level === 'red'
                  ? curIsRed
                    ? 'crit'
                    : 'warn'
                  : od > 0
                    ? 'crit'
                    : w.compliance_level === 'yellow'
                      ? 'warn'
                      : '';
            return el(
              'button',
              {
                class: i === state.heroIdx ? 'ct on' : 'ct',
                type: 'button',
                onClick: () => switchHero(i),
              },
              [el('i', { class: dotCls }), heroTabDisplayLabels[i]]
            );
          })
        )
      : null;
  if (ctabs) bindHorizontalScrollFade(ctabs, { scrollActiveIntoView: true });

  const heroPrimaryBtn = el(
    'button',
    {
      class: heroCta.cls,
      type: 'button',
      onClick: () => {
        if (heroCta.action === 'view_site_red') {
          navigateTarget('#/works?level=red');
        } else if (cur) {
          state.selectedWorkId = cur.id;
          location.hash = '#/works';
        } else {
          navigateTarget('#/works');
        }
      },
    },
    [
      makeSvgIcon('play'),
      el('span', { text: heroPrimaryCtaText }),
    ]
  );

  const heroMain = el('div', { class: 'px-hero-main' }, [
    el('div', { class: 'px-hero-trim', 'aria-hidden': 'true' }),
    el('div', { class: 'px-hero-topbar' }, [
      el('span', {
        class: 'px-hero-kicker',
        text: cur
          ? `重点作品 · ${labelOf(PLATFORM_LABELS, cur.platform, cur.platform)} · ${cur.plan_date || ov.today}`
          : `今日焦点 · ${ov.today}`,
      }),
      ctabs,
    ]),
    el('div', { class: 'px-hero-head' }, [
      cur ? makeBrandLogo(cur.platform, 'md') : makeIconTile('spark', 'sky'),
      el('div', { class: 'px-hero-head-body' }, [
        heroHeadTitleNode,
        el('div', { class: 'px-hero-tags' }, [
          cur ? el('span', { class: 'px-hero-status-slot' }, [statusChip(cur)]) : null,
          cur && !cur.review_archived && overdueDaysOfWork(cur, todayStr) > 0
            ? el('span', { class: 'chip chip-red', text: `逾期 ${overdueDaysOfWork(cur, todayStr)} 天` })
            : null,
          cur && !isRedBlockedWork(cur) ? levelChip(cur) : null,
          cur && cur.line
            ? el('span', { class: 'chip chip-muted', text: labelOf(LINE_LABELS, cur.line, cur.line) })
            : null,
        ]),
        el('div', {
          class: 'px-hero-views',
          text: cur
            ? `${curPlatMeta.label}累计 ${curViews} ${curPlatMeta.unit}`
            : '今天暂无待办、待人工发布或刚上线的内容，可前往排期表或选题库安排',
        }),
      ]),
    ]),
    el('div', { class: 'px-flow' }, [
      el(
        'button',
        { class: 'px-step is-done', type: 'button', onClick: () => navigateTarget('#/works') },
        [
          el('span', { class: 'px-step-ico', 'aria-hidden': 'true' }, makeSvgIcon('check')),
          el('div', { class: 'px-step-body' }, [
            el('span', { class: 'px-step-label', text: '已完成' }),
            el('span', { class: 'px-step-text', text: stepDoneText }),
          ]),
        ]
      ),
      el('button', { class: `px-step ${stepBlockCls}`, type: 'button', onClick: stepBlockAction }, [
        el(
          'span',
          { class: 'px-step-ico', 'aria-hidden': 'true' },
          makeSvgIcon(stepBlockCls.includes('is-clear') ? 'check' : 'pause')
        ),
        el('div', { class: 'px-step-body' }, [
          el('span', { class: 'px-step-label', text: stepBlockLabel }),
          el('span', { class: 'px-step-text', text: stepBlockText }),
        ]),
      ]),
    ]),
    el('div', { class: 'px-hero-actions' }, [
      heroPrimaryBtn,
      cur && curPlatMeta.creatorUrl
        ? el('a', {
            class: 'btn px-hero-secondary-link',
            href: curPlatMeta.creatorUrl,
            target: '_blank',
            rel: 'noopener noreferrer',
            'data-ego-open': '1',
            text: `打开${curPlatMeta.label}官方后台 ↗`,
          })
        : el('button', {
            class: 'btn px-hero-secondary-link',
            type: 'button',
            text: '查看排期表 →',
            onClick: () => navigateTarget('#/calendar'),
          }),
    ]),
    el('div', { class: 'px-hero-foot' }, [
      cur
        ? el('span', null, ['互动 ', el('b', { text: `${curInter} 次` }), `（${curRate}）`])
        : el('span', null, ['全站累计互动 ', el('b', { text: `${totalInter} 次` }), `（${interRate}）`]),
    ]),
  ]);

  const heroStage = cur ? (heroCoverPathOfWork(cur) ? makeHeroStage(cur) : makeHeroCoverPlaceholder(cur)) : null;

  // 无封面的第二行文案按作品状态区分：选题中还没生产素材，谈不上「补挂」
  function coverPlaceholderCopy(status) {
    if (status === 'idea') return { head: '尚未生产封面素材', hint: '选题阶段 · 封面待成片后生成' };
    if (ACTIVE_RED_STATUSES.has(status)) return { head: '本条未上传封面', hint: '可在素材里补挂封面' };
    return { head: '本条未上传封面', hint: '该条上线时未上传封面' };
  }

  function makeHeroCoverPlaceholder(work) {
    const fam = familyOf(work.platform);
    const meta = platMetaOf(fam);
    const copy = coverPlaceholderCopy(work.status);
    return el('div', { class: 'px-hero-stage is-placeholder' }, [
      el('div', { class: 'float' }, [
        el(
          'div',
          {
            class: `cv-placeholder ${meta.cls || 'p-slot-2'} ${heroCoverArClassOfWork(work)} ${heroCoverTierClassOfWork(work)}`,
          },
          [
          el('i', { class: 'edge', 'aria-hidden': 'true' }),
          el('div', { class: 'cv-ph-clip', 'aria-hidden': 'true' }, [
            el('span', { class: 'cv-ph-orb' }),
            el('span', { class: 'cv-ph-texture', 'aria-hidden': 'true' }),
            el('div', { class: 'cv-ph-watermark', 'aria-hidden': 'true' }, [makeBrandLogo(work.platform, 'lg')]),
          ]),
          el('div', { class: 'cv-ph-mark' }, [makeBrandLogo(work.platform, 'lg')]),
          el('strong', { class: 'cv-ph-plat', text: meta.label }),
          el('span', { class: 'cv-ph-title', text: copy.head }),
          el('span', { class: 'cv-ph-hint', text: copy.hint }),
          el('i', { class: 'glare', 'aria-hidden': 'true' }),
          el('span', { class: 'cv-sheen', 'aria-hidden': 'true' }),
          el('span', { class: `tagz a tagz-${curIsRed ? 'restricted' : work.status || 'published'}` }, [
            el('i'),
            statusLabelOfWork(work),
          ]),
        ]),
      ]),
    ]);
  }

  function makeHeroStage(work) {
    const coverSrc = assetUrl(heroCoverPathOfWork(work));
    const stage = el('div', { class: 'px-hero-stage' }, [
      el('div', { class: 'float' }, [
        el(
          'div',
          {
            class: `cv ${heroCoverArClassOfWork(work)} ${heroCoverTierClassOfWork(work)}`,
            onClick: () => {
              state.selectedWorkId = work.id;
              location.hash = '#/works';
            },
          },
          [
            el('i', { class: 'edge' }),
            el('img', { class: 'cv-bg', src: coverSrc, alt: '', 'aria-hidden': 'true' }),
            el('img', { class: 'cv-img', src: coverSrc, alt: cleanTitle(work.title) }),
            el('i', { class: 'glare' }),
            el('span', { class: 'cv-sheen', 'aria-hidden': 'true' }),
            el('span', { class: `tagz a tagz-${curIsRed ? 'restricted' : work.status || 'published'}` }, [
              el('i'),
              statusLabelOfWork(work),
            ]),
          ]
        ),
      ]),
    ]);
    return stage;
  }

  const heroClasses = ['px-hero'];
  if (heroStage) heroClasses.push('has-stage');
  if (cur && !heroCoverPathOfWork(cur)) heroClasses.push('is-no-cover', heroCoverTierClassOfWork(cur));
  else if (cur) heroClasses.push(heroCoverTierClassOfWork(cur));
  if (heroTitleEntries) heroClasses.push('is-multi-entry');
  if (curIsRed) heroClasses.push('is-cur-red');
  const heroSection = el('section', { class: heroClasses.join(' ') }, heroStage ? [heroStage, heroMain] : [heroMain]);
  if (heroStage) {
    const cvNode = heroStage.querySelector('.cv');
    const cvImg = heroStage.querySelector('.cv-img');
    if (cvNode && cvImg) syncCoverArClass(cvNode, cvImg, heroSection);
  }

  // 近期 4 日排期数据（桌面端时间条与 T1/T2 移动端排期格共用，与 /api/calendar 同口径：排除未发布已归档，保留已上线历史留档）
  const { tlDates, todayList, todayEmpty, days: schedDays } = buildOverviewSchedule(works, ov.today);
  const weekNames = WEEK_NAMES_ZH;
  const unpubCount = works.filter((w) => isUnpub(w)).length;
  updateMobileTabBadges({ works: redWorks.length, topics: pendingLeads });

  // W186: T1 (≤679px) & T2 (680–767px) App 化总览区块（≥768px 严格 display: none，PC 零改动）
  let pulseIsCrit = false;
  let pulseLead = '零红灯阻塞';
  let pulseDetail = todayEmpty
    ? `待发 ${unpubCount} 篇 · 今日空档`
    : `待发 ${unpubCount} 篇 · 今日已排 ${todayList.length} 篇`;
  let pulseLinkText = todayEmpty ? '去补稿 ›' : '看排期 ›';
  let pulseLinkHref = todayEmpty ? '#/inspirations' : '#/calendar';
  if (redWorks.length > 0) {
    pulseIsCrit = true;
    pulseLead = `${redWorks.length} 篇待发红灯`;
    pulseDetail = awaitingWorks.length > 0 ? `另有 ${awaitingWorks.length} 篇待发` : '需修改重检';
    pulseLinkText = '去修红灯 ›';
    pulseLinkHref = '#/works?level=red';
  } else if (kbOffline) {
    pulseIsCrit = true;
    pulseLead = '知识库离线';
    pulseDetail = '补发队列自动兜底';
    pulseLinkText = '去检查 ›';
    pulseLinkHref = '#/ops#card-kb';
  } else if (attHuman.length > 0) {
    pulseIsCrit = true;
    pulseLead = `${attHuman.length} 项待处理`;
    pulseDetail = attHuman[0].short_title_zh || attHuman[0].title_zh || '';
    pulseLinkText = '去处理 ›';
    pulseLinkHref = attHuman[0].target || '#/ops#card-alerts';
  }
  const pulseSummary = pulseDetail ? `${pulseLead} · ${pulseDetail}` : pulseLead;

  const pendingValCls = redWorks.length > 0 ? 'm-pulse-val is-crit' : 'm-pulse-val';
  const pendingSubCls =
    redWorks.length > 0 ? 'm-pulse-sub is-crit' : overdueWorks.length > 0 ? 'm-pulse-sub is-warn' : 'm-pulse-sub';
  const pendingSubText =
    redWorks.length > 0
      ? `红灯 ${redWorks.length}`
      : overdueWorks.length > 0
        ? `逾期 ${overdueWorks.length}`
        : '红灯 0';

  const mobilePulseCard = el('section', { class: 'm-pulse-card', 'aria-label': '今日概况' }, [
    el('div', { class: pulseIsCrit ? 'm-pulse-banner is-crit' : 'm-pulse-banner', title: pulseSummary }, [
      el(
        'div',
        { class: 'm-pulse-banner-left' },
        [
          el('span', { class: 'm-pulse-dot', 'aria-hidden': 'true' }),
          el('span', { class: 'm-pulse-banner-lead', text: pulseLead }),
          pulseDetail ? el('span', { class: 'm-pulse-banner-sep', 'aria-hidden': 'true', text: '·' }) : null,
          pulseDetail ? el('span', { class: 'm-pulse-banner-detail', text: pulseDetail }) : null,
        ].filter(Boolean)
      ),
      el('a', { class: 'm-pulse-link', href: pulseLinkHref, text: pulseLinkText }),
    ]),
    el('div', { class: 'm-pulse-grid' }, [
      el('button', { class: 'm-pulse-cell', type: 'button', onClick: () => navigateTarget('#/works') }, [
        el('span', { class: 'm-pulse-lab', text: '已上线' }),
        el('span', { class: 'm-pulse-val' }, [
          String(ov.totals.published),
          el('span', { class: 'm-pulse-unit', text: '篇' }),
        ]),
        el('span', { class: 'm-pulse-sub', text: `共 ${ov.totals.works} 篇` }),
      ]),
      el(
        'button',
        {
          class: 'm-pulse-cell',
          type: 'button',
          onClick: () => navigateTarget(redWorks.length > 0 ? '#/works?level=red' : '#/works'),
        },
        [
          el('span', { class: 'm-pulse-lab', text: '待发' }),
          el('span', { class: pendingValCls }, [
            String(unpubCount),
            el('span', { class: 'm-pulse-unit', text: '篇' }),
          ]),
          el('span', { class: pendingSubCls, text: pendingSubText }),
        ]
      ),
      el('button', { class: 'm-pulse-cell', type: 'button', onClick: () => navigateTarget('#/works') }, [
        el('span', { class: 'm-pulse-lab', text: '阅读播放' }),
        el('span', { class: 'm-pulse-val', text: String(totalViews) }),
        el('span', { class: 'm-pulse-sub', text: `互动 ${interRate}` }),
      ]),
      el('button', { class: 'm-pulse-cell', type: 'button', onClick: () => navigateTarget('#/qa') }, [
        el('span', { class: 'm-pulse-lab', text: '蓝海题池' }),
        el('span', { class: pendingLeads > 0 ? 'm-pulse-val is-warn' : 'm-pulse-val' }, [
          String(sys.counts.qa_questions ?? 0),
          el('span', { class: 'm-pulse-unit', text: '题' }),
        ]),
        el('span', {
          class: pendingLeads > 0 ? 'm-pulse-sub is-warn' : 'm-pulse-sub',
          text: `线索 ${pendingLeads} 条`,
        }),
      ]),
    ]),
  ]);

  const curOverdueDays = cur ? overdueDaysOfWork(cur, todayStr) : 0;
  const mobileFocusChips = [];
  if (cur) {
    if (curIsRed) {
      mobileFocusChips.push(
        el('span', { class: 'm-dark-chip', text: labelOf(WORK_STATUS_LABELS, cur.status, '待发') }),
        el('span', { class: 'm-dark-chip is-crit', text: '红灯拦截 · 需修改' })
      );
    } else if (curOverdueDays > 0) {
      mobileFocusChips.push(
        el('span', { class: 'm-dark-chip', text: statusLabelOfWork(cur) }),
        el('span', { class: 'm-dark-chip is-crit', text: `逾期 ${curOverdueDays} 天` })
      );
    } else {
      mobileFocusChips.push(
        el('span', { class: 'm-dark-chip', text: statusLabelOfWork(cur) }),
        el('span', { class: 'm-dark-chip', text: complianceLabelOfWork(cur) })
      );
    }
  }

  const mobileFocusCoverPath = heroCoverPathOfWork(cur);
  const mobileFocusThumb = cur && mobileFocusCoverPath
    ? el(
        'button',
        {
          class: 'm-focus-thumb has-cover',
          type: 'button',
          'aria-label': `查看作品：${heroTitleText}`,
          onClick: () => {
            state.selectedWorkId = cur.id;
            location.hash = '#/works';
          },
        },
        [el('img', { class: 'm-focus-thumb-img', src: assetUrl(mobileFocusCoverPath), alt: heroTitleText })]
      )
    : el(
        'button',
        {
          class: 'm-focus-thumb',
          type: 'button',
          'aria-label': cur ? `查看作品：${heroTitleText}` : '今日暂无待发或已上线作品',
          onClick: () => {
            if (cur) {
              state.selectedWorkId = cur.id;
              location.hash = '#/works';
            } else {
              navigateTarget('#/works');
            }
          },
        },
        [
          cur ? makeBrandLogo(cur.platform, 'sm') : makeIconTile('spark', 'sky', 'sm'),
          el('span', { class: 'm-focus-thumb-cap', text: cur ? '待出封面' : '今日清空' }),
        ]
      );

  const mobileFocusTabsEl =
    heroPool.length > 0
      ? el(
          'div',
          { class: 'm-focus-tabs' },
          heroPool.map((w, i) => {
            const od = overdueDaysOfWork(w, todayStr);
            const isDotCrit = isRedBlockedWork(w) || od > 0;
            const isDotWarn = !isDotCrit && w.compliance_level === 'yellow';
            const tabLbl = heroTabLabels[i] || labelOf(PLATFORM_LABELS, w.platform, w.platform);
            return el(
              'button',
              {
                class: i === state.heroIdx ? 'm-ftab on' : 'm-ftab',
                type: 'button',
                onClick: () => switchHero(i),
              },
              [el('i', { class: isDotCrit ? 'crit' : isDotWarn ? 'warn' : '' }), tabLbl]
            );
          })
        )
      : null;
  if (mobileFocusTabsEl) bindHorizontalScrollFade(mobileFocusTabsEl, { scrollActiveIntoView: true });

  const mobileFocusTabsRow =
    mobileFocusTabsEl
      ? el('div', { class: 'm-focus-tabs-row' }, [
          mobileFocusTabsEl,
          el('span', { class: 'm-focus-idx', text: `${state.heroIdx + 1}/${heroPool.length}` }),
        ])
      : null;

  const mobileFocusCard = el(
    'section',
    { class: curIsRed ? 'm-focus-card is-red' : 'm-focus-card', 'aria-label': '当前焦点作品' },
    [
      mobileFocusTabsRow,
      el('div', { class: 'm-focus-body' }, [
        mobileFocusThumb,
        el('div', { class: 'm-focus-info' }, [
          el('div', { class: 'm-focus-title', text: cleanMobileFocusTitle(heroTitleText) }),
          mobileFocusChips.length ? el('div', { class: 'm-focus-chips' }, mobileFocusChips) : null,
          el('div', {
            class: 'm-focus-meta',
            text: !cur
              ? '今日暂无待发布或已上线内容 · 可去选题库安排'
              : curIsRed
                ? `${curPlatMeta.label}累计 ${curViews} ${curPlatMeta.unit} · 待改稿重检`
                : `${curPlatMeta.label}累计 ${curViews} ${curPlatMeta.unit} · 互动 ${curInter} 次`,
          }),
        ]),
      ]),
      el('div', { class: 'm-focus-actions' }, [
        el(
          'button',
          {
            class: 'm-btn-primary-cta',
            type: 'button',
            onClick: () => {
              if (heroCta.action === 'view_site_red') {
                navigateTarget('#/works?level=red');
              } else if (cur) {
                state.selectedWorkId = cur.id;
                location.hash = '#/works';
              } else {
                navigateTarget('#/works');
              }
            },
          },
          [
            makeSvgIcon(heroCta.isRed || heroCta.action === 'view_site_red' ? 'shield' : 'file'),
            el('span', { text: heroPrimaryCtaText.replace(/\s*→$/, '') }),
          ]
        ),
        cur && curPlatMeta.creatorUrl
          ? el('a', {
              class: 'm-btn-secondary-dark',
              href: curPlatMeta.creatorUrl,
              target: '_blank',
              rel: 'noopener noreferrer',
              'data-ego-open': '1',
              'data-platform': familyOf(cur.platform),
              text: '官方后台 ↗',
            })
          : el('button', {
              class: 'm-btn-secondary-dark',
              type: 'button',
              text: '看排期 →',
              onClick: () => navigateTarget('#/calendar'),
            }),
      ]),
    ]
  );

  const mobileActionSec = el('section', { class: 'm-action-sec', 'aria-label': '下一步行动' }, [
    el('div', { class: 'm-sec-head' }, [
      el('h2', { class: 'm-sec-title', text: todoItems.length ? '待推进事项' : '下一步行动' }),
      el('a', {
        class: 'm-sec-more',
        href: '#/works',
        text: todoItems.length > 2 ? `全部 ${todoItems.length} 项 ›` : '全部作品 ›',
      }),
    ]),
    todoItems.length
      ? el(
          'div',
          { class: 'm-action-list-card' },
          todoItems.slice(0, 2).map((it) =>
            el('div', { class: 'm-action-row' }, [
              el('span', { class: `m-action-ico ${it.tone || 'sky'}`, 'aria-hidden': 'true' }, makeSvgIcon(it.icon || 'alert')),
              el('div', { class: 'm-action-copy' }, [
                el('div', { class: 'm-action-head' }, [
                  el('strong', { class: 'm-action-title', text: it.label }),
                  el('span', { class: `m-action-cnt is-${it.tone || 'sky'}`, text: it.count }),
                ]),
                el('span', { class: 'm-action-sub', text: it.sub }),
              ]),
              el('button', {
                class:
                  it.tone === 'coral'
                    ? 'm-action-pill-btn is-crit'
                    : it.tone === 'mint' || String(it.ctaCls || '').includes('btn-soft')
                      ? 'm-action-pill-btn is-subtle'
                      : 'm-action-pill-btn',
                type: 'button',
                text: (it.ctaText || '去处理').replace(/\s*→$/, ''),
                onClick: it.onClick,
              }),
            ])
          )
        )
      : el('div', { class: 'm-action-clear-card' }, [
          el('span', { class: 'm-action-ico mint', 'aria-hidden': 'true' }, makeSvgIcon('check')),
          el('div', { class: 'm-action-copy' }, [
            el('strong', { text: '今日零阻塞，通道全部正常' }),
            el('span', {
              text: todayEmpty ? '今日排期空档，可从弹药库补新选题' : '待发稿件平稳，可按排期继续推进',
            }),
          ]),
          el('button', {
            class: 'm-action-pill-btn',
            type: 'button',
            text: '去补稿',
            onClick: () => navigateTarget('#/inspirations'),
          }),
        ]),
  ]);

  const mobileSchedSec = el('section', { class: 'm-sched-sec', 'aria-label': '近期排期' }, [
    el('div', { class: 'm-sec-head' }, [
      el('h2', { class: 'm-sec-title', text: '近期排期' }),
      el('a', { class: 'm-sec-more', href: '#/calendar', text: '完整日历 ›' }),
    ]),
    el(
      'div',
      { class: 'm-sched-grid' },
      schedDays.map(({ date: ds, isToday, list, pendN, allUniqPlats }) => {
        const dow = weekNames[new Date(`${ds}T12:00:00+08:00`).getDay()];
        // 彩点画全部平台（最多 6），与右侧「N 渠道」数字保持一致——此前切成 4 个点却写「5台」，
        // 用户数点对不上、也不懂「台」指什么。格内宽 71px：6 点 4px + 5 缝 2px = 34，文字 32，仍有余量。
        const uniqPlats = allUniqPlats;
        const dayCls = isToday ? (list.length ? 'm-sched-day is-today has-works' : 'm-sched-day is-today') : 'm-sched-day';
        return el(
          'button',
          {
            class: dayCls,
            type: 'button',
            onClick: () => {
              state.calendarSelectedDay = ds;
              state.pagers.calendar.page = 1;
              location.hash = '#/calendar';
            },
          },
          [
            el('span', { class: 'm-sched-date', text: `${ds.slice(5)} ${isToday ? '今天' : dow.slice(1)}` }),
            el('span', {
              class: isToday && !list.length ? 'm-sched-num is-empty-today' : 'm-sched-num',
              text: list.length ? `${list.length} 篇` : '空档',
            }),
            el(
              'span',
              { class: 'm-sched-dots', 'aria-hidden': 'true' },
              allUniqPlats.length
                ? [
                    ...uniqPlats.map((pk) => el('i', { class: `m-sdot ${platMetaOf(pk).cls}` })),
                    el('span', { class: 'm-sched-plat-cnt', text: `${allUniqPlats.length}渠道` }),
                  ]
                : []
            ),
            el('span', {
              class: pendN > 0 ? 'm-sched-stat is-pend' : 'm-sched-stat',
              text: !list.length ? '点击补稿' : pendN > 0 ? `待发 ${pendN}` : '已全上线',
            }),
          ]
        );
      })
    ),
  ]);

  const mobileFocusSec = el('section', { class: 'm-focus-sec', 'aria-label': '当前焦点' }, [
    el('div', { class: 'm-sec-head m-focus-sec-head' }, [
      el('h2', { class: 'm-sec-title', text: '当前焦点' }),
      heroPool.length
        ? el('span', { class: 'm-sec-more', text: `${state.heroIdx + 1}/${heroPool.length}` })
        : null,
    ]),
    mobileFocusCard,
  ]);

  root.appendChild(mobilePulseCard);
  root.appendChild(el('div', { class: 'm-t2-split' }, [mobileFocusSec, mobileActionSec]));
  root.appendChild(mobileSchedSec);

  root.appendChild(heroSection);
  // 必须挂载后再绑定：此时 .cv / .cv-placeholder 才能 closest('.px-hero') 拿到整块 hero 作为监听范围
  if (heroStage && cur) {
    attachHeroCoverTilt(heroSection.querySelector('.cv, .cv-placeholder'));
  }

  // Section C: 待推进事项 (1 / 2 / 3 列平衡任务卡，无进度条)
  root.appendChild(
    el('section', { class: 'px-sec px-sec-tasks' }, [
      el('div', { class: 'px-sec-head' }, [
        el('div', null, [
          el('h2', { class: 'px-sec-title', text: '待推进事项' }),
          el('p', { class: 'px-sec-sub', text: '把今天最该盯的红灯、待发稿件和线索排在前面' }),
        ]),
        el('a', { class: 'px-sec-more', href: '#/works', text: '查看全部作品 →' }),
      ]),
      todoItems.length
        ? el(
            'div',
            {
              class:
                todoItems.length === 1
                  ? 'px-task-grid is-single'
                  : todoItems.length === 2
                    ? 'px-task-grid is-double'
                    : 'px-task-grid',
            },
            todoItems.slice(0, 3).map((it) =>
              el('article', { class: 'panel px-task-card' }, [
                el('div', { class: it.badge ? 'px-task-top has-badge' : 'px-task-top' }, [
                  makeIconTile(it.icon, it.tone),
                  el('div', { class: 'px-task-copy' }, [
                    el('div', { class: 'px-task-head' }, [
                      el('span', { class: 'px-task-title', text: it.label }),
                      el('span', { class: `px-task-cnt is-${it.tone || 'sky'}`, text: it.count }),
                      it.badge
                        ? el('span', { class: `px-task-badge ${it.badgeCls || 'chip chip-muted'}`, text: it.badge })
                        : null,
                    ]),
                    el('div', { class: 'px-task-sub', text: it.sub }),
                  ]),
                ]),
                el('div', { class: 'px-task-foot' }, [
                  el('span', { class: 'px-task-meta', text: it.meta }),
                  el('button', {
                    class: it.ctaCls || 'btn btn-coral-outline',
                    type: 'button',
                    text: it.ctaText || '去处理 →',
                    onClick: it.onClick,
                  }),
                ]),
              ])
            )
          )
        : makePastelCard(
            'mint',
            'check',
            '今日零阻塞：所有待发稿件与通道均处于正常态',
            '当前没有红灯拦截、知识库提醒或离线补发积压，可按排期推进新选题。',
            el('a', { class: 'btn btn-sm btn-soft', href: '#/inspirations', text: '去选题弹药库补稿 →' }),
            'heroStatus'
          ),
    ])
  );

  // Section D: 近期排期节奏 (4-column horizontal timeline strip)
  root.appendChild(
    el('section', { class: 'px-sec px-sec-timeline' }, [
      el('div', { class: 'px-sec-head' }, [
        el('div', null, [
          el('h2', { class: 'px-sec-title', text: '近期排期节奏' }),
          el('p', { class: 'px-sec-sub', text: '按日期看清哪天有稿、哪天待发，点击直达日历聚焦' }),
        ]),
        el('a', { class: 'px-sec-more', href: '#/calendar', text: '查看完整排期 →' }),
      ]),
      el('div', { class: 'panel px-timeline-panel' }, [
        el(
          'div',
          { class: 'px-timeline-grid' },
          schedDays.map(({ date: ds, isToday, list, pendN, desktopDots: uniqPlats }) => {
            const dow = weekNames[new Date(`${ds}T12:00:00+08:00`).getDay()];
            return el(
              'button',
              {
                class: isToday
                  ? list.length
                    ? 'px-tl-item is-today has-works'
                    : 'px-tl-item is-today is-empty'
                  : 'px-tl-item',
                type: 'button',
                onClick: () => {
                  state.calendarSelectedDay = ds;
                  state.pagers.calendar.page = 1;
                  location.hash = '#/calendar';
                },
              },
              [
                el('div', { class: 'px-tl-top' }, [
                  el('span', { class: 'px-tl-date' }, [
                    el('span', { class: 'px-tl-dot', 'aria-hidden': 'true' }),
                    `${ds.slice(5)} ${isToday ? '今天' : dow}`,
                  ]),
                  uniqPlats.length
                    ? el(
                        'span',
                        { class: 'cal-pill-dots' },
                        uniqPlats.map((pk) => el('span', { class: `dot-sw ${platMetaOf(pk).cls}` }))
                      )
                    : null,
                ]),
                el('div', {
                  class: 'px-tl-title',
                  text: list.length ? cleanTitle(list[0].title) : '当前排期空档',
                }),
                el('div', {
                  class: 'px-tl-meta',
                  text: !list.length
                    ? '可从选题弹药库补稿'
                    : pendN > 0
                      ? `共 ${list.length} 篇 · 待发 ${pendN}`
                      : `共 ${list.length} 篇 · 已全上线`,
                }),
              ]
            );
          })
        ),
      ]),
    ])
  );

  // Section E: 核心运营指标 (4-col KPI strip + Wide Mix Panel + 3x2 Platform Cards)
  const kpiRow = el('div', { class: 'px-kpi-grid' }, [
    el(
      'button',
      { class: 'px-kpi-card', type: 'button', onClick: () => navigateTarget('#/works') },
      [
        makeIconTile('chart', 'sky'),
        el('div', { class: 'px-kpi-body' }, [
          el('div', { class: 'px-kpi-lab', text: '累计阅读 / 播放量' }),
          el('div', { class: 'px-kpi-val' }, [
            el('span', { text: String(totalViews) }),
            el('span', { class: 'val-unit', text: '次' }),
          ]),
          el('div', { class: 'px-kpi-sub', text: '在用平台合计（不含粉丝数）' }),
        ]),
        el('span', { class: 'px-kpi-chev', 'aria-hidden': 'true', text: '›' }),
      ]
    ),
    el(
      'button',
      { class: 'px-kpi-card', type: 'button', onClick: () => navigateTarget('#/works') },
      [
        makeIconTile('check', 'mint'),
        el('div', { class: 'px-kpi-body' }, [
          el('div', { class: 'px-kpi-lab', text: '已上线作品' }),
          el('div', { class: 'px-kpi-val' }, [
            el('span', { text: String(ov.totals.published) }),
            el('span', { class: 'val-unit', text: '篇' }),
          ]),
          el('div', { class: 'px-kpi-sub', text: `全库共 ${ov.totals.works} 篇作品` }),
        ]),
        el('span', { class: 'px-kpi-chev', 'aria-hidden': 'true', text: '›' }),
      ]
    ),
    el(
      'button',
      { class: 'px-kpi-card', type: 'button', onClick: () => navigateTarget('#/qa') },
      [
        makeIconTile('spark', 'amber'),
        el('div', { class: 'px-kpi-body' }, [
          el('div', { class: 'px-kpi-lab', text: getQaPoolLabel() }),
          el('div', { class: 'px-kpi-val' }, [
            el('span', { text: String(sys.counts.qa_questions ?? 0) }),
            el('span', { class: 'val-unit', text: '题' }),
          ]),
          el('div', { class: 'px-kpi-sub', text: `待跟进线索 ${pendingLeads} 条` }),
        ]),
        el('span', { class: 'px-kpi-chev', 'aria-hidden': 'true', text: '›' }),
      ]
    ),
    el(
      'button',
      { class: 'px-kpi-card', type: 'button', onClick: () => navigateTarget('#/ops') },
      [
        makeIconTile(kbOffline || attHuman.length > 0 ? 'alert' : 'shield', kbOffline || attHuman.length > 0 ? 'coral' : 'mint'),
        el('div', { class: 'px-kpi-body' }, [
          el('div', { class: 'px-kpi-lab', text: '全站互动率与运维' }),
          el('div', { class: 'px-kpi-val' }, [el('span', { text: interRate })]),
          el('div', {
            class: 'px-kpi-sub',
            text: kbOffline
              ? `互动 ${totalInter} 次 · 知识库离线`
              : attHuman.length > 0
                ? `互动 ${totalInter} 次 · 需处理 ${attHuman.length} 条`
                : attAuto.length > 0
                  ? `互动 ${totalInter} 次 · AI 跟进 ${attAuto.length} 项`
                  : `互动 ${totalInter} 次 · 全通道正常`,
          }),
        ]),
        el('span', { class: 'px-kpi-chev', 'aria-hidden': 'true', text: '›' }),
      ]
    ),
  ]);

  // W247: PC 与移动端共用按播放/阅读次数降序的平台构成口径，并使用暗色可读图表色 chartColor
  const sortedActivePlats = buildSortedMixPlatforms(ov.platforms, totalViews);

  const compSegs = sortedActivePlats.map((x) => ({
    value: x.value,
    color: x.meta.chartColor || x.meta.color,
  }));

  const mixStrip = el('div', { class: 'panel px-mix-strip' }, [
    el('div', { class: 'px-mix-strip-head' }, [
      el('span', {
        class: 'px-mix-strip-title',
        text: `各平台阅读 / 播放构成 · 合计 ${totalViews} 次（不含粉丝数）`,
      }),
      el('span', { class: 'note', text: `截至 ${ov.today}` }),
    ]),
    makeSegmentedSvg(compSegs, totalViews, 10),
  ]);

  // W189-4: ≤1023px 占比构成条（与 PC 同序降序 + 第 4 名起 <6% 聚合 + 平台图例）
  const mobileMixKept = [];
  const mobileMixOther = [];
  sortedActivePlats.forEach((item, idx) => {
    if (idx < 3 || item.exactPct >= 6) {
      mobileMixKept.push({
        label: item.meta.label,
        cls: item.meta.cls,
        color: item.meta.chartColor || item.meta.color,
        value: item.value,
        pct: Math.round(item.exactPct),
      });
    } else {
      mobileMixOther.push(item);
    }
  });
  const mobileMixLegendItems = [...mobileMixKept];
  const mobileMixSegs = mobileMixKept.map((x) => ({ value: x.value, color: x.color }));
  if (mobileMixOther.length > 0) {
    const otherVal = mobileMixOther.reduce((s, x) => s + x.value, 0);
    const keptPctSum = mobileMixKept.reduce((s, x) => s + x.pct, 0);
    const otherPct = Math.max(0, 100 - keptPctSum);
    mobileMixSegs.push({ value: otherVal, color: 'var(--surface-hover)' });
    mobileMixLegendItems.push({
      label: `其余 ${mobileMixOther.length} 平台`,
      cls: 'is-other',
      color: 'var(--surface-hover)',
      value: otherVal,
      pct: otherPct,
    });
  }
  const mobileMixStrip = el('div', { class: 'm-mix-strip' }, [
    el('div', { class: 'm-mix-head' }, [
      el('span', { class: 'm-mix-title', text: `播放构成 · ${totalViews} 次` }),
      el('span', { class: 'm-mix-date', text: `截至 ${String(ov.today || '').slice(5)}` }),
    ]),
    el('div', { class: 'm-mix-bar' }, makeSegmentedSvg(mobileMixSegs, totalViews, 8)),
    mobileMixLegendItems.length
      ? el(
          'div',
          { class: 'm-mix-legend' },
          mobileMixLegendItems.map((it) =>
            el('span', { class: 'm-mix-item' }, [
              el('i', { class: `m-mix-dot ${it.cls}`, 'aria-hidden': 'true' }),
              el('span', { text: it.label }),
              el('b', { text: `${it.pct}%` }),
            ])
          )
        )
      : null,
  ]);

  const maxViews = Math.max(1, ...ov.platforms.map((p) => Number(p.latest_views || 0)));
  const platCards = el(
    'div',
    { class: 'cards' },
    ov.platforms.map((p) => {
      const meta = platMetaOf(p.platform);
      const v = Number(p.latest_views || 0);
      const ratio = v / maxViews;
      const pct = totalViews > 0 ? Math.round((v / totalViews) * 100) : 0;
      const meterPct = Math.max(0, Math.min(100, pct));
      const meterFillCls =
        v <= 0 || meterPct <= 0
          ? 'm-pc-meter-fill is-zero'
          : `m-pc-meter-fill wt-${Math.floor(meterPct / 10)} wo-${meterPct % 10}`;
      return el(
        'article',
        {
          class: `panel pc ${meta.cls}`,
          onClick: () => {
            state.worksTab = 'all';
            state.worksFilter = { platform: '', status: '', compliance_level: '', q: '' };
            location.hash = '#/works';
          },
        },
        [
          el('div', { class: 'nm' }, [
            makeBrandLogo(p.platform, 'md'),
            el('span', { class: 'nm-label', text: meta.label }),
            el('small', {
              text:
                p.total === 0
                  ? '暂无作品'
                  : p.published === p.total
                    ? `已上线 ${p.published} 篇`
                    : `上线 ${p.published} · 待发 ${p.total - p.published}`,
            }),
          ]),
          el('div', { class: 'val-with-unit' }, [
            el('span', { class: 'val', text: String(v) }),
            el('span', { class: 'val-unit', text: meta.unit }),
          ]),
          el('div', { class: 'sp' }, makeSparkSvg(meta.chartColor || meta.color, ratio)),
          el('div', { class: 'm-pc-meter', 'aria-hidden': 'true' }, [
            el('span', { class: meterFillCls, 'data-w': String(meterPct) }),
          ]),
          el('div', { class: 'pc-foot' }, [
            el('span', null, ['占比 ', el('b', { text: `${pct}%` })]),
            el('span', { class: 'pc-foot-sep', text: '·' }),
            el('span', { class: 'pc-foot-full' }, [
              '点赞 ',
              el('b', { text: String(p.latest_likes || 0) }),
              ' / 评论 ',
              el('b', { text: String(p.latest_comments || 0) }),
            ]),
            el('span', { class: 'pc-foot-short' }, [
              '赞 ',
              el('b', { text: String(p.latest_likes || 0) }),
              ' · 评 ',
              el('b', { text: String(p.latest_comments || 0) }),
            ]),
          ]),
        ]
      );
    })
  );

  // M2.9: Six-Platform Follower Growth Board (zero fake data; honest NULL handling)
  const followersData = ov.followers || { summary: { has_data: false }, by_platform: [] };
  const fSum = followersData.summary || {};
  const fPlats = Array.isArray(followersData.by_platform) ? followersData.by_platform : [];
  const fmtSigned = (n) => {
    if (n === null || n === undefined) return '暂无';
    const num = Number(n);
    return num > 0 ? `+${num}` : String(num);
  };

  const platModeBar = el('div', { class: 'plat-mode-bar' }, [
    el('div', { class: 'plat-mode-seg', role: 'tablist', 'aria-label': '各平台统计维度切换' }, [
      el('button', {
        type: 'button',
        role: 'tab',
        id: 'tab-plat-views',
        class: state.overviewPlatTab === 'views' ? 'on' : '',
        'aria-selected': state.overviewPlatTab === 'views' ? 'true' : 'false',
        text: '阅读 / 播放',
        onClick: () => {
          state.overviewPlatTab = 'views';
          renderRoute({ preserveScroll: true });
        },
      }),
      el('button', {
        type: 'button',
        role: 'tab',
        id: 'tab-plat-followers',
        class: state.overviewPlatTab === 'followers' ? 'on' : '',
        'aria-selected': state.overviewPlatTab === 'followers' ? 'true' : 'false',
        text: '粉丝增长',
        onClick: () => {
          state.overviewPlatTab = 'followers';
          renderRoute({ preserveScroll: true });
        },
      }),
    ]),
    el('div', { class: 'follower-summary-strip' }, [
      el('span', { text: '在用平台总粉丝' }),
      fSum.has_data
        ? el('b', { text: `${fSum.total_followers} 人` })
        : el('span', { class: 'muted', text: '暂无粉丝快照' }),
      fSum.has_data && fSum.yesterday_net !== null && fSum.yesterday_net !== undefined
        ? el('span', {
            class: Number(fSum.yesterday_net) >= 0 ? 'follower-delta-pos' : 'follower-delta-neg',
            text: `昨日净增 ${fmtSigned(fSum.yesterday_net)}`,
          })
        : fSum.has_data
          ? el('span', { class: 'muted', text: `已录入 ${fSum.platforms_with_data}/${fPlats.length || 5} 平台` })
          : null,
    ]),
  ]);

  let platBoardNodes = [mixStrip, mobileMixStrip, platCards];
  if (state.overviewPlatTab === 'followers') {
    const fHeroBar = el('div', { class: 'panel follower-hero-bar', id: 'follower-summary-card' }, [
      el('div', { class: 'follower-stat-cell' }, [
        el('span', { class: 'follower-stat-lab', text: '在用平台总粉丝数' }),
        el('span', { class: 'follower-stat-val' }, [
          el('span', { text: fSum.has_data ? String(fSum.total_followers) : '暂无数据' }),
          fSum.has_data ? el('span', { class: 'val-unit', text: '人' }) : null,
        ]),
        el('span', {
          class: 'follower-stat-sub',
          text: fSum.has_data ? `已覆盖 ${fSum.platforms_with_data} / ${fPlats.length || 5} 平台` : '等待巡检回传或下方手动校准',
        }),
      ]),
      el('div', { class: 'follower-stat-cell' }, [
        el('span', { class: 'follower-stat-lab', text: `昨日新增（${(fSum.yesterday_date || '').slice(5) || '昨日'}）` }),
        el('span', { class: 'follower-stat-val' }, [
          el('span', {
            class: fSum.yesterday_new !== null && fSum.yesterday_new !== undefined ? 'follower-delta-pos' : '',
            text:
              fSum.yesterday_new !== null && fSum.yesterday_new !== undefined
                ? `+${fSum.yesterday_new}`
                : '暂无数据',
          }),
          fSum.yesterday_new !== null && fSum.yesterday_new !== undefined ? el('span', { class: 'val-unit', text: '人' }) : null,
        ]),
        el('span', {
          class: 'follower-stat-sub',
          text:
            fSum.yesterday_unfollowed !== null && fSum.yesterday_unfollowed !== undefined
              ? `昨日取关 -${fSum.yesterday_unfollowed} 人`
              : '部分平台未提供取关明细',
        }),
      ]),
      el('div', { class: 'follower-stat-cell' }, [
        el('span', { class: 'follower-stat-lab', text: '昨日净增粉丝' }),
        el('span', { class: 'follower-stat-val' }, [
          el('span', {
            class:
              fSum.yesterday_net !== null && fSum.yesterday_net !== undefined
                ? Number(fSum.yesterday_net) >= 0
                  ? 'follower-delta-pos'
                  : 'follower-delta-neg'
                : '',
            text:
              fSum.yesterday_net !== null && fSum.yesterday_net !== undefined
                ? fmtSigned(fSum.yesterday_net)
                : '暂无数据',
          }),
          fSum.yesterday_net !== null && fSum.yesterday_net !== undefined ? el('span', { class: 'val-unit', text: '人' }) : null,
        ]),
        el('span', { class: 'follower-stat-sub', text: '按各平台昨日实采快照汇总' }),
      ]),
      el('div', { class: 'follower-stat-cell' }, [
        el('span', { class: 'follower-stat-lab', text: '近 7 天净增粉丝' }),
        el('span', { class: 'follower-stat-val' }, [
          el('span', {
            class:
              fSum.last_7d_net !== null && fSum.last_7d_net !== undefined
                ? Number(fSum.last_7d_net) >= 0
                  ? 'follower-delta-pos'
                  : 'follower-delta-neg'
                : '',
            text:
              fSum.last_7d_net !== null && fSum.last_7d_net !== undefined
                ? fmtSigned(fSum.last_7d_net)
                : '暂无数据',
          }),
          fSum.last_7d_net !== null && fSum.last_7d_net !== undefined ? el('span', { class: 'val-unit', text: '人' }) : null,
        ]),
        el('span', {
          class: 'follower-stat-sub',
          text:
            fSum.last_7d_new !== null && fSum.last_7d_new !== undefined
              ? `7 天累计新增 +${fSum.last_7d_new}${fSum.last_7d_unfollowed !== null && fSum.last_7d_unfollowed !== undefined ? ` / 取关 -${fSum.last_7d_unfollowed}` : ''}`
              : '按 7 天内已录快照实算',
        }),
      ]),
    ]);

    const followerCards = el(
      'div',
      { class: 'cards', id: 'follower-plat-cards' },
      fPlats.map((fp) => {
        const meta = platMetaOf(fp.platform);
        const y = fp.yesterday || {};
        const d7 = fp.last_7d || {};
        const hasY = y.new_followers !== null || y.unfollowed !== null || y.net_change !== null;
        const hasD7 = Number(d7.days_sampled || 0) > 0 && (d7.new_followers !== null || d7.net_change !== null);

        const yText = !hasY
          ? '暂无昨日快照'
          : y.unfollowed !== null
            ? `+${y.new_followers ?? 0} / -${y.unfollowed} · 净 ${fmtSigned(y.net_change)}`
            : `${y.new_followers !== null ? `+${y.new_followers}` : '—'} · 净 ${fmtSigned(y.net_change)}`;

        const d7Text = !hasD7
          ? '暂无 7 天快照'
          : d7.unfollowed !== null
            ? `+${d7.new_followers ?? 0} / -${d7.unfollowed} · 净 ${fmtSigned(d7.net_change)}`
            : `${d7.new_followers !== null ? `+${d7.new_followers}` : '—'} · 净 ${fmtSigned(d7.net_change)}`;

        return el('article', { class: `panel pc follower-card ${meta.cls}` }, [
          el('div', { class: 'nm' }, [
            makeBrandLogo(fp.platform, 'md'),
            el('span', { class: 'nm-label', text: meta.label }),
            el('small', { text: fp.latest_date ? `更新 ${fp.latest_date.slice(5)}` : '暂未录入' }),
          ]),
          el('div', { class: 'val-with-unit' }, [
            el('span', { class: 'val', text: fp.has_data ? String(fp.total_followers) : '暂无数据' }),
            fp.has_data ? el('span', { class: 'val-unit', text: '人' }) : null,
          ]),
          el('div', { class: 'follower-delta-list' }, [
            el('div', { class: 'follower-delta-row' }, [
              el('span', { class: 'follower-delta-k', text: '昨日' }),
              el('span', { class: 'follower-delta-v', text: yText }),
            ]),
            el('div', { class: 'follower-delta-row' }, [
              el('span', { class: 'follower-delta-k', text: '近 7 天' }),
              el('span', { class: 'follower-delta-v', text: d7Text }),
            ]),
            !fp.unfollowed_supported
              ? el('div', { class: 'follower-unavail', text: fp.has_data ? '未提供取关明细' : '等待后台快照或手动校准' })
              : null,
          ]),
        ]);
      })
    );

    let calDetails = null;
    if (isAdmin) {
      const fPlatSel = el(
        'select',
        { id: 'fc-platform', 'aria-label': '选择平台' },
        getFollowerFamilies().map((f) => el('option', { value: f.id, text: f.label }))
      );
      const fDateInp = el('input', { type: 'date', id: 'fc-date', value: ov.today, 'aria-label': '快照日期' });
      const fTotalInp = el('input', { type: 'number', id: 'fc-total', min: '0', placeholder: '必填，如 1280', 'aria-label': '总粉丝数' });
      const fNewInp = el('input', { type: 'number', id: 'fc-new', min: '0', placeholder: '选填，如 18', 'aria-label': '当日新增粉丝' });
      const fUnfInp = el('input', { type: 'number', id: 'fc-unf', min: '0', placeholder: '留空表示平台未提供', 'aria-label': '当日取关人数' });
      const fNetInp = el('input', { type: 'number', id: 'fc-net', placeholder: '留空将按新增减取关计算', 'aria-label': '当日净增粉丝' });

      const calSubmitBtn = el('button', { class: 'btn btn-sm btn-coral', type: 'submit', text: '保存粉丝快照' });
      const calForm = el(
        'form',
        {
          class: 'follower-cal-form',
          onSubmit: (ev) => {
            ev.preventDefault();
            const totalRaw = fTotalInp.value.trim();
            if (totalRaw === '') {
              showToast('请填写总粉丝数');
              return;
            }
            const item = {
              platform: fPlatSel.value,
              snapshot_date: fDateInp.value || ov.today,
              total_followers: Number.parseInt(totalRaw, 10),
            };
            if (fNewInp.value.trim() !== '') item.new_followers = Number.parseInt(fNewInp.value.trim(), 10);
            if (fUnfInp.value.trim() !== '') item.unfollowed = Number.parseInt(fUnfInp.value.trim(), 10);
            if (fNetInp.value.trim() !== '') item.net_change = Number.parseInt(fNetInp.value.trim(), 10);
            withBusyButton(calSubmitBtn, '保存中…', async () => {
              try {
                await apiFetch('/api/metrics/followers', { method: 'POST', body: { items: [item] } });
                showToast('已保存粉丝快照');
                await renderRoute({ preserveScroll: true });
              } catch (err) {
                showToast(formatActionErrorZh('保存', err));
              }
            });
          },
        },
        [
          el('div', { class: 'field' }, [el('label', { for: 'fc-platform', text: '平台' }), fPlatSel]),
          el('div', { class: 'field' }, [el('label', { for: 'fc-date', text: '统计日期' }), fDateInp]),
          el('div', { class: 'field' }, [el('label', { for: 'fc-total', text: '当前总粉丝数（人）' }), fTotalInp]),
          el('div', { class: 'field' }, [el('label', { for: 'fc-new', text: '新增粉丝（选填）' }), fNewInp]),
          el('div', { class: 'field' }, [el('label', { for: 'fc-unf', text: '取关人数（选填）' }), fUnfInp]),
          el('div', { class: 'field' }, [el('label', { for: 'fc-net', text: '净增粉丝（选填）' }), fNetInp]),
          el('div', { class: 'follower-cal-actions' }, [
            el('span', { class: 'muted', text: '所有数据均按实采入库，取关留空不会自动补 0。' }),
            calSubmitBtn,
          ]),
        ]
      );

      const calToggleLabel = el('span', { class: 'muted', text: '展开录入 ▾' });
      calDetails = el('details', { class: 'follower-cal-details', id: 'follower-manual-cal' }, [
        el('summary', null, [
          el('span', { text: '手动校准粉丝数' }),
          calToggleLabel,
        ]),
        calForm,
      ]);
      calDetails.addEventListener('toggle', () => {
        calToggleLabel.textContent = calDetails.open ? '收起 ▴' : '展开录入 ▾';
      });
    }

    if (!fSum.has_data) {
      const emptyGuideCard = el('div', { class: 'panel follower-empty-guide', id: 'follower-empty-guide' }, [
        el('div', { class: 'flex-row mb-8' }, [
          makeIconTile('spark', 'sky', 'sm'),
          el('div', null, [
            el('strong', { text: '暂未录入各平台粉丝快照' }),
            el('div', {
              class: 'muted',
              text: '支持社媒巡检自动回传粉丝数，也可直接展开下方表单手动校准，首条录入后立即展开多平台对比看板。',
            }),
          ]),
        ]),
        calDetails
          ? el('button', {
              class: 'btn btn-sm btn-coral-outline',
              type: 'button',
              text: '立即手动录入首条快照',
              onClick: () => {
                calDetails.open = true;
                calDetails.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
              },
            })
          : null,
      ]);
      platBoardNodes = [emptyGuideCard, calDetails];
    } else {
      platBoardNodes = [fHeroBar, followerCards, calDetails];
    }
  }

  root.appendChild(
    el('section', { class: 'px-sec px-sec-metrics' }, [
      el('div', { class: 'px-sec-head' }, [
        el('div', null, [
          el('h2', { class: 'px-sec-title', text: '核心运营指标与各平台表现' }),
          el('p', { class: 'px-sec-sub', text: '每项数据均标清统计口径与单位，点击任意卡片直达对应页面' }),
        ]),
      ]),
      kpiRow,
      platModeBar,
      ...platBoardNodes,
    ])
  );
}
