import { randomUUID } from 'node:crypto';
import { nowMs } from './time.mjs';
import { createSupervisorAdapter } from '../adapters/index.mjs';

const KV_KEY = 'kb_recovery_state';

// 知识库自动恢复：连续 3 次健康检查失败（≥3 分钟）才判定真掉线，
// 单次失败算抖动不处理；恢复成功后清熔断；失败按 5 分钟退避，最多 3 次。
export class KbRecovery {
  constructor(
    ctx,
    {
      intervalMs = 30_000,
      failuresToTrigger = 3,
      verifyTimeoutMs = 45_000,
      verifyEveryMs = 2_000,
      maxAttempts = 3,
      backoffMs = 5 * 60_000,
      warmupMs = 60_000,
      label = null,
    } = {}
  ) {
    this._ctx = ctx;
    this._intervalMs = intervalMs;
    this._failuresToTrigger = failuresToTrigger;
    this._verifyTimeoutMs = verifyTimeoutMs;
    this._verifyEveryMs = verifyEveryMs;
    this._maxAttempts = maxAttempts;
    this._backoffMs = backoffMs;
    this._label =
      label !== null && label !== undefined
        ? String(label)
        : String(ctx?.cfg?.adapters?.supervisor?.serviceName || '');
    this._supervisor = ctx?.adapters?.supervisor || createSupervisorAdapter(ctx?.cfg || {});
    this._timer = null;
    this._startup = null;
    this._busy = false;
    this._warmupMs = warmupMs;
    this._startedAt = nowMs();
    this._runId = randomUUID();
    this._state = this._load();
    this._bootReset();
    // 进程启动后观察期内只观察不判定，避免刚起来就去重启知识库
    this._state.warmup_until = this._startedAt + this._warmupMs;
  }

  // 2.11.0 · R1 重启复位：只有上一进程已判 failed 且 attempts≥max 的「failed 重启」才复位并消耗额度；
  // 健康/在途/首次初始化只换 run_id，不动 attempts/status、不 push boot_resets。
  _bootReset() {
    const now = nowMs();
    const st = this._state;
    const failed = st.status === 'failed' && Number(st.attempts || 0) >= this._maxAttempts;
    const resets = Array.isArray(st.boot_resets) ? st.boot_resets.map(Number).filter(Number.isFinite) : [];
    if (failed) {
      const cutoff = now - 24 * 60 * 60 * 1000;
      const recent = resets.filter((t) => t > cutoff);
      if (recent.length < 3) {
        st.attempts = 0;
        st.failures = 0;
        st.status = st.tripped ? 'recovering' : 'ok';
        st.next_retry_at = null;
        recent.push(now);
        st.boot_resets = recent;
        st.last_error = null;
      } else {
        st.boot_resets = recent;
        st.last_error = '重启复位达上限';
      }
    } else {
      st.boot_resets = resets;
    }
    st.run_id = this._runId;
    this._state = st;
    this._save();
  }

  _load() {
    try {
      const row = this._ctx.db.prepare('SELECT value_json FROM workbench_kv WHERE key = ?').get(KV_KEY);
      if (row) return { status: 'ok', failures: 0, attempts: 0, ...JSON.parse(String(row.value_json)) };
    } catch {
      // ignore
    }
    return {
      status: 'ok',
      failures: 0,
      tripped: false,
      attempts: 0,
      last_ok_at: null,
      last_attempt_at: null,
      recovered_at: null,
      last_recovered_by: null,
      pending_by: null,
      last_error: null,
      next_retry_at: null,
    };
  }

