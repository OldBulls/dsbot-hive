"""受控私有父目录与跨平台原语。平台能力与发行准入分离；凭据和身份一律以程序判定为准。"""
import os,sys,stat,uuid,json,hashlib,re,shutil,subprocess as sp,tempfile,platform,time,threading,errno
from pathlib import Path as P
from contextlib import contextmanager

def require(ok,msg='身份、权限或路径不符'):
    if not ok: raise ValueError(msg)

def backend(name):
    if name=='win32':
        import win_native as native
    elif name in ('linux','darwin'):
        import unix_native as native
    else:
        raise RuntimeError('未支持的平台')
    return native

native=backend(sys.platform)

def _path(p):
    return p if isinstance(p,P) else P(p)

def canonical(p):
    p=_path(p)
    require(p.is_absolute() and p.parent!=p and '..' not in p.parts)
    for part in reversed(p.parents):
        native.check_component(part)
    if os.path.lexists(p): native.check_component(p)
    require(p.parent.resolve(strict=True)==p.parent)
    return p

def _obj(obj):
    if isinstance(obj,int): return obj
    return os.fspath(_path(obj))

def owner_ok_new(obj):
    try:
        return native.owner_ok_new(_obj(obj))
    except ValueError:
        raise
    except OSError as e:
        raise ValueError('实体或私有权限不符') from e

def owner_ok_existing(obj):
    try:
        return native.owner_ok_existing(_obj(obj))
    except ValueError:
        raise
    except OSError as e:
        raise ValueError('已有对象属主或权限不符') from e

def owner_ok(obj):
    """通用属主检查：按已有对象口径（当前用户属主，组和其他人不可写）。"""
    return owner_ok_existing(obj)


def _win_handle(p):
    return native.handle(str(p))

def private_ok_existing(p):
    p=_path(p)
    if sys.platform=='win32':
        with _win_handle(p) as h: native.private_ok_existing(h)
        return True
    return owner_ok_existing(p)

def private_dir_ok(p):
    p=_path(p)
    if sys.platform=='win32':
        with _win_handle(p) as h: native.private_dir_ok(h)
        return True
    s=p.lstat(); require(stat.S_ISDIR(s.st_mode),'目录不符')
    return owner_ok_new(p)

def ensure_private_dir(p):
    """受管目录：POSIX 0700；win32 逐段 native.mkdir(private(True)) / private_dir_ok / harden_dir。"""
    p=_path(p)
    if sys.platform=='win32':
        base=P.home()/'.dsbot-hive'
        try: rel=p.relative_to(base); chain=[base]
        except ValueError: chain=[]
        acc=chain[0] if chain else p
        if chain:
            for part in rel.parts: acc=acc/part; chain.append(acc)
        else: chain=[p]
        for d in chain:
            if not os.path.lexists(d):
                native.mkdir(str(d))
            else:
                try: private_dir_ok(d)
                except Exception: native.harden_dir(str(d)); private_dir_ok(d)
        return p
    if not os.path.lexists(p):
        p.mkdir(mode=0o700,parents=True,exist_ok=True)
    try: os.chmod(p,0o700)
    except OSError: pass
    owner_ok_new(p)
    return p

def harden_private(p):
    p=_path(p)
    if sys.platform=='win32':
        if p.is_dir(): native.harden_dir(str(p))
        else: native.harden_file(str(p))
        return True
    os.chmod(p,0o700 if p.is_dir() else 0o600)
    return True

def ident(p):
    p=_path(p)
    require(p.is_absolute() and '..' not in p.parts)
    require(os.path.lexists(p) and not p.is_symlink(),'实体身份待核')
    owner_ok_existing(p)
    return native.identity(p)

def entity(p):
    """实体身份：设备/卷、节点/文件索引、可得创建时间，附权限位。"""
    p=_path(p)
    owner_ok_existing(p)
    s=p.lstat()
    return [*native.identity(p),stat.S_IMODE(s.st_mode)]

def create(p):
    p=canonical(p)
    if os.path.lexists(p): raise FileExistsError(str(p))
    return native.mkdir(p)

def sync_dir(path):
    p=_path(path)
    if isinstance(path,int):
        os.fsync(path)
        return
    if sys.platform=='win32':
        if hasattr(native,'sync_dir'): native.sync_dir(p)
        return
    fd=os.open(os.fspath(p),os.O_RDONLY|os.O_NOFOLLOW|os.O_DIRECTORY)
    try:os.fsync(fd)
    finally:os.close(fd)

def rename_noreplace(src,dst,*,src_dir_fd=None,dst_dir_fd=None):
    """排他改名：目标已存在时 FileExistsError，不替换。"""
    return native.rename_noreplace(src,dst,src_dir_fd=src_dir_fd,dst_dir_fd=dst_dir_fd)

def swap(src,dst):
    return native.swap(src,dst)

def _dir_sync_target(path,dir_fd):
    if dir_fd is not None:
        try:os.fsync(dir_fd)
        except OSError:pass
    else:
        try:sync_dir(_path(path).parent)
        except OSError:pass

