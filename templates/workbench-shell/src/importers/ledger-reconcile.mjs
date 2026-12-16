import { ulid } from '../lib/ulid.mjs';
import { nowMs, parseShanghaiDateTime, todayShanghai } from '../lib/time.mjs';
import { loadPlatformsConfig } from '../lib/rules-loader.mjs';
import { autoArchivePublishedRedWork } from '../api/works.mjs';

export const LEDGER_RECONCILE_KV_KEY = 'ledger_reconcile_last';
export const RECONCILE_ACTIVE_STATUSES = ['drafting', 'ready', 'awaiting_publish', 'scheduled'];

const MULTI_ENTRY_TITLE_RE =
  /(?:^|\s*\/\s*|\s*[|｜]\s*)(头条|次条|第[一二三四五六七八九十\d]+条|[一二三四五六七八九十]+条)\s*[：:]\s*/;

const RECURRING_SERIES_RE = /(?:每日|每天|每周|每月|早报|晚报|日报|周报|月报|日更|周更|双周报|晨报|夜报|简报)/;
const EXPLICIT_CANCEL_STATUS_RE =
  /^(?:已取消|取消发布|取消排期|已作废|作废|已弃用|放弃选题|不再发布|暂不发布|暂不发|无需补稿|已改题取消|选题已替换|整稿已替换)(?:$|[\s（(：:—\-])/;
const EXPLICIT_CANCEL_NOTE_MARKER_RE =
  /(?:^|\n)\s*(?:\[(?:取消|已取消|作废|已作废|取消发布|整稿替换)\]|(?:取消标记|作废标记|排期取消|整稿取消)\s*[：:])/;
const NOTE_CANCEL_STATUS_RE = /^(?:无需补稿|休更|无排期|暂不发布|暂不发|已取消|取消发布|已作废|作废)(?:$|[\s（(：:—\-])/;

export function normalizeReconcileTitle(s) {
  return String(s || '')
    .normalize('NFKC')
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .toLowerCase();
}

function escapeRegExp(s) {
  return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseLedgerCellsQuiet(jsonStr) {
  if (!jsonStr) return {};
  try {
    const parsed = JSON.parse(jsonStr);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function isWorkLedgerMissing(w) {
  if (!w) return false;
  if (w.ledger_missing === true) return true;
  if (typeof w.ledger_cells_json === 'string' && w.ledger_cells_json) {
    const lc = parseLedgerCellsQuiet(w.ledger_cells_json);
    if (lc.ledger_missing === true) return true;
  }
  return false;
}

export function isWorkAbsentFromLedger(w) {
  if (!w) return false;
  if (w.ledger_missing === true || w.in_ledger === false) return true;
  if (typeof w.ledger_cells_json === 'string' && w.ledger_cells_json) {
    const lc = parseLedgerCellsQuiet(w.ledger_cells_json);
    if (lc.ledger_missing === true || lc.in_ledger === false) return true;
  }
  return false;
}

function hasNonEmptyAssetList(work) {
  if (Array.isArray(work.assets)) {
    if (work.assets.some((item) => String(item || '').trim())) return true;
  }
  if (typeof work.assets_json === 'string' && work.assets_json.trim() && work.assets_json.trim() !== '[]') {
    try {
      const parsed = JSON.parse(work.assets_json);
      if (Array.isArray(parsed) && parsed.some((item) => String(item || '').trim())) return true;
    } catch {
      // 无法解析的非空 assets_json 按保守策略视为存在素材
      return true;
    }
  }
  return false;
}

/**
 * 在产稿硬保护判定：凡进入就绪/待发/定时（ready / awaiting_publish / scheduled）、
 * 已绑定任一真实成稿/封面/章节/附件素材（video_path / copy_path / wechat_html_path /
 * cover_path / cover_portrait_path / native_chapters_path / 非空 assets_json）、
 * 已派单、被改写（version > 1 或 overridden）、已有线上链接/platform_ref、或为人工/admin 创建的作品，
 * 一律不得被自动作废。
 */
export function hasActiveWorkProtection(w) {
  if (!w || typeof w !== 'object') return { protected: true, reasons: ['missing_work'] };
  const reasons = [];
  if (w.status === 'ready' || w.status === 'awaiting_publish' || w.status === 'scheduled') {
    reasons.push('active_status');
  }
  if (
    String(w.video_path || '').trim() ||
    String(w.copy_path || '').trim() ||
    String(w.wechat_html_path || '').trim() ||
    String(w.cover_path || '').trim() ||
    String(w.cover_portrait_path || '').trim() ||
    String(w.native_chapters_path || '').trim() ||
    hasNonEmptyAssetList(w)
  ) {
    reasons.push('has_produced_assets');
  }
  if (w.dispatched_at != null || String(w.dispatched_to || '').trim()) {
    reasons.push('dispatched');
  }
  if (Number(w.version || 1) > 1) {
    reasons.push('modified_version');
  }
  if (w.created_by === 'admin' || String(w.ext_key || '').startsWith('manual:')) {
    reasons.push('manual_or_admin');
  }
  if (String(w.url || '').trim() || String(w.platform_ref || '').trim()) {
    reasons.push('has_platform_reference');
  }
  const lc = parseLedgerCellsQuiet(w.ledger_cells_json);
  if (Array.isArray(lc.overridden) && lc.overridden.length > 0) {
    reasons.push('has_manual_override');
  }
  return { protected: reasons.length > 0, reasons };
}

export function extractSeriesTokens(raw) {
  const s = String(raw || '').normalize('NFKC').toLowerCase();
  const tokens = new Set();
  for (const m of s.matchAll(/\b(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})日?/g)) {
    const mm = String(Number(m[2])).padStart(2, '0');
    const dd = String(Number(m[3])).padStart(2, '0');
    tokens.add(`md:${mm}-${dd}`);
    tokens.add(`ymd:${m[1]}-${mm}-${dd}`);
  }
  for (const m of s.matchAll(/(?<![\d.])(\d{1,2})[-/.](\d{1,2})(?![\d.])/g)) {
    const mo = Number(m[1]);
    const da = Number(m[2]);
    if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) {
      tokens.add(`md:${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`);
    }
  }
  for (const m of s.matchAll(/(\d{1,2})月(\d{1,2})日?/g)) {
    const mo = Number(m[1]);
    const da = Number(m[2]);
    if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) {
      tokens.add(`md:${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`);
    }
  }
  for (const m of s.matchAll(/第\s*([一二三四五六七八九十百零\d]+)\s*(期|集|篇|讲|课|节|章|回|弹|季|部)/g)) {
    tokens.add(`ep:${m[1]}${m[2]}`);
  }
  for (const m of s.matchAll(/\b(ep|vol|no|issue|part|day|week)\s*\.?\s*0*(\d+)\b/g)) {
    tokens.add(`ep:${m[1]}${m[2]}`);
  }
  for (const m of s.matchAll(/(?:^|\s)#0*(\d+)\b/g)) {
    tokens.add(`ep:#${m[1]}`);
  }
  for (const m of s.matchAll(/[（(]\s*([上中下]|第?[一二三四五六七八九十\d]+)\s*[）)]/g)) {
    tokens.add(`part:${m[1]}`);
  }
  return tokens;
}

export function isRecurringSeriesTitle(raw) {
  return RECURRING_SERIES_RE.test(String(raw || '').normalize('NFKC'));
}

function hasSeriesTokenConflict(wTokens, eTokens) {
  if (wTokens.size === 0 && eTokens.size === 0) return false;
  if (wTokens.size !== eTokens.size) return true;
  for (const t of wTokens) {
    if (!eTokens.has(t)) return true;
  }
  return false;
}

export function readLedgerReconcileState(db) {
  try {
    const row = db.prepare('SELECT value_json FROM workbench_kv WHERE key = ?').get(LEDGER_RECONCILE_KV_KEY);
    if (!row || !row.value_json) return null;
    const parsed = JSON.parse(String(row.value_json));
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      ran_at: typeof parsed.ran_at === 'number' ? parsed.ran_at : null,
      reconcile_date: typeof parsed.reconcile_date === 'string' ? parsed.reconcile_date : null,
      checked: Number(parsed.checked || 0),
      updated: Number(parsed.updated || 0),
      voided: Number(parsed.voided || 0),
      rescheduled: Number(parsed.rescheduled || 0),
      matched_unpublished: Number(parsed.matched_unpublished || 0),
      skipped_protected: Number(parsed.skipped_protected || 0),
      ledger_missing: Number(parsed.ledger_missing || 0),
      suggested: Number(parsed.suggested || 0),
      void_blocked: Boolean(parsed.void_blocked),
      void_blocked_reason: parsed.void_blocked_reason ? String(parsed.void_blocked_reason) : null,
      parse_error_count: Number(parsed.parse_error_count || 0),
      empty_ledger: Boolean(parsed.empty_ledger),
    };
  } catch {
    return null;
  }
}

export function writeLedgerReconcileState(db, payload, now = nowMs()) {
  const safe = {
    ran_at: typeof payload.ran_at === 'number' ? payload.ran_at : now,
    reconcile_date: typeof payload.reconcile_date === 'string' ? payload.reconcile_date : todayShanghai(now),
    checked: Number(payload.checked || 0),
    updated: Number(payload.updated || 0),
    voided: Number(payload.voided || 0),
    rescheduled: Number(payload.rescheduled || 0),
    matched_unpublished: Number(payload.matched_unpublished || 0),
    skipped_protected: Number(payload.skipped_protected || 0),
    ledger_missing: Number(payload.ledger_missing || 0),
    suggested: Number(payload.suggested || 0),
    void_blocked: Boolean(payload.void_blocked),
    void_blocked_reason: payload.void_blocked_reason ? String(payload.void_blocked_reason) : null,
    parse_error_count: Number(payload.parse_error_count || 0),
    empty_ledger: Boolean(payload.empty_ledger),
  };
  db.prepare(
    `INSERT INTO workbench_kv(key, value_json, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).run(LEDGER_RECONCILE_KV_KEY, JSON.stringify(safe), now);
  return safe;
}

function diffCalendarDays(fromDate, toDate) {
  if (!fromDate || !toDate) return null;
  const a = Date.parse(`${fromDate}T00:00:00+08:00`);
  const b = Date.parse(`${toDate}T00:00:00+08:00`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86400000);
}

function extractLabeledPublishedAt(notesRaw, label, planDate) {
  if (!notesRaw || !label) return null;
  const text = String(notesRaw);
  const fullRe = new RegExp(
    `${escapeRegExp(label)}[^\\n。；;]{0,120}?(\\d{4}-\\d{2}-\\d{2})\\s+\`?(\\d{1,2}:\\d{2})\`?\\s*(?:按时上线|发布|已发表|发表)`
  );
  const fullMatch = fullRe.exec(text);
  if (fullMatch) {
    const ts = parseShanghaiDateTime(fullMatch[1], fullMatch[2]);
    if (ts !== null) return ts;
  }
  if (planDate) {
    const hmRe = new RegExp(
      `${escapeRegExp(label)}[^\\n。；;]{0,80}?\`?(\\d{1,2}:\\d{2})\`?\\s*(?:按时上线|发布|已发表|发表)`
    );
    const hmMatch = hmRe.exec(text);
    if (hmMatch) {
      const ts = parseShanghaiDateTime(planDate, hmMatch[1]);
      if (ts !== null) return ts;
    }
  }
  return null;
}

export function extractLedgerEntries(row) {
  const title = String(row.title || '').trim();
  const notesRaw = String(row.notesRaw || '');
  const skipHosts = loadPlatformsConfig().ledgerSkipUrlHosts || [];
  const allUrls = [...notesRaw.matchAll(/https:\/\/[^\s)`"'，。；、）]+/g)]
    .map((m) => m[0])
    .filter((u) => !skipHosts.some((h) => u.includes(h)));

  const entries = [];
  const parts = title.split(MULTI_ENTRY_TITLE_RE);
  let isMultiEntry = false;

  if (parts.length >= 4) {
    const subEntries = [];
    if (parts[0] && parts[0].trim()) {
      subEntries.push({ label: '', text: parts[0].trim() });
    }
    for (let i = 1; i + 1 < parts.length; i += 2) {
      const label = String(parts[i] || '').trim();
      const body = String(parts[i + 1] || '').trim();
      if (body) subEntries.push({ label, text: body });
    }
    if (subEntries.length >= 2 && subEntries.some((e) => e.label)) {
      isMultiEntry = true;
      const labeledTimes = subEntries.map((se) => extractLabeledPublishedAt(notesRaw, se.label, row.planDate));
      const anyLabeledTime = labeledTimes.some((ts) => ts !== null);

      subEntries.forEach((se, idx) => {
        let entryUrl = null;
        if (se.label) {
          const urlRe = new RegExp(
            `${escapeRegExp(se.label)}\\s*[：:（(\\s]*\`?(https:\\/\\/[^\\s)\`"'，。；、）]+)`,
            'i'
          );
          const um = urlRe.exec(notesRaw);
          if (um && !skipHosts.some((h) => um[1].includes(h))) {
            entryUrl = um[1];
          }
        }
        // 多图文子条若缺少显式标签链接，绝不回退到 allUrls[idx] 或整行首条 URL（避免把头条链接写给次条）
        const explicitTime = labeledTimes[idx];
        // 若备注中已出现按标签区分的发布时间，则未标时间的子条不借用其他标签时间；
        // 若整行仅为单次合并推送的共享时间（无分标签时间），才继承行级推送时间。
        const publishedAt = explicitTime !== null ? explicitTime : anyLabeledTime ? null : row.publishedAt || null;
        const publishedAtMissing = explicitTime === null && anyLabeledTime;

        entries.push({
          label: se.label,
          text: se.text,
          norm: normalizeReconcileTitle(se.text),
          url: entryUrl,
          urlMissing: !entryUrl,
          publishedAt,
          publishedAtMissing,
          isSubEntry: true,
          isMultiEntryRow: true,
        });
      });
    }
  }

  entries.push({
    label: '',
    text: title,
    norm: normalizeReconcileTitle(title),
    url: row.url || allUrls[0] || null,
    urlMissing: !(row.url || allUrls[0]),
    publishedAt: row.publishedAt || null,
    publishedAtMissing: false,
    isSubEntry: false,
    isMultiEntryRow: isMultiEntry,
  });

  return entries;
}

