/**
 * Skin-wrapped unit particle fill adapter around vendor/muzhi-semantic-actions/src/CountParticleFill.tsx.
 * Upstream License: MIT — Copyright (c) 2026 牧之远见（JasperMZ-Zcy）
 * Adapted 2026-12-16 by OldBulls: preserves untouched CountParticleFill strict grain-unit math &
 * measured-source SHA-256 format check only (validates 64-hex string syntax without reading or
 * hashing source files at render time), while adding 4 director-cut-studio skin tokens, landscape/vertical
 * 20:9 safe zones, themed column palette, and optional <=14/<=20-char single-line Chinese subtitle bar.
 */

import React from 'react';
import { CountParticleFill } from '../../../vendor/muzhi-semantic-actions/src/CountParticleFill.tsx';
import { resolveSkinTokens, type SkinId } from '../../_shared/skins.ts';
import type { AspectOrientation } from '../../_shared/safety.ts';
import { buildCountParticlePlan, type CountParticleColumnInput } from './layout.ts';

export type CountParticleFillStageProps = {
  frame: number;
  eyebrow?: string;
  title: string;
  layout?: 'classic' | 'unit-columns';
  columns: CountParticleColumnInput[];
  particleValue: number;
  unit: string;
  basis: string;
  dataStatus: 'measured' | 'illustrative';
  sourcePath?: string;
  sourceSha256?: string;
  orientation?: AspectOrientation;
  skinId?: SkinId;
  fallStartFrame?: number;
  fallDurationFrames?: number;
  readingHoldFrames?: number;
  safeBottomPx?: number;
  /** Optional single-line Chinese subtitle (<= 14 vertical / <= 20 landscape). */
  subtitle?: string;
  strictSubtitle?: boolean;
};

export const CountParticleFillStage: React.FC<CountParticleFillStageProps> = ({
  frame,
  eyebrow = '量化颗粒拆解',
  title,
  layout = 'classic',
  columns,
  particleValue,
  unit,
  basis,
  dataStatus,
  sourcePath,
  sourceSha256,
  orientation = 'landscape',
  skinId = 'alert-ledger',
  fallStartFrame = 10,
  fallDurationFrames = 42,
  readingHoldFrames = 30,
  safeBottomPx,
  subtitle,
  strictSubtitle = true,
}) => {
  const skin = resolveSkinTokens(skinId);
  const plan = buildCountParticlePlan({
    orientation,
    layout,
    columns,
    particleValue,
    unit,
    basis,
    dataStatus,
    sourcePath,
    sourceSha256,
    fallStartFrame,
    fallDurationFrames,
    readingHoldFrames,
    safeBottomPx,
    subtitle,
    strictSubtitle,
  });

  const palette = [skin.accentPrimary, skin.accentSecondary, skin.statusSafe, skin.statusDanger, skin.textSecondary];
  const themedColumns = columns.map((col, idx) => ({
    ...col,
    color: col.color ?? palette[idx % palette.length],
  }));

  return (
    <div
      data-adapted-component="muzhi-count-particle-fill-stage"
      data-skin={skin.id}
      data-orientation={orientation}
      data-layout={plan.layout}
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
      {/* Header inside top safe zone */}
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
            justifyContent: 'space-between',
            gap: 16,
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
          <span
            style={{
              padding: '6px 18px',
              borderRadius: skin.borderRadius.pill,
              background: dataStatus === 'measured' ? skin.statusSafe : skin.surfaceElevated,
              color: dataStatus === 'measured' ? '#FFFFFF' : skin.textSecondary,
              border: `1px solid ${skin.borderSubtle}`,
              fontFamily: skin.fontMono,
              fontSize: 20,
              fontWeight: 700,
            }}
          >
            {dataStatus === 'measured' ? '实测口径 · 来源哈希仅格式校验' : '教学示意口径'} · 共 {plan.totalGrains} 粒
          </span>
        </div>

        <div
          style={{
            marginTop: 10,
            fontFamily: skin.fontDisplay,
            fontSize: orientation === 'vertical' ? 52 : 46,
            fontWeight: 800,
            lineHeight: 1.18,
            color: skin.textPrimary,
          }}
        >
          {title}
        </div>
      </div>

      {/* Card wrapping untouched upstream CountParticleFill strictly above safe bottom */}
      <div
        style={{
          position: 'absolute',
          left: plan.svgRect.x,
          top: plan.svgRect.y,
          width: plan.svgRect.width,
          height: plan.svgRect.height,
          borderRadius: skin.borderRadius.lg,
          border: `1px solid ${skin.borderSubtle}`,
          borderTop: `5px solid ${skin.accentPrimary}`,
          boxShadow: skin.shadowElevation.card,
          overflow: 'hidden',
          background: skin.surface,
        }}
      >
        <CountParticleFill
          frame={frame}
          width={plan.svgRect.width}
          height={plan.svgRect.height}
          layout={plan.layout}
          columns={themedColumns}
          particleValue={particleValue}
          unit={unit}
          basis={basis}
          dataStatus={dataStatus}
          sourcePath={sourcePath}
          sourceSha256={sourceSha256}
          events={plan.events}
          theme={{
            paper: skin.surface,
            ink: skin.textPrimary,
            accent: skin.accentPrimary,
          }}
        />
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
