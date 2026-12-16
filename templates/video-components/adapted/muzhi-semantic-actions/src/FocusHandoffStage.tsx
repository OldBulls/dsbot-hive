/**
 * Skin-wrapped FocusHandoff stage adapter around vendor/muzhi-semantic-actions/src/FocusHandoff.tsx.
 * Upstream License: MIT — Copyright (c) 2026 牧之远见（JasperMZ-Zcy）
 * Adapted 2026-12-16 by OldBulls: binds 4 director-cut-studio skin tokens, enforces staggered focus
 * clearing before incoming lock-in, and offers built-in themed card rendering when custom visuals are omitted.
 */

import React from 'react';
import { FocusHandoff } from '../../../vendor/muzhi-semantic-actions/src/FocusHandoff.tsx';
import { resolveSkinTokens, type SkinId, type SkinTokens } from '../../_shared/skins.ts';
import { resolveSafeZone, type AspectOrientation } from '../../_shared/safety.ts';
import { buildFocusHandoffPlan } from './layout.ts';

export type FocusLayerSpec = {
  id: string;
  kicker?: string;
  title: string;
  summary?: string;
  visual?: React.ReactNode;
};

export type FocusHandoffStageProps = {
  frame: number;
  from: FocusLayerSpec;
  to: FocusLayerSpec;
  orientation?: AspectOrientation;
  skinId?: SkinId;
  fromHoldFrames?: number;
  handoffFrames?: number;
  minReadingHoldFrames?: number;
  safeBottomPx?: number;
};

function renderDefaultCard(
  spec: FocusLayerSpec,
  skin: SkinTokens,
  orientation: AspectOrientation,
  safeBottomPx?: number,
): React.ReactNode {
  const safe = resolveSafeZone(orientation, safeBottomPx);
  return (
    <div
      style={{
        position: 'absolute',
        top: safe.top,
        left: safe.left,
        right: safe.right,
        bottom: safe.bottom,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
      }}
    >
      <div
        style={{
          padding: orientation === 'vertical' ? '52px 44px' : '56px 64px',
          background: skin.surface,
          border: `1px solid ${skin.borderSubtle}`,
          borderTop: `6px solid ${skin.accentPrimary}`,
          borderRadius: skin.borderRadius.lg,
          boxShadow: skin.shadowElevation.card,
          fontFamily: skin.fontBody,
          color: skin.textPrimary,
        }}
      >
        {spec.kicker ? (
          <div
            style={{
              color: skin.accentPrimary,
              fontFamily: skin.fontMono,
              fontSize: 24,
              fontWeight: 700,
              letterSpacing: 1.5,
              marginBottom: 18,
            }}
          >
            {spec.kicker}
          </div>
        ) : null}
        <div
          style={{
            fontFamily: skin.fontDisplay,
            fontSize: orientation === 'vertical' ? 62 : 58,
            fontWeight: 800,
            lineHeight: 1.2,
          }}
        >
          {spec.title}
        </div>
        {spec.summary ? (
          <div
            style={{
              marginTop: 26,
              color: skin.textSecondary,
              fontSize: orientation === 'vertical' ? 36 : 34,
              lineHeight: 1.55,
              fontWeight: 500,
            }}
          >
            {spec.summary}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export const FocusHandoffStage: React.FC<FocusHandoffStageProps> = ({
  frame,
  from,
  to,
  orientation = 'landscape',
  skinId = 'clean-product-glass',
  fromHoldFrames = 30,
  handoffFrames = 24,
  minReadingHoldFrames = 28,
  safeBottomPx,
}) => {
  const skin = resolveSkinTokens(skinId);
  const plan = buildFocusHandoffPlan({
    orientation,
    fromHoldFrames,
    handoffFrames,
    minReadingHoldFrames,
    safeBottomPx,
  });

  return (
    <div
      data-adapted-component="muzhi-focus-handoff-stage"
      data-skin={skin.id}
      style={{ width: plan.width, height: plan.height, position: 'relative' }}
    >
      <FocusHandoff
        frame={frame}
        width={plan.width}
        height={plan.height}
        events={plan.events}
        theme={{ background: skin.canvasBg }}
        from={{
          id: from.id,
          visual: from.visual ?? renderDefaultCard(from, skin, orientation, safeBottomPx),
        }}
        to={{
          id: to.id,
          visual: to.visual ?? renderDefaultCard(to, skin, orientation, safeBottomPx),
        }}
      />
    </div>
  );
};
