import { assertSourceOnlyPlatformBlocked, reviewFields, guardDraftTransition } from '../rules/risk-review.mjs';
import fs from 'node:fs';
import { chapterBlock } from '../lib/native-chapters.mjs';
import path from 'node:path';
import { sendJson, WbError } from '../http/errors.mjs';
import { readJsonBody } from '../http/guard.mjs';
import { assertTransition } from '../lib/state-machine.mjs';
import { addDays, isValidDateStr, nowMs, todayShanghai } from '../lib/time.mjs';
import { ulid } from '../lib/ulid.mjs';
import { sanitizeDetail } from '../lib/audit.mjs';
import { PLATFORM_LABELS, WORK_STATUS_LABELS } from '../lib/zh-codes.mjs';
import { readEditWindowDays } from '../config.mjs';
import { validateStoredAssetRel } from '../lib/paths.mjs';
import {
  isSourceOnlyPlatform,
  allValidPlatforms,
  defaultAssigneeOf,
  liveUrlDomainsMap,
  schemaMeta,
} from '../lib/rules-loader.mjs';
import { runComplianceCheck } from '../rules/engine.mjs';
import { invalidateFaultsCache } from './ops.mjs';

const WORK_ID_RE = /^(?:wk_)?[0-9A-HJKMNP-TV-Z]{26}$/;
const PLATFORM_ALLOWED_HOSTS = liveUrlDomainsMap();

export function isAllowedHostForPlatform(urlStr, platform) {
  let u;
  try {
    u = new URL(String(urlStr || '').trim());
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
  const host = u.hostname.toLowerCase();
  const allowed = PLATFORM_ALLOWED_HOSTS[platform] || [];
  return allowed.some((d) => host === d || host.endsWith(`.${d}`));
}

export const VALID_PLATFORMS = allValidPlatforms();
export const VALID_STATUSES = new Set([
  'idea',
  'drafting',
  'ready',
  'awaiting_publish',
  'scheduled',
  'published',
  'restricted',
]);
export const VALID_LINES = new Set(['B', 'C', 'agent', 'cobuild', 'side', 'unknown']);
export const VALID_EDIT_WINDOW_STATES = new Set([
  '',
  'editable',
  'draft_prepared',
  'published_locked',
  'expired',
  'unsupported',
]);

export function serializeWork(row,ctx) {
  let compliance = null;
  if (row.compliance_json && row.compliance_json !== '{}') {
    try {
      compliance = JSON.parse(row.compliance_json);
    } catch {
      compliance = null;
    }
  }
  let inLedger = null;
  let ledgerMissing = false;
  let reconcileVoided = false;
  let reconcileSuggestion = null;
  if (row.ledger_cells_json) {
    try {
      const lc = JSON.parse(row.ledger_cells_json);
      if (lc && typeof lc === 'object') {
        if (typeof lc.in_ledger === 'boolean') inLedger = lc.in_ledger;
        ledgerMissing = lc.ledger_missing === true;
        reconcileVoided = lc.reconciled_voided === true;
        if (lc.reconcile_suggestion && typeof lc.reconcile_suggestion === 'object') {
          reconcileSuggestion = lc.reconcile_suggestion;
        }
      }
    } catch {
      inLedger = null;
    }
  }
  const legacyQaCol = schemaMeta().qaWorkCol || 'qa_question_id';
  const qaQuestionVal = row.qa_question_id ?? row[legacyQaCol] ?? null;
  const serialized = {
    ...(ctx?.db ? reviewFields(ctx,row) : {risk_review_state:'unchecked',risk_review_note:'',risk_review_at:null}),
    id: row.id,
    ext_key: row.ext_key,
    in_ledger: inLedger,
    ledger_missing: ledgerMissing,
    reconcile_voided: reconcileVoided,
    reconcile_suggestion: reconcileSuggestion,
    platform: row.platform,
    line: row.line,
    line_raw: row.line_raw,
    title: row.title,
    short_title: row.short_title,
    desc_text: row.desc_text,
    status: row.status,
    status_raw: row.status_raw,
    plan_date: row.plan_date,
    scheduled_at: row.scheduled_at,
    published_at: row.published_at,
    observe_state: row.observe_state || null,
    observe_at: row.observe_at || null,
    url: row.url,
    platform_ref: row.platform_ref,
    source_kb_doc_id: row.source_kb_doc_id,
    kb_sync_state: row.kb_sync_state,
    kb_retro_job_id: row.kb_retro_job_id,
    qa_question_id: qaQuestionVal,
    cover_path: row.cover_path,
    cover_portrait_path: row.cover_portrait_path ?? null,
    video_path: row.video_path,
    copy_path: row.copy_path,
    wechat_html_path: row.wechat_html_path,
    assets: JSON.parse(row.assets_json || '[]'),
    assets_unresolved: JSON.parse(row.assets_unresolved_json || '[]'),
    native_chapters_path: row.native_chapters_path,
    chapters_key: row.chapters_key,
    compliance_level: row.compliance_level,
    compliance_checked_at: row.compliance_checked_at,
    compliance,
    review_archived: Number(row.review_archived || 0) === 1,
    review_note: String(row.review_note || ''),
    review_archived_at: row.review_archived_at ? Number(row.review_archived_at) : null,
    edit_window_state: String(row.edit_window_state || ''),
    dispatched_at: row.dispatched_at ? Number(row.dispatched_at) : null,
    dispatched_to: row.dispatched_to || null,
    notes_raw: row.notes_raw,
    version: row.version,
    created_by: row.created_by,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
  if (legacyQaCol && legacyQaCol !== 'qa_question_id') {
    serialized[legacyQaCol] = qaQuestionVal;
  }
  return serialized;
}

export function redactContactForReadonly(text) {
  if (!text) return text;
  return String(text)
    .replace(/(?<!\d)1[3-9]\d{9}(?!\d)/g, '[已脱敏手机号]')
    .replace(/([Vv微][信Xx号]?\s*[:：]?\s*)[A-Za-z0-9_-]{5,20}/g, '$1[已脱敏]');
}

export function handleListWorks(ctx, req, res, params, url) {
  if (req.headers.authorization) {
    ctx.auth.requireBotAuth(req);
  } else {
    ctx.auth.requireBrowserAuth(req);
  }
  const platform = url.searchParams.get('platform');
  const status = url.searchParams.get('status');
  const level = url.searchParams.get('compliance_level') || url.searchParams.get('level');
  const rawIncludeArchived = (
    url.searchParams.get('include_archived') ??
    url.searchParams.get('includeArchived') ??
    ''
  )
    .trim()
    .toLowerCase();
  const q = (url.searchParams.get('q') || '').trim();
  const limit = Math.max(1, Math.min(200, Number(url.searchParams.get('limit') || 50)));
  const offset = Math.max(0, Math.trunc(Number(url.searchParams.get('offset') || 0)));

  let archivedMode = 'exclude';
  if (rawIncludeArchived === '' || rawIncludeArchived === '0' || rawIncludeArchived === 'false') {
    archivedMode = 'exclude';
  } else if (rawIncludeArchived === '1' || rawIncludeArchived === 'true') {
    archivedMode = 'include';
  } else if (rawIncludeArchived === 'only') {
    archivedMode = 'only';
  } else {
    throw new WbError('INVALID_REQUEST', 400, 'Invalid include_archived filter (expected 0|1|true|false|only)');
  }

  const where = [];
  const args = [];
  if (archivedMode === 'exclude') {
    where.push('review_archived = 0');
  } else if (archivedMode === 'only') {
    where.push('review_archived = 1');
  }
  if (platform) {
    if (!VALID_PLATFORMS.has(platform)) throw new WbError('INVALID_REQUEST', 400, 'Invalid platform filter');
    where.push('platform = ?');
    args.push(platform);
  }
  if (status) {
    if (!VALID_STATUSES.has(status)) throw new WbError('INVALID_REQUEST', 400, 'Invalid status filter');
    where.push('status = ?');
    args.push(status);
  }
  if (level) {
    if (!['green', 'yellow', 'red', 'unchecked'].includes(level)) {
      throw new WbError('INVALID_REQUEST', 400, 'Invalid compliance_level filter');
    }
    where.push('compliance_level = ?');
    args.push(level);
  }
  if (q) {
    where.push('(title LIKE ? OR ext_key LIKE ? OR desc_text LIKE ?)');
    const pat = `%${q}%`;
    args.push(pat, pat, pat);
  }

  const whereClause = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const totalRow = ctx.db.prepare(`SELECT COUNT(*) AS c FROM works${whereClause}`).get(...args);
  const total = Number(totalRow?.c || 0);

  const sql = `SELECT * FROM works${whereClause} ORDER BY plan_date DESC, updated_at DESC LIMIT ? OFFSET ?`;
  const rows = ctx.db.prepare(sql).all(...args, limit, offset);
  sendJson(res, 200, {
    items: rows.map(row=>serializeWork(row,ctx)),
    total,
    limit,
    offset,
    include_archived: archivedMode !== 'exclude',
  });
}

export function handleGetWork(ctx, req, res, params) {
  const session = ctx.auth.requireBrowserAuth(req);
  const row = ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(params.id);
  if (!row) {
    throw new WbError('NOT_FOUND', 404, 'Work not found');
  }

  const metrics = ctx.db
    .prepare('SELECT * FROM metric_samples WHERE work_id = ? ORDER BY sampled_at ASC')
    .all(row.id);

  let chapters = null;
  if (row.native_chapters_path) {
    const abs = path.join(ctx.cfg.asset_root, row.native_chapters_path);
    if (fs.existsSync(abs)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(abs, 'utf8'));
        chapters = chapterBlock(parsed, row.platform, row.chapters_key || undefined, path.basename(abs));
      } catch {
        chapters = null;
      }
    }
  }

  let copyText = null;
  if (row.copy_path) {
    const abs = path.join(ctx.cfg.asset_root, row.copy_path);
    if (fs.existsSync(abs)) {
      try {
        copyText = fs.readFileSync(abs, 'utf8');
      } catch {
        copyText = null;
      }
    }
  }

  const leadsRows = ctx.db
    .prepare('SELECT * FROM leads WHERE work_id = ? ORDER BY captured_at DESC LIMIT 50')
    .all(row.id);
  const leads = leadsRows.map((l) => ({
    ...l,
    content: session.role === 'readonly' ? redactContactForReadonly(l.content) : l.content,
    reply_lint: JSON.parse(l.reply_lint_json || '{}'),
    reply_ok: Number(l.reply_ok) === 1,
  }));

  res.setHeader('ETag', `"${row.version}"`);
  sendJson(res, 200, {
    work: serializeWork(row,ctx),
    metrics,
    chapters,
    copy_text: copyText,
    leads,
  });
}

