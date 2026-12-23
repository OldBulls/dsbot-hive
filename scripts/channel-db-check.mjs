#!/usr/bin/env node
// 2.12.0 · 两代数据库结构 / 迁移水位门禁（A 类，合成库，不触真实 HOME）。
// 只核表/字段/索引/伴随文件/迁移水位/两代合法字段集合：不声称证明真实两代代码可互读互写。
// 用法: node scripts/channel-db-check.mjs --mode structure-gate [--root <dir>] [--formal-watermark N]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';

const args = process.argv.slice(2);
const mode = args[args.indexOf('--mode') + 1] || 'structure-gate';
const root = path.resolve(args[args.indexOf('--root') + 1] && args.indexOf('--root') >= 0 ? args[args.indexOf('--root') + 1] : process.cwd());
const fwArg = args.indexOf('--formal-watermark');
const migDir = path.join(root, 'templates', 'workbench-shell', 'src', 'migrations');

function schemaOf(db) {
  const tables = db.prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
  const indexes = db.prepare("SELECT name, tbl_name FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
  const cols = {};
  for (const t of tables) cols[t.name] = db.prepare(`PRAGMA table_info(${JSON.stringify(t.name)})`).all().map((c) => c.name).sort();
  return {tables: tables.map((t) => t.name), cols, indexes: indexes.map((i) => i.name)};
}

function apply(db, files, n) {
  let applied = 0;
  for (const f of files.slice(0, n)) {
    db.exec(fs.readFileSync(path.join(migDir, f), 'utf8'));
    applied += 1;
    // 与 src/db.mjs 的迁移台账一致：每个迁移登记一行 watermark
    try {
      db.prepare('INSERT INTO schema_migrations(version, name, checksum, applied_at) VALUES (?, ?, ?, ?)').run(applied, f, 'synthetic', 0);
    } catch {}
  }
  return applied;
}

function main() {
  const files = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
  const db = new DatabaseSync(':memory:');
  let migrationWatermarkOk = false, structureGatePass = false, writableRollbackBlocked = true;
  try {
    const applied = apply(db, files, files.length);
    const s = schemaOf(db);
    structureGatePass = applied === files.length && s.tables.includes('schema_migrations') && s.tables.length > 1;
    let rows = [];
    try { rows = db.prepare('SELECT version FROM schema_migrations ORDER BY version').all(); } catch {}
    const maxV = rows.length ? Math.max(...rows.map((r) => Number(r.version))) : 0;
    migrationWatermarkOk = maxV === files.length;
    const fw = fwArg >= 0 ? Number(args[fwArg + 1]) : files.length;
    let blocked = false;
    if (fw < files.length) {
      const db2 = new DatabaseSync(':memory:');
      apply(db2, files, fw);
      const old = schemaOf(db2);
      // 两代字段集合不同 → 只读兼容但写入式回退无保证 → block
      for (const t of s.tables) {
        if (!old.cols[t]) { blocked = true; continue; }
        if (JSON.stringify(old.cols[t]) !== JSON.stringify(s.cols[t])) blocked = true;
      }
    }
    writableRollbackBlocked = blocked || !structureGatePass || !migrationWatermarkOk;
    const out = {
      ok: structureGatePass && migrationWatermarkOk,
      mode,
      structureGatePass,
      migrationWatermarkOk,
      writableRollbackBlocked,
      tables: s.tables.length,
      indexes: s.indexes.length,
      migrations: files.length,
      maxMigrationVersion: maxV,
      note: '仅结构/迁移水位门禁（合成库）；不证明真实两代代码互读互写，写入式回退以 M2 真机为准。',
    };
    // 伴随文件（-wal/-shm）检查：临时文件库开 WAL
    try {
      const td = fs.mkdtempSync(path.join(os.tmpdir(), 'chdb-'));
      const fdb = new DatabaseSync(path.join(td, 'x.sqlite'));
      fdb.exec('PRAGMA journal_mode=WAL; CREATE TABLE t(a INTEGER); INSERT INTO t VALUES(1);');
      const ex = fs.existsSync(path.join(td, 'x.sqlite-wal'));
      out.walCompanionOk = ex;
      fdb.close();
      fs.rmSync(td, {recursive: true, force: true});
    } catch (e) {
      out.walCompanionOk = false;
    }
    console.log(JSON.stringify(out, null, 2));
    process.exitCode = out.ok ? 0 : 1;
  } catch (e) {
    console.log(JSON.stringify({ok: false, mode, structureGatePass: false, migrationWatermarkOk: false,
      writableRollbackBlocked: true, error: String(e && e.message || e)}, null, 2));
    process.exitCode = 1;
  }
}

main();
