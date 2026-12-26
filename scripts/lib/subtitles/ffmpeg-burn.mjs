/**
 * dsbot-hive: 跨平台实测字体探测、安全路径校验与 cwd 纯 ASCII 相对文件名 FFmpeg ASS 烧录器
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { CJK_CHAR_RE } from './splitter.mjs';
import { makeSubError } from './ir-builder.mjs';

const WIN_RESERVED_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const FONT_EXT_RE = /\.(?:ttf|otf|ttc)$/i;
const DARWIN_SYSTEM_SYMLINKS = new Set(['/tmp', '/var', '/etc']);
const SUB_SKILL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function isSameOrInsideDir(dirPath, candidatePath, platform = process.platform) {
  const norm = (p) => (platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  const a = norm(dirPath);
  const b = norm(candidatePath);
  if (a === b) return true;
  const rel = path.relative(a, b);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * 向上解析最深已存在祖先的真实物理路径，并拒绝路径链中任何用户自建符号链接祖先。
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

export function assertSafeOutputPath(
  absOut,
  { label = 'out', fsMod = fs, platform = process.platform, skillRoot = SUB_SKILL_ROOT } = {},
) {
  const resolved = path.resolve(absOut);
  const anc = resolveRealThroughExistingAncestor(resolved, fsMod, platform);
  if (anc.symlinkAncestor) {
    throw makeSubError('SUB_UNSAFE_PATH', `${label} 祖先路径含禁止的符号链接：${path.basename(anc.symlinkAncestor)}`, 2);
  }
  const realOut = anc.realPath || resolved;
  const parsedRoot = path.parse(realOut).root;
  const norm = (p) => (platform === 'win32' ? p.toLowerCase() : p);
  if (norm(realOut) === norm(parsedRoot) || norm(resolved) === norm(path.parse(resolved).root)) {
    throw makeSubError('SUB_UNSAFE_PATH', `${label} 不能指向文件系统根目录`, 2);
  }
  if (skillRoot) {
    const realSkill = resolveRealThroughExistingAncestor(skillRoot, fsMod, platform).realPath || path.resolve(skillRoot);
    if (
      isSameOrInsideDir(realSkill, realOut, platform) ||
      isSameOrInsideDir(realOut, realSkill, platform)
    ) {
      throw makeSubError('SUB_UNSAFE_PATH', `${label} 禁止指向或落入技能安装目录`, 2);
    }
  }
  return resolved;
}

export function assertSafeCliPath(rawPath, label = 'path', platform = process.platform) {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw makeSubError('SUB_UNSAFE_PATH', `${label} 不能为空`, 2);
  }
  if (/^(?:[a-z]+:\/\/|[\\/]{2})/i.test(rawPath)) {
    throw makeSubError('SUB_UNSAFE_PATH', `${label} 禁止使用 URL 或 UNC 网络路径`, 2);
  }
  if (/[\x00-\x1f\x7f]/.test(rawPath)) {
    throw makeSubError('SUB_UNSAFE_PATH', `${label} 包含非法控制字符`, 2);
  }
  const normalized = rawPath.replace(/\\/g, '/');
  const parts = normalized.split('/').filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const seg = parts[i];
    if (i === 0 && /^[A-Za-z]:$/.test(seg)) continue;
    if (seg === '.' || seg === '..') continue;
    if (seg.includes(':')) {
      throw makeSubError('SUB_UNSAFE_PATH', `${label} 包含禁止的冒号/ADS 流段`, 2);
    }
    if (/[. ]$/.test(seg) || WIN_RESERVED_RE.test(seg)) {
      throw makeSubError('SUB_UNSAFE_PATH', `${label} 包含保留设备名或非法尾空格/句点`, 2);
    }
  }
  void platform;
  return path.resolve(rawPath);
}

export function assertNotSamePhysicalFile(inPath, outPath, fsMod = fs, platform = process.platform) {
  const absIn = path.resolve(inPath);
  const absOut = path.resolve(outPath);
  const norm = (p) => (platform === 'win32' ? p.toLowerCase() : p);
  const rIn = resolveRealThroughExistingAncestor(absIn, fsMod, platform).realPath || absIn;
  const rOut = resolveRealThroughExistingAncestor(absOut, fsMod, platform).realPath || absOut;
  if (norm(rIn) === norm(rOut) || norm(absIn) === norm(absOut)) {
    throw makeSubError('SUB_SAME_IN_OUT', '输入与输出不能指向同一物理文件', 2);
  }
}

export function assertRegularFileNoSymlink(absPath, label = 'input', fsMod = fs) {
  const st = fsMod.lstatSync(absPath, { throwIfNoEntry: false });
  if (!st || st.isSymbolicLink() || !st.isFile()) {
    throw makeSubError('SUB_INPUT_NOT_FOUND', `${label} 不存在、非普通文件或为符号链接`, 1);
  }
  return absPath;
}

export function inspectFontsDir(fontsdir, fsMod = fs) {
  const absDir = path.resolve(fontsdir);
  const st = fsMod.lstatSync(absDir, { throwIfNoEntry: false });
  if (!st || st.isSymbolicLink() || !st.isDirectory()) {
    throw makeSubError('SUB_INPUT_NOT_FOUND', '--fontsdir 不存在、非目录或为符号链接', 1);
  }
  const files = [];
  for (const name of fsMod.readdirSync(absDir)) {
    const full = path.join(absDir, name);
    const est = fsMod.lstatSync(full, { throwIfNoEntry: false });
    if (!est || est.isSymbolicLink()) {
      throw makeSubError('SUB_INPUT_NOT_FOUND', `--fontsdir 内含禁止的符号链接：${name}`, 1);
    }
    if (est.isFile() && FONT_EXT_RE.test(name)) {
      files.push({ name, full });
    }
  }
  return { absDir, files };
}

function queryFcListFamilies(execFn = execFileSync) {
  try {
    const out = execFn('fc-list', [':', 'family'], {
      encoding: 'utf8',
      timeout: 8000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const families = new Set();
    for (const line of String(out || '').split(/\r?\n/)) {
      for (const part of line.split(',')) {
        const clean = part.trim();
        if (clean) families.add(clean);
      }
    }
    return { available: true, families };
  } catch {
    return { available: false, families: new Set() };
  }
}

function anyDiskFontExists(pathsList, fsMod = fs) {
  for (const p of pathsList) {
    try {
      const st = fsMod.statSync(p, { throwIfNoEntry: false });
      if (st?.isFile()) return p;
    } catch { /* ignore */ }
  }
  return null;
}

