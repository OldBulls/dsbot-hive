#!/usr/bin/env node
// W2150 · A12 升级链真实创建（空 ~/.dsbot-hive 起步）+ A13 耗时（Windows CI）。
import {spawn, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const PY = process.env.PYTHON3 || (process.platform === 'win32' ? 'python' : 'python3');
const RESULTS = [];
const rec = (id, ok, detail) => { RESULTS.push({id, ok: !!ok, detail: String(detail).slice(0, 500)}); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + String(detail).slice(0, 240)); };

if (process.platform !== 'win32') {
  console.log(JSON.stringify({task: 'W2150', kind: 'upgrade-create-win', skipped: true, reason: 'windows-only'}));
  process.exit(0);
}

function py(code, env, timeout = 180000) {
  return spawnSync(PY, ['-IBu', '-X', 'utf8', '-c', code], {
    cwd: ROOT, encoding: 'utf8', timeout, env: {...process.env, PYTHONUTF8: '1', ...env},
  });
}

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'w2150-create-'));
const env = {USERPROFILE: home, HOME: home};

// ---- A12: 空 HIVE → ensure_orders → new_order → proof_dir → proof_write → proof_read → channel ----
const createCode = [
  'import sys, json',
  'sys.path.insert(0, ' + JSON.stringify(path.join(ROOT, 'scripts')) + ')',
  'import hive_upgrade, portable, channel',
  'hive_upgrade.ensure_orders()',
  "oid, row = hive_upgrade.new_order('2.15.0', '升级', 'a'*64, ['w2150-entity'], 'b'*64)",
  'pd = portable.proof_dir()',
  "pp = portable.proof_write(oid, 'xxx', {'ok': True, 'step': 1})",
  "got = portable.proof_read(oid, 'xxx')",
  "channel.select('stable')",
  "rows = hive_upgrade.load_orders()",
  "raw = json.loads((hive_upgrade.ORDERS / '2.15.0.json').read_text(encoding='utf-8'))",
  "print(json.dumps({'oid': oid, 'proof': str(pp), 'got': got, 'proofdir': str(pd), 'readback': (oid in rows and rows[oid].get('原号') == oid), 'raw_ok': isinstance(raw, list) and len(raw) >= 1}, ensure_ascii=False))",
].join('\n');
let cr;
try { cr = py(createCode, env); } catch (e) { cr = {status: 1, stderr: String(e), stdout: ''}; }
let info = null;
try { info = JSON.parse(String(cr.stdout || '').trim().split('\n').pop()); } catch {}
rec('create-chain', cr.status === 0 && info && info.got && info.got.ok === true,
  'rc=' + cr.status + ' ' + (cr.stderr || '').slice(-200) + ' ' + JSON.stringify(info && {oid: info.oid, proof: info.proof}));
rec('create-chain-readback', !!(info && info.readback === true && info.raw_ok === true),
  'new_order 后 load_orders() 读回 oid + orders/2.15.0.json json.loads 成功 ' + JSON.stringify(info && {readback: info.readback, raw_ok: info.raw_ok}));

const hive = path.join(home, '.dsbot-hive');
const objects = [
  [hive, true], [path.join(hive, 'orders'), true], [path.join(hive, 'proofs'), true],
  [path.join(hive, 'orders', '2.15.0.json'), false],
  [path.join(hive, 'proofs', (info ? info.oid : '') + '-xxx.json'), false],
  [path.join(hive, 'channel.json'), false],
];

