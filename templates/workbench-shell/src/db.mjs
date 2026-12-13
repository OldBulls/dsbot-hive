/**
 * SQLite 封装与迁移执行器（通用层）
 *
 * - 只用 Node 内置 `node:sqlite`，零第三方依赖；
 * - 迁移文件按 `数字_名称.sql` 排序执行，逐条记录 checksum，改动已执行过的迁移会直接报错（防篡改）；
 * - 数据文件权限强制 0600（`:memory:` 除外）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { sha256Hex } from './lib/hash.mjs';
import { nowMs } from './lib/time.mjs';
import { WbError } from './http/errors.mjs';

const DEFAULT_MIGRATIONS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

export function openDb(dbPath, { migrationsDir = DEFAULT_MIGRATIONS_DIR } = {}) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode=WAL;');
  db.exec('PRAGMA synchronous=NORMAL;');
  db.exec('PRAGMA foreign_keys=ON;');
  db.exec('PRAGMA busy_timeout=5000;');
  if (dbPath !== ':memory:') {
    try {
      fs.chmodSync(dbPath, 0o600);
    } catch {
      // 某些文件系统不支持 chmod，忽略
    }
  }
  applyMigrations(db, migrationsDir);
  return db;
}

export function applyMigrations(db, migrationsDir = DEFAULT_MIGRATIONS_DIR) {
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const hasTable = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get();

  const applied = new Map();
  if (hasTable) {
    for (const row of db.prepare('SELECT version, name, checksum FROM schema_migrations').all()) {
      applied.set(Number(row.version), { name: String(row.name), checksum: String(row.checksum) });
    }
  }

  for (const fname of files) {
    const ver = Number(fname.split('_')[0]);
    const full = path.join(migrationsDir, fname);
    const raw = fs.readFileSync(full);
    const checksum = sha256Hex(raw);
    if (applied.has(ver)) {
      const ex = applied.get(ver);
      if (ex.checksum !== checksum || ex.name !== fname) {
        throw new WbError('MIGRATION_TAMPERED', 500, `迁移 ${ver}（${fname}）校验失败，文件被改动过`);
      }
      continue;
    }
    const sql = raw.toString('utf8');
    db.exec('PRAGMA foreign_keys=OFF;');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(sql);
      const fkViolations = db.prepare('PRAGMA foreign_key_check').all();
      if (fkViolations.length > 0) {
        throw new WbError('MIGRATION_FK_ERROR', 500, `迁移 ${fname} 后外键校验失败`);
      }
      db.prepare('INSERT INTO schema_migrations(version, name, checksum, applied_at) VALUES (?, ?, ?, ?)').run(
        ver,
        fname,
        checksum,
        nowMs()
      );
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys=ON;');
    }
  }
}