function scanLinuxFontFiles(dirs, regexes, fsMod = fs) {
  for (const root of dirs) {
    if (!fsMod.existsSync(root)) continue;
    const stack = [root];
    let visited = 0;
    while (stack.length > 0 && visited < 4000) {
      const cur = stack.pop();
      let ents;
      try { ents = fsMod.readdirSync(cur, { withFileTypes: true }); } catch { continue; }
      for (const e of ents) {
        visited += 1;
        const full = path.join(cur, e.name);
        if (e.isDirectory()) stack.push(full);
        else if (e.isFile() && FONT_EXT_RE.test(e.name)) {
          if (regexes.some((re) => re.test(e.name))) return full;
        }
      }
    }
  }
  return null;
}

/**
 * 基于真实存在性核验的跨平台字体探测（严禁按 OS 假定某字体必存在）。
 */
export function probeFonts({
  fontsdir = '',
  fontCjk = '',
  fontLatin = '',
  platform = process.platform,
  env = process.env,
  fsMod = fs,
  execFn = execFileSync,
  disableSystemProbe = false,
} = {}) {
  let customFonts = [];
  if (fontsdir) {
    const res = inspectFontsDir(fontsdir, fsMod);
    customFonts = res.files;
  }

  const fc = disableSystemProbe ? { available: false, families: new Set() } : queryFcListFamilies(execFn);
  const cjkCandidates = [];
  const latinCandidates = [];

  if (!disableSystemProbe) {
    if (platform === 'darwin') {
      const darwinCjk = [
        { family: 'Hiragino Sans GB', paths: ['/System/Library/Fonts/Hiragino Sans GB.ttc', '/Library/Fonts/Hiragino Sans GB.ttc'] },
        { family: 'Heiti SC', paths: ['/System/Library/Fonts/STHeiti Medium.ttc', '/System/Library/Fonts/STHeiti Light.ttc'] },
        { family: 'PingFang SC', paths: ['/System/Library/Fonts/PingFang.ttc', '/System/Library/Fonts/Supplemental/PingFang.ttc'] },
      ];
      for (const c of darwinCjk) {
        const hitPath = anyDiskFontExists(c.paths, fsMod);
        const hitFc = fc.families.has(c.family);
        if (hitPath || hitFc) cjkCandidates.push({ family: c.family, source: hitFc ? 'fc-list' : 'disk', path: hitPath });
      }
      const darwinLatin = [
        { family: 'Helvetica Neue', paths: ['/System/Library/Fonts/HelveticaNeue.ttc'] },
        { family: 'Helvetica', paths: ['/System/Library/Fonts/Helvetica.ttc'] },
        { family: 'Arial', paths: ['/System/Library/Fonts/Supplemental/Arial.ttf', '/Library/Fonts/Arial.ttf'] },
      ];
      for (const c of darwinLatin) {
        const hitPath = anyDiskFontExists(c.paths, fsMod);
        const hitFc = fc.families.has(c.family);
        if (hitPath || hitFc) latinCandidates.push({ family: c.family, source: hitFc ? 'fc-list' : 'disk', path: hitPath });
      }
    } else if (platform === 'win32') {
      const winDir = env.WINDIR || env.SystemRoot || 'C:\\Windows';
      const fontsRoot = path.join(winDir, 'Fonts');
      const winCjk = [
        { family: 'Microsoft YaHei', paths: [path.join(fontsRoot, 'msyh.ttc'), path.join(fontsRoot, 'msyh.ttf')] },
        { family: 'SimHei', paths: [path.join(fontsRoot, 'simhei.ttf')] },
        { family: 'DengXian', paths: [path.join(fontsRoot, 'Deng.ttf')] },
      ];
      for (const c of winCjk) {
        const hitPath = anyDiskFontExists(c.paths, fsMod);
        const hitFc = fc.families.has(c.family);
        if (hitPath || hitFc) cjkCandidates.push({ family: c.family, source: hitPath ? 'disk' : 'fc-list', path: hitPath });
      }
      const winLatin = [
        { family: 'Segoe UI', paths: [path.join(fontsRoot, 'segoeui.ttf')] },
        { family: 'Arial', paths: [path.join(fontsRoot, 'arial.ttf')] },
      ];
      for (const c of winLatin) {
        const hitPath = anyDiskFontExists(c.paths, fsMod);
        const hitFc = fc.families.has(c.family);
        if (hitPath || hitFc) latinCandidates.push({ family: c.family, source: hitPath ? 'disk' : 'fc-list', path: hitPath });
      }
    } else {
      const linuxDirs = ['/usr/share/fonts', '/usr/local/share/fonts', path.join(os.homedir(), '.local', 'share', 'fonts')];
      const linuxCjk = [
        { family: 'Noto Sans CJK SC', regexes: [/NotoSansCJK/i, /NotoSerifCJK/i] },
        { family: 'Source Han Sans SC', regexes: [/SourceHanSans/i] },
        { family: 'WenQuanYi Micro Hei', regexes: [/wqy-microhei/i, /wqy-zenhei/i] },
      ];
      for (const c of linuxCjk) {
        const hitFc = fc.families.has(c.family);
        const hitPath = hitFc ? null : scanLinuxFontFiles(linuxDirs, c.regexes, fsMod);
        if (hitFc || hitPath) cjkCandidates.push({ family: c.family, source: hitFc ? 'fc-list' : 'disk', path: hitPath });
      }
      const linuxLatin = [
        { family: 'Inter', regexes: [/^Inter/i] },
        { family: 'DejaVu Sans', regexes: [/DejaVuSans\.ttf$/i] },
        { family: 'Liberation Sans', regexes: [/LiberationSans-Regular\.ttf$/i] },
      ];
      for (const c of linuxLatin) {
        const hitFc = fc.families.has(c.family);
        const hitPath = hitFc ? null : scanLinuxFontFiles(linuxDirs, c.regexes, fsMod);
        if (hitFc || hitPath) latinCandidates.push({ family: c.family, source: hitFc ? 'fc-list' : 'disk', path: hitPath });
      }
    }
  }

  const selectedCjk = fontCjk || (customFonts.length > 0 ? path.parse(customFonts[0].name).name : (cjkCandidates[0]?.family || null));
  const selectedLatin = fontLatin || (latinCandidates[0]?.family || (customFonts.length > 0 ? path.parse(customFonts[0].name).name : 'Arial'));

  return {
    platform,
    fcListAvailable: fc.available,
    customFontCount: customFonts.length,
    cjkReady: Boolean(selectedCjk),
    selectedCjk,
    selectedLatin,
    cjkCandidates,
    latinCandidates,
  };
}

