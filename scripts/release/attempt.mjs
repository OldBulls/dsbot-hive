import fs from 'node:fs'
import {randomUUID} from 'node:crypto'

// 已安装根不创建暂存目录。每次操作的凭据是独占创建返回的文件描述符。
const check=ok=>{if(!ok)throw Error('暂存归属或登记待核')}
function key(s){
  check(s.isFile()&&s.nlink===1n&&s.dev>0n&&s.ino>0n&&s.birthtimeNs>0n)
  return [s.dev,s.ino,s.birthtimeNs].join('/')
}
const at=file=>key(fs.lstatSync(file,{bigint:true}))
export function settled(home,name){
  try{
    const file=home+'/'+name
    const id=at(file)
    if(fs.statSync(file).size>1024)return false
    const lines=fs.readFileSync(file,'utf8').split('\n')
    if(lines.length!==3||lines[2]!=='')return false
    const head=JSON.parse(lines[0]),end=JSON.parse(lines[1])
    return head.id===id&&head.name===name&&at(file)===id&&
      ['未提交','已提交'].includes(end.结果)
  }catch{return false}
}
export function begin(home,kind='attempt-'){
  const name=kind+randomUUID()
  const file=home+'/'+name
  const fd=fs.openSync(file,'wx',0o600)
  const close=()=>fs.closeSync(fd)
  try{
    const id=key(fs.fstatSync(fd,{bigint:true}))
    const verify=()=>check(at(file)===id&&key(fs.fstatSync(fd,{bigint:true}))===id)
    const append=value=>{
      verify()
      fs.writeFileSync(fd,JSON.stringify(value)+'\n')
      verify()
    }
    append({name,id})
    return {name,prefix:home+'/part-'+name.slice(8)+'-',verify,append,close}
  }catch(e){close();throw e}
}
