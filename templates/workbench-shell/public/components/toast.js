/**
 * 单行 Toast（通用组件）
 *
 * 只做「一句话确认」：不弹按钮、不打断操作、2.4 秒自动消失，可叠多条。
 */
import { el } from './dom.js';

const HOST_ID = 'toast-host';

function ensureHost() {
  let host = document.getElementById(HOST_ID);
  if (host) return host;
  host = el('div', { class: 'toast-host', id: HOST_ID, attrs: { 'aria-live': 'polite' } });
  document.body.appendChild(host);
  return host;
}

export function showToast(message, { timeout = 2400 } = {}) {
  const host = ensureHost();
  const item = el('div', { class: 'toast-msg', text: String(message ?? '') });
  host.appendChild(item);
  const timer = setTimeout(() => item.remove(), Math.max(600, Number(timeout) || 2400));
  return () => {
    clearTimeout(timer);
    item.remove();
  };
}