function parseFfmpegVersion(output) {
  const m = String(output || '').match(/ffmpeg version\s+n?(\d+)\.(\d+)/i);
  if (!m) return null;
  const major = Number(m[1]);
  const minor = Number(m[2]);
  return { major, minor, raw: `${major}.${minor}`, meetsMin51: major > 5 || (major === 5 && minor >= 1) };
}

function findNativeBinary(name, explicitBin, { platform = process.platform, env = process.env, fsMod = fs } = {}) {
  if (explicitBin) {
    const abs = path.resolve(explicitBin);
    if (platform === 'win32' && !abs.toLowerCase().endsWith('.exe')) return null;
    const st = fsMod.statSync(abs, { throwIfNoEntry: false });
    return st?.isFile() ? abs : null;
  }
  const dirs = String(env.PATH || '').split(path.delimiter).filter(Boolean);
  if (platform === 'darwin') {
    for (const d of ['/opt/homebrew/bin', '/usr/local/bin']) if (!dirs.includes(d)) dirs.push(d);
  }
  const exeName = platform === 'win32' ? `${name}.exe` : name;
  for (const d of dirs) {
    const cand = path.join(d, exeName);
    const st = fsMod.statSync(cand, { throwIfNoEntry: false });
    if (st?.isFile()) return cand;
  }
  return null;
}

