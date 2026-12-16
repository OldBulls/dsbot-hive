/**
 * 通用定时任务心跳看门狗引擎（src/lib/heartbeats.mjs）
 *
 * 设计要点：
 * - 存储于工作台 SQLite（workbench_kv 表，键前缀 `hb:task:<slug>`），复用 0001_base 既有通用表：
 *   1) 零新增迁移，100% 兼容 1.x / 2.0.x 老库与既有迁移校验链；
 *   2) 借助 WAL + busy_timeout=5000 + BEGIN IMMEDIATE 事务保证多 Bot/CLI/HTTP 并发写安全；
 *   3) CLI、HTTP API、系统健康页、提醒中心共享同一份真实状态，消除文件与库双轨漂移。
 * - 严格通用：不含任何作者私有路径、人名、具体任务 slug 或业务平台字面量；监控名单与阈值完全外置。
 */
import { nowMs } from './time.mjs';

export const HEARTBEAT_KV_PREFIX = 'hb:task:';
export const DEFAULT_HEARTBEAT_THRESHOLD_HOURS = 26;

const SLUG_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const CONTROL_CHAR_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;
const SECRET_PATTERNS = [
  /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g,
  /\b(?:wba|wbr|wbb)_[A-Za-z0-9_-]{12,}\b/g,
  /\bBearer\s+[A-Za-z0-9._-]{12,}\b/gi,
  /\bAKIA[0-9A-Z]{16}\b/g,
];

export const HEARTBEAT_STATE_LABELS_ZH = Object.freeze({
  ok: '运行正常',
  stale: '超时未更新',
  never_reported: '从未上报',
  error: '最近执行异常',
});

export const HEARTBEAT_ALERT_LEVEL_LABELS_ZH = Object.freeze({
  green: '正常',
  orange: '黄牌提醒',
});

function isSqliteBusyError(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    msg.includes('database is locked') ||
    msg.includes('database table is locked') ||
    msg.includes('sqlite_busy') ||
    msg.includes('busy')
  );
}

const SLEEP_BUF = new Int32Array(new SharedArrayBuffer(4));
function sleepSync(ms) {
  Atomics.wait(SLEEP_BUF, 0, 0, Math.max(1, Math.trunc(ms)));
}

export function normalizeHeartbeatSlug(raw) {
  const clean = String(raw || '').trim().toLowerCase();
  if (!clean) {
    throw new Error('心跳任务标识 --slug 不能为空');
  }
  if (clean.includes('..') || clean.includes('/') || clean.includes('\\') || !SLUG_RE.test(clean)) {
    throw new Error(
      `心跳任务标识 "${raw}" 不合法（仅允许 1-64 位字母、数字、点、下划线或连字符，且须以字母或数字开头）`
    );
  }
  return clean;
}

export function sanitizeHeartbeatText(raw, maxLen = 200) {
  if (raw === null || raw === undefined) return '';
  let text = String(raw).replace(CONTROL_CHAR_RE, ' ').replace(/\s+/g, ' ').trim();
  for (const re of SECRET_PATTERNS) {
    text = text.replace(re, '[已脱敏]');
  }
  const chars = Array.from(text);
  if (chars.length > maxLen) {
    return `${chars.slice(0, maxLen).join('')}…`;
  }
  return text;
}

export function normalizeThresholdHours(raw, fallback = DEFAULT_HEARTBEAT_THRESHOLD_HOURS) {
  if (raw === null || raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0 || n > 24 * 90) {
    throw new Error(`心跳超时阈值 "${raw}" 不合法（须为 0 到 2160 之间的正数小时）`);
  }
  return Math.round(n * 100) / 100;
}

export function normalizeHeartbeatStatus(raw) {
  const s = String(raw || 'ok').trim().toLowerCase();
  if (s === 'ok' || s === 'success' || s === 'passed') return 'ok';
  if (s === 'error' || s === 'fail' || s === 'failed') return 'error';
  throw new Error(`心跳状态 "${raw}" 不合法（仅支持 ok 或 error）`);
}

