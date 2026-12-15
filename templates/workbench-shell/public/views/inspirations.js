/**
 * 选题弹药库视图（views/inspirations.js）
 */
import { el, labelOf } from '../components/dom.js';
import { DEEP_WATCH_RESULT_MESSAGES, DEEP_WATCH_STATE_LABELS, PLATFORM_LABELS, SOURCE_LABELS } from '../components/i18n.js';
import { showToast, rescueToastFromDialog, restoreToastAfterDialogMutation } from '../components/toast.js';
import { closingDialogs, cancelDialogClosing, closeDialogWithAnimation, attachSheetDragToDismiss, openModalDialog } from '../components/dialog.js';
import { makeEmpty } from '../components/states.js';
import { renderPager } from '../components/pager.js';
import { cleanTitle, fmtTime, fmtHHMM, formatActionErrorZh, isHttpOrHttpsUrl } from '../components/format.js';
import { makeIconTile, makePastelCard } from '../components/viz.js';
import { getSyncFamilies, getDefaultConvertPlatform, getDefaultConvertLine, getDefaultPlatformLabel, getExtraInspirationSources } from '../components/platforms.js';
import { state, withBusyButton, confirmDialog, apiFetch, makeMobileTopicSeg, refreshFaults, renderRoute } from '../components/api.js';

let inspDetailRequestSeq = 0;

const INSP_MD_INLINE_RE =
  /!\[\[([^\]]+)\]\]|\[\[([^\]]+)\]\]|!\[([^\]]*)\]\(([^)]+)\)|\[([^\]]+)\]\(([^)\s]+)\)|`([^`\n]+)`|\*\*([^*\n]+)\*\*/g;

const INSP_KB_IMG_EXT_RE = /\.(?:webp|png|jpe?g|gif|avif)$/i;

export function resolveInspKbAssetUrl(rawSrc) {
  let cleaned = String(rawSrc || '').trim();
  if (!cleaned) return null;
  if (cleaned.startsWith('<') && cleaned.endsWith('>')) {
    cleaned = cleaned.slice(1, -1).trim();
  } else {
    cleaned = cleaned.replace(/\s+["'][^"']*["']\s*$/, '').trim();
  }
  if (cleaned.startsWith('./')) {
    cleaned = cleaned.slice(2);
  }
  if (
    !cleaned ||
    cleaned.length > 512 ||
    cleaned.includes('\0') ||
    cleaned.includes('\\') ||
    cleaned.includes('?') ||
    cleaned.includes('#') ||
    cleaned.startsWith('/') ||
    cleaned.endsWith('/')
  ) {
    return null;
  }
  const segs = cleaned.split('/');
  if (segs.length < 2 || segs[0] !== 'assets') return null;
  for (const seg of segs) {
    if (!seg || seg === '.' || seg === '..') return null;
  }
  if (!INSP_KB_IMG_EXT_RE.test(segs[segs.length - 1])) return null;
  return `/api/kb/asset?path=${encodeURIComponent(segs.join('/'))}`;
}

function formatInspWikilinkLabel(rawInner) {
  const cleaned = String(rawInner || '').trim();
  if (!cleaned) return '';
  const pipeIdx = cleaned.indexOf('|');
  if (pipeIdx >= 0) {
    const alias = cleaned.slice(pipeIdx + 1).trim();
    if (alias) return alias;
  }
  const target = (pipeIdx >= 0 ? cleaned.slice(0, pipeIdx) : cleaned).trim();
  const hashIdx = target.indexOf('#');
  return (hashIdx >= 0 ? target.slice(0, hashIdx) : target).trim() || cleaned;
}

export function parseInspirationInlineTokens(rawText) {
  const text = String(rawText || '');
  if (!text) return [];
  const tokens = [];
  let cursor = 0;
  INSP_MD_INLINE_RE.lastIndex = 0;
  let match;
  while ((match = INSP_MD_INLINE_RE.exec(text)) !== null) {
    if (match.index > cursor) {
      tokens.push({ type: 'text', text: text.slice(cursor, match.index) });
    }
    if (match[1] !== undefined) {
      const embedLabel = formatInspWikilinkLabel(match[1]);
      tokens.push({ type: 'image', alt: embedLabel, src: String(match[1]).trim(), embed: true });
    } else if (match[2] !== undefined) {
      const wikiLabel = formatInspWikilinkLabel(match[2]);
      if (wikiLabel) tokens.push({ type: 'wikilink', label: wikiLabel });
    } else if (match[0].startsWith('![')) {
      tokens.push({
        type: 'image',
        alt: String(match[3] || '').trim(),
        src: String(match[4] || '').trim(),
        embed: false,
      });
    } else if (match[0].startsWith('[')) {
      const label = String(match[5] || '').trim();
      const href = String(match[6] || '').trim();
      if (isHttpOrHttpsUrl(href)) {
        tokens.push({ type: 'link', label: label || href, href });
      } else {
        tokens.push({ type: 'text', text: label || href });
      }
    } else if (match[7] !== undefined) {
      tokens.push({ type: 'code', text: match[7] });
    } else if (match[8] !== undefined) {
      tokens.push({ type: 'strong', text: match[8] });
    }
    cursor = match.index + match[0].length;
  }
  if (cursor < text.length) {
    tokens.push({ type: 'text', text: text.slice(cursor) });
  }
  return tokens;
}

function splitInspTableRow(line) {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function isInspTableSeparator(line) {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = splitInspTableRow(trimmed);
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

export function parseInspirationMarkdownBlocks(markdown) {
  const normalized = String(markdown || '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    const fenceMatch = /^```([A-Za-z0-9_+-]*)\s*$/.exec(trimmed);
    if (fenceMatch) {
      const lang = fenceMatch[1] || '';
      const codeLines = [];
      i += 1;
      while (i < lines.length && !/^```\s*$/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: 'code', lang, text: codeLines.join('\n') });
      continue;
    }

    if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    const headMatch = /^(#{1,6})\s+(.+?)\s*#*$/.exec(trimmed);
    if (headMatch) {
      blocks.push({ type: 'heading', level: headMatch[1].length, text: headMatch[2].trim() });
      i += 1;
      continue;
    }

    const imgEmbedMatch = /^!\[\[([^\]]+)\]\]\s*$/.exec(trimmed);
    if (imgEmbedMatch) {
      blocks.push({
        type: 'image',
        alt: formatInspWikilinkLabel(imgEmbedMatch[1]),
        src: String(imgEmbedMatch[1] || '').trim(),
        embed: true,
      });
      i += 1;
      continue;
    }

    const imgLineMatch = /^!\[([^\]]*)\]\(([^)]+)\)\s*$/.exec(trimmed);
    if (imgLineMatch) {
      blocks.push({
        type: 'image',
        alt: String(imgLineMatch[1] || '').trim(),
        src: String(imgLineMatch[2] || '').trim(),
        embed: false,
      });
      i += 1;
      continue;
    }

    if (trimmed.includes('|') && i + 1 < lines.length && isInspTableSeparator(lines[i + 1])) {
      const headers = splitInspTableRow(trimmed);
      const rows = [];
      i += 2;
      while (i < lines.length) {
        const rowLine = lines[i].trim();
        if (!rowLine || !rowLine.includes('|')) break;
        rows.push(splitInspTableRow(rowLine));
        i += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    if (/^>\s?/.test(trimmed)) {
      const quoteLines = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({ type: 'quote', lines: quoteLines });
      continue;
    }

    if (/^\s*[-*+]\s+/.test(rawLine)) {
      const items = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, '').trim());
        i += 1;
      }
      blocks.push({ type: 'ul', items });
      continue;
    }

    if (/^\s*\d+[.)]\s+/.test(rawLine)) {
      const items = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+[.)]\s+/, '').trim());
        i += 1;
      }
      blocks.push({ type: 'ol', items });
      continue;
    }

    const paraLines = [];
    while (i < lines.length) {
      const cur = lines[i];
      const curTrim = cur.trim();
      if (!curTrim) break;
      if (
        /^```/.test(curTrim) ||
        /^(?:-{3,}|\*{3,}|_{3,})$/.test(curTrim) ||
        /^#{1,6}\s+/.test(curTrim) ||
        /^!\[\[([^\]]+)\]\]\s*$/.test(curTrim) ||
        /^!\[([^\]]*)\]\(([^)]+)\)\s*$/.test(curTrim) ||
        /^>\s?/.test(curTrim) ||
        /^\s*[-*+]\s+/.test(cur) ||
        /^\s*\d+[.)]\s+/.test(cur) ||
        (curTrim.includes('|') && i + 1 < lines.length && isInspTableSeparator(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(curTrim);
      i += 1;
    }
    if (paraLines.length) {
      blocks.push({ type: 'p', text: paraLines.join('\n') });
    } else {
      i += 1;
    }
  }

  return blocks;
}

