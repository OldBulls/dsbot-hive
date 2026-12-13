/**
 * 统一错误与响应出口（通用层，零业务耦合）
 *
 * 约定：
 * - 所有可预期错误抛 WbError(code, status, message, extra)；
 * - 中文 message 直接给用户看，code 给前端做分支；
 * - extra 会原样放进 error.detail，禁止放密钥或个人隐私。
 */
export class WbError extends Error {
  constructor(code, status, message, extra = null) {
    super(message);
    this.name = 'WbError';
    this.code = code;
    this.status = status;
    this.extra = extra;
  }
}

export function sendJson(res, status, body, extraHeaders = {}) {
  const payload = Buffer.from(JSON.stringify(body), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(payload.length),
    ...extraHeaders,
  });
  res.end(payload);
}

export function sendError(res, err, traceId) {
  const status = err instanceof WbError ? err.status : 500;
  const code = err instanceof WbError ? err.code : 'INTERNAL_ERROR';
  const message = err instanceof WbError ? err.message : '服务内部错误';
  const extraHeaders = {};
  if (err && err.retryAfter) {
    extraHeaders['Retry-After'] = String(err.retryAfter);
  }
  const errObj = { code, message, trace_id: traceId };
  if (err && err.extra && typeof err.extra === 'object') {
    errObj.detail = err.extra;
  }
  sendJson(res, status, { error: errObj }, extraHeaders);
}
