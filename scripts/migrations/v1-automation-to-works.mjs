#!/usr/bin/env node
/**
 * 1.x 自动化表 → 2.0 业务表幂等迁移脚本（scripts/migrations/v1-automation-to-works.mjs）
 *
 * 规则来源：《工作台母版 2.0 架构方案》§7.4「1.x 幂等迁移规则」：
 *   - 整体在单一 BEGIN IMMEDIATE ... COMMIT 事务内执行，任何一步失败整体回滚；
 *   - 重复执行第二次新增 0 行（天然幂等）；
 *   - 原表 automation_items / automation_samples / automation_marks 只读保留不删；
 *   - 同事务完成三段转写：
 *       ① automation_items → works（ext_key = 'v1:' || id，cover_portrait_path = NULL）
 *       ② automation_samples → metric_samples（时间戳撞车 +1ms、负数置 NULL、source 映射）
 *       ③ automation_marks → workbench_kv(pa_mark:<work_id>:<kind>)（防升级后历史任务重跑）
 *
 * 用法：
 *   node scripts/migrations/v1-automation-to-works.mjs --db <sqlite路径> [--dry-run] [--report <json路径>]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

// 按 2.0 published-automation.mjs 实际使用的 pa_mark:<work_id>:<kind> 名称定稿
export const STAGE_TO_MARK_KIND = Object.freeze({
  sample_24h: 'sample_24h',
  sample_72h: 'sample_72h',
  retro_card: 'retro_card',
  yellow_downgrade: 'yellow_cool_down',
  yellow_cool_down: 'yellow_cool_down',
});

export const STAGE_TO_METRIC_SOURCE = Object.freeze({
  sample_24h: 'milestone24h',
  sample_72h: 'milestone72h',
});

const VALID_COMPLIANCE = new Set(['unchecked', 'green', 'yellow', 'red']);
const SHANGHAI_DATE_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function toShanghaiDate(ms) {
  const ts = Number(ms);
  const d = Number.isFinite(ts) && ts > 0 ? new Date(ts) : new Date();
  const s = SHANGHAI_DATE_FMT.format(d);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '1970-01-01';
}

function tableExists(db, name) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));
}

function safeJsonParse(raw, fallback = {}) {
  try {
    const parsed = JSON.parse(String(raw || ''));
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function emptyToNull(raw) {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  return s === '' ? null : s;
}

function nonNegOrNull(raw, field, sampleId, report) {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  if (n < 0) {
    report.negativeMetricsNullified.push({ sampleId, field, rawValue: n });
    return null;
  }
  return Math.trunc(n);
}

/**
 * 执行 1.x automation_* → 2.0 works / metric_samples / workbench_kv 幂等迁移。
 * @param {string | DatabaseSync} dbOrPath
 * @param {{ dryRun?: boolean, reportPath?: string | null }} [opts]
 */
