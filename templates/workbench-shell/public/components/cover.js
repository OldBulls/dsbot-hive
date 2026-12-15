/**
 * 封面分档与四套版式（通用组件层）
 * - 平台默认封面比例完全由外部配置注入（setCoverProfiles），本文件零平台字面量
 * - 四套版式：cv-portrait（< 0.95）、cv-square（0.95–1.6）、cv-landscape（≥ 1.6）、cv-none
 */
import { el } from './dom.js';

export const DEFAULT_COVER_PROFILES = Object.freeze({});

let coverProfiles = { ...DEFAULT_COVER_PROFILES };

export function setCoverProfiles(map) {
  const next = { ...DEFAULT_COVER_PROFILES };
  for (const [id, spec] of Object.entries(map || {})) {
    if (spec === null) {
      delete next[id];
      continue;
    }
    const ratio = Number(spec?.ratio);
    if (Number.isFinite(ratio) && ratio > 0) next[id] = { ...next[id], ...spec, ratio };
  }
  coverProfiles = next;
  return coverProfiles;
}

export function coverRatioOf(platform) {
  return coverProfiles[String(platform || '')]?.ratio || 16 / 9;
}

export const COVER_TIERS = ['portrait', 'square', 'landscape'];

export function coverTierOfRatio(ratio) {
  const r = Number(ratio);
  if (!(r > 0)) return 'landscape';
  if (r < 0.95) return 'portrait';
  if (r < 1.6) return 'square';
  return 'landscape';
}

export function coverTierOfPlatform(platform) {
  return coverTierOfRatio(coverRatioOf(platform));
}

export function coverTierClassOfPlatform(platform) {
  return `cv-${coverTierOfPlatform(platform)}`;
}

function applyCoverTier(node, tier) {
  for (const t of COVER_TIERS) node.classList.toggle(`cv-${t}`, t === tier);
}

export function renderCover({ src = '', platform = '', alt = '', tag = '', ratio = 0, className = '' } = {}) {
  const tier = ratio > 0 ? coverTierOfRatio(ratio) : coverTierOfPlatform(platform);
  const box = el('div', { class: `cv cv-${tier}${className ? ' ' + className : ''}` });

  if (!src) {
    box.classList.remove('cv-portrait', 'cv-square', 'cv-landscape');
    box.classList.add('cv-none');
    box.appendChild(el('span', { text: '暂无封面图' }));
    return box;
  }

  if (tag) box.appendChild(el('span', { class: 'chip chip-muted cv-tag', text: tag }));

  const img = el('img', { attrs: { src, alt: alt || '', loading: 'lazy', decoding: 'async' } });
  img.addEventListener('load', () => {
    const w = Number(img.naturalWidth);
    const h = Number(img.naturalHeight);
    if (!(w > 0) || !(h > 0)) return;
    applyCoverTier(box, coverTierOfRatio(w / h));
  });
  img.addEventListener('error', () => {
    box.classList.remove('cv-portrait', 'cv-square', 'cv-landscape');
    box.classList.add('cv-none');
    box.replaceChildren(el('span', { text: '封面加载失败' }));
  });
  box.appendChild(img);
  return box;
}
