/**
 * CardWallBackdrop — Full-bleed perspective multi-card / multi-screenshot slow parallax wall
 * with radial frosted veil protecting center safe-zone readability.
 *
 * Supports both neutral vector wireframe slots (zero external images required) and custom image slots,
 * plus deterministic `freezeAtFrame` for static screenshot hold windows.
 *
 * MIT License — Copyright (c) 2026 OldBulls.
 */

import React from 'react';
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from 'remotion';
import {
  type CardWallDirection,
  computeCardWallLayout,
  resolveCardWallImageSource,
  resolveCardWallSlotRenderMode,
} from './flow-math.ts';
import {
  type AspectPreset,
  type ComponentSkinId,
  type SafeBox,
  resolveAspectSafeBox,
  resolveComponentTheme,
} from './tokens.ts';

/**
 * Strictly offline-safe image source for CardWallBackdrop:
 * - Relative Remotion `staticFile()` path (e.g. `"posters/slide-01.png"`)
 * - Base64 raster bitmap `data:image/(png|jpeg|webp|gif|avif);base64,...` URI (verified magic header; ALL `data:image/svg+xml` rejected)
 * - Local-origin `blob:` URI (`blob:null/...` or `blob:http(s)://localhost|127.0.0.1...`)
 * Remote `http(s)://` URLs and SVG data URIs are rejected at runtime to preserve offline deterministic rendering and privacy.
 */
export type CardWallLocalImageSrc = string;

export type CardWallItem = {
  id: string;
  /** Optional local staticFile() path, base64 raster data:image/(png|jpeg|webp|gif|avif) URI, or local blob: URI (http(s):// and data:image/svg+xml rejected). Omit to render neutral vector UI card or use renderContent. */
  src?: CardWallLocalImageSrc;
  /** Short neutral card title used for accessible alt text or neutral wireframe header */
  label?: string;
  /** Neutral category tag shown on vector wireframe mode */
  tag?: string;
  /** Card height in pixels (default 230..320 alternating) */
  heightPx?: number;
  /** Optional accent color for vector wireframe mode */
  accentColor?: string;
  /** Optional custom React node slot */
  renderContent?: () => React.ReactNode;
};

export type CardWallBackdropProps = {
  items?: readonly CardWallItem[];
  aspect?: AspectPreset;
  skinId?: ComponentSkinId;
  columns?: number;
  rowsPerColumn?: number;
  speedPxPerFrame?: number;
  direction?: CardWallDirection;
  rotateZDeg?: number;
  rotateXDeg?: number;
  scale?: number;
  blurPx?: number;
  veilOpacity?: number;
  /** Optional safe-zone subtle guide or clearance reference */
  safeZone?: Partial<Pick<SafeBox, 'x' | 'y' | 'width' | 'height'>>;
  /** Optional local frame index at which all wall drift freezes (e.g. final 1.65s static hold) */
  freezeAtFrame?: number;
};

const DEFAULT_NEUTRAL_SLOTS: readonly CardWallItem[] = Object.freeze([
  { id: 'slot-1', label: '概览总表', tag: 'OVERVIEW', heightPx: 220, accentColor: '#C26D1F' },
  { id: 'slot-2', label: '指标看板', tag: 'METRICS', heightPx: 300, accentColor: '#0F766E' },
  { id: 'slot-3', label: '任务日程', tag: 'SCHEDULE', heightPx: 200, accentColor: '#2563EB' },
  { id: 'slot-4', label: '队列明细', tag: 'QUEUE', heightPx: 310, accentColor: '#15803D' },
  { id: 'slot-5', label: '规则校验', tag: 'CHECKS', heightPx: 250, accentColor: '#B45309' },
  { id: 'slot-6', label: '终端视图', tag: 'MOBILE', heightPx: 320, accentColor: '#0E7490' },
]);

function resolveLocalImageUrl(src: string): string {
  const resolved = resolveCardWallImageSource(src);
  if (resolved.kind === 'static-file') {
    return staticFile(resolved.normalized);
  }
  return resolved.normalized;
}

