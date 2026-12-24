"""稳定版受管安装。助手按官方 GitHub 仓库的版本清单与校验信息自行核对，首次写入经本人确认。"""
import platform,re
import os,sys,hashlib,stat,json,subprocess as sp,io,tempfile,tarfile,zipfile,secrets,http.client,shutil,contextlib
from pathlib import Path as P
REQUIRED={'portable.py','unix_native.py','win_native.py','hive-check.mjs','hive-handoff.py','hive.sh','hive.ps1','hive_upgrade.py'}
scripts=P(__file__).resolve().parent
# -I 隔离模式不把脚本目录纳入 sys.path，显式加入后导入同目录跨平台原语层。
sys.path.insert(0,str(scripts))
import portable
try:import hive_upgrade
except ImportError:hive_upgrade=None
try:import channel as channelmod
except ImportError:channelmod=None
home=P.home().resolve()
skill=home/'.agents/skills/dsbot-hive'
exists=os.path.lexists
def sha(b):return hashlib.sha256(b).hexdigest()
def check(ok,msg='来源、身份或状态待核，停止并保留现场'):
    if not ok:raise SystemExit(msg)
WIN_RESERVED={'CON','PRN','AUX','NUL',*(f'COM{i}' for i in range(1,10)),*(f'LPT{i}' for i in range(1,10))}
def safe(p):
    check(p.is_absolute() and '..' not in p.parts)
    if sys.platform=='win32':
        s=str(p)
        check(not s.startswith('\\\\'),'仅限本机盘符路径')
        parts=p.parts[1:]
        check(all(part and ':' not in part for part in parts),'不接受数据流写法')
        check(all(part==part.rstrip(' .') for part in parts),'路径段不得以点或空格结尾')
        check(all(part.split('.')[0].upper() not in WIN_RESERVED for part in parts),'不接受设备名')
        return p
    check(p.resolve()==p,'来源、身份或状态待核，停止并保留现场')
    return p
def read(p):
    safe(p)
    s=p.lstat()
    check(stat.S_ISREG(s.st_mode) and s.st_nlink==1)
    return p.read_bytes()
def approve(label):
    print(label,flush=True)
    if sys.stdin.readline().strip()!='确认': raise SystemExit('已取消本次变更，已登记进度可用原句复检')
def write(p,b,mode=0o600):
    if sys.platform=='win32':
        p.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
        with p.open('xb') as f: f.write(b)
        return
    p.parent.mkdir(mode=0o700,parents=True,exist_ok=True)
    with p.open('xb') as f:
        f.write(b)
        os.fchmod(f.fileno(),mode)

def objects(group,h,pin,delta,dist):
    root=scripts.parent/'objects'
    data=read(root/(pin+'.tar'))
    patch=read(root/(pin+'.zip'))
    check(sha(data)==pin and sha(patch)==delta,'制品验真失败，禁止取用旧版')
    members={}
    with tarfile.open(fileobj=io.BytesIO(data)) as t:
        for f in t:
            check(f.isfile() and not P(f.name).is_absolute() and '..' not in P(f.name).parts)
            check(f.name not in members)
            members[f.name]=t.extractfile(f).read()
            if dist is not None:write(dist/f.name,members[f.name])
    manifest=members[group+'.json']
    check(sha(manifest)==h)
    meta=json.loads(manifest)
    arc=members[meta['archive']]
    check(sha(arc)==meta['sha256'])
    with tarfile.open(fileobj=io.BytesIO(arc)) as t:
        files={}
        for f in t:
            if not f.isfile():continue
            k=f.name.removeprefix(meta['prefix'])
            check(k and k!='.' and str(P(k))==k and not P(k).is_absolute() and '..' not in P(k).parts and k not in files)
            files[k]=t.extractfile(f).read()
    check({k:sha(b) for k,b in files.items()}==meta['public'])
    with zipfile.ZipFile(io.BytesIO(patch)) as z:
        check(len(z.namelist())==len(set(z.namelist())))
        for k in z.namelist():
            check(k in files)
            files[k]=z.read(k)
    return files,set(meta['exec']),meta['old']

def exact_old(root,old):
    check(safe(root).is_dir())
    expected={str(P(k).parent) for k in old}
    expected.update(str(a) for k in old for a in P(k).parents)
    keys=set()
    for p in root.rglob('*'):
        k=str(p.relative_to(root))
        check(not p.is_symlink(),'旧技能有链接，保留现场')
        if p.is_dir():
            check(k in expected,'旧技能含未知目录，保留现场')
        else:
            check(k in old and sha(read(p))==old[k],'旧技能含个人修改或额外文件，保留现场')
            keys.add(k)
    check(keys==set(old),'旧技能存在删除项，保留原件')
def stage_upgrade(node,files,execs,old):
    # 仅限逐件等于冻结原版的技能。备份恢复核验完成后才可提交工作台。
    exact_old(skill,old)
    store=safe(home/'.dsbot-hive/backups')
    store.mkdir(parents=True,exist_ok=True,mode=0o700)
    folder=P(tempfile.mkdtemp(dir=store,prefix='hive-'))
    check(folder.stat().st_dev==skill.stat().st_dev)
    backup=folder/'备份'
    shutil.copytree(skill,backup,symlinks=True)
    exact_old(backup,old)
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        restored=P(tmp)/'还原'
        shutil.copytree(backup,restored,symlinks=True)
        exact_old(restored,old)
    stage=folder/'交换目录'
    for k,b in files.items():write(stage/k,b,0o700 if k in execs else 0o600)
    audit_skill(node,stage,files,execs)
    print('原技能备份与独立还原逐项一致',len(old),folder.name)
    return stage
def skill_plan(files,execs):
    missing=[]
    for k,b in files.items():
        p=safe(skill/k)
        if not exists(p):missing.append(k)
        else:check(read(p)==b and stat.S_IMODE(p.stat().st_mode)==(0o700 if k in execs else 0o600),'个人修改或权限冲突，保留现场')
    return missing
def audit_skill(node,root,files,execs):
    for k,b in files.items():
        p=root/k
        check(read(p)==b and stat.S_IMODE(p.stat().st_mode)==(0o700 if k in execs else 0o600),'技能已有个人改动、缺件或权限异常，保留现场')
    sp.run([node,scripts/'hive-check.mjs',root],check=True,stdout=sp.DEVNULL,env=portable.child_env(node))
@contextlib.contextmanager
def staged_skill(node,files,execs):
    identity(skill.parent)
    with tempfile.TemporaryDirectory(dir=skill.parent) as temp:
        stage=P(temp)/'dsbot-hive'
        stage.mkdir(mode=0o700)
        for k,b in files.items():write(stage/k,b,0o700 if k in execs else 0o600)
        audit_skill(node,stage,files,execs)
        yield stage

def install_skill(node,files,execs):
    # 仅保留历史迁移内部调用，首次入口不经旧安装分派。
    if not exists(skill):
        safe(skill.parent).mkdir(parents=True,exist_ok=True,mode=0o700)
        with staged_skill(node,files,execs) as stage:publish(stage)
    audit_skill(node,skill,files,execs)

@contextlib.contextmanager
def manager(cmd,env):
    key=secrets.token_urlsafe(32)
    r,w=os.pipe()
    with os.fdopen(w,'wb') as f:f.write(sha(key.encode()).encode())
    try:p=sp.Popen(cmd,stdin=sp.PIPE,stdout=sp.PIPE,env={**env,'WORKBENCH_AUTH_FD':str(r)},pass_fds=(r,))
    finally:os.close(r)
    def send(*args):
        p.stdin.write(json.dumps(args).encode()+b'\n');p.stdin.flush()
    def ask(*args):
        send(*args)
        return json.loads(p.stdout.readline())
    try:
        check(json.loads(p.stdout.readline())['状态']=='管理就绪')
        yield ask,key
    finally:
        try:
            if p.poll() is None:send('退出')
        finally:p.stdin.close();p.stdout.close();check(p.wait()==0,'未正常归还，只核原操作，禁止重发')
def health(service,key):
    check(service.get('成功') and service['version']==TARGET)
    port=service['port']
    def req(method,path,data=None,headers=None):
        c=http.client.HTTPConnection('127.0.0.1',port,timeout=10)
        try:
            c.request(method,path,data,headers or {})
            r=c.getresponse();b=r.read()
            check(r.status==200)
            return r,b
        finally:c.close()
    req('GET','/')
    headers={'Content-Type':'application/json','Origin':f'http://127.0.0.1:{port}'}
    r,b=req('POST','/api/auth/login',json.dumps({'key':key}),headers)
    headers['Cookie']=r.getheader('Set-Cookie').split(';')[0]
    check(isinstance(json.loads(req('GET','/api/leads',headers=headers)[1])['total'],int))
    print('工作台短时加载 '+TARGET+'，首页、临时登录及业务查询通过')
class Receipt:
    def __init__(self,space,pin,release,outer,delta):
        self.path=space/'.hive-progress.json'
        self.bound=[str(space),pin,sha(read(space/'归还.json'))]
        self.artifacts=[release,outer,delta,CATALOG[pin][4]]
        self.data={'绑定':self.bound,'保留':{},'进度':'待确认','技能':'待核','工作台':'待核'}
        if exists(self.path):
            self.data=json.loads(read(self.path))
            check(self.data.get('绑定')==self.bound,'接续记录与目标或制品不一致，保持现场')
    def consent(self,order,selection,work):
        return {'原号':order,'绑定':self.bound,'制品':self.artifacts,'技能':selection,'工作台':work}
    def record(self,order,selection,work,**fields):
        scope=self.consent(order,selection,work)
        self.save(授权=scope,校验=sha(json.dumps(scope,sort_keys=True).encode()),原号=order,技能选择=selection,工作台选择=work,**fields)
    def resume(self,mode,missing):
        d=self.data
        if d['进度']!='技能待核':return None
        selection=d.get('技能选择',{})
        expected=self.consent(d.get('原号'),selection,d.get('工作台选择'))
        if d.get('授权')!=expected or d.get('校验')!=sha(json.dumps(expected,sort_keys=True).encode()):
            print('稳定记录、制品或原授权变化，重新预演技能，工作台不重复提交')
            return None
        if selection.get('动作')!=mode or not set(missing)<=set(selection['缺件']):return None
        check(set(selection['选择'])<=set(selection['缺件']))
        print('原号与两件制品、选择、授权一致，仅续未完成技能')
        return [k for k in selection['选择'] if k in missing]
    def save(self,**fields):
        self.data.update(fields)
        p=self.path
        fd,tmp=tempfile.mkstemp(dir=p.parent)
        with os.fdopen(fd,'w') as f:
            json.dump(self.data,f,ensure_ascii=False)
            f.flush();os.fsync(f.fileno())
        os.replace(tmp,p)
        fd=os.open(p.parent,os.O_RDONLY|os.O_DIRECTORY)
        try:os.fsync(fd)
        finally:os.close(fd)
    def recover(self,ask):
        phase=self.data['进度']
        check(phase in ('原号待核','技能待核','待确认','保留待核','待宿主核验'),'未知阶段，禁止重发')
        if phase=='原号待核' or (phase=='技能待核' and self.data.get('工作台选择')!='仅技能'):
            check(self.data.get('原号'),'缺原号，禁止重发')
            if phase=='技能待核':check(self.data.get('代') is not None)
            row=ask('查回',self.data['原号'])
            check(row.get('状态')=='已登记' and row.get('版本')==TARGET,'原号未决，禁止重发')
            check(self.data.get('代') in (None,row['代']),'原号与已提交代不符')
            if self.data['进度']=='原号待核':self.save(进度='技能待核',工作台='原号已登记',代=row['代'])
            print('重开仅查原号，已登记',row['代'])
    def choose(self,part,items):
        if not items:return []
        ignored=self.data['保留'].get(part,[])
        ask=[k for k in items if k not in ignored]
        if set(ignored)&set(items):
            print(part,'保持已拒绝项',json.dumps(ignored,ensure_ascii=False),'本人明确输入重审可重新选择，直接确认仅限此前未拒绝项',flush=True)

        if ask:
            print(part+'缺件',json.dumps(dict(enumerate(ask,1)),ensure_ascii=False))
            print('仅列官方件。确认表示恢复本次列出的项，或输入要恢复的序号以空格分隔。输入保留记住全部不补，留空取消。',flush=True)
        else:print('本次没有待选项，只有明确重审才可改选。',flush=True)
        raw=sys.stdin.readline().strip()
        if raw=='重审' and ignored:
            ask=items
            print('重新预演全部缺件，确认恢复全部或选择序号',json.dumps(dict(enumerate(ask,1)),ensure_ascii=False),flush=True)
            raw=sys.stdin.readline().strip()
        if not ask and raw in ('','确认','保留'):return []
        if not raw:raise SystemExit('已取消，未恢复')
        selected=ask if raw=='确认' else [] if raw=='保留' else [ask[int(n)-1] for n in raw.split() if n.isdecimal() and 1<=int(n)<=len(ask)]
        check(raw in ('确认','保留') or len(selected)==len(set(selected))==len(raw.split()),'选择无效，未提交')
        rest=sorted(set(items)-set(selected))
        updated=sorted((set(ignored)|set(rest))-set(selected))
        if updated!=ignored:
            self.data['保留'][part]=updated
            self.save()
        return selected

def result(receipt,work,missing,ran):
    summary={'技能':'已验真' if not missing else '保留删停，完整性待核','工作台':work,'短时服务':'本轮实测通过，已关闭' if ran else '本轮未运行','宿主加载':'待核','常驻服务':'待核','团队':'待授权核验','知识库':'待授权核验','账号':'待登录核验','任务':'未启用','下一步':'主助手先只读核验宿主和插件加载，再核团队、知识库、账号和任务，不得据本回执启动任务'}
    if receipt.data.get('进度')=='技能待核' or (receipt.data.get('进度')=='保留待核' and not missing) or (missing and receipt.data.get('技能')!=summary['技能']):
        receipt.save(进度='保留待核' if missing else '待宿主核验',**summary)
    print(json.dumps(summary,ensure_ascii=False))