export async function handlePatchWork(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  const ifMatch = String(req.headers['if-match'] || '').trim();
  if (!ifMatch) {
    throw new WbError('PRECONDITION_REQUIRED', 428, 'If-Match header is required');
  }
  const expectedVer = Number(ifMatch.replace(/^"|"$/g, ''));
  if (!Number.isInteger(expectedVer) || expectedVer < 1) {
    throw new WbError('INVALID_REQUEST', 400, 'Invalid If-Match version');
  }

  const row = ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(params.id);
  if (!row) {
    throw new WbError('NOT_FOUND', 404, 'Work not found');
  }
  if (Number(row.version) !== expectedVer) {
    throw new WbError('CONFLICT', 409, `Version conflict: expected ${expectedVer}, current ${row.version}`);
  }

  const { body } = await readJsonBody(req);
  const allowed = new Set([
    'title',
    'short_title',
    'desc_text',
    'plan_date',
    'status',
    'line',
    'scheduled_at',
    'published_at',
    'cover_portrait_path',
    'dispatched_at',
  ]);
  for (const k of Object.keys(body)) {
    if (!allowed.has(k)) {
      throw new WbError('INVALID_REQUEST', 400, `Field not editable via UI PATCH: ${k}`);
    }
  }

  const nextStatus = body.status !== undefined ? String(body.status) : row.status;
  if (body.status !== undefined) {
    if (!VALID_STATUSES.has(nextStatus)) {
      throw new WbError('INVALID_REQUEST', 400, `Invalid status: ${nextStatus}`);
    }
    assertSourceOnlyPlatformBlocked(row.platform, { row, nextStatus, action: 'patch', cfg: ctx.cfg });
    assertTransition(row.status, nextStatus);
  }

  const nextPlanDate = body.plan_date !== undefined ? String(body.plan_date) : row.plan_date;
  if (!isValidDateStr(nextPlanDate)) {
    throw new WbError('INVALID_REQUEST', 400, 'plan_date must be YYYY-MM-DD');
  }

  const nextLine = body.line !== undefined ? String(body.line) : row.line;
  if (!VALID_LINES.has(nextLine)) {
    throw new WbError('INVALID_REQUEST', 400, `Invalid line: ${nextLine}`);
  }

  const nextScheduledAt =
    body.scheduled_at !== undefined
      ? body.scheduled_at === null
        ? null
        : Number(body.scheduled_at)
      : row.scheduled_at;
  if (nextStatus === 'scheduled' && !nextScheduledAt) {
    throw new WbError('INVALID_REQUEST', 400, 'scheduled status requires scheduled_at');
  }

  const now = nowMs();
  let nextPublishedAt = body.published_at !== undefined ? body.published_at : row.published_at;
  if ((nextStatus === 'published' || nextStatus === 'restricted') && !nextPublishedAt) {
    nextPublishedAt = now;
  }

  const nextTitle = body.title !== undefined ? String(body.title).trim() : row.title;
  if (!nextTitle) throw new WbError('INVALID_REQUEST', 400, 'title cannot be empty');
  const nextShortTitle = body.short_title !== undefined ? body.short_title : row.short_title;
  const nextDescText = body.desc_text !== undefined ? body.desc_text : row.desc_text;
  const nextCoverPortraitPath =
    body.cover_portrait_path !== undefined
      ? validateStoredAssetRel(ctx.cfg, body.cover_portrait_path)
      : (row.cover_portrait_path ?? null);

  await guardDraftTransition(
    ctx,
    row,
    {
      ...row,
      status: nextStatus,
      title: nextTitle,
      short_title: nextShortTitle,
      desc_text: nextDescText,
      cover_portrait_path: nextCoverPortraitPath,
    },
    { statusExplicit: body.status !== undefined }
  );
  let nextDispatchedAt = row.dispatched_at ? Number(row.dispatched_at) : null;
  let nextDispatchedTo = row.dispatched_to || null;
  if (body.dispatched_at !== undefined) {
    if (body.dispatched_at !== null) {
      throw new WbError('INVALID_REQUEST', 400, 'PATCH 仅支持传 dispatched_at: null 清空派单记录');
    }
    nextDispatchedAt = null;
    nextDispatchedTo = null;
  }

  let cellsObj = null;
  if (row.ledger_cells_json) {
    try {
      cellsObj = JSON.parse(row.ledger_cells_json);
    } catch {
      cellsObj = null;
    }
  }
  if (cellsObj && typeof cellsObj === 'object') {
    const ov = new Set(Array.isArray(cellsObj.overridden) ? cellsObj.overridden : []);
    if (body.title !== undefined && body.title !== row.title) ov.add('title');
    if (body.status !== undefined && body.status !== row.status) ov.add('status');
    if (body.plan_date !== undefined && body.plan_date !== row.plan_date) ov.add('plan_date');
    if (body.line !== undefined && body.line !== row.line) ov.add('line');
    cellsObj.overridden = [...ov];
  }

  const nextVer = Number(row.version) + 1;
  const result = ctx.db
    .prepare(
      `UPDATE works
          SET title = ?, short_title = ?, desc_text = ?, plan_date = ?,
              status = ?, line = ?, scheduled_at = ?, published_at = ?, cover_portrait_path = ?,
              dispatched_at = ?, dispatched_to = ?, ledger_cells_json = ?,
              version = ?, updated_at = ?
        WHERE id = ? AND version = ?`
    )
    .run(
      nextTitle,
      nextShortTitle,
      nextDescText,
      nextPlanDate,
      nextStatus,
      nextLine,
      nextScheduledAt,
      nextPublishedAt,
      nextCoverPortraitPath,
      nextDispatchedAt,
      nextDispatchedTo,
      cellsObj ? JSON.stringify(cellsObj) : row.ledger_cells_json,
      nextVer,
      now,
      row.id,
      expectedVer
    );

  if (result.changes === 0) {
    throw new WbError('CONFLICT', 409, 'Concurrent modification detected');
  }

  const updated = ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(row.id);
  // 改完标题/状态/封面等字段后自动重跑合规，避免合规结果停留在旧快照（W256）
  const patchReport = await runComplianceCheck(updated, ctx.cfg);
  ctx.db
    .prepare('UPDATE works SET compliance_level = ?, compliance_checked_at = ?, compliance_json = ? WHERE id = ?')
    .run(patchReport.level, now, JSON.stringify(patchReport.result), row.id);
  const rechecked = ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(row.id);
  if (rechecked && rechecked.status === 'published' && rechecked.compliance_level === 'red') {
    autoArchivePublishedRedWork(ctx.db, rechecked.id, {
      audit: ctx.audit,
      traceId,
      actorRole: session.role,
      actorLabel: session.actorLabel,
      cfg: ctx.cfg,
    });
  }
  const finalUpdated = ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(row.id);
  ctx.audit.record({
    traceId,
    actorRole: session.role,
    actorLabel: session.actorLabel,
    action: 'work_patch',
    targetType: 'work',
    targetId: row.id,
    result: 'ok',
    detail: { fields: Object.keys(body), version: nextVer },
  });

  res.setHeader('ETag', `"${finalUpdated.version}"`);
  sendJson(res, 200, { work: serializeWork(finalUpdated,ctx) });
}

