import { sendJson, WbError } from '../http/errors.mjs';
import { readJsonBody } from '../http/guard.mjs';
import { nowMs } from '../lib/time.mjs';
import { evaluateFaults } from '../lib/faults.mjs';
import { buildAttention } from '../lib/attention.mjs';
import { evaluateHeartbeats } from '../lib/heartbeats.mjs';
import { describeCodeZh } from '../lib/zh-codes.mjs';
import { loadPlatformsConfig, syncFamilies } from '../lib/rules-loader.mjs';
import { readLedgerReconcileState } from '../importers/ledger-reconcile.mjs';
import {
  readRedCheckSchedule,
  validateRedCheckScheduleInput,
  writeRedCheckSchedule,
} from '../lib/red-check-scheduler.mjs';

const ALERT_ID_RE = /^[1-9]\d{0,9}$/;
const JOB_ID_RE = /^job_[0-9A-HJKMNP-TV-Z]{26}$/;
const VIDEO_MODES = new Set(['offline_ocr', 'hybrid_watch', 'full_video_ai']);
const VIDEO_EFFORTS = new Set(['low', 'medium', 'high']);
const VIDEO_PRIVATE_POLICIES = new Set(['local_offline', 'local_ollama', 'allow_cloud_opt_in']);
export const BACKEND_ID_RE = /^[a-z0-9][a-z0-9._-]{1,63}$/;

const SHARE_URL_RE = /https?:\/\/[^\s<>"'，。！？；：）】》]+/i;
const BLOCKED_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home.arpa', '.ts.net'];
const PRIVATE_IPV4_RE =
  /^(?:127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|198\.1[89]\.)/;

function remoteHintZh() {
  return (
    loadPlatformsConfig().externalOpenHint ||
    '优先自动复用本机 ego-lite 已登录状态；未安装时自动切换备用通道'
  );
}

function getSessionAdapter(ctx) {
  return ctx.adapters?.session || null;
}

function getVideoAiAdapter(ctx) {
  return ctx.adapters?.videoAi || null;
}

function assertCoarseMediaUrlText(raw) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 4096) {
    throw new WbError('MEDIA_URL_INVALID', 400, '请粘贴有效的 http/https 音视频链接或分享口令');
  }
  const m = raw.match(SHARE_URL_RE);
  if (!m) {
    throw new WbError('MEDIA_URL_INVALID', 400, '未在粘贴内容中识别到有效的 http/https 链接');
  }
  const cleanUrl = m[0].replace(/[.,;:!?，。！？；：）】》'"]+$/, '');
  if (cleanUrl.length > 2048 || /[\x00-\x1f\x7f]/.test(cleanUrl)) {
    throw new WbError('MEDIA_URL_INVALID', 400, '链接过长或包含非法字符');
  }
  let parsed;
  try {
    parsed = new URL(cleanUrl);
  } catch {
    throw new WbError('MEDIA_URL_INVALID', 400, '链接格式不正确');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new WbError('MEDIA_URL_INVALID', 400, '仅支持 http 或 https 链接');
  }
  if (parsed.username || parsed.password) {
    throw new WbError('URL_SSRF_BLOCKED', 400, '链接不允许包含账号凭据信息，已拦截');
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    throw new WbError('URL_SSRF_BLOCKED', 400, '仅允许标准 80/443 端口的公网链接，已拦截');
  }
  const host = (parsed.hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (
    !host ||
    host === 'localhost' ||
    host === '::1' ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.includes('::ffff:127.') ||
    PRIVATE_IPV4_RE.test(host) ||
    BLOCKED_HOST_SUFFIXES.some((s) => host.endsWith(s)) ||
    !host.includes('.')
  ) {
    throw new WbError('URL_SSRF_BLOCKED', 400, '该链接指向本机或内网地址，已安全拦截');
  }
  return raw.trim();
}

function normalizeDeepKeywords(raw, { maxLen = 20 } = {}) {
  if (!Array.isArray(raw)) {
    throw new WbError('INVALID_REQUEST', 400, '重点深看关键词必须是数组');
  }
  if (raw.length > 30) {
    throw new WbError('INVALID_REQUEST', 400, '重点深看关键词最多设置 30 个');
  }
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    if (typeof item !== 'string') {
      throw new WbError('INVALID_REQUEST', 400, '关键词必须是文字');
    }
    const s = item.trim();
    if (!s || s.length > maxLen) {
      throw new WbError('INVALID_REQUEST', 400, `单个关键词需为 1–${maxLen} 个字`);
    }
    const k = s.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(s);
    }
  }
  return out;
}

function assertSyncPlatform(raw) {
  const p = String(raw || '');
  const allowed = syncFamilies();
  if (!allowed.has(p)) {
    throw new WbError('INVALID_PLATFORM', 400, '不支持的采集平台');
  }
  return p;
}

function assertAlertId(raw) {
  const s = String(raw || '');
  if (!ALERT_ID_RE.test(s)) {
    throw new WbError('INVALID_REQUEST', 400, '提醒编号格式不正确');
  }
  return s;
}

function assertJobId(raw) {
  const s = String(raw || '');
  if (!JOB_ID_RE.test(s)) {
    throw new WbError('INVALID_REQUEST', 400, '任务编号格式不正确');
  }
  return s;
}

export function upstreamError(kbRes, fallbackCode = 'KB_ERROR') {
  const code = kbRes?.data?.error?.code || fallbackCode;
  let msg = describeCodeZh(code);
  if (code === 'EGO_BROWSER_NOT_INSTALLED' || code === 'EGO_BROWSER_NOT_RUNNING') {
    const dlUrl = loadPlatformsConfig().egoLiteDownloadUrl;
    if (dlUrl && !msg.includes(dlUrl)) {
      msg = `${msg}（${dlUrl}）`;
    }
  }
  const detail = kbRes?.data?.error?.detail || null;
  const err = new WbError(code, kbRes?.status || 502, msg, detail);
  err.message_zh = msg;
  if (kbRes?.headers?.['retry-after']) {
    err.retryAfter = kbRes.headers['retry-after'];
  }
  return err;
}

export function recordOpsAudit(ctx, session, traceId, action, targetId, result, detail = {}) {
  ctx.audit.record({
    traceId,
    actorRole: session.role,
    actorLabel: session.actorLabel,
    action,
    targetType: 'ops',
    targetId: targetId || null,
    result,
    detail,
  });
}

