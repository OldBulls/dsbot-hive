import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import {applyUpdate,checkUpdates,readSkillManifest,isValidSemver,semverCompare} from '../update.mjs';
import {runUpgradeAudit} from '../upgrade-audit.mjs';
import {runSelfTest} from '../upgrade-workbench.mjs';
import {normalizeCompletedSteps} from '../preflight.mjs';
import {mergePlaybooks} from '../playbook-merge.mjs';
import {readState} from '../state-ctl.mjs';
import {detectDualSkillCopies,probeOptionalTranscription,findDshProfilePackageDirs} from './paths.mjs';
import {atomic,canonicalTarget,commitDisk,discoverTargets,preview,separate} from './upgrade-disk.mjs';
import {core,digest,ensure,hashAt,read,regular,sha,verifyInventory} from './upgrade-coverage.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url));
const steps=['s0-probe','s1-install','s2-workbench','s3-deps','s4-xpan','s5-team','s6-verify','s7-first-run'];
const retry='node scripts/update.mjs flow --json';
const message=e=>String(e.message||e);
const keyFor=(dir,key)=>digest(dir).slice(0,12)+'/'+key;

export function route(state,dirs,traces=false) {
  if(!state) return dirs.length||traces?'locate':'install';
  ensure(isValidSemver(state.skillVersion)&&Array.isArray(state.completedSteps),'进度损坏，请先定位备份');
  const {completed,skipped}=normalizeCompletedSteps(state);
  const missing=steps.find(s=>!completed.has(s)&&!(s==='s4-xpan'&&skipped.has(s)));
  if(!dirs.length&&completed.has('s2-workbench')) return 'locate';
  return missing||'review';
}
export function dbStatus(dir,pkg,approvedPath) {
  const required=pkg.files.filter(f=>/^src\/migrations\/\d+_.*\.sql$/.test(f.path));
  if(!required.length){
    const absent=!pkg.files.some(f=>f.path==='src/db.mjs');
    return {ok:absent,status:absent?'不适用':'缺少迁移清单',count:0};
  }
  const cfg=hashAt(dir,'config.json')?read(regular(dir,'config.json')):{};
  const configured=path.resolve(dir,cfg.db_path||'workbench.sqlite');
  const file=approvedPath||configured;
  ensure(typeof file==='string'&&path.isAbsolute(file),'数据库必须为绝对路径');
  const rel=path.relative(dir,file);
  const external=path.isAbsolute(rel)||rel==='..'||rel.startsWith('..'+path.sep);
  if(external&&!approvedPath) return {ok:false,status:'外置库需独立授权',configured,external,
    approvalArgs:['--runtime-db',dir,file]};
  const candidate=external?file:regular(dir,rel.split(path.sep).join('/'));
  const stat=fs.lstatSync(candidate,{throwIfNoEntry:false,bigint:true});
  if(!stat?.isFile()||!stat.size) return {ok:false,status:'请定位监听进程实际打开的数据库，按分册 20 指定路径'};
  return {ok:false,status:'已定位待核',required,dbFile:fs.realpathSync(candidate),configured,external,
    identity:String(stat.dev)+':'+String(stat.ino)};
}

// 仅读取 SQLite 格式头，不访问业务行。主库、日志与共享索引需互相吻合。
function sqliteHeader(file,size){
  const st=fs.lstatSync(file);
  ensure(st.isFile()&&st.nlink===1,'数据库伴随路径不唯一');
  const fd=fs.openSync(file,'r');
  try {
    const buf=Buffer.alloc(size);
    ensure(fs.readSync(fd,buf,0,size,0)===size,'数据库伴随文件头不完整');
    return buf;
  } finally {fs.closeSync(fd);}
}
function checkWal(file){
  const main=sqliteHeader(file,20);
  const index=sqliteHeader(file+'-shm',96);
  const native=os.endianness()==='LE'?'readUInt32LE':'readUInt32BE';
  ensure(main[18]===2&&main[19]===2&&index[native](0)===3007000&&index[12]===1&&
    index.subarray(0,48).equals(index.subarray(48)),'数据库伴随索引不符或正在变化，请稍后重验');
  if(fs.lstatSync(file+'-wal').size===0){
    ensure(index[native](16)===0,'数据库伴随日志与索引不一致');
    return;
  }
  const wal=sqliteHeader(file+'-wal',32);
  const page=main.readUInt16BE(16);
  ensure([0x377f0682,0x377f0683].includes(wal.readUInt32BE(0))&&wal.readUInt32BE(4)===3007000&&
    wal.readUInt32BE(8)===(page===1?65536:page)&&wal.subarray(16,24).equals(index.subarray(32,40)),
    '数据库伴随日志格式或关联信息不符');
}

