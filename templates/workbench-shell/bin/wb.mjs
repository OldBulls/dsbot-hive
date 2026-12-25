#!/usr/bin/env node
import {recordRiskReview,prefillCheck} from '../src/rules/risk-review.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { defaultConfig, loadConfig, resolveHomeDir } from '../src/config.mjs';
import { openDb } from '../src/db.mjs';
import { randomToken, sha256Hex } from '../src/lib/hash.mjs';
import { AuditLogger } from '../src/lib/audit.mjs';
import { AuthManager } from '../src/http/auth.mjs';
import { createKbAdapter } from '../src/adapters/index.mjs';
import { OutboxWorker } from '../src/lib/outbox.mjs';
import { exportLedger, importLedger } from '../src/importers/ledger.mjs';
import { importQuestionPool } from '../src/importers/question-pool.mjs';
import { importChapters } from '../src/importers/chapters.mjs';
import { runImportTarget } from '../src/importers/run-import.mjs';
import { autoPickInspirations } from '../src/api/kb.mjs';
import {
  buildFollowersOverview,
  getFollowerPlatformSpec,
  upsertFollowerSnapshots,
} from '../src/api/followers.mjs';
import { buildProductionQueue } from '../src/api/works.mjs';
import { runComplianceCheck } from '../src/rules/engine.mjs';
import { isValidDateStr, nowMs, todayShanghai } from '../src/lib/time.mjs';
import { ulid } from '../src/lib/ulid.mjs';
import {
  evaluateHeartbeats,
  markHeartbeat,
  removeHeartbeat,
} from '../src/lib/heartbeats.mjs';
import { isSourceOnlyPlatform, loadCoverSpecs } from '../src/lib/rules-loader.mjs';
import { checkWechatArticle, checkWechatMulti } from '../src/lib/wechat-format-check.mjs';
import { registerWorkSource, validateSourceRegistry } from '../src/lib/wechat-source-registry.mjs';
import { detectChromeBinary, requireChromeBinary } from '../src/adapters/media/headless-chrome.mjs';
import { loadCoverUsage } from '../src/lib/cover-usage-store.mjs';
import {
  getCoverStats,
  listCoverSpecs,
  loadCoverRegistry,
  recordCoverUsage,
  renderCover,
  resolveRegistryPath,
  resolveUsagePath,
  selectCoverTemplate,
  todayDateStr,
} from '../src/lib/cover-engine.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function resolveLaunchdPaths() {
  let serviceName = 'com.local.ai-workbench';
  try {
    const cfg = loadConfig(resolveHomeDir(), { allowMissingConfig: true });
    if (cfg?.adapters?.supervisor?.serviceName) {
      serviceName = String(cfg.adapters.supervisor.serviceName).trim() || serviceName;
    }
  } catch {
    // fallback to default service name
  }
  const plistName = serviceName.endsWith('.plist') ? serviceName : `${serviceName}.plist`;
  return {
    src: path.join(REPO_ROOT, 'launchd', plistName),
    dst: path.join(os.homedir(), 'Library', 'LaunchAgents', plistName),
  };
}

function parseArgs(argv) {
  const pos = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (k.startsWith('chrome=') || (k === 'chrome' &&
          (Object.hasOwn(flags, k) || !next?.trim() || next.startsWith('--')))) {
        throw new Error('请仅指定一次 --chrome <独立无头程序绝对路径>，路径有空格时请加引号');
      }
      if (next && !next.startsWith('--')) {
        flags[k] = next;
        i++;
      } else {
        flags[k] = true;
      }
    } else {
      pos.push(a);
    }
  }
  return { pos, flags };
}

function writeConfigSecure(cfgPath, data) {
  const tmp = `${cfgPath}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  if (process.platform !== 'win32') fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, cfgPath);
}

function cmdInit(flags) {
  const homeDir = resolveHomeDir();
  fs.mkdirSync(homeDir, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') fs.chmodSync(homeDir, 0o700);
  for (const sub of ['logs', 'exports', 'backups']) {
    const d = path.join(homeDir, sub);
    fs.mkdirSync(d, { recursive: true, mode: 0o700 });
    if (process.platform !== 'win32') fs.chmodSync(d, 0o700);
  }

  const cfgPath = path.join(homeDir, 'config.json');
  if (fs.existsSync(cfgPath) && !flags.force) {
    console.error(`Config already exists at ${cfgPath}. Use --force to re-initialize.`);
    process.exit(1);
  }

  const adminKey = `wba_${randomToken(24)}`;
  const readonlyKey = `wbr_${randomToken(24)}`;
  const botKey = `wbb_${randomToken(24)}`;

  const cfg = defaultConfig({
    admin_sha256: sha256Hex(adminKey),
    readonly_sha256: sha256Hex(readonlyKey),
    bot_sha256: sha256Hex(botKey),
  });
  writeConfigSecure(cfgPath, cfg);

  const db = openDb(path.join(homeDir, 'workbench.sqlite'));
  db.close();

  console.log('=== AI Workbench Initialized ===');
  console.log(`Home: ${homeDir}`);
  console.log('Save these keys now (they will NOT be shown again; never put long-term keys in URLs):');
  console.log(`admin_key=${adminKey}`);
  console.log(`readonly_key=${readonlyKey}`);
  console.log(`bot_key=${botKey}`);
}

function cmdKeys(sub, flags) {
  const cfg = loadConfig();
  const db = openDb(cfg.db_path);
  try {
    if (sub === 'rotate') {
      const role = String(flags.role || '');
      if (!['admin', 'readonly', 'bot'].includes(role)) {
        console.error('Usage: wb keys rotate --role admin|readonly|bot');
        process.exit(1);
      }
      const prefix = role === 'admin' ? 'wba_' : role === 'readonly' ? 'wbr_' : 'wbb_';
      const newKey = `${prefix}${randomToken(24)}`;
      const rawCfg = JSON.parse(fs.readFileSync(cfg.config_path, 'utf8'));
      rawCfg.keys[`${role}_sha256`] = sha256Hex(newKey);
      writeConfigSecure(cfg.config_path, rawCfg);
      if (role === 'admin' || role === 'readonly') {
        db.prepare('DELETE FROM sessions WHERE role = ?').run(role);
      }
      console.log(`Rotated ${role}_key=${newKey}`);
      return;
    }

    if (sub === 'login-ticket') {
      const role = String(flags.role || 'admin');
      const audit = new AuditLogger(db);
      const auth = new AuthManager(db, cfg, audit);
      const res = auth.issueLoginTicket(role);
      const url = `http://127.0.0.1:${cfg.listen.port}/?key=${res.ticket}`;
      console.log(`One-time login URL (valid 5 min, single use, role=${res.role}):`);
      console.log(url);
      return;
    }

    console.error('Usage: wb keys <rotate|login-ticket> --role admin|readonly|bot');
    process.exit(1);
  } finally {
    db.close();
  }
}

