/**
 * 通用分页组件（全站唯一实现）
 *
 * 规则：
 * - 只有 1 页时返回 null，不占位、不留空白；
 * - 页码只显示「当前 / 总页」，绝不拼一长串数字、绝不省略号截断；
 * - 翻页后等 DOM 落地再滚回列表顶部（双 rAF + auto，不用 smooth，避免被重渲染打断）；
 * - 每页条数可选项由调用方给，默认 10 / 20 / 50。
 */
import { el } from './dom.js';

export const DEFAULT_PAGE_SIZE_OPTIONS = [10, 20, 50];

export function pagerModel({ total = 0, page = 1, pageSize = 10 } = {}) {
  const safeSize = Math.max(1, Math.floor(Number(pageSize) || 10));
  const safeTotal = Math.max(0, Math.floor(Number(total) || 0));
  const pages = Math.max(1, Math.ceil(safeTotal / safeSize));
  const rawPage = Math.floor(Number(page) || 1);
  const current = Math.min(Math.max(1, rawPage), pages);
  return {
    total: safeTotal,
    pageSize: safeSize,
    pages,
    page: current,
    canPrev: current > 1,
    canNext: current < pages,
    visible: pages > 1,
    from: safeTotal === 0 ? 0 : (current - 1) * safeSize + 1,
    to: Math.min(safeTotal, current * safeSize),
  };
}

function stickyOffset() {
  const head = document.querySelector('.topbar');
  const h = head ? head.getBoundingClientRect().height : 0;
  return Math.round(Number(h) || 0) + 12;
}

/** 新 DOM 落地后再滚，别在旧节点上量位置。 */
export function scrollToListTop(target) {
  if (!target) return;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const node = typeof target === 'string' ? document.querySelector(target) : target;
      if (!node) return;
      const offset = stickyOffset();
      let scroller = node.parentElement;
      while (scroller && scroller !== document.body) {
        const scrollerStyle = getComputedStyle(scroller);
        if (/(auto|scroll)/.test(scrollerStyle.overflowY) && scroller.scrollHeight > scroller.clientHeight + 4) {
          const delta = node.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
          scroller.scrollTop = Math.max(0, scroller.scrollTop + delta - offset);
          return;
        }
        scroller = scroller.parentElement;
      }
      const top = node.getBoundingClientRect().top + window.scrollY - offset;
      window.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
    })
  );
}

/**
 * @param {object} opts
 * @param {number} opts.total        总条数
 * @param {number} opts.page         当前页（从 1 开始）
 * @param {number} opts.pageSize     每页条数
 * @param {Function} opts.onChange   ({ page, pageSize }) => void
 * @param {number[]} [opts.pageSizeOptions]
 * @param {Element|string} [opts.scrollTarget] 翻页后要滚到的列表容器
 * @param {boolean} [opts.showSizeSelect]
 * @returns {HTMLElement|null} 只有 1 页时返回 null
 */
export function renderPager({
  total = 0,
  page = 1,
  pageSize = 10,
  onChange = () => {},
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
  scrollTarget = null,
  showSizeSelect = true,
} = {}) {
  const model = pagerModel({ total, page, pageSize });
  if (!model.visible) return null;

  const emit = (nextPage, nextSize) => {
    onChange({ page: nextPage, pageSize: nextSize });
    if (scrollTarget) scrollToListTop(scrollTarget);
  };

  const wrap = el('div', { class: 'ui-pager', role: 'navigation', attrs: { 'aria-label': '列表分页' } });
  wrap.appendChild(el('span', { class: 'ui-pager-meta', text: `共 ${model.total} 条` }));

  const btnWrap = el('div', 'ui-pager-btns');

  if (showSizeSelect && Array.isArray(pageSizeOptions) && pageSizeOptions.length > 0) {
    const size = el('select', { class: 'ui-pager-size', attrs: { 'aria-label': '每页条数' } });
    for (const option of pageSizeOptions) {
      const value = String(option);
      const opt = el('option', { text: `${value} 条/页`, attrs: { value } });
      if (Number(option) === model.pageSize) opt.selected = true;
      size.appendChild(opt);
    }
    size.addEventListener('change', () => {
      const nextSize = Number(size.value) || model.pageSize;
      emit(1, nextSize);
    });
    btnWrap.appendChild(size);
  }

  const prev = el('button', { class: 'btn btn-sm ui-pager-btn', type: 'button', text: '上一页' });
  prev.disabled = !model.canPrev;
  prev.addEventListener('click', () => {
    if (!model.canPrev) return;
    emit(model.page - 1, model.pageSize);
  });

  const next = el('button', { class: 'btn btn-sm ui-pager-btn', type: 'button', text: '下一页' });
  next.disabled = !model.canNext;
  next.addEventListener('click', () => {
    if (!model.canNext) return;
    emit(model.page + 1, model.pageSize);
  });

  btnWrap.appendChild(prev);
  btnWrap.appendChild(el('span', { class: 'ui-pager-page', text: `${model.page} / ${model.pages}` }));
  btnWrap.appendChild(next);
  wrap.appendChild(btnWrap);
  return wrap;
}
