#!/usr/bin/env node
/**
 * 演示版构建脚本（零依赖，输出可直接 file:// 双击打开）
 *
 * 把拆分后的 public/components/*.js 与离线演示入口拼成一个经典脚本 app.js，
 * 避免浏览器在 file:// 下因 CORS 拒绝加载 <script type="module">。
 * 同时提供 buildFullFrontendConcat() 供单测校验所有 views/*.js 与 components/*.js
 * 均满足「单行 import + 具名 export + 跨文件顶层符号唯一」的可拼接约束。
 *
 * 用法：node scripts/build-demo.mjs [--out .demo-dist]
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '..');
export const PUBLIC_DIR = path.join(REPO_ROOT, 'public');
export const DEFAULT_OUT_DIR = path.join(REPO_ROOT, '.demo-dist');

// 通用组件拓扑顺序（被依赖的在前）
export const DEMO_COMPONENT_ORDER = [
  'i18n',
  'dom',
  'toast',
  'dialog',
  'help',
  'states',
  'chip',
  'pager',
  'cover',
  'poster',
  'tabbar',
];

// 完整前端（全部组件 + 全部视图 + 外壳）拓扑顺序（跳过 components/index.js 聚合转发）
export const FULL_FRONTEND_JS_ORDER = [
  'components/i18n.js',
  'components/dom.js',
  'components/toast.js',
  'components/dialog.js',
  'components/help.js',
  'components/states.js',
  'components/chip.js',
  'components/pager.js',
  'components/cover.js',
  'components/poster.js',
  'components/format.js',
  'components/viz.js',
  'components/showcase.js',
  'components/platforms.js',
  'components/tabbar.js',
  'components/route-pager.js',
  'components/api.js',
  'views/login.js',
  'views/work-sheet.js',
  'views/overview.js',
  'views/works.js',
  'views/calendar.js',
  'views/inspirations.js',
  'views/qa.js',
  'views/ops/gather.js',
  'views/ops/engine.js',
  'views/ops/todo.js',
  'views/ops/index.js',
  'shell.js',
];

const IMPORT_LINE_RE = /^import\s[^\n]*?;\s*$/gm;
const EXPORT_PREFIX_RE = /^export\s+(async\s+function|function|const|let|var|class)\s/gm;

export function stripModuleSyntax(source) {
  return source.replace(IMPORT_LINE_RE, '').replace(EXPORT_PREFIX_RE, '$1 ');
}

export function buildFullFrontendConcat() {
  const parts = ["(function () {\n  'use strict';"];
  for (const rel of FULL_FRONTEND_JS_ORDER) {
    const abs = path.join(PUBLIC_DIR, rel);
    if (!fs.existsSync(abs)) throw new Error(`缺少前端源码：${rel}`);
    const body = stripModuleSyntax(fs.readFileSync(abs, 'utf8'));
    parts.push(`\n  /* ===== ${rel} ===== */\n${body}`);
  }
  parts.push('\n})();\n');
  return parts.join('\n');
}

const DEMO_MAIN_JS = `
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
    kicker: '静态演示数据 · 双击 index.html 即可体验全部通用组件',
    kpis: [
      { label: '待你处理', value: '3', hint: '红灯 1 · 待发 2' },
      { label: '今日待发', value: '2', hint: '均已配好封面与标题' },
      { label: '本周已上线', value: '9', hint: '较上周 +2' },
      { label: '自动化正常', value: '5 项', hint: '取样 · 回流 · 降噪' },
    ],
    tasks: Array.from({ length: 12 }, (_, i) => ({
      title: '示例任务 ' + String(i + 1).padStart(2, '0') + '：核验待发内容封面比例与合规清单',
      meta: i < 3 ? '今天 10:00 · 需要你确认' : '本周例行巡检 · 自动生成',
    })),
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
    items: i % 3 === 0 ? ['示例：长文一篇 · 10:00', '示例：短视频一条 · 20:00'] : i % 3 === 1 ? ['示例：图文笔记一篇'] : [],
  })),
  inspirations: Array.from({ length: 18 }, (_, i) => ({
    title: '示例选题 ' + String(i + 1).padStart(2, '0') + '：用一句话讲清这个选题的核心价值',
    meta: '来源：知识库收藏夹 · 匹配度 ' + (90 - i) + '%',
  })),
  qa: {
    questions: Array.from({ length: 9 }, (_, i) => ({
      title: '示例问题 ' + String(i + 1).padStart(2, '0') + '：如何切入这个高关注提问',
      meta: '关注 ' + (1200 + i * 37) + ' · 回答 ' + (42 + i),
    })),
    leads: [
      { title: '示例线索 01：评论区询问更细的步骤', meta: '意向分 86 · 建议回复已备好' },
      { title: '示例线索 02：私信询问可复用模板', meta: '意向分 78 · 建议回复已备好' },
      { title: '示例线索 03：询问上线周期与成本', meta: '意向分 71 · 建议回复已备好' },
    ],
  },
  ops: {
    rows: [
      { name: '知识库连接', state: 'ok', detail: '最近一次检查 2 分钟前' },
      { name: '定时取样', state: 'ok', detail: '24h / 72h 里程碑均正常' },
      { name: '复盘回流', state: 'ok', detail: '本周已写 4 张卡片' },
      { name: '渠道登录态', state: 'warn', detail: '有 1 个渠道需要重新登录' },
      { name: '离线补发队列', state: 'warn', detail: '2 条等待重试' },
    ],
  },
};

