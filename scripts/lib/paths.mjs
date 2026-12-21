/**
 * dsbot-hive 2.0 统一路径校验与推荐工作目录模块（scripts/lib/paths.mjs · §4.1 / P0-3）
 *
 * preflight.mjs 与 install-workbench.mjs 共用本模块，保证跨平台路径规则唯一真源：
 * - 空格：全平台一律拒绝
 * - 非 ASCII（中文等）：Windows 拒绝；macOS / Linux 放行并提示警告（自启模板自动转义）
 * - 系统盘（Windows C 盘）：默认拒绝，用户明确确认时可传 acceptSystemDrive
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// checkUpdates 保持同步。仅在请求探测报告时加载可选模块，避免残缺安装阻断体检。
const loadModule = createRequire(import.meta.url);
export function probeOptionalTranscription() {
  try {
    return loadModule('./local-asr.mjs').probeLocal();
  } catch {
    return {
      eligible: false,
      readyToTry: false,
      enabled: false,
      nextAction: 'skip',
      guidance: '本地转写已关闭。scripts/lib/local-asr.mjs 缺失或无法加载，请更新或修复底座后重新体检。期间可使用已有字幕。',
    };
  }
}

export function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function quoteSystemd(str) {
  const escaped = String(str ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');
  return `"${escaped}"`;
}

export function resolveCurrentUid(uidOverride = null) {
  if (uidOverride !== null && uidOverride !== undefined && Number.isInteger(Number(uidOverride))) {
    return Number(uidOverride);
  }
  try {
    const info = os.userInfo();
    if (Number.isInteger(info?.uid) && info.uid >= 0) return info.uid;
  } catch {
    // ignore on platforms without POSIX uid
  }
  if (typeof process.getuid === 'function') {
    return process.getuid();
  }
  return 0;
}

export function checkPathIssues(
  targetPath,
  { platform = process.platform, acceptSystemDrive = false } = {}
) {
  const raw = String(targetPath || '').trim();
  const warnings = [];
  if (!raw) {
    return {
      ok: false,
      code: 'E-DEST-EMPTY',
      reason: '未指定目标路径',
      warnings,
      hasSpace: false,
      hasNonAscii: false,
      onSystemDrive: false,
    };
  }

  const hasSpace = /\s/.test(raw);
  const hasNonAscii = /[^\x00-\x7f]/.test(raw);
  const onSystemDrive = platform === 'win32' && /^[cC]:(?:[\\/]|$)/.test(raw);

  if (hasSpace) {
    return {
      ok: false,
      code: 'E-DEST-SPACE',
      reason: '路径不能包含空格（跨平台脚本与自启服务容易解析失败）',
      warnings,
      hasSpace,
      hasNonAscii,
      onSystemDrive,
    };
  }

  if (hasNonAscii) {
    if (platform === 'win32') {
      return {
        ok: false,
        code: 'E-DEST-NON-ASCII-WIN',
        reason: 'Windows 路径不能包含中文或非 ASCII 字符',
        warnings,
        hasSpace,
        hasNonAscii,
        onSystemDrive,
      };
    }
    warnings.push('路径含非 ASCII 字符，macOS / Linux 已放行，自启配置会自动做路径转义');
  }

  if (onSystemDrive && !acceptSystemDrive) {
    return {
      ok: false,
      code: 'E-DEST-SYSTEM-DRIVE',
      reason: '默认不建议安装在 Windows 系统盘（C 盘），若确需放 C 盘请追加 --accept-system-drive',
      warnings,
      hasSpace,
      hasNonAscii,
      onSystemDrive,
    };
  }

  return {
    ok: true,
    code: null,
    reason: null,
    warnings,
    hasSpace,
    hasNonAscii,
    onSystemDrive,
  };
}

export function isPathWritableOrCreatable(targetPath, { requireExistingParent = false } = {}) {
  const resolved = path.resolve(targetPath);
  try {
    if (fs.existsSync(resolved)) {
      const st = fs.statSync(resolved);
      if (!st.isDirectory()) return false;
      fs.accessSync(resolved, fs.constants.W_OK);
      return true;
    }
    let cur = path.dirname(resolved);
    let depth = 0;
    while (cur && depth < 16) {
      if (fs.existsSync(cur)) {
        const st = fs.statSync(cur);
        if (!st.isDirectory()) return false;
        fs.accessSync(cur, fs.constants.W_OK);
        return true;
      }
      if (requireExistingParent) return false;
      const next = path.dirname(cur);
      if (next === cur) break;
      cur = next;
      depth += 1;
    }
  } catch {
    return false;
  }
  return false;
}

function listWindowsDrivesFallback(homeDir) {
  const drives = [];
  for (const letter of ['D', 'E', 'F', 'G', 'H']) {
    const root = `${letter}:\\`;
    try {
      if (fs.existsSync(root)) {
        fs.accessSync(root, fs.constants.W_OK);
        drives.push(`${letter}:`);
      }
    } catch {
      // ignore unavailable drive
    }
  }
  if (/^[a-zA-Z]:/.test(homeDir || '')) {
    const hd = `${homeDir[0].toUpperCase()}:`;
    if (hd !== 'C:' && !drives.includes(hd)) {
      try {
        if (fs.existsSync(`${hd}\\`)) {
          fs.accessSync(`${hd}\\`, fs.constants.W_OK);
          drives.push(hd);
        }
      } catch {
        // ignore
      }
    }
  }
  return drives;
}

/**
 * §4.1 推荐工作目录生成规则：按平台候选顺序取第一个通过校验且可写的目录
 */
