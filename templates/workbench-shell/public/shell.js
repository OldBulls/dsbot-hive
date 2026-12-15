/**
 * 工作台前端外壳与路由总控（public/shell.js）
 * - VIEW_REGISTRY 查表分发（overview / works / calendar / inspirations / qa / ops）
 * - 移动端（≤679px）使用通用 N 屏 route-pager（当前 5 屏 + 选题/问答页内切换），桌面端单页 6 路由
 * - 零平台字面量、零外部 URL 字面量、零内联样式、严守单行 import
 */
import { el } from './components/dom.js';
import { showToast } from './components/toast.js';
import { closeDialogWithAnimation, attachSheetDragToDismiss } from './components/dialog.js';
import { makeEmpty } from './components/states.js';
import { scrollAnchorIntoView } from './components/pager.js';
import { isHttpsUrl } from './components/format.js';
import { installExternalLinkGuard, getQaPlatformKey } from './components/platforms.js';
import { syncNavScrollFade, rebuildNavTimelines, updateStickyIndicator } from './components/tabbar.js';
import { pagerState, configureRoutePager, isMobilePagerViewport, ensurePagerInitialized, renderPane, jumpPagerToIdx, scheduleIdlePrerender, teardownPagerMode } from './components/route-pager.js';
import { TOP_TABS, DESKTOP_ROUTES, state, registerShellHooks, normalizeRouteAlias, isDesktopClient, apiFetch, refreshEgoLiteStatus, loadPublicBootstrap, withBusyButton, resetRoutePagers, parseHash, tickClock, performOverviewRefresh, performLogout, openAccountDialog, openFaultsDialog, refreshFaults, syncMobileTabbar, updateChrome, checkAuth } from './components/api.js';
import { renderLogin } from './views/login.js';
import { renderOverview } from './views/overview.js';
import { renderWorks } from './views/works.js';
import { closeWorkDetailSheet } from './views/work-sheet.js';
import { renderCalendar } from './views/calendar.js';
import { renderInspirations } from './views/inspirations.js';
import { renderQa } from './views/qa.js';
import { flushVideoKeywordsSave, resetVideoKeywordsState } from './views/ops/engine.js';
import { renderOps, stopAutoWatch, startAutoWatch, stopOpsSegListeners, resumeOpsSegListeners } from './views/ops/index.js';

export const VIEW_REGISTRY = {
  overview: {
    render: (container) => renderOverview(container),
  },
  works: {
    render: (container, ctx) => renderWorks(container, ctx.query),
  },
  calendar: {
    render: (container) => renderCalendar(container),
  },
  inspirations: {
    render: (container) => renderInspirations(container),
  },
  qa: {
    render: (container) => renderQa(container),
  },
  ops: {
    render: (container, ctx) => renderOps(container, ctx.anchor, { isStale: ctx.isStale }),
    onActivate: () => {
      resumeOpsSegListeners();
      startAutoWatch();
    },
    onDeactivate: () => {
      stopAutoWatch();
      stopOpsSegListeners();
      flushVideoKeywordsSave();
    },
  },
};

let shellRenderSeq = 0;

function stopOpsLifecycle() {
  stopAutoWatch();
  stopOpsSegListeners();
}

async function renderViewIntoFragment(route, frag, { query = new URLSearchParams(), anchor = '', isStale = () => false, activeTopicTab = null } = {}) {
  if (route === 'inspirations' && activeTopicTab === 'qa') {
    return VIEW_REGISTRY.qa.render(frag, { query, anchor, isStale });
  }
  const entry = VIEW_REGISTRY[route] || VIEW_REGISTRY.overview;
  return entry.render(frag, { query, anchor, isStale });
}

