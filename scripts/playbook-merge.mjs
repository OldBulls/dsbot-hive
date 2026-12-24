#!/usr/bin/env node
/**
 * 官方实战经验与用户个人经验安全整合脚本（scripts/playbook-merge.mjs）
 *
 * 分层边界（写死）：
 * - 官方经验（只读真源）：<技能目录>/references/17-playbook/**
 * - 用户个人经验（升级永不覆盖/删除）：~/.dsbot-hive/playbook-local/**
 * - 官方受管镜像：~/.dsbot-hive/playbook-local/_official/**（随版本刷新；若发现用户在 _official/ 内手改过，先救援到 _rescued/）
 * - 整合索引：~/.dsbot-hive/playbook-local/INDEX.md（带托管标记；若发现用户手写了无标记的同名 INDEX.md，自动改写 _index.md 绝不覆盖）
 * - 写入前整包备份个人目录至 ~/.dsbot-hive/backups/playbook-<时间戳>/；重复执行严格幂等；--dry-run/--check 零写盘。
 *
 * 用法：
 *   node scripts/playbook-merge.mjs [--sync|--check] [--dry-run] [--json]
 *        [--skill-dir <技能目录>] [--local-dir <本地经验目录>] [--backup-dir <备份根目录>] [--help|-h]
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { copyTree } from './lib/copy-tree.mjs';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const SKILL_ROOT = path.resolve(__dirname, '..');

export const MANAGED_INDEX_MARKER = '<!-- dsbot-hive:playbook-index:managed -->';
const OFFICIAL_SUBDIR = '_official';
const RESCUED_SUBDIR = '_rescued';
const RESCUED_FROM_SKILL_SUBDIR = '_rescued-from-skill';
const SYNC_META_NAME = '.sync.json';

function getHomeDir() {
  return process.env.HOME || process.env.USERPROFILE || os.homedir();
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

function makeTimestamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function toPosix(rel) {
  return String(rel || '').split(path.sep).join('/');
}

function readJsonQuiet(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function extractMdTitle(filePath, fallbackRel) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const m = /^\s*#\s+(.+)$/m.exec(raw);
    if (m && m[1].trim()) return m[1].trim();
  } catch {
    // ignore
  }
  return path.basename(fallbackRel, path.extname(fallbackRel));
}

function readSkillVersion(skillDir) {
  const manifest = readJsonQuiet(path.join(skillDir, 'versions.manifest.json'));
  return String(manifest?.skillVersion || '2.0.0');
}

function walkMarkdownFiles(rootDir, { skipTopDirs = new Set(), skipFiles = new Set() } = {}) {
  const out = [];
  if (!fs.existsSync(rootDir)) return out;
  const walk = (cur, depth) => {
    for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
      if (ent.name === '.DS_Store' || ent.name === '.git') continue;
      if (depth === 0 && ent.isDirectory() && skipTopDirs.has(ent.name)) continue;
      if (depth === 0 && ent.isFile() && skipFiles.has(ent.name)) continue;
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) {
        walk(full, depth + 1);
      } else if (ent.isFile() && ent.name.toLowerCase().endsWith('.md')) {
        const rel = toPosix(path.relative(rootDir, full));
        out.push({
          rel,
          abs: full,
          sha256: sha256File(full),
          title: extractMdTitle(full, rel),
        });
      }
    }
  };
  walk(rootDir, 0);
  out.sort((a, b) => a.rel.localeCompare(b.rel));
  return out;
}

function walkAllFiles(rootDir) {
  const out = [];
  if (!fs.existsSync(rootDir)) return out;
  const walk = (cur) => {
    for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
      if (ent.name === '.DS_Store' || ent.name === '.git') continue;
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile()) out.push({ rel: toPosix(path.relative(rootDir, full)), abs: full });
    }
  };
  walk(rootDir);
  out.sort((a, b) => a.rel.localeCompare(b.rel));
  return out;
}

function isManagedIndexFile(filePath) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return false;
  try {
    const head = fs.readFileSync(filePath, 'utf8').slice(0, 256);
    return head.includes(MANAGED_INDEX_MARKER);
  } catch {
    return false;
  }
}

function resolveTargetIndexFilename(localDir) {
  const primary = path.join(localDir, 'INDEX.md');
  if (!fs.existsSync(primary) || isManagedIndexFile(primary)) {
    return { filename: 'INDEX.md', conflictWithUserIndex: false };
  }
  return { filename: '_index.md', conflictWithUserIndex: true };
}

function normalizeTopicKey(rel) {
  const clean = toPosix(rel)
    .replace(/^_rescued(?:-from-skill)?\/(?:\d{8}-\d{6}(?:-[a-f0-9]+)?\/)?/i, '')
    .replace(/\.md$/i, '');
  const base = path.posix.basename(clean).toLowerCase();
  return { full: clean.toLowerCase(), base };
}

function findTopicOverlaps(officialList, personalList) {
  const overlaps = [];
  const offFiltered = officialList.filter((o) => o.rel !== 'README.md' && o.rel !== 'UPDATE-PROCESS.md');
  for (const p of personalList) {
    const pk = normalizeTopicKey(p.rel);
    if (pk.base === 'readme' || pk.base === 'index') continue;
    for (const o of offFiltered) {
      const ok = normalizeTopicKey(o.rel);
      const samePath = pk.full === ok.full;
      const sameBase = pk.base === ok.base && pk.base.length >= 3;
      if (samePath || sameBase) {
        overlaps.push({
          personalRel: p.rel,
          personalTitle: p.title,
          officialRel: o.rel,
          officialTitle: o.title,
          matchType: samePath ? 'same-path' : 'same-topic-name',
        });
      }
    }
  }
  return overlaps;
}

function classifyOfficialCategory(rel) {
  const seg = toPosix(rel).split('/')[0] || '';
  if (seg === 'platforms') return '平台规则';
  if (seg === 'dsbot') return 'DS Bot 运行时';
  if (seg === 'knowledge-base') return '知识库';
  if (seg === 'workbench') return '工作台';
  return '通用流程';
}

function renderManagedIndex({ skillVersion, officialList, personalList, topicOverlaps }) {
  const lines = [
    MANAGED_INDEX_MARKER,
    `# 实战经验总索引（官方 + 我的经验）`,
    '',
    `> 本索引由 \`scripts/playbook-merge.mjs\` 自动维护。官方经验来自 \`dsbot-hive v${skillVersion}\`（受管镜像位于 \`${OFFICIAL_SUBDIR}/\`，随升级安全刷新）；你的个人经验放在本目录根下（升级**绝不覆盖、绝不删除**）。`,
    '',
    `## 一、官方经验（来自 dsbot-hive v${skillVersion}，共 ${officialList.length} 篇）`,
    '',
    '| 分类 | 标题 | 文件 |',
    '|---|---|---|',
  ];
  for (const item of officialList) {
    const cat = classifyOfficialCategory(item.rel);
    const title = item.title.replace(/\|/g, '\\|');
    lines.push(`| ${cat} | ${title} | [${OFFICIAL_SUBDIR}/${item.rel}](${OFFICIAL_SUBDIR}/${item.rel}) |`);
  }

  lines.push('');
  lines.push(`## 二、我的经验（个人沉淀，升级绝不覆盖，共 ${personalList.length} 篇）`);
  lines.push('');
  if (personalList.length === 0) {
    lines.push('- 暂无个人沉淀文档。日常排障、平台踩坑或团队约定请写入本目录（`~/.dsbot-hive/playbook-local/`）或个人知识库，**切勿写入已安装的技能目录**。');
  } else {
    lines.push('| 来源标记 | 标题 | 文件 |');
    lines.push('|---|---|---|');
    for (const item of personalList) {
      const srcTag = item.rel.startsWith(`${RESCUED_FROM_SKILL_SUBDIR}/`)
        ? '从技能目录救援'
        : item.rel.startsWith(`${RESCUED_SUBDIR}/`)
          ? '从官方镜像救援'
          : '我的个人经验';
      const title = item.title.replace(/\|/g, '\\|');
      lines.push(`| ${srcTag} | ${title} | [${item.rel}](${item.rel}) |`);
    }
  }

  if (topicOverlaps.length > 0) {
    lines.push('');
    lines.push(`## 三、同名 / 同主题对照（官方与个人并存，互不覆盖，共 ${topicOverlaps.length} 组）`);
    lines.push('');
    lines.push('| 我的经验（保留原文） | 官方经验（来源 dsbot-hive） | 说明 |');
    lines.push('|---|---|---|');
    for (const ov of topicOverlaps) {
      lines.push(
        `| [${ov.personalRel}](${ov.personalRel})（${ov.personalTitle.replace(/\|/g, '\\|')}） | [${OFFICIAL_SUBDIR}/${ov.officialRel}](${OFFICIAL_SUBDIR}/${ov.officialRel})（${ov.officialTitle.replace(/\|/g, '\\|')}） | 双方完整保留，升级时由主 Bot 按需做非破坏性语义补充 |`
      );
    }
  }

  lines.push('');
  return lines.join('\n');
}

function removeEmptySubdirs(rootDir) {
  if (!fs.existsSync(rootDir)) return;
  const walk = (cur) => {
    for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
      if (ent.isDirectory()) walk(path.join(cur, ent.name));
    }
    if (cur !== rootDir) {
      const rem = fs.readdirSync(cur).filter((n) => n !== '.DS_Store');
      if (rem.length === 0) fs.rmSync(cur, { recursive: true, force: true });
    }
  };
  walk(rootDir);
}

/**
 * 将技能目录 references/17-playbook/ 中由用户本地新增或改动过的文件安全救援复制到 playbook-local/_rescued-from-skill/。
 * 绝不覆盖已有个人文件（同名冲突自动追加时间戳后缀）。
 */
