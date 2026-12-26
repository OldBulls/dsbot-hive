/**
 * dsbot-hive: 剪映 / CapCut 明文标准草稿包正向构建器（微秒排轴、双语双文字轨零漂移、自包含媒体拷贝）
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  computeSpokenClockDigest,
  defaultCanvasAndLayout,
  parseFpsRational,
  parseJsonStrict,
  validateBilingualIrForExport,
} from '../subtitles/ir-builder.mjs';
import { validateAndNormalizeChapters } from '../subtitles/exporters.mjs';
import {
  assertNoSymlinkFile,
  assertSafeDraftPath,
  assertSafeOutputDir,
  DEFAULT_SKILL_ROOT,
  DRAFT_EXPORT_GENERATOR,
  makeDeError,
  MANIFEST_KIND,
  PLACEHOLDER_PREFIX,
  probeDraftClients,
  resolveRealThroughExistingAncestor,
} from './probe.mjs';
import { probeMediaFile } from './media-probe.mjs';
import { validateDraftDir } from './validator.mjs';

const VALID_TARGETS = new Set(['jianying', 'capcut']);
const VALID_ASPECTS = new Set(['9:16', '16:9', '1:1', '4:5']);
const CLIP_BOUNDS_TOLERANCE_US = 50_000;
const CAPTION_TAIL_TOLERANCE_US = 500_000;

export function secToUs(sec) {
  const n = Number(sec);
  if (!Number.isFinite(n) || n < 0) return NaN;
  return Math.round(n * 1_000_000);
}

export function computeSubtitleTransformY(canvasHeight, marginV, fontPx) {
  const raw = -1 + (2 * (Number(marginV) + 0.5 * Number(fontPx))) / Number(canvasHeight);
  return Math.round(raw * 1_000_000) / 1_000_000;
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function upperUuid() {
  return crypto.randomUUID().toUpperCase();
}

function sanitizeSlug(raw, fallback = 'draft') {
  const cleaned = String(raw || '')
    .normalize('NFC')
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

function formatTimestampSlug(date = new Date()) {
  const p2 = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p2(date.getMonth() + 1)}${p2(date.getDate())}-${p2(date.getHours())}${p2(date.getMinutes())}${p2(date.getSeconds())}`;
}

function inferAspectFromDims(w, h) {
  if (!w || !h) return '9:16';
  const r = w / h;
  if (Math.abs(r - 9 / 16) < 0.08) return '9:16';
  if (Math.abs(r - 16 / 9) < 0.08) return '16:9';
  if (Math.abs(r - 1) < 0.08) return '1:1';
  if (Math.abs(r - 4 / 5) < 0.08) return '4:5';
  return w >= h ? '16:9' : '9:16';
}

function parseSrtTimeSec(ts) {
  const m = String(ts || '').trim().match(/^(?:(\d{1,2}):)?(\d{2}):(\d{2})[,.](\d{1,3})$/);
  if (!m) return NaN;
  const hh = m[1] ? Number(m[1]) : 0;
  const mm = Number(m[2]);
  const ss = Number(m[3]);
  const ms = Number(m[4].padEnd(3, '0'));
  return Math.round((hh * 3600 + mm * 60 + ss + ms / 1000) * 1000) / 1000;
}

/**
 * 严格单行 SRT 解析器：若单个字幕块出现多行文本，直接报 DE_CAPTION_MULTILINE（须先经 bilingual-subtitles.mjs compile 分轨）。
 */
function parseStrictSingleLineSrt(rawText) {
  const norm = String(rawText || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = norm.split(/\n{2,}/);
  const cues = [];
  for (const blk of blocks) {
    const lines = blk.split('\n').map((l) => l.trimEnd()).filter((l) => l.length > 0);
    if (lines.length === 0) continue;
    if (lines[0].startsWith('WEBVTT') || lines[0].startsWith('NOTE')) continue;
    let tIdx = 0;
    if (!lines[0].includes('-->') && lines.length >= 2 && lines[1].includes('-->')) tIdx = 1;
    if (!lines[tIdx] || !lines[tIdx].includes('-->')) {
      throw makeDeError('DE_CAPTIONS_INVALID', 'SRT 文件存在无法解析的时间码块', 1);
    }
    const [rawS, rawERest] = lines[tIdx].split('-->');
    const rawE = String(rawERest || '').trim().split(/\s+/)[0];
    const startSec = parseSrtTimeSec(rawS);
    const endSec = parseSrtTimeSec(rawE);
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec)) {
      throw makeDeError('DE_CAPTIONS_INVALID', 'SRT 时间码格式非法', 1);
    }
    const textLines = lines.slice(tIdx + 1).map((l) => l.trim()).filter(Boolean);
    if (textLines.length === 0) {
      throw makeDeError('DE_CAPTIONS_INVALID', 'SRT 存在空文本字幕块', 1);
    }
    if (textLines.length > 1) {
      throw makeDeError('DE_CAPTION_MULTILINE', '单条 SRT 字幕包含多行文本，请先经 bilingual-subtitles.mjs compile 编译为双轨 IR', 1);
    }
    cues.push({
      id: `srt_${String(cues.length + 1).padStart(3, '0')}`,
      start_s: startSec,
      end_s: endSec,
      text: textLines[0],
    });
  }
  if (cues.length === 0) {
    throw makeDeError('DE_CAPTIONS_INVALID', 'SRT 不含有效时间轴字幕块', 1);
  }
  return cues;
}

