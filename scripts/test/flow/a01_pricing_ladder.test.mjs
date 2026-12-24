import test from 'node:test';
import assert from 'node:assert/strict';
import { omniCost, veoCost, estimateCost, ladder, PRICING_VERSION, QUICK_TABLE } from '../../lib/flow/pricing.mjs';

// 设计 R7 §2.3 表（13 行 × 4 列）
const ROWS = [
  [3, 9, 36, 3, 12], [4, 12, 48, 4, 16], [5, 15, 60, 5, 20], [6, 18, 72, 6, 24],
  [7, 21, 84, 7, 28], [8, 24, 96, 8, 32], [9, 27, 108, 9, 36], [10, 30, 120, 10, 40],
  [11, 36, 144, 12, 48], [12, 42, 168, 14, 56], [13, 48, 192, 16, 64], [14, 54, 216, 18, 72],
  [15, 60, 240, 20, 80],
];

test('A1 价格表 13 行 × 4 列逐项相等', () => {
  for (const [d, a, b, c, e] of ROWS) {
    assert.equal(omniCost(d, '720p', 1), a, `720p ${d}s x1`);
    assert.equal(omniCost(d, '720p', 4), b, `720p ${d}s x4`);
    assert.equal(omniCost(d, '360p', 1), c, `360p ${d}s x1`);
    assert.equal(omniCost(d, '360p', 4), e, `360p ${d}s x4`);
  }
});

test('A1 Veo ×1..×4 与探针读数一致', () => {
  assert.deepEqual([1, 2, 3, 4].map((n) => veoCost(n, 'ultra')), [5, 10, 15, 20]);
  assert.equal(veoCost(1, 'other'), 10);
});

test('A1 边界 d=10/11/15/3 + 探针交叉核对', () => {
  assert.equal(omniCost(10, '720p', 1), 30);
  assert.equal(omniCost(11, '720p', 1), 36);
  assert.equal(omniCost(15, '720p', 1), 60);
  assert.equal(omniCost(3, '360p', 1), 3);
  assert.equal(QUICK_TABLE.omni720p8s_x4, 96);
  assert.equal(QUICK_TABLE.omni360p8s_x4, 32);
  assert.equal(QUICK_TABLE.omni720p15s_x4, 240);
  assert.equal(QUICK_TABLE.omni720p11s_x1, 36);
  assert.equal(QUICK_TABLE.omni720p12s_x1, 42);
  assert.equal(QUICK_TABLE.veo8s_x1, 5);
  assert.equal(QUICK_TABLE.veo8s_x2, 10);
  assert.equal(QUICK_TABLE.veo8s_x4, 20);
  assert.equal(PRICING_VERSION, 'flow-price-2026-12-24');
});

test('A1 非法 choice 抛错', () => {
  assert.throws(() => estimateCost({ model: 'omni-1.2-flash', resolution: '1080p', durationS: 8, count: 1, aspect: '16:9' }));
  assert.throws(() => omniCost(2, '720p', 1));
  assert.throws(() => omniCost(8, '720p', 5));
});

const need = (o = {}) => ({ durationS: 8, count: 1, aspect: '16:9', allow360p: true, minDurationS: 4, ...o });

test('A2 算例一（8s ×1）逐项', () => {
  assert.deepEqual(ladder(need(), 24).choice, { model: 'omni-1.2-flash', resolution: '720p', durationS: 8, count: 1, aspect: '16:9' });
  assert.equal(ladder(need(), 24).estimate, 24);
  assert.deepEqual(ladder(need(), 24).downgrades, []);
  assert.deepEqual(ladder(need(), 12).choice.resolution, '360p');
  assert.equal(ladder(need(), 12).estimate, 8);
  assert.deepEqual(ladder(need(), 12).downgrades, ['resolution']);
  assert.equal(ladder(need(), 5).choice.durationS, 5);
  assert.equal(ladder(need(), 5).estimate, 5);
  assert.equal(ladder(need(), 4).choice.durationS, 4);
  assert.equal(ladder(need(), 3), null);
  // §3.2 / §3.3 步 4：Veo 取 ≤D 且 ≥M 的最大合法时长（4/6/8）→ D=8 → 8s；
  // （§3.3 算例一表里这一格写 4s，与规则冲突，按规则取 8s，报告已注明）
  const v = ladder(need({ allow360p: false }), 5);
  assert.equal(v.choice.model, 'veo-3.1-lite');
  assert.equal(v.choice.durationS, 8);
  assert.equal(v.estimate, 5);
  const v4 = ladder(need({ allow360p: false, durationS: 4 }), 5);
  assert.equal(v4.choice.model, 'veo-3.1-lite');
  assert.equal(v4.choice.durationS, 4);
  const d12 = ladder(need({ allow360p: false }), 12);
  assert.equal(d12.choice.model, 'omni-1.2-flash');
  assert.equal(d12.choice.durationS, 4);
  assert.deepEqual(d12.downgrades, ['duration']);
});

test('A2 算例二（8s ×4）逐项', () => {
  const n4 = need({ count: 4 });
  assert.equal(ladder(n4, 96).estimate, 96);
  assert.equal(ladder(n4, 96).choice.count, 4);
  assert.equal(ladder(n4, 90).estimate, 32);
  assert.equal(ladder(n4, 90).choice.resolution, '360p');
  assert.equal(ladder(n4, 90).choice.count, 4);
  assert.equal(ladder(n4, 20).choice.durationS, 5);
  assert.equal(ladder(n4, 20).choice.count, 4);
  assert.equal(ladder(n4, 8).choice.count, 2);
  assert.equal(ladder(n4, 8).choice.durationS, 4);
  assert.equal(ladder(n4, 4).choice.count, 1);
  assert.equal(ladder(n4, 4).choice.durationS, 4);
  assert.equal(ladder(n4, 3), null);
});

test('A2 时长边界：D=12、budget=12 → 360p 11s（不封顶 10s）', () => {
  const r = ladder(need({ durationS: 12 }), 12);
  assert.equal(r.choice.resolution, '360p');
  assert.equal(r.choice.durationS, 11);
  assert.equal(r.estimate, 12);
  assert.deepEqual(r.downgrades, ['resolution', 'duration']);
});

test('A2 allow360p 缺省：hero → false（jobs build 层），ladder 缺省 true', () => {
  const r = ladder({ durationS: 8, count: 1, aspect: '16:9', minDurationS: 4 }, 12);
  assert.equal(r.choice.resolution, '360p');
});

test('A2 不足 → null（不硬选贵的 Veo）', () => {
  assert.equal(ladder(need({ durationS: 4 }), 3), null);
  assert.equal(ladder(need({ durationS: 4, allow360p: false }), 4), null);
});
