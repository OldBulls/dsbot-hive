#!/usr/bin/env node
/**
 * DSH 插件市场索引（format 1）生成器与校验器（零第三方依赖，三系统兼容）
 *
 * 从根目录 package.json、locale/*.json、icon.svg 与 versions.manifest.json
 * 确定性生成 docs/plugin-index/index.json 与 docs/plugin-index/icons/<name>.svg，
 * 并对照 @deepseek-ai/dsh-plugin-market-index format 1 规则逐项校验。
 *
 * 用法：
 *   node scripts/build-plugin-index.mjs --check
 *   node scripts/build-plugin-index.mjs --commit <40位小写SHA> [--timestamp <Unix秒>] [--out docs/plugin-index]
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { createHash } from 'node:crypto';
import {checkRenderChain, requireReleaseRender, shellPath} from './lib/render-policy.mjs';
import { inventoryPath, prepareIndexUpdate, regular, verifyInventory } from './lib/upgrade-coverage.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const REPO_ROOT = path.resolve(__dirname, '..');
export const DEFAULT_INDEX_URL = 'https://oldbulls.github.io/dsbot-hive/plugin-index/index.json';
export const DEFAULT_OUT_DIR = path.join(REPO_ROOT, 'docs', 'plugin-index');

const LANGUAGE_ID_RE = /^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/u;
const PACKAGE_NAME_RE = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/u;
const NUMERIC = '(?:0|[1-9]\\d*)';
const PRERELEASE_PART = `(?:${NUMERIC}|\\d*[a-zA-Z-][0-9a-zA-Z-]*)`;
const SEMVER_RE = new RegExp(
  `^${NUMERIC}\\.${NUMERIC}\\.${NUMERIC}(?:-${PRERELEASE_PART}(?:\\.${PRERELEASE_PART})*)?(?:\\+[0-9a-zA-Z-]+(?:\\.[0-9a-zA-Z-]+)*)?$`,
  'u'
);
const COMMIT_RE = /^[0-9a-f]{40}$/u;
const PATH_SEGMENT_RE = /^[A-Za-z0-9._@+-]+$/u;
const DATA_ICON_RE = /^data:(?:image\/svg\+xml|image\/png|image\/jpeg|image\/webp);base64,([A-Za-z0-9+/]*={0,2})$/u;
const MAX_INLINE_ICON_BYTES = 32 * 1024;
const MAX_PUBLISH_TIMESTAMP = 1e11;

function readJson(absPath) {
  return JSON.parse(fs.readFileSync(absPath, 'utf8'));
}

function readJsonOptional(absPath) {
  if (!fs.existsSync(absPath)) return null;
  return readJson(absPath);
}

function runGit(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function fail(jsonPath, reason) {
  const err = new Error(`${jsonPath} ${reason}`);
  err.jsonPath = jsonPath;
  err.reason = reason;
  throw err;
}

function assertObject(val, p) {
  if (typeof val !== 'object' || val === null || Array.isArray(val)) fail(p, 'must be an object');
  return val;
}

function assertNonEmptyString(val, p) {
  if (typeof val !== 'string' || val.trim() === '') fail(p, 'must be a non-empty string');
  return val;
}

function assertLocalizedText(val, p) {
  if (typeof val === 'string') return assertNonEmptyString(val, p);
  const obj = assertObject(val, p);
  for (const [lang, text] of Object.entries(obj)) {
    if (!LANGUAGE_ID_RE.test(lang)) fail(`${p}.${lang}`, 'must be keyed by a lowercase language id');
    assertNonEmptyString(text, `${p}.${lang}`);
  }
  if (!Object.hasOwn(obj, 'en')) fail(p, 'must contain en');
  return obj;
}

function assertHttpUrl(val, p, protocols, allowQueryOrHash = false) {
  const text = assertNonEmptyString(val, p);
  let u;
  try {
    u = new URL(text);
  } catch {
    fail(p, 'must be an absolute URL');
  }
  if (!protocols.includes(u.protocol)) fail(p, `must use ${protocols.join(' or ')}`);
  if (u.username !== '' || u.password !== '') fail(p, 'must not contain credentials');
  if (!allowQueryOrHash && (u.href.includes('?') || u.href.includes('#'))) {
    fail(p, 'must not contain a query or fragment');
  }
  return u;
}

function assertPackagePath(val, p) {
  const text = assertNonEmptyString(val, p);
  if (text.split('/').some((seg) => seg === '.' || seg === '..' || !PATH_SEGMENT_RE.test(seg))) {
    fail(p, 'must be a relative directory without . or ..');
  }
  return text;
}

/**
 * 严格按 DSH format 1 规范校验解析后的索引对象（对齐 @deepseek-ai/dsh-plugin-market-index）。
 */
