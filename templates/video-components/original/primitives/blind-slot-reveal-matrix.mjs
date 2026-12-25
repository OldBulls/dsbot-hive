// SPDX-License-Identifier: MIT | Copyright (c) 2026 OldBulls
import { check, list, num, text, clock, theme, stage, box, center, card, settle, clamp } from './stage.mjs';

export const BLIND_SLOT_REVEAL_MATRIX_META = Object.freeze({
  id: 'blind-slot-reveal-matrix',
  componentName: 'BlindSlotRevealMatrix',
  defaultSkinId: 'obsidian-terminal',
  defaultOrientation: '16:9',
  minHoldFrames30: 36,
});

const SPECIMEN_KINDS = new Set(['metric_pair', 'palette_bars', 'spark_trend', 'badge_contrast']);

export function computeBlindSlotMatrixState(inputs) {
  check(inputs && typeof inputs === 'object' && !Array.isArray(inputs), 'inputs');
  const s = clock(inputs);
  const { v, t, w, h } = s;

  const headerTitle = inputs.headerTitle !== undefined ? text(inputs.headerTitle, 14, 'headerTitle') : '';
  const headerSub = inputs.headerSub !== undefined ? text(inputs.headerSub, 28, 'headerSub') : '';
  const revealBlurPx = num(inputs.revealBlurPx ?? 12, 6, 18, 'revealBlurPx', false);
  const revealDurationFrames = num(inputs.revealDurationFrames ?? 10, 8, 16, 'revealDurationFrames', true);
  const rawSlots = list(inputs.slots, 3, 5, 'slots');

  const seenNums = new Set();
  let prevRevealSec = -Infinity;
  const parsedSlots = rawSlots.map((slot, k) => {
    check(slot && typeof slot === 'object' && !Array.isArray(slot), 'slots');
    const slotNum = text(slot.num, 2, 'num');
    check(!seenNums.has(slotNum), 'num');
    seenNums.add(slotNum);
    const dimension = text(slot.dimension, 5, 'dimension');
    const subLabel = slot.subLabel !== undefined ? text(slot.subLabel, 12, 'subLabel') : '';
    const revealAtSec = num(slot.revealAtSec, 0, 600, 'revealAtSec', false);
    if (k > 0) check(revealAtSec - prevRevealSec >= 0.9 - 1e-9, 'revealAtSec');
    prevRevealSec = revealAtSec;
    check(typeof slot.specimenKind === 'string' && SPECIMEN_KINDS.has(slot.specimenKind), 'specimenKind');
    const sp = slot.specimenPayload;
    check(sp && typeof sp === 'object' && !Array.isArray(sp), 'specimenPayload');
    const primary = text(sp.primary, 10, 'specimenPayload');
    const secondary = sp.secondary !== undefined ? text(sp.secondary, 16, 'specimenPayload') : '';
    const needsValues = slot.specimenKind === 'palette_bars' || slot.specimenKind === 'spark_trend';
    let values = [];
    if (needsValues || sp.values !== undefined) {
      const arr = list(sp.values, 2, 5, 'specimenPayload');
      values = arr.map((val) => num(val, 0, 100, 'specimenPayload', false));
    }
    const verdictPill = text(slot.verdictPill, 8, 'verdictPill');
    return {
      index: k,
      num: slotNum,
      dimension,
      subLabel,
      revealAtSec,
      revealFrame30: revealAtSec * 30,
      specimenKind: slot.specimenKind,
      specimenPayload: { primary, secondary, values },
      verdictPill,
    };
  });

  const hasHeader = Boolean(headerTitle || headerSub);
  const n = parsedSlots.length;
  const pIn = settle(t / 12, 0.22, 0.36);
  const enterY = 12 * (1 - pIn);

  let latest = -1;
  for (let k = 0; k < n; k++) {
    if (t >= parsedSlots[k].revealFrame30) latest = k;
  }

  const gridY = v ? (hasHeader ? 96 : 16) : (hasHeader ? 84 : 20);
  const gridH = v ? (hasHeader ? 1124 : 1188) : (hasHeader ? 676 : 720);
  const gap = v ? (n === 5 ? 16 : 20) : 20;
  const colW = v ? w : (w - gap * (n - 1)) / n;
  const rowH = v ? Math.floor((gridH - gap * (n - 1)) / n) : gridH;

  const slots = parsedSlots.map((slot, k) => {
    const fK = slot.revealFrame30;
    const uK = clamp((t - fK) / revealDurationFrames);
    const eK = 1 - (1 - uK) ** 3;
    const qOpacity = 0.32 * (1 - clamp(uK * 2));
    const revealOpacity = eK * (latest >= 0 && k < latest ? 0.92 : 1);
    const blurPx = eK >= 0.999 ? 0 : (1 - eK) * revealBlurPx;
    let focus = 0;
    if (k === latest) {
      focus = clamp((t - fK) / 6);
    } else if (latest > 0 && k === latest - 1) {
      focus = 1 - clamp((t - parsedSlots[latest].revealFrame30) / 8);
    }
    const x = v ? 0 : k * (colW + gap);
    const y = v ? gridY + k * (rowH + gap) : gridY;
    return {
      ...slot,
      x,
      y,
      width: colW,
      height: rowH,
      u: uK,
      e: eK,
      qOpacity,
      revealOpacity,
      blurPx,
      focus,
    };
  });

  const freezeFrom30 = Math.max(
    12,
    Math.ceil(parsedSlots[n - 1].revealFrame30 + revealDurationFrames),
  );

  return {
    ...s,
    hasHeader,
    headerTitle,
    headerSub,
    revealBlurPx,
    revealDurationFrames,
    pIn,
    enterY,
    latest,
    gridY,
    gridH,
    gap,
    colW,
    rowH,
    slots,
    freezeFrom30,
  };
}

