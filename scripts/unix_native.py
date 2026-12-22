import os,sys,stat,fcntl,ctypes as C,uuid,errno
from contextlib import contextmanager

def check_component(p):
    if p.is_symlink(): raise ValueError('链接路径')

def linux_birth(fd):
    import struct
    # Linux statx 固定布局。AT_EMPTY_PATH，STATX_BTIME。
    buf=C.create_string_buffer(256)
    try:
        statx=getattr(C.CDLL(None,use_errno=True),'statx',None)
        if not statx or statx(fd,b'',0x1000,0x800,buf) or not struct.unpack_from('=I',buf)[0]&0x800:
            return None
        sec,ns=struct.unpack_from('=qI',buf,80)
    except (OSError,AttributeError,ValueError):
        return None
    birth=sec*10**9+ns
    if birth<=0 or ns>=10**9: return None
    return birth

def _birth(fd, st):
    if sys.platform=='linux':
        return linux_birth(fd)
    value=getattr(st,'st_birthtime',0)
    return value if value and value>0 else None

def _acl_absent(fd):
    if sys.platform=='linux':
        if set(os.listxattr(fd)) & {'system.posix_acl_default','system.posix_acl_access'}:
            raise ValueError('存在附加访问控制')

def checked(fd,p):
    s=os.fstat(fd)
    directory=stat.S_ISDIR(s.st_mode)
    if not (os.getuid()==os.geteuid()==s.st_uid and s.st_dev and s.st_ino and
            (directory or stat.S_ISREG(s.st_mode) and s.st_nlink==1) and
            stat.S_IMODE(s.st_mode)==(0o700 if directory else 0o600)
            and os.path.samestat(s,p.lstat())):
        raise ValueError('实体或私有模式不符')
    _acl_absent(fd)
    birth=_birth(fd,s)
    return [s.st_dev,s.st_ino,birth] if birth is not None else [s.st_dev,s.st_ino]

def _ident_fd(fd,s):
    if not (s.st_dev and s.st_ino):
        raise ValueError('实体不明')
    _acl_absent(fd)
    birth=_birth(fd,s)
    return [s.st_dev,s.st_ino,birth] if birth is not None else [s.st_dev,s.st_ino]

def ident_fd(fd):
    s=os.fstat(fd)
    if not (os.getuid()==os.geteuid()==s.st_uid and s.st_dev and s.st_ino):
        raise ValueError('实体或属主不符')
    return _ident_fd(fd,s)

@contextmanager
def opened(p,flags):
    fd=os.open(p,flags|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC,0o600)
    try: yield fd
    finally: os.close(fd)

def identity(p):
    with opened(p,os.O_RDONLY) as fd: return ident_fd(fd)

def owner_ok_new(obj):
    """本程序新建的私有对象：当前用户属主，目录 0700 / 文件 0600 且单链接。"""
    if isinstance(obj,int):
        s=os.fstat(obj)
        _acl_absent(obj)
    else:
        s=os.lstat(obj)
        if stat.S_ISLNK(s.st_mode): raise ValueError('链接对象')
    directory=stat.S_ISDIR(s.st_mode)
    ok=(os.getuid()==os.geteuid()==s.st_uid and s.st_dev and s.st_ino and
        ((directory and stat.S_IMODE(s.st_mode)==0o700) or
         (stat.S_ISREG(s.st_mode) and stat.S_IMODE(s.st_mode)==0o600 and s.st_nlink==1)))
    if not ok: raise ValueError('实体或私有权限不符')
    return True

def owner_ok_existing(obj):
    """已有对象：当前用户属主，组和其他人不可写。"""
    if isinstance(obj,int):
        s=os.fstat(obj)
        _acl_absent(obj)
    else:
        s=os.lstat(obj)
        if stat.S_ISLNK(s.st_mode): raise ValueError('链接对象')
    ok=(os.getuid()==os.geteuid()==s.st_uid and s.st_dev and s.st_ino and
        (stat.S_ISDIR(s.st_mode) or stat.S_ISREG(s.st_mode)) and
        not (s.st_mode & 0o022))
    if not ok: raise ValueError('已有对象属主或权限不符')
    return True

def mkdir(p):
    if sys.platform=='darwin':
        os.mkdir(p,0o700)
        os.chmod(p,0o700)
        return identity(p)
    # 唯一一次目标写入是成功的无覆盖发布。不要在目标父目录试写。
    from pathlib import Path
    with opened(p.parent,os.O_RDONLY|os.O_DIRECTORY) as parent:
        libc=C.CDLL(None,use_errno=True)
        rename=getattr(libc,'renameat2',None)
        if rename is None: raise ValueError('缺少无覆盖重命名能力')
        rename.argtypes=[C.c_int,C.c_char_p,C.c_int,C.c_char_p,C.c_uint]
        rename.restype=C.c_int
        dst=os.fstat(parent)
        for base in (Path('/tmp'),p.parent.parent):
            if not base.is_dir() or base.resolve()!=base: continue
            s=base.stat()
            if (s.st_dev==dst.st_dev and not os.path.samestat(s,dst)
                and (s.st_uid==os.getuid() and not s.st_mode&0o022
                     or s.st_uid==0 and s.st_mode&stat.S_ISVTX)
                and os.access(base,os.W_OK|os.X_OK)): break
        else: raise ValueError('没有同设备独立暂存位置')
        tmp=base/('.new-'+uuid.uuid4().hex)
        with opened(base,os.O_RDONLY|os.O_DIRECTORY) as src:
            if not os.path.samestat(os.fstat(src),s): raise ValueError('暂存位置变化')
            os.mkdir(tmp.name,0o700,dir_fd=src)
            os.chmod(tmp,0o700)
            with opened(tmp,os.O_RDONLY|os.O_DIRECTORY) as fd:
                moved=False
                try:
                    before=checked(fd,tmp)
                    if os.listdir(fd): raise ValueError('暂存目录存在外来件')
                    if rename(src,os.fsencode(tmp.name),parent,os.fsencode(p.name),1):
                        e=C.get_errno()
                        if e in (errno.ENOSYS,errno.EINVAL,errno.EOPNOTSUPP): raise ValueError('缺少无覆盖重命名能力')
                        raise OSError(e,os.strerror(e))
                    moved=True
                    if before!=checked(fd,p): raise ValueError('创建实体变化')
                    return before
                finally:
                    if not moved:
                        now=os.stat(tmp.name,dir_fd=src,follow_symlinks=False)
                        if os.path.samestat(now,os.fstat(fd)) and not os.listdir(fd):
                            os.rmdir(tmp.name,dir_fd=src)

