import fs from 'node:fs';
import path from 'node:path';
import { resolveSafeAssetPath } from './paths.mjs';

const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif)$/i;
const MAX_INLINE_IMG_BYTES = 6 * 1024 * 1024;

// Matches <p ...>[图片 3：说明文字]</p> or <p ...>[配图 1: ...]</p>
export const WECHAT_PLACEHOLDER_BLOCK_RE =
  /<p\b[^>]*>\s*\[(?:图片|配图)\s*(\d+)\s*[：:]\s*([^\]]*?)\]\s*<\/p>/gi;

// Matches any bracket placeholder like [图片 3：...] or [配图1: ...] anywhere in HTML
export const WECHAT_PLACEHOLDER_TEXT_RE =
  /\[(?:图片|配图)\s*(\d+)\s*[：:]\s*([^\]]*?)\]/gi;

function escapeHtmlAttr(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function tryResolveImageRel(cfg, relPath) {
  if (!relPath || typeof relPath !== 'string') return null;
  const clean = relPath.trim().replace(/^`|`$/g, '');
  const idx = clean.indexOf('/');
  if (idx <= 0) return null;
  try {
    const info = resolveSafeAssetPath(cfg, clean.slice(0, idx), clean.slice(idx + 1), {
      checkMime: true,
    });
    if (!info.mime.startsWith('image/')) return null;
    if (info.stat.size > MAX_INLINE_IMG_BYTES) return null;
    return { rel: clean, ...info };
  } catch {
    return null;
  }
}

function toRelInsideAssetRoot(cfg, rawPath) {
  if (!rawPath || typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim().replace(/^`|`$/g, '');
  if (!trimmed) return null;
  if (!path.isAbsolute(trimmed)) {
    return trimmed.replace(/^\.\//, '');
  }
  try {
    const rootReal = fs.realpathSync(cfg.asset_root);
    const norm = path.normalize(trimmed);
    const prefix = rootReal.endsWith(path.sep) ? rootReal : rootReal + path.sep;
    if (norm.startsWith(prefix)) {
      return norm.slice(prefix.length).split(path.sep).join('/');
    }
    const rawRoot = path.normalize(cfg.asset_root);
    const rawPrefix = rawRoot.endsWith(path.sep) ? rawRoot : rawRoot + path.sep;
    if (norm.startsWith(rawPrefix)) {
      return norm.slice(rawPrefix.length).split(path.sep).join('/');
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Build a map of 1-based image slot index -> safe resolved local image info
 * from work.assets_json and companion work.copy_path metadata lines.
 */
export function resolveWechatImageMap(work, cfg) {
  const map = new Map();
  const assetRoot = cfg?.asset_root;
  if (!work || !assetRoot) return map;

  // 1. Parse explicit slot declarations in companion markdown copy (e.g. "图片 3：`/abs/or/rel.png`")
  if (work.copy_path) {
    const copyAbs = path.join(assetRoot, work.copy_path);
    if (fs.existsSync(copyAbs)) {
      try {
        const md = fs.readFileSync(copyAbs, 'utf8');
        const lineRe = /(?:图片|配图)\s*(\d+)\s*[：:]\s*`?([^\s`"'<>]+?\.(?:png|jpe?g|webp|gif))`?/gi;
        let m;
        while ((m = lineRe.exec(md)) !== null) {
          const slot = Number(m[1]);
          const rel = toRelInsideAssetRoot(cfg, m[2]);
          const resolved = rel ? tryResolveImageRel(cfg, rel) : null;
          if (slot > 0 && resolved && !map.has(slot)) {
            map.set(slot, resolved);
          }
        }
      } catch {
        // ignore read error
      }
    }
  }

  // 2. Scan work.assets_json (prefer explicit figN / PN numbering, then sequential non-cover images)
  let assets = [];
  try {
    const parsed = typeof work.assets_json === 'string' ? JSON.parse(work.assets_json || '[]') : work.assets;
    if (Array.isArray(parsed)) assets = parsed;
  } catch {
    assets = [];
  }

  const fallbackImgs = [];
  for (const rel of assets) {
    if (typeof rel !== 'string' || !IMAGE_EXT_RE.test(rel)) continue;
    const base = path.basename(rel);
    if (base.toLowerCase().includes('cover') || rel === work.cover_path) continue;
    const resolved = tryResolveImageRel(cfg, rel);
    if (!resolved) continue;
    const numM = /(?:fig|图|p)0?(\d+)(?:\D|$)/i.exec(base);
    if (numM) {
      const slot = Number(numM[1]);
      if (slot > 0 && !map.has(slot)) {
        map.set(slot, resolved);
        continue;
      }
    }
    fallbackImgs.push(resolved);
  }

  let nextSlot = 1;
  for (const resolved of fallbackImgs) {
    while (map.has(nextSlot)) nextSlot += 1;
    map.set(nextSlot, resolved);
    nextSlot += 1;
  }

  return map;
}

/**
 * Inspect WeChat raw HTML for [图片 N：...] placeholders and match against local images.
 */
export function inspectWechatPlaceholders(rawHtml, work, cfg) {
  if (!rawHtml) return { total: 0, matched: 0, unmatched: [] };
  const imgMap = resolveWechatImageMap(work, cfg);
  const re = new RegExp(WECHAT_PLACEHOLDER_TEXT_RE.source, 'gi');
  const slots = [];
  let m;
  while ((m = re.exec(rawHtml)) !== null) {
    slots.push({ slot: Number(m[1]), caption: (m[2] || '').trim() });
  }
  const unmatched = [];
  let matched = 0;
  for (const s of slots) {
    if (imgMap.has(s.slot)) matched += 1;
    else unmatched.push(s.slot);
  }
  return { total: slots.length, matched, unmatched };
}

/**
 * Render WeChat HTML for sandboxed iframe preview, replacing [图片 N：...] blocks
 * with base64 data-URI <img> figures whenever the matching local image exists safely
 * inside asset_root (works under strict `sandbox; default-src 'none'; img-src 'self' data:` CSP).
 */
export function renderWechatHtmlWithInlineImages(rawHtml, work, cfg) {
  const html = String(rawHtml || '');
  const imgMap = resolveWechatImageMap(work, cfg);
  if (imgMap.size === 0) return html;

  const dataUriCache = new Map();
  const getDataUri = (slot) => {
    if (dataUriCache.has(slot)) return dataUriCache.get(slot);
    const info = imgMap.get(slot);
    if (!info) return null;
    try {
      const buf = fs.readFileSync(info.absPath);
      const uri = `data:${info.mime};base64,${buf.toString('base64')}`;
      dataUriCache.set(slot, uri);
      return uri;
    } catch {
      return null;
    }
  };

  const renderFigure = (slot, caption) => {
    const uri = getDataUri(slot);
    if (!uri) return null;
    const safeCap = escapeHtmlAttr(caption || `正文配图 ${slot}`);
    return (
      `<figure style="margin:20px 0;padding:0;text-align:center;">` +
      `<img src="${uri}" alt="${safeCap}" style="max-width:100%;height:auto;border-radius:10px;display:block;margin:0 auto;box-shadow:0 2px 10px rgba(0,0,0,0.06);" />` +
      (caption
        ? `<figcaption style="margin-top:8px;font-size:12.5px;line-height:1.5;color:#787774;">图 ${slot}：${safeCap}</figcaption>`
        : '') +
      `</figure>`
    );
  };

  const blockRe = new RegExp(WECHAT_PLACEHOLDER_BLOCK_RE.source, 'gi');
  let out = html.replace(blockRe, (whole, numStr, caption) => {
    const rendered = renderFigure(Number(numStr), String(caption || '').trim());
    return rendered || whole;
  });

  // Also replace any non-<p> inline [图片 N：...] markers if present
  const textRe = new RegExp(WECHAT_PLACEHOLDER_TEXT_RE.source, 'gi');
  out = out.replace(textRe, (whole, numStr, caption) => {
    const rendered = renderFigure(Number(numStr), String(caption || '').trim());
    return rendered || whole;
  });

  return out;
}
