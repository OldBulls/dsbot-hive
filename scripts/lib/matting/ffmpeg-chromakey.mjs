/**
 * dsbot-hive 2.17.0: 外置可选人像抠像 —— FFmpeg >= 5.1 能力校验、主视频流 <vIdx> 映射（排除 attached_pic）、
 * 零模型绿幕 chromakey/colorkey 三格式直出、以及 webm-alpha / matte-pair(yuvj420p+pc) / prores4444(10/12le) 双重输出验真。
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  EXIT_BAD_ARGS,
  EXIT_FFMPEG_MISSING,
  EXIT_GATE_FAIL,
  assertNotSamePhysicalFile,
  makeMattingError,
  validateSafePath,
} from './env-and-venv.mjs';
import { sha256FileStreamSync } from './model-store.mjs';

const KEY_COLOR_RE = /^(?:0x|#)([0-9a-fA-F]{6})$/;
const MAX_IMAGE_BYTES = 64 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 36_000_000;
const MAX_VIDEO_SIDE = 4096;

export function normalizeKeyColor(raw = '0x00b140') {
  const m = String(raw || '').trim().match(KEY_COLOR_RE);
  if (!m) {
    throw makeMattingError('MATTING_BAD_ARGS', `非法 --key-color "${raw}"，仅支持 0xRRGGBB 或 #RRGGBB`, EXIT_BAD_ARGS);
  }
  return `0x${m[1].toLowerCase()}`;
}

export function detectDespillType(normKeyColor) {
  const hex = String(normKeyColor || '').replace(/^0x/i, '');
  if (hex.length !== 6) return null;
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  if (g > r && g > b) return 'green';
  if (b > r && b > g) return 'blue';
  return null;
}

export function assertFfmpegSupportsFormat(mediaTools, { format = 'webm-alpha', hasAudio = false } = {}) {
  if (!mediaTools || !mediaTools.ffmpeg) {
    throw makeMattingError(
      'MATTING_FFMPEG_MISSING',
      '未找到可用的原生 ffmpeg（需 >= 5.1）；macOS: brew install ffmpeg / Windows: winget install Gyan.FFmpeg / Linux: apt install ffmpeg',
      EXIT_FFMPEG_MISSING,
    );
  }
  if (!mediaTools.ffprobe) {
    throw makeMattingError(
      'MATTING_FFPROBE_MISSING',
      '未找到可用的原生 ffprobe；请安装完整 FFmpeg 发行包',
      EXIT_FFMPEG_MISSING,
    );
  }
  if (!mediaTools.ffmpegMeetsMin51) {
    throw makeMattingError(
      'MATTING_FFMPEG_UNSUPPORTED',
      `本机 ffmpeg 版本（${mediaTools.ffmpegVersion || '未知'}）低于最低要求 5.1（缺少 -fps_mode passthrough 支持），请升级 FFmpeg`,
      EXIT_FFMPEG_MISSING,
    );
  }
  const c = mediaTools.codecs || {};
  if (format === 'webm-alpha') {
    if (!c.vp9AlphaEncoder || !c.vp9AlphaDecoder) {
      throw makeMattingError(
        'MATTING_FFMPEG_UNSUPPORTED',
        '本机 ffmpeg 缺少 libvpx-vp9 编解码器，无法输出/验真 webm-alpha 透明视频',
        EXIT_FFMPEG_MISSING,
      );
    }
    if (hasAudio && !c.opusEncoder) {
      throw makeMattingError(
        'MATTING_FFMPEG_UNSUPPORTED',
        '本机 ffmpeg 缺少 libopus 编码器，无法为有声视频封装 webm-alpha 音轨',
        EXIT_FFMPEG_MISSING,
      );
    }
  } else if (format === 'matte-pair') {
    if (!c.h264Encoder) {
      throw makeMattingError(
        'MATTING_FFMPEG_UNSUPPORTED',
        '本机 ffmpeg 缺少 libx264 编码器，无法输出 matte-pair 灰度遮罩视频',
        EXIT_FFMPEG_MISSING,
      );
    }
  } else if (format === 'prores4444') {
    if (!c.proresEncoder) {
      throw makeMattingError(
        'MATTING_FFMPEG_UNSUPPORTED',
        '本机 ffmpeg 缺少 prores_ks 编码器，无法输出 prores4444 透明视频',
        EXIT_FFMPEG_MISSING,
      );
    }
  }
}

function parseRatioPair(raw) {
  const m = String(raw || '').trim().match(/^(\d+)\s*\/\s*(\d+)$/);
  if (!m) return null;
  const num = Number(m[1]);
  const den = Number(m[2]);
  if (!Number.isFinite(num) || !Number.isFinite(den) || num <= 0 || den <= 0) return null;
  return [num, den];
}

function extractStreamRotation(stream) {
  if (stream?.tags?.rotate !== undefined) {
    const r = Number(stream.tags.rotate);
    if (Number.isFinite(r)) return r;
  }
  const sdl = Array.isArray(stream?.side_data_list) ? stream.side_data_list : [];
  for (const item of sdl) {
    if (item && item.rotation !== undefined) {
      const r = Number(item.rotation);
      if (Number.isFinite(r)) return r;
    }
  }
  return 0;
}

/**
 * 探测源视频流：严格排除 attached_pic 封面流，提取主视频流整数索引 vIdx、旋转后偶数宽高与帧率。
 */
