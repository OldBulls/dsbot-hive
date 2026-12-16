/**
 * First-party layout & timing planner for adapted/muzhi-semantic-actions (P0-2).
 * Produces geometry & cue frames guaranteed to satisfy upstream RowCanvasTransfer,
 * FocusHandoff, PolarContourMorph and CountParticleFill invariants
 * (MIT — Copyright (c) 2026 牧之远见（JasperMZ-Zcy）).
 */

import {
  normalizeSingleLineSubtitle,
  resolveSafeZone,
  type AspectOrientation,
  type SubtitleCheckResult,
} from '../../_shared/safety.ts';
import type { TransferRect } from '../../../vendor/muzhi-semantic-actions/src/RowCanvasTransfer.tsx';

export type ListFlowItemInput = {
  id: string;
  label: string;
  detailBody: string;
  badge?: string;
  accentColor?: string;
};

export type PlannedTransferItem = {
  id: string;
  label: string;
  detailBody: string;
  badge?: string;
  accentColor?: string;
  isActive: boolean;
  source: TransferRect;
  target: TransferRect;
  checkAt: number;
  departAt: number;
  arriveAt: number;
};

export type ListToCanvasPlan = {
  width: number;
  height: number;
  headerRect: TransferRect;
  items: PlannedTransferItem[];
};

export function buildListToCanvasPlan(options: {
  orientation?: AspectOrientation;
  items: ListFlowItemInput[];
  activeIndex?: number;
  departStartFrame?: number;
  flightDurationFrames?: number;
  safeBottomPx?: number;
}): ListToCanvasPlan {
  const orientation = options.orientation ?? 'landscape';
  const safe = resolveSafeZone(orientation, options.safeBottomPx);
  const rawItems = options.items.slice(0, 5);
  if (rawItems.length < 1) {
    throw new Error('ListToCanvasFlow 至少需要 1 条列表项');
  }

  const activeIndex = Math.max(0, Math.min(rawItems.length - 1, options.activeIndex ?? 0));
  const departStart = Math.max(10, Math.trunc(options.departStartFrame ?? 20));
  const flightDuration = Math.max(14, Math.trunc(options.flightDurationFrames ?? 18));

  const headerHeight = orientation === 'vertical' ? 120 : 96;
  const headerRect: TransferRect = {
    x: safe.left,
    y: safe.top,
    width: safe.contentWidth,
    height: headerHeight,
  };

  const bodyTop = headerRect.y + headerRect.height + 28;
  const bodyHeight = Math.max(260, safe.height - safe.bottom - bodyTop);
  const items: PlannedTransferItem[] = [];

  if (orientation === 'landscape') {
    // Left column (36%): stacked list rows; Right column (60%): expanded active canvas
    const leftWidth = Math.floor(safe.contentWidth * 0.36);
    const gapX = 48;
    const rightX = safe.left + leftWidth + gapX;
    const rightWidth = safe.contentWidth - leftWidth - gapX;
    const rowGap = 20;
    const rowHeight = Math.max(72, Math.min(118, Math.floor((bodyHeight - rowGap * (rawItems.length - 1)) / rawItems.length)));

    rawItems.forEach((item, idx) => {
      const source: TransferRect = {
        x: safe.left,
        y: bodyTop + idx * (rowHeight + rowGap),
        width: leftWidth,
        height: rowHeight,
      };
      const isActive = idx === activeIndex;
      const target: TransferRect = isActive
        ? { x: rightX, y: bodyTop, width: rightWidth, height: Math.min(bodyHeight, 560) }
        : source;
      const checkAt = Math.max(4, departStart - 8);
      const departAt = departStart;
      const arriveAt = departAt + flightDuration;
      items.push({
        ...item,
        isActive,
        source,
        target,
        checkAt,
        departAt,
        arriveAt,
      });
    });
  } else {
    // Vertical 1080x1920: upper half list rows, lower half (above bottom 20:9 safe zone) expanded card
    const listAreaHeight = Math.floor(bodyHeight * 0.44);
    const rowGap = 16;
    const rowHeight = Math.max(64, Math.min(104, Math.floor((listAreaHeight - rowGap * (rawItems.length - 1)) / rawItems.length)));
    const detailTop = bodyTop + rawItems.length * (rowHeight + rowGap) + 24;
    const detailHeight = Math.max(260, safe.height - safe.bottom - detailTop);

    rawItems.forEach((item, idx) => {
      const source: TransferRect = {
        x: safe.left,
        y: bodyTop + idx * (rowHeight + rowGap),
        width: safe.contentWidth,
        height: rowHeight,
      };
      const isActive = idx === activeIndex;
      const target: TransferRect = isActive
        ? { x: safe.left, y: detailTop, width: safe.contentWidth, height: detailHeight }
        : source;
      const checkAt = Math.max(4, departStart - 8);
      const departAt = departStart;
      const arriveAt = departAt + flightDuration;
      items.push({
        ...item,
        isActive,
        source,
        target,
        checkAt,
        departAt,
        arriveAt,
      });
    });
  }

  return { width: safe.width, height: safe.height, headerRect, items };
}