export function invalidateFaultsCache(ctx) {
  ctx._faultsCache = null;
  ctx._faultsCacheAt = 0;
}

export async function handleOpsFaults(ctx, req, res, params, url) {
  ctx.auth.requireBrowserAuth(req);
  const force = url.searchParams.get('force') === '1';
  const now = nowMs();
  if (!force && ctx._faultsCache && now - (ctx._faultsCacheAt || 0) < 10000) {
    sendJson(res, 200, ctx._faultsCache);
    return;
  }

  const kbHealth = await ctx.kb.health({ force });
  let syncPlatforms = null;
  let videoMode = null;
  let openAlertsCount = Number(kbHealth.open_alerts || 0);
  let deadLetterCount = Number(kbHealth.queue?.DEAD_LETTER || 0);

  const sessionAdapter = getSessionAdapter(ctx);
  const videoAdapter = getVideoAiAdapter(ctx);
  const kbLive = kbHealth.state !== 'offline' && kbHealth.state !== 'unconfigured' && !kbHealth.code;

  if (kbLive) {
    const [syncRes, alertsRes, jobsRes, vmRes] = await Promise.allSettled([
      sessionAdapter ? sessionAdapter.syncStatus() : ctx.kb.syncStatus(),
      ctx.kb.listAlerts({ state: 'open', limit: 1 }),
      ctx.kb.listPublicJobs({ state: 'DEAD_LETTER', limit: 1 }),
      videoAdapter ? videoAdapter.getMode() : ctx.kb.videoMode(),
    ]);
    if (syncRes.status === 'fulfilled' && syncRes.value.status === 200) {
      syncPlatforms = syncRes.value.data?.platforms || null;
    }
    if (alertsRes.status === 'fulfilled' && alertsRes.value.status === 200) {
      if (typeof alertsRes.value.data?.open_count === 'number') {
        openAlertsCount = alertsRes.value.data.open_count;
      }
    }
    if (jobsRes.status === 'fulfilled' && jobsRes.value.status === 200 && Array.isArray(jobsRes.value.data?.items)) {
      if (deadLetterCount === 0 && jobsRes.value.data.items.length > 0) {
        deadLetterCount = jobsRes.value.data.items.length;
      }
    }
    if (vmRes.status === 'fulfilled' && vmRes.value.status === 200) {
      videoMode = vmRes.value.data || null;
    }
  }

  const outboxFailed = Number(
    ctx.db.prepare("SELECT COUNT(*) AS c FROM kb_outbox WHERE state = 'failed'").get().c || 0
  );
  const outboxPendingRow = ctx.db
    .prepare("SELECT COUNT(*) AS c, MIN(created_at) AS oldest FROM kb_outbox WHERE state = 'pending'")
    .get();
  const redWorks = Number(
    ctx.db
      .prepare(
        `SELECT COUNT(*) AS c FROM works
          WHERE status IN ('drafting', 'ready', 'awaiting_publish', 'scheduled')
            AND review_archived = 0
            AND compliance_level = 'red'`
      )
      .get().c || 0
  );
  const lastImportRow = ctx.db
    .prepare(
      "SELECT finished_at, started_at FROM import_runs WHERE target = 'ledger' AND ok = 1 ORDER BY started_at DESC LIMIT 1"
    )
    .get();

  const heartbeats = evaluateHeartbeats(ctx.db, ctx.cfg, { now });

  const payload = evaluateFaults({
    now,
    kbState: kbHealth.state,
    kbCode: kbHealth.code || null,
    syncPlatforms,
    videoMode,
    openAlertsCount,
    deadLetterCount,
    outboxFailedCount: outboxFailed,
    outboxPendingCount: Number(outboxPendingRow?.c || 0),
    outboxOldestPendingAt: outboxPendingRow?.oldest ? Number(outboxPendingRow.oldest) : null,
    redPendingWorksCount: redWorks,
    lastLedgerImportAt: lastImportRow ? Number(lastImportRow.finished_at || lastImportRow.started_at) : null,
    heartbeats,
  });

  ctx._faultsCache = payload;
  ctx._faultsCacheAt = now;
  sendJson(res, 200, payload);
}

export async function handleOpsSyncStatus(ctx, req, res) {
  ctx.auth.requireBrowserAuth(req);
  const sessionAdapter = getSessionAdapter(ctx);
  const kbRes = sessionAdapter ? await sessionAdapter.syncStatus() : await ctx.kb.syncStatus();
  if (kbRes.status >= 400) {
    throw upstreamError(kbRes, 'KB_ERROR');
  }
  sendJson(res, 200, kbRes.data);
}

export async function handleOpsLoginStart(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  const { body } = await readJsonBody(req);
  const platform = assertSyncPlatform(params.platform);
  const allowFallback = Boolean(body?.allow_fallback);
  const sessionAdapter = getSessionAdapter(ctx);
  const result = await ctx.actions.run('login_start', { platform, traceId }, async () => {
    const kbRes = sessionAdapter
      ? await sessionAdapter.startLogin(platform, { idempotencyKey: `wb_lstart_${traceId}`, allowFallback })
      : await ctx.kb.loginStart(platform, { idempotencyKey: `wb_lstart_${traceId}`, allowFallback });
    recordOpsAudit(ctx, session, traceId, 'login_start', platform, kbRes.status < 400 ? 'ok' : 'error', {
      platform,
      allow_fallback: allowFallback,
      upstream_status: kbRes.status,
    });
    if (kbRes.status >= 400) {
      throw upstreamError(kbRes, 'LOGIN_SESSION_ACTIVE');
    }
    invalidateFaultsCache(ctx);
    const reused = kbRes.data?.state === 'verified' && Boolean(kbRes.data?.verified);
    const fallbackUsed = Boolean(kbRes.data?.fallback_used);
    const dlUrl = loadPlatformsConfig().egoLiteDownloadUrl || 'https://lite.ego.app/';
    return {
      status: kbRes.status,
      body: { ...kbRes.data, remote_hint: remoteHintZh() },
      message_zh: kbRes.data?.message_zh || (
        reused
          ? `已直接复用 ego-lite 登录态：${kbRes.data?.account_label || '已登录'}`
          : fallbackUsed
            ? `未检测到 ego-lite，已自动切换备用登录通道（推荐安装 ego-lite：${dlUrl}）`
            : '已在 ego-lite 浏览器打开页面，请按提示扫码确认'
      ),
    };
  });
  sendJson(res, result.status, result.body);
}

