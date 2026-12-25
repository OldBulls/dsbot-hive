/**
 * 配置驱动的平台元数据、双封面比例与移动端按系统外跳引擎（通用组件层）
 * - 全部平台数据由 /api/config/public（源头 rules/platforms.default.json）动态注入
 * - 本文件零六平台字面量、零外部 URL 字面量、零内联样式
 */
import { el, svgEl } from './dom.js';
import { showToast } from './toast.js';
import { openModalDialog, closeDialogWithAnimation } from './dialog.js';
import { coverTierOfRatio, setCoverProfiles } from './cover.js';
import { isHttpOrHttpsUrl } from './format.js';

export const COVER_AR_BUCKETS = [
  ['ar-9x16', 9 / 16],
  ['ar-2x3', 2 / 3],
  ['ar-3x4', 3 / 4],
  ['ar-4x5', 4 / 5],
  ['ar-6x7', 6 / 7],
  ['ar-1x1', 1],
  ['ar-5x4', 5 / 4],
  ['ar-4x3', 4 / 3],
  ['ar-3x2', 3 / 2],
  ['ar-16x9', 16 / 9],
  ['ar-2x1', 2],
  ['ar-235x1', 2.35],
];

export const COVER_TIER_CLASSES = ['is-portrait-cover', 'is-square-cover', 'is-landscape-cover'];

const DEFAULT_ICON_PATH =
  'M6 2.5H14.5L19.5 7.5V19.5C19.5 20.6 18.6 21.5 17.5 21.5H6.5C5.4 21.5 4.5 20.6 4.5 19.5V4.5C4.5 3.4 5.1 2.5 6 2.5ZM13.5 4.5V8.5H17.5L13.5 4.5ZM8 12H16V13.8H8V12ZM8 15.6H13.6V17.4H8V15.6Z';

const DEFAULT_FALLBACK_META = Object.freeze({
  key: 'default',
  id: 'default',
  label: '内容平台',
  unit: '次浏览',
  cls: 'p-slot-2',
  colorSlot: 2,
  color: '#1d1d1f',
  colorDark: '#e6e6ec',
  chartColor: 'var(--chart-2, #1d1d1f)',
  coverAr: 'ar-16x9',
  creatorUrl: '',
  externalHosts: [],
  d: DEFAULT_ICON_PATH,
  fillRule: 'evenodd',
  stroke: null,
  glyph: null,
  icon: { fillRule: 'evenodd', d: DEFAULT_ICON_PATH },
  deeplink: null,
});

const registry = {
  families: [],
  familiesById: new Map(),
  variants: [],
  variantsById: new Map(),
  coverArByFamily: new Map(),
  deeplinksByFamily: new Map(),
  portraitVariants: new Set(),
  videoTextCardVariants: new Set(),
  hostRules: [],
  defaultFamilyId: '',
  defaultConvertPlatform: '',
  defaultConvertLine: 'B',
  quickOpenOrder: [],
  followerOrder: [],
  leadFormVariants: [],
  extraInspirationSources: [
    ['web', '网页'],
    ['manual_note', '手动'],
  ],
  egoLiteDownloadUrl: '',
  externalOpenHint: '',
  qaPageLabel: '问答与线索',
  qaQuestionColLabel: '问答问题',
  qaPlatformKey: '',
  qaUrlPrefix: '',
  mpSnapshotKey: '',
  routeAliases: { system: 'ops' },
};

function slotClassOf(slotNum, idx) {
  const n = Number(slotNum);
  if (Number.isInteger(n) && n >= 1 && n <= 6) return `p-slot-${n}`;
  return `p-slot-${(idx % 6) + 1}`;
}

function arClassFromRatio(ratio) {
  const r = Number(ratio);
  if (!(r > 0)) return 'ar-16x9';
  let best = 'ar-16x9';
  let bestDiff = Infinity;
  for (const [cls, br] of COVER_AR_BUCKETS) {
    const diff = Math.abs(Math.log(r / br));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = cls;
    }
  }
  return best;
}

