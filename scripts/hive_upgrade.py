"""老用户升级引擎（dsbot-hive 2.10.2 · 缺口 1）。

职责：源版本识别、三方判定（O 旧官方 / L 本机 / N 新官方）、受保护核心件与两级校验、
登记与状态机、交换与回退、同版补漏、运行态门禁、旧 hive-order.json 只读兼容校验。
所有结论由本程序输出固定结构，调用方只转述。全程 fail-closed：任何异常一律保留现场、不写入。
"""
import os, sys, json, hashlib, stat, shutil, tempfile, re, platform, contextlib
from pathlib import Path as P

sys.path.insert(0, str(P(__file__).resolve().parent))
import portable

HOME = P.home().resolve()
HIVE = HOME / '.dsbot-hive'
ORDERS = HIVE / 'orders'
BACKUPS = HIVE / 'backups'
OFFICIAL = 'https://github.com/OldBulls/dsbot-hive'

def sha(b): return hashlib.sha256(b).hexdigest()
def digest(v): return sha(json.dumps(v, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode())
def check(ok, msg='现场或来源待核，保留原状，禁止重发'):
    if not ok: raise ValueError(msg)

def read_regular(p):
    """只读普通单链接文件，拒绝链接/多链接/越权。"""
    p = P(p)
    st = p.lstat()
    check(stat.S_ISREG(st.st_mode) and st.st_nlink == 1, '文件实体异常')
    portable.owner_ok_existing(p)
    return p.read_bytes()

def load_json(p):
    return json.loads(read_regular(p))

# ---- 受保护核心件白名单（设计 1.4）：合并后必须逐字节等于 N ----
PROTECTED_ROOT = ('SKILL.md', 'package.json', 'index.mjs', 'cordis.patch.yml',
                  'versions.manifest.json', 'SKILL.lock')
PROTECTED_SCRIPTS = ('hive.py', 'hive.sh', 'hive.ps1', 'hive_upgrade.py', 'hive-handoff.py',
                     'hive-check.mjs', 'portable.py', 'unix_native.py', 'win_native.py',
                     'update.mjs', 'upgrade-inventory.json', 'install-skills.mjs', 'skill-guard.mjs',
                     'install-workbench.mjs', 'upgrade-workbench.mjs', 'state-ctl.mjs',
                     'state-ctl.sh', 'state-ctl.ps1', 'preflight.mjs')
PROTECTED_LIB = ('upgrade-coverage.mjs', 'bundled-router.mjs', 'paths.mjs')
PROTECTED_DIRS = ('templates/skill-orchestrator', 'templates/zh-draft-polish', 'templates/yt-dlp-watch')

def protected_paths(manifest_files):
    """返回本次清单中属于受保护核心件的相对路径集合。目录按前缀匹配。"""
    out = set()
    for k in manifest_files:
        parts = P(k).parts
        if len(parts) == 1 and parts[0] in PROTECTED_ROOT: out.add(k)
        elif len(parts) == 2 and parts[0] == 'scripts' and parts[1] in PROTECTED_SCRIPTS: out.add(k)
        elif len(parts) == 3 and parts[:2] == ('scripts', 'lib') and parts[2] in PROTECTED_LIB: out.add(k)
        if k == 'templates/workbench-shell/core-manifest.json': out.add(k)
        for d in PROTECTED_DIRS:
            if k == d or k.startswith(d + '/'): out.add(k)
    return out

# ---- 源版本识别（设计 1.3）：O 的确定 ----
IDENTIFY_BASE = ('package.json', 'index.mjs', 'cordis.patch.yml', 'versions.manifest.json')

def identify_files(version):
    """识别集合：基础四件 + 版本专属件。"""
    extra = []
    if version != '2.9.1': extra.append('scripts/upgrade-inventory.json')
    if version == '2.9.1': extra.append('scripts/update.mjs')
    return list(IDENTIFY_BASE) + extra

def identify_source(skill_dir, stable, baselines):
    """在 upgrade_from × {public,plugin} 中找唯一候选为源版本 O。
    返回 (version, group, baseline_files) 或 None（无法唯一确认）。
    baseline_files 为 {相对路径: sha256}。"""
    skill_dir = P(skill_dir)
    candidates = []
    for version in stable.get('upgrade_from', []):
        b = baselines.get(version, {})
        for group in ('public', 'plugin'):
            entry = b.get(group)
            if not entry: continue
            # 基线引用形如 ["objects/baselines/<v>-<g>.json", "<sha256>"]，此处用已加载的基线内容。
            base = b.get('_' + group)  # 调用方注入已解析的 {path:sha}
            if not isinstance(base, dict): continue
            try:
                pkg = json.loads(read_regular(skill_dir / 'package.json'))
            except Exception:
                return None
            if pkg.get('version') != version: continue
            ids = identify_files(version)
            ok = True
            for k in ids:
                if k not in base: ok = False; break
                p = skill_dir / k
                if not p.is_file() or p.is_symlink(): ok = False; break
                if sha(read_regular(p)) != base[k]: ok = False; break
            if not ok: continue
            candidates.append((version, group, base))
    if len(candidates) > 1:
        # 2.9.1 的 public/plugin 基线清单逐字节相同（校验要求两组 old 一致），同版同清单只算一个候选。
        uniq = {}
        for v, g, bf in candidates: uniq.setdefault((v, tuple(sorted(bf.items()))), (v, g, bf))
        candidates = list(uniq.values())
    if len(candidates) != 1: return None
    return candidates[0]

# ---- 三方判定（设计 1.4）----
# 对单个文件返回 (结论, 合并取值)。O/L/N 为 bytes 或 None（None 表示不存在）。
def classify(role, o, l, n):
    """role 未用（保留签名供审计追溯）；返回 (verdict, value)。
    verdict ∈ {不变, 官方更新, 个人修改, 已一致, 冲突, 个人删除,
               个人删除但官方已更新, 新增, 个人新增, 同名冲突, 官方移除, 异常}"""
    if o is None:
        if n is None and l is None: return ('不变', None)
        if n is None and l is not None: return ('个人新增', l)
        if n is not None and l is None: return ('新增', n)
        # n 有、l 有
        return ('已一致', l) if l == n else ('同名冲突', None)
    # o 有
    if n is None:
        if l == o: return ('官方移除', None)       # L=O 时移入备份
        return ('官方移除', l)                       # L≠O 保留并标孤立
    # o 有、n 有
    if l is None:
        return ('个人删除', None) if n == o else ('个人删除但官方已更新', None)
    if l == o: return ('官方更新', n) if n != o else ('不变', l)
    # l≠o
    if n == o: return ('个人修改', l)
    if l == n: return ('已一致', l)
    return ('冲突', None)

CONFLICT_VERDICTS = {'冲突', '个人删除但官方已更新', '同名冲突'}

def plan_summary(plan):
    """只读预演的可序列化摘要（不携带 bytes）。"""
    counts = {}
    for d in plan['决定表'].values(): counts[d['结论']] = counts.get(d['结论'], 0) + 1
    return {'源版本': plan['源版本'], '组': plan['组'], '目标版本': plan['目标版本'],
            '冲突': plan['冲突'], '硬冲突': plan['硬冲突'], '运行态占用': plan['运行态占用'],
            '受保护件数': len(plan['受保护件']), '结论统计': counts, '计划摘要': plan['计划摘要']}

def _decisions_digest(decisions):
    """决定表的可序列化摘要：bytes 取值改为其 sha256。"""
    rep = {k: {'结论': v['结论'], '哈希': None if v['取值'] is None else sha(v['取值'])}
           for k, v in decisions.items()}
    return digest(rep)

def _decision_list(decisions):
    """决定表清单（可 JSON 存进登记）：结论 + 取值哈希。供同版补漏读取。"""
    return {k: {'结论': d['结论'], '取值哈希': None if d['取值'] is None else sha(d['取值'])}
            for k, d in decisions.items()}

def classify_all(o_files, l_files, n_files, protected):
    """逐件三方判定，返回决定表 {path: {结论, 取值(None=不落), 来源}}。
    受保护核心件一旦不满足“合并后=N”即整体冲突。"""
    decisions = {}
    hard_conflict = False
    for k in sorted(set(o_files) | set(l_files) | set(n_files)):
        o = o_files.get(k); l = l_files.get(k); n = n_files.get(k)
        verdict, value = classify(k, o, l, n)
        if k in protected and value != n:
            # 受保护核心件必须取 N；个人改过/删过即冲突
            verdict = '冲突'; value = None
            hard_conflict = True
        decisions[k] = {'结论': verdict, '取值': value}
    return decisions, hard_conflict

def merged_tree(decisions, o_files, l_files, n_files):
    """按决定表生成合并目录内容 {path: bytes|None}。None 表示不落盘。"""
    out = {}
    for k, d in decisions.items():
        v = d['取值']
        if v is None:
            if d['结论'] == '官方移除': out[k] = None
            continue
        out[k] = v
    return out

# ---- 两级校验（设计 1.4）----
def verify_clean_new(n_dir, root, node, legacy=False):
    """第一级：纯净新版原样展开后跑原版 hive-check（96 能力行）与 skill-guard 自检。
    2.9.1 旧基线没有 scripts/hive-check.mjs（只有 skill-guard）：仅回退到该旧版时
    由调用方传 legacy=True，存在才跑 hive-check，仍必跑 skill-guard；新版默认缺件即拒。
    仅做只读校验，返回 True 或抛异常。"""
    import subprocess as sp
    n_dir = P(n_dir)
    env = portable.child_env(node)
    hc = n_dir / 'scripts/hive-check.mjs'
    if hc.is_file() or not legacy:
        check(hc.is_file(), '纯净新版缺少能力自检脚本 scripts/hive-check.mjs')
        r = sp.run([str(node), str(hc), str(n_dir)],
                   env=env, stdin=sp.DEVNULL, stdout=sp.PIPE, stderr=sp.PIPE, timeout=120)
        check(r.returncode == 0, '纯净新版能力自检未通过')
    g = sp.run([str(node), str(n_dir / 'scripts/skill-guard.mjs'), '--self-check'],
               env=env, cwd=str(n_dir), stdin=sp.DEVNULL, stdout=sp.PIPE, stderr=sp.PIPE, timeout=120)
    check(g.returncode == 0, '纯净新版技能门禁自检未通过')
    return True

def verify_merged(n_dir, merged_dir, decisions, protected):
    """第二级：合并目录逐项核对。白名单件=N、决定取N件=N、保留L件属性合法、无决定表外文件。"""
    n_dir = P(n_dir); merged = P(merged_dir)
    # 白名单件全部等于 N
    for k in protected:
        np = n_dir / k
        if not np.is_file(): continue
        mp = merged / k
        check(mp.is_file() and not mp.is_symlink() and mp.read_bytes() == np.read_bytes(),
              '受保护核心件与新版不符：' + k)
    # 决定表逐项
    for k, d in decisions.items():
        mp = merged / k
        if d['取值'] is None:
            if d['结论'] == '官方移除':
                check(not mp.exists(), '官方移除件仍存在：' + k)
            continue
        check(mp.is_file() and not mp.is_symlink(), '决定落盘件缺失：' + k)
        st = mp.lstat()
        check(st.st_nlink == 1 and stat.S_IMODE(st.st_mode) in (0o600, 0o700),
              '保留件权限异常：' + k)
        if d['结论'] in ('官方更新', '新增', '已一致', '不变') or k in protected:
            check(mp.read_bytes() == d['取值'], '决定取值不符：' + k)
    # 树里没有决定表之外的文件
    for p in merged.rglob('*'):
        if p.is_file():
            k = str(p.relative_to(merged))
            check(k in decisions, '合并目录含决定表外文件：' + k)
    return True

# ---- 登记与状态机（设计 1.6）----
TERMINAL = ('完成', '终局拒绝', '已回滚')
NONTERMINAL_ORDERS = ('预演', '确认', '准备', '已备份', '已暂存', '已移走旧版',
                      '已提交', '冻结', '待核')

def ensure_orders():
    if sys.platform=='win32':
        portable.ensure_private_dir(HIVE); portable.ensure_private_dir(ORDERS)
        return ORDERS
    if not ORDERS.exists():
        HIVE.mkdir(mode=0o700, parents=True, exist_ok=True)
        ORDERS.mkdir(mode=0o700)
        portable.sync_dir(HIVE)
    portable.owner_ok_new(ORDERS)
    return ORDERS

def legacy_pending():
    """扫描旧 .hive-order-*.pending / .workbench-order-*.pending 线索。"""
    if not HIVE.exists(): return []
    found = []
    for p in HIVE.iterdir():
        if p.name.startswith(('.hive-order-', '.workbench-order-')) and p.name.endswith('.pending'):
            found.append(p.name)
    return found

def row_channel(row):
    """订单通道（旧行没有 通道 字段，按版本推断：含 -preview. 视为 preview，否则 stable）。"""
    return row.get('通道') or ('preview' if '-preview.' in str(row.get('版本', '')) else 'stable')


def load_orders(channel=None):
    """返回 {原号: 操作记录}。orders/<版本>.json 是操作列表（list）。"""
    if not ORDERS.exists(): return {}
    out = {}
    for p in sorted(ORDERS.glob('*.json')):
        try:
            obj = load_json(p)
        except Exception:
            check(False, '登记文件损坏：' + p.name)
        rows = obj if isinstance(obj, list) else ([obj] if isinstance(obj, dict) else None)
        check(isinstance(rows, list), '登记结构异常：' + p.name)
        for row in rows:
            if isinstance(row, dict) and '原号' in row:
                if channel is not None and row_channel(row) != channel: continue
                out[row['原号']] = row
    return out

def order_id(version, kind, seq, plan_digest, entity_id):
    """原号 = 目标版本+类型+序号+计划摘要+实体身份 的摘要。序号全局递增。"""
    return digest([version, kind, seq, plan_digest, entity_id])

def scan_pending():
    """全局未决互斥：orders 非终态 + 旧 pending + 旧 hive-order + workbench-order 非终态。
    返回未决线索描述列表（空表示可新建）。"""
    pending = []
    for oid, row in load_orders().items():
        if row.get('子状态') not in TERMINAL:
            pending.append('orders/' + oid)
    for name in legacy_pending():
        pending.append(name)
    # 旧 hive-order.json（2.10.x）走独立只读兼容校验
    old = HIVE / 'hive-order.json'
    if old.exists():
        if not legacy_compatible(old):
            pending.append('hive-order.json（兼容校验未过）')
    wb = HIVE / 'workbench-order.json'
    if wb.exists():
        try:
            row = load_json(wb)
            if row.get('进度') in ('原号待核', '技能待核', '待宿主核验'):
                pending.append('workbench-order.json（非终态）')
        except Exception:
            pending.append('workbench-order.json（损坏）')
    return pending

def legacy_compatible(old, expected_version=None, expected_manifest=None):
    """旧 hive-order.json 只读兼容校验：不查 proofs/，只核三项。
    ① 无残留 .hive-order-*.pending；② 权限合规、JSON 合法、无终局拒绝/未完成异常；
    ③ 记录版本与制品清单与识别出的源版本一致（给了期望值时核对）。"""
    old = P(old)
    if legacy_pending(): return False
    st = old.lstat()
    if not (stat.S_ISREG(st.st_mode) and st.st_nlink == 1 and
            stat.S_IMODE(st.st_mode) == 0o600): return False
    try:
        portable.owner_ok_existing(old)
        row = json.loads(read_regular(old))
    except Exception:
        return False
    if not isinstance(row, dict): return False
    if row.get('进度') in ('拒绝', '失败') or row.get('代') is None and row.get('进度') == '技能待核':
        return False
    if expected_version is not None and row.get('版本') != expected_version: return False
    if expected_manifest is not None and row.get('摘要') != expected_manifest and row.get('包') != expected_manifest:
        return False
    return True

def new_order(version, kind, plan_digest, entity_id, decisions_digest, note=None, channel='stable', manifest_sha=None):
    """在全局锁内新建操作登记。返回 (原号, 记录)。序号全局递增。"""
    ensure_orders()
    pending = scan_pending()
    check(not pending, '存在未决线索，只可查回与 resolve：' + '、'.join(pending))
    rows = load_orders()
    seq = max((r.get('序号', 0) for r in rows.values()), default=0) + 1
    oid = order_id(version, kind, seq, plan_digest, entity_id)
    check(oid not in rows, '同号操作已存在，禁止重发')
    row = dict(原号=oid, 版本=version, 类型=kind, 序号=seq, 计划摘要=plan_digest,
               决定表摘要=decisions_digest, 子状态='确认', 实体身份=entity_id,
               通道=channel)
    if manifest_sha: row['清单摘要'] = manifest_sha
    if note: row['备注'] = note
    path = ORDERS / (version + '.json')
    # 同一目标版本的 orders 文件可容纳多条操作，按序号追加；这里用 list 结构。
    if path.exists():
        cur = load_json(path)
        check(isinstance(cur, list), '登记结构异常')
        same = [r for r in cur if r.get('计划摘要') == plan_digest and r.get('类型') == kind
                and r.get('子状态') != '已回滚']
        if same:
            last = max(cur, key=lambda r: r.get('序号', 0))
            check(last.get('类型') == '回退' and last.get('子状态') == '完成', '同计划同类型操作只允许查回')
        cur.append(row)
    else:
        cur = [row]
    data = json.dumps(cur, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()
    tmp = _write_tmp(path.name, data)
    if sys.platform=='win32':
        os.replace(ORDERS / tmp, path); portable.sync_dir(ORDERS)
    elif path.exists():
        os.replace(ORDERS / tmp, path)
        fd = os.open(ORDERS, os.O_RDONLY | getattr(os, 'O_DIRECTORY', 0))
        try: os.fsync(fd)
        finally: os.close(fd)
    else:
        portable.publish_file(tmp, path.name, dir_fd=_orders_fd())
    return oid, row

def _orders_fd():
    if sys.platform=='win32': return None
    return os.open(ORDERS, os.O_RDONLY | getattr(os, 'O_DIRECTORY', 0) | getattr(os, 'O_NOFOLLOW', 0))

def _write_tmp(name, data):
    tmp = ORDERS / ('.tmp-' + name)
    try: os.unlink(tmp)
    except FileNotFoundError: pass
    if sys.platform=='win32':
        # write_exclusive 已 WriteFile(完整 data) 并把文件指针放到 EOF —— 不能再 os.write 否则写两份。
        fd = portable.native.write_exclusive(str(tmp), data)
        try:
            os.fsync(fd); portable.owner_ok_new(fd)
        finally:
            os.close(fd)
        return tmp.name
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, 'O_NOFOLLOW', 0), 0o600)
    try:
        os.write(fd, data); os.fsync(fd)
    finally:
        os.close(fd)
    return tmp.name

