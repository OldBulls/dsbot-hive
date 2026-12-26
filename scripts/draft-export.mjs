#!/usr/bin/env node
/**
 * dsbot-hive: 纯 Node.js 零依赖轻量化「剪映 / CapCut 草稿导出（draft-export）」CLI（probe / build / validate）
 * 退出码：0=成功，1=业务/校验/零漂移/外源保护阻断，2=参数或路径非法，3=缺 ffprobe
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertSafeDraftPath,
  makeDeError,
  probeDraftClients,
} from './lib/draft-export/probe.mjs';
import { buildDraftBundle } from './lib/draft-export/builder.mjs';
import { validateDraftDir } from './lib/draft-export/validator.mjs';

export const PROBE_ALLOWED_FLAGS = new Set(['target', 'drafts-root', 'ffprobe-bin', 'json', 'help', 'h']);
export const BUILD_ALLOWED_FLAGS = new Set([
  'video',
  'clips-json',
  'out-dir',
  'install-to-drafts',
  'drafts-root',
  'target',
  'name',
  'aspect',
  'fps',
  'audio',
  'voice-volume',
  'mute-video-audio',
  'bgm',
  'bgm-volume',
  'bgm-fade-in-ms',
  'bgm-fade-out-ms',
  'bgm-loop',
  'captions-ir',
  'srt',
  'chapters',
  'ffprobe-bin',
  'overwrite',
  'json',
  'help',
  'h',
]);
export const VALIDATE_ALLOWED_FLAGS = new Set([
  'draft-dir',
  'expected-ir',
  'verify-media',
  'ffprobe-bin',
  'strict-portable',
  'json',
  'help',
  'h',
]);

const BOOL_FLAGS = new Set([
  'install-to-drafts',
  'mute-video-audio',
  'bgm-loop',
  'overwrite',
  'verify-media',
  'strict-portable',
  'json',
  'help',
  'h',
]);
const REPEATABLE_FLAGS = new Set(['video']);

export const ALL_18_DE_ERROR_CODES = Object.freeze([
  'DE_BAD_ARGS',
  'DE_UNKNOWN_FLAG',
  'DE_UNSAFE_PATH',
  'DE_SYMLINK_FORBIDDEN',
  'DE_INPUT_NOT_FOUND',
  'DE_FFPROBE_MISSING',
  'DE_MEDIA_PROBE_FAILED',
  'DE_CAPTIONS_INVALID',
  'DE_CAPTION_MULTILINE',
  'DE_CAPTION_OVERLAP',
  'DE_SPOKEN_CLOCK_DRIFT',
  'DE_TIMELINE_OUT_OF_BOUNDS',
  'DE_CHAPTERS_INVALID',
  'DE_DRAFTS_ROOT_UNAVAILABLE',
  'DE_OUTPUT_EXISTS',
  'DE_FOREIGN_DRAFT_PROTECTED',
  'DE_ENCRYPTED_DRAFT_UNSUPPORTED',
  'DE_DRAFT_VALIDATION_FAILED',
]);

function usageText() {
  return [
    '用法：',
    '  node scripts/draft-export.mjs probe [--target auto|jianying|capcut] [--drafts-root <dir>] [--ffprobe-bin <path>] [--json]',
    '  node scripts/draft-export.mjs build (--video <clip.mp4>... | --clips-json <clips.json>) (--out-dir <dir> | --install-to-drafts [--drafts-root <dir>]) [--target jianying|capcut] [--name <title>] [--aspect 9:16|16:9|1:1|4:5] [--fps 30|60|30000/1001] [--audio <voice>] [--voice-volume 1.0] [--mute-video-audio] [--bgm <bgm>] [--bgm-volume 0.18] [--bgm-fade-in-ms 500] [--bgm-fade-out-ms 1200] [--bgm-loop] [--captions-ir <ir.json> | --srt <sub.srt>] [--chapters <native-chapters.json>] [--ffprobe-bin <path>] [--overwrite] [--json]',
    '  node scripts/draft-export.mjs validate --draft-dir <dir> [--expected-ir <ir.json>] [--verify-media] [--ffprobe-bin <path>] [--strict-portable] [--json]',
  ].join('\n');
}

export function parseDraftFlags(restArgv, allowedSet) {
  const flags = {};
  for (let i = 0; i < restArgv.length; i++) {
    const tok = restArgv[i];
    if (tok === '-h') {
      flags.h = true;
      continue;
    }
    if (!tok.startsWith('--') || tok.length <= 2) {
      throw makeDeError('DE_BAD_ARGS', `非法位置参数：${tok}`, 2);
    }
    const eq = tok.indexOf('=');
    const name = eq === -1 ? tok.slice(2) : tok.slice(2, eq);
    if (!allowedSet.has(name)) {
      throw makeDeError('DE_UNKNOWN_FLAG', `未知参数 --${name}`, 2);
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
      if (i + 1 >= restArgv.length) {
        throw makeDeError('DE_BAD_ARGS', `参数 --${name} 缺少取值`, 2);
      }
      val = restArgv[++i];
    }
    if (REPEATABLE_FLAGS.has(name)) {
      if (!Array.isArray(flags[name])) flags[name] = [];
      flags[name].push(val);
    } else {
      flags[name] = val;
    }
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
  if (!sub || sub === '--help' || sub === '-h') {
    return { ok: true, exitCode: 0, help: usageText() };
  }

  const allowedMap = {
    probe: PROBE_ALLOWED_FLAGS,
    build: BUILD_ALLOWED_FLAGS,
    validate: VALIDATE_ALLOWED_FLAGS,
  };
  if (!Object.prototype.hasOwnProperty.call(allowedMap, sub)) {
    return { ok: false, exitCode: 2, code: 'DE_BAD_ARGS', message: `未知子命令：${sub}` };
  }

  try {
    const flags = parseDraftFlags(argv.slice(1), allowedMap[sub]);
    if (flags.help || flags.h) {
      return { ok: true, exitCode: 0, help: usageText() };
    }
    const cwd = deps.cwd || process.cwd();

    if (sub === 'probe') {
      const target = flags.target || 'auto';
      if (!['auto', 'jianying', 'capcut'].includes(target)) {
        throw makeDeError('DE_BAD_ARGS', `非法 --target：${target}`, 2);
      }
      const draftsRoot = flags['drafts-root'] ? assertSafeDraftPath(flags['drafts-root'], 'drafts-root', { cwd }) : '';
      const ffprobeBin = flags['ffprobe-bin'] ? assertSafeDraftPath(flags['ffprobe-bin'], 'ffprobe-bin', { cwd }) : '';
      const res = probeDraftClients({
        target,
        draftsRoot,
        ffprobeBin,
        fsMod: deps.fsMod,
        execFileSyncFn: deps.execFileSyncFn,
        platform: deps.platform,
        env: deps.env,
        homedir: deps.homedir,
      });
      return { ...res, exitCode: 0, action: 'probe' };
    }

    if (sub === 'build') {
      const res = buildDraftBundle(
        {
          videos: flags.video || [],
          clipsJson: flags['clips-json'] || '',
          outDir: flags['out-dir'] || '',
          installToDrafts: Boolean(flags['install-to-drafts']),
          draftsRoot: flags['drafts-root'] || '',
          target: flags.target || 'jianying',
          name: flags.name || '',
          aspect: flags.aspect || '',
          fps: flags.fps || '',
          audio: flags.audio || '',
          voiceVolume: flags['voice-volume'],
          muteVideoAudio: Boolean(flags['mute-video-audio']),
          bgm: flags.bgm || '',
          bgmVolume: flags['bgm-volume'],
          bgmFadeInMs: flags['bgm-fade-in-ms'],
          bgmFadeOutMs: flags['bgm-fade-out-ms'],
          bgmLoop: Boolean(flags['bgm-loop']),
          captionsIr: flags['captions-ir'] || '',
          srt: flags.srt || '',
          chapters: flags.chapters || '',
          ffprobeBin: flags['ffprobe-bin'] || '',
          overwrite: Boolean(flags.overwrite),
        },
        deps,
      );
      return { ...res, exitCode: 0, action: 'build' };
    }

    if (sub === 'validate') {
      if (!flags['draft-dir']) {
        throw makeDeError('DE_BAD_ARGS', 'validate 必须提供 --draft-dir', 2);
      }
      const draftDir = assertSafeDraftPath(flags['draft-dir'], 'draft-dir', { cwd });
      const expectedIr = flags['expected-ir'] ? assertSafeDraftPath(flags['expected-ir'], 'expected-ir', { cwd }) : '';
      const ffprobeBin = flags['ffprobe-bin'] ? assertSafeDraftPath(flags['ffprobe-bin'], 'ffprobe-bin', { cwd }) : '';
      const res = validateDraftDir(draftDir, {
        expectedIrPath: expectedIr,
        verifyMedia: Boolean(flags['verify-media']),
        ffprobeBin,
        strictPortable: Boolean(flags['strict-portable']),
        fsMod: deps.fsMod,
        execFileSyncFn: deps.execFileSyncFn,
      });
      return { ...res, exitCode: 0, action: 'validate' };
    }
  } catch (err) {
    return {
      ok: false,
      exitCode: Number.isInteger(err?.exitCode) ? err.exitCode : 1,
      code: err?.code || 'DE_BAD_ARGS',
      message: err?.message || String(err),
    };
  }

  return { ok: false, exitCode: 2, code: 'DE_BAD_ARGS', message: '参数错误' };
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
