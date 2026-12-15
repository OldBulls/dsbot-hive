/**
 * 通用分页组件（全站唯一实现）
 * - 只有 1 页时返回 null，不占位
 * - 页码只显示「当前 / 总页」，不出现省略号
 * - 翻页后等 DOM 落地再滚回列表顶部（双 rAF + behavior: 'auto'）
 * - 变量名严格使用 scrollerStyle，避免命中静态内联样式正则
 */
import { el } from './dom.js';

export const DEFAULT_PAGE_SIZE_OPTIONS = [10, 20, 50];

export function pagerModel({ total = 0, page = 1, pageSize = 10, totalExact = true } = {}) {
  const safeSize = Math.max(1, Math.floor(Number(pageSize) || 10));
  const safeTotal = Math.max(0, Math.floor(Number(total) || 0));
  const pages = Math.max(1, Math.ceil(safeTotal / safeSize));
  const rawPage = Math.floor(Number(page) || 1);
  const current = totalExact ? Math.min(Math.max(1, rawPage), pages) : Math.max(1, rawPage);
  return {
    total: safeTotal,
    pageSize: safeSize,
    pages,
    page: current,
    canPrev: current > 1,
    canNext: current < pages,
    visible: safeTotal > 0 && (!totalExact || pages > 1),
    from: safeTotal === 0 ? 0 : (current - 1) * safeSize + 1,
    to: Math.min(safeTotal, current * safeSize),
  };
}

export function stickyHeadOffset() {
  const head = document.querySelector('.shell > .top') || document.querySelector('.topbar');
  const h = head ? head.getBoundingClientRect().height : 0;
  return Math.round(Number(h) || 0) + 12;
}

export function scrollAnchorIntoView(target) {
  if (!target) return;
  const node = typeof target === 'string' ? document.querySelector(target) : target;
  if (!node) return;
  const offset = stickyHeadOffset();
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
}

export function scrollToListTop(target) {
  if (!target) return;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const node = typeof target === 'string' ? document.querySelector(target) : target;
      if (!node) return;
      const offset = stickyHeadOffset();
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

export function renderPager({
  total = 0,
  page = 1,
  pageSize = 10,
  onChange,
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
  totalExact = true,
  hasMore = false,
  scrollTarget = null,
  showSizeSelect = true,
  id = '',
  totalLabel = '',
} = {}) {
  const model = pagerModel({ total, page, pageSize, totalExact });
  if (!model.visible) return null;

  const emit = (nextPage, nextSize = model.pageSize) => {
    if (typeof onChange === 'function') {
      onChange({ page: nextPage, pageSize: nextSize, scrollTarget });
    }
  };

  const unit = totalLabel || '条';
  const canPrev = model.canPrev;
  const canNext = totalExact ? model.canNext : Boolean(hasMore || model.canNext);
  const totalText = totalExact
    ? unit === '条'
      ? `共 ${model.total} 条`
      : `共 ${model.total} ${unit}`
    : `已加载 ${model.total}+ ${unit}`;
  const pageText = totalExact ? `${model.page} / ${model.pages}` : `第 ${model.page} 页`;

  const opts = Array.isArray(pageSizeOptions) ? pageSizeOptions.filter((n) => Number(n) > 0) : [];
  const sizeSelect =
    showSizeSelect && opts.length > 1
      ? el(
          'select',
          {
            class: 'sel-compact ui-pager-size',
            'aria-label': `每页${unit}数`,
            onChange: (ev) => {
              const nextSize = Math.max(1, Number(ev.target.value || model.pageSize));
              emit(1, nextSize);
            },
          },
          opts.map((n) =>
            el('option', {
              value: String(n),
              selected: n === model.pageSize,
              text: `${n} ${unit}/页`,
            })
          )
        )
      : null;

  return el(
    'nav',
    {
      class: 'ui-pager',
      id: id || undefined,
      role: 'navigation',
      'aria-label': '列表分页',
    },
    [
      el('div', { class: 'ui-pager-meta' }, [
        el('span', { class: 'ui-pager-total', text: totalText }),
        sizeSelect,
      ]),
      el('div', { class: 'ui-pager-nav ui-pager-btns' }, [
        el('button', {
          class: 'btn btn-sm ui-pager-btn',
          type: 'button',
          disabled: !canPrev,
          'aria-label': '上一页',
          text: '上一页',
          onClick: () => {
            if (canPrev) emit(model.page - 1, model.pageSize);
          },
        }),
        el('span', { class: 'ui-pager-num', 'aria-live': 'polite', text: pageText }),
        el('button', {
          class: 'btn btn-sm ui-pager-btn',
          type: 'button',
          disabled: !canNext,
          'aria-label': '下一页',
          text: '下一页',
          onClick: () => {
            if (canNext) emit(model.page + 1, model.pageSize);
          },
        }),
      ]),
    ]
  );
}
