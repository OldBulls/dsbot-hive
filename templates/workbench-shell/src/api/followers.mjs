import { sendJson, WbError } from '../http/errors.mjs';
import { readJsonBody } from '../http/guard.mjs';
import { addDays, isValidDateStr, nowMs, todayShanghai } from '../lib/time.mjs';
import { loadPlatformsConfig } from '../lib/rules-loader.mjs';
import { invalidateFaultsCache } from './ops.mjs';

export function getFollowerPlatformSpec({ userDir = null, overrides = null } = {}) {
  const cfg = loadPlatformsConfig({ userDir, overrides });
  const families = (cfg.families || []).filter((f) => f.followerSupported);
  const ids = families.map((f) => f.id);
  const idSet = new Set(ids);
  const labels = Object.fromEntries((cfg.families || []).map((f) => [f.id, f.label]));
  return { families, ids, idSet, labels };
}

function isBlankValue(val) {
  return val === undefined || val === null || (typeof val === 'string' && val.trim() === '');
}

function parseNullableNonNegInt(val, fieldName) {
  if (isBlankValue(val)) return null;
  if (typeof val === 'boolean' || typeof val === 'object' || typeof val === 'symbol') {
    throw new WbError('INVALID_REQUEST', 400, `${fieldName} 必须为非负整数或留空`);
  }
  const n = Number(val);
  if (!Number.isInteger(n) || n < 0) {
    throw new WbError('INVALID_REQUEST', 400, `${fieldName} 必须为非负整数或留空`);
  }
  return n;
}

function parseNullableInt(val, fieldName) {
  if (isBlankValue(val)) return null;
  if (typeof val === 'boolean' || typeof val === 'object' || typeof val === 'symbol') {
    throw new WbError('INVALID_REQUEST', 400, `${fieldName} 必须为整数或留空`);
  }
  const n = Number(val);
  if (!Number.isInteger(n)) {
    throw new WbError('INVALID_REQUEST', 400, `${fieldName} 必须为整数或留空`);
  }
  return n;
}

function isSqliteBusyError(err) {
  const msg = String(err?.message || err || '').toLowerCase();
  return msg.includes('database is locked') || msg.includes('database is busy') || msg.includes('sqlite_busy');
}

function sleepSync(ms) {
  const delay = Math.max(1, Math.trunc(ms));
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delay);
  } catch {
    const end = Date.now() + delay;
    while (Date.now() < end) {
      // fallback
    }
  }
}

