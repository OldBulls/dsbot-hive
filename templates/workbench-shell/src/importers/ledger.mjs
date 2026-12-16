import fs from 'node:fs';
import path from 'node:path';
import { sha256Hex } from '../lib/hash.mjs';
import { addDays, formatShanghaiCompact, nowMs, parseShanghaiDateTime, todayShanghai } from '../lib/time.mjs';
import { ulid } from '../lib/ulid.mjs';
import { WbError } from '../http/errors.mjs';
import { loadPlatformsConfig, resolveQaTableName, resolveQaWorkCol, schemaMeta, variantMetaOf } from '../lib/rules-loader.mjs';
import { autoArchivePublishedRedWork } from '../api/works.mjs';
import { withBusyRetry } from '../db.mjs';
import {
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

export function resolveAssetsColumn(assetsCell, assetRoot) {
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
  let videoPath = null;
  let wechatHtmlPath = null;
  let nativeChaptersPath = null;
  const extraAssets = [];

  for (const rel of resolved) {
    const base = path.basename(rel);
    const ext = path.extname(rel).toLowerCase();
    if (ext === '.mp4' || ext === '.mov') {
      if (!videoPath) videoPath = rel;
      else extraAssets.push(rel);
    } else if (ext === '.html') {
      if (!wechatHtmlPath) wechatHtmlPath = rel;
      else extraAssets.push(rel);
    } else if (base === 'native-chapters.json') {
      nativeChaptersPath = rel;
    } else if (base.toLowerCase().includes('cover') && /\.(jpg|jpeg|png|webp)$/i.test(ext)) {
      if (!coverPath) coverPath = rel;
      else extraAssets.push(rel);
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
    unchanged: 0,
    cleaned: 0,
    archived: 0,
    created_ids: [],
    updated_ids: [],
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
      assets: resolveAssetsColumn(assetsCol, cfg.asset_root),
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

    const seenWorkIds = new Set();
    const claimedOrphanIds = new Set();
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

      let existing = db.prepare('SELECT * FROM works WHERE ext_key = ?').get(extKey);
      let rekeyed = false;
      if (!existing && !hasParseErrors) {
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
              assets_json, assets_unresolved_json, notes_raw, ledger_cells_json,
              imported_at, version, created_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'import', ?, ?)`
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
            JSON.stringify(assets.assets),
            JSON.stringify(assets.unresolved),
            notesRaw,
            JSON.stringify(ledgerCells),
            now,
            now,
            now
          );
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
                        native_chapters_path = ?,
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