function cmdImport(sub, flags) {
  const cfg = loadConfig();
  const db = openDb(cfg.db_path);
  const dryRun = Boolean(flags['dry-run']);
  try {
    const out = {};
    if (sub === 'ledger' || sub === 'all') {
      out.ledger = dryRun ? importLedger(db, cfg, { dryRun }) : runImportTarget(db, cfg, 'ledger', 'cli');
    }
    if (sub === 'questions' || sub === 'all') {
      out.questions = dryRun ? importQuestionPool(db, cfg, { dryRun }) : runImportTarget(db, cfg, 'questions', 'cli');
    }
    if (sub === 'chapters' || sub === 'all') {
      out.chapters = dryRun ? importChapters(db, cfg, { dryRun }) : runImportTarget(db, cfg, 'chapters', 'cli');
    }
    if (!Object.keys(out).length) {
      console.error('Usage: wb import <ledger|questions|chapters|all> [--dry-run]');
      process.exit(1);
    }
    console.log(JSON.stringify(out, null, 2));
  } finally {
    db.close();
  }
}

function cmdLedger(sub, flags) {
  if (sub !== 'export') {
    console.error('Usage: wb ledger export [--write-source]');
    process.exit(1);
  }
  const cfg = loadConfig();
  const db = openDb(cfg.db_path);
  try {
    const result = exportLedger(db, cfg, { writeSource: Boolean(flags['write-source']) });
    console.log(JSON.stringify(result, null, 2));
  } finally {
    db.close();
  }
}

async function cmdCheck(flags) {
  const cfg = loadConfig();
  const db = openDb(cfg.db_path);
  try {
    let rows;
    if (flags.work) {
      const r = db.prepare('SELECT * FROM works WHERE id = ?').get(String(flags.work));
      if (!r) {
        console.error(`Work not found: ${flags.work}`);
        process.exit(1);
      }
      rows = [r];
    } else {
      rows = db.prepare('SELECT * FROM works ORDER BY updated_at DESC').all();
    }
    const summary = { total: rows.length, green: 0, yellow: 0, red: 0, items: [] };
    for (const row of rows) {
      const report = await runComplianceCheck(row, cfg);
      const now = nowMs();
      db.prepare(
        'UPDATE works SET compliance_level = ?, compliance_checked_at = ?, compliance_json = ? WHERE id = ?'
      ).run(report.level, now, JSON.stringify(report.result), row.id);
      summary[report.level] += 1;
      summary.items.push({ id: row.id, platform: row.platform, title: row.title, level: report.level });
    }
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    db.close();
  }
}

async function cmdOutbox(sub, arg) {
  const cfg = loadConfig();
  const db = openDb(cfg.db_path);
  try {
    if (sub === 'list') {
      const rows = db.prepare('SELECT id, work_id, op, state, attempts, last_error, created_at FROM kb_outbox ORDER BY created_at DESC LIMIT 50').all();
      console.log(JSON.stringify(rows, null, 2));
      return;
    }
    if (sub === 'retry') {
      const audit = new AuditLogger(db);
      const kb = createKbAdapter(cfg);
      const outbox = new OutboxWorker(db, kb, audit);
      if (arg) {
        const row = db.prepare('SELECT * FROM kb_outbox WHERE id = ?').get(arg);
        if (!row) {
          console.error(`Outbox row not found: ${arg}`);
          process.exit(1);
        }
        const res = await outbox.processOne(row);
        console.log(JSON.stringify(res, null, 2));
      } else {
        const res = await outbox.flushDue();
        console.log(JSON.stringify(res, null, 2));
      }
      return;
    }
    console.error('Usage: wb outbox <list|retry [id]>');
    process.exit(1);
  } finally {
    db.close();
  }
}

async function cmdInspiration(sub, flags) {
  if (sub !== 'auto-pick') {
    console.error('Usage: wb inspiration auto-pick [--limit 2] [--dry-run] [--platforms <p1,p2>] [--plan-date YYYY-MM-DD]');
    process.exit(1);
  }
  const cfg = loadConfig();
  const db = openDb(cfg.db_path);
  try {
    const audit = new AuditLogger(db);
    const kb = createKbAdapter(cfg);
    const outbox = new OutboxWorker(db, kb, audit);
    const ctx = { cfg, db, audit, kb, outbox };
    const limit = flags.limit !== undefined ? Number(flags.limit) : 2;
    const dryRun = Boolean(flags['dry-run']);
    const platforms =
      typeof flags.platforms === 'string' && flags.platforms.trim()
        ? flags.platforms
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : null;
    const rawPlanDate = flags['plan-date'];
    const planDate =
      rawPlanDate === undefined
        ? null
        : typeof rawPlanDate === 'string'
          ? rawPlanDate.trim()
          : '';
    const result = await autoPickInspirations(ctx, {
      limit,
      dryRun,
      platforms,
      planDate,
      actorRole: 'admin',
      actorLabel: 'cli',
      traceId: ulid(),
    });
    console.log(JSON.stringify(result, null, 2));
  } finally {
    db.close();
  }
}