function buildBigrams(normStr) {
  const out = new Map();
  if (!normStr || normStr.length < 2) return out;
  for (let i = 0; i < normStr.length - 1; i += 1) {
    const bg = normStr.slice(i, i + 2);
    out.set(bg, (out.get(bg) || 0) + 1);
  }
  return out;
}

function bigramDice(a, b) {
  if (!a || !b || a.length < 2 || b.length < 2) return { dice: 0, overlap: 0 };
  const ba = buildBigrams(a);
  const bb = buildBigrams(b);
  let overlap = 0;
  for (const [k, cnt] of ba.entries()) {
    const other = bb.get(k) || 0;
    if (other > 0) overlap += Math.min(cnt, other);
  }
  const total = a.length - 1 + (b.length - 1);
  return { dice: total > 0 ? (2 * overlap) / total : 0, overlap };
}

function extractKeyTokens(raw) {
  const s = String(raw || '').normalize('NFKC').toLowerCase();
  const tokens = new Set();
  for (const m of s.matchAll(/[a-z0-9]{2,}/g)) {
    tokens.add(m[0]);
  }
  return tokens;
}

function hasSharedAssetFingerprint(work, ledgerRow) {
  const assets = ledgerRow.assets || {};
  const pairs = [
    [work.video_path, assets.video_path],
    [work.copy_path, assets.copy_path],
    [work.wechat_html_path, assets.wechat_html_path],
    [work.cover_path, assets.cover_path],
  ];
  for (const [a, b] of pairs) {
    const sa = String(a || '').trim();
    const sb = String(b || '').trim();
    if (sa && sb && sa === sb) return true;
  }
  return false;
}

