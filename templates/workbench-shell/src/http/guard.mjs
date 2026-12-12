export const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MiB

export const BASE_CSP =
  "default-src 'self'; img-src 'self' data:; media-src 'self'; frame-src 'self'; " +
  "script-src 'self'; style-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; " +
  "frame-ancestors 'none'; form-action 'self'";

export class GuardError extends Error {
  constructor(code, status, message) {
    super(message);
    this.name = 'GuardError';
    this.code = code;
    this.status = status;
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

export function isTrustedHttpsProxyRequest(req, cfg) {
  const proto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (proto !== 'https') return false;
  const host = String(req.headers.host || '').trim().toLowerCase();
  if (!host || isLoopbackHost(host)) return false;
  const allowedHosts = new Set((cfg.allowedHosts || []).map((h) => String(h).toLowerCase()));
  return allowedHosts.has(host);
}

/**
 * Android 桌面全屏 PWA 启动时会发送 Sec-Fetch-Site: cross-site 的顶层无参文档导航请求。
 * 仅精确放行 GET/HEAD 对 `/` 或 `/index.html` 且不含查询参数的顶层 navigate/document 请求。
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
  const host = String(req.headers.host || '').trim().toLowerCase();
  const allowedHosts = new Set((cfg.allowedHosts || []).map((h) => String(h).toLowerCase()));
  if (!host || !allowedHosts.has(host)) {
    throw new GuardError('HOST_FORBIDDEN', 403, `未授权的主机头：${host || '空'}`);
  }

  const method = (req.method || 'GET').toUpperCase();
  const sfs = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (sfs === 'cross-site' && !isAllowedCrossSiteTopLevelDocNav(req, method)) {
    throw new GuardError('ORIGIN_FORBIDDEN', 403, '已拦截跨站请求');
  }

  const isRead = method === 'GET' || method === 'HEAD';
  if (!isRead) {
    const origin = req.headers.origin;
    if (origin !== undefined) {
      const expectedOrigin = isLoopbackHost(host) ? `http://${host}` : `https://${host}`;
      if (String(origin).toLowerCase() !== expectedOrigin) {
        throw new GuardError('ORIGIN_FORBIDDEN', 403, `未授权的来源：${origin}`);
      }
    }
    const ct = String(req.headers['content-type'] || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (ct !== 'application/json') {
      throw new GuardError(
        'UNSUPPORTED_MEDIA_TYPE',
        415,
        '写请求必须使用 Content-Type: application/json'
      );
    }
  }

  const clHeader = req.headers['content-length'];
  if (clHeader !== undefined) {
    const cl = Number(clHeader);
    if (!Number.isFinite(cl) || cl < 0) {
      throw new GuardError('INVALID_REQUEST', 400, '无效的 Content-Length');
    }
    if (cl > MAX_BODY_BYTES) {
      throw new GuardError('BODY_TOO_LARGE', 413, `请求体超过 ${MAX_BODY_BYTES} 字节上限`);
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
        reject(new GuardError('BODY_TOO_LARGE', 413, `请求体超过 ${MAX_BODY_BYTES} 字节上限`));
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
          reject(new GuardError('INVALID_REQUEST', 400, '请求体必须为 JSON 对象'));
          return;
        }
        resolve({ raw, body: parsed });
      } catch {
        reject(new GuardError('INVALID_REQUEST', 400, '请求体 JSON 格式错误'));
      }
    });

    req.on('error', (err) => {
      if (!aborted) reject(err);
    });
  });
}
