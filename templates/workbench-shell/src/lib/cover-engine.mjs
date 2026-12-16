import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadCoverSpecs, REPO_ROOT } from './rules-loader.mjs';
import { isValidDateStr, todayShanghai } from './time.mjs';
import { renderHtmlToPngWithChrome, requireChromeBinary } from '../adapters/media/headless-chrome.mjs';
import {
  resolveSafeCoverImagePath,
  resolveSafeCoverOutputPath,
  sanitizeSlugSegment,
} from './cover-paths.mjs';
import {
  appendCoverUsageRecord,
  computeCoverTierStats,
  loadCoverUsage,
} from './cover-usage-store.mjs';

export const STARTER_REGISTRY_PATH = path.join(REPO_ROOT, 'rules', 'cover-starter', 'registry.json');
export const ADAPTIVE_TEMPLATE_PATH = path.join(
  REPO_ROOT,
  'rules',
  'cover-starter',
  'templates',
  'adaptive',
  'generic.html'
);

const MOOD_PALETTES = Object.freeze({
  'dark-tech': {
    bg: '#0A0E17',
    bgGrad: 'radial-gradient(760px 560px at 84% 12%, rgba(242, 84, 78, 0.16), transparent 64%), linear-gradient(160deg, #0E1526 0%, #090D16 55%, #060910 100%)',
    card: '#111827',
    ink: '#F4F7FC',
    inkMuted: '#9FB0C8',
    accent: '#F5B841',
    accentSoft: 'rgba(245, 184, 65, 0.15)',
    accentInk: '#111827',
    line: 'rgba(148, 163, 184, 0.22)',
  },
  'bold-editorial': {
    bg: '#FAF7F0',
    bgGrad: 'linear-gradient(180deg, #FAF7F0 0%, #F4EFE4 100%)',
    card: '#FFFFFF',
    ink: '#121212',
    inkMuted: '#4A453E',
    accent: '#D6392E',
    accentSoft: 'rgba(214, 57, 46, 0.12)',
    accentInk: '#FFFDF9',
    line: 'rgba(18, 18, 18, 0.18)',
  },
  'blueprint-craft': {
    bg: '#153B63',
    bgGrad: 'radial-gradient(900px 680px at 24% 18%, rgba(56, 139, 219, 0.26), transparent 64%), linear-gradient(156deg, #194572 0%, #14375C 55%, #0F2A47 100%)',
    card: '#102C49',
    ink: '#F8FBFF',
    inkMuted: '#BFE0FF',
    accent: '#FEF08A',
    accentSoft: 'rgba(254, 240, 138, 0.16)',
    accentInk: '#1B2430',
    line: 'rgba(191, 224, 255, 0.24)',
  },
  'warm-editorial': {
    bg: '#FAF7F2',
    bgGrad: 'radial-gradient(860px 640px at 50% 18%, rgba(255, 255, 255, 0.78), transparent 72%), #FAF7F2',
    card: '#FFFFFF',
    ink: '#1A1512',
    inkMuted: '#5A5148',
    accent: '#CC463C',
    accentSoft: '#FBF0EC',
    accentInk: '#FFFDF9',
    line: '#E4DDD2',
  },
});

const DEFAULT_PALETTE = MOOD_PALETTES['warm-editorial'];

export function todayDateStr(ms = Date.now()) {
  return todayShanghai(ms);
}

export function validateDateStr(str) {
  const clean = String(str ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    throw new Error(`日期格式非法 "${str}"，须为 YYYY-MM-DD`);
  }
  if (!isValidDateStr(clean)) {
    throw new Error(`无效日期 "${str}"，请提供真实存在的公历日期（YYYY-MM-DD）`);
  }
  return clean;
}

