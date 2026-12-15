import { sendJson, WbError } from '../http/errors.mjs';
import { readJsonBody } from '../http/guard.mjs';
import { nowMs } from '../lib/time.mjs';
import { ulid } from '../lib/ulid.mjs';
import { lintSuggestedReply } from '../rules/engine.mjs';
import { schemaMeta } from '../lib/rules-loader.mjs';
import { redactContactForReadonly, VALID_PLATFORMS } from './works.mjs';

const VALID_LEAD_STATUSES = new Set(['new', 'copied', 'replied', 'converted', 'ignored', 'escalated']);
const VALID_LEAD_KINDS = new Set(['comment', 'dm', 'mention']);
const VALID_LEAD_INTENTS = new Set(['traffic_cost', 'anti_piracy', 'ai_reading', 'keyword', 'other']);

export function serializeLead(row, role) {
  let lint = {};
  try {
    lint = JSON.parse(row.reply_lint_json || '{}');
  } catch {
    lint = {};
  }
  return {
    id: row.id,
    ext_key: row.ext_key,
    work_id: row.work_id,
    platform: row.platform,
    kind: row.kind,
    author_display: row.author_display,
    content: role === 'readonly' ? redactContactForReadonly(row.content) : row.content,
    intent: row.intent,
    intent_score: row.intent_score,
    suggested_reply: row.suggested_reply,
    reply_ok: Number(row.reply_ok) === 1,
    reply_issues: Array.isArray(lint.blocking_issues) ? lint.blocking_issues : [],
    status: row.status,
    captured_at: row.captured_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function handleListLeads(ctx, req, res, params, url) {
  const session = ctx.auth.requireBrowserAuth(req);
  const status = url.searchParams.get('status');
  const platform = url.searchParams.get('platform');
  const where = [];
  const args = [];
  if (status) {
    if (!VALID_LEAD_STATUSES.has(status)) {
      throw new WbError('INVALID_REQUEST', 400, 'Invalid lead status filter');
    }
    where.push('status = ?');
    args.push(status);
  }
  if (platform) {
    where.push('platform = ?');
    args.push(platform);
  }
  const rawLimit = url.searchParams.get('limit');
  const rawOffset = url.searchParams.get('offset');
  const limit = rawLimit !== null && rawLimit !== '' ? Math.max(1, Math.min(200, Math.trunc(Number(rawLimit) || 50))) : 200;
  const offset = Math.max(0, Math.trunc(Number(rawOffset || 0)));
  const whereClause = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const totalRow = ctx.db.prepare(`SELECT COUNT(*) AS c FROM leads${whereClause}`).get(...args);
  const total = Number(totalRow?.c || 0);
  const sql = `SELECT * FROM leads${whereClause} ORDER BY intent_score DESC, captured_at DESC LIMIT ? OFFSET ?`;
  const rows = ctx.db.prepare(sql).all(...args, limit, offset);
  sendJson(res, 200, {
    items: rows.map((r) => serializeLead(r, session.role)),
    total,
    limit,
    offset,
  });
}

export async function handlePatchLead(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  const row = ctx.db.prepare('SELECT * FROM leads WHERE id = ?').get(params.id);
  if (!row) {
    throw new WbError('NOT_FOUND', 404, 'Lead not found');
  }
  const { body } = await readJsonBody(req);
  const status = String(body.status || '');
  if (!VALID_LEAD_STATUSES.has(status)) {
    throw new WbError('INVALID_REQUEST', 400, 'Invalid lead status');
  }
  const now = nowMs();
  ctx.db.prepare('UPDATE leads SET status = ?, updated_at = ? WHERE id = ?').run(status, now, row.id);
  const updated = ctx.db.prepare('SELECT * FROM leads WHERE id = ?').get(row.id);
  ctx.audit.record({
    traceId,
    actorRole: session.role,
    actorLabel: session.actorLabel,
    action: 'lead_patch',
    targetType: 'lead',
    targetId: row.id,
    result: 'ok',
    detail: { status },
  });
  sendJson(res, 200, { lead: serializeLead(updated, session.role) });
}

export async function handleCreateLead(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  const { body } = await readJsonBody(req);
  const platform = String(body.platform || schemaMeta().defaultLeadVariant || [...VALID_PLATFORMS][0] || '');
  if (!VALID_PLATFORMS.has(platform)) {
    throw new WbError('INVALID_REQUEST', 400, '不支持的平台');
  }
  const kind = String(body.kind || 'comment');
  if (!VALID_LEAD_KINDS.has(kind)) {
    throw new WbError('INVALID_REQUEST', 400, '不支持的线索类型');
  }
  const authorDisplay = String(body.author_display || '').trim().slice(0, 64);
  if (!authorDisplay) {
    throw new WbError('INVALID_REQUEST', 400, '请填写用户昵称');
  }
  const content = String(body.content || '').trim();
  if (!content || content.length > 2000) {
    throw new WbError('INVALID_REQUEST', 400, '评论/私信原文长度须在 1 到 2000 字之间');
  }
  const intent = String(body.intent || 'other');
  if (!VALID_LEAD_INTENTS.has(intent)) {
    throw new WbError('INVALID_REQUEST', 400, '不支持的意向分类');
  }
  const intentScore = Math.max(0, Math.min(100, Math.trunc(Number(body.intent_score ?? 80))));
  const suggestedReply = String(body.suggested_reply || '').trim();
  if (!suggestedReply || suggestedReply.length > 500) {
    throw new WbError('INVALID_REQUEST', 400, '建议回复长度须在 1 到 500 字之间');
  }
  const workId = body.work_id ? String(body.work_id).trim() : null;

  const lint = lintSuggestedReply(suggestedReply, platform);
  const result = await ctx.actions.run('lead_add', { platform, traceId }, async () => {
    const id = `ld_${ulid()}`;
    const extKey = `manual:${ulid()}`;
    const now = nowMs();
    ctx.db
      .prepare(
        `INSERT INTO leads(
          id, ext_key, work_id, platform, kind, author_display, content, intent, intent_score,
          suggested_reply, reply_lint_json, reply_ok, status, captured_at, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?, ?, ?, ?)`
      )
      .run(
        id,
        extKey,
        workId,
        platform,
        kind,
        authorDisplay,
        content,
        intent,
        intentScore,
        suggestedReply,
        JSON.stringify(lint),
        lint.ok ? 1 : 0,
        now,
        session.actorLabel || 'admin',
        now,
        now
      );
    ctx.audit.record({
      traceId,
      actorRole: session.role,
      actorLabel: session.actorLabel,
      action: 'lead_add',
      targetType: 'lead',
      targetId: id,
      result: 'ok',
      detail: { platform, reply_ok: lint.ok },
    });
    const row = ctx.db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
    return { row, message_zh: lint.ok ? '已新增线索并通过回复红线检查' : '已新增线索（回复含红线提醒）' };
  });
  sendJson(res, 201, { lead: serializeLead(result.row, session.role) });
}
