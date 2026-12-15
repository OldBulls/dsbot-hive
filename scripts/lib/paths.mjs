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
        warnings: ['用户主目录包含空格，已自动改用 /Users/Shared 下独立目录（创建后自动设 chmod 700 仅当前用户可读）'],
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