export function formatDurationZh(elapsedMs) {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return '刚刚';
  const totalMin = Math.floor(elapsedMs / 60_000);
  if (totalMin < 1) return '刚刚';
  if (totalMin < 60) return `${totalMin} 分钟`;
  const totalHours = elapsedMs / 3_600_000;
  if (totalHours < 48) {
    const h = Math.floor(totalHours);
    const m = Math.floor((elapsedMs - h * 3_600_000) / 60_000);
    return m > 0 && h < 10 ? `${h} 小时 ${m} 分钟` : `${Number(totalHours.toFixed(1))} 小时`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = Math.round(totalHours - days * 24);
  return remHours > 0 ? `${days} 天 ${remHours} 小时` : `${days} 天`;
}

export function normalizeExpectedTasks(rawList, defaultThresholdHours = DEFAULT_HEARTBEAT_THRESHOLD_HOURS) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seen = new Set();
  for (const item of rawList) {
    if (!item) continue;
    let slugRaw = '';
    let label = '';
    let owner = '';
    let taskId = '';
    let thresholdHours = defaultThresholdHours;
    let enabled = true;

    if (typeof item === 'string') {
      const [sPart, hPart] = item.split(':');
      slugRaw = sPart;
      if (hPart !== undefined && hPart !== '') {
        thresholdHours = normalizeThresholdHours(hPart, defaultThresholdHours);
      }
    } else if (typeof item === 'object') {
      if (item.enabled === false) continue;
      slugRaw = item.slug || item.id || '';
      label = sanitizeHeartbeatText(item.label || item.name || '', 80);
      owner = sanitizeHeartbeatText(item.owner || '', 60);
      taskId = sanitizeHeartbeatText(item.taskId || item.task_id || '', 80);
      thresholdHours = normalizeThresholdHours(
        item.thresholdHours ?? item.threshold_hours,
        defaultThresholdHours
      );
      enabled = item.enabled !== false;
    }

    let slug;
    try {
      slug = normalizeHeartbeatSlug(slugRaw);
    } catch {
      continue;
    }
    if (seen.has(slug)) continue;
    seen.add(slug);
    out.push({ slug, label, owner, task_id: taskId, threshold_hours: thresholdHours, enabled });
  }
  return out;
}

export function collectDisabledHeartbeatSlugs(rawList) {
  const disabled = new Set();
  if (!Array.isArray(rawList)) return disabled;
  for (const item of rawList) {
    if (!item || typeof item !== 'object' || item.enabled !== false) continue;
    try {
      disabled.add(normalizeHeartbeatSlug(item.slug || item.id || ''));
    } catch {
      // ignore invalid slug
    }
  }
  return disabled;
}

export function readHeartbeatConfig(cfg = null) {
  const hb = cfg?.heartbeats && typeof cfg.heartbeats === 'object' ? cfg.heartbeats : {};
  const envHours = process.env.WB_HEARTBEAT_THRESHOLD_HOURS;
  let defaultThresholdHours = DEFAULT_HEARTBEAT_THRESHOLD_HOURS;
  try {
    defaultThresholdHours = normalizeThresholdHours(
      envHours !== undefined && envHours !== ''
        ? envHours
        : hb.defaultThresholdHours ?? hb.default_threshold_hours,
      DEFAULT_HEARTBEAT_THRESHOLD_HOURS
    );
  } catch {
    defaultThresholdHours = DEFAULT_HEARTBEAT_THRESHOLD_HOURS;
  }
  const tasks = normalizeExpectedTasks(hb.tasks, defaultThresholdHours);
  const disabledSlugs = collectDisabledHeartbeatSlugs(hb.tasks);
  return { defaultThresholdHours, tasks, disabledSlugs };
}

function kvKeyOf(slug) {
  return `${HEARTBEAT_KV_PREFIX}${slug}`;
}

