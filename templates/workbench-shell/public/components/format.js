/**
 * 日期、文本、指标占比与中文业务格式化工具（通用组件层）
 * - 全文件零平台字面量、零外链
 */
import { labelOf } from './dom.js';
import { ACTION_LABELS, PLATFORM_LABELS, describeCodeZh } from './i18n.js';

export const MULTI_ENTRY_TITLE_RE = /(?:^|\s*\/\s*|\s*[|｜]\s*)(头条|次条|第[一二三四五六七八九十\d]+条|[一二三四五六七八九十]+条)\s*[：:]\s*/;

let ruleDetailAliasMap = {};
let qaQuestionPrefixLabel = '问答问题';

export function registerFormatConfig({ ruleDetailAliases = null, qaQuestionPrefix = '' } = {}) {
  if (ruleDetailAliases && typeof ruleDetailAliases === 'object') {
    ruleDetailAliasMap = { ...ruleDetailAliases };
  }
  if (qaQuestionPrefix) {
    qaQuestionPrefixLabel = String(qaQuestionPrefix);
  }
}

export function splitMultiEntryTitle(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  const parts = text.split(MULTI_ENTRY_TITLE_RE);
  if (parts.length < 4) return null;
  const entries = [];
  if (parts[0] && parts[0].trim()) entries.push({ label: '', text: parts[0].trim() });
  for (let i = 1; i + 1 < parts.length; i += 2) {
    const label = String(parts[i] || '').trim();
    const body = String(parts[i + 1] || '').trim();
    if (body) entries.push({ label, text: body });
  }
  if (entries.length < 2) return null;
  if (!entries.some((e) => e.label)) return null;
  return entries;
}

