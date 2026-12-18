import fs from 'node:fs';
import { chapterSource } from '../lib/native-chapters.mjs';
import path from 'node:path';
import { sha256Hex } from '../lib/hash.mjs';
import { addDays, formatShanghaiCompact, nowMs, parseShanghaiDateTime, todayShanghai } from '../lib/time.mjs';
import { ulid } from '../lib/ulid.mjs';
import { WbError } from '../http/errors.mjs';
import { chaptersKeyOf, loadPlatformSpecs, loadPlatformsConfig, resolveQaTableName, resolveQaWorkCol, schemaMeta, variantMetaOf } from '../lib/rules-loader.mjs';
import { autoArchivePublishedRedWork } from '../api/works.mjs';
import { withBusyRetry } from '../db.mjs';
import {
  extractSeriesTokens,
  hasActiveWorkProtection,
  isWorkAbsentFromLedger,
  isWorkLedgerMissing,
  readLedgerReconcileState,
  reconcileWorksAgainstLedger,
  writeLedgerReconcileState,
} from './ledger-reconcile.mjs';

export {
  hasActiveWorkProtection,
  isWorkAbsentFromLedger,
  isWorkLedgerMissing,
  readLedgerReconcileState,
  reconcileWorksAgainstLedger,
};

const EMPTY_CELL_RE = /^(?:|—|-|--|无|暂无|N\/A|\/)$/i;
const NOTE_STATUS_RE = /^(?:无需补稿|休更|无排期|暂不发布|暂不发|跳过|说明|备注)/;
const NOTE_TITLE_PREFIX_RE = /^(?:本周|下周|今日|明日|说明[：:]?|备注[：:]?|注[：:]?|无需补稿|排期说明)/;
const NOTE_TITLE_BODY_RE = /(?:无需补稿|无.{0,8}排期|休更|排期说明)/;

