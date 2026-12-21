"""稳定版受管安装。助手按官方 GitHub 仓库的版本清单与校验信息自行核对，首次写入经本人确认。"""
import platform,re
import os,sys,hashlib,stat,json,subprocess as sp,io,tempfile,tarfile,zipfile,secrets,http.client,shutil,contextlib
from pathlib import Path as P
REQUIRED={'portable.py','unix_native.py','win_native.py','hive-check.mjs','hive-handoff.py','hive.sh'}
scripts=P(__file__).resolve().parent
home=P.home().resolve()
skill=home/'.agents/skills/dsbot-hive'
exists=os.path.lexists
def sha(b):return hashlib.sha256(b).hexdigest()
def check(ok,msg='来源、身份或状态待核，停止并保留现场'):
    if not ok:raise SystemExit(msg)
def safe(p):
    check(p.is_absolute() and p.resolve()==p and '..' not in p.parts)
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
    sp.run([node,scripts/'hive-check.mjs',root],check=True,stdout=sp.DEVNULL,env={'HOME':str(home),'PATH':'/usr/bin:/bin'})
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
    check(sys.platform=='darwin' and os.uname().machine=='arm64' and sys.version_info[:2]==(3,11),'系统或解释器不符，未安装')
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
            check(ctypes.CDLL(None).renamex_np(os.fsencode(stage),os.fsencode(skill),2)==0,'技能交换未完成，原件和备份保留')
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
def require(x):
    if not x:raise ValueError('无官方稳定版清单，保持原状')
def version(s):
    require(isinstance(s,str) and re.fullmatch(r'(?:0|[1-9][0-9]{0,8})(?:\.(?:0|[1-9][0-9]{0,8})){2}',s))
    return tuple(map(int,s.split('.')))
def verified(root,name,pin):
    p=root/name
    require(p.resolve(strict=True)==p and p.is_relative_to(root) and '..' not in p.parts)
    require(p.is_file() and p.stat().st_nlink==1)
    raw=read(p)
    require(hashlib.sha256(raw).hexdigest()==pin)
    return raw
def resolve(prompt,root,trust,local=None):
    require(re.findall(r'https?://[A-Za-z0-9./_-]+',prompt)==[OFFICIAL])
    require(root.resolve()==root and trust['source']==OFFICIAL)
    data=json.loads(verified(root,'stable.json',trust['sha256']))
    require(data['source']==OFFICIAL and data['channel']=='stable' and data['schema']==1)
    target=version(data['version'])
    require(target==version(trust['version']) and target>=version(trust['floor']))
    require([sys.platform,platform.machine(),list(sys.version_info[:2])]==data['requires'])
    path=data['entry']
    require(re.fullmatch(r'(?:[A-Za-z0-9_-]+/)+[A-Za-z0-9_-]+\.py',path))
    verified(root,path,data['sha256'])
    if local is None:decision='仅可体检'
    elif version(local)==target:decision='同版复检'
    elif version(local)>target or local not in data['upgrade_from']:decision='保留原状'
    else:decision='升级预演'
    return decision,None if decision=='保留原状' else root/path

NODE={'22.23.3':'68f4d07ca49e0500cc135c7e0a445093e228e42e126ac22306d045f0a8c2636b','26.13.0':'533bd644c5ae0e0ea3a80e433aad16b817447ccba1e1eea701875eac80cb75d4'}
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
            require(proof.get('运行时') in NODE)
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
        p=p.resolve()
        try:
            with p.open('rb') as f:digest=hashlib.file_digest(f,'sha256').hexdigest()
        except OSError:continue
        for v,h in NODE.items():
            if digest==h:known[v]=p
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

