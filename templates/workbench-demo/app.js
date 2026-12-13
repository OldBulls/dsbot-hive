/* 由 templates/workbench-demo/build.mjs 生成，请勿手改。
 * 源码：templates/workbench-shell/public/components/*.js + templates/workbench-demo/src/demo-main.js */
(function () {
  'use strict';

  /* ===== components/dom.js ===== */
  /**
   * DOM 工厂（通用组件层）
   *
   * 全站唯一建节点入口：只用 textContent 与 className，不做任何 HTML 字符串注入，也不直接改节点内联样式。
   * 两种调用形式都支持：
   *   el('div', 'panel')                       // 旧式：class 字符串
   *   el('div', { class: 'panel', text: '' })  // 新式：属性对象
   *   el('button', { class: 'btn', text: '确定', onClick: fn })
   * 第三个参数可以是文本，也可以是子节点数组。
   */

  const PROP_KEYS = new Set(['class', 'text', 'onClick', 'attrs', 'dataset', 'type', 'id', 'title', 'role']);

  function el(tag, classOrProps, textOrChildren) {
    const node = document.createElement(tag);

    if (typeof classOrProps === 'string') {
      if (classOrProps) node.className = classOrProps;
      if (typeof textOrChildren === 'string' || typeof textOrChildren === 'number') {
        node.textContent = String(textOrChildren);
      } else if (Array.isArray(textOrChildren)) {
        for (const child of textOrChildren) if (child) node.appendChild(child);
      }
      return node;
    }

    const props = classOrProps || {};
    if (props.class) node.className = String(props.class);
    if (props.id) node.id = String(props.id);
    if (props.type && 'type' in node) node.type = String(props.type);
    if (props.title) node.title = String(props.title);
    if (props.role) node.setAttribute('role', String(props.role));
    if (props.text !== undefined && props.text !== null) node.textContent = String(props.text);
    if (props.attrs && typeof props.attrs === 'object') {
      for (const [k, v] of Object.entries(props.attrs)) {
        if (v === false || v === null || v === undefined) continue;
        node.setAttribute(k, v === true ? '' : String(v));
      }
    }
    if (props.dataset && typeof props.dataset === 'object') {
      for (const [k, v] of Object.entries(props.dataset)) node.dataset[k] = String(v);
    }
    if (typeof props.onClick === 'function') node.addEventListener('click', props.onClick);

    const children = textOrChildren !== undefined ? textOrChildren : props.children;
    if (typeof children === 'string' || typeof children === 'number') {
      node.textContent = String(children);
    } else if (Array.isArray(children)) {
      for (const child of children) if (child) node.appendChild(child);
    }
    for (const key of Object.keys(props)) {
      if (!PROP_KEYS.has(key) && key !== 'children') {
        // 未识别字段直接忽略，避免悄悄塞进 DOM 属性
      }
    }
    return node;
  }

  function frag(nodes = []) {
    const f = document.createDocumentFragment();
    for (const n of nodes) if (n) f.appendChild(n);
    return f;
  }

  function clear(node) {
    if (node) node.replaceChildren();
  }

  /** 中文标签兜底：后端枚举一律翻译，页面绝不裸露英文 key。 */
  function labelOf(map, key, fallback = '未知') {
    if (key === null || key === undefined) return fallback;
    const hit = map[String(key)];
    return hit === undefined ? fallback : hit;
  }

  function fmtInt(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return '—';
    return v.toLocaleString('zh-CN');
  }

  function fmtPercent(n, digits = 1) {
    const v = Number(n);
    if (!Number.isFinite(v)) return '—';
    return `${v.toFixed(digits)}%`;
  }


  /* ===== components/chip.js ===== */
  /**
   * 状态胶囊与徽章（通用组件）
   *
   * 后端枚举一律翻译成中文再上屏：STATUS_LABELS 可整体覆写（registerStatusLabels），
   * 未登记的状态显示「进行中」而不是裸露英文 key。
   */

  const DEFAULT_STATUS_LABELS = Object.freeze({
    ok: '正常',
    active: '运行中',
    done: '已完成',
    ready: '就绪',
    pending: '待处理',
    todo: '待办',
    in_progress: '进行中',
    review: '待验收',
    warn: '需关注',
    fail: '异常',
    archived: '已归档',
    draft: '草稿',
    published: '已上线',
    scheduled: '已排期',
  });

  const DEFAULT_STATUS_TONES = Object.freeze({
    ok: 'good',
    active: 'good',
    done: 'good',
    ready: 'info',
    pending: 'warn',
    todo: 'warn',
    in_progress: 'info',
    review: 'warn',
    warn: 'warn',
    fail: 'crit',
    archived: 'muted',
    draft: 'muted',
    published: 'good',
    scheduled: 'info',
  });

  let statusLabels = { ...DEFAULT_STATUS_LABELS };
  let statusTones = { ...DEFAULT_STATUS_TONES };

  function registerStatusLabels(labels = {}, tones = {}) {
    statusLabels = { ...statusLabels, ...labels };
    statusTones = { ...statusTones, ...tones };
  }

  function statusText(raw) {
    return labelOf(statusLabels, String(raw || '').trim().toLowerCase(), '进行中');
  }

  function statusTone(raw) {
    return labelOf(statusTones, String(raw || '').trim().toLowerCase(), 'muted');
  }

  const TONE_CLASS = { good: 'chip-good', warn: 'chip-warn', crit: 'chip-crit', info: 'chip-info', muted: 'chip-muted' };

  function renderChip({ tone = 'muted', text = '', className = '' } = {}) {
    const cls = TONE_CLASS[tone] || TONE_CLASS.muted;
    return el('span', { class: `chip ${cls}${className ? ' ' + className : ''}`, text });
  }

  /** 状态胶囊：传后端原始状态即可。 */
  function statusChip(raw, customText = '') {
    return renderChip({ tone: statusTone(raw), text: customText || statusText(raw) });
  }

  /** 徽章（更小的计数/标签用）。 */
  function renderBadge(raw, customText = '') {
    const tone = statusTone(raw);
    return el('span', { class: tone && tone !== 'muted' ? `badge ${tone === 'crit' ? 'bad' : tone}` : 'badge', text: customText || statusText(raw) });
  }


  /* ===== components/toast.js ===== */
  /**
   * 单行 Toast（通用组件）
   *
   * 只做「一句话确认」：不弹按钮、不打断操作、2.4 秒自动消失，可叠多条。
   */

  const HOST_ID = 'toast-host';

  function ensureHost() {
    let host = document.getElementById(HOST_ID);
    if (host) return host;
    host = el('div', { class: 'toast-host', id: HOST_ID, attrs: { 'aria-live': 'polite' } });
    document.body.appendChild(host);
    return host;
  }

  function showToast(message, { timeout = 2400 } = {}) {
    const host = ensureHost();
    const item = el('div', { class: 'toast-msg', text: String(message ?? '') });
    host.appendChild(item);
    const timer = setTimeout(() => item.remove(), Math.max(600, Number(timeout) || 2400));
    return () => {
      clearTimeout(timer);
      item.remove();
    };
  }


  /* ===== components/dialog.js ===== */
  /**
   * 对话框与底部抽屉（通用组件）
   *
   * 桌面用居中 <dialog>，手机用底部上滑抽屉；两者都走原生 dialog.showModal()，
   * 自带焦点锁定与 Esc 关闭，不需要自己写焦点陷阱。
   */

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
  function openDialog({ title = '', body = null, actions = [] } = {}) {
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
  function openSheet({ title = '', body = null } = {}) {
    const { dlg, close } = buildShell('sheet', title, body);
    document.body.appendChild(dlg);
    dlg.showModal();
    return { close, dialog: dlg };
  }


  /* ===== components/help.js ===== */
  /**
   * 说明气泡（通用组件）
   *
   * 用法：页面自己 registerHelp('myKey', { title, sections: [[小标题, 说明], ...] })，
   * 再放一个 helpButton('myKey', '查看说明')。文案完全由调用方注入，本文件不带业务文案。
   */

  const HELP_COPY = new Map();

  function registerHelp(key, spec) {
    if (!key || !spec || typeof spec !== 'object') return;
    HELP_COPY.set(String(key), {
      title: String(spec.title || '说明'),
      sections: Array.isArray(spec.sections) ? spec.sections.map((s) => [String(s[0] ?? ''), String(s[1] ?? '')]) : [],
    });
  }

  function hasHelp(key) {
    return HELP_COPY.has(String(key));
  }

  function registerHelpBatch(map) {
    for (const [key, spec] of Object.entries(map || {})) registerHelp(key, spec);
  }

  let lastTrigger = null;

  function openHelpDialog(key, trigger = null) {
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

  function helpButton(key, ariaLabel = '查看说明') {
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
  function renderTitleWithHelp({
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


  /* ===== components/states.js ===== */
  /**
   * 空态 / 错误态 / 骨架屏（通用组件）
   *
   * 三态统一形态：一句话结论 + 一句说明 + 可选动作，避免每个页面各写一套。
   */

  function renderEmpty({ title = '暂无数据', desc = '', actionLabel = '', onAction = null } = {}) {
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

  function renderError({ title = '加载失败', desc = '请稍后重试', retryLabel = '重新加载', onRetry = null } = {}) {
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

  /** 骨架屏：lines 为行数，第一行自动加粗成标题。 */
  function renderSkeleton(lines = 3) {
    const box = el('div', { class: 'skeleton', attrs: { 'aria-hidden': 'true' } });
    const count = Math.max(1, Math.floor(Number(lines) || 3));
    for (let i = 0; i < count; i += 1) {
      const cls = i === 0 ? 'skeleton-line is-title' : i === count - 1 ? 'skeleton-line is-short' : 'skeleton-line';
      box.appendChild(el('div', cls));
    }
    return box;
  }


  /* ===== components/pager.js ===== */
  /**
   * 通用分页组件（全站唯一实现）
   *
   * 规则：
   * - 只有 1 页时返回 null，不占位、不留空白；
   * - 页码只显示「当前 / 总页」，绝不拼一长串数字、绝不省略号截断；
   * - 翻页后等 DOM 落地再滚回列表顶部（双 rAF + auto，不用 smooth，避免被重渲染打断）；
   * - 每页条数可选项由调用方给，默认 10 / 20 / 50。
   */

  const DEFAULT_PAGE_SIZE_OPTIONS = [10, 20, 50];

  function pagerModel({ total = 0, page = 1, pageSize = 10 } = {}) {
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
  function scrollToListTop(target) {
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
  function renderPager({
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


  /* ===== components/cover.js ===== */
  /**
   * 封面分档与四套版式（通用组件）
   *
   * 平台 → 默认封面比例是可覆写的配置：`setCoverProfiles({ 你的平台id: { ratio, label, family } })`。
   * 内置六个常见平台只作默认值，删掉某个平台不会报错（自动落到横版 16:9）。
   *
   * 四套版式：竖版（< 0.95）、方形（0.95–1.6）、横版（≥ 1.6）、无封面（占位不塌陷）。
   * 图片加载完成后再按真实比例校正一次，避免「竖图塞进横框」被裁掉主体。
   */

  const DEFAULT_COVER_PROFILES = Object.freeze({
    douyin: { ratio: 9 / 16, label: '抖音' },
    xiaohongshu: { ratio: 3 / 4, label: '小红书' },
    bilibili: { ratio: 16 / 9, label: 'B站' },
    channels: { ratio: 6 / 7, label: '视频号' },
    wechat_mp: { ratio: 2.35, label: '公众号' },
    zhihu: { ratio: 16 / 9, label: '知乎' },
  });

  let profiles = { ...DEFAULT_COVER_PROFILES };

  function setCoverProfiles(map) {
    const next = { ...DEFAULT_COVER_PROFILES };
    for (const [id, spec] of Object.entries(map || {})) {
      if (spec === null) {
        delete next[id];
        continue;
      }
      const ratio = Number(spec?.ratio);
      if (Number.isFinite(ratio) && ratio > 0) next[id] = { ...next[id], ...spec, ratio };
    }
    profiles = next;
    return profiles;
  }

  function coverRatioOf(platform) {
    return profiles[String(platform || '')]?.ratio || 16 / 9;
  }

  const COVER_TIERS = ['portrait', 'square', 'landscape'];

  function coverTierOfRatio(ratio) {
    const r = Number(ratio);
    if (!(r > 0)) return 'landscape';
    if (r < 0.95) return 'portrait';
    if (r < 1.6) return 'square';
    return 'landscape';
  }

  function coverTierOfPlatform(platform) {
    return coverTierOfRatio(coverRatioOf(platform));
  }

  function coverTierClassOfPlatform(platform) {
    return `cv-${coverTierOfPlatform(platform)}`;
  }

  function applyTier(node, tier) {
    for (const t of COVER_TIERS) node.classList.toggle(`cv-${t}`, t === tier);
  }

  /**
   * @param {object} opts
   * @param {string} [opts.src]     封面地址；空则渲染「无封面」版式
   * @param {string} [opts.platform] 平台 id，决定默认比例
   * @param {string} [opts.alt]     图片替代文本（必填，直接给空字符串视为装饰图）
   * @param {string} [opts.tag]     左上角小标签文案
   * @param {number} [opts.ratio]   显式比例，优先级高于平台
   * @returns {HTMLElement}
   */
  function renderCover({ src = '', platform = '', alt = '', tag = '', ratio = 0, className = '' } = {}) {
    const tier = ratio > 0 ? coverTierOfRatio(ratio) : coverTierOfPlatform(platform);
    const box = el('div', { class: `cv cv-${tier}${className ? ' ' + className : ''}` });

    if (!src) {
      box.classList.remove('cv-portrait', 'cv-square', 'cv-landscape');
      box.classList.add('cv-none');
      box.appendChild(el('span', { text: '暂无封面图' }));
      return box;
    }

    if (tag) box.appendChild(el('span', { class: 'chip chip-muted cv-tag', text: tag }));

    const img = el('img', { attrs: { src, alt: alt || '', loading: 'lazy', decoding: 'async' } });
    img.addEventListener('load', () => {
      const w = Number(img.naturalWidth);
      const h = Number(img.naturalHeight);
      if (!(w > 0) || !(h > 0)) return;
      applyTier(box, coverTierOfRatio(w / h));
    });
    img.addEventListener('error', () => {
      box.classList.remove('cv-portrait', 'cv-square', 'cv-landscape');
      box.classList.add('cv-none');
      box.replaceChildren(el('span', { text: '封面加载失败' }));
    });
    box.appendChild(img);
    return box;
  }


  /* ===== components/poster.js ===== */
  /**
   * 海报墙（通用组件，纯 CSS 瀑布流）
   *
   * 用 column-count 做纵向瀑布流：不需要 JS 算高度、不产生横向滚动条、手机端自动降列。
   * 卡片内容由调用方给 renderCard(item) 决定，本组件只管排布。
   */

  /**
   * @param {object} opts
   * @param {Array} opts.items
   * @param {(item:any)=>HTMLElement} opts.renderCard
   * @param {string} [opts.emptyText]
   * @returns {HTMLElement}
   */
  function renderPosterWall({ items = [], renderCard = () => el('div'), emptyText = '暂无海报' } = {}) {
    if (!Array.isArray(items) || items.length === 0) {
      return el('div', { class: 'state-box', role: 'status' }, [
        el('strong', { class: 'state-title', text: emptyText }),
        el('span', { class: 'state-desc', text: '列表为空时不占位，也不会出现空白卡片' }),
      ]);
    }
    const wall = el('div', 'poster-wall');
    for (const item of items) {
      const card = renderCard(item);
      if (!card) continue;
      card.classList.add('poster-card');
      wall.appendChild(card);
    }
    return wall;
  }

  /** 海报卡最小骨架：调用方只需塞封面与标题，样式统一走 .poster-*。 */
  function renderPosterCard({ cover = null, title = '', meta = [] } = {}) {
    const card = el('div');
    if (cover) card.appendChild(cover);
    if (title) card.appendChild(el('h3', { class: 'poster-title', text: title }));
    if (Array.isArray(meta) && meta.length > 0) {
      const metaRow = el('div', 'poster-meta');
      for (const m of meta) metaRow.appendChild(el('span', { text: String(m) }));
      card.appendChild(metaRow);
    }
    return card;
  }


  /* ===== components/tabbar.js ===== */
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

  /** 内容型工作台的默认六入口（可整体替换）。 */
  const DEFAULT_TABS = Object.freeze([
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
  function createTabBar({ tabs = DEFAULT_TABS, active = '', onSelect = null, ariaLabel = '主导航' } = {}) {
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


  /* ===== src/demo-main.js ===== */
  /**
   * 演示版主脚本（源文件）
   *
   * 它不直接跑在浏览器里：`build.mjs` 会把它和 public/components/*.js 拼成一个
   * 经典脚本 `app.js`，所以双击 index.html（file://）也能用，不需要任何服务器。
   *
   * 依赖（构建时由组件层注入到同一作用域）：
   * el / clear / renderPager / registerHelp / renderTitleWithHelp / renderCover /
   * renderPosterWall / renderPosterCard / renderChip / statusChip / showToast /
   * openDialog / openSheet / renderEmpty / renderError / renderSkeleton / createTabBar / DEFAULT_TABS
   */

  const DEMO_TABS = DEFAULT_TABS.map((tab) => ({ ...tab, badge: tab.id === 'ops' ? 2 : 0 }));

  const DAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

  const DEMO = {
    today: {
      kicker: '示例数据，仅用于看效果',
      kpis: [
        { label: '待你处理', value: '3', hint: '红灯 1 · 待发 2' },
        { label: '今日待发', value: '2', hint: '都已配好封面与标题' },
        { label: '本周已上线', value: '9', hint: '较上周 +2' },
        { label: '自动化正常', value: '5 项', hint: '取样 · 回流 · 降噪' },
      ],
      tasks: [
        { title: '示例任务：核验一条待发作品的封面尺寸', meta: '今天 10:00 · 需要你确认' },
        { title: '示例任务：把一条复盘卡归档到知识库', meta: '今天 14:00 · 自动生成，等你过目' },
        { title: '示例任务：补一条平台渠道的登录态', meta: '明天 09:00 · 只有你能做' },
        { title: '示例任务：检查发稿排期的空档', meta: '周四 · 建议提前准备' },
        { title: '示例任务：确认下周选题清单', meta: '周五 · 5 个候选' },
        { title: '示例任务：清理三个月前的草稿', meta: '任意时间 · 低优先级' },
        { title: '示例任务：核对粉丝快照是否更新', meta: '每天 09:30 自动写' },
        { title: '示例任务：复核一条被限流的作品', meta: '已自动留档，只需看一眼' },
        { title: '示例任务：补充一条选题的参考链接', meta: '来自知识库收藏夹' },
        { title: '示例任务：确认热搜借势的角度', meta: '时效 24 小时' },
        { title: '示例任务：把长文拆成三条短内容', meta: '可选动作' },
        { title: '示例任务：整理本周数据周报', meta: '周日自动汇总' },
      ],
    },
    works: [
      { title: '示例作品 01 · 一条已经上线的长文', platform: 'zhihu', ratio: 16 / 9, color: '#0071e3', tag: '已上线' },
      { title: '示例作品 02 · 一条竖版短视频', platform: 'douyin', ratio: 9 / 16, color: '#1d1d1f', tag: '已上线' },
      { title: '示例作品 03 · 一条图文笔记', platform: 'xiaohongshu', ratio: 3 / 4, color: '#ff2442', tag: '待发' },
      { title: '示例作品 04 · 一条公众号双图文', platform: 'wechat_mp', ratio: 2.35, color: '#07c160', tag: '待发' },
      { title: '示例作品 05 · 一条视频号竖版', platform: 'channels', ratio: 6 / 7, color: '#fa9d3b', tag: '草稿' },
      { title: '示例作品 06 · 一条 B 站投稿', platform: 'bilibili', ratio: 16 / 9, color: '#00a1d6', tag: '已排期' },
    ],
    calendar: DAY_NAMES.map((day, i) => ({
      day,
      date: `12-${String(9 + i).padStart(2, '0')}`,
      items: i % 3 === 0 ? ['示例：长文一篇 · 10:00', '示例：短视频一条 · 20:00'] : i % 3 === 1 ? ['示例：图文笔记一篇'] : [],
    })),
    ideas: Array.from({ length: 18 }, (_, i) => ({
      title: `示例选题 ${String(i + 1).padStart(2, '0')}：一句话说明这个选题为什么值得做`,
      meta: `来源：知识库收藏夹 · 匹配度 ${90 - i}%`,
    })),
    zhihu: {
      questions: Array.from({ length: 9 }, (_, i) => ({
        title: `示例问题 ${String(i + 1).padStart(2, '0')}：如何用一句话描述这个问题的切入点`,
        meta: `关注 ${1200 + i * 37} · 回答 ${42 + i}`,
      })),
      leads: [
        { title: '示例线索 01：评论区问「有没有更细的步骤」', meta: '意向分 86 · 建议回复已备好' },
        { title: '示例线索 02：私信问「能不能给个模板」', meta: '意向分 78 · 建议回复已备好' },
        { title: '示例线索 03：提到成本问题', meta: '意向分 71 · 建议回复已备好' },
      ],
    },
    ops: {
      rows: [
        { name: '知识库连接', state: 'ok', detail: '最近一次检查 2 分钟前' },
        { name: '定时取样', state: 'ok', detail: '24h / 72h 两个里程碑都正常' },
        { name: '复盘回流', state: 'ok', detail: '本周已写 4 张卡片' },
        { name: '平台登录态', state: 'warn', detail: '有 1 个渠道需要你重新登录' },
        { name: '补发队列', state: 'warn', detail: '2 条等待重试，退避中' },
        { name: '磁盘占用', state: 'ok', detail: '示例数据，不涉及真实文件' },
      ],
      actions: [
        { title: '导入台账', meta: '今天 09:12 · 已完成 · 12 条更新' },
        { title: '全量合规复检', meta: '今天 09:00 · 已完成 · 0 条红灯' },
        { title: '补发队列重试', meta: '今天 08:40 · 已完成 · 2 条成功' },
      ],
    },
  };

  const state = { route: 'today', pages: { today: 1, ideas: 1, zhihu: 1 }, sizes: { today: 5, ideas: 5, zhihu: 5 } };
  const DEFAULT_SIZE = 5;

  const DEMO_SVG_NS = ['http', '://', 'www.w3.org', '/2000/svg'].join('');

  function demoCover(color, ratio, label) {
    const w = 320;
    const h = Math.round(w / ratio);
    const svg = `<svg xmlns="${DEMO_SVG_NS}" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${color}"/><text x="50%" y="50%" fill="rgba(255,255,255,.55)" font-family="system-ui" font-size="14" text-anchor="middle" dominant-baseline="middle">${label}</text></svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  }

  function panel(title, desc, children, helpKey) {
    const box = el('section', 'panel');
    const head = el('div', 'panel-head');
    if (helpKey) head.appendChild(renderTitleWithHelp({ text: title, helpKey, helpLabel: '查看这一块的说明' }));
    else head.appendChild(el('h3', { class: 'panel-title', text: title }));
    if (desc) head.appendChild(el('span', { class: 'panel-note', text: desc }));
    box.appendChild(head);
    for (const child of children || []) if (child) box.appendChild(child);
    return box;
  }

  function pageHead(title, desc) {
    const head = el('div', 'page-head');
    const wrap = el('div');
    wrap.appendChild(el('h1', { class: 'page-title', text: title }));
    wrap.appendChild(el('p', { class: 'page-desc', text: desc }));
    head.appendChild(wrap);
    return head;
  }

  function renderList(items, pageKey, { scrollTarget }) {
    const size = state.sizes[pageKey] || DEFAULT_SIZE;
    const page = state.pages[pageKey] || 1;
    const start = (page - 1) * size;
    const slice = items.slice(start, start + size);
    const list = el('div', 'list-stack');
    for (const item of slice) {
      const row = el('div', 'list-row');
      const main = el('div', 'list-main');
      main.appendChild(el('div', { class: 'list-title', text: item.title }));
      main.appendChild(el('div', { class: 'list-sub', text: item.meta }));
      row.appendChild(main);
      list.appendChild(row);
    }
    const wrap = el('div');
    wrap.appendChild(list);
    const pager = renderPager({
      total: items.length,
      page,
      pageSize: size,
      pageSizeOptions: [5, 10, 20],
      scrollTarget,
      onChange: ({ page: next, pageSize }) => {
        state.pages[pageKey] = next;
        state.sizes[pageKey] = pageSize;
        render();
      },
    });
    if (pager) wrap.appendChild(pager);
    return wrap;
  }

  function renderToday(root) {
    root.appendChild(pageHead('今日作战台', '这是演示数据：六个入口都能点，卡片、分页、说明气泡都是真的组件'));
    const kpiWrap = el('div', 'bento-grid');
    for (const kpi of DEMO.today.kpis) {
      const card = el('div', 'kpi-card');
      card.appendChild(el('span', { class: 'kpi-label', text: kpi.label }));
      card.appendChild(el('span', { class: 'kpi-value', text: kpi.value }));
      card.appendChild(el('span', { class: 'kpi-trend', text: kpi.hint }));
      kpiWrap.appendChild(card);
    }
    root.appendChild(panel('关键指标', DEMO.today.kicker, [kpiWrap]));
    root.appendChild(
      panel('今天要做的事', '翻页会滚回列表顶部', [
        renderList(DEMO.today.tasks, 'today', { scrollTarget: '#view-root' }),
      ], 'todayTasks')
    );
  }

  function renderWorks(root) {
    root.appendChild(pageHead('内容与把关', '海报墙按封面比例自动排布，手机端自动降为单列'));
    const chips = el('div', 'toolbar', [
      renderChip({ tone: 'good', text: '已上线 2' }),
      renderChip({ tone: 'info', text: '待发 2' }),
      renderChip({ tone: 'muted', text: '草稿 1' }),
      renderChip({ tone: 'info', text: '已排期 1' }),
    ]);
    const wall = renderPosterWall({
      items: DEMO.works,
      renderCard: (item) =>
        renderPosterCard({
          cover: renderCover({ platform: item.platform, src: demoCover(item.color, item.ratio, item.tag), alt: `${item.title}封面` }),
          title: item.title,
          meta: [item.tag, '示例数据'],
        }),
    });
    root.appendChild(panel('作品海报墙', '六种封面比例各来一张', [chips, wall]));
  }

  function renderCalendar(root) {
    root.appendChild(pageHead('发稿排期', '按天排布，空档一眼看见'));
    const grid = el('div', 'list-stack');
    for (const item of DEMO.calendar) {
      const row = el('div', 'list-row');
      const main = el('div', 'list-main');
      main.appendChild(el('div', { class: 'list-title', text: `${item.day} · ${item.date}` }));
      main.appendChild(el('div', { class: 'list-sub', text: item.items.length > 0 ? item.items.join('　') : '当天没有安排' }));
      row.appendChild(main);
      if (item.items.length === 0) row.appendChild(renderChip({ tone: 'muted', text: '空档' }));
      else row.appendChild(renderChip({ tone: 'info', text: `${item.items.length} 篇` }));
      grid.appendChild(row);
    }
    root.appendChild(panel('本周排期', '示例数据', [grid]));
  }

  function renderIdeas(root) {
    root.appendChild(pageHead('选题弹药库', '素材会天天长，所以这里一定有分页'));
    root.appendChild(
      panel('候选选题', '每页 5 条，翻页自动回顶', [renderList(DEMO.ideas, 'ideas', { scrollTarget: '#view-root' })], 'ideasList')
    );
  }

  function renderZhihu(root) {
    root.appendChild(pageHead('知乎与线索', '问题池与线索两个列表各自独立分页'));
    root.appendChild(panel('问题池', '示例问题，不带真实链接', [renderList(DEMO.zhihu.questions, 'zhihu', { scrollTarget: '#view-root' })]));
    const leads = el('div', 'list-stack');
    for (const lead of DEMO.zhihu.leads) {
      const row = el('div', 'list-row');
      const main = el('div', 'list-main');
      main.appendChild(el('div', { class: 'list-title', text: lead.title }));
      main.appendChild(el('div', { class: 'list-sub', text: lead.meta }));
      row.appendChild(main);
      row.appendChild(renderChip({ tone: 'warn', text: '待回复' }));
      leads.appendChild(row);
    }
    root.appendChild(panel('高意向线索', '示例数据', [leads]));
  }

  function renderOps(root) {
    root.appendChild(pageHead('通道与运维', '这里只读：展示自动化在做什么，不提供任何发布动作'));
    const rows = el('div', 'list-stack');
    for (const item of DEMO.ops.rows) {
      const row = el('div', 'list-row');
      const main = el('div', 'list-main');
      main.appendChild(el('div', { class: 'list-title', text: item.name }));
      main.appendChild(el('div', { class: 'list-sub', text: item.detail }));
      row.appendChild(main);
      row.appendChild(statusChip(item.state === 'ok' ? 'ok' : 'warn'));
      rows.appendChild(row);
    }
    const actions = el('div', 'list-stack');
    for (const item of DEMO.ops.actions) {
      const row = el('div', 'list-row');
      const main = el('div', 'list-main');
      main.appendChild(el('div', { class: 'list-title', text: item.title }));
      main.appendChild(el('div', { class: 'list-sub', text: item.meta }));
      row.appendChild(main);
      actions.appendChild(row);
    }
    root.appendChild(panel('运行状态', '示例数据', [rows]));
    root.appendChild(panel('运维动作记录', '示例数据', [actions]));
    const buttons = el('div', 'toolbar');
    const toastBtn = el('button', { class: 'btn btn-sm', type: 'button', text: '弹一条 Toast' });
    toastBtn.addEventListener('click', () => showToast('这是演示提示 · 2.4 秒后消失'));
    const dlgBtn = el('button', { class: 'btn btn-sm', type: 'button', text: '打开对话框' });
    dlgBtn.addEventListener('click', () =>
      openDialog({
        title: '演示对话框',
        body: el('p', { class: 'panel-note', text: '真实工作台里的对话框也长这样：标题 + 正文 + 主次按钮。' }),
        actions: [{ label: '取消' }, { label: '确认', tone: 'primary', onClick: () => showToast('已确认') }],
      })
    );
    const sheetBtn = el('button', { class: 'btn btn-sm', type: 'button', text: '打开底部抽屉' });
    sheetBtn.addEventListener('click', () =>
      openSheet({ title: '演示抽屉', body: el('p', { class: 'panel-note', text: '手机上从底部上滑，桌面上同样能用。' }) })
    );
    buttons.appendChild(toastBtn);
    buttons.appendChild(dlgBtn);
    buttons.appendChild(sheetBtn);
    root.appendChild(panel('反馈与浮层', '点一下试试', [buttons, renderEmpty({ title: '空态长这样', desc: '一句话说明为什么空、下一步做什么' })]));
  }

  const RENDERERS = {
    today: renderToday,
    works: renderWorks,
    calendar: renderCalendar,
    ideas: renderIdeas,
    zhihu: renderZhihu,
    ops: renderOps,
  };

  registerHelp('todayTasks', {
    title: '「今天要做的事」怎么来的',
    sections: [
      ['来源', '待发作品、复盘卡、平台登录态、排期空档，四类合成一张清单。'],
      ['为什么只有几条', '只放今天真正需要你动手的；能自动做的不会出现在这里。'],
      ['翻页', '列表长了自动分页，翻页后回到本卡顶部，不用自己往上滑。'],
    ],
  });

  registerHelp('ideasList', {
    title: '选题为什么会有分页',
    sections: [
      ['数据会持续增长', '知识库每天都在进新素材，不分页会一直往下滚。'],
      ['每页条数可调', '默认 10 / 20 / 50，这里演示版为了页面短用了 5。'],
      ['筛选变了会回第一页', '避免停在「第 7 页」却什么都不显示。'],
    ],
  });

  let tabbar = null;

  function render() {
    const root = document.getElementById('view-root');
    if (!root) return;
    root.replaceChildren();
    const renderer = RENDERERS[state.route] || renderToday;
    renderer(root);
  }

  function boot() {
    const host = document.getElementById('nav-host');
    tabbar = createTabBar({
      tabs: DEMO_TABS,
      active: state.route,
      onSelect: (tab) => {
        state.route = tab.id;
        state.pages[tab.id] = 1;
        render();
        window.scrollTo({ top: 0, behavior: 'auto' });
      },
    });
    host.appendChild(tabbar.element);
    render();
  }

  boot();

})();
