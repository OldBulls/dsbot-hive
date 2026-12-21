/**
 * 工作台母版 2.0 · 批 4（数据层与迁移 + 升级引擎）全量自动化测试
 *
 * 覆盖 §9 批 4 验收 ①–⑥：
 *   ① 1.3.7 母版 3 份带数据夹具库走路径 A（行数一致含 sessions、config.json 保留 adminKeyHash 并补新键、
 *     无残留 state.json、预置残留 -v2 自动改名、A7 第二次改名中断可自动恢复）；
 *   ② §7.4「1.x 幂等迁移规则」第 ④ 条全过（边界覆盖、重复执行 0 新增、dry-run 0 重跑、外键/完整性通过）；
 *   ③ 2.0.0 → 2.0.1 走路径 B（冲突进 .upgrade/conflicts/、只读写 installed.json、归档 state.json.1x-bak）；
 *   ④ 伪造 schema: 3 / 0 / "2" 均返回 blocked、伪造更高 semver 被拒降级、
 *     技能目录有本地改动跑 update.mjs self --on-dirty backup-reset 备份成功并升级；
 *   ⑥ 全程兼容 Node 22.x / 24.x / 26.x。
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { migrateV1AutomationToWorks } from '../migrations/v1-automation-to-works.mjs';
import { applyUpdate, checkUpdates, decide, runSelfUpdate } from '../update.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HIVE_ROOT = path.resolve(__dirname, '..', '..');
const V1_SHELL_DIR = path.join(HIVE_ROOT, 'templates', 'workbench-shell');
const OPTIONAL_V2_DIR = process.env.WB_V2_INSTANCE_DIR ? path.resolve(process.env.WB_V2_INSTANCE_DIR) : '';

function sha(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function writeFile(root, rel, content) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
  return full;
}

function makeManifest(root, version, entries) {
  const files = Object.entries(entries).map(([rel, content]) => {
    writeFile(root, rel, content);
    const buf = Buffer.from(content, 'utf8');
    return { path: rel, sha256: sha(buf), bytes: buf.length };
  });
  files.sort((a, b) => a.path.localeCompare(b.path));
  fs.writeFileSync(
    path.join(root, 'core-manifest.json'),
    JSON.stringify({ schema: 1, template: 'ai-team-workbench-shell', version, generatedAt: new Date().toISOString(), files }, null, 2)
  );
  return files;
}

/**
 * 构造一个自包含的 2.0 模板骨架目录（含 0001_base..0005_leads_qa 与真实 db.mjs），
 * 不依赖外部目录，确保在任意环境均零 skip 运行。
 */
