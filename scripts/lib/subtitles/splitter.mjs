/**
 * dsbot-hive: 纯确定性中英混说字幕原子分词、语义断行、首末孤字重平衡与时间分配器（零第三方依赖）
 */

export const CJK_CHAR_RE = /[\u2E80-\u9FFF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFFEF]/;
export const TRAILING_PUNCT_RE = /[。，、；：？！,.!?;:]+$/;
const SOFT_BREAK_PUNCT_RE = /^[，。、；：？！,;!?]$/;
const EN_CONTRACTION_FRAGMENT_RE = /^(?:['’](?:s|t|re|ve|ll|d|m)|n['’]t)$/i;

export function hasCjk(text) {
  return CJK_CHAR_RE.test(String(text || ''));
}

/**
 * 视觉字元长度（与 director-cut-studio video-qc 口径 100% 对齐）：
 * CJK/全角计 1，可见 ASCII 每 2 个计 1 向上取整。
 */
export function computeVisualLen(text) {
  let cjkUnits = 0;
  let asciiVisible = 0;
  for (const ch of String(text || '')) {
    if (/\s/.test(ch)) continue;
    const cp = ch.codePointAt(0);
    if (cp <= 0x7f) asciiVisible += 1;
    else cjkUnits += 1;
  }
  return cjkUnits + Math.ceil(asciiVisible / 2);
}

/**
 * 纯英文单行长度：折叠连续空白为单空格后计字符数。
 */
export function computeEnglishLen(text) {
  return Array.from(String(text || '').trim().replace(/\s+/g, ' ')).length;
}

export function stripTrailingPunct(text) {
  const raw = String(text || '').trim();
  const cleaned = raw.replace(TRAILING_PUNCT_RE, '').trim();
  return { text: cleaned, stripped: cleaned !== raw };
}

export function countCjkCore(text) {
  const s = String(text || '')
    .replace(/[\s\p{P}\p{S}\p{Cf}]+/gu, '');
  return { core: s, length: Array.from(s).length };
}

export function isOrphanLine(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return true;
  if (hasCjk(trimmed)) {
    const { core, length } = countCjkCore(trimmed);
    return length === 1 && !/^\d$/.test(core);
  }
  if (EN_CONTRACTION_FRAGMENT_RE.test(trimmed)) return true;
  if (/^[A-Za-z]$/.test(trimmed) && trimmed !== 'I' && trimmed !== 'A' && trimmed !== 'a') return true;
  return false;
}

/**
 * 中英混说原子分词：连续英文/数字/内部连字符/撇号/版本号视为不可分割单原子。
 */