function diffDays(dateA, dateB) {
  const ta = Date.parse(`${dateA}T00:00:00Z`);
  const tb = Date.parse(`${dateB}T00:00:00Z`);
  return Math.round((ta - tb) / 86400000);
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function normalizeTier({ tier = '', isKey = false, defaultTier = 'routine' } = {}) {
  const raw = String(tier || '').trim().toLowerCase();
  if (!raw) {
    if (isKey) return 'flagship';
    return String(defaultTier || 'routine').trim().toLowerCase() === 'flagship' ? 'flagship' : 'routine';
  }
  if (['routine', 'standard', 'template', '常规', '日常'].includes(raw)) {
    if (isKey) {
      throw new Error(
        `参数冲突：--key（旗舰重点稿）与 --tier ${tier}（常规直出）不能同时指定，请仅保留其一`
      );
    }
    return 'routine';
  }
  if (['flagship', 'key', 'hero', 'custom', '旗舰', '重点', '重点稿'].includes(raw)) {
    return 'flagship';
  }
  throw new Error(`非法的封面分级 --tier "${tier}"，仅支持 routine（常规直出）或 flagship（旗舰定制）`);
}

export function normalizeTags(raw, specsConfig = loadCoverSpecs()) {
  if (!raw) return [];
  const synonyms = specsConfig?.tagSynonyms || {};
  const list = Array.isArray(raw) ? raw : String(raw).split(/[,，、\s]+/);
  const out = [];
  for (const item of list) {
    const t = String(item || '').trim().toLowerCase();
    if (!t) continue;
    const mapped = synonyms[t] || synonyms[item.trim()] || t;
    if (!out.includes(mapped)) out.push(mapped);
  }
  return out;
}

export function listCoverSpecs(specsConfig = loadCoverSpecs(), { platform = '' } = {}) {
  const platformsMap = specsConfig?.platforms || {};
  let filterFamily = '';
  if (platform) {
    const resolved = resolveCoverSpec(platform, '', specsConfig);
    filterFamily = resolved.platformFamily;
  }

  const items = [];
  for (const [familyId, famObj] of Object.entries(platformsMap)) {
    if (filterFamily && familyId !== filterFamily) continue;
    const variants = famObj.variants || {};
    for (const [variantId, vObj] of Object.entries(variants)) {
      items.push({
        specKey: vObj.specKey || `${familyId}:${variantId}`,
        platformFamily: familyId,
        platformLabel: famObj.label || familyId,
        variant: variantId,
        isDefaultVariant: famObj.defaultVariant === variantId,
        label: vObj.label || `${famObj.label || familyId} ${variantId}`,
        width: Number(vObj.width),
        height: Number(vObj.height),
        aspect: String(vObj.aspect || ''),
        layoutMode: String(vObj.layoutMode || ''),
        aliases: [...(vObj.aliases || [])],
        platformAliases: [...(famObj.aliases || [])],
        templateKeys: [...(vObj.templateKeys || [])],
        fallbackTemplateKeys: [...(vObj.fallbackTemplateKeys || [])],
        safeZone: String(vObj.safeZone || ''),
      });
    }
  }
  return items;
}

function formatSupportedPlatformsHint(specsConfig) {
  const platformsMap = specsConfig?.platforms || {};
  return Object.entries(platformsMap)
    .map(([id, obj]) => {
      const vars = Object.keys(obj.variants || {}).join('|');
      return `${id}(${obj.label || id}: ${vars})`;
    })
    .join(', ');
}

export function resolveCoverSpec(platformInput, variantInput = '', specsConfig = loadCoverSpecs()) {
  const rawPlat = String(platformInput || '').trim();
  const rawVar = String(variantInput || '').trim();
  if (!rawPlat) {
    throw new Error(`缺少必填参数 --platform，支持平台：${formatSupportedPlatformsHint(specsConfig)}`);
  }

  const platformsMap = specsConfig?.platforms || {};
  const specAliases = specsConfig?.specAliases || {};
  const lowerPlat = rawPlat.toLowerCase();
  const lowerVar = rawVar.toLowerCase();

  // 1) 直接命中 specKey（如 "family:variant"）
  let matchedFamilyId = null;
  let matchedVariantId = null;

  if (lowerPlat.includes(':')) {
    const [pPart, vPart] = lowerPlat.split(':', 2);
    if (platformsMap[pPart] && platformsMap[pPart].variants?.[vPart]) {
      matchedFamilyId = pPart;
      matchedVariantId = vPart;
    }
  }

  // 2) 通过 specAliases 精确匹配（未传 --variant 时，支持旧短名/变体短名直达）
  if (!matchedFamilyId && !lowerVar) {
    const aliasHit = specAliases[lowerPlat] || specAliases[rawPlat];
    if (aliasHit && aliasHit.includes(':')) {
      const [pPart, vPart] = aliasHit.split(':', 2);
      if (platformsMap[pPart] && platformsMap[pPart].variants?.[vPart]) {
        matchedFamilyId = pPart;
        matchedVariantId = vPart;
      }
    }
  }

  // 3) 匹配平台族（ID 或 aliases）
  if (!matchedFamilyId) {
    for (const [famId, famObj] of Object.entries(platformsMap)) {
      const aliases = (famObj.aliases || []).map((a) => String(a).toLowerCase());
      if (famId.toLowerCase() === lowerPlat || aliases.includes(lowerPlat)) {
        matchedFamilyId = famId;
        break;
      }
    }
  }

  // 4) 若仍未命中且存在 specAliases，解析其 platformFamily 再结合 --variant
  if (!matchedFamilyId) {
    const aliasHit = specAliases[lowerPlat] || specAliases[rawPlat];
    if (aliasHit && aliasHit.includes(':')) {
      const [pPart] = aliasHit.split(':', 2);
      if (platformsMap[pPart]) matchedFamilyId = pPart;
    }
  }

  if (!matchedFamilyId) {
    throw new Error(`不支持的平台 "${rawPlat}"，支持平台：${formatSupportedPlatformsHint(specsConfig)}`);
  }

  const famObj = platformsMap[matchedFamilyId];
  const variantsMap = famObj.variants || {};

  if (!matchedVariantId) {
    if (!lowerVar) {
      matchedVariantId = famObj.defaultVariant || Object.keys(variantsMap)[0];
    } else {
      for (const [vId, vObj] of Object.entries(variantsMap)) {
        const vAliases = (vObj.aliases || []).map((a) => String(a).toLowerCase());
        if (vId.toLowerCase() === lowerVar || vAliases.includes(lowerVar)) {
          matchedVariantId = vId;
          break;
        }
      }
      if (!matchedVariantId) {
        const validVars = Object.entries(variantsMap)
          .map(([vId, vObj]) => `${vId}(${vObj.width}×${vObj.height})`)
          .join(', ');
        throw new Error(`平台 "${matchedFamilyId}" 不支持规格变体 "${rawVar}"，可选：${validVars}`);
      }
    }
  }

  const vObj = variantsMap[matchedVariantId];
  if (!vObj) {
    throw new Error(`平台 "${matchedFamilyId}" 缺少规格定义 "${matchedVariantId}"`);
  }

  return {
    specKey: vObj.specKey || `${matchedFamilyId}:${matchedVariantId}`,
    platformFamily: matchedFamilyId,
    platformLabel: famObj.label || matchedFamilyId,
    variant: matchedVariantId,
    label: vObj.label || `${famObj.label || matchedFamilyId} ${matchedVariantId}`,
    width: Number(vObj.width),
    height: Number(vObj.height),
    aspect: String(vObj.aspect || ''),
    layoutMode: String(vObj.layoutMode || 'portrait-3x4'),
    templateKeys: [...(vObj.templateKeys || [])],
    fallbackTemplateKeys: [...(vObj.fallbackTemplateKeys || [])],
    safeZone: String(vObj.safeZone || ''),
    requestedPlatform: rawPlat,
    requestedVariant: rawVar || null,
  };
}

export function resolveRegistryPath(cfg = null, explicitPath = '') {
  const candidates = [
    explicitPath,
    process.env.WB_COVER_REGISTRY,
    cfg?.cover?.registryPath,
    STARTER_REGISTRY_PATH,
  ];
  for (const item of candidates) {
    const clean = String(item || '').trim();
    if (clean) return path.resolve(clean);
  }
  return STARTER_REGISTRY_PATH;
}

export function resolveUsagePath(cfg = null, explicitPath = '', homeDir = '') {
  const candidates = [
    explicitPath,
    process.env.WB_COVER_USAGE,
    cfg?.cover?.usagePath,
  ];
  for (const item of candidates) {
    const clean = String(item || '').trim();
    if (clean) return path.resolve(clean);
  }
  const baseHome = homeDir || cfg?.home_dir || path.join(os.homedir(), '.local', 'share', 'ai-workbench');
  return path.join(path.resolve(baseHome), 'cover-usage.sqlite');
}

function inferMoodFromTone(toneRaw) {
  const t = String(toneRaw || '').trim().toLowerCase();
  if (!t) return 'warm-editorial';
  if (MOOD_PALETTES[t]) return t;
  if (/dark|tech|极客|科技|深色|暗色|黑/.test(t)) return 'dark-tech';
  if (/blueprint|建筑|蓝图|架构|工程/.test(t)) return 'blueprint-craft';
  if (/bold|punch|强对比|冲突|冲击|爆款/.test(t)) return 'bold-editorial';
  return 'warm-editorial';
}

function normalizeLegacyPlatforms(platformsObj) {
  if (!platformsObj || typeof platformsObj !== 'object' || Array.isArray(platformsObj)) return {};
  const out = {};
  for (const [k, entry] of Object.entries(platformsObj)) {
    if (!entry || typeof entry !== 'object') continue;
    const next = { ...entry };
    if ((!next.width || !next.height) && typeof next.size === 'string') {
      const m = /^(\d+)\s*[xX×]\s*(\d+)$/.exec(next.size.trim());
      if (m) {
        next.width = Number(m[1]);
        next.height = Number(m[2]);
      }
    }
    out[k] = next;
  }
  return out;
}

function normalizeStyleEntry(raw, { fromLegacyTemplates = false } = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  if (!id) return null;
  const topicTags = Array.isArray(raw.topicTags)
    ? raw.topicTags
    : Array.isArray(raw.tags)
      ? raw.tags
      : [];
  const audiences = Array.isArray(raw.audiences) && raw.audiences.length > 0 ? raw.audiences : ['c', 'b'];
  const slotSchema =
    raw.slotSchema && typeof raw.slotSchema === 'object'
      ? raw.slotSchema
      : raw.slots && typeof raw.slots === 'object'
        ? raw.slots
        : {};
  const mood = raw.mood ? String(raw.mood).trim() : inferMoodFromTone(raw.tone);
  const moodLabel = String(raw.moodLabel || raw.tone || mood).trim();
  return {
    ...raw,
    id,
    name: String(raw.name || id).trim(),
    role: String(raw.role || raw.description || '').trim(),
    mood,
    moodLabel,
    density: String(raw.density || 'medium').trim(),
    topicTags: topicTags.map((x) => String(x || '').trim()).filter(Boolean),
    audiences: audiences.map((x) => String(x || '').trim().toLowerCase()).filter(Boolean),
    status: String(raw.status || 'active').trim(),
    version: String(raw.version || '1.0.0').trim(),
    platforms: normalizeLegacyPlatforms(raw.platforms),
    slotSchema,
    ...(fromLegacyTemplates ? { _fromLegacyTemplates: true } : {}),
  };
}

export function loadCoverRegistry(registryPath) {
  const abs = path.resolve(registryPath);
  if (!fs.existsSync(abs)) {
    throw new Error(`找不到封面模板注册表：${abs}`);
  }
  let data;
  try {
    const rawText = fs.readFileSync(abs, 'utf8').replace(/^\uFEFF/, '');
    data = JSON.parse(rawText);
  } catch (err) {
    throw new Error(`封面模板注册表 JSON 损坏（${abs}）：${err.message}`);
  }
  const hasStyles = Boolean(data && Array.isArray(data.styles));
  const hasTemplates = Boolean(data && Array.isArray(data.templates));
  if (!hasStyles && !hasTemplates) {
    throw new Error(`封面模板注册表结构无效（缺少 styles 数组，也未检测到兼容的 templates 数组）：${abs}`);
  }
  const rawList = hasStyles ? data.styles : data.templates;
  const styles = rawList
    .map((item) => normalizeStyleEntry(item, { fromLegacyTemplates: !hasStyles }))
    .filter(Boolean);
  return {
    ...data,
    styles,
    _legacyFormat: !hasStyles,
    _registryPath: abs,
    _baseDir: path.dirname(abs),
  };
}

function ratioMatches(w1, h1, w2, h2, tolerance = 0.018) {
  if (!w1 || !h1 || !w2 || !h2) return false;
  const r1 = w1 / h1;
  const r2 = w2 / h2;
  return Math.abs(r1 - r2) / r2 <= tolerance;
}

export function resolveStyleTemplateMatch(
  styleObj,
  spec,
  { baseDir = REPO_ROOT, ratioTolerance = 0.018, legacySize = false } = {}
) {
  const platMap = styleObj?.platforms && typeof styleObj.platforms === 'object' ? styleObj.platforms : {};

  // 1) 命中当前规格专属模板键
  for (const key of spec.templateKeys || []) {
    const entry = platMap[key];
    if (!entry || !entry.template) continue;
    const absTpl = path.resolve(baseDir, entry.template);
    if (!fs.existsSync(absTpl)) continue;

    const nativeW = Number(entry.width);
    const nativeH = Number(entry.height);
    if (legacySize && nativeW > 0 && nativeH > 0) {
      return {
        matchedKey: key,
        templatePath: entry.template,
        templateAbsPath: absTpl,
        nativeWidth: nativeW,
        nativeHeight: nativeH,
        targetWidth: nativeW,
        targetHeight: nativeH,
        adaptationMode: 'native-legacy',
        needsVisualReview: false,
        visualReviewReason: null,
      };
    }
    if (nativeW === spec.width && nativeH === spec.height) {
      return {
        matchedKey: key,
        templatePath: entry.template,
        templateAbsPath: absTpl,
        nativeWidth: nativeW,
        nativeHeight: nativeH,
        targetWidth: spec.width,
        targetHeight: spec.height,
        adaptationMode: 'native',
        needsVisualReview: false,
        visualReviewReason: null,
      };
    }
    if (ratioMatches(nativeW, nativeH, spec.width, spec.height, ratioTolerance)) {
      return {
        matchedKey: key,
        templatePath: entry.template,
        templateAbsPath: absTpl,
        nativeWidth: nativeW,
        nativeHeight: nativeH,
        targetWidth: spec.width,
        targetHeight: spec.height,
        adaptationMode: 'aspect-scaled',
        needsVisualReview: true,
        visualReviewReason: `复用同比例已有模板 ${entry.template}（原生 ${nativeW}×${nativeH}）等比缩放到目标规格 ${spec.width}×${spec.height}，首次上线需人工视觉走查字号与留白`,
      };
    }
  }

  // 2) 命中跨平台同比例复用键（需视觉走查；若变量不足渲染时自动降级到参数化通用版式）
  for (const key of spec.fallbackTemplateKeys || []) {
    const entry = platMap[key];
    if (!entry || !entry.template) continue;
    const absTpl = path.resolve(baseDir, entry.template);
    if (!fs.existsSync(absTpl)) continue;
    const nativeW = Number(entry.width);
    const nativeH = Number(entry.height);
    if (ratioMatches(nativeW, nativeH, spec.width, spec.height, ratioTolerance)) {
      return {
        matchedKey: key,
        templatePath: entry.template,
        templateAbsPath: absTpl,
        nativeWidth: nativeW,
        nativeHeight: nativeH,
        targetWidth: spec.width,
        targetHeight: spec.height,
        adaptationMode: 'cross-platform-reuse',
        needsVisualReview: true,
        visualReviewReason: `当前风格无 ${spec.specKey} 专属模板，复用同比例模板 ${entry.template}（${nativeW}×${nativeH} → ${spec.width}×${spec.height}），必须进行人工视觉走查与安全区核验`,
      };
    }
  }

  // 3) 参数化通用自适应版式补齐（强制标出需视觉走查）
  const adaptiveAbs = styleObj?.adaptiveTemplate
    ? path.resolve(baseDir, styleObj.adaptiveTemplate)
    : ADAPTIVE_TEMPLATE_PATH;
  const finalAdaptiveAbs = fs.existsSync(adaptiveAbs) ? adaptiveAbs : ADAPTIVE_TEMPLATE_PATH;
  if (!fs.existsSync(finalAdaptiveAbs)) {
    return null;
  }

  return {
    matchedKey: null,
    templatePath: path.relative(REPO_ROOT, finalAdaptiveAbs).split(path.sep).join('/'),
    templateAbsPath: finalAdaptiveAbs,
    nativeWidth: spec.width,
    nativeHeight: spec.height,
    targetWidth: spec.width,
    targetHeight: spec.height,
    adaptationMode: 'generic-adaptive',
    needsVisualReview: true,
    visualReviewReason: `当前风格未提供 ${spec.specKey}（${spec.width}×${spec.height}，${spec.aspect}）专属手工模板，已使用参数化通用自适应版式（${spec.layoutMode}）补齐，发布前需视觉走查`,
  };
}

function normalizeRecordPlatformFamily(rec, specsConfig) {
  if (!rec) return '';
  for (const raw of [rec.spec_key, rec.platform]) {
    if (!raw) continue;
    try {
      return resolveCoverSpec(raw, '', specsConfig).platformFamily;
    } catch {
      // fall back to raw string
    }
  }
  return String(rec.platform || '').trim().toLowerCase();
}

export function selectCoverTemplate({
  registry,
  usage = { version: 2, records: [] },
  specsConfig = loadCoverSpecs(),
  platform,
  variant = '',
  tags = [],
  audience = '',
  date = todayDateStr(),
  density = '',
  tier = '',
  isKey = false,
  baseDir = '',
  legacySize = false,
} = {}) {
  validateDateStr(date);
  const spec = resolveCoverSpec(platform, variant, specsConfig);
  const resolvedTier = normalizeTier({
    tier,
    isKey,
    defaultTier: specsConfig?.defaultTier || 'routine',
  });
  const effectiveBaseDir = baseDir || registry?._baseDir || REPO_ROOT;
  const ratioTolerance = Number(specsConfig?.ratioTolerance || 0.018);

  const tierPolicy = specsConfig?.tierPolicy || {};
  const tierStats = computeCoverTierStats(usage?.records || [], {
    targetRoutinePct: Number(tierPolicy.routineTargetPct || 90),
    targetFlagshipPct: Number(tierPolicy.flagshipTargetPct || 10),
  });

  // 90/10 旗舰档拦截：不套用模板、绝不自动调用付费生图、未获预算授权不触发
  if (resolvedTier === 'flagship') {
    return {
      ok: true,
      use_template: false,
      tier: 'flagship',
      mode: 'flagship-custom',
      auto_triggered_generation: false,
      budget_authorization_required: true,
      platform: spec.platformFamily,
      platform_label: spec.platformLabel,
      variant: spec.variant,
      spec_key: spec.specKey,
      dimensions: { width: spec.width, height: spec.height, aspect: spec.aspect },
      safe_zone: spec.safeZone,
      date,
      template_id: null,
      style: null,
      adaptation_mode: 'flagship-custom',
      needs_visual_review: true,
      visual_review_reason: '旗舰档走人工/高阶 AI 定制流程，须经视觉与品牌走查',
      reason:
        tierPolicy.flagshipGuidance ||
        '本轮标记为旗舰档（--tier flagship / --key），按 90/10 默认分流不套用常规模板；仅在获得预算授权后再交由视觉设计或 Nano Banana 高阶 AI 生图定制，本工具绝不自动触发付费生图。',
      policy: {
        routine_target_pct: Number(tierPolicy.routineTargetPct || 90),
        flagship_target_pct: Number(tierPolicy.flagshipTargetPct || 10),
        advisory_only: true,
        hard_quota_enforced: false,
        allow_auto_paid_generation: false,
      },
      tier_stats_snapshot: {
        total: tierStats.total,
        routine_count: tierStats.routine_count,
        flagship_count: tierStats.flagship_count,
        routine_pct: tierStats.routine_pct,
        flagship_pct: tierStats.flagship_pct,
      },
      candidates: [],
    };
  }

  const normTags = normalizeTags(tags, specsConfig);
  const normAudience = audience ? String(audience).trim().toLowerCase() : '';
  if (normAudience && !['c', 'b'].includes(normAudience)) {
    throw new Error(`非法 --audience "${audience}"，仅支持 c 或 b`);
  }

  const eligibleEntries = [];
  for (const s of registry.styles || []) {
    if (s.status !== 'active') continue;
    const match = resolveStyleTemplateMatch(s, spec, {
      baseDir: effectiveBaseDir,
      ratioTolerance,
      legacySize,
    });
    if (!match) continue;
    eligibleEntries.push({ style: s, match });
  }

  if (eligibleEntries.length === 0) {
    throw new Error(`平台规格 "${spec.specKey}" 当前没有任何可用（active 且模板可用）的封面风格`);
  }

  const platRecords = (usage?.records || [])
    .filter((r) => r && r.template_id && normalizeRecordPlatformFamily(r, specsConfig) === spec.platformFamily)
    .map((r, idx) => ({ ...r, _idx: idx }))
    .sort((a, b) => {
      if (a.date !== b.date) return String(a.date).localeCompare(String(b.date));
      const ta = String(a.recorded_at || '');
      const tb = String(b.recorded_at || '');
      if (ta !== tb) return ta.localeCompare(tb);
      return a._idx - b._idx;
    });

  const recent3 = platRecords.slice(-3);
  const recent3Ids = new Set(recent3.map((r) => r.template_id));
  const lastRec = platRecords.length > 0 ? platRecords[platRecords.length - 1] : null;
  const lastStyle = lastRec ? (registry.styles || []).find((s) => s.id === lastRec.template_id) : null;
  const lastMood = lastStyle?.mood || lastRec?.mood || null;

  const statsById = new Map();
  for (const { style: s } of eligibleEntries) {
    const recs = platRecords.filter((r) => r.template_id === s.id);
    const count14d = recs.filter((r) => {
      const d = diffDays(date, r.date);
      return d >= 0 && d < 14;
    }).length;
    const lastUsed = recs.length > 0 ? recs[recs.length - 1].date : '';
    statsById.set(s.id, { count14d, lastUsed });
  }

  let pool = eligibleEntries.filter(
    ({ style: s }) => !recent3Ids.has(s.id) && (!lastMood || s.mood !== lastMood)
  );
  let degraded = false;
  let degradeReason = null;

  if (pool.length === 0) {
    const relaxMood = eligibleEntries.filter(({ style: s }) => !recent3Ids.has(s.id));
    if (relaxMood.length > 0) {
      pool = relaxMood;
      degraded = true;
      degradeReason = `排除平台 ${spec.platformFamily} 最近 3 篇已用模板后，仅剩与上一篇相同氛围（${lastMood}）的模板，已降级放宽同氛围限制`;
    } else {
      const relaxRecent3 = eligibleEntries.filter(
        ({ style: s }) => !lastRec || s.id !== lastRec.template_id
      );
      if (relaxRecent3.length > 0) {
        pool = relaxRecent3;
        degraded = true;
        degradeReason = `平台 ${spec.platformFamily} 当前可用模板数量（${eligibleEntries.length}）不足以避开全部近 3 篇，已降级为仅避开上一篇模板（${lastRec.template_id}）`;
      } else {
        pool = [...eligibleEntries];
        degraded = true;
        degradeReason = `平台 ${spec.platformFamily} 仅剩 1 套可用模板（${eligibleEntries[0].style.id}），已降级允许连续使用`;
      }
    }
  }

  const poolIds = new Set(pool.map(({ style }) => style.id));

  const evaluated = eligibleEntries.map(({ style: s, match }) => {
    const st = statsById.get(s.id);
    const matchedTags = normTags.filter((t) => (s.topicTags || []).includes(t));
    const tagRatio = normTags.length > 0 ? matchedTags.length / normTags.length : 0;
    const tagScore = matchedTags.length * 10 + Math.round(tagRatio * 5);
    const audienceBonus = normAudience && (s.audiences || []).includes(normAudience) ? 3 : 0;
    const densityBonus = density && s.density === density ? 2 : 0;

    let fatiguePenalty = 0;
    if (s.fatigueGuard && st.count14d >= (s.fatigueGuard.maxRecent14d ?? 2)) {
      fatiguePenalty = s.fatigueGuard.penalty ?? 8;
    }

    const totalScore = tagScore + audienceBonus + densityBonus - fatiguePenalty;
    const excludedReasons = [];
    if (recent3Ids.has(s.id)) excludedReasons.push('近3篇已用');
    if (lastMood && s.mood === lastMood) excludedReasons.push(`与上一篇同氛围(${lastMood})`);

    return {
      id: s.id,
      name: s.name,
      mood: s.mood,
      moodLabel: s.moodLabel || s.mood,
      density: s.density || 'medium',
      adaptation_mode: match.adaptationMode,
      needs_visual_review: match.needsVisualReview,
      eligible_in_final_pool: poolIds.has(s.id),
      excluded_reasons: excludedReasons,
      matched_tags: matchedTags,
      score: totalScore,
      score_detail: {
        tagScore,
        audienceBonus,
        densityBonus,
        fatiguePenalty,
      },
      recent_14d_count: st.count14d,
      last_used: st.lastUsed || null,
    };
  });

  const rankedPool = evaluated
    .filter((e) => e.eligible_in_final_pool)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.recent_14d_count !== b.recent_14d_count) return a.recent_14d_count - b.recent_14d_count;
      const la = a.last_used || '';
      const lb = b.last_used || '';
      if (la !== lb) return la.localeCompare(lb);
      return a.id.localeCompare(b.id);
    });

  const winnerEval = rankedPool[0];
  const winnerEntry = eligibleEntries.find((e) => e.style.id === winnerEval.id);
  const winnerObj = winnerEntry.style;
  const winnerMatch = winnerEntry.match;

  const reasonParts = [];
  if (winnerEval.matched_tags.length > 0) {
    reasonParts.push(`命中标签 [${winnerEval.matched_tags.join(', ')}]（得分 ${winnerEval.score}）`);
  } else {
    reasonParts.push(`未指定或无直接标签命中，按轮换均衡策略决胜（得分 ${winnerEval.score}）`);
  }
  reasonParts.push(`近 14 天在 ${spec.platformFamily} 使用 ${winnerEval.recent_14d_count} 次`);
  reasonParts.push(winnerEval.last_used ? `上次使用 ${winnerEval.last_used}` : '该平台尚未用过');
  if (winnerMatch.needsVisualReview && winnerMatch.visualReviewReason) {
    reasonParts.push(`视觉走查提醒：${winnerMatch.visualReviewReason}`);
  }
  if (degraded) reasonParts.push(`降级说明：${degradeReason}`);

  return {
    ok: true,
    use_template: true,
    tier: 'routine',
    mode: 'template',
    auto_triggered_generation: false,
    platform: spec.platformFamily,
    platform_label: spec.platformLabel,
    variant: spec.variant,
    spec_key: spec.specKey,
    date,
    input_tags: normTags,
    template_id: winnerObj.id,
    style: winnerObj.name,
    role: winnerObj.role || '',
    mood: winnerObj.mood || '',
    mood_label: winnerObj.moodLabel || winnerObj.mood || '',
    template_path: winnerMatch.templatePath,
    dimensions: {
      width: winnerMatch.targetWidth,
      height: winnerMatch.targetHeight,
      aspect: spec.aspect,
      native_width: winnerMatch.nativeWidth,
      native_height: winnerMatch.nativeHeight,
    },
    safe_zone: spec.safeZone,
    adaptation_mode: winnerMatch.adaptationMode,
    needs_visual_review: winnerMatch.needsVisualReview,
    visual_review_reason: winnerMatch.visualReviewReason,
    degraded,
    degrade_reason: degradeReason,
    reason: reasonParts.join('；'),
    policy: {
      routine_target_pct: Number(tierPolicy.routineTargetPct || 90),
      flagship_target_pct: Number(tierPolicy.flagshipTargetPct || 10),
      advisory_only: true,
      hard_quota_enforced: false,
      allow_auto_paid_generation: false,
    },
    tier_stats_snapshot: {
      total: tierStats.total,
      routine_count: tierStats.routine_count,
      flagship_count: tierStats.flagship_count,
      routine_pct: tierStats.routine_pct,
      flagship_pct: tierStats.flagship_pct,
    },
    candidates: [
      ...rankedPool,
      ...evaluated.filter((e) => !e.eligible_in_final_pool),
    ],
  };
}

