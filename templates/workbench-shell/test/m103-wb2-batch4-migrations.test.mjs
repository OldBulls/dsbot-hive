import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { openDb } from '../src/db.mjs';
import { sha256Hex } from '../src/lib/hash.mjs';
import { loadConfig } from '../src/config.mjs';
import { buildCoreManifest } from '../scripts/build-manifest.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_SHELL_MIG_DIR = path.resolve(REPO_ROOT, '..', 'dsbot-hive', 'templates', 'workbench-shell', 'src', 'migrations');

test('WB2-Batch4: 公开迁移链 0001–0005 逐字节兼容 1.3.7 0001/0002，支持从 1.x 库追加迁移且零平台 CHECK', () => {
  const migDir = path.join(REPO_ROOT, 'src', 'migrations');
  const files = fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
  assert.deepEqual(files, [
    '0001_base.sql',
    '0002_automation.sql',
    '0003_content_core.sql',
    '0004_kb_bridge.sql',
    '0005_leads_qa.sql',
  ]);

  if (fs.existsSync(PUBLIC_SHELL_MIG_DIR)) {
    for (const f of ['0001_base.sql', '0002_automation.sql']) {
      const a = sha256Hex(fs.readFileSync(path.join(migDir, f)));
      const b = sha256Hex(fs.readFileSync(path.join(PUBLIC_SHELL_MIG_DIR, f)));
      assert.equal(a, b, `${f} 必须与 1.3.7 母版逐字节一致（checksum 不变）`);
    }
  }

  // 模拟 1.x 仅跑了 0001/0002 的数据库，追加跑 2.0 迁移链不得撞 checksum
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-mig-append-'));
  try {
    const v1Migs = path.join(tmp, 'v1-migs');
    fs.mkdirSync(v1Migs, { recursive: true });
    fs.copyFileSync(path.join(migDir, '0001_base.sql'), path.join(v1Migs, '0001_base.sql'));
    fs.copyFileSync(path.join(migDir, '0002_automation.sql'), path.join(v1Migs, '0002_automation.sql'));

    const dbPath = path.join(tmp, 'wb.sqlite');
    const db1 = openDb(dbPath, { migrationsDir: v1Migs });
    const now = Date.now();
    db1.prepare("INSERT INTO sessions(sid_sha256, role, csrf_token, created_at, expires_at, last_seen_at) VALUES ('s1', 'admin', 'c1', ?, ?, ?)").run(
      now,
      now + 3600_000,
      now
    );
    db1.close();

    const db2 = openDb(dbPath, { migrationsDir: migDir });
    try {
      const migRows = db2.prepare('SELECT version, name FROM schema_migrations ORDER BY version').all();
      assert.equal(migRows.length, 5);
      assert.equal(Number(db2.prepare('SELECT COUNT(*) AS c FROM sessions').get().c), 1);

      // 验证去掉平台/业务线 CHECK 后可自由插入自定义平台与问答
      db2.prepare(
        `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, cover_portrait_path, dispatched_at, dispatched_to, created_by, created_at, updated_at)
         VALUES ('w1', 'ext:w1', 'custom_channel', 'custom_line', '自由平台作品', 'idea', '2026-12-16', NULL, NULL, NULL, 'test', ?, ?)`
      ).run(now, now);
      db2.prepare(
        `INSERT INTO qa_questions(question_id, title, url, pool, views, answers, followers, ratio, blue_ocean_score, status, checked_at, created_at, updated_at)
         VALUES ('123456', '通用问答', 'https://example.org/q/123456', 'main', 100, 1, 10, 100, 80, 'todo', ?, ?, ?)`
      ).run(now, now, now);
      assert.deepEqual(db2.prepare('PRAGMA foreign_key_check').all(), []);
    } finally {
      db2.close();
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('WB2-Batch4: config.mjs 兼容 1.x 迁移保留的 adminKeyHash / botKeyHash 与顶层 port', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-cfg-1x-'));
  try {
    const cfgPath = path.join(tmp, 'config.json');
    const cfgObj = {
      schema: 2,
      port: 8799,
      host: '127.0.0.1',
      adminKeyHash: 'a'.repeat(64),
      botKeyHash: 'b'.repeat(64),
    };
    fs.writeFileSync(cfgPath, JSON.stringify(cfgObj, null, 2), 'utf8');
    fs.chmodSync(cfgPath, 0o600);

    const loaded = loadConfig(tmp);
    assert.equal(loaded.listen.port, 8799);
    assert.equal(loaded.keys.admin_sha256, 'a'.repeat(64));
    assert.equal(loaded.keys.bot_sha256, 'b'.repeat(64));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('WB2-Batch4: scripts/build-manifest.mjs 生成的通用清单包含 2.0 拆分文件且排除 src/private 与 user/', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-manifest-test-'));
  try {
    fs.mkdirSync(path.join(tmp, 'src/api'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'src/private'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'public/views'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'user'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: 'ai-team-workbench-shell', version: '2.0.0' }));
    fs.writeFileSync(path.join(tmp, 'src/api/works.mjs'), 'export const x = 1;\n');
    fs.writeFileSync(path.join(tmp, 'src/private/secret.mjs'), 'export const s = 2;\n');
    fs.writeFileSync(path.join(tmp, 'public/views/overview.js'), 'export function r() {}\n');
    fs.writeFileSync(path.join(tmp, 'public/mobile.css'), 'body{}\n');
    fs.writeFileSync(path.join(tmp, 'user/workbench.json'), '{}');

    const m = buildCoreManifest(tmp);
    const paths = m.files.map((f) => f.path);
    assert.ok(paths.includes('src/api/works.mjs'));
    assert.ok(paths.includes('public/views/overview.js'));
    assert.ok(paths.includes('public/mobile.css'));
    assert.equal(paths.some((p) => p.startsWith('src/private/')), false);
    assert.equal(paths.some((p) => p.startsWith('user/')), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
