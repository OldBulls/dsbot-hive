import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { todayShanghai } from './time.mjs';

const SLEEP_ARRAY = new Int32Array(new SharedArrayBuffer(4));

function sleepSync(ms) {
  const wait = Math.max(1, Math.trunc(ms));
  Atomics.wait(SLEEP_ARRAY, 0, 0, wait);
}

export function isSqliteUsagePath(usagePath) {
  const lower = String(usagePath || '').trim().toLowerCase();
  return lower.endsWith('.sqlite') || lower.endsWith('.db') || lower.endsWith('.sqlite3');
}

function openCoverUsageSqlite(sqlitePath) {
  const absPath = path.resolve(sqlitePath);
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  const db = new DatabaseSync(absPath);
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS cover_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      platform TEXT NOT NULL,
      spec_key TEXT NOT NULL DEFAULT '',
      variant TEXT NOT NULL DEFAULT '',
      template_id TEXT,
      mood TEXT,
      tier TEXT NOT NULL DEFAULT 'routine',
      mode TEXT NOT NULL DEFAULT 'template',
      needs_visual_review INTEGER NOT NULL DEFAULT 0,
      date TEXT NOT NULL,
      work_id TEXT,
      title TEXT,
      recorded_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_cover_usage_platform_date ON cover_usage(platform, date, id);
    CREATE INDEX IF NOT EXISTS idx_cover_usage_work ON cover_usage(platform, work_id);
  `);
  if (process.platform !== 'win32' && fs.existsSync(absPath)) {
    try {
      fs.chmodSync(absPath, 0o600);
    } catch {
      // ignore chmod failure on read-only or special filesystems
    }
  }
  return db;
}

function rowToRecord(row) {
  return {
    platform: row.platform,
    spec_key: row.spec_key || '',
    variant: row.variant || '',
    template_id: row.template_id || null,
    mood: row.mood || null,
    tier: row.tier || 'routine',
    mode: row.mode || (row.tier === 'flagship' ? 'flagship-custom' : 'template'),
    needs_visual_review: Boolean(row.needs_visual_review),
    date: row.date,
    work_id: row.work_id || null,
    title: row.title || null,
    recorded_at: row.recorded_at,
  };
}

function isSqliteBusyError(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    msg.includes('database is locked') ||
    msg.includes('database table is locked') ||
    msg.includes('sqlite_busy') ||
    msg.includes('busy')
  );
}

function withJsonFileLock(jsonPath, fn, { timeoutMs = 8000, staleMs = 15000 } = {}) {
  const absPath = path.resolve(jsonPath);
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  const lockPath = `${absPath}.lock`;
  const deadline = Date.now() + timeoutMs;
  let fd = null;
  let attempt = 0;

  while (fd === null) {
    try {
      fd = fs.openSync(lockPath, 'wx', 0o600);
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, ts: Date.now() }), 'utf8');
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
      // 检查陈旧锁文件（如进程异常退出遗留）
      try {
        const st = fs.statSync(lockPath);
        if (Date.now() - st.mtimeMs > staleMs) {
          fs.unlinkSync(lockPath);
          continue;
        }
      } catch {
        // 锁可能已被释放，继续重试
        continue;
      }
      if (Date.now() >= deadline) {
        throw new Error(`获取封面使用记录文件锁超时（${lockPath}），请检查是否有并发进程卡死`);
      }
      attempt += 1;
      const backoff = Math.min(60, 8 + attempt * 4) + Math.floor(Math.random() * 10);
      sleepSync(backoff);
    }
  }

  try {
    return fn();
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      // ignore
    }
    try {
      fs.unlinkSync(lockPath);
    } catch {
      // ignore
    }
  }
}

function normalizeLegacyRecordEntry(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const tplId = item.template_id ?? item.templateId ?? item.template ?? item.style_id ?? item.styleId ?? item.style ?? null;
  const rawDate = item.date ?? item.used_date ?? item.usedDate ?? '';
  const rawAt = item.recorded_at ?? item.recordedAt ?? item.used_at ?? item.usedAt ?? item.createdAt ?? '';
  let date = String(rawDate || '').trim();
  if (!date && rawAt) {
    const parsed = Date.parse(String(rawAt));
    if (!Number.isNaN(parsed)) date = todayShanghai(parsed);
  }
  return normalizeRecordForStore({
    ...item,
    platform: item.platform ?? item.platformFamily ?? '',
    template_id: tplId,
    mood: item.mood ?? item.tone ?? null,
    work_id: item.work_id ?? item.workId ?? null,
    date,
    recorded_at: rawAt || new Date().toISOString(),
  });
}

function readJsonUsageRaw(usagePath) {
  if (!fs.existsSync(usagePath)) {
    return { version: 2, records: [] };
  }
  let data;
  try {
    const rawText = fs.readFileSync(usagePath, 'utf8').replace(/^\uFEFF/, '');
    data = JSON.parse(rawText);
  } catch (err) {
    throw new Error(`使用记录文件 JSON 损坏（${usagePath}）：${err.message}，请修复后再试，已中止以免覆盖历史`);
  }
  if (Array.isArray(data)) {
    return {
      version: 2,
      records: data.map(normalizeLegacyRecordEntry).filter(Boolean),
    };
  }
  if (!data || typeof data !== 'object') {
    throw new Error(`使用记录文件结构无效（缺少 records 数组）：${usagePath}`);
  }
  if (Array.isArray(data.records)) {
    return data;
  }
  // 兼容旧分册 usage-log.json 常见键名（entries / history / logs / items）或空对象 {}
  for (const legacyKey of ['entries', 'history', 'logs', 'items']) {
    if (Array.isArray(data[legacyKey])) {
      return {
        ...data,
        version: Number(data.version || 2),
        records: data[legacyKey].map(normalizeLegacyRecordEntry).filter(Boolean),
      };
    }
  }
  if (Object.keys(data).length === 0) {
    return { version: 2, records: [] };
  }
  throw new Error(`使用记录文件结构无效（缺少 records 数组）：${usagePath}`);
}

function writeJsonUsageAtomic(usagePath, usageObj) {
  const absPath = path.resolve(usagePath);
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  const tmpPath = `${absPath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const payload = `${JSON.stringify(usageObj, null, 2)}\n`;
  fs.writeFileSync(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });

  let lastErr = null;
  for (let i = 0; i < 6; i += 1) {
    try {
      fs.renameSync(tmpPath, absPath);
      return;
    } catch (err) {
      lastErr = err;
      if (err?.code === 'EPERM' || err?.code === 'EBUSY' || err?.code === 'EACCES') {
        sleepSync(15 * (i + 1));
        continue;
      }
      break;
    }
  }
  try {
    fs.unlinkSync(tmpPath);
  } catch {
    // ignore
  }
  throw lastErr;
}

