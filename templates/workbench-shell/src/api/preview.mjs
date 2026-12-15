import fs from 'node:fs';
import { WbError } from '../http/errors.mjs';
import { resolveSafeAssetPath } from '../lib/paths.mjs';
import { renderWechatHtmlWithInlineImages } from '../lib/wechat-images.mjs';

export const WECHAT_PREVIEW_CSP =
  "sandbox; default-src 'none'; img-src 'self' data: https://mmbiz.qpic.cn; " +
  "style-src 'unsafe-inline'; font-src 'none'; frame-ancestors 'self'";

export function handleWechatPreview(ctx, req, res, params) {
  ctx.auth.requireBrowserAuth(req);
  const work = ctx.db
    .prepare('SELECT id, wechat_html_path, copy_path, assets_json, cover_path FROM works WHERE id = ?')
    .get(params.work_id);
  if (!work) {
    throw new WbError('NOT_FOUND', 404, `Work not found: ${params.work_id}`);
  }
  const rel = work.wechat_html_path;
  if (!rel) {
    throw new WbError('NOT_FOUND', 404, 'Work has no wechat_html_path');
  }
  const idx = rel.indexOf('/');
  if (idx <= 0) {
    throw new WbError('PATH_FORBIDDEN', 403, 'Invalid wechat_html_path');
  }
  const { absPath, ext } = resolveSafeAssetPath(ctx.cfg, rel.slice(0, idx), rel.slice(idx + 1), {
    checkMime: true,
  });
  if (ext !== '.html') {
    throw new WbError('PATH_FORBIDDEN', 403, 'WeChat preview only allows .html files');
  }
  const rawHtml = fs.readFileSync(absPath, 'utf8');
  const renderedHtml = renderWechatHtmlWithInlineImages(rawHtml, work, ctx.cfg);
  const htmlBuf = Buffer.from(renderedHtml, 'utf8');
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': String(htmlBuf.length),
    'Content-Security-Policy': WECHAT_PREVIEW_CSP,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
  });
  res.end(htmlBuf);
}
