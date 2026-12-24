/**
 * flow/pricing — Google Flow 价格表 + 降档阶梯（设计 R7 §2.3 / §3.3 / §7 A1–A2）
 * 纯本地、零依赖。Ultra 价格表仅做本地预估；最终以 UI "Generating will use N credits" 为准。
 */

export const PRICING_VERSION = 'flow-price-2026-12-24';

export const MODEL_OMNI = 'omni-1.2-flash';
export const MODEL_VEO = 'veo-3.1-lite';

export const MODELS = {
  [MODEL_OMNI]: {
    id: MODEL_OMNI,
    label: 'Omni 1.2 Flash',
    token: 'omni12flash',
    resolutions: ['360p', '720p'],
    durations: Array.from({ length: 13 }, (_, i) => i + 3), // 3..15
    minDurationS: 3,
    maxDurationS: 15,
  },
  [MODEL_VEO]: {
    id: MODEL_VEO,
    label: 'Veo 3.1 - Lite',
    token: 'veo31lite',
    resolutions: ['720p'],
    durations: [4, 6, 8],
    minDurationS: 4,
    maxDurationS: 8,
  },
};

export const ASPECTS = ['16:9', '9:16'];
export const PRIORITIES = ['hero', 'normal'];

export function modelLabel(model) {
  return MODELS[model]?.label ?? model;
}

/** Omni 1.2 Flash：min(d,10)*base + max(0,d-10)*base*2，再 ×count */
export function omniCost(durationS, resolution = '720p', count = 1) {
  const d = Number(durationS);
  const n = Number(count);
  if (!Number.isFinite(d) || d < 3 || d > 15) throw new Error(`Omni durationS 越界：${durationS}`);
  if (resolution !== '360p' && resolution !== '720p') throw new Error(`Omni resolution 非法：${resolution}`);
  if (!Number.isInteger(n) || n < 1 || n > 4) throw new Error(`count 非法：${count}`);
  const base = resolution === '720p' ? 3 : 1;
  const raw = Math.min(d, 10) * base + Math.max(0, d - 10) * base * 2;
  return raw * n;
}

/** Veo 3.1 - Lite：按条计价（4/6/8s 同价），Ultra 5/条，其他 10/条 */
export function veoCost(count = 1, planTier = 'ultra') {
  const n = Number(count);
  if (!Number.isInteger(n) || n < 1 || n > 4) throw new Error(`count 非法：${count}`);
  return (planTier === 'ultra' ? 5 : 10) * n;
}

export function isValidChoice(choice) {
  if (!choice || typeof choice !== 'object') return false;
  const m = MODELS[choice.model];
  if (!m) return false;
  if (!m.resolutions.includes(choice.resolution)) return false;
  if (!m.durations.includes(Number(choice.durationS))) return false;
  if (!Number.isInteger(choice.count) || choice.count < 1 || choice.count > 4) return false;
  if (!ASPECTS.includes(choice.aspect)) return false;
  return true;
}

export function estimateCost(choice, { planTier = 'ultra' } = {}) {
  if (!isValidChoice(choice)) throw new Error(`非法 choice：${JSON.stringify(choice)}`);
  if (choice.model === MODEL_OMNI) return omniCost(choice.durationS, choice.resolution, choice.count);
  return veoCost(choice.count, planTier);
}

export function costOf(model, resolution, durationS, count = 1, planTier = 'ultra') {
  if (model === MODEL_OMNI) return omniCost(durationS, resolution, count);
  if (model === MODEL_VEO) return veoCost(count, planTier);
  throw new Error(`未知模型：${model}`);
}

/** 在 [minDurationS, maxDurationS] 找该 model/res/count 能负担的最大整数秒（找不到 → null） */
export function maxAffordableDuration({ model, resolution, count, minDurationS, maxDurationS, budget, planTier = 'ultra' }) {
  if (model === MODEL_VEO) {
    const legal = MODELS[MODEL_VEO].durations.filter((d) => d >= minDurationS && d <= maxDurationS).sort((a, b) => b - a);
    for (const d of legal) {
      if (veoCost(count, planTier) <= budget) return d;
    }
    return null;
  }
  for (let d = Math.floor(maxDurationS); d >= minDurationS; d -= 1) {
    if (omniCost(d, resolution, count) <= budget) return d;
  }
  return null;
}

