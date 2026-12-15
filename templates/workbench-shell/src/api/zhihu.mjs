import { sendJson, WbError } from '../http/errors.mjs';
import { readJsonBody } from '../http/guard.mjs';
import { nowMs } from '../lib/time.mjs';
import { qaVariants, resolveQaTableName, resolveQaWorkCol, schemaMeta } from '../lib/rules-loader.mjs';

const QA_QID_RE = /^\d{6,25}$/;
const VALID_Q_STATUSES = new Set(['todo', 'drafting', 'draft_ready', 'answered', 'skip']);

export function handleListZhihuQuestions(ctx, req, res, params, url) {
  ctx.auth.requireBrowserAuth(req);
  const pool = url.searchParams.get('pool');
  const status = url.searchParams.get('status');
  const where = [];
  const args = [];
  if (pool) {
    if (pool !== 'main' && pool !== 'backup') {
      throw new WbError('INVALID_REQUEST', 400, 'pool must be main or backup');
    }
    where.push('pool = ?');
    args.push(pool);
  }
  if (status) {
    if (!['todo', 'drafting', 'draft_ready', 'answered', 'skip'].includes(status)) {
      throw new WbError('INVALID_REQUEST', 400, 'Invalid question status filter');
    }
    where.push('status = ?');
    args.push(status);
  }

  const qaTable = resolveQaTableName(ctx.db);
  const meta = schemaMeta();
  const qaCol = resolveQaWorkCol(ctx.db);
  const rawLimit = url.searchParams.get('limit');
  const rawOffset = url.searchParams.get('offset');
  const whereClause = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const totalRow = ctx.db.prepare(`SELECT COUNT(*) AS c FROM ${qaTable}${whereClause}`).get(...args);
  const total = Number(totalRow?.c || 0);

  let sql = `SELECT * FROM ${qaTable}${whereClause} ORDER BY blue_ocean_score DESC, views DESC`;
  const qArgs = [...args];
  if (rawLimit !== null && rawLimit !== '') {
    const limit = Math.max(1, Math.min(200, Math.trunc(Number(rawLimit) || 50)));
    const offset = Math.max(0, Math.trunc(Number(rawOffset || 0)));
    sql += ' LIMIT ? OFFSET ?';
    qArgs.push(limit, offset);
  }
  const questions = ctx.db.prepare(sql).all(...qArgs);

  const qaPlats = qaVariants();
  let qaWorks = [];
  if (qaPlats.length > 0) {
    const ph = qaPlats.map(() => '?').join(', ');
    const legacyAlias = meta.qaWorkCol && meta.qaWorkCol !== qaCol ? `, ${qaCol} AS ${meta.qaWorkCol}` : '';
    qaWorks = ctx.db
      .prepare(
        `SELECT id, platform, title, status, line, url, ${qaCol}${legacyAlias}
           FROM works
          WHERE platform IN (${ph})
          ORDER BY updated_at DESC`
      )
      .all(...qaPlats);
  }

  const out = {
    items: questions,
    qa_works: qaWorks,
    total,
  };
  if (meta.qaWorksKey && meta.qaWorksKey !== 'qa_works') {
    out[meta.qaWorksKey] = qaWorks;
  }
  sendJson(res, 200, out);
}

export async function handlePatchZhihuQuestion(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  const qid = String(params.id || '');
  if (!QA_QID_RE.test(qid)) {
    throw new WbError('INVALID_REQUEST', 400, '题号格式不正确');
  }
  const qaTable = resolveQaTableName(ctx.db);
  const row = ctx.db.prepare(`SELECT * FROM ${qaTable} WHERE question_id = ?`).get(qid);
  if (!row) {
    throw new WbError('NOT_FOUND', 404, '找不到该问答题目');
  }
  const { body } = await readJsonBody(req);
  const status = String(body.status || '');
  if (!VALID_Q_STATUSES.has(status)) {
    throw new WbError('INVALID_REQUEST', 400, '不支持的问答状态');
  }
  const meta = schemaMeta();
  const actionKey = meta.qaAction || 'qa_status';
  const targetType = meta.qaTargetType || 'qa_question';
  const platformKey = meta.qaPlatformKey || 'qa';

  const result = await ctx.actions.run(actionKey, { platform: platformKey, targetId: qid, traceId }, async () => {
    const now = nowMs();
    ctx.db
      .prepare(`UPDATE ${qaTable} SET status = ?, updated_at = ? WHERE question_id = ?`)
      .run(status, now, qid);
    ctx.audit.record({
      traceId,
      actorRole: session.role,
      actorLabel: session.actorLabel,
      action: actionKey,
      targetType,
      targetId: qid,
      result: 'ok',
      detail: { status },
    });
    const updated = ctx.db.prepare(`SELECT * FROM ${qaTable} WHERE question_id = ?`).get(qid);
    return { updated, message_zh: '已更新问答状态' };
  });
  sendJson(res, 200, { question: result.updated });
}
