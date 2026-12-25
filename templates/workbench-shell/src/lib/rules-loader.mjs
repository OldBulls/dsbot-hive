import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerDynamicLabels } from './zh-codes.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const REPO_ROOT = path.resolve(__dirname, '..', '..');

function readJsonSafe(absPath, fallback = null) {
  if (!absPath || !fs.existsSync(absPath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(absPath, 'utf8'));
  } catch {
    return fallback;
  }
}

function rulesDirOf(baseDir = REPO_ROOT) {
  return path.join(baseDir, 'rules');
}

function userDirOf(cfgOrDir) {
  if (typeof cfgOrDir === 'string') return cfgOrDir;
  if (cfgOrDir && typeof cfgOrDir === 'object' && cfgOrDir.user_dir) {
    return String(cfgOrDir.user_dir);
  }
  if (process.env.WB_USER_DIR) return path.resolve(process.env.WB_USER_DIR);
  return path.join(REPO_ROOT, 'user');
}

/**
 * 加载工作台默认配置并与 user/workbench.json 按顶层段整段替换合并（§1.5）
 */
export function loadWorkbenchConfig({ repoRoot = REPO_ROOT, userDir = null } = {}) {
  const defaults = readJsonSafe(path.join(rulesDirOf(repoRoot), 'workbench.default.json'), {}) || {};
  const uDir = userDir !== null ? userDir : userDirOf();
  const userCfg = uDir ? readJsonSafe(path.join(uDir, 'workbench.json'), null) : null;
  if (!userCfg || typeof userCfg !== 'object') {
    return { ...defaults, _hasUserConfig: false, _userDir: uDir || '' };
  }
  return {
    ...defaults,
    ...userCfg,
    _hasUserConfig: true,
    _userDir: uDir || '',
  };
}

let _platformsCache = null;

function applyPlatformOverrides(raw, overrides) {
  const families = (raw.families || []).map((f) => ({ ...f }));
  const variants = (raw.variants || []).map((v) => ({ ...v }));
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides)) {
    return { ...raw, families, variants };
  }
  const entries = Object.entries(overrides);
  if (entries.length === 0) return { ...raw, families, variants };

  const disabledIds = new Set();
  for (const [rawId, patch] of entries) {
    const id = String(rawId || '').trim();
    if (!id) continue;
    if (patch === false || (patch && typeof patch === 'object' && patch.disabled === true)) {
      disabledIds.add(id);
      continue;
    }
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) continue;

    const { variants: patchVariants, ...restPatch } = patch;
    const famIdx = families.findIndex((f) => f.id === id);
    const varIdx = variants.findIndex((v) => v.id === id);

    if (famIdx >= 0) {
      families[famIdx] = { ...families[famIdx], ...restPatch, id };
      if (Array.isArray(patchVariants)) {
        for (const pv of patchVariants) {
          if (!pv || typeof pv !== 'object' || !pv.id) continue;
          const pvIdx = variants.findIndex((v) => v.id === pv.id);
          if (pvIdx >= 0) variants[pvIdx] = { ...variants[pvIdx], ...pv, family: id };
          else variants.push({ family: id, label: pv.label || pv.id, ...pv });
        }
      }
    } else if (varIdx >= 0) {
      variants[varIdx] = { ...variants[varIdx], ...restPatch, id };
    } else {
      const members =
        Array.isArray(restPatch.members) && restPatch.members.length
          ? restPatch.members.map(String)
          : Array.isArray(patchVariants) && patchVariants.length
            ? patchVariants.map((pv) => String(pv.id || id))
            : [id];
      const newFam = {
        label: restPatch.label || id,
        members,
        primaryVariant: restPatch.primaryVariant || members[0] || id,
        syncSupported: Boolean(restPatch.syncSupported),
        followerSupported: restPatch.followerSupported !== false,
        externalHosts: Array.isArray(restPatch.externalHosts) ? restPatch.externalHosts : [],
        creatorUrl: restPatch.creatorUrl || '',
        ...restPatch,
        id,
      };
      families.push(newFam);

      const pvMap = new Map(
        (Array.isArray(patchVariants) ? patchVariants : [])
          .filter((pv) => pv && typeof pv === 'object' && pv.id)
          .map((pv) => [String(pv.id), pv])
      );
      for (const m of members) {
        if (variants.some((v) => v.id === m)) continue;
        const pv = pvMap.get(m) || {};
        variants.push({
          id: m,
          family: id,
          label: pv.label || newFam.label || m,
          isVideo: Boolean(pv.isVideo ?? restPatch.isVideo),
          ledgerAliases: Array.isArray(pv.ledgerAliases) ? pv.ledgerAliases : [m, newFam.label].filter(Boolean),
          ...pv,
          family: id,
        });
      }
    }
  }

  const finalFamilies = families.filter((f) => !disabledIds.has(f.id));
  const finalVariants = variants.filter((v) => !disabledIds.has(v.id) && !disabledIds.has(v.family));
  return { ...raw, families: finalFamilies, variants: finalVariants };
}