export function animateEntrance(direction) {
  if (pagerState.active) return;
  const root = document.getElementById('view-root');
  if (!root || typeof root.animate !== 'function') return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const fromX = direction > 0 ? 28 : -28;
  root.animate(
    [
      { opacity: 0.72, transform: `translate3d(${fromX}px, 0, 0)` },
      { opacity: 1, transform: 'translate3d(0, 0, 0)' },
    ],
    { duration: 190, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
  );
}

export function switchTab(nextTabId, direction = 0) {
  const norm = normalizeRouteAlias(nextTabId);
  if (pagerState.active) {
    if (norm === 'qa' || norm === 'inspirations') {
      const needSwitch = state.topicTab !== norm;
      state.topicTab = norm;
      state.lastTopicRoute = norm;
      const idx = TOP_TABS.indexOf('inspirations');
      if (idx >= 0) jumpPagerToIdx(idx);
      if (needSwitch) {
        resetRoutePagers(norm);
        renderPane('inspirations', { preserveScroll: false });
      }
      return;
    }
    const idx = TOP_TABS.indexOf(norm);
    if (idx >= 0) {
      jumpPagerToIdx(idx);
      return;
    }
  }
  location.hash = `#/${norm}`;
  if (direction !== 0) animateEntrance(direction);
}

export async function renderActiveRoute({ preserveScroll = false, smoothPager = false, scrollToList = null } = {}) {
  const root = document.getElementById('view-root');
  if (!root) return;
  if (!state.role) {
    teardownPagerMode();
    updateChrome();
    root.replaceChildren();
    renderLogin(root);
    return;
  }

  const { route: rawRoute, query, anchor } = parseHash();
  if (rawRoute === 'system') {
    location.replace('#/ops');
    return;
  }
  const normalizedRaw = normalizeRouteAlias(rawRoute);
  const mobilePager = isMobilePagerViewport();
  let route;
  if (mobilePager) {
    if (normalizedRaw === 'qa') {
      state.topicTab = 'qa';
      state.lastTopicRoute = 'qa';
      route = 'inspirations';
      const qs = query.toString();
      const nextHash = `#/inspirations${qs ? `?${qs}` : ''}${anchor ? `#${anchor}` : ''}`;
      history.replaceState(null, '', nextHash);
    } else {
      route = TOP_TABS.includes(normalizedRaw) ? normalizedRaw : 'overview';
    }
  } else {
    route = DESKTOP_ROUTES.includes(normalizedRaw) ? normalizedRaw : 'overview';
  }

  if (state.activeRoute && state.activeRoute !== route) {
    const prevDef = VIEW_REGISTRY[state.activeRoute];
    if (prevDef && typeof prevDef.onDeactivate === 'function') prevDef.onDeactivate();
    resetRoutePagers(route);
  }
  state.activeRoute = route;
  if (route !== 'works') {
    closeWorkDetailSheet({ clearSelected: false });
  }

  if (mobilePager) {
    const wasActive = pagerState.active;
    ensurePagerInitialized(route);
    updateChrome();

    const idx = TOP_TABS.indexOf(route);
    const targetLeft = idx * root.clientWidth;
    if (root.clientWidth > 0 && Math.abs(root.scrollLeft - targetLeft) > 4) {
      if (smoothPager && wasActive && typeof root.scrollTo === 'function') {
        root.scrollTo({ left: targetLeft, behavior: 'smooth' });
      } else {
        root.scrollLeft = targetLeft;
        updateStickyIndicator(idx, { syncNavScroll: true });
      }
    } else {
      updateStickyIndicator(idx, { syncNavScroll: true });
    }

    await renderPane(route, { query, anchor, preserveScroll, scrollToList });
    scheduleIdlePrerender(route);
    return;
  }

  if (pagerState.active) {
    teardownPagerMode();
  }
  const seq = ++shellRenderSeq;
  const isStale = () => seq !== shellRenderSeq;
  const savedY = preserveScroll ? window.scrollY : 0;
  updateChrome();
  const frag = document.createDocumentFragment();
  let commitHook = null;
  let renderFailed = false;
  try {
    commitHook = await renderViewIntoFragment(route, frag, { query, anchor, isStale });
  } catch (err) {
    if (err && err.status === 401) {
      resetVideoKeywordsState();
      state.role = null;
      state.csrfToken = null;
      renderActiveRoute();
      return;
    }
    renderFailed = true;
    frag.replaceChildren(
      el('div', { class: 'panel' }, makeEmpty('页面读取失败', err?.message || '请刷新重试'))
    );
  }
  if (isStale()) return;
  if (renderFailed && route === 'ops') stopOpsSegListeners();
  if (typeof commitHook === 'function') commitHook();
  root.replaceChildren(frag);
  if (scrollToList) {
    scrollAnchorIntoView(scrollToList);
  } else if (preserveScroll) {
    window.scrollTo(0, savedY);
  }
}

function isUserActivelyEditing() {
  if (document.querySelector('dialog[open]')) return true;
  const ae = document.activeElement;
  if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.tagName === 'SELECT')) {
    return true;
  }
  return false;
}