export const computeBlindSlotRevealMatrixState = computeBlindSlotMatrixState;

function renderSpecimen(slot, c, compact, wide) {
  const { specimenKind, specimenPayload } = slot;
  const { primary, secondary, values } = specimenPayload;
  const primaryPx = wide ? 30 : (compact ? 28 : 34);
  const secondaryPx = wide ? 17 : (compact ? 15 : 18);

  if (specimenKind === 'metric_pair') {
    return `<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;width:100%;padding:0 12px;box-sizing:border-box;text-align:center">` +
      `<div style="font-size:${primaryPx}px;font-weight:750;color:${c.ink};letter-spacing:-0.01em">${primary}</div>` +
      (secondary ? `<div style="font-size:${secondaryPx}px;font-weight:500;color:${c.muted};white-space:normal;overflow-wrap:anywhere;line-height:1.35">${secondary}</div>` : '') +
      `</div>`;
  }

  if (specimenKind === 'badge_contrast') {
    return `<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;width:100%;padding:0 12px;box-sizing:border-box;text-align:center">` +
      `<div style="${center}padding:10px 20px;border-radius:14px;background:${c.accent}1f;border:1.5px solid ${c.accent}88;color:${c.accent};font-size:${primaryPx - 2}px;font-weight:750">${primary}</div>` +
      (secondary ? `<div style="font-size:${secondaryPx}px;font-weight:500;color:${c.muted};white-space:normal;overflow-wrap:anywhere;line-height:1.35">${secondary}</div>` : '') +
      `</div>`;
  }

  if (specimenKind === 'palette_bars') {
    const maxVal = Math.max(1, ...values);
    const barW = wide ? 24 : (compact ? 22 : 28);
    const barGap = wide ? 10 : 12;
    const svgW = values.length * barW + (values.length - 1) * barGap;
    const svgH = wide ? 68 : 96;
    const peakIdx = values.reduce((best, val, idx) => (val > values[best] ? idx : best), 0);
    const rects = values.map((val, idx) => {
      const bh = Math.max(12, Math.round((val / maxVal) * (svgH - 8)));
      const bx = idx * (barW + barGap);
      const by = svgH - bh;
      const fill = idx === peakIdx ? c.accent : `${c.muted}66`;
      return `<rect x="${bx}" y="${by}" width="${barW}" height="${bh}" rx="6" fill="${fill}"/>`;
    }).join('');
    return `<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;width:100%;padding:0 10px;box-sizing:border-box">` +
      `<svg width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" style="display:block">${rects}</svg>` +
      `<div style="font-size:${wide ? 22 : (compact ? 22 : 25)}px;font-weight:700;color:${c.ink}">${primary}</div>` +
      `</div>`;
  }

  // spark_trend
  const svgW = wide ? 220 : (compact ? 200 : 248);
  const svgH = wide ? 66 : 92;
  const padX = 12;
  const padY = 10;
  const pts = values.map((val, idx) => {
    const px = padX + (values.length === 1 ? 0 : (idx / (values.length - 1)) * (svgW - padX * 2));
    const py = svgH - padY - (val / 100) * (svgH - padY * 2);
    return [px, py];
  });
  const poly = pts.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
  const area = `${padX},${svgH - padY} ${poly} ${(svgW - padX).toFixed(1)},${svgH - padY}`;
  const lastPt = pts[pts.length - 1];
  const dots = pts.map(([px, py], idx) =>
    `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${idx === pts.length - 1 ? 5.5 : 3.5}" fill="${idx === pts.length - 1 ? c.accent : c.ink}"/>`
  ).join('');
  return `<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;width:100%;padding:0 10px;box-sizing:border-box">` +
    `<svg width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}" style="display:block">` +
    `<polygon points="${area}" fill="${c.accent}22"/>` +
    `<polyline points="${poly}" fill="none" stroke="${c.accent}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>` +
    `${dots}` +
    `<circle cx="${lastPt[0].toFixed(1)}" cy="${lastPt[1].toFixed(1)}" r="10" fill="${c.accent}2e"/>` +
    `</svg>` +
    `<div style="font-size:${wide ? 22 : (compact ? 22 : 25)}px;font-weight:700;color:${c.ink}">${primary}</div>` +
    `</div>`;
}