function entryClaimKey(row, entry) {
  const subKey = entry && entry.isSubEntry ? entry.label || entry.norm || 'sub' : '__row__';
  return `${row.extKey}|${subKey}`;
}

/**
 * 多图文行命中共享素材指纹时，仅用于定位具体子条；绝不回退整行头条入口。
 * 返回 { status: 'unique', entry, score } 或 { status: 'ambiguous' | 'unmatched', candidates }。
 */
function resolveMultiEntryByAssetFingerprint(work, row, wNorm, wSeries) {
  const subEntries = (row.entries || []).filter((e) => e.isSubEntry && e.norm);
  if (subEntries.length === 0 || !wNorm) {
    return { status: 'unmatched', candidates: [] };
  }

  const scored = [];
  for (const sub of subEntries) {
    const eNorm = sub.norm;
    const eSeries = extractSeriesTokens(sub.text);
    if (hasSeriesTokenConflict(wSeries, eSeries)) continue;

    if (wNorm === eNorm && wNorm.length >= 4) {
      scored.push({ entry: sub, rank: 3, score: 1.0 });
      continue;
    }
    const minLen = Math.min(wNorm.length, eNorm.length);
    const maxLen = Math.max(wNorm.length, eNorm.length);
    if (minLen >= 6 && minLen / maxLen >= 0.45 && (wNorm.includes(eNorm) || eNorm.includes(wNorm))) {
      scored.push({ entry: sub, rank: 2, score: Number((0.9 + 0.05 * (minLen / maxLen)).toFixed(4)) });
      continue;
    }
    if (minLen >= 6) {
      const { dice, overlap } = bigramDice(wNorm, eNorm);
      if (dice >= 0.45 && overlap >= 4) {
        scored.push({ entry: sub, rank: 1, score: Number(dice.toFixed(4)) });
      }
    }
  }

  if (scored.length === 0) return { status: 'unmatched', candidates: [] };
  scored.sort((a, b) => (b.rank !== a.rank ? b.rank - a.rank : b.score - a.score));
  if (scored.length === 1) {
    return { status: 'unique', entry: scored[0].entry, score: scored[0].score };
  }
  const top = scored[0];
  const second = scored[1];
  if (top.rank > second.rank || top.score - second.score >= 0.2) {
    return { status: 'unique', entry: top.entry, score: top.score };
  }
  return { status: 'ambiguous', candidates: scored };
}

function compareCandidates(a, b) {
  if (a.score !== b.score) return b.score - a.score;
  const subA = Boolean(a.entry?.isSubEntry);
  const subB = Boolean(b.entry?.isSubEntry);
  if (subA !== subB) return subA ? -1 : 1;
  const da = a.absDayDiff ?? 999;
  const db = b.absDayDiff ?? 999;
  if (da !== db) return da - db;
  return (b.entry?.url ? 1 : 0) - (a.entry?.url ? 1 : 0);
}