export function registerPlatformsConfig(pubCfg) {
  if (!pubCfg || typeof pubCfg !== 'object') return;
  const plat = pubCfg.platforms || {};
  const specs = pubCfg.platformSpecs || {};
  const families = Array.isArray(plat.families) ? plat.families : [];
  const variants = Array.isArray(plat.variants) ? plat.variants : [];

  registry.families = [];
  registry.familiesById.clear();
  registry.variants = [];
  registry.variantsById.clear();
  registry.coverArByFamily.clear();
  registry.deeplinksByFamily.clear();
  registry.portraitVariants.clear();
  registry.videoTextCardVariants.clear();
  registry.hostRules = [];

  const coverProfileMap = {};

  families.forEach((rawFam, idx) => {
    const id = String(rawFam?.id || '').trim();
    if (!id) return;
    const cls = slotClassOf(rawFam.colorSlot, idx);
    const coverAr = String(rawFam.coverAr || 'ar-16x9');
    const icon = rawFam.icon && typeof rawFam.icon === 'object' ? rawFam.icon : {};
    const explicitD = icon.d || rawFam.d || null;
    const explicitStroke = icon.stroke || rawFam.stroke || null;
    const explicitGlyph = icon.glyph || rawFam.glyph || null;
    const useDefaultGraphic = !explicitD && !explicitStroke && !explicitGlyph;
    const colorSlot = Number(rawFam.colorSlot) || ((idx % 6) + 1);
    const color = String(rawFam.color || '#1d1d1f');
    const colorDark = rawFam.colorDark ? String(rawFam.colorDark) : null;
    const chartColor =
      Number.isInteger(colorSlot) && colorSlot >= 1 && colorSlot <= 6
        ? `var(--chart-${colorSlot}, ${color})`
        : color;
    const meta = {
      ...rawFam,
      key: id,
      id,
      label: String(rawFam.label || id),
      unit: String(rawFam.unit || '次浏览'),
      cls,
      colorSlot,
      color,
      colorDark,
      chartColor,
      coverAr,
      creatorUrl: String(rawFam.creatorUrl || ''),
      externalHosts: Array.isArray(rawFam.externalHosts) ? rawFam.externalHosts.map(String) : [],
      d: explicitD || (useDefaultGraphic ? DEFAULT_ICON_PATH : null),
      fillRule: icon.fillRule || rawFam.fillRule || (useDefaultGraphic ? 'evenodd' : null),
      stroke: explicitStroke,
      glyph: explicitGlyph,
      deeplink: rawFam.deeplink && typeof rawFam.deeplink === 'object' ? rawFam.deeplink : null,
    };
    registry.families.push(meta);
    registry.familiesById.set(id, meta);
    registry.coverArByFamily.set(id, coverAr);

    const arEntry = COVER_AR_BUCKETS.find(([c]) => c === coverAr);
    coverProfileMap[id] = { ratio: arEntry ? arEntry[1] : 16 / 9, label: meta.label };

    if (meta.deeplink) {
      registry.deeplinksByFamily.set(id, meta.deeplink);
    }
    for (const host of meta.externalHosts) {
      const h = String(host || '').trim().toLowerCase();
      if (h) registry.hostRules.push({ host: h, familyId: id });
    }
  });

  // 域名越长越优先匹配（例如子域名优先于根域名）
  registry.hostRules.sort((a, b) => b.host.length - a.host.length);

  for (const rawVar of variants) {
    const id = String(rawVar?.id || '').trim();
    if (!id) continue;
    const fam = String(rawVar.family || id);
    const v = { ...rawVar, id, family: fam };
    registry.variants.push(v);
    registry.variantsById.set(id, v);
    const covSpec = specs.cover?.[id];
    const ratio = Array.isArray(covSpec?.ratio) && covSpec.ratio[1] > 0 ? covSpec.ratio[0] / covSpec.ratio[1] : null;
    if (ratio && !registry.coverArByFamily.has(fam)) {
      registry.coverArByFamily.set(fam, arClassFromRatio(ratio));
    }
    if (ratio) {
      coverProfileMap[id] = { ratio, label: v.label || id };
    }
    if (v.isPortrait || (ratio !== null && ratio < 0.95)) {
      registry.portraitVariants.add(id);
    }
    if (v.videoTextCardHint) {
      registry.videoTextCardVariants.add(id);
    }
  }

  setCoverProfiles(coverProfileMap);

  registry.defaultFamilyId = registry.families[0]?.id || '';
  registry.defaultConvertPlatform =
    String(plat.defaultConvertPlatform || registry.variants[0]?.id || registry.defaultFamilyId || '');
  registry.defaultConvertLine = String(plat.defaultConvertLine || 'B');
  registry.quickOpenOrder = Array.isArray(plat.quickOpenOrder) && plat.quickOpenOrder.length
    ? plat.quickOpenOrder.map(String)
    : registry.families.map((f) => f.id);
  registry.followerOrder = Array.isArray(plat.followerOrder) && plat.followerOrder.length
    ? plat.followerOrder.map(String)
    : registry.families.map((f) => f.id);
  registry.leadFormVariants = Array.isArray(plat.leadFormVariants) && plat.leadFormVariants.length
    ? plat.leadFormVariants.map(String)
    : registry.variants.map((v) => v.id);
  registry.extraInspirationSources =
    Array.isArray(plat.extraInspirationSources) && plat.extraInspirationSources.length
      ? plat.extraInspirationSources.map((pair) => [String(pair[0] || ''), String(pair[1] || pair[0] || '')])
      : [
          ['web', '网页'],
          ['manual_note', '手动'],
        ];

  registry.egoLiteDownloadUrl = String(pubCfg.egoLiteDownloadUrl || '');
  registry.externalOpenHint = String(pubCfg.externalOpenHint || '');

  const pages = Array.isArray(pubCfg.pages) ? pubCfg.pages : [];
  const qaPage = pages.find((p) => p && (p.route === 'qa' || p.route === pubCfg.schemaMeta?.qaDomain));
  if (qaPage && qaPage.label) {
    registry.qaPageLabel = String(qaPage.label);
  }
  if (pubCfg.schemaMeta && typeof pubCfg.schemaMeta === 'object') {
    registry.qaPlatformKey = String(pubCfg.schemaMeta.qaPlatformKey || '');
    registry.qaUrlPrefix = String(pubCfg.schemaMeta.qaUrlPrefix || '');
    registry.mpSnapshotKey = String(pubCfg.schemaMeta.mpSnapshotKey || '');
    if (pubCfg.schemaMeta.qaQuestionPrefix) {
      registry.qaQuestionColLabel = String(pubCfg.schemaMeta.qaQuestionPrefix);
    }
  }
  const qaDomain = String(pubCfg.schemaMeta?.qaDomain || '').trim();
  registry.routeAliases = {
    system: 'ops',
    ...(qaDomain && qaDomain !== 'qa' ? { [qaDomain]: 'qa' } : {}),
    ...(pubCfg.routeAliases && typeof pubCfg.routeAliases === 'object' ? pubCfg.routeAliases : {}),
  };
}