export function tokenizeMixed(text) {
  const s = String(text || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  const tokens = [];
  const re = /[A-Za-z0-9]+(?:[.'’_-][A-Za-z0-9]+)*|[\u2E80-\u9FFF\uF900-\uFAFF\uFE30-\uFE4F]|[^\s]/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    const val = m[0];
    const isLatin = /^[A-Za-z0-9]/.test(val);
    const isPunct = !isLatin && !CJK_CHAR_RE.test(val);
    tokens.push({ text: val, isLatin, isPunct, softBreak: SOFT_BREAK_PUNCT_RE.test(val) });
  }
  return tokens;
}

export function joinTokens(tokens) {
  let out = '';
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const prev = i > 0 ? tokens[i - 1] : null;
    if (prev) {
      if (tok.isLatin && prev.isLatin) {
        out += ' ';
      } else if (tok.isLatin && CJK_CHAR_RE.test(prev.text)) {
        out += ' ';
      } else if (CJK_CHAR_RE.test(tok.text) && prev.isLatin) {
        out += ' ';
      } else if (tok.isLatin && prev.isPunct && /^[,;:!?]$/.test(prev.text)) {
        out += ' ';
      }
    }
    out += tok.text;
  }
  return out.trim();
}

function measureLine(text, pureEnglish) {
  return pureEnglish || !hasCjk(text) ? computeEnglishLen(text) : computeVisualLen(text);
}

function limitFor(isPortrait, pureEnglish, cjkLimitOverride = null, enLimitOverride = null) {
  const cjkMax = cjkLimitOverride ?? (isPortrait ? 14 : 20);
  const enMax = enLimitOverride ?? (isPortrait ? 36 : 44);
  return pureEnglish ? enMax : cjkMax;
}

function splitTokensIntoGroups(tokens, maxLen, pureEnglish) {
  if (tokens.length === 0) return [];
  const full = joinTokens(tokens);
  if (measureLine(full, pureEnglish) <= maxLen) {
    return [tokens];
  }

  // 1) 先按语义标点切分为自然分句，再对仍超长分句做贪心原子打包
  const clauses = [];
  let cur = [];
  for (const tok of tokens) {
    cur.push(tok);
    if (tok.softBreak) {
      clauses.push(cur);
      cur = [];
    }
  }
  if (cur.length > 0) clauses.push(cur);

  // 合并短邻近分句（不超过上限）
  const mergedClauses = [];
  for (const cl of clauses) {
    if (mergedClauses.length > 0) {
      const candidate = [...mergedClauses[mergedClauses.length - 1], ...cl];
      if (measureLine(joinTokens(candidate), pureEnglish) <= maxLen) {
        mergedClauses[mergedClauses.length - 1] = candidate;
        continue;
      }
    }
    mergedClauses.push(cl);
  }

  // 对超长分句做均衡原子切分（严禁劈开英文原子）
  const groups = [];
  for (const cl of mergedClauses) {
    const clText = joinTokens(cl);
    if (measureLine(clText, pureEnglish) <= maxLen) {
      groups.push(cl);
      continue;
    }
    // 估算需切分块数，使每块更均衡避免末尾孤字
    const totalLen = measureLine(clText, pureEnglish);
    const numChunks = Math.max(2, Math.ceil(totalLen / maxLen));
    const targetLen = Math.ceil(totalLen / numChunks);

    let bucket = [];
    for (let i = 0; i < cl.length; i++) {
      const tok = cl[i];
      if (bucket.length === 0) {
        bucket.push(tok);
        continue;
      }
      const nextBucket = [...bucket, tok];
      const nextLen = measureLine(joinTokens(nextBucket), pureEnglish);
      if (nextLen > maxLen) {
        groups.push(bucket);
        bucket = [tok];
      } else if (nextLen >= targetLen && i < cl.length - 2) {
        // 仅在剩余字符足够避免孤字时在均衡点提前断行
        const restText = joinTokens(cl.slice(i + 1));
        if (!isOrphanLine(restText.replace(TRAILING_PUNCT_RE, ''))) {
          groups.push(nextBucket);
          bucket = [];
        } else {
          bucket = nextBucket;
        }
      } else {
        bucket = nextBucket;
      }
    }
    if (bucket.length > 0) groups.push(bucket);
  }

  return groups;
}

function stripTrailingPunctTokens(group) {
  const arr = [...group];
  let stripped = false;
  while (arr.length > 0 && TRAILING_PUNCT_RE.test(arr[arr.length - 1].text)) {
    arr.pop();
    stripped = true;
  }
  return { tokens: arr, stripped };
}

/**
 * 确定性单段断行、去尾标点与孤字双向借字重平衡。
 * 注意：绝不静默截断超长文本；若重平衡后仍超限，标记 overflow=true 由上层门禁处理。
 */
export function splitSegmentText(
  rawText,
  { isPortrait = true, pureEnglish = false, cjkLimit = null, enLimit = null } = {},
) {
  const cleanedRaw = String(rawText || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleanedRaw) {
    return { chunks: [], rebalancedOrphanCount: 0, strippedTrailingPunctCount: 0, overflows: [] };
  }

  const isEn = pureEnglish || !hasCjk(cleanedRaw);
  const maxLen = limitFor(isPortrait, isEn, cjkLimit, enLimit);
  const tokens = tokenizeMixed(cleanedRaw);
  let groups = splitTokensIntoGroups(tokens, maxLen, isEn);

  let rebalancedOrphanCount = 0;
  let strippedTrailingPunctCount = 0;

  // 先清理每组行尾标点，再做孤字检测与双向借字重平衡
  const stripAll = () => {
    const next = [];
    for (const g of groups) {
      const r = stripTrailingPunctTokens(g);
      if (r.stripped) strippedTrailingPunctCount += 1;
      if (r.tokens.length > 0) next.push(r.tokens);
    }
    groups = next;
  };
  stripAll();

  // 孤字双向借字 / 合并重平衡（最多 6 轮防死循环）
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    for (let i = 0; i < groups.length; i++) {
      const txt = joinTokens(groups[i]);
      if (!isOrphanLine(txt)) continue;

      // 优先尝试与前一组或后一组合并（若合并后 <= maxLen）
      if (i > 0) {
        const mergedPrev = [...groups[i - 1], ...groups[i]];
        if (measureLine(joinTokens(mergedPrev), isEn) <= maxLen) {
          groups.splice(i - 1, 2, mergedPrev);
          rebalancedOrphanCount += 1;
          changed = true;
          break;
        }
      }
      if (i + 1 < groups.length) {
        const mergedNext = [...groups[i], ...groups[i + 1]];
        if (measureLine(joinTokens(mergedNext), isEn) <= maxLen) {
          groups.splice(i, 2, mergedNext);
          rebalancedOrphanCount += 1;
          changed = true;
          break;
        }
      }

      // 其次从 >=3 词元的邻组借 1 个边界原子 token
      if (i > 0 && groups[i - 1].length >= 3) {
        const borrowed = groups[i - 1][groups[i - 1].length - 1];
        const candPrev = groups[i - 1].slice(0, -1);
        const candCur = [borrowed, ...groups[i]];
        const prevClean = stripTrailingPunctTokens(candPrev).tokens;
        if (
          prevClean.length > 0 &&
          !isOrphanLine(joinTokens(prevClean)) &&
          !isOrphanLine(joinTokens(candCur)) &&
          measureLine(joinTokens(candCur), isEn) <= maxLen
        ) {
          groups[i - 1] = prevClean;
          groups[i] = candCur;
          rebalancedOrphanCount += 1;
          changed = true;
          break;
        }
      }
      if (i + 1 < groups.length && groups[i + 1].length >= 3) {
        const borrowed = groups[i + 1][0];
        const candCur = [...groups[i], borrowed];
        const candNext = groups[i + 1].slice(1);
        if (
          candNext.length > 0 &&
          !isOrphanLine(joinTokens(candNext)) &&
          !isOrphanLine(joinTokens(candCur)) &&
          measureLine(joinTokens(candCur), isEn) <= maxLen
        ) {
          groups[i] = candCur;
          groups[i + 1] = candNext;
          rebalancedOrphanCount += 1;
          changed = true;
          break;
        }
      }
    }
    if (!changed) break;
  }

  // 最终再清洗一次行尾标点
  const chunks = [];
  const overflows = [];
  for (const g of groups) {
    const rawLine = joinTokens(g);
    const sRes = stripTrailingPunct(rawLine);
    if (sRes.stripped) strippedTrailingPunctCount += 1;
    const line = sRes.text;
    if (!line) continue;
    const lineIsEn = !hasCjk(line);
    const lim = limitFor(isPortrait, lineIsEn, cjkLimit, enLimit);
    const len = measureLine(line, lineIsEn);
    chunks.push(line);
    if (len > lim) {
      overflows.push({ index: chunks.length - 1, charLen: len, limit: lim, text: line });
    }
  }

  return { chunks, rebalancedOrphanCount, strippedTrailingPunctCount, overflows };
}

