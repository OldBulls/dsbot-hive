import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { readAllFrontendJs, readAllFrontendCss, readFrontendFile, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();

function extractFunc(source, signature) {
  const start = source.indexOf(signature);
  assert.ok(start >= 0, `未找到函数 ${signature}`);
  const parenStart = source.indexOf('(', start);
  let pDepth = 0;
  let parenEnd = -1;
  for (let i = parenStart; i < source.length; i += 1) {
    if (source[i] === '(') pDepth += 1;
    else if (source[i] === ')') {
      pDepth -= 1;
      if (pDepth === 0) {
        parenEnd = i;
        break;
      }
    }
  }
  const braceStart = source.indexOf('{', parenEnd);
  let depth = 0;
  let inStr = null;
  let escape = false;
  for (let i = braceStart; i < source.length; i += 1) {
    const ch = source[i];
    if (inStr) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      inStr = ch;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`函数未闭合: ${signature}`);
}

function makeFakeNode(tag, attrs = {}, children = []) {
  const node = {
    tagName: String(tag || 'div').toUpperCase(),
    attrs: {},
    classes: new Set(),
    listeners: {},
    children: [],
    textContent: '',
    get className() {
      return [...this.classes].join(' ');
    },
    set className(v) {
      this.classes = new Set(String(v || '').split(/\s+/).filter(Boolean));
    },
    classList: {
      add(...cs) {
        for (const c of cs) if (c) node.classes.add(c);
      },
      remove(...cs) {
        for (const c of cs) node.classes.delete(c);
      },
      toggle(c, force) {
        if (force === undefined) {
          if (node.classes.has(c)) {
            node.classes.delete(c);
            return false;
          }
          node.classes.add(c);
          return true;
        }
        if (force) node.classes.add(c);
        else node.classes.delete(c);
        return Boolean(force);
      },
      contains(c) {
        return node.classes.has(c);
      },
    },
    setAttribute(k, v) {
      if (k === 'class') this.className = v;
      else this.attrs[k] = String(v);
    },
    getAttribute(k) {
      if (k === 'class') return this.className;
      return this.attrs[k] ?? null;
    },
    addEventListener(type, fn) {
      if (!this.listeners[type]) this.listeners[type] = [];
      this.listeners[type].push(fn);
    },
    click() {
      for (const fn of this.listeners.click || []) fn({ currentTarget: this, target: this });
    },
    appendChild(child) {
      if (child) this.children.push(child);
      return child;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children || []) {
          if (sel === '.m-topic-btn[data-topic-route]') {
            if (c.classes?.has('m-topic-btn') && c.attrs?.['data-topic-route']) out.push(c);
          }
          walk(c);
        }
      };
      walk(this);
      return out;
    },
  };
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = String(v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else node.setAttribute(k, v);
  }
  const arr = Array.isArray(children) ? children : children ? [children] : [];
  for (const ch of arr) {
    if (ch && typeof ch === 'object') node.appendChild(ch);
  }
  return node;
}

test('W229-1: TOP_TABS 合并为 5 屏不含 qa，DESKTOP_ROUTES 保留 6 路由含 qa（兼容 #/zhihu 别名）', () => {
  assert.match(
    APP_JS,
    /const TOP_TABS = \['overview', 'works', 'calendar', 'inspirations', 'ops'\];/,
    'TOP_TABS 必须只保留 5 个移动端 pager 屏'
  );
  assert.match(
    APP_JS,
    /const DESKTOP_ROUTES = \['overview', 'works', 'calendar', 'inspirations', 'qa', 'ops'\];/,
    'DESKTOP_ROUTES 必须完整保留 6 路由以保证桌面端零变化'
  );
  assert.match(APP_JS, /topicTab:\s*'inspirations'/, 'state 必须声明 topicTab 默认值为 inspirations');
  // 校验 routeAliases 自动把配置里的 qaDomain（如 zhihu）映射到 qa
  const platCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'rules/platforms.default.json'), 'utf8'));
  assert.equal(platCfg.schema.qaDomain, 'zhihu');
  assert.match(readFrontendFile('components/platforms.js'), /\[qaDomain\]:\s*'qa'/);
});

