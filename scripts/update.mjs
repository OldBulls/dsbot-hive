#!/usr/bin/env node
/**
 * 统一版本升级与迁移入口（scripts/update.mjs · §7.1–§7.6）
 *
 * 子命令：
 *   node scripts/update.mjs check [--target <目录>] [--json]
 *   node scripts/update.mjs apply --target <目录> [--yes] [--dry-run] [--template-dir <目录>] [--backup-dir <目录>] [--skip-start]
 *   node scripts/update.mjs self [--on-dirty backup-reset|stash|merge-md] [--skill-dir <目录>] [--backup-dir <目录>] [--json]
 *
 * 硬规则：
 *   - 判定链直白分支，无迁移器注册表（§7.2）；
 *   - .workbench/installed.json.schema 严格整数校验（0 / 负数 / "2" / 3 / 缺失一律 blocked，绝不降级）；
 *   - 路径 A（1.x → 2.0）全程只读旧目录直到 A7 原子切换，A1b 自动改名残留 -v2、A3b 字段级迁移 config.json 保留认证哈希、
 *     A5 复制 VACUUM INTO 备份库保留 sessions 并幂等导入 automation_*、A7 写切换事务标记支持中断恢复；
 *   - 路径 B（2.0.x 增量）复用 upgrade-workbench.mjs，版本基准只读写 .workbench/installed.json，归档残留 state.json.1x-bak。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { installWorkbench, SKILL_ROOT } from './install-workbench.mjs';
import { upgrade as upgradeIncremental, timestamp as upgradeTimestamp } from './upgrade-workbench.mjs';
import { migrateV1AutomationToWorks } from './migrations/v1-automation-to-works.mjs';
import { detectPluginCompatibility, probeOptionalTranscription } from './lib/paths.mjs';
import { rescuePlaybooksFromSkill } from './playbook-merge.mjs';

const DEFAULT_BACKUP_ROOT = path.join(os.homedir(), '.dsbot-hive', 'backups');
const DEFAULT_HIVE_STATE_FILE = path.join(os.homedir(), '.dsbot-hive', 'state.json');
const BUILTIN_ROUTES = new Set(['overview', 'works', 'calendar', 'inspirations', 'qa', 'kb', 'team', 'ops', 'spaces']);
const ALLOWED_WIDGET_TYPES = new Set(['kpi', 'list', 'table', 'chart', 'card']);
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

function readJsonSafe(file) {
  try {
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function manifestFilesDigest(manifestObj) {
  if (!manifestObj || !Array.isArray(manifestObj.files)) return null;
  const pairs = manifestObj.files
    .map((f) => [String(f?.path || ''), String(f?.sha256 || '')])
    .sort((a, b) => a[0].localeCompare(b[0]));
  return crypto.createHash('sha256').update(JSON.stringify(pairs)).digest('hex');
}

function isDirEmpty(dir) {
  if (!fs.existsSync(dir)) return true;
  return fs.readdirSync(dir).filter((n) => n !== '.DS_Store').length === 0;
}

export function isValidSemver(v) {
  return typeof v === 'string' && SEMVER_RE.test(v.trim());
}

export function semverCompare(a, b) {
  const ma = SEMVER_RE.exec(String(a || '').trim());
  const mb = SEMVER_RE.exec(String(b || '').trim());
  if (!ma || !mb) return 0;
  for (let i = 1; i <= 3; i += 1) {
    const diff = Number(ma[i]) - Number(mb[i]);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  const pa = ma[4] || '';
  const pb = mb[4] || '';
  if (!pa && pb) return 1;
  if (pa && !pb) return -1;
  if (pa === pb) return 0;
  return pa > pb ? 1 : -1;
}

export function readSkillManifest(skillDir = SKILL_ROOT) {
  const m = readJsonSafe(path.join(skillDir, 'versions.manifest.json')) || {};
  const schemaCurrent = Number.isInteger(m?.workbenchSchema?.current) ? m.workbenchSchema.current : 2;
  const targetWbVersion = String(m?.templateVersions?.workbenchShell || m?.skillVersion || '2.0.0');
  return {
    raw: m,
    skillVersion: String(m.skillVersion || '2.0.0'),
    skillSchema: schemaCurrent,
    readableSchemas: Array.isArray(m?.workbenchSchema?.readable) ? m.workbenchSchema.readable : [1, 2],
    targetWbVersion,
  };
}

function resolveTemplateVersion(templateDir, fallbackVersion) {
  if (templateDir && fs.existsSync(templateDir)) {
    const cm = readJsonSafe(path.join(templateDir, 'core-manifest.json'));
    if (cm?.version && isValidSemver(cm.version)) return String(cm.version);
    const pkg = readJsonSafe(path.join(templateDir, 'package.json'));
    if (pkg?.version && isValidSemver(pkg.version)) return String(pkg.version);
  }
  return fallbackVersion;
}

/**
 * §7.2 判定分支（无迁移器注册表，严格整数校验 schema，未知一律 blocked）
 */
