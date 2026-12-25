// SPDX-License-Identifier: MIT | Copyright (c) 2026 OldBulls
import { check, list, num, text, clock, theme, stage, box, center, card, settle, mix, clamp } from './stage.mjs';

export const SYNCED_EXCERPT_METRIC_PLAQUE_META = Object.freeze({
  id: 'synced-excerpt-metric-plaque',
  componentName: 'SyncedExcerptMetricPlaque',
  defaultSkinId: 'warm-editorial',
  defaultOrientation: '16:9',
  minHoldFrames30: 36,
});

function countDecimals(val) {
  const s = String(val);
  const idx = s.indexOf('.');
  return idx < 0 ? 0 : Math.min(4, s.length - idx - 1);
}

// 100% 跨系统确定性千分位格式化（不依赖 ICU / 本地 Locale）
function formatMetricNumber(val, decimals) {
  const neg = val < 0;
  const absVal = Math.abs(val);
  const fixed = decimals > 0 ? absVal.toFixed(decimals) : String(Math.round(absVal));
  const [intPart, fracPart] = fixed.split('.');
  const withCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (neg ? '-' : '') + (fracPart !== undefined ? `${withCommas}.${fracPart}` : withCommas);
}

export function computeSyncedExcerptState(inputs) {
  check(inputs && typeof inputs === 'object' && !Array.isArray(inputs), 'inputs');
  const s = clock(inputs);
  const { v, t } = s;

  const docTitle = text(inputs.docTitle, 22, 'docTitle');
  // 数据诚实硬门禁：sourceCitation 强制非空
  const sourceCitation = text(inputs.sourceCitation, 36, 'sourceCitation');

  const rawTilt = inputs.paperTiltDeg !== undefined
    ? num(inputs.paperTiltDeg, -2, 2, 'paperTiltDeg', false)
    : -1.2;
  // 9:16 强制归 0 防窄边旋转裁角
  const effectiveTiltDeg = v ? 0 : rawTilt;

  const rawParagraphs = list(inputs.paragraphs, 1, 5, 'paragraphs');
  const paraIndexById = new Map();
  const parsedParagraphs = rawParagraphs.map((p, idx) => {
    check(p && typeof p === 'object' && !Array.isArray(p), 'paragraphs');
    const id = text(p.id, 32, 'paragraphs');
    check(!paraIndexById.has(id), 'paragraphs');
    paraIndexById.set(id, idx);
    const beforeText = p.beforeText !== undefined && p.beforeText !== '' ? text(p.beforeText, 40, 'beforeText') : '';
    const highlightSpan = text(p.highlightSpan, 36, 'highlightSpan');
    const afterText = p.afterText !== undefined && p.afterText !== '' ? text(p.afterText, 40, 'afterText') : '';
    return { index: idx, id, beforeText, highlightSpan, afterText };
  });

  const metricLabel = text(inputs.metricLabel, 10, 'metricLabel');
  const metricPrefix = inputs.metricPrefix !== undefined && inputs.metricPrefix !== '' ? text(inputs.metricPrefix, 3, 'metricPrefix') : '';
  const metricUnit = text(inputs.metricUnit, 6, 'metricUnit');
  const initialMetricValue = num(inputs.initialMetricValue, -1e9, 1e9, 'initialMetricValue', false);

  const rawCues = list(inputs.cues, 1, 5, 'cues');
  let prevCueSec = -Infinity;
  const parsedCues = rawCues.map((cue, k) => {
    check(cue && typeof cue === 'object' && !Array.isArray(cue), 'cues');
    check(typeof cue.paragraphId === 'string' && paraIndexById.has(cue.paragraphId), 'paragraphId');
    const cueSec = num(cue.cueSec, 0.3, 600, 'cueSec', false);
    if (k > 0) check(cueSec - prevCueSec >= 1.1 - 1e-9, 'cueSec');
    prevCueSec = cueSec;
    const targetMetricValue = num(cue.targetMetricValue, -1e9, 1e9, 'targetMetricValue', false);
    const deltaTag = cue.deltaTag !== undefined && cue.deltaTag !== '' ? text(cue.deltaTag, 12, 'deltaTag') : '';
    return {
      index: k,
      paragraphId: cue.paragraphId,
      paragraphIndex: paraIndexById.get(cue.paragraphId),
      cueSec,
      cueFrame30: cueSec * 30,
      targetMetricValue,
      deltaTag,
    };
  });

  const decimals = Math.max(
    countDecimals(initialMetricValue),
    ...parsedCues.map((c) => countDecimals(c.targetMetricValue)),
  );
  const allFormatted = [
    formatMetricNumber(initialMetricValue, decimals),
    ...parsedCues.map((c) => formatMetricNumber(c.targetMetricValue, decimals)),
  ];
  const maxMetricChars = Math.max(...allFormatted.map((str) => [...(metricPrefix + str)].length));
  const metricFontPx = !v
    ? (maxMetricChars <= 5 ? 96 : maxMetricChars <= 7 ? 80 : maxMetricChars <= 9 ? 66 : 56)
    : (maxMetricChars <= 5 ? 104 : maxMetricChars <= 7 ? 88 : maxMetricChars <= 9 ? 74 : 60);

  const pIn = settle(t / 12);

  // 通道 1/2/3 同步推进
  const paraBlockH = v ? 186 : 178;
  const viewportH = v ? 608 : 596;
  const totalContentH = parsedParagraphs.length * paraBlockH + 40;
  const maxScroll = Math.max(0, totalContentH - viewportH);

  const targetScrollForPara = (pIdx) => {
    const centerY = 20 + pIdx * paraBlockH + paraBlockH / 2;
    return Math.max(0, Math.min(maxScroll, centerY - viewportH / 2));
  };

  let scrollOffsetY = targetScrollForPara(parsedCues[0].paragraphIndex);
  let activeCueIdx = -1;
  let currentMetricValue = initialMetricValue;
  let activeDeltaTag = '';
  let deltaTagOpacity = 0;

  for (let k = 0; k < parsedCues.length; k++) {
    const cue = parsedCues[k];
    const fK = cue.cueFrame30;
    const prevParaIdx = k === 0 ? parsedCues[0].paragraphIndex : parsedCues[k - 1].paragraphIndex;
    const prevScroll = targetScrollForPara(prevParaIdx);
    const nextScroll = targetScrollForPara(cue.paragraphIndex);
    if (t >= fK - 4) {
      const scrollP = settle((t - (fK - 4)) / 14);
      scrollOffsetY = mix(prevScroll, nextScroll, scrollP);
    }

    const prevVal = k === 0 ? initialMetricValue : parsedCues[k - 1].targetMetricValue;
    if (t >= fK) {
      activeCueIdx = k;
      const rU = clamp((t - fK) / 14);
      const rK = 1 - (1 - rU) ** 3;
      currentMetricValue = mix(prevVal, cue.targetMetricValue, rK);
      if (cue.deltaTag) {
        activeDeltaTag = cue.deltaTag;
        deltaTagOpacity = settle((t - fK - 10) / 8);
      }
    }
  }

  const activeParagraphId = activeCueIdx >= 0
    ? parsedCues[activeCueIdx].paragraphId
    : parsedCues[0].paragraphId;

  const paragraphs = parsedParagraphs.map((p) => {
    // 找到引用本段的最新 cue
    let brushW = 0;
    let isHistorical = false;
    for (let k = 0; k < parsedCues.length; k++) {
      const cue = parsedCues[k];
      if (cue.paragraphId === p.id && t >= cue.cueFrame30) {
        const wK = settle((t - cue.cueFrame30) / 10, 0.18, 0.32);
        brushW = Math.max(brushW, wK);
        if (k < activeCueIdx) isHistorical = true;
      }
    }
    const isActive = p.id === activeParagraphId;
    const opacity = activeCueIdx < 0 ? 1 : (isActive ? 1 : 0.58);
    return {
      ...p,
      brushW,
      isActive,
      isHistorical,
      opacity,
    };
  });

  const displayMetricText = `${metricPrefix}${formatMetricNumber(currentMetricValue, decimals)}`;
  const freezeFrom30 = Math.max(
    18,
    Math.ceil(parsedCues[parsedCues.length - 1].cueFrame30 + 18),
  );

  return {
    ...s,
    docTitle,
    sourceCitation,
    effectiveTiltDeg,
    metricLabel,
    metricPrefix,
    metricUnit,
    initialMetricValue,
    currentMetricValue,
    displayMetricText,
    metricFontPx,
    activeCueIdx,
    activeParagraphId,
    activeDeltaTag,
    deltaTagOpacity,
    scrollOffsetY,
    paraBlockH,
    viewportH,
    pIn,
    paragraphs,
    cues: parsedCues,
    freezeFrom30,
  };
}