const verifyCode = [
  'import sys, json, ctypes as c',
  'sys.path.insert(0, ' + JSON.stringify(path.join(ROOT, 'scripts')) + ')',
  'import win_native',
  'items = json.loads(' + JSON.stringify(JSON.stringify(objects)) + ')',
  'res = []',
  'for p, isdir in items:',
  '    try:',
  '        with win_native.handle(p) as h:',
  '            if isdir: win_native.private_dir_ok(h)',
  '            else: win_native.checked(h)',
  '            owner, acl, sd = win_native._security(h)',
  '            try:',
  '                flags = c.c_ushort()',
  "                win_native.api(win_native.A,'GetSecurityDescriptorControl',win_native.B,win_native.V,win_native.V,win_native.V)(sd, win_native.R(flags), win_native.R(win_native.D()))",
  '                af = win_native._ace0(h)[1]',
  "                res.append({'path': p, 'dir': isdir, 'ok': True, 'protected': bool(flags.value & 0x1000), 'aceFlags': af, 'aclFingerprint': win_native._sd_fp(sd)})",
  '            finally: win_native.free(sd)',
  '    except Exception as e:',
  "        res.append({'path': p, 'dir': isdir, 'ok': False, 'error': str(e)[:200]})",
  "print(json.dumps(res, ensure_ascii=False))",
].join('\n');
const vr = py(verifyCode, env);
let vres = null;
try { vres = JSON.parse(String(vr.stdout || '').trim().split('\n').pop()); } catch {}
const allOk = Array.isArray(vres) && vres.length === objects.length && vres.every((x) => x.ok && x.protected
  && (x.dir ? x.aceFlags === 3 : x.aceFlags === 0) && (x.aceFlags & 0x10) === 0 && x.aclFingerprint);
rec('create-objects-strict', !!allOk, JSON.stringify(vres && vres.map((x) => ({p: path.basename(x.path), ok: x.ok, protected: x.protected, aceFlags: x.aceFlags}))));
if (Array.isArray(vres)) for (const x of vres) console.log('  object', x.path, JSON.stringify({ok: x.ok, protected: x.protected, aceFlags: x.aceFlags, err: x.error}));

// ---- 2.14.0 继承 ACL（非 protected）夹具 → ensure_orders / proof_dir → harden_dir ----
const home2 = fs.mkdtempSync(path.join(os.tmpdir(), 'w2150-create-legacy-'));
const env2 = {USERPROFILE: home2, HOME: home2};
const legacyCode = [
  'import os, sys, json',
  'sys.path.insert(0, ' + JSON.stringify(path.join(ROOT, 'scripts')) + ')',
  'import hive_upgrade, portable',
  'h = os.path.join(os.environ["USERPROFILE"], ".dsbot-hive")',
  'for d in (h, os.path.join(h, "orders"), os.path.join(h, "proofs")): os.makedirs(d, exist_ok=True)',
  'open(os.path.join(h, "orders", "2.14.0.json"), "w").write("[]")',
  'hive_upgrade.ensure_orders(); portable.proof_dir()',
  'print(json.dumps({"hive": portable.private_dir_ok(h) is True, "orders": portable.private_dir_ok(hive_upgrade.ORDERS) is True, "proofs": portable.private_dir_ok(portable.proof_dir()) is True}))',
].join('\n');
const lr = py(legacyCode, env2);
let lj = null;
try { lj = JSON.parse(String(lr.stdout || '').trim().split('\n').pop()); } catch {}
rec('legacy-inherited-acl-repaired', lr.status === 0 && lj && lj.hive && lj.orders && lj.proofs,
  'rc=' + lr.status + ' ' + JSON.stringify(lj) + ' ' + (lr.stderr || '').slice(-200));

// ---- A13: 全新空 stateDir 首启用 + strict 取证 + 耗时 ----
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'w2150-a13-'));
const vault = path.join(tmp, 'vault');
fs.mkdirSync(path.join(vault, '10_Wiki'), {recursive: true});
fs.writeFileSync(path.join(vault, '10_Wiki', 'a.md'), '---\ntitle: 知识库检索设计\ndoc_type: concept\nvalue_score: 4\n---\n# 知识库检索设计\n\n本地 SQLite FTS5 全文检索。\n');
fs.writeFileSync(path.join(vault, '10_Wiki', 'b.md'), '---\ntitle: 升级备份\ndoc_type: concept\nvalue_score: 3\n---\n# 升级备份\n\n备份清单 .hive-backup-tree.json 完整性校验。\n');
const state1 = path.join(tmp, 'state-fresh');

