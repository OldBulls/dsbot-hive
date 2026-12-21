import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { sendError, sendJson, WbError } from './errors.mjs';
import { applySecurityHeaders, checkRequestGuards, isTrustedHttpsProxyRequest, readJsonBody } from './guard.mjs';
import { serveStatic } from './static.mjs';
import { ulid } from '../lib/ulid.mjs';
import { handleGetAsset } from '../api/assets.mjs';
import { handleWechatPreview } from '../api/preview.mjs';
import {
  handleCancelIdeaWork,
  handleCheckAllWorks,
  handleCheckWork,
  handleFixCompliance,
  handleConfirmLiveWorks,
  handleDispatchWork,
  handleGetWork,
  handleListWorks,
  handleLiveDetectStatus,
  handlePatchWork,
  handleRecordLive,
  handleReviewArchiveWork,
  handleUndoAutoPublish,
  handleWorksProductionQueue,
} from '../api/works.mjs';
import { handleOverview } from '../api/overview.mjs';
import { handleUpsertFollowers } from '../api/followers.mjs';
import { handleCalendar } from '../api/calendar.mjs';
import { handleCreateLead, handleListLeads, handlePatchLead } from '../api/leads.mjs';
import { handleListZhihuQuestions, handlePatchZhihuQuestion } from '../api/zhihu.mjs';
import {
  handleAutoPickInspirations,
  handleConvertInspiration,
  handleDeepWatchInspiration,
  handleIgnoreInspiration,
  handleKbAsset,
  handleKbInspirationDetail,
  handleKbInspirations,
  handleKbSearch,
  handleUnignoreInspiration,
  handleWorkRetro,
} from '../api/kb.mjs';
import {
  handleHealth,
  handlePublicConfig,
  handleSystemCapabilities,
  handleSystemHealth,
  handleSystemVersion,
} from '../api/system.mjs';
import { createDomainResolver } from '../lib/data-version.mjs';
import {
  handleOpsActions,
  handleOpsAlertAck,
  handleOpsAlerts,
  handleOpsAlertsAckAll,
  handleOpsAttention,
  handleOpsAutomation,
  handleOpsBreakerReset,
  handleOpsDeepWatchByUrl,
  handleOpsFaults,
  handleOpsHeartbeats,
  handleOpsJobReplay,
  handleOpsJobs,
  handleOpsJobsReplayAll,
  handleOpsLoginCancel,
  handleOpsLoginStart,
  handleOpsLoginStatus,
  handleOpsLoginVerify,
  handleOpsMediaIngestRecent,
  handleOpsMediaIngestUrl,
  handleOpsOutboxRetryAll,
  handleOpsRedCheckScheduleGet,
  handleOpsRedCheckScheduleUpdate,
  handleOpsSyncDryRun,
  handleOpsSyncStatus,
  handleOpsVideoKeywords,
  handleOpsVideoModeGet,
  handleOpsVideoModeSwitch,
  handleOpsVideoRecheck,
} from '../api/ops.mjs';
import {
  handleBotGetHeartbeats,
  handleBotPatchWork,
  handleBotRiskReview,
  handleBotPrefillCheck,
  handleBotPostHeartbeat,
  handleBotPostLead,
  handleBotPostMetrics,
  handleBotPostZhihuQuestion,
  handleBotPutSnapshot,
  handleBotUpsertWork,
} from '../api/bot.mjs';

