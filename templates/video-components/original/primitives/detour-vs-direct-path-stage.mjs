// SPDX-License-Identifier: MIT | Copyright (c) 2026 OldBulls
import { check, list, num, text, clock, theme, stage, box, center, card, settle, mix, clamp } from './stage.mjs';

export const DETOUR_VS_DIRECT_PATH_STAGE_META = Object.freeze({
  id: 'detour-vs-direct-path-stage',
  componentName: 'DetourVsDirectPathStage',
  defaultSkinId: 'clean-product-glass',
  defaultOrientation: '16:9',
  minHoldFrames30: 36,
});

// 洁净室内置三次贝塞尔 Bernstein 基函数求值（零跨目录依赖）
export function bezierPoint(p0, p1, p2, p3, u) {
  const k = clamp(u);
  const inv = 1 - k;
  const b0 = inv * inv * inv;
  const b1 = 3 * inv * inv * k;
  const b2 = 3 * inv * k * k;
  const b3 = k * k * k;
  return {
    x: b0 * p0.x + b1 * p1.x + b2 * p2.x + b3 * p3.x,
    y: b0 * p0.y + b1 * p1.y + b2 * p2.y + b3 * p3.y,
  };
}

function sampleTwoSegBezier(seg1, seg2, q) {
  const k = clamp(q);
  if (k <= 0.5) {
    return bezierPoint(seg1[0], seg1[1], seg1[2], seg1[3], k * 2);
  }
  return bezierPoint(seg2[0], seg2[1], seg2[2], seg2[3], (k - 0.5) * 2);
}

export function computeDetourDirectState(inputs) {
  check(inputs && typeof inputs === 'object' && !Array.isArray(inputs), 'inputs');
  const s = clock(inputs);
  const { v, t } = s;

  const startNodeLabel = text(inputs.startNodeLabel, 6, 'startNodeLabel');
  const endNodeLabel = text(inputs.endNodeLabel, 6, 'endNodeLabel');
  const rawHops = list(inputs.detourHops, 2, 4, 'detourHops');
  const detourHops = rawHops.map((h) => text(h, 8, 'detourHops'));
  const detourCaption = inputs.detourCaption !== undefined ? text(inputs.detourCaption, 16, 'detourCaption') : '';
  const directMechanismLabel = text(inputs.directMechanismLabel, 12, 'directMechanismLabel');
  const directVerdictBadge = text(inputs.directVerdictBadge, 8, 'directVerdictBadge');
  const shootDirectAtSec = num(inputs.shootDirectAtSec, 1.2, 6.0, 'shootDirectAtSec', false);

  const shootFrame30 = shootDirectAtSec * 30;
  const detourDuration30 = Math.max(18, shootFrame30 - 12);
  const pDetour = settle(t / detourDuration30, 0.32, 0.24);
  const dimFactor = mix(1, 0.25, clamp((t - shootFrame30) / 10));
  const uDir = clamp((t - shootFrame30) / 12);
  const pDirect = 1 - (1 - uDir) ** 4;
  const badgeP = settle((t - shootFrame30 - 5) / 10);
  const pIn = settle(t / 10);

  // 定义双画幅双段三次贝塞尔曲线控制点
  const seg1 = !v
    ? [{ x: 220, y: 194 }, { x: 380, y: 44 }, { x: 640, y: 44 }, { x: 800, y: 194 }]
    : [{ x: 202, y: 100 }, { x: 68, y: 260 }, { x: 68, y: 420 }, { x: 202, y: 568 }];
  const seg2 = !v
    ? [{ x: 800, y: 194 }, { x: 960, y: 344 }, { x: 1220, y: 344 }, { x: 1380, y: 194 }]
    : [{ x: 202, y: 568 }, { x: 336, y: 716 }, { x: 336, y: 876 }, { x: 202, y: 1036 }];

  const m = detourHops.length;
  const hops = detourHops.map((label, j) => {
    const q = (j + 1) / (m + 1);
    const pt = sampleTwoSegBezier(seg1, seg2, q);
    const threshold = q * 0.85;
    const triggerT = threshold * detourDuration30;
    const appear = pDetour >= threshold ? settle((t - triggerT) / 8) : 0;
    if (!v) {
      const bw = 208;
      const bh = 56;
      const bx = Math.max(232, Math.min(1368 - bw, pt.x - bw / 2));
      const by = Math.max(40, Math.min(282, pt.y - bh / 2));
      return { index: j, label, q, cx: pt.x, cy: pt.y, x: bx, y: by, w: bw, h: bh, appear };
    }
    // 9:16 左轨 x:20..384，胶囊严守 [32, 372] 绝不越过 384 中缝边界
    const bw = 244;
    const bh = 60;
    const bx = Math.max(32, Math.min(372 - bw, pt.x - bw / 2));
    const by = Math.max(126, Math.min(1010 - bh, pt.y - bh / 2));
    return { index: j, label, q, cx: pt.x, cy: pt.y, x: bx, y: by, w: bw, h: bh, appear };
  });

  const directLine = !v
    ? { x1: 220, y1: 554, x2: mix(220, 1380, pDirect), y2: 554, endX: 1380, endY: 554 }
    : { x1: 606, y1: 100, x2: 606, y2: mix(100, 1036, pDirect), endX: 606, endY: 1036 };

  const freezeFrom30 = Math.max(
    18,
    Math.ceil(shootFrame30 + 15),
    Math.ceil(detourDuration30 + 8),
  );

  return {
    ...s,
    startNodeLabel,
    endNodeLabel,
    detourCaption,
    directMechanismLabel,
    directVerdictBadge,
    shootDirectAtSec,
    shootFrame30,
    pIn,
    pDetour,
    dimFactor,
    pDirect,
    badgeP,
    seg1,
    seg2,
    hops,
    directLine,
    freezeFrom30,
  };
}