export function rescuePlaybooksFromSkill({
  skillDir = SKILL_ROOT,
  dirtyPaths = [],
  localDir = path.join(getHomeDir(), '.dsbot-hive', 'playbook-local'),
  dryRun = false,
} = {}) {
  const absSkill = path.resolve(skillDir);
  const absLocal = path.resolve(localDir);
  const rescued = [];
  const prefix = 'references/17-playbook/';
  const ts = `${makeTimestamp()}-${crypto.randomBytes(2).toString('hex')}`;

  const expandFiles = (absPath, relPrefix) => {
    if (!fs.existsSync(absPath)) return [];
    const st = fs.statSync(absPath);
    if (st.isFile()) return [{ abs: absPath, rel: relPrefix }];
    if (!st.isDirectory()) return [];
    const out = [];
    for (const ent of fs.readdirSync(absPath, { withFileTypes: true })) {
      if (ent.name === '.DS_Store' || ent.name === '.git') continue;
      const childAbs = path.join(absPath, ent.name);
      const childRel = `${relPrefix.replace(/\/+$/, '')}/${ent.name}`;
      out.push(...expandFiles(childAbs, childRel));
    }
    return out;
  };

  for (const rawRel of dirtyPaths) {
    const norm = toPosix(rawRel).replace(/^\.\/+/, '').replace(/\/+$/, '');
    if (norm !== 'references/17-playbook' && !norm.startsWith(prefix)) continue;
    const srcRoot = path.join(absSkill, ...norm.split('/'));
    for (const item of expandFiles(srcRoot, norm)) {
      if (!item.rel.startsWith(prefix)) continue;
      const subRel = item.rel.slice(prefix.length);
      let dst = path.join(absLocal, RESCUED_FROM_SKILL_SUBDIR, ...subRel.split('/'));
      if (fs.existsSync(dst)) {
        const ext = path.extname(dst);
        const stem = dst.slice(0, dst.length - ext.length);
        dst = `${stem}.${ts}${ext}`;
      }
      if (!dryRun) {
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.copyFileSync(item.abs, dst);
      }
      rescued.push({
        sourceRel: item.rel,
        rescuedRel: toPosix(path.relative(absLocal, dst)),
        rescuedPath: dst,
      });
    }
  }
  return rescued;
}

