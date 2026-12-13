/**
 * 日志（通用层）：按体积滚动，写入前脱敏常见令牌形态。
 */
import fs from 'node:fs';
import path from 'node:path';

const MAX_LOG_BYTES = 10 * 1024 * 1024;
const MAX_BACKUPS = 5;

export const DEFAULT_REDACT_RULES = [
  [/([?&]key=)[^&\s"']+/gi, '$1***'],
  [/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1***'],
  [/(wb_sid=)[^;\s"']+/gi, '$1***'],
  [/(lt_)[A-Za-z0-9_-]{8,}/g, '$1***'],
  [/(sk-)[A-Za-z0-9]{12,}/g, '$1***'],
];

const EXTRA_GLOBAL_RULES = [];

function normalizeRules(rules) {
  if (!Array.isArray(rules)) return [];
  return rules.filter((r) => Array.isArray(r) && r[0] instanceof RegExp && typeof r[1] === 'string');
}

/** 注册进程级额外脱敏规则（供实例注入自家令牌前缀，使 audit.mjs 等调用 redactText 时一并生效）。 */
export function registerRedactRules(rules = []) {
  for (const pair of normalizeRules(rules)) {
    const [re, rep] = pair;
    const exists = EXTRA_GLOBAL_RULES.some(
      ([r, p]) => r.source === re.source && r.flags === re.flags && p === rep
    );
    if (!exists) EXTRA_GLOBAL_RULES.push([re, rep]);
  }
}

export function redactText(text, extraRules = []) {
  let out = String(text ?? '');
  for (const [re, rep] of DEFAULT_REDACT_RULES) out = out.replace(re, rep);
  for (const [re, rep] of EXTRA_GLOBAL_RULES) out = out.replace(re, rep);
  for (const [re, rep] of normalizeRules(extraRules)) out = out.replace(re, rep);
  return out;
}

function rotateIfNeeded(filePath) {
  try {
    if (fs.statSync(filePath).size < MAX_LOG_BYTES) return;
  } catch {
    return;
  }
  for (let i = MAX_BACKUPS; i >= 1; i -= 1) {
    const src = i === 1 ? filePath : `${filePath}.${i - 1}`;
    const dst = `${filePath}.${i}`;
    try {
      if (fs.existsSync(src)) fs.renameSync(src, dst);
    } catch {
      // 并发滚动失败可忽略，下次再试
    }
  }
}

export class RotatingLogger {
  constructor(filePath, { redactRules = [] } = {}) {
    this.filePath = filePath;
    this.redactRules = normalizeRules(redactRules);
    if (filePath) fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }

  write(level, msg, extra = null) {
    if (!this.filePath) return;
    rotateIfNeeded(this.filePath);
    const ts = new Date().toISOString();
    const cleanMsg = redactText(msg, this.redactRules);
    const suffix = extra ? ' ' + redactText(JSON.stringify(extra), this.redactRules) : '';
    fs.appendFileSync(this.filePath, `${ts} ${String(level).toUpperCase()} ${cleanMsg}${suffix}\n`, { mode: 0o600 });
  }

  info(msg, extra = null) {
    this.write('info', msg, extra);
  }

  warn(msg, extra = null) {
    this.write('warn', msg, extra);
  }

  error(msg, extra = null) {
    this.write('error', msg, extra);
  }
}

/** 没有日志文件时的占位实现，保证 ctx.logger 永远可调用。 */
export const nullLogger = {
  info() {},
  warn() {},
  error() {},
};

/** 工厂函数：创建带可注入脱敏规则的滚动日志器；未传文件路径时返回 nullLogger。 */
export function createLogger(filePath, { redactRules = [] } = {}) {
  if (!filePath) return nullLogger;
  return new RotatingLogger(filePath, { redactRules });
}
