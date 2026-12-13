/**
 * 时间工具（通用层）
 *
 * 统一按东八区（Asia/Shanghai）出日期与时间串，避免服务器 UTC 时区把「今天」算错一天。
 * 若使用者不在东八区，只改本文件 SHANGHAI_OFFSET_MS 一处即可。
 */
const SHANGHAI_OFFSET_MS = 8 * 3600 * 1000;

export function nowMs() {
  return Date.now();
}

function shifted(ms) {
  return new Date(ms + SHANGHAI_OFFSET_MS);
}

export function todayShanghai(ms = Date.now()) {
  const d = shifted(ms);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function formatShanghaiHHMM(ms) {
  const d = shifted(ms);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

export function formatShanghaiCompact(ms = Date.now()) {
  const d = shifted(ms);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mi = String(d.getUTCMinutes()).padStart(2, '0');
  const ss = String(d.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}${mm}${dd}T${hh}${mi}${ss}`;
}

export function formatShanghaiIso(ms) {
  if (ms === null || ms === undefined) return '—';
  const d = shifted(Number(ms));
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mi = String(d.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi} +08:00`;
}

export function parseShanghaiDateTime(dateStr, hhmm = '00:00') {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  if (!m) return null;
  const tm = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
  if (!tm) return null;
  const ts = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${tm[1].padStart(2, '0')}:${tm[2]}:00+08:00`);
  return Number.isNaN(ts) ? null : ts;
}

export function addDays(dateStr, days) {
  const ts = parseShanghaiDateTime(dateStr, '12:00');
  if (ts === null) return null;
  return todayShanghai(ts + days * 86400 * 1000);
}

export function isValidDateStr(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const ts = parseShanghaiDateTime(s, '12:00');
  if (ts === null) return false;
  return todayShanghai(ts) === s;
}

/** 把毫秒数说成人话：2 天 3 小时 / 45 分钟。 */
export function humanizeDuration(ms) {
  const total = Math.max(0, Math.floor(Number(ms) || 0));
  const days = Math.floor(total / 86400000);
  const hours = Math.floor((total % 86400000) / 3600000);
  const minutes = Math.floor((total % 3600000) / 60000);
  if (days > 0) return hours > 0 ? `${days} 天 ${hours} 小时` : `${days} 天`;
  if (hours > 0) return minutes > 0 ? `${hours} 小时 ${minutes} 分钟` : `${hours} 小时`;
  return `${minutes} 分钟`;
}
