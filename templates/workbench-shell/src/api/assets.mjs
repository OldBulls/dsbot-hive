import fs from 'node:fs';
import { resolveSafeAssetPath } from '../lib/paths.mjs';

export function parseSingleRange(rangeHeader, totalSize) {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=')) return { kind: 'full' };
  const spec = rangeHeader.slice(6).trim();
  if (spec.includes(',')) return { kind: 'full' }; // multi-range -> ignore, return 200 full
  const dash = spec.indexOf('-');
  if (dash < 0) return { kind: 'invalid' };
  const a = spec.slice(0, dash).trim();
  const b = spec.slice(dash + 1).trim();

  if (a === '' && b === '') return { kind: 'invalid' };
  if (a === '') {
    const suffix = Number(b);
    if (!Number.isInteger(suffix) || suffix <= 0) return { kind: 'invalid' };
    if (totalSize === 0) return { kind: 'invalid' };
    const start = Math.max(0, totalSize - suffix);
    return { kind: 'partial', start, end: totalSize - 1 };
  }
  const start = Number(a);
  if (!Number.isInteger(start) || start < 0 || start >= totalSize) return { kind: 'invalid' };
  if (b === '') {
    return { kind: 'partial', start, end: totalSize - 1 };
  }
  const end = Number(b);
  if (!Number.isInteger(end) || end < start) return { kind: 'invalid' };
  return { kind: 'partial', start, end: Math.min(end, totalSize - 1) };
}

export function handleGetAsset(ctx, req, res, params) {
  ctx.auth.requireBrowserAuth(req);
  const { absPath, stat, mime } = resolveSafeAssetPath(ctx.cfg, params.dir, params.rest, {
    checkMime: true,
  });

  const size = stat.size;
  const etag = `"${size}-${Math.trunc(stat.mtimeMs)}"`;
  const rangeRes = parseSingleRange(req.headers.range, size);

  if (rangeRes.kind === 'invalid') {
    res.writeHead(416, {
      'Content-Range': `bytes */${size}`,
      'Accept-Ranges': 'bytes',
      ETag: etag,
    });
    res.end();
    return;
  }

  const isHead = (req.method || 'GET').toUpperCase() === 'HEAD';
  if (rangeRes.kind === 'partial') {
    const { start, end } = rangeRes;
    const len = end - start + 1;
    res.writeHead(206, {
      'Content-Type': mime,
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': String(len),
      'Accept-Ranges': 'bytes',
      ETag: etag,
    });
    if (isHead) {
      res.end();
      return;
    }
    const stream = fs.createReadStream(absPath, { start, end });
    req.on('close', () => stream.destroy());
    stream.on('error', () => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
    stream.pipe(res);
    return;
  }

  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': String(size),
    'Accept-Ranges': 'bytes',
    ETag: etag,
  });
  if (isHead) {
    res.end();
    return;
  }
  const stream = fs.createReadStream(absPath);
  req.on('close', () => stream.destroy());
  stream.on('error', () => {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
  stream.pipe(res);
}
