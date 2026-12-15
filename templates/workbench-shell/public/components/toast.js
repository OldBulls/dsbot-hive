/**
 * 底部 Toast 反馈与 Top Layer 弹层托管（通用组件层）
 * - 支持 popover="manual" 与 Element.moveBefore() 原子迁移，保持 :popover-open 不重播入场动画
 * - 含静态演示页 #toast-host 栈式回退
 */
import { el } from './dom.js';

export const modalDialogStack = [];
const toastTrackedDialogs = new WeakSet();
let toastElRef = null;
let toastTimer = null;

const TOAST_COPY = {
  '链接已复制，可在电脑上打开': '链接已复制',
  '依赖重新检测完成': '检测完成',
  '依赖体检未通过，已保持原来的模式不变': '体检未通过，已回滚',
  '已生成对应系统的安装指引': '安装指引已生成',
  '临时文件清理完成': '清理完成',
  '作品已上线，如需补录或更新播放/点赞/评论可展开': '已上线，可补录数据',
  '复制失败，请长按链接手动复制': '复制失败，请手动复制',
  '每日上限请填 1 到 999 的整数': '上限需为 1–999',
  '请先粘贴视频分享链接': '请先粘贴链接',
  '点名失败，请检查链接': '点名失败，请查链接',
};

function toastToneOf(msg) {
  const text = String(msg || '');
  if (/失败|错误|未通过|异常|禁止|不能|超时/.test(text)) return 'error';
  if (/已|完成|正常|成功|复制/.test(text)) return 'ok';
  return 'info';
}

function toastText(msg) {
  const raw = String(msg || '').replace(/\s+/g, ' ').trim();
  const direct = TOAST_COPY[raw];
  if (direct) return direct;
  return raw;
}

function supportsToastPopover(node) {
  return Boolean(node && typeof node.showPopover === 'function' && typeof node.hidePopover === 'function');
}

function isToastPopoverOpen(t) {
  if (!supportsToastPopover(t)) return false;
  try {
    return t.matches(':popover-open');
  } catch {
    return false;
  }
}

function hideToastPopover(t) {
  if (!supportsToastPopover(t)) return;
  try {
    if (t.matches(':popover-open')) t.hidePopover();
  } catch {
    // 忽略浏览器重复隐藏状态异常
  }
}

// 幂等打开 popover：已在打开态时不先关再开，避免重放 toast 入场动画
function showToastPopover(t) {
  if (!supportsToastPopover(t)) return;
  try {
    if (!t.matches(':popover-open')) t.showPopover();
  } catch {
    // 非 Top Layer 环境自动降级为 fixed + 顶层 dialog 子节点
  }
}

// 优先用 Element.moveBefore() 原子迁移 #toast，保持 :popover-open 不断开、不重播入场动画；
// 老浏览器不支持 moveBefore 时自动降级为 hidePopover → appendChild（由调用方按需补 show）
function moveToastTo(host) {
  const t = toastElRef || document.getElementById('toast');
  if (!t || !host || t.parentNode === host) return t;
  if (typeof host.moveBefore === 'function' && t.parentNode) {
    try {
      host.moveBefore(t, null);
      return t;
    } catch {
      // 跨文档或受限环境自动降级
    }
  }
  hideToastPopover(t);
  host.appendChild(t);
  return t;
}

function getTopOpenDialog() {
  for (let i = modalDialogStack.length - 1; i >= 0; i -= 1) {
    const dlg = modalDialogStack[i];
    if (dlg && dlg.open && document.contains(dlg)) return dlg;
    modalDialogStack.splice(i, 1);
  }
  const openDialogs = document.querySelectorAll('dialog[open]');
  return openDialogs.length ? openDialogs[openDialogs.length - 1] : null;
}

function ensureToastEl() {
  let t = document.getElementById('toast') || toastElRef;
  if (!t) {
    t = el('div', {
      id: 'toast',
      class: 'toast hidden',
      popover: 'manual',
      role: 'status',
      'aria-live': 'polite',
    });
  } else if (!t.hasAttribute('popover')) {
    t.setAttribute('popover', 'manual');
  }
  if (!t.isConnected && document.body) {
    document.body.appendChild(t);
  }
  toastElRef = t;
  return t;
}

