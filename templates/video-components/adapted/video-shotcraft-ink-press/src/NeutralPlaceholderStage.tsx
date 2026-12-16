/**
 * Honest wireframe placeholder stage for adapted/video-shotcraft-ink-press (P0-3).
 * License: Apache-2.0 — Copyright 2026 Wei Yihao (template structure); modifications 2026-12-16 by OldBulls.
 * Explicitly displays wireframe slot metadata so placeholder previews NEVER fabricate real product UI.
 */

import React from 'react';
import { AbsoluteFill } from 'remotion';
import type { SkinTokens } from '../../_shared/skins.ts';

export type NeutralPlaceholderStageProps = {
  skin: SkinTokens;
  shotId: string;
  shotLabel: string;
  requiredSlotKey: string;
  actionSummary: string;
  brandName?: string;
};

export const NeutralPlaceholderStage: React.FC<NeutralPlaceholderStageProps> = ({
  skin,
  shotId,
  shotLabel,
  requiredSlotKey,
  actionSummary,
  brandName,
}) => {
  return (
    <AbsoluteFill
      data-ink-press-placeholder-shot={shotId}
      style={{
        backgroundColor: skin.canvasBg,
        color: skin.textPrimary,
        fontFamily: skin.fontBody,
        padding: '84px 110px 156px',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div
          style={{
            padding: '8px 18px',
            borderRadius: skin.borderRadius.pill,
            border: `2px dashed ${skin.accentPrimary}`,
            color: skin.accentPrimary,
            fontFamily: skin.fontMono,
            fontSize: 22,
            fontWeight: 700,
          }}
        >
          PLACEHOLDER WIREFRAME · {shotId.toUpperCase()}
        </div>
        <div style={{ color: skin.textSecondary, fontFamily: skin.fontMono, fontSize: 22 }}>
          mediaSlots.{requiredSlotKey}
        </div>
      </div>

      <div
        style={{
          flex: 1,
          margin: '32px 0',
          border: `3px dashed ${skin.borderSubtle}`,
          borderRadius: skin.borderRadius.lg,
          background: skin.surface,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 20,
          padding: 48,
          textAlign: 'center',
        }}
      >
        {brandName ? (
          <div style={{ color: skin.accentPrimary, fontFamily: skin.fontDisplay, fontSize: 34, fontWeight: 800 }}>
            {brandName}
          </div>
        ) : null}
        <div style={{ fontFamily: skin.fontDisplay, fontSize: 58, fontWeight: 800, color: skin.textPrimary }}>
          {shotLabel}
        </div>
        <div style={{ maxWidth: 1120, fontSize: 32, lineHeight: 1.5, color: skin.textSecondary }}>
          {actionSummary}
        </div>
        <div
          style={{
            marginTop: 12,
            padding: '10px 24px',
            borderRadius: skin.borderRadius.sm,
            background: skin.surfaceElevated,
            color: skin.textSecondary,
            fontFamily: skin.fontMono,
            fontSize: 22,
          }}
        >
          结构占位预览 · 正式出片请按 vendor/video-shotcraft/template/TEMPLATE.md 替换为目标产品真实 2x/4x 截图
        </div>
      </div>
    </AbsoluteFill>
  );
};
