// 前端 i18n 常量 import 完整性守卫（批 3 适配拆分后全模块）
//
// 背景：拆分后 public/shell.js、public/components/*.js、public/views/**/*.js
// 各自按需从 public/components/i18n.js 引入中文标签常量。
// 任何文件若在正文使用了 i18n.js 导出的常量却漏写 import，运行时就会抛 ReferenceError。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { listAllFrontendJsFiles, PUBLIC_DIR } from './helpers/frontend-sources.mjs';

const i18nPath = path.join(PUBLIC_DIR, 'components', 'i18n.js');
const i18nSrc = readFileSync(i18nPath, 'utf8');

function i18nExports(src) {
  const names = new Set();
  for (const m of src.matchAll(/export\s+const\s+([A-Za-z_][A-Za-z0-9_]*)/g)) names.add(m[1]);
  for (const m of src.matchAll(/export\s+function\s+([A-Za-z_][A-Za-z0-9_]*)/g)) names.add(m[1]);
  return names;
}

const I18N_EXPORTS = i18nExports(i18nSrc);

function parseI18nImports(src) {
  const names = [];
  let stripped = src;
  for (const m of src.matchAll(/^import\s*\{([^}]+)\}\s*from\s*['"][^'"]*\/i18n\.js['"];?\s*$/gm)) {
    for (const part of m[1].split(',')) {
      const s = part.trim();
      if (s) names.push(s.split(/\s+as\s+/)[0].trim());
    }
    stripped = stripped.replace(m[0], '');
  }
  return { list: names, set: new Set(names), body: stripped };
}

test('i18n.js 导出的常量，拆分后各前端模块用到都必须显式 import（否则运行时崩）', () => {
  const files = listAllFrontendJsFiles().filter(
    (f) => f !== i18nPath && !f.endsWith(`${path.sep}components${path.sep}index.js`)
  );
  assert.ok(files.length >= 25);

  for (const file of files) {
    const rel = path.relative(PUBLIC_DIR, file).split(path.sep).join('/');
    const src = readFileSync(file, 'utf8');
    const { set: imported, body } = parseI18nImports(src);
    // 剔除所有 import/export 行与注释/字符串再扫标识符
    const codeOnly = body
      .replace(/^import\s[^\n]*$/gm, '')
      .replace(/\/\/[^\n]*/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    const used = new Set();
    for (const m of codeOnly.matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\b/g)) used.add(m[1]);

    const missing = [...I18N_EXPORTS].filter((n) => used.has(n) && !imported.has(n)).sort();
    assert.deepEqual(
      missing,
      [],
      `${rel} 用了但没从 components/i18n.js import 的常量：${missing.join(', ')}`
    );
  }
});

test('所有前端模块从 components/i18n.js import 的名字必须真实存在且无重复', () => {
  const files = listAllFrontendJsFiles().filter(
    (f) => f !== i18nPath && !f.endsWith(`${path.sep}components${path.sep}index.js`)
  );
  for (const file of files) {
    const rel = path.relative(PUBLIC_DIR, file).split(path.sep).join('/');
    const src = readFileSync(file, 'utf8');
    const { list, set } = parseI18nImports(src);
    const bogus = [...set].filter((n) => !I18N_EXPORTS.has(n)).sort();
    assert.deepEqual(bogus, [], `${rel} import 了 i18n.js 不存在的名字：${bogus.join(', ')}`);
    const dup = list.filter((n, i) => list.indexOf(n) !== i);
    assert.deepEqual([...new Set(dup)], [], `${rel} 对 i18n.js 的 import 清单有重复：${[...new Set(dup)].join(', ')}`);
  }
});