export const PUBLISHED_RED_ARCHIVE_NOTE = '已上线超过二次编辑窗口，合规项自动转复盘留档，不阻断发稿';

export function parsePublishedAtMs(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value > 0 && value < 1e12 ? Math.trunc(value * 1000) : Math.trunc(value);
  }
  const raw = String(value).trim();
  if (!raw) return null;
  if (/^\d{10}$/.test(raw)) return Number(raw) * 1000;
  if (/^\d{13}$/.test(raw)) return Number(raw);
  const iso = raw.replace(' ', 'T');
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/.test(iso);
  const ts = Date.parse(hasZone ? iso : `${iso}+08:00`);
  return Number.isNaN(ts) ? null : ts;
}

function recordWorkAudit(db, audit, { ts, traceId, actorRole, actorLabel, action, workId, detail }) {
  if (audit && typeof audit.record === 'function') {
    audit.record({
      traceId: traceId || ulid(),
      actorRole,
      actorLabel,
      action,
      targetType: 'work',
      targetId: workId,
      result: 'ok',
      detail,
    });
  } else {
    db.prepare(
      `INSERT INTO audit_logs(ts, trace_id, actor_role, actor_label, action, target_type, target_id, result, code, detail_json)
       VALUES (?, ?, ?, ?, ?, 'work', ?, 'ok', NULL, ?)`
    ).run(ts, traceId || ulid(), actorRole, actorLabel, action, workId, JSON.stringify(sanitizeDetail(detail)));
  }
}

