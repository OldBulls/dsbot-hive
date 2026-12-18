import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../doubao-login-qr.mjs', import.meta.url));
const root = path.dirname(path.dirname(script));
test('豆包第二意见仅作可选复核，导航、材料和安全提示齐全', () => {
  const name = '33-doubao-cli-second-opinion.md';
  const read = file => fs.readFileSync(path.join(root,file),'utf8');
  for (const file of ['SKILL.md','README.md','README.en.md','README.ja.md','README.ko.md',
    'references/25-director-cut-studio.md','references/28-video-flywheel-and-ab-roll-guide.md','scripts/upgrade-audit.mjs']) {
    assert.ok(read(file).includes(name),file);
  }
  const guide = read('references/'+name);
  for (const part of ['默认关闭','不进入任何门禁','主链路为准','逐帧审看','涉密','60 秒','doubao login --qr=png',
    'doubao-login-qr.mjs','auth status --verify','seed-2-2-preview','--model 9','large-v3','hook.jpg','overview.jpg',
    'ASR 有错字请勿当原文','result.content','不确定项','±1–2 秒','允许所有操作']) assert.ok(guide.includes(part),part);
  const help = spawnSync(process.execPath,[script,'--help'],{encoding:'utf8'});
  assert.equal(help.status,0);
  assert.match(help.stdout,/Ctrl\+C/);
});

async function start(t,mode) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'doubao-test-'));
  const file = path.join(dir,process.platform === 'win32' ? 'node_modules/@bytedance/doubao-cli/scripts/run.cjs' : 'doubao');
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file,`#!/usr/bin/env node
const fs = require('node:fs'), mode=process.env.MOCK_MODE;
console.error('PRIVATE_TEST_MARKER');
console.log('PRIVATE_TEST_MARKER');
const args=process.argv.slice(2).join(' ');
if(args==='auth status --verify'){
  console.log(mode==='denied'?'未通过验证':'登录成功，账号已通过验证');
} else if(args==='login --qr=png') {
  if(mode==='denied') process.exit(0);
  const first=!fs.existsSync('a.png');
  const name=first?'a.png':'b.png';
  fs.writeFileSync(name,Buffer.from('89504e470d0a1a0a'+(first?'01':'02'),'hex'));
  const p=require('node:path').resolve(mode==='bad'?'missing.png':name);
  process.stdout.write('QR_IM');
  setTimeout(()=>console.log('AGE='+p),20);
  setTimeout(()=>process.exit(first?1:0),1200);
} else process.exit(2);
`,{mode:0o700});
  const child=spawn(process.execPath,[script],{cwd:dir,env:{...process.env,MOCK_MODE:mode,
    PATH:dir+path.delimiter+path.dirname(process.execPath)},stdio:['ignore','pipe','pipe']});
  const exit=once(child,'close');
  let log='';
  for (const stream of [child.stdout,child.stderr]) stream.on('data',buf=>{log+=buf});
  t.after(async()=>{
    if(child.exitCode===null) child.kill();
    await exit;
    fs.rmSync(dir,{recursive:true,force:true});
    assert.ok(!log.includes('PRIVATE_TEST_MARKER')&&!log.includes('.png'));
  });
  for(let i=0;i<100;i++){
    const url=log.match(/http:\/\/127\.0\.0\.1:\d+\/[a-f0-9-]+\//)?.[0];
    if(url) return {url,exit};
    await sleep(50);
  }
  assert.fail('未启动本机服务');
}
async function waitStatus(url,check) {
  for(let i=0;i<150;i++){
    const s=await (await fetch(url+'status')).json();
    if(check(s)) return s;
    await sleep(50);
  }
  assert.fail('未收到预期状态');
}
test('扫码页仅本机可读，换码后旧图失效，二次验证成功才退出', async t=>{
  const {url,exit}=await start(t,'ok');
  const page=await fetch(url);
  assert.match(await page.text(),/登录成功 ✓/);
  assert.equal(page.headers.get('cache-control'),'no-store');
  assert.equal((await fetch(url,{headers:{Origin:'https://example.invalid'}})).status,403);
  assert.equal((await fetch(new URL('/',url))).status,404);
  for(const n of [1,2]){
    await waitStatus(url,s=>s.ready&&s.n===n);
    const r=await fetch(url+'image/'+n);
    assert.equal(r.headers.get('content-type'),'image/png');
    assert.equal(Buffer.from(await r.arrayBuffer()).at(-1),n);
    if(n===2) assert.equal((await fetch(url+'image/1')).status,404);
  }
  assert.equal((await waitStatus(url,s=>s.done)).ok,true);
  assert.equal((await fetch(url+'image/2')).status,404);
  assert.equal((await exit)[0],0);
});
for(const mode of ['bad','denied']) test('图片读取或账号验证失败时关闭服务 '+mode, async t=>{
  const {url,exit}=await start(t,mode);
  assert.equal((await waitStatus(url,s=>s.done)).ok,false);
  assert.equal((await fetch(url+'image/1')).status,404);
  assert.equal((await exit)[0],1);
});

test('第二意见仅按明确偏好启用，单次授权不跨片，未安装时先询问', async t => {
  const {secondOpinion} = await import('../doubao-preference.mjs');
  const home = fs.mkdtempSync(path.join(os.tmpdir(),'opinion-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const get = choice => secondOpinion({home,env:{PATH:''},choice});
  assert.ok(get().ask && !get().enabled && !get().installed);
  assert.deepEqual(fs.readdirSync(home),[]);
  assert.ok(get('once').askInstall && get().ask && !get().enabled);
  assert.ok(!get('skip').enabled && get().ask);
  assert.ok(get('on').enabled && get().enabled && !get().ask);
  assert.ok(!get('never').enabled && !get().ask);
  get('unset');
  assert.ok(get().ask);
  assert.throws(()=>get('unknown'));
  fs.writeFileSync(path.join(home,process.platform==='win32'?'doubao.cmd':'doubao'),'',{mode:0o700});
  assert.ok(secondOpinion({home,env:{PATH:home}}).installed);
});
