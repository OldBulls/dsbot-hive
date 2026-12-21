// 按用户明确选择的本机目录备份。只向全新目录还原，绝不覆盖活库。
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {parseArgs} from 'node:util';

const names = ['vault','private','state','workbench','host'];
const [action,...args] = process.argv.slice(2);
const ensure = (ok,msg) => { if (!ok) throw Error(msg); };
function hash(file) {
  const h=createHash('sha256'), buf=Buffer.alloc(128*1024);
  const fd=fs.openSync(file,'r');
  try {
    for (;;) {
      const size=fs.readSync(fd,buf,0,buf.length,null);
      if (!size) break;
      h.update(buf.subarray(0,size));
    }
    return h.digest('hex');
  } finally { fs.closeSync(fd); }
}
function existing(value) {
  ensure(value?.trim() && path.isAbsolute(value),'请填写本机绝对路径');
  ensure(!fs.lstatSync(value).isSymbolicLink(),'拒绝链接入口');
  return fs.realpathSync(value);
}
function within(root,target) {
  const rel=path.relative(root,target);
  return !path.isAbsolute(rel) && rel!=='..' && !rel.startsWith('..'+path.sep);
}
function destination(value,sources) {
  ensure(value?.trim() && path.isAbsolute(value),'需要新的绝对路径，父目录需已存在');
  const out=path.join(fs.realpathSync(path.dirname(value)),path.basename(value));
  ensure(!fs.lstatSync(out,{throwIfNoEntry:false}),'目标已存在，请另选新目录');
  for (const src of Object.values(sources)) ensure(!within(src,out),'目标不能位于来源内');
  return out;
}
// 枚举实际文件，不把清单内容当成恢复路径。
function inspect(sources, dest) {
  const rows=[];
  function walk(src,rel) {
    const st=fs.lstatSync(src);
    const dst=dest && path.join(dest,rel);
    if (st.isDirectory()) {
      rows.push([rel,null]);
      if (dst) fs.mkdirSync(dst,{mode:0o700});
      for (const child of fs.readdirSync(src).sort()) {
        ensure(!/[\\:]/.test(child),'文件名不兼容，未完成备份');
        walk(path.join(src,child),rel+'/'+child);
      }
    } else {
      ensure(st.isFile(),'遇到链接或特殊文件，无法完整复制');
      rows.push([rel,hash(src)]);
      if (dst) {
        fs.copyFileSync(src,dst,fs.constants.COPYFILE_EXCL);
        fs.chmodSync(dst,st.mode & 0o100 ? 0o700 : 0o600);
      }
    }
  }
  for (const [name,src] of Object.entries(sources)) {
    const st=fs.lstatSync(src);
    ensure(name==='state'?st.isFile():st.isDirectory(),'目录或状态文件类型不正确');
    walk(src,name);
  }
  return rows;
}
function members(dir) {
  const keys=fs.readdirSync(dir).sort();
  ensure(keys.includes('vault') && keys.every(k=>names.includes(k)),'快照范围异常');
  return Object.fromEntries(keys.map(k=>[k,path.join(dir,k)]));
}
function same(a,b) {
  ensure(JSON.stringify(a)===JSON.stringify(b),'文件集合或内容已变化，请保留现场并核对');
}
function checked(root) {
  const meta=path.join(root,'manifest.json'),data=path.join(root,'data');
  ensure(fs.lstatSync(meta).isFile() && fs.lstatSync(data).isDirectory(),'快照不完整');
  const sources=members(data), rows=inspect(sources);
  same(JSON.parse(fs.readFileSync(meta,'utf8')),{schema:1,rows});
  return {sources,rows};
}
function run() {
  ensure(['create','verify','restore'].includes(action),'请按分册 04c 使用 create、verify 或 restore');
  const keys=action==='create'?[...names,'out']:action==='restore'?['from','out']:['from'];
  const {values,tokens}=parseArgs({args,tokens:true,options:Object.fromEntries(keys.map(k=>[k,{type:'string'}]))});
  ensure(new Set(tokens.map(t=>t.name)).size===tokens.length,'不得重复指定范围');
  let sources, rows;
  if (action==='create') {
    ensure(values.vault,'必须明确指定主库');
    sources=Object.fromEntries(names.filter(k=>Object.hasOwn(values,k)).sort().map(k=>[k,existing(values[k])]));
    const dirs=Object.values(sources);
    for (const a of dirs) for (const [i,b] of dirs.entries()) {
      if (dirs.indexOf(a)!==i) ensure(!within(a,b),'各备份范围不能重叠');
    }
    const out=destination(values.out,sources);
    rows=inspect(sources);
    ensure(rows.some(([file,sum])=>sum && file.startsWith('vault/')),'主库为空，请确认来源');
    fs.mkdirSync(out,{mode:0o700});
    const data=path.join(out,'data');
    fs.mkdirSync(data,{mode:0o700});
    same(rows,inspect(sources,data));
    same(rows,inspect(members(data)));
    same(rows,inspect(sources));
    fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify({schema:1,rows})+'\n',{flag:'wx',mode:0o600});
  } else {
    const root=existing(values.from);
    ({sources,rows}=checked(root));
    if (action==='restore') {
      const out=destination(values.out,{root});
      fs.mkdirSync(out,{mode:0o700});
      same(rows,inspect(sources,out));
      same(rows,inspect(members(out)));
    }
  }
  const counts=Object.fromEntries(Object.keys(sources).map(k=>[k,rows.filter(([f,sum])=>sum && (f===k || f.startsWith(k+'/'))).length]));
  return {ok:true,action,counts,restored:action==='restore',included:Object.keys(sources),
    excluded:names.filter(k=>!sources[k]),files:rows.filter(r=>r[1]).length};
}
try { console.log(JSON.stringify(run())); }
catch (err) {
  console.error(JSON.stringify({ok:false,error:err.code||err.message}));
  process.exitCode=1;
}