// 对健康请求的已连接四元组取证。只列目标进程的句柄，不读环境、其他库或业务数据。
function observeHandles(row,dbFile,clientPort,evidence){
  const {pid,port}=row;
  const files=[]; // 每个描述符单独计数，同一文件可能同时被当成日志和独立库。
  const identityOf=file=>{
    if(process.platform!=='darwin') return file;
    const st=fs.lstatSync(file,{bigint:true,throwIfNoEntry:false});
    return st?.isFile()?'D0x'+st.dev.toString(16)+':i'+st.ino:null;
  };
  let listening=false,connected=false;
  const addr='127.0.0.1';
  if(process.platform==='darwin'){
    const result=spawnSync('/usr/sbin/lsof',['-nP','-a','-p',String(pid),'-F0pftnDi'],{encoding:'utf8',timeout:5000});
    ensure(result.status===0&&result.stdout.startsWith('p'+pid+'\0'),'无法检查监听进程句柄');
    for(const record of result.stdout.split('\0\n')){
      const [fd,...fields]=record.split('\0');
      if(!/^f\d+$/.test(fd)) continue;
      const name=fields.find(x=>x.startsWith('n'))?.slice(1);
      if(fields.includes('tIPv4')){
        if(name===addr+':'+port||name==='*:'+port) listening=true;
        if(name===addr+':'+port+'->'+addr+':'+clientPort) connected=true;
      }
      if(dbFile&&fields.includes('tREG')&&Number(fd.slice(1))>=3) files.push(fields.find(x=>x.startsWith('D'))+':'+fields.find(x=>x.startsWith('i')));
    }
  } else if(process.platform==='linux'){
    const base='/proc/'+pid;
    const owned=new Set();
    for(const fd of fs.readdirSync(base+'/fd')){
      const f=base+'/fd/'+fd;
      try {
        const name=fs.readlinkSync(f);
        if(name.startsWith('socket:')) owned.add(name);
        else if(dbFile&&Number(fd)>=3&&fs.statSync(f).isFile()) files.push(name);
      } catch(e){if(e.code!=='ENOENT') throw e;}
    }
    const hex=n=>Number(n).toString(16).toUpperCase().padStart(4,'0');
    const local='0100007F:'+hex(port);
    for(const line of fs.readFileSync(base+'/net/tcp','utf8').trim().split('\n').slice(1)){
      const fields=line.trim().split(/\s+/);
      if(!owned.has('socket:['+fields[9]+']')) continue;
      if(fields[3]==='0A'&&[local,'00000000:'+hex(port)].includes(fields[1])) listening=true;
      if(fields[3]==='01'&&fields[1]===local&&fields[2]==='0100007F:'+hex(clientPort)) connected=true;
    }
  } else if(process.platform==='win32'){
    const cmd='Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort '+port+
      ' -RemoteAddress 127.0.0.1 -RemotePort '+clientPort+' -State Established -ErrorAction Stop | Select-Object -ExpandProperty OwningProcess';
    const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
    const result=spawnSync(ps,['-NoProfile','-NonInteractive','-Command',cmd],{encoding:'utf8',timeout:4000});
    ensure(result.status===0&&result.stdout.trim()===String(pid),'健康请求与监听进程不符');
    if(!dbFile) return;
    const h=row.dbHandle;
    ensure(h?.pid===pid&&h.port===port&&h.file===dbFile&&h.address===addr&&
      Array.isArray(h.databaseFiles)&&h.databaseFiles.length===1&&h.databaseFiles[0]===dbFile&&
      Number.isSafeInteger(h.observedAt)&&h.observedAt>=evidence.issued&&h.observedAt<=Date.now(),'需本轮系统句柄与唯一业务库实测记录');
    return;
  } else throw Error('当前系统无法核对监听进程');
  ensure(listening,'健康响应与 IPv4 监听进程不符，请核对地址及端口');
  if(clientPort!==null&&!connected) return false; // 监听已确认，等待服务端接收这一条连接。
  if(!dbFile) return;
  ensure(files.includes(identityOf(dbFile)),'监听进程未打开指定数据库');
  // 额外普通文件用途不明时宁可挂起，不能凭扩展名排除无后缀的数据库。
  const extra=files.filter(f=>f!==identityOf(dbFile));
  if(extra.length){
    const wal=identityOf(dbFile+'-wal'),shm=identityOf(dbFile+'-shm');
    ensure(extra.every(f=>f===wal||f===shm),'进程有多个文件句柄，无法确认唯一业务库；请核对辅助库并单独启动后复验');
    ensure(new Set(extra).size===extra.length,'数据库伴随文件存在重复句柄，无法确认唯一业务库');
    ensure(extra.length===2&&files.includes(wal)&&files.includes(shm),'无法确认数据库伴随文件属于当前库');
    checkWal(dbFile);
  }
}