function buildInspImageFallbackNote(alt) {
  const caption = alt || '知识库本地配图（请在原文或本地笔记查看）';
  return el('div', { class: 'insp-md-image-note' }, [
    el('span', { class: 'insp-md-img-badge', text: '图片' }),
    el('span', { class: 'insp-md-img-caption', text: caption }),
  ]);
}

function closeInspImageLightbox({ immediate = false } = {}) {
  if (typeof document.getElementById !== 'function') return;
  const existing = document.getElementById('insp-img-lightbox');
  if (!existing) return;
  closeDialogWithAnimation(existing, { remove: true, immediate });
}

function openInspImageLightbox(src, alt) {
  if (!src || typeof document.getElementById !== 'function') return;
  closeInspImageLightbox({ immediate: true });
  const titleText = alt || '知识库配图';
  const dlg = el('dialog', {
    id: 'insp-img-lightbox',
    class: 'insp-img-lightbox',
    'aria-label': titleText,
    onCancel: (ev) => {
      ev.preventDefault();
      closeInspImageLightbox();
    },
    onClick: (ev) => {
      if (ev.target === dlg) closeInspImageLightbox();
    },
  });
  dlg.appendChild(
    el('div', { class: 'insp-img-lightbox-head' }, [
      el('span', { class: 'insp-img-lightbox-title', text: titleText }),
      el('button', {
        class: 'btn btn-sm',
        type: 'button',
        text: '关闭',
        onClick: () => closeInspImageLightbox(),
      }),
    ])
  );
  dlg.appendChild(
    el(
      'div',
      { class: 'insp-img-lightbox-stage' },
      el('img', {
        class: 'insp-img-lightbox-pic',
        src,
        alt: titleText,
        decoding: 'async',
      })
    )
  );
  document.body.appendChild(dlg);
  openModalDialog(dlg);
}

function buildInspImageFigure(assetUrl, alt) {
  const altText = alt || '知识库配图';
  let figure = null;
  const imgEl = el('img', {
    class: 'insp-md-img',
    src: assetUrl,
    alt: altText,
    loading: 'lazy',
    decoding: 'async',
    onError: () => {
      const fallback = buildInspImageFallbackNote(alt);
      if (figure && figure.parentNode) {
        figure.parentNode.replaceChild(fallback, figure);
      }
    },
  });
  const btn = el(
    'button',
    {
      class: 'insp-md-img-btn',
      type: 'button',
      'aria-label': `放大查看图片：${altText}`,
      onClick: () => openInspImageLightbox(assetUrl, altText),
    },
    imgEl
  );
  const children = [btn];
  if (alt) {
    children.push(el('figcaption', { class: 'insp-md-figcaption', text: alt }));
  }
  figure = el('figure', { class: 'insp-md-figure' }, children);
  return figure;
}