export function readHeartbeatRecords(db) {
  if (!db || typeof db.prepare !== 'function') return [];
  const rows = db
    .prepare("SELECT key, value_json, updated_at FROM workbench_kv WHERE key LIKE 'hb:task:%' ORDER BY key ASC")
    .all();
  const out = [];
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.value_json);
      if (!parsed || typeof parsed !== 'object') continue;
      const slug = String(parsed.slug || String(row.key).slice(HEARTBEAT_KV_PREFIX.length)).trim().toLowerCase();
      if (!slug) continue;
      out.push({
        slug,
        label: sanitizeHeartbeatText(parsed.label || '', 80),
        task_id: sanitizeHeartbeatText(parsed.task_id || parsed.taskId || '', 80) || null,
        owner: sanitizeHeartbeatText(parsed.owner || '', 60),
        status: parsed.status === 'error' ? 'error' : 'ok',
        last_ok_at: parsed.last_ok_at ? Number(parsed.last_ok_at) : null,
        last_reported_at: parsed.last_reported_at ? Number(parsed.last_reported_at) : Number(row.updated_at || 0),
        last_error_at: parsed.last_error_at ? Number(parsed.last_error_at) : null,
        last_error_note: sanitizeHeartbeatText(parsed.last_error_note || '', 240),
        note: sanitizeHeartbeatText(parsed.note || '', 240),
        threshold_hours:
          parsed.threshold_hours && Number(parsed.threshold_hours) > 0 ? Number(parsed.threshold_hours) : null,
        consecutive_errors: Number(parsed.consecutive_errors || 0),
        report_count: Number(parsed.report_count || 1),
        last_run_id: parsed.last_run_id ? String(parsed.last_run_id) : null,
        updated_at: Number(parsed.updated_at || row.updated_at || 0),
      });
    } catch {
      // 忽略损坏单条 JSON，避免单行异常影响其他任务看门狗
    }
  }
  return out;
}

/**
 * 并发安全地写入一次定时任务心跳（SQLite BEGIN IMMEDIATE 事务 + 忙重试 + 幂等支持）。
 */
