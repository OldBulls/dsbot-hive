/**
 * dsbot-hive 2.17.0: 外置可选人像抠像 —— 跨平台路径净化、私密目录/ACL 复核、Python 3.11/3.12 精选、
 * FFmpeg >= 5.1 与 5 项编解码器探测、以及独立私密 venv 隔离安装与并发锁。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ensurePrivateDir, hardenPrivate, privateStatus } from '../private-fs.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SKILL_ROOT = path.resolve(HERE, '..', '..', '..');
export const VENV_LOCK_PATH = path.join(SKILL_ROOT, 'assets', 'portrait-matting', 'venv-lock.json');
export const MODELS_LOCK_PATH = path.join(SKILL_ROOT, 'assets', 'portrait-matting', 'models.lock.json');
export const WORKER_SCRIPT_PATH = path.join(HERE, 'matting_worker.py');

export const EXIT_OK = 0;
export const EXIT_GATE_FAIL = 1;
export const EXIT_BAD_ARGS = 2;
export const EXIT_FFMPEG_MISSING = 3;

const WIN_RESERVED_BASENAME_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\..*)?$/i;
const LOCK_STALE_MS = 2 * 60 * 60 * 1000;

export function makeMattingError(code, message, exitCode = EXIT_GATE_FAIL, extra = {}) {
  const err = new Error(message);
  err.code = code;
  err.exitCode = exitCode;
  Object.assign(err, extra);
  return err;
}

export function defaultMattingHome(env = process.env) {
  if (env.HIVE_MATTING_HOME && String(env.HIVE_MATTING_HOME).trim()) {
    return path.resolve(String(env.HIVE_MATTING_HOME).trim());
  }
  return path.join(os.homedir(), '.dsbot-hive', 'portrait-matting');
}

export function venvInterpreter(venvDir, platform = process.platform) {
  return platform === 'win32'
    ? path.win32.join(venvDir, 'Scripts', 'python.exe')
    : path.posix.join(venvDir, 'bin', 'python');
}

/**
 * 跨平台路径净化：拦截 URL、UNC、NUL/控制符、Windows ADS、Windows 保留设备名与段尾空格/句点。
 */
export function validateSafePath(rawPath, { platform = process.platform, label = '路径' } = {}) {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw makeMattingError('MATTING_UNSAFE_PATH', `${label}不能为空`, EXIT_BAD_ARGS);
  }
  const p = rawPath;
  if (/[\x00-\x1f\x7f]/.test(p)) {
    throw makeMattingError('MATTING_UNSAFE_PATH', `${label}包含 NUL 或控制字符`, EXIT_BAD_ARGS);
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(p) || /^(?:\\\\|\/\/)/.test(p)) {
    throw makeMattingError('MATTING_UNSAFE_PATH', `${label}禁止 URL 或 UNC 网络路径：${p}`, EXIT_BAD_ARGS);
  }
  if (platform === 'win32') {
    const rest = /^[A-Za-z]:/.test(p) ? p.slice(2) : p;
    if (rest.includes(':')) {
      throw makeMattingError('MATTING_UNSAFE_PATH', `Windows ${label}禁止 NTFS 备用数据流（ADS）：${p}`, EXIT_BAD_ARGS);
    }
    const segs = rest.split(/[\\/]+/).filter(Boolean);
    for (const seg of segs) {
      if (seg === '.' || seg === '..') continue;
      if (WIN_RESERVED_BASENAME_RE.test(seg)) {
        throw makeMattingError('MATTING_UNSAFE_PATH', `Windows ${label}命中保留设备名：${seg}`, EXIT_BAD_ARGS);
      }
      if (/[ .]$/.test(seg)) {
        throw makeMattingError('MATTING_UNSAFE_PATH', `Windows ${label}段尾禁止空格或句点：${seg}`, EXIT_BAD_ARGS);
      }
    }
  }
  return p;
}

