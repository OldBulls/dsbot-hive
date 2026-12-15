/**
 * DSH 组合包（bundle）外壳、SkillProvider 与插件索引（format 1）回归测试
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as bundleEntry from '../../index.mjs';
import {
  DEFAULT_INDEX_URL,
  buildIndexObject,
  checkExistingIndex,
  validateMarketIndexV1,
} from '../build-plugin-index.mjs';
import { resolveSkillDir, verifyStepObjective } from '../state-ctl.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');

test('dsh-bundle: 根目录 package.json、cordis.patch.yml、icon.svg 与多语 locale 完整合法', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'versions.manifest.json'), 'utf8'));

  assert.equal(pkg.name, 'dsbot-hive');
  assert.equal(pkg.version, manifest.skillVersion, 'package.json version 须与 versions.manifest.json 一致');
  assert.notEqual(pkg.private, true, '组合包 package.json 不得设置 private: true');
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.main, 'index.mjs');
  assert.equal(pkg.dsh?.bundle?.patch, './cordis.patch.yml');
  assert.equal(pkg.engines?.dsh, '>=0.3.0-rc.2');
  assert.equal(pkg.scripts?.prepare, undefined, '纯 JS git 组合包不得声明 prepare 脚本以免触发 pnpm 构建授权');
  assert.equal(pkg.scripts?.build, undefined, '纯 JS git 组合包不得声明 build 脚本');
  assert.equal(pkg.dependencies, undefined, '组合包入口应零第三方 runtime 依赖');

  const patchPath = path.join(REPO_ROOT, 'cordis.patch.yml');
  assert.ok(fs.existsSync(patchPath));
  const patchYml = fs.readFileSync(patchPath, 'utf8');
  assert.match(patchYml, /^\s*-\s*insert\s*:/m);
  assert.match(patchYml, /id:\s*dsbot-hive-skill/);
  assert.match(patchYml, /name:\s*dsbot-hive/);

  const iconPath = path.join(REPO_ROOT, 'icon.svg');
  assert.ok(fs.existsSync(iconPath));
  const iconSvg = fs.readFileSync(iconPath, 'utf8');
  assert.ok(iconSvg.includes('<svg') && !/https?:\/\/(?!www\.w3\.org\/2000\/svg)/i.test(iconSvg));

  for (const lang of ['en', 'zh', 'ja', 'ko']) {
    const locFile = path.join(REPO_ROOT, 'locale', `${lang}.json`);
    assert.ok(fs.existsSync(locFile), `缺少 locale/${lang}.json`);
    const loc = JSON.parse(fs.readFileSync(locFile, 'utf8'));
    assert.ok(loc?.meta?.title && loc?.meta?.description, `locale/${lang}.json 缺少 meta.title/description`);
    if (loc.meta.detail) {
      assert.ok(fs.existsSync(path.join(REPO_ROOT, loc.meta.detail)), `locale/${lang}.json detail 文件不存在`);
    }
  }
});

test('dsh-bundle: index.mjs 正确导出 Cordis 插件并向 ctx.skills 注册有效 SkillProvider', async () => {
  assert.equal(bundleEntry.name, 'dsbot-hive-skill');
  assert.deepEqual(bundleEntry.inject, ['skills']);
  assert.equal(typeof bundleEntry.apply, 'function');
  assert.equal(bundleEntry.BUNDLED_SKILL_RANK, 600);

  let registeredFactory = null;
  const fakeCtx = {
    skills: {
      registerProvider(factory) {
        registeredFactory = factory;
        return () => {};
      },
    },
  };
  bundleEntry.apply(fakeCtx);
  assert.equal(typeof registeredFactory, 'function');

  const provider = registeredFactory();
  assert.equal(provider.name, 'dsbot-hive');

  const candidates = await provider.list();
  assert.equal(candidates.length, 1);
  const cand = candidates[0];
  assert.equal(cand.name, 'dsbot-hive');
  assert.ok(typeof cand.description === 'string' && cand.description.length > 20);
  assert.deepEqual(cand.invocation, { modelInvocable: true, userInvocable: true });
  assert.equal(cand.provider, 'dsbot-hive');
  assert.equal(cand.source, 'bundled');
  assert.equal(cand.rank, 600);
  assert.equal(cand.resourceBase?.kind, 'directory');
  assert.equal(path.resolve(cand.resourceBase.path), path.resolve(REPO_ROOT));
  assert.ok(fs.existsSync(path.join(cand.resourceBase.path, 'SKILL.md')));
  assert.ok(fs.existsSync(path.join(cand.resourceBase.path, 'references', '18-install-v2-stages.md')));

  const def = await provider.get(cand);
  assert.equal(def.name, 'dsbot-hive');
  assert.equal(def.provider, 'dsbot-hive');
  assert.equal(def.source, 'bundled');
  assert.equal(def.resourceBase.path, cand.resourceBase.path);
  assert.ok(def.content.includes('# 个人 AI 团队与知识库底座搭建向导'));
  assert.equal(def.content.startsWith('---'), false, 'get() 返回的 content 应剥离顶部 YAML frontmatter');
});

test('dsh-bundle: parseSkillMarkdown 兼容 CRLF、带引号 frontmatter 与无 frontmatter 输入', () => {
  const crlf = '---\r\nname: "dsbot-hive"\r\ndescription: \'测试描述\'\r\n---\r\n# 正文\r\n内容';
  const parsed = bundleEntry.parseSkillMarkdown(crlf);
  assert.equal(parsed.name, 'dsbot-hive');
  assert.equal(parsed.description, '测试描述');
  assert.equal(parsed.content, '# 正文\r\n内容');

  const plain = '# 无头部正文';
  const parsedPlain = bundleEntry.parseSkillMarkdown(plain);
  assert.equal(parsedPlain.name, 'dsbot-hive');
  assert.equal(parsedPlain.content, '# 无头部正文');
});

test('plugin-index: docs/plugin-index/index.json 严格通过 format 1 校验且拒绝违规输入', () => {
  const checked = checkExistingIndex({ repoRoot: REPO_ROOT });
  assert.equal(checked.ok, true);
  assert.equal(checked.plugin, 'dsbot-hive');
  assert.equal(checked.version, '2.0.0');
  assert.match(checked.commit, /^[0-9a-f]{40}$/);
  assert.equal(checked.icon, 'icons/dsbot-hive.svg');

  const sample = buildIndexObject({
    repoRoot: REPO_ROOT,
    commit: '0123456789abcdef0123456789abcdef01234567',
    publishTimestamp: 1797300000,
    indexUrl: DEFAULT_INDEX_URL,
  });
  assert.equal(validateMarketIndexV1(sample, DEFAULT_INDEX_URL).ok, true);

  // 违规 1：title 缺 en
  const badNoEn = structuredClone(sample);
  delete badNoEn.title.en;
  assert.throws(() => validateMarketIndexV1(badNoEn, DEFAULT_INDEX_URL), /must contain en/);

  // 违规 2：commit 非 40 位小写 hex
  const badSha = structuredClone(sample);
  badSha.plugins[0].versions[0].source.commit = 'ABCDEF';
  assert.throws(() => validateMarketIndexV1(badSha, DEFAULT_INDEX_URL), /40-hex-digit/);

  // 违规 3：format 非 1
  const badFmt = structuredClone(sample);
  badFmt.format = 2;
  assert.throws(() => validateMarketIndexV1(badFmt, DEFAULT_INDEX_URL), /must be 1/);

  // 违规 4：引用未声明 label
  const badLabel = structuredClone(sample);
  badLabel.plugins[0].metadata.labels.push('undeclared-tag');
  assert.throws(() => validateMarketIndexV1(badLabel, DEFAULT_INDEX_URL), /undeclared id/);
});

function makeStubSkillDir(dir, { includeStateCtl = false } = {}) {
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), '---\nname: dsbot-hive\ndescription: stub\n---\n# Stub\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'scripts', 'preflight.mjs'), '// stub\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'versions.manifest.json'), JSON.stringify({ skillVersion: '2.0.0' }), 'utf8');
  if (includeStateCtl) {
    fs.copyFileSync(path.join(REPO_ROOT, 'scripts', 'state-ctl.mjs'), path.join(dir, 'scripts', 'state-ctl.mjs'));
  }
}

test('state-ctl: 插件目录模式（无 ~/.agents/skills）与 --skill-dir 在 s1-install / skills-installed 均通过', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dsbot-hive-statectl-plugin-'));
  const prevHome = process.env.HOME;
  const prevDshHome = process.env.DSH_HOME;
  try {
    const fakeHome = path.join(tmpRoot, 'home');
    const fakeDsh = path.join(tmpRoot, 'dsh-home');
    const pluginDir = path.join(fakeDsh, 'profiles', 'demo', 'node_modules', 'dsbot-hive');
    fs.mkdirSync(fakeHome, { recursive: true });
    makeStubSkillDir(pluginDir, { includeStateCtl: true });

    // 1. resolveSkillDir：自身在插件目录
    const selfRes = resolveSkillDir({ homeDir: fakeHome, env: { DSH_HOME: fakeDsh }, scriptSkillRoot: pluginDir });
    assert.equal(selfRes.ok, true);
    assert.equal(selfRes.dir, pluginDir);
    assert.equal(selfRes.source, 'self-plugin');
    assert.equal(selfRes.shadowWarning, '');

    // 2. resolveSkillDir：外部脚本路径无效时自动探测 DSH_HOME profile 插件目录
    const probeRes = resolveSkillDir({
      homeDir: fakeHome,
      env: { DSH_HOME: fakeDsh },
      scriptSkillRoot: path.join(tmpRoot, 'not-a-skill'),
    });
    assert.equal(probeRes.ok, true);
    assert.equal(probeRes.dir, pluginDir);
    assert.equal(probeRes.source, 'dsh-plugin');

    // 3. resolveSkillDir：显式 --skill-dir 严格校验不隐式回落
    const flagOk = resolveSkillDir({ explicitSkillDir: pluginDir, homeDir: fakeHome, env: {} });
    assert.equal(flagOk.ok, true);
    assert.equal(flagOk.source, 'flag');
    const flagBad = resolveSkillDir({
      explicitSkillDir: path.join(tmpRoot, 'missing-dir'),
      homeDir: fakeHome,
      env: { DSH_HOME: fakeDsh },
      scriptSkillRoot: pluginDir,
    });
    assert.equal(flagBad.ok, false);
    assert.equal(flagBad.source, 'flag');

    // 4. 空环境（既无插件目录也无 ~/.agents/skills）返回失败
    const noneRes = resolveSkillDir({
      homeDir: fakeHome,
      env: {},
      scriptSkillRoot: path.join(tmpRoot, 'not-a-skill'),
    });
    assert.equal(noneRes.ok, false);
    assert.equal(noneRes.source, 'none');

    // 5. 真实 CLI 进程从插件目录（含 pnpm 风格 symlink 路径）运行 state-ctl：init → s0-probe → s1-install（不传 --skill-dir）
    const pnpmRealPluginDir = path.join(fakeDsh, 'profiles', 'demo', 'node_modules', '.pnpm', 'dsbot-hive@2.0.0', 'node_modules', 'dsbot-hive');
    const symlinkPluginDir = path.join(fakeDsh, 'profiles', 'demo', 'node_modules', 'dsbot-hive-link');
    makeStubSkillDir(pnpmRealPluginDir, { includeStateCtl: true });
    fs.symlinkSync(pnpmRealPluginDir, symlinkPluginDir, 'dir');

    const stateCtlPath = path.join(symlinkPluginDir, 'scripts', 'state-ctl.mjs');
    const cliEnv = { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome, DSH_HOME: fakeDsh };
    execFileSync(process.execPath, [stateCtlPath, 'init'], { env: cliEnv, encoding: 'utf8' });
    execFileSync(process.execPath, [stateCtlPath, 'verify-and-advance', '--step', 's0-probe'], {
      env: cliEnv,
      encoding: 'utf8',
    });
    const s1Out = JSON.parse(
      execFileSync(process.execPath, [stateCtlPath, 'verify-and-advance', '--step', 's1-install'], {
        env: cliEnv,
        encoding: 'utf8',
      })
    );
    assert.equal(s1Out.ok, true);
    assert.equal(s1Out.verified, true);
    assert.ok(s1Out.detail.includes(fs.realpathSync(pnpmRealPluginDir)));
    assert.ok(s1Out.detail.includes('来源=self-plugin'));

    // 6. CLI 支持 --skill-dir=<path> 语法
    const s1FlagOut = JSON.parse(
      execFileSync(process.execPath, [stateCtlPath, 'verify-and-advance', '--step', 's1-install', `--skill-dir=${pluginDir}`], {
        env: cliEnv,
        encoding: 'utf8',
      })
    );
    assert.equal(s1FlagOut.ok, true);
    assert.ok(s1FlagOut.detail.includes('来源=flag'));

    // 7. 兼容 1.x 的 skills-installed 步骤同口径支持插件目录
    process.env.HOME = fakeHome;
    process.env.DSH_HOME = fakeDsh;
    const legacyCheck = verifyStepObjective('skills-installed', {}, { _scriptSkillRoot: path.join(tmpRoot, 'not-a-skill') });
    assert.equal(legacyCheck.ok, true);
    assert.ok(legacyCheck.detail.includes(pluginDir));
  } finally {
    if (prevHome === undefined) delete process.env.HOME;
    else process.env.HOME = prevHome;
    if (prevDshHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = prevDshHome;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('state-ctl: 插件目录与 ~/.agents/skills 同时存在时以当前执行入口为准且给出温和提示不误报', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dsbot-hive-statectl-both-'));
  try {
    const fakeHome = path.join(tmpRoot, 'home');
    const fakeDsh = path.join(tmpRoot, 'dsh-home');
    const pluginDir = path.join(fakeDsh, 'profiles', 'demo', 'node_modules', 'dsbot-hive');
    const fsDir = path.join(fakeHome, '.agents', 'skills', 'dsbot-hive');
    makeStubSkillDir(pluginDir);
    makeStubSkillDir(fsDir);

    const fromPlugin = resolveSkillDir({ homeDir: fakeHome, env: { DSH_HOME: fakeDsh }, scriptSkillRoot: pluginDir });
    assert.equal(fromPlugin.ok, true);
    assert.equal(fromPlugin.dir, pluginDir);
    assert.equal(fromPlugin.source, 'self-plugin');
    assert.match(fromPlugin.shadowWarning, /rank=500/);

    const fromFs = resolveSkillDir({ homeDir: fakeHome, env: { DSH_HOME: fakeDsh }, scriptSkillRoot: fsDir });
    assert.equal(fromFs.ok, true);
    assert.equal(fromFs.dir, fsDir);
    assert.equal(fromFs.source, 'self');
    assert.equal(fromFs.shadowWarning, '');

    // 纯文件系统环境（无 DSH 插件）回落命中 ~/.agents/skills/dsbot-hive
    const fsOnly = resolveSkillDir({
      homeDir: fakeHome,
      env: {},
      scriptSkillRoot: path.join(tmpRoot, 'not-a-skill'),
    });
    assert.equal(fsOnly.ok, true);
    assert.equal(fsOnly.dir, fsDir);
    assert.equal(fsOnly.source, 'filesystem');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('plugin-index: checkExistingIndex 校验 git commit 真实存在且 package.json.version 一致（非 git 目录优雅降级）', () => {
  // 当前仓库（公开仓直接验自身；私有源仓通过 build.local.json 验公开仓）
  const live = checkExistingIndex({ repoRoot: REPO_ROOT });
  assert.equal(live.ok, true);
  assert.equal(live.gitVerified, true);

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dsbot-hive-gitcheck-'));
  try {
    const miniRepo = path.join(tmpRoot, 'repo');
    fs.mkdirSync(path.join(miniRepo, 'locale'), { recursive: true });
    fs.writeFileSync(path.join(miniRepo, 'cordis.patch.yml'), '- insert:\n    id: dsbot-hive-skill\n    name: dsbot-hive\n', 'utf8');
    fs.writeFileSync(path.join(miniRepo, 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"></svg>\n', 'utf8');
    fs.writeFileSync(
      path.join(miniRepo, 'locale', 'en.json'),
      JSON.stringify({ meta: { title: 'dsbot-hive', description: 'test bundle' } }),
      'utf8'
    );
    const writePkg = (ver) =>
      fs.writeFileSync(
        path.join(miniRepo, 'package.json'),
        JSON.stringify({
          name: 'dsbot-hive',
          version: ver,
          type: 'module',
          main: 'index.mjs',
          dsh: { bundle: { patch: './cordis.patch.yml' } },
          engines: { dsh: '>=0.3.0-rc.2' },
        }),
        'utf8'
      );

    const gitEnv = {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    };
    const git = (args) => execFileSync('git', args, { cwd: miniRepo, env: gitEnv, encoding: 'utf8' }).trim();

    git(['init']);
    writePkg('1.9.9');
    git(['add', '.']);
    git(['commit', '-m', 'init 1.9.9']);
    const shaOld = git(['rev-parse', 'HEAD']);

    writePkg('2.0.0');
    fs.writeFileSync(path.join(miniRepo, 'versions.manifest.json'), JSON.stringify({ skillVersion: '2.0.0' }), 'utf8');
    git(['add', '.']);
    git(['commit', '-m', 'bump 2.0.0']);
    const shaNew = git(['rev-parse', 'HEAD']);

    const outDir = path.join(miniRepo, 'docs', 'plugin-index');
    fs.mkdirSync(path.join(outDir, 'icons'), { recursive: true });
    fs.copyFileSync(path.join(miniRepo, 'icon.svg'), path.join(outDir, 'icons', 'dsbot-hive.svg'));

    const validDoc = buildIndexObject({
      repoRoot: miniRepo,
      commit: shaNew,
      publishTimestamp: 1797300000,
      indexUrl: DEFAULT_INDEX_URL,
    });
    fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(validDoc, null, 2), 'utf8');

    // 正常：commit 真实存在且该 commit 的 package.json.version === 2.0.0
    const okRes = checkExistingIndex({ repoRoot: miniRepo, outDir });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.gitVerified, true);
    assert.equal(okRes.commit, shaNew);

    // 异常 1：不存在的 40 位 hex SHA
    const badShaDoc = structuredClone(validDoc);
    badShaDoc.plugins[0].versions[0].source.commit = 'deadbeef'.repeat(5);
    fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(badShaDoc, null, 2), 'utf8');
    assert.throws(() => checkExistingIndex({ repoRoot: miniRepo, outDir }), /不是有效的 commit/);

    // 异常 2：指向旧 commit（package.json.version=1.9.9 与索引 2.0.0 不一致）
    const mismatchDoc = structuredClone(validDoc);
    mismatchDoc.plugins[0].versions[0].source.commit = shaOld;
    fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(mismatchDoc, null, 2), 'utf8');
    assert.throws(() => checkExistingIndex({ repoRoot: miniRepo, outDir }), /package\.json version \(1\.9\.9\) 与索引 version \(2\.0\.0\) 不一致/);

    // 恢复合法索引后，拷贝到无 .git 目录的非 git 副本，应优雅降级跳过 git 检查
    fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(validDoc, null, 2), 'utf8');
    const nonGitCopy = path.join(tmpRoot, 'non-git-copy');
    fs.cpSync(miniRepo, nonGitCopy, {
      recursive: true,
      filter: (src) => path.basename(src) !== '.git',
    });
    const nonGitRes = checkExistingIndex({
      repoRoot: nonGitCopy,
      outDir: path.join(nonGitCopy, 'docs', 'plugin-index'),
    });
    assert.equal(nonGitRes.ok, true);
    assert.equal(nonGitRes.gitVerified, false);
    assert.equal(nonGitRes.gitSkipReason, 'not-a-git-repo');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('docs: 2.0 两段式引导、阶段 6 验收、SKILL.md 与四语 README 口径一致兼容 DSH 插件目录', () => {
  const s18a = fs.readFileSync(path.join(REPO_ROOT, 'references', '18a-prompt-stage1.md'), 'utf8');
  const s18b = fs.readFileSync(path.join(REPO_ROOT, 'references', '18b-prompt-stage2.md'), 'utf8');
  const s18 = fs.readFileSync(path.join(REPO_ROOT, 'references', '18-install-v2-stages.md'), 'utf8');
  const skillMd = fs.readFileSync(path.join(REPO_ROOT, 'SKILL.md'), 'utf8');

  for (const [name, content] of [
    ['18a-prompt-stage1.md', s18a],
    ['18b-prompt-stage2.md', s18b],
    ['18-install-v2-stages.md', s18],
  ]) {
    assert.ok(content.includes('node_modules/dsbot-hive'), `${name} 应说明 DSH 插件目录路径`);
    assert.ok(content.includes('--skill-dir'), `${name} 应说明 state-ctl 的 --skill-dir 参数`);
  }
  assert.ok(!s18.includes('ls ~/.agents/skills/dsbot-hive/SKILL.md'), '18-install-v2-stages.md 不得再写死 ls ~/.agents/skills/dsbot-hive/SKILL.md');
  assert.match(skillMd, /(?:DSH|DeepSeek Harness)\s*插件/, 'SKILL.md 应同步说明 DSH 插件安装方式');

  for (const file of ['README.md', 'README.en.md', 'README.ja.md', 'README.ko.md']) {
    const md = fs.readFileSync(path.join(REPO_ROOT, file), 'utf8');
    assert.ok(md.includes('dsh plugin --profile'), `${file} 方式二应包含等价 CLI 安装命令`);
    assert.ok(md.includes('node_modules/dsbot-hive'), `${file} 方式二应说明 2.0 两段式提示词对应的插件技能目录`);
  }
});
