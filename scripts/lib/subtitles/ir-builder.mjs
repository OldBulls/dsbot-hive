/**
 * dsbot-hive: 双轨字幕 IR（bilingual-captions-v1）构建器、冻结单轨直通、基准摘要与全层级闭环校验
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  allocateChunkTimes,
  computeEnglishLen,
  computeVisualLen,
  hasCjk,
  splitSegmentText,
  splitTranslationIntoSpokenSlots,
} from './splitter.mjs';

export const BILINGUAL_CAPTIONS_KIND = 'director-cut-studio.bilingual-captions';
const SHA256_RE = /^[0-9a-f]{64}$/;
const VALID_MODES = new Set(['zh-single', 'en-single', 'bilingual']);
const VALID_ASPECTS = new Set(['9:16', '16:9', '1:1', '4:5']);
const VALID_SPOKEN_LANGS = new Set(['zh', 'en', 'mixed']);
const VALID_SPOKEN_SOURCES = new Set(['asr_word_aligned', 'srt_estimated', 'manual_locked']);
const VALID_TRANS_LANGS = new Set(['en', 'zh']);
const VALID_TRANS_SOURCES = new Set(['none', 'external_translation', 'paired_srt_second_line']);
const VALID_TRACK_ORDERS = new Set(['zh_top_en_bottom', 'en_top_zh_bottom', 'single']);

export function makeSubError(code, message, exitCode = 1, extra = null) {
  const err = new Error(message);
  err.code = code;
  err.exitCode = exitCode;
  if (extra && typeof extra === 'object') Object.assign(err, extra);
  return err;
}

function isPlainObj(v) {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

/**
 * 与 director-cut-studio/scripts/lib/video-qc/canonical.mjs 完全同构的 Canonical JSON SHA-256。
 */
function canonicalize(value) {
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'boolean') return value ? 'true' : 'false';
  if (t === 'number') {
    if (!Number.isFinite(value)) throw makeSubError('SUB_INVALID_JSON_OR_SRT', 'JSON 含非有限数');
    return Object.is(value, -0) ? '0' : JSON.stringify(value);
  }
  if (t === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return '[' + value.map((v) => canonicalize(v)).join(',') + ']';
  }
  if (t === 'object') {
    const keys = Object.keys(value).sort();
    const parts = [];
    for (const k of keys) {
      if (value[k] === undefined) continue;
      parts.push(JSON.stringify(k) + ':' + canonicalize(value[k]));
    }
    return '{' + parts.join(',') + '}';
  }
  throw makeSubError('SUB_INVALID_JSON_OR_SRT', `不支持的序列化类型：${t}`);
}

export function canonicalJsonSha256(payload) {
  return crypto.createHash('sha256').update(canonicalize(payload), 'utf8').digest('hex');
}

export function computeSpokenClockDigest(cues) {
  const list = Array.isArray(cues) ? cues : [];
  const triples = list.map((c, i) => ({
    id: String(c?.id ?? `SUB${i + 1}`),
    start_s: Math.round(Number(c?.start_s) * 1000) / 1000,
    end_s: Math.round(Number(c?.end_s) * 1000) / 1000,
  }));
  return canonicalJsonSha256({ cues: triples });
}

/**
 * 严格 JSON 解析（拦截语法损坏、重复键与孤立代理项）。
 */
export function parseJsonStrict(rawText, label = 'json') {
  const src = String(rawText || '').replace(/^\uFEFF/, '');
  // 快速扫描同一对象内重复键
  let idx = 0;
  const len = src.length;
  const skipWs = () => { while (idx < len && /\s/.test(src[idx])) idx += 1; };
  const parseStr = () => {
    if (src[idx] !== '"') throw makeSubError('SUB_INVALID_JSON_OR_SRT', `${label} JSON 语法错误`);
    const start = idx;
    idx += 1;
    while (idx < len) {
      const ch = src[idx];
      if (ch === '\\') { idx += 2; continue; }
      if (ch === '"') { idx += 1; return JSON.parse(src.slice(start, idx)); }
      idx += 1;
    }
    throw makeSubError('SUB_INVALID_JSON_OR_SRT', `${label} JSON 字符串未闭合`);
  };
  const parseVal = () => {
    skipWs();
    if (idx >= len) throw makeSubError('SUB_INVALID_JSON_OR_SRT', `${label} JSON 意外结束`);
    const ch = src[idx];
    if (ch === '{') {
      idx += 1;
      skipWs();
      const obj = {};
      const seen = new Set();
      if (src[idx] === '}') { idx += 1; return obj; }
      while (true) {
        skipWs();
        const k = parseStr();
        const normKey = k.normalize('NFC');
        if (seen.has(normKey)) {
          throw makeSubError('SUB_INVALID_JSON_OR_SRT', `${label} JSON 存在重复键 "${k}"`);
        }
        seen.add(normKey);
        skipWs();
        if (src[idx] !== ':') throw makeSubError('SUB_INVALID_JSON_OR_SRT', `${label} JSON 缺少冒号`);
        idx += 1;
        obj[k] = parseVal();
        skipWs();
        if (src[idx] === ',') { idx += 1; continue; }
        if (src[idx] === '}') { idx += 1; return obj; }
        throw makeSubError('SUB_INVALID_JSON_OR_SRT', `${label} JSON 对象分隔符非法`);
      }
    }
    if (ch === '[') {
      idx += 1;
      skipWs();
      const arr = [];
      if (src[idx] === ']') { idx += 1; return arr; }
      while (true) {
        arr.push(parseVal());
        skipWs();
        if (src[idx] === ',') { idx += 1; continue; }
        if (src[idx] === ']') { idx += 1; return arr; }
        throw makeSubError('SUB_INVALID_JSON_OR_SRT', `${label} JSON 数组分隔符非法`);
      }
    }
    if (ch === '"') return parseStr();
    const rest = src.slice(idx);
    const m = rest.match(/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/);
    if (!m) throw makeSubError('SUB_INVALID_JSON_OR_SRT', `${label} JSON 值非法`);
    idx += m[0].length;
    return JSON.parse(m[0]);
  };
  let parsed;
  try {
    parsed = parseVal();
    skipWs();
    if (idx !== len) throw makeSubError('SUB_INVALID_JSON_OR_SRT', `${label} JSON 尾部有多余内容`);
  } catch (e) {
    if (e?.code) throw e;
    throw makeSubError('SUB_INVALID_JSON_OR_SRT', `${label} JSON 解析失败：${e.message}`);
  }
  return parsed;
}