function normalizeComparePath(p, platform = process.platform, fsMod = fs) {
  let resolved = path.resolve(p);
  try {
    resolved = fsMod.realpathSync(resolved);
  } catch {
    try {
      const parent = fsMod.realpathSync(path.dirname(resolved));
      resolved = path.join(parent, path.basename(resolved));
    } catch { /* keep resolved */ }
  }
  return platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function assertNotSamePhysicalFile(a, b, { platform = process.platform, fsMod = fs } = {}) {
  if (!a || !b) return;
  if (normalizeComparePath(a, platform, fsMod) === normalizeComparePath(b, platform, fsMod)) {
    throw makeMattingError('MATTING_SAME_IN_OUT', `输出路径不得与源素材指向同一文件：${b}`, EXIT_BAD_ARGS);
  }
}

export function validateProxyEnv(env = process.env) {
  const safe = {};
  for (const key of ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy']) {
    const val = env[key];
    if (!val) continue;
    let parsed;
    try {
      parsed = new URL(String(val));
    } catch {
      throw makeMattingError('MATTING_PROXY_UNSAFE', `代理环境变量 ${key} 格式非法`, EXIT_GATE_FAIL);
    }
    if (
      !['http:', 'https:'].includes(parsed.protocol) ||
      parsed.username ||
      parsed.password ||
      (parsed.pathname && parsed.pathname !== '/') ||
      parsed.search ||
      parsed.hash
    ) {
      throw makeMattingError(
        'MATTING_PROXY_UNSAFE',
        `代理环境变量 ${key} 不安全（禁止携带凭据、非根路径或查询串）`,
        EXIT_GATE_FAIL,
      );
    }
    safe[key.toUpperCase()] = parsed.origin;
  }
  return safe;
}

export function buildSafeChildEnv(env = process.env, { online = false, mattingHome = '', platform = process.platform } = {}) {
  const keep = new Set([
    'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'SYSTEMROOT', 'WINDIR',
    'TMP', 'TEMP', 'TMPDIR', 'LANG', 'LC_ALL', 'PROGRAMDATA', 'PROGRAMFILES',
    'PATH', 'COMSPEC', 'PATHEXT',
  ]);
  const out = {};
  for (const [k, v] of Object.entries(env || {})) {
    if (v !== undefined && keep.has(k.toUpperCase())) out[k] = v;
  }
  if (platform === 'darwin') {
    const parts = (out.PATH || '').split(path.delimiter).filter(Boolean);
    for (const d of ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin']) {
      if (!parts.includes(d)) parts.push(d);
    }
    out.PATH = parts.join(path.delimiter);
  }
  if (online) {
    const proxies = validateProxyEnv(env);
    Object.assign(out, proxies);
    for (const k of ['SSL_CERT_FILE', 'REQUESTS_CA_BUNDLE']) {
      if (env[k] && path.isAbsolute(env[k]) && fs.existsSync(env[k])) out[k] = env[k];
    }
  }
  out.ORT_DISABLE_TELEMETRY = '1';
  out.HF_HUB_DISABLE_TELEMETRY = '1';
  out.HF_HUB_DISABLE_IMPLICIT_TOKEN = '1';
  out.HF_HUB_OFFLINE = online ? '0' : '1';
  out.TRANSFORMERS_OFFLINE = online ? '0' : '1';
  out.PYTHONUTF8 = '1';
  out.PYTHONDONTWRITEBYTECODE = '1';
  out.PIP_NO_INPUT = '1';
  out.PIP_DISABLE_PIP_VERSION_CHECK = '1';
  if (mattingHome) {
    out.XDG_CACHE_HOME = path.join(mattingHome, 'cache');
  }
  return out;
}

/**
 * 前置逐级 lstat 软链/Junction 守卫（覆盖从最近已有祖先至 home/venv/models 及目标文件）。
 */
export function assertSafePrivateTree(mattingHome, { extraRelPaths = [], fsMod = fs, platform = process.platform } = {}) {
  validateSafePath(mattingHome, { platform, label: '私密目录' });
  const absHome = path.resolve(mattingHome);

  // 检查从根目录到 absHome 自身链上，仅拦截位于用户 home 内或目标自身及以下部分的软链
  // （兼容 macOS /var -> /private/var 等系统根软链，同时严格拦截目标目录及其父级/子级软链）
  const homeRoot = path.resolve(os.homedir());
  const relFromUserHome = path.relative(homeRoot, absHome);
  const checkSegments = [];

  if (relFromUserHome && !relFromUserHome.startsWith('..') && !path.isAbsolute(relFromUserHome)) {
    let cur = homeRoot;
    for (const part of relFromUserHome.split(path.sep).filter(Boolean)) {
      cur = path.join(cur, part);
      checkSegments.push(cur);
    }
  } else {
    // 若自定义 --home 位于临时目录（如 /var/folders/.../dcs-tmp/matting），检查其自身及直接父目录（不误报 macOS /var）
    const parent = path.dirname(absHome);
    checkSegments.push(parent, absHome);
  }

  for (const seg of checkSegments) {
    const lst = fsMod.lstatSync(seg, { throwIfNoEntry: false });
    if (!lst) continue;
    if (lst.isSymbolicLink() || !lst.isDirectory()) {
      throw makeMattingError(
        'MATTING_UNSAFE_HOME_DIR',
        `私密目录链包含符号链接、Junction 或非目录对象：${seg}`,
        EXIT_GATE_FAIL,
      );
    }
  }

  // 检查内部子目录（venv / models / cache）以及 .hive-managed 标记
  const subDirs = ['venv', 'models', 'cache'];
  for (const sub of subDirs) {
    const subPath = path.join(absHome, sub);
    const lst = fsMod.lstatSync(subPath, { throwIfNoEntry: false });
    if (!lst) continue;
    if (lst.isSymbolicLink() || !lst.isDirectory()) {
      throw makeMattingError('MATTING_UNSAFE_HOME_DIR', `私密子目录为软链或非目录：${subPath}`, EXIT_GATE_FAIL);
    }
    if (sub === 'venv') {
      const marker = path.join(subPath, '.hive-managed');
      const mLst = fsMod.lstatSync(marker, { throwIfNoEntry: false });
      if (!mLst || mLst.isSymbolicLink() || !mLst.isFile()) {
        throw makeMattingError(
          'MATTING_UNSAFE_HOME_DIR',
          `已有 venv 目录缺少 .hive-managed 受管标记，拒绝覆盖外部环境：${subPath}`,
          EXIT_GATE_FAIL,
        );
      }
    }
  }

  for (const rel of extraRelPaths) {
    let cur = absHome;
    for (const part of String(rel).split(/[\\/]+/).filter(Boolean)) {
      cur = path.join(cur, part);
      const lst = fsMod.lstatSync(cur, { throwIfNoEntry: false });
      if (!lst) break;
      if (lst.isSymbolicLink()) {
        throw makeMattingError('MATTING_UNSAFE_HOME_DIR', `私密目录内检测到符号链接：${cur}`, EXIT_GATE_FAIL);
      }
    }
  }
  return absHome;
}

/**
 * 后置强制复核私密权限（POSIX 必须为 0700/0600，Windows 必须 privateStatus.ok === true）。
 */
export function ensureAndVerifyPrivatePath(targetPath, {
  isDir = true,
  fsMod = fs,
  platform = process.platform,
  privateStatusFn = privateStatus,
  ensurePrivateDirFn = ensurePrivateDir,
  hardenPrivateFn = hardenPrivate,
} = {}) {
  const abs = path.resolve(targetPath);
  if (isDir) {
    if (!fsMod.existsSync(abs)) {
      fsMod.mkdirSync(abs, { recursive: true, mode: 0o700 });
    }
    if (platform === 'win32') {
      const res = ensurePrivateDirFn(abs, []);
      if (!res || res.ok !== true) {
        throw makeMattingError('MATTING_UNSAFE_HOME_DIR', `无法加固 Windows 私密目录权限：${abs}`, EXIT_GATE_FAIL);
      }
    } else {
      try { fsMod.chmodSync(abs, 0o700); } catch { /* verified below */ }
    }
  } else {
    if (platform === 'win32') {
      if (!hardenPrivateFn(abs)) {
        throw makeMattingError('MATTING_UNSAFE_HOME_DIR', `无法加固 Windows 私密文件权限：${abs}`, EXIT_GATE_FAIL);
      }
    } else {
      try { fsMod.chmodSync(abs, 0o600); } catch { /* verified below */ }
    }
  }

  // 强制复核：POSIX 同时检查 fsMod.statSync 位与 privateStatus；Windows 检查 privateStatus
  const wantMode = isDir ? 0o700 : 0o600;
  if (platform !== 'win32') {
    let st;
    try { st = fsMod.statSync(abs); } catch {
      throw makeMattingError('MATTING_UNSAFE_HOME_DIR', `私密路径复核缺失：${abs}`, EXIT_GATE_FAIL);
    }
    if ((st.mode & 0o777) !== wantMode) {
      throw makeMattingError(
        'MATTING_UNSAFE_HOME_DIR',
        `私密权限复核未达标：${abs} 当前为 ${(st.mode & 0o777).toString(8)}，要求 ${wantMode.toString(8)}`,
        EXIT_GATE_FAIL,
      );
    }
  }
  const ps = privateStatusFn([abs]);
  if (!ps || ps.ok !== true) {
    throw makeMattingError(
      'MATTING_UNSAFE_HOME_DIR',
      `privateStatus 权限复核失败：${abs}（${ps?.warning || ps?.detail || 'unverified'}）`,
      EXIT_GATE_FAIL,
    );
  }
  return true;
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === 'EPERM';
  }
}

