import fs from 'node:fs';
import path from 'node:path';
import { addDays, nowMs, todayShanghai } from './time.mjs';
import { ulid } from './ulid.mjs';
import { assertTransition } from './state-machine.mjs';
import { getShanghaiDateTimeParts } from './red-check-scheduler.mjs';
import {
  isEgoLiteRunning,
  resolveEgoBrowserInfo,
  runEgoDetectScript,
} from './media-probe.mjs';
import { familyOf, variantsOfFamily } from './rules-loader.mjs';
import { PUBLISH_DETECT_STATUS_LABELS } from './zh-codes.mjs';
import {
  DEEP_CONNECTOR_IDS,
  buildEgoDeepDetectScriptForPlatforms,
  collectAllowedOutboundHosts,
  countEnabledConnectors,
  getAllConnectors,
  getConnector,
  getLightConnectors,
  matchConnectorStrongId,
  normalizePlatformTitlePrefix,
  normalizePlatformUrl,
  notifyConnectorWorkPublished,
  splitPlatformTitles,
  splitWechatMultiTitles,
} from '../adapters/platforms/index.mjs';
import {
  autoArchivePublishedRedWork,
  isAllowedHostForPlatform,
  parsePublishedAtMs,
  reconcilePublishedRedWorks,
} from '../api/works.mjs';
import { invalidateFaultsCache } from '../api/ops.mjs';
import { isWorkLedgerMissing } from '../importers/ledger-reconcile.mjs';
import { WbError } from '../http/errors.mjs';

export { splitWechatMultiTitles };

export const PUBLISH_DETECT_LEASE_KEY = 'publish_detect_lease';
export const PUBLISH_DETECT_STATE_KEY = 'publish_detect_state';
export const PUBLISH_DETECT_BREAKERS_KEY = 'publish_detect_breakers';
export const PUBLISH_DETECT_DEEP_QUOTA_PREFIX = 'publish_detect_deep_quota:';
export const AUTO_PUBLISH_PREV_PREFIX = 'auto_publish_prev:';
export const EDIT_WINDOW_MISSING_PREFIX = 'edit_window_missing_streak:';
export const DAILY_SETTLEMENT_PREFIX = 'daily_settlement:';

// 出站白名单由各平台连接器声明的 allowedHosts 动态汇总，拒绝任何未声明域名
export const ALLOWED_OUTBOUND_HOSTS = collectAllowedOutboundHosts();
export const DEEP_PLATFORM_FAMILIES = DEEP_CONNECTOR_IDS;

const DEFAULT_BREAKER_HOURS = 24;
const DEFAULT_LEASE_TTL_MS = 120_000;
const PENDING_STATUSES = ['ready', 'awaiting_publish', 'scheduled'];
const WAKE_GAP_MS = 5 * 60 * 1000;
const CATCHUP_WINDOW_MIN = 15;
const SLOT_HISTORY_KEEP_DAYS = 7;

// 12:00 - 23:45 每 30 分钟一次（含 23:45 末班轻查，共 25 槽）
export const DEFAULT_LIGHT_SLOTS = Object.freeze([
  '12:00', '12:30', '13:00', '13:30', '14:00', '14:30',
  '15:00', '15:30', '16:00', '16:30', '17:00', '17:30',
  '18:00', '18:30', '19:00', '19:30', '20:00', '20:30',
  '21:00', '21:30', '22:00', '22:30', '23:00', '23:30',
  '23:45',
]);
export const DEFAULT_DEEP_SLOTS = Object.freeze(['14:30', '18:30', '21:30', '23:40']);
export const DEFAULT_SETTLEMENT_SLOT = '00:05';

function readKv(db, key) {
  try {
    const row = db.prepare('SELECT value_json FROM workbench_kv WHERE key = ?').get(key);
    return row && row.value_json ? JSON.parse(String(row.value_json)) : null;
  } catch {
    return null;
  }
}

