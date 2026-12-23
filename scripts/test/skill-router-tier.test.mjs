// 2.11.0 · P6：skill-router 41 条 fixture 三档 / 长词优先 / hook 文案断言。
// 固定 cwd = templates/skill-orchestrator，无外部已装技能。
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SKILL_DIR = path.join(ROOT, 'templates', 'skill-orchestrator');
const ROUTER = path.join(SKILL_DIR, 'scripts', 'skill-router.mjs');

function route(prompt) {
  const r = spawnSync(process.execPath, [ROUTER, '--json', prompt], {cwd: SKILL_DIR, encoding: 'utf8', timeout: 60000});
  assert.equal(r.status, 0, `router exit ${r.status}: ${(r.stderr || '').slice(0, 300)}`);
  return JSON.parse(r.stdout);
}
function hook(prompt) {
  const r = spawnSync(process.execPath, [ROUTER, '--claude-hook'], {
    cwd: SKILL_DIR, encoding: 'utf8', timeout: 60000,
    input: JSON.stringify({prompt, cwd: SKILL_DIR}),
  });
  assert.equal(r.status, 0);
  return r.stdout;
}

// §3.1.5 35 条 fixture（冻结）。
const FIXTURES = [
  ['帮我改错：这份文档里有两个错别字', 'A', ['software-engineering']],
  ['这个 Node 单测失败了，帮我修复一下', 'B', ['software-engineering']],
  ['帮我抽字幕：这个 b站链接 https://www.bilibili.com/video/BV1xx', 'A', ['video-link-extract']],
  ['写一条小红书文案，并做敏感词排雷', 'A', ['copy-polish-risk']],
  ['做一张 9:16 的封面', 'A', ['visual-posters']],
  ['把这段口播稿做成剪辑计划', 'A', ['video-talking-head-kelip']],
  ['帮我整理文档：项目文档分册怎么排', 'A', ['project-docs-notes']],
  ['这个网页界面不好看，帮我重新设计', 'A', ['web-ui-workbench']],
  ['帮我做一次升级后的发版复验', 'A', ['software-engineering']],
  ['把这篇网页文章剪藏到 Obsidian 知识库', 'A', ['obsidian-kb']],
  ['帮我看下这个报错', 'C', []],
  ['把这篇文档改短一点', 'C', []],
  ['这个网页怎么改', 'A', ['web-ui-workbench']],
  ['把这个视频的字幕抽出来', 'A', ['video-link-extract']],
  ['做个封面', 'A', ['visual-posters']],
  ['帮我升级一下', 'C', []],
  ['今天天气怎么样', 'C', []],
  ['解释一下什么是 MCP', 'C', []],
  ['帮我看看今天的进度', 'C', []],
  ['整理一下项目文档目录', 'A', ['project-docs-notes']],
  ['把这个网页的封面重新设计一下', 'B', ['web-ui-workbench', 'visual-posters']],
  ['帮我看看这个标题开头', 'B', ['copy-polish-risk']],
  ['给这个视频配个 bgm', 'A', ['video-bgm-promo']],
  ['给视频号做个封面', 'A', ['visual-posters']],
  ['帮我做一个参考片拆解', 'A', ['video-director-studio']],
  ['用 remotion 做视频', 'A', ['video-audio-pipeline']],
  ['加个音效', 'A', ['video-audio-pipeline']],
  ['做一个信息图', 'A', ['visual-posters']],
  ['检查一下有没有敏感词', 'A', ['copy-polish-risk']],
  ['帮我反编译这个安装包', 'A', ['reverse-engineering']],
  ['帮我打开网页看看这个后台', 'A', ['browser-gui-automation']],
  ['帮我网页提取这篇文章', 'A', ['obsidian-kb']],
  ['帮我排版这篇文章', 'A', ['web-ui-workbench']],
  ['帮我看看这个后台', 'A', ['web-ui-workbench']],
  ['帮我做个 ui', 'B', ['web-ui-workbench']],
  // W1797 回归 fixtures：恢复「整理…文档」快捷路由
  ['整理一下文档', 'A', ['project-docs-notes']],
  ['帮我整理一下文档', 'A', ['project-docs-notes']],
  ['帮我整理一下这个项目的文档', 'A', ['project-docs-notes']],
  ['目录治理', 'A', ['project-docs-notes']],
  ['分册整理', 'A', ['project-docs-notes']],
  ['帮我整理一下知识库里的文档', 'A', ['project-docs-notes']],
];