function renderInspInlineNodes(text) {
  const tokens = parseInspirationInlineTokens(text);
  return tokens.map((tok) => {
    if (tok.type === 'strong') return el('strong', { text: tok.text });
    if (tok.type === 'code') return el('code', { class: 'insp-md-code', text: tok.text });
    if (tok.type === 'link') {
      return el('a', {
        class: 'insp-md-link',
        href: tok.href,
        target: '_blank',
        rel: 'noopener noreferrer',
        'data-ego-open': '1',
        text: tok.label,
      });
    }
    if (tok.type === 'wikilink') {
      return el('span', { class: 'insp-md-wikilink', text: tok.label });
    }
    if (tok.type === 'image') {
      const assetUrl = tok.embed ? null : resolveInspKbAssetUrl(tok.src);
      const label = tok.alt ? `[图片：${tok.alt}]` : '[图片]';
      if (!assetUrl) {
        return el('span', { class: 'insp-md-img-inline', text: label });
      }
      const altText = tok.alt || '知识库配图';
      const inlineImg = el('img', {
        class: 'insp-md-img-inline-pic',
        src: assetUrl,
        alt: altText,
        loading: 'lazy',
        decoding: 'async',
        onClick: () => openInspImageLightbox(assetUrl, altText),
        onError: () => {
          const fallback = el('span', { class: 'insp-md-img-inline', text: label });
          if (inlineImg.parentNode) {
            inlineImg.parentNode.replaceChild(fallback, inlineImg);
          }
        },
      });
      return inlineImg;
    }
    return document.createTextNode(tok.text);
  });
}

function renderInspTextWithBreaks(text) {
  const parts = String(text || '').split('\n');
  const out = [];
  parts.forEach((part, idx) => {
    if (idx > 0) out.push(el('br'));
    out.push(...renderInspInlineNodes(part));
  });
  return out;
}

export function renderInspirationMarkdown(markdown) {
  const blocks = parseInspirationMarkdownBlocks(stripInspMarkdownComments(markdown));
  const article = el('div', { class: 'insp-md-article' });
  for (const blk of blocks) {
    if (blk.type === 'heading') {
      const tag = blk.level <= 2 ? 'h3' : blk.level === 3 ? 'h4' : 'h5';
      const cls = `insp-md-h insp-md-h${Math.min(4, blk.level)}`;
      article.appendChild(el(tag, { class: cls }, renderInspInlineNodes(blk.text)));
      continue;
    }
    if (blk.type === 'p') {
      article.appendChild(el('p', { class: 'insp-md-p' }, renderInspTextWithBreaks(blk.text)));
      continue;
    }
    if (blk.type === 'quote') {
      const quoteBody = [];
      blk.lines.forEach((line, idx) => {
        if (idx > 0) quoteBody.push(el('br'));
        quoteBody.push(...renderInspInlineNodes(line));
      });
      article.appendChild(el('blockquote', { class: 'insp-md-quote' }, quoteBody));
      continue;
    }
    if (blk.type === 'ul' || blk.type === 'ol') {
      article.appendChild(
        el(
          blk.type,
          { class: blk.type === 'ul' ? 'insp-md-ul' : 'insp-md-ol' },
          blk.items.map((itemText) => el('li', null, renderInspInlineNodes(itemText)))
        )
      );
      continue;
    }
    if (blk.type === 'code') {
      article.appendChild(
        el('pre', { class: 'insp-md-pre' }, el('code', { class: 'insp-md-pre-code', text: blk.text }))
      );
      continue;
    }
    if (blk.type === 'hr') {
      article.appendChild(el('hr', { class: 'insp-md-hr' }));
      continue;
    }
    if (blk.type === 'image') {
      const assetUrl = blk.embed ? null : resolveInspKbAssetUrl(blk.src);
      article.appendChild(assetUrl ? buildInspImageFigure(assetUrl, blk.alt) : buildInspImageFallbackNote(blk.alt));
      continue;
    }
    if (blk.type === 'table') {
      article.appendChild(
        el(
          'div',
          { class: 'insp-md-table-wrap' },
          el('table', { class: 'insp-md-table' }, [
            el('thead', null, el('tr', null, blk.headers.map((h) => el('th', null, renderInspInlineNodes(h))))),
            el(
              'tbody',
              null,
              blk.rows.map((r) => el('tr', null, r.map((cell) => el('td', null, renderInspInlineNodes(cell)))))
            ),
          ])
        )
      );
    }
  }
  return article;
}

function formatInspCapturedTime(rawTs) {
  if (!rawTs) return '';
  const parsed = typeof rawTs === 'number' ? rawTs : Date.parse(String(rawTs));
  if (!Number.isFinite(parsed)) return String(rawTs);
  const formatted = fmtTime(parsed);
  return formatted && formatted !== '暂无' ? formatted : '';
}

function buildInspDetailMetaNodes(item, doc = null) {
  const srcPlat = doc?.source_platform || item?.source_platform || '';
  const srcLabel = labelOf(SOURCE_LABELS, srcPlat, '知识库');
  const capTime = formatInspCapturedTime(doc?.captured_at || item?.captured_at);
  const metaText = capTime ? `${srcLabel} · ${capTime}` : srcLabel;
  const nodes = [el('span', { class: 'insp-detail-meta-text', text: metaText })];

  const rawScore = doc?.value_score ?? item?.value_score ?? item?.score;
  if (rawScore !== null && rawScore !== undefined && rawScore !== '' && Number.isFinite(Number(rawScore))) {
    const scoreNum = Number(rawScore);
    const scoreCls = scoreNum >= 8 || scoreNum >= 80 ? 'chip chip-ok' : 'chip chip-info';
    nodes.push(el('span', { class: scoreCls, text: `价值分 ${scoreNum}` }));
  }

  const mediaKind = doc?.media_kind || item?.media_kind || 'text';
  const dwState = doc?.deep_watch || item?.deep_watch || 'none';
  if (mediaKind === 'video' && dwState !== 'none') {
    const dwChipCls =
      dwState === 'done'
        ? 'chip chip-ok'
        : dwState === 'failed'
          ? 'chip chip-crit'
          : 'chip chip-warn';
    nodes.push(el('span', { class: dwChipCls, text: labelOf(DEEP_WATCH_STATE_LABELS, dwState, '未深看') }));
  }
  return nodes;
}

