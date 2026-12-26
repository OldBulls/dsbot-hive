// SPDX-License-Identifier: MIT | Copyright (c) 2026 OldBulls
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BLIND_SLOT_REVEAL_MATRIX_META,
  computeBlindSlotMatrixState,
  computeBlindSlotRevealMatrixState,
  renderBlindSlotMatrixMarkup,
  renderBlindSlotRevealMatrixMarkup,
} from '../blind-slot-reveal-matrix.mjs';
import {
  STRIKE_TO_RULEBOOK_LEDGER_META,
  computeStrikeRulebookState,
  computeStrikeToRulebookLedgerState,
  renderStrikeRulebookMarkup,
  renderStrikeToRulebookLedgerMarkup,
} from '../strike-to-rulebook-ledger.mjs';
import {
  WALLCLOCK_MILESTONE_SPRINT_META,
  computeWallclockSprintState,
  computeWallclockMilestoneSprintState,
  renderWallclockSprintMarkup,
  renderWallclockMilestoneSprintMarkup,
} from '../wallclock-milestone-sprint.mjs';
import {
  DETOUR_VS_DIRECT_PATH_STAGE_META,
  bezierPoint,
  computeDetourDirectState,
  computeDetourVsDirectPathStageState,
  renderDetourDirectMarkup,
  renderDetourVsDirectPathStageMarkup,
} from '../detour-vs-direct-path-stage.mjs';
import {
  SYNCED_EXCERPT_METRIC_PLAQUE_META,
  computeSyncedExcerptState,
  computeSyncedExcerptMetricPlaqueState,
  renderSyncedExcerptMarkup,
  renderSyncedExcerptMetricPlaqueMarkup,
} from '../synced-excerpt-metric-plaque.mjs';
import {
  PRIMITIVES_V2190_REGISTRY, PRIMITIVES_REGISTRY,
  bindRemotionPrimitives,
  createRemotionPrimitiveComponent,
  mountHyperFramesPrimitive,
} from '../remotion-adapter.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PRIMITIVES_DIR = path.resolve(__dirname, '..');

const STAGE_EXPECTED_SHA256 = 'd24c726c429487c5fe49868007af976c2cba8c761e2a52ac348b98821cbc319d';
const ALL_SKINS = ['clean-product-glass', 'obsidian-terminal', 'alert-ledger', 'warm-editorial'];