export function probeFfmpegAndLibass({
  ffmpegBin = '',
  ffprobeBin = '',
  platform = process.platform,
  env = process.env,
  fsMod = fs,
  execFn = execFileSync,
} = {}) {
  const ff = findNativeBinary('ffmpeg', ffmpegBin, { platform, env, fsMod });
  const fp = findNativeBinary('ffprobe', ffprobeBin || (ff ? path.join(path.dirname(ff), platform === 'win32' ? 'ffprobe.exe' : 'ffprobe') : ''), { platform, env, fsMod });
  if (!ff || !fp) {
    return { ok: false, code: 'SUB_FFMPEG_MISSING', message: '未找到原生 ffmpeg / ffprobe 可执行文件', ffmpeg: ff, ffprobe: fp };
  }
  let verInfo = null;
  try {
    const vOut = execFn(ff, ['-version'], { encoding: 'utf8', timeout: 8000, windowsHide: true });
    verInfo = parseFfmpegVersion(vOut);
  } catch {
    return { ok: false, code: 'SUB_FFMPEG_MISSING', message: 'ffmpeg -version 执行失败', ffmpeg: ff, ffprobe: fp };
  }
  if (!verInfo || !verInfo.meetsMin51) {
    return {
      ok: false,
      code: 'SUB_FFMPEG_MISSING',
      message: `ffmpeg 版本须 >= 5.1（实测 ${verInfo ? verInfo.raw : '未知'}）`,
      ffmpeg: ff,
      ffprobe: fp,
      version: verInfo?.raw || null,
    };
  }
  try {
    const fOut = execFn(ff, ['-hide_banner', '-filters'], { encoding: 'utf8', timeout: 8000, windowsHide: true });
    if (!/\bass\b/.test(String(fOut || ''))) {
      return {
        ok: false,
        code: 'SUB_FFMPEG_LIBASS_MISSING',
        message: '本机 ffmpeg 缺少 libass (ass) 字幕烧录滤镜',
        ffmpeg: ff,
        ffprobe: fp,
        version: verInfo.raw,
      };
    }
  } catch {
    return { ok: false, code: 'SUB_FFMPEG_LIBASS_MISSING', message: '无法探测 ffmpeg -filters', ffmpeg: ff, ffprobe: fp };
  }
  return { ok: true, ffmpeg: ff, ffprobe: fp, version: verInfo.raw, libass: true };
}

