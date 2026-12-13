import {
  el,
  showToast,
  renderBadge,
  statusText,
  statusTone,
  renderComponentShowcase,
  createTabBar,
  renderTitleWithHelp,
  renderChip,
  registerHelp,
} from './components/index.js';

const state = {
  baseTabs: [
    { id: 'overview', label: '总览', kind: 'base' },
    { id: 'kb', label: '知识库', kind: 'base' },
    { id: 'team', label: '团队与定时', kind: 'base' },
    { id: 'ops', label: '运维', kind: 'base' },
  ],
  collapseThreshold: 3,
  modules: [],
  activeTabId: 'overview',
  selectedHubModuleId: '',
  sync: null,
  dataVersion: 0,
  kbFilter: 'all',
  kbQuery: '',
  opsFilter: 'all',
};

function makeBadge(raw, customText) {
  return renderBadge(raw, customText);
}

function computeVisibleTabs() {
  const tabs = state.baseTabs.slice();
  if (state.modules.length >= state.collapseThreshold) {
    tabs.push({ id: 'spaces', label: `我的业务空间（${state.modules.length}）`, kind: 'hub', icon: 'layers' });
  } else {
    for (const mod of state.modules) {
      tabs.push({ id: `mod:${mod.id}`, label: mod.shortName || mod.name, kind: 'module', moduleId: mod.id, icon: 'dot' });
    }
  }
  return tabs;
}

const TAB_ICONS = {
  overview: 'sun',
  kb: 'layers',
  team: 'calendar',
  ops: 'wrench',
  spaces: 'layers',
};

let tabbar = null;

function mountTabBar() {
  const host = document.getElementById('nav-host');
  if (!host || tabbar) return;
  tabbar = createTabBar({
    tabs: computeVisibleTabs().map((t) => ({
      id: t.id,
      label: t.label,
      route: `#/${t.id}`,
      icon: TAB_ICONS[t.id] || 'dot',
    })),
    active: state.activeTabId,
    onSelect: (tab) => switchTab(tab.id),
  });
  host.appendChild(tabbar.element);
}

function renderNav() {
  const tabs = computeVisibleTabs();
  if (!tabs.some((t) => t.id === state.activeTabId)) {
    state.activeTabId = 'overview';
  }
  if (!tabbar) mountTabBar();
  if (!tabbar) return;
  tabbar.setTabs(
    tabs.map((t) => ({ id: t.id, label: t.label, route: `#/${t.id}`, icon: TAB_ICONS[t.id] || 'dot' })),
    state.activeTabId
  );
  if (state.sync?.lastError) tabbar.setBadge('ops', 1);
  else tabbar.setBadge('ops', 0);
}

