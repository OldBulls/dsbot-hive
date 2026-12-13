#!/usr/bin/env node
/**
 * 生成 core-manifest.json（发布时用）
 *
 * 只登记「通用层」文件与它们的 sha256：升级脚本靠这份清单判断
 * 「这个文件学员改过没有」——改过就跳过、没改过才覆盖。
 *
 * 业务层与数据层永不进清单：src/routes/**、src/modules/**、public/pages/**、config.json、数据库与上传目录。
 *
 * 用法：node scripts/build-manifest.mjs
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

// 通用层：白名单目录 / 文件（目录以 / 结尾）
const INCLUDE_PREFIXES = [
  'src/http/',
  'src/lib/',
  'src/migrations/',
  'public/components/',
  'public/icons/',
  'rules/',
  'test/',
];
const INCLUDE_FILES = [
  'src/server.mjs',
  'src/config.mjs',
  'src/db.mjs',
  'public/index.html',
  'public/app.css',
  'public/tokens.css',
  'public/shell.js',
  'public/sw.js',
  'public/manifest.webmanifest',
];

// 永不进清单（业务层 / 数据层 / 发布工具自身）
const EXCLUDE_PREFIXES = [
  'src/routes/',
  'src/modules/',
  'public/pages/',
  '.workbench/',
  'scripts/',
  'node_modules/',
  // 用户自己的词表与覆盖层：永不进清单、永不覆盖
  'user/',
];
const EXCLUDE_FILES = ['core-manifest.json', 'package.json', 'README.md'];

// 只登记文本与常见静态资源，跳过二进制大件（图标除外）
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
  if (EXCLUDE_FILES.includes(relPath)) return false;
  if (EXCLUDE_PREFIXES.some((p) => relPath.startsWith(p))) return false;
  if (!ALLOWED_EXTS.has(path.extname(relPath).toLowerCase())) return false;
  return INCLUDE_FILES.includes(relPath) || INCLUDE_PREFIXES.some((p) => relPath.startsWith(p));
}

function main() {
  const files = [];
  for (const full of walk(ROOT)) {
    const relPath = rel(full);
    if (!shouldInclude(relPath)) continue;
    const buf = fs.readFileSync(full);
    files.push({ path: relPath, sha256: crypto.createHash('sha256').update(buf).digest('hex'), bytes: buf.length });
  }
  files.sort((a, b) => a.path.localeCompare(b.path));

  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const manifest = {
    schema: 1,
    template: pkg.name || 'workbench-shell',
    version: pkg.version || '0.0.0',
    generatedAt: new Date().toISOString(),
    fileCount: files.length,
    totalBytes: files.reduce((sum, f) => sum + f.bytes, 0),
    files,
  };

  const outFile = path.join(ROOT, 'core-manifest.json');
  fs.writeFileSync(outFile, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  console.log(
    `已生成 core-manifest.json：${files.length} 个通用文件，版本 ${manifest.version}，共 ${manifest.totalBytes} 字节`
  );
}

main();