function checkMp4Faststart(filePath, fsMod = fs) {
  const fd = fsMod.openSync(filePath, 'r');
  try {
    const stat = fsMod.fstatSync(fd);
    let offset = 0;
    let moovOffset = -1;
    let mdatOffset = -1;
    const hdr = Buffer.alloc(16);
    while (offset + 8 <= stat.size) {
      const n = fsMod.readSync(fd, hdr, 0, 16, offset);
      if (n < 8) break;
      let size = hdr.readUInt32BE(0);
      const type = hdr.toString('ascii', 4, 8);
      if (size === 1 && n >= 16) size = Number(hdr.readBigUInt64BE(8));
      else if (size === 0) size = stat.size - offset;
      if (size < 8) break;
      if (type === 'moov' && moovOffset === -1) moovOffset = offset;
      if (type === 'mdat' && mdatOffset === -1) mdatOffset = offset;
      offset += size;
    }
    return moovOffset !== -1 && mdatOffset !== -1 && moovOffset < mdatOffset;
  } finally {
    fsMod.closeSync(fd);
  }
}

function probeVideoStreams(ffprobeBin, mediaPath, timeoutMs, execFn = execFileSync) {
  const out = execFn(
    ffprobeBin,
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', mediaPath],
    { encoding: 'utf8', timeout: Math.min(timeoutMs, 30000), windowsHide: true },
  );
  const data = JSON.parse(out);
  const streams = Array.isArray(data.streams) ? data.streams : [];
  const video = streams.find((s) => s.codec_type === 'video' && Number(s.disposition?.attached_pic || 0) !== 1);
  const audio = streams.find((s) => s.codec_type === 'audio');
  return { video, audio, format: data.format || {} };
}

/**
 * 跨平台 cwd 纯 ASCII 相对文件名免转义 ASS 烧录。
 */
