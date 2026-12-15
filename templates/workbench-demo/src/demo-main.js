/**
 * 2.0 静态演示版主脚本（源文件）
 *
 * 它不直接以 ESM 跑在浏览器里：`build.mjs` 会把它和 2.0 母版的
 * `public/components/*.js` 拼成一个经典脚本 `app.js`，因此直接双击
 * `index.html`（file://）即可打开，无需 Node、无需启动服务。
 *
 * 依赖（构建时由组件层注入到同一 IIFE 作用域）：
 * el / renderPager / registerHelp / renderTitleWithHelp / setCoverProfiles / renderCover /
 * renderPosterWall / renderPosterCard / renderChip / statusChip / showToast /
 * openDialog / openSheet / renderEmpty / createTabBar / DEFAULT_TABS
 */

const DEMO_TABS = DEFAULT_TABS.map((tab) => ({ ...tab, badge: tab.id === 'ops' ? 2 : 0 }));

const DAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

setCoverProfiles({
  slot_1: { ratio: 16 / 9, label: '横版长视频' },
  slot_2: { ratio: 9 / 16, label: '竖版短视频' },
  slot_3: { ratio: 3 / 4, label: '竖版图文' },
  slot_4: { ratio: 16 / 9, label: '长文专栏' },
  slot_5: { ratio: 6 / 7, label: '方竖短片' },
  slot_6: { ratio: 2.35, label: '宽幅图文' },
});

const DEMO_DATA = {
  overview: {
    kicker: '静态演示数据 · 双击 index.html 即可体验 2.0 全部通用组件',
    kpis: [
      { label: '待你处理', value: '3', hint: '红灯 1 · 待发 2' },
      { label: '今日待发', value: '2', hint: '均已配好封面与标题' },
      { label: '本周已上线', value: '9', hint: '较上周 +2' },
      { label: '自动化正常', value: '5 项', hint: '取样 · 回流 · 降噪' },
    ],
    tasks: [
      { title: '示例任务 01：核验一条待发作品的封面比例与合规清单', meta: '今天 10:00 · 需要你确认' },
      { title: '示例任务 02：把一条复盘卡归档到知识库', meta: '今天 14:00 · 自动生成，等你过目' },
      { title: '示例任务 03：补一条渠道登录态', meta: '明天 09:00 · 只有你能做' },
      { title: '示例任务 04：检查本周发稿排期的空档', meta: '周四 · 建议提前准备' },
      { title: '示例任务 05：确认下周候选选题清单', meta: '周五 · 5 个候选' },
      { title: '示例任务 06：清理三个月前的旧草稿', meta: '任意时间 · 低优先级' },
      { title: '示例任务 07：核对每日粉丝快照是否更新', meta: '每天 09:30 自动写入' },
      { title: '示例任务 08：复核一条异常提示的作品', meta: '已自动留档，只需看一眼' },
      { title: '示例任务 09：补充一条选题的参考资料', meta: '来自知识库收藏夹' },
      { title: '示例任务 10：确认热点切入角度与变现锚点', meta: '时效 24 小时' },
      { title: '示例任务 11：把长文拆成三条短内容分发', meta: '可选动作' },
      { title: '示例任务 12：汇总本周数据复盘周报', meta: '周日自动汇总' },
    ],
  },
  works: [
    { title: '示例作品 01 · 已上线长文专栏', platform: 'slot_4', ratio: 16 / 9, color: '#0071e3', tag: '已上线' },
    { title: '示例作品 02 · 竖版短视频成片', platform: 'slot_2', ratio: 9 / 16, color: '#1d1d1f', tag: '已上线' },
    { title: '示例作品 03 · 3:4 竖版图文卡片', platform: 'slot_3', ratio: 3 / 4, color: '#ff2442', tag: '待发' },
    { title: '示例作品 04 · 2.35:1 宽幅图文', platform: 'slot_6', ratio: 2.35, color: '#07c160', tag: '待发' },
    { title: '示例作品 05 · 6:7 短片草稿', platform: 'slot_5', ratio: 6 / 7, color: '#fa9d3b', tag: '草稿' },
    { title: '示例作品 06 · 16:9 横版投稿', platform: 'slot_1', ratio: 16 / 9, color: '#00a1d6', tag: '已排期' },
  ],
  calendar: DAY_NAMES.map((day, i) => ({
    day,
    date: '12-' + String(9 + i).padStart(2, '0'),
    items:
      i % 3 === 0
        ? ['示例：长文一篇 · 10:00', '示例：短视频一条 · 20:00']
        : i % 3 === 1
          ? ['示例：图文笔记一篇']
          : [],
  })),
  inspirations: Array.from({ length: 18 }, (_, i) => ({
    title: '示例选题 ' + String(i + 1).padStart(2, '0') + '：用一句话讲清这个选题为什么值得做',
    meta: '来源：知识库收藏夹 · 匹配度 ' + (90 - i) + '%',
  })),
  qa: {
    questions: Array.from({ length: 9 }, (_, i) => ({
      title: '示例问题 ' + String(i + 1).padStart(2, '0') + '：如何切入这个高关注提问',
      meta: '关注 ' + (1200 + i * 37) + ' · 回答 ' + (42 + i),
    })),
    leads: [
      { title: '示例线索 01：评论区询问更细的操作步骤', meta: '意向分 86 · 建议回复已备好' },
      { title: '示例线索 02：私信询问可复用模板', meta: '意向分 78 · 建议回复已备好' },
      { title: '示例线索 03：询问上线周期与落地成本', meta: '意向分 71 · 建议回复已备好' },
    ],
  },
  ops: {
    rows: [
      { name: '知识库连接', state: 'ok', detail: '最近一次检查 2 分钟前' },
      { name: '定时取样', state: 'ok', detail: '24h / 72h 里程碑均正常' },
      { name: '复盘回流', state: 'ok', detail: '本周已写 4 张卡片' },
      { name: '渠道登录态', state: 'warn', detail: '有 1 个渠道需要你重新登录' },
      { name: '离线补发队列', state: 'warn', detail: '2 条等待重试，退避中' },
      { name: '本机备份', state: 'ok', detail: '示例数据，不涉及真实文件' },
    ],
    actions: [
      { title: '导入内容台账', meta: '今天 09:12 · 已完成 · 12 条更新' },
      { title: '全量合规复检', meta: '今天 09:00 · 已完成 · 0 条红灯' },
      { title: '补发队列重试', meta: '今天 08:40 · 已完成 · 2 条成功' },
    ],
  },
};