export function acquireSetupLock(mattingHome, { fsMod = fs, platform = process.platform } = {}) {
  const lockPath = path.join(mattingHome, '.setup.lock');
  const payload = JSON.stringify({ pid: process.pid, startedAt: Date.now() }) + '\n';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fsMod.openSync(lockPath, 'wx', 0o600);
      try {
        fsMod.writeFileSync(fd, payload, 'utf8');
      } finally {
        fsMod.closeSync(fd);
      }
      if (platform !== 'win32') {
        try { fsMod.chmodSync(lockPath, 0o600); } catch { /* ignore */ }
      }
      return lockPath;
    } catch (err) {
      if (err?.code !== 'EEXIST') {
        throw makeMattingError('MATTING_UNSAFE_HOME_DIR', `无法创建安装锁：${err.message}`, EXIT_GATE_FAIL);
      }
      let existing = null;
      try { existing = JSON.parse(fsMod.readFileSync(lockPath, 'utf8')); } catch { /* stale */ }
      const ageMs = existing?.startedAt ? Date.now() - Number(existing.startedAt) : Infinity;
      const alive = existing && isPidAlive(Number(existing.pid)) && ageMs < LOCK_STALE_MS;
      if (alive) {
        throw makeMattingError(
          'MATTING_CONCURRENT_LOCK',
          `另一 setup 进程（PID ${existing.pid}）正在操作 ${mattingHome}，请等待其完成后重试`,
          EXIT_GATE_FAIL,
        );
      }
      try { fsMod.unlinkSync(lockPath); } catch { /* race */ }
    }
  }
  throw makeMattingError('MATTING_CONCURRENT_LOCK', `无法获取安装锁：${lockPath}`, EXIT_GATE_FAIL);
}

