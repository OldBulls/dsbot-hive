/**
 * dsbot-hive: 剪映 / CapCut 离线草稿包完整性、原声零漂移与零隐私泄露校验器（纯标准库，零第三方依赖）
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  computeSpokenClockDigest,
  parseJsonStrict,
  validateBilingualIrForExport,
} from '../subtitles/ir-builder.mjs';
import { validateAndNormalizeChapters } from '../subtitles/exporters.mjs';
import {
  assertNoSymlinkFile,
  assertNoSymlinkInTree,
  makeDeError,
  MANIFEST_KIND,
  PLACEHOLDER_PREFIX,
} from './probe.mjs';
import { probeMediaFile } from './media-probe.mjs';

const SHA256_RE = /^[0-9a-f]{64}$/;
const HOST_ABS_PATH_RE = /(?:\/Users\/|\/home\/|\/private\/|\/var\/|\/tmp\/|\/Applications\/|[A-Za-z]:\\|[A-Za-z]:\/)/;
const PRIVACY_TOKEN_RE = /(?:\bgh[posu]_[A-Za-z0-9]{20,}\b|\bgithub_pat_[A-Za-z0-9_]{20,}\b|\bsk-[A-Za-z0-9_-]{20,}\b|-----BEGIN [A-Z ]*PRIVATE KEY-----|xpan_mcp_)/;
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;

function assertSafeManifestRelPath(relPath, { prefix = '', exactName = '', label = 'rel_path' } = {}) {
  if (typeof relPath !== 'string' || !relPath || CONTROL_CHAR_RE.test(relPath)) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} 路径非法`, 1);
  }
  if (relPath.includes('\\') || relPath.startsWith('/') || /^[A-Za-z]:/.test(relPath)) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} 禁止绝对路径、盘符或反斜杠：${relPath}`, 1);
  }
  const segs = relPath.split('/');
  if (segs.some((s) => !s || s === '.' || s === '..')) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} 包含非法路径穿越段：${relPath}`, 1);
  }
  if (exactName && relPath !== exactName) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} 必须为固定相对路径 ${exactName}：${relPath}`, 1);
  }
  if (prefix) {
    if (!relPath.startsWith(prefix)) {
      throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} 必须位于 ${prefix} 下：${relPath}`, 1);
    }
    const rest = relPath.slice(prefix.length);
    if (!rest || rest.includes('/')) {
      throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} 必须为 ${prefix} 下的单层文件名：${relPath}`, 1);
    }
  }
  return segs;
}

function assertInsideDraftDir(absDir, realAbsDir, candidatePath, label, fsMod = fs) {
  const resolved = path.resolve(candidatePath);
  const absPrefix = absDir.endsWith(path.sep) ? absDir : absDir + path.sep;
  if (!resolved.startsWith(absPrefix)) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} 逃逸出草稿目录边界`, 1);
  }
  const st = fsMod.lstatSync(resolved, { throwIfNoEntry: false });
  if (!st || st.isSymbolicLink() || !st.isFile()) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} 缺失、非普通文件或为符号链接`, 1);
  }
  const realCandidate = fsMod.realpathSync(resolved);
  const realPrefix = realAbsDir.endsWith(path.sep) ? realAbsDir : realAbsDir + path.sep;
  if (!realCandidate.startsWith(realPrefix)) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} 真实物理路径逃逸出草稿目录边界`, 1);
  }
  return resolved;
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function readDraftJsonOrDetectEncrypted(absPath, label, fsMod = fs) {
  const st = fsMod.lstatSync(absPath, { throwIfNoEntry: false });
  if (!st || !st.isFile()) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `草稿缺少核心文件：${label}`, 1);
  }
  const rawBuf = fsMod.readFileSync(absPath);
  if (rawBuf.includes(0)) {
    throw makeDeError('DE_ENCRYPTED_DRAFT_UNSUPPORTED', `${label} 包含二进制或加密密文，本工具禁止反读解密客户端加密草稿`, 1);
  }
  const text = rawBuf.toString('utf8');
  const trimmed = text.replace(/^\uFEFF/, '').trimStart();
  if (!trimmed.startsWith('{')) {
    throw makeDeError('DE_ENCRYPTED_DRAFT_UNSUPPORTED', `${label} 非明文 JSON 对象（疑似新版加密草稿密文），拒绝反读`, 1);
  }
  let parsed;
  try {
    parsed = parseJsonStrict(text, label);
  } catch (err) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} JSON 严格解析失败：${err?.message || '格式损坏'}`, 1);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} 顶层必须为 JSON 对象`, 1);
  }
  return { rawBuf, text, sha256: sha256Buffer(rawBuf), doc: parsed };
}

function readStrictPlainJson(absPath, label, fsMod = fs) {
  const st = fsMod.lstatSync(absPath, { throwIfNoEntry: false });
  if (!st || !st.isFile()) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `草稿缺少核心文件：${label}`, 1);
  }
  const rawBuf = fsMod.readFileSync(absPath);
  const text = rawBuf.toString('utf8');
  let parsed;
  try {
    parsed = parseJsonStrict(text, label);
  } catch (err) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} JSON 严格解析失败：${err?.message || '格式损坏'}`, 1);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} 顶层必须为 JSON 对象`, 1);
  }
  return { rawBuf, text, sha256: sha256Buffer(rawBuf), doc: parsed };
}

function extractTextFromMaterial(mat) {
  if (!mat || typeof mat !== 'object') return '';
  if (typeof mat.content === 'string') {
    try {
      const parsed = JSON.parse(mat.content);
      if (parsed && typeof parsed.text === 'string') return parsed.text;
    } catch {
      return mat.content;
    }
  }
  return '';
}

function validateTimelineDoc(doc, label) {
  if (typeof doc.id !== 'string' || !doc.id) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} 缺少有效 id`, 1);
  }
  if (!Number.isSafeInteger(doc.duration) || doc.duration <= 0) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} duration 必须为正整数微秒`, 1);
  }
  if (!Number.isFinite(doc.fps) || doc.fps <= 0) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} fps 非法`, 1);
  }
  if (!doc.canvas_config || !Number.isInteger(doc.canvas_config.width) || !Number.isInteger(doc.canvas_config.height)) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} canvas_config 非法`, 1);
  }
  if (doc.config?.maintrack_adsorb !== false) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} config.maintrack_adsorb 必须为 false`, 1);
  }
  if (!doc.materials || typeof doc.materials !== 'object' || !Array.isArray(doc.tracks)) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} 缺少 materials 或 tracks`, 1);
  }

  const videoIds = new Set((doc.materials.videos || []).map((m) => m.id));
  const audioIds = new Set((doc.materials.audios || []).map((m) => m.id));
  const textMap = new Map((doc.materials.texts || []).map((m) => [m.id, m]));
  const extraIds = new Set([
    ...(doc.materials.speeds || []).map((m) => m.id),
    ...(doc.materials.canvases || []).map((m) => m.id),
    ...(doc.materials.sound_channel_mappings || []).map((m) => m.id),
    ...(doc.materials.audio_fades || []).map((m) => m.id),
  ]);

  let spokenTrack = null;
  let translationTrack = null;

  for (const track of doc.tracks) {
    if (!track || typeof track !== 'object' || !Array.isArray(track.segments)) {
      throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} 存在非法轨道对象`, 1);
    }
    if (track.type === 'sticker' || track.track_role === 'progress_bar') {
      throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} 禁止在轨道内绘制画面进度条或章节贴纸`, 1);
    }
    let prevEnd = -1;
    for (const seg of track.segments) {
      const tr = seg?.target_timerange;
      if (!tr || !Number.isSafeInteger(tr.start) || !Number.isSafeInteger(tr.duration) || tr.start < 0 || tr.duration <= 0) {
        throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} 存在非法微秒 target_timerange`, 1);
      }
      const endUs = tr.start + tr.duration;
      if (track.type === 'text') {
        if (prevEnd > tr.start) {
          throw makeDeError('DE_CAPTION_OVERLAP', `${label} 文字轨存在重叠字幕（${prevEnd} > ${tr.start}）`, 1);
        }
        const tMat = textMap.get(seg.material_id);
        if (!tMat) {
          throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} 文字片段引用不存在的 material_id：${seg.material_id}`, 1);
        }
        const txt = extractTextFromMaterial(tMat);
        if (/[\r\n]/.test(txt)) {
          throw makeDeError('DE_CAPTION_MULTILINE', `${label} 单条字幕含非法换行符`, 1);
        }
      } else if (track.type === 'video') {
        if (prevEnd > tr.start) {
          throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} 主视频轨存在重叠片段`, 1);
        }
        if (!videoIds.has(seg.material_id)) {
          throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} 视频片段引用悬空 material_id：${seg.material_id}`, 1);
        }
      } else if (track.type === 'audio') {
        if (prevEnd > tr.start) {
          throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} 音频轨存在重叠片段`, 1);
        }
        if (!audioIds.has(seg.material_id)) {
          throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} 音频片段引用悬空 material_id：${seg.material_id}`, 1);
        }
      }
      prevEnd = endUs;

      if (Array.isArray(seg.extra_material_refs)) {
        for (const refId of seg.extra_material_refs) {
          if (!extraIds.has(refId)) {
            throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} extra_material_refs 引用悬空：${refId}`, 1);
          }
        }
      }
    }

    if (track.type === 'text') {
      if (track.track_role === 'spoken' || (!spokenTrack && track.track_role !== 'translation')) {
        spokenTrack = track;
      } else if (track.track_role === 'translation') {
        translationTrack = track;
      }
    }
  }

  return { spokenTrack, translationTrack, textMap };
}

/**
 * 离线校验草稿目录：加密拦截、双主文件一致性、微秒时间轴、原声零漂移、媒体完整性与便携零隐私泄露。
 */
