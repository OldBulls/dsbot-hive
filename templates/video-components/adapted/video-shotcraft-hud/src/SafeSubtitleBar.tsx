/**
 * Derived from vendor/video-shotcraft/assets/lib/Caption.tsx.
 * Original License: Apache-2.0 — Copyright 2026 Wei Yihao.
 * Modified 2026-12-16 by OldBulls under Apache-2.0 (NOT relicensed to MIT):
 * - Upgraded from fixed 22px mono strip into dual-mode SafeSubtitleBar:
 *   1) mode="subtitle" (default): 56px single-line Chinese main subtitle enforcing
 *      <= 14 chars on vertical 9:16 (above 20:9 bottom safe line >= 380px) and
 *      <= 20 chars on landscape 16:9, stripping trailing punctuation with nowrap;
 *   2) mode="badge": preserves original 22px mono uppercase info-strip bound to skin tokens.
 */

import React from 'react';
import { useCurrentFrame } from 'remotion';
import { resolveSkinTokens, type SkinId } from '../../_shared/skins.ts';
import type { AspectOrientation } from '../../_shared/safety.ts';
import { computeSafeSubtitleLayout, type CaptionMode } from './hud-math.ts';

export type SafeSubtitleBarProps = {
  text: string;
  durationFrames: number;
  mode?: CaptionMode;
  orientation?: AspectOrientation;
  skinId?: SkinId;
  safeBottomPx?: number;
  strict?: boolean;
  frame?: number;
};

export const SafeSubtitleBar: React.FC<SafeSubtitleBarProps> = ({
  text,
  durationFrames,
  mode = 'subtitle',
  orientation = 'vertical',
  skinId = 'warm-editorial',
  safeBottomPx,
  strict,
  frame: frameProp,
}) => {
  const ownFrame = useCurrentFrame();
  const frame = frameProp ?? ownFrame;
  const skin = resolveSkinTokens(skinId);
  const layout = computeSafeSubtitleLayout({
    text,
    orientation,
    mode,
    frame,
    durationFrames,
    safeBottomPx,
    strict,
  });

  if (mode === 'badge') {
    return (
      <div
        data-adapted-component="shotcraft-safe-subtitle-bar"
        data-mode="badge"
        data-skin={skin.id}
        style={{
          position: 'absolute',
          left: layout.leftPx,
          right: layout.rightPx,
          bottom: layout.bottomPx,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          gap: 14,
          fontFamily: skin.fontMono,
          fontSize: layout.fontSizePx,
          letterSpacing: '0.14em',
          textTransform: 'uppercase',
          color: skin.textSecondary,
          opacity: layout.opacity,
          transform: `translateY(${layout.translateYPx}px)`,
          pointerEvents: 'none',
          whiteSpace: 'nowrap',
        }}
      >
        <span
          style={{
            width: 8,
            height: 8,
            background: skin.accentPrimary,
            display: 'inline-block',
          }}
        />
        <span>{layout.check.text}</span>
      </div>
    );
  }

  return (
    <div
      data-adapted-component="shotcraft-safe-subtitle-bar"
      data-mode="subtitle"
      data-orientation={orientation}
      data-char-count={layout.check.charCount}
      data-skin={skin.id}
      style={{
        position: 'absolute',
        left: layout.leftPx,
        right: layout.rightPx,
        bottom: layout.bottomPx,
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        opacity: layout.opacity,
        transform: `translateY(${layout.translateYPx}px)`,
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          padding: '14px 34px',
          borderRadius: skin.borderRadius.sm,
          background: skin.isDark ? 'rgba(0, 0, 0, 0.82)' : 'rgba(18, 19, 24, 0.88)',
          borderBottom: `4px solid ${skin.accentPrimary}`,
          color: '#FFFFFF',
          fontFamily: skin.fontDisplay,
          fontSize: layout.fontSizePx,
          fontWeight: 700,
          lineHeight: 1.18,
          whiteSpace: 'nowrap',
          letterSpacing: '0.02em',
        }}
      >
        {layout.check.text}
      </div>
    </div>
  );
};