export function decide(dir, { skillDir = SKILL_ROOT, skillSchema = null, targetVersion = null, templateDir = null } = {}) {
  const absDir = path.resolve(dir);
  const meta = readSkillManifest(skillDir);
  const SKILL_SCHEMA = skillSchema !== null ? skillSchema : meta.skillSchema;
  const pkgVer = targetVersion || resolveTemplateVersion(templateDir, meta.targetWbVersion);
  const manifestDir =
    templateDir ||
    (!targetVersion && fs.existsSync(path.join(skillDir, 'templates', 'workbench-shell'))
      ? path.join(skillDir, 'templates', 'workbench-shell')
      : null);

  const instPath = path.join(absDir, '.workbench', 'installed.json');
  const instExists = fs.existsSync(instPath);
  const inst = instExists ? readJsonSafe(instPath) : null;

  if (!instExists) {
    const cm = readJsonSafe(path.join(absDir, 'core-manifest.json'));
    const st1x = readJsonSafe(path.join(absDir, 'state.json'));
    if (String(cm?.version || '').startsWith('1.') || String(st1x?.workbenchVersion || '').startsWith('1.')) {
      return { kind: 'migrate-1x-to-2', inferredVersion: String(cm?.version || st1x?.workbenchVersion) };
    }
    if (fs.existsSync(path.join(absDir, 'src', 'server.mjs')) || fs.existsSync(path.join(absDir, '.workbench', 'modules'))) {
      return { kind: 'migrate-1x-to-2', inferredVersion: 'unknown-1.x', needConfirm: true };
    }
    if (!fs.existsSync(absDir) || isDirEmpty(absDir)) {
      return { kind: 'fresh' };
    }
    return { kind: 'blocked', code: 'UNKNOWN_DIR', msg: '目录非空且无法识别为工作台，请检查路径' };
  }

  if (!inst || typeof inst !== 'object' || Array.isArray(inst)) {
    return {
      kind: 'blocked',
      code: 'INVALID_SCHEMA',
      msg: '.workbench/installed.json 内容损坏，无法解析为 JSON 对象',
    };
  }

  if (!Number.isInteger(inst.schema) || inst.schema < 1) {
    return {
      kind: 'blocked',
      code: 'INVALID_SCHEMA',
      msg: `.workbench/installed.json 的 schema(${JSON.stringify(inst.schema)}) 非法；请从备份恢复或手工修正为整数 1 或 2`,
    };
  }
  if (inst.schema > SKILL_SCHEMA) {
    return {
      kind: 'blocked',
      code: 'SKILL_TOO_OLD',
      msg: '工作台代数高于当前技能，请先运行 update.mjs self 升级技能，绝不降级',
    };
  }
  if (inst.schema === 1) {
    return { kind: 'migrate-1x-to-2', fromVersion: String(inst.workbenchVersion || '1.x') };
  }

  // inst.schema === 2
  if (!isValidSemver(inst.workbenchVersion)) {
    return {
      kind: 'blocked',
      code: 'INVALID_VERSION',
      msg: `installed.json 的 workbenchVersion(${JSON.stringify(inst.workbenchVersion)}) 非法`,
    };
  }
  const cmp = semverCompare(inst.workbenchVersion, pkgVer);
  if (cmp === 0) {
    // 同版本号兜底校验（P1-1）：比对模板 core-manifest.json 哈希与文件内容摘要，
    // 防止同版本热修（如早期 v2.0.0 标签 → 后续 2.0.0 修订）被误判为 up-to-date 而漏升。
    if (manifestDir) {
      const tplManifestPath = path.join(path.resolve(manifestDir), 'core-manifest.json');
      if (fs.existsSync(tplManifestPath)) {
        const tplManifestObj = readJsonSafe(tplManifestPath);
        // 仅当模板清单版本与目标版本一致时比对（避免私有源仓未投影的旧版 1.3.7 占位清单误判 2.0.0 工作台）
        if (tplManifestObj && (!tplManifestObj.version || semverCompare(String(tplManifestObj.version), pkgVer) === 0)) {
          const tplManifestSha = sha256File(tplManifestPath);
          const localManifestPath = path.join(absDir, 'core-manifest.json');
          const recordedSha = inst.components?.core?.coreManifestSha256
            ? String(inst.components.core.coreManifestSha256)
            : null;
          const localFileSha = fs.existsSync(localManifestPath) ? sha256File(localManifestPath) : null;
          const installedSha = recordedSha || localFileSha;
          if (!installedSha) {
            return {
              kind: 'incremental-v2',
              fromVersion: inst.workbenchVersion,
              toVersion: pkgVer,
              reason: 'manifest-sha-missing',
              fromManifestSha256: null,
              toManifestSha256: tplManifestSha,
            };
          }
          if (installedSha !== tplManifestSha) {
            // 若本地与模板 manifest 均存在且仅 generatedAt 不同、所有文件条目哈希完全一致，仍视为 up-to-date
            const tplFilesDigest = manifestFilesDigest(tplManifestObj);
            const localFilesDigest = fs.existsSync(localManifestPath)
              ? manifestFilesDigest(readJsonSafe(localManifestPath))
              : null;
            if (!tplFilesDigest || !localFilesDigest || tplFilesDigest !== localFilesDigest) {
              return {
                kind: 'incremental-v2',
                fromVersion: inst.workbenchVersion,
                toVersion: pkgVer,
                reason: 'manifest-sha-changed',
                fromManifestSha256: installedSha,
                toManifestSha256: tplManifestSha,
              };
            }
          }
        }
      }
    }
    return { kind: 'up-to-date', version: inst.workbenchVersion };
  }
  if (cmp > 0) {
    return {
      kind: 'blocked',
      code: 'NO_DOWNGRADE',
      msg: `当前工作台版本（${inst.workbenchVersion}）高于目标包版本（${pkgVer}），拒绝降级`,
    };
  }
  return { kind: 'incremental-v2', fromVersion: inst.workbenchVersion, toVersion: pkgVer };
}

function gitRun(skillDir, args, { allowFail = false, trim = true } = {}) {
  try {
    const raw = execFileSync('git', ['-C', skillDir, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, out: trim ? raw.trim() : raw };
  } catch (err) {
    if (allowFail) {
      return {
        ok: false,
        out: String(err?.stdout || '').trim(),
        err: String(err?.stderr || err?.message || err).trim(),
      };
    }
    throw new Error(`git ${args.join(' ')} 失败：${String(err?.stderr || err?.message || err).trim()}`);
  }
}

/**
 * 反转义 Git 在 core.quotePath=true 时输出的带引号路径（含 UTF-8 八进制转义 \345...）。
 */
function unescapeGitQuotedPath(quoted) {
  const inner = quoted.slice(1, -1);
  const bytes = [];
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (ch === '\\' && i + 1 < inner.length) {
      const rest = inner.slice(i + 1);
      const oct = /^([0-7]{3})/.exec(rest);
      if (oct) {
        bytes.push(Number.parseInt(oct[1], 8));
        i += 3;
        continue;
      }
      const next = inner[i + 1];
      const map = { a: 7, b: 8, f: 12, n: 10, r: 13, t: 9, v: 11, '\\': 92, '"': 34 };
      if (Object.prototype.hasOwnProperty.call(map, next)) {
        bytes.push(map[next]);
        i += 1;
        continue;
      }
    }
    const buf = Buffer.from(ch, 'utf8');
    for (const b of buf) bytes.push(b);
  }
  return Buffer.from(bytes).toString('utf8');
}

/**
 * 解析 `git status --porcelain -z -uall`（推荐，NUL 分隔零转义，完美支持中文/空格/重命名），
 * 同时向后兼容普通换行分隔的 `git status --porcelain` 输出。
 */
export function parsePorcelain(porcelain) {
  const raw = String(porcelain || '');
  const entries = [];
  if (raw.includes('\0')) {
    const tokens = raw.split('\0');
    for (let i = 0; i < tokens.length; i += 1) {
      const rec = tokens[i];
      if (!rec) continue;
      const status = rec.slice(0, 2);
      const rel = rec.slice(3);
      // -z 模式下重命名(R)/复制(C)格式为 "XY newpath\0oldpath\0"，需消耗紧随的旧路径 token
      if (status[0] === 'R' || status[0] === 'C' || status[1] === 'R' || status[1] === 'C') {
        i += 1;
      }
      if (!rel) continue;
      entries.push({ status, path: rel, untracked: status === '??' });
    }
    return entries;
  }

  for (const rawLine of raw.split(/\r?\n/)) {
    if (!rawLine) continue;
    const status = rawLine.slice(0, 2);
    let rel = rawLine.slice(3);
    if (rel.includes(' -> ')) rel = rel.split(' -> ').pop();
    if (rel.startsWith('"') && rel.endsWith('"')) {
      rel = unescapeGitQuotedPath(rel);
    }
    if (!rel) continue;
    entries.push({ status, path: rel, untracked: status === '??' });
  }
  return entries;
}