function downgradesFor(need, choice) {
  const out = [];
  if (choice.model === MODEL_OMNI && choice.resolution === '360p' && need.resolutionDefault !== '360p') out.push('resolution');
  if (Number(choice.durationS) < Number(need.durationS)) out.push('duration');
  if (Number(choice.count) < Number(need.count ?? 1)) out.push('count');
  if (choice.model !== MODEL_OMNI) out.push('model');
  return out;
}

/**
 * 降档阶梯（§3.3）：分辨率 → 时长 → 条数 → 模型。
 * need: {durationS, count, aspect, allow360p, minDurationS, priority, useMonthly}
 * budget: 可用积分（已按 funding 轮次算好）
 * 返回 { choice, estimate, downgrades } | null
 */
export function ladder(need, budget, { planTier = 'ultra' } = {}) {
  const D = Number(need.durationS);
  const N = Number(need.count ?? 1);
  const M = Number(need.minDurationS ?? 4);
  const aspect = need.aspect;
  const allow360p = need.allow360p !== false;
  const n = { ...need, count: N };

  const tryChoice = (model, resolution, durationS, count) => {
    const choice = { model, resolution, durationS, count, aspect };
    const estimate = estimateCost(choice, { planTier });
    if (estimate <= budget) {
      return { choice, estimate, downgrades: downgradesFor(n, choice) };
    }
    return null;
  };

  // 0. 基准：Omni 720p, D, N
  let r = tryChoice(MODEL_OMNI, '720p', D, N);
  if (r) return r;

  // 1. 分辨率：Omni 360p, D, N（仅 allow360p）
  if (allow360p) {
    r = tryChoice(MODEL_OMNI, '360p', D, N);
    if (r) return r;
  }

  // 2. 时长：当前 res/count 下，在 [M, D] 取最大可负担整数秒
  const res = allow360p ? '360p' : '720p';
  let d = maxAffordableDuration({ model: MODEL_OMNI, resolution: res, count: N, minDurationS: M, maxDurationS: D, budget, planTier });
  if (d != null) return tryChoice(MODEL_OMNI, res, d, N);

  // 3. 条数：count 逐档降 (N-1 → 1)，每降一档在 [M, D] 重取最大可负担时长
  for (let c = N - 1; c >= 1; c -= 1) {
    d = maxAffordableDuration({ model: MODEL_OMNI, resolution: res, count: c, minDurationS: M, maxDurationS: D, budget, planTier });
    if (d != null) return tryChoice(MODEL_OMNI, res, d, c);
  }

  // 4. 模型：Veo 3.1 Lite 720p，≤D 且 ≥M 的最大合法时长（4/6/8，兜底 4），count 1
  const veoDur = maxAffordableDuration({ model: MODEL_VEO, resolution: '720p', count: 1, minDurationS: Math.max(M, 4), maxDurationS: D, budget, planTier });
  if (veoDur != null) return tryChoice(MODEL_VEO, '720p', veoDur, 1);

  // 5. 仍不够
  return null;
}

/** 每日 50 能买什么 / 常用速查（报告与测试用） */
export const QUICK_TABLE = {
  omni720p8s_x1: omniCost(8, '720p', 1),
  omni720p8s_x4: omniCost(8, '720p', 4),
  omni360p8s_x4: omniCost(8, '360p', 4),
  omni720p15s_x4: omniCost(15, '720p', 4),
  omni720p11s_x1: omniCost(11, '720p', 1),
  omni720p12s_x1: omniCost(12, '720p', 1),
  veo8s_x1: veoCost(1, 'ultra'),
  veo8s_x2: veoCost(2, 'ultra'),
  veo8s_x4: veoCost(4, 'ultra'),
};
