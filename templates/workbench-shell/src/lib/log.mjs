/**
 * 日志（通用层）：按体积滚动，写入前脱敏常见令牌形态。
 */
import fs from 'node:fs';
import path from 'node:path';

const MAX_LOG_BYTES = 10 * 1024 * 1024;
const MAX_BACKUPS = 5;

const REDACT_RULES = [
  [/([?&]key=)[^&\s"']+/gi, '$1***'],
  [/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1***'],
  [/(wb_sid=)[^;\s"']+/gi, '$1***'],
  [/(lt_)[A-Za-z0-9_-]{8,}/g, '$1***'],
  [/(sk-)[A-Za-z0-9]{12,}/g, '$1***'],
];

export function redactText(text) {
  let out = String(text ?? '');
  for (const [re, rep] of REDACT_RULES) out = out.replace(re, rep);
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
  constructor(filePath) {
    this.filePath = filePath;
    if (filePath) fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }

  write(level, msg, extra = null) {
    if (!this.filePath) return;
    rotateIfNeeded(this.filePath);
    const ts = new Date().toISOString();
    const cleanMsg = redactText(msg);
    const suffix = extra ? ' ' + redactText(JSON.stringify(extra)) : '';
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