export function releaseSetupLock(lockPath, { fsMod = fs } = {}) {
  if (!lockPath) return;
  try { fsMod.unlinkSync(lockPath); } catch { /* ignore */ }
}

function isAcceptableExecutable(binPath, platform) {
  if (!binPath) return false;
  if (platform === 'win32') {
    if (/\.(?:cmd|bat|ps1)$/i.test(binPath)) return false;
    return /\.exe$/i.test(binPath);
  }
  return true;
}

function resolveNativeBinary(name, { explicitPath = '', env = process.env, platform = process.platform, fsMod = fs, execFileSyncFn = execFileSync } = {}) {
  const candidates = [];
  if (explicitPath) {
    candidates.push(String(explicitPath).trim());
  } else {
    const finder = platform === 'win32' ? 'where.exe' : 'which';
    const target = platform === 'win32' ? `${name}.exe` : name;
    try {
      const out = execFileSyncFn(finder, [target], { encoding: 'utf8', shell: false, windowsHide: true, timeout: 5000 });
      for (const line of String(out || '').split(/\r?\n/)) {
        const p = line.trim();
        if (p) candidates.push(p);
      }
    } catch { /* fallback */ }
    if (platform !== 'win32') {
      for (const d of ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin']) {
        const p = path.join(d, name);
        if (fsMod.existsSync(p)) candidates.push(p);
      }
    }
  }

  const seen = new Set();
  for (const cand of candidates) {
    if (!cand || seen.has(cand)) continue;
    seen.add(cand);
    if (!isAcceptableExecutable(cand, platform)) continue;
    try {
      const out = execFileSyncFn(cand, ['-version'], { encoding: 'utf8', shell: false, windowsHide: true, timeout: 5000 });
      const text = String(out || '');
      if (text.trim()) return { ok: true, bin: cand, versionOutput: text };
    } catch { /* next */ }
  }
  return { ok: false, bin: null, versionOutput: '' };
}