export function loadPlatformsConfig({ repoRoot = REPO_ROOT, userDir = null, overrides = null, force = false } = {}) {
  const hasExplicitOverrides = overrides !== null && overrides !== undefined;
  const useDefaultCache = !hasExplicitOverrides && userDir === null && repoRoot === REPO_ROOT;
  if (_platformsCache && !force && useDefaultCache) return _platformsCache;
  const raw = readJsonSafe(path.join(rulesDirOf(repoRoot), 'platforms.default.json'), {
    families: [],
    variants: [],
    autoPickOrder: {},
    extraAllowedExternalHosts: [],
    externalOpenHint: '',
    schema: {},
  });
  let effectiveOverrides = overrides;
  if (!hasExplicitOverrides && userDir !== null) {
    const wb = loadWorkbenchConfig({ repoRoot, userDir });
    effectiveOverrides = wb?.platforms?.overrides || null;
  }
  const merged = applyPlatformOverrides(raw, effectiveOverrides);

  const familiesById = new Map();
  const variantsById = new Map();
  const aliasToVariant = new Map();

  for (const fam of merged.families || []) {
    familiesById.set(fam.id, fam);
  }
  for (const v of merged.variants || []) {
    variantsById.set(v.id, v);
    aliasToVariant.set(String(v.id).toLowerCase(), v.id);
    for (const al of v.ledgerAliases || []) {
      aliasToVariant.set(String(al).toLowerCase(), v.id);
    }
  }

  const compiled = {
    ...merged,
    familiesById,
    variantsById,
    aliasToVariant,
  };
  if (useDefaultCache) _platformsCache = compiled;
  return compiled;
}

export function loadPlatformSpecs({ repoRoot = REPO_ROOT } = {}) {
  return readJsonSafe(path.join(rulesDirOf(repoRoot), 'platform-specs.default.json'), {
    cover: {},
    video: {},
    titleLen: {},
    chapters: {},
    ratioTolerance: 0.015,
  });
}

export function loadCoverSpecs({ repoRoot = REPO_ROOT, userDir = null } = {}) {
  const base = readJsonSafe(path.join(rulesDirOf(repoRoot), 'cover-specs.default.json'), {
    schemaVersion: 1,
    ratioTolerance: 0.018,
    defaultTier: 'routine',
    tierPolicy: {
      routineTargetPct: 90,
      flagshipTargetPct: 10,
      advisoryOnly: true,
      hardQuotaEnforced: false,
      allowAutoPaidGeneration: false,
    },
    tagSynonyms: {},
    platforms: {},
    specAliases: {},
  });
  const uDir = userDir !== null ? userDir : userDirOf();
  const userSpecs = uDir ? readJsonSafe(path.join(uDir, 'cover-specs.json'), null) : null;
  if (!userSpecs || typeof userSpecs !== 'object') return base;
  return {
    ...base,
    ...userSpecs,
    tierPolicy: { ...(base.tierPolicy || {}), ...(userSpecs.tierPolicy || {}) },
    tagSynonyms: { ...(base.tagSynonyms || {}), ...(userSpecs.tagSynonyms || {}) },
    platforms: { ...(base.platforms || {}), ...(userSpecs.platforms || {}) },
    specAliases: { ...(base.specAliases || {}), ...(userSpecs.specAliases || {}) },
  };
}

