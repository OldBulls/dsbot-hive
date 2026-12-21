"""由可信助手提供当前目标和能力。登记仅供续查，不能授予权限。"""
import os,json,hashlib
from pathlib import Path as P
NAME='dsbot-hive'
def digest(b):return hashlib.sha256(b).hexdigest()
def holders_of(state):
    holders=state.get('holders',[])
    if (not isinstance(holders,list)
            or any(not isinstance(x,str) or not x or x!=x.strip() for x in holders)
            or len(set(holders))!=len(holders)):
        raise ValueError('共享持有人清单待核')
    return holders
def lookup(host,target):
    item,metadata=host.lookup(NAME)
    if not isinstance(metadata,dict) or 'holders' not in metadata:raise ValueError('持有人未知')
    holders=holders_of(metadata)
    return item,target['id'] in holders,holders

def handoff(api,receipt,files,host):
    target=host.target
    kind=target['kind']
    holders_of({'holders':[target['id']]})
    version=api.TARGET
    text=files['SKILL.md'].decode().strip()
    scope=[target,receipt.bound,receipt.artifacts,version,digest(text.encode())]
    if json.loads(files['versions.manifest.json'])['skillVersion']!=version:
        raise ValueError('版本登记不符')
    tag='dsbot-hive '+version+' '+digest(files['versions.manifest.json'])+' '+scope[-1]
    report={'文件存在':'已逐件核验 '+version,'目标类型':kind,'目标可发现':'待核','插件工具':'已列出' if 'list_capabilities' in host.tools else '待核','新版实际加载':'待核'}
    def finish(reason,seen=False):
        if seen:report['目标可发现']='已核验 '+version
        report['下一步']=reason
        if seen and host.loaded(scope):
            report['新版实际加载']='已由目标回读 '+version
            report['下一步']='仅核未完成项，登录与权限由本人处理'
        print(json.dumps(report,ensure_ascii=False))
    key=digest(json.dumps(target,sort_keys=True).encode())
    last=receipt.data.get('发现接续',{}).get(key,{})
    def record(step):
        state=dict(scope=scope,step=step)
        if step=='可发现':state['依据']='目标助手回读'
        memo={**receipt.data.get('发现接续',{}),key:state}
        if receipt.data.get('发现接续')!=memo:
            if json.loads(api.read(receipt.path))!=receipt.data or digest(api.read(receipt.path.parent/'归还.json'))!=receipt.bound[2]:
                raise ValueError('接续登记已变化')
            receipt.save(发现接续=memo)
    def allowed(action):
        return host.allowed(scope,action) and not host.stopped and not host.ambiguous
    if host.ambiguous or host.stopped:return finish('目标歧义或主动删停，保留原状')
    if kind=='本地':
        if not host.target.get('client')=='codex':return finish('当前客户端未适配')

        root=P(target['root'])
        directory=root/'.codex/skills'
        link=directory/NAME
        if not root.is_absolute() or directory.resolve()!=directory:
            return finish('目标发现路径异常，保留原状')
        if not os.path.lexists(link):
            if last.get('step')=='待链接':return finish('链接结果不明，先核原登记')
            if last.get('step') in ('已链接','可发现'):return finish('原入口消失，保留删停，待本人重审')
        if not directory.parent.is_dir():
            return finish('缺客户端主目录，需要单独授权初始化客户端，未创建目录')
        if not host.local_clear():return finish('可能存在其他来源或停用配置，待核，未写入')
        if not os.path.lexists(link):
            missing=[]
            if not directory.is_dir() and not allowed('建发现目录'):missing.append('建发现目录')
            if not allowed('补链接'):missing.append('补链接')
            if missing:return finish('缺本目标发现授权，需授权'+'、'.join(missing))
            flags=os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW
            parent=os.open(directory.parent,flags)
            try:
                st=os.fstat(parent)
                if st.st_uid!=os.getuid() or st.st_mode&0o022:return finish('客户端目录权限待核')
                if not os.path.lexists(directory):
                    if not allowed('建发现目录'):return finish('发现目录缺失，尚未授权创建')
                    os.mkdir('skills',0o700,dir_fd=parent)
                fd=os.open('skills',flags,dir_fd=parent)
            finally:os.close(parent)
            try:
                st=os.fstat(fd)
                if st.st_uid!=os.getuid() or st.st_mode&0o022:return finish('目录权限待核')
                if os.path.lexists(link):return finish('同名入口待核，保留原状')
                record('待链接')
                os.symlink(api.skill,NAME,dir_fd=fd)
            finally:os.close(fd)
            record('已链接')
        def matches():
            return (link.is_symlink() and P(os.path.abspath(directory/os.readlink(link)))==api.skill
                    and link.resolve()==api.skill and api.read(api.skill/'SKILL.md')==files['SKILL.md'])
        if not matches():return finish('目标另有旧版、个人副本或失效链接，不覆盖')
        report['目标链接']='已只读核对指向与正文'
        # 宿主须提供目标自身只读列举。副本不能代表目标。
        rows=host.list_target_readonly()
        if rows is None:return finish('目标列举未授权或不可用，实际加载待核')
        if len(rows)!=1 or rows[0].get('enabled') is not True:return finish('未发现、重复或停用，保留原状')
        if P(rows[0]['path']).resolve()!=api.skill/'SKILL.md' or not matches():
            return finish('实际来源不同或目标发生变化，保留现场')
    elif kind=='共享':
        if 'list_capabilities' not in host.tools:return finish('目标共享读取工具待核')
        if not callable(getattr(host,'lookup',None)):return finish('无法读取持有人，待挂载')
        try:item,attached,holders=lookup(host,target)
        except (ValueError,TypeError):return finish('持有人状态不明，待挂载')
        if item is None:
            if holders:return finish('同名共享有持有人，保留现场')
            if attached or last.get('step') in ('已保存','待挂载','可发现'):return finish('原共享项消失，保留删停')
            if last.get('step')=='待保存':return finish('原保存未决，仅查原登记')
            if not all(callable(getattr(host,k,None)) for k in ('create_only','attach_if_unchanged')):return finish('缺条件写入能力，待挂载')
            if not allowed('保存共享'):return finish('无共享保存授权')
            record('待保存')
            host.create_only(NAME,text,tag)
            item,attached,holders=lookup(host,target)
            if item is None:return finish('仅查原保存结果')
            record('已保存')
        if item.get('kind')!='skill' or item.get('description')!=tag or item.get('content')!=text:return finish('同名共享内容不同，保留原状')
        if not attached:
            if last.get('step')=='可发现':return finish('已解除挂载，保留删停')
            if last.get('step')=='待挂载':return finish('原挂载未决，仅查原登记')
            if not callable(getattr(host,'attach_if_unchanged',None)):return finish('缺条件写入能力，待挂载')
            if not allowed('挂载共享'):return finish('缺目标挂载授权')
            record('待挂载')
            before=set(holders)
            host.attach_if_unchanged(NAME,target['id'],item,holders)
            item,attached,holders=lookup(host,target)
            if set(holders)!=before|{target['id']}:return finish('持有人变化，先核原挂载结果')
            if not attached or not item or item.get('kind')!='skill' or item.get('description')!=tag or item.get('content')!=text:return finish('仅查原挂载结果')
    else:return finish('助手类型待核')
    record('可发现')
    finish('由目标新会话回读当前版本和内容，不重复建团队或恢复删停项',True)
