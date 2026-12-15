/**
 * dsbot-hive 2.0 统一路径校验与推荐工作目录模块（scripts/lib/paths.mjs · §4.1 / P0-3）
 *
 * preflight.mjs 与 install-workbench.mjs 共用本模块，保证跨平台路径规则唯一真源：
 * - 空格：全平台一律拒绝
 * - 非 ASCII（中文等）：Windows 拒绝；macOS / Linux 放行并提示警告（自启模板自动转义）
 * - 系统盘（Windows C 盘）：默认拒绝，用户明确确认时可传 acceptSystemDrive
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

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
  const suggestedDest =
    platform === 'win32'
      ? `${recommendedWorkDir}\\workbench`
      : path.posix.join(recommendedWorkDir, 'workbench');

  const buildAltCmd = () => {
    const out = ['node', 'scripts/install-workbench.mjs'];
    let replaced = false;
    for (let i = 0; i < originalArgs.length; i += 1) {
      if (originalArgs[i] === '--dest' && i + 1 < originalArgs.length) {
        out.push('--dest', suggestedDest);
        replaced = true;
        i += 1;
      } else {
        out.push(originalArgs[i]);
      }
    }
    if (!replaced) out.push('--dest', suggestedDest);
    return out.join(' ');
  };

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
  if (env?.DSH_HOME) pushUnique(env.DSH_HOME);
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
  const roots = getDshCandidateRoots({ platform, homeDir, env });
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
 * 若并存，明确告知当前实际生效副本（文件系统 rank=500 覆盖插件 rank=600）与清理命令。
 */
