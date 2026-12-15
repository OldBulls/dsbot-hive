/**
 * 顶部 Tabbar 与导航胶囊滚动进度控制（通用组件层）
 * - 兼容母版 createTabBar / DEFAULT_TABS（零平台字面量，支持 setProgress(x)）
 * - 融合实例三段式弹性胶囊（ScrollTimeline 优先，不支持时自动降级 rAF）
 */
import { el, SVG_NS, cancelAnimSafe, createPausedTimeline } from './dom.js';

export const DEFAULT_TABS = Object.freeze([
  { id: 'overview', label: '今日作战台', route: '#/overview', icon: 'sun' },
  { id: 'works', label: '内容与把关', route: '#/works', icon: 'layers' },
  { id: 'calendar', label: '发稿排期', route: '#/calendar', icon: 'calendar' },
  { id: 'inspirations', label: '选题弹药库', route: '#/inspirations', icon: 'list' },
  { id: 'qa', label: '问答与线索', route: '#/qa', icon: 'chat' },
  { id: 'ops', label: '通道与运维', route: '#/ops', icon: 'wrench' },
]);

const TABBAR_ICON_PATHS = {
  sun: ['M12 4.5v2.2M12 17.3v2.2M4.5 12h2.2M17.3 12h2.2M6.7 6.7l1.6 1.6M15.7 15.7l1.6 1.6M17.3 6.7l-1.6 1.6M8.3 15.7l-1.6 1.6'],
  layers: ['M12 4l8 4.2-8 4.2-8-4.2L12 4z', 'M4 12.4l8 4.2 8-4.2', 'M4 16.4l8 4.2 8-4.2'],
  calendar: ['M5 6.5h14v13H5z', 'M8 4.2v3.2M16 4.2v3.2', 'M5 10.6h14'],
  list: ['M6.5 7.5h11M6.5 12h11M6.5 16.5h7'],
  chat: ['M4.8 6.2h14.4v10.2H12l-4.6 3.2v-3.2H4.8z'],
  wrench: ['M14.6 5.2a4 4 0 105.2 5.2L13 17.2l-2.2-2.2 4.8-4.8-1-5z', 'M8.2 15.8l-3 3'],
  dot: ['M12 13a1 1 0 100-2 1 1 0 000 2z'],
};

function renderTabbarIcon(name) {
  const paths = TABBAR_ICON_PATHS[name] || TABBAR_ICON_PATHS.dot;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.7');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

function normalizeTabs(tabs) {
  const list = Array.isArray(tabs) && tabs.length > 0 ? tabs : DEFAULT_TABS;
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const id = String(raw?.id || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      label: String(raw.label || id),
      route: String(raw.route || `#/${id}`),
      icon: String(raw.icon || 'dot'),
      badge: Math.max(0, Math.floor(Number(raw.badge) || 0)),
    });
  }
  return out;
}

