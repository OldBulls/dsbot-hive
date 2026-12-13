/**
 * 顶部 Tabbar（通用组件）
 *
 * 六个入口只是「默认配置」：label + route + icon + 可选徽标，调用方随便增删改名。
 * 内置能力：
 * - 激活态胶囊（深色药丸，随选中项移动，纯 class 切换，零内联样式）；
 * - 横向滚动 + scroll-snap 吸附，选中项自动居中跟随，两侧渐隐提示可滚动；
 * - 手机端整体降为一条可横滑胶囊条（38px 命中高度）；
 * - 徽标计数为 0 时自动隐藏，徽标绝对定位在右上角，绝不与文字粘连。
 */
import { el } from './dom.js';

/** 内容型工作台的默认六入口（可整体替换）。 */
export const DEFAULT_TABS = Object.freeze([
  { id: 'today', label: '今日作战台', route: '#/today', icon: 'sun' },
  { id: 'works', label: '内容与把关', route: '#/works', icon: 'layers' },
  { id: 'calendar', label: '发稿排期', route: '#/calendar', icon: 'calendar' },
  { id: 'ideas', label: '选题弹药库', route: '#/ideas', icon: 'list' },
  { id: 'zhihu', label: '知乎与线索', route: '#/zhihu', icon: 'chat' },
  { id: 'ops', label: '通道与运维', route: '#/ops', icon: 'wrench' },
]);

const ICON_PATHS = {
  sun: ['M12 4.5v2.2M12 17.3v2.2M4.5 12h2.2M17.3 12h2.2M6.7 6.7l1.6 1.6M15.7 15.7l1.6 1.6M17.3 6.7l-1.6 1.6M8.3 15.7l-1.6 1.6'],
  layers: ['M12 4l8 4.2-8 4.2-8-4.2L12 4z', 'M4 12.4l8 4.2 8-4.2', 'M4 16.4l8 4.2 8-4.2'],
  calendar: ['M5 6.5h14v13H5z', 'M8 4.2v3.2M16 4.2v3.2', 'M5 10.6h14'],
  list: ['M6.5 7.5h11M6.5 12h11M6.5 16.5h7'],
  chat: ['M4.8 6.2h14.4v10.2H12l-4.6 3.2v-3.2H4.8z'],
  wrench: ['M14.6 5.2a4 4 0 105.2 5.2L13 17.2l-2.2-2.2 4.8-4.8-1-5z', 'M8.2 15.8l-3 3'],
  dot: ['M12 13a1 1 0 100-2 1 1 0 000 2z'],
};

const SVG_NS = ['http', '://', 'www.w3.org', '/2000/svg'].join('');

function renderIcon(name) {
  const paths = ICON_PATHS[name] || ICON_PATHS.dot;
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

/**
 * @param {object} opts
 * @param {Array} [opts.tabs]      tab 定义数组（默认 DEFAULT_TABS 六入口）
 * @param {string} [opts.active]   初始选中 id
 * @param {(tab:object)=>void} [opts.onSelect]
 * @param {string} [opts.ariaLabel]
 */
export function createTabBar({ tabs = DEFAULT_TABS, active = '', onSelect = null, ariaLabel = '主导航' } = {}) {
  let model = normalizeTabs(tabs);
  let activeId = model.some((t) => t.id === active) ? active : model[0]?.id || '';
  const badgeNodes = new Map();
  const tabNodes = new Map();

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
    // 居中，同时保留 16px 安全边距，最右一项也不会被裁掉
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
      btn.appendChild(el('span', { class: 'tabbar-icon' }, [renderIcon(tab.icon)]));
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
    get tabs() {
      return model.map((t) => ({ ...t }));
    },
    setActive,
    setTabs,
    setBadge,
    centerActive,
  };
}
