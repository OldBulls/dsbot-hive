#!/usr/bin/env node
/**
 * 工作台增量升级（只覆盖通用层，业务层与数据一行不动）
 *
 * 用法：
 *   node scripts/upgrade-workbench.mjs --target <学员工作台目录> --package <新版发布目录> [--dry-run]
 *   其它：--backup-dir <目录>  备份落地位置（默认 ~/.dsbot-hive/backups）
 *         --assume-pristine   已禁用，不能绕过保护
 *         --skip-selftest     只升级不自检（不推荐，仅排障用）
 *         --json              额外输出一份机器可读的计划/结果
 *
 * 规则来源：references/08-incremental-upgrade.md 第八点五节（P5.5）。顺序不可变：
 * 备份 → 指纹判定 → 数据库迁移 → 自检（失败自动回滚）→ 写 state.json。
 *
 * 红线：不删除任何用户文件；所有「移走」都落到 .upgrade/removed/；用户自己新增的文件永不触碰。
 */
import crypto from 'node:crypto';
import {checkRenderChain,testEnv as isolatedTestEnv} from './lib/render-policy.mjs';
import { copyTree, writeBackupManifest, verifyBackup, BACKUP_MANIFEST } from './lib/copy-tree.mjs';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DEFAULT_BACKUP_ROOT = path.join(os.homedir(), '.dsbot-hive', 'backups');
const MANIFEST_NAME = 'core-manifest.json';
const UPGRADE_DIR = '.upgrade';
const INSTALLED_REL = path.join('.workbench', 'installed.json');

function parseArgs(argv) {
  const opts = { target: '', packageDir: '', dryRun: false, backupDir: '', assumePristine: false, skipSelftest: false, json: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--target') opts.target = argv[++i] || '';
    else if (arg === '--package') opts.packageDir = argv[++i] || '';
    else if (arg === '--dry-run') opts.dryRun = true;
    else if (arg === '--backup-dir') opts.backupDir = argv[++i] || '';
    else if (arg === '--assume-pristine') opts.assumePristine = true;
    else if (arg === '--skip-selftest') opts.skipSelftest = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else throw new Error(`未知参数：${arg}`);
  }
  return opts;
}