function normalizeRecordForStore(input) {
  const tier = String(input.tier || 'routine').trim().toLowerCase() === 'flagship' ? 'flagship' : 'routine';
  return {
    platform: String(input.platform || '').trim(),
    spec_key: String(input.spec_key || '').trim(),
    variant: String(input.variant || '').trim(),
    template_id: input.template_id ? String(input.template_id).trim() : null,
    mood: input.mood ? String(input.mood).trim() : null,
    tier,
    mode: String(input.mode || (tier === 'flagship' ? 'flagship-custom' : 'template')).trim(),
    needs_visual_review: Boolean(input.needs_visual_review),
    date: String(input.date || '').trim(),
    work_id: input.work_id ? String(input.work_id).trim() : null,
    title: input.title ? String(input.title).trim() : null,
    recorded_at: String(input.recorded_at || new Date().toISOString()),
  };
}

function isSameRecord(existing, candidate) {
  const exSpec = existing.spec_key || '';
  const caSpec = candidate.spec_key || '';
  if (candidate.work_id) {
    if (exSpec && caSpec) {
      return existing.spec_key === candidate.spec_key && existing.work_id === candidate.work_id;
    }
    return existing.platform === candidate.platform && existing.work_id === candidate.work_id;
  }
  return (
    existing.platform === candidate.platform &&
    exSpec === caSpec &&
    (existing.template_id || null) === (candidate.template_id || null) &&
    (existing.tier || 'routine') === (candidate.tier || 'routine') &&
    existing.date === candidate.date &&
    (existing.title || '') === (candidate.title || '')
  );
}

/**
 * 读取全部封面使用记录（自动识别 SQLite 或 JSON 后端）。
 */
