/**
 * dsbot-hive: 剪映 / CapCut 草稿导出跨平台安全路径校验与只读客户端探测（纯标准库，零第三方依赖）
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const DEFAULT_SKILL_ROOT = path.resolve(__dirname, '..', '..', '..');

export const PLACEHOLDER_PREFIX = '##_draftpath_placeholder_0E685133-18CE-45ED-8CB8-2904A212EC80_##';
export const MANIFEST_KIND = 'dsbot-hive.draft-export-manifest';
export const DRAFT_EXPORT_GENERATOR = 'dsbot-hive/draft-export@2.23.0';

const WIN_RESERVED_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const URL_OR_UNC_RE = /^(?:[a-z][a-z0-9+.-]*:\/\/|[\\/]{2})/i;
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
const DARWIN_SYSTEM_SYMLINKS = new Set(['/tmp', '/var', '/etc']);

/**
 * 向上查找最深已存在祖先目录并解析真实物理路径；同时扫描所有已存在祖先，拒绝用户自建符号链接目录穿越。
 */
export function resolveRealThroughExistingAncestor(absPath, fsMod = fs, platform = process.platform) {
  const resolved = path.resolve(absPath);
  const parsedRoot = path.parse(resolved).root;
  const tail = [];
  let cur = resolved;
  while (true) {
    const st = fsMod.lstatSync(cur, { throwIfNoEntry: false });
    if (st) break;
    const parent = path.dirname(cur);
    if (parent === cur) break;
    tail.unshift(path.basename(cur));
    cur = parent;
  }
  let check = cur;
  while (check && check !== parsedRoot) {
    const st = fsMod.lstatSync(check, { throwIfNoEntry: false });
    if (st && st.isSymbolicLink()) {
      const isMacSysLink = platform === 'darwin' && DARWIN_SYSTEM_SYMLINKS.has(check);
      if (!isMacSysLink) {
        return { symlinkAncestor: check, realPath: null };
      }
    }
    const parent = path.dirname(check);
    if (parent === check) break;
    check = parent;
  }
  let realBase = cur;
  try {
    realBase = fsMod.realpathSync(cur);
  } catch {
    realBase = cur;
  }
  return {
    symlinkAncestor: null,
    realPath: tail.length > 0 ? path.join(realBase, ...tail) : realBase,
  };
}

export function makeDeError(code, message, exitCode = 1, extra = null) {
  const err = new Error(message);
  err.code = code;
  err.exitCode = exitCode;
  if (extra && typeof extra === 'object') Object.assign(err, extra);
  return err;
}

function normCase(p, platform = process.platform) {
  const clean = path.resolve(p);
  return platform === 'win32' ? clean.toLowerCase() : clean;
}

function isSameOrAncestor(candidateDir, targetPath, platform = process.platform) {
  const a = normCase(candidateDir, platform);
  const b = normCase(targetPath, platform);
  if (a === b) return true;
  const rel = path.relative(a, b);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * 校验 CLI 路径安全性：允许 ./ 与 ../ 相对路径；拦截 URL/UNC、控制字符、ADS 冒号、尾点尾空格及 Windows 保留设备名。
 */
export function assertSafeDraftPath(rawPath, label = 'path', opts = {}) {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw makeDeError('DE_UNSAFE_PATH', `${label} 路径不能为空`, 2);
  }
  if (URL_OR_UNC_RE.test(rawPath)) {
    throw makeDeError('DE_UNSAFE_PATH', `${label} 禁止使用 URL 或 UNC 网络路径`, 2);
  }
  if (CONTROL_CHAR_RE.test(rawPath)) {
    throw makeDeError('DE_UNSAFE_PATH', `${label} 包含非法控制字符`, 2);
  }
  const normalized = rawPath.replace(/\\/g, '/');
  const parts = normalized.split('/').filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const seg = parts[i];
    if (i === 0 && /^[A-Za-z]:$/.test(seg)) continue;
    if (seg === '.' || seg === '..') continue;
    if (seg.includes(':')) {
      throw makeDeError('DE_UNSAFE_PATH', `${label} 包含禁止的冒号/ADS 流段`, 2);
    }
    if (/[. ]$/.test(seg) || WIN_RESERVED_RE.test(seg)) {
      throw makeDeError('DE_UNSAFE_PATH', `${label} 包含保留设备名或非法尾空格/句点`, 2);
    }
  }
  const cwd = opts.cwd || process.cwd();
  return path.resolve(cwd, rawPath);
}

