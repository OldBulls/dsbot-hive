/**
 * flow/plan — flow plan（G1）与 flow preflight 的纯本地逻辑（设计 R7 §3.3–§3.6 / §5.4 / A25–A31）
 */
import fs from 'node:fs';
import path from 'node:path';
import { digestOf, sha256Canonical } from './canonical.mjs';
import { FlowError } from './errors.mjs';
import { allocate as allocateChoices } from './allocate.mjs';
import { PRICING_VERSION } from './pricing.mjs';
import { monthlySpentForCycle, hasUnsettled, readLedger } from './ledger.mjs';
import { ageMinutes, dateStamp, idWithDate, isoNow, makeCycle, paths, readConfig, readJson, writeJson } from './store.mjs';
import { projectFile } from './store.mjs';

export function balanceSnapshotOf(balance) {
  return {
    capturedAt: balance.capturedAt,
    total: Number(balance.total),
    dailyRemaining: Number(balance.dailyRemaining),
    monthlyRemaining: Number(balance.monthlyRemaining),
    monthlyResetAt: balance.monthlyResetAt,
    planTier: balance.planTier || 'ultra',
  };
}

export function snapshotIdOf(snapshot) {
  return sha256Canonical(snapshot);
}

/** planDigest 只覆盖冻结 jobs（§3.6 / §5.4） */
export function planDigestPayload(plan) {
  return {
    pricingVersion: plan.pricingVersion,
    jobIds: plan.jobs.map((j) => j.jobId),
    totalEstimate: plan.totalEstimate,
    jobs: plan.jobs.map((j) => ({
      jobId: j.jobId,
      attempt: j.attempt,
      retryOf: j.retryOf ?? null,
      promptSha256: j.promptSha256,
      choice: j.choice,
      estimate: j.estimate,
      downgrades: j.downgrades,
      priority: j.priority,
      allow360p: j.allow360p,
      minDurationS: j.minDurationS,
      useMonthly: j.useMonthly,
      match: j.match,
      needClass: j.needClass,
      search: j.search,
    })),
  };
}

export function planDigestOf(plan) {
  return digestOf(planDigestPayload(plan));
}

/** 读/建 cycle：monthlyResetAt 变 → 新 cycleId（monthlySpent 自然归零，ledger 派生） */
export function ensureCycle(home, balance, config) {
  const p = paths(home).cycle;
  const cur = readJson(p);
  if (cur && cur.cycleEndAt === balance.monthlyResetAt) return cur;
  const fresh = makeCycle(balance.monthlyResetAt, Number(config.budget.monthlyBudgetCredits || 0));
  writeJson(p, fresh);
  return fresh;
}

function ledgerAnyCharge(home) {
  return readLedger(home).some((e) => e.kind === 'charge' && Number(e.credits) > 0);
}

export function cycleContext(home, cycle) {
  const ledger = readLedger(home);
  return {
    monthlySpent: monthlySpentForCycle(ledger, cycle.cycleId),
    hasPending: hasUnsettled(ledger),
    ledger,
  };
}

function needOfJob(job, defaultAspect) {
  return {
    durationS: Number(job.durationS),
    count: Number(job.count ?? 1),
    aspect: job.aspect || defaultAspect,
    allow360p: job.allow360p !== false,
    minDurationS: Number(job.minDurationS ?? 4),
  };
}

/**
 * 生成 flow-plan 对象（纯函数，不落盘）。
 * 返回 { plan, warnings }
 */