export function loadCoverUsage(usagePath) {
  if (!usagePath) {
    return { version: 2, backend: 'memory', records: [] };
  }
  if (isSqliteUsagePath(usagePath)) {
    if (!fs.existsSync(usagePath)) {
      return { version: 2, backend: 'sqlite', records: [] };
    }
    const db = openCoverUsageSqlite(usagePath);
    try {
      const rows = db
        .prepare('SELECT * FROM cover_usage ORDER BY date ASC, recorded_at ASC, id ASC')
        .all();
      return {
        version: 2,
        backend: 'sqlite',
        records: rows.map(rowToRecord),
      };
    } finally {
      db.close();
    }
  }

  const data = readJsonUsageRaw(usagePath);
  return {
    version: data.version || 1,
    backend: 'json',
    records: data.records.map((r) => ({
      ...r,
      tier: r.tier || (r.mode === 'flagship-custom' || r.mode === 'custom-visual' ? 'flagship' : 'routine'),
      mode: r.mode || (r.template_id ? 'template' : 'flagship-custom'),
      spec_key: r.spec_key || '',
      variant: r.variant || '',
      needs_visual_review: Boolean(r.needs_visual_review),
    })),
  };
}

/**
 * 并发安全地写入一条封面使用记录（SQLite BEGIN IMMEDIATE 事务 / JSON 独占文件锁 + 原子替换）。
 * 内置幂等防重：相同 work_id（同平台/规格）或同日同平台同模板同标题不重复写。
 */
