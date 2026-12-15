/**
 * 手机端通用 N 屏横向分页器（通用组件层）
 * - 支持任意 N 屏路由（默认 5 屏：overview / works / calendar / inspirations / ops）
 * - 内置下拉刷新（WAAPI，零内联样式）、scroll-snap 吸附、空闲预渲染与桌面端卸载清理
 */
import { el, cancelAnimSafe, applyPersistentKeyframes } from './dom.js';
import { makeEmpty } from './states.js';
import { scrollAnchorIntoView } from './pager.js';
import { navIndicatorState, setNavIndicatorRoutes, setNavIndicatorActive, clampNum, cancelNavScrollAnim, clearNavTimelines, centerNavTabIfNeeded, rebuildNavTimelines, updateStickyIndicator, syncNavScrollFade } from './tabbar.js';

export const pagerState = {
  routes: ['overview', 'works', 'calendar', 'inspirations', 'ops'],
  active: false,
  panes: new Map(),
  scrollBound: false,
  navTouchBound: false,
  scrollRaf: 0,
  settleTimer: null,
  prerenderTimers: [],
  touchActive: false,
  programmaticTargetIdx: null,
  programmaticTimer: null,
  jumpRaf: 0,
  jumpReleaseRaf: 0,
};

const pagerHooks = {
  isAuthenticated: () => false,
  getActiveRoute: () => 'overview',
  setActiveRoute: () => {},
  getTopicTab: () => 'inspirations',
  parseHash: () => ({ route: 'overview', query: new URLSearchParams(), anchor: '' }),
  renderViewIntoFragment: async () => null,
  onLeaveRoute: () => {},
  onResumeRoute: () => {},
  onUnauthorized: () => {},
  onRouteRenderFailed: () => {},
  syncMobileTabbar: () => {},
  pollDataVersion: async () => false,
  refreshFaults: async () => {},
};

export function configureRoutePager(hooks = {}) {
  Object.assign(pagerHooks, hooks);
  if (Array.isArray(hooks.routes) && hooks.routes.length > 0) {
    pagerState.routes = hooks.routes.slice();
    setNavIndicatorRoutes(pagerState.routes);
  }
}

export function isMobilePagerViewport() {
  return Boolean(pagerHooks.isAuthenticated() && window.innerWidth <= 679);
}

export async function renderPane(route, { query = new URLSearchParams(), anchor = '', preserveScroll = true, scrollToList = null } = {}) {
  const entry = pagerState.panes.get(route);
  if (!entry) return;
  const mySeq = ++entry.seq;
  const isStale = () => mySeq !== entry.seq || !pagerState.active;
  const savedTop = preserveScroll ? entry.pane.scrollTop : 0;
  try {
    const frag = document.createDocumentFragment();
    const activeTopicTab = route === 'inspirations' ? pagerHooks.getTopicTab() || 'inspirations' : null;
    const commitHook = await pagerHooks.renderViewIntoFragment(route, frag, { query, anchor, isStale, activeTopicTab });
    if (isStale()) return;
    if (typeof commitHook === 'function') commitHook();
    entry.inner.replaceChildren(frag);
    entry.loaded = true;
    if (route === 'inspirations') entry.topicTab = activeTopicTab;
    if (scrollToList) {
      scrollAnchorIntoView(scrollToList);
    } else if (preserveScroll) {
      entry.pane.scrollTop = savedTop;
    } else {
      entry.pane.scrollTop = 0;
    }
  } catch (err) {
    if (err && err.status === 401) {
      pagerHooks.onUnauthorized();
      return;
    }
    if (isStale()) return;
    pagerHooks.onRouteRenderFailed(route);
    entry.inner.replaceChildren(
      el('div', { class: 'panel' }, makeEmpty('页面读取失败', err?.message || '请下拉刷新重试'))
    );
  }
}

