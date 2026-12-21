import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {initKbVault} from '../init-kb-vault.mjs';
import {runUpgradeAudit} from '../upgrade-audit.mjs';

function fixture(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'保护 演练-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return name=>path.join(dir,name);
}
test('只备份指定来源，恢复到新目录核对，已存在、漏件、损坏和嵌套拒绝', t=>{
  const f=fixture(t);
  const run=(status,...args)=>{
    const r=spawnSync(process.execPath,[path.join(import.meta.dirname,'../vault-backup.mjs'),...args],{encoding:'utf8'});
    assert.equal(r.status,status,r.stderr);
    return JSON.parse(r.stdout||r.stderr);
  };
  const sources=['vault','private','state','workbench','host'];
  const opts=[];
  for (const name of sources) {
    if(name!=='state')fs.mkdirSync(f(name));
    fs.writeFileSync(f(name==='state'?name:name+'/内容.md'),name);
    opts.push('--'+name,f(name));
  }
  const dest=f('快照');
  run(1,'create',...opts,'--out',f('vault/目录'));
  run(1,'create',...opts,'--out',f('host'));
  const result=run(0,'create',...opts,'--out',dest);
  assert.equal(result.files,5);
  assert.deepEqual(result.counts,{vault:1,private:1,state:1,workbench:1,host:1});
  fs.mkdirSync(f('empty'));
  run(1,'create','--vault',f('empty'),'--out',f('no-copy'));
  assert.deepEqual(result.excluded,[]);
  run(0,'verify','--from',dest);
  run(1,'restore','--from',dest,'--out',f('vault'));
  assert.equal(run(0,'restore','--from',dest,'--out',f('还原')).restored,true);
  for(const name of sources)assert.equal(fs.readFileSync(f('还原/'+(name==='state'?name:name+'/内容.md')),'utf8'),name);
  fs.writeFileSync(f('快照/data/vault/内容.md'),'fault');
  run(1,'restore','--from',dest,'--out',f('拒绝'));
  assert.ok(!fs.existsSync(f('拒绝')));
  fs.rmSync(f('快照/data/state'));
  run(1,'verify','--from',dest);
  const partial=run(0,'create','--vault',f('vault'),'--out',f('独立'));
  assert.deepEqual(partial.excluded,['private','state','workbench','host']);
});
test('未绑定、同版空镜像、骨架和私密库缺项分别识别',async t=>{
  const f=fixture(t), stateFile=f('state.json'),vaultDir=f('vault');
  fs.writeFileSync(stateFile,JSON.stringify({skillVersion:'2.10.0',workDir:f('')}));
  await initKbVault({vaultDir,stateFile,restart:false,homeDir:f('')});
  fs.mkdirSync(f('pb/_official'),{recursive:true});
  fs.writeFileSync(f('pb/.sync.json'),JSON.stringify({lastSyncedSkillVersion:'2.10.0'}));
  fs.writeFileSync(f('pb/INDEX.md'),'空');
  const audit=async()=> (await runUpgradeAudit({homeDir:f(''),stateFile,playbookLocalDir:f('pb'),
    env:{DSH_HOME:f('host')},probeHealth:false,runCmd:()=>({status:1,stdout:'',stderr:''}),isPidAlive:()=>false})).checks;
  const before=await audit();
  for(const key of ['knowledgeBase','playbookIntegration']) assert.notEqual(before.find(c=>c.id===key).status,'ok');
  for (const file of ['vault/90_System/Protocols','vault/00_Inbox/_Conflicts','vault/90_System/Templates/source.md','vault_Private/10_Wiki'])
    fs.rmSync(f(file),{recursive:true});
  const after=(await audit()).find(c=>c.id==='knowledgeBase');
  assert.equal(after.status,'missing');
  for(const name of ['90_System/Protocols','00_Inbox/_Conflicts','私密库/10_Wiki'])assert.ok(after.evidence.missingVaultDirs.includes(name));
  assert.ok(after.evidence.missingVaultFiles.includes('90_System/Templates/source.md'));
});