  _save() {
    const now = nowMs();
    try {
      this._ctx.db
        .prepare(
          `INSERT INTO workbench_kv(key, value_json, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
        )
        .run(KV_KEY, JSON.stringify(this._state), now);
    } catch {
      // 状态持久化失败不影响恢复动作
    }
  }

  getStatus() {
    return { ...this._state };
  }

  start() {
    if (this._timer || this._startup) return;
    this._startup = setTimeout(() => {
      this._startup = null;
      this.tick().catch(() => {});
    }, 12_000);
    this._startup.unref?.();
    this._timer = setInterval(() => {
      this.tick().catch(() => {});
    }, this._intervalMs);
    this._timer.unref?.();
  }

  stop() {
    if (this._startup) clearTimeout(this._startup);
    if (this._timer) clearInterval(this._timer);
    this._startup = null;
    this._timer = null;
  }

  async _healthOk() {
    try {
      const res = await this._ctx.kb.health({ force: true });
      // degraded = 服务活着（队列/存储有异常），unconfigured = 未启用 HTTP 知识库；只有 offline 才算掉线
      const status = res?.state || res?.status || res?.data?.status;
      return status === 'ok' || status === 'degraded' || status === 'unconfigured' || res?.ok === true;
    } catch {
      return false;
    }
  }

  async tick() {
    if (this._busy) return this.getStatus();
    this._busy = true;
    const now = nowMs();
    try {
      const inWarmup = now < Number(this._state.warmup_until || 0);
      const ok = await this._healthOk();
      if (inWarmup && !ok) {
        this._state.warmup_skip_at = now;
        this._state.failures = 0;
        this._save();
        return this.getStatus();
      }
      if (ok) {
        const tripped = Boolean(this._state.tripped);
        const wasBroken = this._state.status === 'recovering' || this._state.status === 'failed' || tripped;
        const supName = this._supervisor?.mode && this._supervisor.mode !== 'none' ? this._supervisor.mode : 'launchd';
        const recoveredBy = this._state.pending_by || (tripped ? supName : null);
        this._state = {
          ...this._state,
          status: 'ok',
          failures: 0,
          attempts: 0,
          last_ok_at: now,
          next_retry_at: null,
          last_error: null,
          recovered_at: wasBroken ? now : this._state.recovered_at,
          last_recovered_by: recoveredBy || this._state.last_recovered_by,
          pending_by: null,
          tripped: false,
          boot_resets: [],
        };
        this._save();
        return this.getStatus();
      }

      this._state.failures = Number(this._state.failures || 0) + 1;
      this._state.last_error = 'health check failed';
      if (this._state.failures >= this._failuresToTrigger) {
        this._state.tripped = true;
      }
      if (this._state.failures < this._failuresToTrigger) {
        this._save();
        return this.getStatus();
      }
      if (this._state.status === 'failed' && Number(this._state.attempts || 0) >= this._maxAttempts && this._state.run_id === this._runId) {
        this._save();
        return this.getStatus();
      }
      if (this._state.next_retry_at && now < Number(this._state.next_retry_at)) {
        this._save();
        return this.getStatus();
      }
      await this._recover(now);
      return this.getStatus();
    } finally {
      this._busy = false;
    }
  }

  async _recover(now) {
    this._state.status = 'recovering';
    this._state.pending_by = 'workbench';
    this._state.attempts = Number(this._state.attempts || 0) + 1;
    this._state.last_attempt_at = now;
    this._save();
    this._ctx.audit?.record?.({
      traceId: `kbr_${now}`,
      actorRole: 'system',
      actorLabel: 'kb-auto-recover',
      action: 'kb_auto_recover',
      targetType: 'system',
      targetId: this._label || 'supervisor',
      result: 'ok',
      detail: { phase: 'start', attempt: this._state.attempts, supervisor: this._supervisor?.mode || 'none' },
    });

    const kick =
      this._supervisor && typeof this._supervisor.restart === 'function'
        ? await this._supervisor.restart(this._label)
        : { ok: false, skipped: 'supervisor_none' };
    if (!kick.ok) {
      const skipped = Boolean(kick.skipped);
      this._state.last_error =
        kick.skipped === 'supervisor_none' || kick.skipped === 'no_service_name'
          ? '未配置守护服务，跳过自动重启'
          : kick.skipped
            ? `跳过自动重启（${kick.skipped}）`
            : kick.error || 'restart failed';
      this._state.status = kick.skipped === 'no_service_name' ? this._backoff() : skipped ? 'failed' : this._backoff();
      this._save();
      return;
    }

    const deadline = nowMs() + this._verifyTimeoutMs;
    while (nowMs() < deadline) {
      await new Promise((r) => setTimeout(r, this._verifyEveryMs));
      if (await this._healthOk()) {
        this._state = {
          ...this._state,
          status: 'ok',
          failures: 0,
          attempts: 0,
          recovered_at: nowMs(),
          last_recovered_by: 'workbench',
          pending_by: null,
          next_retry_at: null,
          last_error: null,
          boot_resets: [],
        };
        this._save();
        this._ctx.audit?.record?.({
          traceId: `kbr_${now}`,
          actorRole: 'system',
          actorLabel: 'kb-auto-recover',
          action: 'kb_auto_recover',
          targetType: 'system',
          targetId: this._label || 'supervisor',
          result: 'ok',
          detail: { phase: 'recovered', attempt: this._state.attempts, target: kick.target },
        });
        return;
      }
    }

    this._state.last_error = '重启后健康检查仍未恢复';
    this._state.status = this._backoff();
    this._save();
    this._ctx.audit?.record?.({
      traceId: `kbr_${now}`,
      actorRole: 'system',
      actorLabel: 'kb-auto-recover',
      action: 'kb_auto_recover',
      targetType: 'system',
      targetId: this._label || 'supervisor',
      result: 'error',
      detail: { phase: 'failed', attempt: this._state.attempts, next_retry_at: this._state.next_retry_at },
    });
  }

  _backoff() {
    if (Number(this._state.attempts || 0) >= this._maxAttempts) return 'failed';
    this._state.failures = Math.max(0, this._failuresToTrigger - 1);
    this._state.next_retry_at = nowMs() + this._backoffMs;
    return 'recovering';
  }
}