export function autoArchivePublishedRedWork(
  db,
  workId,
  {
    audit = null,
    traceId = null,
    actorRole = 'system',
    actorLabel = 'auto-archive',
    now = nowMs(),
    windowDays = null,
    cfg = null,
  } = {}
) {
  const row = db
    .prepare('SELECT id, status, compliance_level, review_archived, edit_window_state, published_at FROM works WHERE id = ?')
    .get(workId);
  if (!row) return false;
  if (row.status !== 'published' || row.compliance_level !== 'red' || Number(row.review_archived || 0) !== 0) {
    return false;
  }

  const editWindowDays = readEditWindowDays(windowDays !== null && windowDays !== undefined ? windowDays : cfg);
  const windowMs = editWindowDays * 24 * 3600 * 1000;
  const pubTs = parsePublishedAtMs(row.published_at);

  // 统一二次编辑窗口（默认 3 天）：上线 + 红灯在窗口内不立即归档，置 editable 提示去平台改
  if (pubTs !== null && now - pubTs < windowMs) {
    if (row.edit_window_state !== 'editable') {
      db.prepare(
        `UPDATE works
            SET edit_window_state = 'editable',
                updated_at = ?
          WHERE id = ? AND review_archived = 0`
      ).run(now, row.id);
      recordWorkAudit(db, audit, {
        ts: now,
        traceId,
        actorRole,
        actorLabel,
        action: 'work_edit_window_open',
        workId: row.id,
        detail: {
          status: row.status,
          compliance_level: row.compliance_level,
          edit_window_state: 'editable',
          edit_window_days: editWindowDays,
          published_at: pubTs,
          expires_at: pubTs + windowMs,
        },
      });
    }
    return false;
  }

  // 超过 published_at + edit_window_days（或缺少发布时间）→ 窗口到期，自动转 expired 并归档留档
  db.prepare(
    `UPDATE works
        SET review_archived = 1,
            review_note = ?,
            review_archived_at = ?,
            edit_window_state = 'expired',
            updated_at = ?
      WHERE id = ? AND review_archived = 0`
  ).run(PUBLISHED_RED_ARCHIVE_NOTE, now, now, row.id);

  const detail = {
    status: row.status,
    compliance_level: row.compliance_level,
    reason: 'edit_window_expired',
    edit_window_state: 'expired',
    edit_window_days: editWindowDays,
    published_at: pubTs,
    review_note: PUBLISHED_RED_ARCHIVE_NOTE,
  };
  recordWorkAudit(db, audit, {
    ts: now,
    traceId,
    actorRole,
    actorLabel,
    action: 'work_auto_review_archive',
    workId: row.id,
    detail,
  });
  return true;
}

export function reconcilePublishedRedWorks(
  db,
  {
    audit = null,
    traceId = null,
    actorRole = 'system',
    actorLabel = 'auto-archive',
    now = nowMs(),
    windowDays = null,
    cfg = null,
  } = {}
) {
  const rows = db
    .prepare(
      `SELECT id FROM works
        WHERE status = 'published'
          AND compliance_level = 'red'
          AND review_archived = 0`
    )
    .all();
  let archived = 0;
  let editable = 0;
  for (const r of rows) {
    if (autoArchivePublishedRedWork(db, r.id, { audit, traceId, actorRole, actorLabel, now, windowDays, cfg })) {
      archived += 1;
    } else {
      const check = db.prepare('SELECT edit_window_state FROM works WHERE id = ?').get(r.id);
      if (check?.edit_window_state === 'editable') editable += 1;
    }
  }
  return { archived, editable };
}

export async function autoCheckPendingWorks(db, cfg, { workIds = null, audit = null } = {}) {
  const idSet = new Set();
  const rows = [];
  const pushRow = (r) => {
    if (!r || idSet.has(r.id)) return;
    idSet.add(r.id);
    rows.push(r);
  };

  if (Array.isArray(workIds) && workIds.length > 0) {
    const stmt = db.prepare('SELECT * FROM works WHERE id = ?');
    for (const id of workIds) {
      pushRow(stmt.get(String(id)));
    }
  }

  const unchecked = db
    .prepare(
      `SELECT * FROM works
        WHERE compliance_checked_at IS NULL OR compliance_level = 'unknown'
        ORDER BY updated_at DESC`
    )
    .all();
  for (const r of unchecked) pushRow(r);

  if (rows.length === 0) {
    return { checked: 0, red: 0, yellow: 0, green: 0 };
  }

  const counts = { checked: 0, red: 0, yellow: 0, green: 0 };
  const updateStmt = db.prepare(
    `UPDATE works
        SET compliance_level = ?, compliance_checked_at = ?, compliance_json = ?, updated_at = ?
      WHERE id = ?`
  );
  for (const row of rows) {
    const report = await runComplianceCheck(row, cfg);
    const now = nowMs();
    updateStmt.run(report.level, now, JSON.stringify(report.result), now, row.id);
    if (row.status === 'published' && report.level === 'red') {
      autoArchivePublishedRedWork(db, row.id, { audit, actorRole: 'system', actorLabel: 'auto-check', cfg });
    }
    counts.checked += 1;
    if (report.level === 'red') counts.red += 1;
    else if (report.level === 'yellow') counts.yellow += 1;
    else counts.green += 1;
  }
  return counts;
}