export function computePlan({ project, jobsDoc, config, balance, cycle, monthlySpent = 0, hasPending = false, now = new Date(), excludeKeys = null, smokeOnly = false }) {
  const planTier = balance.planTier || 'ultra';
  const eligible = (jobsDoc.jobs || []).filter((j) => j.eligible !== false && !j.ineligibleReason && !(excludeKeys && excludeKeys.has(`${j.jobId}#${j.attempt ?? 1}`)));
  const ordered = eligible
    .map((j, i) => ({ j, i }))
    .sort((a, b) => (a.j.priority === 'hero' ? 0 : 1) - (b.j.priority === 'hero' ? 0 : 1) || a.i - b.i)
    .map((x) => x.j);
  const maxJobs = Number(config.budget.maxJobsPerRun ?? 4);
  const take = ordered.slice(0, maxJobs);

  const entries = take.map((j) => ({
    jobId: j.jobId,
    need: needOfJob(j, jobsDoc.aspect),
    priority: j.priority || 'normal',
    useMonthly: j.useMonthly === true,
  }));
  const alloc = allocateChoices(entries, { config, cycle, monthlySpent, hasPending, balance, planTier, smokeOnly, smokeMaxCredits: Number(config.gates?.smokeMaxCredits ?? 3) });
  const allocBy = new Map(alloc.map((a) => [a.jobId, a]));

  const jobs = take.map((j) => {
    const a = allocBy.get(j.jobId);
    const chosen = a.decision === 'ok';
    return {
      jobId: j.jobId,
      attempt: j.attempt ?? 1,
      retryOf: j.retryOf ?? null,
      status: chosen ? 'awaiting_approval' : 'deferred',
      promptSha256: j.promptSha256,
      choice: chosen ? a.choice : null,
      estimate: chosen ? a.estimate : 0,
      funding: chosen ? a.funding : { daily: 0, monthly: 0 },
      downgrades: chosen ? a.downgrades : [],
      priority: j.priority || 'normal',
      allow360p: j.allow360p !== false,
      minDurationS: Number(j.minDurationS ?? 4),
      useMonthly: j.useMonthly === true,
      match: j.match ?? null,
      needClass: j.needClass ?? null,
      search: Array.isArray(j.search) ? j.search : [],
      decision: chosen ? 'ok' : 'deferred',
      reason: chosen ? null : a.reason,
      need: a.need || needOfJob(j, jobsDoc.aspect),
    };
  });

  const totalEstimate = jobs.reduce((s, j) => s + Number(j.estimate || 0), 0);
  const anyChosen = jobs.some((j) => j.decision === 'ok');
  const snapshot = balanceSnapshotOf(balance);

  const plan = {
    schemaVersion: 1,
    planId: idWithDate('fp', now),
    planDigest: null,
    snapshotId: snapshotIdOf(snapshot),
    createdAt: isoNow(now),
    project,
    pricingVersion: PRICING_VERSION,
    balanceSnapshot: snapshot,
    cycle: {
      cycleId: cycle.cycleId,
      cycleStartAt: cycle.cycleStartAt,
      cycleEndAt: cycle.cycleEndAt,
      monthlyBudgetCredits: Number(cycle.monthlyBudgetCredits || 0),
    },
    jobs,
    totalEstimate,
    verdict: anyChosen ? 'awaiting_approval' : 'deferred',
    uiReadout: null,
    liveBalance: null,
    warnings: [],
  };

  // 80% 月额警告
  const mBudget = Number(cycle.monthlyBudgetCredits || 0);
  if (mBudget > 0) {
    const plannedMonthly = jobs.reduce((s, j) => s + Number(j.funding?.monthly || 0), 0);
    if (monthlySpent + plannedMonthly >= 0.8 * mBudget) {
      plan.warnings.push({
        code: 'FLOW_MONTHLY_80PCT',
        message: `月额累计 ${monthlySpent + plannedMonthly}/${mBudget}（≥80%），请本人确认`,
      });
    }
  }

  plan.planDigest = planDigestOf(plan);
  return plan;
}

/** 写 plan 并返回（flow plan 命令） */
export function runFlowPlan({ home, project, now = new Date(), smoke = false }) {
  const config = readConfig(home);
  const jobsPath = projectFile(home, project, 'flow-jobs.json');
  if (!fs.existsSync(jobsPath)) throw new FlowError('FLOW_ARGS', `找不到 ${jobsPath}；先跑 flow jobs build --project ${project}`);
  const jobsDoc = JSON.parse(fs.readFileSync(jobsPath, 'utf8'));
  const balance = readJson(paths(home).balance);
  if (!balance) throw new FlowError('FLOW_BALANCE_STALE', '没有 balance.json → 先跑 flow doctor（只读）');
  const maxAge = Number(config.gates.balanceMaxAgeMinutes ?? 30);
  if (ageMinutes(balance.capturedAt, now) > maxAge) {
    throw new FlowError('FLOW_BALANCE_STALE', `balance.json 已过期（${Math.round(ageMinutes(balance.capturedAt, now))} 分钟 > ${maxAge}）→ 先跑 flow doctor`);
  }
  const cycle = ensureCycle(home, balance, config);
  const { monthlySpent, hasPending } = cycleContext(home, cycle);
  // 已有 sources 资产的 (jobId,attempt) 不再进新 plan（重抽 attempt 2 只排新 job）
  const src = readJson(projectFile(home, project, 'sources.json'));
  const excludeKeys = new Set(((src && src.assets) || []).map((a) => `${a.jobId}#${a.attempt ?? 1}`));
  const smokeOnly = smoke === true || (config.gates?.firstRunSmokeOnly === true && !ledgerAnyCharge(home));
  const plan = computePlan({ project, jobsDoc, config, balance, cycle, monthlySpent, hasPending, now, excludeKeys, smokeOnly });
  plan.smokeOnly = smokeOnly;
  writeJson(projectFile(home, project, 'flow-plan.json'), plan);
  return plan;
}