export function migrateV1AutomationToWorks(dbOrPath, { dryRun = false, reportPath = null } = {}) {
  const ownsDb = typeof dbOrPath === 'string';
  const db = ownsDb ? new DatabaseSync(path.resolve(dbOrPath)) : dbOrPath;

  const report = {
    ok: true,
    dryRun: Boolean(dryRun),
    at: new Date().toISOString(),
    itemsTotal: 0,
    worksInserted: 0,
    worksSkipped: 0,
    samplesTotal: 0,
    samplesInserted: 0,
    samplesSkipped: 0,
    marksTotal: 0,
    marksInserted: 0,
    marksSkipped: 0,
    unmappedMarks: [],
    payloadKeysSeen: [],
    warnings: [],
    timestampBumps: [],
    negativeMetricsNullified: [],
    foreignKeyViolations: [],
    integrityCheck: 'ok',
  };

  try {
    db.exec('PRAGMA busy_timeout=5000;');
    db.exec('PRAGMA foreign_keys=ON;');

    const hasItems = tableExists(db, 'automation_items');
    const hasSamples = tableExists(db, 'automation_samples');
    const hasMarks = tableExists(db, 'automation_marks');
    const hasWorks = tableExists(db, 'works');
    const hasMetrics = tableExists(db, 'metric_samples');
    const hasKv = tableExists(db, 'workbench_kv');

    if (!hasWorks || !hasMetrics || !hasKv) {
      throw new Error('目标库尚未应用 2.0 迁移（缺少 works / metric_samples / workbench_kv）');
    }

    if (!hasItems && !hasSamples && !hasMarks) {
      return report;
    }

    const payloadKeySet = new Set();

    db.exec('BEGIN IMMEDIATE;');
    try {
      // ① automation_items → works
      const itemIdToWorkId = new Map();
      if (hasItems) {
        const items = db.prepare('SELECT * FROM automation_items ORDER BY created_at ASC, id ASC').all();
        report.itemsTotal = items.length;

        const findByExt = db.prepare('SELECT id FROM works WHERE ext_key = ?');
        const findById = db.prepare('SELECT id, ext_key FROM works WHERE id = ?');
        const insWork = db.prepare(
          `INSERT INTO works(
            id, ext_key, platform, line, line_raw, title, status, status_raw,
            plan_date, published_at, url, copy_path, cover_path, cover_portrait_path,
            compliance_level, review_archived, observe_state, observe_at,
            notes_raw, version, created_by, created_at, updated_at
          ) VALUES (?, ?, ?, ?, '', ?, 'published', '已发布（1.x迁移）', ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, 1, 'migration:v1', ?, ?)`
        );

        for (const item of items) {
          const itemId = String(item.id);
          const extKey = `v1:${itemId}`;
          const payload = safeJsonParse(item.payload_json, {});
          for (const k of Object.keys(payload)) payloadKeySet.add(k);

          const existingByExt = findByExt.get(extKey);
          if (existingByExt) {
            report.worksSkipped += 1;
            itemIdToWorkId.set(itemId, String(existingByExt.id));
            continue;
          }

          // 若 work.id 已被非 v1 记录占用，生成不冲突 id 并记录映射
          let workId = itemId;
          const existingById = findById.get(workId);
          if (existingById) {
            workId = `v1_${itemId}`;
            report.warnings.push({ type: 'work_id_remapped', itemId, workId });
          }

          let title = String(item.title ?? '').trim();
          if (!title) {
            title = '未命名（1.x 迁移）';
            report.warnings.push({ type: 'empty_title', itemId, fallback: title });
          } else if (title.length > 300) {
            report.warnings.push({ type: 'title_truncated', itemId, origLen: title.length });
            title = title.slice(0, 300);
          }

          let platform = String(item.platform ?? '').trim();
          if (!platform) {
            platform = 'unknown';
            report.warnings.push({ type: 'empty_platform', itemId, fallback: platform });
          }

          const rawLine = typeof payload.line === 'string' ? payload.line.trim() : '';
          const line = rawLine || 'unknown';

          const publishedAt = Number(item.published_at) || Number(item.created_at) || Date.now();
          const createdAt = Number(item.created_at) || publishedAt;
          const updatedAt = Number(item.updated_at) || createdAt;
          const planDate = toShanghaiDate(publishedAt);

          const rawUrl = String(item.url ?? '').trim();
          let url = null;
          let notesRaw = '';
          if (rawUrl) {
            if (rawUrl.startsWith('https://')) {
              url = rawUrl;
            } else {
              url = null;
              notesRaw = `[v1-url] ${rawUrl}`;
              report.warnings.push({ type: 'non_https_url_nullified', itemId, rawUrl });
            }
          }

          const copyPath = emptyToNull(item.copy_path);
          const coverPath = emptyToNull(item.cover_path);
          const observeState = emptyToNull(item.observe_state);
          const observeAt = observeState === 'observed' ? updatedAt : null;
          const complianceLevel = VALID_COMPLIANCE.has(String(item.compliance_level || ''))
            ? String(item.compliance_level)
            : 'unchecked';
          const reviewArchived = Number(item.archived) === 1 ? 1 : 0;

          if (!dryRun) {
            insWork.run(
              workId,
              extKey,
              platform,
              line,
              title,
              planDate,
              publishedAt,
              url,
              copyPath,
              coverPath,
              complianceLevel,
              reviewArchived,
              observeState,
              observeAt,
              notesRaw,
              createdAt,
              updatedAt
            );
          }
          report.worksInserted += 1;
          itemIdToWorkId.set(itemId, workId);
        }
      }

      // ② automation_samples → metric_samples
      if (hasSamples) {
        const samples = db.prepare('SELECT * FROM automation_samples ORDER BY id ASC').all();
        report.samplesTotal = samples.length;

        const findWorkByExt = db.prepare('SELECT id FROM works WHERE ext_key = ?');
        const findWorkById = db.prepare('SELECT id FROM works WHERE id = ?');
        const findExistingSamples = db.prepare('SELECT sampled_at, extra_json FROM metric_samples WHERE work_id = ?');
        const checkTsCollision = db.prepare('SELECT 1 FROM metric_samples WHERE work_id = ? AND sampled_at = ?');
        const insSample = db.prepare(
          `INSERT INTO metric_samples(
            work_id, sampled_at, views, likes, comments, favorites, shares,
            extra_json, source, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'migration:v1', ?)`
        );

        // 在同一轮 dry-run 或事务中跟踪已分配的时间戳与已迁 stage
        const seenSampleKeys = new Map();
        const usedTimestamps = new Map();

        const initWorkCache = (workId) => {
          if (seenSampleKeys.has(workId)) return;
          const keys = new Set();
          const tsSet = new Set();
          for (const ex of findExistingSamples.all(workId)) {
            tsSet.add(Number(ex.sampled_at));
            const extra = safeJsonParse(ex.extra_json, {});
            if (extra.migratedFrom === 'v1') {
              if (extra.v1SampleId !== undefined) keys.add(`id:${extra.v1SampleId}`);
              if (extra.stage) keys.add(`stage:${extra.stage}`);
            }
          }
          seenSampleKeys.set(workId, keys);
          usedTimestamps.set(workId, tsSet);
        };

        for (const s of samples) {
          const itemId = String(s.item_id);
          let workId = itemIdToWorkId.get(itemId);
          if (!workId) {
            const byExt = findWorkByExt.get(`v1:${itemId}`);
            const byId = byExt || findWorkById.get(itemId);
            workId = byId ? String(byId.id) : null;
          }
          if (!workId) {
            report.samplesSkipped += 1;
            report.warnings.push({ type: 'orphan_sample_skipped', sampleId: s.id, itemId });
            continue;
          }

          initWorkCache(workId);
          const keySet = seenSampleKeys.get(workId);
          const tsSet = usedTimestamps.get(workId);
          const stage = String(s.stage || '');

          if (keySet.has(`id:${s.id}`) || (stage && keySet.has(`stage:${stage}`))) {
            report.samplesSkipped += 1;
            continue;
          }

          let sampledAt = Number(s.sampled_at) || Number(s.created_at) || Date.now();
          const origSampledAt = sampledAt;
          while (tsSet.has(sampledAt) || (!dryRun && checkTsCollision.get(workId, sampledAt))) {
            sampledAt += 1;
          }
          if (sampledAt !== origSampledAt) {
            report.timestampBumps.push({
              sampleId: s.id,
              workId,
              stage,
              origSampledAt,
              adjustedSampledAt: sampledAt,
            });
          }

          const views = nonNegOrNull(s.views, 'views', s.id, report);
          const likes = nonNegOrNull(s.likes, 'likes', s.id, report);
          const comments = nonNegOrNull(s.comments, 'comments', s.id, report);
          const favorites = nonNegOrNull(s.favorites, 'favorites', s.id, report);
          const shares = nonNegOrNull(s.shares, 'shares', s.id, report);
          const source = STAGE_TO_METRIC_SOURCE[stage] || 'import';
          const extra = {
            stage,
            has_data: Number(s.has_data || 0),
            note: String(s.note || ''),
            migratedFrom: 'v1',
            v1SampleId: s.id,
          };
          const createdAt = Number(s.created_at) || sampledAt;

          if (!dryRun) {
            insSample.run(
              workId,
              sampledAt,
              views,
              likes,
              comments,
              favorites,
              shares,
              JSON.stringify(extra),
              source,
              createdAt
            );
          }
          tsSet.add(sampledAt);
          keySet.add(`id:${s.id}`);
          if (stage) keySet.add(`stage:${stage}`);
          report.samplesInserted += 1;
        }
      }

      // ③ automation_marks → workbench_kv(pa_mark:<work_id>:<kind>)（同事务防重跑）
      if (hasMarks) {
        const marks = db.prepare('SELECT * FROM automation_marks ORDER BY item_id ASC, stage ASC').all();
        report.marksTotal = marks.length;

        const findWorkByExt = db.prepare('SELECT id FROM works WHERE ext_key = ?');
        const findWorkById = db.prepare('SELECT id FROM works WHERE id = ?');
        const checkKv = db.prepare('SELECT 1 FROM workbench_kv WHERE key = ?');
        const insKv = db.prepare('INSERT OR IGNORE INTO workbench_kv(key, value_json, updated_at) VALUES (?, ?, ?)');
        const ensureObserved = db.prepare(
          "UPDATE works SET observe_state = 'observed', observe_at = COALESCE(observe_at, ?) WHERE id = ? AND (observe_state IS NULL OR observe_state = '')"
        );

        for (const m of marks) {
          const itemId = String(m.item_id);
          const stage = String(m.stage || '');
          const kind = STAGE_TO_MARK_KIND[stage];
          if (!kind) {
            report.unmappedMarks.push({ itemId, stage, status: String(m.status || '') });
            continue;
          }

          let workId = itemIdToWorkId.get(itemId);
          if (!workId) {
            const byExt = findWorkByExt.get(`v1:${itemId}`);
            const byId = byExt || findWorkById.get(itemId);
            workId = byId ? String(byId.id) : itemId;
          }

          const kvKey = `pa_mark:${workId}:${kind}`;
          if (checkKv.get(kvKey)) {
            report.marksSkipped += 1;
            continue;
          }

          const val = {
            status: String(m.status || 'done'),
            detail: safeJsonParse(m.detail_json, {}),
            at: Number(m.updated_at) || Date.now(),
            migratedFrom: 'v1',
          };
          const updatedAt = Number(m.updated_at) || Date.now();

          if (!dryRun) {
            const res = insKv.run(kvKey, JSON.stringify(val), updatedAt);
            if (Number(res.changes || 0) > 0) report.marksInserted += 1;
            else report.marksSkipped += 1;

            if (kind === 'yellow_cool_down' && val.status === 'done') {
              ensureObserved.run(updatedAt, workId);
            }
          } else {
            report.marksInserted += 1;
          }
        }
      }

      if (dryRun) {
        db.exec('ROLLBACK;');
      } else {
        const fk = db.prepare('PRAGMA foreign_key_check').all();
        report.foreignKeyViolations = fk;
        if (fk.length > 0) {
          throw new Error(`迁移后外键校验失败：${JSON.stringify(fk.slice(0, 5))}`);
        }
        db.exec('COMMIT;');
      }
    } catch (err) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // ignore rollback error
      }
      throw err;
    }

    report.payloadKeysSeen = [...payloadKeySet].sort();
    const ic = db.prepare('PRAGMA integrity_check').get();
    report.integrityCheck = ic?.integrity_check || 'unknown';
    report.ok = report.foreignKeyViolations.length === 0 && report.integrityCheck === 'ok';

    if (reportPath) {
      fs.mkdirSync(path.dirname(reportPath), { recursive: true });
      fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
    }
    return report;
  } finally {
    if (ownsDb) db.close();
  }
}

function parseArgs(argv) {
  const opts = { dbPath: '', dryRun: false, reportPath: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--db') opts.dbPath = argv[++i] || '';
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--report') opts.reportPath = argv[++i] || null;
    else throw new Error(`未知参数：${a}`);
  }
  return opts;
}

const isDirectCli = (() => {
  if (!process.argv[1]) return false;
  const selfFile = fileURLToPath(import.meta.url);
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(selfFile);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(selfFile);
  }
})();
if (isDirectCli) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (!opts.dbPath) {
      console.error('用法：node scripts/migrations/v1-automation-to-works.mjs --db <sqlite路径> [--dry-run] [--report <路径>]');
      process.exit(2);
    }
    const res = migrateV1AutomationToWorks(opts.dbPath, { dryRun: opts.dryRun, reportPath: opts.reportPath });
    console.log(JSON.stringify(res, null, 2));
    process.exit(res.ok ? 0 : 1);
  } catch (err) {
    console.error(err?.message || err);
    process.exit(1);
  }
}