export function closeInspirationDetailDialog({ immediate = false, fromDragY = 0, heldAnim = null } = {}) {
  inspDetailRequestSeq += 1;
  closeInspImageLightbox({ immediate: true });
  const existing = document.getElementById('insp-detail-dialog');
  if (!existing) return;
  const hadToast = rescueToastFromDialog(existing);
  closeDialogWithAnimation(existing, {
    remove: true,
    immediate,
    fromDragY,
    heldAnim,
    onClosed: () => restoreToastAfterDialogMutation(hadToast),
  });
}

function buildInspDetailFooter(doc, item) {
  const sourceUrl = doc?.source_url || doc?.frontmatter?.source_url || item?.source_url || '';
  const validSourceUrl = isHttpOrHttpsUrl(sourceUrl) ? String(sourceUrl) : '';
  const footLeft = doc?.rel_path
    ? el('span', { class: 'insp-detail-path', text: doc.rel_path, title: doc.rel_path })
    : el('span', { class: 'insp-detail-path', text: '' });

  const rightBtns = [];
  if (validSourceUrl) {
    rightBtns.push(
      el('a', {
        class: 'btn btn-sm btn-soft',
        href: validSourceUrl,
        target: '_blank',
        rel: 'noopener noreferrer',
        'data-ego-open': '1',
        text: '看原文 ↗',
      })
    );
  }
  rightBtns.push(
    el('button', {
      class: 'btn btn-sm',
      type: 'button',
      text: '关闭',
      onClick: () => closeInspirationDetailDialog(),
    })
  );

  return el('div', { class: 'insp-detail-foot' }, [
    footLeft,
    el('div', { class: 'insp-detail-foot-actions' }, rightBtns),
  ]);
}

export function stripInspDuplicateHeading(markdown, title) {
  const cleanBody = String(markdown || '').trim();
  const cleanTitleText = String(title || '').trim();
  if (!cleanBody || !cleanTitleText) return cleanBody;
  const lines = cleanBody.replace(/\r\n?/g, '\n').split('\n');
  const firstHeading = /^#\s+(.+?)\s*#*$/.exec(lines[0].trim());
  if (firstHeading && firstHeading[1].trim() === cleanTitleText) {
    return lines.slice(1).join('\n').trim();
  }
  return cleanBody;
}

