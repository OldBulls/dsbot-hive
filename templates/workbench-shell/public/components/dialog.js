/**
 * 对话框与底部抽屉（通用组件）
 *
 * 桌面用居中 <dialog>，手机用底部上滑抽屉；两者都走原生 dialog.showModal()，
 * 自带焦点锁定与 Esc 关闭，不需要自己写焦点陷阱。
 */
import { el } from './dom.js';

function buildShell(className, title, bodyNode) {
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
    if (dlg.open) dlg.close();
    dlg.remove();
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

/**
 * @param {object} opts
 * @param {string} [opts.title]
 * @param {HTMLElement} [opts.body]
 * @param {Array<{label:string,tone?:string,onClick?:Function}>} [opts.actions]
 */
export function openDialog({ title = '', body = null, actions = [] } = {}) {
  const { dlg, body: bodyEl, close } = buildShell('dialog', title, body);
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
  dlg.showModal();
  return { close, dialog: dlg };
}

/** 手机端底部抽屉：内容由调用方给，本组件只管容器与关闭。 */
export function openSheet({ title = '', body = null } = {}) {
  const { dlg, close } = buildShell('sheet', title, body);
  document.body.appendChild(dlg);
  dlg.showModal();
  return { close, dialog: dlg };
}
