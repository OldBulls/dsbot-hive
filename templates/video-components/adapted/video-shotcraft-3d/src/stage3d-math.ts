/**
 * Derived from:
 * - vendor/video-shotcraft/assets/lib/helpers/camera.tsx (Apache-2.0, Copyright 2026 Wei Yihao)
 * - vendor/video-shotcraft/assets/lib/helpers/shake.ts (Apache-2.0, Copyright 2026 Wei Yihao)
 * - vendor/video-shotcraft/assets/lib/helpers/motion.ts (Apache-2.0, Copyright 2026 Wei Yihao)
 *
 * Modified 2026-12-16 by OldBulls under Apache-2.0 (NOT relicensed to MIT):
 * - Extracted zero-WebGL pure TypeScript 3D camera keyframe interpolation, non-mutating
 *   handheld drift composition, aspect-ratio desk card sizing, 4-skin 3D lighting presets,
 *   and horizontal/vertical preset rigs for deterministic testing and Remotion rendering.
 * Modified 2026-12-18 by OldBulls under Apache-2.0: use time-based drift and subframe knots.
 */

import { resolveSkinTokens, type SkinId } from '../../_shared/skins.ts';
import { clamp, easeInOutCubic, lerp, type AspectOrientation } from '../../_shared/safety.ts';

export type Vec3 = readonly [number, number, number];

export type CamKeyframe3D = {
  frame: number;
  pos: Vec3;
  look: Vec3;
  fov?: number;
};

export type EvaluatedCamera3D = {
  pos: [number, number, number];
  look: [number, number, number];
  fov: number;
  segmentIndex: number;
  segmentProgress: number;
};

export type Stage3DCameraPreset = 'hero-glide' | 'overhead-drop' | 'graze-orbit';

export type Stage3DLighting = {
  skinId: SkinId;
  backdropColor: string;
  deskColor: string;
  deskGridColor: string;
  ambientColor: string;
  ambientIntensity: number;
  keyLightColor: string;
  keyLightIntensity: number;
  rimLightColor: string;
  rimLightIntensity: number;
  panelGlow: number;
};

export type DeskCardSpec = {
  id: string;
  /** Optional relative path inside Remotion public/ loaded via staticFile(). */
  textureSrc?: string;
  /** Used when textureSrc is omitted to generate a clean neutral test-fixture card. */
  fixtureTitle?: string;
  fixtureLines?: string[];
  aspectRatio?: number;
  width?: number;
  position?: Vec3;
  yaw?: number;
  opacity?: number;
  glow?: number;
  shadow?: boolean;
};