export function validateMarketIndexV1(doc, indexUrl = DEFAULT_INDEX_URL) {
  const baseUrl = new URL(indexUrl);
  const root = assertObject(doc, '$');
  if (root.format !== 1) fail('$.format', 'must be 1');
  assertLocalizedText(root.title, '$.title');
  if (Object.hasOwn(root, 'description')) assertLocalizedText(root.description, '$.description');

  const categories = {};
  const labels = {};
  const sortKeys = {};
  if (Object.hasOwn(root, 'metadata')) {
    const md = assertObject(root.metadata, '$.metadata');
    if (Object.hasOwn(md, 'categories')) {
      for (const [id, entry] of Object.entries(assertObject(md.categories, '$.metadata.categories'))) {
        if (!id) fail('$.metadata.categories', 'must not declare an empty id');
        const eObj = assertObject(entry, `$.metadata.categories.${id}`);
        assertLocalizedText(eObj.title, `$.metadata.categories.${id}.title`);
        categories[id] = true;
      }
    }
    if (Object.hasOwn(md, 'labels')) {
      for (const [id, entry] of Object.entries(assertObject(md.labels, '$.metadata.labels'))) {
        if (!id) fail('$.metadata.labels', 'must not declare an empty id');
        const eObj = assertObject(entry, `$.metadata.labels.${id}`);
        assertLocalizedText(eObj.title, `$.metadata.labels.${id}.title`);
        labels[id] = true;
      }
    }
    if (Object.hasOwn(md, 'sortKeys')) {
      for (const [id, entry] of Object.entries(assertObject(md.sortKeys, '$.metadata.sortKeys'))) {
        if (!id) fail('$.metadata.sortKeys', 'must not declare an empty id');
        const eObj = assertObject(entry, `$.metadata.sortKeys.${id}`);
        assertLocalizedText(eObj.title, `$.metadata.sortKeys.${id}.title`);
        if (eObj.order !== 'asc' && eObj.order !== 'desc') {
          fail(`$.metadata.sortKeys.${id}.order`, 'must be "asc" or "desc"');
        }
        sortKeys[id] = true;
      }
    }
  }

  if (!Array.isArray(root.plugins) || root.plugins.length === 0) {
    fail('$.plugins', 'must be a non-empty array');
  }

  const seenNames = new Set();
  for (let i = 0; i < root.plugins.length; i += 1) {
    const pp = `$.plugins[${i}]`;
    const pObj = assertObject(root.plugins[i], pp);
    const name = assertNonEmptyString(pObj.name, `${pp}.name`);
    if (name.length > 214 || !PACKAGE_NAME_RE.test(name)) fail(`${pp}.name`, 'must be a valid npm package name');
    if (seenNames.has(name)) fail(`${pp}.name`, `duplicates ${name}`);
    seenNames.add(name);

    if (Object.hasOwn(pObj, 'title')) assertLocalizedText(pObj.title, `${pp}.title`);
    if (Object.hasOwn(pObj, 'description')) assertLocalizedText(pObj.description, `${pp}.description`);
    if (Object.hasOwn(pObj, 'author')) assertNonEmptyString(pObj.author, `${pp}.author`);
    if (Object.hasOwn(pObj, 'homepage')) assertHttpUrl(pObj.homepage, `${pp}.homepage`, ['https:', 'http:'], true);

    if (Object.hasOwn(pObj, 'icon')) {
      const iconText = assertNonEmptyString(pObj.icon, `${pp}.icon`);
      if (iconText.startsWith('data:')) {
        const m = DATA_ICON_RE.exec(iconText);
        if (!m || !m[1]) fail(`${pp}.icon`, 'must be a valid base64 data URL');
        const decodedBytes = Math.floor((m[1].length / 4) * 3) - (m[1].endsWith('==') ? 2 : m[1].endsWith('=') ? 1 : 0);
        if (decodedBytes > MAX_INLINE_ICON_BYTES) fail(`${pp}.icon`, 'exceeds 32 KiB limit');
      } else {
        const resolved = new URL(iconText, baseUrl);
        if (resolved.protocol !== 'https:' && resolved.origin !== baseUrl.origin) {
          fail(`${pp}.icon`, 'must resolve to https or the index origin');
        }
      }
    }

    if (Object.hasOwn(pObj, 'repository')) {
      const repo = assertObject(pObj.repository, `${pp}.repository`);
      assertHttpUrl(repo.url, `${pp}.repository.url`, ['https:', 'http:']);
      if (Object.hasOwn(repo, 'directory')) assertPackagePath(repo.directory, `${pp}.repository.directory`);
    }

    if (Object.hasOwn(pObj, 'metadata') && pObj.metadata !== null) {
      const pmd = assertObject(pObj.metadata, `${pp}.metadata`);
      if (Object.hasOwn(pmd, 'category') && pmd.category !== null) {
        const cid = assertNonEmptyString(pmd.category, `${pp}.metadata.category`);
        if (!Object.hasOwn(categories, cid)) fail(`${pp}.metadata.category`, `references undeclared id ${cid}`);
      }
      if (Object.hasOwn(pmd, 'labels') && pmd.labels !== null) {
        if (!Array.isArray(pmd.labels)) fail(`${pp}.metadata.labels`, 'must be an array');
        const seenLabels = new Set();
        for (let li = 0; li < pmd.labels.length; li += 1) {
          const lid = assertNonEmptyString(pmd.labels[li], `${pp}.metadata.labels[${li}]`);
          if (!Object.hasOwn(labels, lid)) fail(`${pp}.metadata.labels[${li}]`, `references undeclared id ${lid}`);
          if (seenLabels.has(lid)) fail(`${pp}.metadata.labels`, `must not repeat label ${lid}`);
          seenLabels.add(lid);
        }
      }
      if (Object.hasOwn(pmd, 'keywords') && pmd.keywords !== null) {
        if (!Array.isArray(pmd.keywords)) fail(`${pp}.metadata.keywords`, 'must be an array');
        for (let ki = 0; ki < pmd.keywords.length; ki += 1) {
          if (typeof pmd.keywords[ki] !== 'string') fail(`${pp}.metadata.keywords[${ki}]`, 'must be a string');
        }
      }
      if (Object.hasOwn(pmd, 'sortKeys') && pmd.sortKeys !== null) {
        for (const [sid, sval] of Object.entries(assertObject(pmd.sortKeys, `${pp}.metadata.sortKeys`))) {
          if (!Object.hasOwn(sortKeys, sid)) fail(`${pp}.metadata.sortKeys.${sid}`, `references undeclared id ${sid}`);
          if (sval !== null && (typeof sval !== 'number' || !Number.isFinite(sval))) {
            fail(`${pp}.metadata.sortKeys.${sid}`, 'must be a finite number or null');
          }
        }
      }
    }

    if (!Array.isArray(pObj.versions) || pObj.versions.length === 0) {
      fail(`${pp}.versions`, 'must be a non-empty array');
    }
    const seenVersions = new Set();
    for (let vi = 0; vi < pObj.versions.length; vi += 1) {
      const vp = `${pp}.versions[${vi}]`;
      const vObj = assertObject(pObj.versions[vi], vp);
      const ver = assertNonEmptyString(vObj.version, `${vp}.version`);
      if (!SEMVER_RE.test(ver)) fail(`${vp}.version`, 'must be an exact SemVer version');
      if (seenVersions.has(ver)) fail(`${vp}.version`, `duplicates ${ver}`);
      seenVersions.add(ver);

      const ts = vObj.publishTimestamp;
      if (typeof ts !== 'number' || !Number.isInteger(ts) || ts < 0 || ts >= MAX_PUBLISH_TIMESTAMP) {
        fail(`${vp}.publishTimestamp`, 'must be an integer Unix timestamp in seconds');
      }

      const src = assertObject(vObj.source, `${vp}.source`);
      if (src.type === 'npm') {
        if (Object.hasOwn(src, 'registry')) assertHttpUrl(src.registry, `${vp}.source.registry`, ['https:', 'http:']);
      } else if (src.type === 'git') {
        const gitU = assertHttpUrl(src.url, `${vp}.source.url`, ['https:']);
        if (gitU.href !== src.url) fail(`${vp}.source.url`, 'must be a canonical URL');
        if (!/^(?:\/[^/]+){2,}$/u.test(gitU.pathname)) fail(`${vp}.source.url`, 'must name a repository');
        if (/\.(?:tgz|tar\.gz)$/iu.test(gitU.pathname)) fail(`${vp}.source.url`, 'must not be a tarball');
        const commit = assertNonEmptyString(src.commit, `${vp}.source.commit`);
        if (!COMMIT_RE.test(commit)) fail(`${vp}.source.commit`, 'must be a lowercase 40-hex-digit commit SHA');
        if (Object.hasOwn(src, 'path')) assertPackagePath(src.path, `${vp}.source.path`);
      } else {
        fail(`${vp}.source.type`, 'must be "npm" or "git"');
      }

      if (Object.hasOwn(vObj, 'engines')) {
        const eng = assertObject(vObj.engines, `${vp}.engines`);
        if (Object.hasOwn(eng, 'dsh')) {
          const range = assertNonEmptyString(eng.dsh, `${vp}.engines.dsh`);
          if (range.startsWith('workspace:')) fail(`${vp}.engines.dsh`, 'must not be a workspace: range');
        }
      }
    }
  }
  return { ok: true, pluginCount: root.plugins.length };
}

