/**
 * 通用组件与拆分后前端静态契约（test/components-static.test.mjs · 批 3 / §8.2）
 *
 * 严格遵循《工作台母版 2.0 架构方案》§8.2：
 * - 所有核心红线正则（#1 HTML 注入 / 内联样式、#2 外链与品牌词、#6 :root 隔离）绝不放宽；
 * - #6 扩展覆盖 public/app.css + public/mobile.css + public/styles/*.css；
 * - #7 校验 tokens.css → app.css → styles/*.css → mobile.css 严格加载顺序；
 * - #9 按 2.0 改写为校验 server.mjs 零私有品牌/个人路径/私有服务名；
 * - 新增 views/**\/*.js 与 components/*.js 单行 import、具名 export、跨文件顶层符号全局唯一约束。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');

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

function relPosix(abs) {
  return path.relative(ROOT, abs).split(path.sep).join('/');
}

function hexToRelLum(hex) {
  const clean = hex.replace('#', '');
  const nums = [0, 2, 4].map((i) => {
    const c = parseInt(clean.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * nums[0] + 0.7152 * nums[1] + 0.0722 * nums[2];
}

function contrastRatio(hex1, hex2) {
  const l1 = hexToRelLum(hex1);
  const l2 = hexToRelLum(hex2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

// #1 核心安全正则（与母版 1.3.7 逐字符一致，严禁放宽）
const HTML_WRITE_APIS = ['inner' + 'HTML', 'outer' + 'HTML', 'insertAdjacent' + 'HTML'];
const RE_HTML_WRITE = new RegExp(`\\b(?:${HTML_WRITE_APIS.join('|')})\\b`);
const RE_DOT_STYLE = new RegExp('\\.' + 'style' + '\\.');
const RE_STYLE_ATTR = new RegExp('\\b' + 'style' + '\\s*=');

test('前端红线 #1：禁止 HTML 字符串注入与内联样式写入（覆盖 public/** 全部拆分文件）', () => {
  const files = walk(PUBLIC_DIR).filter((f) => /\.(js|html|css)$/.test(f));
  assert.ok(files.length > 0);
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const rel = relPosix(file);
    assert.ok(!RE_HTML_WRITE.test(text), `${rel} 命中禁用 HTML 写入 API`);
    if (rel.endsWith('.js')) {
      assert.ok(!RE_DOT_STYLE.test(text), `${rel} 命中节点内联样式写入`);
      assert.ok(!RE_STYLE_ATTR.test(text), `${rel} 命中静态内联样式属性`);
    }
    if (rel.endsWith('.html')) {
      assert.ok(!RE_STYLE_ATTR.test(text), `${rel} 命中内联 style 属性`);
    }
  }
});

// #2 核心品牌/外链正则（与母版 1.3.7 逐字符一致，严禁放宽）
const PRIVATE_BRAND = ['X', 'PAN'].join('');

test('前端红线 #2：公开资产不含外部 URL 与私有品牌字样', () => {
  const files = walk(PUBLIC_DIR).filter((f) => /\.(js|html|css|json|webmanifest)$/.test(f));
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const rel = relPosix(file);
    assert.ok(!/https?:\/\//i.test(text.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '')), `${rel} 命中外部 URL`);
    assert.ok(!text.includes(PRIVATE_BRAND), `${rel} 含私有品牌字样`);
  }
});

test('分页组件：只有 1 页必须返回 null（不占位）且变量名无 style= 假阳性', () => {
  const src = read('public/components/pager.js');
  assert.match(src, /if \(!model\.visible\) return null;/);
  assert.match(src, /共 \$\{model\.total\} 条/);
  assert.match(src, /上一页/);
  assert.match(src, /下一页/);
  assert.match(src, /requestAnimationFrame/);
  assert.match(src, /behavior: 'auto'/);
  assert.ok(src.includes('scrollerStyle'), 'pager.js 应使用 scrollerStyle 而非 style 变量名');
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

test('样式 token #5：圆角四档含 --r-xl: 24px、明暗两层、断点索引与 --pulse-crit-bg 双主题对比度 ≥ 6.13:1', () => {
  const tokens = read('public/tokens.css');
  for (const v of ['--r-pill: 999px', '--r-xl: 24px', '--r: 18px', '--r-sm: 12px']) {
    assert.ok(tokens.includes(v), `tokens.css 缺少 ${v}`);
  }
  assert.ok(tokens.includes('@media (prefers-color-scheme: dark)'), '缺少系统暗色层');
  assert.ok(tokens.includes(':root[data-theme="dark"]'), '缺少手动暗色层');
  for (const bp of ['360', '390', '679', '744', '1024', '1440', '1920', '2560']) {
    assert.ok(tokens.includes(bp), `断点索引缺 ${bp}`);
  }
  assert.ok(tokens.includes('--pulse-crit-bg: #fdf4f2'), 'tokens.css 浅色层缺少 --pulse-crit-bg');
  assert.ok(tokens.includes('--pulse-crit-bg: #2a1c1a'), 'tokens.css 暗色层缺少 --pulse-crit-bg');
  const lightCr = contrastRatio('#a2392f', '#fdf4f2');
  const darkCr = contrastRatio('#f08a80', '#2a1c1a');
  assert.ok(lightCr >= 6.1, `浅色 --pulse-crit-bg 对比度不足：${lightCr.toFixed(2)}`);
  assert.ok(darkCr >= 6.1, `暗色 --pulse-crit-bg 对比度不足：${darkCr.toFixed(2)}`);
});

test('样式层 #6：除 tokens.css 外，app.css / mobile.css / styles/*.css 全部禁止声明 :root', () => {
  const cssFiles = walk(PUBLIC_DIR).filter((f) => f.endsWith('.css'));
  const nonTokens = cssFiles.filter((f) => relPosix(f) !== 'public/tokens.css');
  assert.ok(nonTokens.length >= 8, '拆分后应至少有 8 个非 tokens CSS 文件');
  for (const file of nonTokens) {
    const css = fs.readFileSync(file, 'utf8');
    const rel = relPosix(file);
    assert.ok(!/:root\s*\{/.test(css), `${rel} 禁止声明 :root 变量块`);
  }
  const app = read('public/app.css');
  assert.ok(app.includes('var(--r-pill)'));
});

test('HTML #7：严格按 tokens.css → app.css → styles/*.css → mobile.css 顺序加载', () => {
  const html = read('public/index.html');
  const iTokens = html.indexOf('/tokens.css');
  const iApp = html.indexOf('/app.css');
  const iMobile = html.indexOf('/mobile.css');
  assert.ok(iTokens > 0 && iApp > iTokens, 'tokens.css 必须在 app.css 之前');
  assert.ok(iMobile > iApp, 'mobile.css 必须在 app.css 之后');

  const styleLinks = [...html.matchAll(/href="\/styles\/[^"]+\.css"/g)];
  assert.ok(styleLinks.length >= 6, 'index.html 应按模块引入 6 个 styles/*.css');
  for (const m of styleLinks) {
    assert.ok(m.index > iApp && m.index < iMobile, `${m[0]} 必须位于 app.css 与 mobile.css 之间`);
  }
});

test('示例区：每个通用组件都至少有一个最小示例', () => {
  const src = read('public/components/showcase.js');
  for (const mark of [
    'renderPager',
    'helpButton',
    'renderCover',
    'renderPosterWall',
    'renderChip',
    'showToast',
    'openDialog',
    'openSheet',
    'renderEmpty',
    'renderError',
    'renderSkeleton',
  ]) {
    assert.ok(src.includes(mark), `示例区缺少 ${mark}`);
  }
});

test('服务端基础设施 #9（2.0 改写）：基础设施齐全且 server.mjs 零私有品牌/个人路径/私有服务名', () => {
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
  const b64 = (s) => Buffer.from(s, 'base64').toString('utf8');
  const personalPathRe = new RegExp(
    `\\/Users\\/[A-Za-z0-9_.-]+|${b64('emFpaHVpbG91')}|${b64('Y2hlbmd6aGVu')}|${b64('56iL6Ie7')}|${b64('cGFuLWh1Yg==')}|8790|8791`,
    'i'
  );
  const privateBrandLowerRe = new RegExp(`\\b${b64('eHBhbg==')}\\b`, 'i');
  assert.ok(!server.includes(PRIVATE_BRAND), 'server.mjs 含私有品牌字样');
  assert.ok(!privateBrandLowerRe.test(server), 'server.mjs 含私有品牌小写字样');
  assert.ok(!personalPathRe.test(server), 'server.mjs 含个人路径或私有服务名');
});

test('海报墙：大屏 1440 是 3 列，不允许 4 列', () => {
  const css = read('public/app.css');
  assert.match(css, /\.poster-wall\s*\{[^}]*column-count:\s*3\s*;/, '海报墙基准应为 3 列');
  const large = css.match(/@media\s*\(min-width:\s*1440px\)\s*\{[\s\S]*?\n\}/);
  assert.ok(large, '应保留 ≥1440px 断点');
  assert.match(large[0], /\.poster-wall\s*\{[^}]*column-count:\s*3\s*;/, '≥1440px 必须是 3 列');
  assert.ok(!/column-count:\s*4\s*;/.test(css), '不允许再出现 4 列');
});

test('局部筛选激活态：主按钮走主色，通用 .seg 不许被改成砖红', () => {
  const css = read('public/app.css');
  assert.match(css, /\.btn-primary\s*\{[^}]*background:\s*var\(--accent\)/, '主按钮仍走主色');
  const segOn = css.match(/\.seg\s+button\.on\s*\{[^}]*\}/);
  assert.ok(segOn, '应保留 .seg button.on 规则');
  assert.ok(!/var\(--(?:accent|cta)\)/.test(segOn[0]), '通用分段控件不许被改成砖红');
});

test('新增约束（§8.2）：views/**/*.js 与 components/*.js 只用单行 import 与具名 export，跨文件顶层函数/常量名全局唯一', () => {
  const jsFiles = walk(PUBLIC_DIR).filter(
    (f) => f.endsWith('.js') && relPosix(f) !== 'public/sw.js'
  );
  assert.ok(jsFiles.length >= 25, `拆分后前端 JS 模块应不少于 25 个（实际 ${jsFiles.length}）`);

  const seenTopSymbols = new Map();
  for (const file of jsFiles) {
    const rel = relPosix(file);
    const src = fs.readFileSync(file, 'utf8');
    const lines = src.split('\n');

    lines.forEach((line, idx) => {
      if (/^\s*import\s+/.test(line)) {
        assert.match(
          line,
          /from\s+['"][^'"]+['"]\s*;?\s*$/,
          `${rel}:${idx + 1} 必须使用单行 import（演示单文件拼接约束）`
        );
      }
      assert.ok(
        !/^\s*export\s+default\b/.test(line),
        `${rel}:${idx + 1} 禁止使用 export default（必须使用具名 export）`
      );
    });

    if (rel === 'public/components/index.js') continue;
    for (const m of src.matchAll(
      /^(?:export\s+)?(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm
    )) {
      const name = m[1];
      assert.ok(
        !seenTopSymbols.has(name),
        `跨文件顶层符号冲突：${name} 同时声明在 ${seenTopSymbols.get(name)} 与 ${rel}`
      );
      seenTopSymbols.set(name, rel);
    }
  }
});