export function burnAssToVideo({
  videoPath,
  assPath,
  outPath,
  fontsdir = '',
  crf = 18,
  ffmpegBin = '',
  ffprobeBin = '',
  timeoutMs = 600000,
  overwrite = false,
  platform = process.platform,
  env = process.env,
  fsMod = fs,
  execFn = execFileSync,
  disableSystemFontProbe = false,
} = {}) {
  const absVideo = assertRegularFileNoSymlink(path.resolve(videoPath), 'video', fsMod);
  const absAss = assertRegularFileNoSymlink(path.resolve(assPath), 'ass', fsMod);
  const absOut = assertSafeOutputPath(path.resolve(outPath), { label: 'out', fsMod, platform });
  assertNotSamePhysicalFile(absVideo, absOut, fsMod, platform);

  if (!overwrite && fsMod.existsSync(absOut)) {
    throw makeSubError('SUB_OUTPUT_EXISTS', '目标输出视频已存在且未传 --overwrite', 1);
  }

  // 检查 FFmpeg >= 5.1 与 libass
  const toolCheck = probeFfmpegAndLibass({ ffmpegBin, ffprobeBin, platform, env, fsMod, execFn });
  if (!toolCheck.ok) {
    throw makeSubError(toolCheck.code, toolCheck.message, 3);
  }

  // 检查 ASS 是否含中文以及 CJK 字体可用性
  const assText = fsMod.readFileSync(absAss, 'utf8');
  let customFontsInfo = null;
  if (fontsdir) {
    customFontsInfo = inspectFontsDir(fontsdir, fsMod);
  }
  const hasCjkContent = CJK_CHAR_RE.test(assText);
  if (hasCjkContent) {
    const fp = probeFonts({
      fontsdir,
      platform,
      env,
      fsMod,
      execFn,
      disableSystemProbe: disableSystemFontProbe,
    });
    if (!fp.cjkReady) {
      throw makeSubError('SUB_CJK_FONT_MISSING', 'ASS 含中文内容但未实测到可用 CJK 字体且未传有效 --fontsdir', 1);
    }
  }

  // 探测源视频流与音频流
  let srcInfo;
  try {
    srcInfo = probeVideoStreams(toolCheck.ffprobe, absVideo, timeoutMs, execFn);
  } catch (e) {
    throw makeSubError('SUB_BURN_OR_VERIFY_FAILED', `源视频探测失败：${e.message}`, 1);
  }
  if (!srcInfo.video) {
    throw makeSubError('SUB_BURN_OR_VERIFY_FAILED', '源视频缺失主视频流', 1);
  }

  const outParent = path.dirname(absOut);
  fsMod.mkdirSync(outParent, { recursive: true });
  const stageDir = path.join(outParent, `.sub-burn-${process.pid}-${crypto.randomBytes(4).toString('hex')}`);
  fsMod.mkdirSync(stageDir, { recursive: true });

  try {
    fsMod.copyFileSync(absAss, path.join(stageDir, 'captions.ass'));
    let filterExpr = `[0:${srcInfo.video.index}]ass=filename=captions.ass`;
    if (customFontsInfo && customFontsInfo.files.length > 0) {
      const stagedFontsDir = path.join(stageDir, 'fonts');
      fsMod.mkdirSync(stagedFontsDir, { recursive: true });
      for (const f of customFontsInfo.files) {
        fsMod.copyFileSync(f.full, path.join(stagedFontsDir, f.name));
      }
      filterExpr += ':fontsdir=fonts';
    }
    filterExpr += '[v]';

    const args = [
      '-nostdin',
      '-protocol_whitelist', 'file',
      '-y',
      '-v', 'error',
      '-i', absVideo,
      '-filter_complex', filterExpr,
      '-map', '[v]',
      '-map', '0:a?',
      '-fps_mode', 'passthrough',
      '-c:v', 'libx264',
      '-crf', String(crf),
      '-pix_fmt', 'yuv420p',
      '-c:a', 'copy',
      '-movflags', '+faststart',
      'burned.part.mp4',
    ];

    try {
      execFn(toolCheck.ffmpeg, args, {
        cwd: stageDir,
        encoding: 'utf8',
        timeout: timeoutMs,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (e) {
      throw makeSubError('SUB_BURN_OR_VERIFY_FAILED', `FFmpeg ASS 烧录失败或超时：${e.message}`, 1);
    }

    const partOut = path.join(stageDir, 'burned.part.mp4');
    if (!fsMod.existsSync(partOut) || fsMod.statSync(partOut).size < 256) {
      throw makeSubError('SUB_BURN_OR_VERIFY_FAILED', '烧录输出文件缺失或体积异常', 1);
    }

    let outInfo;
    try {
      outInfo = probeVideoStreams(toolCheck.ffprobe, partOut, timeoutMs, execFn);
    } catch (e) {
      throw makeSubError('SUB_BURN_OR_VERIFY_FAILED', `烧录输出探测失败：${e.message}`, 1);
    }
    if (!outInfo.video) {
      throw makeSubError('SUB_BURN_OR_VERIFY_FAILED', '烧录输出缺失视频流', 1);
    }
    if (srcInfo.audio && !outInfo.audio) {
      throw makeSubError('SUB_BURN_OR_VERIFY_FAILED', '烧录输出丢失原始音频流', 1);
    }
    const inFrames = Number(srcInfo.video.nb_frames);
    const outFrames = Number(outInfo.video.nb_frames);
    if (Number.isInteger(inFrames) && inFrames > 0 && Number.isInteger(outFrames) && outFrames > 0) {
      if (Math.abs(inFrames - outFrames) > 1) {
        throw makeSubError('SUB_BURN_OR_VERIFY_FAILED', `烧录输出帧数失配（源 ${inFrames} vs 出 ${outFrames}）`, 1);
      }
    }
    const faststart = checkMp4Faststart(partOut, fsMod);
    if (!faststart) {
      throw makeSubError('SUB_BURN_OR_VERIFY_FAILED', '烧录输出 MP4 缺少 faststart（moov 未前置）', 1);
    }

    fsMod.renameSync(partOut, absOut);
    return {
      outPath: absOut,
      faststart,
      filterExpr,
      width: Number(outInfo.video.width || 0),
      height: Number(outInfo.video.height || 0),
      frameCount: Number.isInteger(outFrames) ? outFrames : null,
      hasAudio: Boolean(outInfo.audio),
      ffmpegVersion: toolCheck.version,
    };
  } finally {
    try {
      fsMod.rmSync(stageDir, { recursive: true, force: true });
    } catch { /* ignore */ }
  }
}