const FIXTURES = {
  blind: {
    orientation: '16:9',
    skinId: 'obsidian-terminal',
    headerTitle: '自动化出片四项视觉门禁',
    headerSub: 'VISUAL QUALITY GATES',
    revealBlurPx: 12,
    revealDurationFrames: 10,
    slots: [
      {
        num: '01',
        dimension: '字数密度',
        subLabel: 'COPY LIMIT',
        revealAtSec: 0.6,
        specimenKind: 'metric_pair',
        specimenPayload: { primary: '2–6 字', secondary: '严禁顶标复读字幕' },
        verdictPill: '单屏只亮核心词',
      },
      {
        num: '02',
        dimension: '色彩配额',
        subLabel: 'PALETTE',
        revealAtSec: 1.8,
        specimenKind: 'palette_bars',
        specimenPayload: { primary: '单强调色', values: [48, 52, 56, 92, 60] },
        verdictPill: '主色仅给焦点项',
      },
      {
        num: '03',
        dimension: '安全边界',
        subLabel: 'SAFE ZONE',
        revealAtSec: 3.0,
        specimenKind: 'badge_contrast',
        specimenPayload: { primary: '808 px', secondary: '竖屏两侧各留 116px' },
        verdictPill: '全面屏零裁字',
      },
      {
        num: '04',
        dimension: '过渡语法',
        subLabel: 'TRANSITION',
        revealAtSec: 4.2,
        specimenKind: 'spark_trend',
        specimenPayload: { primary: '10 帧渐清', values: [18, 35, 42, 68, 88] },
        verdictPill: '模糊显影零弹跳',
      },
    ],
  },
  strike: {
    orientation: '16:9',
    skinId: 'clean-product-glass',
    antiPatterns: [
      {
        num: '01',
        badPractice: '每句旁白频繁切换全屏底色',
        strikeAtSec: 0.6,
        mappedRuleKey: '同段锁定舞台',
        mappedRuleDesc: '20 秒内保持同一底板仅演进局部状态',
      },
      {
        num: '02',
        badPractice: '手绘虚假按钮与无出处统计图',
        strikeAtSec: 1.6,
        mappedRuleKey: '真源证据准入',
        mappedRuleDesc: '仅允许接入 2x 脱敏实机截图与可核查数据',
      },
      {
        num: '03',
        badPractice: '顶部大字逐字照抄底部字幕',
        strikeAtSec: 2.6,
        mappedRuleKey: '零复读信息层',
        mappedRuleDesc: '舞台主区最多点亮一个 6 字内核心词',
      },
    ],
    dockToRulebookAtSec: 3.4,
    rulebookTitle: '团队自动化交付门禁清单',
    baselineRules: [
      { ruleKey: '母带响度保护', ruleDesc: '统一归一至 -16 LUFS · 真峰值 ≤ -2 dBTP' },
    ],
    baseRuleCount: 38,
  },
  wallclock: {
    orientation: '16:9',
    skinId: 'obsidian-terminal',
    contextStatusTag: '夜间定时流水线 · 零人工干预',
    milestones: [
      { clockHHMM: '23:30', label: '触发任务', actorTag: '人工', artifactIcon: 'doc', cueSec: 0.3 },
      { clockHHMM: '23:44', label: '语料清洗', actorTag: '自动', artifactIcon: 'code', cueSec: 1.2 },
      { clockHHMM: '00:18', label: '语音对齐', actorTag: '自动', artifactIcon: 'wave', cueSec: 2.1 },
      { clockHHMM: '00:52', label: '门禁质检', actorTag: '自动', artifactIcon: 'check', cueSec: 3.0 },
      { clockHHMM: '01:12', label: '草稿就绪', actorTag: '自动', artifactIcon: 'package', cueSec: 3.9 },
    ],
    summaryBracketCueSec: 4.4,
    headlineElapsedText: '不到 2 小时全部就绪',
  },
  detour: {
    orientation: '16:9',
    skinId: 'clean-product-glass',
    startNodeLabel: '原始文稿',
    endNodeLabel: '合规成片',
    detourHops: ['多软件来回导文件', '逐帧手拉关键帧', '肉眼排查字幕折行'],
    detourCaption: '传统串行链路 · 返工重灾区',
    directMechanismLabel: '词级时间轴直驱参数化组件',
    directVerdictBadge: '最短直达路径',
    shootDirectAtSec: 2.4,
  },
  synced: {
    orientation: '16:9',
    skinId: 'warm-editorial',
    docTitle: '本地文档直读检索压测报告（节选）',
    sourceCitation: '数据来源：本机 200 页 PDF 离线基准实测（2026-12）',
    paperTiltDeg: -1.2,
    paragraphs: [
      {
        id: 'p1',
        beforeText: '基线对照组采用传统整包拉取方案：',
        highlightSpan: '完整下载并解析全量页面平均耗时 4,820 毫秒',
        afterText: '，期间产生大量冗余磁盘占用。',
      },
      {
        id: 'p2',
        beforeText: '切换为目录索引按需直读方案后：',
        highlightSpan: '定向定位章节并提取原文摘要仅需 310 毫秒',
        afterText: '，全程免落地临时大文件且结果行号可追溯。',
      },
    ],
    metricLabel: '单次检索响应耗时',
    metricUnit: '毫秒',
    initialMetricValue: 5000,
    cues: [
      { paragraphId: 'p1', cueSec: 0.6, targetMetricValue: 4820, deltaTag: '传统整包基线' },
      { paragraphId: 'p2', cueSec: 2.2, targetMetricValue: 310, deltaTag: '耗时直降 93.6%' },
    ],
  },
};

function assertCleanHtml(html) {
  assert.equal(typeof html, 'string');
  assert.ok(html.startsWith('<section ') && html.endsWith('</section>'));
  assert.ok(!html.includes('NaN'), 'HTML 不得包含 NaN');
  assert.ok(!html.includes('undefined'), 'HTML 不得包含 undefined');
  assert.ok(!/<script\b/i.test(html), 'HTML 不得包含 <script>');
  assert.ok(!/<audio\b/i.test(html), 'HTML 不得包含 <audio>');
}

