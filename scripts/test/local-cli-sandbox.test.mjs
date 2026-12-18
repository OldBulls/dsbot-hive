import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { sandbox } from '../local-cli-sandbox.mjs';
import { runUpgradeAudit } from '../upgrade-audit.mjs';
import { secondOpinion } from '../doubao-preference.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const read=file=>fs.readFileSync(file,'utf8');
const fixture=t=>{
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'cli-home-'));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const dir=name=>fs.mkdirSync(path.join(home,name),{recursive:true}) && path.join(home,name);
  const bin=dir('bin');
  const env={PATH:bin,KB_ROOT:dir('学习 笔记'),WORKSPACE:dir('课题'),PROJECTS_ROOT:dir('作品')};
  const exe=(name,where=bin)=>fs.writeFileSync(path.join(where,name+(process.platform==='win32'?'.cmd':'')),'',{mode:0o700});
  const files={agy:'.gemini/antigravity-cli/settings.json',claude:'.claude/settings.json',codex:'.codex/config.toml',
    opencode:'.config/opencode/opencode.json',gemini:'.gemini/settings.json',grok:'.grok/settings.json'};
  for (const [key,file] of Object.entries(files)) {
    exe(key);
    dir(path.dirname(file));
    files[key]=path.join(home,file);
    fs.writeFileSync(files[key],'{}');
  }
  for (const folder of ['.agents','.claude','.codex','.dsh']) dir(folder+'/skills');
  return {home,env,files,dir,exe,run:(...args)=>sandbox(args,{env,home})};
};

test('探测六种助手，预演零写入，只读两种配置、备份、保留原文、幂等',t=>{
  const {run,files}=fixture(t);
  const source='{"other":9007199254740993123,"permissions":{"deny":["原有拒绝"],"ask":["原有询问"],"allow":["原有许可"]},"network":false}';
  fs.writeFileSync(files.agy,source);
  fs.writeFileSync(files.claude,'{"permissions":{"additionalDirectories":["./old"]}}');
  for(const args of [[],['--probe'],['--apply','--dry-run'],['--probe','--apply']]){
    const report=run(...args);
    assert.equal(report.clients.length,6);
    assert.equal(report.directories.length,7);
    assert.equal(read(files.agy),source);
    assert.ok(!report.clients.some(c=>c.backup));
    assert.doesNotMatch(JSON.stringify(report),/原有/);
  }
  const r=run('--apply');
  assert.equal(r.clients.filter(c=>c.backup).length,2);
  assert.equal(read(r.clients[0].backup),source);
  assert.ok(read(files.agy).includes('9007199254740993123'));
  const parsed=JSON.parse(read(files.agy));
  assert.equal(parsed.network,false);
  assert.deepEqual(parsed.permissions.deny,['原有拒绝']);
  assert.deepEqual(parsed.permissions.ask,['原有询问']);
  assert.deepEqual(parsed.permissions.allow,['原有许可',...r.directories.map(d=>'read_file('+d+')')]);
  const claude=JSON.parse(read(files.claude));
  assert.deepEqual(claude.permissions.additionalDirectories,['./old']);
  assert.equal(claude.permissions.allow.length,7);
  assert.ok(claude.permissions.allow.every(s=>/^Read\(\/\/.+\/\*\*\)$/.test(s)));
  for (const k of ['codex','opencode','gemini','grok']) assert.equal(read(files[k]),'{}');
  assert.ok(run('--apply').clients.every(c=>!c.backup && !c.additions.length));
});

test('只改选中版本的设置；重复键、坏配置、越界与特殊目录不写',t=>{
  const {home,dir,env,files,run}=fixture(t);
  env.CLAUDE_CONFIG_DIR=dir('second');
  const file=path.join(env.CLAUDE_CONFIG_DIR,'settings.json');
  fs.writeFileSync(file,'{}');
  const selected=run('--apply','--cli','claude');
  assert.ok(selected.clients[0].backup);
  assert.equal(read(files.claude),'{}');
  assert.equal(read(files.agy),'{}');
  const bad=['[','[]','{"permissions":null}','{"permissions":[]}','{"permissions":{"allow":"*"}}',
    '{"permissions":{"allow":[1]}}','{"permissions":{},"permissions":{}}','{"permissions":{"allow":[],"allow":[]}}'];
  for (const s of bad) {
    fs.writeFileSync(file,s);
    const [c]=run('--apply','--cli','claude').clients;
    assert.ok(c.error && !c.backup);
    assert.equal(read(file),s);
  }
  const special=dir('目录(特殊)');
  const report=run('--dry-run','--workspace',home,'--kb',special,'--projects',path.parse(home).root);
  assert.equal(report.excluded.length,3);
  assert.equal(report.directories.length,4);
  assert.throws(()=>run('--apply','--wrong'));
  assert.throws(()=>run('--apply','--cli','unknown'));
  if (process.platform!=='win32') {
    fs.unlinkSync(file);
    fs.symlinkSync(files.agy,file);
    assert.ok(run('--apply','--cli','claude').clients[0].error);
    assert.equal(read(files.agy),'{}');
  }
});

