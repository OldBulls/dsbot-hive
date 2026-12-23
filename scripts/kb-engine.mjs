#!/usr/bin/env node
// 2.13.0 · kb-engine CLI：status / index / search / digest-candidates / serve / verify（零第三方依赖，JSON 输出）。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {indexVault, searchIndex, statusIndex, verifyIndex, digestCandidates, writeProposals} from './lib/kb-index.mjs';
import {startKbServer} from './lib/kb-http.mjs';
import {assertVault} from './lib/kb-path.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOME = os.homedir();
const DEFAULT_STATE = path.join(HOME, '.dsbot-hive', 'kb');

const argv = process.argv.slice(2);
const cmd = argv[0];
function opt(name, dflt = null) {
  const i = argv.indexOf(name);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : dflt;
}
function flag(name) { return argv.includes(name); }

function readState() {
  try { return JSON.parse(fs.readFileSync(path.join(HOME, '.dsbot-hive', 'state.json'), 'utf8')); } catch { return null; }
}
function resolveVault() {
  const v = opt('--vault');
  if (v) return v;
  const st = readState();
  if (st && st.vaultPath) return st.vaultPath;
  throw new Error('KB_VAULT_MISSING: 未指定 --vault 且 ~/.dsbot-hive/state.json 无 vaultPath（不猜路径）');
}
function out(o) { console.log(JSON.stringify(o, null, 2)); }

async function main() {
  const stateDir = opt('--state', DEFAULT_STATE);
  if (!cmd || cmd === '--help' || cmd === '-h') {
    out({usage: 'node scripts/kb-engine.mjs <status|index|search|digest-candidates|serve|verify> [--vault <dir>] [--state <dir>] [--limit N] [--date YYYY-MM-DD]'});
    return;
  }
  if (cmd === 'status') {
    let vault = null; let warnings = [];
    try { vault = resolveVault(); } catch (e) { warnings.push(String(e.message || e)); }
    const st = statusIndex({stateDir, vault});
    // pending 估计：未索引或 mtime 变的 vault 文件数（只读，不读文件内容）
    let pending = null;
    try {
      if (vault) {
        const {listVaultFiles} = await import('./lib/kb-path.mjs');
        const real = fs.realpathSync(vault);
        const scan = listVaultFiles(real, {includeInbox: flag('--include-inbox')});
        let known = new Set();
        try {
          const {DatabaseSync} = await import('node:sqlite');
          const db = new DatabaseSync(path.join(path.resolve(stateDir), 'index.sqlite'), {readOnly: true});
          known = new Set(db.prepare('SELECT path FROM files').all().map((r) => r.path));
          db.close();
        } catch {}
        pending = scan.files.filter((f) => !known.has(f)).length;
      }
    } catch {}
    out({...st, pending, warnings: [...(st.warnings || []), ...warnings]});
    return;
  }
  if (cmd === 'index') {
    const vault = resolveVault();
    const st = readState();
    const r = indexVault({vault, stateDir, includeInbox: flag('--include-inbox'), state: st});
    out(r);
    return;
  }
  if (cmd === 'search') {
    const q = argv[1] && !argv[1].startsWith('--') ? argv[1] : opt('--query', '');
    const limit = Number(opt('--limit', '10'));
    out(searchIndex({stateDir, query: q, limit}));
    return;
  }
  if (cmd === 'digest-candidates') {
    const vault = resolveVault();
    const st = readState();
    const date = opt('--date', null);
    if (flag('--write-proposals')) {
      out(writeProposals({vault, date, limit: Number(opt('--limit', '3')), state: st}));
    } else {
      out(digestCandidates({vault, date, limit: Number(opt('--limit', '20')), state: st}));
    }
    return;
  }
  if (cmd === 'verify') {
    out(verifyIndex(stateDir));
    return;
  }
  if (cmd === 'serve') {
    const vault = resolveVault();
    const st = readState();
    assertVault(vault, st); // §4.1 全局不变量：serve 入口先做 vault 根 + 私密库双向隔离校验
    const host = opt('--host', '127.0.0.1');
    const port = Number(opt('--port', '8790'));
    const tokenFile = opt('--token-file', null);
    const r = await startKbServer({stateDir, vault, state: st, tokenFile, host, port});
    out({ok: true, service: 'kb-engine', host: r.host, port: r.port, tokenFile: r.tokenFile, version: '2.13.0'});
    const stop = () => { try { r.server.close(); } catch {} process.exit(0); };
    process.on('SIGINT', stop); process.on('SIGTERM', stop);
    return;
  }
  out({ok: false, error: {code: 'KB_UNKNOWN_CMD', message: '未知子命令：' + cmd}});
  process.exitCode = 1;
}

main().catch((e) => {
  out({ok: false, error: {code: e.code || 'KB_ERROR', message: String(e.message || e)}});
  process.exitCode = 1;
});