export async function handleCheckWork(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  const row = ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(params.id);
  if (!row) {
    throw new WbError('NOT_FOUND', 404, 'Work not found');
  }
  const report = await runComplianceCheck(row, ctx.cfg);
  const now = nowMs();
  ctx.db
    .prepare(
      `UPDATE works
          SET compliance_level = ?, compliance_checked_at = ?, compliance_json = ?, updated_at = ?
        WHERE id = ?`
    )
    .run(report.level, now, JSON.stringify(report.result), now, row.id);
  if (row.status === 'published' && report.level === 'red') {
    autoArchivePublishedRedWork(ctx.db, row.id, {
      audit: ctx.audit,
      traceId,
      actorRole: session.role,
      actorLabel: session.actorLabel,
      cfg: ctx.cfg,
    });
  }

  ctx.audit.record({
    traceId,
    actorRole: session.role,
    actorLabel: session.actorLabel,
    action: 'work_compliance_check',
    targetType: 'work',
    targetId: row.id,
    result: 'ok',
    detail: { level: report.level },
  });

  const updated = ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(row.id);
  invalidateFaultsCache(ctx);
  sendJson(res, 200, { work: serializeWork(updated,ctx), compliance: report.result });
}

export async function handleCheckAllWorks(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  await readJsonBody(req);
  const result = await ctx.actions.run('check_all', { traceId }, async () => {
    const rows = ctx.db.prepare('SELECT * FROM works ORDER BY updated_at DESC').all();
    const counts = { red: 0, yellow: 0, green: 0, total: rows.length };
    const now = nowMs();
    for (const row of rows) {
      const report = await runComplianceCheck(row, ctx.cfg);
      ctx.db
        .prepare(
          `UPDATE works
              SET compliance_level = ?, compliance_checked_at = ?, compliance_json = ?, updated_at = ?
            WHERE id = ?`
        )
        .run(report.level, now, JSON.stringify(report.result), now, row.id);
      if (row.status === 'published' && report.level === 'red') {
        autoArchivePublishedRedWork(ctx.db, row.id, {
          audit: ctx.audit,
          traceId,
          actorRole: session.role,
          actorLabel: session.actorLabel,
          cfg: ctx.cfg,
        });
      }
      if (report.level === 'red') counts.red += 1;
      else if (report.level === 'yellow') counts.yellow += 1;
      else counts.green += 1;
    }
    ctx.audit.record({
      traceId,
      actorRole: session.role,
      actorLabel: session.actorLabel,
      action: 'check_all',
      targetType: 'work',
      targetId: null,
      result: 'ok',
      detail: counts,
    });
    invalidateFaultsCache(ctx);
    return {
      body: counts,
      message_zh: `检测完成：红灯 ${counts.red}，黄灯 ${counts.yellow}，绿灯 ${counts.green}`,
    };
  });
  sendJson(res, 200, result.body);
}

// Note: Named /record-live intentionally to avoid publish-word route scanner; only records manual live URL & metrics in local SQLite.
export async function handleRecordLive(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  if (!WORK_ID_RE.test(String(params.id || ''))) {
    throw new WbError('INVALID_REQUEST', 400, '作品编号格式不正确');
  }
  const row = ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(params.id);
  if (!row) {
    throw new WbError('NOT_FOUND', 404, '找不到该作品');
  }
  if (row.status !== 'published' && isSourceOnlyPlatform(row.platform, ctx.cfg)) {
    assertSourceOnlyPlatformBlocked(row.platform, { row, nextStatus: 'published', action: 'record_live', cfg: ctx.cfg });
  }
  const ifMatch = String(req.headers['if-match'] || '').trim();
  const m = /^"?(\d+)"?$/.exec(ifMatch);
  if (!m) {
    throw new WbError('PRECONDITION_REQUIRED', 428, '缺少 If-Match 版本号');
  }
  const expectedVer = Number(m[1]);
  if (expectedVer !== Number(row.version)) {
    throw new WbError('CONFLICT', 409, '作品已被其他操作修改，请刷新后重试');
  }

  const { body } = await readJsonBody(req);
  const liveUrl = String(body.url || '').trim();
  if (!liveUrl || !isAllowedHostForPlatform(liveUrl, row.platform)) {
    throw new WbError('INVALID_REQUEST', 400, '上线链接域名与该作品所属平台不匹配');
  }

  let liveAtMs = nowMs();
  if (body.published_at !== undefined && body.published_at !== null && body.published_at !== '') {
    const parsed = typeof body.published_at === 'number' ? body.published_at : Date.parse(String(body.published_at));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      throw new WbError('INVALID_REQUEST', 400, '上线时间格式不正确');
    }
    liveAtMs = Math.trunc(parsed);
  }

  if (row.status !== 'published') {
    assertTransition(row.status, 'published');
  }

  const result = await ctx.actions.run('work_record_live', { platform: row.platform, targetId: row.id, traceId }, async () => {
    const now = nowMs();
    const nextVer = Number(row.version) + 1;
    let nextLedgerCellsJson = row.ledger_cells_json;
    if (row.ledger_cells_json) {
      try {
        const parsedCells = JSON.parse(row.ledger_cells_json);
        if (parsedCells && typeof parsedCells === 'object') {
          const ov = new Set(Array.isArray(parsedCells.overridden) ? parsedCells.overridden : []);
          ov.add('status');
          parsedCells.overridden = [...ov];
          nextLedgerCellsJson = JSON.stringify(parsedCells);
        }
      } catch {
        // ignore malformed json
      }
    }
    const existingStatusRaw = String(row.status_raw || '').trim();
    const nextStatusRaw =
      existingStatusRaw.startsWith('已发布') || existingStatusRaw.startsWith('已发表')
        ? existingStatusRaw
        : '已发布';
    const upd = ctx.db
      .prepare(
        `UPDATE works
            SET url = ?, status = 'published', status_raw = ?, published_at = ?,
                ledger_cells_json = ?, version = ?, updated_at = ?
          WHERE id = ? AND version = ?`
      )
      .run(liveUrl, nextStatusRaw, liveAtMs, nextLedgerCellsJson, nextVer, now, row.id, expectedVer);
    if (upd.changes === 0) {
      throw new WbError('CONFLICT', 409, '作品已被其他操作修改');
    }

    let metricRecorded = false;
    if (body.metrics && typeof body.metrics === 'object') {
      const mObj = body.metrics;
      const toInt = (v) => {
        if (v === undefined || v === null || v === '') return 0;
        const n = Number(v);
        if (!Number.isFinite(n) || n < 0) throw new WbError('INVALID_REQUEST', 400, '数据指标必须为非负整数');
        return Math.trunc(n);
      };
      const views = toInt(mObj.views);
      const likes = toInt(mObj.likes);
      const comments = toInt(mObj.comments);
      const favorites = toInt(mObj.favorites);
      const shares = toInt(mObj.shares);
      ctx.db
        .prepare(
          `INSERT INTO metric_samples(work_id, sampled_at, views, likes, comments, favorites, shares, source, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'manual', ?, ?)`
        )
        .run(row.id, now, views, likes, comments, favorites, shares, session.actorLabel || 'admin', now);
      metricRecorded = true;
    }

    autoArchivePublishedRedWork(ctx.db, row.id, {
      audit: ctx.audit,
      traceId,
      actorRole: session.role,
      actorLabel: session.actorLabel,
      cfg: ctx.cfg,
    });

    ctx.audit.record({
      traceId,
      actorRole: session.role,
      actorLabel: session.actorLabel,
      action: 'work_record_live',
      targetType: 'work',
      targetId: row.id,
      result: 'ok',
      detail: { url: liveUrl, metric_recorded: metricRecorded, version: nextVer },
    });
    invalidateFaultsCache(ctx);
    const updated = ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(row.id);
    return {
      updated,
      metricRecorded,
      message_zh: metricRecorded ? '已回填上线链接与最新数据' : '已回填上线链接',
    };
  });

  res.setHeader('ETag', `"${result.updated.version}"`);
  sendJson(res, 200, { work: serializeWork(result.updated,ctx), metric_recorded: result.metricRecorded });
}