export function probeVideoStream(ffprobeBin, inputPath, {
  maxDurationSec = 300,
  timeoutMs = 30000,
  fsMod = fs,
  platform = process.platform,
  execFileSyncFn = execFileSync,
} = {}) {
  validateSafePath(inputPath, { platform, label: '输入视频' });
  const absIn = path.resolve(inputPath);
  const lst = fsMod.lstatSync(absIn, { throwIfNoEntry: false });
  if (!lst || lst.isSymbolicLink() || !lst.isFile()) {
    throw makeMattingError('MATTING_INPUT_NOT_FOUND', `输入视频不存在、非普通文件或为符号链接：${absIn}`, EXIT_GATE_FAIL);
  }
  if (lst.size === 0) {
    throw makeMattingError('MATTING_INPUT_INVALID_MEDIA', `输入视频为空文件（0 字节）：${absIn}`, EXIT_GATE_FAIL);
  }

  let parsed;
  try {
    const raw = execFileSyncFn(
      ffprobeBin,
      ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', absIn],
      { encoding: 'utf8', shell: false, windowsHide: true, timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 },
    );
    parsed = JSON.parse(String(raw || ''));
  } catch (err) {
    if (err?.code === 'ETIMEDOUT') {
      throw makeMattingError('MATTING_TIMEOUT', `ffprobe 探测超时（>${timeoutMs}ms）`, EXIT_GATE_FAIL);
    }
    throw makeMattingError('MATTING_INPUT_INVALID_MEDIA', `无法通过 ffprobe 解析源视频：${err.message}`, EXIT_GATE_FAIL);
  }

  const streams = Array.isArray(parsed?.streams) ? parsed.streams : [];
  const inStream = streams.find((s) => s && s.codec_type === 'video' && Number(s.disposition?.attached_pic || 0) !== 1);
  if (!inStream) {
    throw makeMattingError('MATTING_INPUT_INVALID_MEDIA', '源视频缺失主视频流（已排除 attached_pic 封面流）', EXIT_GATE_FAIL);
  }
  const streamIndex = Number(inStream.index);
  if (!Number.isInteger(streamIndex) || streamIndex < 0) {
    throw makeMattingError('MATTING_INPUT_INVALID_MEDIA', `主视频流索引非法：${inStream.index}`, EXIT_GATE_FAIL);
  }

  const rawW = Number(inStream.width);
  const rawH = Number(inStream.height);
  if (!Number.isInteger(rawW) || !Number.isInteger(rawH) || rawW <= 0 || rawH <= 0) {
    throw makeMattingError('MATTING_INPUT_INVALID_MEDIA', `源视频宽高非法：${inStream.width}x${inStream.height}`, EXIT_GATE_FAIL);
  }
  if (Math.max(rawW, rawH) > MAX_VIDEO_SIDE) {
    throw makeMattingError('MATTING_INPUT_TOO_LARGE', `源视频单边分辨率 ${rawW}x${rawH} 超过上限 ${MAX_VIDEO_SIDE}`, EXIT_GATE_FAIL);
  }

  const rotationApplied = extractStreamRotation(inStream);
  const swapped = Math.abs(Math.round(rotationApplied)) % 180 === 90;
  const rotW = swapped ? rawH : rawW;
  const rotH = swapped ? rawW : rawH;
  const outW = rotW & ~1;
  const outH = rotH & ~1;
  if (outW < 2 || outH < 2) {
    throw makeMattingError('MATTING_INPUT_INVALID_MEDIA', `对齐偶数后分辨率过小：${outW}x${outH}`, EXIT_GATE_FAIL);
  }
  const needsEvenScale = outW !== rotW || outH !== rotH;

  const avgPair = parseRatioPair(inStream.avg_frame_rate);
  const rPair = parseRatioPair(inStream.r_frame_rate);
  const fpsRational = avgPair || rPair;
  if (!fpsRational || (fpsRational[0] / fpsRational[1]) > 240) {
    throw makeMattingError('MATTING_INPUT_INVALID_MEDIA', `源视频帧率非法（avg=${inStream.avg_frame_rate}, r=${inStream.r_frame_rate}）`, EXIT_GATE_FAIL);
  }
  const avgVal = avgPair ? avgPair[0] / avgPair[1] : fpsRational[0] / fpsRational[1];
  const rVal = rPair ? rPair[0] / rPair[1] : avgVal;
  const isVfr = Boolean(avgPair && rPair && Math.abs(rVal - avgVal) / Math.max(rVal, avgVal) > 0.03);

  const sDur = Number(inStream.duration);
  const fDur = Number(parsed?.format?.duration);
  const durationSec = Number.isFinite(sDur) && sDur > 0 ? sDur : (Number.isFinite(fDur) && fDur > 0 ? fDur : NaN);
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    throw makeMattingError('MATTING_INPUT_INVALID_MEDIA', '源视频时长非法（<= 0 或缺失）', EXIT_GATE_FAIL);
  }
  if (durationSec > maxDurationSec) {
    throw makeMattingError(
      'MATTING_INPUT_TOO_LARGE',
      `源视频时长 ${durationSec.toFixed(2)}s 超过上限 --max-duration-sec ${maxDurationSec}s`,
      EXIT_GATE_FAIL,
    );
  }

  const nbFramesRaw = Number(inStream.nb_frames);
  const nbFrames = Number.isInteger(nbFramesRaw) && nbFramesRaw > 0 ? nbFramesRaw : null;
  const probedFrames = nbFrames !== null ? nbFrames : Math.max(1, Math.round(durationSec * avgVal));
  const hasAudio = streams.some((s) => s && s.codec_type === 'audio');

  return {
    absIn,
    streamIndex,
    rawWidth: rawW,
    rawHeight: rawH,
    width: outW,
    height: outH,
    needsEvenScale,
    rotationApplied,
    fpsRational,
    avgFpsStr: `${fpsRational[0]}/${fpsRational[1]}`,
    isVfr,
    durationSec: Number(durationSec.toFixed(4)),
    nbFrames,
    probedFrames,
    hasAudio,
  };
}