export async function handleOpsLoginStatus(ctx, req, res, params) {
  ctx.auth.requireBrowserAuth(req);
  const platform = assertSyncPlatform(params.platform);
  const sessionAdapter = getSessionAdapter(ctx);
  const kbRes = sessionAdapter ? await sessionAdapter.status(platform) : await ctx.kb.loginStatus(platform);
  if (kbRes.status >= 400) {
    throw upstreamError(kbRes, 'KB_ERROR');
  }
  sendJson(res, 200, kbRes.data);
}

export async function handleOpsLoginVerify(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  await readJsonBody(req);
  const platform = assertSyncPlatform(params.platform);
  const sessionAdapter = getSessionAdapter(ctx);
  const result = await ctx.actions.run('login_verify', { platform, traceId }, async () => {
    const kbRes = sessionAdapter
      ? await sessionAdapter.verifyLogin(platform, { idempotencyKey: `wb_lverify_${traceId}` })
      : await ctx.kb.loginVerify(platform, { idempotencyKey: `wb_lverify_${traceId}` });
    recordOpsAudit(ctx, session, traceId, 'login_verify', platform, kbRes.status < 400 ? 'ok' : 'error', {
      platform,
      upstream_status: kbRes.status,
      verified: Boolean(kbRes.data?.verified),
    });
    if (kbRes.status >= 400) {
      throw upstreamError(kbRes, 'LOGIN_SESSION_EXPIRED');
    }
    invalidateFaultsCache(ctx);
    const verified = Boolean(kbRes.data?.verified);
    return {
      body: kbRes.data,
      message_zh: verified
        ? `登录成功：${kbRes.data?.account_label || '已登录'}`
        : kbRes.data?.message_zh || describeCodeZh(kbRes.data?.code || 'LOGIN_NOT_DETECTED'),
    };
  });
  sendJson(res, 200, result.body);
}

export async function handleOpsLoginCancel(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  await readJsonBody(req);
  const platform = assertSyncPlatform(params.platform);
  const sessionAdapter = getSessionAdapter(ctx);
  const result = await ctx.actions.run('login_cancel', { platform, traceId }, async () => {
    const kbRes = sessionAdapter
      ? await sessionAdapter.cancelLogin(platform, { idempotencyKey: `wb_lcancel_${traceId}` })
      : await ctx.kb.loginCancel(platform, { idempotencyKey: `wb_lcancel_${traceId}` });
    recordOpsAudit(ctx, session, traceId, 'login_cancel', platform, kbRes.status < 400 ? 'ok' : 'error', {
      platform,
      upstream_status: kbRes.status,
    });
    if (kbRes.status >= 400) {
      throw upstreamError(kbRes, 'KB_ERROR');
    }
    invalidateFaultsCache(ctx);
    return { body: kbRes.data, message_zh: '已关闭扫码窗口' };
  });
  sendJson(res, 200, result.body);
}

export async function handleOpsBreakerReset(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  await readJsonBody(req);
  const platform = assertSyncPlatform(params.platform);
  const sessionAdapter = getSessionAdapter(ctx);
  const result = await ctx.actions.run('breaker_reset', { platform, traceId }, async () => {
    const kbRes = sessionAdapter
      ? await sessionAdapter.resetBreaker(platform, { idempotencyKey: `wb_breset_${traceId}` })
      : await ctx.kb.breakerReset(platform, { idempotencyKey: `wb_breset_${traceId}` });
    recordOpsAudit(ctx, session, traceId, 'breaker_reset', platform, kbRes.status < 400 ? 'ok' : 'error', {
      platform,
      upstream_status: kbRes.status,
    });
    if (kbRes.status >= 400) {
      throw upstreamError(kbRes, 'BREAKER_RESET_FORBIDDEN');
    }
    invalidateFaultsCache(ctx);
    return { body: kbRes.data, message_zh: '已解除同步暂停' };
  });
  sendJson(res, 200, result.body);
}

export async function handleOpsSyncDryRun(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  await readJsonBody(req);
  const platform = assertSyncPlatform(params.platform);
  const sessionAdapter = getSessionAdapter(ctx);
  const result = await ctx.actions.run('sync_dry_run', { platform, traceId }, async () => {
    const kbRes = sessionAdapter
      ? await sessionAdapter.dryRun(platform, { idempotencyKey: `wb_dryrun_${traceId}` })
      : await ctx.kb.syncDryRun(platform, { idempotencyKey: `wb_dryrun_${traceId}` });
    recordOpsAudit(ctx, session, traceId, 'sync_dry_run', platform, kbRes.status < 400 ? 'ok' : 'error', {
      platform,
      upstream_status: kbRes.status,
    });
    if (kbRes.status >= 400) {
      throw upstreamError(kbRes, 'SYNC_DRY_RUN_COOLDOWN');
    }
    invalidateFaultsCache(ctx);
    return { status: kbRes.status, body: kbRes.data, message_zh: '已完成安全试跑（只看不入库）' };
  });
  sendJson(res, result.status, result.body);
}

export function handleOpsRedCheckScheduleGet(ctx, req, res) {
  ctx.auth.requireBrowserAuth(req);
  const sched = readRedCheckSchedule(ctx.db);
  sendJson(res, 200, {
    enabled: sched.enabled,
    times: sched.times,
    last_run_at: sched.last_run_at,
    default_synced: sched.default_synced,
  });
}

export async function handleOpsRedCheckScheduleUpdate(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  const { body } = await readJsonBody(req);
  const validated = validateRedCheckScheduleInput(body);
  const prev = readRedCheckSchedule(ctx.db);
  const result = await ctx.actions.run(
    'red_check_schedule_update',
    { targetId: validated.enabled ? validated.times.join(',') : 'paused', traceId },
    async () => {
      const saved = writeRedCheckSchedule(ctx.db, {
        enabled: validated.enabled,
        times: validated.times,
        last_run_at: prev.last_run_at,
        last_run_slot: prev.last_run_slot,
      });
      recordOpsAudit(ctx, session, traceId, 'red_check_schedule_update', null, 'ok', {
        enabled: saved.enabled,
        times: saved.times,
      });
      return {
        body: {
          enabled: saved.enabled,
          times: saved.times,
          last_run_at: saved.last_run_at,
          default_synced: saved.default_synced,
        },
        message_zh: saved.enabled
          ? `合规自动巡检时间已更新为每日 ${saved.times.join(' / ')}`
          : '已暂停合规自动巡检',
      };
    }
  );
  sendJson(res, 200, result.body);
}