export function renderBlindSlotMatrixMarkup(inputs, skin = {}, sample) {
  const frame = sample?.frame ?? inputs?.frame ?? 0;
  const fps = sample?.fps ?? inputs?.fps ?? 30;
  const s = computeBlindSlotMatrixState({ ...inputs, frame, fps });
  const c = theme(inputs, skin, BLIND_SLOT_REVEAL_MATRIX_META.defaultSkinId);
  const { v, w, slots } = s;
  const n = slots.length;
  const compact = !v && n === 5;

  let inner = '';

  if (s.hasHeader) {
    if (v) {
      inner += box(
        0, 0, w, 80,
        `display:flex;flex-direction:column;justify-content:center;gap:6px;opacity:${s.pIn.toFixed(4)};transform:translateY(${s.enterY.toFixed(2)}px)`,
        (s.headerTitle ? `<div style="font-size:36px;font-weight:750;color:${c.ink};overflow:hidden">${s.headerTitle}</div>` : '') +
        (s.headerSub ? `<div style="font-size:20px;font-weight:600;color:${c.muted};letter-spacing:0.08em;overflow:hidden">${s.headerSub}</div>` : ''),
      );
    } else {
      inner += box(
        0, 0, w, 64,
        `display:flex;align-items:baseline;justify-content:space-between;opacity:${s.pIn.toFixed(4)};transform:translateY(${s.enterY.toFixed(2)}px)`,
        `<div style="font-size:36px;font-weight:750;color:${c.ink}">${s.headerTitle}</div>` +
        (s.headerSub ? `<div style="font-size:20px;font-weight:600;color:${c.muted};letter-spacing:0.08em">${s.headerSub}</div>` : ''),
      );
    }
  }

  for (const slot of slots) {
    const fAlpha = slot.focus;
    const borderCss = fAlpha > 0.01
      ? `border:2px solid ${c.accent};box-shadow:0 12px 32px ${c.accent}24,0 0 0 1px ${c.accent}55;`
      : `border:1.5px solid ${c.muted}33;`;
    const filterCss = slot.blurPx > 0 ? `filter:blur(${slot.blurPx.toFixed(2)}px);` : '';
    const slotOpacity = s.pIn;
    const slotTransform = `transform:translateY(${s.enterY.toFixed(2)}px);`;

    if (v) {
      // 9:16 横向宽幅三栏卡：左 176 + 16 + 中 300 + 16 + 右 252 = 760px（pad 24px）
      const pad = 24;
      const specH = slot.height - pad * 2;
      const leftHtml = box(
        pad, pad, 176, specH,
        `display:flex;flex-direction:column;justify-content:center;gap:8px;overflow:hidden`,
        `<div style="font-size:24px;font-weight:700;color:${fAlpha > 0.3 ? c.accent : c.muted};letter-spacing:0.06em">${slot.num}</div>` +
        `<div style="font-size:34px;font-weight:750;color:${c.ink};overflow:hidden">${slot.dimension}</div>` +
        (slot.subLabel ? `<div style="font-size:17px;font-weight:600;color:${c.muted};letter-spacing:0.06em;overflow:hidden">${slot.subLabel}</div>` : ''),
      );

      const midInner =
        `<div style="position:absolute;right:12px;bottom:4px;font-size:58px;font-weight:800;color:${c.ink};opacity:0.08;line-height:1">${slot.num}</div>` +
        (slot.qOpacity > 0.005 ? `<div style="position:absolute;inset:0;${center}font-size:52px;font-weight:750;color:${c.muted};opacity:${slot.qOpacity.toFixed(4)}">?</div>` : '') +
        (slot.revealOpacity > 0.005 ? `<div style="position:absolute;inset:0;${center}opacity:${slot.revealOpacity.toFixed(4)};${filterCss}">${renderSpecimen(slot, c, false, true)}</div>` : '');

      const midHtml = box(
        pad + 176 + 16, pad, 300, specH,
        `border-radius:16px;background:${c.bg};border:1px solid ${c.muted}26;overflow:hidden`,
        midInner,
      );

      const pillTop = Math.round((slot.height - 64) / 2);
      const rightHtml = box(
        pad + 176 + 16 + 300 + 16, pillTop, 252, 64,
        `${center}border-radius:999px;border:1.5px solid ${c.accent};background:${c.accent}18;color:${c.accent};font-size:25px;font-weight:700;opacity:${slot.revealOpacity.toFixed(4)};${filterCss}overflow:hidden`,
        slot.verdictPill,
      );

      inner += box(
        slot.x, slot.y, slot.width, slot.height,
        `${card}background:${c.paper};${borderCss}opacity:${slotOpacity.toFixed(4)};${slotTransform}overflow:hidden`,
        leftHtml + midHtml + rightHtml,
      );
    } else {
      // 16:9 竖柱卡
      const pad = compact ? 18 : 24;
      const innerW = slot.width - pad * 2;
      const specH = slot.height - 200;

      const headHtml = box(
        pad, 14, innerW, 88,
        `display:flex;flex-direction:column;justify-content:center;gap:8px;overflow:hidden`,
        `<div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px">` +
        `<span style="font-size:${compact ? 30 : 34}px;font-weight:750;color:${c.ink}">${slot.dimension}</span>` +
        `<span style="font-size:22px;font-weight:700;color:${fAlpha > 0.3 ? c.accent : c.muted}">${slot.num}</span>` +
        `</div>` +
        (slot.subLabel ? `<div style="font-size:18px;font-weight:600;color:${c.muted};letter-spacing:0.08em;overflow:hidden">${slot.subLabel}</div>` : ''),
      );

      const midInner =
        `<div style="position:absolute;right:16px;bottom:6px;font-size:84px;font-weight:800;color:${c.ink};opacity:0.08;line-height:1">${slot.num}</div>` +
        (slot.qOpacity > 0.005 ? `<div style="position:absolute;inset:0;${center}font-size:56px;font-weight:750;color:${c.muted};opacity:${slot.qOpacity.toFixed(4)}">?</div>` : '') +
        (slot.revealOpacity > 0.005 ? `<div style="position:absolute;inset:0;${center}opacity:${slot.revealOpacity.toFixed(4)};${filterCss}">${renderSpecimen(slot, c, compact, false)}</div>` : '');

      const midHtml = box(
        pad, 108, innerW, specH,
        `border-radius:16px;background:${c.bg};border:1px solid ${c.muted}26;overflow:hidden`,
        midInner,
      );

      const pillHtml = box(
        pad, slot.height - 80, innerW, 60,
        `${center}border-radius:999px;border:1.5px solid ${c.accent};background:${c.accent}18;color:${c.accent};font-size:${compact ? 24 : 26}px;font-weight:700;opacity:${slot.revealOpacity.toFixed(4)};${filterCss}overflow:hidden`,
        slot.verdictPill,
      );

      inner += box(
        slot.x, slot.y, slot.width, slot.height,
        `${card}background:${c.paper};${borderCss}opacity:${slotOpacity.toFixed(4)};${slotTransform}overflow:hidden`,
        headHtml + midHtml + pillHtml,
      );
    }
  }

  return stage(s, c, inner);
}

export const renderBlindSlotRevealMatrixMarkup = renderBlindSlotMatrixMarkup;
