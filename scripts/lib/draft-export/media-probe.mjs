/**
 * dsbot-hive: 免 shell 的 ffprobe 媒体流元数据探测器（过滤 attached_pic 封面流，零第三方依赖）
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { assertNoSymlinkFile, makeDeError } from './probe.mjs';

export function parseRationalStr(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  const s = String(raw).trim();
  const frac = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac) {
    const n = Number(frac[1]);
    const d = Number(frac[2]);
    if (Number.isInteger(n) && Number.isInteger(d) && n > 0 && d > 0 && n / d <= 240) {
      return [n, d];
    }
    return null;
  }
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const v = Number(s);
    if (Number.isFinite(v) && v > 0 && v <= 240) {
      if (Number.isInteger(v)) return [v, 1];
      return [Math.round(v * 1000), 1000];
    }
  }
  return null;
}

export function probeMediaFile(
  absPath,
  { expectedKind = 'any', ffprobeBin = '', fsMod = fs, execFileSyncFn = execFileSync } = {},
) {
  assertNoSymlinkFile(absPath, expectedKind === 'audio' ? '音频文件' : '媒体文件', fsMod);
  const bin = ffprobeBin || 'ffprobe';

  let stdout = '';
  try {
    stdout = execFileSyncFn(
      bin,
      ['-v', 'error', '-show_format', '-show_streams', '-print_format', 'json', absPath],
      {
        encoding: 'utf8',
        timeout: 30000,
        windowsHide: true,
        shell: false,
        maxBuffer: 8 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
  } catch (err) {
    if (err?.code === 'ENOENT') {
      throw makeDeError('DE_FFPROBE_MISSING', `未检测到可执行 ffprobe（${bin}），请先安装 FFmpeg/ffprobe`, 3);
    }
    throw makeDeError('DE_MEDIA_PROBE_FAILED', `ffprobe 探测媒体失败（${path.basename(absPath)}）：${err?.message || '未知错误'}`, 1);
  }

  let parsed;
  try {
    parsed = JSON.parse(String(stdout || ''));
  } catch {
    throw makeDeError('DE_MEDIA_PROBE_FAILED', `ffprobe 输出非合法 JSON（${path.basename(absPath)}）`, 1);
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.streams)) {
    throw makeDeError('DE_MEDIA_PROBE_FAILED', `ffprobe 输出缺少 streams（${path.basename(absPath)}）`, 1);
  }

  const realVideoStreams = parsed.streams.filter(
    (s) => s && s.codec_type === 'video' && Number(s.disposition?.attached_pic || 0) !== 1,
  );
  const audioStreams = parsed.streams.filter((s) => s && s.codec_type === 'audio');

  if (expectedKind === 'video' && realVideoStreams.length === 0) {
    throw makeDeError('DE_MEDIA_PROBE_FAILED', `视频文件不含有效视频流（已过滤 attached_pic 封面流）：${path.basename(absPath)}`, 1);
  }
  if (expectedKind === 'audio' && audioStreams.length === 0) {
    throw makeDeError('DE_MEDIA_PROBE_FAILED', `音频文件不含有效音频流：${path.basename(absPath)}`, 1);
  }

  const fmtDur = Number(parsed.format?.duration);
  let durationSec = Number.isFinite(fmtDur) && fmtDur > 0 ? fmtDur : NaN;
  if (!Number.isFinite(durationSec)) {
    const candidates = [...realVideoStreams, ...audioStreams]
      .map((s) => Number(s.duration))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (candidates.length > 0) durationSec = Math.max(...candidates);
  }
  const durationUs = Math.round(durationSec * 1_000_000);
  if (!Number.isSafeInteger(durationUs) || durationUs <= 0) {
    throw makeDeError('DE_MEDIA_PROBE_FAILED', `媒体时长无效或 <= 0（${path.basename(absPath)}）`, 1);
  }

  const v0 = realVideoStreams[0] || null;
  const a0 = audioStreams[0] || null;
  const width = v0 ? Number(v0.width || v0.coded_width || 0) : 0;
  const height = v0 ? Number(v0.height || v0.coded_height || 0) : 0;
  if (expectedKind === 'video' && (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0)) {
    throw makeDeError('DE_MEDIA_PROBE_FAILED', `视频流分辨率无效（${path.basename(absPath)}）`, 1);
  }

  const fpsRational =
    (v0 && (parseRationalStr(v0.avg_frame_rate) || parseRationalStr(v0.r_frame_rate))) || [30, 1];
  const sampleRate = a0 ? Number(a0.sample_rate || 0) : 0;
  const channels = a0 ? Number(a0.channels || 0) : 0;
  const stat = fsMod.statSync(absPath);

  return {
    absPath,
    bytes: stat.size,
    duration_s: Math.round(durationSec * 1000) / 1000,
    duration_us: durationUs,
    has_video: realVideoStreams.length > 0,
    has_audio: audioStreams.length > 0,
    width,
    height,
    fps_rational: fpsRational,
    sample_rate: Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : null,
    channels: Number.isFinite(channels) && channels > 0 ? channels : null,
  };
}
