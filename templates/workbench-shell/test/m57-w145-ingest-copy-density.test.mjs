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

test('W145 全网音视频一键入库卡文案减密：1行副标题与placeholder、细节入帮助弹窗、手机端控高与触控达标', () => {
  const mediaFn = APP_JS.slice(
    APP_JS.indexOf('function buildMediaIngestCard('),
    APP_JS.indexOf('function buildAttentionCenterCard(')
  );

  // 1. 副标题精简到单行且由平台配置动态生成，移除冗长实现细节
  assert.ok(
    mediaFn.includes('ingestSyncLabels.length') &&
      mediaFn.includes(' / YouTube / ') &&
      mediaFn.includes('等千站'),
    '副标题应精简为平台范围短句并由配置驱动'
  );
  assert.equal(mediaFn.includes('优先原生字幕与纯音频低耗提取'), false, '副标题不应再堆砌实现细节');

  // 2. placeholder 精简到单行，去掉示例网址与平台罗列
  assert.ok(mediaFn.includes("placeholder: '粘贴视频链接或分享口令'"), 'placeholder 应精简为单行短句');
  assert.equal(mediaFn.includes('https://www.youtube.com/watch?v='), false, 'placeholder 不应塞示例网址');

  // 3. 被移出说明完整保留在 HELP_COPY.mediaIngest，并在卡片标题行挂载 helpButton
  assert.ok(mediaFn.includes("helpButton('mediaIngest'"), '卡片标题行应接入 helpButton("mediaIngest")');
  assert.ok(mediaFn.includes("class: 'ph-head-end'"), '状态胶囊与帮助按钮应放在标题行右侧 .ph-head-end');
  const helpBlock = APP_JS.slice(
    APP_JS.indexOf('mediaIngest: {'),
    APP_JS.indexOf('editLock: {')
  );
  assert.ok(helpBlock.includes('原生字幕'), '帮助文案须保留「原生字幕」低耗提取说明');
  assert.ok(helpBlock.includes('代理'), '帮助文案须保留境外站点需本机开启代理前提');
  assert.ok(helpBlock.includes('示例格式') && helpBlock.includes('主流视频平台'), '帮助文案须保留示例格式说明（零外链字面量）');

  // 4. 空态文案精简且轮询宿主 #media-recent-list 保持完整
  assert.ok(mediaFn.includes("text: '暂无入库记录，粘贴链接即可体验。'"), '空态文案应精简且单行');
  assert.ok(mediaFn.includes("id: 'media-recent-list'"), '#media-recent-list 轮询宿主不得改动');

  // 5. CSS 保证手机端输入框 ≥64px、帮助按钮 ≥36px、副标题不裁切、控件单行收口降高
  assert.match(APP_CSS, /#card-media-ingest \.media-url-input\s*\{[^}]*min-height:\s*64px/);
  assert.match(APP_CSS, /\.help-btn\.ph-head-help\s*\{[^}]*width:\s*36px[^}]*height:\s*36px/);
  assert.match(APP_CSS, /#card-media-ingest \.ph\.ph-compact-head > \.ph-sub\s*\{[^}]*overflow:\s*visible/);
  assert.match(APP_CSS, /\.media-ingest-split \.media-ingest-controls\s*\{[^}]*flex-direction:\s*row/);

  // 6. :root 外裸色值严格维持 17 行
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