const demoState = { route: 'overview', pages: { overview: 1, inspirations: 1, qa: 1 }, sizes: { overview: 5, inspirations: 5, qa: 5 } };
const DEMO_SVG_NS = ['http', '://', 'www.w3.org', '/2000/svg'].join('');

function demoCoverDataUri(color, ratio, label) {
  const w = 320;
  const h = Math.round(w / ratio);
  const svg =
    '<svg xmlns="' + DEMO_SVG_NS + '" width="' + w + '" height="' + h + '">' +
    '<rect width="100%" height="100%" fill="' + color + '"/>' +
    '<text x="50%" y="50%" fill="rgba(255,255,255,.72)" font-family="system-ui" font-size="14" text-anchor="middle" dominant-baseline="middle">' +
    label + '</text></svg>';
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
    root.appendChild(demoPageHead('今日作战台', '静态演示：六个入口、分页、说明气泡、海报墙、弹层均来自拆分后的真实组件'));
    const kpiWrap = el('div', 'bento-grid');
    for (const kpi of DEMO_DATA.overview.kpis) {
      const card = el('div', 'kpi-card');
      card.appendChild(el('span', { class: 'kpi-label', text: kpi.label }));
      card.appendChild(el('span', { class: 'kpi-value', text: kpi.value }));
      card.appendChild(el('span', { class: 'kpi-trend', text: kpi.hint }));
      kpiWrap.appendChild(card);
    }
    root.appendChild(demoPanel('关键指标', DEMO_DATA.overview.kicker, [kpiWrap]));
    root.appendChild(demoPanel('今天要做的事', '翻页自动滚回顶部', [demoList(DEMO_DATA.overview.tasks, 'overview', '#view-root')], 'demoTodayTasks'));
  },
  works(root) {
    root.appendChild(demoPageHead('内容与把关', '海报墙 3 列排布，按封面比例自动分档'));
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
          cover: renderCover({ platform: item.platform, src: demoCoverDataUri(item.color, item.ratio, item.tag), alt: item.title }),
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
      main.appendChild(el('div', { class: 'list-sub', text: item.items.length > 0 ? item.items.join('　') : '当天没有安排' }));
      row.appendChild(main);
      row.appendChild(item.items.length === 0 ? renderChip({ tone: 'muted', text: '空档' }) : renderChip({ tone: 'info', text: item.items.length + ' 篇' }));
      grid.appendChild(row);
    }
    root.appendChild(demoPanel('本周排期', '静态示例', [grid]));
  },
  inspirations(root) {
    root.appendChild(demoPageHead('选题弹药库', '素材持续增长，列表自动分页'));
    root.appendChild(demoPanel('候选选题', '每页 5 条', [demoList(DEMO_DATA.inspirations, 'inspirations', '#view-root')], 'demoIdeasList'));
  },
  qa(root) {
    root.appendChild(demoPageHead('问答与线索', '问题池与高意向线索分卡展示'));
    root.appendChild(demoPanel('问题池', '静态示例', [demoList(DEMO_DATA.qa.questions, 'qa', '#view-root')]));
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
    root.appendChild(demoPageHead('通道与运维', '展示组件反馈、弹层与空态样式'));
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
    root.appendChild(demoPanel('运行状态', '静态示例', [rows]));
    const buttons = el('div', 'toolbar');
    const toastBtn = el('button', { class: 'btn btn-sm', type: 'button', text: '弹一条 Toast' });
    toastBtn.addEventListener('click', () => showToast('演示提示 · 通用组件运行正常'));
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
      openSheet({ title: '演示抽屉', body: el('p', { class: 'panel-note', text: '移动端与桌面端共用的底部抽屉组件。' }) })
    );
    buttons.appendChild(toastBtn);
    buttons.appendChild(dlgBtn);
    buttons.appendChild(sheetBtn);
    root.appendChild(demoPanel('反馈与浮层', '点击验证交互', [buttons, renderEmpty({ title: '空态组件示例', desc: '无数据时给出清晰中文说明与下一步动作' })]));
  },
};

