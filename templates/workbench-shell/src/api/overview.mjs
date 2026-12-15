import { sendJson } from '../http/errors.mjs';
import { todayShanghai } from '../lib/time.mjs';
import { familyOf, loadPlatformsConfig } from '../lib/rules-loader.mjs';
import { buildFollowersOverview } from './followers.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;
const COHORT_WINDOW_MS = 6 * 60 * 60 * 1000; // ±6h

const RED_ELIGIBLE_STATUSES = new Set(['drafting', 'ready', 'awaiting_publish', 'scheduled']);

export function isUnpublishedWork(w) {
  return w.status !== 'published' && w.status !== 'restricted' && Number(w.review_archived || 0) === 0;
}

export function isActiveRedWork(w) {
  return (
    RED_ELIGIBLE_STATUSES.has(w.status) &&
    Number(w.review_archived || 0) === 0 &&
    w.compliance_level === 'red'
  );
}

export function isOverdueWork(w, todayStr = todayShanghai()) {
  if (!w || !w.plan_date) return false;
  if (!isUnpublishedWork(w)) return false;
  return String(w.plan_date) < String(todayStr);
}

const READY_TO_PUBLISH_STATUSES = new Set(['awaiting_publish', 'ready', 'scheduled']);
const LIVE_STATUSES = new Set(['published', 'restricted']);
const IDEA_DRAFTING_STATUSES = new Set(['idea', 'drafting']);

/** 将 published_at（毫秒/秒时间戳或日期字符串）转为上海时区 YYYY-MM-DD；缺失返回 null */
export function publishedDateShanghai(publishedAt) {
  if (publishedAt === null || publishedAt === undefined || publishedAt === '') return null;
  if (typeof publishedAt === 'string') {
    const trimmed = publishedAt.trim();
    if (!trimmed) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    if (/^\d+$/.test(trimmed)) {
      const n = Number(trimmed);
      if (Number.isFinite(n) && n > 0) return todayShanghai(n < 1e12 ? n * 1000 : n);
    }
    const parsed = Date.parse(trimmed);
    if (!Number.isNaN(parsed)) return todayShanghai(parsed);
    return null;
  }
  const n = Number(publishedAt);
  if (!Number.isFinite(n) || n <= 0) return null;
  return todayShanghai(n < 1e12 ? n * 1000 : n);
}

/**
 * 判断作品是否应进入今日总览 Hero 池（W241 口径）：
 * - 已归档（review_archived = 1）一律排除
 * - 待发布（ready / awaiting_publish / scheduled）：未归档即保留，绝不误伤
 * - 今日已上线（published / restricted）：仅保留上海时区 published_at 为今天（无 published_at 时回退 plan_date === today）
 * - 今日待办（idea / drafting 等）：仅保留 plan_date === today
 */
export function isHeroEligibleWork(w, todayStr = todayShanghai()) {
  if (!w) return false;
  if (Number(w.review_archived || 0) === 1) return false;
  const today = String(todayStr || todayShanghai());
  if (READY_TO_PUBLISH_STATUSES.has(w.status)) return true;
  if (LIVE_STATUSES.has(w.status)) {
    const pubDate = publishedDateShanghai(w.published_at);
    if (pubDate) return pubDate === today;
    return String(w.plan_date || '') === today;
  }
  return String(w.plan_date || '') === today;
}