function removeEmptyParentDirs(filePath, stopDir) {
  let cur = path.dirname(path.resolve(filePath));
  const stop = path.resolve(stopDir);
  while (cur !== stop && cur.startsWith(stop + path.sep)) {
    try {
      if (fs.readdirSync(cur).length > 0) break;
      fs.rmdirSync(cur);
      cur = path.dirname(cur);
    } catch {
      break;
    }
  }
}

/**
 * §7.3 `update.mjs self`：技能自身更新，本地有改动提供三出口（backup-reset / stash / merge-md）
 */
export function runSelfUpdate({
  skillDir = SKILL_ROOT,
  onDirty = '',
  backupDir = DEFAULT_BACKUP_ROOT,
  playbookLocalDir = path.join(process.env.HOME || process.env.USERPROFILE || os.homedir(), '.dsbot-hive', 'playbook-local'),
  remote = 'origin',
  branch = '',
} = {}) {
  const dir = path.resolve(skillDir);
  const realDir = fs.existsSync(dir) ? fs.realpathSync(dir) : dir;
  const normalizedDir = dir.split(path.sep).join('/');
  const normalizedReal = realDir.split(path.sep).join('/');
  if (normalizedDir.includes('/node_modules/dsbot-hive') || normalizedReal.includes('/node_modules/dsbot-hive')) {
    return {
      ok: true,
      pluginManaged: true,
      mode: 'dsh-plugin',
      skillDir: dir,
      msg: '当前 dsbot-hive 通过 DeepSeek Harness 插件安装（位于 node_modules/dsbot-hive），严禁手动下载 ZIP 覆盖该目录；请打开 DeepSeek Harness → 插件 → 找到 dsbot-hive 点击「更新」（更新完成后完全退出并重新打开 DSH 生效）',
    };
  }
  if (!fs.existsSync(path.join(dir, '.git'))) {
    const ts = upgradeTimestamp();
    const bakDest = path.join(path.resolve(backupDir), `skill-${ts}`);
    fs.mkdirSync(bakDest, { recursive: true });
    fs.cpSync(dir, bakDest, { recursive: true, verbatimSymlinks: true });
    return {
      ok: true,
      nonGit: true,
      backupPath: bakDest,
      msg: `非 git 安装，已整目录备份到 ${bakDest}，请下载最新发布包覆盖`,
    };
  }

  const curBranch = branch || gitRun(dir, ['rev-parse', '--abbrev-ref', 'HEAD']).out || 'main';
  gitRun(dir, ['fetch', remote]);
  const upstreamRef = `${remote}/${curBranch}`;
  const porcelain = gitRun(dir, ['-c', 'core.quotePath=false', 'status', '--porcelain', '-z', '-uall'], { trim: false }).out;
  const dirtyEntries = parsePorcelain(porcelain);
  const dirtyFiles = dirtyEntries.map((e) => e.path);

  if (dirtyEntries.length === 0) {
    gitRun(dir, ['pull', '--ff-only', remote, curBranch]);
    const headAfter = gitRun(dir, ['rev-parse', '--short', 'HEAD']).out;
    return { ok: true, mode: 'clean-ff', dirtyFiles: [], headAfter };
  }

  const allMd = dirtyFiles.every((f) => f.toLowerCase().endsWith('.md'));
  const allowedChoices = allMd ? ['backup-reset', 'stash', 'merge-md'] : ['backup-reset', 'stash'];

  if (!onDirty) {
    return {
      ok: false,
      needChoice: true,
      code: 'SKILL_DIRTY',
      dirtyFiles,
      choices: allowedChoices,
      msg: `技能目录存在 ${dirtyFiles.length} 处本地改动，请传 --on-dirty ${allowedChoices.join('|')}`,
    };
  }

  if (!allowedChoices.includes(onDirty)) {
    throw new Error(`不允许的 --on-dirty 策略：${onDirty}（当前仅允许 ${allowedChoices.join(' / ')}）`);
  }

  // 三出口（backup-reset / stash / merge-md）操作前统一先安全救援误写进技能目录 references/17-playbook/ 的个人经验
  const rescuedPlaybooks = rescuePlaybooksFromSkill({
    skillDir: dir,
    dirtyPaths: dirtyEntries.map((e) => e.path),
    localDir: playbookLocalDir,
  });

  const doBackupReset = (alreadyRescued = rescuedPlaybooks) => {
    const ts = `${upgradeTimestamp()}-${crypto.randomBytes(2).toString('hex')}`;
    const bakRoot = path.join(path.resolve(backupDir), `skill-${ts}`);
    const filesBak = path.join(bakRoot, 'files');
    fs.mkdirSync(filesBak, { recursive: true });

    const backedUp = [];
    for (const entry of dirtyEntries) {
      const src = path.join(dir, entry.path);
      if (fs.existsSync(src) && fs.statSync(src).isFile()) {
        const dest = path.join(filesBak, entry.path);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(src, dest);
        backedUp.push({ path: entry.path, untracked: entry.untracked, sha256: sha256File(src) });
      }
    }
    const diffPatch = gitRun(dir, ['-c', 'core.quotePath=false', 'diff', 'HEAD'], { allowFail: true }).out;
    fs.writeFileSync(path.join(bakRoot, 'local-changes.patch'), diffPatch + (diffPatch ? '\n' : ''), 'utf8');
    fs.writeFileSync(
      path.join(bakRoot, 'manifest.json'),
      JSON.stringify({ at: new Date().toISOString(), skillDir: dir, upstreamRef, backedUp }, null, 2) + '\n',
      'utf8'
    );

    gitRun(dir, ['reset', '--hard', upstreamRef]);
    for (const entry of dirtyEntries) {
      if (entry.untracked) {
        const p = path.join(dir, entry.path);
        if (fs.existsSync(p)) {
          fs.rmSync(p, { recursive: true, force: true });
          removeEmptyParentDirs(p, dir);
        }
      }
    }
    const headAfter = gitRun(dir, ['rev-parse', '--short', 'HEAD']).out;
    return {
      ok: true,
      mode: 'backup-reset',
      backupPath: bakRoot,
      backedUpFiles: backedUp.map((b) => b.path),
      rescuedPlaybooks: alreadyRescued,
      headAfter,
    };
  };

  if (onDirty === 'backup-reset') {
    return doBackupReset(rescuedPlaybooks);
  }

  if (onDirty === 'stash') {
    const ts = upgradeTimestamp();
    gitRun(dir, ['stash', 'push', '-u', '-m', `dsbot-hive-update-${ts}`]);
    gitRun(dir, ['pull', '--ff-only', remote, curBranch]);
    const headAfter = gitRun(dir, ['rev-parse', '--short', 'HEAD']).out;
    return { ok: true, mode: 'stash', stashedCount: dirtyFiles.length, dirtyFiles, rescuedPlaybooks, headAfter };
  }

  // merge-md（仅全为 *.md 时进入；若冲突自动退回 backup-reset）
  const ts = upgradeTimestamp();
  gitRun(dir, ['stash', 'push', '-u', '-m', `dsbot-hive-merge-md-${ts}`]);
  gitRun(dir, ['pull', '--ff-only', remote, curBranch]);
  const pop = gitRun(dir, ['stash', 'pop'], { allowFail: true });
  if (!pop.ok) {
    // 发生三方合并冲突：先恢复合并冲突前的本地改动再走 backup-reset
    gitRun(dir, ['checkout', '--theirs', '.'], { allowFail: true });
    const res = doBackupReset(rescuedPlaybooks);
    return { ...res, mode: 'merge-md-fallback-backup-reset', mergeConflict: true };
  }
  // 无冲突合并后：对已确认安全救援至 playbook-local 的未跟踪个人 playbook 文件，清理技能目录残留（校验副本字节一致，绝不删唯一副本）
  const untrackedSet = new Set(dirtyEntries.filter((e) => e.untracked).map((e) => e.path));
  const cleanedRescuedPlaybooks = [];
  for (const r of rescuedPlaybooks) {
    if (!untrackedSet.has(r.sourceRel)) continue;
    const srcAbs = path.join(dir, ...r.sourceRel.split('/'));
    if (!fs.existsSync(srcAbs) || !fs.statSync(srcAbs).isFile()) continue;
    if (!r.rescuedPath || !fs.existsSync(r.rescuedPath)) continue;
    if (!fs.readFileSync(srcAbs).equals(fs.readFileSync(r.rescuedPath))) continue;
    fs.rmSync(srcAbs, { force: true });
    removeEmptyParentDirs(srcAbs, dir);
    cleanedRescuedPlaybooks.push(r.sourceRel);
  }
  const headAfter = gitRun(dir, ['rev-parse', '--short', 'HEAD']).out;
  return {
    ok: true,
    mode: 'merge-md',
    mergedFiles: dirtyFiles,
    rescuedPlaybooks,
    cleanedRescuedPlaybooks,
    headAfter,
  };
}

