/**
 * Derived from vendor/muzhi-knowledge-pilot/src/theme.ts (MIT, Copyright (c) 2026 牧之远见（JasperMZ-Zcy）).
 * Modified 2026-12-16 by OldBulls: bound to all 4 director-cut-studio skin tokens
 * (alert-ledger, clean-product-glass, obsidian-terminal, warm-editorial) with zero restricted fonts.
 */

import { resolveSkinTokens, type SkinId, type SkinTokens } from '../../_shared/skins.ts';

export type PilotSkinTheme = {
  readonly skinId: SkinId;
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
  readonly cardShadow: string;
  readonly radiusMd: number;
  readonly radiusSm: number;
};

export function createPilotTheme(skinId: SkinId = 'warm-editorial', overrides?: Partial<SkinTokens>): PilotSkinTheme {
  const s = resolveSkinTokens(skinId, overrides);
  return {
    skinId: s.id,
    isDark: s.isDark,
    canvasBg: s.canvasBg,
    surface: s.surface,
    surfaceElevated: s.surfaceElevated,
    glassOverlay: s.glassOverlay,
    borderSubtle: s.borderSubtle,
    textPrimary: s.textPrimary,
    textSecondary: s.textSecondary,
    accentPrimary: s.accentPrimary,
    accentSecondary: s.accentSecondary,
    statusSafe: s.statusSafe,
    statusDanger: s.statusDanger,
    fontDisplay: s.fontDisplay,
    fontBody: s.fontBody,
    fontMono: s.fontMono,
    cardShadow: s.shadowElevation.card,
    radiusMd: s.borderRadius.md,
    radiusSm: s.borderRadius.sm,
  };
}

export function pilotBackdropCss(theme: PilotSkinTheme): string {
  const gridLine = theme.isDark ? 'rgba(255, 255, 255, 0.045)' : 'rgba(28, 25, 23, 0.055)';
  return `repeating-linear-gradient(0deg, transparent 0px, transparent 61px, ${gridLine} 62px), linear-gradient(155deg, ${theme.canvasBg} 0%, ${theme.surfaceElevated} 100%)`;
}
