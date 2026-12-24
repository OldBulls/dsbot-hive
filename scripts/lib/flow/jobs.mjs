/**
 * flow/jobs — kelip-edit plan.resolved.json → flow-jobs.json（设计 R7 §1.2 / §4.4 / §5.3 / A6）
 */
import fs from 'node:fs';
import path from 'node:path';
import { sha256Text } from './canonical.mjs';
import { FlowError } from './errors.mjs';
import { isoNow, projectFile, readJson, writeJson } from './store.mjs';
import { PRIORITIES } from './pricing.mjs';

export const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,23}$/;

/** 代码可做类 content 闭合枚举 30 个（§1.2） */
export const CODE_CONTENT = new Set([
  'TXT.ASIDE', 'TXT.BIGTYPE', 'TXT.DEFINE', 'TXT.KEYWORD', 'TXT.LABEL', 'TXT.LIST', 'TXT.LOWER_THIRD',
  'TXT.NUMBER', 'TXT.OTHER', 'TXT.QUOTE', 'TXT.SOURCE', 'TXT.SUBTITLE', 'TXT.TITLE',
  'GFX.3D', 'GFX.BUILD', 'GFX.CHART', 'GFX.DIAGRAM', 'GFX.DIM', 'GFX.HIGHLIGHT', 'GFX.ICON', 'GFX.MAGNIFY',
  'GFX.MAP', 'GFX.MOVE', 'GFX.OTHER', 'GFX.PROGRESS', 'GFX.SILHOUETTE', 'GFX.SPEC', 'GFX.TIMELINE',
  'GFX.TRACKED', 'GFX.UI',
]);

export const ALLOWED_MATCH = new Set(['MT.SCENE', 'MT.METAPHOR', 'MT.MOOD', 'MT.INSTANCE']);

function intOrNull(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
}

/**
 * 判定一条事件是否该进 flow-jobs（只处理 asset.producible == PR.GEN 且 asset.flow 存在的事件）。
 * 返回 null = 不是 Flow 候选；否则返回 { eligible, reason }。
 */
export function evaluateEvent(event) {
  const asset = event?.asset || {};
  const flow = asset.flow;
  if (asset.producible !== 'PR.GEN' || !flow || typeof flow !== 'object') return null;

  const reason = (code) => ({ eligible: false, reason: code });

  // prompt
  if (!String(flow.prompt || '').trim()) return reason('FLOW_PROMPT_MISSING');

  // needClass
  if (!String(flow.needClass || '').trim()) return reason('FLOW_NEEDCLASS_MISSING');
  if (String(flow.needClass).trim() === 'NEED.EVIDENCE') return reason('FLOW_SHOT_NOT_ELIGIBLE');

  // search
  if (!Array.isArray(asset.search) || asset.search.length === 0) return reason('FLOW_SEARCH_EVIDENCE_MISSING');

  // match
  if (!ALLOWED_MATCH.has(String(asset.match || '').trim())) return reason('FLOW_SHOT_NOT_ELIGIBLE');

  // event 顶层 content（不是 asset.content）
  const content = Array.isArray(event.content) ? event.content : [];
  if (content.some((c) => CODE_CONTENT.has(String(c).trim()))) return reason('FLOW_SHOT_NOT_ELIGIBLE');

  // duration
  const minDurationS = Number.isFinite(Number(flow.minDurationS)) ? Number(flow.minDurationS) : 4;
  const durationS = Number.isFinite(Number(flow.durationS))
    ? Math.round(Number(flow.durationS))
    : Math.max(3, Math.min(15, Math.round(Number(event.end) - Number(event.t))));
  if (!Number.isFinite(durationS) || durationS < minDurationS || durationS > 15) return reason('FLOW_DURATION_OUT_OF_RANGE');

  // slug
  const slug = flow.slug === undefined ? String(event.id) : String(flow.slug);
  if (!SLUG_RE.test(slug)) return reason('FLOW_SLUG_INVALID');

  // count / priority / attempt
  const count = flow.count === undefined ? 1 : Number(flow.count);
  if (!Number.isInteger(count) || count < 1 || count > 4) return reason('FLOW_COUNT_OUT_OF_RANGE');
  const priority = flow.priority === undefined ? 'normal' : String(flow.priority);
  if (!PRIORITIES.includes(priority)) return reason('FLOW_PRIORITY_INVALID');
  const attempt = flow.attempt === undefined ? 1 : Number(flow.attempt);
  if (!Number.isInteger(attempt) || attempt < 1) return reason('FLOW_ATTEMPT_INVALID');

  return { eligible: true, reason: null };
}

