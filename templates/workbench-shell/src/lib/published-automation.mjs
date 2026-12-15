import { nowMs } from './time.mjs';
import { sha256Hex } from './hash.mjs';
import { reconcilePublishedRedWorks } from '../api/works.mjs';

// ============ 上线后自动化：触发时机表 ============
// 触发条件            | 检查频率 | 幂等键                      | 失败补偿            | 错过补跑
// 24h 里程碑取样      | 每 60s   | work_id + sample_24h        | 进 kb_outbox 重试   | 到期即补，超 7 天标 skipped_stale
// 72h 里程碑取样      | 每 60s   | work_id + sample_72h        | 同上                | 同上
// 72h 复盘卡回流      | 每 60s   | work_id + retro_card        | 复用 outbox 指数退避 | 有取样才生成，最多延后 24h
// 黄灯满 24h 降噪     | 每 60s   | work_id + observe_state     | 下一 tick 重试       | 天然补跑（按发布时间算）
// 已上线红灯归档      | 每 60s   | review_archived 幂等         | 下一 tick 重试       | 天然补跑
// 单实例：workbench_kv 租约键 published_auto_lease（TTL 90s），CLI 与常驻服务互斥。

/**
 * 配置契约（W115）：对外统一用 automation.* 这六个名字，旧的 published_automation.*
 * 仍可读（兼容老安装）；默认值与历史常量保持一致，不改变现有行为。
 */
export function readAutomationConfig(cfg = {}) {
  const next = cfg && typeof cfg.automation === 'object' && cfg.automation ? cfg.automation : {};
  const legacy = cfg && typeof cfg.published_automation === 'object' && cfg.published_automation ? cfg.published_automation : {};
  const pick = (key, fallback) => (next[key] !== undefined ? next[key] : legacy[key] !== undefined ? legacy[key] : fallback);

  const rawMilestones = pick('sampleMilestones', null);
  const milestones = Array.isArray(rawMilestones)
    ? rawMilestones.map(Number).filter((n) => Number.isFinite(n) && n > 0).slice(0, 2)
    : [];
  const sampleMilestones = milestones.length === 2 ? milestones : [24, 72];

  const num = (key, fallback, min, max) => {
    const v = Number(pick(key, fallback));
    if (!Number.isFinite(v)) return fallback;
    return Math.min(max, Math.max(min, v));
  };

  return {
    sampleMilestones,
    retroAtHours: num('retroAtHours', 72, 1, 24 * 30),
    yellowDowngradeHours: num('yellowDowngradeHours', 24, 1, 24 * 30),
    staleSkipDays: num('staleSkipDays', 7, 1, 90),
    tickCron: String(pick('tickCron', 'every-minute')),
    leaseTtlSec: num('leaseTtlSec', 90, 30, 600),
  };
}

export const LEASE_KEY = 'published_auto_lease';
export const LAST_RUN_KEY = 'published_auto_last';
export const MARK_PREFIX = 'pa_mark:';
export const SAMPLE_24H = 24 * 3600 * 1000;
export const SAMPLE_72H = 72 * 3600 * 1000;
export const OBSERVE_AFTER = 24 * 3600 * 1000;
export const STALE_AFTER = 7 * 24 * 3600 * 1000;

function readKv(db, key) {
  try {
    const row = db.prepare('SELECT value_json FROM workbench_kv WHERE key = ?').get(key);
    return row ? JSON.parse(String(row.value_json)) : null;
  } catch {
    return null;
  }
}