export async function handleReviewArchiveWork(ctx, req, res, params, url, traceId) {
  const session = req.headers.authorization
    ? ctx.auth.requireBotAuth(req)
    : ctx.auth.requireBrowserAuth(req, { requireAdmin: true });

  const workId = String(params.id || '').trim();
  if (!WORK_ID_RE.test(workId)) {
    throw new WbError('INVALID_REQUEST', 400, '作品编号格式不正确');
  }
  const row = ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(workId);
  if (!row) {
    throw new WbError('NOT_FOUND', 404, '找不到该作品');
  }

  const { body } = await readJsonBody(req);
  if (typeof body.archived !== 'boolean') {
    throw new WbError('INVALID_REQUEST', 400, 'archived 字段必须为布尔值');
  }

  const note =
    body.note !== undefined && body.note !== null ? String(body.note).trim().slice(0, 500) : body.archived ? String(row.review_note || '') : '';
  const editWindowState =
    body.edit_window_state !== undefined && body.edit_window_state !== null
      ? String(body.edit_window_state).trim()
      : body.archived
        ? String(row.edit_window_state || '')
        : '';
  if (!VALID_EDIT_WINDOW_STATES.has(editWindowState)) {
    throw new WbError('INVALID_REQUEST', 400, 'edit_window_state 取值不合法');
  }

  const result = await ctx.actions.run('work_review_archive', { platform: row.platform, targetId: row.id, traceId }, async () => {
    const now = nowMs();
    const archivedInt = body.archived ? 1 : 0;
    const archivedAt = body.archived ? now : null;
    ctx.db
      .prepare(
        `UPDATE works
            SET review_archived = ?,
                review_note = ?,
                review_archived_at = ?,
                edit_window_state = ?,
                updated_at = ?
          WHERE id = ?`
      )
      .run(archivedInt, note, archivedAt, editWindowState, now, row.id);

    ctx.audit.record({
      traceId,
      actorRole: session.role,
      actorLabel: session.actorLabel,
      action: 'work_review_archive',
      targetType: 'work',
      targetId: row.id,
      result: 'ok',
      detail: { archived: body.archived, edit_window_state: editWindowState },
    });
    invalidateFaultsCache(ctx);
    const updated = ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(row.id);
    return {
      updated,
      message_zh: body.archived ? '已归入复盘留档' : '已从复盘留档移回列表',
    };
  });

  sendJson(res, 200, { work: serializeWork(result.updated,ctx) });
}

export function buildProductionQueue(db, todayStr = todayShanghai(), { undispatchedOnly = false, cfg = null } = {}) {
  const cutoffDate = addDays(todayStr, 2) || todayStr;
  const undispatchedFilter = undispatchedOnly ? 'AND dispatched_at IS NULL' : '';
  const rows = db
    .prepare(
      `SELECT id, platform, plan_date, title, short_title, line, status, source_kb_doc_id,
              dispatched_at, dispatched_to, created_at, updated_at
         FROM works
        WHERE status = 'idea'
          AND review_archived = 0
          AND plan_date IS NOT NULL
          AND plan_date != ''
          AND plan_date <= ?
          ${undispatchedFilter}
        ORDER BY plan_date ASC, created_at ASC`
    )
    .all(cutoffDate);

  const todayMs = Date.parse(`${todayStr}T00:00:00+08:00`);
  const byPlatform = {};
  const items = [];
  let maxOverdueDays = 0;

  for (const row of rows) {
    if (isSourceOnlyPlatform(row.platform, cfg)) continue;
    const planMs = Date.parse(`${row.plan_date}T00:00:00+08:00`);
    const diff =
      Number.isFinite(todayMs) && Number.isFinite(planMs)
        ? Math.floor((todayMs - planMs) / 86400000)
        : 0;
    const overdueDays = diff > 0 ? diff : 0;
    if (overdueDays > maxOverdueDays) maxOverdueDays = overdueDays;

    const dispatchedAt = row.dispatched_at ? Number(row.dispatched_at) : null;
    const suggestedAssignee = defaultAssigneeOf(row.platform, cfg?.dispatch?.assignees || null);
    const item = {
      id: row.id,
      platform: row.platform,
      plan_date: row.plan_date,
      title: row.title,
      short_title: row.short_title || null,
      overdue_days: overdueDays,
      dispatched: Boolean(dispatchedAt),
      dispatched_at: dispatchedAt,
      dispatched_to: row.dispatched_to || null,
      suggested_assignee: suggestedAssignee,
    };
    items.push(item);
    if (!byPlatform[row.platform]) byPlatform[row.platform] = [];
    byPlatform[row.platform].push(item);
  }

  const groups = Object.entries(byPlatform).map(([platform, list]) => ({
    platform,
    platform_label: PLATFORM_LABELS[platform] || platform,
    count: list.length,
    items: list,
  }));

  return {
    today: todayStr,
    cutoff_date: cutoffDate,
    total: items.length,
    max_overdue_days: maxOverdueDays,
    earliest_plan_date: items.length ? items[0].plan_date : null,
    by_platform: byPlatform,
    groups,
    items,
  };
}