export async function pollDataVersion({ fromPull = false } = {}) {
  if (!state.role || state.reloadingForUpdate) return false;
  try {
    const { data } = await apiFetch('/api/system/version');
    if (!data || typeof data.version !== 'number') return false;

    const incomingAsset = typeof data.asset_version === 'string' && data.asset_version ? data.asset_version : null;
    if (incomingAsset) {
      if (!state.assetVersion) {
        state.assetVersion = incomingAsset;
      } else if (incomingAsset !== state.assetVersion) {
        if (!isUserActivelyEditing()) {
          state.reloadingForUpdate = true;
          showToast('发现工作台新版本，正在更新…');
          setTimeout(() => location.reload(), 350);
          return true;
        }
        return false;
      }
    }

    const prevVer = state.dataVersion;
    const prevDomains = state.domainVersions || {};
    state.dataVersion = data.version;
    state.domainVersions = { ...(data.domains || {}) };

    if (prevVer === 0 || data.version <= prevVer) return false;
    if (isUserActivelyEditing()) return false;

    const qaLegacyKey = getQaPlatformKey();
    const changed = DESKTOP_ROUTES.filter((d) => {
      if (d === 'qa' && qaLegacyKey) {
        const curV = Math.max(Number(data.domains?.qa || 0), Number(data.domains?.[qaLegacyKey] || 0));
        const prevV = Math.max(Number(prevDomains.qa || 0), Number(prevDomains[qaLegacyKey] || 0));
        return curV > prevV;
      }
      return Number(data.domains?.[d] || 0) > Number(prevDomains[d] || 0);
    });
    if (changed.length === 0) return false;

    if (pagerState.active) {
      const panesToRefresh = new Set();
      for (const d of changed) {
        if (d === 'qa') {
          if (state.topicTab === 'qa') panesToRefresh.add('inspirations');
        } else if (d === 'inspirations') {
          if (state.topicTab !== 'qa') panesToRefresh.add('inspirations');
        } else if (TOP_TABS.includes(d)) {
          panesToRefresh.add(d);
        }
      }
      for (const paneRoute of panesToRefresh) {
        const entry = pagerState.panes.get(paneRoute);
        if (entry && entry.loaded && !entry.refreshing) {
          renderPane(paneRoute, { preserveScroll: true });
        }
      }
    } else {
      const { route: rawRoute } = parseHash();
      const normalizedRaw = normalizeRouteAlias(rawRoute);
      const activeRoute = DESKTOP_ROUTES.includes(normalizedRaw) ? normalizedRaw : 'overview';
      if (changed.includes(activeRoute)) {
        renderActiveRoute({ preserveScroll: true });
      }
    }
    return false;
  } catch {
    return false;
  }
}

