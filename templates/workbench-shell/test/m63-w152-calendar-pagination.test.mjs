import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { readAllFrontendJs, readAllFrontendCss, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();

function loadRenderPager() {
  const pagerSrc = fs.readFileSync(path.join(ROOT, 'public/components/pager.js'), 'utf8');
  const body = pagerSrc
    .replace(/^import\s[^\n]*$/gm, '')
    .replace(/^export\s+(async\s+function|function|const|let)\s/gm, '$1 ');
  assert.ok(body.includes('function renderPager('), 'renderPager 必须存在于 public/components/pager.js');
  function elMock(tag, props = {}, children = []) {
    const kids = Array.isArray(children) ? children.filter(Boolean) : children ? [children] : [];
    return { tag, props: props || {}, children: kids };
  }
  const ctx = vm.createContext({
    el: elMock,
    requestAnimationFrame: (fn) => fn(),
    document: { body: {}, querySelector: () => null },
    window: { scrollY: 0, scrollTo: () => {} },
    getComputedStyle: () => ({ overflowY: 'visible' }),
  });
  vm.runInContext(`${body}\nthis.renderPager = renderPager;`, ctx);
  return ctx.renderPager;
}

function findNodes(node, pred, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (pred(node)) out.push(node);
  for (const c of node.children || []) findNodes(c, pred, out);
  return out;
}

test('W152 发稿排期列表分页：按日期分组分页、复用 renderPager + totalLabel、切视图/筛选/月份自动归零', () => {
  // 1. renderPager 支持可选 totalLabel，不传默认「条」，传「天」显示「共 N 天」与「N 天/页」
  const renderPager = loadRenderPager();
  const pDefault = renderPager({ total: 27, page: 1, pageSize: 20 });
  const totDefault = findNodes(pDefault, (n) => n.props.class === 'ui-pager-total')[0];
  const optsDefault = findNodes(pDefault, (n) => n.tag === 'option').map((n) => n.props.text);
  assert.equal(totDefault.props.text, '共 27 条');
  assert.deepEqual(optsDefault, ['10 条/页', '20 条/页', '50 条/页']);

  const pDays = renderPager({
    total: 12,
    page: 1,
    pageSize: 10,
    pageSizeOptions: [5, 10, 20],
    totalLabel: '天',
    id: 'pager-calendar',
    scrollTarget: '#cal-list-anchor',
  });
  assert.ok(pDays, '12 天按 10 天/页应渲染分页条');
  const totDays = findNodes(pDays, (n) => n.props.class === 'ui-pager-total')[0];
  const numDays = findNodes(pDays, (n) => n.props.class === 'ui-pager-num')[0];
  const selDays = findNodes(pDays, (n) => n.tag === 'select')[0];
  const optsDays = findNodes(pDays, (n) => n.tag === 'option').map((n) => n.props.text);
  assert.equal(totDays.props.text, '共 12 天');
  assert.equal(numDays.props.text, '1 / 2');
  assert.equal(selDays.props['aria-label'], '每页天数');
  assert.deepEqual(optsDays, ['5 天/页', '10 天/页', '20 天/页']);
  assert.equal(renderPager({ total: 0, page: 1, pageSize: 10, totalLabel: '天' }), null, '0 天不渲染分页条');

  // 2. state.pagers.calendar 与 resetRoutePagers 接入
  assert.match(APP_JS, /calendar:\s*\{\s*page:\s*1,\s*pageSize:\s*10\s*\}/, 'state.pagers 必须包含 calendar: { page: 1, pageSize: 10 }');
  assert.match(APP_JS, /else if \((?:route|norm) === 'calendar'\) state\.pagers\.calendar\.page = 1;/, '路由切换至 calendar 必须重置页码为 1');

  // 3. renderCalendar 按 nonEmptyEntries 切片、越界夹取、#cal-list-anchor 锚点、复用 renderPager
  const calStart = APP_JS.indexOf('async function renderCalendar(root)');
  const calEnd = APP_JS.indexOf('async function renderInspirations(root)', calStart);
  assert.ok(calStart > 0 && calEnd > calStart);
  const calCode = APP_JS.slice(calStart, calEnd);

  assert.ok(calCode.includes("id: 'pager-calendar'"), '排期分页应使用 id pager-calendar');
  assert.ok(calCode.includes("scrollTarget: '#cal-list-anchor'"), '排期分页 scrollTarget 应指向 #cal-list-anchor');
  assert.ok(calCode.includes("{ class: 'cal-sections', id: 'cal-list-anchor' }"), '.cal-sections 必须带 #cal-list-anchor');
  assert.ok(calCode.includes("totalLabel: '天'"), '排期分页总数单位应为 天');
  assert.ok(calCode.includes('pageSizeOptions: [5, 10, 20]'), '排期每页选项应为 [5, 10, 20]');
  assert.ok(calCode.includes('if (calPg.page > calTotalPages) calPg.page = calTotalPages;'), '超出总页数必须自动夹到末页');
  assert.match(
    calCode,
    /state\.pagers\.calendar\.page = page;\s*\n\s*state\.pagers\.calendar\.pageSize = pageSize;\s*\n\s*renderRoute\(\{ scrollToList: scrollTarget \}\);/,
    '排期分页切换必须同步更新页码并携带 scrollTarget 重绘'
  );

  // 4. 切日/周/月视图、切日期范围、切单日聚焦、切状态筛选均归零到第 1 页
  assert.match(calCode, /state\.calendarView = val;\s*\n\s*state\.pagers\.calendar\.page = 1;/);
  assert.match(calCode, /state\.calendarStatusFilter = fk;\s*\n\s*state\.pagers\.calendar\.page = 1;/);
  assert.match(calCode, /state\.calendarRangeKey !== curRangeKey\)\s*\{\s*\n\s*state\.pagers\.calendar\.page = 1;/);

  // 5. 不新增任何私有分页样式，:root 外裸色值严格维持 17 行
  assert.equal(/#pager-calendar/.test(APP_CSS), false, '不得另写 #pager-calendar 私有样式，完全复用 .ui-pager');
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