function writeKv(db, key, value) {
  const now = nowMs();
  db.prepare(
    `INSERT INTO workbench_kv(key, value_json, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).run(key, JSON.stringify(value), now);
}

export function hasMark(db, workId, kind) {
  return Boolean(db.prepare('SELECT 1 FROM workbench_kv WHERE key = ?').get(`${MARK_PREFIX}${workId}:${kind}`));
}

export function setMark(db, workId, kind, payload = {}) {
  writeKv(db, `${MARK_PREFIX}${workId}:${kind}`, { at: nowMs(), ...payload });
}

export function parsePublishedAt(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const raw = String(value).trim();
  if (/^\d{10,13}$/.test(raw)) return Number(raw);
  const iso = raw.replace(' ', 'T');
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/.test(iso);
  const ts = Date.parse(hasZone ? iso : `${iso}+08:00`);
  return Number.isNaN(ts) ? null : ts;
}

export function acquireLease(db, { owner = 'tick', ttlMs = 90_000, now = nowMs() } = {}) {
  const row = readKv(db, LEASE_KEY);
  if (row && Number(row.expires_at) > now && row.owner !== owner) return false;
  writeKv(db, LEASE_KEY, { owner, expires_at: now + ttlMs });
  return true;
}

export function releaseLease(db) {
  try {
    db.prepare('DELETE FROM workbench_kv WHERE key = ?').run(LEASE_KEY);
  } catch {
    // 租约会自然过期
  }
}

export function readAutomationState(db) {
  const last = readKv(db, LAST_RUN_KEY) || {};
  return {
    last_run_at: typeof last.at === 'number' ? last.at : null,
    last_counts: last.counts || null,
    last_tick_ms: typeof last.tick_ms === 'number' ? last.tick_ms : null,
  };
}

function latestMetric(db, workId) {
  return db.prepare('SELECT * FROM metric_samples WHERE work_id = ? ORDER BY sampled_at DESC LIMIT 1').get(workId);
}

function sampleMark(db, workId, kind, source, sampledAt) {
  const latest = latestMetric(db, workId);
  const row = {
    views: latest ? Number(latest.views || 0) : null,
    likes: latest ? Number(latest.likes || 0) : null,
    comments: latest ? Number(latest.comments || 0) : null,
    favorites: latest ? Number(latest.favorites || 0) : null,
    shares: latest ? Number(latest.shares || 0) : null,
  };
  const extra = latest ? {} : { note: '无数据可取样' };
  db.prepare(
    `INSERT INTO metric_samples(work_id, sampled_at, views, likes, comments, favorites, shares, extra_json, source, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'published-auto', ?)`
  ).run(
    workId,
    sampledAt,
    row.views,
    row.likes,
    row.comments,
    row.favorites,
    row.shares,
    JSON.stringify(extra),
    source,
    nowMs()
  );
  setMark(db, workId, kind, { source });
}

function buildRetroPayload(work, sample24, sample72, cfg = null) {
  const retroPrefix = String(cfg?.retroFilePrefix || cfg?.retro_file_prefix || '复盘').trim() || '复盘';
  const rawScope = cfg?.projectScope || cfg?.kb?.project_scope;
  const projectScope =
    Array.isArray(rawScope) && rawScope.length > 0
      ? rawScope.map((s) => String(s || '').trim()).filter(Boolean)
      : typeof rawScope === 'string' && rawScope.trim()
        ? [rawScope.trim()]
        : ['default'];
  const fmt = (v) => (v === null || v === undefined ? '—' : String(v));
  const lines = [
    `# 发布复盘｜${work.platform}｜${work.title}`,
    '',
    '## 基本信息',
    `- 作品 ID：${work.id}`,
    `- 平台：${work.platform}`,
    `- 变现线：${work.line_raw || work.line || '常规内容'}`,
    `- 发布时间：${work.published_at || '未知'}`,
    `- 正式链接：${work.url || '暂无'}`,
    `- 合规结论：${work.compliance_level || 'unchecked'}`,
    `- 复盘留档：${work.review_archived ? '已归档' : '未归档'}`,
    '',
    '## 里程碑数据',
    `- 24h：播放/阅读 ${fmt(sample24?.views)} · 赞 ${fmt(sample24?.likes)} · 评 ${fmt(
      sample24?.comments
    )} · 藏 ${fmt(sample24?.favorites)}`,
    `- 72h：播放/阅读 ${fmt(sample72?.views)} · 赞 ${fmt(sample72?.likes)} · 评 ${fmt(
      sample72?.comments
    )} · 藏 ${fmt(sample72?.favorites)}`,
    '',
    '## 素材与稿件',
    `- 文案：${work.copy_path || '未登记'}`,
    `- 封面：${work.cover_path || '未登记'}`,
    `- 成片：${work.video_path || '未登记'}`,
    '',
    '## 可复用结论（待人工补充）',
    '- 起量点：',
    '- 翻车点：',
  ];
  return {
    kind: 'manual_note',
    title: `${retroPrefix}｜${work.platform}｜${work.title}`,
    body_markdown: lines.join('\n'),
    project_scope: projectScope,
    sensitivity: 'internal',
  };
}

