/**
 * 海报墙（通用组件层，纯 CSS 瀑布流）
 */
import { el } from './dom.js';

export function renderPosterWall({ items = [], renderCard = () => el('div'), emptyText = '暂无海报' } = {}) {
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

export function renderPosterCard({ cover = null, title = '', meta = [] } = {}) {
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