# ---- 查回与状态转移 ----
def readback(order=None, channel=None):
    """无参返回全局序号最大的终态操作；给定原号返回该操作。结论四态。
    给定 channel 时只在该通道的订单里找（跨通道原号拒绝）。"""
    rows = load_orders(channel)
    if order is None:
        terminal = [r for r in rows.values() if r.get('子状态') in TERMINAL]
        if not terminal: return dict(状态='无终态操作', 操作=[])
        row = max(terminal, key=lambda r: r.get('序号', 0))
    else:
        row = rows.get(order)
        if row is None:
            return dict(状态='原号不存在（跨通道或不存在）' if channel is not None else '原号不存在', 原号=order)
    st = row.get('子状态')
    if st == '完成': status = '已提交'
    elif st == '终局拒绝': status = '终局拒绝'
    elif st == '已回滚': status = '已回滚'
    elif st == '冻结': status = '冻结，请用 resolve ' + row['原号']
    else: status = '在途无终局'
    return dict(状态=status, 操作=row)

def advance(order, to_state):
    """推进子状态。仅允许设计规定的转移。"""
    rows = load_orders()
    row = rows.get(order)
    check(row is not None, '原号不存在')
    cur = row.get('子状态')
    allowed = {
        '确认': ('准备', '终局拒绝'),
        '准备': ('已备份', '终局拒绝'),
        '已备份': ('已暂存', '终局拒绝'),
        '已暂存': ('已移走旧版', '已提交', '终局拒绝'),
        '已移走旧版': ('已提交', '已回滚', '冻结'),
        '已提交': ('完成',),
        '冻结': ('已回滚', '完成'),
    }
    check(to_state in allowed.get(cur, ()), '非法状态转移：' + cur + '→' + to_state)
    row['子状态'] = to_state
    save_order(row)
    return row

