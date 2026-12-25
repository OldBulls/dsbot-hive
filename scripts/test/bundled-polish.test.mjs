import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyPolish, NAME, polishLinks} from '../lib/bundled-polish.mjs';
import {copyTree} from '../lib/copy-tree.mjs';
import {runUpgradeAudit} from '../upgrade-audit.mjs';
import {createDsbotHiveSkillProvider} from '../../index.mjs';
import {pathToFileURL} from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = file => fs.readFileSync(path.join(root,file), 'utf8');
const clients = ['.agents','.claude','.codex','.dsh','.opencode'];

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), '中文 审校入口 '));
  t.after(() => fs.rmSync(home,{recursive:true, force:true}));
  const env = {...process.env, HOME: home, USERPROFILE: home, DSH_HOME: path.join(home,'.dsh')};
  delete env.DSH_AGENTS_HOME;
  for (const client of clients.slice(1)) fs.mkdirSync(path.join(home,client));
  const cli = (...args) => spawnSync(process.execPath, ['scripts/install-skills.mjs',...args],
    {cwd:root, encoding:'utf8',env});
  const audit = async () => (await runUpgradeAudit({homeDir:home,env,skillDir:root}))
    .checks.find(c => c.id === 'zhDraftPolish');
  return {home, env, cli, audit, links: clients.map(c => path.join(home,c,'skills',NAME))};
}

test('随包九文件和受审指纹一致，清单独立，预演不落盘', t => {
  const {cli,home} = fixture(t);
  const pkg = verifyPolish(root);
  assert.equal(pkg.files.length,9);
  assert.equal(pkg.sha256,'77d5cb429c2eedce4f0d558f1bc121d8ca34913cca7a2c497fb81f1282d36633');
  const list = JSON.parse(cli('--list','--json').stdout);
  assert.deepEqual(list.bundled,[NAME,'skill-orchestrator','yt-dlp-watch','visual-inspiration']);
  assert.equal(list.autoInstallable.length,18);
  const result = cli('--all','--dry-run');
  assert.equal(result.status,0,result.stderr);
  assert.ok(result.stdout.includes(NAME));
  assert.deepEqual(fs.readdirSync(home).sort(), clients.slice(1).sort());
});

test('新装和跨版本补漏都可由各端读取，保留个人文件，多次补链幂等', async t => {
  const {cli,home,audit,links} = fixture(t);
  const user = path.join(home,'.agents','skills','个人笔记','SKILL.md');
  fs.mkdirSync(path.dirname(user),{recursive:true});
  const original = '---\nname: "个人 笔记"\ndescription: 个人技能\n---\n个人改过的内容。';
  fs.writeFileSync(user,original);
  const pre = await audit();
  assert.equal(pre.status,'missing');
  assert.match(pre.fix,/--only zh-draft-polish/);
  assert.ok(!fs.existsSync(links[0]));
  const install = () => {
    const result = cli('--only',NAME,'--json');
    assert.equal(result.status,0,result.stderr);
    assert.equal(JSON.parse(result.stdout).ok,true);
  };
  install();
  const ids = links.map(link => fs.lstatSync(link).ino);
  install();
  assert.deepEqual(links.map(link => fs.lstatSync(link).ino),ids);
  fs.unlinkSync(links[3]);
  assert.equal((await audit()).status,'missing');
  install();
  assert.equal((await audit()).status,'ok');
  assert.ok(fs.lstatSync(links[0]).isDirectory());
  for (const link of links) {
    assert.equal(fs.realpathSync(link),fs.realpathSync(links[0]));
    assert.match(fs.readFileSync(path.join(link,'SKILL.md'),'utf8'),/^name: zh-draft-polish$/m);
    const res = spawnSync(process.execPath,['scripts/polish.mjs','scan','口播','examples/短.md'],
      {cwd:link,encoding:'utf8'});
    assert.equal(res.status,0,res.stderr);
    assert.ok(JSON.parse(res.stdout).template.decisions.length);
  }
  assert.equal(fs.readFileSync(user,'utf8'),original);
});

