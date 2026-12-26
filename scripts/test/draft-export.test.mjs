import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  ALL_18_DE_ERROR_CODES,
  BUILD_ALLOWED_FLAGS,
  PROBE_ALLOWED_FLAGS,
  runCli,
  VALIDATE_ALLOWED_FLAGS,
} from '../draft-export.mjs';
import { computeSubtitleTransformY } from '../lib/draft-export/builder.mjs';
import { runCli as runSubCli } from '../bilingual-subtitles.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..', '..');

const HIT_DE_CODES = new Set();

function recordErr(res, expectedCode, expectedExit) {
  assert.equal(res.ok, false, `预期失败 ${expectedCode}，实际成功：${JSON.stringify(res)}`);
  assert.equal(res.code, expectedCode, `预期错误码 ${expectedCode}，实际 ${res.code}: ${res.message}`);
  if (expectedExit !== undefined) {
    assert.equal(res.exitCode, expectedExit, `预期退出码 ${expectedExit}，实际 ${res.exitCode}`);
  }
  HIT_DE_CODES.add(res.code);
  return res;
}

function makeTempDir(prefix = 'hive-de-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeStubFfprobe(metaByPath = {}) {
  return (bin, args) => {
    if (args.includes('-version')) {
      return 'ffprobe version 9.1 Copyright (c) 2007-2026 the FFmpeg developers\n';
    }
    const target = args[args.length - 1];
    const resolved = path.resolve(target);
    const meta = metaByPath[resolved] || metaByPath[path.basename(target)];
    if (!meta) {
      const e = new Error(`mock ffprobe unknown file: ${target}`);
      throw e;
    }
    if (meta.throwErr) throw meta.throwErr;
    return JSON.stringify(meta);
  };
}

function videoMeta(durationSec, { width = 1080, height = 1920, fps = '30/1', hasAudio = true } = {}) {
  const streams = [
    {
      codec_type: 'video',
      width,
      height,
      avg_frame_rate: fps,
      r_frame_rate: fps,
      duration: String(durationSec),
      disposition: { attached_pic: 0 },
    },
  ];
  if (hasAudio) {
    streams.push({
      codec_type: 'audio',
      sample_rate: '48000',
      channels: 2,
      duration: String(durationSec),
    });
  }
  return { format: { duration: String(durationSec) }, streams };
}

function audioMeta(durationSec, { sampleRate = '48000', channels = 2 } = {}) {
  return {
    format: { duration: String(durationSec) },
    streams: [
      {
        codec_type: 'audio',
        sample_rate: sampleRate,
        channels,
        duration: String(durationSec),
      },
    ],
  };
}

function writeFakeMedia(filePath, seed = 'media') {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, Buffer.from(`FAKE_MEDIA_${seed}_${'0'.repeat(64)}`, 'utf8'));
  return filePath;
}

function createBilingualIrFixture(dir, { aspect = '9:16' } = {}) {
  const spokenPath = path.join(dir, 'spoken.json');
  const transPath = path.join(dir, 'trans.json');
  const irPath = path.join(dir, 'captions.ir.json');
  const spokenDoc = {
    schemaVersion: 1,
    language: 'zh',
    task: 'transcribe',
    segments: [
      { id: 'seg_0001', start: 0.0, end: 2.2, text: '先锁定原声时间轴' },
      { id: 'seg_0002', start: 2.2, end: 4.5, text: '再叠加独立英文译文' },
      { id: 'seg_0003', start: 4.5, end: 7.4, text: '导出剪映直接精修' },
    ],
  };
  const transDoc = {
    translations: [
      { id: 'tr_001', ref_cue_id: 'seg_0001', text: 'Lock the spoken clock first' },
      { id: 'tr_002', ref_cue_ids: ['seg_0002', 'seg_0003'], text: 'Layer English then export cleanly' },
    ],
  };
  fs.writeFileSync(spokenPath, JSON.stringify(spokenDoc, null, 2), 'utf8');
  fs.writeFileSync(transPath, JSON.stringify(transDoc, null, 2), 'utf8');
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
  return irPath;
}