export function validateDraftDir(
  draftDir,
  {
    expectedIrPath = '',
    verifyMedia = false,
    ffprobeBin = '',
    strictPortable = false,
    fsMod = fs,
    execFileSyncFn = execFileSync,
  } = {},
) {
  const absDir = path.resolve(draftDir);
  assertNoSymlinkInTree(absDir, 'draft-dir', fsMod);
  const realAbsDir = fsMod.realpathSync(absDir);

  const infoRes = readDraftJsonOrDetectEncrypted(path.join(absDir, 'draft_info.json'), 'draft_info.json', fsMod);
  const contentRes = readDraftJsonOrDetectEncrypted(path.join(absDir, 'draft_content.json'), 'draft_content.json', fsMod);
  const metaRes = readStrictPlainJson(path.join(absDir, 'draft_meta_info.json'), 'draft_meta_info.json', fsMod);
  const manifestRes = readStrictPlainJson(path.join(absDir, 'draft_export_manifest.json'), 'draft_export_manifest.json', fsMod);

  const manifest = manifestRes.doc;
  if (manifest.schemaVersion !== 1 || manifest.kind !== MANIFEST_KIND) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', 'draft_export_manifest.json kind 或 schemaVersion 非法', 1);
  }
  if (manifest.invariants?.drawn_progress_bar !== false) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', '清单禁止声明 drawn_progress_bar !== false', 1);
  }
  if (manifest.invariants?.affects_spoken_clock !== false) {
    throw makeDeError('DE_SPOKEN_CLOCK_DRIFT', '清单 affects_spoken_clock 必须为 false', 1);
  }

  // 校验主时间线核心结构与双写一致性（先验结构与时钟漂移，再核对清单哈希）
  const { spokenTrack, translationTrack, textMap } = validateTimelineDoc(contentRes.doc, 'draft_content.json');
  validateTimelineDoc(infoRes.doc, 'draft_info.json');

  if (
    contentRes.doc.id !== infoRes.doc.id ||
    contentRes.doc.duration !== infoRes.doc.duration ||
    contentRes.doc.fps !== infoRes.doc.fps ||
    JSON.stringify(contentRes.doc.tracks) !== JSON.stringify(infoRes.doc.tracks) ||
    JSON.stringify(contentRes.doc.materials) !== JSON.stringify(infoRes.doc.materials)
  ) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', 'draft_content.json 与 draft_info.json 时间轴或素材结构不一致', 1);
  }
  if (metaRes.doc.draft_id !== contentRes.doc.id || metaRes.doc.tm_duration !== contentRes.doc.duration) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', 'draft_meta_info.json 与主时间线 id 或 duration 不一致', 1);
  }

  // 校验原声字幕时钟 0ms 零漂移（优先于 manifest 哈希校验，确保篡改原声时间戳必精确命中 DE_SPOKEN_CLOCK_DRIFT）
  let expectedIr = null;
  if (expectedIrPath) {
    assertNoSymlinkFile(expectedIrPath, 'expected-ir', fsMod);
    let irDoc;
    try {
      irDoc = parseJsonStrict(fsMod.readFileSync(expectedIrPath, 'utf8'), 'expected-ir');
    } catch {
      throw makeDeError('DE_CAPTIONS_INVALID', 'expected-ir JSON 损坏或非法', 1);
    }
    if (irDoc?.translation_track?.affects_spoken_clock !== false) {
      throw makeDeError('DE_SPOKEN_CLOCK_DRIFT', 'expected-ir translation_track.affects_spoken_clock 必须为 false', 1);
    }
    try {
      validateBilingualIrForExport(irDoc);
    } catch (err) {
      throw makeDeError('DE_CAPTIONS_INVALID', `expected-ir 未通过闭合校验：${err?.message || ''}`, 1);
    }
    expectedIr = irDoc;
  }

  const expectedBaselineSha = expectedIr?.spoken_track?.baseline_cues_sha256 || manifest.invariants?.baseline_cues_sha256 || null;
  let spokenClockDriftMs = 0;
  if (expectedBaselineSha) {
    if (!SHA256_RE.test(expectedBaselineSha)) {
      throw makeDeError('DE_SPOKEN_CLOCK_DRIFT', 'baseline_cues_sha256 格式非法', 1);
    }
    if (!spokenTrack || !Array.isArray(spokenTrack.segments) || spokenTrack.segments.length === 0) {
      throw makeDeError('DE_SPOKEN_CLOCK_DRIFT', '草稿缺少原声文字轨，无法复算 baseline_cues_sha256', 1);
    }
    const rebuilt = spokenTrack.segments.map((seg, idx) => {
      const tMat = textMap.get(seg.material_id);
      const cueId = expectedIr?.spoken_track?.cues?.[idx]?.id ?? tMat?.cue_id ?? `SUB${idx + 1}`;
      return {
        id: String(cueId),
        start_s: Math.round(seg.target_timerange.start / 1000) / 1000,
        end_s: Math.round((seg.target_timerange.start + seg.target_timerange.duration) / 1000) / 1000,
      };
    });
    const actualDigest = computeSpokenClockDigest(rebuilt);
    if (actualDigest !== expectedBaselineSha) {
      throw makeDeError('DE_SPOKEN_CLOCK_DRIFT', '原声文字轨微秒时间戳发生漂移，baseline_cues_sha256 校验失败', 1);
    }
    if (expectedIr && expectedIr.mode === 'bilingual' && expectedIr.translation_track.enabled) {
      const expectedTrCount = expectedIr.translation_track.cues.length;
      const actualTrCount = translationTrack?.segments?.length || 0;
      if (expectedTrCount > 0 && actualTrCount !== expectedTrCount) {
        throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `译文文字轨条数不一致（预期 ${expectedTrCount}，实际 ${actualTrCount}）`, 1);
      }
    }
  }

  // 校验核心 JSON 哈希
  if (
    manifest.files?.draft_content_sha256 !== contentRes.sha256 ||
    manifest.files?.draft_info_sha256 !== infoRes.sha256 ||
    manifest.files?.draft_meta_info_sha256 !== metaRes.sha256
  ) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', '草稿核心 JSON 哈希与 draft_export_manifest.json 不一致', 1);
  }

  // 校验媒体资产存在性、字节与 SHA-256（可选 ffprobe 复验）
  const mediaAssets = Array.isArray(manifest.media_assets) ? manifest.media_assets : [];
  if (mediaAssets.length === 0) {
    throw makeDeError('DE_DRAFT_VALIDATION_FAILED', 'manifest.media_assets 为空', 1);
  }
  const declaredRelSet = new Set();
  for (const asset of mediaAssets) {
    if (!asset || typeof asset.rel_path !== 'string') {
      throw makeDeError('DE_DRAFT_VALIDATION_FAILED', 'media_assets 存在非法相对路径', 1);
    }
    const segs = assertSafeManifestRelPath(asset.rel_path, { prefix: 'Resources/media/', label: 'media_assets.rel_path' });
    const fullAsset = assertInsideDraftDir(absDir, realAbsDir, path.join(absDir, ...segs), `媒体副本(${asset.rel_path})`, fsMod);
    const buf = fsMod.readFileSync(fullAsset);
    const actualSha = sha256Buffer(buf);
    if (buf.length !== asset.bytes || actualSha !== asset.sha256) {
      throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `媒体副本字节或 SHA-256 被篡改：${asset.rel_path}`, 1);
    }
    if (verifyMedia) {
      probeMediaFile(fullAsset, {
        expectedKind: asset.kind === 'video' ? 'video' : 'audio',
        ffprobeBin,
        fsMod,
        execFileSyncFn,
      });
    }
    declaredRelSet.add(asset.rel_path);
  }

  // 检查 materials.videos / audios 中的路径均指向已核验的 Resources/media/ 文件
  for (const mat of [...(contentRes.doc.materials.videos || []), ...(contentRes.doc.materials.audios || [])]) {
    const p = String(mat.path || '');
    if (!p.startsWith(`${PLACEHOLDER_PREFIX}/Resources/media/`)) {
      throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `素材路径未使用标准便携占位符：${mat.id}`, 1);
    }
    const rel = p.slice(PLACEHOLDER_PREFIX.length + 1);
    if (!declaredRelSet.has(rel)) {
      throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `素材引用未登记在 media_assets 中：${rel}`, 1);
    }
  }

  // 校验可选原生章节旁件
  if (manifest.files?.native_chapters) {
    const nc = manifest.files.native_chapters;
    const ncRel = nc.path === undefined ? 'native-chapters.json' : nc.path;
    assertSafeManifestRelPath(ncRel, { exactName: 'native-chapters.json', label: 'native_chapters.path' });
    const ncPath = assertInsideDraftDir(absDir, realAbsDir, path.join(absDir, ncRel), 'native-chapters.json', fsMod);
    const ncRes = readStrictPlainJson(ncPath, 'native-chapters.json', fsMod);
    if (ncRes.sha256 !== nc.sha256) {
      throw makeDeError('DE_DRAFT_VALIDATION_FAILED', 'native-chapters.json 哈希与清单不一致', 1);
    }
    try {
      validateAndNormalizeChapters(ncRes.doc);
    } catch (err) {
      throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `native-chapters.json 校验失败：${err?.message || ''}`, 1);
    }
  }

  // 便携模式 / --strict-portable 零宿主机路径与零隐私泄露校验
  const checkPortable = Boolean(strictPortable || manifest.path_mode === 'placeholder');
  if (checkPortable) {
    if (metaRes.doc.draft_root_path !== '' || metaRes.doc.draft_fold_path !== '') {
      throw makeDeError('DE_DRAFT_VALIDATION_FAILED', '便携草稿包 draft_meta_info.json 不得携带宿主机目录路径', 1);
    }
    for (const [label, text] of [
      ['draft_content.json', contentRes.text],
      ['draft_info.json', infoRes.text],
      ['draft_meta_info.json', metaRes.text],
      ['draft_export_manifest.json', manifestRes.text],
    ]) {
      if (HOST_ABS_PATH_RE.test(text) || PRIVACY_TOKEN_RE.test(text)) {
        throw makeDeError('DE_DRAFT_VALIDATION_FAILED', `${label} 检出宿主机绝对路径或敏感凭据字样`, 1);
      }
    }
  }

  return {
    ok: true,
    draftDir: absDir,
    draftId: contentRes.doc.id,
    draftName: contentRes.doc.name,
    target: manifest.target,
    pathMode: manifest.path_mode,
    durationUs: contentRes.doc.duration,
    spokenClockDriftMs,
    baselineCuesSha256: expectedBaselineSha,
    tracksSummary: manifest.tracks_summary,
    mediaAssetCount: mediaAssets.length,
    verifiedMedia: Boolean(verifyMedia),
    strictPortable: checkPortable,
  };
}
