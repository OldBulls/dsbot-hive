#!/usr/bin/env node
/**
 * 三层确定性 157 张镜头卡索引构建与双向验证脚本（scripts/build-shot-index.mjs）
 *
 * - 零第三方依赖，纯 Node.js >=22.19 内置模块
 * - 扫描 templates/video-components/vendor/video-shotcraft/references/shots (124)
 *   与 templates/video-components/vendor/muzhi-shotcraft/cards (33) 共 157 张 Apache-2.0 镜头卡
 * - 按 §5.1 三层确定性流水线（10 类基线矩阵 → 时长三分支 148/4/5 + 本卡配方章节 3D 判定 35/122 → 14 条 overrides）
 *   生成 templates/video-components/shot-cards-index.json
 * - --verify 模式对落盘 shot-cards-index.json 做双向正负实盘交叉验证与防漂移校验
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const REPO_ROOT = path.resolve(__dirname, '..');
export const DEFAULT_VC_DIR = path.join(REPO_ROOT, 'templates', 'video-components');

export const CONSTANT_SHOTCARD_LICENSE = 'Apache-2.0';
export const CONSTANT_SHOTCARD_ATTRIBUTION = 'Copyright 2026 Wei Yihao';

export const VALID_COMPONENT_ROLES = Object.freeze(['segment-scene', 'transition', 'sequence-grammar']);
export const VALID_ASSET_SLOTS = Object.freeze([
  'product_screenshot',
  'before_screenshot',
  'after_screenshot',
  'screen_recording',
  'quote_source_doc',
  'host_footage',
]);
export const VALID_ENGINES = Object.freeze(['hyperframes', 'remotion']);
export const VALID_BEATS = Object.freeze([
  'pain_hook',
  'status_quo_cost',
  'alternatives_fail',
  'capability_turn',
  'live_proof',
  'why_this_differentiator',
  'cta',
]);
export const VALID_ROLL_ROLES = Object.freeze([
  'a_roll_anchor',
  'a_roll_overlay',
  'b_roll_proof',
  'ab_bridge',
]);
export const VALID_HOST_PIP_POLICIES = Object.freeze(['allow_corner', 'force_hidden_dense']);
export const VALID_DEDUP_SCOPES = Object.freeze(['unique-structure', 'repeatable-carrier']);

export const SKIP_H2 = new Set(['意图', '已知坑', '声音', '参考实现']);
export const OWN_RECIPE_3D_TOKEN_RE =
  /\b(?:perspective|preserve-3d|rotateX|rotateY|rotate3d|translate3d|translateZ|ThreeCanvas)\b/;

export const KNOWN_3D_SLUGS = new Set([
  'basic-3d-scene',
  'terminal-3d',
  'carousel-3d',
  'cube-navigation',
  'steep-tilt-glide',
  'graze-face-tour',
  'space-camera-moves',
  'overhead-camera-moves',
  'depth-layer-moves',
  'runway-ground-skim',
  'dashboard-glow-highlight-pill',
  'card-flip-reveal',
  'tension-camera-moves',
  'slam-entrance-moves',
  'fracture',
  'neon-triple-marquee',
  'cloner-depth-echo',
  'split-flap-title',
]);

export const EXTRA_VERIFIED_3D_SLUGS = Object.freeze([
  'spotlight-hero-card',
  'document-typewriter-reveal',
]);

export const NON_3D_GUARD_SLUGS = Object.freeze([
  'orbit-ring-title-open',
  'crash-zoom-punch',
  'cursor-flyover',
  'list-stack-press',
  'impact-feedback',
  'shot-transitions',
  'transition-hidden-cut',
  'line-boil',
  'smear-multiples',
]);

export const SEQUENCE_GRAMMAR_IDS = new Set([
  'shotcard:beat-cut-moves',
  'shotcard:montage-rhythm-moves',
  'shotcard:rhythm-interrupt-moves',
  'shotcard:trailer-grammar-moves',
]);

export const DUR9_EXPECTATIONS = Object.freeze([
  ['slam-entrance-moves', 4.0],
  ['text-as-mask', 5.5],
  ['transition-travel', 5.0],
  ['type-rhythm-sync', 5.5],
  ['impact-feedback', 3.5],
  ['shot-transitions', 2.0],
  ['transition-hidden-cut', 2.0],
  ['line-boil', 3.5],
  ['smear-multiples', 4.2],
]);

export const CATEGORY_BASELINES = Object.freeze({
  camera: {
    componentRole: 'segment-scene',
    rollCompatibility: ['b_roll_proof'],
    supportedBeats: ['capability_turn', 'live_proof'],
    durationSec: { min: 3.0, typical: 5.0, max: 8.5 },
    requiredAssets: ['product_screenshot'],
    requires3dPerspective: false,
    relationalAction: 'spatial_camera_focus',
    hostPipPolicy: 'force_hidden_dense',
    dedupScope: 'repeatable-carrier',
    maxHeadlineChars: 20,
    maxItems: 4,
  },
  data: {
    componentRole: 'segment-scene',
    rollCompatibility: ['b_roll_proof'],
    supportedBeats: ['status_quo_cost', 'live_proof', 'why_this_differentiator'],
    durationSec: { min: 3.0, typical: 4.8, max: 8.8 },
    requiredAssets: [],
    requires3dPerspective: false,
    relationalAction: 'quantitative_metric_reveal',
    hostPipPolicy: 'force_hidden_dense',
    dedupScope: 'unique-structure',
    maxHeadlineChars: 20,
    maxItems: 8,
  },
  effects: {
    componentRole: 'segment-scene',
    rollCompatibility: ['b_roll_proof', 'a_roll_overlay'],
    supportedBeats: ['capability_turn', 'live_proof'],
    durationSec: { min: 1.8, typical: 3.5, max: 6.0 },
    requiredAssets: [],
    requires3dPerspective: false,
    relationalAction: 'visual_accent_highlight',
    hostPipPolicy: 'allow_corner',
    dedupScope: 'repeatable-carrier',
    maxHeadlineChars: 18,
    maxItems: 4,
  },
  interaction: {
    componentRole: 'segment-scene',
    rollCompatibility: ['b_roll_proof'],
    supportedBeats: ['capability_turn', 'live_proof'],
    durationSec: { min: 3.0, typical: 4.8, max: 7.0 },
    requiredAssets: [],
    requires3dPerspective: false,
    relationalAction: 'interactive_ui_state_change',
    hostPipPolicy: 'force_hidden_dense',
    dedupScope: 'repeatable-carrier',
    maxHeadlineChars: 20,
    maxItems: 6,
  },
  opening: {
    componentRole: 'segment-scene',
    rollCompatibility: ['b_roll_proof', 'a_roll_overlay'],
    supportedBeats: ['pain_hook', 'capability_turn'],
    durationSec: { min: 2.0, typical: 3.5, max: 5.5 },
    requiredAssets: [],
    requires3dPerspective: false,
    relationalAction: 'hook_title_establish',
    hostPipPolicy: 'allow_corner',
    dedupScope: 'unique-structure',
    maxHeadlineChars: 16,
    maxItems: 3,
  },
  outro: {
    componentRole: 'segment-scene',
    rollCompatibility: ['b_roll_proof', 'a_roll_anchor'],
    supportedBeats: ['why_this_differentiator', 'cta'],
    durationSec: { min: 2.5, typical: 4.2, max: 6.5 },
    requiredAssets: [],
    requires3dPerspective: false,
    relationalAction: 'closing_brand_lockup',
    hostPipPolicy: 'allow_corner',
    dedupScope: 'unique-structure',
    maxHeadlineChars: 18,
    maxItems: 6,
  },
  rhythm: {
    componentRole: 'segment-scene',
    rollCompatibility: ['b_roll_proof'],
    supportedBeats: ['pain_hook', 'live_proof'],
    durationSec: { min: 2.2, typical: 4.2, max: 6.5 },
    requiredAssets: [],
    requires3dPerspective: false,
    relationalAction: 'rhythmic_cut_cadence',
    hostPipPolicy: 'allow_corner',
    dedupScope: 'unique-structure',
    maxHeadlineChars: 16,
    maxItems: 4,
  },
  transition: {
    componentRole: 'transition',
    rollCompatibility: ['ab_bridge'],
    supportedBeats: ['capability_turn', 'why_this_differentiator'],
    durationSec: { min: 0.8, typical: 2.0, max: 6.2 },
    requiredAssets: [],
    requires3dPerspective: false,
    relationalAction: 'spatial_scene_handoff',
    hostPipPolicy: 'allow_corner',
    dedupScope: 'repeatable-carrier',
    maxHeadlineChars: 14,
    maxItems: 2,
  },
  typography: {
    componentRole: 'segment-scene',
    rollCompatibility: ['b_roll_proof', 'a_roll_overlay'],
    supportedBeats: ['pain_hook', 'status_quo_cost', 'alternatives_fail', 'why_this_differentiator', 'cta'],
    durationSec: { min: 2.0, typical: 3.8, max: 6.0 },
    requiredAssets: [],
    requires3dPerspective: false,
    relationalAction: 'kinetic_type_emphasis',
    hostPipPolicy: 'allow_corner',
    dedupScope: 'repeatable-carrier',
    maxHeadlineChars: 18,
    maxItems: 4,
  },
  'ui-entrance': {
    componentRole: 'segment-scene',
    rollCompatibility: ['b_roll_proof'],
    supportedBeats: ['capability_turn', 'live_proof', 'why_this_differentiator'],
    durationSec: { min: 2.5, typical: 4.5, max: 7.0 },
    requiredAssets: [],
    requires3dPerspective: false,
    relationalAction: 'progressive_panel_materialize',
    hostPipPolicy: 'force_hidden_dense',
    dedupScope: 'repeatable-carrier',
    maxHeadlineChars: 22,
    maxItems: 6,
  },
});

function round2(n) {
  return Math.round(n * 100) / 100;
}

export function canonicalizeValue(val) {
  if (Array.isArray(val)) return val.map(canonicalizeValue);
  if (val && typeof val === 'object') {
    const out = {};
    for (const k of Object.keys(val).sort()) {
      if (val[k] !== undefined) out[k] = canonicalizeValue(val[k]);
    }
    return out;
  }
  return val;
}

export function canonicalJsonString(obj) {
  return JSON.stringify(canonicalizeValue(obj));
}

export function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/**
 * 10 键 recommendProfile 严格校验器（与 director-cut-studio 共享同一契约）
 */
