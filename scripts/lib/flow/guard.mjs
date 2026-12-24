/**
 * flow/guard — 自动化护栏（设计 R7 §4.3 / §6.1 / §6.7 / A9）
 * 纯函数：域名白名单、危险点击词、用户占用浏览器的判定。
 * ui.mjs 把 DANGER_RE_SOURCE 注入 ego 脚本，保证「源码里的危险词」与「运行时判定」同源。
 */

export const ALLOWED_HOSTS_FALLBACK = ['flow.google.com', 'labs.google', 'accounts.google.com', 'one.google.com'];

/** 点击前命中即 abort 的危险词（§6.7） */
export const DANGER_WORDS = ['upgrade', 'subscribe', 'get more', 'buy', 'purchase', 'share', 'delete'];

export const DANGER_RE_SOURCE = '(upgrade|subscribe|get\\s+more|buy|purchase|share|delete)';

const DANGER_RE = new RegExp(DANGER_RE_SOURCE, 'i');

export function isDangerousText(text) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return false;
  return DANGER_RE.test(t);
}

/** URL 是否在允许的 host 白名单内（含子域） */
export function isHostAllowed(url, allowedHosts = ALLOWED_HOSTS_FALLBACK) {
  let host = '';
  try {
    host = new URL(String(url)).hostname.toLowerCase();
  } catch {
    return false;
  }
  if (!host) return false;
  return (allowedHosts || []).some((a) => {
    const h = String(a).toLowerCase();
    return host === h || host.endsWith(`.${h}`);
  });
}

export function isUserInControl(ownership) {
  if (!ownership) return false;
  return ownership !== 'agent';
}