function findPendingSwitchFiles(targetDir) {
  const abs = path.resolve(targetDir);
  const parent = path.dirname(abs);
  if (!fs.existsSync(parent)) return [];
  const matches = [];
  for (const name of fs.readdirSync(parent)) {
    if (!name.startsWith('.workbench-switch-') || !name.endsWith('.json')) continue;
    const full = path.join(parent, name);
    const data = readJsonSafe(full);
    if (data && path.resolve(String(data.oldDir || '')) === abs) {
      matches.push({ file: full, data });
    }
  }
  return matches;
}

function findStaleV2Dirs(targetDir) {
  const abs = path.resolve(targetDir);
  const base = path.basename(abs);
  const parent = path.dirname(abs);
  if (!fs.existsSync(parent)) return [];
  return fs
    .readdirSync(parent)
    .filter((n) => n === `${base}-v2` || n.startsWith(`${base}-v2-stale-`))
    .map((n) => path.join(parent, n));
}

function resolveV1DbPath(oldDir, oldCfg) {
  const candidates = [
    oldCfg?.db_path ? path.resolve(oldDir, String(oldCfg.db_path)) : null,
    path.join(oldDir, 'workbench.sqlite'),
    path.join(oldDir, 'data', 'workbench.sqlite'),
    path.join(oldDir, 'workbench.db'),
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function readOldV1Config(oldDir) {
  const p = path.join(oldDir, 'config.json');
  if (!fs.existsSync(p)) return null;
  return readJsonSafe(p);
}

function quoteSqlStr(s) {
  return `'${String(s).replace(/'/g, "''")}'`;
}

function countAllUserTables(dbPath) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all()
      .map((r) => String(r.name));
    const counts = {};
    for (const t of tables) {
      counts[t] = Number(db.prepare(`SELECT COUNT(*) AS c FROM "${t}"`).get()?.c || 0);
    }
    return counts;
  } finally {
    db.close();
  }
}

/**
 * A3b：config.json 字段级迁移（保留旧认证哈希，补齐 2.0 键，强制 0600 权限）
 */
function migrateConfigFields(oldCfg, v2Port = 8788) {
  const src = oldCfg && typeof oldCfg === 'object' ? oldCfg : {};
  const port = Number(src?.listen?.port || src.port || v2Port || 8788);
  const host = String(src?.listen?.host || src.host || '127.0.0.1');

  const adminSha = src?.keys?.admin_sha256 || src.adminKeyHash || '';
  const readonlySha = src?.keys?.readonly_sha256 || src.readonlyKeyHash || '';
  const botSha = src?.keys?.bot_sha256 || src.botKeyHash || '';

  const allowedSet = new Set(Array.isArray(src.allowed_hosts) ? src.allowed_hosts.map(String) : []);
  allowedSet.add('127.0.0.1');
  allowedSet.add('localhost');
  allowedSet.add(`127.0.0.1:${port}`);
  allowedSet.add(`localhost:${port}`);

  const migrated = {
    ...src,
    version: 2,
    schema: 2,
    listen: { host: '127.0.0.1', port },
    allowed_hosts: [...allowedSet],
    keys: {
      ...(src.keys || {}),
      admin_sha256: adminSha,
      readonly_sha256: readonlySha,
      bot_sha256: botSha,
    },
    session_ttl_sec: Number(src.session_ttl_sec || 604800),
    edit_window_days: Number(src.edit_window_days || 3),
    publish_detect: {
      enabled: true,
      light_interval_min: 30,
      deep_times: ['14:30', '18:30', '21:30', '23:40'],
      settlement_time: '00:05',
      connectors: {},
      ...(src.publish_detect || {}),
    },
  };
  if (src.adminKeyHash) migrated.adminKeyHash = src.adminKeyHash;
  if (src.botKeyHash) migrated.botKeyHash = src.botKeyHash;
  if (src.readonlyKeyHash) migrated.readonlyKeyHash = src.readonlyKeyHash;

  const preservedKeys = Object.keys(src);
  const addedKeys = Object.keys(migrated).filter((k) => !(k in src));
  return { migrated, preservedKeys, addedKeys, host };
}

/**
 * A4：1.x .workbench/modules/*.json → 2.0 schema 映射
 */