function validateTrackCuesToUs(cues, trackLabel) {
  const out = [];
  let prevEndUs = -1;
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i];
    const text = String(c?.text ?? '');
    if (/[\r\n]/.test(text)) {
      throw makeDeError('DE_CAPTION_MULTILINE', `${trackLabel}[${i}] 包含非法换行符`, 1);
    }
    if (!text.trim()) {
      throw makeDeError('DE_CAPTIONS_INVALID', `${trackLabel}[${i}] 文本为空`, 1);
    }
    const startUs = secToUs(c.start_s);
    const endUs = secToUs(c.end_s);
    if (!Number.isSafeInteger(startUs) || !Number.isSafeInteger(endUs)) {
      throw makeDeError('DE_CAPTIONS_INVALID', `${trackLabel}[${i}] 时间戳非法`, 1);
    }
    const durUs = endUs - startUs;
    if (durUs <= 0) {
      throw makeDeError('DE_CAPTION_OVERLAP', `${trackLabel}[${i}] 结束时间必须晚于开始时间`, 1);
    }
    if (prevEndUs > startUs) {
      throw makeDeError('DE_CAPTION_OVERLAP', `${trackLabel}[${i}] 与前一条字幕重叠（${prevEndUs} > ${startUs}）`, 1);
    }
    prevEndUs = endUs;
    out.push({ id: String(c.id || `SUB${i + 1}`), startUs, endUs, durUs, text });
  }
  return out;
}

function parseClipsJson(clipsJsonPath, fsMod, cwd) {
  assertNoSymlinkFile(clipsJsonPath, 'clips-json', fsMod);
  let doc;
  try {
    doc = parseJsonStrict(fsMod.readFileSync(clipsJsonPath, 'utf8'), 'clips-json');
  } catch (err) {
    throw makeDeError('DE_BAD_ARGS', `clips-json 解析失败：${err?.message || ''}`, 2);
  }
  const list = Array.isArray(doc) ? doc : (Array.isArray(doc?.clips) ? doc.clips : null);
  if (!list || list.length === 0) {
    throw makeDeError('DE_BAD_ARGS', 'clips-json 必须为非空数组或含非空 clips 数组', 2);
  }
  const baseDir = path.dirname(clipsJsonPath);
  return list.map((item, idx) => {
    if (!item || typeof item !== 'object' || typeof item.path !== 'string' || !item.path.trim()) {
      throw makeDeError('DE_BAD_ARGS', `clips[${idx}] 缺少有效 path`, 2);
    }
    const resolved = assertSafeDraftPath(item.path, `clips[${idx}].path`, { cwd: baseDir || cwd });
    const inS = item.in_s !== undefined ? Number(item.in_s) : 0;
    const outS = item.out_s !== undefined ? Number(item.out_s) : undefined;
    if (!Number.isFinite(inS) || inS < 0) {
      throw makeDeError('DE_BAD_ARGS', `clips[${idx}].in_s 非法`, 2);
    }
    if (outS !== undefined && (!Number.isFinite(outS) || outS <= inS)) {
      throw makeDeError('DE_BAD_ARGS', `clips[${idx}] 必须满足 in_s < out_s`, 2);
    }
    return { absPath: resolved, in_s: inS, out_s: outS };
  });
}

function listAllRelFilesNoSymlink(rootDir, fsMod) {
  const relFiles = [];
  const stack = [''];
  while (stack.length > 0) {
    const rel = stack.pop();
    const cur = rel ? path.join(rootDir, rel) : rootDir;
    const entries = fsMod.readdirSync(cur);
    for (const name of entries) {
      const childRel = rel ? `${rel}/${name}` : name;
      const full = path.join(cur, name);
      const st = fsMod.lstatSync(full, { throwIfNoEntry: false });
      if (!st) continue;
      if (st.isSymbolicLink()) {
        throw makeDeError('DE_FOREIGN_DRAFT_PROTECTED', `目标目录含未受信任符号链接：${childRel}，已保护拒绝覆盖`, 1);
      }
      if (st.isDirectory()) {
        stack.push(childRel);
      } else if (st.isFile()) {
        relFiles.push(childRel);
      } else {
        throw makeDeError('DE_FOREIGN_DRAFT_PROTECTED', `目标目录含非常规文件项：${childRel}，已保护拒绝覆盖`, 1);
      }
    }
  }
  return relFiles;
}

function checkTargetOverwriteSafety(finalDir, overwrite, fsMod) {
  const st = fsMod.lstatSync(finalDir, { throwIfNoEntry: false });
  if (!st) return { exists: false };
  if (st.isSymbolicLink()) {
    throw makeDeError('DE_SYMLINK_FORBIDDEN', '目标输出目录不能为符号链接', 1);
  }
  if (!st.isDirectory()) {
    throw makeDeError('DE_OUTPUT_EXISTS', '目标路径已存在且非目录', 1);
  }
  const entries = fsMod.readdirSync(finalDir);
  if (entries.length === 0) return { exists: true, empty: true };
  if (!overwrite) {
    throw makeDeError('DE_OUTPUT_EXISTS', `目标草稿目录已存在且非空，请传 --overwrite 或更换目录：${path.basename(finalDir)}`, 1);
  }
  const manifestPath = path.join(finalDir, 'draft_export_manifest.json');
  const mst = fsMod.lstatSync(manifestPath, { throwIfNoEntry: false });
  if (!mst || mst.isSymbolicLink() || !mst.isFile()) {
    throw makeDeError('DE_FOREIGN_DRAFT_PROTECTED', '目标非空目录缺少本工具签发的 draft_export_manifest.json，已保护拒绝覆盖', 1);
  }
  let doc;
  try {
    doc = parseJsonStrict(fsMod.readFileSync(manifestPath, 'utf8'), 'draft_export_manifest.json');
  } catch {
    throw makeDeError('DE_FOREIGN_DRAFT_PROTECTED', '目标目录清单损坏，已保护拒绝覆盖', 1);
  }
  const validHeader =
    doc &&
    typeof doc === 'object' &&
    doc.schemaVersion === 1 &&
    doc.kind === MANIFEST_KIND &&
    typeof doc.generator === 'string' &&
    doc.generator.startsWith('dsbot-hive/draft-export@') &&
    VALID_TARGETS.has(doc.target) &&
    typeof doc.draft_name === 'string' &&
    doc.draft_name.trim().length > 0 &&
    typeof doc.draft_id === 'string' &&
    doc.draft_id.trim().length > 0 &&
    typeof doc.exported_at === 'string' &&
    !Number.isNaN(Date.parse(doc.exported_at)) &&
    doc.files &&
    typeof doc.files === 'object' &&
    Array.isArray(doc.media_assets) &&
    doc.media_assets.length > 0;
  if (!validHeader) {
    throw makeDeError('DE_FOREIGN_DRAFT_PROTECTED', '目标目录 draft_export_manifest.json 签名结构不完整或为伪造清单，已保护拒绝覆盖', 1);
  }
  try {
    validateDraftDir(finalDir, { verifyMedia: false, strictPortable: false, fsMod });
  } catch (err) {
    throw makeDeError(
      'DE_FOREIGN_DRAFT_PROTECTED',
      `目标目录未通过本工具草稿完整性核验（${err?.code || 'INVALID'}），疑似外源或被篡改目录，已保护拒绝覆盖`,
      1,
    );
  }
  const allowedRelFiles = new Set([
    'draft_content.json',
    'draft_info.json',
    'draft_meta_info.json',
    'draft_export_manifest.json',
  ]);
  if (doc.files?.native_chapters) {
    allowedRelFiles.add(doc.files.native_chapters.path || 'native-chapters.json');
  }
  for (const asset of doc.media_assets) {
    if (asset && typeof asset.rel_path === 'string') allowedRelFiles.add(asset.rel_path);
  }
  const actualRelFiles = listAllRelFilesNoSymlink(finalDir, fsMod);
  const foreignFile = actualRelFiles.find((rel) => !allowedRelFiles.has(rel));
  if (foreignFile) {
    throw makeDeError(
      'DE_FOREIGN_DRAFT_PROTECTED',
      `目标目录含未在本工具清单登记的外源子文件（${foreignFile}），已保护拒绝覆盖`,
      1,
    );
  }
  return { exists: true, empty: false, owned: true };
}

