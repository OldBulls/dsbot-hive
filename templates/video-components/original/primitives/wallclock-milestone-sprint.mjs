// SPDX-License-Identifier: MIT | Copyright (c) 2026 OldBulls
import { check, list, num, text, image, clock, theme, stage, box, center, card, settle, mix, clamp } from './stage.mjs';

export const WALLCLOCK_MILESTONE_SPRINT_META = Object.freeze({
  id: 'wallclock-milestone-sprint',
  componentName: 'WallclockMilestoneSprint',
  defaultSkinId: 'obsidian-terminal',
  defaultOrientation: '16:9',
  minHoldFrames30: 36,
});

const CLOCK_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const ARTIFACT_ICONS = new Set(['doc', 'wave', 'code', 'check', 'package']);

function formatHHMM(totalMin) {
  const m = ((Math.round(totalMin) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(m / 60)).padStart(2, '0');
  const mm = String(m % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function computeWallclockSprintState(inputs) {
  check(inputs && typeof inputs === 'object' && !Array.isArray(inputs), 'inputs');
  const s = clock(inputs);
  const { v, t, w } = s;

  const contextStatusTag = inputs.contextStatusTag !== undefined ? text(inputs.contextStatusTag, 18, 'contextStatusTag') : '';
  const rawMilestones = list(inputs.milestones, 4, 6, 'milestones');
  const headlineElapsedText = text(inputs.headlineElapsedText, 12, 'headlineElapsedText');

  let prevCueSec = -Infinity;
  let prevRawMin = -1;
  let dayOffset = 0;

  const parsed = rawMilestones.map((m, k) => {
    check(m && typeof m === 'object' && !Array.isArray(m), 'milestones');
    check(typeof m.clockHHMM === 'string' && CLOCK_RE.test(m.clockHHMM), 'clockHHMM');
    const [hhStr, mmStr] = m.clockHHMM.split(':');
    const rawMin = Number(hhStr) * 60 + Number(mmStr);
    if (k > 0 && rawMin < prevRawMin) dayOffset += 1440;
    prevRawMin = rawMin;
    const timelineMinute = rawMin + dayOffset;

    const label = text(m.label, 6, 'label');
    check(m.actorTag === '人工' || m.actorTag === '自动', 'actorTag');
    check(typeof m.artifactIcon === 'string' && ARTIFACT_ICONS.has(m.artifactIcon), 'artifactIcon');
    let thumbHtml = '';
    if (m.thumbSrc !== undefined) {
      thumbHtml = image(m.thumbSrc);
    }
    const cueSec = num(m.cueSec, 0, 600, 'cueSec', false);
    if (k > 0) check(cueSec > prevCueSec, 'cueSec');
    prevCueSec = cueSec;

    return {
      index: k,
      clockHHMM: m.clockHHMM,
      timelineMinute,
      label,
      actorTag: m.actorTag,
      artifactIcon: m.artifactIcon,
      thumbSrc: m.thumbSrc ?? null,
      thumbHtml,
      cueSec,
      cueFrame30: cueSec * 30,
    };
  });

  const n = parsed.length;
  const totalElapsedMinutes = parsed[n - 1].timelineMinute - parsed[0].timelineMinute;
  check(totalElapsedMinutes >= 1, 'clockHHMM');
  const computedDurationLabel = totalElapsedMinutes >= 60
    ? `${Math.floor(totalElapsedMinutes / 60)} 小时 ${totalElapsedMinutes % 60} 分`
    : `${totalElapsedMinutes} 分钟`;

  const lastCueSec = parsed[n - 1].cueSec;
  const summaryBracketCueSec = num(inputs.summaryBracketCueSec, 0, 600, 'summaryBracketCueSec', false);
  check(summaryBracketCueSec >= lastCueSec + 0.35 - 1e-9, 'summaryBracketCueSec');
  const summaryFrame30 = summaryBracketCueSec * 30;

  // 壁钟分段插值与进度轨比例
  let currentMinutes = parsed[0].timelineMinute;
  let trackProgress = 0;
  if (t <= parsed[0].cueFrame30) {
    currentMinutes = parsed[0].timelineMinute;
    trackProgress = 0;
  } else if (t >= parsed[n - 1].cueFrame30) {
    currentMinutes = parsed[n - 1].timelineMinute;
    trackProgress = 1;
  } else {
    for (let k = 0; k < n - 1; k++) {
      const f0 = parsed[k].cueFrame30;
      const f1 = parsed[k + 1].cueFrame30;
      if (t >= f0 && t <= f1) {
        const pSeg = settle((t - f0) / Math.max(1, f1 - f0), 0.25, 0.35);
        currentMinutes = Math.round(mix(parsed[k].timelineMinute, parsed[k + 1].timelineMinute, pSeg));
        trackProgress = (k + pSeg) / (n - 1);
        break;
      }
    }
  }
  const displayClockHHMM = formatHHMM(currentMinutes);

  const pIn = settle(t / 10);
  const bracketP = settle((t - summaryFrame30) / 12);

  // 布局几何（9:16 强制自适应行高，防 N=6 撞底卡）
  const vRowGap = n >= 6 ? 12 : 16;
  const vRowH = Math.min(148, Math.floor((788 - vRowGap * (n - 1)) / n));

  const milestones = parsed.map((m, k) => {
    const lit = settle((t - m.cueFrame30) / 8);
    const cx = v ? 36 : 130 + k * (1340 / (n - 1));
    const cy = v ? 224 + k * (vRowH + vRowGap) + vRowH / 2 : 376;
    return {
      ...m,
      lit,
      cx,
      cy,
      cardOpacity: mix(0.32, 1, lit),
      cardOffsetY: 8 * (1 - lit),
    };
  });

  const freezeFrom30 = Math.max(
    12,
    Math.ceil(summaryFrame30 + 12),
    Math.ceil(parsed[n - 1].cueFrame30 + 8),
  );

  return {
    ...s,
    contextStatusTag,
    headlineElapsedText,
    totalElapsedMinutes,
    computedDurationLabel,
    displayClockHHMM,
    trackProgress,
    pIn,
    bracketP,
    vRowGap,
    vRowH,
    summaryBracketCueSec,
    summaryFrame30,
    milestones,
    freezeFrom30,
  };
}

export const computeWallclockMilestoneSprintState = computeWallclockSprintState;

function renderArtifactIconSvg(kind, strokeColor, accentColor, size = 34) {
  const s = size;
  const common = `width="${s}" height="${s}" viewBox="0 0 32 32" fill="none" stroke="${strokeColor}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:block"`;
  if (kind === 'doc') {
    return `<svg ${common}><path d="M8 4h11l5 5v19H8z"/><path d="M19 4v5h5"/><line x1="12" y1="15" x2="20" y2="15" stroke="${accentColor}"/><line x1="12" y1="20" x2="18" y2="20"/></svg>`;
  }
  if (kind === 'wave') {
    return `<svg ${common}><line x1="5" y1="16" x2="5" y2="16"/><line x1="9" y1="11" x2="9" y2="21"/><line x1="14" y1="7" x2="14" y2="25" stroke="${accentColor}"/><line x1="19" y1="10" x2="19" y2="22"/><line x1="24" y1="13" x2="24" y2="19"/><line x1="28" y1="15" x2="28" y2="17"/></svg>`;
  }
  if (kind === 'code') {
    return `<svg ${common}><polyline points="11 10 5 16 11 22"/><polyline points="21 10 27 16 21 22"/><line x1="18" y1="8" x2="14" y2="24" stroke="${accentColor}"/></svg>`;
  }
  if (kind === 'check') {
    return `<svg ${common}><circle cx="16" cy="16" r="11" stroke="${accentColor}"/><polyline points="11 16.5 14.5 20 21.5 12.5" stroke="${accentColor}"/></svg>`;
  }
  // package
  return `<svg ${common}><polygon points="16 4 27 10 27 22 16 28 5 22 5 10"/><polyline points="5 10 16 16 27 10" stroke="${accentColor}"/><line x1="16" y1="16" x2="16" y2="28" stroke="${accentColor}"/></svg>`;
}

export function renderWallclockSprintMarkup(inputs, skin = {}, sample) {
  const frame = sample?.frame ?? inputs?.frame ?? 0;
  const fps = sample?.fps ?? inputs?.fps ?? 30;
  const s = computeWallclockSprintState({ ...inputs, frame, fps });
  const c = theme(inputs, skin, WALLCLOCK_MILESTONE_SPRINT_META.defaultSkinId);
  const { v, w, milestones } = s;

  let inner = '';

  if (!v) {
    // 16:9 横屏 (1600x760)
    // 1. 顶部大号壁钟锚区 (y: 8..188)
    inner += box(
      0, 8, w, 180,
      `display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;opacity:${s.pIn.toFixed(4)}`,
      `<div style="font-size:112px;font-weight:800;line-height:1;letter-spacing:0.04em;color:${c.ink};font-variant-numeric:tabular-nums">${s.displayClockHHMM}</div>` +
      (s.contextStatusTag
        ? `<div style="${center}padding:7px 22px;border-radius:999px;background:${c.paper};border:1.5px solid ${c.accent}55;color:${c.accent};font-size:24px;font-weight:650">${s.contextStatusTag}</div>`
        : ''),
    );

    // 2. 中部进度轨底灰线与主色填充线 (y: 376)
    const x0 = milestones[0].cx;
    const xEnd = milestones[milestones.length - 1].cx;
    const spanW = xEnd - x0;
    const activeW = spanW * s.trackProgress;

    inner += box(
      x0, 374, spanW, 4,
      `border-radius:999px;background:${c.muted}38`,
      '',
    );
    if (activeW > 0.5) {
      inner += box(
        x0, 374, activeW, 4,
        `border-radius:999px;background:${c.accent}`,
        '',
      );
    }

    // 3. 各里程碑微卡 + 节点圆点 + 下方三行标签
    for (const m of milestones) {
      const isAuto = m.actorTag === '自动';
      const actorBg = isAuto ? `${c.accent}1f` : `${c.muted}24`;
      const actorFg = isAuto ? c.accent : c.muted;

      // 上方 204x124 微卡
      const cardVisual = m.thumbHtml
        ? `<div style="width:180px;height:86px;border-radius:10px;overflow:hidden;background:${c.bg}">${m.thumbHtml}</div>`
        : `<div style="display:flex;align-items:center;justify-content:center;width:62px;height:62px;border-radius:16px;background:${c.bg};border:1.5px solid ${m.lit > 0.5 ? `${c.accent}77` : `${c.muted}33`}">${renderArtifactIconSvg(m.artifactIcon, c.ink, c.accent, 34)}</div>`;

      inner += box(
        m.cx - 102, 224 + m.cardOffsetY, 204, 124,
        `${card}${center}flex-direction:column;gap:8px;border-radius:18px;background:${c.paper};border:1.5px solid ${m.lit > 0.5 ? `${c.accent}88` : `${c.muted}2c`};opacity:${m.cardOpacity.toFixed(4)};overflow:hidden`,
        cardVisual +
        `<div style="font-size:17px;font-weight:650;color:${m.lit > 0.5 ? c.green : c.muted}">${m.lit > 0.8 ? '已完成 ✓' : '待触发'}</div>`,
      );

      // 轴上 18px 节点圆点
      inner += box(
        m.cx - 9, 367, 18, 18,
        `border-radius:50%;background:${m.lit > 0.35 ? c.accent : c.paper};border:3px solid ${m.lit > 0.35 ? c.accent : `${c.muted}66`}`,
        '',
      );

      // 轴下方三行（label / clockHHMM / actorTag）
      inner += box(
        m.cx - 110, 402, 220, 140,
        `display:flex;flex-direction:column;align-items:center;gap:8px;opacity:${m.cardOpacity.toFixed(4)}`,
        `<div style="font-size:28px;font-weight:750;color:${c.ink}">${m.label}</div>` +
        `<div style="font-size:24px;font-weight:650;color:${c.muted};font-variant-numeric:tabular-nums">${m.clockHHMM}</div>` +
        `<div style="${center}padding:4px 14px;border-radius:999px;background:${actorBg};color:${actorFg};font-size:20px;font-weight:700">${m.actorTag}</div>`,
      );
    }

    // 4. 底部总耗时方括号区 (y: 574..736)
    if (s.bracketP > 0.005) {
      const bScaleX = mix(0.2, 1, s.bracketP);
      const bracketSvg =
        `<svg width="${spanW}" height="32" viewBox="0 0 ${spanW} 32" style="display:block;transform:scaleX(${bScaleX.toFixed(4)});transform-origin:center">` +
        `<path d="M 2 2 L 2 20 L ${spanW - 2} 20 L ${spanW - 2} 2" fill="none" stroke="${c.accent}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<line x1="${(spanW / 2).toFixed(1)}" y1="20" x2="${(spanW / 2).toFixed(1)}" y2="30" stroke="${c.accent}" stroke-width="3" stroke-linecap="round"/>` +
        `</svg>`;

      inner += box(
        x0, 574, spanW, 162,
        `display:flex;flex-direction:column;align-items:center;gap:10px;opacity:${s.bracketP.toFixed(4)}`,
        bracketSvg +
        `<div style="font-size:24px;font-weight:650;color:${c.accent};letter-spacing:0.04em">全程 ${s.computedDurationLabel}</div>` +
        `<div style="font-size:46px;font-weight:800;color:${c.ink}">${s.headlineElapsedText}</div>`,
      );
    }
  } else {
    // 9:16 竖屏 (808x1220)
    // 1. 顶部圆角壁钟牌 (x:0, y:0, w:808, h:200)
    inner += box(
      0, 0, w, 200,
      `${card}background:${c.paper};border:1.5px solid ${c.accent}44;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;opacity:${s.pIn.toFixed(4)}`,
      `<div style="font-size:104px;font-weight:800;line-height:1;letter-spacing:0.04em;color:${c.ink};font-variant-numeric:tabular-nums">${s.displayClockHHMM}</div>` +
      (s.contextStatusTag
        ? `<div style="${center}padding:6px 20px;border-radius:999px;background:${c.bg};border:1.5px solid ${c.accent}55;color:${c.accent};font-size:24px;font-weight:650">${s.contextStatusTag}</div>`
        : ''),
    );

    // 2. 中部垂直左轴阶梯轨 (y: 224..1012, h: 788)
    const y0 = milestones[0].cy;
    const yEnd = milestones[milestones.length - 1].cy;
    const vSpan = yEnd - y0;
    const vActive = vSpan * s.trackProgress;

    inner += box(34, y0, 4, vSpan, `border-radius:999px;background:${c.muted}38`, '');
    if (vActive > 0.5) {
      inner += box(34, y0, 4, vActive, `border-radius:999px;background:${c.accent}`, '');
    }

    for (const m of milestones) {
      const isAuto = m.actorTag === '自动';
      const actorBg = isAuto ? `${c.accent}1f` : `${c.muted}24`;
      const actorFg = isAuto ? c.accent : c.muted;
      const rowTop = 224 + m.index * (s.vRowH + s.vRowGap);

      // 左侧轴圆点
      inner += box(
        27, m.cy - 9, 18, 18,
        `border-radius:50%;background:${m.lit > 0.35 ? c.accent : c.paper};border:3px solid ${m.lit > 0.35 ? c.accent : `${c.muted}66`}`,
        '',
      );

      const iconHtml = m.thumbHtml
        ? `<div style="width:52px;height:52px;border-radius:12px;overflow:hidden;background:${c.bg};flex:0 0 52px">${m.thumbHtml}</div>`
        : `<div style="${center}width:48px;height:48px;border-radius:12px;background:${c.bg};border:1.5px solid ${m.lit > 0.5 ? `${c.accent}77` : `${c.muted}33`};flex:0 0 48px">${renderArtifactIconSvg(m.artifactIcon, c.ink, c.accent, 28)}</div>`;

      const tickHtml = `<div style="${center}width:32px;height:32px;border-radius:50%;background:${m.lit > 0.7 ? `${c.green}22` : `${c.muted}1a`};color:${m.lit > 0.7 ? c.green : c.muted};font-size:20px;font-weight:750;flex:0 0 32px">${m.lit > 0.7 ? '✓' : '·'}</div>`;

      inner += box(
        76, rowTop + m.cardOffsetY, w - 76, s.vRowH,
        `${card}border-radius:18px;background:${c.paper};border:1.5px solid ${m.lit > 0.5 ? `${c.accent}88` : `${c.muted}2c`};padding:0 22px;display:flex;align-items:center;justify-content:space-between;gap:16px;opacity:${m.cardOpacity.toFixed(4)};overflow:hidden`,
        `<div style="flex:0 0 118px;font-size:30px;font-weight:750;color:${m.lit > 0.5 ? c.accent : c.muted};font-variant-numeric:tabular-nums">${m.clockHHMM}</div>` +
        `<div style="flex:1 1 auto;display:flex;align-items:center;gap:14px;overflow:hidden">` +
        `<span style="font-size:32px;font-weight:750;color:${c.ink}">${m.label}</span>` +
        `<span style="${center}padding:4px 14px;border-radius:999px;background:${actorBg};color:${actorFg};font-size:22px;font-weight:700">${m.actorTag}</span>` +
        `</div>` +
        `<div style="display:flex;align-items:center;gap:12px;flex:0 0 auto">${iconHtml}${tickHtml}</div>`,
      );
    }

    // 3. 底部满宽总结横卡 (x:0, y:1036, w:808, h:164)
    if (s.bracketP > 0.005) {
      inner += box(
        0, 1036, w, 164,
        `${card}background:${c.paper};border:2px solid ${c.accent}88;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;opacity:${s.bracketP.toFixed(4)};transform:translateY(${(12 * (1 - s.bracketP)).toFixed(2)}px)`,
        `<div style="font-size:26px;font-weight:700;color:${c.accent}">实测跨度 ${s.computedDurationLabel}</div>` +
        `<div style="font-size:44px;font-weight:800;color:${c.ink}">${s.headlineElapsedText}</div>`,
      );
    }
  }

  return stage(s, c, inner);
}

export const renderWallclockMilestoneSprintMarkup = renderWallclockSprintMarkup;