export function recommendWorkDir({
  platform = process.platform,
  homeDir = os.homedir(),
  uid = null,
  availableDrives = null,
  checkWritable = null,
} = {}) {
  const canWrite =
    typeof checkWritable === 'function'
      ? checkWritable
      : (p, opts) => isPathWritableOrCreatable(p, opts);

  if (platform === 'win32') {
    const drives = Array.isArray(availableDrives) ? availableDrives : listWindowsDrivesFallback(homeDir);
    const nonC = drives
      .map((d) => String(d || '').trim().toUpperCase().replace(/[\\/]+$/, ''))
      .filter((d) => /^[A-Z]:$/.test(d) && d !== 'C:');

    const ordered = [];
    if (nonC.includes('D:')) ordered.push('D:');
    for (const d of nonC) {
      if (!ordered.includes(d)) ordered.push(d);
    }

    for (const drive of ordered) {
      const cand = `${drive}\\ai-team`;
      const check = checkPathIssues(cand, { platform: 'win32' });
      if (check.ok && canWrite(cand, { platform: 'win32' })) {
        return {
          recommendedWorkDir: cand,
          reason: drive === 'D:' ? 'windows-non-c-d-drive' : 'windows-non-c-drive',
          warnings: check.warnings,
          blocking: null,
        };
      }
    }

    return {
      recommendedWorkDir: 'C:\\ai-team',
      reason: 'system-drive-only',
      warnings: ['当前仅检测到系统盘（C 盘）可写，只能放 C:\\ai-team；安装前请先确认是否接受放 C 盘（需追加 --accept-system-drive）'],
      blocking: null,
    };
  }

  const uidNum = resolveCurrentUid(uid);
  const homeCand = path.posix.join(String(homeDir || '').replace(/\\/g, '/'), 'ai-team');
  const homeCheck = checkPathIssues(homeCand, { platform });

  if (homeCheck.ok && canWrite(homeCand, { platform })) {
    return {
      recommendedWorkDir: homeCand,
      reason: homeCheck.hasNonAscii ? 'home-non-ascii-allowed' : 'home-default',
      warnings: homeCheck.warnings,
      blocking: null,
    };
  }

  if (platform === 'darwin') {
    const sharedCand = `/Users/Shared/ai-team-${uidNum}`;
    if (canWrite(sharedCand, { platform })) {
      return {
        recommendedWorkDir: sharedCand,
        reason: 'home-has-space-shared-fallback',
        warnings: [`用户主目录包含空格，已自动改用 ${sharedCand}（创建后自动设 chmod 700 仅当前用户可读）`],
        blocking: null,
      };
    }
    return {
      recommendedWorkDir: '',
      reason: 'no-writable-candidate',
      warnings: [],
      blocking: {
        code: 'E-PATH',
        msg: `无法自动确定可用工作目录，请你自己执行：mkdir -p /Users/Shared/ai-team-${uidNum} && chmod 700 /Users/Shared/ai-team-${uidNum}，然后回我「好了」`,
      },
    };
  }

  // Linux
  const linuxFallbacks = [`/srv/ai-team-${uidNum}`, `/opt/ai-team-${uidNum}`];
  for (const cand of linuxFallbacks) {
    if (canWrite(cand, { platform, requireExistingParent: true })) {
      return {
        recommendedWorkDir: cand,
        reason: 'home-has-space-linux-fallback',
        warnings: [`用户主目录包含空格，已改用 ${cand}`],
        blocking: null,
      };
    }
  }

  return {
    recommendedWorkDir: '',
    reason: 'no-writable-candidate',
    warnings: [],
    blocking: {
      code: 'E-PATH',
      msg: `请你自己执行：sudo mkdir -p /opt/ai-team-${uidNum} && sudo chown $USER /opt/ai-team-${uidNum}，然后回我「好了」`,
    },
  };
}

function isDirEmptySafe(dir) {
  if (!fs.existsSync(dir)) return true;
  const entries = fs.readdirSync(dir).filter((name) => name !== '.DS_Store');
  return entries.length === 0;
}

export function validateInstallDest(
  dest,
  {
    platform = process.platform,
    acceptSystemDrive = false,
    homeDir = os.homedir(),
    uid = null,
    availableDrives = null,
    checkWritable = null,
    originalArgs = [],
    checkExisting = true,
  } = {}
) {
  const rec = recommendWorkDir({ platform, homeDir, uid, availableDrives, checkWritable });
  const recommendedWorkDir = rec.recommendedWorkDir || (platform === 'win32' ? 'D:\\ai-team' : `/opt/ai-team-${resolveCurrentUid(uid)}`);
  const buildAltCmd = () => '请按 README.md#hive-start 首屏原句核验，保留原状。';

  const check = checkPathIssues(dest, { platform, acceptSystemDrive });
  if (!check.ok) {
    return {
      ok: false,
      code: check.code,
      reason: check.reason,
      warnings: check.warnings,
      recommendedWorkDir,
      altCmd: buildAltCmd(),
    };
  }

  const resolved = platform === 'win32' ? String(dest).trim() : path.resolve(String(dest).trim());
  if (checkExisting && fs.existsSync(resolved) && !isDirEmptySafe(resolved)) {
    return {
      ok: false,
      code: 'E-DEST-NOT-EMPTY',
      reason: `目标目录已存在且非空：${resolved}`,
      warnings: check.warnings,
      recommendedWorkDir,
      altCmd: buildAltCmd(),
    };
  }

  return {
    ok: true,
    code: null,
    reason: null,
    dest: resolved,
    warnings: check.warnings,
    recommendedWorkDir,
    altCmd: buildAltCmd(),
  };
}

// 与宿主同源的目录语义。空白覆盖项回落，非空路径保留原有空格。
export function resolveHostRoot(home, raw, fallback, platform = process.platform) {
  const api = platform === 'win32' && !home.startsWith('/') ? path.win32 : path;
  if (!raw?.trim()) return api.resolve(home, fallback);
  if (raw === '~') return api.resolve(home);
  return /^[~][\\/]/.test(raw) ? api.resolve(api.join(home,raw.slice(2))) : api.resolve(raw);
}

function joinPlatformPath(platform, ...parts) {
  const first = String(parts[0] || '');
  if (platform === 'win32' && !first.startsWith('/')) {
    return path.win32.join(...parts);
  }
  return path.join(...parts);
}

/**
 * 统一收集 DeepSeek Harness 数据根目录候选（preflight / state-ctl / probe 共用）：
 * 支持 DSH_HOME、~/.dsh、Windows %APPDATA% / %LOCALAPPDATA%
 */
export function getDshCandidateRoots({
  platform = process.platform,
  homeDir = os.homedir(),
  env = process.env,
} = {}) {
  const roots = [];
  const pushUnique = (p) => {
    const clean = String(p || '').trim();
    if (!clean) return;
    if (!roots.includes(clean)) roots.push(clean);
  };
  if (env?.DSH_HOME?.trim()) roots.push(resolveHostRoot(homeDir, env.DSH_HOME, '.dsh', platform));
  if (homeDir) pushUnique(joinPlatformPath(platform, homeDir, '.dsh'));
  if (platform === 'win32') {
    if (env?.APPDATA) {
      pushUnique(joinPlatformPath('win32', env.APPDATA, 'DeepSeek Harness'));
      pushUnique(joinPlatformPath('win32', env.APPDATA, 'dsh'));
    }
    if (env?.LOCALAPPDATA) {
      pushUnique(joinPlatformPath('win32', env.LOCALAPPDATA, 'DeepSeek Harness'));
      pushUnique(joinPlatformPath('win32', env.LOCALAPPDATA, 'dsh'));
    }
  }
  return roots;
}

/**
 * 统一收集旧版独立 DS Bot 数据目录候选（仅用于存量迁移/兼容探测）
 */
export function getDsBotLegacyRoots({
  platform = process.platform,
  homeDir = os.homedir(),
  env = process.env,
} = {}) {
  const roots = [];
  const pushUnique = (p) => {
    const clean = String(p || '').trim();
    if (!clean) return;
    if (!roots.includes(clean)) roots.push(clean);
  };
  if (env?.DS_BOT_HOME) pushUnique(env.DS_BOT_HOME);
  if (homeDir) pushUnique(joinPlatformPath(platform, homeDir, '.ds-bot'));
  if (platform === 'win32') {
    if (env?.APPDATA) pushUnique(joinPlatformPath('win32', env.APPDATA, 'DS Bot'));
    if (env?.LOCALAPPDATA) pushUnique(joinPlatformPath('win32', env.LOCALAPPDATA, 'DS Bot'));
  }
  return roots;
}

/**
 * 扫描全部 DSH profile 下的指定包目录（优先 desktop → web → 其余 profile）
 */