export function detectDualSkillCopies({
  platform = process.platform,
  homeDir = os.homedir(),
  env = process.env,
  fsMod = fs,
} = {}) {
  const fsDir = joinPlatformPath(platform, homeDir, '.agents', 'skills', 'dsbot-hive');
  const hasFsCopy = fsMod.existsSync(joinPlatformPath(platform, fsDir, 'SKILL.md'));
  const pluginDirs = findDshProfilePackageDirs({
    packageName: 'dsbot-hive',
    platform,
    homeDir,
    env,
    fsMod,
    checkComplete: (dir) => fsMod.existsSync(joinPlatformPath(platform, dir, 'SKILL.md')),
  });
  const hasDualCopy = hasFsCopy && pluginDirs.length > 0;
  const activeDir = hasFsCopy ? fsDir : pluginDirs[0] || '';
  const activeSource = hasFsCopy ? 'filesystem' : pluginDirs.length > 0 ? 'dsh-plugin' : 'none';
  const removeFsCmd =
    platform === 'win32'
      ? `Remove-Item -Recurse -Force "${fsDir}"`
      : `rm -rf "${fsDir}"`;
  const cleanupHint = hasDualCopy
    ? `检测到双副本并存：当前生效的是文件系统副本 ${fsDir}（rank=500），会覆盖插件副本 ${pluginDirs[0]}（rank=600）。` +
      `建议二选一保留：① 保留插件版 → 执行 ${removeFsCmd} 移除手动副本；② 保留文件系统版 → 在 DSH 插件页卸载 dsbot-hive 插件`
    : '';
  return {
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
        pendingUpdate: false,
        versionMismatch: false,
        needsRestart: false,
        needsRelogin: false,
        dsBotToolsReady: true,
        mode: 'session-observed',
        profile: '',
        reasons: ['当前会话已直接验证具备 DS Bot 运行时工具能力，无需重启或重新登录'],
        nextAction: 'DS Bot 已在当前客户端生效且无需重启或重新登录，直接继续下一阶段。',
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
      pendingUpdate: false,
      versionMismatch: false,
      needsRestart: false,
      needsRelogin: false,
      dsBotToolsReady: false,
      mode: 'none',
      profile: '',
      reasons: ['未在 DeepSeek Harness profile 中检测到已安装的 ds-bot 插件'],
      nextAction: '请先在 DeepSeek Harness 左侧「插件 → + 添加插件」安装 ds-bot（>= 0.4.12），装完再运行一次动态检测。',
    };
  }

  const cmpBase = cmpSemverSimple(found.installedVersion, minVersion);
  const baselineOk = cmpBase !== null && cmpBase >= 0;

  // 绝不读取密钥内容，仅读非敏感运行态元数据
  const lockPath = joinPlatformPath(platform, found.botHome, 'state.lock');
  const lockData = readJsonQuiet(lockPath, fsMod);
  const lockReleased = lockData?.released === true;
  const lockPid = lockData && Number.isSafeInteger(Number(lockData.pid)) ? Number(lockData.pid) : null;
  const lockAlive = Boolean(lockData && !lockReleased && lockPid && isPidAlive(lockPid));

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
    mainBotCount,
    pendingUpdate,
    versionMismatch,
    dsBotToolsReady: Boolean(dsBotToolsReady),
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
      needsRelogin: false,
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
      needsRelogin: false,
      reasons: restartReasons,
      nextAction: restartHint,
    };
  }

  if (lockAlive || dsBotToolsReady) {
    const activeEvidence = lockAlive
      ? `bot/state.lock 持有存活进程 PID ${lockPid}`
      : '当前会话已实证具备 DS Bot 运行时工具';
    return {
      ...baseResult,
      ok: true,
      status: 'active_ready',
      needsRestart: false,
      needsRelogin: false,
      reasons: [
        `ds-bot ${found.installedVersion} 已在当前宿主中生效运行（${activeEvidence}），无待重载升级标记且无需重新登录`,
      ],
      nextAction: '已生效且无需重启、无需退出托盘、无需重新登录，直接继续下一阶段。',
    };
  }

  return {
    ...baseResult,
    ok: false,
    status: 'restart_required',
    needsRestart: true,
    needsRelogin: false,
    reasons: [
      `ds-bot ${found.installedVersion} 已落盘并登记，但未检测到存活的运行态锁（bot/state.lock 缺失或持有进程未存活），说明尚未在当前宿主中热加载激活`,
    ],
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
} = {}) {
  const dshRoots = getDshCandidateRoots({ platform, homeDir, env });
  for (const root of dshRoots) {
    const rtPath = joinPlatformPath(platform, root, 'dsh-runtimes', 'dsh-primary-runtime', 'runtime.json');
    const rt = readJsonQuiet(rtPath, fsMod);
    if (rt?.desktopVersion && parseSemverFull(rt.desktopVersion)) {
      return String(rt.desktopVersion).trim();
    }
    if (rt?.version && parseSemverFull(rt.version)) {
      return String(rt.version).trim();
    }
  }
  const fb = String(fallbackVersion || '').trim();
  const m = /(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)/.exec(fb);
  return m ? m[1] : '';
}

/**
 * 升级顺序铁律与旧插件混搭检测（preflight.mjs 与 update.mjs 共用）：
 * 1) 读取当前 DSH host 版本与各 profile 下已安装的第三方插件（ds-bot 及其他非 @deepseek-ai/* 插件）
 * 2) 拦截旧版 ds-bot（< 0.4.12，尤其 0.3.x 这类无 engines.dsh、peer 全 * 不会触发跳过而可能引发新 host 崩溃的旧版）
 * 3) 拦截 engines.dsh 或 @deepseek-ai/dsh-* peerDependencies 声明范围与当前 DSH 版本不兼容的旧插件
 */