test('DE-A01: probe 三端零副作用探测（macOS MAS 沙盒 / Windows / Linux）与缺 ffprobe 免阻断', () => {
  let writeCalls = 0;
  const makeMockFs = (existingDirs = new Set(), filesMap = new Map()) => ({
    statSync(p) {
      if (existingDirs.has(p)) return { isDirectory: () => true, isFile: () => false };
      if (filesMap.has(p)) return { isDirectory: () => false, isFile: () => true };
      return undefined;
    },
    readFileSync(p) {
      if (filesMap.has(p)) return filesMap.get(p);
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    },
    writeFileSync() { writeCalls += 1; },
    mkdirSync() { writeCalls += 1; },
    renameSync() { writeCalls += 1; },
  });

  const enoentExec = () => { throw Object.assign(new Error('missing'), { code: 'ENOENT' }); };

  // 1) macOS MAS VideoFusion-macOS.app 12.0.0(509)
  const macHome = '/Users/demo';
  const macApp = '/Applications/VideoFusion-macOS.app';
  const macDraftRoot = '/Users/demo/Movies/JianyingPro/User Data/Projects/com.lveditor.draft';
  const plistPath = `${macApp}/Contents/Info.plist`;
  const plistXml = '<plist><dict><key>CFBundleIdentifier</key><string>com.lemon.lvpro</string><key>CFBundleShortVersionString</key><string>12.0.0</string><key>CFBundleVersion</key><string>509</string></dict></plist>';
  const resMac = runCli(['probe', '--json'], {
    platform: 'darwin',
    homedir: macHome,
    fsMod: makeMockFs(new Set([macApp, macDraftRoot]), new Map([[plistPath, plistXml]])),
    execFileSyncFn: enoentExec,
  });
  assert.equal(resMac.exitCode, 0);
  assert.equal(resMac.ok, true);
  assert.equal(resMac.optional, true);
  assert.equal(resMac.ffprobe.available, false);
  assert.equal(resMac.clients.jianying.appInstalled, true);
  assert.equal(resMac.clients.jianying.version, '12.0.0(509)');
  assert.equal(resMac.clients.jianying.sandboxed, true);
  assert.equal(resMac.clients.jianying.draftsRootExists, true);
  assert.equal(resMac.installToDraftsSupported, true);

  // 2) Windows %LOCALAPPDATA%
  const winLocal = 'C:\\Users\\demo\\AppData\\Local';
  const winExe = `${winLocal}\\CapCut\\Apps\\CapCut.exe`;
  const winRoot = `${winLocal}\\CapCut\\User Data\\Projects\\com.lveditor.draft`;
  const resWin = runCli(['probe', '--target', 'capcut', '--json'], {
    platform: 'win32',
    homedir: 'C:\\Users\\demo',
    env: { LOCALAPPDATA: winLocal, PROGRAMFILES: 'C:\\Program Files' },
    fsMod: makeMockFs(new Set([winRoot]), new Map([[winExe, '']])),
    execFileSyncFn: makeStubFfprobe(),
  });
  assert.equal(resWin.exitCode, 0);
  assert.equal(resWin.clients.capcut.appInstalled, true);
  assert.equal(resWin.clients.capcut.draftsRootExists, true);
  assert.equal(resWin.ffprobe.available, true);

  // 3) Linux 无桌面端
  const resLinux = runCli(['probe', '--json'], {
    platform: 'linux',
    homedir: '/home/demo',
    fsMod: makeMockFs(),
    execFileSyncFn: enoentExec,
  });
  assert.equal(resLinux.exitCode, 0);
  assert.equal(resLinux.optional, true);
  assert.equal(resLinux.installToDraftsSupported, false);
  assert.equal(resLinux.portableOutDirSupported, true);
  assert.equal(writeCalls, 0);
});

test('DE-A02: 参数白名单、必填项、互斥与数值超界拦截（DE_UNKNOWN_FLAG / DE_BAD_ARGS）', () => {
  assert.equal(PROBE_ALLOWED_FLAGS.size, 6);
  assert.equal(BUILD_ALLOWED_FLAGS.size, 25);
  assert.equal(VALIDATE_ALLOWED_FLAGS.size, 8);

  recordErr(runCli(['probe', '--foo']), 'DE_UNKNOWN_FLAG', 2);
  recordErr(runCli(['build', '--unknown-opt', '1']), 'DE_UNKNOWN_FLAG', 2);
  recordErr(runCli(['validate', '--bogus']), 'DE_UNKNOWN_FLAG', 2);

  recordErr(runCli(['unknown-sub']), 'DE_BAD_ARGS', 2);
  recordErr(runCli(['build', '--out-dir', './x']), 'DE_BAD_ARGS', 2);
  recordErr(runCli(['build', '--video', './a.mp4', '--clips-json', './c.json', '--out-dir', './x']), 'DE_BAD_ARGS', 2);
  recordErr(runCli(['build', '--video', './a.mp4']), 'DE_BAD_ARGS', 2);
  recordErr(runCli(['build', '--video', './a.mp4', '--out-dir', './x', '--install-to-drafts']), 'DE_BAD_ARGS', 2);
  recordErr(runCli(['build', '--video', './a.mp4', '--out-dir', './x', '--captions-ir', './a.json', '--srt', './a.srt']), 'DE_BAD_ARGS', 2);
  recordErr(runCli(['build', '--video', './a.mp4', '--out-dir', './x', '--bgm-volume', '2.5']), 'DE_BAD_ARGS', 2);
  recordErr(runCli(['build', '--video', './a.mp4', '--out-dir', './x', '--bgm-fade-in-ms', '-1']), 'DE_BAD_ARGS', 2);
  recordErr(runCli(['build', '--video', './a.mp4', '--out-dir', './x', '--fps', '0']), 'DE_BAD_ARGS', 2);
  recordErr(runCli(['validate']), 'DE_BAD_ARGS', 2);
});

