import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkVideo, sample } from '../lib/video-deps.mjs';
import { interpreter } from '../lib/local-asr.mjs';
import { runUpgradeAudit } from '../upgrade-audit.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const cli = path.join(root, 'scripts/video-deps.mjs');
const temp = t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '画面 测试-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
function invoke(home, args, json = true) {
  const result = spawnSync(process.execPath, [cli, ...args, ...(json ? ['--json'] : [])], {
    cwd: home, encoding: 'utf8', timeout: 60_000,
    env: { ...process.env, HOME: home, USERPROFILE: home, PATH: home, DSH_SECRET_TEST: 'never-show-test' },
  });
  assert.equal(result.stderr, '');
  assert.doesNotMatch(result.stdout, /never-show-test/);
  if (!json) return result.stdout;
  const data = JSON.parse(result.stdout);
  assert.equal(result.status, data.ok ? 0 : 1);
  return data;
}

test('默认与复检只读，普通输出和 JSON 均可用，安装只接受明确同意', t => {
  const home = temp(t);
  const marker = path.join(home, 'installed');
  fs.writeFileSync(path.join(home, 'uv'), '#!/bin/sh\necho called > "$HOME/installed"\n', { mode: 0o700 });
  const before = fs.readdirSync(home);
  for (const action of ['probe', 'recheck']) {
    const data = invoke(home, [action]);
    assert.equal(data.action, action);
    assert.equal(data.checks.ocr.status, 'missing');
    assert.equal(data.checks.ocr.optional, true);
    assert.equal(data.checks.transcription.verified, false);
  }
  assert.match(invoke(home, [], false), /FFmpeg.*\n媒体探测.*\n本地转写.*\n画面文字识别（可选）/);
  assert.equal(invoke(home, ['ocr', 'setup']).status, 'consent');
  for (const cmd of [['ocr', 'setup', 'extra', '--yes'], ['probe', '--yes'], ['ocr', 'run'], ['ocr', 'warm', '--yes']])
    assert.equal(invoke(home, cmd).ok, false);
  assert.equal(fs.existsSync(marker), false);
  assert.deepEqual(fs.readdirSync(home), before);
});

test('缺少随包模块时仍返回可解析的诊断，不暴露原始异常', t => {
  const home = temp(t);
  const script = path.join(home, 'video-deps.mjs');
  fs.copyFileSync(cli, script);
  const result = spawnSync(process.execPath, [script, 'recheck', '--json'], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.equal(result.stderr, '');
  assert.match(JSON.parse(result.stdout).guidance, /文件完整性/);
});

test('重新执行四个探测，缺项给出指引，OCR 未装不影响主链', () => {
  let count = 0;
  const commands = [];
  const mocks = {
    probe: () => ({ ffmpeg: count > 0, readyToTry: count > 0, guidance: '转写' }),
    find: name => name,
    run: (bin, args) => {
      commands.push([bin, args]);
      return count ? { status: 0, stdout: 'ffprobe version 7' } : { status: 1 };
    },
    recognize: () => { count++; return { ok: false, status: 'missing' }; },
  };
  const before = checkVideo('probe', mocks);
  assert.equal(before.ok, false);
  for (const tool of ['ffmpeg', 'ffprobe']) assert.match(before.checks[tool].guidance, /安装完整 FFmpeg/);
  assert.match(before.checks.transcription.guidance, /local-transcribe.mjs probe/);
  const after = checkVideo('recheck', mocks);
  assert.equal(count, 2);
  assert.deepEqual(commands, Array(2).fill(['ffprobe', ['-version']]));
  assert.equal(after.ok, true);
  assert.equal(after.checks.ocr.ok, false);
});

test('冷启动留足 60 秒，另给每张图 15 秒，超时、模型、样本与未安装分开报', () => {
  assert.equal(sample('python', [], (exe, args, timeout, env) => {
    assert.equal(timeout, 75000);
    assert.equal(env.HF_HUB_OFFLINE, '1');
    assert.equal(env.ORT_DISABLE_TELEMETRY, '1');
    assert.equal(env.OPENCV_OPENCL_RUNTIME, 'disabled');
    assert.ok(args.includes('-I') && args.includes('-B'));
    return { error: { code: 'ETIMEDOUT' } };
  }).status, 'timeout');
  for (const status of ['model', 'environment', 'missing', 'sample', 'ready']) {
    const data = sample('python', [], () => ({ status: 0, stdout: JSON.stringify({ status }) }));
    assert.equal(data.status, status);
    assert.equal(data.ok, status === 'ready');
  }
  const fail = sample('python', [], () => ({ status: 0, stdout: 'private-diagnostic' }));
  assert.equal(fail.ok, false);
  assert.doesNotMatch(JSON.stringify(fail), /private-diagnostic/);
});

test('跨平台解释器和中文空格路径作为独立参数，支持一批多图，拒绝网址和共享路径', t => {
  assert.equal(interpreter('C:\\用户 目录\\ocr', true), 'C:\\用户 目录\\ocr\\Scripts\\python.exe');
  assert.equal(interpreter('/home/图片 目录', false), '/home/图片 目录/bin/python');
  const files = ['a b.png', '中文.png'];
  const images = files.map((_, i) => ({ index: i + 1, lines: ['文字'] }));
  const data = sample('python', files, (_, args, timeout) => {
    assert.deepEqual(args.slice(-2), files);
    assert.equal(timeout, 90000);
    return { status: 0, stdout: JSON.stringify({ status: 'ready', images }) };
  });
  assert.deepEqual(data.images, images);
  const home = temp(t);
  for (const name of ['https://example.invalid/a.png', '\\\\server\\share\\a.jpg', 'missing.webp', '.'])
    assert.equal(invoke(home, ['ocr', 'run', name]).status, 'image');
  fs.mkdirSync(path.join(home, '.dsbot-hive'));
  fs.writeFileSync(path.join(home, '.dsbot-hive', 'video-ocr'), 'keep');
  assert.equal(invoke(home, ['ocr', 'setup', '--yes']).status, 'directory');
  assert.equal(fs.readFileSync(path.join(home, '.dsbot-hive', 'video-ocr'), 'utf8'), 'keep');
});

test('分册 38 入口与工具登记可用，体检精确报告缺失文件', async t => {
  const read = name => fs.readFileSync(path.join(root, name), 'utf8');
  const guide = '38-video-extraction-deps.md';
  const { videoDeps } = JSON.parse(read('versions.manifest.json')).opsTooling;
  assert.equal(videoDeps.optional, true);
  const files = ['references/' + guide, videoDeps.script, ...videoDeps.dependencies];
  for (const name of files) assert.ok(read(name));
  for (const name of ['SKILL.md', 'README.md', 'README.en.md', 'README.ja.md', 'README.ko.md',
    'references/29-local-transcription.md', 'references/35-douyin-video-deconstruct.md'])
    assert.ok(read(name).includes(guide), name);
  const homeDir = temp(t);
  const missing = new Set(files.slice(0, 4).map(name => path.join(root, name)));
  const report = await runUpgradeAudit({
    skillDir: root, homeDir, env: { DSH_HOME: path.join(homeDir, '.dsh') },
    fsMod: { ...fs, existsSync: name => !missing.has(name) && fs.existsSync(name) },
  });
  for (const file of files.slice(0, 4)) assert.ok(report.checks.find(c => c.id === 'skillIntegrity').evidence.missingSkillFiles.includes(file), file);
});
