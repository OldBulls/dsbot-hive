// 2.12.0 · 双通道核心测试：版本全序、channel.load/select、五步单向构造（门 A 前段→回执→后段→validate_manifest）、篡改拒绝。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const PY = process.env.PYTHON3 || (process.platform==='win32'?'python':'python3');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const OFFICIAL = 'https://github.com/OldBulls/dsbot-hive';

function canon(o) {
  if (o === null || typeof o !== 'object') return JSON.stringify(o);
  if (Array.isArray(o)) return '[' + o.map(canon).join(',') + ']';
  return '{' + Object.keys(o).sort().map((k) => JSON.stringify(k) + ':' + canon(o[k])).join(',') + '}';
}
const bodyShaOf = (p) => sha(Buffer.from(canon(Object.fromEntries(Object.entries(p).filter(([k]) => k !== 'isolationReceipt' && k !== 'bodySha'))), 'utf8'));
const receiptOf = (bs, cd, a3, m3) => sha(Buffer.from(canon([bs, cd, a3, m3]), 'utf8'));

function py(code, env = {}) {
  const r = spawnSync(PY, ['-IBu', '-X', 'utf8', '-c', code], {cwd: ROOT, encoding: 'utf8', env: {...process.env, PYTHONUTF8: '1', ...env}});
  return r;
}

test('A1: version() 全序（稳定 (1,) > 预览 (0,n)）且非法后缀拒', () => {
  const code = `
import sys, json
sys.path.insert(0, ${JSON.stringify(path.join(ROOT, 'scripts'))})
import hive
a=hive.version
assert a('2.12.0') > a('2.12.0-preview.2') > a('2.12.0-preview.1') > a('2.11.0')
assert a('2.12.0')==(2,12,0,(1,)) and a('2.12.0-preview.1')==(2,12,0,(0,1))
bad=0
for s in ['2.12.0-rc.1','2.12.0+build','2.12.0-preview.0','2.12.0-preview.01','v2.12.0']:
    try: a(s)
    except Exception: bad+=1
assert bad==5, bad
print('OK')
`;
  const r = py(code);
  assert.equal(r.status, 0, r.stderr + r.stdout);
});

test('A2: channel.load 缺失→stable；select 落 0700/0600；needsRecovery 检测预览版本', () => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ch-home-')));
  const code = `
import sys, json, os, stat
sys.path.insert(0, ${JSON.stringify(path.join(ROOT, 'scripts'))})
import channel
print(json.dumps(channel.load('')))
assert channel.load('')['channel']=='stable'
assert channel.load('2.12.0-preview.1').get('needsRecovery') is True
channel.select('preview','preview/preview.json','${'a'.repeat(64)}','${'b'.repeat(64)}')
if sys.platform=='win32':
    import portable
    assert portable.private_ok_existing(channel.CHANNEL_FILE) is True
    assert portable.private_dir_ok(channel.CHANNEL_FILE.parent) is True
else:
    st=os.stat(channel.CHANNEL_FILE); assert stat.S_IMODE(st.st_mode)==0o600
    assert stat.S_IMODE(os.stat(channel.CHANNEL_FILE.parent).st_mode)==0o700
d=channel.load('2.13.0-preview.1'); assert d['channel']=='preview' and d['explicit'] is True
channel.select('stable'); assert channel.load('')['channel']=='stable'
print('OK')
`;
  const r = py(code, {HOME: home});
  assert.equal(r.status, 0, r.stderr + r.stdout);
  fs.rmSync(home, {recursive: true, force: true});
});

