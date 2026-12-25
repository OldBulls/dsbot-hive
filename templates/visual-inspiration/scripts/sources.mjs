import {tokens,validate,shape,must,id,hash,sha} from './methods.mjs';
import {readFileSync} from 'node:fs';
const raw=readFileSync(new URL('../references/source-adapters.json',import.meta.url));
must(sha(raw)==='81f5aa1f2f9944577e02a48324b8e1df9ef3f6c1f9fc0742244eccf73b1a1ad4');
const registry=JSON.parse(raw);
const sources=registry.map(x=>[x.id]);
must(sources.map(x=>x[0]).join(',')==='pinterest-public-ref,pinterest-oauth-own-boards,open-color-mit,openverse-cc0,wikimedia-commons-open,local-authorized-assets');
for(const [i,s] of registry.entries()){
  must(s.fallback===(i===5?null:sources[5][0]));
  for(const field of ['type','requires','visibility','retain','evidence','reviewed','cost','stop'])must(s[field]);
  for(const field of ['inspiration_only','usable_asset'])if(field in s)must(Number.isSafeInteger(s[field])&&s[field]>0);
}
export function expand(q,host){
  const phrases=validate(q), words=[...new Set(phrases.flat().flat())];
  const reference=q.intent==='inspiration_only';
  const publicOK=reference&&host.online===true&&Array.isArray(host.publicWords)&&words.every(x=>host.publicWords.includes(x));
  const priority=registry.filter(s=>s[q.intent]&&(q.platform==='通用'||s.tasks.includes(q.platform))
    &&(s.id!=='open-color-mit'||words.includes('配色'))).sort((a,b)=>a[q.intent]-b[q.intent]);
  return {words,order:priority.map(s=>s.id),leads:publicOK?
    [{source:sources[0][0],visible:'仅线索',url:'https://www.pinterest.com/search/pins/?q='+encodeURIComponent(words.join(' '))}]:[],
    reasons:[publicOK?'只提供入口，未访问站点':'未获公开查询许可或当前不可用',...priority.filter(s=>s!==registry[0]&&s!==registry[5]).map(s=>s.id+' '+s.stop)]};
}
const actions=['commercial','adapt','redistribute'];
export function rights(asset,host){
  const a=host.actions,proof=asset.proof;
  if(!Array.isArray(a)||!a.length||!a.every(x=>actions.includes(x))||!proof||!id(asset.item)||!id(asset.author)||
    !Number.isSafeInteger(asset.rev)||asset.rev<1||!id(proof.ref)||!Number.isSafeInteger(proof.until)||proof.until<=Date.now()||
    !Number.isSafeInteger(proof.at)||proof.at>Date.now()||proof.at<=0||proof.digest!==asset.digest||
    proof.binding!==hash([asset.item,asset.rev,asset.author,asset.digest])||proof.conflict!==false||
    !actions.every(k=>['allow','deny','unknown','na'].includes(proof[k]))||!a.every(k=>proof[k]==='allow'))return false;
  shape(proof,['ref','at','until','binding','digest','commercial','adapt','redistribute','credit','conflict'],proof.credit==='required'?['creditText']:[]);
  if(proof.credit==='required'){
    if(!id(proof.creditText)||host.credit?.(proof.ref,asset.item)!==proof.creditText)return false;
  }else if(proof.credit!=='none')return false;
  return host.verify(asset)===true;
}
// 外部作品仅整理线索，授权原件必须由已绑定的宿主逐个交入。
export function dedupe(input){
  shape(input,['links']);must(Array.isArray(input.links)&&input.links.length<=64);
  const unique=new Map();
  for(const x of input.links){
    shape(x,['source','url','version','observer','visible']);
    must(typeof x.url==='string'&&id(x.version)&&id(x.observer)&&['链接','缩略图','本人描述','正文','模拟'].includes(x.visible));
    const patterns=new Map([[sources[0][0],/^https:\/\/www\.pinterest\.com\/pin\/\d{1,24}\/?$/],
      [sources[3][0],/^https:\/\/openverse\.org\/image\/[a-f0-9-]{36}\/?$/],
      [sources[4][0],/^https:\/\/commons\.wikimedia\.org\/wiki\/File:[A-Za-z0-9_.-]{1,96}$/]]);
    must(patterns.get(x.source)?.test(x.url));
    const key=x.url.replace(/\/$/,'')+'#'+x.version;
    if(!unique.has(key))unique.set(key,[]);
    unique.get(key).push({source:x.source,observer:x.observer,visible:'仅线索'});
  }
  return [...unique].map(([ref,evidence])=>({ref,evidence,usable:false}));
}
function label(value){
  if(typeof value!=='string'||!value.trim()||value.length>48)return false;
  // 仅接受说明文字。斜线限中文并列项，拒绝盘符、路径、控制字符及脚本标记。
  const t=value.normalize('NFKC');
  // 句末至多一枚半角句点。仅在检查时去尾，原说明仍参与分组、选件与用前重核。
  const body=value.endsWith('.')?value.slice(0,-1):value;
  if(body!==value&&!/[\p{L}\d）)]$/u.test(body))return false;
  if(!/^[\p{L}\d :：、，,。；（）()/-]+$/u.test(body))return false;
  const unsafe=/(?:^|[^一-鿿])\/|\/(?![一-鿿])|\/.*\/|[\p{C}]/u;
  if(unsafe.test(value)||unsafe.test(t))return false;
  // 每个冒号独立验词尾，规范化前缀决定对应位置，拒绝折叠后才出现的豁免。
  // 词尾采字母数字串，仅拒绝独立单字母（盘符嫌疑）；3D:/4K:/5G:/1A:/H264: 放行，盘C:/Room B:/ＡＲ：/３Ｄ：仍拒。
  const tail=s=>/[A-Za-z0-9]+(?= *$)/.exec(s)?.[0]??'';
  const folded=[...t.matchAll(/[:：]/g)];
  let n=0;
  for(const {index} of value.matchAll(/[:：]/g)){
    const prefix=value.slice(0,index), normalized=prefix.normalize('NFKC');
    const token=tail(prefix);
    if(folded[n++]?.index!==normalized.length||/^[A-Za-z]$/.test(token)||token!==tail(normalized))return false;
  }
  return n===folded.length;
}
export function localAssets(host){
  const groups=new Map();
  for(const a of host.assets()){
    let key;
    try{
      if(!id(a?.item)||!Number.isSafeInteger(a.rev)||a.rev<1)continue;
      key=hash([a.item,a.rev]);
    }catch{continue}
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(a);
  }
  const result=[];
  for(const group of groups.values()){
    try{
      const a=group[0];
      if(group.some(x=>!Buffer.isBuffer(x.bytes)||sha(x.bytes)!==x.digest||x.tag!==a.tag||x.digest!==a.digest||x.author!==a.author||hash(x.data)!==hash(a.data)||!rights(x,host)))continue;
      if(!Buffer.isBuffer(a.bytes)||!a.bytes.length||sha(a.bytes)!==a.digest)continue;
      shape(a.data,['名称','类别','用途','平台','画幅','风格','禁忌','适用']);
      must(Object.values(a.data).every(label));
      must(tokens(a.tag).flat().includes(a.tag));
      result.push({item:a.item,layer:'asset',rev:a.rev,tag:a.tag,data:a.data,origin:a.author,
        works:[],repeated:0,effect:null,digest:a.digest,evidence:group.map(x=>x.proof),copies:group.length});
    }catch{continue}
  }
  return result;
}