export function getRouteAliases() {
  return registry.routeAliases;
}

export function getQaPageLabel() {
  return registry.qaPageLabel || '问答与线索';
}

export function getQaPoolLabel() {
  const fam = registry.qaPlatformKey ? registry.familiesById.get(registry.qaPlatformKey) : null;
  return fam && fam.label ? `${fam.label}蓝海题池` : '蓝海题池';
}

export function getArticlePreviewLabel() {
  const fam = registry.mpSnapshotKey ? registry.familiesById.get(registry.mpSnapshotKey) : null;
  return fam && fam.label ? fam.label : '长文';
}

export function getDefaultPlatformLabel() {
  const v = registry.variantsById.get(registry.defaultConvertPlatform);
  if (v && v.label) return v.label;
  const f = registry.familiesById.get(registry.defaultConvertPlatform) || registry.families[0];
  return (f && f.label) || '未定平台';
}

export function getExtraInspirationSources() {
  return registry.extraInspirationSources.slice();
}

export function getQaQuestionColLabel() {
  return registry.qaQuestionColLabel || '问答问题';
}

export function getEgoLiteDownloadUrl() {
  return registry.egoLiteDownloadUrl || '';
}

export function getExternalOpenHint() {
  return registry.externalOpenHint || '';
}

export function getQaPlatformKey() {
  return registry.qaPlatformKey || '';
}

export function getQaUrlPrefix() {
  return registry.qaUrlPrefix || '';
}

export function getMpSnapshotKey() {
  return registry.mpSnapshotKey || '';
}