export function createTabBar({ tabs = DEFAULT_TABS, active = '', onSelect = null, ariaLabel = '主导航' } = {}) {
  let model = normalizeTabs(tabs);
  let activeId = model.some((t) => t.id === active) ? active : model[0]?.id || '';
  const badgeNodes = new Map();
  const tabNodes = new Map();
  let progressVal = 0;

  const wrap = el('div', { class: 'tabbar-wrap' });
  const nav = el('nav', { class: 'tabbar', attrs: { role: 'tablist', 'aria-label': ariaLabel } });
  wrap.appendChild(nav);

  const updateEdges = () => {
    const max = Math.max(0, nav.scrollWidth - nav.clientWidth);
    wrap.classList.toggle('has-left', nav.scrollLeft > 2 && max > 2);
    wrap.classList.toggle('has-right', nav.scrollLeft < max - 2 && max > 2);
  };

  const centerActive = (smooth = true) => {
    const node = tabNodes.get(activeId);
    if (!node) return;
    const max = Math.max(0, nav.scrollWidth - nav.clientWidth);
    if (max <= 2) {
      updateEdges();
      return;
    }
    const target = node.offsetLeft + node.offsetWidth / 2 - nav.clientWidth / 2;
    const minVisible = node.offsetLeft + node.offsetWidth - nav.clientWidth + 16;
    const maxVisible = node.offsetLeft - 16;
    const lo = Math.min(minVisible, maxVisible);
    const hi = Math.max(minVisible, maxVisible);
    const left = Math.max(0, Math.min(max, Math.max(lo, Math.min(hi, target))));
    nav.scrollTo({ left, behavior: smooth ? 'smooth' : 'auto' });
    updateEdges();
  };

  const setActive = (id, { notify = false, smooth = true } = {}) => {
    if (!tabNodes.has(id)) return;
    activeId = id;
    const idx = model.findIndex((t) => t.id === id);
    if (idx >= 0) progressVal = idx;
    for (const [tabId, node] of tabNodes) {
      const on = tabId === id;
      node.classList.toggle('is-active', on);
      node.setAttribute('aria-selected', on ? 'true' : 'false');
      node.tabIndex = on ? 0 : -1;
    }
    centerActive(smooth);
    if (notify && typeof onSelect === 'function') {
      const tab = model.find((t) => t.id === id);
      if (tab) onSelect(tab);
    }
  };

  const setProgress = (x) => {
    const maxIdx = Math.max(0, model.length - 1);
    progressVal = Math.max(0, Math.min(maxIdx, Number(x) || 0));
    const nearest = model[Math.round(progressVal)];
    if (nearest && nearest.id !== activeId) {
      setActive(nearest.id, { notify: false, smooth: false });
    }
    updateStickyIndicator(progressVal, { syncNavScroll: true });
  };

  const setBadge = (id, count) => {
    const badge = badgeNodes.get(id);
    if (!badge) return;
    const n = Math.max(0, Math.floor(Number(count) || 0));
    badge.textContent = n > 0 ? String(n > 99 ? '99+' : n) : '';
    badge.classList.toggle('is-empty', n <= 0);
    const tabNode = tabNodes.get(id);
    if (tabNode) tabNode.classList.toggle('has-badge', n > 0);
  };

  const render = () => {
    nav.replaceChildren();
    tabNodes.clear();
    badgeNodes.clear();
    for (const tab of model) {
      const btn = el('button', { class: 'tabbar-tab', type: 'button', attrs: { role: 'tab' } });
      btn.dataset.route = tab.route;
      btn.dataset.tabId = tab.id;
      btn.appendChild(el('span', { class: 'tabbar-icon' }, [renderTabbarIcon(tab.icon)]));
      btn.appendChild(el('span', { class: 'tabbar-label', text: tab.label }));
      const badge = el('span', { class: 'tabbar-badge', attrs: { 'aria-hidden': 'true' } });
      if (tab.badge > 0) {
        badge.textContent = tab.badge > 99 ? '99+' : String(tab.badge);
        btn.classList.add('has-badge');
      } else {
        badge.classList.add('is-empty');
      }
      btn.appendChild(badge);
      badgeNodes.set(tab.id, badge);
      tabNodes.set(tab.id, btn);
      btn.addEventListener('click', () => setActive(tab.id, { notify: true }));
      btn.addEventListener('keydown', (ev) => {
        const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
        if (!keys.includes(ev.key)) return;
        ev.preventDefault();
        const idx = model.findIndex((t) => t.id === tab.id);
        let next = idx;
        if (ev.key === 'ArrowLeft') next = (idx - 1 + model.length) % model.length;
        if (ev.key === 'ArrowRight') next = (idx + 1) % model.length;
        if (ev.key === 'Home') next = 0;
        if (ev.key === 'End') next = model.length - 1;
        const target = model[next];
        setActive(target.id, { notify: true });
        tabNodes.get(target.id)?.focus();
      });
      nav.appendChild(btn);
    }
    nav.addEventListener('scroll', updateEdges, { passive: true });
    setActive(activeId, { smooth: false });
  };

  const setTabs = (nextTabs, nextActive = '') => {
    model = normalizeTabs(nextTabs);
    if (nextActive && model.some((t) => t.id === nextActive)) activeId = nextActive;
    else if (!model.some((t) => t.id === activeId)) activeId = model[0]?.id || '';
    render();
  };

  render();
  if (typeof window !== 'undefined') {
    window.addEventListener('resize', () => centerActive(false), { passive: true });
  }

  return {
    element: wrap,
    get active() {
      return activeId;
    },
    get progress() {
      return progressVal;
    },
    get tabs() {
      return model.map((t) => ({ ...t }));
    },
    setActive,
    setProgress,
    setTabs,
    setBadge,
    centerActive,
  };
}

