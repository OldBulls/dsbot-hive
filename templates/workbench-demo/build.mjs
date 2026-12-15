#!/usr/bin/env node
/**
 * 2.0 静态演示版构建脚本（零依赖，产物支持直接双击 file:// 打开）
 *
 * 为什么需要构建：双击 index.html 走的是 file://，浏览器会按 CORS 规则拒绝加载
 * `<script type="module">` 的模块导入。本脚本把 2.0 母版的通用组件源码
 * （public/components/*.js）与 src/demo-main.js 拼成一个经典脚本 app.js，
 * 并同步 tokens.css / app.css / mobile.css 与演示布局样式 demo.css。
 *
 * 用法：
 *   node templates/workbench-demo/build.mjs
 *   node templates/workbench-demo/build.mjs --shell-dir <2.0 工作台目录>
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = __dirname;

// 2.0 通用组件拓扑顺序（被依赖的在前，与 workbench-shell/scripts/build-demo.mjs 一致）
export const COMPONENT_ORDER = [
  'i18n',
  'dom',
  'toast',
  'dialog',
  'help',
  'states',
  'chip',
  'pager',
  'cover',
  'poster',
  'tabbar',
];

const IMPORT_LINE_RE = /^import\s[^\n]*?;\s*$/gm;
const EXPORT_PREFIX_RE = /^export\s+(async\s+function|function|const|let|var|class)\s/gm;

function parseArgs(argv) {
  let shellDir = path.resolve(__dirname, '..', 'workbench-shell');
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--shell-dir' && argv[i + 1]) {
      shellDir = path.resolve(argv[i + 1]);
      i += 1;
    }
  }
  return { shellDir };
}

export function stripModuleSyntax(source) {
  return source.replace(IMPORT_LINE_RE, '').replace(EXPORT_PREFIX_RE, '$1 ');
}

function readComponent(shellPublic, name) {
  const file = path.join(shellPublic, 'components', `${name}.js`);
  if (!fs.existsSync(file)) throw new Error(`缺少 2.0 组件源码：${file}`);
  return { name, file, source: fs.readFileSync(file, 'utf8') };
}

export function buildAppJs(shellPublic) {
  const parts = [];
  parts.push('/* 由 templates/workbench-demo/build.mjs（2.0）生成，请勿手改。');
  parts.push(' * 源码：templates/workbench-shell/public/components/*.js + templates/workbench-demo/src/demo-main.js */');
  parts.push('(function () {');
  parts.push("  'use strict';");

  for (const name of COMPONENT_ORDER) {
    const comp = readComponent(shellPublic, name);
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

const DEMO_CSS = `/* 2.0 离线演示专用布局与原生弹层样式（全部复用 tokens.css 令牌，零裸色值、零裸 :hover） */
.shell {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}
.topbar {
  position: sticky;
  top: 0;
  z-index: var(--z-sticky);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-4);
  padding: var(--sp-3) var(--sp-6);
  background: var(--bg-glass);
  backdrop-filter: blur(16px);
  border-bottom: 1px solid var(--line);
}
.brand {
  display: flex;
  align-items: center;
  gap: var(--sp-3);
  flex-shrink: 0;
}
.brand-icon.as-text {
  width: 34px;
  height: 34px;
  border-radius: var(--r-sm);
  background: var(--t1);
  color: var(--on-t1);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: var(--fs-md);
  font-weight: var(--fw-bold);
  box-shadow: var(--sh-sm);
}
.brand-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.brand-title {
  font-size: var(--fs-md);
  font-weight: var(--fw-bold);
  color: var(--t1);
  line-height: 1.2;
}
.brand-sub {
  font-size: var(--fs-2xs);
  color: var(--t3);
}
.nav-wrap {
  min-width: 0;
  flex: 1 1 auto;
  display: flex;
  justify-content: center;
}
.status-group {
  display: inline-flex;
  align-items: center;
  gap: var(--sp-2);
  flex-shrink: 0;
}
.status-pill {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: var(--r-pill);
  font-size: var(--fs-xs);
  font-weight: var(--fw-medium);
  white-space: nowrap;
}
.status-pill.ok {
  background: var(--good-bg);
  color: var(--good);
  border: 1px solid var(--good-bd);
}
.view-stage {
  width: 100%;
  max-width: 1200px;
  margin: 0 auto;
  padding: var(--sp-6) var(--sp-5) var(--sp-9);
}
.view-root {
  display: flex;
  flex-direction: column;
  gap: var(--sp-5);
}
.page-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: var(--sp-4);
}
.page-title {
  margin: 0;
  font-size: var(--fs-2xl);
  font-weight: var(--fw-bold);
  color: var(--t1);
  line-height: var(--lh-tight);
}
.page-desc {
  margin: var(--sp-1) 0 0;
  font-size: var(--fs-sm);
  color: var(--t2);
}
.panel {
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: var(--r-card);
  padding: var(--card-pad);
  box-shadow: var(--sh-1);
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
}
.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--sp-2);
}
.panel-title {
  margin: 0;
  font-size: var(--fs-lg);
  font-weight: var(--fw-bold);
  color: var(--t1);
}
.panel-note {
  font-size: var(--fs-xs);
  color: var(--t3);
  margin: 0;
}
.bento-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--sp-3);
}
.kpi-card {
  background: var(--card-soft);
  border: 1px solid var(--line);
  border-radius: var(--r-sm);
  padding: var(--sp-4);
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
}
.kpi-label {
  font-size: var(--fs-xs);
  color: var(--t3);
}
.kpi-value {
  font-size: var(--fs-2xl);
  font-weight: var(--fw-bold);
  color: var(--t1);
  line-height: var(--lh-tight);
}
.kpi-trend {
  font-size: var(--fs-xs);
  color: var(--t2);
}
.list-stack {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--line);
}
.list-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-3);
  padding: var(--sp-3) var(--sp-2);
  border-bottom: 1px solid var(--line);
}
.list-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.list-title {
  font-size: var(--fs-base);
  font-weight: var(--fw-medium);
  color: var(--t1);
}
.list-sub {
  font-size: var(--fs-xs);
  color: var(--t3);
}
.toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--sp-2);
}
dialog.dialog,
dialog.sheet {
  padding: 0;
  border: 1px solid var(--line2);
  background: var(--card);
  color: var(--t1);
  box-shadow: var(--sh-dialog);
  max-width: min(460px, calc(100vw - 32px));
  width: 100%;
  border-radius: var(--r-xl);
}
dialog.dialog::backdrop,
dialog.sheet::backdrop {
  background: var(--scrim);
}
dialog.sheet {
  margin-bottom: 0;
  border-bottom-left-radius: 0;
  border-bottom-right-radius: 0;
  box-shadow: var(--sh-sheet);
}
.dialog-body,
.sheet-body {
  padding: var(--sp-5);
  display: flex;
  flex-direction: column;
  gap: var(--sp-4);
}
.sheet-grabber {
  width: 40px;
  height: 4px;
  border-radius: var(--r-pill);
  background: var(--line3);
  margin: 0 auto;
}
.dialog-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.dialog-title {
  margin: 0;
  font-size: var(--fs-lg);
  font-weight: var(--fw-bold);
  color: var(--t1);
}
.dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--sp-2);
}
@media (max-width: 1280px) {
  .topbar {
    gap: var(--sp-3);
    padding: var(--sp-3) var(--sp-4);
  }
  .topbar .tabbar-tab:not(.has-badge) {
    padding-left: 11px;
    padding-right: 11px;
  }
  .topbar .tabbar-tab.has-badge {
    padding-left: 11px;
    padding-right: 28px;
  }
}
@media (max-width: 900px) {
  .topbar {
    flex-wrap: wrap;
    padding: var(--sp-3) var(--sp-4);
  }
  .bento-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
`;

const INDEX_HTML = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="theme-color" content="#14161a" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <title>通用工作台 2.0 · 静态演示</title>
    <link rel="stylesheet" href="./tokens.css" />
    <link rel="stylesheet" href="./app.css" />
    <link rel="stylesheet" href="./mobile.css" />
    <link rel="stylesheet" href="./demo.css" />
  </head>
  <body>
    <div class="bgfx" aria-hidden="true"></div>
    <div class="shell">
      <header class="topbar">
        <div class="brand">
          <span class="brand-icon as-text" aria-hidden="true">演</span>
          <div class="brand-text">
            <strong class="brand-title">协作工作台 2.0 · 演示</strong>
            <span class="brand-sub">静态示例数据 · 双击即看</span>
          </div>
        </div>
        <div class="nav-wrap" id="nav-host"></div>
        <div class="status-group" aria-live="polite">
          <button class="btn btn-sm" id="theme-toggle" type="button" aria-pressed="false">深色模式</button>
          <span class="status-pill ok">离线演示</span>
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
  const { shellDir } = parseArgs(process.argv.slice(2));
  const shellPublic = path.join(shellDir, 'public');
  if (!fs.existsSync(shellPublic)) {
    throw new Error(`找不到 2.0 工作台前端目录：${shellPublic}`);
  }

  const appJs = buildAppJs(shellPublic);
  const written = [];
  written.push(writeIfChanged(path.join(OUT_DIR, 'app.js'), appJs));
  written.push(writeIfChanged(path.join(OUT_DIR, 'index.html'), INDEX_HTML));
  written.push(writeIfChanged(path.join(OUT_DIR, 'demo.css'), DEMO_CSS));

  for (const name of ['tokens.css', 'app.css', 'mobile.css']) {
    const src = path.join(shellPublic, name);
    if (!fs.existsSync(src)) throw new Error(`缺少 2.0 样式源码：${src}`);
    let content = fs.readFileSync(src, 'utf8');
    // file:// 下根路径 /icons/... 会解析到磁盘根目录，改为相对路径 ./icons/...
    if (name === 'app.css' || name === 'mobile.css') {
      content = content.replace(/url\((['"]?)\/icons\//g, 'url($1./icons/');
    }
    written.push(writeIfChanged(path.join(OUT_DIR, name), content));
  }

  const chevronSrc = path.join(shellPublic, 'icons', 'chevron-down.svg');
  if (fs.existsSync(chevronSrc)) {
    const iconsDir = path.join(OUT_DIR, 'icons');
    fs.mkdirSync(iconsDir, { recursive: true });
    written.push(writeIfChanged(path.join(iconsDir, 'chevron-down.svg'), fs.readFileSync(chevronSrc, 'utf8')));
  }

  const hash = crypto.createHash('sha256').update(appJs).digest('hex').slice(0, 12);
  console.log(
    JSON.stringify(
      {
        ok: true,
        version: '2.0.0',
        shellDir,
        appJsBytes: Buffer.byteLength(appJs),
        appJsSha: hash,
        files: written.map((w) => ({ file: path.relative(OUT_DIR, w.file), changed: w.changed, bytes: w.bytes })),
      },
      null,
      2
    )
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