test('同名目录、错链和断链均保留，不因强制选项写入其他入口', async t => {
  const {cli,home,links,audit} = fixture(t);
  const own = links[3];
  fs.mkdirSync(own,{recursive:true});
  fs.writeFileSync(path.join(own,'SKILL.md'),'定制稿');
  const conflict = async () => {
    const r = cli('--only',NAME,'--force','--json');
    assert.equal(r.status,1);
    assert.equal(JSON.parse(r.stdout).conflict,true);
    assert.equal((await audit()).status,'misconfigured');
    assert.ok(!fs.existsSync(links[0]));
  };
  await conflict();
  const moved = path.join(home,'个人副本');
  fs.renameSync(own,moved);
  fs.symlinkSync(moved,own,process.platform==='win32'?'junction':'dir');
  await conflict();
  fs.renameSync(moved,moved+'新');
  await conflict();
  assert.ok(fs.lstatSync(own).isSymbolicLink());
  assert.equal(fs.readFileSync(path.join(moved+'新','SKILL.md'),'utf8'),'定制稿');
});

test('显式目录只写一处，包缺文件或被改动时阻止安装并保留插件修复入口', async t => {
  const {cli,home,links} = fixture(t);
  const dir = path.join(home,'自选');
  assert.equal(cli('--only',NAME,'--dir',dir).status,0);
  assert.ok(fs.lstatSync(path.join(dir,NAME)).isDirectory());
  assert.ok(polishLinks({root,home,dir}).ok);
  assert.ok(links.every(f=>!fs.existsSync(f)));
  const copy = path.join(home,'副本');
  const nested = path.join(copy,'templates',NAME);
  const copied = copyTree(verifyPolish(root).dir,nested,{links:'error'});
  assert.equal(copied.files,9);
  for (const file of ['SKILL.lock','SKILL.md']) fs.copyFileSync(path.join(root,file),path.join(copy,file));
  const provider = createDsbotHiveSkillProvider({packageRootUrl:pathToFileURL(copy + path.sep),
    skillMdUrl:pathToFileURL(path.join(copy,'SKILL.md'))});
  assert.equal((await provider.list()).length,2);
  const script = path.join(nested,'scripts','polish.mjs');
  for (const change of [()=>fs.appendFileSync(script,' '),()=>fs.unlinkSync(script)]) {
    change();
    assert.throws(()=>polishLinks({root:copy,home,apply:true}),/指纹/);
    assert.deepEqual((await provider.list()).map(x=>x.name),['dsbot-hive']);
    await assert.rejects(provider.get({name:NAME}),/指纹/);
    assert.ok(links.every(f=>!fs.existsSync(f)));
  }
});

test('商业宣传、品牌与产品稿只有一个主改，排版、点改与只诊断均不得整篇重写', () => {
  const role = JSON.parse(read('templates/bot-roster.json')).tiers.flatMap(x=>x.bots).find(x=>x.id==='copywriter');
  const guide = read('references/34-copy-atomic-blocks.md');
  for (const text of [role.instructions,guide,read('references/32-skill-collaboration-and-selection.md')]) {
    for (const kind of ['商业宣传稿','品牌文案','产品宣传稿']) assert.ok(text.includes(kind));
    assert.match(text,/zh-draft-polish.?.{0,3}主改/);
    assert.match(text,/copy-editing.?.{0,5}可选前级编辑参考/);
    assert.match(text,/纯排版不改稿，点改/);
    assert.doesNotMatch(text,/copy-editing.?.{0,4}(?:主改|→)/);
  }
  for (const word of ['只诊断','scan','check','允许零修改','errors','pending','逐段核读语义','明确选择全自动'])
    assert.ok(guide.includes(word),word);
  for (const f of ['README.md','README.en.md','README.ja.md','README.ko.md','SKILL.md'])
    assert.ok(read(f).includes(NAME), f);
});