function renderWidget(widget) {
  const card = el('section', 'panel');
  const head = el('div', 'panel-head');
  head.appendChild(el('h3', 'panel-title', widget.title || '业务视图'));
  if (widget.note) head.appendChild(el('span', 'panel-note', widget.note));
  card.appendChild(head);

  const kind = String(widget.type || 'list');

  if (kind === 'metrics') {
    const grid = el('div', 'bento-grid');
    const items = Array.isArray(widget.items) ? widget.items : [];
    for (const item of items) {
      const kpi = el('div', 'kpi-card');
      kpi.appendChild(el('span', 'kpi-label', item.label || '指标'));
      kpi.appendChild(el('strong', 'kpi-value', item.value ?? '0'));
      if (item.trend) {
        kpi.appendChild(el('span', item.tone === 'warn' ? 'kpi-trend warn' : 'kpi-trend', item.trend));
      }
      grid.appendChild(kpi);
    }
    card.appendChild(grid);
    return card;
  }

  if (kind === 'board') {
    const colsWrap = el('div', 'board-cols');
    const columns = Array.isArray(widget.columns) ? widget.columns : [];
    for (const col of columns) {
      const colEl = el('div', 'board-col');
      const colHead = el('div', 'board-col-head');
      colHead.appendChild(el('span', '', col.title || '阶段'));
      const cards = Array.isArray(col.cards) ? col.cards : [];
      colHead.appendChild(makeBadge(col.status || 'active', `${cards.length} 项`));
      colEl.appendChild(colHead);
      for (const c of cards) {
        const box = el('div', 'board-item');
        box.appendChild(el('div', 'board-item-title', c.title || '未命名任务'));
        if (c.meta) box.appendChild(el('div', 'board-item-meta', c.meta));
        colEl.appendChild(box);
      }
      colsWrap.appendChild(colEl);
    }
    card.appendChild(colsWrap);
    return card;
  }

  if (kind === 'calendar') {
    const list = el('div', 'timeline-list');
    const events = Array.isArray(widget.events) ? widget.events : [];
    for (const ev of events) {
      const row = el('div', 'timeline-item');
      row.appendChild(el('span', 'timeline-date', ev.when || '待排期'));
      const main = el('div', 'list-main');
      main.appendChild(el('div', 'list-title', ev.title || '排期事项'));
      if (ev.detail) main.appendChild(el('div', 'list-sub', ev.detail));
      row.appendChild(main);
      row.appendChild(makeBadge(ev.status || 'pending'));
      list.appendChild(row);
    }
    card.appendChild(list);
    return card;
  }

  if (kind === 'form') {
    const form = el('form', 'form-grid');
    const fields = Array.isArray(widget.fields) ? widget.fields : [];
    for (const f of fields) {
      const group = el('div', 'field-group');
      const label = el('label', 'field-label', f.label || '输入项');
      group.appendChild(label);
      if (f.kind === 'select') {
        const sel = el('select', 'select-compact');
        for (const opt of Array.isArray(f.options) ? f.options : []) {
          const o = el('option', '', opt.label || opt);
          o.value = opt.value || opt;
          sel.appendChild(o);
        }
        group.appendChild(sel);
      } else if (f.kind === 'textarea') {
        const ta = el('textarea', 'field-textarea');
        ta.placeholder = f.placeholder || '请输入补充说明';
        group.appendChild(ta);
      } else {
        const inp = el('input', 'field-input');
        inp.type = 'text';
        inp.placeholder = f.placeholder || '请输入内容';
        group.appendChild(inp);
      }
      form.appendChild(group);
    }
    const submitBtn = el('button', 'btn btn-primary', widget.submitLabel || '提交确认');
    submitBtn.type = 'submit';
    form.appendChild(submitBtn);
    form.addEventListener('submit', (ev) => {
      ev.preventDefault();
      showToast(`已记录「${widget.title || '表单'}」提交（请对接业务写入接口）`);
      form.reset();
    });
    card.appendChild(form);
    return card;
  }

  // 默认：list（编辑清单）
  const stack = el('div', 'list-stack');
  const rows = Array.isArray(widget.rows) ? widget.rows : [];
  for (const r of rows) {
    const row = el('div', 'list-row');
    const main = el('div', 'list-main');
    main.appendChild(el('div', 'list-title', r.title || '清单条目'));
    if (r.summary) main.appendChild(el('div', 'list-sub', r.summary));
    row.appendChild(main);
    row.appendChild(makeBadge(r.status || 'pending'));
    stack.appendChild(row);
  }
  card.appendChild(stack);
  return card;
}