test('VC-A01: stage.mjs 逐字节零改动且 6 个新增原语/适配器零第三方依赖、零禁令 API、零 3D CSS', () => {
  const stageBuf = fs.readFileSync(path.join(PRIMITIVES_DIR, 'stage.mjs'));
  const stageSha = crypto.createHash('sha256').update(stageBuf).digest('hex');
  assert.equal(stageSha, STAGE_EXPECTED_SHA256);

  const newFiles = [
    'blind-slot-reveal-matrix.mjs',
    'strike-to-rulebook-ledger.mjs',
    'wallclock-milestone-sprint.mjs',
    'detour-vs-direct-path-stage.mjs',
    'synced-excerpt-metric-plaque.mjs',
    'remotion-adapter.mjs',
  ];
  for (const name of newFiles) {
    const src = fs.readFileSync(path.join(PRIMITIVES_DIR, name), 'utf8');
    assert.ok(src.includes('SPDX-License-Identifier: MIT'), `${name} 缺少 MIT SPDX 头`);
    assert.ok(!/vendor\//i.test(src), `${name} 禁止跨目录引用 vendor/`);
    assert.ok(!/from\s+['"](?:react|remotion|[^.])/i.test(src), `${name} 禁止导入外部第三方包`);
    assert.ok(!/\bMath\.random\b|\bDate\.now\b|\bnew Date\b|\bperformance\.now\b|\brequestAnimationFrame\b/.test(src), `${name} 禁止使用非确定性随机/墙钟 API`);
    assert.ok(!/preserve-3d|\bperspective\s*(?::|\()/.test(src), `${name} 禁止使用 CSS 3D 透视`);
    assert.ok(!/<audio\b/i.test(src), `${name} 禁止内置音频`);
  }
});

test('VC-A02: BlindSlotRevealMatrix 3-5 槽、双画幅、4 类标本、去模糊焦点交棒与负例校验', () => {
  assert.equal(computeBlindSlotMatrixState, computeBlindSlotRevealMatrixState);
  assert.equal(renderBlindSlotMatrixMarkup, renderBlindSlotRevealMatrixMarkup);
  assert.equal(BLIND_SLOT_REVEAL_MATRIX_META.id, 'blind-slot-reveal-matrix');

  for (const orientation of ['16:9', '9:16']) {
    for (const slotCount of [3, 4, 5]) {
      const slots = FIXTURES.blind.slots.slice(0, Math.min(slotCount, 4));
      if (slotCount === 5) {
        slots.push({
          num: '05',
          dimension: '停顿窗口',
          subLabel: 'HOLD TIME',
          revealAtSec: 5.4,
          specimenKind: 'metric_pair',
          specimenPayload: { primary: '≥ 1.2 秒', secondary: '末态完全静止零抖动' },
          verdictPill: '读完再切镜',
        });
      }
      const inp = { ...FIXTURES.blind, orientation, slots };
      const st0 = computeBlindSlotMatrixState({ ...inp, frame: 6, fps: 30 });
      assert.equal(st0.slots[0].revealOpacity, 0);
      assert.ok(st0.slots[0].qOpacity > 0.3);

      const stMid = computeBlindSlotMatrixState({ ...inp, frame: 59, fps: 30 });
      assert.ok(stMid.slots[1].blurPx > 0 && stMid.slots[1].blurPx < 12);

      const stFreeze = computeBlindSlotMatrixState({ ...inp, frame: st0.freezeFrom30, fps: 30 });
      assert.equal(stFreeze.slots[slotCount - 1].blurPx, 0);
      assert.equal(stFreeze.slots[slotCount - 1].e, 1);

      const htmlA = renderBlindSlotMatrixMarkup(inp, {}, { frame: st0.freezeFrom30, fps: 30 });
      const htmlB = renderBlindSlotMatrixMarkup(inp, {}, { frame: st0.freezeFrom30 + 36, fps: 30 });
      assertCleanHtml(htmlA);
      assert.equal(htmlA, htmlB, 'freezeFrom30 后 +36f HTML 必须 100% 恒等');
    }
  }

  // 负例：间隔 < 0.9s、槽数越界、重复序号、缺 values
  assert.throws(() => computeBlindSlotMatrixState({
    ...FIXTURES.blind,
    slots: FIXTURES.blind.slots.slice(0, 2),
  }), RangeError);
  assert.throws(() => computeBlindSlotMatrixState({
    ...FIXTURES.blind,
    slots: [
      ...FIXTURES.blind.slots.slice(0, 1),
      { ...FIXTURES.blind.slots[1], revealAtSec: 1.0 },
      FIXTURES.blind.slots[2],
    ],
  }), RangeError);
  assert.throws(() => computeBlindSlotMatrixState({
    ...FIXTURES.blind,
    slots: [
      FIXTURES.blind.slots[0],
      { ...FIXTURES.blind.slots[1], num: '01' },
      FIXTURES.blind.slots[2],
    ],
  }), RangeError);
  assert.throws(() => computeBlindSlotMatrixState({
    ...FIXTURES.blind,
    slots: [
      FIXTURES.blind.slots[0],
      { ...FIXTURES.blind.slots[1], specimenPayload: { primary: '无数组' } },
      FIXTURES.blind.slots[2],
    ],
  }), RangeError);
});

test('VC-A03: StrikeToRulebookLedger 划线、防重叠退位、满配 7 行不溢高、规则计数跳字与负例', () => {
  assert.equal(computeStrikeRulebookState, computeStrikeToRulebookLedgerState);
  assert.equal(renderStrikeRulebookMarkup, renderStrikeToRulebookLedgerMarkup);
  assert.equal(STRIKE_TO_RULEBOOK_LEDGER_META.id, 'strike-to-rulebook-ledger');

  // 满配 4 误区 + 3 基线 = 7 条规则，分别检验 16:9 与 9:16
  const maxInput = {
    ...FIXTURES.strike,
    antiPatterns: [
      ...FIXTURES.strike.antiPatterns,
      {
        num: '04',
        badPractice: '省略末态阅读保护直接硬切',
        strikeAtSec: 3.4,
        mappedRuleKey: '末态停稳保护',
        mappedRuleDesc: '全部动效收敛后保持至少 1.2 秒零运动',
      },
    ],
    dockToRulebookAtSec: 4.1,
    baselineRules: [
      { ruleKey: '母带响度保护', ruleDesc: '统一归一至 -16 LUFS · 真峰值 ≤ -2 dBTP' },
      { ruleKey: '双语时钟隔离', ruleDesc: '译文严禁回写原声词级时间戳' },
      { ruleKey: '离线确定性', ruleDesc: '同帧输出字节级恒等零网络请求' },
    ],
  };

  for (const orientation of ['16:9', '9:16']) {
    const inp = { ...maxInput, orientation };
    const stEarly = computeStrikeRulebookState({ ...inp, frame: 30, fps: 30 });
    assert.equal(stEarly.currentRuleCount, 38);
    assert.equal(stEarly.d, 0);

    const stEnd = computeStrikeRulebookState({ ...inp, frame: stEarly.freezeFrom30, fps: 30 });
    assert.equal(stEnd.d, 1);
    assert.equal(stEnd.currentRuleCount, 42);

    if (orientation === '16:9') {
      assert.ok(stEnd.antiBox.x + stEnd.antiBox.w <= 560 + 1e-6, '16:9 左栏必须严格停靠 <=560px');
      assert.equal(stEnd.rulebookBox.x - (stEnd.antiBox.x + stEnd.antiBox.w), 40, '16:9 必须保留 40px 净隔离带');
      assert.ok(stEnd.rulebookBox.headH + 7 * stEnd.rulebookBox.rowH + stEnd.rulebookBox.padY * 2 <= stEnd.rulebookBox.h);
    } else {
      assert.ok(stEnd.antiBox.y + stEnd.antiBox.h <= 332 + 1e-6, '9:16 上半区必须严格 <=332px');
      assert.ok(stEnd.rulebookBox.y - (stEnd.antiBox.y + stEnd.antiBox.h) >= 40 - 1e-6, '9:16 必须保留 40px 垂直隔离带');
      assert.equal(stEnd.rulebookBox.headH + 7 * stEnd.rulebookBox.rowH + stEnd.rulebookBox.padY * 2, 804);
      assert.ok(804 <= stEnd.rulebookBox.h);
    }

    const htmlA = renderStrikeRulebookMarkup(inp, {}, { frame: stEarly.freezeFrom30, fps: 30 });
    const htmlB = renderStrikeRulebookMarkup(inp, {}, { frame: stEarly.freezeFrom30 + 36, fps: 30 });
    assertCleanHtml(htmlA);
    assert.ok(htmlA.includes('white-space:normal;overflow-wrap:anywhere'), 'ruleDesc 必须显式覆盖 nowrap');
    assert.equal(htmlA, htmlB);
  }

  // 负例：dock 早于 lastStrike + 0.55
  assert.throws(() => computeStrikeRulebookState({
    ...FIXTURES.strike,
    dockToRulebookAtSec: 3.0,
  }), RangeError);
});

test('VC-A04: WallclockMilestoneSprint 跨午夜真实分钟差、9:16 极限 6 节点防撞底与负例', () => {
  assert.equal(computeWallclockSprintState, computeWallclockMilestoneSprintState);
  assert.equal(renderWallclockSprintMarkup, renderWallclockMilestoneSprintMarkup);
  assert.equal(WALLCLOCK_MILESTONE_SPRINT_META.id, 'wallclock-milestone-sprint');

  const st16 = computeWallclockSprintState({ ...FIXTURES.wallclock, frame: 180, fps: 30 });
  assert.equal(st16.totalElapsedMinutes, 102);
  assert.equal(st16.computedDurationLabel, '1 小时 42 分');
  assert.equal(st16.displayClockHHMM, '01:12');

  // 极限 6 节点 9:16
  const sixMilestones = {
    ...FIXTURES.wallclock,
    orientation: '9:16',
    milestones: [
      ...FIXTURES.wallclock.milestones,
      { clockHHMM: '01:35', label: '归档入库', actorTag: '自动', artifactIcon: 'check', cueSec: 4.5 },
    ],
    summaryBracketCueSec: 5.0,
  };
  const stV6 = computeWallclockSprintState({ ...sixMilestones, frame: 200, fps: 30 });
  const totalTrackH = 6 * stV6.vRowH + 5 * stV6.vRowGap;
  assert.ok(totalTrackH <= 788, `9:16 6 节点总高 ${totalTrackH} 不得超过 788px`);
  assert.ok(224 + totalTrackH <= 1012, '9:16 6 节点不得触碰 y=1036 底卡');

  const htmlA = renderWallclockSprintMarkup(sixMilestones, {}, { frame: stV6.freezeFrom30, fps: 30 });
  const htmlB = renderWallclockSprintMarkup(sixMilestones, {}, { frame: stV6.freezeFrom30 + 36, fps: 30 });
  assertCleanHtml(htmlA);
  assert.equal(htmlA, htmlB);

  // 负例：非法时间、全同零跨度、危险 thumbSrc
  assert.throws(() => computeWallclockSprintState({
    ...FIXTURES.wallclock,
    milestones: [{ ...FIXTURES.wallclock.milestones[0], clockHHMM: '25:00' }, ...FIXTURES.wallclock.milestones.slice(1)],
  }), RangeError);
  assert.throws(() => computeWallclockSprintState({
    ...FIXTURES.wallclock,
    milestones: FIXTURES.wallclock.milestones.map((m) => ({ ...m, clockHHMM: '10:00' })),
  }), RangeError);
  assert.throws(() => computeWallclockSprintState({
    ...FIXTURES.wallclock,
    milestones: [{ ...FIXTURES.wallclock.milestones[0], thumbSrc: 'https://example.com/a.png' }, ...FIXTURES.wallclock.milestones.slice(1)],
  }), RangeError);
});

test('VC-A05: DetourVsDirectPathStage 零耦合三次贝塞尔、25% 压暗与 9:16 双轨 40px 隔离槽', () => {
  assert.equal(computeDetourDirectState, computeDetourVsDirectPathStageState);
  assert.equal(renderDetourDirectMarkup, renderDetourVsDirectPathStageMarkup);
  assert.equal(DETOUR_VS_DIRECT_PATH_STAGE_META.id, 'detour-vs-direct-path-stage');

  // 校验内置三次贝塞尔端点精确闭合
  const p0 = { x: 220, y: 194 }, p1 = { x: 380, y: 44 }, p2 = { x: 640, y: 44 }, p3 = { x: 800, y: 194 };
  assert.deepEqual(bezierPoint(p0, p1, p2, p3, 0), p0);
  assert.deepEqual(bezierPoint(p0, p1, p2, p3, 1), p3);

  for (const orientation of ['16:9', '9:16']) {
    const inp = {
      ...FIXTURES.detour,
      orientation,
      detourHops: ['节点一', '节点二', '节点三', '节点四'],
    };
    const stMid = computeDetourDirectState({ ...inp, frame: 78, fps: 30 });
    assert.ok(stMid.pDirect > 0 && stMid.pDirect < 1);
    assert.ok(stMid.dimFactor < 1 && stMid.dimFactor > 0.25);

    const stEnd = computeDetourDirectState({ ...inp, frame: stMid.freezeFrom30, fps: 30 });
    assert.equal(stEnd.dimFactor, 0.25);
    assert.equal(stEnd.pDirect, 1);

    if (orientation === '9:16') {
      for (const hop of stEnd.hops) {
        assert.ok(hop.x >= 32 && hop.x + hop.w <= 372, `9:16 左轨胶囊越界: ${hop.x}..${hop.x + hop.w}`);
      }
    }

    const htmlA = renderDetourDirectMarkup(inp, {}, { frame: stMid.freezeFrom30, fps: 30 });
    const htmlB = renderDetourDirectMarkup(inp, {}, { frame: stMid.freezeFrom30 + 36, fps: 30 });
    assertCleanHtml(htmlA);
    assert.equal(htmlA, htmlB);
  }

  assert.throws(() => computeDetourDirectState({ ...FIXTURES.detour, shootDirectAtSec: 0.8 }), RangeError);
  assert.throws(() => computeDetourDirectState({ ...FIXTURES.detour, detourHops: ['仅一条'] }), RangeError);
});

test('VC-A06: SyncedExcerptMetricPlaque sourceCitation 诚实硬门禁、9:16 倾角归 0、大数自适应与跨行荧光', () => {
  assert.equal(computeSyncedExcerptState, computeSyncedExcerptMetricPlaqueState);
  assert.equal(renderSyncedExcerptMarkup, renderSyncedExcerptMetricPlaqueMarkup);
  assert.equal(SYNCED_EXCERPT_METRIC_PLAQUE_META.id, 'synced-excerpt-metric-plaque');

  // 16:9 保留微倾，9:16 强制归 0
  const st16 = computeSyncedExcerptState({ ...FIXTURES.synced, orientation: '16:9', frame: 90, fps: 30 });
  assert.equal(st16.effectiveTiltDeg, -1.2);
  const st9 = computeSyncedExcerptState({ ...FIXTURES.synced, orientation: '9:16', frame: 90, fps: 30 });
  assert.equal(st9.effectiveTiltDeg, 0);

  // 8 位大数字自适应收缩字号
  const bigNum = computeSyncedExcerptState({
    ...FIXTURES.synced,
    initialMetricValue: 12345678,
    cues: [
      { paragraphId: 'p1', cueSec: 0.6, targetMetricValue: 98765432, deltaTag: '压测峰值' },
    ],
    frame: 40,
    fps: 30,
  });
  assert.ok(bigNum.metricFontPx <= 60, `大数字应收缩字号，实得 ${bigNum.metricFontPx}`);
  assert.equal(bigNum.displayMetricText, '98,765,432');

  for (const orientation of ['16:9', '9:16']) {
    const inp = { ...FIXTURES.synced, orientation };
    const st = computeSyncedExcerptState({ ...inp, frame: 0, fps: 30 });
    const htmlA = renderSyncedExcerptMarkup(inp, {}, { frame: st.freezeFrom30, fps: 30 });
    const htmlB = renderSyncedExcerptMarkup(inp, {}, { frame: st.freezeFrom30 + 36, fps: 30 });
    assertCleanHtml(htmlA);
    assert.ok(htmlA.includes('white-space:normal;overflow-wrap:anywhere'), '正文必须覆盖 stage.mjs:59 nowrap');
    assert.ok(htmlA.includes('box-decoration-break:clone'));
    assert.equal(htmlA, htmlB);
  }

  // 负例：缺/空 sourceCitation 必拒、悬空 paragraphId 必拒、cue 间隔 < 1.1s 必拒
  for (const badCit of [undefined, '', '   ']) {
    assert.throws(() => computeSyncedExcerptState({ ...FIXTURES.synced, sourceCitation: badCit }), RangeError);
  }
  assert.throws(() => computeSyncedExcerptState({
    ...FIXTURES.synced,
    cues: [{ paragraphId: 'non-existent', cueSec: 0.6, targetMetricValue: 100 }],
  }), RangeError);
  assert.throws(() => computeSyncedExcerptState({
    ...FIXTURES.synced,
    cues: [
      { paragraphId: 'p1', cueSec: 0.6, targetMetricValue: 4820 },
      { paragraphId: 'p2', cueSec: 1.2, targetMetricValue: 310 },
    ],
  }), RangeError);
});

test('VC-A07: 4 套皮肤全覆盖、30fps vs 60fps 帧率无关字节恒等与 XSS 转义', () => {
  const entries = [
    ['blind', renderBlindSlotMatrixMarkup, FIXTURES.blind],
    ['strike', renderStrikeRulebookMarkup, FIXTURES.strike],
    ['wallclock', renderWallclockSprintMarkup, FIXTURES.wallclock],
    ['detour', renderDetourDirectMarkup, FIXTURES.detour],
    ['synced', renderSyncedExcerptMarkup, FIXTURES.synced],
  ];

  for (const [name, fn, base] of entries) {
    for (const skinId of ALL_SKINS) {
      const inp = { ...base, skinId };
      const html30 = fn(inp, { id: skinId }, { frame: 90, fps: 30 });
      const html60 = fn(inp, { id: skinId }, { frame: 180, fps: 60 });
      assertCleanHtml(html30);
      assert.equal(html30, html60, `${name}/${skinId} 在 30fps(f=90) 与 60fps(f=180) 必须逐字节恒等`);
    }
  }

  // XSS 转义
  const xssHtml = renderDetourDirectMarkup({
    ...FIXTURES.detour,
    startNodeLabel: '<A&"B>',
  }, {}, { frame: 100, fps: 30 });
  assert.ok(xssHtml.includes('&lt;A&amp;&quot;B&gt;'));
  assertCleanHtml(xssHtml);
});

test('VC-A08: remotion-adapter.mjs 双栈挂载契约（Remotion 钩子桩 + HyperFrames 容器桩）', () => {
  assert.equal(Object.keys(PRIMITIVES_V2190_REGISTRY).length, 5);

  const makeHooks = (width, height, frame = 90, fps = 30) => ({
    createElement: (tag, props) => ({ tag, props }),
    useCurrentFrame: () => frame,
    useVideoConfig: () => ({ width, height, fps }),
  });

  const rem16 = bindRemotionPrimitives(makeHooks(1920, 1080, 90, 30));
  const rem9 = bindRemotionPrimitives(makeHooks(1080, 1920, 90, 30));
  const mapPairs = [
    ['BlindSlotRevealMatrix', FIXTURES.blind],
    ['StrikeToRulebookLedger', FIXTURES.strike],
    ['WallclockMilestoneSprint', FIXTURES.wallclock],
    ['DetourVsDirectPathStage', FIXTURES.detour],
    ['SyncedExcerptMetricPlaque', FIXTURES.synced],
  ];

  for (const [compName, fx] of mapPairs) {
    const { orientation: _omit, ...rest } = fx;
    const node16 = rem16[compName](rest);
    assert.equal(node16.tag, 'div');
    assert.equal(node16.props['data-primitive'], compName);
    assert.ok(node16.props.dangerouslySetInnerHTML.__html.includes('width:1920px;height:1080px'));

    const node9 = rem9[compName](rest);
    assert.ok(node9.props.dangerouslySetInnerHTML.__html.includes('width:1080px;height:1920px'));
  }

  // HyperFrames 挂载桩
  const fakeDom = { innerHTML: '' };
  const ctrl = mountHyperFramesPrimitive({
    container: fakeDom,
    id: 'wallclock-milestone-sprint',
    inputs: FIXTURES.wallclock,
    fps: 30,
  });
  assertCleanHtml(fakeDom.innerHTML);
  const hSec = ctrl.renderAtSec(3);
  const hFrame = ctrl.renderAtFrame(90);
  assert.equal(hSec, hFrame);

  assert.throws(() => createRemotionPrimitiveComponent(null, renderDetourDirectMarkup, 'X'), TypeError);
  assert.throws(() => mountHyperFramesPrimitive({ container: fakeDom, id: 'unknown-id', inputs: {} }), RangeError);
});

const extraIds = ['bento-map-hub-navigator','persistent-stepper-workspace',
  'hook-wall-claim-proof-opener','human-auto-workload-ledger'];
const extraRows = JSON.parse(fs.readFileSync(path.join(PRIMITIVES_DIR,'../../catalog.json'),'utf8')).components.slice(51);
const [mapPrimitive, stepper, opener, ledger] = extraIds.map(id => PRIMITIVES_REGISTRY[id]);

test('目录 55：声明、镜像及源码三方一致，双画幅、四皮肤和两套挂载契约', () => {
  const mirror = JSON.parse(fs.readFileSync(path.join(PRIMITIVES_DIR,'../director-cut-studio-mechanisms.mirror.json'),'utf8'));
  assert.equal(Object.keys(PRIMITIVES_REGISTRY).length,9);
  assert.deepEqual(extraRows.map(r=>r.id),extraIds);
  for (const row of extraRows) {
    const entry = PRIMITIVES_REGISTRY[row.id];
    assert.equal(row.sourcePath, `original/primitives/${row.id}.mjs`);
    assert.equal(mirror.mechanisms.find(x=>x.id===row.id).sha256,row.sha256);
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(PRIMITIVES_DIR,row.id+'.mjs'))).digest('hex'),row.sha256);
    for (const example of row.examples) for (const skinId of ALL_SKINS) for (const v of [true,false]) {
      const input = {...example,skinId,orientation:v?'9:16':'16:9'};
      const markup = entry.render(input,{}, {frame:30,fps:30});
      assert.equal(entry.render(input,{}, {frame:60,fps:60}),markup);
      assert.doesNotMatch(markup, /<audio|<video|<script/i);
      const hooks = {createElement:(_,props)=>props.dangerouslySetInnerHTML.__html,
        useCurrentFrame:()=>30,useVideoConfig:()=>({fps:30,width:v?1080:1920,height:v?1920:1080})};
      assert.equal(bindRemotionPrimitives(hooks)[entry.componentName](input),markup);
      const mount = () => mountHyperFramesPrimitive({container:{},id:row.id,inputs:input});
      if (entry===opener) assert.throws(mount,/透视/);
      else assert.equal(mount().renderAtSec(1),markup);
    }
    for (const bad of [{frame:-1},{frame:0.5},{fps:0},{fps:241},{orientation:'1:1'}]) {
      assert.throws(()=>entry.compute({...row.examples[0],...bad}),RangeError);
    }
    assert.throws(()=>entry.render({...row.examples[0],skinId:'unknown'},{},{frame:0,fps:30}),RangeError);
  }
  for (const id of ['toString','unregistered']) assert.throws(()=>mountHyperFramesPrimitive({container:{},id}),RangeError);
});

for (const orientation of ['16:9','9:16']) {
  test('回航地图：数量、分组、勾选与停帧 '+orientation,()=>{
    const tiles=n=>Array.from({length:n},(_,i)=>({title:'图形',indexLabel:String(i),thumbSrc:'art.png'}));
    const input={orientation,mode:'overview_stamp',cards:tiles(4),thesisStampText:'图形'};
    for(const n of [4,8]) assert.equal(mapPrimitive.compute({...input,cards:tiles(n)}).tiles.length,n);
    for(const n of [3,9]) assert.throws(()=>mapPrimitive.compute({...input,cards:tiles(n)}),RangeError);
    for(const bad of [{completedIndices:[1,1]},{mode:'checkin_dive',completedIndices:[0]},
      {phaseGroups:[{id:'a',label:'形状',cardIndices:[0,1]}]}]) {
      assert.throws(()=>mapPrimitive.compute({...input,...bad}),RangeError);
    }
    const dive={...input,mode:'checkin_dive',activeIndex:1,completedIndices:[0]};
    assert.equal(mapPrimitive.compute({...dive,frame:35}).zoom,0);
    assert.equal(mapPrimitive.compute({...dive,frame:49}).zoom,1);
    for(const data of [input,dive,{...input,mode:'recap_freeze'}]){
      const frame=mapPrimitive.compute(data).freezeFrom30;
      assert.equal(mapPrimitive.render(data,{},{frame,fps:30}),mapPrimitive.render(data,{},{frame:frame+36,fps:30}));
    }
  });
  test('常驻工序条：交接帧与不动的工作区 '+orientation,()=>{
    const input={...extraRows[1].examples[0],orientation};
    const steps=input.steps;
    for(const n of [4,7]) assert.equal(stepper.compute({...input,steps:steps.slice(0,n)}).widths.length,n);
    for(const bad of [steps.slice(0,3),[...steps,{...steps[0],id:'s8',cueStartSec:16}],
      [steps[0],{...steps[1],id:steps[0].id},...steps.slice(2)],
      [steps[0],{...steps[1],cueStartSec:1.19},...steps.slice(2)]]){
      assert.throws(()=>stepper.compute({...input,steps:bad}),RangeError);
    }
    const cut=steps[1].cueStartSec*30;
    const a=stepper.compute({...input,frame:cut-1}), b=stepper.compute({...input,frame:cut});
    assert.deepEqual(a.viewport,b.viewport);
    assert.deepEqual([a.active,b.active,b.swap],[0,1,0]);
    assert.equal(b.compact,orientation==='9:16');
    const mid=stepper.render(input,{},{frame:cut+5,fps:30});
    for(const step of steps.slice(0,2)) assert.ok(mid.includes(input.slotView[step.id]));
    assert.ok(!stepper.render(input,{},{frame:cut+10,fps:30}).includes(input.slotView[steps[0].id]));
    assert.throws(()=>stepper.render({...input,slotView:{}},{},{frame:0,fps:30}),RangeError);
  });
  test('证物墙：单胶囊、分栏证据与透视边界 '+orientation,()=>{
    const input={...extraRows[2].examples[0],orientation};
    const thumbs=n=>Array(n).fill('images/test.png');
    for(const n of [6,24])assert.equal(opener.compute({...input,mosaicThumbs:thumbs(n)}).split,true);
    for(const bad of [{mosaicThumbs:thumbs(5)},{mosaicThumbs:thumbs(25)},{sideProofCaptureSrc:null},{morphAtSec:3.21}]){
      assert.throws(()=>opener.compute({...input,...bad}),RangeError);
    }
    const single={...input,layoutMode:'center_hero',sideProofCaptureSrc:undefined};
    assert.doesNotMatch(opener.render(single,{},{frame:90,fps:30}),/perspective\(/);
    assert.match(opener.render(input,{},{frame:90,fps:30}),/perspective\(/);
    assert.equal(opener.compute({...input,frame:84}).newText,false);
    assert.equal(opener.compute({...input,frame:94}).newText,true);
  });
  test('人机账本：分钟比例、并发层级与静止窗口 '+orientation,()=>{
    const [day,step]=extraRows[3].examples.map(x=>({...x,orientation}));
    for(const m of [0,1440])assert.equal(ledger.compute({...day,humanActiveMinutes:m}).ratio,m/1440);
    for(const n of [1,5])assert.ok(ledger.compute({...day,autoParallelTracks:Array(n).fill('核对')}));
    for(const bad of [{humanActiveMinutes:1441},{autoParallelTracks:[]},{autoParallelTracks:Array(6).fill('核对')}]){
      assert.throws(()=>ledger.compute({...day,...bad}),RangeError);
    }
    for(const n of [4,7])for(const count of [1,8]){
      const i={...step,steps:step.steps.slice(0,n),concurrencyStackCount:count};
      const {layers,freezeFrom30:frame}=ledger.compute(i);
      assert.equal(layers.length,count-1);
      assert.equal(ledger.render(i,{},{frame,fps:30}),ledger.render(i,{},{frame:frame+36,fps:30}));
    }
    for(const bad of [{steps:step.steps.slice(0,3)},{steps:[...step.steps,step.steps[0]]},{concurrencyStackCount:0},{concurrencyStackCount:9}]){
      assert.throws(()=>ledger.compute({...step,...bad}),RangeError);
    }
  });
}