function loadLocalizedMeta(repoRoot) {
  const title = {};
  const description = {};
  for (const lang of ['en', 'zh', 'ja', 'ko']) {
    const loc = readJsonOptional(path.join(repoRoot, 'locale', `${lang}.json`));
    if (loc?.meta?.title) title[lang] = String(loc.meta.title).trim();
    if (loc?.meta?.description) description[lang] = String(loc.meta.description).trim();
  }
  if (!title.en) title.en = 'dsbot-hive Personal AI Team Base';
  if (!description.en) description.en = 'Guided setup for a personal multi-Bot AI team, Obsidian knowledge base, and 2.0 workbench.';
  return { title, description };
}

export function buildIndexObject({ repoRoot = REPO_ROOT, commit, publishTimestamp, indexUrl = DEFAULT_INDEX_URL } = {}) {
  const pkg = readJson(path.join(repoRoot, 'package.json'));
  if (pkg.private === true) throw new Error('package.json 不得设置 private: true');
  if (!pkg?.dsh?.bundle?.patch) throw new Error('package.json 缺少 dsh.bundle.patch');

  const repoUrl = String(pkg.repository?.url || 'https://github.com/OldBulls/dsbot-hive')
    .replace(/^git\+/, '')
    .replace(/\.git$/, '');
  const homepage = String(pkg.homepage || `${repoUrl}#readme`);
  const dshEngine = String(pkg.engines?.dsh || '>=0.3.0-rc.2');
  const loc = loadLocalizedMeta(repoRoot);

  const indexDoc = {
    format: 1,
    title: {
      en: 'dsbot-hive Plugin Index',
      zh: 'dsbot-hive 插件索引',
      ja: 'dsbot-hive プラグインインデックス',
      ko: 'dsbot-hive 플러그인 인덱스',
    },
    description: {
      en: 'Official DeepSeek Harness plugin bundle index for dsbot-hive (personal AI team, Obsidian knowledge base, and 2.0 workbench).',
      zh: 'dsbot-hive 官方 DeepSeek Harness 插件索引：一键安装个人 AI 团队与知识库底座技能组合包。',
      ja: 'dsbot-hive 公式 DeepSeek Harness プラグインインデックス：個人 AI チームとナレッジベース構築スキルバンドル。',
      ko: 'dsbot-hive 공식 DeepSeek Harness 플러그인 인덱스: 개인 AI 팀과 지식 베이스 구축 스킬 번들.',
    },
    metadata: {
      categories: {
        productivity: {
          title: {
            en: 'Productivity & Workflow',
            zh: '效率与工作流',
            ja: '生産性・ワークフロー',
            ko: '생산성·워크플로',
          },
        },
      },
      labels: {
        skill: {
          title: { en: 'Agent Skill', zh: '技能包', ja: 'スキル', ko: '스킬' },
        },
        'multi-bot': {
          title: { en: 'Multi-Bot Team', zh: '多 Bot 团队', ja: 'マルチ Bot', ko: '멀티 Bot' },
        },
        'knowledge-base': {
          title: { en: 'Knowledge Base', zh: '知识库', ja: 'ナレッジベース', ko: '지식 베이스' },
        },
      },
    },
    plugins: [
      {
        name: pkg.name,
        title: loc.title,
        description: loc.description,
        icon: `icons/${pkg.name}.svg`,
        author: typeof pkg.author === 'string' ? pkg.author : String(pkg.author?.name || '程臻 (Cheng Zhen)'),
        homepage,
        repository: { url: repoUrl },
        metadata: {
          category: 'productivity',
          keywords: Array.isArray(pkg.keywords) ? pkg.keywords : [],
          labels: ['skill', 'multi-bot', 'knowledge-base'],
        },
        versions: [
          {
            version: pkg.version,
            publishTimestamp,
            source: {
              type: 'git',
              url: repoUrl,
              commit,
            },
            engines: {
              dsh: dshEngine,
            },
          },
        ],
      },
    ],
  };

  validateMarketIndexV1(indexDoc, indexUrl);
  return indexDoc;
}