const demoState = {
  route: 'overview',
  pages: { overview: 1, inspirations: 1, qa: 1 },
  sizes: { overview: 5, inspirations: 5, qa: 5 },
};

const DEMO_SVG_NS = ['http', '://', 'www.w3.org', '/2000/svg'].join('');

function demoCoverDataUri(color, ratio, label) {
  const w = 320;
  const h = Math.round(w / ratio);
  const svg =
    '<svg xmlns="' +
    DEMO_SVG_NS +
    '" width="' +
    w +
    '" height="' +
    h +
    '">' +
    '<rect width="100%" height="100%" fill="' +
    color +
    '"/>' +
    '<text x="50%" y="50%" fill="rgba(255,255,255,.78)" font-family="system-ui" font-size="14" text-anchor="middle" dominant-baseline="middle">' +
    label +
    '</text></svg>';
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

function demoPanel(title, desc, children, helpKey) {
  const box = el('section', 'panel');
  const head = el('div', 'panel-head');
  if (helpKey) head.appendChild(renderTitleWithHelp({ text: title, helpKey, helpLabel: '查看这一块的说明' }));
  else head.appendChild(el('h3', { class: 'panel-title', text: title }));
  if (desc) head.appendChild(el('span', { class: 'panel-note', text: desc }));
  box.appendChild(head);
  for (const child of children || []) if (child) box.appendChild(child);
  return box;
}

function demoPageHead(title, desc) {
  const head = el('div', 'page-head');
  const wrap = el('div');
  wrap.appendChild(el('h1', { class: 'page-title', text: title }));
  wrap.appendChild(el('p', { class: 'page-desc', text: desc }));
  head.appendChild(wrap);
  return head;
}

function demoList(items, pageKey, scrollTarget) {
  const size = demoState.sizes[pageKey] || 5;
  const page = demoState.pages[pageKey] || 1;
  const slice = items.slice((page - 1) * size, page * size);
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
      demoState.pages[pageKey] = next;
      demoState.sizes[pageKey] = pageSize;
      renderDemo();
    },
  });
  if (pager) wrap.appendChild(pager);
  return wrap;
}

