/**
 * StepPillProgress — Discrete workflow / narrative step capsule bar placed strictly inside
 * the 20:9 / 16:9 safe zone.
 *
 * IMPORTANT BOUNDARY:
 * - Shows discrete structural steps (e.g. "01 痛点 -> 02 汇流 -> 03 实证"), NEVER a continuous
 *   playback time progress bar and NEVER an edge-to-edge top=0 chapter black box.
 * - Enforces safe-zone top margin (>=130px on 9:16, >=56px on 16:9).
 *
 * MIT License — Copyright (c) 2026 OldBulls.
 */

import React from 'react';
import { useCurrentFrame } from 'remotion';
import {
  type StepPillItem,
  resolveStepPillState,
} from './flow-math.ts';
import {
  type AspectPreset,
  type ComponentSkinId,
  type SafeBox,
  resolveComponentTheme,
} from './tokens.ts';

export type StepPillProgressProps = {
  steps: readonly StepPillItem[];
  /** Explicit 0-based active index; if omitted, resolved automatically from each step's `startFrame` */
  activeStepIndex?: number;
  aspect?: AspectPreset;
  skinId?: ComponentSkinId;
  accentColor?: string;
  safeBox?: Partial<Pick<SafeBox, 'x' | 'y' | 'width' | 'height'>>;
  freezeAtFrame?: number;
};

export const StepPillProgress: React.FC<StepPillProgressProps> = ({
  steps,
  activeStepIndex,
  aspect = '9:16',
  skinId = 'warm-editorial',
  accentColor,
  safeBox,
  freezeAtFrame,
}) => {
  const rawFrame = useCurrentFrame();
  const frame = freezeAtFrame !== undefined ? Math.min(rawFrame, freezeAtFrame) : rawFrame;
  const theme = resolveComponentTheme(skinId);
  const activeAccent = accentColor ?? theme.accentPrimary;

  const plan = resolveStepPillState({
    steps,
    frame,
    activeStepIndex,
    aspect,
    safeBox,
  });

  const { layout } = plan;
  const dense = layout.density === 'dense';
  const compact = layout.density !== 'regular';

  return (
    <div
      data-component="StepPillProgress"
      data-density={layout.density}
      style={{
        position: 'absolute',
        left: plan.safeBox.x,
        top: plan.safeBox.y,
        width: plan.safeBox.width,
        padding: dense ? '6px 8px' : compact ? '8px 12px' : '10px 14px',
        boxSizing: 'border-box',
        borderRadius: 999,
        background: theme.isDark ? 'rgba(19, 26, 38, 0.92)' : 'rgba(255, 253, 249, 0.95)',
        border: `1.5px solid ${theme.borderSubtle}`,
        boxShadow: '0 8px 22px rgba(28, 25, 23, 0.06)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: layout.containerGap,
        overflow: 'hidden',
        zIndex: 20,
        pointerEvents: 'none',
      }}
    >
      {plan.items.map((item, idx) => {
        const isAct = item.state === 'active';
        const isDone = item.state === 'done';

        return (
          <React.Fragment key={item.id}>
            <div
              style={{
                flex: 1,
                padding: dense ? '5px 6px' : compact ? '7px 10px' : '9px 14px',
                borderRadius: 999,
                background: isAct
                  ? theme.isDark
                    ? activeAccent
                    : '#1C1917'
                  : isDone
                    ? `${activeAccent}1F`
                    : 'transparent',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: dense ? 3 : compact ? 6 : 8,
                minWidth: 0,
                overflow: 'hidden',
              }}
            >
              {!dense ? (
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 999,
                    background: isAct
                      ? theme.isDark
                        ? '#0F172A'
                        : '#F59E0B'
                      : isDone
                        ? activeAccent
                        : theme.borderSubtle,
                    flexShrink: 0,
                    display: 'inline-block',
                  }}
                />
              ) : null}
              <span
                style={{
                  fontFamily: theme.fontMono,
                  fontSize: layout.codeFontSize,
                  fontWeight: 800,
                  color: isAct
                    ? theme.isDark
                      ? '#0F172A'
                      : '#FDE68A'
                    : isDone
                      ? activeAccent
                      : theme.textSecondary,
                  flexShrink: 0,
                }}
              >
                {item.code}
              </span>
              <span
                style={{
                  fontFamily: theme.fontDisplay,
                  fontSize: layout.labelFontSize,
                  fontWeight: 800,
                  color: isAct
                    ? theme.isDark
                      ? '#0F172A'
                      : '#FFFFFF'
                    : theme.textPrimary,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {item.label}
              </span>
            </div>
            {idx < plan.items.length - 1 ? (
              <span
                style={{
                  color: theme.textSecondary,
                  opacity: 0.45,
                  fontSize: layout.arrowFontSize,
                  fontWeight: 800,
                  flexShrink: 0,
                }}
              >
                →
              </span>
            ) : null}
          </React.Fragment>
        );
      })}
    </div>
  );
};
