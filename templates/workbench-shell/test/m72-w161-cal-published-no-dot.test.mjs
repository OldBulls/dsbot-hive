import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readAllFrontendJs } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP_JS = readAllFrontendJs();

test('W161 发稿排期列表：已上线作品行不渲染 .cal-dot，选题中/红灯等其余状态仍保留圆点', () => {
  const fnStart = APP_JS.indexOf('const renderCalWorkRow = (w, dayDate, daysLeft) =>');
  const fnEnd = APP_JS.indexOf('// Top compact 7-column calendar grid', fnStart);
  assert.ok(fnStart > 0 && fnEnd > fnStart, '应能定位 renderCalWorkRow 函数体');
  const fnBody = APP_JS.slice(fnStart, fnEnd);

  // 1. 保留 isPub 定义（published / restricted）
  assert.match(fnBody, /const isPub = w\.status === 'published' \|\| w\.status === 'restricted';/);

  // 2. .cal-row-right 内必须按 isPub ? null : el('span', { class: `cal-dot ${dotTone}` ... }) 条件渲染
  const rightIdx = fnBody.indexOf("el('div', { class: 'cal-row-right' }");
  assert.ok(rightIdx > 0, '应存在 .cal-row-right 容器');
  const rightBlock = fnBody.slice(rightIdx);

  assert.match(
    rightBlock,
    /isPub\s*\?\s*null\s*:\s*el\('span',\s*\{\s*class:\s*`cal-dot \$\{dotTone\}`/,
    '已上线行必须跳过渲染 .cal-dot，其余状态照常渲染'
  );

  // 3. !isPub 分支内不再残留永远不成立的 isPub && 判断
  const dotSnippet = rightBlock.slice(0, rightBlock.indexOf('primaryPill'));
  assert.equal(dotSnippet.includes('isPub &&'), false, '非已上线分支内不得残留死分支 isPub &&');

  // 4. 选题中（idea → is-green）与红灯（compliance_level === red → is-red）的 dotTone 逻辑完整保留
  assert.match(fnBody, /w\.status === 'idea'\s*\?\s*'is-green'/);
  assert.match(fnBody, /w\.compliance_level === 'red'\s*\?\s*'is-red'/);
});
