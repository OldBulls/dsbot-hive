import fs from 'node:fs';
import { sourceUrlFromExternalId } from '../adapters/platforms/index.mjs';
import { sendJson, WbError } from '../http/errors.mjs';
import { readJsonBody } from '../http/guard.mjs';
import { sha256Hex } from '../lib/hash.mjs';
import { resolveSafeKbAssetPath } from '../lib/paths.mjs';
import { isValidDateStr, nowMs, todayShanghai } from '../lib/time.mjs';
import { ulid } from '../lib/ulid.mjs';
import { DEEP_WATCH_RESULT_MESSAGES, PLATFORM_LABELS, describeCodeZh } from '../lib/zh-codes.mjs';
import { normalizeTitleForPlatform } from '../lib/title-spec.mjs';
import { distributionPlatforms, isSourceOnlyPlatform, loadPlatformsConfig } from '../lib/rules-loader.mjs';
import { serializeWork, VALID_LINES, VALID_PLATFORMS } from './works.mjs';

const IDEM_TTL_MS = 24 * 60 * 60 * 1000;
const KB_DOC_ID_RE = /^[a-z]+(_[a-z]+)?_[0-9A-HJKMNP-TV-Z]{26}$/;
const AUTO_PICK_ORDER = loadPlatformsConfig().autoPickOrder || {};
const DEFAULT_AUTO_PICK_PLATFORMS = Array.isArray(AUTO_PICK_ORDER.default) ? AUTO_PICK_ORDER.default : [];
const HIGH_RELEVANCE_KEYWORDS = [
  'AI',
  'Agent',
  '智能体',
  'MCP',
  '知识库',
  'Obsidian',
  '网盘',
  '防盗',
  '加密',
  '变现',
  '工作流',
  '自动化',
  '私有化',
  'DeepSeek',
  'Harness',
  '飞书',
  '课程',
  '资料',
  '副业',
  '知识付费',
  '私域',
  '获客',
  '剪辑',
  '口播',
  '短视频',
  '流量',
  '选题',
  '复盘',
  '工作台',
];
const B_LINE_KEYWORDS = ['防盗', '加密', '课程', '企业', '机构', '知识付费', '讲师', 'MCP', '私域', '变现', '代理', '渠道', '获客'];
// 选题准入标准（01-四大平台规范与反限流指南.md 第六章，2026-12-15 固化）：
// A 档 = 直接落在四条变现线（网盘资料库 / MCP 免下载直读 / 防盗降本 / 渠道分销）上的「变现锚点」词；
// 不命中任何锚点的属 C 档纯工具资讯 → 不进候选；B 档工具科普桥接必须人工写死桥接句，不走自动精选。
export const ADMISSION_ANCHOR_KEYWORDS = [
  '网盘', '资料库', '免下载', '直读', '防盗', '云点播', '流量费', '转存', '退群', '断权',
  '网校', '学员', '课件', '分销', 'OEM', '渠道共建', '个人会员', '256G', '卖课',
  '知识付费', '网课', '讲师',
];

export function admissionTierOf(it) {
  const corpus = [
    it?.title,
    it?.summary,
    it?.snippet,
    ...(Array.isArray(it?.tags) ? it.tags : []),
  ]
    .filter(Boolean)
    .join(' ');
  const anchors = ADMISSION_ANCHOR_KEYWORDS.filter((k) => corpus.includes(k));
  return { tier: anchors.length > 0 ? 'A' : 'C', anchors };
}

const INTERNAL_DOC_ID_PREFIXES = ['wiki_', 'prj_', 'dig_', 'digest_'];
const INTERNAL_DOC_TYPES = new Set(['wiki', 'project', 'digest', 'lifelog']);
const INTERNAL_REL_PATH_PREFIXES = ['10_wiki/', '20_projects/', 'workbench-notes/', '90_system/', '95_deprecated/'];

/**
 * 统一判定知识库条目是否属于内部文档（wiki 词条、项目/消化文档、工作台回灌复盘等）。
 * 用于灵感池列表、自动精选及每日补位的下游兜底过滤，不误伤外部采集与合法手动外部灵感。
 */
export function isInternalNonInspirationDoc(it, cfg = null) {
  if (!it || typeof it !== 'object') return true;
  const docId = String(it.doc_id || it.id || '').trim().toLowerCase();
  if (docId && INTERNAL_DOC_ID_PREFIXES.some((p) => docId.startsWith(p))) {
    return true;
  }

  const docType = String(it.doc_type || it.kind || '').trim().toLowerCase();
  if (docType && INTERNAL_DOC_TYPES.has(docType)) {
    return true;
  }

  const relPath = String(it.rel_path || '').trim().replace(/\\/g, '/').toLowerCase();
  if (relPath === '00. 顶层：索引与导航.md') return true;
  if (relPath && INTERNAL_REL_PATH_PREFIXES.some((p) => relPath.startsWith(p))) {
    return true;
  }

  const title = String(it.title || '').trim();
  const titleLower = title.toLowerCase();
  if (titleLower.startsWith('wk_')) {
    return true;
  }
  if (title.startsWith('发布复盘｜') || title.startsWith('发布复盘|')) {
    return true;
  }

  const retroPrefix = String(cfg?.retroFilePrefix || cfg?.retro_file_prefix || '复盘').trim();
  const retroPrefixLower = retroPrefix.toLowerCase();
  if (
    retroPrefix &&
    retroPrefix !== '复盘' &&
    (titleLower.startsWith(`${retroPrefixLower}｜`) || titleLower.startsWith(`${retroPrefixLower}|`))
  ) {
    return true;
  }

  const sourcePlatform = String(it.source_platform || '').trim().toLowerCase();
  const sourceUrl = String(it.source_url || '').trim();
  const isManualOrPlatformless = !sourcePlatform || sourcePlatform === 'manual';
  if (isManualOrPlatformless && !sourceUrl) {
    if (
      (retroPrefix &&
        (titleLower.startsWith(`${retroPrefixLower}｜`) || titleLower.startsWith(`${retroPrefixLower}|`))) ||
      title.includes('复盘｜') ||
      title.includes('复盘|') ||
      title.startsWith('复盘：') ||
      title.startsWith('复盘:')
    ) {
      return true;
    }
  }

  return false;
}
const C_LINE_KEYWORDS = ['个人', '效率', '整理', '学习', '读书', '收藏', '副业', '入门', '教程'];