test('同名 Markdown 或异名文件中的同名声明不被新装遮蔽，所有入口零写入', async t => {
  const {home,links,cli,audit} = fixture(t);
  for (const rel of [NAME+'.md','我的审校.md','自定义/SKILL.md']) {
    const file = path.join(home,'.dsh','skills',rel);
    fs.mkdirSync(path.dirname(file),{recursive:true});
    const text = '---\r\nname: "zh-draft-polish" # 用户\r\ndescription: 自用\r\n---\r\n保留。';
    fs.writeFileSync(file,text);
    const result = cli('--only',NAME,'--json');
    assert.equal(result.status,1);
    assert.ok(JSON.parse(result.stdout).entries.some(e=>e.file===file && e.status==='conflict'));
    assert.equal((await audit()).status,'misconfigured');
    assert.ok(links.every(f=>!fs.existsSync(f)));
    assert.equal(fs.readFileSync(file,'utf8'),text);
    fs.unlinkSync(file);
  }
});

test('自定义技能根按宿主路径解析，实物变更时保留并阻断补链', async t => {
  const {home,env,links,cli,audit} = fixture(t);
  env.DSH_HOME = '~/自定义宿主';
  env.DSH_AGENTS_HOME = path.join(home,'共享目录');
  const physical = path.join(home,'共享目录','skills',NAME);
  const dsh = path.join(home,'自定义宿主','skills',NAME);
  const run = () => cli('--only',NAME,'--json','--force');
  assert.equal(run().status,0);
  assert.ok(fs.lstatSync(physical).isDirectory());
  assert.equal(fs.realpathSync(dsh),fs.realpathSync(physical));
  assert.ok(!fs.existsSync(links[3]) && !fs.existsSync(links[0]));
  assert.equal((await audit()).status,'ok');
  const doc = path.join(physical,'SKILL.md');
  fs.appendFileSync(doc,'个人补充。');
  fs.unlinkSync(dsh);
  assert.equal(run().status,1);
  assert.equal((await audit()).status,'misconfigured');
  assert.ok(!fs.existsSync(dsh));
  assert.match(fs.readFileSync(doc,'utf8'),/个人补充。$/);
});

test('混合选择未知名或受限项在建目录前整单拒绝', t => {
  const {home,cli} = fixture(t);
  for (const bad of ['不存在的技能','dbs-resonate','obsidian-headless']) {
    const res=cli('--only',[NAME,'copy-editing',bad].join(','),'--json');
    assert.equal(res.status,2);
    assert.deepEqual(JSON.parse(res.stdout),{ok:false,invalid:[bad],installed:[]});
    assert.deepEqual(fs.readdirSync(home,{recursive:true}).sort(),clients.slice(1).sort());
  }
});

test('Windows 目录联接不可用时明确报错，重试仅补缺链，不复制第二份', t => {
  const {home,env,links}=fixture(t);
  const opts={root,home,env,apply:true,platform:'win32'};
  const calls=[];
  const denied=polishLinks({...opts,link:(src,dst,type)=>{
    calls.push(type);
    throw Object.assign(Error(),{code:'EPERM'});
  }});
  assert.equal(denied.ok,false);
  assert.equal(denied.errors.length,4);
  assert.deepEqual(calls,Array(4).fill('junction'));
  assert.ok(links.slice(1).every(f=>!fs.existsSync(f)));
  const repaired=polishLinks({...opts,link:(src,dst,type)=>{
    assert.equal(type,'junction');
    fs.symlinkSync(src,dst,type);
  }});
  assert.ok(repaired.ok);
  assert.ok(links.every(f=>fs.realpathSync(f)===fs.realpathSync(links[0])));
});