/**
 * 同步官方经验至受管子目录并生成整合索引，严格保护用户个人经验。
 */
export function mergePlaybooks({
  skillDir = SKILL_ROOT,
  localDir = path.join(getHomeDir(), '.dsbot-hive', 'playbook-local'),
  backupDir = path.join(getHomeDir(), '.dsbot-hive', 'backups'),
  dryRun = false,
} = {}) {
  const absSkill = path.resolve(skillDir);
  const absLocal = path.resolve(localDir);
  const absBackupRoot = path.resolve(backupDir);
  const officialSrcDir = path.join(absSkill, 'references', '17-playbook');
  if (!fs.existsSync(officialSrcDir)) {
    throw new Error(`未找到官方经验目录：${officialSrcDir}`);
  }

  const skillVersion = readSkillVersion(absSkill);
  const officialList = walkMarkdownFiles(officialSrcDir);
  const officialMap = new Map(officialList.map((f) => [f.rel, f]));

  const syncMetaPath = path.join(absLocal, SYNC_META_NAME);
  const prevSync = readJsonQuiet(syncMetaPath);
  const prevOfficialMap = prevSync?.officialFiles && typeof prevSync.officialFiles === 'object' ? prevSync.officialFiles : {};
  const officialDstDir = path.join(absLocal, OFFICIAL_SUBDIR);

  const officialAdded = [];
  const officialUpdated = [];
  const officialRemoved = [];
  const officialUnchanged = [];
  const officialWrites = []; // 需要实际写盘更新的文件
  const officialDeletes = []; // 需要从 _official/ 移除的文件
  const rescuedFromOfficial = [];

  for (const item of officialList) {
    const prev = prevOfficialMap[item.rel];
    const dstPath = path.join(officialDstDir, ...item.rel.split('/'));
    const dstExists = fs.existsSync(dstPath);
    const dstSha = dstExists ? sha256File(dstPath) : '';

    if (!prev) {
      officialAdded.push(item.rel);
    } else if (prev.sha256 !== item.sha256) {
      officialUpdated.push(item.rel);
    } else {
      officialUnchanged.push(item.rel);
    }

    // 检查 _official/ 内是否被用户直接手改过（磁盘内容既不同于上次同步的官方哈希，也不同于本次新官方哈希）
    if (dstExists && dstSha !== item.sha256) {
      const expectedPrevSha = prev?.sha256 || '';
      if ((expectedPrevSha && dstSha !== expectedPrevSha) || (!expectedPrevSha && !prevSync)) {
        rescuedFromOfficial.push({ rel: item.rel, reason: 'user-modified-in-official-mirror' });
      }
      officialWrites.push(item);
    } else if (!dstExists) {
      officialWrites.push(item);
    }
  }

  // 检测上次官方有、本次官方已删的文件
  for (const prevRel of Object.keys(prevOfficialMap)) {
    if (!officialMap.has(prevRel)) {
      officialRemoved.push(prevRel);
      const dstPath = path.join(officialDstDir, ...prevRel.split('/'));
      if (fs.existsSync(dstPath)) {
        const dstSha = sha256File(dstPath);
        if (prevOfficialMap[prevRel]?.sha256 && dstSha !== prevOfficialMap[prevRel].sha256) {
          rescuedFromOfficial.push({ rel: prevRel, reason: 'user-modified-before-official-removal' });
        }
        officialDeletes.push(prevRel);
      }
    }
  }

  // 检测用户误直接放进 _official/ 里的非官方额外文件（绝不悄悄删，先救援）
  if (fs.existsSync(officialDstDir)) {
    for (const existing of walkAllFiles(officialDstDir)) {
      if (!officialMap.has(existing.rel) && !Object.prototype.hasOwnProperty.call(prevOfficialMap, existing.rel)) {
        rescuedFromOfficial.push({ rel: existing.rel, reason: 'extra-user-file-in-official-mirror' });
        officialDeletes.push(existing.rel);
      }
    }
  }

  const { filename: indexFilename, conflictWithUserIndex } = resolveTargetIndexFilename(absLocal);
  const indexPath = path.join(absLocal, indexFilename);

  const skipTopFiles = new Set([SYNC_META_NAME]);
  if (!conflictWithUserIndex) skipTopFiles.add('INDEX.md');
  else skipTopFiles.add('_index.md');

  // 扫描现有个人经验文件（含既有 _rescued / _rescued-from-skill），供预览与生成索引
  const personalBefore = walkMarkdownFiles(absLocal, {
    skipTopDirs: new Set([OFFICIAL_SUBDIR]),
    skipFiles: skipTopFiles,
  });

  // 预测本次救援后新增的救援文件（用于 dry-run 与真实写盘后刷新）
  const tsTag = `${makeTimestamp()}-${crypto.randomBytes(2).toString('hex')}`;
  const plannedRescueTargets = rescuedFromOfficial.map((r) => ({
    ...r,
    rescuedRel: `${RESCUED_SUBDIR}/${tsTag}/${r.rel}`,
  }));

  const currentIndexContent = fs.existsSync(indexPath) ? fs.readFileSync(indexPath, 'utf8') : null;
  const previewPersonal = [
    ...personalBefore,
    ...plannedRescueTargets.map((r) => ({
      rel: r.rescuedRel,
      abs: path.join(absLocal, ...r.rescuedRel.split('/')),
      sha256: '',
      title: extractMdTitle(path.join(officialDstDir, ...r.rel.split('/')), r.rel),
    })),
  ].sort((a, b) => a.rel.localeCompare(b.rel));
  const topicOverlapsPreview = findTopicOverlaps(officialList, previewPersonal);
  const renderedPreviewIndex = renderManagedIndex({
    skillVersion,
    officialList,
    personalList: previewPersonal,
    topicOverlaps: topicOverlapsPreview,
  });

  const versionChanged = (prevSync?.lastSyncedSkillVersion || '') !== skillVersion;
  const indexChanged = currentIndexContent !== renderedPreviewIndex;
  const syncMetaMissing = !prevSync;
  const hasChanges =
    officialWrites.length > 0 ||
    officialDeletes.length > 0 ||
    plannedRescueTargets.length > 0 ||
    versionChanged ||
    indexChanged ||
    syncMetaMissing;

  const summaryBase = {
    ok: true,
    dryRun: Boolean(dryRun),
    skillDir: absSkill,
    localDir: absLocal,
    skillVersion,
    previousSkillVersion: prevSync?.lastSyncedSkillVersion || null,
    indexFile: indexFilename,
    indexPath,
    conflictWithUserIndex,
    officialTotal: officialList.length,
    officialAdded,
    officialUpdated,
    officialRemoved,
    officialUnchangedCount: officialUnchanged.length,
    personalKeptCount: personalBefore.length,
    personalFiles: personalBefore.map((p) => p.rel),
    topicOverlaps: topicOverlapsPreview,
  };

  if (!hasChanges) {
    return {
      ...summaryBase,
      changed: false,
      idempotentNoop: true,
      backupPath: null,
      rescuedFiles: [],
      summaryText: `官方经验已是最新（v${skillVersion}，共 ${officialList.length} 篇），你的 ${personalBefore.length} 篇个人经验完整保留，无需写入。`,
    };
  }

  const plannedBackupPath = path.join(absBackupRoot, `playbook-${tsTag}`);

  if (dryRun) {
    return {
      ...summaryBase,
      changed: true,
      idempotentNoop: false,
      backupPath: null,
      plannedBackupPath,
      rescuedFiles: plannedRescueTargets,
      summaryText:
        `[预演] 官方经验：新增 ${officialAdded.length} / 更新 ${officialUpdated.length} / 移除 ${officialRemoved.length}；` +
        `个人经验保留 ${personalBefore.length} 篇` +
        (plannedRescueTargets.length > 0 ? `；将救援 ${plannedRescueTargets.length} 份改动至 ${RESCUED_SUBDIR}/` : '') +
        (topicOverlapsPreview.length > 0 ? `；发现 ${topicOverlapsPreview.length} 组同主题对照` : '') +
        '（未写入任何文件）。',
    };
  }

  // 1. 写入前整包备份现有本地经验目录（若目录已存在且非空）
  let backupPath = null;
  if (fs.existsSync(absLocal) && fs.readdirSync(absLocal).filter((n) => n !== '.DS_Store').length > 0) {
    fs.mkdirSync(plannedBackupPath, { recursive: true });
    copyTree(absLocal, plannedBackupPath, { links: 'verbatim' });
    backupPath = plannedBackupPath;
  }

  fs.mkdirSync(officialDstDir, { recursive: true });

  // 2. 先救援 _official/ 中被用户修改或额外放入的文件，绝不无声覆盖
  const rescuedFiles = [];
  for (const r of plannedRescueTargets) {
    const src = path.join(officialDstDir, ...r.rel.split('/'));
    const dst = path.join(absLocal, ...r.rescuedRel.split('/'));
    if (fs.existsSync(src)) {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
      rescuedFiles.push({ rel: r.rel, reason: r.reason, rescuedRel: r.rescuedRel, rescuedPath: dst });
    }
  }

  // 3. 仅在受管子目录 _official/ 内应用官方新增/更新/删除
  for (const item of officialWrites) {
    const dst = path.join(officialDstDir, ...item.rel.split('/'));
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(item.abs, dst);
  }
  for (const rel of officialDeletes) {
    const dst = path.join(officialDstDir, ...rel.split('/'));
    if (fs.existsSync(dst)) fs.rmSync(dst, { force: true });
  }
  removeEmptySubdirs(officialDstDir);

  // 4. 重扫个人经验（含刚刚救援的条目）并写入整合索引
  const personalAfter = walkMarkdownFiles(absLocal, {
    skipTopDirs: new Set([OFFICIAL_SUBDIR]),
    skipFiles: skipTopFiles,
  });
  const topicOverlaps = findTopicOverlaps(officialList, personalAfter);
  const indexContent = renderManagedIndex({
    skillVersion,
    officialList,
    personalList: personalAfter,
    topicOverlaps,
  });
  fs.writeFileSync(indexPath, indexContent, 'utf8');

  // 5. 原子写入 .sync.json
  const nextOfficialRecord = {};
  for (const item of officialList) {
    nextOfficialRecord[item.rel] = { sha256: item.sha256, title: item.title };
  }
  const syncPayload = {
    schemaVersion: 1,
    lastSyncedSkillVersion: skillVersion,
    syncedAt: new Date().toISOString(),
    indexFile: indexFilename,
    officialFiles: nextOfficialRecord,
  };
  const tmpMeta = `${syncMetaPath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpMeta, JSON.stringify(syncPayload, null, 2) + '\n', 'utf8');
  fs.renameSync(tmpMeta, syncMetaPath);

  return {
    ...summaryBase,
    changed: true,
    idempotentNoop: false,
    personalKeptCount: personalAfter.length,
    personalFiles: personalAfter.map((p) => p.rel),
    topicOverlaps,
    backupPath,
    rescuedFiles,
    summaryText:
      `官方新增 ${officialAdded.length} 条 / 更新 ${officialUpdated.length} 条` +
      (officialRemoved.length > 0 ? ` / 移除 ${officialRemoved.length} 条` : '') +
      `已安全并入 ${OFFICIAL_SUBDIR}/ 与 ${indexFilename}；你原有的 ${personalBefore.length} 篇个人经验完整保留` +
      (rescuedFiles.length > 0 ? `（另有 ${rescuedFiles.length} 份修改已救援至 ${RESCUED_SUBDIR}/）` : '') +
      (backupPath ? `；升级前备份：${backupPath}` : '') +
      '。',
  };
}

function parseCliArgs(argv) {
  const opts = {
    skillDir: SKILL_ROOT,
    localDir: path.join(getHomeDir(), '.dsbot-hive', 'playbook-local'),
    backupDir: path.join(getHomeDir(), '.dsbot-hive', 'backups'),
    dryRun: false,
    json: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--sync' || a === '--apply') continue;
    else if (a === '--check' || a === '--plan' || a === '--dry-run') opts.dryRun = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--skill-dir') opts.skillDir = argv[++i] || opts.skillDir;
    else if (a === '--local-dir') opts.localDir = argv[++i] || opts.localDir;
    else if (a === '--backup-dir') opts.backupDir = argv[++i] || opts.backupDir;
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error(`未知参数：${a}`);
  }
  return opts;
}

const HELP_TEXT = [
  '用法：',
  '  node scripts/playbook-merge.mjs [--sync|--check|--dry-run] [--json]',
  '       [--skill-dir <技能目录>] [--local-dir <本地经验目录>] [--backup-dir <备份根目录>]',
  '',
  '说明：',
  '  - 官方经验（<技能目录>/references/17-playbook/**）镜像同步至 <本地经验目录>/_official/ 并维护整合索引；',
  '  - 绝不覆盖或删除 <本地经验目录> 下的用户个人经验文件；写入前自动整包备份至 <备份根目录>/playbook-<时间戳>/；',
  '  - --check / --dry-run 只读预演，不写入任何文件。',
].join('\n');

const isDirectCli = (() => {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(__filename);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(__filename);
  }
})();

if (isDirectCli) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(HELP_TEXT);
      process.exit(0);
    }
    const res = mergePlaybooks(opts);
    if (opts.json) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(res.summaryText);
      if (res.topicOverlaps.length > 0) {
        console.log('同名 / 同主题对照（双方均保留，主 Bot 可按需做非破坏性补充）：');
        for (const ov of res.topicOverlaps) {
          console.log(`  · 个人：${ov.personalRel}  ↔  官方：${OFFICIAL_SUBDIR}/${ov.officialRel}`);
        }
      }
    }
  } catch (err) {
    console.error(err?.message || err);
    process.exit(1);
  }
}
