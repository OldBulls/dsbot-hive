import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  assertSafeOutPath,
  childEnv,
  interpreter,
  hardware,
  cacheStatus,
  decide,
  execute,
  installSteps,
  engines,
  recognize,
} from '../lib/local-asr.mjs';

const machine = { platform: 'darwin', arch: 'arm64', cores: 8, ram: 16, disk: 8 };
const python = { source: '系统', compatible: true, packages: {} };
const watch = { ...python, source: 'watch', packages: { whisperx: '3.8.6', 'faster-whisper': '1.2.1' } };
const options = { action: 'setup', model: 'large-v3', language: 'zh' };
const speech = [{ start: 0, end: 2, text: '本地转写测试' }];
const ctx = (env = [watch], cached = { 'faster-whisper': true, whisperx: true }, changes = {}) => ({
  plan: decide({ ...machine, ...changes }, env, cached, true),
  report: { guidance: '检查结果' },
});
const stop = () => assert.fail('不应下载或执行引擎');
const dry = { install: stop, recognize: stop };

test('三系统默认模型配置边界和低配关闭', () => {
  for (const platform of ['darwin', 'win32', 'linux']) assert.deepEqual(hardware({ ...machine, platform }), []);
  for (const bad of [
    { arch: 'ia32' },
    { cores: 1 },
    { ram: 15.9 },
    { disk: 7.9 },
    { disk: null },
    { platform: 'other' },
  ]) {
    assert.ok(hardware({ ...machine, ...bad }).length);
    assert.equal(execute({ ...options, yes: true }, ctx([python], {}, bad), dry).enabled, false);
  }
  assert.equal(hardware({ ...machine, ram: 8, disk: 5 }, true).length, 2);
  assert.deepEqual(hardware({ ...machine, ram: 16, disk: 8 }, true), []);
});

test('缺解释器、版本不合适、缺 FFmpeg 都需要引导', () => {
  for (const env of [[], [{ ...python, compatible: false }]]) {
    const plan = decide(machine, env, {}, false);
    assert.equal(plan.eligible, false);
    assert.match(plan.issues.join(), /Python.*FFmpeg/);
  }
});

test('已有环境与缓存优先，不修改 watch，不安装第二份', () => {
  const r = execute({ ...options, yes: true }, ctx([python, watch]), {
    ...dry,
    recognize(c, o, f, a) {
      assert.equal(c.python, watch);
      assert.equal(a, 'warm');
      return [];
    },
  });
  assert.equal(r.source, 'watch');
  assert.equal(r.enabled, true);
  assert.equal(r.verified, false);
});

test('仅有 Whisper 或 faster-whisper 时复用，指定引擎不串用', () => {
  for (const engine of ['whisper', 'faster-whisper']) {
    const env = { ...python, packages: { [engine]: '1' } };
    assert.equal(ctx([env], { [engine]: true }).plan.selected.engine, engine);
  }
  assert.equal(decide(machine, [watch], {}, true, 'whisper').eligible, false);
  const pt = { ...python, packages: { whisper: '1' } };
  assert.equal(ctx([watch, pt], { whisper: true }).plan.selected.engine, 'whisper');
});

test('未授权安装、run 即使传 yes 也绝不下载', () => {
  for (const env of [[python], [watch]]) {
    for (const opts of [options, { ...options, action: 'run', yes: true }]) {
      const r = execute(opts, ctx(env, {}), dry);
      assert.equal(r.enabled, false);
      assert.match(r.guidance, /许可/);
    }
  }
});

test('安装失败和网络中断退出且不假报开启', () => {
  const opts = { ...options, yes: true };
  const x = execute(opts, ctx([python], {}), { ...dry, install: () => null });
  assert.equal(x.ok, false);
  assert.match(x.guidance, /安装失败.*权限/);
  const y = execute(opts, ctx([watch], {}), { ...dry, recognize: () => null });
  assert.equal(y.enabled, false);
  assert.match(y.guidance, /网络/);
});

test('授权后先建隔离环境再预热 large-v3，不能算作试转', () => {
  const r = execute({ ...options, yes: true }, ctx([python], {}), {
    install: (p) => {
      assert.equal(p, python);
      return { ...watch, source: '底座' };
    },
    recognize(c, o, f, a) {
      assert.equal(a, 'download');
      assert.equal(o.model, 'large-v3');
      assert.equal(c.python.source, '底座');
      return [];
    },
  });
  assert.equal(r.verified, false);
  assert.equal(r.enabled, true);
});