def publish_file(tmp,final,*,dir_fd=None):
    """发布已写入并同步的私有临时件到最终名。
    优先 rename_noreplace（全程单链接）；仅老 Linux 内核回退 link+unlink+目录同步。"""
    tmp_name=os.fspath(tmp); final_name=os.fspath(final)
    unsupported=(errno.ENOSYS,errno.EINVAL,getattr(errno,'EOPNOTSUPP',95),getattr(errno,'ENOTSUP',95))
    try:
        native.rename_noreplace(tmp_name,final_name,src_dir_fd=dir_fd,dst_dir_fd=dir_fd)
    except FileExistsError as e:
        raise SystemExit('登记未排他发布，保留线索，禁止重发') from e
    except OSError as e:
        if not (sys.platform.startswith('linux') and e.errno in unsupported):
            raise
        kw={'src_dir_fd':dir_fd,'dst_dir_fd':dir_fd} if dir_fd is not None else {}
        try:
            os.link(tmp_name,final_name,follow_symlinks=False,**kw)
        except FileExistsError as ee:
            raise SystemExit('登记未排他发布，保留线索，禁止重发') from ee
        try:
            os.unlink(tmp_name,dir_fd=dir_fd)
        finally:
            _dir_sync_target(final_name,dir_fd)
    else:
        _dir_sync_target(final_name,dir_fd)
    return True

def _temp_name(name):
    return name.startswith('.') or name.endswith(('.pending','.prepared','.tmp'))

def cleanup_temp_links(directory,final_names=None):
    """清理老 Linux link+unlink 回退中断后留下的同 (st_dev,st_ino) 临时件。
    只删除同目录内、与某个最终件同实体且当前用户拥有的普通残留链接，不触碰最终件。"""
    if sys.platform=='win32': return []
    d=_path(directory)
    if not d.is_dir() or d.is_symlink(): return []
    owner_ok_existing(d)
    uid=os.getuid()
    dfd=os.open(d,os.O_RDONLY|getattr(os,'O_DIRECTORY',0)|getattr(os,'O_NOFOLLOW',0))
    try:
        if not os.path.samestat(os.fstat(dfd),d.lstat()): return []
        entries=[]
        for e in os.scandir(d):
            try:st=e.stat(follow_symlinks=False)
            except FileNotFoundError:continue
            if stat.S_ISREG(st.st_mode) and st.st_uid==uid: entries.append((e.name,st))
        if final_names is None:
            finals=[name for name,st in entries if not _temp_name(name)]
        else:
            wanted={os.path.basename(os.fspath(n)) for n in final_names}
            finals=[name for name,st in entries if name in wanted and not _temp_name(name)]
        removed=[]
        for final in finals:
            fst=next(st for name,st in entries if name==final)
            if fst.st_nlink<2: continue
            changed=False
            for name,st in entries:
                if name==final: continue
                if st.st_dev==fst.st_dev and st.st_ino==fst.st_ino:
                    now=os.stat(name,dir_fd=dfd,follow_symlinks=False)
                    if stat.S_ISREG(now.st_mode) and now.st_uid==uid and now.st_dev==fst.st_dev and now.st_ino==fst.st_ino:
                        try:os.unlink(name,dir_fd=dfd)
                        except FileNotFoundError:continue
                        removed.append(name);changed=True
            if changed:os.fsync(dfd)
        return removed
    finally:
        os.close(dfd)

def cleanup_residue(final,*,dir_fd=None):
    """按最终件清理同目录同实体残留临时件；供锁内启动扫描与 resolve 调用。"""
    if sys.platform=='win32': return []
    p=_path(final)
    if dir_fd is not None:
        import os as _os
        name=p.name
        st=_os.stat(name,dir_fd=dir_fd,follow_symlinks=False)
        if not stat.S_ISREG(st.st_mode) or st.st_nlink<2: return []
        dfd=os.dup(dir_fd)
        try:
            d=_path('.')
            removed=[]
            uid=os.getuid()
            for e in os.scandir(dfd):
                if e.name==name: continue
                try:es=e.stat(follow_symlinks=False)
                except FileNotFoundError:continue
                if stat.S_ISREG(es.st_mode) and es.st_uid==uid and es.st_dev==st.st_dev and es.st_ino==st.st_ino:
                    os.unlink(e.name,dir_fd=dfd);removed.append(e.name)
            if removed:os.fsync(dfd)
            return removed
        finally:os.close(dfd)
    return cleanup_temp_links(p.parent,[p.name])

def lock_home():
    """全局互斥：~/.dsbot-hive/.lock 的独占非阻塞文件锁。"""
    @contextmanager
    def _lock():
        base=P.home()/'.dsbot-hive'
        if not os.path.lexists(base):
            try:os.mkdir(base,0o700)
            except FileExistsError:pass
            try:os.chmod(base,0o700)
            except OSError:pass
            sync_dir(base.parent)
        require(base.is_dir() and not base.is_symlink(),'锁目录待核')
        owner_ok_existing(base)
        lp=base/'.lock'
        if sys.platform=='win32':
            # 2.14.0：win32 用私有 DACL 的 create_lock_file（CREATE_NEW→EEXIST 开既有并 checked_existing）；
            # 跳过 POSIX st_mode 位检查（Windows st_mode=0o666 恒触发）。
            fd,_created=native.create_lock_file(str(lp))
            try:
                native.lock_fd(fd)
                sync_dir(base)
                yield fd
            finally:os.close(fd)
            return
        flags=os.O_RDWR|os.O_CREAT|getattr(os,'O_NOFOLLOW',0)|getattr(os,'O_CLOEXEC',0)
        fd=os.open(lp,flags,0o600)
        try:
            try:
                if hasattr(os,'fchmod'):os.fchmod(fd,0o600)
            except OSError:pass
            s=os.fstat(fd)
            require(stat.S_ISREG(s.st_mode) and s.st_nlink==1 and not (stat.S_IMODE(s.st_mode)&0o077),'锁文件权限待核')
            owner_ok_new(lp)
            native.lock_fd(fd)
            sync_dir(base)
            yield fd
        finally:os.close(fd)
    return _lock()

