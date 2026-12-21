import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {Readable} from 'node:stream';
import {ObsidianLocalKbAdapter} from '../src/adapters/kb/obsidian-local.mjs';
import {handleOpsJobs,handleOpsJobReplay,handleOpsJobsReplayAll} from '../src/api/ops.mjs';
import {handleKbInspirations} from '../src/api/kb.mjs';

function fixture(t) {
  const vaultDir = fs.mkdtempSync(path.join(os.tmpdir(),'笔记 测试-'));
  t.after(()=>fs.rmSync(vaultDir,{recursive:true,force:true}));
  const cfg={adapters:{kb:{vaultDir,mode:'obsidian-local'}}};
  const kb=new ObsidianLocalKbAdapter(cfg);
  const ctx={cfg,kb,auth:{requireBrowserAuth:()=>({role:'admin'})},
    db:{prepare:()=>({all:()=>[],run:()=>({changes:1})})},audit:{record:r=>ctx.result=r.result},
    actions:{run:async(a,b,f)=>f()}};
  const res={writeHead(){},end(b){this.data=JSON.parse(b)}};
  return {vaultDir,ctx,kb,res};
}
test('同标题、重复投递、个人修改均不覆盖',async t=>{
  const {vaultDir,kb}=fixture(t);
  const put=(body_markdown,idempotencyKey)=>kb.ingest({title:'同名',body_markdown},{idempotencyKey});
  const a=await put('一','key1'),b=await put('一','key2');
  assert.notEqual(a.data.doc_id,b.data.doc_id);
  assert.deepEqual(await put('一','key1'),a);
  const f=path.join(vaultDir,a.data.rel_path);
  fs.writeFileSync(f,'个人修改');
  await assert.rejects(put('一','key1'),{code:'KB_CONFLICT'});
  assert.equal(fs.readFileSync(f,'utf8'),'个人修改');
  const first=await put('原稿'),second=await put('后稿');
  assert.notEqual(first.data.doc_id,second.data.doc_id);
  assert.equal(fs.readFileSync(path.join(vaultDir,first.data.rel_path),'utf8'),'原稿');
  assert.deepEqual(await put('后稿'),second);
});
test('完整列表、两种分页、长文末尾更新与系统笔记过滤',async t=>{
  const {vaultDir,kb,ctx,res}=fixture(t);
  for(const n of ['90_System','00_Inbox']){
    const dir=path.join(vaultDir,n);
    fs.mkdirSync(dir);
    for(let i=0;i<1000;i++)fs.writeFileSync(path.join(dir,i+'.md'),n);
  }
  const file=path.join(vaultDir,'00_Inbox','99.md');
  fs.writeFileSync(file,'文'.repeat(9000)+'末尾标识');
  const date=new Date(Date.now()+60000);
  fs.utimesSync(file,date,date);
  for(const q of ['?limit=50','?limit=50&offset=0']){
    await handleKbInspirations(ctx,{headers:{}},res,{},new URL('http://localhost/'+q));
    assert.equal(res.data.items[0].rel_path,'00_Inbox/99.md');
    assert.ok(res.data.items.every(i=>i.rel_path.startsWith('00_Inbox/')));
  }
  await handleKbInspirations(ctx,{headers:{}},res,{},new URL('http://localhost/?limit=50&offset=950'));
  assert.equal(res.data.total,1000);
  assert.equal(res.data.items.length,50);
  assert.equal(res.data.has_more,false);
  const first=(await kb.inspirations()).data;
  assert.equal((await kb.inspirations({cursor:first.next_cursor})).data.items.length,50);
  const a=await kb.getDoc(first.items[0].doc_id);
  fs.appendFileSync(file,'变更');
  assert.notEqual(a.headers.etag,(await kb.getDoc('00_Inbox/99.md')).headers.etag);
  assert.equal((await kb.search({q:'末尾标识变更'})).data.hits.length,1);
});
test('跳过单次和批量重试不能伪报成功',async t=>{
  const {kb,ctx,res}=fixture(t);
  const id='job_'+'A'.repeat(26);
  await assert.rejects(handleOpsJobReplay(ctx,Readable.from([]),res,{id},null,'test'),{status:409});
  assert.equal(ctx.result,'error');
  kb.listPublicJobs=async()=>({status:200,data:{items:[{job_id:id}]}});
  await handleOpsJobsReplayAll(ctx,Readable.from([]),res,{},null,'test');
  assert.equal(res.data.failed,1);
  assert.equal(res.data.succeeded,0);
});