export function buildFollowersOverview(db, today = todayShanghai(), { userDir = null, overrides = null } = {}) {
  const spec = getFollowerPlatformSpec({ userDir, overrides });
  const yesterday = addDays(today, -1);
  const sevenStart = addDays(today, -6);

  let rows = [];
  try {
    rows = db
      .prepare('SELECT * FROM platform_follower_snapshots ORDER BY snapshot_date DESC, captured_at DESC')
      .all();
  } catch {
    rows = [];
  }

  const byPlatRows = new Map(spec.ids.map((p) => [p, []]));
  for (const r of rows) {
    if (byPlatRows.has(r.platform)) {
      byPlatRows.get(r.platform).push(r);
    }
  }

  let totalFollowersSum = 0;
  let platformsWithData = 0;
  let lastCapturedAt = null;

  let yNewSum = 0;
  let yNewCount = 0;
  let yUnfSum = 0;
  let yUnfCount = 0;
  let yNetSum = 0;
  let yNetCount = 0;

  let d7NewSum = 0;
  let d7NewCount = 0;
  let d7UnfSum = 0;
  let d7UnfCount = 0;
  let d7NetSum = 0;
  let d7NetCount = 0;

  const byPlatform = spec.ids.map((plat) => {
    const pRows = byPlatRows.get(plat) || [];
    const latest = pRows[0] || null;
    if (latest) {
      platformsWithData += 1;
      totalFollowersSum += Number(latest.total_followers || 0);
      if (lastCapturedAt === null || Number(latest.captured_at) > lastCapturedAt) {
        lastCapturedAt = Number(latest.captured_at);
      }
    }

    const yRow = pRows.find((r) => r.snapshot_date === yesterday) || null;
    const yNew = yRow && yRow.new_followers !== null && yRow.new_followers !== undefined ? Number(yRow.new_followers) : null;
    const yUnf = yRow && yRow.unfollowed !== null && yRow.unfollowed !== undefined ? Number(yRow.unfollowed) : null;
    const yNet =
      yRow && yRow.net_change !== null && yRow.net_change !== undefined
        ? Number(yRow.net_change)
        : yNew !== null && yUnf !== null
          ? yNew - yUnf
          : null;

    if (yNew !== null) {
      yNewSum += yNew;
      yNewCount += 1;
    }
    if (yUnf !== null) {
      yUnfSum += yUnf;
      yUnfCount += 1;
    }
    if (yNet !== null) {
      yNetSum += yNet;
      yNetCount += 1;
    }

    const d7Rows = pRows.filter((r) => r.snapshot_date >= sevenStart && r.snapshot_date <= today);
    let p7New = null;
    let p7Unf = null;
    let p7Net = null;
    for (const r of d7Rows) {
      if (r.new_followers !== null && r.new_followers !== undefined) {
        p7New = (p7New ?? 0) + Number(r.new_followers);
      }
      if (r.unfollowed !== null && r.unfollowed !== undefined) {
        p7Unf = (p7Unf ?? 0) + Number(r.unfollowed);
      }
      const rNet =
        r.net_change !== null && r.net_change !== undefined
          ? Number(r.net_change)
          : r.new_followers !== null && r.new_followers !== undefined && r.unfollowed !== null && r.unfollowed !== undefined
            ? Number(r.new_followers) - Number(r.unfollowed)
            : null;
      if (rNet !== null) {
        p7Net = (p7Net ?? 0) + rNet;
      }
    }

    if (p7New !== null) {
      d7NewSum += p7New;
      d7NewCount += 1;
    }
    if (p7Unf !== null) {
      d7UnfSum += p7Unf;
      d7UnfCount += 1;
    }
    if (p7Net !== null) {
      d7NetSum += p7Net;
      d7NetCount += 1;
    }

    const unfollowedSupported = pRows.some((r) => r.unfollowed !== null && r.unfollowed !== undefined);

    return {
      platform: plat,
      label: spec.labels[plat] || plat,
      has_data: Boolean(latest),
      total_followers: latest ? Number(latest.total_followers) : null,
      latest_date: latest ? latest.snapshot_date : null,
      captured_at: latest ? Number(latest.captured_at) : null,
      unfollowed_supported: unfollowedSupported,
      yesterday: {
        date: yesterday,
        new_followers: yNew,
        unfollowed: yUnf,
        net_change: yNet,
      },
      last_7d: {
        from: sevenStart,
        to: today,
        days_sampled: d7Rows.length,
        new_followers: p7New,
        unfollowed: p7Unf,
        net_change: p7Net,
      },
    };
  });

  return {
    summary: {
      has_data: platformsWithData > 0,
      platforms_with_data: platformsWithData,
      total_followers: platformsWithData > 0 ? totalFollowersSum : null,
      yesterday_date: yesterday,
      yesterday_new: yNewCount > 0 ? yNewSum : null,
      yesterday_unfollowed: yUnfCount > 0 ? yUnfSum : null,
      yesterday_net: yNetCount > 0 ? yNetSum : null,
      last_7d_from: sevenStart,
      last_7d_to: today,
      last_7d_new: d7NewCount > 0 ? d7NewSum : null,
      last_7d_unfollowed: d7UnfCount > 0 ? d7UnfSum : null,
      last_7d_net: d7NetCount > 0 ? d7NetSum : null,
      last_captured_at: lastCapturedAt,
    },
    by_platform: byPlatform,
  };
}

/**
 * 统一校验与标准化粉丝快照输入（HTTP API 与 CLI 共用唯一真源）。
 * - platform 严格按规则配置 followerFamilies 校验；
 * - total_followers 必填非负整数；new_followers / unfollowed 非负整数或留空；net_change 整数或留空；
 * - snapshot_date 默认东八区（Asia/Shanghai）今日；
 * - 拒绝单批内重复 (platform, snapshot_date) 冲突。
 */