export function loadLexicon({ repoRoot = REPO_ROOT, userDir = null } = {}) {
  const base = readJsonSafe(path.join(rulesDirOf(repoRoot), 'default-lexicon.json'), {
    external_platform_words: [],
    price_words: [],
    brand_words: [],
    contact_words: [],
    induce_words: [],
    allowed_url_domains: {},
  });
  const uDir = userDir !== null ? userDir : userDirOf();
  const userLex = uDir ? readJsonSafe(path.join(uDir, 'lexicon.json'), null) : null;
  if (!userLex || typeof userLex !== 'object') return base;
  return {
    ...base,
    ...userLex,
  };
}

export function loadLabels({ repoRoot = REPO_ROOT, userDir = null } = {}) {
  const base = readJsonSafe(path.join(rulesDirOf(repoRoot), 'labels.default.json'), {
    platforms: {},
    sources: {},
    lines: {},
    actions: {},
    rules: {},
    publishDetectStatus: {},
  });
  const uDir = userDir !== null ? userDir : userDirOf();
  const userLabels = uDir ? readJsonSafe(path.join(uDir, 'labels.json'), null) : null;
  if (!userLabels || typeof userLabels !== 'object') return base;
  const merged = {};
  const keys = new Set([...Object.keys(base), ...Object.keys(userLabels)]);
  for (const k of keys) {
    const bv = base[k];
    const uv = userLabels[k];
    if (bv && typeof bv === 'object' && !Array.isArray(bv) && uv && typeof uv === 'object' && !Array.isArray(uv)) {
      merged[k] = { ...bv, ...uv };
    } else if (uv !== undefined) {
      merged[k] = uv;
    } else {
      merged[k] = bv;
    }
  }
  return merged;
}

// ---------- 零平台字面量通用查询 API ----------

export function familyOf(variantOrFamilyId) {
  const cfg = loadPlatformsConfig();
  if (cfg.familiesById.has(variantOrFamilyId)) return variantOrFamilyId;
  const v = cfg.variantsById.get(variantOrFamilyId);
  return v ? v.family : String(variantOrFamilyId || '');
}

export function variantsOfFamily(familyId) {
  const cfg = loadPlatformsConfig();
  const fam = cfg.familiesById.get(familyId);
  if (fam && Array.isArray(fam.members)) return [...fam.members];
  if (cfg.variantsById.has(familyId)) return [familyId];
  return [];
}

export function variantMetaOf(variantId) {
  return loadPlatformsConfig().variantsById.get(variantId) || null;
}

export function familyMetaOf(familyId) {
  return loadPlatformsConfig().familiesById.get(familyId) || null;
}

export function allValidPlatforms() {
  return new Set(loadPlatformsConfig().variants.map((v) => v.id));
}

export function isSourceOnlyPlatform(variantOrFamilyId, cfg = null) {
  const key = String(variantOrFamilyId || '').trim();
  if (!key) return false;
  const overrides = cfg?.platforms?.overrides || null;
  const pcfg = overrides && Object.keys(overrides).length
    ? loadPlatformsConfig({ overrides })
    : loadPlatformsConfig();
  const v = pcfg.variantsById.get(key) || null;
  if (v) {
    if (v.sourceOnly === true || v.distributionEnabled === false) return true;
    const f = pcfg.familiesById.get(v.family) || null;
    if (f && (f.sourceOnly === true || f.distributionEnabled === false)) return true;
    return false;
  }
  const f = pcfg.familiesById.get(key) || null;
  if (f) {
    return f.sourceOnly === true || f.distributionEnabled === false;
  }
  return false;
}

