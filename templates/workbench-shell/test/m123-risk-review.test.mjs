import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import zlib from 'node:zlib';
import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import { loadLexicon, variantMetaOf } from '../src/lib/rules-loader.mjs';
import { checkWechatArticle } from '../src/lib/wechat-format-check.mjs';
import { scanTerms, runComplianceCheck, stripHtmlToVisibleText } from '../src/rules/engine.mjs';
import { ocrImage } from '../src/adapters/media/image-ocr.mjs';
import { reviewFields, guardDraftTransition } from '../src/rules/risk-review.mjs';

const lex = {...loadLexicon({userDir:''}),brand_words:['示例工具'],brand_term_warn_words:['旧称'],brand_term_replacement:'新称'};
const hits = (text, platform='zhihu_answer') => scanTerms(text,platform,lex).filter(h=>h.status!=='pass');

test('六平台八种稿型开通共用红线、图片识别和专属规则',()=>{
  for (const p of ['zhihu_article','zhihu_answer','xhs_note','xhs_video','douyin','bilibili','channels','wechat_mp']) {
    assert.equal(variantMetaOf(p)?.features.imageOcrCheck,true,p);
    for(const word of ['点赞领','复制链接回电脑','拉人头','稳赚不赔','绝对安全','二维码','https://example.org','bot-token']) {
      assert.ok(hits(word,p).some(h=>h.status==='fail'),p+word);
    }
  }
  for(const [p,words] of Object.entries(lex.platform_forbidden_words)) {
    for(const w of words) assert.ok(hits(w,p).some(h=>h.status==='fail'),p+w);
  }
  assert.deepEqual(hits('知乎专栏','zhihu_article'),[]);
  assert.ok(!JSON.stringify(hits('https://example.org/?sig=样本值')).includes('样本值'));
});

test('语境豁免与黄灯、双向报价距离、品牌口径与禁词开关',()=>{
  for(const text of ['199的课被9.9转卖','严禁加微','不要放二维码','第一步 第一个 第一次 第一阶段 第一时间 第一天']) {
    assert.deepEqual(hits(text),[],text);
  }
  assert.equal(hits('第一高手')[0].status,'warn');
  assert.match(hits('旧称')[0].detail,/新称/);
  assert.ok(hits('不要放二维码。加微获取').length);
  for (const [a,b] of [['示例工具','优惠价'],['套餐价','示例工具']]) {
    assert.equal(hits(a+'字'.repeat(30)+b)[0].status,'fail');
    assert.deepEqual(hits(a+'字'.repeat(31)+b),[]);
  }
  assert.ok(scanTerms('转发领','channels',lex,{}).every(h=>h.status==='pass'));
});

