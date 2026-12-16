/**
 * Skin-wrapped polar contour morph adapter around vendor/muzhi-semantic-actions/src/PolarContourMorph.tsx.
 * Upstream License: MIT — Copyright (c) 2026 牧之远见（JasperMZ-Zcy）
 * Adapted 2026-12-16 by OldBulls: preserves untouched PolarContourMorph radial interpolation & validation
 * while binding 4 director-cut-studio skins, landscape/vertical 20:9 safe zones, normalized axis score
 * resampling, before/after state legend, and optional <=14/<=20-char single-line Chinese subtitle bar.
 */

import React from 'react';
import { PolarContourMorph } from '../../../vendor/muzhi-semantic-actions/src/PolarContourMorph.tsx';
import { resolveSkinTokens, type SkinId } from '../../_shared/skins.ts';
import { clamp, smoothstep, type AspectOrientation } from '../../_shared/safety.ts';
import { buildPolarContourPlan } from './layout.ts';

export type PolarContourMorphStageProps = {
  frame: number;
  eyebrow?: string;
  title: string;
  fromLabel: string;
  toLabel: string;
  /** Optional dimension names shown around the stage when using axis scores. */
  axisLabels?: string[];
  /** Friendly normalized scores in (0, 1] (3-16 axes). Either provide scores OR raw radii. */
  fromScores?: number[];
  toScores?: number[];
  /** Raw positive radial samples (16-256). */
  fromRadii?: number[];
  toRadii?: number[];
  sampleCount?: number;
  caption?: string;
  orientation?: AspectOrientation;
  skinId?: SkinId;
  morphStartFrame?: number;
  morphDurationFrames?: number;
  readingHoldFrames?: number;
  safeBottomPx?: number;
  /** Optional single-line Chinese subtitle (<= 14 vertical / <= 20 landscape). */
  subtitle?: string;
  strictSubtitle?: boolean;
};

