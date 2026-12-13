/**
 * 请求守卫（通用层）
 *
 * 覆盖：Host 白名单、跨站请求拦截、写请求 Origin / Content-Type 校验、body 体积上限。
 * 依赖方向：本文件只认 WbError 与一个「allowedHosts 数组」的来源（cfg.allowed_hosts 或 cfg.allowedHosts）。
 */
import { WbError } from './errors.mjs';

export const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MiB

export const BASE_CSP =
  "default-src 'self'; img-src 'self' data:; media-src 'self'; frame-src 'self'; " +
  "script-src 'self'; style-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; " +
  "frame-ancestors 'none'; form-action 'self'";

/** 兼容旧调用方的错误类型：本质仍是 WbError，便于统一出口。 */
export class GuardError extends WbError {
  constructor(code, status, message) {
    super(code, status, message);
    this.name = 'GuardError';
  }
}

export function applySecurityHeaders(res, { isApi = false, traceId = '' } = {}) {
  if (traceId) res.setHeader('X-Trace-Id', traceId);
  res.setHeader('Content-Security-Policy', BASE_CSP);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (isApi) {
    res.setHeader('Cache-Control', 'no-store');
  }
}

export function isLoopbackHost(host) {
  return /^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(String(host || '').trim());
}

/** 同时兼容 cfg.allowed_hosts（下划线）与 cfg.allowedHosts（驼峰）两种配置写法。 */
export function readAllowedHosts(cfg) {
  const list = cfg?.allowed_hosts ?? cfg?.allowedHosts ?? [];
  return Array.isArray(list) ? list.map((h) => String(h).toLowerCase()) : [];
}

export function isTrustedHttpsProxyRequest(req, cfg) {
  const proto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (proto !== 'https') return false;
  const host = String(req.headers.host || '').trim().toLowerCase();
  if (!host || isLoopbackHost(host)) return false;
  return new Set(readAllowedHosts(cfg)).has(host);
}

/**
 * 安卓桌面全屏 PWA 冷启动会带 Sec-Fetch-Site: cross-site 的顶层文档导航。
 * 只精确放行 GET/HEAD 对 `/` 或 `/index.html`、且带查询参数即拒的导航请求。
 */
function isAllowedCrossSiteTopLevelDocNav(req, method) {
  if (method !== 'GET' && method !== 'HEAD') return false;
  const mode = String(req.headers['sec-fetch-mode'] || '').toLowerCase();
  const dest = String(req.headers['sec-fetch-dest'] || '').toLowerCase();
  if (mode !== 'navigate' || dest !== 'document') return false;
  const rawUrl = String(req.url || '');
  if (rawUrl.includes('?')) return false;
  if (rawUrl !== '/' && rawUrl !== '/index.html') return false;
  try {
    const parsed = new URL(rawUrl, 'http://localhost');
    return (parsed.pathname === '/' || parsed.pathname === '/index.html') && parsed.search === '';
  } catch {
    return false;
  }
}

export function checkRequestGuards(req, cfg) {
  const host = String(req.headers.host || '').toLowerCase();
  if (!new Set(readAllowedHosts(cfg)).has(host)) {
    throw new GuardError('HOST_FORBIDDEN', 403, `未授权的 Host：${host}`);
  }

  const method = (req.method || 'GET').toUpperCase();
  const sfs = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (sfs === 'cross-site' && !isAllowedCrossSiteTopLevelDocNav(req, method)) {
    throw new GuardError('ORIGIN_FORBIDDEN', 403, '跨站请求已被拦截');
  }

  const isRead = method === 'GET' || method === 'HEAD';
  if (!isRead) {
    const origin = req.headers.origin;
    if (origin !== undefined) {
      const expectedOrigin = isLoopbackHost(host) ? `http://${host}` : `https://${host}`;
      if (String(origin).toLowerCase() !== expectedOrigin) {
        throw new GuardError('ORIGIN_FORBIDDEN', 403, `来源不被允许：${origin}`);
      }
    }
    const ct = String(req.headers['content-type'] || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (ct !== 'application/json') {
      throw new GuardError('UNSUPPORTED_MEDIA_TYPE', 415, '写请求必须使用 Content-Type: application/json');
    }
  }

  const clHeader = req.headers['content-length'];
  if (clHeader !== undefined) {
    const cl = Number(clHeader);
    if (!Number.isFinite(cl) || cl < 0) {
      throw new GuardError('INVALID_REQUEST', 400, 'Content-Length 不合法');
    }
    if (cl > MAX_BODY_BYTES) {
      throw new GuardError('BODY_TOO_LARGE', 413, `请求体超过 ${MAX_BODY_BYTES} 字节`);
    }
  }
}

export async function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        aborted = true;
        req.pause();
        reject(new WbError('BODY_TOO_LARGE', 413, `请求体超过 ${MAX_BODY_BYTES} 字节`));
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (aborted) return;
      const raw = Buffer.concat(chunks);
      if (raw.length === 0) {
        resolve({ raw, body: {} });
        return;
      }
      try {
        const parsed = JSON.parse(raw.toString('utf8'));
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new WbError('INVALID_REQUEST', 400, 'JSON 请求体必须是对象'));
          return;
        }
        resolve({ raw, body: parsed });
      } catch {
        reject(new WbError('INVALID_REQUEST', 400, 'JSON 请求体解析失败'));
      }
    });

    req.on('error', (err) => {
      if (!aborted) reject(err);
    });
  });
}