test('横竖封面与配图走共用词库，去重、降级和不越界',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'ocr-test-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const work={title:'随笔',platform:'xhs_note',cover_path:'封面.jpg',cover_portrait_path:'竖图.JPEG',
    assets_json:JSON.stringify(['封面.jpg','样例.webp','坏图.png','忽略.mp4','../外部.png'])};
  const files=[];
  const {hits}=await runComplianceCheck(work,{asset_root:root},{ocrImageFn:async file=>{
    files.push(path.basename(file));
    if(file.endsWith('坏图.png')) throw new Error('读图失败');
    return {available:true,text:file.endsWith('.webp')?'企微':'复制链接\n回电脑'};
  }});
  assert.deepEqual(files,['封面.jpg','竖图.JPEG','样例.webp','坏图.png']);
  const images=hits.filter(h=>h.rule==='IMAGE_OCR_REDLINE');
  assert.equal(images.filter(h=>h.level==='red').length,3);
  assert.ok(images.some(h=>/样例.webp.*企微/.test(h.text)));
  assert.ok(images.some(h=>/竖图.JPEG.*复制链接回电脑/.test(h.text)));
  assert.ok(images.some(h=>h.level==='yellow' && h.text.includes('人工核对')));
  assert.equal((await ocrImage(path.join(root,'缺失.png'))).available,false);
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const body = Buffer.concat([head.subarray(4), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([head, data, crc]);
}
function makeTestPng(w, h) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 0;
  const raw = Buffer.alloc((w + 1) * h, 240);
  for (let y = 0; y < h; y++) raw[y * (w + 1)] = 0;
  const idat = zlib.deflateSync(raw);
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

test('语义复检鉴权、幂等、机器否决、黄灯确认、材料变更失效和命令行回写',async t=>{
  const env=await createTestEnv();
  t.after(()=>env.cleanup());
  const {port,app,keys,tmpDir,cfg,userDir}=env;
  const {db}=app.ctx;
  fs.mkdirSync(path.join(cfg.asset_root,'视觉海报'),{recursive:true});
  fs.writeFileSync(path.join(cfg.asset_root,'视觉海报/默认封面.png'),makeTestPng(1080,1440));
  const headers={Authorization:'Bearer '+keys.botKey,'X-Bot-Name':'shiyi'};
  let n=0;
  const post=(path,body,key='review-test-'+(++n))=>httpRequest({port,path,method:'POST',headers:{...headers,'Idempotency-Key':key},body});
  const create={ext_key:'sample-review',title:'整理书桌的三个步骤',status:'ready',platform:'xhs_note',line:'B',cover_path:'视觉海报/默认封面.png',assets:['视觉海报/默认封面.png']};
  const created=await post('/api/bot/works',create);
  assert.equal(created.status,201);
  const getRow=()=>db.prepare('SELECT * FROM works WHERE ext_key=?').get(create.ext_key);
  const {id}=getRow();
  const base='/api/bot/works/'+id;
  const check=()=>httpRequest({port,headers,path:base+'/prefill-check'});
  const review=(body,key)=>post(base+'/risk-review',body,key);
  const pass={state:'pass',note:'已核对语境及画面，无夸大承诺'};
  assert.equal((await check()).status,409);
  assert.ok([401,403].includes((await httpRequest({port,path:base+'/risk-review',method:'POST',body:pass})).status));
  assert.equal((await review({...pass,note:''})).status,400);
  assert.equal((await review({...pass,version:999})).status,409);
  assert.equal((await post('/api/bot/works',{...create,status:'awaiting_publish'})).status,409);
  const saved=await review(pass,'identical-key');
  assert.equal(saved.status,200);
  assert.equal((await review(pass,'identical-key')).json.work.version,saved.json.work.version);
  assert.equal((await check()).json.draft_allowed,true);
  assert.equal(reviewFields(app.ctx,getRow()).risk_review_state,'pass');
  await guardDraftTransition(app.ctx,getRow(),{...getRow(),status:'awaiting_publish'});
  db.prepare('UPDATE works SET title=? WHERE id=?').run('复制链接回电脑',id);
  assert.equal(reviewFields(app.ctx,getRow()).risk_review_state,'unchecked');
  assert.equal((await review({...pass,confirm_warnings:true})).status,409);
  assert.equal((await review({...pass,state:'fail'})).status,200);
  db.prepare('UPDATE works SET title=? WHERE id=?').run('最好先归类',id);
  assert.equal((await review(pass)).status,409);
  assert.equal((await review({...pass,confirm_warnings:true})).status,200);
  assert.equal((await check()).status,200);
  db.prepare('UPDATE works SET title=? WHERE id=?').run(create.title,id);
  const cli=(...args)=>spawnSync(process.execPath,['bin/wb.mjs','works',...args],{
    cwd:path.resolve(import.meta.dirname,'..'),encoding:'utf8',
    env:{...process.env,WB_HOME:tmpDir,WORKBENCH_DB_PATH:cfg.db_path,WB_USER_DIR:userDir}});
  const out=cli('risk-review',id,'--state','pass','--note',pass.note);
  assert.equal(out.status,0,out.stderr);
  assert.equal(JSON.parse(cli('prefill-check',id).stdout).draft_allowed,true);
  fs.mkdirSync(cfg.asset_root,{recursive:true});
  db.prepare('UPDATE works SET copy_path=? WHERE id=?').run('sample.md',id);
  const file=path.join(cfg.asset_root,'sample.md');
  fs.writeFileSync(file,'先按使用频率分类');
  assert.equal((await review(pass)).status,200);
  fs.appendFileSync(file,'。第二步再整理。');
  assert.equal((await check()).json.draft_allowed,false);
});

const redVariants = [
  '全网第\u2060一','全网第\u00ad一','全网第&#x4e00;','全网第&zwnj;一',
  '全&#x7f51;第一','全&#x7f51;第\u2060一','全网第&#19968;','全网第&#X4E00;',
];
const yellowVariants = [
  '行业第\u2060一','行业第\u00ad一','行业第&#x4e00;','行业第&shy;一',
  '第一\u200b名','第&#x4e00;名','第&#x4e00;\u2060名','第&zwnj;一名',
  '第一名','第一名/排名第一','行业第一','史上第一','全国第一','排名第一','第一品牌',
];
const literals = [
  '全网第&amp;#x4e00;','行业第&amp;#19968;','全网第&amp;zwnj;一',
  '第&#38;#x4e00;名','第&amp;shy;一名','全网第&copy;一','日常&copy;示例',
];

function assertAd(rows, value, expected) {
  const rule = item => rows.filter(row => row.item === item).map(row => row.status);
  assert.deepEqual(rule('AD_REDLINE'), expected === 'fail' ? ['fail'] : [], value);
  assert.deepEqual(rule('AD_WARNING'), expected ? ['warn'] : [], value);
}

test('宣传词扫描统一处理格式符、数字与具名实体，保留可见分隔和转义字面量',()=>{
  const check = (value, expected) => assertAd(scanTerms(value,'douyin',lex),value,expected);
  for (const v of redVariants) check(v,'fail');
  for (const v of yellowVariants) check(v,'warn');
  for (const v of literals) check(v,null);
  const gaps = ['\u034f','\u180e','\u200b','\u200c','\u200d','\u200e','\u200f','\ufeff',
    '\ufe00','\ufe0f','\u{e0100}','\u{e0001}','&#x2060;','&#173;','&#32;',
    ...Array.from({length:16},(_,i)=>String.fromCodePoint(0x2060+i)),
    ...'zwj zwnj shy lrm rlm ZeroWidthSpace NoBreak nbsp numsp thinsp ensp emsp Tab NewLine DotDot DownBreve tdot'.split(' ').map(n=>'&'+n+';')];
  for (const gap of gaps) {
    check('全网第'+gap+'一','fail');
    check('第'+gap+'一名','warn');
    check('第'+gap+'一步',null);
  }
  for (const [value,rule] of [['加&shy;微','CONTACT_REDLINE'],['全&#x7f51;第\u2060一','AD_REDLINE'],
    ['示例&#24037;具优惠\u034f价','PRICE_REDLINE'],['旧&#x79f0;','BRAND_WARNING']]) {
    assert.ok(hits(value,'douyin').some(h=>h.item===rule),rule);
  }
  assert.ok(hits('免&#x8d39;\u2060领','channels').some(h=>h.item==='INDUCE_REDLINE'));
  assert.deepEqual(hits('示例 https://b23.tv 正文'),[]);
  assert.ok(hits('示例 https://example.org 正文').some(h=>h.item==='CONTACT_REDLINE'));
  assert.equal(stripHtmlToVisibleText('<b>&amp;#x4e00; &amp;zwnj; &amp;lt; &copy;</b>'),'&#x4e00; &zwnj; &lt; ©');
});

test('合规入口逐字段只解码一次，标题、简介、稿件和富文本的红黄灯一致',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'terms-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const cfg={asset_root:root,user_dir:''};
  for (const field of ['title','short_title','subtitle_text','desc_text','copy_path','wechat_html_path']) {
    for (const [cases,status] of [[redVariants,'fail'],[yellowVariants,'warn'],[literals,null]]) {
      for (const value of cases) {
        const html=field==='wechat_html_path';
        const work={platform:html?'wechat_mp':'douyin',title:'日常记录',[field]:value};
        if (html || field==='copy_path') {
          work[field]=html?'article.html':'copy.md';
          fs.writeFileSync(path.join(root,work[field]),html?'<p>'+value+'</p>':value);
        }
        const {result,hits}=await runComplianceCheck(work,cfg);
        assertAd(result.checklist,field+' '+value,status);
        assert.equal(result.blocking_issues.some(x=>x.startsWith('AD_REDLINE:')),status==='fail');
        assert.ok(!result.blocking_issues.some(x=>x.startsWith('AD_WARNING:')));
        assert.equal(hits.some(h=>h.rule==='AD_WARNING' && h.level==='yellow'),!!status);
      }
    }
  }
  const {result}=await runComplianceCheck({platform:'douyin',title:'全网第',desc_text:'一名'},cfg);
  assertAd(result.checklist,'字段之间不拼词',null);
  fs.writeFileSync(path.join(root,'cover.png'),makeTestPng(1080,1440));
  const note={platform:'xhs_note',title:'第一名',cover_path:'cover.png'};
  const options={ocrImageFn:async()=>({available:true,text:'正常封面'})};
  const yellow=await runComplianceCheck(note,cfg,options);
  assert.equal(yellow.level,'yellow');
  assert.equal(yellow.result.status,'ready');
  assert.deepEqual(yellow.result.blocking_issues,[]);
  for(const suffix of '梯队 性原理 人称 视角 手 批 版 季 回 层 道 项 类 点 站 晚 周 年 秒 帧 步 次 天 时间'.split(' ')){
    const value='第一'+suffix;
    assertAd(scanTerms(value,'douyin',lex),value,null);
    const normal=await runComplianceCheck({...note,title:value},cfg,options);
    assertAd(normal.result.checklist,value,null);
  }
});