def inspect_local(prompt,order=None):
    global TARGET,LEGACY,CATALOG,TOOLS
    root=scripts.parent
    require(re.findall(r'https?://[A-Za-z0-9./_-]+',prompt)==[OFFICIAL])
    check(exists(root/'stable.json'),'官方稳定清单缺失，保持原状，不装旧版')
    raw=read(root/'stable.json')
    release=json.loads(raw)
    require(release['source']==OFFICIAL and release['schema']==1 and release['channel']=='stable')
    require(release['dispatch']=='local-inventory-v1' and set(release['tools'])==REQUIRED)
    require(release['entry']=='scripts/hive.py' and release['requires']==['darwin','arm64',[3,11]])
    require([sys.platform,platform.machine(),list(sys.version_info[:2])]==release['requires'])
    require(sys.flags.isolated and sys.dont_write_bytecode)
    verified(root,release['entry'],release['sha256'])
    TARGET,LEGACY=release['version'],release['legacy']
    CATALOG,TOOLS=release['artifacts'],release['tools']
    require(version(LEGACY)<version(TARGET) and json.loads(read(root/'package.json'))['version']==TARGET)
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
    check(stat.S_ISDIR(s.st_mode) and s.st_uid==os.getuid() and not s.st_mode&0o022,'目录身份或权限待核')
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
    # 只重验，不授予权限。受信执行者必须在锁内另行消费当次审批。
    import fcntl
    fd=os.open(home,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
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
            if files is not None:result['工作台预检']=workbench_inventory(plan,files,row)
    else:result['状态']='未决或现场变化，只查原号，禁止重发'
    return result

# 官方 GitHub 仓库的稳定版清单：由发布流程生成，助手读取后自行核对。
def official_release():
    root=scripts.parent
    check(exists(root/'stable.json'),'官方稳定版清单缺失，拒绝写入')
    raw=read(root/'stable.json')
    data=json.loads(raw)
    require(data['source']==OFFICIAL and data['schema']==1 and data['channel']=='stable')
    require(data['dispatch']=='local-inventory-v1' and set(data['tools'])==REQUIRED)
    require(data['entry']=='scripts/hive.py' and data['requires']==['darwin','arm64',[3,11]])
    require([sys.platform,platform.machine(),list(sys.version_info[:2])]==data['requires'])
    require(version(data['legacy'])<version(data['version']) and json.loads(read(root/'package.json'))['version']==data['version'])
    verified(root,data['entry'],data['sha256'])
    for name,pin in data['tools'].items():verified(root,'scripts/'+name,pin)
    public=next(h for h,row in data['artifacts'].items() if row[1]=='public')
    return dict(source=OFFICIAL,sha256=sha(raw),version=data['version'],floor=data['legacy'],expires=2**62,python=sha(P(sys.executable).resolve().read_bytes()),node=data['artifacts'][public][0],nodeSha256=NODE[data['artifacts'][public][0]])

def bound_first(plan,trust):
    t=plan['目标']
    check(t['发行摘要']==trust['sha256'] and t['版本']==trust['version'] and t['来源']==trust['source'] and t['制品'][0]==trust['node'])
    check(t['技能']==str(skill) and t['工作台']==str(home/'ai-team/workbench'))
    check('DSBOT_HIVE_STATE_FILE' not in os.environ and not exists(home/'.dsbot-hive/state.json'))

def authority(prompt):
    trust=official_release()
    _,entry=resolve(prompt,scripts.parent,trust)
    check(entry==scripts/'hive.py' and trust['python']==sha(P(sys.executable).resolve().read_bytes()))
    return trust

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

@contextlib.contextmanager
def review_observer(objc,cls,sel,send,watches,on_loss,on_confirm):
    # 通知只触发取消。只有指定按钮的动作能确认，在返回模态循环前仍可撤销。
    import ctypes as c
    ptr=c.c_void_p
    def method(fn,result,*types):
        fn.argtypes=list(types)
        fn.restype=result
        return fn
    alloc=method(objc.objc_allocateClassPair,ptr,ptr,c.c_char_p,c.c_size_t)
    add=method(objc.class_addMethod,c.c_bool,ptr,ptr,ptr,c.c_char_p)
    register_class=method(objc.objc_registerClassPair,None,ptr)
    dispose=method(objc.objc_disposeClassPair,None,ptr)
    callback=c.CFUNCTYPE(None,ptr,ptr,ptr)
    lost,accepted=sel('hiveCancel:'),sel('hiveConfirm:')
    @callback
    def event(_,selector,sender):
        try:
            if selector==accepted:on_confirm(sender)
            else:on_loss()
        except BaseException:on_loss()
    kind=alloc(cls('NSObject'),('HiveReview'+secrets.token_hex(12)).encode(),0)
    check(kind)
    owner=None
    centers=set()
    try:
        for action in (lost,accepted):check(add(kind,action,event,b'v@:@'))
        register_class(kind)
        owner=send(kind,'new')
        check(owner and watches)
        for center,name,source in watches:
            check(center and name)
            centers.add(center)
            send(center,'addObserver:selector:name:object:',ptr(owner),ptr(lost),ptr(name),ptr(source),result=None)
        yield owner,lost,accepted
    finally:
        if owner:
            for center in centers:send(center,'removeObserver:',ptr(owner),result=None)
            send(owner,'release',result=None)
        dispose(kind)

def native_review(details,ticket,seconds):
    # 仅在已确认的苹果芯片交互桌面中调用。取消为默认按钮，确认只在本调用栈返回。
    import ctypes as c,threading
    check(sys.platform=='darwin' and platform.machine()=='arm64' and threading.current_thread() is threading.main_thread())
    check(os.geteuid()==os.getuid()==os.stat('/dev/console').st_uid and os.getuid()!=0)
    kit=c.CDLL('/System/Library/Frameworks/AppKit.framework/AppKit')
    objc=c.CDLL('/usr/lib/libobjc.A.dylib')
    ptr=c.c_void_p
    def lookup(fn,name):
        fn.argtypes=[c.c_char_p];fn.restype=ptr
        result=fn(name.encode())
        check(result)
        return result
    def cls(name):return lookup(objc.objc_getClass,name)
    def sel(name):return lookup(objc.sel_registerName,name)
    def send(obj,name,*args,result=ptr):
        check(obj)
        call=c.CFUNCTYPE(result,ptr,ptr,*(type(x) for x in args))(('objc_msgSend',objc))
        return call(obj,sel(name),*args)
    def string(text):
        value=send(cls('NSString'),'stringWithUTF8String:',c.c_char_p(text.encode()))
        check(value)
        return ptr(value)
    def setval(obj,name,*args):send(obj,name,*args,result=None)
    class Rect(c.Structure):
        _fields_=[(k,c.c_double) for k in ('x','y','width','height')]
    pool=send(cls('NSAutoreleasePool'),'new')
    try:
        app=send(cls('NSApplication'),'sharedApplication')
        check(send(cls('NSScreen'),'mainScreen'))
        setval(app,'finishLaunching')
        alert=send(cls('NSAlert'),'new')
        setval(alert,'setMessageText:',string('是否仅为本次安装蜂群技能？'))
        setval(alert,'setInformativeText:',string('请滚动核对目标和逐件清单。取消或超时不登记、不安装。'))
        scroll=send(send(cls('NSScrollView'),'alloc'),'initWithFrame:',Rect(0,0,620,320))
        setval(scroll,'setHasVerticalScroller:',c.c_bool(True))
        view=send(send(cls('NSTextView'),'alloc'),'initWithFrame:',Rect(0,0,590,320))
        setval(view,'setEditable:',c.c_bool(False))
        setval(view,'setVerticallyResizable:',c.c_bool(True))
        setval(view,'setString:',string(details))
        check(send(send(view,'string'),'isEqualToString:',string(details),result=c.c_bool))
        setval(scroll,'setDocumentView:',ptr(view))
        setval(alert,'setAccessoryView:',ptr(scroll))
        cancel=send(alert,'addButtonWithTitle:',string('取消'))
        confirm=send(alert,'addButtonWithTitle:',string('仅确认本次安装'))
        check(cancel and confirm)
        setval(alert,'layout')
        window=send(alert,'window')
        center=send(cls('NSNotificationCenter'),'defaultCenter')
        workspace=send(send(cls('NSWorkspace'),'sharedWorkspace'),'notificationCenter')
        def symbol(name):
            value=ptr.in_dll(kit,name).value
            check(value)
            return value
        watches=[(center,symbol('NSWindowDidResignKeyNotification'),window),
                 (center,symbol('NSWindowWillCloseNotification'),window),
                 (center,symbol('NSApplicationWillResignActiveNotification'),app),
                 (workspace,symbol('NSWorkspaceSessionDidResignActiveNotification'),None),
                 (workspace,symbol('NSWorkspaceWillSleepNotification'),None),
                 (workspace,symbol('NSWorkspaceScreensDidSleepNotification'),None),
                 (send(cls('NSDistributedNotificationCenter'),'defaultCenter'),string('com.apple.screenIsLocked').value,None)]
        def lost():
            ticket.cancel()
            if send(app,'modalWindow')==window:setval(app,'abortModal')
        def clicked(sender):
            if (sender!=confirm or send(app,'modalWindow')!=window or
                not send(app,'isActive',result=c.c_bool) or not send(window,'isKeyWindow',result=c.c_bool)
                or os.stat('/dev/console').st_uid!=os.getuid()):
                lost()
                return
            ticket.confirm()
            setval(app,'stopModalWithCode:',c.c_long(1001))
        modes=send(cls('NSArray'),'arrayWithObject:',ptr(symbol('NSModalPanelRunLoopMode')))
        try:
            with review_observer(objc,cls,sel,send,watches,lost,clicked) as (owner,stop,accept):
                try:
                    for button,action in ((cancel,stop),(confirm,accept)):
                        setval(button,'setTarget:',ptr(owner))
                        setval(button,'setAction:',ptr(action))
                    setval(owner,'performSelector:withObject:afterDelay:inModes:',ptr(stop),ptr(),c.c_double(seconds),ptr(modes))
                    response=send(app,'runModalForWindow:',ptr(window),result=c.c_long)
                finally:
                    setval(cls('NSObject'),'cancelPreviousPerformRequestsWithTarget:',ptr(owner))
                    for button in (cancel,confirm):setval(button,'setTarget:',ptr())
        finally:
            # 正常收窗在退出监听后执行，提前失焦则无法恢复该次确认。
            setval(window,'orderOut:',ptr())
        if response==1001 and ticket.state=='本人确认':return ticket
    finally:setval(pool,'drain')

def entity(path):
    safe(path)
    st=path.lstat()
    check(st.st_uid==os.getuid() and not st.st_mode&0o022 and st.st_birthtime>0)
    return [st.st_dev,st.st_ino,st.st_birthtime,st.st_mode]

def sync_dir(path):
    fd=os.open(safe(path),os.O_RDONLY|os.O_NOFOLLOW|os.O_DIRECTORY)
    try:os.fsync(fd)
    finally:os.close(fd)

def proof(path,receipt,row,*,prepare=False,work=None,held=None):
    # 技能按排他改名核对，工作台另需创建及完整终态双证明。
    import ctypes as c
    check(row['阶段']=='待核' and stat.S_IMODE(receipt.stat().st_mode)==0o600)
    fd=os.dup(held) if held is not None else os.open(safe(path),os.O_RDONLY|os.O_NOFOLLOW|os.O_DIRECTORY)
    try:
        check(os.path.samestat(path.stat(),os.fstat(fd)) and stat.S_IMODE(path.stat().st_mode)==0o700)
        binding=[entity(p) for p in (home,receipt.parent,receipt,skill.parent.parent,skill.parent,path)]
        expected=digest([row,str(skill),binding]).encode()
        tag=b'org.dsbot.hive.first-install'
        if work is not None:
            tag=b'org.dsbot.hive.workbench-files'
            expected=digest([row,str(work),binding,entity(work.parent)]).encode()
        lib=c.CDLL(None)
        if prepare:
            check(lib.fsetxattr(fd,tag,expected,c.c_size_t(len(expected)),0,2)==0)
            os.fsync(fd)
        buf=c.create_string_buffer(64)
        lib.fgetxattr.restype=c.c_ssize_t
        check(lib.fgetxattr(fd,tag,buf,c.c_size_t(64),0,0)==64 and buf.raw==expected)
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
          s.st_uid==os.getuid() and s.st_nlink==1 and m[3]==pending_scope(receipt),
          '暂存线索无法绑定，禁止重发')
    return m[1],m[2]

