import {registerHooks} from 'node:module'
import {pathToFileURL} from 'node:url'
import path from 'node:path'

// 已校验的两代模块都没有句柄回传接口。仅为受管导入接入构造回调，普通导入保持原样。
const factories=new Map()
function edit(source,from,to){
  const parts=source.split(from)
  if(parts.length!==2)throw Error('受管初始化接口不匹配')
  return parts.join(to)
}
export function managedApp(src){
  const url=file=>pathToFileURL(path.join(src,file)).href+'?managed-open'
  const server=url('server.mjs'),db=url('db.mjs')
  if(!factories.has(server))factories.set(server,load(server,db))
  return factories.get(server)
}
async function load(server,db){
  const hooks=registerHooks({load(url,context,next){
    const mod=next(url,context)
    if(url!==server&&url!==db)return mod
    let source=Buffer.from(mod.source).toString('utf8')
    if(url===server){
      source=edit(source,"import { openDb } from './db.mjs';","import { managedDb as openDb } from './db.mjs?managed-open';")
      source=edit(source,'createApp(cfg, { startTimers = true }','createApp(cfg, { startTimers = true, onOpen }')
      source=edit(source,'const db = openDb(cfg.db_path);','const db = openDb(cfg.db_path, {onOpen});')
      source+='\nexport const managedOpen = true;\n'
    }else{
      source=edit(source,'openDb(dbPath, { migrationsDir =','openDb(dbPath, { onOpen, migrationsDir =')
      source=edit(source,'const db = new DatabaseSync(dbPath);','const db = new DatabaseSync(dbPath); onOpen(db);')
      source+='\nexport { openDb as managedDb };\n'
    }
    return {...mod,source}
  }})
  try{
    const mod=await import(server)
    if(!mod.managedOpen)throw Error('未接入受管初始化')
    return mod.createApp
  }finally{hooks.deregister()}
}