function isGitRepo(dir) {
  if (!dir || !fs.existsSync(dir)) return false;
  try {
    return runGit(['rev-parse', '--is-inside-work-tree'], dir) === 'true';
  } catch {
    return false;
  }
}

function resolveGitRepoForIndexCheck(repoRoot, explicitGitDir = '') {
  if (explicitGitDir) {
    const resolved = path.resolve(explicitGitDir);
    if (!isGitRepo(resolved)) {
      throw new Error(`--git-dir 不是有效的 git 仓库：${resolved}`);
    }
    return { gitCwd: resolved, skipReason: '' };
  }

  // 若在私有源仓（含 sync.manifest.json），优先查 build.local.json 指向的公开仓
  if (fs.existsSync(path.join(repoRoot, 'sync.manifest.json'))) {
    const localCfg = readJsonOptional(path.join(repoRoot, 'build.local.json'));
    const pubDir = localCfg?.PUBLIC_REPO_DIR ? path.resolve(localCfg.PUBLIC_REPO_DIR) : '';
    if (pubDir && isGitRepo(pubDir)) {
      return { gitCwd: pubDir, skipReason: '' };
    }
    return { gitCwd: '', skipReason: 'private-source-repo' };
  }

  if (isGitRepo(repoRoot)) {
    return { gitCwd: repoRoot, skipReason: '' };
  }
  return { gitCwd: '', skipReason: 'not-a-git-repo' };
}

