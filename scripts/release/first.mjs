import {begin} from './attempt.mjs'
import fs from 'node:fs'
import {createHash} from 'node:crypto'

const digest=b=>createHash('sha256').update(b).digest('hex')
const check=(ok,msg='首次操作凭据不完整，已保留现场')=>{if(!ok)throw Error(msg)}
const kind='initial-'
const privateName=name=>'build-'+name.slice(kind.length)
function id(file,directory=false){
  const s=fs.lstatSync(file,{bigint:true})
  check(s.dev>0n&&s.ino>0n&&s.birthtimeNs>0n&&
    (directory?s.isDirectory():s.isFile()&&s.nlink===1n),'无法确认首次文件实体，已保留现场')
  return [s.dev,s.ino,s.birthtimeNs].join('/')
}
function verify(stage,files){
  const expected=new Map(files.map(r=>[r.key,r]))
  function walk(rel){
    const p=stage+rel
    const r=expected.get(digest(rel))
    check(r,'发现未登记的新增内容，已原位保留')
    expected.delete(r.key)
    check(id(p,r.dir)===r.id,'首次安装文件已被替换，已原位保留')
    if(r.dir)for(const k of fs.readdirSync(p))walk(rel+'/'+k)
    else check(digest(fs.readFileSync(p))===r.hash,'首次安装文件有修改，已原位保留')
  }
  walk('')
  check(!expected.size,'首次安装文件缺失，已保留现场')
}

// 只读复核。未提交的现场不再写入，也不改名。再次确认将使用全新的操作号。
function materials(home,rows,ready){
  try{
    const files=rows.filter(r=>r.key)
    if(!ready.inventory||digest(JSON.stringify(files))!==ready.inventory)return false
    const required=new Map(files.filter(r=>r.material).map(r=>[r.key,r]))
    function visit(rel){
      const p=home+rel
      const rec=required.get(digest(rel))
      check(rec&&id(p,rec.dir)===rec.id)
      required.delete(rec.key)
      if(rec.dir)for(const k of fs.readdirSync(p))visit(rel+'/'+k)
      else check(digest(fs.readFileSync(p))===rec.hash)
    }
    for(const p of ['/backup.sqlite','/assets','/legacy','/restore'])visit(p)
    return required.size===0
  }catch{return false}
}
export function inspectFirst(root,names,pin,source){
  const known=[],previous=[]
  let published=null
  for(const name of names.filter(n=>n.startsWith(kind)).sort()){
    check(/^initial-[0-9a-f-]{36}$/.test(name))
    const file=root+'/'+name
    const key=id(file)
    const lines=fs.readFileSync(file,'utf8').split('\n')
    check(lines.pop()==='')
    const [head,meta,...rows]=lines.map(line=>{
      try{return JSON.parse(line)}catch{throw Error('首次操作记录损坏，已保留现场')}
    })
    check(head?.name===name&&head.id===key&&meta?.root===id(root,true)&&
      meta.pin===pin&&meta.source===digest(source||'')&&/^[a-f0-9]{64}$/.test(meta.token))
    const stage=privateName(name)
    const last=rows.at(-1)
    check(rows[0]?.key===digest('')&&rows[0].dir===true)
    check(rows.every((r,i)=>r.ready?i===rows.length-1:typeof r.key==='string'))
    known.push(name)
    if(names.includes(stage)){
      verify(root+'/'+stage,rows.filter(r=>r.key))
      known.push(stage)
      previous.push({name,token:meta.token,input:meta.input,phase:last.ready?'提交前':'准备中'})
    }else{
      check(!published&&last?.ready&&names.includes('managed')&&id(root+'/managed',true)===rows[0]?.id,
        '无法确定首次提交结果，已保留现场')
      published={...meta,...last,name,
        materials:()=>materials(root+'/managed',rows,last)}
    }
  }
  return {known,previous,published}
}
function makeDirectory(name){
  const fd=Number(process.env.WORKBENCH_CREATE_FD)
  const msg='无法确证构建目录归属，已原位停止'
  check(process.platform==='darwin'&&Number.isSafeInteger(fd)&&fd>2&&/^build-[0-9a-f-]{36}$/.test(name),msg)
  try{
    check(fs.fstatSync(fd).isSocket(),msg)
    check(fs.writeSync(fd,name)===42,msg)
    const buf=Buffer.alloc(128)
    const n=fs.readSync(fd,buf,0,buf.length,null)
    const value=buf.subarray(0,n).toString().trim()
    check(/^\d+\/\d+\/\d+$/.test(value),msg)
    return value
  }catch{throw Error(msg)}
}
export function prepareFirst(root,pin,source,token,input){
  check(process.platform==='darwin'&&Number(process.env.WORKBENCH_CREATE_FD)>2,'缺少可信目录创建能力，未落件')
  const op=begin(root,kind)
  const stage=root+'/'+privateName(op.name)
  const records=[]
  let created
  const bind=()=>{
    op.verify()
    check(created===id(stage,true),'构建目录实体变化，已停止')
  }
  const seen=new Set()
  const track=p=>{
    bind()
    const rel=p.slice(stage.length)
    const key=digest(rel)
    const dir=fs.lstatSync(p).isDirectory()
    if(dir&&seen.has(key))return
    if(rel)track(p.slice(0,p.lastIndexOf('/')))
    const row={key,dir,id:id(p,dir)}
    if(/^\/(backup\.sqlite|assets|legacy|restore)(\/|$)/.test(rel))row.material=true
    if(!dir)row.hash=digest(fs.readFileSync(p))
    op.append(row)
    seen.add(key)
    records.push(row)
  }
  try{
    op.append({root:id(root,true),source:digest(source||''),pin,token,input})
    created=makeDirectory(privateName(op.name))
    bind()
    check(!fs.readdirSync(stage).length)
    track(stage)
    return {stage,name:op.name,bind,track,close:op.close,ready(row){
      bind()
      verify(stage,records)
      check(!fs.readdirSync(root).includes('managed'),'目标已有内容，未切换')
      op.append({ready:true,inventory:digest(JSON.stringify(records)),row:digest(JSON.stringify(row))})
    }}
  }catch(error){op.close();throw error}
}
