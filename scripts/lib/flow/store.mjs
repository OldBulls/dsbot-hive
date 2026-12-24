/**
 * flow/store — _flow 目录、配置、读写、时间、锁（设计 R7 §5.1 / §4.8）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FlowError } from './errors.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** 默认 FLOW_HOME = <工作目录>/_flow（绝不写进只读技能目录） */
export function defaultFlowHome(cwd = process.cwd()) {
  if (process.env.FLOW_PROJECTS_ROOT) return path.join(path.resolve(process.env.FLOW_PROJECTS_ROOT), '_flow');
  return path.join(path.resolve(cwd), '_flow');
}

export function resolveFlowHome(override, cwd = process.cwd()) {
  if (override) return path.resolve(override);
  if (process.env.FLOW_HOME) return path.resolve(process.env.FLOW_HOME);
  return defaultFlowHome(cwd);
}

export function paths(home) {
  return {
    home,
    config: path.join(home, 'config.json'),
    ledger: path.join(home, 'ledger.jsonl'),
    balance: path.join(home, 'balance.json'),
    cycle: path.join(home, 'cycle.json'),
    capabilities: path.join(home, 'capabilities.json'),
    pricingObserved: path.join(home, 'pricing_observed.json'),
    approvals: path.join(home, 'approvals'),
    runs: path.join(home, 'runs'),
    evidence: path.join(home, 'evidence'),
    lock: path.join(home, '.lock'),
  };
}

export const DEFAULT_CONFIG = {
  schemaVersion: 1,
  enabled: true,
  defaults: {
    model: 'omni-1.2-flash',
    resolution: '720p',
    count: 1,
    aspect: '16:9',
    minDurationS: 4,
    allow360p: true,
  },
  budget: {
    monthlyAllow: false,
    monthlyBudgetCredits: 0,
    perRunMaxCredits: 50,
    maxJobsPerRun: 4,
    maxAttemptsPerJob: 2,
    maxFlowShotsPerProject: 3,
  },
  gates: {
    requireApproval: true,
    approvalTtlHours: 24,
    firstRunSmokeOnly: true,
    smokeMaxCredits: 3,
    balanceMaxAgeMinutes: 30,
  },
  ui: {
    maxWaitPerClipMs: 600000,
    allowedHosts: ['flow.google.com', 'labs.google', 'accounts.google.com', 'one.google.com'],
  },
};

function deepClone(v) {
  return JSON.parse(JSON.stringify(v));
}

/** 默认值 + 用户 config 深度合并（用户值优先） */
export function mergeConfig(user = {}) {
  const out = deepClone(DEFAULT_CONFIG);
  const walk = (dst, src) => {
    if (!src || typeof src !== 'object' || Array.isArray(src)) return dst;
    for (const k of Object.keys(src)) {
      if (src[k] && typeof src[k] === 'object' && !Array.isArray(src[k]) && dst[k] && typeof dst[k] === 'object' && !Array.isArray(dst[k])) {
        walk(dst[k], src[k]);
      } else if (src[k] !== undefined) {
        dst[k] = src[k];
      }
    }
    return dst;
  };
  walk(out, user);
  return out;
}

export function readConfig(home) {
  const p = paths(home).config;
  if (!fs.existsSync(p)) return mergeConfig({});
  return mergeConfig(JSON.parse(fs.readFileSync(p, 'utf8')));
}

export function ensureFlowHome(home) {
  const p = paths(home);
  for (const d of [home, p.approvals, p.runs, p.evidence]) fs.mkdirSync(d, { recursive: true });
  if (!fs.existsSync(p.config)) writeJson(p.config, DEFAULT_CONFIG);
  return p;
}

export function readJson(filePath, fallback = undefined) {
  if (!fs.existsSync(filePath)) return fallback;
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

export function writeJson(filePath, obj) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, filePath);
}

export function appendLine(filePath, line) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.appendFileSync(filePath, line.endsWith('\n') ? line : line + '\n', 'utf8');
}

// ---------- 时间（Asia/Shanghai，固定 +08:00） ----------
const TZ_OFFSET_MS = 8 * 3600 * 1000;

