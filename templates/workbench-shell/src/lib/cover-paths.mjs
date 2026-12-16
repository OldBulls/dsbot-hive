import fs from 'node:fs';
import path from 'node:path';

const WINDOWS_RESERVED_BASENAMES = new Set([
  'con', 'prn', 'aux', 'nul',
  'com1', 'com2', 'com3', 'com4', 'com5', 'com6', 'com7', 'com8', 'com9',
  'lpt1', 'lpt2', 'lpt3', 'lpt4', 'lpt5', 'lpt6', 'lpt7', 'lpt8', 'lpt9',
]);

const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
const ILLEGAL_FILENAME_CHAR_RE = /[<>:"|?*\\/]/;

function isInsideRoot(targetPath, rootPath) {
  const rel = path.relative(rootPath, targetPath);
  if (!rel) return true;
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

function resolveRealAncestor(absPath) {
  let cursor = path.resolve(absPath);
  const trailing = [];
  while (!fs.existsSync(cursor)) {
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    trailing.unshift(path.basename(cursor));
    cursor = parent;
  }
  const realBase = fs.existsSync(cursor) ? fs.realpathSync(cursor) : cursor;
  return trailing.length > 0 ? path.join(realBase, ...trailing) : realBase;
}

export function validateSafeFilename(filename) {
  if (typeof filename !== 'string' || !filename.trim()) {
    throw new Error('输出文件名不能为空');
  }
  const clean = filename.trim();
  if (CONTROL_CHAR_RE.test(clean)) {
    throw new Error(`输出文件名包含非法控制字符：${JSON.stringify(filename)}`);
  }
  if (clean === '.' || clean === '..' || ILLEGAL_FILENAME_CHAR_RE.test(clean)) {
    throw new Error(`输出文件名包含非法字符或路径分隔符：${clean}`);
  }
  if (clean.endsWith('.') || clean.endsWith(' ')) {
    throw new Error(`输出文件名不能以点号或空格结尾：${clean}`);
  }
  if (clean.length > 180) {
    throw new Error(`输出文件名过长（最多 180 字符）：${clean.slice(0, 40)}...`);
  }
  const stem = clean.replace(/\.[^.]+$/, '').toLowerCase();
  if (WINDOWS_RESERVED_BASENAMES.has(stem)) {
    throw new Error(`输出文件名命中系统保留名称：${clean}`);
  }
  return clean;
}

export function sanitizeSlugSegment(raw, fallback = 'cover') {
  const clean = String(raw || '')
    .trim()
    .replace(/[:/\\]+/g, '-')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '');
  return clean || fallback;
}

function hasExplicitTraversalSegment(rawPath) {
  const parts = String(rawPath || '').split(/[\\/]+/);
  return parts.some((seg) => seg === '..');
}

/**
 * 校验并解析封面输出路径（防目录穿越、防越界、防符号链接逃逸、防非法文件名与非 PNG 后缀）。
 *
 * - 当 outTarget 明确指向文件（含后缀，如 .png / .jpg / .txt）时，只允许 .png；
 * - 当 outTarget 指向目录（无后缀或已存在目录）时，在目录内使用 defaultFilename（必须为安全 .png 名）；
 * - 若传入 allowedRoot，强制校验目标路径及其真实祖先目录均在 allowedRoot 内（防 symlink 逃逸）。
 */
export function resolveSafeCoverOutputPath({
  outTarget,
  defaultFilename = 'cover.png',
  allowedRoot = '',
  cwd = process.cwd(),
  allowRelativeTraversal = false,
} = {}) {
  if (typeof outTarget !== 'string' || !outTarget.trim()) {
    throw new Error('输出路径 --out 不能为空');
  }
  const raw = outTarget.trim();
  if (CONTROL_CHAR_RE.test(raw)) {
    throw new Error('输出路径包含非法控制字符（如 NUL 或换行）');
  }
  if (!allowRelativeTraversal && hasExplicitTraversalSegment(raw)) {
    throw new Error(`输出路径不允许包含上级穿越段 ".."：${raw}`);
  }

  const absTarget = path.isAbsolute(raw) ? path.resolve(raw) : path.resolve(cwd, raw);

  // 判断目标是否为文件：已存在且为目录按目录处理；否则若 basename 含扩展名按文件处理
  const exists = fs.existsSync(absTarget);
  const isExistingDir = exists && fs.statSync(absTarget).isDirectory();
  const base = path.basename(absTarget);
  const ext = isExistingDir ? '' : path.extname(base).toLowerCase();

  let finalAbs;
  if (ext) {
    if (ext !== '.png') {
      throw new Error(`封面渲染输出文件仅允许 .png 后缀（收到 "${ext}"）：${raw}`);
    }
    const safeName = validateSafeFilename(base);
    finalAbs = path.join(path.dirname(absTarget), safeName);
  } else {
    const safeDefault = validateSafeFilename(defaultFilename);
    if (!safeDefault.toLowerCase().endsWith('.png')) {
      throw new Error(`默认输出文件名必须以 .png 结尾：${safeDefault}`);
    }
    finalAbs = path.join(absTarget, safeDefault);
  }

  // 校验所有相对路径段不含 Windows 保留名或非法文件名字符
  const outFileBase = path.basename(finalAbs);
  validateSafeFilename(outFileBase);

  const realTarget = resolveRealAncestor(finalAbs);

  if (allowedRoot && String(allowedRoot).trim()) {
    const absRoot = path.resolve(String(allowedRoot).trim());
    const realRoot = resolveRealAncestor(absRoot);
    if (!isInsideRoot(finalAbs, absRoot) || !isInsideRoot(realTarget, realRoot)) {
      throw new Error(
        `输出路径越界：目标 "${finalAbs}" 不在允许的输出根目录 "${absRoot}" 内（已阻止越界或符号链接逃逸）`
      );
    }
  }

  return {
    absPath: finalAbs,
    realPath: realTarget,
    dir: path.dirname(finalAbs),
    filename: outFileBase,
  };
}

const IMAGE_MIME_MAP = Object.freeze({
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
});

export function resolveSafeCoverImagePath(imgPath, { baseDirs = [], allowedRoot = '' } = {}) {
  if (typeof imgPath !== 'string' || !imgPath.trim()) {
    throw new Error('图片素材路径不能为空');
  }
  const raw = imgPath.trim();
  if (CONTROL_CHAR_RE.test(raw)) {
    throw new Error('图片素材路径包含非法控制字符');
  }

  const candidates = [];
  if (path.isAbsolute(raw)) {
    candidates.push(path.resolve(raw));
  } else {
    for (const dir of baseDirs) {
      if (dir) candidates.push(path.resolve(dir, raw));
    }
  }

  let found = null;
  for (const cand of candidates) {
    if (fs.existsSync(cand)) {
      found = cand;
      break;
    }
  }
  if (!found) {
    throw new Error(`找不到截图素材：${raw}`);
  }

  const realFound = fs.realpathSync(found);
  const st = fs.statSync(realFound);
  if (!st.isFile()) {
    throw new Error(`图片素材路径不是普通文件：${raw}`);
  }

  if (allowedRoot && String(allowedRoot).trim()) {
    const realRoot = resolveRealAncestor(path.resolve(String(allowedRoot).trim()));
    if (!isInsideRoot(realFound, realRoot)) {
      throw new Error(`图片素材路径越界：${raw} 不在允许的素材根目录内`);
    }
  }

  const ext = path.extname(realFound).toLowerCase();
  const mime = IMAGE_MIME_MAP[ext];
  if (!mime) {
    throw new Error(`不支持的图片素材扩展名 "${ext}"（仅支持 png/jpg/jpeg/webp/gif/svg）`);
  }

  return { absPath: realFound, ext, mime };
}