const DEMO_RENDERERS = {
  overview(root) {
    root.appendChild(
      demoPageHead('今日作战台', '静态演示（2.0）：六个入口、分页、说明气泡、海报墙与弹层均来自真实通用组件')
    );
    const kpiWrap = el('div', 'bento-grid');
    for (const kpi of DEMO_DATA.overview.kpis) {
      const card = el('div', 'kpi-card');
      card.appendChild(el('span', { class: 'kpi-label', text: kpi.label }));
      card.appendChild(el('span', { class: 'kpi-value', text: kpi.value }));
      card.appendChild(el('span', { class: 'kpi-trend', text: kpi.hint }));
      kpiWrap.appendChild(card);
    }
    root.appendChild(demoPanel('关键指标', DEMO_DATA.overview.kicker, [kpiWrap]));
    root.appendChild(
      demoPanel(
        '今天要做的事',
        '翻页自动滚回顶部',
        [demoList(DEMO_DATA.overview.tasks, 'overview', '#view-root')],
        'demoTodayTasks'
      )
    );
  },
  works(root) {
    root.appendChild(demoPageHead('内容与把关', '海报墙按 3 列排布，自动适配六种封面比例，手机端降为单列'));
    const chips = el('div', 'toolbar', [
      renderChip({ tone: 'good', text: '已上线 2' }),
      renderChip({ tone: 'info', text: '待发 2' }),
      renderChip({ tone: 'muted', text: '草稿 1' }),
      renderChip({ tone: 'info', text: '已排期 1' }),
    ]);
    const wall = renderPosterWall({
      items: DEMO_DATA.works,
      renderCard: (item) =>
        renderPosterCard({
          cover: renderCover({
            platform: item.platform,
            src: demoCoverDataUri(item.color, item.ratio, item.tag),
            alt: item.title + '封面',
          }),
          title: item.title,
          meta: [item.tag, '演示样本'],
        }),
    });
    root.appendChild(demoPanel('作品海报墙', '六种封面比例样本', [chips, wall]));
  },
  calendar(root) {
    root.appendChild(demoPageHead('发稿排期', '按天排布，空档一目了然'));
    const grid = el('div', 'list-stack');
    for (const item of DEMO_DATA.calendar) {
      const row = el('div', 'list-row');
      const main = el('div', 'list-main');
      main.appendChild(el('div', { class: 'list-title', text: item.day + ' · ' + item.date }));
      main.appendChild(
        el('div', { class: 'list-sub', text: item.items.length > 0 ? item.items.join('　') : '当天没有安排' })
      );
      row.appendChild(main);
      row.appendChild(
        item.items.length === 0
          ? renderChip({ tone: 'muted', text: '空档' })
          : renderChip({ tone: 'info', text: item.items.length + ' 篇' })
      );
      grid.appendChild(row);
    }
    root.appendChild(demoPanel('本周排期', '静态示例', [grid]));
  },
  inspirations(root) {
    root.appendChild(demoPageHead('选题弹药库', '素材持续增长，列表自动分页并支持翻页回顶'));
    root.appendChild(
      demoPanel(
        '候选选题',
        '每页 5 条，翻页自动回顶',
        [demoList(DEMO_DATA.inspirations, 'inspirations', '#view-root')],
        'demoIdeasList'
      )
    );
  },
  qa(root) {
    root.appendChild(demoPageHead('问答与线索', '问题池与高意向线索分卡展示'));
    root.appendChild(
      demoPanel('问题池', '静态示例，不带真实链接', [demoList(DEMO_DATA.qa.questions, 'qa', '#view-root')])
    );
    const leads = el('div', 'list-stack');
    for (const lead of DEMO_DATA.qa.leads) {
      const row = el('div', 'list-row');
      const main = el('div', 'list-main');
      main.appendChild(el('div', { class: 'list-title', text: lead.title }));
      main.appendChild(el('div', { class: 'list-sub', text: lead.meta }));
      row.appendChild(main);
      row.appendChild(renderChip({ tone: 'warn', text: '待回复' }));
      leads.appendChild(row);
    }
    root.appendChild(demoPanel('高意向线索', '静态示例', [leads]));
  },
  ops(root) {
    root.appendChild(demoPageHead('通道与运维', '只读展示自动化状态与通用反馈组件，不包含任何公域自动发布动作'));
    const rows = el('div', 'list-stack');
    for (const item of DEMO_DATA.ops.rows) {
      const row = el('div', 'list-row');
      const main = el('div', 'list-main');
      main.appendChild(el('div', { class: 'list-title', text: item.name }));
      main.appendChild(el('div', { class: 'list-sub', text: item.detail }));
      row.appendChild(main);
      row.appendChild(statusChip(item.state === 'ok' ? 'ok' : 'warn'));
      rows.appendChild(row);
    }
    const actions = el('div', 'list-stack');
    for (const item of DEMO_DATA.ops.actions) {
      const row = el('div', 'list-row');
      const main = el('div', 'list-main');
      main.appendChild(el('div', { class: 'list-title', text: item.title }));
      main.appendChild(el('div', { class: 'list-sub', text: item.meta }));
      row.appendChild(main);
      actions.appendChild(row);
    }
    root.appendChild(demoPanel('运行状态', '静态示例', [rows]));
    root.appendChild(demoPanel('运维动作记录', '静态示例', [actions]));

    const buttons = el('div', 'toolbar');
    const toastBtn = el('button', { class: 'btn btn-sm', type: 'button', text: '弹一条 Toast' });
    toastBtn.addEventListener('click', () => showToast('演示提示 · 2.0 通用组件运行正常'));
    const dlgBtn = el('button', { class: 'btn btn-sm', type: 'button', text: '打开对话框' });
    dlgBtn.addEventListener('click', () =>
      openDialog({
        title: '演示对话框',
        body: el('p', { class: 'panel-note', text: '原生 dialog 组件，支持遮罩点击与 ESC 关闭。' }),
        actions: [{ label: '取消' }, { label: '确认', tone: 'primary', onClick: () => showToast('已确认') }],
      })
    );
    const sheetBtn = el('button', { class: 'btn btn-sm', type: 'button', text: '打开底部抽屉' });
    sheetBtn.addEventListener('click', () =>
      openSheet({
        title: '演示抽屉',
        body: el('p', { class: 'panel-note', text: '手机端与桌面端共用的底部抽屉组件。' }),
      })
    );
    buttons.appendChild(toastBtn);
    buttons.appendChild(dlgBtn);
    buttons.appendChild(sheetBtn);
    root.appendChild(
      demoPanel('反馈与浮层', '点击验证交互', [
        buttons,
        renderEmpty({ title: '空态组件示例', desc: '无数据时给出清晰中文说明与下一步动作' }),
      ])
    );
  },
};