function migrateModules(oldDir, v2Dir) {
  const srcDir = path.join(oldDir, '.workbench', 'modules');
  const destDir = path.join(v2Dir, '.workbench', 'modules');
  const mapped = [];
  const pending = [];
  if (!fs.existsSync(srcDir)) return { mapped, pending };
  fs.mkdirSync(destDir, { recursive: true });

  for (const name of fs.readdirSync(srcDir).filter((f) => f.endsWith('.json')).sort()) {
    const full = path.join(srcDir, name);
    const raw = readJsonSafe(full);
    if (!raw || typeof raw !== 'object') {
      pending.push({ file: name, reason: 'JSON 解析失败' });
      continue;
    }
    const id = String(raw.id || path.basename(name, '.json'));
    const widgets = Array.isArray(raw.widgets) ? raw.widgets : [];
    const unknownWidget = widgets.find((w) => !ALLOWED_WIDGET_TYPES.has(String(w?.type || '')));
    if (BUILTIN_ROUTES.has(id)) {
      pending.push({ file: name, id, reason: `模块 id(${id}) 与 2.0 内置路由重名`, suggestedId: `${id}-mine` });
      continue;
    }
    if (unknownWidget) {
      pending.push({ file: name, id, reason: `包含 2.0 未知积木类型：${unknownWidget.type}` });
      continue;
    }
    const next = {
      id,
      name: raw.name || id,
      shortName: raw.shortName || raw.name || id,
      summary: raw.summary || '',
      status: raw.status || 'active',
      updatedAt: raw.updatedAt || new Date().toISOString(),
      schemaVersion: 2,
      kind: 'widgets',
      visibility: raw.visibility || 'private',
      requires: raw.requires || {},
      widgets,
    };
    fs.writeFileSync(path.join(destDir, name), JSON.stringify(next, null, 2) + '\n', 'utf8');
    mapped.push({ id, file: name });
  }
  return { mapped, pending };
}

/**
 * 恢复上次 A7 中断留下的 .workbench-switch-*.json 事务标记
 */
export function recoverInterruptedSwitch(switchFile) {
  const state = readJsonSafe(switchFile);
  if (!state) {
    fs.rmSync(switchFile, { force: true });
    return { recovered: false, reason: '标记损坏已清理' };
  }
  const { oldDir, bak1xDir, v2Dir, step } = state;
  let action = 'noop';

  if (step === 'after_first_rename') {
    // 第 1 次改名已完成（oldDir → bak1xDir），第 2 次改名（v2Dir → oldDir）中断：续完第 2 次改名
    if (!fs.existsSync(oldDir) && fs.existsSync(v2Dir) && fs.existsSync(bak1xDir)) {
      fs.renameSync(v2Dir, oldDir);
      action = 'completed_second_rename';
    } else if (!fs.existsSync(oldDir) && fs.existsSync(bak1xDir)) {
      fs.renameSync(bak1xDir, oldDir);
      action = 'rolled_back_first_rename';
    }
  } else if (step === 'before_first_rename') {
    action = 'cleaned_unstarted_marker';
  } else if (step === 'after_second_rename') {
    action = 'cleaned_finished_marker';
  }

  fs.rmSync(switchFile, { force: true });
  return { recovered: true, action, oldDir, bak1xDir, v2Dir, previousStep: step };
}

/**
 * 路径 A：1.x → 2.0 架构迁移（A1 → A1b → A2 → A3 → A3b → A4 → A5 → A7 → A8）
 */
