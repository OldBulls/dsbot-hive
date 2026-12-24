/**
 * flow/approval — approval.json 生命周期（active → in_progress → consumed / void）
 * 设计 R7 §3.6 / §5.5 / A5 / A28
 */
import fs from 'node:fs';
import path from 'node:path';
import { FlowError } from './errors.mjs';
import { addHoursIso, idWithDate, isoNow, paths, readJson, writeJson } from './store.mjs';
import { readLedger, hasAnyCharge } from './ledger.mjs';

export function approvalsDir(home) {
  return paths(home).approvals;
}

export function readApproval(home, approvalId) {
  if (!approvalId) return null;
  const p = path.join(approvalsDir(home), `${approvalId}.json`);
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

export function writeApproval(home, approval) {
  writeJson(path.join(approvalsDir(home), `${approval.approvalId}.json`), approval);
  return approval;
}

export function listApprovals(home) {
  const dir = approvalsDir(home);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
}

/** 最近一个用于该 plan 的有效 approval（active 优先，其次 in_progress） */
export function findApprovalForPlan(home, planId) {
  const all = listApprovals(home).filter((a) => a.planId === planId);
  const active = all.filter((a) => a.state === 'active').sort((a, b) => String(b.approvedAt).localeCompare(String(a.approvedAt)));
  if (active.length) return active[0];
  const inprog = all.filter((a) => a.state === 'in_progress');
  if (inprog.length) return inprog[0];
  return null;
}

/**
 * flow approve：写 approval（绑 planDigest + snapshotId + startingBalance + maxCredits + allowMonthly）
 */
export function createApproval({ home, plan, maxCredits, by = 'user', allowMonthly = false, ttlHours = null, config, now = new Date() }) {
  if (!plan || plan.verdict !== 'awaiting_approval' || !plan.jobs.some((j) => j.decision === 'ok')) {
    throw new FlowError('FLOW_CREDITS_INSUFFICIENT', 'plan 没有可负担的 job（verdict 不是 awaiting_approval），不能 approve');
  }
  const ttl = Number(ttlHours ?? config.gates.approvalTtlHours ?? 24);
  const cycleBudget = Number(plan.cycle?.monthlyBudgetCredits || 0);
  const cap = Number(config.budget.perRunMaxCredits ?? 50) + (allowMonthly ? cycleBudget : 0);
  const mc = Number(maxCredits);
  if (!Number.isFinite(mc) || mc <= 0) throw new FlowError('FLOW_ARGS', '--max-credits 必须是正整数');
  if (mc > cap) {
    throw new FlowError('FLOW_APPROVAL_OVER_CAP', `approval.maxCredits=${mc} > 上限 ${cap}（perRunMaxCredits + ${allowMonthly ? 'cycle.json.monthlyBudgetCredits' : '0'}）`);
  }
  if (config.gates?.firstRunSmokeOnly === true) {
    if (!hasAnyCharge(readLedger(home)) && mc > Number(config.gates.smokeMaxCredits ?? 3)) {
      throw new FlowError('FLOW_FIRST_RUN_SMOKE_ONLY', `首次成功生成只允许 Omni 360p 3s ×1 = ${config.gates.smokeMaxCredits ?? 3} 积分冒烟（maxCredits=${mc}）`);
    }
  }
  if (plan.smokeOnly === true && mc > Number(config.gates.smokeMaxCredits ?? 3)) {
    throw new FlowError('FLOW_FIRST_RUN_SMOKE_ONLY', `该 plan 为冒烟验证：只允许 Omni 360p 3s ×1 = ${config.gates.smokeMaxCredits ?? 3} 积分（maxCredits=${mc}）`);
  }
  if (allowMonthly && config.budget.monthlyAllow !== true) {
    throw new FlowError('FLOW_MONTHLY_NOT_AUTHORIZED', 'config.budget.monthlyAllow=false，不能开 allowMonthly');
  }

  const approvedAt = isoNow(now);
  const approval = {
    approvalId: idWithDate('fa', now),
    project: plan.project,
    planId: plan.planId,
    planDigest: plan.planDigest,
    snapshotId: plan.snapshotId,
    startingBalance: {
      total: Number(plan.balanceSnapshot.total),
      dailyRemaining: Number(plan.balanceSnapshot.dailyRemaining),
      monthlyRemaining: Number(plan.balanceSnapshot.monthlyRemaining),
    },
    approvedBy: by,
    approvedAt,
    expiresAt: addHoursIso(approvedAt, ttl),
    maxCredits: mc,
    allowMonthly: allowMonthly === true,
    jobIds: plan.jobs.filter((j) => j.decision === 'ok').map((j) => j.jobId),
    state: 'active',
    runId: null,
    startedAt: null,
    consumedAt: null,
    consumedRunId: null,
    spentCredits: 0,
  };

  // 同 plan 旧 active → void
  for (const old of listApprovals(home)) {
    if (old.planId === plan.planId && old.state === 'active' && old.approvalId !== approval.approvalId) {
      old.state = 'void';
      old.voidedAt = approvedAt;
      old.voidedBy = approval.approvalId;
      writeApproval(home, old);
    }
  }
  writeApproval(home, approval);
  return approval;
}

export function markInProgress(home, approval, runId, now = new Date()) {
  approval.state = 'in_progress';
  approval.runId = runId;
  approval.startedAt = isoNow(now);
  writeApproval(home, approval);
  return approval;
}

export function markConsumed(home, approval, runId, now = new Date()) {
  approval.state = 'consumed';
  approval.consumedAt = isoNow(now);
  approval.consumedRunId = runId;
  writeApproval(home, approval);
  return approval;
}

export function voidApproval(home, approval, now = new Date()) {
  approval.state = 'void';
  approval.voidedAt = isoNow(now);
  writeApproval(home, approval);
  return approval;
}