export async function verifyOpenDb(item,evidence){
  const {dbFile,required,identity}=item.database;
  const row=evidence.items.find(x=>x.id===keyFor(item.dir,'运行进程'));
  ensure(Number.isInteger(row?.port)&&row.port>0&&row.port<=65535,'缺少进程监听端口');
  if(!item.health.fingerprint) verifyServiceEntry(item,row.pid);
  if(required){
    ensure(row.dbFile===dbFile&&row.dbSource?.trim?.(),'缺少进程实际打开的数据库证据，请核对配置及启动覆盖项');
    const st=fs.statSync(dbFile,{bigint:true});
    ensure(identity===String(st.dev)+':'+String(st.ino),'数据库已更换，请重新预演');
  }
  const agent=new http.Agent({keepAlive:true});
  try {
    const deadline=performance.now()+8000;
    await new Promise((resolve,reject)=>{
      const req=http.request({agent,hostname:'127.0.0.1',port:row.port,path:'/api/health',signal:AbortSignal.timeout(8000)},res=>{

        let text='';
        res.setEncoding('utf8');
        res.on('data',chunk=>{text+=chunk;if(text.length>65536) res.destroy(Error('健康响应过大'));});
        res.on('error',reject);
        res.on('end',()=>{
          try {
            const data=JSON.parse(text);
            ensure(res.statusCode===200&&data?.ok===true&&!['down','failed','error'].includes(data.status)&&
              (data.workbenchVersion??data.version??null)===item.health.version&&
              (data.coreManifestSha256??null)===item.health.fingerprint,'本次进程健康响应与预演不符');
            if(process.platform!=='win32') observeHandles(row,required?dbFile:null,null,evidence);
            if(required) verifyDb(item);
            resolve();
          } catch(e){reject(e);}
        });
      });
      // 先确认已接收连接的进程，再发送请求，避免短连接在响应结束时已释放。
      req.once('socket',socket=>socket.once('connect',async()=>{
        try {
          ensure(socket.localPort&&!socket.destroyed,'健康连接已关闭，无法取得进程归属');
          const clientPort=socket.localPort;
          for(let wait=40;;wait=Math.min(250,wait*2)){
            ensure(!req.destroyed&&!socket.destroyed&&socket.localPort===clientPort,'健康连接已关闭，无法核验归属');
            const bound=observeHandles(row,required?dbFile:null,clientPort,evidence);
            const remaining=deadline-performance.now();
            ensure(remaining>0,'本轮健康核验超时，未确认连接归属');
            if(bound!==false) break;
            await new Promise(done=>setTimeout(done,Math.min(wait,remaining)));
          }
          req.end();
        } catch(e){req.destroy(e);}
      }));
      req.on('error',reject);
    });
  } finally { agent.destroy(); }
}
export function verifyDb(item) {
  const {dbFile,required}=item.database;
  if(!required) return;
  const db=new DatabaseSync(dbFile,{readOnly:true});
  try {
    const applied=db.prepare('SELECT version,name,checksum FROM schema_migrations').all();
    for(const f of required) ensure(applied.some(row=>row.name===path.basename(f.path)&&
      Number(row.version)===parseInt(row.name,10)&&row.checksum===f.sha256),'迁移未验证：'+f.path);
    ensure(db.prepare('PRAGMA integrity_check').get().integrity_check==='ok','数据库完整性异常');
    item.database={...item.database,ok:true,status:'迁移与完整性已验证'};
  } finally {db.close();}
}
export function protectMigration(dir,ctx) {
  const temp=dir+'-v2';
  const paths=[...ctx.dirs,ctx.skillDir,ctx.backup,ctx.stateFile];
  separate([...paths,temp]);
  for(const file of paths){
    const first=path.relative(path.dirname(dir),file).split(path.sep)[0].toLowerCase();
    ensure(!first.startsWith(path.basename(dir).toLowerCase()+'-1.x-')&&!first.startsWith('.workbench-switch-'),'切换保留路径与登记目录重叠');
  }
  ensure(!fs.lstatSync(temp,{throwIfNoEntry:false}),'迁移临时目录已存在，请先定位并保护：'+temp);
}
function claims(rows,report,state,home,dir) {
  const result=[];
  const checks=new Map(report.checks.map(c=>[c.id,c]));
  for(const r of rows) {
    let status='待核',optional=r.optional,action=r.action;
    if(r.method==='package') status='包已核验';
    else if(r.method==='skill'){
      const name=r.id.split('/').at(-1);
      const file=path.join(home,'.agents','skills',name,'SKILL.md');
      if(checks.get('classASkills')?.evidence?.unverifiedClassA?.includes(name)) status='未完成';
      else if(fs.existsSync(file)&&fs.statSync(file).isFile()&&fs.statSync(file).size) status='已落盘';
      else if(!optional) status='需授权';
    } else if(r.method==='role') {
      if(state?.teamMode==='full11') optional=false;
    } else if(r.id.startsWith('audit/')){
      const c=checks.get(r.method);
      if(c?.status==='ok') status='已验证';
      else if(c?.status!=='needsMainBot') {status='未完成';action=c?.fix||c?.detail||'体检缺项';}
    }
    result.push({id:keyFor(dir,r.id),optional,status:optional?(r.id==='runtime/obsidianCli'&&state?.skippedOptionalSteps?.includes('obsidian-cli')?'已跳过':'可选'):status,action,packageVerified:true});
  }
  return result;
}
function attestations(item) {
  const fields=item.abilities.filter(a=>!a.optional&&a.status==='待核').map(a=>a.id);
  for(const key of ['分组','权限','任务去重','引导选择']) fields.push(keyFor(item.dir,key));
  if(!item.runtimeVerified) fields.push(keyFor(item.dir,'运行进程'));
  return fields;
}
function options(argv) {
  const [cmd,...rest]=argv;
  ensure(['flow','check','apply'].includes(cmd),'用法：'+retry);
  const o={cmd,targets:[],dbPaths:new Map(),resumePids:new Map()};
  for(let i=0;i<rest.length;i++){
    const k=rest[i];
    if(k==='--resume-pid'){
      const dir=rest[++i],pid=Number(rest[++i]);
      ensure(dir&&path.isAbsolute(dir)&&Number.isSafeInteger(pid)&&pid>0&&pid<=2147483647&&!o.resumePids.has(dir),'请指定工作台绝对路径和进程号');
      o.resumePids.set(dir,pid);
    } else if(k==='--runtime-db'){
      const dir=rest[++i],file=rest[++i];
      ensure(dir&&file&&path.isAbsolute(dir)&&path.isAbsolute(file)&&!o.dbPaths.has(dir),'请逐目标指定绝对工作台路径和实际库路径');
      o.dbPaths.set(dir,file);
    } else if(['--dry-run','--yes','--skip-start','--skip-selftest','--json'].includes(k)) o[k.slice(2)]=true;
    else {
      ensure(['--state-file','--target','--skill-dir','--template-dir','--backup-dir','--plan','--evidence'].includes(k),'参数无效：'+k);
      const val=rest[++i];
      ensure(val&&!val.startsWith('--'),'缺少值：'+k);
      if(k==='--target') o.targets.push(val);
      else o[k.slice(2)]=val;
    }
  }
  return o;
}
function inspectPaths(o) {
  const home=process.env.HOME||process.env.USERPROFILE||os.homedir();
  const skillDir=fs.realpathSync(o['skill-dir']||root);
  ensure(skillDir===fs.realpathSync(root),'仅检查本次独立包，其他目录保持原状');
  const source=fs.realpathSync(o['template-dir']||path.join(skillDir,'templates','workbench-shell'));
  ensure(source===path.join(skillDir,'templates','workbench-shell'),'仅允许使用当前正式包内工作台');
  const stateFile=path.resolve(o['state-file']||process.env.DSBOT_HIVE_STATE_FILE||path.join(home,'.dsbot-hive','state.json'));
  const statePath=regular(path.dirname(stateFile),path.basename(stateFile));
  const state=readState(statePath);
  ensure(state || !fs.lstatSync(statePath,{throwIfNoEntry:false}),'进度文件无效，请先定位备份');
  for(const key of ['skippedOptionalSteps','skippedSteps','completedSteps']){
    if(state?.[key]!==undefined) ensure(Array.isArray(state[key])&&state[key].every(v=>typeof v==='string'),'进度字段损坏：'+key);
  }
  const dirs=discoverTargets({state,targets:o.targets,homeDir:home});
  const backup=path.resolve(o['backup-dir']||path.join(home,'.dsbot-hive','backups'));
  let parent=backup;
  while(!fs.lstatSync(parent,{throwIfNoEntry:false})) parent=path.dirname(parent);
  const realBackup=path.join(fs.realpathSync(parent),path.relative(parent,backup));
  separate([...dirs,skillDir,realBackup,stateFile]);
  const copies=detectDualSkillCopies({homeDir:home});
  const exists=f=>!!fs.lstatSync(f,{throwIfNoEntry:false});
  const plugins=findDshProfilePackageDirs({homeDir:home,checkComplete:exists});
  ensure(copies.fileRoots.every(dir=>!exists(dir)||copies.installed.includes(dir))&&plugins.every(p=>copies.pluginDirs.includes(p)),'发现残缺技能目录，请先备份并经独立离线核验后再修复');
  ensure(!copies.hasDualCopy&&copies.pluginDirs.length<=1,'存在多个技能副本，请先定位并备份，经独立离线核验后再保留一个');
  ensure(!copies.activeDir||fs.realpathSync(copies.activeDir)===skillDir,'当前技能与已安装来源不一致');
  return {home,skillDir,source,stateFile,state,dirs,backup:realBackup,copies};
}
// 只接受安装器的直接 Node 启动形式。只在内存中比对，不输出进程参数。
function verifyServiceEntry(item,pid){
  if(process.platform==='darwin'){
    const result=spawnSync('/usr/sbin/lsof',['-nP','-a','-p',String(pid),'-d','cwd','-F0n'],{encoding:'utf8',timeout:3000,env:{LC_ALL:'en_US.UTF-8'}});
    ensure(result.status===0&&result.stdout.split('\0').includes('n'+item.dir),'进程工作目录与登记目录不符');
  } else if(process.platform==='linux'){
    ensure(fs.realpathSync('/proc/'+pid+'/cwd')===item.dir,'进程工作目录与登记目录不符');
  }
  const rel='src/server.mjs';
  const file=regular(item.dir,rel);
  ensure(item.disk[rel]&&hashAt(item.dir,rel)===item.disk[rel],'当前服务入口未通过清单校验');
  let args;
  if(process.platform==='linux'){
    args=fs.readFileSync('/proc/'+pid+'/cmdline','utf8').split('\0');
    if(args.at(-1)==='') args.pop();
    ensure(path.basename(args.shift())==='node','未识别 Node 服务入口');
  } else {
    const win=process.platform==='win32';
    const result=win
      ? spawnSync(path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
        ['-NoProfile','-NonInteractive','-Command',"[Console]::OutputEncoding=[Text.Encoding]::UTF8; (Get-CimInstance Win32_Process -Filter 'ProcessId="+pid+"').CommandLine"],{encoding:'utf8',timeout:4000})
      : spawnSync('/bin/ps',['-ww','-p',String(pid),'-o','command='],{encoding:'utf8',timeout:3000,env:{LC_ALL:'en_US.UTF-8'}});
    const line=result.stdout?.trim()||'';
    // macOS 的 command 不保留 shell 引号。用系统单独给出的 argv[0] 定位边界，
    // 余下部分仅允许安装器选项和一个完整入口路径，不搜索命令中的任意 node 字样。
    let match;
    if(win){
      match=/^(?:"[^"]*\\node\.exe"|\S*\\node\.exe|node(?:\.exe)?)\s+(.+)$/i.exec(line);
    } else {
      const comm=spawnSync('/bin/ps',['-ww','-p',String(pid),'-o','comm='],
        {encoding:'utf8',timeout:3000,env:{LC_ALL:'en_US.UTF-8'}});
      const executable=comm.stdout?.trim()||'';
      ensure(comm.status===0&&path.basename(executable)==='node'&&
        !/[\r\n]/.test(executable)&&line.startsWith(executable+' '),'无法确认 Node 可执行文件与入口边界');
      match=[line,line.slice(executable.length+1)];
    }
    ensure(result.status===0&&match,'无法识别直接启动的 Node 服务入口');
    const entry=match[1].replace(/^(?:--no-warnings\s+)?(?:--\s+)?/,'');
    args=[win?entry.replace(/^"([^"]+)"$/,'$1'):entry];
  }
  if(args[0]==='--no-warnings') args.shift();
  if(args[0]==='--') args.shift();
  const entry=args[0];
  ensure(args.length===1 && (path.isAbsolute(entry)||
    (process.platform!=='win32'&&[rel,'./'+rel].includes(entry))) &&
    fs.existsSync(path.resolve(item.dir,entry))&&path.relative(file,fs.realpathSync(path.resolve(item.dir,entry)))==='','进程服务入口与工作台不符，请从登记目录直接启动当前 src/server.mjs');
}

