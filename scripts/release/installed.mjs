import path from 'node:path'
import fs from 'node:fs'

const shell='templates/workbench-shell/'
const receipt='.workbench/installed.json'
const database='workbench.sqlite'
const inside=(a,b)=>{
  const r=path.relative(a,b)
  return !r||(!path.isAbsolute(r)&&r!=='..'&&!r.startsWith('..'+path.sep))
}
export function separate(a,b){
  if(inside(a,b)||inside(b,a))throw Error('旧根与目标必须分离')
}

// 按安装器复制规则识别工作台，不将工作台之外的底座文件算作缺失。
export function discover(source,target,old,next,{dir,read,hash}){
  separate(source,target)
  const expected=new Map(Object.entries(old).filter(([k])=>k.startsWith(shell))
    .map(([k,v])=>[k.slice(shell.length),v]))
  const core={},assets={},conflicts=[],unknown=new Set()
  const stop=msg=>unknown.add(msg)
  const json=k=>JSON.parse(read(path.join(source,k)))
  let external=false,log=false
  function walk(sub=''){
    for(const name of dir(path.join(source,sub))){
      const k=sub+name,p=path.join(source,k)
      const stat=fs.lstatSync(p)
      if(stat.isDirectory()){
        if(k==='user'||k.startsWith('user/')||[...expected.keys()].some(n=>n.startsWith(k+'/')))walk(k+'/')
        else stop('存在未知目录')
        continue
      }
      if(!stat.isFile()||stat.nlink!==1){stop('存在链接或特殊文件');continue}
      if(k===database)continue
      if(k==='.workbench/server.log'){log=true;continue}
      if(k==='.workbench/server.pid'){
        const info=json(k)
        if(!Number.isSafeInteger(info.pid)||info.pid<=0||info.pid>2147483647||
          !Number.isInteger(info.port)||info.port<1||info.port>65535||
          info.serverScript!==path.join(source,'src','server.mjs')||
          info.logFile!==path.join(source,'.workbench','server.log')||
          !Number.isFinite(Date.parse(info.startedAt)))stop('运行登记不明')
        else{
          try{process.kill(info.pid,0);stop('登记进程仍在运行')}
          catch(error){if(error.code!=='ESRCH')stop('无法确认进程退出')}
        }
        continue
      }
      if(expected.has(k)){
        core[k]=hash(read(p))
        if(core[k]!==expected.get(k)){
          if(k.startsWith('public/views/')&&next[shell+k])conflicts.push(k)
          else stop('官方文件有未识别变更')
        }
      }else if(k===receipt||k==='config.json'||k.startsWith('user/')){
        assets[k]=hash(read(p))
      }else stop(k.startsWith(database+'-')?'数据库尚未关闭':'未知文件，未读取内容')
    }
  }
  walk()
  if([...expected.keys()].some(k=>!Object.hasOwn(core,k)))stop('官方文件缺失，保留删停')
  if(!assets[receipt])stop('缺少本地版本登记，仅预演')
  else{
    const r=json(receipt),c=r.components
    if(r.schema!==2||r.skillVersion!=='2.9.1'||r.installMode!=='fresh'||
      r.workbenchVersion!==json('core-manifest.json').version||
      c?.core?.version!==r.workbenchVersion||c.core.coreManifestSha256!==expected.get('core-manifest.json')||
      c.db?.chain!=='v2'||c.db.path!==database||c.db.lastMigration!=='0005_leads_qa'||
      c.userConfigSchema!==2)stop('版本或库登记不一致')
  }
  if(!assets['user/workbench.json']||!assets['config.json'])stop('缺少工作台配置')
  else{
    const u=json('user/workbench.json'),cfg=json('config.json')
    if(u.schema!==2||!path.isAbsolute(u.homeDir)||path.relative(source,u.homeDir)!==''||
      cfg.schema!==2||cfg.version!==2||cfg.db_path||u.db_path||
      ['WB_HOME','WORKBENCH_HOME','WORKBENCH_DB_PATH','WB_USER_DIR'].some(k=>process.env[k]))
      stop('工作目录或数据库存在覆盖设置')
    const vault=u.adapters?.kb?.vaultDir
    if(vault){
      if(!path.isAbsolute(vault))stop('外部知识库位置不明确')
      else{separate(source,vault);separate(target,vault);external=true}
    }
  }
  if(!dir(source).includes(database))stop('原库缺失')
  return {core,assets,conflicts,unknown:[...unknown],external,log}
}
