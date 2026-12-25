import {must,id,shape,derive,hash,tokens,seeds} from './methods.mjs';

// 宿主交入已登记且受保护的数据库连接及能力，外部请求不能指定路径或身份。
export function library(host){
  const {db,owner,space,task}=host;
  const scope=[owner,space];
  must([...scope,task].every(id));
  const stmt=sql=>db.prepare(sql);
  const one=(q,...p)=>stmt(q).get(...scope,...p);
  const all=(q,...p)=>stmt(q).all(...scope,...p);
  const run=(q,...p)=>stmt(q).run(...scope,...p);
  const where=' WHERE owner=? AND space=? ';
  const events='SELECT * FROM vi_event'+where;
  const methods='SELECT * FROM vi_method'+where;
  function guard(mode){
    must(host.guard(mode,owner,space,task)===true);
    must(one('SELECT 1 FROM vi_scope'+where));
  }
  function transaction(mode,fn){
    let open=false,committing=false;
    try{
      guard(mode);db.exec(mode==='write'?'BEGIN IMMEDIATE':'BEGIN');open=true;guard(mode);
      const result=fn();guard(mode);committing=true;db.exec('COMMIT');open=false;
      return result;
    }catch(e){
      if(open)try{db.exec('ROLLBACK')}catch{committing=true}
      if(mode==='read')throw Error('当前记录不可用');
      return {status:committing?'unknown':e.code==='ERR_SQLITE_ERROR'&&e.errcode===5?'busy':'rejected'};
    }
  }
  function stopped(f,item){return !!one('SELECT 1 FROM vi_stop'+where+'AND family IN (?,?)',f,item??f)}
  function proof(e,revision){
    const p=host.authorize(structuredClone(e),revision,task);
    must(p&&id(p.ref)&&p.bound===hash([owner,space,task,e,revision]));return p.ref;
  }
  function event(e){
    return transaction('write',()=>{
      shape(e,['event','action','item','family','rev','reason'],['fields','tag','work','metric']);
      const {item,action,family,rev}=e;
      must(id(item)&&!/^S[1-6]$/.test(item)&&id(e.event)&&/^S[1-6]$/.test(family)&&typeof family==='string');
      must(Number.isSafeInteger(rev)&&rev>=0&&rev<1000000);
      const reasons={draft:['创作','修订'],verify:['验收通过'],reject:['不适用','退回修改'],adopt:['采用'],withdraw:['停用'],restore:['本人恢复'],observe:['实效','更正']};
      must(typeof action==='string'&&Object.hasOwn(reasons,action)&&reasons[action].includes(e.reason));
      must((action==='draft')===Object.hasOwn(e,'fields')&&(action==='draft')===Object.hasOwn(e,'tag'));
      must((action==='observe')===Object.hasOwn(e,'metric'));
      must(['adopt','observe'].includes(action)===Object.hasOwn(e,'work'));
      if(Object.hasOwn(e,'work'))must(id(e.work));
      const key=hash(e),prior=one(events+'AND task=? AND action=? AND event=?',task,action,e.event);
      const alias=one('SELECT seq,digest FROM vi_alias'+where+'AND task=? AND action=? AND event=?',task,action,e.event);
      if(alias)must(alias.digest===key&&!prior);
      const current=one(methods+'AND item=? ORDER BY rev DESC LIMIT 1',item);
      must(!current||current.family===family);
      const control=['restore','withdraw'].includes(action);
      must(action==='withdraw'||host.rights(family,item)===true);
      if(prior||alias){
        must(!stopped(family,item)||action==='withdraw');
        const old=one(methods+'AND item=? AND rev=?',item,rev);
        const committed=prior??one(events+'AND seq=?',alias.seq);
        if(alias){
          // 允许跨任务重复采用。别名按本任务校验，原采用按作品与版本核对。
          must(action==='adopt'&&old?.state==='verify'&&committed?.action===action&&
            committed.item===item&&committed.family===family&&committed.rev===rev&&committed.work===e.work);
        }else must(prior.digest===key);
        proof(e,old?hash(JSON.parse(old.params)):null);
        const saved=JSON.parse(committed.receipt);
        must(saved.status==='committed'&&saved.seq===committed.seq&&saved.item===item&&
          saved.rev===committed.rev&&saved.action===action);
        return saved;
      }
      const target=one(methods+'AND item=? AND rev=?',item,rev);
      if(control){
        const last=one(events+"AND item=? AND action IN ('withdraw','restore') ORDER BY seq DESC LIMIT 1",item);
        must(item==='group'+family||current);
        must(rev===(last?.seq??0)&&stopped(item==='group'+family?family:item)===(action==='restore'));
      }else{
        must(!stopped(family,item)&&!item.startsWith('group'));
        if(action!=='observe')must((current?.rev??0)===rev);
      }
      const evidence=proof(e,target?hash(JSON.parse(target.params)):null);
      const next=action==='draft'?rev+1:rev;
      const receipt={status:'committed',item,rev:next,action};
      if(action==='draft'){
        must(!current||current.state!=='draft');
        must(tokens(e.tag).flat().includes(e.tag));
        receipt.content=derive(family,e.fields);
      }else if(!control){
        must(target);
        if(['verify','reject'].includes(action))must(target.state==='draft');
        else must(target.state==='verify');
        if(action==='adopt'){
          const old=one(events+"AND item=? AND rev=? AND work=? AND action='adopt'",item,rev,e.work);
          if(old){
            run('INSERT INTO vi_alias VALUES(?,?,?,?,?,?,?)',task,action,e.event,key,old.seq);
            return JSON.parse(old.receipt);
          }
        }
        if(action==='observe'){
          must(one(events+"AND item=? AND rev=? AND work=? AND action='adopt'",item,rev,e.work));
          const m=e.metric;
          shape(m,['name','direction','platform','unit','window','samples','population','value','observed','start','end','synthetic']);
          must(['完成率','点击率'].includes(m.name)&&['高','低'].includes(m.direction)&&m.unit==='百分比'&&
            m.platform===JSON.parse(target.params).平台&&['自然','全部'].includes(m.population)&&
            Number.isSafeInteger(m.samples)&&m.samples>0&&Number.isFinite(m.value)&&m.value>=0&&m.value<=100&&
            [m.start,m.end,m.observed,m.window].every(Number.isSafeInteger)&&m.start>0&&m.start<m.end&&m.end<=m.observed&&
            m.observed<=Date.now()&&m.window===m.end-m.start&&typeof m.synthetic==='boolean');
          const old=one(events+"AND item=? AND rev=? AND work=? AND action='observe' AND json_extract(receipt,'$.metric.name')=? ORDER BY seq DESC LIMIT 1",item,rev,e.work,m.name);
          if(old){const prev=JSON.parse(old.receipt).metric;must(e.reason==='更正'&&prev.synthetic===m.synthetic&&prev.observed<m.observed)}
          else must(e.reason==='实效');
          receipt.metric=m;
        }
      }
      const result=run('INSERT INTO vi_event(owner,space,task,action,event,digest,item,family,rev,work,evidence,receipt) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
        task,action,e.event,key,item,family,next,e.work??null,evidence,'{}');
      receipt.seq=Number(result.lastInsertRowid);receipt.reason=e.reason;
      stmt('UPDATE vi_event SET receipt=?'+where+'AND seq=?').run(JSON.stringify(receipt),...scope,receipt.seq);
      if(control){
        const lineage=item==='group'+family?family:item;
        if(action==='withdraw')run('INSERT INTO vi_stop VALUES(?,?,?,?)',lineage,receipt.seq);
        else run('DELETE FROM vi_stop'+where+'AND family=?',lineage);
      }else if(action==='draft'){
        run('INSERT INTO vi_method VALUES(?,?,?,?,?,?,?,?,?,?)',item,next,receipt.seq,family,JSON.stringify(receipt.content),'draft',owner,e.tag);
      }else if(action==='verify'||action==='reject'){
        const update=stmt('UPDATE vi_method SET state=?'+where+"AND item=? AND rev=? AND state='draft'");
        must(update.run(action,...scope,item,rev).changes===1);
      }
      return receipt;
    });
  }
  function snapshot(){
    return transaction('read',()=>{
      const blocked=new Set(all('SELECT family FROM vi_stop'+where).map(x=>x.family));
      const active=all(methods+"AND state='verify' ORDER BY rev ASC");
      const latest=new Map(active.map(x=>[x.item,x]));
      const history=all(events+"AND action IN ('adopt','observe') ORDER BY seq DESC");
      const rows=[];
      const decisions=all(events+"AND action IN ('withdraw','restore') ORDER BY seq DESC");
      function add(item,family,rev,data,tag,layer,origin){
        if(blocked.has(family)||blocked.has(item)||host.rights(family,item)!==true)return;
        const related=history.filter(x=>x.item===item&&x.rev===rev);
        const works=related.filter(x=>x.action==='adopt').map(x=>x.work);
        const recent=[...new Set(history.filter(x=>x.family===family&&x.action==='adopt').map(x=>x.work))].slice(0,5);
        const repeated=recent.filter(w=>history.some(x=>x.action==='adopt'&&x.work===w&&x.item===item)).length;
        const observations=related.filter(x=>x.action==='observe').map(x=>JSON.parse(x.receipt).metric)
          .filter(x=>!x.synthetic&&x.name===host.indicator).sort((a,b)=>b.observed-a.observed);
        const effect=observations.length&&observations[0].observed!==observations[1]?.observed?observations[0]:null;
        rows.push({decision:decisions.find(d=>d.item===item||d.item==="group"+family)?.seq??0,item,family,rev,data,tag,layer,works,repeated,effect,origin});
      }
      for(const row of seeds())add(row.编号,row.编号,1,row,row.类别,'seed','original');
      for(const r of latest.values()){
        const original=one(events+'AND seq=?',r.seq);
        add(r.item,r.family,r.rev,JSON.parse(r.params),r.tag,'personal',original.evidence);
      }
      return rows;
    });
  }
  function pending(){
    return transaction('read',()=>all(methods+"AND state='draft' AND author=?",owner)
      .filter(r=>!stopped(r.family,r.item)&&host.rights(r.family,r.item)===true)
      .map(r=>({item:r.item,rev:r.rev,params:JSON.parse(r.params)})));
  }
  return {event,snapshot,pending};
}
