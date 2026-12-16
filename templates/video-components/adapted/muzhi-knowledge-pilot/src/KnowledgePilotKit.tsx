/**
 * Derived from vendor/muzhi-knowledge-pilot/src/ShotcraftPilot.tsx
 * Original License: MIT — Copyright (c) 2026 牧之远见（JasperMZ-Zcy）
 * Modified 2026-12-16 by OldBulls: fully parameterized 1080x1920 3-shot kit bound to skinId.
 */

import React from 'react';
import { AbsoluteFill, Sequence } from 'remotion';
import type { SkinId } from '../../_shared/skins.ts';
import {
  LayeredQuestionCard1080,
  type LayeredQuestionCard1080Props,
} from './LayeredQuestionCard1080.tsx';
import {
  TimelineProgress1080,
  type TimelineProgress1080Props,
} from './TimelineProgress1080.tsx';
import {
  ConditionComparison1080,
  type ConditionComparison1080Props,
} from './ConditionComparison1080.tsx';

export type KnowledgePilotKitProps = {
  skinId?: SkinId;
  safeBottomPx?: number;
  shotDurationFrames?: number;
  question: Omit<LayeredQuestionCard1080Props, 'skinId' | 'safeBottomPx'>;
  timeline: Omit<TimelineProgress1080Props, 'skinId' | 'safeBottomPx'>;
  comparison: Omit<ConditionComparison1080Props, 'skinId' | 'safeBottomPx'>;
};

export const KnowledgePilotKit: React.FC<KnowledgePilotKitProps> = ({
  skinId = 'warm-editorial',
  safeBottomPx = 400,
  shotDurationFrames = 180,
  question,
  timeline,
  comparison,
}) => {
  return (
    <AbsoluteFill>
      <Sequence from={0} durationInFrames={shotDurationFrames}>
        <LayeredQuestionCard1080 {...question} skinId={skinId} safeBottomPx={safeBottomPx} />
      </Sequence>
      <Sequence from={shotDurationFrames} durationInFrames={shotDurationFrames}>
        <TimelineProgress1080 {...timeline} skinId={skinId} safeBottomPx={safeBottomPx} />
      </Sequence>
      <Sequence from={shotDurationFrames * 2} durationInFrames={shotDurationFrames}>
        <ConditionComparison1080 {...comparison} skinId={skinId} safeBottomPx={safeBottomPx} />
      </Sequence>
    </AbsoluteFill>
  );
};
