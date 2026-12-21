"""仅本机固定磁盘 NTFS，显式受保护的当前用户单条完全控制。"""
import ctypes as c,os,stat
from ctypes.wintypes import DWORD as D, BOOL as B, LPCWSTR as W
from contextlib import contextmanager
V=c.c_void_p
R=c.byref
K=c.WinDLL('kernel32',use_last_error=True)
A=c.WinDLL('advapi32',use_last_error=True)
def api(lib,name,result,*args):
    f=getattr(lib,name)
    f.argtypes=args
    f.restype=result
    return f

def ok(value):
    if not value: raise c.WinError(c.get_last_error())
    return value

close=api(K,'CloseHandle',B,V)
free=api(K,'LocalFree',V,V)
openfile=api(K,'CreateFileW',V,W,D,D,V,D,D,V)
info=api(K,'GetFileInformationByHandle',B,V,V)
security=api(A,'GetSecurityInfo',D,V,D,D,V,V,V,V,V)
equal=api(A,'EqualSid',B,V,V)
class Attributes(c.Structure):
    _fields_=[('length',D),('security',V),('inherit',B)]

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
def handle(p,access=0x20080,share=7,create=None):
    h=openfile(str(p),access,share,create,1 if create else 3,0x02200000,None)
    if h==V(-1).value:
        e=c.get_last_error()
        if e==32: raise BlockingIOError('已有占用')
        raise c.WinError(e)
    try: yield h
    finally: close(h)

def checked(h):
    owner,acl,sd=V(),V(),V()
    code=security(h,1,5,R(owner),None,R(acl),None,R(sd))
    if code: raise c.WinError(code)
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
    # BY_HANDLE_FILE_INFORMATION，卷序列、64 位文件索引、创建 FILETIME。
    a=(D*13)()
    ok(info(h,a))
    if a[0]&0x400 or not a[0]&16 and a[10]!=1: raise ValueError('重解析点或多链接')
    result=[a[7],(a[11]<<32)|a[12],(a[2]<<32)|a[1]]
    if not all(result): raise ValueError('实体不明')
    return result

def identity(p):
    with handle(p) as h: return checked(h)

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

@contextmanager
def lock(root):
    # 固定登记件只读内容不变，持有写访问且不共享写入和删除。
    p=root.parent/'制品.json'
    before=identity(p)
    with handle(p,0x40020080,1) as h:
        if checked(h)!=before: raise ValueError('登记件变化')
        yield h