export function recordCoverUsage({
  registry,
  usagePath,
  specsConfig = loadCoverSpecs(),
  platform,
  variant = '',
  templateId = '',
  tier = '',
  isKey = false,
  needsVisualReview = null,
  mode = '',
  date = todayDateStr(),
  workId = '',
  title = '',
  baseDir = '',
} = {}) {
  validateDateStr(date);
  const spec = resolveCoverSpec(platform, variant, specsConfig);
  const resolvedTier = normalizeTier({
    tier,
    isKey,
    defaultTier: specsConfig?.defaultTier || 'routine',
  });
  const effectiveBaseDir = baseDir || registry?._baseDir || REPO_ROOT;

  let styleObj = null;
  let computedReview = Boolean(needsVisualReview);
  if (resolvedTier === 'routine') {
    if (!templateId) {
      throw new Error('routine 常规档记录必须提供 --template <风格ID>（若记录旗舰定制请传 --tier flagship）');
    }
    styleObj = (registry?.styles || []).find((s) => s.id === templateId);
    if (!styleObj) {
      throw new Error(`未知模板 ID "${templateId}"`);
    }
    const match = resolveStyleTemplateMatch(styleObj, spec, {
      baseDir: effectiveBaseDir,
      ratioTolerance: Number(specsConfig?.ratioTolerance || 0.018),
    });
    if (!match) {
      throw new Error(`模板 "${templateId}" 无法适配平台规格 "${spec.specKey}"`);
    }
    if (needsVisualReview === null || needsVisualReview === undefined) {
      computedReview = match.needsVisualReview;
    }
  } else {
    if (templateId) {
      styleObj = (registry?.styles || []).find((s) => s.id === templateId) || null;
    }
    if (needsVisualReview === null || needsVisualReview === undefined) {
      computedReview = true;
    }
  }

  return appendCoverUsageRecord(usagePath, {
    platform: spec.platformFamily,
    spec_key: spec.specKey,
    variant: spec.variant,
    template_id: resolvedTier === 'flagship' ? (templateId || null) : styleObj.id,
    mood: styleObj?.mood || null,
    tier: resolvedTier,
    mode: mode || (resolvedTier === 'flagship' ? 'flagship-custom' : 'template'),
    needs_visual_review: computedReview,
    date,
    work_id: workId || null,
    title: title || null,
  });
}

