#!/usr/bin/env node
/**
 * 2.0 Obsidian 知识库骨架一键初始化与工作台回绑脚本（scripts/init-kb-vault.mjs）
 *
 * 严格按 references/04b-obsidian-dirs-and-clipper.md 与 templates/vault-skeleton 执行：
 * 1. 复制 templates/vault-skeleton/ 到 <vault>（不增不减 16 个二级目录 + .gitkeep + 顶层索引 + 协议/模板 + .gitignore）；
 * 2. 复制 templates/obsidian-preset/{app,appearance,templates}.json 到 <vault>/.obsidian/，
 *    复制 templates/obsidian-cn-folders.css 到 <vault>/.obsidian/snippets/cn-folders.css，
 *    复制 templates/obsidian-preset/知识库总览.base 到 <vault>/知识库总览.base，
 *    复制 templates/web-clipper-default.json 到 <vault>/90_System/Templates/web-clipper-default.json；
 * 3. 复制 templates/private-vault-skeleton/ 到 <vault>_Private（独立私密库，可传 --private-vault 或 --no-private）；
 * 4. 绝不覆盖已有用户笔记（仅补缺失文件，显式传 --force 才覆盖模板文件）；拒绝同步盘禁区；
 * 5. 可选传入 --bind-workbench <工作台目录> 调用 bindKbVault 回绑 user/workbench.json 与 state.json.vaultPath。
 *
 * 用法：
 *   node scripts/init-kb-vault.mjs --vault <工作目录>/kb [--private-vault <工作目录>/kb_Private]
 *        [--bind-workbench <工作目录>/workbench] [--state-file <路径>] [--no-restart] [--json]
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bindKbVault } from './install-workbench.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const SKILL_ROOT = path.resolve(__dirname, '..');

const SYNC_DANGER_RE = /(Library\/Mobile Documents|OneDrive|Dropbox|Nutstore|坚果云|iCloudDrive)/i;

function getHomeDir() {
  return process.env.HOME || process.env.USERPROFILE || os.homedir();
}

function copyTreeMissingOnly(srcRoot, destRoot, { force = false } = {}) {
  let createdFiles = 0;
  let skippedFiles = 0;
  let createdDirs = 0;
  const walk = (srcDir, dstDir) => {
    if (!fs.existsSync(dstDir)) {
      fs.mkdirSync(dstDir, { recursive: true });
      createdDirs += 1;
    }
    for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {
      if (ent.name === '.DS_Store') continue;
      const srcPath = path.join(srcDir, ent.name);
      const dstPath = path.join(dstDir, ent.name);
      if (ent.isDirectory()) {
        walk(srcPath, dstPath);
      } else if (ent.isFile()) {
        if (fs.existsSync(dstPath) && !force) {
          skippedFiles += 1;
          continue;
        }
        fs.copyFileSync(srcPath, dstPath);
        createdFiles += 1;
      }
    }
  };
  walk(srcRoot, destRoot);
  return { createdDirs, createdFiles, skippedFiles };
}

function copySingleMissingOnly(srcFile, dstFile, { force = false } = {}) {
  if (!fs.existsSync(srcFile)) return { copied: false, reason: 'missing-src' };
  fs.mkdirSync(path.dirname(dstFile), { recursive: true });
  if (fs.existsSync(dstFile) && !force) return { copied: false, reason: 'exists' };
  fs.copyFileSync(srcFile, dstFile);
  return { copied: true, path: dstFile };
}

export async function initKbVault({
  vaultDir,
  privateVaultDir = '',
  noPrivate = false,
  bindWorkbenchDir = '',
  stateFile = '',
  homeDir = getHomeDir(),
  force = false,
  restart = true,
  skillRoot = SKILL_ROOT,
} = {}) {
  if (!vaultDir || !String(vaultDir).trim()) {
    throw new Error('缺少必需参数 --vault <知识库目录>（推荐 <总工作目录>/kb）');
  }
  const resolvedVault = path.resolve(String(vaultDir).trim());
  if (SYNC_DANGER_RE.test(resolvedVault.split(path.sep).join('/'))) {
    throw new Error(`知识库目录位于同步盘禁区（iCloud / OneDrive / Dropbox / 坚果云），拒绝初始化：${resolvedVault}`);
  }

  const vaultSkeleton = path.join(skillRoot, 'templates', 'vault-skeleton');
  const privateSkeleton = path.join(skillRoot, 'templates', 'private-vault-skeleton');
  const presetDir = path.join(skillRoot, 'templates', 'obsidian-preset');
  const cnCssSrc = path.join(skillRoot, 'templates', 'obsidian-cn-folders.css');
  const clipperSrc = path.join(skillRoot, 'templates', 'web-clipper-default.json');

  if (!fs.existsSync(vaultSkeleton)) {
    throw new Error(`缺少知识库骨架模板目录：${vaultSkeleton}`);
  }

  const mainStats = copyTreeMissingOnly(vaultSkeleton, resolvedVault, { force });

  // Obsidian 预设配置 + 中文目录名 CSS snippet + Bases 总览 + Web Clipper 模板
  const obsidianDir = path.join(resolvedVault, '.obsidian');
  const presetCopied = [];
  for (const name of ['app.json', 'appearance.json', 'templates.json']) {
    const r = copySingleMissingOnly(path.join(presetDir, name), path.join(obsidianDir, name), { force });
    if (r.copied) presetCopied.push(`.obsidian/${name}`);
  }
  const cssRes = copySingleMissingOnly(cnCssSrc, path.join(obsidianDir, 'snippets', 'cn-folders.css'), { force });
  if (cssRes.copied) presetCopied.push('.obsidian/snippets/cn-folders.css');
  const baseRes = copySingleMissingOnly(path.join(presetDir, '知识库总览.base'), path.join(resolvedVault, '知识库总览.base'), { force });
  if (baseRes.copied) presetCopied.push('知识库总览.base');
  const clipperDst = path.join(resolvedVault, '90_System', 'Templates', 'web-clipper-default.json');
  const clipperRes = copySingleMissingOnly(clipperSrc, clipperDst, { force });
  if (clipperRes.copied) presetCopied.push('90_System/Templates/web-clipper-default.json');

  // 独立私密库（默认 <vault>_Private）
  let resolvedPrivate = '';
  let privateStats = null;
  if (!noPrivate && fs.existsSync(privateSkeleton)) {
    resolvedPrivate = privateVaultDir
      ? path.resolve(String(privateVaultDir).trim())
      : `${resolvedVault}_Private`;
    if (SYNC_DANGER_RE.test(resolvedPrivate.split(path.sep).join('/'))) {
      throw new Error(`私密库目录位于同步盘禁区，拒绝初始化：${resolvedPrivate}`);
    }
    privateStats = copyTreeMissingOnly(privateSkeleton, resolvedPrivate, { force });
    // 私密库同步放置 cn-folders CSS 方便阅读
    copySingleMissingOnly(cnCssSrc, path.join(resolvedPrivate, '.obsidian', 'snippets', 'cn-folders.css'), { force });
  }

  // 若 state.json 已存在则同步更新 vaultPath / vaultName
  const resolvedStateFile =
    stateFile || process.env.DSBOT_HIVE_STATE_FILE || path.join(homeDir, '.dsbot-hive', 'state.json');
  let stateUpdated = false;
  if (fs.existsSync(resolvedStateFile)) {
    try {
      const st = JSON.parse(fs.readFileSync(resolvedStateFile, 'utf8'));
      if (st && typeof st === 'object') {
        st.vaultPath = resolvedVault;
        if (noPrivate) {
          st.noPrivateVault = true;
          delete st.privateVaultPath;
        } else if (resolvedPrivate) {
          st.privateVaultPath = resolvedPrivate;
          delete st.noPrivateVault;
        }
        const baseName = path.basename(resolvedVault).replace(/[^A-Za-z0-9_-]/g, '');
        if (!st.vaultName) st.vaultName = /^[A-Za-z][A-Za-z0-9_-]{1,31}$/.test(baseName) ? baseName : 'KnowledgeBase';
        st.updatedAt = new Date().toISOString();
        const tmp = `${resolvedStateFile}.tmp.${process.pid}.${Date.now()}`;
        fs.writeFileSync(tmp, JSON.stringify(st, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
        if (process.platform !== 'win32') {
          try { fs.chmodSync(tmp, 0o600); } catch { /* ignore */ }
        }
        fs.renameSync(tmp, resolvedStateFile);
        stateUpdated = true;
      }
    } catch {
      // ignore invalid state
    }
  }

  let workbenchBind = null;
  if (bindWorkbenchDir && String(bindWorkbenchDir).trim()) {
    workbenchBind = await bindKbVault(bindWorkbenchDir, resolvedVault, {
      homeDir,
      stateFile: resolvedStateFile,
      restart,
    });
  }

  return {
    ok: true,
    vaultDir: resolvedVault,
    privateVaultDir: resolvedPrivate,
    mainStats,
    privateStats,
    presetCopied,
    webClipperTemplatePath: clipperDst,
    stateUpdated,
    workbenchBind,
  };
}

