// 随底座原子落件。只报告现状，不修链、不重建个人目录。
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {resolveHostRoot} from './paths.mjs'
import {buildCatalog,checkSkillReceipt} from '../install-skills.mjs'
export const NAME='skill-orchestrator'
const digest=b=>createHash('sha256').update(b).digest('hex')
const stat=p=>fs.lstatSync(p,{throwIfNoEntry:false})
function read(root){
  const bytes=fs.readFileSync(path.join(root,'SKILL.lock'))
  if(digest(bytes)!=='9b9efcf3c672b0af0162676defadef1f9a6da78893711828e596424124103cc8')throw Error('来源锁变动')
  return JSON.parse(bytes)
}
export function verifyRouter(root){
  const dir=path.join(root,'templates',NAME)
  const lock=read(root).bundledSkills?.[NAME]
  if(lock?.files!==22||lock.sha256!=='86cbe10cca5e1c57d5dbce24d8033493392dac14c0b5e62a8fbc897c02099b2a'||!stat(path.dirname(dir))?.isDirectory())throw Error('编排登记异常')
  const files=[]
  function walk(p,name=''){
    if(!stat(p)?.isDirectory())throw Error('编排目录异常')
    for(const k of fs.readdirSync(p)){
      const f=path.join(p,k),s=stat(f)
      if(s.isDirectory())walk(f,name+k+'/')
      else if(s.isFile()&&s.nlink===1)files.push(name+k)
      else throw Error('编排材料异常')
    }
  }
  walk(dir)
  const sum=digest(files.sort().map(k=>digest(fs.readFileSync(path.join(dir,k)))+'  '+k+'\n').join(''))
  if(files.length!==lock.files||sum!==lock.sha256)throw Error('编排文件变动，保留原件')
  return {dir,sha256:sum,files:files.length}
}
export function roots(home,env=process.env){
  return ['agents','claude','codex','dsh','opencode'].map(cli=>{
    const key={agents:'DSH_AGENTS_HOME',dsh:'DSH_HOME'}[cli]
    const base=resolveHostRoot(home,key&&env[key],'.'+cli)
    return {cli,rootDir:base,skillsDir:path.join(base,'skills')}
  })
}
export const NEED=['defuddle','knap','finesse-brief','finesse-ui','director-cut-studio','kelip-edit','watch','yt-dlp-watch','reverse-engineer-anything']
export function blocked(root,name){
  const table=read(root).routerBlocked
  return Object.hasOwn(table,name)?table[name][0]:''
}
export function dependency(root,home,name,env=process.env,index){
  if(blocked(root,name))return '不可用'
  const bundle=(read(root).bundledSkills||{})[name]
  if(bundle){
    try{
      const dir=path.join(root,'templates',name), files=[]
      const walk=(base,prefix)=>{for(const k of fs.readdirSync(base)){const f=path.join(base,k),s=stat(f)
        if(s?.isDirectory())walk(f,prefix+k+'/')
        else if(s?.isFile()&&s.nlink===1)files.push(prefix+k)
        else throw Error('材料异常')}}
      walk(dir,'')
      const sum=digest(files.sort().map(k=>digest(fs.readFileSync(path.join(dir,k)))+'  '+k+'\n').join(''))
      return files.length===bundle.files&&sum===bundle.sha256?'随包':'不可用'
    }catch{return '不可用'}
  }
  const lock=read(root), entry=buildCatalog(lock).find(x=>x.skill===name)
  const source=lock.sources.find(s=>s.id===entry?.sourceId)
  const {rootDir,skillsDir}=roots(home,env)[0]
  if(!entry?.installable||!source?.license?.redistribution||!source.license.commercialUse||
    !/^[0-9a-f]{64}$/.test(source.tarballSha256)||!/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(entry.repo))return '不可用'
  const dir=path.join(skillsDir,name)
  if([rootDir,skillsDir,dir].some(p=>stat(p)&&!stat(p).isDirectory()))return '归属待核'
  if(!stat(dir))return '待装'
  // 安装与升级仍做全树校验。定位仅认有入口证明的受管回执。
  if(index){
    try{
      const file=path.join(dir,'.hive-installed.json'), body=path.join(dir,'SKILL.md')
      for(const f of [file,body]){
        const s=stat(f)
        if(!s?.isFile()||s.nlink!==1||!s.size||fs.realpathSync(f)!==f)return '归属待核'
      }
      if(stat(file).size>4096)return '归属待核'
      const bytes=fs.readFileSync(file), r=JSON.parse(bytes)
      if(r.repo!==entry.repo||r.commit!==entry.commit||r.archive!==entry.archive||r.skill!==name||
        ![r.sha256,r.entryHash].every(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)))return '归属待核'
      Object.assign(index,{hash:r.entryHash,identity:digest(bytes)})
      return '回执匹配，运行依赖待核'
    }catch{return '归属待核'}
  }
  if(!checkSkillReceipt(dir,entry))return '归属待核'
  return dependency(root,home,name,env,{})
}
export function routerStatus(root,home,env=process.env){
  const bundle=verifyRouter(root)
  const clients=[]
  for(const t of roots(home,env)){
    const s=stat(t.rootDir)
    if(!s)continue
    const uncertain=!s.isDirectory()||!!(stat(t.skillsDir)&&!stat(t.skillsDir).isDirectory())
    clients.push({cli:t.cli,status:uncertain?'归属待核':stat(path.join(t.skillsDir,NAME))?'同名保留':'未挂载'})
  }
  return {bundle,program:'完整',clients,dependencies:NEED.map(name=>({name,status:dependency(root,home,name,env),reason:blocked(root,name)})),loaded:false}
}
