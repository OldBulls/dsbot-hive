import { get as httpGet } from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createShowcaseServer } from '../video-showcase.mjs';

const read = name => readFileSync(new URL('../../' + name, import.meta.url), 'utf8');
const video = name => read('templates/video-components/' + name);
const page = video('showcase/index.html');
const data = JSON.parse(page.split('id="catalog-data" type="application/json">')[1].split('</script>')[0]);
const assets = JSON.parse(video('showcase/assets.json'));

test('写作模板的字数、积木编号、索引、分册与五平台门禁', () => {
  const kb = name => read('templates/kb-copy-engine/' + name);
  const rules = kb('90_System/表达偏好_全局铁律.md');
  const blocks = kb('90_System/写作积木池.md');
  assert.ok(rules.length <= 600 && blocks.length <= 800);
  assert.equal(rules.match(/❌Before.*✅After/g).length, 6);
  assert.equal(new Set(blocks.match(/[A-D]\d/g)).size, 19);
  assert.match(kb('90_System/题材切片/_模板.md'), /出处/);
  assert.match(kb('20_Projects/selfmedia/已发索引.md'), /标题手法与积木组合/);
  const a = '34-copy-atomic-blocks.md', b = '35-douyin-video-deconstruct.md';
  for (const file of ['SKILL.md','README.md','README.en.md','README.ja.md','README.ko.md','scripts/upgrade-audit.mjs']) {
    for (const guide of [a,b]) assert.ok(read(file).includes(guide),file);
  }
  const draft = read('references/' + a);
  for (const word of ['默认在母稿','平台适配之前暂停一次','明确选择全自动','2–3 块','拟改','保真复测','商用稿','未过','dbs-content-risk-check',
    'wb.mjs wechat preflight','dbs-wechat-html','五平台轻适配','7 天禁言/封禁','小红书','抖音','B站','微信视频号','微信公众号']) assert.ok(draft.includes(word),word);
  assert.equal(draft.includes('zhihu_ai_trace_check.py'), false, '分册 34 不得保留未随包的 zhihu_ai_trace_check.py');
  const guide = read('references/' + b);
  assert.deepEqual([...guide.matchAll(/^## (.)、/gm)].map(x=>x[1]),[...'〇一二三四五']);
  for (const word of ['doc_type: source','source_platform: douyin','【听不清】','【口头声称/待核实】','【视频未提及】','【推演】','默认关闭','large-v3','ref-breakdown.mjs']) assert.ok(guide.includes(word),word);
});

test('离线展厅逐项匹配正式目录与镜头卡，预览不重复，无外部依赖', () => {
  const components = data.items.filter(x=>x.official);
  assert.equal(components.length,55);
  assert.deepEqual(data.items.map(x=>x.order),Array.from({length:55},(_,i)=>i+1));
  assert.deepEqual(components.map(x=>x.id),JSON.parse(video('catalog.json')).components.map(x=>x.id));
  assert.ok(page.includes('本地展厅 · 目录 0.8.0'), '静态 HTML 标题应同步 0.8.0');
  assert.ok(page.includes('data-tab="all">组件 <span class="tab-count">55</span>'), '静态 HTML 组件标签计数应为 55');
  assert.ok(page.includes('data-tab="mechanism">原创与机制 <span class="tab-count">25</span>'), '静态 HTML 原创与机制标签计数应为 25');
  const allowedZhTypes = new Set(['文本', '数值', '整数', '列表', '对象', '开关']);
  for (const item of components.slice(46,51)) {
    assert.equal(item.modeLabel, '双栈参数化原语');
    assert.equal(item.readinessLabel, '实渲已验真');
    for (const p of item.params) {
      assert.ok(allowedZhTypes.has(p.typeLabel), `新增展厅项 ${item.id}.${p.key} 不得裸露英文类型 ${p.typeLabel}`);
    }
  }
  const previews = components.filter(x=>x.isP0);
  assert.deepEqual(previews.map(x=>x.order),[52,53,54,55]);
  assert.equal(components.filter(x=>x.category==='mechanism').length,25);
  for (const item of previews) {
    assert.equal(item.category,'mechanism');
    assert.ok(item.params.length && item.params.every(p=>allowedZhTypes.has(p.typeLabel)));
    assert.ok(item.media.hFrames.length && item.media.vFrames.length);
    assert.equal(item.modeLabel.includes('仅支持 Remotion'),item.id==='hook-wall-claim-proof-opener');
  }
  assert.ok(page.includes('DATA.items.filter(x => x.official)'));
  assert.ok(page.includes('state.tab === "p0" && item.isP0'));
  assert.ok(page.includes("item.isP0 ? '横竖屏实渲' : '暂无实渲图'"));
  assert.equal(data.shots.length,157);
  assert.equal(new Set(data.shots.map(x=>x.name)).size,157);
  assert.ok(data.shots.every(x=>x.name && x.group && x.description));
  assert.deepEqual(data.shots.map(x=>[x.id,x.description]),JSON.parse(video('shot-cards-index.json')).items.map(x=>[x.canonicalId,x.summary]));
  assert.equal(new Set([...components,...data.shots].map(x=>x.id)).size,212);
  assert.equal(new Set(Object.values(assets)).size,76);
  assert.deepEqual(new Set(page.match(/assets\/(?:p0|adapted)\/[\w.-]+\.(?:mp4|png)/g)),new Set(Object.keys(assets)));
  assert.doesNotMatch(page,/(?:src|href)="https?:|fetch\(|XMLHttpRequest|WebSocket/i);
  assert.match(page,/default-src 'none'/);
});

test('只读展厅仅提供指定页面和预览文件，支持跳播和非法请求拒绝', async t => {
  const server = createShowcaseServer();
  t.after(()=>server.close());
  server.listen(0,'127.0.0.1');
  await once(server, 'listening');
  const get = (key,options) => fetch('http://127.0.0.1:'+server.address().port+'/'+key,options);
  assert.equal(await (await get('')).text(),page);
  const origin='http://127.0.0.1:'+server.address().port;
  const status = headers => new Promise((resolve,reject)=>{
    httpGet(origin,{headers},r=>{r.resume(); resolve(r.statusCode);}).on('error',reject);
  });
  assert.equal(await status({Host:'example.invalid'}),403);
  assert.equal(await status({Origin:'https://example.invalid'}),403);
  assert.equal(await status({Origin:'null'}),403);
  assert.equal(await status({Origin:origin}),200);
  for (const key of ['SKILL.md','..%2fSKILL.md','assets.json','assets/unknown.png']) assert.equal((await get(key)).status,404);
  assert.equal((await get('',{method:'POST'})).status,405);
  for (const key of Object.keys(assets)) {
    const r = await get(key,{method:'HEAD'});
    assert.equal(r.status,200,key);
    assert.equal(r.headers.get('content-type'),key.endsWith('.mp4')?'video/mp4':'image/png');
  }
  const clip = Object.keys(assets).find(x=>x.endsWith('.mp4'));
  for (const range of ['bytes=0-7','bytes=-8']) {
    const r = await get(clip,{headers:{range}});
    assert.equal(r.status,206);
    assert.equal((await r.arrayBuffer()).byteLength,8);
  }
  assert.equal((await get(clip,{headers:{range:'bytes=80-1'}})).status,416);
});

test('展厅帮助与端口参数校验', () => {
  const cli = (...args) => spawnSync(process.execPath,[fileURLToPath(new URL('../video-showcase.mjs',import.meta.url)),...args],{encoding:'utf8',timeout:4000});
  assert.equal(cli('--check').status,0);
  assert.match(cli('--help').stdout,/随机端口/);
  for (const value of ['-1','99999','abc']) assert.equal(cli('--port',value).status,2);
});
