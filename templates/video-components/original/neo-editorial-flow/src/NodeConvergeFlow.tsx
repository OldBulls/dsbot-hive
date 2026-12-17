/**
 * NodeConvergeFlow — 2 to 8 source nodes popping in sequentially and converging
 * via animated cubic Bezier connectors + traveling pulse particles into a central hub node.
 *
 * Compatible with both 9:16 (1080×1920) and 16:9 (1920×1080) stages, or embeddable
 * inside a custom card container (`inlineStage={true}`).
 *
 * MIT License — Copyright (c) 2026 OldBulls.
 */

import React from 'react';
import { spring, useCurrentFrame, useVideoConfig } from 'remotion';
import {
  type FlowSourceNodeInput,
  clamp,
  computeNodeConvergeGeometry,
} from './flow-math.ts';
import {
  type AspectPreset,
  type ComponentSkinId,
  resolveAspectSafeBox,
  resolveComponentTheme,
} from './tokens.ts';

export type FlowHubConfig = {
  title: string;
  subtitle?: string;
  badgeIdle?: string;
  badgeLocked?: string;
  accentColor?: string;
};

export type NodeConvergeFlowProps = {
  nodes: readonly FlowSourceNodeInput[];
  hub: FlowHubConfig;
  aspect?: AspectPreset;
  skinId?: ComponentSkinId;
  startFrame?: number;
  staggerFrames?: number;
  lineDurationFrames?: number;
  /** Optional custom stage width/height when embedded inside a parent card */
  stageWidth?: number;
  stageHeight?: number;
  /** When true (default false), renders as relative block instead of absolute-positioned safe-zone stage */
  inlineStage?: boolean;
  /** Top offset in px when inlineStage is false */
  topPx?: number;
  /** Optional local frame at which animation freezes */
  freezeAtFrame?: number;
};

