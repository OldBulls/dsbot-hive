import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readAllFrontendJs, readAllFrontendCss, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP_CSS = readAllFrontendCss();
const APP_JS = readAllFrontendJs();
const LABELS = JSON.parse(fs.readFileSync(path.join(ROOT, 'rules/labels.default.json'), 'utf8'));

function stripCssComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '');
}

test('W231: 纯文字卡米色区内容顶对齐、底部收窄至 12px、温和 min-height 不撑高，排期平台名不变，裸色守恒', () => {
  const css = stripCssComments(APP_CSS);

  // 1. .poster-media.is-text-card .poster-fallback 核心样式
  const fbMatch = css.match(/\.poster-media\.is-text-card\s+\.poster-fallback\s*\{([^}]*)\}/);
  assert.ok(fbMatch, '应存在 .poster-media.is-text-card .poster-fallback 规则');
  const fbRule = fbMatch[1];
  assert.match(fbRule, /justify-content:\s*flex-start;/, '内容必须顶部对齐（justify-content: flex-start）');
  assert.match(fbRule, /padding:\s*14px 16px 12px;/, '底部内边距必须收窄至 12px（padding: 14px 16px 12px）');
  assert.match(fbRule, /min-height:\s*72px;/, '需提供温和的 min-height: 72px 防过矮且不反向撑高单行卡');

  // 2. 父容器 .poster-media.is-text-card 同步温和 min-height，不把卡片硬撑高
  const mediaMatch = css.match(/\.poster-media\.is-text-card\s*\{([^}]*)\}/);
  assert.ok(mediaMatch, '应存在 .poster-media.is-text-card 规则');
  assert.match(mediaMatch[1], /min-height:\s*72px;/);

  // 3. 移动端断点（@media (max-width: 679px)）中关于 .poster-media.is-text-card .poster-fallback 不得覆盖回 center/旧 padding
  const mobileMatches = [...css.matchAll(/\.poster-media\.is-text-card\s+\.poster-fallback\s*\{([^}]*)\}/g)];
  assert.ok(mobileMatches.length >= 1);
  for (const m of mobileMatches.slice(1)) {
    assert.equal(/justify-content:\s*center/.test(m[1]), false, '移动端断点不得覆盖回 justify-content: center');
    assert.equal(/\bpadding\s*:/.test(m[1]), false, '移动端断点不得覆盖回旧 padding');
  }

  // 4. 排期页平台名保持原样：「小红书图文」「知乎文章」不缩写
  assert.equal(LABELS.platforms.xhs_note, '小红书图文');
  assert.equal(LABELS.platforms.zhihu_article, '知乎文章');

  // 5. 红线：零 innerHTML、零内联 style、:root 外裸色值严格 17 行
  assert.equal(/\binnerHTML\b/.test(APP_JS), false);
  assert.equal(/\.style\./.test(APP_JS), false);

  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
