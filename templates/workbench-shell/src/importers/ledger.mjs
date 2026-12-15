import fs from 'node:fs';
import path from 'node:path';
import { sha256Hex } from '../lib/hash.mjs';
import { addDays, formatShanghaiCompact, nowMs, parseShanghaiDateTime } from '../lib/time.mjs';
import { ulid } from '../lib/ulid.mjs';
import { WbError } from '../http/errors.mjs';
import { loadPlatformsConfig, resolveQaTableName, resolveQaWorkCol, schemaMeta, variantMetaOf } from '../lib/rules-loader.mjs';
import { autoArchivePublishedRedWork } from '../api/works.mjs';

const EMPTY_CELL_RE = /^(?:|—|-|--|无|暂无|N\/A|\/)$/i;
const NOTE_STATUS_RE = /^(?:无需补稿|休更|无排期|暂不发布|暂不发|跳过|说明|备注)/;
const NOTE_TITLE_PREFIX_RE = /^(?:本周|下周|今日|明日|说明[：:]?|备注[：:]?|注[：:]?|无需补稿|排期说明)/;
const NOTE_TITLE_BODY_RE = /(?:无需补稿|无.{0,8}排期|休更|排期说明)/;

/**
 * Identify narrative/informational note rows written into content-ledger.md
 * (e.g. "本周视频号 周二/四/六 已发，12-13 周日无视频号排期" / status="无需补稿")
 * so the importer skips creating fake works while preserving them on export.
 */
