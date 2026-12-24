"""本地通道选择（2.12.0 双通道）：~/.dsbot-hive/channel.json + 清单校验。

硬规：缺失/损坏/未知 → stable（零写，不创建文件）；本机版本带 -preview 后缀但选择不是 preview
时给 needsRecovery=True，由 hive.py channel leave --recover 走本人确认后的安全回退。
"""
import json, os, re, stat, time, hashlib, sys
from pathlib import Path as P

import portable

CHANNEL_FILE = P.home().resolve() / '.dsbot-hive' / 'channel.json'
CHANNELS = ('stable', 'preview')
SEMVER = re.compile(r'^([0-9]{1,9})\.([0-9]{1,9})\.([0-9]{1,9})(?:-preview\.([1-9][0-9]{0,4}))?$')
HEX64 = re.compile(r'^[0-9a-f]{64}$')


def _sha(b):
    return hashlib.sha256(b).hexdigest()


def _is_preview_version(v):
    return isinstance(v, str) and '-preview.' in v


def _valid_file(p):
    """POSIX: 0700 目录 / 0600 单链接普通文件 / 属主一致。
    win32: private_ok_existing(file) + private_dir_ok(parent)。失败抛异常。"""
    st = p.lstat()
    if not stat.S_ISREG(st.st_mode) or st.st_nlink < 1:
        raise ValueError('channel.json 实体异常')
    if sys.platform == 'win32':
        portable.private_ok_existing(p)
        portable.private_dir_ok(p.parent)
        return True
    if st.st_nlink != 1:
        raise ValueError('channel.json 实体异常')
    if stat.S_IMODE(st.st_mode) != 0o600:
        raise ValueError('channel.json 权限异常')
    portable.owner_ok_existing(p)
    if stat.S_IMODE(p.parent.lstat().st_mode) != 0o700:
        raise ValueError('channel 目录权限异常')
    return True


def load(local_version=''):
    """读本地通道选择。只读，不创建文件。
    缺失/损坏/权限不符/未知值 → {'channel':'stable','explicit':False}（+needsRecovery 标记）。"""
    base = {'channel': 'stable', 'explicit': False}
    cur = None
    invalid = False
    try:
        if CHANNEL_FILE.exists():
            _valid_file(CHANNEL_FILE)
            cur = json.loads(CHANNEL_FILE.read_bytes().decode('utf-8'))
            if not isinstance(cur, dict) or cur.get('channel') not in CHANNELS or cur.get('schema') != 1:
                cur = None; invalid = True
    except Exception:
        cur = None; invalid = CHANNEL_FILE.exists()
    if cur is not None:
        out = dict(base)
        out.update({k: cur.get(k) for k in ('schema', 'channel', 'joinedAt', 'previewManifest',
                                             'previewSha256', 'isolationReceipt', 'noticeRead')})
        out['explicit'] = True
    else:
        out = dict(base)
        if invalid: out['invalid'] = True
    if _is_preview_version(local_version) and out.get('channel') != 'preview':
        out['needsRecovery'] = True
        out['detectedPreviewVersion'] = local_version
    return out


def validate_manifest(payload, want_channel, official):
    """校验一张通道清单（stable 或 preview）：字段、schema、channel、版本、摘要自洽。
    preview 额外要求：bodySha == sha256(去除 isolationReceipt 与 bodySha 两键的规范体)，
    candidateDigests 两组齐全，artifact/baseline 引用必须在 objects/preview/ 前缀内。
    stable 不得出现 objects/preview/ 引用。不通过抛 ValueError。"""
    if not isinstance(payload, dict):
        raise ValueError('清单不是对象')
    if payload.get('source') != official:
        raise ValueError('清单 source 不符')
    if payload.get('schema') != 2:
        raise ValueError('清单 schema 必须为 2')
    if payload.get('channel') != want_channel:
        raise ValueError('清单 channel 不符：期望 %s' % want_channel)
    ver = payload.get('version')
    m = SEMVER.match(str(ver or ''))
    if not m:
        raise ValueError('清单 version 不合法')
    is_preview = m.group(4) is not None
    if want_channel == 'preview' and not is_preview:
        raise ValueError('preview 清单 version 必须带 -preview.N')
    if want_channel == 'stable' and is_preview:
        raise ValueError('stable 清单 version 不得为预览版')
    if payload.get('entry') != 'scripts/hive.py':
        raise ValueError('清单 entry 不符')
    if not HEX64.match(str(payload.get('sha256', ''))):
        raise ValueError('清单 sha256 格式不符')
    tools = payload.get('tools') or {}
    if not isinstance(tools, dict) or not tools:
        raise ValueError('清单 tools 缺失')
    for k, v in tools.items():
        if not HEX64.match(str(v)):
            raise ValueError('tools 摘要格式不符：' + str(k))
    artifacts = payload.get('artifacts') or {}
    if not isinstance(artifacts, dict) or len(artifacts) != 2:
        raise ValueError('清单 artifacts 必须两组')
    kinds = set()
    for key, row in artifacts.items():
        if not HEX64.match(str(key)) or not isinstance(row, list) or len(row) != 5:
            raise ValueError('artifacts 行结构异常')
        if row[1] not in ('public', 'plugin'):
            raise ValueError('artifacts 组别异常')
        kinds.add(row[1])
        for x in row[2:]:
            if not HEX64.match(str(x)):
                raise ValueError('artifacts 摘要格式异常')
    if kinds != {'public', 'plugin'}:
        raise ValueError('artifacts 必须恰好 public/plugin 两组')
    baselines = payload.get('baselines') or {}
    if not isinstance(baselines, dict) or not baselines:
        raise ValueError('清单 baselines 缺失')
    for v, groups in baselines.items():
        for g, pair in groups.items():
            if not (isinstance(pair, list) and len(pair) == 2 and HEX64.match(str(pair[1]))):
                raise ValueError('baselines 引用格式异常：%s-%s' % (v, g))
            rel = str(pair[0])
            if '..' in rel or rel.startswith('/'):
                raise ValueError('baselines 路径非法：' + rel)
            if want_channel == 'preview' and not rel.startswith('objects/preview/'):
                raise ValueError('preview 的 baselines 必须位于 objects/preview/：' + rel)
            if want_channel == 'stable' and rel.startswith('objects/preview/'):
                raise ValueError('stable 的 baselines 不得引用预览对象：' + rel)
    if want_channel == 'preview':
        body_sha = payload.get('bodySha')
        receipt = payload.get('isolationReceipt')
        if not HEX64.match(str(body_sha)) or not HEX64.match(str(receipt)):
            raise ValueError('bodySha / isolationReceipt 必须为 64 位十六进制')
        cd = payload.get('candidateDigests')
        if not isinstance(cd, dict) or set(cd) != {'public', 'plugin'} or not all(HEX64.match(str(v)) for v in cd.values()):
            raise ValueError('candidateDigests 必须含 public/plugin 两组 64 位摘要')
        calc = body_sha_of(payload)
        if calc != body_sha:
            raise ValueError('bodySha 与规范体摘要不符')
    return payload


