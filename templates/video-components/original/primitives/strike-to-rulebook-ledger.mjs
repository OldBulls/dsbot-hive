// SPDX-License-Identifier: MIT | Copyright (c) 2026 OldBulls
import { check, list, num, text, clock, theme, stage, box, center, card, settle, mix, clamp } from './stage.mjs';

export const STRIKE_TO_RULEBOOK_LEDGER_META = Object.freeze({
  id: 'strike-to-rulebook-ledger',
  componentName: 'StrikeToRulebookLedger',
  defaultSkinId: 'clean-product-glass',
  defaultOrientation: '16:9',
  minHoldFrames30: 36,
});

export function computeStrikeRulebookState(inputs) {
  check(inputs && typeof inputs === 'object' && !Array.isArray(inputs), 'inputs');
  const s = clock(inputs);
  const { v, t, w, h } = s;

  const rawAnti = list(inputs.antiPatterns, 2, 4, 'antiPatterns');
  const seenNums = new Set();
  let prevStrike = -Infinity;
  const parsedAnti = rawAnti.map((ap, j) => {
    check(ap && typeof ap === 'object' && !Array.isArray(ap), 'antiPatterns');
    const apNum = text(ap.num, 2, 'num');
    check(!seenNums.has(apNum), 'num');
    seenNums.add(apNum);
    const badPractice = text(ap.badPractice, 14, 'badPractice');
    const strikeAtSec = num(ap.strikeAtSec, 0.3, 600, 'strikeAtSec', false);
    if (j > 0) check(strikeAtSec > prevStrike, 'strikeAtSec');
    prevStrike = strikeAtSec;
    const mappedRuleKey = text(ap.mappedRuleKey, 7, 'mappedRuleKey');
    const mappedRuleDesc = text(ap.mappedRuleDesc, 32, 'mappedRuleDesc');
    return {
      index: j,
      num: apNum,
      badPractice,
      strikeAtSec,
      strikeFrame30: strikeAtSec * 30,
      mappedRuleKey,
      mappedRuleDesc,
    };
  });

  const lastStrikeSec = parsedAnti[parsedAnti.length - 1].strikeAtSec;
  const dockToRulebookAtSec = num(inputs.dockToRulebookAtSec, 0.85, 600, 'dockToRulebookAtSec', false);
  check(dockToRulebookAtSec >= lastStrikeSec + 0.55 - 1e-9, 'dockToRulebookAtSec');
  const dockFrame30 = dockToRulebookAtSec * 30;

  const rulebookTitle = text(inputs.rulebookTitle, 16, 'rulebookTitle');
  const rawBaseline = list(inputs.baselineRules, 1, 3, 'baselineRules');
  const baselineRules = rawBaseline.map((r, idx) => {
    check(r && typeof r === 'object' && !Array.isArray(r), 'baselineRules');
    return {
      index: idx,
      ruleKey: text(r.ruleKey, 7, 'ruleKey'),
      ruleDesc: text(r.ruleDesc, 32, 'ruleDesc'),
      isNew: false,
      addProgress: 1,
      flash: 0,
    };
  });

  const hasRuleCount = inputs.baseRuleCount !== undefined;
  const baseRuleCount = hasRuleCount ? num(inputs.baseRuleCount, 0, 9999, 'baseRuleCount', true) : null;

  const dockU = clamp((t - dockFrame30) / 15);
  const d = 1 - (1 - dockU) ** 5;

  const antiItems = parsedAnti.map((ap, j) => {
    const enter = settle((t - 2 * j) / 10);
    const strike = settle((t - ap.strikeFrame30) / 10, 0.16, 0.30);
    const textOpacity = mix(1, 0.42, strike);
    const addFrame30 = dockFrame30 + 12 + j * 6;
    const addProgress = settle((t - addFrame30) / 10);
    const flash = t < addFrame30 ? 0 : 1 - clamp((t - addFrame30 - 4) / 14);
    return {
      ...ap,
      enter,
      strike,
      textOpacity,
      addFrame30,
      addProgress,
      flash,
    };
  });

  const addedCount = antiItems.reduce((acc, it) => acc + (it.addProgress >= 0.5 ? 1 : 0), 0);
  const currentRuleCount = hasRuleCount ? baseRuleCount + addedCount : null;

  const allRules = [
    ...baselineRules,
    ...antiItems.map((it, idx) => ({
      index: baselineRules.length + idx,
      ruleKey: it.mappedRuleKey,
      ruleDesc: it.mappedRuleDesc,
      isNew: true,
      addProgress: it.addProgress,
      flash: it.flash,
    })),
  ];

  const nAnti = antiItems.length;
  let antiBox;
  let rulebookBox;
  if (!v) {
    // 16:9 (1600x760): 左栏精确盒宽连续插值至 x:0..560，右栏 x:600..1600 留 40px 隔离带
    const leftX = mix(280, 0, d);
    const leftW = mix(1040, 560, d);
    const rowH = mix(112, 88, d);
    const rowGap = mix(18, 12, d);
    const fontPx = mix(42, 26, d);
    const boxPadY = mix(28, 20, d);
    const headH = mix(54, 44, d);
    const boxH = boxPadY * 2 + headH + nAnti * rowH + (nAnti - 1) * rowGap;
    const leftY = (h - boxH) / 2;
    antiBox = { x: leftX, y: leftY, w: leftW, h: boxH, rowH, rowGap, fontPx, boxPadY, headH };
    rulebookBox = { x: 600, y: 24, w: 1000, h: 712, padY: 12, headH: 84, rowH: 84 };
  } else {
    // 9:16 (808x1220): 阶段 B 上半区 y:0..332，隔离带 40px，下半区 y:372..1204 (h=832)
    const dockedRowGap = 8;
    const dockedHeadH = 32;
    const dockedPadY = 12;
    const dockedRowH = Math.min(68, Math.floor((332 - dockedPadY * 2 - dockedHeadH - (nAnti - 1) * dockedRowGap) / nAnti));
    const initRowH = 120;
    const initRowGap = 18;
    const initHeadH = 48;
    const initPadY = 24;
    const initH = initPadY * 2 + initHeadH + nAnti * initRowH + (nAnti - 1) * initRowGap;
    const initY = (h - initH) / 2;
    const rowH = mix(initRowH, dockedRowH, d);
    const rowGap = mix(initRowGap, dockedRowGap, d);
    const headH = mix(initHeadH, dockedHeadH, d);
    const boxPadY = mix(initPadY, dockedPadY, d);
    const boxH = mix(initH, 332, d);
    const boxY = mix(initY, 0, d);
    const fontPx = mix(38, 26, d);
    antiBox = { x: 0, y: boxY, w: w, h: boxH, rowH, rowGap, fontPx, boxPadY, headH };
    rulebookBox = { x: 0, y: 372, w: w, h: 832, padY: 16, headH: 86, rowH: 98 };
  }

  const freezeFrom30 = Math.max(
    18,
    Math.ceil(dockFrame30 + 12 + (nAnti - 1) * 6 + 18),
  );

  return {
    ...s,
    dockToRulebookAtSec,
    dockFrame30,
    d,
    rulebookTitle,
    hasRuleCount,
    baseRuleCount,
    currentRuleCount,
    antiItems,
    baselineRules,
    allRules,
    antiBox,
    rulebookBox,
    freezeFrom30,
  };
}