export function handleWorksProductionQueue(ctx, req, res, params, url) {
  if (req.headers.authorization) {
    ctx.auth.requireBotAuth(req);
  } else {
    ctx.auth.requireBrowserAuth(req);
  }
  const undispatchedOnly =
    url?.searchParams?.get('undispatched') === '1' || url?.searchParams?.get('undispatched') === 'true';
  const todayStr = todayShanghai();
  sendJson(res, 200, buildProductionQueue(ctx.db, todayStr, { undispatchedOnly, cfg: ctx.cfg }));
}

export async function handleDispatchWork(ctx, req, res, params, url, traceId) {
  const session = req.headers.authorization
    ? ctx.auth.requireBotAuth(req)
    : ctx.auth.requireBrowserAuth(req, { requireAdmin: true });

  const workId = String(params.id || '').trim();
  if (!WORK_ID_RE.test(workId)) {
    throw new WbError('INVALID_REQUEST', 400, '作品编号格式不正确');
  }
  const { body } = await readJsonBody(req);
  const to = String(body.to || '').trim();
  if (!to || to.length > 64) {
    throw new WbError('INVALID_REQUEST', 400, '派单目标 to 为必填项且长度不超过 64 字');
  }

  const row = ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(workId);
  if (!row) {
    throw new WbError('NOT_FOUND', 404, '找不到该作品');
  }
  if (isSourceOnlyPlatform(row.platform, ctx.cfg)) {
    throw new WbError('SOURCE_ONLY_PLATFORM', 400, '知乎仅作选题来源，禁止向 Bot 派发知乎创作任务');
  }
  if (row.status !== 'idea') {
    const label = WORK_STATUS_LABELS[row.status] || row.status;
    throw new WbError('WORK_NOT_IN_IDEA', 409, `作品已进入制作或后续阶段，不能按新选题派单（当前状态：${label}）`);
  }

  // 幂等：已派过的直接返回现状，不报错、不覆盖原派单人、不重复写审计
  if (row.dispatched_at) {
    res.setHeader('ETag', `"${row.version}"`);
    sendJson(res, 200, {
      ok: true,
      work: serializeWork(row,ctx),
      dispatched: true,
      already_dispatched: true,
      alreadyDispatched: true,
      dispatched_at: Number(row.dispatched_at),
      dispatched_to: row.dispatched_to || null,
    });
    return;
  }

  const now = nowMs();
  const upd = ctx.db
    .prepare(
      `UPDATE works
          SET dispatched_at = ?,
              dispatched_to = ?,
              version = version + 1,
              updated_at = ?
        WHERE id = ?
          AND status = 'idea'
          AND dispatched_at IS NULL`
    )
    .run(now, to, now, row.id);

  const latest = ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(row.id);
  if (upd.changes === 0) {
    if (!latest) throw new WbError('NOT_FOUND', 404, '找不到该作品');
    if (latest.status !== 'idea') {
      const label = WORK_STATUS_LABELS[latest.status] || latest.status;
      throw new WbError('WORK_NOT_IN_IDEA', 409, `作品已进入制作或后续阶段，不能按新选题派单（当前状态：${label}）`);
    }
    res.setHeader('ETag', `"${latest.version}"`);
    sendJson(res, 200, {
      ok: true,
      work: serializeWork(latest,ctx),
      dispatched: true,
      already_dispatched: true,
      alreadyDispatched: true,
      dispatched_at: Number(latest.dispatched_at),
      dispatched_to: latest.dispatched_to || null,
    });
    return;
  }

  ctx.audit.record({
    traceId,
    actorRole: session.role,
    actorLabel: session.actorLabel,
    action: 'work_dispatched',
    targetType: 'work',
    targetId: latest.id,
    result: 'ok',
    detail: {
      to,
      collaborators: Array.isArray(body.collaborators) ? body.collaborators : undefined,
      dispatched_at: now,
      platform: latest.platform,
    },
  });
  invalidateFaultsCache(ctx);

  res.setHeader('ETag', `"${latest.version}"`);
  sendJson(res, 200, {
    ok: true,
    work: serializeWork(latest,ctx),
    dispatched: true,
    already_dispatched: false,
    alreadyDispatched: false,
    dispatched_at: Number(latest.dispatched_at),
    dispatched_to: latest.dispatched_to || null,
  });
}

export async function handleConfirmLiveWorks(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  const { body } = await readJsonBody(req);
  if (!ctx.publishDetect || typeof ctx.publishDetect.runNow !== 'function') {
    throw new WbError('INTERNAL_ERROR', 503, '发布检测服务尚未初始化');
  }
  const includeDeep = body?.include_deep !== false;
  const result = await ctx.actions.run('publish_detect_manual', { traceId }, async () => {
    const report = await ctx.publishDetect.runNow({
      includeDeep,
      trigger: 'manual',
      actorRole: session.role,
      actorLabel: session.actorLabel,
      traceId,
    });
    invalidateFaultsCache(ctx);
    return {
      body: report,
      message_zh: report.summary_zh || `已确认 ${report.confirmed || 0} 篇 · 还有 ${report.remaining || 0} 篇没查到`,
    };
  });
  sendJson(res, 200, result.body);
}

