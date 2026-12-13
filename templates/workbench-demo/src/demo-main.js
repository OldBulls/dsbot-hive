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