export function familyOf(platform) {
  const key = String(platform || '').trim();
  if (!key) return registry.defaultFamilyId || 'default';
  if (registry.familiesById.has(key)) return key;
  const v = registry.variantsById.get(key);
  if (v && v.family) return v.family;
  return registry.defaultFamilyId || key;
}

export function platMetaOf(platform) {
  const fam = familyOf(platform);
  return registry.familiesById.get(fam) || registry.families[0] || DEFAULT_FALLBACK_META;
}

export function getAllFamilies() {
  return registry.families.slice();
}

export function getSyncFamilies() {
  return registry.families.filter((f) => f.syncSupported);
}

export function getQuickOpenFamilies() {
  const out = [];
  const seen = new Set();
  for (const id of registry.quickOpenOrder) {
    const f = registry.familiesById.get(id);
    if (f && !seen.has(f.id)) {
      seen.add(f.id);
      out.push(f);
    }
  }
  for (const f of registry.families) {
    if (!seen.has(f.id)) {
      seen.add(f.id);
      out.push(f);
    }
  }
  return out;
}

export function getFollowerFamilies() {
  const out = [];
  const seen = new Set();
  for (const id of registry.followerOrder) {
    const f = registry.familiesById.get(id);
    if (f && f.followerSupported !== false && !seen.has(f.id)) {
      seen.add(f.id);
      out.push(f);
    }
  }
  for (const f of registry.families) {
    if (f.followerSupported !== false && !seen.has(f.id)) {
      seen.add(f.id);
      out.push(f);
    }
  }
  return out;
}

export function getLeadFormVariants() {
  if (registry.leadFormVariants.length > 0) return registry.leadFormVariants.slice();
  return registry.variants.map((v) => v.id);
}

export function isSourceOnlyVariant(variantOrFamilyId) {
  const key = String(variantOrFamilyId || '').trim();
  if (!key) return false;
  const v = registry.variantsById.get(key);
  if (v) {
    if (v.sourceOnly === true || v.distributionEnabled === false) return true;
    const f = registry.familiesById.get(v.family);
    return Boolean(f && (f.sourceOnly === true || f.distributionEnabled === false));
  }
  const f = registry.familiesById.get(key);
  return Boolean(f && (f.sourceOnly === true || f.distributionEnabled === false));
}

export function getDistributionVariants() {
  return registry.variants.filter((v) => !isSourceOnlyVariant(v.id));
}

export function getDefaultConvertPlatform() {
  return registry.defaultConvertPlatform || registry.variants[0]?.id || '';
}

export function getDefaultConvertLine() {
  return registry.defaultConvertLine || 'B';
}

export function isPortraitPlatform(platform) {
  return registry.portraitVariants.has(String(platform || ''));
}

export function isVideoTextCardPlatform(platform) {
  return registry.videoTextCardVariants.has(String(platform || ''));
}

export function unitOf(platform) {
  const meta = platMetaOf(platform);
  return meta ? meta.unit : '次浏览';
}

export function metricInputLabel(platform) {
  const unit = unitOf(platform);
  if (unit === '次播放') return '累计播放数';
  if (unit === '次观看') return '累计观看数';
  if (unit === '次阅读') return '累计阅读数';
  return '累计浏览数';
}

export function coverArClassOfPlatform(platform) {
  const fam = familyOf(platform);
  return registry.coverArByFamily.get(fam) || 'ar-16x9';
}

export function coverTierClassOfWorkPlatform(platform) {
  const bucket = coverArClassOfPlatform(platform);
  const found = COVER_AR_BUCKETS.find(([cls]) => cls === bucket);
  return `is-${coverTierOfRatio(found ? found[1] : 16 / 9)}-cover`;
}

export function heroCoverPathOfWork(work) {
  if (!work) return '';
  return work.cover_portrait_path || work.cover_path || '';
}

export function resolveWorkCoverPath(w) {
  if (!w) return '';
  if (w.cover_path) return w.cover_path;
  const assets = Array.isArray(w.assets) ? w.assets : [];
  const imgs = assets.filter((p) => typeof p === 'string' && /\.(png|jpe?g|webp)$/i.test(p));
  if (!imgs.length) return '';
  const p1 = imgs.find((p) => /(?:^|\/)p0?1(?:\.|[-_]|$)/i.test(p));
  if (p1) return p1;
  const fig1 = imgs.find((p) => /(?:fig|图)0?1(?:\.|[-_]|$)/i.test(p));
  return fig1 || imgs[0];
}

