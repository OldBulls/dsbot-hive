/**
 * dsbot-hive: 确定性多格式字幕导出器（.zh.srt / .en.srt / .bilingual.srt / .ass / .remotion.json / native-chapters.json）
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { makeSubError, parseJsonStrict, validateBilingualIrForExport } from './ir-builder.mjs';
import { assertSafeOutputPath } from './ffmpeg-burn.mjs';

const CHAPTER_TS_RE = /(?:^|\s)\d{1,2}:\d{2}(?::\d{2})?(?:\s|$)/;

function formatSrtTime(sec) {
  const totalMs = Math.max(0, Math.round(Number(sec) * 1000));
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const ss = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const mm = totalMin % 60;
  const hh = Math.floor(totalMin / 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

function formatAssTime(sec) {
  const totalCs = Math.max(0, Math.round(Number(sec) * 100));
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const ss = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const mm = totalMin % 60;
  const hh = Math.floor(totalMin / 60);
  return `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function renderSrt(cues) {
  return (
    cues
      .map((c, idx) => `${idx + 1}\n${formatSrtTime(c.start_s)} --> ${formatSrtTime(c.end_s)}\n${c.text}\n`)
      .join('\n')
  );
}

function renderBilingualSrt(ir) {
  const spoken = ir.spoken_track.cues;
  const trans = ir.translation_track.cues;
  const transBySpokenId = new Map();
  for (const tc of trans) {
    const refs = tc.ref_cue_id ? [tc.ref_cue_id] : (tc.ref_cue_ids || []);
    for (const rid of refs) {
      transBySpokenId.set(rid, tc.text);
    }
  }
  return spoken
    .map((sc, idx) => {
      const trText = transBySpokenId.get(sc.id) || '';
      const body = trText ? `${sc.text}\n${trText}` : sc.text;
      return `${idx + 1}\n${formatSrtTime(sc.start_s)} --> ${formatSrtTime(sc.end_s)}\n${body}\n`;
    })
    .join('\n');
}

function escapeAssText(text) {
  return String(text || '').replace(/[\r\n]+/g, ' ').replace(/\{/g, '(').replace(/\}/g, ')').trim();
}

function renderAss(ir, { fontCjk, fontLatin }) {
  const lay = ir.layout;
  const isBilingual = ir.mode === 'bilingual';
  const spokenIsEn = ir.spoken_track.language === 'en';
  const spokenFont = spokenIsEn ? fontLatin : fontCjk;
  const transFont = ir.translation_track.target_language === 'zh' ? fontCjk : fontLatin;

  const lines = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${lay.play_res_x}`,
    `PlayResY: ${lay.play_res_y}`,
    `WrapStyle: ${lay.wrap_style}`,
    `ScaledBorderAndShadow: ${lay.scaled_border_and_shadow ? 'yes' : 'no'}`,
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
  ];

  const primaryStyle = isBilingual ? (spokenIsEn ? 'EN_BI' : 'ZH_BI') : (spokenIsEn ? 'EN_SINGLE' : 'ZH_SINGLE');
  const secondaryStyle = isBilingual ? (ir.translation_track.target_language === 'zh' ? 'ZH_BI' : 'EN_BI') : null;

  lines.push(
    `Style: ${primaryStyle},${spokenFont},${lay.spoken_font_size},&H00FFFFFF,&H000000FF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,3,1,2,${lay.margin_l},${lay.margin_r},${lay.spoken_margin_v},1`,
  );
  if (isBilingual && secondaryStyle) {
    lines.push(
      `Style: ${secondaryStyle},${transFont},${lay.translation_font_size},&H00E8E8E8,&H000000FF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,2,1,2,${lay.margin_l},${lay.margin_r},${lay.translation_margin_v},1`,
    );
  }

  lines.push('', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text');
  for (const sc of ir.spoken_track.cues) {
    lines.push(
      `Dialogue: 0,${formatAssTime(sc.start_s)},${formatAssTime(sc.end_s)},${primaryStyle},,0,0,0,,${escapeAssText(sc.text)}`,
    );
  }
  if (isBilingual && secondaryStyle) {
    for (const tc of ir.translation_track.cues) {
      lines.push(
        `Dialogue: 1,${formatAssTime(tc.start_s)},${formatAssTime(tc.end_s)},${secondaryStyle},,0,0,0,,${escapeAssText(tc.text)}`,
      );
    }
  }
  return lines.join('\n') + '\n';
}

function renderRemotionJson(ir) {
  const [fpsNum, fpsDen] = ir.canvas.fps_rational;
  const toFrame = (sec) => Math.round((Number(sec) * fpsNum) / fpsDen);
  const mapCue = (c) => {
    const startFrame = toFrame(c.start_s);
    const endFrame = Math.max(startFrame + 1, toFrame(c.end_s));
    return {
      id: c.id,
      ...(c.parent_id ? { parentId: c.parent_id } : {}),
      ...(c.ref_cue_id ? { refCueId: c.ref_cue_id } : {}),
      ...(c.ref_cue_ids ? { refCueIds: c.ref_cue_ids } : {}),
      startSec: c.start_s,
      endSec: c.end_s,
      startFrame,
      endFrame,
      text: c.text,
      ...(c.lang ? { lang: c.lang } : {}),
    };
  };
  return {
    schemaVersion: 1,
    kind: 'dsbot-hive.remotion-subtitles',
    mode: ir.mode,
    aspectRatio: ir.aspect_ratio,
    canvas: { width: ir.canvas.width, height: ir.canvas.height },
    fpsRational: [fpsNum, fpsDen],
    whiteSpace: 'nowrap',
    affectsSpokenClock: false,
    baselineCuesSha256: ir.spoken_track.baseline_cues_sha256,
    layout: {
      trackOrder: ir.layout.track_order,
      marginL: ir.layout.margin_l,
      marginR: ir.layout.margin_r,
      spokenMarginV: ir.layout.spoken_margin_v,
      translationMarginV: ir.layout.translation_margin_v,
      spokenFontSize: ir.layout.spoken_font_size,
      translationFontSize: ir.layout.translation_font_size,
    },
    spokenTrack: ir.spoken_track.cues.map(mapCue),
    translationTrack: ir.translation_track.cues.map(mapCue),
  };
}

export function validateAndNormalizeChapters(rawDoc) {
  if (rawDoc && typeof rawDoc === 'object' && !Array.isArray(rawDoc) && rawDoc.drawn_in_video === true) {
    throw makeSubError('SUB_CHAPTERS_INVALID', '原生章节严禁声明 drawn_in_video: true');
  }
  const list = Array.isArray(rawDoc) ? rawDoc : (Array.isArray(rawDoc?.chapters) ? rawDoc.chapters : null);
  if (!list || list.length < 2) {
    throw makeSubError('SUB_CHAPTERS_INVALID', '章节数至少为 2');
  }
  const out = [];
  let prev = -1;
  for (let i = 0; i < list.length; i++) {
    const ch = list[i];
    if (!ch || typeof ch !== 'object') throw makeSubError('SUB_CHAPTERS_INVALID', `第 ${i + 1} 章格式非法`);
    if (ch.drawn_in_video === true) {
      throw makeSubError('SUB_CHAPTERS_INVALID', `第 ${i + 1} 章禁止 drawn_in_video: true`);
    }
    const st = Number(ch.start_s);
    if (!Number.isFinite(st) || st < 0) throw makeSubError('SUB_CHAPTERS_INVALID', `第 ${i + 1} 章 start_s 非法`);
    if (i === 0 && st !== 0) throw makeSubError('SUB_CHAPTERS_INVALID', `首章 start_s 必须为 0（实际 ${st}）`);
    if (i > 0 && st <= prev) throw makeSubError('SUB_CHAPTERS_INVALID', `第 ${i + 1} 章 start_s 非严格递增`);
    prev = st;
    const title = typeof ch.title === 'string' ? ch.title.trim() : '';
    const len = Array.from(title).length;
    if (!title || /[\x00-\x1f\x7f]/.test(title) || len < 2 || len > 24 || CHAPTER_TS_RE.test(title)) {
      throw makeSubError('SUB_CHAPTERS_INVALID', `第 ${i + 1} 章标题非法或混入时间戳："${title}"`);
    }
    out.push({ start_s: Math.round(st * 1000) / 1000, title });
  }
  return { schemaVersion: 1, native_chapters_only: true, chapters: out };
}

function writeAtomic(filePath, content, fsMod = fs) {
  const dir = path.dirname(filePath);
  const tmp = path.join(dir, `.sub-exp-${process.pid}-${crypto.randomBytes(4).toString('hex')}.tmp`);
  try {
    fsMod.writeFileSync(tmp, content, 'utf8');
    fsMod.renameSync(tmp, filePath);
  } catch (e) {
    try { fsMod.rmSync(tmp, { force: true }); } catch { /* ignore */ }
    throw e;
  }
}