test('默认 large-v3 首次可离线预热与试转，不需要 small 试转或再次授权', () => {
  for (const action of ['setup', 'run']) {
    const r = execute({ ...options, action }, ctx(), {
      ...dry,
      recognize: (c, o, f, a) => {
        assert.equal(o.model, 'large-v3');
        assert.equal(a, action === 'run' ? 'run' : 'warm');
        return action === 'run' ? speech : [];
      },
    });
    assert.equal(r.enabled, true);
    assert.equal(r.verified, action === 'run');
    assert.equal(r.model, 'large-v3');
  }
});

test('大模型不达标关闭，显式 small 仍可用，缺大模型缓存不能自动降级', () => {
  const low = { ...machine, ram: 8, disk: 5 };
  assert.equal(decide(low, [watch], { whisperx: true }, true).eligible, false);
  assert.equal(decide(low, [watch], { whisperx: true }, true, 'auto', 'small').readyToTry, true);
  assert.equal(execute({ ...options, action: 'run' }, ctx([watch], {}), dry).enabled, false);
});

test('命令行默认与体检模型一致，授权下载不传带凭据的代理', () => {
  const script = fileURLToPath(new URL('../local-transcribe.mjs', import.meta.url));
  const r = spawnSync(process.execPath, [script, 'probe', '--json'], { encoding: 'utf8' });
  const data = JSON.parse(r.stdout);
  assert.equal(data.model, 'large-v3');
  assert.match(data.guidance, /2\.9 GB.*16 GiB.*8 GiB/);
  const proxy = { HTTPS_PROXY: 'http://localhost:8080' };
  assert.equal(childEnv(proxy, true).HTTPS_PROXY, proxy.HTTPS_PROXY);
  assert.equal(childEnv(proxy, false).HTTPS_PROXY, undefined);
  assert.throws(() => childEnv({ HTTPS_PROXY: 'http://name@localhost' }, true));
});

test('无语音不能通过，失败可离线复用另一引擎，不切换模型', () => {
  const opts = { ...options, action: 'run' };
  assert.equal(execute(opts, ctx(), { ...dry, recognize: () => [] }).enabled, false);
  for (const language of ['zh', 'en']) {
    const r = execute({ ...opts, language }, ctx([watch], { 'faster-whisper': true, whisperx: true }), {
      ...dry,
      recognize: (c) => (c.engine === 'faster-whisper' ? null : speech),
    });
    assert.deepEqual(r.segments, speech);
    assert.equal(r.engine, 'whisperx');
    assert.equal(r.model, 'large-v3');
  }
});

test('Windows 中文空格路径及跨平台受控 venv 参数（仅 MIT faster-whisper）', () => {
  const root = 'D:\\学习 目录\\语音';
  assert.equal(interpreter(root, true), root + '\\Scripts\\python.exe');
  assert.equal(interpreter('学习 目录', false), '学习 目录/bin/python');
  for (const platform of ['win32', 'darwin', 'linux']) {
    const steps = installSteps(platform, 'python', root);
    assert.equal(steps[0][1].at(-1), root);
    assert.ok(steps.at(-1)[1].includes('faster-whisper==1.2.1'));
    assert.equal(steps.at(-1)[0], interpreter(root, platform === 'win32'));
    assert.doesNotMatch(JSON.stringify(steps), /sudo|large-v3|whisperx|pyannote|silero|torch/);
  }
});

test('部分模型缓存或空目录不能算就绪', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'asr-test-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const repo = path.join(tmp, 'models--Systran--faster-whisper-small');
  const rev = 'a'.repeat(40),
    snapshot = path.join(repo, 'snapshots', rev);
  fs.mkdirSync(snapshot, { recursive: true });
  fs.mkdirSync(path.join(repo, 'refs'));
  fs.writeFileSync(path.join(repo, 'refs', 'main'), rev);
  fs.writeFileSync(path.join(snapshot, 'model.bin'), 'x');
  assert.equal(cacheStatus(tmp, tmp, 'small').whisperx, false);
  for (const f of ['config.json', 'tokenizer.json']) fs.writeFileSync(path.join(snapshot, f), 'x');
  assert.equal(cacheStatus(tmp, tmp, 'small').whisperx, false);
  assert.equal(cacheStatus(tmp, tmp, 'large-v3').whisperx, false);
});

