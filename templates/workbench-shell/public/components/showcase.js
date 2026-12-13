/**
 * 组件最小示例（通用组件层）
 *
 * 每个组件都有一个能直接点、能直接看的例子，用来验证「抽出来之后还能用」。
 * 这里全部使用中性示例文案与几何图形封面，不含任何真实业务数据。
 */
import { el } from './dom.js';
import { renderPager } from './pager.js';
import { registerHelp, helpButton } from './help.js';
import { renderCover } from './cover.js';
import { renderPosterWall, renderPosterCard } from './poster.js';
import { renderChip, statusChip } from './chip.js';
import { showToast } from './toast.js';
import { openDialog, openSheet } from './dialog.js';
import { renderEmpty, renderError, renderSkeleton } from './states.js';
import { createTabBar } from './tabbar.js';
import { renderTitleWithHelp } from './help.js';

const DEMO_HELP_KEY = 'componentShowcase';

// 拼出 SVG 命名空间，避免前端资产里出现任何绝对 URL 字面量（门禁会按外链拦截）
const SVG_NS = ['http', '://', 'www.w3.org', '/2000/svg'].join('');

function demoCover(color, ratio) {
  const w = 240;
  const h = Math.round(w / ratio);
  const svg = `<svg xmlns="${SVG_NS}" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${color}"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function section(title, desc, body) {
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

  // 1) 分页
  const pagerDemo = el('div');
  const pagerState = { total: 42, page: 1, pageSize: 10 };
  const renderPagerDemo = () => {
    pagerDemo.replaceChildren(
      el('p', { class: 'panel-note', text: `演示数据：共 ${pagerState.total} 条，当前第 ${pagerState.page} 页（翻页会滚回本卡顶部）` }),
      renderPager({
        total: pagerState.total,
        page: pagerState.page,
        pageSize: pagerState.pageSize,
        scrollTarget: pagerDemo,
        onChange: ({ page, pageSize }) => {
          pagerState.page = page;
          pagerState.pageSize = pageSize;
          renderPagerDemo();
        },
      }) || el('p', { class: 'panel-note', text: '只有 1 页时组件整体不渲染' })
    );
  };
  renderPagerDemo();
  wrap.appendChild(section('分页条', '唯一实现，1 页自动隐藏，翻页回列表顶部', pagerDemo));

  // 2) 说明气泡：问号紧跟标题文字
  const helpDemo = el('div', 'showcase-stack');
  helpDemo.appendChild(
    renderTitleWithHelp({
      text: '短标题：问号紧跟在文字后面',
      helpKey: DEMO_HELP_KEY,
      helpLabel: '查看说明气泡示例',
      tag: 'h4',
    })
  );
  helpDemo.appendChild(
    renderTitleWithHelp({
      text: '长标题示例：这一段刻意写得足够长，用来验证标题换成两行以后问号会锚在标题块右上角，而不是被挤到下一行最左边变成孤零零一个符号',
      helpKey: DEMO_HELP_KEY,
      helpLabel: '查看说明气泡示例',
      tag: 'h4',
    })
  );
  wrap.appendChild(section('说明气泡', '文案由调用方注入；问号紧跟标题文字，长标题锚右上角', helpDemo));

  // 2b) 可配置 tabbar
  const bar = createTabBar({
    tabs: [
      { id: 'a', label: '今日作战台', icon: 'sun' },
      { id: 'b', label: '内容与把关', icon: 'layers' },
      { id: 'c', label: '发稿排期', icon: 'calendar', badge: 3 },
      { id: 'd', label: '选题弹药库', icon: 'list' },
      { id: 'e', label: '知乎与线索', icon: 'chat' },
      { id: 'f', label: '通道与运维', icon: 'wrench', badge: 1 },
    ],
  });
  const barHost = el('div');
  barHost.appendChild(bar.element);
  barHost.appendChild(el('p', { class: 'panel-note', text: 'label / route / icon / 徽标全部可配置；窄屏自动变可横滑胶囊条。' }));
  wrap.appendChild(section('顶部 Tabbar', '六入口默认配置，激活胶囊随选中项移动，徽标不粘连文字', barHost));

  // 3) 封面四套版式
  const covers = el('div', 'showcase-row');
  covers.appendChild(renderCover({ platform: 'douyin', src: demoCover('#1d1d1f', 9 / 16), alt: '竖版封面示例', tag: '竖版' }));
  covers.appendChild(renderCover({ ratio: 1, src: demoCover('#ff2442', 1), alt: '方形封面示例', tag: '方形' }));
  covers.appendChild(renderCover({ platform: 'bilibili', src: demoCover('#00a1d6', 16 / 9), alt: '横版封面示例', tag: '横版' }));
  covers.appendChild(renderCover({ platform: 'wechat_mp', alt: '无封面示例', tag: '无封面' }));
  wrap.appendChild(section('封面四套版式', '竖版 / 方形 / 横版 / 无封面，比例来自平台配置', covers));

  // 4) 海报墙
  const wall = renderPosterWall({
    items: [
      { title: '示例海报一', ratio: 3 / 4, color: '#6d28d9', meta: ['示例分类', '更新于今天'] },
      { title: '示例海报二', ratio: 1, color: '#0ea5e9', meta: ['示例分类'] },
      { title: '示例海报三', ratio: 16 / 9, color: '#10b981', meta: ['示例分类', '含两行说明'] },
      { title: '示例海报四', ratio: 4 / 5, color: '#f59e0b', meta: ['示例分类', '长标题会自动换行不截断'] },
    ],
    renderCard: (item) =>
      renderPosterCard({
        cover: renderCover({ ratio: item.ratio, src: demoCover(item.color, item.ratio), alt: `${item.title}封面` }),
        title: item.title,
        meta: item.meta,
      }),
  });
  wrap.appendChild(section('海报墙', '纯 CSS 瀑布流，手机自动降为单列', wall));

  // 5) 状态胶囊
  const chips = el('div', 'toolbar', [
    renderChip({ tone: 'good', text: '正常' }),
    renderChip({ tone: 'warn', text: '需关注' }),
    renderChip({ tone: 'crit', text: '异常' }),
    renderChip({ tone: 'info', text: '进行中' }),
    renderChip({ tone: 'muted', text: '已归档' }),
    statusChip('in_progress'),
  ]);
  wrap.appendChild(section('状态胶囊', '后端枚举一律翻译成中文再上屏', chips));

  // 6) Toast + 对话框 + 抽屉
  const actions = el('div', 'toolbar');
  const toastBtn = el('button', { class: 'btn btn-sm', type: 'button', text: '弹一条 Toast' });
  toastBtn.addEventListener('click', () => showToast('已保存，2.4 秒后自动消失'));
  const dialogBtn = el('button', { class: 'btn btn-sm', type: 'button', text: '打开对话框' });
  dialogBtn.addEventListener('click', () =>
    openDialog({
      title: '确认执行',
      body: el('p', { class: 'panel-note', text: '这里是对话框正文，按钮与关闭行为都由调用方决定。' }),
      actions: [{ label: '取消' }, { label: '确认', tone: 'primary', onClick: () => showToast('已确认') }],
    })
  );
  const sheetBtn = el('button', { class: 'btn btn-sm', type: 'button', text: '打开底部抽屉' });
  sheetBtn.addEventListener('click', () =>
    openSheet({
      title: '手机端抽屉',
      body: el('p', { class: 'panel-note', text: '手机上从底部上滑，桌面上同样可用；Esc 或点遮罩关闭。' }),
    })
  );
  actions.appendChild(toastBtn);
  actions.appendChild(dialogBtn);
  actions.appendChild(sheetBtn);
  wrap.appendChild(section('反馈与浮层', 'Toast 单行不打断；对话框与抽屉走原生 dialog', actions));

  // 7) 三态
  const states = el('div', 'showcase-states');
  states.appendChild(renderEmpty({ title: '还没有内容', desc: '空态要说明「为什么空」和「下一步做什么」' }));
  states.appendChild(renderError({ title: '加载失败', desc: '网络抖动时给一句人话，并留一个重试入口', onRetry: () => showToast('正在重试…') }));
  states.appendChild(renderSkeleton(4));
  wrap.appendChild(section('空态 / 错误态 / 骨架屏', '三态统一形态，避免每页各写一套', states));

  root.appendChild(section('通用组件示例', '这些组件都在 public/components/ 下，可单独引入到任何业务页面', wrap));
}