/** 去掉知识库自动生成的 HTML 注释（<!-- kb:auto:start --> 等），它们不该出现在正文里。 */
export function stripInspMarkdownComments(markdown) {
  return String(markdown || '')
    .replace(/\r\n?/g, '\n')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 去掉「## AI 提炼（自动生成）」整段（空壳收藏里它只有一句同义反复 + 行号）。 */
export function stripInspAutoExtract(markdown) {
  const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let skipping = false;
  for (const line of lines) {
    const m = /^(#{1,6})\s+(.*)$/.exec(line.trim());
    if (m) {
      const heading = m[2].replace(/#+\s*$/, '').trim();
      if (/^AI\s*提炼/.test(heading)) {
        skipping = true;
        continue;
      }
      if (skipping && m[1].length <= 2) skipping = false;
    }
    if (!skipping) out.push(line);
  }
  return out.join('\n').trim();
}

/**
 * 空壳收藏判定：去掉注释、AI 提炼段与重复标题后几乎没有正文
 * （例如只抓到了标题的 manual 收藏）。
 */
export function isInspShallowBody(markdown, title) {
  let body = stripInspAutoExtract(stripInspMarkdownComments(markdown));
  body = stripInspDuplicateHeading(body, title);
  const plain = body.replace(/\s+/g, '').replace(/[|*`>#\-_:·，。；;,.!?！？、()（）【】[\]]/g, '');
  return plain.length < 8;
}

function buildInspWikiCardsSection(wikiDocs, bodyElRef) {
  const sectionChildren = [];
  if (wikiDocs.length >= 2) {
    sectionChildren.push(
      el(
        'div',
        { class: 'insp-wiki-toc', role: 'navigation', 'aria-label': '深度整理目录' },
        wikiDocs.map((w, idx) =>
          el('button', {
            class: 'insp-wiki-toc-pill',
            type: 'button',
            text: `${idx + 1}. ${cleanTitle(w.title || `整理 ${idx + 1}`)}`,
            onClick: () => {
              const host = bodyElRef.current;
              const target = host ? host.querySelector(`[data-wiki-idx="${idx}"]`) : null;
              if (target && typeof target.scrollIntoView === 'function') {
                target.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }
            },
          })
        )
      )
    );
  }

  wikiDocs.forEach((w, idx) => {
    const wTitle = cleanTitle(w.title || `整理笔记 ${idx + 1}`);
    const wSummary = String(w.summary || '').trim();
    const wBody = stripInspDuplicateHeading(w.body || '', w.title || '');
    const badgeText = idx === 0 ? '深度看片整理' : `关联整理 ${idx + 1}/${wikiDocs.length}`;
    const cardKids = [
      el('div', { class: 'insp-wiki-head' }, [
        el('span', { class: idx === 0 ? 'chip chip-ok' : 'chip chip-info', text: badgeText }),
        el('h3', { class: 'insp-wiki-title', text: wTitle }),
      ]),
    ];
    if (wSummary) {
      cardKids.push(el('p', { class: 'insp-wiki-summary', text: wSummary }));
    }
    if (wBody) {
      cardKids.push(renderInspirationMarkdown(wBody));
    }
    sectionChildren.push(el('article', { class: 'insp-wiki-card', 'data-wiki-idx': String(idx) }, cardKids));
  });

  return el('div', { class: 'insp-wiki-stack' }, sectionChildren);
}

function buildInspSourceSection(doc, item) {
  const summaryText = String(doc?.summary || item?.summary || item?.snippet || '').trim();
  const tags = Array.isArray(doc?.tags) && doc.tags.length ? doc.tags : Array.isArray(item?.tags) ? item.tags : [];
  const bodyText = String(doc?.body || '').trim();
  const docTitle = String(doc?.title || item?.title || '').trim();
  const placeholderSummary = /未提供更多正文信息|除标题外，当前源内容/.test(summaryText);
  const shallowBody = Boolean(bodyText) && placeholderSummary && isInspShallowBody(bodyText, docTitle);
  const kids = [];

  if (summaryText && !(shallowBody && placeholderSummary)) {
    kids.push(
      el('section', { class: 'insp-detail-summary' }, [
        el('div', { class: 'insp-detail-section-kicker', text: '内容摘要' }),
        el('p', { class: 'insp-detail-summary-text', text: summaryText }),
      ])
    );
  }
  if (tags.length) {
    kids.push(
      el(
        'div',
        { class: 'insp-detail-tags' },
        tags.slice(0, 12).map((tag) => el('span', { class: 'chip chip-muted', text: `#${tag}` }))
      )
    );
  }
  if (bodyText && shallowBody) {
    kids.push(
      el('div', { class: 'insp-detail-status insp-detail-shallow' }, [
        el('p', { class: 'insp-detail-shallow-title', text: '这条只采到了标题，没有正文' }),
        el('p', { class: 'muted', text: '抓取时没拿到正文，也没有深度看片的内容。可以删掉它，或让知识管家重新采集。' }),
      ])
    );
  } else if (bodyText) {
    kids.push(
      el('section', { class: 'insp-detail-content' }, [
        el('div', { class: 'insp-detail-section-kicker', text: '原始收藏正文' }),
        renderInspirationMarkdown(bodyText),
      ])
    );
  } else {
    kids.push(
      el('div', { class: 'insp-detail-status' }, [
        el('p', { class: 'muted', text: '该条素材暂无展开正文，可参考上方摘要或点击下方「看原文」查看。' }),
      ])
    );
  }
  return kids;
}

function renderInspDetailContent(
  dlg,
  item,
  { loading = false, doc = null, error = null, onRetry = null, activeTab = null } = {}
) {
  const titleText = cleanTitle(doc?.title || item?.title || '未命名素材');
  const wikiDocs = Array.isArray(doc?.wiki_docs) ? doc.wiki_docs.filter((w) => w && (w.body || w.title)) : [];
  const hasWiki = !loading && !error && wikiDocs.length > 0;
  const resolvedTab = hasWiki ? (activeTab === 'source' ? 'source' : 'wiki') : 'source';
  const bodyChildren = [];
  const bodyElRef = { current: null };

  if (loading) {
    const previewSummary = String(item?.summary || item?.snippet || '').trim();
    if (previewSummary) {
      bodyChildren.push(
        el('section', { class: 'insp-detail-summary' }, [
          el('div', { class: 'insp-detail-section-kicker', text: '内容摘要' }),
          el('p', { class: 'insp-detail-summary-text', text: previewSummary }),
        ])
      );
    }
    bodyChildren.push(
      el('div', { class: 'insp-detail-status' }, [
        el('p', { class: 'muted', text: '正在读取知识库整理图文与原文…' }),
      ])
    );
  } else if (error) {
    const previewSummary = String(item?.summary || item?.snippet || '').trim();
    if (previewSummary) {
      bodyChildren.push(
        el('section', { class: 'insp-detail-summary' }, [
          el('div', { class: 'insp-detail-section-kicker', text: '内容摘要' }),
          el('p', { class: 'insp-detail-summary-text', text: previewSummary }),
        ])
      );
    }
    const errText =
      error.code === 'NOT_FOUND'
        ? '知识库中未找到这篇文档的完整正文，可能已被移动或清理。'
        : error.code === 'KB_OFFLINE'
          ? '知识库暂时离线，当前无法读取完整正文，可稍后重试。'
          : formatActionErrorZh('读取知识库正文', error);
    bodyChildren.push(
      el('div', { class: 'insp-detail-error' }, [
        el('p', { class: 'insp-detail-error-text', text: errText }),
        typeof onRetry === 'function'
          ? el('button', {
              class: 'btn btn-sm btn-soft',
              type: 'button',
              text: '重新加载',
              onClick: onRetry,
            })
          : null,
      ])
    );
  } else if (hasWiki && resolvedTab === 'wiki') {
    bodyChildren.push(buildInspWikiCardsSection(wikiDocs, bodyElRef));
  } else {
    bodyChildren.push(...buildInspSourceSection(doc, item));
  }

  const tabBar = hasWiki
    ? el('div', { class: 'insp-detail-tabbar', role: 'tablist', 'aria-label': '内容视图切换' }, [
        el('button', {
          class: resolvedTab === 'wiki' ? 'insp-detail-tab on' : 'insp-detail-tab',
          type: 'button',
          role: 'tab',
          'aria-selected': resolvedTab === 'wiki' ? 'true' : 'false',
          'data-insp-tab': 'wiki',
          text: wikiDocs.length > 1 ? `整理图文 · ${wikiDocs.length} 篇` : '整理图文',
          onClick: () => {
            if (resolvedTab === 'wiki') return;
            renderInspDetailContent(dlg, item, { doc, activeTab: 'wiki' });
          },
        }),
        el('button', {
          class: resolvedTab === 'source' ? 'insp-detail-tab on' : 'insp-detail-tab',
          type: 'button',
          role: 'tab',
          'aria-selected': resolvedTab === 'source' ? 'true' : 'false',
          'data-insp-tab': 'source',
          text: '原始收藏',
          onClick: () => {
            if (resolvedTab === 'source') return;
            renderInspDetailContent(dlg, item, { doc, activeTab: 'source' });
          },
        }),
      ])
    : null;

  const bodyEl = el('div', { class: 'insp-detail-body' }, bodyChildren);
  bodyElRef.current = bodyEl;

  const hadToast = rescueToastFromDialog(dlg);
  const dialogKids = [
    el('div', { class: 'sheet-handle', 'aria-hidden': 'true' }),
    el('div', { class: 'insp-detail-head' }, [
      el('div', { class: 'insp-detail-head-main' }, [
        el('h2', { id: 'insp-detail-title', class: 'insp-detail-title', text: titleText }),
        el('div', { class: 'insp-detail-meta-row' }, buildInspDetailMetaNodes(item, doc)),
      ]),
      el('button', {
        class: 'btn btn-sm insp-detail-close',
        type: 'button',
        'aria-label': '关闭详情',
        text: '关闭',
        onClick: () => closeInspirationDetailDialog(),
      }),
    ]),
  ];
  if (tabBar) dialogKids.push(tabBar);
  dialogKids.push(bodyEl, buildInspDetailFooter(doc, item));
  dlg.replaceChildren(...dialogKids);
  restoreToastAfterDialogMutation(hadToast);
}

export async function openInspirationDetailDialog(item) {
  const docId = String(item?.doc_id || item?.id || '').trim();
  if (!docId) {
    showToast('该素材缺少文档编号，无法查看正文');
    return;
  }

  let dlg = document.getElementById('insp-detail-dialog');
  if (dlg && (closingDialogs.has(dlg) || dlg.classList.contains('is-closing'))) {
    cancelDialogClosing(dlg);
    closeDialogWithAnimation(dlg, { remove: true, immediate: true });
    dlg = null;
  }

  if (!dlg) {
    dlg = el('dialog', {
      id: 'insp-detail-dialog',
      class: 'insp-detail-dlg',
      'aria-labelledby': 'insp-detail-title',
    });
    dlg.addEventListener('click', (ev) => {
      if (ev.target === dlg) closeInspirationDetailDialog();
    });
    dlg.addEventListener('cancel', (ev) => {
      ev.preventDefault();
      closeInspirationDetailDialog();
    });
    attachSheetDragToDismiss(dlg, ({ fromDragY, heldAnim } = {}) => {
      closeInspirationDetailDialog({ fromDragY, heldAnim });
    });
    document.body.appendChild(dlg);
  }

  dlg.dataset.docId = docId;

  const loadDetail = async () => {
    const mySeq = ++inspDetailRequestSeq;
    renderInspDetailContent(dlg, item, { loading: true });
    if (!dlg.open) openModalDialog(dlg);
    try {
      const { data } = await apiFetch(`/api/kb/inspirations/${encodeURIComponent(docId)}/detail`);
      if (mySeq !== inspDetailRequestSeq || !document.body.contains(dlg)) return;
      renderInspDetailContent(dlg, item, { doc: data });
    } catch (err) {
      if (mySeq !== inspDetailRequestSeq || !document.body.contains(dlg)) return;
      renderInspDetailContent(dlg, item, { error: err, onRetry: () => loadDetail() });
    }
  };

  await loadDetail();
}

export async function renderInspirations(root) {
  const inspPg = state.pagers.inspirations;
  const qs = new URLSearchParams({
    limit: String(inspPg.pageSize),
    offset: String((inspPg.page - 1) * inspPg.pageSize),
  });
  if (state.inspSource) qs.set('source', state.inspSource);

  const [inspRes, sysRes] = await Promise.all([
    apiFetch(`/api/kb/inspirations?${qs.toString()}`),
    apiFetch('/api/system/health'),
  ]);
  const data = inspRes.data;
  const sys = sysRes.data;
  const isAdmin = state.role === 'admin';

  if (data.kb_state === 'ok') {
    if (inspPg.page === 1 && !state.inspSource) {
      state.cachedInspirations = data.items || [];
      state.cachedInspAt = Date.now();
    }
  }

  const headChildren = [
    el('div', null, [
      el('h1', { class: 'h1', text: '选题弹药库' }),
      el('p', { class: 'lead', text: '收藏夹和知识库里攒下的素材，挑一条转成选题' }),
    ]),
  ];
  if (isAdmin && data.kb_state === 'ok') {
    headChildren.push(
      el('div', { class: 'btn-row' }, [
        el('button', {
          class: 'btn btn-sm pri',
          type: 'button',
          text: 'AI 自动精选',
          onClick: (ev) =>
            withBusyButton(ev.currentTarget, '精选中…', async () => {
              try {
                const { data: preview } = await apiFetch('/api/inspiration/auto-pick', {
                  method: 'POST',
                  body: { limit: 2, dryRun: true },
                });
                const picks = Array.isArray(preview?.items) ? preview.items : [];
                if (!picks.length) {
                  showToast('暂无可自动精选的素材');
                  return;
                }
                const summaryLines = picks.map((p, idx) => {
                  const platText = p.platform_label || labelOf(PLATFORM_LABELS, p.platform, getDefaultPlatformLabel());
                  const reasonText = Array.isArray(p.reasons) && p.reasons.length ? `（${p.reasons.join('；')}）` : '';
                  return `${idx + 1}. [${platText}] ${cleanTitle(p.title || '未命名素材')}${reasonText}`;
                });
                const confirmed = await confirmDialog(
                  'AI 自动精选预览',
                  `系统从知识库未转化灵感中选出 ${picks.length} 条推荐选题：\n\n${summaryLines.join('\n')}\n\n确认后将自动创建选题并回写知识库状态。`,
                  '确认转入选题'
                );
                if (!confirmed) return;
                const { data: execRes } = await apiFetch('/api/inspiration/auto-pick', {
                  method: 'POST',
                  body: { limit: picks.length, dryRun: false },
                });
                const converted = Number(execRes?.converted_count || 0);
                const synced = Number(execRes?.kb_synced_count || 0);
                showToast(
                  converted > 0
                    ? synced === converted
                      ? `已转入 ${converted} 条选题并同步`
                      : `已转入 ${converted} 条选题（待补发）`
                    : '所选素材此前已转入选题'
                );
                await renderRoute();
              } catch (err) {
                showToast(formatActionErrorZh('自动精选', err));
              }
            }),
        }),
      ])
    );
  }
  root.appendChild(makeMobileTopicSeg('inspirations'));
  root.appendChild(el('div', { class: 'page-head' }, headChildren));

  // Outbox backlog strip (PixoTap pastel amber card)
  const backlog = Number(sys.outbox?.pending || 0) + Number(sys.outbox?.failed || 0);
  if (backlog > 0 && isAdmin) {
    root.appendChild(
      el(
        'div',
        { class: 'mb-12' },
        makePastelCard(
          'amber',
          'alert',
          `${backlog} 条回写知识库的操作待补发`,
          '知识库恢复在线后可一键重试补发，不影响已创建的作品排期。',
          el('button', {
            class: 'btn btn-sm btn-coral',
            type: 'button',
            text: '立即重试',
            onClick: (ev) =>
              withBusyButton(ev.currentTarget, '重试中…', async () => {
                try {
                  const { data: r } = await apiFetch('/api/ops/outbox/retry-all', { method: 'POST', body: {} });
                  showToast(`补发完成：成功${r.succeeded}待处理${r.failed}`);
                  await refreshFaults({ force: true });
                  await renderRoute();
                } catch (err) {
                  showToast(formatActionErrorZh('重试补发', err));
                }
              }),
          })
        )
      )
    );
  }

  if (data.kb_state !== 'ok') {
    root.appendChild(
      el(
        'div',
        { class: 'mb-12' },
        makePastelCard(
          'sky',
          'shield',
          `知识库离线（上次成功 ${fmtHHMM(state.cachedInspAt)}）`,
          '离线期间保留上次加载的素材列表，恢复后自动同步。'
        )
      )
    );
  }

  // Source filter pills
  const sources = [
    ['', '全部来源'],
    ...getSyncFamilies().map((f) => [f.id, f.label]),
    ...getExtraInspirationSources(),
  ];
  root.appendChild(
    el(
      'div',
      { class: 'triage-tabs' },
      sources.map(([k, label]) =>
        el('button', {
          class: state.inspSource === k ? 'triage-tab on' : 'triage-tab',
          type: 'button',
          text: label,
          onClick: () => {
            state.inspSource = k;
            state.pagers.inspirations.page = 1;
            renderRoute();
          },
        })
      )
    )
  );

  let list = [];
  let totalCount = 0;
  let totalExact = true;
  let hasMore = false;
  if (data.kb_state === 'ok') {
    list = data.items || [];
    totalCount = typeof data.total === 'number' ? data.total : list.length;
    totalExact = data.total_exact !== false;
    hasMore = Boolean(data.has_more);
    const totalPages = Math.max(1, Math.ceil(totalCount / inspPg.pageSize));
    if (totalExact && inspPg.page > totalPages && totalCount > 0) {
      state.pagers.inspirations.page = totalPages;
      renderRoute({ preserveScroll: true });
      return;
    }
  } else {
    const cachedFiltered = (state.cachedInspirations || []).filter(
      (it) => !state.inspSource || String(it.source_platform || '') === state.inspSource
    );
    totalCount = cachedFiltered.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / inspPg.pageSize));
    if (inspPg.page > totalPages) inspPg.page = totalPages;
    list = cachedFiltered.slice((inspPg.page - 1) * inspPg.pageSize, inspPg.page * inspPg.pageSize);
  }

  if (!list.length) {
    root.appendChild(el('div', { class: 'panel' }, makeEmpty('暂无待转化素材', '切换来源筛选，或在「通道与运维」确认收藏同步正常。')));
    return;
  }

  const inspPagerNode = renderPager({
    total: totalCount,
    page: inspPg.page,
    pageSize: inspPg.pageSize,
    pageSizeOptions: [10, 20, 50],
    totalExact,
    hasMore,
    id: 'pager-inspirations',
    scrollTarget: '#insp-list-anchor',
    onChange: ({ page, pageSize, scrollTarget }) => {
      state.pagers.inspirations.page = page;
      state.pagers.inspirations.pageSize = pageSize;
      renderRoute({ scrollToList: scrollTarget });
    },
  });

  const inspItemByDocId = new Map();
  for (const it of list) {
    const did = String(it?.doc_id || it?.id || '').trim();
    if (did) inspItemByDocId.set(did, it);
  }

  root.appendChild(
    el('section', { class: 'insp-list-panel', id: 'insp-list-anchor' }, [
      el(
        'div',
        {
          class: 'insp-list',
          onClick: (ev) => {
            if (!(ev.target instanceof Element)) return;
            if (ev.target.closest('button, a, input, select, textarea, label, .insp-row-actions')) return;
            if (typeof window.getSelection === 'function' && String(window.getSelection()).trim().length > 0) {
              return;
            }
            const row = ev.target.closest('.insp-row');
            const topEl = row ? row.querySelector('.insp-row-top[data-doc-id]') : null;
            const did = topEl ? topEl.getAttribute('data-doc-id') : '';
            const picked = did ? inspItemByDocId.get(did) : null;
            if (picked) openInspirationDetailDialog(picked);
          },
        },
        list.map((it) => {
          const docId = it.doc_id || it.id;
          const srcLabel = labelOf(SOURCE_LABELS, it.source_platform, '知识库');
          const mediaKind = it.media_kind || 'text';
          const dwState = it.deep_watch || 'none';
          const rawSummary = String(it.summary || it.snippet || '').trim();
          const capTime = it.captured_at ? fmtTime(Date.parse(it.captured_at) || it.captured_at) : '';
          const metaText = capTime && capTime !== '暂无' ? `${srcLabel} · ${capTime}` : srcLabel;

          const btnRow = [];
          if (mediaKind === 'video') {
            if (dwState === 'done') {
              // 状态已由标题旁的绿色 chip 表达，这里不再重复一个禁用按钮占位
            } else if (dwState === 'queued' || dwState === 'queued_refetch') {
              // 状态已由元信息行的黄色 chip 表达，这里不再重复一个禁用按钮占位
            } else if (isAdmin) {
              btnRow.push(
                el('button', {
                  class: 'btn btn-sm btn-sky-outline',
                  type: 'button',
                  text: '深度看片',
                  onClick: (ev) =>
                    withBusyButton(ev.currentTarget, '提交中…', async () => {
                      try {
                        const { data: dwRes } = await apiFetch(
                          `/api/kb/inspirations/${encodeURIComponent(docId)}/deep-watch`,
                          { method: 'POST', body: {} }
                        );
                        const msg =
                          DEEP_WATCH_RESULT_MESSAGES[dwRes?.code] ||
                          dwRes?.message_zh ||
                          '已加入深看队列';
                        showToast(msg);
                        await renderRoute();
                      } catch (err) {
                        const mapped = DEEP_WATCH_RESULT_MESSAGES[String(err.code || '').toLowerCase()];
                        showToast(mapped || formatActionErrorZh('深度看片', err));
                      }
                    }),
                })
              );
            }
          }

          if (it.converted_work_id) {
            btnRow.push(
              el('button', {
                class: 'btn btn-sm btn-soft',
                type: 'button',
                text: '查看已转作品',
                onClick: () => {
                  state.selectedWorkId = it.converted_work_id;
                  state.workDetailDismissed = false;
                  location.hash = '#/works';
                },
              })
            );
          } else if (isAdmin) {
            btnRow.push(
              el('button', {
                class: 'btn btn-sm btn-coral-outline',
                type: 'button',
                text: '转成选题',
                onClick: (ev) =>
                  withBusyButton(ev.currentTarget, '转换中…', async () => {
                    try {
                      const { data: res } = await apiFetch(`/api/kb/inspirations/${encodeURIComponent(docId)}/convert`, {
                        method: 'POST',
                        headers: { 'Idempotency-Key': `ui-conv-${docId}-${Date.now()}` },
                        body: { platform: getDefaultConvertPlatform(), line: getDefaultConvertLine() },
                      });
                      showToast(res.kb_sync === 'done' ? '已转成选题并同步' : '已转成选题（待补发）');
                      await renderRoute();
                    } catch (err) {
                      showToast(formatActionErrorZh('转成选题', err));
                    }
                  }),
              }),
              el('button', {
                class: 'btn btn-sm btn-ghost',
                type: 'button',
                text: '暂不采纳',
                onClick: (ev) =>
                  withBusyButton(ev.currentTarget, '处理中…', async () => {
                    try {
                      await apiFetch(`/api/kb/inspirations/${encodeURIComponent(docId)}/ignore`, { method: 'POST', body: {} });
                      showToast('已暂不采纳');
                      await renderRoute();
                    } catch (err) {
                      showToast(formatActionErrorZh('暂不采纳', err));
                    }
                  }),
              })
            );
          }

          const inspIcon =
            mediaKind === 'video'
              ? makeIconTile('video', 'sky', 'sm')
              : it.source_platform === 'wechat' || it.source_platform === 'web'
                ? makeIconTile('file', 'amber', 'sm')
                : makeIconTile('file', 'mint', 'sm');

          const metaNodes = [el('span', { class: 'insp-row-meta', text: metaText })];
          if (mediaKind === 'video' && dwState !== 'none') {
            const dwChipCls =
              dwState === 'done'
                ? 'chip chip-ok'
                : dwState === 'failed'
                  ? 'chip chip-crit'
                  : 'chip chip-warn';
            metaNodes.push(
              el('span', {
                class: dwChipCls,
                text: labelOf(DEEP_WATCH_STATE_LABELS, dwState, '未深看'),
              })
            );
          }

          const titleText = cleanTitle(it.title || '未命名素材');

          return el('article', { class: 'insp-row' }, [
            el(
              'div',
              {
                class: 'insp-row-top',
                'data-doc-id': docId || '',
                tabindex: '0',
                role: 'button',
                'aria-label': `查看素材详情：${titleText}`,
                onKeyDown: (ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    openInspirationDetailDialog(it);
                  }
                },
              },
              [
                inspIcon,
                el('div', { class: 'insp-row-main' }, [
                  el('h3', { class: 'insp-row-title', text: titleText }),
                  el('div', { class: 'insp-row-meta-line' }, metaNodes),
                  rawSummary ? el('p', { class: 'insp-row-summary', text: rawSummary }) : null,
                ]),
              ]
            ),
            btnRow.length ? el('div', { class: 'insp-row-actions' }, btnRow) : null,
          ]);
        })
      ),
      inspPagerNode,
    ])
  );
}
