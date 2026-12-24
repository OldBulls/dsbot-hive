#!/usr/bin/env node
// 2.14.0 · kb-engine CLI：status / index / search / digest-candidates / serve / verify
//          + model install|status / compile / mcp / private <status|index|search|verify|compile|serve> / ext install
// 零第三方依赖，JSON 输出。所有向量扩展/模型缺件 → fail-open 回 2.13.0 FTS5 基础检索。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {indexVault, searchIndex, statusIndex, verifyIndex, digestCandidates, writeProposals} from './lib/kb-index.mjs';
import {startKbServer} from './lib/kb-http.mjs';
import {assertVault} from './lib/kb-path.mjs';
import {assertPrivateVault, privateStateDir} from './lib/kb-private.mjs';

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

const USAGE = 'node scripts/kb-engine.mjs <status|index|search|digest-candidates|serve|verify|model install|model status|model venv|compile|mcp|private <status|index|search|verify|compile|serve>|ext install> [--vault <dir>] [--state <dir>] [--limit N] [--date YYYY-MM-DD] [--vector auto|off] [--batch N] [--mirror ...] [--file <path>]。ext install 的 --mirror github 为 GitHub 直连（优先）；--mirror cn 走第三方 gh-proxy.com，共 3 次重试，偶发 TLS 断连，失败时可重试或改用 github 直连；JSON 会带 mirror 字段。';