export function todayShanghaiStr(ms = Date.now()) {
  const d = new Date(Number(ms) + 8 * 3600 * 1000);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function overdueDaysOfWork(w, todayStr = todayShanghaiStr()) {
  if (!w || !w.plan_date) return 0;
  if (w.status === 'published' || w.status === 'restricted' || w.review_archived) return 0;
  const todayMs = Date.parse(`${todayStr}T00:00:00+08:00`);
  const planMs = Date.parse(`${w.plan_date}T00:00:00+08:00`);
  if (!Number.isFinite(todayMs) || !Number.isFinite(planMs)) return 0;
  const diff = Math.floor((todayMs - planMs) / 86400000);
  return diff > 0 ? diff : 0;
}

export function isVisibleOnSchedule(w) {
  if (!w) return false;
  const archived = w.review_archived === true || Number(w.review_archived || 0) === 1;
  if (!archived) return true;
  return w.status === 'published' || w.status === 'restricted';
}

export function isNeedsProductionWork(w, todayStr = todayShanghaiStr()) {
  if (!w || w.status !== 'idea' || w.review_archived || !w.plan_date) return false;
  const todayMs = Date.parse(`${todayStr}T00:00:00+08:00`);
  const planMs = Date.parse(`${w.plan_date}T00:00:00+08:00`);
  if (!Number.isFinite(todayMs) || !Number.isFinite(planMs)) return false;
  return planMs <= todayMs + 2 * 86400000;
}

export function cleanTitle(raw) {
  const prefix = qaQuestionPrefixLabel || '问答问题';
  return String(raw || '')
    .replace(/（`question\/(\d+)`）/g, `（${prefix} $1）`)
    .replace(/`question\/(\d+)`/g, `${prefix} $1`)
    .replace(/`/g, '')
    .trim();
}

export function cleanMobileFocusTitle(raw) {
  const src = String(raw || '').trim();
  const stripped = src.replace(/(?:\s+#[^\s#]+)+\s*$/, '').trim();
  return stripped || src;
}

export function safeTruncate(raw, maxChars = 18) {
  const chars = Array.from(String(raw || ''));
  if (chars.length <= maxChars) return chars.join('');
  return `${chars.slice(0, Math.max(1, maxChars - 1)).join('')}…`;
}

export function formatRuleDetail(detail) {
  if (!detail) return '';
  const keys = Object.keys(ruleDetailAliasMap);
  if (keys.length === 0) return String(detail);
  const re = new RegExp(`\\b(${keys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'g');
  return String(detail).replace(re, (m) => ruleDetailAliasMap[m] || m);
}

export function fmtTime(ms) {
  if (!ms) return '暂无';
  const d = new Date(Number(ms));
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

export function fmtHHMM(ms) {
  if (!ms) return '--:--';
  const d = new Date(Number(ms));
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function fmtCountdown(sec) {
  const s = Math.max(0, Math.floor(Number(sec || 0)));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function kbRecoveryLabel(rec) {
  if (!rec) return '正常';
  if (Number(rec.warmup_until || 0) > Date.now()) return '启动观察中';
  if (rec.status === 'recovering') return `AI 恢复中（第 ${rec.attempts || 1} 次）`;
  if (rec.status === 'failed') return '需人工';
  const fresh = Number(rec.recovered_at || 0) > Date.now() - 3 * 60_000;
  if (fresh && rec.last_recovered_by === 'workbench') return '已恢复（工作台）';
  if (fresh && rec.last_recovered_by === 'launchd') return '已自愈（launchd）';
  return '正常';
}

const ENGLISH_SENTENCE_RE = /\b[A-Za-z]{2,}\s+[A-Za-z]{2,}\s+[A-Za-z]{2,}\b/;
const ENGLISH_TWO_WORDS_RE = /\b[A-Za-z]{3,}(?:\s+[A-Za-z0-9_-]+){0,2}\s+[A-Za-z]{3,}\b/;
const HAS_CJK_RE = /[\u4e00-\u9fff]/;

export function splitAlertDisplay(al) {
  const isPub = al.visibility === 'public';
  if (!isPub) {
    return { summaryZh: '这条提醒涉及本机受限文件，请在终端查看', rawDetail: '' };
  }
  if (al.code === 'FRONTMATTER_INVALID' && al.context?.rel_path) {
    return { summaryZh: '文件属性格式不完整', rawDetail: String(al.context.rel_path) };
  }
  const rawMsg = String(al.message || '').trim();
  const ctxDetail = String(al.context?.detail || '').trim();
  const ctxCode = al.context?.code || al.code;
  const nonPlaceholderMsg = rawMsg.replace(/\[已省略\]/g, '').trim();
  const isRawEnglish =
    ENGLISH_SENTENCE_RE.test(rawMsg) ||
    (!HAS_CJK_RE.test(nonPlaceholderMsg) && ENGLISH_TWO_WORDS_RE.test(nonPlaceholderMsg));
  if (!rawMsg || isRawEnglish) {
    return {
      summaryZh: describeCodeZh(ctxCode),
      rawDetail: rawMsg || ctxDetail,
    };
  }
  return { summaryZh: rawMsg, rawDetail: ctxDetail };
}

export const OPS_VIDEO_REPAIR_ACTION_LABELS = {
  recheck: '重新检测',
  clean_temp: '清理临时文件',
  fetch_models: '下载模型',
  ollama_pull: '拉取 Ollama 模型',
  install_hint: '生成安装指引',
};

export const OPS_VIDEO_REPAIR_TARGET_LABELS = {
  ffmpeg: 'FFmpeg',
  rapidocr: 'RapidOCR',
  whisper: 'Whisper',
  key: '密钥',
  ollama: 'Ollama',
  cli: '命令行工具',
};

export function formatOpsActionTitle(a) {
  const base = a?.label_zh || labelOf(ACTION_LABELS, a?.action, '运维操作');
  const platSuffix = a?.platform ? ` · ${labelOf(PLATFORM_LABELS, a.platform, a.platform)}` : '';
  if (a?.action !== 'video_repair') {
    return `${base}${platSuffix}`;
  }
  const detail = a?.detail && typeof a.detail === 'object' ? a.detail : null;
  const subKey =
    (typeof detail?.action === 'string' && detail.action) ||
    (typeof a?.target_id === 'string' &&
    Object.prototype.hasOwnProperty.call(OPS_VIDEO_REPAIR_ACTION_LABELS, a.target_id)
      ? a.target_id
      : '');
  const subLabel = subKey ? OPS_VIDEO_REPAIR_ACTION_LABELS[subKey] || '' : '';
  const targetKey = typeof detail?.target === 'string' ? detail.target : '';
  const targetLabel = targetKey ? OPS_VIDEO_REPAIR_TARGET_LABELS[targetKey] || '' : '';
  let out = `${base}${platSuffix}`;
  if (subLabel) out += ` · ${subLabel}`;
  if (targetLabel) out += ` · ${targetLabel}`;
  return out;
}

export function formatActionErrorZh(actionLabel, err) {
  const prefix = actionLabel ? `${actionLabel}失败` : '操作失败';
  if (!err) return `${prefix}：请稍后重试`;
  const code = typeof err.code === 'string' ? err.code.trim() : '';
  const rawMsg = typeof err.message === 'string' ? err.message.trim() : '';
  let reason = '';
  if (
    rawMsg &&
    /[\u4e00-\u9fa5]/.test(rawMsg) &&
    !/\b(?:HTTP_\d+|ECONN\w*|ETIMEDOUT|ENOTFOUND|TypeError|FetchError)\b/i.test(rawMsg)
  ) {
    reason = rawMsg.split(/[，。；、,;]/)[0].trim();
  } else if (code) {
    const zh = describeCodeZh(code);
    if (zh && !/未登记|未知/.test(zh)) {
      reason = zh.split(/[，。；、,;]/)[0].trim();
    }
  }
  if (!reason) {
    if (/timeout|timed out|abort/i.test(rawMsg)) reason = '请求超时';
    else if (/fetch|network|offline|econn|load failed/i.test(rawMsg)) reason = '服务暂不可用';
    else reason = '请稍后重试';
  }
  if (reason.startsWith(prefix)) return reason;
  return `${prefix}：${reason}`;
}

export function isHttpsUrl(raw) {
  try {
    return new URL(String(raw || '')).protocol === 'https:';
  } catch {
    return false;
  }
}

export function isHttpOrHttpsUrl(raw) {
  try {
    const p = new URL(String(raw || '')).protocol;
    return p === 'https:' || p === 'http:';
  } catch {
    return false;
  }
}

export const RECONCILE_SUGGESTION_REASON_LABELS = Object.freeze({
  ambiguous_candidates: '存在多个同窗候选，已暂停自动标已发布',
  asset_fingerprint_multi_entry_ambiguous: '多图文共享素材无法唯一归属子条，需人工确认',
  series_title_needs_confirm: '含日期或连载词标题，需人工确认是否同一期',
  merged_subentry_contain: '标题与多图文次条高度包含，疑似已合并发布',
  title_contain: '标题与台账已发布条目高度包含，疑似已发布',
  merged_subentry_fuzzy: '标题与多图文次条文本相似，疑似已合并发布',
  title_fuzzy: '标题与台账已发布条目文本相似，疑似已发布',
  rescheduled_duplicate: '台账同题已移至更晚排期，疑似顺延改期',
});

export function formatReconcileSuggestionMeta(sugg) {
  if (!sugg || typeof sugg !== 'object') return null;
  const kind = String(sugg.kind || 'possible_published');
  const chipLabel =
    kind === 'rescheduled_candidate'
      ? '疑似改期'
      : kind === 'ambiguous'
        ? '多候选歧义'
        : '疑似已发';
  const chipClass =
    kind === 'rescheduled_candidate' || kind === 'ambiguous' ? 'chip chip-yellow' : 'chip chip-info';
  const reasonText =
    RECONCILE_SUGGESTION_REASON_LABELS[sugg.reason] ||
    (kind === 'rescheduled_candidate'
      ? '检测到更晚日期的同名台账记录，请核对是否已改期'
      : kind === 'ambiguous'
        ? '存在多个相近候选，请人工核对后再确认发布'
        : '与台账已发布条目相近，请人工核对确认');
  const candidates = Array.isArray(sugg.candidates) ? sugg.candidates : [];
  const candLines = candidates.map((c, idx) => {
    const datePart = c.plan_date ? `${c.plan_date} ` : '';
    const labelPart = c.label ? `（${c.label}）` : '';
    const titlePart = c.title || '（无标题）';
    const urlPart = c.url ? ` · ${c.url}` : '';
    return `${idx + 1}. ${datePart}${titlePart}${labelPart}${urlPart}`;
  });
  const tooltip = [reasonText, ...candLines].join('\n');
  return { kind, chipLabel, chipClass, reasonText, candidates, candLines, tooltip };
}