function readPngSize(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) {
    throw new Error(`产物不是有效 PNG：${filePath}`);
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bytes: buf.length,
  };
}

function toImageDataUri(imgPath, { baseDirs = [], allowedRoot = '' } = {}) {
  const resolved = resolveSafeCoverImagePath(imgPath, { baseDirs, allowedRoot });
  return `data:${resolved.mime};base64,${fs.readFileSync(resolved.absPath).toString('base64')}`;
}

function collectKnownSpecSectionKeys(specsConfig, registry) {
  const keys = new Set(['vars', 'images', 'common', 'meta', 'style']);
  for (const [famId, famObj] of Object.entries(specsConfig?.platforms || {})) {
    keys.add(famId);
    for (const al of famObj.aliases || []) keys.add(String(al));
    for (const [vId, vObj] of Object.entries(famObj.variants || {})) {
      keys.add(vId);
      keys.add(vObj.specKey || `${famId}:${vId}`);
      for (const tk of vObj.templateKeys || []) keys.add(String(tk));
      for (const fk of vObj.fallbackTemplateKeys || []) keys.add(String(fk));
    }
  }
  for (const pk of Object.keys(registry?.platforms || {})) {
    keys.add(pk);
  }
  return keys;
}

export function extractVarsAndImages(rawCfg, spec, matchedKey, specsConfig, registry) {
  const vars = {};
  const images = {};
  const skipTopKeys = collectKnownSpecSectionKeys(specsConfig, registry);

  const applyLayer = (layer) => {
    if (!layer || typeof layer !== 'object' || Array.isArray(layer)) return;
    if (layer.vars && typeof layer.vars === 'object') Object.assign(vars, layer.vars);
    if (layer.images && typeof layer.images === 'object') Object.assign(images, layer.images);
    for (const [k, v] of Object.entries(layer)) {
      if (skipTopKeys.has(k)) continue;
      if (typeof v === 'string' || typeof v === 'number') {
        if (k.endsWith('Uri')) images[k] = String(v);
        else vars[k] = String(v);
      }
    }
  };

  applyLayer(rawCfg);
  applyLayer(rawCfg?.common);

  const candidateLayers = [];
  if (spec?.fallbackTemplateKeys) candidateLayers.push(...spec.fallbackTemplateKeys);
  if (matchedKey) candidateLayers.push(matchedKey);
  if (spec?.templateKeys) candidateLayers.push(...spec.templateKeys);
  if (spec?.platformFamily) candidateLayers.push(spec.platformFamily);
  if (spec?.variant) candidateLayers.push(spec.variant);
  if (spec?.specKey) candidateLayers.push(spec.specKey);

  // 去重按从泛到专顺序叠加
  const seen = new Set();
  for (const k of candidateLayers) {
    if (!k || seen.has(k)) continue;
    seen.add(k);
    if (rawCfg && rawCfg[k] && typeof rawCfg[k] === 'object') {
      applyLayer(rawCfg[k]);
    }
  }

  return { vars, images };
}