function usage() {
  return [
    '工作台增量升级（只覆盖通用层）',
    '',
    '用法：',
    '  node scripts/update.mjs flow --json',
    '先只读预演。确认目标、变更和备份后，按返回的 afterApproval 参数执行。不得跳过自测。',
    '可按需指定 --target <工作台目录> 或 --backup-dir <备份目录>。',
  ].join('\n');
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function pad(n, width = 2) {
  return String(n).padStart(width, '0');
}

export function timestamp(d = new Date()) {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function assertSafeRelative(rel) {
  if (typeof rel !== 'string' || rel === '') throw new Error('清单里有空路径');
  if (path.isAbsolute(rel) || rel.includes('..') || rel.includes('\0')) {
    throw new Error(`清单路径不合法（不允许绝对路径或 ..）：${rel}`);
  }
  return rel.replace(/\\/g, '/');
}

export function loadManifest(dir, { required = true } = {}) {
  const file = path.join(dir, MANIFEST_NAME);
  if (!fs.existsSync(file)) {
    if (required) throw new Error(`缺少 ${MANIFEST_NAME}：${file}（发布目录需先跑 build-manifest.mjs）`);
    return null;
  }
  const raw = readJson(file);
  if (!raw || typeof raw !== 'object') throw new Error(`${MANIFEST_NAME} 不是对象`);
  if (raw.schema !== 1) throw new Error(`${MANIFEST_NAME} 的 schema 必须是 1，实际 ${raw.schema}`);
  if (typeof raw.version !== 'string' || !raw.version) throw new Error(`${MANIFEST_NAME} 缺少 version`);
  if (!Array.isArray(raw.files)) throw new Error(`${MANIFEST_NAME} 缺少 files 数组`);
  const seen = new Set();
  const files = raw.files.map((entry) => {
    const rel = assertSafeRelative(entry?.path);
    if (seen.has(rel)) throw new Error(`清单里有重复路径：${rel}`);
    seen.add(rel);
    if (!/^[a-f0-9]{64}$/.test(String(entry.sha256 || ''))) throw new Error(`清单里 ${rel} 的 sha256 不合法`);
    return { path: rel, sha256: String(entry.sha256), bytes: Number(entry.bytes) || 0 };
  });
  return { schema: 1, version: raw.version, generatedAt: raw.generatedAt || '', template: raw.template || '', files };
}

export function computePlan({ target, pkgManifest, prevManifest, assumePristine = false }) {
  const prevMap = new Map((prevManifest?.files || []).map((f) => [f.path, f.sha256]));
  const newMap = new Map(pkgManifest.files.map((f) => [f.path, f]));
  const plan = { overwrite: [], add: [], conflict: [], same: [], remove: [], untouched: 0 };

  for (const [rel, entry] of newMap) {
    const abs = path.join(target, rel);
    if (!fs.existsSync(abs)) {
      plan.add.push({ path: rel, sha256: entry.sha256 });
      continue;
    }
    const localHash = sha256File(abs);
    if (localHash === entry.sha256) {
      plan.same.push({ path: rel });
      continue;
    }
    const prevHash = prevMap.get(rel);
    if (prevHash && prevHash === localHash) {
      plan.overwrite.push({ path: rel, sha256: entry.sha256 });
    } else {
      plan.conflict.push({ path: rel, sha256: entry.sha256, reason: prevHash ? '本地文件被改过' : '上一版清单里没有这个文件' });
    }
  }

  if (prevManifest) {
    for (const [rel] of prevMap) {
      if (!newMap.has(rel) && fs.existsSync(path.join(target, rel))) {
        if (sha256File(path.join(target, rel)) === prevMap.get(rel)) plan.remove.push({ path: rel });
        else plan.conflict.push({path:rel,retired:true,reason:'已修改的退役文件，保留本地'});
      }
    }
  }

  return plan;
}

function mkdirp(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyFilePreserve(src, dest) {
  mkdirp(path.dirname(dest));
  fs.copyFileSync(src, dest);
}

function moveFile(src, dest) {
  mkdirp(path.dirname(dest));
  try {
    fs.renameSync(src, dest);
  } catch (err) {
    // 跨盘/占用时退化为复制后删除（仍不是 rm -rf，只删这一个文件）
    if (err && (err.code === 'EXDEV' || err.code === 'EPERM' || err.code === 'EBUSY')) {
      fs.copyFileSync(src, dest);
      fs.unlinkSync(src);
      return;
    }
    throw err;
  }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

function httpGet(port, urlPath, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, method: 'GET', headers: { Host: `127.0.0.1:${port}` } }, (res) => {
      res.resume();
      resolve({ status: res.statusCode });
    });
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolve({ status: 0 });
    });
    req.on('error', () => resolve({ status: 0 }));
    req.end();
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runCommand(cmd, args, { cwd, timeoutMs = 180000, env = null, baseEnv = process.env } = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...baseEnv, CI: '1', ...(env || {}) },
    });
    let out = '';
    let errOut = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
    }, timeoutMs);
    child.stdout.on('data', (c) => (out += c.toString('utf8')));
    child.stderr.on('data', (c) => (errOut += c.toString('utf8')));
    child.once('error', (err) => {
      clearTimeout(timer);
      resolve({ code: -1, out, err: String(err?.message || err) });
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      resolve({ code: code === null ? -1 : code, out, err: errOut });
    });
  });
}

export function resolveDbPath(target) {
  if (process.env.WORKBENCH_DB_PATH && fs.existsSync(process.env.WORKBENCH_DB_PATH)) return process.env.WORKBENCH_DB_PATH;
  const candidates = [
    path.join(target, 'workbench.sqlite'),
    path.join(target, 'data', 'workbench.sqlite'),
    path.join(target, 'data', 'app.sqlite'),
  ];
  for (const p of candidates) if (fs.existsSync(p)) return p;
  return null;
}