export type FocusHandoffPlan = {
  width: number;
  height: number;
  events: {
    fromHoldUntil: number;
    toStart: number;
    fromGoneAt: number;
    toSettledAt: number;
  };
  minTotalFrames: number;
};

/**
 * Guarantees ordered focus handoff:
 * 1) `from` holds stably for `fromHoldFrames`;
 * 2) `from` begins receding before `to` starts (`toStart >= fromHoldUntil + 4`);
 * 3) `from` fully clears before `to` settles (`fromGoneAt < toSettledAt`);
 * 4) `to` gets at least `minReadingHoldFrames` (>= 26f ≈ 0.87s @ 30fps) reading hold.
 */
export function buildFocusHandoffPlan(options: {
  orientation?: AspectOrientation;
  fromHoldFrames?: number;
  handoffFrames?: number;
  minReadingHoldFrames?: number;
  safeBottomPx?: number;
} = {}): FocusHandoffPlan {
  const orientation = options.orientation ?? 'landscape';
  const safe = resolveSafeZone(orientation, options.safeBottomPx);
  const fromHoldUntil = Math.max(12, Math.trunc(options.fromHoldFrames ?? 30));
  const handoff = Math.max(16, Math.trunc(options.handoffFrames ?? 24));
  const readingHold = Math.max(26, Math.trunc(options.minReadingHoldFrames ?? 28));

  const toStart = fromHoldUntil + Math.max(4, Math.floor(handoff * 0.25));
  const fromGoneAt = fromHoldUntil + Math.max(10, Math.floor(handoff * 0.65));
  const toSettledAt = Math.max(toStart + 10, fromGoneAt + Math.max(4, Math.floor(handoff * 0.35)));

  return {
    width: safe.width,
    height: safe.height,
    events: {
      fromHoldUntil,
      toStart,
      fromGoneAt,
      toSettledAt,
    },
    minTotalFrames: toSettledAt + readingHold,
  };
}

export type PolarContourPlanOptions = {
  orientation?: AspectOrientation;
  /** Raw positive radial samples (16-256). If omitted, `fromScores` will be resampled. */
  fromRadii?: number[];
  /** Raw positive radial samples (16-256). If omitted, `toScores` will be resampled. */
  toRadii?: number[];
  /** Friendly normalized axis scores in (0, 1] (3-12 axes), auto-resampled into smooth polar contours. */
  fromScores?: number[];
  /** Friendly normalized axis scores in (0, 1] (must match `fromScores.length`). */
  toScores?: number[];
  sampleCount?: number;
  morphStartFrame?: number;
  morphDurationFrames?: number;
  readingHoldFrames?: number;
  safeBottomPx?: number;
  subtitle?: string;
  strictSubtitle?: boolean;
};