test('DE-A03: 跨平台相对路径（./ 与 ../ + 中文空格）正例与危险路径拦截（DE_UNSAFE_PATH）', (t) => {
  const base = makeTempDir('hive de 中文 ');
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));

  const subWork = path.join(base, 'work dir');
  const relDir = path.join(subWork, 'rel');
  fs.mkdirSync(relDir, { recursive: true });
  const vFile = writeFakeMedia(path.join(relDir, 'v.mp4'), 'rel');
  const stub = makeStubFfprobe({ [vFile]: videoMeta(3.0) });

  const okRes = runCli(
    ['build', '--video', './rel/v.mp4', '--out-dir', '../sibling out/draft-1', '--json'],
    { cwd: subWork, execFileSyncFn: stub },
  );
  assert.equal(okRes.exitCode, 0, JSON.stringify(okRes));
  assert.ok(fs.existsSync(path.join(base, 'sibling out', 'draft-1', 'draft_info.json')));

  // 危险路径负例
  for (const badVideo of [
    'https://example.com/a.mp4',
    '\\\\srv\\share\\a.mp4',
    'C:\\dir\\bad:ads',
    'CON.mp4',
    'dir./a.mp4',
    'a\x00b.mp4',
  ]) {
    recordErr(runCli(['build', '--video', badVideo, '--out-dir', path.join(base, 'o')]), 'DE_UNSAFE_PATH', 2);
  }
  // --out-dir 指向 SKILL_ROOT 或源视频父目录
  recordErr(runCli(['build', '--video', vFile, '--out-dir', ROOT], { execFileSyncFn: stub }), 'DE_UNSAFE_PATH', 2);
  recordErr(runCli(['build', '--video', vFile, '--out-dir', relDir], { execFileSyncFn: stub }), 'DE_UNSAFE_PATH', 2);
});

test('DE-A04: 符号链接硬拦截与输入缺失拦截（DE_SYMLINK_FORBIDDEN / DE_INPUT_NOT_FOUND）', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const missingV = path.join(dir, 'nope.mp4');
  recordErr(runCli(['build', '--video', missingV, '--out-dir', path.join(dir, 'out')]), 'DE_INPUT_NOT_FOUND', 1);
  recordErr(runCli(['validate', '--draft-dir', path.join(dir, 'no-draft')]), 'DE_INPUT_NOT_FOUND', 1);

  const realV = writeFakeMedia(path.join(dir, 'real.mp4'), 'real');
  const stub = makeStubFfprobe({ [realV]: videoMeta(3.0) });

  // 通过依赖注入 mock symlink（保证 Windows 无管理员权限下也能 100% 稳定触发）
  const symV = path.join(dir, 'sym.mp4');
  const mockFsSym = {
    ...fs,
    lstatSync(p, opts) {
      if (path.resolve(p) === path.resolve(symV)) {
        return { isSymbolicLink: () => true, isFile: () => false, isDirectory: () => false };
      }
      return fs.lstatSync(p, opts);
    },
  };
  recordErr(
    runCli(['build', '--video', symV, '--out-dir', path.join(dir, 'out-sym')], { fsMod: mockFsSym, execFileSyncFn: stub }),
    'DE_SYMLINK_FORBIDDEN',
    1,
  );

  // 草稿包内部植入 symlink（注入 mock lstatSync 验证 validate 树扫描拦截）
  const outOk = path.join(dir, 'valid-draft');
  const built = runCli(['build', '--video', realV, '--out-dir', outOk], { execFileSyncFn: stub });
  assert.equal(built.exitCode, 0);
  const mediaFiles = fs.readdirSync(path.join(outOk, 'Resources', 'media'));
  const targetMedia = path.join(outOk, 'Resources', 'media', mediaFiles[0]);
  const mockFsTreeSym = {
    ...fs,
    lstatSync(p, opts) {
      if (path.resolve(p) === path.resolve(targetMedia)) {
        return { isSymbolicLink: () => true, isFile: () => false, isDirectory: () => false };
      }
      return fs.lstatSync(p, opts);
    },
  };
  recordErr(runCli(['validate', '--draft-dir', outOk], { fsMod: mockFsTreeSym }), 'DE_SYMLINK_FORBIDDEN', 1);
});

test('DE-A05: ffprobe 缺失（退 3）与 attached_pic 封面流/缺音频流拦截（DE_FFPROBE_MISSING / DE_MEDIA_PROBE_FAILED）', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const v1 = writeFakeMedia(path.join(dir, 'v1.mp4'), 'v1');
  const a1 = writeFakeMedia(path.join(dir, 'a1.mp4'), 'a1');

  const enoent = () => { throw Object.assign(new Error('not found'), { code: 'ENOENT' }); };
  recordErr(runCli(['build', '--video', v1, '--out-dir', path.join(dir, 'o1')], { execFileSyncFn: enoent }), 'DE_FFPROBE_MISSING', 3);

  // 仅含 attached_pic=1 的音频伪装视频
  const attachedPicOnly = {
    format: { duration: '5.0' },
    streams: [
      { codec_type: 'video', width: 500, height: 500, disposition: { attached_pic: 1 } },
      { codec_type: 'audio', sample_rate: '48000', channels: 2 },
    ],
  };
  recordErr(
    runCli(['build', '--video', v1, '--out-dir', path.join(dir, 'o2')], {
      execFileSyncFn: makeStubFfprobe({ [v1]: attachedPicOnly }),
    }),
    'DE_MEDIA_PROBE_FAILED',
    1,
  );

  // --audio 传入无音频流的纯视频
  recordErr(
    runCli(['build', '--video', v1, '--audio', a1, '--out-dir', path.join(dir, 'o3')], {
      execFileSyncFn: makeStubFfprobe({
        [v1]: videoMeta(4.0),
        [a1]: videoMeta(4.0, { hasAudio: false }),
      }),
    }),
    'DE_MEDIA_PROBE_FAILED',
    1,
  );
});