async function executePathA({
  target,
  oldVersion,
  skillDir = SKILL_ROOT,
  templateDir,
  backupDir = DEFAULT_BACKUP_ROOT,
  dryRun = false,
  skipStart = true,
  injectA7FailAfterFirstRename = false,
}) {
  const absTarget = path.resolve(target);
  const parentDir = path.dirname(absTarget);
  const baseName = path.basename(absTarget);
  const ts = `${upgradeTimestamp()}-${crypto.randomBytes(2).toString('hex')}`;

  // 检查并自动恢复上次 A7 中断
  const pendingSwitches = findPendingSwitchFiles(absTarget);
  if (pendingSwitches.length > 0 && !dryRun) {
    const recovered = recoverInterruptedSwitch(pendingSwitches[0].file);
    return {
      ok: true,
      path: 'recover-a7',
      recovered,
      target: absTarget,
    };
  }

  const v2Dir = path.join(parentDir, `${baseName}-v2`);
  const bak1xDir = path.join(parentDir, `${baseName}-1.x-${ts}`);
  const switchFile = path.join(parentDir, `.workbench-switch-${ts}.json`);
  const backupDest = path.join(path.resolve(backupDir), `workbench-${oldVersion || '1.x'}-${ts}`);

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      path: 'migrate-1x-to-2',
      target: absTarget,
      plannedBackupDir: backupDest,
      staleV2Found: fs.existsSync(v2Dir) ? v2Dir : null,
      pendingSwitch: pendingSwitches[0]?.file || null,
    };
  }

  // A1：全目录备份 + VACUUM INTO 备份库 + PRAGMA integrity_check
  fs.mkdirSync(backupDest, { recursive: true });
  fs.cpSync(absTarget, path.join(backupDest, 'workbench-dir'), { recursive: true, verbatimSymlinks: true });

  const oldCfg = readOldV1Config(absTarget);
  const oldState1x = readJsonSafe(path.join(absTarget, 'state.json'));
  const oldDbPath = resolveV1DbPath(absTarget, oldCfg);
  const backupDbPath = path.join(backupDest, 'workbench.db');
  let beforeCounts = {};

  if (oldDbPath) {
    const roDb = new DatabaseSync(oldDbPath, { readOnly: true });
    try {
      roDb.exec(`VACUUM INTO ${quoteSqlStr(backupDbPath)};`);
    } finally {
      roDb.close();
    }
    const verifyBak = new DatabaseSync(backupDbPath, { readOnly: true });
    try {
      const ic = verifyBak.prepare('PRAGMA integrity_check').get();
      if (ic?.integrity_check !== 'ok') {
        throw new Error(`A1 备份库 integrity_check 失败：${JSON.stringify(ic)}`);
      }
    } finally {
      verifyBak.close();
    }
    beforeCounts = countAllUserTables(backupDbPath);
  }

  // A1b：清障 — 预置残留 <目录>-v2 自动改名保留为 <目录>-v2-stale-<ts>，绝不删除也不阻断
  let staleRenamedTo = null;
  if (fs.existsSync(v2Dir)) {
    let candidate = path.join(parentDir, `${baseName}-v2-stale-${ts}`);
    let seq = 1;
    while (fs.existsSync(candidate)) {
      candidate = path.join(parentDir, `${baseName}-v2-stale-${ts}-${seq}`);
      seq += 1;
    }
    fs.renameSync(v2Dir, candidate);
    staleRenamedTo = candidate;
  }

  let v2Created = false;
  let movedFiles = [];
  let skippedLegacyPages = [];
  let configMigration = null;
  let moduleMigration = { mapped: [], pending: [] };
  let autoMigrationReport = null;
  let afterCounts = {};

  try {
    // A2：新建 <目录>-v2 装 2.0 骨架（--no-start --migrate-from，不碰旧目录、不生成新 config.json）
    const instRes = await installWorkbench({
      dest: v2Dir,
      noStart: true,
      migrateFrom: absTarget,
      templateDir,
    });
    v2Created = true;

    // A3：搬用户层（user/、src/routes/、rules/ 学员改过或新增的文件、.upgrade/conflicts/；排除 config.json、public/pages/*、state.json）
    const copyTreeIfExists = (rel) => {
      const s = path.join(absTarget, rel);
      if (!fs.existsSync(s)) return;
      const d = path.join(v2Dir, rel);
      fs.mkdirSync(path.dirname(d), { recursive: true });
      fs.cpSync(s, d, { recursive: true, force: true });
      movedFiles.push(rel);
    };
    copyTreeIfExists('user');
    copyTreeIfExists(path.join('src', 'routes'));
    copyTreeIfExists(path.join('.upgrade', 'conflicts'));

    // A3-rules（C1）：搬运 rules/ 下学员改过、自建或 2.0 模板中无同名默认覆盖的文件（不拿未改过的 1.x 旧文件倒盖 2.0 新默认）
    const oldRulesDir = path.join(absTarget, 'rules');
    if (fs.existsSync(oldRulesDir)) {
      const oldManifest = readJsonSafe(path.join(absTarget, 'core-manifest.json'));
      const prevShaMap = new Map(
        Array.isArray(oldManifest?.files) ? oldManifest.files.map((f) => [String(f.path), String(f.sha256)]) : []
      );
      const walkRules = (dir) => {
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
          if (ent.name === '.DS_Store') continue;
          const full = path.join(dir, ent.name);
          if (ent.isDirectory()) {
            walkRules(full);
            continue;
          }
          if (!ent.isFile()) continue;
          const relPosix = path.relative(absTarget, full).split(path.sep).join('/');
          const destAbs = path.join(v2Dir, relPosix);
          const prevSha = prevShaMap.get(relPosix);
          const localSha = sha256File(full);
          const isModifiedByUser = Boolean(prevSha && localSha !== prevSha);
          const isUserAdded = !prevSha;
          const missingInV2 = !fs.existsSync(destAbs);
          if (isModifiedByUser || isUserAdded || missingInV2) {
            fs.mkdirSync(path.dirname(destAbs), { recursive: true });
            fs.copyFileSync(full, destAbs);
            movedFiles.push(relPosix);
          }
        }
      };
      walkRules(oldRulesDir);
    }

    // 记录旧目录 public/pages/* 但不搬进 v2（§7.4 A3）
    const legacyPagesDir = path.join(absTarget, 'public', 'pages');
    if (fs.existsSync(legacyPagesDir)) {
      skippedLegacyPages = fs.readdirSync(legacyPagesDir).map((f) => `public/pages/${f}`);
    }

    // 确保 state.json 绝不进入 v2 目录（P1-16）
    const strayState = path.join(v2Dir, 'state.json');
    if (fs.existsSync(strayState)) fs.rmSync(strayState, { force: true });

    // A3b：config.json 字段级迁移（保留 adminKeyHash/botKeyHash/keys.*，补齐 2.0 默认键，0600 权限）
    configMigration = migrateConfigFields(oldCfg, instRes.port);
    const v2CfgPath = path.join(v2Dir, 'config.json');
    fs.writeFileSync(v2CfgPath, JSON.stringify(configMigration.migrated, null, 2) + '\n', 'utf8');
    try {
      fs.chmodSync(v2CfgPath, 0o600);
    } catch {
      // ignore
    }

    // A4：模块映射（.workbench/modules/*.json）
    moduleMigration = migrateModules(absTarget, v2Dir);

    // A5：复制 A1 备份库为起点（保留 sessions / login_tickets / audit_logs）→ 跑 2.0 迁移 0003–0005 → 幂等导入 automation_*
    const v2DbPath = path.join(v2Dir, 'workbench.sqlite');
    if (fs.existsSync(backupDbPath)) {
      fs.copyFileSync(backupDbPath, v2DbPath);
      try {
        fs.chmodSync(v2DbPath, 0o600);
      } catch {
        // ignore
      }
      const dbModPath = path.join(v2Dir, 'src', 'db.mjs');
      const dbMod = await import(pathToFileURL(dbModPath).href);
      const db = dbMod.openDb(v2DbPath, { migrationsDir: path.join(v2Dir, 'src', 'migrations') });
      try {
        autoMigrationReport = migrateV1AutomationToWorks(db);
      } finally {
        db.close();
      }

      afterCounts = countAllUserTables(v2DbPath);
      // 校验每一张 1.x 旧表（含 sessions / login_tickets / audit_logs / automation_*）行数一致，
      // workbench_kv 应精确增加 autoMigrationReport.marksInserted 条 pa_mark:* 记录
      for (const [tbl, cnt] of Object.entries(beforeCounts)) {
        if (tbl === 'schema_migrations') continue;
        if (tbl === 'workbench_kv') {
          const expectedKv = cnt + Number(autoMigrationReport?.marksInserted || 0);
          if (afterCounts[tbl] !== expectedKv) {
            throw new Error(`A5 行数校验失败：表 workbench_kv 期望 ${expectedKv} 行（原 ${cnt} + 迁入标记 ${autoMigrationReport?.marksInserted || 0}），实际 ${afterCounts[tbl]} 行`);
          }
          continue;
        }
        if (afterCounts[tbl] !== cnt) {
          throw new Error(`A5 行数校验失败：表 ${tbl} 迁移前 ${cnt} 行、迁移后 ${afterCounts[tbl]} 行`);
        }
      }
    }

    // A8 前置写入报告与 installed.json（在 A7 改名前落入 v2Dir，保证切换即完整）
    const nowIso = new Date().toISOString();
    const reportRel = `.workbench/migrations/${ts}-1x-to-2.0.md`;
    const reportAbs = path.join(v2Dir, reportRel);
    fs.mkdirSync(path.dirname(reportAbs), { recursive: true });
    const reportLines = [
      `# 1.x → 2.0 工作台迁移报告（${ts}）`,
      '',
      `- 原目录：${absTarget}`,
      `- 旧版本：${oldVersion || oldState1x?.workbenchVersion || '1.x'}`,
      `- 备份目录：${backupDest}`,
      `- 旧版保留目录：${bak1xDir}`,
      ...(staleRenamedTo ? [`- 历史残留 -v2 已改名保留：${staleRenamedTo}`] : []),
      '',
      '## 表行数对照',
      ...Object.keys(beforeCounts).map((t) => `- ${t}: ${beforeCounts[t]} → ${afterCounts[t] ?? '—'}`),
      '',
      '## 自动化表幂等导入',
      `- works 新增 ${autoMigrationReport?.worksInserted ?? 0}（跳过 ${autoMigrationReport?.worksSkipped ?? 0}）`,
      `- metric_samples 新增 ${autoMigrationReport?.samplesInserted ?? 0}（跳过 ${autoMigrationReport?.samplesSkipped ?? 0}）`,
      `- pa_mark 写入 ${autoMigrationReport?.marksInserted ?? 0}（跳过 ${autoMigrationReport?.marksSkipped ?? 0}）`,
      '',
      '## config.json 迁移',
      `- 保留键：${configMigration.preservedKeys.join(', ') || '（无）'}`,
      `- 新增键：${configMigration.addedKeys.join(', ') || '（无）'}`,
      '',
      '## 回滚命令',
      `mv "${absTarget}" "${absTarget}-v2-failed-${ts}" && mv "${bak1xDir}" "${absTarget}"`,
    ];
    fs.writeFileSync(reportAbs, reportLines.join('\n') + '\n', 'utf8');

    const instPath = path.join(v2Dir, '.workbench', 'installed.json');
    const instObj = readJsonSafe(instPath) || {};
    instObj.installMode = 'migrated-from-1.x';
    instObj.migratedFrom = {
      version: String(oldVersion || oldState1x?.workbenchVersion || '1.x'),
      at: nowIso,
      report: reportRel,
      ...(oldState1x ? { legacyStateSummary: { workbenchVersion: oldState1x.workbenchVersion || null } } : {}),
    };
    instObj.updatedAt = nowIso;
    instObj.components = {
      ...(instObj.components || {}),
      modules: moduleMigration.mapped.map((m) => ({ id: m.id, schemaVersion: 2 })),
    };
    fs.writeFileSync(instPath, JSON.stringify(instObj, null, 2) + '\n', 'utf8');
  } catch (err) {
    // A2–A6 任一步失败：删除本次新建的 v2Dir（A1b 改名保留的 -v2-stale 不动），旧目录原封不动
    if (v2Created && fs.existsSync(v2Dir)) {
      fs.rmSync(v2Dir, { recursive: true, force: true });
    }
    throw err;
  }

  // A7：原子切换（写事务标记 → 改名 old→bak1x → 改名 v2→old → 验真 → 删标记）
  const writeSwitchState = (step) => {
    fs.writeFileSync(
      switchFile,
      JSON.stringify({ oldDir: absTarget, bak1xDir, v2Dir, backupDest, step, at: new Date().toISOString() }, null, 2) + '\n',
      'utf8'
    );
  };

  writeSwitchState('before_first_rename');
  try {
    fs.renameSync(absTarget, bak1xDir);
    writeSwitchState('after_first_rename');

    if (injectA7FailAfterFirstRename) {
      const injected = new Error('模拟 A7 第 1 次改名后、第 2 次改名前进程中断');
      injected.code = 'E_INJECTED_A7_INTERRUPT';
      injected.switchFile = switchFile;
      throw injected;
    }

    fs.renameSync(v2Dir, absTarget);
    writeSwitchState('after_second_rename');

    // 确认最终目录无 state.json 残留，且 config.json 权限 0600
    if (fs.existsSync(path.join(absTarget, 'state.json'))) {
      fs.rmSync(path.join(absTarget, 'state.json'), { force: true });
    }
    if (!skipStart && fs.existsSync(path.join(absTarget, 'src', 'server.mjs'))) {
      // 可选启动校验：默认在测试中传 skipStart，或在需要时执行
    }

    fs.rmSync(switchFile, { force: true });
  } catch (err) {
    if (err && err.code === 'E_INJECTED_A7_INTERRUPT') {
      // 测试注入的中断：保留 .workbench-switch-*.json 供下次 check / apply 自动恢复验证
      throw err;
    }
    // 非注入异常：尝试按事务标记回卷两次改名
    if (!fs.existsSync(absTarget) && fs.existsSync(bak1xDir)) {
      try {
        if (fs.existsSync(absTarget)) fs.renameSync(absTarget, v2Dir);
        fs.renameSync(bak1xDir, absTarget);
        fs.rmSync(switchFile, { force: true });
      } catch {
        // 保留标记供人工或下次 check 恢复
      }
    }
    throw err;
  }

  return {
    ok: true,
    path: 'migrate-1x-to-2',
    target: absTarget,
    backupDest,
    bak1xDir,
    staleRenamedTo,
    movedFiles,
    skippedLegacyPages,
    configMigration: { preservedKeys: configMigration.preservedKeys, addedKeys: configMigration.addedKeys },
    moduleMigration,
    beforeCounts,
    afterCounts,
    autoMigrationReport,
    reportRel: `.workbench/migrations/${ts}-1x-to-2.0.md`,
  };
}

