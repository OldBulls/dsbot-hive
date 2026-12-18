import fs from 'node:fs';
import { chapterSource } from './native-chapters.mjs';
import path from 'node:path';
import { sha256Hex } from './hash.mjs';
import { nowMs, todayShanghai } from './time.mjs';
import { ulid } from './ulid.mjs';
import { invalidateFaultsCache } from '../api/ops.mjs';
import { runImportTarget } from '../importers/run-import.mjs';
import { readLedgerReconcileState } from '../importers/ledger-reconcile.mjs';
import { autoCheckPendingWorks, reconcilePublishedRedWorks } from '../api/works.mjs';

const KV_KEY = 'auto_sync_state';
const DEFAULT_INTERVAL_MS = 5 * 60 * 1000;

function statFingerprint(filePath) {
  if (!filePath) return 'none';
  try {
    const st = fs.statSync(filePath);
    if (!st.isFile()) return 'not_file';
    return `${Math.trunc(st.mtimeMs)}:${st.size}`;
  } catch {
    return 'missing';
  }
}

function collectChapterFiles(dirPath, rootDir, out) {
  if (!dirPath) return;
  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return;
  }
  for (const ent of entries) {
    const full = path.join(dirPath, ent.name);
    if (ent.isDirectory()) {
      collectChapterFiles(full, rootDir, out);
    } else if (ent.isFile() && (chapterSource(ent.name) || ent.name.endsWith('.chapters.json'))) {
      try {
        const st = fs.statSync(full);
        const rel = path.relative(rootDir, full);
        out.push(`${rel}:${Math.trunc(st.mtimeMs)}:${st.size}`);
      } catch {
        // ignore transient file error
      }
    }
  }
}

export function computeSourceFingerprints(cfg) {
  const ledgerPath = cfg.sources?.ledger || '';
  const questionPoolPath = cfg.sources?.question_pool || '';
  const chaptersFiles = [];
  const chapRoot = cfg.sources?.chapters_glob_dir || '';
  if (chapRoot) {
    collectChapterFiles(chapRoot, chapRoot, chaptersFiles);
  }
  const ledgerChapDir = cfg.asset_root ? path.join(cfg.asset_root, '发布台账', 'native-chapters') : '';
  if (ledgerChapDir && ledgerChapDir !== chapRoot) {
    collectChapterFiles(ledgerChapDir, ledgerChapDir, chaptersFiles);
  }
  chaptersFiles.sort();

  return {
    ledger: statFingerprint(ledgerPath),
    questions: statFingerprint(questionPoolPath),
    chapters: chaptersFiles.length ? sha256Hex(chaptersFiles.join('|')).slice(0, 24) : 'empty',
  };
}

export function readAutoSyncState(db) {
  let stored = null;
  try {
    const row = db.prepare('SELECT value_json, updated_at FROM workbench_kv WHERE key = ?').get(KV_KEY);
    if (row && row.value_json) {
      stored = JSON.parse(String(row.value_json));
    }
  } catch {
    stored = null;
  }
  return {
    fingerprints: stored?.fingerprints && typeof stored.fingerprints === 'object' ? stored.fingerprints : {},
    last_checked_at: typeof stored?.last_checked_at === 'number' ? stored.last_checked_at : null,
    last_synced_at: typeof stored?.last_synced_at === 'number' ? stored.last_synced_at : null,
    last_synced_targets: Array.isArray(stored?.last_synced_targets) ? stored.last_synced_targets : [],
    last_summary_zh: typeof stored?.last_summary_zh === 'string' ? stored.last_summary_zh : '',
    last_error: typeof stored?.last_error === 'string' ? stored.last_error : '',
  };
}

