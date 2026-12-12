import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_INTERVAL_MS = 5 * 60 * 1000;

function statFileSignature(filePath) {
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile()) return 'not_file';
    return `${Math.trunc(st.mtimeMs)}:${st.size}`;
  } catch {
    return 'missing';
  }
}

export function computeDirectoryFingerprint(dirPath, { ext = '.json' } = {}) {
  if (!dirPath || !fs.existsSync(dirPath)) return 'empty';
  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return 'unreadable';
  }
  const items = [];
  for (const ent of entries) {
    if (!ent.isFile()) continue;
    if (ent.name.startsWith('.')) continue;
    if (ext && !ent.name.endsWith(ext)) continue;
    const full = path.join(dirPath, ent.name);
    items.push(`${ent.name}:${statFileSignature(full)}`);
  }
  items.sort();
  if (items.length === 0) return 'empty';
  return crypto.createHash('sha256').update(items.join('|')).digest('hex').slice(0, 24);
}

/**
 * 5 分钟文件指纹静默自同步器：
 * 定时扫描受监控目录/文件指纹，有变更时静默触发 onChange 回调并递增数据版本号。
 */
export class AutoSyncWorker {
  constructor({ watchDirs = [], intervalMs = DEFAULT_INTERVAL_MS, onChange = null } = {}) {
    this._watchDirs = watchDirs;
    this._intervalMs = intervalMs;
    this._onChange = onChange;
    this._startupTimer = null;
    this._timer = null;
    this._running = false;
    this._lastFingerprint = '';
    this._version = 1;
    this._lastCheckedAt = null;
    this._lastSyncedAt = null;
    this._lastSummaryZh = '等待首次同步检查';
    this._lastError = '';
  }

  computeCompositeFingerprint() {
    const parts = this._watchDirs.map((entry) => {
      const target = typeof entry === 'string' ? { dir: entry, ext: '.json' } : entry;
      return `${path.basename(target.dir)}=${computeDirectoryFingerprint(target.dir, { ext: target.ext })}`;
    });
    return crypto.createHash('sha256').update(parts.join(';')).digest('hex').slice(0, 24);
  }

  start() {
    if (this._timer || this._startupTimer) return;
    this._startupTimer = setTimeout(() => {
      this._startupTimer = null;
      this.syncIfChanged({ force: true }).catch(() => {});
    }, 800);
    this._startupTimer.unref?.();

    this._timer = setInterval(() => {
      this.syncIfChanged().catch(() => {});
    }, this._intervalMs);
    this._timer.unref?.();
  }

  stop() {
    if (this._startupTimer) {
      clearTimeout(this._startupTimer);
      this._startupTimer = null;
    }
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }

  getStatus() {
    return {
      enabled: true,
      intervalMin: Math.max(1, Math.round(this._intervalMs / 60000)),
      version: this._version,
      fingerprint: this._lastFingerprint || 'init',
      lastCheckedAt: this._lastCheckedAt,
      lastSyncedAt: this._lastSyncedAt,
      lastSummaryZh: this._lastSummaryZh,
      lastError: this._lastError,
    };
  }

  async syncIfChanged({ force = false } = {}) {
    if (this._running) {
      return { skipped: true, changed: false, version: this._version };
    }
    this._running = true;
    const now = Date.now();
    this._lastCheckedAt = now;
    try {
      const nextFp = this.computeCompositeFingerprint();
      const changed = force || !this._lastFingerprint || nextFp !== this._lastFingerprint;
      if (!changed) {
        return { skipped: false, changed: false, version: this._version };
      }
      this._lastFingerprint = nextFp;
      this._version += 1;
      this._lastSyncedAt = now;
      this._lastError = '';
      let summary = '检测到模块文件更新，已静默刷新视图';
      if (typeof this._onChange === 'function') {
        const res = await this._onChange({ fingerprint: nextFp, version: this._version });
        if (res && typeof res.summaryZh === 'string' && res.summaryZh) {
          summary = res.summaryZh;
        }
      }
      this._lastSummaryZh = summary;
      return { skipped: false, changed: true, version: this._version, summaryZh: summary };
    } catch (err) {
      this._lastError = String(err?.message || err).slice(0, 200);
      return { skipped: false, changed: false, version: this._version, error: this._lastError };
    } finally {
      this._running = false;
    }
  }
}
