"""仅本机固定磁盘 NTFS，显式受保护的当前用户单条完全控制（新建）与已有对象两套规则。"""
import ctypes as c,os,stat,sys,errno
from ctypes.wintypes import DWORD as D, BOOL as B, LPCWSTR as W
from contextlib import contextmanager
V=c.c_void_p
R=c.byref

# 纯规则常数（非 Windows 平台也可导入用于桩测）
ACCESS_ALLOWED_ACE_TYPE=0
ACCESS_ALLOWED_OBJECT_ACE_TYPE=5
WRITE_MASK=(0x00000002|0x00000004|0x00000010|0x00000100|0x00010000|0x00040000|0x00080000|
            0x10000000|0x40000000)

def ace_grants_write(ace_type,mask):
    return ace_type in (ACCESS_ALLOWED_ACE_TYPE,ACCESS_ALLOWED_OBJECT_ACE_TYPE) and bool(mask & WRITE_MASK)

def existing_ace_allowed(ace_type,mask,trusted_subject):
    """已有对象：只有当前用户、SYSTEM、Administrators、CREATOR OWNER 可被授予写/删权限。"""
    if not ace_grants_write(ace_type,mask): return True
    return ace_type==ACCESS_ALLOWED_ACE_TYPE and bool(trusted_subject)

if sys.platform=='win32':
    K=c.WinDLL('kernel32',use_last_error=True)
    A=c.WinDLL('advapi32',use_last_error=True)
else:
    K=A=None

def api(lib,name,result,*args):
    f=getattr(lib,name)
    f.argtypes=args
    f.restype=result
    return f

def ok(value):
    if not value: raise c.WinError(c.get_last_error())
    return value

class Attributes(c.Structure):
    _fields_=[('length',D),('security',V),('inherit',B)]

if sys.platform=='win32':
    close=api(K,'CloseHandle',B,V)
    free=api(K,'LocalFree',V,V)
    openfile=api(K,'CreateFileW',V,W,D,D,V,D,D,V)
    info=api(K,'GetFileInformationByHandle',B,V,V)
    security=api(A,'GetSecurityInfo',D,V,D,D,V,V,V,V,V)
    equal=api(A,'EqualSid',B,V,V)

    def token_user():
        token=V()
        ok(api(A,'OpenProcessToken',B,V,D,V)(V(-1),8,R(token)))
        try:
            buf=c.create_string_buffer(512)
            ok(api(A,'GetTokenInformation',B,V,D,V,D,V)(token,1,buf,len(buf),R(D())))
            return buf
        finally: close(token)

    token=token_user()
    user=V.from_buffer(token)
else:
    token=user=None

def _well_known_sid(text):
    sid=V()
    ok(api(A,'ConvertStringSidToSidW',B,W,V)(text,R(sid)))
    return sid

def _sid_is(subject,sid):
    return bool(subject) and bool(sid) and bool(equal(subject,sid))

def _sid_allowed(subject):
    if _sid_is(subject,user): return True
    for name in ('S-1-5-18','S-1-5-32-544','S-1-3-0','S-1-3-4'):  # S-1-3-4=OWNER RIGHTS（语义为对象所有者）
        sid=V()
        if not api(A,'ConvertStringSidToSidW',B,W,V)(name,R(sid)): continue
        try:
            if equal(subject,sid): return True
        finally: free(sid)
    return False

def _node_subject_allowed(subject):
    if _sid_is(subject,user): return True
    sid=V()
    if not api(A,'ConvertStringSidToSidW',B,W,V)('S-1-5-32-544',R(sid)): return False
    try:return bool(equal(subject,sid))
    finally:free(sid)

@contextmanager
def private():
    sid=V()
    ok(api(A,'ConvertSidToStringSidW',B,V,V)(user,R(sid)))
    try: s=c.wstring_at(sid)
    finally: free(sid)
    sd=V()
    ok(api(A,'ConvertStringSecurityDescriptorToSecurityDescriptorW',B,W,D,V,V)(
        'O:'+s+'D:P(A;;FA;;;'+s+')',1,R(sd),None))
    try: yield R(Attributes(c.sizeof(Attributes),sd,False))
    finally: free(sd)

def check_component(p):
    if len(p.drive)!=2 or p.drive[1]!=':' or ':' in p.name or p.is_reserved() or p.name.endswith((' ','.')):
        raise ValueError('仅限规范本机路径')
    if p==p.parent:
        if api(K,'GetDriveTypeW',D,W)(str(p))!=3: raise ValueError('非固定磁盘')
        fs=c.create_unicode_buffer(64)
        ok(api(K,'GetVolumeInformationW',B,W,V,D,V,V,V,V,D)(str(p),None,0,None,None,None,fs,64))
        if fs.value!='NTFS': raise ValueError('仅限 NTFS')
    if p.lstat().st_file_attributes & 0x400: raise ValueError('重解析路径')