function parseSrtTime(ts) {
  const m = String(ts || '').trim().match(/^(?:(\d{1,2}):)?(\d{2}):(\d{2})[,.](\d{1,3})$/);
  if (!m) return NaN;
  const hh = m[1] ? Number(m[1]) : 0;
  const mm = Number(m[2]);
  const ss = Number(m[3]);
  const ms = Number(m[4].padEnd(3, '0'));
  return Math.round((hh * 3600 + mm * 60 + ss + ms / 1000) * 1000) / 1000;
}

export function parseSrtOrVtt(rawText, label = 'srt') {
  const norm = String(rawText || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = norm.split(/\n{2,}/);
  const cues = [];
  for (const blk of blocks) {
    const lines = blk.split('\n').map((l) => l.trimEnd()).filter((l) => l.length > 0);
    if (lines.length === 0) continue;
    if (lines[0].startsWith('WEBVTT') || lines[0].startsWith('NOTE')) continue;
    let tIdx = 0;
    if (!lines[0].includes('-->') && lines.length >= 2 && lines[1].includes('-->')) tIdx = 1;
    if (!lines[tIdx] || !lines[tIdx].includes('-->')) continue;
    const [rawS, rawERest] = lines[tIdx].split('-->');
    const rawE = String(rawERest || '').trim().split(/\s+/)[0];
    const start = parseSrtTime(rawS);
    const end = parseSrtTime(rawE);
    if (!Number.isFinite(start) || !Number.isFinite(end)) {
      throw makeSubError('SUB_INVALID_JSON_OR_SRT', `${label} 时间码格式非法`);
    }
    cues.push({
      id: `sc_${String(cues.length + 1).padStart(3, '0')}`,
      start_s: start,
      end_s: end,
      text: lines.slice(tIdx + 1).join(' ').trim(),
    });
  }
  if (cues.length === 0) {
    throw makeSubError('SUB_INVALID_JSON_OR_SRT', `${label} 不含任何有效时间轴字幕块`);
  }
  return cues;
}

export function parseFpsRational(raw = '30') {
  const s = String(raw || '30').trim();
  const frac = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac) {
    const n = Number(frac[1]);
    const d = Number(frac[2]);
    if (Number.isInteger(n) && Number.isInteger(d) && n > 0 && d > 0 && n / d <= 240) return [n, d];
    return null;
  }
  if (/^\d+$/.test(s)) {
    const n = Number(s);
    if (n > 0 && n <= 240) return [n, 1];
  }
  return null;
}

export function defaultCanvasAndLayout(aspectRatio, mode, fpsRational) {
  const isPortrait = aspectRatio === '9:16' || aspectRatio === '4:5';
  const isBilingual = mode === 'bilingual';
  const dims = {
    '9:16': [1080, 1920],
    '16:9': [1920, 1080],
    '1:1': [1080, 1080],
    '4:5': [1080, 1350],
  }[aspectRatio] || [1080, 1920];
  const [width, height] = dims;

  const canvas = { width, height, fps_rational: fpsRational };
  const layout = isPortrait
    ? {
        track_order: isBilingual ? 'zh_top_en_bottom' : 'single',
        wrap_style: 2,
        scaled_border_and_shadow: true,
        drawn_progress_bar: false,
        native_chapters_only: true,
        play_res_x: width,
        play_res_y: height,
        margin_l: 80,
        margin_r: 80,
        spoken_margin_v: isBilingual ? 296 : 260,
        translation_margin_v: isBilingual ? 236 : null,
        spoken_font_size: 54,
        translation_font_size: isBilingual ? 30 : null,
      }
    : {
        track_order: isBilingual ? 'zh_top_en_bottom' : 'single',
        wrap_style: 2,
        scaled_border_and_shadow: true,
        drawn_progress_bar: false,
        native_chapters_only: true,
        play_res_x: width,
        play_res_y: height,
        margin_l: 64,
        margin_r: 64,
        spoken_margin_v: isBilingual ? 102 : 72,
        translation_margin_v: isBilingual ? 50 : null,
        spoken_font_size: 48,
        translation_font_size: isBilingual ? 28 : null,
      };
  return { canvas, layout };
}

