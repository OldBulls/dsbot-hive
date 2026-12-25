import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {catalog,coverageKeys,generateInventory,verifyInventory,prepareIndexUpdate,hashAt,sha,read} from '../lib/upgrade-coverage.mjs';
import {discoverTargets,preview,commitDisk,separate} from '../lib/upgrade-disk.mjs';
import {verifyEvidence,route} from '../lib/upgrade-flow.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
function write(d,f,v){
  const p=path.join(d,f);
  fs.mkdirSync(path.dirname(p),{recursive:true});
  fs.writeFileSync(p,typeof v==='string'?v:JSON.stringify(v));
}
function temp(t){
  const d=fs.mkdtempSync(path.join(os.tmpdir(),'学员 升级-'));
  t.after(()=>fs.rmSync(d,{recursive:true,force:true}));
  return d;
}
function pack(d,values,version='2.0.0'){
  const files=[];
  for(const [file,text] of Object.entries(values)){
    write(d,file,text);
    files.push({path:file,sha256:sha(text)});
  }
  write(d,'core-manifest.json',{schema:1,version,files,fileCount:files.length});
  return hashAt(d,'core-manifest.json');
}
function spacedNode(home){
  if(process.platform!=='darwin') return process.execPath;
  const file=path.join(home,'本地 Node 环境','bin','node');
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.symlinkSync(process.execPath,file);
  return file;
}
function fixture(t) {
  const home=temp(t),dir=path.join(home,'工作 台'),backup=path.join(home,'备份'),source=path.join(home,'正式版','templates','workbench-shell');
  const old=pack(dir,{'public/app.css':'旧','public/shell.js':'旧','src/lib/remove.mjs':'旧'});
  write(dir,'.workbench/installed.json',{schema:2,workbenchVersion:'2.0.0',components:{core:{coreManifestSha256:old}}});
  write(dir,'user/workbench.json',{listen:{port:48001}});
  write(dir,'public/pages/custom.js','业务');
  pack(source,{'public/app.css':'新','public/shell.js':'新','src/lib/add.mjs':'新增'});
  return {home,backup,dir,source,old};
}
test('同号补丁、同名新增、改过的退役文件均保护，无冲突项照常升级，重跑仍报冲突',t=>{
  const {dir,source,backup,old}=fixture(t);
  write(dir,'public/shell.js','我的刷新按钮');
  write(dir,'src/lib/add.mjs','本地同名');
  write(dir,'src/lib/remove.mjs','保留');
  const p=preview(dir,source);
  assert.equal(p.counts.conflict,3);
  const r=commitDisk(p,source,backup,'first');
  assert.equal(hashAt(dir,'core-manifest.json'),old);
  assert.equal(hashAt(dir,'public/app.css'),sha('新'));
  assert.equal(hashAt(dir,'public/shell.js'),sha('我的刷新按钮'));
  assert.equal(hashAt(dir,'public/pages/custom.js'),sha('业务'));
  assert.equal(read(path.join(dir,'user/workbench.json')).listen.port,48001);
  assert.equal(read(path.join(r.backup,'recovery.json')).conflicts.length,3);
  const again=preview(dir,source);
  assert.equal(again.needsWrite,false);
  assert.equal(again.ready,false);
  assert.equal(again.counts.conflict,3);
});
test('备份失败、写入中断和回滚、二次免写、时间变化',t=>{
  const {dir,source,backup}=fixture(t);
  const before=preview(dir,source);
  write(dir,'占位','文件');
  assert.throws(()=>commitDisk(before,source,path.join(dir,'占位'),'a'));
  assert.throws(()=>commitDisk(before,source,backup,'b',()=>{throw Error('中断');}),/已回滚/);
  assert.deepEqual(preview(dir,source),before);
  commitDisk(before,source,backup,'c');
  assert.ok(preview(dir,source).ready);
  write(source,'core-manifest.json',{...read(path.join(source,'core-manifest.json')),generatedAt:'明天'});
  assert.equal(preview(dir,source).needsWrite,false);
  write(dir,'.workbench/upgrade-pending.json',{});
  assert.throws(()=>preview(dir,source),/中断/);
});
test('磁盘篡改、丢失摘要与损坏清单',t=>{
  const {dir,source}=fixture(t);
  write(dir,'.workbench/installed.json',{schema:2,workbenchVersion:'2.0.0'});
  assert.equal(preview(dir,source).counts.overwrite,0);
  write(source,'public/app.css','损坏');
  assert.throws(()=>preview(dir,source),/缺损/);
  pack(source,{'public/pages/custom.js':'篡改业务'});
  assert.throws(()=>preview(dir,source),/非通用层/);
  write(source,'core-manifest.json',{schema:1,version:'2.0.0',files:[]});
  assert.throws(()=>preview(dir,source),/异常/);
});
test('核验绑定、到期、空依据及漏项',()=>{
  const ids=['role/a'],ticket={plan:'p',nonce:'n',ids,issued:Date.now(),expires:Date.now()+60000};
  const e={plan:'p',nonce:'n',items:[{id:ids[0],verified:true,source:'名单',observation:'逐项比对使用中的角色'}]};
  verifyEvidence(ticket,e,'p',ids);
  for(const wrong of [{nonce:'旧'},{plan:'旧'},{items:[]},{items:[{id:ids[0],verified:true}]}])
    assert.throws(()=>verifyEvidence(ticket,{...e,...wrong},'p',ids));
  assert.throws(()=>verifyEvidence({...ticket,expires:0},e,'p',ids));
});
test('Python 版本凭据逐目标核对，已确认但未提供实测版本也拒绝',()=>{
  const ids=['a/runtime/python','b/runtime/python'];
  const ticket={plan:'p',nonce:'n',ids,issued:Date.now(),expires:Date.now()+60000};
  const check=(second)=>verifyEvidence(ticket,{...ticket,items:ids.map((id,i)=>({
    id,verified:true,source:'合成解释器 --version',observation:i?second:'Python 3.11.17'
  }))},'p',ids);
  for(const value of ['Python 3.12.8','Python 3.13.0\r\n']) check(value);
  for(const value of ['隔离环境模拟外部核对','Python 3.11 / 3.12','Python 3.11','Python 3.12.x',
    '3.11.17','Python 2.7.18','Python 3.12.8 未安装','Python 3.11.17\nPython 3.12.8','Python 3.12.00'])
    assert.throws(()=>check(value),/Python.*b\/runtime\/python/);
});
test('多目标、缺失进度、半装、跳过与重叠保护',t=>{
  const {dir,home}=fixture(t);
  const state={skillVersion:'2.9.0',workbenchDir:dir,extraWorkbenchDirs:[dir,path.join(home,'B')],completedSteps:['s0-probe','s1-install','s2-workbench']};
  const dirs=discoverTargets({state,targets:[dir,path.join(home,'C')],homeDir:home});
  assert.equal(dirs.length,3);
  assert.equal(route(null,[]),'install');
  assert.equal(route(null,dirs),'locate');
  assert.equal(route(state,dirs),'s3-deps');
  state.completedSteps.push('s3-deps');
  state.skippedSteps=['s4-xpan','s5-team'];
  assert.equal(route(state,dirs),'s5-team');
  assert.throws(()=>route({},dirs));
  assert.throws(()=>separate([dir,path.join(dir,'B')]));
});
function release(home){
  const out=path.join(home,'正式版');
  for(const name of ['scripts','references','SKILL.md','SKILL.lock','versions.manifest.json','package.json','templates/bot-roster.json','templates/yt-dlp-watch','templates/zh-draft-polish','templates/skill-orchestrator','templates/visual-inspiration','templates/vault-skeleton','templates/private-vault-skeleton'])
    fs.cpSync(path.join(root,name),path.join(out,name),{recursive:true});
  const files=fs.readdirSync(out,{recursive:true}).filter(f=>fs.statSync(path.join(out,f)).isFile()).map(f=>f.split(path.sep).join('/'));
  const pins=coverageKeys(files,catalog(out));
  generateInventory(out,pins);
  return {out,pins};
}
test('索引回写只更新索引摘要，不接受其他文件变化或未经登记的能力',t=>{
  const {home}=fixture(t);
  const idx='docs/plugin-index/index.json';
  write(path.join(home,'正式版'),idx,{version:'旧'});
  const {out,pins}=release(home);
  const old=verifyInventory(out);
  const finish=prepareIndexUpdate(out);
  write(out,idx,{version:'新'});
  assert.throws(()=>verifyInventory(out),/发行文件/);
  const next=finish();
  assert.deepEqual(next,{...old,files:{...old.files,[idx]:hashAt(out,idx)}});
  write(out,'SKILL.md','本地修改');
  assert.throws(()=>prepareIndexUpdate(out),/发行文件/);
  const versions=read(path.join(out,'versions.manifest.json'));
  versions.components.newService={};
  write(out,'versions.manifest.json',versions);
  assert.throws(()=>generateInventory(out,pins),/未审核.*abilities/);
  const lock=read(path.join(out,'SKILL.lock'));
  lock.bundledSkills.newSkill={};
  write(out,'SKILL.lock',lock);
  assert.throws(()=>catalog(out),/随包技能未登记/);
});
test('插件包和文件安装使用相同的三份模板忽略规则',()=>{
  const base='templates/video-components/vendor/video-shotcraft/template';
  for(const dir of ['templates/vault-skeleton',base,base+'/themes']){
    const rel=dir+'/.gitignore';
    assert.match(fs.readFileSync(path.join(root,rel),'utf8'),/^!\/\.gitignore$/m);
    if(fs.existsSync(path.join(root,'scripts/upgrade-inventory.json'))){
      assert.equal(read(path.join(root,'scripts/upgrade-inventory.json')).files[rel],hashAt(root,rel));
    }
  }
});
function command(home,out,args,env={}) {
  const r=spawnSync(process.execPath,['scripts/update.mjs',...args],{cwd:out,encoding:'utf8',
    env:{HOME:home,USERPROFILE:home,DSH_HOME:path.join(home,'.dsh'),PATH:path.dirname(process.execPath),SystemRoot:process.env.SystemRoot||'',...env}});
  assert.ok(r.stdout,r.stderr);
  return {...JSON.parse(r.stdout),exit:r.status};
}
test('投影清单、原反馈预演、显式与登记目标、缺确认不写、真实授权重入',t=>{
  const {dir,home,old}=fixture(t);
  const {out,pins}=release(home);
  verifyInventory(out);
  write(out,'scripts/new-action.mjs','');
  assert.throws(()=>generateInventory(out,pins),/未审核/);
  fs.unlinkSync(path.join(out,'scripts/new-action.mjs'));
  const run=(...args)=>command(home,out,args);
  const first=run('flow','--json');
  assert.equal(first.status,'install',JSON.stringify(first));
  assert.equal(first.ok,false);
  const progress={skillVersion:'2.9.0',workbenchDir:dir,completedSteps:['s0-probe','s1-install','s2-workbench']};
  write(home,'.dsbot-hive/state.json',progress);
  write(dir,'public/shell.js','刷新按钮');
  const partial=run('flow','--json');
  assert.equal(partial.status,'resume');
  assert.equal(partial.pendingStage,'s3-deps');
  assert.equal(partial.stage,'s2-workbench');
  assert.equal(partial.targets[0].status,'incomplete');
  assert.equal(partial.afterApproval,undefined);
  progress.completedSteps.push('s3-deps','s5-team','s6-verify','s7-first-run');
  progress.skippedSteps=['s4-xpan'];
  write(home,'.dsbot-hive/state.json',progress);
  const scan=run('flow','--json');
  assert.equal(scan.targets[0].decision.reason,'manifest-sha-changed');
  assert.equal(scan.counts.conflicts,1,JSON.stringify(scan.targets[0].error));
  assert.equal(scan.stage,'review');
  assert.equal(scan.exit,1);
  assert.equal(run('apply','--target',dir,'--json').completed,false);
  assert.equal(hashAt(dir,'core-manifest.json'),old);
  assert.equal(hashAt(dir,'public/app.css'),sha('旧'));
  const applied=run(...scan.afterApproval.slice(2));
  assert.equal(applied.ok,false);
  assert.equal(applied.counts.conflicts,1);
  assert.equal(hashAt(dir,'public/app.css'),sha('新'));
  assert.equal(run(...scan.afterApproval.slice(2)).exit,2);
  assert.equal(run('flow','--json').counts.write,0);
  assert.deepEqual(read(path.join(home,'.dsbot-hive/state.json')),progress);
  write(home,'.dsbot-hive/state.json','{');
  assert.equal(run('flow','--json').exit,2);
});