def child_env(node):
    """子进程最小环境：POSIX 固定 HOME/PATH/LANG；Windows 仅保留系统必需变量。"""
    node_dir=str(_path(node).resolve().parent)
    if sys.platform=='win32':
        sysroot=os.environ.get('SYSTEMROOT') or os.environ.get('WINDIR') or r'C:\Windows'
        windir=os.environ.get('WINDIR') or sysroot
        home=str(P.home())
        env={'SYSTEMROOT':sysroot,'WINDIR':windir,
             'USERPROFILE':os.environ.get('USERPROFILE') or home,
             'HOMEDRIVE':os.environ.get('HOMEDRIVE') or (home[:2] if len(home)>1 and home[1]==':' else 'C:'),
             'HOMEPATH':os.environ.get('HOMEPATH') or home[2:],
             'TEMP':os.environ.get('TEMP') or tempfile.gettempdir(),
             'TMP':os.environ.get('TMP') or tempfile.gettempdir(),
             'PATHEXT':os.environ.get('PATHEXT') or '.COM;.EXE;.BAT;.CMD',
             'COMSPEC':os.environ.get('COMSPEC') or (sysroot+r'\System32\cmd.exe'),
             'PATH':node_dir+';'+sysroot+r'\System32'}
        return env
    return {'HOME':str(P.home()),'PATH':node_dir+':/usr/bin:/bin','LANG':'C.UTF-8'}

def _vtuple(text):
    m=re.fullmatch(r'v?(\d+)\.(\d+)\.(\d+)',text.strip())
    if not m: raise ValueError('版本格式待核')
    return tuple(map(int,m.groups()))

def node_ok(path,minimum='22.19.0'):
    """运行时 Node 核验：真实路径为普通可执行文件、属主可信、组和其他人不可写，
    用最小环境运行 node -p process.version 且版本不低于 minimum。返回版本字符串。"""
    p=_path(path)
    require(p.is_absolute(),'运行时应为绝对路径')
    require(not p.is_symlink(),'运行时路径为链接，拒绝')
    try:real=p.resolve(strict=True)
    except OSError:raise ValueError('运行时不可读')
    st=real.stat()
    require(stat.S_ISREG(st.st_mode) and os.access(real,os.X_OK),'运行时不是可执行普通文件')
    if sys.platform=='win32':
        native.node_owner_ok(real)
    else:
        require(st.st_uid in (os.getuid(),0),'运行时属主不符')
        require(not (stat.S_IMODE(st.st_mode)&0o022),'运行时可被其他用户改写')
    req=(minimum if isinstance(minimum,tuple) else _vtuple(minimum))
    try:
        r=sp.run([os.fspath(real),'-p','process.version'],env=child_env(real),cwd=str(P.home()) if not sys.platform=='win32' else None,
                 stdin=sp.DEVNULL,stdout=sp.PIPE,stderr=sp.PIPE,timeout=15)
    except (OSError,sp.SubprocessError) as e:
        raise ValueError('运行时代替核验失败') from e
    require(r.returncode==0,'运行时核验失败')
    v=r.stdout.decode('ascii','replace').strip()
    require(_vtuple(v)>=req,'运行时版本过低')
    return v

def capabilities(probe_dir=None):
    """能力探测：排他改名、原子交换、排他发布文件。不依赖 xattr。"""
    caps={'rename_noreplace':False,'swap':False,'publish_file':False}
    parent=os.fspath(_path(probe_dir)) if probe_dir is not None else None
    with tempfile.TemporaryDirectory(prefix='.hive-cap-',dir=parent) as td:
        d=_path(td)
        def touch(name):
            p=d/name
            fd=os.open(p,os.O_WRONLY|os.O_CREAT|os.O_EXCL|getattr(os,'O_NOFOLLOW',0),0o600)
            try:os.write(fd,name.encode())
            finally:os.close(fd)
            return p
        try:
            a=touch('a');b=d/'b'
            native.rename_noreplace(a,b)
            c=touch('c')
            try:native.rename_noreplace(b,c)
            except FileExistsError:pass
            except OSError:
                if sys.platform=='win32':
                    if not c.exists(): raise
                else:raise
            else:raise ValueError('排他改名未拒绝覆盖')
            caps['rename_noreplace']=True
        except Exception:
            caps['rename_noreplace']=False
        try:
            x=touch('x');y=touch('y')
            native.swap(x,y)
            caps['swap']=(x.read_bytes()==b'y' and y.read_bytes()==b'x')
        except Exception:
            caps['swap']=False
        try:
            tmp=d/'pub.tmp';fin=d/'pub.final'
            fd=os.open(tmp,os.O_WRONLY|os.O_CREAT|os.O_EXCL|getattr(os,'O_NOFOLLOW',0),0o600)
            try:
                os.write(fd,b'ok');os.fsync(fd)
            finally:os.close(fd)
            publish_file(tmp,fin)
            caps['publish_file']=fin.exists() and not tmp.exists() and fin.read_bytes()==b'ok'
        except Exception:
            caps['publish_file']=False
        try:
            if sys.platform=='win32':
                bfd,brec=native.create_bound(str(d),'bc')
            else:
                bdfd=os.open(d,os.O_RDONLY|os.O_DIRECTORY|getattr(os,'O_NOFOLLOW',0))
                try: bfd,brec=native.create_bound(bdfd,'bc')
                finally: os.close(bdfd)
            try: caps['bound_create']=(isinstance(brec,list) and brec[3]==0o700)
            finally: os.close(bfd)
        except Exception:
            caps['bound_create']=False
    return caps