def install(found,stable,bridge=None):
    check(sys.version_info[:2]>=(3,10) and portable.platform_id() in ('darwin-arm64','darwin-x86_64','win32-amd64','win32-arm64','linux-x86_64','linux-aarch64'),'平台或解释器版本未获准入，未安装')
    for k,h in TOOLS.items():check(sha(read(scripts/k))==h,'辅助程序不符，未执行')
    release=json.loads(read(scripts.parent/'stable.json'))
    check(release['version']==TARGET and release['channel']=='stable' and release['tools']==TOOLS and release['sha256']==sha(read(P(__file__).resolve())))
    import portable
    check(sha(read(scripts.parent/'stable.json'))==stable and release['artifacts']==CATALOG and release['legacy']==LEGACY)
    space,node,group,h,pin,delta=found
    with tempfile.TemporaryDirectory() as td:
        dist=P(td).resolve()/'已验来源'
        files,execs,old=objects(group,h,pin,delta,dist)
        manager_name='管理.py'
        if bridge:
            manager_name='迁移管理.py'
            check(sha(bridge)==release['bridges'][h])
            write(dist/manager_name,bridge)
        env={'HOME':str(home),'PATH':'/usr/bin:/bin','TMPDIR':td}
        def cmd(op):return [sys.executable,'-IB',dist/manager_name,op,dist,group,node,space]
        empty=not exists(space)
        check_payload(files,h)
        existing=exists(skill)
        upgrading=existing and exists(skill/'SKILL.md') and sha(read(skill/'SKILL.md'))==old['SKILL.md']
        stage=None
        if upgrading:
            exact_old(skill,old)
            check(json.loads(read(skill/'package.json'))['version'] in release['upgrade_from'],'旧技能没有获准的迁移关系')
        if not empty and '旧根' in json.loads(read(space/'归还.json')):
            check(LEGACY in release['upgrade_from'],'未批准旧工作台升级')
        if existing and exists(skill/'package.json'):
            local=json.loads(read(skill/'package.json')).get('version')
            check(local==TARGET or upgrading,'未批准的版本迁移，禁止降级或覆盖')
        missing=skill_plan(files,execs) if existing and not upgrading else []
        check(not empty or not existing or not missing,'半装技能缺件待核')
        if existing and not missing and not upgrading:audit_skill(node,skill,files,execs)
        if empty:
            if not space.parent.exists():
                check(space.parent.parent==home)
                sp.run([sys.executable,'-IB',dist/'管理.py','检查',dist,group,node,space.parent],env=env,check=True)
            else:sp.run(cmd('检查'),env=env,check=True)
            approve('预演：仅创建空工作台登记及所需父目录，不安装技能或启动服务。确认建立？')
            if not space.parent.exists():portable.create(space.parent)
            sp.run(cmd('建立'),env=env,check=True)
        else:sp.run(cmd('检查'),env=env,check=True)
        ran=False
        selected=[]
        work='文件已核，零重复提交'
        with manager(cmd('管理'),env) as (ask,key):
            receipt=Receipt(space,h,stable,pin,delta)
            receipt.recover(ask)
            plan=ask('预演','保留')
            if receipt.data['进度']=='技能待核' and receipt.data.get('原号'):
                check(plan.get('状态')=='已登记' and plan['登记']['generation']==receipt.data['代'],'原号登记与当前代不符，禁止重发')
            if plan.get('状态')=='保留旧版整组':
                print('旧版个人改页',json.dumps(plan['冲突'],ensure_ascii=False))
                approve('确认仅在新版使用官方页并保留旧版原件？')
                plan=ask('预演','替换')
            repairing=plan.get('状态')=='缺件待处理'
            if repairing:
                wanted=receipt.choose('工作台',plan['缺件'])
                if set(wanted)!=set(plan['缺件']):
                    print('受管底层仅可整组恢复，已选项待核，拒绝项不动')
                    receipt.save(工作台='混合缺件待核，未完成',技能='已验真' if existing and not upgrading and not missing else '待核')
                    return result(receipt,'混合缺件待核，未完成',bool(missing or not existing or upgrading),False)
                plan=ask('修复预演',plan['缺件'])
            check(plan.get('状态')=='已登记' or plan.get('确认码'),'存在冲突或状态未明，保留现场')
            if upgrading:
                print('原版技能预演，新增',len(files.keys()-old.keys()),'退役',len(old.keys()-files.keys()),'变动',sum(sha(files[k])!=old[k] for k in files.keys()&old.keys()),'旧目录整份保留')
            mode='升级' if upgrading else '新装' if not existing else '补件' if missing else '复检'
            resume=receipt.resume(mode,missing) if plan.get('状态')=='已登记' else None
            if missing:selected=receipt.choose('技能',missing) if resume is None else resume
            selection={'动作':mode,'缺件':missing,'选择':selected}
            if plan.get('状态')=='已登记':
                check(plan['登记']['version']==TARGET)
                if upgrading:
                    if resume is None:approve('确认备份、验证还原后更新原版技能？')
                    stage=stage_upgrade(node,files,execs,old)
                if not existing and resume is None:approve('技能目录缺失，确认补回完整技能？主动删除请取消')
                if mode!='复检' and resume is None and (mode!='补件' or selected):
                    receipt.record(None,selection,'仅技能',进度='技能待核',工作台=work)
                print('工作台文件完整，零重复提交，本轮未运行服务')
            else:
                check(not plan.get('未知'))
                print('预演',json.dumps({'新增':len(plan.get('新增',[])),'替换':plan.get('替换',[]),'保留':plan.get('跳过',[]),'冲突':plan.get('冲突',[])},ensure_ascii=False))
                if not repairing or not existing or upgrading:
                    approve('确认提交上述工作台变更'+('及技能安装或升级' if not existing or upgrading else '')+'？有旧数据先备份验证恢复')
                if upgrading:stage=stage_upgrade(node,files,execs,old)
                receipt.record(plan['确认码'],selection,wanted if repairing else plan.get('状态'),进度='原号待核',代=None,技能='待核',工作台='待查回')
                reply=ask('确认',plan['确认码'])
                check('登记代' in reply,'提交结果待核，禁止重发')
                health(reply['服务'],key)
                ran=True
                check(ask('停止')['成功'])
                row=ask('查回',plan['确认码'])
                check(row['代']==reply['登记代'] and row['版本']==TARGET)
                check(ask('预演')['状态']=='已登记')
                work='原号及文件已核'
                receipt.save(进度='技能待核',工作台=work,代=row['代'])
                print('原号查回，受管复检通过，第',row['代'],'代')
        check(exists(space/'归还.json'))
        check(exists(skill)==existing,'技能目录发生变化，重新核对')
        if stage:
            import ctypes
            exact_old(skill,old)
            audit_skill(node,stage,files,execs)
            portable.swap(os.fsencode(stage),os.fsencode(skill))
            check(not exists(stage),'技能交换未完成，原件和备份保留')
            exact_old(stage,old)
        if missing:
            check(skill_plan(files,execs)==missing)
            for k in selected:write(safe(skill/k),files[k],0o700 if k in execs else 0o600)
            remain=skill_plan(files,execs)
            check(set(remain)==set(missing)-set(selected))
            if remain:return result(receipt,work,True,ran)
        install_skill(node,files,execs)
        result(receipt,work,False,ran)
        return receipt,files

OFFICIAL='https://github.com/OldBulls/dsbot-hive'
def require(x,msg='无官方稳定版清单，保持原状'):
    if not x:raise ValueError(msg)
def version(s):
    # 版本全序键（2.12.0）：稳定 (1,) > 预览 (0,n)；返回可直接比较的 4 元组。
    require(isinstance(s,str) and re.fullmatch(r'[0-9]{1,9}\.[0-9]{1,9}\.[0-9]{1,9}(?:-preview\.[1-9][0-9]{0,4})?',s))
    m=re.fullmatch(r'([0-9]{1,9})\.([0-9]{1,9})\.([0-9]{1,9})(?:-preview\.([1-9][0-9]{0,4}))?',s)
    a,b,c,n=int(m.group(1)),int(m.group(2)),int(m.group(3)),m.group(4)
    return (a,b,c,(1,)) if n is None else (a,b,c,(0,int(n)))
def verified(root,name,pin):
    p=root/name
    require(p.resolve(strict=True)==p and p.is_relative_to(root) and '..' not in p.parts)
    require(p.is_file() and p.stat().st_nlink==1)
    raw=read(p)
    require(hashlib.sha256(raw).hexdigest()==pin)
    return raw
# requires 契约（schema 2）：python=[3,10] 为下限、node='22.19.0' 为下限、platforms 为 dict（键=平台ID，值=验收状态）。
def resolve(prompt,root,trust,local=None,*,manifest_path='stable.json',manifest_sha=None):
    require(re.findall(r'https?://[A-Za-z0-9./_-]+',prompt)==[OFFICIAL])
    require(root.resolve()==root and trust['source']==OFFICIAL)
    data=json.loads(verified(root,manifest_path,manifest_sha or trust['sha256']))
    want=trust.get('channel','stable')
    require(data['source']==OFFICIAL and data['channel']==want and data['schema']==2)
    target=version(data['version'])
    require(target==version(trust['version']) and target>=version(trust['floor']))
    require(tuple(data['requires']['python'])<=sys.version_info[:2] and portable.platform_id() in data['requires']['platforms'])
    path=data['entry']
    require(re.fullmatch(r'(?:[A-Za-z0-9_-]+/)+[A-Za-z0-9_-]+\.py',path))
    verified(root,path,data['sha256'])
    if local is None:decision='仅可体检'
    elif version(local)==target:decision='同版复检'
    elif version(local)>target or local not in data['upgrade_from']:decision='保留原状'
    else:decision='升级预演'
    return decision,None if decision=='保留原状' else root/path

NODE_MIN='22.19.0'
def discover(release,trust=None,root=None,*,registration=None):
    bridge=None
    CATALOG=release['artifacts']
    state=safe(P(os.environ.get('DSBOT_HIVE_STATE_FILE',home/'.dsbot-hive/state.json')))
    data=json.loads(read(state)) if exists(state) else {}
    check(isinstance(data,dict))
    work=safe(P(data.get('workDir',home/'ai-team')))
    default=work/'workbench'
    dirs=[default,home/'ai-team/workbench',*map(P,data.get('extraWorkbenchDirs',[]))]
    if data.get('workbenchDir'):dirs.append(P(data['workbenchDir']))
    found={safe(p) for p in dirs if exists(p)}
    check(all(exists(p) for p in dirs[2:]),'既有登记待核，未新建')
    if len(found)>1:
        options=sorted(found)
        print('多个工作台，仅选择本轮核对目标',json.dumps(dict(enumerate(map(str,options),1)),ensure_ascii=False),flush=True)
        raw=sys.stdin.readline().strip()
        check(raw.isdecimal() and 1<=int(raw)<=len(options),'没有有效选择，保留原状')
        space=options[int(raw)-1]
    else:space=next(iter(found),default)
    check(space.is_relative_to(home) and space!=home and skill!=space and skill not in space.parents and space not in skill.parents)
    for key in ('vaultPath','privateVaultPath'):
        if data.get(key):
            vault=safe(P(data[key]))
            for p in (space,skill): check(not vault.is_relative_to(p) and not p.is_relative_to(vault),'知识库和目标目录重叠，未执行')
    bound=None
    if registration is not None:
        row,stable,order=registration
        matches=[h for h in CATALOG if bound_id(space,stable,h,identity(home),row['计划摘要'])==row['原号']]
        check(len(matches)==1 and order in (None,row['原号']),'原号或目标不符，禁止重发')
        bound=matches[0]
    if found and bound and work_trace():
        # 仅核对本次文件原号。无归还、无业务库访问，不转入管理或迁移。
        check(space.is_dir() and not exists(space/'运行中.json') and not exists(space/'归还.json'))
        selected=[bound]
    elif found:
        check(space.is_dir() and not exists(space/'运行中.json') and exists(space/'归还.json'),'普通旧端或未归还，原位保留，不读取业务库')
        proof=json.loads(read(space/'归还.json'))
        origin=proof['摘要']
        check(sha(read(space/'制品.json'))==origin,'原代清单不符')
        if origin in CATALOG:
            check(CATALOG[origin][1]==proof['包'])
            selected=[origin]
        else:
            require('旧根' in proof and trust and root)
            prior=trust['history'].get(origin)
            check(prior,'未知在用发行，保留原状')
            history=json.loads(verified(root,'objects/'+prior+'.release',prior))
            require(history==dict(release['previous'],manifest=origin,source=OFFICIAL,channel='stable',schema=1))
            require(history['version']==json.loads(read(space/'制品.json'))['skillVersion'])
            edges=[e for e in trust['edges'] if e[:3]==[trust['sha256'],prior,origin] and
                   e[3] in CATALOG and CATALOG[e[3]][1]==proof['包'] and
                   e[4:7]==CATALOG[e[3]][2:] and e[7]==release['bridges'][e[3]]]
            # 原代未声明运行时档位时不自动挑选。
            require(isinstance(proof.get('运行时'),str) and re.fullmatch(r'\d+\.\d+\.\d+',proof.get('运行时','')))
            edges=[e for e in edges if CATALOG[e[3]][0]==proof['运行时']]
            check(len(edges)==1,'未获该两端制品迁移许可，保留原状')
            selected=[edges[0][3]]
            bridge=verified(root,'objects/'+edges[0][7]+'.py',edges[0][7])
            print('校验原代清单及精确迁移关系',origin,selected[0])
    else:
        check(not data.get('workbenchVersion'),'发现旧工作台登记，身份待核')
        selected=[h for h,row in CATALOG.items() if row[1]=='public']
        if bound is None and exists(skill):
            check(exists(skill/'SKILL.md'),'既有技能身份待核')
            if sha(read(skill/'SKILL.md'))==release.get('previous',{}).get('skill'):
                check(sha(read(skill/'package.json'))==release['previous']['package'])
            else:
                inv=sha(read(skill/'scripts/upgrade-inventory.json'))
                selected=[h for h,row in CATALOG.items() if row[4]==inv]
                check(len(selected)==1,'已装技能来源或组别待核')
    if bound is not None:
        check(bound in selected,'原制品与目标范围不符，禁止重发')
        selected=[bound]
    for parent in ('.codex','.claude','.dsh'):
        alias=home/parent/'skills/dsbot-hive'
        if exists(alias):
            check(exists(skill) and alias.is_symlink() and alias.parent.resolve()==alias.parent and
                  P(os.path.abspath(alias.parent/os.readlink(alias)))==skill and alias.resolve()==skill,
                  '发现另一份技能或失效链接，禁止建立重复副本')
    safe(skill)
    nodes=[P(d)/'node' for d in os.get_exec_path() if P(d).is_absolute()]
    nodes.extend(sorted((home/'.nvm/versions/node').glob('*/bin/node')))
    nodes.extend(map(P,['/opt/homebrew/bin/node','/usr/local/bin/node']))
    known={}
    for p in nodes:
        if not p.is_file() or not os.access(p,os.X_OK):continue
        if p.is_symlink():continue
        p=p.resolve()
        try:
            _h=hashlib.sha256()
            with p.open('rb') as f:
                while True:
                    _b=f.read(1024*1024)
                    if not _b:break
                    _h.update(_b)
            digest=_h.hexdigest()
        except OSError:continue
        try:
            _v=portable.node_ok(p,NODE_MIN)
            known[_v]=p
        except (ValueError,OSError):
            continue
    for h in selected:
        v,group,pin,delta,_=CATALOG[h]
        if v in known:
            print('运行时',v,'可用组合数',len(known),'公开版' if group=='public' else '插件版','已发现工作区' if found else '新工作区')
            return space,known[v],group,h,pin,delta,bridge
    check(False,'没有与本次登记匹配的已核运行时，保留原状。需授权获取对应官方运行时后原句复检，当前离线未安装')