def register(receipt,row):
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
            check(st.st_nlink==1 and stat.S_IMODE(st.st_mode)==0o600 and st.st_uid==os.getuid())
            check(entity(receipt.parent)==parent and os.path.samestat(st,tmp.lstat()))
            check(pending_order(receipt)==(row['原号'],row['计划摘要']))
            check(ctypes.CDLL(None).renameatx_np(fd,os.fsencode(name),fd,os.fsencode(receipt.name),4)==0,
                  '登记未排他发布，保留线索，禁止重发')
            os.fsync(fd)
            check(os.path.samestat(st,receipt.lstat()) and order_row(receipt,TARGET)==row)
            return st
        finally:os.close(out)
    finally:os.close(fd)

def publish(stage):
    import ctypes
    check(not exists(skill))
    check(ctypes.CDLL(None).renamex_np(os.fsencode(stage),os.fsencode(skill),4)==0)
    sync_dir(skill.parent)

def apply_first(prompt,plan,trust):
    import time,ctypes
    check(plan['操作'] and not plan['冲突'] and plan['目标']['制品'][1]=='public','仅允许无冲突首次预演，拒绝写入')
    check(all(hasattr(ctypes.CDLL(None),k) for k in ('renamex_np','renameatx_np','fsetxattr','fgetxattr')))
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