function parseItemTimestampMs(it) {
  for (const field of ['captured_at', 'updated_at', 'created_at', 'published_at']) {
    const v = it?.[field];
    if (v === undefined || v === null || v === '') continue;
    if (typeof v === 'number' && Number.isFinite(v)) {
      return v > 1e12 ? v : v * 1000;
    }
    const parsed = Date.parse(String(v));
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function preferredPlatformsForItem(it) {
  const src = String(it?.source_platform || '').toLowerCase();
  const kind = String(it?.media_kind || '').toLowerCase();
  const bySource = AUTO_PICK_ORDER.bySource || {};
  if (kind === 'video') {
    return Array.isArray(AUTO_PICK_ORDER.video) ? AUTO_PICK_ORDER.video : DEFAULT_AUTO_PICK_PLATFORMS;
  }
  if (src && Array.isArray(bySource[src])) {
    return bySource[src];
  }
  if (src === 'wechat' || src === 'web') {
    return Array.isArray(AUTO_PICK_ORDER.article) ? AUTO_PICK_ORDER.article : DEFAULT_AUTO_PICK_PLATFORMS;
  }
  return DEFAULT_AUTO_PICK_PLATFORMS;
}

function inferLineForText(text) {
  const lower = String(text || '').toLowerCase();
  let bHits = 0;
  let cHits = 0;
  for (const kw of B_LINE_KEYWORDS) {
    if (lower.includes(kw.toLowerCase())) bHits += 1;
  }
  for (const kw of C_LINE_KEYWORDS) {
    if (lower.includes(kw.toLowerCase())) cHits += 1;
  }
  if (cHits > bHits) return 'C';
  return 'B';
}

export function scoreBaseCandidate(it, now) {
  const title = String(it?.title || '').trim();
  const summary = String(it?.summary || it?.snippet || '').trim();
  const tags = Array.isArray(it?.tags) ? it.tags.join(' ') : '';
  const corpus = `${title} ${summary} ${tags}`;
  const lower = corpus.toLowerCase();

  const matchedKeywords = [];
  for (const kw of HIGH_RELEVANCE_KEYWORDS) {
    if (lower.includes(kw.toLowerCase())) {
      matchedKeywords.push(kw);
    }
  }
  const keywordScore = Math.min(48, matchedKeywords.length * 16);

  let recencyScore = 0;
  let recencyLabel = '';
  const ts = parseItemTimestampMs(it);
  if (ts !== null) {
    const ageDays = Math.max(0, (now - ts) / (24 * 3600 * 1000));
    if (ageDays <= 3) {
      recencyScore = 24;
      recencyLabel = '近 3 天新素材';
    } else if (ageDays <= 7) {
      recencyScore = 18;
      recencyLabel = '近 7 天新素材';
    } else if (ageDays <= 14) {
      recencyScore = 12;
      recencyLabel = '近 14 天素材';
    } else if (ageDays <= 30) {
      recencyScore = 6;
      recencyLabel = '近 30 天素材';
    } else {
      recencyScore = 2;
    }
  }

  let qualityScore = 0;
  const qualityReasons = [];
  if (it?.deep_watch === 'done') {
    qualityScore += 16;
    qualityReasons.push('已完成视频深看拆解');
  }
  if (summary.length >= 40) {
    qualityScore += 10;
    qualityReasons.push('摘要信息完整');
  }
  if (it?.source_platform) {
    qualityScore += 12;
  }
  if (title.length >= 8) {
    qualityScore += 5;
  }

  return {
    baseScore: keywordScore + recencyScore + qualityScore,
    matchedKeywords: matchedKeywords.slice(0, 4),
    recencyLabel,
    qualityReasons,
    ts: ts || 0,
    line: inferLineForText(corpus),
  };
}

export async function convertInspirationCore(
  ctx,
  {
    docId,
    platform,
    line = 'B',
    planDate = null,
    title: overrideTitle = null,
    ifMatch = null,
    actorRole = 'admin',
    actorLabel = 'admin',
    traceId = null,
    auditAction = 'kb_convert_inspiration',
    extraAuditDetail = null,
  }
) {
  const now = nowMs();
  const resolvedDate = planDate ? String(planDate) : todayShanghai(now);

  if (!docId) throw new WbError('INVALID_REQUEST', 400, 'Missing docId');
  if (!VALID_PLATFORMS.has(platform)) throw new WbError('INVALID_REQUEST', 400, 'Invalid platform');
  if (isSourceOnlyPlatform(platform, ctx.cfg)) {
    throw new WbError('SOURCE_ONLY_PLATFORM', 400, '知乎仅作选题来源，不支持创建知乎分发作品，请转入五平台或由本人独立手写');
  }
  if (!VALID_LINES.has(line)) throw new WbError('INVALID_REQUEST', 400, 'Invalid line');
  if (!isValidDateStr(resolvedDate)) throw new WbError('INVALID_REQUEST', 400, 'Invalid plan_date');

  // P1-1: If work already exists for source_kb_doc_id -> idempotent 200 return existing work
  const existingWork = ctx.db.prepare('SELECT * FROM works WHERE source_kb_doc_id = ?').get(docId);
  if (existingWork) {
    return {
      httpStatus: 200,
      respBody: {
        work: serializeWork(existingWork, ctx),
        kb_sync: existingWork.kb_sync_state === 'synced' ? 'done' : existingWork.kb_sync_state,
        deduplicated: true,
      },
    };
  }

  // P1-1 Step 1: GET /api/v1/docs/{docId} to fetch authoritative title & content_sha256
  let kbTitle = null;
  let kbSha = ifMatch ? String(ifMatch).trim().replace(/^"|"$/g, '') : null;
  let kbOffline = false;
  try {
    const docRes = await ctx.kb.getDoc(docId);
    if (docRes.status === 403) {
      throw new WbError('KB_FORBIDDEN', 403, 'Knowledge base denied document read');
    }
    if (docRes.status === 404) {
      throw new WbError('NOT_FOUND', 404, `Knowledge base document not found: ${docId}`);
    }
    if (docRes.status === 200 && docRes.data) {
      kbTitle = String(docRes.data.frontmatter?.title || docRes.data.title || '').trim() || null;
      const fetchedSha =
        docRes.data.content_sha256 ||
        (docRes.headers?.etag ? String(docRes.headers.etag).replace(/^"|"$/g, '') : null);
      if (!kbSha && fetchedSha) kbSha = String(fetchedSha);
    }
  } catch (err) {
    if (err instanceof WbError && (err.code === 'KB_FORBIDDEN' || err.code === 'NOT_FOUND')) {
      throw err;
    }
    kbOffline = true;
  }

  const rawTitle = (typeof overrideTitle === 'string' && overrideTitle.trim()) || kbTitle || `知识库灵感 ${docId}`;
  const titleNorm = normalizeTitleForPlatform(rawTitle, platform);
  const title = titleNorm.workTitle;
  const shortTitle = titleNorm.shortTitle;
  const workId = ulid(now);
  const extKey = `kb:${docId}`;

  const brandName = String(ctx.cfg?.brand?.name || '工作台').trim() || '工作台';
  // P0-1: Exact KB PatchWorkflowIn contract (extra="forbid")
  const outboxPayload = {
    kb_doc_id: docId,
    if_match: kbSha,
    converted_to_topic: true,
    linked_work_id: workId,
    workflow_note: `已转入 ${brandName}（${platform}）`,
  };

  let outboxRow = null;
  ctx.db.exec('BEGIN IMMEDIATE');
  try {
    ctx.db
      .prepare(
        `INSERT INTO works(
           id, ext_key, platform, line, title, short_title, status, plan_date,
           source_kb_doc_id, kb_sync_state, version, created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, 'idea', ?, ?, 'pending', 1, ?, ?, ?)`
      )
      .run(workId, extKey, platform, line, title, shortTitle, resolvedDate, docId, actorLabel, now, now);

    outboxRow = ctx.outbox.enqueue({
      workId,
      op: 'workflow_patch',
      payload: outboxPayload,
      idemKey: `wf_${sha256Hex(`${docId}|${workId}`).slice(0, 28)}`,
    });
    ctx.db.exec('COMMIT');
  } catch (err) {
    ctx.db.exec('ROLLBACK');
    throw err;
  }

  let httpStatus = 202;
  let respBody;

  if (kbOffline) {
    respBody = {
      work: serializeWork(ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(workId), ctx),
      kb_sync: 'pending',
      outbox_id: outboxRow.id,
      reason: 'KB offline; queued for retry',
    };
  } else {
    const attempt = await ctx.outbox.processOne(outboxRow);
    const workRow = ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(workId);
    if (attempt.ok) {
      httpStatus = 200;
      respBody = {
        work: serializeWork(workRow, ctx),
        kb_sync: 'done',
        outbox_id: outboxRow.id,
      };
    } else if (attempt.terminal && attempt.status === 403) {
      throw new WbError('KB_FORBIDDEN', 403, 'Knowledge base denied workflow update');
    } else {
      httpStatus = 202;
      respBody = {
        work: serializeWork(workRow, ctx),
        kb_sync: 'pending',
        outbox_id: outboxRow.id,
        reason: attempt.error || 'KB offline; queued for retry',
      };
    }
  }

  const titleCheck = {
    truncated: titleNorm.truncated,
    too_short: titleNorm.tooShort,
    short_title: titleNorm.shortTitle,
    original_len: titleNorm.originalLen,
    result_len: titleNorm.resultLen,
    field: titleNorm.field,
  };
  respBody.title_check = titleCheck;

  if (titleNorm.truncated) {
    ctx.audit.record({
      traceId,
      actorRole,
      actorLabel,
      action: 'title_truncated',
      targetType: 'work',
      targetId: workId,
      result: 'ok',
      detail: {
        kb_doc_id: docId,
        platform,
        field: titleNorm.field,
        original_title: rawTitle,
        original_len: titleNorm.originalLen,
        short_title: titleNorm.shortTitle,
        work_title: titleNorm.workTitle,
        result_len: titleNorm.resultLen,
        min: titleNorm.min,
        max: titleNorm.max,
      },
    });
  } else if (titleNorm.tooShort) {
    ctx.audit.record({
      traceId,
      actorRole,
      actorLabel,
      action: 'title_too_short',
      targetType: 'work',
      targetId: workId,
      result: 'ok',
      code: 'TITLE_TOO_SHORT',
      detail: {
        kb_doc_id: docId,
        platform,
        field: titleNorm.field,
        severity: 'warn',
        title: titleNorm.workTitle,
        short_title: titleNorm.shortTitle,
        length: titleNorm.resultLen,
        min: titleNorm.min,
        hint: '原文短于平台最短字数要求，已保留原文，制作时请补全',
      },
    });
  }

  ctx.audit.record({
    traceId,
    actorRole,
    actorLabel,
    action: auditAction,
    targetType: 'work',
    targetId: workId,
    result: 'ok',
    detail: {
      kb_doc_id: docId,
      platform,
      kb_sync: respBody.kb_sync,
      short_title: titleNorm.shortTitle,
      title_truncated: titleNorm.truncated,
      title_too_short: titleNorm.tooShort,
      ...(extraAuditDetail && typeof extraAuditDetail === 'object' ? extraAuditDetail : {}),
    },
  });

  return { httpStatus, respBody };
}

export async function autoPickInspirations(
  ctx,
  { limit = 2, dryRun = false, platforms = null, planDate = null, actorRole = 'admin', actorLabel = 'cli', traceId = null } = {}
) {
  const parsedLimit = Number(limit);
  if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 5) {
    throw new WbError('INVALID_REQUEST', 400, 'limit 必须为 1 到 5 之间的整数');
  }
  const isDryRun = Boolean(dryRun);

  let resolvedPlanDate = null;
  if (planDate !== undefined && planDate !== null) {
    const trimmedDate = typeof planDate === 'string' ? planDate.trim() : '';
    if (!isValidDateStr(trimmedDate)) {
      throw new WbError('INVALID_REQUEST', 400, 'plan_date 必须为合法的 YYYY-MM-DD 日期');
    }
    resolvedPlanDate = trimmedDate;
  }

  const distList = [...distributionPlatforms(ctx.cfg)];
  let targetPlatforms = distList.filter((p) => DEFAULT_AUTO_PICK_PLATFORMS.includes(p));
  if (!targetPlatforms.length) targetPlatforms = distList;
  if (platforms !== undefined && platforms !== null) {
    if (!Array.isArray(platforms) || platforms.length === 0 || platforms.length > 8) {
      throw new WbError('INVALID_REQUEST', 400, 'platforms 必须为 1 到 8 个合法平台的数组');
    }
    const dedup = [];
    for (const p of platforms) {
      const s = String(p || '').trim();
      if (!VALID_PLATFORMS.has(s)) {
        throw new WbError('INVALID_REQUEST', 400, `不支持的目标平台：${s}`);
      }
      if (isSourceOnlyPlatform(s, ctx.cfg)) {
        throw new WbError('SOURCE_ONLY_PLATFORM', 400, `平台「${s}」仅作选题来源，禁止纳入自动选题分发目标`);
      }
      if (!dedup.includes(s)) dedup.push(s);
    }
    targetPlatforms = dedup;
  }

  let kbRes;
  try {
    kbRes = await ctx.kb.inspirations({ limit: 50 });
  } catch (err) {
    if (err instanceof WbError && err.code === 'KB_FORBIDDEN') throw err;
    throw new WbError('KB_OFFLINE', 503, '知识库暂时不可达，无法自动精选素材');
  }
  if (kbRes.status === 403) {
    throw new WbError('KB_FORBIDDEN', 403, 'Knowledge base denied access');
  }
  if (kbRes.status >= 400) {
    throw new WbError('KB_OFFLINE', 503, `知识库返回异常状态（${kbRes.status}），无法自动精选`);
  }

  const rawItems = Array.isArray(kbRes.data?.items)
    ? kbRes.data.items
    : Array.isArray(kbRes.data?.results)
      ? kbRes.data.results
      : [];

  const convertedRows = ctx.db
    .prepare('SELECT source_kb_doc_id FROM works WHERE source_kb_doc_id IS NOT NULL')
    .all();
  const convertedSet = new Set(convertedRows.map((r) => String(r.source_kb_doc_id)));

  const ignoredRows = ctx.db
    .prepare("SELECT doc_id FROM inspiration_marks WHERE mark = 'ignored'")
    .all();
  const ignoredSet = new Set(ignoredRows.map((r) => String(r.doc_id)));

  const activePlatformRows = ctx.db
    .prepare(
      `SELECT platform, COUNT(*) AS c
         FROM works
        WHERE status IN ('idea', 'drafting', 'ready', 'awaiting_publish', 'scheduled')
        GROUP BY platform`
    )
    .all();
  const platformCounts = new Map(targetPlatforms.map((p) => [p, 0]));
  for (const r of activePlatformRows) {
    if (platformCounts.has(r.platform)) {
      platformCounts.set(r.platform, Number(r.c || 0));
    }
  }

  const now = nowMs();
  const seenDocIds = new Set();
  const candidates = [];

  for (const it of rawItems) {
    const docId = String(it?.doc_id || it?.id || '').trim();
    if (!docId || seenDocIds.has(docId)) continue;
    seenDocIds.add(docId);

    // Strictly skip already converted (either in KB or workbench DB) and ignored items
    if (it.converted_to_topic === true) continue;
    if (it.linked_work_id) continue;
    if (convertedSet.has(docId)) continue;
    if (ignoredSet.has(docId)) continue;

    // 排除知识库 wiki 词条、项目/消化文档与内部复盘回灌——它们不是可转化的新素材
    if (isInternalNonInspirationDoc(it, ctx.cfg)) continue;
    const admission = admissionTierOf(it);
    if (admission.tier === 'C') continue;
    const scored = scoreBaseCandidate(it, now);
    candidates.push({
      docId,
      item: it,
      title: String(it.title || '').trim() || `知识库灵感 ${docId}`,
      sourcePlatform: it.source_platform || null,
      mediaKind: it.media_kind || 'text',
      admission,
      ...scored,
    });
  }

  const remaining = [...candidates];
  const pickedSourceCounts = new Map();
  const selected = [];

  while (selected.length < parsedLimit && remaining.length > 0) {
    const minPlatCount = Math.min(...targetPlatforms.map((p) => platformCounts.get(p) || 0));

    let bestIdx = 0;
    let bestEval = null;

    for (let i = 0; i < remaining.length; i += 1) {
      const c = remaining[i];
      const prefs = preferredPlatformsForItem(c.item);

      let chosenPlatform = targetPlatforms[0];
      let bestPlatScore = -1e9;
      for (const p of targetPlatforms) {
        const cnt = platformCounts.get(p) || 0;
        const balanceBonus = cnt === minPlatCount ? 15 : Math.max(0, 12 - (cnt - minPlatCount) * 4);
        const prefIdx = prefs.indexOf(p);
        const affinityBonus = prefIdx >= 0 ? Math.max(0, 8 - prefIdx * 2) : 0;
        const ps = balanceBonus + affinityBonus;
        if (ps > bestPlatScore) {
          bestPlatScore = ps;
          chosenPlatform = p;
        }
      }

      const srcKey = c.sourcePlatform || '__none__';
      const srcUsed = pickedSourceCounts.get(srcKey) || 0;
      const diversityBonus = c.sourcePlatform && srcUsed === 0 ? 8 : 0;
      const totalScore = c.baseScore + bestPlatScore + diversityBonus;

      if (
        !bestEval ||
        totalScore > bestEval.totalScore ||
        (totalScore === bestEval.totalScore && c.ts > bestEval.ts) ||
        (totalScore === bestEval.totalScore && c.ts === bestEval.ts && c.docId < bestEval.docId)
      ) {
        bestIdx = i;
        bestEval = {
          totalScore,
          chosenPlatform,
          chosenPlatformCount: platformCounts.get(chosenPlatform) || 0,
          minPlatCount,
          ts: c.ts,
          docId: c.docId,
        };
      }
    }

    const picked = remaining.splice(bestIdx, 1)[0];
    const platName = PLATFORM_LABELS[bestEval.chosenPlatform] || bestEval.chosenPlatform;
    const reasons = [];
    if (picked.matchedKeywords.length > 0) {
      reasons.push(`高相关关键词：${picked.matchedKeywords.join('、')}`);
    }
    if (picked.recencyLabel) {
      reasons.push(picked.recencyLabel);
    }
    for (const qr of picked.qualityReasons) {
      reasons.push(qr);
    }
    if (bestEval.chosenPlatformCount === bestEval.minPlatCount) {
      reasons.push(`优先补齐${platName}排期均衡`);
    } else {
      reasons.push(`适配目标平台：${platName}`);
    }

    platformCounts.set(bestEval.chosenPlatform, (platformCounts.get(bestEval.chosenPlatform) || 0) + 1);
    const srcKey = picked.sourcePlatform || '__none__';
    pickedSourceCounts.set(srcKey, (pickedSourceCounts.get(srcKey) || 0) + 1);

    selected.push({
      doc_id: picked.docId,
      title: picked.title,
      source_platform: picked.sourcePlatform,
      media_kind: picked.mediaKind,
      platform: bestEval.chosenPlatform,
      platform_label: platName,
      line: picked.line,
      score: bestEval.totalScore,
      admission: picked.admission?.tier || 'A',
      admission_anchors: picked.admission?.anchors || [],
      reasons: [...(picked.admission?.anchors?.length ? [`变现锚点：${picked.admission.anchors.join('、')}`] : []), ...reasons],
    });
  }

  const results = [];
  let convertedCount = 0;
  let kbSyncedCount = 0;
  const effectivePlanDate = resolvedPlanDate || todayShanghai(now);

  for (const item of selected) {
    if (isDryRun) {
      results.push({
        ...item,
        plan_date: effectivePlanDate,
        status: 'preview',
        converted: false,
        work_id: null,
        kb_sync: null,
      });
      continue;
    }

    const conv = await convertInspirationCore(ctx, {
      docId: item.doc_id,
      platform: item.platform,
      line: item.line,
      planDate: resolvedPlanDate,
      title: item.title,
      actorRole,
      actorLabel,
      traceId,
      auditAction: 'kb_convert_inspiration',
    });

    if (!conv.respBody.deduplicated) {
      convertedCount += 1;
    }
    if (conv.respBody.kb_sync === 'done') {
      kbSyncedCount += 1;
    }

    results.push({
      ...item,
      status: conv.respBody.deduplicated ? 'deduplicated' : 'converted',
      converted: true,
      deduplicated: Boolean(conv.respBody.deduplicated),
      work_id: conv.respBody.work?.id || null,
      work: conv.respBody.work || null,
      kb_sync: conv.respBody.kb_sync,
      outbox_id: conv.respBody.outbox_id || null,
    });
  }

  ctx.audit.record({
    traceId,
    actorRole,
    actorLabel,
    action: 'inspiration_auto_pick',
    targetType: 'inspiration',
    targetId: results.map((r) => r.doc_id).join(',').slice(0, 64) || 'none',
    result: 'ok',
    detail: {
      limit: parsedLimit,
      dry_run: isDryRun,
      plan_date: effectivePlanDate,
      scanned: rawItems.length,
      eligible: candidates.length,
      picked_count: results.length,
      converted_count: convertedCount,
      kb_synced_count: kbSyncedCount,
    },
  });

  return {
    ok: true,
    dry_run: isDryRun,
    limit: parsedLimit,
    plan_date: effectivePlanDate,
    platforms: targetPlatforms,
    scanned: rawItems.length,
    eligible: candidates.length,
    picked_count: results.length,
    converted_count: convertedCount,
    kb_synced_count: kbSyncedCount,
    items: results,
  };
}

export async function handleAutoPickInspirations(ctx, req, res, params, url, traceId) {
  const session = req.headers.authorization
    ? ctx.auth.requireBotAuth(req)
    : ctx.auth.requireBrowserAuth(req, { requireAdmin: true });

  const { body } = await readJsonBody(req);
  const limit = body.limit === undefined || body.limit === null ? 2 : body.limit;
  const dryRun = body.dryRun !== undefined ? body.dryRun : body.dry_run !== undefined ? body.dry_run : false;
  if (typeof dryRun !== 'boolean') {
    throw new WbError('INVALID_REQUEST', 400, 'dryRun 必须为布尔值');
  }
  const platforms = body.platforms !== undefined ? body.platforms : null;
  const planDate =
    body.planDate !== undefined ? body.planDate : body.plan_date !== undefined ? body.plan_date : null;

  const result = await autoPickInspirations(ctx, {
    limit,
    dryRun,
    platforms,
    planDate,
    actorRole: session.role,
    actorLabel: session.actorLabel,
    traceId,
  });

  sendJson(res, 200, result);
}

function formatShanghaiIso(ms) {
  if (!ms) return '未知';
  const d = new Date(Number(ms) + 8 * 3600 * 1000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${y}-${m}-${day}T${hh}:${mm}:${ss}+08:00`;
}

export async function handleKbInspirations(ctx, req, res, params, url) {
  if (req.headers.authorization) {
    ctx.auth.requireBotAuth(req);
  } else {
    ctx.auth.requireBrowserAuth(req);
  }
  const rawLimit = url.searchParams.get('limit');
  const rawOffset = url.searchParams.get('offset');
  const sourceFilter = String(url.searchParams.get('source') || '').trim();
  const limit = Math.max(1, Math.min(50, Number(rawLimit || 50) || 50));
  const cursor = url.searchParams.get('cursor') || null;
  const useOffsetPaging = rawOffset !== null && rawOffset !== '';
  const offset = useOffsetPaging ? Math.max(0, Math.trunc(Number(rawOffset) || 0)) : 0;

  try {
    let items = [];
    let upstreamNextCursor = null;
    let totalExact = true;

    // 本地适配器已扫描并排序全库，偏移分页只取一次快照，再按过滤后的条目切页。
    const allLocal = useOffsetPaging && ctx.kb.mode === 'obsidian-local';
    if (!useOffsetPaging || allLocal) {
      const kbRes = await ctx.kb.inspirations(allLocal ? { allLocal } : { limit, cursor });
      if (kbRes.status === 403) {
        throw new WbError('KB_FORBIDDEN', 403, 'Knowledge base denied access');
      }
      if (kbRes.status >= 400) {
        sendJson(res, 200, { kb_state: 'degraded', upstream_status: kbRes.status, items: [] });
        return;
      }
      items = Array.isArray(kbRes.data?.items)
        ? kbRes.data.items
        : Array.isArray(kbRes.data?.results)
          ? kbRes.data.results
          : [];
      upstreamNextCursor = kbRes.data?.next_cursor || null;
      totalExact = !upstreamNextCursor;
    } else {
      const MAX_BATCHES = 10;
      let nextCur = null;
      const seenDocIds = new Set();
      for (let b = 0; b < MAX_BATCHES; b++) {
        const kbRes = await ctx.kb.inspirations({ limit: 50, cursor: nextCur });
        if (kbRes.status === 403) {
          throw new WbError('KB_FORBIDDEN', 403, 'Knowledge base denied access');
        }
        if (kbRes.status >= 400) {
          if (b === 0) {
            sendJson(res, 200, { kb_state: 'degraded', upstream_status: kbRes.status, items: [] });
            return;
          }
          totalExact = false;
          break;
        }
        const batch = Array.isArray(kbRes.data?.items)
          ? kbRes.data.items
          : Array.isArray(kbRes.data?.results)
            ? kbRes.data.results
            : [];
        for (const it of batch) {
          const did = it.doc_id || it.id;
          if (did && seenDocIds.has(did)) continue;
          if (did) seenDocIds.add(did);
          items.push(it);
        }
        nextCur = kbRes.data?.next_cursor || null;
        if (!nextCur) {
          totalExact = true;
          break;
        }
        if (b === MAX_BATCHES - 1) {
          totalExact = false;
          upstreamNextCursor = nextCur;
        }
      }
    }

    const convertedRows = ctx.db
      .prepare('SELECT id, source_kb_doc_id FROM works WHERE source_kb_doc_id IS NOT NULL')
      .all();
    const convertedMap = new Map(convertedRows.map((r) => [r.source_kb_doc_id, r.id]));
    const ignoredRows = ctx.db
      .prepare("SELECT doc_id FROM inspiration_marks WHERE mark = 'ignored'")
      .all();
    const ignoredSet = new Set(ignoredRows.map((r) => r.doc_id));
    const includeIgnored = url.searchParams.get('include_ignored') === '1';
    const enriched = items
      .filter((it) => {
        if (isInternalNonInspirationDoc(it, ctx.cfg)) return false;
        const docId = it.doc_id || it.id;
        if (!includeIgnored && docId && ignoredSet.has(docId)) return false;
        if (sourceFilter && String(it.source_platform || '') !== sourceFilter) return false;
        return true;
      })
      .map((it, idx) => {
        const docId = it.doc_id || it.id;
        return {
          ...it,
          ignored: docId ? ignoredSet.has(docId) : false,
          converted_work_id: docId ? convertedMap.get(docId) || null : null,
          _origIdx: idx,
        };
      })
      .sort((a, b) => {
        const aHasPlatform = a.source_platform ? 1 : 0;
        const bHasPlatform = b.source_platform ? 1 : 0;
        if (aHasPlatform !== bHasPlatform) return bHasPlatform - aHasPlatform;
        return a._origIdx - b._origIdx;
      })
      .map(({ _origIdx, ...rest }) => rest);

    if (useOffsetPaging) {
      const pageItems = enriched.slice(offset, offset + limit);
      const hasMore = offset + limit < enriched.length || !totalExact;
      sendJson(res, 200, {
        kb_state: 'ok',
        items: pageItems,
        total: enriched.length,
        total_exact: totalExact,
        offset,
        limit,
        has_more: hasMore,
        next_cursor: upstreamNextCursor,
      });
      return;
    }

    sendJson(res, 200, {
      kb_state: 'ok',
      items: enriched,
      next_cursor: upstreamNextCursor,
    });
  } catch (err) {
    if (err instanceof WbError && err.code === 'KB_FORBIDDEN') throw err;
    sendJson(res, 200, {
      kb_state: 'offline',
      code: err instanceof WbError ? err.code : 'KB_OFFLINE',
      items: [],
    });
  }
}

function normalizeKbValueScore(raw, fm) {
  const candidates = [fm?.value_score, raw?.value_score, fm?.score, raw?.score];
  for (const val of candidates) {
    if (val === undefined || val === null || val === '') continue;
    const n = Number(val);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function normalizeKbStringList(val) {
  if (!Array.isArray(val)) return [];
  return val.map((item) => String(item ?? '').trim()).filter(Boolean);
}

function stripKbFrontmatter(rawBody) {
  return String(rawBody || '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n*/, '').trim();
}

function extractKbRawBody(raw) {
  if (!raw || typeof raw !== 'object') return '';
  if (typeof raw.body === 'string') return raw.body;
  if (typeof raw.body_markdown === 'string') return raw.body_markdown;
  if (typeof raw.content === 'string') return raw.content;
  return '';
}

const MAX_INSP_WIKI_DOCS = 8;

async function fetchLinkedWikiDocs(ctx, sourceDocId, rawSourceDoc) {
  const rawLinksIn = Array.isArray(rawSourceDoc?.links_in) ? rawSourceDoc.links_in : [];
  if (rawLinksIn.length === 0 || !ctx?.kb || typeof ctx.kb.getDoc !== 'function') {
    return [];
  }

  const linkedIds = [];
  const seen = new Set([String(rawSourceDoc?.doc_id || sourceDocId)]);
  for (const link of rawLinksIn) {
    const candidate =
      typeof link === 'string'
        ? link.trim()
        : String(link?.src_doc_id || link?.doc_id || link?.id || '').trim();
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate);
    linkedIds.push(candidate);
    if (linkedIds.length >= MAX_INSP_WIKI_DOCS) break;
  }
  if (linkedIds.length === 0) return [];

  const settled = await Promise.allSettled(linkedIds.map((id) => ctx.kb.getDoc(id)));
  const wikiDocs = [];
  for (let i = 0; i < settled.length; i += 1) {
    const outcome = settled[i];
    if (outcome.status !== 'fulfilled') continue;
    const wRes = outcome.value;
    if (!wRes || wRes.status !== 200 || !wRes.data || typeof wRes.data !== 'object') continue;
    const wRaw = wRes.data;
    const wFm = wRaw.frontmatter && typeof wRaw.frontmatter === 'object' ? wRaw.frontmatter : {};
    const docType = String(wFm.doc_type || wRaw.doc_type || '').trim().toLowerCase();
    const wTitle = String(wFm.title || wRaw.title || '').trim();
    if (docType && docType !== 'wiki') continue;
    if (!docType && !wTitle) continue;
    const wBody = stripKbFrontmatter(extractKbRawBody(wRaw));
    if (!wBody && !wTitle) continue;

    wikiDocs.push({
      doc_id: String(wRaw.doc_id || linkedIds[i]),
      rel_path: wRaw.rel_path ? String(wRaw.rel_path) : null,
      doc_type: docType || 'wiki',
      title: wTitle || `整理笔记 ${linkedIds[i]}`,
      summary: String(wRaw.summary || wFm.summary || '').trim(),
      body: wBody,
      tags: normalizeKbStringList(Array.isArray(wFm.tags) ? wFm.tags : wRaw.tags),
      entities: normalizeKbStringList(Array.isArray(wFm.entities) ? wFm.entities : wRaw.entities),
      value_score: normalizeKbValueScore(wRaw, wFm),
      updated_at: wRaw.updated_at || wFm.updated_at || null,
    });
  }
  return wikiDocs;
}

export async function handleKbInspirationDetail(ctx, req, res, params) {
  if (req.headers.authorization) {
    ctx.auth.requireBotAuth(req);
  } else {
    ctx.auth.requireBrowserAuth(req);
  }

  const docId = String(params?.docId || '').trim();
  if (!docId || docId.length > 200 || /[\r\n\0]/.test(docId)) {
    throw new WbError('INVALID_REQUEST', 400, 'Missing or invalid docId');
  }

  let kbRes;
  try {
    kbRes = await ctx.kb.getDoc(docId);
  } catch (err) {
    if (err instanceof WbError && (err.code === 'KB_FORBIDDEN' || err.code === 'NOT_FOUND' || err.code === 'INVALID_REQUEST')) {
      throw err;
    }
    throw new WbError('KB_OFFLINE', 503, '知识库暂时不可达，无法读取素材正文');
  }

  if (kbRes.status === 403) {
    throw new WbError('KB_FORBIDDEN', 403, 'Knowledge base denied document read');
  }
  if (kbRes.status === 404) {
    throw new WbError('NOT_FOUND', 404, `知识库中未找到文档：${docId}`);
  }
  if (kbRes.status >= 400 || !kbRes.data || typeof kbRes.data !== 'object') {
    throw new WbError('KB_OFFLINE', 503, `知识库返回异常状态（${kbRes.status || 503}），无法读取素材正文`);
  }

  const raw = kbRes.data;
  const fm = raw.frontmatter && typeof raw.frontmatter === 'object' ? raw.frontmatter : {};
  const body = stripKbFrontmatter(extractKbRawBody(raw));

  const title = String(fm.title || raw.title || '').trim() || `知识库灵感 ${docId}`;
  const summary = String(raw.summary || fm.summary || '').trim();
  const sourcePlatform = fm.source_platform || raw.source_platform || null;
  const externalId = String(fm.external_id || raw.external_id || '').trim() || null;
  const sourceUrl =
    fm.source_url || fm.url || raw.source_url || sourceUrlFromExternalId(sourcePlatform, externalId) || null;
  const capturedAt = fm.captured_at || raw.captured_at || fm.created_at || raw.created_at || null;
  const updatedAt = raw.updated_at || fm.updated_at || null;
  const tags = normalizeKbStringList(Array.isArray(fm.tags) ? fm.tags : raw.tags);
  const entities = normalizeKbStringList(Array.isArray(fm.entities) ? fm.entities : raw.entities);
  const valueScore = normalizeKbValueScore(raw, fm);
  const mediaKind = fm.media_kind || raw.media_kind || null;
  const deepWatch = fm.deep_watch || raw.deep_watch || null;
  const author = fm.author || fm.author_name || raw.author || null;
  const contentSha256 =
    raw.content_sha256 ||
    (kbRes.headers?.etag ? String(kbRes.headers.etag).replace(/^"|"$/g, '') : null);

  let wikiDocs = [];
  try {
    wikiDocs = await fetchLinkedWikiDocs(ctx, docId, raw);
  } catch {
    wikiDocs = [];
  }

  const convertedRow = ctx.db
    .prepare('SELECT id FROM works WHERE source_kb_doc_id = ? LIMIT 1')
    .get(docId);

  sendJson(res, 200, {
    kb_state: 'ok',
    doc_id: String(raw.doc_id || docId),
    rel_path: raw.rel_path ? String(raw.rel_path) : null,
    title,
    summary,
    body,
    wiki_docs: wikiDocs,
    source_platform: sourcePlatform,
    source_url: sourceUrl,
    external_id: externalId,
    captured_at: capturedAt,
    updated_at: updatedAt,
    value_score: valueScore,
    tags,
    entities,
    media_kind: mediaKind,
    deep_watch: deepWatch,
    content_sha256: contentSha256,
    converted_work_id: convertedRow?.id || null,
    frontmatter: {
      title,
      summary,
      source_platform: sourcePlatform,
      source_url: sourceUrl,
      captured_at: capturedAt,
      tags,
      entities,
      value_score: valueScore,
      author,
      media_kind: mediaKind,
    },
  });
}

export function handleKbAsset(ctx, req, res, params, url) {
  ctx.auth.requireBrowserAuth(req);
  const rawRel = url.searchParams.get('path');
  if (rawRel === null || !rawRel.trim()) {
    throw new WbError('INVALID_REQUEST', 400, 'Query parameter path is required');
  }

  const { absPath, stat, mime } = resolveSafeKbAssetPath(ctx.cfg, rawRel);
  const size = stat.size;
  const etag = `"${size}-${Math.trunc(stat.mtimeMs)}"`;
  const cacheHeaders = {
    'Cache-Control': 'private, max-age=300',
    ETag: etag,
  };

  if (String(req.headers['if-none-match'] || '').includes(etag)) {
    res.writeHead(304, cacheHeaders);
    res.end();
    return;
  }

  const isHead = (req.method || 'GET').toUpperCase() === 'HEAD';
  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': String(size),
    ...cacheHeaders,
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

export async function handleKbSearch(ctx, req, res, params, url) {
  ctx.auth.requireBrowserAuth(req);
  const q = (url.searchParams.get('q') || '').trim();
  if (!q) throw new WbError('INVALID_REQUEST', 400, 'Query parameter q is required');
  const limit = Number(url.searchParams.get('limit') || 10);
  try {
    const kbRes = await ctx.kb.search({ q, limit });
    if (kbRes.status === 403) {
      throw new WbError('KB_FORBIDDEN', 403, 'Knowledge base denied access');
    }
    if (kbRes.status >= 400) {
      sendJson(res, 200, { kb_state: 'degraded', upstream_status: kbRes.status, results: [] });
      return;
    }
    sendJson(res, 200, {
      kb_state: 'ok',
      results: kbRes.data?.results || kbRes.data?.items || [],
    });
  } catch (err) {
    if (err instanceof WbError && err.code === 'KB_FORBIDDEN') throw err;
    sendJson(res, 200, {
      kb_state: 'offline',
      code: err instanceof WbError ? err.code : 'KB_OFFLINE',
      results: [],
    });
  }
}

export async function handleConvertInspiration(ctx, req, res, params, url, traceId) {
  const session = req.headers.authorization
    ? ctx.auth.requireBotAuth(req)
    : ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  const docId = String(params.docId || '').trim();
  if (!docId) throw new WbError('INVALID_REQUEST', 400, 'Missing docId');

  const idemKey = String(req.headers['idempotency-key'] || '').trim();
  if (!idemKey || idemKey.length < 8) {
    throw new WbError('INVALID_REQUEST', 400, 'Idempotency-Key header is required');
  }

  const { raw, body } = await readJsonBody(req);
  const requestSha = sha256Hex(raw);
  const scope = session.role === 'bot' ? `bot:convert:${session.actorLabel}` : 'ui:convert';
  const now = nowMs();

  const existingIdem = ctx.db
    .prepare(
      'SELECT request_sha256, status_code, response_json, expires_at FROM idempotency_keys WHERE scope = ? AND key = ?'
    )
    .get(scope, idemKey);
  if (existingIdem && Number(existingIdem.expires_at) > now) {
    if (existingIdem.request_sha256 !== requestSha) {
      throw new WbError('IDEMPOTENCY_CONFLICT', 422, 'Idempotency-Key reused with different payload');
    }
    sendJson(res, Number(existingIdem.status_code), JSON.parse(existingIdem.response_json));
    return;
  }

  const platform = String(body.platform || '');
  const line = String(body.line || 'B');
  const planDate = body.plan_date ? String(body.plan_date) : todayShanghai(now);

  const { httpStatus, respBody } = await convertInspirationCore(ctx, {
    docId,
    platform,
    line,
    planDate,
    title: typeof body.title === 'string' ? body.title : null,
    ifMatch: body.if_match || null,
    actorRole: session.role,
    actorLabel: session.actorLabel,
    traceId,
    auditAction: 'kb_convert_inspiration',
  });

  ctx.db
    .prepare(
      `INSERT OR REPLACE INTO idempotency_keys(scope, key, request_sha256, status_code, response_json, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(scope, idemKey, requestSha, httpStatus, JSON.stringify(respBody), now, now + IDEM_TTL_MS);

  sendJson(res, httpStatus, respBody);
}

export async function handleWorkRetro(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  const work = ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(params.id);
  if (!work) throw new WbError('NOT_FOUND', 404, 'Work not found');
  if (work.status !== 'published' && work.status !== 'restricted') {
    throw new WbError('INVALID_REQUEST', 400, 'Retrospective ingest is only allowed for published or restricted works');
  }

  const { body } = await readJsonBody(req);
  const summaryNote = typeof body.summary === 'string' ? body.summary.trim().slice(0, 2000) : '';

  const latestMetric = ctx.db
    .prepare('SELECT * FROM metric_samples WHERE work_id = ? ORDER BY sampled_at DESC LIMIT 1')
    .get(work.id);

  // Count leads ONLY (strictly ZERO leads content or author_display!)
  const leadsTotal = Number(
    ctx.db.prepare('SELECT COUNT(*) AS c FROM leads WHERE work_id = ?').get(work.id)?.c || 0
  );
  const leadsReplied = Number(
    ctx.db.prepare("SELECT COUNT(*) AS c FROM leads WHERE work_id = ? AND status = 'replied'").get(work.id)?.c || 0
  );

  let complianceSummary = work.compliance_level || 'unchecked';
  if (work.compliance_json && work.compliance_json !== '{}') {
    try {
      const cj = JSON.parse(work.compliance_json);
      if (cj.summary) complianceSummary = `${work.compliance_level}（${cj.summary}）`;
    } catch {
      // ignore
    }
  }

  const latestTs = latestMetric ? String(latestMetric.sampled_at) : 'none';
  const retroIdemKey = sha256Hex(`retro|${work.id}|${latestTs}`).slice(0, 32);

  // P2-3: Chinese retrospective template with Asia/Shanghai (+08:00) timestamps, ZERO lead text/nicknames
  const lines = [
    `# 发布复盘｜${work.platform}｜${work.title}`,
    '',
    '## 基本信息',
    `- 作品 ID：${work.id}`,
    `- 平台：${work.platform}`,
    `- 变现线：${work.line_raw || work.line}`,
    `- 状态：${work.status}`,
    `- 发布时间：${formatShanghaiIso(work.published_at)}`,
    `- 正式链接：${work.url || '暂无'}`,
    '',
    '## 曝光与互动指标',
  ];
  if (latestMetric) {
    lines.push(
      `- 采样时间：${formatShanghaiIso(latestMetric.sampled_at)}`,
      `- 播放/阅读：${latestMetric.views ?? '—'}`,
      `- 点赞：${latestMetric.likes ?? '—'}`,
      `- 收藏：${latestMetric.favorites ?? '—'}`,
      `- 评论：${latestMetric.comments ?? '—'}`,
      `- 转发：${latestMetric.shares ?? '—'}`
    );
  } else {
    lines.push('- 暂无指标采样');
  }
  lines.push(
    '',
    '## 合规门禁与线索统计',
    `- 合规门禁结果：${complianceSummary}`,
    `- 高意向线索计数：共 ${leadsTotal} 条（已回复 ${leadsReplied} 条）`
  );
  if (summaryNote) {
    lines.push('', '## 复盘结论', '', summaryNote);
  }

  const retroPrefix = String(ctx.cfg?.retroFilePrefix || ctx.cfg?.retro_file_prefix || '复盘').trim() || '复盘';
  const rawScope = ctx.cfg?.projectScope || ctx.cfg?.kb?.project_scope;
  const projectScope =
    Array.isArray(rawScope) && rawScope.length > 0 ? rawScope : ['default'];
  // P0-1: Exact KB IngestRequestIn contract (extra="forbid")
  const ingestPayload = {
    kind: 'manual_note',
    title: `${retroPrefix}｜${work.platform}｜${work.title}`,
    body_markdown: lines.join('\n'),
    project_scope: projectScope,
    sensitivity: 'internal',
  };

  let outboxRow = ctx.db
    .prepare("SELECT * FROM kb_outbox WHERE idem_key = ? AND op = 'retro_ingest'")
    .get(retroIdemKey);

  if (outboxRow && outboxRow.state === 'done') {
    sendJson(res, 200, {
      work_id: work.id,
      kb_sync: 'done',
      deduplicated: true,
      outbox_id: outboxRow.id,
    });
    return;
  }

  if (!outboxRow) {
    outboxRow = ctx.outbox.enqueue({
      workId: work.id,
      op: 'retro_ingest',
      payload: ingestPayload,
      idemKey: retroIdemKey,
    });
  }

  const attempt = await ctx.outbox.processOne(outboxRow);
  if (attempt.terminal && attempt.status === 403) {
    throw new WbError('KB_FORBIDDEN', 403, 'Knowledge base denied retro ingest');
  }

  ctx.audit.record({
    traceId,
    actorRole: session.role,
    actorLabel: session.actorLabel,
    action: 'work_retro_ingest',
    targetType: 'work',
    targetId: work.id,
    result: 'ok',
    detail: { outbox_id: outboxRow.id, kb_sync: attempt.ok ? 'done' : 'pending' },
  });

  if (attempt.ok) {
    sendJson(res, 200, {
      work_id: work.id,
      kb_sync: 'done',
      outbox_id: outboxRow.id,
      kb_response: attempt.data || null,
    });
    return;
  }

  sendJson(res, 202, {
    work_id: work.id,
    kb_sync: 'pending',
    outbox_id: outboxRow.id,
    reason: attempt.error || 'KB offline; queued for retry',
  });
}

export async function handleIgnoreInspiration(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  await readJsonBody(req);
  const docId = String(params.docId || '').trim();
  if (!docId || docId.length > 128) {
    throw new WbError('INVALID_REQUEST', 400, '缺少或无效的文档编号');
  }
  await ctx.actions.run('inspiration_ignore', { targetId: docId, traceId }, async () => {
    const now = nowMs();
    ctx.db
      .prepare(
        `INSERT INTO inspiration_marks(doc_id, mark, created_by, created_at)
         VALUES (?, 'ignored', ?, ?)
         ON CONFLICT(doc_id) DO UPDATE SET mark = 'ignored', created_by = excluded.created_by, created_at = excluded.created_at`
      )
      .run(docId, session.actorLabel || 'admin', now);
    ctx.audit.record({
      traceId,
      actorRole: session.role,
      actorLabel: session.actorLabel,
      action: 'inspiration_ignore',
      targetType: 'inspiration',
      targetId: docId,
      result: 'ok',
      detail: { mark: 'ignored' },
    });
    return { message_zh: '已标记为暂不采纳' };
  });
  sendJson(res, 200, { doc_id: docId, ignored: true });
}

export async function handleUnignoreInspiration(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  const docId = String(params.docId || '').trim();
  if (!docId || docId.length > 128) {
    throw new WbError('INVALID_REQUEST', 400, '缺少或无效的文档编号');
  }
  ctx.db.prepare('DELETE FROM inspiration_marks WHERE doc_id = ?').run(docId);
  ctx.audit.record({
    traceId,
    actorRole: session.role,
    actorLabel: session.actorLabel,
    action: 'inspiration_unignore',
    targetType: 'inspiration',
    targetId: docId,
    result: 'ok',
    detail: {},
  });
  sendJson(res, 200, { doc_id: docId, ignored: false });
}

export async function handleDeepWatchInspiration(ctx, req, res, params, url, traceId) {
  const session = ctx.auth.requireBrowserAuth(req, { requireAdmin: true });
  await readJsonBody(req);
  const docId = String(params.docId || '').trim();
  if (!KB_DOC_ID_RE.test(docId)) {
    throw new WbError('INVALID_REQUEST', 400, '知识库文档编号格式不合法');
  }
  const result = await ctx.actions.run('deep_watch_request', { targetId: docId, traceId }, async () => {
    const kbRes = await ctx.kb.requestDeepWatch(docId, { idempotencyKey: `wb_dw_${traceId}` });
    ctx.audit.record({
      traceId,
      actorRole: session.role,
      actorLabel: session.actorLabel,
      action: 'deep_watch_request',
      targetType: 'inspiration',
      targetId: docId,
      result: kbRes.status < 400 ? 'ok' : 'error',
      detail: { upstream_status: kbRes.status, code: kbRes.data?.code || kbRes.data?.error?.code || null },
    });
    if (kbRes.status >= 400) {
      const code = kbRes.data?.error?.code || 'FRAMES_UNAVAILABLE';
      const msg = describeCodeZh(code);
      const err = new WbError(code, kbRes.status, msg);
      err.message_zh = msg;
      throw err;
    }
    const rcode = String(kbRes.data?.code || 'queued');
    const msgZh = kbRes.data?.message_zh || DEEP_WATCH_RESULT_MESSAGES[rcode] || '已提交深度看片拆解';
    return {
      status: kbRes.status,
      body: { ...kbRes.data, code: rcode, message_zh: msgZh },
      message_zh: msgZh,
    };
  });
  sendJson(res, result.status, result.body);
}