export function selectHeroWorks(works, limit = 12, todayStr = todayShanghai()) {
  const list = (Array.isArray(works) ? works : []).filter((w) => isHeroEligibleWork(w, todayStr));
  // 四档严格分流：0 待人工发布 -> 1 今日已上线 -> 2 今日选题/制作中 -> 3 已归档（已在上游过滤）
  const tierOf = (w) => {
    const archived = Number(w.review_archived || 0) === 1;
    if (archived) return 3;
    if (READY_TO_PUBLISH_STATUSES.has(w.status)) return 0;
    if (LIVE_STATUSES.has(w.status)) return 1;
    if (IDEA_DRAFTING_STATUSES.has(w.status)) return 2;
    return 2;
  };
  list.sort((a, b) => {
    const ta = tierOf(a);
    const tb = tierOf(b);
    if (ta !== tb) return ta - tb;
    if (ta === 0 || ta === 2) {
      const ra = a.compliance_level === 'red' ? 0 : 1;
      const rb = b.compliance_level === 'red' ? 0 : 1;
      if (ra !== rb) return ra - rb;
      const oa = isOverdueWork(a, todayStr) ? 0 : 1;
      const ob = isOverdueWork(b, todayStr) ? 0 : 1;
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
  });
  return list.slice(0, limit);
}

function pickCohortSample(samples, publishedAt, dayN) {
  if (!publishedAt || !samples.length) return null;
  const target = publishedAt + dayN * DAY_MS;
  let best = null;
  let bestDist = Infinity;
  for (const s of samples) {
    const dist = Math.abs(Number(s.sampled_at) - target);
    if (dist <= COHORT_WINDOW_MS && dist < bestDist) {
      bestDist = dist;
      best = s;
    }
  }
  if (!best) return null;
  return {
    views: best.views,
    likes: best.likes,
    favorites: best.favorites,
    comments: best.comments,
    sampled_at: best.sampled_at,
  };
}

export function handleOverview(ctx, req, res) {
  if (req.headers.authorization) {
    ctx.auth.requireBotAuth(req);
  } else {
    ctx.auth.requireBrowserAuth(req);
  }
  const works = ctx.db.prepare('SELECT * FROM works').all();
  const samples = ctx.db.prepare('SELECT * FROM metric_samples ORDER BY sampled_at ASC').all();
  const pendingLeadsCount = Number(
    ctx.db.prepare("SELECT COUNT(*) AS c FROM leads WHERE status = 'new'").get().c || 0
  );
  const outboxPending = Number(
    ctx.db.prepare("SELECT COUNT(*) AS c FROM kb_outbox WHERE state = 'pending'").get().c || 0
  );

  const samplesByWork = new Map();
  for (const s of samples) {
    if (!samplesByWork.has(s.work_id)) samplesByWork.set(s.work_id, []);
    samplesByWork.get(s.work_id).push(s);
  }

  let awaitingPublish = 0;
  let published = 0;
  let failWorks = 0;
  let warnWorks = 0;
  let reviewArchived = 0;

  const platformFamilies = loadPlatformsConfig().families || [];
  const byFamily = {};
  for (const f of platformFamilies) {
    byFamily[f.id] = {
      platform: f.id,
      label: f.label,
      total: 0,
      published: 0,
      awaiting_publish: 0,
      drafting: 0,
      fail_count: 0,
      latest_views: 0,
      latest_likes: 0,
      latest_comments: 0,
    };
  }

  const cohorts = [];
  for (const w of works) {
    const famKey = familyOf(w.platform);
    const card = famKey ? byFamily[famKey] : null;
    const archived = Number(w.review_archived || 0) === 1;
    const activeRed = isActiveRedWork(w);
    if (card) {
      const isUnpubArchived = archived && w.status !== 'published' && w.status !== 'restricted';
      if (!isUnpubArchived) card.total += 1;
      if (w.status === 'published') card.published += 1;
      if (w.status === 'awaiting_publish' && !archived) card.awaiting_publish += 1;
      if ((w.status === 'drafting' || w.status === 'idea' || w.status === 'ready') && !archived) card.drafting += 1;
      if (activeRed) card.fail_count += 1;
    }
    if (w.status === 'awaiting_publish' && !archived) awaitingPublish += 1;
    if (w.status === 'published') published += 1;
    if (archived) reviewArchived += 1;
    if (activeRed) failWorks += 1;
    if (!archived && isUnpublishedWork(w) && w.compliance_level === 'yellow') warnWorks += 1;

    const wSamples = samplesByWork.get(w.id) || [];
    if (wSamples.length > 0 && card) {
      const last = wSamples[wSamples.length - 1];
      card.latest_views += Number(last.views || 0);
      card.latest_likes += Number(last.likes || 0);
      card.latest_comments += Number(last.comments || 0);
    }

    if (w.status === 'published' || w.status === 'restricted') {
      const latest = wSamples.length ? wSamples[wSamples.length - 1] : null;
      cohorts.push({
        work_id: w.id,
        platform: w.platform,
        title: w.title,
        published_at: w.published_at,
        d1: pickCohortSample(wSamples, w.published_at, 1),
        d3: pickCohortSample(wSamples, w.published_at, 3),
        d7: pickCohortSample(wSamples, w.published_at, 7),
        latest: latest
          ? {
              views: latest.views,
              likes: latest.likes,
              favorites: latest.favorites,
              comments: latest.comments,
              sampled_at: latest.sampled_at,
            }
          : null,
      });
    }
  }

  const today = todayShanghai();
  const headline =
    `今日 ${today}：共 ${works.length} 件作品（已发布 ${published}，待发布 ${awaitingPublish}），` +
    `合规红灯 ${failWorks} / 黄灯 ${warnWorks}，待跟进高意向线索 ${pendingLeadsCount} 条` +
    (outboxPending > 0 ? `，知识库待补发 ${outboxPending} 条` : '') +
    '。';

  const heroWorks = selectHeroWorks(works, 12, today);
  const followers = buildFollowersOverview(ctx.db, today);
  const gapUnfillable =
    typeof ctx.privateHooks?.readActiveGapUnfillable === 'function'
      ? ctx.privateHooks.readActiveGapUnfillable(ctx.db, today)
      : [];

  sendJson(res, 200, {
    today,
    headline,
    hero_work_ids: heroWorks.map((w) => w.id),
    gap_unfillable: gapUnfillable,
    totals: {
      works: works.length,
      published,
      awaiting_publish: awaitingPublish,
      compliance_red: failWorks,
      compliance_yellow: warnWorks,
      review_archived: reviewArchived,
      pending_leads: pendingLeadsCount,
      kb_outbox_pending: outboxPending,
    },
    platforms: platformFamilies.map((f) => byFamily[f.id]),
    followers,
    cohorts,
  });
}