export function normalizeFollowerSnapshotItems(
  rawInput,
  {
    defaultDate = null,
    defaultSource = 'cli',
    now = nowMs(),
    userDir = null,
    overrides = null,
    allowedPlatformIds = null,
  } = {}
) {
  let rawItems = null;
  if (Array.isArray(rawInput)) {
    rawItems = rawInput;
  } else if (rawInput && typeof rawInput === 'object') {
    if (Array.isArray(rawInput.items)) rawItems = rawInput.items;
    else if (rawInput.platform) rawItems = [rawInput];
  }
  if (!rawItems || rawItems.length === 0 || rawItems.length > 60) {
    throw new WbError('INVALID_REQUEST', 400, '请提供 1 到 60 条平台粉丝快照记录');
  }

  const resolvedDefaultDate =
    defaultDate !== null && defaultDate !== undefined && String(defaultDate).trim() !== ''
      ? String(defaultDate).trim()
      : todayShanghai(now);
  if (!isValidDateStr(resolvedDefaultDate)) {
    throw new WbError('INVALID_REQUEST', 400, 'snapshot_date 必须为 YYYY-MM-DD 格式');
  }

  const platformSet = allowedPlatformIds
    ? new Set(allowedPlatformIds)
    : getFollowerPlatformSpec({ userDir, overrides }).idSet;

  const seenKeys = new Set();
  const normalized = [];

  for (const it of rawItems) {
    if (!it || typeof it !== 'object' || Array.isArray(it)) {
      throw new WbError('INVALID_REQUEST', 400, '粉丝快照条目必须是对象');
    }
    const platform = String(it.platform || '').trim();
    if (!platformSet.has(platform)) {
      throw new WbError('INVALID_REQUEST', 400, `不支持的平台：${platform}`);
    }
    const snapshotDate = !isBlankValue(it.snapshot_date)
      ? String(it.snapshot_date).trim()
      : resolvedDefaultDate;
    if (!isValidDateStr(snapshotDate)) {
      throw new WbError('INVALID_REQUEST', 400, 'snapshot_date 必须为 YYYY-MM-DD 格式');
    }
    const dedupKey = `${platform}\0${snapshotDate}`;
    if (seenKeys.has(dedupKey)) {
      throw new WbError('INVALID_REQUEST', 400, `同一批次存在重复的平台与日期记录：${platform}（${snapshotDate}）`);
    }
    seenKeys.add(dedupKey);

    const totalFollowers = parseNullableNonNegInt(it.total_followers, 'total_followers');
    if (totalFollowers === null) {
      throw new WbError('INVALID_REQUEST', 400, 'total_followers 为必填非负整数');
    }
    const newFollowers = parseNullableNonNegInt(it.new_followers, 'new_followers');
    const unfollowed = parseNullableNonNegInt(it.unfollowed, 'unfollowed');
    let netChange = parseNullableInt(it.net_change, 'net_change');
    if (netChange === null && newFollowers !== null && unfollowed !== null) {
      netChange = newFollowers - unfollowed;
    }
    const source = !isBlankValue(it.source) ? String(it.source).trim().slice(0, 64) : defaultSource;
    const capturedAt =
      !isBlankValue(it.captured_at) &&
      typeof it.captured_at !== 'boolean' &&
      Number.isFinite(Number(it.captured_at))
        ? Math.trunc(Number(it.captured_at))
        : now;

    normalized.push({
      platform,
      snapshot_date: snapshotDate,
      total_followers: totalFollowers,
      new_followers: newFollowers,
      unfollowed,
      net_change: netChange,
      source,
      captured_at: capturedAt,
    });
  }

  return { defaultDate: resolvedDefaultDate, items: normalized };
}

/**
 * 原子幂等写入粉丝快照（跨批按 UNIQUE(platform, snapshot_date) upsert，单批内重复冲突拒绝）。
 */
export function upsertFollowerSnapshots(
  db,
  rawInput,
  { defaultDate = null, defaultSource = 'cli', now = nowMs(), userDir = null, overrides = null } = {}
) {
  const { defaultDate: resolvedDefaultDate, items: normalized } = normalizeFollowerSnapshotItems(rawInput, {
    defaultDate,
    defaultSource,
    now,
    userDir,
    overrides,
  });

  const stmt = db.prepare(
    `INSERT INTO platform_follower_snapshots(
       platform, snapshot_date, total_followers, new_followers, unfollowed, net_change, source, captured_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(platform, snapshot_date) DO UPDATE SET
       total_followers = excluded.total_followers,
       new_followers = excluded.new_followers,
       unfollowed = excluded.unfollowed,
       net_change = excluded.net_change,
       source = excluded.source,
       captured_at = excluded.captured_at`
  );

  const deadline = Date.now() + 6000;
  let attempt = 0;
  while (true) {
    let inTx = false;
    try {
      db.exec('BEGIN IMMEDIATE');
      inTx = true;
      for (const row of normalized) {
        stmt.run(
          row.platform,
          row.snapshot_date,
          row.total_followers,
          row.new_followers,
          row.unfollowed,
          row.net_change,
          row.source,
          row.captured_at
        );
      }
      db.exec('COMMIT');
      inTx = false;
      break;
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
        sleepSync(Math.min(80, 10 + attempt * 10) + Math.floor(Math.random() * 15));
        continue;
      }
      throw err;
    }
  }

  const overview = buildFollowersOverview(db, resolvedDefaultDate, { userDir, overrides });
  return {
    upserted: normalized.length,
    snapshot_date_default: resolvedDefaultDate,
    items: normalized,
    followers: overview,
  };
}

export async function handleUpsertFollowers(ctx, req, res, params, url, traceId) {
  const session = req.headers.authorization
    ? ctx.auth.requireBotAuth(req)
    : ctx.auth.requireBrowserAuth(req, { requireAdmin: true });

  const { body } = await readJsonBody(req);
  const now = nowMs();
  const defaultDate = todayShanghai(now);
  const defaultSource = session.role === 'bot' ? `bot:${session.actorLabel}` : 'manual';

  const result = upsertFollowerSnapshots(ctx.db, body, {
    defaultDate,
    defaultSource,
    now,
    userDir: ctx.cfg?.user_dir ?? null,
    overrides: ctx.cfg?.platforms?.overrides ?? null,
  });

  ctx.audit.record({
    traceId,
    actorRole: session.role,
    actorLabel: session.actorLabel,
    action: 'metrics_followers',
    targetType: 'metrics',
    targetId: result.items.map((n) => n.platform).join(',').slice(0, 64),
    result: 'ok',
    detail: { upserted: result.upserted },
  });
  invalidateFaultsCache(ctx);

  sendJson(res, 200, {
    ok: true,
    upserted: result.upserted,
    followers: result.followers,
  });
}
