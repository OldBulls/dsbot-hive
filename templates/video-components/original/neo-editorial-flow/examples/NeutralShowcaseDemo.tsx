/**
 * Neutral Generic Showcase Demo exercising all 4 components in both 9:16 and 16:9:
 * - CardWallBackdrop (built-in neutral vector wireframe slots — zero external screenshots)
 * - StepPillProgress (3 discrete workflow steps inside safe zone)
 * - NodeConvergeFlow (6 generic microservice nodes converging into a central observability hub)
 * - BigNumberHighlight (hero + compact metric cards with methodology disclaimer note)
 *
 * Strictly neutral copy & graphics: zero business-specific terms, zero private screenshots,
 * zero external reference imagery.
 *
 * MIT License — Copyright (c) 2026 OldBulls.
 */

import React from 'react';
import { AbsoluteFill, Composition, useCurrentFrame } from 'remotion';
import {
  type AspectPreset,
  BigNumberHighlight,
  CardWallBackdrop,
  type CardWallItem,
  type FlowSourceNodeInput,
  NodeConvergeFlow,
  StepPillProgress,
  clamp,
  easeInOutCubic,
  resolveAspectSafeBox,
  resolveComponentTheme,
} from '../src/index.ts';

// Neutral inline 1x1 warm parchment PNG data URI verifying local data:image/ slot support without network access
const NEUTRAL_SWATCH_DATA_URI =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP89+/ffwAI+wP4v5mH2gAAAABJRU5ErkJggg==';

const DEMO_WALL_ITEMS: readonly CardWallItem[] = [
  { id: 'slot-1', label: '概览总表', tag: 'OVERVIEW', heightPx: 220, accentColor: '#C26D1F' },
  {
    id: 'slot-2-custom',
    label: '拓扑摘要',
    tag: 'CUSTOM',
    heightPx: 280,
    renderContent: () => (
      <div
        style={{
          width: '100%',
          height: '100%',
          borderRadius: 11,
          padding: '14px 16px',
          boxSizing: 'border-box',
          background: '#FAF7F1',
          border: '1px solid #E5DFD5',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
        }}
      >
        <span style={{ fontSize: 13, fontWeight: 800, color: '#0F766E' }}>CUSTOM SLOT</span>
        <div style={{ fontSize: 19, fontWeight: 800, color: '#1C1917' }}>链路观测卡</div>
        <div style={{ height: 10, width: '72%', borderRadius: 5, background: '#0F766E33' }} />
      </div>
    ),
  },
  { id: 'slot-3-data', label: '本地色板', src: NEUTRAL_SWATCH_DATA_URI, heightPx: 200 },
  { id: 'slot-4', label: '队列明细', tag: 'QUEUE', heightPx: 300, accentColor: '#15803D' },
  { id: 'slot-5', label: '规则校验', tag: 'CHECKS', heightPx: 245, accentColor: '#B45309' },
  { id: 'slot-6', label: '终端视图', tag: 'MOBILE', heightPx: 310, accentColor: '#0E7490' },
];

const DEMO_STEPS = [
  { id: 'step-collect', code: '01', label: '分散瓶颈', startFrame: 0 },
  { id: 'step-converge', code: '02', label: '网关汇流', startFrame: 80 },
  { id: 'step-metrics', code: '03', label: '指标收敛', startFrame: 155 },
] as const;

const DEMO_SERVICE_NODES: readonly FlowSourceNodeInput[] = [
  { id: 'n1', label: '订单服务', subLabel: '交易事件流', accentColor: '#2563EB' },
  { id: 'n2', label: '支付网关', subLabel: '账单回调流', accentColor: '#0F766E' },
  { id: 'n3', label: '库存引擎', subLabel: '扣减快照流', accentColor: '#C26D1F' },
  { id: 'n4', label: '消息队列', subLabel: '异步消费流', accentColor: '#7C3AED' },
  { id: 'n5', label: '审计日志', subLabel: '变更追踪流', accentColor: '#15803D' },
  { id: 'n6', label: '告警中心', subLabel: '阈值触发流', accentColor: '#B91C1C' },
];

