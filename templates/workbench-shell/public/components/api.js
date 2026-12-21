/**
 * 工作台全局状态、API 客户端、顶栏壳层控制与公共操作（通用组件层）
 * - 零平台字面量、零外链、零内联样式
 */
import { el } from './dom.js';
import { describeCodeZh, registerDynamicLabels } from './i18n.js';
import { showToast } from './toast.js';
import { openModalDialog, closeDialogWithAnimation, attachSheetDragToDismiss, renderDialogBodyNodes } from './dialog.js';
import { makeEmpty } from './states.js';
import { makeSvgIcon } from './viz.js';
import { fmtTime, fmtHHMM, formatOpsActionTitle, formatActionErrorZh, registerFormatConfig } from './format.js';
import { registerPlatformsConfig, getRouteAliases, getQaPageLabel } from './platforms.js';
import { syncNavScrollFade, calcNavTargetScrollLeft, getNavPureLabel, updateStickyIndicator } from './tabbar.js';
import { pagerState, renderPane, teardownPagerMode } from './route-pager.js';

export const TOP_TABS = ['overview', 'works', 'calendar', 'inspirations', 'ops'];
export const DESKTOP_ROUTES = ['overview', 'works', 'calendar', 'inspirations', 'qa', 'ops'];

export const state = {
  role: null,
  csrfToken: null,
  activeRoute: '',
  heroIdx: 0,
  worksMode: 'wall',
  worksTab: '',
  worksFilter: { platform: '', status: '', compliance_level: '', q: '' },
  selectedWorkId: null,
  workDetailDismissed: false,
  calendarView: 'week',
  calendarDate: '',
  calendarRangeKey: '',
  calendarSelectedDay: '',
  calendarStatusFilter: 'all',
  qaPool: 'main',
  inspSource: '',
  cachedInspirations: [],
  cachedInspAt: null,
  pagers: {
    inspirations: { page: 1, pageSize: 10 },
    works: { page: 1, pageSize: 20 },
    calendar: { page: 1, pageSize: 10 },
    qaQuestions: { page: 1, pageSize: 10 },
    qaLeads: { page: 1, pageSize: 10 },
    opsAuto: { page: 1, pageSize: 10 },
    opsResolved: { page: 1, pageSize: 10 },
    opsJobs: { page: 1, pageSize: 10 },
    opsActions: { page: 1, pageSize: 10 },
  },
  faults: null,
  faultsFailed: false,
  attention: null,
  publicConfig: null,
  capabilities: null,
  liveDetectStatus: null,
  liveConfirmSummary: '',
  bannerExpanded: false,
  bannerHiddenOrange: false,
  videoDraftKeywords: null,
  videoKeywordsBase: null,
  videoKeywordsDirty: false,
  videoKeywordsSaving: false,
  videoKeywordsRev: 0,
  videoKeywordsSavedAt: 0,
  videoDraftDailyCap: null,
  videoDraftPrivatePolicy: null,
  videoSwitching: false,
  videoSwitchingTarget: '',
  videoSwitchSlow: false,
  handshakeAutoKey: '',
  handshakeLocal: '',
  opsAutomation: null,
  worksCache: null,
  worksCacheAt: 0,
  opsAlertsPage: 1,
  opsJobsPage: 1,
  spotUrlInput: '',
  spotHintZh: '',
  gatherFolds: { vmRules: false, vmSpot: false },
  videoKwRefocus: false,
  mediaUrlInput: '',
  mediaUrlWantDeep: false,
  mediaUrlHint: '',
  mediaUrlHintTone: 'info',
  mediaPollTimer: null,
  videoDraftMode: null,
  videoDraftBackend: null,
  videoDraftEffort: null,
  videoLastFailed: null,
  videoHintZh: '',
  videoPollTimer: null,
  redSchedDraft: null,
  pendingSwipeDir: 0,
  overviewPlatTab: 'views',
  topicTab: 'inspirations',
  lastTopicRoute: 'inspirations',
  mobileBadges: { works: 0, topics: 0, ops: 0 },
  dataVersion: 0,
  domainVersions: {},
  assetVersion: null,
  reloadingForUpdate: false,
  egoLite: null,
};

const shellHooks = {
  renderRoute: async () => {},
  stopOpsLifecycle: () => {},
  resetVideoKeywordsState: () => {},
};

export function registerShellHooks(hooks = {}) {
  Object.assign(shellHooks, hooks);
}

export function renderRoute(opts) {
  return shellHooks.renderRoute(opts);
}

export function normalizeRouteAlias(rawRoute) {
  const key = String(rawRoute || '').trim();
  if (!key) return 'overview';
  const aliases = getRouteAliases();
  if (aliases && Object.prototype.hasOwnProperty.call(aliases, key)) {
    return String(aliases[key]);
  }
  if (key === 'system') return 'ops';
  return key;
}

export function isDesktopClient() {
  const ua = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile|HarmonyOS|MicroMessenger/i.test(ua)) return false;
  if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) return false;
  return true;
}