function buildFiveStepFixture() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ch-five-'));
  fs.mkdirSync(path.join(tmp, 'scripts'), {recursive: true});
  for (const f of ['hive.py', 'hive_upgrade.py', 'portable.py', 'unix_native.py', 'win_native.py',
                   'channel.py', 'channel-isolation.mjs', 'update.mjs', 'sanitize-scan.mjs',
                   'build-plugin-index.mjs', 'hive-check.mjs', 'skill-guard.mjs']) {
    const src = path.join(ROOT, 'scripts', f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(tmp, 'scripts', f));
  }
  // 自包含合成 stable.json（不依赖产物根 stable.json，故本测试可在任意目录跑）
  const z = 'c'.repeat(64);
  const stable = {
    source: OFFICIAL, schema: 2, channel: 'stable', version: '2.12.0', floor: '2.9.1', legacy: '2.9.1',
    entry: 'scripts/hive.py', sha256: 'a'.repeat(64), dispatch: 'local-inventory-v2',
    tools: {'hive-check.mjs': 'b'.repeat(64)},
    requires: {python: [3, 10], node: '22.19.0', platforms: {'darwin-arm64': '真机已验'}},
    artifacts: {
      ['1'.repeat(64)]: ['26.13.0', 'public', '2'.repeat(64), z, '3'.repeat(64)],
      ['4'.repeat(64)]: ['26.13.0', 'plugin', '5'.repeat(64), z, '6'.repeat(64)],
    },
    baselines: {}, upgrade_from: ['2.9.1', '2.10.0', '2.10.1', '2.10.2', '2.11.0'],
    channels: {preview: {path: 'preview/', manifest: 'preview/preview.json'}}, previewFrom: [],
  };
  fs.writeFileSync(path.join(tmp, 'stable.json'), JSON.stringify(stable));
  fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({name: 'dsbot-hive', version: '2.12.0'}));
  fs.mkdirSync(path.join(tmp, 'objects', 'preview'), {recursive: true});
  const bpub = Buffer.from('preview-public-bundle-fixture');
  const bplg = Buffer.from('preview-plugin-bundle-fixture');
  fs.writeFileSync(path.join(tmp, '2.13.0-preview.1-public.tar'), bpub);
  fs.writeFileSync(path.join(tmp, '2.13.0-preview.1-plugin.tar'), bplg);
  const cd = {public: sha(bpub), plugin: sha(bplg)};
  fs.writeFileSync(path.join(tmp, 'objects', 'preview', cd.public + '.tar'), bpub);
  fs.writeFileSync(path.join(tmp, 'objects', 'preview', cd.plugin + '.tar'), bplg);
  const prev = {
    source: OFFICIAL, schema: 2, channel: 'preview', version: '2.13.0-preview.1',
    stableBase: '2.12.0', dispatch: 'local-inventory-v2', entry: 'scripts/hive.py',
    sha256: 'a'.repeat(64), tools: stable.tools, requires: stable.requires,
    upgrade_from: ['2.9.1', '2.10.0', '2.10.1', '2.10.2', '2.11.0', '2.12.0', '2.13.0-preview.1'],
    artifacts: {
      ['7'.repeat(64)]: ['26.13.0', 'public', cd.public, z, '8'.repeat(64)],
      ['9'.repeat(64)]: ['26.13.0', 'plugin', cd.plugin, z, 'a'.repeat(64)],
    },
    baselines: {['2.13.0-preview.1']: {public: ['objects/preview/' + 'b'.repeat(64) + '.json', 'c'.repeat(64)],
      plugin: ['objects/preview/' + 'd'.repeat(64) + '.json', 'e'.repeat(64)]}},
    changes: '测试夹具', candidateDigests: cd, bodySha: 'PENDING', isolationReceipt: 'PENDING',
    m3BaselineReceipt: '9'.repeat(64),
  };
  fs.mkdirSync(path.join(tmp, 'preview'), {recursive: true});
  fs.writeFileSync(path.join(tmp, 'preview', 'preview.json'), JSON.stringify(prev, null, 2) + '\n');
  return {tmp, stable, prev, cd};
}