def installed(found,release):
    space,node,group,h,pin,delta,bridge=found
    CATALOG=release['artifacts']
    TARGET=release['version']
    LEGACY=release['legacy']
    check(h in CATALOG)
    versions={}
    if exists(space):
        proof=json.loads(read(space/'归还.json'))
        origin=sha(read(space/'制品.json'))
        check(origin==proof['摘要'] and (origin==h or bridge is not None))
        if '旧根' in proof:
            before=space/'实例/旧 工作台'
            prior=json.loads(read(before/'.workbench/installed.json'))
            versions['工作台']=prior['skillVersion']
            check(versions['工作台']==LEGACY==release['previous']['version'])
            check(sha(read(before/'core-manifest.json'))==prior['components']['core']['coreManifestSha256']==release['previous']['core'],'原发行标识不符')
        current=space/'实例/目标/managed/current.json'
        if exists(current):
            rows=json.loads(read(current))
            check(isinstance(rows,list) and rows)
            for i,r in enumerate(rows,1):
                require(r['generation']==i)
                if r['pin']==origin and origin!=h:
                    require(bridge and r['version']==LEGACY and r['slot']=='legacy')
                else:
                    require(r['pin']==h and r['version']==(LEGACY if r['slot']=='legacy' else TARGET))
            versions['工作台']=rows[-1]['version']
        elif exists(space/'实例/目标/managed'):check(False,'现有登记不完整')
    if exists(skill):
        if exists(skill/'package.json'):
            pkg=json.loads(read(skill/'package.json'))
            check(pkg['name']=='dsbot-hive')
            versions['技能']=pkg['version']
            if pkg['version']==LEGACY:
                check(sha(read(skill/'package.json'))==release['previous']['package'] and sha(read(skill/'SKILL.md'))==release['previous']['skill'],'旧发行技能不符')
        else:
            check(sha(read(skill/'scripts/upgrade-inventory.json'))==CATALOG[h][4])
            versions['技能']=TARGET
    print('只读发现制品',h,pin,delta)
    return versions


def check_payload(files,h):
    check(json.loads(files['package.json'])['version']==TARGET)
    check(sha(files['scripts/upgrade-inventory.json'])==CATALOG[h][4])
    check('scripts/lib/upgrade-coverage.mjs' in files,'目标制品缺少能力核验程序')
    check(files['scripts/hive.py']==read(scripts/'hive.py'),'技能入口与稳定发行不一致')
    for name,digest in TOOLS.items():check(sha(files['scripts/'+name])==digest)

# 官方仓库清单先验真。这里核对本地字节与清单，不授予写权限。
def digest(value):
    return sha(json.dumps(value,sort_keys=True,separators=(',',':')).encode())

def order_row(receipt,version):
    return parse_order(read(receipt),version)

def parse_order(raw,version):
    def unique(pairs):
        check(len(dict(pairs))==len(pairs),'登记字段重复，禁止重发')
        return dict(pairs)
    row=json.loads(raw,object_pairs_hook=unique)
    check(isinstance(row,dict) and set(row)=={'原号','阶段','版本','计划摘要'} and row['阶段'] in ('待核','已提交','拒绝'))
    check(row['版本']==version and all(isinstance(row[k],str) and re.fullmatch('[0-9a-f]{64}',row[k]) for k in ('原号','计划摘要')))
    return row

def inspect_local(prompt,order=None,*,manifest_path='stable.json',manifest_sha=None):
    global TARGET,LEGACY,CATALOG,TOOLS
    root=scripts.parent
    require(re.findall(r'https?://[A-Za-z0-9./_-]+',prompt)==[OFFICIAL])
    check(exists(root/manifest_path),'官方稳定清单缺失，保持原状，不装旧版')
    raw=read(root/manifest_path)
    if manifest_sha is not None: require(sha(raw)==manifest_sha,'清单摘要不符')
    release=json.loads(raw)
    _want='preview' if manifest_path!='stable.json' else 'stable'
    require(release['source']==OFFICIAL and release['schema']==2 and release['channel']==_want)
    require(release['dispatch']=='local-inventory-v2' and set(release['tools'])==REQUIRED)
    require(release['entry']=='scripts/hive.py' and isinstance(release['requires']['platforms'],dict) and len(release['requires']['platforms'])>=1)
    require(tuple(release['requires']['python'])<=sys.version_info[:2] and portable.platform_id() in release['requires']['platforms'])
    require(sys.flags.isolated and sys.dont_write_bytecode)
    verified(root,release['entry'],release['sha256'])
    TARGET=release['version']; LEGACY=release.get('legacy',release.get('stableBase','0.0.0'))
    CATALOG,TOOLS=release['artifacts'],release['tools']
    require(version(LEGACY)<version(TARGET))
    if _want=='stable': require(json.loads(read(root/'package.json'))['version']==TARGET)
    for name,pin in TOOLS.items():verified(root,'scripts/'+name,pin)
    receipt=safe(home/'.dsbot-hive/hive-order.json')
    identity(receipt.parent)
    registration=(order_row(receipt,TARGET),sha(raw),order) if exists(receipt) else None
    with contextlib.redirect_stdout(io.StringIO()):
        found=discover(release,registration=registration)
        # 登记只定位核对对象。缺件交给逐件比对，不以安装目录反推制品或授权。
        versions=installed(found,release) if registration is None else {}
    space,node,group,h,pin,delta,_=found
    for key in (h,pin,delta,CATALOG[h][4]):require(re.fullmatch('[0-9a-f]{64}',key))
    files,execs,_=objects(group,h,pin,delta,None)
    check_payload(files,h)
    require(json.loads(files['versions.manifest.json'])['skillVersion']==TARGET)
    require(files['SKILL.md']==read(root/'SKILL.md') and execs<=files.keys())
    return dict(来源=OFFICIAL,发行摘要=sha(raw),版本=TARGET,制品=CATALOG[h],清单=h,
                技能=str(skill),工作台=str(space),运行时=str(node),已有版本=versions),files,execs,registration

def identity(p):
    safe(p)
    if not exists(p):return None
    s=p.lstat()
    check(stat.S_ISDIR(s.st_mode),'目录身份或权限待核')
    portable.owner_ok_existing(p)
    return [s.st_dev,s.st_ino,s.st_mode]

def inspect_plan(prompt,order=None):
    target,files,execs,registration=inspect_local(prompt,order)
    space=P(target['工作台'])
    receipt=safe(home/'.dsbot-hive/hive-order.json')
    parents=[home,receipt.parent,skill.parent.parent,skill.parent,skill]
    identities=[identity(p) for p in parents]
    problems=[]
    actions=[]
    complete=False
    if exists(skill):
        try:
            missing=skill_plan(files,execs)
            extra=any(p.is_symlink() or (not p.is_dir() and str(p.relative_to(skill)) not in files) for p in skill.rglob('*'))
            if missing or extra:problems.append('有缺件或个人内容，保留删停与修改')
            else:complete=True
        except SystemExit:problems.append('已有文件冲突，保持原状')
    if exists(space):
        problems.append('已有工作台，需另核归还和迁移许可')
        prior=space/'.hive-progress.json'
        if not work_trace() and exists(prior):
            data=json.loads(read(prior))
            check(data['绑定']==[str(space),target['清单'],sha(read(space/'归还.json'))])
            problems.append('已有工作台原号，禁止重发')
            target['工作台原号']=data.get('原号')
    check(exists(receipt)==(registration is not None),'登记已变化，禁止重发')
    if registration is not None:
        check(order_row(receipt,TARGET)==registration[0],'原登记变化，禁止重发')
        problems.append('已有登记，只查原号')
    if pending_order(receipt):problems.append('登记未发布，保留暂存线索，禁止重发')
    if not problems and not exists(skill):
        if not exists(receipt.parent):actions.append(['创建目录',str(receipt.parent)])
        actions.append(['先在同目录私有暂存、校验并排他发布登记',str(receipt)])
        actions.extend(['创建目录',str(p)] for p in parents[2:-1] if not exists(p))
        actions.append(['同卷暂存、校验并绑定原号凭据，排他新建技能目录',str(skill)])
        actions.extend(['新增',k,sha(files[k]),'0700' if k in execs else '0600'] for k in sorted(files))
    plan=dict(目标=target,目录身份=identities,操作=actions,冲突=problems,
              恢复材料='仅新装，保留原号与逐件摘要，变动后不得自动移除。已有目标不覆盖。',
              工作台阶段='待独立预演，未启动',挂载='待核持有人、同名、删停和条件增量能力，未挂载',
              实际加载='待目标会话回读',权限='仅预演，首次安装须官方版本清单核对及本人确认')
    plan['计划摘要']=digest(plan)
    return plan,files,execs,complete,receipt