function matchTargets(input,dirs){
  const normalized=new Map();
  for(const [dir,value] of input||[]){
    const real=canonicalTarget(dir);
    const match=dirs.find(d=>real&&path.relative(d,real)==='');
    ensure(match,'取证路径未登记，请使用本轮 targets 中的工作台目录');
    ensure(!normalized.has(match),'同一工作台重复提交取证参数');
    normalized.set(match,value);
  }
  return normalized;
}

// 无运行指纹时，通过本次健康连接确认监听者，启动时间必须晚于已核实的文件。
async function checkRestart(item,pid){
  const last=Math.max(...Object.entries(item.disk).filter(([,sum])=>sum).map(([f])=>fs.statSync(regular(item.dir,f)).mtimeMs));
  const started=()=>{
    if(process.platform==='win32'){
      const ps=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
      const r=spawnSync(ps,['-NoProfile','-NonInteractive','-Command','([DateTimeOffset](Get-Process -Id '+pid+').StartTime).ToUnixTimeMilliseconds()'],{encoding:'utf8',timeout:4000});
      return Number(r.stdout);
    }
    const r=spawnSync(process.platform==='darwin'?'/bin/ps':'/usr/bin/ps',['-p',String(pid),'-o','lstart='],
      {encoding:'utf8',timeout:3000,env:{LC_ALL:'C',TZ:'UTC0'}});
    return Date.parse((r.stdout||'').trim()+' UTC');
  };
  const time=started();
  ensure(time>last&&time<=Date.now(),'无法证明进程晚于实盘修复启动，请核对后重启');
  await verifyOpenDb({...item,database:{}},{items:[{id:keyFor(item.dir,'运行进程'),port:item.port,pid}]});
  ensure(started()===time,'核对期间服务已切换');
  return {pid,startedAt:time};
}
export async function inspect(o) {
  const {home,skillDir,source,stateFile,state,dirs,backup,copies}=inspectPaths(o);
  const historical=copies.fileRoots.some(dir=>fs.lstatSync(path.join(path.dirname(dir),'ai-team-bootstrap'),{throwIfNoEntry:false})) ||
    findDshProfilePackageDirs({homeDir:home,packageName:'ai-team-bootstrap',checkComplete:f=>!!fs.lstatSync(f,{throwIfNoEntry:false})}).length>0;
  const traces=['ai-team/kb','ai-team/projects','.dsbot-hive/state.json.bak','.dsbot-hive/playbook-local','.dsbot-hive/backups','.dsbot-hive/secrets'].some(f=>fs.lstatSync(path.join(home,f),{throwIfNoEntry:false}));
  let stage=route(state,dirs,traces);
  if(historical) stage="locate";
  const dbPaths=matchTargets(o.dbPaths,dirs);
  const resumePids=matchTargets(o.resumePids,dirs);
  const inv=verifyInventory(skillDir);
  const pkg=core(source);
  const checked=checkUpdates({targets:dirs,skillDir,stateFile,templateDir:source});
  const version=checked.skill.local;
  ensure(isValidSemver(version)&&version===read(path.join(skillDir,'package.json')).version,'正式包版本不一致');
  ensure(!state||semverCompare(state.skillVersion,version)<=0,'禁止降级');
  ensure(pkg.version===read(path.join(skillDir,'versions.manifest.json')).templateVersions.workbenchShell,'工作台清单与正式版不符');
  const pb=mergePlaybooks({skillDir,localDir:path.join(home,'.dsbot-hive','playbook-local'),dryRun:true});
  const items=[];
  for(const wb of checked.workbenches) {
    const {dir,decision}=wb;
    const item={dir,decision,ready:false,needsWrite:false};
    items.push(item);
    try {
      ensure(!wb.pendingSwitch,'存在中断切换记录，按 08 核对原目录与备份后恢复');
      if(decision.kind==='fresh'||decision.code==='UNKNOWN_DIR'){
        stage='locate';
        item.status='locate';
        item.next='登记目录失联或缺少可靠代数证据，先定位原目录和状态备份，不重装';
        continue;
      }
      ensure(decision.kind!=='blocked',decision.msg||decision.code);
      if(decision.kind==='migrate-1x-to-2'){
        ensure(!decision.needConfirm,'旧目录代数不明，请先定位');
        protectMigration(dir,{dirs,skillDir,backup,stateFile});
        item.migration=await applyUpdate({target:dir,skillDir,templateDir:source,backupDir:backup,dryRun:true});
        ensure(item.migration.dryRun && item.migration.oldDbPath,'未能预演旧库');
        item.needsWrite=true;
        item.dbHash=sha(fs.readFileSync(item.migration.oldDbPath));
        item.legacyHashes=Object.fromEntries(['rules/default-lexicon.json','src/server.mjs','package.json','state.json','config.json','.workbench/installed.json','core-manifest.json','workbench.sqlite'].map(f=>[f,hashAt(dir,f)]));
      } else if(decision.kind!=='fresh') {
        Object.assign(item,preview(dir,source,pkg));
        item.database=dbStatus(dir,pkg,dbPaths.get(dir));
        if(!item.database.ok&&!item.database.required) item.next=item.database.status;
      }
      const report=await runUpgradeAudit({skillDir,target:dir,stateFile,homeDir:home,probeHealth:true});
      item.abilities=claims(inv.rows,report,state,home,dir);
      const wbCheck=report.checks.find(c=>c.id==='workbench');

      const h=wbCheck?.evidence?.health;
      item.health=h||null;
      item.runtimeVerified=false;
      if(item.disk){
        item.port=Number((item.disk['user/workbench.json']&&read(regular(dir,'user/workbench.json')).listen?.port)||
          (item.disk['config.json']&&read(regular(dir,'config.json')).listen?.port));
        if((h?.version!=null&&h.version!==pkg.version)||(h?.fingerprint&&h.fingerprint!==hashAt(dir,'core-manifest.json'))) item.runtimeMismatch=true;
      }
      if(pb.changed) item.abilities.push({id:keyFor(dir,'经验实盘'),status:'需授权',action:'先预演 playbook-merge.mjs --dry-run --json，经确认才同步并复查'});
      if(item.disk){
        if(!item.disk['user/workbench.json']) item.next='先从备份定位 user/workbench.json，禁止用空配置覆盖';
        else if(!item.port) item.next='核对工作台监听端口及原配置';
        else if(item.runtimeMismatch) item.next='监听服务版本或指纹不符，核对实际进程，获准按登记路径重启后复查';
        else if(!h?.reachable) item.next='核对登记路径与配置端口，获准恢复原服务后复查 /api/health，禁止重装';
        if(!item.next&&!item.ready) item.next=item.needsWrite?'工作台仍有文件待修，按 08 确认备份和增量计划':'按 08 保留本地修改，逐项处理冲突后复查';
        if(!item.next&&steps.indexOf(stage)>=2&&!h?.fingerprint){
          const pid=resumePids.get(dir);
          if(!pid) item.next='运行指纹待核，按 18b 核对目录、进程和重启时间，追加 --resume-pid 后复查';
          else item.restart=await checkRestart(item,pid);
        }
        if(item.next) item.status='incomplete';
      }
      item.pending=item.abilities.filter(a=>!a.optional&&['未完成','需授权'].includes(a.status));
      item.evidenceIds=attestations(item);
      item.repair=report.checks.find(c=>c.id==='stateStages')?.evidence?.falseCompletions||[];
    } catch(e){item.error=message(e);item.needsWrite=false;}
  }
  const ports=new Set();
  for(const item of items) if(item.port){
    if(ports.has(item.port)) for(const sibling of items.filter(x=>x.port===item.port)){
      sibling.error='多个工作台共用监听端口，请先分别确认配置与进程';
      sibling.needsWrite=false;
    }
    ports.add(item.port);
  }
  const blocked=!checked.pluginCompatibility.ok||items.some(i=>i.error);
  const conflicts=items.reduce((n,i)=>n+(i.counts?.conflict||0),0);
  const work=items.filter(i=>i.needsWrite);
  const pendingStage=stage;
  // 已登记阶段不能掩盖旧代、服务失联或配置缺失。保留首缺阶段供复查后重新计算。
  if(steps.indexOf(stage)>2 && items.some(i=>i.error||i.migration||i.status==='incomplete')) stage='s2-workbench';
  const incomplete=items.some(i=>i.status==='incomplete'||!i.ready||(!i.database?.ok&&!i.database?.required)||i.runtimeMismatch||i.pending?.length||!i.health?.reachable);
  const status=blocked?'blocked':stage==='locate'||stage==='install'?stage:
    stage!=='review'?'resume':conflicts?'conflict':work.length?'authorize':incomplete?'incomplete':'verify';
  const evidenceIds=items.flatMap(i=>i.evidenceIds||[]);
  const plan=digest({package:digest(inv),state,dirs,backup,stateFile,skillDir,stage,version,
    plugin:checked.pluginCompatibility.ok,experience:[pb.officialAdded,pb.officialUpdated,pb.officialRemoved],runtime:process.version,items:items.map(i=>({
      dir:i.dir,disk:i.disk,previous:i.previous,kind:i.decision.kind,legacy:i.legacyHashes,dbHash:i.dbHash,database:i.database,
      plan:i.plan,error:i.error,needsWrite:i.needsWrite,health:i.health,restart:i.restart,abilities:i.abilities?.map(a=>[a.id,a.status])
    }))});
  const repair=items.find(i=>i.status==='incomplete')?.next;
  const resumeMigration=stage==='s2-workbench'&&work.some(i=>i.migration);
  const resumePatch=stage==='s2-workbench' && !blocked && !resumeMigration && work.length>0 &&
    work.every(i=>i.health?.reachable&&i.disk?.['user/workbench.json']&&i.port);
  const next=({
    blocked:items.find(i=>i.error)?.error||'先处理宿主兼容阻断',
    install:'确认无历史产物后按 18a 从阶段 0 安装；主助手原地继续',
    locate:historical?'请先核对旧技能 ai-team-bootstrap 的安装位置并备份，禁止双装': '请先定位原工作台与状态备份，禁止重新安装',
    resume:resumeMigration?'先按 08 获准迁移一代工作台，复查后继续阶段 2':resumePatch?'按 08 先确认备份和增量修复计划，本入口只读，按官方版本清单执行卡办理，保留冲突，复查运行版本与指纹后再续装':repair?repair+'。重新预演通过前暂停续装':'按 18 从 '+stage+' 核验续装，已有工作台不重装；已拒绝的可选项不再问',
    conflict:'保留本地；可先授权其他文件。对照候选把定制移至用户层，再手工核对官方文件并复查',
    authorize:'确认目标与备份后执行授权参数',
    incomplete:repair||items.flatMap(i=>i.pending||[])[0]?.action||'核对迁移台账、配置端口和实际服务，按 08 恢复后复查',
    verify:'确认实际运行库及授权范围后领取核验单，提交进程证据后才核验迁移并自测'
  })[status];
  const handoff={native:['install','s0-probe','s1-install'].includes(stage)?'只执行缺失的阶段 0–1':'按 02 切入主助手，发送 README 首屏同一句',
    main:'原地按 next 补缺，先查 list_bots、群和 schedule_list，不重建、不重问已拒绝项',
    unavailable:'无工具只给当前一步，等待实测。离线无法核实正式版或权限不足时停止写入'};
  return {ok:false,completed:false,status,stage,pendingStage,version,handoff,skipped:[...normalizeCompletedSteps(state).skipped],source:copies.activeSource,plan,backup,targets:items,
    skill:checked.skill,workbenches:checked.workbenches,pluginCompatibility:checked.pluginCompatibility,stateCtl:checked.stateCtl,
    localTranscription:checked.localTranscription,blocked,readOnly:true,
    experience:{changed:pb.changed,added:pb.officialAdded.length,updated:pb.officialUpdated.length,removed:pb.officialRemoved.length},
    blocking:checked.blocking,counts:{targets:items.length,write:work.length,conflicts},next,evidenceIds,
    canApply:checked.pluginCompatibility.ok&&!!state&&(stage==='review'||resumeMigration||resumePatch)&&(work.length>0||status==='verify')};
}

