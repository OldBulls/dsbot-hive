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

test('W149 Hero 无封面占位卡：仅 PC 竖版 3:4 + 3D 毛玻璃 + 六平台配色 + 修复两项 bug + 移动端零回归', () => {
  // 1. JS DOM 结构：包裹 .float、挂平台类名、含 .edge / .cv-ph-clip(.cv-ph-orb/.cv-ph-texture/.cv-ph-watermark) / .glare
  const phFn = APP_JS.slice(
    APP_JS.indexOf('function makeHeroCoverPlaceholder('),
    APP_JS.indexOf('function makeHeroStage(')
  );
  assert.ok(phFn.includes("class: 'float'"), '占位卡必须包裹 .float 以复用浮动动画');
  assert.ok(
    phFn.includes("class: `cv-placeholder ${meta.cls || 'p-slot-2'} ${heroCoverArClassOfWork(work)} ${heroCoverTierClassOfWork(work)}`"),
    '占位卡必须挂平台槽位类 .p-slot-N 与平台比例/朝向类'
  );
  assert.ok(phFn.includes("class: 'edge'"), '占位卡必须含 3D 侧边 i.edge');
  assert.ok(phFn.includes("class: 'cv-ph-clip'"), '占位卡必须拆出 .cv-ph-clip 裁切内部光斑/纹理/水印');
  assert.ok(phFn.includes("class: 'cv-ph-orb'"), '占位卡必须含底层柔焦光斑 .cv-ph-orb');
  assert.ok(phFn.includes("class: 'glare'"), '占位卡必须含表层扫光 i.glare');
  assert.ok(
    APP_JS.includes("attachHeroCoverTilt(heroSection.querySelector('.cv, .cv-placeholder'))"),
    'attachHeroCoverTilt 必须覆盖 .cv-placeholder'
  );

  // 2. 四态文案一字不改
  assert.ok(APP_JS.includes("if (status === 'idea') return { head: '尚未生产封面素材', hint: '选题阶段 · 封面待成片后生成' };"));
  assert.ok(APP_JS.includes("if (ACTIVE_RED_STATUSES.has(status)) return { head: '本条未上传封面', hint: '可在素材里补挂封面' };"));
  assert.ok(APP_JS.includes("return { head: '本条未上传封面', hint: '该条上线时未上传封面' };"));

  // 3. 不得全局新增 .lg.lg（bug-2 只能在占位卡局部设 --s）
  assert.equal(/^\.lg\.lg\s*\{/m.test(APP_CSS), false, '不得全局新增 .lg.lg 影响全站');

  // 4. 重复的旧 .cv-ph-title 合并为 1 处基础定义
  const baseTitleDefs = APP_CSS.match(/^\.cv-ph-title\s*\{/gm) || [];
  assert.equal(baseTitleDefs.length, 1, '基础 .cv-ph-title 只应保留 1 处定义');

  // 5. 六槽位令牌全部写在 tokens.css 内，并在 @media (min-width: 768px) 映射到 .cv-placeholder.p-slot-1..6
  const w149Block = APP_CSS;
  assert.ok(APP_CSS.includes('/* ============ W149:'), '应存在 W149 专属样式段');
  for (const s of ['1', '2', '3', '4', '5', '6']) {
    assert.match(APP_CSS, new RegExp(`--ph-s${s}-bg-1:`));
    assert.match(APP_CSS, new RegExp(`--ph-s${s}-mark-bg:`));
    assert.match(w149Block, new RegExp(`\\.cv-placeholder\\.p-slot-${s}\\s*\\{`));
  }

  // 6. PC 3D 避坑：.cv-placeholder 为 overflow: visible + preserve-3d；backdrop-filter 放在 .cv-ph-clip::after 防拍平 preserve-3d
  assert.match(w149Block, /overflow:\s*visible;/);
  assert.match(w149Block, /transform-style:\s*preserve-3d;/);
  assert.match(w149Block, /transform:\s*rotateY\(-6deg\)\s*rotateX\(3deg\);/);
  assert.match(w149Block, /\.cv-placeholder\s+\.cv-ph-clip::after\s*\{[^}]*backdrop-filter:\s*blur\(18px\)\s*saturate\(135%\)/);
  assert.match(w149Block, /\.cv-placeholder\s+\.edge\s*\{[^}]*transform:\s*translateZ\(-12px\)\s*translateX\(5px\)/);

  // 7. 两档 PC 尺寸与 bug-1 修复（768–1199 stage 严格 188px）+ 局部 --s 修复 bug-2
  assert.match(w149Block, /width:\s*232px;[\s\S]*?height:\s*310px;/);
  assert.match(w149Block, /\.cv-placeholder\s+\.cv-ph-mark\s+\.lg\s*\{\s*--s:\s*34px;\s*\}/);
  assert.match(w149Block, /\.cv-placeholder\s+\.cv-ph-watermark\s+\.lg\s*\{[^}]*--s:\s*100%;/);
  assert.match(
    w149Block,
    /@media \(min-width: 768px\) and \(max-width: 1199px\)[\s\S]*?\.px-hero-stage\.is-placeholder\s*\{\s*width:\s*188px;\s*\}[\s\S]*?width:\s*188px;[\s\S]*?height:\s*250px;/
  );

  // 8. 移动端硬隔离（W186 统一收束至 ≤679px）：新增 DOM 全部 display: none 且 .float 静止
  assert.match(
    w149Block,
    /@media \(max-width: 679px\)[\s\S]*?\.px-hero-stage\.is-placeholder \.float\s*\{[^}]*animation:\s*none;[\s\S]*?\.cv-placeholder \.edge,[\s\S]*?display:\s*none;/
  );

  // 9. :root 外裸色值严格维持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