function writeKv(db, key, value) {
  const ts = nowMs();
  db.prepare(
    `INSERT INTO workbench_kv(key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).run(key, JSON.stringify(value), ts);
}

function deleteKv(db, key) {
  try {
    db.prepare('DELETE FROM workbench_kv WHERE key = ?').run(key);
  } catch {
    // ignore
  }
}

function parseReserveNightSlot(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return { count: Math.max(0, Math.min(4, Math.trunc(raw))), hour: '22:00' };
  }
  if (raw && typeof raw === 'object') {
    const count = Number.isFinite(Number(raw.count)) ? Math.max(0, Math.min(4, Math.trunc(Number(raw.count)))) : 1;
    const hour = /^\d{2}:\d{2}$/.test(String(raw.hour || '').trim()) ? String(raw.hour).trim() : '22:00';
    return { count, hour };
  }
  return { count: 1, hour: '22:00' };
}

export function readEffectivePublishDetectConfig(cfg = {}) {
  const next = cfg?.publishDetect && typeof cfg.publishDetect === 'object' ? cfg.publishDetect : {};
  const legacy = cfg?.publish_detect && typeof cfg.publish_detect === 'object' ? cfg.publish_detect : {};

  const enabled =
    next.enabled !== undefined
      ? Boolean(next.enabled)
      : legacy.enabled !== undefined
        ? Boolean(legacy.enabled)
        : true;

  const lightSlots =
    Array.isArray(next.lightSlots) && next.lightSlots.length > 0
      ? next.lightSlots.map((s) => String(s).trim()).filter(Boolean)
      : [...DEFAULT_LIGHT_SLOTS];

  const deepRaw = next.deep && typeof next.deep === 'object' ? next.deep : {};
  const deepSlots =
    Array.isArray(deepRaw.slots) && deepRaw.slots.length > 0
      ? deepRaw.slots.map((s) => String(s).trim()).filter(Boolean)
      : Array.isArray(legacy.deep_times) && legacy.deep_times.length > 0
        ? legacy.deep_times.map((s) => String(s).trim()).filter(Boolean)
        : [...DEFAULT_DEEP_SLOTS];

  const maxDailyRuns = Number.isFinite(Number(deepRaw.maxDailyRuns))
    ? Math.max(0, Math.min(12, Math.trunc(Number(deepRaw.maxDailyRuns))))
    : 4;

  const reserveNightSlot = parseReserveNightSlot(deepRaw.reserveNightSlot);
  const egoBrowserBin =
    deepRaw.egoBrowserBin !== undefined
      ? String(deepRaw.egoBrowserBin || '').trim()
      : String(legacy.ego_browser_bin || '').trim();

  const breakerHours = Number.isFinite(Number(next.breakerHours))
    ? Math.max(1, Math.min(168, Math.trunc(Number(next.breakerHours))))
    : DEFAULT_BREAKER_HOURS;

  const settlementTime = String(next.settlementTime || legacy.settlement_time || DEFAULT_SETTLEMENT_SLOT).trim();

  return {
    enabled,
    tickIntervalSec: Number.isFinite(Number(next.tickIntervalSec)) ? Number(next.tickIntervalSec) : 30,
    lightSlots,
    deep: {
      enabled: Boolean(deepRaw.enabled),
      maxDailyRuns,
      reserveNightSlot,
      slots: deepSlots,
      egoBrowserBin,
    },
    match: {
      l4Fallback: Boolean(next.match?.l4Fallback === true),
    },
    settlementTime,
    breakerHours,
    connectors: {
      ...(legacy.connectors && typeof legacy.connectors === 'object' ? legacy.connectors : {}),
      ...(next.connectors && typeof next.connectors === 'object' ? next.connectors : {}),
    },
  };
}

export function statusLabelZh(code) {
  const key = String(code || '').trim();
  return PUBLISH_DETECT_STATUS_LABELS[key] || PUBLISH_DETECT_STATUS_LABELS.degraded || '状态待核对';
}

// ============ 租约与熔断 ============

export function acquirePublishDetectLease(db, { owner = 'scheduler', ttlMs = DEFAULT_LEASE_TTL_MS, now = nowMs() } = {}) {
  const row = readKv(db, PUBLISH_DETECT_LEASE_KEY);
  if (row && Number(row.expires_at) > now && row.owner !== owner) {
    return false;
  }
  writeKv(db, PUBLISH_DETECT_LEASE_KEY, { owner, expires_at: now + ttlMs });
  return true;
}

export function releasePublishDetectLease(db) {
  deleteKv(db, PUBLISH_DETECT_LEASE_KEY);
}

export function readBreakers(db) {
  const raw = readKv(db, PUBLISH_DETECT_BREAKERS_KEY);
  return raw && typeof raw === 'object' ? raw : {};
}

export function isPlatformBreakerOpen(db, family, now = nowMs()) {
  const b = readBreakers(db)[family];
  return Boolean(b && Number(b.open_until || 0) > now);
}

export function tripPlatformBreaker(
  db,
  family,
  reason,
  { now = nowMs(), breakerHours = DEFAULT_BREAKER_HOURS, audit = null, traceId = null } = {}
) {
  const all = readBreakers(db);
  const openUntil = now + Math.max(1, Number(breakerHours || DEFAULT_BREAKER_HOURS)) * 3600 * 1000;
  all[family] = { open_until: openUntil, reason: String(reason || 'risk_blocked'), updated_at: now };
  writeKv(db, PUBLISH_DETECT_BREAKERS_KEY, all);
  audit?.record?.({
    traceId: traceId || ulid(),
    actorRole: 'system',
    actorLabel: 'publish-detect',
    action: 'publish_detect_breaker',
    targetType: 'platform',
    targetId: family,
    result: 'error',
    code: 'DETECT_BREAKER_OPEN',
    detail: { family, reason: String(reason || ''), open_until: openUntil },
  });
  return openUntil;
}

// ============ 全局单日深查配额闸门（§11.2 P0-2 / N-2） ============

export function readDeepQuota(db, cfg, { now = nowMs() } = {}) {
  const pd = readEffectivePublishDetectConfig(cfg);
  const max = pd.deep.maxDailyRuns;
  const reserve = pd.deep.reserveNightSlot;
  const { hhmm, slot } = getShanghaiDateTimeParts(new Date(now));
  const dateStr = slot.slice(0, 10);
  const kvKey = `${PUBLISH_DETECT_DEEP_QUOTA_PREFIX}${dateStr}`;
  const rec = readKv(db, kvKey) || { date: dateStr, used: 0, max, history: [] };
  const used = Number(rec.used || 0);
  const remaining = Math.max(0, max - used);
  const beforeUnlock = hhmm < reserve.hour;
  const softCap = Math.max(0, max - reserve.count);
  const reservedActive = beforeUnlock && reserve.count > 0 && used >= softCap && used < max;

  return {
    date: dateStr,
    hhmm,
    kvKey,
    used,
    max,
    remaining,
    reserve_night_slot: reserve,
    reserveNightSlot: reserve,
    reserved_active: reservedActive,
    reservedActive,
    history: Array.isArray(rec.history) ? rec.history : [],
  };
}

export function evaluateDeepQuota(db, cfg, { kind = 'slot', now = nowMs() } = {}) {
  const q = readDeepQuota(db, cfg, { now });
  const reserve = q.reserve_night_slot;
  if (q.used >= q.max) {
    return {
      ...q,
      allowed: false,
      status: 'deep_quota_exhausted',
      reason: 'daily_max_reached',
      message_zh: `今日深查次数已达上限 ${q.used}/${q.max}`,
    };
  }
  const beforeUnlock = q.hhmm < reserve.hour;
  const softCap = Math.max(0, q.max - reserve.count);
  // §11.2 N-2：在 22:00（reserve.hour）前，累计已用达到 max - count（3 次）时，
  // 手动确认、错误降级及非末班深查请求均不得动用最后 1 次末班保底配额
  if (beforeUnlock && reserve.count > 0 && q.used >= softCap) {
    return {
      ...q,
      allowed: false,
      status: 'deep_quota_exhausted',
      reason: 'reserved_for_night_slot',
      message_zh: `剩余 ${q.remaining}/${q.max} 次已为 23:40 末班保留，${reserve.hour} 后放开`,
    };
  }
  return {
    ...q,
    allowed: true,
    kind,
    status: 'ok',
    reason: null,
    message_zh: '',
  };
}

export function consumeDeepQuota(db, cfg, { kind = 'slot', platforms = [], now = nowMs() } = {}) {
  const q = readDeepQuota(db, cfg, { now });
  const nextUsed = q.used + 1;
  const nextHistory = [
    ...q.history.slice(-19),
    {
      at: now,
      hhmm: q.hhmm,
      kind,
      platforms: Array.isArray(platforms) ? [...platforms] : [],
    },
  ];
  writeKv(db, q.kvKey, {
    date: q.date,
    used: nextUsed,
    max: q.max,
    history: nextHistory,
  });
  return {
    ...q,
    used: nextUsed,
    remaining: Math.max(0, q.max - nextUsed),
    history: nextHistory,
  };
}

// ============ 平台家族与标题归一化 ============

export function familyOfWorkPlatform(platform) {
  return familyOf(platform);
}

export function normalizeHttpsUrl(raw) {
  return normalizePlatformUrl(raw);
}

export function normalizeDetectTitle(raw, platform = '') {
  let s = normalizePlatformTitlePrefix(raw, platform);
  if (!s) return '';
  // 去掉发布后附加的 #话题 标签
  s = s.replace(/#[^\s#]{1,30}/g, ' ');
  // 去掉常见开头的装饰标签如【实测】【干货】
  s = s.replace(/^(?:【[^】]{1,12}】|\[[^\]]{1,12}\])\s*/g, '');
  // 去标点、符号、空白并转小写
  return s.replace(/[\s\p{P}\p{S}]+/gu, '').toLowerCase();
}

export function bigramDice(a, b) {
  const s1 = String(a || '');
  const s2 = String(b || '');
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.length < 2 || s2.length < 2) {
    return s1 === s2 ? 1 : 0;
  }
  const grams = new Map();
  for (let i = 0; i < s1.length - 1; i += 1) {
    const g = s1.slice(i, i + 2);
    grams.set(g, (grams.get(g) || 0) + 1);
  }
  let inter = 0;
  for (let i = 0; i < s2.length - 1; i += 1) {
    const g = s2.slice(i, i + 2);
    const cnt = grams.get(g) || 0;
    if (cnt > 0) {
      inter += 1;
      grams.set(g, cnt - 1);
    }
  }
  return (2 * inter) / (s1.length - 1 + (s2.length - 1));
}

function platformCompatible(remotePlatform, workPlatform) {
  if (!remotePlatform || !workPlatform) return false;
  if (remotePlatform === workPlatform) return true;
  const members = variantsOfFamily(remotePlatform);
  return members.includes(workPlatform);
}

function isWithinPublishWindow(remotePublishedAt, workPlanDate, todayStr, now) {
  const ts = parsePublishedAtMs(remotePublishedAt);
  if (ts === null) return false;
  if (ts > now + 15 * 60 * 1000) return false;
  const anchorDate = workPlanDate || todayStr;
  const prevDay = addDays(anchorDate, -1) || anchorDate;
  const startMs = Date.parse(`${prevDay}T12:00:00+08:00`);
  const todayPrev = addDays(todayStr, -1) || todayStr;
  const minWindowMs = Math.min(startMs, Date.parse(`${todayPrev}T12:00:00+08:00`));
  return ts >= minWindowMs;
}

function collectLocalNormTitles(work) {
  const out = new Set();
  const baseParts = splitPlatformTitles(work.title, work.platform);
  for (const part of baseParts) {
    const n = normalizeDetectTitle(part, work.platform);
    if (n) out.add(n);
  }
  if (work.short_title) {
    const nShort = normalizeDetectTitle(work.short_title, work.platform);
    if (nShort) out.add(nShort);
  }
  return [...out];
}

function collectRemoteNormTitles(remote) {
  const out = new Set();
  const rawList = [remote.title, remote.short_title, ...(Array.isArray(remote.sub_titles) ? remote.sub_titles : [])];
  for (const raw of rawList) {
    if (!raw) continue;
    const n = normalizeDetectTitle(raw, remote.platform);
    if (n) out.add(n);
  }
  return [...out];
}

function scorePair(remote, work) {
  // L1: 强 ID 精确匹配（连接器强 ID 钩子 + platform_ref）
  if (matchConnectorStrongId(work, remote)) {
    return { level: 'L1_ID', score: 1.0 };
  }
  if (work.platform_ref && remote.platform_ref && String(work.platform_ref) === String(remote.platform_ref)) {
    return { level: 'L1_ID', score: 1.0 };
  }

  const localNorms = collectLocalNormTitles(work);
  const remoteNorms = collectRemoteNormTitles(remote);
  if (localNorms.length === 0 || remoteNorms.length === 0) {
    return { level: null, score: 0 };
  }

  // L2: 归一化精确或包含匹配
  for (const ln of localNorms) {
    for (const rn of remoteNorms) {
      if (ln === rn) return { level: 'L2_EXACT', score: 0.98 };
      const shorter = ln.length <= rn.length ? ln : rn;
      const longer = ln.length <= rn.length ? rn : ln;
      if (shorter.length >= 8 && longer.includes(shorter)) {
        return { level: 'L2_CONTAINS', score: 0.95 };
      }
    }
  }

  // L3: 2-gram Dice 相似度
  let best = 0;
  for (const ln of localNorms) {
    for (const rn of remoteNorms) {
      const d = bigramDice(ln, rn);
      if (d > best) best = d;
    }
  }
  if (best >= 0.65) {
    return { level: 'L3_DICE', score: Number(best.toFixed(4)) };
  }
  return { level: null, score: Number(best.toFixed(4)) };
}

/**
 * 严格两轮一对一高置信匹配（§11.5 P1-1）：
 * - 第一轮：仅 L1_ID / L2_EXACT / L2_CONTAINS / L3_DICE，按分降序分配并立即移出剩余池
 * - 第二轮：仅当 l4Fallback === true 时启用（默认 false），在剩余池上按子平台判单日唯一 && Dice >= 0.30
 */
export function matchRemoteWorksToLocal(
  remoteItems,
  localCandidates,
  {
    todayStr = todayShanghai(),
    now = nowMs(),
    existingRefs = new Set(),
    existingUrls = new Set(),
    l4Fallback = false,
  } = {}
) {
  const candidates = Array.isArray(localCandidates) ? localCandidates : [];
  const remotes = (Array.isArray(remoteItems) ? remoteItems : []).filter((r) => {
    if (!r || !r.platform) return false;
    if (r.platform_ref && existingRefs.has(`${familyOfWorkPlatform(r.platform)}:${r.platform_ref}`)) return false;
    const normUrl = normalizeHttpsUrl(r.url);
    if (normUrl && existingUrls.has(normUrl)) return false;
    return true;
  });

  const matched = [];
  const usedWorkIds = new Set();
  const usedRemoteIdx = new Set();

  // 第一轮：高置信 L1 / L2 / L3
  const scoredEdges = [];
  for (let rIdx = 0; rIdx < remotes.length; rIdx += 1) {
    const r = remotes[rIdx];
    const workScores = [];
    for (const w of candidates) {
      if (!platformCompatible(r.platform, w.platform)) continue;
      if (!isWithinPublishWindow(r.published_at, w.plan_date, todayStr, now)) continue;
      const res = scorePair(r, w);
      workScores.push({ rIdx, r, w, level: res.level, score: res.score });
    }
    workScores.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const aToday = a.w.plan_date === todayStr ? 1 : 0;
      const bToday = b.w.plan_date === todayStr ? 1 : 0;
      return bToday - aToday;
    });

    const top = workScores[0];
    const second = workScores[1];
    if (!top || !top.level) continue;
    // L3 要求领先次高 >= 0.15，防止近似双稿误绑
    if (top.level === 'L3_DICE' && second && top.score - second.score < 0.15) {
      continue;
    }
    scoredEdges.push(top);
  }

  scoredEdges.sort((a, b) => b.score - a.score);
  for (const edge of scoredEdges) {
    if (usedWorkIds.has(edge.w.id) || usedRemoteIdx.has(edge.rIdx)) continue;
    usedWorkIds.add(edge.w.id);
    usedRemoteIdx.add(edge.rIdx);
    matched.push({
      work: edge.w,
      remote: edge.r,
      level: edge.level,
      score: edge.score,
    });
  }

  // 第二轮：仅在显式开启 l4Fallback 时，在第一轮剩余池上做单日唯一兜底
  if (l4Fallback === true) {
    const remainingWorksByPlat = new Map();
    for (const w of candidates) {
      if (usedWorkIds.has(w.id) || w.plan_date !== todayStr) continue;
      if (!remainingWorksByPlat.has(w.platform)) remainingWorksByPlat.set(w.platform, []);
      remainingWorksByPlat.get(w.platform).push(w);
    }
    for (const [plat, wList] of remainingWorksByPlat.entries()) {
      if (wList.length !== 1) continue;
      const w = wList[0];
      const platRemotes = [];
      for (let rIdx = 0; rIdx < remotes.length; rIdx += 1) {
        if (usedRemoteIdx.has(rIdx)) continue;
        const r = remotes[rIdx];
        if (!platformCompatible(r.platform, plat)) continue;
        if (!isWithinPublishWindow(r.published_at, w.plan_date, todayStr, now)) continue;
        if (todayShanghai(parsePublishedAtMs(r.published_at)) !== todayStr) continue;
        platRemotes.push({ rIdx, r });
      }
      if (platRemotes.length !== 1) continue;
      const { rIdx, r } = platRemotes[0];
      const res = scorePair(r, w);
      if (res.score >= 0.3) {
        usedWorkIds.add(w.id);
        usedRemoteIdx.add(rIdx);
        matched.push({ work: w, remote: r, level: 'L4_SINGLE_DAY', score: res.score });
      }
    }
  }

  const unmatchedRemote = [];
  for (let rIdx = 0; rIdx < remotes.length; rIdx += 1) {
    if (!usedRemoteIdx.has(rIdx)) {
      unmatchedRemote.push(remotes[rIdx]);
    }
  }

  return { matched, unmatchedRemote };
}

// ============ 安全受限出站 HTTP 封装（仅允许连接器白名单域名） ============

export async function defaultWhitelistedFetch(rawUrl, init = {}) {
  const parsed = new URL(String(rawUrl));
  if (parsed.protocol !== 'https:' || !ALLOWED_OUTBOUND_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error(`Blocked outbound host: ${parsed.hostname}`);
  }
  return fetch(parsed.toString(), {
    signal: AbortSignal.timeout(12_000),
    ...init,
  });
}

// ============ 深查通道：ego-lite 隔离 taskSpace 只读探测（§11.3 P1-11 / P0-4） ============

export function buildEgoDeepDetectScript(platforms, spaceName) {
  return buildEgoDeepDetectScriptForPlatforms(platforms, spaceName);
}

export async function detectDeepViaEgo(
  db,
  cfg,
  families,
  {
    now = nowMs(),
    audit = null,
    traceId = null,
    egoRunner = runEgoDetectScript,
    egoRunningCheck = isEgoLiteRunning,
    resolveOpts = null,
    breakerHours = null,
    quotaKind = null,
    enforceQuota = false,
  } = {}
) {
  const startedAt = Date.now();
  const pdCfg = readEffectivePublishDetectConfig(cfg);
  const effBreakerHours = breakerHours ?? pdCfg.breakerHours;
  const deepTargets = [];
  const channelMap = {};

  for (const fam of families) {
    const conn = getConnector(fam);
    if (!conn || !conn.supportsDeep) continue;
    if (isPlatformBreakerOpen(db, fam, now)) {
      channelMap[fam] = { status: 'breaker_open', status_label_zh: statusLabelZh('breaker_open') };
      continue;
    }
    deepTargets.push(fam);
  }

  if (deepTargets.length === 0) {
    return {
      ok: true,
      skipped: 'no_pending_deep_platforms',
      items: [],
      channels: channelMap,
      duration_ms: Date.now() - startedAt,
    };
  }

  const runtimePlatform = resolveOpts?.platform || process.platform;
  if (runtimePlatform === 'linux') {
    for (const fam of deepTargets) {
      channelMap[fam] = { status: 'unsupported_os', status_label_zh: statusLabelZh('unsupported_os') };
    }
    return {
      ok: true,
      skipped: 'unsupported_os',
      items: [],
      channels: channelMap,
      duration_ms: Date.now() - startedAt,
    };
  }

  const configuredBin = pdCfg.deep.egoBrowserBin || '';
  const shouldStrictlyResolveBin = egoRunner === runEgoDetectScript || (resolveOpts && Object.keys(resolveOpts).length > 0);
  const binInfo = resolveEgoBrowserInfo(configuredBin, resolveOpts || {});
  if (!binInfo.ok && shouldStrictlyResolveBin) {
    const stCode = binInfo.status === 'not_reachable' ? 'ego_not_reachable' : 'ego_not_installed';
    for (const fam of deepTargets) {
      channelMap[fam] = {
        status: stCode,
        status_label_zh: statusLabelZh(stCode),
        ...(binInfo.detectedPath ? { detected_path: binInfo.detectedPath } : {}),
      };
    }
    return {
      ok: true,
      skipped: stCode,
      items: [],
      channels: channelMap,
      duration_ms: Date.now() - startedAt,
    };
  }

  const running = await egoRunningCheck();
  if (!running) {
    for (const fam of deepTargets) {
      channelMap[fam] = { status: 'ego_not_running', status_label_zh: statusLabelZh('ego_not_running') };
    }
    return {
      ok: true,
      skipped: 'ego_not_running',
      items: [],
      channels: channelMap,
      duration_ms: Date.now() - startedAt,
    };
  }

  if (enforceQuota) {
    const qEval = evaluateDeepQuota(db, cfg, { kind: quotaKind || 'slot', now });
    if (!qEval.allowed) {
      for (const fam of deepTargets) {
        channelMap[fam] = {
          status: 'deep_quota_exhausted',
          status_label_zh: statusLabelZh('deep_quota_exhausted'),
          reason: qEval.reason,
          message_zh: qEval.message_zh,
        };
      }
      return {
        ok: true,
        skipped: 'deep_quota_exhausted',
        reason: qEval.reason,
        message_zh: qEval.message_zh,
        quota: qEval,
        items: [],
        channels: channelMap,
        duration_ms: Date.now() - startedAt,
      };
    }
    consumeDeepQuota(db, cfg, { kind: quotaKind || 'slot', platforms: deepTargets, now });
  }

  const spaceName = `wb-pubdetect-${now.toString(36)}`;
  const script = buildEgoDeepDetectScript(deepTargets, spaceName);
  const runRes = await egoRunner(binInfo.path || configuredBin || 'ego-browser', script, { timeoutMs: 90_000 });
  const combinedOutput = [runRes?.stdout || '', runRes?.stderr || ''].filter(Boolean).join('\n');
  if (!runRes || !combinedOutput) {
    for (const fam of deepTargets) {
      channelMap[fam] = {
        status: 'degraded',
        status_label_zh: statusLabelZh('degraded'),
        error: runRes?.error || 'empty_output',
      };
    }
    return {
      ok: false,
      degraded: true,
      items: [],
      channels: channelMap,
      duration_ms: Date.now() - startedAt,
    };
  }

  const lines = combinedOutput.split('\n').reverse();
  const markerLine = lines.find((l) => l.startsWith('WB_EGO_RESULT_JSON:'));
  if (!markerLine) {
    for (const fam of deepTargets) {
      channelMap[fam] = {
        status: 'degraded',
        status_label_zh: statusLabelZh('degraded'),
        error: 'parse_missing_marker',
      };
    }
    return {
      ok: false,
      degraded: true,
      items: [],
      channels: channelMap,
      duration_ms: Date.now() - startedAt,
    };
  }

  let parsed = null;
  try {
    parsed = JSON.parse(markerLine.slice('WB_EGO_RESULT_JSON:'.length));
  } catch {
    for (const fam of deepTargets) {
      channelMap[fam] = {
        status: 'degraded',
        status_label_zh: statusLabelZh('degraded'),
        error: 'parse_invalid_json',
      };
    }
    return {
      ok: false,
      degraded: true,
      items: [],
      channels: channelMap,
      duration_ms: Date.now() - startedAt,
    };
  }

  const parsedMap = parsed?.channels && typeof parsed.channels === 'object' ? parsed.channels : {};
  for (const [fam, st] of Object.entries(parsedMap)) {
    channelMap[fam] = {
      ...st,
      status_label_zh: statusLabelZh(st?.status),
    };
    if (st && st.status === 'risk_blocked') {
      tripPlatformBreaker(db, fam, st.reason || `http_${st.http_status || 'risk'}`, {
        now,
        breakerHours: effBreakerHours,
        audit,
        traceId,
      });
    } else if (st && st.status === 'login_lost') {
      tripPlatformBreaker(db, fam, 'login_lost', {
        now,
        breakerHours: effBreakerHours,
        audit,
        traceId,
      });
    } else if (st && st.status === 'selector_stale') {
      audit?.record?.({
        traceId: traceId || ulid(),
        actorRole: 'system',
        actorLabel: 'publish-detect',
        action: 'publish_detect_selector_stale',
        targetType: 'platform',
        targetId: fam,
        result: 'error',
        code: 'DETECT_SELECTOR_STALE',
        detail: { family: fam, reason: String(st.reason || 'selector_stale') },
      });
    }
  }

  return {
    ok: Boolean(parsed?.ok !== false),
    items: Array.isArray(parsed?.items) ? parsed.items : [],
    channels: channelMap,
    duration_ms: Date.now() - startedAt,
  };
}

// ============ 回填数据库（真实 published_at + 撤销快照 + 连接器钩子 + 窗口判定） ============

export function applyMatchedPublications(
  db,
  cfg,
  matches,
  unmatchedRemote = [],
  {
    audit = null,
    traceId = ulid(),
    actorRole = 'system',
    actorLabel = 'publish-detect',
    now = nowMs(),
  } = {}
) {
  const confirmed = [];

  for (const m of matches) {
    const row = db.prepare('SELECT * FROM works WHERE id = ?').get(m.work.id);
    if (!row) continue;
    if (row.status === 'published' || row.status === 'restricted') continue;

    const realPublishedAt = parsePublishedAtMs(m.remote.published_at);
    if (realPublishedAt === null) continue;

    assertTransition(row.status, 'published');

    const candidateUrl = normalizeHttpsUrl(m.remote.url);
    const validUrl =
      candidateUrl && isAllowedHostForPlatform(candidateUrl, row.platform) ? candidateUrl : row.url || null;
    const nextRef = m.remote.platform_ref ? String(m.remote.platform_ref) : row.platform_ref || null;

    let nextLedgerCellsJson = row.ledger_cells_json;
    if (row.ledger_cells_json) {
      try {
        const cells = JSON.parse(row.ledger_cells_json);
        if (cells && typeof cells === 'object') {
          const ov = new Set(Array.isArray(cells.overridden) ? cells.overridden : []);
          ov.add('status');
          cells.overridden = [...ov];
          nextLedgerCellsJson = JSON.stringify(cells);
        }
      } catch {
        // ignore
      }
    }

    const nextStatusRaw =
      m.level === 'L4_SINGLE_DAY' ? '已发布（自动匹配·单日唯一）' : '已发布（自动确认）';
    const nextVer = Number(row.version || 1) + 1;

    // 回填前写入撤销快照（§11.5 P1-1）
    const prevSnapshot = {
      work_id: row.id,
      prev_status: row.status,
      prev_status_raw: row.status_raw ?? null,
      prev_published_at: row.published_at ?? null,
      prev_url: row.url ?? null,
      prev_platform_ref: row.platform_ref ?? null,
      prev_edit_window_state: row.edit_window_state ?? null,
      prev_review_archived: Number(row.review_archived || 0),
      prev_ledger_cells_json: row.ledger_cells_json ?? null,
      matched_level: m.level,
      matched_at: now,
    };

    const upd = db
      .prepare(
        `UPDATE works
            SET status = 'published',
                status_raw = ?,
                published_at = ?,
                url = ?,
                platform_ref = ?,
                ledger_cells_json = ?,
                version = ?,
                updated_at = ?
          WHERE id = ? AND version = ?`
      )
      .run(
        nextStatusRaw,
        realPublishedAt,
        validUrl,
        nextRef,
        nextLedgerCellsJson,
        nextVer,
        now,
        row.id,
        row.version
      );

    if (upd.changes === 0) continue;

    writeKv(db, `${AUTO_PUBLISH_PREV_PREFIX}${row.id}`, prevSnapshot);
    notifyConnectorWorkPublished(db, row, now);

    if (row.compliance_level === 'red') {
      autoArchivePublishedRedWork(db, row.id, {
        audit,
        traceId,
        actorRole,
        actorLabel,
        now,
        cfg,
      });
    }

    audit?.record?.({
      traceId,
      actorRole,
      actorLabel,
      action: 'work_auto_published',
      targetType: 'work',
      targetId: row.id,
      result: 'ok',
      detail: {
        platform: row.platform,
        match_level: m.level,
        match_score: m.score,
        published_at: realPublishedAt,
        url: validUrl,
        platform_ref: nextRef,
      },
    });

    confirmed.push({
      id: row.id,
      platform: row.platform,
      title: row.title,
      url: validUrl,
      platform_ref: nextRef,
      published_at: realPublishedAt,
      match_level: m.level,
      match_score: m.score,
    });
  }

  // 未匹配条目静默写入审计日志（含 family 与 published_date，供 00:05 结算判定 unmatched_remote，绝不建待回填清单）
  for (const u of unmatchedRemote) {
    const pubMs = parsePublishedAtMs(u.published_at);
    const fam = familyOfWorkPlatform(u.platform);
    audit?.record?.({
      traceId,
      actorRole,
      actorLabel,
      action: 'publish_detect_unmatched',
      targetType: 'platform',
      targetId: String(u.platform || 'unknown'),
      result: 'ok',
      detail: {
        platform: u.platform,
        family: fam,
        title_preview: String(u.title || '').slice(0, 30),
        platform_ref: u.platform_ref || null,
        published_at: pubMs,
        published_date: pubMs ? todayShanghai(pubMs) : todayShanghai(now),
      },
    });
  }

  return confirmed;
}

// ============ 一键撤销自动确认上线（§11.6 P1-1） ============

export function undoAutoPublishWork(
  ctx,
  workId,
  { actorRole = 'admin', actorLabel = 'admin', traceId = ulid(), now = nowMs() } = {}
) {
  const db = ctx.db;
  const row = db.prepare('SELECT * FROM works WHERE id = ?').get(workId);
  if (!row) {
    throw new WbError('NOT_FOUND', 404, '找不到该作品');
  }
  if (row.status !== 'published' && row.status !== 'restricted') {
    throw new WbError('WORK_NOT_PUBLISHED', 409, '作品当前不是已发布状态，无需撤销');
  }
  const snapKey = `${AUTO_PUBLISH_PREV_PREFIX}${workId}`;
  const snap = readKv(db, snapKey);
  if (!snap || !snap.prev_status) {
    throw new WbError('UNDO_SNAPSHOT_MISSING', 409, '该作品不是自动确认上线，或撤销快照已不存在');
  }

  assertTransition(row.status, snap.prev_status);

  const nextVer = Number(row.version || 1) + 1;
  db.prepare(
    `UPDATE works
        SET status = ?,
            status_raw = ?,
            published_at = ?,
            url = ?,
            platform_ref = ?,
            edit_window_state = ?,
            review_archived = ?,
            ledger_cells_json = ?,
            version = ?,
            updated_at = ?
      WHERE id = ? AND version = ?`
  ).run(
    snap.prev_status,
    snap.prev_status_raw ?? null,
    snap.prev_published_at ?? null,
    snap.prev_url ?? null,
    snap.prev_platform_ref ?? null,
    snap.prev_edit_window_state ?? null,
    Number(snap.prev_review_archived || 0),
    snap.prev_ledger_cells_json ?? null,
    nextVer,
    now,
    row.id,
    row.version
  );

  deleteKv(db, snapKey);
  // 停用该作品因误绑而可能触发的后续里程碑取样
  writeKv(db, `pa_mark:${workId}:undo_suppressed`, { at: now, trace_id: traceId, prev_status: snap.prev_status });

  const updated = db.prepare('SELECT * FROM works WHERE id = ?').get(workId);
  ctx.audit?.record?.({
    traceId,
    actorRole,
    actorLabel,
    action: 'undo_by_user',
    targetType: 'work',
    targetId: workId,
    result: 'ok',
    detail: {
      restored_status: snap.prev_status,
      cleared_url: row.url || null,
      cleared_platform_ref: row.platform_ref || null,
      cleared_published_at: row.published_at || null,
    },
  });
  ctx.dataVersion?.bump(['overview', 'works', 'calendar', 'zhihu', 'qa', 'ops']);
  invalidateFaultsCache(ctx);

  return updated;
}

// ============ 二次编辑窗口远端连续 2 次缺失提醒（§11.7 P2-9） ============

function checkEditWindowRemotePresence(db, remoteItems, successfulFamilies, { audit = null, traceId = ulid(), now = nowMs() } = {}) {
  if (!successfulFamilies || successfulFamilies.size === 0) return;
  const itemsByFamily = new Map();
  for (const item of remoteItems) {
    const fam = familyOfWorkPlatform(item.platform);
    if (!successfulFamilies.has(fam)) continue;
    if (!itemsByFamily.has(fam)) itemsByFamily.set(fam, []);
    itemsByFamily.get(fam).push(item);
  }

  for (const [fam, list] of itemsByFamily.entries()) {
    // 仅当本轮该平台正常拉回非空列表时检查，避免分页/空列表误报
    if (list.length === 0) continue;
    const members = variantsOfFamily(fam);
    if (members.length === 0) continue;
    const ph = members.map(() => '?').join(', ');
    const editableWorks = db
      .prepare(
        `SELECT id, platform, title, url, platform_ref
           FROM works
          WHERE platform IN (${ph})
            AND status = 'published'
            AND edit_window_state = 'editable'
            AND review_archived = 0`
      )
      .all(...members);
    if (editableWorks.length === 0) continue;

    const remoteRefs = new Set(list.map((r) => String(r.platform_ref || '').trim()).filter(Boolean));
    const remoteUrls = new Set(list.map((r) => normalizeHttpsUrl(r.url)).filter(Boolean));
    const remoteTitles = new Set(
      list.flatMap((r) => collectRemoteNormTitles(r)).filter(Boolean)
    );

    for (const w of editableWorks) {
      const refHit = w.platform_ref && remoteRefs.has(String(w.platform_ref).trim());
      const urlHit = w.url && remoteUrls.has(normalizeHttpsUrl(w.url));
      const localTitles = collectLocalNormTitles(w);
      const titleHit = localTitles.some((t) => remoteTitles.has(t));
      const key = `${EDIT_WINDOW_MISSING_PREFIX}${w.id}`;

      if (refHit || urlHit || titleHit) {
        deleteKv(db, key);
        continue;
      }

      const prev = readKv(db, key) || { count: 0 };
      const nextCount = Number(prev.count || 0) + 1;
      writeKv(db, key, { count: nextCount, last_checked_at: now, family: fam });

      if (nextCount >= 2) {
        audit?.record?.({
          traceId,
          actorRole: 'system',
          actorLabel: 'publish-detect',
          action: 'edit_window_remote_missing',
          targetType: 'work',
          targetId: w.id,
          result: 'ok',
          code: 'EDIT_WINDOW_REMOTE_MISSING',
          detail: {
            work_id: w.id,
            platform: w.platform,
            family: fam,
            missing_streak: nextCount,
            message_zh: '平台侧近期列表未见该作品，若已下架或退回请人工核对',
          },
        });
      }
    }
  }
}

// ============ 00:05 纯本地 SQLite 午夜结算：三分类互斥（§11.2 P1-2 + C3） ============

function extractSlotNames(entries) {
  if (!Array.isArray(entries)) return [];
  return entries
    .map((e) => (typeof e === 'string' ? e : String(e?.slot || '')))
    .filter(Boolean);
}

function isEveningSlotCovered(stateSnap, settleDate, conn, { isSameDayImmediate = false } = {}) {
  const ranLight = extractSlotNames(stateSnap?.ran_light_slots?.[settleDate]);
  const ranDeep = extractSlotNames(stateSnap?.ran_deep_slots?.[settleDate]);

  if (isSameDayImmediate) {
    // 同一天显式指定立即结算：当天跑过对应通道（含手动确认）即视为已覆盖
    if (conn?.channelType === 'light') {
      if (ranLight.length > 0) return true;
    } else if (conn?.channelType === 'light_with_deep_fallback') {
      if (ranLight.length > 0 || ranDeep.length > 0) return true;
    } else {
      if (ranDeep.length > 0) return true;
    }
    const lastRunDate = stateSnap?.last_run_at ? todayShanghai(stateSnap.last_run_at) : null;
    if (lastRunDate === settleDate && stateSnap?.last_channels && stateSnap.last_channels[conn?.id]) {
      return true;
    }
    return false;
  }

  // 正常跨零点结算昨日：严格检查晚间关键槽覆盖
  if (conn?.channelType === 'light') {
    const hasAfter21 = ranLight.some((s) => s >= '21:00');
    const hasFinal = ranLight.includes('23:45') || ranLight.some((s) => s >= '23:30');
    return hasAfter21 && hasFinal;
  }
  if (conn?.channelType === 'light_with_deep_fallback') {
    const lightOk = ranLight.some((s) => s >= '21:00') && (ranLight.includes('23:45') || ranLight.some((s) => s >= '23:30'));
    const deepOk = ranDeep.includes('21:30') || ranDeep.includes('23:40') || ranDeep.some((s) => s >= '21:30');
    return lightOk || deepOk;
  }
  // 深查通道：需 21:30 或 23:40 至少成功跑完 1 槽
  return ranDeep.includes('21:30') || ranDeep.includes('23:40') || ranDeep.some((s) => s >= '21:30');
}

function queryUnmatchedRemoteFamiliesForDate(db, settleDate) {
  const fams = new Set();
  const rows = db
    .prepare(
      `SELECT target_id, detail_json, ts
         FROM audit_logs
        WHERE action = 'publish_detect_unmatched'
        ORDER BY ts DESC, id DESC
        LIMIT 500`
    )
    .all();

  for (const r of rows) {
    let detail = null;
    try {
      detail = r.detail_json ? JSON.parse(String(r.detail_json)) : null;
    } catch {
      detail = null;
    }
    const pubDate = detail?.published_date || (detail?.published_at ? todayShanghai(detail.published_at) : null);
    const createdDate = r.ts ? todayShanghai(Number(r.ts)) : null;
    const matchesDate = pubDate ? pubDate === settleDate : createdDate === settleDate;
    if (!matchesDate) continue;
    const fam = detail?.family || familyOfWorkPlatform(detail?.platform || r.target_id);
    if (fam) fams.add(fam);
  }
  return fams;
}

export function runDailySettlement(
  ctx,
  { targetDate = null, now = nowMs(), traceId = ulid() } = {}
) {
  const db = ctx.db;
  const cfg = ctx.cfg || {};
  const todayStr = todayShanghai(now);
  const settleDate = targetDate || addDays(todayStr, -1) || todayStr;
  const isSameDayImmediate = settleDate === todayStr;

  // 顺手推进一次二次编辑窗口到期归档
  const redRes = reconcilePublishedRedWorks(db, {
    audit: ctx.audit || null,
    traceId,
    actorRole: 'system',
    actorLabel: 'daily-settlement',
    now,
    cfg,
  });

  const rows = db
    .prepare(
      `SELECT id, platform, title, status, status_raw, plan_date, published_at, review_archived, ledger_cells_json
         FROM works
        WHERE plan_date = ?
          AND review_archived = 0
        ORDER BY platform ASC, created_at ASC`
    )
    .all(settleDate);

  const stateSnap = readKv(db, PUBLISH_DETECT_STATE_KEY) || {};
  const lastChannelMap = stateSnap.last_channels && typeof stateSnap.last_channels === 'object' ? stateSnap.last_channels : {};
  const unmatchedFamilies = queryUnmatchedRemoteFamiliesForDate(db, settleDate);

  let publishedCount = 0;
  const overdueWorks = [];
  const slotMissedWorks = [];
  const unmatchedRemoteWorks = [];
  const unsettledWorks = [];
  const ledgerMissingWorks = [];

  for (const r of rows) {
    if (r.status === 'published' || r.status === 'restricted') {
      publishedCount += 1;
      continue;
    }
    const fam = familyOfWorkPlatform(r.platform);
    const conn = getConnector(fam);
    const ch = lastChannelMap[fam] || lastChannelMap[r.platform] || {};
    const channelState = ch.status || (ch.skipped ? String(ch.skipped) : 'unknown');
    const covered = isEveningSlotCovered(stateSnap, settleDate, conn, { isSameDayImmediate });
    const ledgerMissing = isWorkLedgerMissing(r);

    let category = 'overdue';
    if (!covered) {
      category = 'slot_missed';
    } else if (unmatchedFamilies.has(fam)) {
      category = 'unmatched_remote';
    }

    const item = {
      id: r.id,
      platform: r.platform,
      family: fam,
      title: r.title,
      status: r.status,
      plan_date: r.plan_date,
      category,
      category_label_zh: statusLabelZh(category),
      overdue: category === 'overdue',
      ledger_missing: ledgerMissing,
      channel_state: channelState,
      channel_state_label_zh: statusLabelZh(channelState),
    };

    unsettledWorks.push(item);
    if (ledgerMissing) ledgerMissingWorks.push(item);
    if (category === 'slot_missed') {
      slotMissedWorks.push(item);
    } else if (category === 'unmatched_remote') {
      unmatchedRemoteWorks.push(item);
    } else {
      overdueWorks.push(item);
    }
  }

  const payload = {
    date: settleDate,
    settled_at: now,
    total_planned: rows.length,
    published_count: publishedCount,
    overdue_count: overdueWorks.length,
    overdueCount: overdueWorks.length,
    slot_missed_count: slotMissedWorks.length,
    slotMissedCount: slotMissedWorks.length,
    unmatched_remote_count: unmatchedRemoteWorks.length,
    unmatchedRemoteCount: unmatchedRemoteWorks.length,
    ledger_missing_count: ledgerMissingWorks.length,
    ledgerMissingCount: ledgerMissingWorks.length,
    overdue_works: overdueWorks,
    slot_missed_works: slotMissedWorks,
    unmatched_remote_works: unmatchedRemoteWorks,
    ledger_missing_works: ledgerMissingWorks,
    unsettled_works: unsettledWorks,
    edit_window_reconciled: redRes,
  };

  writeKv(db, `${DAILY_SETTLEMENT_PREFIX}${settleDate}`, payload);

  let filePath = null;
  if (cfg.home_dir) {
    try {
      fs.mkdirSync(cfg.home_dir, { recursive: true, mode: 0o700 });
      filePath = path.join(cfg.home_dir, 'daily-settlement.json');
      const tmpPath = `${filePath}.tmp.${process.pid}`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2) + '\n', { mode: 0o600 });
      fs.renameSync(tmpPath, filePath);
    } catch {
      filePath = null;
    }
  }

  ctx.audit?.record?.({
    traceId,
    actorRole: 'system',
    actorLabel: 'daily-settlement',
    action: 'daily_publish_settlement',
    targetType: 'system',
    targetId: settleDate,
    result: 'ok',
    detail: {
      date: settleDate,
      total_planned: payload.total_planned,
      published_count: payload.published_count,
      overdue_count: payload.overdue_count,
      slot_missed_count: payload.slot_missed_count,
      unmatched_remote_count: payload.unmatched_remote_count,
      ledger_missing_count: payload.ledger_missing_count,
      file_path: filePath,
    },
  });

  return { ...payload, file_path: filePath };
}

// ============ 核心编排与常驻调度器 ============

export function queryPendingCandidates(db, todayStr) {
  const yesterday = addDays(todayStr, -1) || todayStr;
  const tomorrow = addDays(todayStr, 1) || todayStr;
  const ph = PENDING_STATUSES.map(() => '?').join(', ');
  return db
    .prepare(
      `SELECT * FROM works
        WHERE plan_date IN (?, ?, ?)
          AND status IN (${ph})
          AND review_archived = 0
        ORDER BY CASE WHEN plan_date = ? THEN 0 ELSE 1 END, plan_date ASC, created_at ASC`
    )
    .all(yesterday, todayStr, tomorrow, ...PENDING_STATUSES, todayStr);
}

function queryExistingBoundSets(db) {
  const rows = db
    .prepare("SELECT platform, url, platform_ref FROM works WHERE status IN ('published', 'restricted')")
    .all();
  const existingRefs = new Set();
  const existingUrls = new Set();
  for (const r of rows) {
    if (r.platform_ref) {
      existingRefs.add(`${familyOfWorkPlatform(r.platform)}:${r.platform_ref}`);
    }
    const u = normalizeHttpsUrl(r.url);
    if (u) existingUrls.add(u);
  }
  return { existingRefs, existingUrls };
}

function hhmmToMinutes(hhmm) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return -1;
  return Number(m[1]) * 60 + Number(m[2]);
}

function pruneSlotHistory(mapObj, keepDays = SLOT_HISTORY_KEEP_DAYS) {
  if (!mapObj || typeof mapObj !== 'object') return {};
  const keys = Object.keys(mapObj).sort();
  if (keys.length <= keepDays) return mapObj;
  const trimmed = {};
  for (const k of keys.slice(-keepDays)) {
    trimmed[k] = mapObj[k];
  }
  return trimmed;
}

export class PublishDetectScheduler {
  constructor(
    ctx,
    {
      intervalMs = null,
      fetchFn = defaultWhitelistedFetch,
      egoRunner = runEgoDetectScript,
      egoRunningCheck = isEgoLiteRunning,
      resolveOpts = null,
      lightSlots = null,
      deepSlots = null,
      settlementSlot = null,
    } = {}
  ) {
    const pdCfg = readEffectivePublishDetectConfig(ctx.cfg);
    this._ctx = ctx;
    this._intervalMs = intervalMs ?? pdCfg.tickIntervalSec * 1000;
    this._fetchFn = fetchFn;
    this._egoRunner = egoRunner;
    this._egoRunningCheck = egoRunningCheck;
    this._resolveOpts = resolveOpts;
    this._lightSlotsOverride = lightSlots ? new Set(lightSlots) : null;
    this._deepSlotsOverride = deepSlots ? new Set(deepSlots) : null;
    this._settlementSlotOverride = settlementSlot ? String(settlementSlot) : null;
    this._tokenCache = { token: '', expiresAt: 0 };
    this._timer = null;
    this._running = false;
    this._hasTickedOnce = false;
  }

  _lightSlotsList() {
    if (this._lightSlotsOverride) return [...this._lightSlotsOverride].sort();
    return [...new Set(readEffectivePublishDetectConfig(this._ctx.cfg).lightSlots)].sort();
  }

  _deepSlotsList() {
    if (this._deepSlotsOverride) return [...this._deepSlotsOverride].sort();
    return [...new Set(readEffectivePublishDetectConfig(this._ctx.cfg).deep.slots)].sort();
  }

  _settlementSlotValue() {
    if (this._settlementSlotOverride) return this._settlementSlotOverride;
    return readEffectivePublishDetectConfig(this._ctx.cfg).settlementTime;
  }

  start() {
    if (this._timer) return;
    this._timer = setInterval(() => {
      this.tick().catch((err) => {
        this._ctx.logger?.warn('publish detect scheduler tick failed', { err: String(err?.message || err) });
      });
    }, this._intervalMs);
    this._timer.unref?.();
  }

  stop() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  countEnabledChannels(now = nowMs()) {
    const pdCfg = readEffectivePublishDetectConfig(this._ctx.cfg);
    if (!pdCfg.enabled) return 0;
    const egoInfo = resolveEgoBrowserInfo(pdCfg.deep.egoBrowserBin, this._resolveOpts || {});
    const { count } = countEnabledConnectors(this._ctx.db, this._ctx.cfg, {
      deepGlobalOn: pdCfg.deep.enabled,
      egoOk: egoInfo.ok,
      egoStatus: egoInfo.status,
      platform: this._resolveOpts?.platform || process.platform,
    });
    return count;
  }

  getStatus(now = nowMs()) {
    const pdCfg = readEffectivePublishDetectConfig(this._ctx.cfg);
    const st = readKv(this._ctx.db, PUBLISH_DETECT_STATE_KEY) || {};
    const breakers = readBreakers(this._ctx.db);
    const egoInfo = resolveEgoBrowserInfo(pdCfg.deep.egoBrowserBin, this._resolveOpts || {});
    const { count: enabledChannelCount, details: connectorStates } = countEnabledConnectors(
      this._ctx.db,
      this._ctx.cfg,
      {
        deepGlobalOn: pdCfg.deep.enabled,
        egoOk: egoInfo.ok,
        egoStatus: egoInfo.status,
        platform: this._resolveOpts?.platform || process.platform,
      }
    );

    const quota = readDeepQuota(this._ctx.db, this._ctx.cfg, { now });
    const lastChannelMap = st.last_channels && typeof st.last_channels === 'object' ? st.last_channels : {};
    const enrichedChannels = {};
    for (const conn of getAllConnectors()) {
      const lastEntry = lastChannelMap[conn.id] || null;
      const cfgState = connectorStates[conn.id] || { enabled: false, status: 'disabled' };
      const breaker = breakers[conn.id] && Number(breakers[conn.id].open_until || 0) > now ? breakers[conn.id] : null;
      const effectiveStatus = breaker
        ? 'breaker_open'
        : lastEntry?.status || cfgState.status || 'disabled';
      enrichedChannels[conn.id] = {
        ...(lastEntry || {}),
        enabled: Boolean(cfgState.enabled),
        status: effectiveStatus,
        status_label_zh: statusLabelZh(effectiveStatus),
        ...(breaker ? { breaker_open_until: breaker.open_until, breaker_reason: breaker.reason } : {}),
      };
    }

    const lightList = this._lightSlotsList();
    const deepList = this._deepSlotsList();

    return {
      enabled: pdCfg.enabled,
      enabledChannelCount,
      enabled_channel_count: enabledChannelCount,
      deep_enabled: pdCfg.deep.enabled,
      deep_quota: {
        used: quota.used,
        max: quota.max,
        remaining: quota.remaining,
        reserve_night_slot: quota.reserve_night_slot,
        reserved_active: quota.reserved_active,
      },
      deepQuota: {
        used: quota.used,
        max: quota.max,
        remaining: quota.remaining,
        reserveNightSlot: quota.reserveNightSlot,
        reservedActive: quota.reservedActive,
      },
      ego_browser_status: egoInfo.ok ? 'ok' : egoInfo.status === 'not_reachable' ? 'ego_not_reachable' : 'ego_not_installed',
      ego_browser_status_zh: statusLabelZh(
        egoInfo.ok ? 'ok' : egoInfo.status === 'not_reachable' ? 'ego_not_reachable' : 'ego_not_installed'
      ),
      light_slots_count: lightList.length,
      deep_slots: deepList,
      deep_platforms: [...DEEP_PLATFORM_FAMILIES],
      settlement_slot: this._settlementSlotValue(),
      last_run_at: st.last_run_at || null,
      last_summary_zh: st.last_summary_zh || '',
      last_channels: enrichedChannels,
      last_settlement_date: st.last_settlement_date || null,
      ran_light_slots: st.ran_light_slots || {},
      ran_deep_slots: st.ran_deep_slots || {},
      breakers,
    };
  }

  _recordRanSlot(dateStr, kind, slotHhmm, { shortCircuit = false, now = nowMs() } = {}) {
    const prev = readKv(this._ctx.db, PUBLISH_DETECT_STATE_KEY) || {};
    const key = kind === 'light' ? 'ran_light_slots' : 'ran_deep_slots';
    const all = { ...(prev[key] && typeof prev[key] === 'object' ? prev[key] : {}) };
    const list = Array.isArray(all[dateStr]) ? [...all[dateStr]] : [];
    const existingIdx = list.findIndex((e) => (typeof e === 'string' ? e : e?.slot) === slotHhmm);
    const entry = { slot: slotHhmm, at: now, ...(shortCircuit ? { short_circuit: true } : {}) };
    if (existingIdx >= 0) {
      list[existingIdx] = entry;
    } else {
      list.push(entry);
    }
    all[dateStr] = list;
    const pruned = pruneSlotHistory(all, SLOT_HISTORY_KEEP_DAYS);
    writeKv(this._ctx.db, PUBLISH_DETECT_STATE_KEY, {
      ...prev,
      [key]: pruned,
    });
  }

  async runDetectRound({
    mode = 'both', // 'light' | 'deep' | 'both'
    trigger = 'schedule',
    actorRole = 'system',
    actorLabel = 'publish-detect',
    traceId = ulid(),
    now = nowMs(),
    takeLease = true,
  } = {}) {
    const startedAt = Date.now();
    const db = this._ctx.db;
    const cfg = this._ctx.cfg || {};
    const pdCfg = readEffectivePublishDetectConfig(cfg);
    const todayStr = todayShanghai(now);
    const { hhmm } = getShanghaiDateTimeParts(new Date(now));

    const owned = takeLease ? acquirePublishDetectLease(db, { owner: `${trigger}:${traceId}`, now }) : true;
    if (!owned) {
      return {
        ok: true,
        skipped: 'lease_held',
        date: todayStr,
        confirmed: 0,
        remaining: 0,
        confirmed_works: [],
        remaining_works: [],
        summary_zh: '正在检测中，请稍候片刻再试',
        channels: {},
        duration_ms: 0,
      };
    }

    try {
      const candidates = queryPendingCandidates(db, todayStr);
      const todayCandidates = candidates.filter((w) => w.plan_date === todayStr);

      // 短路裁剪：若无待发稿件，0 请求直接返回
      if (candidates.length === 0) {
        const summaryZh = '已确认 0 篇 · 还有 0 篇没查到';
        this._saveState({ last_run_at: now, last_summary_zh: summaryZh, last_channels: {} });
        return {
          ok: true,
          skipped: 'no_pending_works',
          date: todayStr,
          confirmed: 0,
          remaining: 0,
          confirmed_works: [],
          remaining_works: [],
          summary_zh: summaryZh,
          channels: {},
          duration_ms: Date.now() - startedAt,
        };
      }

      const pendingFamilies = new Set(candidates.map((w) => familyOfWorkPlatform(w.platform)));
      const remoteItems = [];
      const channelResults = {};
      const successfulFamilies = new Set();
      const fallbackReasons = new Map();
      const deepTargetsSet = new Set();
      let deepQuotaKind = trigger === 'manual' ? 'manual' : 'slot';
      let hasFallbackDeepRequest = false;

      // 1. 轻查通道与混合通道（HTTP 优先）
      for (const conn of getLightConnectors()) {
        if (!pendingFamilies.has(conn.id)) continue;

        if (conn.channelType === 'light') {
          if (mode !== 'light' && mode !== 'both') continue;
          const res = await conn.fetchLight(db, cfg, { fetchFn: this._fetchFn, now });
          const stCode = res.status || (res.ok ? (res.skipped || 'ok') : 'degraded');
          channelResults[conn.id] = {
            status: stCode,
            status_label_zh: statusLabelZh(stCode),
            channel: 'http',
            count: res.items.length,
            duration_ms: res.duration_ms,
            ...(res.error ? { error: res.error } : {}),
          };
          if (res.ok && res.items.length > 0) {
            successfulFamilies.add(conn.id);
            remoteItems.push(...res.items);
          }
          continue;
        }

        // light_with_deep_fallback（如公众号）：有凭据先走官方 HTTP
        const wRes = await conn.fetchLight(db, cfg, {
          fetchFn: this._fetchFn,
          tokenCache: this._tokenCache,
          now,
        });
        const wStatus = wRes.status || (wRes.ok ? (wRes.skipped || 'ok') : 'degraded');

        if (wStatus === 'publish_flow_unsupported') {
          channelResults[conn.id] = {
            status: 'publish_flow_unsupported',
            status_label_zh: statusLabelZh('publish_flow_unsupported'),
            channel: 'http',
            count: 0,
            duration_ms: wRes.duration_ms,
          };
          continue;
        }

        if (wRes.ok && wStatus === 'ok') {
          channelResults[conn.id] = {
            status: 'ok',
            status_label_zh: statusLabelZh('ok'),
            channel: 'http',
            count: wRes.items.length,
            duration_ms: wRes.duration_ms,
          };
          successfulFamilies.add(conn.id);
          remoteItems.push(...wRes.items);
          continue;
        }

        // §11.3 P0-2：errcode === 0 且空列表 → ok_no_items，严禁降级到 ego-lite
        if (wRes.ok && wStatus === 'ok_no_items') {
          channelResults[conn.id] = {
            status: 'ok_no_items',
            status_label_zh: statusLabelZh('ok_no_items'),
            channel: 'http',
            count: 0,
            ...(wRes.hint_zh ? { hint_zh: wRes.hint_zh } : {}),
            duration_ms: wRes.duration_ms,
          };
          continue;
        }

        if (wRes.ok && wStatus === 'no_credentials') {
          channelResults[conn.id] = {
            status: 'no_credentials',
            status_label_zh: statusLabelZh('no_credentials'),
            channel: 'http',
            count: 0,
            duration_ms: wRes.duration_ms,
          };
          // 仅在深查模式且全局与该连接器均允许深查时，于深查槽中尝试浏览器检测
          if ((mode === 'deep' || mode === 'both') && pdCfg.deep.enabled && conn.deepAllowed?.(cfg)) {
            deepTargetsSet.add(conn.id);
            fallbackReasons.set(conn.id, 'no_credentials');
          }
          continue;
        }

        // HTTP 失败：仅白名单错误码/5xx/网络异常记降级审计，并在 deep.enabled 时受全局配额闸门约束降级
        const errCodeStr = wRes.error || 'http_failed';
        channelResults[conn.id] = {
          status: 'degraded',
          status_label_zh: statusLabelZh('degraded'),
          channel: 'http',
          error: errCodeStr,
          duration_ms: wRes.duration_ms,
        };
        if (wRes.fallbackEligible) {
          this._ctx.audit?.record?.({
            traceId,
            actorRole,
            actorLabel,
            action: 'publish_detect_http_fallback',
            targetType: 'platform',
            targetId: conn.id,
            result: 'ok',
            code: 'HTTP_FALLBACK_EGO',
            detail: {
              platform: conn.id,
              http_error: errCodeStr,
              fallback: 'ego_lite',
              mode,
            },
          });
          if (pdCfg.deep.enabled && conn.deepAllowed?.(cfg)) {
            channelResults[conn.id].fallback = 'ego_lite';
            fallbackReasons.set(conn.id, errCodeStr);
            deepTargetsSet.add(conn.id);
            hasFallbackDeepRequest = true;
          }
        }
      }

      // 2. 深查通道（纯深查连接器，受 deep.enabled 与各连接器 deepEnabled 门控）
      if ((mode === 'deep' || mode === 'both') && pdCfg.deep.enabled) {
        for (const fam of pendingFamilies) {
          const conn = getConnector(fam);
          if (!conn || conn.channelType !== 'deep' || !conn.supportsDeep) continue;
          if (!conn.deepAllowed?.(cfg)) {
            channelResults[fam] = {
              status: 'disabled',
              status_label_zh: statusLabelZh('disabled'),
              channel: 'ego_lite',
            };
            continue;
          }
          deepTargetsSet.add(fam);
        }
      }

      let deepQuotaExhaustedInfo = null;
      const deepTargets = [...deepTargetsSet];
      if (deepTargets.length > 0) {
        if (mode === 'light' && hasFallbackDeepRequest) {
          deepQuotaKind = 'fallback';
        }
        const dRes = await detectDeepViaEgo(db, cfg, deepTargets, {
          now,
          audit: this._ctx.audit || null,
          traceId,
          egoRunner: this._egoRunner,
          egoRunningCheck: this._egoRunningCheck,
          resolveOpts: this._resolveOpts,
          breakerHours: pdCfg.breakerHours,
          quotaKind: deepQuotaKind,
          enforceQuota: true,
        });
        if (dRes.skipped === 'deep_quota_exhausted') {
          deepQuotaExhaustedInfo = {
            status: 'deep_quota_exhausted',
            reason: dRes.reason,
            message_zh: dRes.message_zh,
          };
        }
        for (const [fam, st] of Object.entries(dRes.channels || {})) {
          const fbReason = fallbackReasons.get(fam);
          channelResults[fam] = {
            ...st,
            channel: 'ego_lite',
            status_label_zh: statusLabelZh(st?.status),
            ...(fbReason ? { fallback_from_http: fbReason } : {}),
          };
          if (st?.status === 'ok') {
            successfulFamilies.add(fam);
          }
        }
        remoteItems.push(...(dRes.items || []));
      }

      // 3. 严格两轮匹配（默认 l4Fallback: false）
      const { existingRefs, existingUrls } = queryExistingBoundSets(db);
      const { matched, unmatchedRemote } = matchRemoteWorksToLocal(remoteItems, candidates, {
        todayStr,
        now,
        existingRefs,
        existingUrls,
        l4Fallback: pdCfg.match.l4Fallback,
      });

      const confirmedWorks = applyMatchedPublications(db, cfg, matched, unmatchedRemote, {
        audit: this._ctx.audit || null,
        traceId,
        actorRole,
        actorLabel,
        now,
      });

      // 4. 二次编辑窗口内作品远端在架连续缺失提醒（§11.7 P2-9，只记审计绝不改状态）
      checkEditWindowRemotePresence(db, remoteItems, successfulFamilies, {
        audit: this._ctx.audit || null,
        traceId,
        now,
      });

      if (confirmedWorks.length > 0) {
        this._ctx.dataVersion?.bump(['overview', 'works', 'calendar', 'zhihu', 'qa', 'ops']);
        invalidateFaultsCache(this._ctx);
      }

      const confirmedIds = new Set(confirmedWorks.map((c) => c.id));
      const scopePool = todayCandidates.length > 0 ? todayCandidates : candidates;
      const remainingWorks = scopePool
        .filter((w) => !confirmedIds.has(w.id))
        .map((w) => ({ id: w.id, platform: w.platform, title: w.title, plan_date: w.plan_date }));
      const confirmedCount = confirmedWorks.length;
      const remainingCount = remainingWorks.length;
      const summaryZh = `已确认 ${confirmedCount} 篇 · 还有 ${remainingCount} 篇没查到`;

      this._saveState({
        last_run_at: now,
        last_summary_zh: summaryZh,
        last_channels: channelResults,
      });
      // 手动确认也登记一次当日实跑记录（供当日立即结算识别非休眠）
      if (trigger === 'manual') {
        if (mode === 'light' || mode === 'both') this._recordRanSlot(todayStr, 'light', hhmm, { now });
        if ((mode === 'deep' || mode === 'both') && deepTargets.length > 0 && !deepQuotaExhaustedInfo) {
          this._recordRanSlot(todayStr, 'deep', hhmm, { now });
        }
      }

      this._ctx.audit?.record?.({
        traceId,
        actorRole,
        actorLabel,
        action: trigger === 'manual' ? 'publish_detect_manual' : 'publish_detect',
        targetType: 'system',
        targetId: mode,
        result: 'ok',
        detail: {
          mode,
          trigger,
          date: todayStr,
          confirmed: confirmedCount,
          remaining: remainingCount,
          channels: channelResults,
          duration_ms: Date.now() - startedAt,
        },
      });

      const quotaAfter = readDeepQuota(db, cfg, { now });

      return {
        ok: true,
        skipped: null,
        date: todayStr,
        confirmed: confirmedCount,
        remaining: remainingCount,
        confirmed_works: confirmedWorks,
        remaining_works: remainingWorks,
        summary_zh: summaryZh,
        channels: channelResults,
        deep_quota: {
          used: quotaAfter.used,
          max: quotaAfter.max,
          remaining: quotaAfter.remaining,
          reserved_active: quotaAfter.reserved_active,
        },
        ...(deepQuotaExhaustedInfo ? { deep_quota_exhausted: deepQuotaExhaustedInfo } : {}),
        duration_ms: Date.now() - startedAt,
      };
    } finally {
      if (takeLease) releasePublishDetectLease(db);
    }
  }

  async runNow({
    includeDeep = true,
    trigger = 'manual',
    actorRole = 'admin',
    actorLabel = 'admin',
    traceId = ulid(),
    now = nowMs(),
  } = {}) {
    return this.runDetectRound({
      mode: includeDeep ? 'both' : 'light',
      trigger,
      actorRole,
      actorLabel,
      traceId,
      now,
    });
  }

  undoAutoPublish(workId, opts = {}) {
    return undoAutoPublishWork(this._ctx, workId, opts);
  }

  _saveState(patch) {
    const prev = readKv(this._ctx.db, PUBLISH_DETECT_STATE_KEY) || {};
    writeKv(this._ctx.db, PUBLISH_DETECT_STATE_KEY, { ...prev, ...patch });
  }

  _pickDueSlot(slotsList, ranEntries, hhmm, isStartupOrWake) {
    const ranSet = new Set(extractSlotNames(ranEntries));
    if (slotsList.includes(hhmm) && !ranSet.has(hhmm)) {
      return { due: true, slotHhmm: hhmm, catchup: false };
    }
    const nowMin = hhmmToMinutes(hhmm);
    const passedUnran = slotsList.filter((s) => s <= hhmm && !ranSet.has(s));
    if (passedUnran.length === 0) return { due: false, slotHhmm: null, catchup: false };

    const latestUnran = passedUnran[passedUnran.length - 1];
    const diffMin = nowMin - hhmmToMinutes(latestUnran);

    // §11.2 P1-2：启动或休眠唤醒后，已过当日首槽且当日实跑数为 0，或距最近未跑槽 <= 15 分钟，立即补跑
    if (ranSet.size === 0) {
      return { due: true, slotHhmm: latestUnran, catchup: true };
    }
    if (isStartupOrWake && diffMin >= 0 && diffMin <= CATCHUP_WINDOW_MIN) {
      return { due: true, slotHhmm: latestUnran, catchup: true };
    }
    return { due: false, slotHhmm: null, catchup: false };
  }

  async tick(nowDate = new Date()) {
    if (this._running) return { ran: false, reason: 'already_running' };
    const pdCfg = readEffectivePublishDetectConfig(this._ctx.cfg);
    if (!pdCfg.enabled) {
      return { ran: false, reason: 'disabled' };
    }

    const now = nowDate instanceof Date ? nowDate.getTime() : Number(nowDate) || nowMs();
    const { hhmm, slot } = getShanghaiDateTimeParts(new Date(now));
    const dateStr = slot.slice(0, 10);
    const st = readKv(this._ctx.db, PUBLISH_DETECT_STATE_KEY) || {};

    const isStartupOrWake =
      !this._hasTickedOnce ||
      (Number(st.last_tick_at || 0) > 0 && now - Number(st.last_tick_at) > WAKE_GAP_MS);

    const settlementSlot = this._settlementSlotValue();
    const exactSettle = hhmm === settlementSlot && st.last_settlement_date !== dateStr;
    const missedSettle =
      isStartupOrWake &&
      hhmm > settlementSlot &&
      Boolean(st.last_settlement_date) &&
      st.last_settlement_date < dateStr;
    const dueSettle = exactSettle || missedSettle;

    const lightList = this._lightSlotsList();
    const deepList = this._deepSlotsList();
    const lightDecision = this._pickDueSlot(lightList, st.ran_light_slots?.[dateStr], hhmm, isStartupOrWake);
    const deepDecision = pdCfg.deep.enabled
      ? this._pickDueSlot(deepList, st.ran_deep_slots?.[dateStr], hhmm, isStartupOrWake)
      : { due: false, slotHhmm: null, catchup: false };

    const dueLight = lightDecision.due && st.last_light_slot !== `${dateStr} ${lightDecision.slotHhmm}`;
    const dueDeep = deepDecision.due && st.last_deep_slot !== `${dateStr} ${deepDecision.slotHhmm}`;

    this._hasTickedOnce = true;

    if (!dueSettle && !dueLight && !dueDeep) {
      this._saveState({ last_tick_at: now });
      return { ran: false, reason: 'not_due', hhmm };
    }

    this._running = true;
    try {
      const results = {
        ran: true,
        hhmm,
        slot,
        catchup: Boolean(missedSettle || lightDecision.catchup || deepDecision.catchup),
      };

      if (dueSettle) {
        // 休眠唤醒错过了 00:05 结算：先补跑一轮检测再补做昨日结算
        if (missedSettle) {
          results.pre_settlement_detect = await this.runDetectRound({
            mode: pdCfg.deep.enabled ? 'both' : 'light',
            trigger: 'catchup',
            now,
          });
        }
        this._saveState({ last_settlement_date: dateStr, last_tick_at: now });
        results.settlement = runDailySettlement(this._ctx, { now });
      }

      if (dueLight && dueDeep) {
        const lightSlotKey = `${dateStr} ${lightDecision.slotHhmm}`;
        const deepSlotKey = `${dateStr} ${deepDecision.slotHhmm}`;
        this._saveState({ last_light_slot: lightSlotKey, last_deep_slot: deepSlotKey, last_tick_at: now });
        const det = await this.runDetectRound({ mode: 'both', trigger: 'schedule', now });
        const shortCircuited = det?.skipped === 'no_pending_works';
        this._recordRanSlot(dateStr, 'light', lightDecision.slotHhmm, { shortCircuit: shortCircuited, now });
        if (!det?.deep_quota_exhausted) {
          this._recordRanSlot(dateStr, 'deep', deepDecision.slotHhmm, { shortCircuit: shortCircuited, now });
        }
        results.detect = det;
      } else if (dueLight) {
        const lightSlotKey = `${dateStr} ${lightDecision.slotHhmm}`;
        this._saveState({ last_light_slot: lightSlotKey, last_tick_at: now });
        const det = await this.runDetectRound({ mode: 'light', trigger: 'schedule', now });
        this._recordRanSlot(dateStr, 'light', lightDecision.slotHhmm, {
          shortCircuit: det?.skipped === 'no_pending_works',
          now,
        });
        results.detect = det;
      } else if (dueDeep) {
        const deepSlotKey = `${dateStr} ${deepDecision.slotHhmm}`;
        this._saveState({ last_deep_slot: deepSlotKey, last_tick_at: now });
        const det = await this.runDetectRound({ mode: 'deep', trigger: 'schedule', now });
        if (!det?.deep_quota_exhausted) {
          this._recordRanSlot(dateStr, 'deep', deepDecision.slotHhmm, {
            shortCircuit: det?.skipped === 'no_pending_works',
            now,
          });
        }
        results.detect = det;
      } else {
        this._saveState({ last_tick_at: now });
      }

      return results;
    } finally {
      this._running = false;
    }
  }
}
