import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAttention } from '../src/lib/attention.mjs';

import { readAllFrontendJs, readAllFrontendCss } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const appJs = readAllFrontendJs();
const appCss = readAllFrontendCss();

test('W125 P0-1~P0-7 静态与行为契约', () => {
  // P0-1: .insp-row-summary 使用标准 2 行截断 + 省略号，移除固定 max-height
  const inspSummary = appCss.match(/\.insp-row-summary\s*\{([^}]*)\}/);
  assert.ok(inspSummary);
  assert.match(inspSummary[1], /display:\s*-webkit-box;/);
  assert.match(inspSummary[1], /-webkit-line-clamp:\s*2;/);
  assert.match(inspSummary[1], /text-overflow:\s*ellipsis;/);
  assert.equal(/max-height\s*:/.test(inspSummary[1]), false);

  // P0-2: 零裸英文「下次 tick」，「自动化调度」在引擎段独立成卡
  assert.equal(/下次\s*tick/i.test(appJs), false, '前端文案不得再出现裸英文「下次 tick」');
  assert.ok(appJs.includes("text: '下次检查'"), '自动化调度卡必须使用中文标签「下次检查」');
  assert.ok(appJs.includes('function buildAutomationCard('), '自动化调度必须抽离为独立卡片构建器');
  const videoFn = appJs.slice(appJs.indexOf('function buildVideoModeCard('), appJs.indexOf('function buildMediaIngestCard('));
  assert.equal(videoFn.includes('card-automation'), false, '视频画面理解模式卡片内不得再嵌套自动化调度面板');

  // P0-3: 失败态使用 lamp-red（红底红字红点）并保留标题图标，不得再对「读取失败」用 lamp-grey
  assert.equal(/lamp-grey['"],\s*text:\s*'读取失败'/.test(appJs), false, '读取失败不得再使用中性灰 lamp-grey');
  assert.match(appCss, /\.light\.lamp-red\s*\{[^}]*background:\s*var\(--crit-bg\)[^}]*color:\s*var\(--crit\)/, '.light.lamp-red 必须使用 crit-bg/crit 语义色');

  // P0-4: 手机端（W186 统一收束至 ≤679px）核心触控元素 ≥36px
  const mobileP04 = appCss.slice(appCss.indexOf('W125 P0-4'));
  assert.match(mobileP04, /@media \(max-width:\s*679px\)/);
  assert.match(mobileP04, /\.vm-kw-del\s*\{[^}]*min-width:\s*36px[^}]*min-height:\s*36px/);
  assert.match(mobileP04, /\.help-btn[\s\S]*?width:\s*36px;\s*height:\s*36px;/);
  assert.match(mobileP04, /\.cal-resched-btn\s*\{[^}]*min-height:\s*36px/);
  assert.match(mobileP04, /\.ctabs \.ct\s*\{[^}]*min-height:\s*36px/);
  assert.match(mobileP04, /\.media-deep-opt\s*\{[^}]*min-height:\s*36px/);
  assert.match(mobileP04, /\.rcs-time-del\s*\{[^}]*width:\s*36px;\s*height:\s*36px;/);

  // P0-5: 390 下排期日期卡与平台表现卡不截断「待发」数字
  assert.ok(appJs.includes('`共 ${list.length} 篇 · 待发 ${pendN}`'));
  assert.ok(appJs.includes('`上线 ${p.published} · 待发 ${p.total - p.published}`'));

  // P0-6: 全局统一砖红 :focus-visible + 弹窗打开走 openModalDialog
  assert.match(appCss, /:focus-visible\s*\{\s*outline:\s*none;\s*box-shadow:\s*0 0 0 3px rgba\(204,\s*70,\s*60,\s*0\.28\);/);
  assert.ok(appJs.includes('function openModalDialog(dlg)'));
  assert.equal((appJs.match(/\.showModal\(\)/g) || []).length, 1, '全站仅 openModalDialog 内部调用原生 showModal()');

  // P0-7: 提醒中心去中层嵌套框 + 1440 左右结构 max-width: 720px + 标题截断带省略号
  assert.match(appCss, /\.att-center-card \.att-section\s*\{[^}]*border-top:\s*1px solid var\(--line\)/);
  assert.match(appCss, /@media \(min-width:\s*1024px\)[\s\S]*?\.row-item\.att-human-row[\s\S]*?minmax\(0,\s*720px\)/);

  const att = buildAttention({
    faults: [],
    kbAlerts: [],
    kbResolved24h: [],
    redWorks: [],
    draftReadyWorks: [
      {
        platform: 'zhihu',
        title: '家里有 NAS 和支持自定义配置的路由器到底该怎么组网最稳定',
        status: 'draft_ready',
        compliance_level: 'green',
      },
    ],
  });
  const readyItem = att.human.find((x) => x.code === 'WORKS_READY_PUBLISH');
  assert.ok(readyItem);
  assert.ok(readyItem.detail_zh.includes('…》'), `截断标题必须补齐省略号，实际：${readyItem.detail_zh}`);
});