registerHelp('demoTodayTasks', {
  title: '「今天要做的事」怎么来的',
  sections: [
    ['来源', '汇总待发作品、复盘卡、渠道登录态与排期空档，合为一张待办清单。'],
    ['为什么精简', '只展示今天需要你亲自确认的事项；可自动处理的留给后台流水线。'],
    ['自动回顶', '翻页后平滑回到列表顶部，只有 1 页时自动隐藏分页组件。'],
  ],
});

registerHelp('demoIdeasList', {
  title: '分页组件说明',
  sections: [
    ['数据持续增长', '知识库每日都有新收藏进入候选池，列表分页保证长列表流畅可读。'],
    ['每页条数可调', '支持 5 / 10 / 20 条切换，切换后自动回到第一页避免空页。'],
  ],
});

function renderDemo() {
  const root = document.getElementById('view-root');
  if (!root) return;
  root.replaceChildren();
  const fn = DEMO_RENDERERS[demoState.route] || DEMO_RENDERERS.overview;
  fn(root);
}

function bindThemeToggle() {
  const btn = document.getElementById('theme-toggle');
  if (!btn) return;
  const syncLabel = () => {
    const isDark = document.documentElement.dataset.theme === 'dark';
    btn.textContent = isDark ? '切回浅色' : '深色模式';
    btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
  };
  btn.addEventListener('click', () => {
    const nextDark = document.documentElement.dataset.theme !== 'dark';
    if (nextDark) document.documentElement.dataset.theme = 'dark';
    else delete document.documentElement.dataset.theme;
    syncLabel();
  });
  syncLabel();
}

function bootDemo() {
  const host = document.getElementById('nav-host');
  if (!host) return;
  const bar = createTabBar({
    tabs: DEMO_TABS,
    active: demoState.route,
    onSelect: (tab) => {
      demoState.route = tab.id;
      demoState.pages[tab.id] = 1;
      renderDemo();
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
  });
  host.appendChild(bar.element);
  bindThemeToggle();
  renderDemo();
}

bootDemo();
