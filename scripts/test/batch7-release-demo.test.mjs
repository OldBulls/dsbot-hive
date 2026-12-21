/**
 * 2.0 批 7 发布前收尾：workbench-demo 2.0.0 离线静态演示、同源一致性与版本清单回归测试
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { COMPONENT_ORDER, stripModuleSyntax } from '../../templates/workbench-demo/build.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const DEMO_DIR = path.join(REPO_ROOT, 'templates', 'workbench-demo');
const SHELL_DIR = path.join(REPO_ROOT, 'templates', 'workbench-shell');

test('batch7: versions.manifest.json 与 CHANGELOG 已同步 workbenchDemo=2.0.0', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'versions.manifest.json'), 'utf8'));
  assert.equal(manifest.skillVersion, '2.10.0');
  assert.equal(manifest.templateVersions?.workbenchShell, '2.0.0');
  assert.equal(manifest.templateVersions?.workbenchDemo, '2.0.0');

  const changelog = fs.readFileSync(path.join(REPO_ROOT, 'CHANGELOG.md'), 'utf8');
  assert.match(changelog, /^## \[2\.0\.0\] - 2026-12-15/m);
  assert.ok(changelog.includes('templates/workbench-demo'), 'CHANGELOG 2.0.0 应记录 workbench-demo 2.0 升级');
  assert.ok(!changelog.includes('保持 `1.3.7`'), 'CHANGELOG 2.0.0 不应再写 workbench-demo 保持 1.3.7');
});

test('batch7: templates/workbench-demo 产物完整、兼容 file:// 双击、零模块语法、零外链与零私有数据', () => {
  const required = [
    'index.html',
    'app.js',
    'tokens.css',
    'app.css',
    'mobile.css',
    'demo.css',
    'icons/chevron-down.svg',
    'src/demo-main.js',
    'build.mjs',
    'README.md',
  ];
  for (const rel of required) {
    assert.ok(fs.existsSync(path.join(DEMO_DIR, rel)), `templates/workbench-demo 缺少 ${rel}`);
  }

  const html = fs.readFileSync(path.join(DEMO_DIR, 'index.html'), 'utf8');
  assert.ok(html.includes('<script src="./app.js" defer></script>'), 'index.html 必须采用经典 script 标签支持 file://');
  assert.ok(!/type=["']module["']/i.test(html), 'index.html 禁止 type="module"');
  assert.ok(!/https?:\/\//i.test(html), 'index.html 禁止外链');
  for (const cssHref of ['./tokens.css', './app.css', './mobile.css', './demo.css']) {
    assert.ok(html.includes(`href="${cssHref}"`), `index.html 缺少样式表 ${cssHref}`);
  }

  const appJs = fs.readFileSync(path.join(DEMO_DIR, 'app.js'), 'utf8');
  assert.equal(/^\s*import\s+/m.test(appJs), false, 'app.js 不得残留 import 语句');
  assert.equal(/^\s*export\s+/m.test(appJs), false, 'app.js 不得残留 export 语句');
  assert.doesNotThrow(() => new vm.Script(appJs, { filename: 'workbench-demo-app.js' }));

  for (const tabLabel of ['今日作战台', '内容与把关', '发稿排期', '选题弹药库', '问答与线索', '通道与运维']) {
    assert.ok(appJs.includes(tabLabel), `app.js 缺少 2.0 入口：${tabLabel}`);
  }

  // 零平台字面量与零私有词（拆分拼接防自触发脱敏扫描）
  const privBrand = ['XP', 'AN'].join('');
  assert.equal(new RegExp(`\\b${privBrand}\\b`, 'i').test(appJs), false, 'app.js 不得含私有品牌词');
  assert.equal(/(douyin|bilibili|xiaohongshu|xhs_|wechat_mp|zhihu_)/i.test(appJs), false, 'app.js 不得含平台字面量');

  const appCss = fs.readFileSync(path.join(DEMO_DIR, 'app.css'), 'utf8');
  assert.equal(/url\(['"]?\/icons\//.test(appCss), false, 'demo/app.css 不得保留根路径 /icons/（file:// 下 404）');
  assert.ok(appCss.includes('./icons/chevron-down.svg'), 'demo/app.css 应使用相对路径 ./icons/chevron-down.svg');

  const demoCss = fs.readFileSync(path.join(DEMO_DIR, 'demo.css'), 'utf8');
  const demoCssNoComment = demoCss.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(/:root\b/.test(demoCssNoComment), false, 'demo.css 不得声明 :root');
  assert.equal(/(#[0-9a-f]{3,8}\b|\brgba?\s*\(|\bhsla?\s*\()/i.test(demoCssNoComment), false, 'demo.css 不得含裸色值');
  assert.equal(/:hover\b/.test(demoCssNoComment), false, 'demo.css 不得含裸 :hover');
});

test('batch7: 公开仓 templates/workbench-demo 与 2.0 templates/workbench-shell 组件及样式同源', () => {
  const shellPublic = path.join(SHELL_DIR, 'public');
  if (!fs.existsSync(path.join(shellPublic, 'components', 'i18n.js'))) {
    // 私有源仓中 templates/workbench-shell 为旧壳，2.0 模板在 build-public 投影后于公开仓验证
    return;
  }

  const appJs = fs.readFileSync(path.join(DEMO_DIR, 'app.js'), 'utf8');
  assert.equal(COMPONENT_ORDER.length, 11);
  for (const name of COMPONENT_ORDER) {
    const src = fs.readFileSync(path.join(shellPublic, 'components', `${name}.js`), 'utf8');
    const stripped = stripModuleSyntax(src)
      .split('\n')
      .map((line) => (line.trim() ? `  ${line}` : line))
      .join('\n')
      .trim();
    assert.ok(appJs.includes(stripped.slice(0, 220)), `2.0 组件 ${name}.js 与 templates/workbench-demo/app.js 不同步`);
  }

  assert.equal(
    fs.readFileSync(path.join(DEMO_DIR, 'tokens.css'), 'utf8'),
    fs.readFileSync(path.join(shellPublic, 'tokens.css'), 'utf8'),
    'demo/tokens.css 必须与 2.0 shell/public/tokens.css 一致'
  );
  assert.equal(
    fs.readFileSync(path.join(DEMO_DIR, 'mobile.css'), 'utf8'),
    fs.readFileSync(path.join(shellPublic, 'mobile.css'), 'utf8'),
    'demo/mobile.css 必须与 2.0 shell/public/mobile.css 一致'
  );
});
