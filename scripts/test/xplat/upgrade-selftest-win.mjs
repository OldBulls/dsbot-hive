#!/usr/bin/env node
// W2150 · D-10 产品路径自证（Windows CI 与 macOS 本地均可跑）：
// 直接调用 upgrade() 的真实备份/迁移/回滚，不经过 node --test 子进程。
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {upgrade} from '../../upgrade-workbench.mjs';
import {verifyBackup} from '../../lib/copy-tree.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const RESULTS = [];
const rec = (id, ok, detail) => { RESULTS.push({id, ok: !!ok, detail: String(detail).slice(0, 400)}); console.log((ok ? 'PASS ' : 'FAIL ') + id + ' ' + String(detail).slice(0, 220)); };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const tmpdir = (name) => fs.mkdtempSync(path.join(os.tmpdir(), name + '-'));

function write(root, rel, content) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), {recursive: true});
  fs.writeFileSync(full, content, 'utf8');
  return full;
}

function makeManifest(root, version, entries) {
  const files = Object.entries(entries).map(([rel, content]) => {
    write(root, rel, content);
    const buf = Buffer.from(content, 'utf8');
    return {path: rel, sha256: sha(buf), bytes: buf.length};
  });
  files.sort((a, b) => a.path.localeCompare(b.path));
  fs.writeFileSync(path.join(root, 'core-manifest.json'), JSON.stringify({schema: 1, template: 't', version, generatedAt: '', files}, null, 2));
  return files;
}

async function quietly(fn) {
  const log = console.log; const err = console.error;
  console.log = () => {}; console.error = () => {};
  try { return await fn(); } finally { console.log = log; console.error = err; }
}

const DB_MODULE = [
  "import {DatabaseSync} from 'node:sqlite';",
  "export function openDb(p){ const db = new DatabaseSync(p); db.exec('CREATE TABLE IF NOT EXISTS wb_meta (k TEXT PRIMARY KEY, v TEXT)'); return db; }",
  '',
].join('\n');

async function main() {
  const base = tmpdir('w2150-selftest');
  const pkg = path.join(base, 'pkg');
  const target = path.join(base, 'target');
  const backup = path.join(base, 'backup');
  fs.mkdirSync(pkg, {recursive: true});
  fs.mkdirSync(target, {recursive: true});

  makeManifest(pkg, '2.0.0', {'src/server.mjs': 'v2 server', 'src/db.mjs': DB_MODULE, 'public/app.css': 'v2 css'});
  makeManifest(target, '1.0.0', {'src/server.mjs': 'v1 server', 'src/db.mjs': DB_MODULE, 'public/app.css': 'v1 css'});

  // SQLite 迁移目标：data/workbench.sqlite（runMigrations 走目标自带 src/db.mjs 的 openDb）
  const dbFile = path.join(target, 'data', 'workbench.sqlite');
  fs.mkdirSync(path.dirname(dbFile), {recursive: true});
  const {DatabaseSync} = await import('node:sqlite');
  const db0 = new DatabaseSync(dbFile);
  db0.exec('CREATE TABLE IF NOT EXISTS wb_meta (k TEXT PRIMARY KEY, v TEXT)');
  db0.exec("INSERT OR REPLACE INTO wb_meta VALUES ('seed','1')");
  db0.close();

  // 1) 真实 upgrade()：备份 + 文件写入 + SQLite 迁移
  let r1;
  try {
    r1 = await quietly(() => upgrade({target, packageDir: pkg, backupDir: backup, skipSelftest: true}));
  } catch (e) { r1 = {ok: false, error: String(e && e.message || e)}; }
  rec('upgrade-ok', r1.ok === true, JSON.stringify({ok: r1.ok, error: r1.error || null, counts: r1.counts}));
  rec('upgrade-files', fs.readFileSync(path.join(target, 'src/server.mjs'), 'utf8') === 'v2 server', 'src/server.mjs → v2 server');
  rec('migration-ok', !!(r1.migration && r1.migration.ok === true && r1.migration.dbPath), JSON.stringify(r1.migration || null));
  let vb = false; let vbDetail = '';
  try { const v = verifyBackup(r1.backupDir); vb = v.ok === true; vbDetail = JSON.stringify(v).slice(0, 200); } catch (e) { vbDetail = String(e.message || e); }
  rec('backup-verify', vb, vbDetail);
  rec('backup-manifest', fs.existsSync(path.join(r1.backupDir, '.hive-backup-tree.json')), '备份目录含 .hive-backup-tree.json');

  // 2) 失败路径 → 自动回滚：清单里有的文件在发布目录缺失 → 写文件阶段抛错 → rollback
  const pkg2 = path.join(base, 'pkg2');
  makeManifest(pkg2, '3.0.0', {'src/server.mjs': 'v3 server', 'src/new-file.mjs': 'new in v3'});
  fs.rmSync(path.join(pkg2, 'src/new-file.mjs'), {force: true});
  let r2;
  try {
    r2 = await quietly(() => upgrade({target, packageDir: pkg2, backupDir: path.join(base, 'backup2'), skipSelftest: true}));
  } catch (e) { r2 = {ok: false, error: String(e && e.message || e)}; }
  rec('upgrade-fail-rollback', r2.ok === false && r2.rollbackOk === true, JSON.stringify({ok: r2.ok, rollbackOk: r2.rollbackOk, error: r2.error || null}));
  rec('rollback-restores', fs.readFileSync(path.join(target, 'src/server.mjs'), 'utf8') === 'v2 server'
    && !fs.existsSync(path.join(target, 'src/new-file.mjs')), '回滚后 src/server.mjs=v2 且新增件消失');

  // 3) P0-2：回滚一次后连续第二次 upgrade() 备份成功且 verifyBackup 通过
  makeManifest(pkg2, '3.0.0', {'src/server.mjs': 'v3 server', 'src/new-file.mjs': 'new in v3'});
  let r3;
  try { r3 = await quietly(() => upgrade({target, packageDir: pkg2, backupDir: path.join(base, 'backup3'), skipSelftest: true})); }
  catch (e) { r3 = {ok: false, error: String(e && e.message || e)}; }
  let vb3 = false; let vb3Detail = '';
  try { const v = verifyBackup(r3.backupDir); vb3 = v.ok === true; vb3Detail = JSON.stringify(v).slice(0, 200); } catch (e) { vb3Detail = String(e.message || e); }
  rec('second-upgrade-after-rollback', r3.ok === true && vb3, JSON.stringify({ok: r3.ok, verify: vb3Detail}));
  rec('second-upgrade-files', fs.readFileSync(path.join(target, 'src/server.mjs'), 'utf8') === 'v3 server'
    && fs.existsSync(path.join(target, 'src/new-file.mjs')), '第二次 upgrade 后 v3 文件到位');

  const out = {task: 'W2150', kind: 'upgrade-selftest-win', platform: process.platform, node: process.version,
    results: RESULTS, ok: RESULTS.every((x) => x.ok)};
  const outPath = process.env.XPLAT_UPGRADE_SELFTEST_OUT || path.join(ROOT, 'xplat-upgrade-selftest.json');
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n');
  console.log('UPGRADE_SELFTEST', out.ok ? 'PASS' : 'FAIL', RESULTS.filter((x) => x.ok).length + '/' + RESULTS.length);
  process.exit(out.ok ? 0 : 1);
}

main().catch((e) => {
  console.log('FAIL fatal ' + String(e && e.stack || e).slice(0, 600));
  process.exit(1);
});