export function parseFfmpegMin51(versionOutput) {
  const text = String(versionOutput || '');
  const firstLine = text.split(/\r?\n/)[0]?.trim() || '';
  const mVer = firstLine.match(/^ffmpeg version n?(\d+)\.(\d+)/i);
  if (mVer) {
    const maj = Number(mVer[1]);
    const min = Number(mVer[2]);
    return { version: `${maj}.${min}`, meetsMin51: maj > 5 || (maj === 5 && min >= 1) };
  }
  // Nightly build (e.g. N-117xxx-g...): fallback to libavutil >= 57.28 (FFmpeg 5.1)
  const mUtil = text.match(/libavutil\s+(\d+)\.\s*(\d+)\./i);
  if (mUtil) {
    const uMaj = Number(mUtil[1]);
    const uMin = Number(mUtil[2]);
    const ok = uMaj > 57 || (uMaj === 57 && uMin >= 28);
    return { version: firstLine.split(/\s+/)[2] || firstLine, meetsMin51: ok };
  }
  return { version: firstLine || null, meetsMin51: false };
}

/**
 * 纯只读探测本机原生 ffmpeg/ffprobe 版本（>=5.1）与 5 项核心编解码器能力。
 */
export function probeMediaTools({
  ffmpegBin = '',
  ffprobeBin = '',
  env = process.env,
  platform = process.platform,
  fsMod = fs,
  execFileSyncFn = execFileSync,
} = {}) {
  const ff = ffmpegBin === '__NONE__'
    ? { ok: false, bin: null, versionOutput: '' }
    : resolveNativeBinary('ffmpeg', { explicitPath: ffmpegBin, env, platform, fsMod, execFileSyncFn });
  const fp = ffprobeBin === '__NONE__'
    ? { ok: false, bin: null, versionOutput: '' }
    : resolveNativeBinary('ffprobe', { explicitPath: ffprobeBin, env, platform, fsMod, execFileSyncFn });

  let ffmpegVersion = null;
  let ffmpegMeetsMin51 = false;
  const codecs = {
    vp9AlphaEncoder: false,
    vp9AlphaDecoder: false,
    h264Encoder: false,
    proresEncoder: false,
    opusEncoder: false,
  };

  if (ff.ok) {
    const parsed = parseFfmpegMin51(ff.versionOutput);
    ffmpegVersion = parsed.version;
    ffmpegMeetsMin51 = parsed.meetsMin51;
    try {
      const enc = String(execFileSyncFn(ff.bin, ['-hide_banner', '-encoders'], { encoding: 'utf8', shell: false, windowsHide: true, timeout: 8000 }) || '');
      codecs.vp9AlphaEncoder = /\blibvpx-vp9\b/.test(enc);
      codecs.h264Encoder = /\blibx264\b/.test(enc);
      codecs.proresEncoder = /\bprores_ks\b/.test(enc);
      codecs.opusEncoder = /\blibopus\b/.test(enc);
    } catch { /* keep false */ }
    try {
      const dec = String(execFileSyncFn(ff.bin, ['-hide_banner', '-decoders'], { encoding: 'utf8', shell: false, windowsHide: true, timeout: 8000 }) || '');
      codecs.vp9AlphaDecoder = /\blibvpx-vp9\b/.test(dec);
    } catch { /* keep false */ }
  }

  return {
    ffmpeg: ff.ok,
    ffprobe: fp.ok,
    ffmpegBin: ff.bin,
    ffprobeBin: fp.bin,
    ffmpegVersion,
    ffmpegMeetsMin51,
    codecs,
  };
}