export function detectPluginCompatibility({
  platform = process.platform,
  homeDir = os.homedir(),
  env = process.env,
  fsMod = fs,
  dshVersion = '',
  minDsBotVersion = '0.4.12',
} = {}) {
  const resolvedDshVersion =
    (dshVersion && parseSemverFull(dshVersion) ? parseSemverFull(dshVersion).raw : '') ||
    detectDshHostVersion({ platform, homeDir, env, fsMod, fallbackVersion: dshVersion });

  const upgradeOrderHint =
    '严格按顺序升级：① 先把 DeepSeek Harness 升到最新并重启 → ② 紧接着把 ds-bot 插件升到兼容的最新版（>= 0.4.12，当前 0.4.13）→ ③ 把其他第三方插件一并升到与当前 DSH 兼容的版本或卸载 → ④ 核对版本与运行态。禁止在旧 DSH 上先装新版插件，也不要把新 DSH 与旧插件长期混搭。' +
    (platform === 'win32'
      ? '（Windows 重启注意：点窗口右上角 × 只会缩进托盘，必须右键右下角托盘小鲸鱼图标点「退出 DeepSeek Harness」再重开。）'
      : '（Windows 用户重启请右键右下角系统托盘图标点「退出 DeepSeek Harness」，勿只点右上角 ×。）');

  const dshRoots = getDshCandidateRoots({ platform, homeDir, env });
  const checkedPlugins = [];
  const legacyDsBot = [];
  const incompatible = [];
  const blocking = [];
  const seenKey = new Set();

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
          enginesDsh: enginesDsh || null,
          dshPeers,
          compatible: true,
        };

        // 1. 强拦截旧版 ds-bot（< 0.4.12，尤其 0.3.x 无 engines.dsh、peer 全 * 不会触发跳过而可能引发新 host 崩溃）
        if (name === 'ds-bot' && version) {
          const cmp = compareSemverFull(version, minDsBotVersion);
          if (cmp !== null && cmp < 0) {
            entry.compatible = false;
            const allWildcardPeers =
              Object.keys(dshPeers).length === 0 || Object.values(dshPeers).every((v) => v === '*');
            const detail =
              `检测到旧版 ds-bot@${version}（低于基线 ${minDsBotVersion}` +
              `${!enginesDsh && allWildcardPeers ? '，且无 engines.dsh 声明、peerDependencies 全为 *，不会被新 DSH 自动跳过，加载后可能引发原生模块初始化崩溃/闪退' : ''}）`;
            const item = {
              code: 'E-DSBOT-LEGACY-MIX',
              plugin: name,
              version,
              profile: prof,
              hostVersion: resolvedDshVersion || 'unknown',
              reason: detail,
            };
            legacyDsBot.push(item);
            blocking.push({
              code: 'E-DSBOT-LEGACY-MIX',
              msg: `${detail}。${upgradeOrderHint}`,
            });
          }
        }

        // 2. 检查 engines.dsh 与当前 DSH host 版本兼容性
        if (resolvedDshVersion && enginesDsh) {
          const ok = satisfiesSemverRange(resolvedDshVersion, enginesDsh);
          if (ok === false) {
            entry.compatible = false;
            const detail = `插件 ${name}@${entry.version} 声明 engines.dsh="${enginesDsh}"，与当前 DeepSeek Harness ${resolvedDshVersion} 不兼容（混搭可能被跳过或导致闪退）`;
            incompatible.push({
              code: 'E-PLUGIN-INCOMPATIBLE',
              plugin: name,
              version: entry.version,
              profile: prof,
              field: 'engines.dsh',
              declaredRange: enginesDsh,
              hostVersion: resolvedDshVersion,
              reason: detail,
            });
            blocking.push({
              code: 'E-PLUGIN-INCOMPATIBLE',
              msg: `${detail}。${upgradeOrderHint}`,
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
              const detail = `插件 ${name}@${entry.version} 声明 ${peerName}="${peerRange}"，与当前 DeepSeek Harness ${resolvedDshVersion} 不兼容（混搭可能被跳过或导致闪退）`;
              incompatible.push({
                code: 'E-PLUGIN-INCOMPATIBLE',
                plugin: name,
                version: entry.version,
                profile: prof,
                field: `peerDependencies.${peerName}`,
                declaredRange: peerRange,
                hostVersion: resolvedDshVersion,
                reason: detail,
              });
              blocking.push({
                code: 'E-PLUGIN-INCOMPATIBLE',
                msg: `${detail}。${upgradeOrderHint}`,
              });
              break;
            }
          }
        }

        checkedPlugins.push(entry);
      }
    }
  }

  return {
    ok: blocking.length === 0,
    dshVersion: resolvedDshVersion,
    minDsBotVersion,
    checkedPlugins,
    legacyDsBot,
    incompatible,
    blocking,
    upgradeOrderHint,
  };
}