def body_sha_of(payload):
    """bodyWithoutReceipt：同时排除 isolationReceipt 与 bodySha 两个键的规范体摘要（唯一口径）。"""
    body = {k: v for k, v in payload.items() if k not in ('isolationReceipt', 'bodySha')}
    raw = json.dumps(body, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode('utf-8')
    return _sha(raw)


def isolation_receipt_of(body_sha, candidate_digests, a3_receipt, m3_baseline_receipt):
    """五步单向构造第 3 步：isolationReceipt = digest(bodySha + candidateDigests + a3Receipt + m3BaselineReceipt)。"""
    blob = json.dumps([body_sha, candidate_digests, a3_receipt, m3_baseline_receipt],
                      sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode('utf-8')
    return _sha(blob)


def _write_channel(obj):
    """原子写 ~/.dsbot-hive/channel.json（目录私有；文件受保护单 ACE/0600）。"""
    d = CHANNEL_FILE.parent
    portable.ensure_private_dir(d)
    data = json.dumps(obj, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode('utf-8')
    tmp = d / ('.channel.json.tmp-' + str(os.getpid()))
    if sys.platform == 'win32':
        try: fd = portable.native.write_exclusive(str(tmp), data)
        except OSError as e:
            if getattr(e, 'winerror', None) in (80, 183): raise FileExistsError(str(tmp))
            raise
        try:
            os.fsync(fd)
        finally: os.close(fd)
    else:
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, 'O_NOFOLLOW', 0), 0o600)
        try:
            os.write(fd, data)
            os.fsync(fd)
        finally:
            os.close(fd)
    os.replace(tmp, CHANNEL_FILE)
    portable.sync_dir(d)
    _valid_file(CHANNEL_FILE)
    return CHANNEL_FILE


def select(channel, preview_manifest_path='', preview_manifest_sha='', isolation_receipt=''):
    """仅由本人确认后调用：在 portable.lock_home() 内原子发布 channel.json。
    channel=='stable' 时清空 preview 相关字段。"""
    if channel not in CHANNELS:
        raise ValueError('未知通道：%s' % channel)
    if channel == 'preview':
        if not (HEX64.match(str(preview_manifest_sha)) and HEX64.match(str(isolation_receipt))):
            raise ValueError('preview 通道需要 manifestSha256 与 isolationReceipt')
        if not preview_manifest_path or '..' in preview_manifest_path or preview_manifest_path.startswith('/'):
            raise ValueError('previewManifest 路径非法')
    portable.ensure_private_dir(CHANNEL_FILE.parent)
    with portable.lock_home():
        if CHANNEL_FILE.exists():
            _valid_file(CHANNEL_FILE)
        obj = {
            'schema': 1, 'channel': channel, 'joinedAt': int(time.time() * 1000),
            'previewManifest': preview_manifest_path if channel == 'preview' else '',
            'previewSha256': preview_manifest_sha if channel == 'preview' else '',
            'isolationReceipt': isolation_receipt if channel == 'preview' else '',
            'noticeRead': True,
        }
        _write_channel(obj)
        return obj


def pin_preview(manifest_sha):
    """预览期内清单锚更新：须本人再次确认后调用；改写本地记录的 previewSha256。"""
    if not HEX64.match(str(manifest_sha)):
        raise ValueError('manifestSha256 格式不符')
    cur = load()
    if cur.get('channel') != 'preview':
        raise ValueError('当前不是预览通道')
    portable.ensure_private_dir(CHANNEL_FILE.parent)
    with portable.lock_home():
        obj = {
            'schema': 1, 'channel': 'preview', 'joinedAt': cur.get('joinedAt') or int(time.time() * 1000),
            'previewManifest': cur.get('previewManifest') or 'preview/preview.json',
            'previewSha256': manifest_sha, 'isolationReceipt': cur.get('isolationReceipt') or '',
            'noticeRead': True,
        }
        _write_channel(obj)
        return obj