async function cmdWorks(sub, arg, flags) {
  const cfg = loadConfig();
  const db = openDb(cfg.db_path);
  try {
    if (sub === 'risk-review' || sub === 'prefill-check') {
      const ctx={cfg,db,audit:new AuditLogger(db)};
      const result = sub === 'prefill-check' ? await prefillCheck(ctx,arg)
        : await recordRiskReview(ctx,arg,{state:flags.state,note:flags.note,version:flags.version,
            confirmWarnings:flags['confirm-warnings']===true},{traceId:ulid(),actorRole:'admin',actorLabel:'cli'});
      console.log(JSON.stringify(result,null,2));
      if (result.draft_allowed===false) process.exitCode=1;
      return;
    }
    if (sub === 'queue') {
      const undispatchedOnly = Boolean(flags.undispatched);
      const todayStr =
        typeof flags.today === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(flags.today.trim())
          ? flags.today.trim()
          : todayShanghai();
      const q = buildProductionQueue(db, todayStr, { undispatchedOnly, cfg });
      const limit = Number.parseInt(String(flags.limit || '0'), 10);
      if (Number.isFinite(limit) && limit > 0 && q.items.length > limit) {
        q.items = q.items.slice(0, limit);
        q.returned = q.items.length;
      } else {
        q.returned = q.items.length;
      }
      console.log(JSON.stringify(q, null, 2));
      return;
    }
    if (sub === 'dispatch') {
      const workId = String(arg || flags.id || '').trim();
      const to = String(flags.to || '').trim();
      if (!workId || !to) {
        console.error('Usage: node bin/wb.mjs works dispatch <workId> --to <BotName>');
        process.exit(1);
      }
      const row = db.prepare('SELECT * FROM works WHERE id = ?').get(workId);
      if (!row) {
        console.error(JSON.stringify({ ok: false, error: 'NOT_FOUND', id: workId }));
        process.exit(1);
      }
      if (isSourceOnlyPlatform(row.platform, cfg)) {
        console.error(JSON.stringify({ ok: false, error: 'SOURCE_ONLY_PLATFORM', message: '知乎仅作选题来源，禁止向 Bot 派发知乎创作任务', id: workId, platform: row.platform }));
        process.exit(1);
      }
      if (row.status !== 'idea') {
        console.error(JSON.stringify({ ok: false, error: 'WORK_NOT_IN_IDEA', id: workId, status: row.status }));
        process.exit(1);
      }
      if (row.dispatched_at) {
        console.log(
          JSON.stringify(
            {
              ok: true,
              id: row.id,
              dispatched: true,
              already_dispatched: true,
              dispatched_at: Number(row.dispatched_at),
              dispatched_to: row.dispatched_to || null,
            },
            null,
            2
          )
        );
        return;
      }
      const now = nowMs();
      db.prepare(
        `UPDATE works
            SET dispatched_at = ?,
                dispatched_to = ?,
                version = version + 1,
                updated_at = ?
          WHERE id = ? AND status = 'idea' AND dispatched_at IS NULL`
      ).run(now, to, now, row.id);
      const audit = new AuditLogger(db);
      audit.record({
        traceId: ulid(),
        actorRole: 'bot',
        actorLabel: String(flags.by || 'chief'),
        action: 'work_dispatch',
        targetType: 'work',
        targetId: row.id,
        result: 'ok',
        detail: { to, via: 'cli' },
      });
      console.log(
        JSON.stringify(
          {
            ok: true,
            id: row.id,
            dispatched: true,
            already_dispatched: false,
            dispatched_at: now,
            dispatched_to: to,
          },
          null,
          2
        )
      );
      return;
    }
    console.error('Usage: node bin/wb.mjs works <risk-review <id> --state pass|warn|fail|unchecked --note 摘要 [--confirm-warnings] | prefill-check <id> | queue [--undispatched] [--limit N] | dispatch <workId> --to <BotName>>');
    process.exit(1);
  } finally {
    db.close();
  }
}

const AUTOSTART_HINT =
  '已保持原状。请将官方仓库首屏的同一句话发给助手，由助手按官方版本清单执行卡核验。';