const before = fs.existsSync(state1) ? fs.readdirSync(state1) : null;
const t0 = Date.now();
const ir = spawnSync(process.execPath, ['scripts/kb-engine.mjs', 'index', '--vault', vault, '--state', state1], {cwd: ROOT, encoding: 'utf8', timeout: 180000});
const tIndex = Date.now() - t0;
let ij = null;
try { ij = JSON.parse(String(ir.stdout || '')); } catch {}
const sf = ij && ij.strict;
const names = sf && Array.isArray(sf.files) ? sf.files.map((x) => x.name) : [];
rec('fresh-index-rc0', ir.status === 0 && ij && ij.ok === true, 'rc=' + ir.status + ' ms=' + tIndex + ' ' + (ir.stderr || '').slice(-200));
rec('strict-evidence', !!sf && sf.ok === true && sf.mode === 'acl' && sf.files.length === 3
  && JSON.stringify(names) === JSON.stringify(['index.sqlite', 'index.sqlite-wal', 'index.sqlite-shm'])
  && sf.files.every((x) => x.present === true && x.skipped === false && x.strict === true && x.ok === true && x.protected === true && x.aceFlags === 0),
  JSON.stringify({ok: sf && sf.ok, mode: sf && sf.mode, names, flags: sf && sf.files.map((x) => ({present: x.present, strict: x.strict, protected: x.protected, aceFlags: x.aceFlags}))}));
const after = fs.readdirSync(state1).sort();
rec('state-after-close', after.includes('index.sqlite'), 'before=' + JSON.stringify(before) + ' after=' + JSON.stringify(after));

// 单次 win_native --check-private 实测
const tcp0 = Date.now();
const cpr = spawnSync(PY, ['-I', '-X', 'utf8', path.join(ROOT, 'scripts', 'win_native.py'), '--check-private', path.join(state1, 'index.sqlite')], {cwd: ROOT, encoding: 'utf8', timeout: 60000});
const tCheck = Date.now() - tcp0;
let cpj = null; try { cpj = JSON.parse(cpr.stdout); } catch {}
rec('check-private-time', cpr.status === 0 && cpj && cpj.ok === true, 'ms=' + tCheck + ' ' + String(cpr.stdout).slice(0, 200));

// 同进程第二次写不再起 Python（ensured Set 命中）
const K = await import('../../lib/kb-index.mjs');
const state2 = path.join(tmp, 'state-twice');
const a0 = Date.now(); const iv1 = K.indexVault({vault, stateDir: state2}); const d1 = Date.now() - a0;
const a1 = Date.now(); const iv2 = K.indexVault({vault, stateDir: state2}); const d2 = Date.now() - a1;
rec('ensured-set-second-write', iv1.ok === true && iv2.ok === true && d2 < d1,
  'firstMs=' + d1 + ' secondMs=' + d2);

// status 计时：perms:true 相对 perms:false 的增量 ≤ 300ms
const st0 = Date.now(); const s0 = K.statusIndex({stateDir: state1, vault, state: null, perms: false}); const dBase = Date.now() - st0;
const st1 = Date.now(); const s1 = K.statusIndex({stateDir: state1, vault, state: null, perms: true}); const dPerms = Date.now() - st1;
rec('status-perms-overhead', s1.permsOk === true && s1.permsMode === 'acl' && (dPerms - dBase) <= 300,
  'permsMs=' + dPerms + ' baseMs=' + dBase + ' delta=' + (dPerms - dBase) + ' permsOk=' + s1.permsOk
  + ' files=' + JSON.stringify((s1.permsFiles || []).map((x) => ({ok: x.ok, detail: x.detail, p: String(x.path).slice(-40)}))) + ' warnings=' + JSON.stringify(s1.warnings || []));