def proof_dir():
    base=P.home()/'.dsbot-hive'
    if sys.platform=='win32':
        ensure_private_dir(base); ensure_private_dir(base/'proofs')
        return base/'proofs'
    if not os.path.lexists(base):
        os.mkdir(base,0o700)
        try:os.chmod(base,0o700)
        except OSError:pass
        sync_dir(base.parent)
    owner_ok_existing(base)
    d=base/'proofs'
    if not os.path.lexists(d):
        os.mkdir(d,0o700)
        try:os.chmod(d,0o700)
        except OSError:pass
        sync_dir(base)
    owner_ok_new(d)
    return d

def _proof_name(order,phase):
    order=order.decode() if isinstance(order,bytes) else str(order)
    phase=phase.decode() if isinstance(phase,bytes) else str(phase)
    require(re.fullmatch(r'[0-9a-f]{64}|probe',order),'证明原号不符')
    require(re.fullmatch(r'[a-z][a-z0-9-]{0,40}',phase),'证明阶段不符')
    return order+'-'+phase+'.json'

def proof_write(order,phase,payload):
    """证明文件排他新建并同步：~/.dsbot-hive/proofs/<原号>-<阶段>.json。"""
    d=proof_dir()
    name=_proof_name(order,phase)
    path=d/name
    data=json.dumps(payload,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()
    if sys.platform=='win32':
        try: fd=native.write_exclusive(str(path),data)
        except OSError as e:
            if getattr(e,'winerror',None) in (80,183): raise ValueError('证明已占用或不可用，禁止重发')
            raise
        try:
            os.fsync(fd); owner_ok_new(fd)
        finally: os.close(fd)
        sync_dir(d); return path
    try:
        fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|getattr(os,'O_NOFOLLOW',0),0o600)
    except FileExistsError:
        raise ValueError('证明已占用或不可用，禁止重发')
    try:
        try:
            if hasattr(os,'fchmod'):os.fchmod(fd,0o600)
        except OSError:pass
        owner_ok_new(fd)
        cursor=0
        while cursor<len(data):
            n=os.write(fd,data[cursor:cursor+128])
            require(n>0)
            cursor+=n
        os.fsync(fd)
        owner_ok_new(fd)
    except BaseException:
        try:os.close(fd)
        finally:pass
        raise
    else:os.close(fd)
    sync_dir(d)
    return path

def proof_read(order,phase):
    name=_proof_name(order,phase)
    path=proof_dir()/name
    require(path.is_file() and not path.is_symlink(),'证明缺失或身份不符')
    owner_ok_new(path)
    raw=path.read_bytes()
    require(len(raw)<=65536,'证明异常')
    return json.loads(raw)

def platform_id():
    mach=platform.machine().lower()
    if sys.platform=='win32':
        if mach in ('amd64','x86_64'): return 'win32-amd64'
        return 'win32-'+mach
    if sys.platform=='darwin':
        if mach in ('arm64','aarch64'): return 'darwin-arm64'
        if mach in ('x86_64','amd64'): return 'darwin-x86_64'
        return 'darwin-'+mach
    if sys.platform.startswith('linux'):
        if mach in ('x86_64','amd64'): return 'linux-x86_64'
        if mach in ('aarch64','arm64'): return 'linux-aarch64'
        return 'linux-'+mach
    return sys.platform+'-'+mach

# ---- 三端统一确认窗协议 ----
REVIEW_KINDS={
    '无冲突':{'cancel':'取消','confirm':'确认','result':'确认','confirm_code':1001,'ticket':'技能'},
    '有冲突':{'cancel':'取消（保留原状）','confirm':'另存冲突个人版后升级','result':'另存后升级','confirm_code':1002,'ticket':'技能'},
    '工作台':{'cancel':'取消','confirm':'确认安装工作台','result':'确认','confirm_code':1001,'ticket':'工作台'},
    '加入预览版':{'cancel':'取消','confirm':'加入预览版','result':'确认','confirm_code':1001,'ticket':'通道'},
    '退出预览版':{'cancel':'取消','confirm':'退出预览版','result':'确认','confirm_code':1001,'ticket':'通道'},
}
_REVIEW_BACKEND=None

def set_review_backend(fn=None):
    """替身注入（仅测试/桩测用）；传 None 恢复真实后端。"""
    global _REVIEW_BACKEND
    _REVIEW_BACKEND=fn

def review_spec(kind):
    require(kind in REVIEW_KINDS,'未知确认窗类型')
    s=REVIEW_KINDS[kind]
    return dict(s,kind=kind,cancel_code=1000)

def review_body(kind,text,options=()):
    spec=review_spec(kind)
    meta=options if isinstance(options,dict) else {}
    status=str(meta.get('平台验收状态') or meta.get('验收') or '尚未在该平台做真机验收')
    lines=str(text).splitlines()
    if not lines or not lines[0].startswith('平台验收状态：'):
        lines.insert(0,'平台验收状态：'+status)
    summary=meta.get('计划摘要') or meta.get('摘要')
    if summary and not any(x.startswith('计划摘要：') for x in lines):
        lines.append('计划摘要：'+str(summary))
    return '\n'.join(lines)

def linux_review_command(spec,seconds=300):
    return ['zenity','--text-info','--checkbox=我已逐件核对',f'--timeout={int(seconds)}',
            f'--ok-label={spec["confirm"]}',f'--cancel-label={spec["cancel"]}']

def linux_review_interpret(spec,returncode,stdout):
    """仅退出码 0 且标准输出为空才确认；其余一律取消。"""
    if returncode==0 and stdout in (b'', ''): return 'CONFIRM'
    return None