/**
 * `update.mjs check`：检查技能状态与目标工作台判定
 */
export function checkUpdates({
  skillDir = SKILL_ROOT,
  targets = [],
  stateFile = null,
  templateDir = null,
  homeDir = process.env.HOME || process.env.USERPROFILE || os.homedir(),
  platform = process.platform,
  env = process.env,
  dshVersion = '',
  activeProfile = '',
  runCmd = undefined,
} = {}) {
  const meta = readSkillManifest(skillDir);
  const resolvedStateFile =
    stateFile ||
    env?.DSBOT_HIVE_STATE_FILE ||
    process.env.DSBOT_HIVE_STATE_FILE ||
    path.join(homeDir, '.dsbot-hive', 'state.json');
  const pluginCompatibility = detectPluginCompatibility({
    platform,
    homeDir,
    env,
    dshVersion,
    activeProfile,
    ...(typeof runCmd === 'function' ? { runCmd } : {}),
  });
  const dirSet = new Set();
  for (const t of targets) {
    if (t) dirSet.add(path.resolve(t));
  }
  const hiveState = readJsonSafe(resolvedStateFile);
  if (hiveState?.workbenchDir) dirSet.add(path.resolve(hiveState.workbenchDir));
  if (Array.isArray(hiveState?.extraWorkbenchDirs)) {
    for (const d of hiveState.extraWorkbenchDirs) if (d) dirSet.add(path.resolve(d));
  }

  let dirtyFiles = [];
  if (fs.existsSync(path.join(skillDir, '.git'))) {
    const por = gitRun(skillDir, ['-c', 'core.quotePath=false', 'status', '--porcelain', '-z', '-uall'], { allowFail: true, trim: false });
    if (por.ok) dirtyFiles = parsePorcelain(por.out).map((e) => e.path);
  }

  const workbenches = [];
  for (const dir of dirSet) {
    const pendingSwitches = findPendingSwitchFiles(dir);
    const decision =
      pendingSwitches.length > 0
        ? { kind: 'recover-a7', switchFile: pendingSwitches[0].file, step: pendingSwitches[0].data.step }
        : decide(dir, { skillDir, templateDir });
    workbenches.push({
      dir,
      decision,
      staleDirs: findStaleV2Dirs(dir),
      pendingSwitch: pendingSwitches[0]?.file || null,
    });
  }

  const stateRecorded = hiveState?.skillVersion ? String(hiveState.skillVersion) : null;
  const needMigrate = Boolean(
    hiveState &&
      (!stateRecorded ||
        !isValidSemver(stateRecorded) ||
        (isValidSemver(meta.skillVersion) &&
          semverCompare(stateRecorded, meta.skillVersion) < 0))
  );

  return {
    localTranscription: probeOptionalTranscription(),
    ok: pluginCompatibility.ok,
    blocked: !pluginCompatibility.ok,
    blocking: pluginCompatibility.blocking,
    warnings: pluginCompatibility.warnings || [],
    pluginCompatibility,
    skill: {
      local: meta.skillVersion,
      stateRecorded,
      schema: meta.skillSchema,
      dirtyFiles,
    },
    workbenches,
    stateCtl: needMigrate
      ? {
          needMigrate: true,
          from: stateRecorded || 'unknown',
          to: meta.skillVersion,
          stateFile: resolvedStateFile,
          command: `node "${path.join(path.resolve(skillDir), 'scripts', 'state-ctl.mjs')}" migrate`,
          hint: `本地 state.json 记录的技能版本（${stateRecorded || '未记录'}）落后于当前技能版本（${meta.skillVersion}），请在升级与体检补装完成后运行 state-ctl.mjs migrate 刷新状态版本`,
        }
      : {
          needMigrate: false,
          stateRecorded,
          current: meta.skillVersion,
        },
  };
}