function checkSlotLimits(styleObj, matchedKey, vars) {
  const warnings = [];
  const schema = styleObj?.slotSchema || {};
  for (const [key, def] of Object.entries(schema)) {
    if (!def || def.type === 'image') continue;
    if (matchedKey && Array.isArray(def.platforms) && !def.platforms.includes(matchedKey)) continue;
    if (def.maxChars && typeof vars[key] === 'string') {
      const len = [...vars[key]].length;
      if (len > def.maxChars) {
        warnings.push(`槽位 "${key}"（${def.label || key}）实际 ${len} 字，超过建议上限 ${def.maxChars} 字`);
      }
    }
  }
  return warnings;
}

function applyTemplateSubstitutions(html, vars, images, imageOpts) {
  let out = html;
  for (const [k, imgVal] of Object.entries(images)) {
    if (out.includes(`{{${k}}}`)) {
      out = out.replaceAll(`{{${k}}}`, toImageDataUri(imgVal, imageOpts));
    }
  }
  for (const [k, val] of Object.entries(vars)) {
    if (out.includes(`{{${k}}}`)) {
      out = out.replaceAll(`{{${k}}}`, escapeHtml(val));
    }
  }
  const leftover = [...new Set(out.match(/\{\{[A-Za-z0-9_]+\}\}/g) || [])];
  return { html: out, leftover };
}

