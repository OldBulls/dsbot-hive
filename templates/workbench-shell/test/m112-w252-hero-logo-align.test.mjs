import test from 'node:test';
import assert from 'node:assert/strict';

import { readFrontendFile } from './helpers/frontend-sources.mjs';

const OVERVIEW_CSS = readFrontendFile('styles/overview.css');
const MOBILE_CSS = readFrontendFile('mobile.css');

test('W252-1: 桌面 Hero 平台 logo 下移 3px，与标题首行文字视觉中线对齐', () => {
  const rule = OVERVIEW_CSS.match(/^\.px-hero-head\s*>\s*\.lg\s*\{([^}]*)\}/m);
  assert.ok(rule, '应存在 .px-hero-head > .lg 规则');
  assert.match(rule[1], /margin-top:\s*3px;/, 'logo 需下移 3px，避免视觉中心比首行标题高约 3px');
});

test('W252-2: 该微调只作用于桌面，移动端 Hero 的 logo 仍按原样隐藏', () => {
  assert.match(
    MOBILE_CSS,
    /\.px-hero-head\s*>\s*\.lg\.md\s*\{[^}]*display:\s*none;/,
    '移动端 .px-hero-head > .lg.md 应保持 display:none，不受桌面 3px 下移影响'
  );
});