// =========================================================================
// 导航栏三段式弹性进度胶囊（ScrollTimeline 增强 + rAF 降级）
// =========================================================================

export const NAV_CAP_D = 36;
export const NAV_CAP_R = 18;
export const NAV_BODY_BASE_W = 64;
export const NAV_FOLLOW_DURATION_MS = 270;

export const navIndicatorState = {
  routes: ['overview', 'works', 'calendar', 'inspirations', 'ops'],
  active: false,
  indicatorAnims: [],
  tabAnims: [],
  navTargetScrolls: [],
  navCenters: [],
  navEdges: [],
  usesScrollTimeline: false,
  navScrollRaf: 0,
  navScrollTarget: null,
  lastSnappedNavIdx: -1,
  lastProgress: 0,
};

export function setNavIndicatorRoutes(routes) {
  if (Array.isArray(routes) && routes.length > 0) {
    navIndicatorState.routes = routes.slice();
  }
}

export function setNavIndicatorActive(isActive) {
  navIndicatorState.active = Boolean(isActive);
}

export function clampNum(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

export function createScrollBoundAnim(elNode, keyframes, scrollTimeline, durationMs = 4000) {
  if (scrollTimeline && typeof KeyframeEffect === 'function' && typeof Animation === 'function') {
    const eff = new KeyframeEffect(elNode, keyframes, { duration: 1000, fill: 'both' });
    const anim = new Animation(eff, scrollTimeline);
    anim.play();
    return anim;
  }
  return createPausedTimeline(elNode, keyframes, durationMs);
}

export function getNavPureLabel(link) {
  if (!link) return '';
  if (link.dataset.label) return link.dataset.label;
  const clone = link.cloneNode(true);
  clone.querySelectorAll('.nav-badge-count, .nav-lbl-on').forEach((n) => n.remove());
  const label = (clone.textContent || '').trim();
  link.dataset.label = label;
  return label;
}

export function syncNavScrollFade() {
  const nav = document.getElementById('main-nav');
  const wrap = document.getElementById('main-nav-wrap');
  if (!nav || !wrap) return;
  const maxScroll = Math.max(0, nav.scrollWidth - nav.clientWidth);
  wrap.classList.toggle('has-left', nav.scrollLeft > 4);
  wrap.classList.toggle('has-right', maxScroll > 4 && nav.scrollLeft < maxScroll - 4);
}

export function calcNavTargetScrollLeft(nav, idx, routeList = navIndicatorState.routes) {
  if (!nav) return 0;
  const maxScroll = Math.max(0, nav.scrollWidth - nav.clientWidth);
  if (maxScroll <= 2) return 0;
  const link = nav.querySelector(`a[data-route="${routeList[idx]}"]`);
  if (!link) return Math.max(0, Math.min(maxScroll, (idx / Math.max(1, routeList.length - 1)) * maxScroll));
  const centerTarget = link.offsetLeft + link.offsetWidth / 2 - nav.clientWidth / 2;
  const minVisible = Math.max(0, link.offsetLeft + link.offsetWidth - nav.clientWidth + 24);
  const maxVisible = Math.max(0, Math.min(maxScroll, link.offsetLeft - 24));
  const lo = Math.min(minVisible, maxVisible);
  const hi = Math.max(minVisible, maxVisible);
  return Math.max(0, Math.min(maxScroll, Math.max(lo, Math.min(hi, centerTarget))));
}

export function ensureNavIndicatorParts(indicator) {
  let capLeft = indicator.querySelector('.nav-cap-left');
  let capBody = indicator.querySelector('.nav-cap-body');
  let capRight = indicator.querySelector('.nav-cap-right');
  if (!capLeft || !capBody || !capRight) {
    capLeft = el('span', { class: 'nav-cap-left' });
    capBody = el('span', { class: 'nav-cap-body' });
    capRight = el('span', { class: 'nav-cap-right' });
    indicator.replaceChildren(capLeft, capBody, capRight);
  }
  return { capLeft, capBody, capRight };
}

export function ensureNavDualLabels(nav, routes = navIndicatorState.routes) {
  if (!nav) return;
  for (const r of routes) {
    const link = nav.querySelector(`a[data-route="${r}"]`);
    if (!link) continue;
    const label = getNavPureLabel(link);
    const existingBadge = link.querySelector('.nav-badge-count');
    let baseSpan = link.querySelector('.nav-lbl-base');
    let onSpan = link.querySelector('.nav-lbl-on');
    if (baseSpan && onSpan) {
      if (baseSpan.textContent !== label) baseSpan.textContent = label;
      if (onSpan.textContent !== label) onSpan.textContent = label;
      continue;
    }
    baseSpan = el('span', { class: 'nav-lbl-base', text: label });
    onSpan = el('span', { class: 'nav-lbl-on', 'aria-hidden': 'true', text: label });
    const children = [baseSpan, onSpan];
    if (existingBadge) children.push(existingBadge);
    link.replaceChildren(...children);
  }
}

export function cancelNavScrollAnim() {
  if (navIndicatorState.navScrollRaf) {
    cancelAnimationFrame(navIndicatorState.navScrollRaf);
    navIndicatorState.navScrollRaf = 0;
  }
  navIndicatorState.navScrollTarget = null;
}

export function animateNavScrollTo(nav, targetSL, durationMs = NAV_FOLLOW_DURATION_MS) {
  const maxScroll = Math.max(0, nav.scrollWidth - nav.clientWidth);
  const clampedTarget = clampNum(targetSL, 0, maxScroll);
  if (
    navIndicatorState.navScrollRaf &&
    navIndicatorState.navScrollTarget !== null &&
    Math.abs(navIndicatorState.navScrollTarget - clampedTarget) <= 1
  ) {
    return;
  }
  cancelNavScrollAnim();
  const startLeft = nav.scrollLeft;
  const dist = clampedTarget - startLeft;
  if (Math.abs(dist) <= 1.5 || durationMs <= 0) {
    nav.scrollLeft = clampedTarget;
    syncNavScrollFade();
    return;
  }
  const startTs = performance.now();
  navIndicatorState.navScrollTarget = clampedTarget;

  const step = (now) => {
    if (!navIndicatorState.active || navIndicatorState.navScrollTarget !== clampedTarget) {
      navIndicatorState.navScrollRaf = 0;
      return;
    }
    const rawT = clampNum((now - startTs) / durationMs, 0, 1);
    const eased = 1 - Math.pow(1 - rawT, 3);
    nav.scrollLeft = startLeft + dist * eased;
    if (rawT < 1) {
      navIndicatorState.navScrollRaf = requestAnimationFrame(step);
      return;
    }
    navIndicatorState.navScrollRaf = 0;
    navIndicatorState.navScrollTarget = null;
    nav.scrollLeft = clampedTarget;
    syncNavScrollFade();
  };

  navIndicatorState.navScrollRaf = requestAnimationFrame(step);
}

export function clearNavTimelines() {
  cancelNavScrollAnim();
  for (const a of navIndicatorState.indicatorAnims) cancelAnimSafe(a);
  navIndicatorState.indicatorAnims = [];
  for (const a of navIndicatorState.tabAnims) cancelAnimSafe(a);
  navIndicatorState.tabAnims = [];
  navIndicatorState.navTargetScrolls = [];
  navIndicatorState.navCenters = [];
  navIndicatorState.navEdges = [];
  navIndicatorState.usesScrollTimeline = false;
  navIndicatorState.lastSnappedNavIdx = -1;
}

export function centerNavTabIfNeeded(idx, { smooth = true, force = false } = {}) {
  const nav = document.getElementById('main-nav');
  if (!nav || !navIndicatorState.active) return;
  if (nav.scrollWidth <= nav.clientWidth + 2) return;
  const edge = navIndicatorState.navEdges[idx];
  const targetSL = navIndicatorState.navTargetScrolls[idx];
  if (!edge || typeof targetSL !== 'number') return;

  if (!force) {
    const pad = 24;
    const visLeft = nav.scrollLeft + pad;
    const visRight = nav.scrollLeft + nav.clientWidth - pad;
    if (edge.left >= visLeft && edge.right <= visRight) {
      return;
    }
  }
  if (smooth) {
    animateNavScrollTo(nav, targetSL, NAV_FOLLOW_DURATION_MS);
  } else {
    cancelNavScrollAnim();
    nav.scrollLeft = targetSL;
    syncNavScrollFade();
  }
}

export function rebuildNavTimelines(routes = navIndicatorState.routes) {
  const nav = document.getElementById('main-nav');
  const indicator = document.getElementById('nav-indicator');
  const viewRoot = document.getElementById('view-root');
  if (!nav || !indicator || !viewRoot || !navIndicatorState.active) return false;

  setNavIndicatorRoutes(routes);
  ensureNavDualLabels(nav, routes);
  const { capLeft, capBody, capRight } = ensureNavIndicatorParts(indicator);

  const links = routes.map((r) => nav.querySelector(`a[data-route="${r}"]`));
  if (links.some((l) => !l || l.offsetWidth <= 0)) return false;

  clearNavTimelines();

  const centers = links.map((l) => l.offsetLeft + l.offsetWidth / 2);
  const edges = links.map((l) => ({
    left: l.offsetLeft,
    right: l.offsetLeft + l.offsetWidth,
    width: Math.max(1, l.offsetWidth),
  }));
  const maxIdx = Math.max(1, routes.length - 1);
  const navTimelineMs = maxIdx * 1000;

  const capPoints = [];
  const leftFrames = [];
  const bodyFrames = [];
  const rightFrames = [];
  const pushBarFrame = (offset, leftPx, rightPx) => {
    const w = Math.max(NAV_CAP_D, rightPx - leftPx);
    const bodyW = Math.max(0, w - NAV_CAP_D);
    const bodyScaleX = bodyW / NAV_BODY_BASE_W;
    const normOffset = Number(offset.toFixed(6));
    capPoints.push({ offset: normOffset, left: leftPx, right: leftPx + w });
    leftFrames.push({
      offset: normOffset,
      transform: `translate3d(${leftPx.toFixed(2)}px, 0, 0)`,
      easing: 'linear',
    });
    bodyFrames.push({
      offset: normOffset,
      transform: `translate3d(${(leftPx + NAV_CAP_R).toFixed(2)}px, 0, 0) scaleX(${bodyScaleX.toFixed(5)})`,
      easing: 'linear',
    });
    rightFrames.push({
      offset: normOffset,
      transform: `translate3d(${(leftPx + w - NAV_CAP_D).toFixed(2)}px, 0, 0)`,
      easing: 'linear',
    });
  };

  for (let k = 0; k < routes.length - 1; k += 1) {
    const l0 = edges[k].left;
    const r0 = edges[k].right;
    const l1 = edges[k + 1].left;
    const r1 = edges[k + 1].right;
    const dL = l1 - l0;
    const dR = r1 - r0;
    pushBarFrame(k / maxIdx, l0, r0);
    pushBarFrame((k + 0.2) / maxIdx, l0 + 0.12 * dL, r0 + 0.3 * dR);
    pushBarFrame((k + 0.5) / maxIdx, l0 + 0.37 * dL, r0 + 0.63 * dR);
    pushBarFrame((k + 0.8) / maxIdx, l0 + 0.7 * dL, r0 + 0.88 * dR);
  }
  pushBarFrame(1, edges[routes.length - 1].left, edges[routes.length - 1].right);

  let scrollTimeline = null;
  if (typeof ScrollTimeline === 'function') {
    try {
      scrollTimeline = new ScrollTimeline({ source: viewRoot, axis: 'inline' });
    } catch {
      scrollTimeline = null;
    }
  }
  navIndicatorState.usesScrollTimeline = Boolean(scrollTimeline);

  const aLeft = createScrollBoundAnim(capLeft, leftFrames, scrollTimeline, navTimelineMs);
  const aBody = createScrollBoundAnim(capBody, bodyFrames, scrollTimeline, navTimelineMs);
  const aRight = createScrollBoundAnim(capRight, rightFrames, scrollTimeline, navTimelineMs);
  navIndicatorState.indicatorAnims = [aLeft, aBody, aRight].filter(Boolean);

  const dualAnims = [];
  for (let idx = 0; idx < links.length; idx += 1) {
    const link = links[idx];
    const baseSpan = link.querySelector('.nav-lbl-base');
    const onSpan = link.querySelector('.nav-lbl-on');
    if (!baseSpan || !onSpan) continue;
    const e = edges[idx];
    const baseFrames = [];
    const onFrames = [];
    for (const pt of capPoints) {
      const overlapPx = Math.max(0, Math.min(pt.right, e.right) - Math.max(pt.left, e.left));
      const ratio = clampNum(overlapPx / e.width, 0, 1);
      const onOp = ratio >= 0.84 ? 1 : ratio <= 0.52 ? 0 : Number(((ratio - 0.52) / 0.32).toFixed(3));
      const baseOp = Number((1 - onOp).toFixed(3));
      baseFrames.push({ offset: pt.offset, opacity: baseOp, easing: 'linear' });
      onFrames.push({ offset: pt.offset, opacity: onOp, easing: 'linear' });
    }
    const aBase = createScrollBoundAnim(baseSpan, baseFrames, scrollTimeline, navTimelineMs);
    const aOn = createScrollBoundAnim(onSpan, onFrames, scrollTimeline, navTimelineMs);
    if (aBase) dualAnims.push(aBase);
    if (aOn) dualAnims.push(aOn);
  }
  navIndicatorState.tabAnims = dualAnims;

  navIndicatorState.navCenters = centers;
  navIndicatorState.navEdges = edges;
  navIndicatorState.navTargetScrolls = links.map((_, idx) => calcNavTargetScrollLeft(nav, idx, routes));
  return navIndicatorState.indicatorAnims.length === 3;
}

export function updateStickyIndicator(progress, { syncNavScroll = true } = {}) {
  const nav = document.getElementById('main-nav');
  if (!nav || !navIndicatorState.active) return;

  if (navIndicatorState.indicatorAnims.length < 3 && !rebuildNavTimelines()) return;

  const maxIdx = Math.max(0, navIndicatorState.routes.length - 1);
  const p = clampNum(Number(progress || 0), 0, maxIdx);
  navIndicatorState.lastProgress = p;

  if (navIndicatorState.usesScrollTimeline) {
    return;
  }

  const timeMs = p * 1000;
  for (let k = 0; k < navIndicatorState.indicatorAnims.length; k += 1) {
    const ia = navIndicatorState.indicatorAnims[k];
    if (ia) ia.currentTime = timeMs;
  }
  for (let k = 0; k < navIndicatorState.tabAnims.length; k += 1) {
    const ta = navIndicatorState.tabAnims[k];
    if (ta) ta.currentTime = timeMs;
  }

  if (syncNavScroll && navIndicatorState.navTargetScrolls.length === navIndicatorState.routes.length) {
    const i0 = Math.floor(p);
    const i1 = Math.min(maxIdx, i0 + 1);
    const t = p - i0;
    const s0 = navIndicatorState.navTargetScrolls[i0];
    const s1 = navIndicatorState.navTargetScrolls[i1];
    nav.scrollLeft = s0 + (s1 - s0) * t;
  }
}