# 交接与本人审批默认不可用，不得从命令行、文件或环境注入。
def live_handoff(scope):
    return None

def file_review(details,ticket,seconds):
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
    before=path.lstat()
    check(stat.S_ISREG(before.st_mode) and before.st_nlink==1 and before.st_uid==os.getuid()
          and stat.S_IMODE(before.st_mode)==0o600)
    with os.fdopen(os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK),'rb') as f:
        check(os.path.samestat(before,os.fstat(f.fileno())))
        row=parse_order(f.read(),TARGET)
        check(os.path.samestat(before,path.lstat()))
        return row

def consumer_isolation(scope):
    # 仅可信受管端能证明本轮隔离，不能由参数、目录或阶段记录推断。
    return None

def managed_target(skill_key):
    return work_path().parent/('managed-'+skill_key)

def work_scope(plan,skill_key):
    t=plan['目标']
    space=managed_target(skill_key)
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
            check(ctypes.CDLL(None).renameatx_np(parent,STAGED_SYNC.encode(),parent,FINAL_SYNC.encode(),4)==0)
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
    isolation=consumer_isolation(digest(request))
    if not isinstance(isolation,str) or not re.fullmatch('[0-9a-f]{64}',isolation):return
    request['隔离摘要']=isolation
    binding=live_handoff(digest(request))
    if not isinstance(binding,str) or not re.fullmatch('[0-9a-f]{64}',binding):return
    request['实时交接摘要']=binding
    summary=digest(request)
    return dict(request,计划摘要=summary,工作台原号=file_key(scope,summary))

