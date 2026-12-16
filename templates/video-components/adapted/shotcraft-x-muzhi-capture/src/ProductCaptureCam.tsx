/**
 * Derived from:
 * 1) vendor/video-shotcraft/assets/lib/PageCam.tsx (Apache-2.0, Copyright 2026 Wei Yihao)
 * 2) vendor/muzhi-semantic-actions/src/SceneCoordinate.ts (MIT, Copyright (c) 2026 牧之远见（JasperMZ-Zcy）)
 *
 * Modified 2026-12-16 by OldBulls under Apache-2.0 (preserving MIT notice for SceneCoordinate.ts):
 * - Unified screenshot & video capture stage using layout-level CSS `zoom` for crisp glyphs;
 * - Enforces mandatory `safeRangeSec` physical video clipping to prevent credential leaks;
 * - Adds inverse-scaled vector cursor + click ripple, solid opaque redaction boxes,
 *   optional scrollBrake, and 4-skin token callout styling.
 */

import React from 'react';
import { AbsoluteFill, Img, OffthreadVideo, staticFile, useCurrentFrame, useVideoConfig } from 'remotion';
import type { ScrollBrake } from '../../../vendor/muzhi-semantic-actions/src/SceneCoordinate.ts';
import { resolveSkinTokens, type SkinId } from '../../_shared/skins.ts';
import { SAFE_ZONES, type AspectOrientation } from '../../_shared/safety.ts';
import {
  computeInverseScaledCursor,
  evaluateScrollBrake,
  resolveSafeVideoFrames,
  sampleCaptureCamera,
  type CaptureCamKey,
} from './capture-math.ts';

export type RedactionBox = {
  x: number;
  y: number;
  width: number;
  height: number;
  label?: string;
};

export type CaptureCursorSpec = {
  x: number;
  y: number;
  desiredScreenSizePx?: number;
  clickAtFrame?: number;
};

export type FocusHighlightSpec = {
  x: number;
  y: number;
  width: number;
  height: number;
  callout?: string;
};

export type ProductCaptureCamProps = {
  mediaType: 'screenshot' | 'video';
  src: string;
  mediaWidth: number;
  mediaHeight: number;
  /** Mandatory for mediaType === 'video': audited credential-free [startSec, endSec]. */
  safeRangeSec?: readonly [number, number];
  mediaDurationSec?: number;
  playbackRate?: number;
  keys: CaptureCamKey[];
  scrollBrake?: ScrollBrake;
  cursor?: CaptureCursorSpec;
  redactionBoxes?: RedactionBox[];
  focusHighlight?: FocusHighlightSpec;
  orientation?: AspectOrientation;
  skinId?: SkinId;
  blur?: number;
  frame?: number;
  children?: React.ReactNode;
};