test('W229-2: makeMobileTopicSeg 页内切 tab 不调用 jumpPagerToIdx，原地更新 UI 并触发 renderPane', () => {
  const fnCode = extractFunc(APP_JS, 'function makeMobileTopicSeg(');
  assert.equal(fnCode.includes('jumpPagerToIdx'), false, 'makeMobileTopicSeg 严禁再调用 jumpPagerToIdx');

  const calls = {
    jumpPagerToIdx: 0,
    renderPane: [],
    syncMobileTabbar: [],
    resetRoutePagers: [],
    replaceState: [],
  };
  const ctx = {
    state: { topicTab: 'inspirations', lastTopicRoute: 'inspirations', activeRoute: 'inspirations' },
    pagerState: { active: true },
    location: { hash: '#/inspirations' },
    history: {
      replaceState(_s, _t, url) {
        calls.replaceState.push(url);
        ctx.location.hash = url;
      },
    },
    parseHash: () => ({ route: ctx.location.hash.replace(/^#\/?/, '') || 'overview' }),
    jumpPagerToIdx: () => {
      calls.jumpPagerToIdx += 1;
    },
    renderPane: (route, opts) => {
      calls.renderPane.push({ route, opts, topicTab: ctx.state.topicTab });
    },
    syncMobileTabbar: (route) => {
      calls.syncMobileTabbar.push(route);
    },
    resetRoutePagers: (route) => {
      calls.resetRoutePagers.push(route);
    },
    normalizeRouteAlias: (r) => (r === 'zhihu' ? 'qa' : r === 'system' ? 'ops' : r),
    getQaPageLabel: () => '知乎与线索',
    el: makeFakeNode,
  };

  vm.runInNewContext(`${fnCode}\nthis.makeMobileTopicSeg = makeMobileTopicSeg;`, ctx);

  // 1) 移动端：从选题弹药库切到问答与线索（qa）
  const wrap = ctx.makeMobileTopicSeg('inspirations');
  const btns = wrap.querySelectorAll('.m-topic-btn[data-topic-route]');
  assert.equal(btns.length, 2);
  const [btnInsp, btnQa] = btns;
  assert.equal(btnInsp.classList.contains('on'), true);
  assert.equal(btnInsp.getAttribute('aria-selected'), 'true');
  assert.equal(btnQa.classList.contains('on'), false);
  assert.equal(btnQa.getAttribute('aria-selected'), 'false');

  btnQa.click();
  assert.equal(ctx.state.topicTab, 'qa');
  assert.equal(ctx.state.lastTopicRoute, 'qa');
  assert.equal(calls.jumpPagerToIdx, 0, '点击顶部 tab 绝不能触发 jumpPagerToIdx');
  assert.equal(btnQa.classList.contains('on'), true, '点击后应立即切换问答 tab 高亮');
  assert.equal(btnQa.getAttribute('aria-selected'), 'true');
  assert.equal(btnInsp.classList.contains('on'), false);
  assert.equal(btnInsp.getAttribute('aria-selected'), 'false');
  assert.deepEqual(calls.syncMobileTabbar, ['inspirations'], '底栏仍停在选题槽');
  assert.equal(calls.renderPane.length, 1);
  assert.equal(calls.renderPane[0].route, 'inspirations');
  assert.equal(calls.renderPane[0].opts.preserveScroll, false);
  assert.equal(calls.renderPane[0].topicTab, 'qa');

  // 2) 重复点击当前激活 tab 应幂等不重渲
  btnQa.click();
  assert.equal(calls.renderPane.length, 1);

  // 3) 切回选题弹药库
  btnInsp.click();
  assert.equal(ctx.state.topicTab, 'inspirations');
  assert.equal(calls.jumpPagerToIdx, 0);
  assert.equal(btnInsp.classList.contains('on'), true);
  assert.equal(btnInsp.getAttribute('aria-selected'), 'true');
  assert.equal(calls.renderPane.length, 2);
  assert.equal(calls.renderPane[1].topicTab, 'inspirations');

  // 4) 非 pager 模式（桌面/平板）回退为 hash 跳转，不破坏桌面端
  ctx.pagerState.active = false;
  const wrapDesktop = ctx.makeMobileTopicSeg('inspirations');
  const [, btnQaDesk] = wrapDesktop.querySelectorAll('.m-topic-btn[data-topic-route]');
  btnQaDesk.click();
  assert.equal(ctx.location.hash, '#/qa');
});

test('W229-3: route-pager 通用 N 屏与 renderViewIntoFragment 按 topicTab 分流，shell 兼容 #/zhihu 别名与桌面端 6 路由', () => {
  const shellJs = readFrontendFile('shell.js');
  const pagerJs = readFrontendFile('components/route-pager.js');

  assert.match(
    shellJs,
    /if \(route === 'inspirations' && activeTopicTab === 'qa'\) \{\s*return VIEW_REGISTRY\.qa\.render\(frag/,
    'renderViewIntoFragment("inspirations") 必须按 activeTopicTab 分流到 VIEW_REGISTRY.qa / inspirations'
  );
  assert.match(
    pagerJs,
    /const activeTopicTab = route === 'inspirations' \? pagerHooks\.getTopicTab\(\) \|\| 'inspirations' : null;/,
    'route-pager renderPane 必须读取当前 topicTab 并传给 renderViewIntoFragment'
  );
  assert.match(
    pagerJs,
    /if \(Array\.isArray\(hooks\.routes\) && hooks\.routes\.length > 0\)/,
    'route-pager 必须通用支持任意 N 屏路由配置'
  );

  const routeFn = extractFunc(shellJs, 'async function renderActiveRoute(');
  assert.match(
    routeFn,
    /if \(mobilePager\) \{\s*if \(normalizedRaw === 'qa'\) \{\s*state\.topicTab = 'qa';/,
    '移动端访问 #/qa 或兼容别名 #/zhihu 必须落到 inspirations 并设置 state.topicTab = "qa"'
  );
  assert.match(
    routeFn,
    /route = DESKTOP_ROUTES\.includes\(normalizedRaw\) \? normalizedRaw : 'overview';/,
    '桌面端必须走 DESKTOP_ROUTES 保持独立 6 路由'
  );
  assert.match(shellJs, /qa:\s*\{\s*render:\s*\(container\) => renderQa\(container\)/, 'VIEW_REGISTRY 必须注册独立 qa 视图');

  // 底部 tabbar 点击始终指向 5 槽原值
  const tabbarStart = shellJs.indexOf("const mobileTabbar = document.getElementById('mobile-tabbar');");
  const tabbarEnd = shellJs.indexOf("document.getElementById('light-global')", tabbarStart);
  assert.ok(tabbarStart > 0 && tabbarEnd > tabbarStart);
  const tabbarBlock = shellJs.slice(tabbarStart, tabbarEnd);
  assert.equal(
    tabbarBlock.includes('state.lastTopicRoute'),
    false,
    '底部 TabBar 点击「选题」槽应始终跳到唯一的 inspirations pane'
  );
});

test('W229-4: 安全与样式红线（零 innerHTML、零内联 style、除 tokens.css 外裸色守恒 <= 17 行）', () => {
  assert.equal(/\binnerHTML\b/.test(APP_JS), false, '前端不得使用 innerHTML');
  assert.equal(/\.style\./.test(APP_JS), false, '前端不得使用内联 .style.');

  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17，实际为 ${bareCount}`);
});