export async function handleOpsAlerts(ctx, req, res, params, url) {
  ctx.auth.requireBrowserAuth(req);
  const state = url.searchParams.get('state') || 'open';
  if (state !== 'open' && state !== 'all') {
    throw new WbError('INVALID_REQUEST', 400, '无效的提醒状态参数');
  }
  const kbRes = await ctx.kb.listAlerts({ state, limit: 50 });
  if (kbRes.status >= 400) {
    throw upstreamError(kbRes, 'KB_ERROR');
  }
  sendJson(res, 200, kbRes.data);
}

export async function handleOpsAlertAck(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  await readJsonBody(req);
  const alertId = assertAlertId(params.id);
  const result = await ctx.actions.run('alert_ack', { targetId: alertId, traceId }, async () => {
    const kbRes = await ctx.kb.ackAlert(alertId, { idempotencyKey: `wb_ack_${traceId}` });
    recordOpsAudit(ctx, session, traceId, 'alert_ack', alertId, kbRes.status < 400 ? 'ok' : 'error', {
      alert_id: alertId,
      upstream_status: kbRes.status,
    });
    if (kbRes.status >= 400) {
      throw upstreamError(kbRes, 'FORBIDDEN_SCOPE');
    }
    invalidateFaultsCache(ctx);
    return { body: kbRes.data, message_zh: `已将提醒 #${alertId} 标为已处理` };
  });
  sendJson(res, 200, result.body);
}

export async function handleOpsAlertsAckAll(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  await readJsonBody(req);
  const result = await ctx.actions.run('alert_ack_all', { traceId }, async () => {
    const kbRes = await ctx.kb.ackAllAlerts({ idempotencyKey: `wb_ackall_${traceId}` });
    recordOpsAudit(ctx, session, traceId, 'alert_ack_all', null, kbRes.status < 400 ? 'ok' : 'error', {
      acked_count: Number(kbRes.data?.acked_count || 0),
      upstream_status: kbRes.status,
    });
    if (kbRes.status >= 400) {
      throw upstreamError(kbRes, 'KB_ERROR');
    }
    invalidateFaultsCache(ctx);
    const n = Number(kbRes.data?.acked_count || 0);
    return { body: kbRes.data, message_zh: n > 0 ? `已将 ${n} 条公开提醒全部标为已处理` : '当前没有待处理的公开提醒' };
  });
  sendJson(res, 200, result.body);
}

// 失败回执也可能携带历史列表或快照。可省略的标志一旦出现，必须明确且一致。
function responseFlagsValid(data) {
  return data != null && typeof data === 'object' && !Array.isArray(data)
    && ['ok', 'success', 'accepted', 'passed'].every(key => !Object.hasOwn(data, key) || data[key] === true)
    && ['skipped', 'rejected'].every(key => !Object.hasOwn(data, key) || data[key] === false)
    && !data.error && (data.errors == null || (Array.isArray(data.errors) && data.errors.length === 0));
}

async function loadFailedJobs(kb) {
  const response = await kb.listPublicJobs({ state: 'DEAD_LETTER', limit: 50 });
  if (response?.status >= 400) throw upstreamError(response, 'KB_ERROR');
  const data = response?.data;
  if (response?.status !== 200 || !responseFlagsValid(data) || !Array.isArray(data.items)) {
    throw new WbError('KB_ERROR', 502, '失败任务列表未核实，请先刷新');
  }
  return data;
}

export async function handleOpsJobs(ctx, req, res) {
  ctx.auth.requireBrowserAuth(req);
  sendJson(res, 200, await loadFailedJobs(ctx.kb));
}

// 引擎按原编号从断点继续。这里只确认重试已受理，不核销提醒或宣告索引完成。
const REPLAY_STATES = new Set(['QUEUED', 'FETCHED', 'MEDIA_PROCESSED', 'COMPILED']);
function replayOutcome(response, jobId) {
  const { status, data } = response ?? {};
  if (data?.skipped) return 'skipped';
  if (Number.isInteger(status) && status >= 400) return 'rejected';
  if (data?.ok === false || data?.accepted === false || data?.error) return 'rejected';
  if (status !== 200 || !responseFlagsValid(data) || data.job_id !== jobId || !REPLAY_STATES.has(data.state)
      || data.duplicate || data.completed) return 'unconfirmed';
  return 'accepted';
}

export async function handleOpsJobReplay(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  await readJsonBody(req);
  const jobId = assertJobId(params.id);
  const result = await ctx.actions.run('job_replay', { targetId: jobId, traceId }, async () => {
    let response;
    try {
      response = await ctx.kb.replayJob(jobId, { idempotencyKey: `wb_replay_${traceId}` });
    } catch {
      // 超时后可能已被受理，不自动再次提交。
    }
    const outcome = replayOutcome(response, jobId);
    const accepted = outcome === 'accepted';
    recordOpsAudit(ctx, session, traceId, 'job_replay', jobId, accepted ? 'ok' : 'error', {
      job_id: jobId, upstream_status: response?.status, outcome,
      ...(accepted ? { resume_state: response.data.state } : {}),
    });
    invalidateFaultsCache(ctx);
    if (!accepted) {
      if (response?.status >= 400 && response.status < 600) throw upstreamError(response, 'KB_ERROR');
      if (outcome === 'unconfirmed') throw new WbError('KB_REPLAY_UNCONFIRMED', 502, '未取得对应任务的受理回执，请先核对任务进度');
      throw new WbError('KB_REPLAY_NOT_ACCEPTED', 409, outcome === 'skipped'
        ? '当前知识库模式不支持重试，已跳过' : '知识库拒绝重试，请核实任务状态');
    }
    return {
      body: { job_id: jobId, state: response.data.state, accepted: true, completed: false },
      message_zh: '重试已受理，待核对入库结果',
    };
  });
  sendJson(res, 200, result.body);
}