const resolveApiDomains = createDomainResolver(
  [
    { prefix: '/api/works', domains: ['overview', 'works', 'calendar', 'ops'] },
    { prefix: '/api/bot/works', domains: ['overview', 'works', 'calendar', 'ops'] },
    { prefix: '/api/metrics/followers', domains: ['overview'] },
    { prefix: '/api/bot/metrics', domains: ['overview'] },
    { prefix: '/api/qa', domains: ['overview', 'zhihu', 'qa'] },
    { prefix: '/api/zhihu', domains: ['overview', 'zhihu', 'qa'] },
    { prefix: '/api/leads', domains: ['overview', 'zhihu', 'qa'] },
    { prefix: '/api/bot/leads', domains: ['overview', 'zhihu', 'qa'] },
    { prefix: '/api/bot/qa', domains: ['overview', 'zhihu', 'qa'] },
    { prefix: '/api/bot/zhihu', domains: ['overview', 'zhihu', 'qa'] },
    { prefix: '/api/kb/inspirations', domains: ['inspirations', 'works', 'overview', 'ops'] },
    { prefix: '/api/inspiration/', domains: ['inspirations', 'works', 'overview', 'ops'] },
    { prefix: '/api/ops/import', domains: ['overview', 'works', 'calendar', 'zhihu', 'qa', 'ops'] },
    { prefix: '/api/ops', domains: ['ops', 'overview'] },
    { prefix: '/api/bot/heartbeats', domains: ['ops', 'overview'] },
  ],
  ['overview']
);

async function handleAuthLogin(ctx, req, res, params, url, traceId) {
  const { body } = await readJsonBody(req);
  const ip = req.socket?.remoteAddress || '127.0.0.1';
  const secure = isTrustedHttpsProxyRequest(req, ctx.cfg);
  const sess = ctx.auth.loginWithKey(body.key, ip, traceId, { secure });
  sendJson(
    res,
    200,
    { role: sess.role, csrf_token: sess.csrf },
    { 'Set-Cookie': sess.cookie }
  );
}

function handleAuthMe(ctx, req, res) {
  const sess = ctx.auth.authenticateSession(req);
  sendJson(res, 200, { role: sess.role, csrf_token: sess.csrfToken });
}

function handleAuthLogout(ctx, req, res, params, url, traceId) {
  const sess = ctx.auth.requireBrowserAuth(req);
  const secure = isTrustedHttpsProxyRequest(req, ctx.cfg);
  const clearCookie = ctx.auth.logout(sess.sidSha, { secure });
  ctx.audit.record({
    traceId,
    actorRole: sess.role,
    actorLabel: sess.actorLabel,
    action: 'auth_logout',
    result: 'ok',
  });
  sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearCookie });
}

// 可选加载私有路由层（公开母版不含 src/private/ 时静默跳过）
let PRIVATE_ROUTES = [];
const PRIVATE_OPS_FILE = fileURLToPath(new URL('../private/ops-private.mjs', import.meta.url));
if (fs.existsSync(PRIVATE_OPS_FILE)) {
  const privMod = await import('../private/ops-private.mjs');
  if (Array.isArray(privMod.PRIVATE_ROUTES)) {
    PRIVATE_ROUTES = privMod.PRIVATE_ROUTES;
  }
}

