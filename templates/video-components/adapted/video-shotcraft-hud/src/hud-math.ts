/**
 * Derived from vendor/video-shotcraft/assets/lib/DigitRoll.tsx and Caption.tsx.
 * Original License: Apache-2.0 — Copyright 2026 Wei Yihao.
 * Modified 2026-12-16 by OldBulls under Apache-2.0 (NOT relicensed to MIT):
 * - Extracted deterministic odometer digit roll math & >= 1.0s post-settle hold validator;
 * - Added dual-mode caption layout (`subtitle` 56px vs `badge` 22px) with vertical <=14 /
 *   landscape <=20 single-line Chinese subtitle hard checks and 20:9 safe zone positioning.
 */

import {
  clamp,
  easeOutCubic,
  normalizeSingleLineSubtitle,
  resolveSafeZone,
  type AspectOrientation,
  type SubtitleCheckResult,
} from '../../_shared/safety.ts';

export const DIGITS = '0123456789';

export type DigitColumnState = {
  char: string;
  isDigit: boolean;
  targetDigit: number;
  progress: number;
  offsetPx: number;
  settled: boolean;
};

export function computeDigitRollColumns(options: {
  value: string;
  frame: number;
  fontSizePx: number;
  delayFrames?: number;
  staggerFrames?: number;
  rollDurationFrames?: number;
}): {
  lineHeightPx: number;
  columns: DigitColumnState[];
  settledFrame: number;
  allSettled: boolean;
  deltaBadgeOpacity: number;
} {
  const value = String(options.value ?? '');
  const frame = Math.max(0, Number.isFinite(options.frame) ? options.frame : 0);
  const delay = Math.max(0, Math.trunc(options.delayFrames ?? 0));
  const stagger = Math.max(1, Math.trunc(options.staggerFrames ?? 4));
  const rollDur = Math.max(6, Math.trunc(options.rollDurationFrames ?? 22));
  const lineHeightPx = Math.round(options.fontSizePx * 1.15);

  const chars = Array.from(value);
  let lastSettleFrame = delay;
  const columns: DigitColumnState[] = chars.map((ch, i) => {
    const target = DIGITS.indexOf(ch);
    if (target < 0) {
      return {
        char: ch,
        isDigit: false,
        targetDigit: -1,
        progress: 1,
        offsetPx: 0,
        settled: true,
      };
    }
    const startF = delay + i * stagger;
    const endF = startF + rollDur;
    lastSettleFrame = Math.max(lastSettleFrame, endF);
    const t = easeOutCubic(clamp((frame - startF) / rollDur, 0, 1));
    return {
      char: ch,
      isDigit: true,
      targetDigit: target,
      progress: t,
      offsetPx: (10 + target) * t * lineHeightPx,
      settled: frame >= endF,
    };
  });

  const deltaBadgeOpacity = easeOutCubic(clamp((frame - (lastSettleFrame - 4)) / 10, 0, 1));

  return {
    lineHeightPx,
    columns,
    settledFrame: lastSettleFrame,
    allSettled: frame >= lastSettleFrame,
    deltaBadgeOpacity,
  };
}

export function checkMetricHoldBudget(options: {
  value: string;
  totalDurationFrames: number;
  fps?: number;
  delayFrames?: number;
  staggerFrames?: number;
  rollDurationFrames?: number;
  minHoldSec?: number;
}): { ok: boolean; settledFrame: number; holdFrames: number; holdSec: number; minHoldSec: number } {
  const fps = options.fps ?? 30;
  const minHoldSec = options.minHoldSec ?? 1.0;
  const roll = computeDigitRollColumns({
    value: options.value,
    frame: 0,
    fontSizePx: 96,
    delayFrames: options.delayFrames,
    staggerFrames: options.staggerFrames,
    rollDurationFrames: options.rollDurationFrames,
  });
  const holdFrames = Math.max(0, options.totalDurationFrames - roll.settledFrame);
  const holdSec = holdFrames / fps;
  return {
    ok: holdSec >= minHoldSec - 1e-6,
    settledFrame: roll.settledFrame,
    holdFrames,
    holdSec,
    minHoldSec,
  };
}

export type CaptionMode = 'subtitle' | 'badge';

export function computeSafeSubtitleLayout(options: {
  text: string;
  orientation?: AspectOrientation;
  mode?: CaptionMode;
  frame: number;
  durationFrames: number;
  safeBottomPx?: number;
  strict?: boolean;
}): {
  mode: CaptionMode;
  orientation: AspectOrientation;
  check: SubtitleCheckResult;
  fontSizePx: number;
  bottomPx: number;
  leftPx: number;
  rightPx: number;
  opacity: number;
  translateYPx: number;
} {
  const orientation = options.orientation ?? 'vertical';
  const mode = options.mode ?? 'subtitle';
  const safe = resolveSafeZone(orientation, options.safeBottomPx);
  const strict = options.strict ?? mode === 'subtitle';
  const duration = Math.max(16, Math.trunc(options.durationFrames));
  const frame = Math.max(0, Number.isFinite(options.frame) ? options.frame : 0);

  // Main subtitle enforces vertical <=14 / landscape <=20; badge allows concise uppercase info strip up to 36 chars
  const check = normalizeSingleLineSubtitle(options.text, orientation, {
    strict,
    maxCharsOverride: mode === 'badge' ? 36 : undefined,
  });

  const fadeFrames = Math.min(8, Math.floor(duration / 3));
  const inT = clamp(frame / fadeFrames, 0, 1);
  const outT = clamp((duration - frame) / fadeFrames, 0, 1);
  const opacity = inT * outT;
  const translateYPx = (1 - inT) * 8;

  const fontSizePx = mode === 'subtitle' ? (orientation === 'vertical' ? 56 : 56) : 22;
  const bottomPx =
    options.safeBottomPx !== undefined
      ? Math.max(orientation === 'vertical' ? 380 : 64, options.safeBottomPx)
      : safe.subtitleBottom;

  return {
    mode,
    orientation,
    check,
    fontSizePx,
    bottomPx,
    leftPx: safe.left,
    rightPx: safe.right,
    opacity,
    translateYPx,
  };
}
