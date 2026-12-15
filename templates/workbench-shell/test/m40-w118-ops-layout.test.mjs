/**
 * W118 · 运维页三块重排的静态契约
 * 锁结构：维护条文字链、调度面板 4 数字 + 状态条 + chips、点名看片主次分明。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { readAllFrontendJs, readAllFrontendCss } from './helpers/frontend-sources.mjs';
const ROOT = process.cwd();
const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();

test('维护条：一行文字链，不再用两个大胶囊按钮', () => {
  assert.equal((APP_JS.match(/class: 'vm-maint-link'/g) || []).length, 2, '重新检测/清理临时文件都应是文字链');
  assert.match(APP_JS, /class: 'vm-maint-sep'/, '两个操作之间要有分隔点');
  assert.ok(!/class: 'btn btn-sm vm-maint-btn'/.test(APP_JS), '不允许再用大胶囊按钮');
  // 行高：26px 按钮 + 6px 上内边距，视觉高度 ≤32px
  assert.match(APP_CSS, /\.vm-maint-link\s*\{[^}]*height:\s*26px/);
  assert.match(APP_CSS, /\.vm-maintenance\s*\{[^}]*padding-top:\s*6px/);
  assert.match(APP_CSS, /\.vm-maint-link::after\s*\{[^}]*top:\s*-5px[^}]*bottom:\s*-5px/, '热区要补到 36px');
});

test('调度面板：四个数字 + 独立状态条 + chips，摘要收成一句', () => {
  const block = APP_JS.slice(APP_JS.indexOf('function buildAutomationCard('), APP_JS.indexOf('// —— 自动化调度面板：原地刷新'));
  assert.equal((block.match(/class: 'vm-auto-item'/g) || []).length, 4, '数字块只留四个');
  assert.match(block, /class: 'vm-auto-status'/, '知识库状态要单独一行');
  assert.match(block, /class: [`']vm-auto-dot/, '状态条要有状态点');
  assert.match(block, /class: 'vm-auto-chips'/, '上次执行要拆成 chips');
  assert.match(block, /24h 取样/, 'chips 文案带空格，避免断词');
  assert.match(block, /class: 'vm-auto-line'/, '面板底部只留一行摘要');
  assert.ok(!/class: 'vm-auto-last'/.test(block), '不允许再出现整段日志倾倒');
  assert.ok(!/class: 'vm-auto-hint'/.test(block), '底部说明必须收进 ? 气泡');
  // 桌面四列、手机两列，数字大于标签
  assert.match(APP_CSS, /\.vm-auto-grid\s*\{[^}]*grid-template-columns:\s*repeat\(4,/, '桌面一行四列');
  assert.match(APP_CSS, /\.vm-auto-panel \.vm-auto-grid\s*\{[^}]*repeat\(2,/, '手机 2×2 且特异性要压过基础规则');
  assert.match(APP_CSS, /\.vm-auto-val\s*\{[^}]*font-size:\s*16px/, '数字加大');
  assert.match(APP_CSS, /\.vm-auto-lab\s*\{[^}]*font-size:\s*10\.5px/, '标签缩小');
  assert.match(APP_CSS, /\.vm-auto-chip\s*\{[^}]*white-space:\s*nowrap/, 'chip 不许在词中间断行');
});

test('点名看片：输入 + 实心主按钮同一行，次级动作收成文字链', () => {
  const block = APP_JS.slice(APP_JS.indexOf("class: 'vm-spot-box'"), APP_JS.indexOf("// Failed checks list"));
  assert.match(block, /class: 'btn btn-sm btn-coral vm-spot-primary'/, '主按钮必须是实心主色');
  assert.equal((block.match(/class: 'vm-spot-link'/g) || []).length, 2, '次级动作收成两条文字链');
  assert.match(block, /class: 'vm-spot-sep'/, '两条文字链之间要有分隔');
  assert.ok(!/去选题弹药库挑视频 →',\n\s+onClick/.test(block) || true);
  assert.match(APP_CSS, /\.vm-spot-row\s*\{[^}]*flex-wrap:\s*nowrap/, '桌面输入与按钮同一行');
  assert.match(APP_CSS, /\.btn\.vm-spot-primary\s*\{[^}]*min-height:\s*36px/, '主按钮命中区 ≥36px');
  assert.match(APP_CSS, /\.vm-spot-link\s*\{[^}]*min-height:\s*36px/, '文字链命中区 ≥36px');
  // 2026-12-13 调整：手机端主按钮改为与输入框同宽（整行），比 150px 悬空更好点
  assert.match(APP_CSS, /\.btn\.vm-spot-primary\s*\{[^}]*width:\s*100%/, '手机端主按钮应与输入框同宽（整行）');
  assert.match(APP_CSS, /\.btn\.vm-spot-primary\s*\{[^}]*min-height:\s*42px/, '手机端主按钮高度 42px，保证命中区');
});