export function exportSubtitleBundle({
  irPath,
  outDir,
  prefix = 'captions',
  chaptersInPath = '',
  fontCjk = 'Hiragino Sans GB',
  fontLatin = 'Helvetica Neue',
  overwrite = false,
  fsMod = fs,
} = {}) {
  const irRaw = fsMod.readFileSync(irPath, 'utf8');
  let irDoc;
  try {
    irDoc = parseJsonStrict(irRaw, 'ir');
  } catch {
    throw makeSubError('SUB_IR_INVALID', 'IR 文件 JSON 损坏或非法');
  }
  validateBilingualIrForExport(irDoc);

  let normalizedChapters = null;
  if (chaptersInPath) {
    const chRaw = fsMod.readFileSync(chaptersInPath, 'utf8');
    const chDoc = parseJsonStrict(chRaw, 'chapters');
    normalizedChapters = validateAndNormalizeChapters(chDoc);
  }

  const absOutDir = assertSafeOutputPath(path.resolve(outDir), { label: 'out-dir', fsMod });

  const plan = [];
  if (irDoc.mode === 'bilingual') {
    const spokenIsZh = irDoc.spoken_track.language !== 'en';
    const zhCues = spokenIsZh ? irDoc.spoken_track.cues : irDoc.translation_track.cues;
    const enCues = spokenIsZh ? irDoc.translation_track.cues : irDoc.spoken_track.cues;
    plan.push({ name: `${prefix}.zh.srt`, content: renderSrt(zhCues) });
    plan.push({ name: `${prefix}.en.srt`, content: renderSrt(enCues) });
    plan.push({ name: `${prefix}.bilingual.srt`, content: renderBilingualSrt(irDoc) });
  } else if (irDoc.mode === 'zh-single') {
    plan.push({ name: `${prefix}.zh.srt`, content: renderSrt(irDoc.spoken_track.cues) });
  } else {
    plan.push({ name: `${prefix}.en.srt`, content: renderSrt(irDoc.spoken_track.cues) });
  }
  plan.push({ name: `${prefix}.ass`, content: renderAss(irDoc, { fontCjk, fontLatin }) });
  plan.push({ name: `${prefix}.remotion.json`, content: JSON.stringify(renderRemotionJson(irDoc), null, 2) + '\n' });
  if (normalizedChapters) {
    plan.push({ name: 'native-chapters.json', content: JSON.stringify(normalizedChapters, null, 2) + '\n' });
  }

  // 覆写前检查：全部目标与单语模式下可能清理的残留 .bilingual.srt 均无碰撞才落盘（零残留、零误删）
  const staleBi = irDoc.mode !== 'bilingual' ? path.join(absOutDir, `${prefix}.bilingual.srt`) : '';
  if (!overwrite) {
    for (const item of plan) {
      const dest = path.join(absOutDir, item.name);
      if (fsMod.existsSync(dest)) {
        throw makeSubError('SUB_OUTPUT_EXISTS', `目标导出文件已存在且未传 --overwrite：${item.name}`);
      }
    }
    if (staleBi && fsMod.existsSync(staleBi)) {
      throw makeSubError('SUB_OUTPUT_EXISTS', `目标目录已存在历史双语字幕且未传 --overwrite：${prefix}.bilingual.srt`);
    }
  }

  fsMod.mkdirSync(absOutDir, { recursive: true });

  // 单语模式仅在显式启用 --overwrite 时清理残留旧 .bilingual.srt
  if (overwrite && staleBi && fsMod.existsSync(staleBi)) {
    const stBi = fsMod.lstatSync(staleBi, { throwIfNoEntry: false });
    if (stBi && stBi.isFile() && !stBi.isSymbolicLink()) {
      fsMod.rmSync(staleBi, { force: true });
    }
  }

  const written = {};
  for (const item of plan) {
    const dest = path.join(absOutDir, item.name);
    writeAtomic(dest, item.content, fsMod);
    written[item.name] = dest;
  }

  return { mode: irDoc.mode, outDir: absOutDir, files: written };
}
