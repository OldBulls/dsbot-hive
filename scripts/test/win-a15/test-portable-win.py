#!/usr/bin/env python3
"""W1830 · A15 Windows 云端执行器：portable 各接口（GitHub Actions windows-latest，py 3.10–3.14 矩阵）。
不依赖网络；只用标准库 + 仓库 scripts/portable.py。结果写 a15-result-portable-<ver>.json 并打印。"""
import json
import os
import stat
import subprocess
import sys
import tempfile
from pathlib import Path as P

ROOT = P(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'scripts'))
import portable  # noqa: E402

RESULTS = []
try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')
except Exception:
    pass


def rec(cid, ok, detail):
    RESULTS.append({'id': cid, 'ok': bool(ok), 'detail': str(detail)[:400]})
    print(('PASS ' if ok else 'FAIL ') + cid + ' ' + str(detail)[:200])


def main():
    rec('platform', sys.platform == 'win32', sys.platform + ' | python ' + sys.version.split()[0])
    caps = portable.capabilities()
    rec('capabilities', caps.get('rename_noreplace') is True and caps.get('publish_file') is True
        and caps.get('bound_create') is True and caps.get('swap') is False, json.dumps(caps))

    td = P(tempfile.mkdtemp(prefix='a15-portable-')).resolve()

    # rename_noreplace：成功 + 目标已存在必拒（不覆盖）
    a = td / 'a.txt'; a.write_text('A')
    b = td / 'b.txt'
    portable.rename_noreplace(a, b)
    rec('rename_noreplace', (not a.exists()) and b.exists() and b.read_text() == 'A', 'a→b 成功')
    c = td / 'c.txt'; c.write_text('C')
    try:
        portable.rename_noreplace(b, c)
        rec('rename_noreplace-existing-refused', False, '未拒绝覆盖')
    except FileExistsError:
        rec('rename_noreplace-existing-refused', c.read_text() == 'C', '目标存在 → FileExistsError，c 未被覆盖')

    # swap：Windows 走两步交换 → native.swap 必为 ENOTSUP（capabilities.swap=False）
    try:
        portable.swap(td / 'x', td / 'y')
        rec('swap-enotsup', False, '未抛 ENOTSUP')
    except OSError as e:
        rec('swap-enotsup', getattr(e, 'errno', None) == 95 or 'Windows' in str(e), 'portable.swap → OSError: ' + str(e)[:120])

    # publish_file：排他发布、内容一致、临时件消失、st_nlink==1
    tmp = td / 'pub.tmp'; final = td / 'pub.final'
    tmp.write_bytes(b'hello-publish')
    ok = portable.publish_file(tmp, final)
    st = final.stat()
    rec('publish_file', ok and final.read_bytes() == b'hello-publish' and not tmp.exists() and st.st_nlink == 1,
        'publish 成功 nlink=%d tmp_exists=%s' % (st.st_nlink, tmp.exists()))
    tmp2 = td / 'pub2.tmp'; tmp2.write_bytes(b'second')
    try:
        portable.publish_file(tmp2, final)
        rec('publish_file-existing-refused', False, '未拒绝覆盖')
    except SystemExit:
        rec('publish_file-existing-refused', final.read_bytes() == b'hello-publish', '目标存在 → SystemExit（保留线索，不重发）')

    # lock_home：本进程持有，另一进程非阻塞拿锁必须失败
    try:
        with portable.lock_home():
            code = ("import sys;sys.path.insert(0,%r);import portable\n"
                    "try:\n with portable.lock_home(): print('ACQUIRED')\nexcept BlockingIOError as e: print('BLOCKED')\n" % str(ROOT / 'scripts'))
            r = subprocess.run([sys.executable, '-IBu', '-c', code], capture_output=True, text=True, timeout=120)
            rec('lock_home', 'BLOCKED' in r.stdout, '持锁时子进程 lock_home → ' + (r.stdout.strip() or r.stderr[-200:]))
        with portable.lock_home():
            rec('lock_home-release', True, '锁释放后可再获取')
    except Exception as e:
        rec('lock_home', False, type(e).__name__ + ': ' + str(e)[:200])

    # owner_ok_new：portable.create 建私有目录（protected DACL 仅当前用户）
    priv = td / 'priv'
    try:
        portable.create(priv)
    except Exception as e:
        rec('owner_ok_new', False, 'portable.create 抛 ' + type(e).__name__ + ': ' + str(e)[:200])
    try:
        ok_new = portable.owner_ok_new(priv) is True
    except Exception as e:
        ok_new = False
        rec('owner_ok_new', False, 'create 后 owner_ok_new 抛 ' + repr(e)[:120])
    if ok_new:
        rec('owner_ok_new', True, 'portable.create 私有目录 owner_ok_new=True')
    # owner_ok_existing：普通（继承默认 ACL）文件 —— 继承的 SYSTEM/Administrators 不误报
    normal = td / 'normal.txt'; normal.write_text('n')
    try:
        ok_ex = portable.owner_ok_existing(normal) is True
    except Exception as e:
        ok_ex = False
        rec('owner_ok_existing-inherited', False, '普通文件 owner_ok_existing 抛 ' + repr(e)[:120])
    if ok_ex:
        rec('owner_ok_existing-inherited', True, '继承 ACL（含 SYSTEM/Administrators）的普通文件 owner_ok_existing=True')
    try:
        portable.owner_ok(normal)
        rec('owner_ok-generic', True, 'portable.owner_ok(normal)=True')
    except Exception as e:
        rec('owner_ok-generic', False, repr(e)[:120])

    # ident / entity
    try:
        ident = portable.ident(normal); ent = portable.entity(normal)
        rec('ident-entity', isinstance(ident, list) and len(ident) >= 3 and isinstance(ent, list) and len(ent) == len(ident) + 1,
            'ident=%s entity=%s' % (ident[:3], ent[:4]))
    except Exception as e:
        rec('ident-entity', False, repr(e)[:160])

    # child_env（最小环境）
    node = None
    for d in os.environ.get('PATH', '').split(os.pathsep):
        p = P(d) / 'node.exe'
        if p.is_file(): node = p; break
    if node:
        print('--- icacls node ---\n' + subprocess.run(['icacls', str(node)], capture_output=True, text=True).stdout[:1500])
        try:
            ce = portable.child_env(node)
            rec('child_env', ('SYSTEMROOT' in ce or 'WINDIR' in ce) and 'PATH' in ce and 'HOME' not in ce,
                'child_env keys=' + ','.join(sorted(ce))[:200])
        except Exception as e:
            rec('child_env', False, repr(e)[:160])
        try:
            v = portable.node_ok(node)
            rec('node_ok', str(v).startswith('v'), 'node_ok → ' + str(v))
        except ValueError as e:
            if 'Node 可被其他主体写入' in str(e):
                rec('node_ok-env-expected', True, 'P2-4 环境事实期望项：runner node.exe ACL 含 Authenticated Users:(I)(M) → 守卫正确拒绝（不计失败）')
            else:
                rec('node_ok', False, repr(e)[:160])
        except Exception as e:
            rec('node_ok', False, repr(e)[:160])
    else:
        rec('child_env', False, 'runner 上没找到 node.exe（setup-node 未生效）')

    out = {'task': 'W1830', 'item': 'A15', 'kind': 'portable-win', 'python': sys.version.split()[0],
           'results': RESULTS, 'ok': all(x['ok'] for x in RESULTS)}
    p = ROOT / ('a15-result-portable-%s.json' % sys.version.split()[0])
    p.write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print('A15_PORTABLE', 'PASS' if out['ok'] else 'FAIL', '%d/%d' % (sum(1 for x in RESULTS if x['ok']), len(RESULTS)))
    return 0 if out['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
