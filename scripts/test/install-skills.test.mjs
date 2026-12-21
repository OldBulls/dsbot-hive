/**
 * 批量安装 Skill 单测：白名单、排除原因、dry-run 不落盘、缺 SKILL.md、含空格/中文路径、重试与错误分类。
 * 全部用临时目录 + 注入的 gitRunner，不碰网络、不碰 ~/.agents。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { execFile, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  LICENSE_WHITELIST,
  buildCatalog,
  candidateDirs,
  classifyGitError,
  installFromRepo,
  installGroup,
  installOne,
  planInstall,
} from '../install-skills.mjs';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'install-skills.mjs');

function tmp(name) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`));
}

function fakeLock(sources) {
  return { sources };
}

import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
// 目录分类单测的本地空归档，仅用于假来源，绝不登记到发行锁表。
const emptyArchive=gzipSync(Buffer.alloc(1024));
function src(overrides = {}) {
  return {
    id: 'demo-src', tarballSha256:createHash('sha256').update(emptyArchive).digest('hex'),
    upstream: 'https://example.invalid/demo.git',
    pinnedCommitSha: 'a'.repeat(40),
    license: { spdx: 'MIT', redistribution: true, commercialUse: true },
    install: { autoInstall: true, sourceSubPath: 'skills/' },
    skills: [{ name: 'demo-skill' }],
    ...overrides,
  };
}

test('白名单：MIT/Apache 可装，NOASSERTION 与 CC-BY-NC 被排除并给原因', () => {
  const catalog = buildCatalog(
    fakeLock([
      src({ id: 'mit', skills: [{ name: 'ok-skill' }] }),
      src({ id: 'apache', license: { spdx: 'Apache-2.0' }, skills: [{ name: 'apache-skill' }] }),
      src({ id: 'unknown', license: { spdx: 'NOASSERTION', redistribution: false }, install: { autoInstall: false }, skills: [{ name: 'unknown-skill' }] }),
      src({ id: 'nc', license: { spdx: 'CC-BY-NC-4.0', commercialUse: false }, install: { autoInstall: false }, skills: [{ name: 'nc-skill' }] }),
    ])
  );
  const byName = new Map(catalog.map((e) => [e.skill, e]));
  assert.equal(byName.get('ok-skill').installable, true);
  assert.equal(byName.get('apache-skill').installable, true);
  assert.equal(byName.get('unknown-skill').installable, false);
  assert.match(byName.get('unknown-skill').reasons.join('；'), /NOASSERTION 不在白名单/);
  assert.match(byName.get('unknown-skill').reasons.join('；'), /autoInstall=false/);
  assert.equal(byName.get('nc-skill').installable, false);
  assert.match(byName.get('nc-skill').reasons.join('；'), /NonCommercial/);
  assert.ok(LICENSE_WHITELIST.has('MIT') && LICENSE_WHITELIST.has('CC0-1.0'));
  assert.ok(!LICENSE_WHITELIST.has('CC-BY-NC-4.0'));
});

test('白名单：未锁 commit 或 subPath 是说明文字时也要排除', () => {
  const catalog = buildCatalog(
    fakeLock([
      src({ id: 'no-pin', pinnedCommitSha: 'UNKNOWN-HOLD', skills: [{ name: 'nopin' }] }),
      src({ id: 'prose', install: { autoInstall: true, sourceSubPath: '改写自某仓库（本机已装载改编版）' }, skills: [{ name: 'prose-skill' }] }),
    ])
  );
  for (const e of catalog) assert.equal(e.installable, false, e.skill);
  assert.match(catalog[0].reasons.join('；'), /40 位 commit/);
  assert.match(catalog[1].reasons.join('；'), /sourceSubPath 不是有效路径/);
});

test('planInstall：--only 里混入非白名单项时单独拒掉，不静默放过', () => {
  const catalog = buildCatalog(
    fakeLock([
      src({ id: 'good', skills: [{ name: 'good-skill' }] }),
      src({ id: 'bad', license: { spdx: 'NOASSERTION' }, install: { autoInstall: false }, skills: [{ name: 'bad-skill' }] }),
    ])
  );
  const plan = planInstall(catalog, { only: ['good-skill', 'bad-skill', 'no-such-skill'] });
  assert.deepEqual(plan.picked.map((e) => e.skill), ['good-skill']);
  assert.deepEqual(plan.rejected.map((e) => e.skill), ['bad-skill']);
  assert.deepEqual(plan.missing, ['no-such-skill']);
});

test('candidateDirs：subPath 是目录 / 是自身 / 为空三种写法都能定位', () => {
  assert.deepEqual(candidateDirs({ install: { sourceSubPath: 'skills/' } }, 'x').slice(0, 2), ['skills/x', 'skills']);
  assert.deepEqual(candidateDirs({ install: { sourceSubPath: 'skills/x' } }, 'x')[0], 'skills/x');
  assert.deepEqual(candidateDirs({ install: { sourceSubPath: null } }, 'x')[0], 'x');
});

function runnerMaking({ skillMd = true, layout = 'root', failTimes = 0, failKind = 'dns' } = {}) {
  let calls = 0;
  return async (args, { cwd } = {}) => {
    calls += 1;
    if (calls <= failTimes) return { code: 128, out: '', err: failKind === 'dns' ? 'Could not resolve host: github.com' : 'Permission denied (publickey)' };
    const cmd = args[0];
    if (cmd === 'init') return { code: 0, out: '', err: '' };
    if (cmd === 'remote') return { code: 0, out: '', err: '' };
    if (cmd === 'fetch') return { code: 0, out: '', err: '' };
    if (cmd === 'checkout') {
      if (skillMd) {
        const target = layout === 'root' ? cwd : path.join(cwd, 'skills', 'demo-skill');
        fs.mkdirSync(target, { recursive: true });
        fs.writeFileSync(path.join(target, 'SKILL.md'), '# demo\n', 'utf8');
      }
      return { code: 0, out: '', err: '' };
    }
    return { code: 0, out: '', err: '' };
  };
}

test('安装成功：复制目录并校验 SKILL.md', async () => {
  const dir = tmp('skills-ok');
  const entry = { skill: 'demo-skill', repo: 'https://example.invalid/demo.git', commit: 'a'.repeat(40), subPath: 'skills/' };
  const res = await installOne(entry, { dir, gitRunner: runnerMaking({ layout: 'skills' }) });
  assert.equal(res.ok, true);
  assert.ok(fs.existsSync(path.join(dir, 'demo-skill', 'SKILL.md')));
});

test('缺 SKILL.md 判失败，不留下半成品目录', async () => {
  const dir = tmp('skills-missing');
  const entry = { skill: 'demo-skill', repo: 'https://example.invalid/demo.git', commit: 'a'.repeat(40), subPath: 'skills/' };
  const res = await installOne(entry, { dir, gitRunner: runnerMaking({ skillMd: false }) });
  assert.equal(res.ok, false);
  assert.equal(res.kind, 'missing-skill-md');
  assert.equal(fs.existsSync(path.join(dir, 'demo-skill', 'SKILL.md')), false);
});

test('已存在的目标默认跳过，--force 才覆盖', async () => {
  const dir = tmp('skills-exist');
  fs.mkdirSync(path.join(dir, 'demo-skill'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'demo-skill', 'SKILL.md'), 'old', 'utf8');
  const entry = { skill: 'demo-skill', repo: 'https://example.invalid/demo.git', commit: 'a'.repeat(40), subPath: 'skills/' };
  const skipped = await installOne(entry, { dir, gitRunner: runnerMaking() });
  assert.equal(skipped.skipped, true);
  assert.equal(fs.readFileSync(path.join(dir, 'demo-skill', 'SKILL.md'), 'utf8'), 'old');
});

test('网络失败最多重试 2 次，并给出可读原因', async () => {
  const dir = tmp('skills-retry');
  const entry = { skill: 'demo-skill', repo: 'https://example.invalid/demo.git', commit: 'a'.repeat(40), subPath: null };
  let attempts = 0;
  const alwaysFail = async () => {
    attempts += 1;
    return { code: 128, out: '', err: 'fatal: unable to access: Could not resolve host: github.com' };
  };
  const res = await installOne(entry, { dir, gitRunner: alwaysFail });
  assert.equal(res.ok, false);
  assert.equal(res.kind, 'dns');
  assert.match(res.error, /域名解析失败/);
  assert.equal(attempts, 3, '首次 + 重试 2 次');
});

test('第三次成功：前两次 DNS 失败后能装上', async () => {
  const dir = tmp('skills-retry-ok');
  const entry = { skill: 'demo-skill', repo: 'https://example.invalid/demo.git', commit: 'a'.repeat(40), subPath: null };
  const res = await installOne(entry, { dir, gitRunner: runnerMaking({ failTimes: 2 }) });
  assert.equal(res.ok, true);
  assert.equal(res.attempts, 3);
});

test('错误分类：DNS / 权限 / 超时 / 不存在分开说', () => {
  assert.equal(classifyGitError('Could not resolve host: github.com'), 'dns');
  assert.equal(classifyGitError('git@github.com: Permission denied (publickey).'), 'auth');
  assert.equal(classifyGitError('fatal: operation timed out after 120000 ms'), 'timeout');
  assert.equal(classifyGitError('remote: Repository not found.'), 'notfound');
  assert.equal(classifyGitError('something odd'), 'other');
});

test('CLI dry-run：只打计划，不创建目录、不落任何文件', async () => {
  const dir = tmp('skills-dry');
  const target = path.join(dir, '技能 目录');
  fs.mkdirSync(target, { recursive: true });
  const before = fs.readdirSync(target);

  const out = await new Promise((resolve) => {
    execFile(
      process.execPath,
      [SCRIPT, '--only', 'better-notes', '--dry-run', '--dir', target],
      { encoding: 'utf8', timeout: 60000 },
      (err, stdout, stderr) => resolve({ err, stdout, stderr })
    );
  });
  assert.equal(out.err, null, out.stderr);
  assert.match(out.stdout, /dry-run/);
  assert.match(out.stdout, /better-notes/);
  assert.deepEqual(fs.readdirSync(target), before, 'dry-run 后目录必须为空');
});

test('CLI --only 指定非白名单项：拒绝并说明原因', async () => {
  const out = await new Promise((resolve) => {
    execFile(
      process.execPath,
      [SCRIPT, '--only', 'dbs-content', '--dry-run', '--dir', tmp('skills-deny')],
      { encoding: 'utf8', timeout: 60000 },
      (err, stdout, stderr) => resolve({ err, stdout, stderr })
    );
  });
  assert.equal(out.err?.code, 2);
  assert.match(out.stdout, /被排除/);
  assert.match(out.stdout, /NOASSERTION/);
  assert.match(out.stdout, /没有可安装项/);
});

test('路径含空格与中文也能装', async () => {
  const base = tmp('skills-中文');
  const dir = path.join(base, '我的 技能 目录');
  fs.mkdirSync(dir, { recursive: true });
  const entry = { skill: 'demo-skill', repo: 'https://example.invalid/demo.git', commit: 'a'.repeat(40), subPath: null };
  const res = await installOne(entry, { dir, gitRunner: runnerMaking() });
  assert.equal(res.ok, true);
  assert.ok(fs.existsSync(path.join(dir, 'demo-skill', 'SKILL.md')));
});

test('W371 摩擦点 5 & 6：libcurl 连接失败归类 timeout、GitError 错误前缀不重复拼接、homeDir 透传到软链目标', async () => {
  // 1) Failed to connect / Couldn't connect to server / Connection refused 均归类为 timeout
  assert.equal(
    classifyGitError("fatal: unable to access 'https://github.com/org/repo/': Failed to connect to github.com port 443 after 75003 ms: Couldn't connect to server"),
    'timeout'
  );
  assert.equal(classifyGitError('fatal: unable to connect: Connection refused'), 'timeout');

  // 2) installOne / installGroup 失败错误前缀不重复拼接两次
  const dir = tmp('skills-no-dup-prefix');
  const entryA = { skill: 'skill-a', repo: 'https://example.invalid/r.git', commit: 'a'.repeat(40), subPath: null };
  const entryB = { skill: 'skill-b', repo: 'https://example.invalid/r.git', commit: 'a'.repeat(40), subPath: null };
  const failRunner = async () => ({
    code: 128,
    out: '',
    err: "fatal: unable to access 'https://github.com/org/r/': Failed to connect to github.com port 443 after 75003 ms: Couldn't connect to server",
  });

  const oneRes = await installOne(entryA, { dir, gitRunner: failRunner, retries: 0 });
  assert.equal(oneRes.ok, false);
  assert.equal(oneRes.kind, 'timeout');
  assert.equal((oneRes.error.match(/连接超时/g) || []).length, 1, `不应重复拼接前缀：${oneRes.error}`);

  const grpRes = await installGroup([entryA, entryB], { dir, gitRunner: failRunner, retries: 0 });
  for (const r of grpRes.values()) {
    assert.equal(r.ok, false);
    assert.equal(r.kind, 'timeout');
    assert.equal((r.error.match(/连接超时/g) || []).length, 1, `installGroup 不应重复拼接前缀：${r.error}`);
  }

  // 3) CLI 主安装分支透传 homeDir 给 installOne / installGroup，且 linkClis 落到传入的 homeDir
  const scriptSrc = fs.readFileSync(SCRIPT, 'utf8');
  assert.match(scriptSrc, /installOne\(group\[0\],\s*\{[^}]*\bhomeDir\b/);
  assert.match(scriptSrc, /installGroup\(group,\s*\{[^}]*\bhomeDir\b/);

  const fakeHome = tmp('skills-fake-home');
  fs.mkdirSync(path.join(fakeHome, '.claude', 'skills'), { recursive: true });
  const repoDir = tmp('skills-fake-repo');
  fs.writeFileSync(path.join(repoDir, 'SKILL.md'), '# ok\n', 'utf8');
  const installDir = path.join(fakeHome, '.agents', 'skills');
  const linkedRes = installFromRepo(entryA, repoDir, { dir: installDir, linkClis: true, homeDir: fakeHome });
  assert.equal(linkedRes.ok, true);
  assert.ok(fs.existsSync(path.join(fakeHome, '.claude', 'skills', 'skill-a')), '软链应创建在传入的 homeDir 下');
});

test('显式选择已撤下或空的技能时不回落到全部安装，保留用户自建文件', () => {
  const home = tmp('skills-user');
  const dir = path.join(home, '.agents', 'skills', 'retired-example');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'SKILL.md');
  fs.writeFileSync(file, '用户自定义内容');
  for (const flag of ['--only', '--install-restricted']) {
    for (const args of [[flag, 'retired-example'], ['--all', flag, ','], ['--all', flag]]) {
      const result = spawnSync(process.execPath, [SCRIPT, ...args, '--dry-run', '--user-authorized'], {
        env: { ...process.env, HOME: home, USERPROFILE: home, GIT_ALLOW_PROTOCOL: 'file' },
        encoding: 'utf8', timeout: 30000,
      });
      assert.ifError(result.error);
      assert.ok(result.status > 0);
      assert.doesNotMatch(result.stdout, /计划安装 [1-9]/);
      assert.equal(fs.readFileSync(file, 'utf8'), '用户自定义内容');
      assert.deepEqual(fs.readdirSync(path.dirname(dir)), ['retired-example']);
    }
  }
});
