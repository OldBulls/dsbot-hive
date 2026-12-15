import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { PLATFORM_LABELS, registerDynamicLabels } from '../public/components/i18n.js';
import { loadLabels } from '../src/lib/rules-loader.mjs';

import { readAllFrontendJs, readAllFrontendCss, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';
registerDynamicLabels(loadLabels());

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();
const INDEX_HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');

function stripCssComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('W173 总览页 + 顶栏 6 条视觉细节收口契约', () => {
  const css = stripCssComments(APP_CSS);

  // 1. 顶栏状态灯去双层脏边 (.light-btn border: 0) + #light-role 去掉 .ok 绿点
  const lightBtn = css.match(/(?:^|\n)\.light-btn\s*\{([^}]*)\}/);
  assert.ok(lightBtn, '应存在 .light-btn 规则');
  assert.match(lightBtn[1], /border:\s*0;/, '.light-btn 必须 border: 0 消除与 inset 细边的双层脏边');
  assert.ok(
    INDEX_HTML.includes('<span id="light-role" class="light">管理员</span>'),
    'index.html 中 #light-role 不应挂 .ok 绿点'
  );
  assert.match(
    APP_JS,
    /lightRole\.className = state\.role === 'admin' \? 'light' : 'light warn';/,
    'admin 角色胶囊应使用中性 .light（var(--t3) 灰点），不再与健康指示灯共用绿点'
  );

  // 2. 六平台表现卡彩雾 opacity 0.09 -> 0.025
  const pcAfter = css.match(/(?:^|\n)\.pc::after\s*\{([^}]*)\}/);
  assert.ok(pcAfter, '应存在 .pc::after 规则');
  assert.match(pcAfter[1], /opacity:\s*0\.025;/, '.pc::after 彩雾透明度应压至 0.025');

  // 3. Hero 右栏次要链接去掉 margin-left: auto，紧跟主按钮右侧 16px
  const secLink = css.match(/(?:^|\n)\.px-hero-actions\s+\.px-hero-secondary-link\s*\{([^}]*)\}/);
  assert.ok(secLink, '应存在 .px-hero-actions .px-hero-secondary-link 规则');
  assert.equal(secLink[1].includes('margin-left: auto'), false, '次要链接不得再用 margin-left: auto 甩到最右');
  const heroActions = css.match(/(?:^|\n)\.px-hero-actions\s*\{([^}]*)\}/);
  assert.ok(heroActions && /gap:\s*16px;/.test(heroActions[1]), '.px-hero-actions 间距应为 16px');

  // 4. Hero 切换胶囊同平台多条时附加 MM-DD 区分后缀，唯一平台保持原样
  const tabFnStart = APP_JS.indexOf('const formatHeroTabLabels = (pool) => {');
  const tabFnEnd = APP_JS.indexOf('const heroTabLabels =');
  assert.ok(tabFnStart > 0 && tabFnEnd > tabFnStart, '应存在 formatHeroTabLabels 区分逻辑');
  const labelOf = (map, key, fallback = '') => (key && map && map[key]) || fallback;
  const ctx = vm.createContext({ PLATFORM_LABELS, labelOf });
  vm.runInContext(`${APP_JS.slice(tabFnStart, tabFnEnd)}\nthis.formatHeroTabLabels = formatHeroTabLabels;`, ctx);
  assert.deepEqual(
    ctx.formatHeroTabLabels([
      { platform: 'douyin', plan_date: '2026-12-12' },
      { platform: 'bilibili', plan_date: '2026-12-12' },
      { platform: 'douyin', plan_date: '2026-12-13' },
      { platform: 'channels', plan_date: '2026-12-13' },
    ]),
    ['抖音 · 12-12', 'B站', '抖音 · 12-13', '视频号'],
    '重复平台应附 MM-DD 区分后缀，唯一平台保持原样'
  );
  assert.deepEqual(
    ctx.formatHeroTabLabels([
      { platform: 'douyin', plan_date: '2026-12-13' },
      { platform: 'douyin', plan_date: '2026-12-13' },
    ]),
    ['抖音 · 12-13 #1', '抖音 · 12-13 #2'],
    '同平台同日期仍需可区分'
  );

  // 5. 680–1220 顶栏导航 .nav 收紧为 fit-content，移动端 ≤679px 不受影响
  assert.match(
    css,
    /@media\s*\(min-width:\s*680px\)\s+and\s+\(max-width:\s*1220px\)\s*\{[\s\S]*?\.nav\s*\{[^}]*width:\s*fit-content;[^}]*max-width:\s*100%;/,
    '680–1220 区间 .nav 必须 width: fit-content; max-width: 100%'
  );

  // 6. 零阻塞横幅按钮改为「去选题弹药库补稿 →」跳 #/inspirations，下方排期标题行保留「查看完整排期 →」
  assert.ok(
    APP_JS.includes("href: '#/inspirations', text: '去选题弹药库补稿 →'"),
    '零阻塞横幅按钮应改为「去选题弹药库补稿 →」并指向 #/inspirations'
  );
  assert.ok(
    APP_JS.includes("class: 'px-sec-more', href: '#/calendar', text: '查看完整排期 →'"),
    '近期排期节奏标题行必须保留「查看完整排期 →」指向 #/calendar'
  );

  // 7. :root 外裸色值严格维持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
