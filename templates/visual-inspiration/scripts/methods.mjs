import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';

export function must(ok){if(!ok)throw Error('输入或证据不全')}
export function shape(x,required,extra=[]){
  must(x && Object.getPrototypeOf(x)===Object.prototype &&
    required.every(k=>Object.hasOwn(x,k)) && Object.keys(x).every(k=>[...required,...extra].includes(k)));
}
export const sha=x=>createHash('sha256').update(x).digest('hex');
function sorted(v){
  if(Array.isArray(v))return v.map(sorted);
  if(v&&Object.getPrototypeOf(v)===Object.prototype)
    return Object.fromEntries(Object.keys(v).sort().map(k=>[k,sorted(v[k])]));
  must(v===null||Number.isFinite(v)||['boolean','string'].includes(typeof v));return v;
}
export const hash=v=>sha(JSON.stringify(sorted(v)));
function fixed(name,pin){
  const b=readFileSync(new URL('../references/'+name+'.json',import.meta.url));
  must(sha(b)===pin);return JSON.parse(b);
}
const rows=fixed('methods','7a6915ac9914b1b42dca5e4a2575bfee2c3965714e7aaf4f1ae1137573abafd2');
const refs=fixed('anchors','fb170bf279028f6e3811ecd3fadb1fe821369490b79c8579ed97a60a6e8b60e8');
export const seeds=()=>structuredClone(rows);
export const id=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(x);
export function anchors(row,resolve){
  return row.引用.map(ref=>{
    try{
      const a=Object.values(refs).find(x=>x.ids.includes(ref));
      const src=resolve(a.tree,a.relativePath);
      must(src.tree===a.tree&&src.relativePath===a.relativePath&&sha(src.bytes)===a.sha256);
      const j=JSON.parse(src.bytes),arr=j[a.arrayKey];
      must(j.version===a.version&&Array.isArray(arr)&&arr.length===a.count&&arr.filter(x=>x[a.field]===ref).length===1);
      return {ref,version:a.version,index:a.sha256,available:true,executed:false};
    }catch{return {ref,available:false,executed:false}}
  });
}
function brightness(hex){
  const [r,g,b]=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  return r*.2126+g*.7152+b*.0722+.05;
}
// 只投影当前主流程提供的结构化变量。绝不接受原始提示词或外部描述。
export function derive(kind,fields){
  const r=structuredClone(rows.find(x=>x.编号===kind));must(r);
  const p=r.参数;
  function range(k,min,max){must(Number.isSafeInteger(fields[k])&&fields[k]>=min&&fields[k]<=max);return fields[k]}
  switch(kind){
    case 'S1': {
      shape(fields,['accent','area']);must(typeof fields.accent==='string'&&/^#[A-F0-9]{6}$/.test(fields.accent));
      must(brightness(p.主色)/brightness(fields.accent)>=4.5);
      const n=range('area',2,12);p.强调色=fields.accent;p.面积百分比=[82-n,18,n];break;
    }
    case 'S2':shape(fields,['x','y']);p.焦点=[range('x',44,91),range('y',32,78)];break;
    case 'S3':shape(fields,['heading']);p.字阶像素[0]=range('heading',48,96);
      p.行高像素=p.字阶像素.map((v,i)=>Math.ceil(v*p.行高倍数[i]/8)*8);break;
    case 'S4':shape(fields,['hold']);p.阶段[2][1]=11+range('hold',6,90);break;
    case 'S5':shape(fields,['cut']);p.景别节奏[0][1]=range('cut',12,35)-1;
      p.景别节奏[1][0]=p.卡词[1][0]=fields.cut;break;
    case 'S6':shape(fields,Object.keys(p.变量),['返工项']);
      for(const [k,values] of Object.entries(p.变量))must(values.includes(fields[k]));
      p.成稿=p.模板.replace(/\{([^}]+)\}/g,(_,k)=>fields[k]);
      if(fields.返工项!==undefined){const fix=p.返工.find(x=>x[0]===fields.返工项);must(fix);p.成稿+=fix[1]+'。'}
      r.画幅=fields.画幅;break;
  }
  return r;
}
const glossary=[['配色','palette'],['构图','composition'],['排版','typography'],['动效','motion'],['镜头','camera shot'],['提示词','prompt recipe'],['左对齐','left aligned'],['留白','negative space'],['首屏','hero section'],['课程封面','course cover'],['封面','cover'],['网页','website'],['对比','contrast'],['转场','transition'],['纸张','paper'],['清晨','morning'],['夜景','night'],['手绘','illustration'],['复用','reuse'],['远景','far view'],['横版','landscape'],['竖版','portrait'],['蓝色','blue'],['卡片','card'],['步骤','steps'],['开关','switch'],['字号','font size'],['章节','chapter'],['标题','title'],['平移','pan'],['原创','original'],...rows.map((x,i)=>[x.用途,['data card','comparison','chapter card','confirmation','demo','process cover'][i]]),...rows.map((x,i)=>[x.名称,['receipt','evidence','grid','check mark','zoom','desk'][i]])];
export function tokens(txt){
  must(typeof txt==='string'&&txt.length<=48&&txt.length>0);
  const s=txt.normalize('NFKC').trim().toLowerCase().replace(/ +/g,' ');
  const parts=s.split(' '),result=[];
  for(let start=0;start<parts.length;){
    let end=parts.length,found;
    for(;end>start;end--){
      const phrase=parts.slice(start,end).join(' ');
      found=glossary.find(pair=>pair.includes(phrase));
      if(found)break;
    }
    must(found);result.push(found);start=end;
  }
  return result;
}
export function validate(q){
  shape(q,['purpose','platform','aspect','language','intent','phrases'],['style','continuation']);
  must([...rows.map(x=>x.用途),'首屏','课程封面','转场','通用'].includes(q.purpose));
  must(['图文','视频','网页','通用'].includes(q.platform)&&['4:5','16:9','9:16','1:1','通用'].includes(q.aspect));
  must(['zh','en','ja','ko'].includes(q.language)&&['inspiration_only','usable_asset'].includes(q.intent));
  const styles=[...rows.map(x=>x.风格),'通用'];
  if(Object.hasOwn(q,'style'))must(styles.includes(q.style));
  if(Object.hasOwn(q,'continuation')){
    const c=q.continuation;shape(c,['workRef','designatedStyle']);
    must(id(c.workRef)&&styles.includes(c.designatedStyle)&&(!q.style||q.style===c.designatedStyle));
  }
  must(Array.isArray(q.phrases)&&q.phrases.length>=1&&q.phrases.length<=8);
  return q.phrases.map(tokens);
}