def _darwin_review(body,spec,seconds):
    import ctypes as c
    require(threading.current_thread() is threading.main_thread(),'非主线程不弹窗')
    require(sys.platform=='darwin' and platform.machine().lower() in ('arm64','x86_64'),'架构不符')
    require(os.geteuid()==os.getuid()==os.stat('/dev/console').st_uid and os.getuid()!=0,'无图形会话')
    kit=c.CDLL('/System/Library/Frameworks/AppKit.framework/AppKit')
    objc=c.CDLL('/usr/lib/libobjc.A.dylib')
    ptr=c.c_void_p
    def lookup(fn,name):
        fn.argtypes=[c.c_char_p];fn.restype=ptr
        value=fn(name.encode())
        require(value,'符号缺失')
        return value
    def cls(name):return lookup(objc.objc_getClass,name)
    def sel(name):return lookup(objc.sel_registerName,name)
    def send(obj,name,*args,result=ptr):
        require(obj)
        call=c.CFUNCTYPE(result,ptr,ptr,*(type(x) for x in args))(('objc_msgSend',objc))
        return call(obj,sel(name),*args)
    def string(text):
        value=send(cls('NSString'),'stringWithUTF8String:',c.c_char_p(text.encode()))
        require(value)
        return ptr(value)
    def setval(obj,name,*args):send(obj,name,*args,result=None)
    class Rect(c.Structure):
        _fields_=[(k,c.c_double) for k in ('x','y','width','height')]
    pool=send(cls('NSAutoreleasePool'),'new')
    try:
        app=send(cls('NSApplication'),'sharedApplication')
        require(send(cls('NSScreen'),'mainScreen'),'无屏幕')
        setval(app,'finishLaunching')
        alert=send(cls('NSAlert'),'new')
        setval(alert,'setMessageText:',string('是否仅执行本次经核对的变更？'))
        setval(alert,'setInformativeText:',string('请滚动核对目标和逐件清单。取消或超时不登记、不写入。'))
        scroll=send(send(cls('NSScrollView'),'alloc'),'initWithFrame:',Rect(0,0,620,320))
        setval(scroll,'setHasVerticalScroller:',c.c_bool(True))
        view=send(send(cls('NSTextView'),'alloc'),'initWithFrame:',Rect(0,0,590,320))
        setval(view,'setEditable:',c.c_bool(False))
        setval(view,'setVerticallyResizable:',c.c_bool(True))
        setval(view,'setString:',string(body))
        require(send(send(view,'string'),'isEqualToString:',string(body),result=c.c_bool),'文本不符')
        setval(scroll,'setDocumentView:',ptr(view))
        setval(alert,'setAccessoryView:',ptr(scroll))
        cancel=send(alert,'addButtonWithTitle:',string(spec['cancel']))
        confirm=send(alert,'addButtonWithTitle:',string(spec['confirm']))
        require(cancel and confirm,'按钮缺失')
        setval(alert,'layout')
        window=send(alert,'window')
        center=send(cls('NSNotificationCenter'),'defaultCenter')
        workspace=send(send(cls('NSWorkspace'),'sharedWorkspace'),'notificationCenter')
        def symbol(name):
            value=ptr.in_dll(kit,name).value
            require(value,'通知缺失')
            return value
        # 失焦不取消；仅关闭、会话失活、休眠、屏息、锁屏与超时取消。
        watches=[(center,symbol('NSWindowWillCloseNotification'),window),
                 (workspace,symbol('NSWorkspaceSessionDidResignActiveNotification'),None),
                 (workspace,symbol('NSWorkspaceWillSleepNotification'),None),
                 (workspace,symbol('NSWorkspaceScreensDidSleepNotification'),None),
                 (send(cls('NSDistributedNotificationCenter'),'defaultCenter'),string('com.apple.screenIsLocked').value,None)]
        state={'lost':False,'confirmed':False}
        def lost():
            state['lost']=True
            if send(app,'modalWindow')==window:setval(app,'abortModal')
        def clicked(sender):
            if (state['lost'] or sender!=confirm or send(app,'modalWindow')!=window or
                not send(app,'isActive',result=c.c_bool) or not send(window,'isKeyWindow',result=c.c_bool)
                or os.stat('/dev/console').st_uid!=os.getuid()):
                lost();return
            state['confirmed']=True
            setval(app,'stopModalWithCode:',c.c_long(spec['confirm_code']))
        modes=send(cls('NSArray'),'arrayWithObject:',ptr(symbol('NSModalPanelRunLoopMode')))
        # 观察者类：按钮与通知只转交本调用栈，取消为默认按钮，失焦不触发。
        alloc=c.CFUNCTYPE(ptr,ptr,c.c_char_p,c.c_size_t)(('objc_allocateClassPair',objc))
        add=c.CFUNCTYPE(c.c_bool,ptr,ptr,ptr,c.c_char_p)(('class_addMethod',objc))
        register_class=c.CFUNCTYPE(None,ptr)(('objc_registerClassPair',objc))
        dispose=c.CFUNCTYPE(None,ptr)(('objc_disposeClassPair',objc))
        callback=c.CFUNCTYPE(None,ptr,ptr,ptr)
        lost_sel,accepted=sel('hiveCancel:'),sel('hiveConfirm:')
        @callback
        def event(_,selector,sender):
            try:
                if selector==accepted:clicked(sender)
                else:lost()
            except BaseException:lost()
        kind=alloc(cls('NSObject'),('HiveReview'+uuid.uuid4().hex).encode(),0)
        require(kind,'观察者类失败')
        owner=None;centers=set()
        response=None
        try:
            for action in (lost_sel,accepted):
                require(add(kind,action,event,b'v@:@'),'方法缺失')
            register_class(kind)
            owner=send(kind,'new')
            require(owner,'观察者失败')
            for center,name,source in watches:
                centers.add(center)
                send(center,'addObserver:selector:name:object:',ptr(owner),ptr(lost_sel),ptr(name),ptr(source),result=None)
            def setv(obj,name,*args):send(obj,name,*args,result=None)
            for button,action in ((cancel,lost_sel),(confirm,accepted)):
                setv(button,'setTarget:',ptr(owner))
                setv(button,'setAction:',ptr(action))
            # 超时只取消；失焦不取消。
            send(owner,'performSelector:withObject:afterDelay:inModes:',ptr(lost_sel),ptr(),c.c_double(seconds),ptr(modes),result=None)
            try:
                response=send(app,'runModalForWindow:',ptr(window),result=c.c_long)
            finally:
                send(cls('NSObject'),'cancelPreviousPerformRequestsWithTarget:',ptr(owner),result=None)
                for button in (cancel,confirm):setv(button,'setTarget:',ptr())
        finally:
            if owner:
                for center in centers:send(center,'removeObserver:',ptr(owner),result=None)
                send(owner,'release',result=None)
            dispose(kind)
            setval(window,'orderOut:',ptr())
        if response==spec['confirm_code'] and state['confirmed'] and not state['lost'] and os.stat('/dev/console').st_uid==os.getuid():
            return 'CONFIRM'
        return None
    finally:
        try:setval(pool,'drain')
        except Exception:pass

