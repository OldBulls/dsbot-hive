import { WbError } from '../http/errors.mjs';
import { nowMs } from './time.mjs';

const BASE_BACKOFF_MS = 5 * 60 * 1000; // 5 min
const MAX_BACKOFF_MS = 6 * 60 * 60 * 1000; // 6 h
const MAX_ATTEMPTS = 8;

export function nextBackoffMs(attempts) {
  return Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, Math.max(0, attempts - 1)));
}

function extractSha(docRes) {
  const sha = docRes?.data?.content_sha256;
  if (sha) return String(sha).trim().replace(/^"|"$/g, '');
  const etag = docRes?.headers?.etag || docRes?.data?.etag;
  if (etag) return String(etag).trim().replace(/^"|"$/g, '');
  return null;
}

export class OutboxWorker {
  constructor(db, kbClient, audit, logger = null) {
    this.db = db;
    this.kb = kbClient;
    this.audit = audit;
    this.logger = logger;
    this._timer = null;
    this._running = false;
  }

  enqueue({ workId, op, payload, idemKey }) {
    const now = nowMs();
    const res = this.db
      .prepare(
        `INSERT INTO kb_outbox(
           work_id, op, payload_json, idem_key, state, attempts, next_try_at, last_error, created_at, updated_at
         ) VALUES (?, ?, ?, ?, 'pending', 0, ?, NULL, ?, ?)`
      )
      .run(workId, op, JSON.stringify(payload), idemKey, now, now, now);
    return this.db.prepare('SELECT * FROM kb_outbox WHERE id = ?').get(Number(res.lastInsertRowid));
  }

  async processOne(row) {
    const now = nowMs();
    const payload = JSON.parse(row.payload_json);

    try {
      if (row.op === 'workflow_patch') {
        const res = await this._sendWorkflowPatchWithRetry(payload.kb_doc_id, payload, row.idem_key);
        if (res.status >= 200 && res.status < 300) {
          this._markDone(row.id, now);
          this.db
            .prepare("UPDATE works SET kb_sync_state = 'synced', updated_at = ? WHERE id = ?")
            .run(now, row.work_id);
          return { ok: true, status: res.status, data: res.data };
        }
        return this._handleNon2xx(row, res, now);
      }

      if (row.op === 'retro_ingest') {
        const res = await this.kb.ingest(payload, { idempotencyKey: row.idem_key });
        if (res.status >= 200 && res.status < 300) {
          this._markDone(row.id, now);
          const retroJobId = res.data?.job_id || res.data?.doc_id || String(row.id);
          this.db
            .prepare('UPDATE works SET kb_retro_job_id = ?, updated_at = ? WHERE id = ?')
            .run(String(retroJobId), now, row.work_id);
          return { ok: true, status: res.status, data: res.data };
        }
        return this._handleNon2xx(row, res, now);
      }

      this._markFailed(row, `Unknown outbox op: ${row.op}`, now);
      return { ok: false, terminal: true, error: `Unknown outbox op: ${row.op}` };
    } catch (err) {
      const msg = err instanceof WbError ? `${err.code}: ${err.message}` : String(err?.message || err);
      return this._scheduleRetry(row, msg, now);
    }
  }

  async _sendWorkflowPatchWithRetry(docId, payload, idemKey) {
    // Strictly match KB PatchWorkflowIn (extra="forbid")
    const patchBody = {
      converted_to_topic: payload.converted_to_topic !== undefined ? Boolean(payload.converted_to_topic) : true,
      linked_work_id: payload.linked_work_id ?? null,
      workflow_note: payload.workflow_note ?? null,
    };

    let sha = payload.if_match ? String(payload.if_match).trim().replace(/^"|"$/g, '') : null;
    if (!sha) {
      const docRes = await this.kb.getDoc(docId);
      if (docRes.status !== 200) {
        return docRes;
      }
      sha = extractSha(docRes);
    }

    let res = await this.kb.patchWorkflow(docId, patchBody, {
      ifMatch: sha ? `"${sha}"` : null,
      idempotencyKey: idemKey,
    });

    // On 409 conflict: re-GET fresh content_sha256 and retry ONCE
    if (res.status === 409) {
      const docRes = await this.kb.getDoc(docId);
      if (docRes.status === 200) {
        const freshSha = extractSha(docRes);
        if (freshSha) {
          res = await this.kb.patchWorkflow(docId, patchBody, {
            ifMatch: `"${freshSha}"`,
            idempotencyKey: idemKey,
          });
        }
      }
    }
    return res;
  }

  _handleNon2xx(row, res, now) {
    const errText = `HTTP ${res.status}: ${JSON.stringify(res.data || {}).slice(0, 240)}`;
    if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404 || res.status === 422) {
      this._markFailed(row, errText, now);
      return { ok: false, terminal: true, status: res.status, error: errText, data: res.data };
    }
    return this._scheduleRetry(row, errText, now);
  }

  _markDone(id, now) {
    this.db
      .prepare("UPDATE kb_outbox SET state = 'done', last_error = NULL, updated_at = ? WHERE id = ?")
      .run(now, id);
  }

  _markFailed(row, errText, now) {
    this.db
      .prepare("UPDATE kb_outbox SET state = 'failed', last_error = ?, updated_at = ? WHERE id = ?")
      .run(errText.slice(0, 500), now, row.id);
    if (row.op === 'workflow_patch') {
      this.db
        .prepare("UPDATE works SET kb_sync_state = 'failed', updated_at = ? WHERE id = ?")
        .run(now, row.work_id);
    }
  }

  _scheduleRetry(row, errText, now) {
    const attempts = Number(row.attempts || 0) + 1;
    if (attempts >= MAX_ATTEMPTS) {
      this.db
        .prepare("UPDATE kb_outbox SET state = 'failed', attempts = ?, last_error = ?, updated_at = ? WHERE id = ?")
        .run(attempts, errText.slice(0, 500), now, row.id);
      if (row.op === 'workflow_patch') {
        this.db
          .prepare("UPDATE works SET kb_sync_state = 'failed', updated_at = ? WHERE id = ?")
          .run(now, row.work_id);
      }
      return { ok: false, terminal: true, attempts, error: errText };
    }
    const nextRetry = now + nextBackoffMs(attempts);
    this.db
      .prepare(
        "UPDATE kb_outbox SET state = 'pending', attempts = ?, next_try_at = ?, last_error = ?, updated_at = ? WHERE id = ?"
      )
      .run(attempts, nextRetry, errText.slice(0, 500), now, row.id);
    return { ok: false, terminal: false, pending: true, attempts, next_try_at: nextRetry, error: errText };
  }

  async flushDue({ limit = 20 } = {}) {
    if (this._running) return { skipped: true };
    this._running = true;
    let processed = 0;
    let succeeded = 0;
    try {
      const now = nowMs();
      const rows = this.db
        .prepare(
          `SELECT * FROM kb_outbox
            WHERE state = 'pending' AND next_try_at <= ?
            ORDER BY created_at ASC
            LIMIT ?`
        )
        .all(now, limit);
      for (const row of rows) {
        processed += 1;
        const r = await this.processOne(row);
        if (r.ok) succeeded += 1;
      }
      return { processed, succeeded };
    } finally {
      this._running = false;
    }
  }

  start(intervalMs = 60000) {
    if (this._timer) return;
    this._timer = setInterval(() => {
      this.flushDue().catch((err) => {
        if (this.logger) this.logger.warn('outbox flush error', { err: String(err?.message || err) });
      });
    }, intervalMs);
    this._timer.unref();
  }

  stop() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }
}
