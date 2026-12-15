/**
 * 空态 / 错误态 / 骨架屏（通用组件层）
 */
import { el } from './dom.js';

export function makeEmpty(title, subtitle) {
  return el('div', { class: 'empty' }, [el('strong', { text: title }), el('div', { class: 'muted', text: subtitle })]);
}

export function renderEmpty({ title = '暂无数据', desc = '', actionLabel = '', onAction = null } = {}) {
  const box = el('div', { class: 'state-box', role: 'status' }, [
    el('strong', { class: 'state-title', text: title }),
  ]);
  if (desc) box.appendChild(el('span', { class: 'state-desc', text: desc }));
  if (actionLabel && typeof onAction === 'function') {
    const btn = el('button', { class: 'btn btn-sm state-action', type: 'button', text: actionLabel });
    btn.addEventListener('click', onAction);
    box.appendChild(btn);
  }
  return box;
}

export function renderError({ title = '加载失败', desc = '请稍后重试', retryLabel = '重新加载', onRetry = null } = {}) {
  const box = el('div', { class: 'state-box is-error', role: 'alert' }, [
    el('strong', { class: 'state-title', text: title }),
    el('span', { class: 'state-desc', text: desc }),
  ]);
  if (retryLabel && typeof onRetry === 'function') {
    const btn = el('button', { class: 'btn btn-sm state-action', type: 'button', text: retryLabel });
    btn.addEventListener('click', onRetry);
    box.appendChild(btn);
  }
  return box;
}

export function renderSkeleton(lines = 3) {
  const box = el('div', { class: 'skeleton', attrs: { 'aria-hidden': 'true' } });
  const count = Math.max(1, Math.floor(Number(lines) || 3));
  for (let i = 0; i < count; i += 1) {
    const cls = i === 0 ? 'skeleton-line is-title' : i === count - 1 ? 'skeleton-line is-short' : 'skeleton-line';
    box.appendChild(el('div', cls));
  }
  return box;
}