import {dbStatus,verifyDb,protectMigration} from '../lib/upgrade-flow.mjs';
import {DatabaseSync} from 'node:sqlite';
import {installFromRepo,checkSkillReceipt} from '../install-skills.mjs';
test('同监听端口不能证明两个工作台，迁移不得占用另一目录',t=>{
  const {home,dir,source,backup}=fixture(t);
  const {out}=release(home),second=dir+'-v2';
  fs.cpSync(dir,second,{recursive:true});
  const state={workbenchDir:dir,extraWorkbenchDirs:[second],skillVersion:'2.9.0',completedSteps:[],skippedOptionalSteps:['obsidian-cli','cold-backup']};
  write(home,'.dsbot-hive/state.json',state);
  const result=command(home,out,['flow','--json']);
  assert.equal(result.status,'blocked');
  assert.ok(result.targets.every(x=>!x.runtimeVerified&&x.evidenceIds.some(id=>id.endsWith('/运行进程'))));
  assert.ok(result.targets.every(x=>x.abilities.some(a=>a.id.endsWith('/obsidianCli')&&a.status==='已跳过')));
  assert.ok(!result.evidenceIds.some(id=>id.endsWith('/obsidianCli')));
  const ctx={dirs:[dir,second],backup,stateFile:path.join(home,'state.json'),skillDir:source};
  assert.throws(()=>protectMigration(dir,ctx),/相同/);
  assert.throws(()=>protectMigration(dir,{...ctx,dirs:[dir]}),/已存在/);
  assert.equal(hashAt(second,'public/pages/custom.js'),sha('业务'));
  const ids=['a/运行进程','b/运行进程'],runtime=Object.fromEntries(ids.map((id,i)=>[id,{dir:ctx.dirs[i],port:3010+i,fingerprint:'x',lastWrite:1}]));
  const ticket={plan:'p',nonce:'n',ids,runtime,issued:Date.now(),expires:Date.now()+5000};
  const items=ids.map(id=>({id,...runtime[id],verified:true,pid:123,startedAt:Date.now(),source:'工具',observation:'已检查实际监听进程'}));
  assert.throws(()=>verifyEvidence(ticket,{...ticket,items},'p',ids),/同一进程/);
});
test('配置子库在预演只定位，空账、错校验和不得通过',t=>{
  const dir=temp(t),rel='data/workbench.sqlite',name='0001_init.sql';
  write(dir,'config.json',{db_path:rel});
  const pkg={files:[{path:'src/migrations/'+name,sha256:sha('sql')}]};
  assert.equal(dbStatus(dir,pkg).ok,false);
  fs.mkdirSync(path.join(dir,'data'));
  const db=new DatabaseSync(path.join(dir,rel));
  try {
    db.exec('CREATE TABLE schema_migrations(version INTEGER, name TEXT, checksum TEXT)');
    const item={database:dbStatus(dir,pkg)};
    assert.equal(item.database.status,'已定位待核');
    assert.throws(()=>verifyDb(item),/迁移未验证/);
    db.prepare('INSERT INTO schema_migrations VALUES (1,?,?)').run(name,'错');
    assert.throws(()=>verifyDb(item),/迁移未验证/);
    db.prepare('UPDATE schema_migrations SET checksum=?').run(sha('sql'));
    verifyDb(item);
    assert.equal(item.database.ok,true);
  } finally {db.close();}
});
test('仅版本变化只写元数据，发行清单删行连同文件删除也能发现',t=>{
  const {dir,source,backup,home}=fixture(t);
  commitDisk(preview(dir,source),source,backup,'first');
  write(source,'core-manifest.json',{...read(path.join(source,'core-manifest.json')),version:'2.0.1'});
  const r=preview(dir,source);
  assert.equal(r.changes,0);assert.ok(r.needsWrite);
  commitDisk(r,source,backup,'second');
  assert.ok(preview(dir,source).ready);
  write(source,'core-manifest.json',{...read(path.join(source,'core-manifest.json')),version:'2.0.0'});
  const {out}=release(home),inv=verifyInventory(out);
  const name=Object.keys(inv.files).find(f=>f.startsWith('references/20-'));
  delete inv.files[name];fs.unlinkSync(path.join(out,name));
  write(out,'scripts/upgrade-inventory.json',inv);
  assert.throws(()=>verifyInventory(out),/入口摘要/);
});
test('锁定来源、提交、实际内容三者均须一致',t=>{
  const home=temp(t),src=path.join(home,'来源'),dir=path.join(home,'技能'),entry={skill:'demo',repo:'fixture',commit:'a'.repeat(40)};
  write(src,'SKILL.md','# 示例\n测试样本');
  const result=installFromRepo(entry,src,{dir});
  assert.ok(result.ok);
  assert.ok(checkSkillReceipt(result.installed,entry));
  for(const wrong of [{repo:'other'},{commit:'b'.repeat(40)}]) assert.ok(!checkSkillReceipt(result.installed,{...entry,...wrong}));
  write(result.installed,'SKILL.md','占位');
  assert.ok(!checkSkillReceipt(result.installed,entry));
});
test('旧库配置优先，缺库时禁止误用根目录同名库或切换',t=>{
  const {home,dir}=fixture(t);
  const {out}=release(home);
  fs.unlinkSync(path.join(dir,'.workbench/installed.json'));
  write(dir,'package.json',{name:'ai-team-workbench-shell',version:'1.3.7'});
  write(dir,'rules/default-lexicon.json',{custom:true});
  pack(dir,{'src/server.mjs':'旧服务'},'1.3.7');
  write(dir,'config.json',{db_path:'missing.sqlite'});
  write(dir,'workbench.sqlite','不能当作旧库');
  write(home,'.dsbot-hive/state.json',{workbenchDir:dir,skillVersion:'2.0.0',completedSteps:[]});
  const r=command(home,out,['flow','--json']);
  assert.match(r.targets[0].error,/旧数据库缺失/);
  assert.equal(r.afterApproval,undefined);
  assert.equal(hashAt(dir,'src/server.mjs'),sha('旧服务'));
});