const NeutralWireframeSlot: React.FC<{
  item: CardWallItem;
  skinId: ComponentSkinId;
}> = ({ item, skinId }) => {
  const theme = resolveComponentTheme(skinId);
  const accent = item.accentColor ?? theme.accentPrimary;

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        borderRadius: 11,
        padding: '14px 16px',
        boxSizing: 'border-box',
        background: theme.isDark ? 'rgba(15, 23, 42, 0.78)' : '#FAF7F1',
        border: `1px solid ${theme.borderSubtle}`,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span
          style={{
            padding: '3px 10px',
            borderRadius: 999,
            background: `${accent}20`,
            color: accent,
            fontFamily: theme.fontMono,
            fontSize: 13,
            fontWeight: 800,
          }}
        >
          {item.tag ?? 'MODULE'}
        </span>
        <span
          style={{
            width: 10,
            height: 10,
            borderRadius: 999,
            background: accent,
            display: 'inline-block',
          }}
        />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div
          style={{
            fontFamily: theme.fontDisplay,
            fontSize: 20,
            fontWeight: 800,
            color: theme.textPrimary,
          }}
        >
          {item.label ?? '模块卡片'}
        </div>
        <div style={{ height: 10, width: '82%', borderRadius: 5, background: theme.borderSubtle }} />
        <div style={{ height: 10, width: '58%', borderRadius: 5, background: `${accent}33` }} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <div
          style={{
            height: 36,
            borderRadius: 8,
            background: theme.surface,
            border: `1px solid ${theme.borderSubtle}`,
          }}
        />
        <div
          style={{
            height: 36,
            borderRadius: 8,
            background: `${accent}16`,
            border: `1px solid ${accent}40`,
          }}
        />
      </div>
    </div>
  );
};

export const CardWallBackdrop: React.FC<CardWallBackdropProps> = ({
  items = DEFAULT_NEUTRAL_SLOTS,
  aspect = '9:16',
  skinId = 'warm-editorial',
  columns,
  rowsPerColumn = 6,
  speedPxPerFrame = 1.25,
  direction = 'alternating',
  rotateZDeg = -7.5,
  rotateXDeg = 10,
  scale = 1.06,
  blurPx = 0,
  veilOpacity = 0.86,
  safeZone,
  freezeAtFrame,
}) => {
  const frame = useCurrentFrame();
  const theme = resolveComponentTheme(skinId);
  const safeSlots = items.length > 0 ? items : DEFAULT_NEUTRAL_SLOTS;
  // Validate safeZone and eagerly guard all slot image sources against remote http(s) URLs
  resolveAspectSafeBox(aspect, safeZone);
  for (const slot of safeSlots) {
    resolveCardWallSlotRenderMode(slot);
  }

  const plan = computeCardWallLayout({
    frame,
    aspect,
    columns,
    rowsPerColumn,
    speedPxPerFrame,
    direction,
    rotateZDeg,
    rotateXDeg,
    scale,
    blurPx,
    veilOpacity,
    freezeAtFrame,
    skinId,
    slotsCount: safeSlots.length,
  });

  return (
    <AbsoluteFill
      data-component="CardWallBackdrop"
      style={{
        overflow: 'hidden',
        backgroundColor: theme.surfaceElevated,
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          position: 'absolute',
          inset: -240,
          perspective: '1200px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          filter: plan.blurPx > 0 ? `blur(${plan.blurPx}px)` : undefined,
        }}
      >
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: `repeat(${plan.columnsCount}, ${plan.cardWidthPx}px)`,
            gap: plan.gapPx,
            transform: plan.gridTransformCss,
            transformStyle: 'preserve-3d',
          }}
        >
          {plan.columns.map((col) => (
            <div
              key={`cw-col-${col.columnIndex}`}
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: plan.gapPx,
                transform: `translate3d(${col.translateX}px, ${col.translateY}px, 0px)`,
              }}
            >
              {col.slotIndices.map((slotIdx, rIdx) => {
                const slot = safeSlots[slotIdx];
                const cardH = slot.heightPx ?? (rIdx % 2 === 0 ? 220 : 306);
                return (
                  <div
                    key={`cw-card-${col.columnIndex}-${rIdx}-${slot.id}`}
                    style={{
                      width: plan.cardWidthPx,
                      height: cardH,
                      borderRadius: 18,
                      padding: 10,
                      boxSizing: 'border-box',
                      background: theme.surface,
                      border: `1.5px solid ${theme.borderSubtle}`,
                      boxShadow: theme.isDark
                        ? '0 14px 30px rgba(0, 0, 0, 0.36)'
                        : '0 14px 30px rgba(28, 25, 23, 0.10)',
                      overflow: 'hidden',
                    }}
                  >
                    {slot.renderContent ? (
                      slot.renderContent()
                    ) : slot.src ? (
                      <Img
                        src={resolveLocalImageUrl(slot.src)}
                        style={{
                          width: '100%',
                          height: '100%',
                          objectFit: 'cover',
                          borderRadius: 11,
                        }}
                      />
                    ) : (
                      <NeutralWireframeSlot item={slot} skinId={skinId} />
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      {/* Radial frosted veil preserving high foreground contrast inside safe reading zone */}
      <AbsoluteFill
        style={{
          background: plan.veilCss,
        }}
      />
    </AbsoluteFill>
  );
};