export function buildJobFromEvent(event, project, defaultAspect = '16:9') {
  const asset = event.asset || {};
  const flow = asset.flow || {};
  const priority = flow.priority === undefined ? 'normal' : String(flow.priority);
  const minDurationS = Number.isFinite(Number(flow.minDurationS)) ? Number(flow.minDurationS) : 4;
  const durationS = Number.isFinite(Number(flow.durationS))
    ? Math.round(Number(flow.durationS))
    : Math.max(3, Math.min(15, Math.round(Number(event.end) - Number(event.t))));
  const slug = flow.slug === undefined ? String(event.id) : String(flow.slug);
  const prompt = String(flow.prompt ?? '');
  const ev = evaluateEvent(event);

  return {
    jobId: String(event.id),
    eventId: String(event.id),
    segmentId: event.segmentId ?? event.segment_id ?? null,
    slug,
    prompt,
    promptSha256: sha256Text(prompt),
    durationS,
    aspect: flow.aspect || defaultAspect,
    priority,
    allow360p: flow.allow360p === undefined ? priority !== 'hero' : Boolean(flow.allow360p),
    minDurationS,
    count: flow.count === undefined ? 1 : Number(flow.count),
    attempt: flow.attempt === undefined ? 1 : Number(flow.attempt),
    retryOf: flow.retryOf ?? null,
    useMonthly: flow.useMonthly === true,
    match: asset.match ?? null,
    needClass: flow.needClass ?? null,
    search: Array.isArray(asset.search) ? asset.search : [],
    eligible: ev ? ev.eligible : false,
    ineligibleReason: ev ? ev.reason : 'FLOW_SHOT_NOT_ELIGIBLE',
    why: String(event.why ?? ''),
  };
}

export function readAspectOfProject(home, project) {
  try {
    const dir = path.dirname(projectFile(home, project, 'flow-jobs.json'));
    const sb = readJson(path.join(dir, '..', 'storyboard-manifest.json'));
    if (sb && (sb.aspect_ratio === '9:16' || sb.aspect_ratio === '16:9')) return sb.aspect_ratio;
  } catch { /* ignore */ }
  return '16:9';
}

/**
 * flow jobs build：读 <project>/plan.resolved.json → 写 <project>/flow/flow-jobs.json
 */
export function buildJobs({ home, project, planPath = null }) {
  const pdir = path.dirname(projectFile(home, project, 'flow-jobs.json'));
  const srcPath = planPath || path.join(pdir, '..', 'plan.resolved.json');
  if (!fs.existsSync(srcPath)) {
    throw new FlowError('FLOW_ARGS', `找不到 ${srcPath}（需要 kelip-edit plan.resolved.json）`);
  }
  const planResolved = JSON.parse(fs.readFileSync(srcPath, 'utf8'));
  const events = Array.isArray(planResolved.events) ? planResolved.events : [];
  const aspect = readAspectOfProject(home, project);

  const jobs = [];
  for (const ev of events) {
    const built = buildJobFromEvent(ev, project, aspect);
    // 只收 PR.GEN + asset.flow 的候选
    const isCandidate = ev?.asset?.producible === 'PR.GEN' && ev?.asset?.flow && typeof ev.asset.flow === 'object';
    if (!isCandidate) continue;
    jobs.push(built);
  }

  const doc = {
    schemaVersion: 1,
    project,
    aspect,
    generatedAt: isoNow(),
    source: path.relative(pdir, srcPath).split(path.sep).join('/'),
    jobs,
  };
  writeJson(projectFile(home, project, 'flow-jobs.json'), doc);
  return doc;
}

/** 读 flow-jobs.json（不存在 → FLOW_ARGS） */
export function readJobsDoc(home, project) {
  const p = projectFile(home, project, 'flow-jobs.json');
  const doc = readJson(p);
  if (!doc) throw new FlowError('FLOW_ARGS', `找不到 ${p}；先跑 flow jobs build --project ${project}`);
  return doc;
}

export function getJob(doc, jobId) {
  return (doc.jobs || []).find((j) => j.jobId === jobId) || null;
}

/**
 * flow retry：按 sources.json 的 assetId → 找原 job → 新建 attempt+1 的 job（同 slug，retryOf 指回）。
 */
export function retryJob({ home, project, assetId, reason = '', maxAttempts = 2 }) {
  const srcPath = projectFile(home, project, 'sources.json');
  const sources = readJson(srcPath);
  if (!sources) throw new FlowError('FLOW_ASSET_NOT_FOUND', `找不到 sources.json：${srcPath}`);
  const asset = (sources.assets || []).find((a) => a.id === assetId);
  if (!asset) throw new FlowError('FLOW_ASSET_NOT_FOUND', `sources.json 里没有 asset：${assetId}`);

  const doc = readJobsDoc(home, project);
  const orig = (doc.jobs || []).find((j) => j.jobId === asset.jobId);
  if (!orig) throw new FlowError('FLOW_ARGS', `flow-jobs.json 里找不到原 job：${asset.jobId}`);
  const attempt = Number(asset.attempt || 1) + 1;
  if (attempt > maxAttempts) {
    throw new FlowError('FLOW_ATTEMPTS_EXHAUSTED', `job ${orig.jobId} 已到 maxAttemptsPerJob=${maxAttempts}，不再重抽`);
  }
  // 若该 attempt 已存在（幂等）→ 直接返回
  const existing = (doc.jobs || []).find((j) => j.retryOf === orig.jobId && Number(j.attempt) === attempt);
  if (existing) return { job: existing, created: false, doc };

  const newJob = { ...orig, jobId: `${orig.jobId}~a${attempt}`, attempt, retryOf: orig.jobId, retryReason: reason || null, eligible: true, ineligibleReason: null, createdAt: isoNow() };
  doc.jobs.push(newJob);
  doc.updatedAt = isoNow();
  writeJson(projectFile(home, project, 'flow-jobs.json'), doc);
  return { job: newJob, created: true, doc };
}
