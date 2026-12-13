/**
 * 上线后自动化（通用层）
 *
 * 三段机制，阈值全部来自配置（ctx.cfg.automation），改配置即生效、不改代码：
 * 1) 里程碑取样：按 published_at 算到期，24h / 72h 各取一次；
 * 2) 复盘卡回流：满 retroAtHours 生成一张卡，投递到知识库目录（可注入 KB upsert 适配器），失败进补发队列；
 * 3) 黄灯降噪：命中黄灯满 yellowDowngradeHours 后降级为「观察中」，不占待办。
 *
 * 工程约束：
 * - 幂等键 = item_id + 阶段（automation_marks 主键），重启/双跑都不会重复写；
 * - DB 租约锁（workbench_kv，TTL 可配），CLI 与常驻服务互斥；
 * - 错过补跑：按发布时间算到期而不是挂定时器；超过 staleSkipDays 的取样点标 skipped_stale，不伪造数据；
 * - 时间一律走 Asia/Shanghai（time.mjs），不用 toISOString().slice(0,10)。
 */
import fs from 'node:fs';
import path from 'node:path';
import { nowMs, todayShanghai, formatShanghaiIso } from './time.mjs';

export const LEASE_KEY = 'automation_lease';
export const LAST_RUN_KEY = 'automation_last';
export const DEFAULT_RETRO_PREFIX = '复盘';

export const DEFAULTS = Object.freeze({
  enabled: true,
  sampleMilestones: [24, 72],
  retroAtHours: 72,
  yellowDowngradeHours: 48,
  staleSkipDays: 7,
  tickCron: 'every-minute',
  intervalSec: 60,
  leaseTtlSec: 90,
  retroDir: '',
  retroFilePrefix: DEFAULT_RETRO_PREFIX,
});

const CRON_PRESETS = {
  'every-minute': 60,
  'every-5-minutes': 300,
  'every-15-minutes': 900,
};

/** 配置归一化：容错、有界、给默认值；只认这几个键。 */
export function normalizeAutomationConfig(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const milestones = Array.isArray(src.sampleMilestones) ? src.sampleMilestones.map(Number).filter((n) => Number.isFinite(n) && n > 0) : null;
  const cron = String(src.tickCron || DEFAULTS.tickCron);
  const intervalFromCron = CRON_PRESETS[cron];
  const intervalSec = Number(src.intervalSec);
  return {
    enabled: src.enabled === undefined ? DEFAULTS.enabled : Boolean(src.enabled),
    sampleMilestones:
      milestones && milestones.length > 0
        ? [...new Set(milestones)].sort((a, b) => a - b).slice(0, 5)
        : [...DEFAULTS.sampleMilestones],
    retroAtHours: clampNumber(src.retroAtHours, 1, 24 * 30, DEFAULTS.retroAtHours),
    yellowDowngradeHours: clampNumber(src.yellowDowngradeHours, 1, 24 * 30, DEFAULTS.yellowDowngradeHours),
    staleSkipDays: clampNumber(src.staleSkipDays, 1, 90, DEFAULTS.staleSkipDays),
    tickCron: cron,
    intervalSec: Number.isFinite(intervalSec) && intervalSec >= 10 ? Math.floor(intervalSec) : intervalFromCron || 60,
    leaseTtlSec: clampNumber(src.leaseTtlSec, 30, 600, DEFAULTS.leaseTtlSec),
    retroDir: String(src.retroDir || ''),
    retroFilePrefix: String(src.retroFilePrefix || DEFAULT_RETRO_PREFIX),
  };
}

function clampNumber(raw, min, max, fallback) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function hoursToMs(hours) {
  return Math.max(0, Number(hours) || 0) * 3600 * 1000;
}

function readKv(db, key) {
  try {
    const row = db.prepare('SELECT value_json FROM workbench_kv WHERE key = ?').get(key);
    return row ? JSON.parse(String(row.value_json)) : null;
  } catch {
    return null;
  }
}

