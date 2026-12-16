/**
 * 前端拆分后源码实时读取 helper（test/helpers/frontend-sources.mjs）
 *
 * 保险一（批 3 硬约束）：每次调用均直接实时读取磁盘上拆分后的真实文件
 * （public/shell.js + public/components/*.js + public/views/**\/*.js，
 *  以及 public/tokens.css + public/app.css + public/styles/*.css + public/mobile.css），
 * 严禁读取任何缓存副本或汇总中间产物。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const PUBLIC_DIR = path.join(REPO_ROOT, 'public');

/**
 * 读取 upgrade-workbench.mjs 在升级自检期间注入的冲突跳过文件集合（WB_UPGRADE_CONFLICT_PATHS）。
 * 正常开发 / CI 跑 npm test 时未设置该变量，恒返回空集合，绝不改变常规校验口径。
 */
export function getUpgradeConflictPaths() {
  const raw = process.env.WB_UPGRADE_CONFLICT_PATHS;
  if (!raw) return new Set();
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return new Set();
    return new Set(
      arr
        .map((p) => String(p || '').replace(/\\/g, '/').replace(/^\/+/, '').trim())
        .filter(Boolean)
    );
  } catch {
    return new Set();
  }
}

export function isUpgradeConflictPath(relPath) {
  const conflicts = getUpgradeConflictPaths();
  if (conflicts.size === 0) return false;
  const norm = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!norm) return false;
  return conflicts.has(norm) || conflicts.has(`public/${norm}`);
}

function resolveEffectivePublicPath(absPublicPath) {
  const conflicts = getUpgradeConflictPaths();
  if (conflicts.size === 0) return absPublicPath;
  const relFromRepo = path.relative(REPO_ROOT, absPublicPath).split(path.sep).join('/');
  if (!conflicts.has(relFromRepo)) return absPublicPath;
  const conflictCopy = path.join(REPO_ROOT, '.upgrade', 'conflicts', ...relFromRepo.split('/'));
  return fs.existsSync(conflictCopy) ? conflictCopy : absPublicPath;
}

export const CSS_LOAD_ORDER = [
  'tokens.css',
  'app.css',
  'styles/overview.css',
  'styles/works.css',
  'styles/calendar.css',
  'styles/inspirations.css',
  'styles/qa.css',
  'styles/ops.css',
  'mobile.css',
];

export const NON_TOKEN_CSS_ORDER = CSS_LOAD_ORDER.filter((rel) => rel !== 'tokens.css');

export const JS_MODULE_ORDER = [
  'components/i18n.js',
  'components/dom.js',
  'components/toast.js',
  'components/dialog.js',
  'components/help.js',
  'components/states.js',
  'components/chip.js',
  'components/pager.js',
  'components/cover.js',
  'components/poster.js',
  'components/format.js',
  'components/viz.js',
  'components/showcase.js',
  'components/platforms.js',
  'components/tabbar.js',
  'components/route-pager.js',
  'components/api.js',
  'components/index.js',
  'views/login.js',
  'views/work-sheet.js',
  'views/overview.js',
  'views/works.js',
  'views/calendar.js',
  'views/inspirations.js',
  'views/qa.js',
  'views/ops/gather.js',
  'views/ops/engine.js',
  'views/ops/todo.js',
  'views/ops/index.js',
  'shell.js',
];

function walkDir(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkDir(full, acc);
    else acc.push(full);
  }
  return acc;
}

export function listAllFrontendJsFiles() {
  const ordered = JS_MODULE_ORDER.map((rel) => path.join(PUBLIC_DIR, rel)).filter((p) => fs.existsSync(p));
  const seen = new Set(ordered);
  for (const abs of walkDir(PUBLIC_DIR)) {
    if (!abs.endsWith('.js') || abs.endsWith(`${path.sep}sw.js`)) continue;
    if (!seen.has(abs)) {
      seen.add(abs);
      ordered.push(abs);
    }
  }
  return ordered;
}

export function listAllFrontendCssFiles() {
  const ordered = CSS_LOAD_ORDER.map((rel) => path.join(PUBLIC_DIR, rel)).filter((p) => fs.existsSync(p));
  const seen = new Set(ordered);
  for (const abs of walkDir(PUBLIC_DIR)) {
    if (!abs.endsWith('.css')) continue;
    if (!seen.has(abs)) {
      seen.add(abs);
      ordered.push(abs);
    }
  }
  return ordered;
}

export function readFrontendFile(relFromPublic) {
  const abs = resolveEffectivePublicPath(path.join(PUBLIC_DIR, relFromPublic));
  return fs.readFileSync(abs, 'utf8');
}

export function readAllFrontendJs() {
  return listAllFrontendJsFiles()
    .map((abs) => fs.readFileSync(resolveEffectivePublicPath(abs), 'utf8'))
    .join('\n');
}

export function readTokensCss() {
  return readFrontendFile('tokens.css');
}

export function readNonTokenCss() {
  return listAllFrontendCssFiles()
    .filter((abs) => path.relative(PUBLIC_DIR, abs).split(path.sep).join('/') !== 'tokens.css')
    .map((abs) => fs.readFileSync(resolveEffectivePublicPath(abs), 'utf8'))
    .join('\n');
}

export function readAllFrontendCss() {
  return listAllFrontendCssFiles()
    .map((abs) => fs.readFileSync(resolveEffectivePublicPath(abs), 'utf8'))
    .join('\n');
}

/**
 * 统计除 tokens.css 之外所有 CSS 文件中的裸色值行数。
 * tokens.css 允许定义令牌，其他文件复用变量（保险二口径：<= 17）。
 */
export function countNonTokenBareColorLines() {
  let count = 0;
  for (const abs of listAllFrontendCssFiles()) {
    const rel = path.relative(PUBLIC_DIR, abs).split(path.sep).join('/');
    if (rel === 'tokens.css') continue;
    const text = fs.readFileSync(resolveEffectivePublicPath(abs), 'utf8');
    for (const line of text.split('\n')) {
      if (/^\s*\/\*/.test(line)) continue;
      if (/#[0-9a-fA-F]{3,8}\b|rgba?\s*\(|hsla?\s*\(/.test(line)) count += 1;
    }
  }
  return count;
}