@contextlib.contextmanager
def recheck_locked(prompt,original):
    if sys.platform=='win32':
        with _win_recheck_locked(prompt,original) as data: yield data
        return
    # 只重验，不授予权限。受信执行者必须在锁内另行消费当次审批。
    fd=os.open(home,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        portable.lock_fd(fd)
        data=inspect_plan(prompt)
        latest=data[0]
        st=os.fstat(fd)
        check([st.st_dev,st.st_ino,st.st_mode]==latest['目录身份'][0])
        check(latest==original and latest['操作'] and not latest['冲突'],'目标、制品或计划变化，禁止写入')
        yield data
    finally:os.close(fd)

def bound_id(space,stable,manifest,root_id,plan_digest):
    return digest([str(skill),str(space),stable,manifest,root_id,plan_digest])

def order_id(plan,plan_digest):
    target=plan['目标']
    check(target['技能']==str(skill))
    return bound_id(target['工作台'],target['发行摘要'],target['清单'],plan['目录身份'][0],plan_digest)

def workbench_inventory(plan,files,row):
    # 只读接续。技能提交与阶段记录都不能代替主助手交接、受管审批或工作台提交。
    t=plan['目标']
    space=P(t['工作台'])
    state=safe(P(os.environ.get('DSBOT_HIVE_STATE_FILE',home/'.dsbot-hive/state.json')))
    raw=read(state) if exists(state) else None
    data=json.loads(raw) if raw is not None else {}
    steps=data.get('completedSteps',[])
    if not isinstance(steps,list) or not all(isinstance(k,str) for k in steps):
        return dict(首缺项='阶段记录异常，工作台待核',操作=[],文件='待核',启用='未核验',可用性='未核验')
    shell='templates/workbench-shell/'
    template={k:sha(v) for k,v in files.items() if k.startswith(shell)}
    check(template and 'references/18-install-v2-stages.md' in files)
    prior=t.get('工作台原号')
    ready=False
    if exists(space):gap='已有工作台，仅保留原件，待受管端核验归还与原号'
    elif prior or plan['冲突']!=['已有登记，只查原号']:gap='现场变化或登记冲突，禁止新建'
    elif 's0-probe' not in steps:gap='缺阶段零探测记录'
    elif 's1-install' not in steps:gap='缺阶段一宿主安装与交接记录'
    elif 's2-workbench' in steps:gap='已有阶段二记录，保留删停选择'
    else:
        ready=True
        gap='缺主助手实时交接核验，阶段记录不能代替'
    view=dict(阶段='阶段二只读预检',技能原号=row['原号'],目标=str(space),发行摘要=t['发行摘要'],
              清单=t['清单'],模板件数=len(template),模板摘要=digest(template),
              进度摘要=sha(raw) if raw is not None else None,目录身份=[identity(space.parent),identity(space)],
              首缺项=gap,文件='已有目录，未核提交' if exists(space) else '未发现目标目录',
              启用='未核验',可用性='未核验',操作=[],独立授权='未取得，不沿用技能确认',
              后续='主助手核验阶段零和一，确认新建、名称、平台与自启选择，再独立受管预演。当前管理入口仅开放检查。')
    if ready:view['待实时交接']=True
    if prior:view['待核工作台原号']=prior
    view['预检摘要']=digest(view)
    return view

def readback(plan,complete,receipt,order=None,*,files=None):
    result=dict(状态='未找到原登记，禁止据此重发',挂载=plan['挂载'],实际加载=plan['实际加载'])
    pending=pending_order(receipt)
    if pending:
        key,summary=pending
        check(order_id(plan,summary)==key and order in (None,key),'暂存原号或目标不符，禁止重发')
        result.update(原号=key,计划摘要=summary,状态='正式登记未发布，仅有暂存线索，未决，禁止重发')
        return result
    if not exists(receipt):
        prior=plan['目标'].get('工作台原号')
        if prior:
            check(order in (None,prior),'工作台原号不符，禁止重发')
            result.update(原号=prior,状态='工作台原号待受管端查回，禁止重发')
        return result
    row=order_row(receipt,plan['目标']['版本'])
    key=order_id(plan,row['计划摘要'])
    check(key==row['原号'] and order in (None,key),'原号或目标不符，禁止重发')
    result.update(原号=key,计划摘要=row['计划摘要'],版本=row['版本'])
    if row['阶段']=='拒绝':result['状态']='登记拒绝，待审批方查回，禁止重发'
    elif complete:
        try:proof(skill,receipt,row)
        except (OSError,ValueError,SystemExit,AttributeError):
            result['状态']='文件逐件一致但提交证据不足，未决，禁止重发'
        else:
            result['状态']='原号与目标实体提交证据一致，技能文件已提交，禁止重发'
    else:result['状态']='未决或现场变化，只查原号，禁止重发'
    return result

# 官方 GitHub 仓库的清单：由发布流程生成，助手读取后自行核对。
def release_of(want='stable', manifest_path='stable.json', manifest_sha=None):
    """按指定通道清单（stable.json 或 preview/preview.json）核验并产出 trust。"""
    root=scripts.parent
    check(exists(root/manifest_path),'官方稳定版清单缺失，拒绝写入')
    raw=read(root/manifest_path)
    if manifest_sha is None: manifest_sha=sha(raw)
    require(sha(raw)==manifest_sha,'清单摘要与权威锚不符')
    data=json.loads(raw)
    require(data['source']==OFFICIAL and data['schema']==2 and data['channel']==want)
    require(data['dispatch']=='local-inventory-v2' and set(data['tools'])==REQUIRED)
    require(data['entry']=='scripts/hive.py' and isinstance(data['requires']['platforms'],dict) and len(data['requires']['platforms'])>=1)
    require(tuple(data['requires']['python'])<=sys.version_info[:2] and portable.platform_id() in data['requires']['platforms'])
    if want=='stable':
        require(version(data['version'])[3]==(1,))
        require(version(data['legacy'])<version(data['version']) and json.loads(read(root/'package.json'))['version']==data['version'])
    else:
        require(version(data['version'])[3][0]==0)
    verified(root,data['entry'],data['sha256'])
    for name,pin in data['tools'].items():verified(root,'scripts/'+name,pin)
    for key,row in data['artifacts'].items():
        require(len(row)==5 and row[1] in ('public','plugin'))
        verified(root,'objects/preview/'+row[2]+'.tar' if want=='preview' else 'objects/'+row[2]+'.tar',row[2])
    public=next(h for h,row in data['artifacts'].items() if row[1]=='public')
    out=dict(source=OFFICIAL,sha256=manifest_sha,version=data['version'],
             floor=data.get('legacy',data.get('stableBase','2.9.1')),
             expires=2**62,python=sha(P(sys.executable).resolve().read_bytes()),
             node=data['artifacts'][public][0],nodeSha256=None,channel=want,manifest=manifest_path)
    if want=='preview':
        out['previewSha256']=manifest_sha
    return out

def official_release(channel='stable'):
    root=scripts.parent
    if channel=='stable':
        return release_of('stable','stable.json',sha(read(root/'stable.json')))
    stable=json.loads(read(root/'stable.json'))
    cp=(stable.get('channels') or {}).get('preview') or {}
    path=cp.get('manifest') or 'preview/preview.json'
    check(exists(root/path),'预览清单尚未发布')
    trust=release_of('preview',path,cp.get('manifestSha256'))
    local=channelmod.load(_local_version())
    require(local.get('channel')=='preview' and local.get('explicit') is True,'未显式加入预览通道')
    require(local.get('previewSha256')==trust['sha256'],'预览清单锚与本地记录不符')
    return trust

def _local_version():
    try: return json.loads(read(skill/'package.json')).get('version','')
    except Exception: return ''

def channel_dispatch(prompt,args):
    """channel status|join|leave [--recover]（2.12.0 双通道）。"""
    root=scripts.parent
    if channelmod is None: check(False,'通道模块缺失，保留原状')
    stable=json.loads(read(root/'stable.json'))
    cp=(stable.get('channels') or {}).get('preview') or {}
    path=cp.get('manifest') or 'preview/preview.json'
    pinned=cp.get('manifestSha256')
    cur=channelmod.load(_local_version())
    if args==['channel','status']:
        if not exists(root/path) or not pinned:
            print(json.dumps({'通道':'stable','预览':'尚未开放','说明':'正式通道不受影响'},ensure_ascii=False)); return True
        out={'通道':cur.get('channel','stable'),'显式':bool(cur.get('explicit')),'本机版本':_local_version(),
             '预览':{'版本':None,'清单':path,'摘要':pinned,'退出方式':'hive.py channel leave'}}
        if exists(root/path):
            try: out['预览']['版本']=json.loads(read(root/path)).get('version')
            except Exception: pass
        if cur.get('needsRecovery'): out['需恢复']='预览通道选择缺失，请运行 hive.py channel leave --recover'
        print(json.dumps(out,ensure_ascii=False)); return True
    if args==['channel','join']:
        if not exists(root/path) or not pinned:
            print(json.dumps({'通道':'stable','预览':'尚未开放','说明':'正式通道不受影响'},ensure_ascii=False)); return True
        raw=read(root/path)
        require(sha(raw)==pinned,'预览清单摘要与权威锚不符')
        data=json.loads(raw)
        channelmod.validate_manifest(data,'preview',OFFICIAL)
        require(data.get('isolationReceipt')==cp.get('isolationReceipt'),'隔离回执与正式清单不一致')
        require(data.get('version') in (stable.get('previewFrom') or []),'预览版本不在正式清单 previewFrom 白名单')
        require(version(data.get('version'))>=version(data.get('stableBase','0.0.0')),'预览版本低于 stableBase')
        details=json.dumps({'版本':data.get('version'),'变更':data.get('changes'),
                            '退出方式':data.get('exit','hive.py channel leave'),
                            '隔离门禁回执':data.get('isolationReceipt'),
                            'M3 实证回执':data.get('m3BaselineReceipt','见门 B 回执')},ensure_ascii=False,indent=2)
        got=portable.review('加入预览版',details,seconds=300)
        if got!='确认':
            print(json.dumps({'状态':'已取消，未加入预览版'},ensure_ascii=False)); return True
        channelmod.select('preview',path,pinned,data['isolationReceipt'])
        print(json.dumps({'状态':'已加入预览版','版本':data.get('version'),'清单':path,'摘要':pinned},ensure_ascii=False)); return True
    if args[:2]==['channel','leave']:
        recover='--recover' in args
        if not cur.get('explicit') and not cur.get('needsRecovery'):
            print(json.dumps({'状态':'当前已是正式版'},ensure_ascii=False)); return True
        if cur.get('needsRecovery') and not recover:
            print(json.dumps({'状态':'预览通道选择缺失，需本人确认回退正式版','下一步':'channel leave --recover'},ensure_ascii=False)); return True
        if hive_upgrade is None: check(False,'升级引擎缺失')
        if not pinned or not exists(root/path):
            print(json.dumps({'状态':'无预览清单或锚点，保留原状'},ensure_ascii=False)); return True
        prev=json.loads(read(root/path))
        plan=hive_upgrade.plan_channel_exit(skill,root,stable,_node_for(),prev)
        if not plan.get('可退'):
            print(json.dumps(plan,ensure_ascii=False)); return True
        if plan.get('冲突') or plan.get('硬冲突'):
            print(json.dumps({'状态':'冲突保留原状','冲突':plan['冲突']},ensure_ascii=False)); return True
        details=json.dumps({'类型':'退出预览版','目标版本':plan['目标版本'],'决定项数':len(plan['决定表']),'计划摘要':plan['计划摘要']},ensure_ascii=False,indent=2)
        got=portable.review('退出预览版',details,seconds=300)
        if got!='确认':
            print(json.dumps({'状态':'已取消，保留原状'},ensure_ascii=False)); return True
        out=hive_upgrade.apply_channel_exit(skill,root,stable,_node_for(),True,prev,manifest_sha=(json.loads(read(root/'stable.json')).get('channels',{}).get('preview',{}) or {}).get('manifestSha256'))
        if out.get('状态')=='完成': channelmod.select('stable')
        print(json.dumps(out,ensure_ascii=False)); return True
    return True

def _node_for():
    node=next((P(d)/'node' for d in os.get_exec_path() if (P(d)/'node').is_file()),None)
    check(node is not None,'缺运行时 Node')
    return node

def bound_first(plan,trust):
    t=plan['目标']
    check(t['发行摘要']==trust['sha256'] and t['版本']==trust['version'] and t['来源']==trust['source'])
    check(portable.node_ok(P(t['运行时']),NODE_MIN))
    check(t['技能']==str(skill) and t['工作台']==str(home/'ai-team/workbench'))
    check('DSBOT_HIVE_STATE_FILE' not in os.environ and not exists(home/'.dsbot-hive/state.json'))

def authority(prompt):
    trust=official_release(_active_channel())
    _,entry=resolve(prompt,scripts.parent,trust,manifest_path=trust.get('manifest','stable.json'),manifest_sha=trust['sha256'])
    check(entry==scripts/'hive.py' and trust['python']==sha(P(sys.executable).resolve().read_bytes()))
    return trust

def _active_channel():
    """当前本机通道（预览需显式且清单已发布，否则按 stable）。"""
    if channelmod is None: return 'stable'
    sel=channelmod.load(_local_version())
    if sel.get('channel')=='preview' and sel.get('explicit'):
        try:
            stable=json.loads(read(scripts.parent/'stable.json'))
            cp=(stable.get('channels') or {}).get('preview') or {}
            if cp.get('manifestSha256') and exists(scripts.parent/(cp.get('manifest') or 'preview/preview.json')):
                return 'preview'
        except Exception:
            return 'stable'
    return 'stable'

def _active_manifest(local, stable):
    """返回 (want, manifest_path, manifest_sha, manifest)。默认 stable 行为逐字节不变。"""
    want='stable'; path='stable.json'; msha=sha(read(scripts.parent/'stable.json')); man=stable
    if channelmod is not None:
        sel=channelmod.load(local)
        if sel.get('channel')=='preview' and sel.get('explicit'):
            cp=(stable.get('channels') or {}).get('preview') or {}
            pp=cp.get('manifest') or 'preview/preview.json'; ps=cp.get('manifestSha256')
            if ps and exists(scripts.parent/pp):
                want='preview'; path=pp; msha=ps; man=json.loads(read(scripts.parent/pp))
    return want,path,msha,man

def presentation(plan,key):
    t=plan['目标']
    lines=['仅首次安装本地技能，不覆盖已有内容。不启动工作台、不挂载、不修改个人库。',
           '来源 '+t['来源'],'版本 '+t['版本'],'技能目标 '+t['技能'],'关联工作台（不修改） '+t['工作台'],
           '发行摘要 '+t['发行摘要'],'制品清单 '+t['清单'],'制品与覆盖件 '+json.dumps(t['制品'],ensure_ascii=False),
           '目录身份 '+str(plan['目录身份']),'运行时 '+t['运行时'],'原号 '+key,'计划摘要 '+plan['计划摘要'],
           '恢复方式 '+plan['恢复材料'],'冲突 无','以下新增文件均相对技能目标，逐项列出内容摘要及权限。']
    for action in plan['操作']:
        check(all(x.isprintable() for x in action))
        lines.append('  '.join(action))
    check(all(x.isprintable() for x in lines))
    return '\n'.join(lines)

class Review:
    def __init__(self):
        self.state='待确认'
    def cancel(self):
        self.state='失效'
    def confirm(self):
        if self.state=='待确认':self.state='本人确认'
    def consume(self):
        check(self.state=='本人确认','确认失效，已停止')
        self.state='已消费'


def native_review(details,ticket,seconds):
    # 三端统一确认窗：macOS NSAlert / Windows 模态 / Linux zenity 全部收口到 portable。
    # 无冲突场景只接受"确认"；取消、超时、关闭、未知码一律按取消，不确认票据。
    kind='无冲突'
    result=portable.review(kind,details,seconds=seconds)
    if result=='确认' and getattr(ticket,'state','')=='待确认':
        ticket.confirm()
        return ticket
    return None


def entity(path):
    safe(path)
    portable.owner_ok_existing(path)
    return portable.entity(path)

def sync_dir(path):
    if sys.platform=='win32':
        try: portable.sync_dir(path)
        except OSError: pass
        return
    fd=os.open(safe(path),os.O_RDONLY|os.O_NOFOLLOW|os.O_DIRECTORY)
    try:os.fsync(fd)
    finally:os.close(fd)

def proof(path,receipt,row,*,prepare=False,work=None,held=None):
    if sys.platform=='win32': return _win_proof(path,receipt,row,prepare=prepare,work=work,held=held)
    # 提交证明改为独立证明文件：排他新建并同步，绑定实体身份，查回重取比对。
    check(row['阶段']=='待核' and stat.S_IMODE(receipt.stat().st_mode)==0o600)
    fd=os.dup(held) if held is not None else os.open(safe(path),os.O_RDONLY|os.O_NOFOLLOW|os.O_DIRECTORY)
    try:
        check(os.path.samestat(path.stat(),os.fstat(fd)) and stat.S_IMODE(path.stat().st_mode)==0o700)
        binding=[entity(p) for p in (home,receipt.parent,receipt,skill.parent.parent,skill.parent,path)]
        phase='first-install'
        payload={'摘要':digest([row,str(skill),binding]),'绑定':binding}
        if work is not None:
            phase='workbench-files'
            binding2=[*binding,entity(work.parent)]
            payload={'摘要':digest([row,str(work),binding2]),'绑定':binding2}
        if prepare:
            portable.proof_write(row['原号'],phase,payload)
        else:
            stored=portable.proof_read(row['原号'],phase)
            check(stored==payload,'提交证明文件与现场不符，未决，禁止重发')
        check(os.path.samestat(path.stat(),os.fstat(fd)))
    finally:os.close(fd)

def pending_scope(receipt):
    return digest([entity(receipt.parent),*[entity(p) if exists(p) else None
                   for p in (skill.parent.parent,skill.parent,skill)]])

def pending_prefix(receipt):
    return '.workbench-order-' if receipt.name=='workbench-order.json' else '.hive-order-'

def pending_order(receipt):
    if not exists(receipt.parent):return None
    identity(receipt.parent)
    found=[p for p in receipt.parent.iterdir() if p.name.startswith(pending_prefix(receipt))]
    if not found:return None
    check(len(found)==1 and not exists(receipt),'登记线索冲突，保留现场，禁止重发')
    p=found[0]
    m=re.fullmatch(re.escape(pending_prefix(receipt))+r'([0-9a-f]{64})-([0-9a-f]{64})-([0-9a-f]{64})\.pending',p.name)
    s=p.lstat()
    check(m and stat.S_ISREG(s.st_mode) and stat.S_IMODE(s.st_mode)==0o600 and
          s.st_nlink==1 and m[3]==pending_scope(receipt),
          '暂存线索无法绑定，禁止重发')
    portable.owner_ok_existing(p)
    return m[1],m[2]

def register(receipt,row):
    if sys.platform=='win32': return _win_register(receipt,row)
    import ctypes
    if not exists(receipt.parent):
        receipt.parent.mkdir(mode=0o700)
        sync_dir(home)
    identity(receipt.parent)
    check(not exists(receipt) and not pending_order(receipt),'发现登记或暂存线索，禁止重发')
    parent=entity(receipt.parent)
    name=pending_prefix(receipt)+row['原号']+'-'+row['计划摘要']+'-'+pending_scope(receipt)+'.pending'
    tmp=receipt.parent/name
    data=json.dumps(row,ensure_ascii=False).encode()
    fd=os.open(receipt.parent,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        check(os.path.samestat(os.fstat(fd),receipt.parent.lstat()) and entity(receipt.parent)==parent)
        out=os.open(name,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600,dir_fd=fd)
        try:
            os.fchmod(out,0o600)
            os.fsync(fd)
            cursor=0
            while cursor<len(data):
                size=os.write(out,data[cursor:cursor+128])
                check(size>0)
                cursor+=size
            os.fsync(out)
            check(order_row(tmp,TARGET)==row and read(tmp)==data)
            st=os.fstat(out)
            check(st.st_nlink==1 and stat.S_IMODE(st.st_mode)==0o600)
            portable.owner_ok_fd(out,existing=False)
            check(entity(receipt.parent)==parent and os.path.samestat(st,tmp.lstat()))
            check(pending_order(receipt)==(row['原号'],row['计划摘要']))
            portable.publish_file(os.fsencode(name),os.fsencode(receipt.name),dir_fd=fd)
            os.fsync(fd)
            check(os.path.samestat(st,receipt.lstat()) and order_row(receipt,TARGET)==row)
            return st
        finally:os.close(out)
    finally:os.close(fd)

def publish(stage):
    check(not exists(skill))
    portable.rename_noreplace(os.fsencode(stage),os.fsencode(skill))
    portable.sync_dir(skill.parent)

def apply_first(prompt,plan,trust):
    import time,ctypes
    check(plan['操作'] and not plan['冲突'] and plan['目标']['制品'][1]=='public','仅允许无冲突首次预演，拒绝写入')
    _caps=portable.capabilities()
    check(all(_caps.get(k) for k in ('rename_noreplace','swap','publish_file')),'缺少跨平台排他原语，拒绝写入')
    key=order_id(plan,plan['计划摘要'])
    check(trust['sha256']==plan['目标']['发行摘要'] and time.time()<trust['expires'])
    bound_first(plan,trust)
    check(inspect_plan(prompt)[0]==plan and authority(prompt)==trust)
    details=presentation(plan,key)
    ticket=Review()
    deadline=time.monotonic()+300
    check(native_review(details,ticket,300) is ticket,'未获本人本次确认，已停止')
    check(ticket.state=='本人确认' and time.monotonic()<deadline and authority(prompt)==trust)
    with recheck_locked(prompt,plan) as (latest,files,execs,_,receipt):
        check(key==order_id(latest,latest['计划摘要']) and digest({k:v for k,v in latest.items() if k!='计划摘要'})==latest['计划摘要'])
        check(trust==authority(prompt) and time.monotonic()<deadline,'本轮确认已失效，拒绝写入')
        bound_first(latest,trust)
        row=dict(原号=key,阶段='待核',版本=TARGET,计划摘要=latest['计划摘要'])
        ticket.consume()
        register(receipt,row)
        for directory in (skill.parent.parent,skill.parent):
            if not exists(directory):
                directory.mkdir(mode=0o700)
                sync_dir(directory.parent)
            identity(directory)
        fixed=[entity(p) for p in (home,receipt.parent,receipt,skill.parent.parent,skill.parent)]
        node=P(latest['目标']['运行时'])
        with staged_skill(node,files,execs) as stage:
            check(not exists(skill) and order_row(receipt,TARGET)==row)
            check(fixed==[entity(p) for p in (home,receipt.parent,receipt,skill.parent.parent,skill.parent)])
            check(trust==authority(prompt) and time.monotonic()<deadline)
            check(inspect_plan(prompt,key)[0]['目标']==latest['目标'])
            for p in stage.rglob('*'):
                if p.is_file():
                    with p.open('rb') as f:os.fsync(f.fileno())
            for p in reversed(list(stage.rglob('*'))):
                if p.is_dir():sync_dir(p)
            proof(stage,receipt,row,prepare=True)
            check(time.monotonic()<deadline and time.time()<trust['expires'])
            check(fixed==[entity(p) for p in (home,receipt.parent,receipt,skill.parent.parent,skill.parent)])
            check(order_row(receipt,TARGET)==row)
            check(authority(prompt)==trust and time.monotonic()<deadline)
            publish(stage)
        audit_skill(node,skill,files,execs)
    return key

def file_review(details,ticket,seconds):
    # 工作台独立确认窗，票据类型与技能窗不通用。
    result=portable.review('工作台',details,seconds=seconds)
    if result=='确认' and getattr(ticket,'state','')=='待确认':
        ticket.confirm()
        return ticket
    return None

def work_path():
    return home/'.dsbot-hive/workbench-order.json'

def work_trace():
    # 发现阶段仅检查名称，不解析登记目标。只有明确不存在才按无登记处理。
    try:work_path().lstat()
    except FileNotFoundError:return False
    except OSError:pass
    return True

def work_receipt():
    return safe(work_path())

def read_work_row(path):
    if sys.platform=='win32':
        before=path.lstat()
        check(stat.S_ISREG(before.st_mode) and before.st_nlink==1 and stat.S_IMODE(before.st_mode)==0o600)
        portable.owner_ok_existing(path)
        with open(path,'rb') as f: return parse_order(f.read(),TARGET)
    before=path.lstat()
    check(stat.S_ISREG(before.st_mode) and before.st_nlink==1 and stat.S_IMODE(before.st_mode)==0o600)
    portable.owner_ok_existing(path)
    with os.fdopen(os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as f:
        check(os.path.samestat(before,os.fstat(f.fileno())))
        row=parse_order(f.read(),TARGET)
        check(os.path.samestat(before,path.lstat()))
        return row

def work_scope(plan,skill_key):
    t=plan['目标']
    space=P(t['工作台'])
    return dict(来源=t['来源'],发行摘要=t['发行摘要'],清单=t['清单'],制品=t['制品'],版本=TARGET,
                技能原号=skill_key,目标=str(space),父实体=entity(space.parent),子路径=space.name,
                用户实体=entity(home),登记目录=entity(work_path().parent))

def file_key(scope,summary):
    return digest(['工作台仅文件',scope,summary])

def template_files(files):
    prefix='templates/workbench-shell/'
    data={k[len(prefix):]:v for k,v in files.items() if k.startswith(prefix)}
    check(data and all(k and P(k).as_posix()==k and not P(k).is_absolute() and '..' not in P(k).parts for k in data))
    dirs={p for k in data for p in P(k).parents if p!=P('.')}
    return data,sorted(dirs,key=lambda p:(len(p.parts),str(p)))

def vacant(path):
    try:path.lstat()
    except FileNotFoundError:return True
    except OSError:pass
    return False

STAGED_SYNC='workbench-sync.prepared'
FINAL_SYNC='workbench-sync.receipt'

def synced_receipt(parent,complete,key,*,publish=None):
    if sys.platform=='win32': return _win_synced_receipt(parent,complete,key,publish=publish)
    # 完整终态同步返回后才准备成功记录。只发布已同步的文件，查回不补写。
    import ctypes
    def missing(name):
        try:os.stat(name,dir_fd=parent,follow_symlinks=False)
        except FileNotFoundError:return True
        return False
    def match(fd,name):
        st=os.fstat(fd)
        check(stat.S_ISREG(st.st_mode) and st.st_nlink==1 and stat.S_IMODE(st.st_mode)==0o600)
        check(os.path.samestat(st,os.stat(name,dir_fd=parent,follow_symlinks=False)))
        return digest(['终态同步成功',complete,key,descriptor_id(fd)]).encode()
    if publish is not None:
        check(missing(FINAL_SYNC))
        fd=os.open(STAGED_SYNC,os.O_RDWR|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600,dir_fd=parent)
        try:
            data=match(fd,STAGED_SYNC)
            check(os.write(fd,data)==len(data))
            os.fsync(fd)
            os.fsync(parent)
            publish()
            check(os.pread(fd,65,0)==data==match(fd,STAGED_SYNC))
            portable.publish_file(STAGED_SYNC.encode(),FINAL_SYNC.encode(),dir_fd=parent)
            os.fsync(parent)
            check(match(fd,FINAL_SYNC)==data)
        finally:os.close(fd)
    check(missing(STAGED_SYNC))
    fd=os.open(FINAL_SYNC,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=parent)
    try:
        expected=match(fd,FINAL_SYNC)
        check(os.pread(fd,65,0)==expected==match(fd,FINAL_SYNC) and missing(STAGED_SYNC))
    finally:os.close(fd)

def file_plan(plan,result,files,created=False):
    view=result.get('工作台预检',{})
    legacy=P(plan['目标']['工作台'])
    if not view.get('待实时交接') or legacy!=home/'ai-team/workbench' or not vacant(legacy):return
    if not exists(legacy.parent):return
    scope=work_scope(plan,result['原号'])
    space=P(scope['目标'])
    if scope['制品'][1]!='public' or stat.S_IMODE(scope['父实体'][-1])!=0o700:return
    if not created and not vacant(space):return
    if any(os.environ.get(k) for k in ('DSBOT_HIVE_STATE_FILE','DSBOT_WORKBENCH_DIR')):return
    state=json.loads(read(space.parent/'state.json'))
    if any(k in state for k in ('workbenchDir','extraWorkbenchDirs','workbenchVersion')):return
    for k in ('vaultPath','privateVaultPath'):
        if state.get(k):
            vault=safe(P(state[k]))
            if vault.is_relative_to(space) or space.is_relative_to(vault):return
    data,dirs=template_files(files)
    changes=[['登记意图',str(work_receipt())],['排他新建',str(space),'0700'],['绑定创建实体',str(space)]]
    changes.extend(['目录',str(p),'0700'] for p in dirs)
    changes.extend(['新增',k,sha(data[k]),'0600'] for k in sorted(data))
    changes.append(['排他登记完整终态',str(work_receipt())])
    if not all(vacant(space.parent/n) for n in (STAGED_SYNC,FINAL_SYNC)):return
    changes.append(['同步后排他发布成功证明',str(space.parent/STAGED_SYNC),str(space.parent/FINAL_SYNC)])
    request=dict(scope,子路径空缺=True,进度摘要=view['进度摘要'],操作=changes,
                 影响='仅在隔离目录创建模板文件。不改默认路径、配置、链接或个人数据，不启动服务和自启。未决保留，不重发。')
    blockers=wb_isolation(space)
    if blockers:return
    request['隔离条件']='目标空缺、状态记录无其他路径指向、自启项无引用'
    summary=digest(request)
    return dict(request,计划摘要=summary,工作台原号=file_key(scope,summary))

def seal(key,phase,binding,*,create=False):
    # 阶段证明改为独立文件：created/complete 均以原号+阶段排他落盘。
    # 原 xattr 的 failed 标记按 R4 改为登记里的终局拒绝，此处不再写标记。
    value=digest(binding)
    ph=phase.decode() if isinstance(phase,bytes) else str(phase)
    if create:
        try:portable.proof_write(key,ph,{'值':value})
        except ValueError as e:raise SystemExit('证明已占用或不可用，禁止重发') from e
    else:
        try:stored=portable.proof_read(key,ph)
        except (ValueError,OSError) as e:raise SystemExit('阶段证明缺失或不符，禁止重发') from e
        check(stored.get('值')==value,'阶段证明与现场不符，禁止重发')
    return value

def descriptor_id(fd):
    return portable.entity_fd(fd)

def verify_members(root,files,watch,originals=None):
    if sys.platform=='win32': return _win_verify_members(root,files,watch,originals)
    data,dirs=template_files(files)
    with contextlib.ExitStack() as held:
        tree={P('.'):root}
        members={p:set() for p in [P('.'),*dirs]}
        for d in dirs:
            watch()
            parent=tree[d.parent]
            fd=os.open(d.name,os.O_DIRECTORY|os.O_NOFOLLOW,dir_fd=parent)
            held.callback(os.close,fd)
            same_dir(parent,d.name,fd)
            if originals is not None:check(descriptor_id(fd)==originals[d])
            tree[d]=fd
            members[d.parent].add(d.name)
        for k,b in data.items():
            watch()
            rel=P(k)
            parent=tree[rel.parent]
            members[rel.parent].add(rel.name)
            fd=os.open(rel.name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK,dir_fd=parent)
            with os.fdopen(fd,'rb') as f:
                st=os.fstat(fd)
                check(stat.S_ISREG(st.st_mode) and st.st_nlink==1 and stat.S_IMODE(st.st_mode)==0o600
                      and f.read(len(b)+1)==b)
                portable.owner_ok_fd(fd)
                check(os.path.samestat(st,os.stat(rel.name,dir_fd=parent,follow_symlinks=False)))
                if originals is not None:check(descriptor_id(fd)==originals[rel])
        for d,fd in tree.items():
            if d!=P('.'):same_dir(tree[d.parent],d.name,fd)
            check(set(os.listdir(fd))==members[d])
        watch()

@contextlib.contextmanager
def confirmed_tree(plan,files,skill_key,key):
    if sys.platform=='win32':
        with _win_confirmed_tree(plan,files,skill_key,key) as r: yield r
        return
    # 消费者只在本作用域使用已核句柄。此入口不启动、不登记业务。
    receipt=work_path()
    row=read_work_row(receipt)
    scope=work_scope(plan,skill_key)
    space=P(scope['目标'])
    check(not pending_order(receipt) and row['阶段']=='待核' and
          key==row['原号']==file_key(scope,row['计划摘要']))
    with contextlib.ExitStack() as held:
        parent=os.open(safe(space.parent),os.O_DIRECTORY|os.O_NOFOLLOW)
        held.callback(os.close,parent)
        intent=os.open(receipt.name,os.O_RDONLY|os.O_NONBLOCK|os.O_NOFOLLOW,dir_fd=parent)
        held.callback(os.close,intent)
        root=os.open(space.name,os.O_DIRECTORY|os.O_NOFOLLOW,dir_fd=parent)
        held.callback(os.close,root)
        fixed=descriptor_id(intent)
        def watch():
            check(os.path.samestat(os.fstat(parent),space.parent.lstat()) and
                  os.path.samestat(os.fstat(intent),receipt.lstat()))
            same_dir(parent,space.name,root)
        def final():
            watch()
            check(entity(space.parent)==scope['父实体'] and read_work_row(receipt)==row and
                  fixed==entity(receipt) and not pending_order(receipt))
            proof(space,receipt,row,work=space,held=root)
            created=seal(key,b'created',[scope,row,fixed,descriptor_id(root)])
            complete=seal(key,b'complete',[created,key,scope['清单']])
            synced_receipt(parent,complete,key)
            watch()
        final()
        verify_members(root,files,watch)
        final()
        yield root
        final()

def file_readback(plan,result,files,requested):
    receipt=work_path()
    check('工作台预检' in result,'技能证据不足，工作台待核，禁止重发')
    try:
        pending=pending_order(receipt)
        if pending:key,summary=pending
        else:
            row=read_work_row(receipt)
            check(row['阶段']=='待核')
            key,summary=row['原号'],row['计划摘要']
    except (OSError,ValueError,SystemExit,RecursionError):
        result.pop('工作台预检',None)
        result['工作台查回']=dict(文件='登记异常，工作台待核，禁止重发',操作=[],启用='未核验',可用性='未核验')
        if requested not in (None,result['原号']):result['请求号核验']='未认领，仅返回已证技能结果'
        return True
    scope=work_scope(plan,result['原号'])
    space=P(scope['目标'])
    check(file_key(scope,summary)==key and requested in (None,result['原号'],key),'工作台原号或父实体不符，禁止重发')
    status='未决或现场变化，禁止重发'
    if not pending and exists(space):
        try:
            with confirmed_tree(plan,files,result['原号'],key):pass
        except (OSError,ValueError,SystemExit,AttributeError):pass
        else:status='模板文件已提交，禁止重发'
    if '预检摘要' in result['工作台预检']:result.pop('工作台预检')
    result['工作台查回']=dict(工作台原号=key,技能原号=result['原号'],计划摘要=summary,
        文件=status,启用='未核验',可用性='未核验',操作=[])
    return True

def same_dir(parent,name,fd):
    if sys.platform=='win32':
        wb=portable.win_backend()
        check(wb.identity_in(parent,name)[:2]==descriptor_id(fd)[:2],'受管目录实体变化，保留现场，禁止重发')
        return
    st=os.fstat(fd)
    check(stat.S_ISDIR(st.st_mode) and stat.S_IMODE(st.st_mode)==0o700 and
          os.path.samestat(st,os.stat(name,dir_fd=parent,follow_symlinks=False)),
          '受管目录实体变化，保留现场，禁止重发')
    portable.owner_ok_fd(fd)

def create_bound(parent,handles,name):
    check(re.fullmatch('[A-Za-z0-9._-]{1,240}',name) and name not in ('.','..'))
    fd,recorded=portable.create_bound(parent,name,handles)
    same_dir(parent,name,fd)
    return fd

def win_create_file(parent_h,name,data,expect=None):
    """Windows 退化相对创建（2.5.3）：final_path 取规范路径 → 复核父实体==expect →
    create_file_in → 提交前再核父实体未变 → 不符 ValueError 且回滚零残留。"""
    wb=portable.win_backend()
    if wb is None: raise ValueError('无 Windows 后端')
    root=wb.final_path(parent_h)
    if expect is not None and portable.entity(P(root))!=expect: raise ValueError('父实体不符')
    fd,recorded=wb.create_file_in(parent_h,name,data)
    if expect is not None and portable.entity(P(wb.final_path(parent_h)))!=expect:
        os.close(fd)
        try: os.unlink(os.path.join(root,name))
        except OSError: pass
        raise ValueError('父实体已变')
    return fd,recorded

def win_identity_in(parent_h,name,expect=None):
    """Windows 退化相对核身份（2.5.3）：advance 父实体复核后走 identity_in。"""
    wb=portable.win_backend()
    if wb is None: raise ValueError('无 Windows 后端')
    if expect is not None and portable.entity(P(wb.final_path(parent_h)))!=expect: raise ValueError('父实体不符')
    return wb.identity_in(parent_h,name)

def write_members(root,handles,files,watch,expect=None):
    if sys.platform=='win32': return _win_write_members(root,handles,files,watch,expect)
    data,dirs=template_files(files)
    tree={P('.'):root}
    originals={}
    for d in dirs:
        watch()
        tree[d]=create_bound(tree[d.parent],handles,d.name)
        originals[d]=descriptor_id(tree[d])
    for k,b in data.items():
        watch()
        rel=P(k)
        if sys.platform=='win32':
            fd,_rec=win_create_file(tree[rel.parent],rel.name,b,expect)
            originals[rel]=descriptor_id(fd)
            continue
        fd=os.open(rel.name,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600,dir_fd=tree[rel.parent])
        with os.fdopen(fd,'wb') as f:
            check(f.write(b)==len(b))
            f.flush();os.fsync(fd)
            originals[rel]=descriptor_id(fd)
    for fd in reversed(list(tree.values())):os.fsync(fd)
    return originals

def probe_device(parent):
    if sys.platform=='win32': return _win_probe_device(parent)
    # 仅在私有临时目录内验证同卷能力，不写目标父目录。
    with contextlib.ExitStack() as stack, tempfile.TemporaryDirectory() as td:
        base=os.open(td,os.O_DIRECTORY|os.O_NOFOLLOW)
        stack.callback(os.close,base)
        check(os.fstat(base).st_dev==os.fstat(parent).st_dev)
        fd=create_bound(base,stack,'probe')
        out=os.open('intent',os.O_RDWR|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600,dir_fd=fd)
        stack.callback(os.close,out)
        os.fsync(out)
        portable.rename_noreplace(b'intent',b'order',src_dir_fd=fd,dst_dir_fd=fd)
        other=os.open('other',os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600,dir_fd=fd)
        os.close(other)
        try:portable.rename_noreplace(b'other',b'order',src_dir_fd=fd,dst_dir_fd=fd)
        except FileExistsError:pass
        else:check(False,'排他改名未拒绝覆盖')
        check(os.path.samestat(os.fstat(out),os.stat('order',dir_fd=fd)))
        for phase,obj in ((b'probe',out),(b'probe-dir',fd)):
            seal('probe',phase,['probe'],create=True)
            try:seal('probe',phase,['probe'],create=True)
            except SystemExit:pass
            else:check(False)
        trial=seal('probe',b'complete',['probe'],create=True)
        synced_receipt(fd,trial,'probe',publish=lambda:None)
        os.fsync(fd);os.fsync(base)

def apply_files(prompt,original,trust):
    if sys.platform=='win32': return _win_apply_files(prompt,original,trust)
    import time
    receipt=work_receipt()
    space=P(original['目标'])
    key=original['工作台原号']
    row=dict(原号=key,版本=TARGET,阶段='待核',计划摘要=original['计划摘要'])
    ticket=Review()
    deadline=time.monotonic()+300
    check(authority(prompt)==trust and trust['sha256']==original['发行摘要'])
    check(file_review(json.dumps(original,ensure_ascii=False,indent=2),ticket,300) is ticket,'工作台未获独立确认，未提交')
    def revalidate(created=False):
        plan,files,_,complete,sr=inspect_plan(prompt,original['技能原号'])
        result=readback(plan,complete,sr,original['技能原号'],files=files)
        check(file_plan(plan,result,files,created)==original,'交接、隔离或目标变化，禁止写入')
        check(authority(prompt)==trust and time.monotonic()<deadline)
        return plan,files
    with contextlib.ExitStack() as handles:
        fd=os.open(home,os.O_DIRECTORY|os.O_NOFOLLOW)
        handles.callback(os.close,fd)
        portable.lock_fd(fd)
        check(os.path.samestat(os.fstat(fd),home.lstat()))
        plan,files=revalidate()
        scope=work_scope(plan,original['技能原号'])
        parent=portable.bound_parent(safe(space.parent))
        handles.callback(os.close,parent)
        def owner():
            check(descriptor_id(parent)==original['父实体']==entity(space.parent))
            check(time.monotonic()<deadline and time.time()<trust['expires'])
        owner()
        if not portable.capabilities().get('bound_create'): return False
        try:
            probe_device(parent)
        except (OSError,AttributeError,NotImplementedError,sp.SubprocessError,SystemExit):
            return False
        revalidate()
        owner()
        check(vacant(receipt) and vacant(space) and not pending_order(receipt))
        ticket.consume()
        issued=register(receipt,row)
        intent=os.open(receipt.name,os.O_RDWR|os.O_NONBLOCK|os.O_NOFOLLOW,dir_fd=parent)
        handles.callback(os.close,intent)
        check(os.path.samestat(issued,os.fstat(intent)))
        fixed=descriptor_id(intent)
        def registered():
            owner()
            check(read_work_row(receipt)==row and fixed==entity(receipt) and not pending_order(receipt))
        registered()
        root=create_bound(parent,handles,space.name)
        def watch():
            owner()
            check(os.path.samestat(os.fstat(intent),receipt.lstat()))
            same_dir(parent,space.name,root)
        watch()
        proof(space,receipt,row,prepare=True,work=space,held=root)
        os.fsync(parent)
        created=seal(key,b'created',[scope,row,fixed,descriptor_id(root)],create=True)
        registered()
        originals=write_members(root,handles,files,watch,expect=original['父实体'])
        revalidate(True)
        verify_members(root,files,watch,originals)
        registered()
        proof(space,receipt,row,work=space,held=root)
        seal(key,b'created',[scope,row,fixed,descriptor_id(root)])
        os.fsync(root);os.fsync(parent)
        watch()
        binding=[created,key,scope['清单']]
        complete=seal(key,b'complete',binding,create=True)
        def ready():
            registered()
            watch()
            check(created==seal(key,b'created',[scope,row,fixed,descriptor_id(root)]))
            check(complete==seal(key,b'complete',binding))
        synced_receipt(parent,complete,key,publish=ready)
        registered()
        watch()
        return True

# ---- Windows 相对操作分支（2.5.6 D5：Windows 无 dir_fd，全部走 win_backend 相对原语）----
# 约定：wb.* 接口的 handle 是 Windows HANDLE（不透明整数）；要用 os.fstat/os.close/os.fdopen/os.listdir 时
# 先经 wb.to_fd(handle) 转成 CRT fd（msvcrt.open_osfhandle）；wb 又需 HANDLE 时用 wb.to_handle(fd) 转回。
def _wb():
    wb=portable.win_backend()
    if wb is None: raise ValueError('无 Windows 后端')
    return wb

def _win_open_parent(path):
    return _wb().open_dir(str(path))

def _win_fd(h):
    return _wb().to_fd(h)

def _win_h(fd):
    return _wb().to_handle(fd)

def _win_register(receipt,row):
    wb=_wb()
    if not exists(receipt.parent):
        receipt.parent.mkdir(mode=0o700); portable.sync_dir(home)
    identity(receipt.parent)
    check(not exists(receipt) and not pending_order(receipt),'发现登记或暂存线索，禁止重发')
    name=pending_prefix(receipt)+row['原号']+'-'+row['计划摘要']+'-'+pending_scope(receipt)+'.pending'
    tmp=receipt.parent/name
    data=json.dumps(row,ensure_ascii=False).encode()
    ph=_win_open_parent(receipt.parent)
    try:
        fd,rec=wb.create_file_in(ph,name,data)
        try:
            check(order_row(tmp,TARGET)==row and read(tmp)==data)
            st=os.fstat(fd)
            check(st.st_nlink==1 and stat.S_IMODE(st.st_mode)==0o600)
            check(pending_order(receipt)==(row['原号'],row['计划摘要']))
            root=wb.final_path(ph)
            portable.rename_noreplace(os.path.join(root,name),os.path.join(root,receipt.name))
            check(order_row(receipt,TARGET)==row)
            return st
        finally:os.close(fd)
    finally:os.close(_win_fd(ph))

def _win_synced_receipt(parent,complete,key,*,publish=None):
    wb=_wb()
    def missing(name):
        try: wb.identity_in(parent,name); return False
        except (FileNotFoundError,OSError,ValueError): return True
    def match(fd,name):
        st=os.fstat(fd)
        check(stat.S_ISREG(st.st_mode) and st.st_nlink==1 and stat.S_IMODE(st.st_mode)==0o600)
        check(descriptor_id(fd)[:2]==wb.identity_in(parent,name)[:2])
        return digest(['终态同步成功',complete,key,descriptor_id(fd)]).encode()
    if publish is not None:
        check(missing(FINAL_SYNC))
        fd,rec=wb.create_file_in(parent,STAGED_SYNC,b'')
        try:
            data=match(fd,STAGED_SYNC)
            check(os.write(fd,data)==len(data)); os.fsync(fd)
            publish()
            os.lseek(fd,0,os.SEEK_SET)
            check(os.read(fd,65)==data==match(fd,STAGED_SYNC))
            root=wb.final_path(parent)
            portable.rename_noreplace(os.path.join(root,STAGED_SYNC),os.path.join(root,FINAL_SYNC))
            check(match(fd,FINAL_SYNC)==data)
        finally: os.close(fd)
    check(missing(STAGED_SYNC))
    fd=_win_fd(wb.open_child(parent,FINAL_SYNC))
    try:
        expected=match(fd,FINAL_SYNC)
        os.lseek(fd,0,os.SEEK_SET)
        check(os.read(fd,65)==expected==match(fd,FINAL_SYNC) and missing(STAGED_SYNC))
    finally: os.close(fd)

def _win_write_members(root,handles,files,watch,expect=None):
    """Windows 写合并目录：root 为 HANDLE；建子目录走 create_bound(handle)，文件走 win_create_file。"""
    wb=_wb()
    data,dirs=template_files(files)
    tree={P('.'):root}
    treefd={P('.'):_win_fd(root)}
    originals={}
    for d in dirs:
        watch()
        fd=create_bound(tree[d.parent],handles,d.name)
        originals[d]=descriptor_id(fd)
        tree[d]=wb.to_handle(fd); treefd[d]=fd
    for k,b in data.items():
        watch(); rel=P(k)
        fd,_rec=win_create_file(tree[rel.parent],rel.name,b,expect)
        originals[rel]=descriptor_id(fd)
    for fd in reversed(list(treefd.values())): os.fsync(fd)
    return originals

def _win_verify_members(root,files,watch,originals=None):
    wb=_wb()
    data,dirs=template_files(files)
    with contextlib.ExitStack() as held:
        tree={P('.'):root}
        treefd={P('.'):_win_fd(root)}
        members={p:set() for p in [P('.'),*dirs]}
        for d in dirs:
            watch()
            parent=tree[d.parent]
            h=wb.open_child(parent,d.name)
            fd=_win_fd(h)
            held.callback(os.close,fd)
            same_dir(parent,d.name,fd)
            if originals is not None: check(descriptor_id(fd)==originals[d])
            tree[d]=h; treefd[d]=fd; members[d.parent].add(d.name)
        for k,b in data.items():
            watch()
            rel=P(k); parent=tree[rel.parent]; members[rel.parent].add(rel.name)
            h=wb.open_child(parent,rel.name); fd=_win_fd(h)
            with os.fdopen(fd,'rb') as f:
                st=os.fstat(fd)
                check(stat.S_ISREG(st.st_mode) and st.st_nlink==1 and stat.S_IMODE(st.st_mode)==0o600
                      and f.read(len(b)+1)==b)
                portable.owner_ok_fd(fd)
                check(descriptor_id(fd)[:2]==wb.identity_in(parent,rel.name)[:2])
                if originals is not None: check(descriptor_id(fd)==originals[rel])
        for d,h in tree.items():
            if d!=P('.'): same_dir(tree[d.parent],d.name,treefd[d])
            check(set(os.listdir(treefd[d]))==members[d])
        watch()

@contextlib.contextmanager
def _win_confirmed_tree(plan,files,skill_key,key):
    wb=_wb()
    receipt=work_path()
    row=read_work_row(receipt)
    scope=work_scope(plan,skill_key)
    space=P(scope['目标'])
    check(not pending_order(receipt) and row['阶段']=='待核' and
          key==row['原号']==file_key(scope,row['计划摘要']))
    with contextlib.ExitStack() as held:
        parenth=_win_open_parent(space.parent); parent=_win_fd(parenth)
        held.callback(os.close,parent)
        intent=_win_fd(wb.open_child(parenth,receipt.name))
        held.callback(os.close,intent)
        rooth=wb.open_child(parenth,space.name); root=_win_fd(rooth)
        held.callback(os.close,root)
        fixed=descriptor_id(intent)
        def watch():
            check(descriptor_id(parent)==entity(space.parent) and
                  descriptor_id(intent)==entity(receipt))
            same_dir(parenth,space.name,root)
        def final():
            watch()
            check(entity(space.parent)==scope['父实体'] and read_work_row(receipt)==row and
                  fixed==entity(receipt) and not pending_order(receipt))
            proof(space,receipt,row,work=space,held=root)
            created=seal(key,b'created',[scope,row,fixed,descriptor_id(root)])
            complete=seal(key,b'complete',[created,key,scope['清单']])
            _win_synced_receipt(parenth,complete,key)
            watch()
        final()
        _win_verify_members(rooth,files,watch)
        final()
        yield root
        final()

def _win_probe_device(parent):
    wb=_wb()
    with tempfile.TemporaryDirectory() as td:
        fd,_rec=wb.create_bound(str(P(td)),'probe')
        h=wb.to_handle(fd)
        try:
            out,_r2=wb.create_file_in(h,'intent',b'')
            try:
                root=wb.final_path(h)
                portable.rename_noreplace(os.path.join(root,'intent'),os.path.join(root,'order'))
                o2,_r3=wb.create_file_in(h,'other',b'')
                os.close(o2)
                try: portable.rename_noreplace(os.path.join(root,'other'),os.path.join(root,'order'))
                except FileExistsError: pass
                else: check(False,'排他改名未拒绝覆盖')
                check(descriptor_id(out)[:2]==wb.identity_in(h,'order')[:2])
                for phase,obj in ((b'probe',out),(b'probe-dir',fd)):
                    seal('probe',phase,['probe'],create=True)
                    try: seal('probe',phase,['probe'],create=True)
                    except SystemExit: pass
                    else: check(False)
                trial=seal('probe',b'complete',['probe'],create=True)
                _win_synced_receipt(h,trial,'probe',publish=lambda:None)
                os.fsync(fd); os.fsync(out)
            finally: os.close(out)
        finally: os.close(fd)

@contextlib.contextmanager
def _win_recheck_locked(prompt,original):
    wb=_wb()
    h=_win_open_parent(home); fd=_win_fd(h)
    try:
        portable.lock_fd(fd)
        data=inspect_plan(prompt)
        latest=data[0]
        st=os.fstat(fd)
        check([st.st_dev,st.st_ino,st.st_mode]==latest['目录身份'][0])
        check(latest==original and latest['操作'] and not latest['冲突'],'目标、制品或计划变化，禁止写入')
        yield data
    finally: os.close(fd)

def _win_proof(path,receipt,row,*,prepare=False,work=None,held=None):
    check(row['阶段']=='待核' and stat.S_IMODE(receipt.stat().st_mode)==0o600)
    pe=portable.entity(path)
    check(pe[3]==0o700 if len(pe)>3 else True)
    if held is not None:
        check(descriptor_id(held)[:2]==pe[:2],'证明对象身份不符')
    binding=[entity(p) for p in (home,receipt.parent,receipt,skill.parent.parent,skill.parent,path)]
    phase='first-install'
    payload={'摘要':digest([row,str(skill),binding]),'绑定':binding}
    if work is not None:
        phase='workbench-files'
        binding2=[*binding,entity(work.parent)]
        payload={'摘要':digest([row,str(work),binding2]),'绑定':binding2}
    if prepare:
        portable.proof_write(row['原号'],phase,payload)
    else:
        stored=portable.proof_read(row['原号'],phase)
        check(stored==payload,'提交证明文件与现场不符，未决，禁止重发')

def _win_apply_files(prompt,original,trust):
    import time
    receipt=work_receipt()
    space=P(original['目标'])
    key=original['工作台原号']
    row=dict(原号=key,版本=TARGET,阶段='待核',计划摘要=original['计划摘要'])
    ticket=Review()
    deadline=time.monotonic()+300
    check(authority(prompt)==trust and trust['sha256']==original['发行摘要'])
    check(file_review(json.dumps(original,ensure_ascii=False,indent=2),ticket,300) is ticket,'工作台未获独立确认，未提交')
    def revalidate(created=False):
        plan,files,_,complete,sr=inspect_plan(prompt,original['技能原号'])
        result=readback(plan,complete,sr,original['技能原号'],files=files)
        check(file_plan(plan,result,files,created)==original,'交接、隔离或目标变化，禁止写入')
        check(authority(prompt)==trust and time.monotonic()<deadline)
        return plan,files
    with contextlib.ExitStack() as handles:
        fd=portable.win_backend().to_fd(portable.bound_parent(home))
        handles.callback(os.close,fd)
        portable.lock_fd(fd)
        check(descriptor_id(fd)==entity(home))
        plan,files=revalidate()
        scope=work_scope(plan,original['技能原号'])
        parenth=portable.bound_parent(safe(space.parent)); parent=portable.win_backend().to_fd(parenth)
        handles.callback(os.close,parent)
        def owner():
            check(descriptor_id(parent)==original['父实体']==entity(space.parent))
            check(time.monotonic()<deadline and time.time()<trust['expires'])
        owner()
        if not portable.capabilities().get('bound_create'): return False
        try:
            _win_probe_device(parenth)
        except (OSError,AttributeError,NotImplementedError,sp.SubprocessError,SystemExit):
            return False
        revalidate()
        owner()
        check(vacant(receipt) and vacant(space) and not pending_order(receipt))
        ticket.consume()
        issued=register(receipt,row)
        intent=portable.win_backend().to_fd(portable.win_backend().open_child(parenth,receipt.name))
        handles.callback(os.close,intent)
        check(issued==os.fstat(intent))
        fixed=descriptor_id(intent)
        def registered():
            owner()
            check(read_work_row(receipt)==row and fixed==entity(receipt) and not pending_order(receipt))
        registered()
        root=create_bound(parenth,handles,space.name)
        rooth=portable.win_backend().to_handle(root)
        def watch():
            owner()
            check(descriptor_id(intent)==entity(receipt))
            same_dir(parenth,space.name,root)
        watch()
        proof(space,receipt,row,prepare=True,work=space,held=root)
        os.fsync(parent)
        created=seal(key,b'created',[scope,row,fixed,descriptor_id(root)],create=True)
        registered()
        originals=write_members(rooth,handles,files,watch,expect=None)
        revalidate(True)
        _win_verify_members(rooth,files,watch,originals)
        registered()
        proof(space,receipt,row,work=space,held=root)
        seal(key,b'created',[scope,row,fixed,descriptor_id(root)])
        os.fsync(root);os.fsync(parent)
        watch()
        binding=[created,key,scope['清单']]
        complete=seal(key,b'complete',binding,create=True)
        def ready():
            registered()
            watch()
            check(created==seal(key,b'created',[scope,row,fixed,descriptor_id(root)]))
            check(complete==seal(key,b'complete',binding))
        _win_synced_receipt(parenth,complete,key,publish=ready)
        registered()
        watch()
        return True

# ---- 缺口3：阶段二工作台直铺（hive.py apply-workbench <技能原号>）----
# 直铺布局：在已核父目录句柄下排他新建目标目录，经目录句柄写 templates/workbench-shell/ 逐件，
# 按名核对目标实体与模板成员完全一致后，排他写 ~/.dsbot-hive/proofs/<工作台原号>-workbench.json，
# 并把 ~/.dsbot-hive/orders/<目标版本>.json 的该登记置「已提交」作为提交点。
# 不在目标目录内写 制品.json / 归还.json（旧槽位空间仍走原流程）。

def wb_state():
    p=safe(P(os.environ.get('DSBOT_HIVE_STATE_FILE',home/'.dsbot-hive/state.json')))
    return (json.loads(read(p)) if exists(p) else {}),p

def wb_target(data=None):
    if data is None:data,_=wb_state()
    check(isinstance(data,dict),'状态记录异常')
    work=safe(P(data.get('workDir',home/'ai-team')))
    default=work/'workbench'
    dirs=[default,home/'ai-team/workbench',*map(P,data.get('extraWorkbenchDirs',[]))]
    if data.get('workbenchDir'):dirs.append(P(data['workbenchDir']))
    found={safe(p) for p in dirs if exists(p)}
    check(all(exists(p) for p in dirs[2:]),'既有登记待核，未新建')
    if len(found)>1:
        options=sorted(found)
        print('多个工作台，仅选择本轮核对目标',json.dumps(dict(enumerate(map(str,options),1)),ensure_ascii=False),flush=True)
        raw=sys.stdin.readline().strip()
        check(raw.isdecimal() and 1<=int(raw)<=len(options),'没有有效选择，保留原状')
        space=options[int(raw)-1]
    else:space=next(iter(found),default)
    check(space.is_relative_to(home) and space!=home and skill!=space and skill not in space.parents and space not in skill.parents)
    for key in ('vaultPath','privateVaultPath'):
        if data.get(key):
            vault=safe(P(data[key]))
            for p in (space,skill):check(not vault.is_relative_to(p) and not p.is_relative_to(vault),'知识库和目标目录重叠，未执行')
    return space

def wb_autostart_refs(space):
    s=str(space);hits=[]
    def scan(d,pat):
        try:names=sorted(d.glob(pat))
        except OSError:return
        for p in names:
            try:
                if p.is_file() and s in p.read_text(errors='ignore'):hits.append(str(p))
            except OSError:pass
    if sys.platform=='darwin':scan(home/'Library/LaunchAgents','*.plist')
    elif sys.platform=='win32':
        scan(home/'AppData/Roaming/Microsoft/Windows/Start Menu/Programs/Startup','*')
        try:
            r=sp.run(['schtasks','/Query','/FO','CSV','/NH'],capture_output=True,timeout=30)
            if s in (r.stdout or b'').decode(errors='ignore'):hits.append('schtasks')
        except Exception:pass
    else:
        scan(home/'.config/systemd/user','*.service')
        scan(home/'.config/autostart','*.desktop')
    return hits

def wb_state_refs(data,space):
    out=[]
    def walk(v):
        if isinstance(v,str):
            try:
                if v and (v.startswith('/') or (len(v)>1 and v[1]==':')) and P(v).resolve()==space:out.append(v)
            except (OSError,ValueError):pass
        elif isinstance(v,dict):
            for x in v.values():walk(x)
        elif isinstance(v,list):
            for x in v:walk(x)
    walk(data)
    return out

def wb_isolation(space,data=None):
    if data is None:data,_=wb_state()
    out=[]
    if not vacant(space):out.append('目标已存在')
    if wb_state_refs(data,space):out.append('状态记录有其他路径指向目标')
    if wb_autostart_refs(space):out.append('自启项引用目标')
    return out

def wb_skill_done(skill_key):
    """前置：该技能操作为「完成」，且合并目录校验通过。
    合并目录校验的来源：hive_upgrade.apply_upgrade 的 verify_merged 通过后才把该订单置「完成」，
    此处信任该订单状态 + 提交后实体一致（不另跑 verify_merged）。"""
    if hive_upgrade is not None:
        rows=hive_upgrade.load_orders()
        row=rows.get(skill_key)
        if row is not None:
            if row.get('类型')=='工作台':return False
            if row.get('子状态')!='完成':return False
            ent=row.get('提交后实体')
            return ent is None or portable.entity(skill)==ent
    receipt=safe(home/'.dsbot-hive/hive-order.json')
    if not exists(receipt):return False
    try:r=parse_order(read(receipt),json.loads(read(scripts.parent/'stable.json'))['version'])
    except (OSError,ValueError,SystemExit):return False
    if r['原号']!=skill_key or r['阶段']=='拒绝':return False
    try:proof(skill,receipt,r)
    except (OSError,ValueError,SystemExit,AttributeError):return False
    return True

def wb_files():
    stable=json.loads(read(scripts.parent/'stable.json'))
    inv=sha(read(skill/'scripts/upgrade-inventory.json'))
    sel=[h for h,row in stable['artifacts'].items() if row[4]==inv]
    check(len(sel)==1,'技能来源或组别待核')
    return hive_upgrade.load_new_release(scripts.parent,stable,stable['artifacts'][sel[0]][1])

def wb_plan(skill_key,files=None):
    if files is None:files=wb_files()
    data,_=wb_state()
    space=wb_target(data)
    template,dirs=template_files(files)
    check(template and 'references/18-install-v2-stages.md' in files)
    tmap={k:sha(v) for k,v in template.items()}
    acts=[['创建目录',str(space.parent),'0700（缺失时）'],['排他新建',str(space),'0700']]
    acts.extend(['目录',str(p),'0700'] for p in dirs)
    acts.extend(['新增',k,tmap[k],'0600'] for k in sorted(tmap))
    plan=dict(类型='工作台',技能原号=skill_key,目标=str(space),父目录=str(space.parent),
              模板件数=len(template),模板摘要=digest(tmap),操作=acts,
              说明='直铺 templates/workbench-shell/，不含 制品.json / 归还.json；不启动服务、不改自启。')
    plan['计划摘要']=digest(plan)
    return plan,files,template,dirs

def wb_new_order(ver,skill_key,plan_digest,entity_id,decisions_digest,target):
    hive_upgrade.ensure_orders()
    rows=hive_upgrade.load_orders()
    seq=max((r.get('序号',0) for r in rows.values()),default=0)+1
    oid=hive_upgrade.order_id(ver,'工作台',seq,plan_digest,entity_id)
    check(oid not in rows,'同号操作已存在，禁止重发')
    row=dict(原号=oid,版本=ver,类型='工作台',序号=seq,计划摘要=plan_digest,
             决定表摘要=decisions_digest,子状态='确认',实体身份=entity_id,技能原号=skill_key,目标=target)
    hive_upgrade.save_order(row)
    return oid,row

def wb_drop_order(ver,oid):
    """提交前失败回滚：把本次新建的工作台登记从 orders 文件删掉（不留未决）。"""
    path=hive_upgrade.ORDERS/(ver+'.json')
    cur=hive_upgrade.load_json(path)
    cur=[r for r in cur if r.get('原号')!=oid]
    data=json.dumps(cur,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()
    tmp=hive_upgrade._write_tmp(path.name,data)
    os.replace(hive_upgrade.ORDERS/tmp,path)
    portable.sync_dir(str(hive_upgrade.ORDERS))

def wb_rollback(space,st):
    """阶段2 提交前失败：回收本次新建的目标目录（先核对实体没删错）与新建的父目录并把登记撤掉，
    使用户目录快照与开始前一致。"""
    if st.get('rootent') is not None and exists(space) and not space.is_symlink():
        try:
            if portable.entity(space)==st['rootent']: shutil.rmtree(space)
        except (OSError,ValueError): pass
    if st.get('made_parent'):
        try: os.rmdir(space.parent)
        except OSError: pass
    if st.get('oid') is not None:
        try: wb_drop_order(st['ver'],st['oid'])
        except Exception: pass

def wb_registered(skill_key):
    if hive_upgrade is None:return None
    rows=hive_upgrade.load_orders()
    for r in rows.values():
        if r.get('类型')=='工作台' and r.get('技能原号')==skill_key:return r
    return None

def wb_apply(prompt,skill_key,trust,plan,files):
    if sys.platform=='win32':return _win_wb_apply(prompt,skill_key,trust,plan,files)
    import time
    deadline=time.monotonic()+300
    space=P(plan['目标'])
    ticket=Review()
    check(authority(prompt)==trust)
    check(file_review(json.dumps(plan,ensure_ascii=False,indent=2),ticket,300) is ticket,'工作台未获独立确认，未提交')
    def revalidate():
        p,f,_,_=wb_plan(skill_key)
        check(p['计划摘要']==plan['计划摘要'],'目标、隔离或计划变化，禁止写入')
        check(authority(prompt)==trust and time.monotonic()<deadline)
        return f
    st={'made_parent':False,'rootent':None,'oid':None,'ver':None,'committed':False}
    try:
        with contextlib.ExitStack() as handles:
            fd=os.open(home,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
            handles.callback(os.close,fd)
            portable.lock_fd(fd)
            check(os.path.samestat(os.fstat(fd),home.lstat()))
            files=revalidate()
            check(not wb_isolation(space),'隔离条件未过，禁止写入')
            check(vacant(space) and wb_registered(skill_key) is None,'已有工作台或登记，禁止重发')
            if not exists(space.parent):
                space.parent.mkdir(mode=0o700);portable.sync_dir(home);st['made_parent']=True
            parent=portable.bound_parent(safe(space.parent))
            handles.callback(os.close,parent)
            parentent=entity(space.parent)
            def owner():
                check(descriptor_id(parent)==parentent==entity(space.parent))
                check(time.monotonic()<deadline and time.time()<trust['expires'])
            owner()
            check(portable.capabilities().get('bound_create'),'同卷排他创建能力未核')
            ticket.consume()
            ver=json.loads(read(scripts.parent/'stable.json'))['version']
            oid,row=wb_new_order(ver,skill_key,plan['计划摘要'],parentent,plan['模板摘要'],str(space))
            st['oid']=oid;st['ver']=ver
            root=create_bound(parent,handles,space.name)
            st['rootent']=descriptor_id(root)
            check(os.listdir(root)==[],'目标目录非空，未提交')
            def watch():
                owner()
                same_dir(parent,space.name,root)
            watch()
            originals=write_members(root,handles,files,watch,expect=None)
            revalidate()
            verify_members(root,files,watch,originals)
            os.fsync(root);os.fsync(parent)
            watch()
            payload={'工作台原号':oid,'技能原号':skill_key,'目标':str(space),'计划摘要':plan['计划摘要'],
                     '模板摘要':plan['模板摘要'],'实体':portable.entity(space)}
            payload['摘要']=digest(payload)
            portable.proof_write(oid,'workbench',payload)
            row['子状态']='已提交';hive_upgrade.save_order(row);st['committed']=True
            row['子状态']='完成';hive_upgrade.save_order(row)
            return dict(状态='已提交',工作台原号=oid,技能原号=skill_key,目标=str(space),计划摘要=plan['计划摘要'])
    except BaseException:
        if not st['committed']: wb_rollback(space,st)
        raise

def _win_wb_apply(prompt,skill_key,trust,plan,files):
    import time
    deadline=time.monotonic()+300
    space=P(plan['目标'])
    ticket=Review()
    check(authority(prompt)==trust)
    check(file_review(json.dumps(plan,ensure_ascii=False,indent=2),ticket,300) is ticket,'工作台未获独立确认，未提交')
    def revalidate():
        p,f,_,_=wb_plan(skill_key)
        check(p['计划摘要']==plan['计划摘要'],'目标、隔离或计划变化，禁止写入')
        check(authority(prompt)==trust and time.monotonic()<deadline)
        return f
    st={'made_parent':False,'rootent':None,'oid':None,'ver':None,'committed':False}
    try:
        with contextlib.ExitStack() as handles:
            fd=portable.win_backend().to_fd(portable.bound_parent(home))
            handles.callback(os.close,fd)
            portable.lock_fd(fd)
            check(descriptor_id(fd)==entity(home))
            files=revalidate()
            check(not wb_isolation(space),'隔离条件未过，禁止写入')
            check(vacant(space) and wb_registered(skill_key) is None,'已有工作台或登记，禁止重发')
            if not exists(space.parent):
                space.parent.mkdir(mode=0o700);portable.sync_dir(home);st['made_parent']=True
            parenth=portable.bound_parent(safe(space.parent)); parent=portable.win_backend().to_fd(parenth)
            handles.callback(os.close,parent)
            parentent=entity(space.parent)
            def owner():
                check(descriptor_id(parent)==parentent==entity(space.parent))
                check(time.monotonic()<deadline and time.time()<trust['expires'])
            owner()
            check(portable.capabilities().get('bound_create'),'同卷排他创建能力未核')
            ticket.consume()
            ver=json.loads(read(scripts.parent/'stable.json'))['version']
            oid,row=wb_new_order(ver,skill_key,plan['计划摘要'],parentent,plan['模板摘要'],str(space))
            st['oid']=oid;st['ver']=ver
            root=create_bound(parenth,handles,space.name)
            st['rootent']=descriptor_id(root)
            rooth=portable.win_backend().to_handle(root)
            def watch():
                owner()
                same_dir(parenth,space.name,root)
            watch()
            originals=write_members(rooth,handles,files,watch,expect=None)
            revalidate()
            _win_verify_members(rooth,files,watch,originals)
            os.fsync(root);os.fsync(parent)
            watch()
            payload={'工作台原号':oid,'技能原号':skill_key,'目标':str(space),'计划摘要':plan['计划摘要'],
                     '模板摘要':plan['模板摘要'],'实体':portable.entity(space)}
            payload['摘要']=digest(payload)
            portable.proof_write(oid,'workbench',payload)
            row['子状态']='已提交';hive_upgrade.save_order(row);st['committed']=True
            row['子状态']='完成';hive_upgrade.save_order(row)
            return dict(状态='已提交',工作台原号=oid,技能原号=skill_key,目标=str(space),计划摘要=plan['计划摘要'])
    except BaseException:
        if not st['committed']: wb_rollback(space,st)
        raise

def workbench_dispatch(prompt,args,trust=None):
    if args[:1]!=['apply-workbench']:return False
    check(len(args)==2 and re.fullmatch('[0-9a-f]{64}',args[1]),'技能原号格式不符')
    skill_key=args[1]
    if trust is None:trust=authority(prompt)
    if hive_upgrade is None:check(False,'缺升级引擎，保留原状')
    check(wb_skill_done(skill_key),'该技能操作未完成或合并目录校验未通过，保留原状')
    row=wb_registered(skill_key)
    if row is not None:
        out=dict(状态='已提交' if row.get('子状态') in ('已提交','完成') else '在途无终局',
                 工作台原号=row.get('原号'),技能原号=skill_key,目标=row.get('目标'),子状态=row.get('子状态'))
        print(json.dumps(out,ensure_ascii=False));return True
    pending=hive_upgrade.scan_pending()
    if pending:
        print(json.dumps({'状态':'存在未决操作，只可查回','未决':pending},ensure_ascii=False));return True
    caps=portable.capabilities()
    if not all(caps.get(k) for k in ('rename_noreplace','swap','publish_file','bound_create')):
        print(json.dumps({'状态':'平台能力不齐，保留原状','能力':caps},ensure_ascii=False));return True
    data,_=wb_state()
    space=wb_target(data)
    if exists(space):
        if exists(space/'归还.json'):
            print(json.dumps({'状态':'旧槽位受管','处理':'走旧槽位原流程，不与新装直铺混用','目标':str(space),'写入':False},ensure_ascii=False));return True
        print(json.dumps({'状态':'未受管旧工作台','结论':'留旧','处理':'仅旧版只读预演与隔离副本核对，零写入','目标':str(space),'写入':False},ensure_ascii=False));return True
    blockers=wb_isolation(space,data)
    if blockers:
        print(json.dumps({'状态':'只读','结论':'隔离条件未过','原因':blockers,'目标':str(space),'写入':False},ensure_ascii=False));return True
    plan,files,template,dirs=wb_plan(skill_key)
    print(json.dumps(plan,ensure_ascii=False))
    out=wb_apply(prompt,skill_key,trust,plan,files)
    print(json.dumps(out,ensure_ascii=False));return True

def rollback_dispatch(prompt,args):
    if args[:1]!=['rollback']:return False
    check(len(args)==2 and re.fullmatch('[0-9a-f]{64}',args[1]),'回退原号格式不符')
    authority(prompt)
    if hive_upgrade is None:return False
    ch=_active_channel()
    row=hive_upgrade.load_orders(ch).get(args[1])
    check(row is not None and row.get('类型')=='升级' and row.get('子状态')=='完成','回退只接受已完成的升级原号')
    root=scripts.parent
    stable=json.loads(read(root/'stable.json'))
    node=next((P(d)/'node' for d in os.get_exec_path() if (P(d)/'node').is_file()),None)
    check(node is not None,'缺运行时 Node')
    _msha=_active_manifest(_local_version(),stable)[2]
    plan=hive_upgrade.plan_rollback(skill,root,stable,node,args[1],channel=ch,manifest=json.loads(read(scripts.parent/(_active_manifest(_local_version(),stable)[1]))) if ch=='preview' else None)
    if plan.get('冲突') or plan.get('硬冲突'):
        print(json.dumps({'状态':'冲突保留原状','冲突':plan['冲突']},ensure_ascii=False));return True
    details=json.dumps({'类型':'回退','原升级原号':args[1],'目标版本':plan['目标版本'],'决定项数':len(plan['决定表']),'计划摘要':plan['计划摘要']},ensure_ascii=False,indent=2)
    got=portable.review('无冲突',details,seconds=300)
    if got!='确认':
        print(json.dumps({'状态':'已取消，保留原状'},ensure_ascii=False));return True
    out=hive_upgrade.apply_rollback(skill,root,stable,node,True,args[1],channel=ch,manifest=(json.loads(read(scripts.parent/(_active_manifest(_local_version(),stable)[1]))) if ch=='preview' else None),manifest_sha=_msha)
    print(json.dumps(out,ensure_ascii=False));return True

def repair_dispatch(prompt,args):
    if args[:1]!=['repair']:return False
    check(args==['repair'] or args==['repair','apply'],'仅支持补漏预演或确认应用')
    if hive_upgrade is None:return False
    authority(prompt)
    root=scripts.parent
    stable=json.loads(read(root/'stable.json'))
    node=next((P(d)/'node' for d in os.get_exec_path() if (P(d)/'node').is_file()),None)
    check(node is not None,'缺运行时 Node')
    ch=_active_channel()
    _msha=_active_manifest(_local_version(),stable)[2]
    _manp=_active_manifest(_local_version(),stable)[1]
    _man=json.loads(read(scripts.parent/_manp)) if ch=='preview' else None
    plan=hive_upgrade.plan_repair(skill,root,stable,node,channel=ch,manifest=_man)
    if args==['repair']:
        print(json.dumps(plan,ensure_ascii=False));return True
    details=json.dumps(plan,ensure_ascii=False,indent=2)
    got=portable.review('无冲突',details,seconds=300)
    if got!='确认':
        print(json.dumps({'状态':'已取消，保留原状'},ensure_ascii=False));return True
    out=hive_upgrade.apply_repair(skill,root,stable,node,True,channel=ch,manifest=_man,manifest_sha=_msha)
    print(json.dumps(out,ensure_ascii=False));return True

def upgrade_dispatch(prompt,args,trust=None):
    """老用户升级分派：本机已有技能且版本在 upgrade_from 内时，走 hive_upgrade 引擎。
    按 args 分派：apply → 本人确认后 apply_upgrade 落盘；plan/readback → 只读。"""
    if hive_upgrade is None:return False
    pkg=skill/'package.json'
    if not (skill.exists() and pkg.is_file()):return False
    try:local=json.loads(read(pkg)).get('version')
    except Exception:return False
    if local is None:return False
    try:stable=json.loads(read(scripts.parent/'stable.json'))
    except Exception:return False
    want,mpath,msha,man=_active_manifest(local,stable)
    try: _pv=version(local)[3]
    except Exception: _pv=(1,)
    if _pv[0]==0 and channelmod is not None and channelmod.load(local).get('needsRecovery'):
        print(json.dumps({'状态':'预览通道选择缺失，需本人确认回退正式版','下一步':'channel leave --recover'},ensure_ascii=False)); return True
    if local==man.get('version'):
        # 同版：不进入旧首装/预演分支（那里会判「来源、身份或状态待核」）。
        # 有新引擎 orders 登记时：readback 走订单终态；plan/apply 只报已是目标版本、不写盘。
        orders=hive_upgrade.load_orders(want)
        if orders:
            if args[:1]==['readback']:
                print(json.dumps(hive_upgrade.readback(args[1] if len(args)==2 else None,channel=want),ensure_ascii=False));return True
            if args in (['plan'],['apply']):
                pending=[k for k,r in orders.items() if r.get('子状态') not in hive_upgrade.TERMINAL]
                if pending:
                    print(json.dumps({'状态':'存在未决操作，只可查回','未决':pending},ensure_ascii=False));return True
                print(json.dumps({'状态':'已是目标版本','版本':local,
                                  '提示':'无需升级；同版补漏用 hive.py repair，回退用 hive.py rollback <已完成升级原号>'},
                                 ensure_ascii=False));return True
        return False
    if local not in man.get('upgrade_from',[]):return False
    root=scripts.parent
    node=P(trust.get('nodePath','')) if trust and trust.get('nodePath') else None
    if node is None or not node.is_file():
        node=next((P(d)/'node' for d in os.get_exec_path() if (P(d)/'node').is_file()),None)
    if node is None:return False
    if args[:1]==['readback']:
        print(json.dumps(hive_upgrade.readback(args[1] if len(args)==2 else None,channel=want),ensure_ascii=False));return True
    plan=hive_upgrade.plan_upgrade(skill,root,stable,node,channel=want,manifest=man)
    if args==['apply']:
        if trust is None:return False
        conflict=bool(plan['冲突'] or plan['硬冲突'])
        details=json.dumps(hive_upgrade.plan_summary(plan),ensure_ascii=False,indent=2)
        if conflict:
            got=portable.review('有冲突',details,seconds=300)
            if got=='另存后升级':
                again=hive_upgrade.plan_upgrade(skill,root,stable,node,channel=want,manifest=man)
                check(again['计划摘要']==plan['计划摘要'],'计划已变化，禁止写入')
                out=hive_upgrade.apply_upgrade_conflict(skill,root,stable,node,True,channel=want,manifest=man,manifest_sha=msha)
                print(json.dumps(out,ensure_ascii=False));return True
            print(json.dumps({'状态':'冲突保留原状','冲突':plan['冲突']},ensure_ascii=False))
            return True
        got=portable.review('无冲突',details,seconds=300)
        if got!='确认':
            print(json.dumps({'状态':'已取消，保留原状'},ensure_ascii=False));return True
        again=hive_upgrade.plan_upgrade(skill,root,stable,node,channel=want,manifest=man)
        check(again['计划摘要']==plan['计划摘要'],'计划已变化，禁止写入')
        out=hive_upgrade.apply_upgrade(skill,root,stable,node,True,channel=want,manifest=man,manifest_sha=msha)
        print(json.dumps(out,ensure_ascii=False));return True
    print(json.dumps(hive_upgrade.plan_summary(plan),ensure_ascii=False));return True

def main(prompt):
    args=sys.argv[1:]
    check(not args or args==['plan'] or args==['apply'] or (args[0]=='readback' and len(args)<=2) or (args[0]=='apply-workbench' and len(args)==2) or (args[0]=='rollback' and len(args)==2) or args==['repair'] or args==['repair','apply'] or args==['channel','status'] or args==['channel','join'] or args==['channel','leave'] or args==['channel','leave','--recover'],'仅支持预演、受控执行、原号查回、工作台阶段二、回退、补漏或通道')
    if args[:1]==['channel']:return channel_dispatch(prompt,args)
    if args[:1]==['apply-workbench']:return workbench_dispatch(prompt,args)
    if args[:1]==['rollback']:return rollback_dispatch(prompt,args)
    if args[:1]==['repair']:return repair_dispatch(prompt,args)
    trust=authority(prompt) if args==['apply'] else None
    if upgrade_dispatch(prompt,args,trust):return
    if trust is not None:
        check(not work_trace() and not exists(home/'.dsbot-hive/hive-order.json'),
              '已有登记或非首装，只查原号，禁止重发')
    order=args[1] if len(args)==2 else None
    requested=order
    wr=work_path()
    prior=work_trace() or (exists(wr.parent) and any(p.name.startswith(pending_prefix(wr)) for p in wr.parent.iterdir()))
    if prior:
        check(exists(home/'.dsbot-hive/hive-order.json'),'工作台已有线索，技能登记待核，禁止重发')
        order=None  # 先单独核对技能，再按工作台证据裁决请求号。
    plan,files,_,complete,receipt=inspect_plan(prompt,order)
    if trust is not None:
        check(not exists(receipt) and not pending_order(receipt) and not prior and not plan['目标'].get('工作台原号'))
        bound_first(plan,trust)
    if pending_order(receipt):
        plan=readback(plan,complete,receipt,requested,files=files)
        print(json.dumps(plan,ensure_ascii=False))
        return
    first=not exists(receipt)
    if args==['apply'] and first and not plan['目标'].get('工作台原号'):
        order=apply_first(prompt,plan,trust)
        plan,files,_,complete,receipt=inspect_plan(prompt,order)
    if args[:1]==['readback'] or exists(receipt) or plan['目标'].get('工作台原号') or order:
        plan=readback(plan,complete,receipt,order,files=files)
    print(json.dumps(plan,ensure_ascii=False))

if __name__=='__main__':
    try:main(sys.stdin.readline().strip())
    except Exception:sys.exit('来源、目标或原登记不可核，保留原状，禁止重发')