export async function handleOpsJobsReplayAll(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  await readJsonBody(req);
  const result = await ctx.actions.run('jobs_replay_all', { traceId }, async () => {
    let list;
    try {
      list = await loadFailedJobs(ctx.kb);
    } catch (err) {
      recordOpsAudit(ctx, session, traceId, 'jobs_replay_all', null, 'error', {
        outcome: 'list_unconfirmed', accepted: 0, completed: false,
      });
      throw err;
    }
    const items = list.items.slice(0, 50);
    const counts = { accepted: 0, skipped: 0, rejected: 0, unconfirmed: 0 };
    const seen = new Set();
    for (const item of items) {
      const id = item?.job_id;
      if (typeof id !== 'string' || !JOB_ID_RE.test(id)) {
        counts.rejected++;
        continue;
      }
      if (seen.has(id) || item.can_replay !== true || item.state !== 'DEAD_LETTER') {
        counts.skipped++;
        continue;
      }
      seen.add(id);
      let outcome;
      try {
        const response = await ctx.kb.replayJob(id, { idempotencyKey: `wb_rall_${traceId}_${id}` });
        outcome = replayOutcome(response, id);
      } catch {
        outcome = 'unconfirmed';
      }
      counts[outcome]++;
    }
    const failed = items.length - counts.accepted;
    const ok = counts.accepted > 0 && failed === 0;
    const body = { ...counts, total: items.length, succeeded: counts.accepted, failed, ok, completed: false };
    recordOpsAudit(ctx, session, traceId, 'jobs_replay_all', null, ok ? 'ok' : counts.accepted ? 'partial' : 'error', body);
    invalidateFaultsCache(ctx);
    return {
      body, actionOk: ok,
      message_zh: items.length
        ? `本批已受理 ${counts.accepted} 条，跳过 ${counts.skipped} 条，拒绝 ${counts.rejected} 条，待核 ${counts.unconfirmed} 条。入库结果另验`
        : '本批没有可重试的任务，未提交',
    };
  });
  sendJson(res, 200, result.body);
}

export async function handleOpsOutboxRetryAll(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  await readJsonBody(req);
  const result = await ctx.actions.run('outbox_retry_all', { traceId }, async () => {
    const now = nowMs();
    ctx.kb.resetCircuit?.();
    ctx.db
      .prepare(
        `UPDATE kb_outbox
            SET state = 'pending', next_try_at = ?, updated_at = ?
          WHERE state IN ('pending', 'failed')`
      )
      .run(now, now);
    const flushRes = await ctx.outbox.flushDue({ limit: 50 });
    const remainingFailed = Number(
      ctx.db.prepare("SELECT COUNT(*) AS c FROM kb_outbox WHERE state = 'failed'").get().c || 0
    );
    const remainingPending = Number(
      ctx.db.prepare("SELECT COUNT(*) AS c FROM kb_outbox WHERE state = 'pending'").get().c || 0
    );
    const succeeded = Number(flushRes.succeeded || 0);
    const failed = remainingFailed + remainingPending;
    recordOpsAudit(ctx, session, traceId, 'outbox_retry_all', null, failed === 0 ? 'ok' : 'partial', {
      processed: Number(flushRes.processed || 0),
      succeeded,
      remaining_failed: remainingFailed,
      remaining_pending: remainingPending,
    });
    invalidateFaultsCache(ctx);
    return {
      body: {
        processed: Number(flushRes.processed || 0),
        succeeded,
        failed,
        remaining_failed: remainingFailed,
        remaining_pending: remainingPending,
      },
      message_zh: `补发完成：成功 ${succeeded} 条，待处理/失败 ${failed} 条`,
    };
  });
  sendJson(res, 200, result.body);
}

export function handleOpsActions(ctx, req, res) {
  ctx.auth.requireBrowserAuth(req);
  const lastImport = ctx.db
    .prepare('SELECT target, started_at, finished_at, ok, created, updated, skipped, error, trigger FROM import_runs ORDER BY started_at DESC LIMIT 6')
    .all();
  const rawItems = ctx.actions.list();
  const detailByTraceAction = new Map();
  const traceIds = [
    ...new Set(rawItems.map((it) => it?.trace_id).filter((t) => typeof t === 'string' && t.length > 0)),
  ];
  if (traceIds.length > 0) {
    try {
      const placeholders = traceIds.map(() => '?').join(', ');
      const auditRows = ctx.db
        .prepare(
          `SELECT trace_id, action, detail_json
             FROM audit_logs
            WHERE trace_id IN (${placeholders})
            ORDER BY id DESC`
        )
        .all(...traceIds);
      for (const r of auditRows) {
        const key = `${r.trace_id}\0${r.action}`;
        if (detailByTraceAction.has(key)) continue;
        try {
          const parsed = r.detail_json ? JSON.parse(r.detail_json) : null;
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            detailByTraceAction.set(key, parsed);
          }
        } catch {
          // ignore malformed detail_json
        }
      }
    } catch {
      // audit_logs unavailable
    }
  }
  const items = rawItems.map((it) => {
    const key = it?.trace_id ? `${it.trace_id}\0${it.action}` : '';
    const detail = key && detailByTraceAction.has(key) ? detailByTraceAction.get(key) : null;
    return { ...it, detail };
  });
  sendJson(res, 200, {
    items,
    import_runs: lastImport,
  });
}

// 学员只提供显式复检，不开放安装、清理或其他运维操作。
export async function handleOpsVideoRecheck(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  const { body } = await readJsonBody(req);
  if (body?.action !== 'recheck' || Object.keys(body).length !== 1) {
    throw new WbError('INVALID_REQUEST', 400, '只支持手动复检');
  }
  const video = getVideoAiAdapter(ctx);
  if (!video?.available?.() || typeof video.repair !== 'function') {
    throw new WbError('VIDEO_AI_UNAVAILABLE', 503, '未启用视频理解引擎，请先在运维页核对配置');
  }
  const result = await ctx.actions.run('video_repair', { traceId }, async () => {
    let response;
    try {
      response = await video.repair({ action: 'recheck' }, { idempotencyKey: `wb_recheck_${traceId}` });
    } catch {
      // 请求失败时没有有效检测回执，不能用上次的成功结果。
    }
    const data = response?.data;
    const verified = response?.status === 200 && responseFlagsValid(data)
      && data.action === 'recheck' && data.state === 'ok';
    const snapshot = verified ? data.snapshot : null;
    const checks = responseFlagsValid(snapshot) ? snapshot.mode_checks : null;
    // 单项未通过仍是有效检测结果，但单项通过不能与自身的错误标志冲突。
    const valid = Array.isArray(checks) && checks.length > 0
      && checks.every(c => c?.ok === false || (c?.ok === true && responseFlagsValid(c)));
    const passed = valid && checks.every(c => c.ok);
    recordOpsAudit(ctx, session, traceId, 'video_repair', null, passed ? 'ok' : 'error',
      { action: 'recheck', upstream_status: response?.status, checked: valid ? checks.length : 0 });
    invalidateFaultsCache(ctx);
    if (!valid) {
      if (response?.status >= 400 && response.status < 600) throw upstreamError(response, 'KB_ERROR');
      throw new WbError('KB_ERROR', 502, '视频复检未返回有效检查结果，请核对服务');
    }
    return { body: { action: 'recheck', state: 'ok', passed, snapshot: { mode_checks: checks.map(({ok}) => ({ok})) } },
      actionOk: passed, message_zh: passed ? '视频基础组件复检通过' : '仍有视频基础组件未通过' };
  });
  sendJson(res, 200, result.body);
}