export type PolarContourPlan = {
  width: number;
  height: number;
  safe: ReturnType<typeof resolveSafeZone>;
  headerRect: TransferRect;
  stageRect: TransferRect;
  svgWidth: number;
  svgHeight: number;
  center: { x: number; y: number };
  maxRadiusPx: number;
  fromRadii: number[];
  toRadii: number[];
  events: {
    morphStart: number;
    morphEnd: number;
    readUntil: number;
  };
  subtitleCheck: SubtitleCheckResult | null;
};

/**
 * Resamples N normalized radial axis scores in (0, 1] into a smooth periodic star-shaped contour
 * with `sampleCount` (16..256) positive radii strictly bounded inside `maxRadiusPx`.
 */
export function buildStarContourRadii(
  scores: number[],
  maxRadiusPx: number,
  sampleCount = 64,
): number[] {
  if (!Array.isArray(scores) || scores.length < 3 || scores.length > 16) {
    throw new Error('PolarContourMorphStage scores 需包含 3 至 16 个维度');
  }
  const n = Math.max(16, Math.min(256, Math.trunc(sampleCount)));
  const minR = Math.max(18, maxRadiusPx * 0.16);
  const clamped = scores.map((s) => {
    if (!Number.isFinite(s) || s <= 0) {
      throw new Error(`PolarContourMorphStage score 必须为正数，收到：${String(s)}`);
    }
    return Math.min(1, Math.max(0.12, s));
  });

  const radii: number[] = [];
  for (let i = 0; i < n; i++) {
    const pos = (i / n) * clamped.length;
    const idx0 = Math.floor(pos) % clamped.length;
    const idx1 = (idx0 + 1) % clamped.length;
    const frac = pos - Math.floor(pos);
    // Cosine interpolation yields smooth organic star lobes without self-intersection
    const smoothFrac = (1 - Math.cos(frac * Math.PI)) / 2;
    const score = clamped[idx0] + (clamped[idx1] - clamped[idx0]) * smoothFrac;
    const r = Math.min(maxRadiusPx, Math.max(minR, score * maxRadiusPx));
    radii.push(Number(r.toFixed(2)));
  }
  return radii;
}