export function isLedgerNoteRow({ title = '', lineRaw = '', assetsCol = '', statusRaw = '' } = {}) {
  const t = String(title || '').trim();
  const l = String(lineRaw || '').trim();
  const a = String(assetsCol || '').trim();
  const s = String(statusRaw || '').trim();
  if (!t) return true;
  if (NOTE_STATUS_RE.test(s)) return true;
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

export function mapPlatform(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const variants = loadPlatformsConfig().variants || [];
  for (const v of variants) {
    if (Array.isArray(v.ledgerExactAliases) && v.ledgerExactAliases.includes(s)) return v.id;
  }
  for (const v of variants) {
    if (Array.isArray(v.ledgerPrefixAliases) && v.ledgerPrefixAliases.some((p) => s.startsWith(p))) return v.id;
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

export function importLedger(db, cfg, { sourcePath = cfg.sources.ledger, dryRun = false } = {}) {
  if (!fs.existsSync(sourcePath)) {
    throw new WbError('NOT_FOUND', 404, `Ledger file not found: ${sourcePath}`);
  }
  const rawText = fs.readFileSync(sourcePath, 'utf8');
  const fileSha = sha256Hex(Buffer.from(rawText, 'utf8'));
  const parsed = parseLedgerMarkdown(rawText);

  const report = {
    created: 0,
    updated: 0,
    unchanged: 0,
    created_ids: [],
    updated_ids: [],
    skipped: [],
    warnings: [],
    table1_merged: 0,
    table1_unmerged: 0,
    table2_rows: parsed.table2Rows.length,
    metrics_inserted: 0,
  };

  // Index table1 rows by normalized title
  const table1ByTitle = new Map();
  parsed.table1Rows.forEach((rawCells, idx) => {
    const title = (rawCells[3] || '').trim();
    table1ByTitle.set(normalizeTitle(title), { order: idx, rawCells });
  });

  const now = nowMs();
  const seenTable1Keys = new Set();
  const preservedNotes = [];
  let workRowCount = 0;

  parsed.table2Rows.forEach((rawCells, rowIdx) => {
    const planDate = (rawCells[0] || '').trim();
    const platRaw = (rawCells[1] || '').trim();
    const lineRaw = (rawCells[2] || '').trim();
    const title = (rawCells[3] || '').trim();
    const assetsCol = (rawCells[4] || '').trim();
    const statusRaw = (rawCells[5] || '').trim();
    const notesRaw = (rawCells[6] || '').trim();

    if (isLedgerNoteRow({ title, lineRaw, assetsCol, statusRaw })) {
      report.skipped.push({ row: rowIdx + 1, reason: `informational_note_row: ${title}` });
      preservedNotes.push({ order: rowIdx, line: '|' + rawCells.join('|') + '|' });
      return;
    }

    const platform = mapPlatform(platRaw);
    if (!platform || !/^\d{4}-\d{2}-\d{2}$/.test(planDate) || !title) {
      report.skipped.push({ row: rowIdx + 1, reason: `unmapped platform/date/title: ${platRaw}` });
      preservedNotes.push({ order: rowIdx, line: '|' + rawCells.join('|') + '|' });
      return;
    }
    workRowCount += 1;

    const line = mapLine(lineRaw);
    const stInfo = mapStatus(statusRaw, planDate);
    if (stInfo.warn) report.warnings.push({ row: rowIdx + 1, detail: stInfo.warn });
    const pubInfo = extractPublishedAt(notesRaw, planDate, stInfo.status);
    if (pubInfo.unknownTime) report.warnings.push({ row: rowIdx + 1, detail: `${title}: 发布时刻未知` });

    const qaCol = resolveQaWorkCol(db);
    const qaTable = resolveQaTableName(db);
    const { url, platform_ref, qa_question_id: qaQuestionId } = extractLinksAndRefs(notesRaw, title, platform);
    const assets = resolveAssetsColumn(assetsCol, cfg.asset_root);
    const extKey = `ledger:${sha256Hex(`${planDate}|${platform}|${normalizeTitle(title)}`).slice(0, 24)}`;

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
    };

    const existing = db.prepare('SELECT * FROM works WHERE ext_key = ?').get(extKey);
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
      const oldCells = existing.ledger_cells_json ? JSON.parse(existing.ledger_cells_json) : {};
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
        (!keepStatus && existing.status !== stInfo.status) ||
        (!keepStatusRaw && existing.status_raw !== statusRaw) ||
        existing.notes_raw !== notesRaw ||
        (url !== null && existing.url !== url) ||
        (!existing.cover_path && Boolean(assets.cover_path)) ||
        existing.ledger_cells_json !== JSON.stringify(ledgerCells);

      if (changed) {
        report.updated += 1;
        report.updated_ids.push(workId);
        if (!dryRun) {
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
          if (effectiveStatus === 'published' && existing.compliance_level === 'red') {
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
  });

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

  for (const w of works) {
    const lc = w.ledger_cells_json ? JSON.parse(w.ledger_cells_json) : null;
    if (lc && lc.table1 && Array.isArray(lc.table1.raw_cells)) {
      t1Rows.push({ order: lc.table1.order, line: '|' + lc.table1.raw_cells.join('|') + '|' });
    }
    if (lc && Array.isArray(lc.raw_cells)) {
      const overridden = new Set(lc.overridden || []);
      if (overridden.size === 0) {
        t2Imported.push({ order: lc.order, line: '|' + lc.raw_cells.join('|') + '|' });
      } else {
        const cells = [...lc.raw_cells];
        if (overridden.has('plan_date')) cells[0] = ` ${w.plan_date} `;
        if (overridden.has('title')) cells[3] = ` ${w.title} `;
        if (overridden.has('status')) cells[5] = ` ${w.status_raw || w.status} `;
        t2Imported.push({ order: lc.order, line: '|' + cells.join('|') + '|' });
      }
    } else {
      const line = `| ${w.plan_date} | ${platCnLabel(w.platform)} | ${w.line_raw || w.line} | ${w.title} | ${w.copy_path || w.cover_path || ''} | ${w.status_raw || w.status} | ${w.notes_raw || (w.url ? `正式链接：\`${w.url}\`` : '')} |`;
      t2New.push(line);
    }
  }

  const preservedNotes = Array.isArray(preamble.table2_preserved_notes) ? preamble.table2_preserved_notes : [];
  for (const pn of preservedNotes) {
    if (pn && typeof pn.line === 'string' && typeof pn.order === 'number') {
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