function renderOverview(root) {
  const head = el('div', 'page-head');
  const titleWrap = el('div');
  titleWrap.appendChild(el('h1', 'page-title', '今日总览'));
  titleWrap.appendChild(el('p', 'page-desc', '4 个固定底座常驻，活跃业务模块按目录热插拔自动装配'));
  head.appendChild(titleWrap);
  root.appendChild(head);

  root.appendChild(
    renderWidget({
      type: 'metrics',
      title: '核心运行指标',
      note: '数据随模块目录变更静默保鲜',
      items: [
        { label: '活跃业务空间', value: String(state.modules.length), trend: state.modules.length >= state.collapseThreshold ? '已自动收口' : '顶栏直达' },
        { label: '固定底座模块', value: '4', trend: '总览 / 知识库 / 团队 / 运维' },
        { label: '后台同步周期', value: `${state.sync?.intervalMin || 5} 分钟`, trend: '文件指纹增量检测' },
        { label: '底座状态', value: '正常', trend: `数据版本 #${state.sync?.version || 1}` },
      ],
    })
  );

  const modPanel = el('section', 'panel');
  const mHead = el('div', 'panel-head');
  mHead.appendChild(el('h3', 'panel-title', '已挂载业务空间'));
  mHead.appendChild(el('span', 'panel-note', '来自 .workbench/modules/*.json'));
  modPanel.appendChild(mHead);

  if (state.modules.length === 0) {
    modPanel.appendChild(el('div', 'empty-state', '暂未挂载业务模块，请在 .workbench/modules/ 下新增模块声明文件'));
  } else {
    const list = el('div', 'list-stack');
    for (const mod of state.modules) {
      const row = el('div', 'list-row');
      const main = el('div', 'list-main');
      main.appendChild(el('div', 'list-title', mod.name));
      main.appendChild(el('div', 'list-sub', mod.summary || '自定义热插拔业务模块'));
      row.appendChild(main);
      const actionBtn = el('button', 'btn btn-sm', '进入空间');
      actionBtn.type = 'button';
      actionBtn.addEventListener('click', () => {
        if (state.modules.length >= state.collapseThreshold) {
          state.selectedHubModuleId = mod.id;
          switchTab('spaces');
        } else {
          switchTab(`mod:${mod.id}`);
        }
      });
      row.appendChild(actionBtn);
      list.appendChild(row);
    }
    modPanel.appendChild(list);
  }
  root.appendChild(modPanel);

  renderComponentShowcase(root);
}

function renderKb(root) {
  const head = el('div', 'page-head');
  const titleWrap = el('div');
  titleWrap.appendChild(el('h1', 'page-title', '知识库只读检索'));
  titleWrap.appendChild(el('p', 'page-desc', '只读检索与收件箱待审状态，写操作一律进提案区'));
  head.appendChild(titleWrap);
  root.appendChild(head);

  const searchPanel = el('section', 'panel');
  const bar = el('div', 'toolbar');
  const select = el('select', 'select-compact');
  select.setAttribute('aria-label', '按分类筛选');
  const opts = [
    ['all', '全部分类'],
    ['inbox', '收件箱待分拣'],
    ['wiki', '长期知识卡片'],
    ['sources', '原始素材底稿'],
  ];
  for (const [val, label] of opts) {
    const o = el('option', '', label);
    o.value = val;
    if (val === state.kbFilter) o.selected = true;
    select.appendChild(o);
  }
  select.addEventListener('change', () => {
    state.kbFilter = select.value;
    renderCurrentView();
  });

  const input = el('input', 'field-input');
  input.type = 'search';
  input.value = state.kbQuery;
  input.placeholder = '输入关键词检索概念卡、项目索引或剪藏记录';
  input.addEventListener('input', () => {
    state.kbQuery = input.value.trim();
  });

  const searchBtn = el('button', 'btn btn-primary', '本地检索');
  searchBtn.type = 'button';
  searchBtn.addEventListener('click', () => {
    showToast(state.kbQuery ? `已按「${state.kbQuery}」过滤本地索引` : '已刷新知识库目录');
    renderCurrentView();
  });

  bar.appendChild(select);
  bar.appendChild(searchBtn);
  searchPanel.appendChild(bar);
  searchPanel.appendChild(input);
  root.appendChild(searchPanel);

  root.appendChild(
    renderWidget({
      type: 'list',
      title: '知识库目录分区状态',
      note: '私密库物理隔离，永不接入工作台',
      rows: [
        { title: '00_Inbox 收件箱', summary: '新剪藏与待分拣灵感入口，支持夜间自动生成消化卡', status: 'active' },
        { title: '10_Wiki 长期资产库', summary: 'AI 仅写提案区 _Proposed，定稿正文由本人确认', status: 'ok' },
        { title: '20_Projects 项目索引', summary: '按项目独立分册管理，开工先读顶层总览', status: 'ok' },
        { title: '30_Sources 原始物证室', summary: '只读原始转写与剪藏底稿，不直接覆盖编辑', status: 'ready' },
      ],
    })
  );
}

