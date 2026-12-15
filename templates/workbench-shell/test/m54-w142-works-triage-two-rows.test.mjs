import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readAllFrontendJs, readAllFrontendCss, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();

function stripCssComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('W142 「内容与把关」问号移出胶囊行至头部右侧 + 移动端 3×2 两行收口 + 零新增裸色', () => {
  // 1. worksKpis 问号已从 tabsDef 移出并放入 headRight（works-head-actions）
  const headSlice = APP_JS.slice(
    APP_JS.indexOf('const worksHelpBtn ='),
    APP_JS.indexOf('// Triage tabs')
  );
  assert.ok(headSlice.includes("helpButton('worksKpis', '查看这几条计数的口径')"), 'worksKpis 问号必须挂在头部区域');
  assert.ok(headSlice.includes("worksHelpBtn.classList.add('works-help-btn')"), '问号应带独立 .works-help-btn 类');
  assert.ok(headSlice.includes('const headRight = [') && headSlice.includes('worksHelpBtn'), '问号应放入 headRight 容器');
  assert.ok(headSlice.includes("class: 'page-head works-page-head'"), '头部应带 works-page-head 钩子');

  const tabsSlice = APP_JS.slice(
    APP_JS.indexOf('// Triage tabs'),
    APP_JS.indexOf('const items = buckets[state.worksTab]')
  );
  assert.ok(tabsSlice.includes("class: 'triage-tabs works-triage-tabs'"), '筛选胶囊容器应带 works-triage-tabs 避免影响选题页');
  assert.equal(tabsSlice.includes("helpButton('worksKpis'"), false, '胶囊行内不得再塞 worksKpis 问号');
  for (const label of ['待修红灯', '待发', '定时中', '已上线', '复盘留档', '全部']) {
    assert.ok(tabsSlice.includes(`'${label}'`), `筛选胶囊必须保留原文案「${label}」`);
  }

  // 2. 移动端 ≤679px 3 列网格强制 3+3 两行 + 问号 36px 触控与标题同行
  assert.match(
    APP_CSS,
    /@media \(max-width:\s*679px\)[\s\S]*?\.triage-tabs\.works-triage-tabs\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\);/
  );
  assert.match(
    APP_CSS,
    /\.triage-tabs\.works-triage-tabs\s+\.triage-tab\s*\{[^}]*justify-content:\s*center;[^}]*padding:\s*0 10px;[^}]*font-size:\s*12px;[^}]*gap:\s*4px;[^}]*white-space:\s*nowrap;/
  );
  assert.match(
    APP_CSS,
    /@media \(max-width:\s*679px\)[\s\S]*?\.help-btn\.works-help-btn\s*\{[^}]*width:\s*36px;[^}]*height:\s*36px;/
  );

  // 3. :root 外裸色值严格维持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
