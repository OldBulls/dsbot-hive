import {pathToFileURL} from 'node:url';
import {library} from './library.mjs';
import {anchors,hash,shape,id,tokens,validate,must,derive,seeds} from './methods.mjs';
import {expand,localAssets,dedupe} from './sources.mjs';
const dims=['用途','平台','画幅','风格'];
export function order(items){
  const cmp=(a,b)=>{for(let i=0;i<a.rank.length;i++)if(a.rank[i]!==b.rank[i])return a.rank[i]-b.rank[i];
    return Buffer.compare(Buffer.from(a.ref),Buffer.from(b.ref))};
  const sorted=items.toSorted(cmp),slots=new Map();
  sorted.forEach((x,i)=>{
    const e=x.effect;
    if(!e||e.synthetic!==false)return;
    const key=hash([x.rank,e.name,e.direction,e.platform,x.data.用途,e.window,e.unit,e.population]);
    if(!slots.has(key))slots.set(key,[]);
    slots.get(key).push(i);
  });
  for(const positions of slots.values()){
    const group=positions.map(i=>sorted[i]).sort((a,b)=>
      (a.effect.value-b.effect.value)*(a.effect.direction==='高'?-1:1));
    positions.forEach((i,j)=>{sorted[i]=group[j];sorted[i].comparable=positions.length>1});
  }
  return sorted;
}
function match(x,q,phrases,h){
  const d=x.data;
  const words=[d.名称,d.类别,d.用途,d.风格,x.tag,...tokens(x.tag).flat()];
  const terms=phrases.map(parts=>parts.map(p=>p[0]));
  const phrase=terms.some(t=>words.includes(t.join(' ')))?0:
    terms.some(t=>t.every(w=>words.includes(w)))?1:2;
  if(phrase===2||h.permit(x.item,x.rev,d.禁忌,x.layer)!==true)return [];
  const rank=[phrase],wanted=[q.purpose,q.platform,q.aspect,q.style];
  for(const [i,key] of dims.entries()){
    const v=wanted[i];
    const grade=!v?0:d[key]===v?0:d[key]==='通用'||v==='通用'?2:h.adapt?.(key,d[key],v,x.item)===true?1:3;
    if(grade===3)return [];rank.push(grade);
  }
  const c=q.continuation;
  rank.push(c&&x.works.includes(c.workRef)&&d.风格===c.designatedStyle?0:1,x.repeated);
  const ref=[x.layer,x.family??'asset',x.item,x.rev].join(':');
  return [{...x,ref,rank,comparable:false,rights:x.evidence??'仅复用方法',visibility:x.layer==='asset'?'授权原件':'方法参数',
    anchors:x.layer==='asset'?[]:anchors(d,h.resolve),selection:hash([h.owner,h.space,h.task,q,ref,x.decision??0,hash(d),x.digest??null,x.evidence??null,h.epoch])}];
}
function response(status,reasons=[],sources=[],items=[],leads=[],counts=null){
  return {status,queriedAt:new Date().toISOString(),sources,counts,items,leads,reasons,
    next:items.length?'使用前重核版本与许可':'可继续原创方案'};
}
export function search(q,h){
  let phrases;
  try{phrases=validate(q)}catch{return response('invalid')}
  if(!h||![h.owner,h.space,h.task,h.epoch].every(id)||h.allowSearch?.()!==true)return response('denied');
  if(q.continuation&&h.canContinue?.(q.continuation.workRef,q.continuation.designatedStyle)!==true)return response('denied');
  const {leads,reasons}=expand(q,h),sources=[];
  let rows=[];
  try{
    if(q.intent==='usable_asset'){
      if(h.assets){rows=localAssets(h);sources.push('local-authorized-assets')}
    }else if(h.db){
      rows=library(h).snapshot();sources.push('授权方法库');
    }else if(h.fresh?.()===true){
      rows=seeds().filter(d=>h.rights(d.编号,d.编号)===true).map(d=>({item:d.编号,family:d.编号,layer:'seed',rev:1,
        data:d,tag:d.类别,origin:'original',works:[],repeated:0,effect:null}));
      sources.push('首次授权原创方法');
    }
    const results=order(rows.flatMap(r=>{
      if(r.layer!=='asset')return match(r,q,phrases,h);
      try{return match(r,q,phrases,h)}catch{return []}
    }));
    if(h.allowSearch()!==true)return response('denied');
    const usable=q.intent==='usable_asset'?results.length:0;
    const counts=sources.length?{matched:results.reduce((s,x)=>s+(x.copies??1),0),deduped:results.length,usable}:null;
    return response(usable?'assets':results.length?'methods':leads.length?'leads_only':counts?'empty':'unavailable',
      reasons,sources,results.map(x=>({...x,reason:{短语层:x.rank[0],四维:x.rank.slice(1,5),续作:x.rank[5]===0,
        近期重复:x.repeated,实效可比:x.comparable,禁忌:x.data.禁忌,组件:'未调用组件'}})),leads,counts);
  }catch{return response(leads.length?'leads_only':'unavailable',['授权来源暂不可用'],[],[],leads)}
}
export function run(op,input,host){
  if(op==='search'||op==='start')return search(input,host);
  try{
    switch(op){
      case 'expand-query':return expand(input,host??{});
      case 'dedupe':return dedupe(input);
      case 'rights-gate':
      case 'reuse':{
        shape(input,['query','selection']);
        const x=search(input.query,host).items.find(x=>x.selection===input.selection);
        return x&&(op==='reuse'||x.layer==='asset')?{status:'verified',item:x}:{status:'denied'};
      }
      case 'analyze-six-libs':{
        shape(input,['record','family','fields']);must(id(input.record));
        const obs=host?.observe?.(input.record);
        must(obs&&['本人描述','已见局部','已见正文','模拟'].includes(obs.visible)&&obs.family===input.family);
        must(Array.isArray(obs.facts)&&obs.facts.length<=8&&obs.facts.every(x=>
          ['主体靠右','主体靠左','留白','三分构图','网格','主辅色','平移','中景','慢推','文字层级'].includes(x)));
        const idea=derive(obs.family,input.fields);
        return {visible:obs.visible,observed:obs.facts,original:idea,accepted:false};
      }
      case 'event':return library(host).event(input);
      case 'pending':shape(input,[]);return library(host).pending();
      default:return {status:'invalid'};
    }
  }catch{return {status:'invalid'}}
}
// 命令行不具备个人库身份或授权凭据。拒绝重复键、深层对象和歧义编码。
export function decode(raw){
  must(typeof raw==='string'&&Buffer.byteLength(raw)<=16384);
  const stack=[];
  for(const [token] of raw.matchAll(/"(?:\\.|[^"\\])*"\s*:?|[{}]/g)){
    if(token==='{'){must(stack.length<8);stack.push(new Set())}
    else if(token==='}')stack.pop();
    else if(token.endsWith(':')){
      const key=JSON.parse(token.slice(0,-1)),seen=stack.at(-1);
      must(seen&&!seen.has(key)&&key!=='__proto__');seen.add(key);
    }
  }
  return JSON.parse(raw);
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    must(process.argv.length===4);
    const out=run(process.argv[2],decode(process.argv[3]));
    console.log(JSON.stringify(out));
    if(['invalid','denied','rejected'].includes(out.status))process.exitCode=2;
  }catch{console.log(JSON.stringify({status:'invalid'}));process.exitCode=2}
}