/**
 * 综合评估单条作品与台账候选集合的匹配结果：
 * - mode='published'（已发布对账）：
 *   1) 严格时间窗口 dayDiff ∈ [0, +14]（台账发布日不早于作品计划日，杜绝未来稿被历史行预支）；
 *   2) 仅无歧义强证据可自动转已发布：platform_ref / 无日期序号冲突的精确标题 / 单条素材指纹 / 可唯一归属子条的多图文素材指纹；
 *   3) 出现 ≥2 个可自动匹配候选时拒绝自动改写，降级为待确认建议；
 *   4) 纯包含 / Dice 模糊 / 无法归属子条的多图文共享素材仅产出 suggestions，绝不自动改状态。
 * - mode='unpublished'（未发布对账 / 改期识别）：
 *   窗口允许 [-3, +14]，仅用于确认在账或识别顺延改期，不改 published 状态。
 */
export function evaluateWorkLedgerMatch(
  work,
  indexedRows,
  { mode = 'published', claimedEntryKeys = null } = {}
) {
  if (!work || !Array.isArray(indexedRows) || indexedRows.length === 0) {
    return { match: null, autoEligible: false, ambiguous: false, suggestions: [] };
  }

  const isPublishedMode = mode !== 'unpublished';
  const minDayDiff = isPublishedMode ? 0 : -3;
  const maxDayDiff = 14;

  const wNorm = normalizeReconcileTitle(work.title);
  const wTokens = extractKeyTokens(work.title);
  const wSeries = extractSeriesTokens(work.title);
  const wIsRecurring = isRecurringSeriesTitle(work.title);

  // 按 (row.extKey, entryKey) 去重，避免同一条目同时命中标题和指纹时误判为“多候选歧义”
  const autoByKey = new Map();
  const suggestionList = [];

  const registerAuto = (cand) => {
    const key = entryClaimKey(cand.row, cand.entry);
    if (claimedEntryKeys && claimedEntryKeys.has(key)) return;
    const prev = autoByKey.get(key);
    if (!prev || compareCandidates(cand, prev) < 0) {
      autoByKey.set(key, cand);
    }
  };

  for (const row of indexedRows) {
    if (row.platform !== work.platform) continue;
    const dayDiff = diffCalendarDays(work.plan_date, row.planDate);
    if (dayDiff === null || dayDiff < minDayDiff || dayDiff > maxDayDiff) continue;
    const absDayDiff = Math.abs(dayDiff);
    const isMultiEntry = Boolean(row.isMultiEntry || row.entries?.some((e) => e.isSubEntry));

    // 强证据 1：platform_ref（仅单条目行）
    if (
      !isMultiEntry &&
      work.platform_ref &&
      row.platformRef &&
      String(work.platform_ref).trim() === String(row.platformRef).trim()
    ) {
      const primaryEntry = row.entries[row.entries.length - 1];
      registerAuto({
        row,
        entry: primaryEntry,
        score: 1.0,
        reason: 'platform_ref',
        dayDiff,
        absDayDiff,
      });
    }

    // 强证据 2：共享素材指纹（同窗口 [0, +14]）
    if (hasSharedAssetFingerprint(work, row)) {
      if (!isMultiEntry) {
        const primaryEntry = row.entries[row.entries.length - 1];
        registerAuto({
          row,
          entry: primaryEntry,
          score: 0.98,
          reason: 'asset_fingerprint',
          dayDiff,
          absDayDiff,
        });
      } else {
        const resolved = resolveMultiEntryByAssetFingerprint(work, row, wNorm, wSeries);
        if (resolved.status === 'unique' && resolved.entry) {
          registerAuto({
            row,
            entry: resolved.entry,
            score: 0.97,
            reason: 'asset_fingerprint_subentry',
            dayDiff,
            absDayDiff,
          });
        } else {
          suggestionList.push({
            row,
            entry: null,
            score: 0.85,
            reason: 'asset_fingerprint_multi_entry_ambiguous',
            dayDiff,
            absDayDiff,
          });
        }
      }
    }

    if (!wNorm) continue;

    for (const entry of row.entries) {
      // 多图文行跳过整行组合标题的模糊/包含匹配（仅允许作品本身就是完全相同的组合标题）
      if (isMultiEntry && !entry.isSubEntry && wNorm !== entry.norm) continue;

      const eNorm = entry.norm;
      if (!eNorm) continue;
      const eSeries = extractSeriesTokens(entry.text);
      if (hasSeriesTokenConflict(wSeries, eSeries)) continue;

      const isSeriesOrDated =
        wSeries.size > 0 || eSeries.size > 0 || wIsRecurring || isRecurringSeriesTitle(entry.text);

      // 强证据 3：归一化精确标题匹配（已发布模式排除日期/序号/连载型标题）
      if (wNorm === eNorm && wNorm.length >= 4) {
        if (!isPublishedMode || !isSeriesOrDated) {
          registerAuto({
            row,
            entry,
            score: entry.isSubEntry ? 1.0 : 0.99,
            reason: entry.isSubEntry ? 'merged_subentry_exact' : 'title_exact',
            dayDiff,
            absDayDiff,
          });
        } else if (dayDiff === 0) {
          suggestionList.push({
            row,
            entry,
            score: 0.9,
            reason: 'series_title_needs_confirm',
            dayDiff,
            absDayDiff,
          });
        }
        continue;
      }

      // 以下均为弱证据：仅产出待确认建议，绝不自动改 published
      const minLen = Math.min(wNorm.length, eNorm.length);
      const maxLen = Math.max(wNorm.length, eNorm.length);
      if (minLen >= 8 && minLen / maxLen >= 0.45 && (wNorm.includes(eNorm) || eNorm.includes(wNorm))) {
        if (!isSeriesOrDated || dayDiff === 0) {
          suggestionList.push({
            row,
            entry,
            score: entry.isSubEntry ? 0.94 : 0.92,
            reason: entry.isSubEntry ? 'merged_subentry_contain' : 'title_contain',
            dayDiff,
            absDayDiff,
          });
        }
        continue;
      }

      if (dayDiff < 0 || dayDiff > 7 || minLen < 6) continue;
      if (isSeriesOrDated && dayDiff !== 0) continue;

      const { dice, overlap } = bigramDice(wNorm, eNorm);
      let sharedTokens = 0;
      if (wTokens.size > 0) {
        const eTokens = extractKeyTokens(entry.text);
        for (const t of wTokens) {
          if (eTokens.has(t)) sharedTokens += 1;
        }
      }
      const sameDayPass =
        dayDiff === 0 &&
        ((dice >= 0.55 && overlap >= 4) || (dice >= 0.42 && sharedTokens >= 1 && overlap >= 4));
      const crossDayPass =
        dayDiff > 0 &&
        ((entry.isSubEntry && dice >= 0.62 && overlap >= 5) || (dice >= 0.68 && overlap >= 6));

      if (sameDayPass || crossDayPass) {
        suggestionList.push({
          row,
          entry,
          score: Number(dice.toFixed(4)),
          reason: entry.isSubEntry ? 'merged_subentry_fuzzy' : 'title_fuzzy',
          dayDiff,
          absDayDiff,
        });
      }
    }
  }

  const autoCandidates = [...autoByKey.values()].sort(compareCandidates);
  suggestionList.sort(compareCandidates);

  if (autoCandidates.length === 1) {
    return {
      match: autoCandidates[0],
      autoEligible: true,
      ambiguous: false,
      suggestions: suggestionList,
    };
  }

  if (autoCandidates.length >= 2) {
    const ambiguousSuggestions = autoCandidates.map((c) => ({ ...c, reason: 'ambiguous_candidates' }));
    return {
      match: null,
      autoEligible: false,
      ambiguous: true,
      suggestions: [...ambiguousSuggestions, ...suggestionList],
    };
  }

  return {
    match: null,
    autoEligible: false,
    ambiguous: false,
    suggestions: suggestionList,
  };
}

