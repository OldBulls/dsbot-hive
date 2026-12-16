/**
 * Derived from vendor/video-shotcraft/template/src/aifl/Main.tsx.
 * Original License: Apache-2.0 — Copyright 2026 Wei Yihao.
 * Modified 2026-12-16 by OldBulls under Apache-2.0 (NOT relicensed to MIT):
 * - Removed hardcoded "AI Foundation Lab" brand, English captions, and missing Mixkit audio paths;
 * - Introduced fully parameterized InkPressPromoConfig with placeholder vs production validation;
 * - Added automatic 10-shot timeline shifting (`buildInkPressTimeline`) and <=20-char landscape
 *   single-line Chinese caption checks.
 */

import { isSkinId, type SkinId } from '../../_shared/skins.ts';
import { normalizeSingleLineSubtitle } from '../../_shared/safety.ts';

export const INK_PRESS_SHOT_ORDER = Object.freeze([
  'morning',
  'card1',
  'table',
  'macro',
  'card2',
  'chart',
  'cardWbr',
  'wbr',
  'card3',
  'outro',
] as const);

export type InkPressShotId = (typeof INK_PRESS_SHOT_ORDER)[number];

export const DEFAULT_SHOT_DURATIONS: Readonly<Record<InkPressShotId, number>> = Object.freeze({
  morning: 220,
  card1: 55,
  table: 190,
  macro: 100,
  card2: 55,
  chart: 105,
  cardWbr: 50,
  wbr: 110,
  card3: 55,
  outro: 145,
});

export type InkPressTitleCardSpec = {
  text: string;
  sub?: string;
  subDigits?: string;
};

export type InkPressCaptionCue = {
  shotId: InkPressShotId;
  offsetFrames: number;
  durationFrames: number;
  text: string;
};

export type InkPressSfxCue = {
  shotId: InkPressShotId;
  offsetFrames: number;
  durationFrames: number;
  src: string;
  volume: number;
};

export type InkPressMediaSlots = {
  projectsFull?: string;
  detailFull?: string;
  papersFull?: string;
  wbrFull?: string;
  heroCard4x?: string;
  layoutJson?: string;
};

export type InkPressPromoConfig = {
  schemaVersion: 1;
  mode: 'placeholder' | 'production';
  skinId: SkinId;
  fps: number;
  brand: {
    name: string;
    kicker: string;
    tagline: string;
  };
  shotDurations?: Partial<Record<InkPressShotId, number>>;
  titleCards: {
    card1: InkPressTitleCardSpec;
    card2: InkPressTitleCardSpec;
    cardWbr: InkPressTitleCardSpec;
    card3: InkPressTitleCardSpec;
  };
  captions: InkPressCaptionCue[];
  mediaSlots: InkPressMediaSlots;
  audio: {
    sfxEnabled: boolean;
    bgmEnabled: boolean;
    bgmSrc?: string;
    bgmVolume?: number;
    sfxCues: InkPressSfxCue[];
  };
};

export type ResolvedShotWindow = {
  id: InkPressShotId;
  from: number;
  duration: number;
  end: number;
};

export type InkPressTimeline = {
  fps: number;
  shots: Record<InkPressShotId, ResolvedShotWindow>;
  orderedShots: ResolvedShotWindow[];
  totalFrames: number;
  totalSeconds: number;
  flashCutFrames: number[];
  absoluteCaptions: Array<{ from: number; duration: number; text: string; shotId: InkPressShotId }>;
  absoluteSfx: Array<{ from: number; duration: number; src: string; volume: number; shotId: InkPressShotId }>;
};

/**
 * Parses `*accent*` spans in both Chinese and English copy (supports inline CJK without spaces).
 */
export function parseAccentSegments(text: string): Array<{ text: string; accent: boolean }> {
  const result: Array<{ text: string; accent: boolean }> = [];
  const raw = String(text ?? '');
  const re = /\*([^*]+)\*/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(raw)) !== null) {
    if (match.index > cursor) {
      result.push({ text: raw.slice(cursor, match.index), accent: false });
    }
    result.push({ text: match[1], accent: true });
    cursor = match.index + match[0].length;
  }
  if (cursor < raw.length) {
    result.push({ text: raw.slice(cursor), accent: false });
  }
  return result.filter((seg) => seg.text.length > 0);
}

/**
 * Rebuilds the entire 10-shot Ink Press timeline automatically from shotDurations.
 * Guarantees contiguous windows, exact flash-cut seam alignment, and shifted caption/SFX frames.
 */
