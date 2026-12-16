/**
 * Derived from vendor/video-shotcraft/assets/lib/DigitRoll.tsx.
 * Original License: Apache-2.0 — Copyright 2026 Wei Yihao.
 * Modified 2026-12-16 by OldBulls under Apache-2.0 (NOT relicensed to MIT):
 * - Bound to director-cut-studio 4 skin tokens (alert-ledger / obsidian-terminal / warm-editorial / clean-product-glass);
 * - Added headline, Chinese unit suffix, post-settle delta pill badge (danger/safe/accent), footnote,
 *   and horizontal/vertical 20:9 safe-zone layout.
 */

import React from 'react';
import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { resolveSkinTokens, type SkinId } from '../../_shared/skins.ts';
import { resolveSafeZone, type AspectOrientation } from '../../_shared/safety.ts';
import { computeDigitRollColumns, DIGITS } from './hud-math.ts';

export type DeltaTone = 'danger' | 'safe' | 'accent';

export type MetricDigitHeroProps = {
  headline: string;
  value: string;
  unit?: string;
  deltaBadge?: string;
  deltaTone?: DeltaTone;
  footnote?: string;
  skinId?: SkinId;
  orientation?: AspectOrientation;
  fontSize?: number;
  delayFrames?: number;
  staggerFrames?: number;
  rollDurationFrames?: number;
  safeBottomPx?: number;
  frame?: number;
};

export const MetricDigitHero: React.FC<MetricDigitHeroProps> = ({
  headline,
  value,
  unit = '',
  deltaBadge,
  deltaTone = 'danger',
  footnote,
  skinId = 'alert-ledger',
  orientation = 'vertical',
  fontSize,
  delayFrames = 0,
  staggerFrames = 4,
  rollDurationFrames = 22,
  safeBottomPx,
  frame: frameProp,
}) => {
  const ownFrame = useCurrentFrame();
  const frame = frameProp ?? ownFrame;
  const skin = resolveSkinTokens(skinId);
  const safe = resolveSafeZone(orientation, safeBottomPx);
  const numSize = fontSize ?? (orientation === 'vertical' ? skin.typographyScale1080p.heroNumberPx + 18 : skin.typographyScale1080p.heroNumberPx + 24);

  const roll = computeDigitRollColumns({
    value,
    frame,
    fontSizePx: numSize,
    delayFrames,
    staggerFrames,
    rollDurationFrames,
  });

  const deltaColor =
    deltaTone === 'safe'
      ? skin.statusSafe
      : deltaTone === 'danger'
        ? skin.statusDanger
        : skin.accentPrimary;

  return (
    <AbsoluteFill
      data-adapted-component="shotcraft-metric-digit-hero"
      data-skin={skin.id}
      style={{
        backgroundColor: skin.canvasBg,
        color: skin.textPrimary,
        fontFamily: skin.fontBody,
      }}
    >
      <div
        style={{
          position: 'absolute',
          top: safe.top,
          left: safe.left,
          right: safe.right,
          bottom: safe.bottom,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: orientation === 'vertical' ? 880 : 1240,
            padding: orientation === 'vertical' ? '56px 46px' : '64px 72px',
            background: skin.surface,
            border: `1px solid ${skin.borderSubtle}`,
            borderTop: `6px solid ${skin.accentPrimary}`,
            borderRadius: skin.borderRadius.lg,
            boxShadow: skin.shadowElevation.card,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: 28,
          }}
        >
          <div
            style={{
              fontFamily: skin.fontDisplay,
              fontSize: orientation === 'vertical' ? 46 : 48,
              fontWeight: 800,
              lineHeight: 1.2,
              color: skin.textSecondary,
            }}
          >
            {headline}
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'baseline',
              flexWrap: 'wrap',
              gap: 16,
            }}
          >
            <span
              style={{
                display: 'inline-flex',
                overflow: 'hidden',
                height: roll.lineHeightPx,
                verticalAlign: 'bottom',
                fontFamily: skin.fontMono,
                fontWeight: 900,
              }}
            >
              {roll.columns.map((col, idx) => {
                if (!col.isDigit) {
                  return (
                    <span
                      key={idx}
                      style={{
                        fontSize: numSize,
                        lineHeight: `${roll.lineHeightPx}px`,
                        color: skin.accentPrimary,
                      }}
                    >
                      {col.char}
                    </span>
                  );
                }
                return (
                  <span key={idx} style={{ display: 'inline-block', height: roll.lineHeightPx }}>
                    <span style={{ display: 'block', transform: `translateY(${-col.offsetPx}px)` }}>
                      {(DIGITS + DIGITS).split('').map((d, j) => (
                        <span
                          key={j}
                          style={{
                            display: 'block',
                            fontSize: numSize,
                            lineHeight: `${roll.lineHeightPx}px`,
                            color: skin.accentPrimary,
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {d}
                        </span>
                      ))}
                    </span>
                  </span>
                );
              })}
            </span>

            {unit ? (
              <span
                style={{
                  fontFamily: skin.fontDisplay,
                  fontSize: Math.round(numSize * 0.44),
                  fontWeight: 800,
                  color: skin.textPrimary,
                }}
              >
                {unit}
              </span>
            ) : null}
          </div>

          {deltaBadge ? (
            <div
              data-delta-tone={deltaTone}
              style={{
                opacity: roll.deltaBadgeOpacity,
                transform: `translateY(${(1 - roll.deltaBadgeOpacity) * 10}px)`,
                padding: '12px 26px',
                borderRadius: skin.borderRadius.pill,
                background: deltaColor,
                color: '#FFFFFF',
                fontFamily: skin.fontDisplay,
                fontSize: 34,
                fontWeight: 800,
                letterSpacing: 0.5,
              }}
            >
              {deltaBadge}
            </div>
          ) : null}

          {footnote ? (
            <div
              style={{
                paddingTop: 18,
                width: '100%',
                borderTop: `1px solid ${skin.borderSubtle}`,
                fontSize: 28,
                lineHeight: 1.4,
                color: skin.textSecondary,
                fontWeight: 500,
              }}
            >
              {footnote}
            </div>
          ) : null}
        </div>
      </div>
    </AbsoluteFill>
  );
};