import { HttpKbAdapter } from '../src/adapters/kb/http.mjs';
import { evaluateFaults } from '../src/lib/faults.mjs';
import { buildAttention } from '../src/lib/attention.mjs';
import { attentionActionProps, state } from '../public/components/api.js';

function brokenItem() {
  const videoMode = { mode_checks: [{ id: 'ocr_engine', ok: false }] };
  const wbFaults = evaluateFaults({ videoMode }).faults;
  return buildAttention({ wbFaults }).human.find(item => item.code === 'VIDEO_BASE_DEPS');
}

test('三个视频模式请求共同预留冷启动时间', async () => {
  const adapter = new HttpKbAdapter();
  adapter._request = async (method, path, options) => [method, path, options.timeoutMs];
  const calls = await Promise.all([adapter.videoMode(), adapter.switchVideoMode({}), adapter.repairVideoMode({})]);
  assert.deepEqual(calls.map(c => c.slice(0, 2)), [
    ['GET', '/video-mode'], ['POST', '/video-mode'], ['POST', '/video-mode/repair'],
  ]);
  assert.ok(calls.every(c => c[2] === calls[0][2] && c[2] >= 180000));
});

test('仅基础组件故障携带复检动作，恢复后移除', () => {
  assert.equal(brokenItem().repair_action, 'recheck');
  const snap = { videoMode: { mode_checks: [{ id: 'ocr_engine', ok: true }] } };
  assert.ok(!evaluateFaults(snap).faults.some(f => f.id === 'VIDEO_BASE_DEPS'));
  assert.ok(!evaluateFaults({ kbState: 'offline' }).faults.some(f => f.repair_action));
});

test('三个入口共享人工复检，拒绝重复提交，失败和只读回退运维', async t => {
  const item = brokenItem();
  const calls = [];
  const original = { ...state };
  const location = { hash: '#/overview' };
  let fail = false;
  const messages = [];
  const globals = {
    location,
    document: {
      getElementById: id => id === 'toast-host' ? { appendChild: node => messages.push(node.textContent) } : null,
      querySelector: () => null,
      createElement: () => ({ remove() {} }),
    },
    fetch: async (url, opts) => {
      calls.push([opts.method, url, opts.body && JSON.parse(opts.body)]);
      const result = url.endsWith('/recheck')
        ? { action: 'recheck', state: 'ok', passed: !fail, snapshot: { mode_checks: [{ ok: !fail }] } }
        : { human: [], faults: [] };
      return new Response(JSON.stringify(result));
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    const prev = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => prev ? Object.defineProperty(globalThis, key, prev) : delete globalThis[key]);
    globalThis[key] = value;
  }
  t.after(() => Object.assign(state, original));
  state.role = 'readonly';
  const button = attentionActionProps(item);
  assert.equal(button.text, '查看运维');
  button.onClick({});
  assert.equal(location.hash, '#/ops#card-video');
  state.role = 'admin';
  attentionActionProps(item).onClick({});
  assert.equal(calls.length, 0);
  state.csrfToken = 'fixture';
  location.hash = '#/overview';
  const action = attentionActionProps(item).onClick;
  await Promise.all([action({}), action({})]);
  assert.deepEqual(calls, [
    ['POST', '/api/ops/video-mode/recheck', { action: 'recheck' }],
    ['GET', '/api/ops/attention?force=1', undefined],
    ['GET', '/api/ops/faults?force=1', undefined],
  ]);
  assert.equal(location.hash, '#/overview');
  assert.match(messages.at(-1), /通过/);
  fail = true;
  await action({});
  assert.match(messages.at(-1), /未通过/);
  assert.equal(calls.length, 6);
  assert.equal(location.hash, '#/ops#card-video');
  location.hash = '#/overview';
  globalThis.fetch = async () => { throw new Error('offline'); };
  await action({});
  assert.equal(location.hash, '#/ops#card-video');
  assert.ok(!messages.at(-1).includes('复检通过'));
});