function makeTextMaterial({ id, cueId, text, fontPx, colorRgb, hexColor }) {
  const codePointLen = Array.from(text).length;
  const ptSize = Math.max(5, Math.round((fontPx / 4.5) * 10) / 10);
  const contentObj = {
    text,
    styles: [
      {
        fill: {
          alpha: 1.0,
          content: {
            render_type: 'solid',
            solid: { alpha: 1.0, color: colorRgb },
          },
        },
        strokes: [
          {
            content: { solid: { alpha: 1.0, color: [0.0, 0.0, 0.0] } },
            width: 0.08,
          },
        ],
        font: { id: '', path: '' },
        range: [0, codePointLen],
        size: ptSize,
        bold: colorRgb[0] === 1 && colorRgb[1] === 1 && colorRgb[2] === 1,
        italic: false,
        underline: false,
      },
    ],
  };
  return {
    id,
    cue_id: cueId,
    type: 'subtitle',
    content: JSON.stringify(contentObj),
    font_size: ptSize,
    text_color: hexColor,
    border_color: '#000000',
    border_width: 0.08,
    alignment: 1,
    typesetting: 0,
    fixed_width: -1,
    fixed_height: -1,
    check_flag: 7,
    letter_spacing: 0.0,
    line_spacing: 0.02,
    global_alpha: 1.0,
    background_alpha: 0.0,
  };
}

function makeDefaultClip(transformY = 0.0) {
  return {
    alpha: 1.0,
    flip: { horizontal: false, vertical: false },
    rotation: 0.0,
    scale: { x: 1.0, y: 1.0 },
    transform: { x: 0.0, y: transformY },
  };
}

/**
 * 构建完整剪映 / CapCut 明文草稿包并执行构建后自校验与原子提交。
 */
