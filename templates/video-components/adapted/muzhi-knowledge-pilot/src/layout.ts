/**
 * Derived from vendor/muzhi-knowledge-pilot/src/* (MIT, Copyright (c) 2026 牧之远见（JasperMZ-Zcy）).
 * Modified 2026-12-16 by OldBulls: pure 1080x1920 vertical layout geometry, 20:9 safe-zone
 * enforcement, deterministic frame math, and <=14-char single-line Chinese subtitle guards.
 */

import {
  clamp,
  easeInOutCubic,
  easeOutCubic,
  lerp,
  normalizeSingleLineSubtitle,
  resolveSafeZone,
  type SubtitleCheckResult,
} from '../../_shared/safety.ts';

export const VERTICAL_CANVAS = Object.freeze({
  width: 1080,
  height: 1920,
  fps: 30,
  scaleFrom720: 1.5,
  minSafeBottomPx: 380,
});

export type VerticalSafeLayout = {
  width: number;
  height: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
  contentWidth: number;
  contentHeight: number;
  contentBottomY: number;
  subtitleBottomY: number;
};

export function computeVerticalSafeLayout(safeBottomPx = 400): VerticalSafeLayout {
  const safe = resolveSafeZone('vertical', safeBottomPx);
  const contentBottomY = safe.height - safe.bottom;
  // Subtitle sits right inside the 20:9 safe band above bottom platform UI (>= 380px from bottom)
  const subtitleBottomY = Math.max(VERTICAL_CANVAS.minSafeBottomPx, safe.bottom - 16);
  return {
    width: safe.width,
    height: safe.height,
    top: safe.top,
    bottom: safe.bottom,
    left: safe.left,
    right: safe.right,
    contentWidth: safe.contentWidth,
    contentHeight: safe.contentHeight,
    contentBottomY,
    subtitleBottomY,
  };
}

export function validateVerticalSubtitle(
  subtitle?: string,
  strict = true,
): SubtitleCheckResult | null {
  if (subtitle === undefined || subtitle === '') return null;
  return normalizeSingleLineSubtitle(subtitle, 'vertical', { strict });
}

export function computeParallaxDrifts(frame: number): {
  backgroundDrift: number;
  middleDrift: number;
  foregroundDrift: number;
  titleIn: number;
  titleY: number;
  questionDraw: number;
} {
  const s = VERTICAL_CANVAS.scaleFrom720;
  const p = easeInOutCubic(clamp(frame / 118, 0, 1));
  const titleIn = easeOutCubic(clamp((frame - 5) / 17, 0, 1));
  const questionDraw = easeOutCubic(clamp((frame - 16) / 26, 0, 1));
  return {
    backgroundDrift: lerp(26 * s, -18 * s, p),
    middleDrift: lerp(42 * s, -34 * s, p),
    foregroundDrift: lerp(66 * s, -58 * s, p),
    titleIn,
    titleY: lerp(26 * s, 0, titleIn),
    questionDraw,
  };
}

export function computeTimelineGeometry(
  stepCount: number,
  safeBottomPx = 400,
): {
  layout: VerticalSafeLayout;
  trackTop: number;
  gap: number;
  trackSpan: number;
  footerTop: number;
} {
  const count = Math.max(1, Math.min(3, Math.trunc(stepCount)));
  const layout = computeVerticalSafeLayout(safeBottomPx);
  const trackTop = layout.top + 320; // leaves room for eyebrow + 2-line 72px title
  const footerHeight = 84;
  const availableForSteps = Math.max(360, layout.contentBottomY - trackTop - footerHeight - 70);
  const gap = count > 1 ? Math.min(310, Math.floor(availableForSteps / (count - 1))) : 0;
  const trackSpan = gap * Math.max(0, count - 1);
  const footerTop = Math.min(layout.contentBottomY - footerHeight, trackTop + trackSpan + 110);
  return { layout, trackTop, gap, trackSpan, footerTop };
}

export function computeComparisonDots(frame: number, contentWidth: number): {
  gather: number;
  verified: number;
  dots: Array<{ x: number; y: number; side: 'left' | 'right' }>;
} {
  const gather = easeInOutCubic(clamp((frame - 20) / 62, 0, 1));
  const verified = easeOutCubic(clamp((frame - 90) / 45, 0, 1));
  const leftAnchor = Math.round(contentWidth * 0.22);
  const rightAnchor = Math.round(contentWidth * 0.62);
  const dots = Array.from({ length: 24 }, (_, index) => {
    const col = index % 6;
    const row = Math.floor(index / 6);
    const startX = 72 + col * Math.floor((contentWidth - 144) / 5);
    const startY = 34 + row * 48;
    const isLeft = index % 2 === 0;
    const targetX = (isLeft ? leftAnchor : rightAnchor) + col * 18;
    const targetY = 66 + row * 38;
    return {
      x: lerp(startX, targetX, gather),
      y: lerp(startY, targetY, gather),
      side: isLeft ? ('left' as const) : ('right' as const),
    };
  });
  return { gather, verified, dots };
}