/**
 * 防止输出目录指向文件系统根目录、家目录、技能安装目录或任一输入媒体本身/父祖先目录。
 */
export function assertSafeOutputDir(
  absOutDir,
  { inputPaths = [], skillRoot = DEFAULT_SKILL_ROOT, homedir = os.homedir(), platform = process.platform, fsMod = fs } = {},
) {
  const resolved = path.resolve(absOutDir);
  const anc = resolveRealThroughExistingAncestor(resolved, fsMod, platform);
  if (anc.symlinkAncestor) {
    throw makeDeError('DE_UNSAFE_PATH', `输出目录祖先路径含禁止的符号链接：${path.basename(anc.symlinkAncestor)}`, 2);
  }
  const realResolved = anc.realPath || resolved;
  const parsedRoot = path.parse(realResolved).root;
  if (normCase(resolved, platform) === normCase(path.parse(resolved).root, platform) || normCase(realResolved, platform) === normCase(parsedRoot, platform)) {
    throw makeDeError('DE_UNSAFE_PATH', '输出目录不能指向文件系统根目录', 2);
  }
  if (homedir) {
    const realHome = resolveRealThroughExistingAncestor(homedir, fsMod, platform).realPath || path.resolve(homedir);
    if (normCase(resolved, platform) === normCase(homedir, platform) || normCase(realResolved, platform) === normCase(realHome, platform)) {
      throw makeDeError('DE_UNSAFE_PATH', '输出目录不能指向用户家目录', 2);
    }
  }
  if (skillRoot) {
    const realSkill = resolveRealThroughExistingAncestor(skillRoot, fsMod, platform).realPath || path.resolve(skillRoot);
    if (
      isSameOrAncestor(resolved, skillRoot, platform) ||
      isSameOrAncestor(skillRoot, resolved, platform) ||
      isSameOrAncestor(realResolved, realSkill, platform) ||
      isSameOrAncestor(realSkill, realResolved, platform)
    ) {
      throw makeDeError('DE_UNSAFE_PATH', '输出目录不能指向、覆盖或落入技能安装目录', 2);
    }
  }
  for (const inPath of inputPaths) {
    if (!inPath) continue;
    const realIn = resolveRealThroughExistingAncestor(inPath, fsMod, platform).realPath || path.resolve(inPath);
    if (isSameOrAncestor(resolved, inPath, platform) || isSameOrAncestor(realResolved, realIn, platform)) {
      throw makeDeError('DE_UNSAFE_PATH', '输出目录不能与输入文件路径相同或为其父祖先目录', 2);
    }
  }
  return resolved;
}

export function assertNoSymlinkFile(absPath, label = 'input', fsMod = fs) {
  const st = fsMod.lstatSync(absPath, { throwIfNoEntry: false });
  if (!st) {
    throw makeDeError('DE_INPUT_NOT_FOUND', `${label} 不存在：${path.basename(absPath)}`, 1);
  }
  if (st.isSymbolicLink()) {
    throw makeDeError('DE_SYMLINK_FORBIDDEN', `${label} 禁止为符号链接：${path.basename(absPath)}`, 1);
  }
  if (!st.isFile()) {
    throw makeDeError('DE_INPUT_NOT_FOUND', `${label} 不是普通文件：${path.basename(absPath)}`, 1);
  }
  return absPath;
}

