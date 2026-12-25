/**
 * dsbot-hive 2.18.0: 轨道 2 本机真机端到端验收脚本（BS-A17 / BS-A18）
 * 严格要求：
 * - 零下载、零安装：复用本机已缓存 faster-whisper + FFmpeg >= 5.1 + director-cut-studio v0.7.0 video-qc；
 * - 缺缓存、缺模型或缺工具直接 assert.fail 退出 1，严禁 skip 假绿；
 * - 严禁入 core-tests.txt，在 incremental-verify.mjs 中独立分流为 node --check 语法检。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { inspectLocal } from '../lib/local-asr.mjs';
import { probeFfmpegAndLibass } from '../lib/subtitles/ffmpeg-burn.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ASR_CLI = path.join(ROOT, 'scripts', 'local-transcribe.mjs');
const SUB_CLI = path.join(ROOT, 'scripts', 'bilingual-subtitles.mjs');
const DCS_DIR = process.env.DCS_V070_DIR || path.resolve(ROOT, '..', 'work-dcs');
const VQC_CLI = path.join(DCS_DIR, 'scripts', 'video-qc.mjs');
const EVIDENCE_DIR = process.env.BILINGUAL_E2E_EVIDENCE_DIR || '';

function runNode(script, args) {
  const r = spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    cwd: ROOT,
    windowsHide: true,
    timeout: 600000,
  });
  return r;
}

function synthesizeSpeechVideo(ffmpegBin, { text, voice, existingAudio = '', outMp4, width, height, tmpDir }) {
  const aiff = existingAudio && fs.existsSync(existingAudio)
    ? existingAudio
    : path.join(tmpDir, `${path.basename(outMp4, '.mp4')}.aiff`);
  const wav = path.join(tmpDir, `${path.basename(outMp4, '.mp4')}.wav`);
  if (!existingAudio || !fs.existsSync(existingAudio)) {
    // macOS 原生 say 合成清晰真实人声（零网络、零模型下载）
    execFileSync('say', ['-v', voice, '-o', aiff, text], { windowsHide: true, timeout: 30000 });
  }
  // 归一化响度至约 -15.2 LUFS、真峰值 <= -1.5 dBTP 并合成合规 MP4（适配 video-qc studio 档）
  execFileSync(
    ffmpegBin,
    [
      '-nostdin', '-y', '-v', 'error',
      '-i', aiff,
      '-af', 'loudnorm=I=-15.2:TP=-1.5:LRA=7,aresample=48000',
      '-ac', '2', '-ar', '48000',
      wav,
    ],
    { windowsHide: true, timeout: 60000 },
  );
  const wavPcmSec = Math.max(0, (fs.statSync(wav).size - 44) / (48000 * 2 * 2));
  assert.ok(wavPcmSec >= 0.5, `测试音频过短（${wavPcmSec.toFixed(2)}s），请提供真实语音样本或运行在非沙箱语音服务环境`);
  const durRaw = execFileSync(
    path.join(path.dirname(ffmpegBin), 'ffprobe'),
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nk=1:nw=1', wav],
    { encoding: 'utf8', windowsHide: true },
  ).trim();
  const parsedDur = Number(durRaw);
  const dur = Math.max(1.5, (Number.isFinite(parsedDur) && parsedDur > 0 ? parsedDur : wavPcmSec) + 0.1);
  execFileSync(
    ffmpegBin,
    [
      '-nostdin', '-y', '-v', 'error',
      '-f', 'lavfi', '-i', `color=c=0x2d4a6e:s=${width}x${height}:r=30:d=${dur.toFixed(3)}`,
      '-i', wav,
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '128k',
      '-shortest', '-movflags', '+faststart',
      outMp4,
    ],
    { windowsHide: true, timeout: 60000 },
  );
  return dur;
}

test('BS-A17: 本机离线 faster-whisper 英文词级转写 -> en-single baseline -> 英中双语烧录 -> video-qc v0.7.0 终验', (t) => {
  const tools = probeFfmpegAndLibass();
  assert.equal(tools.ok, true, `缺少 FFmpeg >= 5.1 / libass：${JSON.stringify(tools)}`);
  assert.ok(fs.existsSync(VQC_CLI), `缺少 director-cut-studio v0.7.0 video-qc.mjs：${VQC_CLI}`);

  const { report } = inspectLocal({ engine: 'faster-whisper', model: 'small' });
  assert.equal(report.readyToTry, true, `本机未就绪离线 faster-whisper 缓存：${JSON.stringify(report)}`);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-a17-e2e-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const srcMp4 = path.join(tmp, 'en-src.mp4');
  const enAudio = process.env.E2E_EN_AUDIO || (EVIDENCE_DIR ? path.join(EVIDENCE_DIR, 'sample-en.aiff') : '');
  synthesizeSpeechVideo(tools.ffmpeg, {
    text: 'Verify every preview keyframe first, then click export.',
    voice: 'Samantha',
    existingAudio: enAudio,
    outMp4: srcMp4,
    width: 1920,
    height: 1080,
    tmpDir: tmp,
  });

  // 1) 本机离线 faster-whisper 英文词级转写（0 下载，复用已缓存模型）
  const asrJson = path.join(tmp, 'asr.en.json');
  const rAsr = runNode(ASR_CLI, [
    'run', srcMp4,
    '--engine', 'faster-whisper',
    '--model', 'small',
    '--language', 'en',
    '--word-timestamps',
    '--out', asrJson,
    '--json',
  ]);
  assert.equal(rAsr.status, 0, rAsr.stdout || rAsr.stderr);
  const asrOut = JSON.parse(rAsr.stdout);
  assert.equal(asrOut.ok, true);
  assert.equal(asrOut.engine, 'faster-whisper');
  assert.equal(asrOut.verified, true);
  const asrDoc = JSON.parse(fs.readFileSync(asrJson, 'utf8'));
  assert.equal(asrDoc.timeUnit, 'seconds');
  assert.equal(asrDoc.task, 'transcribe');
  assert.equal(asrDoc.translateToEn, false);
  assert.ok(asrDoc.segments.length >= 1);
  assert.equal(asrDoc.segments[0].id, 'seg_0001');
  assert.ok(Array.isArray(asrDoc.segments[0].words) && asrDoc.segments[0].words.length >= 3);

  // 2) 阶段 A：编译冻结 en-single 原声基准 IR
  const spokenIr = path.join(tmp, 'spoken.en.ir.json');
  const rSp = runNode(SUB_CLI, [
    'compile', '--spoken', asrJson, '--mode', 'en-single', '--aspect', '16:9', '--spoken-lang', 'en', '--out', spokenIr, '--overwrite', '--json',
  ]);
  assert.equal(rSp.status, 0, rSp.stdout || rSp.stderr);

  // 3) 阶段 B：继承冻结原声 IR 注入中文译文编译英中双语 IR
  const transJson = path.join(tmp, 'trans.zh.json');
  const spDoc = JSON.parse(fs.readFileSync(spokenIr, 'utf8'));
  const parentIds = [...new Set(spDoc.spoken_track.cues.map((c) => c.parent_id || c.id))];
  fs.writeFileSync(
    transJson,
    JSON.stringify({ translations: parentIds.map((pid) => ({ ref_id: pid, text: '先核对预览关键帧再点击导出' })) }),
  );
  const biIr = path.join(tmp, 'bi.en.ir.json');
  const rBi = runNode(SUB_CLI, [
    'compile', '--spoken', spokenIr, '--mode', 'bilingual', '--aspect', '16:9', '--translation', transJson, '--target-lang', 'zh', '--out', biIr, '--overwrite', '--json',
  ]);
  assert.equal(rBi.status, 0, rBi.stdout || rBi.stderr);

  // 4) 导出与真烧录
  const expDir = path.join(tmp, 'exp');
  const rExp = runNode(SUB_CLI, ['export', '--ir', biIr, '--out-dir', expDir, '--overwrite', '--json']);
  assert.equal(rExp.status, 0, rExp.stdout || rExp.stderr);

  const burnedMp4 = path.join(tmp, 'burned-en-bi.mp4');
  const rBurn = runNode(SUB_CLI, ['burn', '--video', srcMp4, '--ass', path.join(expDir, 'captions.ass'), '--out', burnedMp4, '--overwrite', '--json']);
  assert.equal(rBurn.status, 0, rBurn.stdout || rBurn.stderr);

  // 5) 直通 director-cut-studio v0.7.0 video-qc inspect + verify
  const qcReport = path.join(tmp, 'qc-en.json');
  const rInspect = runNode(VQC_CLI, [
    'inspect', '--video', burnedMp4, '--aspect-ratio', '16:9',
    '--subtitles', biIr, '--subtitle-mode', 'bilingual', '--spoken-baseline', spokenIr,
    '--require-faststart', '--out', qcReport, '--json',
  ]);
  assert.equal(rInspect.status, 0, rInspect.stdout || rInspect.stderr);
  const ins = JSON.parse(rInspect.stdout);
  assert.equal(ins.report.verdict, 'pass');
  assert.equal(ins.report.subtitles.mode, 'bilingual');
  assert.equal(ins.report.subtitles.spoken_clock_drift_ms, 0);

  const rVerify = runNode(VQC_CLI, ['verify', '--report', qcReport, '--video', burnedMp4, '--require-faststart', '--json']);
  assert.equal(rVerify.status, 0, rVerify.stdout || rVerify.stderr);

  if (EVIDENCE_DIR) {
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
    fs.copyFileSync(asrJson, path.join(EVIDENCE_DIR, 'bs-a17-asr.en.json'));
    fs.copyFileSync(biIr, path.join(EVIDENCE_DIR, 'bs-a17-bi.en.ir.json'));
    fs.copyFileSync(qcReport, path.join(EVIDENCE_DIR, 'bs-a17-qc-report.json'));
    fs.copyFileSync(burnedMp4, path.join(EVIDENCE_DIR, 'bs-a17-burned-169.mp4'));
  }
});

test('BS-A18: 本机离线 faster-whisper 中英混说（--language auto）-> zh-single baseline -> 9:16 双语烧录 -> video-qc v0.7.0 终验', (t) => {
  const tools = probeFfmpegAndLibass();
  assert.equal(tools.ok, true, `缺少 FFmpeg >= 5.1 / libass：${JSON.stringify(tools)}`);
  assert.ok(fs.existsSync(VQC_CLI), `缺少 director-cut-studio v0.7.0 video-qc.mjs：${VQC_CLI}`);

  const { report } = inspectLocal({ engine: 'faster-whisper', model: 'small' });
  assert.equal(report.readyToTry, true, `本机未就绪离线 faster-whisper 缓存：${JSON.stringify(report)}`);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-a18-e2e-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const srcMp4 = path.join(tmp, 'mix-src.mp4');
  const mixAudio = process.env.E2E_MIX_AUDIO || (EVIDENCE_DIR ? path.join(EVIDENCE_DIR, 'sample-mix.aiff') : '');
  synthesizeSpeechVideo(tools.ffmpeg, {
    text: '先核对预览关键帧，再点击 Export 导出成片。',
    voice: 'Tingting',
    existingAudio: mixAudio,
    outMp4: srcMp4,
    width: 1080,
    height: 1920,
    tmpDir: tmp,
  });

  // 1) --language auto + --word-timestamps 离线转写
  const asrJson = path.join(tmp, 'asr.mix.json');
  const rAsr = runNode(ASR_CLI, [
    'run', srcMp4,
    '--engine', 'faster-whisper',
    '--model', 'small',
    '--language', 'auto',
    '--word-timestamps',
    '--out', asrJson,
    '--json',
  ]);
  assert.equal(rAsr.status, 0, rAsr.stdout || rAsr.stderr);
  const asrDoc = JSON.parse(fs.readFileSync(asrJson, 'utf8'));
  assert.equal(asrDoc.timeUnit, 'seconds');
  assert.ok(asrDoc.segments.length >= 1);

  // 2) 阶段 A：编译冻结 zh-single 原声基准 IR
  const spokenIr = path.join(tmp, 'spoken.mix.ir.json');
  const rSp = runNode(SUB_CLI, [
    'compile', '--spoken', asrJson, '--mode', 'zh-single', '--aspect', '9:16', '--out', spokenIr, '--overwrite', '--json',
  ]);
  assert.equal(rSp.status, 0, rSp.stdout || rSp.stderr);

  // 3) 阶段 B：继承冻结原声 IR 编译 9:16 中英双语 IR
  const spDoc = JSON.parse(fs.readFileSync(spokenIr, 'utf8'));
  const parentIds = [...new Set(spDoc.spoken_track.cues.map((c) => c.parent_id || c.id))];
  const transJson = path.join(tmp, 'trans.en.json');
  fs.writeFileSync(
    transJson,
    JSON.stringify({ translations: parentIds.map((pid) => ({ ref_id: pid, text: 'Verify preview keyframes then export' })) }),
  );
  const biIr = path.join(tmp, 'bi.mix.ir.json');
  const rBi = runNode(SUB_CLI, [
    'compile', '--spoken', spokenIr, '--mode', 'bilingual', '--aspect', '9:16', '--translation', transJson, '--target-lang', 'en', '--out', biIr, '--overwrite', '--json',
  ]);
  assert.equal(rBi.status, 0, rBi.stdout || rBi.stderr);

  // 4) 导出与真烧录
  const expDir = path.join(tmp, 'exp');
  const rExp = runNode(SUB_CLI, ['export', '--ir', biIr, '--out-dir', expDir, '--overwrite', '--json']);
  assert.equal(rExp.status, 0, rExp.stdout || rExp.stderr);

  const burnedMp4 = path.join(tmp, 'burned-mix-916.mp4');
  const rBurn = runNode(SUB_CLI, ['burn', '--video', srcMp4, '--ass', path.join(expDir, 'captions.ass'), '--out', burnedMp4, '--overwrite', '--json']);
  assert.equal(rBurn.status, 0, rBurn.stdout || rBurn.stderr);

  // 5) 直通 director-cut-studio v0.7.0 video-qc inspect + verify
  const qcReport = path.join(tmp, 'qc-mix.json');
  const rInspect = runNode(VQC_CLI, [
    'inspect', '--video', burnedMp4, '--aspect-ratio', '9:16',
    '--subtitles', biIr, '--subtitle-mode', 'bilingual', '--spoken-baseline', spokenIr,
    '--require-faststart', '--out', qcReport, '--json',
  ]);
  assert.equal(rInspect.status, 0, rInspect.stdout || rInspect.stderr);
  const ins = JSON.parse(rInspect.stdout);
  assert.equal(ins.report.verdict, 'pass');
  assert.equal(ins.report.subtitles.mode, 'bilingual');
  assert.equal(ins.report.subtitles.spoken_clock_drift_ms, 0);

  const rVerify = runNode(VQC_CLI, ['verify', '--report', qcReport, '--video', burnedMp4, '--require-faststart', '--json']);
  assert.equal(rVerify.status, 0, rVerify.stdout || rVerify.stderr);

  if (EVIDENCE_DIR) {
    fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
    fs.copyFileSync(asrJson, path.join(EVIDENCE_DIR, 'bs-a18-asr.mix.json'));
    fs.copyFileSync(biIr, path.join(EVIDENCE_DIR, 'bs-a18-bi.mix.ir.json'));
    fs.copyFileSync(qcReport, path.join(EVIDENCE_DIR, 'bs-a18-qc-report.json'));
    fs.copyFileSync(burnedMp4, path.join(EVIDENCE_DIR, 'bs-a18-burned-916.mp4'));
  }
});
