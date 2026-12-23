// 2.14.0 · A组静态守卫：win_native.handle 位置参数错位 4 处已修（0 处）+ S-1-3-4 + hive.ps1 两处
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const winSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'win_native.py'), 'utf8');
const ps1 = fs.readFileSync(path.join(ROOT, 'scripts', 'hive.ps1'), 'utf8');

// 与设计 §4 A1 一致：handle( 调用第 4 个「位置」参数不得是数值常量（flags 必须走 flags=），也不得 ≥5 个位置参数
function handleCallViolations(src) {
  const out = [];
  const lines = src.split(/\r?\n/);
  lines.forEach((line, i) => {
    for (const m of line.matchAll(/handle\(([^()]*)\)/g)) {
      const parts = m[1].split(',').map((s) => s.trim()).filter(Boolean);
      const pos = parts.filter((s) => !s.includes('='));
      if (pos.length >= 4 && /^(0x[0-9a-fA-F]+|\d+)$/.test(pos[3])) out.push({line: i + 1, text: line.trim().slice(0, 120)});
      if (pos.length >= 5) out.push({line: i + 1, text: line.trim().slice(0, 120)});
    }
  });
  return out;
}

test('A1: win_native.handle 4 处 flags 位置参数错位已修（现状 0 处；旧写法仍能判违规）', () => {
  assert.deepEqual(handleCallViolations(winSrc), [], 'win_native.py 不应再有 handle 位置参数错位');
  // 反例：2.13.0 的旧写法必须能被守卫抓到
  const old = 'def f():\n    with handle(p,0x20080,7,0x02100000) as h:\n        pass\n';
  assert.equal(handleCallViolations(old).length, 1);
  assert.match(winSrc, /handle\(p,\s*0x20080,\s*7,\s*flags=0x02100000\)/);
  assert.match(winSrc, /handle\(p,\s*0x40000000,\s*7,\s*flags=0x02200000\)/);
});

test('A5: _sid_allowed 白名单含 OWNER RIGHTS S-1-3-4（不放宽 existing_ace_allowed）', () => {
  assert.match(winSrc, /S-1-5-18'[^\n]*S-1-5-32-544'[^\n]*S-1-3-0'[^\n]*S-1-3-4'/);
  assert.match(winSrc, /def existing_ace_allowed\(ace_type,mask,trusted_subject\)/);
  assert.match(winSrc, /return ace_type==ACCESS_ALLOWED_ACE_TYPE and bool\(trusted_subject\)/);
});

test('A2/A3: hive.ps1 py -0p 逐行取末 token（无旧正则）；含 -X utf8', () => {
  assert.ok(!ps1.includes("\\s(.*python.*\\.exe)\\s"), '旧 py -0p 正则应已删除');
  assert.ok(ps1.includes('-split'), '应逐行 split');
  assert.ok(ps1.includes('Select-Object -Last 1'), '应取末 token');
  assert.ok(ps1.includes("'-X','utf8','-IBu'") || /-X['"]?\s*,\s*['"]utf8/.test(ps1), "应加 -X utf8");
  assert.ok(!ps1.includes("@('-IBu'"), '旧 -IBu 参数串应已改掉');
});

// 与 hive.ps1 同口径的 token 规则（pwsh: $line -split '\s+' | ? {$_} | Select -Last 1）
function py0Token(line) {
  const toks = line.split(/\s+/).filter(Boolean);
  const tok = toks.length ? toks[toks.length - 1] : '';
  return tok && /^[A-Za-z]:\\/.test(tok) && /\.exe$/.test(tok) ? tok : null;
}

test('A2: py -0p 真实格式（行尾无空格）捕获为纯路径，不吃 -V 前缀', () => {
  assert.equal(py0Token(' -V:3.15 *        C:\\hostedtoolcache\\windows\\Python\\3.15.3\\x64\\python.exe'),
    'C:\\hostedtoolcache\\windows\\Python\\3.15.3\\x64\\python.exe');
  assert.equal(py0Token(' -V:3.12          C:\\Python312\\python.exe'), 'C:\\Python312\\python.exe');
  assert.equal(py0Token('Installed Pythons found by py.exe Launcher for Windows'), null);
  assert.equal(py0Token(' -V:3.12 *'), null);
});