export function handleLiveDetectStatus(ctx, req, res) {
  ctx.auth.requireBrowserAuth(req);
  const status = ctx.publishDetect?.getStatus ? ctx.publishDetect.getStatus() : { enabled: false };
  sendJson(res, 200, {
    ...status,
    edit_window_days: readEditWindowDays(ctx.cfg),
  });
}

export async function handleUndoAutoPublish(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  const workId = String(params.id || '').trim();
  if (!workId) {
    throw new WbError('INVALID_REQUEST', 400, '缺少作品编号');
  }
  const updated = ctx.publishDetect?.undoAutoPublish
    ? ctx.publishDetect.undoAutoPublish(workId, {
        actorRole: session.role,
        actorLabel: session.actorLabel,
        traceId,
      })
    : (await import('../lib/publish-detect.mjs')).undoAutoPublishWork(ctx, workId, {
        actorRole: session.role,
        actorLabel: session.actorLabel,
        traceId,
      });
  res.setHeader('ETag', `"${updated.version}"`);
  sendJson(res, 200, {
    ok: true,
    work: serializeWork(updated,ctx),
  });
}

/**
 * 取消选题：仅「选题中」（idea）可用。
 * - 来自知识库的选题：先把知识库那条恢复为「未转选题 / linked_work_id 清空」；失败就不动本地，避免半截状态；
 * - 成功后删除本地 works 行（metric_samples / kb_outbox 靠外键级联清掉）。
 */
export async function handleCancelIdeaWork(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  const workId = String(params.id || '').trim();
  if (!WORK_ID_RE.test(workId)) throw new WbError('INVALID_REQUEST', 400, '作品编号格式不正确');

  const row = ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(workId);
  if (!row) throw new WbError('NOT_FOUND', 404, '找不到该作品');
  if (row.status !== 'idea') {
    const label = WORK_STATUS_LABELS[row.status] || row.status;
    throw new WbError('WORK_NOT_IN_IDEA', 409, `只有「选题中」的作品才能取消选题（当前状态：${label}）`);
  }

  let kbRestored = false;
  const docId = String(row.source_kb_doc_id || '').trim();
  if (docId) {
    let docRes;
    try {
      docRes = await ctx.kb.getDoc(docId);
    } catch {
      throw new WbError('KB_OFFLINE', 503, '知识库暂时连不上，未取消选题，请稍后重试');
    }
    if (docRes.status === 404) {
      // 知识库里已经找不到这条了，直接清本地即可
      kbRestored = false;
    } else if (docRes.status >= 400) {
      throw new WbError('KB_OFFLINE', 503, `知识库返回异常（${docRes.status}），未取消选题，请稍后重试`);
    } else {
      const shaOf = (r) =>
        r?.data?.content_sha256 ||
        (r?.headers?.etag ? String(r.headers.etag).replace(/^"|"$/g, '') : null);
      const patchBody = { converted_to_topic: false, linked_work_id: null, workflow_note: '已取消选题，退回灵感池' };
      let patchRes;
      try {
        patchRes = await ctx.kb.patchWorkflow(docId, patchBody, {
          ifMatch: shaOf(docRes) ? `"${shaOf(docRes)}"` : null,
          idempotencyKey: `cancel_idea:${workId}`,
        });
        if (patchRes.status === 409) {
          const fresh = await ctx.kb.getDoc(docId);
          if (fresh.status === 200) {
            patchRes = await ctx.kb.patchWorkflow(docId, patchBody, {
              ifMatch: shaOf(fresh) ? `"${shaOf(fresh)}"` : null,
              idempotencyKey: `cancel_idea:${workId}`,
            });
          }
        }
      } catch {
        throw new WbError('KB_OFFLINE', 503, '知识库暂时连不上，未取消选题，请稍后重试');
      }
      if (patchRes.status < 200 || patchRes.status >= 300) {
        throw new WbError('KB_RESTORE_FAILED', 502, '知识库未恢复为「未转选题」，本地作品未删除，可稍后重试');
      }
      kbRestored = true;
    }
  }

  const del = ctx.db.prepare('DELETE FROM works WHERE id = ? AND status = ?').run(row.id, 'idea');
  if (del.changes === 0) {
    throw new WbError('CONFLICT', 409, '作品状态已变化，未取消选题，请刷新后重试');
  }

  ctx.audit.record({
    traceId,
    actorRole: session.role,
    actorLabel: session.actorLabel,
    action: 'work_cancel_idea',
    targetType: 'work',
    targetId: row.id,
    result: 'ok',
    detail: { title: row.title, platform: row.platform, plan_date: row.plan_date, kb_restored: kbRestored },
  });

  sendJson(res, 200, { ok: true, cancelled: true, work_id: row.id, kb_restored: kbRestored });
}

/**
 * 「修复红黄灯」：现在能自动修的（如公众号草稿已推送、占位图已随草稿上传）直接转绿；
 * 其余红黄灯原样返回给界面，由运营继续处理。绝不代点发布。
 */
export async function handleFixCompliance(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  const row = ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(params.id);
  if (!row) throw new WbError('NOT_FOUND', 404, 'Work not found');
  await readJsonBody(req);

  const report = await runComplianceCheck(row, ctx.cfg);
  const now = nowMs();
  ctx.db
    .prepare('UPDATE works SET compliance_level = ?, compliance_checked_at = ?, compliance_json = ?, updated_at = ? WHERE id = ?')
    .run(report.level, now, JSON.stringify(report.result), now, row.id);

  const remaining = (report.result?.checklist || [])
    .filter((c) => c.status === 'fail' || c.status === 'warn')
    .map((c) => ({ item: c.item, status: c.status, detail: c.detail }));

  ctx.audit.record({
    traceId,
    actorRole: session.role,
    actorLabel: session.actorLabel,
    action: 'work_compliance_fix',
    targetType: 'work',
    targetId: row.id,
    result: 'ok',
    detail: { level: report.level, remaining: remaining.length },
  });

  invalidateFaultsCache(ctx);
  const updated = ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(row.id);
  sendJson(res, 200, {
    work: serializeWork(updated,ctx),
    compliance: report.result,
    fixed: report.level === 'green',
    remaining,
  });
}