export function buildInkPressTimeline(config: InkPressPromoConfig): InkPressTimeline {
  const fps = config.fps > 0 ? config.fps : 30;
  const shots = {} as Record<InkPressShotId, ResolvedShotWindow>;
  const orderedShots: ResolvedShotWindow[] = [];

  let cursor = 0;
  for (const id of INK_PRESS_SHOT_ORDER) {
    const requested = config.shotDurations?.[id];
    const duration =
      requested !== undefined && Number.isInteger(requested) && requested > 0
        ? requested
        : DEFAULT_SHOT_DURATIONS[id];
    const win: ResolvedShotWindow = { id, from: cursor, duration, end: cursor + duration };
    shots[id] = win;
    orderedShots.push(win);
    cursor += duration;
  }

  // Matches original Main.tsx flash cuts straddling live feature scene entries
  const flashCutFrames = [shots.table.from, shots.macro.from, shots.chart.from, shots.wbr.from];

  const absoluteCaptions = (config.captions || []).map((c) => {
    const base = shots[c.shotId];
    return {
      shotId: c.shotId,
      from: base.from + Math.max(0, Math.trunc(c.offsetFrames)),
      duration: Math.max(16, Math.trunc(c.durationFrames)),
      text: normalizeSingleLineSubtitle(c.text, 'landscape', { strict: false }).text,
    };
  });

  const absoluteSfx = config.audio?.sfxEnabled
    ? (config.audio.sfxCues || []).map((s) => {
        const base = shots[s.shotId];
        return {
          shotId: s.shotId,
          from: base.from + Math.max(0, Math.trunc(s.offsetFrames)),
          duration: Math.max(8, Math.trunc(s.durationFrames)),
          src: s.src,
          volume: Math.max(0, Math.min(1, s.volume)),
        };
      })
    : [];

  return {
    fps,
    shots,
    orderedShots,
    totalFrames: cursor,
    totalSeconds: Number((cursor / fps).toFixed(2)),
    flashCutFrames,
    absoluteCaptions,
    absoluteSfx,
  };
}

export function validateInkPressConfig(config: InkPressPromoConfig): {
  ok: boolean;
  errors: string[];
  warnings: string[];
} {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!config || typeof config !== 'object') {
    return { ok: false, errors: ['config 必须为对象'], warnings: [] };
  }
  if (config.mode !== 'placeholder' && config.mode !== 'production') {
    errors.push(`mode 必须为 placeholder 或 production，实际：${String(config.mode)}`);
  }
  if (!isSkinId(config.skinId)) {
    errors.push(`未知 skinId：${String(config.skinId)}`);
  }
  if (!config.brand?.name?.trim()) {
    errors.push('brand.name 不能为空');
  }
  if (/AI Foundation Lab/i.test(`${config.brand?.name ?? ''} ${config.brand?.kicker ?? ''} ${config.brand?.tagline ?? ''}`)) {
    errors.push('brand 字段仍残留上游示例品牌 "AI Foundation Lab"，请替换为中性占位或目标产品名');
  }

  for (const key of ['card1', 'card2', 'cardWbr', 'card3'] as const) {
    if (!config.titleCards?.[key]?.text?.trim()) {
      errors.push(`titleCards.${key}.text 不能为空`);
    }
  }

  for (const cap of config.captions || []) {
    if (!INK_PRESS_SHOT_ORDER.includes(cap.shotId)) {
      errors.push(`未知字幕归属镜头 shotId：${String(cap.shotId)}`);
      continue;
    }
    const check = normalizeSingleLineSubtitle(cap.text, 'landscape', { strict: false });
    if (!check.ok) {
      errors.push(`字幕（${cap.shotId}）不合规：${check.errors.join('；')}`);
    }
  }

  if (config.mode === 'production') {
    const requiredSlots: Array<keyof InkPressMediaSlots> = [
      'projectsFull',
      'detailFull',
      'papersFull',
      'wbrFull',
      'heroCard4x',
      'layoutJson',
    ];
    for (const slot of requiredSlots) {
      if (!config.mediaSlots?.[slot]?.trim()) {
        errors.push(`production 模式缺失真实产品素材槽位：mediaSlots.${slot}`);
      }
    }
  } else {
    warnings.push('当前处于 placeholder 模式：仅输出结构线框占位，正式出片前须切为 production 并提供真实 2x/4x 产品截图');
  }

  if (config.audio?.bgmEnabled && !config.audio?.bgmSrc?.trim()) {
    errors.push('audio.bgmEnabled 为 true 时必须提供合法的 audio.bgmSrc 路径');
  }
  if (config.audio?.sfxEnabled && (!Array.isArray(config.audio.sfxCues) || config.audio.sfxCues.length === 0)) {
    warnings.push('audio.sfxEnabled 为 true 但 sfxCues 为空，将静音渲染');
  }

  return { ok: errors.length === 0, errors, warnings };
}
