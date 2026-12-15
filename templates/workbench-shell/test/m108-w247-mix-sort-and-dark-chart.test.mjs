import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import {
  readFrontendFile,
  countNonTokenBareColorLines,
} from './helpers/frontend-sources.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLATFORMS_DEFAULT = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'rules/platforms.default.json'), 'utf8')
);
const TOKENS_CSS = readFrontendFile('tokens.css');
const APP_CSS = readFrontendFile('app.css');
const OVERVIEW_CSS = readFrontendFile('styles/overview.css');
const MOBILE_CSS = readFrontendFile('mobile.css');
const OVERVIEW_JS = readFrontendFile('views/overview.js');

function hexToLum(hex) {
  const clean = hex.replace('#', '');
  const rgb = [0, 2, 4].map((i) => {
    const c = parseInt(clean.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function contrastRatio(hex1, hex2) {
  const l1 = hexToLum(hex1);
  const l2 = hexToLum(hex2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function extractCssVar(block, name) {
  const re = new RegExp(`${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:\\s*([^;]+);`);
  const m = block.match(re);
  return m ? m[1].trim() : null;
}

function createOverviewMixHarness() {
  const platformsSrc = readFrontendFile('components/platforms.js')
    .replace(/^import\s[^\n]*$/gm, '')
    .replace(/^export\s+(async\s+function|function|const|let)\s/gm, '$1 ');

  // Extract buildSortedMixPlatforms directly from overview.js
  const start = OVERVIEW_JS.indexOf('export function buildSortedMixPlatforms(');
  const end = OVERVIEW_JS.indexOf('export async function renderOverview(', start);
  assert.ok(start >= 0 && end > start, 'overview.js 应导出 buildSortedMixPlatforms');
  const helperSrc = OVERVIEW_JS.slice(start, end).replace(/^export\s+/, '');

  const sandbox = {
    el() {},
    svgEl() {},
    showToast() {},
    openModalDialog() {},
    closeDialogWithAnimation() {},
    setCoverProfiles() {},
    coverTierOfRatio: () => 'landscape',
    isHttpOrHttpsUrl: () => true,
    PLATFORMS_DEFAULT,
  };

  vm.runInNewContext(
    `${platformsSrc}
registerPlatformsConfig({ platforms: PLATFORMS_DEFAULT });
${helperSrc}
globalThis.__mix = { buildSortedMixPlatforms, platMetaOf };`,
    sandbox
  );

  return sandbox.__mix;
}

test('W247-1: PC and mobile mix bars share buildSortedMixPlatforms descending by latest_views and use chartColor', () => {
  const { buildSortedMixPlatforms, platMetaOf } = createOverviewMixHarness();

  const unsorted = [
    { platform: 'bilibili', latest_views: 180 },
    { platform: 'douyin', latest_views: 680 },
    { platform: 'xiaohongshu', latest_views: 1200 },
    { platform: 'zhihu', latest_views: 0 },
    { platform: 'channels', latest_views: 340 },
    { platform: 'wechat_mp', latest_views: 65 },
  ];
  const total = unsorted.reduce((s, p) => s + p.latest_views, 0);
  const sorted = buildSortedMixPlatforms(unsorted, total);

  assert.deepEqual(
    Array.from(sorted, (x) => x.platform),
    ['xiaohongshu', 'douyin', 'channels', 'bilibili', 'wechat_mp'],
    '构成条必须过滤 0 播放并按 latest_views 严格降序排列'
  );
  assert.deepEqual(
    Array.from(sorted, (x) => x.value),
    [1200, 680, 340, 180, 65]
  );

  // 每个平台都生成配置驱动的 chartColor (var(--chart-N, <hex>))，且保留原始 brand color 不变
  const dyMeta = platMetaOf('douyin');
  assert.equal(dyMeta.color, '#1d1d1f');
  assert.equal(dyMeta.colorDark, '#e6e6ec');
  assert.equal(dyMeta.chartColor, 'var(--chart-2, #1d1d1f)');

  // 确认 overview.js 中 PC compSegs 与手机 mobileMixKept 共用同一份 sortedActivePlats 且都用 chartColor
  assert.match(
    OVERVIEW_JS,
    /const sortedActivePlats = buildSortedMixPlatforms\(ov\.platforms, totalViews\);[\s\S]{0,200}const compSegs = sortedActivePlats\.map\(/,
    'PC compSegs 必须直接从 buildSortedMixPlatforms 的降序结果映射'
  );
  assert.ok(
    OVERVIEW_JS.includes('color: x.meta.chartColor || x.meta.color'),
    'PC compSegs 必须使用暗色可读的 meta.chartColor'
  );
  assert.ok(
    OVERVIEW_JS.includes('color: item.meta.chartColor || item.meta.color'),
    '移动端 mobileMixKept 必须使用暗色可读的 meta.chartColor'
  );
  assert.ok(
    OVERVIEW_JS.includes('makeSparkSvg(meta.chartColor || meta.color, ratio)'),
    'PC 平台卡折线图必须使用 meta.chartColor'
  );
});

test('W247-2: dark mode --chart-1..6 all meet >=3:1 graphical contrast vs card & track while keeping --plat-2 dark for .lg logo badge', () => {
  const lightEnd = TOKENS_CSS.indexOf('@media (prefers-color-scheme: dark)');
  const manualDarkStart = TOKENS_CSS.indexOf(':root[data-theme="dark"]');
  assert.ok(lightEnd > 0 && manualDarkStart > lightEnd);

  const lightBlock = TOKENS_CSS.slice(0, lightEnd);
  const mediaDarkBlock = TOKENS_CSS.slice(lightEnd, manualDarkStart);
  const manualDarkBlock = TOKENS_CSS.slice(manualDarkStart);

  // 1. rules/platforms.default.json 的 douyin.colorDark 与 tokens.css 双暗色层 --chart-2 严格一致
  const douyinFam = PLATFORMS_DEFAULT.families.find((f) => f.id === 'douyin');
  assert.ok(douyinFam && douyinFam.colorDark, 'rules/platforms.default.json 必须为 douyin 声明 colorDark');
  const darkChart2Media = extractCssVar(mediaDarkBlock, '--chart-2');
  const darkChart2Manual = extractCssVar(manualDarkBlock, '--chart-2');
  assert.equal(darkChart2Media, douyinFam.colorDark);
  assert.equal(darkChart2Manual, douyinFam.colorDark);

  // 2. --plat-2 在暗色层绝对不能被改成浅色，确保 .lg.p-slot-2 白标在深底上高对比可读
  assert.equal(extractCssVar(mediaDarkBlock, '--plat-2'), null, '暗色层不得覆写 --plat-2');
  assert.equal(extractCssVar(manualDarkBlock, '--plat-2'), null, '手动暗色层不得覆写 --plat-2');
  assert.equal(extractCssVar(lightBlock, '--plat-2'), '#1d1d1f');
  assert.match(APP_CSS, /\.p-slot-2\s*\{[^}]*--c:\s*var\(--plat-2\);[^}]*--chart-c:\s*var\(--chart-2\);/, '.lg.p-slot-2 必须继续绑定 --plat-2，图表色点走 --chart-2');
  assert.ok(contrastRatio('#ffffff', '#1d1d1f') >= 16, '白标叠 --plat-2 对比度必须保持高位');

  // 3. 全部 6 个槽位的暗色 --chart-N 相对暗卡 #1e1a16 与暗轨道 #2b2520 对比度均 >= 3.0:1
  const darkCard = extractCssVar(mediaDarkBlock, '--card');
  const darkTrack = extractCssVar(mediaDarkBlock, '--surface-tint');
  assert.equal(darkCard, '#1e1a16');
  assert.equal(darkTrack, '#2b2520');

  for (let slot = 1; slot <= 6; slot += 1) {
    const platHex = extractCssVar(lightBlock, `--plat-${slot}`);
    assert.ok(platHex && platHex.startsWith('#'));
    const lightChartVal = extractCssVar(lightBlock, `--chart-${slot}`);
    assert.equal(lightChartVal, `var(--plat-${slot})`, `浅色 --chart-${slot} 应映射 var(--plat-${slot})`);

    const resolvedDark = extractCssVar(mediaDarkBlock, `--chart-${slot}`) || platHex;
    const crCard = contrastRatio(resolvedDark, darkCard);
    const crTrack = contrastRatio(resolvedDark, darkTrack);
    assert.ok(crCard >= 3.0, `暗色 --chart-${slot}(${resolvedDark}) vs --card(${darkCard}) 对比度不足：${crCard.toFixed(2)}`);
    assert.ok(crTrack >= 3.0, `暗色 --chart-${slot}(${resolvedDark}) vs --surface-tint(${darkTrack}) 对比度不足：${crTrack.toFixed(2)}`);
  }

  // 槽位 2 暗色对比度专项断言（原 1.03:1 → 13.91:1）
  assert.ok(contrastRatio(darkChart2Media, darkCard) >= 13.0);
  assert.ok(contrastRatio(darkChart2Media, darkTrack) >= 12.0);
});

test('W247-3: CSS dots & meters bind --chart-1..6 and bare color count remains <= 17', () => {
  for (let slot = 1; slot <= 6; slot += 1) {
    assert.match(OVERVIEW_CSS, new RegExp(`\\.pc\\.p-slot-${slot}\\s+\\.sp-dot\\s*\\{\\s*--sp-dot-color:\\s*var\\(--chart-${slot}\\);\\s*\\}`));
    assert.match(MOBILE_CSS, new RegExp(`\\.m-mix-dot\\.p-slot-${slot}\\s*\\{\\s*background:\\s*var\\(--chart-${slot}\\);\\s*\\}`));
    assert.match(MOBILE_CSS, new RegExp(`\\.pc\\.p-slot-${slot}\\s+\\.m-pc-meter-fill\\s*\\{\\s*--m-meter-color:\\s*var\\(--chart-${slot}\\);\\s*\\}`));
    assert.match(MOBILE_CSS, new RegExp(`\\.m-sdot\\.p-slot-${slot}\\s*\\{\\s*background:\\s*var\\(--chart-${slot}\\);\\s*\\}`));
  }

  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
