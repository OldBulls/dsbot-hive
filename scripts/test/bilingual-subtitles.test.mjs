/**
 * dsbot-hive 2.18.0: 轨道 1 离线 + 三端 CI 双语字幕全量验收测试（BS-A03–BS-A16、BS-A19，18/18 SUB_* 错误码闭环）
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  ALL_18_SUB_ERROR_CODES,
  runCli,
} from '../bilingual-subtitles.mjs';
import {
  compileSubtitles,
  computeSpokenClockDigest,
} from '../lib/subtitles/ir-builder.mjs';
import {
  assertSafeCliPath,
  burnAssToVideo,
  probeFfmpegAndLibass,
  probeFonts,
} from '../lib/subtitles/ffmpeg-burn.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = path.join(ROOT, 'scripts', 'bilingual-subtitles.mjs');
const HIT_SUB_CODES = new Set();

function assertSubCode(res, expectedCode, expectedExitCode) {
  if (expectedExitCode !== undefined) {
    assert.equal(res.exitCode, expectedExitCode, `期望 exitCode=${expectedExitCode}，实际=${res.exitCode}，res=${JSON.stringify(res)}`);
  }
  assert.equal(res.code, expectedCode, `期望 code=${expectedCode}，实际=${res.code}，res=${JSON.stringify(res)}`);
  HIT_SUB_CODES.add(expectedCode);
}

function callCli(args) {
  const r = spawnSync(process.execPath, [CLI, ...args, '--json'], {
    encoding: 'utf8',
    cwd: ROOT,
    windowsHide: true,
    timeout: 120000,
  });
  let parsed = null;
  try {
    parsed = JSON.parse(r.stdout);
  } catch {
    parsed = { ok: false, rawStdout: r.stdout, rawStderr: r.stderr };
  }
  return { exitCode: r.status, ...parsed };
}

function makeTestVideo(outPath, { width = 1080, height = 1920, duration = 2 } = {}) {
  const tools = probeFfmpegAndLibass();
  assert.equal(tools.ok, true, `本环境缺少 ffmpeg >=5.1 或 libass：${JSON.stringify(tools)}`);
  execFileSync(
    tools.ffmpeg,
    [
      '-nostdin', '-y', '-v', 'error',
      '-f', 'lavfi', '-i', `color=c=0x2d4a6e:s=${width}x${height}:r=30:d=${duration}`,
      '-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${duration}`,
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k',
      '-movflags', '+faststart',
      outPath,
    ],
    { encoding: 'utf8', windowsHide: true, timeout: 60000 },
  );
  return tools;
}

function findAnySystemFontFile() {
  const fp = probeFonts();
  for (const c of [...fp.cjkCandidates, ...fp.latinCandidates]) {
    if (c.path && fs.existsSync(c.path)) return c.path;
  }
  // 回退扫描常见系统字体目录
  const roots =
    process.platform === 'darwin'
      ? ['/System/Library/Fonts', '/Library/Fonts']
      : process.platform === 'win32'
        ? [path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts')]
        : ['/usr/share/fonts', '/usr/local/share/fonts'];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    const stack = [root];
    while (stack.length > 0) {
      const cur = stack.pop();
      let ents;
      try { ents = fs.readdirSync(cur, { withFileTypes: true }); } catch { continue; }
      for (const e of ents) {
        const full = path.join(cur, e.name);
        if (e.isDirectory()) stack.push(full);
        else if (e.isFile() && /\.(?:ttf|otf|ttc)$/i.test(e.name)) return full;
      }
    }
  }
  return null;
}

test('BS-A03: CLI 参数白名单、路径安全与防原地覆盖', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-a03-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  // ① 缺必填/未知子命令/非法枚举 -> SUB_BAD_ARGS (exit 2)
  assertSubCode(callCli(['unknown-cmd']), 'SUB_BAD_ARGS', 2);
  assertSubCode(callCli(['compile']), 'SUB_BAD_ARGS', 2);
  assertSubCode(callCli(['compile', '--spoken', path.join(tmp, 'a.json'), '--out', path.join(tmp, 'b.json'), '--mode', 'bad']), 'SUB_BAD_ARGS', 2);

  // ② 未知 flag -> SUB_UNKNOWN_FLAG (exit 2)
  assertSubCode(callCli(['probe-fonts', '--unknown-flag']), 'SUB_UNKNOWN_FLAG', 2);

  // ③ URL / UNC / Windows ADS / 保留设备名 / 非法尾点与尾空格 -> SUB_UNSAFE_PATH (exit 2)
  for (const bad of [
    'https://example.com/a.srt',
    '\\\\server\\share\\a.srt',
    path.join(tmp, 'a.srt:zone'),
    path.join(tmp, 'CON.srt'),
    path.join(tmp, 'foo.'),
    path.join(tmp, 'bar '),
    path.join(tmp, '...', 'a.json'),
  ]) {
    assertSubCode(callCli(['compile', '--spoken', bad, '--out', path.join(tmp, 'out.json')]), 'SUB_UNSAFE_PATH', 2);
  }

  // ③b 合法相对路径（./、sub/./a、../foo）必须放行，不得被段尾句点规则误杀
  assert.equal(assertSafeCliPath('./exp-out'), path.resolve('./exp-out'));
  assert.equal(assertSafeCliPath('sub/./a.json'), path.resolve('sub/./a.json'));
  assert.equal(assertSafeCliPath('../foo.json'), path.resolve('../foo.json'));

  // ④ 同文件输入输出 -> SUB_SAME_IN_OUT (exit 2)；已存在未传 --overwrite -> SUB_OUTPUT_EXISTS (exit 1)
  const sp = path.join(tmp, 'spoken.json');
  const out = path.join(tmp, 'out.json');
  fs.writeFileSync(sp, JSON.stringify({ segments: [{ id: 'seg_0001', start: 0.1, end: 1.5, text: '测试句子' }] }));
  fs.writeFileSync(out, '{}');
  assertSubCode(callCli(['compile', '--spoken', sp, '--out', sp]), 'SUB_SAME_IN_OUT', 2);
  assertSubCode(callCli(['compile', '--spoken', sp, '--out', out]), 'SUB_OUTPUT_EXISTS', 1);

  // ⑤ CLI 相对路径端到端实测：compile --out ./dot-out.ir.json 与 export --out-dir ./exp-out 均退 0
  const relComp = spawnSync(
    process.execPath,
    [CLI, 'compile', '--spoken', sp, '--mode', 'zh-single', '--out', './dot-out.ir.json', '--json'],
    { cwd: tmp, encoding: 'utf8', windowsHide: true },
  );
  assert.equal(relComp.status, 0, relComp.stdout || relComp.stderr);
  assert.ok(fs.existsSync(path.join(tmp, 'dot-out.ir.json')));

  const relExp = spawnSync(
    process.execPath,
    [CLI, 'export', '--ir', './dot-out.ir.json', '--out-dir', './exp-out', '--json'],
    { cwd: tmp, encoding: 'utf8', windowsHide: true },
  );
  assert.equal(relExp.status, 0, relExp.stdout || relExp.stderr);
  assert.ok(fs.existsSync(path.join(tmp, 'exp-out', 'captions.ass')));
});

test('BS-A04: 输入缺失、损坏 SRT/JSON（含脏 words[]）、空原声与 ASR translate 污染拦截', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-a04-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const out = path.join(tmp, 'ir.json');

  // ① 不存在 -> SUB_INPUT_NOT_FOUND
  assertSubCode(callCli(['compile', '--spoken', path.join(tmp, 'nope.json'), '--out', out]), 'SUB_INPUT_NOT_FOUND', 1);

  // ② 损坏 JSON / 脏 words[] / 无时间块 SRT -> SUB_INVALID_JSON_OR_SRT
  const badJson = path.join(tmp, 'bad.json');
  fs.writeFileSync(badJson, '{broken');
  assertSubCode(callCli(['compile', '--spoken', badJson, '--out', out]), 'SUB_INVALID_JSON_OR_SRT', 1);

  const badWords = path.join(tmp, 'bad-words.json');
  fs.writeFileSync(badWords, JSON.stringify({
    segments: [{ id: 'seg_0001', start: 0.1, end: 1.5, text: '正常句子', words: [{ w: '坏', start: -0.2, end: 0.3 }] }],
  }));
  assertSubCode(callCli(['compile', '--spoken', badWords, '--out', out]), 'SUB_INVALID_JSON_OR_SRT', 1);

  const badSrt = path.join(tmp, 'bad.srt');
  fs.writeFileSync(badSrt, 'not a valid srt file\n');
  assertSubCode(callCli(['compile', '--spoken', badSrt, '--out', out]), 'SUB_INVALID_JSON_OR_SRT', 1);

  // ③ 全空白文本 -> SUB_EMPTY_SPOKEN_TRACK
  const emptySpoken = path.join(tmp, 'empty.json');
  fs.writeFileSync(emptySpoken, JSON.stringify({ segments: [{ id: 'seg_0001', start: 0.1, end: 1.5, text: '   ' }] }));
  assertSubCode(callCli(['compile', '--spoken', emptySpoken, '--out', out]), 'SUB_EMPTY_SPOKEN_TRACK', 1);

  // ④ task: translate / translateToEn: true -> SUB_ASR_TRANSLATE_REJECTED
  const trPolluted = path.join(tmp, 'polluted.json');
  fs.writeFileSync(trPolluted, JSON.stringify({ task: 'translate', translateToEn: true, segments: [{ id: 'seg_0001', start: 0.1, end: 1.5, text: 'hello' }] }));
  assertSubCode(callCli(['compile', '--spoken', trPolluted, '--out', out]), 'SUB_ASR_TRANSLATE_REJECTED', 1);
});

test('BS-A05: 子句 <rawId>_a/_b + parent_id 派生、冻结单轨 IR 直通、oneOf 挂靠与原声 0ms 零漂移守恒', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-a05-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const asrPath = path.join(tmp, 'asr.json');
  fs.writeFileSync(asrPath, JSON.stringify({
    schemaVersion: 1,
    task: 'transcribe',
    translateToEn: false,
    timeUnit: 'seconds',
    segments: [
      { id: 'seg_0001', start: 0.12, end: 3.42, text: '先核对预览关键帧无误，再点击 Export 导出成片。' },
      { id: 'seg_0002', start: 3.5, end: 4.9, text: '确认画面无遮挡' },
    ],
  }));

  // ① bilingual 缺 --translation -> SUB_TRANSLATION_MISSING
  assertSubCode(
    callCli(['compile', '--spoken', asrPath, '--mode', 'bilingual', '--out', path.join(tmp, 'miss.json')]),
    'SUB_TRANSLATION_MISSING',
    1,
  );

  // ② 阶段 A：compile --mode zh-single -> spoken.ir.json（seg_0001 拆为 _a/_b 带 parent_id，seg_0002 不拆无 parent_id）
  const spokenIrPath = path.join(tmp, 'spoken.ir.json');
  const rA = callCli(['compile', '--spoken', asrPath, '--mode', 'zh-single', '--aspect', '9:16', '--out', spokenIrPath, '--overwrite']);
  assert.equal(rA.exitCode, 0, JSON.stringify(rA));
  const spokenIr = JSON.parse(fs.readFileSync(spokenIrPath, 'utf8'));
  const seg1Cues = spokenIr.spoken_track.cues.filter((c) => c.parent_id === 'seg_0001');
  assert.ok(seg1Cues.length >= 2, 'seg_0001 长句应拆分 >= 2 子句');
  assert.equal(seg1Cues[0].id, 'seg_0001_a');
  assert.equal(seg1Cues[1].id, 'seg_0001_b');
  const seg2Cue = spokenIr.spoken_track.cues.find((c) => c.id === 'seg_0002');
  assert.ok(seg2Cue && seg2Cue.parent_id === undefined, '未拆句段应保留原 id 且不含 parent_id');

  // ③ 分别以 asr.json 与冻结 spoken.ir.json 编译双语 IR，核验 spoken_track 100% 同构且 oneOf 合法
  const transPath = path.join(tmp, 'trans.json');
  fs.writeFileSync(transPath, JSON.stringify({
    translations: [
      { ref_id: 'seg_0001', text: 'Verify keyframes, then click Export' },
      { ref_id: 'seg_0002', text: 'Confirm clean frame' },
    ],
  }));

  const biFromAsrPath = path.join(tmp, 'bi-asr.ir.json');
  const biFromIrPath = path.join(tmp, 'bi-frozen.ir.json');
  const rB1 = callCli(['compile', '--spoken', asrPath, '--mode', 'bilingual', '--aspect', '9:16', '--translation', transPath, '--out', biFromAsrPath, '--overwrite']);
  const rB2 = callCli(['compile', '--spoken', spokenIrPath, '--mode', 'bilingual', '--aspect', '9:16', '--translation', transPath, '--out', biFromIrPath, '--overwrite']);
  assert.equal(rB1.exitCode, 0, JSON.stringify(rB1));
  assert.equal(rB2.exitCode, 0, JSON.stringify(rB2));
  assert.equal(rB2.frozenIrInherited, true);

  const bi1 = JSON.parse(fs.readFileSync(biFromAsrPath, 'utf8'));
  const bi2 = JSON.parse(fs.readFileSync(biFromIrPath, 'utf8'));
  assert.deepEqual(bi1.spoken_track.cues, spokenIr.spoken_track.cues);
  assert.deepEqual(bi2.spoken_track.cues, spokenIr.spoken_track.cues);
  assert.equal(bi1.spoken_track.baseline_cues_sha256, spokenIr.spoken_track.baseline_cues_sha256);
  assert.equal(bi2.spoken_track.baseline_cues_sha256, spokenIr.spoken_track.baseline_cues_sha256);
  // 校验译文 oneOf 互斥：第 1 条用 ref_cue_ids，第 2 条用 ref_cue_id
  assert.ok(Array.isArray(bi2.translation_track.cues[0].ref_cue_ids) && bi2.translation_track.cues[0].ref_cue_id === undefined);
  assert.ok(typeof bi2.translation_track.cues[1].ref_cue_id === 'string' && bi2.translation_track.cues[1].ref_cue_ids === undefined);

  // ④ 篡改原声时钟钩子 -> SUB_CLOCK_DRIFT_DETECTED
  let driftErr = null;
  try {
    compileSubtitles({
      spokenPath: spokenIrPath,
      translationPath: transPath,
      mode: 'bilingual',
      aspectRatio: '9:16',
      _testHookMutateSpokenClock: ({ spokenTrack }) => {
        spokenTrack.cues[0].end_s = Number((spokenTrack.cues[0].end_s + 0.005).toFixed(3));
      },
    });
  } catch (e) {
    driftErr = e;
  }
  assert.ok(driftErr);
  assertSubCode({ exitCode: driftErr.exitCode, code: driftErr.code }, 'SUB_CLOCK_DRIFT_DETECTED', 1);
});

test('BS-A06: 中英混说断行、禁劈英文词、统一 14/20 原声切分与孤字重平衡、去尾标点', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-a06-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const mixAsr = path.join(tmp, 'mix.json');
  fs.writeFileSync(mixAsr, JSON.stringify({
    segments: [
      { id: 'seg_0001', start: 0.0, end: 3.0, text: '点击 faster-whisper 导出 Export，了。' },
      { id: 'seg_0002', start: 3.1, end: 7.0, text: '这是一段用来测试二十九个汉字长句末尾绝不掉单字孤行的句子了。' },
    ],
  }));
  const mixOut = path.join(tmp, 'mix.ir.json');
  const rMix = callCli(['compile', '--spoken', mixAsr, '--mode', 'zh-single', '--aspect', '9:16', '--out', mixOut, '--overwrite']);
  assert.equal(rMix.exitCode, 0, JSON.stringify(rMix));
  const mixIr = JSON.parse(fs.readFileSync(mixOut, 'utf8'));
  const joinedMix = mixIr.spoken_track.cues.map((c) => c.text).join(' ');
  assert.ok(joinedMix.includes('faster-whisper'), '英文连字符词不得被劈开');
  assert.ok(joinedMix.includes('Export'), '英文词不得被劈开');
  for (const c of mixIr.spoken_track.cues) {
    assert.doesNotMatch(c.text, /[。，、；：？！,.!?;:]+$/, `行尾标点未清除：${c.text}`);
    assert.ok(c.text.replace(/[\s\p{P}]/gu, '').length >= 2, `存在孤字行：${c.text}`);
  }

  // 纯英文 68 字符带 "real-time preview"
  const enAsr = path.join(tmp, 'en.json');
  fs.writeFileSync(enAsr, JSON.stringify({
    segments: [{ id: 'seg_0001', start: 0.0, end: 4.0, text: 'Check every real-time preview frame carefully before you export now.' }],
  }));
  const enOut = path.join(tmp, 'en.ir.json');
  const rEn = callCli(['compile', '--spoken', enAsr, '--mode', 'en-single', '--aspect', '9:16', '--out', enOut, '--overwrite']);
  assert.equal(rEn.exitCode, 0, JSON.stringify(rEn));
  const enIr = JSON.parse(fs.readFileSync(enOut, 'utf8'));
  assert.ok(enIr.spoken_track.cues.every((c) => c.text.length <= 36));
  assert.ok(enIr.spoken_track.cues.map((c) => c.text).join(' ').includes('real-time'));
});

test('BS-A07: 英文超长零静默截断（SUB_COMPILE_OVERFLOW vs --allow-overflow-draft）', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-a07-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const sp = path.join(tmp, 'sp.json');
  const tr = path.join(tmp, 'tr.json');
  fs.writeFileSync(sp, JSON.stringify({ segments: [{ id: 'seg_0001', start: 0.0, end: 2.0, text: '短中文原句' }] }));
  fs.writeFileSync(tr, JSON.stringify({ translations: [{ ref_id: 'seg_0001', text: 'Please verify every single video keyframe before clicking Export' }] }));

  const out1 = path.join(tmp, 'out1.ir.json');
  const r1 = callCli(['compile', '--spoken', sp, '--mode', 'bilingual', '--aspect', '9:16', '--translation', tr, '--out', out1]);
  assertSubCode(r1, 'SUB_COMPILE_OVERFLOW', 1);
  assert.ok(r1.overflowCues?.[0]?.text.includes('Export'), '报错信息应保留完整词绝不截断');

  const out2 = path.join(tmp, 'draft.ir.json');
  const r2 = callCli(['compile', '--spoken', sp, '--mode', 'bilingual', '--aspect', '9:16', '--translation', tr, '--allow-overflow-draft', '--out', out2]);
  assert.equal(r2.exitCode, 0, JSON.stringify(r2));
  const draft = JSON.parse(fs.readFileSync(out2, 'utf8'));
  assert.ok(draft.translation_track.cues[0].text.includes('Export'));
  assert.equal(draft.diagnostics.overflow_cues.length, 1);
});

test('BS-A08: 多格式确定性导出与损坏 IR / 非法章节拦截', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-a08-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const sp = path.join(tmp, 'sp.json');
  const tr = path.join(tmp, 'tr.json');
  const chOk = path.join(tmp, 'chapters-ok.json');
  fs.writeFileSync(sp, JSON.stringify({ segments: [{ id: 'seg_0001', start: 0.1, end: 1.8, text: '确认画面清晰无误' }] }));
  fs.writeFileSync(tr, JSON.stringify({ translations: [{ ref_id: 'seg_0001', text: 'Confirm clean video frame' }] }));
  fs.writeFileSync(chOk, JSON.stringify({ chapters: [{ start_s: 0, title: '开场演示' }, { start_s: 1, title: '核心对比' }] }));

  const biIrPath = path.join(tmp, 'bi.ir.json');
  assert.equal(callCli(['compile', '--spoken', sp, '--mode', 'bilingual', '--aspect', '9:16', '--translation', tr, '--out', biIrPath]).exitCode, 0);

  const outDir = path.join(tmp, 'exp-bi');
  const rExp = callCli(['export', '--ir', biIrPath, '--out-dir', outDir, '--prefix', 'captions', '--chapters-in', chOk]);
  assert.equal(rExp.exitCode, 0, JSON.stringify(rExp));
  for (const name of ['captions.zh.srt', 'captions.en.srt', 'captions.bilingual.srt', 'captions.ass', 'captions.remotion.json', 'native-chapters.json']) {
    assert.ok(fs.existsSync(path.join(outDir, name)), `缺少导出文件 ${name}`);
  }
  assert.match(fs.readFileSync(path.join(outDir, 'captions.ass'), 'utf8'), /WrapStyle: 2/);

  // ② 违反 oneOf 或含未知多余键的损坏 IR -> SUB_IR_INVALID
  const badIr = JSON.parse(fs.readFileSync(biIrPath, 'utf8'));
  badIr.translation_track.cues[0].ref_cue_ids = ['seg_0001', 'seg_0001'];
  const badIrPath = path.join(tmp, 'bad.ir.json');
  fs.writeFileSync(badIrPath, JSON.stringify(badIr));
  assertSubCode(callCli(['export', '--ir', badIrPath, '--out-dir', path.join(tmp, 'exp-bad')]), 'SUB_IR_INVALID', 1);

  // ③ 非法章节（首章非 0s / 含时间戳标题 / drawn_in_video: true）-> SUB_CHAPTERS_INVALID
  for (const chObj of [
    { chapters: [{ start_s: 2, title: '开场' }, { start_s: 5, title: '结尾' }] },
    { chapters: [{ start_s: 0, title: '00:10 开场' }, { start_s: 5, title: '结尾' }] },
    { drawn_in_video: true, chapters: [{ start_s: 0, title: '开场' }, { start_s: 5, title: '结尾' }] },
  ]) {
    const p = path.join(tmp, 'ch-bad.json');
    fs.writeFileSync(p, JSON.stringify(chObj));
    assertSubCode(callCli(['export', '--ir', biIrPath, '--out-dir', path.join(tmp, 'exp-ch'), '--chapters-in', p, '--overwrite']), 'SUB_CHAPTERS_INVALID', 1);
  }
});

test('BS-A09: probe-fonts 实测可用性与无头缺中文字体硬保护（SUB_CJK_FONT_MISSING）', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-a09-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const rProbe = callCli(['probe-fonts']);
  assert.equal(rProbe.exitCode, 0, JSON.stringify(rProbe));
  assert.equal(rProbe.fonts.cjkReady, true, `本机/CI 应实测到至少 1 个 CJK 字体：${JSON.stringify(rProbe.fonts)}`);
  assert.ok(rProbe.fonts.cjkCandidates.length >= 1);

  // 注入空字体目录 + 禁用系统字体探测 -> 含中文烧录必报 SUB_CJK_FONT_MISSING
  const emptyFontsDir = path.join(tmp, 'empty-fonts');
  fs.mkdirSync(emptyFontsDir);
  const video = path.join(tmp, 'v.mp4');
  makeTestVideo(video, { width: 320, height: 180, duration: 1 });
  const ass = path.join(tmp, 'zh.ass');
  fs.writeFileSync(ass, '[Script Info]\nWrapStyle: 2\n[Events]\nDialogue: 0,0:00:00.00,0:00:01.00,Default,,0,0,0,,测试中文字幕\n');
  let err = null;
  try {
    burnAssToVideo({
      videoPath: video,
      assPath: ass,
      outPath: path.join(tmp, 'out.mp4'),
      fontsdir: emptyFontsDir,
      disableSystemFontProbe: true,
    });
  } catch (e) {
    err = e;
  }
  assert.ok(err);
  assertSubCode({ exitCode: err.exitCode, code: err.code }, 'SUB_CJK_FONT_MISSING', 1);
});

test('BS-A10: burn 缺 ffmpeg / 版本 < 5.1、缺 libass 滤镜与烧录失败零残留清理', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-a10-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const video = path.join(tmp, 'v.mp4');
  fs.writeFileSync(video, 'not-a-real-mp4');
  const ass = path.join(tmp, 'en.ass');
  fs.writeFileSync(ass, '[Script Info]\nWrapStyle: 2\n[Events]\nDialogue: 0,0:00:00.00,0:00:01.00,Default,,0,0,0,,Hello world\n');

  // ① 缺 ffmpeg 或 ffmpeg 4.4 -> SUB_FFMPEG_MISSING (exit 3)
  const fakeBin = path.join(tmp, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  const fakeProbe = path.join(tmp, process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');
  fs.writeFileSync(fakeBin, '');
  fs.writeFileSync(fakeProbe, '');
  let e1 = null;
  try {
    burnAssToVideo({
      videoPath: video, assPath: ass, outPath: path.join(tmp, 'o1.mp4'),
      ffmpegBin: fakeBin, ffprobeBin: fakeProbe,
      execFn: () => 'ffmpeg version 4.4.2 Copyright',
    });
  } catch (e) { e1 = e; }
  assertSubCode({ exitCode: e1?.exitCode, code: e1?.code }, 'SUB_FFMPEG_MISSING', 3);

  // ② 缺 libass 滤镜 -> SUB_FFMPEG_LIBASS_MISSING (exit 3)
  let e2 = null;
  try {
    burnAssToVideo({
      videoPath: video, assPath: ass, outPath: path.join(tmp, 'o2.mp4'),
      ffmpegBin: fakeBin, ffprobeBin: fakeProbe,
      execFn: (bin, args) => (args.includes('-version') ? 'ffmpeg version 7.1' : ' .. scale V->V\n'),
    });
  } catch (e) { e2 = e; }
  assertSubCode({ exitCode: e2?.exitCode, code: e2?.code }, 'SUB_FFMPEG_LIBASS_MISSING', 3);

  // ③ 损坏视频烧录失败 -> SUB_BURN_OR_VERIFY_FAILED (exit 1) 且零 .sub-burn-* 残留
  const rFail = callCli(['burn', '--video', video, '--ass', ass, '--out', path.join(tmp, 'o3.mp4')]);
  assertSubCode(rFail, 'SUB_BURN_OR_VERIFY_FAILED', 1);
  assert.equal(fs.readdirSync(tmp).filter((f) => f.startsWith('.sub-burn-')).length, 0);
});

test('BS-A11 & BS-A12 & BS-A13: 9:16 竖屏双语、16:9 横屏双语/纯英与中文空格目录真 FFmpeg 烧录', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-burn-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  // BS-A11: 9:16 竖屏双语 + 像素实测安全区有文字绘制
  const v916 = path.join(tmp, 'src-916.mp4');
  const tools = makeTestVideo(v916, { width: 1080, height: 1920, duration: 2 });
  const sp = path.join(tmp, 'sp.json');
  const tr = path.join(tmp, 'tr.json');
  fs.writeFileSync(sp, JSON.stringify({ segments: [{ id: 'seg_0001', start: 0.0, end: 2.0, text: '实测竖屏双语安全区字幕' }] }));
  fs.writeFileSync(tr, JSON.stringify({ translations: [{ ref_id: 'seg_0001', text: 'Portrait bilingual subtitle' }] }));
  const ir916 = path.join(tmp, 'bi-916.ir.json');
  assert.equal(callCli(['compile', '--spoken', sp, '--mode', 'bilingual', '--aspect', '9:16', '--translation', tr, '--out', ir916]).exitCode, 0);
  const exp916 = path.join(tmp, 'exp-916');
  assert.equal(callCli(['export', '--ir', ir916, '--out-dir', exp916]).exitCode, 0);
  const out916 = path.join(tmp, 'burned-916.mp4');
  const rBurn916 = callCli(['burn', '--video', v916, '--ass', path.join(exp916, 'captions.ass'), '--out', out916]);
  assert.equal(rBurn916.exitCode, 0, JSON.stringify(rBurn916));
  assert.equal(rBurn916.faststart, true);
  assert.equal(rBurn916.hasAudio, true);
  assert.equal(rBurn916.width, 1080);
  assert.equal(rBurn916.height, 1920);
  // 抽取第 1 秒底部双语字幕带（y∈[1550,1740]）为 RGB 像素并核验非纯底色（存在字幕像素）
  const rawRgb = execFileSync(
    tools.ffmpeg,
    ['-nostdin', '-v', 'error', '-ss', '1.0', '-i', out916, '-vf', 'crop=800:220:140:1520', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
    { windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
  );
  let brightPixels = 0;
  for (let i = 0; i < rawRgb.length; i += 3) {
    if (rawRgb[i] > 140 && rawRgb[i + 1] > 140 && rawRgb[i + 2] > 140) brightPixels += 1;
  }
  assert.ok(brightPixels > 50, `9:16 双语字幕安全区应有真实亮色文字像素，实际=${brightPixels}`);

  // BS-A12: 16:9 横屏双语与纯英 en-single 真烧录
  const v169 = path.join(tmp, 'src-169.mp4');
  makeTestVideo(v169, { width: 1280, height: 720, duration: 2 });
  const ir169 = path.join(tmp, 'bi-169.ir.json');
  assert.equal(callCli(['compile', '--spoken', sp, '--mode', 'bilingual', '--aspect', '16:9', '--translation', tr, '--out', ir169]).exitCode, 0);
  const exp169 = path.join(tmp, 'exp-169');
  assert.equal(callCli(['export', '--ir', ir169, '--out-dir', exp169]).exitCode, 0);
  const rBurn169 = callCli(['burn', '--video', v169, '--ass', path.join(exp169, 'captions.ass'), '--out', path.join(tmp, 'burned-169.mp4')]);
  assert.equal(rBurn169.exitCode, 0, JSON.stringify(rBurn169));
  assert.equal(rBurn169.faststart, true);

  const enSp = path.join(tmp, 'en-only.json');
  fs.writeFileSync(enSp, JSON.stringify({ segments: [{ id: 'seg_0001', start: 0.0, end: 2.0, text: 'Landscape English single track subtitle' }] }));
  const irEn = path.join(tmp, 'en-169.ir.json');
  assert.equal(callCli(['compile', '--spoken', enSp, '--mode', 'en-single', '--aspect', '16:9', '--out', irEn]).exitCode, 0);
  const expEn = path.join(tmp, 'exp-en');
  assert.equal(callCli(['export', '--ir', irEn, '--out-dir', expEn]).exitCode, 0);
  assert.equal(fs.existsSync(path.join(expEn, 'captions.bilingual.srt')), false);
  const rBurnEn = callCli(['burn', '--video', v169, '--ass', path.join(expEn, 'captions.ass'), '--out', path.join(tmp, 'burned-en.mp4')]);
  assert.equal(rBurnEn.exitCode, 0, JSON.stringify(rBurnEn));

  // BS-A13: 中文与空格目录免转义烧录
  const specialDir = path.join(tmp, '中文 目录 字幕测试');
  fs.mkdirSync(specialDir, { recursive: true });
  const spVideo = path.join(specialDir, '源 片.mp4');
  const spAss = path.join(specialDir, '双语 字幕.ass');
  const spOut = path.join(specialDir, '成片 输出.mp4');
  fs.copyFileSync(v169, spVideo);
  fs.copyFileSync(path.join(exp169, 'captions.ass'), spAss);
  const rSpecial = callCli(['burn', '--video', spVideo, '--ass', spAss, '--out', spOut]);
  assert.equal(rSpecial.exitCode, 0, JSON.stringify(rSpecial));
  assert.match(rSpecial.filterExpr, /ass=filename=captions\.ass/);
});

test('BS-A14: 外置 --fontsdir 挂载烧录与软链字体拒绝', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-a14-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const sysFont = findAnySystemFontFile();
  assert.ok(sysFont, '系统应存在至少一个可用 .ttf/.otf/.ttc 字体文件');
  const fontsDir = path.join(tmp, 'custom-fonts');
  fs.mkdirSync(fontsDir);
  const ext = path.extname(sysFont);
  fs.copyFileSync(sysFont, path.join(fontsDir, `CustomDemo${ext}`));

  const v = path.join(tmp, 'v.mp4');
  makeTestVideo(v, { width: 640, height: 360, duration: 1 });
  const ass = path.join(tmp, 'en.ass');
  fs.writeFileSync(ass, [
    '[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 640', 'PlayResY: 360', 'WrapStyle: 2',
    '[V4+ Styles]', 'Format: Name, Fontname, Fontsize, MarginL, MarginR, MarginV',
    'Style: EN,CustomDemo,28,32,32,24',
    '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    'Dialogue: 0,0:00:00.00,0:00:01.00,EN,,0,0,0,,Custom fontsdir check',
  ].join('\n'));
  const rOk = callCli(['burn', '--video', v, '--ass', ass, '--fontsdir', fontsDir, '--out', path.join(tmp, 'out.mp4')]);
  assert.equal(rOk.exitCode, 0, JSON.stringify(rOk));
  assert.match(rOk.filterExpr, /:fontsdir=fonts/);

  // 含软链/junction 的 --fontsdir -> SUB_INPUT_NOT_FOUND
  const badFontsDir = path.join(tmp, 'bad-fonts');
  const targetDir = path.join(tmp, 'link-target');
  fs.mkdirSync(badFontsDir);
  fs.mkdirSync(targetDir);
  const linkPath = path.join(badFontsDir, 'evil.ttf');
  if (process.platform === 'win32') {
    fs.symlinkSync(targetDir, linkPath, 'junction');
  } else {
    fs.symlinkSync(sysFont, linkPath);
  }
  assertSubCode(callCli(['burn', '--video', v, '--ass', ass, '--fontsdir', badFontsDir, '--out', path.join(tmp, 'out2.mp4')]), 'SUB_INPUT_NOT_FOUND', 1);
});

test('BS-A15: Remotion / HyperFrames 双轨消费 JSON 帧号（30 与 30000/1001）与 nowrap 令牌对齐', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-a15-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const sp = path.join(tmp, 'sp.json');
  const tr = path.join(tmp, 'tr.json');
  fs.writeFileSync(sp, JSON.stringify({ segments: [{ id: 'seg_0001', start: 0.5, end: 2.0, text: '核对帧率转换精度' }] }));
  fs.writeFileSync(tr, JSON.stringify({ translations: [{ ref_id: 'seg_0001', text: 'Verify frame rate precision' }] }));

  for (const [fpsStr, expStart, expEnd] of [['30', 15, 60], ['30000/1001', 15, 60]]) {
    const irP = path.join(tmp, `ir-${fpsStr.replace('/', '_')}.json`);
    const expDir = path.join(tmp, `exp-${fpsStr.replace('/', '_')}`);
    assert.equal(callCli(['compile', '--spoken', sp, '--mode', 'bilingual', '--translation', tr, '--fps', fpsStr, '--out', irP]).exitCode, 0);
    assert.equal(callCli(['export', '--ir', irP, '--out-dir', expDir]).exitCode, 0);
    const rem = JSON.parse(fs.readFileSync(path.join(expDir, 'captions.remotion.json'), 'utf8'));
    assert.equal(rem.whiteSpace, 'nowrap');
    assert.equal(rem.affectsSpokenClock, false);
    assert.equal(rem.spokenTrack[0].startFrame, expStart);
    assert.equal(rem.spokenTrack[0].endFrame, expEnd);
    assert.equal(rem.drawnProgressBar, undefined);
  }
});

test('BS-A16: 跨仓同构 baseline 契约闭环（如本机存在 director-cut-studio v0.7.0 同步真调 video-qc）', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-a16-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const asr = path.join(tmp, 'asr.json');
  const tr = path.join(tmp, 'tr.json');
  fs.writeFileSync(asr, JSON.stringify({
    segments: [{ id: 'seg_0001', start: 0.12, end: 2.0, text: '先核对预览关键帧无误，再点击 Export 导出成片。' }],
  }));
  fs.writeFileSync(tr, JSON.stringify({
    translations: [{ ref_id: 'seg_0001', text: 'Verify keyframes, then click Export' }],
  }));

  const spokenIr = path.join(tmp, 'spoken.ir.json');
  const biIr = path.join(tmp, 'bilingual.ir.json');
  assert.equal(callCli(['compile', '--spoken', asr, '--mode', 'zh-single', '--aspect', '9:16', '--out', spokenIr]).exitCode, 0);
  assert.equal(callCli(['compile', '--spoken', spokenIr, '--mode', 'bilingual', '--aspect', '9:16', '--translation', tr, '--out', biIr]).exitCode, 0);

  const spDoc = JSON.parse(fs.readFileSync(spokenIr, 'utf8'));
  const biDoc = JSON.parse(fs.readFileSync(biIr, 'utf8'));
  assert.deepEqual(biDoc.spoken_track.cues, spDoc.spoken_track.cues);
  assert.equal(computeSpokenClockDigest(biDoc.spoken_track.cues), biDoc.spoken_track.baseline_cues_sha256);

  // 若环境通过 DCS_V070_DIR 指定了已构建的 director-cut-studio v0.7.0，则真调 video-qc inspect
  const dcsDir = process.env.DCS_V070_DIR || '';
  if (dcsDir && fs.existsSync(path.join(dcsDir, 'scripts', 'video-qc.mjs'))) {
    const vqcScript = path.join(dcsDir, 'scripts', 'video-qc.mjs');
    const video = path.join(tmp, 'clip.mp4');
    makeTestVideo(video, { width: 1080, height: 1920, duration: 2.2 });
    const expDir = path.join(tmp, 'exp');
    assert.equal(callCli(['export', '--ir', biIr, '--out-dir', expDir]).exitCode, 0);
    const burned = path.join(tmp, 'burned.mp4');
    assert.equal(callCli(['burn', '--video', video, '--ass', path.join(expDir, 'captions.ass'), '--out', burned]).exitCode, 0);

    const rQc = spawnSync(
      process.execPath,
      [
        vqcScript, 'inspect',
        '--video', burned,
        '--scope', 'video',
        '--aspect-ratio', '9:16',
        '--subtitles', biIr,
        '--subtitle-mode', 'bilingual',
        '--spoken-baseline', spokenIr,
        '--require-faststart',
        '--out', path.join(tmp, 'qc-ok.json'),
        '--json',
      ],
      { encoding: 'utf8', windowsHide: true },
    );
    assert.equal(rQc.status, 0, rQc.stdout || rQc.stderr);
    const qcOut = JSON.parse(rQc.stdout);
    assert.equal(qcOut.report.verdict, 'pass');
    assert.equal(qcOut.report.subtitles.spoken_clock_drift_ms, 0);

    // 人为改 +1ms -> 必退 1 报 SUBTITLE_SPOKEN_CLOCK_DRIFT
    const driftedSpoken = structuredClone(spDoc);
    driftedSpoken.spoken_track.cues[0].end_s = Number((driftedSpoken.spoken_track.cues[0].end_s + 0.001).toFixed(3));
    const driftedPath = path.join(tmp, 'spoken-drift.ir.json');
    fs.writeFileSync(driftedPath, JSON.stringify(driftedSpoken));
    const rDrift = spawnSync(
      process.execPath,
      [
        vqcScript, 'inspect',
        '--video', burned,
        '--scope', 'video',
        '--aspect-ratio', '9:16',
        '--subtitles', biIr,
        '--subtitle-mode', 'bilingual',
        '--spoken-baseline', driftedPath,
        '--out', path.join(tmp, 'qc-drift.json'),
        '--json',
      ],
      { encoding: 'utf8', windowsHide: true },
    );
    assert.equal(rDrift.status, 1);
    assert.ok(JSON.parse(rDrift.stdout).errors.some((e) => e.code === 'SUBTITLE_SPOKEN_CLOCK_DRIFT'));
  }
});

test('BS-A19: SKILL.lock + bundled-router.mjs + versions.manifest + skill-guard 四联锁硬验收', () => {
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'SKILL.lock'), 'utf8'));
  const dcs = lock.sources.find((s) => s.id === 'director-cut-studio');
  assert.equal(dcs.pinnedCommitSha, '89381ff76f2714e03892acb2f34d229221b43573');
  assert.equal(dcs.tarballSha256, 'a5485163d44fd9e58e809cccb8f8b3f7c72c6f7e655664a61716f7aadf0d08ad');

  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'versions.manifest.json'), 'utf8'));
  assert.equal(manifest.skillVersion, '2.22.1');
  assert.equal(manifest.skillLockRevision, lock.generatedAt);
  assert.ok(manifest.opsTooling.bilingualSubtitles);

  const rGuard = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'skill-guard.mjs'), '--self-check'], {
    cwd: ROOT,
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(rGuard.status, 0, rGuard.stderr || rGuard.stdout);
});

test('BS-META: 全部 18 个 SUB_* 错误码 100% 实测覆盖核验', () => {
  assert.equal(ALL_18_SUB_ERROR_CODES.length, 18);
  const missing = ALL_18_SUB_ERROR_CODES.filter((c) => !HIT_SUB_CODES.has(c));
  assert.deepEqual(missing, [], `以下 SUB_* 错误码未被实测命中：${missing.join(', ')}`);
  void runCli;
});

test('W2034 对抗回归（P1-1 / P1-3 / P2-2）：祖先软链写穿拦截、未传 --overwrite 保护残留双语文件、IR 非法时间戳硬拒', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'w2034-sub-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';

  const sp = path.join(tmp, 'sp.json');
  fs.writeFileSync(sp, JSON.stringify({ segments: [{ id: 'seg_0001', start: 0.0, end: 2.0, text: '安全回归测试字幕' }] }));
  const irPath = path.join(tmp, 'zh.ir.json');
  assert.equal(callCli(['compile', '--spoken', sp, '--mode', 'zh-single', '--aspect', '9:16', '--out', irPath]).exitCode, 0);

  // 1) P1-1: export / compile 祖先软链写穿禁区 → SUB_UNSAFE_PATH (exit 2)，受保护目录零新建内容
  const protectedDir = path.join(tmp, 'protected');
  fs.mkdirSync(protectedDir, { recursive: true });
  const subLink = path.join(tmp, 'sub-outlink');
  fs.symlinkSync(protectedDir, subLink, linkType);

  assertSubCode(callCli(['export', '--ir', irPath, '--out-dir', path.join(subLink, 'deep')]), 'SUB_UNSAFE_PATH', 2);
  assertSubCode(callCli(['compile', '--spoken', sp, '--mode', 'zh-single', '--out', path.join(subLink, 'deep', 'out.ir.json')]), 'SUB_UNSAFE_PATH', 2);
  assert.deepEqual(fs.readdirSync(protectedDir), [], '祖先软链目标目录不得被创建任何子目录或文件');

  // 2) P1-3: 未传 --overwrite 且目录存在历史 .bilingual.srt → SUB_OUTPUT_EXISTS，绝不误删历史文件
  const expDir = path.join(tmp, 'exp-keep-bi');
  fs.mkdirSync(expDir, { recursive: true });
  const oldBi = path.join(expDir, 'captions.bilingual.srt');
  fs.writeFileSync(oldBi, '1\n00:00:00,000 --> 00:00:02,000\n历史重要双语备份\n', 'utf8');
  assertSubCode(callCli(['export', '--ir', irPath, '--out-dir', expDir]), 'SUB_OUTPUT_EXISTS', 1);
  assert.equal(fs.existsSync(oldBi), true, '未传 --overwrite 时严禁删除既有 .bilingual.srt');
  assert.ok(fs.readFileSync(oldBi, 'utf8').includes('历史重要双语备份'));

  // 显式传 --overwrite 时允许清理旧 .bilingual.srt 并写出单语束
  assert.equal(callCli(['export', '--ir', irPath, '--out-dir', expDir, '--overwrite']).exitCode, 0);
  assert.equal(fs.existsSync(oldBi), false);

  // 3) P2-2: 篡改 IR cue 时间戳（逆序 / 负值 / 非数字 / 重叠）并重算 digest → export 必报 SUB_IR_INVALID
  const baseIr = JSON.parse(fs.readFileSync(irPath, 'utf8'));
  const badVariants = [
    (d) => { d.spoken_track.cues[0].start_s = 5; d.spoken_track.cues[0].end_s = 1; },
    (d) => { d.spoken_track.cues[0].start_s = -1; d.spoken_track.cues[0].end_s = 1; },
    (d) => { d.spoken_track.cues[0].start_s = 'oops'; d.spoken_track.cues[0].end_s = 1; },
    (d) => {
      d.spoken_track.cues = [
        { id: 'c1', start_s: 0, end_s: 3, text: '第一句' },
        { id: 'c2', start_s: 2, end_s: 4, text: '重叠句' },
      ];
    },
  ];
  for (let i = 0; i < badVariants.length; i++) {
    const mutated = structuredClone(baseIr);
    badVariants[i](mutated);
    try {
      mutated.spoken_track.baseline_cues_sha256 = computeSpokenClockDigest(mutated.spoken_track.cues);
    } catch {
      /* 非有限数时间戳无法重算摘要，保留原摘要并由 validateBilingualIrForExport 直接以 SUB_IR_INVALID 拦下 */
    }
    const badPath = path.join(tmp, `bad-ir-${i}.json`);
    fs.writeFileSync(badPath, JSON.stringify(mutated), 'utf8');
    assertSubCode(callCli(['export', '--ir', badPath, '--out-dir', path.join(tmp, `bad-exp-${i}`)]), 'SUB_IR_INVALID', 1);
  }
});