async function runMigrations(target) {
  const dbModule = path.join(target, 'src', 'db.mjs');
  if (!fs.existsSync(dbModule)) return { ok: true, skipped: '目标项目没有 src/db.mjs，跳过迁移' };

  let dbPath = resolveDbPath(target);
  if (!dbPath) {
    // 尝试用目标自己的 config.mjs 解析数据库位置（shell 与实例都支持）
    const configModule = path.join(target, 'src', 'config.mjs');
    if (fs.existsSync(configModule)) {
      try {
        const mod = await import(pathToFileURL(configModule).href);
        if (typeof mod.loadConfig === 'function') {
          const cfg = mod.loadConfig();
          if (cfg && cfg.db_path) dbPath = String(cfg.db_path);
        }
      } catch (err) {
        return { ok: true, skipped: `无法解析数据库位置，跳过迁移：${String(err?.message || err).slice(0, 120)}` };
      }
    }
  }
  if (!dbPath) return { ok: true, skipped: '未找到数据库文件，跳过迁移（首次启动会自动建库）' };

  try {
    const mod = await import(pathToFileURL(dbModule).href);
    if (typeof mod.openDb !== 'function') return { ok: true, skipped: 'src/db.mjs 没有导出 openDb，跳过迁移' };
    const db = mod.openDb(dbPath);
    try {
      db.exec('PRAGMA foreign_keys=ON;');
    } finally {
      db.close();
    }
    return { ok: true, dbPath };
  } catch (err) {
    return { ok: false, error: `数据库迁移失败：${String(err?.message || err).slice(0, 300)}` };
  }
}

export async function runSelfTest(target, { conflictPaths = [], isolatedHome='' } = {}) {
  checkRenderChain(target);
  const home = isolatedHome || fs.mkdtempSync(path.join(os.tmpdir(), 'wb-selftest-home-'));
  try {
    return await runIsolatedChecks(target, conflictPaths, isolatedTestEnv(home,process.env,target));
  } finally {
    if (!isolatedHome) fs.rmSync(home, {recursive:true, force:true});
  }
}

async function runIsolatedChecks(target, conflictPaths, baseEnv) {
  const report = { tests: null, server: null };
  const normalizedConflicts = Array.isArray(conflictPaths)
    ? conflictPaths.map((p) => String(p || '').replace(/\\/g, '/').trim()).filter(Boolean)
    : [];

  const testDir = path.join(target, 'test');
  if (fs.existsSync(testDir)) {
    // Node 22 / 24 不认 `node --test <目录>` 这种写法（会报 MODULE_NOT_FOUND），
    // 只有较新的 Node 才支持。这里显式列出测试文件，保证 Node >= 22.19 都能跑。
    const testFiles = fs
      .readdirSync(testDir)
      .filter((name) => name.endsWith('.test.mjs'))
      .sort();
    if (testFiles.length > 0) {
      // P1-2：注入临时空 WB_USER_DIR 隔离学员真实 user/workbench.json，防止污染单测环境致必现回滚；
      // P2：当存在本地改动跳过覆盖的文件时，通过 WB_UPGRADE_CONFLICT_PATHS 豁免对应路径的静态文案断言。
      const isolatedUserDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-selftest-user-'));
      try {
        const testEnv = {
          WB_USER_DIR: isolatedUserDir,
          ...(normalizedConflicts.length > 0
            ? { WB_UPGRADE_CONFLICT_PATHS: JSON.stringify(normalizedConflicts) }
            : {}),
        };
        const res = await runCommand(
          process.execPath,
          ['--test', '--test-concurrency=1', ...testFiles.map((name) => path.join('test', name))],
          { cwd: target, env: testEnv, baseEnv }
        );
        report.tests = {
          ok: res.code === 0,
          code: res.code,
          isolatedUserDir: true,
          conflictExemptPaths: normalizedConflicts,
          tail: (res.out + res.err).split('\n').slice(-6).join('\n'),
        };
        if (!report.tests.ok) return { ok: false, report, error: '目标项目单测未通过' };
      } finally {
        try {
          fs.rmSync(isolatedUserDir, { recursive: true, force: true });
        } catch {
          // ignore cleanup failure
        }
      }
    }
  }

  const serverEntry = path.join(target, 'src', 'server.mjs');
  if (fs.existsSync(serverEntry)) {
    const port = await freePort();
    const child = spawn(process.execPath, ['src/server.mjs'], {
      cwd: target,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...baseEnv,
        PORT: String(port),
        WB_TEST_PORT: String(port),
        WB_ALLOW_DEFAULT_CONFIG: '1',
        WB_HOME: target,
        WORKBENCH_HOME: target,
        HOST: '127.0.0.1',
      },
    });
    let stderr = '';
    child.stderr.on('data', (c) => (stderr += c.toString('utf8')));
    let up = false;
    for (let i = 0; i < 40; i += 1) {
      const res = await httpGet(port, '/api/health');
      if (res.status === 200) {
        up = true;
        break;
      }
      if (child.exitCode !== null) break;
      await sleep(250);
    }
    let homeStatus = 0;
    let healthStatus = 0;
    if (up) {
      homeStatus = (await httpGet(port, '/')).status;
      healthStatus = (await httpGet(port, '/api/health')).status;
    }
    child.kill('SIGTERM');
    await sleep(200);
    if (child.exitCode === null) child.kill('SIGKILL');
    report.server = { ok: up && homeStatus === 200 && healthStatus === 200, homeStatus, healthStatus, stderr: stderr.slice(0, 300) };
    if (!report.server.ok) return { ok: false, report, error: `冒烟失败（首页 ${homeStatus} / 健康检查 ${healthStatus}）` };
  }

  return { ok: true, report };
}

