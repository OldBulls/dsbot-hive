// 公众号发布前自研格式与合规检查器（纯 Node.js 标准库，MIT，零第三方依赖，5 大检查组 12 条确定性规则）
import fs from 'node:fs';
import path from 'node:path';
import { loadLexicon, loadPlatformsConfig } from './rules-loader.mjs';
import { scanTerms } from '../rules/engine.mjs';
import { canonicalTextSha256 } from './wechat-source-registry.mjs';

export const WECHAT_RULE_CODES = Object.freeze([
  'WECHAT_DE_ZHIHU',
  'WECHAT_COVER_SPEC',
  'WECHAT_TITLE_DIGEST',
  'WECHAT_HTML_UNSAFE',
  'WECHAT_HTML_INLINE_STYLE',
  'WECHAT_DOUBLE_H1',
  'WECHAT_MD_RESIDUAL',
  'WECHAT_MOBILE_SHORT_PARA',
  'WECHAT_PARA_PUNCTUATION',
  'WECHAT_IMAGE_INTEGRITY',
  'WECHAT_NO_EXT_LINK',
  'WECHAT_INDUCE_AND_LIMITS',
]);

const MAX_COVER_BYTES = 10 * 1024 * 1024;
const RATIO_TOLERANCE = 0.018;

const DE_QA_FORUM_TERMS = [
  '知乎专栏',
  '知乎回答',
  '知乎',
  '盐选',
  'zhuanlan.zhihu.com',
  'zhihu.com',
  'zhimg.com',
  '谢邀',
  '泻药',
  '题主',
  '答主',
  '高赞回答',
  '在这个问题下',
  '点个赞同',
  '双击赞同',
];

// 在原文本上匹配，保留命中位置和上下文中的空格。
const DE_QA_MATCHERS = DE_QA_FORUM_TERMS.map((term) => ({
  term,
  pattern: new RegExp([...term].map((c) => c === '.' ? '\\.' : c).join('\\s*'), 'i'),
}));

const BUILTIN_INDUCE_AND_LIMIT_WORDS = [
  '转发朋友圈',
  '分享到群',
  '在看领',
  '星标领',
  '后台回复领',
  '扣1',
  '免费领',
  '全网第一',
  '国家级',
  '100%',
  '加微',
];

const PLACEHOLDER_RE = /\[(?:图片|配图)(?:\s*(\d+))?(?:\s*[：:][^\]]*)?\]/gi;
const P_BLOCK_PLACEHOLDER_RE = /<p\b[^>]*>\s*(\[(?:图片|配图)(?:\s*(\d+))?(?:\s*[：:][^\]]*)?\])\s*<\/p>/gi;
const LEGAL_END_PUNCT_RE = /[。！？…—”’）】》.!?)」』\]】]$/u;
const TONE_END_PUNCT_RE = /[！？…!?]$/u;
const INVISIBLE_CF_RE = /[\p{Cf}\u034f\uFE00-\uFE0F]/gu;

function stripInvisible(s) {
  return String(s || '').replace(INVISIBLE_CF_RE, '').normalize('NFKC').replace(INVISIBLE_CF_RE, '');
}

function isValidUnicodeCodePoint(code) {
  return Number.isInteger(code) && code >= 1 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff);
}

// HTML5 格式控制符、空白与组合符的具名引用（含别名），键统一小写。
// 保留空白的排版语义，仅在关键词匹配时忽略间隔。
const HTML_ENTITIES = new Map(Object.entries({
  dotdot: '\u20dc', downbreve: '\u0311', tripledot: '\u20db', tdot: '\u20db',
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
  zwnj: '\u200c', zwj: '\u200d', lrm: '\u200e', rlm: '\u200f', shy: '\u00ad',
  zerowidthspace: '\u200b', negativeverythinspace: '\u200b', negativethinspace: '\u200b',
  negativemediumspace: '\u200b', negativethickspace: '\u200b', nobreak: '\u2060',
  applyfunction: '\u2061', af: '\u2061', invisibletimes: '\u2062', it: '\u2062',
  invisiblecomma: '\u2063', ic: '\u2063', tab: '\t', newline: '\n',
  nbsp: '\u00a0', nonbreakingspace: '\u00a0', ensp: '\u2002', emsp: '\u2003',
  emsp13: '\u2004', emsp14: '\u2005', numsp: '\u2007', puncsp: '\u2008',
  thinsp: '\u2009', thinspace: '\u2009', hairsp: '\u200a', verythinspace: '\u200a',
  mediumspace: '\u205f', thickspace: '\u205f\u200a',
}));

