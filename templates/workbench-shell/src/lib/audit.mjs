/**
 * 审计日志（通用层）
 *
 * 每条记录落 audit_logs 表；键名命中 key/token/cookie/secret/password 的字段直接丢弃，
 * 字符串值统一过一遍脱敏，避免把令牌写进库。
 */
import { nowMs } from './time.mjs';
import { redactText } from './log.mjs';

const SECRET_KEY_RE = /(key|token|cookie|secret|password)/i;

export function sanitizeDetail(obj) {
  if (!obj || typeof obj !== 'object') return {};
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SECRET_KEY_RE.test(k)) continue;
    if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = sanitizeDetail(v);
    else if (typeof v === 'string') out[k] = redactText(v);
    else out[k] = v;
  }
  return out;
}

export class AuditLogger {
  constructor(db, fileLogger = null) {
    this.db = db;
    this.fileLogger = fileLogger;
  }

  record({
    traceId,
    actorRole = 'anonymous',
    actorLabel = 'anonymous',
    action,
    targetType = null,
    targetId = null,
    result = 'ok',
    code = null,
    detail = {},
  }) {
    const ts = nowMs();
    const safeDetail = sanitizeDetail(detail);
    this.db
      .prepare(
        `INSERT INTO audit_logs(ts, trace_id, actor_role, actor_label, action, target_type, target_id, result, code, detail_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(ts, traceId, actorRole, actorLabel, action, targetType, targetId, result, code, JSON.stringify(safeDetail));
    if (this.fileLogger) {
      this.fileLogger.info('audit', {
        trace_id: traceId,
        actor_role: actorRole,
        actor_label: actorLabel,
        action,
        target_type: targetType,
        target_id: targetId,
        result,
        code,
        detail: safeDetail,
      });
    }
  }

  recent(limit = 50) {
    return this.db
      .prepare('SELECT * FROM audit_logs ORDER BY ts DESC, id DESC LIMIT ?')
      .all(Math.max(1, Math.min(200, Number(limit) || 50)))
      .map((r) => ({
        id: Number(r.id),
        ts: Number(r.ts),
        trace_id: String(r.trace_id),
        actor_role: String(r.actor_role),
        actor_label: String(r.actor_label),
        action: String(r.action),
        result: String(r.result),
        code: r.code == null ? null : String(r.code),
      }));
  }
}
