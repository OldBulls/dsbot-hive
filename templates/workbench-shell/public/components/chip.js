/**
 * 状态胶囊与徽章（通用组件层）
 * - 同时支持母版通用状态枚举与工作台作品红灯/复盘留档/二次编辑窗口语义
 */
import { el, labelOf } from './dom.js';
import { WORK_STATUS_LABELS, COMPLIANCE_LEVEL_LABELS } from './i18n.js';
import { helpButton } from './help.js';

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

export function renderBadge(raw, customText = '') {
  const tone = statusTone(raw);
  return el('span', {
    class: tone && tone !== 'muted' ? `badge ${tone === 'crit' ? 'bad' : tone}` : 'badge',
    text: customText || statusText(raw),
  });
}

export const ACTIVE_RED_STATUSES = new Set(['drafting', 'ready', 'awaiting_publish', 'scheduled']);

export function isRedBlockedWork(w) {
  if (!w || typeof w !== 'object') return false;
  return Boolean(w.compliance_level === 'red' && ACTIVE_RED_STATUSES.has(w.status) && !w.review_archived);
}

export function statusLabelOfWork(w) {
  if (!w || typeof w !== 'object') return '状态未知';
  if (isRedBlockedWork(w)) return '红灯待修';
  return labelOf(WORK_STATUS_LABELS, w.status, '状态未知');
}

export function statusChip(workOrStatus, customText = '') {
  if (workOrStatus && typeof workOrStatus === 'object') {
    if (isRedBlockedWork(workOrStatus)) {
      return el('span', { class: 'chip chip-red', text: customText || statusLabelOfWork(workOrStatus) });
    }
    const status = workOrStatus.status;
    const cls =
      status === 'published'
        ? 'chip-green'
        : status === 'restricted'
          ? 'chip-red'
          : status === 'scheduled' || status === 'awaiting_publish' || status === 'ready'
            ? 'chip-info'
            : 'chip-muted';
    return el('span', { class: `chip ${cls}`, text: customText || statusLabelOfWork(workOrStatus) });
  }
  const raw = String(workOrStatus || '');
  if (Object.prototype.hasOwnProperty.call(WORK_STATUS_LABELS, raw)) {
    const cls =
      raw === 'published'
        ? 'chip-green'
        : raw === 'restricted'
          ? 'chip-red'
          : raw === 'scheduled' || raw === 'awaiting_publish' || raw === 'ready'
            ? 'chip-info'
            : 'chip-muted';
    return el('span', { class: `chip ${cls}`, text: customText || labelOf(WORK_STATUS_LABELS, raw, '状态未知') });
  }
  return renderChip({ tone: statusTone(raw), text: customText || statusText(raw) });
}

export function complianceLabelOfWork(w) {
  if (!w || typeof w !== 'object') return '待检测';
  if (w.status === 'idea') return '选题期免检';
  if (w.review_archived) return '复盘留档';
  if (w.status === 'published' && w.compliance_level === 'red' && w.edit_window_state === 'editable') {
    return '可二次编辑';
  }
  return labelOf(COMPLIANCE_LEVEL_LABELS, w.compliance_level, '待检测');
}

export function levelChip(workOrLevel) {
  if (workOrLevel && typeof workOrLevel === 'object') {
    if (workOrLevel.status === 'idea') {
      return el('span', { class: 'chip chip-muted', text: '选题期免检' });
    }
    if (workOrLevel.observe_state === 'observed' && !workOrLevel.review_archived) {
      return el('span', { class: 'chip chip-muted', text: '上线后观察' });
    }
    if (workOrLevel.review_archived) {
      const chip = el('span', { class: 'chip chip-muted', text: '复盘留档' });
      if (typeof helpButton !== 'function') return chip;
      return el('span', { class: 'chip-inline' }, [chip, helpButton('reviewArchive', '查看复盘留档说明')]);
    }
    if (
      workOrLevel.status === 'published' &&
      workOrLevel.compliance_level === 'red' &&
      workOrLevel.edit_window_state === 'editable'
    ) {
      return el('span', { class: 'chip chip-yellow', text: '可二次编辑' });
    }
    return levelChip(workOrLevel.compliance_level);
  }
  const level = workOrLevel;
  const cls =
    level === 'green' || level === 'pass'
      ? 'chip-green'
      : level === 'yellow' || level === 'warn'
        ? 'chip-yellow'
        : level === 'red' || level === 'fail'
          ? 'chip-red'
          : 'chip-muted';
  return el('span', { class: `chip ${cls}`, text: labelOf(COMPLIANCE_LEVEL_LABELS, level, '待检测') });
}