export function matchWorkAgainstLedgerEntries(work, indexedRows, options = {}) {
  const res = evaluateWorkLedgerMatch(work, indexedRows, options);
  return res.autoEligible ? res.match : null;
}

function hasExplicitCancelEvidence(work, cancelNoteSlots) {
  const statusRaw = String(work.status_raw || '').trim();
  if (statusRaw && EXPLICIT_CANCEL_STATUS_RE.test(statusRaw)) {
    return true;
  }
  const cells = parseLedgerCellsQuiet(work.ledger_cells_json);
  if (cells.reconcile_cancel === true || cells.cancelled === true) {
    return true;
  }
  const notesRaw = String(work.notes_raw || '');
  if (EXPLICIT_CANCEL_NOTE_MARKER_RE.test(notesRaw)) {
    return true;
  }
  if (work.plan_date && cancelNoteSlots.has(`${work.plan_date}|${work.platform}`)) {
    return true;
  }
  return false;
}

function appendNoteIdempotent(existingNote, line) {
  const base = String(existingNote || '').trim();
  const addition = String(line || '').trim();
  if (!addition) return base;
  if (base.includes(addition)) return base;
  return base ? `${base}\n${addition}` : addition;
}

function recordReconcileAudit(db, audit, { now, traceId, targetType, targetId, detail }) {
  if (audit && typeof audit.record === 'function') {
    audit.record({
      traceId: traceId || ulid(now),
      actorRole: 'system',
      actorLabel: 'ledger-reconcile',
      action: 'auto_reconcile_works',
      targetType,
      targetId,
      result: 'ok',
      detail,
    });
    return;
  }
  try {
    db.prepare(
      `INSERT INTO audit_logs(ts, trace_id, actor_role, actor_label, action, target_type, target_id, result, code, detail_json)
       VALUES (?, ?, 'system', 'ledger-reconcile', 'auto_reconcile_works', ?, ?, 'ok', NULL, ?)`
    ).run(now, traceId || ulid(now), targetType, targetId, JSON.stringify(detail));
  } catch {
    // 审计表不可写时不阻塞对账主流程
  }
}

function serializeSuggestionPayload(suggestions, now) {
  if (!Array.isArray(suggestions) || suggestions.length === 0) return null;
  const top = suggestions.slice(0, 3).map((s) => ({
    plan_date: s.row?.planDate || null,
    ext_key: s.row?.extKey || null,
    title: s.entry?.text || s.row?.title || '',
    label: s.entry?.label || null,
    url: s.entry ? s.entry.url || null : null,
    reason: s.reason,
    score: s.score,
  }));
  return {
    kind: top[0].reason === 'ambiguous_candidates' ? 'ambiguous' : 'possible_published',
    reason: top[0].reason,
    candidates: top,
    detected_at: now,
  };
}

/**
 * 台账对账（幂等、失败关闭）：
 * 每次台账导入后扫描 status IN ('drafting','ready','awaiting_publish','scheduled') 且 review_archived = 0 的 works：
 * 1) 本次精确命中的记录（seenWorkIds）直接保护并清除缺账/建议标记；
 * 2) 若无歧义匹配到台账中的「已发布」记录（dayDiff ∈ [0, +14]，强证据：platform_ref / 无连载冲突精确标题 / 可唯一归属的素材指纹），
 *    自动标 published 并回填对应子条 url、published_at（子条缺链绝不回退整行头条链接）；
 *    纯模糊 / 多候选歧义仅记入建议（reconcile_suggestion），不自动改状态；
 * 3) 若匹配到台账中的「未发布」记录：
 *    - 若为历史未保护 ledger 占位且同题已顺延到更晚日期（dayDiff > 0），在允许作废时自动归档旧日重复占位；
 *    - 其余视为在账并清除缺账标记；
 * 4) 若在台账中查不到：
 *    - 存在解析失败行（parseErrorCount > 0）或关闭自动作废时，一律不作废；
 *    - 凡已进入 awaiting_publish/scheduled、带真实成稿素材、已派单、version > 1 或 manual/admin 的在产稿，一律硬保护不作废；
 *    - 仅当 plan_date < todayStr 且无在产硬保护，且存在正向证据（同日同平台已有已发布替代，或明确取消/替换标记）时，才自动作废留痕；
 *    - 其余过往缺账稿保持 review_archived = 0，标记 ledger_missing = true（界面显示「待核缺账」且继续计入逾期与午夜结算），绝不隐藏逾期。
 */
