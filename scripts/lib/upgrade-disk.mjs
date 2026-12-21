import fs from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {computePlan} from '../upgrade-workbench.mjs';
import {sha,digest,read,regular,hashAt,core,ensure} from './upgrade-coverage.mjs';

const meta='.workbench/installed.json', manifest='core-manifest.json';
const marker='.workbench/upgrade-pending.json';
export function canonicalTarget(dir){
    ensure(typeof dir==='string'&&dir.trim(),'工作台路径为空');
    const abs=path.resolve(dir);
    const st=fs.lstatSync(abs,{throwIfNoEntry:false});
    ensure(!st?.isSymbolicLink(),'工作台根目录是链接，请先定位');
    const real=st?fs.realpathSync(abs):abs;
    return real;
}
export function discoverTargets({state, targets=[],homeDir=process.env.HOME||process.env.USERPROFILE}) {
  const extra=state?.extraWorkbenchDirs??[];
  ensure(Array.isArray(extra),'附加工作台登记损坏');
  const found=new Map();
  const fallback=path.join(state?.workDir||path.join(homeDir,'ai-team'),'workbench');
  const dirs=[...targets,...extra];
  if(state?.workbenchDir) dirs.push(state.workbenchDir);
  if(fs.lstatSync(fallback,{throwIfNoEntry:false})) dirs.push(fallback);
  for(const dir of dirs) {
    const real=canonicalTarget(dir);
    found.set(process.platform==='win32'?real.toLowerCase():real,real);
  }
  return [...found.values()].sort();
}
export function separate(dirs) {
  for(const a of dirs) for(const b of dirs) if(a!==b) {
    const rel=path.relative(a,b);
    ensure(path.isAbsolute(rel)||rel==='..'||rel.startsWith('..'+path.sep),'目录不能重叠：'+a+' / '+b);
  }
  ensure(new Set(dirs).size===dirs.length,'目录不能相同');
}
export function preview(dir,source,pkg=core(source)) {
  ensure(!hashAt(dir,marker),'上次中断，请核对 '+path.join(dir,marker)+' 的备份与操作清单后恢复');
  const installed=read(regular(dir,meta));
  const old=core(dir,false);
  const recorded=installed.components?.core?.coreManifestSha256;
  const trusted=!!old && old.version===installed.workbenchVersion && hashAt(dir,manifest)===recorded;
  const plan=computePlan({target:dir,pkgManifest:pkg,prevManifest:trusted?old:null});
  const all=new Set(pkg.files.map(f=>f.path));
  for(const f of old?.files||[]) {
    if(!trusted&&!all.has(f.path)&&hashAt(dir,f.path)) plan.conflict.push({path:f.path,retired:true,reason:'旧清单未验证，保留退役项'});
    all.add(f.path);
  }
  for(const f of plan.conflict) f.local=hashAt(dir,f.path);
  const counts=Object.fromEntries(['add','overwrite','same','remove','conflict'].map(k=>[k,plan[k].length]));
  const disk=Object.fromEntries([...all,meta,'user/workbench.json','config.json'].map(f=>[f,hashAt(dir,f)]));
  const normalized=m=>digest(m.files.map(f=>[f.path,f.sha256]).sort());
  const baseline=!trusted || old.version!==pkg.version || normalized(old)!==normalized(pkg);
  const changes=counts.add+counts.overwrite+counts.remove;
  return {dir,trusted,plan,counts,baseline,changes,disk,previous:old?normalized(old):null,
    needsWrite:!!changes||(!counts.conflict&&baseline),ready:!changes&&!counts.conflict&&!baseline};
}
export function atomic(file, data, mode=0o600) {
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const tmp=file+'.'+randomUUID()+'.tmp';
  try {
    fs.writeFileSync(tmp,data,{mode,flag:'wx',flush:true});
    fs.renameSync(tmp,file);
  } finally { fs.rmSync(tmp,{force:true}); }
}
export function commitDisk(snapshot,source,backupRoot,planId,hook=()=>{}) {
  const {dir,plan,counts,disk}=snapshot;
  const current=preview(dir,source); ensure(Object.keys(current).every(k=>digest(current[k])===digest(snapshot[k])),'预演后目标变化，请重新确认');
  const pkg=core(source);
  const journal=regular(dir,marker);
  const backup=path.join(backupRoot,planId,randomUUID());
  fs.mkdirSync(backup,{recursive:true,mode:0o700});
  const operations=[...plan.add,...plan.overwrite,...plan.remove].map(f=>({...f,remove:!f.sha256}));
  if(!counts.conflict) {
    const inst=read(regular(dir,meta));
    const sum=hashAt(source,manifest);
    const next={...inst,workbenchVersion:pkg.version,components:{...inst.components,core:{...inst.components?.core,version:pkg.version,coreManifestSha256:sum}}};
    operations.push({path:manifest,sha256:sum},{path:meta,data:Buffer.from(JSON.stringify(next,null,2)+'\n')});
  }
  const before={...disk,[manifest]:hashAt(dir,manifest)};
  const record={dir,backup,planId,before,operations:operations.map(f=>({path:f.path,after:f.remove?null:f.sha256||sha(f.data)})),conflicts:plan.conflict};
  for(const f of [...operations,...plan.conflict]) {
    const rel=f.path;
    if(before[rel]) {
      const file=regular(dir,rel);
      atomic(path.join(backup,'original',rel),fs.readFileSync(file),fs.statSync(file).mode);
      ensure(hashAt(backup,'original/'+rel)===before[rel],'备份不一致：'+rel);
    }
    if(plan.conflict.includes(f)&&!f.retired) atomic(path.join(backup,'candidate',rel),fs.readFileSync(regular(source,rel)));
  }
  atomic(path.join(backup,'recovery.json'),JSON.stringify(record,null,2));
  fs.writeFileSync(journal,JSON.stringify({backup,planId}),{flag:'wx',mode:0o600,flush:true});
  const applied=[];
  try {
    for(const [i,f] of operations.entries()) {
      const rel=f.path, file=regular(dir,rel);
      ensure(hashAt(dir,rel)===before[rel],'写前文件变化：'+rel);
      if(f.remove) fs.unlinkSync(file);
      else {
        const data=f.data||fs.readFileSync(regular(source,rel));
        ensure(sha(data)===record.operations[i].after,'源文件已变化');
        atomic(file,data,before[rel]?fs.statSync(file).mode:0o644);
      }
      applied.push(record.operations[i]);
      hook(rel);
      ensure(hashAt(dir,rel)===record.operations[i].after,'落盘不一致：'+rel);
    }
    const actual=computePlan({target:dir,pkgManifest:pkg,prevManifest:null});
    ensure(!actual.add.length&&actual.conflict.every(f=>plan.conflict.some(c=>c.path===f.path)),'复验发现文件不一致');
    fs.unlinkSync(journal);
    return {backup,counts,conflicts:plan.conflict,completed:false};
  } catch(err) {
    for(const f of applied.reverse()) {
      ensure(hashAt(dir,f.path)===f.after,'回滚遇到新改动，请按记录恢复：'+backup);
      const file=regular(dir,f.path),prev=path.join(backup,'original',f.path);
      if(before[f.path]) atomic(file,fs.readFileSync(prev),fs.statSync(prev).mode);
      else fs.unlinkSync(file);
      ensure(hashAt(dir,f.path)===before[f.path],'回滚失败：'+backup);
    }
    fs.unlinkSync(journal);
    throw new Error('已回滚：'+err.message+'；备份 '+backup);
  }
}
