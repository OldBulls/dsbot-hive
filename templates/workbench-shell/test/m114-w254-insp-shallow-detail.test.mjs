import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';

import { isHttpOrHttpsUrl } from '../public/components/format.js';
import { readFrontendFile } from './helpers/frontend-sources.mjs';

const SHALLOW_TITLE = '0基础，教你“弯道超车”做出电影感AI视频！！';
const SHALLOW_BODY = [
  `# ${SHALLOW_TITLE}`,
  '',
  '',
  '',
  '## AI 提炼（自动生成）',
  '<!-- kb:auto:start -->',
  '<!-- kb:sub:ai_extract:start -->',
  '- 文章定位为零基础教程，目标是教读者做出电影感 AI 视频。（L27–L27）',
  '<!-- kb:sub:ai_extract:end -->',
  '<!-- kb:auto:end -->',
].join('\n');

function createHarness() {
  const src = readFrontendFile('views/inspirations.js')
    .replace(/^import\s[^\n]*$/gm, '')
    .replace(/^export\s+(async\s+function|function|const|let)\s/gm, '$1 ');

  function makeNode(tag, attrs = {}, children = []) {
    const node = {
      nodeType: 1,
      tag: String(tag).toLowerCase(),
      class: attrs?.class || '',
      text: attrs?.text ?? '',
      children: [],
      appendChild(child) {
        if (child === null || child === undefined || child === false) return;
        if (Array.isArray(child)) {
          for (const c of child) this.appendChild(c);
          return;
        }
        this.children.push(child);
      },
    };
    if (children !== undefined && children !== null) node.appendChild(children);
    return node;
  }

  const sandbox = {
    el: makeNode,
    labelOf: (m, k, fb = '') => (m && m[k] !== undefined ? m[k] : fb),
    document: { createTextNode: (t) => ({ nodeType: 3, text: String(t) }) },
    isHttpOrHttpsUrl,
    DEEP_WATCH_RESULT_MESSAGES: {},
    DEEP_WATCH_STATE_LABELS: {},
    PLATFORM_LABELS: {},
    SOURCE_LABELS: {},
    showToast() {},
    rescueToastFromDialog: () => false,
    restoreToastAfterDialogMutation() {},
    closingDialogs: new WeakMap(),
    cancelDialogClosing() {},
    closeDialogWithAnimation() {},
    attachSheetDragToDismiss() {},
    openModalDialog() {},
    makeEmpty() {},
    renderPager() {},
    cleanTitle: (t) => String(t || ''),
    fmtTime: (ms) => String(ms || ''),
    fmtHHMM: () => '',
    formatActionErrorZh: (a) => `${a}失败`,
    makeIconTile() {},
    makePastelCard() {},
    getSyncFamilies: () => [],
    getDefaultConvertPlatform: () => '',
    getDefaultConvertLine: () => 'B',
    getDefaultPlatformLabel: () => '',
    getExtraInspirationSources: () => [],
    state: {},
    withBusyButton() {},
    confirmDialog() {},
    apiFetch() {},
    makeMobileTopicSeg() {},
    refreshFaults() {},
    renderRoute() {},
  };

  vm.runInNewContext(
    `${src}
globalThis.__w254 = {
  stripInspMarkdownComments,
  stripInspAutoExtract,
  isInspShallowBody,
  renderInspirationMarkdown,
  buildInspSourceSection,
};`,
    sandbox
  );

  return sandbox.__w254;
}

function textOf(node) {
  if (node === null || node === undefined) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (node.nodeType === 3) return String(node.text || '');
  return String(node.text || '') + (node.children || []).map(textOf).join('');
}

test('W254-1: markdown 渲染前会剥掉 kb 自动生成的 HTML 注释，不把 <!-- kb:auto:start --> 当正文', () => {
  const api = createHarness();
  const cleaned = api.stripInspMarkdownComments('## 小节\n<!-- kb:auto:start -->\n正文文字\n<!-- kb:auto:end -->');
  assert.equal(cleaned.includes('<!--'), false, '注释必须被剥掉');
  assert.ok(cleaned.includes('正文文字'));

  const txt = textOf([api.renderInspirationMarkdown('## 小节\n<!-- kb:sub:ai_extract:start -->\n正文文字')]);
  assert.equal(txt.includes('kb:sub'), false, '渲染结果不该出现注释');
  assert.ok(txt.includes('正文文字'));
});

test('W254-2: 空壳收藏（只有标题 + 空 AI 提炼）能被识别，正常正文不会误判', () => {
  const api = createHarness();
  assert.equal(api.isInspShallowBody(SHALLOW_BODY, SHALLOW_TITLE), true, '只有标题 + 空 AI 提炼应判空壳');
  const realBody = `# 标题\n\n这里是一段真正的正文，讲清楚步骤、方法和实测数据。\n\n## 小节\n- 第一步怎么做`;
  assert.equal(api.isInspShallowBody(realBody, '标题'), false, '有实质正文的不能被误判为空壳');
});

test('W254-3: 空壳详情不再显示「内容摘要」占位话与「AI 提炼（自动生成）」，改显示一条清楚的空态提示', () => {
  const api = createHarness();
  const doc = {
    title: SHALLOW_TITLE,
    summary: '该文标题表明其面向零基础读者，讲解如何通过“弯道超车”的方式制作电影感 AI 视频。除标题外，当前源内容未提供更多正文信息。',
    body: SHALLOW_BODY,
    tags: [],
  };
  const kids = api.buildInspSourceSection(doc, { title: SHALLOW_TITLE });
  const flat = textOf(kids);
  assert.ok(flat.includes('只采到了标题'), '空壳要有一句人话提示');
  assert.equal(flat.includes('未提供更多正文信息'), false, '不该再显示占位式内容摘要');
  assert.equal(flat.includes('AI 提炼'), false, '不该显示空壳的 AI 提炼段');
  assert.equal(flat.includes('kb:'), false, '不该出现 kb 注释');

  const normal = api.buildInspSourceSection(
    { title: '正常标题', summary: '这是一段真实的摘要。', body: '# 正常标题\n\n这里有真正的正文内容，讲了完整方法和步骤。', tags: [] },
    {}
  );
  const normalFlat = textOf(normal);
  assert.ok(normalFlat.includes('这是一段真实的摘要'));
  assert.ok(normalFlat.includes('这里有真正的正文内容'));
});