export function attachPullToRefresh(route, entry) {
  const { pane, ptrBar, ptrText } = entry;
  let armed = false;
  let pulling = false;
  let startX = 0;
  let startY = 0;
  let pullH = 0;

  const setPtrVisual = (h, op) => {
    entry.ptrAnim = applyPersistentKeyframes(ptrBar, entry.ptrAnim, {
      height: `${Math.max(0, h).toFixed(1)}px`,
      opacity: String(clampNum(op, 0, 1).toFixed(2)),
    });
  };

  const resetPtrVisual = () => {
    cancelAnimSafe(entry.ptrAnim);
    entry.ptrAnim = null;
  };

  pane.addEventListener(
    'touchstart',
    (e) => {
      if (!pagerState.active || entry.refreshing) return;
      if (e.touches.length !== 1) return;
      if (document.querySelector('dialog[open]')) return;
      if (pane.scrollTop > 0) return;
      const target = e.target;
      if (target instanceof Element && target.closest('input, textarea, select')) return;
      const t = e.touches[0];
      armed = true;
      pulling = false;
      startX = t.clientX;
      startY = t.clientY;
      pullH = 0;
    },
    { passive: true }
  );

  pane.addEventListener(
    'touchmove',
    (e) => {
      if (!armed || entry.refreshing) return;
      if (e.touches.length !== 1) {
        armed = false;
        pulling = false;
        resetPtrVisual();
        return;
      }
      const t = e.touches[0];
      const dx = t.clientX - startX;
      const dy = t.clientY - startY;
      if (!pulling) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        if (dy <= 10 || dy <= Math.abs(dx) * 1.5 || pane.scrollTop > 0) {
          armed = false;
          return;
        }
        pulling = true;
      }
      if (e.cancelable) e.preventDefault();
      pullH = Math.min(72, Math.max(0, dy * 0.52));
      setPtrVisual(pullH, pullH / 44);
      ptrText.textContent = pullH >= 50 ? '松手立即刷新' : '下拉刷新';
    },
    { passive: false }
  );

  const finishPull = async (isCancel) => {
    if (!armed && !pulling) return;
    const wasPulling = pulling;
    const finalH = pullH;
    armed = false;
    pulling = false;
    pullH = 0;
    if (!wasPulling) return;

    if (!isCancel && finalH >= 50) {
      entry.refreshing = true;
      resetPtrVisual();
      ptrBar.classList.remove('is-done');
      ptrBar.classList.add('is-refreshing');
      ptrText.textContent = '刷新中…';
      try {
        const reloading = await pagerHooks.pollDataVersion({ fromPull: true });
        if (reloading) return;
        await Promise.all([renderPane(route, { preserveScroll: true }), pagerHooks.refreshFaults({ force: true })]);
      } finally {
        ptrBar.classList.remove('is-refreshing');
        ptrBar.classList.add('is-done');
        ptrText.textContent = '已更新至最新';
        setTimeout(() => {
          ptrBar.classList.remove('is-done');
          ptrText.textContent = '下拉刷新';
          entry.refreshing = false;
        }, 650);
      }
      return;
    }

    resetPtrVisual();
    ptrText.textContent = '下拉刷新';
  };

  pane.addEventListener('touchend', () => finishPull(false), { passive: true });
  pane.addEventListener('touchcancel', () => finishPull(true), { passive: true });
}

export function commitPagerSettle() {
  if (!pagerState.active || pagerState.touchActive) return;
  const viewRoot = document.getElementById('view-root');
  if (!viewRoot || viewRoot.clientWidth <= 0) return;
  const vw = Math.max(1, viewRoot.clientWidth);
  const maxIdx = Math.max(0, pagerState.routes.length - 1);
  const rawProgress = clampNum(viewRoot.scrollLeft / vw, 0, maxIdx);

  if (pagerState.programmaticTargetIdx !== null) {
    if (Math.abs(rawProgress - pagerState.programmaticTargetIdx) > 0.08) {
      updateStickyIndicator(rawProgress, { syncNavScroll: true });
      return;
    }
    clearTimeout(pagerState.programmaticTimer);
    pagerState.programmaticTargetIdx = null;
    viewRoot.classList.remove('is-jumping');
  }

  const settledIdx = clampNum(Math.round(rawProgress), 0, maxIdx);
  const targetRoute = pagerState.routes[settledIdx];
  navIndicatorState.lastSnappedNavIdx = settledIdx;
  if (navIndicatorState.usesScrollTimeline) {
    centerNavTabIfNeeded(settledIdx, { smooth: true });
  } else {
    const nav = document.getElementById('main-nav');
    if (nav) {
      for (const a of nav.querySelectorAll('a[data-route]')) {
        a.classList.toggle('on', a.getAttribute('data-route') === targetRoute);
      }
    }
    if (Math.abs(rawProgress - settledIdx) < 0.06) {
      updateStickyIndicator(settledIdx, { syncNavScroll: true });
    } else {
      updateStickyIndicator(rawProgress, { syncNavScroll: true });
    }
    syncNavScrollFade();
  }
  const cur = pagerHooks.parseHash();
  const curRoute = cur.route === 'system' ? 'ops' : cur.route;
  if (curRoute !== targetRoute) {
    pagerHooks.onLeaveRoute(curRoute);
    pagerHooks.setActiveRoute(targetRoute);
    history.replaceState(null, '', `#/${targetRoute}`);
  }
  pagerHooks.syncMobileTabbar(targetRoute);
  const entry = pagerState.panes.get(targetRoute);
  const needTopicSync = targetRoute === 'inspirations' && entry && entry.topicTab !== (pagerHooks.getTopicTab() || 'inspirations');
  if (entry && (!entry.loaded || needTopicSync)) {
    renderPane(targetRoute, {
      query: curRoute === targetRoute ? cur.query : new URLSearchParams(),
      anchor: curRoute === targetRoute ? cur.anchor : '',
      preserveScroll: !needTopicSync,
    });
  } else {
    pagerHooks.onResumeRoute(targetRoute);
  }
}