export const computeStrikeToRulebookLedgerState = computeStrikeRulebookState;

export function renderStrikeRulebookMarkup(inputs, skin = {}, sample) {
  const frame = sample?.frame ?? inputs?.frame ?? 0;
  const fps = sample?.fps ?? inputs?.fps ?? 30;
  const s = computeStrikeRulebookState({ ...inputs, frame, fps });
  const c = theme(inputs, skin, STRIKE_TO_RULEBOOK_LEDGER_META.defaultSkinId);
  const { v, d, antiBox, rulebookBox } = s;

  let inner = '';

  // 1. 误区清单容器（阶段 A 居中大字，阶段 B 盒宽连续插值退居对照位）
  const abPadX = v ? 22 : Math.round(mix(32, 20, d));
  const badgeSize = Math.round(mix(50, 36, d));
  const badgeFont = Math.round(mix(22, 18, d));
  const strikeThick = Math.round(mix(6, 4, d));

  const antiHeaderHtml =
    `<div style="height:${antiBox.headH.toFixed(1)}px;display:flex;align-items:center;justify-content:space-between;padding:0 4px;margin-bottom:4px">` +
    `<span style="font-size:${Math.round(mix(24, 18, d))}px;font-weight:700;color:${c.red};letter-spacing:0.04em">已剔除误区对照</span>` +
    `<span style="font-size:${Math.round(mix(20, 16, d))}px;font-weight:600;color:${c.muted}">${s.antiItems.length} 项</span>` +
    `</div>`;

  const antiRowsHtml = s.antiItems.map((it, j) => {
    const enterY = 14 * (1 - it.enter);
    const rowStyle =
      `height:${antiBox.rowH.toFixed(1)}px;` +
      (j > 0 ? `margin-top:${antiBox.rowGap.toFixed(1)}px;` : '') +
      `padding:0 ${Math.round(mix(22, 14, d))}px;border-radius:${Math.round(mix(18, 14, d))}px;` +
      `background:${c.bg};border:1.5px solid ${it.strike > 0.05 ? `${c.red}44` : `${c.muted}26`};` +
      `display:flex;align-items:center;gap:${Math.round(mix(18, 12, d))}px;` +
      `opacity:${it.enter.toFixed(4)};transform:translateY(${enterY.toFixed(2)}px);box-sizing:border-box;overflow:hidden`;

    const strikeLine = it.strike > 0.005
      ? `<span style="position:absolute;left:-4px;right:-4px;top:50%;height:${strikeThick}px;margin-top:${(-strikeThick / 2).toFixed(1)}px;border-radius:999px;background:${c.red};width:calc((100% + 8px) * ${it.strike.toFixed(4)});pointer-events:none"></span>`
      : '';

    return `<div style="${rowStyle}">` +
      `<span style="${center}flex:0 0 ${badgeSize}px;width:${badgeSize}px;height:${badgeSize}px;border-radius:10px;background:${it.strike > 0.5 ? `${c.red}20` : `${c.ink}12`};color:${it.strike > 0.5 ? c.red : c.ink};font-size:${badgeFont}px;font-weight:750">${it.num}</span>` +
      `<span style="position:relative;display:inline-flex;align-items:center;font-size:${antiBox.fontPx.toFixed(1)}px;font-weight:700;color:${c.ink};overflow:hidden">` +
      `<span style="opacity:${it.textOpacity.toFixed(4)}">${it.badPractice}</span>` +
      `${strikeLine}` +
      `</span>` +
      `</div>`;
  }).join('');

  inner += box(
    antiBox.x, antiBox.y, antiBox.w, antiBox.h,
    `${card}background:${c.paper};border:1.5px solid ${c.muted}2e;padding:${antiBox.boxPadY.toFixed(1)}px ${abPadX}px;overflow:hidden`,
    antiHeaderHtml + antiRowsHtml,
  );

  // 2. 规范手册主卡（d > 0.005 时呈现）
  if (d > 0.005) {
    const rbY = rulebookBox.y + 18 * (1 - d);
    const rbHeadHtml =
      `<div style="height:${rulebookBox.headH}px;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:0 24px;border-bottom:1.5px solid ${c.muted}26;box-sizing:border-box">` +
      `<div style="font-size:${v ? 32 : 34}px;font-weight:750;color:${c.ink};overflow:hidden">${s.rulebookTitle}</div>` +
      (s.hasRuleCount
        ? `<div style="${center}padding:8px 18px;border-radius:999px;background:${c.accent}1c;border:1.5px solid ${c.accent}80;color:${c.accent};font-size:${v ? 24 : 26}px;font-weight:750;flex:0 0 auto">规则数 ${s.currentRuleCount}</div>`
        : '') +
      `</div>`;

    const rbRowsHtml = s.allRules.map((r) => {
      const rowOp = r.isNew ? r.addProgress : 1;
      const slideX = r.isNew ? 24 * (1 - r.addProgress) : 0;
      const flashBg = r.isNew && r.flash > 0.01
        ? `${c.accent}${Math.round(r.flash * 0.16 * 255).toString(16).padStart(2, '0')}`
        : 'transparent';
      const badgeHtml = r.isNew
        ? `<span style="${center}padding:5px 12px;border-radius:999px;background:${c.green}20;border:1.5px solid ${c.green}88;color:${c.green};font-size:${v ? 20 : 21}px;font-weight:750;flex:0 0 auto">新增 ✓</span>`
        : `<span style="${center}padding:5px 12px;border-radius:999px;background:${c.muted}1a;border:1px solid ${c.muted}44;color:${c.muted};font-size:${v ? 20 : 21}px;font-weight:650;flex:0 0 auto">基线</span>`;

      if (v) {
        return `<div style="height:${rulebookBox.rowH}px;padding:10px 24px;box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;gap:6px;border-bottom:1px solid ${c.muted}1c;background:${flashBg};opacity:${rowOp.toFixed(4)};transform:translateX(${slideX.toFixed(2)}px);overflow:hidden">` +
          `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px">` +
          `<span style="font-size:28px;font-weight:750;color:${r.isNew ? c.accent : c.ink}">${r.ruleKey}</span>` +
          `${badgeHtml}` +
          `</div>` +
          `<div style="font-size:24px;font-weight:500;color:${c.muted};white-space:normal;overflow-wrap:anywhere;line-height:1.25">${r.ruleDesc}</div>` +
          `</div>`;
      }

      return `<div style="height:${rulebookBox.rowH}px;padding:0 24px;box-sizing:border-box;display:flex;align-items:center;gap:16px;border-bottom:1px solid ${c.muted}1c;background:${flashBg};opacity:${rowOp.toFixed(4)};transform:translateX(${slideX.toFixed(2)}px);overflow:hidden">` +
        `<div style="flex:0 0 210px;width:210px;font-size:27px;font-weight:750;color:${r.isNew ? c.accent : c.ink};overflow:hidden">${r.ruleKey}</div>` +
        `<div style="flex:1 1 auto;font-size:24px;font-weight:500;color:${c.ink};white-space:normal;overflow-wrap:anywhere;line-height:1.3">${r.ruleDesc}</div>` +
        `${badgeHtml}` +
        `</div>`;
    }).join('');

    inner += box(
      rulebookBox.x, rbY, rulebookBox.w, rulebookBox.h,
      `${card}background:${c.paper};border:2px solid ${c.accent}55;padding:${rulebookBox.padY}px 0;opacity:${d.toFixed(4)};overflow:hidden`,
      rbHeadHtml + rbRowsHtml,
    );
  }

  return stage(s, c, inner);
}

export const renderStrikeToRulebookLedgerMarkup = renderStrikeRulebookMarkup;
