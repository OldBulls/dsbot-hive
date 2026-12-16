/**
 * Derived from vendor/muzhi-knowledge-pilot/src/TimelineProgress.tsx
 * Original License: MIT — Copyright (c) 2026 牧之远见（JasperMZ-Zcy）
 * Motion Mechanism Reference: video-shotcraft TimelineTravel (Apache-2.0, Copyright 2026 Wei Yihao)
 * Modified 2026-12-16 by OldBulls:
 * - Upgraded from 720x1280 to 1080x1920 vertical canvas with dynamic 20:9 safe-zone step spacing;
 * - Bound to 4 director-cut-studio skin tokens and parameterized footerNote;
 * - Added optional <=14-char single-line Chinese subtitle bar.
 */

import React from 'react';
import { spring, useCurrentFrame, useVideoConfig } from 'remotion';
import type { SkinId } from '../../_shared/skins.ts';
import { clamp, easeInOutCubic, lerp } from '../../_shared/safety.ts';
import { computeTimelineGeometry, validateVerticalSubtitle } from './layout.ts';
import { createPilotTheme, pilotBackdropCss } from './theme.ts';

export type TimelineStep1080 = {
  index: string;
  title: string;
  detail: string;
};

export type TimelineProgress1080Props = {
  skinId?: SkinId;
  eyebrow: string;
  title: string;
  steps: TimelineStep1080[];
  footerNote?: string;
  /** Optional single-line Chinese subtitle (<= 14 chars). */
  subtitle?: string;
  strictSubtitle?: boolean;
  safeBottomPx?: number;
  frame?: number;
};

export const TimelineProgress1080: React.FC<TimelineProgress1080Props> = ({
  skinId = 'warm-editorial',
  eyebrow,
  title,
  steps,
  footerNote = '按顺序核对，不把结论抢在证据前面',
  subtitle,
  strictSubtitle = true,
  safeBottomPx = 400,
  frame: frameProp,
}) => {
  const ownFrame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const frame = frameProp ?? ownFrame;
  const theme = createPilotTheme(skinId);
  const safeSteps = steps.slice(0, 3);
  const subCheck = validateVerticalSubtitle(subtitle, strictSubtitle);
  const { layout, trackTop, gap, trackSpan, footerTop } = computeTimelineGeometry(
    safeSteps.length,
    safeBottomPx,
  );

  const cursorProgress = easeInOutCubic(clamp((frame - 22) / 123, 0, 1));
  const lineProgress = easeInOutCubic(clamp((frame - 10) / 130, 0, 1));
  const cursorY = trackTop + trackSpan * cursorProgress;
  const lineGrow = trackSpan * lineProgress;
  const trackX = layout.left + 72;

  return (
    <div
      data-adapted-component="muzhi-pilot-timeline-1080"
      data-skin={theme.skinId}
      style={{
        position: 'relative',
        width: layout.width,
        height: layout.height,
        overflow: 'hidden',
        background: pilotBackdropCss(theme),
        color: theme.textPrimary,
        fontFamily: theme.fontBody,
      }}
    >
      {/* Header inside top safe line */}
      <div
        style={{
          position: 'absolute',
          top: layout.top,
          left: layout.left,
          right: layout.right,
        }}
      >
        <div
          style={{
            color: theme.textSecondary,
            fontSize: 28,
            fontWeight: 700,
            letterSpacing: 2,
          }}
        >
          {eyebrow}
        </div>
        <div
          style={{
            marginTop: 22,
            fontFamily: theme.fontDisplay,
            fontSize: 72,
            fontWeight: 800,
            lineHeight: 1.18,
            letterSpacing: -1.5,
          }}
        >
          {title}
        </div>
      </div>

      {/* Vertical track + active line + reading cursor */}
      <div
        style={{
          position: 'absolute',
          left: trackX,
          top: trackTop,
          height: trackSpan,
          width: 4,
          background: theme.borderSubtle,
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: trackX,
          top: trackTop,
          height: lineGrow,
          width: 6,
          background: theme.accentPrimary,
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: trackX - 25,
          top: cursorY - 26,
          width: 56,
          height: 56,
          borderRadius: 28,
          background: theme.accentPrimary,
          border: `8px solid ${theme.canvasBg}`,
          boxShadow: `0 0 0 3px ${theme.accentPrimary}`,
        }}
      />

      {/* Sequential step rows */}
      {safeSteps.map((step, index) => {
        const popAt = index * 45;
        const settle = spring({
          frame: Math.max(0, frame - popAt),
          fps,
          config: { damping: 18, stiffness: 190, mass: 0.7 },
        });
        const visible = index === 0 ? 1 : clamp((frame - popAt) / 10, 0, 1);
        const isCurrent = frame >= popAt && frame < popAt + 46;
        const rowY = trackTop - 52 + index * gap;

        return (
          <div
            key={`${step.index}-${index}`}
            style={{
              position: 'absolute',
              left: trackX + 76,
              top: rowY,
              right: layout.right,
              display: 'grid',
              gridTemplateColumns: '96px 1fr',
              columnGap: 26,
              alignItems: 'start',
              opacity: visible,
              transform: `translateX(${index === 0 ? 0 : lerp(64, 0, settle)}px)`,
            }}
          >
            <div
              style={{
                width: 92,
                height: 92,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: theme.radiusSm,
                color: isCurrent ? (theme.isDark ? '#0B0F17' : '#FFFFFF') : theme.textSecondary,
                background: isCurrent ? theme.accentPrimary : theme.surface,
                border: `2px solid ${isCurrent ? theme.accentPrimary : theme.borderSubtle}`,
                fontFamily: theme.fontMono,
                fontSize: 30,
                fontWeight: 800,
              }}
            >
              {step.index}
            </div>
            <div style={{ paddingTop: 4 }}>
              <div style={{ fontFamily: theme.fontDisplay, fontSize: 48, lineHeight: 1.2, fontWeight: 800 }}>
                {step.title}
              </div>
              <div
                style={{
                  marginTop: 14,
                  color: theme.textSecondary,
                  fontSize: 34,
                  lineHeight: 1.45,
                  fontWeight: 600,
                }}
              >
                {step.detail}
              </div>
            </div>
          </div>
        );
      })}

      {/* Footer note strictly above bottom safe line */}
      {footerNote ? (
        <div
          style={{
            position: 'absolute',
            left: layout.left,
            right: layout.right,
            top: footerTop,
            paddingTop: 22,
            borderTop: `2px solid ${theme.borderSubtle}`,
            color: theme.textSecondary,
            fontSize: 30,
            fontWeight: 700,
          }}
        >
          {footerNote}
        </div>
      ) : null}

      {/* Optional <= 14-char single-line subtitle */}
      {subCheck ? (
        <div
          data-subtitle-chars={subCheck.charCount}
          style={{
            position: 'absolute',
            left: layout.left,
            right: layout.right,
            bottom: layout.subtitleBottomY,
            display: 'flex',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              padding: '14px 32px',
              borderRadius: theme.radiusSm,
              background: theme.isDark ? 'rgba(0, 0, 0, 0.78)' : 'rgba(28, 25, 23, 0.88)',
              color: '#FFFFFF',
              fontSize: 48,
              fontWeight: 700,
              lineHeight: 1.2,
              whiteSpace: 'nowrap',
            }}
          >
            {subCheck.text}
          </div>
        </div>
      ) : null}
    </div>
  );
};
