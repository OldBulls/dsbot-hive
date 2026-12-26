#!/usr/bin/env node
/**
 * dsbot-hive: 轨道 2 本机真机 E2E 验收脚本（真实 ffmpeg 合成 9:16/16:9 音视频 + 双语 IR + 原生章节 → 剪映/CapCut 便携草稿包 → 全量复验 + sanitize-scan）
 * 不纳入 core-tests.txt，仅供本机真机验收，绝不写入用户剪映默认草稿目录。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runCli as runDraftCli } from '../draft-export.mjs';
import { runCli as runSubCli } from '../bilingual-subtitles.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..', '..');

function runFfmpeg(args) {
  execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    shell: false,
  });
}

function makeEvidenceDir() {
  const custom = process.env.DE_E2E_OUT_DIR;
  if (custom) {
    fs.mkdirSync(custom, { recursive: true });
    return { dir: path.resolve(custom), keep: true };
  }
  return { dir: fs.mkdtempSync(path.join(os.tmpdir(), 'hive-de-e2e-')), keep: false };
}

function runScenario(baseDir, { name, aspect, width, height, target }) {
  const workDir = path.join(baseDir, name);
  fs.mkdirSync(workDir, { recursive: true });

  const clip1 = path.join(workDir, 'clip1.mp4');
  const clip2 = path.join(workDir, 'clip2.mp4');
  const voice = path.join(workDir, 'voice.wav');
  const bgm = path.join(workDir, 'bgm.mp3');

  runFfmpeg([
    '-f', 'lavfi', '-i', `color=c=#1e293b:s=${width}x${height}:r=30:d=3`,
    '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=3',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', clip1,
  ]);
  runFfmpeg([
    '-f', 'lavfi', '-i', `color=c=#0f172a:s=${width}x${height}:r=30:d=3`,
    '-f', 'lavfi', '-i', 'sine=frequency=520:sample_rate=48000:duration=3',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', clip2,
  ]);
  runFfmpeg([
    '-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=48000:duration=6',
    '-c:a', 'pcm_s16le', voice,
  ]);
  runFfmpeg([
    '-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=48000:duration=12',
    '-c:a', 'libmp3lame', '-b:a', '128k', bgm,
  ]);

  const spokenPath = path.join(workDir, 'spoken.json');
  const transPath = path.join(workDir, 'trans.json');
  const irPath = path.join(workDir, 'captions.ir.json');
  const chPath = path.join(workDir, 'chapters.json');

  fs.writeFileSync(spokenPath, JSON.stringify({
    schemaVersion: 1,
    language: 'zh',
    task: 'transcribe',
    segments: [
      { id: 'seg_0001', start: 0.0, end: 2.0, text: '欢迎来到双语草稿导出实测' },
      { id: 'seg_0002', start: 2.0, end: 4.0, text: '原声控轴绝不发生毫秒漂移' },
      { id: 'seg_0003', start: 4.0, end: 5.9, text: '导入剪映即可逐轨二次精修' },
    ],
  }, null, 2), 'utf8');
  fs.writeFileSync(transPath, JSON.stringify({
    translations: [
      { id: 'tr_001', ref_cue_id: 'seg_0001', text: 'Welcome to bilingual draft export' },
      { id: 'tr_002', ref_cue_ids: ['seg_0002', 'seg_0003'], text: 'Zero drift clock ready for pro edit' },
    ],
  }, null, 2), 'utf8');
  fs.writeFileSync(chPath, JSON.stringify({
    chapters: [
      { start_s: 0, title: '开场概览' },
      { start_s: 3.0, title: '轨道精修说明' },
    ],
  }, null, 2), 'utf8');

  const comp = runSubCli([
    'compile',
    '--spoken', spokenPath,
    '--translation', transPath,
    '--mode', 'bilingual',
    '--aspect', aspect,
    '--out', irPath,
    '--overwrite',
    '--json',
  ]);
  assert.equal(comp.exitCode, 0, JSON.stringify(comp));

  const outDraftDir = path.join(workDir, `draft-${target}-${aspect.replace(':', 'x')}`);
  const built = runDraftCli([
    'build',
    '--video', clip1,
    '--video', clip2,
    '--audio', voice,
    '--mute-video-audio',
    '--bgm', bgm,
    '--bgm-volume', '0.18',
    '--bgm-fade-in-ms', '500',
    '--bgm-fade-out-ms', '1200',
    '--captions-ir', irPath,
    '--chapters', chPath,
    '--target', target,
    '--name', `e2e-${name}`,
    '--out-dir', outDraftDir,
    '--overwrite',
    '--json',
  ]);
  assert.equal(built.exitCode, 0, JSON.stringify(built));
  assert.equal(built.invariants.spoken_clock_drift_ms, 0);
  assert.equal(built.tracksSummary.video_segments, 2);
  assert.equal(built.tracksSummary.voiceover_segments, 1);
  assert.equal(built.tracksSummary.bgm_segments, 1);
  assert.equal(built.tracksSummary.spoken_text_cues, 3);
  assert.equal(built.tracksSummary.translation_text_cues, 2);

  const val = runDraftCli([
    'validate',
    '--draft-dir', outDraftDir,
    '--expected-ir', irPath,
    '--verify-media',
    '--strict-portable',
    '--json',
  ]);
  assert.equal(val.exitCode, 0, JSON.stringify(val));
  assert.equal(val.spokenClockDriftMs, 0);
  assert.equal(val.verifiedMedia, true);

  const scan = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'sanitize-scan.mjs'), '--root', outDraftDir, '--json'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(scan.status, 0, scan.stderr || scan.stdout);
  assert.equal(JSON.parse(scan.stdout).hitCount, 0);

  return {
    name,
    target,
    aspect,
    draftDir: outDraftDir,
    durationUs: built.durationUs,
    spokenClockDriftMs: val.spokenClockDriftMs,
    mediaAssetCount: val.mediaAssetCount,
    sanitizeHits: 0,
  };
}

const { dir, keep } = makeEvidenceDir();
try {
  const probe = runDraftCli(['probe', '--json']);
  assert.equal(probe.exitCode, 0);
  assert.equal(probe.ffprobe.available, true, '本机 E2E 需要可用 ffprobe');

  const r1 = runScenario(dir, { name: 'portrait-9x16-jianying', aspect: '9:16', width: 1080, height: 1920, target: 'jianying' });
  const r2 = runScenario(dir, { name: 'landscape-16x9-capcut', aspect: '16:9', width: 1920, height: 1080, target: 'capcut' });

  const summary = { ok: true, scenariosPassed: 2, probe, results: [r1, r2] };
  if (keep) {
    fs.writeFileSync(path.join(dir, 'e2e-summary.json'), JSON.stringify(summary, null, 2) + '\n', 'utf8');
  }
  process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
} finally {
  if (!keep) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