export function distributionPlatforms(cfg = null) {
  const overrides = cfg?.platforms?.overrides || null;
  const pcfg = overrides && Object.keys(overrides).length
    ? loadPlatformsConfig({ overrides })
    : loadPlatformsConfig();
  return new Set(
    pcfg.variants
      .filter((v) => !isSourceOnlyPlatform(v.id, cfg))
      .map((v) => v.id)
  );
}

export function videoPlatforms() {
  return new Set(loadPlatformsConfig().variants.filter((v) => v.isVideo).map((v) => v.id));
}

export function syncFamilies() {
  return new Set(loadPlatformsConfig().families.filter((f) => f.syncSupported).map((f) => f.id));
}

export function followerFamilies() {
  return loadPlatformsConfig().families.filter((f) => f.followerSupported);
}

export function qaVariants() {
  return loadPlatformsConfig()
    .variants.filter((v) => v.features?.qaSupported)
    .map((v) => v.id);
}

export function allAllowedExternalHosts() {
  const cfg = loadPlatformsConfig();
  const hosts = new Set(cfg.extraAllowedExternalHosts || []);
  for (const f of cfg.families || []) {
    for (const h of f.externalHosts || []) hosts.add(h);
  }
  return hosts;
}

export function liveUrlDomainsMap() {
  const cfg = loadPlatformsConfig();
  const out = {};
  for (const v of cfg.variants || []) {
    out[v.id] = Array.isArray(v.liveUrlDomains) ? [...v.liveUrlDomains] : [];
  }
  return out;
}

export function resolveLedgerPlatformAlias(rawText) {
  const cfg = loadPlatformsConfig();
  const clean = String(rawText || '').trim().toLowerCase();
  if (!clean) return null;
  if (cfg.aliasToVariant.has(clean)) return cfg.aliasToVariant.get(clean);
  for (const [alias, id] of cfg.aliasToVariant.entries()) {
    if (alias.length >= 2 && clean.includes(alias)) return id;
  }
  return null;
}

export function defaultAssigneeOf(variantOrFamilyId, userOverrides = null) {
  if (userOverrides && typeof userOverrides === 'object') {
    if (userOverrides[variantOrFamilyId]) return String(userOverrides[variantOrFamilyId]);
    const fam = familyOf(variantOrFamilyId);
    if (fam && userOverrides[fam]) return String(userOverrides[fam]);
  }
  const v = variantMetaOf(variantOrFamilyId);
  if (v && v.defaultAssignee) return v.defaultAssignee;
  const f = familyMetaOf(familyOf(variantOrFamilyId));
  return f?.defaultAssignee || null;
}

export function chaptersKeyOf(variantId) {
  const v = variantMetaOf(variantId);
  return v?.chaptersKey || String(variantId || '');
}

export function chaptersSpecOf(variantId) {
  const specs = loadPlatformSpecs();
  return specs.chapters?.[variantId] || null;
}

export function schemaMeta() {
  return loadPlatformsConfig().schema || {};
}

export function resolveQaTableName(db) {
  try {
    const row = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'qa_questions'")
      .get();
    if (row?.name === 'qa_questions') return 'qa_questions';
  } catch {
    // fall back to schema metadata
  }
  return schemaMeta().qaTable || 'qa_questions';
}

export function resolveQaWorkCol(db) {
  try {
    if (db && typeof db.prepare === 'function') {
      const cols = db.prepare('PRAGMA table_info(works)').all();
      const names = new Set(cols.map((c) => String(c.name || '')));
      if (names.has('qa_question_id')) return 'qa_question_id';
      const legacy = schemaMeta().qaWorkCol;
      if (legacy && names.has(legacy)) return legacy;
    }
  } catch {
    // fall back to default column name
  }
  return 'qa_question_id';
}

export function platformLabelsMap(userDir = null) {
  return loadLabels({ userDir }).platforms || {};
}

// 启动时自动把 rules/labels.default.json + user/labels.json 合并到内存字典，确保单测与服务零漏翻
registerDynamicLabels(loadLabels());