/**
 * 按词级时间戳（优先）或字元权重将 [segStart, segEnd] 精确分配给 k 条子句，
 * 首尾严格锁死原段 [segStart, segEnd]（0ms 漂移）。
 */
export function allocateChunkTimes(chunks, segStart, segEnd, words = null) {
  const s0 = Math.round(Number(segStart) * 1000) / 1000;
  const e0 = Math.round(Number(segEnd) * 1000) / 1000;
  if (chunks.length <= 1) {
    return chunks.map((text) => ({ start_s: s0, end_s: e0, text }));
  }

  const validWords = Array.isArray(words) && words.length >= chunks.length ? words : null;
  const weights = chunks.map((t) => Math.max(1, computeVisualLen(t)));
  const totalWeight = weights.reduce((a, b) => a + b, 0);

  // 计算内部边界点
  const boundaries = [s0];
  if (validWords) {
    // 将每个 chunk 映射到词索引区间
    let wordCursor = 0;
    const totalWordChars = validWords.reduce((acc, w) => acc + Math.max(1, String(w.w || '').length), 0);
    let accumChars = 0;
    const chunkCharTargets = [];
    let cAcc = 0;
    const totalChunkChars = chunks.reduce((acc, c) => acc + Math.max(1, c.replace(/\s+/g, '').length), 0);
    for (let i = 0; i < chunks.length - 1; i++) {
      cAcc += Math.max(1, chunks[i].replace(/\s+/g, '').length);
      chunkCharTargets.push((cAcc / totalChunkChars) * totalWordChars);
    }
    for (let i = 0; i < chunkCharTargets.length; i++) {
      const target = chunkCharTargets[i];
      while (wordCursor < validWords.length - (chunks.length - i) && accumChars < target) {
        accumChars += Math.max(1, String(validWords[wordCursor].w || '').length);
        wordCursor += 1;
      }
      const prevW = validWords[Math.max(0, wordCursor - 1)];
      const rawBoundary = Math.round(Number(prevW.end_s ?? prevW.end) * 1000) / 1000;
      const minB = Math.round((boundaries[boundaries.length - 1] + 0.001) * 1000) / 1000;
      const maxB = Math.round((e0 - 0.001 * (chunks.length - 1 - i)) * 1000) / 1000;
      const clamped = Number.isFinite(rawBoundary)
        ? Math.min(maxB, Math.max(minB, rawBoundary))
        : Math.min(maxB, Math.max(minB, Math.round((s0 + ((e0 - s0) * (i + 1)) / chunks.length) * 1000) / 1000));
      boundaries.push(clamped);
    }
  } else {
    let accW = 0;
    for (let i = 0; i < chunks.length - 1; i++) {
      accW += weights[i];
      const rawB = Math.round((s0 + ((e0 - s0) * accW) / totalWeight) * 1000) / 1000;
      const minB = Math.round((boundaries[boundaries.length - 1] + 0.001) * 1000) / 1000;
      const maxB = Math.round((e0 - 0.001 * (chunks.length - 1 - i)) * 1000) / 1000;
      boundaries.push(Math.min(maxB, Math.max(minB, rawB)));
    }
  }
  boundaries.push(e0);

  return chunks.map((text, i) => ({
    start_s: boundaries[i],
    end_s: boundaries[i + 1],
    text,
  }));
}