test('逐字节核对候选摘要，保护拦截不落稿，未决事项不被自动清除', t => {
  const {home}=fixture(t);
  const src=path.join(home,'原稿.md'), plan=path.join(home,'审校单.json'), out=path.join(home,'新稿.md');
  const run=(status,...args)=>{
    const res=spawnSync(process.execPath,['scripts/polish.mjs',...args],{cwd:verifyPolish(root).dir,encoding:'utf8'});
    assert.equal(res.status,status,res.stderr);
    return JSON.parse(res.stdout);
  };
  for (const [mode,n] of [['口播','短'],['公众号','长']]) {
    const result=run(0,'check',mode,'examples/'+n+'.md','examples/'+n+'.json');
    assert.deepEqual(result.errors,[]);
    assert.match(result.cleanSha256,/^[0-9a-f]{64}$/);
  }
  fs.writeFileSync(src,'借期 7 天。');
  const data=run(0,'scan','短图文',src).template;
  assert.ok(!fs.existsSync(out));
  data.pending=['待核对借期。'];
  Object.assign(data.decisions[0],{after:'借期 8 天。',reason:'数字保护测试'});
  fs.writeFileSync(plan,JSON.stringify(data));
  assert.equal(run(2,'check','短图文',src,plan,out).cleanSha256,null);
  assert.ok(!fs.existsSync(out));
  Object.assign(data.decisions[0],{after:'借期 7 天。',reason:'保留借期。'});
  fs.writeFileSync(plan,JSON.stringify(data));
  const result=run(0,'check','短图文',src,plan,out);
  assert.deepEqual(result.pending,data.pending);
  assert.deepEqual(fs.readFileSync(out),fs.readFileSync(src));
  assert.equal(result.cleanSha256,createHash('sha256').update(fs.readFileSync(out)).digest('hex'));
  assert.match(read('references/34-copy-atomic-blocks.md'),/cleanSha256.*逐句核对.*图文邻接/);
});

test('同步入口实际补齐宿主链接，不挂载清单外个人技能，冲突时不重写断链', t=>{
  const {home,env,links,cli}=fixture(t);
  const custom=path.join(home,'.agents','skills','custom-not-listed');
  fs.mkdirSync(custom,{recursive:true});
  fs.writeFileSync(path.join(custom,'SKILL.md'),'个人文件');
  assert.equal(cli('--only',NAME).status,0);
  const sync=()=>spawnSync(process.execPath,['scripts/skill-guard.mjs','--sync-cli-links'],
    {cwd:root,env,encoding:'utf8'});
  fs.unlinkSync(links[3]);
  const fixed=sync();
  assert.equal(fixed.status,0,fixed.stderr);
  assert.ok(JSON.parse(fixed.stdout).zhDraftPolish.ok);
  assert.equal(fs.realpathSync(links[3]),fs.realpathSync(links[0]));
  assert.ok(!fs.existsSync(path.join(home,'.claude','skills','custom-not-listed')));
  fs.unlinkSync(links[1]);
  fs.symlinkSync(custom,links[1],process.platform==='win32'?'junction':'dir');
  fs.renameSync(custom,custom+'-moved');
  assert.equal(sync().status,1);
  assert.ok(fs.lstatSync(links[1]).isSymbolicLink());
  assert.ok(!fs.existsSync(links[1]));
});

function syncCli(env) {
  const run = spawnSync(process.execPath,['scripts/skill-guard.mjs','--sync-cli-links'],
    {cwd:root,env,encoding:'utf8'});
  return {status:run.status, report:JSON.parse(run.stdout)};
}

test('仅顶层同名才冲突，嵌套、字符串标记及注释不得遮蔽用户入口', async t => {
  const {home,cli,env,links,audit}=fixture(t);
  const file=path.join(home,'.dsh','skills','个人.md');
  fs.mkdirSync(path.dirname(file),{recursive:true});
  for (const fields of [
    'metadata:\n  name: personal-notes\nname: zh-draft-polish',
    'metadata:\n  name: personal-notes\n"name": !!str "zh-draft-polish" # 原件',
    'description: |\n  name: personal-notes\nname: zh-draft-polish',
    'name: "zh-draft-\\u0070olish"',
  ]) {
    const content='---\n'+fields+(fields.startsWith('description:')?'':'\ndescription: 用户原件')+'\n---\n保留。';
    fs.writeFileSync(file,content);
    const before=fs.readdirSync(home,{recursive:true}).sort();
    assert.equal((await audit()).status,'misconfigured',fields);
    assert.equal(syncCli(env).status,1);
    assert.equal(cli('--only',NAME,'--json').status,1);
    assert.deepEqual(fs.readdirSync(home,{recursive:true}).sort(),before);
    assert.ok(links.every(f=>!fs.existsSync(f)));
    assert.equal(fs.readFileSync(file,'utf8'),content);
  }
});