const COVER_NATURAL_SIZE_CACHE = new Map();

function hasDedicatedPortraitCover(work) {
  if (!work || !work.cover_portrait_path) return false;
  return String(work.cover_portrait_path) !== String(work.cover_path || '');
}

export function heroCoverArClassOfWork(work) {
  if (hasDedicatedPortraitCover(work)) return 'ar-3x4';
  return coverArClassOfPlatform(work?.platform);
}

export function heroCoverTierClassOfWork(work) {
  if (hasDedicatedPortraitCover(work)) return 'is-portrait-cover';
  return coverTierClassOfWorkPlatform(work?.platform);
}

export function coverTierClassOfSize(naturalWidth, naturalHeight) {
  return `is-${coverTierOfRatio(Number(naturalWidth) / Number(naturalHeight))}-cover`;
}

export function bucketArClassOfSize(naturalWidth, naturalHeight) {
  const w = Number(naturalWidth || 0);
  const h = Number(naturalHeight || 0);
  if (!(w > 0) || !(h > 0)) return null;
  const ratio = w / h;
  let best = null;
  let bestDiff = Infinity;
  for (const [cls, r] of COVER_AR_BUCKETS) {
    const diff = Math.abs(Math.log(ratio / r));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = cls;
    }
  }
  return best;
}

function applyCoverArAndTier(container, heroEl, cls, tierCls) {
  for (const [candidate] of COVER_AR_BUCKETS) {
    container.classList.toggle(candidate, candidate === cls);
  }
  const hero = heroEl || (typeof container.closest === 'function' ? container.closest('.px-hero') : null);
  for (const cls2 of COVER_TIER_CLASSES) {
    container.classList.toggle(cls2, cls2 === tierCls);
    if (hero) hero.classList.toggle(cls2, cls2 === tierCls);
  }
  return Boolean(hero);
}

export function syncCoverArClass(container, img, heroEl = null) {
  if (!container || !img) return;
  const srcKey = String(
    (typeof img.getAttribute === 'function' ? img.getAttribute('src') : '') || img.src || ''
  ).trim();

  const applyMeasured = (cls, tierCls) => {
    const syncedHero = applyCoverArAndTier(container, heroEl, cls, tierCls);
    if (!syncedHero && !heroEl && typeof queueMicrotask === 'function') {
      queueMicrotask(() => applyCoverArAndTier(container, null, cls, tierCls));
    }
  };

  const apply = () => {
    const cls = bucketArClassOfSize(img.naturalWidth, img.naturalHeight);
    if (!cls) return;
    const bucket = COVER_AR_BUCKETS.find(([candidate]) => candidate === cls);
    if (!bucket) return;
    const tierCls = `is-${coverTierOfRatio(bucket[1])}-cover`;
    if (srcKey) {
      if (COVER_NATURAL_SIZE_CACHE.size >= 200) COVER_NATURAL_SIZE_CACHE.clear();
      COVER_NATURAL_SIZE_CACHE.set(srcKey, { cls, tierCls });
    }
    applyMeasured(cls, tierCls);
  };

  if (img.complete && img.naturalWidth > 0) {
    apply();
  } else {
    const cached = srcKey ? COVER_NATURAL_SIZE_CACHE.get(srcKey) : null;
    if (cached) {
      applyMeasured(cached.cls, cached.tierCls);
    }
    img.addEventListener('load', apply, { once: true });
  }
}

export function makeBrandLogo(platform, size = 'md') {
  const meta = platMetaOf(platform);
  const svg = svgEl('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  if (meta.d) {
    svg.appendChild(
      svgEl('path', {
        fill: '#ffffff',
        'fill-rule': meta.fillRule || null,
        d: meta.d,
      })
    );
  } else if (meta.stroke) {
    svg.appendChild(
      svgEl('path', {
        fill: 'none',
        stroke: '#ffffff',
        'stroke-width': '2.2',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        d: meta.stroke,
      })
    );
  } else if (meta.glyph) {
    const txt = svgEl('text', {
      x: '12',
      y: '17',
      'text-anchor': 'middle',
      fill: '#ffffff',
      'font-size': '15',
      'font-weight': '700',
      'font-family': '-apple-system, PingFang SC, sans-serif',
    });
    txt.textContent = meta.glyph;
    svg.appendChild(txt);
  } else {
    svg.appendChild(
      svgEl('path', {
        fill: '#ffffff',
        'fill-rule': 'evenodd',
        d: DEFAULT_ICON_PATH,
      })
    );
  }
  return el('span', { class: `lg ${size} ${meta.cls}`, title: meta.label }, svg);
}