function backupTarget({ target, oldVersion, backupRoot }) {
  mkdirp(backupRoot);
  if (fs.existsSync(path.join(target, BACKUP_MANIFEST))) {
    const e = new Error('源树已有 .hive-backup-tree.json，拒绝覆盖'); e.code = 'BACKUP_MANIFEST_COLLISION'; throw e;
  }
  const dirName = `workbench-${oldVersion || 'unknown'}-${timestamp()}`;
  const dest = path.join(backupRoot, dirName);
  const info = copyTree(target, dest, { links: 'verbatim' });
  writeBackupManifest(dest, info);
  return dest;
}

export function rollback({ target, backupDir, addedFiles }) {
  const stamp = timestamp();
  const aside = path.join(target, UPGRADE_DIR, `rollback-${stamp}`);
  let ok = true;
  let warning = null;
  try {
    verifyBackup(backupDir);
  } catch (e) {
    // 旧备份没有 .hive-backup-tree.json：只能重扫留证并明确警告，不能拒绝兼容回滚。
    if (e && e.code === 'BACKUP_TREE_MISSING') warning = 'BACKUP_TREE_MISSING';
    else return { ok: false, aside, reason: (e && (e.code || e.message)) || 'BACKUP_INTEGRITY' };
  }
  try {
    copyTree(backupDir, target, { links: 'verbatim', exclude: [BACKUP_MANIFEST] });
    if (fs.existsSync(path.join(target, BACKUP_MANIFEST))) ok = false;
  } catch {
    ok = false;
  }
  for (const rel of addedFiles) {
    const abs = path.join(target, rel);
    if (!fs.existsSync(abs)) continue;
    const backupCopy = path.join(backupDir, rel);
    if (fs.existsSync(backupCopy)) continue; // 备份里本来就有，说明不是本次新增
    try {
      moveFile(abs, path.join(aside, rel));
    } catch {
      ok = false;
    }
  }
  return { ok, aside, ...(warning ? { warning } : {}) };
}