test('合法异名显式字符串、嵌套同名、注释同名都可共存', async t => {
  const {home,cli,env,audit}=fixture(t);
  const base=path.join(home,'.dsh','skills');
  fs.mkdirSync(base,{recursive:true});
  const personal=[
    'name: !!str personal-notes',
    'metadata:\n  name: zh-draft-polish\nname: private-author',
    'name: "another-skill" # zh-draft-polish',
    'name: !!str "my-diary"\nmetadata:\n  name: zh-draft-polish',
  ].map((fields,i)=>{
    const file=path.join(base,i+'.md');
    const text='---\n'+fields+'\ndescription: 个人\n---\n我的文件。';
    fs.writeFileSync(file,text);
    return {file,text};
  });
  assert.equal((await audit()).status,'missing');
  assert.equal(cli('--only',NAME,'--json').status,0);
  assert.equal(syncCli(env).status,0);
  assert.equal((await audit()).status,'ok');
  for (const {file,text} of personal) assert.equal(fs.readFileSync(file,'utf8'),text);
});

test('批量只补缺口，个人软链及悬空链接均保留并报冲突，同实体不重复建链', t=>{
  const {home,env}=fixture(t);
  const skill='copy-editing';
  const src=path.join(home,'.agents','skills',skill);
  const personal=path.join(home,'个人');
  const entry=client=>path.join(home,client,'skills',skill);
  const type=process.platform==='win32'?'junction':'dir';
  for (const dir of [personal,src]) fs.mkdirSync(dir,{recursive:true});
  for (const client of ['.claude','.codex']) {
    fs.mkdirSync(path.dirname(entry(client)),{recursive:true});
    fs.symlinkSync(client==='.claude'?personal:src,entry(client),type);
  }
  const original=fs.readlinkSync(entry('.claude'));
  const ino=fs.lstatSync(entry('.codex')).ino;
  for (let i=0;i<2;i++) {
    if (i) fs.renameSync(personal,personal+'-移走');
    const {status,report}=syncCli(env);
    assert.equal(status,1);
    assert.equal(report.ok,false);
    assert.ok(report.conflicts.some(c=>c.cli==='claude' && c.skill===skill));
    assert.equal(fs.readlinkSync(entry('.claude')),original);
    assert.equal(fs.lstatSync(entry('.codex')).ino,ino);
    assert.equal(fs.realpathSync(entry('.opencode')),fs.realpathSync(src));
  }
});

test('批量跳过排除项和禁止自动安装的来源，保留目录和已有个人链接', t=>{
  const {home,env}=fixture(t);
  for (const skill of ['obsidian-headless','dbs-resonate','marketing-copy-psychology']) {
    const src=path.join(home,'.agents','skills',skill);
    const existing=path.join(home,'.claude','skills',skill);
    fs.mkdirSync(src,{recursive:true});
    fs.writeFileSync(path.join(src,'SKILL.md'),'私有');
    fs.mkdirSync(path.dirname(existing),{recursive:true});
    fs.symlinkSync(src,existing,process.platform==='win32'?'junction':'dir');
    const ino=fs.lstatSync(existing).ino;
    const {status,report}=syncCli(env);
    assert.equal(status,0);
    assert.ok(!report.synced.some(e=>e.skill===skill));
    assert.equal(fs.lstatSync(existing).ino,ino);
    assert.equal(fs.readFileSync(path.join(src,'SKILL.md'),'utf8'),'私有');
    assert.ok(!fs.existsSync(path.join(home,'.codex','skills',skill)));
  }
});

