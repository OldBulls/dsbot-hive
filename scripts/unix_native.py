import os,sys,stat,fcntl,ctypes as C,uuid
from contextlib import contextmanager

def check_component(p):
    if p.is_symlink(): raise ValueError('链接路径')

def linux_birth(fd):
    import struct
    # Linux statx 固定布局。AT_EMPTY_PATH，STATX_BTIME。
    buf=C.create_string_buffer(256)
    statx=getattr(C.CDLL(None,use_errno=True),'statx',None)
    if not statx or statx(fd,b'',0x1000,0x800,buf) or not struct.unpack_from('=I',buf)[0]&0x800:
        raise ValueError('缺少真实创建时间')
    sec,ns=struct.unpack_from('=qI',buf,80)
    birth=sec*10**9+ns
    if birth<=0 or ns>=10**9: raise ValueError('创建时间不可用')
    return birth

def checked(fd,p):
    s=os.fstat(fd)
    directory=stat.S_ISDIR(s.st_mode)
    if not (os.getuid()==os.geteuid()==s.st_uid and s.st_dev and s.st_ino and
            (directory or stat.S_ISREG(s.st_mode) and s.st_nlink==1) and
            stat.S_IMODE(s.st_mode)==(0o700 if directory else 0o600)
            and os.path.samestat(s,p.lstat())):
        raise ValueError('实体或私有模式不符')
    if sys.platform=='linux':
        if set(os.listxattr(fd)) & {'system.posix_acl_default','system.posix_acl_access'}:
            raise ValueError('存在附加访问控制')
        birth=linux_birth(fd)
    else: birth=s.st_birthtime
    if birth<=0: raise ValueError('创建时间不可用')
    return [s.st_dev,s.st_ino,birth]

@contextmanager
def opened(p,flags):
    fd=os.open(p,flags|os.O_NOFOLLOW|os.O_NONBLOCK|os.O_CLOEXEC,0o600)
    try: yield fd
    finally: os.close(fd)

def identity(p):
    with opened(p,os.O_RDONLY) as fd: return checked(fd,p)

def mkdir(p):
    if sys.platform=='darwin':
        os.mkdir(p,0o700)
        return identity(p)
    # 唯一一次目标写入是成功的无覆盖发布。不要在目标父目录试写。
    from pathlib import Path
    import errno
    with opened(p.parent,os.O_RDONLY|os.O_DIRECTORY) as parent:
        linux_birth(parent)
        libc=C.CDLL(None,use_errno=True)
        rename=getattr(libc,'renameat2',None)
        if rename is None: raise ValueError('缺少无覆盖重命名能力')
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
            if not os.path.samestat(os.fstat(src),s):raise ValueError('暂存位置变化')
            os.mkdir(tmp.name,0o700,dir_fd=src)
            with opened(tmp,os.O_RDONLY|os.O_DIRECTORY) as fd:
                moved=False
                try:
                    before=checked(fd,tmp)
                    if os.listdir(fd):raise ValueError('暂存目录存在外来件')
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
        checked(fd,p)

@contextmanager
def lock(root):
    with opened(root,os.O_RDONLY|os.O_DIRECTORY) as fd:
        checked(fd,root)
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        yield fd
