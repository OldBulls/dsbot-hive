import { loadPlatformSpecs, variantMetaOf } from './rules-loader.mjs';

const SPECS = loadPlatformSpecs();

const DB_TITLE_MAX = 300;
const DB_SHORT_TITLE_MAX = 40;

// 标点/分隔符断点：优先在这些语义分界处截断
const CLAUSE_BREAK_CHARS = new Set([
  '，',
  ',',
  '。',
  '！',
  '!',
  '？',
  '?',
  '：',
  ':',
  '；',
  ';',
  '｜',
  '|',
  '—',
  '–',
  '…',
  '\n',
  ' ',
  '\t',
  '#',
]);

const TRAILING_PUNCT_RE = /[\s,，。！!？?：:；;、｜|—–…·/\\#\-+（(【[《“「『']+$/u;
const TRAILING_WEAK_CN_RE = /[的了和与及共把被在从对为让将向于而或并]+$/u;
const OPEN_TO_CLOSE = {
  '（': '）',
  '(': ')',
  '【': '】',
  '[': ']',
  '《': '》',
  '“': '”',
  '「': '」',
  '『': '』',
};
const CLOSE_TO_OPEN = Object.fromEntries(Object.entries(OPEN_TO_CLOSE).map(([k, v]) => [v, k]));

const ZH_WORD_SEGMENTER =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('zh-CN', { granularity: 'word' })
    : null;

/**
 * 与 src/rules/engine.mjs 保持一致的平台标题长度计量：
 * 小红书按中文/非 ASCII 1 字、ASCII 0.5 字向上取整；其余平台按 Unicode 字符数计。
 */
export function measurePlatformTitleLen(platform, title) {
  const chars = [...String(title || '')];
  if (variantMetaOf(platform)?.features?.emojiAwareTitleLen) {
    let units = 0;
    for (const ch of chars) {
      units += ch.charCodeAt(0) <= 0x7f ? 0.5 : 1;
    }
    return Math.ceil(units);
  }
  return chars.length;
}

export function getTitleLenSpec(platform) {
  return SPECS.titleLen?.[platform] || null;
}

function cleanSpaces(raw) {
  return String(raw || '')
    .replace(/\r\n?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripUnclosedTrailingBracket(text) {
  const chars = [...text];
  const stack = [];
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    if (OPEN_TO_CLOSE[ch]) {
      stack.push({ ch, idx: i });
    } else if (CLOSE_TO_OPEN[ch]) {
      for (let j = stack.length - 1; j >= 0; j -= 1) {
        if (stack[j].ch === CLOSE_TO_OPEN[ch]) {
          stack.splice(j, 1);
          break;
        }
      }
    }
  }
  if (stack.length > 0) {
    const cutIdx = stack[0].idx;
    if (cutIdx > 0) {
      return chars.slice(0, cutIdx).join('');
    }
  }
  return text;
}

function polishTruncated(text, platform, min) {
  let out = stripUnclosedTrailingBracket(text).replace(TRAILING_PUNCT_RE, '').trim();
  if (!out) return '';
  // 去掉截断末尾悬空的中文虚词（仅当去掉后仍不低于 min 且不小于原串的 60%）
  const trimmedWeak = out.replace(TRAILING_WEAK_CN_RE, '').replace(TRAILING_PUNCT_RE, '').trim();
  if (
    trimmedWeak &&
    trimmedWeak !== out &&
    measurePlatformTitleLen(platform, trimmedWeak) >= Math.max(min, 4)
  ) {
    out = trimmedWeak;
  }
  return out;
}

function isAsciiWordChar(ch) {
  return Boolean(ch) && /^[A-Za-z0-9._-]$/.test(ch);
}

/**
 * 按语义断点截断文本至平台长度 <= max（且尽量 >= min）：
 * 1) 优先在标点 / 空格 / # 边界截断（不劈词、不留半截括号）
 * 2) 其次使用 Intl.Segmenter('zh-CN', { granularity: 'word' }) 在完整词边界截断
 * 3) 避免切在连续英文/数字词中间
 * 4) 仅当首词本身就超过 max 时退化到安全字符上限
 */
export function truncateTitleSemantic(rawText, platform, max, min = 0, rawCharCap = Infinity) {
  const cleaned = cleanSpaces(rawText);
  if (!cleaned) return '';

  const chars = [...cleaned];
  const fits = (s) => {
    if (!s) return false;
    const rawLen = [...s].length;
    return rawLen <= rawCharCap && measurePlatformTitleLen(platform, s) <= max;
  };
  if (fits(cleaned)) return cleaned;

  // 找出能放进 max & rawCharCap 的最大前缀索引 maxEnd
  let maxEnd = 0;
  for (let i = 1; i <= chars.length; i += 1) {
    const slice = chars.slice(0, i).join('');
    if (fits(slice)) {
      maxEnd = i;
    } else {
      break;
    }
  }
  if (maxEnd <= 0) return '';

  const preferFloor = Math.max(min, Math.min(max, Math.ceil(max * 0.5)));

  // Step 1: 标点 / 空格 / # 语义断点（从右向左优先取最长完整子句）
  let bestPunct = '';
  let fallbackPunct = '';
  for (let i = maxEnd; i >= 1; i -= 1) {
    const cur = chars[i];
    const prev = chars[i - 1];
    // 截在标点/空格/# 之前（或者若 prev 是闭合括号/引号也视作语义断点）
    const isBreak =
      (cur && CLAUSE_BREAK_CHARS.has(cur)) ||
      CLAUSE_BREAK_CHARS.has(prev) ||
      Boolean(CLOSE_TO_OPEN[prev]);
    if (!isBreak) continue;

    // 避免切在 ASCII 词中间（例如把 "3.5" 切在 "." 处）
    if (prev && cur && isAsciiWordChar(prev) && isAsciiWordChar(cur)) continue;

    const candidate = polishTruncated(chars.slice(0, i).join(''), platform, min);
    if (!candidate || !fits(candidate)) continue;
    const len = measurePlatformTitleLen(platform, candidate);
    if (len >= preferFloor) {
      bestPunct = candidate;
      break;
    }
    if (!fallbackPunct && len >= Math.max(min, 1)) {
      fallbackPunct = candidate;
    }
  }
  if (bestPunct) return bestPunct;

  // Step 2: 中文/混排词级边界截断（不劈中文词、不劈英文/数字）
  let bestWord = '';
  if (ZH_WORD_SEGMENTER) {
    const segs = [...ZH_WORD_SEGMENTER.segment(cleaned)];
    let acc = '';
    for (const seg of segs) {
      const next = acc + seg.segment;
      const trimmedNext = next.trimEnd();
      if (!fits(trimmedNext)) break;
      acc = next;
      const cand = polishTruncated(acc, platform, min);
      if (cand && fits(cand)) {
        bestWord = cand;
      }
    }
  }
  if (bestWord && measurePlatformTitleLen(platform, bestWord) >= Math.max(min, 1)) {
    return bestWord;
  }
  if (fallbackPunct) return fallbackPunct;
  if (bestWord) return bestWord;

  // Step 3: 回退避开 ASCII 词中段，实在无法避开则按 maxEnd 截断
  let safeEnd = maxEnd;
  while (safeEnd > 1 && isAsciiWordChar(chars[safeEnd - 1]) && isAsciiWordChar(chars[safeEnd])) {
    safeEnd -= 1;
  }
  const safeCand = polishTruncated(chars.slice(0, safeEnd).join(''), platform, min);
  if (safeCand && fits(safeCand) && measurePlatformTitleLen(platform, safeCand) >= Math.max(min, 1)) {
    return safeCand;
  }

  return chars.slice(0, maxEnd).join('').replace(TRAILING_PUNCT_RE, '').trim() || chars.slice(0, maxEnd).join('');
}

/**
 * 按目标平台的 platform-specs.json titleLen 规范校验并生成合规标题与 short_title。
 * 返回：
 * - workTitle: 写入 works.title（满足 DB <= 300；当平台规范字段为 title 且超限时同时合规化）
 * - shortTitle: 写入 works.short_title（满足 DB <= 40；视频号为 6-16 字合规短标题）
 * - truncated / tooShort / passesTitleLen / originalLen / resultLen / field / min / max
 */
export function normalizeTitleForPlatform(rawTitle, platform) {
  const cleaned = cleanSpaces(rawTitle);
  const clampedWorkTitle = [...cleaned].length > DB_TITLE_MAX ? [...cleaned].slice(0, DB_TITLE_MAX).join('') : cleaned;
  const spec = getTitleLenSpec(platform);
  const originalLen = measurePlatformTitleLen(platform, cleaned);

  if (!spec) {
    return {
      workTitle: clampedWorkTitle,
      shortTitle: null,
      truncated: false,
      tooShort: false,
      passesTitleLen: clampedWorkTitle.length > 0,
      originalLen,
      resultLen: originalLen,
      field: null,
      min: null,
      max: null,
    };
  }

  const min = Number(spec.min || 0);
  const max = Number(spec.max || Infinity);
  const field = spec.field || 'title';

  // 原文短于 min（如视频号 < 6 字）：保留原文并标记 tooShort，交由调用方写审计提示
  if (min > 0 && originalLen < min) {
    const safeShort = [...cleaned].length <= DB_SHORT_TITLE_MAX ? cleaned : [...cleaned].slice(0, DB_SHORT_TITLE_MAX).join('');
    return {
      workTitle: clampedWorkTitle,
      shortTitle: safeShort || null,
      truncated: false,
      tooShort: true,
      passesTitleLen: false,
      originalLen,
      resultLen: originalLen,
      field,
      min,
      max: Number.isFinite(max) ? max : null,
    };
  }

  // 超过 max：按语义断点截断
  if (Number.isFinite(max) && originalLen > max) {
    const rawCap = field === 'short_title' ? DB_SHORT_TITLE_MAX : DB_TITLE_MAX;
    const truncatedVal = truncateTitleSemantic(cleaned, platform, max, min, rawCap);
    const resultLen = measurePlatformTitleLen(platform, truncatedVal);
    const tooShort = min > 0 && resultLen < min;
    const passesTitleLen = !tooShort && resultLen <= max && truncatedVal.length > 0;

    if (field === 'short_title') {
      return {
        workTitle: clampedWorkTitle,
        shortTitle: truncatedVal,
        truncated: true,
        tooShort,
        passesTitleLen,
        originalLen,
        resultLen,
        field,
        min: min || null,
        max,
      };
    }

    // field === 'title'（如小红书 ≤20、B站 ≤80）：主标题同步合规化，避免转入即挂 TITLE_LEN；short_title 满足 DB <= 40
    const shortVal =
      [...truncatedVal].length <= DB_SHORT_TITLE_MAX
        ? truncatedVal
        : truncateTitleSemantic(truncatedVal, platform, Math.min(max, DB_SHORT_TITLE_MAX), 0, DB_SHORT_TITLE_MAX);
    return {
      workTitle: truncatedVal,
      shortTitle: shortVal || null,
      truncated: true,
      tooShort,
      passesTitleLen,
      originalLen,
      resultLen,
      field,
      min: min || null,
      max,
    };
  }

  // 原文已在 [min, max] 合规范围内
  const shortVal =
    field === 'short_title'
      ? cleaned
      : [...cleaned].length <= DB_SHORT_TITLE_MAX
        ? cleaned
        : null;
  return {
    workTitle: clampedWorkTitle,
    shortTitle: shortVal,
    truncated: false,
    tooShort: false,
    passesTitleLen: cleaned.length > 0,
    originalLen,
    resultLen: originalLen,
    field,
    min: min || null,
    max: Number.isFinite(max) ? max : null,
  };
}
