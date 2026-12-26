import { ocrImage } from '../adapters/media/image-ocr.mjs';
import { validateStoredAssetRel } from '../lib/paths.mjs';
import fs from 'node:fs';
import { chapterBlock } from '../lib/native-chapters.mjs';
import path from 'node:path';
import { probeImageSize, probeVideoStream, scanMp4Faststart } from '../lib/media-probe.mjs';
import { inspectWechatPlaceholders } from '../lib/wechat-images.mjs';
import {
  chaptersKeyOf,
  chaptersSpecOf,
  loadLexicon,
  loadPlatformSpecs,
  schemaMeta,
  variantMetaOf,
  videoPlatforms,
} from '../lib/rules-loader.mjs';

function isValidUnicodeCodePoint(code) {
  return Number.isInteger(code) && code >= 1 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff);
}

// HTML5 格式控制符、空白与组合符的具名引用（含别名），键统一小写。
// 保留空白的排版语义，仅在关键词匹配时忽略间隔。
const HTML_ENTITIES = new Map(Object.entries({
  dotdot: '\u20dc', downbreve: '\u0311', tripledot: '\u20db', tdot: '\u20db',
  copy: '©', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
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

export function decodeHtmlEntitiesSafe(s) {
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

// 只清理格式符、默认不可见码点与公众号已识别的三种组合符，保留其他语言的音标。
export function normalizeVisibleText(input) {
  return String(input || '').normalize('NFKC')
    .replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}\u0311\u20db\u20dc]/gu, '');
}

function decodeField(input) {
  return normalizeVisibleText(decodeHtmlEntitiesSafe(input).text);
}

// 只剥离原始标签。先解码再剥标签会把转义展示的文字当作标记。
export function bodyTextSource(html) {
  return String(html || '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
}

export function stripHtmlToVisibleText(html) {
  return decodeField(bodyTextSource(html)).replace(/\s+/gu, ' ').trim();
}

export function stripDraftEditorialNotes(md) {
  if (!md) return '';
  let text = String(md).replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');

  const bodyMatch = text.match(/^##\s+(?:正文|回答正文|完整正文|口播正文|文章正文|笔记正文|口播逐字稿|发布正文|完整口播|视频简介)/m);
  if (bodyMatch && bodyMatch.index != null) {
    text = text.slice(bodyMatch.index);
  }

  const sections = text.split(/(?=^##\s+)/m);
  const internalHeadingRe = /^##\s+.*(?:过审|合规|自检|排雷|检查清单|风险|制作|拍摄|剪辑|配图规划|(?:封面|视觉(?:封面|分镜|配图|设计|制作)?|配图|分镜)\s*Brief|内部|备注|复盘|技能链|创作说明|参数)/i;
  const keptSections = sections.filter((sec) => !internalHeadingRe.test(sec.trim()));
  text = keptSections.join('\n');

  const internalLineRe = /^(?:>\s*-\s*\*\*|>\s*\*\*|-\s*\*\*|-\s*\[[ xX]\]|\*\(内部)/;
  const headingNoteRe = /^#{1,4}\s+.*(?:严禁|零微信号|零报价|已移除|过审|自检|排雷|整改)/;
  return text
    .split(/\r?\n/)
    .filter((line) => {
      const t = line.trim();
      return !internalLineRe.test(t) && !headingNoteRe.test(t);
    })
    .join('\n')
    .trim();
}

function measurePlatformTitleLen(platform, title) {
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

function ratioDeviates(w, h, targetNum, targetDen, tol) {
  if (!w || !h) return true;
  const actual = w / h;
  const target = targetNum / targetDen;
  return Math.abs(actual - target) / target > tol;
}

function checkCoverSpec(platform, size, specs) {
  const spec = specs.cover?.[platform];
  if (!spec) return { status: 'pass', detail: '无封面比例限制' };
  if (!size) return { status: 'fail', detail: '无法识别封面图片格式或尺寸' };
  const ratios = [spec.ratio, ...(spec.legacyRatios || [])];
  const matched = ratios.find(([n, d]) =>
    !ratioDeviates(size.width, size.height, n, d, specs.ratioTolerance ?? 0.015));
  const [rn, rd] = matched || spec.ratio;
  const shortSide = Math.min(size.width, size.height);
  if (!matched) {
    return {
      status: 'fail',
      detail: `${size.width}×${size.height}，偏离目标比例 ${ratios.map(r => r.join(':')).join(' 或 ')}`,
    };
  }
  if (spec.minShort && shortSide < spec.minShort) {
    return { status: 'fail', detail: `${size.width}×${size.height}，短边 < ${spec.minShort}` };
  }
  if (spec.minWidth && (size.width < spec.minWidth || size.height < spec.minHeight)) {
    return {
      status: 'fail',
      detail: `${size.width}×${size.height}，小于最小尺寸 ${spec.minWidth}×${spec.minHeight}`,
    };
  }
  return { status: 'pass', detail: `${size.width}×${size.height}，符合 ${rn}:${rd}` };
}

function alternatives(words) {
  return [...new Set(words.filter(Boolean))].sort((a,b) => b.length - a.length)
    .map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') || '(?!)';
}

export function checkPriceRedline(text, lex = loadLexicon()) {
  const terms = lex.price_words ?? loadLexicon().price_words;
  const price = new RegExp(alternatives(terms) + '|[¥￥]\\s*\\d', 'gi');
  const brand = new RegExp(alternatives(lex.brand_words || []), 'gi');
  let previous;
  const combined = new RegExp('(' + brand.source + ')|' + price.source, 'gi');
  for (const m of text.matchAll(combined)) {
    if (previous && !!previous[1] !== !!m[1] && m.index - previous.index - previous[0].length <= 30) {
      const hit = m[1] ? previous[0] : m[0];
      return {status:'fail', detail:'命中己方品牌词+价格词：「' + hit + '」'};
    }
    previous = m;
  }
  return {status:'pass', detail:price.test(text) || /\d+(?:\.\d+)?\s*(?:元|块)/.test(text)
    ? '含行业反差数字，未命中己方报价组合' : '无价格词命中'};
}

const CONTACT_CLAUSE_BREAK_RE = /[，,。；;！？!?\n\r|｜（）()【】[\]]|(?:但是|不过|而是|改为|换成|只需|直接|可以|但)/g;
const CONTACT_IMMEDIATE_NEG_RE = /(?:无|零|免|不带|不含|不放|勿放|禁放|严禁|禁止|没有|不要|不能|不得|不可|切勿|避免|去除|删除|去掉|杜绝)\s*$/;
const CONTACT_CLAUSE_NEG_RE = /(严禁|禁止|不要|不能|不得|不可|切勿|请勿|勿在|勿放|勿留|不许|不准|不放|不带|不含|不留|没有|避免|去除|删除|去掉|杜绝|禁用)/g;
const CONTACT_STRONG_PROHIBIT_RE = /^(?:严禁|禁止|切勿|请勿|杜绝|禁用|不许|不准)$/;
const CONTACT_POSITIVE_ACTION_RE = /(?:扫码|扫一扫|扫|识别|领取|点击|联系|咨询|进群|错过|犹豫)/;
const CONTACT_PRESENTATION_HINT_RE = /(?:出现|放|带|含|留|贴|画|加|写|印|露|展示|显示|植入|引导|使用|夹带|附带|任何|相关|一切|有)/;
const CONTACT_LOCATION_ONLY_RE = /^(?:在|于|从|把)?[\u4e00-\u9fa5A-Za-z0-9_、\s]{0,12}$/;

function isNegatedContactMention(text, matchStart, prevMatchEnd) {
  const windowStart = Math.max(prevMatchEnd, matchStart - 24);
  let clause = text.slice(windowStart, matchStart);

  // 截断到最后一个分句标点或转折/导流切换词之后，防止跨句/转折误豁免
  let lastBreakEnd = 0;
  CONTACT_CLAUSE_BREAK_RE.lastIndex = 0;
  let bm;
  while ((bm = CONTACT_CLAUSE_BREAK_RE.exec(clause)) !== null) {
    lastBreakEnd = bm.index + bm[0].length;
  }
  clause = clause.slice(lastBreakEnd);
  if (!clause.trim()) return false;

  // 1) 紧邻否定词（如 无二维码 / 零二维码 / 严禁加我微 / 免二维码）
  if (CONTACT_IMMEDIATE_NEG_RE.test(clause)) {
    return true;
  }

  // 2) 同一短句内的多字否定指令（如「禁止在封面出现二维码」「画面里不要出现二维码」）
  CONTACT_CLAUSE_NEG_RE.lastIndex = 0;
  let lastNeg = null;
  let nm;
  while ((nm = CONTACT_CLAUSE_NEG_RE.exec(clause)) !== null) {
    lastNeg = { word: nm[1], end: nm.index + nm[0].length };
  }
  if (!lastNeg) return false;
  const between = clause.slice(lastNeg.end);
  if (between.length > 16) return false;
  if (CONTACT_POSITIVE_ACTION_RE.test(between)) return false;
  if (CONTACT_PRESENTATION_HINT_RE.test(between)) return true;
  if (CONTACT_STRONG_PROHIBIT_RE.test(lastNeg.word) && CONTACT_LOCATION_ONLY_RE.test(between)) return true;
  return false;
}

function contactWordHit(text, lex) {
  const contactRe = new RegExp(alternatives(lex.contact_words ?? loadLexicon().contact_words),'gi');
  let prevMatchEnd = 0;
  let cm;
  while ((cm = contactRe.exec(text)) !== null) {
    const negated = isNegatedContactMention(text, cm.index, prevMatchEnd);
    prevMatchEnd = cm.index + cm[0].length;
    if (negated) continue;
    return { status: 'fail', detail: `命中联系方式/导流红线：「${cm[0]}」` };
  }
  return null;
}

export function checkContactRedline(text, platform, lex = loadLexicon()) {
  if (!text) return { status: 'pass', detail: '无联系方式或外链' };
  const hit = contactWordHit(text, lex);
  if (hit) return hit;
  const allowedDomains = new Set(lex.allowed_url_domains?.[platform] || []);
  const urlRe = /https?:\/\/([^\s/)"'>]+)/gi;
  let um;
  while ((um = urlRe.exec(text)) !== null) {
    let host;
    try { host = new URL(um[0]).hostname.toLowerCase(); } catch { host = ''; }
    const ok = [...allowedDomains].some((d) => host === d || host.endsWith('.' + d));
    if (!ok) {
      return { status: 'fail', detail: `可见文本含非允许外链：「${host || "无效地址"}」` };
    }
  }
  return { status: 'pass', detail: '无联系方式或违规外链' };
}

export function checkInduceRedline(text, lex = loadLexicon()) {
  if (!text) return { status: 'pass', detail: '无诱导词' };
  for (const w of lex.induce_words || []) {
    if (text.includes(w)) {
      return { status: 'fail', detail: `命中诱导词：「${w}」` };
    }
  }
  return { status: 'pass', detail: '无诱导词' };
}

// 文本与图片共用同一套判定。报告只带词面或域名，不回显账号、凭据值和链接参数。
export function scanTerms(input, platform, lex = loadLexicon(), features = variantMetaOf(platform)?.features || {}) {
  return scanVisibleFields([decodeField(input)], platform, lex, features);
}

// 先逐字段处理间隔，避免标题尾字与正文首字拼成一个词。保留原分词供语境、网址与带空格词条检查。
export function scanVisibleFields(fields, platform, lex, features) {
  const plain = fields.join('\n');
  const compact = fields.map(s => s.replace(/\s+/gu, '')).join('\n');
  const results = scanNormalizedTerms(plain, platform, lex, features);
  if (compact === plain) return results;
  for (const hit of scanNormalizedTerms(compact, platform, lex, features, true)) {
    if (hit.status === 'pass') continue;
    const i = results.findIndex(r => r.item === hit.item);
    if (i < 0) results.push(hit);
    else if (results[i].status === 'pass') results[i] = hit;
  }
  return results;
}

// 公众号格式检查与通用检查在各自的字段入口已完成单次解码，此处只匹配词库。
function scanNormalizedTerms(text, platform, lex, features, compact = false) {
  // 有允许域名的平台按原分词判断网址，避免去空白后把正文拼到域名末尾。
  const contact = compact && lex.allowed_url_domains?.[platform]?.length
    ? contactWordHit(text, lex) : checkContactRedline(text, platform, lex);
  const results = [
    {item:'PRICE_REDLINE', ...checkPriceRedline(text,lex)},
    ...(contact ? [{item:'CONTACT_REDLINE', ...contact}] : []),
  ];
  if (features.induceRedlineCheck) results.push({item:'INDUCE_REDLINE', ...checkInduceRedline(text,lex)});
  function check(item, words, label, status = 'fail', hint = '') {
    const hits = [];
    for (const word of words || []) {
      const matcher = word === '第一' ? /第一(?!梯队|性原理|人称|视角|[步条个次篇期天轮阶段版页回眼时间线手批季层道项类点站晚周年秒帧])/g
        : new RegExp(alternatives([word]),'ig');
      for (const m of text.matchAll(matcher)) {
        if (item === 'PLATFORM_FORBIDDEN' && isNegatedContactMention(text, m.index, 0) &&
            (lex.contact_words || []).some(w => w.startsWith(word) && text.startsWith(w,m.index))) continue;
        hits.push({word, index:m.index});
        break;
      }
    }
    if (!hits.length) return;
    hits.sort((a,b)=>a.index-b.index || b.word.length-a.word.length);
    const detail = hits.filter((h,i) => !hits.slice(0,i).some(a=>a.index+a.word.length>=h.index+h.word.length))
      .map(h=>'「'+h.word+'」第'+(h.index+1)+'字').join('、');
    results.push({item,status,detail:label+'：'+detail+hint});
  }
  if (features.externalWordsCheck) {
    const code = features.externalWordsRuleCode || 'EXTERNAL_WORDS';
    check(code,lex.external_platform_words,'命中外部平台违禁词');
    if (!results.some(x=>x.item===code)) results.push({item:code,status:'pass',detail:'无外部平台违禁词'});
  }
  if (features.platformForbiddenCheck) {
    const seen = features.externalWordsCheck ? lex.external_platform_words || [] : [];
    check('PLATFORM_FORBIDDEN',(lex.platform_forbidden_words?.[platform] || []).filter(x=>!seen.includes(x)),'平台禁词');
  }
  check('REDIRECT_REDLINE',lex.redirect_words,'站外跳转指引');
  check('WEALTH_REDLINE',lex.wealth_words,'涉传或夸大收益');
  check('AD_REDLINE',lex.ad_red_words,'高危宣传用语');
  check('PRIVACY_REDLINE',[...(lex.privacy_words || []),...(lex.private_privacy_words || [])],'疑似隐私或凭据泄露');
  check('AD_WARNING',lex.ad_warn_words,'请复核宣传语境','warn');
  check('BRAND_WARNING',lex.brand_term_warn_words,'品牌口径需确认','warn',
    lex.brand_term_replacement ? '，建议写作 '+lex.brand_term_replacement : '');
  return results;
}

export function imagePaths(work) {
  const assets = Array.isArray(work.assets) ? work.assets : JSON.parse(work.assets_json || '[]');
  return [...new Set([work.cover_path,work.cover_portrait_path,...assets]
    .filter(p=>typeof p==='string' && /\.(?:png|jpe?g|webp)$/i.test(p)))];
}

async function checkImages(work,cfg,lex,features,ocrImageFn) {
  const files = imagePaths(work);
  const item = 'IMAGE_OCR_REDLINE';
  const results = [];
  for (const rel of files) {
    const filename = path.basename(rel);
    let result;
    try {
      if (!cfg?.asset_root || path.isAbsolute(rel) || rel.split(/[\\/]/).includes('..')) throw Error();
      const abs = path.resolve(cfg.asset_root,rel);
      if (Array.isArray(cfg.asset_dirs) && cfg.asset_dirs.length) validateStoredAssetRel(cfg,rel);
      if (fs.existsSync(abs) && !fs.realpathSync(abs).startsWith(fs.realpathSync(cfg.asset_root)+path.sep)) throw Error();
      result = await ocrImageFn(abs);
    } catch { result = null; }
    if (typeof result === 'string') result = {available:true,text:result};
    if (!result?.available || typeof result.text !== 'string') {
      results.push({item,status:'warn',detail:'当前环境未启用图片文字识别，请人工核对封面与配图（'+filename+'）'});
      continue;
    }
    const visible = result.text.replace(/(?<=[\p{Script=Han}])\s+(?=[\p{Script=Han}])/gu,'');
    for (const hit of scanTerms(visible,work.platform,lex,features)) {
      if (hit.status === 'pass') continue;
      const label = hit.status === 'fail' ? '图片文字识别命中违禁词' : '图片用语请人工核对';
      results.push({item,status:hit.status,detail:label+'（'+filename+'：'+hit.detail+'）'});
    }
  }
  if (!results.length && files.length) results.push({item,status:'pass',detail:files.length+' 张图片未命中禁词'});
  return results.sort((a,b)=>Number(b.status==='fail')-Number(a.status==='fail'));
}

export function lintSuggestedReply(replyText, platform = schemaMeta().defaultLintVariant || 'default') {
  const lex = loadLexicon();
  const checklist = [
    { item: 'PRICE_REDLINE', ...checkPriceRedline(replyText, lex) },
    { item: 'CONTACT_REDLINE', ...checkContactRedline(replyText, platform, lex) },
    { item: 'INDUCE_REDLINE', ...checkInduceRedline(replyText, lex) },
  ];
  const blocking = checklist.filter((c) => c.status === 'fail').map((c) => `${c.item}: ${c.detail}`);
  const ok = blocking.length === 0;
  return { ok, checklist, blocking_issues: blocking };
}

function readTextIfExists(assetRoot, relPath) {
  if (!assetRoot || !relPath) return '';
  const abs = path.join(assetRoot, relPath);
  if (!fs.existsSync(abs)) return '';
  try {
    return fs.readFileSync(abs, 'utf8');
  } catch {
    return '';
  }
}

export async function runComplianceCheck(work, cfg, { probeVideoFn = probeVideoStream, ocrImageFn = ocrImage } = {}) {
  const specs = loadPlatformSpecs();
  const lex = loadLexicon({ userDir: cfg?.user_dir ?? null });
  const assetRoot = cfg?.asset_root || '';
  const platform = work.platform;
  const vMeta = variantMetaOf(platform);
  const features = vMeta?.features || {};
  const checklist = [];

  const rawCopyText = readTextIfExists(assetRoot, work.copy_path);
  const copyText = stripDraftEditorialNotes(rawCopyText);
  const rawHtml = readTextIfExists(assetRoot, work.wechat_html_path);
  const visibleHtmlText = stripHtmlToVisibleText(rawHtml);

  const isRichHtml = Boolean(features.htmlRichText);
  const fields = [work.title, work.short_title, work.subtitle_text, work.desc_text]
    .filter(Boolean).map(decodeField);
  if ((!isRichHtml || !visibleHtmlText) && copyText) fields.push(decodeField(copyText));
  if (visibleHtmlText) fields.push(visibleHtmlText);

  // 1. ASSET_RESOLVED
  const unresolved = JSON.parse(work.assets_unresolved_json || '[]');
  if (unresolved.length > 0) {
    checklist.push({
      item: 'ASSET_RESOLVED',
      status: 'warn',
      detail: `无法解析素材：${unresolved.join(', ')}`,
    });
  } else {
    checklist.push({ item: 'ASSET_RESOLVED', status: 'pass', detail: '素材路径全部解析' });
  }

  // 2 & 3. COVER_PRESENT & COVER_RATIO
  if (features.requireCover !== false) {
    const coverAbs = assetRoot && work.cover_path ? path.join(assetRoot, work.cover_path) : null;
    if (!coverAbs || !fs.existsSync(coverAbs)) {
      checklist.push({ item: 'COVER_PRESENT', status: 'fail', detail: '缺少封面文件' });
    } else {
      checklist.push({ item: 'COVER_PRESENT', status: 'pass', detail: work.cover_path });
      const size = probeImageSize(coverAbs);
      checklist.push({ item: 'COVER_RATIO', ...checkCoverSpec(platform, size, specs) });
    }
  }

  // 4. Multi-card check (feature-driven)
  if (features.multiCardCheck) {
    const ruleCode = features.multiCardRuleCode || 'MULTI_CARDS';
    const assets = JSON.parse(work.assets_json || '[]');
    const cardPaths = [
      ...(work.cover_path ? [work.cover_path] : []),
      ...assets.filter((p) => /\.(png|jpe?g|webp)$/i.test(p) && p !== work.cover_path),
    ];
    if (cardPaths.length < 1 || cardPaths.length > 18) {
      checklist.push({
        item: ruleCode,
        status: 'fail',
        detail: `图文卡片数 ${cardPaths.length} 不在 1–18 范围内`,
      });
    } else {
      const bad = [];
      for (const cp of cardPaths) {
        const sz = assetRoot ? probeImageSize(path.join(assetRoot, cp)) : null;
        const r = checkCoverSpec(platform, sz, specs);
        if (r.status === 'fail') bad.push(`${path.basename(cp)}(${r.detail})`);
      }
      if (bad.length > 0) {
        checklist.push({ item: ruleCode, status: 'fail', detail: `卡片比例不符：${bad.join('; ')}` });
      } else {
        checklist.push({ item: ruleCode, status: 'pass', detail: `${cardPaths.length} 张卡片全满足比例要求` });
      }
    }
  }

  // 5. TITLE_LEN
  const tlSpec = specs.titleLen?.[platform];
  if (tlSpec) {
    const targetVal = tlSpec.field === 'short_title' ? work.short_title || work.title || '' : work.title || '';
    const len = measurePlatformTitleLen(platform, targetVal);
    if ((tlSpec.min && len < tlSpec.min) || (tlSpec.max && len > tlSpec.max)) {
      checklist.push({
        item: 'TITLE_LEN',
        status: 'fail',
        detail: `${tlSpec.field} 长度 ${len} 字超出范围`,
      });
    } else {
      checklist.push({ item: 'TITLE_LEN', status: 'pass', detail: `${len} 字` });
    }
  }

  checklist.push(...scanVisibleFields(fields,platform,lex,features));
  if (features.imageOcrCheck) checklist.push(...await checkImages(work,cfg,lex,features,ocrImageFn));

  // 10. Description 00:00 timestamp check (feature-driven)
  if (features.forbidDescZeroTimestamp) {
    const ruleCode = features.descTsRuleCode || 'DESC_ZERO_TS';
    const desc = (work.desc_text || '').trim();
    if (!desc) {
      checklist.push({ item: ruleCode, status: 'warn', detail: '未提供简介文本，无法校验' });
    } else if (desc.includes('00:00')) {
      checklist.push({ item: ruleCode, status: 'fail', detail: '简介严禁含 00:00 时间戳' });
    } else if (/\d{1,2}:\d{2}/.test(desc)) {
      checklist.push({ item: ruleCode, status: 'warn', detail: '简介含时间戳字样，请确认' });
    } else {
      checklist.push({ item: ruleCode, status: 'pass', detail: '简介无 00:00 时间戳' });
    }
  }

  // 11. Rich HTML image placeholder check (feature-driven)
  if (features.imgPlaceholderCheck) {
    const ruleCode = features.imgPlaceholderRuleCode || 'HTML_IMG_PLACEHOLDER';
    if (!rawHtml) {
      checklist.push({ item: ruleCode, status: 'warn', detail: '未提供图文 HTML 文件' });
    } else if (/(?:图片占位|配图占位|IMAGE_PLACEHOLDER|\{\{)/.test(rawHtml)) {
      checklist.push({ item: ruleCode, status: 'fail', detail: '图文 HTML 含图片占位文本' });
    } else {
      const ph = inspectWechatPlaceholders(rawHtml, work, cfg);
      if (ph.total > 0 && ph.unmatched.length > 0) {
        checklist.push({
          item: ruleCode,
          status: 'fail',
          detail: `图文 HTML 含 ${ph.unmatched.length} 处未匹配配图的图片占位（图 ${ph.unmatched.join('、')}）`,
        });
      } else if (ph.total > 0) {
        // 已推送到平台草稿（platform_ref 有值，如 appmsgid:…）时，配图已随草稿上传，
        // 本地 HTML 的占位文本只是改稿前留档，不应再报黄灯。
        const draftRef = String(work.platform_ref || '').trim();
        if (draftRef) {
          checklist.push({
            item: ruleCode,
            status: 'pass',
            detail: `草稿已推送（${draftRef}），${ph.total} 张配图已随草稿上传`,
          });
        } else {
          checklist.push({
            item: ruleCode,
            status: 'warn',
            detail: `HTML 含 ${ph.total} 处 [图片] 占位，已匹配本地配图并内联预览（进后台发稿前需替换上传正图）`,
          });
        }
      } else {
        const imgTagRe = /<img\b([^>]*)>/gi;
        let im;
        let badSrc = null;
        let warnSrc = null;
        while ((im = imgTagRe.exec(rawHtml)) !== null) {
          const attrs = im[1];
          const srcM = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
          const src = srcM ? (srcM[1] ?? srcM[2] ?? '').trim() : '';
          if (!src || src === '#') {
            badSrc = '存在 <img src=""> 或缺失 src';
            break;
          }
          if (!/^https?:\/\//i.test(src) && !/^data:/i.test(src)) {
            const localAbs = assetRoot ? path.resolve(assetRoot, src) : '';
            if (localAbs && fs.existsSync(localAbs)) {
              continue;
            }
            warnSrc = `非 http(s)/data 图片链接：${src.slice(0, 40)}`;
          }
        }
        if (badSrc) {
          checklist.push({ item: ruleCode, status: 'fail', detail: badSrc });
        } else if (warnSrc) {
          checklist.push({ item: ruleCode, status: 'warn', detail: warnSrc });
        } else {
          checklist.push({ item: ruleCode, status: 'pass', detail: '图文 HTML 图片完整无占位' });
        }
      }
    }
  }

  // 12, 13, 14. VIDEO_FASTSTART, VIDEO_SPEC, CHAPTERS
  if (videoPlatforms().has(platform)) {
    const vidAbs = assetRoot && work.video_path ? path.join(assetRoot, work.video_path) : null;
    let videoDuration = 0;
    if (!vidAbs || !fs.existsSync(vidAbs)) {
      checklist.push({ item: 'VIDEO_FASTSTART', status: 'fail', detail: '缺少视频文件' });
      checklist.push({ item: 'VIDEO_SPEC', status: 'fail', detail: '缺少视频文件' });
    } else {
      const { moovOffset, mdatOffset } = scanMp4Faststart(vidAbs);
      if (moovOffset === null) {
        checklist.push({
          item: 'VIDEO_FASTSTART',
          status: 'fail',
          detail: '未找到 moov（可能是分片 MP4）',
        });
      } else if (mdatOffset === null) {
        checklist.push({ item: 'VIDEO_FASTSTART', status: 'warn', detail: '未找到 mdat box' });
      } else if (moovOffset > mdatOffset) {
        checklist.push({
          item: 'VIDEO_FASTSTART',
          status: 'fail',
          detail: `moov(${moovOffset}) 在 mdat(${mdatOffset}) 之后，未启用 faststart`,
        });
      } else {
        checklist.push({
          item: 'VIDEO_FASTSTART',
          status: 'pass',
          detail: `moov(${moovOffset}) < mdat(${mdatOffset})`,
        });
      }

      const vinfo = await probeVideoFn(vidAbs, cfg?.ffprobe || cfg?.adapters?.mediaProbe?.ffprobe || '');
      if (!vinfo || vinfo.duration <= 0 || !vinfo.width || !vinfo.height) {
        checklist.push({ item: 'VIDEO_SPEC', status: 'fail', detail: '无法读取有效视频流（请检查视频文件或 ffprobe）' });
      } else {
        videoDuration = vinfo.duration;
        const vidSpec = specs.video?.[platform];
        if (vidSpec?.ratio) {
          const [rn, rd] = vidSpec.ratio;
          if (ratioDeviates(vinfo.width, vinfo.height, rn, rd, specs.ratioTolerance ?? 0.015)) {
            checklist.push({
              item: 'VIDEO_SPEC',
              status: 'fail',
              detail: `${vinfo.width}×${vinfo.height} 偏离 ${rn}:${rd}`,
            });
          } else {
            checklist.push({
              item: 'VIDEO_SPEC',
              status: 'pass',
              detail: `${vinfo.width}×${vinfo.height}, ${vinfo.duration.toFixed(1)}s`,
            });
          }
        } else {
          checklist.push({
            item: 'VIDEO_SPEC',
            status: 'pass',
            detail: `${vinfo.width}×${vinfo.height}, ${vinfo.duration.toFixed(1)}s`,
          });
        }
      }
    }

    // 14. CHAPTERS (§15.4 特性驱动完整规格，零平台字面量、零技术词报错)
    const chapSpec = chaptersSpecOf(platform) || { supported: true, minDurationSec: 60 };
    const minDurationSec = Number(chapSpec.minDurationSec ?? 60);
    const chapAbs = assetRoot && work.native_chapters_path ? path.join(assetRoot, work.native_chapters_path) : null;
    const hasChapFile = Boolean(chapAbs && fs.existsSync(chapAbs));
    const key = work.chapters_key || chaptersKeyOf(platform);

    let chapEntry = null;
    let chapParseErr = null;
    if (hasChapFile) {
      try {
        const chapJson = JSON.parse(fs.readFileSync(chapAbs, 'utf8'));
        chapEntry = chapterBlock(chapJson, platform, key, path.basename(chapAbs));
      } catch (e) {
        chapParseErr = e;
      }
    }

    const entryDuration = Number(chapEntry?.duration_seconds || 0);
    const durRef =
      videoDuration > 0 ? videoDuration : Number.isFinite(entryDuration) && entryDuration > 0 ? entryDuration : 0;

    if (chapSpec.supported === false) {
      checklist.push({
        item: 'CHAPTERS',
        status: 'pass',
        detail: chapSpec.exemptReason || '该平台没有章节入口，免检',
      });
    } else if (durRef > 0 && durRef < minDurationSec) {
      checklist.push({
        item: 'CHAPTERS',
        status: 'pass',
        detail: '视频不到 1 分钟，平台暂不支持章节，免检',
      });
    } else if (!hasChapFile) {
      checklist.push({
        item: 'CHAPTERS',
        status: 'warn',
        detail: '还没做视频章节。1 分钟以上的视频建议加，观众能直接跳到想看的部分',
      });
    } else if (chapParseErr) {
      checklist.push({
        item: 'CHAPTERS',
        status: 'fail',
        detail: `章节文件格式不对，读不出来：${chapParseErr.message}`,
      });
    } else if (!chapEntry || !Array.isArray(chapEntry.chapters) || chapEntry.chapters.length === 0) {
      checklist.push({
        item: 'CHAPTERS',
        status: 'fail',
        detail: `章节文件里没有 ${key} 这一段平台的配置`,
      });
    } else {
      const chs = chapEntry.chapters;
      const maxTitleLen = Number(chapSpec.maxTitleLen || 0);
      const titleLimitLabel = chapSpec.titleLimitLabel || vMeta?.label || '';
      let err = null;
      if (Number(chs[0].start_seconds) !== 0) {
        err = '第 1 段必须从 0 秒开始';
      }
      for (let i = 0; i < chs.length && !err; i += 1) {
        const cur = chs[i];
        if (cur.start_seconds == null || !Number.isFinite(Number(cur.start_seconds))) {
          err = `第 ${i + 1} 段没有有效的开始时间`;
          break;
        }
        if (i > 0 && Number(cur.start_seconds) <= Number(chs[i - 1].start_seconds)) {
          err = `第 ${i + 1} 段的开始时间必须比上一段晚`;
        }
        if (maxTitleLen > 0 && [...String(cur.title || '')].length > maxTitleLen) {
          err = `${titleLimitLabel}第 ${i + 1} 段标题超过 ${maxTitleLen} 个字，会被截断`;
        }
      }
      const last = chs[chs.length - 1];
      if (!err && durRef > 0 && Number(last.end_seconds) > durRef + 1) {
        err = `最后一段结束时间 ${last.end_seconds} 秒，超过了视频总长 ${durRef.toFixed(1)} 秒`;
      }
      if (err) {
        checklist.push({ item: 'CHAPTERS', status: 'fail', detail: err });
      } else {
        checklist.push({ item: 'CHAPTERS', status: 'pass', detail: `章节已加好，共 ${chs.length} 段，观众可跳段` });
      }
    }
  }

  const blocking = checklist.filter((c) => c.status === 'fail').map((c) => `${c.item}: ${c.detail}`);
  const warnings = checklist.filter((c) => c.status === 'warn').map((c) => `${c.item}: ${c.detail}`);
  const passCount = checklist.filter((c) => c.status === 'pass').length;
  const score = checklist.length > 0 ? Math.round((100 * passCount) / checklist.length) : 100;
  const level = blocking.length > 0 ? 'red' : warnings.length > 0 ? 'yellow' : 'green';
  const status = level === 'red' ? 'not_ready' : 'ready';
  const summary =
    blocking.length > 0
      ? `${blocking.length} 项不通过，${warnings.length} 项警告`
      : warnings.length > 0
        ? `全部必检通过，${warnings.length} 项警告`
        : '全部合规门禁通过';

  const hits = checklist
    .filter((c) => c.status === 'fail' || c.status === 'warn')
    .map((c) => ({
      rule: c.item,
      level: c.status === 'fail' ? 'red' : 'yellow',
      line: 0,
      text: c.detail,
      why: c.detail,
    }));

  return {
    level,
    hits,
    checkedAt: Date.now(),
    result: {
      status,
      score,
      platform,
      checklist,
      blocking_issues: blocking,
      warnings,
      summary,
    },
  };
}
