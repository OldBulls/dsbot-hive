import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'

const fail = message => {throw new Error(message)}
function read(path){
  const s=new TextDecoder('utf-8',{fatal:true}).decode(readFileSync(path)).replace(/\r\n?/g,'\n')
  if(!s.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(s)) fail('输入为空或含控制符')
  return s
}
const hash=s=>createHash('sha256').update(s).digest('hex')
// 对受保护句宁可少改。原句、顺序和出现次数均须一致。
const sensitive=/[\p{N}%％‰℃¥￥$€±<>《》「」『』“”‘’"'\x60\[\]【】]|[零〇一二三四五六七八九十百千万亿两半]+(?:个|台|天|人|岁|次|年|月|日|元|件|份|周|秒|分|小时|倍|成|折|米|斤|克|套|页|本|张|步|箱|条|点|种|家|位|公里)|(?:需|当且仅当|只|才|须|可|除|限|条件下|生效后|期间|方能|禁止|免|应|尚|已经|将于|预计|大约|约为|正好|至多|高于|低于|绝对|从未|我在|我们在|不|没|未|无|非|别|勿|禁|拒绝|否认|防止|避免|缺少|失效|无法|除非|只有|仅|只要|限于|只限|如果|假如|若|否则|前提|情况[下时]|适用|必须|需要|允许|可以|可能|不得|至少|至多|超过|之前|之后|截至|截止|以内|以外|免费|收费|支持|启用|关闭|开放|取消|成功|失败|增加|减少|上升|下降|提高|降低|增长|下跌|有效|同意|反对|保证|本人|亲测|亲历|我曾|我用|据称|来源)|https?:|www\.|\w+\.\w+/iu
function anchors(s){
  return (s.match(/[^。！？；]+[。！？；]*/gu)??[]).filter(t=>sensitive.test(t))
}
function classify(s){
  let fence='',comment=false,meta=false
  const lines=s.split('\n')
  return lines.map((text,i)=>{
    const t=text.trim()
    let kind='正文'
    if(fence){
      kind='原样'
      if(t.length>=fence.length && [...t].every(c=>c===fence[0])) fence=''
    }else if(meta){
      kind='原样'
      if(t==='---') meta=false
    }else if(comment){
      kind='备注'
      if(t.includes('-->')) comment=false
    }else if(!i && t==='---'){meta=true;kind='原样'}
    else if(/^(`{3,}|~{3,})/.test(t)){fence=t.match(/^(`+|~+)/)[0];kind='原样'}
    else if(t.startsWith('<!--') && (!t.includes('-->') || t.indexOf('-->')===t.length-3)){
      comment=!t.includes('-->');kind='备注'
    }else if(/^(?:【(?:编辑备注|配图说明|素材说明|镜头说明|剪辑备注)】|(?:编辑备注|配图说明|素材说明|镜头说明|剪辑备注)[：:])/.test(t)) kind='备注'
    else if(!t) kind='空行'
    else if(/^(?:[#>|]|!\[|标题[：:]|固定标题[：:]|[-=]{3,}$)|^(?: {4}|\t)|\x60|<|\[[^\]]*\]|https?:/i.test(text.trimStart()) || /^(?: {4}|\t)/.test(text) || /^\s*(?:=+|-+)\s*$/.test(lines[i+1]??'')) kind='原样'
    if(kind==='备注' && /!\[|<img|https?:|\x60/i.test(t)) fail('请将图片、链接和代码从备注移到独立行')
    if(i===lines.length-1 && (comment||meta||fence)) fail('备注、元数据或代码围栏未闭合')
    return {line:i+1,text,kind}
  })
}
function inspect(s,mode){
  const rows=classify(s),body=rows.filter(r=>r.kind==='正文' && r.text.trim())
  if(!body.length && !rows.some(r=>r.kind==='原样' && /^[一-龥]/.test(r.text) && !/^(?:标题|固定标题)/.test(r.text))) fail('缺少可审校正文，请保留独立正文行')
  const hints=[]
  let prev='',starts=[]
  for(const r of body){
    const t=r.text.trim()
    const add=(issue,why)=>hints.push({line:r.line,issue,why})
    if(r===body[0] && /在当今|随着.{0,20}发展|众所周知|今天.{0,6}聊一聊/.test(t)) add('开头','首句给了什么具体处境？')
    if(r===body.at(-1) && /综上所述|总而言之|让我们携手|希望.{0,8}有所帮助/.test(t)) add('结尾','删掉总结后是否少了行动或限制？')
    if(/全面赋能|深度赋能|多维度|全方位|无限可能|焕新升级|轻松搞定|彻底解决|事半功倍|显著提升|一定能/.test(t)) add('承诺','原稿给出了动作、结果和依据吗？')
    if(/提前预先|再次重复|互相彼此|最终结果|亲身进行开展/.test(t)) add('赘述','两个说法各自增加了什么？')
    const parts=t.split(/[。！？；]/).map(x=>x.trim()).filter(Boolean)
    if(t===prev || new Set(parts).size<parts.length) add('重复','核对是否有意强调或对应不同步骤')
    starts.push(t.slice(0,3))
    if(starts.length>=3 && new Set(starts.slice(-3)).size===1) add('结构','连续同起句是否便于对照？')
    if(mode==='口播' && parts.some(p=>p.length>42)) add('换气','朗读找动作切口，保留完整条件')
    if(mode!=='口播' && t.length>(mode==='短图文'?85:155)) add('手机阅读','段中是否有多个任务？')
    prev=t
  }
  return {sha256:hash(s),rows,hints}
}
function run(args){
  const [op,mode,file,plan,out]=args
  if(!['口播','短图文','公众号','知乎'].includes(mode) || !(op==='scan'&&args.length===3 || op==='check'&&[4,5].includes(args.length))) fail('用法：scan 类型 原稿 或 check 类型 原稿 审校单 [新稿路径]')
  const src=read(file),before=inspect(src,mode)
  const base={mode,before,report:before.hints.map(h=>`第${h.line}行 · ${h.issue} · ${h.why}`)}
  if(op==='scan') return {...base,status:'仅诊断',template:{sha256:before.sha256,decisions:before.rows.filter(r=>r.kind==='正文').map(r=>({line:r.line,after:r.text,reason:''})),pending:[]}}
  const p=JSON.parse(read(plan))
  const valid=s=>typeof s==='string' && !!s.trim() && !/[\x00-\x1f\u2028\u2029]/.test(s)
  if(p.sha256!==before.sha256 || !Array.isArray(p.decisions) || !Array.isArray(p.pending) || !p.pending.every(valid)) fail('原稿指纹不符或审校单格式错误')
  const lines=before.rows.map(r=>r.text),errors=[],report=[]
  const body=before.rows.filter(r=>r.kind==='正文')
  if(p.decisions.length!==body.length) fail('正文决策数量不符')
  body.forEach(({line,text},i)=>{
    const d=p.decisions[i]
    if(d.line!==line || !valid(d.reason) || !(valid(d.after)||d.after==='')) fail('第'+line+'行缺少有效决策或理由')
    if(JSON.stringify(anchors(text))!==JSON.stringify(anchors(d.after))) errors.push('第'+line+'行事实、引语或条件句变化')
    lines[line-1]=d.after
    report.push(`第${line}行 · ${text===d.after?'保留':d.after?'修改':'删除'} · ${d.reason}`)
  })
  const candidate=lines.join('\n'),after=inspect(candidate,mode)
  for(const r of after.rows){
    if(r.kind!==before.rows[r.line-1].kind && !(r.kind==='空行' && before.rows[r.line-1].kind==='正文')) errors.push('第'+r.line+'行结构变化')
  }
  const clean=after.rows.filter(r=>r.kind!=='备注').map(r=>r.text).join('\n')
  if(errors.length) process.exitCode=2
  else if(out) writeFileSync(out,clean,{flag:'wx',mode:0o600})
  return {...base,after,report,errors,pending:p.pending,status:errors.length?'拦截':'自动比对完成，语义须另核',cleanSha256:errors.length?null:hash(clean)}
}
try{console.log(JSON.stringify(run(process.argv.slice(2)),null,2))}
catch(e){console.log(JSON.stringify({status:'未生成',error:e.message}));process.exitCode=1}
