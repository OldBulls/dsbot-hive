/**
 * 自动化只读接口（无任何写操作按钮的对端）
 *
 * GET /api/automation/summary  → 面板数据：下次 tick、上次各阶段计数、补发队列、最近 5 次执行
 * 数据来自 workbench_kv 与 ops_actions，不新增表、不允许写入。
 */
import { sendJson, WbError } from '../http/errors.mjs';

function recentRuns(ctx, limit = 5) {
  try {
    const rows = ctx.db
      .prepare(
        `SELECT action_id, started_at, finished_at, ok, message_zh, trace_id
           FROM ops_actions
          WHERE action = 'automation_tick'
          ORDER BY started_at DESC, rowid DESC
          LIMIT ?`
      )
      .all(Math.max(1, Math.min(20, limit)));
    return rows.map((r) => ({
      actionId: String(r.action_id),
      startedAt: Number(r.started_at),
      finishedAt: r.finished_at == null ? null : Number(r.finished_at),
      ok: r.ok == null ? null : Boolean(r.ok),
      message: String(r.message_zh || ''),
      traceId: String(r.trace_id || ''),
    }));
  } catch {
    return [];
  }
}

function handleSummary(ctx, req, res) {
  if (!ctx.automation) throw new WbError('NOT_ENABLED', 503, '自动化未启用');
  sendJson(res, 200, { ok: true, summary: ctx.automation.summary(recentRuns(ctx, 5)) });
}

export const automationRoutes = [
  { method: 'GET', pattern: '/api/automation/summary', handler: handleSummary },
];
