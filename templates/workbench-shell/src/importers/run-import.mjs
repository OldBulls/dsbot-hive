import { nowMs } from '../lib/time.mjs';
import { importLedger } from './ledger.mjs';
import { importQuestionPool } from './question-pool.mjs';
import { importChapters } from './chapters.mjs';

function coerceCount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
}

export function runImportTarget(db, cfg, target, trigger = 'ops') {
  const startedAt = nowMs();
  let created = 0;
  let updated = 0;
  let skipped = 0;
  let archived = 0;
  let cleaned = 0;
  let reconcile = null;
  let ok = 1;
  let errText = null;
  let report = null;
  try {
    if (target === 'ledger') {
      report = importLedger(db, cfg);
      created = Number(report.created || 0);
      updated = Number(report.updated || 0);
      archived = Number(report.archived || 0);
      cleaned = Number(report.cleaned || 0);
      reconcile = report.reconcile || null;
      skipped = coerceCount(report.skipped);
    } else if (target === 'questions') {
      report = importQuestionPool(db, cfg);
      created = Number(report.created || 0);
      updated = Number(report.updated || 0);
      skipped = coerceCount(report.skipped);
    } else if (target === 'chapters') {
      report = importChapters(db, cfg);
      created = Number(report.bound || report.created || 0);
      updated = Number(report.updated || 0);
      skipped = coerceCount(report.skipped);
    }
  } catch (err) {
    ok = 0;
    errText = String(err?.message || err).slice(0, 300);
  }
  const finishedAt = nowMs();
  db.prepare(
    `INSERT INTO import_runs(target, started_at, finished_at, ok, created, updated, skipped, error, trigger)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    target,
    startedAt,
    finishedAt,
    ok,
    coerceCount(created),
    coerceCount(updated),
    coerceCount(skipped),
    errText,
    trigger
  );
  const touchedWorkIds = [
    ...(Array.isArray(report?.created_ids) ? report.created_ids : []),
    ...(Array.isArray(report?.updated_ids) ? report.updated_ids : []),
    ...(Array.isArray(report?.reconcile?.updated_ids) ? report.reconcile.updated_ids : []),
  ];
  return {
    target,
    ok: ok === 1,
    created,
    updated,
    archived,
    cleaned,
    reconcile,
    skipped,
    touched_work_ids: touchedWorkIds,
    error: errText,
    started_at: startedAt,
    finished_at: finishedAt,
  };
}
