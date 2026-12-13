#!/usr/bin/env node
/**
 * 演示版构建脚本（零依赖）
 *
 * 为什么需要构建：双击 index.html 走的是 file://，浏览器会按 CORS 规则拒绝加载
 * `<script type="module">` 的模块导入。所以这里把母版的组件源码和演示主脚本
 * 拼成一个经典脚本 app.js —— 源码仍然只有一份（templates/workbench-shell/public/components），
 * 演示产物只是它的打包结果。
 *
 * 用法：node templates/workbench-demo/build.mjs
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHELL_DIR = path.resolve(__dirname, '..', 'workbench-shell');
const SHELL_PUBLIC = path.join(SHELL_DIR, 'public');
const OUT_DIR = __dirname;

// 依赖顺序：被依赖的在前（dom 最先，tabbar 最后）
const COMPONENT_ORDER = ['dom', 'chip', 'toast', 'dialog', 'help', 'states', 'pager', 'cover', 'poster', 'tabbar'];

const IMPORT_LINE_RE = /^import\s[^\n]*?;\s*$/gm;
const EXPORT_PREFIX_RE = /^export\s+(async\s+function|function|const|let|class)\s/gm;

function stripModuleSyntax(source) {
  return source.replace(IMPORT_LINE_RE, '').replace(EXPORT_PREFIX_RE, '$1 ');
}

function readComponent(name) {
  const file = path.join(SHELL_PUBLIC, 'components', `${name}.js`);
  if (!fs.existsSync(file)) throw new Error(`缺少组件源码：${file}`);
  return { name, file, source: fs.readFileSync(file, 'utf8') };
}

function buildAppJs() {
  const parts = [];
  parts.push('/* 由 templates/workbench-demo/build.mjs 生成，请勿手改。');
  parts.push(' * 源码：templates/workbench-shell/public/components/*.js + templates/workbench-demo/src/demo-main.js */');
  parts.push('(function () {');
  parts.push("  'use strict';");

  for (const name of COMPONENT_ORDER) {
    const comp = readComponent(name);
    parts.push(`\n  /* ===== components/${name}.js ===== */`);
    parts.push(
      stripModuleSyntax(comp.source)
        .split('\n')
        .map((line) => (line.trim() ? `  ${line}` : line))
        .join('\n')
    );
  }

  const mainFile = path.join(__dirname, 'src', 'demo-main.js');
  if (!fs.existsSync(mainFile)) throw new Error(`缺少演示主脚本：${mainFile}`);
  parts.push('\n  /* ===== src/demo-main.js ===== */');
  parts.push(
    stripModuleSyntax(fs.readFileSync(mainFile, 'utf8'))
      .split('\n')
      .map((line) => (line.trim() ? `  ${line}` : line))
      .join('\n')
  );

  parts.push('})();\n');
  return parts.join('\n');
}

const INDEX_HTML = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="theme-color" content="#14161a" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <title>通用工作台 · 静态演示</title>
    <link rel="stylesheet" href="./tokens.css" />
    <link rel="stylesheet" href="./app.css" />
  </head>
  <body>
    <div class="bgfx" aria-hidden="true"></div>
    <div class="shell">
      <header class="topbar">
        <div class="brand">
          <span class="brand-icon as-text" aria-hidden="true">演</span>
          <div class="brand-text">
            <strong class="brand-title">协作工作台 · 演示</strong>
            <span class="brand-sub">静态示例数据，不连任何真实接口</span>
          </div>
        </div>
        <div class="nav-wrap" id="nav-host"></div>
        <div class="status-group" aria-live="polite">
          <span class="status-pill ok">演示模式</span>
        </div>
      </header>
      <main class="view-stage" id="view-stage" tabindex="-1">
        <div class="view-root" id="view-root"></div>
      </main>
    </div>
    <div class="toast-host" id="toast-host" aria-live="polite"></div>
    <script src="./app.js" defer></script>
  </body>
</html>
`;

function writeIfChanged(file, content) {
  const exists = fs.existsSync(file);
  const prev = exists ? fs.readFileSync(file, 'utf8') : null;
  if (prev === content) return { file, changed: false, bytes: Buffer.byteLength(content) };
  fs.writeFileSync(file, content, 'utf8');
  return { file, changed: true, bytes: Buffer.byteLength(content) };
}

function main() {
  const appJs = buildAppJs();
  const written = [];
  written.push(writeIfChanged(path.join(OUT_DIR, 'app.js'), appJs));
  written.push(writeIfChanged(path.join(OUT_DIR, 'index.html'), INDEX_HTML));

  for (const name of ['tokens.css', 'app.css']) {
    const src = path.join(SHELL_PUBLIC, name);
    const content = fs.readFileSync(src, 'utf8');
    written.push(writeIfChanged(path.join(OUT_DIR, name), content));
  }

  const hash = crypto.createHash('sha256').update(appJs).digest('hex').slice(0, 12);
  console.log(
    JSON.stringify(
      {
        ok: true,
        appJsBytes: Buffer.byteLength(appJs),
        appJsSha: hash,
        files: written.map((w) => ({ file: path.relative(OUT_DIR, w.file), changed: w.changed, bytes: w.bytes })),
      },
      null,
      2
    )
  );
}

main();