function renderTeam(root) {
  const head = el('div', 'page-head');
  const titleWrap = el('div');
  titleWrap.appendChild(el('h1', 'page-title', '团队协作与定时任务'));
  titleWrap.appendChild(el('p', 'page-desc', '对接团队定时配方模板，集中查看巡检与周复盘节奏'));
  head.appendChild(titleWrap);
  root.appendChild(head);

  root.appendChild(
    renderWidget({
      type: 'calendar',
      title: '内置定时自动化配方',
      note: '对应 templates/automation-recipes/',
      events: [
        { when: '每日 08:30', title: '收件箱分拣与消化卡生成', detail: '扫描新剪藏条目并输出提案卡', status: 'active' },
        { when: '每日 09:00', title: '早班生产与晚班复盘闭环', detail: '按日历推进产出并在晚间汇总', status: 'active' },
        { when: '每 4 小时', title: '数据源巡检与异常自愈', detail: '未发红灯自动重试，已完结条目归入复盘留档', status: 'ok' },
        { when: '每周日 20:00', title: '周度进展汇总与知识库体检', detail: '清理孤儿链接并归档本周决策记录', status: 'ready' },
      ],
    })
  );
}

function renderOps(root) {
  const head = el('div', 'page-head');
  const titleWrap = el('div');
  titleWrap.appendChild(el('h1', 'page-title', '运行状态与安全运维'));
  titleWrap.appendChild(el('p', 'page-desc', '单回环监听、强制防缓存与后台指纹静默同步状态'));
  head.appendChild(titleWrap);

  const triggerBtn = el('button', 'btn btn-primary', '立即核对指纹');
  triggerBtn.type = 'button';
  triggerBtn.addEventListener('click', async () => {
    try {
      const resp = await fetch('/api/sync/trigger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (resp.ok) {
        await fetchModules({ quiet: false });
        showToast('已完成文件指纹核对与同步');
      } else {
        showToast('触发同步被拦截，请检查访问来源');
      }
    } catch {
      showToast('本地服务暂不可达');
    }
  });
  head.appendChild(triggerBtn);
  root.appendChild(head);

  root.appendChild(renderAutomationPanel());

  root.appendChild(
    renderWidget({
      type: 'list',
      title: '安全红线巡检清单',
      note: '开机自启模板见 templates/autostart/',
      rows: [
        { title: '单回环监听与代理白名单', summary: '仅绑 127.0.0.1，远程访问统一走 Tailscale Serve 私有 HTTPS', status: 'ok' },
        { title: '静态资产防穿越与防旧缓存', summary: '扩展名白名单 + no-cache + 强 ETag/304 校验', status: 'ok' },
        { title: '全屏 PWA 图标专用缓存', summary: 'Service Worker 仅缓存 5 份中性几何图标，绝不缓存接口与页面', status: 'ok' },
        { title: '后台静默自同步', summary: state.sync?.lastSummaryZh || '每 5 分钟核对模块目录指纹', status: 'active' },
      ],
    })
  );
}