function cmdInstallLaunchd() {
  const { src, dst } = resolveLaunchdPaths();
  if (!fs.existsSync(src)) {
    console.error('工作台缺少开机自启模板。' + AUTOSTART_HINT);
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  const uid = process.getuid();
  try {
    execFileSync('launchctl', ['bootout', `gui/${uid}`, dst], { stdio: 'ignore' });
  } catch {
    // ignore if not loaded
  }
  execFileSync('launchctl', ['bootstrap', `gui/${uid}`, dst], { stdio: 'inherit' });
  console.log(`Installed and started launchd agent: ${dst}`);
}

function cmdUninstallLaunchd() {
  const { dst } = resolveLaunchdPaths();
  if (!fs.existsSync(dst)) {
    console.log('未找到对应的开机自启项。' + AUTOSTART_HINT);
    return;
  }
  const uid = process.getuid();
  try {
    execFileSync('launchctl', ['bootout', `gui/${uid}`, dst], { stdio: 'ignore' });
  } catch {
    // ignore
  }
  if (fs.existsSync(dst)) fs.unlinkSync(dst);
  console.log(`Uninstalled launchd agent: ${dst}`);
}

function loadConfigSoft() {
  const homeDir = resolveHomeDir();
  const cfgPath = path.join(homeDir, 'config.json');
  try {
    return loadConfig(homeDir, { allowMissingConfig: true });
  } catch (err) {
    if (err?.code === 'CONFIG_MISSING' || err?.code === 'ENOENT') {
      return { home_dir: homeDir, cover: {} };
    }
    throw new Error(
      `工作台配置加载失败（${cfgPath}）：${err?.message || err}；已中止操作以免误用默认数据库，请修复 config.json 权限（0600）或内容后重试`
    );
  }
}

function printCoverUsage(exitCode = 1) {
  console.error(
    [
      'Usage: node bin/wb.mjs cover <subcommand> [options]',
      '',
      'Subcommands:',
      '  specs [--platform <p>]',
      '      列出全部在用平台封面规格与尺寸',
      '  list [--registry <path>]',
      '      列出当前模板注册表的风格、标签与支持情况',
      '  select --platform <p> [--variant <v>] [--tags <a,b>] [--audience <c|b>] [--date YYYY-MM-DD]',
      '         [--density <light|medium|high>] [--tier routine|flagship] [--key] [--legacy-size]',
      '         [--registry <path>] [--usage <path>]',
      '      按 90/10 默认分流与轮换策略选择封面模板（旗舰档 --tier flagship / --key 仅返回指引，绝不自动触发付费生图）',
      '  render --style <id> --platform <p> [--variant <v>] --vars <变量JSON文件路径> --out <dir|.png>',
      '         [--out-root <dir>] [--tier routine|flagship] [--key] [--legacy-size] [--chrome <path>] [--registry <path>]',
      '      离线批量排版仅用独立 chrome-headless-shell，校验 PNG 尺寸，不回退桌面浏览器。',
      '      日常登录、网页截图与交互验收优先用 ego-lite。--key 与 --tier routine 不能同传。',
      '      发行专项：node test/m115-w369-cover-cli.test.mjs --real-render（普通回归使用模拟）',
      '  record --platform <p> [--variant <v>] [--template <id>] [--tier routine|flagship] [--key]',
      '         [--date YYYY-MM-DD] [--work-id <id>] [--title <标题>] [--registry <path>] [--usage <path>]',
      '      并发安全地记录封面选用（SQLite 事务或 JSON 独占锁，支持 routine 与 flagship 统计）',
      '  stats [--platform <p>] [--days <N>] [--usage <path>]',
      '      统计常规（routine）与旗舰（flagship）使用次数及占比（90/10 仅作建议性目标，不作硬配额）',
      '  doctor [--chrome <path>] [--registry <path>] [--usage <path>]',
      '      检查跨平台无头浏览器探测、注册表与使用记录存储状态',
    ].join('\n')
  );
  process.exit(exitCode);
}

function printHeartbeatUsage(exitCode = 1) {
  console.error(
    [
      'Usage: node bin/wb.mjs heartbeat <subcommand> [options]',
      '',
      'Subcommands:',
      '  mark --slug <slug> --owner <角色> [--label <中文名>] [--task-id <id>] [--status ok|error]',
      '       [--note <说明>] [--threshold-hours <N>] [--run-id <幂等ID>] [--db <sqlite路径>]',
      '      原子写入定时任务心跳（并发安全，支持幂等与失败后恢复解除告警）',
      '  check [--slug <slug>] [--threshold-hours <N>] [--expect <slug1[:hours],slug2>] [--fail-on-alert] [--json] [--db <sqlite路径>]',
      '      检查全部或指定定时任务心跳（默认输出中文可读摘要，传 --json 输出机器可读 JSON）；下线任务可用 remove 移除或在配置标 enabled:false',
      '  list [--slug <slug>] [--threshold-hours <N>] [--json] [--db <sqlite路径>]',
      '      列出全部已登记与已上报定时任务心跳状态（默认中文摘要，--json 输出原始 JSON）',
      '  remove --slug <slug> [--db <sqlite路径>]',
      '      移除已下线定时任务的心跳记录',
    ].join('\n')
  );
  process.exit(exitCode);
}

function cmdHeartbeat(sub, flags) {
  if (!sub || sub === 'help' || flags.help) {
    printHeartbeatUsage(sub === 'help' || flags.help ? 0 : 1);
  }
  const cfg = loadConfigSoft();
  const dbPath =
    typeof flags.db === 'string' && flags.db.trim()
      ? path.resolve(flags.db.trim())
      : cfg.db_path || path.join(cfg.home_dir || resolveHomeDir(), 'workbench.sqlite');
  const db = openDb(dbPath);
  try {
    if (sub === 'mark') {
      const slug = typeof flags.slug === 'string' ? flags.slug : '';
      const owner = typeof flags.owner === 'string' ? flags.owner : '';
      const label = typeof flags.label === 'string' ? flags.label : '';
      const taskId = typeof flags['task-id'] === 'string' ? flags['task-id'] : '';
      const status = typeof flags.status === 'string' ? flags.status : 'ok';
      const note = typeof flags.note === 'string' ? flags.note : '';
      const runId = typeof flags['run-id'] === 'string' ? flags['run-id'] : '';
      const thresholdHours =
        typeof flags['threshold-hours'] === 'string' ? flags['threshold-hours'] : null;
      const nowOverride =
        typeof flags['now-ms'] === 'string' && Number.isFinite(Number(flags['now-ms']))
          ? Number(flags['now-ms'])
          : nowMs();

      const written = markHeartbeat(db, {
        slug,
        owner,
        label,
        taskId,
        status,
        note,
        thresholdHours,
        runId,
        now: nowOverride,
      });

      try {
        const audit = new AuditLogger(db);
        audit.record({
          traceId: ulid(),
          actorRole: 'bot',
          actorLabel: written.record.owner || 'cli',
          action: 'heartbeat_mark',
          targetType: 'heartbeat',
          targetId: written.record.slug,
          result: written.record.status === 'ok' ? 'ok' : 'error',
          detail: {
            via: 'cli',
            task_id: written.record.task_id,
            status: written.record.status,
            idempotent: written.idempotent,
          },
        });
      } catch {
        // 审计写入失败不阻断心跳记录
      }

      const evaluated = evaluateHeartbeats(db, cfg, {
        slugFilter: written.record.slug,
        now: nowOverride,
      });
      console.log(
        JSON.stringify(
          {
            ok: true,
            idempotent: written.idempotent,
            db_path: dbPath,
            record: written.record,
            item: evaluated.items[0] || null,
          },
          null,
          2
        )
      );
      return;
    }

    if (sub === 'check' || sub === 'list') {
      const slugFilter = typeof flags.slug === 'string' ? flags.slug : '';
      const thresholdHours =
        typeof flags['threshold-hours'] === 'string' ? flags['threshold-hours'] : null;
      const expectRaw = typeof flags.expect === 'string' ? flags.expect : '';
      const expectedTasks = expectRaw
        ? expectRaw
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : null;
      const nowOverride =
        typeof flags['now-ms'] === 'string' && Number.isFinite(Number(flags['now-ms']))
          ? Number(flags['now-ms'])
          : nowMs();

      const report = evaluateHeartbeats(db, cfg, {
        expectedTasks,
        defaultThresholdHours: thresholdHours,
        slugFilter,
        now: nowOverride,
      });
      if (flags.json) {
        console.log(JSON.stringify({ ...report, db_path: dbPath }, null, 2));
      } else {
        const lines = [
          `【定时任务心跳看门狗】${report.lamp_text}（共 ${report.counts.total} 项：正常 ${report.counts.ok} / 超时 ${report.counts.stale} / 从未上报 ${report.counts.never_reported} / 异常 ${report.counts.error}）`,
          `数据库：${dbPath}`,
        ];
        if (report.items.length === 0) {
          lines.push('  （当前暂无监控任务，可用 wb.mjs heartbeat mark 上报或在 user/workbench.json 配置 heartbeats.tasks）');
        } else {
          for (const item of report.items) {
            const badge = item.alert_level === 'green' ? '正常' : '告警';
            lines.push(`  - [${badge} · ${item.state_zh}] ${item.display_name}：${item.message_zh}`);
          }
        }
        console.log(lines.join('\n'));
      }
      if (flags['fail-on-alert'] && report.alert_count > 0) {
        process.exit(1);
      }
      return;
    }

    if (sub === 'remove') {
      const slug = typeof flags.slug === 'string' ? flags.slug : '';
      const res = removeHeartbeat(db, slug);
      console.log(JSON.stringify({ ...res, db_path: dbPath }, null, 2));
      return;
    }

    printHeartbeatUsage(1);
  } finally {
    db.close();
  }
}

function printFollowersUsage(exitCode = 1) {
  console.error(
    [
      'Usage: node bin/wb.mjs followers <subcommand> [options]',
      '',
      'Subcommands:',
      '  import --file <json路径|-> [--date YYYY-MM-DD] [--source <来源>] [--by <角色>] [--db <sqlite路径>]',
      '      从 JSON 文件（或 --stdin / --file -）批量幂等导入粉丝快照，无需在命令行传 token',
      '  record --platform <平台ID> --total <非负整数> [--new <非负整数>] [--unfollowed <非负整数>]',
      '         [--net <整数>] [--date YYYY-MM-DD] [--source <来源>] [--by <角色>] [--db <sqlite路径>]',
      '      记录单平台当日（或指定日期）粉丝快照；未提供的增量字段保持 null 绝不伪造 0',
      '  overview [--date YYYY-MM-DD] [--db <sqlite路径>]',
      '      只读回查当前工作台粉丝概览（与首页「粉丝增长」看板同源，零重复存储）',
      '  platforms',
      '      列出规则配置中支持粉丝快照的平台 ID 与中文名称',
    ].join('\n')
  );
  process.exit(exitCode);
}

function readJsonTextWithBomStrip(filePathOrDash, useStdin = false) {
  const fromStdin = useStdin || filePathOrDash === '-';
  let rawText = '';
  if (fromStdin) {
    rawText = fs.readFileSync(0, 'utf8');
  } else {
    const resolved = path.resolve(filePathOrDash);
    if (!fs.existsSync(resolved)) {
      throw new Error(`找不到粉丝快照 JSON 文件：${resolved}`);
    }
    rawText = fs.readFileSync(resolved, 'utf8');
  }
  const clean = rawText.replace(/^\uFEFF/, '').trim();
  if (!clean) {
    throw new Error('粉丝快照 JSON 内容为空');
  }
  try {
    return JSON.parse(clean);
  } catch (err) {
    throw new Error(`粉丝快照 JSON 解析失败：${err?.message || err}`);
  }
}

function cmdFollowers(sub, flags) {
  if (!sub || sub === 'help' || flags.help) {
    printFollowersUsage(sub === 'help' || flags.help ? 0 : 1);
  }
  const cfg = loadConfigSoft();
  const userDir = cfg.user_dir ?? null;
  const overrides = cfg.platforms?.overrides ?? null;

  if (sub === 'platforms') {
    const spec = getFollowerPlatformSpec({ userDir, overrides });
    console.log(
      JSON.stringify(
        {
          ok: true,
          count: spec.families.length,
          platforms: spec.families.map((f) => ({
            id: f.id,
            label: f.label || f.id,
            creator_url: f.creatorUrl || '',
          })),
        },
        null,
        2
      )
    );
    return;
  }

  const dbPath =
    typeof flags.db === 'string' && flags.db.trim()
      ? path.resolve(flags.db.trim())
      : cfg.db_path || path.join(cfg.home_dir || resolveHomeDir(), 'workbench.sqlite');
  const db = openDb(dbPath);
  try {
    if (sub === 'overview' || sub === 'show' || sub === 'list') {
      const dateStr =
        typeof flags.date === 'string' && flags.date.trim()
          ? flags.date.trim()
          : todayShanghai();
      if (!isValidDateStr(dateStr)) {
        throw new Error('snapshot_date 必须为 YYYY-MM-DD 格式');
      }
      const followers = buildFollowersOverview(db, dateStr, { userDir, overrides });
      console.log(
        JSON.stringify(
          {
            ok: true,
            date: dateStr,
            db_path: dbPath,
            followers,
          },
          null,
          2
        )
      );
      return;
    }

    if (sub === 'import' || sub === 'record') {
      const by = typeof flags.by === 'string' && flags.by.trim() ? flags.by.trim().slice(0, 48) : 'cli';
      const defaultSource =
        typeof flags.source === 'string' && flags.source.trim()
          ? flags.source.trim().slice(0, 64)
          : by === 'cli'
            ? 'cli'
            : `cli:${by}`;
      const defaultDate =
        typeof flags.date === 'string' && flags.date.trim() ? flags.date.trim() : null;
      const nowOverride =
        typeof flags['now-ms'] === 'string' && Number.isFinite(Number(flags['now-ms']))
          ? Number(flags['now-ms'])
          : nowMs();

      let payload;
      if (sub === 'import') {
        const useStdin = Boolean(flags.stdin);
        const fileArg = typeof flags.file === 'string' ? flags.file.trim() : '';
        if (!useStdin && !fileArg) {
          throw new Error('缺少必填参数 --file <json路径>（或 --stdin）');
        }
        payload = readJsonTextWithBomStrip(fileArg, useStdin);
      } else {
        const item = {
          platform: typeof flags.platform === 'string' ? flags.platform.trim() : '',
          total_followers: typeof flags.total === 'string' ? flags.total.trim() : undefined,
        };
        if (defaultDate) item.snapshot_date = defaultDate;
        if (typeof flags.new === 'string') item.new_followers = flags.new.trim();
        if (typeof flags.unfollowed === 'string') item.unfollowed = flags.unfollowed.trim();
        if (typeof flags.net === 'string') item.net_change = flags.net.trim();
        payload = { items: [item] };
      }

      const result = upsertFollowerSnapshots(db, payload, {
        defaultDate,
        defaultSource,
        now: nowOverride,
        userDir,
        overrides,
      });

      try {
        const audit = new AuditLogger(db);
        audit.record({
          traceId: ulid(),
          actorRole: 'bot',
          actorLabel: by,
          action: 'metrics_followers',
          targetType: 'metrics',
          targetId: result.items.map((n) => n.platform).join(',').slice(0, 64),
          result: 'ok',
          detail: { upserted: result.upserted, via: 'cli' },
        });
      } catch {
        // 审计写入失败不阻断粉丝快照导入
      }

      console.log(
        JSON.stringify(
          {
            ok: true,
            upserted: result.upserted,
            snapshot_date_default: result.snapshot_date_default,
            db_path: dbPath,
            followers: result.followers,
          },
          null,
          2
        )
      );
      return;
    }

    printFollowersUsage(1);
  } finally {
    db.close();
  }
}

function cmdCover(sub, flags) {
  if (!sub || sub === 'help' || flags.help) {
    printCoverUsage(sub === 'help' || flags.help ? 0 : 1);
  }
  const cfg = loadConfigSoft();
  const specsConfig = loadCoverSpecs({ userDir: cfg.user_dir || null });
  const registryPath = resolveRegistryPath(cfg, typeof flags.registry === 'string' ? flags.registry : '');
  const usagePath = resolveUsagePath(cfg, typeof flags.usage === 'string' ? flags.usage : '', cfg.home_dir);

  if (sub === 'specs') {
    const items = listCoverSpecs(specsConfig, {
      platform: typeof flags.platform === 'string' ? flags.platform : '',
    });
    console.log(JSON.stringify({ ok: true, count: items.length, specs: items }, null, 2));
    return;
  }

  if (sub === 'doctor') {
    const chrome = detectChromeBinary({
      explicitPath: typeof flags.chrome === 'string' ? flags.chrome : cfg?.cover?.chromePath || '',
    });
    if (!chrome.found) process.exitCode = 1;
    const registryExists = fs.existsSync(registryPath);
    let styleCount = 0;
    let registryError = null;
    if (registryExists) {
      try {
        styleCount = (loadCoverRegistry(registryPath).styles || []).length;
      } catch (err) {
        registryError = err.message;
      }
    }
    const usageExists = fs.existsSync(usagePath);
    console.log(
      JSON.stringify(
        {
          ok: chrome.found && registryExists && !registryError,
          platform: process.platform,
          chrome,
          registry: {
            path: registryPath,
            exists: registryExists,
            style_count: styleCount,
            error: registryError,
          },
          usage: {
            path: usagePath,
            exists: usageExists,
          },
          output_root: cfg?.cover?.outputRoot || null,
          specs_count: listCoverSpecs(specsConfig).length,
        },
        null,
        2
      )
    );
    return;
  }

  if (sub === 'list') {
    const registry = loadCoverRegistry(registryPath);
    const styles = (registry.styles || []).map((s) => ({
      id: s.id,
      name: s.name,
      status: s.status,
      mood: s.mood,
      mood_label: s.moodLabel || s.mood,
      density: s.density || 'medium',
      role: s.role || '',
      topic_tags: s.topicTags || [],
      native_platforms: Object.entries(s.platforms || {}).map(([k, v]) => ({
        key: k,
        width: v.width,
        height: v.height,
        template: v.template,
      })),
    }));
    console.log(
      JSON.stringify(
        {
          ok: true,
          registry_path: registryPath,
          version: registry.version || '1.0.0',
          starter: Boolean(registry.starter),
          style_count: styles.length,
          styles,
        },
        null,
        2
      )
    );
    return;
  }

  if (sub === 'select') {
    const registry = loadCoverRegistry(registryPath);
    const usage = loadCoverUsage(usagePath);
    const res = selectCoverTemplate({
      registry,
      usage,
      specsConfig,
      platform: typeof flags.platform === 'string' ? flags.platform : '',
      variant: typeof flags.variant === 'string' ? flags.variant : '',
      tags: typeof flags.tags === 'string' ? flags.tags : '',
      audience: typeof flags.audience === 'string' ? flags.audience : '',
      date: typeof flags.date === 'string' ? flags.date : todayDateStr(),
      density: typeof flags.density === 'string' ? flags.density : '',
      tier: typeof flags.tier === 'string' ? flags.tier : '',
      isKey: Boolean(flags.key),
      legacySize: Boolean(flags['legacy-size']),
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (sub === 'render') {
    const registry = loadCoverRegistry(registryPath);
    const explicitChrome = typeof flags.chrome === 'string' ? flags.chrome : cfg?.cover?.chromePath || '';
    const isFlagship =
      Boolean(flags.key) ||
      ['flagship', 'key', 'hero', 'custom', '旗舰', '重点', '重点稿'].includes(
        String(flags.tier || '').trim().toLowerCase()
      );
    const chromeBin = isFlagship ? '' : requireChromeBinary({ explicitPath: explicitChrome }).path;
    const allowedOutputRoot =
      typeof flags['out-root'] === 'string'
        ? flags['out-root']
        : flags['no-out-root']
          ? ''
          : cfg?.cover?.outputRoot || '';
    const res = renderCover({
      registry,
      specsConfig,
      chromeBin,
      styleId: typeof flags.style === 'string' ? flags.style : '',
      platform: typeof flags.platform === 'string' ? flags.platform : '',
      variant: typeof flags.variant === 'string' ? flags.variant : '',
      varsPath: typeof flags.vars === 'string' ? flags.vars : '',
      outTarget: typeof flags.out === 'string' ? flags.out : '',
      allowedOutputRoot,
      legacySize: Boolean(flags['legacy-size']),
      tier: typeof flags.tier === 'string' ? flags.tier : '',
      isKey: Boolean(flags.key),
    });
    for (const w of res.warnings || []) {
      console.error(`[字数提醒][${res.style}/${res.spec_key}] ${w}`);
    }
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (sub === 'record') {
    const registry = loadCoverRegistry(registryPath);
    const res = recordCoverUsage({
      registry,
      usagePath,
      specsConfig,
      platform: typeof flags.platform === 'string' ? flags.platform : '',
      variant: typeof flags.variant === 'string' ? flags.variant : '',
      templateId: typeof flags.template === 'string' ? flags.template : '',
      tier: typeof flags.tier === 'string' ? flags.tier : '',
      isKey: Boolean(flags.key),
      date: typeof flags.date === 'string' ? flags.date : todayDateStr(),
      workId: typeof flags['work-id'] === 'string' ? flags['work-id'] : '',
      title: typeof flags.title === 'string' ? flags.title : '',
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (sub === 'stats') {
    const days = flags.days !== undefined ? Number.parseInt(String(flags.days), 10) : 0;
    const res = getCoverStats({
      usagePath,
      specsConfig,
      platform: typeof flags.platform === 'string' ? flags.platform : '',
      windowDays: Number.isFinite(days) && days > 0 ? days : 0,
      asOfDate: typeof flags.date === 'string' ? flags.date : '',
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  printCoverUsage(1);
}

function printWechatUsage(exitCode = 1) {
  console.error(
    [
      'Usage: node bin/wb.mjs wechat <check|source|preflight> [options]',
      '',
      'Subcommands:',
      '  check --html <path> --cover <path> [--slot headline|sub] [--title <str>] [--digest <str>] [--source-md <md>] [--images <a,b>] [--stage pre-push|final-html] [--allow-body-h1] [--allow-mp-internal-link] [--fail-on-warn] [--json]',
      '  source <verify|register> --file <sources.json> --html <path> [--source-md <md>] [--slot headline|sub] [--title <str>] [--work <workId>] [--strict-facts] [--json]',
      '  preflight (--html <path> --cover <path> --sources <sources.json> --title <str> [--source-md <md>] [--slot headline|sub] [--digest <str>] [--images <a,b>] | --multi-json <bundle.json>) [--strict-facts] [--fail-on-warn] [--json]',
    ].join('\n')
  );
  process.exit(exitCode);
}

function parseCsvPaths(raw) {
  if (!raw || typeof raw !== 'string') return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((p) => path.resolve(p));
}

function cmdWechat(sub, arg, flags) {
  if (!sub || sub === 'help' || flags.help) {
    printWechatUsage(sub === 'help' || flags.help ? 0 : 1);
  }
  const userDir = process.env.WB_USER_DIR || '';
  const failOnWarn = Boolean(flags['fail-on-warn']);
  const strictFacts = Boolean(flags['strict-facts']);

  if (sub === 'check') {
    const htmlPath = typeof flags.html === 'string' && flags.html.trim() ? path.resolve(flags.html.trim()) : '';
    const coverPath = typeof flags.cover === 'string' && flags.cover.trim() ? path.resolve(flags.cover.trim()) : '';
    if (!htmlPath || !fs.existsSync(htmlPath)) {
      console.error(JSON.stringify({ ok: false, error: 'MISSING_HTML', message: '缺少可读的 --html 文件路径' }));
      process.exit(2);
    }
    if (!coverPath || !fs.existsSync(coverPath)) {
      console.error(JSON.stringify({ ok: false, error: 'MISSING_COVER', message: '缺少可读的 --cover 文件路径' }));
      process.exit(2);
    }
    const sourceMdPath =
      typeof flags['source-md'] === 'string' && flags['source-md'].trim() ? path.resolve(flags['source-md'].trim()) : '';
    if (sourceMdPath && !fs.existsSync(sourceMdPath)) {
      console.error(JSON.stringify({ ok: false, error: 'MISSING_SOURCE_MD', message: '指定的 --source-md 文件不存在' }));
      process.exit(2);
    }
    const res = checkWechatArticle({
      htmlPath,
      coverPath,
      slot: typeof flags.slot === 'string' ? flags.slot : 'headline',
      title: typeof flags.title === 'string' ? flags.title : '',
      digest: typeof flags.digest === 'string' ? flags.digest : '',
      sourceMdPath,
      images: parseCsvPaths(flags.images),
      stage: typeof flags.stage === 'string' ? flags.stage : 'pre-push',
      allowBodyH1: Boolean(flags['allow-body-h1']),
      allowMpInternalLink: Boolean(flags['allow-mp-internal-link']),
      userDir,
    });
    console.log(JSON.stringify(res, null, 2));
    if (!res.ok || (failOnWarn && res.warn_count > 0)) process.exit(1);
    return;
  }

  if (sub === 'source') {
    const action = arg === 'register' ? 'register' : arg === 'verify' ? 'verify' : '';
    if (!action) printWechatUsage(2);
    const filePath = typeof flags.file === 'string' && flags.file.trim() ? path.resolve(flags.file.trim()) : '';
    const htmlPath = typeof flags.html === 'string' && flags.html.trim() ? path.resolve(flags.html.trim()) : '';
    if (!filePath || !fs.existsSync(filePath) || !htmlPath || !fs.existsSync(htmlPath)) {
      console.error(JSON.stringify({ ok: false, error: 'MISSING_FILES', message: '必须提供可读的 --file 与 --html 文件路径' }));
      process.exit(2);
    }
    const sourceMdPath =
      typeof flags['source-md'] === 'string' && flags['source-md'].trim() ? path.resolve(flags['source-md'].trim()) : '';
    if (sourceMdPath && !fs.existsSync(sourceMdPath)) {
      console.error(JSON.stringify({ ok: false, error: 'MISSING_SOURCE_MD', message: '指定的 --source-md 文件不存在' }));
      process.exit(2);
    }
    let record;
    try {
      record = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
      console.log(JSON.stringify({ ok: false, findings: [{ code: 'SRC_SCHEMA_INVALID', severity: 'fail', detail: '来源登记文件不是合法 JSON' }] }, null, 2));
      process.exit(1);
    }
    const htmlBytes = fs.readFileSync(htmlPath);
    const mdBytes = sourceMdPath ? fs.readFileSync(sourceMdPath) : null;
    const opts = {
      htmlBytes,
      mdBytes,
      expectedTitle: typeof flags.title === 'string' ? flags.title : null,
      expectedSlot: typeof flags.slot === 'string' ? flags.slot : null,
      strictFacts,
    };
    if (action === 'verify') {
      const check = validateSourceRegistry(record, opts);
      console.log(JSON.stringify(check, null, 2));
      if (!check.ok || (failOnWarn && check.warn_count > 0)) process.exit(1);
      return;
    }
    const workId = typeof flags.work === 'string' ? flags.work.trim() : '';
    if (!workId) {
      console.error(JSON.stringify({ ok: false, error: 'MISSING_WORK_ID', message: 'register 必须提供 --work <workId>' }));
      process.exit(2);
    }
    const dbPath =
      typeof flags.db === 'string' && flags.db.trim()
        ? path.resolve(flags.db.trim())
        : (() => {
            const cfg = loadConfigSoft();
            return cfg.db_path || path.join(cfg.home_dir || resolveHomeDir(), 'workbench.sqlite');
          })();
    const db = openDb(dbPath);
    try {
      const reg = registerWorkSource(db, workId, record, opts);
      console.log(JSON.stringify(reg, null, 2));
      if (!reg.ok || (failOnWarn && reg.check.warn_count > 0)) process.exit(1);
    } finally {
      db.close();
    }
    return;
  }

  if (sub === 'preflight') {
    const multiJsonPath =
      typeof flags['multi-json'] === 'string' && flags['multi-json'].trim() ? path.resolve(flags['multi-json'].trim()) : '';
    let items = [];
    if (multiJsonPath) {
      if (!fs.existsSync(multiJsonPath)) {
        console.error(JSON.stringify({ ok: false, error: 'MISSING_MULTI_JSON', message: '指定的 --multi-json 文件不存在' }));
        process.exit(2);
      }
      try {
        items = JSON.parse(fs.readFileSync(multiJsonPath, 'utf8'));
      } catch {
        console.error(JSON.stringify({ ok: false, error: 'INVALID_MULTI_JSON', message: '--multi-json 不是合法 JSON 数组' }));
        process.exit(2);
      }
      if (!Array.isArray(items) || items.length === 0) {
        console.error(JSON.stringify({ ok: false, error: 'INVALID_MULTI_JSON', message: '--multi-json 必须为非空数组' }));
        process.exit(2);
      }
    } else {
      const htmlPath = typeof flags.html === 'string' && flags.html.trim() ? path.resolve(flags.html.trim()) : '';
      const coverPath = typeof flags.cover === 'string' && flags.cover.trim() ? path.resolve(flags.cover.trim()) : '';
      const sourcesPath = typeof flags.sources === 'string' && flags.sources.trim() ? path.resolve(flags.sources.trim()) : '';
      const title = typeof flags.title === 'string' ? flags.title : '';
      if (!htmlPath || !coverPath || !sourcesPath || !title) {
        console.error(JSON.stringify({ ok: false, error: 'MISSING_ARGS', message: '单篇 preflight 必须提供 --html、--cover、--sources 与 --title' }));
        process.exit(2);
      }
      items = [
        {
          title,
          digest: typeof flags.digest === 'string' ? flags.digest : '',
          html: htmlPath,
          cover: coverPath,
          sources: sourcesPath,
          source_md: typeof flags['source-md'] === 'string' && flags['source-md'].trim() ? path.resolve(flags['source-md'].trim()) : '',
          slot: typeof flags.slot === 'string' ? flags.slot : 'headline',
          images: parseCsvPaths(flags.images),
        },
      ];
    }

    const normalizedItems = items.map((it, idx) => ({
      ...it,
      slot: it.slot || (idx === 0 ? 'headline' : 'sub'),
      html: it.html ? path.resolve(String(it.html)) : '',
      cover: it.cover ? path.resolve(String(it.cover)) : '',
      sources: it.sources ? path.resolve(String(it.sources)) : '',
      source_md: it.source_md ? path.resolve(String(it.source_md)) : '',
      images: Array.isArray(it.images) ? it.images.map((p) => path.resolve(String(p))) : [],
    }));

    for (const [idx, it] of normalizedItems.entries()) {
      if (!it.html || !fs.existsSync(it.html)) {
        console.error(JSON.stringify({ ok: false, error: 'MISSING_HTML', index: idx, message: `第 ${idx + 1} 篇缺少 HTML 文件` }));
        process.exit(2);
      }
      if (!it.cover || !fs.existsSync(it.cover)) {
        console.error(JSON.stringify({ ok: false, error: 'MISSING_COVER', index: idx, message: `第 ${idx + 1} 篇缺少封面文件` }));
        process.exit(2);
      }
      if (it.source_md && !fs.existsSync(it.source_md)) {
        console.error(JSON.stringify({ ok: false, error: 'MISSING_SOURCE_MD', index: idx, message: `第 ${idx + 1} 篇指定的 source_md 文件不存在` }));
        process.exit(2);
      }
    }

    const fmtRes = checkWechatMulti(normalizedItems, {
      stage: typeof flags.stage === 'string' ? flags.stage : 'pre-push',
      allowBodyH1: Boolean(flags['allow-body-h1']),
      allowMpInternalLink: Boolean(flags['allow-mp-internal-link']),
      userDir,
    });
    const sourceChecks = normalizedItems.map((it) => {
      if (!it.sources || !fs.existsSync(it.sources)) {
        return {
          ok: false,
          status_label: '来源待核验',
          fail_count: 1,
          warn_count: 0,
          findings: [{ code: 'SRC_SCHEMA_INVALID', severity: 'fail', detail: '缺少来源登记文件（.sources.json）' }],
          failures: [{ code: 'SRC_SCHEMA_INVALID', severity: 'fail', detail: '缺少来源登记文件（.sources.json）' }],
          warnings: [],
        };
      }
      let rec;
      try {
        rec = JSON.parse(fs.readFileSync(it.sources, 'utf8'));
      } catch {
        return {
          ok: false,
          status_label: '来源待核验',
          fail_count: 1,
          warn_count: 0,
          findings: [{ code: 'SRC_SCHEMA_INVALID', severity: 'fail', detail: '来源登记文件不是合法 JSON' }],
          failures: [{ code: 'SRC_SCHEMA_INVALID', severity: 'fail', detail: '来源登记文件不是合法 JSON' }],
          warnings: [],
        };
      }
      return validateSourceRegistry(rec, {
        htmlBytes: fs.readFileSync(it.html),
        mdBytes: it.source_md ? fs.readFileSync(it.source_md) : null,
        expectedTitle: it.title || null,
        expectedSlot: it.slot,
        strictFacts,
      });
    });

    const totalFail = fmtRes.fail_count + sourceChecks.reduce((s, c) => s + c.fail_count, 0);
    const totalWarn = fmtRes.warn_count + sourceChecks.reduce((s, c) => s + c.warn_count, 0);
    const out = {
      ok: totalFail === 0,
      article_count: normalizedItems.length,
      fail_count: totalFail,
      warn_count: totalWarn,
      format: fmtRes,
      sources: sourceChecks,
    };
    console.log(JSON.stringify(out, null, 2));
    if (!out.ok || (failOnWarn && totalWarn > 0)) process.exit(1);
    return;
  }

  printWechatUsage(2);
}

async function main() {
  const { pos, flags } = parseArgs(process.argv.slice(2));
  const cmd = pos[0];
  switch (cmd) {
    case 'init':
      cmdInit(flags);
      break;
    case 'keys':
      cmdKeys(pos[1], flags);
      break;
    case 'import':
      cmdImport(pos[1] || 'all', flags);
      break;
    case 'ledger':
      cmdLedger(pos[1], flags);
      break;
    case 'check':
      await cmdCheck(flags);
      break;
    case 'outbox':
      await cmdOutbox(pos[1], pos[2]);
      break;
    case 'inspiration':
      await cmdInspiration(pos[1], flags);
      break;
    case 'works':
      await cmdWorks(pos[1], pos[2], flags);
      break;
    case 'cover':
      cmdCover(pos[1], flags);
      break;
    case 'heartbeat':
      cmdHeartbeat(pos[1], flags);
      break;
    case 'followers':
      cmdFollowers(pos[1], flags);
      break;
    case 'wechat':
      cmdWechat(pos[1], pos[2], flags);
      break;
    case 'install-launchd':
      cmdInstallLaunchd();
      break;
    case 'uninstall-launchd':
      cmdUninstallLaunchd();
      break;
    default:
      console.log('Usage: node bin/wb.mjs <init|keys|import|ledger|check|outbox|inspiration|works|cover|heartbeat|followers|wechat|install-launchd|uninstall-launchd>');
      process.exit(cmd ? 1 : 0);
  }
}

main().catch((err) => {
  if (err && typeof err === 'object' && err.code) {
    console.error(`[${err.code}] ${err.message || ''}`.trim());
  } else {
    console.error(err?.message || err);
  }
  process.exit(1);
});