export function probeHardware(mattingHome, { fsMod = fs, osMod = os } = {}) {
  let checkDir = path.resolve(mattingHome);
  while (!fsMod.existsSync(checkDir) && checkDir !== path.dirname(checkDir)) {
    checkDir = path.dirname(checkDir);
  }
  let freeDiskGiB = null;
  try {
    const s = fsMod.statfsSync(checkDir);
    freeDiskGiB = Math.floor(((Number(s.bavail) * Number(s.bsize)) / (1024 ** 3)) * 10) / 10;
  } catch { /* null */ }
  return {
    platform: process.platform,
    arch: process.arch,
    cores: osMod.cpus().length,
    ramGiB: Math.floor((osMod.totalmem() / (1024 ** 3)) * 10) / 10,
    freeDiskGiB,
  };
}

/**
 * 只读发现 64 位 Python 3.11 / 3.12（过滤 3.14/3.15 与 WindowsApps 商店桩）。
 */
export function findCompatiblePython({
  explicitPython = '',
  env = process.env,
  platform = process.platform,
  fsMod = fs,
  execFileSyncFn = execFileSync,
} = {}) {
  const probeSnippet = 'import sys,json;print(json.dumps([sys.executable,sys.version.split()[0],sys.maxsize>2**32]))';
  const inspectBin = (bin, args = [], source = 'system') => {
    if (!bin || /[\\/]WindowsApps[\\/]/i.test(bin)) return null;
    if (!isAcceptableExecutable(bin, platform)) return null;
    try {
      const raw = execFileSyncFn(bin, [...args, '-B', '-P', '-c', probeSnippet], {
        encoding: 'utf8',
        shell: false,
        windowsHide: true,
        timeout: 5000,
        env: buildSafeChildEnv(env, { online: false, platform }),
      });
      const [exe, version, bits64] = JSON.parse(String(raw || '').trim());
      if (typeof exe !== 'string' || !/^\d+\.\d+\.\d+$/.test(String(version || ''))) return null;
      const compatible = bits64 === true && /^3\.1[12]\./.test(version);
      return { found: true, exe, version, bits64: Boolean(bits64), compatible64Bit311Or312: compatible, source };
    } catch {
      return null;
    }
  };

  if (explicitPython === '__NONE__') {
    return { found: false, exe: null, version: null, compatible64Bit311Or312: false, source: null };
  }
  if (explicitPython) {
    validateSafePath(explicitPython, { platform, label: 'Python 解释器路径' });
    const res = inspectBin(explicitPython, [], 'explicit');
    return res || { found: false, exe: null, version: null, compatible64Bit311Or312: false, source: 'explicit' };
  }

  const dirs = (env.PATH || '').split(path.delimiter).filter(Boolean);
  if (platform === 'darwin') {
    for (const d of ['/opt/homebrew/bin', '/usr/local/bin', '/opt/homebrew/opt/python@3.12/bin', '/opt/homebrew/opt/python@3.11/bin', path.join(os.homedir(), '.local', 'bin')]) {
      if (!dirs.includes(d)) dirs.push(d);
    }
  }

  let fallbackFound = null;
  const tried = new Set();
  const tryCand = (bin, args, source) => {
    const key = `${bin}|${args.join(' ')}`;
    if (tried.has(key)) return null;
    tried.add(key);
    const info = inspectBin(bin, args, source);
    if (!info) return null;
    if (info.compatible64Bit311Or312) return info;
    if (!fallbackFound) fallbackFound = info;
    return null;
  };

  for (const d of dirs) {
    if (platform === 'win32') {
      const pyLauncher = path.win32.join(d, 'py.exe');
      if (fsMod.existsSync(pyLauncher)) {
        for (const flag of ['-3.12', '-3.11']) {
          const hit = tryCand(pyLauncher, [flag], 'py-launcher');
          if (hit) return hit;
        }
      }
    }
    for (const cmd of ['python3.12', 'python3.11', 'python3', 'python']) {
      const full = path.join(d, platform === 'win32' ? `${cmd}.exe` : cmd);
      if (!fsMod.existsSync(full)) continue;
      const hit = tryCand(full, [], 'system');
      if (hit) return hit;
    }
  }

  return fallbackFound || { found: false, exe: null, version: null, compatible64Bit311Or312: false, source: null };
}

