import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {mkdtempSync,readFileSync,writeFileSync,existsSync,rmSync} from 'node:fs'

const root=fileURLToPath(new URL('../',import.meta.url))
function setup(t){
  const dir=mkdtempSync(join(tmpdir(),'中文 审校 '))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const src=join(dir,'原 稿.md'),plan=join(dir,'单.json'),out=join(dir,'新 稿.md')
  function run(status,...args){
    const r=spawnSync(process.execPath,[join(root,'scripts/polish.mjs'),...args],{encoding:'utf8'})
    assert.equal(r.status,status,r.stderr+r.stdout.slice(-300))
    return JSON.parse(r.stdout)
  }
  return {src,plan,out,run}
}
for(const [name,mode] of [['短','口播'],['长','知乎']]) test(name+'稿闭环',t=>{
  const {run,out}=setup(t),base=join(root,'examples',name)
  const r=run(0,'check',mode,base+'.md',base+'.json',out)
  assert.ok(r.before.hints.length>=2)
  assert.equal(r.after.hints.length,0)
  const s=readFileSync(out,'utf8')
  assert.match(s,/!\[/)
  assert.doesNotMatch(s,/编辑备注|配图说明|<!--|全方位|希望这些/)
  if(name==='长') for(const key of ['A-017','12 把','received_at','https://example.org/form','椅子已处理']) assert.ok(s.includes(key))
  run(1,'check',mode,base+'.md',base+'.json',out)
  assert.equal(readFileSync(out,'utf8'),s)
})
for(const [a,b] of [['借期 7 天。','借期 8 天。'],['重 8 克。','重 8 吨。'],['不能退。','能退。'],['仅会员可领。','会员可领。'],['先付款。','先别付款。'],['他答“好”。','他答“行”。'],['销量上升。','销量下降。'],['共三箱。','共五箱。'],['营业。','营业。\n新行']]){
 test(a,t=>{
  const {src,run,plan,out}=setup(t)
  writeFileSync(src,a)
  const p=run(0,'scan','短图文',src).template
  Object.assign(p.decisions[0],{after:b,reason:'测试'})
  writeFileSync(plan,JSON.stringify(p))
  run(b.includes('\n')?1:2,'check','短图文',src,plan,out)
  assert.ok(!existsSync(out))
  assert.equal(readFileSync(src,'utf8'),a)
 })
}
test('短句、保留理由、漏图和指纹',t=>{
 const {src,run,plan,out}=setup(t)
 writeFileSync(src,'# 标题\r\n开门。\r\n![图](a.png)')
 const {before,template:p}=run(0,'scan','公众号',src)
 assert.deepEqual(before.hints,[])
 assert.equal(p.decisions.length,1)
 writeFileSync(plan,JSON.stringify(p))
 run(1,'check','公众号',src,plan,out)
 p.decisions[0].reason='动作清楚'
 writeFileSync(plan,JSON.stringify(p))
 run(0,'check','公众号',src,plan,out)
 assert.match(readFileSync(out,'utf8'),/a.png/)
 writeFileSync(src,'# 标题\n开门。')
 run(1,'check','公众号',src,plan)
})
test('空输入、未闭合、备注夹图',t=>{
 const {src,run}=setup(t)
 for(const s of ['  ','<!--\n正文','~~~\n正文','正文\n编辑备注：![图](x)']){
   writeFileSync(src,s)
   run(1,'scan','知乎',src)
 }
})
test('不强制消灭提示',t=>{
 const {src,run,plan,out}=setup(t)
 writeFileSync(src,'再次重复练习。')
 const {template:p}=run(0,'scan','口播',src)
 p.decisions[0].reason='教练要求接着上一轮重复，保留语气'
 writeFileSync(plan,JSON.stringify(p))
 assert.equal(run(0,'check','口播',src,plan,out).after.hints.length,1)
})
