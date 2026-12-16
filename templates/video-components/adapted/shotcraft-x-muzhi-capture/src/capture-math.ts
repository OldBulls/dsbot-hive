/**
 * Combined derivation from:
 * 1) vendor/video-shotcraft/assets/lib/PageCam.tsx (Apache-2.0, Copyright 2026 Wei Yihao)
 * 2) vendor/muzhi-semantic-actions/src/SceneCoordinate.ts (MIT, Copyright (c) 2026 牧之远见（JasperMZ-Zcy）)
 *
 * Modified 2026-12-16 by OldBulls under Apache-2.0 (preserving MIT notice for SceneCoordinate.ts):
 * - Layout-level CSS `zoom` coordinate math generalized for landscape (1920x1080) & vertical (1080x1920);
 * - Inverse-scaled cursor sizing under arbitrary layout zoom (screen size stays constant);
 * - Bounded scroll-brake delegation to SceneCoordinate.scrollBrakeAt with <= 2.0s duration guard;
 * - Strict `safeRangeSec` video credential clipping (physical startFrom/endAt clamping).
 */

import {
  scrollBrakeAt,
  validateScrollBrake,
  type ScrollBrake,
} from '../../../vendor/muzhi-semantic-actions/src/SceneCoordinate.ts';
import { clamp, easeInOutCubic, lerp } from '../../_shared/safety.ts';

export type CaptureCamKey = {
  frame: number;
  cx: number;
  cy: number;
  zoom: number;
  rotX?: number;
  rotY?: number;
  rotZ?: number;
  persp?: number;
};

export type SafeRangeResult = {
  ok: boolean;
  startSec: number;
  endSec: number;
  durationSec: number;
  errors: string[];
};

/**
 * Validates that a video clip declares an explicit credential-audited safe range [startSec, endSec].
 */
export function validateSafeRangeSec(
  safeRangeSec: readonly [number, number] | undefined,
  mediaDurationSec?: number,
): SafeRangeResult {
  const errors: string[] = [];
  if (!Array.isArray(safeRangeSec) || safeRangeSec.length !== 2) {
    return {
      ok: false,
      startSec: 0,
      endSec: 0,
      durationSec: 0,
      errors: ['实机录屏必须显式提供 safeRangeSec: [startSec, endSec] 安全区间（禁止未扫凭证直接整段上屏）'],
    };
  }
  const [startSec, endSec] = safeRangeSec;
  if (!Number.isFinite(startSec) || !Number.isFinite(endSec)) {
    errors.push('safeRangeSec 起止秒数必须为有限数字');
  } else {
    if (startSec < 0) errors.push(`safeRangeSec 起点不能为负：${startSec}`);
    if (endSec <= startSec) errors.push(`safeRangeSec 终点（${endSec}s）必须大于起点（${startSec}s）`);
    if (mediaDurationSec !== undefined) {
      if (!Number.isFinite(mediaDurationSec) || mediaDurationSec <= 0) {
        errors.push(`mediaDurationSec 非法：${mediaDurationSec}`);
      } else if (endSec > mediaDurationSec + 0.05) {
        errors.push(`safeRangeSec 终点（${endSec}s）超出源视频总时长（${mediaDurationSec}s）`);
      }
    }
  }
  return {
    ok: errors.length === 0,
    startSec: Number.isFinite(startSec) ? startSec : 0,
    endSec: Number.isFinite(endSec) ? endSec : 0,
    durationSec: Number.isFinite(endSec - startSec) ? Math.max(0, endSec - startSec) : 0,
    errors,
  };
}

/**
 * Converts safeRangeSec into physical Remotion startFrom/endAt frames and clamped source timestamp.
 * Any localFrame beyond safeRangeSec stays clamped inside [startSec, endSec], preventing credential leakage.
 */
