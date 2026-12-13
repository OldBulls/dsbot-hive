/**
 * 说明气泡（通用组件）
 *
 * 用法：页面自己 registerHelp('myKey', { title, sections: [[小标题, 说明], ...] })，
 * 再放一个 helpButton('myKey', '查看说明')。文案完全由调用方注入，本文件不带业务文案。
 */
import { el } from './dom.js';

const HELP_COPY = new Map();

export function registerHelp(key, spec) {
  if (!key || !spec || typeof spec !== 'object') return;
  HELP_COPY.set(String(key), {
    title: String(spec.title || '说明'),
    sections: Array.isArray(spec.sections) ? spec.sections.map((s) => [String(s[0] ?? ''), String(s[1] ?? '')]) : [],
  });
}

export function hasHelp(key) {
  return HELP_COPY.has(String(key));
}

export function registerHelpBatch(map) {
  for (const [key, spec] of Object.entries(map || {})) registerHelp(key, spec);
}

let lastTrigger = null;

export function openHelpDialog(key, trigger = null) {
  const spec = HELP_COPY.get(String(key));
  if (!spec) return null;
  lastTrigger = trigger;
  const dlg = el('dialog', { class: 'help-dialog', attrs: { 'aria-labelledby': 'help-dialog-title' } });
  const close = () => {
    if (dlg.open) dlg.close();
    dlg.remove();
    if (lastTrigger && typeof lastTrigger.focus === 'function') lastTrigger.focus();
  };
  const body = el('div', 'help-body', [
    el('h3', { class: 'help-title', id: 'help-dialog-title', text: spec.title }),
    el(
      'div',
      { class: 'help-sections' },
      spec.sections.map(([head, text]) =>
        el('div', 'help-sec', [
          el('strong', { class: 'help-sec-head', text: head }),
          el('p', { class: 'help-sec-text', text }),
        ])
      )
    ),
    el('button', { class: 'btn btn-sm help-ok', type: 'button', text: '知道了', onClick: close }),
  ]);
  dlg.appendChild(body);
  dlg.addEventListener('cancel', (ev) => {
    ev.preventDefault();
    close();
  });
  dlg.addEventListener('click', (ev) => {
    if (ev.target === dlg) close();
  });
  document.body.appendChild(dlg);
  dlg.showModal();
  return dlg;
}

export function helpButton(key, ariaLabel = '查看说明') {
  const btn = el('button', {
    class: 'help-trigger',
    type: 'button',
    text: '?',
    attrs: { 'aria-label': ariaLabel, title: ariaLabel },
  });
  btn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    openHelpDialog(key, btn);
  });
  return btn;
}

/**
 * 标题 + 问号（问号紧跟标题文字，不单独占一行）
 *
 * 实现要点：标题用 inline-block 只占文字宽度，问号绝对定位在标题块右上角。
 * 短标题 → 问号紧贴文字末尾；长标题换行 → 问号锚在标题块右上角。
 * 绝不能用 flex：长标题会占满整行，把问号挤到下一行最左边，变成孤零零一个符号。
 */
export function renderTitleWithHelp({
  text = '',
  helpKey = '',
  helpLabel = '查看说明',
  tag = 'h3',
  className = 'panel-title',
} = {}) {
  const row = el('div', 'help-title-row');
  const title = el(tag, `help-title-block${className ? ' ' + className : ''}`, [el('span', { text })]);
  if (helpKey) {
    const btn = el('button', {
      class: 'help-trigger help-trigger-inline',
      type: 'button',
      text: '?',
      attrs: { 'aria-label': helpLabel, title: helpLabel, 'aria-haspopup': 'dialog' },
    });
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openHelpDialog(helpKey, btn);
    });
    title.appendChild(btn);
  }
  row.appendChild(title);
  return row;
}
