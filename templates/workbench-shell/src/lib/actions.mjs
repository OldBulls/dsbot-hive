/**
 * 运维动作追踪（通用层）
 *
 * 每次长操作（导入、全量检查、批量重试…）落一条 ops_actions，页面就能显示「正在执行 / 已完成 / 失败」。
 * 中文动作名由调用方通过 labels 注入；未登记的动作显示兜底文案，不会裸露英文 key。
 * 需要互斥的动作名通过 mutexActions 注入，重复触发直接 409。
 */
import { WbError } from '../http/errors.mjs';
import { nowMs } from './time.mjs';
import { ulid } from './ulid.mjs';

const MAX_ACTIONS = 100;

export const DEFAULT_ACTION_LABELS = {
  import: '导入数据',
  check_all: '全量检查',
  outbox_retry_all: '批量重试补发',
  jobs_replay_all: '批量重放任务',
};

export const DEFAULT_MUTEX_ACTIONS = ['import', 'outbox_retry_all', 'check_all', 'jobs_replay_all'];

export class ActionTracker {
  constructor(db = null, { labels = {}, mutexActions = null } = {}) {
    this._db = db;
    this._labels = { ...DEFAULT_ACTION_LABELS, ...labels };
    this._mutex = new Set(mutexActions || DEFAULT_MUTEX_ACTIONS);
    this._items = [];
    this._runningMutex = new Set();
  }

  labelOf(action) {
    return this._labels[action] || '执行运维操作';
  }

  list() {
    if (this._db) {
      try {
        const rows = this._db
          .prepare(
            `SELECT action_id, action, label_zh, platform, target_id, started_at, finished_at, ok, message_zh, trace_id
               FROM ops_actions
              ORDER BY started_at DESC, rowid DESC
              LIMIT ?`
          )
          .all(MAX_ACTIONS);
        return rows.map((r) => ({
          action_id: String(r.action_id),
          action: String(r.action),
          label_zh: String(r.label_zh),
          platform: r.platform == null ? null : String(r.platform),
          target_id: r.target_id == null ? null : String(r.target_id),
          started_at: Number(r.started_at),
          finished_at: r.finished_at == null ? null : Number(r.finished_at),
          ok: r.ok == null ? null : Boolean(r.ok),
          message_zh: String(r.message_zh || ''),
          trace_id: String(r.trace_id || ''),
        }));
      } catch {
        // 表不可用时退回内存缓冲
      }
    }
    return [...this._items].reverse();
  }

  _persistInsert(rec) {
    if (!this._db) return;
    try {
      this._db
        .prepare(
          `INSERT INTO ops_actions(action_id, action, label_zh, platform, target_id, started_at, finished_at, ok, message_zh, trace_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          rec.action_id,
          rec.action,
          rec.label_zh,
          rec.platform,
          rec.target_id,
          rec.started_at,
          rec.finished_at,
          rec.ok == null ? null : rec.ok ? 1 : 0,
          rec.message_zh,
          rec.trace_id
        );
      this._db
        .prepare(
          `DELETE FROM ops_actions
            WHERE action_id NOT IN (
              SELECT action_id FROM ops_actions ORDER BY started_at DESC, rowid DESC LIMIT ?
            )`
        )
        .run(MAX_ACTIONS);
    } catch {
      // 内存兜底，不影响主流程
    }
  }

  _persistUpdate(rec) {
    if (!this._db) return;
    try {
      this._db
        .prepare('UPDATE ops_actions SET finished_at = ?, ok = ?, message_zh = ? WHERE action_id = ?')
        .run(rec.finished_at, rec.ok == null ? null : rec.ok ? 1 : 0, rec.message_zh, rec.action_id);
    } catch {
      // 同上
    }
  }

  async run(action, { platform = null, targetId = null, traceId = '' } = {}, fn) {
    if (this._mutex.has(action)) {
      if (this._runningMutex.has(action)) {
        throw new WbError('ACTION_RUNNING', 409, '同样的操作正在进行，请等它完成');
      }
      this._runningMutex.add(action);
    }

    const rec = {
      action_id: `act_${ulid()}`,
      action,
      label_zh: this.labelOf(action),
      platform: platform || null,
      target_id: targetId || null,
      started_at: nowMs(),
      finished_at: null,
      ok: null,
      message_zh: '正在执行…',
      trace_id: traceId || '',
    };
    this._items.push(rec);
    while (this._items.length > MAX_ACTIONS) this._items.shift();
    this._persistInsert(rec);

    try {
      const result = await fn();
      rec.finished_at = nowMs();
      rec.ok = result?.actionOk !== false;
      rec.message_zh = String(result?.message_zh || '已完成').slice(0, 120);
      this._persistUpdate(rec);
      return result;
    } catch (err) {
      rec.finished_at = nowMs();
      rec.ok = false;
      rec.message_zh = String(err?.message_zh || err?.message || '执行失败').slice(0, 120);
      this._persistUpdate(rec);
      throw err;
    } finally {
      if (this._mutex.has(action)) this._runningMutex.delete(action);
    }
  }
}
