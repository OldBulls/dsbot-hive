#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { localBins } from './lib/local-cli-paths.mjs';

const usage = '用法：node scripts/local-cli-sandbox.mjs [--probe | --dry-run | --apply] [--cli agy|claude] [--kb <绝对路径>] [--workspace <绝对路径>] [--projects <绝对路径>] [--json]。默认只探测。仅确认范围后才使用 --apply。';
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const WIN = process.platform === 'win32';
const realPath = (p) => (WIN ? fs.realpathSync.native(p) : fs.realpathSync(p));
const fold = (p) => (WIN ? p.toLowerCase() : p);
const inside = (base,dir) => {
  const rel = path.relative(fold(base),fold(dir));
  return rel !== '..' && !rel.startsWith('..'+path.sep) && !path.isAbsolute(rel);
};

function targets(home, env, args) {
  let state = {};
  try {
    const file = env.DSBOT_HIVE_STATE_FILE || path.join(home,'.dsbot-hive','state.json');
    if (path.isAbsolute(file) && fs.statSync(file).isFile()) state = JSON.parse(fs.readFileSync(file,'utf8')) || {};
  } catch { /* 首装或无有效状态时只采信显式目录 */ }
  const work = args.workspace || env.WORKSPACE || state.workDir;
  const kb = args.kb || env.KB_ROOT || state.vaultPath || (typeof work==='string' && work && path.join(work,'kb'));
  const projects = args.projects || env.PROJECTS_ROOT || state.projectsRoot;
  const roots = [kb,work,projects,...['.agents','.claude','.codex','.dsh'].map(d=>path.join(home,d,'skills'))];
  const dirs = new Set();
  const excluded = [];
  const realHome = realPath(home);
  for (const name of roots) {
    if (!name || typeof name !== 'string') continue;
    try {
      if (!path.isAbsolute(name) || /^[\\/]{2}/.test(name)) throw Error();
      const real = realPath(name);
      // 拒绝盘根、整个家目录及其上级、凭据目录和权限语法中的特殊字符。
      if (!fs.statSync(real).isDirectory() || real === path.parse(real).root || inside(real,realHome) ||
          (WIN ? /[\x00-\x1f\x7f*?(){}[\]$!#,|`<>%]/u : /[\x00-\x1f\x7f*?(){}[\]$!#,|`<>~%]/u).test(real) || real !== real.trim() ||
          /(^|[\\/])(?:\.ssh|\.gnupg|\.aws|\.dsbot-hive|\.kube|\.config|\.git)([\\/]|$)/i.test(real) ||
          (process.platform !== 'win32' && /[\\:]/.test(real))) throw Error();
      if (inside(home,name) && !inside(realHome,real)) throw Error();
      if (fs.lstatSync(name).isSymbolicLink() && !roots.some(p=>typeof p==='string' && path.resolve(p)===real)) throw Error();
      dirs.add(real);
    } catch { if (name===work || name===kb || name===projects || fs.existsSync(name)) excluded.push(name); }
  }
  return {directories:[...dirs],excluded:[...new Set(excluded)]};
}

// 先用严格 JSON 解析器验格式，再定位插入点。保留其他字段的每个字节，包括大整数。
function appendRules(source,rules) {
  const doc = JSON.parse(source);
  if (!object(doc) || ('permissions' in doc && !object(doc.permissions))) throw Error();
  const permissions = doc.permissions || {};
  const allow = Object.hasOwn(permissions,'allow') ? permissions.allow : [];
  if (!Array.isArray(allow) || !allow.every(x=>typeof x==='string')) throw Error();
  const stack = [];
  let end;
  const depth = Object.hasOwn(permissions,'allow') ? 3 : Object.hasOwn(doc,'permissions') ? 2 : 1;
  for (const token of source.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\]]/g)) {
    const value = token[0];
    const parent = stack.at(-1);
    if (value.startsWith('"')) {
      if (parent?.object && /^\s*:/.test(source.slice(token.index+value.length))) {
        const name = JSON.parse(value);
        if (parent.keys.has(name)) throw Error();
        parent.keys.add(name);
        parent.key = name;
      }
    } else if (value==='{' || value==='[') {
      stack.push({object:value==='{',keys:new Set(),target:!parent ||
        (parent.target && parent.object && parent.key===[null,'permissions','allow'][stack.length])});
    } else {
      if (parent.target && stack.length===depth) end=token.index;
      stack.pop();
    }
  }
  if (end===undefined) throw Error();
  const additions = rules.filter(x=>!allow.includes(x));
  if (!additions.length) return {additions,output:source};
  let insert = additions.map(x=>JSON.stringify(x)).join(',');
  if (depth<3) insert='"allow":['+insert+']';
  if (depth===1) insert='"permissions":{'+insert+'}';
  if (Object.keys([null,doc,permissions,allow][depth]).length) insert=','+insert;
  const output = source.slice(0,end)+insert+source.slice(end);
  const updated = JSON.parse(output);
  if (JSON.stringify(updated.permissions.allow)!==JSON.stringify([...allow,...additions])) throw Error();
  return {additions,output};
}

function readConfig(file,home) {
  const info = fs.lstatSync(file);
  if (!info.isFile() || info.nlink!==1 || info.size>4*1024*1024 ||
      (process.getuid && info.uid!==process.getuid()) || !inside(home,file) ||
      fs.realpathSync(file)!==path.join(fs.realpathSync(home),path.relative(home,file))) throw Error();
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(fs.readFileSync(file));
}