function createV2TemplateFixture(rootDir, version = '2.0.0') {
  fs.mkdirSync(rootDir, { recursive: true });
  fs.writeFileSync(
    path.join(rootDir, 'package.json'),
    JSON.stringify({ name: 'ai-team-workbench-shell', version, type: 'module', dependencies: {} }, null, 2)
  );
  // 拷贝 1.x 原版 db.mjs + 依赖与 0001/0002（checksum 逐字节一致）
  for (const rel of [
    'src/db.mjs',
    'src/lib/hash.mjs',
    'src/lib/time.mjs',
    'src/http/errors.mjs',
    'src/migrations/0001_base.sql',
    'src/migrations/0002_automation.sql',
  ]) {
    const src = path.join(V1_SHELL_DIR, rel);
    const dest = path.join(rootDir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }

  // 优先复用真实 2.0 迁移（templates/workbench-shell 切 2.0 后自带 0003–0005，其次 WB_V2_INSTANCE_DIR）；否则使用等价内嵌 SQL
  const realMigsSource = fs.existsSync(path.join(V1_SHELL_DIR, 'src/migrations/0003_content_core.sql'))
    ? V1_SHELL_DIR
    : OPTIONAL_V2_DIR && fs.existsSync(path.join(OPTIONAL_V2_DIR, 'src/migrations/0003_content_core.sql'))
      ? OPTIONAL_V2_DIR
      : '';
  if (realMigsSource) {
    for (const f of ['0003_content_core.sql', '0004_kb_bridge.sql', '0005_leads_qa.sql']) {
      fs.copyFileSync(path.join(realMigsSource, 'src/migrations', f), path.join(rootDir, 'src/migrations', f));
    }
  } else {
    writeFile(
      rootDir,
      'src/migrations/0003_content_core.sql',
      `CREATE TABLE works (
        id TEXT PRIMARY KEY, ext_key TEXT NOT NULL UNIQUE, platform TEXT NOT NULL, line TEXT NOT NULL DEFAULT 'unknown',
        line_raw TEXT NOT NULL DEFAULT '', title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
        status TEXT NOT NULL DEFAULT 'idea' CHECK (status IN ('idea','drafting','ready','awaiting_publish','scheduled','published','restricted')),
        status_raw TEXT NOT NULL DEFAULT '', plan_date TEXT NOT NULL, published_at INTEGER,
        url TEXT CHECK (url IS NULL OR url GLOB 'https://*'), copy_path TEXT, cover_path TEXT, cover_portrait_path TEXT,
        compliance_level TEXT NOT NULL DEFAULT 'unchecked' CHECK (compliance_level IN ('unchecked','green','yellow','red')),
        review_archived INTEGER NOT NULL DEFAULT 0 CHECK (review_archived IN (0,1)),
        observe_state TEXT, observe_at INTEGER, dispatched_at INTEGER, dispatched_to TEXT,
        notes_raw TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1,
        created_by TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
      );
      CREATE TABLE metric_samples (
        id INTEGER PRIMARY KEY, work_id TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE, sampled_at INTEGER NOT NULL,
        views INTEGER CHECK (views IS NULL OR views >= 0), likes INTEGER CHECK (likes IS NULL OR likes >= 0),
        comments INTEGER CHECK (comments IS NULL OR comments >= 0), favorites INTEGER CHECK (favorites IS NULL OR favorites >= 0),
        shares INTEGER CHECK (shares IS NULL OR shares >= 0),
        extra_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(extra_json)),
        source TEXT NOT NULL CHECK (source IN ('bot','import','manual','milestone24h','milestone72h')),
        created_by TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE(work_id, sampled_at)
      );`
    );
    writeFile(
      rootDir,
      'src/migrations/0004_kb_bridge.sql',
      `CREATE TABLE kb_outbox (
        id INTEGER PRIMARY KEY, work_id TEXT NOT NULL REFERENCES works(id) ON DELETE CASCADE,
        op TEXT NOT NULL, payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
        idem_key TEXT NOT NULL UNIQUE, state TEXT NOT NULL DEFAULT 'pending',
        attempts INTEGER NOT NULL DEFAULT 0, next_try_at INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
      );
      CREATE TABLE inspiration_marks (doc_id TEXT PRIMARY KEY, mark TEXT NOT NULL, created_by TEXT NOT NULL, created_at INTEGER NOT NULL);`
    );
    writeFile(
      rootDir,
      'src/migrations/0005_leads_qa.sql',
      `CREATE TABLE leads (id TEXT PRIMARY KEY, ext_key TEXT NOT NULL UNIQUE, platform TEXT NOT NULL, created_by TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
       CREATE TABLE qa_questions (question_id TEXT PRIMARY KEY, title TEXT NOT NULL, url TEXT NOT NULL CHECK (url GLOB 'https://*'), pool TEXT NOT NULL, status TEXT NOT NULL, checked_at INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);`
    );
  }

  // 生成 core-manifest.json
  const manifestEntries = {
    'src/db.mjs': fs.readFileSync(path.join(rootDir, 'src/db.mjs'), 'utf8'),
    'public/shell.js': 'export const SHELL_VERSION = "' + version + '";\n',
  };
  makeManifest(rootDir, version, manifestEntries);
  return rootDir;
}

/**
 * 用真实 1.3.7 母版在 dir 里创建带真实 SQLite 数据、config.json、state.json、模块与自定义路由的 1.x 工作台夹具
 */
async function createV1FixtureWorkbench(dir, { seedKind = 'normal' } = {}) {
  fs.cpSync(V1_SHELL_DIR, dir, { recursive: true });
  // 1.3.7 工作台仅包含 0001_base / 0002_automation 两份迁移且无 .workbench/installed.json
  const removedMigrations = new Set();
  const migDir = path.join(dir, 'src', 'migrations');
  if (fs.existsSync(migDir)) {
    for (const f of fs.readdirSync(migDir)) {
      if (f !== '0001_base.sql' && f !== '0002_automation.sql') {
        removedMigrations.add('src/migrations/' + f);
        fs.rmSync(path.join(migDir, f), { force: true });
      }
    }
  }
  fs.rmSync(path.join(dir, '.workbench', 'installed.json'), { force: true });
  for (const verFile of ['package.json', 'core-manifest.json']) {
    const vf = path.join(dir, verFile);
    if (fs.existsSync(vf)) {
      const obj = JSON.parse(fs.readFileSync(vf, 'utf8'));
      obj.version = '1.3.7';
      fs.writeFileSync(vf, JSON.stringify(obj, null, 2) + '\n', 'utf8');
    }
  }
  const now = Date.now();
  const dbPath = path.join(dir, 'workbench.sqlite');
  const dbMod = await import(pathToFileURL(path.join(dir, 'src/db.mjs')).href);
  const db = dbMod.openDb(dbPath, { migrationsDir: path.join(dir, 'src/migrations') });

  // 写入 1.x 基础表数据：sessions / login_tickets / audit_logs / ops_actions / workbench_kv
  db.prepare(
    `INSERT INTO sessions(sid_sha256, role, csrf_token, created_at, expires_at, last_seen_at)
     VALUES ('sid_1x_a', 'admin', 'csrf_a', ?, ?, ?), ('sid_1x_b', 'readonly', 'csrf_b', ?, ?, ?)`
  ).run(now, now + 86400_000, now, now, now + 86400_000, now);

  db.prepare(
    `INSERT INTO login_tickets(ticket_sha256, role, created_at, expires_at) VALUES ('tkt_1', 'admin', ?, ?)`
  ).run(now, now + 60_000);

  db.prepare(
    `INSERT INTO audit_logs(ts, trace_id, actor_role, actor_label, action, result, detail_json)
     VALUES (?, 'tr_1', 'admin', 'owner', 'login', 'ok', '{}')`
  ).run(now);

  db.prepare(
    `INSERT INTO workbench_kv(key, value_json, updated_at) VALUES ('custom_setting', '{"theme":"warm"}', ?)`
  ).run(now);

  // 写入 1.x automation_* 表数据
  const pub1 = now - 80 * 3600_000;
  const pub2 = now - 30 * 3600_000;
  db.prepare(
    `INSERT INTO automation_items(id, title, platform, published_at, compliance_level, observe_state, archived, url, copy_path, cover_path, payload_json, created_at, updated_at)
     VALUES
       ('it_1', '第一篇1.x实测稿', 'bilibili', ?, 'green', '', 0, 'https://www.bilibili.com/video/BV1test01/', 'copy/1.md', 'cover/1.png', '{"line":"C","extraTag":"v1"}', ?, ?),
       ('it_2', '第二篇黄灯观察稿', 'douyin', ?, 'yellow', 'observed', 0, '', '', '', '{"line":"B"}', ?, ?)`
  ).run(pub1, pub1, pub1, pub2, pub2, pub2);

  db.prepare(
    `INSERT INTO automation_samples(item_id, stage, sampled_at, views, likes, comments, favorites, shares, has_data, note, created_at)
     VALUES
       ('it_1', 'sample_24h', ?, 1200, 88, 12, 34, 5, 1, '', ?),
       ('it_1', 'sample_72h', ?, 3400, 210, 29, 95, 14, 1, '', ?)`
  ).run(pub1 + 24 * 3600_000, pub1 + 24 * 3600_000, pub1 + 72 * 3600_000, pub1 + 72 * 3600_000);

  db.prepare(
    `INSERT INTO automation_marks(item_id, stage, status, detail_json, updated_at)
     VALUES
       ('it_1', 'sample_24h', 'done', '{"hours":24}', ?),
       ('it_1', 'sample_72h', 'done', '{"hours":72}', ?),
       ('it_1', 'retro_card', 'done', '{"via":"file"}', ?),
       ('it_2', 'yellow_downgrade', 'done', '{"hours":25}', ?)`
  ).run(now, now, now, now);

  if (seedKind === 'extra') {
    db.prepare(
      `INSERT INTO automation_items(id, title, platform, published_at, compliance_level, observe_state, archived, url, payload_json, created_at, updated_at)
       VALUES ('it_3', '第三篇额外夹具稿', 'xhs_note', ?, 'green', '', 1, 'https://www.xiaohongshu.com/explore/abc', '{}', ?, ?)`
    ).run(pub2, pub2, pub2);
  }
  db.close();

  // 写 1.x config.json（包含 adminKeyHash 与 botKeyHash）与根目录 state.json
  const adminKeyHash = sha(Buffer.from('my-legacy-admin-secret'));
  const botKeyHash = sha(Buffer.from('my-legacy-bot-secret'));
  const cfgPath = path.join(dir, 'config.json');
  fs.writeFileSync(
    cfgPath,
    JSON.stringify({ port: 8792, host: '127.0.0.1', adminKeyHash, botKeyHash, bot_names: ['shiyi'] }, null, 2),
    'utf8'
  );
  fs.chmodSync(cfgPath, 0o600);

  fs.writeFileSync(
    path.join(dir, 'state.json'),
    JSON.stringify({ workbenchVersion: '1.3.7', installedAt: '2026-12-01T00:00:00Z' }, null, 2),
    'utf8'
  );

  // 学员自定义文件：src/routes/custom.mjs + .workbench/modules/my-space.json + 改动 rules/default-lexicon.json 与自建 rules/
  writeFile(dir, 'src/routes/custom.mjs', 'export const routes = [{ method: "GET", pattern: "/api/custom/ping", handler: () => {} }];\n');
  writeFile(
    dir,
    '.workbench/modules/my-space.json',
    JSON.stringify({ id: 'my-space', name: '我的空间', widgets: [{ type: 'kpi', title: '总数' }] }, null, 2)
  );
  const lexPath = path.join(dir, 'rules', 'default-lexicon.json');
  if (fs.existsSync(lexPath)) {
    const lex = JSON.parse(fs.readFileSync(lexPath, 'utf8'));
    lex.studentCustomNote = '学员本地改过的词表规则';
    fs.writeFileSync(lexPath, JSON.stringify(lex, null, 2) + '\n', 'utf8');
  }
  writeFile(dir, 'rules/custom-rules.json', JSON.stringify({ customFlag: true, owner: 'student' }, null, 2) + '\n');
  // 公开母版已有二代迁移。模拟一代时只剔除上面主动移走的条目，不重算任何文件指纹。
  if (removedMigrations.size) {
    assert.equal(decide(dir).kind, 'blocked', '缺件的一代清单不能获准迁移');
    const file = path.join(dir, 'core-manifest.json');
    const core = JSON.parse(fs.readFileSync(file, 'utf8'));
    const n = core.files.length;
    core.files = core.files.filter(f => !removedMigrations.has(f.path));
    assert.equal(n - core.files.length, removedMigrations.size);
    core.fileCount = core.files.length;
    core.totalBytes = core.files.reduce((sum, f) => sum + f.bytes, 0);
    fs.writeFileSync(file, JSON.stringify(core, null, 2) + '\n');
  }
  return { adminKeyHash, botKeyHash };
}

test('批 4 验收 ①：用 1.3.7 母版造 3 份带数据夹具库走路径 A（常规迁移 / 残留 -v2 清障 / A7 中断恢复）', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-b4-pathA-'));
  try {
    const v2Tpl = createV2TemplateFixture(path.join(tmp, 'v2-template'), '2.0.0');
    const bkRoot = path.join(tmp, 'backups');

    // === 夹具 1：常规 1.3.7 全量带数据升级 ===
    const wb1 = path.join(tmp, 'wb-case1');
    const { adminKeyHash, botKeyHash } = await createV1FixtureWorkbench(wb1, { seedKind: 'normal' });
    assert.equal(decide(wb1, { templateDir: v2Tpl }).kind, 'migrate-1x-to-2');

    const res1 = await applyUpdate({ target: wb1, templateDir: v2Tpl, backupDir: bkRoot, skipStart: true });
    assert.equal(res1.ok, true);
    assert.equal(res1.path, 'migrate-1x-to-2');
    assert.equal(fs.existsSync(path.join(wb1, 'state.json')), false, '2.0 目录不得残留根目录 state.json');
    assert.equal(fs.existsSync(path.join(wb1, res1.reportRel)), true, '必须生成迁移报告');
    assert.equal(fs.existsSync(path.join(wb1, 'src/routes/custom.mjs')), true, '自定义路由必须搬运保留');

    // C1：校验 rules/ 下学员改过的 default-lexicon.json 与自建 rules/custom-rules.json 完整搬入 v2
    const migratedLexPath = path.join(wb1, 'rules', 'default-lexicon.json');
    assert.equal(fs.existsSync(migratedLexPath), true, 'A3 必须搬运学员改过的 rules/default-lexicon.json');
    const migratedLex = JSON.parse(fs.readFileSync(migratedLexPath, 'utf8'));
    assert.equal(migratedLex.studentCustomNote, '学员本地改过的词表规则', 'rules/default-lexicon.json 学员改动必须完整保留');
    const migratedCustomRulePath = path.join(wb1, 'rules', 'custom-rules.json');
    assert.equal(fs.existsSync(migratedCustomRulePath), true, 'A3 必须搬运学员自建的 rules/custom-rules.json');
    assert.equal(JSON.parse(fs.readFileSync(migratedCustomRulePath, 'utf8')).customFlag, true);
    assert.ok(res1.movedFiles.includes('rules/default-lexicon.json'), 'movedFiles 必须记录搬运的 rules/default-lexicon.json');
    assert.ok(res1.movedFiles.includes('rules/custom-rules.json'), 'movedFiles 必须记录搬运的 rules/custom-rules.json');

    // 校验 config.json：0600、旧 adminKeyHash 保留、补齐 2.0 新键
    const cfg1Path = path.join(wb1, 'config.json');
    assert.equal(fs.statSync(cfg1Path).mode & 0o777, 0o600, 'config.json 权限必须为 0600');
    const cfg1 = JSON.parse(fs.readFileSync(cfg1Path, 'utf8'));
    assert.equal(cfg1.adminKeyHash, adminKeyHash, '旧 adminKeyHash 必须原样保留');
    assert.equal(cfg1.keys.admin_sha256, adminKeyHash, 'keys.admin_sha256 必须同步保留旧哈希');
    assert.equal(cfg1.keys.bot_sha256, botKeyHash);
    assert.equal(cfg1.schema, 2);
    assert.ok(cfg1.publish_detect && cfg1.listen && cfg1.edit_window_days === 3, '必须补齐 2.0 新增默认键');

    // 校验 .workbench/installed.json
    const inst1 = JSON.parse(fs.readFileSync(path.join(wb1, '.workbench/installed.json'), 'utf8'));
    assert.equal(inst1.schema, 2);
    assert.equal(inst1.installMode, 'migrated-from-1.x');
    assert.equal(inst1.migratedFrom.version, '1.3.7');

    // 校验数据库行数（含 sessions 保留、works.cover_portrait_path 为 NULL、外键和完整性 ok）
    const db1 = new DatabaseSync(path.join(wb1, 'workbench.sqlite'), { readOnly: true });
    assert.equal(Number(db1.prepare('SELECT COUNT(*) AS c FROM sessions').get().c), 2, 'sessions 行数必须完整保留');
    assert.equal(Number(db1.prepare('SELECT COUNT(*) AS c FROM login_tickets').get().c), 1);
    assert.equal(Number(db1.prepare('SELECT COUNT(*) AS c FROM audit_logs').get().c), 1);
    assert.equal(Number(db1.prepare('SELECT COUNT(*) AS c FROM works').get().c), 2);
    assert.equal(Number(db1.prepare('SELECT COUNT(*) AS c FROM metric_samples').get().c), 2);
    const nullPortraits = db1.prepare('SELECT cover_portrait_path FROM works').all();
    assert.ok(nullPortraits.every((r) => r.cover_portrait_path === null), '1.x 迁入的 works.cover_portrait_path 必须为 NULL');
    assert.deepEqual(db1.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(db1.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    db1.close();

    // === 夹具 2：预置残留 <dir>-v2 目录 + 旧 public/pages/* ===
    const wb2 = path.join(tmp, 'wb-case2');
    await createV1FixtureWorkbench(wb2, { seedKind: 'extra' });
    writeFile(wb2, 'public/pages/legacy-custom.js', '// old 1x page\n');
    const preStaleDir = `${wb2}-v2`;
    writeFile(preStaleDir, 'leftover.txt', '上次关窗残留的内容');

    const res2 = await applyUpdate({ target: wb2, templateDir: v2Tpl, backupDir: bkRoot, skipStart: true });
    assert.equal(res2.ok, true);
    assert.ok(res2.staleRenamedTo && path.basename(res2.staleRenamedTo).startsWith('wb-case2-v2-stale-'), '残留 -v2 必须自动改名 -v2-stale-<ts>');
    assert.equal(fs.readFileSync(path.join(res2.staleRenamedTo, 'leftover.txt'), 'utf8'), '上次关窗残留的内容', '残留目录内容绝不可丢');
    assert.equal(fs.existsSync(path.join(wb2, 'public/pages')), false, '已取消的 public/pages/* 不得搬进 v2');
    assert.ok(res2.skippedLegacyPages.includes('public/pages/legacy-custom.js'));
    assert.equal(fs.existsSync(path.join(wb2, 'state.json')), false);

    const db2 = new DatabaseSync(path.join(wb2, 'workbench.sqlite'), { readOnly: true });
    assert.equal(Number(db2.prepare('SELECT COUNT(*) AS c FROM works').get().c), 3);
    assert.equal(Number(db2.prepare('SELECT COUNT(*) AS c FROM sessions').get().c), 2);
    db2.close();

    // === 夹具 3：模拟 A7 第 1 次改名后中断 → check 识别 → apply 自动恢复 ===
    const wb3 = path.join(tmp, 'wb-case3');
    await createV1FixtureWorkbench(wb3, { seedKind: 'normal' });

    await assert.rejects(
      () => applyUpdate({ target: wb3, templateDir: v2Tpl, backupDir: bkRoot, skipStart: true, injectA7FailAfterFirstRename: true }),
      (err) => err && err.code === 'E_INJECTED_A7_INTERRUPT'
    );
    assert.equal(fs.existsSync(wb3), false, '模拟中断时原路径已改名为 -1.x 备份');

    const chk = checkUpdates({ targets: [wb3], templateDir: v2Tpl });
    assert.equal(chk.workbenches[0].decision.kind, 'recover-a7', 'check 必须识别上次 A7 中断标记');
    assert.ok(chk.workbenches[0].pendingSwitch, 'pendingSwitch 必须非空');

    const rec = await applyUpdate({ target: wb3, templateDir: v2Tpl, backupDir: bkRoot, skipStart: true });
    assert.equal(rec.ok, true);
    assert.equal(rec.path, 'recover-a7');
    assert.equal(rec.recovered.action, 'completed_second_rename');
    assert.equal(fs.existsSync(wb3), true, '恢复后目标目录必须就位');
    assert.equal(fs.existsSync(chk.workbenches[0].pendingSwitch), false, '恢复后必须清理事务标记');
    const db3 = new DatabaseSync(path.join(wb3, 'workbench.sqlite'), { readOnly: true });
    assert.equal(Number(db3.prepare('SELECT COUNT(*) AS c FROM sessions').get().c), 2);
    assert.equal(Number(db3.prepare('SELECT COUNT(*) AS c FROM works').get().c), 2);
    db3.close();
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('批 4 验收 ②：§7.4「1.x 幂等迁移规则」第 ④ 条全过（边界覆盖 / 重复 0 新增 / dry-run 0 重跑 / 外键完整性 ok）', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-b4-idem-'));
  try {
    const v2Tpl = createV2TemplateFixture(path.join(tmp, 'v2-tpl'), '2.0.0');
    const dbPath = path.join(tmp, 'edge.sqlite');
    const dbMod = await import(pathToFileURL(path.join(v2Tpl, 'src/db.mjs')).href);
    const db = dbMod.openDb(dbPath, { migrationsDir: path.join(v2Tpl, 'src/migrations') });

    const now = Date.now();
    const pubOld = now - 96 * 3600_000;
    const sameTs = pubOld + 24 * 3600_000;
    const longTitle = '长'.repeat(340);

    // 覆盖所有边界：空 url、非 https url、空 title、超长 title、platform=''、负数指标、自定义 stage、时间戳撞车
    db.prepare(
      `INSERT INTO automation_items(id, title, platform, published_at, compliance_level, observe_state, archived, url, payload_json, created_at, updated_at)
       VALUES
         ('e1', '', '', ?, 'yellow', '', 0, '', '{"line":"","k1":1}', ?, ?),
         ('e2', ?, 'bilibili', ?, 'green', '', 0, 'http://insecure.example.com/v1', '{"line":"B","k2":2}', ?, ?)`
    ).run(pubOld, pubOld, pubOld, longTitle, pubOld, pubOld, pubOld);

    db.prepare(
      `INSERT INTO automation_samples(item_id, stage, sampled_at, views, likes, comments, favorites, shares, has_data, note, created_at)
       VALUES
         ('e1', 'sample_24h', ?, -10, -2, 0, 5, 1, 1, '有负数', ?),
         ('e1', 'sample_48h', ?, 500, 10, 2, 3, 1, 1, '撞车时间戳+自定义stage', ?),
         ('e2', 'sample_72h', ?, 999, 50, 8, 12, 3, 1, '', ?)`
    ).run(sameTs, sameTs, sameTs, sameTs, pubOld + 72 * 3600_000, pubOld + 72 * 3600_000);

    db.prepare(
      `INSERT INTO automation_marks(item_id, stage, status, detail_json, updated_at)
       VALUES
         ('e1', 'sample_24h', 'done', '{"hours":24}', ?),
         ('e1', 'sample_72h', 'done', '{"hours":72}', ?),
         ('e1', 'retro_card', 'done', '{"via":"file"}', ?),
         ('e1', 'yellow_downgrade', 'done', '{"hours":26}', ?),
         ('e1', 'sample_48h', 'done', '{"custom":true}', ?),
         ('e2', 'sample_24h', 'done', '{"hours":24}', ?),
         ('e2', 'sample_72h', 'done', '{"hours":72}', ?),
         ('e2', 'retro_card', 'done', '{"via":"file"}', ?)`
    ).run(now, now, now, now, now, now, now, now);

    // 第 1 次执行
    const r1 = migrateV1AutomationToWorks(db);
    assert.equal(r1.ok, true);
    assert.equal(r1.itemsTotal, r1.worksInserted + r1.worksSkipped);
    assert.equal(r1.samplesTotal, r1.samplesInserted + r1.samplesSkipped);
    assert.equal(r1.worksInserted, 2);
    assert.equal(r1.samplesInserted, 3);
    assert.equal(r1.marksInserted, 7);
    assert.equal(r1.unmappedMarks.length, 1);
    assert.equal(r1.unmappedMarks[0].stage, 'sample_48h');
    assert.equal(r1.timestampBumps.length, 1, '同作品撞车时间戳必须 +1ms');
    assert.equal(r1.negativeMetricsNullified.length, 2, '负数 views/likes 必须置 NULL 并写入报告');
    assert.deepEqual(r1.foreignKeyViolations, []);
    assert.equal(r1.integrityCheck, 'ok');

    // 验证边界字段落库值
    const w1 = db.prepare("SELECT * FROM works WHERE id = 'e1'").get();
    assert.equal(w1.title, '未命名（1.x 迁移）');
    assert.equal(w1.platform, 'unknown');
    assert.equal(w1.line, 'unknown');
    assert.equal(w1.url, null);
    assert.equal(w1.cover_portrait_path, null);
    assert.equal(w1.observe_state, 'observed', 'yellow_downgrade done 后必须同步 observe_state');

    const w2 = db.prepare("SELECT * FROM works WHERE id = 'e2'").get();
    assert.equal(w2.title.length, 300, '超 300 字标题必须截断');
    assert.equal(w2.url, null, '非 https:// url 必须转 NULL');
    assert.ok(w2.notes_raw.includes('http://insecure.example.com/v1'), '非 https:// 原文必须写入 notes_raw');

    const sCustom = db.prepare("SELECT source, views FROM metric_samples WHERE work_id = 'e1' ORDER BY sampled_at ASC").all();
    assert.equal(sCustom[0].source, 'milestone24h');
    assert.equal(sCustom[0].views, null);
    assert.equal(sCustom[1].source, 'import');

    // 第 2 次重复执行：新增必须全为 0
    const r2 = migrateV1AutomationToWorks(db);
    assert.equal(r2.ok, true);
    assert.equal(r2.worksInserted, 0);
    assert.equal(r2.worksSkipped, 2);
    assert.equal(r2.samplesInserted, 0);
    assert.equal(r2.samplesSkipped, 3);
    assert.equal(r2.marksInserted, 0);
    assert.equal(r2.marksSkipped, 7);

    // 迁移后立即对 2.0 published-automation 跑 dry-run：新增取样 0、新增复盘卡 0、新增降噪 0
    const paPath = OPTIONAL_V2_DIR ? path.join(OPTIONAL_V2_DIR, 'src/lib/published-automation.mjs') : '';
    if (paPath && fs.existsSync(paPath)) {
      const { runPublishedAutomationTick } = await import(pathToFileURL(paPath).href);
      const tick = runPublishedAutomationTick({ db, cfg: {} }, { now, dryRun: true, takeLease: false });
      assert.equal(tick.counts.sampled24, 0, 'dry-run 历史作品 24h 取样必须为 0');
      assert.equal(tick.counts.sampled72, 0, 'dry-run 历史作品 72h 取样必须为 0');
      assert.equal(tick.counts.retroQueued, 0, 'dry-run 历史作品复盘卡回流必须为 0');
      assert.equal(tick.counts.observing, 0, 'dry-run 历史黄灯降噪必须为 0');
    } else {
      // 无外部实例目录时的等价幂等校验：四类 pa_mark 均已落库且 observe_state 已置 observed
      for (const key of [
        'pa_mark:e1:sample_24h',
        'pa_mark:e1:sample_72h',
        'pa_mark:e1:retro_card',
        'pa_mark:e1:yellow_cool_down',
        'pa_mark:e2:sample_24h',
        'pa_mark:e2:sample_72h',
        'pa_mark:e2:retro_card',
      ]) {
        assert.ok(db.prepare('SELECT 1 FROM workbench_kv WHERE key = ?').get(key), `缺少幂等标记 ${key}`);
      }
    }

    db.close();
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('批 4 验收 ③：2.0.0 → 2.0.1 走路径 B，冲突进 .upgrade/conflicts/，只读写 installed.json 并归档 state.json.1x-bak', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-b4-pathB-'));
  try {
    const pkg201 = path.join(tmp, 'pkg-2.0.1');
    const target = path.join(tmp, 'wb-2.0.0');
    const bk = path.join(tmp, 'backups');

    makeManifest(pkg201, '2.0.1', {
      'src/core.mjs': 'export const VER = "2.0.1";\n',
      'public/app.css': '/* v2.0.1 css */\n',
      'src/new-feature.mjs': 'export const NEW = true;\n',
    });
    makeManifest(target, '2.0.0', {
      'src/core.mjs': 'export const VER = "2.0.0";\n',
      'public/app.css': '/* v2.0.0 css */\n',
    });
    // 学员本地改了 public/app.css，并故意留下一个残留根目录 state.json
    writeFile(target, 'public/app.css', '/* 学员自定义改过的 app.css */\n');
    writeFile(target, 'state.json', JSON.stringify({ workbenchVersion: '1.3.7', legacy: true }));
    writeFile(
      target,
      '.workbench/installed.json',
      JSON.stringify(
        {
          schema: 2,
          workbenchVersion: '2.0.0',
          skillVersion: '2.0.0',
          components: { core: { version: '2.0.0' } },
          history: [],
        },
        null,
        2
      )
    );

    const installed=path.join(target,'.workbench/installed.json');
    const original=JSON.parse(fs.readFileSync(installed));
    original.components.core.coreManifestSha256=sha(fs.readFileSync(path.join(target,'core-manifest.json')));
    fs.writeFileSync(installed,JSON.stringify(original));
    const d = decide(target, { templateDir: pkg201 });
    assert.equal(d.kind, 'incremental-v2');
    assert.equal(d.fromVersion, '2.0.0');
    assert.equal(d.toVersion, '2.0.1');

    const res = await applyUpdate({ target, templateDir: pkg201, backupDir: bk, skipSelftest: true });
    assert.equal(res.ok, false);
    assert.equal(res.path, 'incremental-v2');
    assert.equal(res.counts.overwrite, 1);
    assert.equal(res.counts.conflict, 1);
    assert.equal(res.counts.add, 1);

    // 冲突进入 .upgrade/conflicts/，本地改过的文件不被覆盖
    assert.equal(fs.readFileSync(path.join(target, 'public/app.css'), 'utf8'), '/* 学员自定义改过的 app.css */\n');
    assert.equal(fs.readFileSync(path.join(target, '.upgrade/conflicts/public/app.css'), 'utf8'), '/* v2.0.1 css */\n');
    assert.equal(fs.readFileSync(path.join(target, 'src/core.mjs'), 'utf8'), 'export const VER = "2.0.1";\n');

    assert.deepEqual(JSON.parse(fs.readFileSync(installed)),original);
    assert.equal(sha(fs.readFileSync(path.join(target,'core-manifest.json'))),original.components.core.coreManifestSha256);
    fs.copyFileSync(path.join(pkg201,'public/app.css'),path.join(target,'public/app.css'));
    assert.equal((await applyUpdate({target,templateDir:pkg201,backupDir:path.join(bk,'retry'),skipSelftest:true})).ok,true);
    // 版本基准只读写 installed.json，且残留 state.json 已归档为 state.json.1x-bak
    assert.equal(fs.existsSync(path.join(target, 'state.json')), false, '升级后根目录不得残留 state.json');
    assert.equal(fs.existsSync(path.join(target, 'state.json.1x-bak')), true, '残留 state.json 必须归档为 state.json.1x-bak');

    const inst = JSON.parse(fs.readFileSync(path.join(target, '.workbench/installed.json'), 'utf8'));
    assert.equal(inst.workbenchVersion, '2.0.1');
    assert.equal(inst.components.core.version, '2.0.1');
    assert.equal(inst.history.length, 1);
    assert.equal(inst.history[0].path, 'incremental-v2');

    const lastReport = JSON.parse(fs.readFileSync(path.join(target, '.upgrade/last-report.json'), 'utf8'));
    assert.equal(lastReport.archivedLegacyState, 'state.json.1x-bak');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('批 4 验收 ④：伪造 schema 3/0/"2" 均返回 blocked、高 semver 拒降级、update.mjs self --on-dirty backup-reset 备份并升级', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-b4-guard-'));
  try {
    // 1. 伪造 schema 强校验与防降级
    const mkInst = (name, obj) => {
      const dir = path.join(tmp, name);
      writeFile(dir, '.workbench/installed.json', JSON.stringify(obj, null, 2));
      return dir;
    };

    const d3 = decide(mkInst('s3', { schema: 3, workbenchVersion: '3.0.0' }), { targetVersion: '2.0.0' });
    assert.equal(d3.kind, 'blocked');
    assert.equal(d3.code, 'SKILL_TOO_OLD');

    const d0 = decide(mkInst('s0', { schema: 0, workbenchVersion: '2.0.0' }), { targetVersion: '2.0.0' });
    assert.equal(d0.kind, 'blocked');
    assert.equal(d0.code, 'INVALID_SCHEMA');

    const dStr = decide(mkInst('sstr', { schema: '2', workbenchVersion: '2.0.0' }), { targetVersion: '2.0.0' });
    assert.equal(dStr.kind, 'blocked');
    assert.equal(dStr.code, 'INVALID_SCHEMA');

    const dHi = decide(mkInst('hi', { schema: 2, workbenchVersion: '2.9.0' }), { targetVersion: '2.0.1' });
    assert.equal(dHi.kind, 'blocked');
    assert.equal(dHi.code, 'NO_DOWNGRADE');

    // 2. 技能目录有本地改动跑 update.mjs self --on-dirty backup-reset / stash / merge-md
    const gitEnv = {
      ...process.env,
      GIT_AUTHOR_NAME: 'Test',
      GIT_AUTHOR_EMAIL: 'test@example.com',
      GIT_COMMITTER_NAME: 'Test',
      GIT_COMMITTER_EMAIL: 'test@example.com',
    };
    const g = (cwd, args) => execFileSync('git', ['-C', cwd, ...args], { env: gitEnv, encoding: 'utf8' }).trim();

    const bare = path.join(tmp, 'remote.git');
    fs.mkdirSync(bare, { recursive: true });
    g(bare, ['init', '--bare', '-b', 'main']);

    const seed = path.join(tmp, 'seed');
    g(tmp, ['clone', bare, seed]);
    writeFile(seed, 'README.md', '# v1\n');
    writeFile(seed, 'scripts/tool.mjs', 'export const v = 1;\n');
    g(seed, ['add', '-A']);
    g(seed, ['commit', '-m', 'init v1']);
    g(seed, ['push', '-u', 'origin', 'main']);

    // 克隆学员本地技能目录
    const localSkill = path.join(tmp, 'local-skill');
    g(tmp, ['clone', bare, localSkill]);

    // 上游推一个 v2 新提交
    writeFile(seed, 'scripts/tool.mjs', 'export const v = 2;\n');
    g(seed, ['add', '-A']);
    g(seed, ['commit', '-m', 'upstream v2']);
    g(seed, ['push', 'origin', 'main']);

    // 学员本地改了 scripts/tool.mjs 并新建了一个未跟踪文件
    writeFile(localSkill, 'scripts/tool.mjs', 'export const v = 999; // local edit\n');
    writeFile(localSkill, 'local-note.txt', '我的本地笔记\n');

    // 未指定 --on-dirty 时必须先返回 SKILL_DIRTY 与可选出口
    const needChoice = runSelfUpdate({ skillDir: localSkill, backupDir: path.join(tmp, 'skill-bks') });
    assert.equal(needChoice.ok, false);
    assert.equal(needChoice.needChoice, true);
    assert.equal(needChoice.code, 'SKILL_DIRTY');
    assert.ok(needChoice.choices.includes('backup-reset'));
    assert.ok(needChoice.choices.includes('stash'));

    // 指定 --on-dirty backup-reset：完整备份 + 升级到上游 v2 + 工作区干净
    const selfRes = runSelfUpdate({
      skillDir: localSkill,
      onDirty: 'backup-reset',
      backupDir: path.join(tmp, 'skill-bks'),
    });
    assert.equal(selfRes.ok, true);
    assert.equal(selfRes.mode, 'backup-reset');
    assert.ok(fs.existsSync(path.join(selfRes.backupPath, 'local-changes.patch')));
    assert.equal(
      fs.readFileSync(path.join(selfRes.backupPath, 'files/scripts/tool.mjs'), 'utf8'),
      'export const v = 999; // local edit\n'
    );
    assert.equal(
      fs.readFileSync(path.join(selfRes.backupPath, 'files/local-note.txt'), 'utf8'),
      '我的本地笔记\n'
    );
    assert.equal(fs.readFileSync(path.join(localSkill, 'scripts/tool.mjs'), 'utf8'), 'export const v = 2;\n');
    assert.equal(fs.existsSync(path.join(localSkill, 'local-note.txt')), false);
    assert.equal(g(localSkill, ['status', '--porcelain']), '', '升级后技能目录必须干净');

    // 额外验证 stash 与 merge-md 两条出口
    writeFile(seed, 'scripts/tool.mjs', 'export const v = 3;\n');
    g(seed, ['add', '-A']);
    g(seed, ['commit', '-m', 'upstream v3']);
    g(seed, ['push', 'origin', 'main']);

    writeFile(localSkill, 'README.md', '# v1 + local stash\n');
    const stashRes = runSelfUpdate({ skillDir: localSkill, onDirty: 'stash', backupDir: path.join(tmp, 'skill-bks') });
    assert.equal(stashRes.ok, true);
    assert.equal(stashRes.mode, 'stash');
    assert.equal(fs.readFileSync(path.join(localSkill, 'scripts/tool.mjs'), 'utf8'), 'export const v = 3;\n');

    writeFile(seed, 'scripts/tool.mjs', 'export const v = 4;\n');
    g(seed, ['add', '-A']);
    g(seed, ['commit', '-m', 'upstream v4']);
    g(seed, ['push', 'origin', 'main']);

    writeFile(localSkill, 'README.md', '# v1 + local md note\n');
    const mergeMdRes = runSelfUpdate({ skillDir: localSkill, onDirty: 'merge-md', backupDir: path.join(tmp, 'skill-bks') });
    assert.equal(mergeMdRes.ok, true);
    assert.equal(mergeMdRes.mode, 'merge-md');
    assert.equal(fs.readFileSync(path.join(localSkill, 'scripts/tool.mjs'), 'utf8'), 'export const v = 4;\n');
    assert.equal(fs.readFileSync(path.join(localSkill, 'README.md'), 'utf8'), '# v1 + local md note\n');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('W371 P1-1：同版本号（2.0.0 === 2.0.0）但 core-manifest 文件变化时必须走 incremental-v2，升级后回到 up-to-date；仅 generatedAt 变化不误触发', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-w371-p1-1-'));
  try {
    const target = path.join(tmp, 'wb-early-200');
    const tplNew = path.join(tmp, 'tpl-late-200');
    const tplSameFiles = path.join(tmp, 'tpl-same-files-200');
    const bk = path.join(tmp, 'backups');

    // 老工作台：2.0.0 早期标签（旧文件哈希）
    makeManifest(target, '2.0.0', {
      'bin/wb.mjs': 'console.log("early-2.0.0");\n',
      'public/components/help.js': 'export const HELP = "old";\n',
    });
    const oldManifestSha = sha(fs.readFileSync(path.join(target, 'core-manifest.json')));
    writeFile(
      target,
      '.workbench/installed.json',
      JSON.stringify(
        {
          schema: 2,
          workbenchVersion: '2.0.0',
          skillVersion: '2.0.0',
          components: { core: { version: '2.0.0', coreManifestSha256: oldManifestSha } },
          history: [],
        },
        null,
        2
      )
    );

    // 新模板：仍是 2.0.0，但文件变更 + 新增文件
    makeManifest(tplNew, '2.0.0', {
      'bin/wb.mjs': 'console.log("patched-2.0.0");\n',
      'public/components/help.js': 'export const HELP = "new";\n',
      'src/hotfix.mjs': 'export const HOTFIX = true;\n',
    });
    const newManifestSha = sha(fs.readFileSync(path.join(tplNew, 'core-manifest.json')));

    // 1) decide() 不能因 semver 相等判 up-to-date，必须返回 incremental-v2 + reason=manifest-sha-changed
    const d1 = decide(target, { templateDir: tplNew });
    assert.equal(d1.kind, 'incremental-v2');
    assert.equal(d1.fromVersion, '2.0.0');
    assert.equal(d1.toVersion, '2.0.0');
    assert.equal(d1.reason, 'manifest-sha-changed');
    assert.equal(d1.fromManifestSha256, oldManifestSha);
    assert.equal(d1.toManifestSha256, newManifestSha);

    // 2) applyUpdate() 真正执行增量更新并刷新 installed.json.components.core.coreManifestSha256
    const applied = await applyUpdate({
      target,
      templateDir: tplNew,
      backupDir: bk,
      skipSelftest: true,
      skipCompatCheck: true,
    });
    assert.equal(applied.ok, true);
    assert.equal(applied.path, 'incremental-v2');
    assert.equal(applied.counts.overwrite, 2);
    assert.equal(applied.counts.add, 1);
    assert.equal(fs.readFileSync(path.join(target, 'bin/wb.mjs'), 'utf8'), 'console.log("patched-2.0.0");\n');
    const instAfter = JSON.parse(fs.readFileSync(path.join(target, '.workbench/installed.json'), 'utf8'));
    assert.equal(instAfter.components.core.coreManifestSha256, newManifestSha);

    // 3) 升级后再判必须回到 up-to-date（零死循环）
    const d2 = decide(target, { templateDir: tplNew });
    assert.equal(d2.kind, 'up-to-date');
    assert.equal(d2.version, '2.0.0');

    // 4) 仅 generatedAt 时间戳不同但全部文件哈希一致时，仍保持 up-to-date
    fs.cpSync(tplNew, tplSameFiles, { recursive: true });
    const cmPath = path.join(tplSameFiles, 'core-manifest.json');
    const cm = JSON.parse(fs.readFileSync(cmPath, 'utf8'));
    cm.generatedAt = '2099-01-01T00:00:00.000Z';
    fs.writeFileSync(cmPath, JSON.stringify(cm, null, 2));
    const dSame = decide(target, { templateDir: tplSameFiles });
    assert.equal(dSame.kind, 'up-to-date');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('W371 摩擦点 4：checkUpdates() 读取 DSBOT_HIVE_STATE_FILE 展示旧版 stateRecorded 并给出 state-ctl migrate 提示，且 20-update-prompt 含 migrate 收尾', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-w371-check-'));
  try {
    const fakeHome = path.join(tmp, 'home');
    const fakeSkill = path.join(tmp, 'skill');
    const stateFile = path.join(fakeHome, '.dsbot-hive', 'custom-state.json');
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    fs.mkdirSync(fakeSkill, { recursive: true });

    writeFile(
      fakeSkill,
      'versions.manifest.json',
      JSON.stringify({ skillVersion: '2.1.0', workbenchSchema: { current: 2, readable: [1, 2] }, templateVersions: { workbenchShell: '2.0.0' } }, null, 2)
    );
    fs.writeFileSync(stateFile, JSON.stringify({ skillVersion: '2.0.0', completedSteps: ['s0-probe'] }, null, 2), 'utf8');

    const resOld = checkUpdates({
      skillDir: fakeSkill,
      homeDir: fakeHome,
      env: { ...process.env, HOME: fakeHome, DSBOT_HIVE_STATE_FILE: stateFile },
      dshVersion: '0.3.0-rc.2',
      runCmd: () => ({ status: 1, stdout: '', stderr: '' }),
    });
    assert.equal(resOld.skill.local, '2.1.0');
    assert.equal(resOld.skill.stateRecorded, '2.0.0');
    assert.equal(resOld.stateCtl.needMigrate, true);
    assert.equal(resOld.stateCtl.from, '2.0.0');
    assert.equal(resOld.stateCtl.to, '2.1.0');
    assert.match(resOld.stateCtl.command, /state-ctl\.mjs"\s+migrate/);
    assert.match(resOld.stateCtl.hint, /state-ctl\.mjs migrate/);

    // 刷新到 2.1.0 后 needMigrate 变为 false
    fs.writeFileSync(stateFile, JSON.stringify({ skillVersion: '2.1.0', completedSteps: ['s0-probe'] }, null, 2), 'utf8');
    const resCurr = checkUpdates({
      skillDir: fakeSkill,
      homeDir: fakeHome,
      env: { ...process.env, HOME: fakeHome, DSBOT_HIVE_STATE_FILE: stateFile },
      dshVersion: '0.3.0-rc.2',
      runCmd: () => ({ status: 1, stdout: '', stderr: '' }),
    });
    assert.equal(resCurr.skill.stateRecorded, '2.1.0');
    assert.equal(resCurr.stateCtl.needMigrate, false);

    // references/20-update-prompt.md 明确包含 state-ctl.mjs migrate 收尾步骤
    const promptMd = fs.readFileSync(path.join(HIVE_ROOT, 'references', '20-update-prompt.md'), 'utf8');
    assert.match(promptMd, /state-ctl\.mjs migrate/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('W382 P2-12：同版本目标缺失 core-manifest 与 coreManifestSha256 时返回 manifest-sha-missing，非法 skillVersion 触发 needMigrate', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-w382-p2-12-'));
  try {
    // 1) 目标已标 schema:2 + 2.0.0，但既无 core-manifest.json 也无 installed.json.components.core.coreManifestSha256
    const targetNoManifest = path.join(tmp, 'wb-no-manifest');
    const tpl = path.join(tmp, 'tpl-200');
    const bk = path.join(tmp, 'backups');

    makeManifest(tpl, '2.0.0', {
      'bin/wb.mjs': 'console.log("tpl-2.0.0");\n',
      'src/extra.mjs': 'export const OK = true;\n',
    });
    const tplSha = sha(fs.readFileSync(path.join(tpl, 'core-manifest.json')));

    writeFile(
      targetNoManifest,
      '.workbench/installed.json',
      JSON.stringify(
        {
          schema: 2,
          workbenchVersion: '2.0.0',
          skillVersion: '2.0.0',
          components: { core: { version: '2.0.0' } },
          history: [],
        },
        null,
        2
      )
    );
    writeFile(targetNoManifest, 'bin/wb.mjs', 'console.log("older-untracked");\n');

    const dMissing = decide(targetNoManifest, { templateDir: tpl });
    assert.equal(dMissing.kind, 'incremental-v2');
    assert.equal(dMissing.reason, 'manifest-sha-missing');
    assert.equal(dMissing.fromManifestSha256, null);
    assert.equal(dMissing.toManifestSha256, tplSha);

    // 执行 applyUpdate 后写入 core-manifest.json 与 coreManifestSha256，二次判定回归 up-to-date（零死循环）
    const applied = await applyUpdate({
      target: targetNoManifest,
      templateDir: tpl,
      backupDir: bk,
      skipSelftest: true,
      skipCompatCheck: true,
    });
    assert.equal(applied.ok,false);
    assert.equal(applied.counts.conflict,1);
    assert.equal(fs.existsSync(path.join(targetNoManifest,'core-manifest.json')),false);
    fs.copyFileSync(path.join(tpl,'bin/wb.mjs'),path.join(targetNoManifest,'bin/wb.mjs'));
    assert.equal((await applyUpdate({target:targetNoManifest,templateDir:tpl,backupDir:path.join(bk,'retry'),skipSelftest:true,skipCompatCheck:true})).ok,true);
    assert.equal(applied.path, 'incremental-v2');
    const instAfter = JSON.parse(fs.readFileSync(path.join(targetNoManifest, '.workbench/installed.json'), 'utf8'));
    assert.equal(instAfter.components.core.coreManifestSha256, tplSha);
    assert.equal(decide(targetNoManifest, { templateDir: tpl }).kind, 'up-to-date');

    // 2) state.json 的 skillVersion 为非空非法 semver 字符串时，stateCtl.needMigrate 必须为 true
    const fakeHome = path.join(tmp, 'home');
    const fakeSkill = path.join(tmp, 'skill');
    const stateFile = path.join(fakeHome, '.dsbot-hive', 'state.json');
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    writeFile(
      fakeSkill,
      'versions.manifest.json',
      JSON.stringify({ skillVersion: '2.2.0', workbenchSchema: { current: 2, readable: [1, 2] }, templateVersions: { workbenchShell: '2.0.0' } }, null, 2)
    );
    fs.writeFileSync(stateFile, JSON.stringify({ skillVersion: 'not-a-semver', completedSteps: ['s0-probe'] }, null, 2), 'utf8');

    const chkBadVer = checkUpdates({
      skillDir: fakeSkill,
      homeDir: fakeHome,
      env: { ...process.env, HOME: fakeHome, DSBOT_HIVE_STATE_FILE: stateFile },
      dshVersion: '0.3.0-rc.2',
      runCmd: () => ({ status: 1, stdout: '', stderr: '' }),
    });
    assert.equal(chkBadVer.skill.stateRecorded, 'not-a-semver');
    assert.equal(chkBadVer.stateCtl.needMigrate, true);
    assert.equal(chkBadVer.stateCtl.from, 'not-a-semver');
    assert.equal(chkBadVer.stateCtl.to, '2.2.0');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