export const computeSyncedExcerptMetricPlaqueState = computeSyncedExcerptState;

export function renderSyncedExcerptMarkup(inputs, skin = {}, sample) {
  const frame = sample?.frame ?? inputs?.frame ?? 0;
  const fps = sample?.fps ?? inputs?.fps ?? 30;
  const s = computeSyncedExcerptState({ ...inputs, frame, fps });
  const c = theme(inputs, skin, SYNCED_EXCERPT_METRIC_PLAQUE_META.defaultSkinId);
  const { v, pIn, effectiveTiltDeg } = s;

  const isDark = (inputs.skinId ?? skin.id ?? SYNCED_EXCERPT_METRIC_PLAQUE_META.defaultSkinId) === 'obsidian-terminal'
    || (inputs.skinId ?? skin.id ?? SYNCED_EXCERPT_METRIC_PLAQUE_META.defaultSkinId) === 'alert-ledger';
  const activeBrush = isDark ? `${c.accent}42` : `${c.accent}36`;
  const histBrush = isDark ? `${c.accent}24` : `${c.accent}1f`;

  const parasHtml = s.paragraphs.map((p) => {
    const brush = p.isHistorical ? histBrush : activeBrush;
    const bgSize = `${(p.brushW * 100).toFixed(2)}% 74%`;
    const highlightCss =
      `padding:2px 5px;border-radius:6px;font-weight:700;color:${c.ink};` +
      `background-image:linear-gradient(90deg,${brush},${brush});` +
      `background-repeat:no-repeat;background-position:0 86%;background-size:${bgSize};` +
      `box-decoration-break:clone;-webkit-box-decoration-break:clone;`;

    return `<div style="min-height:${s.paraBlockH - 20}px;margin-bottom:20px;padding:18px 22px;box-sizing:border-box;border-radius:16px;background:${p.isActive ? `${c.accent}0b` : 'transparent'};border-left:4px solid ${p.isActive ? c.accent : `${c.muted}33`};opacity:${p.opacity.toFixed(4)};white-space:normal;overflow-wrap:anywhere;font-size:${v ? 30 : 27}px;font-weight:500;line-height:1.62;color:${c.ink}">` +
      (p.beforeText ? `<span>${p.beforeText}</span>` : '') +
      `<span style="${highlightCss}">${p.highlightSpan}</span>` +
      (p.afterText ? `<span>${p.afterText}</span>` : '') +
      `</div>`;
  }).join('');

  let inner = '';

  if (!v) {
    // 16:9 (1600x760): 左文献考据窗 x:8, y:20, w:952, h:720; 右联动指标铭牌 x:1008, y:152, w:592, h:456
    const tiltStyle = effectiveTiltDeg !== 0
      ? `transform:rotate(${effectiveTiltDeg.toFixed(2)}deg) translateY(${(12 * (1 - pIn)).toFixed(2)}px);transform-origin:center;`
      : `transform:translateY(${(12 * (1 - pIn)).toFixed(2)}px);`;

    const docHeader =
      `<div style="height:68px;padding:0 28px;border-bottom:1.5px solid ${c.muted}26;display:flex;align-items:center;justify-content:space-between;box-sizing:border-box">` +
      `<div style="font-size:29px;font-weight:750;color:${c.ink};overflow:hidden">${s.docTitle}</div>` +
      `<div style="width:12px;height:12px;border-radius:50%;background:${c.accent};flex:0 0 12px"></div>` +
      `</div>`;

    const docBody =
      `<div style="position:relative;height:596px;overflow:hidden;padding:20px 28px;box-sizing:border-box">` +
      `<div style="transform:translateY(${(-s.scrollOffsetY).toFixed(2)}px)">${parasHtml}</div>` +
      `</div>`;

    const docFooter =
      `<div style="height:56px;padding:0 28px;border-top:1.5px solid ${c.muted}22;background:${c.bg}88;display:flex;align-items:center;font-size:21px;font-weight:600;color:${c.muted};box-sizing:border-box;overflow:hidden">` +
      `${s.sourceCitation}` +
      `</div>`;

    inner += box(
      8, 20, 952, 720,
      `${card}background:${c.paper};border:1.5px solid ${c.muted}36;opacity:${pIn.toFixed(4)};${tiltStyle}overflow:hidden`,
      docHeader + docBody + docFooter,
    );

    const plaqueHtml =
      `<div style="font-size:32px;font-weight:700;color:${c.muted}">${s.metricLabel}</div>` +
      `<div style="display:flex;align-items:baseline;justify-content:center;gap:12px;margin:18px 0">` +
      `<span style="font-size:${s.metricFontPx}px;font-weight:800;line-height:1;color:${c.ink};font-variant-numeric:tabular-nums">${s.displayMetricText}</span>` +
      `<span style="font-size:34px;font-weight:700;color:${c.accent}">${s.metricUnit}</span>` +
      `</div>` +
      (s.activeDeltaTag
        ? `<div style="${center}padding:10px 24px;border-radius:999px;background:${c.accent}1f;border:1.5px solid ${c.accent};color:${c.accent};font-size:26px;font-weight:750;opacity:${s.deltaTagOpacity.toFixed(4)}">${s.activeDeltaTag}</div>`
        : `<div style="height:48px"></div>`);

    inner += box(
      1008, 152, 592, 456,
      `${card}${center}flex-direction:column;gap:16px;padding:32px;background:${c.paper};border:2px solid ${c.accent}66;opacity:${pIn.toFixed(4)};transform:translateY(${(12 * (1 - pIn)).toFixed(2)}px);overflow:hidden`,
      plaqueHtml,
    );
  } else {
    // 9:16 (808x1220): 上方正交文献窗 x:0, y:0, w:808, h:740 (effectiveTiltDeg === 0); 下方铭牌 x:0, y:772, w:808, h:416
    const docHeader =
      `<div style="height:72px;padding:0 24px;border-bottom:1.5px solid ${c.muted}26;display:flex;align-items:center;justify-content:space-between;box-sizing:border-box">` +
      `<div style="font-size:30px;font-weight:750;color:${c.ink};overflow:hidden">${s.docTitle}</div>` +
      `<div style="width:12px;height:12px;border-radius:50%;background:${c.accent};flex:0 0 12px"></div>` +
      `</div>`;

    const docBody =
      `<div style="position:relative;height:608px;overflow:hidden;padding:20px 24px;box-sizing:border-box">` +
      `<div style="transform:translateY(${(-s.scrollOffsetY).toFixed(2)}px)">${parasHtml}</div>` +
      `</div>`;

    const docFooter =
      `<div style="height:60px;padding:0 24px;border-top:1.5px solid ${c.muted}22;background:${c.bg}88;display:flex;align-items:center;font-size:21px;font-weight:600;color:${c.muted};box-sizing:border-box;overflow:hidden">` +
      `${s.sourceCitation}` +
      `</div>`;

    inner += box(
      0, 0, 808, 740,
      `${card}background:${c.paper};border:1.5px solid ${c.muted}36;opacity:${pIn.toFixed(4)};transform:translateY(${(12 * (1 - pIn)).toFixed(2)}px);overflow:hidden`,
      docHeader + docBody + docFooter,
    );

    const plaqueTop =
      `<div style="width:100%;display:flex;align-items:center;justify-content:space-between;gap:14px">` +
      `<span style="font-size:32px;font-weight:700;color:${c.muted}">${s.metricLabel}</span>` +
      (s.activeDeltaTag
        ? `<span style="${center}padding:8px 20px;border-radius:999px;background:${c.accent}1f;border:1.5px solid ${c.accent};color:${c.accent};font-size:25px;font-weight:750;opacity:${s.deltaTagOpacity.toFixed(4)}">${s.activeDeltaTag}</span>`
        : '') +
      `</div>`;

    const plaqueNum =
      `<div style="display:flex;align-items:baseline;justify-content:center;gap:14px;width:100%">` +
      `<span style="font-size:${s.metricFontPx}px;font-weight:800;line-height:1;color:${c.ink};font-variant-numeric:tabular-nums">${s.displayMetricText}</span>` +
      `<span style="font-size:36px;font-weight:700;color:${c.accent}">${s.metricUnit}</span>` +
      `</div>`;

    inner += box(
      0, 772, 808, 416,
      `${card}padding:36px 32px;display:flex;flex-direction:column;justify-content:space-between;background:${c.paper};border:2px solid ${c.accent}66;opacity:${pIn.toFixed(4)};transform:translateY(${(12 * (1 - pIn)).toFixed(2)}px);overflow:hidden`,
      plaqueTop + plaqueNum + `<div style="height:4px;width:100%;border-radius:999px;background:${c.accent}33"></div>`,
    );
  }

  return stage(s, c, inner);
}

export const renderSyncedExcerptMetricPlaqueMarkup = renderSyncedExcerptMarkup;