test('DE-A06: 多段左闭右开拼接 + 独立口播 + 180s BGM 自动裁齐与淡入淡出 + 同 SHA 去重拷贝', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const v1 = writeFakeMedia(path.join(dir, 'clip1.mp4'), 'same_bytes');
  const v2 = writeFakeMedia(path.join(dir, 'clip2.mp4'), 'same_bytes'); // 与 v1 字节同 SHA
  const voice = writeFakeMedia(path.join(dir, 'voice.wav'), 'voice');
  const bgm = writeFakeMedia(path.join(dir, 'bgm.mp3'), 'bgm');
  const outDir = path.join(dir, 'draft-a06');

  const stub = makeStubFfprobe({
    [v1]: videoMeta(3.2),
    [v2]: videoMeta(4.8),
    [voice]: audioMeta(8.0),
    [bgm]: audioMeta(180.0),
  });

  const res = runCli(
    [
      'build',
      '--video', v1,
      '--video', v2,
      '--audio', voice,
      '--mute-video-audio',
      '--bgm', bgm,
      '--bgm-volume', '0.18',
      '--bgm-fade-in-ms', '500',
      '--bgm-fade-out-ms', '1200',
      '--out-dir', outDir,
      '--json',
    ],
    { execFileSyncFn: stub },
  );
  assert.equal(res.exitCode, 0, JSON.stringify(res));
  assert.equal(res.durationUs, 8_000_000);
  // v1 与 v2 同 SHA 去重，故 Resources/media 只有 3 份物理文件（video + voice + bgm）
  assert.equal(res.mediaAssetCount, 3);
  assert.equal(fs.readdirSync(path.join(outDir, 'Resources', 'media')).length, 3);

  const doc = JSON.parse(fs.readFileSync(path.join(outDir, 'draft_content.json'), 'utf8'));
  const vTrack = doc.tracks.find((tr) => tr.type === 'video');
  assert.equal(vTrack.segments.length, 2);
  assert.deepEqual(vTrack.segments[0].target_timerange, { start: 0, duration: 3_200_000 });
  assert.deepEqual(vTrack.segments[1].target_timerange, { start: 3_200_000, duration: 4_800_000 });
  assert.equal(vTrack.segments[0].volume, 0);
  assert.equal(vTrack.segments[1].volume, 0);

  const bgmTrack = doc.tracks.find((tr) => tr.track_role === 'bgm');
  assert.equal(bgmTrack.segments.length, 1);
  assert.deepEqual(bgmTrack.segments[0].target_timerange, { start: 0, duration: 8_000_000 });
  assert.equal(bgmTrack.segments[0].volume, 0.18);
  assert.equal(doc.materials.audio_fades.length, 1);
  assert.equal(doc.materials.audio_fades[0].fade_in_duration, 500_000);
  assert.equal(doc.materials.audio_fades[0].fade_out_duration, 1_200_000);
});

test('DE-A07: macOS 系统 xattr 无害忽略验证（全链路静态扫描零 xattr 调用）', (t) => {
  const prodFiles = [
    'scripts/draft-export.mjs',
    'scripts/lib/draft-export/probe.mjs',
    'scripts/lib/draft-export/media-probe.mjs',
    'scripts/lib/draft-export/builder.mjs',
    'scripts/lib/draft-export/validator.mjs',
  ];
  for (const rel of prodFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(/\b(?:xattr|getxattr|setxattr|removexattr|listxattr)\b/i.test(src), false, `${rel} 不得包含任何 xattr 调用`);
  }

  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const v1 = writeFakeMedia(path.join(dir, 'xattr-src.mp4'), 'xattr');
  if (process.platform === 'darwin') {
    spawnSync('xattr', ['-w', 'com.apple.quarantine', '0081;66000000;Test;', v1], { stdio: 'ignore' });
  }
  const outDir = path.join(dir, 'xattr-out');
  const stub = makeStubFfprobe({ [v1]: videoMeta(3.0) });
  const built = runCli(['build', '--video', v1, '--out-dir', outDir], { execFileSyncFn: stub });
  assert.equal(built.exitCode, 0);
  const valid = runCli(['validate', '--draft-dir', outDir, '--strict-portable']);
  assert.equal(valid.exitCode, 0);
});

test('DE-A08: 字幕 IR 闭合校验、多行 SRT 拦截与合法单行 SRT 导出（DE_CAPTIONS_INVALID / DE_CAPTION_MULTILINE）', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const v1 = writeFakeMedia(path.join(dir, 'v.mp4'), 'a08');
  const stub = makeStubFfprobe({ [v1]: videoMeta(6.0) });

  // 1) 损坏 IR
  const badIr = path.join(dir, 'bad.ir.json');
  fs.writeFileSync(badIr, '{"schemaVersion":1,"kind":"wrong"}', 'utf8');
  recordErr(runCli(['build', '--video', v1, '--captions-ir', badIr, '--out-dir', path.join(dir, 'o1')], { execFileSyncFn: stub }), 'DE_CAPTIONS_INVALID', 1);

  // 2) 多行双语 SRT 未先分轨
  const multiSrt = path.join(dir, 'multi.srt');
  fs.writeFileSync(multiSrt, '1\n00:00:00,000 --> 00:00:02,000\n中文第一行\nEnglish second line\n', 'utf8');
  recordErr(runCli(['build', '--video', v1, '--srt', multiSrt, '--out-dir', path.join(dir, 'o2')], { execFileSyncFn: stub }), 'DE_CAPTION_MULTILINE', 1);

  // 3) 合法单行 SRT
  const okSrt = path.join(dir, 'ok.srt');
  fs.writeFileSync(okSrt, '1\n00:00:00,000 --> 00:00:02,000\n单行清晰字幕\n\n2\n00:00:02,000 --> 00:00:04,500\n第二条无缝衔接\n', 'utf8');
  const outOk = path.join(dir, 'o3');
  const res = runCli(['build', '--video', v1, '--srt', okSrt, '--out-dir', outOk], { execFileSyncFn: stub });
  assert.equal(res.exitCode, 0);
  assert.equal(res.tracksSummary.spoken_text_cues, 2);
  assert.equal(res.tracksSummary.translation_text_cues, 0);
});