/**
 * 纯 Node 解析 PNG / JPEG / WebP 魔数头与宽高，并校验像素上限与体积上限。
 */
export function inspectLocalImageMeta(inputPath, { fsMod = fs, platform = process.platform } = {}) {
  validateSafePath(inputPath, { platform, label: '输入图片' });
  const absIn = path.resolve(inputPath);
  const lst = fsMod.lstatSync(absIn, { throwIfNoEntry: false });
  if (!lst || lst.isSymbolicLink() || !lst.isFile()) {
    throw makeMattingError('MATTING_INPUT_NOT_FOUND', `输入图片不存在、非普通文件或为符号链接：${absIn}`, EXIT_GATE_FAIL);
  }
  if (lst.size === 0) {
    throw makeMattingError('MATTING_INPUT_INVALID_MEDIA', `输入图片为空文件：${absIn}`, EXIT_GATE_FAIL);
  }
  if (lst.size > MAX_IMAGE_BYTES) {
    throw makeMattingError('MATTING_INPUT_TOO_LARGE', `输入图片体积 ${lst.size} 字节超过 64 MiB 上限`, EXIT_GATE_FAIL);
  }

  const buf = fsMod.readFileSync(absIn);
  let format = null;
  let width = 0;
  let height = 0;

  // PNG
  if (buf.length >= 24 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) && buf.subarray(12, 16).toString('ascii') === 'IHDR') {
    format = 'png';
    width = buf.readUInt32BE(16);
    height = buf.readUInt32BE(20);
  } else if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    // JPEG SOF0/SOF2
    format = 'jpeg';
    let pos = 2;
    while (pos + 9 < buf.length) {
      if (buf[pos] !== 0xff) break;
      const marker = buf[pos + 1];
      if (marker === 0xd9 || marker === 0xda) break;
      const segLen = buf.readUInt16BE(pos + 2);
      if (segLen < 2) break;
      if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
        height = buf.readUInt16BE(pos + 5);
        width = buf.readUInt16BE(pos + 7);
        break;
      }
      pos += 2 + segLen;
    }
  } else if (buf.length >= 30 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    format = 'webp';
    const chunk = buf.subarray(12, 16).toString('ascii');
    if (chunk === 'VP8X' && buf.length >= 30) {
      width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
      height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    } else if (chunk === 'VP8 ' && buf.length >= 30) {
      width = buf.readUInt16LE(26) & 0x3fff;
      height = buf.readUInt16LE(28) & 0x3fff;
    } else if (chunk === 'VP8L' && buf.length >= 25) {
      const bits = buf.readUInt32LE(21);
      width = (bits & 0x3fff) + 1;
      height = ((bits >> 14) & 0x3fff) + 1;
    }
  }

  if (!format || width < 1 || height < 1) {
    throw makeMattingError('MATTING_INPUT_INVALID_MEDIA', `输入图片非合法 PNG/JPEG/WebP 或头部损坏：${absIn}`, EXIT_GATE_FAIL);
  }
  if (width * height > MAX_IMAGE_PIXELS) {
    throw makeMattingError('MATTING_INPUT_TOO_LARGE', `输入图片像素数 ${width}x${height} 超过 3,600 万上限`, EXIT_GATE_FAIL);
  }
  return { absIn, format, width, height, sizeBytes: lst.size };
}

