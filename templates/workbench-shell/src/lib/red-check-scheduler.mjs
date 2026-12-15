import { WbError } from '../http/errors.mjs';
import { nowMs } from './time.mjs';
import { runComplianceCheck } from '../rules/engine.mjs';
import { ulid } from './ulid.mjs';

const KV_KEY = 'red_check_schedule';
const HHMM_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const DEFAULT_TIMES = ['09:00', '18:00'];

export function isDefaultSyncedSchedule(enabled, times) {
  return Boolean(enabled) && Array.isArray(times) && times.length === 2 && times[0] === '09:00' && times[1] === '18:00';
}

export function validateRedCheckScheduleInput(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new WbError('INVALID_REQUEST', 400, '巡检时间配置必须是对象');
  }
  if (typeof raw.enabled !== 'boolean') {
    throw new WbError('INVALID_REQUEST', 400, '启停状态必须是布尔值');
  }
  if (!Array.isArray(raw.times)) {
    throw new WbError('INVALID_REQUEST', 400, '巡检时间列表格式不正确');
  }
  const cleaned = [];
  const seen = new Set();
  for (const item of raw.times) {
    const s = String(item || '').trim();
    if (!HHMM_RE.test(s)) {
      throw new WbError('INVALID_REQUEST', 400, '每个时间点需为 HH:MM 格式（如 09:00、18:00）');
    }
    if (!seen.has(s)) {
      seen.add(s);
      cleaned.push(s);
    }
  }
  cleaned.sort();
  if (cleaned.length < 1 || cleaned.length > 4) {
    throw new WbError('INVALID_REQUEST', 400, '请配置 1 到 4 个不重复的巡检时间点');
  }
  return { enabled: raw.enabled, times: cleaned };
}

export function readRedCheckSchedule(db) {
  let stored = null;
  try {
    const row = db.prepare('SELECT value_json, updated_at FROM workbench_kv WHERE key = ?').get(KV_KEY);
    if (row && row.value_json) {
      stored = JSON.parse(String(row.value_json));
    }
  } catch {
    stored = null;
  }
  const enabled = typeof stored?.enabled === 'boolean' ? stored.enabled : true;
  const times =
    Array.isArray(stored?.times) && stored.times.length > 0 && stored.times.every((t) => HHMM_RE.test(String(t)))
      ? [...new Set(stored.times.map((t) => String(t)))].sort().slice(0, 4)
      : [...DEFAULT_TIMES];
  const lastRunAt = typeof stored?.last_run_at === 'number' ? stored.last_run_at : null;
  const lastRunSlot = typeof stored?.last_run_slot === 'string' ? stored.last_run_slot : null;
  return {
    enabled,
    times,
    last_run_at: lastRunAt,
    last_run_slot: lastRunSlot,
    default_synced: isDefaultSyncedSchedule(enabled, times),
  };
}

export function writeRedCheckSchedule(db, nextState) {
  const now = nowMs();
  const payload = {
    enabled: Boolean(nextState.enabled),
    times: [...nextState.times],
    last_run_at: typeof nextState.last_run_at === 'number' ? nextState.last_run_at : null,
    last_run_slot: typeof nextState.last_run_slot === 'string' ? nextState.last_run_slot : null,
  };
  db.prepare(
    `INSERT INTO workbench_kv(key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).run(KV_KEY, JSON.stringify(payload), now);
  return {
    ...payload,
    default_synced: isDefaultSyncedSchedule(payload.enabled, payload.times),
  };
}

export function getShanghaiDateTimeParts(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = {};
  for (const p of fmt.formatToParts(date)) {
    parts[p.type] = p.value;
  }
  const hh = parts.hour === '24' ? '00' : parts.hour;
  const hhmm = `${hh}:${parts.minute}`;
  const slot = `${parts.year}-${parts.month}-${parts.day} ${hhmm}`;
  return { hhmm, slot };
}

export async function runPendingComplianceRecheck(ctx, { trigger = 'schedule', traceId = '' } = {}) {
  const rows = ctx.db
    .prepare(
      `SELECT * FROM works
        WHERE status IN ('idea', 'drafting', 'ready', 'awaiting_publish', 'scheduled')
          AND review_archived = 0
        ORDER BY updated_at DESC`
    )
    .all();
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
    if (report.level === 'red') counts.red += 1;
    else if (report.level === 'yellow') counts.yellow += 1;
    else counts.green += 1;
  }
  ctx._faultsCache = null;
  ctx._faultsCacheAt = 0;
  ctx.dataVersion?.bump(['overview', 'works', 'ops']);
  ctx.audit?.record({
    traceId: traceId || ulid(),
    actorRole: 'system',
    actorLabel: trigger === 'schedule' ? 'red-check-scheduler' : 'system',
    action: 'red_check_auto',
    targetType: 'work',
    targetId: null,
    result: 'ok',
    detail: counts,
  });
  return counts;
}

export class RedCheckScheduler {
  constructor(ctx) {
    this._ctx = ctx;
    this._timer = null;
    this._running = false;
  }

  start(intervalMs = 30000) {
    if (this._timer) return;
    this._timer = setInterval(() => {
      this.tick().catch((err) => {
        this._ctx.logger?.warn('red check scheduler tick failed', { err: String(err?.message || err) });
      });
    }, intervalMs);
    this._timer.unref?.();
  }

  stop() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  async tick(nowDate = new Date()) {
    if (this._running) return false;
    const sched = readRedCheckSchedule(this._ctx.db);
    if (!sched.enabled) return false;
    const { hhmm, slot } = getShanghaiDateTimeParts(nowDate);
    if (!sched.times.includes(hhmm) || sched.last_run_slot === slot) {
      return false;
    }
    this._running = true;
    const runAt = nowMs();
    try {
      writeRedCheckSchedule(this._ctx.db, {
        ...sched,
        last_run_at: runAt,
        last_run_slot: slot,
      });
      await this._ctx.actions.run('red_check_auto', { targetId: hhmm, traceId: ulid() }, async () => {
        const counts = await runPendingComplianceRecheck(this._ctx, { trigger: 'schedule' });
        return {
          body: counts,
          message_zh: `定时复检待发作品 ${counts.total} 篇：红灯 ${counts.red}，黄灯 ${counts.yellow}，绿灯 ${counts.green}`,
        };
      });
      return true;
    } finally {
      this._running = false;
    }
  }
}