export function appendCoverUsageRecord(usagePath, rawRecord) {
  const candidate = normalizeRecordForStore(rawRecord);
  if (!candidate.platform) {
    throw new Error('记录缺少 platform 字段');
  }
  if (!candidate.date) {
    throw new Error('记录缺少 date 字段');
  }

  if (isSqliteUsagePath(usagePath)) {
    const deadline = Date.now() + 8000;
    let attempt = 0;
    while (true) {
      let db = null;
      let inTx = false;
      try {
        db = openCoverUsageSqlite(usagePath);
        db.exec('BEGIN IMMEDIATE');
        inTx = true;

        let dupRow = null;
        if (candidate.work_id) {
          dupRow = candidate.spec_key
            ? db
                .prepare(
                  `SELECT * FROM cover_usage
                   WHERE work_id = ? AND (spec_key = ? OR (spec_key = '' AND platform = ?))
                   LIMIT 1`
                )
                .get(candidate.work_id, candidate.spec_key, candidate.platform)
            : db
                .prepare('SELECT * FROM cover_usage WHERE platform = ? AND work_id = ? LIMIT 1')
                .get(candidate.platform, candidate.work_id);
        } else {
          dupRow = db
            .prepare(
              `SELECT * FROM cover_usage
               WHERE platform = ? AND spec_key = ? AND COALESCE(template_id, '') = ?
                 AND tier = ? AND date = ? AND COALESCE(title, '') = ?
               LIMIT 1`
            )
            .get(
              candidate.platform,
              candidate.spec_key,
              candidate.template_id || '',
              candidate.tier,
              candidate.date,
              candidate.title || ''
            );
        }

        if (dupRow) {
          const total = db.prepare('SELECT COUNT(*) AS c FROM cover_usage').get().c;
          db.exec('COMMIT');
          inTx = false;
          return {
            ok: true,
            backend: 'sqlite',
            recorded: false,
            duplicate: true,
            message: '已存在相同选用记录（幂等跳过，未重复写入）',
            record: rowToRecord(dupRow),
            total_records: Number(total),
          };
        }

        db.prepare(
          `INSERT INTO cover_usage (
            platform, spec_key, variant, template_id, mood, tier, mode,
            needs_visual_review, date, work_id, title, recorded_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          candidate.platform,
          candidate.spec_key,
          candidate.variant,
          candidate.template_id,
          candidate.mood,
          candidate.tier,
          candidate.mode,
          candidate.needs_visual_review ? 1 : 0,
          candidate.date,
          candidate.work_id,
          candidate.title,
          candidate.recorded_at
        );

        const total = db.prepare('SELECT COUNT(*) AS c FROM cover_usage').get().c;
        db.exec('COMMIT');
        inTx = false;
        return {
          ok: true,
          backend: 'sqlite',
          recorded: true,
          duplicate: false,
          message:
            candidate.tier === 'flagship'
              ? '已写入旗舰档（flagship）封面记录（供 90/10 比例复盘统计）'
              : '已写入模板选用记录',
          record: candidate,
          total_records: Number(total),
        };
      } catch (err) {
        if (inTx && db) {
          try {
            db.exec('ROLLBACK');
          } catch {
            // ignore rollback error
          }
        }
        if (isSqliteBusyError(err) && Date.now() < deadline) {
          attempt += 1;
          sleepSync(Math.min(80, 10 + attempt * 8) + Math.floor(Math.random() * 12));
          continue;
        }
        throw err;
      } finally {
        if (db) {
          try {
            db.close();
          } catch {
            // ignore
          }
        }
      }
    }
  }

  return withJsonFileLock(usagePath, () => {
    const usage = readJsonUsageRaw(usagePath);
    const duplicate = usage.records.find((r) => isSameRecord(r, candidate));
    if (duplicate) {
      return {
        ok: true,
        backend: 'json',
        recorded: false,
        duplicate: true,
        message: '已存在相同选用记录（幂等跳过，未重复写入）',
        record: duplicate,
        total_records: usage.records.length,
      };
    }

    usage.records.push(candidate);
    writeJsonUsageAtomic(usagePath, usage);
    return {
      ok: true,
      backend: 'json',
      recorded: true,
      duplicate: false,
      message:
        candidate.tier === 'flagship'
          ? '已写入旗舰档（flagship）封面记录（供 90/10 比例复盘统计）'
          : '已写入模板选用记录',
      record: candidate,
      total_records: usage.records.length,
    };
  });
}

function diffDaysUtc(dateA, dateB) {
  const ta = Date.parse(`${dateA}T00:00:00Z`);
  const tb = Date.parse(`${dateB}T00:00:00Z`);
  if (Number.isNaN(ta) || Number.isNaN(tb)) return NaN;
  return Math.round((ta - tb) / 86400000);
}

/**
 * 统计 90/10 常规模板 vs 旗舰定制使用次数与占比（仅作建议性目标统计，绝不作硬配额）。
 */
export function computeCoverTierStats(
  records = [],
  {
    platform = '',
    windowDays = 0,
    asOfDate = '',
    targetRoutinePct = 90,
    targetFlagshipPct = 10,
  } = {}
) {
  const refDate = asOfDate || todayShanghai();
  const filtered = (records || []).filter((r) => {
    if (!r) return false;
    if (platform && r.platform !== platform && r.spec_key !== platform) return false;
    if (windowDays > 0 && r.date) {
      const d = diffDaysUtc(refDate, r.date);
      if (Number.isNaN(d) || d < 0 || d >= windowDays) return false;
    }
    return true;
  });

  let routineCount = 0;
  let flagshipCount = 0;
  let visualReviewCount = 0;
  const byPlatform = {};
  const byTemplate = {};

  for (const r of filtered) {
    const tier = r.tier === 'flagship' ? 'flagship' : 'routine';
    if (tier === 'flagship') flagshipCount += 1;
    else routineCount += 1;
    if (r.needs_visual_review) visualReviewCount += 1;

    const pKey = r.spec_key || r.platform || 'unknown';
    if (!byPlatform[pKey]) {
      byPlatform[pKey] = { total: 0, routine: 0, flagship: 0 };
    }
    byPlatform[pKey].total += 1;
    byPlatform[pKey][tier] += 1;

    if (r.template_id) {
      byTemplate[r.template_id] = (byTemplate[r.template_id] || 0) + 1;
    }
  }

  const total = routineCount + flagshipCount;
  const routinePct = total > 0 ? Number(((routineCount / total) * 100).toFixed(1)) : null;
  const flagshipPct = total > 0 ? Number(((flagshipCount / total) * 100).toFixed(1)) : null;

  return {
    ok: true,
    total,
    routine_count: routineCount,
    flagship_count: flagshipCount,
    routine_pct: routinePct,
    flagship_pct: flagshipPct,
    visual_review_flagged_count: visualReviewCount,
    target_ratio: {
      routine_pct: targetRoutinePct,
      flagship_pct: targetFlagshipPct,
      advisory_only: true,
      hard_quota_enforced: false,
      note: '90/10 仅作阶段试点复盘参考，不作硬配额阻断，且绝不自动触发付费生图',
    },
    deviation_from_target:
      total > 0
        ? {
            routine_pct_delta: Number((routinePct - targetRoutinePct).toFixed(1)),
            flagship_pct_delta: Number((flagshipPct - targetFlagshipPct).toFixed(1)),
          }
        : null,
    filter: {
      platform: platform || null,
      window_days: windowDays > 0 ? windowDays : null,
      as_of_date: windowDays > 0 ? refDate : null,
    },
    by_platform: byPlatform,
    by_template: byTemplate,
  };
}
