/**
 * Skin-wrapped list-to-canvas-flow adapter around vendor/muzhi-semantic-actions/src/RowCanvasTransfer.tsx.
 * Upstream License: MIT — Copyright (c) 2026 牧之远见（JasperMZ-Zcy）
 * Adapted 2026-12-16 by OldBulls: preserves untouched RowCanvasTransfer flight physics while adding
 * director-cut-studio 4-skin tokens, landscape/vertical safe-zone layout, and themed detail card shells.
 */

import React from 'react';
import {
  RowCanvasTransfer,
  transferPoseAt,
  type TransferItem,
} from '../../../vendor/muzhi-semantic-actions/src/RowCanvasTransfer.tsx';
import { resolveSkinTokens, type SkinId } from '../../_shared/skins.ts';
import type { AspectOrientation } from '../../_shared/safety.ts';
import { buildListToCanvasPlan, type ListFlowItemInput } from './layout.ts';

export type ListToCanvasFlowProps = {
  frame: number;
  listTitle: string;
  eyebrow?: string;
  items: ListFlowItemInput[];
  activeIndex?: number;
  orientation?: AspectOrientation;
  skinId?: SkinId;
  departStartFrame?: number;
  flightDurationFrames?: number;
  safeBottomPx?: number;
};

export const ListToCanvasFlow: React.FC<ListToCanvasFlowProps> = ({
  frame,
  listTitle,
  eyebrow = '结构拆解',
  items,
  activeIndex = 0,
  orientation = 'landscape',
  skinId = 'warm-editorial',
  departStartFrame = 20,
  flightDurationFrames = 18,
  safeBottomPx,
}) => {
  const skin = resolveSkinTokens(skinId);
  const plan = buildListToCanvasPlan({
    orientation,
    items,
    activeIndex,
    departStartFrame,
    flightDurationFrames,
    safeBottomPx,
  });

  const transferItems: TransferItem[] = plan.items.map((planned) => {
    const baseItem: TransferItem = {
      id: planned.id,
      label: planned.label,
      source: planned.source,
      target: planned.target,
      checkAt: planned.checkAt,
      departAt: planned.departAt,
      arriveAt: planned.arriveAt,
      color: planned.accentColor ?? (planned.isActive ? skin.accentPrimary : (skin.isDark ? '#334155' : skin.borderSubtle)),
    };
    const pose = transferPoseAt(baseItem, frame);
    const expanded = planned.isActive && pose.progress >= 0.45;
    const dimmed = !planned.isActive && frame >= planned.departAt;

    return {
      ...baseItem,
      visual: (
        <div
          style={{
            width: '100%',
            height: '100%',
            padding: expanded ? '28px 34px' : '12px 20px',
            boxSizing: 'border-box',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: expanded ? 'flex-start' : 'center',
            gap: expanded ? 18 : 6,
            background: planned.isActive ? skin.surface : skin.surfaceElevated,
            color: skin.textPrimary,
            fontFamily: skin.fontBody,
            borderRadius: expanded ? skin.borderRadius.md : skin.borderRadius.sm,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              opacity: dimmed ? 0.52 : 1,
            }}
          >
            <div
              style={{
                fontFamily: skin.fontDisplay,
                fontSize: expanded ? 40 : 28,
                fontWeight: 800,
                lineHeight: 1.25,
                color: planned.isActive ? skin.textPrimary : skin.textSecondary,
              }}
            >
              {planned.label}
            </div>
            {planned.badge ? (
              <span
                style={{
                  padding: '4px 14px',
                  borderRadius: skin.borderRadius.pill,
                  background: skin.accentPrimary,
                  color: skin.isDark ? '#0B0F17' : '#FFFFFF',
                  fontSize: 20,
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                }}
              >
                {planned.badge}
              </span>
            ) : null}
          </div>

          {expanded ? (
            <div
              style={{
                marginTop: 8,
                paddingTop: 18,
                borderTop: `1px solid ${skin.borderSubtle}`,
                fontSize: 32,
                lineHeight: 1.5,
                fontWeight: 500,
                color: skin.textSecondary,
              }}
            >
              {planned.detailBody}
            </div>
          ) : null}
        </div>
      ),
    };
  });

  const activeFrameSelectors = plan.items
    .filter((planned) => planned.isActive)
    .map(
      (planned) =>
        `[data-adapted-component="muzhi-list-to-canvas-flow"][data-skin="${skin.id}"] svg g[data-object-id=${JSON.stringify(planned.id)}] > rect { fill: ${skin.surface}; }`,
    )
    .join('\n');

  return (
    <div
      data-adapted-component="muzhi-list-to-canvas-flow"
      data-skin={skin.id}
      style={{
        position: 'relative',
        width: plan.width,
        height: plan.height,
        background: skin.canvasBg,
        overflow: 'hidden',
      }}
    >
      {/* Override upstream RowCanvasTransfer SVG presentation attribute fill="#FFFFFF" without modifying vendor/ */}
      <style>{`
        [data-adapted-component="muzhi-list-to-canvas-flow"][data-skin="${skin.id}"] svg g[data-object-id] > rect {
          fill: ${skin.surfaceElevated};
        }
        ${activeFrameSelectors}
      `}</style>
      <RowCanvasTransfer
        frame={frame}
        width={plan.width}
        height={plan.height}
        items={transferItems}
        theme={{
          paper: skin.canvasBg,
          ink: skin.textPrimary,
          accent: skin.accentPrimary,
          slot: skin.borderSubtle,
        }}
      />

      {/* Section heading anchored inside top safe zone */}
      <div
        style={{
          position: 'absolute',
          left: plan.headerRect.x,
          top: plan.headerRect.y,
          width: plan.headerRect.width,
          height: plan.headerRect.height,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            color: skin.accentPrimary,
            fontFamily: skin.fontMono,
            fontSize: 22,
            fontWeight: 700,
            letterSpacing: 1.5,
          }}
        >
          {eyebrow}
        </div>
        <div
          style={{
            marginTop: 6,
            color: skin.textPrimary,
            fontFamily: skin.fontDisplay,
            fontSize: orientation === 'vertical' ? 54 : 46,
            fontWeight: 800,
            lineHeight: 1.15,
          }}
        >
          {listTitle}
        </div>
      </div>
    </div>
  );
};