export async function apiFetch(urlPath, { method = 'GET', body = undefined, headers = {}, keepalive = false } = {}) {
  const reqHeaders = { Accept: 'application/json', ...headers };
  if (method !== 'GET' && method !== 'HEAD') {
    if (state.csrfToken) reqHeaders['X-CSRF-Token'] = state.csrfToken;
    reqHeaders['Content-Type'] = 'application/json';
  }
  const resp = await fetch(urlPath, {
    method,
    credentials: 'same-origin',
    headers: reqHeaders,
    ...(keepalive ? { keepalive: true } : {}),
    body: body !== undefined ? JSON.stringify(body) : method !== 'GET' && method !== 'HEAD' ? '{}' : undefined,
  });
  const text = await resp.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (method !== 'GET' && method !== 'HEAD') {
    state.worksCacheAt = 0;
  }
  if (!resp.ok) {
    const code = data?.error?.code || `HTTP_${resp.status}`;
    const err = new Error(data?.error?.message || describeCodeZh(code));
    err.status = resp.status;
    err.code = code;
    err.detail = data?.error?.detail || null;
    err.retryAfter = resp.headers.get('Retry-After');
    throw err;
  }
  return { status: resp.status, data, headers: resp.headers };
}

export function assetUrl(relPath) {
  if (!relPath) return '';
  return '/api/assets/' + relPath.split('/').map((s) => encodeURIComponent(s)).join('/');
}

export async function refreshEgoLiteStatus() {
  if (!state.role) return;
  try {
    const { data } = await apiFetch('/api/ops/sync');
    if (data && data.ego_lite) {
      state.egoLite = data.ego_lite;
    }
  } catch {
    // ignore transient status refresh error
  }
}

export function makeGreetingText() {
  const h = new Date().getHours();
  const base = h >= 5 && h < 12 ? '上午好' : h >= 12 && h < 18 ? '下午好' : '晚上好';
  const name = String(state.publicConfig?.brand?.greetingName || '').trim();
  return name ? `${base}，${name}` : base;
}

export function applyPublicBrand(pubCfg) {
  if (!pubCfg || typeof pubCfg !== 'object') return;
  const brand = pubCfg.brand || {};
  const titleText = String(brand.subtitle || brand.name || '内容增长工作台');
  document.title = titleText;
  const appleMeta = document.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (appleMeta && brand.name) appleMeta.setAttribute('content', String(brand.name));
  const iconEl = document.getElementById('brand-icon-text');
  if (iconEl && brand.iconText) iconEl.textContent = String(brand.iconText);
  const nameEl = document.getElementById('brand-name');
  if (nameEl && brand.name) {
    const raw = String(brand.name);
    nameEl.replaceChildren();
    if (raw.endsWith('工作台') && raw.length > 3) {
      nameEl.appendChild(document.createTextNode(raw.slice(0, -3).trim()));
      const italic = document.createElement('i');
      italic.textContent = '工作台';
      nameEl.appendChild(italic);
    } else {
      nameEl.textContent = raw;
    }
  }
  const greetName = String(brand.greetingName || '').trim();
  const accAvatar = document.getElementById('brand-account-avatar');
  const accName = document.getElementById('brand-account-name');
  if (accAvatar && greetName) accAvatar.textContent = [...greetName][0] || '管';
  if (accName && greetName) accName.textContent = greetName;

  // 同步顶栏 QA 入口的显示标签（默认「问答与线索」，由配置决定具体名称）
  const qaNav = document.querySelector('#main-nav a[data-route="qa"]');
  if (qaNav) {
    const qaLabel = getQaPageLabel();
    qaNav.dataset.label = qaLabel;
    const baseSpan = qaNav.querySelector('.nav-lbl-base');
    const onSpan = qaNav.querySelector('.nav-lbl-on');
    if (baseSpan && onSpan) {
      baseSpan.textContent = qaLabel;
      onSpan.textContent = qaLabel;
    } else {
      qaNav.textContent = qaLabel;
    }
  }
}