// kb serve 全新空 stateDir 首启用 rc0 + /health p50 ≤ 250ms + /search
const state3 = path.join(tmp, 'state-serve');
const srv = await startServe(vault, state3);
if (!srv) {
  rec('serve-fresh-rc0', false, 'kb serve 未在超时内输出 JSON');
} else {
  rec('serve-fresh-rc0', srv.ok === true && srv.port > 0, JSON.stringify({port: srv.port, version: srv.version}));
  const token = fs.readFileSync(srv.tokenFile, 'utf8').trim();
  const times = [];
  for (let i = 0; i < 5; i++) { const t = Date.now(); await httpJson(srv.port, '/health', 'GET', token); times.push(Date.now() - t); }
  times.sort((a, b) => a - b); const p50 = times[Math.floor(times.length / 2)];
  rec('health-p50', p50 <= 250, 'p50=' + p50 + 'ms samples=' + JSON.stringify(times));
  const st = Date.now(); const sr = await httpJson(srv.port, '/search', 'POST', token, {query: '知识库', limit: 5}); const sMs = Date.now() - st;
  rec('search-after-serve', sr.status === 200 && sr.body && Array.isArray(sr.body.items), 'ms=' + sMs + ' items=' + (sr.body && sr.body.items && sr.body.items.length));
  srv.proc.kill();
  await new Promise((r) => setTimeout(r, 500));
  rec('serve-fresh-no-index', !fs.existsSync(path.join(state3, 'index.sqlite')), 'stateDir=' + JSON.stringify(fs.readdirSync(state3).sort()));
}


// ---- A4 负例 / 自愈（R9 §9 A4，win32） -----------------------------------------
{
  const H = await import('../../lib/kb-http.mjs');
  const icacls = (args) => spawnSync('icacls', args, {encoding: 'utf8', timeout: 60000});
  const freshState = (name) => {
    const st = path.join(tmp, name);
    const r = spawnSync(process.execPath, ['scripts/kb-engine.mjs', 'index', '--vault', vault, '--state', st], {cwd: ROOT, encoding: 'utf8', timeout: 180000});
    return {st, ok: r.status === 0};
  };

  // 1) icacls <state> /grant "Authenticated Users:(OI)(CI)(M)" → permsOk false → 写模式硬修自愈 → true
  const a4a = freshState('state-a4-dir');
  const s0 = K.statusIndex({stateDir: a4a.st, vault, state: null, perms: true});
  rec('a4-status-true-before', a4a.ok && s0.permsOk === true && s0.permsMode === 'acl' && Array.isArray(s0.perms) && s0.perms.length === 0
    && (s0.permsFiles || []).length > 0 && s0.permsFiles.every((x) => !!x.aclFingerprint),
    'permsOk=' + s0.permsOk + ' files=' + (s0.permsFiles || []).length + ' fp=' + !!((s0.permsFiles || [])[0] || {}).aclFingerprint);
  const g1 = icacls([a4a.st, '/grant', '*S-1-5-11:(OI)(CI)(M)']);
  const s1 = K.statusIndex({stateDir: a4a.st, vault, state: null, perms: true});
  rec('a4-icacls-state-grant-false', s1.permsOk === false, 'icacls rc=' + g1.status + ' permsOk=' + s1.permsOk + ' details=' + JSON.stringify((s1.permsFiles || []).map((x) => x.ok)));
  K.indexVault({vault, stateDir: a4a.st});
  const s2 = K.statusIndex({stateDir: a4a.st, vault, state: null, perms: true});
  rec('a4-icacls-state-selfheal', s2.permsOk === true, 'write 后 permsOk=' + s2.permsOk);

  // 2) icacls <index.sqlite> /grant "Users:(R)" → permsOk false → harden_file 自愈 → true（只读 ACE 不放行）
  const a4b = freshState('state-a4-file');
  const g2 = icacls([path.join(a4b.st, 'index.sqlite'), '/grant', '*S-1-5-32-545:(R)']);
  const f1 = K.statusIndex({stateDir: a4b.st, vault, state: null, perms: true});
  rec('a4-icacls-file-readace-false', f1.permsOk === false, 'icacls rc=' + g2.status + ' permsOk=' + f1.permsOk);
  K.indexVault({vault, stateDir: a4b.st});
  const f2 = K.statusIndex({stateDir: a4b.st, vault, state: null, perms: true});
  rec('a4-icacls-file-selfheal', f2.permsOk === true, 'write 后 permsOk=' + f2.permsOk);

  // 3) KB_PRIVATE_FS_PROBE=0 → permsOk===null + KB_PERMS_UNVERIFIED；ensureToken 遇 null fail-closed
  const oldProbe = process.env.KB_PRIVATE_FS_PROBE;
  process.env.KB_PRIVATE_FS_PROBE = '0';
  try {
    const sp = K.statusIndex({stateDir: a4a.st, vault, state: null, perms: true});
    rec('a4-probe0-perms-null', sp.permsOk === null && (sp.warnings || []).some((w) => String(w).includes('KB_PERMS_UNVERIFIED')),
      'permsOk=' + sp.permsOk + ' warnings=' + JSON.stringify(sp.warnings || []));
    let code = null;
    try { H.ensureToken(a4a.st); } catch (e) { code = e.code || String(e.message || e).slice(0, 80); }
    rec('a4-probe0-ensuretoken-failclosed', code === 'KB_TOKEN_UNSAFE', 'ensureToken threw=' + code);
  } finally {
    if (oldProbe === undefined) delete process.env.KB_PRIVATE_FS_PROBE; else process.env.KB_PRIVATE_FS_PROBE = oldProbe;
  }

  // 4) 2.14.0 继承 ACL 的 stateDir + index.sqlite 直接 kb serve → 绑定前 ensurePrivateDir 硬修后通过
  const inh = path.join(tmp, 'state-a4-inherit');
  fs.mkdirSync(inh, {recursive: true});
  fs.copyFileSync(path.join(a4a.st, 'index.sqlite'), path.join(inh, 'index.sqlite'));
  const srv4 = await H.startKbServer({stateDir: inh, vault, state: null, host: '127.0.0.1', port: 0});
  rec('a4-inherit-state-serve-ok', !!(srv4 && srv4.port > 0), 'port=' + (srv4 && srv4.port));
  try { srv4.server.close(); } catch {}
  const s4 = K.statusIndex({stateDir: inh, vault, state: null, perms: true});
  rec('a4-inherit-state-healed', s4.permsOk === true, 'serve 后 permsOk=' + s4.permsOk);

  // 5) 库不存在 → permsOk===null、permsMode==='n/a'
  const sm = K.statusIndex({stateDir: path.join(tmp, 'state-a4-missing'), vault, state: null, perms: true});
  rec('a4-missing-state-null', sm.permsOk === null && sm.permsMode === 'n/a', 'permsOk=' + sm.permsOk + ' mode=' + sm.permsMode);
}