def _win_dialog_template(spec,body,edit_id=101):
    import struct
    def u16(s): return s.encode('utf-16-le')+b'\x00\x00'
    def pad4(b): return b+b'\x00'*(-len(b)%4)
    WS_POPUP=0x80000000;WS_CAPTION=0x00C00000;WS_SYSMENU=0x00080000;DS_MODALFRAME=0x00000080
    WS_CHILD=0x40000000;WS_VISIBLE=0x10000000;WS_VSCROLL=0x00200000;WS_BORDER=0x00800000
    ES_MULTILINE=0x0004;ES_AUTOVSCROLL=0x0040;ES_READONLY=0x0800
    BS_DEFPUSHBUTTON=0x00000001;BS_PUSHBUTTON=0x00000000;WS_TABSTOP=0x00010000;WS_GROUP=0x00020000
    WS_EX_CLIENTEDGE=0x00000200
    IDCANCEL=2
    # DLGTEMPLATE: style, exstyle, cdit, x, y, cx, cy；menu=0, class=0, title。
    out=bytearray(struct.pack('<IIHhhhh',WS_POPUP|WS_CAPTION|WS_SYSMENU|DS_MODALFRAME,0,3,0,0,360,250))
    out+=b'\x00\x00\x00\x00'+u16('请核对本次变更')
    def item(style,exstyle,x,y,cx,cy,ident,cls_atom,text):
        nonlocal out
        while len(out)%4: out+=b'\x00'
        out+=struct.pack('<IIhhhhH',style,exstyle,x,y,cx,cy,ident)
        out+=struct.pack('<HH',0xFFFF,cls_atom)+u16(text)+struct.pack('<H',0)
    # 只读多行编辑框，带纵向滚动条；不使用任何 TOPMOST 扩展样式。
    item(WS_CHILD|WS_VISIBLE|WS_BORDER|WS_VSCROLL|ES_MULTILINE|ES_AUTOVSCROLL|ES_READONLY,
         WS_EX_CLIENTEDGE,10,10,340,190,edit_id,0x0081,body)
    # 严格两按钮：默认按钮为取消（IDCANCEL）；冲突场景右键为专用确认 ID，不提供普通确认。
    item(WS_CHILD|WS_VISIBLE|WS_TABSTOP|BS_DEFPUSHBUTTON,0,90,210,90,16,IDCANCEL,0x0080,spec['cancel'])
    item(WS_CHILD|WS_VISIBLE|WS_TABSTOP|BS_PUSHBUTTON,0,190,210,160,16,spec['confirm_code'],0x0080,spec['confirm'])
    while len(out)%4: out+=b'\x00'
    return bytes(out)

def _windows_desktop_ok():
    import ctypes as c
    from ctypes import wintypes as w
    k=c.WinDLL('kernel32',use_last_error=True)
    u=c.WinDLL('user32',use_last_error=True)
    sid=w.DWORD()
    if not k.ProcessIdToSessionId(k.GetCurrentProcessId(),c.byref(sid)) or sid.value==0: return False,None
    u.OpenInputDesktop.argtypes=[w.DWORD,w.BOOL,w.DWORD];u.OpenInputDesktop.restype=w.HANDLE
    u.GetUserObjectInformationW.argtypes=[w.HANDLE,c.c_int,c.c_void_p,w.DWORD,c.POINTER(w.DWORD)]
    u.GetUserObjectInformationW.restype=w.BOOL
    u.CloseDesktop.argtypes=[w.HANDLE]
    h=u.OpenInputDesktop(0,False,0x0001)
    if not h: return False,None
    try:
        buf=c.create_unicode_buffer(256);need=w.DWORD()
        if not u.GetUserObjectInformationW(h,2,buf,256*2,c.byref(need)): return False,None
        return buf.value=='Default',h
    finally:
        pass

