import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import zlib from 'node:zlib';
import { createTestEnv, httpRequest } from './helpers.mjs';
import { loadLexicon, variantMetaOf } from '../src/lib/rules-loader.mjs';
import { scanTerms, runComplianceCheck } from '../src/rules/engine.mjs';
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
  for(const text of ['199的课被9.9转卖','严禁加微','不要放二维码','第一步 第一个 第一次 第一阶段 第一时间 第一名']) {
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