export function assertValidRecommendProfile(profile, label = 'profile') {
  const fail = (msg) => {
    const err = new Error(`INVALID_RECOMMEND_PROFILE (${label}): ${msg}`);
    err.code = 'INVALID_RECOMMEND_PROFILE';
    throw err;
  };
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
    fail('must be a plain object');
  }
  const requiredKeys = [
    'componentRole',
    'durationSec',
    'requiredAssets',
    'engineRequirements',
    'supportedBeats',
    'rollCompatibility',
    'relationalAction',
    'hostPipPolicy',
    'dedupScope',
    'readabilityAndAudioContract',
  ];
  for (const k of requiredKeys) {
    if (!Object.prototype.hasOwnProperty.call(profile, k)) {
      fail(`missing required key "${k}"`);
    }
  }
  if (!VALID_COMPONENT_ROLES.includes(profile.componentRole)) {
    fail(`invalid componentRole "${profile.componentRole}"`);
  }
  const d = profile.durationSec;
  if (
    !d ||
    typeof d !== 'object' ||
    !Number.isFinite(d.min) ||
    !Number.isFinite(d.typical) ||
    !Number.isFinite(d.max) ||
    d.min < 0.5 ||
    d.min > d.typical ||
    d.typical > d.max ||
    d.max > 30.0
  ) {
    fail(`invalid durationSec ${JSON.stringify(d)}`);
  }
  if (
    !Array.isArray(profile.requiredAssets) ||
    !profile.requiredAssets.every((a) => VALID_ASSET_SLOTS.includes(a))
  ) {
    fail(`invalid requiredAssets ${JSON.stringify(profile.requiredAssets)}`);
  }
  const er = profile.engineRequirements;
  if (
    !er ||
    typeof er !== 'object' ||
    !Array.isArray(er.engines) ||
    er.engines.length < 1 ||
    !er.engines.every((e) => VALID_ENGINES.includes(e)) ||
    typeof er.requires3dPerspective !== 'boolean'
  ) {
    fail(`invalid engineRequirements ${JSON.stringify(er)}`);
  }
  if (er.requires3dPerspective) {
    if (!(er.engines.length === 1 && er.engines[0] === 'remotion')) {
      fail(`requires3dPerspective=true demands engines === ["remotion"], got ${JSON.stringify(er.engines)}`);
    }
    if (profile.hostPipPolicy !== 'force_hidden_dense') {
      fail(`requires3dPerspective=true demands hostPipPolicy === "force_hidden_dense"`);
    }
  }
  if (
    !Array.isArray(profile.supportedBeats) ||
    profile.supportedBeats.length < 1 ||
    !profile.supportedBeats.every((b) => VALID_BEATS.includes(b))
  ) {
    fail(`invalid supportedBeats ${JSON.stringify(profile.supportedBeats)}`);
  }
  if (
    !Array.isArray(profile.rollCompatibility) ||
    profile.rollCompatibility.length < 1 ||
    !profile.rollCompatibility.every((r) => VALID_ROLL_ROLES.includes(r))
  ) {
    fail(`invalid rollCompatibility ${JSON.stringify(profile.rollCompatibility)}`);
  }
  if (typeof profile.relationalAction !== 'string' || !/^[a-z0-9_]+$/.test(profile.relationalAction)) {
    fail(`invalid relationalAction ${JSON.stringify(profile.relationalAction)}`);
  }
  if (!VALID_HOST_PIP_POLICIES.includes(profile.hostPipPolicy)) {
    fail(`invalid hostPipPolicy ${JSON.stringify(profile.hostPipPolicy)}`);
  }
  if (!VALID_DEDUP_SCOPES.includes(profile.dedupScope)) {
    fail(`invalid dedupScope ${JSON.stringify(profile.dedupScope)}`);
  }
  const rc = profile.readabilityAndAudioContract;
  if (
    !rc ||
    typeof rc !== 'object' ||
    !Number.isFinite(rc.minBodyFontPx) ||
    rc.minBodyFontPx < 12 ||
    !Number.isInteger(rc.maxHeadlineChars) ||
    rc.maxHeadlineChars < 4 ||
    !Number.isInteger(rc.maxItems) ||
    rc.maxItems < 1 ||
    typeof rc.safeZone20x9 !== 'boolean' ||
    typeof rc.forbidThreeLayerDup !== 'boolean' ||
    typeof rc.emitsBgmMuteRanges !== 'boolean'
  ) {
    fail(`invalid readabilityAndAudioContract ${JSON.stringify(rc)}`);
  }
  return true;
}

