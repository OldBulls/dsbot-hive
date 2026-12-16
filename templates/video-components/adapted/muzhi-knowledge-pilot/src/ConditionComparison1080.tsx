/**
 * Derived from vendor/muzhi-knowledge-pilot/src/ConditionComparison.tsx
 * Original License: MIT — Copyright (c) 2026 牧之远见（JasperMZ-Zcy）
 * Motion Mechanism Reference: video-shotcraft UnitDotSwarmRegroupV2 (Apache-2.0, Copyright 2026 Wei Yihao)
 * Modified 2026-12-16 by OldBulls:
 * - Scaled to 1080x1920 vertical production canvas with 20:9 safe zone (bottom >= 380px);
 * - Bound to 4 director-cut-studio skin tokens with dark/light contrast safety;
 * - Parameterized dividerLabel, diagramCaption and <= 14-char single-line Chinese subtitle.
 */

import React from 'react';
import { useCurrentFrame } from 'remotion';
import type { SkinId } from '../../_shared/skins.ts';
import { clamp, easeOutCubic, lerp } from '../../_shared/safety.ts';
import {
  computeComparisonDots,
  computeVerticalSafeLayout,
  validateVerticalSubtitle,
} from './layout.ts';
import { createPilotTheme, pilotBackdropCss } from './theme.ts';

export type ComparisonColumn1080 = {
  label: string;
  prompts: string[];
};

export type ConditionComparison1080Props = {
  skinId?: SkinId;
  eyebrow: string;
  title: string;
  left: ComparisonColumn1080;
  right: ComparisonColumn1080;
  evidenceLine: string;
  dividerLabel?: string;
  diagramCaption?: string;
  subtitle?: string;
  strictSubtitle?: boolean;
  safeBottomPx?: number;
  frame?: number;
};