function verifyGitCommitForVersion({ gitCwd, commit, expectedName, expectedVersion }) {
  try {
    execFileSync('git', ['cat-file', '-e', `${commit}^{commit}`], {
      cwd: gitCwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch {
    throw new Error(`索引 source.commit (${commit}) 在 git 仓库（${gitCwd}）中不是有效的 commit 对象`);
  }

  let rawPkg;
  try {
    rawPkg = runGit(['show', `${commit}:package.json`], gitCwd);
  } catch {
    throw new Error(`索引 source.commit (${commit}) 对应的树中缺少 package.json`);
  }

  let commitPkg;
  try {
    commitPkg = JSON.parse(rawPkg);
  } catch (err) {
    throw new Error(`索引 source.commit (${commit}) 的 package.json 解析失败：${err.message}`);
  }
  if (commitPkg.name !== expectedName) {
    throw new Error(`commit ${commit} 的 package.json name (${commitPkg.name}) 与索引插件名 (${expectedName}) 不一致`);
  }
  if (commitPkg.version !== expectedVersion) {
    throw new Error(`commit ${commit} 的 package.json version (${commitPkg.version}) 与索引 version (${expectedVersion}) 不一致`);
  }
  if (commitPkg.private === true) {
    throw new Error(`commit ${commit} 的 package.json 不得设置 private: true`);
  }
  if (!commitPkg?.dsh?.bundle?.patch) {
    throw new Error(`commit ${commit} 的 package.json 缺少 dsh.bundle.patch 声明`);
  }
}

// X 是可安装本体，Y 仅回写索引及两个关联摘要。逐个校验原始对象，
// 不用工作区的替换引用、过滤器或未跟踪文件拼出另一份待测母版。
function verifyReleaseSource(gitCwd, root, commit, render = false) {
  const git = (...args) => execFileSync('git', ['--no-replace-objects', ...args], {
    cwd: gitCwd, stdio: ['ignore','pipe','pipe'], maxBuffer: 8 * 1024 * 1024,
    env: {...process.env, GIT_NO_LAZY_FETCH: '1'},
  });
  if (git('cat-file', '-t', commit).toString().trim() !== 'commit')
    throw Error('source.commit 必须直接指向本体提交');
  const index = 'docs/plugin-index/index.json';
  const derived = new Set([index, inventoryPath, 'scripts/update.mjs']);
  const inv = verifyInventory(root);
  const pending = new Set([...Object.keys(inv.files), inventoryPath, '.gitignore']);
  const tree = git('ls-tree','-rz','--full-tree',commit).toString().split('\0').filter(Boolean);
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-index-source-'));
  try {
    for (const row of tree) {
      const [,mode,id,file] = /^(100644|100755) blob ([0-9a-f]{40})\t(.+)$/u.exec(row) || [];
      if (!pending.delete(file)) throw Error('source.commit 包含未登记文件或非普通文件');
      const local = regular(root, file);
      const bytes = derived.has(file) ? git('cat-file','blob',id) : fs.readFileSync(local);
      const actual = createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
      if (actual !== id) throw Error('source.commit 与验收文件不一致：'+file);
      const target = regular(copy, file);
      fs.mkdirSync(path.dirname(target), {recursive:true});
      fs.writeFileSync(target, bytes, {flag:'wx',mode:parseInt(mode,8)});
    }
    if (pending.size) throw Error('source.commit 缺少发行文件：'+pending.values().next().value);
    // 在临时副本重演 X 到当前索引的唯一合法变换，禁止借更新摘要夹带脚本改动。
    const finish = prepareIndexUpdate(copy);
    fs.copyFileSync(regular(root,index), regular(copy,index));
    finish();
    for (const file of derived) {
      if (!fs.readFileSync(regular(copy,file)).equals(fs.readFileSync(regular(root,file))))
        throw Error('source.commit 与索引回写内容不符：'+file);
    }
    const shell = path.join(copy,'templates','workbench-shell');
    checkRenderChain(shell,true);
    if (render) {
      requireReleaseRender(shell);
      verifyInventory(copy);
      verifyInventory(root);
    }
  } finally {
    fs.rmSync(copy, {recursive:true,force:true,maxRetries:3});
  }
}

export function checkExistingIndex({
  repoRoot = REPO_ROOT,
  outDir = DEFAULT_OUT_DIR,
  indexUrl = DEFAULT_INDEX_URL,
  checkGit = true,
  gitRepoDir = '',
} = {}) {
  const pkg = readJson(path.join(repoRoot, 'package.json'));
  const manifest = readJsonOptional(path.join(repoRoot, 'versions.manifest.json'));
  const indexPath = path.join(outDir, 'index.json');
  if (!fs.existsSync(indexPath)) throw new Error(`缺少插件索引文件：${indexPath}`);
  const doc = readJson(indexPath);
  validateMarketIndexV1(doc, indexUrl);

  const entry = doc.plugins.find((p) => p.name === pkg.name);
  if (!entry) throw new Error(`索引缺少插件 ${pkg.name}`);
  const latest = entry.versions.find((v) => v.version === pkg.version);
  if (!latest) throw new Error(`索引缺少与 package.json 一致的版本 ${pkg.version}`);
  if (manifest?.skillVersion && pkg.version !== manifest.skillVersion) {
    throw new Error(`package.json version (${pkg.version}) 与 versions.manifest.json skillVersion (${manifest.skillVersion}) 不一致`);
  }
  if (pkg.engines?.dsh && latest.engines?.dsh !== pkg.engines.dsh) {
    throw new Error(`索引 engines.dsh (${latest.engines?.dsh}) 与 package.json (${pkg.engines.dsh}) 不一致`);
  }
  if (entry.icon && !entry.icon.startsWith('data:') && !/^https?:\/\//i.test(entry.icon)) {
    const iconFile = path.resolve(outDir, entry.icon);
    if (!fs.existsSync(iconFile)) throw new Error(`索引引用的相对图标文件不存在：${iconFile}`);
  }

  const release = fs.existsSync(path.join(repoRoot,'scripts/lib/render-policy.mjs')) ||
    fs.existsSync(path.join(repoRoot,inventoryPath));
  if (release && (!checkGit || latest.source.type !== 'git' || Object.hasOwn(latest.source,'path') ||
      latest.source.url !== pkg.repository?.url?.replace(/^git\+/, '').replace(/\.git$/, ''))) {
    throw Error('发行索引必须核验公开仓根目录的 Git 本体提交');
  }
  let gitVerified = false;
  let gitSkipReason = '';
  const gitVersions = entry.versions.filter((v) => v.source?.type === 'git');
  if (checkGit && gitVersions.length > 0) {
    const { gitCwd, skipReason } = resolveGitRepoForIndexCheck(repoRoot, gitRepoDir);
    if (gitCwd) {
      for (const verEntry of gitVersions) {
        verifyGitCommitForVersion({
          gitCwd,
          commit: verEntry.source.commit,
          expectedName: pkg.name,
          expectedVersion: verEntry.version,
        });
      }
      if (release) {
        const root = fs.existsSync(path.join(repoRoot, 'sync.manifest.json')) ? gitCwd : repoRoot;
        verifyReleaseSource(gitCwd, root, latest.source.commit);
      }
      gitVerified = true;
    } else {
      if (release) throw Error('无法读取发行索引对应的公开仓本体提交');
      gitSkipReason = skipReason || 'skipped';
    }
  }

  return {
    ok: true,
    indexPath,
    plugin: entry.name,
    version: latest.version,
    commit: latest.source?.commit || '',
    publishTimestamp: latest.publishTimestamp,
    icon: entry.icon || '',
    gitVerified,
    ...(gitSkipReason ? { gitSkipReason } : {}),
  };
}

function parseCliArgs(argv) {
  const opts = {
    check: false,
    commit: '',
    timestamp: null,
    outDir: DEFAULT_OUT_DIR,
    indexUrl: DEFAULT_INDEX_URL,
    gitRepoDir: '',
    noGitCheck: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--check') opts.check = true;
    else if (a === '--no-git-check') opts.noGitCheck = true;
    else if (a === '--commit' && argv[i + 1]) {
      opts.commit = String(argv[++i]).trim().toLowerCase();
    } else if (a === '--timestamp' && argv[i + 1]) {
      opts.timestamp = Number(argv[++i]);
    } else if (a === '--out' && argv[i + 1]) {
      opts.outDir = path.resolve(argv[++i]);
    } else if (a === '--index-url' && argv[i + 1]) {
      opts.indexUrl = String(argv[++i]).trim();
    } else if (a === '--git-dir' && argv[i + 1]) {
      opts.gitRepoDir = path.resolve(argv[++i]);
    }
  }
  return opts;
}

function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.check) {
    const res = checkExistingIndex({
      repoRoot: REPO_ROOT,
      outDir: opts.outDir,
      indexUrl: opts.indexUrl,
      checkGit: !opts.noGitCheck,
      gitRepoDir: opts.gitRepoDir,
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  let commit = opts.commit;
  if (!commit) {
    const existing = readJsonOptional(path.join(opts.outDir, 'index.json'));
    const existingCommit = existing?.plugins?.[0]?.versions?.[0]?.source?.commit;
    if (typeof existingCommit === 'string' && COMMIT_RE.test(existingCommit)) {
      commit = existingCommit;
    } else {
      commit = runGit(['rev-parse', 'HEAD'], REPO_ROOT).toLowerCase();
    }
  }
  if (!COMMIT_RE.test(commit)) {
    throw new Error(`无效 commit SHA（需 40 位小写十六进制）：${commit}`);
  }

  let publishTimestamp = opts.timestamp;
  if (!Number.isInteger(publishTimestamp)) {
    try {
      const gitTs = Number(runGit(['show', '-s', '--format=%ct', commit], REPO_ROOT));
      publishTimestamp = Number.isInteger(gitTs) && gitTs > 0 ? gitTs : Math.floor(Date.now() / 1000);
    } catch {
      publishTimestamp = Math.floor(Date.now() / 1000);
    }
  }

  const indexDoc = buildIndexObject({
    repoRoot: REPO_ROOT,
    commit,
    publishTimestamp,
    indexUrl: opts.indexUrl,
  });

  const pkg = readJson(path.join(REPO_ROOT, 'package.json'));
  shellPath();
  const finishIndex = opts.outDir === DEFAULT_OUT_DIR ? prepareIndexUpdate(REPO_ROOT) : null;
  if (opts.noGitCheck) throw Error('生成插件索引必须核实本体提交');
  const {gitCwd} = resolveGitRepoForIndexCheck(REPO_ROOT,opts.gitRepoDir);
  if (!gitCwd) throw Error('生成插件索引必须使用可核验的公开仓');
  verifyGitCommitForVersion({gitCwd,commit,expectedName:pkg.name,expectedVersion:pkg.version});
  verifyReleaseSource(gitCwd, REPO_ROOT, commit, true);
  fs.mkdirSync(path.join(opts.outDir, 'icons'), { recursive: true });
  const srcIcon = path.join(REPO_ROOT, String(pkg.icon || 'icon.svg'));
  const dstIcon = path.join(opts.outDir, 'icons', `${pkg.name}.svg`);
  if (!fs.existsSync(srcIcon)) throw new Error(`缺少包图标源文件：${srcIcon}`);
  fs.copyFileSync(srcIcon, dstIcon);

  const indexPath = path.join(opts.outDir, 'index.json');
  fs.writeFileSync(indexPath, JSON.stringify(indexDoc, null, 2) + '\n', 'utf8');

  finishIndex?.();
  const verified = checkExistingIndex({
    repoRoot: REPO_ROOT,
    outDir: opts.outDir,
    indexUrl: opts.indexUrl,
    checkGit: !opts.noGitCheck,
    gitRepoDir: opts.gitRepoDir,
  });
  console.log(JSON.stringify({ generated: true, ...verified }, null, 2));
}

const isDirectCli = (() => {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(__filename);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(__filename);
  }
})();
if (isDirectCli) {
  main();
}