export function isoNow(date = new Date()) {
  const shifted = new Date(date.getTime() + TZ_OFFSET_MS);
  return shifted.toISOString().replace(/\.\d{3}Z$/, 'Z').replace('Z', '+08:00');
}

export function dateStamp(date = new Date()) {
  return isoNow(date).slice(0, 10).replace(/-/g, '');
}

export function todaySlug(date = new Date()) {
  return isoNow(date).slice(0, 10);
}

export function addHoursIso(iso, hours) {
  const t = Date.parse(iso);
  return isoNow(new Date(t + hours * 3600 * 1000));
}

export function isExpired(iso, now = new Date()) {
  const t = Date.parse(iso);
  return Number.isFinite(t) && now.getTime() > t;
}

export function ageMinutes(iso, now = new Date()) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return Infinity;
  return (now.getTime() - t) / 60000;
}

// ---------- 项目目录 ----------
export function assertProjectName(project) {
  if (!project || typeof project !== 'string') throw new FlowError('FLOW_ARGS', '需要 --project <项目目录名>');
  if (project !== path.basename(project) || project === '.' || project === '..' || /[\\/]/.test(project)) {
    throw new FlowError('FLOW_ARGS', `非法项目名：${project}`);
  }
  return project;
}

export function projectDir(home, project) {
  assertProjectName(project);
  const root = process.env.FLOW_PROJECTS_ROOT ? path.resolve(process.env.FLOW_PROJECTS_ROOT) : path.dirname(home);
  return path.join(root, project);
}

export function projectFlowDir(home, project) {
  return path.join(projectDir(home, project), 'flow');
}

export function projectFile(home, project, name) {
  return path.join(projectFlowDir(home, project), name);
}

// ---------- 文件锁（_flow/.lock） ----------
function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e && e.code === 'EPERM';
  }
}

export function readLock(home) {
  const p = paths(home).lock;
  if (!fs.existsSync(p)) return null;
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return { pid: null, corrupt: true };
  }
}

export function acquireLock(home, meta = {}) {
  const p = paths(home).lock;
  fs.mkdirSync(path.dirname(p), { recursive: true });
  if (fs.existsSync(p)) {
    const cur = readLock(home);
    if (cur && pidAlive(cur.pid)) {
      throw new FlowError('FLOW_BUSY', `已有活锁：pid=${cur.pid} runId=${cur.runId || '?'}（${cur.startedAt || ''}）`);
    }
    // 死锁：清掉再抢
    try { fs.unlinkSync(p); } catch { /* ignore */ }
  }
  const body = JSON.stringify({ pid: process.pid, startedAt: isoNow(), ...meta });
  try {
    fs.writeFileSync(p, body, { encoding: 'utf8', flag: 'wx' });
  } catch (e) {
    if (e.code === 'EEXIST') throw new FlowError('FLOW_BUSY', '抢锁失败：另一个 run 正在写 _flow/.lock');
    throw e;
  }
  return {
    path: p,
    release() {
      try {
        const cur = readLock(home);
        if (!cur || cur.pid === process.pid) fs.unlinkSync(p);
      } catch { /* ignore */ }
    },
  };
}

export function randomHex(n = 6) {
  const chars = '0123456789abcdef';
  let s = '';
  for (let i = 0; i < n; i += 1) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

export function idWithDate(prefix, date = new Date()) {
  return `${prefix}_${dateStamp(date)}_${randomHex(6)}`;
}

// ---------- cycle（账单周期） ----------
export function cycleIdOf(cycleEndAt) {
  return `cycle:${cycleEndAt}`;
}

/** 由 monthlyResetAt 回推一个周期起点（自然月回退，保持同一时刻） */
export function previousMonthIso(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const d = new Date(t);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, lastDay));
  return isoNow(d);
}

export function makeCycle(monthlyResetAt, monthlyBudgetCredits) {
  const cycleEndAt = monthlyResetAt;
  const cycleStartAt = previousMonthIso(monthlyResetAt);
  return {
    cycleId: cycleIdOf(cycleEndAt),
    cycleStartAt,
    cycleEndAt,
    monthlyBudgetCredits,
  };
}