@contextmanager
def handle(p,access=0x20080,share=7,create=None,flags=0x02200000):
    h=openfile(str(p),access,share,create,1 if create else 3,flags,None)
    if h==V(-1).value:
        e=c.get_last_error()
        if e==32: raise BlockingIOError('已有占用')
        raise c.WinError(e)
    try: yield h
    finally: close(h)

def _security(h):
    owner,acl,sd=V(),V(),V()
    code=security(h,1,5,R(owner),None,R(acl),None,R(sd))
    if code: raise c.WinError(code)
    return owner,acl,sd

def _file_info(h):
    # BY_HANDLE_FILE_INFORMATION，卷序列、64 位文件索引、创建 FILETIME。
    a=(D*13)()
    ok(info(h,a))
    if a[0]&0x400: raise ValueError('重解析点')
    result=[a[7],(a[11]<<32)|a[12],(a[2]<<32)|a[1]]
    if not all(result): raise ValueError('实体不明')
    return result,a[0],a[10]

def checked(h):
    """本程序新建的私有对象：受保护 DACL 仅一条当前用户完全控制。"""
    owner,acl,sd=_security(h)
    try:
        flags=c.c_ushort()
        ok(api(A,'GetSecurityDescriptorControl',B,V,V,V)(sd,R(flags),R(D())))
        if not (flags.value&0x1000 and owner and equal(owner,user) and acl and
                c.c_ushort.from_address(acl.value+4).value==1):
            raise ValueError('所有者或私有访问控制不符')
        ace=V()
        ok(api(A,'GetAce',B,V,D,V)(acl,0,R(ace)))
        if (c.c_ushort.from_address(ace.value).value or
                D.from_address(ace.value+4).value!=0x1f01ff or not equal(ace.value+8,user)):
            raise ValueError('授权主体或权限异常')
    finally: free(sd)
    result,attrs,nlinks=_file_info(h)
    if not attrs&16 and nlinks!=1: raise ValueError('多链接')
    return result

def checked_existing(h):
    """已有对象：非重解析点；属主当前用户/SYSTEM/Administrators；
    出现其他主体的写或删除 ACE 才拒绝，继承的 SYSTEM/Administrators 允许。"""
    owner,acl,sd=_security(h)
    try:
        if not (owner and _sid_allowed(owner)):
            raise ValueError('所有者不符')
        if acl:
            count=c.c_ushort.from_address(acl.value+4).value
            for i in range(count):
                ace=V()
                ok(api(A,'GetAce',B,V,D,V)(acl,i,R(ace)))
                ace_type=c.c_ubyte.from_address(ace.value).value
                mask=D.from_address(ace.value+4).value
                if ace_type==ACCESS_ALLOWED_ACE_TYPE:
                    trusted=_sid_allowed(ace.value+8)
                elif ace_type==ACCESS_ALLOWED_OBJECT_ACE_TYPE:
                    # 对象 ACE 结构含 ObjectFlags，保守拒绝写入类授权
                    trusted=False
                else:
                    continue
                if not existing_ace_allowed(ace_type,mask,trusted):
                    raise ValueError('存在其他主体的写入或删除授权')
    finally: free(sd)
    _file_info(h)
    return True

def existing_ok_fd(fd):
    import msvcrt
    h=msvcrt.get_osfhandle(fd)
    return checked_existing(h)

def _raw_handle(h):
    return [h] if isinstance(h,int) else h

def identity(p):
    with handle(p,0x20080,7,flags=0x02100000) as h:
        if not checked_existing(h): raise ValueError('实体身份待核')
        return _file_info(h)[0]

def ident_fd(fd):
    import msvcrt
    h=V(msvcrt.get_osfhandle(fd))
    if not checked_existing(h): raise ValueError('实体身份待核')
    a=(D*13)()
    ok(info(h,a))
    result=[a[7],(a[11]<<32)|a[12],(a[2]<<32)|a[1]]
    if not all(result): raise ValueError('实体不明')
    return result

def identity_from_fd(fd):
    import msvcrt
    h=V(msvcrt.get_osfhandle(fd))
    a=(D*13)()
    ok(info(h,a))
    result=[a[7],(a[11]<<32)|a[12],(a[2]<<32)|a[1]]
    if not all(result): raise ValueError('实体不明')
    return result

