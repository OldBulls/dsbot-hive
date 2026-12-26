// SPDX-License-Identifier: MIT | Copyright (c) 2026 OldBulls
import { computeBlindSlotMatrixState, renderBlindSlotMatrixMarkup } from './blind-slot-reveal-matrix.mjs';
import { computeStrikeRulebookState, renderStrikeRulebookMarkup } from './strike-to-rulebook-ledger.mjs';
import { computeWallclockSprintState, renderWallclockSprintMarkup } from './wallclock-milestone-sprint.mjs';
import { computeDetourDirectState, renderDetourDirectMarkup } from './detour-vs-direct-path-stage.mjs';
import { computeSyncedExcerptState, renderSyncedExcerptMarkup } from './synced-excerpt-metric-plaque.mjs';
import { computeBentoMapState, renderBentoMapMarkup } from './bento-map-hub-navigator.mjs';
import { computeStepperState, renderStepperMarkup } from './persistent-stepper-workspace.mjs';
import { computeHookWallState, renderHookWallMarkup } from './hook-wall-claim-proof-opener.mjs';
import { computeWorkloadState, renderWorkloadMarkup } from './human-auto-workload-ledger.mjs';

export const PRIMITIVES_V2190_REGISTRY = Object.freeze({
  'blind-slot-reveal-matrix': {
    componentName: 'BlindSlotRevealMatrix',
    compute: computeBlindSlotMatrixState,
    render: renderBlindSlotMatrixMarkup,
  },
  'strike-to-rulebook-ledger': {
    componentName: 'StrikeToRulebookLedger',
    compute: computeStrikeRulebookState,
    render: renderStrikeRulebookMarkup,
  },
  'wallclock-milestone-sprint': {
    componentName: 'WallclockMilestoneSprint',
    compute: computeWallclockSprintState,
    render: renderWallclockSprintMarkup,
  },
  'detour-vs-direct-path-stage': {
    componentName: 'DetourVsDirectPathStage',
    compute: computeDetourDirectState,
    render: renderDetourDirectMarkup,
  },
  'synced-excerpt-metric-plaque': {
    componentName: 'SyncedExcerptMetricPlaque',
    compute: computeSyncedExcerptState,
    render: renderSyncedExcerptMarkup,
  },
});

export const PRIMITIVES_REGISTRY = Object.freeze({
  ...PRIMITIVES_V2190_REGISTRY,
  'bento-map-hub-navigator': { componentName: 'BentoMapHubNavigator', compute: computeBentoMapState, render: renderBentoMapMarkup },
  'persistent-stepper-workspace': { componentName: 'PersistentStepperWorkspace', compute: computeStepperState, render: renderStepperMarkup },
  'hook-wall-claim-proof-opener': { componentName: 'HookWallClaimProofOpener', compute: computeHookWallState, render: renderHookWallMarkup },
  'human-auto-workload-ledger': { componentName: 'HumanAutoWorkloadLedger', compute: computeWorkloadState, render: renderWorkloadMarkup },
});

/**
 * Remotion 端挂载：传入宿主 { createElement, useCurrentFrame, useVideoConfig }，
 * 返回可直接放入 <Composition component={...}> 或 JSX 子树的标准 React 组件。
 */
export function createRemotionPrimitiveComponent(hooks, renderFn, displayName) {
  if (
    !hooks ||
    typeof hooks.createElement !== 'function' ||
    typeof hooks.useCurrentFrame !== 'function' ||
    typeof hooks.useVideoConfig !== 'function'
  ) {
    throw new TypeError('缺少有效的 Remotion/React 钩子对象：{ createElement, useCurrentFrame, useVideoConfig }');
  }
  const Comp = function RemotionCleanroomPrimitive(props = {}) {
    const frame = hooks.useCurrentFrame();
    const { fps, width, height } = hooks.useVideoConfig();
    const { skin = {}, orientation = height > width ? '9:16' : '16:9', ...rest } = props;
    const html = renderFn({ ...rest, orientation }, skin, { frame, fps });
    return hooks.createElement('div', {
      'data-primitive': displayName,
      style: { width: '100%', height: '100%', position: 'relative', overflow: 'hidden' },
      dangerouslySetInnerHTML: { __html: html },
    });
  };
  Comp.displayName = displayName;
  return Comp;
}

export function bindRemotionPrimitives(hooks) {
  return Object.fromEntries(Object.values(PRIMITIVES_REGISTRY).map(({componentName, render}) =>
    [componentName, createRemotionPrimitiveComponent(hooks, render, componentName)]));
}

/**
 * HyperFrames 端挂载：提供确定性 renderAtFrame(frame) / renderAtSec(sec) 帧适配器，零构建步骤直出 DOM。
 */
export function mountHyperFramesPrimitive({ container, id, inputs, skin = {}, fps = 30 }) {
  if (id === 'hook-wall-claim-proof-opener') throw new RangeError('透视原语仅限 Remotion');
  const entry = Object.hasOwn(PRIMITIVES_REGISTRY, id) && PRIMITIVES_REGISTRY[id];
  if (!entry) throw new RangeError('参数无效：未知原语 ID ' + String(id));
  if (!container || typeof container !== 'object') throw new TypeError('参数无效：container');
  const renderAtFrame = (frame) => {
    const f = Math.max(0, Math.round(Number(frame) || 0));
    const html = entry.render(inputs, skin, { frame: f, fps });
    container.innerHTML = html;
    return html;
  };
  renderAtFrame(inputs?.frame ?? 0);
  return {
    renderAtFrame,
    renderAtSec: (sec) => renderAtFrame(Math.round(Number(sec) * fps)),
  };
}
