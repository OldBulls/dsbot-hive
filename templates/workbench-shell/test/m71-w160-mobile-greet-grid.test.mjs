import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readAllFrontendCss, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP_CSS = readAllFrontendCss();

function stripCssComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('W160 移动端总览页问候栏：标题与刷新同行两端对齐、副标题独占第二行、桌面端保持 flex', () => {
  // 1. 桌面端基础规则保持 display: flex 不变
  const baseMatch = APP_CSS.match(/^\.greet-head\s*\{([^}]*)\}/m);
  assert.ok(baseMatch, '应存在桌面端基础 .greet-head 规则');
  assert.match(baseMatch[1], /display:\s*flex;/, '桌面端 .greet-head 必须保持 flex');

  // 2. 移动端 @media (max-width: 679px) 块内切换为两行两列 grid
  const mobStart = APP_CSS.indexOf('@media (max-width: 679px)');
  assert.ok(mobStart > 0);
  const greetStart = APP_CSS.indexOf('/* Compact Greeting', mobStart);
  const heroStart = APP_CSS.indexOf('/* Hero:', greetStart);
  assert.ok(greetStart > mobStart && heroStart > greetStart);
  const mobGreet = APP_CSS.slice(greetStart, heroStart);

  assert.match(mobGreet, /\.greet-head\s*\{[^}]*display:\s*grid;/);
  assert.match(mobGreet, /grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto;/);
  assert.match(mobGreet, /grid-template-areas:\s*'title refresh'\s+'sub\s+sub';/);
  assert.match(mobGreet, /\.greet-head\s*>\s*div:first-child\s*\{[^}]*display:\s*contents;/);
  assert.match(mobGreet, /\.greet-title\s*\{[^}]*grid-area:\s*title;/);
  assert.match(mobGreet, /\.greet-sub\s*\{[^}]*grid-area:\s*sub;/);
  assert.match(mobGreet, /\.greet-head\s*>\s*\.flex-row\s*\{[^}]*grid-area:\s*refresh;[^}]*justify-self:\s*end;/);

  // 3. 非 admin 空操作列退化为单列满宽，长标题可断行不挤出刷新按钮
  assert.match(mobGreet, /\.greet-head\s*>\s*\.flex-row:empty\s*\{[^}]*display:\s*none;/);
  assert.match(mobGreet, /\.greet-head:has\(>\s*\.flex-row:empty\)\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);/);
  assert.match(mobGreet, /\.greet-title\s*\{[^}]*min-width:\s*0;/);

  // 3b. W186 手机端（≤679px）将问候与刷新合并至 54px App 顶栏，隐藏独立 .greet-head 避免重复
  const w186T1 = APP_CSS.slice(APP_CSS.indexOf('/* ============ T1 手机档'));
  assert.match(w186T1, /\.m-greet-wrap\s*\{[^}]*display:\s*flex;/);
  assert.match(w186T1, /\.m-top-actions\s*\{[^}]*display:\s*flex;/);
  assert.match(w186T1, /\.greet-head,[\s\S]*?display:\s*none;/);

  // 4. :root 外裸色值严格保持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
