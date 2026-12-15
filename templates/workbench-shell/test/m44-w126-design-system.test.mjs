import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readAllFrontendCss, readNonTokenCss, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP_CSS = readAllFrontendCss();
const INDEX_HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');

function stripCssComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('W126 设计系统收口：P1-1 / P1-3 / P1-4 / P2-1 / P2-6 静态契约', () => {
  // P1-1: 筛选与分段激活态统一深墨 var(--t1) + 白字；主按钮保留砖红 var(--cta)
  for (const sel of [
    /\.seg\s+button\.on\s*\{([^}]*)\}/,
    /\.seg\.filter-seg\s+button\.on\s*\{([^}]*)\}/,
    /\.plat-mode-seg\s+button\.on\s*\{([^}]*)\}/,
    /\.vm-cap-pill\.on\s*\{([^}]*)\}/,
  ]) {
    const m = APP_CSS.match(sel);
    assert.ok(m, `缺少激活态规则 ${sel}`);
    assert.match(m[1], /background:\s*var\(--t1\)/, `${sel} 必须使用深墨 var(--t1)`);
    assert.equal(/var\(--cta\)/.test(m[1]), false, `${sel} 不得使用砖红 var(--cta)`);
  }
  const triageOns = [...APP_CSS.matchAll(/\.triage-tab\.on\s*\{([^}]*)\}/g)];
  assert.ok(triageOns.length >= 2, '应覆写全部 .triage-tab.on 定义');
  for (const m of triageOns) {
    assert.match(m[1], /background:\s*var\(--t1\)/);
    assert.equal(/var\(--cta\)/.test(m[1]), false);
  }
  assert.match(APP_CSS, /\.btn-coral\s*\{[^}]*background:\s*var\(--cta\)/, '主操作按钮必须保留砖红 var(--cta)');
  assert.match(APP_CSS, /\.btn\.pri\s*\{[^}]*background:\s*var\(--cta\)/, '.btn.pri 必须保持砖红 var(--cta)');
  assert.match(
    APP_CSS,
    /\.seg\.filter-seg\.ops-seg\s+button\.on\s+\.ops-seg-badge\s*\{[^}]*color:\s*var\(--t1\)/,
    '运维分段激活态角标文字应使用深墨 var(--t1)'
  );

  // P1-3: 语义令牌齐全、三套绿收敛、:root 外裸色值严格受控（≤25 行且零遗留冷灰/苹果蓝/玫红）
  for (const tok of ['--good:', '--good-bg:', '--good-bd:', '--warn:', '--warn-bg:', '--warn-bd:', '--crit:', '--crit-bg:', '--crit-bd:', '--info:', '--info-bg:', '--info-bd:']) {
    assert.ok(APP_CSS.includes(tok), `:root 必须定义语义令牌 ${tok}`);
  }
  const afterRootClean = stripCssComments(readNonTokenCss());
  for (const forbidden of ['#30d158', '#16a34a', '#166534', '#f5f5f7', '#e11d48', '#0071e3', '#93c5fd', '#2563eb']) {
    assert.equal(afterRootClean.toLowerCase().includes(forbidden), false, `除 tokens.css 外不得残留旧裸色值 ${forbidden}`);
  }
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const remainingColorLines = countNonTokenBareColorLines();
  assert.ok(remainingColorLines <= 17, `除 tokens.css 外裸色值行数不得超过 17（当前 ${remainingColorLines}）`);

  // P1-4: 视频画面理解模式卡内控件语法统一，每日上限中性底，自定义输入框有明确边线，私密库策略单行胶囊
  const metaBar = [...APP_CSS.matchAll(/\.vm-meta-bar\s*\{([^}]*)\}/g)].at(-1);
  assert.ok(metaBar);
  assert.match(metaBar[1], /background:\s*var\(--card-soft\)/, '每日上限行不得再用成功绿底');
  const capNumLast = [...APP_CSS.matchAll(/input\[type="number"\]\.vm-cap-num\s*\{([^}]*)\}/g)].at(-1);
  assert.ok(capNumLast);
  assert.match(capNumLast[1], /border:\s*1px solid var\(--line2\)/, '自定义条数输入框必须有 1px solid var(--line2) 边线');
  const capPill = APP_CSS.match(/\.vm-cap-pill\s*\{([^}]*)\}/);
  assert.ok(capPill);
  assert.match(capPill[1], /min-height:\s*36px/);
  assert.match(capPill[1], /border-radius:\s*var\(--r-pill\)/);
  assert.match(APP_CSS, /\.vm-effort-seg\s+button\s*\{[^}]*min-height:\s*36px[^}]*border-radius:\s*var\(--r-pill\)/);
  assert.match(APP_CSS, /\.vm-privacy-seg\s+button\s*\{[^}]*min-height:\s*36px[^}]*border-radius:\s*var\(--r-pill\)/);

  // P2-1: theme-color 暖奶油 + .bgfx 去除冷蓝/洋红光晕
  assert.match(INDEX_HTML, /<meta name="theme-color" content="#faf7f2"\s*\/>/);
  const bgfx = APP_CSS.match(/\.bgfx\s*\{([^}]*)\}/);
  assert.ok(bgfx);
  assert.equal(/rgba\(0,\s*113,\s*227|rgba\(255,\s*36,\s*66/.test(bgfx[1]), false, '.bgfx 不得叠加冷蓝/荧光洋红');
  assert.match(bgfx[1], /var\(--bg-glow-apricot\)/);
  assert.match(bgfx[1], /var\(--bg-glow-warm\)/);

  // P2-6: 按钮高度与圆角三档收口（12/18/999px，消除 22/27/34/44px 游离按钮规格）
  assert.match(APP_CSS, /--r-hero:\s*18px;/);
  assert.match(APP_CSS, /--r-card:\s*18px;/);
  assert.match(APP_CSS, /--r-inner:\s*12px;/);
  assert.match(APP_CSS, /--r-pill:\s*999px;/);
  assert.match(APP_CSS, /\.vm-model-trigger\s*\{[^}]*min-height:\s*42px/);
  assert.match(APP_CSS, /\.rcs-time-del\s*\{[^}]*height:\s*32px/);
});
