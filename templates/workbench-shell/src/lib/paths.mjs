import fs from 'node:fs';
import path from 'node:path';
import { WbError } from '../http/errors.mjs';

export const ASSET_MIME_WHITELIST = Object.freeze({
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.html': 'text/plain; charset=utf-8',
});

export function validateRelSegments(rawRel) {
  if (typeof rawRel !== 'string' || rawRel.length === 0) {
    throw new WbError('INVALID_PATH', 400, 'Empty path');
  }
  let decoded;
  try {
    decoded = decodeURIComponent(rawRel);
  } catch {
    throw new WbError('INVALID_PATH', 400, 'Malformed URI encoding');
  }
  if (
    decoded.includes('\0') ||
    decoded.includes('\\') ||
    decoded.startsWith('/') ||
    decoded.endsWith('/')
  ) {
    throw new WbError('INVALID_PATH', 400, 'Illegal path characters');
  }
  const segs = decoded.split('/');
  for (const s of segs) {
    if (!s || s === '.' || s === '..') {
      throw new WbError('INVALID_PATH', 400, 'Illegal path segment');
    }
  }
  return segs.join('/');
}

export function resolveSafeAssetPath(cfg, dirName, rawRel, { checkMime = true } = {}) {
  const allowedDirs = new Set(cfg.asset_dirs || []);
  let decodedDir;
  try {
    decodedDir = decodeURIComponent(dirName);
  } catch {
    throw new WbError('INVALID_PATH', 400, 'Malformed directory encoding');
  }
  if (!allowedDirs.has(decodedDir)) {
    throw new WbError('PATH_FORBIDDEN', 403, `Asset directory not allowed: ${decodedDir}`);
  }
  const cleanRel = validateRelSegments(rawRel);

  const rootReal = fs.realpathSync(cfg.asset_root);
  const dirCandidate = path.join(rootReal, decodedDir);
  if (!fs.existsSync(dirCandidate)) {
    throw new WbError('NOT_FOUND', 404, 'Asset directory does not exist');
  }
  const baseReal = fs.realpathSync(dirCandidate);
  if (baseReal !== rootReal && !baseReal.startsWith(rootReal + path.sep)) {
    throw new WbError('PATH_FORBIDDEN', 403, 'Asset directory symlink escapes asset_root');
  }

  const candidate = path.join(baseReal, cleanRel);
  if (!fs.existsSync(candidate)) {
    throw new WbError('NOT_FOUND', 404, 'Asset file not found');
  }
  const targetReal = fs.realpathSync(candidate);
  if (!targetReal.startsWith(baseReal + path.sep)) {
    throw new WbError('PATH_FORBIDDEN', 403, 'Asset file escapes whitelisted directory');
  }
  const st = fs.statSync(targetReal);
  if (!st.isFile()) {
    throw new WbError('PATH_FORBIDDEN', 403, 'Target is not a regular file');
  }

  const ext = path.extname(targetReal).toLowerCase();
  const mime = ASSET_MIME_WHITELIST[ext];
  if (checkMime && !mime) {
    throw new WbError('PATH_FORBIDDEN', 403, `File extension not allowed: ${ext}`);
  }
  return { absPath: targetReal, stat: st, ext, mime: mime || 'application/octet-stream' };
}

export const KB_IMAGE_MIME_WHITELIST = Object.freeze({
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
});

export function resolveSafeKbAssetPath(cfg, rawRel) {
  const vaultDir = String(cfg?.kb?.vault_dir || cfg?.adapters?.kb?.vaultDir || '').trim();
  if (!vaultDir) {
    throw new WbError('NOT_FOUND', 404, 'Knowledge base vault directory is not configured');
  }
  if (typeof rawRel !== 'string') {
    throw new WbError('NOT_FOUND', 404, 'Invalid knowledge base asset path');
  }
  let normalized = rawRel.trim();
  if (normalized.startsWith('./')) {
    normalized = normalized.slice(2);
  }
  if (
    !normalized ||
    normalized.length > 512 ||
    normalized.includes('\0') ||
    normalized.includes('\\') ||
    normalized.includes('\r') ||
    normalized.includes('\n') ||
    normalized.startsWith('/') ||
    normalized.endsWith('/')
  ) {
    throw new WbError('NOT_FOUND', 404, 'Invalid knowledge base asset path');
  }
  const segs = normalized.split('/');
  if (segs.length < 2 || segs[0] !== 'assets') {
    throw new WbError('NOT_FOUND', 404, 'Knowledge base asset path must be inside assets/');
  }
  for (const seg of segs) {
    if (!seg || seg === '.' || seg === '..') {
      throw new WbError('NOT_FOUND', 404, 'Illegal path segment in knowledge base asset');
    }
  }
  const reqExt = path.extname(segs[segs.length - 1]).toLowerCase();
  if (!KB_IMAGE_MIME_WHITELIST[reqExt]) {
    throw new WbError('NOT_FOUND', 404, 'Knowledge base asset file type not allowed');
  }

  if (!fs.existsSync(vaultDir)) {
    throw new WbError('NOT_FOUND', 404, 'Knowledge base vault directory does not exist');
  }
  const vaultReal = fs.realpathSync(vaultDir);
  const assetsDir = path.join(vaultReal, 'assets');
  if (!fs.existsSync(assetsDir)) {
    throw new WbError('NOT_FOUND', 404, 'Knowledge base assets directory does not exist');
  }
  const assetsReal = fs.realpathSync(assetsDir);
  if (assetsReal !== vaultReal && !assetsReal.startsWith(vaultReal + path.sep)) {
    throw new WbError('NOT_FOUND', 404, 'Knowledge base assets directory escapes vault');
  }

  const candidate = path.resolve(assetsReal, segs.slice(1).join(path.sep));
  if (!candidate.startsWith(assetsReal + path.sep)) {
    throw new WbError('NOT_FOUND', 404, 'Knowledge base asset escapes assets directory');
  }
  if (!fs.existsSync(candidate)) {
    throw new WbError('NOT_FOUND', 404, 'Knowledge base asset file not found');
  }
  const targetReal = fs.realpathSync(candidate);
  if (!targetReal.startsWith(assetsReal + path.sep)) {
    throw new WbError('NOT_FOUND', 404, 'Knowledge base asset symlink escapes assets directory');
  }
  const st = fs.statSync(targetReal);
  if (!st.isFile()) {
    throw new WbError('NOT_FOUND', 404, 'Knowledge base asset is not a regular file');
  }
  const ext = path.extname(targetReal).toLowerCase();
  const mime = KB_IMAGE_MIME_WHITELIST[ext];
  if (!mime) {
    throw new WbError('NOT_FOUND', 404, 'Knowledge base asset file type not allowed');
  }
  return { absPath: targetReal, stat: st, ext, mime };
}

export function validateStoredAssetRel(cfg, relPath) {
  if (relPath === null || relPath === undefined || relPath === '') return null;
  if (typeof relPath !== 'string') {
    throw new WbError('INVALID_PATH', 400, 'Asset path must be string');
  }
  const clean = validateRelSegments(relPath);
  const slashIdx = clean.indexOf('/');
  if (slashIdx <= 0) {
    throw new WbError('INVALID_PATH', 400, 'Asset path must include whitelisted directory prefix');
  }
  const dirName = clean.slice(0, slashIdx);
  const rest = clean.slice(slashIdx + 1);
  resolveSafeAssetPath(cfg, dirName, rest, { checkMime: true });
  return clean;
}