export function schedulePagerSettle() {
  clearTimeout(pagerState.settleTimer);
  pagerState.settleTimer = setTimeout(commitPagerSettle, 110);
}

export function handlePagerScroll() {
  if (!pagerState.active || pagerState.jumpRaf || pagerState.jumpReleaseRaf) return;
  const viewRoot = document.getElementById('view-root');
  if (!viewRoot || viewRoot.clientWidth <= 0) return;
  const maxIdx = Math.max(0, pagerState.routes.length - 1);

  if (navIndicatorState.usesScrollTimeline) {
    const vw = Math.max(1, viewRoot.clientWidth);
    const nearestIdx = clampNum(Math.round(viewRoot.scrollLeft / vw), 0, maxIdx);
    if (nearestIdx !== navIndicatorState.lastSnappedNavIdx) {
      navIndicatorState.lastSnappedNavIdx = nearestIdx;
      centerNavTabIfNeeded(nearestIdx, { smooth: true });
    }
    syncNavScrollFade();
  } else if (!pagerState.scrollRaf) {
    pagerState.scrollRaf = requestAnimationFrame(() => {
      pagerState.scrollRaf = 0;
      if (!pagerState.active || pagerState.jumpRaf) return;
      const vw = Math.max(1, viewRoot.clientWidth);
      const progress = clampNum(viewRoot.scrollLeft / vw, 0, maxIdx);
      updateStickyIndicator(progress, { syncNavScroll: true });
    });
  }

  if (!pagerState.touchActive) {
    schedulePagerSettle();
  }
}

export function cancelPagerJump() {
  if (pagerState.jumpRaf) {
    cancelAnimationFrame(pagerState.jumpRaf);
    pagerState.jumpRaf = 0;
  }
  if (pagerState.jumpReleaseRaf) {
    cancelAnimationFrame(pagerState.jumpReleaseRaf);
    pagerState.jumpReleaseRaf = 0;
  }
  clearTimeout(pagerState.programmaticTimer);
  pagerState.programmaticTargetIdx = null;
  const viewRoot = document.getElementById('view-root');
  if (viewRoot) viewRoot.classList.remove('is-jumping');
}