export function buildPolarContourPlan(options: PolarContourPlanOptions): PolarContourPlan {
  const orientation = options.orientation ?? 'landscape';
  const safe = resolveSafeZone(orientation, options.safeBottomPx);
  const subtitleCheck =
    options.subtitle !== undefined && options.subtitle !== ''
      ? normalizeSingleLineSubtitle(options.subtitle, orientation, {
          strict: options.strictSubtitle ?? true,
        })
      : null;

  const headerHeight = orientation === 'vertical' ? 148 : 112;
  const headerRect: TransferRect = {
    x: safe.left,
    y: safe.top,
    width: safe.contentWidth,
    height: headerHeight,
  };

  const subtitleReserve = subtitleCheck ? (orientation === 'vertical' ? 110 : 84) : 0;
  const stageTop = headerRect.y + headerRect.height + 24;
  const stageBottomLimit = safe.height - safe.bottom - subtitleReserve;
  const stageHeight = Math.max(360, stageBottomLimit - stageTop);
  const stageRect: TransferRect = {
    x: safe.left,
    y: stageTop,
    width: safe.contentWidth,
    height: stageHeight,
  };

  const svgWidth = Math.max(240, Math.floor(orientation === 'landscape' ? Math.min(stageRect.width * 0.56, 860) : stageRect.width - 48));
  const svgHeight = Math.max(240, Math.floor(orientation === 'landscape' ? stageRect.height - 48 : Math.min(stageRect.height * 0.66, 760)));
  const center = {
    x: Math.round(svgWidth / 2),
    y: Math.round(svgHeight / 2),
  };
  const maxRadiusPx = Math.floor(Math.min(center.x, center.y) - 56);
  if (maxRadiusPx < 48) {
    throw new Error('PolarContourMorphStage 可用画布过小，无法容纳完整轮廓');
  }

  let fromRadii: number[];
  let toRadii: number[];
  if (options.fromRadii && options.toRadii) {
    if (
      options.fromRadii.length < 16 ||
      options.fromRadii.length > 256 ||
      options.fromRadii.length !== options.toRadii.length
    ) {
      throw new Error('PolarContourMorphStage fromRadii 与 toRadii 必须长度相同且在 16-256 之间');
    }
    const rawMax = Math.max(...options.fromRadii, ...options.toRadii);
    if (!Number.isFinite(rawMax) || rawMax <= 0) {
      throw new Error('PolarContourMorphStage 半径采样必须全为正数');
    }
    // Scale down proportionally only if caller radii exceed safe canvas bounds
    const scale = rawMax > maxRadiusPx ? maxRadiusPx / rawMax : 1;
    fromRadii = options.fromRadii.map((r) => {
      if (!Number.isFinite(r) || r <= 0) throw new Error('PolarContourMorphStage 存在非正半径');
      return Number((r * scale).toFixed(2));
    });
    toRadii = options.toRadii.map((r) => {
      if (!Number.isFinite(r) || r <= 0) throw new Error('PolarContourMorphStage 存在非正半径');
      return Number((r * scale).toFixed(2));
    });
  } else if (options.fromScores && options.toScores) {
    if (options.fromScores.length !== options.toScores.length) {
      throw new Error('PolarContourMorphStage fromScores 与 toScores 维度数量必须一致');
    }
    const sampleCount = options.sampleCount ?? 64;
    fromRadii = buildStarContourRadii(options.fromScores, maxRadiusPx, sampleCount);
    toRadii = buildStarContourRadii(options.toScores, maxRadiusPx, sampleCount);
  } else {
    throw new Error('PolarContourMorphStage 必须提供 (fromRadii & toRadii) 或 (fromScores & toScores)');
  }

  const morphStart = Math.max(0, Math.trunc(options.morphStartFrame ?? 18));
  const morphDur = Math.max(12, Math.trunc(options.morphDurationFrames ?? 34));
  const hold = Math.max(16, Math.trunc(options.readingHoldFrames ?? 32));
  const morphEnd = morphStart + morphDur;
  const readUntil = morphEnd + hold;

  return {
    width: safe.width,
    height: safe.height,
    safe,
    headerRect,
    stageRect,
    svgWidth,
    svgHeight,
    center,
    maxRadiusPx,
    fromRadii,
    toRadii,
    events: { morphStart, morphEnd, readUntil },
    subtitleCheck,
  };
}

export type CountParticleColumnInput = {
  id: string;
  label: string;
  value: number;
  color?: string;
};

export type CountParticlePlanOptions = {
  orientation?: AspectOrientation;
  layout?: 'classic' | 'unit-columns';
  columns: CountParticleColumnInput[];
  particleValue: number;
  unit: string;
  basis: string;
  dataStatus: 'measured' | 'illustrative';
  sourcePath?: string;
  sourceSha256?: string;
  fallStartFrame?: number;
  fallDurationFrames?: number;
  readingHoldFrames?: number;
  safeBottomPx?: number;
  subtitle?: string;
  strictSubtitle?: boolean;
};

export type CountParticlePlan = {
  width: number;
  height: number;
  safe: ReturnType<typeof resolveSafeZone>;
  headerRect: TransferRect;
  svgRect: TransferRect;
  layout: 'classic' | 'unit-columns';
  totalGrains: number;
  maxColumnGrains: number;
  events: {
    fallStart: number;
    fallEnd: number;
    readUntil: number;
  };
  subtitleCheck: SubtitleCheckResult | null;
};