export function resolveSafeVideoFrames(options: {
  safeRangeSec: readonly [number, number];
  fps: number;
  localFrame: number;
  playbackRate?: number;
  mediaDurationSec?: number;
}): {
  startFromFrame: number;
  endAtFrame: number;
  safeDurationFrames: number;
  clampedSourceSec: number;
  reachedEnd: boolean;
} {
  const check = validateSafeRangeSec(options.safeRangeSec, options.mediaDurationSec);
  if (!check.ok) {
    throw new Error(`SafeRangeError: ${check.errors.join('；')}`);
  }
  const fps = options.fps;
  if (!Number.isFinite(fps) || fps <= 0) {
    throw new Error(`fps 必须为正数：${fps}`);
  }
  const rate = options.playbackRate ?? 1;
  if (!Number.isFinite(rate) || rate < 0) {
    throw new Error(`playbackRate 不能为负数：${rate}`);
  }
  const localFrame = Math.max(0, Number.isFinite(options.localFrame) ? options.localFrame : 0);
  const startFromFrame = Math.round(check.startSec * fps);
  const endAtFrame = Math.max(startFromFrame + 1, Math.round(check.endSec * fps));
  const rawSourceSec = check.startSec + (localFrame / fps) * rate;
  const clampedSourceSec = clamp(rawSourceSec, check.startSec, check.endSec);
  return {
    startFromFrame,
    endAtFrame,
    safeDurationFrames: endAtFrame - startFromFrame,
    clampedSourceSec,
    reachedEnd: rawSourceSec >= check.endSec,
  };
}

/**
 * Interpolates camera keys and computes PageCam-style layout-level CSS `zoom` transform.
 * Because CSS `zoom` scales the layout box before rasterization, text stays crisp under 1.6x-2.4x push-ins.
 */
export function sampleCaptureCamera(options: {
  keys: CaptureCamKey[];
  frame: number;
  viewportWidth: number;
  viewportHeight: number;
  scrollOffsetY?: number;
  ease?: (t: number) => number;
}): {
  cx: number;
  cy: number;
  zoom: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  persp: number;
  has3D: boolean;
  translateX: number;
  translateY: number;
  transformCss: string;
  transformOriginCss: string;
  perspectivePx: number;
} {
  const { keys, frame, viewportWidth, viewportHeight } = options;
  if (!Array.isArray(keys) || keys.length === 0) {
    throw new Error('keys 不能为空，至少需要 1 个关键帧');
  }
  const sorted = [...keys].sort((x, y) => x.frame - y.frame);
  let a = sorted[0];
  let b = sorted[sorted.length - 1];
  if (frame <= sorted[0].frame) {
    a = sorted[0];
    b = sorted[0];
  } else if (frame >= sorted[sorted.length - 1].frame) {
    a = sorted[sorted.length - 1];
    b = sorted[sorted.length - 1];
  } else {
    for (let i = 0; i < sorted.length - 1; i++) {
      if (frame >= sorted[i].frame && frame <= sorted[i + 1].frame) {
        a = sorted[i];
        b = sorted[i + 1];
        break;
      }
    }
  }

  const rawT = a.frame === b.frame ? 1 : clamp((frame - a.frame) / (b.frame - a.frame), 0, 1);
  const easedT = (options.ease ?? easeInOutCubic)(rawT);

  const cx = lerp(a.cx, b.cx, easedT);
  const cy = lerp(a.cy, b.cy, easedT) + (options.scrollOffsetY ?? 0);
  const zoom = Math.max(0.25, lerp(a.zoom, b.zoom, easedT));
  const rotX = lerp(a.rotX ?? 0, b.rotX ?? 0, easedT);
  const rotY = lerp(a.rotY ?? 0, b.rotY ?? 0, easedT);
  const rotZ = lerp(a.rotZ ?? 0, b.rotZ ?? 0, easedT);
  const persp = lerp(a.persp ?? 1400, b.persp ?? 1400, easedT);
  const has3D = sorted.some(
    (k) => k.rotX !== undefined || k.rotY !== undefined || k.rotZ !== undefined || k.persp !== undefined,
  );

  // Under CSS `zoom`, page point (cx, cy) lands at (cx * zoom, cy * zoom).
  // To place (cx, cy) at viewport center (vw/2, vh/2): (cx + tx) * zoom = vw/2 => tx = (vw/2)/zoom - cx.
  const halfW = viewportWidth / 2;
  const halfH = viewportHeight / 2;
  const translateX = halfW / zoom - cx;
  const translateY = halfH / zoom - cy;
  const transformCss = has3D
    ? `translate(${translateX}px, ${translateY}px) rotateY(${rotY}deg) rotateX(${rotX}deg) rotateZ(${rotZ}deg)`
    : `translate(${translateX}px, ${translateY}px)`;

  return {
    cx,
    cy,
    zoom,
    rotX,
    rotY,
    rotZ,
    persp,
    has3D,
    translateX,
    translateY,
    transformCss,
    transformOriginCss: `${cx}px ${cy}px`,
    perspectivePx: persp * zoom,
  };
}