function writeKv(db, key, value, at = nowMs()) {
  db.prepare(
    `INSERT INTO workbench_kv(key, value_json, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).run(key, JSON.stringify(value), at);
}

export function acquireLease(db, { owner = 'tick', ttlMs = 90_000, now = nowMs() } = {}) {
  const current = readKv(db, LEASE_KEY);
  if (current && Number(current.expires_at) > now && current.owner !== owner) return false;
  writeKv(db, LEASE_KEY, { owner, expires_at: now + ttlMs }, now);
  return true;
}

export function releaseLease(db) {
  try {
    db.prepare('DELETE FROM workbench_kv WHERE key = ?').run(LEASE_KEY);
  } catch {
    // 租约会自然过期
  }
}

export function readLease(db, now = nowMs()) {
  const current = readKv(db, LEASE_KEY);
  if (!current) return { held: false, owner: null, expiresAt: null };
  return { held: Number(current.expires_at) > now, owner: current.owner || null, expiresAt: Number(current.expires_at) || null };
}

function parseDetail(mark) {
  if (!mark || !mark.detail_json) return {};
  try {
    return JSON.parse(String(mark.detail_json));
  } catch {
    return {};
  }
}

export function stageKey(stage, hours) {
  return stage === 'sample' ? `sample_${hours}h` : stage;
}

function safeFileSegment(text, max = 24) {
  return String(text || '')
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max) || '未命名';
}

/**
 * @param {object} deps
 * @param {object} deps.db
 * @param {object} deps.cfg          整个配置（读 cfg.automation）
 * @param {object} deps.source       数据源适配器（listPublished / readSamples / writeSample / downgradeYellow）
 * @param {object} [deps.sink]       复盘卡投递适配器：deliver({ relPath, content, meta }) => { via }
 * @param {object} [deps.audit]
 * @param {object} [deps.logger]
 */
export class AutomationEngine {
  constructor({ db, cfg, source, sink = null, audit = null, logger = null, owner = 'tick' } = {}) {
    this.db = db;
    this.cfg = cfg;
    this.source = source;
    this.sink = sink;
    this.audit = audit;
    this.logger = logger;
    this.owner = owner;
    this.config = normalizeAutomationConfig(cfg?.automation);
  }

  get intervalMs() {
    return this.config.intervalSec * 1000;
  }

  _mark(itemId, stage) {
    return this.db.prepare('SELECT * FROM automation_marks WHERE item_id = ? AND stage = ?').get(itemId, stage) || null;
  }

  _setMark(itemId, stage, status, detail = {}, at = nowMs()) {
    this.db
      .prepare(
        `INSERT INTO automation_marks(item_id, stage, status, detail_json, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(item_id, stage) DO UPDATE SET status = excluded.status, detail_json = excluded.detail_json, updated_at = excluded.updated_at`
      )
      .run(itemId, stage, status, JSON.stringify(detail), at);
  }

  /** 主 tick：顺序 = 取样 → 复盘 → 降噪；单步失败不影响其它步。 */
  async tick({ now = nowMs(), dryRun = false, takeLease = true } = {}) {
    const started = Date.now();
    const counts = {
      scanned: 0,
      sampled: 0,
      noData: 0,
      staleSkipped: 0,
      retroDone: 0,
      retroPending: 0,
      retroRetried: 0,
      retroUpdated: 0,
      backfilled: 0,
      downgraded: 0,
      failed: 0,
    };

    if (!this.config.enabled) return { skipped: 'disabled', counts, tickMs: 0, errors: [] };

    if (takeLease && !dryRun) {
      const ok = acquireLease(this.db, { owner: this.owner, ttlMs: this.config.leaseTtlSec * 1000, now });
      if (!ok) return { skipped: 'lease_held', counts, tickMs: 0, errors: [] };
    }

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
      const items = this.source.listPublished() || [];
      const staleMs = this.config.staleSkipDays * 24 * 3600 * 1000;

      for (const item of items) {
        counts.scanned += 1;
        const publishedAt = Number(item.publishedAt);
        if (!Number.isFinite(publishedAt) || publishedAt <= 0) continue;
        const age = now - publishedAt;
        if (age < 0) continue;

        // ---- 1) 里程碑取样 ----
        for (const hours of this.config.sampleMilestones) {
          const stage = stageKey('sample', hours);
          const dueMs = hoursToMs(hours);
          if (age < dueMs) continue;

          const existingMark = this._mark(item.id, stage);
          if (existingMark) {
            // 已经取过但当时没数据：后来数据到了就补写同一行，不重复建样本
            if (existingMark.status === 'done' && parseDetail(existingMark).has_data === false) {
              const metrics = this.source.latestMetrics(item.id);
              if (metrics.hasData) {
                guard(`backfill:${item.id}:${hours}`, () => {
                  if (dryRun) {
                    counts.backfilled += 1;
                    return;
                  }
                  this.source.writeSample({
                    itemId: item.id,
                    stage,
                    sampledAt: publishedAt + dueMs,
                    metrics,
                    note: '',
                  });
                  this._setMark(item.id, stage, 'done', { hours, sampled_at: publishedAt + dueMs, has_data: true, backfilled: true }, now);
                  counts.backfilled += 1;
                });
              }
            }
            continue;
          }

          if (age > staleMs) {
            if (!dryRun) this._setMark(item.id, stage, 'skipped_stale', { hours, reason: `超过 ${this.config.staleSkipDays} 天，补跑无意义` }, now);
            counts.staleSkipped += 1;
            continue;
          }

          const sampledAt = publishedAt + dueMs;
          const metrics = this.source.latestMetrics(item.id);
          guard(`sample:${item.id}:${hours}`, () => {
            if (dryRun) {
              counts.sampled += metrics.hasData ? 1 : 0;
              counts.noData += metrics.hasData ? 0 : 1;
              return;
            }
            this.source.writeSample({
              itemId: item.id,
              stage,
              sampledAt,
              metrics,
              note: metrics.hasData ? '' : '无数据可取样',
            });
            this._setMark(item.id, stage, 'done', { hours, sampled_at: sampledAt, has_data: metrics.hasData }, now);
            if (metrics.hasData) counts.sampled += 1;
            else counts.noData += 1;
          });
        }

        // ---- 2) 复盘卡（到期才做；没到期不要 continue，否则会跳过第 3 步） ----
        const retroDue = age >= hoursToMs(this.config.retroAtHours);
        if (retroDue) {
          const retroMark = this._mark(item.id, 'retro_card');
          const retroDetail = parseDetail(retroMark);
          const samples = this.source.readSamples(item.id) || [];
          const hasData = samples.some((s) => s.hasData);

          if (retroMark && retroMark.status === 'done') {
            // 之前是「数据待补」，现在数据到了：同一张卡改成正式版
            if (retroDetail.pending_data === true && hasData && !dryRun) {
              try {
                const card = buildRetroCard(item, samples, { config: this.config, now, pending: false });
                const delivered = await this._deliver(card, { now });
                if (delivered.ok) {
                  this._setMark(item.id, 'retro_card', 'done', { path: card.relPath, via: delivered.via, pending_data: false, backfilled: true }, now);
                  counts.retroUpdated += 1;
                } else {
                  this._setMark(item.id, 'retro_card', 'failed', { path: card.relPath, error: delivered.error }, now);
                  counts.failed += 1;
                }
              } catch (err) {
                errors.push(`retro-backfill:${item.id}: ${String(err?.message || err)}`);
                counts.failed += 1;
              }
            }
          } else if (retroMark && retroMark.status === 'failed') {
            const retried = await this._retryRetro(item, { now, dryRun });
            if (retried === 'ok') counts.retroRetried += 1;
          } else if (dryRun) {
            if (hasData) counts.retroDone += 1;
            else counts.retroPending += 1;
          } else {
            try {
              const card = buildRetroCard(item, samples, { config: this.config, now, pending: !hasData });
              const delivered = await this._deliver(card, { now });
              if (delivered.ok) {
                this._setMark(item.id, 'retro_card', 'done', { path: card.relPath, via: delivered.via, pending_data: !hasData }, now);
                if (hasData) counts.retroDone += 1;
                else counts.retroPending += 1;
              } else {
                this._setMark(item.id, 'retro_card', 'failed', { path: card.relPath, error: delivered.error }, now);
                counts.failed += 1;
              }
            } catch (err) {
              errors.push(`retro:${item.id}: ${String(err?.message || err)}`);
              counts.failed += 1;
            }
          }
        }

        // ---- 3) 黄灯降噪 ----
        guard(`downgrade:${item.id}`, () => {
          if (item.complianceLevel !== 'yellow') return;
          if (item.observeState === 'observed') return;
          if (age < hoursToMs(this.config.yellowDowngradeHours)) return;
          if (!dryRun) {
            this.source.downgradeYellow(item.id, now);
            this._setMark(item.id, 'yellow_downgrade', 'done', { hours: Math.round(age / 3600000) }, now);
          }
          counts.downgraded += 1;
        });
      }

      if (!dryRun) {
        writeKv(this.db, LAST_RUN_KEY, { at: now, counts, tick_ms: Date.now() - started }, now);
        this.audit?.record?.({
          traceId: `auto_${now}`,
          actorRole: 'system',
          actorLabel: 'automation',
          action: 'automation_tick',
          targetType: 'system',
          targetId: 'automation',
          result: errors.length ? 'error' : 'ok',
          detail: { ...counts, errors },
        });
      }
    } finally {
      if (takeLease && !dryRun) releaseLease(this.db);
    }

    return { skipped: null, counts, tickMs: Date.now() - started, errors };
  }

  async _retryRetro(item, { now, dryRun }) {
    const samples = this.source.readSamples(item.id) || [];
    const hasData = samples.some((s) => s.hasData);
    if (dryRun) return 'skip';
    const card = buildRetroCard(item, samples, { config: this.config, now, pending: !hasData });
    const delivered = await this._deliver(card, { now });
    if (delivered.ok) {
      this._setMark(item.id, 'retro_card', 'done', { path: card.relPath, via: delivered.via, pending_data: !hasData }, now);
      return 'ok';
    }
    this._setMark(item.id, 'retro_card', 'failed', { path: card.relPath, error: delivered.error }, now);
    return 'fail';
  }

  async _deliver(card, { now }) {
    try {
      if (this.sink && typeof this.sink.deliver === 'function') {
        const res = await this.sink.deliver({ relPath: card.relPath, content: card.content, meta: card.meta });
        return { ok: true, via: res?.via || 'sink' };
      }
      const dir = this.config.retroDir || path.join(this.cfg?.home_dir || process.cwd(), 'digests');
      fs.mkdirSync(dir, { recursive: true });
      const full = path.join(dir, path.basename(card.relPath));
      const tmp = `${full}.tmp-${process.pid}`;
      fs.writeFileSync(tmp, card.content, 'utf8');
      fs.renameSync(tmp, full);
      return { ok: true, via: 'file' };
    } catch (err) {
      this.logger?.warn?.('复盘卡投递失败', { err: String(err?.message || err) });
      return { ok: false, error: String(err?.message || err) };
    }
  }

  /** 只读面板数据：全部来自 kv 与 ops_actions，不新增表。 */
  summary(recentRuns = []) {
    const last = readKv(this.db, LAST_RUN_KEY) || null;
    const queue = this.db
      .prepare("SELECT COUNT(*) AS c FROM automation_marks WHERE status = 'failed'")
      .get();
    const pendingRetro = this.db
      .prepare("SELECT COUNT(*) AS c FROM automation_marks WHERE stage = 'retro_card' AND status = 'done' AND detail_json LIKE '%\"pending_data\":true%'")
      .get();
    const lastAt = last && Number(last.at) > 0 ? Number(last.at) : null;
    return {
      enabled: this.config.enabled,
      intervalSec: this.config.intervalSec,
      tickCron: this.config.tickCron,
      nextTickAt: (lastAt || nowMs()) + this.intervalMs,
      lastRunAt: lastAt,
      lastCounts: last ? last.counts : null,
      lastTickMs: last && Number.isFinite(Number(last.tick_ms)) ? Number(last.tick_ms) : null,
      queuePending: Number(queue?.c || 0),
      retroPendingData: Number(pendingRetro?.c || 0),
      milestones: this.config.sampleMilestones,
      thresholds: {
        retroAtHours: this.config.retroAtHours,
        yellowDowngradeHours: this.config.yellowDowngradeHours,
        staleSkipDays: this.config.staleSkipDays,
      },
      lease: readLease(this.db),
      recentRuns: recentRuns.slice(0, 5),
    };
  }
}

export function buildRetroCard(item, samples, { config, now = nowMs(), pending = false } = {}) {
  const day = todayShanghai(now).replace(/-/g, '');
  const platform = safeFileSegment(item.platform || '通用', 12);
  const titlePart = safeFileSegment(item.title || '未命名', 24);
  const relPath = `${day}-${config.retroFilePrefix}-${platform}-${titlePart}.md`;
  const fmt = (v) => (v === null || v === undefined ? '—' : String(v));
  const byStage = new Map(samples.map((s) => [s.stage, s]));

  const lines = [
    '---',
    `id: ${day}-${platform}-${safeFileSegment(item.id, 12)}`,
    'doc_type: digest',
    'schema_version: 1',
    `status: ${pending ? 'raw' : 'published'}`,
    `topics: [${JSON.stringify(item.platform || '通用')}]`,
    `entities: [${item.entityHints && item.entityHints.length ? item.entityHints.map((e) => JSON.stringify(e)).join(', ') : ''}]`,
    `source_url: ${JSON.stringify(item.url || '')}`,
    `published_at: ${JSON.stringify(formatShanghaiIso(Number(item.publishedAt)))}`,
    `captured_at: ${JSON.stringify(formatShanghaiIso(now))}`,
    '---',
    '',
    `# ${config.retroFilePrefix}｜${item.platform || '通用'}｜${item.title || '未命名'}`,
    '',
    '## 基本信息',
    `- 条目 ID：${item.id}`,
    `- 平台：${item.platform || '通用'}`,
    `- 发布时间：${formatShanghaiIso(Number(item.publishedAt))}`,
    `- 正式链接：${item.url || '暂无'}`,
    `- 合规结论：${item.complianceLevel || 'unchecked'}`,
    '',
    '## 里程碑数据',
  ];
  for (const hours of config.sampleMilestones) {
    const s = byStage.get(stageKey('sample', hours));
    if (!s) {
      lines.push(`- ${hours}h：尚未取样（到期后自动补）`);
    } else if (!s.hasData) {
      lines.push(`- ${hours}h：无数据可取样（${formatShanghaiIso(Number(s.sampledAt))}）`);
    } else {
      lines.push(
        `- ${hours}h：播放/阅读 ${fmt(s.views)} · 赞 ${fmt(s.likes)} · 评 ${fmt(s.comments)} · 藏 ${fmt(s.favorites)} · 转 ${fmt(s.shares)}`
      );
    }
  }
  lines.push('', '## 素材与稿件');
  lines.push(`- 文案：${item.copyPath || '未登记'}`);
  lines.push(`- 封面：${item.coverPath || '未登记'}`);
  if (pending) {
    lines.push('', '## 数据待补', '两个取样点都还没有数据，这张卡先占位；下一轮取到数据后会自动补齐。');
  }
  lines.push('', '## 可复用结论（待人工补充）', '- 起量点：', '- 翻车点：');

  return {
    relPath,
    content: lines.join('\n') + '\n',
    meta: { itemId: item.id, platform: item.platform || '', pending, day },
  };
}
