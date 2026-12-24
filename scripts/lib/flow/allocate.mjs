/**
 * flow/allocate — 预算分配（§3.3–§3.5 / §3.4 月额 M1–M6）
 * 纯函数：给定 jobs 的 need 与余额上下文 → 每个 job 的 choice / estimate / funding。
 */
import { ladder } from './pricing.mjs';

/**
 * @param jobs [{jobId, need:{durationS,count,aspect,allow360p,minDurationS}, priority, useMonthly}]
 * @param ctx  {config, cycle, monthlySpent, hasPending, balance, planTier}
 * @returns [{jobId, decision:'ok'|'deferred', reason, choice, estimate, funding, downgrades, need}]
 */
export function allocate(jobs, ctx) {
  const { config, cycle, monthlySpent = 0, hasPending = false, balance, planTier = 'ultra' } = ctx;
  const monthlyBudget = Number(cycle?.monthlyBudgetCredits || 0);
  const monthlyAllow = config.budget.monthlyAllow === true && monthlyBudget > 0;
  const dailyCap = Number(config.budget.perRunMaxCredits ?? 50);

  let dailyLeft = Math.min(Number(balance.dailyRemaining || 0), dailyCap);
  const monthlyBudgetLeft = Math.max(0, monthlyBudget - monthlySpent);
  let monthlyLeft = monthlyAllow && !hasPending ? Math.min(Number(balance.monthlyRemaining || 0), monthlyBudgetLeft) : 0;
  if (ctx.smokeOnly) {
    // 首跑冒烟：本机第一次成功生成只允许 Omni 360p 3s ×1 = 3 积分（§3.6）
    dailyLeft = Math.min(dailyLeft, Number(ctx.smokeMaxCredits ?? 3));
    monthlyLeft = 0;
  }

  const out = [];
  for (const job of jobs) {
    const need = job.need;
    const deferred = (reason) => out.push({
      jobId: job.jobId, decision: 'deferred', reason,
      choice: null, estimate: 0, funding: { daily: 0, monthly: 0 }, downgrades: [], need,
    });
    const ok = (r, funding) => out.push({
      jobId: job.jobId, decision: 'ok', reason: null,
      choice: r.choice, estimate: r.estimate, funding, downgrades: r.downgrades, need,
    });

    // 用户点名月额：跳过第 1 轮，直接月额轮；不满足 → deferred，不回落 daily
    if (job.useMonthly === true) {
      if (!monthlyAllow) { deferred('FLOW_MONTHLY_NOT_AUTHORIZED'); continue; }
      if (monthlyLeft <= 0) {
        deferred(monthlyBudgetLeft <= 0 ? 'FLOW_MONTHLY_BUDGET_EXHAUSTED' : 'FLOW_CREDITS_INSUFFICIENT');
        continue;
      }
      const r = ladder(need, monthlyLeft, { planTier });
      if (!r) { deferred('FLOW_CREDITS_INSUFFICIENT'); continue; }
      monthlyLeft -= r.estimate;
      ok(r, { daily: 0, monthly: r.estimate });
      continue;
    }

    // 第 1 轮：只花每日
    let r = ladder(need, dailyLeft, { planTier });
    if (r) {
      dailyLeft -= r.estimate;
      ok(r, { daily: r.estimate, monthly: 0 });
      continue;
    }

    // 第 2 轮：仅第 1 轮失败，且 M1–M6（M3: hero 或 useMonthly；这里只可能是 hero）
    if (monthlyAllow && !hasPending && job.priority === 'hero' && monthlyLeft > 0) {
      const budget = dailyLeft + monthlyLeft;
      r = ladder(need, budget, { planTier });
      if (r) {
        const d = Math.min(r.estimate, dailyLeft);
        const m = r.estimate - d;
        dailyLeft -= d;
        monthlyLeft -= m;
        ok(r, { daily: d, monthly: m });
        continue;
      }
    }

    if (monthlyAllow && monthlyBudgetLeft <= 0) deferred('FLOW_MONTHLY_BUDGET_EXHAUSTED');
    else deferred('FLOW_CREDITS_INSUFFICIENT');
  }
  return out;
}
