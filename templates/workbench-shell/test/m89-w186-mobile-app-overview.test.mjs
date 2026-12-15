import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readAllFrontendJs, readAllFrontendCss, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const INDEX_HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();

function stripCssComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('W186: 移动端首页 App 化重构（T1/T2/T3 三档 + T4 预留 + 5 槽底栏 + 选题聚合 + PC 零改动 + 裸色守恒）', () => {
  // 1. HTML 结构：紧凑顶栏问候/操作 + 5 槽底栏 + 账号轻弹层
  assert.ok(INDEX_HTML.includes('id="m-greet-wrap"'), '顶栏必须包含移动端问候容器 #m-greet-wrap');
  assert.ok(INDEX_HTML.includes('id="m-greet-title"') && INDEX_HTML.includes('id="m-greet-date"'));
  assert.ok(INDEX_HTML.includes('id="m-btn-refresh"') && INDEX_HTML.includes('id="m-btn-account"'));
  assert.ok(INDEX_HTML.includes('id="mobile-tabbar"'), '必须包含底部固定 5 槽 TabBar');
  for (const [tab, label] of [
    ['overview', '作战台'],
    ['works', '作品'],
    ['calendar', '排期'],
    ['inspirations', '选题'],
    ['ops', '运维'],
  ]) {
    assert.match(
      INDEX_HTML,
      new RegExp(`data-tab="${tab}"[\\s\\S]{0,420}<span class="m-tab-lbl">${label}</span>`),
      `底部 TabBar 必须包含槽位 ${tab}（${label}）`
    );
  }
  assert.ok(INDEX_HTML.includes('id="dlg-account"') && INDEX_HTML.includes('id="dlg-account-logout"'));

  // 2. JS 契约：顶栏同步、5 槽底栏同步、选题双页聚合（保持 #/zhihu 直达）、焦点卡 2 枚芯片、待推进上限 2 条
  for (const fn of [
    'function syncMobileTopbarGreet(',
    'function syncMobileTabbar(',
    'function updateMobileTabBadges(',
    'function makeMobileTopicSeg(',
    'async function performOverviewRefresh(',
    'async function performLogout(',
    'function openAccountDialog(',
  ]) {
    assert.ok(APP_JS.includes(fn), `app.js 必须定义 ${fn}`);
  }
  assert.ok(APP_JS.includes("root.appendChild(makeMobileTopicSeg('inspirations'))"), '选题页必须挂移动端分段切换');
  assert.ok(APP_JS.includes("root.appendChild(makeMobileTopicSeg('qa'))"), '问答页必须挂移动端分段切换');
  assert.ok(APP_JS.includes("const activeTab = route === 'qa' ? 'inspirations' : route;"), '问答路由需映射亮起「选题」底栏槽位');
  assert.ok(APP_JS.includes('todoItems.slice(0, 2)'), '移动端待推进分组卡最多展示前 2 条');
  assert.ok(APP_JS.includes("class: 'm-pulse-card'"), '总览页必须渲染今日脉冲卡 .m-pulse-card');
  assert.ok(APP_JS.includes("class: 'm-t2-split'"), '总览页必须包裹 T2 双列容器 .m-t2-split');
  assert.ok(APP_JS.includes("class: 'm-sched-sec'"), '总览页必须渲染近期 4 日排期 .m-sched-sec');

  // 3. CSS 断点治理：全站不再残留散落的独立 @media (max-width: 767px) 冲突块
  const cleanCss = stripCssComments(APP_CSS);
  assert.equal(
    /@media\s*\(\s*max-width:\s*767px\s*\)\s*\{/.test(cleanCss),
    false,
    '散落的 @media (max-width: 767px) 手机规则必须全部收束至 679px，不得与 680–767 冲突'
  );

  // 4. PC 端硬隔离：新增移动/方屏元素默认 display: none
  const w186Css = APP_CSS.slice(APP_CSS.indexOf('W186: 移动端首页 App 化重构'));
  assert.ok(w186Css.length > 0, 'app.css 必须包含 W186 专属样式段');
  assert.match(
    w186Css,
    /\.m-greet-wrap,[\s\S]*?\.m-tabbar,[\s\S]*?\.m-pulse-card,[\s\S]*?\.m-t2-split,[\s\S]*?\.m-sched-sec,[\s\S]*?\.lamp-txt-short\s*\{\s*display:\s*none;\s*\}/
  );

  // 5. T1 手机档（≤679px）：54px 顶栏、隐藏 #main-nav-wrap、底栏固定 48px 槽位、深墨药丸激活、砖红角标、滚屏净空 86px
  const t1Start = w186Css.indexOf('/* ============ T1 手机档');
  const t2Start = w186Css.indexOf('/* ============ T2 折叠方屏档');
  const t3Start = w186Css.indexOf('/* ============ T3 平板竖屏档');
  const t4Start = w186Css.indexOf('T4 预留位');
  assert.ok(t1Start > 0 && t2Start > t1Start && t3Start > t2Start && t4Start > t3Start);

  const t1Css = w186Css.slice(t1Start, t2Start);
  assert.match(t1Css, /@media \(max-width:\s*679px\)/);
  assert.match(t1Css, /height:\s*54px;/);
  assert.match(t1Css, /#main-nav-wrap,[\s\S]*?display:\s*none;/);
  assert.match(t1Css, /\.pager-pane\s*\{[^}]*padding:[^;]*calc\(env\(safe-area-inset-bottom\)\s*\+\s*86px\)/);
  assert.match(t1Css, /\.m-tabbar:not\(\.hidden\)\s*\{[^}]*position:\s*fixed;[^}]*grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*1fr\)\);/);
  assert.match(t1Css, /\.m-tab-item\s*\{[^}]*height:\s*48px;/);
  assert.match(t1Css, /\.m-tab-item\.on\s+\.m-tab-ico\s*\{[^}]*background:\s*var\(--t1\);[^}]*color:\s*var\(--(?:on-fill|on-t1)\);/);
  assert.match(t1Css, /\.m-tab-badge\s*\{[^}]*background:\s*var\(--cta\);/);

  // 焦点卡单行横滑 36px 胶囊与 42px 主按钮
  assert.match(w186Css, /\.m-focus-tabs\s*\{[^}]*flex-wrap:\s*nowrap;[^}]*overflow-x:\s*auto;/);
  assert.match(w186Css, /\.m-ftab\s*\{[^}]*height:\s*36px;/);
  assert.match(w186Css, /\.m-btn-primary-cta\s*\{[^}]*height:\s*42px;[^}]*background:\s*var\(--cta\);/);

  // 6. T2 折叠方屏档（680–767px）：双列网格、不启用底栏
  const t2Css = w186Css.slice(t2Start, t3Start);
  assert.match(t2Css, /@media \(min-width:\s*680px\) and \(max-width:\s*767px\)/);
  assert.match(t2Css, /\.m-t2-split\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*minmax\(0,\s*1\.15fr\)\s+minmax\(0,\s*1fr\);/);
  assert.equal(/\.m-tabbar/.test(t2Css), false, 'T2 折叠方屏档不得启用底部 TabBar');

  // 7. T3 平板竖屏档（768–1023px）：严格止于 1023px 不波及 1024 鼠标端，W189 升级至左 160px + padding-left 防 tagz 贴边
  const t3Css = w186Css.slice(t3Start, t4Start);
  assert.match(t3Css, /@media \(min-width:\s*768px\) and \(max-width:\s*1023px\)/);
  assert.match(t3Css, /grid-template-columns:\s*160px minmax\(0,\s*1fr\);/);
  assert.match(t3Css, /padding:\s*16px 20px 16px 28px;/);
  assert.match(t3Css, /\.cv-placeholder\s*\{[^}]*width:\s*160px;[^}]*height:\s*212px;/);

  // 8. T4 二期预留注释位
  const t4Note = w186Css.slice(t4Start);
  assert.ok(t4Note.includes('1024px–1279px') && t4Note.includes('pointer: coarse'), '必须保留 T4 二期预留注释');

  // 9. :root 外裸色值严格维持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