test('DE-A09: 双语双文字轨物理隔离、transform.y 安全区公式与 0ms 原声时钟零漂移（DE_SPOKEN_CLOCK_DRIFT / DE_CAPTION_OVERLAP）', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  // 验证公式四点精确值
  assert.equal(computeSubtitleTransformY(1920, 296, 54), -0.663542);
  assert.equal(computeSubtitleTransformY(1920, 236, 30), -0.738542);
  assert.equal(computeSubtitleTransformY(1080, 102, 48), -0.766667);
  assert.equal(computeSubtitleTransformY(1080, 50, 28), -0.881481);

  const v1 = writeFakeMedia(path.join(dir, 'v916.mp4'), 'a09');
  const stub = makeStubFfprobe({ [v1]: videoMeta(8.0) });
  const irPath = createBilingualIrFixture(dir, { aspect: '9:16' });
  const outDir = path.join(dir, 'draft-bi');

  const built = runCli(['build', '--video', v1, '--captions-ir', irPath, '--out-dir', outDir, '--json'], { execFileSyncFn: stub });
  assert.equal(built.exitCode, 0, JSON.stringify(built));
  assert.equal(built.tracksSummary.spoken_text_cues, 3);
  assert.equal(built.tracksSummary.translation_text_cues, 2);
  assert.equal(built.invariants.spoken_clock_drift_ms, 0);

  const doc = JSON.parse(fs.readFileSync(path.join(outDir, 'draft_content.json'), 'utf8'));
  assert.equal(doc.config.maintrack_adsorb, false);
  const textTracks = doc.tracks.filter((tr) => tr.type === 'text');
  assert.equal(textTracks.length, 2);
  assert.equal(textTracks[0].segments[0].clip.transform.y, -0.663542);
  assert.equal(textTracks[1].segments[0].clip.transform.y, -0.738542);

  const valOk = runCli(['validate', '--draft-dir', outDir, '--expected-ir', irPath, '--strict-portable', '--json']);
  assert.equal(valOk.exitCode, 0, JSON.stringify(valOk));
  assert.equal(valOk.spokenClockDriftMs, 0);

  // 篡改原声轨第 1 条起点 +2ms (+2000 μs，保持不重叠) → validate 必须命中 DE_SPOKEN_CLOCK_DRIFT
  const seg0 = doc.tracks.find((tr) => tr.track_role === 'spoken').segments[0];
  seg0.target_timerange.start += 2000;
  seg0.target_timerange.duration -= 2000;
  const tamperedText = JSON.stringify(doc, null, 2) + '\n';
  fs.writeFileSync(path.join(outDir, 'draft_content.json'), tamperedText, 'utf8');
  fs.writeFileSync(path.join(outDir, 'draft_info.json'), tamperedText, 'utf8');
  recordErr(runCli(['validate', '--draft-dir', outDir, '--expected-ir', irPath]), 'DE_SPOKEN_CLOCK_DRIFT', 1);

  // 同轨重叠字幕拦截
  const overlapSrt = path.join(dir, 'overlap.srt');
  fs.writeFileSync(overlapSrt, '1\n00:00:00,000 --> 00:00:03,000\n第一条\n\n2\n00:00:02,500 --> 00:00:04,000\n重叠第二条\n', 'utf8');
  recordErr(runCli(['build', '--video', v1, '--srt', overlapSrt, '--out-dir', path.join(dir, 'o-ov')], { execFileSyncFn: stub }), 'DE_CAPTION_OVERLAP', 1);
});

test('DE-A10: 尾音容差（+80ms 放行）与越界时间轴硬阻断（DE_TIMELINE_OUT_OF_BOUNDS）', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const v1 = writeFakeMedia(path.join(dir, 'v.mp4'), 'a10');
  const stub = makeStubFfprobe({ [v1]: videoMeta(5.0) });

  // 1) +80ms 尾音容差放行，原声微秒值零改动
  const tailSrt = path.join(dir, 'tail.srt');
  fs.writeFileSync(tailSrt, '1\n00:00:00,000 --> 00:00:05,080\n尾音容差内\n', 'utf8');
  const okOut = path.join(dir, 'o-tail');
  const okRes = runCli(['build', '--video', v1, '--srt', tailSrt, '--out-dir', okOut], { execFileSyncFn: stub });
  assert.equal(okRes.exitCode, 0);
  const doc = JSON.parse(fs.readFileSync(path.join(okOut, 'draft_content.json'), 'utf8'));
  assert.equal(doc.tracks.find((tr) => tr.type === 'text').segments[0].target_timerange.duration, 5_080_000);
  assert.equal(doc.duration, 5_080_000);

  // 2) +2.5s 错配字幕拦截
  const farSrt = path.join(dir, 'far.srt');
  fs.writeFileSync(farSrt, '1\n00:00:00,000 --> 00:00:07,500\n超界字幕\n', 'utf8');
  recordErr(runCli(['build', '--video', v1, '--srt', farSrt, '--out-dir', path.join(dir, 'o-far')], { execFileSyncFn: stub }), 'DE_TIMELINE_OUT_OF_BOUNDS', 1);

  // 3) clips-json out_s 超源片时长 1s 拦截
  const clipsPath = path.join(dir, 'clips.json');
  fs.writeFileSync(clipsPath, JSON.stringify([{ path: v1, in_s: 0, out_s: 6.0 }]), 'utf8');
  recordErr(runCli(['build', '--clips-json', clipsPath, '--out-dir', path.join(dir, 'o-clip')], { execFileSyncFn: stub }), 'DE_TIMELINE_OUT_OF_BOUNDS', 1);
});

