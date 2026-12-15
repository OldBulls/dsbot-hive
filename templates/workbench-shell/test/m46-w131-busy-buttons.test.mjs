import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { readAllFrontendJs, readAllFrontendCss } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();

function extractFn(source, name, isAsync = false) {
  const sig = `${isAsync ? 'async ' : ''}function ${name}(`;
  const start = source.indexOf(sig);
  assert.ok(start >= 0, `未找到 ${sig}`);
  const bodyStart = source.indexOf('{', start);
  let depth = 0;
  for (let i = bodyStart; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`无法定位函数 ${name} 结束位置`);
}

function makeFakeDom() {
  class FakeElement {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.disabled = false;
      this.dataset = {};
      this.attrs = {};
      this.childNodes = [];
      this._classes = new Set();
      this.classList = {
        add: (...cs) => cs.forEach((c) => this._classes.add(c)),
        remove: (...cs) => cs.forEach((c) => this._classes.delete(c)),
        contains: (c) => this._classes.has(c),
      };
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    removeAttribute(k) { delete this.attrs[k]; }
    getAttribute(k) { return this.attrs[k] ?? null; }
    replaceChildren(...nodes) { this.childNodes = nodes.flat(); }
    querySelector(sel) {
      if (sel === 'svg') {
        return this.childNodes.find((n) => n && n.tagName === 'SVG') || null;
      }
      return null;
    }
    get textContent() {
      return this.childNodes.map((n) => (typeof n === 'string' ? n : n?.textContent || '')).join('');
    }
  }

  function el(tag, attrs = null, children = []) {
    const node = new FakeElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (k === 'class') String(v).split(/\s+/).filter(Boolean).forEach((c) => node.classList.add(c));
        else if (k === 'text') node.childNodes.push(String(v));
        else if (v !== null && v !== undefined) node.setAttribute(k, v);
      }
    }
    const list = Array.isArray(children) ? children : [children];
    for (const c of list) {
      if (c !== null && c !== undefined && c !== false) node.childNodes.push(c);
    }
    return node;
  }

  return { FakeElement, el };
}