export function validateCameraKeyframes3D(keyframes: CamKeyframe3D[]): {
  ok: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (!Array.isArray(keyframes) || keyframes.length < 1) {
    return { ok: false, errors: ['keyframes 至少需要 1 个关键帧'] };
  }
  for (let i = 0; i < keyframes.length; i++) {
    const k = keyframes[i];
    if (!Number.isFinite(k.frame) || k.frame < 0) {
      errors.push(`keyframes[${i}].frame 必须为非负有限数`);
    }
    if (i > 0 && k.frame <= keyframes[i - 1].frame) {
      errors.push(`keyframes[${i}].frame(${k.frame}) 必须严格大于前一帧(${keyframes[i - 1].frame})`);
    }
    if (!Array.isArray(k.pos) || k.pos.length !== 3 || !k.pos.every(Number.isFinite)) {
      errors.push(`keyframes[${i}].pos 必须为 3 维有限坐标`);
    }
    if (!Array.isArray(k.look) || k.look.length !== 3 || !k.look.every(Number.isFinite)) {
      errors.push(`keyframes[${i}].look 必须为 3 维有限坐标`);
    }
    if (k.fov !== undefined && (!Number.isFinite(k.fov) || k.fov < 10 || k.fov > 110)) {
      errors.push(`keyframes[${i}].fov 须在 10..110 度之间`);
    }
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Pure deterministic 3D camera evaluator (matches upstream camera.tsx keyframe semantics,
 * without mutating vector state across repeated React Three Fiber useFrame ticks).
 */
export function evaluateCameraRig3D(options: {
  keyframes: CamKeyframe3D[];
  frame: number;
  /** Composition frame rate. Legacy direct callers default to 30. */
  fps?: number;
  shake?: number;
  easing?: (t: number) => number;
}): EvaluatedCamera3D {
  const check = validateCameraKeyframes3D(options.keyframes);
  if (!check.ok) {
    throw new Error(`CameraRig3DError: ${check.errors.join('；')}`);
  }
  const { keyframes, frame, fps = 30 } = options;
  if (!Number.isFinite(frame)) {
    throw new Error('CameraRig3DError: frame 必须为有限数');
  }
  if (!Number.isFinite(fps) || fps <= 0) {
    throw new Error('CameraRig3DError: fps 必须为有限正数');
  }
  const easing = options.easing ?? easeInOutCubic;
  const shake = Math.max(0, options.shake ?? 0);

  let segIdx = 0;
  let a = keyframes[0];
  let b = keyframes[0];

  if (frame <= keyframes[0].frame) {
    a = keyframes[0];
    b = keyframes[0];
    segIdx = 0;
  } else if (frame >= keyframes[keyframes.length - 1].frame) {
    a = keyframes[keyframes.length - 1];
    b = keyframes[keyframes.length - 1];
    segIdx = keyframes.length - 1;
  } else {
    for (let i = 0; i < keyframes.length - 1; i++) {
      if (frame >= keyframes[i].frame && frame <= keyframes[i + 1].frame) {
        a = keyframes[i];
        b = keyframes[i + 1];
        segIdx = i;
        break;
      }
    }
  }

  const rawT = a.frame === b.frame ? 1 : clamp((frame - a.frame) / (b.frame - a.frame), 0, 1);
  const t = easing(rawT);

  const pos: [number, number, number] = [
    lerp(a.pos[0], b.pos[0], t),
    lerp(a.pos[1], b.pos[1], t),
    lerp(a.pos[2], b.pos[2], t),
  ];
  const look: [number, number, number] = [
    lerp(a.look[0], b.look[0], t),
    lerp(a.look[1], b.look[1], t),
    lerp(a.look[2], b.look[2], t),
  ];
  const fov = lerp(a.fov ?? 36, b.fov ?? 36, t);

  if (shake > 0) {
    // Sample the same continuous path even when frames render out of order.
    const phase = 2 * Math.PI * (frame / fps);
    const dx = shake * (0.72 * Math.sin(0.18 * phase) + 0.18 * Math.sin(0.37 * phase + 1.7));
    const dy = shake * (0.48 * Math.sin(0.22 * phase + 0.9) + 0.12 * Math.sin(0.41 * phase + 3.1));
    pos[0] += dx;
    pos[1] += dy;
    look[0] += dx * 0.25;
    look[1] += dy * 0.25;
  }

  return { pos, look, fov, segmentIndex: segIdx, segmentProgress: t };
}

/**
 * Computes world-unit [width, height] for a FlatPanel given aspect ratio (default 16:10).
 */
export function computeDeskCardDimensions(
  aspectRatio = 16 / 10,
  widthUnits = 3.2,
): { width: number; height: number } {
  const safeAspect = Number.isFinite(aspectRatio) && aspectRatio > 0.25 && aspectRatio < 4 ? aspectRatio : 1.6;
  const safeWidth = Number.isFinite(widthUnits) && widthUnits > 0.4 ? widthUnits : 3.2;
  return {
    width: Number(safeWidth.toFixed(3)),
    height: Number((safeWidth / safeAspect).toFixed(3)),
  };
}

/**
 * Generates clean 3D desk camera keyframes tailored to landscape 16:9 or vertical 9:16 viewports.
 */
export function buildPresetCameraKeyframes(
  preset: Stage3DCameraPreset,
  durationFrames = 90,
  orientation: AspectOrientation = 'landscape',
): CamKeyframe3D[] {
  const end = Math.max(24, Math.trunc(durationFrames));
  // Rounding this interpolation knot shifts the turn at different frame rates.
  const mid = end * 0.55;
  const distScale = orientation === 'vertical' ? 1.55 : 1.0;

  if (preset === 'overhead-drop') {
    return [
      { frame: 0, pos: [0.3 * distScale, 4.9 * distScale, 1.3 * distScale], look: [0, 0, 0.08], fov: 36 },
      { frame: mid, pos: [-0.25 * distScale, 3.3 * distScale, 1.85 * distScale], look: [0, 0, 0.04], fov: 34 },
      { frame: end, pos: [-0.15 * distScale, 3.0 * distScale, 1.95 * distScale], look: [0, 0, 0], fov: 33 },
    ];
  }

  if (preset === 'graze-orbit') {
    return [
      { frame: 0, pos: [-2.15 * distScale, 1.55 * distScale, 2.35 * distScale], look: [0, 0.05, 0], fov: 34 },
      { frame: mid, pos: [0.35 * distScale, 1.75 * distScale, 2.75 * distScale], look: [0, 0.02, 0], fov: 34 },
      { frame: end, pos: [1.65 * distScale, 1.95 * distScale, 2.45 * distScale], look: [0, 0, 0], fov: 35 },
    ];
  }

  // Default: hero-glide (editorial 3/4 approach settling into clean readable hold)
  return [
    { frame: 0, pos: [-1.45 * distScale, 2.65 * distScale, 2.95 * distScale], look: [0, 0, 0.05], fov: 36 },
    { frame: mid, pos: [-0.25 * distScale, 2.35 * distScale, 2.55 * distScale], look: [0, 0, 0], fov: 34 },
    { frame: end, pos: [0.22 * distScale, 2.28 * distScale, 2.48 * distScale], look: [0, 0, 0], fov: 33 },
  ];
}

/**
 * Maps director-cut-studio 4 skins to balanced Three.js desk lighting & backdrop settings.
 */
export function resolveStage3DLighting(skinId: SkinId = 'warm-editorial'): Stage3DLighting {
  const skin = resolveSkinTokens(skinId);
  if (skin.id === 'obsidian-terminal') {
    return {
      skinId: skin.id,
      backdropColor: '#0B0F17',
      deskColor: '#131A26',
      deskGridColor: '#22D3EE',
      ambientColor: '#E2E8F0',
      ambientIntensity: 1.05,
      keyLightColor: '#F8FAFC',
      keyLightIntensity: 1.35,
      rimLightColor: '#22D3EE',
      rimLightIntensity: 0.55,
      panelGlow: 0.38,
    };
  }
  if (skin.id === 'alert-ledger') {
    return {
      skinId: skin.id,
      backdropColor: '#121318',
      deskColor: '#1C1E26',
      deskGridColor: '#F59E0B',
      ambientColor: '#FAF5EE',
      ambientIntensity: 1.0,
      keyLightColor: '#FFFBEB',
      keyLightIntensity: 1.35,
      rimLightColor: '#F59E0B',
      rimLightIntensity: 0.5,
      panelGlow: 0.36,
    };
  }
  if (skin.id === 'clean-product-glass') {
    return {
      skinId: skin.id,
      backdropColor: '#E8EEF5',
      deskColor: '#F1F5F9',
      deskGridColor: '#94A3B8',
      ambientColor: '#FFFFFF',
      ambientIntensity: 1.25,
      keyLightColor: '#FFFFFF',
      keyLightIntensity: 1.15,
      rimLightColor: '#38BDF8',
      rimLightIntensity: 0.35,
      panelGlow: 0.32,
    };
  }
  // warm-editorial
  return {
    skinId: skin.id,
    backdropColor: '#EFEAE0',
    deskColor: '#F6F3EC',
    deskGridColor: '#C26D1F',
    ambientColor: '#FFFBF2',
    ambientIntensity: 1.25,
    keyLightColor: '#FFF8EB',
    keyLightIntensity: 1.15,
    rimLightColor: '#C26D1F',
    rimLightIntensity: 0.3,
    panelGlow: 0.3,
  };
}