test('公众号格式检查复用已解码文本，不能把转义示例再次变成宣传词',()=>{
  for (const v of [...redVariants,...yellowVariants,...literals]) {
    const {findings}=checkWechatArticle({title:'日常记录',html:'<p>'+v+'。</p>'});
    const ad=findings.filter(x=>x.code==='WECHAT_INDUCE_AND_LIMITS' && /^AD_/.test(x.detail));
    assert.equal(ad.some(x=>x.severity==='fail'),redVariants.includes(v),v);
    assert.equal(ad.some(x=>x.severity==='warn'),!literals.includes(v),v);
  }
});

test('日常序数词不报黄灯，同句排名词仍按位置提示',()=>{
  const ordinary='梯队 性原理 人称 视角 手 批 版 季 回 层 道 项 类 点 站 晚 周 年 秒 帧'.split(' ');
  const warnings=text=>hits(text,'douyin').filter(h=>h.item==='AD_WARNING');
  assert.deepEqual(ordinary.filter(w=>warnings('第一'+w).length),[]);
  for(const text of ['第一高手','行业第一','第一人称讲行业第一','第一梯队的第一高手']){
    const [warning]=warnings(text);
    assert.equal(warning.status,'warn');
    assert.ok(warning.detail.includes('「第一」第'+(text.lastIndexOf('第一')+1)+'字'));
  }
  assert.ok(hits('全网第一','douyin').some(h=>h.item==='AD_REDLINE'&&h.status==='fail'));
  assert.deepEqual(warnings('第一名').map(h=>h.status),['warn']);
});

