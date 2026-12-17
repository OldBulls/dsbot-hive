import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { childEnv, interpreter, hardware, cacheStatus, decide, execute, installSteps } from '../lib/local-asr.mjs';

const machine = { platform: 'darwin', arch: 'arm64', cores: 8, ram: 16, disk: 8 };
const python = { source: '系统', compatible: true, packages: {} };
const watch = { ...python, source: 'watch', packages: { whisperx: '3.8.6', 'faster-whisper': '1.2.1' } };
const options = { action: 'setup', model: 'large-v3', language: 'zh' };
const speech = [{ start: 0, end: 2, text: '本地转写测试' }];
const ctx = (env = [watch], cached = { whisperx: true }, changes = {}) => ({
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
    const r = execute({ ...opts, language }, ctx([watch], { whisperx: true, 'faster-whisper': true }), {
      ...dry,
      recognize: (c) => (c.engine === 'whisperx' ? null : speech),
    });
    assert.deepEqual(r.segments, speech);
    assert.equal(r.engine, 'faster-whisper');
    assert.equal(r.model, 'large-v3');
  }
});

test('Windows 中文空格路径及跨平台受控 venv 参数', () => {
  const root = 'D:\\学习 目录\\语音';
  assert.equal(interpreter(root, true), root + '\\Scripts\\python.exe');
  assert.equal(interpreter('学习 目录', false), '学习 目录/bin/python');
  for (const platform of ['win32', 'darwin', 'linux']) {
    const steps = installSteps(platform, 'python', root);
    assert.equal(steps[0][1].at(-1), root);
    assert.ok(steps.at(-1)[1].includes('whisperx==3.8.6'));
    assert.equal(steps.at(-1)[0], interpreter(root, platform === 'win32'));
    assert.doesNotMatch(JSON.stringify(steps), /sudo|large-v3/);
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
