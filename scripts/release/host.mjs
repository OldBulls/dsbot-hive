import fs from 'node:fs'
import {managedApp} from './managed-app.mjs'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {manage,databaseId} from './local.mjs'

// 仅接管本宿主自行创建、无定时任务的应用。独占权必须来自管理全部写者的上级。
const occupied=new Map()
// 受管工作台仅转交外壳、首页与线索页需要的原生路由，权限仍由当代处理器判断。
const reads=new Set([
  '/','/index.html','/shell.js','/tokens.css','/app.css','/mobile.css','/manifest.webmanifest','/sw.js',
  '/api/config/public','/api/system/capabilities','/api/auth/me','/api/system/version',
  '/api/overview','/api/system/health','/api/ops/attention','/api/ops/faults','/api/ops/sync',
  '/api/ops/red-check-schedule','/api/works','/api/works/production-queue','/api/works/live-detect-status',
  '/api/qa/questions','/api/leads'
])
const posts=new Set(['/api/auth/login','/api/auth/logout','/api/leads'])
function allowed(req){
  try{
    const raw=req.url
    const {pathname}=new URL(raw,'http://127.0.0.1/')
    if(raw.split('?')[0]!==pathname||raw.includes('#'))return false
    if(pathname==='/'&&raw!=='/')return false
    if(req.method==='POST')return posts.has(pathname)
    return req.method==='GET'&&(reads.has(pathname)||
      /^\/(?:views|components|styles|icons)\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(?:js|css|svg|png)$/.test(pathname))
  }catch{return false}
}
export function workbench({source,target,manifest,pin,pkg,config,lease,listen=false,onClosed,verifyClosed}){
  if(source!==undefined)source=path.resolve(source)
  const file=path.join(source??path.resolve(target,fs.existsSync(path.join(target,'legacy'))?'data':'managed/data'),'workbench.sqlite')
  let phase='初始',active=null,busy=false,retry=null
  // 上级在同一事件循环同步撤权，每次授权必须生成新的 Symbol。
  let planned=null,uncertain=null
  const grant=()=>{
    try{const id=lease?.(source,file);return typeof id==='symbol'?id:null}
    catch{return null}
  }
  const owns=()=>grant()!==null
  const closed=c=>!c.pending.size&&!c.app.server.listening&&c.app.ctx.db.isOpen===false
  function release(c){
    if(occupied.get(c.entity)!==c)throw Error('本次占用无法核实')
    occupied.delete(c.entity)
    c.released=true
    active=null
    phase='已关闭'
  }
  async function clean(c){
    if(c.app){
      if(!closed(c))await c.app.close()
      if(!closed(c))throw Error('应用清退未证实')
    }
    if(c.handle){
      if(c.handle.isOpen)c.handle.close()
      if(c.handle.isOpen!==false)throw Error('库清退未证实')
    }
    release(c)
    phase='恢复待核'
  }
  async function reopen(c){
    retry=c
    phase='已关闭'
    try{return await start(c)}
    catch(error){
      if(phase==='已关闭')phase='恢复待核'
      throw error
    }
  }
  const quiet=(root,db)=>root===source&&db===file&&owns()&&!active&&
    (phase==='已关闭'||phase==='初始')
  const enter=(op,choice,code)=>{
    const id=grant()
    return manage(op,target,manifest,pin,pkg,choice,code,source,
      (root,db)=>id!==null&&id===grant()&&quiet(root,db)&&!occupied.has(databaseId(db)))
  }
  const exclusive=async fn=>{
    if(busy)throw Error('操作未完成')
    busy=true
    try{return await fn()}finally{busy=false}
  }
  async function start(expected){
    const id=grant()
    if(!quiet(source,file))throw Error('无法确认接管权')
    const chosen=await enter('加载')
    if(!chosen.runtime)throw Error('无法核实工作台，留旧')
    if(expected&&(chosen.entity!==expected.entity||chosen.version!==expected.version||
      chosen.registration?.token!==expected.token))throw Error('登记已变化，不恢复')
    const src=path.dirname(path.dirname(chosen.runtime.entry))
    const moduleAt=k=>import(pathToFileURL(path.join(src,k)))
    const createApp=await managedApp(src)
    const {handleRequest}=await moduleAt('http/router.mjs')
    const {WbError}=await moduleAt('http/errors.mjs')
    const cfg={...config,allowed_hosts:[...config.allowed_hosts],user_dir:chosen.userDir,db_path:chosen.db}
    // 两代 createApp 都在同步初始化中以 cfg.db_path 调用其自身的 openDb。
    chosen.checkDb()
    if(!id||grant()!==id||occupied.has(chosen.entity))throw Error('控制权已变或原实例未退出')
    const current={pending:new Set(),version:chosen.version,token:chosen.registration?.token,entity:chosen.entity}
    occupied.set(chosen.entity,current)
    planned=null
    phase='启动中'
    try{
      current.app=createApp(cfg,{startTimers:false,onOpen:db=>{current.handle=db}})
      if(current.app.ctx.db!==current.handle)throw Error('启动句柄不符')
      attach(current,id,handleRequest,WbError)
      const address=listen?await current.app.listen(0):null
      if(address)cfg.listen={...cfg.listen,host:address.host,port:address.port}
      if(grant()!==id)throw Error('接管权变化')
      retry=null
      active=current
      phase='运行中'
      return {version:chosen.version,entry:chosen.runtime.entry,address}
    }catch(error){
      retry=current
      phase='启动清退待核'
      try{await clean(current)}
      catch(failure){throw new AggregateError([error,failure],'启动失败，清退待核')}
      throw error
    }
  }
  function attach(current,id,handleRequest,WbError){
    const {app,pending}=current
    const held=()=>current===active&&grant()===id
    const reject=()=>{throw new WbError('ACTION_RUNNING',503,'本次写入许可已失效')}
    const {db,actions}=app.ctx
    let writing=false
    // 登录在异步读完请求体后才可签发。与线索事务共用同一代控制权。
    const login=app.ctx.auth.loginWithKey.bind(app.ctx.auth)
    app.ctx.auth.loginWithKey=(...args)=>{
      if(!held()||writing)reject()
      return login(...args)
    }
    const run=actions.run.bind(actions)
    // 原处理器在读取请求体后进入 run。线索、审计与动作记录一起提交。
    actions.run=async(...args)=>{
      if(writing||!held()||args[0]!=='lead_add')reject()
      db.exec('BEGIN IMMEDIATE')
      writing=true
      try{
        const result=await run(...args)
        if(!held())reject()
        db.exec('COMMIT')
        return result
      }catch(error){
        try{db.exec('ROLLBACK')}catch{phase='事务待核'}
        throw error
      }finally{writing=false}
    }
    const dispatch=(req,res)=>{
      if(phase!=='运行中'||!held()||writing){
        res.writeHead(503);res.end();return
      }
      // 完成跟踪同时覆盖请求处理器和响应。
      if(!allowed(req)){res.writeHead(404);res.end();return}
      const {url,method}=req
      const finished=new Promise(resolve=>{
        res.once('finish',resolve)
        res.once('close',resolve)
      })
      const job=Promise.allSettled([finished,Promise.resolve().then(()=>{
        if(!held()||writing){res.writeHead(503);res.end();return}
        if(url!==req.url||method!==req.method||!allowed(req)){res.writeHead(404);res.end();return}
        return handleRequest(app.ctx,req,res)
      })])
      pending.add(job)
      job.then(()=>pending.delete(job))
      return job
    }
    app.server.removeAllListeners('request')
    app.server.on('request',dispatch)
  }
  async function drain(ms){
    if(!active||phase!=='运行中'||!owns())throw Error('未控制运行实例')
    if(!Number.isSafeInteger(ms)||ms<=0)throw Error('期限无效')
    const closingId=grant()
    if(!closingId)throw Error('未控制运行实例')
    phase='停止接收'
    const current=active
    const deadline=performance.now()+ms
    let timer,expired=false
    try{
      const timeout=new Promise(resolve=>{timer=setTimeout(()=>{expired=true;resolve(false)},ms)})
      const ended=await Promise.race([Promise.all([...current.pending]).then(()=>true),timeout])
      if(!ended||performance.now()>=deadline){
        phase='运行中'
        throw Error('等待业务超时，留旧')
      }
      phase='关闭中'
      const closing=(async()=>{
        try{
          await current.app.close()
          if(!closed(current))throw Error('关闭未证实')
        }catch(error){phase='关闭待核';throw error}
        phase='等待回调'
        try{if(onClosed)await onClosed(current.version)}
        catch(error){phase='回调失败';throw error}
        if(!closed(current)||grant()!==closingId){phase='关闭待核';throw Error('关闭未证实')}
        if(expired||performance.now()>=deadline){phase='超时已关闭';return false}
        release(current)
        return true
      })()
      if(!await Promise.race([closing,timeout])||performance.now()>=deadline||!owns())
        throw Error('关闭期限或接管权变化，留旧')
    }finally{clearTimeout(timer)}
  }
  return {
    start:()=>exclusive(async()=>{
      if(phase!=='超时已关闭')return start()
      const c=active
      if(!c||!closed(c)||!owns())throw Error('关闭未证实，不能恢复')
      release(c)
      return reopen(c)
    }),
    recover:()=>exclusive(async()=>{
      const id=grant()
      if(retry&&id&&['启动清退待核','恢复待核'].includes(phase)){
        const previous=retry
        if(!previous.released)await clean(previous)
        if(await verifyClosed?.(previous.version,previous.token)!==true||grant()!==id)
          throw Error('关闭未证实，不能恢复')
        return reopen(previous)
      }
      const c=active
      if(id&&c&&phase==='关闭待核'&&!c.pending.size&&!c.app.server.listening&&c.app.ctx.db.isOpen){
        try{await c.app.close()}catch{throw Error('关闭未证实，不能恢复')}
      }
      if(!id||!c||!['回调失败','关闭待核'].includes(phase)||!closed(c)||
        await verifyClosed?.(c.version,c.token)!==true||grant()!==id||!closed(c))
        throw Error('关闭未证实，不能恢复')
      release(c)
      return reopen(c)
    }),
    query:code=>exclusive(async()=>{
      if(!code||code!==uncertain||phase!=='提交待核'||!owns())throw Error('只允许查询未决原号')
      phase='已关闭'
      try{
        const chosen=await enter('加载',undefined,code)
        if(chosen.已提交&&chosen.可核销===false)return chosen
        if(chosen.registration?.token!==code)throw Error('原号未核实')
        uncertain=null
        return chosen.registration
      }finally{if(uncertain)phase='提交待核'}
    }),
    stop:(ms=5000)=>exclusive(()=>drain(ms)),
    state:()=>({phase,version:(active??retry)?.version,pending:active?.pending.size??0,
      ...(retry?{cleanupPending:!retry.released}:{})}),
    dispatch(req,res){
      if(!active){res.writeHead(503);res.end();return}
      active.app.server.emit('request',req,res)
    },
    plan:(op,choice,ms=5000)=>exclusive(async()=>{
      if(!['选择','退旧'].includes(op))throw Error('操作不支持')
      if(active)await drain(ms)
      if(phase!=='已关闭'||!quiet(source,file))throw Error('停写未核实')
      planned=null
      const id=grant()
      const result=await enter(op,choice)
      if(!id||grant()!==id)throw Error('预演期间控制权变化')
      planned=result.确认码?{op,choice,code:result.确认码,id}:null
      return result
    }),
    confirm:(op,choice,code)=>exclusive(async()=>{
      if(phase!=='已关闭'||!quiet(source,file)||!code||!['选择','退旧'].includes(op))
        throw Error('未完成停写或确认')
      if(!planned||planned.id!==grant()||planned.op!==op||planned.choice!==choice||planned.code!==code)
        throw Error('预演已变化')
      planned=null
      let result
      try{result=await enter(op,choice,code)}
      catch(error){uncertain=code;phase='提交待核';throw error}
      if(!result.登记)throw Error('未提交，保留原代')
      return {result,service:await start()}
    })
  }
}
