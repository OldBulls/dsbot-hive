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

test('W159 作品墙纯文字卡片封面区：单层淡斜纹 + fallback 无背景撑满容器 + 1px 底分界线', () => {
  const mediaMatch = APP_CSS.match(/\.poster-media\.is-text-card\s*\{([^}]*)\}/);
  assert.ok(mediaMatch, '应存在 .poster-media.is-text-card 规则');
  const mediaRule = mediaMatch[1];

  // 1. 父层统一 --card-soft 底色、仅留一层 repeating-linear-gradient 斜纹、带 border-bottom 分界线、交叉轴 stretch
  assert.match(mediaRule, /background-color:\s*var\(--card-soft\);/);
  assert.match(mediaRule, /background-image:\s*repeating-linear-gradient\([^;]+\);/);
  assert.equal(
    mediaRule.includes('linear-gradient(135deg, var(--surface-tint)'),
    false,
    '不得再叠加重复的 surface-tint 渐变层'
  );
  assert.match(mediaRule, /border-bottom:\s*1px solid var\(--line\);/);
  assert.match(mediaRule, /align-items:\s*stretch;/);

  // 2. 子层 .poster-fallback 取消独立背景并在 flex 容器中真正撑满（height: auto + align-self: stretch + flex）
  const fbMatch = APP_CSS.match(/\.poster-media\.is-text-card\s+\.poster-fallback\s*\{([^}]*)\}/);
  assert.ok(fbMatch, '应存在 .poster-media.is-text-card .poster-fallback 规则');
  const fbRule = fbMatch[1];

  assert.match(fbRule, /background:\s*none;/, 'fallback 不得再单独画背景');
  assert.match(fbRule, /height:\s*auto;/, '需覆盖 height: 100% 才能在 min-height flex 容器中生效 stretch');
  assert.match(fbRule, /align-self:\s*stretch;/, 'fallback 必须拉伸铺满父容器高度');
  assert.match(fbRule, /flex:\s*1(?:\s+1\s+auto)?;/);

  // 3. :root 外裸色值行数不得增加（当前基准 17 行）
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
