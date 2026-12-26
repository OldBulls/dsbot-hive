/**
 * w2197 · visual-stage.mjs 与 skill-router.mjs 集成验收单测
 * 覆盖：VI-A02（改稿/校字/引文零误触发）、VI-A03（开放题材零漏判）、
 * VI-A04（明确否定/用途后否定/未决否定/质量限制区分）、VI-A05（双侧「的」对称与深冻结零突变）、
 * VI-A10（V01–V07 路由集成与 41 条冻结 FIXTURES 协同）、VI-A15（W805 个人同名目录保留与 bundled 加载）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import visualStage from '../../templates/skill-orchestrator/scripts/visual-stage.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const ORCH_DIR = path.join(ROOT, 'templates', 'skill-orchestrator');
const ROUTER = path.join(ORCH_DIR, 'scripts', 'skill-router.mjs');
const INSTALL_SKILLS = path.join(ROOT, 'scripts', 'install-skills.mjs');

function deepFreeze(obj) {
  if (obj && typeof obj === 'object') {
    Object.freeze(obj);
    for (const k of Object.keys(obj)) deepFreeze(obj[k]);
  }
  return obj;
}

function makeEnvelope(texts, extra = {}) {
  const list = Array.isArray(texts) ? texts : [texts];
  let cursor = 10;
  const activeSpans = list.map((text) => {
    const start = cursor;
    const end = start + text.length;
    cursor = end + 4;
    return { requestId: 1001, start, end, text };
  });
  return deepFreeze({
    requestId: 1001,
    activeSpans,
    objectConstraints: [],
    toolPolicy: { denied: [], protected: [], waived: [], onlyTools: null },
    issues: [],
    ...extra,
  });
}

function routeJson(prompt, env = {}) {
  const r = spawnSync(process.execPath, [ROUTER, '--json', prompt], {
    cwd: ORCH_DIR,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
    env: { ...process.env, ...env },
  });
  assert.equal(r.status, 0, `router exit ${r.status}: ${r.stderr}`);
  return JSON.parse(r.stdout);
}

test('VI-A02: 文字校对、语法改错、纯改稿润色返回 inactive，零推荐链', () => {
  const inactiveTexts = [
    '查找说明里的重复字',
    '查找织造展封面说明中的漏字',
    '修复网页语法问题',
    '纯改稿润色',
    '校对海报文案里的错别字',
  ];
  for (const text of inactiveTexts) {
    const res = visualStage.evaluate(makeEnvelope(text));
    assert.equal(res.skipped, true, `应跳过: ${text}`);
    assert.equal(res.skipKind, 'inactive', `skipKind 应为 inactive: ${text}`);
    assert.equal(res.reason, '无明确视觉参考动作');
    assert.equal('orderedSkills' in res, false);
  }
});

test('VI-A03: 文物修复/古籍校勘/碑帖纠错等开放题材与具名产品页精确命中对应阶段', () => {
  const cases = [
    ['为文物修复短视频找镜头参考', 'visual-film', ['director-cut-studio', 'visual-inspiration', 'kelip-edit']],
    ['找古籍修复纪录片的排版和动效参考', 'visual-film', ['director-cut-studio', 'visual-inspiration', 'kelip-edit']],
    ['找文献校对展览的海报构图参考', 'visual-illustration', ['visual-inspiration', 'baoyu-cover-image']],
    ['为碑帖纠错巡展找封面配色参考', 'visual-illustration', ['visual-inspiration', 'baoyu-cover-image']],
    ['给产品落地页首屏找动效参考', 'visual-web', ['finesse-brief', 'visual-inspiration', 'finesse-ui']],
    ['查找北站产品页的布局参考', 'visual-web', ['finesse-brief', 'visual-inspiration', 'finesse-ui']],
    ['找几张可商用素材', 'visual-assets', ['visual-inspiration']],
  ];
  for (const [text, stageId, skills] of cases) {
    const res = visualStage.evaluate(makeEnvelope(text));
    assert.equal(res.skipped, undefined, `不应跳过: ${text} -> ${JSON.stringify(res)}`);
    assert.equal(res.stageId, stageId, `stageId 不符: ${text}`);
    assert.deepEqual(res.orderedSkills, skills, `orderedSkills 不符: ${text}`);
  }
});

test('VI-A04: 明确否定/用途后否定返 action，未决否定返 ambiguous，词首「不」专名与质量限制正常放行', () => {
  const actionDenials = [
    '不要找封面参考',
    '请给海报不再找配色参考',
    '为封面拒绝找参考',
    '请给海报不找配色参考',
    '不要额外找配色参考',
    '给不倒翁海报先不用额外查找构图参考',
  ];
  for (const text of actionDenials) {
    const res = visualStage.evaluate(makeEnvelope(text));
    assert.equal(res.skipped, true, `否定应跳过: ${text}`);
    assert.equal(res.skipKind, 'action', `否定 skipKind 应为 action: ${text}`);
    assert.equal('orderedSkills' in res, false);
  }

  const ambiguousDenials = [
    '给星河纪录片别稍后检索镜头参考',
    '请给青杉图文不随意查找配色参考',
    '给新展封面别急着搜配色参考',
  ];
  for (const text of ambiguousDenials) {
    const res = visualStage.evaluate(makeEnvelope(text));
    assert.equal(res.skipped, true, `未决否定应跳过: ${text}`);
    assert.equal(res.skipKind, 'ambiguous', `未决否定必须 ambiguous: ${text}`);
    assert.equal('orderedSkills' in res, false);
  }

  // 词首「不」专名与质量/来源限制保留正向检索并写入 guidance
  const proper = visualStage.evaluate(makeEnvelope('给不倒翁海报先额外查找构图参考'));
  assert.equal(proper.stageId, 'visual-illustration');
  assert.deepEqual(proper.orderedSkills, ['visual-inspiration', 'baoyu-cover-image']);

  const limited = visualStage.evaluate(makeEnvelope(['给海报找配色参考', '不要低质图', '不要联网']));
  assert.equal(limited.stageId, 'visual-illustration');
  assert.ok(limited.guidance.includes('不要低质图'));
  assert.ok(limited.guidance.includes('不要联网'));
});

test('VI-A05: 双侧「的」对称归并、异展名/异部位/异版次歧义隔离与深冻结零突变', () => {
  // 同目标双侧「的」一禁一允 -> 收敛为 action
  const sameTargetPairs = [
    ['给杉展的海报不再找配色参考', '查找杉展海报的配色参考'],
    ['给《桥的影》的海报不再找配色参考', '查找《桥的影》海报的配色参考'],
    ['给风展海报不再找配色参考', '查找风展的海报配色参考'],
  ];
  for (const pair of sameTargetPairs) {
    const fwd = visualStage.evaluate(makeEnvelope(pair));
    const rev = visualStage.evaluate(makeEnvelope([pair[1], pair[0]]));
    assert.equal(fwd.skipKind, 'action', `正序应收敛为 action: ${pair.join(' / ')}`);
    assert.equal(rev.skipKind, 'action', `反序应收敛为 action: ${pair.join(' / ')}`);
  }

  // 异展名 / 异页种 / 异版次 / 异部位 -> ambiguous
  const conflictPairs = [
    ['给杉展海报不再找配色参考', '查找松展海报的配色参考'],
    ['给甲版海报不再找配色参考', '查找乙版海报的配色参考'],
    ['给海报左侧不再找配色参考', '查找海报右侧的配色参考'],
    ['给产品页不再找布局参考', '查找落地页的布局参考'],
  ];
  for (const pair of conflictPairs) {
    const res = visualStage.evaluate(makeEnvelope(pair));
    assert.equal(res.skipped, true);
    assert.equal(res.skipKind, 'ambiguous', `异目标必须 ambiguous: ${pair.join(' / ')}`);
  }

  // R0–R5 入口结构非法返回 ambiguous 且不抛错
  assert.equal(visualStage.evaluate(null).skipKind, 'ambiguous');
  assert.equal(visualStage.evaluate({}).skipKind, 'ambiguous');
  assert.equal(visualStage.evaluate(makeEnvelope('找海报配色参考', { issues: ['conflict'] })).skipKind, 'ambiguous');
  assert.equal(
    visualStage.evaluate(makeEnvelope('找海报配色参考', { toolPolicy: { denied: ['visual-inspiration'], protected: [], waived: [], onlyTools: null } })).skipKind,
    'tool'
  );
});

test('VI-A10: skill-router V01–V07 四禁三准 + 取消查找不回落 + 仅审视觉灵感返 C', () => {
  // V01–V04 四禁：matched_chains 与 recommended 均不含 visual-inspiration
  const v01 = routeJson('给口播视频做分镜，不用找参考图');
  assert.equal(v01.tier, 'A');
  assert.equal(v01.matched_chains[0]?.id, 'video-talking-head-kelip');
  assert.ok(!JSON.stringify(v01).includes('visual-inspiration'));

  const v02 = routeJson('跳过视觉灵感，直接做课程封面');
  assert.equal(v02.tier, 'A');
  assert.equal(v02.matched_chains[0]?.id, 'visual-posters');
  assert.ok(!JSON.stringify(v02).includes('visual-inspiration'));

  const v03 = routeJson('禁用 visual-inspiration，帮我做产品页首屏');
  assert.equal(v03.tier, 'A');
  assert.equal(v03.matched_chains[0]?.id, 'web-ui-workbench');
  assert.ok(!JSON.stringify(v03).includes('visual-inspiration'));

  const v04 = routeJson('帮我修改文章错别字，标题是《封面配色参考指南》');
  assert.equal(v04.tier, 'C');
  assert.equal(v04.matched_chains.length, 0);

  // V05–V07 三准
  const v05 = routeJson('给产品落地页首屏找构图和配色参考');
  assert.equal(v05.tier, 'A');
  assert.equal(v05.matched_chains[0]?.id, 'visual-web');
  assert.deepEqual(v05.matched_chains[0]?.skills, ['finesse-brief', 'visual-inspiration', 'finesse-ui']);

  const v06 = routeJson('为文物修复短视频找镜头参考');
  assert.equal(v06.tier, 'A');
  assert.equal(v06.matched_chains[0]?.id, 'visual-film');
  assert.deepEqual(v06.matched_chains[0]?.skills, ['director-cut-studio', 'visual-inspiration', 'kelip-edit']);

  const v07 = routeJson('给新书海报找排版参考');
  assert.equal(v07.tier, 'A');
  assert.equal(v07.matched_chains[0]?.id, 'visual-illustration');
  assert.deepEqual(v07.matched_chains[0]?.skills, ['visual-inspiration', 'baoyu-cover-image']);
  assert.equal(v07.recommended[0]?.name, 'visual-inspiration');
  assert.equal(v07.recommended[0]?.scope, 'bundled');

  // 整句仅取消查找 / 未决否定 / 仅审视觉灵感 -> C，绝不回落 DEFAULT_CHAINS
  for (const p of ['不要找封面参考', '给杉展的海报不再找配色参考，查找杉展海报的配色参考', '给星河纪录片别稍后检索镜头参考', '仅审视觉灵感']) {
    const r = routeJson(p);
    assert.equal(r.tier, 'C', `应返回 C: ${p}`);
    assert.equal(r.matched_chains.length, 0);
  }
});

test('VI-A15: W805 个人同名目录保留零覆盖 + bundled:visual-inspiration 验真加载', () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'vi-home-'));
  try {
    const personalDir = path.join(tmpHome, '.agents', 'skills', 'visual-inspiration');
    fs.mkdirSync(personalDir, { recursive: true });
    const personalMd = '---\nname: visual-inspiration\ndescription: 我的私人视觉习惯\n---\n# 私人原件\n';
    const personalFile = path.join(personalDir, 'SKILL.md');
    fs.writeFileSync(personalFile, personalMd, 'utf8');

    const env = { HOME: tmpHome, USERPROFILE: tmpHome, DSH_AGENTS_HOME: path.join(tmpHome, '.agents') };
    const inst = spawnSync(process.execPath, [INSTALL_SKILLS, '--only', 'visual-inspiration', '--json'], {
      cwd: ROOT,
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, ...env },
    });
    assert.equal(inst.status, 0, inst.stdout + inst.stderr);
    const report = JSON.parse(inst.stdout);
    assert.equal(report.personalPreserved, true);
    assert.equal(report.clients.find((c) => c.cli === 'agents')?.status, '同名保留');
    assert.equal(fs.readFileSync(personalFile, 'utf8'), personalMd, '个人同名 SKILL.md 必须逐字节保留');

    // 通过 --load bundled:visual-inspiration 验真读取随包正文
    const loaded = spawnSync(process.execPath, [ROUTER, '--load', 'bundled:visual-inspiration'], {
      cwd: ORCH_DIR,
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, ...env },
    });
    assert.equal(loaded.status, 0, loaded.stderr);
    const item = JSON.parse(loaded.stdout);
    assert.equal(item.name, 'visual-inspiration');
    assert.equal(item.scope, 'bundled');
    assert.ok(item.body.includes('# 视觉灵感'));
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('W2034 P1-4 对抗回归：逗号后撤回表达全部跳过视觉参考且不路由 visual-inspiration', () => {
  const withdrawals = [
    '给海报找配色参考，算了不找了',
    '给海报找配色参考，算了',
    '给海报找配色参考，取消吧',
    '给海报找配色参考，就当我没说',
    '给海报找配色参考，不用找了',
    '给海报找配色参考，别找了',
    '给海报找配色参考，还是算了吧',
  ];
  for (const text of withdrawals) {
    const res = visualStage.evaluate(makeEnvelope(text));
    assert.equal(res.skipped, true, `visualStage 必须跳过: ${text}`);
    assert.equal(res.skipKind, 'action', `应为 action 跳过: ${text} -> ${JSON.stringify(res)}`);
    assert.equal(res.orderedSkills, undefined, `不得输出 orderedSkills: ${text}`);

    const routed = routeJson(text);
    assert.equal(routed.tier, 'C', `skill-router 必须返回 C 不回落: ${text}`);
    assert.equal(routed.matched_chains.length, 0, `不得命中任何视觉链: ${text}`);
    assert.equal(JSON.stringify(routed).includes('visual-inspiration'), false, `不得推荐 visual-inspiration: ${text}`);
  }
});
