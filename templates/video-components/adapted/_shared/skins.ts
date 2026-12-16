/**
 * First-party shared skin tokens for long-term video component library.
 * Synchronized from director-cut-studio/assets/skins/*.tokens.json (MIT, Copyright (c) 2026 OldBulls).
 * Zero restricted commercial font names; only system fonts and SIL OFL 1.1 font families are referenced.
 */

export type SkinId =
  | 'alert-ledger'
  | 'clean-product-glass'
  | 'obsidian-terminal'
  | 'warm-editorial';

export type SkinTokens = {
  readonly id: SkinId;
  readonly name: string;
  readonly isDark: boolean;
  readonly canvasBg: string;
  readonly surface: string;
  readonly surfaceElevated: string;
  readonly glassOverlay: string;
  readonly borderSubtle: string;
  readonly textPrimary: string;
  readonly textSecondary: string;
  readonly accentPrimary: string;
  readonly accentSecondary: string;
  readonly statusSafe: string;
  readonly statusDanger: string;
  readonly fontDisplay: string;
  readonly fontBody: string;
  readonly fontMono: string;
  readonly borderRadius: {
    readonly sm: number;
    readonly md: number;
    readonly lg: number;
    readonly pill: number;
  };
  readonly shadowElevation: {
    readonly card: string;
    readonly floating: string;
  };
  readonly motionCurve: {
    readonly settle: string;
    readonly exit: string;
    readonly enterDurationMs: number;
    readonly minReadingHoldMs: number;
  };
  readonly typographyScale1080p: {
    readonly heroNumberPx: number;
    readonly titlePx: number;
    readonly bodyPx: number;
    readonly minReadablePx: number;
    readonly subtitlePx: number;
  };
};

