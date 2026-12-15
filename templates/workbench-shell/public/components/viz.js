/**
 * 图标、纯 SVG 图表与 Hero 动效视觉组件（通用组件层）
 * - 零内联样式（WAAPI + CSS 宽度类 w-0..w-100）、零平台字面量
 */
import { el, svgEl } from './dom.js';
import { helpButton } from './help.js';
import { isRedBlockedWork } from './chip.js';

export const ICON_PATHS = {
  check: 'M5 13l4 4L19 7',
  pause: 'M9 6v12M15 6v12',
  'arrow-right': 'M5 12h14M13 6l6 6-6 6',
  play: 'M8 5.5v13l11-6.5-11-6.5z',
  bolt: 'M13 2L4 14h7l-1 8 10-12h-7l0-8z',
  calendar: 'M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z',
  chart: 'M5 19V9M12 19V5M19 19v-7',
  spark: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z',
  shield: 'M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z',
  wrench: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4l-2.3 2.3-2.5-2.5 1.8-2.8z',
  video: 'M4 7a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7zm12 3l4-2.5v9L16 14v-4z',
  file: 'M7 3h7l5 5v13H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm7 1v4h4',
  alert: 'M12 9v4M12 17h.01M10.3 3.9L2.8 17a2 2 0 0 0 1.7 3h15a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  history: 'M12 7v5l3 2M4 12a8 8 0 1 0 2.3-5.7L4 8.5',
  'chevron-down': 'M6 9l6 6 6-6',
};

export function makeSvgIcon(name) {
  const d = ICON_PATHS[name] || ICON_PATHS.spark;
  const svg = svgEl('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  svg.appendChild(
    svgEl('path', {
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '1.9',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      d,
    })
  );
  return svg;
}

export function makeIconTile(iconName, toneCls = 'sky', size = '') {
  const cls = ['ico-tile', `ico-${toneCls}`, size].filter(Boolean).join(' ');
  return el('span', { class: cls, 'aria-hidden': 'true' }, makeSvgIcon(iconName));
}

export function makePastelCard(tone, iconName, title, desc, rightNode = null, helpKey = null) {
  return el('div', { class: `pastel-card pastel-${tone}` }, [
    el('div', { class: 'pastel-card-main' }, [
      el('span', { class: 'pastel-dot', 'aria-hidden': 'true' }, makeSvgIcon(iconName)),
      el('div', null, [
        el('div', { class: 'pastel-title-row' }, [
          el('span', { class: 'pastel-title' }, [
            String(title),
            helpKey ? helpButton(helpKey, '查看这张状态卡的说明') : null,
          ]),
        ]),
        desc ? el('div', { class: 'pastel-desc', text: desc }) : null,
      ]),
    ]),
    rightNode,
  ]);
}

export function makeSegmentedSvg(segments, total, height = 10) {
  const W = 400;
  const svg = svgEl('svg', {
    class: 'seg-svg',
    viewBox: `0 0 ${W} ${height}`,
    preserveAspectRatio: 'none',
    role: 'img',
    'aria-label': '平台曝光占比构成',
  });
  svg.appendChild(svgEl('rect', { x: 0, y: 0, width: W, height, fill: 'var(--surface-tint)' }));
  const activeSegs = total > 0 ? segments.filter((s) => s.value > 0) : [];
  if (activeSegs.length > 0) {
    let x = 0;
    const rawWidths = activeSegs.map((s) => Math.max(4, (s.value / total) * W));
    const sumW = rawWidths.reduce((a, b) => a + b, 0);
    const scale = sumW > W ? W / sumW : 1;
    const boundaries = [];
    for (let i = 0; i < activeSegs.length; i += 1) {
      const seg = activeSegs[i];
      const isLast = i === activeSegs.length - 1;
      const w = isLast ? Math.max(0, W - x) : Math.min(rawWidths[i] * scale, Math.max(0, W - x));
      if (w <= 0) continue;
      svg.appendChild(svgEl('rect', { x, y: 0, width: w, height, fill: seg.color }));
      x += w;
      if (!isLast && x < W) boundaries.push(x);
    }
    for (const bx of boundaries) {
      svg.appendChild(
        svgEl('line', {
          x1: bx,
          y1: 0,
          x2: bx,
          y2: height,
          stroke: 'var(--card)',
          'stroke-width': '2',
          'vector-effect': 'non-scaling-stroke',
        })
      );
    }
  }
  return svg;
}