async function main() {
  const stateDir = opt('--state', DEFAULT_STATE);
  if (!cmd || cmd === '--help' || cmd === '-h') { out({usage: USAGE}); return; }

  if (cmd === 'status') {
    let vault = null; let warnings = [];
    try { vault = resolveVault(); } catch (e) { warnings.push(String(e.message || e)); }
    const st = statusIndex({stateDir, vault, state: readState(), perms: true});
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
    out(indexVault({vault, stateDir, includeInbox: flag('--include-inbox'), state: readState()}));
    return;
  }
  if (cmd === 'search') {
    const q = argv[1] && !argv[1].startsWith('--') ? argv[1] : opt('--query', '');
    const limit = Number(opt('--limit', '10'));
    const vector = opt('--vector', 'auto');
    let qvec = null;
    if (vector !== 'off') {
      try {
        const st = statusIndex({stateDir});
        if (st.vector && st.vector.mode === 'hybrid') {
          const emb = await import('./lib/kb-embed.mjs');
          if (emb.embedAvailable()) qvec = await emb.queryEmbedOnce(q);
        }
      } catch { qvec = null; }
    }
    out(searchIndex({stateDir, query: q, limit, vector, qvec}));
    return;
  }
  if (cmd === 'digest-candidates') {
    const vault = resolveVault();
    const st = readState();
    const date = opt('--date', null);
    if (flag('--write-proposals')) out(writeProposals({vault, date, limit: Number(opt('--limit', '3')), state: st}));
    else out(digestCandidates({vault, date, limit: Number(opt('--limit', '20')), state: st}));
    return;
  }
  if (cmd === 'verify') { out(verifyIndex(stateDir)); return; }
  if (cmd === 'serve') {
    const vault = resolveVault();
    const st = readState();
    assertVault(vault, st);
    const host = opt('--host', '127.0.0.1');
    const port = Number(opt('--port', '8790'));
    const tokenFile = opt('--token-file', null);
    const r = await startKbServer({stateDir, vault, state: st, tokenFile, host, port});
    out({ok: true, service: 'kb-engine', host: r.host, port: r.port, tokenFile: r.tokenFile, version: '2.15.0'});
    const stop = () => { try { r.server.close(); } catch {} process.exit(0); };
    process.on('SIGINT', stop); process.on('SIGTERM', stop);
    return;
  }
  if (cmd === 'model') {
    const sub = argv[1] || '';
    const emb = await import('./lib/kb-embed.mjs');
    if (sub === 'status') { out(emb.embedStatus()); return; }
    if (sub === 'install') {
      out(await emb.modelInstall({mirror: opt('--mirror', 'hf-mirror'), file: opt('--file', null), force: flag('--force')}));
      return;
    }
    if (sub === 'venv') { out(emb.ensureVenv()); return; }
    out({ok: false, error: {code: 'KB_UNKNOWN_CMD', message: '未知 model 子命令：' + sub}}); process.exitCode = 1; return;
  }
  if (cmd === 'compile') {
    const {spawnSync} = await import('node:child_process');
    const args = [path.join(HERE, 'kb-compile.mjs'), '--state', stateDir, '--batch', String(opt('--batch', '64'))];
    if (opt('--limit')) args.push('--limit', String(opt('--limit')));
    const r = spawnSync(process.execPath, args, {encoding: 'utf8', timeout: 600000, windowsHide: true, env: {...process.env, HF_HUB_OFFLINE: '1', PYTHONUTF8: '1'}});
    const lines = (r.stdout || '').trim().split('\n');
    try { out(JSON.parse(lines[lines.length - 1])); } catch { out({ok: false, reason: 'KB_COMPILE_FAILED', stderr: (r.stderr || '').slice(-300)}); }
    return;
  }
  if (cmd === 'mcp') {
    const {runKbMcp} = await import('./kb-mcp.mjs');
    await runKbMcp({stateDir, vault: resolveVault(), state: readState()});
    return;
  }
  if (cmd === 'ext') {
    const sub = argv[1] || '';
    if (sub === 'install') {
      const kv = await import('./lib/kb-vector.mjs');
      const man = kv.readManifest();
      const pk = kv.platformKey(); const fn = kv.extFileName();
      const fileOpt = opt('--file', null);
      if (!fileOpt) {
        const r = await kv.extInstallFromMirror({mirror: opt('--mirror', 'github')});
        out(r); if (!r.ok) process.exitCode = 1; return;
      }
      const buf = fs.readFileSync(fileOpt);
      const h = (await import('node:crypto')).createHash('sha256').update(buf).digest('hex');
      const want = man && man.platforms && man.platforms[pk] && man.platforms[pk].sha256;
      if (want && h !== want) { out({ok: false, reason: 'KB_EXT_SHA_MISMATCH', expected: want, got: h}); process.exitCode = 1; return; }
      const dst = path.join(kv.EXT_HOME, pk, fn);
      fs.mkdirSync(path.dirname(dst), {recursive: true, mode: 0o700});
      fs.writeFileSync(dst, buf); fs.chmodSync(dst, 0o600);
      out({ok: true, platform: pk, sha256: h, path: dst, mirror: 'file'});
      return;
    }
    out({ok: false, error: {code: 'KB_UNKNOWN_CMD', message: '未知 ext 子命令：' + sub}}); process.exitCode = 1; return;
  }
  if (cmd === 'private') {
    const sub = argv[1] || '';
    const st = readState();
    const pst = opt('--private-state', privateStateDir());
    let pv; try { pv = assertPrivateVault(st && (st.privateVaultPath || st.private_vault_path), st); } catch (e) { out({ok: false, error: {code: e.code || 'KB_PRIVATE', message: String(e.message || e)}}); process.exitCode = 1; return; }
    if (sub === 'status') { out({...statusIndex({stateDir: pst, vault: pv, state: st, perms: true}), private: true}); return; }
    if (sub === 'index') { out({...indexVault({vault: pv, stateDir: pst, state: st, mode: 'private', includeInbox: true}), private: true}); return; }
    if (sub === 'verify') { out({...verifyIndex(pst), private: true}); return; }
    if (sub === 'search') {
      const q = argv[2] && !argv[2].startsWith('--') ? argv[2] : opt('--query', '');
      const vector = opt('--vector', 'auto');
      let qvec = null;
      if (vector !== 'off') {
        try {
          const stt = statusIndex({stateDir: pst});
          if (stt.vector && stt.vector.mode === 'hybrid') { const emb = await import('./lib/kb-embed.mjs'); if (emb.embedAvailable()) qvec = await emb.queryEmbedOnce(q); }
        } catch { qvec = null; }
      }
      out({...searchIndex({stateDir: pst, query: q, limit: Number(opt('--limit', '10')), vector, qvec, mode: 'private', vault: pv, state: st}), private: true});
      return;
    }
    if (sub === 'compile') {
      const {spawnSync} = await import('node:child_process');
      const r = spawnSync(process.execPath, [path.join(HERE, 'kb-compile.mjs'), '--state', pst, '--batch', String(opt('--batch', '64'))], {encoding: 'utf8', timeout: 600000, windowsHide: true});
      const lines = (r.stdout || '').trim().split('\n');
      try { out({...JSON.parse(lines[lines.length - 1]), private: true}); } catch { out({ok: false, reason: 'KB_COMPILE_FAILED', private: true}); }
      return;
    }
    if (sub === 'serve') {
      const r = await startKbServer({stateDir: pst, vault: pv, state: st, tokenFile: opt('--token-file', null), host: '127.0.0.1', port: Number(opt('--port', '8791')), mode: 'private'});
      out({ok: true, service: 'kb-engine-private', host: r.host, port: r.port, tokenFile: r.tokenFile, private: true});
      const stop = () => { try { r.server.close(); } catch {} process.exit(0); };
      process.on('SIGINT', stop); process.on('SIGTERM', stop);
      return;
    }
    out({ok: false, error: {code: 'KB_UNKNOWN_CMD', message: '未知 private 子命令：' + sub}}); process.exitCode = 1; return;
  }
  out({ok: false, error: {code: 'KB_UNKNOWN_CMD', message: '未知子命令：' + cmd}});
  process.exitCode = 1;
}

main().catch((e) => {
  out({ok: false, error: {code: e.code || 'KB_ERROR', message: String(e.message || e)}});
  process.exitCode = 1;
});