export const SKINS: Readonly<Record<SkinId, SkinTokens>> = Object.freeze({
  'alert-ledger': {
    id: 'alert-ledger',
    name: '高反差账单预警',
    isDark: true,
    canvasBg: '#121318',
    surface: '#1C1E26',
    surfaceElevated: '#262934',
    glassOverlay: 'rgba(18, 19, 24, 0.80)',
    borderSubtle: 'rgba(255, 255, 255, 0.14)',
    textPrimary: '#FAFAFA',
    textSecondary: '#A1A1AA',
    accentPrimary: '#F59E0B',
    accentSecondary: '#FBBF24',
    statusSafe: '#10B981',
    statusDanger: '#EF4444',
    fontDisplay: '"Smiley Sans", "Source Han Sans SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif',
    fontBody: '"Source Han Sans SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif',
    fontMono: '"JetBrains Mono", "Source Code Pro", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    borderRadius: { sm: 10, md: 18, lg: 26, pill: 999 },
    shadowElevation: {
      card: '0 18px 40px rgba(0, 0, 0, 0.50)',
      floating: '0 28px 60px rgba(0, 0, 0, 0.68)',
    },
    motionCurve: {
      settle: 'cubic-bezier(0.18, 1, 0.3, 1)',
      exit: 'cubic-bezier(0.4, 0, 1, 1)',
      enterDurationMs: 420,
      minReadingHoldMs: 900,
    },
    typographyScale1080p: {
      heroNumberPx: 104,
      titlePx: 58,
      bodyPx: 38,
      minReadablePx: 28,
      subtitlePx: 46,
    },
  },
  'clean-product-glass': {
    id: 'clean-product-glass',
    name: '通透产品磨砂',
    isDark: false,
    canvasBg: '#EEF2F6',
    surface: '#FFFFFF',
    surfaceElevated: '#F8FAFC',
    glassOverlay: 'rgba(255, 255, 255, 0.74)',
    borderSubtle: 'rgba(15, 23, 42, 0.10)',
    textPrimary: '#0F172A',
    textSecondary: '#475569',
    accentPrimary: '#2563EB',
    accentSecondary: '#0EA5E9',
    statusSafe: '#059669',
    statusDanger: '#DC2626',
    fontDisplay: '"Source Han Sans SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif',
    fontBody: '"Source Han Sans SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif',
    fontMono: '"JetBrains Mono", "Source Code Pro", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    borderRadius: { sm: 12, md: 20, lg: 28, pill: 999 },
    shadowElevation: {
      card: '0 16px 38px rgba(15, 23, 42, 0.08)',
      floating: '0 26px 58px rgba(15, 23, 42, 0.14)',
    },
    motionCurve: {
      settle: 'cubic-bezier(0.22, 1, 0.36, 1)',
      exit: 'cubic-bezier(0.4, 0, 0.9, 1)',
      enterDurationMs: 460,
      minReadingHoldMs: 950,
    },
    typographyScale1080p: {
      heroNumberPx: 94,
      titlePx: 54,
      bodyPx: 36,
      minReadablePx: 26,
      subtitlePx: 42,
    },
  },
  'obsidian-terminal': {
    id: 'obsidian-terminal',
    name: '曜石极客终端',
    isDark: true,
    canvasBg: '#0B0F17',
    surface: '#131A26',
    surfaceElevated: '#1B2434',
    glassOverlay: 'rgba(15, 22, 34, 0.76)',
    borderSubtle: 'rgba(148, 163, 184, 0.18)',
    textPrimary: '#F1F5F9',
    textSecondary: '#94A3B8',
    accentPrimary: '#22D3EE',
    accentSecondary: '#38BDF8',
    statusSafe: '#34D399',
    statusDanger: '#FB7185',
    fontDisplay: '"Smiley Sans", "Source Han Sans SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif',
    fontBody: '"Source Han Sans SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif',
    fontMono: '"JetBrains Mono", "Source Code Pro", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    borderRadius: { sm: 10, md: 18, lg: 26, pill: 999 },
    shadowElevation: {
      card: '0 20px 44px rgba(2, 6, 23, 0.55)',
      floating: '0 28px 64px rgba(2, 6, 23, 0.72)',
    },
    motionCurve: {
      settle: 'cubic-bezier(0.22, 1, 0.36, 1)',
      exit: 'cubic-bezier(0.4, 0, 1, 1)',
      enterDurationMs: 480,
      minReadingHoldMs: 950,
    },
    typographyScale1080p: {
      heroNumberPx: 96,
      titlePx: 56,
      bodyPx: 36,
      minReadablePx: 26,
      subtitlePx: 44,
    },
  },
  'warm-editorial': {
    id: 'warm-editorial',
    name: '温润纪实卡片',
    isDark: false,
    canvasBg: '#F6F3EC',
    surface: '#FFFFFF',
    surfaceElevated: '#EFEAE0',
    glassOverlay: 'rgba(255, 252, 245, 0.82)',
    borderSubtle: 'rgba(30, 27, 24, 0.12)',
    textPrimary: '#1C1917',
    textSecondary: '#57534E',
    accentPrimary: '#C26D1F',
    accentSecondary: '#0F766E',
    statusSafe: '#15803D',
    statusDanger: '#B91C1C',
    fontDisplay: '"Source Han Sans SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif',
    fontBody: '"LXGW WenKai", "Source Han Sans SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei UI", sans-serif',
    fontMono: '"Source Code Pro", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    borderRadius: { sm: 8, md: 16, lg: 24, pill: 999 },
    shadowElevation: {
      card: '0 14px 34px rgba(28, 25, 23, 0.08)',
      floating: '0 24px 52px rgba(28, 25, 23, 0.14)',
    },
    motionCurve: {
      settle: 'cubic-bezier(0.2, 0.95, 0.32, 1)',
      exit: 'cubic-bezier(0.4, 0, 0.9, 1)',
      enterDurationMs: 520,
      minReadingHoldMs: 1000,
    },
    typographyScale1080p: {
      heroNumberPx: 92,
      titlePx: 54,
      bodyPx: 36,
      minReadablePx: 26,
      subtitlePx: 42,
    },
  },
});

export const SKIN_IDS: readonly SkinId[] = Object.freeze([
  'alert-ledger',
  'clean-product-glass',
  'obsidian-terminal',
  'warm-editorial',
]);

export function isSkinId(value: string): value is SkinId {
  return Object.prototype.hasOwnProperty.call(SKINS, value);
}

export function resolveSkinTokens(
  skinId: SkinId = 'warm-editorial',
  overrides?: Partial<Omit<SkinTokens, 'id' | 'borderRadius' | 'shadowElevation' | 'motionCurve' | 'typographyScale1080p'>>,
): SkinTokens {
  const base = SKINS[skinId];
  if (!base) {
    throw new Error(`未知皮肤 ID "${String(skinId)}"，允许值：${SKIN_IDS.join(' / ')}`);
  }
  if (!overrides) return base;
  return {
    ...base,
    ...overrides,
  };
}
