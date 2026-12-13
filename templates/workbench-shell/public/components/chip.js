/**
 * 状态胶囊与徽章（通用组件）
 *
 * 后端枚举一律翻译成中文再上屏：STATUS_LABELS 可整体覆写（registerStatusLabels），
 * 未登记的状态显示「进行中」而不是裸露英文 key。
 */
import { el, labelOf } from './dom.js';

export const DEFAULT_STATUS_LABELS = Object.freeze({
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

export const DEFAULT_STATUS_TONES = Object.freeze({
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

export function registerStatusLabels(labels = {}, tones = {}) {
  statusLabels = { ...statusLabels, ...labels };
  statusTones = { ...statusTones, ...tones };
}

export function statusText(raw) {
  return labelOf(statusLabels, String(raw || '').trim().toLowerCase(), '进行中');
}

export function statusTone(raw) {
  return labelOf(statusTones, String(raw || '').trim().toLowerCase(), 'muted');
}

const TONE_CLASS = { good: 'chip-good', warn: 'chip-warn', crit: 'chip-crit', info: 'chip-info', muted: 'chip-muted' };

export function renderChip({ tone = 'muted', text = '', className = '' } = {}) {
  const cls = TONE_CLASS[tone] || TONE_CLASS.muted;
  return el('span', { class: `chip ${cls}${className ? ' ' + className : ''}`, text });
}

/** 状态胶囊：传后端原始状态即可。 */
export function statusChip(raw, customText = '') {
  return renderChip({ tone: statusTone(raw), text: customText || statusText(raw) });
}

/** 徽章（更小的计数/标签用）。 */
export function renderBadge(raw, customText = '') {
  const tone = statusTone(raw);
  return el('span', { class: tone && tone !== 'muted' ? `badge ${tone === 'crit' ? 'bad' : tone}` : 'badge', text: customText || statusText(raw) });
}
