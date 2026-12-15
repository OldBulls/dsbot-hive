import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readAllFrontendJs, readAllFrontendCss, readFrontendFile, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const INDEX_HTML = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();

function stripCssComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('W150 「当前待关注事项」弹窗 #dlg-faults：PC 收窄排版 + 层级修正 + 行内 AI 处理中 + 手机端底部抽屉', () => {
  // 1. HTML 结构：取消 wb-dialog-wide、新增 .sheet-handle、标题右侧放 #dlg-faults-checked
  const dlgMatch = INDEX_HTML.match(/<dialog id="dlg-faults"[\s\S]*?<\/dialog>/);
  assert.ok(dlgMatch, 'index.html 必须包含 #dlg-faults');
  const dlgHtml = dlgMatch[0];
  assert.equal(dlgHtml.includes('wb-dialog-wide'), false, '#dlg-faults 不得再挂 wb-dialog-wide 680px 强制宽');
  assert.ok(dlgHtml.includes('class="sheet-handle"'), '#dlg-faults 必须具备 .sheet-handle 供手机端拖拽关闭');
  assert.ok(dlgHtml.includes('id="dlg-faults-checked"'), '#dlg-faults 标题行右侧必须有 #dlg-faults-checked 承接最近巡检时间');

  // 2. JS 行为：openFaultsDialog 切换 has-human、把最近巡检写入标题右侧、盾牌轻提示、行内 AI 处理中、按钮分主次、绑定拖拽关闭
  const apiJs = readFrontendFile('components/api.js');
  const fnStart = apiJs.indexOf('function openFaultsDialog()');
  const fnEnd = apiJs.indexOf('export async function refreshFaults(', fnStart);
  assert.ok(fnStart > 0 && fnEnd > fnStart);
  const fnCode = apiJs.slice(fnStart, fnEnd);

  assert.ok(fnCode.includes("dlg.classList.toggle('has-human', humanItems.length > 0)"));
  assert.ok(fnCode.includes("document.getElementById('dlg-faults-checked')"));
  assert.ok(fnCode.includes("makeSvgIcon('shield')"), '零卡点轻提示应带盾牌图标');
  assert.ok(fnCode.includes("class: 'att-auto-state', text: 'AI 处理中'"), '弹窗内 AI 处理中应复用行内 .att-auto-state');
  assert.equal(fnCode.includes("class: 'chip chip-muted', text: 'AI 处理中'"), false, '不得再使用实心胶囊渲染 AI 处理中');
  assert.ok(fnCode.includes("humanItems.length > 0 ? 'btn-coral' : 'btn-ink'"), '打开提醒中心按是否有真人卡点切换砖红/深墨实心主按钮');
  assert.ok(fnCode.includes('attachSheetDragToDismiss(dlg,'), '弹窗必须接入 .sheet-handle 拖拽关闭');
  assert.ok(fnCode.includes('closeDialogWithAnimation(dlg)'), '关闭路径必须走 closeDialogWithAnimation');

  // 3. 运维页待办段同步统一「AI 处理中」为行内副标
  const opsAutoStart = APP_JS.indexOf("el('div', { class: 'row-item att-auto-row' }");
  const opsAutoSlice = APP_JS.slice(opsAutoStart, opsAutoStart + 520);
  assert.ok(opsAutoSlice.includes("el('span', { class: 'att-auto-state', text: 'AI 处理中' })"));
  assert.equal(opsAutoSlice.includes('chip chip-muted att-auto-state'), false, '运维页 AI 处理中不得再保留胶囊 chip 类');

  // 4. CSS 契约：PC 520px / has-human 560px、层级 12px < 14px、行内无底 .att-auto-state、底栏对齐、手机端底部抽屉 68dvh + 安全区
  const w150Block = APP_CSS.slice(APP_CSS.indexOf('/* ============ W150:'));
  assert.ok(w150Block.length > 0, 'app.css 应包含 W150 专属段落');
  assert.match(w150Block, /#dlg-faults\s*\{[^}]*max-width:\s*520px;/);
  assert.match(w150Block, /#dlg-faults\.has-human\s*\{[^}]*max-width:\s*560px;/);
  assert.match(w150Block, /#dlg-faults\s+\.att-sec-label\s*\{[^}]*font-size:\s*12px;[^}]*font-weight:\s*600;/);
  assert.match(w150Block, /#dlg-faults\s+\.dlg-auto-title\s*\{[^}]*font-size:\s*14px;[^}]*font-weight:\s*600;/);
  assert.match(w150Block, /#dlg-faults\s+\.dlg-auto-item\s*\{[^}]*background:\s*var\(--card-soft\);/);
  assert.match(w150Block, /#dlg-faults\s+\.dlg-foot\s*\{[^}]*align-items:\s*center;[^}]*border-top:\s*1px solid var\(--line\);/);
  assert.match(APP_CSS, /\.att-auto-state\s*\{[^}]*font-size:\s*11\.5px;[^}]*color:\s*var\(--t3\);[^}]*background:\s*transparent;[^}]*border:\s*0;/);
  assert.match(
    w150Block,
    /@media \(max-width:\s*679px\)[\s\S]*?#dlg-faults[\s\S]*?border-radius:\s*var\(--r-card\)\s+var\(--r-card\)\s+0\s+0;[\s\S]*?env\(safe-area-inset-bottom\)[\s\S]*?#dlg-faults\s+\.dlg-head[\s\S]*?border-bottom:\s*1px solid var\(--line\);[\s\S]*?#dlg-faults\s+\.dlg-body[\s\S]*?max-height:\s*68dvh;/
  );

  // 5. :root 外裸色值严格维持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