test('分册 18 的三条续装命令保留默认库、自定义主私库及拒绝选择',t=>{
  const guide=fs.readFileSync(path.join(root,'references/18-install-v2-stages.md'),'utf8');
  const lines=guide.split(/\r?\n/).map(s=>s.trim()).filter(s=>s.startsWith('`node "<技能目录>/scripts/init-kb-vault.mjs" '));
  assert.equal(lines.length,3);
  for(const [index,scenario] of ['默认','自定义','拒绝'].entries()){
    const home=fs.realpathSync(temp(t)),dir=path.join(home,'工作 台');
    const vaultPath=path.join(home,index?'原 主库':'kb');
    const priv=index===1?path.join(home,'原 私密库'):vaultPath+'_Private';
    const state=path.join(home,'进度 记录.json');
    const cfg=path.join(dir,'user/workbench.json');
    const choice=index===2?{noPrivateVault:true}:{privateVaultPath:priv};
    write(home,path.basename(state),{vaultPath,workbenchDir:dir,...choice});
    write(dir,'user/workbench.json',{listen:{port:48001},adapters:{kb:{mode:'obsidian-local',vaultDir:vaultPath}}});
    write(vaultPath,'00_Inbox/个人.md',scenario);
    if(index!==2) write(priv,'私密.md',scenario);
    const args=lines[index].slice(1,-1).match(/"[^"]+"|\S+/g).slice(1).map(a=>a.replaceAll('"','')
      .replace('<技能目录>',root).replace('<实际主库>',vaultPath).replace('<实际私密库>',priv)
      .replace('<工作台目录>',dir).replace('<实际进度文件>',state));
    assert.equal(path.resolve(args[0]),path.join(root,'scripts/init-kb-vault.mjs'));
    assert.ok(args.includes('--no-restart')&&!args.includes('--force'));
    for(let pass=0;pass<2;pass++){
      const r=spawnSync(process.execPath,args,{cwd:home,encoding:'utf8',
        env:{HOME:home,USERPROFILE:home,PATH:path.dirname(process.execPath),SystemRoot:process.env.SystemRoot||''}});
      assert.equal(r.status,0,r.stderr);
      const receipt=JSON.parse(r.stdout),st=read(state),wb=read(cfg);
      assert.ok(receipt.stateUpdated&&receipt.workbenchBind.ok&&!receipt.workbenchBind.restarted);
      assert.equal(st.vaultPath,vaultPath);
      assert.equal(st.privateVaultPath,choice.privateVaultPath);
      assert.equal(st.noPrivateVault,choice.noPrivateVault);
      assert.equal(wb.adapters.kb.mode,'obsidian-local');
      assert.equal(wb.adapters.kb.vaultDir,vaultPath);
      assert.equal(wb.kb.vault_dir,vaultPath);
      assert.equal(wb.listen.port,48001);
      assert.equal(fs.readFileSync(path.join(vaultPath,'00_Inbox/个人.md'),'utf8'),scenario);
      assert.ok(fs.existsSync(path.join(vaultPath,'90_System/Templates/web-clipper-default.json')));
      if(index!==2)assert.equal(fs.readFileSync(path.join(priv,'私密.md'),'utf8'),scenario);
      if(index)assert.ok(!fs.existsSync(vaultPath+'_Private')&&!fs.existsSync(path.join(home,'kb')));
    }
  }
});

