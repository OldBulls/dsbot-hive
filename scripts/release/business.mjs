import {DatabaseSync} from 'node:sqlite'
import fs from 'node:fs'
import {pathToFileURL} from 'node:url'
import {Readable} from 'node:stream'
import {randomUUID,createHash} from 'node:crypto'
import assert from 'node:assert/strict'

// 仅用于异目录还原库。实际会话由宿主负责鉴权。
export async function load(root,direct=false){
  const src=root+(direct?'/src/':'/templates/workbench-shell/src/')
  const mod=k=>import(pathToFileURL(src+k+'.mjs'))
  const {openDb}=await mod('db')
  const api=await mod('api/leads')
  const {AuditLogger}=await mod('lib/audit')
  const {ActionTracker}=await mod('lib/actions')
  return {openDb,api,AuditLogger,ActionTracker,entry:src+'api/leads.mjs'}
}
export async function probe(runtime,file,write){
  const {openDb,api,AuditLogger,ActionTracker}=runtime
  const db=openDb(file)
  try {
    const ctx={db,auth:{requireBrowserAuth:()=>({role:'admin',actorLabel:'兼容性检查'})},
      audit:new AuditLogger(db),actions:new ActionTracker(db)}
    async function invoke(body){
      const req=Readable.from(body?[Buffer.from(JSON.stringify(body))]:[])
      let result
      const res={writeHead(n){assert.equal(n,body?201:200)},end(b){result=JSON.parse(b)}}
      await (body?api.handleCreateLead:api.handleListLeads)(ctx,req,res,{},new URL('http://localhost/'),randomUUID())
      return result
    }
    const rows=q=>db.prepare(q).all()
    const signature=q=>createHash('sha256').update(JSON.stringify(rows(q))).digest('hex')
    const snapshot=()=>({
      schema:signature('SELECT * FROM sqlite_schema ORDER BY type,name'),
      migrations:signature('SELECT * FROM schema_migrations ORDER BY version'),
      leads:signature('SELECT * FROM leads ORDER BY id'),
      count:rows('SELECT count(*) AS n FROM leads')[0].n
    })
    const before=snapshot()
    const list=await invoke()
    assert.equal(list.total,before.count)
    if(write){
      const id=randomUUID()
      const {lead}=await invoke({author_display:id,content:id,suggested_reply:'谢谢'})
      assert.equal(db.prepare('SELECT content FROM leads WHERE id=?').get(lead.id).content,id)
    }
    const after=snapshot()
    assert.equal(after.count,before.count+Number(write))
    assert.equal(rows('PRAGMA integrity_check')[0].integrity_check,'ok')
    assert.equal(rows('PRAGMA foreign_key_check').length,0)
    const journal=['-wal','-shm'].filter(x=>fs.existsSync(file+x))
    return {before,after,journal}
  } finally {db.close()}
}

export function layout(file){
  const db=new DatabaseSync(file,{readOnly:true})
  try{
    return JSON.stringify([
      db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all(),
      db.prepare('SELECT version,name,checksum FROM schema_migrations ORDER BY version').all()
    ])
  }finally{db.close()}
}