export const NodeConvergeFlow: React.FC<NodeConvergeFlowProps> = ({
  nodes,
  hub,
  aspect = '9:16',
  skinId = 'warm-editorial',
  startFrame = 0,
  staggerFrames = 5,
  lineDurationFrames = 18,
  stageWidth,
  stageHeight,
  inlineStage = false,
  topPx,
  freezeAtFrame,
}) => {
  const rawFrame = useCurrentFrame();
  const frame = freezeAtFrame !== undefined ? Math.min(rawFrame, freezeAtFrame) : rawFrame;
  const { fps } = useVideoConfig();
  const theme = resolveComponentTheme(skinId);
  const safeBox = resolveAspectSafeBox(aspect);

  const plan = computeNodeConvergeGeometry({
    frame,
    nodes,
    aspect,
    stageWidth: stageWidth ?? safeBox.width,
    stageHeight,
    startFrame,
    staggerFrames,
    lineDurationFrames,
  });

  const hubPop = spring({
    frame: Math.max(0, frame - plan.hub.popFrame),
    fps,
    config: { damping: 14, stiffness: 205, mass: 0.85 },
  });
  const hubVisible = frame >= plan.hub.popFrame;
  const hubAccent = hub.accentColor ?? theme.accentPrimary;
  const compactMode = plan.stageHeight <= 260 || nodes.length >= 7;

  return (
    <div
      data-component="NodeConvergeFlow"
      style={
        inlineStage
          ? {
              position: 'relative',
              width: plan.stageWidth,
              height: plan.stageHeight,
            }
          : {
              position: 'absolute',
              left: safeBox.x,
              top: topPx ?? (aspect === '16:9' ? 210 : 326),
              width: plan.stageWidth,
              height: plan.stageHeight,
            }
      }
    >
      {/* Bezier Connectors + Pulse Particles */}
      <svg
        width={plan.stageWidth}
        height={plan.stageHeight}
        viewBox={`0 0 ${plan.stageWidth} ${plan.stageHeight}`}
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          overflow: 'visible',
          pointerEvents: 'none',
        }}
      >
        {plan.nodes.map((nd) => {
          const pathLen = Math.round(Math.hypot(
            nd.anchorEnd.x - nd.anchorStart.x,
            nd.anchorEnd.y - nd.anchorStart.y,
          ) * 1.35 + 24);
          const dashOffset = pathLen * (1 - nd.lineProgress);
          const strokeColor = plan.hub.isLocked ? hubAccent : theme.inkBorder;

          return (
            <g key={`flow-edge-${nd.id}`}>
              <path
                d={nd.bezierPath}
                fill="none"
                stroke={theme.borderSubtle}
                strokeWidth={2.5}
                strokeDasharray="5 5"
                opacity={nd.visible ? 1 : 0}
              />
              <path
                d={nd.bezierPath}
                fill="none"
                stroke={strokeColor}
                strokeWidth={3.2}
                strokeLinecap="round"
                strokeDasharray={pathLen}
                strokeDashoffset={dashOffset}
              />
              {nd.showArrow ? (
                <polygon
                  points={nd.arrowPoints}
                  fill={strokeColor}
                  opacity={clamp((nd.lineProgress - 0.86) / 0.14, 0, 1)}
                />
              ) : null}
              {nd.pulse.visible ? (
                <circle
                  cx={nd.pulse.x}
                  cy={nd.pulse.y}
                  r={5.2}
                  fill={hubAccent}
                  stroke={theme.inkBorder}
                  strokeWidth={1.5}
                />
              ) : null}
            </g>
          );
        })}
      </svg>

      {/* Source Nodes */}
      {plan.nodes.map((placement) => {
        const meta = nodes[placement.index];
        const pop = spring({
          frame: Math.max(0, frame - placement.popFrame),
          fps,
          config: { damping: 13, stiffness: 230, mass: 0.75 },
        });
        const dotColor = meta.accentColor ?? theme.accentPrimary;

        return (
          <div
            key={`flow-node-${placement.id}`}
            style={{
              position: 'absolute',
              left: placement.x,
              top: placement.y,
              width: placement.width,
              height: placement.height,
              padding: compactMode ? '8px 14px' : '11px 16px',
              boxSizing: 'border-box',
              borderRadius: compactMode ? 13 : 16,
              background: theme.surface,
              border: `2px solid ${theme.inkBorder}`,
              boxShadow: `3.5px 3.5px 0px ${theme.inkBorder}`,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              opacity: placement.visible ? clamp((frame - placement.popFrame) / 4, 0, 1) : 0,
              transform: `scale(${placement.visible ? pop : 0.4})`,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <span
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 999,
                    background: dotColor,
                    flexShrink: 0,
                    display: 'inline-block',
                  }}
                />
                <span
                  style={{
                    fontFamily: theme.fontDisplay,
                    fontSize: compactMode ? 21 : 24,
                    fontWeight: 900,
                    color: theme.textPrimary,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {meta.label}
                </span>
              </div>
              <span
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: compactMode ? 15 : 17,
                  fontWeight: 800,
                  color: meta.value ? dotColor : theme.textSecondary,
                  whiteSpace: 'nowrap',
                }}
              >
                {meta.value ?? meta.badge ?? String(placement.index + 1).padStart(2, '0')}
              </span>
            </div>
            {meta.subLabel && !compactMode ? (
              <div
                style={{
                  marginTop: 3,
                  fontFamily: theme.fontBody,
                  fontSize: 17,
                  fontWeight: 600,
                  color: theme.textSecondary,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {meta.subLabel}
              </div>
            ) : null}
          </div>
        );
      })}

      {/* Central Convergence Hub */}
      <div
        style={{
          position: 'absolute',
          left: plan.hub.x,
          top: plan.hub.y,
          width: plan.hub.width,
          height: plan.hub.height,
          padding: compactMode ? '12px 14px' : '18px 16px',
          boxSizing: 'border-box',
          borderRadius: 20,
          background: theme.isDark ? theme.surfaceElevated : '#1C1917',
          border: `2.5px solid ${plan.hub.isLocked ? '#F59E0B' : hubAccent}`,
          boxShadow: plan.hub.isLocked
            ? `0 0 0 7px rgba(245, 158, 11, 0.18), 5px 5px 0px ${hubAccent}`
            : '4px 4px 0px rgba(28, 25, 23, 0.28)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: compactMode ? 6 : 9,
          opacity: hubVisible ? 1 : 0,
          transform: `scale(${hubVisible ? hubPop : 0})`,
        }}
      >
        <span
          style={{
            padding: '3px 11px',
            borderRadius: 999,
            background: plan.hub.isLocked ? '#F59E0B' : 'rgba(255, 255, 255, 0.14)',
            color: plan.hub.isLocked ? '#1C1917' : '#FDE68A',
            fontFamily: theme.fontDisplay,
            fontSize: compactMode ? 15 : 17,
            fontWeight: 900,
            whiteSpace: 'nowrap',
          }}
        >
          {plan.hub.isLocked ? (hub.badgeLocked ?? '✓ 已汇流') : (hub.badgeIdle ?? '汇流中枢')}
        </span>
        <div
          style={{
            fontFamily: theme.fontDisplay,
            fontSize: compactMode ? 24 : 28,
            fontWeight: 900,
            color: '#FFFFFF',
            textAlign: 'center',
            lineHeight: 1.18,
          }}
        >
          {hub.title}
        </div>
        {hub.subtitle ? (
          <div
            style={{
              fontFamily: theme.fontBody,
              fontSize: compactMode ? 16 : 18,
              fontWeight: 700,
              color: '#FDE68A',
              whiteSpace: 'nowrap',
            }}
          >
            {hub.subtitle}
          </div>
        ) : null}
      </div>
    </div>
  );
};