/**
 * 核验输出 PNG 为合法 8-bit RGBA（colorType === 6）且尺寸匹配。
 */
export function verifyRgbaPngOutput(pngPath, { expectedWidth = null, expectedHeight = null, fsMod = fs } = {}) {
  const lst = fsMod.lstatSync(pngPath, { throwIfNoEntry: false });
  if (!lst || lst.isSymbolicLink() || !lst.isFile() || lst.size < 33) {
    throw makeMattingError('MATTING_OUTPUT_VERIFY_FAILED', `输出 PNG 缺失或为空：${pngPath}`, EXIT_GATE_FAIL);
  }
  const hdr = Buffer.alloc(33);
  const fd = fsMod.openSync(pngPath, 'r');
  try { fsMod.readSync(fd, hdr, 0, 33, 0); } finally { fsMod.closeSync(fd); }
  if (!hdr.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) || hdr.subarray(12, 16).toString('ascii') !== 'IHDR') {
    throw makeMattingError('MATTING_OUTPUT_VERIFY_FAILED', `输出文件非合法 PNG 魔数头：${pngPath}`, EXIT_GATE_FAIL);
  }
  const width = hdr.readUInt32BE(16);
  const height = hdr.readUInt32BE(20);
  const bitDepth = hdr[24];
  const colorType = hdr[25];
  if (colorType !== 6 || bitDepth !== 8) {
    throw makeMattingError(
      'MATTING_OUTPUT_VERIFY_FAILED',
      `输出 PNG 非 8-bit RGBA（实际 bitDepth=${bitDepth}, colorType=${colorType}，要求 8/6）`,
      EXIT_GATE_FAIL,
    );
  }
  if ((expectedWidth && width !== expectedWidth) || (expectedHeight && height !== expectedHeight)) {
    throw makeMattingError(
      'MATTING_OUTPUT_VERIFY_FAILED',
      `输出 PNG 尺寸 ${width}x${height} 与预期 ${expectedWidth}x${expectedHeight} 不一致`,
      EXIT_GATE_FAIL,
    );
  }
  const { sha256, sizeBytes } = sha256FileStreamSync(pngPath, fsMod);
  return { width, height, bitDepth, colorType: 'RGBA', sizeBytes, sha256 };
}