export function jumpPagerToIdx(idx) {
  const viewRoot = document.getElementById('view-root');
  const mainNav = document.getElementById('main-nav');
  if (!viewRoot || viewRoot.clientWidth <= 0 || !pagerState.active) return;
  if (idx < 0 || idx >= pagerState.routes.length) return;

  cancelPagerJump();
  clearTimeout(pagerState.settleTimer);

  const targetRoute = pagerState.routes[idx];
  const prevRoute = pagerHooks.getActiveRoute();
  if (prevRoute && prevRoute !== targetRoute) {
    pagerHooks.onLeaveRoute(prevRoute);
  }
  pagerHooks.setActiveRoute(targetRoute);
  const entry = pagerState.panes.get(targetRoute);
  const needTopicSync = targetRoute === 'inspirations' && entry && entry.topicTab !== (pagerHooks.getTopicTab() || 'inspirations');
  if (entry && (!entry.loaded || needTopicSync)) {
    renderPane(targetRoute, { preserveScroll: !needTopicSync });
  } else {
    pagerHooks.onResumeRoute(targetRoute);
  }
  if (mainNav) {
    for (const a of mainNav.querySelectorAll('a[data-route]')) {
      a.classList.toggle('on', a.getAttribute('data-route') === targetRoute);
    }
  }
  pagerHooks.syncMobileTabbar(targetRoute);
  history.replaceState(null, '', `#/${targetRoute}`);

  const vw = viewRoot.clientWidth;
  const startLeft = viewRoot.scrollLeft;
  const targetLeft = idx * vw;
  const dist = targetLeft - startLeft;

  if (Math.abs(dist) <= 1) {
    viewRoot.scrollLeft = targetLeft;
    updateStickyIndicator(idx, { syncNavScroll: true });
    commitPagerSettle();
    return;
  }

  const pageDelta = Math.abs(dist) / Math.max(1, vw);
  const duration = pageDelta <= 1.25 ? 260 : 320;
  const startTs = performance.now();

  pagerState.programmaticTargetIdx = idx;
  navIndicatorState.lastSnappedNavIdx = idx;
  if (navIndicatorState.usesScrollTimeline) {
    centerNavTabIfNeeded(idx, { smooth: true });
  }
  viewRoot.classList.add('is-jumping');

  const step = (now) => {
    if (!pagerState.active || pagerState.programmaticTargetIdx !== idx) {
      pagerState.jumpRaf = 0;
      return;
    }
    const elapsed = now - startTs;
    const rawT = clampNum(elapsed / duration, 0, 1);
    const eased = 1 - Math.pow(1 - rawT, 3);
    const curVw = Math.max(1, viewRoot.clientWidth);
    const curTarget = idx * curVw;

    if (rawT < 1) {
      const nextLeft = startLeft + (curTarget - startLeft) * eased;
      viewRoot.scrollLeft = nextLeft;
      updateStickyIndicator(nextLeft / curVw, { syncNavScroll: true });
      pagerState.jumpRaf = requestAnimationFrame(step);
      return;
    }

    pagerState.jumpRaf = 0;
    viewRoot.scrollLeft = curTarget;
    updateStickyIndicator(idx, { syncNavScroll: true });
    pagerState.jumpReleaseRaf = requestAnimationFrame(() => {
      pagerState.jumpReleaseRaf = 0;
      if (!pagerState.active || pagerState.programmaticTargetIdx !== idx) return;
      viewRoot.scrollLeft = idx * Math.max(1, viewRoot.clientWidth);
      pagerState.programmaticTargetIdx = null;
      viewRoot.classList.remove('is-jumping');
      commitPagerSettle();
    });
  };

  pagerState.jumpRaf = requestAnimationFrame(step);
}

export function scheduleIdlePrerender(activeRoute) {
  for (const t of pagerState.prerenderTimers) clearTimeout(t);
  pagerState.prerenderTimers = [];
  let delay = 50;
  for (const r of pagerState.routes) {
    if (r === activeRoute) continue;
    const entry = pagerState.panes.get(r);
    if (entry && !entry.loaded) {
      const tid = setTimeout(() => {
        if (!pagerState.active) return;
        const cur = pagerState.panes.get(r);
        if (cur && !cur.loaded) {
          renderPane(r, { preserveScroll: true });
        }
      }, delay);
      pagerState.prerenderTimers.push(tid);
      delay += 55;
    }
  }
}

export function teardownPagerMode() {
  for (const t of pagerState.prerenderTimers) clearTimeout(t);
  pagerState.prerenderTimers = [];
  clearTimeout(pagerState.settleTimer);
  cancelPagerJump();
  pagerState.touchActive = false;
  if (pagerState.scrollRaf) {
    cancelAnimationFrame(pagerState.scrollRaf);
    pagerState.scrollRaf = 0;
  }
  clearNavTimelines();
  for (const entry of pagerState.panes.values()) {
    cancelAnimSafe(entry.ptrAnim);
  }
  pagerState.panes.clear();
  pagerState.active = false;
  setNavIndicatorActive(false);

  const appShell = document.getElementById('app');
  const viewRoot = document.getElementById('view-root');
  const mainNav = document.getElementById('main-nav');
  if (appShell) appShell.classList.remove('is-pager');
  if (viewRoot) viewRoot.classList.remove('is-jumping');
  if (mainNav) mainNav.classList.remove('has-indicator');
}