def seal(fd,phase,binding,*,create=False):
    import ctypes as c
    tag=b'org.dsbot.hive.files.'+phase
    value=digest(binding).encode()
    lib=c.CDLL(None)
    if create:
        check(lib.fsetxattr(fd,tag,value,c.c_size_t(len(value)),0,2)==0,'证明已占用或不可用，禁止重发')
        try:os.fsync(fd)
        except OSError:
            if phase==b'complete':
                lib.fsetxattr(fd,b'org.dsbot.hive.files.failed',b'1',c.c_size_t(1),0,2)
            raise
    if phase==b'complete':
        import errno
        test=c.CDLL(None,use_errno=True)
        test.fgetxattr.restype=c.c_ssize_t
        check(test.fgetxattr(fd,b'org.dsbot.hive.files.failed',None,c.c_size_t(0),0,0)==-1 and c.get_errno()==errno.ENOATTR)
    buf=c.create_string_buffer(64)
    lib.fgetxattr.restype=c.c_ssize_t
    check(lib.fgetxattr(fd,tag,buf,c.c_size_t(64),0,0)==64 and buf.raw==value)
    return value.decode()

def descriptor_id(fd):
    st=os.fstat(fd)
    check(st.st_uid==os.getuid() and st.st_birthtime>0)
    return [st.st_dev,st.st_ino,st.st_birthtime,st.st_mode]

def verify_members(root,files,watch,originals=None):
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
                check(stat.S_ISREG(st.st_mode) and st.st_nlink==1 and st.st_uid==os.getuid() and
                      stat.S_IMODE(st.st_mode)==0o600 and f.read(len(b)+1)==b)
                check(os.path.samestat(st,os.stat(rel.name,dir_fd=parent,follow_symlinks=False)))
                if originals is not None:check(descriptor_id(fd)==originals[rel])
        for d,fd in tree.items():
            if d!=P('.'):same_dir(tree[d.parent],d.name,fd)
            check(set(os.listdir(fd))==members[d])
        watch()

@contextlib.contextmanager
def confirmed_tree(plan,files,skill_key,key):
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
            created=seal(intent,b'created',[scope,row,fixed,descriptor_id(root)])
            complete=seal(intent,b'complete',[created,key,scope['清单']])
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