/**
 * 三格式视频输出实测校验（闭合 R3 P1-1 & P1-2 & P2-5）。
 */
export function verifyVideoOutput({
  ffmpegBin,
  ffprobeBin,
  videoPath,
  format,
  expectedFrames,
  maxFrameDelta = 1,
  outW,
  outH,
  timeoutMs = 60000,
  fsMod = fs,
  execFileSyncFn = execFileSync,
} = {}) {
  const lst = fsMod.lstatSync(videoPath, { throwIfNoEntry: false });
  if (!lst || lst.isSymbolicLink() || !lst.isFile() || lst.size === 0) {
    throw makeMattingError('MATTING_OUTPUT_VERIFY_FAILED', `输出视频缺失或为空：${videoPath}`, EXIT_GATE_FAIL);
  }

  let parsed;
  try {
    const raw = execFileSyncFn(
      ffprobeBin,
      ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-print_format', 'json', '-show_streams', '-show_format', videoPath],
      { encoding: 'utf8', shell: false, windowsHide: true, timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 },
    );
    parsed = JSON.parse(String(raw || ''));
  } catch (err) {
    throw makeMattingError('MATTING_OUTPUT_VERIFY_FAILED', `输出视频 ffprobe 校验失败：${err.message}`, EXIT_GATE_FAIL);
  }

  const outStream = Array.isArray(parsed?.streams) ? parsed.streams[0] : null;
  if (!outStream) {
    throw makeMattingError('MATTING_OUTPUT_VERIFY_FAILED', '输出视频缺少主视频流', EXIT_GATE_FAIL);
  }

  const codecName = String(outStream.codec_name || '');
  const profile = outStream.profile !== undefined ? String(outStream.profile) : null;
  const pixFmt = String(outStream.pix_fmt || '');
  const colorRange = outStream.color_range !== undefined ? String(outStream.color_range) : null;
  const alphaModeTag = outStream.tags?.alpha_mode ?? outStream.tags?.ALPHA_MODE ?? null;
  const outFrames = Number(outStream.nb_read_frames || outStream.nb_frames || 0);
  const vW = Number(outStream.width || outW);
  const vH = Number(outStream.height || outH);
  const expectedPlaneBytes = vW * vH;

  if (Number.isInteger(expectedFrames) && expectedFrames > 0) {
    if (!Number.isInteger(outFrames) || outFrames <= 0 || Math.abs(outFrames - expectedFrames) > maxFrameDelta) {
      throw makeMattingError(
        'MATTING_OUTPUT_VERIFY_FAILED',
        `输出视频实读帧数 ${outFrames} 与预期 ${expectedFrames} 偏差超过 ±${maxFrameDelta}`,
        EXIT_GATE_FAIL,
      );
    }
  }

  let hasAlpha = false;
  if (format === 'webm-alpha') {
    if (codecName !== 'vp9' || String(alphaModeTag ?? '') !== '1') {
      throw makeMattingError(
        'MATTING_OUTPUT_VERIFY_FAILED',
        `webm-alpha 校验失败：期望 codec_name=vp9 且 tags.alpha_mode="1"，实际 codec=${codecName}, alpha_mode=${alphaModeTag}`,
        EXIT_GATE_FAIL,
      );
    }
    let alphaBuf;
    try {
      alphaBuf = execFileSyncFn(
        ffmpegBin,
        ['-nostdin', '-protocol_whitelist', 'file,pipe', '-v', 'error', '-c:v', 'libvpx-vp9', '-i', videoPath, '-vf', 'alphaextract,format=gray', '-frames:v', '1', '-f', 'rawvideo', 'pipe:1'],
        { shell: false, windowsHide: true, timeout: timeoutMs, maxBuffer: Math.max(16 * 1024 * 1024, expectedPlaneBytes + 65536) },
      );
    } catch (err) {
      throw makeMattingError('MATTING_OUTPUT_VERIFY_FAILED', `webm-alpha 首帧 Alpha 解码核验失败：${err.message}`, EXIT_GATE_FAIL);
    }
    if (!Buffer.isBuffer(alphaBuf) || alphaBuf.length !== expectedPlaneBytes) {
      throw makeMattingError(
        'MATTING_OUTPUT_VERIFY_FAILED',
        `webm-alpha 首帧 Alpha 字节数不符（期望 ${expectedPlaneBytes}，实际 ${alphaBuf?.length ?? 0}）`,
        EXIT_GATE_FAIL,
      );
    }
    hasAlpha = true;
  } else if (format === 'prores4444') {
    if (codecName !== 'prores' || !String(profile ?? '').includes('4444') || !/^yuva444p(10|12)le$/.test(pixFmt)) {
      throw makeMattingError(
        'MATTING_OUTPUT_VERIFY_FAILED',
        `prores4444 校验失败：期望 codec=prores、profile 含 4444 且 pix_fmt 为 yuva444p10le/yuva444p12le，实际 codec=${codecName}, profile=${profile}, pix_fmt=${pixFmt}`,
        EXIT_GATE_FAIL,
      );
    }
    let alphaBuf;
    try {
      alphaBuf = execFileSyncFn(
        ffmpegBin,
        ['-nostdin', '-protocol_whitelist', 'file,pipe', '-v', 'error', '-i', videoPath, '-vf', 'alphaextract,format=gray', '-frames:v', '1', '-f', 'rawvideo', 'pipe:1'],
        { shell: false, windowsHide: true, timeout: timeoutMs, maxBuffer: Math.max(16 * 1024 * 1024, expectedPlaneBytes + 65536) },
      );
    } catch (err) {
      throw makeMattingError('MATTING_OUTPUT_VERIFY_FAILED', `prores4444 首帧 Alpha 解码核验失败：${err.message}`, EXIT_GATE_FAIL);
    }
    if (!Buffer.isBuffer(alphaBuf) || alphaBuf.length !== expectedPlaneBytes) {
      throw makeMattingError(
        'MATTING_OUTPUT_VERIFY_FAILED',
        `prores4444 首帧 Alpha 字节数不符（期望 ${expectedPlaneBytes}，实际 ${alphaBuf?.length ?? 0}）`,
        EXIT_GATE_FAIL,
      );
    }
    hasAlpha = true;
  } else if (format === 'matte-pair') {
    if (codecName !== 'h264' || pixFmt !== 'yuvj420p' || colorRange !== 'pc') {
      throw makeMattingError(
        'MATTING_OUTPUT_VERIFY_FAILED',
        `matte-pair 全范围遮罩校验失败：期望 codec=h264, pix_fmt=yuvj420p, color_range=pc，实际 codec=${codecName}, pix_fmt=${pixFmt}, color_range=${colorRange}`,
        EXIT_GATE_FAIL,
      );
    }
    hasAlpha = false;
  } else {
    throw makeMattingError('MATTING_BAD_ARGS', `未知视频输出格式：${format}`, EXIT_BAD_ARGS);
  }

  const { sha256, sizeBytes } = sha256FileStreamSync(videoPath, fsMod);
  return {
    sizeBytes,
    sha256,
    codecName,
    profile,
    pixFmt,
    colorRange,
    hasAlpha,
    alphaModeTag: alphaModeTag !== null ? String(alphaModeTag) : null,
    frameCount: outFrames,
    width: vW,
    height: vH,
  };
}