test('W131 异步按钮忙碌反馈契约：helper、零抖动 CSS、P0/P1/P2 全覆盖且不重复包装扫码验证', () => {
  // 1. helper 存在
  assert.match(APP_JS, /async function withBusyButton\(btn,\s*busyText,\s*fn\)/);
  assert.match(APP_JS, /function formatActionErrorZh\(actionLabel,\s*err\)/);

  // 2. P0 「刷新全部状态」接入 withBusyButton + 明确成功/失败 toast
  const refreshIdx = APP_JS.indexOf("text: '刷新全部状态'");
  assert.ok(refreshIdx >= 0, '应存在「刷新全部状态」按钮');
  const refreshBlock = APP_JS.slice(refreshIdx, refreshIdx + 600);
  assert.match(refreshBlock, /withBusyButton\(ev\.currentTarget,\s*'刷新中…'/);
  assert.match(refreshBlock, /showToast\('状态已刷新'\)/);
  assert.match(refreshBlock, /formatActionErrorZh\('刷新状态'/);

  // 3. 覆盖统计：至少 30 处异步按钮已走 withBusyButton
  const calls = APP_JS.match(/\bwithBusyButton\(/g) || [];
  assert.ok(calls.length >= 30, `预期至少 30 处 withBusyButton 调用，实际 ${calls.length}`);

  // 4. 扫码验证保持原 renderState('verifying')，不重复包 withBusyButton
  const qrVerifyBlock = APP_JS.match(/mode === 'verifying' \? '正在验证…' : '我已扫码，验证登录'[\s\S]{0,500}?\}/);
  assert.ok(qrVerifyBlock, '应保留「我已扫码，验证登录」按钮');
  assert.equal(qrVerifyBlock[0].includes('withBusyButton'), false, '扫码验证不得重复包 withBusyButton');

  // 5. 零裸 showToast(err.message) 残留
  assert.equal(/showToast\(err\.message\)/.test(APP_JS), false, '不得再直接透传裸 err.message 到 toast');

  // 6. CSS 零抖动网格叠加规则与降动效支持
  assert.match(APP_CSS, /\.btn\.is-busy[\s\S]*?display:\s*inline-grid/);
  assert.match(APP_CSS, /\.btn-busy-orig[\s\S]*?grid-area:\s*1 \/ 1[\s\S]*?visibility:\s*hidden/);
  assert.match(APP_CSS, /\.btn-busy-label[\s\S]*?grid-area:\s*1 \/ 1/);
  assert.match(APP_CSS, /\.btn-busy-spin/);
  assert.match(APP_CSS, /prefers-reduced-motion:\s*reduce[\s\S]*?\.btn-busy-spin/);
});

test('W131 行为单测：withBusyButton 立刻禁用+连点防重+异常必恢复，formatActionErrorZh 零裸英文码', async () => {
  const { FakeElement, el } = makeFakeDom();
  const code = `
    ${extractFn(APP_JS, 'formatActionErrorZh', false)}
    ${extractFn(APP_JS, 'withBusyButton', true)}
    module.exports = { formatActionErrorZh, withBusyButton };
  `;
  const sandbox = {
    Element: FakeElement,
    el,
    describeCodeZh: (c) => ({
      KB_OFFLINE: '知识库服务暂不可用',
      SYNC_LOGIN_LOST: '平台登录态已失效，请重新扫码',
    }[c] || `未知状态（${c}）`),
    module: { exports: {} },
  };
  vm.runInNewContext(code, sandbox);
  const { formatActionErrorZh, withBusyButton } = sandbox.module.exports;

  // A. 立刻禁用 + 中文忙碌文案 + 原文占位 + 连点只发一次请求 + 正常恢复
  const btn = el('button', { class: 'btn btn-sm' }, ['刷新全部状态']);
  let calls = 0;
  let release;
  const gate = new Promise((r) => { release = r; });

  const p1 = withBusyButton(btn, '刷新中…', async () => {
    calls += 1;
    await gate;
    return 'done';
  });
  // 立刻检查同步状态
  assert.equal(btn.disabled, true, '点击后须立刻 disabled');
  assert.equal(btn.classList.contains('is-busy'), true, '点击后须立刻添加 is-busy');
  assert.equal(btn.getAttribute('aria-busy'), 'true');
  assert.equal(btn.childNodes.length, 2, '应含原内容隐形占位 + 忙碌层');
  assert.equal(btn.childNodes[0].classList.contains('btn-busy-orig'), true);
  assert.equal(btn.childNodes[1].classList.contains('btn-busy-label'), true);
  assert.ok(btn.childNodes[1].textContent.includes('刷新中…'));

  // 第二次连点被直接拦截
  const p2 = withBusyButton(btn, '刷新中…', async () => {
    calls += 1;
  });
  assert.equal(await p2, undefined);
  assert.equal(calls, 1, '连点两次只能执行一次异步逻辑');

  release();
  assert.equal(await p1, 'done');
  assert.equal(btn.disabled, false, '完成后须恢复可点');
  assert.equal(btn.classList.contains('is-busy'), false);
  assert.equal(btn.getAttribute('aria-busy'), null);
  assert.equal(btn.textContent, '刷新全部状态');

  // B. 抛错时 finally 必恢复，不卡死禁用态
  let threw = false;
  try {
    await withBusyButton(btn, '刷新中…', async () => {
      throw new Error('boom');
    });
  } catch {
    threw = true;
  }
  assert.equal(threw, true);
  assert.equal(btn.disabled, false, '抛错后按钮必须恢复可点');
  assert.equal(btn.classList.contains('is-busy'), false);
  assert.equal(btn.textContent, '刷新全部状态');

  // C. formatActionErrorZh 屏蔽裸英文错误码，只输出清晰中文
  assert.equal(formatActionErrorZh('刷新状态', { code: 'KB_OFFLINE', message: 'KB_OFFLINE' }), '刷新状态失败：知识库服务暂不可用');
  assert.equal(formatActionErrorZh('刷新状态', new TypeError('Failed to fetch')), '刷新状态失败：服务暂不可用');
  assert.equal(formatActionErrorZh('检测', { code: 'HTTP_503', message: 'HTTP_503' }), '检测失败：请稍后重试');
  assert.equal(formatActionErrorZh('保存', { message: '版本号冲突，请刷新后再试' }), '保存失败：版本号冲突');
  for (const sample of [
    formatActionErrorZh('刷新状态', { code: 'KB_OFFLINE', message: 'HTTP_503' }),
    formatActionErrorZh('同步', new TypeError('Failed to fetch')),
    formatActionErrorZh('提交', { message: 'Request timed out' }),
  ]) {
    assert.equal(/[A-Za-z_]{3,}/.test(sample), false, `提示不得含裸英文：${sample}`);
  }
});
