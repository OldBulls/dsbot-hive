import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { readAllFrontendJs, readAllFrontendCss } from './helpers/frontend-sources.mjs';
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();

function loadRenderPager() {
  const pagerSrc = fs.readFileSync(path.join(REPO_ROOT, 'public/components/pager.js'), 'utf8');
  const body = pagerSrc
    .replace(/^import\s[^\n]*$/gm, '')
    .replace(/^export\s+(async\s+function|function|const|let)\s/gm, '$1 ');
  assert.ok(body.includes('function renderPager('), 'renderPager component must exist in public/components/pager.js');

  function elMock(tag, props = {}, children = []) {
    const kids = Array.isArray(children) ? children.filter(Boolean) : children ? [children] : [];
    return { tag, props: props || {}, children: kids };
  }
  const scrolled = [];
  const ctx = vm.createContext({
    el: elMock,
    requestAnimationFrame: (fn) => fn(),
    document: {
      body: {},
      querySelector: (sel) => ({
        sel,
        parentElement: null,
        getBoundingClientRect: () => ({ top: 0, left: 0, width: 0, height: 0 }),
        scrollIntoView: (opts) => scrolled.push({ sel, opts }),
      }),
    },
    window: { scrollY: 0, scrollTo: (arg) => scrolled.push({ scrollTo: arg }) },
    getComputedStyle: () => ({ overflowY: 'visible' }),
  });
  vm.runInContext(`${body}\nthis.renderPager = renderPager;`, ctx);
  return { renderPager: ctx.renderPager, scrolled };
}

function findNodes(node, pred, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (pred(node)) out.push(node);
  for (const c of node.children || []) findNodes(c, pred, out);
  return out;
}

test('W100: renderPager hides single-page lists, disables boundary buttons, formats X / Y, and scrolls to top', () => {
  const { renderPager, scrolled } = loadRenderPager();

  // 0 条或只有 1 页不渲染
  assert.equal(renderPager({ total: 0, page: 1, pageSize: 10 }), null);
  assert.equal(renderPager({ total: 10, page: 1, pageSize: 10 }), null);
  assert.equal(renderPager({ total: 20, page: 1, pageSize: 20 }), null);

  // 80 条 10/页 → 首页禁用上一页，下一页可用，页码 1 / 8，点击下一页回顶
  const events = [];
  const p1 = renderPager({
    total: 80,
    page: 1,
    pageSize: 10,
    scrollTarget: '#insp-list-anchor',
    onChange: (ev) => events.push(ev),
  });
  assert.ok(p1, 'multi-page list must render pager');
  const btns1 = findNodes(p1, (n) => n.tag === 'button');
  const num1 = findNodes(p1, (n) => n.props.class === 'ui-pager-num')[0];
  const tot1 = findNodes(p1, (n) => n.props.class === 'ui-pager-total')[0];
  assert.equal(tot1.props.text, '共 80 条');
  assert.equal(num1.props.text, '1 / 8');
  assert.equal(btns1[0].props.disabled, true, 'page 1 must disable 上一页');
  assert.equal(btns1[1].props.disabled, false, 'page 1 must enable 下一页');

  btns1[1].props.onClick();
  // 首次点击必须立刻给出新页码（不再等第二次点击）
  assert.deepEqual({ ...events[0] }, { page: 2, pageSize: 10, scrollTarget: '#insp-list-anchor' });
  // 组件本身不再抢滚旧 DOM：滚动交给调用方在渲染完成后执行
  assert.equal(scrolled.length, 0, 'renderPager must not scroll before the new DOM exists');

  // 切换每页条数自动回第 1 页
  const sel = findNodes(p1, (n) => n.tag === 'select')[0];
  assert.ok(sel, 'pageSizeOptions selector must be rendered');
  sel.props.onChange({ target: { value: '20' } });
  assert.deepEqual({ ...events[1] }, { page: 1, pageSize: 20, scrollTarget: '#insp-list-anchor' });

  // 末页禁用下一页
  const pLast = renderPager({ total: 80, page: 8, pageSize: 10 });
  const btnsLast = findNodes(pLast, (n) => n.tag === 'button');
  assert.equal(btnsLast[0].props.disabled, false, 'last page enables 上一页');
  assert.equal(btnsLast[1].props.disabled, true, 'last page disables 下一页');

  // 非精确总数绝不伪造总页数
  const pApprox = renderPager({ total: 500, page: 2, pageSize: 10, totalExact: false, hasMore: true });
  const totApprox = findNodes(pApprox, (n) => n.props.class === 'ui-pager-total')[0];
  const numApprox = findNodes(pApprox, (n) => n.props.class === 'ui-pager-num')[0];
  assert.equal(totApprox.props.text, '已加载 500+ 条');
  assert.equal(numApprox.props.text, '第 2 页');
});