function readVersion(target) {
  // 2.0 优先读取唯一版本基准 .workbench/installed.json（P1-16）
  const installedPath = path.join(target, INSTALLED_REL);
  try {
    if (fs.existsSync(installedPath)) {
      const inst = readJson(installedPath);
      if (inst && inst.workbenchVersion) {
        return { version: String(inst.workbenchVersion), source: '.workbench/installed.json' };
      }
    }
  } catch {
    // ignore
  }
  const statePath = path.join(target, 'state.json');
  try {
    const st = readJson(statePath);
    if (st && st.workbenchVersion) return { version: String(st.workbenchVersion), source: 'state.json' };
  } catch {
    // ignore
  }
  try {
    const m = loadManifest(target, { required: false });
    if (m) return { version: m.version, source: MANIFEST_NAME };
  } catch {
    // ignore
  }
  return { version: 'unknown', source: '未找到' };
}

function archiveLegacyRootState(target) {
  const legacyPath = path.join(target, 'state.json');
  if (!fs.existsSync(legacyPath)) return null;
  let destName = 'state.json.1x-bak';
  let destPath = path.join(target, destName);
  if (fs.existsSync(destPath)) {
    destName = `state.json.1x-bak-${timestamp()}`;
    destPath = path.join(target, destName);
  }
  moveFile(legacyPath, destPath);
  return destName;
}

function writeState(target, { version, previousVersion }) {
  const installedPath = path.join(target, INSTALLED_REL);
  const nowIso = new Date().toISOString();

  // 2.0+：当 .workbench/installed.json 存在时，只读写 installed.json，并归档残留 state.json.1x-bak（§7.5 P1-16）
  if (fs.existsSync(installedPath)) {
    let current = {};
    try {
      current = readJson(installedPath) || {};
    } catch {
      current = {};
    }
    const manifestPath = path.join(target, MANIFEST_NAME);
    const coreManifestSha256 = fs.existsSync(manifestPath) ? sha256File(manifestPath) : current?.components?.core?.coreManifestSha256 || null;
    const prevHistory = Array.isArray(current.history) ? current.history : [];
    const next = {
      ...current,
      schema: Number.isInteger(current.schema) ? current.schema : 2,
      workbenchVersion: version,
      updatedAt: nowIso,
      components: {
        ...(current.components || {}),
        core: {
          ...((current.components && current.components.core) || {}),
          version,
          ...(coreManifestSha256 ? { coreManifestSha256 } : {}),
        },
      },
      history: [
        ...prevHistory,
        {
          at: nowIso,
          from: previousVersion,
          to: version,
          path: 'incremental-v2',
          result: 'ok',
          report: '.upgrade/last-report.json',
        },
      ],
    };
    mkdirp(path.dirname(installedPath));
    const tmp = `${installedPath}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', 'utf8');
    fs.renameSync(tmp, installedPath);
    const archivedLegacyState = archiveLegacyRootState(target);
    return { target: '.workbench/installed.json', installed: next, archivedLegacyState };
  }

  // 1.x 回落兼容（无 installed.json 时保持原 state.json 行为）
  const statePath = path.join(target, 'state.json');
  let current = {};
  try {
    if (fs.existsSync(statePath)) current = readJson(statePath) || {};
  } catch {
    current = {};
  }
  const next = {
    ...current,
    workbenchVersion: version,
    workbenchPreviousVersion: previousVersion,
    workbenchUpgradedAt: nowIso,
  };
  const tmp = `${statePath}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, statePath);
  return next;
}

function printRollbackCommand(backupDir, target) {
  const macLike = `cp -R "${backupDir}/." "${target}/"`;
  const winLike = `robocopy "${backupDir}" "${target}" /E /IS`;
  if (process.platform === 'win32') {
    console.log(`回滚命令（Windows）：${winLike}`);
    console.log(`回滚命令（macOS / Linux）：${macLike}`);
  } else {
    console.log(`回滚命令：${macLike}`);
  }
}

function printPlan(plan, pkgVersion) {
  console.log(`新版工作台版本：${pkgVersion}`);
  console.log('');
  console.log('升级计划：');
  console.log(`  · 覆盖（未改动）  ${plan.overwrite.length} 个`);
  console.log(`  · 跳过（改过）    ${plan.conflict.length} 个`);
  console.log(`  · 新增            ${plan.add.length} 个`);
  console.log(`  · 移走（本版删）  ${plan.remove.length} 个`);
  console.log(`  · 已是最新        ${plan.same.length} 个`);
  if (plan.conflict.length > 0) {
    console.log('');
    console.log('跳过的文件（新版会放到 .upgrade/conflicts/，你确认后自己合）：');
    for (const item of plan.conflict) console.log(`  - ${item.path}（${item.reason}）`);
  }
  if (plan.remove.length > 0) {
    console.log('');
    console.log('本版移除的文件（不会删除，移到 .upgrade/removed/）：');
    for (const item of plan.remove) console.log(`  - ${item.path}`);
  }
}