export function loadVenvLock({ lockPath = VENV_LOCK_PATH, fsMod = fs } = {}) {
  let doc;
  try {
    doc = JSON.parse(fsMod.readFileSync(lockPath, 'utf8'));
  } catch (err) {
    throw makeMattingError('MATTING_LOCK_UNPINNED', `无法读取或解析 venv-lock.json：${err.message}`, EXIT_GATE_FAIL);
  }
  if (!doc || doc.schema !== 1 || !doc.platforms || typeof doc.platforms !== 'object') {
    throw makeMattingError('MATTING_LOCK_UNPINNED', 'venv-lock.json 结构不合法', EXIT_GATE_FAIL);
  }
  const requiredPlatforms = ['darwin-arm64', 'darwin-x64', 'linux-x64', 'linux-arm64', 'win32-x64'];
  for (const pk of requiredPlatforms) {
    const entry = doc.platforms[pk];
    if (!entry || !entry.onnxruntime || !entry.numpy || !entry.pillow) {
      throw makeMattingError('MATTING_LOCK_UNPINNED', `venv-lock.json 缺少平台 ${pk} 必需锁版本`, EXIT_GATE_FAIL);
    }
  }
  return doc;
}

export function inspectInstalledVenv(mattingHome, { fsMod = fs, platform = process.platform, env = process.env, execFileSyncFn = execFileSync } = {}) {
  const venvDir = path.join(mattingHome, 'venv');
  const marker = path.join(venvDir, '.hive-managed');
  const py = venvInterpreter(venvDir, platform);
  if (!fsMod.existsSync(venvDir) || !fsMod.existsSync(marker) || !fsMod.existsSync(py)) {
    return { ready: false, pythonBin: null, versions: null };
  }
  const snippet = 'import json,importlib.metadata as m\ndef v(n):\n try: return m.version(n)\n except Exception: return None\nprint(json.dumps({k:v(k) for k in ["onnxruntime","numpy","pillow"]}))';
  try {
    const raw = execFileSyncFn(py, ['-I', '-B', '-c', snippet], {
      encoding: 'utf8',
      shell: false,
      windowsHide: true,
      timeout: 8000,
      env: buildSafeChildEnv(env, { online: false, mattingHome, platform }),
    });
    const versions = JSON.parse(String(raw || '').trim());
    const ready = Boolean(versions.onnxruntime && versions.numpy && versions.pillow);
    return { ready, pythonBin: py, versions };
  } catch {
    return { ready: false, pythonBin: py, versions: null };
  }
}