/** 自动化调度面板（只读）：下次 tick、上次计数、补发队列、最近 5 次执行。 */
function renderAutomationPanel() {
  const box = el('section', 'panel');
  const head = el('div', 'panel-head');
  head.appendChild(renderTitleWithHelp({ text: '自动化调度', helpKey: 'automation', helpLabel: '查看自动化调度说明' }));
  head.appendChild(el('span', { class: 'panel-note', text: '只读，无操作按钮' }));
  box.appendChild(head);

  const stats = el('div', 'auto-stats');
  const body = el('div', 'auto-body');
  const runs = el('div', 'list-stack');
  box.appendChild(stats);
  box.appendChild(body);
  box.appendChild(runs);

  const setStat = (label, value, hint, tone) => {
    const cell = el('div', 'auto-stat');
    cell.appendChild(el('span', { class: 'auto-stat-label', text: label }));
    cell.appendChild(el('strong', { class: 'auto-stat-value', text: value }));
    if (hint) cell.appendChild(el('span', { class: `auto-stat-hint${tone ? ' ' + tone : ''}`, text: hint }));
    stats.appendChild(cell);
  };

  const fmtTime = (ms) => {
    if (!ms) return '尚未执行';
    const d = new Date(Number(ms));
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  };
  const inText = (ms) => {
    if (!ms) return '等首轮';
    const diff = Number(ms) - Date.now();
    if (diff <= 0) return '即将执行';
    return `${Math.ceil(diff / 1000)} 秒后`;
  };

  const load = async () => {
    try {
      const resp = await fetch('/api/automation/summary', { cache: 'no-store' });
      if (!resp.ok) throw new Error('接口不可用');
      const data = await resp.json();
      const s = data.summary || {};
      stats.replaceChildren();
      runs.replaceChildren();
      body.replaceChildren();

      setStat('下次巡检', inText(s.nextTickAt), `每 ${s.intervalSec || 60} 秒一轮`);
      const c = s.lastCounts || {};
      setStat('上次扫描', String(c.scanned ?? 0), s.lastRunAt ? `于 ${fmtTime(s.lastRunAt)}` : '尚未执行');
      setStat('取样 / 无数据', `${c.sampled ?? 0} / ${c.noData ?? 0}`, `里程碑 ${(s.milestones || []).join('h、')}h`);
      setStat('补发队列', String(s.queuePending ?? 0), s.queuePending > 0 ? '等待重试' : '无积压', s.queuePending > 0 ? 'is-warn' : '');
      setStat('复盘卡', String(c.retroDone ?? 0), s.retroPendingData ? `另有 ${s.retroPendingData} 张待补数据` : '数据完整');
      setStat('黄灯降噪', String(c.downgraded ?? 0), `满 ${s.thresholds?.yellowDowngradeHours ?? 48}h 自动降级`);
      setStat('过期跳过', String(c.staleSkipped ?? 0), `超 ${s.thresholds?.staleSkipDays ?? 7} 天不补跑`);
      setStat('状态', s.enabled ? '运行中' : '已停用', s.lease?.held ? `租约：${s.lease.owner}` : '租约空闲');

      const recent = Array.isArray(s.recentRuns) ? s.recentRuns : [];
      if (recent.length === 0) {
        runs.appendChild(el('div', { class: 'list-sub', text: '最近还没有执行记录；首轮巡检后会出现在这里。' }));
      } else {
        for (const run of recent) {
          const row = el('div', 'list-row');
          const main = el('div', 'list-main');
          main.appendChild(el('div', { class: 'list-title', text: fmtTime(run.startedAt) }));
          main.appendChild(el('div', { class: 'list-sub', text: run.message || '已完成' }));
          row.appendChild(main);
          row.appendChild(renderChip({ tone: run.ok ? 'good' : 'crit', text: run.ok ? '正常' : '异常' }));
          runs.appendChild(row);
        }
      }
    } catch {
      stats.replaceChildren();
      body.replaceChildren(
        el('div', { class: 'list-sub', text: '自动化未启用或接口暂不可用；这不会影响其它功能。' })
      );
    }
  };

  registerHelp('automation', {
    title: '自动化在做什么',
    sections: [
      ['三段', '里程碑取样（24h/72h）→ 复盘卡回流知识库 → 黄灯到期降噪。'],
      ['阈值在哪改', '改 config.json 的 automation 段：取样时点、复盘时点、降噪小时数、过期天数，改完即生效。'],
      ['为什么重启也不丢', '按发布时间算到期，用条目 + 阶段的幂等键记录，错过会补跑。'],
      ['过期不补', '超过配置天数还没取到的，标 skipped_stale 留痕，不伪造数据。'],
    ],
  });

  load();
  return box;
}

function renderModuleDetail(root, mod) {
  const head = el('div', 'page-head');
  const titleWrap = el('div');
  titleWrap.appendChild(el('h1', 'page-title', mod.name));
  titleWrap.appendChild(el('p', 'page-desc', mod.summary || '通过 .workbench/modules/*.json 声明的业务模块'));
  head.appendChild(titleWrap);
  head.appendChild(makeBadge(mod.status || 'active'));
  root.appendChild(head);

  const widgets = Array.isArray(mod.widgets) ? mod.widgets : [];
  if (widgets.length === 0) {
    root.appendChild(el('div', 'empty-state', '该模块尚未配置视图积木'));
    return;
  }
  for (const w of widgets) {
    root.appendChild(renderWidget(w));
  }
}