def _win_review(body,spec,seconds):
    import ctypes as c
    from ctypes import wintypes as w
    ok,desktop_h=_windows_desktop_ok()
    if not ok:
        if desktop_h:
            c.WinDLL('user32').CloseDesktop(desktop_h)
        return None
    c.WinDLL('user32').CloseDesktop(desktop_h)
    user32=c.WinDLL('user32',use_last_error=True)
    kernel=c.WinDLL('kernel32',use_last_error=True)
    wts=c.WinDLL('wtsapi32',use_last_error=True)
    LRESULT=c.c_ssize_t
    DLGPROC=c.WINFUNCTYPE(LRESULT,w.HWND,w.UINT,w.WPARAM,w.LPARAM)
    user32.DialogBoxIndirectParamW.argtypes=[w.HINSTANCE,c.c_void_p,w.HWND,DLGPROC,w.LPARAM]
    user32.DialogBoxIndirectParamW.restype=LRESULT
    user32.GetDlgItem.argtypes=[w.HWND,c.c_int];user32.GetDlgItem.restype=w.HWND
    user32.SetDlgItemTextW.argtypes=[w.HWND,c.c_int,w.LPCWSTR];user32.SetDlgItemTextW.restype=w.BOOL
    user32.SetTimer.argtypes=[w.HWND,c.c_size_t,w.UINT,DLGPROC];user32.SetTimer.restype=c.c_size_t
    user32.KillTimer.argtypes=[w.HWND,c.c_size_t];user32.KillTimer.restype=w.BOOL
    user32.EndDialog.argtypes=[w.HWND,c.c_int];user32.EndDialog.restype=w.BOOL
    user32.GetDlgCtrlID.argtypes=[w.HWND];user32.GetDlgCtrlID.restype=c.c_int
    wts.WTSRegisterSessionNotification.argtypes=[w.HWND,w.DWORD];wts.WTSRegisterSessionNotification.restype=w.BOOL
    wts.WTSUnRegisterSessionNotification.argtypes=[w.HWND];wts.WTSUnRegisterSessionNotification.restype=w.BOOL
    WM_INITDIALOG=0x0110;WM_COMMAND=0x0111;WM_TIMER=0x0113;WM_CLOSE=0x0010;WM_DESTROY=0x0002
    WM_WTSSESSION_CHANGE=0x02B1;WTS_CONSOLE_DISCONNECT=0x2;WTS_REMOTE_DISCONNECT=0x4
    WTS_SESSION_LOGOFF=0x6;WTS_SESSION_LOCK=0x7;WTS_SESSION_TERMINATE=0x9
    IDCANCEL=2;IDC_EDIT=101
    cancel_events={WTS_CONSOLE_DISCONNECT,WTS_REMOTE_DISCONNECT,WTS_SESSION_LOGOFF,WTS_SESSION_LOCK,WTS_SESSION_TERMINATE}
    state={'done':False}
    @DLGPROC
    def proc(hdlg,msg,wp,lp):
        try:
            if msg==WM_INITDIALOG:
                user32.SetDlgItemTextW(hdlg,IDC_EDIT,body)
                user32.SetTimer(hdlg,1,max(1,int(seconds))*1000,None)
                wts.WTSRegisterSessionNotification(hdlg,0)
                return 1
            if msg==WM_COMMAND:
                nid=wp & 0xFFFF
                code=(wp>>16)&0xFFFF
                if nid==IDCANCEL:
                    user32.EndDialog(hdlg,IDCANCEL);return 1
                if nid==spec['confirm_code'] and code==0:
                    # 严格白名单：唯一确认按钮 ID；失焦不取消，也不因 WM_ACTIVATE 改变。
                    user32.EndDialog(hdlg,spec['confirm_code']);return 1
                return 0
            if msg==WM_TIMER:
                if wp==1: user32.EndDialog(hdlg,IDCANCEL)
                return 1
            if msg==WM_WTSSESSION_CHANGE:
                if wp in cancel_events: user32.EndDialog(hdlg,IDCANCEL)
                return 1
            if msg==WM_CLOSE:
                user32.EndDialog(hdlg,IDCANCEL);return 1
            if msg==WM_DESTROY:
                user32.KillTimer(hdlg,1)
                wts.WTSUnRegisterSessionNotification(hdlg)
                return 1
            # 忽略 WM_ACTIVATE / WM_SETFOCUS 等失焦相关消息，不取消。
            return 0
        except BaseException:
            try:user32.EndDialog(hdlg,IDCANCEL)
            except Exception:pass
            return 0
    template=_win_dialog_template(spec,body)
    buf=c.create_string_buffer(template)
    hinst=kernel.GetModuleHandleW(None)
    response=user32.DialogBoxIndirectParamW(hinst,buf,None,proc,0)
    if response==spec['confirm_code']: return 'CONFIRM'
    return None

def _linux_review(body,spec,seconds):
    if not (os.environ.get('DISPLAY') or os.environ.get('WAYLAND_DISPLAY')):
        print(body);print('需安装 zenity 或在桌面会话中运行');return None
    zenity=shutil.which('zenity')
    if not zenity:
        print(body);print('需安装 zenity 或在桌面会话中运行');return None
    cmd=linux_review_command(spec,seconds)
    r=sp.run([zenity,*cmd[1:]],input=body.encode(),stdout=sp.PIPE,stderr=sp.PIPE,timeout=int(seconds)+30)
    return linux_review_interpret(spec,r.returncode,r.stdout)

def _native_review(kind,body,spec,seconds):
    if sys.platform=='darwin': return _darwin_review(body,spec,seconds)
    if sys.platform=='win32': return _win_review(body,spec,seconds)
    if sys.platform.startswith('linux'): return _linux_review(body,spec,seconds)
    return None