test('A3/A9: 五步单向构造（前段→a3→isolationReceipt→manifestSha256→stable pin→后段→validate_manifest）；篡改拒绝', () => {
  const {tmp, stable, prev, cd} = buildFiveStepFixture();
  const iso = path.join(tmp, 'scripts', 'channel-isolation.mjs');
  // 前段 1a 需要 previewFrom 含预览版本 → 先写 previewFrom（发版流水线在开放前写）
  const st1 = JSON.parse(JSON.stringify(stable));
  st1.previewFrom = ['2.13.0-preview.1'];
  fs.writeFileSync(path.join(tmp, 'stable.json'), JSON.stringify(st1));
  let r = spawnSync('node', [iso, '--root', tmp, '--receipts', path.join(tmp, 'a3.json')], {encoding: 'utf8'});
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const a3 = JSON.parse(fs.readFileSync(path.join(tmp, 'a3.json'), 'utf8'));
  assert.equal(a3.ok, true);
  assert.equal(a3.bodySha, bodyShaOf(prev));

  const bodySha = bodyShaOf(prev);
  const receipt = receiptOf(bodySha, cd, a3.a3Receipt, prev.m3BaselineReceipt);
  const fin = {...prev, bodySha, isolationReceipt: receipt};
  fs.writeFileSync(path.join(tmp, 'preview', 'preview.json'), JSON.stringify(fin, null, 2) + '\n');
  const msha = sha(fs.readFileSync(path.join(tmp, 'preview', 'preview.json')));
  const st2 = JSON.parse(JSON.stringify(st1));
  st2.channels = {preview: {path: 'preview/', manifest: 'preview/preview.json', manifestSha256: msha,
    isolationReceipt: receipt, a3Receipt: a3.a3Receipt, m3BaselineReceipt: prev.m3BaselineReceipt}};
  fs.writeFileSync(path.join(tmp, 'stable.json'), JSON.stringify(st2, null, 2));

  r = spawnSync('node', [iso, '--root', tmp, '--back'], {encoding: 'utf8'});
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(JSON.parse(r.stdout).ok, true);
  // validate_manifest（Python）
  const code = `
import sys, json
sys.path.insert(0, ${JSON.stringify(path.join(ROOT, 'scripts'))})
import channel
p=json.load(open(${JSON.stringify(path.join(tmp, 'preview', 'preview.json'))}, encoding='utf-8'))
channel.validate_manifest(p,'preview',${JSON.stringify(OFFICIAL)})
bad=0
for mut in ['bodySha']:
    q=dict(p); q[mut]='0'*64
    try: channel.validate_manifest(q,'preview',${JSON.stringify(OFFICIAL)})
    except ValueError: bad+=1
assert bad==1
print('OK')
`;
  r = py(code);
  assert.equal(r.status, 0, r.stderr + r.stdout);

  // 反例：改 isolationReceipt 不改 manifestSha256 → 后段拒绝；改 bodySha 不改 manifestSha256 → 拒绝
  const prevPath = path.join(tmp, 'preview', 'preview.json');
  for (const field of ['isolationReceipt', 'bodySha']) {
    const tam = JSON.parse(fs.readFileSync(prevPath, 'utf8'));
    tam[field] = '0'.repeat(64);
    fs.writeFileSync(prevPath, JSON.stringify(tam, null, 2) + '\n');
    const rr = spawnSync('node', [iso, '--root', tmp, '--back'], {encoding: 'utf8'});
    assert.notEqual(rr.status, 0, 'tamper ' + field + ' must be rejected');
    // 恢复
    fs.writeFileSync(prevPath, JSON.stringify(fin, null, 2) + '\n');
  }
  fs.rmSync(tmp, {recursive: true, force: true});
});

test('P2-3/P2-4: channel status/join 未开放零写；join 校验 previewFrom 负例', () => {
  const td = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ch-open-')));
  fs.mkdirSync(path.join(td, 'scripts'), {recursive: true});
  for (const f of ['hive.py', 'hive_upgrade.py', 'portable.py', 'unix_native.py', 'win_native.py', 'channel.py']) {
    const src = path.join(ROOT, 'scripts', f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(td, 'scripts', f));
  }
  const stable = {source: OFFICIAL, schema: 2, channel: 'stable', version: '2.12.0', legacy: '2.9.1',
    entry: 'scripts/hive.py', sha256: 'a'.repeat(64), dispatch: 'local-inventory-v2', tools: {'hive-check.mjs': 'b'.repeat(64)},
    requires: {python: [3, 10], platforms: {'darwin-arm64': '真机已验'}},
    artifacts: {['1'.repeat(64)]: ['26.13.0', 'public', '2'.repeat(64), '3'.repeat(64), '4'.repeat(64)],
                ['5'.repeat(64)]: ['26.13.0', 'plugin', '6'.repeat(64), '3'.repeat(64), '7'.repeat(64)]},
    baselines: {}, upgrade_from: ['2.11.0'], channels: {preview: {path: 'preview/', manifest: 'preview/preview.json'}}, previewFrom: []};
  fs.writeFileSync(path.join(td, 'stable.json'), JSON.stringify(stable));
  fs.writeFileSync(path.join(td, 'package.json'), JSON.stringify({version: '2.12.0'}));
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ch-home-')));
  const code = (sub) => `
import sys, json, io, contextlib, os
sys.path.insert(0, ${JSON.stringify(path.join(td, 'scripts'))})
import hive
hive.scripts=__import__('pathlib').Path(${JSON.stringify(path.join(td, 'scripts'))})
b=io.StringIO()
try:
    with contextlib.redirect_stdout(b): hive.channel_dispatch('', ${JSON.stringify(sub)})
except SystemExit as e:
    print('EXIT', str(e)); sys.exit(0)
print(b.getvalue().strip())
`;
  for (const sub of [['channel', 'status'], ['channel', 'join']]) {
    const r = spawnSync(PY, ['-IBu', '-X', 'utf8', '-c', code(sub)], {cwd: ROOT, encoding: 'utf8', env: {...process.env, PYTHONUTF8: '1', HOME: home}});
    assert.equal(r.status, 0, r.stderr);
    const out = r.stdout.trim();
    assert.ok(out.includes('预览') && out.includes('尚未开放'), out);
    assert.ok(!fs.existsSync(path.join(home, '.dsbot-hive', 'channel.json')), '未开放时零写 channel.json');
  }
  fs.rmSync(td, {recursive: true, force: true}); fs.rmSync(home, {recursive: true, force: true});
});