test('多版本先用终端命令，识别常见全局安装路径，目录残留不视作可执行文件',t=>{
  const {home,env,exe,dir,run,files}=fixture(t);
  const prefix=dir('npm');
  env.npm_config_prefix=prefix;
  const npmBin=process.platform==='win32'?prefix:dir('npm/bin');
  exe('doubao',npmBin);
  exe('agy',npmBin);
  const {clients}=run('--probe');
  assert.equal(clients[0].binaries[0].onPath,true);
  assert.ok(clients[0].binaries.some(b=>!b.onPath && b.file.startsWith(npmBin)));
  const pref=secondOpinion({home,env,choice:'on'});
  assert.ok(pref.installed && !pref.onPath && !pref.askInstall);
  env.PATH='';
  delete env.npm_config_prefix;
  const [agy]=run('--apply','--cli','agy').clients;
  if (!agy.binaries.length) assert.equal(read(files.agy),'{}');
  const bin=path.join(root,'scripts/doubao-preference.mjs');
  const help=spawnSync(process.execPath,[bin,'--help'],{encoding:'utf8',env:{...process.env,HOME:home,USERPROFILE:home}});
  assert.equal(help.status,0);
  assert.match(help.stdout,/仅本次/);
});

test('体检单列第二意见，偏好不影响总体结论，脚本缺失时完整性列名并给出降级提示',async t=>{
  const {home,env}=fixture(t);
  const audit=fsMod=>runUpgradeAudit({homeDir:home,skillDir:root,env,fsMod});
  const off=await audit();
  secondOpinion({home,env,choice:'on'});
  const on=await audit();
  assert.equal(off.doubaoSecondOpinion.enabled,false);
  assert.equal(on.doubaoSecondOpinion.enabled,true);
  assert.equal(on.ok,off.ok);
  assert.deepEqual(on.summary,off.summary);
  assert.ok(on.lines.some(l=>l.includes('分册33')));
  const missing='scripts/doubao-preference.mjs';
  const broken=await audit({...fs,existsSync:p=>p!==path.join(root,missing)&&fs.existsSync(p)});
  assert.equal(broken.doubaoSecondOpinion.installed,null);
  assert.equal(broken.doubaoSecondOpinion.enabled,false);
  assert.ok(broken.checks.find(c=>c.id==='skillIntegrity').evidence.missingSkillFiles.includes(missing));
});

test('工具登记、四语导航与三级全零审计门禁一致',()=>{
  const text=f=>read(path.join(root,f));
  const manifest=JSON.parse(text('versions.manifest.json'));
  for(const key of ['localCliSandbox','doubaoPreference','videoShowcase']){
    const tool=manifest.opsTooling[key];
    assert.ok(tool.optional && text('scripts/upgrade-audit.mjs').includes(tool.script));
    assert.ok(fs.existsSync(path.join(root,tool.script)));
  }
  const guide='36-local-cli-sandbox-readonly.md';
  for (const f of ['SKILL.md','README.md','README.en.md','README.ko.md','README.ja.md','references/01-env-and-model-tiering.md']) {
    assert.ok(text(f).includes(guide),f);
  }
  const roster=text('templates/bot-roster.json');
  assert.match(roster,/建议改（P2）.*全部为零.*复审/);
  for(const f of ['SKILL.md','templates/team-memory-starter.md','templates/bot-roster.json',
    'references/01-env-and-model-tiering.md','references/03-multi-bot-blueprint.md']) {
    assert.match(text(f),/P0\/P1\/P2/);
    assert.doesNotMatch(text(f),/P0\/P1(?!\/P2)/);
  }
});
