/**
 * 第 1 批补充项静态契约：可配置 tabbar、标题问号、静态演示版与母版同源。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// 禁用字样在这里拆开拼接：本文件会被脱敏扫描，避免自己命中
const PRIVATE_BRAND = ['X', 'PAN'].join('');
const PRIVATE_PLATFORM = ['飞', '书'].join('');
const PRIVATE_DRIVE = ['百度', '网盘'].join('');
const STARTER_DIR_NAME = ['workbench', 'starter'].join('-');
const STARTER_KEY = ['workbench', 'Starter'].join('');

const ROOT = process.cwd();
const PUBLIC_DIR = path.join(ROOT, 'public');
const COMPONENTS_DIR = path.join(PUBLIC_DIR, 'components');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

test('tabbar：默认六入口可配置，胶囊/吸附/徽标都在组件里', () => {
  const src = read('public/components/tabbar.js');
  for (const label of ['今日作战台', '内容与把关', '发稿排期', '选题弹药库', '知乎与线索', '通道与运维']) {
    assert.ok(src.includes(label), `默认六入口缺少 ${label}`);
  }
  assert.match(src, /export const DEFAULT_TABS/);
  assert.match(src, /export function createTabBar/);
  assert.match(src, /setBadge/);
  assert.ok(!src.includes(PRIVATE_BRAND), 'tabbar 不能带实例业务字样');

  const css = read('public/app.css');
  assert.match(css, /scroll-snap-type: x proximity/);
  assert.match(css, /\.tabbar-tab\.is-active/);
  assert.match(css, /\.tabbar-tab\.has-badge\s*\{[^}]*padding-right: 28px/);
  assert.match(css, /\.tabbar-badge\.is-empty\s*\{\s*display: none/);
});

test('标题问号：inline-block + 绝对定位，绝不用 flex 把问号挤成一行', () => {
  const help = read('public/components/help.js');
  assert.match(help, /export function renderTitleWithHelp/);
  assert.match(help, /help-title-block/);
  assert.match(help, /help-trigger-inline/);

  const css = read('public/app.css');
  assert.match(css, /\.help-title-row\s*\{[^}]*display: block/);
  assert.match(css, /\.help-title-block\s*\{[^}]*display: inline-block/);
  assert.match(css, /\.help-title-block\s*\{[^}]*padding-right: 20px/);
  assert.match(css, /\.help-trigger-inline\s*\{[^}]*position: absolute/);
  assert.ok(!/\.help-title-row\s*\{[^}]*display: flex/.test(css), '标题行不能用 flex');
});

// 演示版与发布清单只在「整套仓库」里才有：单独分发母版时不强制存在
const DEMO_DIR = path.join(ROOT, '..', 'workbench-demo');
const REPO_MANIFEST = path.join(ROOT, '..', '..', 'versions.manifest.json');
const HAS_DEMO = fs.existsSync(DEMO_DIR);
const HAS_REPO_MANIFEST = fs.existsSync(REPO_MANIFEST);

test('静态演示版：六入口、经典脚本、示例数据、无真实标题', { skip: !HAS_DEMO && '未安装演示版，跳过' }, () => {
  const demoDir = DEMO_DIR;
  const appJs = fs.readFileSync(path.join(demoDir, 'app.js'), 'utf8');
  const html = fs.readFileSync(path.join(demoDir, 'index.html'), 'utf8');

  for (const label of ['今日作战台', '内容与把关', '发稿排期', '选题弹药库', '知乎与线索', '通道与运维']) {
    assert.ok(appJs.includes(label), `演示版缺少入口 ${label}`);
  }
  assert.ok(/<script src="\.\/app\.js" defer><\/script>/.test(html), '演示版必须用经典脚本');
  assert.ok(!/type=["']module["']/.test(html), 'file 协议下不能用 module 脚本');
  assert.ok(!/^\s*(import|export)\s/m.test(appJs), '打包产物里不能残留模块语法');
  assert.ok(!/https?:\/\//i.test(html), '演示页不能有外链');

  for (const banned of [PRIVATE_BRAND, '199 的课', '9.9', PRIVATE_PLATFORM, PRIVATE_DRIVE]) {
    assert.ok(!appJs.includes(banned), `演示数据含真实或敏感字样：${banned}`);
  }
});

test('静态演示版与母版同源：组件源码改动后必须重新 build', { skip: !HAS_DEMO && '未安装演示版，跳过' }, () => {
  const demoDir = DEMO_DIR;
  const appJs = fs.readFileSync(path.join(demoDir, 'app.js'), 'utf8');
  const order = ['dom', 'chip', 'toast', 'dialog', 'help', 'states', 'pager', 'cover', 'poster', 'tabbar'];
  for (const name of order) {
    const source = fs.readFileSync(path.join(COMPONENTS_DIR, `${name}.js`), 'utf8');
    const stripped = source
      .replace(/^import\s[^\n]*?;\s*$/gm, '')
      .replace(/^export\s+(async\s+function|function|const|let|class)\s/gm, '$1 ')
      .split('\n')
      .map((line) => (line.trim() ? `  ${line}` : line))
      .join('\n')
      .trim();
    assert.ok(appJs.includes(stripped.slice(0, 240)), `${name}.js 已改动但 app.js 没重新 build`);
  }
});

test('旧版静态骨架已删除且清单已改指向演示版', { skip: !HAS_REPO_MANIFEST && '未在完整仓库内，跳过' }, () => {
  const starterDir = path.join(ROOT, '..', STARTER_DIR_NAME);
  assert.ok(!fs.existsSync(starterDir), '旧版骨架目录应已删除');
  const manifest = JSON.parse(fs.readFileSync(REPO_MANIFEST, 'utf8'));
  assert.ok(manifest.templateVersions.workbenchDemo, 'manifest 应登记 workbenchDemo');
  assert.equal(manifest.templateVersions[STARTER_KEY], undefined, 'manifest 不应再登记旧键');
});