export function runPublishedAutomationTick(ctx, { now = nowMs(), dryRun = false, takeLease = true } = {}) {
  const db = ctx.db;
  const started = Date.now();
  const autoCfg = readAutomationConfig(ctx.cfg);
  const [MILESTONE_1_H, MILESTONE_2_H] = autoCfg.sampleMilestones;
  const OBSERVE_AFTER_MS = autoCfg.yellowDowngradeHours * 3600 * 1000;
  const STALE_AFTER_MS = autoCfg.staleSkipDays * 24 * 3600 * 1000;
  const LEASE_TTL_MS = autoCfg.leaseTtlSec * 1000;
  const counts = {
    checked: 0,
    sampled24: 0,
    sampled72: 0,
    staleSkipped: 0,
    retroQueued: 0,
    archived: 0,
    observing: 0,
    failed: 0,
  };

  const owned = takeLease ? acquireLease(db, { now, ttlMs: LEASE_TTL_MS }) : true;
  if (!owned) return { skipped: 'lease_held', counts, tick_ms: 0 };
  const errors = [];
  const guard = (label, fn) => {
    try {
      return fn();
    } catch (err) {
      errors.push(`${label}: ${String(err?.message || err)}`);
      counts.failed += 1;
      return null;
    }
  };

  try {
    // 1) 已上线红灯 → 按二次编辑窗口判定（窗口内标 editable，超窗转 expired 归档留档）
    guard('archive_red', () => {
      const res = reconcilePublishedRedWorks(db, {
        audit: ctx.audit || null,
        actorLabel: 'published-auto',
        now,
        cfg: ctx.cfg || null,
      });
      counts.archived += Number(res?.archived || 0);
    });

    const works = db
      .prepare(
        `SELECT * FROM works
          WHERE status = 'published' AND published_at IS NOT NULL AND published_at != ''`
      )
      .all();

    for (const work of works) {
      counts.checked += 1;
      const publishedTs = parsePublishedAt(work.published_at);
      if (publishedTs === null) continue;
      const age = now - publishedTs;
      if (age < 0) continue;

      guard(`sample:${work.id}`, () => {
        for (const [kind, threshold] of [
          ['sample_24h', MILESTONE_1_H * 3600 * 1000],
          ['sample_72h', MILESTONE_2_H * 3600 * 1000],
        ]) {
          if (age < threshold) continue;
          if (hasMark(db, work.id, kind)) continue;
          if (age > STALE_AFTER_MS) {
            // 超过 7 天的取样点没有补跑价值：标记过期，不伪造数据
            setMark(db, work.id, kind, { skipped: 'skipped_stale' });
            counts.staleSkipped += 1;
            continue;
          }
          if (dryRun) {
            counts[kind === 'sample_24h' ? 'sampled24' : 'sampled72'] += 1;
            continue;
          }
          // 取样时间落在里程碑点上（发布时间 + 24h/72h），天然唯一，避免同 tick 内两条撞 UNIQUE
          sampleMark(db, work.id, kind, kind === 'sample_24h' ? 'milestone24h' : 'milestone72h', publishedTs + threshold);
          counts[kind === 'sample_24h' ? 'sampled24' : 'sampled72'] += 1;
        }
      });

      // 2) 72h 复盘卡回流：24h/72h 至少一次取样成功才生成
      guard(`retro:${work.id}`, () => {
        if (age < MILESTONE_2_H * 3600 * 1000) return;
        if (work.kb_sync_state === 'synced') return;
        if (hasMark(db, work.id, 'retro_card')) return;
        const hasSample = hasMark(db, work.id, 'sample_24h') || hasMark(db, work.id, 'sample_72h');
        if (!hasSample && !dryRun) return;
        if (dryRun) {
          counts.retroQueued += 1;
          return;
        }
        const sample24 = db
          .prepare("SELECT * FROM metric_samples WHERE work_id = ? AND source = 'milestone24h' ORDER BY sampled_at DESC LIMIT 1")
          .get(work.id);
        const sample72 = db
          .prepare("SELECT * FROM metric_samples WHERE work_id = ? AND source = 'milestone72h' ORDER BY sampled_at DESC LIMIT 1")
          .get(work.id);
        const payload = buildRetroPayload(work, sample24, sample72, ctx.cfg);
        const idemKey = sha256Hex(`pa_retro|${work.id}|72h`).slice(0, 32);
        const existing = db.prepare("SELECT id FROM kb_outbox WHERE idem_key = ? AND op = 'retro_ingest'").get(idemKey);
        if (!existing) {
          ctx.outbox?.enqueue({ workId: work.id, op: 'retro_ingest', payload, idemKey });
          counts.retroQueued += 1;
        }
        setMark(db, work.id, 'retro_card', { idem_key: idemKey });
      });

      // 3) 黄灯满 24h 降噪 → 「上线后观察」，不占 KPI、不进待办
      guard(`observe:${work.id}`, () => {
        if (work.compliance_level !== 'yellow') return;
        if (work.review_archived) return;
        if (work.observe_state === 'observed') return;
        if (age < OBSERVE_AFTER_MS) return;
        if (dryRun) {
          counts.observing += 1;
          return;
        }
        db.prepare("UPDATE works SET observe_state = 'observed', observe_at = ?, updated_at = ? WHERE id = ?").run(
          now,
          now,
          work.id
        );
        setMark(db, work.id, 'yellow_cool_down', { hours: Math.round(age / 3600000) });
        counts.observing += 1;
      });
    }

    if (!dryRun) {
      writeKv(db, LAST_RUN_KEY, { at: now, counts, tick_ms: Date.now() - started });
      ctx.audit?.record?.({
        traceId: `pa_${now}`,
        actorRole: 'system',
        actorLabel: 'published-auto',
        action: 'published_auto_tick',
        targetType: 'system',
        targetId: 'published_automation',
        result: errors.length ? 'error' : 'ok',
        detail: { ...counts, errors },
      });
    }
  } finally {
    if (takeLease) releaseLease(db);
  }

  return { skipped: null, counts, tick_ms: Date.now() - started, errors };
}

