import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { readAllFrontendJs, readAllFrontendCss } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const appJs = readAllFrontendJs();
const appCss = readAllFrontendCss();

test('W122 提醒中心人工卡点：纵向堆叠，不再横向把按钮放右边挤标题', () => {
  const start = appJs.indexOf('humanList.map((item)');
  const end = appJs.indexOf('// Section 2: AI / System Auto-Healing', start);
  assert.ok(start > 0 && end > start, '应能定位 buildAttentionCenterCard 的 humanList.map');
  const block = appJs.slice(start, end);

  assert.equal(block.includes('ops-row-body'), false, '.att-human-row 内不得再出现横向 ops-row-body + 右侧按钮结构');
  assert.ok(block.includes('att-human-title'), '标题应独占 .att-human-title');
  assert.ok(block.includes('att-human-chips'), '标签应独立放在 .att-human-chips');
  assert.ok(block.includes('att-human-detail'), '详情应独立放在 .att-human-detail');
  assert.ok(block.includes('att-human-actions'), '按钮应独占 .att-human-actions 行');
  assert.ok(block.includes('btn-coral att-human-cta'), '按钮应保持 coral 主色');

  const cssIdx = appCss.indexOf('.row-item.att-human-row {');
  assert.ok(cssIdx > 0, 'app.css 必须定义 .row-item.att-human-row');
  const cssBlock = appCss.slice(cssIdx, cssIdx + 950);
  assert.match(cssBlock, /flex-direction:\s*column;/, '.att-human-row 必须为纵向 flex-direction: column');
  assert.match(cssBlock, /\.att-human-actions\s*\{[\s\S]*?justify-content:\s*flex-end;/, '按钮行必须右对齐');
  assert.match(cssBlock, /\.att-human-actions\s+\.btn\.att-human-cta\s*\{[\s\S]*?min-height:\s*36px;/, '按钮高度必须 ≥36px');
  assert.equal(cssBlock.includes('text-overflow'), false, '标题不得使用省略号截断');
});

test('W122 运维页三分段：待办/采集/引擎归属清晰、按需缓存、记忆选择与离开清理监听器', () => {
  assert.match(appJs, /OPS_SEG_STORAGE_KEY\s*=\s*'wb-[^']+'/, 'localStorage 键名必须带 wb- 前缀');
  assert.ok(appJs.includes("{ id: 'todo', label: '待办' }"));
  assert.ok(appJs.includes("{ id: 'gather', label: '采集' }"));
  assert.ok(appJs.includes("{ id: 'engine', label: '引擎' }"));

  const todoStart = appJs.indexOf('const buildTodoNodes = () =>');
  const gatherStart = appJs.indexOf('const buildGatherNodes = () =>');
  const engineStart = appJs.indexOf('const buildEngineNodes = () =>');
  const segStart = appJs.indexOf('// 分段控件（待办 / 采集 / 引擎）');
  assert.ok(todoStart > 0 && gatherStart > todoStart && engineStart > gatherStart && segStart > engineStart);

  const todoCode = appJs.slice(todoStart, gatherStart);
  const gatherCode = appJs.slice(gatherStart, engineStart);
  const engineCode = appJs.slice(engineStart, segStart);

  // 待办：仅提醒中心
  assert.ok(todoCode.includes('buildAttentionCenterCard('));
  assert.equal(todoCode.includes('buildMediaIngestCard'), false);
  assert.equal(todoCode.includes('buildVideoModeCard'), false);

  // 采集：一键入库 + 三平台采集通道 + 视频画面理解 + 六大平台官方后台
  assert.ok(gatherCode.includes('buildMediaIngestCard('));
  assert.ok(gatherCode.includes('三平台收藏采集通道'));
  assert.ok(gatherCode.includes('card-sync-${plat}'));
  assert.ok(gatherCode.includes('buildVideoModeCard('));
  assert.ok(gatherCode.includes('六大发布平台官方后台'));
  assert.ok(gatherCode.includes('ext-strip'));
  assert.equal(gatherCode.includes('card-kb'), false);
  assert.equal(gatherCode.includes('card-jobs'), false);

  // 引擎：系统三卡 + 自动化调度独立卡 + 失败任务 + 合规排期 + 运维动作日志（保留 renderPager）
  assert.ok(engineCode.includes('card-kb'));
  assert.ok(engineCode.includes('buildAutomationCard('));
  assert.ok(engineCode.includes('card-outbox'));
  assert.ok(engineCode.includes('card-import'));
  assert.ok(engineCode.includes('card-jobs'));
  assert.ok(engineCode.includes('card-red-schedule'));
  assert.ok(engineCode.includes('card-actions'));
  assert.ok(engineCode.includes('pager-ops-actions'));
  assert.equal(engineCode.includes('buildVideoModeCard'), false);
  assert.equal(gatherCode.includes('buildAutomationCard'), false);

  // 分段控件特性：按需缓存、待办 >0 角标、离开清理监听器、手机端吸顶
  const segCode = appJs.slice(segStart, segStart + 4200);
  assert.ok(segCode.includes('segNodeCache'), '应按需缓存已构建的分段节点');
  assert.ok(segCode.includes("seg.id === 'todo' && humanCount > 0"), '待办角标仅在 >0 时显示');
  assert.ok(segCode.includes('seg filter-seg ops-seg'), '分段控件复用全站砖红 filter-seg 胶囊体系');
  assert.ok(appJs.includes('stopOpsSegListeners()'), '离开运维页必须清理分段切换监听器');
  assert.match(appCss, /@media \(max-width:\s*679px\)[\s\S]*?\.ops-seg-bar\s*\{[\s\S]*?position:\s*sticky;/, '手机端分段控件必须吸顶');
});