registerHelp('demoTodayTasks', {
  title: '「今天要做的事」说明',
  sections: [['来源', '汇总待发作品、复盘卡、登录态与排期空档。']],
});
registerHelp('demoIdeasList', {
  title: '分页组件说明',
  sections: [['自动回顶', '翻页后平滑回到列表顶部，仅 1 页时自动隐藏不占位。']],
});

function renderDemo() {
  const root = document.getElementById('view-root');
  if (!root) return;
  root.replaceChildren();
  const fn = DEMO_RENDERERS[demoState.route] || DEMO_RENDERERS.overview;
  fn(root);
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
  renderDemo();
}

bootDemo();
`;

const DEMO_CSS = `/* 离线演示专用布局与原生弹层样式（全部复用 tokens.css 令牌，零裸色值） */
.shell {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}
.topbar {
  position: sticky;
  top: 0;
  z-index: var(--z-sticky);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-4);
  padding: var(--sp-3) var(--sp-6);
  background: var(--bg-glass);
  backdrop-filter: blur(16px);
  border-bottom: 1px solid var(--line);
}
.brand {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  flex-shrink: 0;
}
.brand-icon.as-text {
  width: 34px;
  height: 34px;
  border-radius: var(--r-sm);
  background: var(--t1);
  color: var(--on-t1);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: var(--fs-md);
  font-weight: var(--fw-bold);
  box-shadow: var(--sh-sm);
}
.brand-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.brand-title {
  font-size: var(--fs-md);
  font-weight: var(--fw-bold);
  color: var(--t1);
  line-height: 1.2;
}
.brand-sub {
  font-size: var(--fs-2xs);
  color: var(--t3);
}
.nav-wrap {
  min-width: 0;
  flex: 1 1 auto;
  display: flex;
  justify-content: center;
}
.status-pill {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: var(--r-pill);
  font-size: var(--fs-xs);
  font-weight: var(--fw-medium);
  white-space: nowrap;
}
.status-pill.ok {
  background: var(--good-bg);
  color: var(--good);
  border: 1px solid var(--good-bd);
}
.view-stage {
  width: 100%;
  max-width: 1200px;
  margin: 0 auto;
  padding: var(--sp-6) var(--sp-5) var(--sp-9);
}
.view-root {
  display: flex;
  flex-direction: column;
  gap: var(--sp-5);
}
.page-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--sp-4);
}
.page-title {
  margin: 0;
  font-size: var(--fs-2xl);
  font-weight: var(--fw-bold);
  color: var(--t1);
  line-height: var(--lh-tight);
}
.page-desc {
  margin: var(--sp-1) 0 0;
  font-size: var(--fs-sm);
  color: var(--t2);
}
.panel {
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: var(--r-card);
  padding: var(--card-pad);
  box-shadow: var(--sh-1);
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
}
.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--sp-2);
}
.panel-title {
  margin: 0;
  font-size: var(--fs-lg);
  font-weight: var(--fw-bold);
  color: var(--t1);
}
.panel-note {
  font-size: var(--fs-xs);
  color: var(--t3);
  margin: 0;
}
.bento-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--sp-3);
}
.kpi-card {
  background: var(--card-soft);
  border: 1px solid var(--line);
  border-radius: var(--r-sm);
  padding: var(--sp-4);
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
}
.kpi-label {
  font-size: var(--fs-xs);
  color: var(--t3);
}
.kpi-value {
  font-size: var(--fs-2xl);
  font-weight: var(--fw-bold);
  color: var(--t1);
  line-height: var(--lh-tight);
}
.kpi-trend {
  font-size: var(--fs-xs);
  color: var(--t2);
}
.list-stack {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--line);
}
.list-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-3);
  padding: var(--sp-3) var(--sp-2);
  border-bottom: 1px solid var(--line);
}
.list-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.list-title {
  font-size: var(--fs-base);
  font-weight: var(--fw-medium);
  color: var(--t1);
}
.list-sub {
  font-size: var(--fs-xs);
  color: var(--t3);
}
.toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--sp-2);
}
dialog.dialog,
dialog.sheet {
  padding: 0;
  border: 1px solid var(--line2);
  background: var(--card);
  color: var(--t1);
  box-shadow: var(--sh-dialog);
  max-width: min(460px, calc(100vw - 32px));
  width: 100%;
  border-radius: var(--r-xl);
}
dialog.dialog::backdrop,
dialog.sheet::backdrop {
  background: var(--scrim);
}
dialog.sheet {
  margin-bottom: 0;
  border-bottom-left-radius: 0;
  border-bottom-right-radius: 0;
  box-shadow: var(--sh-sheet);
}
.dialog-body,
.sheet-body {
  padding: var(--sp-5);
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
}
.sheet-grabber {
  width: 40px;
  height: 4px;
  border-radius: var(--r-pill);
  background: var(--line3);
  margin: 0 auto;
}
.dialog-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.dialog-title {
  margin: 0;
  font-size: var(--fs-lg);
  font-weight: var(--fw-bold);
  color: var(--t1);
}
.dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--sp-2);
}
@media (max-width: 900px) {
  .topbar {
    flex-wrap: wrap;
    padding: var(--sp-3) var(--sp-4);
  }
  .bento-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
`;

const DEMO_INDEX_HTML = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="theme-color" content="#14161a" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <title>通用工作台 · 离线静态演示</title>
    <link rel="stylesheet" href="./tokens.css" />
    <link rel="stylesheet" href="./app.css" />
    <link rel="stylesheet" href="./mobile.css" />
    <link rel="stylesheet" href="./demo.css" />
  </head>
  <body>
    <div class="bgfx" aria-hidden="true"></div>
    <div class="shell">
      <header class="topbar">
        <div class="brand">
          <span class="brand-icon as-text" aria-hidden="true">演</span>
          <div class="brand-text">
            <strong class="brand-title">协作工作台 · 离线演示</strong>
            <span class="brand-sub">静态示例数据，可直接双击打开，无需启动服务</span>
          </div>
        </div>
        <div class="nav-wrap" id="nav-host"></div>
        <div class="status-group" aria-live="polite">
          <span class="status-pill ok">离线演示</span>
        </div>
      </header>
      <main class="view-stage" id="view-stage" tabindex="-1">
        <div class="view-root" id="view-root"></div>
      </main>
    </div>
    <div class="toast-host" id="toast-host" aria-live="polite"></div>
    <script src="./app.js" defer></script>
  </body>
</html>
`;

export function buildDemoAppJs() {
  const parts = [
    '/* 由 scripts/build-demo.mjs 自动生成，支持 file:// 协议直接打开 */',
    '(function () {',
    "  'use strict';",
  ];
  for (const name of DEMO_COMPONENT_ORDER) {
    const file = path.join(PUBLIC_DIR, 'components', `${name}.js`);
    if (!fs.existsSync(file)) throw new Error(`缺少组件源码：${file}`);
    parts.push(`\n  /* ===== components/${name}.js ===== */`);
    parts.push(stripModuleSyntax(fs.readFileSync(file, 'utf8')));
  }
  parts.push('\n  /* ===== demo-main ===== */');
  parts.push(DEMO_MAIN_JS);
  parts.push('})();\n');
  return parts.join('\n');
}

export function buildDemoBundle(outDir = DEFAULT_OUT_DIR) {
  fs.mkdirSync(outDir, { recursive: true });
  const appJs = buildDemoAppJs();
  const outputs = [
    { name: 'app.js', content: appJs },
    { name: 'index.html', content: DEMO_INDEX_HTML },
    { name: 'tokens.css', content: fs.readFileSync(path.join(PUBLIC_DIR, 'tokens.css'), 'utf8') },
    { name: 'app.css', content: fs.readFileSync(path.join(PUBLIC_DIR, 'app.css'), 'utf8') },
    { name: 'mobile.css', content: fs.readFileSync(path.join(PUBLIC_DIR, 'mobile.css'), 'utf8') },
    { name: 'demo.css', content: DEMO_CSS },
  ];
  const files = [];
  for (const item of outputs) {
    const dest = path.join(outDir, item.name);
    fs.writeFileSync(dest, item.content, 'utf8');
    files.push({ file: item.name, bytes: Buffer.byteLength(item.content) });
  }
  const sha = crypto.createHash('sha256').update(appJs).digest('hex').slice(0, 12);
  return { ok: true, outDir, appJsBytes: Buffer.byteLength(appJs), appJsSha: sha, files };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let outDir = DEFAULT_OUT_DIR;
  const idx = process.argv.indexOf('--out');
  if (idx >= 0 && process.argv[idx + 1]) {
    outDir = path.resolve(process.argv[idx + 1]);
  }
  const result = buildDemoBundle(outDir);
  console.log(JSON.stringify(result, null, 2));
}