async function reviewSetup(t){
  const env=await createTestEnv();
  t.after(()=>env.cleanup());
  const {app:{ctx},port,keys,cfg}=env;
  const cover='视觉海报/参考封面.png';
  fs.writeFileSync(path.join(cfg.asset_root,cover),makeTestPng(1080,1440));
  fs.writeFileSync(path.join(cfg.asset_root,'文案稿/另稿.md'),'修改版');
  fs.copyFileSync(path.join(cfg.asset_root,cover),path.join(cfg.asset_root,'视觉海报/另图.png'));
  const headers={Authorization:'Bearer '+keys.botKey,'X-Bot-Name':'shiyi'};
  let n=0;
  const request=(path,body,version)=>httpRequest({port,path,body,method:version?'PATCH':'POST',
    headers:{...headers,'Idempotency-Key':'review-2230-'+(++n),...(version?{'If-Match':String(version)}:{})}});
  const base='/api/bot/works';
  const create=ext_key=>({ext_key,title:'整理书桌的三个步骤',status:'ready',platform:'xhs_note',line:'B',
    plan_date:'2026-12-15',cover_path:cover,assets:[cover]});
  const row=key=>ctx.db.prepare('SELECT * FROM works WHERE ext_key=?').get(key);
  const review=async (id,state='pass')=>{
    const r=await request(base+'/'+id+'/risk-review',{state,note:'已逐项核对正文表述和封面画面'});
    assert.equal(r.status,200);
  };
  return {ctx,port,keys,request,base,create,row,review};
}