test('W100: all target pages wire renderPager, reset page on filter/route change, and keep works mode switch intact', () => {
  // 全站唯一分页实现，已移除旧手工 ops-pager
  assert.equal(APP_JS.includes("class: 'ops-pager'"), false, 'legacy hand-written ops-pager must be replaced by renderPager');

  // 关键页面均已接入 renderPager
  for (const id of [
    'pager-inspirations',
    'pager-works',
    'pager-qa-questions',
    'pager-qa-leads',
    'pager-alerts',
    'pager-resolved-24h',
    'pager-jobs',
    'pager-ops-actions',
  ]) {
    assert.ok(APP_JS.includes(`'${id}'`), `renderPager instance #${id} must be wired`);
  }

  // 筛选变化自动回第 1 页
  assert.match(APP_JS, /state\.inspSource\s*=\s*k;\s*\n\s*state\.pagers\.inspirations\.page\s*=\s*1;/);
  assert.match(APP_JS, /state\.worksTab\s*=\s*k;\s*\n\s*state\.pagers\.works\.page\s*=\s*1;/);
  assert.match(APP_JS, /state\.qaPool\s*=\s*'main';\s*\n\s*state\.pagers\.qaQuestions\.page\s*=\s*1;/);

  // 切路由回第 1 页
  assert.ok(APP_JS.includes('resetRoutePagers(route)'), 'route change must reset route pagers to page 1');

  // 移动端 .ui-pager 按钮 ≥ 36px 且单行不换行
  assert.match(APP_CSS, /\.ui-pager-btn\s*\{[^}]*min-height\s*:\s*36px\s*;/);
  assert.match(APP_CSS, /\.ui-pager\s*\{[^}]*flex-wrap\s*:\s*nowrap\s*;/);
});

test('W102: pager switches on the first click and scrolls to the list anchor only after the new DOM renders', () => {
  // 每个路由级分页都：先同步改页码，再带着锚点重新渲染（不再 preserveScroll 把位置还原）
  for (const key of ['works', 'inspirations', 'qaQuestions', 'qaLeads']) {
    const re = new RegExp(
      `state\\.pagers\\.${key}\\.page = page;\\s*\\n\\s*state\\.pagers\\.${key}\\.pageSize = pageSize;\\s*\\n\\s*renderRoute\\(\\{ scrollToList: scrollTarget \\}\\);`
    );
    assert.match(APP_JS, re, `${key} pager must set page immediately then re-render with the list anchor`);
  }
  assert.equal(
    /onChange: \(\{ page, pageSize \}\) =>/.test(APP_JS),
    false,
    'no pager handler may ignore the scroll target'
  );

  // 渲染完成之后才定位：desktop 在 replaceChildren 之后，mobile 在 pane 内容替换之后
  assert.match(
    APP_JS,
    /root\.replaceChildren\(frag\);\s*\n\s*if \(scrollToList\) \{\s*\n\s*scrollAnchorIntoView\(scrollToList\);/,
    'desktop must scroll to the anchor right after the new fragment lands'
  );
  assert.match(
    APP_JS,
    /entry\.inner\.replaceChildren\(frag\);[\s\S]{0,220}scrollAnchorIntoView\(scrollToList\);/,
    'mobile pane must scroll to the anchor after replacing pane content'
  );
  assert.match(APP_JS, /function scrollAnchorIntoView\(target\)\s*\{/, 'scrollAnchorIntoView must exist');
  assert.match(APP_JS, /const offset = stickyHeadOffset\(\);/, 'anchor scrolling must account for the sticky header height');

  // 分页后的滚动不再写进 renderPager 的 emit 里
  const pagerFn = APP_JS.match(/function renderPager\([\s\S]*?\n\}/);
  assert.ok(pagerFn, 'renderPager must exist');
  assert.equal(/scrollToListTop\(scrollTarget\)/.test(pagerFn[0]), false, 'renderPager must not scroll the pre-render DOM');
});