function injectAspectScaleCss(html, nativeW, nativeH, targetW, targetH) {
  if (nativeW === targetW && nativeH === targetH) return html;
  const sx = (targetW / nativeW).toFixed(8);
  const sy = (targetH / nativeH).toFixed(8);
  const viewportRe = /<meta\s+name=["']viewport["'][^>]*>/i;
  let out = viewportRe.test(html)
    ? html.replace(viewportRe, `<meta name="viewport" content="width=${targetW}, initial-scale=1" />`)
    : html;

  const scaleStyle = `
<style data-wb-cover-scale="1">
  html {
    width: ${targetW}px !important;
    height: ${targetH}px !important;
    overflow: hidden !important;
    margin: 0 !important;
    padding: 0 !important;
  }
  body {
    width: ${nativeW}px !important;
    height: ${nativeH}px !important;
    margin: 0 !important;
    padding: 0 !important;
    transform-origin: 0 0 !important;
    transform: scale(${sx}, ${sy}) !important;
    overflow: hidden !important;
  }
</style>
`;
  if (out.includes('</head>')) {
    return out.replace('</head>', `${scaleStyle}</head>`);
  }
  return `${scaleStyle}${out}`;
}

function firstNonEmpty(...values) {
  for (const v of values) {
    const clean = String(v ?? '').trim();
    if (clean) return clean;
  }
  return '';
}

function buildGenericAdaptiveHtml({ styleObj, spec, vars, images, imageOpts, templateAbsPath }) {
  const palette = MOOD_PALETTES[styleObj?.mood] || DEFAULT_PALETTE;
  const tplRaw = fs.readFileSync(templateAbsPath, 'utf8');

  const eyebrow = firstNonEmpty(vars.eyebrow, vars.platformTag, vars.kicker, vars.sheetId, spec.platformLabel);
  const statusPill = firstNonEmpty(vars.statusPill, vars.stampText, vars.revTag, vars.cornerTag, vars.issueTag);
  const titleLine1 = firstNonEmpty(vars.titleLine1, vars.title, '封面标题');
  const titleLine2Plain = firstNonEmpty(vars.titleLine2Plain, vars.titleLine2Accent);
  const titleLine2Highlight = firstNonEmpty(vars.titleLine2Highlight, vars.titleLine2Rest);
  const subtitle = firstNonEmpty(vars.subtitle, vars.subtitlePill, vars.indexMemo);

  const p1 = firstNonEmpty(
    vars.point1,
    vars.check1,
    vars.item1Title ? `${vars.item1Title}${vars.item1Desc ? `：${vars.item1Desc}` : ''}` : '',
    vars.mini1Title ? `${vars.mini1Title}${vars.mini1Sub ? ` · ${vars.mini1Sub}` : ''}` : ''
  );
  const p2 = firstNonEmpty(
    vars.point2,
    vars.check2,
    vars.item2Title ? `${vars.item2Title}${vars.item2Desc ? `：${vars.item2Desc}` : ''}` : '',
    vars.mini2Title ? `${vars.mini2Title}${vars.mini2Sub ? ` · ${vars.mini2Sub}` : ''}` : ''
  );
  const p3 = firstNonEmpty(
    vars.point3,
    vars.check3,
    vars.item3Title ? `${vars.item3Title}${vars.item3Desc ? `：${vars.item3Desc}` : ''}` : '',
    vars.alertBarText
  );
  const hasPoints = Boolean(p1 || p2 || p3);

  const imgKey = firstNonEmpty(images.mainShotUri, images.desktopShotUri, images.subShotUri, images.phoneShotUri);
  let mainShotDataUri = '';
  if (imgKey) {
    mainShotDataUri = toImageDataUri(imgKey, imageOpts);
  }

  const windowCaption = firstNonEmpty(vars.windowCaption, vars.windowLabel, vars.shotCaption, vars.fig1Label, styleObj?.name || 'PREVIEW');
  const footerNote = firstNonEmpty(vars.footerNote, vars.footerLeft, vars.footerCode, styleObj?.name || spec.label);

  const slots = {
    canvasWidth: String(spec.width),
    canvasHeight: String(spec.height),
    aspect: spec.aspect,
    layoutMode: spec.layoutMode,
    styleName: styleObj?.name || styleObj?.id || 'Cover',
    specLabel: spec.label,
    themeBg: palette.bg,
    themeBgGrad: palette.bgGrad,
    themeCard: palette.card,
    themeInk: palette.ink,
    themeInkMuted: palette.inkMuted,
    themeAccent: palette.accent,
    themeAccentSoft: palette.accentSoft,
    themeAccentInk: palette.accentInk,
    themeLine: palette.line,
    eyebrow,
    statusPill,
    statusPillClass: statusPill ? '' : 'is-hidden',
    titleLine1,
    titleLine2Plain,
    titleLine2Highlight,
    titleLine2Class: titleLine2Plain || titleLine2Highlight ? '' : 'is-hidden',
    highlightClass: titleLine2Highlight ? '' : 'is-hidden',
    subtitle,
    subtitleClass: subtitle ? '' : 'is-hidden',
    pointsClass: hasPoints ? '' : 'is-hidden',
    point1: p1,
    point1Class: p1 ? '' : 'is-hidden',
    point2: p2,
    point2Class: p2 ? '' : 'is-hidden',
    point3: p3,
    point3Class: p3 ? '' : 'is-hidden',
    visualColClass: mainShotDataUri ? '' : 'is-hidden',
    windowCaption,
    footerNote,
  };

  let html = tplRaw;
  // mainShotUri 含 data URI 直接替换（不经 HTML 转义以防破坏引号外内容，但已由 base64 生成保证安全）
  html = html.replaceAll('{{mainShotUri}}', mainShotDataUri);
  for (const [k, val] of Object.entries(slots)) {
    // 主题 CSS 变量允许含逗号/括号/颜色值，不转义单双引号以外；文本槽严格 escapeHtml
    if (k.startsWith('theme')) {
      html = html.replaceAll(`{{${k}}}`, String(val));
    } else {
      html = html.replaceAll(`{{${k}}}`, escapeHtml(val));
    }
  }
  return html;
}

export function renderCover({
  registry,
  specsConfig = loadCoverSpecs(),
  chromeBin = '',
  styleId,
  platform,
  variant = '',
  varsPath = '',
  varsObj = null,
  varsBaseDir = '',
  outTarget,
  allowedOutputRoot = '',
  allowedImageRoot = '',
  baseDir = '',
  legacySize = false,
  tier = '',
  isKey = false,
  execChrome = null,
} = {}) {
  const spec = resolveCoverSpec(platform, variant, specsConfig);
  const resolvedTier = normalizeTier({
    tier,
    isKey,
    defaultTier: specsConfig?.defaultTier || 'routine',
  });
  const tierPolicy = specsConfig?.tierPolicy || {};

  if (resolvedTier === 'flagship') {
    return {
      ok: true,
      rendered: false,
      use_template: false,
      tier: 'flagship',
      mode: 'flagship-custom',
      auto_triggered_generation: false,
      budget_authorization_required: true,
      platform: spec.platformFamily,
      platform_label: spec.platformLabel,
      variant: spec.variant,
      spec_key: spec.specKey,
      dimensions: { width: spec.width, height: spec.height, aspect: spec.aspect },
      reason:
        tierPolicy.flagshipGuidance ||
        '本轮标记为旗舰档（--tier flagship），按 90/10 策略跳过模板渲染且不自动调用付费生图；获得预算授权后再转交视觉设计或 Nano Banana 定制。',
    };
  }

  const styleObj = (registry?.styles || []).find((s) => s.id === styleId);
  if (!styleObj) {
    const valid = (registry?.styles || []).map((s) => s.id).join(', ');
    throw new Error(`未知风格 "${styleId}"，可选值：${valid}`);
  }

  const effectiveBaseDir = baseDir || registry?._baseDir || REPO_ROOT;
  const match = resolveStyleTemplateMatch(styleObj, spec, {
    baseDir: effectiveBaseDir,
    ratioTolerance: Number(specsConfig?.ratioTolerance || 0.018),
    legacySize,
  });
  if (!match) {
    throw new Error(`风格 "${styleId}" 无法渲染平台规格 "${spec.specKey}"`);
  }

  let rawVars = varsObj;
  let effectiveVarsBaseDir = varsBaseDir || effectiveBaseDir;
  if (!rawVars) {
    if (!varsPath) {
      throw new Error('必须提供 --vars <变量JSON路径>');
    }
    const absVars = path.resolve(varsPath);
    if (!fs.existsSync(absVars)) {
      throw new Error(`找不到变量文件：${absVars}`);
    }
    try {
      rawVars = JSON.parse(fs.readFileSync(absVars, 'utf8'));
    } catch (err) {
      throw new Error(`变量文件 JSON 解析失败（${absVars}）：${err.message}`);
    }
    effectiveVarsBaseDir = path.dirname(absVars);
  }

  const { vars, images } = extractVarsAndImages(rawVars, spec, match.matchedKey, specsConfig, registry);
  const warnings = checkSlotLimits(styleObj, match.matchedKey, vars);
  const imageOpts = {
    baseDirs: [effectiveVarsBaseDir, effectiveBaseDir],
    allowedRoot: allowedImageRoot,
  };

  let finalMode = match.adaptationMode;
  let needsVisualReview = match.needsVisualReview;
  let visualReviewReason = match.visualReviewReason;
  let html = '';

  if (finalMode === 'generic-adaptive') {
    html = buildGenericAdaptiveHtml({
      styleObj,
      spec,
      vars,
      images,
      imageOpts,
      templateAbsPath: match.templateAbsPath,
    });
  } else {
    const tplRaw = fs.readFileSync(match.templateAbsPath, 'utf8');
    const subRes = applyTemplateSubstitutions(tplRaw, vars, images, imageOpts);
    if (subRes.leftover.length > 0) {
      if (finalMode === 'cross-platform-reuse') {
        // 跨平台复用模板变量不足时自动降级到参数化通用版式，避免阻断 6 平台出图
        finalMode = 'generic-adaptive';
        needsVisualReview = true;
        visualReviewReason = `复用模板 ${match.templatePath} 缺少部分专用槽位（${subRes.leftover.slice(0, 4).join(', ')}），已自动切到参数化通用自适应版式（${spec.layoutMode}，${spec.width}×${spec.height}），需视觉走查`;
        html = buildGenericAdaptiveHtml({
          styleObj,
          spec,
          vars,
          images,
          imageOpts,
          templateAbsPath: ADAPTIVE_TEMPLATE_PATH,
        });
      } else {
        throw new Error(`模板 ${match.templatePath} 存在未填充变量槽：${subRes.leftover.join(', ')}`);
      }
    } else {
      html = injectAspectScaleCss(
        subRes.html,
        match.nativeWidth,
        match.nativeHeight,
        match.targetWidth,
        match.targetHeight
      );
    }
  }

  const defaultOutName = `${sanitizeSlugSegment(spec.specKey)}-${sanitizeSlugSegment(styleId)}.png`;
  const safeOut = resolveSafeCoverOutputPath({
    outTarget,
    defaultFilename: defaultOutName,
    allowedRoot: allowedOutputRoot,
  });
  fs.mkdirSync(safeOut.dir, { recursive: true });

  const chromePath = chromeBin || requireChromeBinary().path;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-cover-render-'));
  const htmlPath = path.join(tmpDir, `${sanitizeSlugSegment(spec.specKey)}-${sanitizeSlugSegment(styleId)}.html`);
  try {
    fs.writeFileSync(htmlPath, html, 'utf8');
    renderHtmlToPngWithChrome({
      chromeBin: chromePath,
      htmlPath,
      outPath: safeOut.absPath,
      width: match.targetWidth,
      height: match.targetHeight,
      ...(execChrome ? { execFn: execChrome } : {}),
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const meta = readPngSize(safeOut.absPath);
  if (meta.width !== match.targetWidth || meta.height !== match.targetHeight) {
    throw new Error(
      `PNG IHDR 尺寸校验失败（${safeOut.absPath}）：期望 ${match.targetWidth}×${match.targetHeight}，实际 ${meta.width}×${meta.height}`
    );
  }

  return {
    ok: true,
    rendered: true,
    tier: 'routine',
    style: styleId,
    name: styleObj.name || styleId,
    platform: spec.platformFamily,
    platform_label: spec.platformLabel,
    variant: spec.variant,
    spec_key: spec.specKey,
    output: safeOut.absPath,
    width: meta.width,
    height: meta.height,
    aspect: spec.aspect,
    bytes: meta.bytes,
    adaptation_mode: finalMode,
    needs_visual_review: needsVisualReview,
    visual_review_reason: visualReviewReason,
    warnings,
  };
}

export function getCoverStats({
  usagePath,
  specsConfig = loadCoverSpecs(),
  platform = '',
  windowDays = 0,
  asOfDate = '',
} = {}) {
  const cleanAsOf = asOfDate ? validateDateStr(asOfDate) : '';
  const usage = loadCoverUsage(usagePath);
  let filterKey = '';
  if (platform) {
    const spec = resolveCoverSpec(platform, '', specsConfig);
    filterKey = platform.includes(':') ? spec.specKey : spec.platformFamily;
  }
  const normalizedRecords = (usage.records || []).map((r) => ({
    ...r,
    platform: normalizeRecordPlatformFamily(r, specsConfig),
  }));
  const tierPolicy = specsConfig?.tierPolicy || {};
  return {
    ...computeCoverTierStats(normalizedRecords, {
      platform: filterKey,
      windowDays,
      asOfDate: cleanAsOf,
      targetRoutinePct: Number(tierPolicy.routineTargetPct || 90),
      targetFlagshipPct: Number(tierPolicy.flagshipTargetPct || 10),
    }),
    backend: usage.backend,
    usage_path: usagePath,
  };
}