test('DE-A11: 原生章节旁件与禁画内进度条门禁（DE_CHAPTERS_INVALID）', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const v1 = writeFakeMedia(path.join(dir, 'v.mp4'), 'a11');
  const stub = makeStubFfprobe({ [v1]: videoMeta(10.0) });

  const okCh = path.join(dir, 'chapters-ok.json');
  fs.writeFileSync(okCh, JSON.stringify({
    chapters: [
      { start_s: 0, title: '开场结论' },
      { start_s: 4.5, title: '核心拆解' },
    ],
  }), 'utf8');
  const outOk = path.join(dir, 'draft-ch');
  const res = runCli(['build', '--video', v1, '--chapters', okCh, '--out-dir', outOk], { execFileSyncFn: stub });
  assert.equal(res.exitCode, 0);
  assert.ok(fs.existsSync(path.join(outOk, 'native-chapters.json')));
  const manifest = JSON.parse(fs.readFileSync(path.join(outOk, 'draft_export_manifest.json'), 'utf8'));
  assert.equal(manifest.invariants.drawn_progress_bar, false);
  assert.equal(manifest.files.native_chapters.count, 2);

  // 非法章节（drawn_in_video: true 或标题混入时间戳）
  const badCh1 = path.join(dir, 'ch-drawn.json');
  fs.writeFileSync(badCh1, JSON.stringify({ drawn_in_video: true, chapters: [{ start_s: 0, title: '开场' }, { start_s: 5, title: '结尾' }] }), 'utf8');
  recordErr(runCli(['build', '--video', v1, '--chapters', badCh1, '--out-dir', path.join(dir, 'o1')], { execFileSyncFn: stub }), 'DE_CHAPTERS_INVALID', 1);

  const badCh2 = path.join(dir, 'ch-ts.json');
  fs.writeFileSync(badCh2, JSON.stringify({ chapters: [{ start_s: 0, title: '00:15 混入时间戳' }, { start_s: 5, title: '结尾' }] }), 'utf8');
  recordErr(runCli(['build', '--video', v1, '--chapters', badCh2, '--out-dir', path.join(dir, 'o2')], { execFileSyncFn: stub }), 'DE_CHAPTERS_INVALID', 1);
});

test('DE-A12: --install-to-drafts 跨平台与沙盒门禁（DE_DRAFTS_ROOT_UNAVAILABLE）', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const v1 = writeFakeMedia(path.join(dir, 'v.mp4'), 'a12');
  const stub = makeStubFfprobe({ [v1]: videoMeta(4.0) });

  // Linux 下无桌面端默认根 → 硬拒
  recordErr(
    runCli(['build', '--video', v1, '--install-to-drafts'], { platform: 'linux', homedir: dir, execFileSyncFn: stub }),
    'DE_DRAFTS_ROOT_UNAVAILABLE',
    1,
  );

  // 虚拟草稿根 + 旁侧既有目录零触碰
  const fakeRoot = path.join(dir, 'com.lveditor.draft');
  const existingDraft = path.join(fakeRoot, 'user-existing-draft');
  fs.mkdirSync(existingDraft, { recursive: true });
  fs.writeFileSync(path.join(existingDraft, 'keep.txt'), 'untouched', 'utf8');

  const res = runCli(
    ['build', '--video', v1, '--install-to-drafts', '--drafts-root', fakeRoot, '--target', 'jianying', '--name', '测试草稿'],
    { execFileSyncFn: stub },
  );
  assert.equal(res.exitCode, 0, JSON.stringify(res));
  assert.equal(res.pathMode, 'installed-local');
  assert.equal(path.dirname(res.draftDir), fakeRoot);
  assert.equal(fs.readFileSync(path.join(existingDraft, 'keep.txt'), 'utf8'), 'untouched');
});

test('DE-A13: --overwrite 幂等保护与外源原生草稿防误删保护（DE_OUTPUT_EXISTS / DE_FOREIGN_DRAFT_PROTECTED）', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const v1 = writeFakeMedia(path.join(dir, 'v.mp4'), 'a13');
  const stub = makeStubFfprobe({ [v1]: videoMeta(4.0) });
  const outDir = path.join(dir, 'my-draft');

  // 1) 首次构建成功，二次未传 --overwrite → DE_OUTPUT_EXISTS
  assert.equal(runCli(['build', '--video', v1, '--out-dir', outDir], { execFileSyncFn: stub }).exitCode, 0);
  recordErr(runCli(['build', '--video', v1, '--out-dir', outDir], { execFileSyncFn: stub }), 'DE_OUTPUT_EXISTS', 1);

  // 2) 本工具合法草稿包传 --overwrite → 成功原子替换
  assert.equal(runCli(['build', '--video', v1, '--out-dir', outDir, '--overwrite'], { execFileSyncFn: stub }).exitCode, 0);

  // 3) 无 draft_export_manifest.json 的用户原生草稿目录 + --overwrite → DE_FOREIGN_DRAFT_PROTECTED 且零改动
  const foreignDir = path.join(dir, 'user-native-draft');
  fs.mkdirSync(foreignDir, { recursive: true });
  const sentinel = path.join(foreignDir, 'draft_info.json');
  fs.writeFileSync(sentinel, 'ENCRYPTED_USER_BYTES_DO_NOT_TOUCH', 'utf8');
  recordErr(
    runCli(['build', '--video', v1, '--out-dir', foreignDir, '--overwrite'], { execFileSyncFn: stub }),
    'DE_FOREIGN_DRAFT_PROTECTED',
    1,
  );
  assert.equal(fs.readFileSync(sentinel, 'utf8'), 'ENCRYPTED_USER_BYTES_DO_NOT_TOUCH');
});

