/**
 * First-party safe-zone geometry and single-line Chinese subtitle guards.
 * MIT License — Copyright (c) 2026 OldBulls.
 */

export type AspectOrientation = 'vertical' | 'landscape';

export type SafeZoneSpec = {
  readonly width: number;
  readonly height: number;
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly subtitleBottom: number;
  readonly maxSubtitleChars: number;
};

/**
 * 20:9 fullscreen crop & platform UI safe-zone contract:
 * - Vertical 1080x1920 (9:16): top >= 130px, bottom >= 380px, right >= 120px (avoid likes/comments rail), subtitle <= 14 chars.
 * - Landscape 1920x1080 (16:9): top >= 64px, bottom >= 110px, left/right >= 96px, subtitle <= 20 chars.
 */
export const SAFE_ZONES: Readonly<Record<AspectOrientation, SafeZoneSpec>> = Object.freeze({
  vertical: {
    width: 1080,
    height: 1920,
    top: 140,
    bottom: 400,
    left: 72,
    right: 120,
    subtitleBottom: 388,
    maxSubtitleChars: 14,
  },
  landscape: {
    width: 1920,
    height: 1080,
    top: 64,
    bottom: 112,
    left: 96,
    right: 96,
    subtitleBottom: 72,
    maxSubtitleChars: 20,
  },
});

export type SubtitleCheckResult = {
  ok: boolean;
  text: string;
  charCount: number;
  maxChars: number;
  errors: string[];
};

const TRAILING_PUNCT_RE = /[。！？，、；：.!?,;:…—\-]+$/g;

/**
 * Normalize and enforce single-line Chinese subtitle discipline:
 * - Strips trailing sentence punctuation;
 * - Rejects multi-line breaks (single-line only, zero orphan wraps);
 * - Enforces <= 14 chars on vertical 9:16 and <= 20 chars on landscape 16:9.
 */
export function normalizeSingleLineSubtitle(
  rawText: string,
  orientation: AspectOrientation,
  options: { strict?: boolean; maxCharsOverride?: number } = {},
): SubtitleCheckResult {
  const maxChars = options.maxCharsOverride ?? SAFE_ZONES[orientation].maxSubtitleChars;
  const errors: string[] = [];
  const raw = String(rawText ?? '');

  if (/[\r\n]/.test(raw)) {
    errors.push('单行字幕禁止包含换行符（必须保持 100% 单行零折行孤字）');
  }

  const collapsed = raw.replace(/\s+/g, ' ').trim();
  const stripped = collapsed.replace(TRAILING_PUNCT_RE, '').trim();
  const chars = Array.from(stripped);

  if (chars.length === 0) {
    errors.push('字幕文案不能为空');
  }
  if (chars.length > maxChars) {
    errors.push(
      `${orientation === 'vertical' ? '竖屏' : '横屏'}单行字幕超长：当前 ${chars.length} 字，上限 ${maxChars} 字（"${stripped}"）`,
    );
  }

  const result: SubtitleCheckResult = {
    ok: errors.length === 0,
    text: stripped,
    charCount: chars.length,
    maxChars,
    errors,
  };

  if (options.strict && !result.ok) {
    throw new Error(`SubtitleConstraintError: ${errors.join('；')}`);
  }
  return result;
}

export function resolveSafeZone(
  orientation: AspectOrientation,
  customBottom?: number,
): SafeZoneSpec & { contentWidth: number; contentHeight: number } {
  const base = SAFE_ZONES[orientation];
  const minBottom = orientation === 'vertical' ? 380 : 96;
  const bottom = customBottom !== undefined ? Math.max(minBottom, customBottom) : base.bottom;
  return {
    ...base,
    bottom,
    contentWidth: base.width - base.left - base.right,
    contentHeight: base.height - base.top - bottom,
  };
}

export function clamp(value: number, lo = 0, hi = 1): number {
  return Math.min(hi, Math.max(lo, value));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

export function easeOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return 1 - (1 - c) ** 3;
}

export function easeInOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 4 * c * c * c : 1 - ((-2 * c + 2) ** 3) / 2;
}