function decodeHtmlEntitiesSafe(s) {
  const invalidEntities = [];
  // 只解一层，避免把正文中转义展示的实体示例二次解码。
  const text = String(s || '').replace(
    /&(?:#x([0-9a-f]+);?|#(\d+);?|(nbsp|shy);?|([a-z][a-z0-9]*);)/gi,
    (raw, hex, dec, legacy, named) => {
      if (named || legacy) return HTML_ENTITIES.get((named || legacy).toLowerCase()) ?? raw;
      const code = hex ? Number.parseInt(hex, 16) : Number.parseInt(dec, 10);
      if (!isValidUnicodeCodePoint(code)) {
        invalidEntities.push(raw);
        return '';
      }
      return String.fromCodePoint(code);
    }
  );
  return { text, invalidEntities };
}

function decodeHtmlEntities(s) {
  return decodeHtmlEntitiesSafe(s).text;
}

function extractBody(html) {
  const m = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  return m ? m[1] : html;
}

// 只剥离原始标签。先解码再剥标签会把转义展示的文字当作标记。
function bodyTextSource(html) {
  return String(html || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
}

// 三个字段只解码一层。保留分词边界供常规检查，紧凑文本用于识别拆词。
// 仅额外忽略四个具名组合符对应的三个码点，避免清除其他语言的音标。
function scanField(source) {
  const { text, invalidEntities } = decodeHtmlEntitiesSafe(source);
  const decoded = stripInvisible(text.replace(/[\u0311\u20db\u20dc]/gu, ''));
  const plain = decoded.replace(/\s+/gu, ' ').trim();
  return { decoded, plain, compact: plain.replace(/ /g, ''), invalidEntities };
}

function htmlToPlainText(html) {
  return scanField(bodyTextSource(html)).plain;
}

/**
 * 零依赖二进制头解析 PNG / JPEG / WebP / GIF 真实像素宽高与体积。
 */
export function probeImageDimensions(absPath) {
  if (!absPath || !fs.existsSync(absPath)) {
    return { ok: false, error: '文件不存在' };
  }
  const st = fs.statSync(absPath);
  if (!st.isFile() || st.size <= 0) {
    return { ok: false, error: '图片文件为空或非常规文件' };
  }
  const buf = fs.readFileSync(absPath);
  // PNG
  if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { ok: true, format: 'png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: st.size };
  }
  // GIF
  if (buf.length >= 10 && buf.subarray(0, 6).toString('ascii').startsWith('GIF8')) {
    return { ok: true, format: 'gif', width: buf.readUInt16LE(6), height: buf.readUInt16LE(8), bytes: st.size };
  }
  // WebP
  if (
    buf.length >= 30 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    const chunk = buf.subarray(12, 16).toString('ascii');
    if (chunk === 'VP8X' && buf.length >= 30) {
      const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
      const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
      return { ok: true, format: 'webp', width: w, height: h, bytes: st.size };
    }
    if (chunk === 'VP8 ' && buf.length >= 30) {
      const w = buf.readUInt16LE(26) & 0x3fff;
      const h = buf.readUInt16LE(28) & 0x3fff;
      return { ok: true, format: 'webp', width: w, height: h, bytes: st.size };
    }
    if (chunk === 'VP8L' && buf.length >= 25) {
      const bits = buf.readUInt32LE(21);
      const w = (bits & 0x3fff) + 1;
      const h = ((bits >> 14) & 0x3fff) + 1;
      return { ok: true, format: 'webp', width: w, height: h, bytes: st.size };
    }
  }
  // JPEG
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buf.length) {
      if (buf[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      while (offset < buf.length && buf[offset] === 0xff) offset += 1;
      if (offset >= buf.length) break;
      const marker = buf[offset];
      offset += 1;
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > buf.length) break;
      const segLen = buf.readUInt16BE(offset);
      if (segLen < 2 || offset + segLen > buf.length) break;
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (offset + 7 <= buf.length) {
          const height = buf.readUInt16BE(offset + 3);
          const width = buf.readUInt16BE(offset + 5);
          return { ok: true, format: 'jpeg', width, height, bytes: st.size };
        }
      }
      offset += segLen;
    }
  }
  return { ok: false, error: '无法识别为有效 PNG/JPEG/WebP/GIF 图片头' };
}

function htmlRichTextPlatformId() {
  const cfg = loadPlatformsConfig();
  const hit = (cfg.variants || []).find((v) => v?.features?.htmlRichText);
  return hit ? hit.id : '';
}