function validateWordsArray(words, segStart, segEnd, durationSec) {
  if (words === undefined) return [];
  if (!Array.isArray(words)) {
    throw makeSubError('SUB_INVALID_JSON_OR_SRT', 'words 字段必须为数组');
  }
  const out = [];
  let prevStart = -Infinity;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (!isPlainObj(w)) throw makeSubError('SUB_INVALID_JSON_OR_SRT', `words[${i}] 必须为对象`);
    const text = String(w.w ?? w.word ?? '').trim();
    const ws = Number(w.start_s ?? w.start);
    const we = Number(w.end_s ?? w.end);
    if (!text || !Number.isFinite(ws) || !Number.isFinite(we) || ws < 0 || we < ws) {
      throw makeSubError('SUB_INVALID_JSON_OR_SRT', `words[${i}] 含非法词文本或负/逆序时间戳`);
    }
    if (i > 0 && ws < prevStart - 1e-3 - 1e-9) {
      throw makeSubError('SUB_INVALID_JSON_OR_SRT', `words[${i}] 时间逆序（${ws} < ${prevStart}）`);
    }
    if (Number.isFinite(durationSec) && durationSec > 0 && we > durationSec + 0.1 + 1e-9) {
      throw makeSubError('SUB_INVALID_JSON_OR_SRT', `words[${i}] 越出片长上界 ${durationSec}s`);
    }
    if (Number.isFinite(segStart) && ws < segStart - 0.05 - 1e-9) {
      throw makeSubError('SUB_INVALID_JSON_OR_SRT', `words[${i}] 早于原声首句边界`);
    }
    if (Number.isFinite(segEnd) && we > segEnd + 0.1 + 1e-9) {
      throw makeSubError('SUB_INVALID_JSON_OR_SRT', `words[${i}] 超出原声末句边界`);
    }
    prevStart = ws;
    const item = {
      w: text,
      start_s: Math.round(ws * 1000) / 1000,
      end_s: Math.round(we * 1000) / 1000,
    };
    if (w.probability !== undefined) {
      const p = Number(w.probability);
      if (!Number.isFinite(p) || p < 0 || p > 1) {
        throw makeSubError('SUB_INVALID_JSON_OR_SRT', `words[${i}].probability 越界`);
      }
      item.probability = Math.round(p * 10000) / 10000;
    }
    out.push(item);
  }
  return out;
}

function inferLang(text) {
  const hasZh = hasCjk(text);
  const hasEn = /[A-Za-z]/.test(String(text || ''));
  if (hasZh && hasEn) return 'mixed';
  if (hasZh) return 'zh';
  return 'en';
}

function deriveSubCueId(rawId, idx, total) {
  if (total === 1) return rawId;
  if (total <= 26) return `${rawId}_${String.fromCharCode(97 + idx)}`;
  return `${rawId}_${String(idx + 1).padStart(2, '0')}`;
}

function parseTranslationInput(transPath, fsMod = fs) {
  const ext = path.extname(transPath).toLowerCase();
  const raw = fsMod.readFileSync(transPath, 'utf8');
  if (ext === '.srt' || ext === '.vtt') {
    const cues = parseSrtOrVtt(raw, 'translation');
    return {
      sourceMode: 'paired_srt_second_line',
      items: cues.map((c, i) => ({ index: i, text: c.text, start_s: c.start_s, end_s: c.end_s })),
    };
  }
  if (ext !== '.json') {
    throw makeSubError('SUB_INVALID_JSON_OR_SRT', `不支持的译文扩展名：${ext}`);
  }
  const doc = parseJsonStrict(raw, 'translation');
  let list = null;
  if (Array.isArray(doc)) list = doc;
  else if (isPlainObj(doc) && Array.isArray(doc.translations)) list = doc.translations;
  else if (isPlainObj(doc) && Array.isArray(doc.cues)) list = doc.cues;
  else if (isPlainObj(doc) && isPlainObj(doc.by_id)) {
    list = Object.entries(doc.by_id).map(([k, v]) => ({ ref_id: k, text: String(v) }));
  }
  if (!Array.isArray(list)) {
    throw makeSubError('SUB_INVALID_JSON_OR_SRT', '译文 JSON 必须为数组或含 translations/cues/by_id');
  }
  return {
    sourceMode: 'external_translation',
    items: list.map((item, i) => {
      if (typeof item === 'string') return { index: i, text: item };
      if (!isPlainObj(item)) throw makeSubError('SUB_INVALID_JSON_OR_SRT', `译文第 ${i + 1} 项非法`);
      return {
        index: i,
        id: item.id,
        ref_cue_id: item.ref_cue_id,
        ref_cue_ids: item.ref_cue_ids,
        ref_id: item.ref_id ?? item.parent_id ?? item.segment_id ?? item.cue_id,
        text: String(item.text ?? item.translation ?? '').trim(),
      };
    }),
  };
}

/**
 * 编译双轨或单轨字幕 IR（bilingual-captions-v1）。
 */
