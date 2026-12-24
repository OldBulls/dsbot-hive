import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {checkRenderChain,shellPath,testEnv,verifyRenderResult} from '../lib/render-policy.mjs';
import {runSelfTest} from '../upgrade-workbench.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const shell=process.platform==='win32'?'chrome-headless-shell.exe':'chrome-headless-shell';
function fixture(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'无头策略-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test('空环境和其他浏览器变量不启用真实渲染，显式错误配置拒绝回退',t=>{
  const home=fixture(t);
  for(const env of [{},{CHROME_BIN:process.execPath,CHROME_PATH:process.execPath,
    CHROMIUM_PATH:process.execPath,PUPPETEER_EXECUTABLE_PATH:process.execPath,
    WB_INSTANCE_DIR:home,WB_REAL_RENDER:'1',NODE_OPTIONS:'--version'}]){
    const clean=testEnv(home,env);
    assert.equal(clean.HOME,home);
    assert.equal(clean.USERPROFILE,home);
    assert.equal(clean.TMPDIR,home);
    for(const key of [...Object.keys(env),'WB_CHROME_PATH']) assert.equal(clean[key],undefined);
    assert.throws(()=>shellPath(clean));
  }
  for(const bad of [shell,path.join(home,shell),process.execPath,home]){
    assert.throws(()=>testEnv(home,{WB_CHROME_PATH:bad}));
  }
  const file=path.join(home,shell);
  if(process.platform!=='win32'){
    fs.symlinkSync(process.execPath,file);
    assert.throws(()=>shellPath({WB_CHROME_PATH:file}));
    fs.unlinkSync(file);
  }
  fs.writeFileSync(file,'缺配套文件');
  assert.throws(()=>shellPath({WB_CHROME_PATH:file}));
  for(const name of ['icudtl.dat','headless_lib_data.pak']) fs.writeFileSync(path.join(home,name),'资源');
  fs.chmodSync(file,0o700);
  assert.throws(()=>shellPath({WB_CHROME_PATH:file}));
});

test('D-5: win32 testEnv 回填 SystemRoot 且子 node 可启动；POSIX 保持空',t=>{
  const home=fixture(t);
  const env=testEnv(home,{});
  if(process.platform==='win32'){
    assert.ok(env.SystemRoot && env.SystemRoot.length>0,'win32 SystemRoot 非空');
    const r=spawnSync(process.execPath,['-e','0'],{env,timeout:20000});
    assert.equal(r.status,0,String(r.stderr||''));
  }else{
    assert.equal(env.SystemRoot,'');
  }
});

test('旧母版在加载任何工作台用例之前被拒绝',async t=>{
  const dir=fixture(t),testDir=path.join(dir,'test');
  fs.mkdirSync(testDir);
  const marker=path.join(dir,'ran');
  fs.writeFileSync(path.join(testDir,'m115-w369-cover-cli.test.mjs'),
    "import fs from 'node:fs';fs.writeFileSync('ran','不得执行')");
  assert.throws(()=>checkRenderChain(dir,true));
  await assert.rejects(runSelfTest(dir,{isolatedHome:dir}),/渲染/);
  assert.equal(fs.existsSync(marker),false);
});

test('两个独立出图模板在空环境和无效路径下均拒绝自动选择浏览器',t=>{
  const home=fixture(t);
  fs.writeFileSync(path.join(home,'card-3x4.html'),'<h1>离线</h1>');
  const script=path.join(home,shell);
  fs.writeFileSync(script,'#!/bin/sh\nexit 0',{mode:0o700});
  for (const f of ['icudtl.dat','headless_lib_data.pak']) fs.writeFileSync(path.join(home,f),'资源');
  const tripwire=path.join(home,'guard.cjs');
  fs.writeFileSync(tripwire,`
    const cp=require('node:child_process');
    for(const method of ['spawn','spawnSync','exec','execSync','execFile','execFileSync','fork'])
      cp[method]=()=>process.exit(94);
    require('node:module').syncBuiltinESMExports();
  `);
  for(const name of ['poster-starter/render-2x.mjs','video-components/vendor/video-shotcraft/template/scripts/build-palette-assets.cjs']){
    for(const extra of [{},{WB_CHROME_PATH:script},{CHROME_BIN:process.execPath,SHOTCRAFT_BROWSER:process.execPath,WB_CHROME_PATH:process.execPath}]){
      const r=spawnSync(process.execPath,['--require',tripwire,path.join(root,'templates',name)],{
        cwd:home,env:{...testEnv(home,{}),...extra},encoding:'utf8',timeout:5000,
      });
      assert.equal(r.status,1,r.stderr);
      assert.match(r.stderr,/独立/);
      assert.ok(!fs.existsSync(path.join(home,'output-2x.png')));
    }
  }
});

test('发行须本轮专项成功并核实全部实图，跳过、信号中断和零退出码空回执都不算通过',()=>{
  const receipt=count=>[...Array.from({length:count},(_,i)=>'ok '+(i+1)+' - 案例'),
    'WB_REAL_RENDER_OK 12/12','# tests '+count,'# pass '+count,'# fail 0',
    '# cancelled 0','# skipped 0','# todo 0'].join('\n');
  const stdout=receipt(17);
  const good={status:0,stdout};
  assert.deepEqual(verifyRenderResult(good),{ok:true,tests:17,rendered:12,skipped:0});
  for(const bad of [{status:1},{signal:'SIGKILL'},{error:Error('超时')},{stdout:''},
    {stdout:receipt(15)},{stdout:receipt(16)},
    ...['tests 17','pass 17','skipped 0','fail 0','cancelled 0','todo 0','12/12'].map(key=>
      ({stdout:stdout.replace(key,'缺项')}))]) {
    assert.throws(()=>verifyRenderResult({...good,...bad}),/专项未通过/);
  }
});

test('发行索引在环境清空或路径错误时均阻断，禁止生成索引文件',t=>{
  const home=fixture(t),out=path.join(home,'索引');
  for (const extra of [{},{WB_CHROME_PATH:process.execPath}]) {
    const env={...testEnv(home,{}),...extra,WB_REAL_RENDER_OK:'12/12'};
    const result=spawnSync(process.execPath,[path.join(root,'scripts/build-plugin-index.mjs'),
      '--commit','a'.repeat(40),'--timestamp','1800000000','--out',out],{
      cwd:home,env,encoding:'utf8',timeout:10000,
    });
    assert.equal(result.status,1,result.stderr);
    assert.match(result.stderr,/独立无头/);
    assert.equal(fs.existsSync(out),false);
  }
});

test('独立程序只剩架构头且两个资源均为占位时，体检及自测预检在启动前拒绝', t=>{
  const home=fixture(t), file=path.join(home,shell);
  const header=process.platform==='win32'?'4d5a9000':process.platform==='darwin'?'cffaedfe':'7f454c46';
  fs.writeFileSync(file,Buffer.from(header,'hex'),{mode:0o700});
  for(const name of ['icudtl.dat','headless_lib_data.pak']) fs.writeFileSync(path.join(home,name),'占位文件');
  const env={WB_CHROME_PATH:file};
  assert.throws(()=>shellPath(env));
  assert.throws(()=>testEnv(home,env));
});