export function markHeartbeat(
  db,
  {
    slug,
    owner = '',
    label = '',
    taskId = '',
    status = 'ok',
    note = '',
    thresholdHours = null,
    runId = '',
    now = nowMs(),
  } = {}
) {
  const normSlug = normalizeHeartbeatSlug(slug);
  const normStatus = normalizeHeartbeatStatus(status);
  const cleanOwner = sanitizeHeartbeatText(owner, 60);
  if (!cleanOwner) {
    throw new Error('心跳责任角色 --owner 不能为空');
  }
  const cleanLabel = sanitizeHeartbeatText(label, 80);
  const cleanTaskId = sanitizeHeartbeatText(taskId, 80);
  const cleanNote = sanitizeHeartbeatText(note, 240);
  const cleanRunId = sanitizeHeartbeatText(runId, 120);
  const normThreshold =
    thresholdHours !== null && thresholdHours !== undefined && thresholdHours !== ''
      ? normalizeThresholdHours(thresholdHours)
      : null;

  const ts = Number.isFinite(Number(now)) && Number(now) > 0 ? Math.trunc(Number(now)) : nowMs();
  const kvKey = kvKeyOf(normSlug);
  const deadline = Date.now() + 8000;
  let attempt = 0;

  while (true) {
    let inTx = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      inTx = true;

      const row = db.prepare('SELECT value_json FROM workbench_kv WHERE key = ?').get(kvKey);
      let prev = null;
      if (row?.value_json) {
        try {
          prev = JSON.parse(row.value_json);
        } catch {
          prev = null;
        }
      }

      if (cleanRunId && prev && prev.last_run_id === cleanRunId && prev.status === normStatus) {
        db.exec('COMMIT');
        inTx = false;
        return {
          ok: true,
          idempotent: true,
          record: prev,
        };
      }

      const prevOkAt = prev?.last_ok_at ? Number(prev.last_ok_at) : null;
      const nextOkAt = normStatus === 'ok' ? ts : prevOkAt;
      const prevErrAt = prev?.last_error_at ? Number(prev.last_error_at) : null;
      const nextErrAt = normStatus === 'error' ? ts : prevErrAt;
      const nextConsecErr = normStatus === 'ok' ? 0 : Number(prev?.consecutive_errors || 0) + 1;

      const record = {
        slug: normSlug,
        label: cleanLabel || sanitizeHeartbeatText(prev?.label || '', 80) || '',
        task_id: cleanTaskId || (prev?.task_id ? String(prev.task_id) : null),
        owner: cleanOwner,
        status: normStatus,
        last_ok_at: nextOkAt,
        last_reported_at: ts,
        last_error_at: nextErrAt,
        last_error_note: normStatus === 'error' ? cleanNote : '',
        note: cleanNote,
        threshold_hours: normThreshold ?? (prev?.threshold_hours ? Number(prev.threshold_hours) : null),
        consecutive_errors: nextConsecErr,
        report_count: Number(prev?.report_count || 0) + 1,
        last_run_id: cleanRunId || null,
        updated_at: ts,
      };

      db.prepare(
        `INSERT INTO workbench_kv(key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
      ).run(kvKey, JSON.stringify(record), ts);

      db.exec('COMMIT');
      inTx = false;
      return {
        ok: true,
        idempotent: false,
        record,
      };
    } catch (err) {
      if (inTx) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore
        }
      }
      if (isSqliteBusyError(err) && Date.now() < deadline) {
        attempt += 1;
        sleepSync(Math.min(80, 10 + attempt * 8) + Math.floor(Math.random() * 12));
        continue;
      }
      throw err;
    }
  }
}

export function removeHeartbeat(db, slug) {
  const normSlug = normalizeHeartbeatSlug(slug);
  const kvKey = kvKeyOf(normSlug);
  const deadline = Date.now() + 8000;
  let attempt = 0;

  while (true) {
    let inTx = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      inTx = true;
      const res = db.prepare('DELETE FROM workbench_kv WHERE key = ?').run(kvKey);
      db.exec('COMMIT');
      inTx = false;
      return { ok: true, slug: normSlug, removed: Number(res.changes || 0) > 0 };
    } catch (err) {
      if (inTx) {
        try {
          db.exec('ROLLBACK');
        } catch {
          // ignore
        }
      }
      if (isSqliteBusyError(err) && Date.now() < deadline) {
        attempt += 1;
        sleepSync(Math.min(80, 10 + attempt * 8) + Math.floor(Math.random() * 12));
        continue;
      }
      throw err;
    }
  }
}

/**
 * 评估全部已配置与已上报定时任务心跳：
 * 严格区分「运行正常」「超时未更新」「从未上报」「最近执行异常」，输出清晰中文告警，不裸露英文枚举。
 */
export function evaluateHeartbeats(
  db,
  cfg = null,
  {
    expectedTasks = null,
    defaultThresholdHours = null,
    slugFilter = '',
    now = nowMs(),
  } = {}
) {
  const cfgHb = readHeartbeatConfig(cfg);
  const baseThreshold =
    defaultThresholdHours !== null && defaultThresholdHours !== undefined && defaultThresholdHours !== ''
      ? normalizeThresholdHours(defaultThresholdHours, cfgHb.defaultThresholdHours)
      : cfgHb.defaultThresholdHours;

  const extraExpected = normalizeExpectedTasks(expectedTasks, baseThreshold);
  const expectedMap = new Map();
  for (const t of cfgHb.tasks) expectedMap.set(t.slug, t);
  const disabledSlugs = new Set(cfgHb.disabledSlugs || []);
  for (const t of extraExpected) {
    expectedMap.set(t.slug, t);
    disabledSlugs.delete(t.slug);
  }

  const recorded = readHeartbeatRecords(db);
  const recordedMap = new Map(recorded.map((r) => [r.slug, r]));

  const allSlugs = new Set([...expectedMap.keys(), ...recordedMap.keys()]);
  const filterSlug = slugFilter ? normalizeHeartbeatSlug(slugFilter) : '';
  const evalNow = Number.isFinite(Number(now)) && Number(now) > 0 ? Number(now) : nowMs();

  const items = [];
  for (const slug of [...allSlugs].sort()) {
    if (disabledSlugs.has(slug)) continue;
    if (filterSlug && slug !== filterSlug) continue;
    const exp = expectedMap.get(slug) || null;
    const rec = recordedMap.get(slug) || null;
    const thresholdHours = exp?.threshold_hours || rec?.threshold_hours || baseThreshold;
    const thresholdMs = thresholdHours * 3_600_000;

    const label = rec?.label || exp?.label || '';
    const displayName = label ? `${label}（${slug}）` : slug;
    const owner = rec?.owner || exp?.owner || '';
    const ownerZh = owner ? `，负责角色：${owner}` : '';
    const taskId = rec?.task_id || exp?.task_id || null;
    const lastOkAt = rec?.last_ok_at ? Number(rec.last_ok_at) : null;
    const lastReportedAt = rec?.last_reported_at ? Number(rec.last_reported_at) : null;

    let state = 'ok';
    let alertLevel = 'green';
    let ageMs = null;
    let ageZh = '从未上报';
    let overdueHours = 0;
    let messageZh = '';

    if (!rec || (lastOkAt === null && rec.status !== 'error')) {
      state = 'never_reported';
      alertLevel = 'orange';
      messageZh = `定时任务「${displayName}」从未上报成功心跳${ownerZh}，请确认定时任务已启用并完成首次跑通`;
    } else if (rec.status === 'error') {
      state = 'error';
      alertLevel = 'orange';
      if (lastOkAt !== null) {
        ageMs = Math.max(0, evalNow - lastOkAt);
        ageZh = `${formatDurationZh(ageMs)}前`;
        if (ageMs > thresholdMs) {
          overdueHours = Number(((ageMs - thresholdMs) / 3_600_000).toFixed(1));
        }
      }
      const errDetail = rec.last_error_note || rec.note;
      const errPart = errDetail ? `：${errDetail}` : '';
      const okPart = lastOkAt !== null ? `（上次成功在 ${ageZh}）` : '（尚无历史成功记录）';
      messageZh = `定时任务「${displayName}」最近一次执行上报异常${errPart}${okPart}${ownerZh}`;
    } else {
      ageMs = Math.max(0, evalNow - lastOkAt);
      ageZh = `${formatDurationZh(ageMs)}前`;
      if (ageMs > thresholdMs) {
        state = 'stale';
        alertLevel = 'orange';
        overdueHours = Number(((ageMs - thresholdMs) / 3_600_000).toFixed(1));
        messageZh = `定时任务「${displayName}」超过 ${thresholdHours} 小时未更新心跳（距上次成功已过 ${formatDurationZh(ageMs)}）${ownerZh}`;
      } else {
        state = 'ok';
        alertLevel = 'green';
        messageZh = `定时任务「${displayName}」运行正常（${ageZh}更新，阈值 ${thresholdHours} 小时）`;
      }
    }

    items.push({
      slug,
      label: label || slug,
      display_name: displayName,
      task_id: taskId,
      owner,
      configured: Boolean(exp),
      reported: Boolean(rec),
      status: rec?.status || 'never_reported',
      state,
      state_zh: HEARTBEAT_STATE_LABELS_ZH[state] || '状态待核查',
      alert_level: alertLevel,
      alert_level_zh: HEARTBEAT_ALERT_LEVEL_LABELS_ZH[alertLevel] || '黄牌提醒',
      threshold_hours: thresholdHours,
      last_ok_at: lastOkAt,
      last_reported_at: lastReportedAt,
      last_error_at: rec?.last_error_at || null,
      age_ms: ageMs,
      age_zh: ageZh,
      overdue_hours: overdueHours,
      consecutive_errors: Number(rec?.consecutive_errors || 0),
      report_count: Number(rec?.report_count || 0),
      note: rec?.note || '',
      message_zh: messageZh,
    });
  }

  // 告警项排前（超时/异常/从未上报优先展示）
  const orderWeight = { error: 0, stale: 1, never_reported: 2, ok: 3 };
  items.sort((a, b) => (orderWeight[a.state] ?? 9) - (orderWeight[b.state] ?? 9) || a.slug.localeCompare(b.slug));

  const counts = {
    total: items.length,
    ok: items.filter((i) => i.state === 'ok').length,
    stale: items.filter((i) => i.state === 'stale').length,
    never_reported: items.filter((i) => i.state === 'never_reported').length,
    error: items.filter((i) => i.state === 'error').length,
  };
  const alertCount = counts.stale + counts.never_reported + counts.error;
  const lamp = alertCount > 0 ? 'orange' : 'green';
  const lampText =
    counts.total === 0
      ? '尚未登记监控任务'
      : alertCount > 0
        ? `${alertCount} 项定时任务待排查`
        : `全部 ${counts.ok} 项定时任务正常`;

  return {
    ok: alertCount === 0,
    checked_at: evalNow,
    default_threshold_hours: baseThreshold,
    disabled_count: disabledSlugs.size,
    lamp,
    lamp_text: lampText,
    alert_count: alertCount,
    counts,
    alerts: items.filter((i) => i.alert_level !== 'green'),
    items,
  };
}
