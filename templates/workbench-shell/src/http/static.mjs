/**
 * 静态资源与 PWA 外壳（通用层）
 *
 * 红线：只发白名单扩展名、只发 public/ 真实路径内的普通文件、ETag 强校验、HTML/JS/CSS 一律 no-cache。
 * 业务页面全部走同一个 index.html 外壳，不需要在本文件里加任何业务分支。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public');

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
};

const REVALIDATE_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.webmanifest']);

function matchesIfNoneMatch(headerVal, etag) {
  if (!headerVal) return false;
  return String(headerVal)
    .split(',')
    .some((part) => {
      const tag = part.trim().replace(/^W\//, '');
      return tag === etag || tag === '*';
    });
}

export function resolvePublicDir(publicDir) {
  const dir = publicDir ? path.resolve(publicDir) : DEFAULT_PUBLIC_DIR;
  return { dir, real: fs.realpathSync(dir) };
}

export function serveStatic(req, res, pathname, publicDir = null) {
  const rawPath = String(req.url || '/').split('?')[0];
  if (
    /(?:^|\/)\.\.(?:\/|$)/.test(rawPath) ||
    /%2e%2e/i.test(rawPath) ||
    /%5c/i.test(rawPath) ||
    rawPath.includes('\\') ||
    /%00/i.test(rawPath)
  ) {
    return false;
  }
  const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  if (rel.includes('..') || rel.includes('\0') || rel.includes('\\')) return false;

  const { dir, real } = resolvePublicDir(publicDir);
  const full = path.resolve(dir, rel);
  if (!full.startsWith(dir + path.sep)) return false;
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return false;
  const realFull = fs.realpathSync(full);
  if (!realFull.startsWith(real + path.sep)) return false;

  const ext = path.extname(realFull).toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(MIME_MAP, ext)) return false;

  const buf = fs.readFileSync(realFull);
  const headers = {
    'Content-Type': MIME_MAP[ext],
    'Content-Length': String(buf.length),
  };
  if (REVALIDATE_EXTS.has(ext)) {
    const etag = `"${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16)}"`;
    headers['Cache-Control'] = 'no-cache';
    headers.ETag = etag;
    if (matchesIfNoneMatch(req.headers['if-none-match'], etag)) {
      res.writeHead(304, { 'Cache-Control': 'no-cache', ETag: etag });
      res.end();
      return true;
    }
  }
  res.writeHead(200, headers);
  if ((req.method || 'GET').toUpperCase() === 'HEAD') res.end();
  else res.end(buf);
  return true;
}