export const ProductCaptureCam: React.FC<ProductCaptureCamProps> = ({
  mediaType,
  src,
  mediaWidth,
  mediaHeight,
  safeRangeSec,
  mediaDurationSec,
  playbackRate = 1,
  keys,
  scrollBrake,
  cursor,
  redactionBoxes = [],
  focusHighlight,
  orientation = 'landscape',
  skinId = 'clean-product-glass',
  blur = 0,
  frame: frameProp,
  children,
}) => {
  const ownFrame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const frame = frameProp ?? ownFrame;
  const skin = resolveSkinTokens(skinId);
  const vp = SAFE_ZONES[orientation];

  // Physical credential clipping check for video sources
  const videoSafe =
    mediaType === 'video'
      ? resolveSafeVideoFrames({
          safeRangeSec: safeRangeSec as readonly [number, number],
          fps,
          localFrame: frame,
          playbackRate,
          mediaDurationSec,
        })
      : null;

  const scrollState = scrollBrake ? evaluateScrollBrake(scrollBrake, frame, fps) : null;
  const cam = sampleCaptureCamera({
    keys,
    frame,
    viewportWidth: vp.width,
    viewportHeight: vp.height,
    scrollOffsetY: scrollState?.offset ?? 0,
  });

  const cursorMetrics = cursor
    ? computeInverseScaledCursor({
        x: cursor.x,
        y: cursor.y,
        zoom: cam.zoom,
        desiredScreenSizePx: cursor.desiredScreenSizePx ?? 44,
      })
    : null;

  const clickProgress =
    cursor?.clickAtFrame !== undefined && frame >= cursor.clickAtFrame && frame < cursor.clickAtFrame + 14
      ? (frame - cursor.clickAtFrame) / 14
      : null;

  const pageBoxStyle: React.CSSProperties = {
    position: 'absolute',
    width: mediaWidth,
    height: mediaHeight,
    // Layout-level CSS zoom keeps high-DPI screenshots & UI text razor sharp during 1.6x-2.4x push-ins
    zoom: cam.zoom,
    transform: cam.transformCss,
    transformOrigin: cam.transformOriginCss,
    transformStyle: cam.has3D ? 'preserve-3d' : undefined,
    filter: blur > 0 ? `blur(${blur}px)` : undefined,
  };

  return (
    <AbsoluteFill
      data-adapted-component="shotcraft-x-muzhi-product-capture-cam"
      data-skin={skin.id}
      data-media-type={mediaType}
      style={{ overflow: 'hidden', backgroundColor: skin.canvasBg }}
    >
      <div
        style={{
          position: 'absolute',
          inset: 0,
          perspective: cam.has3D ? `${cam.perspectivePx}px` : undefined,
          perspectiveOrigin: `${vp.width / 2}px ${vp.height / 2}px`,
        }}
      >
        <div style={pageBoxStyle}>
          {mediaType === 'screenshot' ? (
            <Img
              src={staticFile(src)}
              style={{ position: 'absolute', left: 0, top: 0, width: mediaWidth, height: mediaHeight }}
            />
          ) : (
            <OffthreadVideo
              src={staticFile(src)}
              muted
              startFrom={videoSafe!.startFromFrame}
              endAt={videoSafe!.endAtFrame}
              playbackRate={playbackRate}
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: mediaWidth,
                height: mediaHeight,
                objectFit: 'cover',
              }}
            />
          )}

          {/* Solid opaque credential redaction boxes (never blur) */}
          {redactionBoxes.map((box, idx) => (
            <div
              key={`redact-${idx}`}
              data-redaction-box={idx}
              style={{
                position: 'absolute',
                left: box.x,
                top: box.y,
                width: box.width,
                height: box.height,
                backgroundColor: skin.isDark ? '#0B0F17' : '#1C1917',
                color: '#FFFFFF',
                borderRadius: 6,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontFamily: skin.fontMono,
                fontSize: Math.max(12, Math.round(14 / cam.zoom)),
                fontWeight: 700,
              }}
            >
              {box.label ?? 'REDACTED'}
            </div>
          ))}

          {/* Optional focus highlight box + skin callout pill */}
          {focusHighlight ? (
            <div
              style={{
                position: 'absolute',
                left: focusHighlight.x,
                top: focusHighlight.y,
                width: focusHighlight.width,
                height: focusHighlight.height,
                border: `${Math.max(2, 4 / cam.zoom)}px solid ${skin.accentPrimary}`,
                borderRadius: 12 / cam.zoom,
                boxShadow: `0 0 0 9999px rgba(0, 0, 0, 0.42)`,
                pointerEvents: 'none',
              }}
            >
              {focusHighlight.callout ? (
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    top: -(44 / cam.zoom),
                    padding: `${6 / cam.zoom}px ${16 / cam.zoom}px`,
                    borderRadius: 999,
                    background: skin.accentPrimary,
                    color: skin.isDark ? '#0B0F17' : '#FFFFFF',
                    fontFamily: skin.fontBody,
                    fontSize: 22 / cam.zoom,
                    fontWeight: 800,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {focusHighlight.callout}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Inverse-scaled vector cursor (constant screen size under CSS zoom) */}
          {cursorMetrics ? (
            <div
              data-cursor-screen-px={Math.round(cursorMetrics.effectiveScreenSizePx)}
              style={{
                position: 'absolute',
                left: cursorMetrics.x,
                top: cursorMetrics.y,
                pointerEvents: 'none',
              }}
            >
              {clickProgress !== null ? (
                <div
                  style={{
                    position: 'absolute',
                    left: -(26 * clickProgress) / cam.zoom,
                    top: -(26 * clickProgress) / cam.zoom,
                    width: (52 * clickProgress) / cam.zoom,
                    height: (52 * clickProgress) / cam.zoom,
                    borderRadius: 999,
                    border: `${3 / cam.zoom}px solid ${skin.accentPrimary}`,
                    opacity: 1 - clickProgress,
                  }}
                />
              ) : null}
              <svg
                width={cursorMetrics.innerSizePx}
                height={cursorMetrics.innerSizePx * 1.2}
                viewBox="0 0 40 48"
                style={{ display: 'block', filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.35))' }}
              >
                <path
                  d="M4 3 L4 39 L13 30 L21 44 L28 40 L20 26 L34 26 Z"
                  fill={skin.isDark ? '#FFFFFF' : '#111827'}
                  stroke={skin.isDark ? '#0B0F17' : '#FFFFFF'}
                  strokeWidth={2.5}
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          ) : null}

          {children}
        </div>
      </div>
    </AbsoluteFill>
  );
};
