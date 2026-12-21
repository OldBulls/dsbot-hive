"""受控私有父目录内的新装原语。平台能力与发行准入分离。"""
import os,sys,stat,uuid,json,hashlib
from pathlib import Path
from contextlib import contextmanager

def require(ok):
    if not ok: raise ValueError('身份、权限或路径不符')

def backend(name):
    if name=='win32':
        import win_native as native
    elif name in ('linux','darwin'):
        import unix_native as native
    else:
        raise RuntimeError('未支持的平台')
    return native

native=backend(sys.platform)

def canonical(p):
    p=Path(p)
    require(p.is_absolute() and p.parent!=p and '..' not in p.parts)
    for part in reversed(p.parents):
        native.check_component(part)
    if os.path.lexists(p): native.check_component(p)
    require(p.parent.resolve(strict=True)==p.parent)
    return p

def ident(p):
    return native.identity(canonical(p))

def create(p):
    p=canonical(p)
    if os.path.lexists(p): raise FileExistsError(str(p))
    return native.mkdir(p)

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
