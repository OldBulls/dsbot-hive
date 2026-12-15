/**
 * 对话框与底部抽屉（通用组件层）
 * - 统一原生 <dialog> 顶层弹层，支持桌面居中弹层与手机端上滑/下拉关闭手势（WAAPI，零内联样式）
 * - 自动协调 Toast top-layer 挂载，避免遮挡
 */
import { el, cancelAnimSafe, applyPersistentKeyframes } from './dom.js';
import { modalDialogStack, trackDialogForToast, syncToastHost, rescueToastFromDialog, restoreToastAfterDialogMutation } from './toast.js';

export const closingDialogs = new WeakMap();
const sheetDragBound = new WeakSet();

export function prefersReducedMotion() {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function isSheetDragViewport() {
  if (typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(pointer: coarse)').matches || window.matchMedia('(max-width: 679px)').matches;
}

export function cancelDialogClosing(dlg) {
  if (!dlg) return;
  const st = closingDialogs.get(dlg);
  if (st) {
    window.clearTimeout(st.timer);
    dlg.removeEventListener('animationend', st.onAnimEnd);
    cancelAnimSafe(st.dragExitAnim);
    closingDialogs.delete(dlg);
  }
  dlg.classList.remove('is-closing');
}

export function closeDialogWithAnimation(
  dlg,
  { remove = false, onClosed = null, immediate = false, fromDragY = 0, heldAnim = null } = {}
) {
  if (!dlg) {
    if (typeof onClosed === 'function') onClosed();
    return;
  }
  const existing = closingDialogs.get(dlg);
  if (existing) {
    if (remove) existing.remove = true;
    if (typeof onClosed === 'function') existing.callbacks.push(onClosed);
    return;
  }

  const hadToast = rescueToastFromDialog(dlg);

  const finalize = () => {
    const st = closingDialogs.get(dlg);
    if (st) {
      window.clearTimeout(st.timer);
      dlg.removeEventListener('animationend', st.onAnimEnd);
      cancelAnimSafe(st.dragExitAnim);
      closingDialogs.delete(dlg);
    }
    cancelAnimSafe(heldAnim);
    dlg.classList.remove('is-closing');
    if (dlg.open) dlg.close();
    const shouldRemove = st ? st.remove : remove;
    if (shouldRemove && dlg.isConnected) dlg.remove();
    restoreToastAfterDialogMutation(hadToast);
    const cbs = st ? st.callbacks : typeof onClosed === 'function' ? [onClosed] : [];
    for (const cb of cbs) {
      try {
        cb();
      } catch {
        // ignore callback error
      }
    }
  };

  if (!dlg.open || immediate || prefersReducedMotion()) {
    cancelAnimSafe(heldAnim);
    finalize();
    return;
  }

  const stateEntry = {
    remove: Boolean(remove),
    callbacks: typeof onClosed === 'function' ? [onClosed] : [],
    timer: 0,
    dragExitAnim: null,
    onAnimEnd: (ev) => {
      if (ev.target !== dlg) return;
      finalize();
    },
  };
  closingDialogs.set(dlg, stateEntry);
  dlg.classList.add('is-closing');

  if (fromDragY > 0 && typeof dlg.animate === 'function') {
    const exitAnim = dlg.animate(
      [
        { transform: `translateY(${fromDragY.toFixed(1)}px)`, opacity: 1 },
        { transform: `translateY(${(fromDragY + 120).toFixed(1)}px)`, opacity: 0 },
      ],
      { duration: 180, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' }
    );
    cancelAnimSafe(heldAnim);
    stateEntry.dragExitAnim = exitAnim;
    exitAnim.onfinish = () => finalize();
  } else {
    cancelAnimSafe(heldAnim);
    dlg.addEventListener('animationend', stateEntry.onAnimEnd);
  }

  // 220ms 兜底超时（覆盖 180ms 动画 + 帧抖动余量），防止 animationend 丢失卡死
  stateEntry.timer = window.setTimeout(finalize, 220);
}

export function attachSheetDragToDismiss(dlg, onDismiss) {
  if (!dlg || sheetDragBound.has(dlg)) return;
  sheetDragBound.add(dlg);
  let active = false;
  let pointerId = null;
  let startY = 0;
  let startTime = 0;
  let lastY = 0;
  let lastTime = 0;
  let velocityY = 0;
  let curDy = 0;
  let dragAnim = null;

  const setSheetOffset = (dy) => {
    curDy = dy;
    dragAnim = applyPersistentKeyframes(dlg, dragAnim, {
      transform: `translateY(${dy.toFixed(1)}px)`,
    });
  };

  const resetSheetDrag = ({ animate = false } = {}) => {
    const fromY = curDy;
    active = false;
    pointerId = null;
    curDy = 0;
    const prevAnim = dragAnim;
    dragAnim = null;
    if (animate && fromY > 0 && typeof dlg.animate === 'function' && !prefersReducedMotion()) {
      const spring = dlg.animate(
        [{ transform: `translateY(${fromY.toFixed(1)}px)` }, { transform: 'translateY(0px)' }],
        { duration: 200, easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)' }
      );
      cancelAnimSafe(prevAnim);
      spring.onfinish = () => cancelAnimSafe(spring);
      return;
    }
    cancelAnimSafe(prevAnim);
  };

  dlg.addEventListener('pointerdown', (ev) => {
    if (!dlg.open || dlg.classList.contains('is-closing')) return;
    if (!isSheetDragViewport()) return;
    const handle = ev.target instanceof Element ? ev.target.closest('.sheet-handle') : null;
    if (!handle) return;
    if (ev.button && ev.button !== 0) return;
    active = true;
    pointerId = ev.pointerId;
    startY = ev.clientY;
    lastY = ev.clientY;
    startTime = performance.now();
    lastTime = startTime;
    velocityY = 0;
    curDy = 0;
    if (typeof handle.setPointerCapture === 'function') {
      try {
        handle.setPointerCapture(ev.pointerId);
      } catch {
        // ignore synthetic pointer without capture target
      }
    }
  });

  dlg.addEventListener('pointermove', (ev) => {
    if (!active || ev.pointerId !== pointerId) return;
    const rawDy = ev.clientY - startY;
    const now = performance.now();
    const dt = Math.max(1, now - lastTime);
    velocityY = (ev.clientY - lastY) / dt;
    lastY = ev.clientY;
    lastTime = now;
    if (rawDy <= 0) {
      setSheetOffset(0);
      return;
    }
    const damped = rawDy <= 120 ? rawDy * 0.85 : 102 + (rawDy - 120) * 0.45;
    setSheetOffset(damped);
  });

  const finishDrag = (ev, cancelled = false) => {
    if (!active || ev.pointerId !== pointerId) return;
    const dy = curDy;
    const rawDy = ev.clientY - startY;
    const totalDt = Math.max(1, performance.now() - startTime);
    const avgVel = rawDy / totalDt;
    const shouldDismiss = !cancelled && (dy > 80 || (rawDy > 36 && (velocityY > 0.55 || avgVel > 0.5)));
    if (shouldDismiss) {
      active = false;
      pointerId = null;
      curDy = 0;
      const heldAnim = dragAnim;
      dragAnim = null;
      onDismiss({ fromDragY: dy, heldAnim });
      return;
    }
    resetSheetDrag({ animate: true });
  };

  dlg.addEventListener('pointerup', (ev) => finishDrag(ev, false));
  dlg.addEventListener('pointercancel', (ev) => finishDrag(ev, true));
  dlg.addEventListener('close', () => resetSheetDrag({ animate: false }));
}

export function openModalDialog(dlg) {
  if (!dlg) return;
  cancelDialogClosing(dlg);
  trackDialogForToast(dlg);
  const hadToast = Boolean(document.getElementById('toast') && !document.getElementById('toast').classList.contains('hidden'));
  if (!dlg.open) {
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
  }
  const idx = modalDialogStack.indexOf(dlg);
  if (idx >= 0) modalDialogStack.splice(idx, 1);
  modalDialogStack.push(dlg);
  syncToastHost({ show: hadToast });
}

export function renderDialogBodyNodes(bodyText) {
  const raw = String(bodyText || '').trim();
  if (!raw) return [];
  const paragraphs = raw.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const nodes = [];
  for (const para of paragraphs) {
    const lines = para.split('\n').map((l) => l.trim()).filter(Boolean);
    const isBulletList = lines.length >= 2 && lines.every((l) => /^[-•·]\s+/.test(l));
    if (isBulletList) {
      nodes.push(
        el(
          'ul',
          { class: 'dlg-list' },
          lines.map((l) => el('li', { text: l.replace(/^[-•·]\s+/, '') }))
        )
      );
      continue;
    }
    if (lines.length >= 2 && /^[-•·]\s+/.test(lines[1])) {
      nodes.push(el('p', { class: 'dlg-para', text: lines[0] }));
      nodes.push(
        el(
          'ul',
          { class: 'dlg-list' },
          lines.slice(1).map((l) => el('li', { text: l.replace(/^[-•·]\s+/, '') }))
        )
      );
      continue;
    }
    const p = el('p', { class: 'dlg-para' });
    lines.forEach((line, idx) => {
      if (idx > 0) p.appendChild(document.createElement('br'));
      p.appendChild(document.createTextNode(line));
    });
    nodes.push(p);
  }
  return nodes;
}

function buildGenericDialogShell(className, title, bodyNode) {
  const dlg = el('dialog', { class: className, attrs: { 'aria-label': title || '对话框' } });
  const body = el('div', className === 'sheet' ? 'sheet-body' : 'dialog-body');
  if (className === 'sheet') body.appendChild(el('div', { class: 'sheet-grabber', attrs: { 'aria-hidden': 'true' } }));
  if (title) {
    const head = el('div', 'dialog-head', [el('h3', { class: 'dialog-title', text: title })]);
    body.appendChild(head);
  }
  if (bodyNode) body.appendChild(bodyNode);
  dlg.appendChild(body);
  const close = () => {
    closeDialogWithAnimation(dlg, { remove: true });
  };
  dlg.addEventListener('cancel', (ev) => {
    ev.preventDefault();
    close();
  });
  dlg.addEventListener('click', (ev) => {
    if (ev.target === dlg) close();
  });
  return { dlg, body, close };
}

export function openDialog({ title = '', body = null, actions = [] } = {}) {
  const { dlg, body: bodyEl, close } = buildGenericDialogShell('dialog', title, body);
  if (actions.length > 0) {
    const row = el('div', 'dialog-actions');
    for (const action of actions) {
      const btn = el('button', {
        class: `btn btn-sm${action.tone === 'primary' ? ' btn-primary' : ''}`,
        type: 'button',
        text: action.label,
      });
      btn.addEventListener('click', () => {
        if (typeof action.onClick === 'function') action.onClick();
        close();
      });
      row.appendChild(btn);
    }
    bodyEl.appendChild(row);
  }
  document.body.appendChild(dlg);
  openModalDialog(dlg);
  return { close, dialog: dlg };
}

export function openSheet({ title = '', body = null } = {}) {
  const { dlg, close } = buildGenericDialogShell('sheet', title, body);
  document.body.appendChild(dlg);
  openModalDialog(dlg);
  return { close, dialog: dlg };
}