export function buildCountParticlePlan(options: CountParticlePlanOptions): CountParticlePlan {
  const orientation = options.orientation ?? 'landscape';
  const layout = options.layout ?? 'classic';
  const safe = resolveSafeZone(orientation, options.safeBottomPx);
  const subtitleCheck =
    options.subtitle !== undefined && options.subtitle !== ''
      ? normalizeSingleLineSubtitle(options.subtitle, orientation, {
          strict: options.strictSubtitle ?? true,
        })
      : null;

  if (!Number.isSafeInteger(options.particleValue) || options.particleValue <= 0) {
    throw new Error('CountParticleFillStage particleValue 必须为正整数');
  }
  if (!Array.isArray(options.columns) || options.columns.length < 1 || options.columns.length > 5) {
    throw new Error('CountParticleFillStage columns 需为 1 至 5 列');
  }
  if (!options.unit?.trim() || !options.basis?.trim()) {
    throw new Error('CountParticleFillStage unit 与 basis 均不可为空');
  }
  if (options.dataStatus === 'measured') {
    const sp = options.sourcePath ?? '';
    const sha = options.sourceSha256 ?? '';
    if (!sp.trim() || sp.startsWith('/') || sp.includes('..') || sp.includes('\\') || !/^[0-9a-f]{64}$/i.test(sha)) {
      throw new Error('CountParticleFillStage dataStatus="measured" 必须提供工程相对 sourcePath 与 64 位 SHA-256');
    }
  }

  const seenIds = new Set<string>();
  let totalGrains = 0;
  let maxColumnGrains = 0;
  for (const col of options.columns) {
    if (!col.id?.trim() || seenIds.has(col.id) || !col.label?.trim()) {
      throw new Error(`CountParticleFillStage 列定义非法或重复 ID：${String(col.id)}`);
    }
    if (!Number.isSafeInteger(col.value) || col.value < 0 || col.value % options.particleValue !== 0) {
      throw new Error(`CountParticleFillStage 列 "${col.label}" 数值 ${col.value} 必须能被 particleValue(${options.particleValue}) 整除`);
    }
    seenIds.add(col.id);
    const grains = col.value / options.particleValue;
    totalGrains += grains;
    maxColumnGrains = Math.max(maxColumnGrains, grains);
  }
  if (totalGrains > 200) {
    throw new Error(`CountParticleFillStage 总颗粒数 ${totalGrains} 超过可读上限 200，请调大 particleValue`);
  }
  if (layout === 'unit-columns' && maxColumnGrains > 12) {
    throw new Error(`CountParticleFillStage unit-columns 模式单列最多 12 粒（当前 ${maxColumnGrains} 粒）`);
  }

  const headerHeight = orientation === 'vertical' ? 140 : 108;
  const headerRect: TransferRect = {
    x: safe.left,
    y: safe.top,
    width: safe.contentWidth,
    height: headerHeight,
  };

  const subtitleReserve = subtitleCheck ? (orientation === 'vertical' ? 112 : 84) : 0;
  const svgTop = headerRect.y + headerRect.height + 20;
  const svgBottomLimit = safe.height - safe.bottom - subtitleReserve;
  const svgHeight = Math.max(layout === 'unit-columns' ? 600 : 420, svgBottomLimit - svgTop);
  const svgWidth = Math.max(layout === 'unit-columns' ? 680 : 520, safe.contentWidth);

  if (svgTop + svgHeight > safe.height - safe.bottom) {
    throw new Error('CountParticleFillStage 安全区内垂直高度不足，无法容纳图表且避开底部安全区');
  }

  const fallStart = Math.max(0, Math.trunc(options.fallStartFrame ?? 10));
  const fallDur = Math.max(15, Math.trunc(options.fallDurationFrames ?? 42));
  const hold = Math.max(18, Math.trunc(options.readingHoldFrames ?? 30));
  const fallEnd = fallStart + fallDur;
  const readUntil = fallEnd + hold;

  return {
    width: safe.width,
    height: safe.height,
    safe,
    headerRect,
    svgRect: {
      x: safe.left,
      y: svgTop,
      width: svgWidth,
      height: svgHeight,
    },
    layout,
    totalGrains,
    maxColumnGrains,
    events: { fallStart, fallEnd, readUntil },
    subtitleCheck,
  };
}
