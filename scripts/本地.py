"""仅供已排空并独占私有工作区的上级宿主。"""
import sys,os,fcntl,subprocess,tempfile,io,tarfile,json,hashlib,contextlib
from pathlib import Path as P
base=P(__file__).resolve().parent.parent
sys.path.insert(0,str(base/'scripts/release'))
from first_host import directory_channel
def require(ok):
 if not ok:raise ValueError()
def verified(p,digest):
 b=p.read_bytes()
 require(hashlib.sha256(b).hexdigest()==digest)
 return b
def main():
 manifest,pin,node,space,kind,op,choice,*codes=sys.argv[1:]
 if op not in ('预演','修复预演','查回'):sys.exit('缺可信审批，禁止变更或启动')
 repair=op in ('修复预演','修复确认')
 if repair:
  require(isinstance(json.loads(choice),list))
  op='确认' if op=='修复确认' else '预演'
 require(sys.platform=='darwin' and kind in ('新装','原位','分目录') and (repair or choice in ('保留','替换')))
 require(op in ('预演','确认','查回','运行') and len(codes)==int(op in ('确认','查回')) and all(codes))
 node=P(node);root=P(space)
 require(node.is_absolute() and root.resolve()==root and root.stat().st_mode&0o077==0)
 verified(node,'533bd644c5ae0e0ea3a80e433aad16b817447ccba1e1eea701875eac80cb75d4')
 target=root/'目标'
 require(target.is_dir() and not target.is_symlink())
 require(set(root.iterdir())==({target,root/'旧 工作台'} if kind=='原位' else {target}))
 require((target/'legacy').exists()==(kind=='分目录'))
 fd=int(os.environ['WORKBENCH_EXCLUSIVE_FD'])
 require(os.path.samestat(os.fstat(fd),root.stat()))
 fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
 manifest=P(manifest)
 record=json.loads(verified(manifest,pin))
 members=record['public']
 with tempfile.TemporaryDirectory() as temp,contextlib.ExitStack() as stack:
  d=P(temp).resolve();pkg=d/'package'
  env=dict(PATH=str(node.parent),HOME=str(d),WORKBENCH_EXCLUSIVE_FD=str(fd))
  args=[str(node),'--permission',*[f'--allow-fs-read={p}' for p in (base,d,root,manifest)]]
  fds=[fd]
  if op in ('预演','确认'):
   raw=verified(manifest.parent/record['archive'],record['sha256'])
   with tarfile.open(fileobj=io.BytesIO(raw),mode='r:gz') as ar:
    for t in ar:
     k=t.name.removeprefix(record['prefix'])
     require(t.name==record['prefix']+k and bool(t.mode&0o100)==(k in record['exec']))
     require(t.isfile() and k in members and not P(k).is_absolute() and '..' not in P(k).parts)
     b=ar.extractfile(t).read()
     require(hashlib.sha256(b).hexdigest()==members.pop(k))
     p=pkg/k;p.parent.mkdir(parents=True,exist_ok=True)
     with p.open('xb') as f:f.write(b)
     p.chmod(t.mode&0o700)
    require(not members)
  if op=='确认':
   subprocess.run(['/usr/bin/cc','-Wall','-Werror',base/'scripts/release/first-dir.c','-o',d/'create'],check=True)
   channel=stack.enter_context(directory_channel(target/'managed' if repair else target,d/'create'))
   fds.append(channel);env['WORKBENCH_CREATE_FD']=str(channel)
   args+=['--allow-fs-write='+str(target)]
  if op=='运行':args+=['--allow-fs-write='+str(d),'--allow-fs-write='+str(root/'旧 工作台' if kind=='原位' else target/('data' if kind=='分目录' else 'managed/data'))]
  return subprocess.run(args+[base/'scripts/本地.mjs',manifest,root,kind,op,choice,pin,*codes],cwd=d,env=env,pass_fds=fds).returncode
if __name__=='__main__':
 os.umask(0o077)
 try:sys.exit(main())
 except Exception:sys.exit('隔离授权、制品或依赖核验失败，停止操作')