function isValidIsoCalendarDate(str) {
  const s = String(str || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() + 1 === m && dt.getUTCDate() === d;
}

function runInImmediateTx(db, fn) {
  let mode = 'tx';
  try {
    withBusyRetry(() => db.exec('BEGIN IMMEDIATE'));
  } catch (err) {
    const msg = String(err?.message || err || '').toLowerCase();
    if (msg.includes('within a transaction')) {
      mode = 'savepoint';
      withBusyRetry(() => db.exec('SAVEPOINT wb_ledger_import'));
    } else {
      throw err;
    }
  }
  try {
    const out = fn();
    if (mode === 'tx') withBusyRetry(() => db.exec('COMMIT'));
    else withBusyRetry(() => db.exec('RELEASE SAVEPOINT wb_ledger_import'));
    return out;
  } catch (err) {
    try {
      if (mode === 'tx') db.exec('ROLLBACK');
      else {
        db.exec('ROLLBACK TO SAVEPOINT wb_ledger_import');
        db.exec('RELEASE SAVEPOINT wb_ledger_import');
      }
    } catch {
      // 忽略回滚二次异常，保留原始错误
    }
    throw err;
  }
}

/**
 * Identify narrative/informational note rows written into content-ledger.md
 * (e.g. "本周视频号 周二/四/六 已发，12-13 周日无视频号排期" / status="无需补稿")
 * so the importer skips creating fake works while preserving them on export.
 * Note: an empty title with non-empty date/platform/status is treated as a parse error, NOT a note row.
 */
export function isLedgerNoteRow({
  planDate = '',
  platRaw = '',
  title = '',
  lineRaw = '',
  assetsCol = '',
  statusRaw = '',
} = {}) {
  const d = String(planDate || '').trim();
  const p = String(platRaw || '').trim();
  const t = String(title || '').trim();
  const l = String(lineRaw || '').trim();
  const a = String(assetsCol || '').trim();
  const s = String(statusRaw || '').trim();
  if (NOTE_STATUS_RE.test(s)) return true;
  if (!t) {
    return (
      EMPTY_CELL_RE.test(d) &&
      EMPTY_CELL_RE.test(p) &&
      EMPTY_CELL_RE.test(l) &&
      EMPTY_CELL_RE.test(a) &&
      EMPTY_CELL_RE.test(s)
    );
  }
  const noAssets = EMPTY_CELL_RE.test(a);
  if (noAssets && NOTE_TITLE_PREFIX_RE.test(t)) return true;
  if (noAssets && EMPTY_CELL_RE.test(l) && NOTE_TITLE_BODY_RE.test(t)) return true;
  return false;
}

export function normalizeTitle(s) {
  return String(s || '')
    .normalize('NFKC')
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .toLowerCase();
}

const DEFAULT_PREFIX_SUFFIX_RE =
  /^(?:\((?:[a-zA-Z]?\d+|第?[一二三四五六七八九十百\d]+[题期条项]|question\/\d+|#\d+)\)|question\/\d+|#\d+)$/i;

function normalizePlatformAlias(raw) {
  return String(raw || '')
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .toLowerCase();
}

function matchesPrefixAliasWithSuffix(rawTrimmed, prefix, suffixPattern) {
  const nfkcRaw = String(rawTrimmed || '').normalize('NFKC').trim();
  const nfkcPrefix = String(prefix || '').normalize('NFKC').trim();
  if (!nfkcPrefix) return false;
  if (!nfkcRaw.toLowerCase().startsWith(nfkcPrefix.toLowerCase())) return false;
  const remainder = nfkcRaw.slice(nfkcPrefix.length).trim();
  if (!remainder) return true;
  let re = DEFAULT_PREFIX_SUFFIX_RE;
  if (typeof suffixPattern === 'string' && suffixPattern.trim()) {
    try {
      re = new RegExp(suffixPattern, 'i');
    } catch {
      re = DEFAULT_PREFIX_SUFFIX_RE;
    }
  }
  return re.test(remainder);
}

export function mapPlatform(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const norm = normalizePlatformAlias(s);
  if (!norm) return null;
  const variants = loadPlatformsConfig().variants || [];
  // 1) 优先精确别名（保留原值与 NFKC/去空白/大小写归一化匹配）
  for (const v of variants) {
    if (
      Array.isArray(v.ledgerExactAliases) &&
      v.ledgerExactAliases.some((a) => a === s || normalizePlatformAlias(a) === norm)
    ) {
      return v.id;
    }
  }
  // 2) 接纳完整 ledgerAliases 与标准 variant id（归一化后精确匹配，不放宽到任意子串）
  for (const v of variants) {
    if (normalizePlatformAlias(v.id) === norm) return v.id;
    if (
      Array.isArray(v.ledgerAliases) &&
      v.ledgerAliases.some((a) => normalizePlatformAlias(a) === norm)
    ) {
      return v.id;
    }
  }
  // 3) 受控前缀别名：仅允许合法问答/序号后缀（如 (D12)/(第N题)/question/123），拒绝任意未知后缀
  for (const v of variants) {
    if (
      Array.isArray(v.ledgerPrefixAliases) &&
      v.ledgerPrefixAliases.some((p) => matchesPrefixAliasWithSuffix(s, p, v.ledgerPrefixSuffixPattern))
    ) {
      return v.id;
    }
  }
  return null;
}

export function mapLine(raw) {
  const s = raw.trim();
  if (s.startsWith('B端') || s.startsWith('B 端')) return 'B';
  if (s.startsWith('C端') || s.startsWith('C 端')) return 'C';
  if (s.includes('代理')) return 'agent';
  if (s.includes('共建')) return 'cobuild';
  if (s.includes('副业')) return 'side';
  return 'unknown';
}

export function mapStatus(raw, planDate) {
  const s = raw.trim();
  if (s.startsWith('已发布') || s.startsWith('已发表')) {
    return { status: 'published', scheduled_at: null };
  }
  if (s.startsWith('定时发表')) {
    const m = /明天\s*(\d{1,2}:\d{2})/.exec(s);
    if (m) {
      const nextDay = addDays(planDate, 1);
      const ts = nextDay ? parseShanghaiDateTime(nextDay, m[1]) : null;
      if (ts !== null) return { status: 'scheduled', scheduled_at: ts };
    }
    const m2 = /(\d{4}-\d{2}-\d{2})\s+(\d{1,2}:\d{2})/.exec(s);
    if (m2) {
      const ts = parseShanghaiDateTime(m2[1], m2[2]);
      if (ts !== null) return { status: 'scheduled', scheduled_at: ts };
    }
    return { status: 'awaiting_publish', scheduled_at: null, warn: '无法解析定时时刻，降级 awaiting_publish' };
  }
  if (s.startsWith('草稿就绪')) {
    return { status: 'awaiting_publish', scheduled_at: null };
  }
  return { status: 'drafting', scheduled_at: null };
}

export function extractPublishedAt(notesRaw, planDate, status) {
  if (status !== 'published' && status !== 'restricted') return { published_at: null, unknownTime: false };
  const m1 = /(\d{4}-\d{2}-\d{2})\s+`?(\d{1,2}:\d{2})`?\s*(?:按时上线|发布|已发表)/.exec(notesRaw);
  if (m1) return { published_at: parseShanghaiDateTime(m1[1], m1[2]), unknownTime: false };
  const m2 = /(?:今天)?\s*`?(\d{1,2}:\d{2})`?\s*(?:按时上线|发布|已发表)/.exec(notesRaw);
  if (m2) return { published_at: parseShanghaiDateTime(planDate, m2[1]), unknownTime: false };
  return { published_at: parseShanghaiDateTime(planDate, '00:00'), unknownTime: true };
}

export function extractLinksAndRefs(notesRaw, titleRaw, platform) {
  let url = null;
  let platformRef = null;
  let qaQuestionId = null;

  const skipHosts = loadPlatformsConfig().ledgerSkipUrlHosts || [];
  const urls = [...String(notesRaw || '').matchAll(/https:\/\/[^\s)`"，。；]+/g)].map((m) => m[0]);
  for (const u of urls) {
    if (skipHosts.some((h) => u.includes(h))) continue;
    url = u;
    break;
  }

  const vMeta = variantMetaOf(platform);
  if (vMeta?.ledgerQaPattern) {
    const qaRe = new RegExp(vMeta.ledgerQaPattern);
    const qm = qaRe.exec(String(notesRaw || '')) || qaRe.exec(String(titleRaw || ''));
    if (qm) qaQuestionId = qm[1];
  }
  if (vMeta?.ledgerRefPattern) {
    const refRe = new RegExp(vMeta.ledgerRefPattern);
    const rm = refRe.exec(String(notesRaw || ''));
    if (rm) platformRef = rm[1];
  }

  const qaCol = schemaMeta().qaWorkCol || 'question_id';
  return { url, platform_ref: platformRef, qa_question_id: qaQuestionId, [qaCol]: qaQuestionId };
}

export function resolveAssetsColumn(assetsCell, assetRoot, platform = null) {
  const parts = assetsCell
    .split(/\s+\+\s+/)
    .map((p) => p.replace(/^`|`$/g, '').trim())
    .filter(Boolean);

  let prevDir = '';
  const resolved = [];
  const unresolved = [];

  for (const rawPart of parts) {
    let dirRel = prevDir;
    let leaf = rawPart;
    if (rawPart.includes('/')) {
      const idx = rawPart.lastIndexOf('/');
      const maybeDir = rawPart.slice(0, idx);
      const maybeLeaf = rawPart.slice(idx + 1);
      // Handle shorthand like zhihu-b-fig1/2/3 where / is shorthand separator, not dir
      if (/^(.+fig)1\/2\/3$/i.test(rawPart)) {
        dirRel = prevDir;
        leaf = rawPart;
      } else {
        dirRel = maybeDir;
        leaf = maybeLeaf;
        prevDir = dirRel;
      }
    }

    // Expand shorthand patterns
    const prefixes = [];
    const figM = /^(.+fig)1\/2\/3$/i.exec(leaf);
    const cardM = /^P1-P6$/i.exec(leaf);
    if (figM) {
      prefixes.push(`${figM[1]}1`, `${figM[1]}2`, `${figM[1]}3`);
    } else if (cardM) {
      for (let i = 1; i <= 6; i += 1) prefixes.push(`P${i}`);
    } else {
      prefixes.push(leaf);
    }

    const dirAbs = path.join(assetRoot, dirRel);
    const entries = fs.existsSync(dirAbs) && fs.statSync(dirAbs).isDirectory()
      ? fs.readdirSync(dirAbs).sort()
      : [];

    for (const pref of prefixes) {
      const exact = dirRel ? `${dirRel}/${pref}` : pref;
      const exactAbs = path.join(assetRoot, exact);
      if (fs.existsSync(exactAbs) && fs.statSync(exactAbs).isFile()) {
        resolved.push(exact);
        continue;
      }
      // Prefix match in dirAbs
      const hit = entries.find((e) => e.startsWith(pref) && fs.statSync(path.join(dirAbs, e)).isFile());
      if (hit) {
        resolved.push(dirRel ? `${dirRel}/${hit}` : hit);
      } else {
        unresolved.push(rawPart);
      }
    }
  }

  let copyPath = null;
  let coverPath = null;
  // 双槽封面优先选择明示主比例的文件，避免横图列在前面时误判。
  const ratio = platform && loadPlatformSpecs().cover?.[platform]?.ratio;
  const primarySuffix = ratio ? '-cover-' + ratio.join('x') : null;
  let videoPath = null;
  let wechatHtmlPath = null;
  let nativeChaptersPath = null;
  let chapterInfo = null;
  const extraAssets = [];

  for (const rel of resolved) {
    const base = path.basename(rel);
    const ext = path.extname(rel).toLowerCase();
    const chapter = ext === '.json' ? chapterSource(base, platform) : null;
    if (ext === '.mp4' || ext === '.mov') {
      if (!videoPath) videoPath = rel;
      else extraAssets.push(rel);
    } else if (ext === '.html') {
      if (!wechatHtmlPath) wechatHtmlPath = rel;
      else extraAssets.push(rel);
    } else if (chapter && (!chapterInfo || (chapter.specific && !chapterInfo.specific))) {
      if (nativeChaptersPath) extraAssets.push(nativeChaptersPath);
      nativeChaptersPath = rel;
      chapterInfo = chapter;
    } else if (base.toLowerCase().includes('cover') && /\.(jpg|jpeg|png|webp)$/i.test(ext)) {
      const primary = primarySuffix && path.parse(base).name.toLowerCase().endsWith(primarySuffix);
      if (!coverPath || primary) {
        if (coverPath) extraAssets.push(coverPath);
        coverPath = rel;
      } else extraAssets.push(rel);
    } else if (ext === '.md') {
      if (!copyPath) copyPath = rel;
      else extraAssets.push(rel);
    } else {
      extraAssets.push(rel);
    }
  }

  // Fallback cover: multi-card notes (e.g. xhs-c-6cards/P1.jpg..P6.jpg) have no "cover" in filename;
  // promote P1 / fig1 / first image asset to cover_path while keeping full card set intact.
  if (!coverPath) {
    const imgCandidates = extraAssets.filter((rel) => /\.(jpg|jpeg|png|webp)$/i.test(path.extname(rel)));
    if (imgCandidates.length > 0) {
      const preferred =
        imgCandidates.find((rel) => /^p0?1(?:\.|[-_]|$)/i.test(path.basename(rel))) ||
        imgCandidates.find((rel) => /(?:fig|图)0?1(?:\.|[-_]|$)/i.test(path.basename(rel))) ||
        imgCandidates[0];
      coverPath = preferred;
    }
  }

  return {
    copy_path: copyPath,
    cover_path: coverPath,
    video_path: videoPath,
    wechat_html_path: wechatHtmlPath,
    native_chapters_path: nativeChaptersPath,
    chapters_key: chapterInfo?.key ?? null,
    assets: extraAssets,
    unresolved: [...new Set(unresolved)],
  };
}

export function extractMetricsFromNotes(notesRaw, planDate) {
  const s = String(notesRaw || '');
  const viewsM = /`?(\d+)`?\s*(?:阅读|观看|播放)/.exec(s);
  const likesM = /`?(\d+)`?\s*(?:赞同|点赞)/.exec(s);
  const zpM = /`?(\d+)`?\s*赞评/.exec(s);
  const commM = /`?(\d+)`?\s*(?:评论|评)(?!\S*赞)/.exec(s);
  const interM = /`?(\d+)`?\s*互动/.exec(s);
  const compM = /完播率\s*`?(\d+(?:\.\d+)?)%`?/.exec(s);
  const bounceM = /2秒跳出率\s*`?(\d+(?:\.\d+)?)%`?/.exec(s);

  const views = viewsM ? Number(viewsM[1]) : null;
  const likes = likesM ? Number(likesM[1]) : zpM ? Number(zpM[1]) : null;
  const comments = commM ? Number(commM[1]) : zpM ? Number(zpM[1]) : null;
  const interactions = interM ? Number(interM[1]) : null;
  const completion_rate = compM ? Number(compM[1]) / 100 : null;
  const bounce_2s_rate = bounceM ? Number(bounceM[1]) / 100 : null;

  if (
    views === null &&
    likes === null &&
    comments === null &&
    interactions === null &&
    completion_rate === null &&
    bounce_2s_rate === null
  ) {
    return null;
  }

  const timeM = /(\d{1,2}:\d{2})\s*实测/.exec(s);
  const sampledAt = timeM
    ? parseShanghaiDateTime(planDate, timeM[1])
    : parseShanghaiDateTime(planDate, '00:00');
  const extra = interactions !== null ? { interactions } : {};
  return {
    sampled_at: sampledAt,
    views,
    likes,
    comments,
    completion_rate,
    bounce_2s_rate,
    extra_json: JSON.stringify(extra),
  };
}

function splitRawTableRow(line) {
  // Preserve exact leading/trailing spaces inside every cell (P2-3!)
  const stripped = line.slice(1, line.endsWith('|') ? -1 : undefined);
  return stripped.split('|');
}

export function parseLedgerMarkdown(text) {
  const hasTrailingNewline = text.endsWith('\n');
  const lines = text.split('\n');
  if (hasTrailingNewline) lines.pop();

  const segments = [];
  const table1Rows = [];
  const table2Rows = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith('|') && i + 1 < lines.length && /^\|\s*[-:]+/.test(lines[i + 1])) {
      const headerCells = splitRawTableRow(line).map((c) => c.trim());
      const isTable1 =
        headerCells.includes('日期') &&
        headerCells.includes('类型（文章/视频）') ||
        (headerCells.includes('日期') && headerCells.some((c) => c.startsWith('类型')) && headerCells.some((c) => c.startsWith('知乎链接')));
      const isTable2 =
        headerCells.includes('日期') &&
        headerCells.includes('平台') &&
        headerCells.includes('变现线') &&
        headerCells.includes('标题');

      if (isTable1 || isTable2) {
        segments.push({ kind: 'raw', line: lines[i] });
        segments.push({ kind: 'raw', line: lines[i + 1] });
        const marker = isTable1 ? 'table1' : 'table2';
        segments.push({ kind: 'table', which: marker });
        i += 2;
        while (i < lines.length && lines[i].startsWith('|')) {
          const rawCells = splitRawTableRow(lines[i]);
          if (isTable1) table1Rows.push(rawCells);
          else table2Rows.push(rawCells);
          i += 1;
        }
        continue;
      }
    }
    segments.push({ kind: 'raw', line });
    i += 1;
  }

  return { segments, hasTrailingNewline, table1Rows, table2Rows };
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

/**
 * 判定一条历史台账导入作品是否属于「安全可重键/可归档的孤儿占位」：
 * - 基础安全护栏（始终生效）：严禁触碰已发布/受限、已派单、人工/Bot 修改过（version > 1 或存在 overridden）、
 *   已有线上链接/platform_ref、或已采集过指标样本的作品；
 * - 占位特征护栏（默认生效，archiveNonPlaceholder=false）：仅对尚处于 idea/drafting、未设定时发布（scheduled_at 为空）、
 *   且尚未绑定真实成稿素材（video_path / copy_path / wechat_html_path 均为空）的占位行自动软归档，
 *   避免误伤从台账中被误删行的真实待发/已成稿作品；显式传 { archiveNonPlaceholder: true } 可放宽用于原地重键或人工确认清理。
 */
export function isSafeLedgerOrphanCandidate(db, row, { archiveNonPlaceholder = false } = {}) {
  if (!row) return { eligible: false, reason: 'missing_row' };
  if (row.created_by !== 'import') return { eligible: false, reason: 'not_created_by_import' };
  if (!String(row.ext_key || '').startsWith('ledger:')) return { eligible: false, reason: 'non_ledger_ext_key' };
  if (Number(row.review_archived || 0) === 1) return { eligible: false, reason: 'already_archived' };
  if (row.status === 'published' || row.status === 'restricted') return { eligible: false, reason: 'already_live' };
  if (row.dispatched_at != null || String(row.dispatched_to || '').trim()) {
    return { eligible: false, reason: 'dispatched' };
  }
  if (Number(row.version || 1) > 1) return { eligible: false, reason: 'manually_modified' };
  if (String(row.url || '').trim() || String(row.platform_ref || '').trim()) {
    return { eligible: false, reason: 'has_platform_reference' };
  }
  const lc = parseLedgerCellsQuiet(row.ledger_cells_json);
  if (Array.isArray(lc.overridden) && lc.overridden.length > 0) {
    return { eligible: false, reason: 'has_manual_override' };
  }
  const hasMetric = db.prepare('SELECT 1 AS hit FROM metric_samples WHERE work_id = ? LIMIT 1').get(row.id);
  if (hasMetric) return { eligible: false, reason: 'has_metric_samples' };
  if (!archiveNonPlaceholder) {
    const isPlaceholderStatus = row.status === 'idea' || row.status === 'drafting';
    if (!isPlaceholderStatus || row.scheduled_at != null) {
      return { eligible: false, reason: 'active_ready_or_scheduled' };
    }
    const hasProducedAsset = Boolean(
      String(row.video_path || '').trim() ||
        String(row.copy_path || '').trim() ||
        String(row.wechat_html_path || '').trim()
    );
    if (hasProducedAsset) {
      return { eligible: false, reason: 'has_produced_assets' };
    }
  }
  return { eligible: true, reason: '' };
}

function pickStableRekeyCandidate(safeOrphanPool, claimedIds, { planDate, platform, rowIdx, assets, unmatchedCountForSlot }) {
  const slotCands = safeOrphanPool.filter(
    (c) => !claimedIds.has(String(c.id)) && c.plan_date === planDate && c.platform === platform
  );
  if (slotCands.length === 0) return null;

  // 1) 强资产指纹匹配：同日同平台下共享非空封面/视频/文案路径（仅唯一命中才认领，防止同日多条串台）
  const assetMatches = slotCands.filter((c) => {
    if (assets.cover_path && c.cover_path && c.cover_path === assets.cover_path) return true;
    if (assets.video_path && c.video_path && c.video_path === assets.video_path) return true;
    if (assets.copy_path && c.copy_path && c.copy_path === assets.copy_path) return true;
    return false;
  });
  if (assetMatches.length === 1) return assetMatches[0];

  // 2) 同行序一对一匹配：原台账行号相同，且同日同平台恰有 1 条未匹配新行与 1 条未认领安全孤儿
  if (unmatchedCountForSlot === 1 && slotCands.length === 1) {
    const lc = parseLedgerCellsQuiet(slotCands[0].ledger_cells_json);
    if (lc.order === rowIdx) return slotCands[0];
  }
  return null;
}

const STATUS_PROGRESSION_RANK = Object.freeze({
  idea: 0,
  drafting: 1,
  ready: 2,
  awaiting_publish: 3,
  scheduled: 4,
  published: 5,
  restricted: 5,
});

function seriesTokensConflict(aRaw, bRaw) {
  const ta = extractSeriesTokens(aRaw);
  const tb = extractSeriesTokens(bRaw);
  if (ta.size === 0 && tb.size === 0) return false;
  if (ta.size !== tb.size) return true;
  for (const t of ta) {
    if (!tb.has(t)) return true;
  }
  return false;
}

function titleBigramDice(a, b) {
  if (!a || !b || a.length < 2 || b.length < 2) return { dice: 0, overlap: 0 };
  const mapA = new Map();
  for (let i = 0; i < a.length - 1; i += 1) {
    const bg = a.slice(i, i + 2);
    mapA.set(bg, (mapA.get(bg) || 0) + 1);
  }
  const mapB = new Map();
  for (let i = 0; i < b.length - 1; i += 1) {
    const bg = b.slice(i, i + 2);
    mapB.set(bg, (mapB.get(bg) || 0) + 1);
  }
  let overlap = 0;
  for (const [k, cnt] of mapA.entries()) {
    const other = mapB.get(k) || 0;
    if (other > 0) overlap += Math.min(cnt, other);
  }
  const total = a.length - 1 + (b.length - 1);
  return { dice: total > 0 ? (2 * overlap) / total : 0, overlap };
}

function mergeNotesIdempotent(existingNotes, incomingNotes) {
  const cur = String(existingNotes || '').trim();
  const inc = String(incomingNotes || '').trim();
  if (!inc) return cur;
  if (!cur) return inc;
  if (cur.includes(inc)) return cur;
  return `${cur}\n${inc}`;
}

function parseJsonArrayQuiet(jsonStr) {
  if (Array.isArray(jsonStr)) return jsonStr.map((x) => String(x || '').trim()).filter(Boolean);
  if (!jsonStr) return [];
  try {
    const parsed = JSON.parse(String(jsonStr));
    return Array.isArray(parsed) ? parsed.map((x) => String(x || '').trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function longestCommonSubstrLen(a, b) {
  if (!a || !b) return 0;
  let best = 0;
  const prev = new Uint16Array(b.length + 1);
  const curr = new Uint16Array(b.length + 1);
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      if (a[i - 1] === b[j - 1]) {
        curr[j] = prev[j - 1] + 1;
        if (curr[j] > best) best = curr[j];
      } else {
        curr[j] = 0;
      }
    }
    prev.set(curr);
    curr.fill(0);
  }
  return best;
}

function hasMinimumTitleRelevance(wNorm, tNorm) {
  if (!wNorm || !tNorm) return false;
  if (wNorm === tNorm) return true;
  const minLen = Math.min(wNorm.length, tNorm.length);
  if (minLen < 4) return false;
  const { dice, overlap } = titleBigramDice(wNorm, tNorm);
  if (dice >= 0.45 && overlap >= 4) return true;
  const lcs = longestCommonSubstrLen(wNorm, tNorm);
  return lcs >= 6 && lcs / minLen >= 0.4;
}

function isControlledTitlePrefixTruncation(wNorm, tNorm) {
  if (!wNorm || !tNorm) return false;
  const shorter = wNorm.length <= tNorm.length ? wNorm : tNorm;
  const longer = wNorm.length <= tNorm.length ? tNorm : wNorm;
  // 仅放行 1–2 字尾部截断（如长标题缺末尾 1–2 字），拒绝「加长版」(3字) 或词尾替换（「实测」vs「实战」）
  return shorter.length >= 10 && longer.startsWith(shorter) && longer.length - shorter.length <= 2;
}

function sameNonEmptyPath(a, b) {
  const sa = String(a || '').trim();
  const sb = String(b || '').trim();
  return Boolean(sa && sb && sa === sb);
}

function tableExists(db, tableName) {
  const row = db
    .prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName);
  return Boolean(row);
}

function parseJsonObjectQuiet(jsonStr) {
  if (!jsonStr) return {};
  try {
    const parsed = JSON.parse(String(jsonStr));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function mergeMetricSamplesForWork(db, canonicalId, duplicateId) {
  if (!tableExists(db, 'metric_samples')) {
    return { moved: 0, merged: 0 };
  }
  const dupSamples = db
    .prepare('SELECT * FROM metric_samples WHERE work_id = ? ORDER BY sampled_at ASC, id ASC')
    .all(duplicateId);
  if (dupSamples.length === 0) return { moved: 0, merged: 0 };

  const colInfos = db.prepare('PRAGMA table_info(metric_samples)').all();
  const valueCols = colInfos
    .map((c) => String(c.name))
    .filter((name) => !['id', 'work_id', 'sampled_at', 'extra_json', 'source', 'created_by', 'created_at'].includes(name));

  let moved = 0;
  let merged = 0;

  for (const s of dupSamples) {
    const conflict = db
      .prepare('SELECT * FROM metric_samples WHERE work_id = ? AND sampled_at = ?')
      .get(canonicalId, s.sampled_at);
    if (!conflict) {
      db.prepare('UPDATE metric_samples SET work_id = ? WHERE id = ?').run(canonicalId, s.id);
      moved += 1;
      continue;
    }

    // 同 sampled_at 冲突确定性规则：空值优先由另一侧补齐；双侧均非空时取 created_at 较新者（相等保留主作品）
    const dupIsNewer = Number(s.created_at || 0) > Number(conflict.created_at || 0);
    const sets = [];
    const params = [];
    for (const col of valueCols) {
      const cVal = conflict[col];
      const dVal = s[col];
      let nextVal = cVal;
      if (cVal === null || cVal === undefined) {
        if (dVal !== null && dVal !== undefined) nextVal = dVal;
      } else if (dVal !== null && dVal !== undefined && dupIsNewer) {
        nextVal = dVal;
      }
      sets.push(`${col} = ?`);
      params.push(nextVal ?? null);
    }

    const cExtra = parseJsonObjectQuiet(conflict.extra_json);
    const dExtra = parseJsonObjectQuiet(s.extra_json);
    const mergedExtra = dupIsNewer ? { ...cExtra, ...dExtra } : { ...dExtra, ...cExtra };
    sets.push('extra_json = ?');
    params.push(JSON.stringify(mergedExtra));
    if (dupIsNewer) {
      sets.push('source = ?', 'created_by = ?', 'created_at = ?');
      params.push(s.source, s.created_by, s.created_at);
    }
    params.push(conflict.id);

    db.prepare(`UPDATE metric_samples SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    db.prepare('DELETE FROM metric_samples WHERE id = ?').run(s.id);
    merged += 1;
  }

  return { moved, merged };
}

function mergeAssetsPreservingCanonical(existing, incomingAssets = {}) {
  const copy_path = existing.copy_path || incomingAssets.copy_path || null;
  const cover_path = existing.cover_path || incomingAssets.cover_path || null;
  const video_path = existing.video_path || incomingAssets.video_path || null;
  const wechat_html_path = existing.wechat_html_path || incomingAssets.wechat_html_path || null;
  const native_chapters_path = existing.native_chapters_path || incomingAssets.native_chapters_path || null;

  const primarySet = new Set(
    [copy_path, cover_path, video_path, wechat_html_path, native_chapters_path].filter(Boolean)
  );
  const mergedAssets = [];
  const seenAsset = new Set();
  for (const p of [...parseJsonArrayQuiet(existing.assets_json), ...parseJsonArrayQuiet(incomingAssets.assets)]) {
    if (!p || primarySet.has(p) || seenAsset.has(p)) continue;
    seenAsset.add(p);
    mergedAssets.push(p);
  }

  const resolvedAll = new Set([...primarySet, ...seenAsset]);
  const existingUnresolved = parseJsonArrayQuiet(existing.assets_unresolved_json);
  const incomingUnresolved = parseJsonArrayQuiet(incomingAssets.unresolved);
  const mergedUnresolved = [
    ...new Set([
      ...existingUnresolved,
      ...incomingUnresolved.filter((p) => p && !resolvedAll.has(p)),
    ]),
  ];

  return {
    copy_path,
    cover_path,
    video_path,
    wechat_html_path,
    native_chapters_path,
    chapters_key: native_chapters_path ? existing.chapters_key || incomingAssets.chapters_key || chaptersKeyOf(existing.platform) : null,
    assets_json: JSON.stringify(mergedAssets),
    assets_unresolved_json: JSON.stringify(mergedUnresolved),
  };
}

/**
 * 为台账未发布行查找同平台 + 同 plan_date 的已有未发布主作品（如周排期 w3 / 手工稿）：
 * - 强证据自动合并（status='unique'）仅接受：
 *   1) 规范化精确标题相等（长度 ≥ 4，无连载/日期令牌冲突）；
 *   2) 共享成片/章节强素材（video_path 或 native_chapters_path，绝不采纳仅共享 cover_path / copy_path）
 *      且叠加「最低标题相关性」或「已派单且同业务线槽位」。
 * - 纯标题包含/高相似（如「实测」vs「实战」「加长版」）或无相关性的共享成片仅返回 status='suggest'（不自动合并）。
 * - 命中 ≥2 个强证据候选时返回 status='ambiguous'（拒绝合并并告警）。
 * - 已归档或已上线（published/restricted）历史作品一律不参与。
 */
export function findCanonicalWorkForLedgerRow(
  nonLedgerCandidates,
  claimedIds,
  { planDate, platform, title, line = '', assets = {} } = {}
) {
  if (!Array.isArray(nonLedgerCandidates) || !planDate || !platform) {
    return { status: 'none', match: null, candidates: [], suggestions: [] };
  }
  const tNorm = normalizeTitle(title);
  const strongMatches = [];
  const suggestions = [];

  for (const w of nonLedgerCandidates) {
    if (!w) continue;
    const wid = String(w.id);
    if (claimedIds && claimedIds.has(wid)) continue;
    if (w.platform !== platform || w.plan_date !== planDate) continue;
    if (Number(w.review_archived || 0) !== 0) continue;
    if (w.status === 'published' || w.status === 'restricted') continue;
    if (seriesTokensConflict(w.title, title)) continue;

    const wNorm = normalizeTitle(w.title);
    const sharedStrongMedia =
      sameNonEmptyPath(assets.video_path, w.video_path) ||
      sameNonEmptyPath(assets.native_chapters_path, w.native_chapters_path);
    const sameNonUnknownLine = Boolean(line && w.line && line !== 'unknown' && w.line !== 'unknown' && w.line === line);
    const dispatchedSameSlot = Boolean(sameNonUnknownLine && (w.dispatched_at || w.dispatched_to));
    const titleRelevant = hasMinimumTitleRelevance(wNorm, tNorm);

    // 强证据 1：规范化精确标题相等（长度 ≥ 4；2–3 字短标题需叠加共享成片/章节走强证据 2）
    if (wNorm && tNorm && wNorm === tNorm && tNorm.length >= 4) {
      strongMatches.push({ work: w, reason: sharedStrongMedia ? 'exact_title_and_media' : 'exact_title' });
      continue;
    }

    // 强证据 2：共享 video_path 或 native_chapters_path，叠加最低标题相关性或已派单同线槽位
    if (sharedStrongMedia) {
      if (titleRelevant || dispatchedSameSlot) {
        strongMatches.push({
          work: w,
          reason: titleRelevant ? 'shared_media_and_title' : 'shared_media_dispatched_slot',
        });
      } else {
        suggestions.push({ work: w, reason: 'shared_media_unrelated_title' });
      }
      continue;
    }

    // 弱证据（仅建议，绝不自动合并）：纯标题包含或高相似（含共享 cover_path / copy_path 场景）
    if (wNorm && tNorm) {
      const minLen = Math.min(wNorm.length, tNorm.length);
      const maxLen = Math.max(wNorm.length, tNorm.length);
      if (minLen >= 8 && minLen / maxLen >= 0.7 && (wNorm.includes(tNorm) || tNorm.includes(wNorm))) {
        suggestions.push({ work: w, reason: 'title_containment_suggest' });
        continue;
      }
      if (minLen >= 8) {
        const { dice, overlap } = titleBigramDice(wNorm, tNorm);
        if (dice >= 0.75 && overlap >= 6) {
          suggestions.push({ work: w, reason: 'title_high_similarity_suggest' });
        }
      }
    }
  }

  if (strongMatches.length === 1) {
    return { status: 'unique', match: strongMatches[0], candidates: strongMatches, suggestions };
  }
  if (strongMatches.length > 1) {
    return { status: 'ambiguous', match: null, candidates: strongMatches, suggestions };
  }
  if (suggestions.length > 0) {
    return { status: 'suggest', match: null, candidates: [], suggestions };
  }
  return { status: 'none', match: null, candidates: [], suggestions: [] };
}

function recordLedgerMergeAudit(db, audit, { now, traceId, actorRole, actorLabel, action, targetId, detail }) {
  if (audit && typeof audit.record === 'function') {
    audit.record({
      traceId: traceId || ulid(now),
      actorRole: actorRole || 'system',
      actorLabel: actorLabel || 'import-ledger',
      action,
      targetType: 'work',
      targetId,
      result: 'ok',
      detail,
    });
    return;
  }
  try {
    db.prepare(
      `INSERT INTO audit_logs(ts, trace_id, actor_role, actor_label, action, target_type, target_id, result, code, detail_json)
       VALUES (?, ?, ?, ?, ?, 'work', ?, 'ok', NULL, ?)`
    ).run(now, traceId || ulid(now), actorRole || 'system', actorLabel || 'import-ledger', action, targetId, JSON.stringify(detail));
  } catch {
    // 审计表不可写时不阻塞主流程
  }
}

/**
 * 一次性/运维审计合并：把重复待发记录（默认要求为 ledger:* 导入行且同题或共享强成片）合并进主作品
 * （保留主作品 id/ext_key/素材/派单/章节），全字段迁移 metric_samples 及 qa_questions/kb_outbox/leads 外键，
 * 重复记录软归档留痕并写入 merged_into_work_id，确保后续台账导入与导出严格幂等。
 */
export function mergeDuplicateWorkIntoCanonical(
  db,
  {
    canonicalId,
    duplicateId,
    reason = '同平台同日同题重复记录合并',
    actorRole = 'system',
    actorLabel = 'ledger-dedup-merge',
    now = nowMs(),
    todayStr = todayShanghai(now),
    audit = null,
    dryRun = false,
    force = false,
  } = {}
) {
  if (!canonicalId || !duplicateId || String(canonicalId) === String(duplicateId)) {
    throw new WbError('INVALID_REQUEST', 400, 'canonicalId 与 duplicateId 必须为不同的作品 ID');
  }
  const cleanReason = String(reason || '').trim();
  if (force && cleanReason.length < 4) {
    throw new WbError('INVALID_REQUEST', 400, '使用 force 强制合并时必须提供至少 4 字的明确 reason');
  }

  const runMerge = () => {
    const canonical = db.prepare('SELECT * FROM works WHERE id = ?').get(canonicalId);
    const duplicate = db.prepare('SELECT * FROM works WHERE id = ?').get(duplicateId);
    if (!canonical) throw new WbError('NOT_FOUND', 404, `主作品不存在：${canonicalId}`);
    if (!duplicate) throw new WbError('NOT_FOUND', 404, `重复作品不存在：${duplicateId}`);

    const dupCells = parseLedgerCellsQuiet(duplicate.ledger_cells_json);
    if (Number(duplicate.review_archived || 0) === 1) {
      if (dupCells.merged_into_work_id === String(canonical.id)) {
        return {
          merged: false,
          already_merged: true,
          canonical_id: String(canonical.id),
          duplicate_id: String(duplicate.id),
          status: canonical.status,
        };
      }
      if (dupCells.merged_into_work_id) {
        throw new WbError(
          'CONFLICT',
          409,
          `重复作品已合并到其他主作品（${dupCells.merged_into_work_id}），拒绝改指到 ${canonical.id}`
        );
      }
      throw new WbError('CONFLICT', 409, `重复作品已归档且非本主作品合并记录，拒绝合并：${duplicateId}`);
    }

    if (Number(canonical.review_archived || 0) === 1) {
      throw new WbError('CONFLICT', 409, `主作品已归档，拒绝合并：${canonicalId}`);
    }
    if (duplicate.status === 'published' || duplicate.status === 'restricted') {
      throw new WbError('CONFLICT', 409, `重复侧作品已上线，严禁归档合并：${duplicateId}`);
    }
    if (canonical.platform !== duplicate.platform || canonical.plan_date !== duplicate.plan_date) {
      throw new WbError('CONFLICT', 409, '两作品平台或计划日期不一致，拒绝合并');
    }

    if (!force) {
      if (!String(duplicate.ext_key || '').startsWith('ledger:')) {
        throw new WbError(
          'CONFLICT',
          409,
          `重复侧不是台账导入记录（ext_key=${duplicate.ext_key || ''}），拒绝自动合并；确需合并请传 force: true 并写明原因`
        );
      }
      if (seriesTokensConflict(canonical.title, duplicate.title)) {
        throw new WbError('CONFLICT', 409, '两作品含冲突的连载/期号/日期标记，拒绝合并');
      }
      const cNorm = normalizeTitle(canonical.title);
      const dNorm = normalizeTitle(duplicate.title);
      const exactTitle = Boolean(cNorm && dNorm && cNorm === dNorm);
      const prefixTruncated = isControlledTitlePrefixTruncation(cNorm, dNorm);
      const sharedStrongMedia =
        sameNonEmptyPath(canonical.video_path, duplicate.video_path) ||
        sameNonEmptyPath(canonical.native_chapters_path, duplicate.native_chapters_path);
      const sameLineDispatched = Boolean(
        canonical.line &&
          duplicate.line &&
          canonical.line !== 'unknown' &&
          duplicate.line !== 'unknown' &&
          canonical.line === duplicate.line &&
          (canonical.dispatched_at || canonical.dispatched_to)
      );
      const strongMediaSameTopic = sharedStrongMedia && (hasMinimumTitleRelevance(cNorm, dNorm) || sameLineDispatched);
      if (!exactTitle && !prefixTruncated && !strongMediaSameTopic) {
        throw new WbError(
          'CONFLICT',
          409,
          '两作品标题不同题且缺少强成片一致性证据，拒绝合并；如人工确认需强制合并请传 force: true 并写明原因'
        );
      }
    }

    const canonRank = STATUS_PROGRESSION_RANK[canonical.status] ?? 0;
    const dupRank = STATUS_PROGRESSION_RANK[duplicate.status] ?? 0;
    const canonPublished = canonical.status === 'published' || canonical.status === 'restricted';
    const nextStatus = !canonPublished && dupRank > canonRank ? duplicate.status : canonical.status;
    const nextStatusRaw =
      !canonPublished && dupRank >= canonRank && String(duplicate.status_raw || '').trim()
        ? duplicate.status_raw
        : canonical.status_raw || duplicate.status_raw || '';

    const mergedNotes = mergeNotesIdempotent(canonical.notes_raw, duplicate.notes_raw);
    const mergedAssets = mergeAssetsPreservingCanonical(canonical, {
      copy_path: duplicate.copy_path,
      cover_path: duplicate.cover_path,
      video_path: duplicate.video_path,
      wechat_html_path: duplicate.wechat_html_path,
      native_chapters_path: duplicate.native_chapters_path,
      assets: parseJsonArrayQuiet(duplicate.assets_json),
      unresolved: parseJsonArrayQuiet(duplicate.assets_unresolved_json),
    });

    const canonCells = parseLedgerCellsQuiet(canonical.ledger_cells_json);
    const prevMergedDups = Array.isArray(canonCells.merged_duplicate_ids) ? canonCells.merged_duplicate_ids : [];
    const nextMergedDups = [...new Set([...prevMergedDups, String(duplicate.id)])];
    const nextCanonCells = {
      ...canonCells,
      ...(typeof dupCells.order === 'number' ? { order: dupCells.order } : {}),
      ...(Array.isArray(dupCells.raw_cells) ? { raw_cells: dupCells.raw_cells } : {}),
      table1: dupCells.table1 || canonCells.table1 || null,
      overridden: [...new Set([...(Array.isArray(canonCells.overridden) ? canonCells.overridden : []), ...(Array.isArray(dupCells.overridden) ? dupCells.overridden : [])])],
      in_ledger: true,
      ledger_missing: false,
      ...(String(duplicate.ext_key || '').startsWith('ledger:') ? { linked_ledger_ext_key: String(duplicate.ext_key) } : {}),
      merged_from_ledger: true,
      merged_duplicate_ids: nextMergedDups,
      merged_at: now,
    };
    delete nextCanonCells.ledger_missing_since;
    delete nextCanonCells.reconcile_suggestion;

    const dupReviewNote = `重复台账记录已合并至主作品 ${canonical.id}（${canonical.ext_key || ''}），保留原排期素材与派单信息，${todayStr} 合并`;
    const nextDupCells = {
      ...dupCells,
      in_ledger: false,
      ledger_missing: false,
      reconciled_duplicate: true,
      merged_into_work_id: String(canonical.id),
      merged_at: now,
    };
    delete nextDupCells.ledger_missing_since;
    delete nextDupCells.reconcile_suggestion;

    const nextLine = canonical.line && canonical.line !== 'unknown' ? canonical.line : duplicate.line || 'unknown';
    const nextLineRaw = canonical.line_raw || duplicate.line_raw || '';
    const nextUrl = canonical.url || duplicate.url || null;
    const nextPlatformRef = canonical.platform_ref || duplicate.platform_ref || null;
    const nextScheduledAt = canonical.scheduled_at || duplicate.scheduled_at || null;
    const nextPublishedAt = canonical.published_at || duplicate.published_at || null;
    const qaCol = resolveQaWorkCol(db);
    const qaTable = resolveQaTableName(db);
    const nextQaId = canonical[qaCol] || duplicate[qaCol] || null;
    const traceId = ulid(now);
    const migration = {
      metric_samples_moved: 0,
      metric_samples_merged: 0,
      qa_questions_moved: 0,
      kb_outbox_moved: 0,
      leads_moved: 0,
    };

    if (!dryRun) {
      db.prepare(
        `UPDATE works
            SET line = ?,
                line_raw = ?,
                status = ?,
                status_raw = ?,
                scheduled_at = ?,
                published_at = ?,
                url = ?,
                platform_ref = ?,
                ${qaCol} = ?,
                copy_path = ?,
                cover_path = ?,
                video_path = ?,
                wechat_html_path = ?,
                native_chapters_path = ?, chapters_key = ?,
                assets_json = ?,
                assets_unresolved_json = ?,
                notes_raw = ?,
                ledger_cells_json = ?,
                imported_at = COALESCE(imported_at, ?),
                updated_at = ?
          WHERE id = ?`
      ).run(
        nextLine,
        nextLineRaw,
        nextStatus,
        nextStatusRaw,
        nextScheduledAt,
        nextPublishedAt,
        nextUrl,
        nextPlatformRef,
        nextQaId,
        mergedAssets.copy_path,
        mergedAssets.cover_path,
        mergedAssets.video_path,
        mergedAssets.wechat_html_path,
        mergedAssets.native_chapters_path,
        mergedAssets.chapters_key,
        mergedAssets.assets_json,
        mergedAssets.assets_unresolved_json,
        mergedNotes,
        JSON.stringify(nextCanonCells),
        duplicate.imported_at || now,
        now,
        canonical.id
      );

      db.prepare(
        `UPDATE works
            SET review_archived = 1,
                review_note = ?,
                review_archived_at = ?,
                ledger_cells_json = ?,
                updated_at = ?
          WHERE id = ?`
      ).run(dupReviewNote, now, JSON.stringify(nextDupCells), now, duplicate.id);

      // 显式全字段/全外键迁移（零空 catch：任一迁移失败直接回滚整笔事务并抛出异常）
      const metricRes = mergeMetricSamplesForWork(db, canonical.id, duplicate.id);
      migration.metric_samples_moved = metricRes.moved;
      migration.metric_samples_merged = metricRes.merged;

      if (tableExists(db, qaTable)) {
        const qaRes = db
          .prepare(`UPDATE ${qaTable} SET answer_work_id = ?, updated_at = ? WHERE answer_work_id = ?`)
          .run(canonical.id, now, duplicate.id);
        migration.qa_questions_moved = Number(qaRes.changes || 0);
      }

      if (tableExists(db, 'kb_outbox')) {
        const obRes = db
          .prepare('UPDATE kb_outbox SET work_id = ?, updated_at = ? WHERE work_id = ?')
          .run(canonical.id, now, duplicate.id);
        migration.kb_outbox_moved = Number(obRes.changes || 0);
      }

      if (tableExists(db, 'leads')) {
        const leadRes = db
          .prepare('UPDATE leads SET work_id = ?, updated_at = ? WHERE work_id = ?')
          .run(canonical.id, now, duplicate.id);
        migration.leads_moved = Number(leadRes.changes || 0);
      }

      const auditDetail = {
        canonical_id: String(canonical.id),
        canonical_ext_key: canonical.ext_key,
        duplicate_id: String(duplicate.id),
        duplicate_ext_key: duplicate.ext_key,
        prev_status: canonical.status,
        next_status: nextStatus,
        reason: cleanReason || reason,
        forced: Boolean(force),
        native_chapters_preserved: Boolean(mergedAssets.native_chapters_path),
        migration,
      };
      recordLedgerMergeAudit(db, audit, {
        now,
        traceId,
        actorRole,
        actorLabel,
        action: 'merge_duplicate_work',
        targetId: String(canonical.id),
        detail: { role: 'canonical', ...auditDetail },
      });
      recordLedgerMergeAudit(db, audit, {
        now,
        traceId,
        actorRole,
        actorLabel,
        action: 'merge_duplicate_work',
        targetId: String(duplicate.id),
        detail: { role: 'duplicate_archived', ...auditDetail },
      });
    }

    return {
      merged: true,
      already_merged: false,
      dry_run: Boolean(dryRun),
      forced: Boolean(force),
      canonical_id: String(canonical.id),
      canonical_ext_key: canonical.ext_key,
      duplicate_id: String(duplicate.id),
      duplicate_ext_key: duplicate.ext_key,
      prev_status: canonical.status,
      next_status: nextStatus,
      native_chapters_path: mergedAssets.native_chapters_path,
      notes_raw: mergedNotes,
      migration,
    };
  };

  return dryRun ? runMerge() : runInImmediateTx(db, runMerge);
}

export function importLedger(
  db,
  cfg,
  {
    sourcePath = cfg.sources.ledger,
    dryRun = false,
    archiveNonPlaceholder = false,
    todayStr = null,
    audit = null,
  } = {}
) {
  if (!fs.existsSync(sourcePath)) {
    throw new WbError('NOT_FOUND', 404, `Ledger file not found: ${sourcePath}`);
  }
  const now = nowMs();
  const effectiveToday = todayStr || todayShanghai(now);
  const rawBuf = fs.readFileSync(sourcePath);
  const fileSha = sha256Hex(rawBuf);

  let rawText = null;
  let encodingError = null;
  try {
    rawText = new TextDecoder('utf-8', { fatal: true }).decode(rawBuf);
    if (rawText.includes('\u0000') || rawText.includes('\uFFFD')) {
      encodingError = '台账文件包含非法控制字符或替换字符（疑似编码损坏）';
    }
  } catch {
    encodingError = '台账文件不是合法 UTF-8 编码（疑似 GBK 或字节损坏）';
  }

  const report = {
    created: 0,
    updated: 0,
    merged: 0,
    unchanged: 0,
    cleaned: 0,
    archived: 0,
    created_ids: [],
    updated_ids: [],
    merged_ids: [],
    merge_ambiguous: [],
    merge_suggestions: [],
    rekeyed_ids: [],
    archived_ids: [],
    orphan_skipped_ids: [],
    skipped: [],
    parse_failed: false,
    parse_errors: [],
    warnings: [],
    table1_merged: 0,
    table1_unmerged: 0,
    table2_rows: 0,
    metrics_inserted: 0,
    reconcile: {
      checked: 0,
      updated: 0,
      voided: 0,
      rescheduled: 0,
      matched_unpublished: 0,
      skipped_protected: 0,
      ledger_missing: 0,
      suggested: 0,
      void_blocked: false,
      void_blocked_reason: null,
      parse_error_count: 0,
      empty_ledger: false,
      reconcile_date: effectiveToday,
      updated_ids: [],
      voided_ids: [],
      rescheduled_ids: [],
      ledger_missing_ids: [],
      suggested_ids: [],
      suggestions: [],
    },
  };

  if (encodingError) {
    report.parse_failed = true;
    report.parse_errors.push({ row: 0, kind: 'encoding_error', reason: encodingError });
    report.warnings.push({
      row: 0,
      detail: `台账解析失败 1 行（${encodingError}），本次跳过导入与自动作废`,
    });
    report.reconcile.void_blocked = true;
    report.reconcile.void_blocked_reason = 'encoding_error';
    report.reconcile.parse_error_count = 1;
    if (!dryRun) {
      runInImmediateTx(db, () => {
        writeLedgerReconcileState(db, { ...report.reconcile, ran_at: now }, now);
      });
    }
    return report;
  }

  const parsed = parseLedgerMarkdown(rawText);
  report.table2_rows = parsed.table2Rows.length;

  // Index table1 rows by normalized title
  const table1ByTitle = new Map();
  parsed.table1Rows.forEach((rawCells, idx) => {
    const title = (rawCells[3] || '').trim();
    table1ByTitle.set(normalizeTitle(title), { order: idx, rawCells });
  });

  const seenTable1Keys = new Set();
  const preservedNotes = [];
  const noteRows = [];
  let workRowCount = 0;

  // 第一遍预解析台账行：区分「信息性说明行」与「解析失败坏行」；任一坏行都将失败关闭自动作废与孤儿归档
  const preparedRows = [];
  const incomingExactExtKeys = new Set();
  parsed.table2Rows.forEach((rawCells, rowIdx) => {
    const planDate = (rawCells[0] || '').trim();
    const platRaw = (rawCells[1] || '').trim();
    const lineRaw = (rawCells[2] || '').trim();
    const title = (rawCells[3] || '').trim();
    const assetsCol = (rawCells[4] || '').trim();
    const statusRaw = (rawCells[5] || '').trim();
    const notesRaw = (rawCells[6] || '').trim();

    if (isLedgerNoteRow({ planDate, platRaw, title, lineRaw, assetsCol, statusRaw })) {
      report.skipped.push({ row: rowIdx + 1, reason: `informational_note_row: ${title}` });
      preservedNotes.push({ order: rowIdx, line: '|' + rawCells.join('|') + '|' });
      const notePlat = mapPlatform(platRaw);
      if (notePlat && isValidIsoCalendarDate(planDate)) {
        noteRows.push({ planDate, platform: notePlat, title, statusRaw, notesRaw });
      }
      return;
    }

    const platform = mapPlatform(platRaw);
    const validDate = isValidIsoCalendarDate(planDate);
    if (rawCells.length < 4 || !platform || !validDate || !title) {
      const kind =
        rawCells.length < 4
          ? 'malformed_columns'
          : !validDate
            ? 'invalid_date'
            : !platform
              ? 'unmapped_platform'
              : 'empty_title';
      const reason = `${kind}: date=${planDate || '(空)'}, platform=${platRaw || '(空)'}, title=${title || '(空)'}`;
      report.parse_errors.push({
        row: rowIdx + 1,
        kind,
        plan_date: planDate,
        platform_raw: platRaw,
        title,
        reason,
      });
      report.skipped.push({ row: rowIdx + 1, reason });
      preservedNotes.push({ order: rowIdx, line: '|' + rawCells.join('|') + '|' });
      return;
    }

    const extKey = `ledger:${sha256Hex(`${planDate}|${platform}|${normalizeTitle(title)}`).slice(0, 24)}`;
    incomingExactExtKeys.add(extKey);
    preparedRows.push({
      rowIdx,
      rawCells,
      planDate,
      platRaw,
      platform,
      lineRaw,
      title,
      assetsCol,
      statusRaw,
      notesRaw,
      extKey,
      assets: resolveAssetsColumn(assetsCol, cfg.asset_root, platform),
    });
  });

  const hasParseErrors = report.parse_errors.length > 0;
  if (hasParseErrors) {
    report.parse_failed = true;
    report.warnings.push({
      row: 0,
      detail: `台账解析失败 ${report.parse_errors.length} 行，本次跳过自动作废`,
    });
  }

  const executeDbPhase = () => {
    // 统计每个 (planDate, platform) 中在库里尚未按 ext_key 命中的新增/改名行数
    const unmatchedIncomingBySlot = new Map();
    for (const row of preparedRows) {
      const hit = db.prepare('SELECT id FROM works WHERE ext_key = ?').get(row.extKey);
      if (!hit) {
        const slotKey = `${row.planDate}|${row.platform}`;
        unmatchedIncomingBySlot.set(slotKey, (unmatchedIncomingBySlot.get(slotKey) || 0) + 1);
      }
    }

    // 找出库里此前由台账导入但本次台账中 ext_key 已不存在的未归档候选行
    const existingImportRows = db
      .prepare(
        `SELECT * FROM works
          WHERE created_by = 'import'
            AND ext_key LIKE 'ledger:%'
            AND review_archived = 0`
      )
      .all();
    const orphanPool = existingImportRows.filter((row) => !incomingExactExtKeys.has(String(row.ext_key || '')));
    // 原地重键仅需满足基础安全护栏（允许同槽位已就绪/带素材作品改名后平滑重键，不制造重复记录）
    const safeOrphanPool = orphanPool.filter(
      (row) => isSafeLedgerOrphanCandidate(db, row, { archiveNonPlaceholder: true }).eligible
    );

    // 预加载当前未归档的非 ledger 主作品（用于台账补录合并关联，避免与 w3/手工稿形成重复待发）
    const activeNonLedgerRows = db
      .prepare(
        `SELECT * FROM works
          WHERE review_archived = 0
            AND (ext_key IS NULL OR ext_key NOT LIKE 'ledger:%')`
      )
      .all();
    const linkedByLedgerExtKey = new Map();
    const nonLedgerMergeCandidates = [];
    for (const row of activeNonLedgerRows) {
      const lc = parseLedgerCellsQuiet(row.ledger_cells_json);
      if (lc.linked_ledger_ext_key) {
        linkedByLedgerExtKey.set(String(lc.linked_ledger_ext_key), row);
      }
      if (row.status !== 'published' && row.status !== 'restricted') {
        nonLedgerMergeCandidates.push(row);
      }
    }

    const seenWorkIds = new Set();
    const claimedOrphanIds = new Set();
    const claimedCanonicalIds = new Set();
    const activeWorkBySlot = new Map();
    const reconcileLedgerItems = [];

    const qaCol = resolveQaWorkCol(db);
    const qaTable = resolveQaTableName(db);

    for (const item of preparedRows) {
      const { rowIdx, rawCells, planDate, platform, lineRaw, title, statusRaw, notesRaw, extKey, assets } = item;
      workRowCount += 1;

      const line = mapLine(lineRaw);
      const stInfo = mapStatus(statusRaw, planDate);
      if (stInfo.warn) report.warnings.push({ row: rowIdx + 1, detail: stInfo.warn });
      const pubInfo = extractPublishedAt(notesRaw, planDate, stInfo.status);
      if (pubInfo.unknownTime) report.warnings.push({ row: rowIdx + 1, detail: `${title}: 发布时刻未知` });

      const { url, platform_ref, qa_question_id: qaQuestionId } = extractLinksAndRefs(notesRaw, title, platform);

      const normT = normalizeTitle(title);
      let table1Meta = null;
      if (variantMetaOf(platform)?.ledgerMergeTable1 && table1ByTitle.has(normT)) {
        table1Meta = table1ByTitle.get(normT);
        seenTable1Keys.add(normT);
        report.table1_merged += 1;
      }

      const ledgerCells = {
        order: rowIdx,
        raw_cells: rawCells,
        table1: table1Meta ? { order: table1Meta.order, raw_cells: table1Meta.rawCells } : null,
        overridden: [],
        in_ledger: true,
      };

      reconcileLedgerItems.push({
        extKey,
        planDate,
        platform,
        title,
        status: stInfo.status,
        statusRaw,
        publishedAt: pubInfo.published_at,
        url,
        platformRef: platform_ref,
        notesRaw,
        assets,
      });

      let existing = null;
      let rekeyed = false;
      let isCanonicalMerge = false;
      let consolidatedFromExistingLedger = false;
      let canonicalMatchReason = null;
      let mergeAmbiguous = false;
      const isIncomingLiveRow = stInfo.status === 'published' || stInfo.status === 'restricted';

      // 0) 精确 ext_key 命中（若命中的是已合并归档的重复台账记录，则自动跳转到主作品，绝不复活重复行；
      //    若命中的是历史上已存在的未归档未发布 ledger:* 重复行且当前台账无解析失败，自动反查并归并入唯一非 ledger 主作品）
      const byExtKey = db.prepare('SELECT * FROM works WHERE ext_key = ?').get(extKey);
      if (byExtKey) {
        const byExtCells = parseLedgerCellsQuiet(byExtKey.ledger_cells_json);
        if (Number(byExtKey.review_archived || 0) === 1 && byExtCells.merged_into_work_id) {
          const redirected = db
            .prepare('SELECT * FROM works WHERE id = ? AND review_archived = 0')
            .get(String(byExtCells.merged_into_work_id));
          if (redirected && !claimedCanonicalIds.has(String(redirected.id))) {
            existing = redirected;
            isCanonicalMerge = true;
            canonicalMatchReason = 'merged_duplicate_redirect';
            claimedCanonicalIds.add(String(redirected.id));
          }
        } else if (
          !isIncomingLiveRow &&
          !hasParseErrors &&
          Number(byExtKey.review_archived || 0) === 0 &&
          String(byExtKey.ext_key || '').startsWith('ledger:') &&
          byExtKey.status !== 'published' &&
          byExtKey.status !== 'restricted'
        ) {
          const canonRes = findCanonicalWorkForLedgerRow(nonLedgerMergeCandidates, claimedCanonicalIds, {
            planDate,
            platform,
            title,
            line,
            assets,
          });
          if (canonRes.status === 'unique' && canonRes.match) {
            const targetCanonId = String(canonRes.match.work.id);
            if (!dryRun) {
              mergeDuplicateWorkIntoCanonical(db, {
                canonicalId: targetCanonId,
                duplicateId: String(byExtKey.id),
                reason: '台账正常导入自动归并历史未归档重复 ledger 记录',
                actorRole: 'system',
                actorLabel: 'import-ledger',
                now,
                todayStr: effectiveToday,
                audit,
                dryRun: false,
                force: false,
              });
              existing = db.prepare('SELECT * FROM works WHERE id = ?').get(targetCanonId);
            } else {
              existing = canonRes.match.work;
            }
            isCanonicalMerge = true;
            consolidatedFromExistingLedger = true;
            canonicalMatchReason = `existing_ledger_consolidated:${canonRes.match.reason}`;
            claimedCanonicalIds.add(targetCanonId);
          } else {
            if (canonRes.status === 'ambiguous') {
              const candIds = canonRes.candidates.map((c) => String(c.work.id));
              report.merge_ambiguous.push({
                row: rowIdx + 1,
                plan_date: planDate,
                platform,
                title,
                candidate_ids: candIds,
              });
            } else if (canonRes.status === 'suggest' && canonRes.suggestions.length > 0) {
              report.merge_suggestions.push({
                row: rowIdx + 1,
                plan_date: planDate,
                platform,
                title,
                candidates: canonRes.suggestions.map((c) => ({ id: String(c.work.id), reason: c.reason })),
              });
            }
            existing = byExtKey;
          }
        } else {
          existing = byExtKey;
        }
      }

      // 1) 已绑定 linked_ledger_ext_key 的主作品直接复用（确保重复导入严格幂等）
      if (!existing && linkedByLedgerExtKey.has(extKey)) {
        const linked = linkedByLedgerExtKey.get(extKey);
        if (!claimedCanonicalIds.has(String(linked.id))) {
          existing = linked;
          isCanonicalMerge = true;
          canonicalMatchReason = 'linked_ledger_ext_key';
          claimedCanonicalIds.add(String(linked.id));
        }
      }

      // 2) 台账补录（未发布行）匹配同平台 + 同 plan_date 的已有未发布主作品（w3/手工稿）：
      //    仅强证据唯一命中才自动合并；弱证据（纯相似/包含/仅共享封面文案）仅写建议不自动合并；歧义告警跳过；
      //    未关联的已发布台账行仍交由 reconcileWorksAgainstLedger 按 P0-3 强证据规则处理，严禁绕过 P0-3 模糊禁令。
      if (!existing && !isIncomingLiveRow && !hasParseErrors) {
        const canonRes = findCanonicalWorkForLedgerRow(nonLedgerMergeCandidates, claimedCanonicalIds, {
          planDate,
          platform,
          title,
          line,
          assets,
        });
        if (canonRes.status === 'unique' && canonRes.match) {
          existing = canonRes.match.work;
          isCanonicalMerge = true;
          canonicalMatchReason = canonRes.match.reason;
          claimedCanonicalIds.add(String(existing.id));
        } else if (canonRes.status === 'ambiguous') {
          mergeAmbiguous = true;
          const candIds = canonRes.candidates.map((c) => String(c.work.id));
          report.merge_ambiguous.push({
            row: rowIdx + 1,
            plan_date: planDate,
            platform,
            title,
            candidate_ids: candIds,
          });
          report.warnings.push({
            row: rowIdx + 1,
            detail: `台账第 ${rowIdx + 1} 行（${title}）与同日同平台多个未发布作品高度相近（${candIds.join(', ')}），存在歧义，已跳过自动合并`,
          });
        } else if (canonRes.status === 'suggest' && canonRes.suggestions.length > 0) {
          const candSummary = canonRes.suggestions.map((c) => ({ id: String(c.work.id), reason: c.reason }));
          report.merge_suggestions.push({
            row: rowIdx + 1,
            plan_date: planDate,
            platform,
            title,
            candidates: candSummary,
          });
          report.warnings.push({
            row: rowIdx + 1,
            detail: `台账第 ${rowIdx + 1} 行（${title}）与同日同平台已有未发布作品疑似相近（${candSummary.map((c) => c.id).join(', ')}），证据不足已保留独立记录并记录待确认建议`,
          });
        }
      }

      // 3) 历史 ledger:* 孤儿原地重键（W328）
      if (!existing && !mergeAmbiguous && !hasParseErrors) {
        const slotKey = `${planDate}|${platform}`;
        const candidate = pickStableRekeyCandidate(safeOrphanPool, claimedOrphanIds, {
          planDate,
          platform,
          rowIdx,
          assets,
          unmatchedCountForSlot: unmatchedIncomingBySlot.get(slotKey) || 0,
        });
        if (candidate) {
          existing = candidate;
          rekeyed = true;
          claimedOrphanIds.add(String(candidate.id));
        }
      }

      let workId;

      if (!existing) {
        workId = `wk_${ulid()}`;
        report.created += 1;
        report.created_ids.push(workId);
        if (!dryRun) {
          db.prepare(
            `INSERT INTO works(
              id, ext_key, platform, line, line_raw, title, status, status_raw,
              plan_date, scheduled_at, published_at, url, platform_ref, ${qaCol},
              copy_path, cover_path, video_path, wechat_html_path, native_chapters_path,
              chapters_key, assets_json, assets_unresolved_json, notes_raw, ledger_cells_json,
              imported_at, version, created_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'import', ?, ?)`
          ).run(
            workId,
            extKey,
            platform,
            line,
            lineRaw,
            title,
            stInfo.status,
            statusRaw,
            planDate,
            stInfo.scheduled_at,
            pubInfo.published_at,
            url,
            platform_ref,
            qaQuestionId,
            assets.copy_path,
            assets.cover_path,
            assets.video_path,
            assets.wechat_html_path,
            assets.native_chapters_path,
            assets.chapters_key,
            JSON.stringify(assets.assets),
            JSON.stringify(assets.unresolved),
            notesRaw,
            JSON.stringify(ledgerCells),
            now,
            now,
            now
          );
        }
      } else if (isCanonicalMerge) {
        // 合并关联到已有非 ledger 主作品（保留原 id / ext_key / desc_text / 派单 / native_chapters / 已有素材）
        workId = String(existing.id);
        const oldCells = parseLedgerCellsQuiet(existing.ledger_cells_json);
        const overridden = new Set(oldCells.overridden || []);

        const isExistingPublished = existing.status === 'published' || existing.status === 'restricted';
        const isIncomingPublished = stInfo.status === 'published' || stInfo.status === 'restricted';
        const protectDowngrade = isExistingPublished && !isIncomingPublished;
        if (protectDowngrade) {
          overridden.add('status');
        }

        const existingRank = STATUS_PROGRESSION_RANK[existing.status] ?? 0;
        const incomingRank = STATUS_PROGRESSION_RANK[stInfo.status] ?? 0;
        const keepStatus = overridden.has('status') || protectDowngrade || incomingRank < existingRank;
        const effectiveStatus = keepStatus ? existing.status : stInfo.status;
        const effectiveStatusRaw =
          !protectDowngrade && incomingRank >= existingRank && String(statusRaw || '').trim()
            ? statusRaw
            : existing.status_raw || statusRaw || '';

        const mergedNotes = mergeNotesIdempotent(existing.notes_raw, notesRaw);
        const mergedAssets = mergeAssetsPreservingCanonical(existing, assets);
        const mergedLineRaw = existing.line_raw || lineRaw || '';
        const nextUrl = url !== null ? url : existing.url;
        const nextPlatformRef = platform_ref || existing.platform_ref || null;
        const nextScheduledAt = stInfo.scheduled_at || existing.scheduled_at || null;
        const nextPublishedAt =
          pubInfo.unknownTime && existing.published_at
            ? existing.published_at
            : pubInfo.published_at || existing.published_at || null;
        const nextQaId = qaQuestionId || existing[qaCol] || null;

        const mergedCells = {
          ...oldCells,
          order: rowIdx,
          raw_cells: rawCells,
          table1: table1Meta ? { order: table1Meta.order, raw_cells: table1Meta.rawCells } : oldCells.table1 || null,
          overridden: [...overridden],
          in_ledger: true,
          ledger_missing: false,
          linked_ledger_ext_key: extKey,
          merged_from_ledger: true,
        };
        delete mergedCells.ledger_missing_since;
        delete mergedCells.reconcile_suggestion;

        const isNewlyLinked = oldCells.linked_ledger_ext_key !== extKey || consolidatedFromExistingLedger;
        const mergedCellsJson = JSON.stringify(mergedCells);
        const changed =
          isNewlyLinked ||
          existing.status !== effectiveStatus ||
          String(existing.status_raw || '') !== String(effectiveStatusRaw || '') ||
          String(existing.notes_raw || '') !== String(mergedNotes || '') ||
          String(existing.line_raw || '') !== String(mergedLineRaw || '') ||
          (nextUrl || null) !== (existing.url || null) ||
          (nextPlatformRef || null) !== (existing.platform_ref || null) ||
          (nextScheduledAt || null) !== (existing.scheduled_at || null) ||
          (nextPublishedAt || null) !== (existing.published_at || null) ||
          (nextQaId || null) !== (existing[qaCol] || null) ||
          (mergedAssets.copy_path || null) !== (existing.copy_path || null) ||
          (mergedAssets.cover_path || null) !== (existing.cover_path || null) ||
          (mergedAssets.video_path || null) !== (existing.video_path || null) ||
          (mergedAssets.wechat_html_path || null) !== (existing.wechat_html_path || null) ||
          (mergedAssets.native_chapters_path || null) !== (existing.native_chapters_path || null) ||
          (!isExistingPublished && mergedAssets.chapters_key !== existing.chapters_key) ||
          mergedAssets.assets_json !== String(existing.assets_json || '[]') ||
          mergedAssets.assets_unresolved_json !== String(existing.assets_unresolved_json || '[]') ||
          String(existing.ledger_cells_json || '') !== mergedCellsJson;

        if (isNewlyLinked) {
          report.merged += 1;
          report.merged_ids.push(workId);
        }

        if (changed) {
          report.updated += 1;
          report.updated_ids.push(workId);
          if (!dryRun) {
            db.prepare(
              `UPDATE works
                  SET line_raw = ?,
                      status = ?,
                      status_raw = ?,
                      scheduled_at = ?,
                      published_at = ?,
                      url = ?,
                      platform_ref = ?,
                      ${qaCol} = ?,
                      copy_path = ?,
                      cover_path = ?,
                      video_path = ?,
                      wechat_html_path = ?,
                      native_chapters_path = ?, chapters_key = ?,
                      assets_json = ?,
                      assets_unresolved_json = ?,
                      notes_raw = ?,
                      ledger_cells_json = ?,
                      imported_at = COALESCE(imported_at, ?),
                      updated_at = ?
                WHERE id = ?`
            ).run(
              mergedLineRaw,
              effectiveStatus,
              effectiveStatusRaw,
              nextScheduledAt,
              nextPublishedAt,
              nextUrl,
              nextPlatformRef,
              nextQaId,
              mergedAssets.copy_path,
              mergedAssets.cover_path,
              mergedAssets.video_path,
              mergedAssets.wechat_html_path,
              mergedAssets.native_chapters_path,
              mergedAssets.chapters_key,
              mergedAssets.assets_json,
              mergedAssets.assets_unresolved_json,
              mergedNotes,
              mergedCellsJson,
              now,
              now,
              workId
            );
            if (isNewlyLinked) {
              recordLedgerMergeAudit(db, audit, {
                now,
                actorRole: 'system',
                actorLabel: 'import-ledger',
                action: 'ledger_merge_canonical_work',
                targetId: workId,
                detail: {
                  canonical_id: workId,
                  canonical_ext_key: existing.ext_key,
                  ledger_ext_key: extKey,
                  match_reason: canonicalMatchReason,
                  prev_status: existing.status,
                  next_status: effectiveStatus,
                  plan_date: planDate,
                  platform,
                  title,
                },
              });
            }
            if (effectiveStatus === 'published' && existing.compliance_level === 'red') {
              autoArchivePublishedRedWork(db, workId, { actorRole: 'system', actorLabel: 'import-ledger', cfg });
            }
          }
        } else {
          report.unchanged += 1;
        }
      } else {
        workId = String(existing.id);
        const oldCells = parseLedgerCellsQuiet(existing.ledger_cells_json);
        const overridden = new Set(oldCells.overridden || []);

        // 单向保护：已发布（published / restricted）的作品绝不允许被旧台账降级回未发布状态，
        // 且其已确认的 status_raw 亦不允许被台账旧值覆盖。
        const isExistingPublished = existing.status === 'published' || existing.status === 'restricted';
        const isIncomingPublished = stInfo.status === 'published' || stInfo.status === 'restricted';
        const protectDowngrade = isExistingPublished && !isIncomingPublished;
        if (protectDowngrade) {
          overridden.add('status');
        }
        ledgerCells.overridden = [...overridden];

        const keepStatus = overridden.has('status') || protectDowngrade;
        const keepStatusRaw = keepStatus && Boolean(String(existing.status_raw || '').trim());
        const effectiveStatus = keepStatus ? existing.status : stInfo.status;
        const effectiveStatusRaw = keepStatusRaw ? existing.status_raw : statusRaw;

        const changed =
          rekeyed ||
          (!keepStatus && existing.status !== stInfo.status) ||
          (!keepStatusRaw && existing.status_raw !== statusRaw) ||
          existing.notes_raw !== notesRaw ||
          (url !== null && existing.url !== url) ||
          (!existing.cover_path && Boolean(assets.cover_path)) ||
          (!isExistingPublished && assets.native_chapters_path != null &&
            (existing.native_chapters_path !== assets.native_chapters_path || existing.chapters_key !== assets.chapters_key)) ||
          existing.ledger_cells_json !== JSON.stringify(ledgerCells);

        if (changed) {
          report.updated += 1;
          report.updated_ids.push(workId);
          if (rekeyed) report.rekeyed_ids.push(workId);
          if (!dryRun) {
            if (rekeyed) {
              // 标题/素材原地升级：刷新 ext_key、标题、素材并清空过时合规结果，触发后续自动重检
              db.prepare(
                `UPDATE works
                    SET ext_key = ?,
                        line = ?,
                        line_raw = ?,
                        title = ?,
                        status = ?,
                        status_raw = ?,
                        scheduled_at = COALESCE(?, scheduled_at),
                        published_at = COALESCE(?, published_at),
                        url = COALESCE(?, url),
                        platform_ref = COALESCE(?, platform_ref),
                        ${qaCol} = COALESCE(?, ${qaCol}),
                        copy_path = ?,
                        cover_path = ?,
                        video_path = ?,
                        wechat_html_path = ?,
                        native_chapters_path = ?, chapters_key = ?,
                        assets_json = ?,
                        assets_unresolved_json = ?,
                        compliance_level = 'unchecked',
                        compliance_json = '{}',
                        compliance_checked_at = NULL,
                        notes_raw = ?,
                        ledger_cells_json = ?,
                        imported_at = ?,
                        updated_at = ?
                  WHERE id = ?`
              ).run(
                extKey,
                line,
                lineRaw,
                title,
                effectiveStatus,
                effectiveStatusRaw,
                stInfo.scheduled_at,
                pubInfo.unknownTime && existing.published_at ? null : pubInfo.published_at,
                url,
                platform_ref,
                qaQuestionId,
                assets.copy_path,
                assets.cover_path,
                assets.video_path,
                assets.wechat_html_path,
                assets.native_chapters_path,
                assets.chapters_key,
                JSON.stringify(assets.assets),
                JSON.stringify(assets.unresolved),
                notesRaw,
                JSON.stringify(ledgerCells),
                now,
                now,
                workId
              );
            } else {
              db.prepare(
                `UPDATE works
                    SET status = ?,
                        status_raw = ?,
                        scheduled_at = COALESCE(?, scheduled_at),
                        published_at = COALESCE(?, published_at),
                        url = COALESCE(?, url),
                        platform_ref = COALESCE(?, platform_ref),
                        ${qaCol} = COALESCE(?, ${qaCol}),
                        copy_path = COALESCE(?, copy_path),
                        cover_path = COALESCE(?, cover_path),
                        video_path = COALESCE(?, video_path),
                        wechat_html_path = COALESCE(?, wechat_html_path),
                        native_chapters_path = COALESCE(?, native_chapters_path),
                        chapters_key = COALESCE(?, chapters_key),
                        assets_json = ?,
                        assets_unresolved_json = ?,
                        notes_raw = ?,
                        ledger_cells_json = ?,
                        imported_at = ?,
                        updated_at = ?
                  WHERE id = ?`
              ).run(
                effectiveStatus,
                effectiveStatusRaw,
                stInfo.scheduled_at,
                pubInfo.unknownTime && existing.published_at ? null : pubInfo.published_at,
                url,
                platform_ref,
                qaQuestionId,
                assets.copy_path,
                assets.cover_path,
                assets.video_path,
                assets.wechat_html_path,
                assets.native_chapters_path,
                assets.chapters_key,
                JSON.stringify(assets.assets),
                JSON.stringify(assets.unresolved),
                notesRaw,
                JSON.stringify(ledgerCells),
                now,
                now,
                workId
              );
            }
            if (!rekeyed && effectiveStatus === 'published' && existing.compliance_level === 'red') {
              autoArchivePublishedRedWork(db, workId, { actorRole: 'system', actorLabel: 'import-ledger', cfg });
            }
          }
        } else {
          report.unchanged += 1;
          if (!dryRun && existing.status === 'published' && existing.compliance_level === 'red' && Number(existing.review_archived || 0) === 0) {
            autoArchivePublishedRedWork(db, workId, { actorRole: 'system', actorLabel: 'import-ledger', cfg });
          }
        }
      }

      seenWorkIds.add(workId);
      const slotKey = `${planDate}|${platform}`;
      if (!activeWorkBySlot.has(slotKey)) activeWorkBySlot.set(slotKey, workId);

      const metric = extractMetricsFromNotes(notesRaw, planDate);
      if (metric && !dryRun) {
        const res = db
          .prepare(
            `INSERT OR IGNORE INTO metric_samples(
              work_id, sampled_at, views, likes, comments, completion_rate, bounce_2s_rate,
              extra_json, source, created_by, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'import', 'import', ?)`
          )
          .run(
            workId,
            metric.sampled_at,
            metric.views,
            metric.likes,
            metric.comments,
            metric.completion_rate,
            metric.bounce_2s_rate,
            metric.extra_json,
            now
          );
        if (res.changes > 0) report.metrics_inserted += 1;
      }

      // Link qa table if already imported
      if (!dryRun && qaQuestionId) {
        db.prepare(
          `UPDATE ${qaTable}
              SET answer_work_id = ?,
                  status = CASE WHEN ? = 'published' THEN 'answered' ELSE status END,
                  updated_at = ?
            WHERE question_id = ?`
        ).run(workId, stInfo.status, now, qaQuestionId);
      }
    }

    // 台账对账：即使无有效行（empty_ledger）也会落一次状态，避免 auto-sync 跨日空转；
    // 存在解析失败行时自动阻断自动作废与旧占位归档。
    const reconcileHandledIds = new Set();
    const rec = reconcileWorksAgainstLedger(db, cfg, reconcileLedgerItems, {
      seenWorkIds,
      dryRun,
      now,
      todayStr: effectiveToday,
      audit,
      allowAutoVoid: !hasParseErrors,
      parseErrorCount: report.parse_errors.length,
      voidBlockedReason: hasParseErrors ? 'parse_errors' : null,
      noteRows,
    });
    report.reconcile = {
      checked: rec.checked,
      updated: rec.updated,
      voided: rec.voided,
      rescheduled: rec.rescheduled,
      matched_unpublished: rec.matched_unpublished,
      skipped_protected: rec.skipped_protected,
      ledger_missing: rec.ledger_missing,
      suggested: rec.suggested,
      void_blocked: rec.void_blocked,
      void_blocked_reason: rec.void_blocked_reason,
      parse_error_count: rec.parse_error_count,
      empty_ledger: rec.empty_ledger,
      reconcile_date: rec.reconcile_date,
      updated_ids: rec.updated_ids,
      voided_ids: rec.voided_ids,
      rescheduled_ids: rec.rescheduled_ids,
      ledger_missing_ids: rec.ledger_missing_ids,
      suggested_ids: rec.suggested_ids,
      suggestions: rec.suggestions,
    };
    for (const wItem of rec.warnings || []) {
      report.warnings.push({ row: 0, detail: wItem.detail });
    }
    for (const id of rec.updated_ids) reconcileHandledIds.add(String(id));
    for (const id of rec.voided_ids) reconcileHandledIds.add(String(id));
    for (const id of rec.rescheduled_ids) reconcileHandledIds.add(String(id));

    // 安全清理本次台账中已消失的旧导入孤儿占位（仅当无解析错误且本次台账非空时执行；默认软归档、绝不误删真实数据）
    if (!hasParseErrors && workRowCount > 0 && orphanPool.length > 0) {
      for (const orphan of orphanPool) {
        const oid = String(orphan.id);
        if (seenWorkIds.has(oid) || reconcileHandledIds.has(oid)) continue;
        const guard = isSafeLedgerOrphanCandidate(db, orphan, { archiveNonPlaceholder });
        if (!guard.eligible) {
          report.orphan_skipped_ids.push(oid);
          report.warnings.push({
            row: 0,
            detail: `跳过旧台账记录 ${oid}（${orphan.title}）：保留未归档（原因：${guard.reason}）`,
          });
          continue;
        }
        const replacementId = activeWorkBySlot.get(`${orphan.plan_date}|${orphan.platform}`) || null;
        const reviewNote = replacementId
          ? `台账同步自动归档：原台账占位记录在本次导入中已不存在（同日同平台已有更新记录 ${replacementId}），自动归入复盘留档，不计入待修红灯与逾期。`
          : '台账同步自动归档：原台账占位记录已从发布台账移除，自动归入复盘留档，不计入待修红灯与逾期。';
        report.archived += 1;
        report.cleaned += 1;
        report.archived_ids.push(oid);
        if (!dryRun) {
          const orphanCells = parseLedgerCellsQuiet(orphan.ledger_cells_json);
          orphanCells.in_ledger = false;
          orphanCells.ledger_missing = false;
          delete orphanCells.ledger_missing_since;
          db.prepare(
            `UPDATE works
                SET review_archived = 1,
                    review_note = ?,
                    review_archived_at = ?,
                    ledger_cells_json = ?,
                    updated_at = ?
              WHERE id = ? AND review_archived = 0`
          ).run(reviewNote, now, JSON.stringify(orphanCells), now, oid);
          try {
            db.prepare(
              `INSERT INTO audit_logs(ts, trace_id, actor_role, actor_label, action, target_type, target_id, result, code, detail_json)
               VALUES (?, ?, 'system', 'import-ledger', 'work_orphan_auto_archive', 'work', ?, 'ok', NULL, ?)`
            ).run(
              now,
              ulid(),
              oid,
              JSON.stringify({
                ext_key: orphan.ext_key,
                plan_date: orphan.plan_date,
                platform: orphan.platform,
                title: orphan.title,
                replacement_id: replacementId,
              })
            );
          } catch {
            // 审计表不可写时不阻塞导入主流程
          }
        }
      }
    }

    report.table2_rows = workRowCount;
    report.table1_unmerged = parsed.table1Rows.length - seenTable1Keys.size;

    if (!dryRun) {
      const preamble = {
        source_sha256: fileSha,
        has_trailing_newline: parsed.hasTrailingNewline,
        segments: parsed.segments,
        table2_preserved_notes: preservedNotes,
      };
      db.prepare(
        `INSERT INTO snapshots(kind, json, updated_by, updated_at)
         VALUES ('ledger_preamble', ?, 'import', ?)
         ON CONFLICT(kind) DO UPDATE SET json=excluded.json, updated_by=excluded.updated_by, updated_at=excluded.updated_at`
      ).run(JSON.stringify(preamble), now);
    }
  };

  if (dryRun) {
    executeDbPhase();
  } else {
    runInImmediateTx(db, executeDbPhase);
  }

  return report;
}

function platCnLabel(platform) {
  return variantMetaOf(platform)?.ledgerExportName || platform;
}

export function renderLedgerMarkdown(db) {
  const snap = db.prepare("SELECT json FROM snapshots WHERE kind = 'ledger_preamble'").get();
  if (!snap) {
    throw new WbError('PRECONDITION_FAILED', 400, 'No ledger_preamble snapshot; run wb import ledger first');
  }
  const preamble = JSON.parse(snap.json);
  const works = db.prepare('SELECT * FROM works ORDER BY plan_date ASC, created_at ASC').all();

  const t1Rows = [];
  const t2Imported = [];
  const t2New = [];
  const activeT2Orders = new Set();
  const seenT2Lines = new Set();

  for (const w of works) {
    // 未上线但已归档的旧占位/取消选题不再反写回台账，避免孤儿记录借导出死灰复燃
    if (Number(w.review_archived || 0) === 1 && w.status !== 'published' && w.status !== 'restricted') {
      continue;
    }
    const lc = w.ledger_cells_json ? JSON.parse(w.ledger_cells_json) : null;
    // 凡已并入次条/合并行的旧作品（无论原本是否由台账导入带 raw_cells），均不再重复导出旧行
    if (lc && lc.reconciled_merged === true) {
      continue;
    }
    if (lc && lc.table1 && Array.isArray(lc.table1.raw_cells)) {
      t1Rows.push({ order: lc.table1.order, line: '|' + lc.table1.raw_cells.join('|') + '|' });
    }
    if (lc && Array.isArray(lc.raw_cells)) {
      const overridden = new Set(lc.overridden || []);
      let line;
      if (overridden.size === 0) {
        line = '|' + lc.raw_cells.join('|') + '|';
      } else {
        const cells = [...lc.raw_cells];
        if (overridden.has('plan_date')) cells[0] = ` ${w.plan_date} `;
        if (overridden.has('title')) cells[3] = ` ${w.title} `;
        if (overridden.has('status')) cells[5] = ` ${w.status_raw || w.status} `;
        line = '|' + cells.join('|') + '|';
      }
      if (seenT2Lines.has(line)) continue;
      seenT2Lines.add(line);
      if (typeof lc.order === 'number' && lc.in_ledger !== false) {
        activeT2Orders.add(lc.order);
      }
      t2Imported.push({ order: typeof lc.order === 'number' ? lc.order : Number.MAX_SAFE_INTEGER, line });
    } else {
      const line = `| ${w.plan_date} | ${platCnLabel(w.platform)} | ${w.line_raw || w.line} | ${w.title} | ${w.copy_path || w.cover_path || ''} | ${w.status_raw || w.status} | ${w.notes_raw || (w.url ? `正式链接：\`${w.url}\`` : '')} |`;
      if (!seenT2Lines.has(line)) {
        seenT2Lines.add(line);
        t2New.push(line);
      }
    }
  }

  const preservedNotes = Array.isArray(preamble.table2_preserved_notes) ? preamble.table2_preserved_notes : [];
  for (const pn of preservedNotes) {
    if (
      pn &&
      typeof pn.line === 'string' &&
      typeof pn.order === 'number' &&
      !activeT2Orders.has(pn.order) &&
      !seenT2Lines.has(pn.line)
    ) {
      seenT2Lines.add(pn.line);
      t2Imported.push({ order: pn.order, line: pn.line });
    }
  }

  t1Rows.sort((a, b) => a.order - b.order);
  t2Imported.sort((a, b) => a.order - b.order);

  const outLines = [];
  for (const seg of preamble.segments) {
    if (seg.kind === 'raw') {
      outLines.push(seg.line);
    } else if (seg.kind === 'table' && seg.which === 'table1') {
      for (const r of t1Rows) outLines.push(r.line);
    } else if (seg.kind === 'table' && seg.which === 'table2') {
      for (const r of t2Imported) outLines.push(r.line);
      for (const line of t2New) outLines.push(line);
    }
  }

  return outLines.join('\n') + (preamble.has_trailing_newline ? '\n' : '');
}

export function exportLedger(db, cfg, { writeSource = false, sourcePath = cfg.sources.ledger } = {}) {
  const md = renderLedgerMarkdown(db);
  if (!writeSource) {
    fs.mkdirSync(cfg.exports_dir, { recursive: true });
    const outPath = path.join(cfg.exports_dir, 'content-ledger.md');
    fs.writeFileSync(outPath, md, { mode: 0o600 });
    return { path: outPath, bytes: Buffer.byteLength(md, 'utf8'), write_source: false };
  }

  const snap = db.prepare("SELECT json FROM snapshots WHERE kind = 'ledger_preamble'").get();
  const expectedSha = snap ? JSON.parse(snap.json).source_sha256 : null;
  if (!fs.existsSync(sourcePath)) {
    throw new WbError('NOT_FOUND', 404, `Source ledger not found: ${sourcePath}`);
  }
  const actualSha = sha256Hex(fs.readFileSync(sourcePath));
  if (expectedSha && actualSha !== expectedSha) {
    throw new WbError(
      'CONFLICT',
      409,
      'Source content-ledger.md changed since last import; re-run wb import ledger first'
    );
  }

  fs.mkdirSync(cfg.backups_dir, { recursive: true, mode: 0o700 });
  const backupPath = path.join(cfg.backups_dir, `content-ledger-${formatShanghaiCompact()}.md`);
  fs.copyFileSync(sourcePath, backupPath);

  const tmpPath = `${sourcePath}.tmp.${process.pid}`;
  const fd = fs.openSync(tmpPath, 'w', 0o644);
  try {
    fs.writeSync(fd, md, 0, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmpPath, sourcePath);
  return { path: sourcePath, backup_path: backupPath, bytes: Buffer.byteLength(md, 'utf8'), write_source: true };
}