export function verifyEvidence(ticket,evidence,plan,ids) {
  ensure(ticket.plan===plan&&ticket.nonce===evidence.nonce&&evidence.plan===plan&&
    ticket.expires>Date.now()&&ticket.issued<=Date.now()&&digest(ticket.ids)===digest(ids),'核验单过期或不是本次计划');
  ensure(Array.isArray(evidence.items)&&evidence.items.length===ids.length,'核验项数量不符');
  const pids=new Set();
  for(const id of ids){
    const row=evidence.items.find(r=>r.id===id);
    ensure(row?.verified===true&&typeof row.source==='string'&&row.source.trim()&&
      typeof row.observation==='string'&&row.observation.trim().length>=6,'缺少本轮核验依据：'+id);
    if(id.endsWith('/runtime/python')){
      // 主助手核对目标解释器。这里只验 --version 的完整输出，不能用推荐版本或泛化确认替代。
      ensure(/^Python 3\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:(?:a|b|rc)\d+)?$/.test(row.observation.trim()),
        '缺少 Python 实测版本，请在 observation 填入解释器 --version 的完整输出：'+id);
    }
    if(id.endsWith('/运行进程')){
      const match=ticket.runtime[id];
      ensure(!pids.has(row.pid),'多个工作台复用同一进程');
      pids.add(row.pid);
      ensure(row.dir===match.dir&&row.port===match.port&&row.fingerprint===match.fingerprint&&
        Number.isInteger(row.pid)&&row.pid>0&&row.startedAt>match.lastWrite&&row.startedAt<=Date.now(),'服务重启及端口绑定证据不足');
    }
  }
}
export async function selftest(source,inv) {
  const sandbox=fs.mkdtempSync(path.join(os.tmpdir(),'hive-verify-'));
  const tmp=path.join(sandbox,'templates','workbench-shell');
  try {
    for(const [file,sum] of Object.entries(inv.files)) {
      if(file.startsWith('templates/workbench-demo/')||file==='versions.manifest.json'){
        const data=fs.readFileSync(regular(path.resolve(source,'../..'),file));
        ensure(sha(data)===sum,'演示验收副本变化');
        atomic(path.join(sandbox,file),data);
      }
      if(!file.startsWith('templates/workbench-shell/')) continue;
      const rel=file.slice('templates/workbench-shell/'.length);
      if(rel==='core-manifest.json') continue;
      const data=fs.readFileSync(regular(source,rel));
      ensure(sha(data)===sum,'验收副本来源变化');
      atomic(path.join(tmp,rel),data);
    }
    atomic(path.join(tmp,'core-manifest.json'),fs.readFileSync(regular(source,'core-manifest.json')));
    const result=await runSelfTest(tmp,{isolatedHome:sandbox});
    const {tests,server}=result.report;
    const smoke={scope:'隔离自测',tests:tests?{ok:tests.ok,code:tests.code}:{ok:false,status:'未执行'},
      server:server?{ok:server.ok,homeStatus:server.homeStatus,healthStatus:server.healthStatus}:{ok:false,status:'未执行'}};
    if(!result.ok||!tests?.ok||!server?.ok) throw Object.assign(Error(result.error||'隔离自测不完整'),{smoke});
    return smoke;
  } finally {fs.rmSync(sandbox,{recursive:true,force:true});}
}
async function finish(o,r,ctx) {
  const {stateFile,state,source,skillDir,backup}=ctx;
  const ticketPath=path.join(backup,'challenge-'+r.plan+'.json');
  const runtime={};
  for(const item of r.targets){
    if(!item.runtimeVerified) {
      const dir=item.dir;
      const cfg=read(regular(dir,'user/workbench.json'));
      runtime[keyFor(dir,'运行进程')]={dir,dbFile:item.database.dbFile,port:cfg.listen?.port||read(regular(dir,'config.json')).listen.port,
        fingerprint:hashAt(dir,'core-manifest.json'),lastWrite:Math.max(...Object.entries(item.disk).filter(([,v])=>v).map(([f])=>fs.statSync(regular(dir,f)).mtimeMs))};
    }
  }
  if(!o.evidence) {
    const ticket={nonce:randomUUID(),plan:r.plan,issued:Date.now(),expires:Date.now()+1800000,ids:r.evidenceIds,runtime};
    atomic(ticketPath,JSON.stringify(ticket));
    return {...r,readOnly:false,ticket,next:'逐项核验。每个 runtime/python 项的 observation 只填实际解释器 --version 的完整输出。按进程实际打开的库取证。路径不同先按分册 20 单独获准用 --runtime-db 重新预演，再以 --evidence 提交本轮实测'};
  }
  const ticket=read(ticketPath),evidence=read(o.evidence);
  verifyEvidence(ticket,evidence,r.plan,r.evidenceIds);
  const observed={items:evidence.items,issued:ticket.issued};
  for(const item of r.targets) await verifyOpenDb(item,observed);
  const smoke=await selftest(source,verifyInventory(skillDir));
  const again=await inspect(o);
  ensure(again.plan===r.plan&&again.status==='verify','复核期间实盘变化，请重新预演');
  for(const item of again.targets) await verifyOpenDb(item,observed);
  verifyEvidence(read(ticketPath),evidence,r.plan,r.evidenceIds);
  const raw=fs.readFileSync(stateFile);
  ensure(digest(JSON.parse(raw))===digest(state),'进度变化，请重新预演');
  const saved={...state,skillVersion:r.version,completedSteps:[...normalizeCompletedSteps(state).completed],
    installedComponents:{...state.installedComponents,upgradeProofSha256:digest(evidence)}};
  const folder=path.join(backup,r.plan,ticket.nonce);
  atomic(path.join(folder,'state.json'),raw);
  ensure(hashAt(folder,'state.json')===sha(raw),'状态备份失败');
  fs.renameSync(ticketPath,path.join(folder,'consumed.json'));
  try {
    atomic(stateFile,JSON.stringify(saved,null,2)+'\n');
    ensure(digest(readState(stateFile))===digest(saved),'状态回读失败');
  } catch(err){atomic(stateFile,raw);throw err;}
  return {...r,readOnly:false,ok:true,completed:true,status:'complete',smoke,canApply:false,backup:folder,
    externalEvidence:r.evidenceIds,targets:r.targets.map(t=>({...t,runtimeVerified:true,abilities:t.abilities.map(a=>a.status==='待核'?{...a,status:'本轮外部核验'}:a)})),
    next:'本轮必需项已复验。外部声明独立列出，可选项未自动安装。'};
}
export async function flow(o) {
  if(o.yes || o.cmd==='apply') return {ok:false,completed:false,canApply:false,status:'blocked',next:'旧入口停用，按 references/20-update-prompt.md 核验。'};
  const {managedReview}=await import('../release/local.mjs')
  const managed=await managedReview(root,o['skill-dir'])
  if(managed)return managed
  const r=await inspect(o);
  return {...r,canApply:false,next:'按 references/20-update-prompt.md 核验，旧入口只读。'};
}
// 保存同代迁移实现，不向旧命令或模块调用方开放。
async function legacyCommit(o,r){
  ensure(!o['skip-selftest']&&r.canApply&&o.plan===r.plan,'计划不符或存在阻断，请重新预演');
  const ctx=inspectPaths(o);
  if(r.status==='verify') return finish(o,r,ctx);
  ensure(!o.evidence,'有变更待执行，旧核验单不可复用');
  const results=[];
  for(const item of r.targets.filter(i=>i.needsWrite&&(r.stage==='review'||i.migration||!r.targets.some(t=>t.migration)))) {
    try {
      const now=inspectPaths(o);
      ensure(digest(now.state)===digest(ctx.state)&&digest(now.dirs)===digest(ctx.dirs),'登记变化');
      verifyInventory(ctx.skillDir);
      if(item.migration) {
        protectMigration(item.dir,now);
        ensure(sha(fs.readFileSync(item.migration.oldDbPath))===item.dbHash,'旧库变化，请重新预演');
        ensure(Object.entries(item.legacyHashes).every(([f,sum])=>hashAt(item.dir,f)===sum),'旧工作台已变化');
        const a=await applyUpdate({target:item.dir,skillDir:ctx.skillDir,templateDir:ctx.source,backupDir:path.join(ctx.backup,r.plan,randomUUID()),skipStart:true});
        ensure(a.ok&&!a.dryRun,'迁移失败');
        results.push({dir:item.dir,path:a.path,backup:a.backupDest||a.backupDir,before:a.beforeCounts,after:a.afterCounts});
      } else results.push({dir:item.dir,...commitDisk(item,ctx.source,ctx.backup,r.plan)});
    } catch(e){results.push({dir:item.dir,error:message(e)});}
  }
  const after=await inspect(o);
  return {...after,readOnly:false,results,previousPlan:r.plan,completed:false,ok:false,
    ...(results.some(x=>x.error)?{status:'blocked',next:'核对失败项及备份后重新预演'}:{})};
}
export async function cli(argv) {
  const log=console.log;
  try {
    console.log=(...a)=>console.error(...a);
    const o=options(argv);
    const result=await flow(o);
    log(JSON.stringify(result));
    process.exitCode=result.ok?0:result.status==='blocked'?2:1;
  } catch(err) {
    // 清单未通过时仍提示缺失的可选转写模块，不把诊断结果当作升级成功。
    const diagnostic=argv[0]==='check'&&!fs.existsSync(path.join(root,'scripts/lib/local-asr.mjs'))
      ? {localTranscription:probeOptionalTranscription(),skill:{local:readSkillManifest(root).skillVersion}} : {};
    log(JSON.stringify({...diagnostic,ok:false,completed:false,status:'blocked',error:message(err),smoke:err.smoke,next:'保护现有目录，核实来源、权限和状态后重新预演：'+retry}));
    process.exitCode=2;
  } finally {console.log=log;}
}