def owner_ok_new(obj):
    if isinstance(obj,int):
        import msvcrt
        h=V(msvcrt.get_osfhandle(obj))
        checked(h)
        return True
    with handle(obj) as h:
        checked(h)
    return True

def owner_ok_existing(obj):
    if isinstance(obj,int):
        import msvcrt
        h=V(msvcrt.get_osfhandle(obj))
        checked_existing(h)
        return True
    with handle(obj,0x20080,7,flags=0x02100000) as h:
        checked_existing(h)
    return True

def mkdir(p):
    with private() as attr:
        ok(api(K,'CreateDirectoryW',B,W,V)(str(p),attr))
    return identity(p)

def write(p,data):
    with private() as attr,handle(p,0x40020080,0,attr) as h:
        checked(h)
        n=D()
        ok(api(K,'WriteFile',B,V,V,D,V,V)(h,data,len(data),R(n),None))
        if n.value!=len(data): raise OSError('短写')

def rename_noreplace(src,dst,*,src_dir_fd=None,dst_dir_fd=None):
    if src_dir_fd is not None or dst_dir_fd is not None: raise OSError(errno.ENOSYS,'目录句柄改名不可用')
    move=api(K,'MoveFileExW',B,W,W,D)
    if not move(str(src),str(dst),0):
        e=c.get_last_error()
        if e in (80,183): raise FileExistsError(str(dst))
        raise c.WinError(e)

def swap(src,dst):
    raise OSError(errno.ENOTSUP,'Windows 走两步交换')

def lock_fd(fd):
    import msvcrt
    h=V(msvcrt.get_osfhandle(fd))
    ov=c.create_string_buffer(32)
    if not api(K,'LockFileEx',B,V,D,D,D,D,V)(h,3,0,1,0,ov):  # 6 参：h,flags,reserved,low,high,overlapped
        e=c.get_last_error()
        if e in (33,158): raise BlockingIOError('已有占用')
        raise c.WinError(e)

def create_lock_file(path):
    """win32 私有 DACL 的 .lock：CREATE_NEW(private) 新建；已存在则打开既有并 checked_existing 验私有 DACL。
    返回 (fd, created)。供 portable.lock_home 的 win32 分支使用。"""
    import msvcrt
    with private() as attr:
        h=openfile(str(path),0x40020080,0,attr,1,0x02200000,None)
    if h==V(-1).value:
        e=c.get_last_error()
        if e in (80,183):
            h=openfile(str(path),0x40020080,0,None,3,0x02200000,None)
            if h==V(-1).value:
                e2=c.get_last_error()
                if e2==32: raise BlockingIOError('已有占用')
                raise c.WinError(e2)
            try: checked_existing(h)
            except BaseException: close(h); raise
            return msvcrt.open_osfhandle(h,0), False
        if e==32: raise BlockingIOError('已有占用')
        raise c.WinError(e)
    try: checked(h)
    except BaseException: close(h); raise
    return msvcrt.open_osfhandle(h,0), True

def sync_dir(p):
    with handle(p,0x40000000,7,flags=0x02200000) as h:
        api(K,'FlushFileBuffers',B,V)(h)

def node_owner_ok(p):
    """Node 可执行文件：当前用户或 Administrators 属主；组和其他人不可写。"""
    with handle(p,0x20080,7,flags=0x02100000) as h:
        owner,acl,sd=_security(h)
        try:
            if not (owner and _node_subject_allowed(owner)):
                raise ValueError('Node 属主不符')
            if acl:
                count=c.c_ushort.from_address(acl.value+4).value
                for i in range(count):
                    ace=V()
                    ok(api(A,'GetAce',B,V,D,V)(acl,i,R(ace)))
                    ace_type=c.c_ubyte.from_address(ace.value).value
                    mask=D.from_address(ace.value+4).value
                    if ace_type==ACCESS_ALLOWED_ACE_TYPE:
                        trusted=_sid_allowed(ace.value+8)
                    elif ace_type==ACCESS_ALLOWED_OBJECT_ACE_TYPE:
                        trusted=False
                    else:
                        continue
                    if not existing_ace_allowed(ace_type,mask,trusted):
                        raise ValueError('Node 可被其他主体写入')
        finally: free(sd)
    return True

@contextmanager
def lock(root):
    # 固定登记件只读内容不变，持有写访问且不共享写入和删除。
    p=root.parent/'制品.json'
    before=identity(p)
    with handle(p,0x40020080,1) as h:
        if checked(h)!=before: raise ValueError('登记件变化')
        yield h


