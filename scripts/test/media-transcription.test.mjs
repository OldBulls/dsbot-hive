import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchMedia } from '../fetch-ego-media.mjs';
import { defaultModel, decide, execute } from '../lib/local-asr.mjs';
import { runUpgradeAudit } from '../upgrade-audit.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (name) => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
const manifest = read('versions.manifest.json');
function scratch(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'media-asr-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('素材和本地转写指令同时保留，角色版本与清单一致', () => {
  const roster = read('templates/bot-roster.json');
  assert.equal(read('package.json').version, manifest.skillVersion);
  assert.equal(roster.rosterVersion, manifest.botRosterVersion);
  const bots = roster.tiers.flatMap((tier) => tier.bots);
  for (const id of ['curator', 'copywriter', 'video', 'visual']) {
    const { instructions } = bots.find((bot) => bot.id === id);
    assert.ok(instructions.includes(manifest.opsTooling.socialMedia.script));
    assert.ok(instructions.includes('audioPath'));
    assert.ok(instructions.includes(['video', 'visual'].includes(id) ? 'videoPath' : 'subtitlePath'));
    if (id !== 'visual') {
      assert.ok(instructions.includes(manifest.opsTooling.localTranscription.script + ' probe'));
      assert.ok(instructions.includes(defaultModel));
      assert.match(instructions, /不自动切换 small/);
    }
  }
});

test('两个入口及四个依赖全部纳入体检，缺失时能精确列出', async (t) => {
  const homeDir = scratch(t);
  const files = ['socialMedia', 'localTranscription'].flatMap((key) => {
    const { script, dependencies } = manifest.opsTooling[key];
    return [script, ...dependencies];
  });
  assert.equal(new Set(files).size, 6);
  const missing = new Set(files.map((name) => path.join(root, name)));
  for (const name of missing) assert.ok(fs.statSync(name).isFile());
  const report = await runUpgradeAudit({
    skillDir: root,
    homeDir,
    env: { DSH_HOME: path.join(homeDir, '.dsh') },
    fsMod: { ...fs, existsSync: (name) => !missing.has(name) && fs.existsSync(name) },
  });
  const check = report.checks.find((entry) => entry.id === 'skillIntegrity');
  assert.equal(check.status, 'missing');
  assert.deepEqual(check.evidence.missingSkillFiles.sort(), files.sort());
});

test('授权素材返回的音频绝对路径可原样交给转写，缺缓存不下载或降级', (t) => {
  const out = path.join(scratch(t), '中文 素材');
  const input = path.join(path.dirname(out), '片段.mp4');
  fs.writeFileSync(input, 'fixture');
  const media = fetchMedia(
    { file: input, out },
    () => assert.fail(),
    (file, dest) => {
      fs.copyFileSync(file, dest);
      return { code: 'ok', duration: 3 };
    },
  );
  assert.ok(media.ok && path.isAbsolute(media.audioPath));
  assert.equal(media.subtitlePath, null);
  const opts = { action: 'run', model: defaultModel, language: 'zh', input: media.audioPath };
  const context = (cached) => ({
    plan: decide(
      { platform: 'linux', arch: 'x64', cores: 4, ram: 16, disk: 8 },
      [{ compatible: true, packages: { whisperx: '3.8.6' } }],
      { whisperx: cached },
      true,
    ),
    report: { guidance: '请先取得下载授权。' },
  });
  const stop = () => assert.fail('不可安装或下载');
  assert.equal(execute(opts, context(false), { install: stop, recognize: stop }).enabled, false);
  const r = execute(opts, context(true), {
    install: stop,
    recognize(choice, options, ffmpeg, action) {
      assert.equal(action, 'run');
      assert.equal(options.model, 'large-v3');
      assert.equal(fs.readFileSync(options.input, 'utf8'), 'fixture');
      return [{ start: 0, end: 3, text: '模拟口播' }];
    },
  });
  assert.ok(r.verified && r.segments.length === 1);
});

test('实际移走转写模块后，三个命令仍返回 JSON 并提示修复', (t) => {
  const dir = scratch(t);
  const copy = path.join(dir, 'candidate');
  const home = path.join(dir, 'home');
  fs.mkdirSync(home);
  fs.mkdirSync(copy);
  for (const name of [
    'scripts',
    'templates',
    'references',
    'package.json',
    'SKILL.md',
    'SKILL.lock',
    'versions.manifest.json',
  ]) {
    fs.cpSync(path.join(root, name), path.join(copy, name), { recursive: true });
  }
  const missing = 'scripts/lib/local-asr.mjs';
  fs.renameSync(path.join(copy, missing), path.join(dir, 'removed.mjs'));
  const env = {
    HOME: home,
    USERPROFILE: home,
    DSH_HOME: path.join(home, '.dsh'),
    PATH: path.dirname(process.execPath),
    TMPDIR: dir,
    TMP: dir,
    TEMP: dir,
  };
  for (const key of ['SystemRoot', 'ComSpec', 'PATHEXT']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  for (const args of [['upgrade-audit.mjs'], ['probe.mjs'], ['update.mjs', 'check']]) {
    const result = spawnSync(process.execPath, ['scripts/' + args[0], ...args.slice(1), '--json'], {
      cwd: copy,
      env,
      encoding: 'utf8',
      timeout: 30000,
      windowsHide: true,
    });
    assert.ifError(result.error);
    const codes = {'probe.mjs': 0, 'upgrade-audit.mjs': 1, 'update.mjs': 2};
    assert.equal(result.status, codes[args[0]], args.join(' '));
    assert.doesNotMatch(result.stderr + result.stdout, /ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND/);
    const report = JSON.parse(result.stdout);
    assert.equal(report.localTranscription.eligible, false);
    assert.equal(report.localTranscription.readyToTry, false);
    assert.match(report.localTranscription.guidance, /local-asr\.mjs.*缺失.*更新/);
    if (args[0] === 'upgrade-audit.mjs') {
      assert.equal(report.ok, false);
      assert.equal(report.completed, false);
      const integrity = report.checks.find((check) => check.id === 'skillIntegrity');
      assert.equal(integrity.status, 'missing');
      assert.deepEqual(integrity.evidence.missingSkillFiles, [missing]);
    } else if (args[0] === 'probe.mjs') {
      assert.equal(report.mode, 'probe');
      assert.ok(report.system);
    } else {
      assert.equal(report.skill.local, manifest.skillVersion);
      assert.equal(report.ok, false);
      assert.equal(report.completed, false);
      assert.equal(report.status, 'blocked');
      assert.ok(report.error);
    }
  }
});