export async function handleOpsVideoModeGet(ctx, req, res, extendedRepair = false) {
  ctx.auth.requireBrowserAuth(req);
  const videoAdapter = getVideoAiAdapter(ctx);
  const kbRes = videoAdapter ? await videoAdapter.getMode() : await ctx.kb.videoMode();
  if (kbRes.status >= 400) {
    throw upstreamError(kbRes, 'KB_ERROR');
  }
  sendJson(res, 200, { ...kbRes.data, extended_repair: extendedRepair === true });
}

export async function handleOpsVideoModeSwitch(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  const { body } = await readJsonBody(req);
  const mode = typeof body?.mode === 'string' ? body.mode : '';
  if (!VIDEO_MODES.has(mode)) {
    throw new WbError('INVALID_REQUEST', 400, '不支持的视频理解模式');
  }
  const forward = { mode };
  if (body?.backend_id !== undefined && body?.backend_id !== null) {
    if (typeof body.backend_id !== 'string' || !BACKEND_ID_RE.test(body.backend_id)) {
      throw new WbError('INVALID_REQUEST', 400, '视觉后端编号格式不合法');
    }
    forward.backend_id = body.backend_id;
  }
  if (body?.reasoning_effort !== undefined && body?.reasoning_effort !== null) {
    if (typeof body.reasoning_effort !== 'string' || !VIDEO_EFFORTS.has(body.reasoning_effort)) {
      throw new WbError('INVALID_REQUEST', 400, '思考强度仅支持 low / medium / high');
    }
    forward.reasoning_effort = body.reasoning_effort;
  }
  if (body?.deep_keywords !== undefined && body?.deep_keywords !== null) {
    forward.deep_keywords = normalizeDeepKeywords(body.deep_keywords);
  }
  if (body?.daily_cap !== undefined && body?.daily_cap !== null) {
    const capNum = Number(body.daily_cap);
    if (!Number.isInteger(capNum) || capNum < 0 || capNum > 500) {
      throw new WbError('INVALID_REQUEST', 400, '每日深看上限须为 0（不限）到 500 之间的整数');
    }
    forward.daily_cap = capNum;
  }
  if (body?.private_video_policy !== undefined && body?.private_video_policy !== null) {
    if (typeof body.private_video_policy !== 'string' || !VIDEO_PRIVATE_POLICIES.has(body.private_video_policy)) {
      throw new WbError('INVALID_REQUEST', 400, '不支持的私密库视频处理策略');
    }
    forward.private_video_policy = body.private_video_policy;
  }
  if (body?.confirm_proxy !== undefined) {
    if (typeof body.confirm_proxy !== 'boolean') {
      throw new WbError('INVALID_REQUEST', 400, 'confirm_proxy 必须是布尔值');
    }
    forward.confirm_proxy = body.confirm_proxy;
  }
  if (body?.confirm_private_cloud !== undefined) {
    if (typeof body.confirm_private_cloud !== 'boolean') {
      throw new WbError('INVALID_REQUEST', 400, 'confirm_private_cloud 必须是布尔值');
    }
    forward.confirm_private_cloud = body.confirm_private_cloud;
  }

  const videoAdapter = getVideoAiAdapter(ctx);
  const result = await ctx.actions.run('video_mode_switch', { targetId: forward.backend_id || mode, traceId }, async () => {
    const kbRes = videoAdapter
      ? await videoAdapter.switchMode(forward, { idempotencyKey: `wb_vmode_${traceId}` })
      : await ctx.kb.switchVideoMode(forward, { idempotencyKey: `wb_vmode_${traceId}` });
    recordOpsAudit(ctx, session, traceId, 'video_mode_switch', forward.backend_id || mode, kbRes.status < 400 ? 'ok' : 'error', {
      mode,
      backend_id: forward.backend_id || null,
      reasoning_effort: forward.reasoning_effort || null,
      upstream_status: kbRes.status,
    });
    if (kbRes.status >= 400) {
      throw upstreamError(kbRes, 'VIDEO_MODE_DEPS_NOT_READY');
    }
    invalidateFaultsCache(ctx);
    return { body: kbRes.data, message_zh: '视频画面理解模式已切换生效' };
  });
  sendJson(res, 200, result.body);
}

export async function handleOpsVideoKeywords(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  const { body } = await readJsonBody(req);
  const keywords = normalizeDeepKeywords(body?.keywords, { maxLen: 40 });

  const videoAdapter = getVideoAiAdapter(ctx);
  const kbGet = videoAdapter ? await videoAdapter.getMode() : await ctx.kb.videoMode();
  if (kbGet.status >= 400) {
    throw upstreamError(kbGet, 'KB_ERROR');
  }
  const snap = kbGet.data || {};
  if (snap.mode !== 'hybrid_watch') {
    throw new WbError('VIDEO_MODE_NOT_HYBRID', 409, '当前不是「日常离线 + 重点深看」模式，关键词不会生效');
  }

  const forward = {
    mode: snap.mode,
    deep_keywords: keywords,
    confirm_proxy: true,
    confirm_private_cloud: true,
  };
  if (typeof snap.backend_id === 'string' && snap.backend_id) {
    forward.backend_id = snap.backend_id;
  }
  if (typeof snap.reasoning_effort === 'string' && VIDEO_EFFORTS.has(snap.reasoning_effort)) {
    forward.reasoning_effort = snap.reasoning_effort;
  }
  const rawCap =
    snap.daily_cap !== undefined && snap.daily_cap !== null
      ? snap.daily_cap
      : snap.today_deep_watch?.cap;
  if (rawCap !== undefined && rawCap !== null) {
    const capNum = Number(rawCap);
    if (Number.isInteger(capNum) && capNum >= 0 && capNum <= 500) {
      forward.daily_cap = capNum;
    }
  }
  if (typeof snap.private_video_policy === 'string' && VIDEO_PRIVATE_POLICIES.has(snap.private_video_policy)) {
    forward.private_video_policy = snap.private_video_policy;
  }

  const result = await ctx.actions.run('video_keywords_switch', { targetId: forward.backend_id || forward.mode, traceId }, async () => {
    const kbRes = videoAdapter
      ? await videoAdapter.switchMode(forward, { idempotencyKey: `wb_vkw_${traceId}` })
      : await ctx.kb.switchVideoMode(forward, { idempotencyKey: `wb_vkw_${traceId}` });
    recordOpsAudit(ctx, session, traceId, 'video_keywords_switch', forward.backend_id || forward.mode, kbRes.status < 400 ? 'ok' : 'error', {
      keywords_count: keywords.length,
      mode: forward.mode,
      backend_id: forward.backend_id || null,
      upstream_status: kbRes.status,
    });
    if (kbRes.status >= 400) {
      throw upstreamError(kbRes, 'VIDEO_MODE_DEPS_NOT_READY');
    }
    invalidateFaultsCache(ctx);
    const persisted = Array.isArray(kbRes.data?.deep_keywords) ? kbRes.data.deep_keywords : keywords;
    return {
      body: { deep_keywords: persisted, message_zh: '关键词已保存' },
      message_zh: '关键词已保存',
    };
  });
  sendJson(res, 200, result.body);
}