function isToastVisible(t) {
  return Boolean(t && !t.classList.contains('hidden'));
}

export function trackDialogForToast(dlg) {
  if (!dlg || toastTrackedDialogs.has(dlg)) return;
  toastTrackedDialogs.add(dlg);
  dlg.addEventListener('close', () => {
    const idx = modalDialogStack.indexOf(dlg);
    if (idx >= 0) modalDialogStack.splice(idx, 1);
    const t = toastElRef || document.getElementById('toast');
    if (!t) return;
    if (isToastVisible(t)) {
      syncToastHost({ show: !isToastPopoverOpen(t) });
    } else if (t.parentNode !== document.body && document.body) {
      moveToastTo(document.body);
    }
  });
}

export function registerModalDialogInStack(dlg) {
  if (!dlg) return;
  const idx = modalDialogStack.indexOf(dlg);
  if (idx >= 0) modalDialogStack.splice(idx, 1);
  modalDialogStack.push(dlg);
  trackDialogForToast(dlg);
  const t = toastElRef || document.getElementById('toast');
  if (isToastVisible(t)) {
    syncToastHost({ show: !isToastPopoverOpen(t) });
  }
}

// 将 #toast 挂载到当前最顶层 open dialog（避开 modal inert）并用 popover="manual" 推至 Top Layer 栈顶
export function syncToastHost({ show = false } = {}) {
  const t = ensureToastEl();
  const topDlg = getTopOpenDialog();
  if (topDlg) trackDialogForToast(topDlg);
  const targetHost = topDlg || document.body;
  if (!targetHost) return t;
  moveToastTo(targetHost);
  if (show && !isToastPopoverOpen(t)) {
    showToastPopover(t);
  }
  return t;
}

// 在弹窗清空子节点或移除前先把 #toast 原子迁出，保持 popover 打开不重放动画
export function rescueToastFromDialog(dlg) {
  const t = toastElRef || document.getElementById('toast');
  if (!t || !dlg || !dlg.contains(t)) return false;
  const wasVisible = isToastVisible(t);
  if (document.body) moveToastTo(document.body);
  return wasVisible;
}

// 弹窗重绘或关闭完成后按需把 #toast 迁回顶层宿主；若仍处于 :popover-open 则不重复 show
export function restoreToastAfterDialogMutation(hadToast) {
  if (!hadToast) return;
  const t = toastElRef || document.getElementById('toast');
  if (!t || !isToastVisible(t)) return;
  syncToastHost({ show: !isToastPopoverOpen(t) });
}

export function hideToast() {
  clearTimeout(toastTimer);
  toastTimer = null;
  const t = toastElRef || document.getElementById('toast');
  if (!t) return;
  t.classList.add('hidden');
  hideToastPopover(t);
  if (document.body && t.parentNode !== document.body) {
    moveToastTo(document.body);
  }
}

function ensureFallbackToastHost() {
  let host = document.getElementById('toast-host');
  if (host) return host;
  host = el('div', { class: 'toast-host', id: 'toast-host', attrs: { 'aria-live': 'polite' } });
  document.body.appendChild(host);
  return host;
}

export function showToast(msg, opts = null) {
  const text = toastText(msg);
  if (!text) return () => {};
  // 若页面存在 #toast-host 且没有 #toast（如静态演示页），走轻量栈式提示
  if (document.getElementById('toast-host') && !document.getElementById('toast')) {
    const host = ensureFallbackToastHost();
    const item = el('div', { class: 'toast-msg', text });
    host.appendChild(item);
    const ms = Math.max(600, Number(opts?.timeout) || 2400);
    const timer = setTimeout(() => item.remove(), ms);
    return () => {
      clearTimeout(timer);
      item.remove();
    };
  }
  const t = ensureToastEl();
  if (!t) return () => {};
  const tone = toastToneOf(text);
  t.replaceChildren(
    el('span', { class: 'toast-ico', 'aria-hidden': 'true', text: tone === 'error' ? '!' : tone === 'ok' ? '✓' : 'i' }),
    el('span', { class: 'toast-text', text })
  );
  t.className = `toast is-${tone}`;
  t.classList.remove('hidden');
  t.onclick = (ev) => {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    hideToast();
  };
  syncToastHost({ show: true });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => hideToast(), 2400);
  return hideToast;
}
