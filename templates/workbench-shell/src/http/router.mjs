/**
 * 路由内核（通用层）
 *
 * 业务路由不写在这里：由 `src/routes/*.mjs` 导出路由数组，在 server.mjs 里注册。
 * 内核只负责：traceId、安全头、请求守卫、一次性票据、派发、写操作后的数据版本号跳变、统一错误出口。
 */
import { sendError, WbError } from './errors.mjs';
import { applySecurityHeaders, checkRequestGuards, isTrustedHttpsProxyRequest, readJsonBody } from './guard.mjs';
import { serveStatic } from './static.mjs';
import { ulid } from '../lib/ulid.mjs';
import { domainsForApiPath } from '../lib/data-version.mjs';

/** 把 { method, pattern, handler } 编译成带正则的路由项；`:name` 段自动变成命名捕获。 */
export function compileRoutes(routeTable = []) {
  return routeTable.map((route) => {
    const method = String(route.method || 'GET').toUpperCase();
    const pattern = String(route.pattern || '');
    const names = [];
    const regexSrc = pattern
      .split('/')
      .map((seg) => {
        if (seg.startsWith(':')) {
          names.push(seg.slice(1));
          return '(?<' + seg.slice(1) + '>[^/]+)';
        }
        if (seg === '*') {
          names.push('rest');
          return '(?<rest>.+)';
        }
        return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      })
      .join('/');
    return { method, pattern, regex: new RegExp('^' + regexSrc + '$'), names, handler: route.handler };
  });
}

/** 供业务路由表复用的登录/登出/身份三件套。 */
export function createAuthRoutes() {
  async function handleAuthLogin(ctx, req, res, params, url, traceId) {
    const { body } = await readJsonBody(req);
    const ip = req.socket?.remoteAddress || '127.0.0.1';
    const secure = isTrustedHttpsProxyRequest(req, ctx.cfg);
    const sess = ctx.auth.loginWithKey(body.key, ip, traceId, { secure });
    sendJsonWithCookie(res, 200, { role: sess.role, csrf_token: sess.csrf }, sess.cookie);
  }

  function handleAuthMe(ctx, req, res) {
    const sess = ctx.auth.authenticateSession(req);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ role: sess.role, csrf_token: sess.csrfToken }));
  }

  function handleAuthLogout(ctx, req, res, params, url, traceId) {
    const sess = ctx.auth.requireBrowserAuth(req);
    const secure = isTrustedHttpsProxyRequest(req, ctx.cfg);
    const clearCookie = ctx.auth.logout(sess.sidSha, { secure });
    ctx.audit.record({ traceId, actorRole: sess.role, actorLabel: sess.actorLabel, action: 'auth_logout', result: 'ok' });
    sendJsonWithCookie(res, 200, { ok: true }, clearCookie);
  }

  function sendJsonWithCookie(res, status, body, cookie) {
    const payload = Buffer.from(JSON.stringify(body), 'utf8');
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': String(payload.length),
      'Set-Cookie': cookie,
    });
    res.end(payload);
  }

  return [
    { method: 'POST', pattern: '/api/auth/login', handler: handleAuthLogin },
    { method: 'GET', pattern: '/api/auth/me', handler: handleAuthMe },
    { method: 'POST', pattern: '/api/auth/logout', handler: handleAuthLogout },
  ];
}

function decodeParams(match) {
  const params = {};
  if (!match.groups) return params;
  for (const [k, v] of Object.entries(match.groups)) {
    if (k === 'rest') {
      params[k] = v; // 原样保留，交给业务方做路径穿越校验
      continue;
    }
    try {
      params[k] = decodeURIComponent(v);
    } catch {
      throw new WbError('INVALID_REQUEST', 400, 'URL 编码不合法');
    }
  }
  return params;
}

/**
 * @param {object} ctx 需含 cfg / logger / auth / audit / routes / dataVersion（可选）/ publicDir（可选）
 */
export async function handleRequest(ctx, req, res) {
  const traceId = ulid();
  let url;
  try {
    url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
  } catch {
    applySecurityHeaders(res, { isApi: true, traceId });
    sendError(res, new WbError('INVALID_REQUEST', 400, 'URL 不合法'), traceId);
    return;
  }

  const isApi = url.pathname.startsWith('/api/');
  applySecurityHeaders(res, { isApi, traceId });

  try {
    checkRequestGuards(req, ctx.cfg);

    const rawPathPart = String(req.url || '/').split('?')[0];
    if (isApi && (/(?:^|\/)\.\.(?:\/|$)/.test(rawPathPart) || /%2e%2e/i.test(rawPathPart) || /%5c/i.test(rawPathPart) || rawPathPart.includes('\\') || /%00/i.test(rawPathPart))) {
      throw new WbError('INVALID_PATH', 400, '接口路径不允许包含路径穿越片段');
    }

    const method = (req.method || 'GET').toUpperCase();

    if (method === 'GET' && url.pathname === '/' && url.searchParams.has('key')) {
      const rawKey = url.searchParams.get('key') || '';
      const ip = req.socket?.remoteAddress || '127.0.0.1';
      const secure = isTrustedHttpsProxyRequest(req, ctx.cfg);
      const sess = ctx.auth.redeemLoginTicket(rawKey, ip, traceId, { secure });
      const headers = { Location: sess ? '/' : '/#/login', 'Cache-Control': 'no-store' };
      if (sess) headers['Set-Cookie'] = sess.cookie;
      res.writeHead(303, headers);
      res.end();
      return;
    }

    if (isApi) {
      for (const route of ctx.routes || []) {
        if (route.method !== method) continue;
        const match = route.regex.exec(url.pathname);
        if (!match) continue;
        await route.handler(ctx, req, res, decodeParams(match), url, traceId);
        if (method !== 'GET' && method !== 'HEAD' && !url.pathname.startsWith('/api/auth/') && res.statusCode < 400) {
          const resolver = ctx.domainsForApiPath || domainsForApiPath;
          ctx.dataVersion?.bump(resolver(url.pathname));
        }
        return;
      }
      throw new WbError('NOT_FOUND', 404, `未找到接口：${method} ${url.pathname}`);
    }

    if (method === 'GET' || method === 'HEAD') {
      if (serveStatic(req, res, url.pathname, ctx.publicDir || null)) return;
    }

    throw new WbError('NOT_FOUND', 404, `未找到资源：${url.pathname}`);
  } catch (err) {
    if (err instanceof WbError) {
      ctx.logger?.warn('请求被拒绝', {
        trace_id: traceId,
        method: req.method,
        path: url.pathname,
        code: err.code,
        status: err.status,
      });
      if (!res.headersSent) sendError(res, err, traceId);
      return;
    }
    ctx.logger?.error('未处理的服务端错误', {
      trace_id: traceId,
      method: req.method,
      path: url.pathname,
      stack: err?.stack || String(err),
    });
    if (!res.headersSent) {
      sendError(res, new WbError('INTERNAL_ERROR', 500, '服务内部错误'), traceId);
    }
  }
}
