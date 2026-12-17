/**
 * Self-contained skin tokens & dual-aspect (9:16 / 16:9) safe-zone primitives
 * for generic Remotion motion components.
 *
 * MIT License — Copyright (c) 2026 OldBulls.
 * Only system font families and SIL OFL 1.1 open-source font names are referenced.
 */

export type AspectPreset = '9:16' | '16:9';

export type ComponentSkinId =
  | 'warm-editorial'
  | 'clean-product-glass'
  | 'obsidian-terminal'
  | 'alert-ledger';

export type ComponentThemeTokens = {
  readonly id: ComponentSkinId;
  readonly isDark: boolean;
  readonly canvasBg: string;
  readonly surface: string;
  readonly surfaceElevated: string;
  readonly inkBorder: string;
  readonly borderSubtle: string;
  readonly textPrimary: string;
  readonly textSecondary: string;
  readonly accentPrimary: string;
  readonly accentSecondary: string;
  readonly statusSafe: string;
  readonly statusDanger: string;
  readonly veilCenter: string;
  readonly veilMid: string;
  readonly veilEdge: string;
  readonly fontDisplay: string;
  readonly fontBody: string;
  readonly fontMono: string;
};

export type SafeBox = {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
};

export const COMPONENT_THEMES: Readonly<Record<ComponentSkinId, ComponentThemeTokens>> = Object.freeze({
  'warm-editorial': {
    id: 'warm-editorial',
    isDark: false,
    canvasBg: '#F6F3EC',
    surface: '#FFFDF9',
    surfaceElevated: '#EFEAE0',
    inkBorder: '#1C1917',
    borderSubtle: 'rgba(28, 25, 23, 0.14)',
    textPrimary: '#1C1917',
    textSecondary: '#57534E',
    accentPrimary: '#C26D1F',
    accentSecondary: '#0F766E',
    statusSafe: '#15803D',
    statusDanger: '#B91C1C',
    veilCenter: '246, 243, 236',
    veilMid: '244, 239, 230',
    veilEdge: '238, 232, 220',
    fontDisplay: '"Source Han Sans SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif',
    fontBody: '"LXGW WenKai", "Source Han Sans SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei UI", sans-serif',
    fontMono: '"Source Code Pro", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  },
  'clean-product-glass': {
    id: 'clean-product-glass',
    isDark: false,
    canvasBg: '#EEF2F6',
    surface: '#FFFFFF',
    surfaceElevated: '#F8FAFC',
    inkBorder: '#0F172A',
    borderSubtle: 'rgba(15, 23, 42, 0.12)',
    textPrimary: '#0F172A',
    textSecondary: '#475569',
    accentPrimary: '#2563EB',
    accentSecondary: '#0EA5E9',
    statusSafe: '#059669',
    statusDanger: '#DC2626',
    veilCenter: '238, 242, 246',
    veilMid: '241, 245, 249',
    veilEdge: '226, 232, 240',
    fontDisplay: '"Source Han Sans SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif',
    fontBody: '"Source Han Sans SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif',
    fontMono: '"JetBrains Mono", "Source Code Pro", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  },
  'obsidian-terminal': {
    id: 'obsidian-terminal',
    isDark: true,
    canvasBg: '#0B0F17',
    surface: '#131A26',
    surfaceElevated: '#1B2434',
    inkBorder: '#38BDF8',
    borderSubtle: 'rgba(148, 163, 184, 0.20)',
    textPrimary: '#F1F5F9',
    textSecondary: '#94A3B8',
    accentPrimary: '#22D3EE',
    accentSecondary: '#38BDF8',
    statusSafe: '#34D399',
    statusDanger: '#FB7185',
    veilCenter: '11, 15, 23',
    veilMid: '13, 19, 30',
    veilEdge: '9, 13, 22',
    fontDisplay: '"Smiley Sans", "Source Han Sans SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif',
    fontBody: '"Source Han Sans SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif',
    fontMono: '"JetBrains Mono", "Source Code Pro", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  },
  'alert-ledger': {
    id: 'alert-ledger',
    isDark: true,
    canvasBg: '#121318',
    surface: '#1C1E26',
    surfaceElevated: '#262934',
    inkBorder: '#F59E0B',
    borderSubtle: 'rgba(255, 255, 255, 0.16)',
    textPrimary: '#FAFAFA',
    textSecondary: '#A1A1AA',
    accentPrimary: '#F59E0B',
    accentSecondary: '#FBBF24',
    statusSafe: '#10B981',
    statusDanger: '#EF4444',
    veilCenter: '18, 19, 24',
    veilMid: '22, 24, 31',
    veilEdge: '14, 15, 20',
    fontDisplay: '"Smiley Sans", "Source Han Sans SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif',
    fontBody: '"Source Han Sans SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif',
    fontMono: '"JetBrains Mono", "Source Code Pro", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  },
});

/**
 * Default safe zones respecting 20:9 mobile fullscreen & right-rail social buttons on 9:16,
 * and overscan/subtitle margins on 16:9.
 */
export const DEFAULT_SAFE_BOXES: Readonly<Record<AspectPreset, SafeBox>> = Object.freeze({
  '9:16': {
    x: 116,
    y: 144,
    width: 808,
    height: 1280,
    canvasWidth: 1080,
    canvasHeight: 1920,
  },
  '16:9': {
    x: 120,
    y: 72,
    width: 1680,
    height: 868,
    canvasWidth: 1920,
    canvasHeight: 1080,
  },
});

export function resolveComponentTheme(skinId: ComponentSkinId = 'warm-editorial'): ComponentThemeTokens {
  const theme = COMPONENT_THEMES[skinId];
  if (!theme) {
    throw new Error(`Unsupported skinId "${String(skinId)}"`);
  }
  return theme;
}

export function resolveAspectSafeBox(
  aspect: AspectPreset = '9:16',
  override?: Partial<Pick<SafeBox, 'x' | 'y' | 'width' | 'height'>>,
): SafeBox {
  const base = DEFAULT_SAFE_BOXES[aspect];
  if (!base) {
    throw new Error(`Unsupported aspect "${String(aspect)}"; expected "9:16" or "16:9"`);
  }
  if (!override) return base;
  return {
    ...base,
    ...override,
  };
}
