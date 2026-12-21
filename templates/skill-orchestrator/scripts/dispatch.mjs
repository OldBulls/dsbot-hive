// 助手提供已核对的现有回执（由旧到新），不写账、不发单。每项 input 为相关输入摘要，env 为环境标识。
// 项 {input,env,check,to,role,write,needs}，role 为执行或独审，write 为规范资源名数组，needs 为依赖键数组。
// 回执 {caller,context,key,request_id,ref,status,write,to,proof,sha256,mode}。仅传本地可信、允许读取的证据文件。
// 失败、取消或证据失效时，项另带 change（新依据，回执保留 change 和返回的 inputs），前一回执必须确有终态。
import {createHash} from 'node:crypto'
import {readFileSync,lstatSync} from 'node:fs'
const hash = x => createHash('sha256').update(x).digest('hex')
const str = x => typeof x === 'string' && x.trim().length > 0
const list = x => Array.isArray(x) && x.every(str)
function valid(r) {
  try {
    return r?.status === '通过' && r.mode === '实测' && str(r.proof) &&
      lstatSync(r.proof).isFile() && lstatSync(r.proof).size > 0 &&
      hash(readFileSync(r.proof)) === r.sha256
  } catch { return false }
}
// 结果回合由助手按当前宿主消息给 resultTurn=true、resultRef=W… 或 G…。
// 原单历史按调用方、会话、请求号和工作号识别。read/write 用同一规范资源名。
const norm=s=>s.trim().replace(/\r\n?/g,'\n')
const unique=a=>[...new Set(a.map(norm))].sort()
export function plan({caller,context,goal,format,bounds,authors,items,history,checked,resultTurn=false,resultRef}) {
  const follow=String(resultRef??'').trim().replace(/^#/,'').toUpperCase()
  if((resultTurn||resultRef!=null)&&!/^[WG][1-9]\d*$/.test(follow))throw Error('缺当前结果号，停止派单')
  if (checked !== true || ![goal,format,bounds].every(str) || !list(authors) || !authors.length ||
      !Array.isArray(history) || !Array.isArray(items) || !items.length ||
      !history.every(r=>[r.key,r.status,r.ref,r.request_id,r.to].every(str)&&list(r.write)&&list(r.read??[])))
    throw Error('先核对目标、边界、作者和原单')
  const missing=history.filter(r=>!str(r.caller)||!str(r.context))
  if(!str(caller)||!str(context)||missing.length)
    return {covered:false,results:items.map(()=>({action:'补核调用方与会话',refs:(missing.length?missing:history).map(r=>r.ref),blockers:(missing.length?missing:history).map(({ref,request_id,caller,context})=>({ref,request_id,caller,context}))}))}
  const requests = new Map()
  for(const r of history){
    const identity=JSON.stringify([norm(r.caller),norm(r.context),norm(r.request_id),norm(r.ref).replace(/^#/,'').toUpperCase()])
    requests.delete(identity)
    requests.set(identity,r)
  }
  const rows=[...requests.values()]
  const local=rows.filter(r=>norm(r.caller)===norm(caller)&&norm(r.context)===norm(context))
  const latest = new Map(local.map(r=>[r.key,r]))
  const active = rows.filter(r=>!['通过','失败','取消'].includes(r.status))
  const seen = new Set()
  const results = items.map(i=>{
    if (![i.input,i.env,i.check,i.to].every(str)||!list(i.write)||!list(i.read??[])||!list(i.needs)||
        !['执行','独审'].includes(i.role)) throw Error('缺少验收或资源信息')
    const needs=unique(i.needs), write=unique(i.write), read=unique(i.read??[])
    const contract=[norm(goal),norm(i.input),norm(i.env),norm(i.check),i.role]
    const family=hash(JSON.stringify(contract)).slice(0,24)
    const key=hash(JSON.stringify([...contract,norm(format),norm(bounds),read,write,needs]))
    const old=latest.get(key)
    const inputs=needs.map(k=>latest.get(k)?.sha256)
    const producers=new Set(authors.map(norm))
    for(const dep of needs)if(latest.has(dep))producers.add(norm(latest.get(dep).to))
    const stop = action=>({key,action,ref:old?.ref})
    const same=r=>r.key===key||r.family===family||r.request_id?.startsWith('check-'+family+'-')
    const conflict=r=>unique(r.write).some(w=>write.includes(w)||read.includes(w))||unique(r.read??[]).some(w=>write.includes(w))
    const blocks=active.filter(r=>same(r)||needs.includes(r.key)||conflict(r))
    if(blocks.length){
      const action=blocks.some(same)?'等原单':blocks.some(r=>needs.includes(r.key))?'等依赖':'等共享写入'
      const blockers=blocks.map(({caller,context,ref,request_id})=>({caller,context,ref,request_id}))
      const refs=blocks.map(r=>r.ref).filter(Boolean)
      return {key,action,ref:blocks.find(r=>same(r)&&r.ref)?.ref??refs[0],refs,blockers}
    }
    if(seen.has(key))return {key,action:'同批已列'}
    seen.add(key)
    if (i.role==='独审' && (producers.has(norm(i.to))||!needs.length)) return stop('须独立复核')
    if (needs.some(k=>!valid(latest.get(k)))) return stop('等依赖')
    if (valid(old) && (!i.needs.length || JSON.stringify(old.inputs)===JSON.stringify(inputs)) && (i.role!=='独审'||(old.to===i.to&&!producers.has(norm(old.to))))) return stop('复用')
    if (old && (!str(i.change)||local.some(r=>r.key===key && r.change===i.change))) return stop('缺新依据')
    const request_id='check-'+family+'-'+key+(old?'-'+hash(old.request_id+':'+old.ref):'')
    const args = {to:norm(i.to),request_id,...(follow?{follow_up_to:follow}:{}),goal:[
      '目标　'+norm(goal),'产出格式　'+norm(format)+'，分列实证、模拟、疑点和缺口',
      '边界禁区　'+norm(bounds)+'。输入 '+norm(i.input)+'，环境 '+norm(i.env)+'，读取 '+JSON.stringify(read)+'，写入 '+JSON.stringify(write),
      '完成标准　'+i.role+' '+norm(i.check)+(needs.length?'。核对依赖 '+JSON.stringify(needs.map(k=>[latest.get(k).ref,latest.get(k).sha256])):'')+(old?'。变更依据 '+i.change:'')
    ].join('\n')}
    active.push({key,read,write,family,caller,context,request_id})
    return {key,inputs,action:'派单',args}
  })
  return {results,covered:results.every(r=>r.action==='复用')&&items.some(i=>i.role==='执行')&&items.some(i=>i.role==='独审')&&items.every((i,j)=>i.role==='独审'||items.some(a=>a.role==='独审'&&a.needs.includes(results[j].key)))}
}