const NeutralShowcaseStage: React.FC<{ aspect: AspectPreset }> = ({ aspect }) => {
  const frame = useCurrentFrame();
  const theme = resolveComponentTheme('warm-editorial');
  const safe = resolveAspectSafeBox(aspect);
  const act2Progress = easeInOutCubic(clamp((frame - 76) / 12, 0, 1));
  const showMetrics = frame >= 155;

  return (
    <AbsoluteFill style={{ backgroundColor: theme.canvasBg, overflow: 'hidden' }}>
      {/* Act 1 (f=0..87): Perspective neutral wireframe CardWallBackdrop + Hero BigNumberHighlight */}
      {act2Progress < 1 ? (
        <AbsoluteFill style={{ opacity: 1 - act2Progress }}>
          <CardWallBackdrop
            items={DEMO_WALL_ITEMS}
            aspect={aspect}
            skinId="warm-editorial"
            speedPxPerFrame={1.2}
            direction="alternating"
            veilOpacity={0.85}
          />
          <div
            style={{
              position: 'absolute',
              left: safe.x,
              top: aspect === '16:9' ? 218 : 420,
              width: safe.width,
            }}
          >
            <BigNumberHighlight
              aspect={aspect}
              skinId="warm-editorial"
              eyebrow="痛点基线 · 6 套独立日志端"
              label="人工跨系统排查平均耗时"
              fromValue={8}
              value={36}
              unit="分钟 / 次"
              subLabel="日志分散在不同终端，逐页检索耗时费力"
              methodologyNote="口径：6 个子系统 × 单端平均 6 分钟检索"
              disclaimerTag="基准推演示例"
              startFrame={4}
              rollDurationFrames={34}
            />
          </div>
        </AbsoluteFill>
      ) : null}

      {/* Act 2 & 3 (f=76..240): Graph-paper NodeConvergeFlow + Dual Compact BigNumberHighlight */}
      {act2Progress > 0 ? (
        <AbsoluteFill
          style={{
            opacity: act2Progress,
            backgroundColor: theme.canvasBg,
            backgroundImage:
              'linear-gradient(to right, rgba(28, 25, 23, 0.055) 1px, transparent 1px), linear-gradient(to bottom, rgba(28, 25, 23, 0.055) 1px, transparent 1px)',
            backgroundSize: '32px 32px',
          }}
        >
          <NodeConvergeFlow
            aspect={aspect}
            skinId="warm-editorial"
            nodes={DEMO_SERVICE_NODES}
            hub={{
              title: '统一观测网关',
              subtitle: '结构化同源索引',
              badgeIdle: '连接建立中',
              badgeLocked: '✓ 6 源已汇流',
            }}
            startFrame={84}
            staggerFrames={5}
            lineDurationFrames={18}
            topPx={aspect === '16:9' ? 176 : 290}
            stageHeight={aspect === '16:9' ? 370 : 320}
          />

          {showMetrics ? (
            <div
              style={{
                position: 'absolute',
                left: safe.x,
                top: aspect === '16:9' ? 586 : 668,
                width: safe.width,
                display: 'grid',
                gridTemplateColumns: aspect === '16:9' ? '1fr 1fr' : '1fr',
                gap: 24,
              }}
            >
              <BigNumberHighlight
                aspect={aspect}
                variant="compact"
                skinId="warm-editorial"
                eyebrow="聚合检索性能"
                value={18}
                fromValue={64}
                unit="毫秒"
                label="端到端查询延迟"
                methodologyNote="单网关并行检索 P95 基准示例值"
                accentColor="#C26D1F"
                startFrame={155}
                rollDurationFrames={18}
                freezeAtFrame={210}
              />
              <BigNumberHighlight
                aspect={aspect}
                variant="compact"
                skinId="warm-editorial"
                eyebrow="重复噪声折叠"
                value={99.4}
                fromValue={72.0}
                decimals={1}
                suffix="%"
                unit="收敛率"
                label="同源链路去重归并"
                methodologyNote="按关联追踪 ID 自动合并重复告警"
                accentColor="#0F766E"
                startFrame={172}
                rollDurationFrames={18}
                freezeAtFrame={210}
              />
            </div>
          ) : null}
        </AbsoluteFill>
      ) : null}

      {/* Discrete Safe-Zone Workflow Step Pill */}
      <StepPillProgress
        aspect={aspect}
        skinId="warm-editorial"
        steps={DEMO_STEPS}
        freezeAtFrame={210}
      />
    </AbsoluteFill>
  );
};

export const NeutralShowcase9x16: React.FC = () => <NeutralShowcaseStage aspect="9:16" />;
export const NeutralShowcase16x9: React.FC = () => <NeutralShowcaseStage aspect="16:9" />;

export const NeutralShowcaseRoot: React.FC = () => (
  <>
    <Composition
      id="NeutralShowcase9x16"
      component={NeutralShowcase9x16}
      durationInFrames={240}
      fps={30}
      width={1080}
      height={1920}
    />
    <Composition
      id="NeutralShowcase16x9"
      component={NeutralShowcase16x9}
      durationInFrames={240}
      fps={30}
      width={1920}
      height={1080}
    />
  </>
);
