/**
 * Pure deterministic layout, Bezier curve, counter interpolation, and safe-zone guard math
 * for CardWallBackdrop, NodeConvergeFlow, BigNumberHighlight, and StepPillProgress.
 *
 * Zero React/DOM runtime dependency so `node --test` verifies every invariant directly.
 * MIT License — Copyright (c) 2026 OldBulls.
 */

import {
  type AspectPreset,
  type ComponentSkinId,
  type SafeBox,
  resolveAspectSafeBox,
  resolveComponentTheme,
} from './tokens.ts';

export function clamp(value: number, lo = 0, hi = 1): number {
  return Math.min(hi, Math.max(lo, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function easeOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return 1 - (1 - c) ** 3;
}

export function easeInOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 4 * c * c * c : 1 - ((-2 * c + 2) ** 3) / 2;
}

// ── 1. CardWallBackdrop Math ─────────────────────────────────────────────────

export type CardWallDirection = 'alternating' | 'up' | 'down' | 'left' | 'right';

export type CardWallSlotMeta = {
  id: string;
  src?: string;
  hasRenderContent?: boolean;
  heightPx?: number;
};

export type CardWallResolvedImageSource = {
  kind: 'data-image' | 'blob' | 'static-file';
  normalized: string;
};

export type CardWallSlotRenderMode = 'custom-render' | 'local-image' | 'neutral-wireframe';

// Only safe raster bitmap data URIs are permitted (base64 + verified binary magic header).
// All SVG data URIs (data:image/svg+xml in any casing/encoding) are unconditionally rejected
// because SVG is an active XML format capable of embedding remote/encoded references.
const SAFE_RASTER_DATA_IMAGE_RE =
  /^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,([A-Za-z0-9+/]+={0,2})$/i;
const LOCAL_BLOB_URI_RE =
  /^blob:(?:null|https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?)\/[A-Za-z0-9._-]+$/i;
const FORBIDDEN_CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const FORBIDDEN_URI_SCHEME_RE = /^(?:https?|ftp|ftps|file|ws|wss|javascript|vbscript):/i;
const OS_ABS_PATH_RE = /^(?:\/(?:Users|home|etc|var|tmp|private|Windows)\/|[A-Za-z]:[\\/])/i;
const PATH_TRAVERSAL_RE = /(?:^|[\\/])\.\.(?:[\\/]|$)/;

function decodeBase64PrefixBytes(b64Payload: string, maxChars = 48): Uint8Array {
  const capped = maxChars - (maxChars % 4);
  const sliceLen = Math.min(b64Payload.length, Math.max(4, capped));
  const prefix = b64Payload.slice(0, sliceLen);
  const bin = atob(prefix);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function readAscii4(bytes: Uint8Array, offset: number): string {
  if (bytes.length < offset + 4) return '';
  return String.fromCharCode(
    bytes[offset],
    bytes[offset + 1],
    bytes[offset + 2],
    bytes[offset + 3],
  );
}

function hasValidAvifBrand(bytes: Uint8Array): boolean {
  if (bytes.length < 16) return false;
  const boxSize =
    ((bytes[0] << 24) >>> 0) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3];
  if (boxSize < 16) return false;
  if (readAscii4(bytes, 4) !== 'ftyp') return false;
  const majorBrand = readAscii4(bytes, 8);
  if (majorBrand === 'avif' || majorBrand === 'avis') return true;
  if (majorBrand === 'mif1' || majorBrand === 'msf1') {
    const scanEnd = Math.min(bytes.length, boxSize);
    for (let off = 16; off + 4 <= scanEnd; off += 4) {
      const compat = readAscii4(bytes, off);
      if (compat === 'avif' || compat === 'avis') return true;
    }
  }
  return false;
}

function hasValidRasterMagicBytes(subtypeLower: string, bytes: Uint8Array): boolean {
  if (subtypeLower === 'png') {
    return bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (subtypeLower === 'jpeg' || subtypeLower === 'jpg') {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (subtypeLower === 'gif') {
    return bytes.length >= 4 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38;
  }
  if (subtypeLower === 'webp') {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    );
  }
  if (subtypeLower === 'avif') {
    return hasValidAvifBrand(bytes);
  }
  return false;
}

/**
 * Validates and classifies a CardWallBackdrop image source.
 * Strictly permits ONLY:
 * 1. Local Remotion `staticFile()` relative paths (no traversal, no OS absolute paths)
 * 2. Safe raster bitmap `data:image/(png|jpeg|webp|gif|avif);base64,...` URIs with verified magic bytes
 * 3. Local-origin `blob:` URIs (`blob:null/...`, `blob:http(s)://localhost...`, `blob:http(s)://127.0.0.1...`)
 *
 * Unconditionally rejects remote `http(s)://`, protocol-relative `//`, ALL `data:image/svg+xml`
 * (regardless of casing, base64, percent/entity/CSS encoding), and unsupported URI schemes to
 * guarantee offline deterministic rendering and zero network privacy leaks.
 */
export function resolveCardWallImageSource(src: string): CardWallResolvedImageSource {
  if (typeof src !== 'string') {
    throw new Error('CardWallBackdrop image src must be a non-empty string');
  }
  if (FORBIDDEN_CONTROL_CHAR_RE.test(src)) {
    throw new Error('CardWallBackdrop image src must not contain ASCII control characters');
  }
  const trimmed = src.trim();
  if (!trimmed) {
    throw new Error('CardWallBackdrop image src must be a non-empty string');
  }
  if (/^https?:/i.test(trimmed) || /^\/\//.test(trimmed)) {
    throw new Error(
      `CardWallBackdrop forbids remote http(s) image URLs for offline deterministic rendering and privacy: "${trimmed.slice(0, 64)}"`,
    );
  }
  if (/^data:/i.test(trimmed)) {
    if (/^data:\s*image\/svg\+xml/i.test(trimmed)) {
      throw new Error(
        'CardWallBackdrop forbids data:image/svg+xml URIs (SVG may embed remote or active content); use raster data:image/(png|jpeg|webp|gif|avif);base64,..., local staticFile(), or renderContent instead',
      );
    }
    const m = SAFE_RASTER_DATA_IMAGE_RE.exec(trimmed);
    if (!m) {
      throw new Error(
        'CardWallBackdrop only allows base64 raster data:image/(png|jpeg|webp|gif|avif);base64,... URIs when using data: scheme',
      );
    }
    const subtype = m[1].toLowerCase();
    const b64Payload = m[2];
    if (b64Payload.length < 4 || b64Payload.length % 4 !== 0) {
      throw new Error('CardWallBackdrop data:image base64 payload has invalid length or padding');
    }
    let headerBytes: Uint8Array;
    try {
      headerBytes = decodeBase64PrefixBytes(b64Payload);
    } catch {
      throw new Error('CardWallBackdrop data:image base64 payload failed to decode');
    }
    if (!hasValidRasterMagicBytes(subtype, headerBytes)) {
      throw new Error(
        `CardWallBackdrop data:image/${subtype} payload failed binary magic-byte header verification`,
      );
    }
    return { kind: 'data-image', normalized: trimmed };
  }
  if (/^blob:/i.test(trimmed)) {
    if (!LOCAL_BLOB_URI_RE.test(trimmed)) {
      throw new Error(
        `CardWallBackdrop only allows local-origin blob: URIs (localhost/127.0.0.1/null): "${trimmed.slice(0, 64)}"`,
      );
    }
    return { kind: 'blob', normalized: trimmed };
  }
  if (FORBIDDEN_URI_SCHEME_RE.test(trimmed) || /^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    throw new Error(
      `CardWallBackdrop forbids unsupported URI scheme in image src: "${trimmed.slice(0, 64)}"`,
    );
  }
  if (trimmed.includes('\\') || OS_ABS_PATH_RE.test(trimmed) || PATH_TRAVERSAL_RE.test(trimmed)) {
    throw new Error(
      `CardWallBackdrop forbids OS absolute paths, backslashes, or parent traversal in staticFile src: "${trimmed.slice(0, 64)}"`,
    );
  }
  const normalized = trimmed.replace(/^\/+/, '');
  if (!normalized) {
    throw new Error('CardWallBackdrop staticFile src must not be empty after normalizing leading slash');
  }
  return { kind: 'static-file', normalized };
}

/**
 * Resolves which branch CardWallBackdrop renders for a slot:
 * `renderContent` takes priority over `src`, which falls back to `neutral-wireframe`.
 * Validates `src` through `resolveCardWallImageSource` whenever `local-image` is chosen.
 */
export function resolveCardWallSlotRenderMode(slot: {
  src?: string;
  renderContent?: unknown;
}): { mode: CardWallSlotRenderMode; image?: CardWallResolvedImageSource } {
  if (typeof slot.renderContent === 'function') {
    return { mode: 'custom-render' };
  }
  if (slot.src !== undefined && slot.src !== '') {
    return { mode: 'local-image', image: resolveCardWallImageSource(slot.src) };
  }
  return { mode: 'neutral-wireframe' };
}

export type CardWallLayoutInput = {
  frame: number;
  aspect?: AspectPreset;
  columns?: number;
  rowsPerColumn?: number;
  speedPxPerFrame?: number;
  direction?: CardWallDirection;
  rotateZDeg?: number;
  rotateXDeg?: number;
  scale?: number;
  blurPx?: number;
  veilOpacity?: number;
  freezeAtFrame?: number;
  skinId?: ComponentSkinId;
  slotsCount: number;
};

export type CardWallColumnPlan = {
  columnIndex: number;
  translateX: number;
  translateY: number;
  slotIndices: number[];
};

export type CardWallLayoutPlan = {
  effectiveFrame: number;
  columnsCount: number;
  cardWidthPx: number;
  gapPx: number;
  blurPx: number;
  veilCss: string;
  gridTransformCss: string;
  columns: CardWallColumnPlan[];
};

export function computeCardWallLayout(input: CardWallLayoutInput): CardWallLayoutPlan {
  const aspect = input.aspect ?? '9:16';
  const defaultCols = aspect === '16:9' ? 5 : 4;
  const columnsCount = Math.round(clamp(input.columns ?? defaultCols, 2, 6));
  const rowsPerColumn = Math.round(clamp(input.rowsPerColumn ?? 6, 3, 10));
  const speed = clamp(input.speedPxPerFrame ?? 1.25, 0, 8);
  const direction = input.direction ?? 'alternating';
  const rotateZ = clamp(input.rotateZDeg ?? -7.5, -25, 25);
  const rotateX = clamp(input.rotateXDeg ?? 10, -25, 25);
  const scale = clamp(input.scale ?? 1.06, 0.85, 1.45);
  const blurPx = clamp(input.blurPx ?? 0, 0, 16);
  const veilOpacity = clamp(input.veilOpacity ?? 0.86, 0, 0.98);
  const slotsCount = Math.max(1, Math.floor(input.slotsCount));

  const rawFrame = Math.max(0, input.frame);
  const effectiveFrame =
    input.freezeAtFrame !== undefined
      ? Math.min(rawFrame, Math.max(0, input.freezeAtFrame))
      : rawFrame;

  const cardWidthPx = aspect === '16:9' ? 380 : 320;
  const gapPx = aspect === '16:9' ? 26 : 22;
  const theme = resolveComponentTheme(input.skinId ?? 'warm-editorial');

  const panX =
    direction === 'left'
      ? -effectiveFrame * speed
      : direction === 'right'
        ? effectiveFrame * speed
        : lerp(14, -18, clamp(effectiveFrame / 180, 0, 1));

  const columns: CardWallColumnPlan[] = [];
  for (let col = 0; col < columnsCount; col += 1) {
    let translateY = 0;
    const staggerBase = col % 2 === 0 ? -40 : -148;
    if (direction === 'alternating') {
      const sign = col % 2 === 0 ? -1 : 1;
      translateY = staggerBase + sign * effectiveFrame * speed;
    } else if (direction === 'up') {
      translateY = staggerBase - effectiveFrame * speed;
    } else if (direction === 'down') {
      translateY = staggerBase + effectiveFrame * speed;
    } else {
      translateY = staggerBase;
    }

    const slotIndices: number[] = [];
    for (let r = 0; r < rowsPerColumn; r += 1) {
      slotIndices.push((col * 2 + r) % slotsCount);
    }

    columns.push({
      columnIndex: col,
      translateX: 0,
      translateY: Number(translateY.toFixed(3)),
      slotIndices,
    });
  }

  const edgeOpacity = Number(clamp(veilOpacity - 0.24, 0, 0.96).toFixed(3));
  const midOpacity = Number(clamp(veilOpacity - 0.10, 0, 0.97).toFixed(3));
  const centerOpacity = Number(veilOpacity.toFixed(3));

  const veilCss = `radial-gradient(circle at 50% 48%, rgba(${theme.veilCenter}, ${centerOpacity}) 0%, rgba(${theme.veilMid}, ${midOpacity}) 56%, rgba(${theme.veilEdge}, ${edgeOpacity}) 100%)`;
  const gridTransformCss = `rotateZ(${rotateZ}deg) rotateX(${rotateX}deg) translate3d(${panX.toFixed(2)}px, 0px, 0px) scale(${scale})`;

  return {
    effectiveFrame,
    columnsCount,
    cardWidthPx,
    gapPx,
    blurPx,
    veilCss,
    gridTransformCss,
    columns,
  };
}

// ── 2. NodeConvergeFlow Math ─────────────────────────────────────────────────

export type FlowSourceNodeInput = {
  id: string;
  label: string;
  subLabel?: string;
  badge?: string;
  value?: string;
  accentColor?: string;
};

export type FlowGeometryOptions = {
  frame: number;
  nodes: readonly FlowSourceNodeInput[];
  aspect?: AspectPreset;
  stageWidth?: number;
  stageHeight?: number;
  startFrame?: number;
  staggerFrames?: number;
  lineDurationFrames?: number;
};

export type ComputedNodePlacement = {
  id: string;
  index: number;
  side: 'left' | 'right';
  row: number;
  rowsOnSide: number;
  x: number;
  y: number;
  width: number;
  height: number;
  popFrame: number;
  visible: boolean;
  lineProgress: number;
  bezierPath: string;
  anchorStart: { x: number; y: number };
  anchorEnd: { x: number; y: number };
  arrowPoints: string;
  showArrow: boolean;
  pulse: { visible: boolean; x: number; y: number };
};

export type ComputedHubPlacement = {
  x: number;
  y: number;
  width: number;
  height: number;
  popFrame: number;
  lockedFrame: number;
  isLocked: boolean;
};

export type NodeConvergeGeometryPlan = {
  stageWidth: number;
  stageHeight: number;
  nodes: ComputedNodePlacement[];
  hub: ComputedHubPlacement;
};

export function evaluateCubicBezier(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  t: number,
): number {
  const c = clamp(t, 0, 1);
  const mt = 1 - c;
  return mt * mt * mt * p0 + 3 * mt * mt * c * p1 + 3 * mt * c * c * p2 + c * c * c * p3;
}

export function computeNodeConvergeGeometry(opts: FlowGeometryOptions): NodeConvergeGeometryPlan {
  const count = opts.nodes.length;
  if (count < 2 || count > 8) {
    throw new Error(`NodeConvergeFlow requires 2 to 8 source nodes; received ${count}`);
  }

  const aspect = opts.aspect ?? '9:16';
  const defaultSafe = resolveAspectSafeBox(aspect);
  const stageWidth = opts.stageWidth ?? defaultSafe.width;
  const stageHeight = opts.stageHeight ?? (aspect === '16:9' ? 420 : 316);
  if (!Number.isFinite(stageWidth) || stageWidth < 480) {
    throw new Error(`NodeConvergeFlow requires finite stageWidth >= 480; received ${stageWidth}`);
  }
  if (!Number.isFinite(stageHeight) || stageHeight < 180) {
    throw new Error(`NodeConvergeFlow requires finite stageHeight >= 180; received ${stageHeight}`);
  }
  const startFrame = opts.startFrame ?? 0;
  const staggerFrames = Math.max(1, opts.staggerFrames ?? 5);
  const lineDuration = Math.max(6, opts.lineDurationFrames ?? 18);

  const leftCount = Math.ceil(count / 2);
  const rightCount = count - leftCount;

  const minNodeW = Math.min(180, Math.floor(stageWidth * 0.27));
  const nodeWidth = Math.round(clamp(stageWidth * (aspect === '16:9' ? 0.24 : 0.28), minNodeW, 360));
  const maxSideRows = Math.max(leftCount, rightCount, 1);
  const verticalGap = maxSideRows >= 4 ? 12 : 20;
  const nodeHeight = Math.floor(
    clamp((stageHeight - (maxSideRows - 1) * verticalGap) / maxSideRows, 36, 96),
  );

  const minHubW = Math.min(196, Math.floor(stageWidth * 0.29));
  const hubWidth = Math.round(clamp(stageWidth * (aspect === '16:9' ? 0.24 : 0.292), minHubW, 380));
  const hubHeight = Math.round(clamp(stageHeight * 0.66, 120, 236));
  const hubX = Math.round((stageWidth - hubWidth) / 2);
  const hubY = Math.round((stageHeight - hubHeight) / 2);

  const hubPopFrame = startFrame + Math.min(12, Math.floor((count * staggerFrames) / 2));
  const lastNodePop = startFrame + (count - 1) * staggerFrames;
  const lockedFrame = lastNodePop + Math.round(lineDuration * 0.85);
  const isLocked = opts.frame >= lockedFrame;

  const computedNodes: ComputedNodePlacement[] = opts.nodes.map((nd, idx) => {
    const isLeft = idx < leftCount;
    const side: 'left' | 'right' = isLeft ? 'left' : 'right';
    const rowsOnSide = isLeft ? leftCount : rightCount;
    const row = isLeft ? idx : idx - leftCount;

    const totalStackH = rowsOnSide * nodeHeight + (rowsOnSide - 1) * verticalGap;
    const topOffset = Math.round((stageHeight - totalStackH) / 2);
    const x = isLeft ? 0 : stageWidth - nodeWidth;
    const y = topOffset + row * (nodeHeight + verticalGap);

    const popFrame = startFrame + idx * staggerFrames;
    const visible = opts.frame >= popFrame;

    const xStart = isLeft ? x + nodeWidth : x;
    const yStart = Math.round(y + nodeHeight / 2);
    const xEnd = isLeft ? hubX - 2 : hubX + hubWidth + 2;
    const rowSpread = rowsOnSide > 1 ? (row / (rowsOnSide - 1) - 0.5) * (hubHeight * 0.52) : 0;
    const yEnd = Math.round(hubY + hubHeight / 2 + rowSpread);

    const spanX = xEnd - xStart;
    const cx1 = Math.round(xStart + spanX * 0.5);
    const cx2 = Math.round(xStart + spanX * 0.55);
    const bezierPath = `M ${xStart} ${yStart} C ${cx1} ${yStart}, ${cx2} ${yEnd}, ${xEnd} ${yEnd}`;

    const lineProgress = easeOutCubic(clamp((opts.frame - (popFrame + 4)) / lineDuration, 0, 1));
    const pulseT = clamp((opts.frame - (popFrame + 5)) / lineDuration, 0, 1);
    const pulseX = evaluateCubicBezier(xStart, cx1, cx2, xEnd, pulseT);
    const pulseY = evaluateCubicBezier(yStart, yStart, yEnd, yEnd, pulseT);

    const arrowDir = isLeft ? -1 : 1;
    const arrowPoints = `${xEnd},${yEnd} ${xEnd + arrowDir * 10},${yEnd - 6} ${xEnd + arrowDir * 10},${yEnd + 6}`;

    return {
      id: nd.id,
      index: idx,
      side,
      row,
      rowsOnSide,
      x,
      y,
      width: nodeWidth,
      height: nodeHeight,
      popFrame,
      visible,
      lineProgress: Number(lineProgress.toFixed(4)),
      bezierPath,
      anchorStart: { x: xStart, y: yStart },
      anchorEnd: { x: xEnd, y: yEnd },
      arrowPoints,
      showArrow: lineProgress > 0.86,
      pulse: {
        visible: pulseT > 0.02 && pulseT < 0.98,
        x: Number(pulseX.toFixed(2)),
        y: Number(pulseY.toFixed(2)),
      },
    };
  });

  return {
    stageWidth,
    stageHeight,
    nodes: computedNodes,
    hub: {
      x: hubX,
      y: hubY,
      width: hubWidth,
      height: hubHeight,
      popFrame: hubPopFrame,
      lockedFrame,
      isLocked,
    },
  };
}

// ── 3. BigNumberHighlight Math ───────────────────────────────────────────────

export type BigNumberComputeInput = {
  frame: number;
  value: number;
  fromValue?: number;
  startFrame?: number;
  rollDurationFrames?: number;
  stampAtFrame?: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
};

export type BigNumberComputedState = {
  enterProgress: number;
  rollProgress: number;
  numericValue: number;
  formattedValue: string;
  isStamped: boolean;
  stampFrameOffset: number;
};

export function computeBigNumberState(input: BigNumberComputeInput): BigNumberComputedState {
  if (!Number.isFinite(input.value)) {
    throw new Error('BigNumberHighlight requires a finite numeric value');
  }
  if (input.fromValue !== undefined && !Number.isFinite(input.fromValue)) {
    throw new Error('BigNumberHighlight requires a finite numeric fromValue');
  }
  if (input.rollDurationFrames !== undefined && !Number.isFinite(input.rollDurationFrames)) {
    throw new Error('BigNumberHighlight requires a finite rollDurationFrames');
  }
  const startFrame = input.startFrame ?? 0;
  const rollDuration = Math.max(1, input.rollDurationFrames ?? 20);
  const fromValue = input.fromValue ?? 0;
  const decimals = Math.round(clamp(input.decimals ?? 0, 0, 4));
  const stampAt = input.stampAtFrame ?? startFrame + Math.round(rollDuration * 0.85);

  const localF = input.frame - startFrame;
  const enterProgress = easeOutCubic(clamp(localF / 12, 0, 1));
  const rollProgress = localF <= 0 ? 0 : easeOutCubic(clamp(localF / rollDuration, 0, 1));
  const rawVal = lerp(fromValue, input.value, rollProgress);
  const factor = 10 ** decimals;
  const numericValue = Math.round(rawVal * factor) / factor;
  const fixedStr = decimals > 0 ? numericValue.toFixed(decimals) : String(Math.round(numericValue));
  const formattedValue = `${input.prefix ?? ''}${fixedStr}${input.suffix ?? ''}`;

  return {
    enterProgress: Number(enterProgress.toFixed(4)),
    rollProgress: Number(rollProgress.toFixed(4)),
    numericValue,
    formattedValue,
    isStamped: input.frame >= stampAt,
    stampFrameOffset: Math.max(0, input.frame - stampAt),
  };
}

// ── 4. StepPillProgress Math & Safe-Zone Guardrails ──────────────────────────

export type StepPillItem = {
  id: string;
  code?: string;
  label: string;
  startFrame?: number;
};

export type StepPillResolveInput = {
  steps: readonly StepPillItem[];
  frame?: number;
  activeStepIndex?: number;
  aspect?: AspectPreset;
  safeBox?: Partial<Pick<SafeBox, 'x' | 'y' | 'width' | 'height'>>;
};

export type ResolvedStepPillItem = {
  id: string;
  code: string;
  label: string;
  index: number;
  state: 'done' | 'active' | 'upcoming';
};

export type StepPillLayoutMetrics = {
  density: 'regular' | 'compact' | 'dense';
  containerPaddingX: number;
  containerGap: number;
  pillPaddingX: number;
  codeFontSize: number;
  labelFontSize: number;
  arrowFontSize: number;
  estimatedPillWidthPx: number;
};

export type ResolvedStepPillPlan = {
  activeIndex: number;
  safeBox: SafeBox;
  layout: StepPillLayoutMetrics;
  items: ResolvedStepPillItem[];
};

export function resolveStepPillState(input: StepPillResolveInput): ResolvedStepPillPlan {
  const count = input.steps.length;
  if (count < 2 || count > 6) {
    throw new Error(`StepPillProgress requires 2 to 6 steps; received ${count}`);
  }

  const aspect = input.aspect ?? '9:16';
  const safeBox = resolveAspectSafeBox(aspect, input.safeBox);
  const minSafeTop = aspect === '9:16' ? 130 : 56;
  if (safeBox.y < minSafeTop) {
    throw new Error(
      `StepPillProgress safe-zone violation: top=${safeBox.y}px must be >= ${minSafeTop}px on ${aspect} (never render an edge-to-edge top chapter black bar)`,
    );
  }
  if (aspect === '9:16' && (safeBox.x < 104 || safeBox.x + safeBox.width > 936)) {
    throw new Error(
      `StepPillProgress horizontal 20:9 safe-zone violation: [${safeBox.x}, ${safeBox.x + safeBox.width}] must stay inside [104, 936]`,
    );
  }
  if (safeBox.x < 0 || safeBox.width <= 0 || safeBox.x + safeBox.width > safeBox.canvasWidth) {
    throw new Error(
      `StepPillProgress safe-zone bounds violation: [${safeBox.x}, ${safeBox.x + safeBox.width}] exceeds canvasWidth ${safeBox.canvasWidth}`,
    );
  }

  for (let i = 0; i < count; i += 1) {
    const lbl = typeof input.steps[i]?.label === 'string' ? input.steps[i].label.trim() : '';
    if (!lbl) {
      throw new Error(`StepPillProgress step[${i}] label must be a non-empty string`);
    }
  }

  let activeIndex = 0;
  if (input.activeStepIndex !== undefined) {
    if (!Number.isFinite(input.activeStepIndex)) {
      throw new Error('StepPillProgress activeStepIndex must be a finite number');
    }
    activeIndex = Math.round(clamp(input.activeStepIndex, 0, count - 1));
  } else if (input.frame !== undefined) {
    const f = input.frame;
    for (let i = 0; i < count; i += 1) {
      const sf = input.steps[i].startFrame;
      if (sf !== undefined && f >= sf) {
        activeIndex = i;
      }
    }
  }

  const density: StepPillLayoutMetrics['density'] =
    aspect === '9:16' && count >= 5
      ? 'dense'
      : aspect === '9:16' && count >= 4
        ? 'compact'
        : 'regular';
  const containerPaddingX = density === 'dense' ? 8 : density === 'compact' ? 12 : 14;
  const containerGap = density === 'dense' ? 4 : density === 'compact' ? 6 : 10;
  const pillPaddingX = density === 'dense' ? 6 : density === 'compact' ? 10 : 14;
  const codeFontSize = density === 'dense' ? 14 : density === 'compact' ? 17 : 19;
  const labelFontSize = density === 'dense' ? 15 : density === 'compact' ? 19 : 21;
  const arrowFontSize = density === 'dense' ? 13 : density === 'compact' ? 16 : 19;
  const arrowTotalPx = (count - 1) * (arrowFontSize + containerGap * 2);
  const estimatedPillWidthPx = Number(
    ((safeBox.width - containerPaddingX * 2 - arrowTotalPx) / count).toFixed(2),
  );

  const items: ResolvedStepPillItem[] = input.steps.map((st, idx) => ({
    id: st.id,
    code: st.code ?? String(idx + 1).padStart(2, '0'),
    label: st.label.trim(),
    index: idx,
    state: idx < activeIndex ? 'done' : idx === activeIndex ? 'active' : 'upcoming',
  }));

  return {
    activeIndex,
    safeBox,
    layout: {
      density,
      containerPaddingX,
      containerGap,
      pillPaddingX,
      codeFontSize,
      labelFontSize,
      arrowFontSize,
      estimatedPillWidthPx,
    },
    items,
  };
}