import {ActionTracker} from '../src/lib/actions.mjs';
import {handleOpsVideoRecheck} from '../src/api/ops.mjs';

test('任务受理回执必须关联原编号和有效恢复阶段，单项批量同判',async t=>{
  const {ctx,kb,res}=fixture(t);
  ctx.actions=new ActionTracker();
  const id='job_'+'B'.repeat(26), other='job_'+'C'.repeat(26);
  const receipt={ job_id:id, state:'QUEUED' };
  const single=()=>handleOpsJobReplay(ctx,Readable.from([]),res,{id},null,'trace');
  const batch=()=>handleOpsJobsReplayAll(ctx,Readable.from([]),res,{},null,'trace');
  kb.listPublicJobs=async()=>({status:200,data:{items:[{job_id:id,state:'DEAD_LETTER',can_replay:true}]}});
  for(const data of [undefined,null,{}, {ok:true},{accepted:true},{state:'QUEUED'},{job_id:id},
    {...receipt,job_id:other},{...receipt,state:'INDEXED'},{...receipt,state:'DEAD_LETTER'},
    {...receipt,ok:false},{...receipt,accepted:false},{...receipt,skipped:true},{...receipt,duplicate:true},
    {...receipt,completed:true},{...receipt,error:{code:'CONFLICT'}},{...receipt,success:false}]){
    let calls=0;
    kb.replayJob=async()=>{calls++;return {status:200,data}};
    await assert.rejects(single);
    assert.equal(ctx.result,'error');
    assert.equal(ctx.actions.list()[0].ok,false);
    await batch();
    assert.equal(calls,2);
    assert.equal(ctx.result,'error');
    assert.equal(ctx.actions.list()[0].ok,false);
    assert.equal(res.data.accepted,0);
    assert.equal(res.data.failed,1);
  }
  for(const state of ['QUEUED','FETCHED','MEDIA_PROCESSED','COMPILED']){
    kb.replayJob=async()=>({status:200,data:{job_id:id,state}});
    await single();
    assert.deepEqual(res.data,{job_id:id,state,accepted:true,completed:false});
    assert.equal(ctx.result,'ok');
    await batch();
    assert.equal(res.data.accepted,1);
    assert.equal(res.data.completed,false);
    assert.equal(ctx.result,'ok');
    assert.equal(ctx.actions.list()[0].ok,true);
  }
});

test('拒绝、跳过、重复、超时和实际受理分项记录，不自动重复提交',async t=>{
  const {ctx,kb,res}=fixture(t);
  ctx.actions=new ActionTracker();
  const ids=Array.from('ABCDEF',c=>'job_'+c.repeat(26));
  const items=[...ids,ids[0]].map((job_id,i)=>({job_id,state:'DEAD_LETTER',can_replay:i!==4}));
  kb.listPublicJobs=async()=>({status:200,data:{items}});
  const sent=[];
  kb.replayJob=async job_id=>{
    sent.push(job_id);
    const data={job_id,state:'QUEUED'};
    if(job_id===ids[1])return {status:409,data};
    if(job_id===ids[2])return {status:200,data:{skipped:true}};
    if(job_id===ids[3])throw new Error('timeout');
    if(job_id===ids[5])return {status:200,data:{}};
    return {status:200,data};
  };
  await handleOpsJobsReplayAll(ctx,Readable.from([]),res,{},null,'trace');
  assert.deepEqual(sent,[...ids.slice(0,4),ids[5]]);
  assert.deepEqual(res.data,{total:7,accepted:1,succeeded:1,skipped:3,rejected:1,unconfirmed:2,failed:6,ok:false,completed:false});
  assert.equal(ctx.result,'partial');
  assert.equal(ctx.actions.list()[0].ok,false);
  items.length=0;
  await handleOpsJobsReplayAll(ctx,Readable.from([]),res,{},null,'trace');
  assert.equal(res.data.ok,false);
  assert.equal(sent.length,5);
});