function renderSpacesHub(root) {
  const head = el('div', 'page-head');
  const titleWrap = el('div');
  titleWrap.appendChild(el('h1', 'page-title', '我的业务空间'));
  titleWrap.appendChild(el('p', 'page-desc', '活跃业务模块达到 3 个及以上时，自动在此统一收口切换'));
  head.appendChild(titleWrap);
  root.appendChild(head);

  if (state.modules.length === 0) {
    root.appendChild(el('div', 'empty-state', '暂无活跃业务空间'));
    return;
  }
  if (!state.modules.some((m) => m.id === state.selectedHubModuleId)) {
    state.selectedHubModuleId = state.modules[0].id;
  }

  const hub = el('div', 'module-hub');
  const seg = el('div', 'seg-vertical');
  for (const mod of state.modules) {
    const btn = el(
      'button',
      mod.id === state.selectedHubModuleId ? 'seg-vertical-btn active' : 'seg-vertical-btn',
      mod.name
    );
    btn.type = 'button';
    btn.appendChild(makeBadge(mod.status || 'active'));
    btn.addEventListener('click', () => {
      state.selectedHubModuleId = mod.id;
      renderCurrentView();
    });
    seg.appendChild(btn);
  }
  hub.appendChild(seg);

  const detailWrap = el('div', 'view-root');
  const activeMod = state.modules.find((m) => m.id === state.selectedHubModuleId) || state.modules[0];
  renderModuleDetail(detailWrap, activeMod);
  hub.appendChild(detailWrap);
  root.appendChild(hub);
}

function renderCurrentView() {
  const root = document.getElementById('view-root');
  if (!root) return;
  const frag = document.createDocumentFragment();

  if (state.activeTabId === 'overview') {
    renderOverview(frag);
  } else if (state.activeTabId === 'kb') {
    renderKb(frag);
  } else if (state.activeTabId === 'team') {
    renderTeam(frag);
  } else if (state.activeTabId === 'ops') {
    renderOps(frag);
  } else if (state.activeTabId === 'spaces') {
    renderSpacesHub(frag);
  } else if (state.activeTabId.startsWith('mod:')) {
    const modId = state.activeTabId.slice(4);
    const mod = state.modules.find((m) => m.id === modId);
    if (mod) {
      renderModuleDetail(frag, mod);
    } else {
      state.activeTabId = 'overview';
      renderOverview(frag);
    }
  }
  root.replaceChildren(frag);
}