export function buildDraftBundle(options = {}, deps = {}) {
  const fsMod = deps.fsMod || fs;
  const execFileSyncFn = deps.execFileSyncFn || execFileSync;
  const platform = deps.platform || process.platform;
  const env = deps.env || process.env;
  const homedir = deps.homedir || os.homedir();
  const cwd = deps.cwd || process.cwd();
  const skillRoot = deps.skillRoot || DEFAULT_SKILL_ROOT;

  const target = options.target || 'jianying';
  if (!VALID_TARGETS.has(target)) {
    throw makeDeError('DE_BAD_ARGS', `非法 --target：${target}（仅支持 jianying|capcut）`, 2);
  }

  const rawVideos = Array.isArray(options.videos) ? options.videos.filter(Boolean) : [];
  const rawClipsJson = options.clipsJson || '';
  if ((rawVideos.length === 0 && !rawClipsJson) || (rawVideos.length > 0 && rawClipsJson)) {
    throw makeDeError('DE_BAD_ARGS', 'build 必须且仅能提供 --video 或 --clips-json 之一', 2);
  }

  const hasOutDir = Boolean(options.outDir);
  const installToDrafts = Boolean(options.installToDrafts);
  if (hasOutDir === installToDrafts) {
    throw makeDeError('DE_BAD_ARGS', 'build 必须且仅能指定 --out-dir 或 --install-to-drafts 之一', 2);
  }

  if (options.captionsIr && options.srt) {
    throw makeDeError('DE_BAD_ARGS', '--captions-ir 与 --srt 不能同时传入', 2);
  }

  const voiceVolume = options.voiceVolume !== undefined ? Number(options.voiceVolume) : 1.0;
  const bgmVolume = options.bgmVolume !== undefined ? Number(options.bgmVolume) : 0.18;
  const bgmFadeInMs = options.bgmFadeInMs !== undefined ? Number(options.bgmFadeInMs) : 500;
  const bgmFadeOutMs = options.bgmFadeOutMs !== undefined ? Number(options.bgmFadeOutMs) : 1200;

  if (!Number.isFinite(voiceVolume) || voiceVolume < 0 || voiceVolume > 2) {
    throw makeDeError('DE_BAD_ARGS', '--voice-volume 必须在 [0, 2] 范围内', 2);
  }
  if (!Number.isFinite(bgmVolume) || bgmVolume < 0 || bgmVolume > 2) {
    throw makeDeError('DE_BAD_ARGS', '--bgm-volume 必须在 [0, 2] 范围内', 2);
  }
  if (!Number.isFinite(bgmFadeInMs) || bgmFadeInMs < 0 || bgmFadeInMs > 30000) {
    throw makeDeError('DE_BAD_ARGS', '--bgm-fade-in-ms 必须在 [0, 30000] 范围内', 2);
  }
  if (!Number.isFinite(bgmFadeOutMs) || bgmFadeOutMs < 0 || bgmFadeOutMs > 30000) {
    throw makeDeError('DE_BAD_ARGS', '--bgm-fade-out-ms 必须在 [0, 30000] 范围内', 2);
  }

  let explicitFpsRational = null;
  if (options.fps !== undefined && options.fps !== '') {
    explicitFpsRational = parseFpsRational(String(options.fps));
    if (!explicitFpsRational) {
      throw makeDeError('DE_BAD_ARGS', `非法 --fps：${options.fps}`, 2);
    }
  }
  if (options.aspect && !VALID_ASPECTS.has(options.aspect)) {
    throw makeDeError('DE_BAD_ARGS', `非法 --aspect：${options.aspect}`, 2);
  }

  const ffprobeBin = options.ffprobeBin ? assertSafeDraftPath(options.ffprobeBin, 'ffprobe-bin', { cwd }) : '';

  // 解析所有输入路径
  let clipSpecs;
  if (rawClipsJson) {
    const clipsAbs = assertSafeDraftPath(rawClipsJson, 'clips-json', { cwd });
    clipSpecs = parseClipsJson(clipsAbs, fsMod, cwd);
  } else {
    clipSpecs = rawVideos.map((v, i) => ({
      absPath: assertSafeDraftPath(v, `video[${i}]`, { cwd }),
      in_s: 0,
      out_s: undefined,
    }));
  }

  const audioAbs = options.audio ? assertSafeDraftPath(options.audio, 'audio', { cwd }) : '';
  const bgmAbs = options.bgm ? assertSafeDraftPath(options.bgm, 'bgm', { cwd }) : '';
  const captionsIrAbs = options.captionsIr ? assertSafeDraftPath(options.captionsIr, 'captions-ir', { cwd }) : '';
  const srtAbs = options.srt ? assertSafeDraftPath(options.srt, 'srt', { cwd }) : '';
  const chaptersAbs = options.chapters ? assertSafeDraftPath(options.chapters, 'chapters', { cwd }) : '';

  const allInputPaths = [
    ...clipSpecs.map((c) => c.absPath),
    audioAbs,
    bgmAbs,
    captionsIrAbs,
    srtAbs,
    chaptersAbs,
  ].filter(Boolean);

  // 决定最终目标目录与路径模式
  const draftId = upperUuid();
  const draftName = String(options.name || sanitizeSlug(path.parse(clipSpecs[0].absPath).name, 'draft')).trim() || 'draft';
  let finalDir;
  let pathMode;
  let metaRootPath = '';
  let metaFoldPath = '';

  if (installToDrafts) {
    const customRoot = options.draftsRoot ? assertSafeDraftPath(options.draftsRoot, 'drafts-root', { cwd }) : '';
    const probeRes = probeDraftClients({
      target,
      draftsRoot: customRoot,
      ffprobeBin,
      fsMod,
      execFileSyncFn,
      platform,
      env,
      homedir,
    });
    const resolvedRoot = customRoot || probeRes.clients[target]?.draftsRoot || '';
    if (!resolvedRoot) {
      throw makeDeError('DE_DRAFTS_ROOT_UNAVAILABLE', `当前系统（${platform}）无默认 ${target} 草稿根目录，请改用 --out-dir 导出便携草稿包`, 1);
    }
    const rootAnc = resolveRealThroughExistingAncestor(resolvedRoot, fsMod, platform);
    if (rootAnc.symlinkAncestor) {
      throw makeDeError('DE_SYMLINK_FORBIDDEN', `目标草稿根目录祖先含符号链接：${path.basename(rootAnc.symlinkAncestor)}`, 1);
    }
    const rootSt = fsMod.lstatSync(resolvedRoot, { throwIfNoEntry: false });
    if (rootSt?.isSymbolicLink()) {
      throw makeDeError('DE_SYMLINK_FORBIDDEN', '目标草稿根目录不能为符号链接', 1);
    }
    if (!rootSt || !rootSt.isDirectory()) {
      throw makeDeError('DE_DRAFTS_ROOT_UNAVAILABLE', `目标 ${target} 草稿根目录不存在，请改用 --out-dir 或确认客户端已初始化`, 1);
    }
    const subFolderName = `${formatTimestampSlug()}-${sanitizeSlug(draftName, 'draft')}-${draftId.slice(0, 8).toLowerCase()}`;
    finalDir = path.join(resolvedRoot, subFolderName);
    pathMode = 'installed-local';
    metaRootPath = resolvedRoot;
    metaFoldPath = finalDir;
  } else {
    const absOut = assertSafeDraftPath(options.outDir, 'out-dir', { cwd });
    finalDir = assertSafeOutputDir(absOut, { inputPaths: allInputPaths, skillRoot, homedir, platform, fsMod });
    pathMode = 'placeholder';
  }

  const targetState = checkTargetOverwriteSafety(finalDir, Boolean(options.overwrite), fsMod);

  // 探测全部媒体（按真实物理路径缓存一次）
  const probedCache = new Map();
  const probeCached = (absPath, expectedKind) => {
    const key = `${expectedKind}:${absPath}`;
    if (!probedCache.has(key)) {
      probedCache.set(key, probeMediaFile(absPath, { expectedKind, ffprobeBin, fsMod, execFileSyncFn }));
    }
    return probedCache.get(key);
  };

  const resolvedClips = clipSpecs.map((spec, idx) => {
    const info = probeCached(spec.absPath, 'video');
    const inUs = secToUs(spec.in_s);
    const rawOutUs = spec.out_s !== undefined ? secToUs(spec.out_s) : info.duration_us;
    if (rawOutUs > info.duration_us + CLIP_BOUNDS_TOLERANCE_US) {
      throw makeDeError('DE_TIMELINE_OUT_OF_BOUNDS', `第 ${idx + 1} 段视频裁剪终点超出源片实测时长`, 1);
    }
    const outUs = Math.min(rawOutUs, info.duration_us);
    const durUs = outUs - inUs;
    if (!Number.isSafeInteger(durUs) || durUs <= 0) {
      throw makeDeError('DE_BAD_ARGS', `第 ${idx + 1} 段视频有效时长必须 > 0`, 2);
    }
    return { ...spec, info, inUs, outUs, durUs };
  });

  const voiceInfo = audioAbs ? probeCached(audioAbs, 'audio') : null;
  const bgmInfo = bgmAbs ? probeCached(bgmAbs, 'audio') : null;

  // 解析并校验字幕输入
  let irDoc = null;
  let spokenCuesUs = [];
  let translationCuesUs = [];
  let baselineCuesSha256 = null;

  if (captionsIrAbs) {
    assertNoSymlinkFile(captionsIrAbs, 'captions-ir', fsMod);
    try {
      irDoc = parseJsonStrict(fsMod.readFileSync(captionsIrAbs, 'utf8'), 'captions-ir');
    } catch (err) {
      throw makeDeError('DE_CAPTIONS_INVALID', `captions-ir JSON 解析失败：${err?.message || ''}`, 1);
    }
    if (irDoc?.translation_track && irDoc.translation_track.affects_spoken_clock !== false) {
      throw makeDeError('DE_SPOKEN_CLOCK_DRIFT', 'captions-ir translation_track.affects_spoken_clock 必须为 false', 1);
    }
    try {
      validateBilingualIrForExport(irDoc);
    } catch (err) {
      throw makeDeError('DE_CAPTIONS_INVALID', `captions-ir 未通过闭合校验：${err?.message || ''}`, 1);
    }
    spokenCuesUs = validateTrackCuesToUs(irDoc.spoken_track.cues, 'spoken_track');
    baselineCuesSha256 = irDoc.spoken_track.baseline_cues_sha256;
    if (irDoc.mode === 'bilingual' && irDoc.translation_track.enabled && irDoc.translation_track.cues.length > 0) {
      translationCuesUs = validateTrackCuesToUs(irDoc.translation_track.cues, 'translation_track');
    }
  } else if (srtAbs) {
    assertNoSymlinkFile(srtAbs, 'srt', fsMod);
    const srtCues = parseStrictSingleLineSrt(fsMod.readFileSync(srtAbs, 'utf8'));
    spokenCuesUs = validateTrackCuesToUs(srtCues, 'srt');
    baselineCuesSha256 = computeSpokenClockDigest(srtCues);
  }

  // 解析并校验可选原生章节（旁件，绝不入画面）
  let normalizedChapters = null;
  if (chaptersAbs) {
    assertNoSymlinkFile(chaptersAbs, 'chapters', fsMod);
    let chDoc;
    try {
      chDoc = parseJsonStrict(fsMod.readFileSync(chaptersAbs, 'utf8'), 'chapters');
    } catch (err) {
      throw makeDeError('DE_CHAPTERS_INVALID', `chapters JSON 解析失败：${err?.message || ''}`, 1);
    }
    try {
      normalizedChapters = validateAndNormalizeChapters(chDoc);
    } catch (err) {
      throw makeDeError('DE_CHAPTERS_INVALID', err?.message || '原生章节格式非法', 1);
    }
  }

  // 画布宽高与帧率优先级：① 显式覆盖 → ② IR canvas → ③ 首段视频实测
  const firstVideo = resolvedClips[0].info;
  const fpsRational = explicitFpsRational || irDoc?.canvas?.fps_rational || firstVideo.fps_rational || [30, 1];
  const fpsValue = Math.round((fpsRational[0] / fpsRational[1]) * 1000) / 1000;
  const aspectRatio = options.aspect || irDoc?.aspect_ratio || inferAspectFromDims(firstVideo.width, firstVideo.height);
  const modeForLayout = irDoc?.mode || 'zh-single';
  const defaultCL = defaultCanvasAndLayout(aspectRatio, modeForLayout, fpsRational);
  const canvasWidth = options.aspect ? defaultCL.canvas.width : (irDoc?.canvas?.width || firstVideo.width || defaultCL.canvas.width);
  const canvasHeight = options.aspect ? defaultCL.canvas.height : (irDoc?.canvas?.height || firstVideo.height || defaultCL.canvas.height);
  const layout = irDoc?.layout && !options.aspect ? irDoc.layout : defaultCL.layout;

  // 准备同父目录临时构建区
  const parentDir = path.dirname(finalDir);
  fsMod.mkdirSync(parentDir, { recursive: true });
  const stageDir = path.join(parentDir, `.draft-export-tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`);
  const mediaOutDir = path.join(stageDir, 'Resources', 'media');

  const warnings = [];
  if (voiceInfo && !options.muteVideoAudio && resolvedClips.some((c) => c.info.has_audio)) {
    warnings.push('已同时传入独立口播音轨且未指定 --mute-video-audio，请确认主视频原声无需静音以防重音');
  }

  try {
    fsMod.mkdirSync(mediaOutDir, { recursive: true });

    // 内容哈希去重拷贝至 Resources/media/
    const copiedBySha = new Map();
    const mediaAssets = [];
    let assetSeq = 0;

    const ensureCopiedAsset = (absPath, kind, info) => {
      const buf = fsMod.readFileSync(absPath);
      const sha = sha256Buffer(buf);
      if (copiedBySha.has(sha)) return copiedBySha.get(sha);
      assetSeq += 1;
      const ext = (path.extname(absPath) || (kind === 'video' ? '.mp4' : '.wav')).toLowerCase();
      const stem = sanitizeSlug(path.parse(absPath).name, kind);
      const fileName = `${String(assetSeq).padStart(2, '0')}_${stem}_${sha.slice(0, 8)}${ext}`;
      const relPath = `Resources/media/${fileName}`;
      fsMod.writeFileSync(path.join(mediaOutDir, fileName), buf);
      const entry = {
        rel_path: relPath,
        placeholder_path: `${PLACEHOLDER_PREFIX}/${relPath}`,
        file_name: fileName,
        kind,
        bytes: buf.length,
        sha256: sha,
        duration_us: info.duration_us,
        width: info.width || 0,
        height: info.height || 0,
      };
      copiedBySha.set(sha, entry);
      mediaAssets.push({
        rel_path: entry.rel_path,
        kind: entry.kind,
        bytes: entry.bytes,
        sha256: entry.sha256,
        duration_us: entry.duration_us,
      });
      return entry;
    };

    const materials = {
      videos: [],
      audios: [],
      texts: [],
      canvases: [],
      speeds: [],
      sound_channel_mappings: [],
      audio_fades: [],
      animations: [],
      effects: [],
      transitions: [],
      stickers: [],
    };
    const metaMediaValues = [];
    const tracks = [];

    // 1) 主视频轨（左闭右开游标拼接）
    const videoSegments = [];
    let videoCursorUs = 0;
    const videoVolume = options.muteVideoAudio ? 0.0 : 1.0;

    for (const clip of resolvedClips) {
      const copied = ensureCopiedAsset(clip.absPath, 'video', clip.info);
      const matId = upperUuid();
      const speedId = upperUuid();
      const canvasId = upperUuid();
      const scmId = upperUuid();
      materials.videos.push({
        id: matId,
        type: 'video',
        path: copied.placeholder_path,
        material_name: copied.file_name,
        duration: clip.info.duration_us,
        width: clip.info.width,
        height: clip.info.height,
        has_audio: clip.info.has_audio,
      });
      materials.speeds.push({ id: speedId, mode: 0, speed: 1.0, type: 'speed' });
      materials.canvases.push({ id: canvasId, type: 'canvas_color', color: '#000000' });
      materials.sound_channel_mappings.push({ id: scmId, type: 'none', audio_channel_mapping: 0, is_config_open: false });
      metaMediaValues.push({
        id: matId,
        type: 0,
        file_path: copied.placeholder_path,
        extra_info: copied.file_name,
        duration: clip.info.duration_us,
        width: clip.info.width,
        height: clip.info.height,
        roughcut_time_range: { start: clip.inUs, duration: clip.durUs },
      });
      videoSegments.push({
        id: upperUuid(),
        material_id: matId,
        visible: true,
        mute: videoVolume === 0,
        speed: 1.0,
        volume: videoVolume,
        source_timerange: { start: clip.inUs, duration: clip.durUs },
        target_timerange: { start: videoCursorUs, duration: clip.durUs },
        clip: makeDefaultClip(0.0),
        extra_material_refs: [speedId, canvasId, scmId],
        render_index: 0,
      });
      videoCursorUs += clip.durUs;
    }

    tracks.push({
      id: upperUuid(),
      type: 'video',
      track_role: 'main_video',
      attribute: 0,
      flag: 0,
      segments: videoSegments,
    });

    // 2) 独立口播音轨
    let voiceSegCount = 0;
    if (voiceInfo) {
      const copied = ensureCopiedAsset(audioAbs, 'audio', voiceInfo);
      const matId = upperUuid();
      const speedId = upperUuid();
      const scmId = upperUuid();
      materials.audios.push({
        id: matId,
        type: 'extract_music',
        path: copied.placeholder_path,
        name: copied.file_name,
        duration: voiceInfo.duration_us,
      });
      materials.speeds.push({ id: speedId, mode: 0, speed: 1.0, type: 'speed' });
      materials.sound_channel_mappings.push({ id: scmId, type: 'none', audio_channel_mapping: 0, is_config_open: false });
      metaMediaValues.push({
        id: matId,
        type: 0,
        file_path: copied.placeholder_path,
        extra_info: copied.file_name,
        duration: voiceInfo.duration_us,
        width: 0,
        height: 0,
        roughcut_time_range: { start: 0, duration: voiceInfo.duration_us },
      });
      tracks.push({
        id: upperUuid(),
        type: 'audio',
        track_role: 'voiceover',
        attribute: 0,
        flag: 0,
        segments: [
          {
            id: upperUuid(),
            material_id: matId,
            visible: true,
            mute: voiceVolume === 0,
            speed: 1.0,
            volume: voiceVolume,
            source_timerange: { start: 0, duration: voiceInfo.duration_us },
            target_timerange: { start: 0, duration: voiceInfo.duration_us },
            clip: makeDefaultClip(0.0),
            extra_material_refs: [speedId, scmId],
            render_index: 0,
          },
        ],
      });
      voiceSegCount = 1;
    }

    const contentDurationUs = Math.max(videoCursorUs, voiceInfo ? voiceInfo.duration_us : 0);

    // 3) 可选 BGM 音轨（自动裁齐主轴 / 可选循环 + 淡入淡出）
    let bgmSegCount = 0;
    if (bgmInfo) {
      const copied = ensureCopiedAsset(bgmAbs, 'audio', bgmInfo);
      const bgmSegments = [];
      const fadeInUsBase = Math.round(bgmFadeInMs * 1000);
      const fadeOutUsBase = Math.round(bgmFadeOutMs * 1000);

      const sliceRanges = [];
      if (bgmInfo.duration_us >= contentDurationUs) {
        sliceRanges.push({ targetStart: 0, dur: contentDurationUs });
      } else if (!options.bgmLoop) {
        sliceRanges.push({ targetStart: 0, dur: bgmInfo.duration_us });
      } else {
        let cur = 0;
        while (cur < contentDurationUs) {
          const segDur = Math.min(bgmInfo.duration_us, contentDurationUs - cur);
          sliceRanges.push({ targetStart: cur, dur: segDur });
          cur += segDur;
        }
      }

      for (let i = 0; i < sliceRanges.length; i++) {
        const sr = sliceRanges[i];
        const matId = upperUuid();
        const speedId = upperUuid();
        const scmId = upperUuid();
        const extraRefs = [speedId, scmId];

        let fi = i === 0 ? fadeInUsBase : 0;
        let fo = i === sliceRanges.length - 1 ? fadeOutUsBase : 0;
        if (fi + fo > sr.dur && fi + fo > 0) {
          const scale = sr.dur / (fi + fo);
          fi = Math.floor(fi * scale);
          fo = Math.max(0, sr.dur - fi);
        }
        if (fi > 0 || fo > 0) {
          const fadeId = upperUuid();
          materials.audio_fades.push({
            id: fadeId,
            type: 'audio_fade',
            fade_in_duration: fi,
            fade_out_duration: fo,
          });
          extraRefs.push(fadeId);
        }

        materials.audios.push({
          id: matId,
          type: 'music',
          path: copied.placeholder_path,
          name: copied.file_name,
          duration: bgmInfo.duration_us,
        });
        materials.speeds.push({ id: speedId, mode: 0, speed: 1.0, type: 'speed' });
        materials.sound_channel_mappings.push({ id: scmId, type: 'none', audio_channel_mapping: 0, is_config_open: false });
        if (i === 0) {
          metaMediaValues.push({
            id: matId,
            type: 0,
            file_path: copied.placeholder_path,
            extra_info: copied.file_name,
            duration: bgmInfo.duration_us,
            width: 0,
            height: 0,
            roughcut_time_range: { start: 0, duration: sr.dur },
          });
        }
        bgmSegments.push({
          id: upperUuid(),
          material_id: matId,
          visible: true,
          mute: bgmVolume === 0,
          speed: 1.0,
          volume: bgmVolume,
          source_timerange: { start: 0, duration: sr.dur },
          target_timerange: { start: sr.targetStart, duration: sr.dur },
          clip: makeDefaultClip(0.0),
          extra_material_refs: extraRefs,
          render_index: 0,
        });
      }

      tracks.push({
        id: upperUuid(),
        type: 'audio',
        track_role: 'bgm',
        attribute: 0,
        flag: 0,
        segments: bgmSegments,
      });
      bgmSegCount = bgmSegments.length;
    }

    // 4) 字幕主轨与独立译文轨（双轨物理隔离 + 原声时钟 0ms 零漂移复算）
    let maxCaptionEndUs = 0;
    if (spokenCuesUs.length > 0) {
      const spokenY = computeSubtitleTransformY(canvasHeight, layout.spoken_margin_v, layout.spoken_font_size);
      const spokenSegments = [];
      for (const cue of spokenCuesUs) {
        if (cue.endUs > maxCaptionEndUs) maxCaptionEndUs = cue.endUs;
        const matId = upperUuid();
        materials.texts.push(
          makeTextMaterial({
            id: matId,
            cueId: cue.id,
            text: cue.text,
            fontPx: layout.spoken_font_size,
            colorRgb: [1.0, 1.0, 1.0],
            hexColor: '#FFFFFF',
          }),
        );
        spokenSegments.push({
          id: upperUuid(),
          material_id: matId,
          visible: true,
          mute: false,
          speed: 1.0,
          volume: 1.0,
          source_timerange: { start: 0, duration: cue.durUs },
          target_timerange: { start: cue.startUs, duration: cue.durUs },
          clip: makeDefaultClip(spokenY),
          extra_material_refs: [],
          render_index: 14000,
        });
      }

      // 构建前硬门禁：反向重建原声轨毫秒三元组复算 baseline_cues_sha256
      if (baselineCuesSha256) {
        const rebuilt = spokenSegments.map((seg, idx) => ({
          id: spokenCuesUs[idx].id,
          start_s: Math.round(seg.target_timerange.start / 1000) / 1000,
          end_s: Math.round((seg.target_timerange.start + seg.target_timerange.duration) / 1000) / 1000,
        }));
        if (computeSpokenClockDigest(rebuilt) !== baselineCuesSha256) {
          throw makeDeError('DE_SPOKEN_CLOCK_DRIFT', '原声文字轨微秒映射复算与 baseline_cues_sha256 不一致', 1);
        }
      }

      tracks.push({
        id: upperUuid(),
        type: 'text',
        track_role: 'spoken',
        attribute: 0,
        flag: 0,
        segments: spokenSegments,
      });
    }

    if (translationCuesUs.length > 0) {
      const transMarginV = layout.translation_margin_v ?? Math.max(24, layout.spoken_margin_v - 60);
      const transFontPx = layout.translation_font_size ?? Math.max(24, Math.round(layout.spoken_font_size * 0.56));
      const transY = computeSubtitleTransformY(canvasHeight, transMarginV, transFontPx);
      const transSegments = [];
      for (const cue of translationCuesUs) {
        if (cue.endUs > maxCaptionEndUs) maxCaptionEndUs = cue.endUs;
        const matId = upperUuid();
        materials.texts.push(
          makeTextMaterial({
            id: matId,
            cueId: cue.id,
            text: cue.text,
            fontPx: transFontPx,
            colorRgb: [0.91, 0.91, 0.91],
            hexColor: '#E8E8E8',
          }),
        );
        transSegments.push({
          id: upperUuid(),
          material_id: matId,
          visible: true,
          mute: false,
          speed: 1.0,
          volume: 1.0,
          source_timerange: { start: 0, duration: cue.durUs },
          target_timerange: { start: cue.startUs, duration: cue.durUs },
          clip: makeDefaultClip(transY),
          extra_material_refs: [],
          render_index: 15000,
        });
      }
      tracks.push({
        id: upperUuid(),
        type: 'text',
        track_role: 'translation',
        attribute: 0,
        flag: 0,
        segments: transSegments,
      });
    }

    if (maxCaptionEndUs > contentDurationUs + CAPTION_TAIL_TOLERANCE_US) {
      throw makeDeError(
        'DE_TIMELINE_OUT_OF_BOUNDS',
        `字幕最大结束时间（${maxCaptionEndUs} μs）超出音视频主轴（${contentDurationUs} μs）+ 500ms 容差`,
        1,
      );
    }
    const totalDurationUs = Math.max(contentDurationUs, maxCaptionEndUs);

    // 5) 组装核心 4 份 JSON（draft_content.json 与 draft_info.json 同构双写）
    const timelineDoc = {
      id: draftId,
      name: draftName,
      version: 360000,
      new_version: '110.0.0',
      platform: target,
      fps: fpsValue,
      duration: totalDurationUs,
      canvas_config: {
        width: canvasWidth,
        height: canvasHeight,
        ratio: aspectRatio,
      },
      config: {
        maintrack_adsorb: false,
      },
      materials,
      tracks,
    };

    const nowUs = Date.now() * 1000;
    const metaDoc = {
      draft_id: draftId,
      draft_name: draftName,
      tm_draft_create: nowUs,
      tm_draft_modified: nowUs,
      tm_duration: totalDurationUs,
      draft_root_path: metaRootPath,
      draft_fold_path: metaFoldPath,
      draft_removable_storage_device: '',
      draft_materials: [
        { type: 0, value: metaMediaValues },
        { type: 1, value: [] },
        { type: 2, value: [] },
        { type: 3, value: [] },
        { type: 6, value: [] },
        { type: 7, value: [] },
        { type: 8, value: [] },
      ],
    };

    const timelineText = JSON.stringify(timelineDoc, null, 2) + '\n';
    const metaText = JSON.stringify(metaDoc, null, 2) + '\n';
    const timelineSha = sha256Buffer(Buffer.from(timelineText, 'utf8'));
    const metaSha = sha256Buffer(Buffer.from(metaText, 'utf8'));

    fsMod.writeFileSync(path.join(stageDir, 'draft_content.json'), timelineText, 'utf8');
    fsMod.writeFileSync(path.join(stageDir, 'draft_info.json'), timelineText, 'utf8');
    fsMod.writeFileSync(path.join(stageDir, 'draft_meta_info.json'), metaText, 'utf8');

    let chaptersMeta = null;
    if (normalizedChapters) {
      const chText = JSON.stringify(normalizedChapters, null, 2) + '\n';
      fsMod.writeFileSync(path.join(stageDir, 'native-chapters.json'), chText, 'utf8');
      chaptersMeta = {
        path: 'native-chapters.json',
        sha256: sha256Buffer(Buffer.from(chText, 'utf8')),
        count: normalizedChapters.chapters.length,
      };
    }

    const manifestDoc = {
      schemaVersion: 1,
      kind: MANIFEST_KIND,
      generator: DRAFT_EXPORT_GENERATOR,
      target,
      path_mode: pathMode,
      draft_id: draftId,
      draft_name: draftName,
      exported_at: new Date().toISOString(),
      canvas: {
        width: canvasWidth,
        height: canvasHeight,
        aspect_ratio: aspectRatio,
        fps_rational: fpsRational,
      },
      duration_us: totalDurationUs,
      invariants: {
        affects_spoken_clock: false,
        spoken_clock_drift_ms: 0,
        baseline_cues_sha256: baselineCuesSha256,
        drawn_progress_bar: false,
        single_line_subtitles: true,
      },
      tracks_summary: {
        video_segments: videoSegments.length,
        voiceover_segments: voiceSegCount,
        bgm_segments: bgmSegCount,
        spoken_text_cues: spokenCuesUs.length,
        translation_text_cues: translationCuesUs.length,
      },
      files: {
        draft_content_sha256: timelineSha,
        draft_info_sha256: timelineSha,
        draft_meta_info_sha256: metaSha,
        ...(chaptersMeta ? { native_chapters: chaptersMeta } : {}),
      },
      media_assets: mediaAssets,
    };

    fsMod.writeFileSync(
      path.join(stageDir, 'draft_export_manifest.json'),
      JSON.stringify(manifestDoc, null, 2) + '\n',
      'utf8',
    );

    // 6) 提交前自校验
    validateDraftDir(stageDir, {
      expectedIrPath: captionsIrAbs,
      verifyMedia: false,
      strictPortable: pathMode === 'placeholder',
      fsMod,
      execFileSyncFn,
    });

    // 7) 原子重命名提交
    if (targetState.exists) {
      const backupOld = path.join(parentDir, `.draft-export-old-${process.pid}-${crypto.randomBytes(4).toString('hex')}`);
      fsMod.renameSync(finalDir, backupOld);
      try {
        fsMod.renameSync(stageDir, finalDir);
      } catch (err) {
        try { fsMod.renameSync(backupOld, finalDir); } catch { /* ignore */ }
        throw err;
      }
      try { fsMod.rmSync(backupOld, { recursive: true, force: true }); } catch { /* ignore */ }
    } else {
      fsMod.renameSync(stageDir, finalDir);
    }

    return {
      ok: true,
      draftDir: finalDir,
      draftId,
      draftName,
      target,
      pathMode,
      durationUs: totalDurationUs,
      canvas: manifestDoc.canvas,
      invariants: manifestDoc.invariants,
      tracksSummary: manifestDoc.tracks_summary,
      mediaAssetCount: mediaAssets.length,
      warnings,
    };
  } catch (err) {
    try { fsMod.rmSync(stageDir, { recursive: true, force: true }); } catch { /* ignore */ }
    throw err;
  }
}