// 约定式加载用户自定义业务路由（src/routes/*.mjs 导出 routes 数组，兼容 1.x 搬迁路由）
const USER_ROUTES = [];
const USER_ROUTES_DIR = fileURLToPath(new URL('../routes', import.meta.url));
if (fs.existsSync(USER_ROUTES_DIR)) {
  for (const fname of fs.readdirSync(USER_ROUTES_DIR).filter((f) => f.endsWith('.mjs')).sort()) {
    try {
      const mod = await import(pathToFileURL(path.join(USER_ROUTES_DIR, fname)).href);
      const list = Array.isArray(mod.routes) ? mod.routes : Array.isArray(mod.default) ? mod.default : [];
      for (const item of list) {
        if (!item || typeof item.handler !== 'function') continue;
        const method = String(item.method || 'GET').toUpperCase();
        const pattern = String(item.pattern || item.path || '');
        const regex =
          item.regex instanceof RegExp
            ? item.regex
            : pattern
              ? new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:([A-Za-z0-9_]+)/g, '(?<$1>[^/]+)')}$`)
              : null;
        if (regex) USER_ROUTES.push({ method, pattern, regex, handler: item.handler });
      }
    } catch {
      // 用户扩展路由异常不阻断核心路由启动
    }
  }
}

// Explicit static route table (statically audited: zero publish / post_to / submit_draft routes)
export const ROUTES = [
  { method: 'POST', pattern: '/api/auth/login', regex: /^\/api\/auth\/login$/, handler: handleAuthLogin },
  { method: 'GET', pattern: '/api/auth/me', regex: /^\/api\/auth\/me$/, handler: handleAuthMe },
  { method: 'POST', pattern: '/api/auth/logout', regex: /^\/api\/auth\/logout$/, handler: handleAuthLogout },

  { method: 'GET', pattern: '/api/overview', regex: /^\/api\/overview$/, handler: handleOverview },
  { method: 'GET', pattern: '/api/calendar', regex: /^\/api\/calendar$/, handler: handleCalendar },

  { method: 'GET', pattern: '/api/works', regex: /^\/api\/works$/, handler: handleListWorks },
  { method: 'GET', pattern: '/api/works/production-queue', regex: /^\/api\/works\/production-queue$/, handler: handleWorksProductionQueue },
  { method: 'GET', pattern: '/api/works/live-detect-status', regex: /^\/api\/works\/live-detect-status$/, handler: handleLiveDetectStatus },
  { method: 'POST', pattern: '/api/works/confirm-live', regex: /^\/api\/works\/confirm-live$/, handler: handleConfirmLiveWorks },
  { method: 'POST', pattern: '/api/works/check-all', regex: /^\/api\/works\/check-all$/, handler: handleCheckAllWorks },
  { method: 'GET', pattern: '/api/works/:id', regex: /^\/api\/works\/(?<id>[^/]+)$/, handler: handleGetWork },
  { method: 'PATCH', pattern: '/api/works/:id', regex: /^\/api\/works\/(?<id>[^/]+)$/, handler: handlePatchWork },
  { method: 'POST', pattern: '/api/works/:id/check', regex: /^\/api\/works\/(?<id>[^/]+)\/check$/, handler: handleCheckWork },
  { method: 'POST', pattern: '/api/works/:id/dispatch', regex: /^\/api\/works\/(?<id>[^/]+)\/dispatch$/, handler: handleDispatchWork },
  { method: 'POST', pattern: '/api/works/:id/record-live', regex: /^\/api\/works\/(?<id>[^/]+)\/record-live$/, handler: handleRecordLive },
  { method: 'POST', pattern: '/api/works/:id/undo-auto-publish', regex: /^\/api\/works\/(?<id>[^/]+)\/undo-auto-publish$/, handler: handleUndoAutoPublish },
  { method: 'POST', pattern: '/api/works/:id/review-archive', regex: /^\/api\/works\/(?<id>[^/]+)\/review-archive$/, handler: handleReviewArchiveWork },
  { method: 'POST', pattern: '/api/works/:id/retro', regex: /^\/api\/works\/(?<id>[^/]+)\/retro$/, handler: handleWorkRetro },
  { method: 'POST', pattern: '/api/works/:id/cancel-idea', regex: /^\/api\/works\/(?<id>[^/]+)\/cancel-idea$/, handler: handleCancelIdeaWork },
  { method: 'POST', pattern: '/api/works/:id/fix-compliance', regex: /^\/api\/works\/(?<id>[^/]+)\/fix-compliance$/, handler: handleFixCompliance },

  { method: 'GET', pattern: '/api/leads', regex: /^\/api\/leads$/, handler: handleListLeads },
  { method: 'POST', pattern: '/api/leads', regex: /^\/api\/leads$/, handler: handleCreateLead },
  { method: 'PATCH', pattern: '/api/leads/:id', regex: /^\/api\/leads\/(?<id>[^/]+)$/, handler: handlePatchLead },

  { method: 'GET', pattern: '/api/qa/questions', regex: /^\/api\/qa\/questions$/, handler: handleListZhihuQuestions },
  {
    method: 'PATCH',
    pattern: '/api/qa/questions/:id',
    regex: /^\/api\/qa\/questions\/(?<id>[^/]+)$/,
    handler: handlePatchZhihuQuestion,
  },
  { method: 'GET', pattern: '/api/zhihu/questions', regex: /^\/api\/zhihu\/questions$/, handler: handleListZhihuQuestions },
  {
    method: 'PATCH',
    pattern: '/api/zhihu/questions/:id',
    regex: /^\/api\/zhihu\/questions\/(?<id>[^/]+)$/,
    handler: handlePatchZhihuQuestion,
  },

  { method: 'GET', pattern: '/api/kb/inspirations', regex: /^\/api\/kb\/inspirations$/, handler: handleKbInspirations },
  { method: 'GET', pattern: '/api/kb/asset', regex: /^\/api\/kb\/asset$/, handler: handleKbAsset },
  { method: 'HEAD', pattern: '/api/kb/asset', regex: /^\/api\/kb\/asset$/, handler: handleKbAsset },
  {
    method: 'GET',
    pattern: '/api/kb/inspirations/:docId/detail',
    regex: /^\/api\/kb\/inspirations\/(?<docId>[^/]+)\/detail$/,
    handler: handleKbInspirationDetail,
  },
  { method: 'GET', pattern: '/api/kb/search', regex: /^\/api\/kb\/search$/, handler: handleKbSearch },
  {
    method: 'POST',
    pattern: '/api/kb/inspirations/:docId/convert',
    regex: /^\/api\/kb\/inspirations\/(?<docId>[^/]+)\/convert$/,
    handler: handleConvertInspiration,
  },
  {
    method: 'POST',
    pattern: '/api/kb/inspirations/:docId/ignore',
    regex: /^\/api\/kb\/inspirations\/(?<docId>[^/]+)\/ignore$/,
    handler: handleIgnoreInspiration,
  },
  {
    method: 'DELETE',
    pattern: '/api/kb/inspirations/:docId/ignore',
    regex: /^\/api\/kb\/inspirations\/(?<docId>[^/]+)\/ignore$/,
    handler: handleUnignoreInspiration,
  },
  {
    method: 'POST',
    pattern: '/api/kb/inspirations/:docId/deep-watch',
    regex: /^\/api\/kb\/inspirations\/(?<docId>[^/]+)\/deep-watch$/,
    handler: handleDeepWatchInspiration,
  },
  {
    method: 'POST',
    pattern: '/api/inspiration/auto-pick',
    regex: /^\/api\/inspiration\/auto-pick$/,
    handler: handleAutoPickInspirations,
  },

  { method: 'GET', pattern: '/api/health', regex: /^\/api\/health$/, handler: handleHealth },
  { method: 'GET', pattern: '/api/config/public', regex: /^\/api\/config\/public$/, handler: handlePublicConfig },
  { method: 'GET', pattern: '/api/system/capabilities', regex: /^\/api\/system\/capabilities$/, handler: handleSystemCapabilities },
  { method: 'GET', pattern: '/api/system/health', regex: /^\/api\/system\/health$/, handler: handleSystemHealth },
  { method: 'GET', pattern: '/api/system/version', regex: /^\/api\/system\/version$/, handler: handleSystemVersion },
  { method: 'POST', pattern: '/api/metrics/followers', regex: /^\/api\/metrics\/followers$/, handler: handleUpsertFollowers },

  // Ops & Self-Heal BFF (adapterized)
  { method: 'GET', pattern: '/api/ops/faults', regex: /^\/api\/ops\/faults$/, handler: handleOpsFaults },
  { method: 'GET', pattern: '/api/ops/attention', regex: /^\/api\/ops\/attention$/, handler: handleOpsAttention },
  { method: 'GET', pattern: '/api/ops/automation', regex: /^\/api\/ops\/automation$/, handler: handleOpsAutomation },
  { method: 'GET', pattern: '/api/ops/heartbeats', regex: /^\/api\/ops\/heartbeats$/, handler: handleOpsHeartbeats },
  { method: 'POST', pattern: '/api/ops/ingest/media-url', regex: /^\/api\/ops\/ingest\/media-url$/, handler: handleOpsMediaIngestUrl },
  { method: 'GET', pattern: '/api/ops/ingest/media-url/recent', regex: /^\/api\/ops\/ingest\/media-url\/recent$/, handler: handleOpsMediaIngestRecent },
  { method: 'GET', pattern: '/api/ops/sync', regex: /^\/api\/ops\/sync$/, handler: handleOpsSyncStatus },
  { method: 'GET', pattern: '/api/ops/actions', regex: /^\/api\/ops\/actions$/, handler: handleOpsActions },
  {
    method: 'POST',
    pattern: '/api/ops/login/:platform/start',
    regex: /^\/api\/ops\/login\/(?<platform>[^/]+)\/start$/,
    handler: handleOpsLoginStart,
  },
  {
    method: 'GET',
    pattern: '/api/ops/login/:platform/status',
    regex: /^\/api\/ops\/login\/(?<platform>[^/]+)\/status$/,
    handler: handleOpsLoginStatus,
  },
  {
    method: 'POST',
    pattern: '/api/ops/login/:platform/verify',
    regex: /^\/api\/ops\/login\/(?<platform>[^/]+)\/verify$/,
    handler: handleOpsLoginVerify,
  },
  {
    method: 'POST',
    pattern: '/api/ops/login/:platform/cancel',
    regex: /^\/api\/ops\/login\/(?<platform>[^/]+)\/cancel$/,
    handler: handleOpsLoginCancel,
  },
  {
    method: 'POST',
    pattern: '/api/ops/breaker/:platform/reset',
    regex: /^\/api\/ops\/breaker\/(?<platform>[^/]+)\/reset$/,
    handler: handleOpsBreakerReset,
  },
  {
    method: 'POST',
    pattern: '/api/ops/sync/:platform/dry-run',
    regex: /^\/api\/ops\/sync\/(?<platform>[^/]+)\/dry-run$/,
    handler: handleOpsSyncDryRun,
  },
  { method: 'GET', pattern: '/api/ops/alerts', regex: /^\/api\/ops\/alerts$/, handler: handleOpsAlerts },
  { method: 'POST', pattern: '/api/ops/alerts/ack-all', regex: /^\/api\/ops\/alerts\/ack-all$/, handler: handleOpsAlertsAckAll },
  {
    method: 'POST',
    pattern: '/api/ops/alerts/:id/ack',
    regex: /^\/api\/ops\/alerts\/(?<id>[^/]+)\/ack$/,
    handler: handleOpsAlertAck,
  },
  { method: 'GET', pattern: '/api/ops/jobs', regex: /^\/api\/ops\/jobs$/, handler: handleOpsJobs },
  { method: 'POST', pattern: '/api/ops/jobs/replay-all', regex: /^\/api\/ops\/jobs\/replay-all$/, handler: handleOpsJobsReplayAll },
  {
    method: 'POST',
    pattern: '/api/ops/jobs/:id/replay',
    regex: /^\/api\/ops\/jobs\/(?<id>[^/]+)\/replay$/,
    handler: handleOpsJobReplay,
  },
  { method: 'POST', pattern: '/api/ops/outbox/retry-all', regex: /^\/api\/ops\/outbox\/retry-all$/, handler: handleOpsOutboxRetryAll },
  { method: 'GET', pattern: '/api/ops/video-mode', regex: /^\/api\/ops\/video-mode$/, handler: (ctx, req, res) =>
    handleOpsVideoModeGet(ctx, req, res, PRIVATE_ROUTES.some(r => r.method === 'POST' && r.pattern === '/api/ops/video-mode/repair')) },
  { method: 'POST', pattern: '/api/ops/video-mode', regex: /^\/api\/ops\/video-mode$/, handler: handleOpsVideoModeSwitch },
  { method: 'POST', pattern: '/api/ops/video-mode/recheck', regex: /^\/api\/ops\/video-mode\/recheck$/, handler: handleOpsVideoRecheck },
  { method: 'POST', pattern: '/api/ops/video-keywords', regex: /^\/api\/ops\/video-keywords$/, handler: handleOpsVideoKeywords },
  { method: 'POST', pattern: '/api/ops/media/deep-watch-url', regex: /^\/api\/ops\/media\/deep-watch-url$/, handler: handleOpsDeepWatchByUrl },
  { method: 'GET', pattern: '/api/ops/red-check-schedule', regex: /^\/api\/ops\/red-check-schedule$/, handler: handleOpsRedCheckScheduleGet },
  { method: 'POST', pattern: '/api/ops/red-check-schedule', regex: /^\/api\/ops\/red-check-schedule$/, handler: handleOpsRedCheckScheduleUpdate },

  {
    method: 'GET',
    pattern: '/api/preview/wechat/:work_id',
    regex: /^\/api\/preview\/wechat\/(?<work_id>[^/]+)$/,
    handler: handleWechatPreview,
  },
  {
    method: 'GET',
    pattern: '/api/assets/:dir/*',
    regex: /^\/api\/assets\/(?<dir>[^/]+)\/(?<rest>.+)$/,
    handler: handleGetAsset,
  },

  // Bot write endpoints (Bearer bot_key + X-Bot-Name + Idempotency-Key)
  { method: 'POST', pattern: '/api/bot/works', regex: /^\/api\/bot\/works$/, handler: handleBotUpsertWork },
  { method: 'POST', pattern: '/api/bot/works/:id/risk-review', regex: /^\/api\/bot\/works\/(?<id>[^/]+)\/risk-review$/, handler: handleBotRiskReview },
  { method: 'GET', pattern: '/api/bot/works/:id/prefill-check', regex: /^\/api\/bot\/works\/(?<id>[^/]+)\/prefill-check$/, handler: handleBotPrefillCheck },
  { method: 'PATCH', pattern: '/api/bot/works/:id', regex: /^\/api\/bot\/works\/(?<id>[^/]+)$/, handler: handleBotPatchWork },
  { method: 'POST', pattern: '/api/bot/metrics', regex: /^\/api\/bot\/metrics$/, handler: handleBotPostMetrics },
  { method: 'POST', pattern: '/api/bot/leads', regex: /^\/api\/bot\/leads$/, handler: handleBotPostLead },
  {
    method: 'POST',
    pattern: '/api/bot/qa-questions',
    regex: /^\/api\/bot\/qa-questions$/,
    handler: handleBotPostZhihuQuestion,
  },
  {
    method: 'POST',
    pattern: '/api/bot/zhihu-questions',
    regex: /^\/api\/bot\/zhihu-questions$/,
    handler: handleBotPostZhihuQuestion,
  },
  {
    method: 'PUT',
    pattern: '/api/bot/snapshots/:kind',
    regex: /^\/api\/bot\/snapshots\/(?<kind>[^/]+)$/,
    handler: handleBotPutSnapshot,
  },
  { method: 'GET', pattern: '/api/bot/heartbeats', regex: /^\/api\/bot\/heartbeats$/, handler: handleBotGetHeartbeats },
  { method: 'POST', pattern: '/api/bot/heartbeats', regex: /^\/api\/bot\/heartbeats$/, handler: handleBotPostHeartbeat },

  ...PRIVATE_ROUTES,
  ...USER_ROUTES,
];

export async function handleRequest(ctx, req, res) {
  const traceId = ulid();
  let url;
  try {
    const fallbackPort = Number(ctx.cfg?.listen?.port || 8788);
    url = new URL(req.url || '/', `http://${req.headers.host || `127.0.0.1:${fallbackPort}`}`);
  } catch {
    applySecurityHeaders(res, { isApi: true, traceId });
    sendError(res, new WbError('INVALID_REQUEST', 400, 'Malformed URL'), traceId);
    return;
  }

  const isApi = url.pathname.startsWith('/api/');
  applySecurityHeaders(res, { isApi, traceId });

  try {
    checkRequestGuards(req, ctx.cfg);

    const rawPathPart = String(req.url || '/').split('?')[0];
    if (
      rawPathPart.startsWith('/api/assets/') &&
      (/(?:^|\/)\.\.(?:\/|$)/.test(rawPathPart) ||
        /%2e%2e/i.test(rawPathPart) ||
        /%5c/i.test(rawPathPart) ||
        rawPathPart.includes('\\') ||
        /%00/i.test(rawPathPart))
    ) {
      ctx.auth.requireBrowserAuth(req);
      throw new WbError('INVALID_PATH', 400, 'Path traversal is not allowed');
    }

    const method = (req.method || 'GET').toUpperCase();

    if (method === 'GET' && url.pathname === '/' && url.searchParams.has('key')) {
      const rawKey = url.searchParams.get('key') || '';
      const ip = req.socket?.remoteAddress || '127.0.0.1';
      const secure = isTrustedHttpsProxyRequest(req, ctx.cfg);
      const sess = ctx.auth.redeemLoginTicket(rawKey, ip, traceId, { secure });
      const headers = {
        Location: sess ? '/' : '/#/login',
        'Cache-Control': 'no-store',
      };
      if (sess) headers['Set-Cookie'] = sess.cookie;
      res.writeHead(303, headers);
      res.end();
      return;
    }

    if (isApi) {
      for (const route of ROUTES) {
        if (route.method !== method) continue;
        const m = route.regex.exec(url.pathname);
        if (!m) continue;
        const params = {};
        if (m.groups) {
          for (const [k, v] of Object.entries(m.groups)) {
            if (k === 'rest') {
              params[k] = v;
            } else {
              try {
                params[k] = decodeURIComponent(v);
              } catch {
                throw new WbError('INVALID_REQUEST', 400, 'Malformed URL encoding');
              }
            }
          }
        }
        await route.handler(ctx, req, res, params, url, traceId);
        if (
          method !== 'GET' &&
          method !== 'HEAD' &&
          !url.pathname.startsWith('/api/auth/') &&
          res.statusCode < 400
        ) {
          ctx.dataVersion?.bump(resolveApiDomains(url.pathname));
        }
        return;
      }
      throw new WbError('NOT_FOUND', 404, `Route not found: ${method} ${url.pathname}`);
    }

    if (method === 'GET' || method === 'HEAD') {
      if (url.pathname === '/manifest.webmanifest') {
        const mfPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'manifest.webmanifest');
        const baseMf = JSON.parse(fs.readFileSync(mfPath, 'utf8'));
        const brand = ctx.cfg?.brand || {};
        const merged = {
          ...baseMf,
          name: String(brand.subtitle || baseMf.name || '内容增长工作台'),
          short_name: String(brand.name || baseMf.short_name || '我的工作台'),
        };
        const buf = Buffer.from(JSON.stringify(merged, null, 2), 'utf8');
        const etag = `"${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16)}"`;
        if (String(req.headers['if-none-match'] || '').includes(etag)) {
          res.writeHead(304, { 'Cache-Control': 'no-cache', ETag: etag });
          res.end();
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'application/manifest+json; charset=utf-8',
          'Content-Length': String(buf.length),
          'Cache-Control': 'no-cache',
          ETag: etag,
        });
        if (method === 'HEAD') res.end();
        else res.end(buf);
        return;
      }
      if (serveStatic(req, res, url.pathname)) return;
    }

    throw new WbError('NOT_FOUND', 404, `Not found: ${url.pathname}`);
  } catch (err) {
    if (err instanceof WbError) {
      ctx.logger?.warn('request error', {
        trace_id: traceId,
        method: req.method,
        path: url.pathname,
        code: err.code,
        status: err.status,
      });
      if (!res.headersSent) sendError(res, err, traceId);
      return;
    }
    ctx.logger?.error('unhandled 500 error', {
      trace_id: traceId,
      method: req.method,
      path: url.pathname,
      stack: err?.stack || String(err),
    });
    if (!res.headersSent) {
      sendError(res, new WbError('INTERNAL_ERROR', 500, 'Internal server error'), traceId);
    }
  }
}