export const PolarContourMorphStage: React.FC<PolarContourMorphStageProps> = ({
  frame,
  eyebrow = '能力轮廓对比',
  title,
  fromLabel,
  toLabel,
  axisLabels = [],
  fromScores,
  toScores,
  fromRadii,
  toRadii,
  sampleCount = 64,
  caption,
  orientation = 'landscape',
  skinId = 'obsidian-terminal',
  morphStartFrame = 18,
  morphDurationFrames = 34,
  readingHoldFrames = 32,
  safeBottomPx,
  subtitle,
  strictSubtitle = true,
}) => {
  const skin = resolveSkinTokens(skinId);
  const plan = buildPolarContourPlan({
    orientation,
    fromScores,
    toScores,
    fromRadii,
    toRadii,
    sampleCount,
    morphStartFrame,
    morphDurationFrames,
    readingHoldFrames,
    safeBottomPx,
    subtitle,
    strictSubtitle,
  });

  const progress = smoothstep(
    clamp((frame - plan.events.morphStart) / (plan.events.morphEnd - plan.events.morphStart), 0, 1),
  );
  const isTargetState = progress >= 0.5;
  const fillTint = skin.isDark
    ? `${skin.accentPrimary}38`
    : `${skin.accentPrimary}2E`;

  return (
    <div
      data-adapted-component="muzhi-polar-contour-morph-stage"
      data-skin={skin.id}
      data-orientation={orientation}
      style={{
        position: 'relative',
        width: plan.width,
        height: plan.height,
        background: skin.canvasBg,
        color: skin.textPrimary,
        fontFamily: skin.fontBody,
        overflow: 'hidden',
      }}
    >
      {/* Header inside safe zone */}
      <div
        style={{
          position: 'absolute',
          left: plan.headerRect.x,
          top: plan.headerRect.y,
          width: plan.headerRect.width,
          height: plan.headerRect.height,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            color: skin.accentPrimary,
            fontFamily: skin.fontMono,
            fontSize: 24,
            fontWeight: 700,
            letterSpacing: 1.4,
          }}
        >
          <span style={{ width: 28, height: 4, borderRadius: 2, background: skin.accentPrimary }} />
          <span>{eyebrow}</span>
        </div>
        <div
          style={{
            marginTop: 10,
            fontFamily: skin.fontDisplay,
            fontSize: orientation === 'vertical' ? 54 : 48,
            fontWeight: 800,
            lineHeight: 1.18,
            color: skin.textPrimary,
          }}
        >
          {title}
        </div>
      </div>

      {/* Main stage card strictly inside safe zone */}
      <div
        style={{
          position: 'absolute',
          left: plan.stageRect.x,
          top: plan.stageRect.y,
          width: plan.stageRect.width,
          height: plan.stageRect.height,
          background: skin.surface,
          border: `1px solid ${skin.borderSubtle}`,
          borderTop: `5px solid ${skin.accentPrimary}`,
          borderRadius: skin.borderRadius.lg,
          boxShadow: skin.shadowElevation.card,
          boxSizing: 'border-box',
          padding: orientation === 'vertical' ? '28px 24px' : '24px 36px',
          display: 'flex',
          flexDirection: orientation === 'vertical' ? 'column' : 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: orientation === 'vertical' ? 20 : 36,
        }}
      >
        {/* Polar SVG Canvas wrapping untouched upstream PolarContourMorph */}
        <div
          style={{
            position: 'relative',
            width: plan.svgWidth,
            height: plan.svgHeight,
            flex: 'none',
            borderRadius: skin.borderRadius.md,
            overflow: 'hidden',
            border: `1px solid ${skin.borderSubtle}`,
            background: skin.surfaceElevated,
          }}
        >
          <PolarContourMorph
            frame={frame}
            width={plan.svgWidth}
            height={plan.svgHeight}
            center={plan.center}
            fromRadii={plan.fromRadii}
            toRadii={plan.toRadii}
            events={plan.events}
            theme={{
              paper: skin.surfaceElevated,
              fill: fillTint,
              stroke: skin.accentPrimary,
              ink: skin.textPrimary,
            }}
          />

          {/* Subtle reference rings + optional axis spoke labels layered cleanly over SVG */}
          <svg
            width={plan.svgWidth}
            height={plan.svgHeight}
            viewBox={`0 0 ${plan.svgWidth} ${plan.svgHeight}`}
            style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
          >
            {[0.33, 0.66, 1].map((ratio) => (
              <circle
                key={ratio}
                cx={plan.center.x}
                cy={plan.center.y}
                r={plan.maxRadiusPx * ratio}
                fill="none"
                stroke={skin.borderSubtle}
                strokeWidth={1.5}
                strokeDasharray={ratio < 1 ? '4 6' : undefined}
              />
            ))}
            {axisLabels.map((lbl, idx) => {
              const angle = (idx * Math.PI * 2) / axisLabels.length;
              const spokeX = plan.center.x + plan.maxRadiusPx * Math.cos(angle);
              const spokeY = plan.center.y + plan.maxRadiusPx * Math.sin(angle);
              const labelR = plan.maxRadiusPx + 20;
              const lx = plan.center.x + labelR * Math.cos(angle);
              const ly = plan.center.y + labelR * Math.sin(angle);
              return (
                <g key={`${idx}-${lbl}`}>
                  <line
                    x1={plan.center.x}
                    y1={plan.center.y}
                    x2={spokeX}
                    y2={spokeY}
                    stroke={skin.borderSubtle}
                    strokeWidth={1}
                  />
                  <circle cx={spokeX} cy={spokeY} r={3} fill={skin.accentSecondary} />
                  <text
                    x={lx}
                    y={ly + 6}
                    textAnchor={Math.cos(angle) > 0.25 ? 'start' : Math.cos(angle) < -0.25 ? 'end' : 'middle'}
                    fontSize={20}
                    fontWeight={700}
                    fill={skin.textSecondary}
                    fontFamily={skin.fontBody}
                  >
                    {lbl}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Right / Bottom State Readout Panel */}
        <div
          style={{
            flex: 1,
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            gap: 20,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div
              style={{
                padding: '16px 22px',
                borderRadius: skin.borderRadius.md,
                background: !isTargetState ? skin.surfaceElevated : 'transparent',
                border: `2px solid ${!isTargetState ? skin.accentSecondary : skin.borderSubtle}`,
                opacity: !isTargetState ? 1 : 0.55,
              }}
            >
              <div style={{ fontSize: 22, color: skin.textSecondary, fontFamily: skin.fontMono, fontWeight: 700 }}>
                形态 A · 起点
              </div>
              <div style={{ marginTop: 6, fontSize: 32, fontWeight: 800, color: skin.textPrimary }}>
                {fromLabel}
              </div>
            </div>

            <div
              style={{
                padding: '16px 22px',
                borderRadius: skin.borderRadius.md,
                background: isTargetState ? skin.surfaceElevated : 'transparent',
                border: `2px solid ${isTargetState ? skin.accentPrimary : skin.borderSubtle}`,
                opacity: isTargetState ? 1 : 0.55,
              }}
            >
              <div style={{ fontSize: 22, color: skin.accentPrimary, fontFamily: skin.fontMono, fontWeight: 700 }}>
                形态 B · 切换后
              </div>
              <div style={{ marginTop: 6, fontSize: 32, fontWeight: 800, color: skin.textPrimary }}>
                {toLabel}
              </div>
            </div>
          </div>

          {/* Progress indicator */}
          <div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontSize: 22,
                color: skin.textSecondary,
                fontFamily: skin.fontMono,
                marginBottom: 8,
              }}
            >
              <span>轮廓形变进度</span>
              <span style={{ color: skin.accentPrimary, fontWeight: 800 }}>{Math.round(progress * 100)}%</span>
            </div>
            <div style={{ height: 10, borderRadius: 999, background: skin.borderSubtle, overflow: 'hidden' }}>
              <div
                style={{
                  width: `${Math.round(progress * 100)}%`,
                  height: '100%',
                  background: skin.accentPrimary,
                  borderRadius: 999,
                }}
              />
            </div>
          </div>

          {caption ? (
            <div style={{ fontSize: 26, lineHeight: 1.45, color: skin.textSecondary, fontWeight: 600 }}>
              {caption}
            </div>
          ) : null}
        </div>
      </div>

      {/* Optional <=14/<=20-char single-line Chinese subtitle inside safe zone */}
      {plan.subtitleCheck ? (
        <div
          data-subtitle-chars={plan.subtitleCheck.charCount}
          style={{
            position: 'absolute',
            left: plan.safe.left,
            right: plan.safe.right,
            bottom: plan.safe.subtitleBottom,
            display: 'flex',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              padding: '12px 30px',
              borderRadius: skin.borderRadius.sm,
              background: skin.isDark ? 'rgba(0, 0, 0, 0.82)' : 'rgba(18, 19, 24, 0.88)',
              borderBottom: `4px solid ${skin.accentPrimary}`,
              color: '#FFFFFF',
              fontFamily: skin.fontDisplay,
              fontSize: 48,
              fontWeight: 700,
              lineHeight: 1.18,
              whiteSpace: 'nowrap',
            }}
          >
            {plan.subtitleCheck.text}
          </div>
        </div>
      ) : null}
    </div>
  );
};