export async function boot() {
  registerShellHooks({
    renderRoute: renderActiveRoute,
    stopOpsLifecycle,
    resetVideoKeywordsState,
  });

  configureRoutePager({
    routes: TOP_TABS,
    isAuthenticated: () => Boolean(state.role),
    getActiveRoute: () => state.activeRoute,
    setActiveRoute: (r) => {
      state.activeRoute = r;
    },
    getTopicTab: () => state.topicTab,
    parseHash,
    renderViewIntoFragment,
    onLeaveRoute: (r) => {
      const def = VIEW_REGISTRY[r];
      if (def && typeof def.onDeactivate === 'function') def.onDeactivate();
    },
    onResumeRoute: (r) => {
      const def = VIEW_REGISTRY[r];
      if (def && typeof def.onActivate === 'function') def.onActivate();
    },
    onUnauthorized: () => {
      resetVideoKeywordsState();
      state.role = null;
      state.csrfToken = null;
      renderActiveRoute();
    },
    onRouteRenderFailed: (r) => {
      if (r === 'ops') stopOpsSegListeners();
    },
    syncMobileTabbar: (r) => syncMobileTabbar(r),
    pollDataVersion,
    refreshFaults,
  });

  tickClock();
  setInterval(tickClock, 15000);

  document.getElementById('btn-logout')?.addEventListener('click', (ev) =>
    withBusyButton(ev.currentTarget, '退出…', performLogout)
  );

  const mobileRefreshBtn = document.getElementById('m-btn-refresh');
  if (mobileRefreshBtn) {
    mobileRefreshBtn.addEventListener('click', async () => {
      if (mobileRefreshBtn.disabled) return;
      mobileRefreshBtn.disabled = true;
      mobileRefreshBtn.classList.add('is-spinning');
      try {
        await performOverviewRefresh();
      } finally {
        mobileRefreshBtn.classList.remove('is-spinning');
        mobileRefreshBtn.disabled = false;
      }
    });
  }

  const accountDlg = document.getElementById('dlg-account');
  const mobileAccountBtn = document.getElementById('m-btn-account');
  if (mobileAccountBtn && accountDlg) {
    mobileAccountBtn.addEventListener('click', () => openAccountDialog());
    const closeAcc = (opts) => closeDialogWithAnimation(accountDlg, opts);
    document.getElementById('dlg-account-close')?.addEventListener('click', () => closeAcc());
    document.getElementById('dlg-account-logout')?.addEventListener('click', (ev) =>
      withBusyButton(ev.currentTarget, '退出…', async () => {
        closeAcc({ immediate: true });
        await performLogout();
      })
    );
    accountDlg.addEventListener('click', (ev) => {
      if (ev.target === accountDlg) closeAcc();
    });
    accountDlg.addEventListener('cancel', (ev) => {
      ev.preventDefault();
      closeAcc();
    });
    attachSheetDragToDismiss(accountDlg, (dragInfo) => closeAcc(dragInfo));
  }

  const mobileTabbar = document.getElementById('mobile-tabbar');
  if (mobileTabbar) {
    mobileTabbar.addEventListener('click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest('.m-tab-item[data-tab]') : null;
      if (!btn) return;
      const targetRoute = btn.getAttribute('data-tab');
      const idx = TOP_TABS.indexOf(targetRoute);
      if (idx < 0) return;
      if (pagerState.active) {
        jumpPagerToIdx(idx);
      } else {
        location.hash = `#/${targetRoute}`;
      }
    });
  }

  document.getElementById('light-global')?.addEventListener('click', () => {
    openFaultsDialog();
  });

  document.addEventListener('click', async (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = e.target instanceof Element ? e.target.closest('a[data-ego-open="1"]') : null;
    if (!link) return;
    const href = link.getAttribute('href') || '';
    if (!isHttpsUrl(href)) return;
    if (!isDesktopClient() || state.role !== 'admin') return;
    if (state.egoLite && state.egoLite.state !== 'running') return;
    e.preventDefault();
    const placeholder = window.open('about:blank', '_blank');
    if (placeholder) {
      try {
        placeholder.opener = null;
      } catch {
        // ignore
      }
    }
    const redirectFallback = () => {
      if (placeholder && !placeholder.closed) {
        try {
          placeholder.opener = null;
          placeholder.location.replace(href);
          return;
        } catch {
          // fall through
        }
      }
      window.open(href, '_blank', 'noopener,noreferrer');
    };
    try {
      const { data } = await apiFetch('/api/ops/open-url', { method: 'POST', body: { url: href } });
      if (data && data.opened) {
        if (placeholder && !placeholder.closed) placeholder.close();
        showToast('已在 ego-lite 浏览器中打开');
        return;
      }
      if (data && data.reason === 'EGO_BROWSER_NOT_INSTALLED') {
        state.egoLite = { ...(state.egoLite || {}), installed: false, running: false, state: 'not_installed' };
      } else if (data && data.reason === 'EGO_BROWSER_NOT_RUNNING') {
        state.egoLite = { ...(state.egoLite || {}), installed: true, running: false, state: 'not_running' };
      }
    } catch {
      // Smooth fallback to native browser tab
    }
    redirectFallback();
  });

  document.addEventListener('contextmenu', (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.closest('input, textarea, pre, code')) return;
    if (t.closest('button, a, img, .poster, .poster-media, .cv, .px-hero-stage, .px-kpi-card, .px-tl-item, .pc, .cal-pill')) {
      e.preventDefault();
    }
  });

  const mainNav = document.getElementById('main-nav');
  if (mainNav) {
    mainNav.addEventListener(
      'scroll',
      () => {
        if (!pagerState.active) syncNavScrollFade();
      },
      { passive: true }
    );
    mainNav.addEventListener('click', (e) => {
      if (!pagerState.active) return;
      const link = e.target instanceof Element ? e.target.closest('a[data-route]') : null;
      if (!link) return;
      const rawTarget = normalizeRouteAlias(link.getAttribute('data-route'));
      e.preventDefault();
      switchTab(rawTarget);
    });
  }

  let resizeTimer = null;
  window.addEventListener(
    'resize',
    () => {
      syncNavScrollFade();
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (!state.role) return;
        const shouldPager = isMobilePagerViewport();
        if (shouldPager !== pagerState.active) {
          renderActiveRoute();
        } else if (pagerState.active) {
          const viewRoot = document.getElementById('view-root');
          const { route: rawRoute } = parseHash();
          const normalizedRaw = normalizeRouteAlias(rawRoute);
          const activeRoute =
            normalizedRaw === 'qa'
              ? 'inspirations'
              : TOP_TABS.includes(normalizedRaw)
                ? normalizedRaw
                : 'overview';
          const idx = Math.max(0, TOP_TABS.indexOf(activeRoute));
          rebuildNavTimelines(TOP_TABS);
          if (viewRoot && viewRoot.clientWidth > 0) {
            viewRoot.scrollLeft = idx * viewRoot.clientWidth;
            updateStickyIndicator(idx, { syncNavScroll: true });
            syncNavScrollFade();
          }
        }
      }, 120);
    },
    { passive: true }
  );

  window.addEventListener('hashchange', () => renderActiveRoute());
  window.addEventListener('pagehide', () => {
    flushVideoKeywordsSave({ keepalive: true, silent: true });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushVideoKeywordsSave({ keepalive: true, silent: true });
      return;
    }
    if (document.visibilityState === 'visible' && state.role) {
      refreshFaults();
      pollDataVersion();
    }
  });

  await loadPublicBootstrap();
  await checkAuth();
  if (state.role) {
    await Promise.all([
      refreshFaults({ force: true }),
      pollDataVersion(),
      refreshEgoLiteStatus(),
      apiFetch('/api/works/live-detect-status')
        .then(({ data }) => {
          if (data && typeof data === 'object') state.liveDetectStatus = data;
        })
        .catch(() => {}),
    ]);
    setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshFaults();
        pollDataVersion();
      }
    }, 30000);
  }
  installExternalLinkGuard();
  renderActiveRoute();

  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
  }
}

boot();
