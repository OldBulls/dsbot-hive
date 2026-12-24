// 2.15.0 · A2: hive.py safe() 矩阵（win32 13 例 = 4 通过 + 9 拒绝；POSIX 4 例）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PY = process.env.PYTHON3 || (process.platform === 'win32' ? 'python' : 'python3');
const run = (code) => spawnSync(PY, ['-IBu', '-X', 'utf8', '-c', code], {cwd: ROOT, encoding: 'utf8', env: {...process.env, PYTHONUTF8: '1'}, timeout: 120000});
const lastJson = (r) => JSON.parse(String(r.stdout || '').trim().split('\n').pop());

test('A2: hive.py safe() POSIX 4 例（绝对规范通过；相对 / .. / 符号链接解析不等均拒）', {skip: process.platform === 'win32'}, () => {
  const td = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hive-safe-')));
  const good = path.join(td, 'sub dir', 'x.md');
  fs.mkdirSync(path.dirname(good), {recursive: true});
  fs.writeFileSync(good, 'x');
  const link = path.join(td, 'link');
  try { fs.symlinkSync(good, link); } catch {}
  const code = [
    'import sys, os, json',
    'sys.path.insert(0, ' + JSON.stringify(path.join(ROOT, 'scripts')) + ')',
    'import hive',
    'from pathlib import Path',
    'td = Path(' + JSON.stringify(td) + ')',
    "good = td / 'sub dir' / 'x.md'",
    "sl = td / 'link'",
    'def ok(p):',
    '    try: hive.safe(p); return True',
    '    except SystemExit: return False',
    "res = [{'id': 'pass-abs-canonical', 'ok': ok(good)},",
    "       {'id': 'reject-relative', 'ok': not ok(Path('relative/x.md'))},",
    "       {'id': 'reject-dotdot', 'ok': not ok(Path(str(td) + '/../' + td.name + '/x.md'))},",
    "       {'id': 'reject-noncanonical-symlink', 'ok': not ok(sl)}]",
    'print(json.dumps(res))',
  ].join('\n');
  const r = run(code);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const out = lastJson(r);
  assert.equal(out.length, 4);
  assert.deepEqual(out.filter((x) => x.ok).map((x) => x.id), out.map((x) => x.id), JSON.stringify(out));
  fs.rmSync(td, {recursive: true, force: true});
});

test('A2: hive.py safe() win32 13 例（4 通过 + 9 拒绝：相对/../盘符相对/设备命名空间/UNC/ADS/尾点空格/设备名）', {skip: process.platform !== 'win32'}, () => {
  const passes = [
    'C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\x',
    'C:\\Users\\runneradmin\\AppData\\Local\\Temp\\x',
    'C:\\Users\\张三\\我的 文档\\x',
    'C:\\',
  ];
  const rejectGroups = [
    ['relative\\x'],
    ['C:\\a\\..\\x'],
    ['C:foo'],
    ['\\\\?\\C:\\x'],
    ['\\\\.\\x'],
    ['\\\\server\\share\\x'],
    ['C:\\a\\b:c'],
    ['C:\\x.', 'C:\\x '],
    ['C:\\CON', 'C:\\COM1.txt'],
  ];
  const code = [
    'import sys, json',
    'sys.path.insert(0, ' + JSON.stringify(path.join(ROOT, 'scripts')) + ')',
    'import hive',
    'from pathlib import PureWindowsPath',
    'def ok(s):',
    '    try: hive.safe(PureWindowsPath(s)); return True',
    '    except SystemExit: return False',
    'passes = ' + JSON.stringify(passes),
    'groups = ' + JSON.stringify(rejectGroups),
    'out = [{"id": "pass-%d" % i, "ok": ok(s)} for i, s in enumerate(passes)]',
    'for i, g in enumerate(groups):',
    '    out.append({"id": "reject-%d" % i, "ok": all(not ok(s) for s in g)})',
    'print(json.dumps(out))',
  ].join('\n');
  const r = run(code);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const out = lastJson(r);
  assert.equal(out.length, 13, 'win32 13 例 = 4 通过 + 9 拒绝');
  assert.deepEqual(out.filter((x) => x.ok).map((x) => x.id), out.map((x) => x.id), JSON.stringify(out));
});
