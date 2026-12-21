#!/usr/bin/env node
/**
 * 生成 core-manifest.json（2.0 通用层发布清单）
 *
 * 只登记「通用层」文件与它们的 sha256：升级脚本靠这份清单判断
 * 「这个文件学员改过没有」——改过就跳过进 .upgrade/conflicts/、没改过才覆盖。
 *
 * 业务层、私有层与用户数据永不进清单：src/private/**、src/routes/**、user/**、config.json、数据库。
 *
 * 用法：node scripts/build-manifest.mjs
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// 2.0 通用层白名单（按架构方案 §8.2）
const INCLUDE_PREFIXES = [
  'src/http/',
  'src/lib/',
  'src/migrations/',
  'src/api/',
  'src/adapters/',
  'src/rules/',
  'src/importers/',
  'public/components/',
  'public/views/',
  'public/styles/',
  'public/icons/',
  'rules/',
  'test/',
];
const INCLUDE_FILES = [
  'bin/wb.mjs',
  'src/server.mjs',
  'src/config.mjs',
  'src/db.mjs',
  'public/index.html',
  'public/app.css',
  'public/tokens.css',
  'public/mobile.css',
  'public/shell.js',
  'public/sw.js',
  'public/manifest.webmanifest',
];

// 永不进清单（私有层 / 用户业务层 / 发布工具自身）
const EXCLUDE_PREFIXES = [
  'src/private/',
  'src/routes/',
  'src/modules/',
  'public/pages/',
  '.workbench/',
  'scripts/',
  'node_modules/',
  'user/',
];
const EXCLUDE_FILES = ['core-manifest.json', 'package.json', 'README.md'];
const ALLOWED_EXTS = new Set(['.mjs', '.js', '.css', '.html', '.json', '.sql', '.svg', '.png', '.webmanifest', '.md']);

function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === '.DS_Store' || ent.name.startsWith('.')) continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, out);
    else if (ent.isFile()) out.push(full);
  }
  return out;
}

function rel(file) {
  return path.relative(ROOT, file).split(path.sep).join('/');
}

function shouldInclude(relPath) {
  if (relPath === 'src/adapters/media/vision.swift') return true;
  if (EXCLUDE_FILES.includes(relPath)) return false;
  if (EXCLUDE_PREFIXES.some((p) => relPath.startsWith(p))) return false;
  if (!ALLOWED_EXTS.has(path.extname(relPath).toLowerCase())) return false;
  return INCLUDE_FILES.includes(relPath) || INCLUDE_PREFIXES.some((p) => relPath.startsWith(p));
}

export function buildCoreManifest(rootDir = ROOT) {
  const files = [];
  for (const full of walk(rootDir)) {
    const relPath = path.relative(rootDir, full).split(path.sep).join('/');
    if (!shouldInclude(relPath)) continue;
    const buf = fs.readFileSync(full);
    files.push({ path: relPath, sha256: crypto.createHash('sha256').update(buf).digest('hex'), bytes: buf.length });
  }
  files.sort((a, b) => a.path.localeCompare(b.path));

  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const manifest = {
    schema: 1,
    template: pkg.name || 'ai-team-workbench-shell',
    version: pkg.version || '2.0.0',
    generatedAt: new Date().toISOString(),
    fileCount: files.length,
    totalBytes: files.reduce((sum, f) => sum + f.bytes, 0),
    files,
  };

  const outFile = path.join(rootDir, 'core-manifest.json');
  fs.writeFileSync(outFile, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  return manifest;
}

if (
  process.argv[1] &&
  fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url))
) {
  const manifest = buildCoreManifest(ROOT);
  console.log(
    `已生成 core-manifest.json：${manifest.fileCount} 个通用文件，版本 ${manifest.version}，共 ${manifest.totalBytes} 字节`
  );
}