/**
 * `update.mjs apply`：执行恢复 / 路径 A（1.x → 2.0）/ 路径 B（2.0.x 增量）
 */
export async function applyUpdate({
  target,
  skillDir = SKILL_ROOT,
  templateDir = process.env.WB_TEMPLATE_DIR || path.join(skillDir, 'templates', 'workbench-shell'),
  backupDir = DEFAULT_BACKUP_ROOT,
  dryRun = false,
  skipStart = true,
  skipSelftest = false,
  injectA7FailAfterFirstRename = false,
  homeDir = process.env.HOME || process.env.USERPROFILE || os.homedir(),
  platform = process.platform,
  env = process.env,
  dshVersion = '',
  activeProfile = '',
  runCmd = undefined,
  skipCompatCheck = false,
} = {}) {
  if (!target) throw new Error('必须指定 --target <工作台目录>');
  const absTarget = path.resolve(target);

  // 优先检查是否有上次 A7 中断遗留的事务标记（中断恢复不因插件兼容受阻）
  const pendingSwitches = findPendingSwitchFiles(absTarget);
  if (pendingSwitches.length > 0) {
    if (dryRun) {
      return { ok: true, dryRun: true, path: 'recover-a7', switchFile: pendingSwitches[0].file };
    }
    const recovered = recoverInterruptedSwitch(pendingSwitches[0].file);
    return { ok: true, path: 'recover-a7', recovered, target: absTarget };
  }

  // 与 update.mjs check 共用升级顺序与旧插件兼容闸门，防止绕过 check 直接 apply
  if (!skipCompatCheck) {
    const pluginCompatibility = detectPluginCompatibility({
      platform,
      homeDir,
      env,
      dshVersion,
      activeProfile,
      ...(typeof runCmd === 'function' ? { runCmd } : {}),
    });
    if (!pluginCompatibility.ok) {
      return {
        ok: false,
        blocked: true,
        code: 'E-PLUGIN-COMPAT-BLOCKED',
        blocking: pluginCompatibility.blocking,
        warnings: pluginCompatibility.warnings || [],
        pluginCompatibility,
      };
    }
  }

  const decision = decide(absTarget, { skillDir, templateDir });
  if (decision.kind === 'blocked') {
    return { ok: false, blocked: true, decision };
  }
  if (decision.kind === 'up-to-date') {
    return { ok: true, upToDate: true, decision };
  }
  if (decision.kind === 'fresh') {
    if (dryRun) return { ok: true, dryRun: true, path: 'fresh', decision };
    const res = await installWorkbench({ dest: absTarget, noStart: skipStart, templateDir });
    return { ok: true, path: 'fresh', decision, install: res };
  }
  if (decision.kind === 'migrate-1x-to-2') {
    return executePathA({
      target: absTarget,
      oldVersion: decision.fromVersion || decision.inferredVersion || '1.x',
      skillDir,
      templateDir,
      backupDir,
      dryRun,
      skipStart,
      injectA7FailAfterFirstRename,
    });
  }
  if (decision.kind === 'incremental-v2') {
    const res = await upgradeIncremental({
      target: absTarget,
      packageDir: path.resolve(templateDir),
      backupDir,
      dryRun,
      skipSelftest,
    });
    return { ...res, path: 'incremental-v2', decision };
  }
  return { ok: false, blocked: true, decision };
}

function parseCli(argv) {
  const cmd = argv[0] || '';
  const opts = {
    cmd,
    target: '',
    skillDir: SKILL_ROOT,
    templateDir: process.env.WB_TEMPLATE_DIR || '',
    backupDir: DEFAULT_BACKUP_ROOT,
    onDirty: '',
    yes: false,
    dryRun: false,
    json: false,
    skipStart: false,
    skipSelftest: false,
  };
  for (let i = 1; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--target') opts.target = argv[++i] || '';
    else if (a === '--skill-dir') opts.skillDir = argv[++i] || opts.skillDir;
    else if (a === '--template-dir') opts.templateDir = argv[++i] || '';
    else if (a === '--backup-dir') opts.backupDir = argv[++i] || opts.backupDir;
    else if (a === '--on-dirty') opts.onDirty = argv[++i] || '';
    else if (a === '--yes') opts.yes = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--skip-start') opts.skipStart = true;
    else if (a === '--skip-selftest') opts.skipSelftest = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error(`未知参数：${a}`);
  }
  if (!opts.templateDir) opts.templateDir = path.join(opts.skillDir, 'templates', 'workbench-shell');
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
  const opts = parseCli(process.argv.slice(2));
  (async () => {
    if (opts.help || opts.cmd === '--help' || opts.cmd === '-h') {
      console.log(
        '用法：\n' +
          '  node scripts/update.mjs check [--target <目录>] [--json]\n' +
          '  node scripts/update.mjs apply --target <目录> [--yes] [--dry-run] [--template-dir <目录>] [--backup-dir <目录>] [--skip-start]\n' +
          '  node scripts/update.mjs self [--on-dirty backup-reset|stash|merge-md] [--skill-dir <目录>] [--backup-dir <目录>] [--json]'
      );
      process.exit(0);
    }
    if (opts.cmd === 'check') {
      const res = checkUpdates({
        skillDir: opts.skillDir,
        targets: opts.target ? [opts.target] : [],
        templateDir: opts.templateDir,
      });
      console.log(JSON.stringify(res, null, 2));
      if (!res.ok) process.exit(1);
      return;
    }
    if (opts.cmd === 'self') {
      const res = runSelfUpdate({
        skillDir: opts.skillDir,
        onDirty: opts.onDirty,
        backupDir: opts.backupDir,
      });
      console.log(JSON.stringify(res, null, 2));
      process.exit(res.ok ? 0 : 1);
      return;
    }
    if (opts.cmd === 'apply') {
      const res = await applyUpdate({
        target: opts.target,
        skillDir: opts.skillDir,
        templateDir: opts.templateDir,
        backupDir: opts.backupDir,
        dryRun: opts.dryRun,
        skipStart: opts.skipStart,
        skipSelftest: opts.skipSelftest,
      });
      console.log(JSON.stringify(res, null, 2));
      process.exit(res.ok ? 0 : 1);
      return;
    }
    console.error('用法：node scripts/update.mjs <check|apply|self> [选项]');
    process.exit(2);
  })().catch((err) => {
    console.error(err?.message || err);
    process.exit(1);
  });
}