export function compileSubtitles({
  spokenPath,
  translationPath = '',
  mode = 'zh-single',
  aspectRatio = '9:16',
  spokenLang = 'auto',
  targetLang = '',
  fps = '30',
  durationSec = null,
  allowOverflowDraft = false,
  fsMod = fs,
  _testHookMutateSpokenClock = null,
} = {}) {
  if (!VALID_MODES.has(mode)) throw makeSubError('SUB_BAD_ARGS', `非法 --mode：${mode}`, 2);
  if (!VALID_ASPECTS.has(aspectRatio)) throw makeSubError('SUB_BAD_ARGS', `非法 --aspect：${aspectRatio}`, 2);
  const fpsRational = parseFpsRational(fps);
  if (!fpsRational) throw makeSubError('SUB_BAD_ARGS', `非法 --fps：${fps}`, 2);
  if (mode === 'bilingual' && !translationPath) {
    throw makeSubError('SUB_TRANSLATION_MISSING', '--mode bilingual 必须提供 --translation 译文文件');
  }

  const isPortrait = aspectRatio === '9:16' || aspectRatio === '4:5';
  const ext = path.extname(spokenPath).toLowerCase();
  const rawText = fsMod.readFileSync(spokenPath, 'utf8');

  let spokenTrack;
  let parentGroups = []; // [{ rawId, cues: [...] }]
  let rebalancedOrphanCount = 0;
  let strippedTrailingPunctCount = 0;
  const overflowCues = [];

  // 情形 B：--spoken 为已编译冻结的单轨 IR（直接继承 spoken_track 一字不改）
  let isFrozenIrInput = false;
  if (ext === '.json') {
    const parsed = parseJsonStrict(rawText, 'spoken');
    if (isPlainObj(parsed) && parsed.kind === BILINGUAL_CAPTIONS_KIND) {
      validateBilingualIrForExport(parsed);
      isFrozenIrInput = true;
      spokenTrack = structuredClone(parsed.spoken_track);
      // 按 parent_id（或原 id）重构父段分组，供 1 对多译文挂靠
      const groupMap = new Map();
      for (const c of spokenTrack.cues) {
        const key = c.parent_id || c.id;
        if (!groupMap.has(key)) {
          const g = { rawId: key, cues: [] };
          groupMap.set(key, g);
          parentGroups.push(g);
        }
        groupMap.get(key).cues.push(c);
      }
      rebalancedOrphanCount = Number(parsed.diagnostics?.rebalanced_orphan_count || 0);
      strippedTrailingPunctCount = Number(parsed.diagnostics?.stripped_trailing_punct_count || 0);
    } else {
      // 情形 A（JSON）：asr.json / { segments } / { cues } / 数组
      if (isPlainObj(parsed)) {
        if (parsed.task === 'translate' || parsed.translateToEn === true || parsed.translate_to_en === true) {
          throw makeSubError('SUB_ASR_TRANSLATE_REJECTED', '严禁消费 task=translate 或 translateToEn=true 的 ASR 结果');
        }
      }
      let rawSegs = null;
      let hasWordsAny = false;
      if (Array.isArray(parsed)) rawSegs = parsed;
      else if (isPlainObj(parsed) && Array.isArray(parsed.segments)) rawSegs = parsed.segments;
      else if (isPlainObj(parsed) && Array.isArray(parsed.cues)) rawSegs = parsed.cues;
      else throw makeSubError('SUB_INVALID_JSON_OR_SRT', '原声 JSON 必须包含 segments / cues 数组或为合法 IR');

      const allWords = [];
      const builtCues = [];
      let prevEnd = -Infinity;
      let validSegCount = 0;

      for (let i = 0; i < rawSegs.length; i++) {
        const s = rawSegs[i];
        if (!isPlainObj(s)) throw makeSubError('SUB_INVALID_JSON_OR_SRT', `原声第 ${i + 1} 段必须为对象`);
        if (s.task === 'translate' || s.translate_to_en === true) {
          throw makeSubError('SUB_ASR_TRANSLATE_REJECTED', '原声段落声明了 translate 任务');
        }
        const rawSegText = String(s.text ?? '').trim();
        const startS = Math.round(Number(s.start_s ?? s.start) * 1000) / 1000;
        const endS = Math.round(Number(s.end_s ?? s.end) * 1000) / 1000;
        if (!Number.isFinite(startS) || !Number.isFinite(endS) || startS < 0 || startS >= endS) {
          throw makeSubError('SUB_EMPTY_SPOKEN_TRACK', `原声第 ${i + 1} 段时间戳非法 [${s.start_s ?? s.start}, ${s.end_s ?? s.end}]`);
        }
        if (startS < prevEnd - 1e-6) {
          throw makeSubError('SUB_EMPTY_SPOKEN_TRACK', `原声第 ${i + 1} 段时间戳逆序（${startS} < ${prevEnd}）`);
        }
        if (s.words !== undefined) {
          const vw = validateWordsArray(s.words, startS, endS, durationSec);
          if (vw.length > 0) hasWordsAny = true;
          allWords.push(...vw);
        }
        if (!rawSegText) continue;
        validSegCount += 1;
        prevEnd = endS;

        const rawId = typeof s.id === 'string' && s.id.trim() ? s.id.trim() : `seg_${String(validSegCount).padStart(4, '0')}`;
        const segPureEn = spokenLang === 'en' || (spokenLang === 'auto' && !hasCjk(rawSegText));
        // 原声轨统一按标准 14/20（中文）或 36/44（英文）切分，保障单双语 100% 同构
        const splitRes = splitSegmentText(rawSegText, {
          isPortrait,
          pureEnglish: segPureEn,
          cjkLimit: isPortrait ? 14 : 20,
          enLimit: isPortrait ? 36 : 44,
        });
        rebalancedOrphanCount += splitRes.rebalancedOrphanCount;
        strippedTrailingPunctCount += splitRes.strippedTrailingPunctCount;
        const timed = allocateChunkTimes(splitRes.chunks, startS, endS, s.words);

        const group = { rawId, cues: [] };
        for (let k = 0; k < timed.length; k++) {
          const cid = deriveSubCueId(rawId, k, timed.length);
          const cueObj = {
            id: cid,
            ...(timed.length >= 2 ? { parent_id: rawId } : {}),
            start_s: timed[k].start_s,
            end_s: timed[k].end_s,
            text: timed[k].text,
            lang: inferLang(timed[k].text),
          };
          builtCues.push(cueObj);
          group.cues.push(cueObj);
        }
        for (const ov of splitRes.overflows) {
          const ovCue = group.cues[ov.index];
          overflowCues.push({
            cue_id: ovCue ? ovCue.id : rawId,
            track: 'spoken',
            char_len: ov.charLen,
            limit: ov.limit,
            text: ov.text,
          });
        }
        parentGroups.push(group);
      }

      if (builtCues.length === 0) {
        throw makeSubError('SUB_EMPTY_SPOKEN_TRACK', '原声输入过滤空文本后无有效字幕条目');
      }

      // 顶层可选 words[] 校验
      if (isPlainObj(parsed) && parsed.words !== undefined) {
        const topWords = validateWordsArray(parsed.words, builtCues[0].start_s, builtCues[builtCues.length - 1].end_s, durationSec);
        if (topWords.length > 0) {
          hasWordsAny = true;
          allWords.push(...topWords);
        }
      }

      const detectedSpokenLang =
        spokenLang !== 'auto'
          ? spokenLang
          : builtCues.every((c) => c.lang === 'en')
            ? 'en'
            : builtCues.every((c) => c.lang === 'zh')
              ? 'zh'
              : 'mixed';

      spokenTrack = {
        language: detectedSpokenLang,
        source_mode: hasWordsAny ? 'asr_word_aligned' : 'srt_estimated',
        task: 'transcribe',
        translate_to_en: false,
        baseline_cues_sha256: computeSpokenClockDigest(builtCues),
        cues: builtCues,
        ...(allWords.length > 0 ? { words: allWords } : {}),
      };
    }
  } else if (ext === '.srt' || ext === '.vtt') {
    const rawCues = parseSrtOrVtt(rawText, 'spoken');
    const builtCues = [];
    let prevEnd = -Infinity;
    for (let i = 0; i < rawCues.length; i++) {
      const s = rawCues[i];
      if (!Number.isFinite(s.start_s) || !Number.isFinite(s.end_s) || s.start_s < 0 || s.start_s >= s.end_s || s.start_s < prevEnd - 1e-6) {
        throw makeSubError('SUB_EMPTY_SPOKEN_TRACK', `SRT/VTT 第 ${i + 1} 块时间戳非法或逆序`);
      }
      if (!s.text) continue;
      prevEnd = s.end_s;
      const rawId = s.id;
      const segPureEn = spokenLang === 'en' || (spokenLang === 'auto' && !hasCjk(s.text));
      const splitRes = splitSegmentText(s.text, {
        isPortrait,
        pureEnglish: segPureEn,
        cjkLimit: isPortrait ? 14 : 20,
        enLimit: isPortrait ? 36 : 44,
      });
      rebalancedOrphanCount += splitRes.rebalancedOrphanCount;
      strippedTrailingPunctCount += splitRes.strippedTrailingPunctCount;
      const timed = allocateChunkTimes(splitRes.chunks, s.start_s, s.end_s, null);
      const group = { rawId, cues: [] };
      for (let k = 0; k < timed.length; k++) {
        const cid = deriveSubCueId(rawId, k, timed.length);
        const cueObj = {
          id: cid,
          ...(timed.length >= 2 ? { parent_id: rawId } : {}),
          start_s: timed[k].start_s,
          end_s: timed[k].end_s,
          text: timed[k].text,
          lang: inferLang(timed[k].text),
        };
        builtCues.push(cueObj);
        group.cues.push(cueObj);
      }
      for (const ov of splitRes.overflows) {
        const ovCue = group.cues[ov.index];
        overflowCues.push({
          cue_id: ovCue ? ovCue.id : rawId,
          track: 'spoken',
          char_len: ov.charLen,
          limit: ov.limit,
          text: ov.text,
        });
      }
      parentGroups.push(group);
    }
    if (builtCues.length === 0) {
      throw makeSubError('SUB_EMPTY_SPOKEN_TRACK', '原声 SRT/VTT 过滤空文本后无有效字幕条目');
    }
    const detectedSpokenLang =
      spokenLang !== 'auto'
        ? spokenLang
        : builtCues.every((c) => c.lang === 'en')
          ? 'en'
          : builtCues.every((c) => c.lang === 'zh')
            ? 'zh'
            : 'mixed';
    spokenTrack = {
      language: detectedSpokenLang,
      source_mode: 'srt_estimated',
      task: 'transcribe',
      translate_to_en: false,
      baseline_cues_sha256: computeSpokenClockDigest(builtCues),
      cues: builtCues,
    };
  } else {
    throw makeSubError('SUB_BAD_ARGS', `不支持的 --spoken 扩展名：${ext}`, 2);
  }

  // 快照原声时钟用于编译后 0ms 守恒自检
  const baselineSnapshot = spokenTrack.cues.map((c) => ({
    id: c.id,
    start_s: c.start_s,
    end_s: c.end_s,
  }));
  const expectedDigest = computeSpokenClockDigest(baselineSnapshot);

  // 编译译文轨（仅 bilingual）
  const { canvas, layout } = defaultCanvasAndLayout(aspectRatio, mode, fpsRational);
  let translationTrack = {
    enabled: false,
    target_language: null,
    source_mode: 'none',
    affects_spoken_clock: false,
    cues: [],
  };

  if (mode === 'bilingual') {
    const effTargetLang = targetLang || (spokenTrack.language === 'en' ? 'zh' : 'en');
    if (!VALID_TRANS_LANGS.has(effTargetLang)) {
      throw makeSubError('SUB_BAD_ARGS', `非法 --target-lang：${effTargetLang}`, 2);
    }
    layout.track_order = effTargetLang === 'zh' ? 'en_top_zh_bottom' : 'zh_top_en_bottom';

    const parsedTrans = parseTranslationInput(translationPath, fsMod);
    const cueById = new Map(spokenTrack.cues.map((c) => [c.id, c]));
    const groupByRawId = new Map(parentGroups.map((g) => [g.rawId, g.cues]));
    const transCues = [];

    for (const item of parsedTrans.items) {
      if (!item.text) continue;
      let targetSpokenSlice = null;
      if (item.ref_cue_id && cueById.has(item.ref_cue_id)) {
        targetSpokenSlice = [cueById.get(item.ref_cue_id)];
      } else if (Array.isArray(item.ref_cue_ids) && item.ref_cue_ids.length >= 2 && item.ref_cue_ids.every((id) => cueById.has(id))) {
        targetSpokenSlice = item.ref_cue_ids.map((id) => cueById.get(id));
      } else if (item.ref_id && cueById.has(item.ref_id)) {
        targetSpokenSlice = [cueById.get(item.ref_id)];
      } else if (item.ref_id && groupByRawId.has(item.ref_id)) {
        targetSpokenSlice = groupByRawId.get(item.ref_id);
      } else if (parsedTrans.items.length === parentGroups.length && parentGroups[item.index]) {
        targetSpokenSlice = parentGroups[item.index].cues;
      } else if (parsedTrans.items.length === spokenTrack.cues.length && spokenTrack.cues[item.index]) {
        targetSpokenSlice = [spokenTrack.cues[item.index]];
      }
      if (!targetSpokenSlice || targetSpokenSlice.length === 0) continue;

      const splitTr = splitTranslationIntoSpokenSlots(item.text, targetSpokenSlice, {
        isPortrait,
        targetLang: effTargetLang,
      });
      strippedTrailingPunctCount += splitTr.strippedCount;
      for (let eIdx = 0; eIdx < splitTr.entries.length; eIdx++) {
        const en = splitTr.entries[eIdx];
        const tcId = `tc_${String(transCues.length + 1).padStart(3, '0')}`;
        const refPart = en.refIds.length === 1 ? { ref_cue_id: en.refIds[0] } : { ref_cue_ids: en.refIds };
        transCues.push({
          id: tcId,
          ...refPart,
          start_s: en.start_s,
          end_s: en.end_s,
          text: en.text,
          lang: en.lang,
        });
      }
      for (const ov of splitTr.overflowEntries) {
        overflowCues.push({
          cue_id: transCues[transCues.length - 1]?.id || `tc_${transCues.length}`,
          track: 'translation',
          char_len: ov.charLen,
          limit: ov.limit,
          text: ov.text,
        });
      }
    }

    if (transCues.length === 0) {
      throw makeSubError('SUB_TRANSLATION_MISSING', '译文源未能匹配到任何原声字幕条目');
    }

    translationTrack = {
      enabled: true,
      target_language: effTargetLang,
      source_mode: parsedTrans.sourceMode,
      affects_spoken_clock: false,
      cues: transCues,
    };
  }

  // 允许单测注入时钟篡改以验证自检门禁 SUB_CLOCK_DRIFT_DETECTED
  if (typeof _testHookMutateSpokenClock === 'function') {
    _testHookMutateSpokenClock({ spokenTrack, translationTrack });
  }

  // 0ms 原声时钟守恒自检
  if (translationTrack.affects_spoken_clock !== false) {
    throw makeSubError('SUB_CLOCK_DRIFT_DETECTED', 'translation_track.affects_spoken_clock 必须恒为 false');
  }
  const actualDigest = computeSpokenClockDigest(spokenTrack.cues);
  if (actualDigest !== expectedDigest || actualDigest !== spokenTrack.baseline_cues_sha256) {
    throw makeSubError('SUB_CLOCK_DRIFT_DETECTED', '编译期自检检测到原声时钟发生漂移（>0ms）');
  }

  const ir = {
    schemaVersion: 1,
    kind: BILINGUAL_CAPTIONS_KIND,
    mode,
    aspect_ratio: aspectRatio,
    canvas,
    spoken_track: spokenTrack,
    translation_track: translationTrack,
    layout,
    diagnostics: {
      rebalanced_orphan_count: rebalancedOrphanCount,
      stripped_trailing_punct_count: strippedTrailingPunctCount,
      spoken_clock_drift_ms: 0,
      overflow_cues: overflowCues,
    },
  };

  if (overflowCues.length > 0 && !allowOverflowDraft) {
    throw makeSubError(
      'SUB_COMPILE_OVERFLOW',
      `存在 ${overflowCues.length} 条超出行宽上限的字幕（拒绝静默截断，可调文案或传 --allow-overflow-draft 导出草稿）`,
      1,
      { overflowCues },
    );
  }

  return { ir, isFrozenIrInput };
}