/**
 * 将一条译文映射到所对应的 k 个原声子句槽位中：
 * - 若整句不超限，直接产 1 条译文（k=1 用 ref_cue_id，k>=2 用 ref_cue_ids）；
 * - 若整句超限且 k>=2，在词边界按 <=k 条切分并分配连续子槽位；
 * - 若单槽仍超限，绝不截断文本，返回 overflow 列表。
 */
export function splitTranslationIntoSpokenSlots(rawText, spokenGroup, { isPortrait = true, targetLang = 'en' } = {}) {
  const isEn = targetLang === 'en' || !hasCjk(rawText);
  const cjkLimit = isPortrait ? 15 : 22; // 双语译轨允许宽限档（若 target_language==='zh'）
  const enLimit = isPortrait ? 36 : 44;
  const maxLen = isEn ? enLimit : cjkLimit;

  const cleaned = stripTrailingPunct(String(rawText || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim());
  const text = cleaned.text;
  let strippedCount = cleaned.stripped ? 1 : 0;

  if (!text) return { entries: [], overflowEntries: [], strippedCount };

  const curLen = measureLine(text, isEn);
  if (curLen <= maxLen || spokenGroup.length === 1) {
    const entry = {
      text,
      start_s: spokenGroup[0].start_s,
      end_s: spokenGroup[spokenGroup.length - 1].end_s,
      refIds: spokenGroup.map((c) => c.id),
      lang: targetLang,
    };
    const overflowEntries = curLen > maxLen ? [{ charLen: curLen, limit: maxLen, text }] : [];
    return { entries: [entry], overflowEntries, strippedCount };
  }

  // k >= 2 且整句超限：按词边界切分为最多 k 条
  const splitRes = splitSegmentText(text, {
    isPortrait,
    pureEnglish: isEn,
    cjkLimit,
    enLimit,
  });
  strippedCount += splitRes.strippedTrailingPunctCount;
  let lines = splitRes.chunks;

  // 若切出条数 > k，则合并相邻末尾行使其总数 <= k（不截断任何单词）
  while (lines.length > spokenGroup.length) {
    const last = lines.pop();
    lines[lines.length - 1] = `${lines[lines.length - 1]}${isEn ? ' ' : ''}${last}`;
  }

  const m = lines.length;
  const k = spokenGroup.length;
  const entries = [];
  const overflowEntries = [];
  let cursor = 0;

  for (let i = 0; i < m; i++) {
    const remainingSlots = k - cursor;
    const remainingLines = m - i;
    const take = i === m - 1 ? remainingSlots : Math.max(1, Math.floor(remainingSlots / remainingLines));
    const slice = spokenGroup.slice(cursor, cursor + take);
    cursor += take;
    const lineText = stripTrailingPunct(lines[i]).text;
    const lineLen = measureLine(lineText, isEn);
    entries.push({
      text: lineText,
      start_s: slice[0].start_s,
      end_s: slice[slice.length - 1].end_s,
      refIds: slice.map((c) => c.id),
      lang: targetLang,
    });
    if (lineLen > maxLen) {
      overflowEntries.push({ charLen: lineLen, limit: maxLen, text: lineText });
    }
  }

  return { entries, overflowEntries, strippedCount };
}
