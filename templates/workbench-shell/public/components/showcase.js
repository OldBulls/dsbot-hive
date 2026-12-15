/**
 * 组件最小示例（通用组件层）
 * - 使用中性示例文案与几何图形封面，零平台字面量、零外链
 */
import { el, SVG_NS } from './dom.js';
import { renderPager, scrollAnchorIntoView } from './pager.js';
import { registerHelp, helpButton, renderTitleWithHelp } from './help.js';
import { renderCover } from './cover.js';
import { renderPosterWall, renderPosterCard } from './poster.js';
import { renderChip, statusChip } from './chip.js';
import { showToast } from './toast.js';
import { openDialog, openSheet } from './dialog.js';
import { renderEmpty, renderError, renderSkeleton } from './states.js';
import { createTabBar } from './tabbar.js';

const DEMO_HELP_KEY = 'componentShowcase';

function makeShowcaseCover(color, ratio) {
  const w = 240;
  const h = Math.round(w / ratio);
  const svg = `<svg xmlns="${SVG_NS}" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${color}"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function makeShowcaseSection(title, desc, body) {
  const box = el('section', 'panel');
  box.appendChild(el('div', 'panel-head', [el('h3', { class: 'panel-title', text: title })]));
  if (desc) box.appendChild(el('p', { class: 'panel-note', text: desc }));
  box.appendChild(body);
  return box;
}

export function renderComponentShowcase(root) {
  registerHelp(DEMO_HELP_KEY, {
    title: '这个说明气泡怎么接',
    sections: [
      ['为什么用弹层', '概念解释不该占正文位置；点一下才展开，读完自动收起。'],
      ['文案来自哪里', '由页面自己 registerHelp 注入，组件本身不带任何业务文案。'],
      ['无障碍', '原生 dialog 自带焦点锁定，Esc 与点击遮罩都能关闭。'],
    ],
  });

  const wrap = el('div', 'showcase-stack');

  const pagerDemo = el('div');
  const pgDemoState = { total: 42, page: 1, pageSize: 10 };
  const redrawPagerDemo = () => {
    pagerDemo.replaceChildren(
      el('p', { class: 'panel-note', text: `演示数据：共 ${pgDemoState.total} 条，当前第 ${pgDemoState.page} 页` }),
      renderPager({
        total: pgDemoState.total,
        page: pgDemoState.page,
        pageSize: pgDemoState.pageSize,
        scrollTarget: pagerDemo,
        onChange: ({ page, pageSize, scrollTarget }) => {
          pgDemoState.page = page;
          pgDemoState.pageSize = pageSize;
          redrawPagerDemo();
          if (scrollTarget) scrollAnchorIntoView(scrollTarget);
        },
      }) || el('p', { class: 'panel-note', text: '只有 1 页时组件整体不渲染' })
    );
  };
  redrawPagerDemo();
  wrap.appendChild(makeShowcaseSection('分页条', '唯一实现，1 页自动隐藏，翻页回列表顶部', pagerDemo));

  const helpDemo = el('div', 'showcase-stack');
  helpDemo.appendChild(
    renderTitleWithHelp({
      text: '短标题：问号紧跟在文字后面',
      helpKey: DEMO_HELP_KEY,
      helpLabel: '查看说明气泡示例',
      tag: 'h4',
    })
  );
  helpDemo.appendChild(helpButton(DEMO_HELP_KEY, '查看说明气泡'));
  wrap.appendChild(makeShowcaseSection('说明气泡', '文案由调用方注入；问号紧跟标题文字，长标题锚右上角', helpDemo));

  const bar = createTabBar({
    tabs: [
      { id: 'overview', label: '今日作战台', icon: 'sun' },
      { id: 'works', label: '内容与把关', icon: 'layers' },
      { id: 'calendar', label: '发稿排期', icon: 'calendar', badge: 3 },
      { id: 'inspirations', label: '选题弹药库', icon: 'list' },
      { id: 'qa', label: '问答与线索', icon: 'chat' },
      { id: 'ops', label: '通道与运维', icon: 'wrench', badge: 1 },
    ],
  });
  const barHost = el('div');
  barHost.appendChild(bar.element);
  wrap.appendChild(makeShowcaseSection('顶部 Tabbar', '可配置入口与滚动进度胶囊', barHost));

  const covers = el('div', 'showcase-row');
  covers.appendChild(renderCover({ ratio: 9 / 16, src: makeShowcaseCover('#1d1d1f', 9 / 16), alt: '竖版封面示例', tag: '竖版' }));
  covers.appendChild(renderCover({ ratio: 1, src: makeShowcaseCover('#ff2442', 1), alt: '方形封面示例', tag: '方形' }));
  covers.appendChild(renderCover({ ratio: 16 / 9, src: makeShowcaseCover('#00a1d6', 16 / 9), alt: '横版封面示例', tag: '横版' }));
  covers.appendChild(renderCover({ ratio: 2.35, alt: '无封面示例', tag: '无封面' }));
  wrap.appendChild(makeShowcaseSection('封面四套版式', '竖版 / 方形 / 横版 / 无封面，比例来自平台配置', covers));

  const wall = renderPosterWall({
    items: [
      { title: '示例海报一', ratio: 3 / 4, color: '#6d28d9', meta: ['示例分类', '更新于今天'] },
      { title: '示例海报二', ratio: 1, color: '#0ea5e9', meta: ['示例分类'] },
      { title: '示例海报三', ratio: 16 / 9, color: '#10b981', meta: ['示例分类', '含两行说明'] },
    ],
    renderCard: (item) =>
      renderPosterCard({
        cover: renderCover({ ratio: item.ratio, src: makeShowcaseCover(item.color, item.ratio), alt: `${item.title}封面` }),
        title: item.title,
        meta: item.meta,
      }),
  });
  wrap.appendChild(makeShowcaseSection('海报墙', '纯 CSS 瀑布流，手机自动降为单列', wall));

  const chips = el('div', 'toolbar', [
    renderChip({ tone: 'good', text: '正常' }),
    renderChip({ tone: 'warn', text: '需关注' }),
    renderChip({ tone: 'crit', text: '异常' }),
    renderChip({ tone: 'info', text: '进行中' }),
    renderChip({ tone: 'muted', text: '已归档' }),
    statusChip('in_progress'),
  ]);
  wrap.appendChild(makeShowcaseSection('状态胶囊', '后端枚举一律翻译成中文再上屏', chips));

  const actions = el('div', 'toolbar');
  actions.appendChild(
    el('button', {
      class: 'btn btn-sm',
      type: 'button',
      text: '弹一条 Toast',
      onClick: () => showToast('已保存，2.4 秒后自动消失'),
    })
  );
  actions.appendChild(
    el('button', {
      class: 'btn btn-sm',
      type: 'button',
      text: '打开对话框',
      onClick: () =>
        openDialog({
          title: '确认执行',
          body: el('p', { class: 'panel-note', text: '这里是对话框正文，按钮与关闭行为都由调用方决定。' }),
          actions: [{ label: '取消' }, { label: '确认', tone: 'primary', onClick: () => showToast('已确认') }],
        }),
    })
  );
  actions.appendChild(
    el('button', {
      class: 'btn btn-sm',
      type: 'button',
      text: '打开底部抽屉',
      onClick: () =>
        openSheet({
          title: '手机端抽屉',
          body: el('p', { class: 'panel-note', text: '手机上从底部上滑，桌面上同样能用；Esc 或点遮罩关闭。' }),
        }),
    })
  );
  wrap.appendChild(makeShowcaseSection('反馈与浮层', 'Toast 单行不打断；对话框与抽屉走原生 dialog', actions));

  const states = el('div', 'showcase-states');
  states.appendChild(renderEmpty({ title: '还没有内容', desc: '空态要说明「为什么空」和「下一步做什么」' }));
  states.appendChild(renderError({ title: '加载失败', desc: '网络抖动时给一句人话，并留一个重试入口', onRetry: () => showToast('正在重试…') }));
  states.appendChild(renderSkeleton(4));
  wrap.appendChild(makeShowcaseSection('空态 / 错误态 / 骨架屏', '三态统一形态，避免每页各写一套', states));

  root.appendChild(makeShowcaseSection('通用组件示例', '这些组件都在 public/components/ 下，可单独引入到任何业务页面', wrap));
}