export function reconcileWorksAgainstLedger(
  db,
  cfg,
  ledgerItems,
  {
    seenWorkIds = new Set(),
    dryRun = false,
    now = nowMs(),
    todayStr = todayShanghai(now),
    audit = null,
    traceId = null,
    allowAutoVoid = true,
    parseErrorCount = 0,
    voidBlockedReason = null,
    noteRows = [],
  } = {}
) {
  const cfgAllowsAutoVoid = cfg?.reconcile?.autoVoid !== false && cfg?.reconcile?.auto_void !== false;
  const parsedErrCnt = Number(parseErrorCount || 0);
  const canAutoVoid = allowAutoVoid !== false && cfgAllowsAutoVoid && parsedErrCnt === 0;
  const effectiveBlockedReason = canAutoVoid
    ? null
    : parsedErrCnt > 0
      ? 'parse_errors'
      : voidBlockedReason || (!cfgAllowsAutoVoid ? 'config_disabled' : 'disabled');

  const result = {
    checked: 0,
    updated: 0,
    voided: 0,
    rescheduled: 0,
    matched_unpublished: 0,
    skipped_protected: 0,
    ledger_missing: 0,
    suggested: 0,
    void_blocked: !canAutoVoid,
    void_blocked_reason: effectiveBlockedReason,
    parse_error_count: parsedErrCnt,
    empty_ledger: false,
    reconcile_date: todayStr,
    updated_ids: [],
    voided_ids: [],
    rescheduled_ids: [],
    matched_unpublished_ids: [],
    protected_ids: [],
    ledger_missing_ids: [],
    suggested_ids: [],
    suggestions: [],
    warnings: [],
  };

  if (!Array.isArray(ledgerItems) || ledgerItems.length === 0) {
    result.empty_ledger = true;
    result.void_blocked = true;
    result.void_blocked_reason = effectiveBlockedReason || 'empty_ledger';
    if (!dryRun) {
      writeLedgerReconcileState(db, { ...result, ran_at: now }, now);
    }
    return result;
  }

  const publishedRows = [];
  const unpublishedRows = [];
  const publishedSlots = new Set();

  for (const item of ledgerItems) {
    const entries = extractLedgerEntries(item);
    const isMultiEntry = entries.some((e) => e.isSubEntry);
    const indexed = { ...item, entries, isMultiEntry };
    if (item.status === 'published' || item.status === 'restricted') {
      publishedRows.push(indexed);
      publishedSlots.add(`${item.planDate}|${item.platform}`);
    } else {
      unpublishedRows.push(indexed);
    }
  }

  const cancelNoteSlots = new Set();
  for (const nr of Array.isArray(noteRows) ? noteRows : []) {
    if (!nr || !nr.planDate || !nr.platform) continue;
    if (NOTE_CANCEL_STATUS_RE.test(String(nr.statusRaw || '').trim())) {
      cancelNoteSlots.add(`${nr.planDate}|${nr.platform}`);
    }
  }

  const ph = RECONCILE_ACTIVE_STATUSES.map(() => '?').join(', ');
  const candidates = db
    .prepare(
      `SELECT * FROM works
        WHERE status IN (${ph})
          AND review_archived = 0
        ORDER BY plan_date ASC, id ASC`
    )
    .all(...RECONCILE_ACTIVE_STATUSES);

  result.checked = candidates.length;
  const runTraceId = traceId || ulid(now);
  const claimedPublishedEntries = new Set();

  for (const w of candidates) {
    const wid = String(w.id);
    if (seenWorkIds.has(wid)) {
      result.matched_unpublished += 1;
      result.matched_unpublished_ids.push(wid);
      if (!dryRun) {
        const cells = parseLedgerCellsQuiet(w.ledger_cells_json);
        if (cells.ledger_missing === true || cells.in_ledger === false || cells.reconcile_suggestion) {
          cells.in_ledger = true;
          cells.ledger_missing = false;
          delete cells.ledger_missing_since;
          delete cells.reconcile_suggestion;
          db.prepare('UPDATE works SET ledger_cells_json = ? WHERE id = ?').run(JSON.stringify(cells), wid);
        }
      }
      continue;
    }

    // 规则 A：评估台账中的已发布记录（仅无歧义强证据才自动转已发布）
    const pubEval = evaluateWorkLedgerMatch(w, publishedRows, {
      mode: 'published',
      claimedEntryKeys: claimedPublishedEntries,
    });
    if (pubEval.autoEligible && pubEval.match) {
      const pubMatch = pubEval.match;
      claimedPublishedEntries.add(entryClaimKey(pubMatch.row, pubMatch.entry));

      const nextStatus = pubMatch.row.status === 'restricted' ? 'restricted' : 'published';
      const nextStatusRaw = pubMatch.entry.label
        ? `已发布（并入${pubMatch.entry.label}）`
        : pubMatch.row.statusRaw || '已发布';

      // 多图文子条缺独立链接时一律留空并告警（绝不回退整行头条链接，亦不保留历史误填的旧跨条目 URL）
      const subUrlMissing = Boolean(pubMatch.entry.isSubEntry && pubMatch.entry.urlMissing);
      const clearedStaleUrl = subUrlMissing && w.url ? String(w.url) : null;
      const nextUrl = pubMatch.entry.isSubEntry
        ? pubMatch.entry.url || null
        : pubMatch.entry.url || pubMatch.row.url || w.url || null;
      if (subUrlMissing) {
        result.warnings.push({
          work_id: wid,
          detail: clearedStaleUrl
            ? `多图文子条「${pubMatch.entry.label || pubMatch.entry.text}」缺少独立链接，已清空旧跨条目链接且不回退头条链接`
            : `多图文子条「${pubMatch.entry.label || pubMatch.entry.text}」缺少独立链接，已留空且不回退头条链接`,
        });
      }

      const fallbackMidnight = parseShanghaiDateTime(pubMatch.row.planDate, '00:00') || now;
      const publishedAtUnknown = Boolean(pubMatch.entry.isSubEntry && pubMatch.entry.publishedAtMissing);
      const clearedStalePublishedAt = publishedAtUnknown && w.published_at ? Number(w.published_at) : null;
      const nextPublishedAt = pubMatch.entry.isSubEntry
        ? pubMatch.entry.publishedAt || fallbackMidnight
        : pubMatch.entry.publishedAt || pubMatch.row.publishedAt || w.published_at || fallbackMidnight;
      if (publishedAtUnknown) {
        result.warnings.push({
          work_id: wid,
          detail: clearedStalePublishedAt
            ? `多图文子条「${pubMatch.entry.label || pubMatch.entry.text}」缺少独立发布时间，已清除旧跨条目时间并按当日 00:00 占位`
            : `多图文子条「${pubMatch.entry.label || pubMatch.entry.text}」缺少独立发布时间，已按当日 00:00 占位且不借用其他条目时间`,
        });
      }

      const nextPlatformRef = pubMatch.entry.isSubEntry ? w.platform_ref || null : pubMatch.row.platformRef || w.platform_ref || null;
      const traceNote = `台账对账自动标为已发布：匹配 ${pubMatch.row.planDate} 台账记录${
        pubMatch.entry.label ? `（${pubMatch.entry.label}）` : ''
      }，${todayStr} 对账`;
      const nextNotesRaw = appendNoteIdempotent(w.notes_raw, traceNote);

      const cells = parseLedgerCellsQuiet(w.ledger_cells_json);
      const ov = new Set(Array.isArray(cells.overridden) ? cells.overridden : []);
      ov.add('status');
      const nextCells = {
        ...cells,
        overridden: [...ov],
        in_ledger: true,
        ledger_missing: false,
        reconciled_merged: true,
        reconciled_at: now,
        reconciled_from_ext_key: pubMatch.row.extKey,
        reconciled_entry_label: pubMatch.entry.label || '',
        ...(publishedAtUnknown ? { published_at_unknown: true } : {}),
      };
      delete nextCells.ledger_missing_since;
      delete nextCells.reconcile_suggestion;

      result.updated += 1;
      result.updated_ids.push(wid);

      if (!dryRun) {
        db.prepare(
          `UPDATE works
              SET status = ?,
                  status_raw = ?,
                  url = ?,
                  published_at = ?,
                  platform_ref = ?,
                  notes_raw = ?,
                  ledger_cells_json = ?,
                  updated_at = ?
            WHERE id = ?`
        ).run(
          nextStatus,
          nextStatusRaw,
          nextUrl,
          nextPublishedAt,
          nextPlatformRef,
          nextNotesRaw,
          JSON.stringify(nextCells),
          now,
          wid
        );
        if (nextStatus === 'published' && w.compliance_level === 'red') {
          autoArchivePublishedRedWork(db, wid, {
            audit,
            traceId: runTraceId,
            actorRole: 'system',
            actorLabel: 'ledger-reconcile',
            now,
            cfg,
          });
        }
        recordReconcileAudit(db, audit, {
          now,
          traceId: runTraceId,
          targetType: 'work',
          targetId: wid,
          detail: {
            kind: 'matched_published',
            prev_status: w.status,
            next_status: nextStatus,
            matched_plan_date: pubMatch.row.planDate,
            matched_entry_label: pubMatch.entry.label || null,
            matched_url: nextUrl,
            cleared_stale_url: clearedStaleUrl,
            cleared_stale_published_at: clearedStalePublishedAt,
            score: pubMatch.score,
            reason: pubMatch.reason,
          },
        });
      }
      continue;
    }

    const suggestionPayload = serializeSuggestionPayload(pubEval.suggestions, now);
    if (suggestionPayload) {
      result.suggested += 1;
      result.suggested_ids.push(wid);
      result.suggestions.push({ work_id: wid, ...suggestionPayload });
    }

    // 规则 B0：匹配台账中的未发布记录
    const unpubEval = evaluateWorkLedgerMatch(w, unpublishedRows, { mode: 'unpublished' });
    const unpubMatch = unpubEval.autoEligible ? unpubEval.match : null;
    const isPastDate = Boolean(w.plan_date && String(w.plan_date) < String(todayStr));
    const isLedgerImportRow = w.created_by === 'import' && String(w.ext_key || '').startsWith('ledger:');
    const protection = hasActiveWorkProtection(w);

    if (unpubMatch) {
      const isRescheduledDuplicate =
        isLedgerImportRow &&
        unpubMatch.row.extKey !== w.ext_key &&
        unpubMatch.dayDiff > 0 &&
        (unpubMatch.reason === 'title_exact' || unpubMatch.reason === 'merged_subentry_exact');

      // P2-1：原台账未保护占位行若已顺延改期到更晚日期，归档旧日重复记录并保留新日期行
      if (isRescheduledDuplicate && canAutoVoid && !protection.protected) {
        const reviewNote = `台账对账自动归档：同题已顺延改期至 ${unpubMatch.row.planDate}，${todayStr} 对账`;
        const cells = parseLedgerCellsQuiet(w.ledger_cells_json);
        const nextCells = {
          ...cells,
          in_ledger: false,
          ledger_missing: false,
          reconciled_rescheduled: true,
          reconciled_to_plan_date: unpubMatch.row.planDate,
          reconciled_to_ext_key: unpubMatch.row.extKey,
          reconciled_at: now,
        };
        delete nextCells.ledger_missing_since;
        delete nextCells.reconcile_suggestion;

        result.rescheduled += 1;
        result.rescheduled_ids.push(wid);

        if (!dryRun) {
          db.prepare(
            `UPDATE works
                SET review_archived = 1,
                    review_note = ?,
                    review_archived_at = ?,
                    ledger_cells_json = ?,
                    updated_at = ?
              WHERE id = ? AND review_archived = 0`
          ).run(reviewNote, now, JSON.stringify(nextCells), now, wid);
          recordReconcileAudit(db, audit, {
            now,
            traceId: runTraceId,
            targetType: 'work',
            targetId: wid,
            detail: {
              kind: 'archived_rescheduled',
              prev_status: w.status,
              prev_plan_date: w.plan_date,
              target_plan_date: unpubMatch.row.planDate,
              target_ext_key: unpubMatch.row.extKey,
              review_note: reviewNote,
            },
          });
        }
        continue;
      }

      if (isRescheduledDuplicate && (protection.protected || !canAutoVoid)) {
        // 受保护或暂停作废的顺延旧稿：不自动归档，按缺账提示并附改期建议
        result.skipped_protected += 1;
        result.protected_ids.push(wid);
        if (isPastDate) {
          result.ledger_missing += 1;
          result.ledger_missing_ids.push(wid);
        }
        if (!dryRun) {
          const cells = parseLedgerCellsQuiet(w.ledger_cells_json);
          cells.in_ledger = false;
          if (isPastDate) {
            cells.ledger_missing = true;
            if (!cells.ledger_missing_since) cells.ledger_missing_since = todayStr;
          }
          cells.reconcile_suggestion = {
            kind: 'rescheduled_candidate',
            reason: 'rescheduled_duplicate',
            candidates: [
              {
                plan_date: unpubMatch.row.planDate,
                ext_key: unpubMatch.row.extKey,
                title: unpubMatch.entry.text,
                label: unpubMatch.entry.label || null,
                url: null,
                reason: 'rescheduled_duplicate',
                score: unpubMatch.score,
              },
            ],
            detected_at: now,
          };
          db.prepare('UPDATE works SET ledger_cells_json = ? WHERE id = ?').run(JSON.stringify(cells), wid);
        }
        continue;
      }

      result.matched_unpublished += 1;
      result.matched_unpublished_ids.push(wid);
      if (!dryRun) {
        const cells = parseLedgerCellsQuiet(w.ledger_cells_json);
        const needUpdate =
          cells.in_ledger !== true ||
          cells.ledger_missing === true ||
          Boolean(suggestionPayload) !== Boolean(cells.reconcile_suggestion);
        if (needUpdate) {
          cells.in_ledger = true;
          cells.ledger_missing = false;
          delete cells.ledger_missing_since;
          if (suggestionPayload) cells.reconcile_suggestion = suggestionPayload;
          else delete cells.reconcile_suggestion;
          db.prepare('UPDATE works SET ledger_cells_json = ? WHERE id = ?').run(JSON.stringify(cells), wid);
        }
      }
      continue;
    }

    // 规则 B1：台账中查不到
    const hasPublishedSlotReplacement = Boolean(w.plan_date && publishedSlots.has(`${w.plan_date}|${w.platform}`));
    const hasCancelEvidence = hasExplicitCancelEvidence(w, cancelNoteSlots);
    const hasPositiveVoidEvidence = hasPublishedSlotReplacement || hasCancelEvidence;

    // 仅允许在满足全部条件时自动作废：
    // 1) 未被解析坏行/配置阻断（canAutoVoid）
    // 2) 计划日期已过（isPastDate）
    // 3) 非在产硬保护稿（!protection.protected）
    // 4) 具备正向替换或明确取消证据（hasPositiveVoidEvidence）
    // 缺行本身绝不是自动作废依据！
    const shouldAutoVoid = canAutoVoid && isPastDate && !protection.protected && hasPositiveVoidEvidence;

    if (shouldAutoVoid) {
      const evidenceText = hasPublishedSlotReplacement ? '同槽位已有已发布替代记录' : '存在明确取消/替换标记';
      const reviewNote = `台账对账自动作废：${evidenceText}，${todayStr} 对账`;
      const cells = parseLedgerCellsQuiet(w.ledger_cells_json);
      const nextCells = {
        ...cells,
        in_ledger: false,
        ledger_missing: false,
        reconciled_voided: true,
        reconciled_void_evidence: hasPublishedSlotReplacement ? 'slot_replacement' : 'explicit_cancel',
        reconciled_at: now,
      };
      delete nextCells.ledger_missing_since;
      delete nextCells.reconcile_suggestion;

      result.voided += 1;
      result.voided_ids.push(wid);

      if (!dryRun) {
        db.prepare(
          `UPDATE works
              SET review_archived = 1,
                  review_note = ?,
                  review_archived_at = ?,
                  ledger_cells_json = ?,
                  updated_at = ?
            WHERE id = ? AND review_archived = 0`
        ).run(reviewNote, now, JSON.stringify(nextCells), now, wid);
        recordReconcileAudit(db, audit, {
          now,
          traceId: runTraceId,
          targetType: 'work',
          targetId: wid,
          detail: {
            kind: 'voided_missing',
            prev_status: w.status,
            ext_key: w.ext_key,
            created_by: w.created_by,
            plan_date: w.plan_date,
            platform: w.platform,
            title: w.title,
            has_slot_replacement: hasPublishedSlotReplacement,
            has_cancel_evidence: hasCancelEvidence,
            review_note: reviewNote,
          },
        });
      }
      continue;
    }

    // 其余记录保留不作废：
    // - 当日/未来排期（plan_date >= todayStr）保护在产稿；
    // - 过往受保护或无正向证据的缺账稿保留 review_archived = 0，标记 ledger_missing = true 提示「待核缺账」且不隐藏逾期。
    result.skipped_protected += 1;
    result.protected_ids.push(wid);
    if (isPastDate) {
      result.ledger_missing += 1;
      result.ledger_missing_ids.push(wid);
    }
    if (!dryRun) {
      const cells = parseLedgerCellsQuiet(w.ledger_cells_json);
      let mutated = false;
      if (isPastDate) {
        if (cells.ledger_missing !== true) {
          cells.ledger_missing = true;
          mutated = true;
        }
        if (!cells.ledger_missing_since) {
          cells.ledger_missing_since = todayStr;
          mutated = true;
        }
        if (cells.in_ledger !== false) {
          cells.in_ledger = false;
          mutated = true;
        }
      } else if (cells.ledger_missing === true) {
        cells.ledger_missing = false;
        delete cells.ledger_missing_since;
        mutated = true;
      }
      if (suggestionPayload) {
        cells.reconcile_suggestion = suggestionPayload;
        mutated = true;
      } else if (cells.reconcile_suggestion) {
        delete cells.reconcile_suggestion;
        mutated = true;
      }
      if (mutated) {
        db.prepare('UPDATE works SET ledger_cells_json = ? WHERE id = ?').run(JSON.stringify(cells), wid);
      }
    }
  }

  if (!dryRun) {
    writeLedgerReconcileState(db, { ...result, ran_at: now }, now);
    recordReconcileAudit(db, audit, {
      now,
      traceId: runTraceId,
      targetType: 'system',
      targetId: 'ledger_reconcile',
      detail: {
        reconcile_date: todayStr,
        checked: result.checked,
        updated: result.updated,
        voided: result.voided,
        rescheduled: result.rescheduled,
        matched_unpublished: result.matched_unpublished,
        skipped_protected: result.skipped_protected,
        ledger_missing: result.ledger_missing,
        suggested: result.suggested,
        void_blocked: result.void_blocked,
        void_blocked_reason: result.void_blocked_reason,
        parse_error_count: result.parse_error_count,
        updated_ids: result.updated_ids,
        voided_ids: result.voided_ids,
        rescheduled_ids: result.rescheduled_ids,
        ledger_missing_ids: result.ledger_missing_ids,
        suggested_ids: result.suggested_ids,
      },
    });
  }

  return result;
}