export function ensureMattingVenv({
  mattingHome,
  explicitPython = '',
  pipIndex = '',
  timeoutMs = 900000,
  force = false,
  lockPath = VENV_LOCK_PATH,
  env = process.env,
  platform = process.platform,
  arch = process.arch,
  fsMod = fs,
  execFileSyncFn = execFileSync,
  privateStatusFn = privateStatus,
} = {}) {
  const lock = loadVenvLock({ lockPath, fsMod });
  const platKey = `${platform}-${arch}`;
  const pinned = lock.platforms[platKey] || lock.platforms['linux-x64'];

  assertSafePrivateTree(mattingHome, { fsMod, platform });
  ensureAndVerifyPrivatePath(mattingHome, { isDir: true, fsMod, platform, privateStatusFn });

  const venvDir = path.join(mattingHome, 'venv');
  const marker = path.join(venvDir, '.hive-managed');
  const pyBin = venvInterpreter(venvDir, platform);

  if (!force) {
    const cur = inspectInstalledVenv(mattingHome, { fsMod, platform, env, execFileSyncFn });
    if (cur.ready) {
      return { ok: true, reused: true, pythonBin: pyBin, versions: cur.versions };
    }
  }

  const pyInfo = findCompatiblePython({ explicitPython, env, platform, fsMod, execFileSyncFn });
  if (!pyInfo.compatible64Bit311Or312 || !pyInfo.exe) {
    throw makeMattingError(
      'MATTING_PYTHON_INCOMPATIBLE',
      `需要 64 位 Python 3.11 或 3.12（当前探测：${pyInfo.version || '未找到'}）；请安装兼容版本或通过 --python 指定`,
      EXIT_GATE_FAIL,
    );
  }

  const childEnv = buildSafeChildEnv(env, { online: true, mattingHome, platform });

  const venvExistedBefore = fsMod.existsSync(venvDir);
  if (force && venvExistedBefore) {
    if (!fsMod.existsSync(marker)) {
      throw makeMattingError('MATTING_UNSAFE_HOME_DIR', `拒绝覆盖未带 .hive-managed 标记的 venv：${venvDir}`, EXIT_GATE_FAIL);
    }
    fsMod.rmSync(venvDir, { recursive: true, force: true });
  }

  // 解析多级符号链接到真实解释器路径，避免 uv / python-build-standalone 下 pyvenv.cfg 指向 ~/.local/bin 导致 ensurepip 找不到 stdlib
  let resolvedPyExe = pyInfo.exe;
  try {
    resolvedPyExe = fsMod.realpathSync(pyInfo.exe);
  } catch {
    resolvedPyExe = pyInfo.exe;
  }

  try {
    execFileSyncFn(resolvedPyExe, ['-m', 'venv', venvDir], {
      encoding: 'utf8',
      shell: false,
      windowsHide: true,
      timeout: Math.min(timeoutMs, 120000),
      env: childEnv,
    });
  } catch (err) {
    if (!venvExistedBefore || force) {
      try { fsMod.rmSync(venvDir, { recursive: true, force: true }); } catch { /* ignore */ }
    }
    if (err?.code === 'ETIMEDOUT') {
      throw makeMattingError('MATTING_TIMEOUT', '创建 Python 虚拟环境超时', EXIT_GATE_FAIL);
    }
    throw makeMattingError('MATTING_VENV_BUILD_FAILED', `创建 Python 虚拟环境失败：${err.message}`, EXIT_GATE_FAIL);
  }

  fsMod.writeFileSync(marker, JSON.stringify({ managedBy: 'dsbot-hive.portrait-matting', createdAt: new Date().toISOString() }) + '\n', 'utf8');
  ensureAndVerifyPrivatePath(venvDir, { isDir: true, fsMod, platform, privateStatusFn });
  ensureAndVerifyPrivatePath(marker, { isDir: false, fsMod, platform, privateStatusFn });

  const reqs = [
    `onnxruntime==${pinned.onnxruntime}`,
    `numpy==${pinned.numpy}`,
    `pillow==${pinned.pillow}`,
  ];
  const pipArgs = ['-m', 'pip', 'install', '--only-binary=:all:', '--timeout', '30', '--retries', '2'];
  if (pipIndex) {
    pipArgs.push('--index-url', pipIndex);
  }
  pipArgs.push(...reqs);

  try {
    execFileSyncFn(pyBin, pipArgs, {
      encoding: 'utf8',
      shell: false,
      windowsHide: true,
      timeout: timeoutMs,
      maxBuffer: 16 * 1024 * 1024,
      env: childEnv,
    });
  } catch (err) {
    if (err?.code === 'ETIMEDOUT') {
      throw makeMattingError('MATTING_TIMEOUT', '安装 Python 二进制轮子超时', EXIT_GATE_FAIL);
    }
    throw makeMattingError('MATTING_VENV_BUILD_FAILED', `安装二进制轮子失败（--only-binary=:all:）：${err.message}`, EXIT_GATE_FAIL);
  }

  const verified = inspectInstalledVenv(mattingHome, { fsMod, platform, env, execFileSyncFn });
  if (!verified.ready) {
    throw makeMattingError('MATTING_VENV_BUILD_FAILED', '安装完成后校验 onnxruntime/numpy/pillow 仍不完整', EXIT_GATE_FAIL);
  }
  return { ok: true, reused: false, pythonBin: pyBin, versions: verified.versions };
}