test('手动复检核对当次快照，断连、无服务、空回执及失败检查均不可报通过',async t=>{
  const {ctx,res}=fixture(t);
  const run=()=>handleOpsVideoRecheck(ctx,Readable.from([Buffer.from('{"action":"recheck"}')]),res,{},null,'trace');
  ctx.actions=new ActionTracker();
  await assert.rejects(run,{status:503});
  const receipt={action:'recheck',state:'ok',snapshot:{mode_checks:[{ok:true}]}};
  for(const data of [null,{}, {...receipt,skipped:true},{...receipt,action:'other'},{...receipt,snapshot:{mode_checks:[]}},
    {...receipt,snapshot:{mode_checks:[{}]}}]){
    ctx.adapters={videoAi:{available:()=>true,repair:async()=>({status:200,data})}};
    await assert.rejects(run,{status:502});
    assert.equal(ctx.result,'error');
  }
  ctx.adapters.videoAi.repair=async()=>{throw new Error('offline')};
  await assert.rejects(run,{status:502});
  for(const ok of [false,true]){
    ctx.adapters.videoAi.repair=async()=>({status:200,data:{...receipt,snapshot:{mode_checks:[{ok}]}}});
    await run();
    assert.equal(res.data.passed,ok);
    assert.equal(ctx.actions.list()[0].ok,ok);
  }
});

test('文件名归一、长标题截断和手写原件冲突不覆盖，采样历史可重读',async t=>{
  const {vaultDir,kb}=fixture(t);
  const dir=path.join(vaultDir,'workbench-notes');
  fs.mkdirSync(dir);
  const personal=path.join(dir,'示例_标题.md');
  fs.writeFileSync(personal,'个人批注');
  const titles=['示例:标题','示例?标题','长'.repeat(80)+'甲','长'.repeat(80)+'乙','同作品','同作品'];
  const paths=[];
  for(const [i,title] of titles.entries()){
    const body={title,body_markdown:'稿件'+i};
    const options=i>=4?{idempotencyKey:'sample-work-'+i}:{};
    const response=await kb.ingest(body,options);
    assert.deepEqual(await kb.ingest(body,options),response);
    paths.push(response.data.rel_path);
  }
  assert.equal(new Set(paths).size,6);
  for(const [i,p] of paths.entries())assert.equal(fs.readFileSync(path.join(vaultDir,p),'utf8'),'稿件'+i);
  assert.equal(fs.readFileSync(personal,'utf8'),'个人批注');
});

test('失败任务列表须先确认有效，明确失败、冲突或类型不明均不触发批量重试', async t => {
  const {ctx, kb, res} = fixture(t);
  ctx.actions = new ActionTracker();
  const id = 'job_' + 'R'.repeat(26);
  const items = [{job_id: id, state: 'DEAD_LETTER', can_replay: true}];
  let posts = 0;
  kb.replayJob = async job_id => {
    posts++;
    return {status: 200, data: {job_id, state: 'QUEUED'}};
  };
  const submit = () => handleOpsJobsReplayAll(ctx, Readable.from([]), res, {}, null, 'list');
  for (const flags of [
    {success: false}, {success: false, ok: true}, {ok: false, success: true},
    {success: 'false'}, {ok: null}, {skipped: true}, {skipped: 0},
    {rejected: true}, {error: {code: 'TEST'}}, {errors: ['失败']},
  ]) {
    ctx.result = undefined;
    kb.listPublicJobs = async () => ({status: 200, data: {items, ...flags}});
    await assert.rejects(() => handleOpsJobs(ctx, {}, res), {code: 'KB_ERROR'});
    await assert.rejects(submit, {code: 'KB_ERROR'});
    assert.equal(posts, 0);
    assert.equal(ctx.result, 'error');
    assert.equal(ctx.actions.list()[0].ok, false);
  }
  for (const flags of [{}, {success: true}, {ok: true, success: true, skipped: false, errors: []}]) {
    kb.listPublicJobs = async () => ({status: 200, data: {items, ...flags}});
    await handleOpsJobs(ctx, {}, res);
    assert.deepEqual(res.data.items, items);
    await submit();
    assert.equal(res.data.accepted, 1);
    assert.equal(res.data.completed, false);
    assert.equal(ctx.result, 'ok');
  }
  assert.equal(posts, 3);
});