export const ConditionComparison1080: React.FC<ConditionComparison1080Props> = ({
  skinId = 'warm-editorial',
  eyebrow,
  title,
  left,
  right,
  evidenceLine,
  dividerLabel = '对照',
  diagramCaption = '条件分群示意 · 非统计样本',
  subtitle,
  strictSubtitle = true,
  safeBottomPx = 400,
  frame: frameProp,
}) => {
  const ownFrame = useCurrentFrame();
  const frame = frameProp ?? ownFrame;
  const theme = createPilotTheme(skinId);
  const layout = computeVerticalSafeLayout(safeBottomPx);
  const subCheck = validateVerticalSubtitle(subtitle, strictSubtitle);
  const { verified, dots } = computeComparisonDots(frame, layout.contentWidth);

  const columnsTop = layout.top + (subCheck ? 228 : 260);
  const colMinHeight = subCheck ? 446 : 510;
  const svgTop = columnsTop + (subCheck ? 470 : 560);
  const evidenceBottom = subCheck ? layout.subtitleBottomY + 112 : layout.bottom + 24;

  return (
    <div
      data-adapted-component="muzhi-pilot-condition-comparison-1080"
      data-skin={theme.skinId}
      style={{
        position: 'relative',
        width: layout.width,
        height: layout.height,
        overflow: 'hidden',
        background: pilotBackdropCss(theme),
        color: theme.textPrimary,
        fontFamily: theme.fontBody,
      }}
    >
      {/* Header */}
      <div style={{ position: 'absolute', top: layout.top, left: layout.left, right: layout.right }}>
        <div style={{ color: theme.textSecondary, fontSize: 28, fontWeight: 700, letterSpacing: 2 }}>
          {eyebrow}
        </div>
        <div
          style={{
            marginTop: 20,
            fontFamily: theme.fontDisplay,
            fontSize: 68,
            fontWeight: 800,
            lineHeight: 1.18,
            letterSpacing: -1.5,
          }}
        >
          {title}
        </div>
      </div>

      {/* Dual comparison columns */}
      <div
        style={{
          position: 'absolute',
          top: columnsTop,
          left: layout.left,
          right: layout.right,
          display: 'grid',
          gridTemplateColumns: '1fr 68px 1fr',
          alignItems: 'stretch',
          columnGap: 16,
        }}
      >
        {[left, right].map((column, colIdx) => {
          const entry = easeOutCubic(clamp(frame / (18 + colIdx * 8), 0, 1));
          const side = colIdx === 0 ? -1 : 1;
          const accent = colIdx === 0 ? theme.statusDanger : theme.statusSafe;
          return (
            <div
              key={`${colIdx}-${column.label}`}
              style={{
                gridRow: 1,
                gridColumn: colIdx === 0 ? 1 : 3,
                minHeight: colMinHeight,
                padding: '28px 26px',
                background: theme.surface,
                border: `1px solid ${theme.borderSubtle}`,
                borderTop: `6px solid ${accent}`,
                borderRadius: theme.radiusMd,
                boxShadow: theme.cardShadow,
                opacity: lerp(0.25, 1, entry),
                transform: `translateX(${lerp(side * 44, 0, entry)}px)`,
              }}
            >
              <div style={{ color: accent, fontFamily: theme.fontDisplay, fontSize: 38, fontWeight: 800 }}>
                {column.label}
              </div>
              <div style={{ marginTop: 28, display: 'flex', flexDirection: 'column', gap: 22 }}>
                {column.prompts.slice(0, 3).map((prompt, idx) => {
                  const promptIn = clamp((frame - (40 + idx * 13)) / 13, 0, 1);
                  return (
                    <div
                      key={`${idx}-${prompt}`}
                      style={{
                        opacity: promptIn,
                        fontSize: 32,
                        lineHeight: 1.38,
                        fontWeight: 700,
                        color: theme.textPrimary,
                      }}
                    >
                      <span style={{ color: accent, paddingRight: 10 }}>—</span>
                      {prompt}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}

        <div
          style={{
            gridRow: 1,
            gridColumn: 2,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: theme.textSecondary,
            fontSize: 28,
            fontWeight: 800,
          }}
        >
          {dividerLabel}
        </div>
      </div>

      {/* 24-dot schematic regrouping */}
      <div style={{ position: 'absolute', top: svgTop, left: layout.left, color: theme.textSecondary, fontSize: 24, fontWeight: 700 }}>
        {diagramCaption}
      </div>
      <svg
        width={layout.contentWidth}
        height={240}
        viewBox={`0 0 ${layout.contentWidth} 240`}
        style={{ position: 'absolute', left: layout.left, top: svgTop + 26 }}
      >
        <line x1={32} y1={208} x2={layout.contentWidth - 32} y2={208} stroke={theme.borderSubtle} strokeWidth={3} />
        {dots.map((dot, idx) => (
          <circle
            key={idx}
            cx={dot.x}
            cy={dot.y}
            r={9}
            fill={dot.side === 'left' ? theme.statusDanger : theme.statusSafe}
            opacity={0.92}
          />
        ))}
        <line
          x1={Math.round(layout.contentWidth * 0.16)}
          y1={222}
          x2={Math.round(layout.contentWidth * 0.16) + 170 * verified}
          y2={222}
          stroke={theme.statusDanger}
          strokeWidth={6}
        />
        <line
          x1={Math.round(layout.contentWidth * 0.56)}
          y1={222}
          x2={Math.round(layout.contentWidth * 0.56) + 170 * verified}
          y2={222}
          stroke={theme.statusSafe}
          strokeWidth={6}
        />
      </svg>

      {/* Bottom evidence bar inside safe zone */}
      <div
        style={{
          position: 'absolute',
          left: layout.left,
          right: layout.right,
          bottom: evidenceBottom,
          minHeight: 108,
          display: 'flex',
          alignItems: 'center',
          padding: '16px 28px',
          borderRadius: theme.radiusSm,
          background: verified > 0 ? theme.surface : theme.surfaceElevated,
          color: theme.textPrimary,
          border: `1px solid ${theme.borderSubtle}`,
          borderLeft: `8px solid ${theme.accentPrimary}`,
          opacity: Math.max(0.32, verified),
          fontSize: 34,
          lineHeight: 1.36,
          fontWeight: 800,
          boxShadow: theme.cardShadow,
        }}
      >
        {evidenceLine}
      </div>

      {/* Optional <= 14-char single-line subtitle */}
      {subCheck ? (
        <div
          data-subtitle-chars={subCheck.charCount}
          style={{
            position: 'absolute',
            left: layout.left,
            right: layout.right,
            bottom: layout.subtitleBottomY,
            display: 'flex',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              padding: '14px 32px',
              borderRadius: theme.radiusSm,
              background: theme.isDark ? 'rgba(0, 0, 0, 0.78)' : 'rgba(28, 25, 23, 0.88)',
              color: '#FFFFFF',
              fontSize: 48,
              fontWeight: 700,
              lineHeight: 1.2,
              whiteSpace: 'nowrap',
            }}
          >
            {subCheck.text}
          </div>
        </div>
      ) : null}
    </div>
  );
};