function animateEntrance(direction) {
  const root = document.getElementById('view-root');
  if (!root || typeof root.animate !== 'function') return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const fromX = direction > 0 ? 28 : -28;
  root.animate(
    [
      { opacity: 0.72, transform: `translate3d(${fromX}px, 0, 0)` },
      { opacity: 1, transform: 'translate3d(0, 0, 0)' },
    ],
    { duration: 190, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
  );
}

function switchTab(nextTabId, direction = 0) {
  if (state.activeTabId === nextTabId) return;
  state.activeTabId = nextTabId;
  if (tabbar) tabbar.setActive(nextTabId);
  renderCurrentView();
  if (direction !== 0) {
    animateEntrance(direction);
  }
}

function hasHorizontalScrollableAncestor(target, stopEl) {
  let node = target;
  while (node && node !== stopEl) {
    if (node instanceof HTMLElement) {
      const tag = node.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (node.scrollWidth > node.clientWidth + 4) {
        const overflowX = getComputedStyle(node).overflowX;
        if (overflowX === 'auto' || overflowX === 'scroll') return true;
      }
    }
    node = node.parentElement;
  }
  return false;
}

function setupSwipeNavigation() {
  const stage = document.getElementById('view-stage');
  const root = document.getElementById('view-root');
  if (!stage || !root || typeof root.animate !== 'function') return;

  let tracking = false;
  let lockedAxis = '';
  let startX = 0;
  let startY = 0;
  let lastDx = 0;
  let dragAnim = null;

  const clearDragAnim = () => {
    if (dragAnim) {
      dragAnim.cancel();
      dragAnim = null;
    }
  };

  stage.addEventListener(
    'touchstart',
    (ev) => {
      if (ev.touches.length !== 1) return;
      if (hasHorizontalScrollableAncestor(ev.target, stage)) return;
      tracking = true;
      lockedAxis = '';
      startX = ev.touches[0].clientX;
      startY = ev.touches[0].clientY;
      lastDx = 0;
      clearDragAnim();
    },
    { passive: true }
  );

  stage.addEventListener(
    'touchmove',
    (ev) => {
      if (!tracking || ev.touches.length !== 1) return;
      const dx = ev.touches[0].clientX - startX;
      const dy = ev.touches[0].clientY - startY;
      if (!lockedAxis) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        lockedAxis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
      }
      if (lockedAxis !== 'x') return;

      const tabs = computeVisibleTabs();
      const idx = tabs.findIndex((t) => t.id === state.activeTabId);
      const atEdge = (dx > 0 && idx <= 0) || (dx < 0 && idx >= tabs.length - 1);
      const clamped = atEdge ? dx * 0.22 : Math.max(-120, Math.min(120, dx * 0.65));
      lastDx = dx;

      clearDragAnim();
      dragAnim = root.animate(
        [{ transform: `translate3d(${clamped.toFixed(1)}px, 0, 0)` }],
        { duration: 1, fill: 'forwards' }
      );
    },
    { passive: true }
  );

  const finishSwipe = () => {
    if (!tracking) return;
    tracking = false;
    const dx = lastDx;
    clearDragAnim();
    if (lockedAxis !== 'x') return;

    const tabs = computeVisibleTabs();
    const idx = tabs.findIndex((t) => t.id === state.activeTabId);
    if (dx <= -56 && idx < tabs.length - 1) {
      switchTab(tabs[idx + 1].id, 1);
    } else if (dx >= 56 && idx > 0) {
      switchTab(tabs[idx - 1].id, -1);
    } else if (Math.abs(dx) > 4) {
      root.animate(
        [
          { transform: `translate3d(${Math.max(-60, Math.min(60, dx * 0.4)).toFixed(1)}px, 0, 0)` },
          { transform: 'translate3d(0, 0, 0)' },
        ],
        { duration: 160, easing: 'ease-out' }
      );
    }
  };

  stage.addEventListener('touchend', finishSwipe, { passive: true });
  stage.addEventListener('touchcancel', finishSwipe, { passive: true });
}

function updateSyncIndicator() {
  const pill = document.getElementById('sync-indicator');
  if (!pill) return;
  if (!state.sync) {
    pill.textContent = '等待同步';
    pill.className = 'status-pill warn';
    return;
  }
  if (state.sync.lastError) {
    pill.textContent = '同步需关注';
    pill.className = 'status-pill warn';
    return;
  }
  pill.textContent = `自动同步 · v${state.sync.version}`;
  pill.className = 'status-pill ok';
}

async function fetchModules({ quiet = true } = {}) {
  try {
    const resp = await fetch('/api/modules', { cache: 'no-store' });
    if (!resp.ok) return;
    const data = await resp.json();
    const nextVersion = Number(data?.sync?.version || 1);
    const changed = !quiet || nextVersion !== state.dataVersion || state.modules.length !== (data.modules || []).length;
    if (Array.isArray(data.baseTabs) && data.baseTabs.length === 4) {
      state.baseTabs = data.baseTabs;
    }
    if (typeof data.collapseThreshold === 'number') {
      state.collapseThreshold = data.collapseThreshold;
    }
    state.modules = Array.isArray(data.modules) ? data.modules : [];
    state.sync = data.sync || null;
    state.dataVersion = nextVersion;
    updateSyncIndicator();
    if (changed) {
      renderNav();
      renderCurrentView();
    }
  } catch {
    updateSyncIndicator();
  }
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
}

async function boot() {
  renderNav();
  renderCurrentView();
  setupSwipeNavigation();
  registerServiceWorker();
  await fetchModules({ quiet: false });

  setInterval(() => {
    if (document.visibilityState === 'visible') {
      fetchModules({ quiet: true });
    }
  }, 30000);
}

boot();