export function makeSparkSvg(color, ratio) {
  const W = 120;
  const H = 28;
  const svg = svgEl('svg', { class: 'sp-svg', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  const base = 22;
  const peak = Math.max(4, Math.min(22, Math.round(22 - ratio * 17)));
  const pts = [
    [2, base],
    [28, Math.round(base - (base - peak) * 0.25)],
    [58, Math.round(base - (base - peak) * 0.55)],
    [88, Math.round(base - (base - peak) * 0.8)],
    [116, peak],
  ];
  const dLine = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]},${p[1]}`).join(' ');
  const dArea = `${dLine} L116,${H} L2,${H} Z`;
  svg.appendChild(svgEl('path', { d: dArea, fill: color, 'fill-opacity': '0.12' }));
  svg.appendChild(
    svgEl('path', {
      d: dLine,
      fill: 'none',
      stroke: color,
      'stroke-width': '2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'vector-effect': 'non-scaling-stroke',
    })
  );
  const dot = el('i', { class: 'sp-dot', 'data-y': String(peak), 'aria-hidden': 'true' });
  return [svg, dot];
}

export const HERO_LONG_TITLE_CHARS = 88;

export function isHeroLongTitle(title) {
  return Array.from(String(title || '').trim()).length > HERO_LONG_TITLE_CHARS;
}

export function resolveHeroPrimaryCta(cur, redCount) {
  const curIsRed = Boolean(cur && isRedBlockedWork(cur));
  if (curIsRed) {
    return {
      text: '修复这篇的红灯 →',
      cls: 'btn btn-coral',
      action: 'fix_current',
      isRed: true,
    };
  }
  if (Number(redCount || 0) > 0) {
    return {
      text: '查看全站红灯 →',
      cls: 'btn btn-coral',
      action: 'view_site_red',
      isRed: false,
    };
  }
  return {
    text: '打开素材与预检 →',
    cls: 'btn btn-coral',
    action: 'open_current',
    isRed: false,
  };
}

export const HERO_TILT = { maxX: 7, maxY: 11, ease: 'cubic-bezier(0.2, 0.8, 0.2, 1)', ms: 500, baseY: -6, baseX: 3 };

export function attachHeroCoverTilt(cvNode) {
  if (!cvNode) return;
  const hero = cvNode.closest('.px-hero');
  if (!hero) return;
  const fine = typeof window.matchMedia === 'function' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!fine || reduce) return;

  let rect = null;
  let currentAnim = null;

  const tiltTo = (xDeg, yDeg) => {
    const from = getComputedStyle(cvNode).transform;
    const to = `rotateY(${(HERO_TILT.baseY + yDeg).toFixed(2)}deg) rotateX(${(HERO_TILT.baseX + xDeg).toFixed(2)}deg)`;
    if (currentAnim) currentAnim.cancel();
    currentAnim = cvNode.animate(
      [{ transform: from && from !== 'none' ? from : to }, { transform: to }],
      { duration: HERO_TILT.ms, easing: HERO_TILT.ease, fill: 'both' }
    );
  };

  hero.addEventListener('pointerenter', () => {
    rect = hero.getBoundingClientRect();
  });

  hero.addEventListener('pointermove', (ev) => {
    if (!rect) rect = hero.getBoundingClientRect();
    const nx = Math.max(-0.5, Math.min(0.5, (ev.clientX - rect.left) / rect.width - 0.5));
    const ny = Math.max(-0.5, Math.min(0.5, (ev.clientY - rect.top) / rect.height - 0.5));
    tiltTo(-ny * 2 * HERO_TILT.maxX, nx * 2 * HERO_TILT.maxY);
  });

  const reset = () => {
    rect = null;
    tiltTo(0, 0);
  };

  hero.addEventListener('pointerleave', reset);
  hero.addEventListener('pointercancel', reset);
  hero.addEventListener('pointerdown', () => {
    rect = hero.getBoundingClientRect();
  });
  window.addEventListener('resize', () => {
    rect = null;
  });
}

export function makeHeroEntryBlocks(entries) {
  const [main, ...rest] = entries;
  const mainLen = Array.from(main.text).length;
  const mainCls =
    mainLen > 56
      ? 'px-hero-title is-entry-main is-entry-xlong'
      : mainLen > 40
        ? 'px-hero-title is-entry-main is-entry-long'
        : 'px-hero-title is-entry-main';
  const subCount = rest.length;
  const MAX_SUB_ROWS = 4;
  const kids = [
    el('h2', {
      class: mainCls,
      text: main.text,
      'aria-label': `头条：${main.text}`,
    }),
  ];
  if (subCount >= 2) {
    kids.push(
      el('div', { class: 'px-hero-entry-count' }, [
        el('span', { class: 'px-hero-entry-count-pill', text: `今日 1 头条 · ${subCount} 次条` }),
      ])
    );
  }
  if (subCount > 0) {
    kids.push(
      el(
        'ul',
        { class: 'px-hero-sub-list' },
        rest.slice(0, MAX_SUB_ROWS).map((entry, idx) =>
          el('li', { class: 'px-hero-sub-item' }, [
            el('span', { class: 'px-hero-sub-tag', text: `次条 ${idx + 1}` }),
            el('span', { class: 'px-hero-sub-text', text: entry.text }),
          ])
        )
      )
    );
    if (subCount > MAX_SUB_ROWS) {
      kids.push(el('span', { class: 'px-hero-sub-more', text: `另有 ${subCount - MAX_SUB_ROWS} 篇次条` }));
    }
  }
  return el('div', { class: 'px-hero-entries' }, kids);
}