function writeConfig(file,home,source,output) {
  const backup=file+'.bak-'+randomUUID();
  const temp=file+'.tmp-'+randomUUID();
  const save=(name,text)=>fs.writeFileSync(name,text,{flag:'wx',mode:0o600});
  save(backup,source);
  try {
    save(temp,output);
    if (readConfig(file,home)!==source || fs.readFileSync(backup,'utf8')!==source) throw Error();
    fs.renameSync(temp,file);
    return backup;
  } finally { fs.rmSync(temp,{force:true}); }
}

function definitions(home,env) {
  const settings=(...parts)=>path.join(...parts,'settings.json');
  const op=path.join(env.XDG_CONFIG_HOME || path.join(home,'.config'),'opencode');
  return [
    ['agy',[settings(home,'.gemini','antigravity-cli')],'仅追加 read_file。拒绝与询问规则保留。'],
    ['claude',[settings(env.CLAUDE_CONFIG_DIR || path.join(home,'.claude'))],'仅追加 Read，不扩展可编辑工作目录。'],
    ['codex',[path.join(env.CODEX_HOME || path.join(home,'.codex'),'config.toml')],'手工核对当前权限配置的 filesystem，只对目标绝对路径设 read。'],
    ['opencode',[env.OPENCODE_CONFIG,...['opencode.json','opencode.jsonc'].map(f=>path.join(op,f))],'手工核对版本、read 和 external_directory，不放开外部目录写入。'],
    ['gemini',[settings(home,'.gemini')],'手工核对沙盒引擎，支持只读挂载时使用 ro。'],
    ['grok',[settings(home,'.grok'),path.join(home,'.grok','config.toml')],'手工核对当前版本的沙盒配置，无法确认只读能力就保留原设置。']
  ];
}

export function sandbox(argv=[],{home=os.homedir(),env=process.env}={}) {
  const args={};
  for (let i=0;i<argv.length;i++) {
    const name=argv[i];
    if (['--apply','--probe','--dry-run','--json'].includes(name)) args[name.slice(2)]=true;
    else if (['--kb','--workspace','--projects','--cli'].includes(name) && argv[i+1] && !argv[i+1].startsWith('--')) {
      if (Object.hasOwn(args,name.slice(2))) throw Error();
      args[name.slice(2)]=argv[++i];
    } else throw Error();
  }
  const mode=args['dry-run']?'dry-run':args.probe?'probe':args.apply?'apply':'probe';
  const bins=localBins(home,env);
  const paths=targets(home,env,args);
  const specs=definitions(home,env);
  if (args.cli && !specs.some(([name])=>name===args.cli)) throw Error();
  const clients=[];
  for (const [name,locations,guide] of specs) {
    if (args.cli && name!==args.cli) continue;
    const binaries=bins(name);
    const files=locations.filter(f=>f && path.isAbsolute(f));
    const configs=files.filter(f=>fs.existsSync(f));
    const configDirs=[...new Set(files.map(f=>path.dirname(f)).filter(f=>fs.existsSync(f)))];
    const item={name,binaries,configs,configDirs,guide,status:'未安装，跳过',additions:[]};
    clients.push(item);
    if (!binaries.length) {
      if (configs.length || configDirs.length) item.status='仅发现配置线索，跳过';
      continue;
    }
    item.status='请按分册 36 手工核对';
    if (!['agy','claude'].includes(name) || !configs.length || !paths.directories.length ||
        (name==='agy' && (env.ANTIGRAVITY_CLI_CONFIG_DIR || env.AGY_CONFIG_DIR))) continue;
    const file=configs[0];
    try {
      const source=readConfig(file,home);
      const rules=paths.directories.map(dir=>{
        if (name==='agy') return 'read_file('+dir+')';
        const posix=dir.replace(/^([a-z]):/i,(_,d)=>'/'+d.toLowerCase()).replaceAll('\\','/');
        return 'Read(/'+posix+'/**)';
      });
      const {additions,output}=appendRules(source,rules);
      item.additions=additions;
      item.status=additions.length?'待授权':'已包含，无需修改';
      if (mode==='apply' && additions.length) {
        item.backup=writeConfig(file,home,source,output);
        item.status='已追加只读规则';
      }
    } catch {
      item.status='配置异常或不宜自动改写，已跳过，请手工核对';
      item.error=true;
    }
  }
  return {mode,...paths,clients};
}

if (process.argv[1] && fs.realpathSync(process.argv[1])===fileURLToPath(import.meta.url)) {
  const argv=process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) console.log(usage);
  else try {
    const result=sandbox(argv);
    if (argv.includes('--json')) console.log(JSON.stringify(result,null,2));
    else {
      console.log('只读目标',result.directories.join('、') || '无');
      if (result.excluded.length) console.log('忽略的目录',result.excluded.join('、'));
      for (const c of result.clients) {
        console.log(c.name,c.status,c.binaries.map(x=>x.file).join('、'),c.configs.join('、'));
        if (c.binaries.length) console.log(c.guide,...c.additions);
        if (c.backup) console.log('备份',c.backup);
      }
    }
    if (result.mode==='apply' && result.clients.some(c=>c.error)) process.exitCode=1;
  } catch {
    console.error(argv.includes('--json')?JSON.stringify({error:usage}):usage);
    process.exitCode=2;
  }
}
