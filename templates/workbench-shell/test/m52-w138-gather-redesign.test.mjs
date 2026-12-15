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

test('W138 采集分段重构：桌面双栏/Bento、手机横滑与受控折叠、语义配色、触控达标、零新增裸色', () => {
  // 1. 块 1：双栏包裹层 + 暖砖红图标 + #media-recent-list 保留挂载
  const mediaFn = APP_JS.slice(
    APP_JS.indexOf('function buildMediaIngestCard('),
    APP_JS.indexOf('function buildAttentionCenterCard(')
  );
  assert.ok(mediaFn.includes("makeIconTile('bolt', 'coral', 'sm')"), '块 1 图标应改为暖砖红 coral');
  assert.ok(mediaFn.includes("class: 'media-ingest-split'"), '块 1 应包含 .media-ingest-split 双栏包裹层');
  assert.ok(mediaFn.includes("id: 'media-recent-list'"), '#media-recent-list 轮询节点必须保留');

  // 2. 块 2：.ops-sync-grid、异常卡 .is-alert、等宽双列按钮 + 精简文案挂 title、正常态省去冗余通道状态
  const gatherFn = APP_JS.slice(
    APP_JS.indexOf('const buildGatherNodes = () =>'),
    APP_JS.indexOf('const buildEngineNodes = () =>')
  );
  assert.ok(gatherFn.includes("class: 'ops-grid-3 ops-sync-grid'"), '块 2 应挂独立 .ops-sync-grid 避免影响引擎段');
  assert.ok(gatherFn.includes("card.classList.add('is-alert')"), '异常平台卡应标记 .is-alert 以便手机端置首');
  assert.ok(gatherFn.includes("class: 'ops-sync-actions'"), '块 2 底部按钮应改用 .ops-sync-actions 双列等宽网格');
  assert.ok(gatherFn.includes("text: p.login_session ?"), '保留继续扫码分支');
  assert.ok(gatherFn.includes("'复用登录'") && gatherFn.includes("title: p.login_session ? '' : '复用 ego-lite 浏览器登录态'"));
  assert.ok(gatherFn.includes("'安全试跑'") && gatherFn.includes("title: cooldownMin > 0 ? '' : '试跑一次（只看不入库）'"));
  assert.ok(gatherFn.includes("if (lampCls !== 'lamp-green')"), '正常态省略冗余第 4 行通道状态');

  // 3. 块 3：slate 图标、受控折叠 state.gatherFolds（非 <details>）、告警外置、跨段锚点自动展开 + inline: center
  assert.ok(APP_JS.includes('gatherFolds: { vmRules: false, vmSpot: false }'), '折叠状态必须持久化到 state.gatherFolds');
  const videoFn = APP_JS.slice(
    APP_JS.indexOf('function buildVideoModeCard('),
    APP_JS.indexOf('function buildMediaIngestCard(')
  );
  assert.ok(videoFn.includes("makeIconTile('video', 'slate')"), '块 3 图标应改为中性暖灰 slate');
  assert.ok(videoFn.includes("class: 'vm-fold-trigger'"), '块 3 手机折叠应使用受控按钮 .vm-fold-trigger');
  assert.ok(videoFn.includes("makeVmFold('vmRules', '深看模型与触发规则'"), '应存在「深看模型与触发规则」折叠组');
  assert.ok(videoFn.includes("makeVmFold('vmSpot', '点名某条视频深看'"), '应存在「点名某条视频深看」折叠组');
  assert.ok(videoFn.includes("class: 'vm-privacy-seg-wrap'"), '私密库策略应包裹 .vm-privacy-seg-wrap 渐隐遮罩层');
  assert.ok(videoFn.includes("class: 'vm-cap-presets'"), '每日上限 4 预设按钮应包裹在 .vm-cap-presets 内');
  assert.ok(APP_JS.includes("scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })"), '跨段锚点需带 inline: center 让横滑卡片滑入视野');

  // 4. 4 处配色修正全部走语义令牌
  assert.match(APP_CSS, /\.light\.lamp-green\s*\{[^}]*background:\s*var\(--good-bg\)[^}]*color:\s*var\(--good\)[^}]*box-shadow:\s*inset 0 0 0 1px var\(--good-bd\)/);
  assert.match(APP_CSS, /\.light\.lamp-orange\s*\{[^}]*background:\s*var\(--warn-bg\)[^}]*color:\s*var\(--warn\)[^}]*box-shadow:\s*inset 0 0 0 1px var\(--warn-bd\)/);
  assert.match(APP_CSS, /\.vm-controls\s*\{[^}]*background:\s*var\(--card-soft\)[^}]*border:\s*1px solid var\(--line\)/);
  assert.match(APP_CSS, /\.vm-effort-readonly\s*\{[^}]*background:\s*var\(--card-soft\)[^}]*border:\s*1px solid var\(--line\)/);
  assert.match(APP_CSS, /\.ops-run-latest\s*\{[^}]*grid-template-columns:\s*88px minmax\(0,\s*1fr\)[^}]*border:\s*1px solid var\(--line\)/);

  // 5. 关键触控热区 & 响应式契约
  assert.match(APP_CSS, /\.ops-runs-fold > summary\s*\{[^}]*min-height:\s*36px/);
  assert.match(APP_CSS, /\.vm-fold-trigger\s*\{[^}]*min-height:\s*48px/);
  assert.match(APP_CSS, /\.btn\.btn-coral\.vm-spot-primary[\s\S]{0,120}min-height:\s*42px/);
  assert.match(APP_CSS, /\.ops-seg-panel \.ops-sync-grid > \.panel\.is-alert\s*\{[^}]*order:\s*-1/);
  assert.match(APP_CSS, /@media \(max-width:\s*1199px\)[\s\S]*?\.ext-strip\s*\{[^}]*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);

  // 6. :root 外裸色值严格维持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