test('DE-A14: 加密草稿硬拒、媒体篡改与便携包零隐私泄露校验（DE_ENCRYPTED_DRAFT_UNSUPPORTED / DE_DRAFT_VALIDATION_FAILED）', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  // 1) 模拟剪映加密密文头 draft_info.json
  const encDir = path.join(dir, 'encrypted-draft');
  fs.mkdirSync(encDir, { recursive: true });
  fs.writeFileSync(path.join(encDir, 'draft_info.json'), Buffer.from([0x00, 0x01, 0x4a, 0x59, 0x45, 0x4e, 0x43, 0xff]));
  recordErr(runCli(['validate', '--draft-dir', encDir]), 'DE_ENCRYPTED_DRAFT_UNSUPPORTED', 1);

  // 2) 构建合法便携包，验证 sanitize-scan 0 命中
  const v1 = writeFakeMedia(path.join(dir, 'v.mp4'), 'a14');
  const stub = makeStubFfprobe({ [v1]: videoMeta(4.0) });
  const outDir = path.join(dir, 'portable-draft');
  assert.equal(runCli(['build', '--video', v1, '--out-dir', outDir], { execFileSyncFn: stub }).exitCode, 0);

  const scanRes = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'sanitize-scan.mjs'), '--root', outDir, '--json'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(scanRes.status, 0, scanRes.stderr || scanRes.stdout);
  assert.equal(JSON.parse(scanRes.stdout).hitCount, 0);

  // 3) 篡改 Resources/media/ 中 1 字节 → DE_DRAFT_VALIDATION_FAILED
  const mediaFile = path.join(outDir, 'Resources', 'media', fs.readdirSync(path.join(outDir, 'Resources', 'media'))[0]);
  const origBytes = fs.readFileSync(mediaFile);
  fs.writeFileSync(mediaFile, Buffer.concat([origBytes.subarray(0, origBytes.length - 1), Buffer.from([0x5a])]));
  recordErr(runCli(['validate', '--draft-dir', outDir]), 'DE_DRAFT_VALIDATION_FAILED', 1);
  fs.writeFileSync(mediaFile, origBytes);

  // 4) 便携包注入宿主机绝对路径 → --strict-portable 硬拒
  const leakDir = path.join(dir, 'portable-leak');
  assert.equal(runCli(['build', '--video', v1, '--out-dir', leakDir], { execFileSyncFn: stub }).exitCode, 0);
  const dcPath = path.join(leakDir, 'draft_content.json');
  const dcObj = JSON.parse(fs.readFileSync(dcPath, 'utf8'));
  dcObj.name = '/Users/demo/Desktop/secret';
  const dcText = JSON.stringify(dcObj, null, 2) + '\n';
  fs.writeFileSync(dcPath, dcText, 'utf8');
  fs.writeFileSync(path.join(leakDir, 'draft_info.json'), dcText, 'utf8');
  recordErr(runCli(['validate', '--draft-dir', leakDir, '--strict-portable']), 'DE_DRAFT_VALIDATION_FAILED', 1);
});

test('DE-A15: 底座 2.23.0 门禁联锁与 18/18 错误码全量命中元校验', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'versions.manifest.json'), 'utf8'));
  assert.equal(pkg.version, '2.23.0');
  assert.equal(manifest.skillVersion, '2.23.0');
  assert.equal(manifest.opsTooling?.draftExport?.script, 'scripts/draft-export.mjs');
  assert.equal(manifest.opsTooling?.draftExport?.optional, true);

  const chapters = fs.readdirSync(path.join(ROOT, 'references')).filter((f) => f.endsWith('.md'));
  assert.equal(chapters.length, 58);
  const ref45 = fs.readFileSync(path.join(ROOT, 'references', '45-jianying-draft-export.md'), 'utf8');
  assert.ok(ref45.trimEnd().split(/\r?\n/).length <= 120);

  for (const doc of ['SKILL.md', 'README.md', 'README.en.md', 'README.ja.md', 'README.ko.md']) {
    const txt = fs.readFileSync(path.join(ROOT, doc), 'utf8');
    assert.ok(txt.includes('references/45-jianying-draft-export.md'), `${doc} 缺少 45 号分册链接`);
    assert.ok(/^(?:## 路由表（共 58 篇分册|├── references\/\s+# 58(?: |개))/m.test(txt), `${doc} 未对齐 58 篇分册计数`);
  }

  assert.equal(ALL_18_DE_ERROR_CODES.length, 18);
  const missingErrorCodes = ALL_18_DE_ERROR_CODES.filter((c) => !HIT_DE_CODES.has(c));
  assert.deepEqual(missingErrorCodes, [], `以下 DE_* 错误码未被实测命中：${missingErrorCodes.join(', ')}`);
});

