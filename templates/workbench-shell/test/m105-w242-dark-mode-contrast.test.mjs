import test from 'node:test';
import assert from 'node:assert/strict';
import { readFrontendFile, readAllFrontendCss, readAllFrontendJs, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';

function parseCssVars(blockText) {
  const map = new Map();
  for (const m of blockText.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    map.set(m[1], m[2].trim());
  }
  return map;
}

function parseColor(raw) {
  const s = String(raw || '').trim();
  const hexM = /^#([0-9a-f]{6})$/i.exec(s);
  if (hexM) {
    const h = hexM[1];
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 };
  }
  const rgbaM = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(s);
  if (rgbaM) {
    return {
      r: Number(rgbaM[1]),
      g: Number(rgbaM[2]),
      b: Number(rgbaM[3]),
      a: rgbaM[4] === undefined ? 1 : Number(rgbaM[4]),
    };
  }
  throw new Error(`Unsupported color format: ${raw}`);
}

function compositeOver(fg, bg) {
  const a = fg.a;
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  };
}

function relLum({ r, g, b }) {
  const ch = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

function contrastRatio(fgRaw, bgRaw, baseRaw = null) {
  let bg = parseColor(bgRaw);
  if (bg.a < 1) {
    assert.ok(baseRaw, `Semi-transparent bg ${bgRaw} requires base color`);
    bg = compositeOver(bg, parseColor(baseRaw));
  }
  let fg = parseColor(fgRaw);
  if (fg.a < 1) fg = compositeOver(fg, bg);
  const l1 = relLum(fg);
  const l2 = relLum(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test('W242-1: tokens.css 明暗两层 --on-cta 与主色/实心语义底对比度全员 ≥ 4.5:1，且暗色补齐浅底/描边 token', () => {
  const tokens = readFrontendFile('tokens.css');
  const idxMedia = tokens.indexOf('@media (prefers-color-scheme: dark)');
  const idxManual = tokens.indexOf(':root[data-theme="dark"]');
  assert.ok(idxMedia > 0 && idxManual > idxMedia, 'tokens.css 必须同时包含系统暗色层与手动暗色层');

  const lightVars = parseCssVars(tokens.slice(0, idxMedia));
  const mediaDarkVars = parseCssVars(tokens.slice(idxMedia, idxManual));
  const manualDarkVars = parseCssVars(tokens.slice(idxManual));

  // 两个暗色层的变量键值必须完全对齐
  assert.deepEqual(
    [...mediaDarkVars.entries()].sort(),
    [...manualDarkVars.entries()].sort(),
    '@media (prefers-color-scheme: dark) 与 :root[data-theme="dark"] 必须保持逐项一致'
  );

  // --on-fill 保留浅色 #ffffff（不污染深墨 Hero 与手机白底活动胶囊）
  assert.equal(lightVars.get('--on-fill'), '#ffffff');
  assert.equal(mediaDarkVars.has('--on-fill'), false, '暗色层不得覆盖 --on-fill，避免破坏 .m-ftab.on 与深墨控件');

  // 浅色 --on-cta 与主色/语义实心底 ≥ 4.5:1
  const lightOnCta = lightVars.get('--on-cta');
  assert.ok(lightOnCta, '浅色层必须定义 --on-cta');
  for (const bgKey of ['--cta', '--cta-h', '--accent', '--crit', '--good', '--warn', '--info']) {
    const cr = contrastRatio(lightOnCta, lightVars.get(bgKey));
    assert.ok(cr >= 4.5, `浅色 --on-cta(${lightOnCta}) on ${bgKey}(${lightVars.get(bgKey)}) 对比度不足：${cr.toFixed(2)}:1`);
  }

  // 暗色 --on-cta 与主色/语义实心底 ≥ 4.5:1（含 --cta / --cta-h / --accent / --crit / --good / --warn / --info / --tint-sky-fg / --tint-mint-fg）
  const darkOnCta = mediaDarkVars.get('--on-cta');
  assert.ok(darkOnCta, '暗色层必须定义 --on-cta');
  for (const bgKey of ['--cta', '--cta-h', '--accent', '--crit', '--good', '--warn', '--info', '--tint-sky-fg', '--tint-mint-fg']) {
    const cr = contrastRatio(darkOnCta, mediaDarkVars.get(bgKey));
    assert.ok(cr >= 4.5, `暗色 --on-cta(${darkOnCta}) on ${bgKey}(${mediaDarkVars.get(bgKey)}) 对比度不足：${cr.toFixed(2)}:1`);
  }

  // 暗色补齐的语义浅底 token 合成在暗色卡片底(--card)上对比度 ≥ 4.5:1
  const darkCard = mediaDarkVars.get('--card');
  for (const [fgKey, bgKey] of [
    ['--tint-slate-fg', '--tint-slate-bg'],
    ['--purple', '--purple-bg'],
    ['--grey', '--grey-bg'],
    ['--good', '--good-bg'],
    ['--warn', '--warn-bg'],
    ['--crit', '--crit-bg'],
    ['--info', '--info-bg'],
  ]) {
    const fg = mediaDarkVars.get(fgKey);
    const bg = mediaDarkVars.get(bgKey);
    assert.ok(fg && bg, `暗色层缺少 ${fgKey} 或 ${bgKey}`);
    const cr = contrastRatio(fg, bg, darkCard);
    assert.ok(cr >= 4.5, `暗色 ${fgKey}(${fg}) on ${bgKey}(${bg} over ${darkCard}) 对比度不足：${cr.toFixed(2)}:1`);
  }

  // 暗色层必须覆盖的关键描边/焦点环/行底/徽标描边 token
  for (const key of [
    '--tint-sky-bd',
    '--tint-amber-bd',
    '--tint-mint-bd',
    '--tint-coral-bd',
    '--tint-slate-bd',
    '--cta-ring',
    '--focus-ring',
    '--focus-ring-soft',
    '--crit-row-bg',
    '--highlight-yellow-soft',
    '--sh-badge-ring',
    '--chip-ring',
  ]) {
    assert.ok(mediaDarkVars.has(key), `暗色层必须覆盖 ${key}`);
  }
});

test('W242-2: 全站 coral 按钮、数字徽标与实心语义控件均切至 --on-cta，且不违背零内联/裸色红线', () => {
  const appCss = readFrontendFile('app.css');
  const mobCss = readFrontendFile('mobile.css');
  const ovCss = readFrontendFile('styles/overview.css');
  const opsCss = readFrontendFile('styles/ops.css');
  const worksCss = readFrontendFile('styles/works.css');

  const expectedPairs = [
    [appCss, /\.btn-coral\s*\{[^}]*background:\s*var\(--cta\);[^}]*color:\s*var\(--on-cta\);/, '.btn-coral'],
    [appCss, /\.btn-coral-outline:hover:not\(:disabled\)\s*\{[^}]*background:\s*var\(--cta\);[^}]*color:\s*var\(--on-cta\);/, '.btn-coral-outline:hover'],
    [appCss, /\.btn\.pri\s*\{[^}]*background:\s*var\(--cta\);[^}]*color:\s*var\(--on-cta\);/, '.btn.pri'],
    [appCss, /\.btn-primary\s*\{[^}]*background:\s*var\(--accent\);[^}]*color:\s*var\(--on-cta\);/, '.btn-primary'],
    [appCss, /\.nav-badge-count\s*\{[^}]*background:\s*var\(--cta\);[^}]*color:\s*var\(--on-cta\);/, '.nav-badge-count'],
    [appCss, /\.tagz\.a\s*\{[^}]*background:\s*var\(--accent\);[^}]*color:\s*var\(--on-cta\);/, '.tagz.a'],
    [appCss, /\.pastel-dot\s*\{[^}]*color:\s*var\(--on-cta\);/, '.pastel-dot'],
    [appCss, /\.tabbar-tab\.is-active\s*\{[^}]*background:\s*var\(--accent\);[^}]*color:\s*var\(--on-cta\);/, '.tabbar-tab.is-active'],
    [appCss, /\.tabbar-badge\s*\{[^}]*background:\s*var\(--crit\);[^}]*color:\s*var\(--on-cta\);/, '.tabbar-badge'],
    [appCss, /\.toast-msg\s*\{[^}]*background:\s*var\(--ink\);[^}]*color:\s*var\(--on-t1\);/, '.toast-msg'],
    [mobCss, /\.m-btn-primary-cta\s*\{[^}]*background:\s*var\(--cta\);[^}]*color:\s*var\(--on-cta\);/, '.m-btn-primary-cta'],
    [mobCss, /\.m-tab-badge\s*\{[^}]*background:\s*var\(--cta\);[^}]*color:\s*var\(--on-cta\);/, '.m-tab-badge'],
    [mobCss, /\.m-action-ico\.mint\s*\{[^}]*background:\s*var\(--good\);[^}]*color:\s*var\(--on-cta\);/, '.m-action-ico.mint'],
    [opsCss, /\.ops-seg-badge\s*\{[^}]*background:\s*var\(--cta\);[^}]*color:\s*var\(--on-cta\);/, '.ops-seg-badge'],
    [worksCss, /\.triage-tab\s+\.cnt\.is-hot\s*\{[^}]*background:\s*var\(--crit\);[^}]*color:\s*var\(--on-cta\);/, '.triage-tab .cnt.is-hot'],
    [ovCss, /\.px-step\.is-done\s+\.px-step-ico\s*\{[^}]*color:\s*var\(--on-cta\);/, '.px-step.is-done .px-step-ico'],
  ];

  for (const [css, re, label] of expectedPairs) {
    assert.match(css, re, `${label} 必须使用高对比度前景色令牌`);
  }

  // 红线守恒：除 tokens.css 外裸色行数 <= 17，零内联 style
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
  assert.equal(/\bstyle\s*:|\.style\./.test(readAllFrontendJs()), false, '保持零内联 style');
});