export class PublishedAutomationWorker {
  constructor(ctx, { intervalMs = 60_000 } = {}) {
    this._ctx = ctx;
    this._intervalMs = intervalMs;
    this._timer = null;
    this._startup = null;
    this._running = false;
  }

  start() {
    if (this._timer || this._startup) return;
    this._startup = setTimeout(() => {
      this._startup = null;
      this.runOnce('startup');
    }, 3000);
    this._startup.unref?.();
    this._timer = setInterval(() => this.runOnce('interval'), this._intervalMs);
    this._timer.unref?.();
  }

  stop() {
    if (this._startup) clearTimeout(this._startup);
    if (this._timer) clearInterval(this._timer);
    this._startup = null;
    this._timer = null;
  }

  runOnce(reason = 'manual') {
    if (this._running) return;
    this._running = true;
    try {
      const res = runPublishedAutomationTick(this._ctx);
      if (!res.skipped) {
        this._ctx.logger?.info?.('published automation tick', { reason, ...res.counts, tick_ms: res.tick_ms });
      }
    } catch (err) {
      this._ctx.logger?.warn?.('published automation tick failed', { err: String(err?.message || err) });
    } finally {
      this._running = false;
    }
  }

  getStatus() {
    const db = this._ctx.db;
    const st = readAutomationState(db);
    const backlog = Number(db.prepare("SELECT COUNT(*) AS c FROM kb_outbox WHERE state IN ('pending','failed')").get()?.c || 0);
    return {
      interval_sec: Math.round(this._intervalMs / 1000),
      next_run_at: nowMs() + this._intervalMs,
      last_run_at: st.last_run_at,
      last_counts: st.last_counts,
      last_tick_ms: st.last_tick_ms,
      outbox_backlog: backlog,
    };
  }
}