test('日历排期和未排期均按编号回显复检，材料变化即时失效',async t=>{
  const {ctx,port,keys,request,base,create,row,review}=await reviewSetup(t);
  const admin=await loginRole(port,keys.adminKey);
  const expected=new Map();
  for(const group of ['items','unscheduled']){
    for(const result of ['pass','fail','changed','unchecked']){
      const key=group+'-'+result;
      assert.equal((await request(base,create(key))).status,201);
      const {id}=row(key);
      if(group==='unscheduled') ctx.db.prepare('UPDATE works SET plan_date=? WHERE id=?').run('2026-12-16',id);
      if(result!=='unchecked') await review(id,result==='fail'?'fail':'pass');
      if(result==='changed') ctx.db.prepare('UPDATE works SET title=? WHERE id=?').run('换个标题',id);
      const fields=reviewFields(ctx,row(key));
      assert.equal(fields.risk_review_state,result==='changed'?'unchecked':result);
      if(result==='changed'){
        assert.ok(fields.risk_review_note);
        assert.equal(fields.risk_review_at,null);
      }
      expected.set(id,{group,fields});
    }
  }
  // 正式表要求日期非空。仅在测试连接用临时视图模拟可空的旧数据，不改库表和复检记录。
  const columns=ctx.db.prepare('PRAGMA table_info(works)').all()
    .map(({name})=>name==='plan_date'?"NULLIF(plan_date,'2026-12-16') AS plan_date":name);
  ctx.db.exec('CREATE TEMP VIEW works AS SELECT '+columns.join(',')+' FROM main.works');
  const r=await httpRequest({port,path:'/api/calendar?view=day&date=2026-12-15',headers:{Cookie:admin.cookie}});
  assert.equal(r.status,200);
  for(const group of ['items','unscheduled']){
    assert.equal(r.json[group].length,4);
    for(const work of r.json[group]){
      const exp=expected.get(work.id);
      assert.equal(exp.group,group);
      for(const [k,v] of Object.entries(exp.fields)) assert.equal(work[k],v);
      expected.delete(work.id);
    }
  }
  assert.equal(expected.size,0);
});

test('知识库转换保留同步分支与复检，幂等返回不重复建稿或投递',async t=>{
  const {ctx,request,base,create,row,review}=await reviewSetup(t);
  const convert=id=>request('/api/kb/inspirations/'+id+'/convert',{platform:'xhs_note',line:'B'});
  let sent=0;
  for(const [kind,status] of [['offline',202],['done',200],['retry',202],['denied',403]]){
    ctx.kb.getDoc=async()=>{
      if(kind==='offline') throw new Error('离线');
      return {status:200,data:{title:'整理书桌的三个步骤',content_sha256:'a'.repeat(64)}};
    };
    ctx.outbox.processOne=async()=>{sent++;return {ok:kind==='done',terminal:kind==='denied',status:kind==='denied'?403:503}};
    const r=await convert('doc_'+kind);
    assert.equal(r.status,status);
    if(status!==403) assert.equal(r.json.work.risk_review_state,'unchecked');
  }
  assert.equal(sent,3);
  const key='linked-review';
  assert.equal((await request(base,create(key))).status,201);
  ctx.db.prepare('UPDATE works SET source_kb_doc_id=? WHERE ext_key=?').run('doc_review',key);
  const {id}=row(key);
  const counts=()=>['works','kb_outbox'].map(table=>ctx.db.prepare('SELECT count(*) n FROM '+table).get().n);
  const before=counts();
  for(const state of ['pass','fail','changed']){
    if(state==='changed') ctx.db.prepare('UPDATE works SET title=? WHERE id=?').run('换个标题',id);
    else await review(id,state);
    const r=await convert('doc_review');
    assert.equal(r.status,200);
    assert.equal(r.json.deduplicated,true);
    assert.equal(r.json.work.id,id);
    for(const [k,v] of Object.entries(reviewFields(ctx,row(key)))) assert.equal(r.json.work[k],v);
  }
  assert.deepEqual(counts(),before);
  assert.equal(sent,3);
});

test('待发布与定时状态拒绝新建和夹带改稿，允许仅补合法平台编号',async t=>{
  const {ctx,request,base,create,row,review}=await reviewSetup(t);
  for(const status of ['awaiting_publish','scheduled']){
    const draft=create('hold-'+status);
    const target={...draft,status,scheduled_at:Date.now()+3600000};
    const counts=()=>['works','kb_outbox','workbench_kv','idempotency_keys'].map(table=>ctx.db.prepare('SELECT count(*) n FROM '+table).get().n);
    const before=counts();
    assert.equal((await request(base,target)).status,409);
    assert.deepEqual(counts(),before);
    assert.equal((await request(base,draft)).status,201);
    const get=()=>row(draft.ext_key);
    await review(get().id);
    assert.equal((await request(base,target)).status,200);
    const saved=get();
    assert.equal(saved.status,status);
    for(const change of [{copy_path:'文案稿/另稿.md'},{desc_text:'新说明'},{cover_path:'视觉海报/另图.png'},
      {platform_ref:'note-42',title:'另一篇'}]){
      assert.equal((await request(base,{...target,...change})).status,409);
      assert.deepEqual(get(),saved);
    }
    assert.equal((await request(base+'/'+saved.id,{platform_ref:'note-42'},saved.version)).status,200);
    assert.equal(get().platform_ref,'note-42');
  }
});