export const computeDetourVsDirectPathStageState = computeDetourDirectState;

function nodeCard(x, y, w, h, label, c, emphasized, opacity = 1) {
  const border = emphasized ? `2px solid ${c.accent}` : `1.5px solid ${c.muted}44`;
  const bg = emphasized ? c.paper : c.paper;
  const fg = emphasized ? c.ink : c.ink;
  return box(
    x, y, w, h,
    `${card}${center}border-radius:18px;background:${bg};border:${border};color:${fg};font-size:28px;font-weight:750;opacity:${opacity.toFixed(4)};overflow:hidden`,
    label,
  );
}

export function renderDetourDirectMarkup(inputs, skin = {}, sample) {
  const frame = sample?.frame ?? inputs?.frame ?? 0;
  const fps = sample?.fps ?? inputs?.fps ?? 30;
  const s = computeDetourDirectState({ ...inputs, frame, fps });
  const c = theme(inputs, skin, DETOUR_VS_DIRECT_PATH_STAGE_META.defaultSkinId);
  const { v, w, h, seg1, seg2, directLine } = s;

  const pathD =
    `M ${seg1[0].x} ${seg1[0].y} ` +
    `C ${seg1[1].x} ${seg1[1].y}, ${seg1[2].x} ${seg1[2].y}, ${seg1[3].x} ${seg1[3].y} ` +
    `C ${seg2[1].x} ${seg2[1].y}, ${seg2[2].x} ${seg2[2].y}, ${seg2[3].x} ${seg2[3].y}`;

  const dashOffset = (1000 * (1 - s.pDetour)).toFixed(2);
  let inner = '';

  if (!v) {
    // 16:9 上半绕行区（整体按 dimFactor 压暗至 0.25 留作空间对照）
    const detourSvg =
      `<svg width="${w}" height="388" viewBox="0 0 ${w} 388" style="position:absolute;left:0;top:0;display:block;pointer-events:none">` +
      `<path d="${pathD}" fill="none" stroke="${c.muted}2e" stroke-width="4" stroke-dasharray="10 10"/>` +
      `<path d="${pathD}" fill="none" stroke="${c.red}" stroke-width="4" stroke-linecap="round" pathLength="1000" stroke-dasharray="1000" stroke-dashoffset="${dashOffset}"/>` +
      `</svg>`;

    const detourCapsules = s.hops.map((hop) =>
      box(
        hop.x, hop.y, hop.w, hop.h,
        `${center}border-radius:999px;background:${c.paper};border:1.5px solid ${c.red}66;color:${c.ink};font-size:22px;font-weight:650;box-shadow:0 6px 18px #06152b14;opacity:${hop.appear.toFixed(4)};transform:translateY(${(8 * (1 - hop.appear)).toFixed(2)}px);overflow:hidden`,
        hop.label,
      ),
    ).join('');

    const detourZoneHtml =
      detourSvg +
      nodeCard(40, 156, 180, 76, s.startNodeLabel, c, false, s.pIn) +
      nodeCard(1380, 156, 180, 76, s.endNodeLabel, c, false, s.pIn) +
      detourCapsules +
      (s.detourCaption
        ? box(0, 342, w, 36, `${center}font-size:23px;font-weight:650;color:${c.muted}`, s.detourCaption)
        : '');

    inner += box(
      0, 0, w, 388,
      `opacity:${(s.dimFactor * s.pIn).toFixed(4)}`,
      detourZoneHtml,
    );

    // 柔和中线分隔（y: 408）
    inner += box(40, 408, w - 80, 1, `background:${c.muted}24`, '');

    // 下半直达区（y: 428..724）
    const directAppear = clamp(s.pDirect * 2 + 0.15 * s.pIn);
    const arrowTip = s.pDirect > 0.05
      ? `<polygon points="${directLine.x2.toFixed(1)},${directLine.y2} ${(directLine.x2 - 18).toFixed(1)},${directLine.y2 - 10} ${(directLine.x2 - 18).toFixed(1)},${directLine.y2 + 10}" fill="${c.accent}"/>`
      : '';
    const directSvg =
      `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="position:absolute;left:0;top:0;display:block;pointer-events:none">` +
      `<line x1="${directLine.x1}" y1="${directLine.y1}" x2="${directLine.endX}" y2="${directLine.endY}" stroke="${c.muted}26" stroke-width="4" stroke-dasharray="8 8"/>` +
      (s.pDirect > 0.01
        ? `<line x1="${directLine.x1}" y1="${directLine.y1}" x2="${Math.max(directLine.x1, directLine.x2 - 12).toFixed(1)}" y2="${directLine.y2}" stroke="${c.accent}" stroke-width="6" stroke-linecap="round"/>${arrowTip}`
        : '') +
      `</svg>`;

    inner += directSvg;
    inner += nodeCard(40, 516, 180, 76, s.startNodeLabel, c, s.pDirect > 0.05, Math.min(1, directAppear));
    inner += nodeCard(1380, 516, 180, 76, s.endNodeLabel, c, s.pDirect > 0.92, Math.min(1, directAppear));

    if (s.badgeP > 0.005) {
      inner += box(
        608, 520, 384, 68,
        `${center}border-radius:16px;background:${c.ink};color:${c.paper};font-size:26px;font-weight:750;box-shadow:0 10px 26px ${c.accent}2c;opacity:${s.badgeP.toFixed(4)};transform:translateY(${(10 * (1 - s.badgeP)).toFixed(2)}px);overflow:hidden`,
        s.directMechanismLabel,
      );
      inner += box(
        660, 620, 280, 56,
        `${center}border-radius:999px;background:${c.accent}1f;border:2px solid ${c.accent};color:${c.accent};font-size:26px;font-weight:750;opacity:${s.badgeP.toFixed(4)};transform:translateY(${(10 * (1 - s.badgeP)).toFixed(2)}px);overflow:hidden`,
        s.directVerdictBadge,
      );
    }
  } else {
    // 9:16 左右双轨（左 20..384，40px 中缝 384..424，右 424..788）
    const detourSvg =
      `<svg width="384" height="${h}" viewBox="0 0 384 ${h}" style="position:absolute;left:0;top:0;display:block;pointer-events:none">` +
      `<path d="${pathD}" fill="none" stroke="${c.muted}2e" stroke-width="4" stroke-dasharray="10 10"/>` +
      `<path d="${pathD}" fill="none" stroke="${c.red}" stroke-width="4" stroke-linecap="round" pathLength="1000" stroke-dasharray="1000" stroke-dashoffset="${dashOffset}"/>` +
      `</svg>`;

    const detourCapsules = s.hops.map((hop) =>
      box(
        hop.x, hop.y, hop.w, hop.h,
        `${center}border-radius:999px;background:${c.paper};border:1.5px solid ${c.red}66;color:${c.ink};font-size:22px;font-weight:650;box-shadow:0 6px 18px #06152b14;opacity:${hop.appear.toFixed(4)};transform:translateY(${(8 * (1 - hop.appear)).toFixed(2)}px);overflow:hidden`,
        hop.label,
      ),
    ).join('');

    inner += box(
      0, 0, 384, h,
      `opacity:${(s.dimFactor * s.pIn).toFixed(4)}`,
      detourSvg +
      nodeCard(92, 24, 220, 76, s.startNodeLabel, c, false, s.pIn) +
      nodeCard(92, 1036, 220, 76, s.endNodeLabel, c, false, s.pIn) +
      detourCapsules +
      (s.detourCaption
        ? box(20, 1126, 364, 58, `${center}text-align:center;font-size:21px;font-weight:650;color:${c.muted};white-space:normal;overflow-wrap:anywhere;line-height:1.25`, s.detourCaption)
        : ''),
    );

    // 40px 中缝淡虚线标尺 (x: 404)
    inner += box(404, 24, 1, 1140, `background:${c.muted}24`, '');

    // 右轨直达区 (x: 424..788, center x: 606)
    const directAppear = clamp(s.pDirect * 2 + 0.15 * s.pIn);
    const arrowTip = s.pDirect > 0.05
      ? `<polygon points="${directLine.x2},${directLine.y2.toFixed(1)} ${directLine.x2 - 10},${(directLine.y2 - 18).toFixed(1)} ${directLine.x2 + 10},${(directLine.y2 - 18).toFixed(1)}" fill="${c.accent}"/>`
      : '';
    const directSvg =
      `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="position:absolute;left:0;top:0;display:block;pointer-events:none">` +
      `<line x1="${directLine.x1}" y1="${directLine.y1}" x2="${directLine.endX}" y2="${directLine.endY}" stroke="${c.muted}26" stroke-width="4" stroke-dasharray="8 8"/>` +
      (s.pDirect > 0.01
        ? `<line x1="${directLine.x1}" y1="${directLine.y1}" x2="${directLine.x2}" y2="${Math.max(directLine.y1, directLine.y2 - 12).toFixed(1)}" stroke="${c.accent}" stroke-width="6" stroke-linecap="round"/>${arrowTip}`
        : '') +
      `</svg>`;

    inner += directSvg;
    inner += nodeCard(496, 24, 220, 76, s.startNodeLabel, c, s.pDirect > 0.05, Math.min(1, directAppear));
    inner += nodeCard(496, 1036, 220, 76, s.endNodeLabel, c, s.pDirect > 0.92, Math.min(1, directAppear));

    if (s.badgeP > 0.005) {
      inner += box(
        428, 530, 356, 76,
        `${center}padding:0 14px;border-radius:16px;background:${c.ink};color:${c.paper};font-size:24px;font-weight:750;text-align:center;white-space:normal;overflow-wrap:anywhere;line-height:1.25;box-shadow:0 10px 26px ${c.accent}2c;opacity:${s.badgeP.toFixed(4)};transform:translateY(${(10 * (1 - s.badgeP)).toFixed(2)}px);overflow:hidden`,
        s.directMechanismLabel,
      );
      inner += box(
        456, 1126, 300, 58,
        `${center}border-radius:999px;background:${c.accent}1f;border:2px solid ${c.accent};color:${c.accent};font-size:25px;font-weight:750;opacity:${s.badgeP.toFixed(4)};transform:translateY(${(10 * (1 - s.badgeP)).toFixed(2)}px);overflow:hidden`,
        s.directVerdictBadge,
      );
    }
  }

  return stage(s, c, inner);
}

export const renderDetourVsDirectPathStageMarkup = renderDetourDirectMarkup;
