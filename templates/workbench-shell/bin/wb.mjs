#!/usr/bin/env node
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
import { buildProductionQueue } from '../src/api/works.mjs';
import { runComplianceCheck } from '../src/rules/engine.mjs';
import { nowMs, todayShanghai } from '../src/lib/time.mjs';
import { ulid } from '../src/lib/ulid.mjs';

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

function cmdWorks(sub, arg, flags) {
  const cfg = loadConfig();
  const db = openDb(cfg.db_path);
  try {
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
    console.error('Usage: node bin/wb.mjs works <queue [--undispatched] [--limit N] | dispatch <workId> --to <BotName>>');
    process.exit(1);
  } finally {
    db.close();
  }
}

const SKILL_DIR_HINT =
  '（<技能目录> 为 ~/.agents/skills/dsbot-hive 或 DSH 插件的 profiles/<profile>/node_modules/dsbot-hive，以 preflight --stage 1 --json 的 skill.dir 为准）';

function cmdInstallLaunchd() {
  const { src, dst } = resolveLaunchdPaths();
  if (!fs.existsSync(src)) {
    console.error(
      `当前工作台目录未内置 launchd 模板文件（${src}）。\n` +
      '2.0 工作台的跨平台开机自启统一由安装器管理，请执行：\n' +
      '  node <技能目录>/scripts/install-workbench.mjs --autostart --target <工作台目录>\n' +
      SKILL_DIR_HINT
    );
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
    console.log(
      `未检测到对应的 LaunchAgent 文件（${dst}）。若通过 2.0 安装器配置自启，请执行：\n` +
      '  node <技能目录>/scripts/uninstall-workbench.mjs --target <工作台目录>\n' +
      SKILL_DIR_HINT
    );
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
      cmdWorks(pos[1], pos[2], flags);
      break;
    case 'install-launchd':
      cmdInstallLaunchd();
      break;
    case 'uninstall-launchd':
      cmdUninstallLaunchd();
      break;
    default:
      console.log('Usage: node bin/wb.mjs <init|keys|import|ledger|check|outbox|inspiration|works|install-launchd|uninstall-launchd>');
      process.exit(cmd ? 1 : 0);
  }
}

main().catch((err) => {
  console.error(err?.message || err);
  process.exit(1);
});
