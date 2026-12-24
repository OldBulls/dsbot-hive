/**
 * flow/preflight — flow preflight 的纯本地四支判定（设计 R7 §3.6 / §5.4 / A25 / A30）
 *
 * 四支（approve 后）：
 *   ① live.total < startingBalance.total − spentCredits → FLOW_BALANCE_DRIFT
 *   ② choice / estimate 变 → 回 G1 重出 plan → 旧 approval 失效（FLOW_APPROVAL_EXPIRED）
 *   ③ 仅 funding 变（total 不减少）→ digest 不变、snapshotId 不变、旧 approval 仍有效；
 *      funding.monthly>0 ⇒ approval.allowMonthly（否则 FLOW_MONTHLY_NOT_AUTHORIZED）
 *   ④ 都没变 → 继续
 *
 * approve 前：可更新 balanceSnapshot / snapshotId（同一次 live 读数），重算 digest。
 */
import { allocate } from './allocate.mjs';
import { balanceSnapshotOf, planDigestOf, snapshotIdOf } from './plan.mjs';
import { isoNow } from './store.mjs';

function sameJson(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

export function liveBalanceOf(live) {
  return {
    capturedAt: live.capturedAt,
    total: Number(live.total),
    dailyRemaining: Number(live.dailyRemaining),
    monthlyRemaining: Number(live.monthlyRemaining),
    monthlyResetAt: live.monthlyResetAt,
    planTier: live.planTier || 'ultra',
  };
}

/**
 * @returns {{plan, error?:string, message?:string, warnings?:string[]}}
 */
export function applyPreflight({ plan, live, uiReadout, config, cycle, monthlySpent = 0, hasPending = false, approval = null, now = new Date(), smokeOnly = false }) {
  const p = JSON.parse(JSON.stringify(plan));
  const liveBal = liveBalanceOf({ ...live, capturedAt: live.capturedAt || isoNow(now) });
  p.liveBalance = liveBal;
  p.uiReadout = uiReadout;
  const warnings = [];

  // 1) UI 报价与估算逐 job 比对（不等 → 不写 digest 改动，直接停）
  const items = Array.isArray(uiReadout?.items) ? uiReadout.items : [];
  for (const j of p.jobs) {
    if (j.decision !== 'ok') continue;
    const it = items.find((x) => x.jobId === j.jobId);
    if (!it || Number(it.credits) !== Number(j.estimate)) {
      return { plan: p, error: 'FLOW_PRICE_MISMATCH', message: `UI 报价与估算不一致：${j.jobId} estimate=${j.estimate} ui=${it ? it.credits : 'missing'}` };
    }
  }
  if (items.some((it) => it.matchesEstimate === false)) {
    return { plan: p, error: 'FLOW_PRICE_MISMATCH', message: 'uiReadout.items 中有 matchesEstimate=false 的项' };
  }

  const approvalActive = approval && (approval.state === 'active' || approval.state === 'in_progress');
  const entries = p.jobs.map((j) => ({ jobId: j.jobId, need: j.need, priority: j.priority, useMonthly: j.useMonthly }));
  const alloc = allocate(entries, { config, cycle, monthlySpent, hasPending, balance: liveBal, planTier: liveBal.planTier || 'ultra', smokeOnly, smokeMaxCredits: Number(config.gates?.smokeMaxCredits ?? 3) });
  const allocBy = new Map(alloc.map((a) => [a.jobId, a]));

  if (approvalActive) {
    // ① 余额减少（外部扣费）→ DRIFT（仅 approve 后比较）
    if (Number(liveBal.total) < Number(approval.startingBalance.total) - Number(approval.spentCredits || 0)) {
      return {
        plan: p,
        error: 'FLOW_BALANCE_DRIFT',
        message: `live.total ${liveBal.total} < starting ${approval.startingBalance.total} − spent ${approval.spentCredits || 0}`,
      };
    }
    // ② choice / estimate 是否变
    let changed = false;
    for (const j of p.jobs) {
      const a = allocBy.get(j.jobId);
      if (!a) continue;
      if ((j.decision === 'ok') !== (a.decision === 'ok')) changed = true;
      if (!sameJson(j.choice, a.choice)) changed = true;
      if (Number(j.estimate) !== Number(a.estimate)) changed = true;
    }
    if (changed) {
      p.verdict = 'needs_replan';
      return { plan: p, error: 'FLOW_APPROVAL_EXPIRED', message: 'live 余额重算后 choice/estimate 变了 → 回 G1 重出 plan，旧 approval 失效' };
    }
    // ③ 仅 funding 变（total 不减少）→ 更新 funding，digest/snapshotId 不变
    for (const j of p.jobs) {
      const a = allocBy.get(j.jobId);
      if (!a || a.decision !== 'ok') continue;
      if (!sameJson(j.funding, a.funding)) {
        j.funding = a.funding;
        warnings.push(`funding 变了（${j.jobId}）：daily ${j.funding.daily} / monthly ${j.funding.monthly}`);
      }
      if (Number(j.funding.monthly) > 0 && approval.allowMonthly !== true) {
        return { plan: p, error: 'FLOW_MONTHLY_NOT_AUTHORIZED', message: `${j.jobId} 的 funding.monthly=${j.funding.monthly} 但 approval.allowMonthly=false` };
      }
    }
    return { plan: p, warnings };
  }

  // ---- approve 前：用同一次 live 读数写 balanceSnapshot（重算 snapshotId）+ liveBalance + uiReadout ----
  p.balanceSnapshot = balanceSnapshotOf(liveBal);
  p.snapshotId = snapshotIdOf(p.balanceSnapshot);
  for (const j of p.jobs) {
    const a = allocBy.get(j.jobId);
    if (!a) continue;
    j.choice = a.choice;
    j.estimate = a.estimate;
    j.funding = a.funding;
    j.downgrades = a.downgrades;
    j.decision = a.decision;
    j.reason = a.reason || null;
    if (j.status === 'awaiting_approval' || j.status === 'deferred') {
      j.status = a.decision === 'ok' ? 'awaiting_approval' : 'deferred';
    }
  }
  p.totalEstimate = p.jobs.reduce((s, j) => s + Number(j.estimate || 0), 0);
  p.verdict = p.jobs.some((j) => j.decision === 'ok') ? 'awaiting_approval' : 'deferred';
  p.planDigest = planDigestOf(p);

  if (p.verdict === 'deferred') {
    return { plan: p, error: 'FLOW_CREDITS_INSUFFICIENT', message: '按 live 余额重跑阶梯后没有任何 job 可负担 → flow_deferred' };
  }
  return { plan: p, warnings };
}