function extractAttrValues(html) {
  const out = [];
  const attrRe = /\b(?:href|src|alt|title|data-[a-z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  let m;
  while ((m = attrRe.exec(html)) !== null) {
    const val = m[1] !== undefined ? m[1] : m[2];
    if (val) out.push(scanField(val).plain);
  }
  return out;
}

function splitMarkdownParagraphs(md) {
  const normalized = String(md || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const withoutFences = normalized.replace(/```[\s\S]*?```/g, '');
  return withoutFences
    .split(/\n{2,}/)
    .map((block) =>
      stripInvisible(block)
        .replace(/^#{1,6}\s+.*$/gm, '')
        .replace(/^[-*+]\s+/gm, '')
        .replace(/^\d+\.\s+/gm, '')
        .replace(/^>\s?/gm, '')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((p) => p.length >= 12);
}

/**
 * 单篇公众号文章 5 大组 12 条确定性规则检查。
 */
export function checkWechatArticle({
  html = '',
  htmlPath = '',
  coverPath = '',
  slot = 'headline',
  title = '',
  digest = '',
  sourceMd = '',
  sourceMdPath = '',
  images = [],
  stage = 'pre-push',
  allowBodyH1 = false,
  allowMpInternalLink = false,
  lexicon = null,
  userDir = null,
} = {}) {
  const resolvedHtml = html || (htmlPath && fs.existsSync(htmlPath) ? fs.readFileSync(htmlPath, 'utf8') : '');
  const resolvedMd = sourceMd || (sourceMdPath && fs.existsSync(sourceMdPath) ? fs.readFileSync(sourceMdPath, 'utf8') : '');
  const normalizedSlot = slot === 'sub' ? 'sub' : 'headline';
  const normalizedStage = stage === 'final-html' ? 'final-html' : 'pre-push';

  const findings = [];
  const push = (group, code, severity, detail, extra = {}) => {
    findings.push({ group, code, severity, detail, ...extra });
  };

  const bodyHtml = extractBody(resolvedHtml);
  const titleField = scanField(title);
  const bodyField = scanField(bodyTextSource(bodyHtml));
  const fields = [
    ['标题', titleField],
    ['摘要', scanField(digest)],
    ['正文文本', bodyField],
  ];
  const plainBody = bodyField.plain;
  for (const [label, { invalidEntities }] of fields) {
    if (invalidEntities.length) {
      push('G3', 'WECHAT_HTML_UNSAFE', 'fail', `${label}包含非法或越界 HTML 数字实体：${invalidEntities.slice(0, 3).join('、')}`);
    }
  }
  if (!plainBody) {
    push('G3', 'WECHAT_HTML_UNSAFE', 'fail', '正文 HTML 为空或不含可见正文文本');
  }

  // ---------- G1: WECHAT_DE_ZHIHU ----------
  const g1Sources = [
    ...fields.map(([label, field]) => [label, field.plain]),
    ['Markdown 母稿', scanField(resolvedMd).plain],
    ...extractAttrValues(resolvedHtml).map((value) => ['标签属性', value]),
  ];
  for (const [label, corpus] of g1Sources) {
    if (!corpus) continue;
    for (const { term, pattern } of DE_QA_MATCHERS) {
      const idx = corpus.search(pattern);
      if (idx >= 0) {
        const snippet = corpus.slice(Math.max(0, idx - 10), Math.min(corpus.length, idx + term.length + 14));
        push('G1', 'WECHAT_DE_ZHIHU', 'fail', `${label}第 ${idx + 1} 字命中残留词「${term}」（上下文：${snippet}）`, {
          offset: idx,
          term,
          scope: label,
        });
        break;
      }
    }
  }

  // ---------- G2: WECHAT_COVER_SPEC ----------
  if (!coverPath) {
    push('G2', 'WECHAT_COVER_SPEC', 'fail', '缺少封面图路径');
  } else {
    const info = probeImageDimensions(coverPath);
    if (!info.ok) {
      push('G2', 'WECHAT_COVER_SPEC', 'fail', `封面图无法读取：${info.error}`);
    } else if (info.bytes > MAX_COVER_BYTES) {
      push('G2', 'WECHAT_COVER_SPEC', 'fail', `封面图体积 ${(info.bytes / (1024 * 1024)).toFixed(2)} MB 超过 10 MB 上限`);
    } else {
      const ratio = info.width / info.height;
      if (normalizedSlot === 'headline') {
        const ratioErr = Math.abs(ratio - 2.35) / 2.35;
        if (ratioErr > RATIO_TOLERANCE || info.width < 900 || info.height < 383) {
          push(
            'G2',
            'WECHAT_COVER_SPEC',
            'fail',
            `首条封面须满足 2.35:1（±1.8%）且 ≥900×383，当前为 ${info.width}×${info.height}（比例 ${ratio.toFixed(3)}）`
          );
        }
      } else {
        const ratioErr = Math.abs(ratio - 1.0) / 1.0;
        if (ratioErr > RATIO_TOLERANCE || info.width < 500 || info.height < 500) {
          push(
            'G2',
            'WECHAT_COVER_SPEC',
            'fail',
            `次条封面须满足 1:1（±1.8%）且 ≥500×500，当前为 ${info.width}×${info.height}（比例 ${ratio.toFixed(3)}）`
          );
        }
      }
    }
  }

  // ---------- G2: WECHAT_TITLE_DIGEST ----------
  // G2 按实际提交的卡片文字计数和回显，独立于关键词扫描。
  const cleanTitle = stripInvisible(title).trim();
  const titleLen = [...cleanTitle].length;
  if (!titleLen || !titleField.plain) {
    push('G2', 'WECHAT_TITLE_DIGEST', 'fail', '文章标题不能为空');
  } else if (titleLen > 64) {
    push('G2', 'WECHAT_TITLE_DIGEST', 'fail', `文章标题 ${titleLen} 字超过 64 字上限`);
  }
  const cleanDigest = stripInvisible(digest).trim();
  const digestLen = [...cleanDigest].length;
  if (digestLen > 120) {
    push('G2', 'WECHAT_TITLE_DIGEST', 'fail', `摘要 ${digestLen} 字超过 120 字上限`);
  } else if (digestLen >= 55) {
    push('G2', 'WECHAT_TITLE_DIGEST', 'warn', `摘要共 ${digestLen} 字，建议控制在 54 字以内避免手机卡片截断`);
  }

  // ---------- G3: WECHAT_HTML_UNSAFE ----------
  const unsafeHits = [];
  if (/<script\b/i.test(resolvedHtml)) unsafeHits.push('<script>');
  if (/<iframe\b/i.test(resolvedHtml)) unsafeHits.push('<iframe>');
  if (/<form\b/i.test(resolvedHtml)) unsafeHits.push('<form>');
  if (/<object\b/i.test(resolvedHtml)) unsafeHits.push('<object>');
  if (/<embed\b/i.test(resolvedHtml)) unsafeHits.push('<embed>');
  if (/<svg\b[^>]*\b(?:xlink:href|href|src|onload|onerror)\s*=/i.test(resolvedHtml)) unsafeHits.push('<svg> 外联或事件属性');
  if (/\son[a-z]{2,20}\s*=/i.test(resolvedHtml)) unsafeHits.push('内联事件属性 on*=');
  if (/javascript\s*:/i.test(resolvedHtml)) unsafeHits.push('javascript: 协议');
  if (unsafeHits.length) {
    push('G3', 'WECHAT_HTML_UNSAFE', 'fail', `HTML 包含不安全标签或脚本属性：${unsafeHits.join('、')}`);
  }

  // ---------- G3: WECHAT_HTML_INLINE_STYLE ----------
  if (/<style\b/i.test(resolvedHtml)) {
    push('G3', 'WECHAT_HTML_INLINE_STYLE', 'fail', 'HTML 包含 <style> 标签，公众号后台粘贴会剥离外部/头部样式，必须改为全行内 style');
  }
  if (/<link\b[^>]*rel\s*=\s*["']?stylesheet/i.test(resolvedHtml)) {
    push('G3', 'WECHAT_HTML_INLINE_STYLE', 'fail', 'HTML 包含外链样式表 <link rel="stylesheet">，必须改为全行内 style');
  }
  if (/position\s*:\s*fixed/i.test(resolvedHtml)) {
    push('G3', 'WECHAT_HTML_INLINE_STYLE', 'fail', 'HTML 含 position:fixed 定位样式，公众号不支持');
  }
  const blockRe = /<(p|h2|h3|blockquote|ul|ol|li|pre)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  let blockIdx = 0;
  let missingStyleBlocks = [];
  let classWithStyleCount = 0;
  let bm;
  while ((bm = blockRe.exec(bodyHtml)) !== null) {
    const tag = bm[1].toLowerCase();
    const attrs = bm[2] || '';
    const innerText = htmlToPlainText(bm[3]);
    const hasImg = /<img\b/i.test(bm[3]);
    if (!innerText && !hasImg) continue;
    blockIdx += 1;
    const styleMatch = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
    const styleVal = styleMatch ? (styleMatch[1] ?? styleMatch[2] ?? '').trim() : '';
    if (!styleVal) {
      missingStyleBlocks.push(`第 ${blockIdx} 块 <${tag}>「${innerText.slice(0, 20)}」`);
    } else if (/\bclass\s*=\s*(?:"[^"]+"|'[^']+')/i.test(attrs)) {
      classWithStyleCount += 1;
    }
  }
  if (missingStyleBlocks.length) {
    push(
      'G3',
      'WECHAT_HTML_INLINE_STYLE',
      'fail',
      `存在 ${missingStyleBlocks.length} 处可见块元素缺少行内 style 属性：${missingStyleBlocks.slice(0, 4).join('；')}`
    );
  }
  if (classWithStyleCount > 0) {
    push('G3', 'WECHAT_HTML_INLINE_STYLE', 'warn', `有 ${classWithStyleCount} 处块元素残留 class 属性（已有行内 style，建议清理冗余 class）`);
  }

  // ---------- G3: WECHAT_DOUBLE_H1 ----------
  if (!allowBodyH1 && /<h1\b/i.test(bodyHtml)) {
    push('G3', 'WECHAT_DOUBLE_H1', 'fail', '正文包含 <h1> 标签，公众号已有独立标题栏会导致双标题（如确需保留请显式传 --allow-body-h1）');
  }

  // ---------- G3: WECHAT_MD_RESIDUAL ----------
  const bodyNoCode = bodyHtml
    .replace(/<pre\b[^>]*>[\s\S]*?<\/pre>/gi, '\n')
    .replace(/<code\b[^>]*>[\s\S]*?<\/code>/gi, ' ');
  const textLines = scanField(
    bodyNoCode
      .replace(/<\/(?:p|div|h[1-6]|li|blockquote|br|section|article|tr)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  ).decoded.split(/\n/);
  const mdHits = [];
  for (const rawLine of textLines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^#{1,6}\s+\S/.test(line)) mdHits.push(`标题语法「${line.slice(0, 20)}」`);
    if (/\*\*[^*\n]+\*\*/.test(line)) mdHits.push(`加粗语法「${line.match(/\*\*[^*\n]+\*\*/)[0].slice(0, 20)}」`);
    if (/!\[[^\]]*\]\([^)]+\)/.test(line)) mdHits.push('裸图片语法 ![](...)');
    if (/(?<!\!)\[[^\]]+\]\(https?:\/\/[^)]+\)/.test(line)) mdHits.push('裸链接语法 [text](url)');
    if (/```/.test(line)) mdHits.push('代码围栏 ```');
  }
  if (mdHits.length) {
    push('G3', 'WECHAT_MD_RESIDUAL', 'fail', `正文残留未转换的 Markdown 语法：${[...new Set(mdHits)].slice(0, 4).join('、')}`);
  }

  // ---------- G4: WECHAT_MOBILE_SHORT_PARA & WECHAT_PARA_PUNCTUATION ----------
  const bodyWithoutPreFig = bodyHtml
    .replace(/<pre\b[^>]*>[\s\S]*?<\/pre>/gi, '<div data-sep="1"></div>')
    .replace(/<figcaption\b[^>]*>[\s\S]*?<\/figcaption>/gi, '');
  const seqRe = /<(p|h2|h3|h4|ul|ol|blockquote|figure|img|hr)\b([^>]*)>([\s\S]*?)<\/\1>|<(img|hr)\b[^>]*\/?>/gi;
  const paraLengths = [];
  const hugeParas = [];
  const midLongParas = [];
  const missingPunctParas = [];
  const htmlParaTexts = [];
  let consecutivePlainP = 0;
  let maxConsecutivePlainP = 0;
  let sm;
  while ((sm = seqRe.exec(bodyWithoutPreFig)) !== null) {
    const tag = (sm[1] || sm[4] || '').toLowerCase();
    if (tag !== 'p') {
      consecutivePlainP = 0;
      continue;
    }
    const inner = sm[3] || '';
    if (/<img\b/i.test(inner)) {
      consecutivePlainP = 0;
      continue;
    }
    const txt = htmlToPlainText(inner);
    if (!txt) continue;
    // 跳过图片占位段落
    if (/^\[(?:图片|配图)[^\]]*\]$/.test(txt)) {
      consecutivePlainP = 0;
      continue;
    }
    consecutivePlainP += 1;
    if (consecutivePlainP > maxConsecutivePlainP) maxConsecutivePlainP = consecutivePlainP;
    const charLen = [...txt].length;
    paraLengths.push(charLen);
    htmlParaTexts.push(txt);
    if (charLen > 220) {
      hugeParas.push(`${charLen}字「${txt.slice(0, 18)}…」`);
    } else if (charLen > 140) {
      midLongParas.push(`${charLen}字「${txt.slice(0, 18)}…」`);
    }
    // 句末标点保真（长度 >= 15 且非列表引导冒号句）
    if (charLen >= 15 && !/[：:]$/.test(txt) && !LEGAL_END_PUNCT_RE.test(txt)) {
      missingPunctParas.push(`「${txt.slice(-16)}」`);
    }
  }
  const avgParaLen = paraLengths.length
    ? Math.round(paraLengths.reduce((a, b) => a + b, 0) / paraLengths.length)
    : 0;

  if (hugeParas.length) {
    push('G4', 'WECHAT_MOBILE_SHORT_PARA', 'fail', `存在 ${hugeParas.length} 处超 220 字巨段（手机端严重压屏）：${hugeParas.slice(0, 3).join('；')}`);
  } else {
    if (midLongParas.length) {
      push('G4', 'WECHAT_MOBILE_SHORT_PARA', 'warn', `存在 ${midLongParas.length} 处 141–220 字偏长段落，建议拆分为短段：${midLongParas.slice(0, 3).join('；')}`);
    }
    if (avgParaLen > 110) {
      push('G4', 'WECHAT_MOBILE_SHORT_PARA', 'warn', `全文平均段长 ${avgParaLen} 字超过 110 字手机舒适线`);
    }
    if (maxConsecutivePlainP > 6) {
      push('G4', 'WECHAT_MOBILE_SHORT_PARA', 'warn', `存在连续 ${maxConsecutivePlainP} 段纯文字无小标题/列表/配图分隔，建议增加视觉节奏`);
    }
  }

  if (missingPunctParas.length >= 2) {
    push('G4', 'WECHAT_PARA_PUNCTUATION', 'fail', `存在 ${missingPunctParas.length} 处正文长段缺失段末语气标点：${missingPunctParas.slice(0, 3).join('、')}`);
  } else if (missingPunctParas.length === 1) {
    push('G4', 'WECHAT_PARA_PUNCTUATION', 'warn', `有 1 处正文长段缺失段末标点：${missingPunctParas[0]}`);
  }

  if (resolvedMd) {
    const mdToneParas = splitMarkdownParagraphs(resolvedMd).filter((p) => TONE_END_PUNCT_RE.test(p));
    for (const mdP of mdToneParas) {
      const stem = mdP.slice(0, -1).trim();
      if (stem.length < 8) continue;
      const anchor = stem.slice(0, Math.min(stem.length, 16));
      const matchedHtmlP = htmlParaTexts.find((hp) => hp.includes(anchor));
      if (matchedHtmlP) {
        const mdTail = mdP.slice(-1);
        const htmlTail = matchedHtmlP.slice(-1);
        const sameTone =
          mdTail === htmlTail ||
          (mdTail === '?' && htmlTail === '？') ||
          (mdTail === '？' && htmlTail === '?') ||
          (mdTail === '!' && htmlTail === '！') ||
          (mdTail === '！' && htmlTail === '!');
        if (!sameTone) {
          push(
            'G4',
            'WECHAT_PARA_PUNCTUATION',
            'fail',
            `段末语气标点相对 Markdown 母稿被篡改或丢失：母稿以「${mdTail}」结尾，HTML 为「${matchedHtmlP.slice(-14)}」`
          );
          break;
        }
      }
    }
  }

  // ---------- G5: WECHAT_IMAGE_INTEGRITY ----------
  const imgTagRe = /<img\b([^>]*)>/gi;
  let im;
  while ((im = imgTagRe.exec(bodyHtml)) !== null) {
    const attrs = im[1] || '';
    const srcM = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
    const src = (srcM ? (srcM[1] ?? srcM[2] ?? '') : '').trim();
    if (!src || src === '#') {
      push('G5', 'WECHAT_IMAGE_INTEGRITY', 'fail', '存在空的 <img> src 或 src="#" 残缺图片标签');
      continue;
    }
    if (/^file:/i.test(src)) {
      push('G5', 'WECHAT_IMAGE_INTEGRITY', 'fail', '正文图片包含本机 file:// 协议路径，公众号无法读取');
      continue;
    }
    if (/^data:image\//i.test(src)) {
      continue;
    }
    if (/^https?:\/\//i.test(src)) {
      let host = '';
      try {
        host = new URL(src).hostname.toLowerCase();
      } catch {
        host = '';
      }
      if (host !== 'mmbiz.qpic.cn' && !host.endsWith('.qpic.cn')) {
        push('G5', 'WECHAT_IMAGE_INTEGRITY', 'fail', `正文图片使用非微信素材域外链（${host || '非法地址'}），可能防盗链裂图`);
      }
      continue;
    }
    // 本地路径
    const resolvedLocal = htmlPath ? path.resolve(path.dirname(htmlPath), src) : path.resolve(src);
    const dim = probeImageDimensions(resolvedLocal);
    if (!dim.ok) {
      push('G5', 'WECHAT_IMAGE_INTEGRITY', 'fail', `本地图片不可用（${src}）：${dim.error}`);
    }
  }

  const placeholders = [];
  const pBlockRe = new RegExp(P_BLOCK_PLACEHOLDER_RE.source, 'gi');
  let pm;
  while ((pm = pBlockRe.exec(bodyHtml)) !== null) {
    placeholders.push({ raw: pm[1], num: pm[2] ? Number(pm[2]) : null });
  }
  const bodyWithoutPPlaceholders = bodyHtml.replace(new RegExp(P_BLOCK_PLACEHOLDER_RE.source, 'gi'), '');
  const strayPlaceholders = [];
  const strayRe = new RegExp(PLACEHOLDER_RE.source, 'gi');
  let strayMatch;
  while ((strayMatch = strayRe.exec(bodyWithoutPPlaceholders)) !== null) {
    strayPlaceholders.push(strayMatch[0]);
  }
  const imgList = Array.isArray(images) ? images.filter(Boolean) : [];
  if (normalizedStage === 'final-html') {
    const allRemaining = [...placeholders.map((x) => x.raw), ...strayPlaceholders];
    if (allRemaining.length > 0) {
      push('G5', 'WECHAT_IMAGE_INTEGRITY', 'fail', `终态草稿 HTML 仍有 ${allRemaining.length} 处未替换图片占位符：${allRemaining.slice(0, 3).join('、')}`);
    }
  } else {
    if (strayPlaceholders.length > 0) {
      push(
        'G5',
        'WECHAT_IMAGE_INTEGRITY',
        'fail',
        `检测到非独立 <p> 段落容器内的图片占位符（${strayPlaceholders.slice(0, 3).join('、')}），运行时无法替换，请改为独立 <p>[图片N：...]</p>`
      );
    }
    if (placeholders.length !== imgList.length) {
      push(
        'G5',
        'WECHAT_IMAGE_INTEGRITY',
        'fail',
        `预推送阶段可替换 <p> 图片占位符数（${placeholders.length}）与传入配图数（${imgList.length}）不一致，必须 1:1 匹配`
      );
    }
    for (let i = 0; i < imgList.length; i += 1) {
      const dim = probeImageDimensions(imgList[i]);
      if (!dim.ok) {
        push('G5', 'WECHAT_IMAGE_INTEGRITY', 'fail', `第 ${i + 1} 张传入配图不可用（${path.basename(imgList[i])}）：${dim.error}`);
      }
    }
    const numbered = placeholders.map((p) => p.num).filter((n) => Number.isInteger(n));
    if (numbered.length === placeholders.length && numbered.length > 0) {
      for (let i = 0; i < numbered.length; i += 1) {
        if (numbered[i] !== i + 1) {
          push('G5', 'WECHAT_IMAGE_INTEGRITY', 'fail', `图片占位符编号不连续或错位：期望第 ${i + 1} 处为 ${i + 1}，实际为 ${numbered[i]}`);
          break;
        }
      }
    }
  }

  // ---------- G5: WECHAT_NO_EXT_LINK ----------
  const isAllowedLink = (rawUrl) => {
    if (!allowMpInternalLink) return false;
    try {
      const host = new URL(rawUrl).hostname.toLowerCase();
      return host === 'mp.weixin.qq.com';
    } catch {
      return false;
    }
  };
  const aOpenRe = /<a\b([^>]*)>/gi;
  const hrefAttrRe = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i;
  let am;
  while ((am = aOpenRe.exec(bodyHtml)) !== null) {
    const attrs = am[1] || '';
    const hm = hrefAttrRe.exec(attrs);
    if (!hm) {
      if (/\bhref\b/i.test(attrs)) {
        push('G5', 'WECHAT_NO_EXT_LINK', 'fail', '正文检测到无法解析的 <a> 超链接属性');
        break;
      }
      continue;
    }
    const href = stripInvisible(decodeHtmlEntities(hm[1] ?? hm[2] ?? hm[3] ?? '')).trim();
    if (!href || href.startsWith('#')) continue;
    if (!isAllowedLink(href)) {
      push('G5', 'WECHAT_NO_EXT_LINK', 'fail', '正文禁止携带外部超链接（<a href="...">）');
      break;
    }
  }
  const bareUrlRe = /https?:\/\/[^\s"'<>）)]+/gi;
  let um;
  while ((um = bareUrlRe.exec(plainBody)) !== null) {
    const rawUrl = um[0];
    if (!isAllowedLink(rawUrl)) {
      let host = '无效地址';
      try {
        host = new URL(rawUrl).hostname;
      } catch {
        // ignore
      }
      push('G5', 'WECHAT_NO_EXT_LINK', 'fail', `正文可见文本含非允许外部网址（${host}）`);
      break;
    }
  }

  // ---------- G5: WECHAT_INDUCE_AND_LIMITS ----------
  const lex = lexicon || loadLexicon({ userDir });
  const platId = htmlRichTextPlatformId();
  // 按字段保留边界。词典也检查紧凑写法，同时保留带空格的词条和原有语境。
  const combinedForScan = fields.map(([, field]) => field.plain).join('\n');
  const normalizedCombined = fields.map(([, field]) => field.compact).join('\n');
  const reported = new Set();
  for (const corpus of new Set([combinedForScan, normalizedCombined])) {
    const termResults = scanTerms(corpus, platId, lex, {
      induceRedlineCheck: true,
      platformForbiddenCheck: true,
    });
    for (const tr of termResults) {
      if (tr.status !== 'fail' && tr.status !== 'warn') continue;
      const key = tr.item + '/' + tr.status;
      if (reported.has(key)) continue;
      reported.add(key);
      push('G5', 'WECHAT_INDUCE_AND_LIMITS', tr.status, `${tr.item}：${tr.detail}`);
    }
  }
  const alreadyHasFail = findings.some((f) => f.code === 'WECHAT_INDUCE_AND_LIMITS' && f.severity === 'fail');
  if (!alreadyHasFail) {
    for (const kw of BUILTIN_INDUCE_AND_LIMIT_WORDS) {
      if (normalizedCombined.includes(kw)) {
        push('G5', 'WECHAT_INDUCE_AND_LIMITS', 'fail', `命中公众号红线词（利诱/极限词/导流）：「${kw}」`);
        break;
      }
    }
  }

  const failures = findings.filter((f) => f.severity === 'fail');
  const warnings = findings.filter((f) => f.severity === 'warn');
  return {
    ok: failures.length === 0,
    slot: normalizedSlot,
    slot_label: normalizedSlot === 'headline' ? '首条头条' : '次条图文',
    stage: normalizedStage,
    title: cleanTitle,
    html_sha256: canonicalTextSha256(resolvedHtml),
    markdown_sha256: resolvedMd ? canonicalTextSha256(resolvedMd) : null,
    stats: {
      title_chars: titleLen,
      digest_chars: digestLen,
      paragraphs: paraLengths.length,
      avg_para_chars: avgParaLen,
      max_para_chars: paraLengths.length ? Math.max(...paraLengths) : 0,
      placeholders: placeholders.length,
      images_passed: imgList.length,
    },
    fail_count: failures.length,
    warn_count: warnings.length,
    findings,
    failures,
    warnings,
  };
}

export function checkWechatMulti(items, opts = {}) {
  if (!Array.isArray(items) || items.length === 0) {
    return {
      ok: false,
      article_count: 0,
      fail_count: 1,
      warn_count: 0,
      articles: [],
      error: '多图文清单必须为非空数组',
    };
  }
  const articles = items.map((item, idx) =>
    checkWechatArticle({
      ...opts,
      html: item.htmlContent || '',
      htmlPath: item.html || '',
      coverPath: item.cover || '',
      slot: item.slot || (idx === 0 ? 'headline' : 'sub'),
      title: item.title || '',
      digest: item.digest || '',
      sourceMd: item.sourceMdContent || '',
      sourceMdPath: item.source_md || '',
      images: Array.isArray(item.images) ? item.images : [],
    })
  );
  const failCount = articles.reduce((s, a) => s + a.fail_count, 0);
  const warnCount = articles.reduce((s, a) => s + a.warn_count, 0);
  return {
    ok: failCount === 0,
    article_count: articles.length,
    fail_count: failCount,
    warn_count: warnCount,
    articles,
  };
}