export function findDshProfilePackageDirs({
  packageName = 'dsbot-hive',
  platform = process.platform,
  homeDir = os.homedir(),
  env = process.env,
  fsMod = fs,
  checkComplete = null,
} = {}) {
  // 显式指定宿主后，默认目录中的旧配置不属于生效的插件来源。
  const roots = env?.DSH_HOME?.trim()
    ? [resolveHostRoot(homeDir, env.DSH_HOME, '.dsh', platform)]
    : getDshCandidateRoots({ platform, homeDir, env });
  const found = [];
  const seen = new Set();
  const addIfMatch = (cand) => {
    if (!cand || seen.has(cand)) return;
    const ok = typeof checkComplete === 'function' ? checkComplete(cand) : fsMod.existsSync(cand);
    if (ok) {
      seen.add(cand);
      found.push(cand);
    }
  };

  for (const dshRoot of roots) {
    const profilesDir = joinPlatformPath(platform, dshRoot, 'profiles');
    // 优先明确探测 desktop 与 web
    for (const preferred of ['desktop', 'web']) {
      addIfMatch(joinPlatformPath(platform, profilesDir, preferred, 'node_modules', packageName));
    }
    if (!fsMod.existsSync(profilesDir)) continue;
    let entries = [];
    try {
      entries = fsMod.readdirSync(profilesDir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      const name = typeof ent === 'string' ? ent : ent?.name;
      const isDir = typeof ent === 'string' ? true : Boolean(ent?.isDirectory?.());
      if (!name || !isDir) continue;
      addIfMatch(joinPlatformPath(platform, profilesDir, name, 'node_modules', packageName));
    }
  }
  return found;
}

/**
 * 检测 dsbot-hive 是否同时存在「文件系统副本 (~/.agents/skills/dsbot-hive)」与「DSH 插件副本」
 * 按宿主目录、共享目录、插件顺序识别，文件系统软链指向同一实体时仅计一次。
 */
export function detectDualSkillCopies({
  platform = process.platform,
  homeDir = os.homedir(),
  env = process.env,
  fsMod = fs,
} = {}) {
  const shared = resolveHostRoot(homeDir, env?.DSH_AGENTS_HOME, '.agents', platform);
  const host = resolveHostRoot(homeDir, env?.DSH_HOME, '.dsh', platform);
  const fileRoots = [...new Set([host, shared].map(dir => joinPlatformPath(platform, dir, 'skills', 'dsbot-hive')))];
  const installed = fileRoots.filter(dir => fsMod.existsSync(joinPlatformPath(platform, dir, 'SKILL.md')));
  const fsDir = installed[0] || fileRoots.at(-1);
  const hasFsCopy = installed.length > 0;
  const pluginDirs = findDshProfilePackageDirs({
    packageName: 'dsbot-hive',
    platform,
    homeDir,
    env,
    fsMod,
    checkComplete: (dir) => fsMod.existsSync(joinPlatformPath(platform, dir, 'SKILL.md')),
  });
  const fileCopies = new Set(installed.map(dir => fsMod.realpathSync?.(dir) || dir));
  const hasDualCopy = fileCopies.size + pluginDirs.length > 1;
  const activeDir = hasFsCopy ? fsDir : pluginDirs[0] || '';
  const activeSource = hasFsCopy ? 'filesystem' : pluginDirs.length > 0 ? 'dsh-plugin' : 'none';
  const cleanupHint = hasDualCopy
    ? '检测到多个技能副本。宿主目录 rank=400、共享目录 rank=500、插件 rank=600。请先定位并备份，再经独立离线核验后再保留一份。'
    : '';
  return {
    fileRoots,
    installed,
    hasDualCopy,
    hasFsCopy,
    fsDir,
    pluginDirs,
    activeDir,
    activeSource,
    cleanupHint,
  };
}

function parseSemverSimple(str) {
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(String(str || ''));
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), raw: m[0] };
}

function cmpSemverSimple(a, b) {
  const pa = parseSemverSimple(a);
  const pb = parseSemverSimple(b);
  if (!pa || !pb) return null;
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  return pa.patch - pb.patch;
}

function defaultPidAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