export function ensurePagerInitialized(activeRoute) {
  const appShell = document.getElementById('app');
  const viewRoot = document.getElementById('view-root');
  const mainNav = document.getElementById('main-nav');
  if (!appShell || !viewRoot || !mainNav) return false;

  if (pagerState.active && pagerState.panes.size === pagerState.routes.length) {
    return true;
  }

  pagerState.active = true;
  setNavIndicatorActive(true);
  setNavIndicatorRoutes(pagerState.routes);
  appShell.classList.add('is-pager');
  mainNav.classList.add('has-indicator');
  pagerState.panes.clear();

  const frag = document.createDocumentFragment();
  for (const r of pagerState.routes) {
    const ptrText = el('span', { class: 'ptr-text', text: '下拉刷新' });
    const ptrBar = el('div', { class: 'ptr-bar', 'aria-live': 'polite' }, [
      el('span', { class: 'ptr-dot', 'aria-hidden': 'true' }),
      ptrText,
    ]);
    const inner = el('div', { class: 'pager-pane-inner' });
    const pane = el('section', { class: 'pager-pane', 'data-route': r }, [ptrBar, inner]);
    const entry = {
      pane,
      ptrBar,
      ptrText,
      inner,
      loaded: false,
      topicTab: null,
      seq: 0,
      ptrAnim: null,
      refreshing: false,
    };
    attachPullToRefresh(r, entry);
    pagerState.panes.set(r, entry);
    frag.appendChild(pane);
  }
  viewRoot.replaceChildren(frag);

  if (!pagerState.scrollBound) {
    viewRoot.addEventListener('scroll', handlePagerScroll, { passive: true });
    viewRoot.addEventListener(
      'scrollend',
      () => {
        if (pagerState.jumpRaf || pagerState.jumpReleaseRaf) return;
        clearTimeout(pagerState.settleTimer);
        commitPagerSettle();
      },
      { passive: true }
    );
    viewRoot.addEventListener(
      'scrollsnapchanging',
      (ev) => {
        if (!pagerState.active || pagerState.jumpRaf || pagerState.jumpReleaseRaf) return;
        const targetEl = ev?.snapTargetInline;
        const r = targetEl instanceof Element ? targetEl.getAttribute('data-route') : null;
        const snapIdx = r ? pagerState.routes.indexOf(r) : -1;
        if (snapIdx >= 0 && snapIdx !== navIndicatorState.lastSnappedNavIdx) {
          navIndicatorState.lastSnappedNavIdx = snapIdx;
          if (navIndicatorState.usesScrollTimeline) {
            centerNavTabIfNeeded(snapIdx, { smooth: true });
          }
        }
      },
      { passive: true }
    );
    viewRoot.addEventListener(
      'scrollsnapchange',
      (ev) => {
        if (pagerState.jumpRaf || pagerState.jumpReleaseRaf) return;
        const targetEl = ev?.snapTargetInline;
        const r = targetEl instanceof Element ? targetEl.getAttribute('data-route') : null;
        const snapIdx = r ? pagerState.routes.indexOf(r) : -1;
        if (snapIdx >= 0 && navIndicatorState.usesScrollTimeline) {
          navIndicatorState.lastSnappedNavIdx = snapIdx;
          centerNavTabIfNeeded(snapIdx, { smooth: true });
        }
        if (pagerState.touchActive) return;
        clearTimeout(pagerState.settleTimer);
        commitPagerSettle();
      },
      { passive: true }
    );
    viewRoot.addEventListener(
      'touchstart',
      () => {
        pagerState.touchActive = true;
        clearTimeout(pagerState.settleTimer);
        cancelPagerJump();
      },
      { passive: true }
    );
    const onTouchEnd = () => {
      pagerState.touchActive = false;
      schedulePagerSettle();
    };
    viewRoot.addEventListener('touchend', onTouchEnd, { passive: true });
    viewRoot.addEventListener('touchcancel', onTouchEnd, { passive: true });
    pagerState.scrollBound = true;
  }

  if (!pagerState.navTouchBound) {
    mainNav.addEventListener('touchstart', () => cancelNavScrollAnim(), { passive: true });
    pagerState.navTouchBound = true;
  }

  const idx = Math.max(0, pagerState.routes.indexOf(activeRoute));
  navIndicatorState.lastSnappedNavIdx = idx;
  requestAnimationFrame(() => {
    if (!pagerState.active) return;
    rebuildNavTimelines(pagerState.routes);
    navIndicatorState.lastSnappedNavIdx = idx;
    viewRoot.scrollLeft = idx * viewRoot.clientWidth;
    if (navIndicatorState.usesScrollTimeline) {
      centerNavTabIfNeeded(idx, { smooth: false });
    } else {
      updateStickyIndicator(idx, { syncNavScroll: true });
    }
    syncNavScrollFade();
  });
  return true;
}