function checkClosedKeys(obj, req, allowed, label) {
  if (!isPlainObj(obj)) throw makeSubError('SUB_IR_INVALID', `${label} 必须为对象`);
  for (const k of Object.keys(obj)) {
    if (!allowed.has(k)) throw makeSubError('SUB_IR_INVALID', `${label} 含未声明多余键 "${k}"`);
  }
  for (const r of req) {
    if (!Object.prototype.hasOwnProperty.call(obj, r)) {
      throw makeSubError('SUB_IR_INVALID', `${label} 缺少必填键 "${r}"`);
    }
  }
}

/**
 * 供 export 与冻结 IR 直通使用的全层级闭合校验（违规报 SUB_IR_INVALID 退 1）。
 */
export function validateBilingualIrForExport(doc) {
  const topKeys = ['schemaVersion', 'kind', 'mode', 'aspect_ratio', 'canvas', 'spoken_track', 'translation_track', 'layout', 'diagnostics'];
  checkClosedKeys(doc, topKeys, new Set(topKeys), 'IR 顶层');
  if (doc.schemaVersion !== 1 || doc.kind !== BILINGUAL_CAPTIONS_KIND) {
    throw makeSubError('SUB_IR_INVALID', 'IR schemaVersion 或 kind 非法');
  }
  if (!VALID_MODES.has(doc.mode) || !VALID_ASPECTS.has(doc.aspect_ratio)) {
    throw makeSubError('SUB_IR_INVALID', 'IR mode 或 aspect_ratio 非法');
  }
  checkClosedKeys(doc.canvas, ['width', 'height', 'fps_rational'], new Set(['width', 'height', 'fps_rational']), 'canvas');
  if (
    !Number.isInteger(doc.canvas.width) || doc.canvas.width <= 0 ||
    !Number.isInteger(doc.canvas.height) || doc.canvas.height <= 0 ||
    !Array.isArray(doc.canvas.fps_rational) || doc.canvas.fps_rational.length !== 2 ||
    !Number.isInteger(doc.canvas.fps_rational[0]) || doc.canvas.fps_rational[0] <= 0 ||
    !Number.isInteger(doc.canvas.fps_rational[1]) || doc.canvas.fps_rational[1] <= 0
  ) {
    throw makeSubError('SUB_IR_INVALID', 'canvas.width / height / fps_rational 必须为正整数');
  }

  const stReq = ['language', 'source_mode', 'task', 'translate_to_en', 'baseline_cues_sha256', 'cues'];
  checkClosedKeys(doc.spoken_track, stReq, new Set([...stReq, 'words']), 'spoken_track');
  if (!VALID_SPOKEN_LANGS.has(doc.spoken_track.language) || !VALID_SPOKEN_SOURCES.has(doc.spoken_track.source_mode)) {
    throw makeSubError('SUB_IR_INVALID', 'spoken_track 枚举非法');
  }
  if (doc.spoken_track.task !== 'transcribe' || doc.spoken_track.translate_to_en !== false) {
    throw makeSubError('SUB_IR_INVALID', 'spoken_track 禁 ASR 翻译锁违例');
  }
  if (!SHA256_RE.test(String(doc.spoken_track.baseline_cues_sha256 || '')) || !Array.isArray(doc.spoken_track.cues) || doc.spoken_track.cues.length === 0) {
    throw makeSubError('SUB_IR_INVALID', 'spoken_track.cues 或 baseline_cues_sha256 非法');
  }

  const spIds = new Map();
  const spCueReq = ['id', 'start_s', 'end_s', 'text'];
  const spCueAllowed = new Set([...spCueReq, 'parent_id', 'lang']);
  let prevSpEnd = -Infinity;
  for (let i = 0; i < doc.spoken_track.cues.length; i++) {
    const c = doc.spoken_track.cues[i];
    checkClosedKeys(c, spCueReq, spCueAllowed, `spoken_track.cues[${i}]`);
    if (typeof c.id !== 'string' || !c.id || spIds.has(c.id)) {
      throw makeSubError('SUB_IR_INVALID', `spoken_track.cues[${i}].id 非法或重复`);
    }
    if (typeof c.text !== 'string' || !c.text.trim() || /[\r\n]/.test(c.text)) {
      throw makeSubError('SUB_IR_INVALID', `spoken_track.cues[${i}].text 必须为非空单行字符串`);
    }
    if (typeof c.start_s !== 'number' || !Number.isFinite(c.start_s) || typeof c.end_s !== 'number' || !Number.isFinite(c.end_s) || c.start_s < 0 || c.end_s <= c.start_s) {
      throw makeSubError('SUB_IR_INVALID', `spoken_track.cues[${i}] 时间戳非法 [${c.start_s}, ${c.end_s}]`);
    }
    if (c.start_s < prevSpEnd - 1e-6) {
      throw makeSubError('SUB_IR_INVALID', `spoken_track.cues[${i}] 时间戳逆序或与前条重叠（${c.start_s} < ${prevSpEnd}）`);
    }
    prevSpEnd = c.end_s;
    spIds.set(c.id, i);
  }
  if (computeSpokenClockDigest(doc.spoken_track.cues) !== doc.spoken_track.baseline_cues_sha256) {
    throw makeSubError('SUB_IR_INVALID', 'spoken_track.baseline_cues_sha256 校验不一致');
  }

  const ttKeys = ['enabled', 'target_language', 'source_mode', 'affects_spoken_clock', 'cues'];
  checkClosedKeys(doc.translation_track, ttKeys, new Set(ttKeys), 'translation_track');
  if (doc.translation_track.affects_spoken_clock !== false || !VALID_TRANS_SOURCES.has(doc.translation_track.source_mode)) {
    throw makeSubError('SUB_IR_INVALID', 'translation_track 时钟锁或枚举非法');
  }
  if (!Array.isArray(doc.translation_track.cues)) {
    throw makeSubError('SUB_IR_INVALID', 'translation_track.cues 必须为数组');
  }
  const tcReq = ['id', 'start_s', 'end_s', 'text'];
  const tcAllowed = new Set([...tcReq, 'ref_cue_id', 'ref_cue_ids', 'lang']);
  const trIds = new Set();
  let prevTrEnd = -Infinity;
  for (let i = 0; i < doc.translation_track.cues.length; i++) {
    const tc = doc.translation_track.cues[i];
    checkClosedKeys(tc, tcReq, tcAllowed, `translation_track.cues[${i}]`);
    if (typeof tc.id !== 'string' || !tc.id || trIds.has(tc.id)) {
      throw makeSubError('SUB_IR_INVALID', `translation_track.cues[${i}].id 非法或重复`);
    }
    if (typeof tc.text !== 'string' || !tc.text.trim() || /[\r\n]/.test(tc.text)) {
      throw makeSubError('SUB_IR_INVALID', `translation_track.cues[${i}].text 必须为非空单行字符串`);
    }
    if (typeof tc.start_s !== 'number' || !Number.isFinite(tc.start_s) || typeof tc.end_s !== 'number' || !Number.isFinite(tc.end_s) || tc.start_s < 0 || tc.end_s <= tc.start_s) {
      throw makeSubError('SUB_IR_INVALID', `translation_track.cues[${i}] 时间戳非法 [${tc.start_s}, ${tc.end_s}]`);
    }
    if (tc.start_s < prevTrEnd - 1e-6) {
      throw makeSubError('SUB_IR_INVALID', `translation_track.cues[${i}] 时间戳逆序或与前条重叠（${tc.start_s} < ${prevTrEnd}）`);
    }
    prevTrEnd = tc.end_s;
    trIds.add(tc.id);
    const has1 = Object.prototype.hasOwnProperty.call(tc, 'ref_cue_id');
    const hasN = Object.prototype.hasOwnProperty.call(tc, 'ref_cue_ids');
    if (has1 === hasN) {
      throw makeSubError('SUB_IR_INVALID', `translation_track.cues[${i}] 违反 ref_cue_id/ref_cue_ids oneOf 互斥`);
    }
    if (has1 && !spIds.has(tc.ref_cue_id)) {
      throw makeSubError('SUB_IR_INVALID', `translation_track.cues[${i}].ref_cue_id 未命中原声轨`);
    }
    if (hasN) {
      if (!Array.isArray(tc.ref_cue_ids) || tc.ref_cue_ids.length < 2) {
        throw makeSubError('SUB_IR_INVALID', `translation_track.cues[${i}].ref_cue_ids 长度须 >= 2`);
      }
      let prevIdx = -1;
      for (const rid of tc.ref_cue_ids) {
        if (!spIds.has(rid)) throw makeSubError('SUB_IR_INVALID', `ref_cue_ids 引用不存在：${rid}`);
        const cur = spIds.get(rid);
        if (prevIdx !== -1 && cur !== prevIdx + 1) {
          throw makeSubError('SUB_IR_INVALID', 'ref_cue_ids 必须引用连续相邻原声子句');
        }
        prevIdx = cur;
      }
    }
  }

  const layKeys = [
    'track_order', 'wrap_style', 'scaled_border_and_shadow', 'drawn_progress_bar',
    'native_chapters_only', 'play_res_x', 'play_res_y', 'margin_l', 'margin_r',
    'spoken_margin_v', 'translation_margin_v', 'spoken_font_size', 'translation_font_size',
  ];
  checkClosedKeys(doc.layout, layKeys, new Set(layKeys), 'layout');
  if (!VALID_TRACK_ORDERS.has(doc.layout.track_order) || doc.layout.wrap_style !== 2 || doc.layout.drawn_progress_bar !== false || doc.layout.native_chapters_only !== true) {
    throw makeSubError('SUB_IR_INVALID', 'layout 安全约束或枚举非法');
  }
  const posNum = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;
  const nonNegNum = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  if (
    !posNum(doc.layout.play_res_x) || !posNum(doc.layout.play_res_y) ||
    !nonNegNum(doc.layout.margin_l) || !nonNegNum(doc.layout.margin_r) ||
    !nonNegNum(doc.layout.spoken_margin_v) || !posNum(doc.layout.spoken_font_size)
  ) {
    throw makeSubError('SUB_IR_INVALID', 'layout 分辨率/边距/字号数值非法');
  }
  if (doc.layout.translation_margin_v !== null && !nonNegNum(doc.layout.translation_margin_v)) {
    throw makeSubError('SUB_IR_INVALID', 'layout.translation_margin_v 数值非法');
  }
  if (doc.layout.translation_font_size !== null && !posNum(doc.layout.translation_font_size)) {
    throw makeSubError('SUB_IR_INVALID', 'layout.translation_font_size 数值非法');
  }
  if (doc.mode === 'bilingual' && (doc.layout.translation_margin_v === null || doc.layout.translation_font_size === null)) {
    throw makeSubError('SUB_IR_INVALID', '双语模式 layout 缺少译文轨字号或边距');
  }

  const diagKeys = ['rebalanced_orphan_count', 'stripped_trailing_punct_count', 'spoken_clock_drift_ms', 'overflow_cues'];
  checkClosedKeys(doc.diagnostics, diagKeys, new Set(diagKeys), 'diagnostics');
  if (!Array.isArray(doc.diagnostics.overflow_cues)) {
    throw makeSubError('SUB_IR_INVALID', 'diagnostics.overflow_cues 必须为数组');
  }
  return true;
}

export { computeVisualLen, computeEnglishLen };