export function writeAutoSyncState(db, nextState) {
  const now = nowMs();
  const payload = {
    fingerprints: nextState.fingerprints || {},
    last_checked_at: typeof nextState.last_checked_at === 'number' ? nextState.last_checked_at : null,
    last_synced_at: typeof nextState.last_synced_at === 'number' ? nextState.last_synced_at : null,
    last_synced_targets: Array.isArray(nextState.last_synced_targets) ? nextState.last_synced_targets : [],
    last_summary_zh: typeof nextState.last_summary_zh === 'string' ? nextState.last_summary_zh : '',
    last_error: typeof nextState.last_error === 'string' ? nextState.last_error : '',
  };
  db.prepare(
    `INSERT INTO workbench_kv(key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).run(KV_KEY, JSON.stringify(payload), now);
  return payload;
}

export class AutoSyncWorker {
  constructor(ctx, { intervalMs = DEFAULT_INTERVAL_MS } = {}) {
    this._ctx = ctx;
    this._intervalMs = intervalMs;
    this._startupTimer = null;
    this._timer = null;
    this._running = false;
    this._lastCheckedAt = null;
  }

  start() {
    if (this._timer || this._startupTimer) return;
    this._startupTimer = setTimeout(() => {
      this._startupTimer = null;
      this.syncIfChanged().catch((err) => {
        this._ctx.logger?.warn('auto-sync startup scan failed', { err: String(err?.message || err) });
      });
    }, 1500);
    this._startupTimer.unref?.();

    this._timer = setInterval(() => {
      this.syncIfChanged().catch((err) => {
        this._ctx.logger?.warn('auto-sync interval scan failed', { err: String(err?.message || err) });
      });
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
    const saved = readAutoSyncState(this._ctx.db);
    return {
      enabled: true,
      interval_min: Math.max(1, Math.round(this._intervalMs / 60000)),
      last_checked_at: this._lastCheckedAt || saved.last_checked_at,
      last_synced_at: saved.last_synced_at,
      last_synced_targets: saved.last_synced_targets,
      last_summary_zh: saved.last_summary_zh,
      last_error: saved.last_error,
    };
  }

  async syncIfChanged({ force = false } = {}) {
    if (this._running) {
      return { skipped: true, reason: 'already_running', synced_targets: [] };
    }
    this._running = true;
    const checkedAt = nowMs();
    this._lastCheckedAt = checkedAt;
    try {
      const prev = readAutoSyncState(this._ctx.db);
      const curr = computeSourceFingerprints(this._ctx.cfg);
      const targetsToSync = [];

      for (const key of ['ledger', 'questions', 'chapters']) {
        const currFp = curr[key];
        const prevFp = prev.fingerprints?.[key];
        const exists = currFp && currFp !== 'missing' && currFp !== 'none' && currFp !== 'not_file' && currFp !== 'empty';
        if (force && exists) {
          targetsToSync.push(key);
        } else if (exists && prevFp !== currFp) {
          targetsToSync.push(key);
        }
      }

      // 跨日自动对账兜底：即使台账文件本身未改，过零点后也要对昨日遗留孤儿跑一次幂等对账
      if (!targetsToSync.includes('ledger')) {
        const ledgerFp = curr.ledger;
        const ledgerExists =
          ledgerFp && ledgerFp !== 'missing' && ledgerFp !== 'none' && ledgerFp !== 'not_file' && ledgerFp !== 'empty';
        if (ledgerExists) {
          const recState = readLedgerReconcileState(this._ctx.db);
          const todayStr = todayShanghai(checkedAt);
          if (!recState || recState.reconcile_date !== todayStr) {
            targetsToSync.push('ledger');
          }
        }
      }

      if (targetsToSync.length === 0) {
        const autoCheck = await autoCheckPendingWorks(this._ctx.db, this._ctx.cfg, { audit: this._ctx.audit });
        const autoArch = reconcilePublishedRedWorks(this._ctx.db, { audit: this._ctx.audit, cfg: this._ctx.cfg });
        const mutated = autoCheck.checked > 0 || autoArch.archived > 0;
        if (mutated) {
          invalidateFaultsCache(this._ctx);
          this._ctx.dataVersion?.bump(['overview', 'works', 'calendar', 'ops']);
        }
        if (!prev.last_checked_at) {
          writeAutoSyncState(this._ctx.db, { ...prev, fingerprints: curr, last_checked_at: checkedAt });
        }
        return {
          skipped: false,
          changed: mutated,
          synced_targets: [],
          auto_checked: autoCheck.checked,
          auto_archived: autoArch.archived,
          checked_at: checkedAt,
        };
      }

      const reports = [];
      for (const target of targetsToSync) {
        reports.push(runImportTarget(this._ctx.db, this._ctx.cfg, target, 'schedule'));
      }

      let autoCheck = { checked: 0, red: 0, yellow: 0, green: 0 };
      if (targetsToSync.includes('ledger') || targetsToSync.includes('chapters')) {
        const touchedIds = reports.flatMap((r) => r.touched_work_ids || []);
        autoCheck = await autoCheckPendingWorks(this._ctx.db, this._ctx.cfg, {
          workIds: touchedIds,
          audit: this._ctx.audit,
        });
      }
      reconcilePublishedRedWorks(this._ctx.db, { audit: this._ctx.audit, cfg: this._ctx.cfg });

      const okTargets = [];
      const errors = [];
      let totalCreated = 0;
      let totalUpdated = 0;
      let totalArchived = 0;
      let totalReconcileUpdated = 0;
      let totalReconcileVoided = 0;
      const nextFingerprints = { ...prev.fingerprints };

      for (const r of reports) {
        if (r.ok) {
          okTargets.push(r.target);
          nextFingerprints[r.target] = curr[r.target];
          totalCreated += Number(r.created || 0);
          totalUpdated += Number(r.updated || 0);
          totalArchived += Number(r.archived || 0);
          totalReconcileUpdated += Number(r.reconcile?.updated || 0);
          totalReconcileVoided += Number(r.reconcile?.voided || 0);
        } else if (r.error) {
          errors.push(`${r.target}: ${r.error}`);
        }
      }

      const syncedAt = okTargets.length > 0 ? nowMs() : prev.last_synced_at;
      const recParts = [];
      if (totalReconcileUpdated > 0) recParts.push(`对账转已发 ${totalReconcileUpdated}`);
      if (totalReconcileVoided > 0) recParts.push(`对账作废 ${totalReconcileVoided}`);
      const summaryZh =
        okTargets.length > 0
          ? `自动同步完成：新建 ${totalCreated}，更新 ${totalUpdated}${totalArchived > 0 ? `，归档旧占位 ${totalArchived}` : ''}${recParts.length ? `，${recParts.join('，')}` : ''}`
          : prev.last_summary_zh;

      writeAutoSyncState(this._ctx.db, {
        fingerprints: nextFingerprints,
        last_checked_at: checkedAt,
        last_synced_at: syncedAt,
        last_synced_targets: okTargets.length > 0 ? okTargets : prev.last_synced_targets,
        last_summary_zh: summaryZh,
        last_error: errors.join('；').slice(0, 300),
      });

      if (okTargets.length > 0) {
        invalidateFaultsCache(this._ctx);
        this._ctx.dataVersion?.bump(['overview', 'works', 'calendar', 'zhihu', 'ops']);
        this._ctx.audit?.record({
          traceId: ulid(),
          actorRole: 'system',
          actorLabel: 'auto-sync',
          action: 'auto_sync',
          targetType: 'ops',
          targetId: okTargets.join(','),
          result: errors.length === 0 ? 'ok' : 'partial',
          detail: { targets: okTargets, created: totalCreated, updated: totalUpdated },
        });
      }

      return {
        skipped: false,
        changed: true,
        synced_targets: okTargets,
        reports,
        checked_at: checkedAt,
        synced_at: syncedAt,
      };
    } catch (err) {
      const msg = String(err?.message || err).slice(0, 300);
      this._ctx.logger?.warn('auto-sync failed', { err: msg });
      try {
        const prev = readAutoSyncState(this._ctx.db);
        writeAutoSyncState(this._ctx.db, { ...prev, last_checked_at: checkedAt, last_error: msg });
      } catch {
        // ignore db error
      }
      return { skipped: false, changed: false, synced_targets: [], error: msg };
    } finally {
      this._running = false;
    }
  }
}