function defaultRunCmd(bin, args = [], timeoutMs = 3000, env = process.env) {
  try {
    const res = spawnSync(bin, args, {
      encoding: 'utf8',
      timeout: timeoutMs,
      env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const stdout = String(res.stdout || '').trim();
    const stderr = String(res.stderr || '').trim();
    const ok = !res.error && res.status === 0;
    return { ok, stdout, stderr };
  } catch (err) {
    return {
      ok: false,
      stdout: typeof err?.stdout === 'string' ? err.stdout.trim() : '',
      stderr: typeof err?.stderr === 'string' ? err.stderr.trim() : '',
    };
  }
}

/**
 * 读取进程内核启动标识（与 ds-bot home-lock.js 的 pidStart 口径对齐）：
 * - 返回非空字符串：当前存活进程的启动时间标识
 * - 返回 null：内核确认进程已退出/僵尸态
 * - 返回 undefined：当前平台或探针无法判定（不强行误判）
 */
export function defaultGetPidStart(pid, { platform = process.platform, fsMod = fs, runCmd = defaultRunCmd, env = process.env } = {}) {
  if (!Number.isSafeInteger(pid) || pid <= 0 || pid > 0x7fffffff) return undefined;
  try {
    if (platform === 'linux' || platform === 'android') {
      const stat = fsMod.readFileSync(`/proc/${pid}/stat`, 'utf8');
      if (typeof stat !== 'string' || !stat.startsWith(`${pid} (`)) return undefined;
      const close = stat.lastIndexOf(')');
      if (close === -1) return undefined;
      const fields = stat.slice(close + 1).trim().split(/\s+/);
      const state = fields[0];
      const start = fields[19];
      if (!start || !/^\d+$/.test(start)) return undefined;
      if (state === 'Z' || state === 'X' || state === 'x') return null;
      return start;
    }
    if (platform === 'darwin') {
      const res = runCmd('ps', ['-o', 'state=,lstart=', '-p', String(pid)], 3000, {
        ...env,
        LC_ALL: 'C',
        TZ: 'UTC0',
      });
      if (!res?.ok || !res.stdout) return undefined;
      const trimmed = String(res.stdout).trim();
      const match = /^(\S+)\s+(.+)$/.exec(trimmed);
      if (!match) return undefined;
      if (match[1][0] === 'Z') return null;
      return match[2].trim();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function readJsonQuiet(filePath, fsMod = fs) {
  try {
    if (!fsMod.existsSync(filePath)) return null;
    return JSON.parse(fsMod.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * 动态检测 ds-bot 插件在当前宿主中的真实生效状态（macOS / Windows / Linux 跨平台通用）：
 * 不预设「首次热装必免重启」，也不按进程启动时间一刀切；直接依据 DSH / ds-bot 真实运行态判定：
 * 1) 磁盘安装版本与 profile bundles 启用态；
 * 2) <botHome>/state.lock 持有进程存活态（process.kill(pid, 0) 跨平台）；
 * 3) <botHome>/update.json 未生效升级标记与 <botHome>/state.json.lastSeenVersion 版本比对；
 * 4) 会话侧可选实测信号（dsBotToolsReady，如 list_bots / plugin_manager 已实证激活）。
 *
 * 返回状态：
 * - active_ready     : 已生效且无需重启/重新登录，可直接继续下一阶段（无需退出托盘）
 * - restart_required : 已安装但尚未热加载生效，或存在待重载升级/版本滞后，需完全退出重开后复测
 * - version_too_old  : 已装版本低于基线（默认 0.4.12），需先升级再动态复测
 * - not_installed    : 未在任何 DSH profile 检测到 ds-bot
 */
export function detectDsBotRuntimeStatus({
  platform = process.platform,
  homeDir = os.homedir(),
  env = process.env,
  fsMod = fs,
  isPidAlive = defaultPidAlive,
  getPidStart = defaultGetPidStart,
  runCmd = defaultRunCmd,
  nowMs = Date.now(),
  lockStaleMs = 180_000,
  dsBotToolsReady = false,
  minVersion = '0.4.12',
} = {}) {
  const dshRoots = getDshCandidateRoots({ platform, homeDir, env });
  const legacyRoots = getDsBotLegacyRoots({ platform, homeDir, env });

  const restartHint =
    platform === 'win32'
      ? '请完全退出并重新打开 DeepSeek Harness（Windows 注意：点窗口右上角 × 只会最小化到系统托盘，必须右键任务栏右下角托盘小鲸鱼图标点「退出 DeepSeek Harness」后再重新打开），重开后再跑一次动态检测确认变为 active_ready。'
      : '请完全退出（macOS 按 Command+Q 或菜单栏退出，Windows 需右键右下角系统托盘图标点「退出 DeepSeek Harness」，切勿只点窗口右上角 ×）并重新打开 DeepSeek Harness，重开后再跑一次动态检测确认变为 active_ready。';

  let found = null;
  for (const root of dshRoots) {
    const profilesDir = joinPlatformPath(platform, root, 'profiles');
    const profileNames = ['desktop', 'web'];
    try {
      if (fsMod.existsSync(profilesDir)) {
        for (const ent of fsMod.readdirSync(profilesDir, { withFileTypes: true })) {
          if (ent.isDirectory() && !profileNames.includes(ent.name)) {
            profileNames.push(ent.name);
          }
        }
      }
    } catch {
      // ignore unreadable profilesDir
    }
    for (const prof of profileNames) {
      const profileDir = joinPlatformPath(platform, profilesDir, prof);
      const pkgPath = joinPlatformPath(platform, profileDir, 'node_modules', 'ds-bot', 'package.json');
      if (!fsMod.existsSync(pkgPath)) continue;
      const pkg = readJsonQuiet(pkgPath, fsMod);
      if (!pkg?.version) continue;
      const profilePkg = readJsonQuiet(joinPlatformPath(platform, profileDir, 'package.json'), fsMod);
      const bundles = Array.isArray(profilePkg?.dsh?.profile?.bundles) ? profilePkg.dsh.profile.bundles : null;
      const deps = profilePkg?.dependencies && typeof profilePkg.dependencies === 'object' ? profilePkg.dependencies : null;
      const bundleEnabled = bundles
        ? bundles.includes('ds-bot')
        : deps
          ? Object.prototype.hasOwnProperty.call(deps, 'ds-bot')
          : true;
      found = {
        mode: 'dsh-plugin',
        root,
        profile: prof,
        profileDir,
        botHome: joinPlatformPath(platform, root, 'bot'),
        installedVersion: String(pkg.version),
        bundleEnabled,
      };
      break;
    }
    if (found) break;
  }

  if (!found) {
    for (const root of legacyRoots) {
      const pkgPath = joinPlatformPath(platform, root, 'node_modules', 'ds-bot', 'package.json');
      if (!fsMod.existsSync(pkgPath)) continue;
      const pkg = readJsonQuiet(pkgPath, fsMod);
      if (!pkg?.version) continue;
      found = {
        mode: 'legacy-standalone',
        root,
        profile: 'legacy',
        profileDir: root,
        botHome: root,
        installedVersion: String(pkg.version),
        bundleEnabled: true,
      };
      break;
    }
  }

  if (!found) {
    let probeHasDshCredentials = false;
    let probeHasCloudAuth = false;
    for (const root of dshRoots) {
      try {
        const cp = joinPlatformPath(platform, root, '.credentials.yaml');
        if (fsMod.existsSync(cp) && Number(fsMod.statSync(cp)?.size || 0) > 0) probeHasDshCredentials = true;
      } catch {
        // ignore
      }
      if (fsMod.existsSync(joinPlatformPath(platform, root, 'bot', 'cloud-auth.json'))) probeHasCloudAuth = true;
    }
    const probeAuthDetected = probeHasDshCredentials || probeHasCloudAuth;
    if (dsBotToolsReady) {
      return {
        ok: true,
        status: 'active_ready',
        installed: true,
        installedVersion: '',
        loadedVersion: '',
        minVersion,
        baselineOk: true,
        bundleEnabled: true,
        runtimeActive: true,
        lockAlive: false,
        lockPid: null,
        lockHasToken: false,
        lockIdentityVerified: 'unprovided',
        lockAgeMs: null,
        lockHeartbeatStale: false,
        pendingUpdate: false,
        versionMismatch: false,
        needsRestart: false,
        authStatus: probeAuthDetected ? 'detected' : 'unverified',
        needsRelogin: probeAuthDetected ? false : null,
        authPresence: { hasDshCredentials: probeHasDshCredentials, hasCloudAuth: probeHasCloudAuth },
        dsBotToolsReady: true,
        mode: 'session-observed',
        profile: '',
        reasons: ['当前会话已直接验证具备 DS Bot 运行时工具能力，无需重启'],
        nextAction: probeAuthDetected
          ? 'DS Bot 已在当前客户端生效且无需重启（已检测到本地登录状态），直接继续下一阶段。'
          : 'DS Bot 已在当前客户端生效且无需重启，直接继续下一阶段；若界面提示登录或未配模型来源，按界面提示完成登录即可（使用 API Key / 本地会员 CLI 可忽略）。',
      };
    }
    return {
      ok: false,
      status: 'not_installed',
      installed: false,
      installedVersion: '',
      loadedVersion: '',
      minVersion,
      baselineOk: false,
      bundleEnabled: false,
      runtimeActive: false,
      lockAlive: false,
      lockPid: null,
      lockHasToken: false,
      lockIdentityVerified: 'unprovided',
      lockAgeMs: null,
      lockHeartbeatStale: false,
      pendingUpdate: false,
      versionMismatch: false,
      needsRestart: false,
      authStatus: probeAuthDetected ? 'detected' : 'unverified',
      needsRelogin: probeAuthDetected ? false : null,
      authPresence: { hasDshCredentials: probeHasDshCredentials, hasCloudAuth: probeHasCloudAuth },
      dsBotToolsReady: false,
      mode: 'none',
      profile: '',
      reasons: ['未在 DeepSeek Harness profile 中检测到已安装的 ds-bot 插件'],
      nextAction: '请先在 DeepSeek Harness 左侧「插件 → + 添加插件」安装 ds-bot（>= 0.4.12），装完再运行一次动态检测。',
    };
  }

  const cmpBase = cmpSemverSimple(found.installedVersion, minVersion);
  const baselineOk = cmpBase !== null && cmpBase >= 0;

  // 绝不读取密钥内容，仅读非敏感运行态元数据（校验 pid + pidStart 进程身份 + token 非空 + 心跳 mtime）
  const lockPath = joinPlatformPath(platform, found.botHome, 'state.lock');
  const lockData = readJsonQuiet(lockPath, fsMod);
  let lockStat = null;
  try {
    if (fsMod.existsSync(lockPath)) lockStat = fsMod.statSync(lockPath);
  } catch {
    lockStat = null;
  }
  const lockReleased = lockData?.released === true;
  const lockPid = lockData && Number.isSafeInteger(Number(lockData.pid)) ? Number(lockData.pid) : null;
  const lockTokenPresent = lockData !== null && Object.prototype.hasOwnProperty.call(lockData, 'token');
  const lockHasToken = typeof lockData?.token === 'string' && lockData.token.trim().length > 0;
  const lockTokenInvalid = lockTokenPresent && !lockHasToken;
  const lockPidStart = typeof lockData?.pidStart === 'string' && lockData.pidStart.trim() ? lockData.pidStart.trim() : '';
  const lockAgeMs = lockStat && Number.isFinite(lockStat.mtimeMs) ? Math.max(0, nowMs - Math.trunc(lockStat.mtimeMs)) : null;
  const lockHeartbeatStale = Boolean(lockAgeMs !== null && lockAgeMs > lockStaleMs);

  const pidAlive = Boolean(lockData && !lockReleased && !lockTokenInvalid && lockPid && isPidAlive(lockPid));
  let lockIdentityVerified = lockPidStart ? 'unavailable' : 'unprovided';
  let lockIdentityReason = '';
  if (pidAlive && lockPidStart && typeof getPidStart === 'function') {
    const actualPidStart = getPidStart(lockPid, { platform, fsMod, runCmd, env });
    if (actualPidStart === null) {
      lockIdentityVerified = false;
      lockIdentityReason = `bot/state.lock 指向的进程 PID ${lockPid} 已处于退出/僵尸态`;
    } else if (typeof actualPidStart === 'string' && actualPidStart.trim()) {
      if (actualPidStart.trim() === lockPidStart) {
        lockIdentityVerified = true;
      } else {
        lockIdentityVerified = false;
        lockIdentityReason = `bot/state.lock 记录的进程启动身份（pidStart）与当前 PID ${lockPid} 不一致，判定为 PID 复用/过期锁`;
      }
    }
  }
  const lockAlive = Boolean(
    pidAlive &&
      lockIdentityVerified !== false &&
      !(lockHeartbeatStale && lockIdentityVerified !== true)
  );

  const updateMarkerPath = joinPlatformPath(platform, found.botHome, 'update.json');
  const updateMarker = readJsonQuiet(updateMarkerPath, fsMod);
  const pendingUpdate = Boolean(
    updateMarker &&
      (typeof updateMarker.error === 'string' ||
        (updateMarker.to && updateMarker.from && String(updateMarker.from) !== String(updateMarker.to)))
  );

  const botStatePath = joinPlatformPath(platform, found.botHome, 'state.json');
  const botState = readJsonQuiet(botStatePath, fsMod);
  const loadedVersion = typeof botState?.lastSeenVersion === 'string' ? botState.lastSeenVersion.trim() : '';
  const mainBotCount = Array.isArray(botState?.mainBotIds) ? botState.mainBotIds.length : 0;
  const verDiff = loadedVersion ? cmpSemverSimple(found.installedVersion, loadedVersion) : null;
  const versionMismatch = verDiff !== null && verDiff > 0;

  let hasDshCredentials = false;
  try {
    const credPath = joinPlatformPath(platform, found.root, '.credentials.yaml');
    hasDshCredentials = fsMod.existsSync(credPath) && Number(fsMod.statSync(credPath)?.size || 0) > 0;
  } catch {
    hasDshCredentials = false;
  }
  const hasCloudAuth = fsMod.existsSync(joinPlatformPath(platform, found.botHome, 'cloud-auth.json'));
  const hasAuthEvidence = Boolean(hasDshCredentials || hasCloudAuth);
  const authStatus = hasAuthEvidence ? 'detected' : 'unverified';
  const needsRelogin = hasAuthEvidence ? false : null;

  const baseResult = {
    installed: true,
    installedVersion: found.installedVersion,
    loadedVersion,
    minVersion,
    baselineOk,
    bundleEnabled: found.bundleEnabled,
    runtimeActive: Boolean(lockAlive || dsBotToolsReady),
    lockAlive,
    lockPid,
    lockHasToken,
    lockIdentityVerified,
    lockAgeMs,
    lockHeartbeatStale,
    mainBotCount,
    pendingUpdate,
    versionMismatch,
    dsBotToolsReady: Boolean(dsBotToolsReady),
    authStatus,
    needsRelogin,
    authPresence: { hasDshCredentials, hasCloudAuth },
    mode: found.mode,
    profile: found.profile,
  };

  if (!baselineOk) {
    return {
      ...baseResult,
      ok: false,
      status: 'version_too_old',
      needsRestart: false,
      reasons: [`已安装 ds-bot 版本为 ${found.installedVersion}，低于最低基线 ${minVersion}`],
      nextAction: `请先将 ds-bot 插件升级到 >= ${minVersion}，升级后再运行动态检测确认是否需要重启。`,
    };
  }

  const restartReasons = [];
  if (pendingUpdate) {
    const fromTo = updateMarker?.from && updateMarker?.to ? `（${updateMarker.from} → ${updateMarker.to}）` : '';
    restartReasons.push(`检测到待重载升级标记 bot/update.json${fromTo}，新版尚未完成进程重载`);
  }
  if (versionMismatch) {
    restartReasons.push(
      `磁盘已安装 ds-bot ${found.installedVersion}，但运行态记录上次加载版本为 ${loadedVersion}，当前进程仍在运行旧版`
    );
  }
  if (!found.bundleEnabled) {
    restartReasons.push(`profile（${found.profile}）的 dsh.profile.bundles 中尚未启用 ds-bot`);
  }
  if (restartReasons.length > 0) {
    return {
      ...baseResult,
      ok: false,
      status: 'restart_required',
      needsRestart: true,
      reasons: restartReasons,
      nextAction: restartHint,
    };
  }

  if (lockAlive || dsBotToolsReady) {
    const lockTag =
      lockIdentityVerified === true
        ? `bot/state.lock 持有存活进程 PID ${lockPid}（pidStart 内核身份已核验）`
        : `bot/state.lock 持有存活进程 PID ${lockPid}`;
    const activeEvidence = lockAlive ? lockTag : '当前会话已实证具备 DS Bot 运行时工具';
    const authDetail = hasAuthEvidence
      ? '检测到本地登录/凭据状态，无需重启'
      : '未检测到本地云登录或凭据文件（authStatus=unverified，若用 API Key / 本地会员 CLI 可忽略）';
    const nextAction = hasAuthEvidence
      ? '已生效且无需重启、无需退出托盘（已检测到本地登录状态），直接继续下一阶段。'
      : '已生效且无需重启、无需退出托盘，直接继续下一阶段；若界面提示登录再按提示完成登录（使用 API Key / 本地会员 CLI 可忽略）。';
    return {
      ...baseResult,
      ok: true,
      status: 'active_ready',
      needsRestart: false,
      reasons: [`ds-bot ${found.installedVersion} 已在当前宿主中生效运行（${activeEvidence}），无待重载升级标记；${authDetail}`],
      nextAction,
    };
  }

  const inactiveReasons = [];
  if (lockIdentityReason) {
    inactiveReasons.push(lockIdentityReason);
  } else if (lockTokenInvalid) {
    inactiveReasons.push('bot/state.lock 存在空 token 字段，运行态锁无效');
  } else if (pidAlive && lockHeartbeatStale && lockIdentityVerified !== true) {
    inactiveReasons.push(
      `bot/state.lock 心跳时间已超过 ${Math.round(lockStaleMs / 1000)} 秒（${Math.round(lockAgeMs / 1000)}s）且未能核验进程启动身份，判定为陈旧锁`
    );
  } else {
    inactiveReasons.push(
      `ds-bot ${found.installedVersion} 已落盘并登记，但未检测到存活的运行态锁（bot/state.lock 缺失或持有进程未存活），说明尚未在当前宿主中热加载激活`
    );
  }

  return {
    ...baseResult,
    ok: false,
    status: 'restart_required',
    needsRestart: true,
    reasons: inactiveReasons,
    nextAction: restartHint,
  };
}

function parseSemverFull(str) {
  const m = /^\s*v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?\s*$/.exec(String(str || ''));
  if (!m) return null;
  const pre = m[4]
    ? m[4].split('.').map((id) => (/^\d+$/.test(id) ? Number(id) : id))
    : [];
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    pre,
    raw: `${m[1]}.${m[2]}.${m[3]}${m[4] ? `-${m[4]}` : ''}`,
  };
}

export function compareSemverFull(a, b) {
  const pa = typeof a === 'object' && a !== null ? a : parseSemverFull(a);
  const pb = typeof b === 'object' && b !== null ? b : parseSemverFull(b);
  if (!pa || !pb) return null;
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;
  const aHas = pa.pre.length > 0;
  const bHas = pb.pre.length > 0;
  if (!aHas && !bHas) return 0;
  if (!aHas && bHas) return 1; // formal release > prerelease
  if (aHas && !bHas) return -1;
  const len = Math.max(pa.pre.length, pb.pre.length);
  for (let i = 0; i < len; i += 1) {
    if (i >= pa.pre.length) return -1;
    if (i >= pb.pre.length) return 1;
    const x = pa.pre[i];
    const y = pb.pre[i];
    if (x === y) continue;
    const xNum = typeof x === 'number';
    const yNum = typeof y === 'number';
    if (xNum && yNum) return x - y;
    if (xNum && !yNum) return -1;
    if (!xNum && yNum) return 1;
    return String(x) < String(y) ? -1 : 1;
  }
  return 0;
}

function parsePartialVersion(raw) {
  const s = String(raw || '').trim().replace(/^v/i, '');
  const m = /^(\d+|x|X|\*)(?:\.(\d+|x|X|\*))?(?:\.(\d+|x|X|\*))?(?:-([0-9A-Za-z.-]+))?/.exec(s);
  if (!m) return null;
  const norm = (v) => (v === undefined || v === '*' || v === 'x' || v === 'X' ? null : Number(v));
  return { major: norm(m[1]), minor: norm(m[2]), patch: norm(m[3]), pre: m[4] || '' };
}

function makeSemverObj(major, minor, patch, preStr = '') {
  return parseSemverFull(`${major}.${minor}.${patch}${preStr ? `-${preStr}` : ''}`);
}

function testSingleComparator(ver, token) {
  const t = token.trim();
  if (!t || t === '*' || t === 'x' || t === 'X' || t.toLowerCase() === 'latest') return true;
  if (/^(workspace|file|link|git|http|https|npm):/i.test(t)) return true;

  // Caret range: ^major.minor.patch[-pre]
  if (t.startsWith('^')) {
    const p = parsePartialVersion(t.slice(1));
    if (!p || p.major === null) return true;
    const minV = makeSemverObj(p.major, p.minor ?? 0, p.patch ?? 0, p.pre);
    let maxV;
    if (p.major > 0) {
      maxV = makeSemverObj(p.major + 1, 0, 0, '0');
    } else if ((p.minor ?? 0) > 0) {
      maxV = makeSemverObj(0, p.minor + 1, 0, '0');
    } else if (p.minor === null) {
      maxV = makeSemverObj(1, 0, 0, '0');
    } else if (p.patch === null) {
      maxV = makeSemverObj(0, 1, 0, '0');
    } else {
      maxV = makeSemverObj(0, 0, p.patch + 1, '0');
    }
    return compareSemverFull(ver, minV) >= 0 && compareSemverFull(ver, maxV) < 0;
  }

  // Tilde range: ~major.minor.patch[-pre]
  if (t.startsWith('~')) {
    const p = parsePartialVersion(t.slice(1));
    if (!p || p.major === null) return true;
    const minV = makeSemverObj(p.major, p.minor ?? 0, p.patch ?? 0, p.pre);
    const maxV =
      p.minor === null
        ? makeSemverObj(p.major + 1, 0, 0, '0')
        : makeSemverObj(p.major, p.minor + 1, 0, '0');
    return compareSemverFull(ver, minV) >= 0 && compareSemverFull(ver, maxV) < 0;
  }

  const opMatch = /^(>=|<=|>|<|=)?\s*(.+)$/.exec(t);
  if (!opMatch) return true;
  const op = opMatch[1] || '=';
  const p = parsePartialVersion(opMatch[2]);
  if (!p) return true;
  if (p.major === null) return true;

  // Wildcard equality like 0.3.x or 0.3
  if (op === '=' && (p.minor === null || p.patch === null)) {
    const minV = makeSemverObj(p.major, p.minor ?? 0, 0, '0');
    const maxV =
      p.minor === null
        ? makeSemverObj(p.major + 1, 0, 0, '0')
        : makeSemverObj(p.major, p.minor + 1, 0, '0');
    return compareSemverFull(ver, minV) >= 0 && compareSemverFull(ver, maxV) < 0;
  }

  const target = makeSemverObj(p.major, p.minor ?? 0, p.patch ?? 0, p.pre);
  const cmp = compareSemverFull(ver, target);
  if (cmp === null) return true;
  if (op === '>=') return cmp >= 0;
  if (op === '<=') return cmp <= 0;
  if (op === '>') return cmp > 0;
  if (op === '<') return cmp < 0;
  return cmp === 0;
}

/**
 * 轻量跨平台 SemVer 范围校验（支持 prerelease 如 0.3.0-rc.2 / <0.3.0-0，覆盖 >=、<=、>、<、=、^、~、x/*、|| 与空格 AND）。
 * 若 version 无法解析或 range 为空，保守返回 null（无法判定，不误报）。
 */
export function satisfiesSemverRange(version, range) {
  const ver = parseSemverFull(version);
  if (!ver) return null;
  const rawRange = String(range || '').trim();
  if (!rawRange || rawRange === '*') return true;

  const orBranches = rawRange.split('||');
  for (const branch of orBranches) {
    const clean = branch.trim();
    if (!clean) continue;
    // 支持连字符范围 "a - b"
    const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(clean);
    if (hyphen) {
      if (testSingleComparator(ver, `>=${hyphen[1]}`) && testSingleComparator(ver, `<=${hyphen[2]}`)) {
        return true;
      }
      continue;
    }
    // 合并操作符与版本号间的空格（如 ">= 0.3.0" -> ">=0.3.0"）
    const normalized = clean.replace(/(>=|<=|>|<|=|\^|~)\s+/g, '$1');
    const tokens = normalized.split(/\s+/).filter(Boolean);
    if (tokens.length > 0 && tokens.every((tok) => testSingleComparator(ver, tok))) {
      return true;
    }
  }
  return false;
}

export function detectDshHostVersion({
  platform = process.platform,
  homeDir = os.homedir(),
  env = process.env,
  fsMod = fs,
  fallbackVersion = '',
  runCmd = defaultRunCmd,
} = {}) {
  const dshRoots = getDshCandidateRoots({ platform, homeDir, env });
  for (const root of dshRoots) {
    const rtPath = joinPlatformPath(platform, root, 'dsh-runtimes', 'dsh-primary-runtime', 'runtime.json');
    const rt = readJsonQuiet(rtPath, fsMod);
    if (rt?.desktopVersion && parseSemverFull(rt.desktopVersion)) {
      return parseSemverFull(rt.desktopVersion).raw;
    }
    if (rt?.version && parseSemverFull(rt.version)) {
      return parseSemverFull(rt.version).raw;
    }
  }
  const fb = String(fallbackVersion || '').trim();
  const m = /(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/.exec(fb);
  if (m) return m[1];
  if (typeof runCmd === 'function') {
    const cliRes = runCmd('dsh', ['--version'], 3000, env);
    if (cliRes?.ok && cliRes.stdout) {
      const cm = /(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/.exec(cliRes.stdout);
      if (cm) return cm[1];
    }
  }
  return '';
}

/**
 * 升级顺序铁律与旧插件混搭检测（preflight.mjs、state-ctl.mjs 与 update.mjs 共用）：
 * 1) 统一按 runtime.json → dsh --version（保留预发布号如 -rc.N）解析当前 DSH host 版本；
 * 2) 区分当前激活 profile（优先 activeProfile / env.DSH_PROFILE / desktop / 首个存在 profile）与其他未激活 profile：
 *    激活 profile 异常进 blocking 阻断，其他未激活 profile 降为 warnings 并均在消息中标明 profile=<名>；
 * 3) 拦截旧版 ds-bot（< 0.4.12）与 engines.dsh / @deepseek-ai/dsh-* peerDependencies 不兼容插件。
 */
export function detectPluginCompatibility({
  platform = process.platform,
  homeDir = os.homedir(),
  env = process.env,
  fsMod = fs,
  dshVersion = '',
  activeProfile = '',
  runCmd = defaultRunCmd,
  minDsBotVersion = '0.4.12',
} = {}) {
  const resolvedDshVersion =
    (dshVersion && parseSemverFull(dshVersion) ? parseSemverFull(dshVersion).raw : '') ||
    detectDshHostVersion({ platform, homeDir, env, fsMod, fallbackVersion: dshVersion, runCmd });

  const upgradeOrderHint =
    '严格按顺序升级：① 先把 DeepSeek Harness 升到最新并重启 → ② 紧接着把 ds-bot 插件升到兼容的最新版（>= 0.4.12，当前 0.4.13）→ ③ 把其他第三方插件一并升到与当前 DSH 兼容的版本或卸载 → ④ 核对版本与运行态。禁止在旧 DSH 上先装新版插件，也不要把新 DSH 与旧插件长期混搭。' +
    (platform === 'win32'
      ? '（Windows 重启注意：点窗口右上角 × 只会缩进托盘，必须右键右下角托盘小鲸鱼图标点「退出 DeepSeek Harness」再重开。）'
      : '（Windows 用户重启请右键右下角系统托盘图标点「退出 DeepSeek Harness」，勿只点右上角 ×。）');

  const dshRoots = getDshCandidateRoots({ platform, homeDir, env });
  const discoveredProfiles = [];
  for (const root of dshRoots) {
    const profilesDir = joinPlatformPath(platform, root, 'profiles');
    const profileNames = ['desktop', 'web'];
    try {
      if (fsMod.existsSync(profilesDir)) {
        for (const ent of fsMod.readdirSync(profilesDir, { withFileTypes: true })) {
          if (ent.isDirectory() && !profileNames.includes(ent.name)) {
            profileNames.push(ent.name);
          }
        }
      }
    } catch {
      // ignore
    }
    for (const prof of profileNames) {
      const profileDir = joinPlatformPath(platform, profilesDir, prof);
      const profPkg = readJsonQuiet(joinPlatformPath(platform, profileDir, 'package.json'), fsMod);
      if (!profPkg) continue;
      discoveredProfiles.push({ root, prof, profileDir, profPkg });
    }
  }

  const envProfile = String(activeProfile || env?.DSH_PROFILE || '').trim();
  let resolvedActiveProfile = envProfile;
  const checkedPlugins = [];
  const legacyDsBot = [];
  const incompatible = [];
  const blocking = [];
  const warnings = [];
  const seenKey = new Set();

  if (envProfile && !discoveredProfiles.some((p) => p.prof === envProfile)) {
    const foundNames = discoveredProfiles.map((p) => p.prof);
    blocking.push({
      code: 'E-DSH-PROFILE-NOT-FOUND',
      profile: envProfile,
      availableProfiles: foundNames,
      msg:
        foundNames.length > 0
          ? `指定的 DSH_PROFILE="${envProfile}" 不存在（实际仅发现 profile：${foundNames.join('、')}），已作为阻断项拦截以避免错误变量掩盖真实激活 profile 的插件兼容性问题；请修正或取消 DSH_PROFILE。`
          : `指定的 DSH_PROFILE="${envProfile}" 不存在（未在 DSH 目录中发现任何有效 profile），请确认 DeepSeek Harness 已安装或修正 DSH_PROFILE。`,
    });
    // 同时回退到真实存在的默认 profile 继续检查其插件兼容性，防止漏报真实不兼容插件
    if (discoveredProfiles.some((p) => p.prof === 'desktop')) resolvedActiveProfile = 'desktop';
    else if (discoveredProfiles.some((p) => p.prof === 'web')) resolvedActiveProfile = 'web';
    else if (discoveredProfiles.length > 0) resolvedActiveProfile = discoveredProfiles[0].prof;
    else resolvedActiveProfile = '';
  } else if (!resolvedActiveProfile) {
    if (discoveredProfiles.some((p) => p.prof === 'desktop')) resolvedActiveProfile = 'desktop';
    else if (discoveredProfiles.some((p) => p.prof === 'web')) resolvedActiveProfile = 'web';
    else if (discoveredProfiles.length > 0) resolvedActiveProfile = discoveredProfiles[0].prof;
  }

  for (const { prof, profileDir, profPkg } of discoveredProfiles) {
    const isActiveProf = !resolvedActiveProfile || prof === resolvedActiveProfile;
    const deps = Object.keys(profPkg.dependencies || {});
    const bundles = Array.isArray(profPkg?.dsh?.profile?.bundles) ? profPkg.dsh.profile.bundles : [];
    const pluginNames = [...new Set([...deps, ...bundles])].filter(
      (n) => typeof n === 'string' && n.trim() && !n.startsWith('@deepseek-ai/')
    );

    for (const name of pluginNames) {
      const key = `${prof}:${name}`;
      if (seenKey.has(key)) continue;
      seenKey.add(key);

      const pkgPath = joinPlatformPath(platform, profileDir, 'node_modules', name, 'package.json');
      const pkg = readJsonQuiet(pkgPath, fsMod);
      const version = String(pkg?.version || profPkg.dependencies?.[name] || '').replace(/^[^0-9]*/, '');
      const enginesDsh = typeof pkg?.engines?.dsh === 'string' ? pkg.engines.dsh.trim() : '';
      const dshPeers = {};
      if (pkg?.peerDependencies && typeof pkg.peerDependencies === 'object') {
        for (const [k, v] of Object.entries(pkg.peerDependencies)) {
          if (k.startsWith('@deepseek-ai/dsh-') && typeof v === 'string') {
            dshPeers[k] = v.trim();
          }
        }
      }
      const entry = {
        plugin: name,
        version: version || 'unknown',
        profile: prof,
        activeProfile: isActiveProf,
        enginesDsh: enginesDsh || null,
        dshPeers,
        compatible: true,
      };

      const pushIssue = ({ blockingCode, warnCode, detail, item, bucket }) => {
        bucket.push({ ...item, activeProfile: isActiveProf });
        if (isActiveProf) {
          blocking.push({
            code: blockingCode,
            profile: prof,
            msg: `[profile=${prof}] ${detail}。${upgradeOrderHint}`,
          });
        } else {
          warnings.push({
            code: warnCode,
            profile: prof,
            msg: `[未激活 profile=${prof}] ${detail}（当前激活 profile=${resolvedActiveProfile}，不阻断主流程；建议择机升级或清理该 profile 中的旧插件）`,
          });
        }
      };

      // 1. 强拦截旧版 ds-bot（< 0.4.12，尤其 0.3.x 无 engines.dsh、peer 全 * 不会触发跳过而可能引发新 host 崩溃）
      if (name === 'ds-bot' && version) {
        const cmp = compareSemverFull(version, minDsBotVersion);
        if (cmp !== null && cmp < 0) {
          entry.compatible = false;
          const allWildcardPeers =
            Object.keys(dshPeers).length === 0 || Object.values(dshPeers).every((v) => v === '*');
          const detail =
            `检测到旧版 ds-bot@${version}（profile=${prof}，低于基线 ${minDsBotVersion}` +
            `${!enginesDsh && allWildcardPeers ? '，且无 engines.dsh 声明、peerDependencies 全为 *，不会被新 DSH 自动跳过，加载后可能引发原生模块初始化崩溃/闪退' : ''}）`;
          pushIssue({
            blockingCode: 'E-DSBOT-LEGACY-MIX',
            warnCode: 'W-DSBOT-LEGACY-OTHER-PROFILE',
            detail,
            bucket: legacyDsBot,
            item: {
              code: isActiveProf ? 'E-DSBOT-LEGACY-MIX' : 'W-DSBOT-LEGACY-OTHER-PROFILE',
              plugin: name,
              version,
              profile: prof,
              hostVersion: resolvedDshVersion || 'unknown',
              reason: detail,
            },
          });
        }
      }

      // 2. 检查 engines.dsh 与当前 DSH host 版本兼容性
      if (resolvedDshVersion && enginesDsh) {
        const ok = satisfiesSemverRange(resolvedDshVersion, enginesDsh);
        if (ok === false) {
          entry.compatible = false;
          const detail = `插件 ${name}@${entry.version}（profile=${prof}）声明 engines.dsh="${enginesDsh}"，与当前 DeepSeek Harness ${resolvedDshVersion} 不兼容（混搭可能被跳过或导致闪退）`;
          pushIssue({
            blockingCode: 'E-PLUGIN-INCOMPATIBLE',
            warnCode: 'W-PLUGIN-INCOMPATIBLE-OTHER-PROFILE',
            detail,
            bucket: incompatible,
            item: {
              code: isActiveProf ? 'E-PLUGIN-INCOMPATIBLE' : 'W-PLUGIN-INCOMPATIBLE-OTHER-PROFILE',
              plugin: name,
              version: entry.version,
              profile: prof,
              field: 'engines.dsh',
              declaredRange: enginesDsh,
              hostVersion: resolvedDshVersion,
              reason: detail,
            },
          });
        }
      }

      // 3. 检查 @deepseek-ai/dsh-* peerDependencies 兼容范围
      if (resolvedDshVersion) {
        for (const [peerName, peerRange] of Object.entries(dshPeers)) {
          if (!peerRange || peerRange === '*') continue;
          const ok = satisfiesSemverRange(resolvedDshVersion, peerRange);
          if (ok === false) {
            entry.compatible = false;
            const detail = `插件 ${name}@${entry.version}（profile=${prof}）声明 ${peerName}="${peerRange}"，与当前 DeepSeek Harness ${resolvedDshVersion} 不兼容（混搭可能被跳过或导致闪退）`;
            pushIssue({
              blockingCode: 'E-PLUGIN-INCOMPATIBLE',
              warnCode: 'W-PLUGIN-INCOMPATIBLE-OTHER-PROFILE',
              detail,
              bucket: incompatible,
              item: {
                code: isActiveProf ? 'E-PLUGIN-INCOMPATIBLE' : 'W-PLUGIN-INCOMPATIBLE-OTHER-PROFILE',
                plugin: name,
                version: entry.version,
                profile: prof,
                field: `peerDependencies.${peerName}`,
                declaredRange: peerRange,
                hostVersion: resolvedDshVersion,
                reason: detail,
              },
            });
            break;
          }
        }
      }

      checkedPlugins.push(entry);
    }
  }

  return {
    ok: blocking.length === 0,
    dshVersion: resolvedDshVersion,
    requestedProfile: envProfile || null,
    activeProfile: resolvedActiveProfile,
    minDsBotVersion,
    checkedPlugins,
    legacyDsBot,
    incompatible,
    blocking,
    warnings,
    upgradeOrderHint,
  };
}

export const LEGACY_STEP_MAP = Object.freeze({
  probe: 's0-probe',
  'host-ready': 's1-install',
  'skills-installed': 's3-deps',
  'bot-roster': 's5-team',
});
export function normalizeCompletedSteps(state) {
  const completed = new Set();
  const skipped = new Set();
  for (const s of Array.isArray(state?.completedSteps) ? state.completedSteps : []) {
    const val = String(s);
    completed.add(val);
    if (LEGACY_STEP_MAP[val]) completed.add(LEGACY_STEP_MAP[val]);
  }
  for (const s of Array.isArray(state?.skippedSteps) ? state.skippedSteps : []) {
    skipped.add(String(s));
  }
  for (const s of Array.isArray(state?.skippedOptionalSteps) ? state.skippedOptionalSteps : []) {
    skipped.add(String(s));
  }
  return { completed, skipped };
}