test('流式映射、别名和转义解析成顶层同名时，体检与两条写入口都保护个人来源', async t=>{
  const {home,env,cli,audit}=fixture(t);
  const file=path.join(home,'.dsh','skills','原件.md');
  fs.mkdirSync(path.dirname(file),{recursive:true});
  for (const header of [
    '{name: zh-draft-polish, description: 用户原件, metadata: {\nname: personal-notes\n}}',
    'metadata:\n  name: &mine zh-draft-polish\nname: *mine\ndescription: 用户原件',
    'name: "zh-draft-\\u0070olish"\ndescription: 用户原件',
  ]) {
    const raw='---\n'+header+'\n---\n原件。';
    fs.writeFileSync(file,raw);
    const before=fs.readdirSync(home,{recursive:true}).sort();
    const status=await audit();
    assert.equal(status.status,'misconfigured');
    assert.equal(status.autoFixable,false);
    assert.equal(syncCli(env).status,1);
    assert.equal(cli('--only',NAME,'--json').status,1);
    assert.deepEqual(fs.readdirSync(home,{recursive:true}).sort(),before);
    assert.equal(fs.readFileSync(file,'utf8'),raw);
  }
});

test('合法转义、流式嵌套同名及别名指向异名时保留原件并允许安装与同步', async t=>{
  const {home,cli,env,links,audit}=fixture(t);
  const dir=path.join(home,'.dsh','skills');
  fs.mkdirSync(dir,{recursive:true});
  const originals=[
    'name: "personal\\u002dnotes"\ndescription: 日记',
    '{name: private-notes, description: 私人, metadata: {name: zh-draft-polish}}',
    'metadata:\n  mine: &key my-notes\n  other: zh-draft-polish\nname: *key\ndescription: 笔记',
  ].map((header,i)=>{
    const file=path.join(dir,i+'.md');
    const raw='---\r\n'+header+'\r\n---\r\n自用。';
    fs.writeFileSync(file,raw);
    return {file,raw};
  });
  assert.equal((await audit()).status,'missing');
  assert.equal(cli('--only',NAME,'--json').status,0);
  fs.unlinkSync(links[3]);
  assert.equal(syncCli(env).status,0);
  assert.equal((await audit()).status,'ok');
  for(const {file,raw} of originals) assert.equal(fs.readFileSync(file,'utf8'),raw);
});

test('某端技能根为文件时，分端报告并补齐其他端的自研和第三方入口', async t=>{
  const {home,cli,links,env,audit}=fixture(t);
  const invalid=path.dirname(links[1]);
  const shared=path.dirname(links[0]);
  const sk='copy-editing';
  fs.mkdirSync(path.join(shared,sk),{recursive:true});
  fs.writeFileSync(invalid,'保留原文件');
  const thirdParty=path.join(path.dirname(links[2]),sk);
  const first=syncCli(env);
  assert.equal(first.status,1);
  assert.ok(first.report.conflicts.some(x=>x.cli==='claude' && x.file===invalid));
  assert.equal(fs.realpathSync(thirdParty),fs.realpathSync(path.join(shared,sk)));
  assert.ok(!fs.existsSync(links[0]));
  const installed=cli('--only',NAME,'--json');
  assert.equal(installed.status,1);
  assert.ok(JSON.parse(installed.stdout).errors.some(e=>e.cli==='claude' && e.file===invalid));
  assert.equal((await audit()).status,'misconfigured');
  fs.unlinkSync(links[2]);
  const again=syncCli(env);
  assert.equal(again.status,1);
  assert.ok(!again.report.ok && again.report.conflicts.some(x=>x.cli==='claude'));
  for (const p of links.slice(2)) assert.equal(fs.realpathSync(p),fs.realpathSync(links[0]));
  assert.equal(fs.readFileSync(invalid,'utf8'),'保留原文件');
  fs.renameSync(invalid,invalid+'.bak');
  assert.equal(syncCli(env).status,0);
  assert.equal((await audit()).status,'ok');
});