export async function handleOpsDeepWatchByUrl(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  const { body } = await readJsonBody(req);
  const urlText = assertCoarseMediaUrlText(body?.url_text);
  const autoIngest = body?.auto_ingest === true;
  const videoAdapter = getVideoAiAdapter(ctx);
  const result = await ctx.actions.run('deep_watch_url', { traceId }, async () => {
    const kbRes = videoAdapter
      ? await videoAdapter.deepWatchByUrl(urlText, { autoIngest, idempotencyKey: `wb_dwurl_${traceId}` })
      : await ctx.kb.requestDeepWatchByUrl(urlText, { autoIngest, idempotencyKey: `wb_dwurl_${traceId}` });
    recordOpsAudit(ctx, session, traceId, 'deep_watch_url', kbRes.data?.doc_id || null, kbRes.status < 400 ? 'ok' : 'error', {
      upstream_status: kbRes.status,
      auto_ingest: autoIngest,
      code: kbRes.data?.code || kbRes.data?.error?.code || null,
    });
    if (kbRes.status >= 400) {
      const code = kbRes.data?.error?.code || 'KB_ERROR';
      const upstreamMsg = kbRes.data?.error?.message;
      const err = new WbError(code, kbRes.status, upstreamMsg || describeCodeZh(code), kbRes.data?.error?.detail || null);
      err.message_zh = err.message;
      throw err;
    }
    return {
      status: kbRes.status,
      body: kbRes.data,
      message_zh: kbRes.data?.message_zh || '已加入深度看片队列',
    };
  });
  sendJson(res, result.status, result.body);
}

export async function handleOpsMediaIngestUrl(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  const { body } = await readJsonBody(req);
  const urlText = assertCoarseMediaUrlText(body?.url_text);
  const wantDeepWatch = Boolean(body?.want_deep_watch);
  const projectScope =
    Array.isArray(body?.project_scope) && body.project_scope.length > 0
      ? body.project_scope.map((s) => String(s || '').trim()).filter(Boolean).slice(0, 5)
      : ['global'];

  const videoAdapter = getVideoAiAdapter(ctx);
  const result = await ctx.actions.run('media_ingest_url', { traceId }, async () => {
    const reqArgs = {
      urlText,
      wantDeepWatch,
      projectScope,
      idempotencyKey: `wb_media_url_${traceId}`,
    };
    const kbRes = videoAdapter
      ? await videoAdapter.ingestUrl(reqArgs)
      : await ctx.kb.requestMediaIngestUrl(reqArgs);
    recordOpsAudit(
      ctx,
      session,
      traceId,
      'media_ingest_url',
      kbRes.data?.job_id || kbRes.data?.doc_id || null,
      kbRes.status < 400 ? 'ok' : 'error',
      {
        upstream_status: kbRes.status,
        platform: kbRes.data?.platform || null,
        want_deep_watch: wantDeepWatch,
        code: kbRes.data?.error?.code || null,
      }
    );
    if (kbRes.status >= 400) {
      const code = kbRes.data?.error?.code || 'KB_ERROR';
      const upstreamMsg = kbRes.data?.error?.message;
      const err = new WbError(code, kbRes.status, upstreamMsg || describeCodeZh(code), kbRes.data?.error?.detail || null);
      err.message_zh = err.message;
      throw err;
    }
    invalidateFaultsCache(ctx);
    const isDup = kbRes.data?.status === 'duplicate';
    return {
      status: kbRes.status,
      body: kbRes.data,
      message_zh: isDup ? '该内容已在知识库中' : '已加入全网音视频入库队列',
    };
  });
  sendJson(res, result.status, result.body);
}

export async function handleOpsMediaIngestRecent(ctx, req, res) {
  ctx.auth.requireBrowserAuth(req);
  const videoAdapter = getVideoAiAdapter(ctx);
  const kbRes = videoAdapter
    ? await videoAdapter.listMediaUrlJobs({ limit: 25 })
    : await ctx.kb.listMediaUrlJobs({ limit: 25 });
  if (kbRes.status >= 400) {
    sendJson(res, 200, { items: [], kb_offline: true });
    return;
  }
  const raw = Array.isArray(kbRes.data?.items) ? kbRes.data.items : [];
  const items = raw
    .filter((j) => j && (j.origin === 'media_url' || j.kind === 'media_url'))
    .slice(0, 8);
  sendJson(res, 200, { items, kb_offline: false });
}

export async function handleOpsAutomation(ctx, req, res) {
  ctx.auth.requireBrowserAuth(req, { requireAdmin: false });
  const worker = ctx.publishedAutomation || null;
  const status = worker
    ? worker.getStatus()
    : {
        interval_sec: 60,
        next_run_at: nowMs() + 60_000,
        last_run_at: null,
        last_counts: null,
        last_tick_ms: null,
        outbox_backlog: 0,
      };
  const observed = Number(
    ctx.db.prepare("SELECT COUNT(*) AS c FROM works WHERE observe_state = 'observed'").get()?.c || 0
  );
  const kbRecovery = ctx.kbRecovery ? ctx.kbRecovery.getStatus() : null;
  const ledgerReconcile = readLedgerReconcileState(ctx.db);
  sendJson(res, 200, {
    ...status,
    observed_count: observed,
    kb_recovery: kbRecovery,
    ledger_reconcile: ledgerReconcile,
  });
}