/**
 * Inverse-scaled cursor sizing inside a CSS-zoomed page container:
 * visual screen size = innerSize * zoom === desiredScreenSizePx (constant across 1x..2.4x zooms).
 */
export function computeInverseScaledCursor(options: {
  x: number;
  y: number;
  zoom: number;
  desiredScreenSizePx?: number;
}): {
  x: number;
  y: number;
  innerSizePx: number;
  effectiveScreenSizePx: number;
  inverseScale: number;
} {
  const desired = options.desiredScreenSizePx ?? 44;
  if (!Number.isFinite(desired) || desired <= 0) {
    throw new Error(`desiredScreenSizePx 必须为正数：${desired}`);
  }
  const zoom = Math.max(0.25, options.zoom);
  const inverseScale = 1 / zoom;
  const innerSizePx = desired * inverseScale;
  return {
    x: options.x,
    y: options.y,
    innerSizePx,
    effectiveScreenSizePx: innerSizePx * zoom,
    inverseScale,
  };
}

/**
 * Computes bounded scroll offset via SceneCoordinate.scrollBrakeAt and checks <= 2.0s pure scroll rule.
 */
export function evaluateScrollBrake(
  spec: ScrollBrake,
  frame: number,
  fps = 30,
  options: { maxScrollSec?: number } = {},
): {
  offset: number;
  stop: number;
  maxScroll: number;
  settled: boolean;
  durationSec: number;
  exceedsRecommendedDuration: boolean;
} {
  const errs = validateScrollBrake(spec);
  if (errs.length > 0) {
    throw new Error(`ScrollBrakeError: ${errs.join('；')}`);
  }
  const state = scrollBrakeAt(spec, Math.max(0, frame));
  const durationSec = (spec.settledFrame - spec.startFrame) / fps;
  const maxScrollSec = options.maxScrollSec ?? 2.0;
  return {
    ...state,
    durationSec,
    exceedsRecommendedDuration: durationSec > maxScrollSec + 1e-6,
  };
}

/**
 * Checks director-cut-studio motion pacing discipline:
 * - Single push-in zoom move <= 1.4s;
 * - Pure scroll move <= 2.0s.
 */
export function validateCaptureMotionPacing(options: {
  keys: CaptureCamKey[];
  fps?: number;
  scrollBrake?: ScrollBrake;
}): { ok: boolean; warnings: string[] } {
  const fps = options.fps ?? 30;
  const warnings: string[] = [];
  const sorted = [...options.keys].sort((a, b) => a.frame - b.frame);
  for (let i = 0; i < sorted.length - 1; i++) {
    const k1 = sorted[i];
    const k2 = sorted[i + 1];
    const zoomDelta = Math.abs(k2.zoom - k1.zoom);
    const durSec = (k2.frame - k1.frame) / fps;
    if (zoomDelta >= 0.25 && durSec > 1.4) {
      warnings.push(`单次推近耗时 ${durSec.toFixed(2)}s（f${k1.frame}→f${k2.frame}），超过建议上限 1.4s，易显得拖沓`);
    }
  }
  if (options.scrollBrake) {
    const durSec = (options.scrollBrake.settledFrame - options.scrollBrake.startFrame) / fps;
    if (durSec > 2.0) {
      warnings.push(`纯页面滚动耗时 ${durSec.toFixed(2)}s，超过建议上限 2.0s`);
    }
  }
  return { ok: warnings.length === 0, warnings };
}
