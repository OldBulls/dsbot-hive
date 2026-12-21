import fs from 'node:fs'
import {manage} from './release/local.mjs'
import {workbench} from './release/host.mjs'
import {pathToFileURL} from 'node:url'
const [manifest,root,kind,op,choice,pin,code]=process.argv.slice(2)
const source=kind==='原位'?root+'/旧 工作台':undefined,target=root+'/目标'
const pkg='package'
const epoch=Symbol()
function lease(){
 const a=fs.fstatSync(Number(process.env.WORKBENCH_EXCLUSIVE_FD),{bigint:true}),b=fs.statSync(root,{bigint:true})
 if(a.dev===b.dev&&a.ino===b.ino&&a.isDirectory())return epoch
}
async function run(){
 if(!['预演','查回'].includes(op))throw Error('缺可信审批，禁止变更或启动')
 if(!lease())throw Error('未获独占授权')
 if(op==='预演'||op==='确认'){
  const {verifyInventory}=await import(new URL('./package/scripts/lib/upgrade-coverage.mjs',pathToFileURL(process.cwd()+'/')))
  verifyInventory(process.cwd()+'/package')
 }
 if(op==='运行'){
  const config={allowed_hosts:['127.0.0.1'],listen:{host:'127.0.0.1',port:0},logs_dir:process.cwd(),home_dir:source??target,
   adapters:{kb:{mode:'none'},mediaProbe:{mode:'none'},session:{mode:'manual'},supervisor:{mode:'none'},videoAi:{mode:'none'}}}
  const host=workbench({source,target,manifest,pin,pkg,config,lease,listen:true})
  const service=await host.start()
  try{
   const url='http://127.0.0.1:'+service.address.port
   console.log(JSON.stringify({版本:service.version,入口:service.entry,地址:url}))
   for await(const line of process.stdin)break
  }finally{await host.stop()}
  return
 }
 const out=await manage(op==='查回'?'加载':choice.startsWith('[')?'修复':'选择',target,manifest,pin,pkg,choice.startsWith('[')?JSON.parse(choice):choice,code,source,()=>lease()===epoch)
 if(out.runtime){
  if(!code||out.registration?.token!==code)throw Error('原号不符')
  return {状态:'已登记',版本:out.version,代:out.registration.generation,入口:out.runtime.entry}
 }
 return out
}
try{const result=await run();if(result)console.log(JSON.stringify(result))}
catch(e){console.error(/^[\u4e00-\u9fff，]+$/.test(e.message)?e.message:'操作待核，禁止自动重发');process.exitCode=1}
