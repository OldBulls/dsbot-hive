#!/usr/bin/env node
/**
 * dsbot-hive: 纯 Node.js 零依赖确定性中英双语字幕工具链 CLI（probe-fonts / compile / export / burn）
 * 退出码：0=成功，1=业务/排版/字体/烧录门禁阻断，2=参数或路径非法，3=缺 ffmpeg >=5.1 或 libass 滤镜
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileSubtitles, makeSubError } from './lib/subtitles/ir-builder.mjs';
import { exportSubtitleBundle } from './lib/subtitles/exporters.mjs';
import {
  assertNotSamePhysicalFile,
  assertRegularFileNoSymlink,
  assertSafeCliPath,
  assertSafeOutputPath,
  burnAssToVideo,
  probeFfmpegAndLibass,
  probeFonts,
} from './lib/subtitles/ffmpeg-burn.mjs';

export const PROBE_FONTS_ALLOWED_FLAGS = new Set(['fontsdir', 'aspect', 'ffmpeg-bin', 'json', 'help', 'h']);
export const COMPILE_ALLOWED_FLAGS = new Set([
  'spoken', 'out', 'mode', 'aspect', 'spoken-lang', 'translation', 'target-lang',
  'fps', 'duration-sec', 'allow-overflow-draft', 'overwrite', 'json', 'help', 'h',
]);
export const EXPORT_ALLOWED_FLAGS = new Set([
  'ir', 'out-dir', 'prefix', 'chapters-in', 'fontsdir', 'font-cjk', 'font-latin',
  'overwrite', 'json', 'help', 'h',
]);
export const BURN_ALLOWED_FLAGS = new Set([
  'video', 'ass', 'out', 'fontsdir', 'crf', 'ffmpeg-bin', 'ffprobe-bin',
  'timeout-ms', 'overwrite', 'json', 'help', 'h',
]);

const BOOL_FLAGS = new Set(['allow-overflow-draft', 'overwrite', 'json', 'help', 'h']);

export const ALL_18_SUB_ERROR_CODES = Object.freeze([
  'SUB_BAD_ARGS',
  'SUB_UNKNOWN_FLAG',
  'SUB_UNSAFE_PATH',
  'SUB_SAME_IN_OUT',
  'SUB_INPUT_NOT_FOUND',
  'SUB_INVALID_JSON_OR_SRT',
  'SUB_ASR_TRANSLATE_REJECTED',
  'SUB_EMPTY_SPOKEN_TRACK',
  'SUB_TRANSLATION_MISSING',
  'SUB_CLOCK_DRIFT_DETECTED',
  'SUB_COMPILE_OVERFLOW',
  'SUB_IR_INVALID',
  'SUB_CHAPTERS_INVALID',
  'SUB_OUTPUT_EXISTS',
  'SUB_CJK_FONT_MISSING',
  'SUB_FFMPEG_MISSING',
  'SUB_FFMPEG_LIBASS_MISSING',
  'SUB_BURN_OR_VERIFY_FAILED',
]);

function usageText() {
  return [
    '用法：',
    '  node scripts/bilingual-subtitles.mjs probe-fonts [--fontsdir <dir>] [--aspect 9:16|16:9] [--ffmpeg-bin <path>] [--json]',
    '  node scripts/bilingual-subtitles.mjs compile --spoken <asr.json|spoken.srt|spoken.ir.json> --out <captions.ir.json> [--mode zh-single|en-single|bilingual] [--aspect 9:16|16:9|1:1|4:5] [--translation <trans.json|.srt>] [--target-lang en|zh] [--fps 30|30000/1001] [--allow-overflow-draft] [--overwrite] [--json]',
    '  node scripts/bilingual-subtitles.mjs export --ir <captions.ir.json> --out-dir <dir> [--prefix captions] [--chapters-in <chapters.json>] [--fontsdir <dir>] [--font-cjk <name>] [--font-latin <name>] [--overwrite] [--json]',
    '  node scripts/bilingual-subtitles.mjs burn --video <source.mp4> --ass <captions.ass> --out <burned.mp4> [--fontsdir <dir>] [--crf 18] [--ffmpeg-bin <path>] [--ffprobe-bin <path>] [--timeout-ms 600000] [--overwrite] [--json]',
  ].join('\n');
}

function parseSubFlags(restArgv, allowedSet) {
  const flags = {};
  for (let i = 0; i < restArgv.length; i++) {
    const tok = restArgv[i];
    if (tok === '-h') {
      flags.h = true;
      continue;
    }
    if (!tok.startsWith('--') || tok.length <= 2) {
      throw makeSubError('SUB_BAD_ARGS', `非法位置参数：${tok}`, 2);
    }
    const eq = tok.indexOf('=');
    const name = eq === -1 ? tok.slice(2) : tok.slice(2, eq);
    if (!allowedSet.has(name)) {
      throw makeSubError('SUB_UNKNOWN_FLAG', `未知参数 --${name}`, 2);
    }
    if (BOOL_FLAGS.has(name)) {
      if (eq !== -1) {
        const v = tok.slice(eq + 1).toLowerCase();
        flags[name] = v !== 'false' && v !== '0';
      } else {
        flags[name] = true;
      }
      continue;
    }
    let val;
    if (eq !== -1) {
      val = tok.slice(eq + 1);
    } else {
      if (i + 1 >= restArgv.length) throw makeSubError('SUB_BAD_ARGS', `参数 --${name} 缺少取值`, 2);
      val = restArgv[++i];
    }
    flags[name] = val;
  }
  return flags;
}

function emit(payload, asJson) {
  if (asJson) {
    process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
  } else if (payload.ok) {
    process.stdout.write((payload.message || JSON.stringify(payload)) + '\n');
  } else {
    process.stderr.write(`[${payload.code || 'ERROR'}] ${payload.message || '执行失败'}\n`);
  }
}

export function runCli(argv = process.argv.slice(2), deps = {}) {
  const sub = argv[0];
  const asJson = argv.includes('--json');
  if (!sub || sub === '--help' || sub === '-h') {
    return { ok: true, exitCode: 0, help: usageText() };
  }

  const allowedMap = {
    'probe-fonts': PROBE_FONTS_ALLOWED_FLAGS,
    compile: COMPILE_ALLOWED_FLAGS,
    export: EXPORT_ALLOWED_FLAGS,
    burn: BURN_ALLOWED_FLAGS,
  };
  if (!Object.prototype.hasOwnProperty.call(allowedMap, sub)) {
    return { ok: false, exitCode: 2, code: 'SUB_BAD_ARGS', message: `未知子命令：${sub}` };
  }

  try {
    const flags = parseSubFlags(argv.slice(1), allowedMap[sub]);
    if (flags.help || flags.h) {
      return { ok: true, exitCode: 0, help: usageText() };
    }
    const fsMod = deps.fsMod || fs;

    if (sub === 'probe-fonts') {
      const aspect = flags.aspect || '9:16';
      if (!['9:16', '16:9', '1:1', '4:5'].includes(aspect)) {
        throw makeSubError('SUB_BAD_ARGS', `非法 --aspect：${aspect}`, 2);
      }
      const fontsdir = flags.fontsdir ? assertSafeCliPath(flags.fontsdir, 'fontsdir') : '';
      const ffmpegBin = flags['ffmpeg-bin'] ? assertSafeCliPath(flags['ffmpeg-bin'], 'ffmpeg-bin') : '';
      const fontInfo = probeFonts({ fontsdir, fsMod, execFn: deps.execFn });
      const ffmpegInfo = probeFfmpegAndLibass({ ffmpegBin, fsMod, execFn: deps.execFn });
      return {
        ok: true,
        exitCode: 0,
        action: 'probe-fonts',
        aspect,
        fonts: fontInfo,
        ffmpeg: ffmpegInfo,
      };
    }

    if (sub === 'compile') {
      if (!flags.spoken || !flags.out) {
        throw makeSubError('SUB_BAD_ARGS', 'compile 必须提供 --spoken 与 --out', 2);
      }
      const spokenAbs = assertSafeCliPath(flags.spoken, 'spoken');
      const outAbs = assertSafeOutputPath(assertSafeCliPath(flags.out, 'out'), { label: 'out', fsMod });
      if (path.extname(outAbs).toLowerCase() !== '.json') {
        throw makeSubError('SUB_BAD_ARGS', '--out 必须为 .json 文件', 2);
      }
      const mode = flags.mode || 'zh-single';
      if (!['zh-single', 'en-single', 'bilingual'].includes(mode)) {
        throw makeSubError('SUB_BAD_ARGS', `非法 --mode：${mode}`, 2);
      }
      const aspect = flags.aspect || '9:16';
      if (!['9:16', '16:9', '1:1', '4:5'].includes(aspect)) {
        throw makeSubError('SUB_BAD_ARGS', `非法 --aspect：${aspect}`, 2);
      }
      const spokenLang = flags['spoken-lang'] || 'auto';
      if (!['auto', 'zh', 'en', 'mixed'].includes(spokenLang)) {
        throw makeSubError('SUB_BAD_ARGS', `非法 --spoken-lang：${spokenLang}`, 2);
      }
      let durationSec = null;
      if (flags['duration-sec'] !== undefined) {
        durationSec = Number(flags['duration-sec']);
        if (!Number.isFinite(durationSec) || durationSec <= 0) {
          throw makeSubError('SUB_BAD_ARGS', `非法 --duration-sec：${flags['duration-sec']}`, 2);
        }
      }

      assertNotSamePhysicalFile(spokenAbs, outAbs, fsMod);
      assertRegularFileNoSymlink(spokenAbs, 'spoken', fsMod);

      let transAbs = '';
      if (flags.translation) {
        transAbs = assertSafeCliPath(flags.translation, 'translation');
        assertNotSamePhysicalFile(transAbs, outAbs, fsMod);
        assertRegularFileNoSymlink(transAbs, 'translation', fsMod);
      }

      if (!flags.overwrite && fsMod.existsSync(outAbs)) {
        throw makeSubError('SUB_OUTPUT_EXISTS', `目标文件已存在且未传 --overwrite：${path.basename(outAbs)}`, 1);
      }

      const res = compileSubtitles({
        spokenPath: spokenAbs,
        translationPath: transAbs,
        mode,
        aspectRatio: aspect,
        spokenLang,
        targetLang: flags['target-lang'] || '',
        fps: flags.fps || '30',
        durationSec,
        allowOverflowDraft: Boolean(flags['allow-overflow-draft']),
        fsMod,
      });

      fsMod.mkdirSync(path.dirname(outAbs), { recursive: true });
      const tmp = path.join(path.dirname(outAbs), `.sub-ir-${process.pid}-${Date.now()}.tmp`);
      try {
        fsMod.writeFileSync(tmp, JSON.stringify(res.ir, null, 2) + '\n', 'utf8');
        fsMod.renameSync(tmp, outAbs);
      } catch (e) {
        try { fsMod.rmSync(tmp, { force: true }); } catch { /* ignore */ }
        throw e;
      }

      return {
        ok: true,
        exitCode: 0,
        action: 'compile',
        outPath: outAbs,
        mode: res.ir.mode,
        aspectRatio: res.ir.aspect_ratio,
        spokenCueCount: res.ir.spoken_track.cues.length,
        translationCueCount: res.ir.translation_track.cues.length,
        baselineCuesSha256: res.ir.spoken_track.baseline_cues_sha256,
        overflowCount: res.ir.diagnostics.overflow_cues.length,
        frozenIrInherited: res.isFrozenIrInput,
      };
    }

    if (sub === 'export') {
      if (!flags.ir || !flags['out-dir']) {
        throw makeSubError('SUB_BAD_ARGS', 'export 必须提供 --ir 与 --out-dir', 2);
      }
      const irAbs = assertSafeCliPath(flags.ir, 'ir');
      const outDirAbs = assertSafeOutputPath(assertSafeCliPath(flags['out-dir'], 'out-dir'), { label: 'out-dir', fsMod });
      assertRegularFileNoSymlink(irAbs, 'ir', fsMod);
      let chaptersAbs = '';
      if (flags['chapters-in']) {
        chaptersAbs = assertSafeCliPath(flags['chapters-in'], 'chapters-in');
        assertRegularFileNoSymlink(chaptersAbs, 'chapters-in', fsMod);
      }
      const fontsdirAbs = flags.fontsdir ? assertSafeCliPath(flags.fontsdir, 'fontsdir') : '';
      const prefix = flags.prefix || 'captions';
      if (!/^[A-Za-z0-9._-]+$/.test(prefix)) {
        throw makeSubError('SUB_BAD_ARGS', `非法 --prefix：${prefix}`, 2);
      }

      const fontInfo = probeFonts({
        fontsdir: fontsdirAbs,
        fontCjk: flags['font-cjk'] || '',
        fontLatin: flags['font-latin'] || '',
        fsMod,
        execFn: deps.execFn,
      });

      const exp = exportSubtitleBundle({
        irPath: irAbs,
        outDir: outDirAbs,
        prefix,
        chaptersInPath: chaptersAbs,
        fontCjk: fontInfo.selectedCjk || 'Noto Sans CJK SC',
        fontLatin: fontInfo.selectedLatin || 'Arial',
        overwrite: Boolean(flags.overwrite),
        fsMod,
      });
      return { ok: true, exitCode: 0, action: 'export', ...exp, fonts: { cjk: fontInfo.selectedCjk, latin: fontInfo.selectedLatin } };
    }

    if (sub === 'burn') {
      if (!flags.video || !flags.ass || !flags.out) {
        throw makeSubError('SUB_BAD_ARGS', 'burn 必须提供 --video、--ass 与 --out', 2);
      }
      const videoAbs = assertSafeCliPath(flags.video, 'video');
      const assAbs = assertSafeCliPath(flags.ass, 'ass');
      const outAbs = assertSafeOutputPath(assertSafeCliPath(flags.out, 'out'), { label: 'out', fsMod });
      const fontsdirAbs = flags.fontsdir ? assertSafeCliPath(flags.fontsdir, 'fontsdir') : '';
      const ffmpegBin = flags['ffmpeg-bin'] ? assertSafeCliPath(flags['ffmpeg-bin'], 'ffmpeg-bin') : '';
      const ffprobeBin = flags['ffprobe-bin'] ? assertSafeCliPath(flags['ffprobe-bin'], 'ffprobe-bin') : '';
      const crf = flags.crf !== undefined ? Number(flags.crf) : 18;
      if (!Number.isInteger(crf) || crf < 0 || crf > 51) {
        throw makeSubError('SUB_BAD_ARGS', `非法 --crf：${flags.crf}`, 2);
      }
      const timeoutMs = flags['timeout-ms'] !== undefined ? Number(flags['timeout-ms']) : 600000;
      if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 3600000) {
        throw makeSubError('SUB_BAD_ARGS', `非法 --timeout-ms：${flags['timeout-ms']}`, 2);
      }

      const burnRes = burnAssToVideo({
        videoPath: videoAbs,
        assPath: assAbs,
        outPath: outAbs,
        fontsdir: fontsdirAbs,
        crf,
        ffmpegBin,
        ffprobeBin,
        timeoutMs,
        overwrite: Boolean(flags.overwrite),
        fsMod,
        execFn: deps.execFn,
      });
      return { ok: true, exitCode: 0, action: 'burn', ...burnRes };
    }
  } catch (err) {
    return {
      ok: false,
      exitCode: Number.isInteger(err?.exitCode) ? err.exitCode : 1,
      code: err?.code || 'SUB_BAD_ARGS',
      message: err?.message || String(err),
      ...(err?.overflowCues ? { overflowCues: err.overflowCues } : {}),
    };
  }
  return { ok: false, exitCode: 2, code: 'SUB_BAD_ARGS', message: '参数错误' };
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const asJson = process.argv.includes('--json');
  const res = runCli(process.argv.slice(2));
  if (res.help) {
    process.stdout.write(res.help + '\n');
    process.exit(0);
  }
  emit(res, asJson);
  process.exit(res.exitCode);
}