@contextlib.contextmanager
def directory_creator(files):
    # 复用发行包的原生创建器。创建时原子附带随机拒绝项，验证后持有原描述符直至交接。
    src=files['scripts/release/first-dir.c']
    check(sha(src)=='9fdae74e41ecdd403236c795a1eb7dbe617d719e17f6fa245c723c0981c6af0e')
    # 固定源码只替换原有 build-UUID 输入协议。创建时随机拒绝项与句柄交接保持原样。
    start=src.index(b'    char name[43]')
    end=src.index(b'    uuid_generate_random(nonce);')
    src=src[:start]+b'''    char name[256]={0};
    REQUIRE(fgets(name,sizeof(name),stdin));
    char *line=strchr(name,10);
    REQUIRE(line && line!=name);
    *line=0;
    REQUIRE(!strchr(name,'/') && strcmp(name,".") && strcmp(name,".."));
    uuid_t nonce;
'''+src[end:]
    check(sys.platform=='darwin' and os.listdir in os.supports_fd and
          all(f in os.supports_dir_fd for f in (os.open,os.stat)) and hasattr(os,'fchdir'),
          '缺少目录句柄能力，禁止写入')
    with tempfile.TemporaryDirectory() as td:
        exe=P(td).resolve()/'create'
        sp.run(['/usr/bin/cc','-Wall','-Werror','-x','c','-','-o',exe],input=src,
               env={'PATH':'/usr/bin:/bin','TMPDIR':td},check=True)
        yield exe

def same_dir(parent,name,fd):
    st=os.fstat(fd)
    check(stat.S_ISDIR(st.st_mode) and st.st_uid==os.getuid() and stat.S_IMODE(st.st_mode)==0o700 and
          os.path.samestat(st,os.stat(name,dir_fd=parent,follow_symlinks=False)),
          '受管目录实体变化，保留现场，禁止重发')

def create_bound(parent,exe,handles,name):
    check(re.fullmatch('[A-Za-z0-9._-]{1,240}',name) and name not in ('.','..'))
    # 单线程入口。子进程继承已核父句柄所指的目录，不按外部路径重新解析。
    saved=os.open('.',os.O_DIRECTORY)
    try:
        os.fchdir(parent)
        child=sp.Popen([exe],stdin=sp.PIPE,stdout=sp.PIPE,env={})
    finally:
        try:os.fchdir(saved)
        finally:os.close(saved)
    with child:
        child.stdin.write(name.encode()+b'\n');child.stdin.flush()
        stamp=child.stdout.readline(128)
        check(re.fullmatch(rb'[0-9]+/[0-9]+/[0-9]+\n',stamp),'创建实体未获证明，保留现场')
        dev,ino,birth=map(int,stamp.split(b'/'))
        fd=os.open(name,os.O_DIRECTORY|os.O_NOFOLLOW,dir_fd=parent)
        handles.callback(os.close,fd)
        st=os.fstat(fd)
        check(child.poll() is None and (dev,ino)==(st.st_dev,st.st_ino) and birth>0 and
              abs(st.st_birthtime-birth/1e9)<0.000001 and not os.listdir(fd),
              '受管创建实体不符，保留现场，禁止重发')
        same_dir(parent,name,fd)
        child.stdin.close()
        check(child.wait()==0)
    same_dir(parent,name,fd)
    return fd

def write_members(root,exe,handles,files,watch):
    data,dirs=template_files(files)
    tree={P('.'):root}
    originals={}
    for d in dirs:
        watch()
        tree[d]=create_bound(tree[d.parent],exe,handles,d.name)
        originals[d]=descriptor_id(tree[d])
    for k,b in data.items():
        watch()
        rel=P(k)
        fd=os.open(rel.name,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600,dir_fd=tree[rel.parent])
        with os.fdopen(fd,'wb') as f:
            check(f.write(b)==len(b))
            f.flush();os.fsync(fd)
            originals[rel]=descriptor_id(fd)
    for fd in reversed(list(tree.values())):os.fsync(fd)
    return originals