export async function loadPublicBootstrap() {
  try {
    const [cfgRes, capRes] = await Promise.all([
      fetch('/api/config/public', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch('/api/system/capabilities', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    if (cfgRes && typeof cfgRes === 'object') {
      state.publicConfig = cfgRes;
      if (cfgRes.labels) registerDynamicLabels(cfgRes.labels);
      registerPlatformsConfig(cfgRes);
      registerFormatConfig({
        ruleDetailAliases: cfgRes.platforms?.ruleDetailAliases || null,
        qaQuestionPrefix: cfgRes.schemaMeta?.qaQuestionPrefix || '',
      });
      applyPublicBrand(cfgRes);
    }
    if (capRes && typeof capRes === 'object') {
      state.capabilities = capRes;
    }
  } catch {
    // fallback to defaults
  }
}

export async function withBusyButton(btn, busyText, fn) {
  if (!btn || !(btn instanceof Element)) {
    return fn();
  }
  if (btn.disabled || btn.dataset.busyLock === '1') {
    return undefined;
  }
  const wasDisabled = Boolean(btn.disabled);
  const origNodes = [...btn.childNodes];
  const origTextLen = Array.from((btn.textContent || '').trim()).length;
  const hasOrigIcon = Boolean(btn.querySelector('svg'));
  // 只有原按钮足够宽（≥5 字，或带图标且 ≥4 字）时才叠加转圈图标，避免把「刷新」「退出」等短按钮撑宽抖动
  const showSpin = origTextLen >= 5 || (hasOrigIcon && origTextLen >= 4);
  const label = String(busyText || '处理中…').trim() || '处理中…';

  const origWrap = el('span', { class: 'btn-busy-orig', 'aria-hidden': 'true' }, origNodes);
  const busyChildren = showSpin
    ? [el('span', { class: 'btn-busy-spin', 'aria-hidden': 'true' }), label]
    : [label];
  const busyWrap = el('span', { class: 'btn-busy-label' }, busyChildren);

  btn.dataset.busyLock = '1';
  btn.disabled = true;
  btn.classList.add('is-busy');
  btn.setAttribute('aria-busy', 'true');
  btn.replaceChildren(origWrap, busyWrap);

  try {
    return await fn();
  } finally {
    delete btn.dataset.busyLock;
    btn.classList.remove('is-busy');
    btn.removeAttribute('aria-busy');
    btn.replaceChildren(...origNodes);
    btn.disabled = wasDisabled;
  }
}

export function confirmDialog(title, bodyText, okLabel = '确认执行') {
  return new Promise((resolve) => {
    const dlg = document.getElementById('dlg-confirm');
    document.getElementById('dlg-confirm-title').textContent = title;
    const bodyHost = document.getElementById('dlg-confirm-body');
    bodyHost.replaceChildren(...renderDialogBodyNodes(bodyText));
    const okBtn = document.getElementById('dlg-confirm-ok');
    const cancelBtn = document.getElementById('dlg-confirm-cancel');
    okBtn.textContent = okLabel;

    const cleanup = (val) => {
      okBtn.removeEventListener('click', onOk);
      cancelBtn.removeEventListener('click', onCancel);
      dlg.removeEventListener('cancel', onDialogCancel);
      dlg.removeEventListener('click', onBackdrop);
      closeDialogWithAnimation(dlg, { onClosed: () => resolve(val) });
    };
    const onOk = () => cleanup(true);
    const onCancel = () => cleanup(false);
    const onDialogCancel = (ev) => {
      ev.preventDefault();
      cleanup(false);
    };
    const onBackdrop = (ev) => {
      if (ev.target === dlg) cleanup(false);
    };
    okBtn.addEventListener('click', onOk);
    cancelBtn.addEventListener('click', onCancel);
    dlg.addEventListener('cancel', onDialogCancel);
    dlg.addEventListener('click', onBackdrop);
    openModalDialog(dlg);
  });
}

export function resetRoutePagers(route) {
  const norm = normalizeRouteAlias(route);
  if (norm === 'inspirations') state.pagers.inspirations.page = 1;
  else if (norm === 'works') state.pagers.works.page = 1;
  else if (norm === 'calendar') state.pagers.calendar.page = 1;
  else if (norm === 'qa') {
    state.pagers.qaQuestions.page = 1;
    state.pagers.qaLeads.page = 1;
  } else if (norm === 'ops') {
    state.pagers.opsAuto.page = 1;
    state.pagers.opsResolved.page = 1;
    state.pagers.opsJobs.page = 1;
    state.pagers.opsActions.page = 1;
  }
}

export function parseHash() {
  const raw = (location.hash || '#/overview').replace(/^#\/?/, '');
  const [pathAndQuery, anchor] = raw.split('#');
  const [routePart, queryStr] = (pathAndQuery || 'overview').split('?');
  const route = routePart || 'overview';
  const query = new URLSearchParams(queryStr || '');
  return { route, query, anchor: anchor || '' };
}

export function navigateTarget(target) {
  if (!target) return;
  const hash = target.startsWith('#/') ? target : `#/${target}`;
  if (pagerState.active) {
    const clean = normalizeRouteAlias(hash.replace(/^#\/?/, '').split(/[?#]/)[0]);
    if (clean === 'inspirations') {
      state.topicTab = 'inspirations';
      state.lastTopicRoute = 'inspirations';
    } else if (clean === 'qa') {
      state.topicTab = 'qa';
      state.lastTopicRoute = 'qa';
    }
  }
  if (location.hash === hash) {
    shellHooks.renderRoute();
  } else {
    location.hash = hash;
  }
}

export const WEEK_NAMES_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function syncMobileTopbarGreet() {
  const titleEl = document.getElementById('m-greet-title');
  const dateEl = document.getElementById('m-greet-date');
  if (!titleEl && !dateEl) return;
  if (titleEl) titleEl.textContent = makeGreetingText();
  if (dateEl) {
    const d = new Date();
    dateEl.textContent = `${d.getMonth() + 1}月${d.getDate()}日 ${WEEK_NAMES_ZH[d.getDay()]}`;
  }
}

export function tickClock() {
  const d = new Date();
  const dateEl = document.getElementById('clock-date');
  const timeEl = document.getElementById('clock-time');
  if (dateEl) dateEl.textContent = `${d.getMonth() + 1}月${d.getDate()}日`;
  if (timeEl) {
    timeEl.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  syncMobileTopbarGreet();
}

export function updateMobileTabBadges(patch = {}) {
  if (patch.works !== undefined) state.mobileBadges.works = Math.max(0, Number(patch.works || 0));
  if (patch.topics !== undefined) state.mobileBadges.topics = Math.max(0, Number(patch.topics || 0));
  if (patch.ops !== undefined) state.mobileBadges.ops = Math.max(0, Number(patch.ops || 0));
  const bar = document.getElementById('mobile-tabbar');
  if (!bar) return;
  for (const key of ['works', 'topics', 'ops']) {
    const badgeEl = bar.querySelector(`.m-tab-badge[data-badge="${key}"]`);
    if (!badgeEl) continue;
    const count = state.mobileBadges[key];
    if (count > 0) {
      badgeEl.textContent = count > 99 ? '99+' : String(count);
      badgeEl.classList.remove('hidden');
    } else {
      badgeEl.textContent = '';
      badgeEl.classList.add('hidden');
    }
  }
}

export function syncMobileTabbar(activeRoute) {
  const bar = document.getElementById('mobile-tabbar');
  const appShell = document.getElementById('app');
  if (!bar) return;
  if (!state.role) {
    bar.classList.add('hidden');
    if (appShell) delete appShell.dataset.activeRoute;
    return;
  }
  bar.classList.remove('hidden');
  const route = normalizeRouteAlias(activeRoute || 'overview');
  if (appShell) appShell.dataset.activeRoute = route;
  if (route === 'inspirations') {
    state.lastTopicRoute = state.topicTab === 'qa' ? 'qa' : 'inspirations';
  } else if (route === 'qa') {
    state.lastTopicRoute = 'qa';
  }
  const activeTab = route === 'qa' ? 'inspirations' : route;
  for (const btn of bar.querySelectorAll('.m-tab-item[data-tab]')) {
    const isAct = btn.getAttribute('data-tab') === activeTab;
    btn.classList.toggle('on', isAct);
    if (isAct) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  }
  updateMobileTabBadges();
}

export function makeMobileTopicSeg(activeRoute) {
  const normActive = normalizeRouteAlias(activeRoute);
  let segEl = null;
  const syncSegUi = (target) => {
    if (!segEl) return;
    for (const btn of segEl.querySelectorAll('.m-topic-btn[data-topic-route]')) {
      const isOn = btn.getAttribute('data-topic-route') === target;
      btn.classList.toggle('on', isOn);
      btn.setAttribute('aria-selected', isOn ? 'true' : 'false');
    }
  };
  const go = (target) => {
    const current = pagerState.active ? state.topicTab || 'inspirations' : normActive;
    if (target === current) return;
    state.topicTab = target;
    state.lastTopicRoute = target;
    if (pagerState.active) {
      syncSegUi(target);
      resetRoutePagers(target);
      const { route: rawRoute } = parseHash();
      if (rawRoute !== 'inspirations') {
        history.replaceState(null, '', '#/inspirations');
      }
      state.activeRoute = 'inspirations';
      syncMobileTabbar('inspirations');
      renderPane('inspirations', { preserveScroll: false });
    } else {
      location.hash = `#/${target}`;
    }
  };
  segEl = el('div', { class: 'm-topic-seg', role: 'tablist', 'aria-label': '选题与线索切换' }, [
    el('button', {
      type: 'button',
      role: 'tab',
      class: normActive === 'inspirations' ? 'm-topic-btn on' : 'm-topic-btn',
      'aria-selected': normActive === 'inspirations' ? 'true' : 'false',
      'data-topic-route': 'inspirations',
      text: '选题弹药库',
      onClick: () => go('inspirations'),
    }),
    el('button', {
      type: 'button',
      role: 'tab',
      class: normActive === 'qa' ? 'm-topic-btn on' : 'm-topic-btn',
      'aria-selected': normActive === 'qa' ? 'true' : 'false',
      'data-topic-route': 'qa',
      text: getQaPageLabel(),
      onClick: () => go('qa'),
    }),
  ]);
  return el('div', { class: 'm-topic-seg-wrap' }, [segEl]);
}

export async function performOverviewRefresh() {
  try {
    const { data } = await apiFetch('/api/ops/import', {
      method: 'POST',
      body: { targets: ['ledger', 'questions', 'chapters'] },
    });
    const created = (data.reports || []).reduce((s, r) => s + Number(r.created || 0), 0);
    const updated = (data.reports || []).reduce((s, r) => s + Number(r.updated || 0), 0);
    showToast(`台账题池已刷新：新建${created}更新${updated}`);
    await refreshFaults({ force: true });
    await shellHooks.renderRoute({ preserveScroll: true });
  } catch (err) {
    showToast(formatActionErrorZh('刷新', err));
  }
}

export async function performLiveConfirm(statusNode = null) {
  try {
    const { data } = await apiFetch('/api/works/confirm-live', {
      method: 'POST',
      body: {},
    });
    const confirmed = Number(data?.confirmed || 0);
    const remaining = Number(data?.remaining || 0);
    const summary = data?.summary_zh || `已确认 ${confirmed} 篇 · 还有 ${remaining} 篇没查到`;
    state.liveConfirmSummary = summary;
    if (statusNode) {
      statusNode.textContent = summary;
    }
    showToast(summary);
    await refreshFaults({ force: true });
    await shellHooks.renderRoute({ preserveScroll: true });
  } catch (err) {
    showToast(formatActionErrorZh('确认已发布', err));
  }
}

export function buildLiveConfirmBar() {
  const enabledCount =
    state.liveDetectStatus && typeof state.liveDetectStatus.enabledChannelCount === 'number'
      ? state.liveDetectStatus.enabledChannelCount
      : state.capabilities && typeof state.capabilities.publishDetectChannels === 'number'
        ? state.capabilities.publishDetectChannels
        : null;
  if (enabledCount === 0) {
    const statusEl = el('span', {
      class: 'live-confirm-status',
      role: 'status',
      text: '当前可自动检测 0 个平台，配置平台凭证后可一键确认上线',
    });
    const btn = el('button', {
      class: 'btn btn-sm btn-coral-outline live-confirm-btn',
      type: 'button',
      text: '自动检测未启用 · 去配置',
      onClick: () => navigateTarget('#/ops'),
    });
    return el('div', { class: 'live-confirm-bar' }, [btn, statusEl]);
  }
  const quota = state.liveDetectStatus?.deepQuota || null;
  const quotaHint =
    quota && state.liveDetectStatus?.deep_enabled
      ? ` · 今日深查剩余 ${Math.max(0, Number(quota.remaining ?? 0))}/${Number(quota.max ?? 4)} 次`
      : '';
  const statusEl = el('span', {
    class: 'live-confirm-status',
    role: 'status',
    text: (state.liveConfirmSummary || '发完后点一下，立即查各平台上线记录并自动回填') + quotaHint,
  });
  const btn = el('button', {
    class: 'btn btn-sm btn-coral-outline live-confirm-btn',
    type: 'button',
    text: '今天发完了，去确认',
    onClick: (ev) => withBusyButton(ev.currentTarget, '确认中…', () => performLiveConfirm(statusEl)),
  });
  return el('div', { class: 'live-confirm-bar' }, [btn, statusEl]);
}

export async function performLogout() {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST', body: {} });
  } catch {
    // ignore
  }
  shellHooks.stopOpsLifecycle();
  shellHooks.resetVideoKeywordsState();
  state.role = null;
  state.csrfToken = null;
  state.faults = null;
  state.dataVersion = 0;
  state.domainVersions = {};
  state.assetVersion = null;
  state.reloadingForUpdate = false;
  teardownPagerMode();
  location.hash = '#/login';
  await shellHooks.renderRoute();
  showToast('已退出登录');
}

export function openAccountDialog() {
  const dlg = document.getElementById('dlg-account');
  const roleEl = document.getElementById('dlg-account-role');
  if (!dlg) return;
  if (roleEl) {
    roleEl.textContent = state.role === 'admin' ? '管理员 · 完整操作权限' : '只读模式 · 仅可查看';
  }
  openModalDialog(dlg);
}

export function calcHorizontalTabScrollLeft(trackEl, activeEl) {
  if (!trackEl || !activeEl) return 0;
  const clientW = Number(trackEl.clientWidth || 0);
  const scrollW = Number(trackEl.scrollWidth || 0);
  const maxScroll = Math.max(0, scrollW - clientW);
  if (maxScroll <= 2 || clientW <= 0) return 0;

  let actLeft = Number(activeEl.offsetLeft || 0);
  let actWidth = Number(activeEl.offsetWidth || 0);
  if (
    typeof activeEl.getBoundingClientRect === 'function' &&
    typeof trackEl.getBoundingClientRect === 'function'
  ) {
    const tRect = trackEl.getBoundingClientRect();
    const aRect = activeEl.getBoundingClientRect();
    if (tRect.width > 0 && aRect.width > 0) {
      actLeft = aRect.left - tRect.left + Number(trackEl.scrollLeft || 0);
      actWidth = aRect.width;
    }
  }
  const centerTarget = actLeft + actWidth / 2 - clientW / 2;
  // 避开左右渐隐遮罩带（左 18px / 右 26px），同时尽量将活动胶囊置中
  const minVisible = Math.max(0, actLeft + actWidth - clientW + 28);
  const maxVisible = Math.max(0, Math.min(maxScroll, actLeft - 20));
  const lo = Math.min(minVisible, maxVisible);
  const hi = Math.max(minVisible, maxVisible);
  return Math.round(Math.max(0, Math.min(maxScroll, Math.max(lo, Math.min(hi, centerTarget)))));
}

export function scrollActiveTabIntoView(trackEl, { smooth = false } = {}) {
  if (!trackEl) return false;
  if (typeof trackEl.__syncScrollFade === 'function') trackEl.__syncScrollFade();
  const act = typeof trackEl.querySelector === 'function' ? trackEl.querySelector('.on') : null;
  if (!act || Number(trackEl.clientWidth || 0) <= 0 || Number(trackEl.scrollWidth || 0) <= Number(trackEl.clientWidth || 0) + 2) {
    if (typeof trackEl.__syncScrollFade === 'function') trackEl.__syncScrollFade();
    return false;
  }
  const target = calcHorizontalTabScrollLeft(trackEl, act);
  if (smooth && typeof trackEl.scrollTo === 'function') {
    trackEl.scrollTo({ left: target, behavior: 'smooth' });
  } else {
    trackEl.scrollLeft = target;
  }
  if (typeof trackEl.__syncScrollFade === 'function') trackEl.__syncScrollFade();
  return true;
}

export function bindHorizontalScrollFade(trackEl, { scrollActiveIntoView = false } = {}) {
  if (!trackEl) return;
  const isDynamicPadTrack = trackEl.classList.contains('ctabs');
  const sync = () => {
    let rawOverflow = trackEl.scrollWidth - trackEl.clientWidth;
    if (isDynamicPadTrack && trackEl.classList.contains('is-overflow')) {
      const trackComputed = typeof getComputedStyle === 'function' ? getComputedStyle(trackEl) : null;
      const padRight = trackComputed ? parseFloat(trackComputed.paddingRight) || 0 : 0;
      rawOverflow = trackEl.scrollWidth - padRight - trackEl.clientWidth;
    }
    if (rawOverflow <= 2) {
      trackEl.classList.add('is-no-overflow');
      trackEl.classList.remove('is-overflow', 'is-scroll-mid', 'is-scroll-end');
      return;
    }
    trackEl.classList.remove('is-no-overflow');
    if (isDynamicPadTrack) trackEl.classList.add('is-overflow');
    const maxScroll = Math.max(0, trackEl.scrollWidth - trackEl.clientWidth);
    const sl = trackEl.scrollLeft;
    const atStart = sl <= 2;
    const atEnd = sl >= maxScroll - 2;
    trackEl.classList.toggle('is-scroll-mid', !atStart && !atEnd);
    trackEl.classList.toggle('is-scroll-end', atEnd);
  };
  trackEl.__syncScrollFade = sync;
  let hadVisibleWidth = Number(trackEl.clientWidth || 0) > 0;
  let pendingInitialAlign = Boolean(scrollActiveIntoView);
  const alignActive = (opts) => scrollActiveTabIntoView(trackEl, opts);
  trackEl.__alignActiveTab = alignActive;

  trackEl.addEventListener('scroll', sync, { passive: true });
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => {
      const cw = Number(trackEl.clientWidth || 0);
      sync();
      if (cw > 0 && (pendingInitialAlign || (!hadVisibleWidth && scrollActiveIntoView))) {
        pendingInitialAlign = false;
        hadVisibleWidth = true;
        alignActive();
      } else if (cw <= 0) {
        hadVisibleWidth = false;
      }
    });
    ro.observe(trackEl);
  }
  requestAnimationFrame(() => {
    sync();
    if (scrollActiveIntoView && Number(trackEl.clientWidth || 0) > 0) {
      pendingInitialAlign = false;
      hadVisibleWidth = true;
      alignActive();
    } else {
      sync();
    }
  });
}

let videoRecheckBusy = false;

export function attentionActionProps(item, dialog = null, fallback = '#/ops#card-alerts') {
  const recheck = item.repair_action === 'recheck';
  const canRepair = () => state.role === 'admin' && Boolean(state.csrfToken);
  const close = () => {
    if (dialog?.open) closeDialogWithAnimation(dialog);
  };
  const goToOps = () => {
    close();
    navigateTarget(item.target || fallback);
  };
  return {
    text: recheck && !canRepair() ? '查看运维' : item.cta_label_zh || '去处理',
    onClick: (event) => {
      if (!recheck || !canRepair()) return goToOps();
      if (videoRecheckBusy) return;
      return withBusyButton(event.currentTarget, '检测中…', async () => {
        videoRecheckBusy = true;
        let message = '复检请求失败，请在运维页重试';
        try {
          const { data } = await apiFetch('/api/ops/video-mode/recheck', {
            method: 'POST', body: { action: 'recheck' },
          });
          const checks = data?.snapshot?.mode_checks;
          if (data?.action === 'recheck' && data.state === 'ok' && Array.isArray(checks) && checks.length) {
            message = data.passed === true && checks.every(check => check?.ok === true) ? '' : '仍有组件未通过，请查看运维详情';
          }
        } catch (error) {
          message = formatActionErrorZh('视频复检', error);
        }
        try {
          const refreshed = await refreshFaults({ force: true });
          const stillBroken = state.attention?.human?.some(row => row.repair_action === 'recheck');
          if (message || !refreshed.ok || !Array.isArray(state.attention?.human) || stillBroken) {
            showToast(message || (stillBroken ? '仍有组件未通过，请查看运维详情' : '刷新失败，请在运维页核对'));
            return goToOps();
          }
          state.videoLastFailed = null;
          close();
          if (state.activeRoute === 'ops') await renderRoute({ preserveScroll: true });
          showToast('视频基础组件复检通过');
        } catch {
          showToast('刷新失败，请在运维页核对');
          return goToOps();
        } finally {
          videoRecheckBusy = false;
        }
      });
    },
  };
}

export function openFaultsDialog() {
  const dlg = document.getElementById('dlg-faults');
  const body = document.getElementById('dlg-faults-body');
  const foot = document.getElementById('dlg-faults-foot');
  const checkedEl = document.getElementById('dlg-faults-checked');
  if (!dlg || !body || !foot) return;

  const renderDlg = () => {
    const att = state.attention;
    const humanItems = Array.isArray(att?.human) ? att.human : [];
    const autoItems = Array.isArray(att?.auto) ? att.auto : [];
    const resolvedCnt = Number(att?.resolved_24h_count || 0);

    dlg.classList.toggle('has-human', humanItems.length > 0);
    if (checkedEl) {
      checkedEl.textContent = `最近巡检：${fmtHHMM(att?.checked_at || state.faults?.checked_at)}`;
    }

    body.replaceChildren();
    if (humanItems.length === 0) {
      body.appendChild(
        el('div', { class: 'att-clear-box dlg-faults-clear mb-12' }, [
          el('span', { class: 'dlg-faults-clear-ico', 'aria-hidden': 'true' }, [makeSvgIcon('shield')]),
          el('div', { class: 'dlg-faults-clear-copy' }, [
            el('strong', { class: 'dlg-faults-clear-title', text: '当前没有需要你亲自处理的卡点' }),
            el('span', {
              class: 'dlg-faults-clear-sub',
              text:
                autoItems.length > 0
                  ? `有 ${autoItems.length} 项正在由 AI / 系统定时自检与修复，恢复后会自动核销，无需操作。`
                  : '各通道、知识库与待发作品状态正常。',
            }),
          ]),
        ])
      );
    } else {
      body.appendChild(el('h4', { class: 'att-sec-label is-human', text: `需要你处理（${humanItems.length} 项）` }));
      body.appendChild(
        el(
          'div',
          { class: 'stack mb-12' },
          humanItems.map((item) =>
            el('div', { class: `fault-row ${item.severity === 'error' ? 'fault-red' : 'fault-orange'}` }, [
              el('div', { class: 'ops-row-body' }, [
                el('strong', { text: item.title_zh }),
                el('div', { class: 'muted', text: item.detail_zh || item.action_zh }),
              ]),
              el('button', {
                class: 'btn btn-sm btn-coral',
                type: 'button',
                ...attentionActionProps(item, dlg),
              }),
            ])
          )
        )
      );
    }

    if (autoItems.length > 0) {
      body.appendChild(
        el('h4', {
          class: 'att-sec-label is-auto',
          text: `AI 自动跟进中 · 无需操作（${autoItems.length} 项）`,
        })
      );
      body.appendChild(
        el(
          'div',
          { class: 'stack mb-8' },
          autoItems.slice(0, 6).map((item) =>
            el('div', { class: 'att-auto-row dlg-auto-item' }, [
              el('div', { class: 'dlg-auto-head' }, [
                el('strong', { class: 'dlg-auto-title', text: item.title_zh }),
                el('span', { class: 'att-auto-state', text: 'AI 处理中' }),
              ]),
              el('div', {
                class: 'dlg-auto-desc',
                text: item.action_zh || 'AI / 系统会自动处理，无需操作',
              }),
            ])
          )
        )
      );
    }

    if (resolvedCnt > 0) {
      body.appendChild(
        el('div', {
          class: 'dlg-faults-resolved muted',
          text: `最近 24 小时系统已自动修复并核销 ${resolvedCnt} 条提醒。`,
        })
      );
    }

    foot.replaceChildren(
      el('button', {
        class: `btn dlg-faults-primary ${humanItems.length > 0 ? 'btn-coral' : 'btn-ink'}`,
        type: 'button',
        text: '打开提醒中心',
        onClick: () => {
          closeDialogWithAnimation(dlg);
          navigateTarget('#/ops#card-alerts');
        },
      }),
      el('button', {
        class: 'btn dlg-faults-close',
        type: 'button',
        text: '关闭',
        onClick: () => closeDialogWithAnimation(dlg),
      })
    );
  };

  dlg.oncancel = (ev) => {
    ev.preventDefault();
    closeDialogWithAnimation(dlg);
  };
  dlg.onclick = (ev) => {
    if (ev.target === dlg) closeDialogWithAnimation(dlg);
  };
  attachSheetDragToDismiss(dlg, (opts) => closeDialogWithAnimation(dlg, opts));
  renderDlg();
  openModalDialog(dlg);
}

export function updateOpsNavBadge(badgeCount) {
  const count = Number(badgeCount || 0);
  updateMobileTabBadges({ ops: count });
  const opsLink = document.querySelector('#main-nav a[data-route="ops"]');
  if (!opsLink) return;
  getNavPureLabel(opsLink);
  opsLink.querySelectorAll('.nav-badge-count').forEach((n) => n.remove());
  if (count <= 0) {
    opsLink.classList.remove('has-nav-badge');
    return;
  }
  const badgeEl = el('span', {
    class: 'nav-badge-count',
    'aria-label': `${count} 项需要你处理`,
    text: count > 99 ? '99+' : String(count),
  });
  opsLink.classList.add('has-nav-badge');
  opsLink.appendChild(badgeEl);
}

function setLampButtonCopy(lampBtn, fullText, shortText) {
  if (!lampBtn) return;
  lampBtn.replaceChildren(
    el('span', { class: 'lamp-txt-full', text: fullText }),
    el('span', { class: 'lamp-txt-short', text: shortText })
  );
}

export function renderFaultBanner() {
  const lampBtn = document.getElementById('light-global');
  const banner = document.getElementById('fault-banner');
  if (!state.role) {
    if (banner) banner.classList.add('hidden');
    updateOpsNavBadge(0);
    return;
  }

  if (state.faultsFailed && !state.attention) {
    setLampButtonCopy(lampBtn, '状态获取失败，30 秒后重试', '异常');
    if (lampBtn) lampBtn.className = 'light lamp-grey light-btn';
    if (banner) banner.classList.add('hidden');
    updateOpsNavBadge(0);
    syncMobileTopbarGreet();
    return;
  }

  const att = state.attention;
  if (!att) {
    setLampButtonCopy(lampBtn, '正在巡检状态', '巡检');
    if (lampBtn) lampBtn.className = 'light lamp-grey light-btn';
    if (banner) banner.classList.add('hidden');
    updateOpsNavBadge(0);
    syncMobileTopbarGreet();
    return;
  }

  const humanList = Array.isArray(att.human) ? att.human : [];
  const autoList = Array.isArray(att.auto) ? att.auto : [];
  const badge = Number(att.badge || humanList.length || 0);
  updateOpsNavBadge(badge);

  let lampCls = 'lamp-green';
  let lampTxt = '一切正常';
  let lampShortTxt = '正常';
  if (badge > 0) {
    lampCls = 'lamp-red';
    lampTxt = `${badge} 项待你处理`;
    lampShortTxt = `${badge} 卡点`;
  } else if (autoList.length > 0) {
    lampCls = 'lamp-green';
    lampTxt = `AI 处理中 ${autoList.length}`;
    lampShortTxt = '正常';
  }
  setLampButtonCopy(lampBtn, lampTxt, lampShortTxt);
  if (lampBtn) lampBtn.className = `light ${lampCls} light-btn`;
  syncMobileTopbarGreet();

  const urgentHuman = humanList.filter((it) => it.severity === 'error');
  if (urgentHuman.length === 0) {
    if (banner) {
      banner.classList.add('hidden');
      banner.replaceChildren();
    }
    return;
  }

  if (!banner) return;
  banner.classList.remove('hidden');
  banner.classList.remove('orange-only');
  banner.classList.add('fault-compact');
  banner.replaceChildren();

  const topHuman = urgentHuman[0];
  banner.appendChild(
    el('div', { class: 'fault-row fault-red fault-row-compact' }, [
      el('span', { class: 'fault-msg-single', text: topHuman.title_zh }),
      el('div', { class: 'flex-row' }, [
        humanList.length > 1
          ? el('button', {
              class: 'btn btn-sm',
              type: 'button',
              text: `全部 ${humanList.length} 项`,
              onClick: () => openFaultsDialog(),
            })
          : null,
        el('button', {
          class: 'btn btn-sm',
          type: 'button',
          ...attentionActionProps(topHuman),
        }),
      ]),
    ])
  );
}

export async function refreshFaults({ force = false } = {}) {
  if (!state.role) return { ok: false, error: null };
  const qs = force ? '?force=1' : '';
  const [attRes, faultsRes] = await Promise.allSettled([
    apiFetch(`/api/ops/attention${qs}`),
    apiFetch(`/api/ops/faults${qs}`),
  ]);
  if (attRes.status === 'fulfilled' && attRes.value?.data) {
    state.attention = attRes.value.data;
    state.faultsFailed = false;
  }
  if (faultsRes.status === 'fulfilled' && faultsRes.value?.data) {
    state.faults = faultsRes.value.data;
    state.faultsFailed = false;
  }
  let firstErr = null;
  const anyErr =
    attRes.status === 'rejected'
      ? attRes.reason
      : faultsRes.status === 'rejected'
        ? faultsRes.reason
        : null;
  if (attRes.status === 'rejected' && faultsRes.status === 'rejected') {
    state.faultsFailed = true;
    firstErr = attRes.reason || faultsRes.reason || null;
  }
  renderFaultBanner();
  return { ok: !state.faultsFailed && !anyErr, error: firstErr || anyErr };
}

export function updateChrome() {
  const topbar = document.getElementById('topbar');
  const lightRole = document.getElementById('light-role');
  const mobileRefresh = document.getElementById('m-btn-refresh');

  if (!state.role) {
    if (topbar) topbar.classList.add('hidden');
    document.getElementById('fault-banner')?.classList.add('hidden');
    syncMobileTabbar('');
    return;
  }
  if (topbar) topbar.classList.remove('hidden');
  if (mobileRefresh) {
    mobileRefresh.classList.toggle('hidden', state.role !== 'admin');
  }

  const { route } = parseHash();
  const normalizedRoute = normalizeRouteAlias(route);
  const activeRoute = pagerState.active && normalizedRoute === 'qa' ? 'inspirations' : normalizedRoute;
  const nav = document.getElementById('main-nav');
  const navHighlightRoute =
    pagerState.active && activeRoute === 'inspirations' && state.topicTab === 'qa'
      ? 'qa'
      : activeRoute;
  for (const a of document.querySelectorAll('#main-nav a')) {
    const isAct = a.getAttribute('data-route') === navHighlightRoute;
    a.classList.toggle('on', isAct);
  }
  if (pagerState.active) {
    const activeIdx = TOP_TABS.indexOf(activeRoute);
    if (activeIdx >= 0) {
      updateStickyIndicator(activeIdx, { syncNavScroll: true });
    }
  } else {
    const activeIdx = DESKTOP_ROUTES.indexOf(activeRoute);
    if (nav && activeIdx >= 0 && nav.scrollWidth > nav.clientWidth + 2) {
      const targetLeft = calcNavTargetScrollLeft(nav, activeIdx, DESKTOP_ROUTES);
      if (typeof nav.scrollTo === 'function') {
        nav.scrollTo({ left: targetLeft, behavior: 'smooth' });
      } else {
        nav.scrollLeft = targetLeft;
      }
    }
  }
  requestAnimationFrame(syncNavScrollFade);

  if (lightRole) {
    lightRole.textContent = state.role === 'admin' ? '管理员' : '只读模式';
    lightRole.className = state.role === 'admin' ? 'light' : 'light warn';
  }
  syncMobileTabbar(activeRoute);
  syncMobileTopbarGreet();
  renderFaultBanner();
}

export async function openActionsDialog() {
  const dlg = document.getElementById('dlg-actions');
  const body = document.getElementById('dlg-actions-body');
  if (!dlg || !body) return;
  body.replaceChildren(el('div', { class: 'muted', text: '正在读取最近操作…' }));
  openModalDialog(dlg);
  try {
    const { data } = await apiFetch('/api/ops/actions');
    const items = data.items || [];
    if (!items.length) {
      body.replaceChildren(makeEmpty('暂无操作记录', '在工作台点击修复、检测、刷新或改状态后会记录在这里（最多 32 条）。'));
      return;
    }
    body.replaceChildren(
      el(
        'div',
        { class: 'stack' },
        items.map((a) =>
          el('div', { class: 'row-item' }, [
            el('div', null, [
              el('strong', { text: formatOpsActionTitle(a) }),
              el('div', { class: 'muted', text: `${fmtTime(a.started_at)} · ${a.message_zh || ''}` }),
            ]),
            el('span', {
              class: `chip ${a.ok === true ? 'chip-green' : a.ok === false ? 'chip-red' : 'chip-info'}`,
              text: a.ok === true ? '成功' : a.ok === false ? '失败' : '进行中',
            }),
          ])
        )
      )
    );
  } catch (err) {
    body.replaceChildren(el('div', { class: 'text-danger', text: err.message || '读取失败' }));
  }
}

export async function checkAuth() {
  try {
    const { data } = await apiFetch('/api/auth/me');
    state.role = data.role;
    state.csrfToken = data.csrf_token;
    return true;
  } catch {
    shellHooks.resetVideoKeywordsState();
    state.role = null;
    state.csrfToken = null;
    return false;
  }
}