// =========================================================================
// 移动端按系统外跳引导：iOS / HarmonyOS NEXT / Android（含鸿蒙兼容版）/ 其他
// =========================================================================

export function detectMobileOs(uaInput) {
  const ua = String(
    uaInput !== undefined ? uaInput : typeof navigator !== 'undefined' ? navigator.userAgent || '' : ''
  );
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/OpenHarmony|ArkWeb/i.test(ua)) return 'harmony_next';
  if (/HarmonyOS/i.test(ua) && !/Android/i.test(ua)) return 'harmony_next';
  if (/Android/i.test(ua)) return 'android';
  return 'other';
}

export function buildAndroidIntentUrl(step, browserFallbackUrl = null) {
  const pkg = String(step?.androidPackage || '').trim();
  if (!pkg) return String(step?.scheme || '');
  const fallbackPart =
    browserFallbackUrl && isHttpOrHttpsUrl(browserFallbackUrl)
      ? `;S.browser_fallback_url=${encodeURIComponent(String(browserFallbackUrl))}`
      : '';
  const schemeName = String(step?.androidScheme || '').replace(/:\/\/.*$/, '').trim();
  const pathPart = String(step?.androidPath || '').replace(/^\/+/, '');
  if (schemeName) {
    return `intent://${pathPart}#Intent;scheme=${schemeName};package=${pkg}${fallbackPart};end`;
  }
  const action = String(step?.androidAction || 'android.intent.action.MAIN').trim();
  const category = String(step?.androidCategory || 'android.intent.category.LAUNCHER').trim();
  return `intent://#Intent;action=${action};category=${category};package=${pkg}${fallbackPart};end`;
}

export function pickFallbackUrlForOs(meta, webUrl, os) {
  const cleanWeb = webUrl ? String(webUrl) : null;
  const metaFb = meta?.fallback ? String(meta.fallback) : null;
  if (Array.isArray(meta?.steps) && meta.steps.length > 1) {
    return cleanWeb || metaFb || null;
  }
  if (os === 'ios') {
    return metaFb || cleanWeb || null;
  }
  if (metaFb && !metaFb.includes('apps.apple.com')) {
    return cleanWeb || metaFb;
  }
  return cleanWeb || null;
}

export function getDeeplinkMeta(platformKey) {
  if (!platformKey) return null;
  if (registry.deeplinksByFamily.has(platformKey)) {
    return registry.deeplinksByFamily.get(platformKey);
  }
  const fam = familyOf(platformKey);
  return registry.deeplinksByFamily.get(fam) || null;
}

export function applyDeeplinkUrlTemplates(templates, webUrl) {
  if (!Array.isArray(templates) || templates.length === 0 || !webUrl) return null;
  const rawUrl = String(webUrl);
  for (const tpl of templates) {
    if (!tpl || typeof tpl.match !== 'string' || !tpl.match) continue;
    let re;
    try {
      re = new RegExp(tpl.match, 'i');
    } catch {
      continue;
    }
    const m = re.exec(rawUrl);
    if (!m) continue;
    const expand = (input) => String(input).replace(/\$(\d+)/g, (_, idx) => m[Number(idx)] ?? '');
    const scheme = typeof tpl.scheme === 'string' && tpl.scheme ? expand(tpl.scheme) : null;
    const androidPath =
      typeof tpl.androidPath === 'string'
        ? expand(tpl.androidPath)
        : scheme
          ? scheme.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, '')
          : null;
    const pathLabel =
      typeof tpl.pathLabel === 'string' && tpl.pathLabel.trim() ? expand(tpl.pathLabel.trim()) : null;
    return { scheme, androidPath, pathLabel };
  }
  return null;
}

