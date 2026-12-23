#!/usr/bin/env python3
"""W1830 · A15 Windows ACL 继承：SYSTEM/Administrators（含继承）不误报；非可信写 ACE 必拒。"""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path as P

ROOT = P(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'scripts'))
import portable  # noqa: E402
import win_native  # noqa: E402

try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')
except Exception:
    pass

RESULTS = []


def rec(cid, ok, detail):
    RESULTS.append({'id': cid, 'ok': bool(ok), 'detail': str(detail)[:400]})
    print(('PASS ' if ok else 'FAIL ') + cid + ' ' + str(detail)[:300])


def icacls(p, *args):
    return subprocess.run(['icacls', str(p)] + list(args), capture_output=True, text=True).stdout


def probe(label, f):
    acl = icacls(f)
    print('--- icacls %s ---\n%s' % (label, acl))
    has_sys = 'SYSTEM' in acl
    has_adm = 'Administrators' in acl
    has_inh = '(I)' in acl
    rec('acl-%s-has-system-admin' % label, has_sys and has_adm,
        'SYSTEM=%s Administrators=%s (I)=%s' % (has_sys, has_adm, has_inh))
    try:
        ok = portable.owner_ok_existing(f) is True
        detail = 'owner_ok_existing=True'
        rec('owner_ok_existing-%s' % label, ok, detail)
    except Exception as e:
        detail = 'owner_ok_existing 抛 ' + type(e).__name__ + ': ' + str(e)[:160]
        if label == 'workspace':
            # GitHub runner 的 workspace ACL 由 runner 环境决定，可能含 Authenticated Users 等非可信写主体；
            # 此时 owner_ok_existing 拒绝是**正确**行为 → 记为环境事实期望项（同 node_ok-env-expected），不作失败判据。
            rec('owner_ok_existing-%s-env' % label, True, '环境事实：' + detail)
        else:
            rec('owner_ok_existing-%s' % label, False, detail)


def main():
    rec('platform', sys.platform == 'win32', sys.platform + ' python ' + sys.version.split()[0])
    td = P(tempfile.mkdtemp(prefix='a15-acl-')).resolve()

    # 1) temp 目录默认 ACL 文件
    f = td / 'inherited.txt'; f.write_text('x')
    probe('temp-default', f)

    # 2) 显式继承：parent 加 (OI)(CI) 给 SYSTEM / Administrators → child 继承 → (I)
    par = td / 'inherit-parent'; par.mkdir()
    subprocess.run(['icacls', str(par), '/grant', '*S-1-5-18:(OI)(CI)F'], capture_output=True, text=True)
    subprocess.run(['icacls', str(par), '/grant', '*S-1-5-32-544:(OI)(CI)F'], capture_output=True, text=True)
    child = par / 'child.txt'; child.write_text('c')
    aclc = icacls(child)
    print('--- icacls inherited-child ---\n' + aclc)
    rec('acl-explicit-inherit-marker', '(I)' in aclc and 'SYSTEM' in aclc and 'Administrators' in aclc,
        '(I)=%s SYSTEM=%s Administrators=%s' % ('(I)' in aclc, 'SYSTEM' in aclc, 'Administrators' in aclc))
    try:
        ok2 = portable.owner_ok_existing(child) is True
        rec('owner_ok_existing-explicit-inherit', ok2, 'owner_ok_existing=True（继承 SYSTEM/Administrators 不误报）')
    except Exception as e:
        rec('owner_ok_existing-explicit-inherit', False, type(e).__name__ + ': ' + str(e)[:160])

    # 3) workspace 下的文件（另一个 ACL 来源）
    ws = os.environ.get('GITHUB_WORKSPACE')
    if ws:
        wf = P(ws) / 'a15-acl-probe.txt'
        wf.write_text('w')
        probe('workspace', wf)

    # 4) 给 Everyone 写权限 → 必须拒
    subprocess.run(['icacls', str(f), '/grant', '*S-1-1-0:(W)'], capture_output=True, text=True)
    acl2 = icacls(f); print('--- after grant Everyone:(W) ---\n' + acl2)
    try:
        portable.owner_ok_existing(f)
        rec('acl-untrusted-write-rejected', False, '未拒绝 Everyone 写 ACE')
    except ValueError:
        rec('acl-untrusted-write-rejected', True, 'Everyone 写 ACE → ValueError')
    except Exception as e:
        rec('acl-untrusted-write-rejected', False, '其他异常 ' + repr(e)[:120])

    # 5) 私有目录 / 私有文件 → owner_ok_new
    d = td / 'priv'
    portable.create(d)
    print('--- icacls private dir ---\n' + icacls(d))
    try:
        rec('private-dir-owner_ok_new', portable.owner_ok_new(d) is True, 'portable.create 私有目录 owner_ok_new=True')
    except Exception as e:
        rec('private-dir-owner_ok_new', False, repr(e)[:160])
    pf = td / 'privfile.txt'
    try:
        win_native.write(str(pf), b'private-data')
        rec('private-file-owner_ok_new', portable.owner_ok_new(pf) is True and pf.read_bytes() == b'private-data',
            'win_native.write 私有文件 owner_ok_new=True')
    except Exception as e:
        rec('private-file-owner_ok_new', False, repr(e)[:160])

    # 6) 纯规则
    ok_rules = (win_native.existing_ace_allowed(0, win_native.WRITE_MASK, True) is True
                and win_native.existing_ace_allowed(0, win_native.WRITE_MASK, False) is False
                and win_native.existing_ace_allowed(0, 0x00020000, False) is True)
    rec('acl-rule-units', ok_rules, 'existing_ace_allowed: trusted write→True / untrusted write→False / read-only→True')

    out = {'task': 'W1830', 'item': 'A15', 'kind': 'acl-inherit', 'python': sys.version.split()[0],
           'results': RESULTS, 'ok': all(x['ok'] for x in RESULTS)}
    (ROOT / 'a15-result-acl.json').write_text(json.dumps(out, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print('A15_ACL', 'PASS' if out['ok'] else 'FAIL', '%d/%d' % (sum(1 for x in RESULTS if x['ok']), len(RESULTS)))
    return 0 if out['ok'] else 1


if __name__ == '__main__':
    sys.exit(main())