test('四语首屏各一条固定口令，助手执行单全走同一只读入口',()=>{
  const pins={
    'README.md':'d97005348e9a034ae4245b0103b74a95753cf87d1bfb65e49f7603801f0bd4fc',
    'README.en.md':'de05e39fb2c3eae6538840582d09eecb22c289327abe799209b499a303732292',
    'README.ja.md':'cbce4e76e423ea918a6ec062802137b971faa47586a155343bb293d0f35ec3e8',
    'README.ko.md':'c46bbff9994043c45935caa477844a80c6f93f89f84a42de7ebf24fdd08fda85'
  };
  const load=name=>fs.readFileSync(path.join(root,name),'utf8').replaceAll('\r\n','\n');
  for(const [name,pin] of Object.entries(pins)){
    const doc=load(name);
    assert.equal(doc.split('<!-- hive-entry -->').length,2);
    const text=doc.match(/<!-- hive-entry -->\n> (.+)/)[1];
    assert.equal(sha(text),pin);
    assert.match(doc,/runtime\/python/);
    assert.match(doc,/Python 3\.11 \/ 3\.12 .*OCR/);
    assert.equal(doc.split(text).length,2);
    assert.doesNotMatch(text,/[<>{}]/);
    assert.match(doc.slice(0,6000),/node scripts\/update\.mjs flow --json/);
    assert.doesNotMatch(doc,/两段式提示词|two-stage prompt|二段階プロンプト|2단계 프롬프트|--assume-pristine|\.workbench\/installed\.json/);
  }
  const docs=fs.readdirSync(path.join(root,'references')).filter(f=>/^(00|02|08|18[ab]?|20)-.*\.md$/.test(f));
  assert.equal(docs.length,7);
  for(const f of ['SKILL.md',...docs.map(f=>'references/'+f)]){
    const doc=load(f);
    assert.match(doc.slice(0,1450),/node scripts\/update\.mjs flow --json/,f);
    assert.doesNotMatch(doc,/第[一二]段(安装)?提示词|已有 .*installed\.json.*增量升级|两段提示词/);
    if(f!=='SKILL.md') assert.ok(doc.trimEnd().split('\n').length<=150,f);
  }
  const hand=load('references/18b-prompt-stage2.md');
  assert.match(hand,/先查 list_bots、已有群、schedule_list/);
  assert.match(hand,/禁止重复创建/);
  for(const doc of [hand,load('references/18-install-v2-stages.md')]){
    assert.match(doc,/state\.workbenchDir/);
    assert.doesNotMatch(doc,/--(?:target|dest|bind-workbench) "?<总工作目录>/);
  }
});
test('同一命令跨进程接力：主助手初装、半装不复建、损坏或失联先定位、双装阻断',t=>{
  const {home,dir}=fixture(t);
  const {out}=release(home);
  const run=(...args)=>command(home,out,['flow','--json',...args]);
  const file='.dsbot-hive/state.json';
  assert.match(run().handoff.main,/原地/);
  assert.equal(run('--target',dir).status,'locate');
  write(home,file,{skillVersion:'2.9.1',completedSteps:[]});
  assert.equal(run().stage,'s0-probe');
  const state={skillVersion:'2.9.1',completedSteps:['s0-probe','s1-install','s2-workbench','s3-deps'],skippedSteps:['s4-xpan'],workbenchDir:dir};
  write(home,file,state);
  const response=run();
  assert.equal(response.status,'resume');
  assert.equal(response.pendingStage,'s5-team');
  assert.equal(response.stage,'s2-workbench');
  assert.equal(response.targets[0].status,'incomplete');
  assert.match(response.next,/恢复原服务/);
  assert.match(response.handoff.native,/同一句/);
  assert.equal(response.afterApproval,undefined);
  // 并行夹具会改变可用磁盘。分别验证读数，仍逐字段比较能力判定、计划和所有其他回执。
  const stable=r=>{
    const m=r.localTranscription.machine;
    assert.ok(m.disk===null||(Number.isFinite(m.disk)&&m.disk>=0));
    return {...r,localTranscription:{...r.localTranscription,machine:{...m,disk:null}}};
  };
  assert.deepEqual(stable(run()),stable(response));
  fs.unlinkSync(path.join(dir,'user/workbench.json'));
  assert.match(run().targets[0].next,/备份/);
  fs.unlinkSync(path.join(dir,'.workbench/installed.json'));
  write(dir,'src/server.mjs','部分安装');
  const lost=run();
  assert.equal(lost.status,'locate');
  assert.equal(lost.afterApproval,undefined);
  assert.equal(hashAt(dir,'src/server.mjs'),sha('部分安装'));
  write(home,file,{...state,workbenchDir:path.join(home,'失联')});
  assert.equal(run().status,'locate');
  write(home,file,'null');
  assert.equal(run().status,'blocked');
  fs.unlinkSync(path.join(home,file));
  write(home,'.agents/skills/ai-team-bootstrap/SKILL.md','历史');
  assert.equal(run().status,'locate');
  write(home,'.agents/skills/dsbot-hive/SKILL.md','文件系统');
  write(home,'.dsh/profiles/desktop/node_modules/dsbot-hive/SKILL.md','插件');
  assert.match(run().error,/多个技能副本/);
});

import {fork} from 'node:child_process';
import {once} from 'node:events';
import {buildCatalog,loadLock,installOne} from '../install-skills.mjs';
import {initKbVault} from '../init-kb-vault.mjs';
import {mergePlaybooks} from '../playbook-merge.mjs';
test('同一入口从旧进度到本轮复验：真实环回、隔离自测、重复无待写、旧票据失效',async t=>{
  const {home,source,dir}=fixture(t),stateFile=path.join(home,'.dsbot-hive/state.json');
  const external=path.join(home,'外置 库.sqlite');
  const configured=path.join(dir,'workbench.sqlite');
  const migration='0001_first.sql';
  const sql='SELECT 1;';
  for(const file of [configured,external]){
    const db=new DatabaseSync(file);
    db.exec('CREATE TABLE schema_migrations(version INTEGER,name TEXT,checksum TEXT)');
    if(file===configured) db.prepare('INSERT INTO schema_migrations VALUES (1,?,?)').run(migration,sha(sql));
    db.close();
  }
  const server=`import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
let probes=0;
if(process.env.ZERO){
  globalThis.main=new DatabaseSync(process.env.WORKBENCH_DB_PATH);
  main.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS checkpoint_test(x); PRAGMA wal_checkpoint(TRUNCATE)');
  if(process.env.EXTRA) {
    globalThis.extra=new DatabaseSync(process.env.WORKBENCH_DB_PATH+'-wal',{readOnly:true});
    if(extra.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='schema_migrations'").get().n) throw Error('夹具错误');
  }
} else if(process.env.WORKBENCH_DB_PATH) globalThis.db=new DatabaseSync(process.env.WORKBENCH_DB_PATH,{readOnly:true});
if(process.env.AUX) globalThis.aux=new DatabaseSync(process.env.AUX,{readOnly:true});
const s=http.createServer((req,res)=>{
  if(process.env.CLOSE) res.setHeader('Connection','close');
  res.end(JSON.stringify({ok:true,version:'2.0.0'}));
  if(process.env.BUSY&&++probes===3) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,700);
});
s.listen(Number(process.env.PORT||0),process.env.BIND||'127.0.0.1',()=>process.send?.({port:s.address().port,startedAt:Date.now()}));`;
  const files={'src/server.mjs':server,'test/basic.test.mjs':"import assert from 'node:assert/strict'; import fs from 'node:fs'; assert.ok(fs.existsSync('src/server.mjs'));"};
  for(const {path:f} of read(path.join(source,'core-manifest.json')).files) fs.unlinkSync(path.join(source,f));
  files['src/migrations/'+migration]=sql;
  const manifest=pack(source,files);
  pack(dir,files);
  write(dir,'.workbench/installed.json',{schema:2,workbenchVersion:'2.0.0',components:{core:{coreManifestSha256:manifest}}});
  const bundle=path.join(home,'正式版');
  for(const name of ['video-components','kb-copy-engine','growth-calibration'])
    fs.cpSync(path.join(root,'templates',name),path.join(bundle,'templates',name),{recursive:true});
  const {out}=release(home);
  const installedComponents={botRosterEvidenceSha256:sha('名单'),s6VerifySha256:sha('验收'),s7GroupName:'试验群'};
  const progress={skillVersion:'2.8.0',deploymentMode:'desktop',os:process.platform,workDir:path.join(home,'团队'),workbenchDir:dir,teamMode:'core5',installedComponents,
    completedSteps:['s0-probe','s1-install','s2-workbench','s3-deps','s5-team','s6-verify','s7-first-run'],skippedSteps:['s4-xpan'],skippedOptionalSteps:['cold-backup','obsidian-cli']};
  write(home,'.dsbot-hive/state.json',progress);
  const spaced=spacedNode(home);
  const launch=(port,extra={})=>fork(path.join(dir,'src/server.mjs'),[],{cwd:dir,execPath:extra.CLOSE?spaced:process.execPath,execArgv:extra.CLOSE?['--no-warnings']:[],env:{PORT:String(port),WORKBENCH_DB_PATH:external,...extra,HOME:home,USERPROFILE:home,SystemRoot:process.env.SystemRoot||''}});
  const setup=launch(0);
  const [{port}]=await once(setup,'message');
  const closing=once(setup,'exit');
  setup.kill();
  await closing;
  write(dir,'user/workbench.json',{schema:2,listen:{host:'127.0.0.1',port},adapters:{kb:{mode:'none',vaultDir:''}},depsRefreshedAt:'2026-12-15T00:00:00Z'});
  await initKbVault({vaultDir:path.join(home,'知识库'),bindWorkbenchDir:dir,stateFile,homeDir:home,restart:false,skillRoot:root});
  mergePlaybooks({skillDir:out,localDir:path.join(home,'.dsbot-hive/playbook-local'),backupDir:path.join(home,'.dsbot-hive/backups')});
  const prof='.dsh/profiles/desktop/';
  write(home,'.dsh/dsh-runtimes/dsh-primary-runtime/runtime.json',{desktopVersion:'0.3.0-rc.2'});
  write(home,prof+'package.json',{dsh:{profile:{bundles:['ds-bot']}},dependencies:{'ds-bot':'0.4.13'}});
  write(home,prof+'node_modules/ds-bot/package.json',{name:'ds-bot',version:'0.4.13'});
  write(home,'.dsh/bot/state.lock',{pid:process.pid,token:'fixture',since:Date.now()});
  write(home,'.dsh/bot/state.json',{lastSeenVersion:'0.4.13',mainBotIds:['fixture']});
  let override=[];
  const inspect=()=>command(home,out,['flow','--json',...override]);
  const offline=inspect();
  assert.equal(offline.targets[0].health.reachable,false);
  let svc=launch(port);
  t.after(()=>svc.kill());
  let [{startedAt}]=await once(svc,'message');
  const missing=inspect();
  assert.equal(missing.status,'incomplete');
  for(const e of buildCatalog(loadLock(path.join(out,'SKILL.lock'))).filter(e=>e.installable)){
    const src=path.join(home,'样本',e.skill);
    write(src,'SKILL.md','# '+e.skill+'\n本地模拟来源');
    assert.ok(installFromRepo(e,src,{dir:path.join(home,'.agents/skills')}).ok);
  }
  const gap=inspect();
  assert.equal(gap.status,'incomplete');
  assert.ok(gap.targets[0].pending.some(r=>r.id.endsWith('audit/zhDraftPolish')&&!r.optional));
  assert.equal(gap.completed,false);
  assert.equal(read(stateFile).skillVersion,'2.8.0');
  const installed=spawnSync(process.execPath,['scripts/install-skills.mjs','--only','zh-draft-polish','--json'],
    {cwd:out,encoding:'utf8',env:{HOME:home,USERPROFILE:home,DSH_HOME:path.join(home,'.dsh'),SystemRoot:process.env.SystemRoot||''}});
  assert.equal(installed.status,0,installed.stderr);
  assert.ok(JSON.parse(installed.stdout).ok);
  const scan=inspect();
  assert.ok(scan.targets[0].abilities.some(r=>r.id.endsWith('audit/zhDraftPolish')&&r.status==='已验证'&&!r.optional));
  assert.equal(scan.status,'verify',JSON.stringify(scan.targets?.[0]?.pending||scan.error));
  const request=scan=>{
    const args=scan.afterApproval.slice(2);
    const issue=command(home,out,args);
    assert.ok(issue.ticket,issue.error);
    const {plan,nonce,ids,runtime}=issue.ticket;
    const evidence={plan,nonce,items:ids.map(id=>({id,source:'模拟主助手',observation:id.endsWith('/runtime/python')?'Python 3.11.17':'隔离环境模拟外部核对',verified:true,
      ...(runtime[id]?{...runtime[id],pid:svc.pid,startedAt,dbSource:'隔离进程句柄',dbHandle:{pid:svc.pid,port,address:'127.0.0.1',databaseFiles:[fs.realpathSync(external)],file:fs.realpathSync(external),observedAt:Date.now()}}:{} )}))};
    write(home,'核验.json',evidence);
    return ()=>command(home,out,[...args,'--evidence',path.join(home,'核验.json')]);
  };
  // 配置库正确，实际进程打开了另一份空库，不能通过。
  const wrong=request(scan)();
  assert.equal(wrong.exit,2,JSON.stringify(wrong.error));
  assert.match(wrong.error,/进程|句柄/);
  assert.equal(read(stateFile).skillVersion,'2.8.0');
  // 同端口 IPv6 服务打开正确库，IPv4 健康服务实际打开空库。
  const ipv4=svc;
  t.after(()=>ipv4.kill());
  svc=launch(port,{BIND:'::1',WORKBENCH_DB_PATH:configured});
  [{startedAt}]=await once(svc,'message');
  const split=request(scan)();
  assert.equal(split.exit,2);
  assert.match(split.error,/健康.*进程/);
  assert.equal(read(stateFile).skillVersion,'2.8.0');
  const closed=Promise.all([once(ipv4,'exit'),once(svc,'exit')]);
  ipv4.kill();svc.kill();
  await closed;
  // 同一进程同时打开空业务库和已迁移辅助库。
  svc=launch(port,{AUX:configured});
  [{startedAt}]=await once(svc,'message');
  const ambiguous=request(scan)();
  assert.equal(ambiguous.exit,2);
  assert.match(ambiguous.error,/唯一业务库/);
  assert.equal(read(stateFile).skillVersion,'2.8.0');
  const restart=async extra=>{
    const ended=once(svc,'exit');
    svc.kill();
    await ended;
    svc=launch(port,extra);
    [{startedAt}]=await once(svc,'message');
  };
  fs.copyFileSync(external,configured+'-wal');
  await restart({WORKBENCH_DB_PATH:configured+'-wal',AUX:configured});
  const fake=request(scan)();
  assert.equal(fake.exit,2,fake.status);
  assert.match(fake.error,/伴随|唯一业务库/);
  assert.equal(read(stateFile).skillVersion,'2.8.0');
  // 正确配置为目录外的库，也必须单独授权，不能继承此前的确认。
  write(dir,'config.json',{db_path:external});
  const pending=inspect();
  assert.equal(pending.status,'incomplete');
  assert.equal(pending.afterApproval,undefined);
  override=pending.targets[0].database.approvalArgs;
  assert.deepEqual(override,['--runtime-db',scan.targets[0].dir,external]);
  const stopped=once(svc,'exit');
  svc.kill();
  await stopped;
  svc=launch(port);
  [{startedAt}]=await once(svc,'message');
  const actual=inspect();
  assert.equal(actual.targets[0].database.external,true);
  const submit=request(actual);
  assert.match(submit().error,/迁移未验证/);
  const db=new DatabaseSync(external);
  db.prepare('INSERT INTO schema_migrations VALUES (1,?,?)').run(migration,'错');
  assert.match(submit().error,/迁移未验证/);
  db.prepare('UPDATE schema_migrations SET checksum=?').run(sha(sql));
  db.close();
  assert.equal(read(stateFile).skillVersion,'2.8.0');
  await restart({ZERO:'1',EXTRA:'1'});
  assert.equal(fs.statSync(external+'-wal').size,0);
  const duplicate=request(inspect())();
  assert.equal(duplicate.exit,2,duplicate.status);
  assert.match(duplicate.error,/伴随|唯一业务库/);
  assert.equal(read(stateFile).skillVersion,'2.8.0');
  await restart({});
  // 在不含解释器的目录下预演。包清单通过后，仍须主助手提交 Python 版本证据。
  const bin=path.join(home,'空工具目录');
  fs.mkdirSync(bin);
  const withoutPython=command(home,out,['flow','--json',...override],{PATH:bin});
  assert.equal(withoutPython.status,'verify',withoutPython.error);
  assert.equal(withoutPython.completed,false);
  const python=withoutPython.targets[0].abilities.find(row=>row.id.endsWith('/runtime/python'));
  assert.ok(python&&!python.optional&&python.status==='待核');
  assert.ok(withoutPython.evidenceIds.includes(python.id));
  const incomplete=request(withoutPython);
  const evidence=read(path.join(home,'核验.json'));
  const item=evidence.items.find(row=>row.id===python.id);
  assert.equal(item.verified,true);
  item.observation='隔离环境模拟外部核对';
  write(home,'核验.json',evidence);
  const missingVersion=incomplete();
  assert.equal(missingVersion.exit,2);
  assert.match(missingVersion.error,/Python.*runtime\/python/);
  assert.equal(read(stateFile).skillVersion,'2.8.0');
  item.verified=false;
  item.observation='';
  write(home,'核验.json',evidence);
  const refused=incomplete();
  assert.equal(refused.exit,2);
  assert.match(refused.error,/缺少本轮核验依据.*runtime\/python/);
  assert.equal(read(stateFile).skillVersion,'2.8.0');
  const retryPlain=request(inspect());
  const plain=retryPlain();
  assert.equal(plain.status,'complete',plain.error);
  assert.equal(plain.exit,0);
  assert.equal(plain.smoke.server.healthStatus,200);
  assert.equal(plain.smoke.tests.code,0);
  assert.equal(read(stateFile).skillVersion,plain.version);
  assert.equal(retryPlain().exit,2);
  await restart({ZERO:'1',CLOSE:'1',BUSY:'1'});
  assert.equal(fs.statSync(external+'-wal').size,0);
  const zero=request(inspect())();
  assert.equal(zero.status,'complete',zero.error);
  const writer=new DatabaseSync(external);
  t.after(()=>writer.close());
  writer.exec('PRAGMA journal_mode=WAL; CREATE TABLE fixture(x)');
  await restart({CLOSE:'1'});
  assert.ok(fs.existsSync(external+'-wal')&&fs.existsSync(external+'-shm'));
  const finalSubmit=request(inspect());
  const done=finalSubmit();
  assert.equal(done.status,'complete',done.error);
  assert.equal(done.exit,0);
  assert.equal(done.smoke.server.healthStatus,200);
  assert.equal(done.smoke.tests.code,0);
  assert.equal(read(stateFile).skillVersion,done.version);
  assert.equal(finalSubmit().exit,2);
  const again=inspect();
  assert.equal(again.status,'verify');
  assert.equal(again.counts.write,0);
  assert.equal(again.completed,false);
  t.diagnostic(JSON.stringify({status:done.status,ok:done.ok,completed:done.completed,counts:done.counts,smoke:done.smoke}));
});
test('显式与登记多目标分别落盘，保留自定义和冲突，同版本缺能力仍未完成',t=>{
  const {home,dir,old}=fixture(t);
  const {out}=release(home),second=path.join(home,'第二 台');
  fs.cpSync(dir,second,{recursive:true});
  write(second,'user/workbench.json',{listen:{port:48002}});
  write(dir,'public/shell.js','我的刷新');
  const state={skillVersion:'2.9.1',workbenchDir:dir,completedSteps:['s0-probe','s1-install','s2-workbench','s3-deps','s5-team','s6-verify','s7-first-run'],skippedSteps:['s4-xpan']};
  write(home,'.dsbot-hive/state.json',state);
  const run=()=>command(home,out,['flow','--json','--target',second]);
  const scan=run();
  assert.deepEqual(scan.counts,{targets:2,write:2,conflicts:1});
  const after=command(home,out,scan.afterApproval.slice(2));
  assert.equal(after.results.length,2);
  assert.ok(after.results.every(r=>r.backup&&!r.error));
  assert.equal(after.status,'conflict');
  assert.equal(after.ok,false);
  assert.equal(hashAt(dir,'core-manifest.json'),old);
  assert.equal(hashAt(dir,'public/shell.js'),sha('我的刷新'));
  assert.equal(hashAt(second,'public/shell.js'),sha('新'));
  assert.equal(read(path.join(dir,'user/workbench.json')).listen.port,48001);
  assert.equal(read(path.join(second,'user/workbench.json')).listen.port,48002);
  assert.equal(run().counts.write,0);
  assert.deepEqual(read(path.join(home,'.dsbot-hive/state.json')),state);
});
test('模拟依赖离线与权限不足，失败不生成安装回执或覆盖已有目录',async t=>{
  const home=temp(t),dir=path.join(home,'依赖');
  const entry={repo:'fixture',commit:'b'.repeat(40),skill:'demo'};
  for(const err of ['Could not resolve host: fixture','EACCES: permission denied']){
    const gitRunner=async(args,{cwd})=>{
      if(args[0]==='init') t.after(()=>fs.rmSync(args.at(-1),{recursive:true,force:true}));
      return args[0]==='fetch'?{code:1,err}:{code:0,err:''};
    };
    const r=await installOne(entry,{dir,homeDir:home,gitRunner,retries:0});
    assert.equal(r.ok,false);
    assert.equal(fs.existsSync(path.join(dir,'demo')),false);
  }
});
test('强制安装也先验候选，个人文件、正文、链接和旧回执原样保留',t=>{
  const home=temp(t),src=path.join(home,'源'),dir=path.join(home,'技能');
  const entry={skill:'demo',repo:'fixture',commit:'a'.repeat(40)};
  write(src,'SKILL.md','原文');
  fs.mkdirSync(path.join(home,'.claude'));
  const opts={dir,homeDir:home,linkClis:true};
  const old=installFromRepo(entry,src,opts);
  const file=path.join(old.installed,'.hive-installed.json');
  const proof=fs.readFileSync(file,'utf8');
  write(old.installed,'个人.md','附加');
  write(src,'SKILL.md','新文');
  const next={...entry,commit:'b'.repeat(40)};
  const fail=installFromRepo(next,src,{...opts,force:true});
  assert.equal(fail.ok,false);
  assert.equal(fs.readFileSync(file,'utf8'),proof);
  assert.equal(hashAt(old.installed,'SKILL.md'),sha('原文'));
  assert.equal(hashAt(old.installed,'个人.md'),sha('附加'));
  for(const link of old.linked) assert.equal(fs.realpathSync(link.linkPath),fs.realpathSync(old.installed));
  fs.renameSync(path.join(old.installed,'个人.md'),path.join(home,'另存.md'));
  const replaced=installFromRepo(next,src,{...opts,force:true});
  assert.ok(checkSkillReceipt(replaced.installed,next));
  assert.ok(checkSkillReceipt(replaced.backup,entry));
});
import {selftest} from '../lib/upgrade-flow.mjs';
test('失败隔离自测保留实际退出码、未执行项与页面响应',async t=>{
  // 此用例只模拟退出码，没有随包渲染器。
  const previous=process.env.WB_CHROME_PATH;
  delete process.env.WB_CHROME_PATH;
  t.after(()=>{if(previous!==undefined) process.env.WB_CHROME_PATH=previous;});
  const home=temp(t),source=path.join(home,'正式版','templates/workbench-shell');
  for(const failTest of [true,false]){
    pack(source,{
      'test/basic.test.mjs':failTest?'throw Error("模拟单测失败")':'import "node:assert";',
      'src/server.mjs':`import http from 'node:http';
http.createServer((req,res)=>{res.statusCode=req.url==='/'?503:200;res.end('ok');}).listen(Number(process.env.PORT),'127.0.0.1');`
    });
    const {out}=release(home);
    await assert.rejects(selftest(source,verifyInventory(out)),err=>{
      assert.equal(err.smoke.scope,'隔离自测');
      assert.equal(err.smoke.tests.code,failTest?1:0);
      if(failTest) assert.equal(err.smoke.server.status,'未执行');
      else assert.deepEqual(err.smoke.server,{ok:false,homeStatus:503,healthStatus:200});
      return true;
    });
  }
});

test('旧名插件、空一代清单先定位，真实一代即便误记已装也先迁移',t=>{
  const {home,dir}=fixture(t),{out}=release(home);
  const run=(...args)=>command(home,out,['flow','--json',...args]);
  const plugin='.dsh/profiles/desktop/node_modules/ai-team-bootstrap/SKILL.md';
  write(home,plugin,'旧名');
  assert.equal(run().status,'locate');
  fs.unlinkSync(path.join(home,plugin));
  assert.equal(run().status,'locate');
  fs.rmdirSync(path.dirname(path.join(home,plugin)));
  write(home,'.dsbot-hive/state.json',{skillVersion:'2.8.0',workbenchDir:dir,completedSteps:['s0-probe','s1-install','s2-workbench']});
  fs.unlinkSync(path.join(dir,'.workbench/installed.json'));
  write(dir,'app.txt','原应用');
  const db=new DatabaseSync(path.join(dir,'workbench.sqlite'));
  db.exec('CREATE TABLE sample(x)');
  db.close();
  pack(dir,{},'1.3.7');
  const blocked=run();
  assert.equal(blocked.status,'locate');
  assert.equal(blocked.afterApproval,undefined);
  assert.equal(run('--yes','--plan',blocked.plan).exit,2);
  assert.equal(hashAt(dir,'app.txt'),sha('原应用'));
  write(dir,'package.json',{name:'ai-team-workbench-shell',version:'1.3.7'});
  write(dir,'rules/default-lexicon.json',{custom:true});
  pack(dir,{'src/server.mjs':'旧服务'},'1.3.7');
  write(dir,'src/server.mjs','不符');
  assert.equal(run().status,'locate');
  write(dir,'src/server.mjs','旧服务');
  const named={name:'ai-team-workbench-shell',version:'1.3.7'};
  const manifest={...read(path.join(dir,'core-manifest.json')),template:named.name};
  for(const [pkg,extra] of [[{...named,name:'personal'},[]],[named,[{path:'public/missing.css',sha256:sha('缺件')}]],[named,[{path:'public/app.css',sha256:sha('不匹配')}]]]){
    write(dir,'package.json',pkg);
    write(dir,'core-manifest.json',{...manifest,files:[...manifest.files,...extra],fileCount:1+extra.length});
    const refused=run();
    assert.equal(refused.status,'locate');
    assert.equal(refused.afterApproval,undefined);
    assert.equal(run('--yes','--plan',refused.plan).exit,2);
    assert.equal(hashAt(dir,'app.txt'),sha('原应用'));
    assert.equal(hashAt(dir,'src/server.mjs'),sha('旧服务'));
  }
  write(dir,'core-manifest.json',manifest);
  const prior=fs.readFileSync(path.join(home,'.dsbot-hive/state.json'));
  fs.unlinkSync(path.join(dir,'rules/default-lexicon.json'));
  const missing=run();
  assert.equal(missing.status,'locate');
  assert.equal(missing.afterApproval,undefined);
  assert.equal(run('--yes','--plan',missing.plan).exit,2);
  assert.deepEqual(fs.readFileSync(path.join(home,'.dsbot-hive/state.json')),prior);
  assert.equal(hashAt(dir,'app.txt'),sha('原应用'));
  write(dir,'rules/default-lexicon.json',{custom:true});
  const migration=run();
  assert.equal(migration.stage,'s2-workbench',JSON.stringify(migration.targets[0].error));
  assert.equal(migration.pendingStage,'s3-deps');
  assert.match(migration.next,/迁移/);
  assert.ok(migration.afterApproval);
});

test('二代拒绝可选项跨进程生效，主台不随阶段验收切换',t=>{
  const {home,dir}=fixture(t),other=path.join(home,'ai-team/workbench');
  const file=path.join(home,'.dsbot-hive/state.json');
  fs.cpSync(dir,other,{recursive:true});
  write(home,'.dsbot-hive/state.json',{skillVersion:'2.9.1',deploymentMode:'desktop',tier:'tier0',os:'linux',workbenchDir:dir,completedSteps:['s0-probe','s1-install','s2-workbench','s3-deps']});
  const ctl=(...args)=>spawnSync(process.execPath,['scripts/state-ctl.mjs',...args,'--state-file',file],{
    cwd:root,env:{HOME:home,USERPROFILE:home,DSH_HOME:path.join(home,'.dsh'),SystemRoot:process.env.SystemRoot||''},encoding:'utf8'});
  for(const step of ['obsidian-cli','cold-backup','s5-team']){
    const r=ctl('verify-and-advance','--step',step,'--allow-skip-optional','true');
    assert.equal(r.status,step==='s5-team'?1:0,r.stderr);
  }
  assert.deepEqual(read(file).skippedOptionalSteps,['obsidian-cli','cold-backup']);
  for(const step of ['s2-workbench','s3-deps','s6-verify']){
    assert.notEqual(ctl('verify-and-advance','--step',step,'--target',other).status,0);
  }
  write(home,'.dsbot-hive/state.json',{...read(file),completedSteps:['probe','host-ready','s2-workbench','s3-deps'],skippedOptionalSteps:[]});
  for(const step of ['obsidian-cli','cold-backup','s5-team']){
    const r=ctl('verify-and-advance','--step',step,'--allow-skip-optional','true');
    assert.equal(r.status,step==='s5-team'?1:0,r.stderr);
  }
  assert.deepEqual(read(file).skippedOptionalSteps,['obsidian-cli','cold-backup']);
  const prior=fs.readFileSync(file);
  const nested=path.join(dir,'子目录');
  fs.cpSync(other,nested,{recursive:true});
  for(const bad of [nested,path.join(dir,'未安装'),path.join(home,'空白')]){
    assert.notEqual(ctl('set-workbench','--dir',bad,'--confirm-change','true').status,0);
    assert.deepEqual(fs.readFileSync(file),prior);
  }
  assert.notEqual(ctl('set-workbench','--dir',other).status,0);
  assert.equal(read(file).workbenchDir,dir);
  const sum=pack(other,{'src/server.mjs':'服务'});
  write(other,'.workbench/installed.json',{schema:2,workbenchVersion:'2.0.0',components:{core:{coreManifestSha256:sum}}});
  const change=()=>ctl('set-workbench','--dir',other,'--confirm-change','true');
  const refuse=()=>{
    assert.notEqual(change().status,0);
    assert.deepEqual(fs.readFileSync(file),prior);
  };
  refuse();
  write(other,'user/workbench.json',{listen:{port:48002}});
  write(other,'.workbench/upgrade-pending.json',{});
  refuse();
  fs.unlinkSync(path.join(other,'.workbench/upgrade-pending.json'));
  fs.unlinkSync(path.join(other,'src/server.mjs'));
  refuse();
  write(other,'src/server.mjs','服务');
  assert.equal(change().status,0);
  assert.equal(read(file).workbenchDir,other);
  assert.deepEqual(read(file).extraWorkbenchDirs,[dir]);
  assert.equal(discoverTargets({state:read(file),homeDir:home}).length,2);
});

test('半装恢复服务仍有同号差异时先授权修复，旧服务不得推进建队',async t=>{
  const {home,dir,source}=fixture(t);
  const server=path.join(home,'服务.mjs');
  fs.writeFileSync(server,`import http from 'node:http';
    let version='1.9.9';
    const s=http.createServer((q,r)=>r.end(JSON.stringify({ok:true,version:version||undefined})));
    process.on('message',v=>{version=v;process.send(v)});
    s.listen(Number(process.env.PORT||0),'127.0.0.1',()=>process.send(s.address().port));`);
  const entry=path.join(dir,'src/server.mjs');
  const files=Object.fromEntries(read(path.join(source,'core-manifest.json')).files.map(f=>[f.path,fs.readFileSync(path.join(source,f.path),'utf8')]));
  pack(source,{...files,'src/server.mjs':fs.readFileSync(server,'utf8')+'\n// 新版入口'});
  const {out}=release(home);
  const spaced=spacedNode(home);
  const start=(port,file=server)=>fork(file,[],{cwd:dir,execPath:port?spaced:process.execPath,execArgv:[],env:{PORT:String(port),HOME:home,USERPROFILE:home,SystemRoot:process.env.SystemRoot||''}});
  let svc=start(0);
  t.after(()=>svc.kill());
  const [port]=await once(svc,'message');
  write(dir,'user/workbench.json',{listen:{port}});
  const state={skillVersion:'2.9.0',workbenchDir:dir,completedSteps:['s0-probe','s1-install','s2-workbench','s3-deps'],skippedSteps:['s4-xpan']};
  write(home,'.dsbot-hive/state.json',state);
  const run=()=>command(home,out,['flow','--json']);
  const first=run();
  assert.equal(first.stage,'s2-workbench');
  assert.equal(first.pendingStage,'s5-team');
  assert.ok(first.afterApproval);
  assert.match(first.next,/增量修复/);
  const applied=command(home,out,first.afterApproval.slice(2));
  assert.equal(applied.counts.write,0,applied.error);
  assert.equal(applied.stage,'s2-workbench');
  assert.match(applied.next,/版本/);
  svc.send('2.0.0');
  await once(svc,'message');
  assert.equal(run().stage,'s2-workbench');
  svc.send('');
  await once(svc,'message');
  assert.equal(run().stage,'s2-workbench');
  const confirm=(target=first.targets[0].dir)=>command(home,out,['flow','--json','--resume-pid',target,String(svc.pid)]);
  assert.notEqual(confirm().stage,'s5-team');
  const ended=once(svc,'exit');
  svc.kill();
  await ended;
  await new Promise(resolve=>setTimeout(resolve,1100));
  svc=start(port);
  await once(svc,'message');
  svc.send('');
  await once(svc,'message');
  const wrong=confirm();
  assert.equal(wrong.stage,'s2-workbench');
  assert.match(wrong.targets[0].error,/入口/);
  const stopped=once(svc,'exit');
  svc.kill();
  await stopped;
  svc=start(port,entry);
  await once(svc,'message');
  svc.send('');
  await once(svc,'message');
  const unknown=confirm(path.join(home,'未登记'));
  assert.equal(unknown.exit,2);
  assert.match(unknown.error,/未登记/);
  const verified=confirm();
  const trailing=confirm(dir+path.sep);
  assert.equal(trailing.stage,'s5-team');
  assert.equal(trailing.plan,verified.plan);
  assert.deepEqual(trailing.targets,verified.targets);
  assert.equal(verified.stage,'s5-team',verified.targets?.[0]?.error||verified.error);
  assert.equal(verified.targets[0].restart.pid,svc.pid);
  assert.deepEqual(read(path.join(home,'.dsbot-hive/state.json')),state);
});

test('统一入口按生效宿主和共享根识别单副本，双副本只读阻断',t=>{
  const {home}=fixture(t);
  const {out}=release(home);
  const shared=path.join(home,'共享 根','skills','dsbot-hive');
  const plugin=path.join(home,'宿主 根','profiles','desktop','node_modules','dsbot-hive');
  const local=path.join(home,'宿主 根','skills','dsbot-hive');
  const run=dir=>command(home,dir,['flow','--json'],{DSH_HOME:'~/宿主 根',DSH_AGENTS_HOME:'~\\共享 根'});
  write(home,'.dsh/profiles/desktop/node_modules/dsbot-hive/SKILL.md','停用');
  write(home,'.agents/skills/dsbot-hive/SKILL.md','停用');
  fs.cpSync(out,shared,{recursive:true});
  assert.equal(run(shared).source,'filesystem');
  fs.cpSync(out,plugin,{recursive:true});
  const snapshot=()=>fs.readdirSync(home,{recursive:true}).sort().map(rel=>
    fs.statSync(path.join(home,rel)).isFile()?[rel,hashAt(home,rel.split(path.sep).join('/'))]:[rel]);
  const before=snapshot();
  for(const dir of [shared,plugin]){
    const r=run(dir);
    assert.equal(r.exit,2);
    assert.match(r.error,/多个技能副本/);
  }
  assert.deepEqual(snapshot(),before);
  fs.rmSync(shared,{recursive:true});
  assert.equal(run(plugin).source,'dsh-plugin');
  fs.cpSync(out,local,{recursive:true});
  assert.match(run(plugin).error,/多个技能副本/);
  fs.rmSync(plugin,{recursive:true});
  assert.equal(run(local).source,'filesystem');
});

test('公开检出规则覆盖全部文本，清单仍拒绝实际字节变化',t=>{
  const attr=path.join(root,'.gitattributes');
  if(fs.existsSync(attr)) assert.match(fs.readFileSync(attr,'utf8'),/^\* text=auto eol=lf$/m);
  const {out}=release(fixture(t).home);
  fs.appendFileSync(path.join(out,'SKILL.lock'),'\r\n');
  assert.throws(()=>verifyInventory(out),/发行文件/);
});

test('隔离自测只传明确指定的渲染器，保留临时用户目录',async t=>{
  const {runSelfTest}=await import('../upgrade-workbench.mjs');
  const home=temp(t),target=path.join(home,'项目');
  const name=process.platform==='win32'?'chrome-headless-shell.exe':'chrome-headless-shell';
  const file=path.join(home,name);
  // 不再把四字节文件当成可用程序。真实透传在有完整投影和指定程序时逐项验证。
  const configured=process.env.WB_CHROME_PATH;
  const bundled=path.join(root,'templates/workbench-shell');
  const real=configured && fs.existsSync(path.join(root,'scripts/upgrade-inventory.json'));
  const magic={darwin:'cffaedfe',win32:'4d5a0000',linux:'7f454c46'}[process.platform];
  fs.writeFileSync(file,Buffer.from(magic,'hex'));
  fs.chmodSync(file,0o700);
  for(const name of ['icudtl.dat','headless_lib_data.pak']) write(home,name,'配套资源占位');
  const env={WB_CHROME_PATH:file,WB_INSTANCE_DIR:'禁止继承',CHROME_PATH:'禁止继承'};
  for(const [k,v] of Object.entries(env)){
    const old=process.env[k];
    t.after(()=>{if(old===undefined) delete process.env[k];else process.env[k]=old;});
    process.env[k]=v;
  }
  await assert.rejects(runSelfTest(target,{isolatedHome:home}),/渲染|独立无头/);
  delete process.env.WB_CHROME_PATH;
  if (real) {
    const {checkRenderChain}=await import('../lib/render-policy.mjs');
    checkRenderChain(bundled,true);
    fs.cpSync(bundled,target,{recursive:true,filter:f=>path.dirname(f)!==path.join(bundled,'test') ||
      path.basename(f)==='m115-w369-cover-cli.test.mjs' || !f.endsWith('.test.mjs')});
    process.env.WB_CHROME_PATH=configured;
  }
  write(target,'test/renderer.test.mjs',`
    import assert from 'node:assert/strict';
    assert.equal(process.env.WB_CHROME_PATH,${real?JSON.stringify(fs.realpathSync.native(configured)):'undefined'});
    assert.equal(process.env.CHROME_PATH,undefined);
    assert.equal(process.env.HOME,${JSON.stringify(home)});
    assert.equal(process.env.WB_INSTANCE_DIR,undefined);
  `);
  const result=await runSelfTest(target,{isolatedHome:home});
  assert.equal(result.report.tests.ok,true,result.report.tests.tail);
});

test('升级入口到全量子进程和健康检查只传安全环境，清空后仍能执行模拟，错误配置提前停止',async t=>{
  const home=temp(t),source=path.join(home,'正式版','templates/workbench-shell');
  const keys=['WB_CHROME_PATH','CHROME_PATH','PLAYWRIGHT_BROWSERS_PATH','WB_REAL_RENDER_OK'];
  for(const key of keys) {
    const old=process.env[key];
    t.after(()=>{if(old===undefined) delete process.env[key];else process.env[key]=old;});
    if(key==='WB_CHROME_PATH') delete process.env[key];
    else process.env[key]=process.execPath;
  }
  const check=`import assert from 'node:assert/strict';
    assert.equal(process.env.HOME,process.env.TMPDIR);
    assert.equal(process.env.HOME,process.env.USERPROFILE);
    assert.equal(process.env.CI,'1');
    for(const key of ${JSON.stringify(keys)}) assert.equal(process.env[key],undefined);`;
  pack(source,{
    'test/env.test.mjs':check,
    'src/server.mjs':check+`
    import http from 'node:http';
    http.createServer((req,res)=>res.end('ok')).listen(Number(process.env.PORT),'127.0.0.1');`
  });
  const {out}=release(home),inventory=verifyInventory(out);
  const result=await selftest(source,inventory);
  assert.ok(result.tests.ok);
  assert.deepEqual(result.server,{ok:true,homeStatus:200,healthStatus:200});
  process.env.WB_CHROME_PATH=process.execPath;
  await assert.rejects(selftest(source,inventory),/独立无头/);
});

test('同版本替换封面测试的提交不能通过索引检查，保留本体及发行文件',async t=>{
  const home=temp(t),source=path.join(home,'正式版','templates','workbench-shell');
  const rel='test/m115-w369-cover-cli.test.mjs';
  pack(source,{[rel]:'// 原始测试\n'});
  write(path.join(home,'正式版'),'docs/plugin-index/index.json',{version:'旧'});
  const {out}=release(home);
  const {buildIndexObject,checkExistingIndex}=await import('../build-plugin-index.mjs');
  const {execFileSync}=await import('node:child_process');
  const git=(...args)=>execFileSync('git',['-c','core.autocrlf=false','-c','user.name=Test',
    '-c','user.email=test@example.com','-c','commit.gpgsign=false',...args],
    {cwd:out,encoding:'utf8',env:{HOME:home,PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,
      GIT_CONFIG_NOSYSTEM:'1',GIT_ALLOW_PROTOCOL:'file'}}).trim();
  write(out,'.gitignore','');
  git('init','-q');
  git('add','-f','.');
  git('commit','-qm','原本体');
  write(source,rel,'// 同版本另一份母版\n');
  git('add','.');
  git('commit','-qm','另一份本体');
  const commit=git('rev-parse','HEAD');
  write(source,rel,'// 原始测试\n');
  verifyInventory(out);
  const outDir=path.join(home,'索引');
  write(outDir,'icons/dsbot-hive.svg','<svg/>');
  write(outDir,'index.json',buildIndexObject({repoRoot:out,commit,publishTimestamp:1800000000}));
  const files=['docs/plugin-index/index.json','scripts/update.mjs','scripts/upgrade-inventory.json'];
  const before=files.map(f=>hashAt(out,f));
  assert.throws(()=>checkExistingIndex({repoRoot:out,outDir}),/source.commit.*m115-w369-cover-cli/);
  assert.throws(()=>checkExistingIndex({repoRoot:out,outDir,checkGit:false}),/必须核验/);
  assert.deepEqual(files.map(f=>hashAt(out,f)),before);
});

test('四语入口、手动退路与恢复验收可定位，自动安装表与锁表一致',()=>{
  const lock=JSON.parse(fs.readFileSync(path.join(root,'SKILL.lock'),'utf8'));
  const auto=lock.sources.filter(s=>s.install?.autoInstall)
    .flatMap(s=>s.skills.filter(k=>!k.excluded).map(k=>k.name)).sort();
  for(const file of ['README.md','README.en.md','README.ja.md','README.ko.md']){
    const doc=fs.readFileSync(path.join(root,file),'utf8').replaceAll('\r\n','\n');
    if(file==='README.md'){
      assert.equal(doc.split('\n')[23],'## 🚀 一句话安装、续装与升级');
      assert.equal(doc.split('\n')[27],'<!-- hive-entry -->');
    }
    const ids=[...doc.matchAll(/<a id="([^"]+)"/g)].map(m=>m[1]);
    for(const [,heading] of doc.matchAll(/^#+ (.+)$/gm))
      ids.push(heading.toLowerCase().replace(/[^\p{L}\p{M}\p{N}_ -]/gu,'').replaceAll(' ','-'));
    for(const [,id] of doc.matchAll(/(?:href="#|\]\(#)([^")]+)/g))
      assert.equal(ids.filter(x=>x===decodeURIComponent(id)).length,1,file+' #'+id);
    for(const token of ['#hive-start','#hive-verify','afterApproval','recovery.json','vault-backup.mjs',
      'status=complete','--list','zh-draft-polish','04c-','08-','14-','16-','18-','20-'])
      assert.ok(doc.includes(token),file+' '+token);
    const rows=doc.split('\n').filter(line=>line.endsWith('| A |'));
    const listed=rows.flatMap(row=>Array.from(row.split('|')[1].matchAll(/`([^`]+)`/g),m=>m[1]));
    assert.deepEqual(listed.sort(),auto,file);
  }
});
