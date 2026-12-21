import {inspectFirst,prepareFirst} from './first.mjs'
import {begin,settled} from './attempt.mjs'
import {discover,separate} from './installed.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {load,probe,layout} from './business.mjs'

const check=(ok,msg='无法确认兼容，停止切换')=>{if(!ok)throw Error(msg)}
const hash=b=>createHash('sha256').update(b).digest('hex')
const seal=o=>hash(JSON.stringify(o))
function dir(p){
  check(fs.realpathSync(p)===path.resolve(p)&&fs.lstatSync(p).isDirectory(),'目录或路径不符')
  return fs.readdirSync(p).sort()
}
function read(p){
  const s=fs.lstatSync(p)
  check(s.isFile()&&s.nlink===1,'拒绝链接或特殊文件')
  return fs.readFileSync(p)
}
function identity(p){
  const s=fs.lstatSync(p,{bigint:true})
  check(!s.isSymbolicLink()&&s.ino!==0n,'无法核对实体')
  return [s.dev,s.ino,s.birthtimeNs].join('/')
}
export function databaseId(file){
  const s=fs.lstatSync(file,{bigint:true})
  check(s.isFile()&&s.nlink===1n&&s.dev>0n&&s.ino>0n&&s.birthtimeNs>0n,'数据库实体无法核实')
  return seal([s.dev,s.ino,s.birthtimeNs].map(String))
}
function tree(root){
  const out=[]
  function walk(sub){
    for(const k of dir(root+sub)){
      const rel=sub+'/'+k,p=root+rel
      if(fs.lstatSync(p).isDirectory())walk(rel)
      else out.push([rel.slice(1),hash(read(p))])
    }
  }
  walk('')
  return Object.fromEntries(out.sort(([a],[b])=>a<b?-1:a>b?1:0))
}
function verify(root,expected){
  const got=tree(root)
  check(Object.keys(got).length===Object.keys(expected).length&&
    Object.keys(got).every(k=>got[k]===expected[k]),'清单不符')
}
const put=(p,b)=>fs.writeFileSync(p,b,{flag:'wx',mode:0o600})
const mkdir=p=>fs.mkdirSync(p,{mode:0o700})
function copy(src,dst,files,track,executables){
  mkdir(dst)
  track?.(dst)
  for(const k of Object.keys(files)){
    fs.mkdirSync(path.dirname(dst+'/'+k),{recursive:true,mode:0o700})
    put(dst+'/'+k,read(src+'/'+k))
    if(executables?.has(k))fs.chmodSync(dst+'/'+k,0o700)
    track?.(dst+'/'+k)
  }
  verify(dst,files)
}
// 独立文件保存相对路径和原字节，复原到内存，逐项核对；不递归操作暂存目录。
function archive(src,file,files){
  const rows=Object.keys(files).map(k=>[k,read(src+'/'+k).toString('base64')])
  put(file,JSON.stringify(rows))
  const restored=JSON.parse(read(file)).map(([k,b])=>[k,hash(Buffer.from(b,'base64'))])
  check(seal(Object.fromEntries(restored))===seal(files),'备份复原不符')
}
const shell='templates/workbench-shell/'
function version(base,v){
  const pkg=JSON.parse(read(base+'/package.json'))
  check(pkg.name==='dsbot-hive'&&pkg.version===v,'产品或版本错误')
}
function compare(folder,next,executables){
  const actual=tree(folder),缺件=[],冲突=[]
  for(const k of Object.keys(next)){
    if(!Object.hasOwn(actual,k))缺件.push(k)
    else if(actual[k]!==next[k]||(fs.lstatSync(path.join(folder,k)).mode&0o7777)!==(executables.has(k)?0o700:0o600))冲突.push(k)
  }
  for(const k of Object.keys(actual))if(!Object.hasOwn(next,k))冲突.push(k)
  return {缺件,冲突}
}
// 只读识别受管目录。授权与实际切换仍由独立管理器负责。
export async function managedReview(folder,explicit){
  const here=path.resolve(folder)
  const parent=path.dirname(here)
  const home=path.basename(parent).startsWith('build-')?path.dirname(parent):parent
  if(path.basename(home)!=='managed'&&path.basename(path.dirname(home))!=='目标')return null
  const target=path.dirname(home),root=path.dirname(target),space=path.dirname(root)
  const report={readOnly:true,completed:false,canApply:false,ok:false,status:'blocked',状态:'身份待核',next:'保持现状，请按 references/20-update-prompt.md 核验原号'}
  try{
    check(!explicit||path.resolve(explicit)===here)
    check(path.basename(home)==='managed'&&path.basename(target)==='目标'&&path.basename(root)==='实例')
    const names=dir(space)
    check(names.includes('归还.json')&&!names.includes('运行中.json'))
    function privateStat(p,file){
      const s=fs.lstatSync(p,{bigint:true})
      check(s.uid===BigInt(process.getuid())&&!(s.mode&0o077n)&&s.ino>0n&&s.birthtimeNs>0n)
      check(file?s.isFile()&&s.nlink===1n:s.isDirectory())
      return s
    }
    const ready=space+'/归还.json',manifest=space+'/制品.json'
    privateStat(ready,true)
    const proof=JSON.parse(read(ready))
    function bound(p,key,file=false){
      const s=privateStat(p,file),id=proof[key]
      // 与 Python st_birthtime 一致，秒和纳秒分开转换。
      const birth=Number(s.birthtimeNs/1000000000n)+Number(s.birthtimeNs%1000000000n)/1e9
      check(Array.isArray(id)&&id.length===3&&Number.isSafeInteger(id[0])&&Number.isSafeInteger(id[1])&&
        BigInt(id[0])===s.dev&&BigInt(id[1])===s.ino&&id[2]===birth)
    }
    bound(space,'空间');bound(root,'实例');bound(target,'目标')
    privateStat(manifest,true)
    const spec=JSON.parse(read(manifest))
    check(spec.archive===({public:'public.tar.gz',plugin:'plugin.tgz'})[proof.包])
    const direct=Object.hasOwn(proof,'旧根')
    check(direct===Object.hasOwn(proof,'原库')&&direct===dir(root).includes('旧 工作台'))
    const source=direct?root+'/旧 工作台':undefined
    if(direct){
      bound(source,'旧根')
      check(!fs.lstatSync(source+'/.workbench/server.pid',{throwIfNoEntry:false}))
      bound(source+'/workbench.sqlite','原库',true)
    }
    const row=JSON.parse(read(home+'/current.json')).at(-1)
    check(target+'/'+row.slot===here&&row.pin===proof.摘要)
    const r=await manage('体检',target,manifest,proof.摘要,null,'保留',undefined,source)
    check(['已登记','缺件待处理','冲突待核'].includes(r.状态))
    return {...report,...r,status:'review',stage:'managed',当前代:row.generation}
  }catch{return report}
}
function repairReceipt(home,row,history){
  const name=row.repair
  check(/^initial-[a-f0-9-]{36}$/.test(name))
  const stage=home+'/build-'+name.slice(8)
  const file=home+'/'+name
  const [head,meta,...rows]=read(file).toString().trimEnd().split('\n').map(x=>JSON.parse(x))
  const end=rows.pop()
  check(head.name===name&&head.id===identity(file)&&meta.root===identity(home)&&meta.token===row.token&&meta.pin===row.pin&&
    end.ready&&end.row===seal(row)&&end.inventory===seal(rows)&&rows[0].id===identity(stage)&&
    row.prior===seal(history)&&row.slot==='managed/build-'+name.slice(8)+'/release')
  check(hash(read(stage+'/backup.sqlite'))===row.backup)
}
export async function manage(action,root,manifest,pin,pkg,choice='保留',confirm,source,quiescent){
  if(!['选择','退旧','加载','重绑','体检','修复'].includes(action))return {状态:'未选择'}
  check(process.version==='v26.13.0'&&!process.env.WB_USER_DIR,'请使用独立运行环境')
  root=path.resolve(root)
  const raw=read(manifest)
  check(hash(raw)===pin,'独立清单指纹错误')
  const {old,public:next,exec}=JSON.parse(raw)
  const executables=new Set(exec)
  const permissions=folder=>{
    if(exec)for(const k of Object.keys(next))
      check(!!(fs.statSync(path.join(folder,k)).mode&0o100)===executables.has(k),'脚本执行权限不符')
  }
  const direct=source!==undefined
  if(direct){
    check(source&&path.isAbsolute(source),'请指定旧根绝对路径')
    source=path.resolve(source)
  }
  const names=dir(root)
  const home=root+'/managed',state=home+'/current.json',legacy=source??root+'/legacy'
  const installed=names.includes('managed'),migration=direct||names.includes('legacy')
  let currentSlot='managed/release',base=home+'/release',assets=source??root+'/assets'
  const data=direct?source:migration?root+'/data':home+'/data'
  const db=path.join(data,'workbench.sqlite')
  const drained=()=>{
    if(!direct)return true
    try{return typeof quiescent==='function'&&quiescent(source,db)===true}
    catch{return false}
  }
  let recovery
  try{recovery=inspectFirst(root,names,pin,source)}
  catch(e){
    if(e.code)throw Error('无法读取首次操作的文件或登记，已原位保留')
    throw e
  }
  const expected=[...recovery.known,...(migration&&!direct?['legacy','assets','data']:[]),...(installed?['managed']:[])]
  if(seal(names)!==seal(expected.sort()))return {未知:'目录未识别或有未完成安装',状态:'停止'}
  if(installed){
    const entries=dir(home)
    check(entries.filter(k=>k.startsWith('attempt-')).every(k=>settled(home,k))&&!entries.includes('stage')&&!entries.includes('pending.json'),'存在未完成操作')
  }
  let originalState=null,history=[]
  if(installed){
    try{
      originalState=read(state)
      history=JSON.parse(originalState)
      check(Array.isArray(history)&&history.length>0)
    }catch{throw Error('登记缺失或不可读，提交待核')}
  }
  const backup=home+'/backup-'+(history.length+1)
  if(installed)check(!dir(home).includes(path.basename(backup)),'提交状态待核')
  const initialRow=history[0],last=history.at(-1),pub=recovery.published
  if(action==='加载'&&confirm!==undefined)check(last&&last.token===confirm,'原操作不符，提交待核')
  if(pub||initialRow?.first){
    check(pub&&initialRow?.first===pub.name&&initialRow.generation===1&&
      initialRow.token===pub.token&&initialRow.pin===pin&&initialRow.source===(direct?seal(source):undefined)&&
      seal(initialRow)===pub.row,'首次操作与登记不符，提交待核')
    if(confirm!==undefined&&action==='选择'&&last===initialRow)
      check(confirm===last.token,'原操作不符，只能查询首次原号或当前登记')
  }
  // 先确认已发布的事实。旧源或备份不健康只阻断后续动作，不更改结论。
  const migrated=pub&&initialRow.migration
  const materialsOk=!migrated||pub.materials()
  function blocked(detail,sourceOk=false){
    if(!migrated)return {状态:'留旧',...detail}
    if(confirm!==undefined)check(confirm===initialRow.token,'恢复材料待核，只能查询首次原号')
    return {...detail,状态:'恢复材料待核',已提交:true,可核销:false,原操作:pub.name,
      登记代:initialRow.generation,版本:initialRow.version,旧源正常:sourceOk,材料正常:materialsOk,
      原因:[...(!sourceOk?['旧源或停写状态无法核实']:[]),...(!materialsOk?['首次备份缺件、实体或内容不符']:[])].join('，')}
  }
  const changes=[],conflicts=[],unknown=[],skip=[]
  let local={},personal={}
  const scan=()=>discover(source,root,old,next,{dir,read,hash})
  if(direct){
    let view
    try{view=scan()}catch{return blocked({未知:['旧根、配置或文件边界无法核实']})}
    local=view.core
    personal=view.assets
    conflicts.push(...view.conflicts)
    skip.push('个人配置与删停原位保留',...(view.external?['外部知识库不遍历']:[]))
    if(view.log)skip.push('运行日志原位保留')
    if(action!=='体检'&&!drained())view.unknown.push('宿主尚未证实停写')
    if(view.unknown.length)return blocked({冲突:conflicts,跳过:skip,未知:view.unknown})
  }else if(migration){
    try{
      local=tree(legacy)
      personal=tree(assets)
      check(seal(dir(data))===seal(['workbench.sqlite']),'须先停写并正常关闭数据库')
    }catch(error){
      if(!migrated)throw error
      return blocked({未知:['旧程序、资产或数据库无法核实']})
    }
    for(const k of new Set([...Object.keys(old),...Object.keys(local)])){
      if(old[k]===local[k])continue
      if(old[k]&&local[k]&&next[k]&&k.startsWith(shell+'public/views/'))conflicts.push(k)
      else unknown.push('旧目录存在无法归类的变化')
    }
    for(const k of Object.keys(next))
      if(k.startsWith('templates/')&&!k.startsWith(shell)&&old[k]!==next[k])
        skip.push([k,personal[k]?'原位保留':'未安装或已删'])
  }
  if(migrated&&(unknown.length||!migration||last.legacy!==seal(local)))
    return blocked({未知:unknown.length?unknown:['旧源与登记不符']})
  const rebind=action==='重绑'
  let entity=null
  try{if(migration||installed)entity=databaseId(db)}
  catch(error){
    if(!migrated)throw error
    return blocked({未知:['原库实体无法核实']})
  }
  if(migrated&&last.database!==entity&&(!rebind||!materialsOk))
    return blocked({未知:['数据库实体变化，请单独预演重绑']})
  if(!materialsOk)return blocked({},true)
  const checkDb=()=>{
    check(drained()&&(!entity||databaseId(db)===entity),'停写或库实体发生变化')
  }
  if(installed){
    check(last?.source===(direct?seal(source):undefined)&&last?.pin===pin&&last.migration===migration&&last.legacy===seal(local),'登记不一致')
    check(pub&&history.every((r,i)=>r.generation===i+1&&r.pin===pin))
    for(const [i,r] of history.entries()){
      if(r.repair){
        repairReceipt(home,r,history.slice(0,i))
        currentSlot=r.slot
      }
      check(r.slot===currentSlot||migration&&r.slot==='legacy')
      check(r.version===(r.slot==='legacy'?'2.9.1':'2.10.0')&&r.entry===(direct&&r.slot==='legacy'?'':r.slot+'/'+shell)+'src/api/leads.mjs')
    }
    base=root+'/'+currentSlot
    const diff=compare(base,next,executables)
    const {缺件,冲突}=diff
    const info={...diff,当前代:last.generation,清单:pin,版本:last.version}
    if(缺件.length||冲突.length){
      check(['选择','体检','修复'].includes(action)&&last.database===entity&&!unknown.length)
      if(!direct)check(seal(dir(data))===seal(['workbench.sqlite']))
      if(冲突.length||last.slot!==currentSlot)return {...info,状态:'冲突待核'}
      if(action!=='修复')return {...info,状态:'缺件待处理',提示:'保留主动删除和停用。仅可点选确需恢复的全部缺件，未选不写入'}
      check(Array.isArray(choice)&&seal(choice)===seal(缺件))
      checkDb()
      pkg=path.resolve(pkg)
      verify(pkg,next);permissions(pkg);version(pkg,'2.10.0')
      const prior=hash(read(db)),stateId=identity(state),before=dir(home),baseId=identity(base)
      const token=seal(['同版修复',root,pin,history,choice,stateId,baseId,before,personal,local,entity,prior])
      if(!confirm)return {...info,状态:'待确认修复',新增:缺件,替换:[],跳过:['原程序代、个人配置、删停记录和业务库原位保留'],确认码:token}
      check(token===confirm)
      const op=prepareFirst(home,pin,source,token,token)
      try{
        const dest=op.stage+'/release',trial=op.stage+'/restore.sqlite'
        const backup=op.stage+'/backup.sqlite'
        put(backup,read(db));op.track(backup)
        put(trial,read(backup))
        check(hash(read(backup))===prior&&hash(read(trial))===prior)
        if(migration){
          archive(assets,op.stage+'/assets.json',personal);op.track(op.stage+'/assets.json')
          archive(legacy,op.stage+'/legacy.json',local);op.track(op.stage+'/legacy.json')
        }
        copy(pkg,dest,next,op.track,executables)
        const rt=await load(dest)
        const reference=op.stage+'/reference.sqlite'
        await probe(rt,reference,false)
        check(layout(reference)===layout(trial))
        op.track(reference)
        for(const ext of ['-wal','-shm'])if(fs.existsSync(reference+ext))op.track(reference+ext)
        const written=await probe(rt,trial,true),again=await probe(rt,trial,false)
        check(seal(written.after)===seal(again.before))
        op.track(trial)
        const slot=path.relative(root,dest)
        const row={...last,repair:op.name,slot,entry:slot+'/'+shell+'src/api/leads.mjs',
          generation:history.length+1,token,prior:seal(history),backup:prior,restored:缺件}
        delete row.first
        const record=op.stage+'/next.json'
        put(record,JSON.stringify([...history,row]));op.track(record)
        op.ready(row)
        repairReceipt(home,row,history)
        if(direct){
          const view=scan()
          check(!view.unknown.length&&seal(view.assets)===seal(personal)&&seal(view.core)===seal(local))
        }else if(migration){verify(assets,personal);verify(legacy,local)}
        check(identity(base)===baseId&&seal(compare(base,next,executables))===seal(diff)&&identity(state)===stateId&&read(state).equals(originalState))
        verify(dest,next);permissions(dest)
        checkDb();check(hash(read(db))===prior)
        op.bind()
        fs.renameSync(record,state)
        return {状态:'已提交',登记:row}
      }finally{op.close()}
    }
    if(action==='体检'){
      check(last.database===entity&&!unknown.length)
      return {...info,状态:'已登记'}
    }
    check(action!=='修复')
    verify(base,next);permissions(base)
    version(base,'2.10.0')
    if(!direct)check(seal(dir(data))===seal(['workbench.sqlite']),'数据库未关闭')
    check(rebind||last.database===entity,'数据库实体变化，请单独预演重绑')
    choice=last.choice
  }
  check(['保留','替换'].includes(choice))
  const initial=action==='加载'&&direct&&!installed
  const slot=initial?'legacy':(action==='加载'||rebind)?last?.slot:action==='退旧'?'legacy':currentSlot
  check(slot===currentSlot||(slot==='legacy'&&migration))
  if(action!=='选择')check(installed||initial)
  if(unknown.length)return {未知:unknown,状态:'留旧'}
  if(migration&&!direct)version(legacy,'2.9.1')
  const original=direct&&slot==='legacy'
  const location=original?legacy:root+'/'+slot
  if(initial||last?.slot===slot&&(!rebind||last.database===entity)){
    checkDb()
    const runtime=await load(location,original)
    if(!initial)check(runtime.entry===(original?legacy:root)+'/'+last.entry)
    checkDb()
    const open=runtime.openDb
    runtime.openDb=(file,...args)=>{
      check(path.resolve(file)===path.resolve(db),'打开路径与登记不符')
      checkDb()
      return open(db,...args)
    }
    if(action==='加载')return {runtime,db,checkDb,entity,registration:last,version:initial?'2.9.1':last.version,root:location,userDir:direct?path.join(source,'user'):undefined}
    if(confirm&&last.first)check(last.token===confirm,'原操作不符，请核对登记')
    return {状态:'已登记',登记:last}
  }
  if(!installed){
    pkg=path.resolve(pkg)
    check(!root.startsWith(pkg+'/')&&!pkg.startsWith(root+'/')&&pkg!==root)
    if(direct){separate(pkg,source);separate(pkg,root)}
    verify(pkg,next);permissions(pkg)
    version(pkg,'2.10.0')
  }
  const freshInstall=!installed&&!migration
  if(!freshInstall)for(const k of new Set([...Object.keys(old),...Object.keys(next)]))
    if(!direct?(!migration||old[k]!==next[k]):k.startsWith(shell)&&
      (old[k]!==next[k]||conflicts.includes(k.slice(shell.length))))changes.push(direct?k.slice(shell.length):k)
  const plan={...(rebind?{动作:'仅重绑恢复库，不切版本',原实体:last.database??'未登记',新实体:entity}:{}),...(direct?{共用库:"旧根下的 workbench.sqlite"}:{}),目标:slot,替换:rebind?[]:changes,跳过:skip,冲突:conflicts,未知:unknown,选择:choice}
  if(freshInstall)plan.新增=Object.keys(next)
  if(conflicts.length&&choice==='保留'&&!installed)return {...plan,状态:'保留旧版整组'}
  checkDb()
  const prior=migration||installed?hash(read(db)):null
  const failures=installed?dir(home).filter(k=>k.startsWith('failed-')||k.startsWith('attempt-')):[]
  const input=seal([plan,root,...(direct?[source]:[]),pin,history,local,personal,entity,prior,...failures])
  const previous=recovery.previous
  if(!installed&&previous.some(row=>row.input!==input))
    throw Error('原操作的选择、资产或数据库已变化，已原位保留')
  const token=installed||!previous.length?input:seal([input,previous])
  if(!confirm)return {...plan,...(!installed&&previous.length?{恢复:'原操作未提交，现场保留，请重新确认',原操作:previous}:{}),确认码:token}
  check(confirm===token,'预演已变化')
  const first=installed?null:prepareFirst(root,pin,source,token,input)
  const stage=first?.stage
  const track=first?.track
  const pending=home+'/pending.json'
  const binding=()=>[identity(home),identity(state)].join('|')
  const bound=installed?binding():null
  const attempt=installed?begin(home):null
  const prefix=attempt?.prefix??stage+'/'
  function verifyOwned(){
    attempt.verify()
    check(bound===binding()&&read(state).equals(originalState)&&
      !dir(home).some(k=>['pending.json','stage',path.basename(backup)].includes(k)),'暂存归属或登记待核')
  }
  try{
    if(installed)verifyOwned()
    const checks=[]
    // 只处理准备期正常抛出的异常。提交记录生成后，任何不确定结果都留现场。
    try{
      const trial=installed?prefix+'restore-':stage+'/restore/'
      if(!installed){first.bind();mkdir(stage+'/restore');track(stage+'/restore')}
      const test=trial+'workbench.sqlite'
      if(prior){
        checkDb()
        put(prefix+'backup.sqlite',read(db))
        track?.(prefix+'backup.sqlite')
        check(hash(read(prefix+'backup.sqlite'))===prior)
        put(test,read(prefix+'backup.sqlite'))
        track?.(test)
        check(hash(read(test))===prior)
      }
      if(migration){
        if(installed){
          archive(assets,prefix+'assets.json',personal)
          archive(legacy,prefix+'legacy.json',local)
        }else{
          copy(assets,stage+'/assets',personal,track)
          copy(stage+'/assets',trial+'assets',personal,track)
          copy(legacy,stage+'/legacy',local,track)
          verify(stage+'/legacy',local)
        }
      }
      if(!installed)copy(pkg,stage+'/release',next,track,executables)
      const fresh=await load(installed?base:stage+'/release')
      const previous=migration?await load(legacy,direct):null
      if(prior){
        const reference=trial+'reference.sqlite'
        await probe(fresh,reference,false)
        check(layout(reference)===layout(test),'数据库结构或迁移记录不符')
        if(track){
          track(reference)
          for(const suffix of ['-wal','-shm'])if(fs.existsSync(reference+suffix))track(reference+suffix)
        }
      }
      async function run(rt,write){
        const r=await probe(rt,test,write)
        check(!fs.existsSync(test+'-wal')&&!fs.existsSync(test+'-shm'))
        if(checks.length)check(seal(checks.at(-1).after)===seal(r.before))
        track?.(test)
        checks.push(r)
      }
      if(previous)await run(previous,false)
      await run(fresh,true)
      if(previous)await run(previous,true)
      await run(fresh,false)
      if(!prior){
        mkdir(stage+'/data')
        const empty=await probe(fresh,stage+'/data/workbench.sqlite',false)
        track(stage+'/data/workbench.sqlite')
        check(empty.after.count===0)
      }else{
        checkDb()
        check(hash(read(db))===prior&&(direct||dir(data).length===1))
      }
      if(direct){
        const final=scan()
        check(!final.unknown.length&&seal(local)===seal(final.core)&&seal(personal)===seal(final.assets))
      }else if(migration){verify(assets,personal);verify(legacy,local)}
      verify(installed?base:stage+'/release',next)
      permissions(installed?base:stage+'/release')
    }catch(error){
      if(installed){
        verifyOwned()
        attempt.append({阶段:'提交前检查',结果:'未提交',原代:history.length})
      }
      throw error
    }
    if(installed)verifyOwned()
    checkDb()
    const row={...(first?{first:first.name}:{}),database:entity??databaseId(stage+'/data/workbench.sqlite'),...(rebind?{action}:{}),...(direct?{source:seal(source)}:{}),pin,slot,migration,choice,legacy:seal(local),generation:history.length+1,
      version:slot==='legacy'?'2.9.1':'2.10.0',entry:(original?'':slot+'/'+shell)+'src/api/leads.mjs',token}
    const record=JSON.stringify([...history,row])
    put(prefix+'current.json',record)
    check(read(prefix+'current.json').toString()===record)
    if(installed){
      check(read(state).equals(originalState)&&binding()===bound)
      put(pending,JSON.stringify({generation:row.generation,token}))
      attempt.verify()
      checkDb()
      fs.renameSync(prefix+'current.json',state)
      check(read(state).toString()===record)
      attempt.append({结果:'已提交',代:row.generation})
      fs.renameSync(pending,prefix+'confirmed.json')
    }else{
      checkDb()
      if(!entity)check(databaseId(stage+'/data/workbench.sqlite')===row.database)
      track(prefix+'current.json')
      first.ready(row)
      check(seal(dir(root))===seal([...names,first.name,stage.slice(root.length+1)].sort()),'目标目录出现新增内容，已保留现场')
      checkDb()
      first.bind()
      fs.renameSync(stage,home)
    }
    return {状态:'已提交',登记:row,检查:checks}
  }finally{attempt?.close();first?.close()}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const args=process.argv.slice(2)
    const value=args[0]==='旧工作台'
      ?await manage(args[1],args[3],args[4],args[5],args[6],args[7],args[8],args[2]??'')
      :await manage(...args.slice(0,7))
    console.log(JSON.stringify(value.runtime?{入口:value.runtime.entry}:value))
  }catch(e){
    console.error(/^[\u4e00-\u9fff，]+$/.test(e.message)?e.message:'核验失败，停止切换')
    process.exitCode=1
  }
}
