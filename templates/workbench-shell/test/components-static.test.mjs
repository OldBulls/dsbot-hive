/**
 * 通用组件静态契约：红线与不可回退的行为约束
 * 这些断言的作用是防止后续改动悄悄把「禁止 HTML 字符串注入 / 1 页隐藏 / 翻页回顶」改掉。
 * 注意：禁用 API 的名字在这里也拆开拼接，避免本文件自己被门禁扫描误伤。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = process.cwd();
const PUBLIC_DIR = path.join(ROOT, 'public');
const COMPONENTS_DIR = path.join(PUBLIC_DIR, 'components');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function walk(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

const HTML_WRITE_APIS = ['inner' + 'HTML', 'outer' + 'HTML', 'insertAdjacent' + 'HTML'];
const RE_HTML_WRITE = new RegExp(`\\b(?:${HTML_WRITE_APIS.join('|')})\\b`);
const RE_DOT_STYLE = new RegExp('\\.' + 'style' + '\\.');
const RE_STYLE_ATTR = new RegExp('\\b' + 'style' + '\\s*=');

test('前端红线：禁止 HTML 字符串注入与内联样式写入', () => {
  const files = walk(PUBLIC_DIR).filter((f) => /\.(js|html|css)$/.test(f));
  assert.ok(files.length > 0);
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT, file);
    assert.ok(!RE_HTML_WRITE.test(text), `${rel} 命中禁用 HTML 写入 API`);
    if (rel.endsWith('.js')) {
      assert.ok(!RE_DOT_STYLE.test(text), `${rel} 命中节点内联样式写入`);
      assert.ok(!RE_STYLE_ATTR.test(text), `${rel} 命中静态内联样式属性`);
    }
  }
});

const PRIVATE_BRAND = ['X', 'PAN'].join('');

test('前端红线：公开资产不含外部 URL 与私有品牌字样', () => {
  const files = walk(PUBLIC_DIR).filter((f) => /\.(js|html|css|json|webmanifest)$/.test(f));
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT, file);
    assert.ok(!/https?:\/\//i.test(text.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '')), `${rel} 命中外部 URL`);
    assert.ok(!text.includes(PRIVATE_BRAND), `${rel} 含私有品牌字样`);
  }
});

test('分页组件：只有 1 页必须返回 null（不占位）', () => {
  const src = read('public/components/pager.js');
  assert.match(src, /if \(!model\.visible\) return null;/);
  assert.match(src, /共 \$\{model\.total\} 条/);
  assert.match(src, /上一页/);
  assert.match(src, /下一页/);
  assert.match(src, /requestAnimationFrame/);
  assert.match(src, /behavior: 'auto'/);
  assert.ok(!src.includes('…'), '分页文案不允许出现省略号');
});

test('封面分档：四套版式与配置化平台比例都在组件里', () => {
  const src = read('public/components/cover.js');
  for (const cls of ['cv-portrait', 'cv-square', 'cv-landscape', 'cv-none']) {
    assert.ok(src.includes(cls), `缺少版式 ${cls}`);
  }
  assert.match(src, /export function setCoverProfiles/);
  assert.match(src, /DEFAULT_COVER_PROFILES/);
});

test('样式 token：圆角四档、明暗两层、断点索引齐全', () => {
  const tokens = read('public/tokens.css');
  for (const v of ['--r-pill: 999px', '--r-xl: 24px', '--r: 18px', '--r-sm: 12px']) {
    assert.ok(tokens.includes(v), `tokens.css 缺少 ${v}`);
  }
  assert.ok(tokens.includes('@media (prefers-color-scheme: dark)'), '缺少系统暗色层');
  assert.ok(tokens.includes(':root[data-theme="dark"]'), '缺少手动暗色层');
  for (const bp of ['390', '679', '1024', '1440']) {
    assert.ok(tokens.includes(bp), `断点索引缺 ${bp}`);
  }
});

test('样式层：app.css 不再自带品牌色变量，只引用 tokens', () => {
  const app = read('public/app.css');
  assert.ok(!/:root\s*\{/.test(app), 'app.css 不应再定义 :root 变量');
  assert.ok(app.includes('var(--r-pill)'));
});

test('HTML：先加载 tokens.css 再加载 app.css', () => {
  const html = read('public/index.html');
  const iTokens = html.indexOf('/tokens.css');
  const iApp = html.indexOf('/app.css');
  assert.ok(iTokens > 0 && iApp > 0 && iTokens < iApp);
});

test('示例区：每个通用组件都至少有一个最小示例', () => {
  const src = read('public/components/showcase.js');
  for (const mark of ['renderPager', 'helpButton', 'renderCover', 'renderPosterWall', 'renderChip', 'showToast', 'openDialog', 'openSheet', 'renderEmpty', 'renderError', 'renderSkeleton']) {
    assert.ok(src.includes(mark), `示例区缺少 ${mark}`);
  }
});

test('服务端基础设施文件齐全且不引用实例业务模块', () => {
  const required = [
    'src/http/auth.mjs',
    'src/http/guard.mjs',
    'src/http/errors.mjs',
    'src/http/router.mjs',
    'src/http/static.mjs',
    'src/db.mjs',
    'src/lib/hash.mjs',
    'src/lib/time.mjs',
    'src/lib/audit.mjs',
    'src/lib/actions.mjs',
    'src/lib/data-version.mjs',
  ];
  for (const rel of required) assert.ok(fs.existsSync(path.join(ROOT, rel)), `缺少 ${rel}`);

  const server = read('src/server.mjs');
  for (const banned of ['/api/works', 'src/api/works', PRIVATE_BRAND.toLowerCase(), PRIVATE_BRAND]) {
    assert.ok(!server.includes(banned), `server.mjs 不应引用业务模块：${banned}`);
  }
});

test('海报墙：大屏 1440 是 3 列，不允许 4 列', () => {
  const css = read('public/app.css');
  assert.match(css, /\.poster-wall\s*\{[^}]*column-count:\s*3\s*;/, '海报墙基准应为 3 列');
  const large = css.match(/@media\s*\(min-width:\s*1440px\)\s*\{[\s\S]*?\n\}/);
  assert.ok(large, '应保留 ≥1440px 断点');
  assert.match(large[0], /\.poster-wall\s*\{[^}]*column-count:\s*3\s*;/, '≥1440px 必须是 3 列');
  assert.ok(!/column-count:\s*4\s*;/.test(css), '不允许再出现 4 列');
});

test('局部筛选激活态：通用 .seg 保持白胶囊，filter-seg 才用砖红', () => {
  const css = read('public/app.css');
  assert.match(css, /\.btn-primary\s*\{[^}]*background:\s*var\(--accent\)/, '主按钮仍走主色');
  if (/\.seg\s+button\.on\s*\{/.test(css)) {
    assert.match(css, /\.seg\s+button\.on\s*\{[^}]*background:\s*var\(--card\)/, '通用分段控件不许被改成砖红');
  }
});