export function resolveDeepLinkPlan(platformKey, webUrl, uaInput) {
  const meta = getDeeplinkMeta(platformKey) || { label: '该平台', scheme: null, app: null, path: '' };
  const os = detectMobileOs(uaInput);
  const fallbackUrl = pickFallbackUrlForOs(meta, webUrl, os);
  const metaTplMatch = applyDeeplinkUrlTemplates(meta.urlTemplates, webUrl);
  const rawSteps =
    Array.isArray(meta.steps) && meta.steps.length > 0
      ? meta.steps
      : meta.scheme
        ? [
            {
              name: meta.app || meta.label,
              scheme: meta.scheme,
              androidPackage: meta.androidPackage || null,
              androidScheme: meta.androidScheme || null,
              androidPath: meta.androidPath || '',
              androidAction: meta.androidAction || null,
              tryingMsg: `正在尝试打开${meta.app || meta.label}…`,
            },
          ]
        : [];

  let matchedTemplate = Boolean(metaTplMatch);
  let matchedPathLabel = metaTplMatch?.pathLabel || null;

  const steps = rawSteps.map((step, idx) => {
    const isLast = idx === rawSteps.length - 1;
    const stepTplMatch = applyDeeplinkUrlTemplates(step.urlTemplates, webUrl) || metaTplMatch;
    if (stepTplMatch) {
      matchedTemplate = true;
      if (!matchedPathLabel && stepTplMatch.pathLabel) matchedPathLabel = stepTplMatch.pathLabel;
    }
    const effStep = stepTplMatch
      ? {
          ...step,
          scheme: stepTplMatch.scheme || step.scheme,
          androidPath:
            stepTplMatch.androidPath !== null && stepTplMatch.androidPath !== undefined
              ? stepTplMatch.androidPath
              : step.androidPath,
        }
      : step;
    const target =
      os === 'android' && effStep.androidPackage
        ? buildAndroidIntentUrl(effStep, isLast ? fallbackUrl : null)
        : String(effStep.scheme || '');
    return {
      name: effStep.name || meta.app || meta.label,
      target,
      tryingMsg: effStep.tryingMsg || `正在尝试打开${effStep.name || meta.app || meta.label}…`,
    };
  });

  return {
    os,
    platformKey,
    app: meta.app || meta.label,
    steps,
    fallbackUrl,
    matchedTemplate,
    matchedPathLabel,
  };
}

export function platformFromUrl(url) {
  const u = String(url || '').toLowerCase();
  if (!u) return null;
  for (const rule of registry.hostRules) {
    if (u.includes(rule.host)) return rule.familyId;
  }
  return null;
}

export function isMobileViewport() {
  if (typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(max-width: 767px)').matches;
}

export function tryDeepLink(scheme, fallbackUrl) {
  if (!scheme) {
    if (fallbackUrl) window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
    return;
  }
  let left = false;
  const markLeft = () => {
    left = true;
  };
  document.addEventListener('visibilitychange', markLeft, { once: true });
  window.addEventListener('pagehide', markLeft, { once: true });
  window.location.href = scheme;
  window.setTimeout(() => {
    document.removeEventListener('visibilitychange', markLeft);
    window.removeEventListener('pagehide', markLeft);
    if (left || document.visibilityState === 'hidden') return;
    if (fallbackUrl) window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
    else showToast('没能唤起 App，请用电脑打开');
  }, 2000);
}

export function tryDeepLinkChain(steps, fallbackUrl, { timeoutMs = 2000, onProgress = null } = {}) {
  const list = Array.isArray(steps) ? steps.filter((s) => s && s.target) : [];
  if (list.length === 0) {
    if (fallbackUrl) window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
    else showToast('没能唤起 App，请用电脑打开');
    return;
  }

  let left = false;
  let timer = null;
  const cleanup = () => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    document.removeEventListener('visibilitychange', onHide);
    window.removeEventListener('pagehide', onHide);
  };
  const onHide = () => {
    if (document.visibilityState === 'hidden' || left) {
      left = true;
      cleanup();
    }
  };
  const onPageHide = () => {
    left = true;
    cleanup();
  };
  document.addEventListener('visibilitychange', onHide);
  window.addEventListener('pagehide', onPageHide, { once: true });

  const notify = (msg, stepIdx) => {
    if (!msg) return;
    if (typeof onProgress === 'function') onProgress(msg, stepIdx);
    else showToast(msg);
  };

  const runStep = (idx) => {
    if (left || document.visibilityState === 'hidden') {
      cleanup();
      return;
    }
    const step = list[idx];
    if (!step) {
      cleanup();
      if (fallbackUrl) {
        notify('未检测到相关 App，已为你打开网页', idx);
        window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
      } else {
        notify('没能唤起 App，请用电脑打开', idx);
      }
      return;
    }
    notify(step.tryingMsg, idx);
    window.location.href = step.target;
    timer = window.setTimeout(() => {
      timer = null;
      if (left || document.visibilityState === 'hidden') {
        cleanup();
        return;
      }
      runStep(idx + 1);
    }, timeoutMs);
  };

  runStep(0);
}