export async function handleOpsAttention(ctx, req, res, params, url) {
  ctx.auth.requireBrowserAuth(req);
  const force = url.searchParams.get('force') === '1';
  const now = nowMs();

  const kbHealth = await ctx.kb.health({ force });
  let syncPlatforms = null;
  let videoMode = null;
  let kbOpenAlerts = [];
  let kbResolved24h = [];
  let kbSummary = null;
  let openAlertsCount = Number(kbHealth.open_alerts || 0);
  let deadLetterCount = Number(kbHealth.queue?.DEAD_LETTER || 0);

  const sessionAdapter = getSessionAdapter(ctx);
  const videoAdapter = getVideoAiAdapter(ctx);
  const kbLive = kbHealth.state !== 'offline' && kbHealth.state !== 'unconfigured' && !kbHealth.code;

  if (kbLive) {
    const since24h = now - 24 * 3600 * 1000;
    const [syncRes, openRes, resolvedRes, jobsRes, vmRes] = await Promise.allSettled([
      sessionAdapter ? sessionAdapter.syncStatus() : ctx.kb.syncStatus(),
      ctx.kb.listAlerts({ state: 'open', limit: 50 }),
      ctx.kb.listAlerts({ state: 'resolved', sinceMs: since24h, limit: 30 }),
      ctx.kb.listPublicJobs({ state: 'DEAD_LETTER', limit: 1 }),
      videoAdapter ? videoAdapter.getMode() : ctx.kb.videoMode(),
    ]);
    if (syncRes.status === 'fulfilled' && syncRes.value.status === 200) {
      syncPlatforms = syncRes.value.data?.platforms || null;
    }
    if (openRes.status === 'fulfilled' && openRes.value.status === 200) {
      kbOpenAlerts = Array.isArray(openRes.value.data?.items) ? openRes.value.data.items : [];
      kbSummary = openRes.value.data?.summary || null;
      if (typeof openRes.value.data?.open_count === 'number') {
        openAlertsCount = openRes.value.data.open_count;
      }
    }
    if (resolvedRes.status === 'fulfilled' && resolvedRes.value.status === 200) {
      kbResolved24h = Array.isArray(resolvedRes.value.data?.items) ? resolvedRes.value.data.items : [];
    }
    if (jobsRes.status === 'fulfilled' && jobsRes.value.status === 200 && Array.isArray(jobsRes.value.data?.items)) {
      if (deadLetterCount === 0 && jobsRes.value.data.items.length > 0) {
        deadLetterCount = jobsRes.value.data.items.length;
      }
    }
    if (vmRes.status === 'fulfilled' && vmRes.value.status === 200) {
      videoMode = vmRes.value.data || null;
    }
  }

  const outboxFailed = Number(
    ctx.db.prepare("SELECT COUNT(*) AS c FROM kb_outbox WHERE state = 'failed'").get().c || 0
  );
  const outboxPendingRow = ctx.db
    .prepare("SELECT COUNT(*) AS c, MIN(created_at) AS oldest FROM kb_outbox WHERE state = 'pending'")
    .get();
  const redPendingWorks = ctx.db
    .prepare(
      `SELECT id, title, platform, status, compliance_level FROM works
        WHERE status IN ('drafting', 'ready', 'awaiting_publish', 'scheduled')
          AND review_archived = 0
          AND compliance_level = 'red'`
    )
    .all();
  const draftReadyWorks = ctx.db
    .prepare(
      `SELECT id, title, platform, status, compliance_level FROM works
        WHERE status IN ('draft_ready', 'ready', 'awaiting_publish')
          AND review_archived = 0
          AND compliance_level != 'red'
        ORDER BY updated_at DESC LIMIT 20`
    )
    .all();
  const lastImportRow = ctx.db
    .prepare(
      "SELECT finished_at, started_at FROM import_runs WHERE target = 'ledger' AND ok = 1 ORDER BY started_at DESC LIMIT 1"
    )
    .get();

  let redCheckFailedRounds = 0;
  try {
    const recentRedAudits = ctx.db
      .prepare("SELECT result FROM audit_log WHERE action = 'red_check_auto' ORDER BY created_at DESC LIMIT 3")
      .all();
    for (const row of recentRedAudits) {
      if (row.result === 'partial' || row.result === 'error') redCheckFailedRounds += 1;
      else break;
    }
  } catch {
    redCheckFailedRounds = 0;
  }

  const heartbeats = evaluateHeartbeats(ctx.db, ctx.cfg, { now });

  const faultSnap = evaluateFaults({
    now,
    kbState: kbHealth.state,
    kbCode: kbHealth.code || null,
    syncPlatforms,
    videoMode,
    openAlertsCount,
    deadLetterCount,
    outboxFailedCount: outboxFailed,
    outboxPendingCount: Number(outboxPendingRow?.c || 0),
    outboxOldestPendingAt: outboxPendingRow?.oldest || null,
    redPendingWorksCount: redPendingWorks.length,
    lastLedgerImportAt: lastImportRow?.finished_at || lastImportRow?.started_at || null,
    heartbeats,
  });

  const attention = buildAttention({
    kbOpenAlerts,
    kbResolved24h,
    kbSummary,
    wbFaults: faultSnap.faults,
    redPendingWorks,
    draftReadyWorks,
    redCheckFailedRounds,
    now,
  });

  sendJson(res, 200, {
    ...attention,
    kb_state: kbHealth.state,
    heartbeats,
    lamp: attention.badge > 0 ? 'red' : 'green',
    lamp_text:
      attention.badge > 0
        ? `${attention.badge} 项需要你处理`
        : attention.auto_count > 0
          ? `AI 正在处理 ${attention.auto_count} 项`
          : '一切正常',
  });
}

export async function handleOpsHeartbeats(ctx, req, res, params, url) {
  ctx.auth.requireBrowserAuth(req);
  const slug = url.searchParams.get('slug') || '';
  const thresholdRaw = url.searchParams.get('threshold_hours');
  try {
    const result = evaluateHeartbeats(ctx.db, ctx.cfg, {
      slugFilter: slug,
      defaultThresholdHours: thresholdRaw || null,
      now: nowMs(),
    });
    sendJson(res, 200, result);
  } catch (err) {
    throw new WbError('INVALID_REQUEST', 400, String(err?.message || err));
  }
}
