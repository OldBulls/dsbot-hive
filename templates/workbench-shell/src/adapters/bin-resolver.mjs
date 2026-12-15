import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function defaultCommonDirs(platform = process.platform, homeDir = os.homedir()) {
  if (platform === 'darwin') {
    return ['/opt/homebrew/bin', '/usr/local/bin', path.join(homeDir, '.local', 'bin')];
  }
  if (platform === 'win32') {
    return [
      path.join(homeDir, 'AppData', 'Local', 'Microsoft', 'WinGet', 'Links'),
      path.join(homeDir, '.local', 'bin'),
      'C:\\Program Files\\ffmpeg\\bin',
    ];
  }
  return ['/usr/local/bin', '/usr/bin', path.join(homeDir, '.local', 'bin')];
}

export function isExecutableFile(absPath, platform = process.platform) {
  if (!absPath || typeof absPath !== 'string') return false;
  try {
    const st = fs.statSync(absPath);
    if (!st.isFile()) return false;
    if (platform !== 'win32') {
      fs.accessSync(absPath, fs.constants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

function candidateNames(name, platform) {
  const base = String(name || '').trim();
  if (!base) return [];
  if (platform === 'win32') {
    if (/\.(exe|cmd|bat)$/i.test(base)) return [base];
    return [base, `${base}.exe`, `${base}.cmd`];
  }
  return [base];
}

/**
 * §1.4 P0-4 四步可执行文件解析（ffprobe / ego-browser 通用）：
 * 1) 配置绝对路径存在且可执行 → ok（source: 'config'）
 * 2) process.env.PATH 中找到 → ok（source: 'path'）
 * 3) 常见安装目录命中 → 报 not_reachable（不自动采用，仅判因）
 * 4) 均未命中 → 报 not_installed
 */
export function resolveExecutable(name, configuredPath = '', opts = {}) {
  const platform = opts.platform || process.platform;
  const homeDir = opts.homeDir || os.homedir();
  const envPath = opts.envPath !== undefined ? String(opts.envPath || '') : String(process.env.PATH || '');
  const commonDirs = Array.isArray(opts.commonDirs) ? opts.commonDirs : defaultCommonDirs(platform, homeDir);
  const checkExec = typeof opts.isExecutable === 'function' ? opts.isExecutable : (p) => isExecutableFile(p, platform);
  const pathSep = opts.pathDelimiter || (platform === 'win32' ? ';' : ':');
  const names = candidateNames(name, platform);

  // Step 1: configured absolute path
  const rawCfg = String(configuredPath || '').trim();
  if (rawCfg && path.isAbsolute(rawCfg) && checkExec(rawCfg)) {
    return { ok: true, status: 'ok', path: rawCfg, detectedPath: rawCfg, source: 'config' };
  }

  // Step 2: PATH lookup
  const pathDirs = envPath
    .split(pathSep)
    .map((d) => d.trim())
    .filter(Boolean);
  for (const dir of pathDirs) {
    for (const nm of names) {
      const cand = path.join(dir, nm);
      if (checkExec(cand)) {
        return { ok: true, status: 'ok', path: cand, detectedPath: cand, source: 'path' };
      }
    }
  }

  // Step 3: common dirs (diagnostic only; NEVER auto-adopt)
  for (const dir of commonDirs) {
    if (!dir) continue;
    for (const nm of names) {
      const cand = path.join(dir, nm);
      if (checkExec(cand)) {
        return { ok: false, status: 'not_reachable', path: null, detectedPath: cand, source: 'common_dir' };
      }
    }
  }

  // Step 4: not installed
  return { ok: false, status: 'not_installed', path: null, detectedPath: null, source: 'none' };
}