test('声明解析器缺失或字节变化时停止安装，不退回猜测名称', async t=>{
  const {home,links}=fixture(t);
  const dir=path.join(home,'lib');
  fs.mkdirSync(path.join(dir,'vendor'),{recursive:true});
  const lib=path.join(dir,'bundled-polish.mjs');
  fs.copyFileSync(path.join(root,'scripts/lib/bundled-polish.mjs'),lib);
  fs.copyFileSync(path.join(root,'scripts/lib/paths.mjs'),path.join(dir,'paths.mjs'));
  const isolated=await import(pathToFileURL(lib));
  const install=()=>isolated.polishLinks({root,home,apply:true});
  assert.throws(install,/解析器/);
  fs.writeFileSync(path.join(dir,'vendor/yaml.cjs'),'throw Error("不应执行");');
  assert.throws(install,/解析器/);
  assert.ok(links.every(f=>!fs.existsSync(f)));
});

test('宿主不加载的声明不占名，跳过宿主保留目录，原件逐字节保留', async t=>{
  const {env,links,audit,cli}=fixture(t);
  const base=path.dirname(links[3]);
  const originals=new Map();
  for(const [idx,desc] of [
    '', 'description: 123', 'description: ""', 'description: [备注]',
    ...['disableModelInvocation: false','modelInvocable: true','userInvocable: 1',
      'disable-model-invocation: 2','user-invocable: null','user-invocable: " yes "',
      'user-invocable: [1]','user-invocable: true\nuser-invocable: false']
      .map(v=>'description: 个人\n'+v),
    'description: 保留区'
  ].entries()){
    const file=path.join(base,desc.endsWith('保留区')?'.system/SKILL.md':idx+'.md');
    const text='---\nname: '+NAME+'\n'+desc+'\n---\n用户原件。';
    fs.mkdirSync(path.dirname(file),{recursive:true});
    fs.writeFileSync(file,text);
    originals.set(file,text);
  }
  assert.equal((await audit()).status,'missing');
  assert.equal(syncCli(env).status,0);
  assert.equal(cli('--only',NAME,'--json').status,0);
  fs.unlinkSync(links[3]);
  assert.equal(syncCli(env).status,0);
  assert.equal((await audit()).status,'ok');
  for(const [file,text] of originals) assert.equal(fs.readFileSync(file,'utf8'),text);
});

test('共享根保留区仍可加载，合法调用开关即使关闭也保护同名入口', async t=>{
  const {env,links,audit,cli}=fixture(t);
  const file=path.join(path.dirname(links[0]),'.system','SKILL.md');
  fs.mkdirSync(path.dirname(file),{recursive:true});
  for(const value of ['true','false','"YES"','Off','"0"','1']){
    const text='---\nname: '+NAME+'\ndescription: 自用\ndisable-model-invocation: '+value+
      '\nuser-invocable: '+value+'\n---\n保留。';
    fs.writeFileSync(file,text);
    assert.equal((await audit()).status,'misconfigured',value);
    assert.equal(cli('--only',NAME,'--json').status,1);
    assert.equal(syncCli(env).status,1);
    assert.ok(links.every(link=>!fs.existsSync(link)));
    assert.equal(fs.readFileSync(file,'utf8'),text);
  }
});