/**
 * 提取镜头卡自身动效/参数配方正文（跳过非配方章节与跨卡「分工」说明，并剥离零 Z GPU 合成层写法）
 * 单一真源导出：生成期、--verify 与验收脚本统一复用。
 */
export function extractOwnRecipeBody(cardMarkdown) {
  const normalized = String(cardMarkdown || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/([^\n#])(## )/g, '$1\n$2');
  const lines = normalized.split('\n');
  let i = 0;
  if (lines[0] === '---') {
    i = 1;
    while (i < lines.length && lines[i] !== '---') i += 1;
    i += 1;
  }
  let keep = false;
  const out = [];
  for (; i < lines.length; i += 1) {
    const ln = lines[i];
    if (ln.startsWith('## ')) {
      const h = ln.slice(3).trim().split(/\s+/)[0].split('（')[0].split('(')[0];
      keep = !SKIP_H2.has(h);
      continue;
    }
    if (!keep) continue;
    if (ln.includes('分工')) continue;
    const cleaned = ln
      .replace(/translateZ\(\s*0(?:px)?\s*\)/g, '')
      .replace(/translateZ\s+0(?:px)?(?![\d.])\b/g, '')
      .replace(/translate3d\(\s*0(?:px)?\s*,\s*0(?:px)?\s*,\s*0(?:px)?\s*\)/g, '');
    out.push(cleaned);
  }
  return out.join('\n');
}

export function isShotCard3d(slug, cardMarkdown) {
  return (
    slug.split('-').includes('3d') ||
    KNOWN_3D_SLUGS.has(slug) ||
    OWN_RECIPE_3D_TOKEN_RE.test(extractOwnRecipeBody(cardMarkdown))
  );
}

/**
 * 三分支时长确定性解析（实测分布 148 秒数 / 4 帧数>=30f / 5 回落目录基线）
 */
export function parseCardDurationSec(rawStr, baseDur) {
  const raw = String(rawStr || '').trim();
  const secMatch = /(\d+(?:\.\d+)?)\s*(?:[–~-]\s*(\d+(?:\.\d+)?))?\s*s\b/i.exec(raw);
  let t = null;
  let branch = 'fallback';
  if (secMatch) {
    const a = Number(secMatch[1]);
    const b = secMatch[2] !== undefined ? Number(secMatch[2]) : null;
    if (Number.isFinite(a) && a > 0) {
      t = b !== null && Number.isFinite(b) && b > 0 ? round2((a + b) / 2) : round2(a);
      branch = 'seconds';
    }
  }
  if (t === null) {
    const frameRe = /(?:demo[^0-9]*|全段\s*|^|[\s（(：:])(\d{2,3})\s*f\b/gi;
    let fm;
    while ((fm = frameRe.exec(raw)) !== null) {
      const frames = Number(fm[1]);
      if (Number.isFinite(frames) && frames >= 30) {
        t = round2(frames / 30);
        branch = 'frames';
        break;
      }
    }
  }
  if (t === null) {
    return {
      durationSec: { min: baseDur.min, typical: baseDur.typical, max: baseDur.max },
      branch: 'fallback',
    };
  }
  const tClamped = Math.min(15.0, Math.max(0.8, t));
  const typical = round2(tClamped);
  const min = round2(Math.min(baseDur.min, Math.max(0.5, tClamped * 0.7)));
  const max = round2(Math.max(baseDur.max, Math.min(30.0, tClamped * 1.35)));
  return {
    durationSec: { min, typical, max },
    branch,
  };
}

function parseFrontmatter(cardMarkdown) {
  const norm = String(cardMarkdown || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const fm = {};
  if (!norm.startsWith('---\n')) return fm;
  const endIdx = norm.indexOf('\n---', 4);
  if (endIdx < 0) return fm;
  const block = norm.slice(4, endIdx);
  for (const line of block.split('\n')) {
    const m = /^([^:\s]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].trim();
    let val = m[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    fm[key] = val;
  }
  return fm;
}

function parseTags(rawTags, category, slug) {
  const out = new Set();
  if (typeof rawTags === 'string' && rawTags.trim()) {
    const cleaned = rawTags.trim().replace(/^\[/, '').replace(/\]$/, '');
    for (const part of cleaned.split(/[,，、;；]/)) {
      const t = part.trim().replace(/^["']|["']$/g, '');
      if (t) out.add(t);
    }
  }
  out.add(category);
  out.add(slug);
  return [...out];
}

function walkMarkdownFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkMarkdownFiles(abs));
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      out.push(abs);
    }
  }
  return out;
}

export function buildShotCardsIndex({ vcDir = DEFAULT_VC_DIR } = {}) {
  const absVc = path.resolve(vcDir);
  const overridesPath = path.join(absVc, 'shot-cards-overrides.json');
  if (!fs.existsSync(overridesPath)) {
    throw new Error(`Missing overrides file: ${overridesPath}`);
  }
  const overrides = JSON.parse(fs.readFileSync(overridesPath, 'utf8'));

  const shotcraftRoot = path.join(absVc, 'vendor', 'video-shotcraft', 'references', 'shots');
  const muzhiRoot = path.join(absVc, 'vendor', 'muzhi-shotcraft', 'cards');

  const discovered = [
    ...walkMarkdownFiles(shotcraftRoot)
      .filter((f) => path.basename(f) !== 'ATTRIBUTION.md')
      .map((absPath) => ({ sourceKey: 'video-shotcraft', absPath })),
    ...walkMarkdownFiles(muzhiRoot).map((absPath) => ({ sourceKey: 'muzhi-shotcraft', absPath })),
  ];

  const items = [];
  const branchCounts = { seconds: 0, frames: 0, fallback: 0 };
  const seenCanonicalIds = new Set();

  for (const { sourceKey, absPath } of discovered) {
    const relPath = path.relative(absVc, absPath).split(path.sep).join('/');
    const segments = relPath.split('/');
    const category = segments[segments.length - 2];
    const slug = path.basename(absPath, '.md');
    const canonicalId = `shotcard:${slug}`;

    if (!Object.prototype.hasOwnProperty.call(CATEGORY_BASELINES, category)) {
      throw new Error(`Unknown shot-card category "${category}" at ${relPath}`);
    }
    if (seenCanonicalIds.has(canonicalId)) {
      throw new Error(`Duplicate canonicalId "${canonicalId}" at ${relPath}`);
    }
    seenCanonicalIds.add(canonicalId);

    const rawBuf = fs.readFileSync(absPath);
    const mdText = rawBuf.toString('utf8');
    const fm = parseFrontmatter(mdText);
    const base = CATEGORY_BASELINES[category];

    const { durationSec, branch } = parseCardDurationSec(fm['时长'] || '', base.durationSec);
    branchCounts[branch] += 1;

    const is3d = isShotCard3d(slug, mdText);
    const recommendProfile = {
      componentRole: base.componentRole,
      durationSec,
      requiredAssets: [...base.requiredAssets],
      engineRequirements: {
        engines: is3d ? ['remotion'] : ['remotion', 'hyperframes'],
        requires3dPerspective: is3d,
      },
      supportedBeats: [...base.supportedBeats],
      rollCompatibility: [...base.rollCompatibility],
      relationalAction: base.relationalAction,
      hostPipPolicy: is3d ? 'force_hidden_dense' : base.hostPipPolicy,
      dedupScope: base.dedupScope,
      readabilityAndAudioContract: {
        minBodyFontPx: 24,
        maxHeadlineChars: base.maxHeadlineChars,
        maxItems: base.maxItems,
        safeZone20x9: true,
        forbidThreeLayerDup: true,
        emitsBgmMuteRanges: false,
      },
    };

    const patch = overrides[canonicalId];
    if (patch && typeof patch === 'object') {
      for (const [pk, pv] of Object.entries(patch)) {
        recommendProfile[pk] = structuredClone(pv);
      }
      if (recommendProfile.engineRequirements.requires3dPerspective) {
        recommendProfile.engineRequirements.engines = ['remotion'];
        recommendProfile.hostPipPolicy = 'force_hidden_dense';
      }
    }

    assertValidRecommendProfile(recommendProfile, canonicalId);

    items.push({
      canonicalId,
      slug,
      itemKind: 'shot-card',
      category,
      sourceKey,
      cardPath: relPath,
      localSha256: sha256Buffer(rawBuf),
      license: CONSTANT_SHOTCARD_LICENSE,
      attribution: CONSTANT_SHOTCARD_ATTRIBUTION,
      name: String(fm.name || slug).trim(),
      summary: String(fm['一句话'] || '').trim(),
      useCases: String(fm['适用'] || '').trim(),
      energy: String(fm['能量'] || '').trim(),
      tags: parseTags(fm['标签'], category, slug),
      recommendProfile,
    });
  }

  items.sort((a, b) => a.canonicalId.localeCompare(b.canonicalId));

  const indexObj = {
    schemaVersion: 1,
    indexId: 'dsbot-hive-shot-cards-157',
    version: '1.0.0',
    itemCount: items.length,
    items,
  };

  return { indexObj, overrides, branchCounts };
}

export function verifyShotCardsIndex({ vcDir = DEFAULT_VC_DIR, indexPath = '' } = {}) {
  const absVc = path.resolve(vcDir);
  const absIndex = indexPath ? path.resolve(indexPath) : path.join(absVc, 'shot-cards-index.json');
  const errors = [];

  if (!fs.existsSync(absIndex)) {
    return { ok: false, errors: [`Missing index file: ${absIndex}`] };
  }

  const diskObj = JSON.parse(fs.readFileSync(absIndex, 'utf8'));
  const { indexObj: freshObj, overrides, branchCounts } = buildShotCardsIndex({ vcDir: absVc });

  if (diskObj.schemaVersion !== 1 || diskObj.indexId !== 'dsbot-hive-shot-cards-157') {
    errors.push(`Invalid top-level metadata: schemaVersion=${diskObj.schemaVersion}, indexId=${diskObj.indexId}`);
  }
  if (diskObj.itemCount !== 157 || !Array.isArray(diskObj.items) || diskObj.items.length !== 157) {
    errors.push(`Expected 157 items, got itemCount=${diskObj.itemCount}, items.length=${diskObj.items?.length}`);
  }
  if (canonicalJsonString(diskObj) !== canonicalJsonString(freshObj)) {
    errors.push('Disk shot-cards-index.json differs from freshly built deterministic output (run build-shot-index.mjs)');
  }

  if (branchCounts.seconds !== 148 || branchCounts.frames !== 4 || branchCounts.fallback !== 5) {
    errors.push(
      `Expected duration branch counts 148/4/5, got ${branchCounts.seconds}/${branchCounts.frames}/${branchCounts.fallback}`
    );
  }

  const byId = new Map((diskObj.items || []).map((it) => [it.canonicalId, it]));
  if (byId.size !== 157) {
    errors.push(`Unique canonicalId count expected 157, got ${byId.size}`);
  }

  // Verify all 14 overrides exist and match
  const overrideEntries = Object.entries(overrides);
  if (overrideEntries.length !== 14) {
    errors.push(`Expected 14 override entries, got ${overrideEntries.length}`);
  }
  for (const [cid, patch] of overrideEntries) {
    const it = byId.get(cid);
    if (!it) {
      errors.push(`Override target not found in index: ${cid}`);
      continue;
    }
    for (const [pk, pv] of Object.entries(patch)) {
      if (JSON.stringify(it.recommendProfile?.[pk]) !== JSON.stringify(pv)) {
        errors.push(`Override mismatch on ${cid}.${pk}`);
      }
    }
  }

  // Bidirectional per-card 3D + schema + path + sha + license + attribution + sequence-grammar verification
  let true3dCount = 0;
  let false3dCount = 0;
  for (const item of diskObj.items || []) {
    try {
      assertValidRecommendProfile(item.recommendProfile, item.canonicalId);
    } catch (err) {
      errors.push(err.message);
    }
    const expPath =
      item.sourceKey === 'video-shotcraft'
        ? `vendor/video-shotcraft/references/shots/${item.category}/${item.slug}.md`
        : `vendor/muzhi-shotcraft/cards/${item.category}/${item.slug}.md`;
    if (item.cardPath !== expPath) {
      errors.push(`cardPath mismatch for ${item.canonicalId}: ${item.cardPath} !== ${expPath}`);
    }
    const mdAbs = path.join(absVc, item.cardPath);
    if (!fs.existsSync(mdAbs)) {
      errors.push(`Missing card file on disk: ${item.cardPath}`);
      continue;
    }
    const rawBuf = fs.readFileSync(mdAbs);
    if (sha256Buffer(rawBuf) !== item.localSha256) {
      errors.push(`localSha256 mismatch for ${item.canonicalId}`);
    }
    if (item.license !== CONSTANT_SHOTCARD_LICENSE) {
      errors.push(`License mismatch for ${item.canonicalId}: ${item.license}`);
    }
    if (item.attribution !== CONSTANT_SHOTCARD_ATTRIBUTION) {
      errors.push(`Attribution mismatch for ${item.canonicalId}: ${item.attribution}`);
    }
    const isSeq = item.recommendProfile?.componentRole === 'sequence-grammar';
    if (isSeq !== SEQUENCE_GRAMMAR_IDS.has(item.canonicalId)) {
      errors.push(`sequence-grammar mismatch for ${item.canonicalId}`);
    }
    const expected3d = isShotCard3d(item.slug, rawBuf.toString('utf8'));
    const actual3d = item.recommendProfile?.engineRequirements?.requires3dPerspective;
    if (actual3d !== expected3d) {
      errors.push(`3D mismatch for ${item.canonicalId}: actual=${actual3d} expected=${expected3d}`);
    }
    if (actual3d) true3dCount += 1;
    else false3dCount += 1;
  }

  if (true3dCount !== 35 || false3dCount !== 122) {
    errors.push(`Expected 3D counts 35 true / 122 false, got ${true3dCount} true / ${false3dCount} false`);
  }

  // Positive 3D guard list (18 KNOWN_3D_SLUGS + 2 verified 3D cards)
  for (const slug of [...KNOWN_3D_SLUGS, ...EXTRA_VERIFIED_3D_SLUGS]) {
    const it = byId.get(`shotcard:${slug}`);
    if (!it) {
      errors.push(`Missing positive 3D guard card: shotcard:${slug}`);
      continue;
    }
    const er = it.recommendProfile.engineRequirements;
    if (
      er.requires3dPerspective !== true ||
      !(er.engines.length === 1 && er.engines[0] === 'remotion') ||
      it.recommendProfile.hostPipPolicy !== 'force_hidden_dense'
    ) {
      errors.push(`Positive 3D guard failed for shotcard:${slug}`);
    }
  }

  // Negative 2D guard list (9 NON_3D_GUARD_SLUGS)
  for (const slug of NON_3D_GUARD_SLUGS) {
    const it = byId.get(`shotcard:${slug}`);
    if (!it) {
      errors.push(`Missing negative 2D guard card: shotcard:${slug}`);
      continue;
    }
    const er = it.recommendProfile.engineRequirements;
    if (
      er.requires3dPerspective !== false ||
      !er.engines.includes('remotion') ||
      !er.engines.includes('hyperframes')
    ) {
      errors.push(`Negative 2D guard failed for shotcard:${slug}`);
    }
  }

  // 9 duration boundary cards
  for (const [slug, expectedTypical] of DUR9_EXPECTATIONS) {
    const it = byId.get(`shotcard:${slug}`);
    if (!it || Math.abs(it.recommendProfile.durationSec.typical - expectedTypical) > 1e-6) {
      errors.push(
        `Duration boundary mismatch for shotcard:${slug}: expected=${expectedTypical}, got=${it?.recommendProfile?.durationSec?.typical}`
      );
    }
  }

  return {
    ok: errors.length === 0,
    itemCount: diskObj.items?.length || 0,
    true3dCount,
    false3dCount,
    branchCounts,
    errors,
  };
}

export const EXPECTED_CATALOG_VERSION = '0.8.0';
export const EXPECTED_CATALOG_COUNT = 55;
export const EXPECTED_FILE_SHA_COUNT = 43;

export const REQUIRED_ORIGINAL_FLOW_IDS = Object.freeze([
  'original-p1-card-wall-backdrop',
  'original-p1-node-converge-flow',
  'original-p1-big-number-highlight',
  'original-p1-step-pill-progress',
]);
export const REQUIRED_LOCAL_P0_PRIMITIVE_IDS = Object.freeze([
  'bento-map-hub-navigator',
  'persistent-stepper-workspace',
  'hook-wall-claim-proof-opener',
  'human-auto-workload-ledger',
]);
export const REQUIRED_ORIGINAL_PRIMITIVES_V2190_IDS = Object.freeze([
  'blind-slot-reveal-matrix',
  'strike-to-rulebook-ledger',
  'wallclock-milestone-sprint',
  'detour-vs-direct-path-stage',
  'synced-excerpt-metric-plaque',
]);

export const REQUIRED_ORIGINAL_FLOW_HELPERS = Object.freeze([
  'original/neo-editorial-flow/src/flow-math.ts',
  'original/neo-editorial-flow/src/tokens.ts',
]);
export const REQUIRED_ORIGINAL_PRIMITIVES_HELPERS = Object.freeze([
  'original/primitives/stage.mjs',
  'original/primitives/remotion-adapter.mjs',
]);
export const EXPECTED_HELPER_SHA_COUNT =
  REQUIRED_ORIGINAL_FLOW_HELPERS.length + REQUIRED_ORIGINAL_PRIMITIVES_HELPERS.length;

export const HIVE_CATALOG_51_PRESET = Object.freeze({
  expectedVersion: '0.7.0',
  expectedCount: 51,
  expectedFileShaCount: 39,
  expectedShaCount: 39,
  expectedHelperCount: 4,
  requiredOriginalIds: Object.freeze([
    ...REQUIRED_ORIGINAL_FLOW_IDS,
    ...REQUIRED_ORIGINAL_PRIMITIVES_V2190_IDS,
  ]),
  requiredHelperGroups: Object.freeze({
    'original-neo-editorial-flow': REQUIRED_ORIGINAL_FLOW_HELPERS,
    'original-cleanroom-primitives': REQUIRED_ORIGINAL_PRIMITIVES_HELPERS,
  }),
});

export const LOCAL_CATALOG_51_PRESET = Object.freeze({
  expectedVersion: '0.5.0',
  expectedCount: 51,
  expectedFileShaCount: 39,
  expectedShaCount: 39,
  expectedHelperCount: 2,
  requiredOriginalIds: Object.freeze([
    ...REQUIRED_LOCAL_P0_PRIMITIVE_IDS,
    ...REQUIRED_ORIGINAL_PRIMITIVES_V2190_IDS,
  ]),
  requiredHelperGroups: Object.freeze({
    'original-cleanroom-primitives': REQUIRED_ORIGINAL_PRIMITIVES_HELPERS,
  }),
});

export const HIVE_CATALOG_55_PRESET = Object.freeze({
  ...HIVE_CATALOG_51_PRESET,
  expectedVersion: EXPECTED_CATALOG_VERSION,
  expectedCount: EXPECTED_CATALOG_COUNT,
  expectedFileShaCount: EXPECTED_FILE_SHA_COUNT,
  expectedShaCount: EXPECTED_FILE_SHA_COUNT,
  requiredOriginalIds: Object.freeze([
    ...HIVE_CATALOG_51_PRESET.requiredOriginalIds,
    ...REQUIRED_LOCAL_P0_PRIMITIVE_IDS,
  ]),
});

export const CATALOG_VERIFY_PRESETS = Object.freeze({
  'hive-55': HIVE_CATALOG_55_PRESET,
  'hive-51': HIVE_CATALOG_51_PRESET,
  'local-51': LOCAL_CATALOG_51_PRESET,
});

// 随包锁与产品推荐目录独立，文件缺失或漂移时同时阻断投影和发版。
export function verifyMechanismBundle(vcDir) {
  const lockPath = fileURLToPath(new URL('../SKILL.lock', import.meta.url));
  const pinned = JSON.parse(fs.readFileSync(lockPath, 'utf8')).bundledMechanisms;
  const mirror = 'original/director-cut-studio-mechanisms.mirror.json';
  const ids = ['bento-map-hub-navigator', 'persistent-stepper-workspace',
    'hook-wall-claim-proof-opener', 'human-auto-workload-ledger'];
  const expected = [mirror, 'original/primitives/LICENSE', 'original/primitives/stage.mjs',
    ...ids.map(id => 'original/primitives/' + id + '.mjs')];
  if (pinned?.mechanisms !== 16 || Object.keys(pinned.sha256).length !== expected.length)
    throw new Error('机制锁表数量不符');
  for (const rel of expected) {
    const file = path.join(vcDir, rel);
    if (!fs.lstatSync(file).isFile() ||
        crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') !== pinned.sha256[rel])
      throw new Error('机制文件校验失败 ' + rel);
  }
  const doc = JSON.parse(fs.readFileSync(path.join(vcDir, mirror), 'utf8'));
  if (doc.version !== pinned.version || doc.mechanisms.length !== 16 ||
      new Set(doc.mechanisms.map(x => x.id)).size !== 16 ||
      doc.sharedHelperSha256?.['primitives/stage.mjs'] !== pinned.sha256['original/primitives/stage.mjs'])
    throw new Error('机制镜像版本、数量或共享模块不一致');
  for (const id of ids) {
    const item = doc.mechanisms.find(x => x.id === id);
    if (item?.primitive !== 'primitives/' + id + '.mjs' || item.sha256 !== pinned.sha256['original/' + item.primitive] ||
        item.license !== 'MIT' || item.audio !== false || item.provenance?.containsThirdPartyMedia !== false ||
        !item.provenance?.studentExport?.eligible) throw new Error('机制不可分发 ' + id);
  }
  return true;
}

export function verifyCatalog({
  vcDir = DEFAULT_VC_DIR,
  catalogPath = '',
  preset = '',
  expectedVersion,
  expectedCount,
  expectedFileShaCount,
  expectedShaCount,
  expectedHelperCount,
  requiredOriginalIds,
  requiredHelperGroups,
} = {}) {
  const basePreset = preset ? CATALOG_VERIFY_PRESETS[preset] : HIVE_CATALOG_55_PRESET;
  if (preset && !basePreset) {
    return {
      ok: false,
      version: null,
      componentCount: 0,
      transitionIds: [],
      true3dCount: 0,
      shaVerifiedCount: 0,
      helperShaVerifiedCount: 0,
      errors: [`Unknown verifyCatalog preset: ${JSON.stringify(preset)}`],
    };
  }
  const effVersion = expectedVersion !== undefined ? expectedVersion : basePreset.expectedVersion;
  const effCount = expectedCount !== undefined ? expectedCount : basePreset.expectedCount;
  const effShaCount =
    expectedFileShaCount !== undefined
      ? expectedFileShaCount
      : expectedShaCount !== undefined
        ? expectedShaCount
        : basePreset.expectedFileShaCount;
  const effHelperCount =
    expectedHelperCount !== undefined ? expectedHelperCount : basePreset.expectedHelperCount;
  const effRequiredIds =
    requiredOriginalIds !== undefined ? requiredOriginalIds : basePreset.requiredOriginalIds;
  const rawGroups =
    requiredHelperGroups !== undefined ? requiredHelperGroups : basePreset.requiredHelperGroups;
  const effHelperGroups = Array.isArray(rawGroups)
    ? rawGroups
    : Object.entries(rawGroups || {});

  const absVc = path.resolve(vcDir);
  const absCat = catalogPath ? path.resolve(catalogPath) : path.join(absVc, 'catalog.json');
  const errors = [];
  try { verifyMechanismBundle(absVc); }
  catch (error) { errors.push('随包机制卡校验失败 ' + error.message); }

  if (!fs.existsSync(absCat)) {
    return { ok: false, version: null, componentCount: 0, transitionIds: [], true3dCount: 0, shaVerifiedCount: 0, helperShaVerifiedCount: 0, errors: [`Missing catalog file: ${absCat}`] };
  }

  let catObj;
  try {
    catObj = JSON.parse(fs.readFileSync(absCat, 'utf8'));
  } catch (err) {
    return { ok: false, version: null, componentCount: 0, transitionIds: [], true3dCount: 0, shaVerifiedCount: 0, helperShaVerifiedCount: 0, errors: [`Invalid JSON in ${absCat}: ${err.message}`] };
  }

  if (catObj.version !== effVersion) {
    errors.push(`Expected catalog.json version "${effVersion}", got ${JSON.stringify(catObj.version ?? null)}`);
  }
  const comps = Array.isArray(catObj.components) ? catObj.components : [];
  if (comps.length !== effCount) {
    errors.push(`Expected ${effCount} catalog components, got ${comps.length}`);
  }

  // 相机入口与六份依赖须同时匹配随包锁、目录和磁盘。
  const camera = comps.find(c => c.id === 'adapted-p1-shotcraft-3d-desk-card');
  const lock = JSON.parse(fs.readFileSync(fileURLToPath(new URL('../SKILL.lock', import.meta.url)), 'utf8'));
  const pinned = lock.bundledDeskCamera?.sha256 ?? {};
  const deps = camera?.dependencySha256 ?? {};
  if (Object.keys(pinned).length !== 7 || Object.keys(deps).length !== 6 ||
      !pinned['adapted/video-shotcraft-3d/src/stage3d-math.ts'] ||
      !camera?.sourcePath || pinned[camera.sourcePath] !== camera.sha256) {
    errors.push('三维相机锁表或依赖数量不符');
  }
  for (const [rel, sha] of Object.entries(pinned)) {
    try {
      let file = absVc;
      for (const part of rel.split('/')) {
        if (!part || part === '.' || part === '..' || /[\\:]/.test(part)) throw new Error();
        file = path.join(file, part);
        if (fs.lstatSync(file).isSymbolicLink()) throw new Error();
      }
      if (!fs.lstatSync(file).isFile() || (rel === camera?.sourcePath ? camera.sha256 : deps[rel]) !== sha ||
          sha256Buffer(fs.readFileSync(file)) !== sha) throw new Error();
    } catch {
      errors.push('三维相机文件校验失败 ' + rel);
    }
  }

  const seenIds = new Set();
  const transitionIds = [];
  let true3dCount = 0;
  let shaVerifiedCount = 0;

  for (let i = 0; i < comps.length; i += 1) {
    const comp = comps[i];
    const cid = String(comp?.id || '').trim();
    if (!comp || typeof comp !== 'object' || !cid) {
      errors.push(`catalog.components[${i}] missing valid id`);
      continue;
    }
    if (seenIds.has(cid)) {
      errors.push(`Duplicate catalog component id: ${cid}`);
      continue;
    }
    seenIds.add(cid);

    try {
      assertValidRecommendProfile(comp.recommendProfile, `catalog:${cid}`);
    } catch (err) {
      errors.push(err.message);
      continue;
    }

    const expectedRole = cid === 'clean-chapter-divider' ? 'transition' : 'segment-scene';
    if (comp.recommendProfile.componentRole !== expectedRole) {
      errors.push(
        `catalog:${cid} componentRole must be "${expectedRole}", got "${comp.recommendProfile.componentRole}"`
      );
    }
    if (comp.recommendProfile.componentRole === 'transition') {
      transitionIds.push(cid);
    }

    let css3dInOriginal = false;
    const isFileBacked = Boolean(comp.sourcePath && !String(comp.sourcePath).includes('#'));
    if (isFileBacked) {
      const srcAbs = path.join(absVc, comp.sourcePath);
      if (!fs.existsSync(srcAbs)) {
        errors.push(`catalog:${cid} sourcePath does not exist on disk: ${comp.sourcePath}`);
      } else {
        const rawBuf = fs.readFileSync(srcAbs);
        if (
          String(comp.sourcePath).startsWith('original/neo-editorial-flow/src/') ||
          String(comp.sourcePath).startsWith('original/primitives/')
        ) {
          const srcTxt = rawBuf.toString('utf8');
          if (/preserve-3d|\bperspective\s*(?::|\()/.test(srcTxt)) {
            css3dInOriginal = true;
          }
        }
        if (typeof comp.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(comp.sha256)) {
          errors.push(`catalog:${cid} file-backed sourcePath "${comp.sourcePath}" missing valid 64-hex sha256`);
        } else {
          const diskSha = sha256Buffer(rawBuf);
          if (diskSha !== comp.sha256) {
            errors.push(`catalog:${cid} sha256 mismatch on ${comp.sourcePath}`);
          } else {
            shaVerifiedCount += 1;
          }
        }
      }
    } else if (comp.sha256) {
      errors.push(`catalog:${cid} specifies sha256 without a concrete file-backed sourcePath`);
    }

    const is3dDecl =
      css3dInOriginal ||
      comp.mode === 'remotion-adapted-3d-component' ||
      (Array.isArray(comp.runtimeDeps) &&
        (comp.runtimeDeps.includes('three') || comp.runtimeDeps.includes('@remotion/three')));
    const actual3d = comp.recommendProfile.engineRequirements.requires3dPerspective;
    if (is3dDecl && actual3d !== true) {
      errors.push(`catalog:${cid} uses 3D/three/CSS-perspective runtime but requires3dPerspective !== true`);
    }
    if (actual3d) true3dCount += 1;

    if (comp.license === CONSTANT_SHOTCARD_LICENSE) {
      const attr = comp.provenance?.attribution;
      if (typeof attr !== 'string' || !attr.includes(CONSTANT_SHOTCARD_ATTRIBUTION)) {
        errors.push(`catalog:${cid} Apache-2.0 component missing provenance.attribution "${CONSTANT_SHOTCARD_ATTRIBUTION}"`);
      }
    }
  }

  if (transitionIds.length !== 1 || transitionIds[0] !== 'clean-chapter-divider') {
    errors.push(`Expected sole transition component ["clean-chapter-divider"], got ${JSON.stringify(transitionIds)}`);
  }

  let helperShaVerifiedCount = 0;
  for (const reqId of effRequiredIds) {
    if (!seenIds.has(reqId)) {
      errors.push(`Missing required original component: ${reqId}`);
    }
  }
  const seenHelperPaths = new Set();
  for (const [sourceKey, requiredHelpers] of effHelperGroups) {
    const helperMap = catObj.sources?.[sourceKey]?.sharedHelperSha256;
    if (!helperMap || typeof helperMap !== 'object' || Array.isArray(helperMap)) {
      errors.push(`catalog.sources["${sourceKey}"] missing sharedHelperSha256 map`);
      continue;
    }
    for (const reqHelper of requiredHelpers) {
      if (!Object.prototype.hasOwnProperty.call(helperMap, reqHelper)) {
        errors.push(`sources["${sourceKey}"].sharedHelperSha256 missing required helper: ${reqHelper}`);
      }
    }
    for (const [relHelper, expectedHex] of Object.entries(helperMap)) {
      if (
        typeof relHelper !== 'string' ||
        !relHelper ||
        relHelper.includes('\\') ||
        relHelper.includes('..') ||
        path.isAbsolute(relHelper)
      ) {
        errors.push(`sharedHelperSha256 contains invalid relative path: ${JSON.stringify(relHelper)}`);
        continue;
      }
      if (seenHelperPaths.has(relHelper)) {
        errors.push(`Duplicate sharedHelperSha256 entry across sources: ${relHelper}`);
        continue;
      }
      seenHelperPaths.add(relHelper);
      const absHelper = path.resolve(absVc, relHelper);
      if (!absHelper.startsWith(absVc + path.sep)) {
        errors.push(`sharedHelperSha256 path escapes video-components root: ${relHelper}`);
        continue;
      }
      if (!fs.existsSync(absHelper) || !fs.lstatSync(absHelper).isFile()) {
        errors.push(`sharedHelperSha256 file does not exist or is symlink on disk: ${relHelper}`);
        continue;
      }
      if (typeof expectedHex !== 'string' || !/^[a-f0-9]{64}$/.test(expectedHex)) {
        errors.push(`sharedHelperSha256 entry "${relHelper}" missing valid 64-hex sha256`);
        continue;
      }
      const diskHelperSha = sha256Buffer(fs.readFileSync(absHelper));
      if (diskHelperSha !== expectedHex) {
        errors.push(`shared helper sha256 mismatch on ${relHelper}`);
      } else {
        helperShaVerifiedCount += 1;
      }
    }
  }
  if (effHelperCount !== null && effHelperCount !== undefined && helperShaVerifiedCount < effHelperCount) {
    errors.push(
      `Expected at least ${effHelperCount} verified sharedHelperSha256 entries, got ${helperShaVerifiedCount}`
    );
  }
  if (effShaCount !== null && effShaCount !== undefined && shaVerifiedCount !== effShaCount) {
    errors.push(`Expected ${effShaCount} verified file-backed sha256 entries, got ${shaVerifiedCount}`);
  }

  return {
    ok: errors.length === 0,
    version: catObj.version || null,
    componentCount: comps.length,
    transitionIds,
    true3dCount,
    shaVerifiedCount,
    helperShaVerifiedCount,
    errors,
  };
}

// Backward-compatible export alias
export const verifyCatalog42 = verifyCatalog;

function parseCliArgs(argv) {
  const opts = { verify: false, verifyCatalog: false, json: false, vcDir: DEFAULT_VC_DIR, out: '', catalogPreset: '' };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--verify') opts.verify = true;
    else if (a === '--verify-catalog') opts.verifyCatalog = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--vc-dir') opts.vcDir = argv[++i] || opts.vcDir;
    else if (a === '--out') opts.out = argv[++i] || '';
    else if (a === '--catalog-preset') opts.catalogPreset = argv[++i] || '';
    else if (a === '--help' || a === '-h') {
      console.log(
        'Usage: node scripts/build-shot-index.mjs [--verify] [--verify-catalog] [--catalog-preset <hive-55|hive-51|local-51>] [--vc-dir <dir>] [--out <file>] [--json]'
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown option: ${a}`);
    }
  }
  return opts;
}

const isDirectCli = (() => {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(__filename);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(__filename);
  }
})();

if (isDirectCli) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    const outPath = opts.out ? path.resolve(opts.out) : path.join(path.resolve(opts.vcDir), 'shot-cards-index.json');
    if (opts.verify || opts.verifyCatalog) {
      const catRes = verifyCatalog({ vcDir: opts.vcDir, preset: opts.catalogPreset || 'hive-55' });
      const shotRes = opts.verify ? verifyShotCardsIndex({ vcDir: opts.vcDir, indexPath: outPath }) : null;
      const mergedErrors = [...catRes.errors, ...(shotRes ? shotRes.errors : [])];
      const ok = mergedErrors.length === 0;
      const payload = shotRes
        ? { ...shotRes, ok, catalog: catRes, catalog42: catRes, errors: mergedErrors }
        : { ok, catalog: catRes, catalog42: catRes, errors: mergedErrors };
      if (opts.json) {
        console.log(JSON.stringify(payload, null, 2));
      } else if (ok) {
        if (shotRes) {
          console.log(
            `OK: verified ${catRes.componentCount} catalog components (v${catRes.version}, sha=${catRes.shaVerifiedCount}, helpers=${catRes.helperShaVerifiedCount}) + 157 shot cards (3D=${shotRes.true3dCount}, 2D=${shotRes.false3dCount}, duration=${shotRes.branchCounts.seconds}/${shotRes.branchCounts.frames}/${shotRes.branchCounts.fallback})`
          );
        } else {
          console.log(
            `OK: verified ${catRes.componentCount} catalog components (version=${catRes.version}, 3D=${catRes.true3dCount}, sha=${catRes.shaVerifiedCount}, helpers=${catRes.helperShaVerifiedCount}, transition=${catRes.transitionIds.join(',')})`
          );
        }
      } else {
        console.error('FAIL:', mergedErrors.join('\n'));
      }
      process.exit(ok ? 0 : 1);
    } else {
      const { indexObj, branchCounts } = buildShotCardsIndex({ vcDir: opts.vcDir });
      fs.writeFileSync(outPath, JSON.stringify(indexObj, null, 2) + '\n', 'utf8');
      const vres = verifyShotCardsIndex({ vcDir: opts.vcDir, indexPath: outPath });
      if (!vres.ok) {
        console.error('Built index failed self-verification:\n' + vres.errors.join('\n'));
        process.exit(1);
      }
      if (opts.json) {
        console.log(JSON.stringify({ ok: true, outPath, ...vres }, null, 2));
      } else {
        console.log(
          `Built & verified ${outPath}: ${vres.itemCount} items (3D=${vres.true3dCount}, 2D=${vres.false3dCount}, duration=${branchCounts.seconds}/${branchCounts.frames}/${branchCounts.fallback})`
        );
      }
      process.exit(0);
    }
  } catch (err) {
    console.error(err?.message || err);
    process.exit(1);
  }
}