test('A1: 41 条 fixture tier 与 matched_chains（按序）逐条相符', () => {
  assert.equal(FIXTURES.length, 41);
  for (const [prompt, tier, chains] of FIXTURES) {
    const res = route(prompt);
    assert.equal(res.tier, tier, `tier for「${prompt}」`);
    assert.deepEqual((res.matched_chains || []).map((c) => c.id), chains, `chains for「${prompt}」`);
    if (tier === 'B') {
      assert.ok((res.matched_chains.length >= 1 && res.matched_chains.length <= 3) || res.recommended.length <= 3,
        `B candidate bounds for「${prompt}」`);
      assert.ok(!(res.matched_chains.length === 0 && res.recommended.length === 0), `B both-empty for「${prompt}」`);
    }
  }
});

test('A2: strong 144 词、keywords 229 词、strong⊆keywords、无重复/1字/缩写', () => {
  const src = fs.readFileSync(ROUTER, 'utf8');
  const m = src.match(/const DEFAULT_CHAINS = (\[[\s\S]*?\n\]);/);
  assert.ok(m, 'DEFAULT_CHAINS found');
  const chains = Function(`return ${m[1]}`)();
  assert.equal(chains.length, 14);
  const counts = chains.map((c) => (c.strong || []).length);
  assert.deepEqual(counts, [12, 11, 9, 11, 10, 10, 10, 13, 9, 12, 10, 10, 8, 9]);
  assert.equal(counts.reduce((a, b) => a + b, 0), 144);
  assert.equal(chains.reduce((n, c) => n + c.keywords.length, 0), 229);
  const allStrong = chains.flatMap((c) => c.strong || []);
  const allKw = chains.flatMap((c) => c.keywords);
  assert.equal(new Set(allStrong).size, allStrong.length, 'strong no duplicate');
  assert.ok(allStrong.every((w) => w.length >= 2), 'no 1-char strong');
  for (const bad of ['ui', 'ux', 'css', 'h5']) assert.ok(!allStrong.includes(bad), `strong must not contain ${bad}`);
  for (const c of chains) for (const w of c.strong || []) assert.ok(c.keywords.includes(w), `strong⊆keywords ${c.id}:${w}`);
  assert.ok(allKw.includes('ui') && allKw.includes('h5'), 'keywords still keep ui/h5');
});

// §3.1.3 17 对长词优先：查长词 → 必 A 到长词所属链（#7–#17 表列互换已按语义订正）。
const LONG_WORDS = [
  ['网页提取', 'obsidian-kb'], ['公众号排版', 'copy-polish-risk'], ['打开网页', 'browser-gui-automation'],
  ['创作者后台', 'browser-gui-automation'], ['build-slot', 'build-resource-governor'], ['整理开发文档', 'project-docs-notes'],
  ['真人口播', 'video-talking-head-kelip'], ['口播剪辑', 'video-talking-head-kelip'], ['口播剪辑', 'video-talking-head-kelip'],
  ['剪辑计划', 'video-talking-head-kelip'], ['ai配音视频', 'video-talking-head-kelip'], ['口播动效', 'video-talking-head-kelip'],
  ['纯bgm', 'video-bgm-promo'], ['抽字幕', 'video-link-extract'], ['提取字幕', 'video-link-extract'],
  ['视频字幕', 'video-link-extract'], ['视频号链接', 'video-link-extract'],
];

test('A2: 17 对长词优先裁决全部 A 到长词所属链', () => {
  assert.equal(LONG_WORDS.length, 17);
  for (const [word, chain] of LONG_WORDS) {
    const res = route(word);
    assert.equal(res.tier, 'A', `long-word tier for「${word}」`);
    assert.equal(res.matched_chains[0]?.id, chain, `long-word chain for「${word}」`);
  }
});

test('A3: hook 文案（多强链 B 含 id+label+--load；C 空；无「没有匹配的技能。」）', () => {
  for (const [prompt, tier] of FIXTURES) {
    const h = hook(prompt);
    assert.ok(!h.includes('没有匹配的技能。'), `stale hook text for「${prompt}」`);
    if (tier === 'C') assert.equal(h, '', `C hook must be empty「${prompt}」`);
  }
  const b = route('把这个网页的封面重新设计一下');
  assert.equal(b.tier, 'B');
  const h = hook('把这个网页的封面重新设计一下');
  assert.ok(h.includes('--load'), 'B hook must mention --load');
  for (const c of b.matched_chains) {
    assert.ok(h.includes(c.id), `hook missing id ${c.id}`);
    assert.ok(h.includes(c.label), `hook missing label ${c.label}`);
  }
});