test('视频复检先核验响应，再读取快照，失败和矛盾回执不能记成功', async t => {
  const {ctx,res}=fixture(t);
  ctx.actions = new ActionTracker();
  let data, reads = 0;
  const events = [];
  ctx.audit.record = event => events.push(event);
  ctx.adapters = {videoAi:{available:()=>true,repair:async()=>({status:200,data})}};
  const run = () => handleOpsVideoRecheck(ctx, Readable.from([Buffer.from('{"action":"recheck"}')]), res, {}, null, 'video-test');
  const snapshot = {mode_checks:[{ok:true}]};
  const base = {action:'recheck',state:'ok'};
  for (const flags of [{success:false},{success:false,ok:true},{success:true,ok:false},
    {success:'true'},{ok:null},{skipped:true},{rejected:true},{errors:['失败']},
    {error:{code:'TEST'}},{passed:false},{accepted:false}]) {
    data = {...base,...flags,get snapshot(){reads++;return snapshot;}};
    await assert.rejects(run, {status:502});
    assert.equal(reads,0);
    assert.equal(events.at(-1).detail.checked,0);
    assert.equal(events.at(-1).result,'error');
    assert.equal(ctx.actions.list()[0].ok,false);
  }
  for (const bad of [{...snapshot,success:false},{mode_checks:[{ok:true,success:false}]},
    {mode_checks:[{ok:true,error:'失败'}]}]) {
    data = {...base,snapshot:bad};
    await assert.rejects(run,{status:502});
    assert.equal(ctx.actions.list()[0].ok,false);
  }
  assert.ok(events.every(event=>event.result==='error'));
  for (const flags of [{},{ok:true,success:true}]) {
    data = {...base,...flags,snapshot};
    await run();
    assert.equal(res.data.passed,true);
    assert.equal(events.at(-1).result,'ok');
    assert.equal(ctx.actions.list()[0].ok,true);
  }
  data = {...base,success:true,snapshot:{mode_checks:[{ok:true},{ok:false}]}};
  await run();
  assert.equal(res.data.passed,false);
  assert.equal(events.at(-1).result,'error');
  assert.equal(ctx.actions.list()[0].ok,false);
});

test('视频复检跨会话互斥，断连与成功后均可再次手动复检', {timeout: 5000}, async t => {
  const {INSTANCE_MUTEX_ACTIONS} = await import('../src/server.mjs');
  const {ctx, res} = fixture(t);
  ctx.actions = new ActionTracker(null, {mutexActions: INSTANCE_MUTEX_ACTIONS});
  ctx.auth.requireBrowserAuth = req => ({role: 'admin', session_id: req.sessionId});
  const events = [];
  ctx.audit.record = event => events.push(event.result);
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  const good = {status: 200, data: {action: 'recheck', state: 'ok', snapshot: {mode_checks: [{ok: true}]}}};
  let calls = 0, disconnect = false;
  ctx.adapters = {videoAi: {available: () => true, async repair() {
    calls++;
    if (calls === 1) {
      started.resolve();
      await release.promise;
    }
    if (disconnect) throw new Error('上游断连');
    return good;
  }}};
  function check(sessionId, traceId) {
    const req = Readable.from([Buffer.from('{"action":"recheck"}')]);
    req.sessionId = sessionId;
    return handleOpsVideoRecheck(ctx, req, res, {}, null, traceId);
  }
  const first = check('a', 'first');
  await started.promise;
  try {
    for (const id of ['b', 'a']) {
      await assert.rejects(check(id, 'again-' + id), {status: 409, code: 'ACTION_RUNNING'});
    }
    assert.equal(calls, 1);
    assert.deepEqual(events, []);
    assert.equal(ctx.actions.list().length, 1);
  } finally {
    release.resolve();
    await first;
  }
  assert.deepEqual(events, ['ok']);
  disconnect = true;
  await assert.rejects(check('b', 'disconnected'), {status: 502});
  disconnect = false;
  await check('a', 'manual');
  assert.equal(calls, 3);
  assert.equal(res.data.passed, true);
  assert.deepEqual(events, ['ok', 'error', 'ok']);
  assert.deepEqual(ctx.actions.list().map(row => row.ok), [true, false, true]);
});