def normalize_review(kind,raw):
    """白名单归一：只有对应场景唯一确认动作才返回确认结果，其余全部取消。"""
    if raw is None or raw is False: return '取消'
    if raw=='CONFIRM': return REVIEW_KINDS[kind]['result']
    if raw==REVIEW_KINDS[kind]['confirm']: return REVIEW_KINDS[kind]['result']
    # 跨场景返回码不通用：有冲突场景不接受普通「确认」；其他场景不接受另存后升级。
    if raw in ('确认','另存后升级'): return '取消'
    return '取消'

def review(kind,text,options=(),seconds=300):
    """三端统一确认窗。返回 '确认' / '另存后升级' 或 '取消'。任何异常一律按取消。"""
    try:
        if kind not in REVIEW_KINDS: return '取消'
        spec=review_spec(kind)
        body=review_body(kind,text,options)
        secs=max(1,int(seconds))
        raw=_REVIEW_BACKEND(kind,body,spec,secs) if _REVIEW_BACKEND is not None else _native_review(kind,body,spec,secs)
        return normalize_review(kind,raw)
    except Exception:
        return '取消'

# ---- 兼容旧受管安装路径的私有目录原语 ----
def prepare(space,package,manifest,expected,confirmed):
    require(package in ('public','plugin') and hashlib.sha256(manifest).hexdigest()==expected)
    space=canonical(space)
    if os.path.lexists(space): raise FileExistsError(str(space))
    if confirmed is not True: return None
    root=space/'实例'
    proof={'摘要':expected,'包':package}
    for k,p in [('空间',space),('实例',root),('目标',root/'目标')]:
        proof[k]=create(p)
    native.write(space/'制品.json',manifest)
    require((space/'制品.json').read_bytes()==manifest)
    for k,p in [('空间',space),('实例',root),('目标',root/'目标')]:
        require(proof[k]==ident(p))
    native.write(space/'归还.json',json.dumps(proof).encode())
    return proof

@contextmanager
def exclusive(space,proof):
    root=space/'实例'
    require(ident(root)==proof['实例'] and ident(space)==proof['空间'])
    with native.lock(root) as handle:
        require(ident(root)==proof['实例'] and ident(space)==proof['空间'])
        yield handle
        require(ident(root)==proof['实例'])

def stage(parent,name):
    require(name.startswith('build-') and str(uuid.UUID(name[6:]))==name[6:])
    ident(parent)
    return '/'.join(map(str,create(parent/name)))


# ---- fd 级原语（供受管事务的实体绑定与锁，跨平台）----
def entity_fd(fd):
    """fd 级实体身份：设备/卷、节点/索引、可得创建时间，附权限位。"""
    s=os.fstat(fd)
    require(stat.S_ISREG(s.st_mode) or stat.S_ISDIR(s.st_mode),'实体类型待核')
    return [*native.ident_fd(fd),stat.S_IMODE(s.st_mode)]

def owner_ok_fd(fd,*,existing=True):
    """fd 级已有对象属主/权限检查（继承 ACL 不报错）。默认 existing 口径。"""
    if sys.platform=='win32':
        require(native.checked_existing(fd),'已有对象属主或权限不符')
        return True
    st=os.fstat(fd)
    require(st.st_uid in (os.getuid(),0),'属主不符')
    require(not (stat.S_IMODE(st.st_mode)&0o022),'组或其他人可写')
    return True

def lock_fd(fd):
    """对已打开 fd 加独占非阻塞锁（跨平台）。"""
    return native.lock_fd(fd)


# ---- 目录创建器跨平台门面（设计 2.5.3 / 2.5.5）----
def owner_ok_new_fd(fd):
    """新建对象口径：native.owner_ok_new（Windows 内部 get_osfhandle 转 HANDLE）。"""
    return native.owner_ok_new(fd)

def create_bound(parent_fd,name,handles):
    """排他创建 0700 子目录并立即持句柄；返回 (fd,recorded=[卷/设备,索引/节点,btime|None,mode])。"""
    if sys.platform=='win32':
        # Windows 无 dir_fd：bound_parent 返回 HANDLE，用 final_path 取规范路径后按路径建。
        fd,recorded=native.create_bound(native.final_path(parent_fd),name)
    else:
        fd,recorded=native.create_bound(parent_fd,name)
    handles.callback(os.close,fd)
    owner_ok_new_fd(fd)
    ident=entity_fd(fd)
    require(ident[:2]==recorded[:2] and recorded[3]==0o700,'受管创建实体不符')
    return fd,recorded

def bound_parent(path):
    """打开并核已有父目录：POSIX 返回 fd，Windows 返回 HANDLE。调用方负责关闭。"""
    path=_path(path)
    owner_ok_existing(path)
    if sys.platform=='win32': return native.open_dir(str(path))
    return os.open(path,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|getattr(os,'O_CLOEXEC',0))

def bound_identity(handle):
    """统一实体身份 [卷/设备, 索引/节点, 创建时间或 None, 权限位]。"""
    if sys.platform=='win32':
        if not native.checked_existing(handle): raise ValueError('实体身份待核')
        res,attrs,nlinks=native._file_info(handle)
        return [*res,0o700 if attrs&16 else 0o600]
    return entity_fd(handle)

def final_path(handle):
    """句柄规范路径：Windows=win_native.final_path；POSIX=读 /dev/fd 链接。"""
    if sys.platform=='win32': return native.final_path(handle)
    try: return os.readlink('/dev/fd/%d'%handle)
    except OSError: return None

_WIN_BACKEND=None
def win_backend():
    """Windows 相对操作后端：win32 默认 win_native；可注入替身（仅供桩测）。"""
    if _WIN_BACKEND is not None: return _WIN_BACKEND
    if sys.platform=='win32': return native
    return None

def set_win_backend(backend=None):
    global _WIN_BACKEND
    _WIN_BACKEND=backend