def write(p,data):
    with opened(p,os.O_CREAT|os.O_EXCL|os.O_WRONLY) as fd:
        checked(fd,p)
        with os.fdopen(fd,'wb',closefd=False) as f: f.write(data)
        os.fsync(fd)
        checked(fd,p)

def rename_noreplace(src,dst,*,src_dir_fd=None,dst_dir_fd=None):
    """排他改名：目标已存在时失败，不替换。macOS renamex_np / Linux renameat2。"""
    libc=C.CDLL(None,use_errno=True)
    if sys.platform=='darwin':
        if src_dir_fd is not None or dst_dir_fd is not None:
            fn=getattr(libc,'renameatx_np',None)
            if fn is None: raise OSError(errno.ENOSYS,'缺少无覆盖重命名能力')
            fn.argtypes=[C.c_int,C.c_char_p,C.c_int,C.c_char_p,C.c_uint]
            fn.restype=C.c_int
            rc=fn(-100 if src_dir_fd is None else src_dir_fd,os.fsencode(os.fspath(src)),
                  -100 if dst_dir_fd is None else dst_dir_fd,os.fsencode(os.fspath(dst)),4)
        else:
            fn=getattr(libc,'renamex_np',None)
            if fn is None: raise OSError(errno.ENOSYS,'缺少无覆盖重命名能力')
            fn.argtypes=[C.c_char_p,C.c_char_p,C.c_uint]
            fn.restype=C.c_int
            rc=fn(os.fsencode(os.fspath(src)),os.fsencode(os.fspath(dst)),4)
    elif sys.platform.startswith('linux'):
        fn=getattr(libc,'renameat2',None)
        if fn is None: raise OSError(errno.ENOSYS,'缺少无覆盖重命名能力')
        fn.argtypes=[C.c_int,C.c_char_p,C.c_int,C.c_char_p,C.c_uint]
        fn.restype=C.c_int
        rc=fn(-100 if src_dir_fd is None else src_dir_fd,os.fsencode(os.fspath(src)),
              -100 if dst_dir_fd is None else dst_dir_fd,os.fsencode(os.fspath(dst)),1)
    else:
        raise OSError(errno.ENOSYS,'缺少无覆盖重命名能力')
    if rc!=0:
        e=C.get_errno()
        if e==errno.EEXIST: raise FileExistsError(os.strerror(e))
        raise OSError(e,os.strerror(e))

def swap(src,dst):
    """同目录卷内原子交换两个目录；不可用时抛出 ENOSYS/EOPNOTSUPP。"""
    libc=C.CDLL(None,use_errno=True)
    if sys.platform=='darwin':
        fn=getattr(libc,'renamex_np',None)
        if fn is None: raise OSError(errno.ENOSYS,'缺少交换能力')
        fn.argtypes=[C.c_char_p,C.c_char_p,C.c_uint]
        fn.restype=C.c_int
        rc=fn(os.fsencode(os.fspath(src)),os.fsencode(os.fspath(dst)),2)
    elif sys.platform.startswith('linux'):
        fn=getattr(libc,'renameat2',None)
        if fn is None: raise OSError(errno.ENOSYS,'缺少交换能力')
        fn.argtypes=[C.c_int,C.c_char_p,C.c_int,C.c_char_p,C.c_uint]
        fn.restype=C.c_int
        rc=fn(-100,os.fsencode(os.fspath(src)),-100,os.fsencode(os.fspath(dst)),2)
    else:
        raise OSError(errno.ENOSYS,'缺少交换能力')
    if rc!=0:
        e=C.get_errno()
        raise OSError(e,os.strerror(e))

def lock_fd(fd):
    fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)

@contextmanager
def lock(root):
    with opened(root,os.O_RDONLY|os.O_DIRECTORY) as fd:
        checked(fd,root)
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        yield fd

def create_bound(parent_fd,name):
    """在已核父句柄下排他创建 0700 子目录并立即持句柄（设计 2.5.3）。
    全程按 parent_fd 相对定位，不按外部路径重解析。
    返回 (fd, recorded=[dev,ino,btime|None,0o700])；重复名抛 FileExistsError 且零写入。"""
    # 全部按 parent_fd 相对定位（mkdirat/fstatat/openat），不按外部路径重解析。
    os.mkdir(name,0o700,dir_fd=parent_fd)  # mkdirat，天然排他
    st=os.stat(name,dir_fd=parent_fd,follow_symlinks=False)  # 创建后、open 前记录身份
    recorded=[st.st_dev,st.st_ino,getattr(st,'st_birthtime',None),0o700]
    try:
        fd=os.open(name,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW|os.O_CLOEXEC,dir_fd=parent_fd)
    except BaseException:
        # 创建成功但打开失败：清理刚建的目录，零残留
        try:os.rmdir(name,dir_fd=parent_fd)
        except OSError:pass
        raise
    return fd,recorded
