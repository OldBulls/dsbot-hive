import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildJobs } from '../../lib/flow/jobs.mjs';
import { newHome, seedBalance, PROJECT } from './helpers.mjs';
import { sha256Text } from '../../lib/flow/canonical.mjs';

function ev(id, over = {}) {
  const base = {
    id,
    t: 0,
    end: 8,
    content: [],
    why: '泛指场景空镜',
    asset: {
      make: 'MK.AIV',
      match: 'MT.SCENE',
      producible: 'PR.GEN',
      search: ['rainy street b-roll', 'crosswalk night'],
      flow: {
        slug: 'rainy-crosswalk', prompt: 'A lone commuter walks through a rainy city crosswalk at dusk.',
        durationS: 8, priority: 'normal', allow360p: true, minDurationS: 4, needClass: 'NEED.NONE',
        useMonthly: false, attempt: 1, retryOf: null,
      },
    },
  };
  if (over.flow) base.asset.flow = { ...base.asset.flow, ...over.flow };
  if (over.asset) base.asset = { ...base.asset, ...over.asset, flow: base.asset.flow };
  for (const k of ['content', 'why', 't', 'end']) if (over[k] !== undefined) base[k] = over[k];
  return base;
}

function runBuild(events) {
  const { root, home } = newHome();
  const projDir = path.join(root, PROJECT);
  fs.mkdirSync(projDir, { recursive: true });
  fs.writeFileSync(path.join(projDir, 'plan.resolved.json'), JSON.stringify({ events }, null, 2));
  const doc = buildJobs({ home, project: PROJECT });
  return { home, doc };
}

test('A6 jobs build：合格事件 → eligible:true / ineligibleReason:null', () => {
  const { doc } = runBuild([ev('e030')]);
  assert.equal(doc.jobs.length, 1);
  assert.equal(doc.jobs[0].eligible, true);
  assert.equal(doc.jobs[0].ineligibleReason, null);
  assert.equal(doc.jobs[0].promptSha256, sha256Text(doc.jobs[0].prompt));
  assert.equal(doc.jobs[0].jobId, 'e030');
});

test('A6 机器字段：match=MT.EXACT / needClass=NEED.EVIDENCE / search=[] / 缺 needClass / content GFX.CHART', () => {
  assert.equal(runBuild([ev('a', { asset: { match: 'MT.EXACT' } })]).doc.jobs[0].ineligibleReason, 'FLOW_SHOT_NOT_ELIGIBLE');
  assert.equal(runBuild([ev('b', { flow: { needClass: 'NEED.EVIDENCE' } })]).doc.jobs[0].ineligibleReason, 'FLOW_SHOT_NOT_ELIGIBLE');
  assert.equal(runBuild([ev('c', { asset: { search: [] } })]).doc.jobs[0].ineligibleReason, 'FLOW_SEARCH_EVIDENCE_MISSING');
  assert.equal(runBuild([ev('d', { flow: { needClass: undefined } })]).doc.jobs[0].ineligibleReason, 'FLOW_NEEDCLASS_MISSING');
  assert.equal(runBuild([ev('e', { content: ['GFX.CHART'] })]).doc.jobs[0].ineligibleReason, 'FLOW_SHOT_NOT_ELIGIBLE');
  assert.equal(runBuild([ev('f', { content: ['TXT.TITLE'] })]).doc.jobs[0].ineligibleReason, 'FLOW_SHOT_NOT_ELIGIBLE');
});

test('A6 content 读 event 顶层（不是 asset.content）：asset.content 有 GFX.CHART 不应拒', () => {
  const e = ev('g', { content: [] });
  e.asset.content = ['GFX.CHART'];
  const { doc } = runBuild([e]);
  assert.equal(doc.jobs[0].eligible, true);
});

test('A6 缺 prompt / 时长越界 / 非法 slug / 非法 count', () => {
  assert.equal(runBuild([ev('h', { flow: { prompt: '' } })]).doc.jobs[0].ineligibleReason, 'FLOW_PROMPT_MISSING');
  assert.equal(runBuild([ev('i', { flow: { durationS: 20 } })]).doc.jobs[0].ineligibleReason, 'FLOW_DURATION_OUT_OF_RANGE');
  assert.equal(runBuild([ev('j', { flow: { durationS: 2, minDurationS: 4 } })]).doc.jobs[0].ineligibleReason, 'FLOW_DURATION_OUT_OF_RANGE');
  assert.equal(runBuild([ev('k', { flow: { slug: 'Bad_Slug' } })]).doc.jobs[0].ineligibleReason, 'FLOW_SLUG_INVALID');
  assert.equal(runBuild([ev('l', { flow: { count: 9 } })]).doc.jobs[0].ineligibleReason, 'FLOW_COUNT_OUT_OF_RANGE');
});

test('A6 eligible:false 的 job 留在文件里备查；非 PR.GEN / 无 flow 的不收', () => {
  const e1 = ev('m', { asset: { match: 'MT.EXACT' } });
  const e2 = ev('n');
  e2.asset.producible = 'PR.CODE';
  const e3 = ev('o');
  delete e3.asset.flow;
  const { doc } = runBuild([e1, e2, e3]);
  // 只抽 producible == PR.GEN 且带 asset.flow 的事件：e2/e3 不进队列
  assert.equal(doc.jobs.length, 1);
  assert.equal(doc.jobs[0].eligible, false);
  assert.equal(doc.jobs[0].ineligibleReason, 'FLOW_SHOT_NOT_ELIGIBLE');
});

test('A6 hero 的 allow360p 缺省 false；显式 true 尊重', () => {
  const e = ev('p', { flow: { priority: 'hero' } });
  delete e.asset.flow.allow360p;
  const { doc } = runBuild([e]);
  assert.equal(doc.jobs[0].allow360p, false);
  const e2 = ev('q', { flow: { priority: 'hero', allow360p: true } });
  assert.equal(runBuild([e2]).doc.jobs[0].allow360p, true);
});

test('A6 durationS 缺省 = clamp(round(end−t), 3, 15)', () => {
  const e = ev('r', { t: 10, end: 16.4 });
  delete e.asset.flow.durationS;
  const { doc } = runBuild([e]);
  assert.equal(doc.jobs[0].durationS, 6);
});

test('A6 30 个代码类 content 枚举一个不漏', async () => {
  const { CODE_CONTENT } = await import('../../lib/flow/jobs.mjs');
  assert.equal(CODE_CONTENT.size, 30);
  for (const c of CODE_CONTENT) {
    assert.equal(runBuild([ev('x', { content: [c] })]).doc.jobs[0].ineligibleReason, 'FLOW_SHOT_NOT_ELIGIBLE', c);
  }
});