export function assertNoSymlinkInTree(absDir, label = 'dir', fsMod = fs) {
  const rootSt = fsMod.lstatSync(absDir, { throwIfNoEntry: false });
  if (!rootSt) {
    throw makeDeError('DE_INPUT_NOT_FOUND', `${label} 目录不存在`, 1);
  }
  if (rootSt.isSymbolicLink()) {
    throw makeDeError('DE_SYMLINK_FORBIDDEN', `${label} 禁止为符号链接`, 1);
  }
  if (!rootSt.isDirectory()) {
    throw makeDeError('DE_INPUT_NOT_FOUND', `${label} 不是目录`, 1);
  }
  const stack = [absDir];
  while (stack.length > 0) {
    const cur = stack.pop();
    const entries = fsMod.readdirSync(cur);
    for (const name of entries) {
      const full = path.join(cur, name);
      const st = fsMod.lstatSync(full, { throwIfNoEntry: false });
      if (!st) continue;
      if (st.isSymbolicLink()) {
        throw makeDeError('DE_SYMLINK_FORBIDDEN', `草稿目录内禁止符号链接：${name}`, 1);
      }
      if (st.isDirectory()) stack.push(full);
    }
  }
  return absDir;
}

export function probeFfprobe({ ffprobeBin = '', execFileSyncFn = execFileSync } = {}) {
  const bin = ffprobeBin || 'ffprobe';
  try {
    const out = execFileSyncFn(bin, ['-version'], {
      encoding: 'utf8',
      timeout: 8000,
      windowsHide: true,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const firstLine = String(out || '').split(/\r?\n/)[0] || '';
    const m = firstLine.match(/ffprobe\s+version\s+([^\s]+)/i);
    return { available: true, bin, version: m ? m[1] : firstLine.trim() || 'unknown' };
  } catch (err) {
    return { available: false, bin, version: null, errorCode: err?.code || 'FAILED' };
  }
}

function readMacAppPlist(appPath, { fsMod = fs, execFileSyncFn = execFileSync } = {}) {
  const plistPath = path.posix.join(appPath, 'Contents', 'Info.plist');
  let raw = '';
  try {
    raw = fsMod.readFileSync(plistPath, 'utf8');
  } catch {
    return { bundleId: null, version: null, build: null };
  }
  const extractXml = (key) => {
    const re = new RegExp(`<key>${key}</key>\\s*<string>([^<]+)</string>`);
    const m = raw.match(re);
    return m ? m[1].trim() : null;
  };
  let shortVer = extractXml('CFBundleShortVersionString');
  let build = extractXml('CFBundleVersion');
  let bundleId = extractXml('CFBundleIdentifier');
  if (!shortVer && !bundleId && raw.startsWith('bplist')) {
    try {
      const jsonText = execFileSyncFn('plutil', ['-convert', 'json', '-o', '-', plistPath], {
        encoding: 'utf8',
        timeout: 5000,
        windowsHide: true,
        shell: false,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const parsed = JSON.parse(jsonText);
      shortVer = parsed.CFBundleShortVersionString || null;
      build = parsed.CFBundleVersion || null;
      bundleId = parsed.CFBundleIdentifier || null;
    } catch {
      /* fallback null */
    }
  }
  const version = shortVer && build ? `${shortVer}(${build})` : (shortVer || build || null);
  return { bundleId, version, build };
}

function dirExistsReadOnly(p, fsMod = fs) {
  if (!p) return false;
  try {
    const st = fsMod.statSync(p, { throwIfNoEntry: false });
    return Boolean(st && st.isDirectory());
  } catch {
    return false;
  }
}

function fileOrDirExistsReadOnly(p, fsMod = fs) {
  if (!p) return false;
  try {
    const st = fsMod.statSync(p, { throwIfNoEntry: false });
    return Boolean(st && (st.isDirectory() || st.isFile()));
  } catch {
    return false;
  }
}

function probeSingleClient(clientKey, { platform, homedir, env, overrideRoot, fsMod, execFileSyncFn }) {
  const isJianying = clientKey === 'jianying';
  let appCandidates = [];
  let defaultRoot = null;

  if (platform === 'darwin') {
    appCandidates = isJianying
      ? [
          '/Applications/VideoFusion-macOS.app',
          '/Applications/JianyingPro.app',
          path.posix.join(homedir, 'Applications', 'VideoFusion-macOS.app'),
          path.posix.join(homedir, 'Applications', 'JianyingPro.app'),
        ]
      : [
          '/Applications/CapCut.app',
          path.posix.join(homedir, 'Applications', 'CapCut.app'),
        ];
    defaultRoot = path.posix.join(
      homedir,
      'Movies',
      isJianying ? 'JianyingPro' : 'CapCut',
      'User Data',
      'Projects',
      'com.lveditor.draft',
    );
  } else if (platform === 'win32') {
    const localAppData = env?.LOCALAPPDATA || path.win32.join(homedir, 'AppData', 'Local');
    const progFiles = env?.PROGRAMFILES || 'C:\\Program Files';
    const appDirName = isJianying ? 'JianyingPro' : 'CapCut';
    const exeName = isJianying ? 'JianyingPro.exe' : 'CapCut.exe';
    appCandidates = [
      path.win32.join(localAppData, appDirName, 'Apps', exeName),
      path.win32.join(progFiles, appDirName, exeName),
    ];
    defaultRoot = path.win32.join(localAppData, appDirName, 'User Data', 'Projects', 'com.lveditor.draft');
  }

  let appPath = null;
  for (const cand of appCandidates) {
    if (fileOrDirExistsReadOnly(cand, fsMod)) {
      appPath = cand;
      break;
    }
  }

  let bundleId = null;
  let version = null;
  let sandboxed = false;
  if (appPath && platform === 'darwin') {
    const meta = readMacAppPlist(appPath, { fsMod, execFileSyncFn });
    bundleId = meta.bundleId;
    version = meta.version;
    sandboxed = bundleId === 'com.lemon.lvpro' || appPath.endsWith('VideoFusion-macOS.app');
  }

  const draftsRoot = overrideRoot || defaultRoot;
  const draftsRootExists = dirExistsReadOnly(draftsRoot, fsMod);

  return {
    appInstalled: Boolean(appPath),
    appPath,
    bundleId,
    version,
    sandboxed,
    draftsRoot,
    draftsRootExists,
  };
}

/**
 * 纯只读探测三系统剪映/CapCut 安装、默认草稿根与 ffprobe 可用性（零写入、零读取既有草稿内容）。
 */
export function probeDraftClients({
  target = 'auto',
  draftsRoot = '',
  ffprobeBin = '',
  fsMod = fs,
  execFileSyncFn = execFileSync,
  platform = process.platform,
  env = process.env,
  homedir = os.homedir(),
} = {}) {
  const ffprobe = probeFfprobe({ ffprobeBin, execFileSyncFn });
  const jyOverride = target === 'jianying' || target === 'auto' ? draftsRoot : '';
  const ccOverride = target === 'capcut' ? draftsRoot : '';
  const jianying = probeSingleClient('jianying', {
    platform,
    homedir,
    env,
    overrideRoot: jyOverride,
    fsMod,
    execFileSyncFn,
  });
  const capcut = probeSingleClient('capcut', {
    platform,
    homedir,
    env,
    overrideRoot: ccOverride,
    fsMod,
    execFileSyncFn,
  });

  const isDesktopOs = platform === 'darwin' || platform === 'win32';
  const targetClient = target === 'capcut' ? capcut : jianying;
  const installToDraftsSupported = Boolean(
    (isDesktopOs && (target === 'auto' ? (jianying.draftsRootExists || capcut.draftsRootExists) : targetClient.draftsRootExists)) ||
      (draftsRoot && dirExistsReadOnly(draftsRoot, fsMod)),
  );

  return {
    ok: true,
    optional: true,
    platform,
    target,
    installToDraftsSupported,
    portableOutDirSupported: true,
    ffprobe,
    clients: { jianying, capcut },
    recommendedMode: 'portable-out-dir',
  };
}
