/**
 * 封面分档与四套版式（通用组件）
 *
 * 平台 → 默认封面比例是可覆写的配置：`setCoverProfiles({ 你的平台id: { ratio, label, family } })`。
 * 内置六个常见平台只作默认值，删掉某个平台不会报错（自动落到横版 16:9）。
 *
 * 四套版式：竖版（< 0.95）、方形（0.95–1.6）、横版（≥ 1.6）、无封面（占位不塌陷）。
 * 图片加载完成后再按真实比例校正一次，避免「竖图塞进横框」被裁掉主体。
 */
import { el } from './dom.js';

export const DEFAULT_COVER_PROFILES = Object.freeze({
  douyin: { ratio: 9 / 16, label: '抖音' },
  xiaohongshu: { ratio: 3 / 4, label: '小红书' },
  bilibili: { ratio: 16 / 9, label: 'B站' },
  channels: { ratio: 6 / 7, label: '视频号' },
  wechat_mp: { ratio: 2.35, label: '公众号' },
  zhihu: { ratio: 16 / 9, label: '知乎' },
});

let profiles = { ...DEFAULT_COVER_PROFILES };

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
  profiles = next;
  return profiles;
}

export function coverRatioOf(platform) {
  return profiles[String(platform || '')]?.ratio || 16 / 9;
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

function applyTier(node, tier) {
  for (const t of COVER_TIERS) node.classList.toggle(`cv-${t}`, t === tier);
}

/**
 * @param {object} opts
 * @param {string} [opts.src]     封面地址；空则渲染「无封面」版式
 * @param {string} [opts.platform] 平台 id，决定默认比例
 * @param {string} [opts.alt]     图片替代文本（必填，直接给空字符串视为装饰图）
 * @param {string} [opts.tag]     左上角小标签文案
 * @param {number} [opts.ratio]   显式比例，优先级高于平台
 * @returns {HTMLElement}
 */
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
    applyTier(box, coverTierOfRatio(w / h));
  });
  img.addEventListener('error', () => {
    box.classList.remove('cv-portrait', 'cv-square', 'cv-landscape');
    box.classList.add('cv-none');
    box.replaceChildren(el('span', { text: '封面加载失败' }));
  });
  box.appendChild(img);
  return box;
}
