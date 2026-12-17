/**
 * BigNumberHighlight — Neo-editorial color-block big number highlight card
 * with smooth counter roll, spring stamp accent, unit/label hierarchy, and
 * optional methodology/disclaimer sub-note bar ("口径小字").
 *
 * Supports `hero` (large featured card) and `compact` (side-by-side / stacked dual metric)
 * across both 9:16 and 16:9 stages.
 *
 * MIT License — Copyright (c) 2026 OldBulls.
 */

import React from 'react';
import { spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { computeBigNumberState, lerp } from './flow-math.ts';
import {
  type AspectPreset,
  type ComponentSkinId,
  resolveComponentTheme,
} from './tokens.ts';

export type BigNumberVariant = 'hero' | 'compact';

export type BigNumberHighlightProps = {
  /** Final target numeric value */
  value: number;
  /** Starting numeric value for counter roll (default 0) */
  fromValue?: number;
  /** Unit text displayed beside or right of the color block (e.g. "分钟 / 日", "ms", "篇") */
  unit: string;
  /** Primary descriptive label / headline */
  label: string;
  /** Optional eyebrow badge above unit/label */
  eyebrow?: string;
  /** Optional secondary subtitle below unit */
  subLabel?: string;
  /** Optional methodology / calculation formula small note (口径说明) */
  methodologyNote?: string;
  /** Optional right-aligned disclaimer pill (e.g. "分项估算 · 非实测" or "P95 压测口径") */
  disclaimerTag?: string;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  accentColor?: string;
  skinId?: ComponentSkinId;
  aspect?: AspectPreset;
  variant?: BigNumberVariant;
  startFrame?: number;
  rollDurationFrames?: number;
  stampAtFrame?: number;
  freezeAtFrame?: number;
  style?: React.CSSProperties;
};

export const BigNumberHighlight: React.FC<BigNumberHighlightProps> = ({
  value,
  fromValue = 0,
  unit,
  label,
  eyebrow,
  subLabel,
  methodologyNote,
  disclaimerTag,
  decimals = 0,
  prefix = '',
  suffix = '',
  accentColor,
  skinId = 'warm-editorial',
  aspect = '9:16',
  variant = 'hero',
  startFrame = 0,
  rollDurationFrames = 20,
  stampAtFrame,
  freezeAtFrame,
  style,
}) => {
  const rawFrame = useCurrentFrame();
  const frame = freezeAtFrame !== undefined ? Math.min(rawFrame, freezeAtFrame) : rawFrame;
  const { fps } = useVideoConfig();
  const theme = resolveComponentTheme(skinId);
  const blockColor = accentColor ?? theme.accentPrimary;

  const state = computeBigNumberState({
    frame,
    value,
    fromValue,
    startFrame,
    rollDurationFrames,
    stampAtFrame,
    decimals,
    prefix,
    suffix,
  });

  const stampPop = spring({
    frame: state.stampFrameOffset,
    fps,
    config: { damping: 14, stiffness: 215, mass: 0.8 },
  });
  const blockScale = state.isStamped ? lerp(0.93, 1.0, stampPop) : 0.97;

  if (variant === 'compact') {
    return (
      <div
        data-component="BigNumberHighlight"
        data-variant="compact"
        style={{
          width: '100%',
          padding: aspect === '16:9' ? '22px 28px' : '22px 26px',
          boxSizing: 'border-box',
          borderRadius: 22,
          background: theme.surface,
          border: `2.5px solid ${theme.inkBorder}`,
          boxShadow: `6px 6px 0px ${theme.inkBorder}`,
          display: 'flex',
          alignItems: 'center',
          gap: 24,
          opacity: state.enterProgress,
          transform: `translateY(${lerp(16, 0, state.enterProgress)}px)`,
          ...style,
        }}
      >
        <div
          style={{
            minWidth: aspect === '16:9' ? 186 : 188,
            height: aspect === '16:9' ? 138 : 142,
            padding: '0 20px',
            boxSizing: 'border-box',
            borderRadius: 18,
            background: blockColor,
            border: `2.5px solid ${theme.inkBorder}`,
            boxShadow: `4px 4px 0px ${theme.inkBorder}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontFamily: theme.fontDisplay,
            fontSize: aspect === '16:9' ? 88 : 94,
            fontWeight: 900,
            color: '#FFFFFF',
            fontVariantNumeric: 'tabular-nums',
            transform: `scale(${blockScale})`,
            flexShrink: 0,
          }}
        >
          {state.formattedValue}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 7, minWidth: 0, flex: 1 }}>
          {eyebrow ? (
            <span
              style={{
                alignSelf: 'flex-start',
                padding: '3px 12px',
                borderRadius: 999,
                background: `${blockColor}20`,
                color: blockColor,
                fontFamily: theme.fontDisplay,
                fontSize: 19,
                fontWeight: 800,
                whiteSpace: 'nowrap',
              }}
            >
              {eyebrow}
            </span>
          ) : null}
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'nowrap' }}>
            <span
              style={{
                fontFamily: theme.fontDisplay,
                fontSize: 42,
                fontWeight: 900,
                color: theme.textPrimary,
                lineHeight: 1.1,
                whiteSpace: 'nowrap',
              }}
            >
              {unit}
            </span>
            <span
              style={{
                fontFamily: theme.fontDisplay,
                fontSize: 23,
                fontWeight: 800,
                color: theme.textSecondary,
                whiteSpace: 'nowrap',
              }}
            >
              {label}
            </span>
          </div>
          {subLabel || methodologyNote ? (
            <div
              style={{
                fontFamily: theme.fontBody,
                fontSize: 21,
                fontWeight: 700,
                color: theme.textSecondary,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {methodologyNote ?? subLabel}
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div
      data-component="BigNumberHighlight"
      data-variant="hero"
      style={{
        width: '100%',
        padding: aspect === '16:9' ? '32px 38px' : '34px 38px',
        boxSizing: 'border-box',
        borderRadius: 26,
        background: theme.surface,
        border: `2.5px solid ${theme.inkBorder}`,
        boxShadow: `7px 7px 0px ${theme.inkBorder}`,
        opacity: state.enterProgress,
        transform: `translateY(${lerp(20, 0, state.enterProgress)}px)`,
        ...style,
      }}
    >
      {eyebrow ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <span
            style={{
              padding: '6px 16px',
              borderRadius: 999,
              background: theme.isDark ? theme.surfaceElevated : '#1C1917',
              color: '#FEF3C7',
              fontFamily: theme.fontDisplay,
              fontSize: 21,
              fontWeight: 800,
              whiteSpace: 'nowrap',
            }}
          >
            {eyebrow}
          </span>
        </div>
      ) : null}

      <div
        style={{
          fontFamily: theme.fontDisplay,
          fontSize: aspect === '16:9' ? 40 : 44,
          lineHeight: 1.18,
          fontWeight: 900,
          color: theme.textPrimary,
          letterSpacing: -0.6,
        }}
      >
        {label}
      </div>

      <div
        style={{
          marginTop: 22,
          display: 'flex',
          alignItems: 'baseline',
          gap: 22,
          transform: `scale(${blockScale})`,
          transformOrigin: 'left center',
        }}
      >
        <div
          style={{
            padding: '10px 32px 12px',
            borderRadius: 20,
            background: state.isStamped ? blockColor : '#1C1917',
            border: `2.5px solid ${theme.inkBorder}`,
            boxShadow: `5px 5px 0px ${theme.inkBorder}`,
            fontFamily: theme.fontDisplay,
            fontSize: aspect === '16:9' ? 112 : 122,
            lineHeight: 1.0,
            fontWeight: 900,
            color: '#FFFFFF',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          {state.formattedValue}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span
            style={{
              fontFamily: theme.fontDisplay,
              fontSize: aspect === '16:9' ? 44 : 48,
              fontWeight: 900,
              color: theme.textPrimary,
              lineHeight: 1.1,
              whiteSpace: 'nowrap',
            }}
          >
            {unit}
          </span>
          {subLabel ? (
            <span
              style={{
                fontFamily: theme.fontBody,
                fontSize: 23,
                fontWeight: 700,
                color: blockColor,
                whiteSpace: 'nowrap',
              }}
            >
              {subLabel}
            </span>
          ) : null}
        </div>
      </div>

      {methodologyNote || disclaimerTag ? (
        <div
          style={{
            marginTop: 24,
            padding: '13px 20px',
            borderRadius: 14,
            background: theme.surfaceElevated,
            border: `1.5px dashed ${theme.borderSubtle}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <span
            style={{
              fontFamily: theme.fontDisplay,
              fontSize: 22,
              fontWeight: 800,
              color: theme.textPrimary,
              whiteSpace: 'nowrap',
            }}
          >
            {methodologyNote ?? ''}
          </span>
          {disclaimerTag ? (
            <span
              style={{
                padding: '4px 13px',
                borderRadius: 8,
                background: theme.surface,
                border: `1px solid ${theme.borderSubtle}`,
                fontFamily: theme.fontDisplay,
                fontSize: 20,
                fontWeight: 800,
                color: theme.textSecondary,
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              {disclaimerTag}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};
