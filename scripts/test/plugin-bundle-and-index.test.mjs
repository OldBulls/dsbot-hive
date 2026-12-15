/**
 * DSH 组合包（bundle）外壳、SkillProvider 与插件索引（format 1）回归测试
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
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