export function buildMattePairMetaPath(outPath) {
  return `${outPath}.meta.json`;
}

export function writeMattePairMeta({
  outPath,
  inputInfo,
  sourceSha256,
  verifiedOut,
  engine,
  licenseNotice,
  fsMod = fs,
}) {
  const metaPath = buildMattePairMetaPath(outPath);
  const tmpMeta = path.join(path.dirname(metaPath), `.${path.basename(metaPath)}.part.${process.pid}`);
  const payload = {
    schemaVersion: 1,
    kind: 'dsbot-hive.matte-pair',
    sourceVideo: {
      fileName: path.basename(inputInfo.absIn),
      sha256: sourceSha256,
      streamIndex: inputInfo.streamIndex,
      width: inputInfo.width,
      height: inputInfo.height,
      fpsRational: inputInfo.fpsRational,
      durationSec: inputInfo.durationSec,
      frameCount: inputInfo.probedFrames,
    },
    matteVideo: {
      fileName: path.basename(outPath),
      sha256: verifiedOut.sha256,
      sizeBytes: verifiedOut.sizeBytes,
      codecName: verifiedOut.codecName,
      pixFmt: verifiedOut.pixFmt,
      colorRange: verifiedOut.colorRange,
      frameCount: verifiedOut.frameCount,
    },
    engine,
    licenseNotice,
    generatedAt: new Date().toISOString(),
  };
  fsMod.writeFileSync(tmpMeta, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  fsMod.renameSync(tmpMeta, metaPath);
  return metaPath;
}

/**
 * 单步零模型绿幕/纯色背景视频抠像（支持 webm-alpha / matte-pair / prores4444）。
 */
export function runChromakeyVideo({
  ffmpegBin,
  ffprobeBin,
  inputPath,
  outPath,
  format = 'webm-alpha',
  keyColor = '0x00b140',
  keyMode = 'chromakey',
  similarity = 0.15,
  blend = 0.08,
  noDespill = false,
  maxDurationSec = 300,
  timeoutMs = 1200000,
  overwrite = false,
  fsMod = fs,
  platform = process.platform,
  execFileSyncFn = execFileSync,
} = {}) {
  const started = performance.now();
  validateSafePath(inputPath, { platform, label: '输入视频' });
  validateSafePath(outPath, { platform, label: '输出视频' });
  assertNotSamePhysicalFile(inputPath, outPath, { platform, fsMod });

  const absOut = path.resolve(outPath);
  const metaPathTarget = format === 'matte-pair' ? buildMattePairMetaPath(absOut) : null;
  if (!overwrite) {
    if (fsMod.existsSync(absOut)) {
      throw makeMattingError('MATTING_OUTPUT_EXISTS', `输出文件已存在（未传 --overwrite）：${absOut}`, EXIT_GATE_FAIL);
    }
    if (metaPathTarget && fsMod.existsSync(metaPathTarget)) {
      throw makeMattingError('MATTING_OUTPUT_EXISTS', `伴生元数据已存在（未传 --overwrite）：${metaPathTarget}`, EXIT_GATE_FAIL);
    }
  }

  const normColor = normalizeKeyColor(keyColor);
  const inputInfo = probeVideoStream(ffprobeBin, inputPath, { maxDurationSec, timeoutMs: Math.min(timeoutMs, 30000), fsMod, platform, execFileSyncFn });
  const despillType = (!noDespill && format !== 'matte-pair') ? detectDespillType(normColor) : null;

  const vIdx = inputInfo.streamIndex;
  const scalePrefix = inputInfo.needsEvenScale ? `scale=${inputInfo.width}:${inputInfo.height},` : '';
  const keyFilter = `${keyMode}=${normColor}:${similarity}:${blend}`;
  const despillSuffix = despillType ? `,despill=type=${despillType}` : '';

  const outDir = path.dirname(absOut);
  fsMod.mkdirSync(outDir, { recursive: true });
  const ext = path.extname(absOut);
  const base = path.basename(absOut, ext);
  const tmpOut = path.join(outDir, `.${base}.part.${process.pid}${ext}`);

  const ffArgs = ['-nostdin', '-protocol_whitelist', 'file,pipe', '-v', 'error', '-y', '-i', inputInfo.absIn];
  if (format === 'webm-alpha') {
    ffArgs.push(
      '-filter_complex', `[0:${vIdx}]${scalePrefix}${keyFilter}${despillSuffix},format=yuva420p[v]`,
      '-map', '[v]',
    );
    if (inputInfo.hasAudio) ffArgs.push('-map', '0:a?', '-c:a', 'libopus', '-b:a', '128k');
    else ffArgs.push('-an');
    ffArgs.push('-fps_mode', 'passthrough', '-c:v', 'libvpx-vp9', '-crf', '24', '-b:v', '0', '-row-mt', '1', '-auto-alt-ref', '0', tmpOut);
  } else if (format === 'matte-pair') {
    ffArgs.push(
      '-filter_complex', `[0:${vIdx}]${scalePrefix}format=yuva420p,${keyFilter},alphaextract,format=yuvj420p[m]`,
      '-map', '[m]', '-an',
      '-fps_mode', 'passthrough', '-c:v', 'libx264', '-crf', '16', '-color_range', 'pc', '-movflags', '+faststart', tmpOut,
    );
  } else {
    ffArgs.push(
      '-filter_complex', `[0:${vIdx}]${scalePrefix}${keyFilter}${despillSuffix},format=yuva444p10le[v]`,
      '-map', '[v]',
    );
    if (inputInfo.hasAudio) ffArgs.push('-map', '0:a?', '-c:a', 'pcm_s16le');
    else ffArgs.push('-an');
    ffArgs.push('-fps_mode', 'passthrough', '-c:v', 'prores_ks', '-profile:v', '4', tmpOut);
  }

  try {
    try {
      execFileSyncFn(ffmpegBin, ffArgs, { encoding: 'utf8', shell: false, windowsHide: true, timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 });
    } catch (err) {
      if (err?.code === 'ETIMEDOUT' || err?.signal === 'SIGTERM' || err?.signal === 'SIGKILL') {
        throw makeMattingError('MATTING_TIMEOUT', `FFmpeg 绿幕抠像超时（>${timeoutMs}ms）`, EXIT_GATE_FAIL);
      }
      throw makeMattingError('MATTING_FFMPEG_ENCODE_FAILED', `FFmpeg 绿幕抠像编码失败：${err.stderr || err.message}`, EXIT_GATE_FAIL);
    }

    const verified = verifyVideoOutput({
      ffmpegBin,
      ffprobeBin,
      videoPath: tmpOut,
      format,
      expectedFrames: inputInfo.probedFrames,
      maxFrameDelta: 2,
      outW: inputInfo.width,
      outH: inputInfo.height,
      timeoutMs: Math.min(timeoutMs, 60000),
      fsMod,
      execFileSyncFn,
    });

    fsMod.renameSync(tmpOut, absOut);

    let metaPath = null;
    if (format === 'matte-pair') {
      const { sha256: sourceSha256 } = sha256FileStreamSync(inputInfo.absIn, fsMod);
      metaPath = writeMattePairMeta({
        outPath: absOut,
        inputInfo,
        sourceSha256,
        verifiedOut: verified,
        engine: 'chromakey',
        licenseNotice: 'Generated locally via host FFmpeg chromakey/colorkey filter (no ML weights).',
        fsMod,
      });
    }

    return {
      ok: true,
      action: 'video',
      engine: 'chromakey',
      format,
      activeProvider: null,
      input: {
        path: inputInfo.absIn,
        streamIndex: inputInfo.streamIndex,
        width: inputInfo.width,
        height: inputInfo.height,
        fpsRational: inputInfo.fpsRational,
        isVfr: inputInfo.isVfr,
        durationSec: inputInfo.durationSec,
        hasAudio: inputInfo.hasAudio,
        rotationApplied: inputInfo.rotationApplied,
      },
      output: {
        path: absOut,
        metaPath,
        sizeBytes: verified.sizeBytes,
        sha256: verified.sha256,
        codecName: verified.codecName,
        profile: verified.profile,
        pixFmt: verified.pixFmt,
        colorRange: verified.colorRange,
        hasAlpha: verified.hasAlpha,
        alphaModeTag: verified.alphaModeTag,
        expectedFrames: inputInfo.probedFrames,
        frameCount: verified.frameCount,
      },
      params: { inferSize: null, temporalEma: null, guidedRadius: null },
      elapsedMs: Math.round(performance.now() - started),
      warnings: [],
      guidance: `已完成绿幕视频抠像（${format}），共 ${verified.frameCount} 帧。`,
    };
  } catch (err) {
    try { fsMod.unlinkSync(tmpOut); } catch { /* ignore */ }
    throw err;
  }
}