test('W2034 对抗回归（P1-1 / P1-2 / P2-1）：祖先软链写穿拦截、44B 伪造清单与外源混入保护、validate 路径穿越封堵', (t) => {
  const dir = makeTempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const v1 = writeFakeMedia(path.join(dir, 'v.mp4'), 'w2034-de');
  const stub = makeStubFfprobe({ [v1]: videoMeta(4.0) });
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';

  // 1) P1-1: 祖先目录软链指向受保护目录或技能目录 → DE_UNSAFE_PATH，真实目标零新建目录/文件
  const protectedDir = path.join(dir, 'protected');
  fs.mkdirSync(protectedDir, { recursive: true });
  const outLink = path.join(dir, 'out-link');
  fs.symlinkSync(protectedDir, outLink, linkType);
  recordErr(
    runCli(['build', '--video', v1, '--out-dir', path.join(outLink, 'child', 'deep')], { execFileSyncFn: stub }),
    'DE_UNSAFE_PATH',
    2,
  );
  assert.deepEqual(fs.readdirSync(protectedDir), [], '受保护目标目录不得被创建任何子目录或文件');

  const skillLink = path.join(dir, 'skill-link');
  fs.symlinkSync(ROOT, skillLink, linkType);
  recordErr(
    runCli(['build', '--video', v1, '--out-dir', path.join(skillLink, 'w2034-NO-WRITE')], { execFileSyncFn: stub }),
    'DE_UNSAFE_PATH',
    2,
  );
  assert.equal(fs.existsSync(path.join(ROOT, 'w2034-NO-WRITE')), false, '技能安装目录不得被写入');

  // 2) P1-2: 44B 伪造 draft_export_manifest.json + victim.txt → DE_FOREIGN_DRAFT_PROTECTED 且 victim.txt 零改动
  const forgedDir = path.join(dir, 'forged-victim');
  fs.mkdirSync(forgedDir, { recursive: true });
  fs.writeFileSync(path.join(forgedDir, 'draft_export_manifest.json'), '{"kind":"dsbot-hive.draft-export-manifest"}\n', 'utf8');
  fs.writeFileSync(path.join(forgedDir, 'victim.txt'), 'IMPORTANT_DATA_DO_NOT_DELETE', 'utf8');
  recordErr(
    runCli(['build', '--video', v1, '--out-dir', forgedDir, '--overwrite'], { execFileSyncFn: stub }),
    'DE_FOREIGN_DRAFT_PROTECTED',
    1,
  );
  assert.equal(fs.readFileSync(path.join(forgedDir, 'victim.txt'), 'utf8'), 'IMPORTANT_DATA_DO_NOT_DELETE');

  // 2b) P1-2: 真实导出的合法草稿包内混入无关外源子文件 → --overwrite 也必须拒绝保护
  const realOwnedDir = path.join(dir, 'owned-with-extra');
  assert.equal(runCli(['build', '--video', v1, '--out-dir', realOwnedDir], { execFileSyncFn: stub }).exitCode, 0);
  fs.writeFileSync(path.join(realOwnedDir, 'user-notes.txt'), 'MY_PRIVATE_NOTE', 'utf8');
  recordErr(
    runCli(['build', '--video', v1, '--out-dir', realOwnedDir, '--overwrite'], { execFileSyncFn: stub }),
    'DE_FOREIGN_DRAFT_PROTECTED',
    1,
  );
  assert.equal(fs.readFileSync(path.join(realOwnedDir, 'user-notes.txt'), 'utf8'), 'MY_PRIVATE_NOTE');
  fs.rmSync(path.join(realOwnedDir, 'user-notes.txt'));
  // 移除无关外源子文件后合法草稿包可正常 --overwrite
  assert.equal(runCli(['build', '--video', v1, '--out-dir', realOwnedDir, '--overwrite'], { execFileSyncFn: stub }).exitCode, 0);

  // 3) P2-1: validate 拦截 media_assets.rel_path 与 native_chapters.path 路径穿越（.. / 反斜杠 / 绝对路径）
  const outsideFile = path.join(dir, 'outside-secret.txt');
  fs.writeFileSync(outsideFile, 'TOP_SECRET', 'utf8');
  const travDir = path.join(dir, 'trav-draft');
  assert.equal(runCli(['build', '--video', v1, '--out-dir', travDir], { execFileSyncFn: stub }).exitCode, 0);
  const manPath = path.join(travDir, 'draft_export_manifest.json');
  const manOrig = fs.readFileSync(manPath, 'utf8');
  const manBadMedia = JSON.parse(manOrig);
  manBadMedia.media_assets[0].rel_path = 'Resources/media/../../../outside-secret.txt';
  fs.writeFileSync(manPath, JSON.stringify(manBadMedia, null, 2), 'utf8');
  recordErr(runCli(['validate', '--draft-dir', travDir]), 'DE_DRAFT_VALIDATION_FAILED', 1);

  const manBadCh = JSON.parse(manOrig);
  manBadCh.files.native_chapters = { path: '../outside-secret.txt', sha256: '0'.repeat(64), count: 1 };
  fs.writeFileSync(manPath, JSON.stringify(manBadCh, null, 2), 'utf8');
  recordErr(runCli(['validate', '--draft-dir', travDir]), 'DE_DRAFT_VALIDATION_FAILED', 1);
});