export async function upgrade(opts) {
  const target = path.resolve(opts.target);
  const packageDir = path.resolve(opts.packageDir);
  if (!fs.existsSync(target)) throw new Error(`目标目录不存在：${target}`);
  if (!fs.existsSync(packageDir)) throw new Error(`发布目录不存在：${packageDir}`);
  if (isInside(target, packageDir) || isInside(packageDir, target)) {
    throw new Error('目标目录与发布目录不能互相嵌套');
  }

  const pkgManifest = loadManifest(packageDir);
  let prevManifest = loadManifest(target, { required: false });
  const instFile=path.join(target,INSTALLED_REL);
  if (prevManifest && fs.existsSync(instFile) && readJson(instFile)?.components?.core?.coreManifestSha256 !== sha256File(path.join(target,MANIFEST_NAME))) prevManifest=null;
  const oldVersion = readVersion(target).version;
  const plan = computePlan({ target, pkgManifest, prevManifest, assumePristine: opts.assumePristine });

  console.log('=== 工作台增量升级 ===');
  console.log(`目标：${target}`);
  console.log(`发布：${packageDir}`);
  console.log(`当前版本：${oldVersion}${prevManifest ? '' : '（无上一版清单，按保守策略处理）'}`);
  console.log('');
  printPlan(plan, pkgManifest.version);

  const summary = `更新 ${plan.overwrite.length} 个、跳过 ${plan.conflict.length} 个、新增 ${plan.add.length} 个、移走 ${plan.remove.length} 个`;
  console.log('');
  console.log(`摘要：${summary}`);

  if (opts.dryRun) {
    console.log('');
    console.log('dry-run：以上只是计划，本次没有写任何文件。');
    return { ok: true, dryRun: true, plan, summary, oldVersion, newVersion: pkgManifest.version };
  }

  const backupRoot = path.resolve(opts.backupDir || DEFAULT_BACKUP_ROOT);
  const backupDir = backupTarget({ target, oldVersion, backupRoot });
  console.log('');
  console.log(`已备份到：${backupDir}`);
  printRollbackCommand(backupDir, target);

  const added = [];
  const written = [];
  const moved = [];
  const conflicts = [];
  const upgradeDir = path.join(target, UPGRADE_DIR);

  try {
    for (const item of plan.overwrite) {
      const src = path.join(packageDir, item.path);
      const dest = path.join(target, item.path);
      copyFilePreserve(src, dest);
      written.push(item.path);
    }
    for (const item of plan.add) {
      const src = path.join(packageDir, item.path);
      const dest = path.join(target, item.path);
      if (!fs.existsSync(src)) throw new Error(`发布目录缺少清单里的文件：${item.path}`);
      copyFilePreserve(src, dest);
      added.push(item.path);
    }
    for (const item of plan.conflict) {
      const src = path.join(packageDir, item.path);
      if(item.retired){ conflicts.push(item.path); continue; }
      const dest = path.join(upgradeDir, 'conflicts', item.path);
      copyFilePreserve(src, dest);
      conflicts.push(item.path);
    }
    for (const item of plan.remove) {
      const src = path.join(target, item.path);
      const dest = path.join(upgradeDir, 'removed', item.path);
      moveFile(src, dest);
      moved.push(item.path);
    }

    if(!conflicts.length) copyFilePreserve(path.join(packageDir, MANIFEST_NAME), path.join(target, MANIFEST_NAME));

    console.log('');
    console.log('已写入文件，开始数据库迁移…');
    const migration = await runMigrations(target);
    if (!migration.ok) throw new Error(migration.error);
    console.log(migration.skipped ? `迁移：跳过（${migration.skipped}）` : `迁移：完成（${migration.dbPath}）`);

    if (!opts.skipSelftest) {
      console.log('开始自检（单测 + 冒烟）…');
      if (conflicts.length > 0) {
        console.log(`检测到 ${conflicts.length} 个用户改动冲突文件，自检已注入隔离用户目录并豁免对应静态文案断言。`);
      }
      const selfTest = await runSelfTest(target, { conflictPaths: conflicts });
      if (!selfTest.ok) {
        console.log('');
        console.log(`自检失败：${selfTest.error}`);
        if (selfTest.report.tests) console.log(selfTest.report.tests.tail);
        if (selfTest.report.server && selfTest.report.server.stderr) console.log(selfTest.report.server.stderr);
        throw new Error(selfTest.error);
      }
      console.log(selfTest.report.tests ? `单测：通过（${selfTest.report.tests.ok ? '全绿' : '有失败'}）` : '单测：目标项目没有 test 目录，跳过');
      console.log(selfTest.report.server ? `冒烟：通过（首页 ${selfTest.report.server.homeStatus} / 健康检查 ${selfTest.report.server.healthStatus}）` : '冒烟：目标项目没有 src/server.mjs，跳过');
    } else {
      console.log('已按参数跳过自检。');
    }

    const state = conflicts.length ? null : writeState(target, { version: pkgManifest.version, previousVersion: oldVersion });
    const archivedLegacyState = state && typeof state === 'object' && 'archivedLegacyState' in state ? state.archivedLegacyState : null;

    const report = {
      ok: !conflicts.length, completed:false, migration,
      at: new Date().toISOString(),
      fromVersion: oldVersion,
      toVersion: pkgManifest.version,
      backupDir,
      counts: {
        overwrite: written.length,
        conflict: conflicts.length,
        add: added.length,
        remove: moved.length,
        same: plan.same.length,
      },
      conflicts,
      removed: moved,
      ...(archivedLegacyState ? { archivedLegacyState } : {}),
      state,
    };
    if(conflicts.length) fs.writeFileSync(path.join(backupDir,'conflicts-'+crypto.randomUUID()+'.json'),JSON.stringify(plan.conflict));
    mkdirp(upgradeDir);
    fs.writeFileSync(path.join(upgradeDir, 'last-report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');

    console.log('');
    console.log(`${conflicts.length?'尚有冲突':'文件步骤完成，待复验'}：${summary}`);
    if (conflicts.length > 0) {
      console.log(`跳过的文件已放到：${path.join(upgradeDir, 'conflicts')}`);
      console.log('这些是你改过的文件，需要你自己合；不合也能用，只是拿不到新版改动。');
    }
    printRollbackCommand(backupDir, target);
    return { ...report, plan, summary };
  } catch (err) {
    console.log('');
    console.log(`升级失败：${String(err?.message || err)}`);
    console.log('正在回滚到升级前的备份…');
    const rb = rollback({ target, backupDir, addedFiles: added });
    console.log(rb.ok ? `回滚成功：${target} 已恢复。` : '回滚未完全成功！请手动恢复：');
    if (!rb.ok) printRollbackCommand(backupDir, target);
    const failReport = { ok: false, error: String(err?.message || err), backupDir, rollbackOk: rb.ok, at: new Date().toISOString() };
    try {
      mkdirp(upgradeDir);
      fs.writeFileSync(path.join(upgradeDir, 'last-report.json'), JSON.stringify(failReport, null, 2) + '\n', 'utf8');
    } catch {
      // 报告写不进去不影响回滚结论
    }
    return { ...failReport, plan, summary };
  }
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const selfFile = fileURLToPath(import.meta.url);
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(selfFile);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(selfFile);
  }
})();
if (isMain) {
  const args=process.argv.slice(2).map(a=>a==='--package'?'--template-dir':a);
  if(args.includes('--help')||args.includes('-h')) console.log(usage());
  else import('./lib/upgrade-flow.mjs').then(m=>m.cli(['apply',...args]));
}