const out = {task: 'W2150', kind: 'upgrade-create-win', platform: process.platform, node: process.version,
  timing: {indexMs: tIndex, checkPrivateMs: tCheck, firstWriteMs: d1, secondWriteMs: d2, statusPermsMs: dPerms, statusBaseMs: dBase},
  results: RESULTS, ok: RESULTS.every((x) => x.ok)};
const outPath = process.env.XPLAT_UPGRADE_CREATE_OUT || path.join(ROOT, 'xplat-upgrade-create.json');
fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n');
console.log('UPGRADE_CREATE', out.ok ? 'PASS' : 'FAIL', RESULTS.filter((x) => x.ok).length + '/' + RESULTS.length);
process.exit(out.ok ? 0 : 1);

function startServe(vault, state) {
  return new Promise((resolve) => {
    const proc = spawn(process.execPath, ['scripts/kb-engine.mjs', 'serve', '--vault', vault, '--state', state, '--port', '0'], {cwd: ROOT, env: process.env, stdio: ['ignore', 'pipe', 'pipe']});
    let buf = '';
    let errbuf = '';
    let done = false;
    const timer = setTimeout(() => { if (!done) { done = true; console.log('serve timeout stdout=' + buf.slice(-400) + ' stderr=' + errbuf.slice(-200)); try { proc.kill(); } catch {} resolve(null); } }, 60000);
    proc.stdout.on('data', (d) => {
      buf += d;
      if (!done) {
        try { const j = JSON.parse(buf); if (j && j.port) { done = true; clearTimeout(timer); resolve({...j, proc}); } } catch {}
      }
    });
    proc.stderr.on('data', (d) => { errbuf += d; });
    proc.on('exit', (code) => { if (!done) { done = true; clearTimeout(timer); console.log('serve exit', code, buf.slice(-200), errbuf.slice(-200)); resolve(null); } });
  });
}

async function httpJson(port, p, method, token, body) {
  const res = await fetch('http://127.0.0.1:' + port + p, {method, headers: {'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'}, body: body ? JSON.stringify(body) : undefined});
  let j = null; try { j = await res.json(); } catch {}
  return {status: res.status, body: j};
}