export function openExternalGuide(url, platformKey) {
  const meta = getDeeplinkMeta(platformKey) || { label: '该平台', scheme: null, app: null, path: '' };
  const plan = resolveDeepLinkPlan(platformKey, url);
  const dlg = el('dialog', { class: 'ext-guide', 'aria-labelledby': 'ext-guide-title' });
  const close = () => {
    closeDialogWithAnimation(dlg, { remove: true });
  };
  const option = (titleText, desc, onClick) =>
    el('button', { class: 'ext-guide-opt', type: 'button', onClick }, [
      el('strong', { class: 'ext-guide-opt-title', text: titleText }),
      el('span', { class: 'ext-guide-opt-desc', text: desc }),
    ]);

  const titleText = meta.guideTitle || `${meta.label}创作后台仅支持电脑版`;
  const subText =
    plan.os === 'ios'
      ? '手机上打开会挤在一起，建议用下面任一种方式。若未安装 App，Safari 可能会弹出「无法打开」提示，点好即可自动回落。'
      : '手机上打开会挤在一起，建议用下面任一种方式。';

  const kids = [
    el('div', { class: 'ext-guide-grip', 'aria-hidden': 'true' }),
    el('h3', { class: 'ext-guide-title', id: 'ext-guide-title', text: titleText }),
    el('p', { class: 'ext-guide-sub', text: subText }),
  ];
  if (plan.steps.length > 0) {
    kids.push(
      option(`在 ${meta.app} App 里打开`, plan.matchedPathLabel || meta.path, () => {
        close();
        if (plan.steps.length > 1) {
          tryDeepLinkChain(plan.steps, plan.fallbackUrl);
        } else {
          showToast(plan.steps[0].tryingMsg);
          tryDeepLink(plan.steps[0].target, plan.fallbackUrl);
        }
      })
    );
  }
  kids.push(
    option('复制链接，发到电脑上打开', '复制后粘到电脑浏览器，登录态更稳', async () => {
      try {
        await navigator.clipboard.writeText(url);
        showToast('链接已复制，可在电脑上打开');
      } catch {
        showToast('复制失败，请长按链接手动复制');
      }
      close();
    }),
    option('仍然打开网页', '该页面为电脑版，可能需要横向滚动或缩小查看', () => {
      window.open(url, '_blank', 'noopener,noreferrer');
      close();
    }),
    el('button', { class: 'ext-guide-cancel', type: 'button', text: '取消', onClick: close })
  );
  dlg.appendChild(el('div', { class: 'ext-guide-body' }, kids));
  dlg.addEventListener('cancel', (ev) => {
    ev.preventDefault();
    close();
  });
  dlg.addEventListener('click', (ev) => {
    if (ev.target === dlg) close();
  });
  document.body.appendChild(dlg);
  openModalDialog(dlg);
}

export function openExternalLink(url, platformKey = null) {
  const key = platformKey || platformFromUrl(url);
  const directOpen = () => window.open(url, '_blank', 'noopener,noreferrer');
  if (!isMobileViewport() || !getDeeplinkMeta(key)) {
    directOpen();
    return;
  }
  openExternalGuide(url, key);
}

export function installExternalLinkGuard() {
  document.addEventListener(
    'click',
    (ev) => {
      const a = ev.target && ev.target.closest ? ev.target.closest('a[href^="http"]') : null;
      if (!a) return;
      if (!isMobileViewport()) return;
      if (a.target !== '_blank' && !a.hasAttribute('data-ego-open')) return;
      ev.preventDefault();
      openExternalLink(a.getAttribute('href'), a.getAttribute('data-platform'));
    },
    true
  );
}