function parseCliArgs(argv) {
  const opts = {
    vaultDir: '',
    privateVaultDir: '',
    noPrivate: false,
    bindWorkbenchDir: '',
    stateFile: '',
    force: false,
    restart: true,
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--vault' || a === '--dest') opts.vaultDir = argv[++i] || '';
    else if (a === '--private-vault') opts.privateVaultDir = argv[++i] || '';
    else if (a === '--no-private') opts.noPrivate = true;
    else if (a === '--bind-workbench') opts.bindWorkbenchDir = argv[++i] || '';
    else if (a === '--state-file') opts.stateFile = argv[++i] || '';
    else if (a === '--force') opts.force = true;
    else if (a === '--no-restart') opts.restart = false;
    else if (a === '--json') opts.json = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error(`未知参数：${a}`);
  }
  return opts;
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
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(
      '用法：node scripts/init-kb-vault.mjs --vault <工作目录>/kb [--private-vault <目录>] [--no-private] [--bind-workbench <工作目录>/workbench] [--state-file <路径>] [--no-restart] [--json]'
    );
    process.exit(0);
  }
  initKbVault(opts)
    .then((res) => {
      if (opts.json) {
        console.log(JSON.stringify(res, null, 2));
      } else {
        console.log(`知识库骨架已初始化：${res.vaultDir}（新建目录 ${res.mainStats.createdDirs}，写入文件 ${res.mainStats.createdFiles}，跳过已有 ${res.mainStats.skippedFiles}）`);
        if (res.privateVaultDir) console.log(`独立私密库已初始化：${res.privateVaultDir}`);
        console.log(`Web Clipper 模板已就绪：${res.webClipperTemplatePath}`);
        if (res.workbenchBind) console.log(`工作台知识库已回绑：mode=${res.workbenchBind.mode} → ${res.workbenchBind.vaultDir}`);
      }
    })
    .catch((err) => {
      console.error(err?.message || err);
      process.exit(1);
    });
}