def probe_device(exe,parent):
    # 仅在编译私有临时目录内验证同卷能力，不写目标父目录。
    import ctypes
    with contextlib.ExitStack() as stack:
        base=os.open(exe.parent,os.O_DIRECTORY|os.O_NOFOLLOW)
        stack.callback(os.close,base)
        check(os.fstat(base).st_dev==os.fstat(parent).st_dev)
        fd=create_bound(base,exe,stack,'probe')
        out=os.open('intent',os.O_RDWR|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600,dir_fd=fd)
        stack.callback(os.close,out)
        os.fsync(out)
        rename=ctypes.CDLL(None).renameatx_np
        check(rename(fd,b'intent',fd,b'order',4)==0)
        other=os.open('other',os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600,dir_fd=fd)
        os.close(other)
        check(rename(fd,b'other',fd,b'order',4)!=0)
        check(os.path.samestat(os.fstat(out),os.stat('order',dir_fd=fd)))
        for obj in (out,fd):
            seal(obj,b'probe',['probe'],create=True)
            try:seal(obj,b'probe',['probe'],create=True)
            except SystemExit:pass
            else:check(False)
        trial=seal(out,b'complete',['probe'],create=True)
        synced_receipt(fd,trial,'probe',publish=lambda:None)
        os.fsync(fd);os.fsync(base)

def apply_files(prompt,original,trust):
    import fcntl,time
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
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        check(os.path.samestat(os.fstat(fd),home.lstat()))
        plan,files=revalidate()
        scope=work_scope(plan,original['技能原号'])
        parent=os.open(safe(space.parent),os.O_DIRECTORY|os.O_NOFOLLOW)
        handles.callback(os.close,parent)
        def owner():
            check(descriptor_id(parent)==original['父实体']==entity(space.parent))
            check(time.monotonic()<deadline and time.time()<trust['expires'])
        owner()
        try:
            exe=handles.enter_context(directory_creator(files))
            probe_device(exe,parent)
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
        root=create_bound(parent,exe,handles,space.name)
        def watch():
            owner()
            check(os.path.samestat(os.fstat(intent),receipt.lstat()))
            same_dir(parent,space.name,root)
        watch()
        proof(space,receipt,row,prepare=True,work=space,held=root)
        os.fsync(parent)
        created=seal(intent,b'created',[scope,row,fixed,descriptor_id(root)],create=True)
        registered()
        originals=write_members(root,exe,handles,files,watch)
        revalidate(True)
        verify_members(root,files,watch,originals)
        registered()
        proof(space,receipt,row,work=space,held=root)
        seal(intent,b'created',[scope,row,fixed,descriptor_id(root)])
        os.fsync(root);os.fsync(parent)
        watch()
        binding=[created,key,scope['清单']]
        complete=seal(intent,b'complete',binding,create=True)
        def ready():
            registered()
            watch()
            check(created==seal(intent,b'created',[scope,row,fixed,descriptor_id(root)]))
            check(complete==seal(intent,b'complete',binding))
        synced_receipt(parent,complete,key,publish=ready)
        registered()
        watch()
        return True

def main(prompt):
    args=sys.argv[1:]
    check(not args or args==['plan'] or args==['apply'] or (args[0]=='readback' and len(args)<=2),'仅支持预演、受控执行或原号查回')
    trust=authority(prompt) if args==['apply'] else None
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
        result=readback(plan,complete,receipt,order,files=files)
        if prior:
            if '工作台预检' in result:check(file_readback(plan,result,files,requested))
            else:check(requested in (None,result.get('原号')),'技能证据不足，工作台待核，禁止重发')
        elif trust is None and not first and args[:1]!=['readback'] and '工作台预检' in result:
            proposal=file_plan(plan,result,files)
            if proposal:
                result.pop('工作台预检')
                result['工作台独立预演']=proposal
                if trust is not None:
                    if not apply_files(prompt,proposal,trust):
                        result.pop('工作台独立预演')
                        result['工作台预检']=dict(首缺项='原生或同卷能力未核验',操作=[],启用='未核验',可用性='未核验')
                        print(json.dumps(result,ensure_ascii=False))
                        return
                    plan,files,_,complete,receipt=inspect_plan(prompt,order)
                    result=readback(plan,complete,receipt,order,files=files)
                    check(file_readback(plan,result,files,proposal['工作台原号']))
        plan=result
    print(json.dumps(plan,ensure_ascii=False))

if __name__=='__main__':
    try:main(sys.stdin.readline().strip())
    except Exception:sys.exit('来源、目标或原登记不可核，保留原状，禁止重发')