# ---- 目录创建器跨平台接口（设计 2.5.3）----
def open_dir(path):
    """打开并核已有父目录：OPEN_EXISTING + FILE_FLAG_BACKUP_SEMANTICS，share=3(READ|WRITE，不含 DELETE)。"""
    h=openfile(str(path),0x20080,3,None,3,0x02200000,None)
    if h==V(-1).value: raise c.WinError(c.get_last_error())
    try:
        if not checked_existing(h): raise ValueError('父目录属主或权限不符')
    except BaseException:
        close(h); raise
    return h

def final_path(h):
    """GetFinalPathNameByHandleW 取规范路径，\\?\ 前缀规整为普通路径。"""
    f=api(K,'GetFinalPathNameByHandleW',D,V,W,D,D)
    n=f(h,None,0,0)
    if not n: raise c.WinError(c.get_last_error())
    buf=c.create_unicode_buffer(n+1)
    if not f(h,buf,n+1,0): raise c.WinError(c.get_last_error())
    p=buf.value
    if p.startswith('\\\\?\\'): p=p[4:]
    return p

def create_bound(parent_path,name):
    """CreateDirectoryW + 私有 DACL 排他建子目录；立即持有句柄（share 不含 DELETE）。
    返回 (fd, recorded=[卷,索引,btime,0o700])；已存在抛 WinError 183。"""
    import msvcrt
    target=os.path.join(str(parent_path),name)
    with private() as attr:
        ok(api(K,'CreateDirectoryW',B,W,V)(target,attr))
    h=openfile(target,0x20080,3,None,3,0x02200000,None)
    if h==V(-1).value: raise c.WinError(c.get_last_error())
    try:
        if not checked(h): raise ValueError('新建目录私有权限不符')
        res,attrs,nlinks=_file_info(h)
    except BaseException:
        close(h); raise
    fd=msvcrt.open_osfhandle(h,0)
    return fd,[*res,0o700]

def _parent_same(parent_h,expect):
    if expect is None: return True
    cur=list(_file_info(parent_h)[0])
    return cur[:3]==list(expect[:3])

def create_file_in(parent_h,name,data,expect=None):
    """退化相对创建：root=final_path(parent_h)；写前/返回前各核父实体==expect；
    CreateFileW(CREATE_NEW) 排他新建 + WriteFile 全写 + checked；错误: WinError 183/ValueError 零写入。"""
    import msvcrt
    root=final_path(parent_h)
    if not _parent_same(parent_h,expect): raise ValueError('父实体不符')
    target=os.path.join(root,name)
    with private() as attr:
        h=openfile(target,0x40020080,0,attr,1,0x02200000,None)
    if h==V(-1).value: raise c.WinError(c.get_last_error())
    try:
        checked(h)
        n=D()
        ok(api(K,'WriteFile',B,V,V,D,V,V)(h,data,len(data),R(n),None))
        if n.value!=len(data): raise OSError('短写')
        res,attrs,nlinks=_file_info(h)
        if not _parent_same(parent_h,expect): raise ValueError('父实体已变')
    except BaseException:
        try: close(h)
        finally:
            try: os.unlink(target)
            except OSError: pass
        raise
    fd=msvcrt.open_osfhandle(h,0)
    return fd,[*res,0o600]

def identity_in(parent_h,name,expect=None):
    """退化相对核身份：final_path(parent_h)/name 只开不建，checked_existing+_file_info 返回 [卷,索引,btime,mode]。"""
    root=final_path(parent_h)
    if not _parent_same(parent_h,expect): raise ValueError('父实体不符')
    h=openfile(os.path.join(root,name),0x20080,3,None,3,0x02200000,None)
    if h==V(-1).value: raise c.WinError(c.get_last_error())
    try:
        if not checked_existing(h): raise ValueError('实体身份待核')
        res,attrs,nlinks=_file_info(h)
    finally: close(h)
    return [*res,0o700 if attrs&16 else 0o600]

def open_child(parent_h,name,expect=None):
    """同 identity_in 的句柄获取但不取身份；返回持有到事务结束的 h。"""
    root=final_path(parent_h)
    if not _parent_same(parent_h,expect): raise ValueError('父实体不符')
    h=openfile(os.path.join(root,name),0x20080,3,None,3,0x02200000,None)
    if h==V(-1).value: raise c.WinError(c.get_last_error())
    return h


def to_fd(h):
    """HANDLE -> CRT fd（msvcrt.open_osfhandle）。调用方负责 os.close(fd)。"""
    import msvcrt
    return msvcrt.open_osfhandle(int(h),0)

def to_handle(fd):
    """CRT fd -> HANDLE（msvcrt.get_osfhandle）。"""
    import msvcrt
    return msvcrt.get_osfhandle(fd)
