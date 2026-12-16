/**
 * Derived from vendor/muzhi-knowledge-pilot/src/LayeredQuestionCard.tsx
 * Original License: MIT — Copyright (c) 2026 牧之远见（JasperMZ-Zcy）
 * Motion Mechanism Reference: video-shotcraft MultiplaneReal (Apache-2.0, Copyright 2026 Wei Yihao)
 * Modified 2026-12-16 by OldBulls:
 * - Scaled from 720x1280 preview to 1080x1920 vertical production canvas;
 * - Bound to director-cut-studio 4 skin tokens (alert-ledger / clean-product-glass / obsidian-terminal / warm-editorial);
 * - Enforced 20:9 fullscreen safe zone (top >= 140px, bottom >= 380px, right >= 120px);
 * - Added optional single-line Chinese subtitle strip enforced at <= 14 chars.
 */

import React from 'react';
import { useCurrentFrame } from 'remotion';
import type { SkinId } from '../../_shared/skins.ts';
import { clamp, easeOutCubic, lerp } from '../../_shared/safety.ts';
import {
  computeParallaxDrifts,
  computeVerticalSafeLayout,
  validateVerticalSubtitle,
} from './layout.ts';
import { createPilotTheme, pilotBackdropCss } from './theme.ts';

export type LayeredQuestionCard1080Props = {
  skinId?: SkinId;
  eyebrow: string;
  title: string;
  lead: string;
  prompts: string[];
  /** Optional single-line Chinese subtitle (<= 14 chars after stripping trailing punctuation). */
  subtitle?: string;
  /** Enforces strict throw when subtitle exceeds 14 chars (default true). */
  strictSubtitle?: boolean;
  /** Reserved bottom safe area in px (clamped to >= 380px for 20:9 + Douyin/Channels UI). */
  safeBottomPx?: number;
  /** Optional frame override for deterministic testing outside Remotion Sequence. */
  frame?: number;
};

export const LayeredQuestionCard1080: React.FC<LayeredQuestionCard1080Props> = ({
  skinId = 'warm-editorial',
  eyebrow,
  title,
  lead,
  prompts,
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
  const safePrompts = prompts.slice(0, 3);
  const {
    backgroundDrift,
    middleDrift,
    foregroundDrift,
    titleIn,
    titleY,
    questionDraw,
  } = computeParallaxDrifts(frame);

  return (
    <div
      data-adapted-component="muzhi-pilot-layered-question-1080"
      data-skin={theme.skinId}
      style={{
        width: layout.width,
        height: layout.height,
        position: 'relative',
        overflow: 'hidden',
        background: pilotBackdropCss(theme),
        color: theme.textPrimary,
        fontFamily: theme.fontBody,
      }}
    >
      {/* Layer 1: Background frame plane */}
      <div
        style={{
          position: 'absolute',
          inset: -90,
          transform: `translateX(${backgroundDrift}px)`,
          border: `1px solid ${theme.borderSubtle}`,
          background: theme.glassOverlay,
          opacity: 0.45,
        }}
      />

      {/* Layer 2: Mid-ground rotated reading sheet */}
      <div
        style={{
          position: 'absolute',
          width: layout.contentWidth + 40,
          height: Math.min(1180, layout.contentHeight + 20),
          left: layout.left + 20,
          top: layout.top + 160,
          transform: `translateX(${middleDrift}px) rotate(-2.5deg)`,
          background: theme.surface,
          border: `1px solid ${theme.borderSubtle}`,
          borderRadius: theme.radiusMd,
          boxShadow: theme.cardShadow,
        }}
      />

      {/* Layer 3: Foreground content strictly bounded inside 20:9 safe zone */}
      <div
        style={{
          position: 'absolute',
          top: layout.top,
          left: layout.left,
          right: layout.right,
          bottom: layout.bottom,
          display: 'flex',
          flexDirection: 'column',
          opacity: titleIn,
          transform: `translateY(${titleY}px)`,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 16,
            color: theme.textSecondary,
            fontSize: 28,
            fontWeight: 700,
            letterSpacing: 2,
          }}
        >
          <span style={{ width: 38, height: 4, background: theme.accentPrimary, borderRadius: 2 }} />
          <span>{eyebrow}</span>
        </div>

        <div
          style={{
            marginTop: 34,
            fontFamily: theme.fontDisplay,
            fontSize: 74,
            lineHeight: 1.18,
            fontWeight: 800,
            letterSpacing: -1.5,
          }}
        >
          {title}
        </div>

        <div
          style={{
            marginTop: 28,
            fontSize: 38,
            lineHeight: 1.5,
            color: theme.textSecondary,
            fontWeight: 600,
          }}
        >
          {lead}
        </div>

        <div
          style={{
            position: 'relative',
            marginTop: 58,
            minHeight: 480,
            transform: `translateX(${foregroundDrift}px)`,
          }}
        >
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              color: theme.accentPrimary,
              fontFamily: theme.fontDisplay,
              fontSize: 220,
              lineHeight: 0.9,
              fontWeight: 800,
              opacity: 0.2 + questionDraw * 0.8,
            }}
          >
            ?
          </div>
          <div
            style={{
              position: 'absolute',
              left: 148,
              top: 40,
              right: 0,
              height: 4,
              background: theme.accentPrimary,
              transform: `scaleX(${questionDraw})`,
              transformOrigin: 'left center',
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: 148,
              top: 84,
              right: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 24,
            }}
          >
            {safePrompts.map((prompt, index) => {
              const promptIn = easeOutCubic(clamp((frame - (32 + index * 15)) / 15, 0, 1));
              const promptX = lerp(72, 0, promptIn);
              return (
                <div
                  key={`${index}-${prompt}`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 20,
                    opacity: promptIn,
                    transform: `translateX(${promptX}px)`,
                    minHeight: 96,
                    padding: '12px 28px',
                    background: theme.surface,
                    border: `1px solid ${theme.borderSubtle}`,
                    borderLeft: `6px solid ${index === 1 ? theme.accentPrimary : theme.accentSecondary}`,
                    borderRadius: theme.radiusSm,
                    fontSize: 40,
                    fontWeight: 800,
                    boxShadow: theme.cardShadow,
                  }}
                >
                  <span style={{ color: theme.accentPrimary, fontFamily: theme.fontMono, fontSize: 28 }}>
                    0{index + 1}
                  </span>
                  <span>{prompt}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Optional single-line Chinese subtitle (<= 14 chars, placed above bottom 380px safe line) */}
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