test('客户端不可枚举时仅隔离该端，权限及个人原件不变，恢复后补链幂等', async t=>{
  const {env,links,cli,audit}=fixture(t);
  const bad=path.dirname(links[1]);
  fs.mkdirSync(bad);
  const mine=path.join(bad,'个人.md');
  fs.writeFileSync(mine,'保留。');
  const shared=path.join(path.dirname(links[0]),'copy-editing');
  fs.mkdirSync(shared,{recursive:true});
  const verify=async()=>{
    const current=await audit();
    assert.equal(current.status,'misconfigured');
    assert.equal(current.autoFixable,false);
    assert.ok(current.evidence.errors.some(e=>e.cli==='claude' && e.file===bad));
    const install=cli('--only',NAME,'--json');
    assert.equal(install.status,1);
    assert.ok(JSON.parse(install.stdout).errors.some(e=>e.cli==='claude' && e.code==='EACCES'));
    for(const file of links.slice(2)){
      assert.equal(fs.realpathSync(file),fs.realpathSync(links[0]));
      fs.unlinkSync(file);
    }
    const run=syncCli(env);
    assert.equal(run.status,1);
    assert.ok(run.report.conflicts.some(e=>e.cli==='claude' && e.file===bad));
    for(const file of links.slice(2)) assert.equal(fs.realpathSync(file),fs.realpathSync(links[0]));
    assert.equal(fs.realpathSync(path.join(path.dirname(links[2]),'copy-editing')),fs.realpathSync(shared));
  };
  const mode=fs.statSync(bad).mode & 0o777;
  try {
    if(process.platform!=='win32') fs.chmodSync(bad,0);
    let blocked=false;
    try { fs.readdirSync(bad); } catch(e){blocked=e.code==='EACCES';}
    if(blocked){
      await verify();
      assert.equal(fs.statSync(bad).mode & 0o777,0);
    } else {
      // 管理员或非 POSIX 运行环境用受控读取异常覆盖相同路径。
      const read=fs.readdirSync;
      fs.readdirSync=(file,...args)=>{
        if(file===bad) throw Object.assign(Error('无法枚举'),{code:'EACCES'});
        return read(file,...args);
      };
      try {
        const result=polishLinks({root,home:env.HOME,env,apply:true});
        assert.ok(!result.ok && result.errors.some(e=>e.cli==='claude' && e.code==='EACCES'));
        for(const file of links.slice(2)) assert.equal(fs.realpathSync(file),fs.realpathSync(links[0]));
      } finally {fs.readdirSync=read;}
    }
  } finally {if(process.platform!=='win32') fs.chmodSync(bad,mode);}
  assert.equal(fs.readFileSync(mine,'utf8'),'保留。');
  assert.equal(fs.existsSync(links[1]),false);
  assert.equal(syncCli(env).status,0);
  const ino=fs.lstatSync(links[1]).ino;
  assert.equal(syncCli(env).status,0);
  assert.equal(fs.lstatSync(links[1]).ino,ino);
  assert.equal((await audit()).status,'ok');
});

test('只对超出解析上限的声明待核，长正文不误拦，无权限文件不掩盖同名', t=>{
  const {home,env,links}=fixture(t);
  const dir=path.dirname(links[3]);
  fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,'z.md');
  const large='x'.repeat(1024*1024);
  const inspect=()=>polishLinks({root,home,env,apply:true});
  fs.writeFileSync(file,'---\nname: '+NAME+'\ndescription: '+large+'\n---\n原件。');
  assert.ok(inspect().entries.some(e=>e.file===file && e.status==='unverified'));
  assert.ok(links.every(f=>!fs.existsSync(f)));
  fs.writeFileSync(file,'---\nname: '+NAME+'\ndescription: 个人\n---\n'+large);
  const denied=path.join(dir,'a.md');
  fs.writeFileSync(denied,'保留。');
  const open=fs.openSync;
  try {
    fs.openSync=(name,...args)=>{
      if(name===denied) throw Object.assign(Error('只读异常'),{code:'EACCES'});
      return open(name,...args);
    };
    const result=inspect();
    assert.ok(result.entries.some(e=>e.file===file && e.status==='conflict'));
    assert.ok(result.errors.some(e=>e.cli==='dsh' && e.code==='EACCES'));
    assert.ok(links.every(f=>!fs.existsSync(f)));
  } finally {fs.openSync=open;}
  fs.writeFileSync(file,'---\nname: private-notes\ndescription: 个人\n---\n'+large);
  assert.ok(inspect().ok);
});