test('子进程不继承密钥，命令参数错误不回显，拒绝网址', () => {
  const marker = 'SENSITIVE_MARKER_FOR_TEST';
  for (const online of [true, false]) {
    const e = childEnv({ OPENAI_API_KEY: marker, HF_TOKEN: marker, PYTHONPATH: marker }, online);
    assert.ok(!JSON.stringify(e).includes(marker));
  }
  const script = fileURLToPath(new URL('../local-transcribe.mjs', import.meta.url));
  for (const args of [['--engine', marker], ['run', 'https://example.invalid/' + marker], ['--' + marker]]) {
    const r = spawnSync(process.execPath, [script, '--json', ...args], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.equal(JSON.parse(r.stdout).ok, false);
    assert.ok(!(r.stdout + r.stderr).includes(marker));
  }
});

test('BS-A01: 三级磁盘门槛（已缓存 7.2 GiB 放行 / 未缓存 7.2 GiB 拦截 / 低内存 large-v3 不自动降级）', () => {
  assert.deepEqual(engines, ['faster-whisper', 'whisperx', 'whisper']);
  // ① 已装 + 已缓存：7.2 GiB 放行且首选 faster-whisper
  const cachedPlan = decide(
    { platform: 'darwin', arch: 'arm64', cores: 8, ram: 24, disk: 7.2 },
    [watch],
    { 'faster-whisper': true, whisperx: true },
    true,
  );
  assert.equal(cachedPlan.diskTier, 'ready_offline');
  assert.equal(cachedPlan.eligible, true);
  assert.equal(cachedPlan.readyToTry, true);
  assert.equal(cachedPlan.selected.engine, 'faster-whisper');

  // ② 模型已缓存但缺 venv：1.5 GiB 门槛
  const cachedNoVenv = decide(
    { platform: 'darwin', arch: 'arm64', cores: 8, ram: 24, disk: 2.0 },
    [python],
    { 'faster-whisper': true },
    true,
  );
  assert.equal(cachedNoVenv.diskTier, 'model_cached_venv_needed');
  assert.equal(cachedNoVenv.eligible, true);
  assert.equal(cachedNoVenv.readyToTry, false);

  // ③ 未缓存：7.2 GiB 仍拦截（需 >= 8 GiB）
  const uncachedPlan = decide(
    { platform: 'darwin', arch: 'arm64', cores: 8, ram: 24, disk: 7.2 },
    [watch],
    { 'faster-whisper': false, whisperx: false },
    true,
  );
  assert.equal(uncachedPlan.diskTier, 'cold_download');
  assert.equal(uncachedPlan.eligible, false);

  // ④ RAM 8 GiB / disk 5 GiB 跑默认 large-v3 仍关闭（绝不自动降级 small）
  const lowRamPlan = decide(
    { platform: 'linux', arch: 'x64', cores: 4, ram: 8, disk: 5 },
    [watch],
    { 'faster-whisper': true },
    true,
    'auto',
    'large-v3',
  );
  assert.equal(lowRamPlan.eligible, false);
});

test('BS-A02: whisperx 双分支受控离线报错（ModuleNotFoundError / FileNotFoundError）+ 标准库 Python 桩测 --language auto 与秒级契约', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'asr-bsa02-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const dummyMedia = path.join(tmp, 'clip.wav');
  fs.writeFileSync(dummyMedia, 'RIFF0000WAVE');

  // 找一个本机可用 python 解释器运行真实 local-asr.py / 桩脚本（零外部模型权重依赖）
  const pyCmds = process.platform === 'win32' ? ['python', 'python3'] : ['python3', 'python'];
  let pyBin = null;
  for (const cmd of pyCmds) {
    const chk = spawnSync(cmd, ['-c', 'import sys; print(sys.executable)'], { encoding: 'utf8', windowsHide: true });
    if (chk.status === 0 && chk.stdout.trim()) {
      pyBin = chk.stdout.trim();
      break;
    }
  }
  assert.ok(pyBin, 'CI/本机应存在 Python 解释器');

  // ① Node 层拦截 --engine whisperx + --word-timestamps 或 --language auto
  const blk1 = execute(
    { action: 'run', engine: 'whisperx', model: 'large-v3', language: 'auto', wordTimestamps: false, input: dummyMedia },
    ctx([watch], { whisperx: true }),
    dry,
  );
  assert.equal(blk1.ok, false);
  assert.match(blk1.guidance, /faster-whisper/);

  const blk2 = execute(
    { action: 'run', engine: 'whisperx', model: 'large-v3', language: 'zh', wordTimestamps: true, input: dummyMedia },
    ctx([watch], { whisperx: true }),
    dry,
  );
  assert.equal(blk2.ok, false);
  assert.match(blk2.guidance, /faster-whisper/);

  // ② 模拟未装 whisperx（触发 ModuleNotFoundError）与缺包内 assets/pytorch_model.bin（触发 FileNotFoundError）
  const errStubPy = path.join(tmp, 'err-stub.py');
  fs.writeFileSync(
    errStubPy,
    [
      'import json, sys',
      'mode = sys.argv[2]',
      'if mode == "missing-pkg":',
      '    print("ASR_ERROR=" + json.dumps({"kind": "ModuleNotFoundError", "message": "No module named whisperx"}))',
      '    sys.exit(1)',
      'if mode == "missing-vad":',
      '    print("ASR_ERROR=" + json.dumps({"kind": "FileNotFoundError", "message": "whisperx/assets/pytorch_model.bin"}))',
      '    sys.exit(1)',
    ].join('\n'),
  );
  const resNoPkg = recognize(
    { engine: 'whisperx', python: { exe: pyBin } },
    { model: 'missing-pkg', language: 'zh', wordTimestamps: false, input: dummyMedia },
    '',
    'run',
    errStubPy,
  );
  assert.equal(resNoPkg.ok, false);
  assert.match(resNoPkg.guidance, /未安装可选旧引擎 whisperx.*faster-whisper/);

  const resNoVad = recognize(
    { engine: 'whisperx', python: { exe: pyBin } },
    { model: 'missing-vad', language: 'zh', wordTimestamps: false, input: dummyMedia },
    '',
    'run',
    errStubPy,
  );
  assert.equal(resNoVad.ok, false);
  assert.match(resNoVad.guidance, /本地分段资源缺失或离线受限.*faster-whisper/);

  // 通过 execute() 完整跑通两种 whisperx 受控报错（退 1、精确中文 guidance、零通用兜底）
  const wxChoice = { ...python, source: '底座', packages: { whisperx: '3.8.6' }, exe: pyBin };
  const wxCtx = {
    plan: decide(machine, [wxChoice], { whisperx: true }, true, 'whisperx', 'large-v3'),
    report: { guidance: 'check' },
  };
  const ex1 = execute(
    { action: 'run', engine: 'whisperx', model: 'missing-pkg', language: 'zh', wordTimestamps: false, input: dummyMedia },
    wxCtx,
    { recognize: (c, o, f, a) => recognize(c, o, f, a, errStubPy) },
  );
  assert.equal(ex1.ok, false);
  assert.match(ex1.guidance, /未安装可选旧引擎 whisperx/);

  const ex2 = execute(
    { action: 'run', engine: 'whisperx', model: 'missing-vad', language: 'zh', wordTimestamps: false, input: dummyMedia },
    wxCtx,
    { recognize: (c, o, f, a) => recognize(c, o, f, a, errStubPy) },
  );
  assert.equal(ex2.ok, false);
  assert.match(ex2.guidance, /本地分段资源缺失或离线受限/);

  // ③ 标准库 Python 桩 worker 验证 --language auto + --word-timestamps + --out 秒级单位契约
  const stubWorker = path.join(tmp, 'stub-worker.py');
  const captureArgsFile = path.join(tmp, 'captured.json');
  fs.writeFileSync(
    stubWorker,
    [
      'import json, sys',
      'engine, model, language, action, word_ts, *rest = sys.argv[1:]',
      'received = {',
      '    "engine": engine,',
      '    "language": None if language == "auto" else language,',
      '    "multilingual": (language == "auto"),',
      '    "task": "transcribe",',
      '    "word_timestamps": (word_ts == "1"),',
      '}',
      `with open(${JSON.stringify(captureArgsFile)}, "w", encoding="utf-8") as fh:`,
      '    json.dump(received, fh)',
      'payload = {',
      '    "detectedLanguage": "en",',
      '    "languageProbability": 0.9912,',
      '    "segments": [{',
      '        "start": 0.1234,',
      '        "end": 1.8602,',
      '        "text": "Verify keyframes then click Export",',
      '        "words": [',
      '            {"w": "Verify", "start": 0.1234, "end": 0.5601, "probability": 0.98},',
      '            {"w": "Export", "start": 1.4004, "end": 1.8602, "probability": 0.99},',
      '        ],',
      '    }],',
      '}',
      'print("ASR_RESULT=" + json.dumps(payload, ensure_ascii=False))',
    ].join('\n'),
  );
  const fwChoice = { ...python, source: '底座', packages: { 'faster-whisper': '1.2.1' }, exe: pyBin };
  const fwCtx = {
    plan: decide(machine, [fwChoice], { 'faster-whisper': true }, true, 'auto', 'large-v3'),
    report: { guidance: 'check' },
  };
  const outAsrPath = path.join(tmp, 'asr.json');
  const exOk = execute(
    {
      action: 'run',
      engine: 'auto',
      model: 'large-v3',
      language: 'auto',
      wordTimestamps: true,
      out: outAsrPath,
      input: dummyMedia,
    },
    fwCtx,
    { recognize: (c, o, f, a) => recognize(c, o, f, a, stubWorker) },
  );
  assert.equal(exOk.ok, true);
  assert.equal(exOk.engine, 'faster-whisper');
  assert.equal(exOk.detectedLanguage, 'en');
  assert.equal(exOk.segments[0].id, 'seg_0001');
  assert.equal(exOk.segments[0].start, 0.123);
  assert.equal(exOk.segments[0].end, 1.86);
  assert.equal(exOk.segments[0].words[0].w, 'Verify');

  const captured = JSON.parse(fs.readFileSync(captureArgsFile, 'utf8'));
  assert.equal(captured.language, null);
  assert.equal(captured.multilingual, true);
  assert.equal(captured.task, 'transcribe');
  assert.equal(captured.word_timestamps, true);

  const outDoc = JSON.parse(fs.readFileSync(outAsrPath, 'utf8'));
  assert.equal(outDoc.schemaVersion, 1);
  assert.equal(outDoc.task, 'transcribe');
  assert.equal(outDoc.translateToEn, false);
  assert.equal(outDoc.timeUnit, 'seconds');
  assert.equal(outDoc.segments[0].id, 'seg_0001');
  assert.equal(outDoc.segments[0].start, 0.123);
  assert.equal(outDoc.segments[0].end, 1.86);
  assert.equal(outDoc.segments[0].words.length, 2);

  // ④ assertSafeOutPath 回归：合法相对路径（./ 与 ../）放行，非法尾点（foo.）/尾空格/保留设备名仍拦截
  const subDir = path.join(tmp, 'rel-cwd');
  fs.mkdirSync(subDir, { recursive: true });
  const prevCwd = process.cwd();
  try {
    process.chdir(subDir);
    assert.equal(assertSafeOutPath('./asr-rel.json', dummyMedia), path.resolve('./asr-rel.json'));
    assert.equal(assertSafeOutPath('../asr-parent.json', dummyMedia), path.resolve('../asr-parent.json'));
    assert.throws(() => assertSafeOutPath('./foo.', dummyMedia), /unsafe segment/);
    assert.throws(() => assertSafeOutPath('./bar ', dummyMedia), /unsafe segment/);
    assert.throws(() => assertSafeOutPath('./CON.json', dummyMedia), /unsafe segment/);
  } finally {
    process.chdir(prevCwd);
  }

  // ⑤ W2034 P1-1 回归：祖先目录软链（多层未建子目录）必须写前拦截且受保护目标目录零新建内容
  const protectedDir = path.join(tmp, 'asr-protected');
  fs.mkdirSync(protectedDir, { recursive: true });
  const asrLink = path.join(tmp, 'asr-link');
  fs.symlinkSync(protectedDir, asrLink, process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => assertSafeOutPath(path.join(asrLink, 'deep', 'sub', 'out.json'), dummyMedia), /symlink ancestor/);
  assert.deepEqual(fs.readdirSync(protectedDir), [], '受保护目标目录不得被创建任何子目录或文件');
});