def save_order(row):
    """更新已有 orders 文件：写临时件 + os.replace 原子替换 + 目录 fsync。"""
    rows = load_orders()
    rows[row['原号']] = row
    version = row['版本']
    path = ORDERS / (version + '.json')
    grouped = [r for r in rows.values() if r['版本'] == version]
    grouped.sort(key=lambda r: r.get('序号', 0))
    data = json.dumps(grouped, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()
    tmp = _write_tmp(path.name, data)
    os.replace(ORDERS / tmp, path)
    if sys.platform=='win32':
        portable.sync_dir(ORDERS)
    else:
        fd = os.open(ORDERS, os.O_RDONLY | getattr(os, 'O_DIRECTORY', 0))
        try: os.fsync(fd)
        finally: os.close(fd)

def resolve(order, skill_dir):
    """冻结重新判定：现场与提交前一致记已回滚；与提交后一致记完成；否则保持冻结。"""
    rows = load_orders()
    row = rows.get(order)
    check(row is not None and row.get('子状态') == '冻结', '仅冻结操作可 resolve')
    skill_dir = P(skill_dir)
    ident_now = portable.entity(skill_dir) if skill_dir.exists() else None
    before = row.get('提交前实体')
    after = row.get('提交后实体')
    if before is not None and ident_now == before:
        return advance(order, '已回滚')
    if after is not None and ident_now == after:
        return advance(order, '完成')
    return row  # 都不一致：保持冻结并列出实体

# ---- 运行态门禁（设计 1.7）----
def runtime_busy(skill_dir, workbench_dir=None):
    """交换前检查运行态占用。返回占用描述或 None。"""
    skill_dir = P(skill_dir)
    if workbench_dir is not None:
        w = P(workbench_dir)
        if (w / '运行中.json').exists(): return '工作台运行中.json 存在'
    if sys.platform == 'darwin':
        import subprocess as sp
        r = sp.run(['/usr/sbin/lsof', '-t', '+D', str(skill_dir)],
                   stdout=sp.PIPE, stderr=sp.DEVNULL, timeout=30)
        if r.stdout.strip(): return '技能目录被进程占用'
    elif sys.platform.startswith('linux'):
        import glob as g
        ids = set()
        for pat in ('/proc/[0-9]*/cwd', '/proc/[0-9]*/fd/*', '/proc/[0-9]*/maps'):
            for p in g.glob(pat):
                try:
                    target = os.readlink(p) if p.endswith(('cwd',)) or '/fd/' in p else P(p).read_text()[:4096]
                except Exception: continue
                if str(skill_dir) in target:
                    ids.add(p.split('/')[2])
        if ids: return '技能目录被进程占用：' + ','.join(sorted(ids))
    # Windows：以第一步改名是否因占用失败为判据，不在此静态检测
    return None

# ---- 交换与回退（设计 1.7）----
def swap_with_rollback(order, stage, skill_dir, backup_dir):
    """交换技能目录。macOS/Linux 用 portable.swap；Windows 两步交换带回滚子状态机。"""
    stage = P(stage); skill_dir = P(skill_dir); backup_dir = P(backup_dir)
    busy = runtime_busy(skill_dir)
    check(not busy, '请先停止工作台或相关程序后重发原句：' + str(busy))
    row = load_orders().get(order)
    check(row is not None, '原号不存在')
    before = portable.entity(skill_dir) if skill_dir.exists() else None
    if before is not None:
        row = load_orders().get(order); row['提交前实体'] = before; save_order(row)
    if sys.platform == 'win32':
        # 第一步：移走旧版。先记录旧位实体，再改名，成功后推进子状态。
        portable.rename_noreplace(os.fsencode(skill_dir), os.fsencode(backup_dir))
        old_ent = portable.entity(backup_dir)
        row = load_orders().get(order); row['旧位实体'] = old_ent; save_order(row)
        advance(order, '已移走旧版')
        try:
            portable.rename_noreplace(os.fsencode(stage), os.fsencode(skill_dir))
        except Exception:
            # 第二步失败：原名空缺且旧位实体一致则还原；否则冻结。
            if not skill_dir.exists() and portable.entity(backup_dir) == old_ent:
                portable.rename_noreplace(os.fsencode(backup_dir), os.fsencode(skill_dir))
                advance(order, '已回滚')
                return '已回滚'
            row = load_orders().get(order); row['子状态'] = '冻结'; save_order(row)
            return '冻结'
        after = portable.entity(skill_dir)
    else:
        portable.swap(os.fsencode(stage), os.fsencode(skill_dir))
        after = portable.entity(skill_dir)
    row = load_orders().get(order)
    row['提交前实体'] = before; row['提交后实体'] = after
    save_order(row)
    advance(order, '已提交')
    advance(order, '完成')
    return '完成'

# ---- 同版补漏（设计 1.5）----
def repair_candidates(skill_dir, decisions, official_files):
    """同版补漏：仅列决定表要求落盘而当前缺失的官方路径。个人删除项不列。"""
    skill_dir = P(skill_dir)
    out = []
    for k, d in decisions.items():
        if d['结论'] in ('个人删除', '个人删除但官方已更新', '官方移除'): continue
        if d['取值'] is None: continue
        p = skill_dir / k
        if not p.is_file():
            lost_personal = d['结论'] == '个人修改'
            out.append(dict(路径=k, 原结论=d['结论'], 原个人修改已丢失=lost_personal))
    return out

# ---- 顶层编排：加载发行层基线与新版 N ----
def load_baselines(root, stable):
    """按 stable.json 的 baselines 引用加载并校验三版本×两组的官方文件清单。
    返回 {version: {group: {path: sha}, ...}}。root 为发行层根（含 objects/）。"""
    root = P(root)
    out = {}
    for version, groups in stable.get('baselines', {}).items():
        out[version] = {}
        for group, ref in groups.items():
            rel, want = ref
            p = root / rel
            check(p.is_file() and not p.is_symlink(), '基线缺失：' + rel)
            raw = read_regular(p)
            check(sha(raw) == want, '基线摘要不符：' + rel)
            obj = json.loads(raw)
            check(obj.get('version') == version and obj.get('group') == group,
                  '基线版本/组不符：' + rel)
            files = obj.get('public')
            check(isinstance(files, dict) and files, '基线文件清单异常：' + rel)
            out[version][group] = dict(files)
            out[version]['_' + group] = dict(files)
    return out

def _unpack_bundle(braw, group):
    """bundle tar -> <group>.json meta -> archive（prefix 去前缀），并校验 meta['public']。"""
    import tarfile, io
    with tarfile.open(fileobj=io.BytesIO(braw)) as t:
        try: mraw = t.extractfile(group + '.json').read()
        except KeyError: check(False, 'bundle 缺 ' + group + '.json')
        meta = json.loads(mraw)
        arc = t.extractfile(meta['archive']).read()
    check(sha(arc) == meta['sha256'], '归档摘要不符')
    prefix = meta.get('prefix', '')
    files = {}
    with tarfile.open(fileobj=io.BytesIO(arc)) as t:
        for f in t:
            if not f.isfile(): continue
            k = f.name.removeprefix(prefix)
            check(k and '..' not in P(k).parts and not P(k).is_absolute(), '归档含非法路径')
            files[k] = t.extractfile(f).read()
    check({k: sha(v) for k, v in files.items()} == meta['public'], '制品清单不符')
    return files

def load_new_release(root, stable, group, objects_prefix='objects/'):
    """从 objects（或 objects/preview/）展开新版 N：bundle tar -> <group>.json -> archive -> zip 补丁 -> 校验。"""
    import zipfile
    root = P(root)
    want = None
    for h, row in stable['artifacts'].items():
        if row[1] == group: want = (h, row); break
    check(want is not None, '新版无对应组制品')
    h, row = want
    node_record, grp, tar_sha, zip_sha, arc_sha = row
    bundle = root / objects_prefix / (tar_sha + '.tar')
    check(bundle.is_file(), '新版 tar 缺失')
    braw = read_regular(bundle)
    check(sha(braw) == tar_sha, '新版 tar 摘要不符')
    files = _unpack_bundle(braw, group)
    zp = root / objects_prefix / (zip_sha + '.zip')
    if not zp.is_file(): zp = root / 'objects' / (zip_sha + '.zip')
    if zp.is_file():
        zraw = read_regular(zp)
        check(sha(zraw) == zip_sha, '新版 zip 摘要不符')
        with zipfile.ZipFile(__import__('io').BytesIO(zraw)) as z:
            for k in z.namelist():
                check(k in files, 'zip 覆盖件不在 tar 内：' + k)
                files[k] = z.read(k)
    return files

def load_old_release(root, stable, version, group):
    """从基线 objects 加载源版本该组的真实 O 字节（设计 1.1）。不得用 L 冒充 O。"""
    import tarfile, io
    root = P(root)
    ref = stable['baselines'][version][group]
    raw = read_regular(root / ref[0])
    check(sha(raw) == ref[1], '基线摘要不符')
    doc = json.loads(raw)
    if 'source_tar_sha256' in doc:
        bundle = root / 'objects' / (doc['source_tar_sha256'] + '.tar')
        check(bundle.is_file(), '旧版 bundle 缺失')
        braw = read_regular(bundle)
        check(sha(braw) == doc['source_tar_sha256'], '旧版 bundle 摘要不符')
        files = _unpack_bundle(braw, group)
    elif 'source_archive_sha256' in doc:
        arcp = root / '证据' / '归档' / ('v' + version + '.tar.gz')
        check(arcp.is_file(), '旧版归档缺失')
        araw = read_regular(arcp)
        check(sha(araw) == doc['source_archive_sha256'], '旧版归档摘要不符')
        files = {}
        with tarfile.open(fileobj=io.BytesIO(araw)) as t:
            for f in t:
                if not f.isfile(): continue
                k = f.name.split('/', 1)[1] if '/' in f.name else f.name
                files[k] = t.extractfile(f).read()
    else:
        check(False, '基线无源归档字段，不得以 L 冒充 O')
    check({k: sha(v) for k, v in files.items()} == doc['public'], '旧版字节与基线清单不符')
    return files

def local_files(skill_dir):
    """读取本机技能目录现状 L：{path: bytes}，拒绝链接/多链接/越权。"""
    skill_dir = P(skill_dir)
    out = {}
    for p in skill_dir.rglob('*'):
        if p.is_symlink(): check(False, '本机技能含链接，保留现场')
        if p.is_file():
            k = str(p.relative_to(skill_dir))
            out[k] = read_regular(p)
    return out

def plan_upgrade(skill_dir, root, stable, node, workbench_dir=None, channel='stable', manifest=None):
    """完整升级预演：识别 O、加载 N、三方判定、门禁、返回固定结论（只读）。"""
    man = manifest or stable
    baselines = load_baselines(root, stable)
    if man is not stable:
        for _v, _g in load_baselines(root, man).items():
            baselines.setdefault(_v, {}).update(_g)
    ident = identify_source(skill_dir, man, baselines)
    check(ident is not None, '源版本无法唯一确认，保留原状')
    version, group, o_files = ident
    n_files = load_new_release(root, man, group, _prefix_of(man))
    l_files = local_files(skill_dir)
    _bl = dict(stable.get('baselines') or {})
    if man is not stable:
        for _vv, _gg in (man.get('baselines') or {}).items():
            _bl.setdefault(_vv, {}).update(_gg)
    o = load_old_release(root, {'baselines': _bl}, version, group)   # 真实旧官方版 O 字节（不得用 L 冒充）
    n = n_files
    prot = protected_paths(set(o_files) | set(n_files))
    decisions, hard = classify_all(o, l_files, n, prot)
    _clean = _stage_new(root, man, group, _prefix_of(man))
    try: verify_clean_new(_clean, root, node)
    finally: shutil.rmtree(_clean, ignore_errors=True)
    busy = runtime_busy(skill_dir, workbench_dir)
    conflicts = [k for k, d in decisions.items() if d['结论'] in CONFLICT_VERDICTS]
    return dict(源版本=version, 组=group, 目标版本=man['version'],
                冲突=conflicts, 硬冲突=hard, 受保护件=sorted(prot),
                运行态占用=busy, 决定表=decisions,
                计划摘要=digest([version, group, man['version'], _decisions_digest(decisions)]))

def apply_upgrade(skill_dir, root, stable, node, confirmed, order=None, channel='stable', manifest=None, manifest_sha=None):
    """受控执行：确认后按决定表落位。默认冲突整体保留；未获确认不提交。"""
    check(confirmed is True, '未获本人确认，未提交')
    with portable.lock_home():
        return _apply_upgrade_locked(skill_dir, root, stable, node, order, channel=channel, manifest=manifest, manifest_sha=manifest_sha)

def _apply_upgrade_locked(skill_dir, root, stable, node, order=None, channel='stable', manifest=None, manifest_sha=None):
    man = manifest or stable
    plan = plan_upgrade(skill_dir, root, stable, node, channel=channel, manifest=man)
    check(not plan['运行态占用'], '请先停止占用程序：' + str(plan['运行态占用']))
    if plan['冲突'] or plan['硬冲突']:
        return dict(状态='冲突保留原状', 冲突=plan['冲突'])
    decisions = plan['决定表']
    prot = set(plan['受保护件'])
    stage = P(tempfile.mkdtemp(dir=skill_dir.parent, prefix='.hive-upgrade-'))
    for k, d in decisions.items():
        if d['取值'] is None: continue
        p = stage / k
        p.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        p.write_bytes(d['取值'])
        os.chmod(p, 0o600)
    clean = _stage_new(root, man, plan['组'])
    verify_clean_new(clean, root, node)   # 第一级：纯净新版跑原版 hive-check 96 行 + skill-guard 自检
    verify_merged(clean, stage, decisions, prot)
    if order is None:
        oid, row = new_order(man['version'], '升级', plan['计划摘要'],
                             portable.entity(skill_dir), _decisions_digest(decisions), channel=channel,
                             manifest_sha=manifest_sha)
        row = load_orders().get(oid); row['决定表清单'] = _decision_list(decisions); row['组'] = plan['组']; save_order(row)
    else: oid = order
    advance(oid, '准备')
    _backup_previous(oid, skill_dir)
    advance(oid, '已备份')
    advance(oid, '已暂存')
    result = swap_with_rollback(oid, stage, skill_dir, BACKUPS / (oid + '-旧位'))
    return dict(状态=result, 原号=oid, 决定表摘要=_decisions_digest(decisions))

def _backup_previous(oid, skill_dir):
    """已备份：整目录复制到 backups/<原号>/上一版/，再独立还原逐件核对。"""
    dest = BACKUPS / oid / '上一版'
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copytree(skill_dir, dest)
    with tempfile.TemporaryDirectory() as td:
        r = P(td) / '还原'
        shutil.copytree(dest, r)
        for p in dest.rglob('*'):
            if p.is_file():
                k = p.relative_to(dest)
                check((r / k).is_file() and (r / k).read_bytes() == p.read_bytes(), '备份还原不一致')
    return dest

def _prefix_of(manifest):
    return 'objects/preview/' if (manifest or {}).get('channel') == 'preview' else 'objects/'


def _stage_new(root, stable, group, objects_prefix=None):
    """把 N 展开到临时纯净目录，供第一级校验。返回目录路径。"""
    d = P(tempfile.mkdtemp(prefix='.hive-clean-'))
    for k, b in load_new_release(root, stable, group, objects_prefix or _prefix_of(stable)).items():
        p = d / k; p.parent.mkdir(parents=True, exist_ok=True); p.write_bytes(b)
    return d

def _write_stage(skill_dir, decisions):
    """按决定表把要落盘的取值写进同卷临时目录。"""
    stage = P(tempfile.mkdtemp(dir=P(skill_dir).parent, prefix='.hive-upgrade-'))
    for k, d in decisions.items():
        if d['取值'] is None: continue
        q = stage / k
        q.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        q.write_bytes(d['取值']); os.chmod(q, 0o600)
    return stage

# ---- 另存冲突个人版后升级（设计 1.4）----
def apply_upgrade_conflict(skill_dir, root, stable, node, confirmed, order=None, channel='stable', manifest=None, manifest_sha=None):
    """有冲突时选「另存冲突个人版后升级」：每个冲突文件 L -> backups/<原号>/冲突个人版/ 逐件核对 → 以 N 落位。"""
    check(confirmed is True, '未获本人确认，未提交')
    with portable.lock_home():
        man = manifest or stable
        plan = plan_upgrade(skill_dir, root, stable, node, channel=channel, manifest=man)
        check(not plan['运行态占用'], '请先停止占用程序：' + str(plan['运行态占用']))
        conflicts = list(plan['冲突'])
        check(conflicts or plan['硬冲突'], '无冲突，不走另存冲突个人版后升级')
        n = load_new_release(root, man, plan['组'], _prefix_of(man))
        l_files = local_files(skill_dir)
        decisions = {k: dict(v) for k, v in plan['决定表'].items()}
        for k in conflicts:
            decisions[k] = {'结论': '官方更新', '取值': n.get(k)}
        prot = set(plan['受保护件'])
        stage = _write_stage(skill_dir, decisions)
        clean = _stage_new(root, man, plan['组'], _prefix_of(man))
        verify_clean_new(clean, root, node)
        verify_merged(clean, stage, decisions, prot)
        if order is None:
            oid, row = new_order(man['version'], '升级', plan['计划摘要'],
                                 portable.entity(skill_dir), _decisions_digest(decisions), channel=channel, manifest_sha=manifest_sha)
            row = load_orders().get(oid); row['决定表清单'] = _decision_list(decisions)
            row['组'] = plan['组']; row['冲突另存'] = True; save_order(row)
        else: oid = order
        advance(oid, '准备')
        _backup_previous(oid, skill_dir)
        cdir = BACKUPS / oid / '冲突个人版'
        saved = []
        for k in conflicts:
            v = l_files.get(k)
            if v is None: continue
            dest = cdir / k
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(v); os.chmod(dest, 0o600)
            check(dest.read_bytes() == v, '冲突个人版备份不一致：' + k)
            saved.append(k)
        advance(oid, '已备份')
        advance(oid, '已暂存')
        result = swap_with_rollback(oid, stage, skill_dir, BACKUPS / (oid + '-旧位'))
        return dict(状态=result, 原号=oid, 决定表摘要=_decisions_digest(decisions),
                    冲突个人版备份=str(cdir), 另存件数=len(saved))

# ---- 回退（设计 1.6）----
def _rollback_decisions(o, l, n, prot):
    """回退的三方判定：同一套 classify_all（o=当前官方版 O，l=本机 L，n=上一版 N）。"""
    decisions, hard = classify_all(o, l, n, prot)
    return decisions, hard

def plan_rollback(skill_dir, root, stable, node, order, channel='stable', manifest=None):
    """回退预演：以「上一版」为 N、当前官方版为 O，跑同一套三方分类。O/N 同源于所选清单。"""
    man = manifest or stable
    row = load_orders(channel).get(order)
    check(row is not None and row.get('类型') == '升级' and row.get('子状态') == '完成', '回退只接受已完成的升级原号')
    prev = BACKUPS / order / '上一版'
    check(prev.is_dir(), '上一版缺失，不能回退')
    lv = local_files(skill_dir).get('scripts/upgrade-inventory.json')
    sel = [h for h, r in man['artifacts'].items() if r[4] == sha(lv or b'')]
    check(len(sel) == 1, '当前版本组别待核')
    group = man['artifacts'][sel[0]][1]
    _bl = dict(stable.get('baselines') or {})
    if man is not stable:
        for _vv, _gg in (man.get('baselines') or {}).items():
            _bl.setdefault(_vv, {}).update(_gg)
    _blall = load_baselines(root, stable)
    if man is not stable:
        for _vv, _gg in load_baselines(root, man).items():
            _blall.setdefault(_vv, {}).update(_gg)
    check(identify_source(prev, man, _blall) is not None, '上一版备份摘要待核')
    o = load_new_release(root, man, group, _prefix_of(man))
    n = local_files(prev); l = local_files(skill_dir)
    prot = protected_paths(set(o) | set(n))
    dec, hard = _rollback_decisions(o, l, n, prot)
    conflicts = [k for k, d in dec.items() if d['结论'] in CONFLICT_VERDICTS]
    return dict(类型='回退', 原升级原号=order, 组=group, 目标版本=man['version'],
                冲突=conflicts, 硬冲突=hard,
                受保护件=sorted(prot), 决定表=dec,
                计划摘要=digest(['回退', order, man['version'], _decisions_digest(dec)]))

def apply_rollback(skill_dir, root, stable, node, confirmed, order, channel='stable', manifest=None, manifest_sha=None):
    """回退：确认窗后以「上一版」为 N 落位，升级后的个人修改和新增保留。"""
    check(confirmed is True, '未获本人确认，未提交')
    with portable.lock_home():
        man = manifest or stable
        plan = plan_rollback(skill_dir, root, stable, node, order, channel=channel, manifest=man)
        if plan['冲突'] or plan['硬冲突']:
            return dict(状态='冲突保留原状', 冲突=plan['冲突'])
        prev = BACKUPS / order / '上一版'
        # 第一级：纯净上一版官方展开跑原版 hive-check/skill-guard（上一版含个人改动时取其官方基线副本）
        pv = json.loads(read_regular(prev / 'package.json')).get('version')
        check(pv in stable['upgrade_from'], '上一版版本待核')
        off = P(tempfile.mkdtemp(prefix='.hive-rbclean-'))
        _ob = dict(stable.get('baselines') or {})
        if man is not stable:
            for _vv, _gg in (man.get('baselines') or {}).items():
                _ob.setdefault(_vv, {}).update(_gg)
        try:
            old_clean = load_old_release(root, {'baselines': _ob}, pv, plan['组'])
            for k, b in old_clean.items():
                q = off / k; q.parent.mkdir(parents=True, exist_ok=True); q.write_bytes(b)
            verify_clean_new(off, root, node, legacy=('scripts/hive-check.mjs' not in old_clean))
        finally: shutil.rmtree(off, ignore_errors=True)
        stage = _write_stage(skill_dir, plan['决定表'])
        verify_merged(prev, stage, plan['决定表'], set(plan['受保护件']))
        oid, row = new_order(man['version'], '回退', plan['计划摘要'],
                             portable.entity(skill_dir), _decisions_digest(plan['决定表']), channel=channel, manifest_sha=manifest_sha)
        row = load_orders().get(oid); row['决定表清单'] = _decision_list(plan['决定表'])
        row['组'] = plan['组']; row['回退自'] = order; save_order(row)
        advance(oid, '准备'); _backup_previous(oid, skill_dir); advance(oid, '已备份'); advance(oid, '已暂存')
        result = swap_with_rollback(oid, stage, skill_dir, BACKUPS / (oid + '-旧位'))
        return dict(状态=result, 原号=oid, 回退自=order)

# ---- 同版补漏（设计 1.5）----
def _last_completed_upgrade(channel='stable'):
    rows = load_orders(channel)
    c = [r for r in rows.values() if r.get('类型') == '升级' and r.get('子状态') == '完成' and '决定表清单' in r]
    return max(c, key=lambda r: r.get('序号', 0)) if c else None

def _repair_same_version(skill_dir, stable, channel='stable'):
    """同版判定：package.json version == 目标；候选树 package.json 未 bump 时，看最近终态操作
    （已完成的升级/补漏且之后无回退）视为处于目标版。"""
    try: v = json.loads(read_regular(P(skill_dir) / 'package.json')).get('version')
    except Exception: v = None
    if v == stable.get('version'): return True
    rows = [r for r in load_orders(channel).values() if r.get('子状态') in TERMINAL and r.get('版本') == stable.get('version')]
    if not rows: return False
    last = max(rows, key=lambda r: r.get('序号', 0))
    return last.get('子状态') == '完成' and last.get('类型') in ('升级', '补漏')

def plan_repair(skill_dir, root, stable, node, channel='stable', manifest=None):
    """同版补漏预演：读最近一次已完成升级的决定表，只列「要求落盘而当前缺失」的官方路径。"""
    try: cur = json.loads(read_regular(P(skill_dir) / 'package.json')).get('version')
    except Exception: cur = None
    man = manifest or stable
    check(_repair_same_version(skill_dir, man, channel), '本机版本 %s != 目标版本 %s，非同版不能补漏' % (cur, man['version']))
    row = _last_completed_upgrade(channel)
    check(row is not None, '无已完成升级登记，不能补漏')
    out = []
    for k, v in row['决定表清单'].items():
        if v.get('结论') in ('个人删除', '个人删除但官方已更新', '官方移除'): continue
        if v.get('取值哈希') is None: continue
        if not (P(skill_dir) / k).is_file():
            out.append(dict(路径=k, 原结论=v.get('结论'), 原个人修改已丢失=(v.get('结论') == '个人修改')))
    return dict(类型='补漏', 原升级原号=row['原号'], 组=row.get('组'), 候选=out, 候选数=len(out),
                目标版本=man['version'],
                提示='缺件默认不补；确认后只补列出的项。原个人修改已丢失、登记仅存摘要，将按官方版补回。',
                计划摘要=digest(['补漏', row['原号'], out]))

def apply_repair(skill_dir, root, stable, node, confirmed, only=None, channel='stable', manifest=None, manifest_sha=None):
    """同版补漏：确认后只补列出的项，内容统一取官方 N。"""
    check(confirmed is True, '未获本人确认，未提交')
    with portable.lock_home():
        man = manifest or stable
        plan = plan_repair(skill_dir, root, stable, node, channel=channel, manifest=man)
        c = plan['候选']
        if only is not None:
            wanted = set(only); c = [x for x in c if x['路径'] in wanted]
        check(c, '无缺件可补，保持原状')
        group = plan['组']
        if not group:
            lv = local_files(skill_dir).get('scripts/upgrade-inventory.json')
            sel = [h for h, r in man['artifacts'].items() if r[4] == sha(lv or b'')]
            group = man['artifacts'][sel[0]][1]
        n = load_new_release(root, man, group, _prefix_of(man))
        for x in c: check(x['路径'] in n, '候选不在官方清单：' + x['路径'])
        clean = _stage_new(root, man, group, _prefix_of(man))
        try: verify_clean_new(clean, root, node)
        finally: shutil.rmtree(clean, ignore_errors=True)
        stage = P(tempfile.mkdtemp(dir=P(skill_dir).parent, prefix='.hive-repair-'))
        shutil.rmtree(stage); shutil.copytree(skill_dir, stage)
        lf = local_files(skill_dir)
        decisions = {k: {'结论': '不变', '取值': v} for k, v in lf.items()}
        for x in c:
            q = stage / x['路径']; q.parent.mkdir(parents=True, exist_ok=True); q.write_bytes(n[x['路径']]); os.chmod(q, 0o600)
            decisions[x['路径']] = {'结论': '官方更新', '取值': n[x['路径']]}
        prot = protected_paths(set(lf) | set(n))
        # verify_merged 的 n_dir 用纯净新版（已在上一步校验）——重新取一份（上一份已删）
        clean2 = _stage_new(root, man, group, _prefix_of(man))
        try: verify_merged(clean2, stage, decisions, prot)
        finally: shutil.rmtree(clean2, ignore_errors=True); shutil.rmtree(stage, ignore_errors=True)
        oid, row = new_order(man['version'], '补漏', plan['计划摘要'], portable.entity(skill_dir),
                             digest([x['路径'] for x in c]), channel=channel, manifest_sha=manifest_sha)
        row = load_orders().get(oid); row['组'] = group; row['补漏项'] = [x['路径'] for x in c]; save_order(row)
        advance(oid, '准备'); _backup_previous(oid, skill_dir); advance(oid, '已备份'); advance(oid, '已暂存')
        for x in c:
            q = P(skill_dir) / x['路径']; q.parent.mkdir(parents=True, exist_ok=True); q.write_bytes(n[x['路径']]); os.chmod(q, 0o600)
            check(q.read_bytes() == n[x['路径']], '补回内容不符：' + x['路径'])
        advance(oid, '已提交'); advance(oid, '完成')
        return dict(状态='完成', 原号=oid, 补回=[x['路径'] for x in c])

def scripts_parent():
    return P(__file__).resolve().parent.parent

def cli(argv):
    """升级引擎独立 CLI：plan / apply / readback <原号>。原句经 stdin。"""
    act = argv[0] if argv else 'plan'
    prompt = sys.stdin.readline().strip()
    check('https://github.com/OldBulls/dsbot-hive' in prompt, '官方原句待核')
    root = scripts_parent()
    stable = json.loads(read_regular(root / 'stable.json'))
    if act == 'readback':
        print(json.dumps(readback(argv[1] if len(argv) > 1 else None), ensure_ascii=False)); return
    node = next((P(d) / 'node' for d in os.get_exec_path() if (P(d) / 'node').is_file()), None)
    check(node is not None, '缺运行时 Node')
    skill = HOME / '.agents/skills/dsbot-hive'
    if act == 'plan':
        print(json.dumps(plan_upgrade(skill, root, stable, node), ensure_ascii=False))
    elif act == 'apply':
        print(json.dumps(apply_upgrade(skill, root, stable, node, True), ensure_ascii=False))
    else:
        check(False, '未知操作')

if __name__ == '__main__':
    try: cli(sys.argv[1:])
    except Exception as e:
        sys.exit(json.dumps({'状态': '拒绝', '原因': str(e)}, ensure_ascii=False))


def _vkey(v):
    import re as _re
    m = _re.fullmatch(r'(\d+)\.(\d+)\.(\d+)(?:-preview\.(\d+))?', str(v) or '')
    if not m: return None
    return (int(m.group(1)), int(m.group(2)), int(m.group(3)), (1,) if not m.group(4) else (0, int(m.group(4))))


# ---- 通道退出（2.12.0）：预览 -> 兼容正式版（三向分类，同一套 classify_all）----
def plan_channel_exit(skill_dir, root, stable, node, preview_manifest=None):
    """channel leave 的计划：O=预览官方字节，L=本机，N=正式官方字节。只读。"""
    prev = preview_manifest or {}
    try: v = json.loads(read_regular(P(skill_dir) / 'package.json')).get('version')
    except Exception: v = None
    if v is None or v not in (stable.get('previewFrom') or []):
        return dict(可退=False, 状态='无兼容正式版，保留原状',
                    原因='previewFrom 未列入本机版本：%s' % v)
    sb = prev.get('stableBase')
    kv, kb = _vkey(v), _vkey(sb)
    if kv is None or kb is None or kv < kb:
        return dict(可退=False, 状态='无兼容正式版，保留原状', 原因='stableBase 不兼容：%s' % sb)
    l = local_files(skill_dir)
    group = None
    for h, r in (prev.get('artifacts') or {}).items():
        if r[4] == sha(l.get('scripts/upgrade-inventory.json') or b''):
            group = r[1]; break
    if group is None:
        return dict(可退=False, 状态='当前版本组别待核')
    o = load_new_release(root, prev, group, 'objects/preview/')
    n = load_new_release(root, stable, group)
    prot = protected_paths(set(o) | set(n))
    dec, hard = classify_all(o, l, n, prot)
    conflicts = [k for k, d in dec.items() if d['结论'] in CONFLICT_VERDICTS]
    return dict(可退=True, 类型='退出预览版', 组=group, 目标版本=stable['version'],
                冲突=conflicts, 硬冲突=hard, 受保护件=sorted(prot), 决定表=dec,
                计划摘要=digest(['退出预览版', v, stable['version'], _decisions_digest(dec)]))


def apply_channel_exit(skill_dir, root, stable, node, confirmed, preview_manifest=None, manifest_sha=None):
    """退出预览：确认后按决定表把正式官方字节落位，成功后登记终态。"""
    check(confirmed is True, '未获本人确认，未提交')
    with portable.lock_home():
        plan = plan_channel_exit(skill_dir, root, stable, node, preview_manifest)
        if not plan.get('可退'):
            return dict(状态=plan.get('状态', '无兼容正式版，保留原状'), 原因=plan.get('原因'))
        if plan['冲突'] or plan['硬冲突']:
            return dict(状态='冲突保留原状', 冲突=plan['冲突'])
        stage = _write_stage(skill_dir, plan['决定表'])
        clean = _stage_new(root, stable, plan['组'])
        try:
            verify_clean_new(clean, root, node)
            verify_merged(clean, stage, plan['决定表'], set(plan['受保护件']))
        finally:
            shutil.rmtree(clean, ignore_errors=True)
        oid, row = new_order(stable['version'], '退出预览', plan['计划摘要'],
                             portable.entity(skill_dir), _decisions_digest(plan['决定表']), channel='stable', manifest_sha=manifest_sha)
        row = load_orders().get(oid); row['决定表清单'] = _decision_list(plan['决定表']); row['组'] = plan['组']; save_order(row)
        advance(oid, '准备'); _backup_previous(oid, skill_dir); advance(oid, '已备份'); advance(oid, '已暂存')
        result = swap_with_rollback(oid, stage, skill_dir, BACKUPS / (oid + '-旧位'))
        return dict(状态=result, 原号=oid)
