/**
 * 工作台增量升级脚本单测
 *
 * 全部用临时目录做真实文件操作（不碰任何真实工作台），覆盖：
 * dry-run 零写入、改过被跳过、新增被加入、移走不删除、用户文件不动、
 * 自检失败自动回滚、清单校验、路径含中文与空格。
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { computePlan, loadManifest, upgrade, rollback } from '../upgrade-workbench.mjs';
import { copyTree, writeBackupManifest } from '../lib/copy-tree.mjs';

// 这里的最小项目不含渲染器，显式路径透传由完整母版及升级入口用例验证。
test.beforeEach(t => {
  const previous = process.env.WB_CHROME_PATH;
  delete process.env.WB_CHROME_PATH;
  t.after(() => { if (previous !== undefined) process.env.WB_CHROME_PATH = previous; });
});

function sha(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function write(root, rel, content) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
  return full;
}

function makeManifest(root, version, entries) {
  const files = Object.entries(entries).map(([rel, content]) => {
    write(root, rel, content);
    const buf = Buffer.from(content, 'utf8');
    return { path: rel, sha256: sha(buf), bytes: buf.length };
  });
  files.sort((a, b) => a.path.localeCompare(b.path));
  fs.writeFileSync(path.join(root, 'core-manifest.json'), JSON.stringify({ schema: 1, template: 't', version, generatedAt: '', files }, null, 2));
  return files;
}

function tmpdir(name) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`));
}

function snapshot(dir, base = dir, out = new Map()) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) snapshot(full, base, out);
    else out.set(path.relative(base, full).split(path.sep).join('/'), sha(fs.readFileSync(full)));
  }
  return out;
}

async function quietly(fn) {
  const log = console.log;
  const err = console.error;
  console.log = () => {};
  console.error = () => {};
  try {
    return await fn();
  } finally {
    console.log = log;
    console.error = err;
  }
}

async function closeTo(actual, expected) {
  // Node 的 assert 没有 closeTo；用宽松容差把超大整数比较也兼容
  assert.equal(actual, expected);
}

test('dry-run 只出计划、零写入', async () => {
  const pkg = tmpdir('pkg');
  const target = tmpdir('target');
  makeManifest(pkg, '2.0.0', { 'src/server.mjs': 'new server', 'public/app.css': 'new css' });
  makeManifest(target, '1.0.0', { 'src/server.mjs': 'old server', 'public/app.css': 'old css' });

  const before = snapshot(target);
  const result = await quietly(() => upgrade({ target, packageDir: pkg, dryRun: true }));

  assert.equal(result.ok, true);
  assert.equal(result.dryRun, true);
  assert.equal(result.plan.overwrite.length, 2);
  assert.equal(result.plan.add.length, 0);
  assert.equal(result.plan.conflict.length, 0);
  assert.deepEqual([...snapshot(target).keys()], [...before.keys()]);
  assert.equal(fs.existsSync(path.join(target, '.upgrade')), false, 'dry-run 不能建 .upgrade');
});

test('改过的文件被跳过，新版落到 .upgrade/conflicts', async () => {
  const pkg = tmpdir('pkg');
  const target = tmpdir('target');
  makeManifest(pkg, '2.0.0', { 'src/server.mjs': 'v2 server', 'public/app.css': 'v2 css' });
  makeManifest(target, '1.0.0', { 'src/server.mjs': 'v1 server', 'public/app.css': 'v1 css' });
  // 学员改了 app.css：本地值与旧清单不一致
  write(target, 'public/app.css', 'v1 css + 我的改动');

  const result = await quietly(() => upgrade({ target, packageDir: pkg, backupDir: tmpdir('bk'), skipSelftest: true }));

  assert.equal(result.ok, false);
  assert.equal(result.counts.overwrite, 1);
  assert.equal(result.counts.conflict, 1);
  assert.equal(fs.readFileSync(path.join(target, 'src/server.mjs'), 'utf8'), 'v2 server', '未改动的应被覆盖');
  assert.equal(fs.readFileSync(path.join(target, 'public/app.css'), 'utf8'), 'v1 css + 我的改动', '改过的必须原样保留');
  assert.equal(
    fs.readFileSync(path.join(target, '.upgrade/conflicts/public/app.css'), 'utf8'),
    'v2 css',
    '新版要放到 conflicts 供手动合'
  );
});

test('新版新增的文件直接加入；用户自己的文件永不被触碰', async () => {
  const pkg = tmpdir('pkg');
  const target = tmpdir('target');
  makeManifest(pkg, '2.0.0', { 'src/new.mjs': 'brand new' });
  makeManifest(target, '1.0.0', { 'src/old.mjs': 'keep me' });
  write(target, 'src/routes/business.mjs', '我的业务代码');
  write(target, 'my-notes.txt', '我的笔记');

  const result = await quietly(() => upgrade({ target, packageDir: pkg, backupDir: tmpdir('bk'), skipSelftest: true }));

  assert.equal(result.ok, true);
  assert.equal(result.counts.add, 1);
  assert.equal(fs.readFileSync(path.join(target, 'src/new.mjs'), 'utf8'), 'brand new');
  assert.equal(fs.readFileSync(path.join(target, 'src/routes/business.mjs'), 'utf8'), '我的业务代码');
  assert.equal(fs.readFileSync(path.join(target, 'my-notes.txt'), 'utf8'), '我的笔记');
});

test('上一版有、这版没了的文件移到 .upgrade/removed 而不是删除', async () => {
  const pkg = tmpdir('pkg');
  const target = tmpdir('target');
  makeManifest(pkg, '2.0.0', { 'src/keep.mjs': 'k' });
  makeManifest(target, '1.0.0', { 'src/keep.mjs': 'k', 'src/legacy.mjs': 'legacy content' });

  const result = await quietly(() => upgrade({ target, packageDir: pkg, backupDir: tmpdir('bk'), skipSelftest: true }));

  assert.equal(result.ok, true);
  assert.equal(result.counts.remove, 1);
  assert.equal(fs.existsSync(path.join(target, 'src/legacy.mjs')), false);
  assert.equal(fs.readFileSync(path.join(target, '.upgrade/removed/src/legacy.mjs'), 'utf8'), 'legacy content');
});

test('5a: rollback 备份完整时恢复旧文件、移走新增件且不写回备份清单', () => {
  const target = tmpdir('target-5a');
  const old = tmpdir('old-5a');
  const backup = tmpdir('bk-5a');
  write(target, 'src/server.mjs', 'v2 server');
  write(target, 'src/new-file.mjs', 'new');
  write(old, 'src/server.mjs', 'v1 server');
  writeBackupManifest(backup, copyTree(old, backup));

  const r = rollback({ target, backupDir: backup, addedFiles: ['src/new-file.mjs'] });

  assert.equal(r.ok, true);
  assert.equal(fs.readFileSync(path.join(target, 'src/server.mjs'), 'utf8'), 'v1 server');
  assert.equal(fs.existsSync(path.join(target, 'src/new-file.mjs')), false);
  assert.equal(fs.readFileSync(path.join(r.aside, 'src/new-file.mjs'), 'utf8'), 'new');
  assert.equal(fs.existsSync(path.join(target, '.hive-backup-tree.json')), false);
});

test('5a: rollback 备份缺件时明确失败，且不改动目标', () => {
  const target = tmpdir('target-5a-bad');
  const old = tmpdir('old-5a-bad');
  const backup = tmpdir('bk-5a-bad');
  write(target, 'src/server.mjs', 'v2 server');
  write(old, 'src/server.mjs', 'v1 server');
  writeBackupManifest(backup, copyTree(old, backup));
  fs.writeFileSync(path.join(backup, 'src/server.mjs'), 'tampered', 'utf8');
  const before = snapshot(target);

  const r = rollback({ target, backupDir: backup, addedFiles: [] });

  assert.equal(r.ok, false);
  assert.match(String(r.reason), /BACKUP_INTEGRITY/);
  assert.deepEqual([...snapshot(target).entries()], [...before.entries()]);
});

test('5a: 旧备份无清单仍可回滚，但只给 BACKUP_TREE_MISSING 警告', () => {
  const target = tmpdir('target-5a-legacy');
  const old = tmpdir('old-5a-legacy');
  const backup = tmpdir('bk-5a-legacy');
  write(target, 'src/server.mjs', 'v2 server');
  write(old, 'src/server.mjs', 'v1 server');
  copyTree(old, backup);

  const r = rollback({ target, backupDir: backup, addedFiles: [] });

  assert.equal(r.ok, true);
  assert.equal(r.warning, 'BACKUP_TREE_MISSING');
  assert.equal(fs.readFileSync(path.join(target, 'src/server.mjs'), 'utf8'), 'v1 server');
});

test('5b: 自检失败后整体 upgrade 自动回滚到备份，并返回失败', async () => {
  const pkg = tmpdir('pkg');
  const target = tmpdir('target');
  makeManifest(pkg, '2.0.0', { 'src/server.mjs': 'v2 server', 'src/new-file.mjs': 'new' });
  makeManifest(target, '1.0.0', { 'src/server.mjs': 'v1 server' });
  // 目标项目自带一个必挂的单测，升级自检会因此失败
  write(target, 'test/zz-fail.test.mjs', "import assert from 'node:assert';\nimport test from 'node:test';\ntest('必挂', () => assert.equal(1, 2));\n");

  const result = await quietly(() => upgrade({ target, packageDir: pkg, backupDir: tmpdir('bk') }));

  assert.equal(result.ok, false);
  assert.equal(result.rollbackOk, true);
  assert.equal(fs.readFileSync(path.join(target, 'src/server.mjs'), 'utf8'), 'v1 server', '回滚后应恢复旧内容');
  assert.equal(fs.existsSync(path.join(target, 'src/new-file.mjs')), false, '本次新增的文件应被清理');
});

test('清单校验：schema 不对 / 路径穿越 / sha 非法都直接失败且不写文件', async () => {
  const target = tmpdir('target');
  makeManifest(target, '1.0.0', { 'src/a.mjs': 'a' });
  const before = snapshot(target);

  const badSchema = tmpdir('pkg-bad-schema');
  fs.writeFileSync(path.join(badSchema, 'core-manifest.json'), JSON.stringify({ schema: 2, version: '2', files: [] }));

  const badPath = tmpdir('pkg-bad-path');
  fs.writeFileSync(
    path.join(badPath, 'core-manifest.json'),
    JSON.stringify({ schema: 1, version: '2', files: [{ path: '../evil.mjs', sha256: 'a'.repeat(64) }] })
  );

  const badSha = tmpdir('pkg-bad-sha');
  fs.writeFileSync(
    path.join(badSha, 'core-manifest.json'),
    JSON.stringify({ schema: 1, version: '2', files: [{ path: 'src/b.mjs', sha256: 'nope' }] })
  );

  await assert.rejects(() => quietly(() => upgrade({ target, packageDir: badSchema })), /schema/);
  await assert.rejects(() => quietly(() => upgrade({ target, packageDir: badPath })), /不合法/);
  await assert.rejects(() => quietly(() => upgrade({ target, packageDir: badSha })), /sha256/);
  assert.deepEqual([...snapshot(target).keys()], [...before.keys()]);
});

test('路径含中文与空格也能正常升级', async () => {
  const base = tmpdir('中文 目录');
  const pkg = path.join(base, '新版 发布包');
  const target = path.join(base, '学员 工作台');
  fs.mkdirSync(pkg, { recursive: true });
  fs.mkdirSync(target, { recursive: true });
  makeManifest(pkg, '2.0.0', { 'src/server.mjs': 'v2', 'public/app.css': 'css2' });
  makeManifest(target, '1.0.0', { 'src/server.mjs': 'v1', 'public/app.css': 'css1' });

  const result = await quietly(() => upgrade({ target, packageDir: pkg, backupDir: path.join(base, '备份 目录'), skipSelftest: true }));

  assert.equal(result.ok, true);
  assert.equal(fs.readFileSync(path.join(target, 'src/server.mjs'), 'utf8'), 'v2');
  assert.ok(fs.existsSync(result.backupDir));
});

test('没有上一版清单时默认保守：只加新增，已存在的一律进冲突', async () => {
  const pkg = tmpdir('pkg');
  const target = tmpdir('target');
  makeManifest(pkg, '2.0.0', { 'src/server.mjs': 'v2', 'src/brand-new.mjs': 'n' });
  // 目标没有 core-manifest.json，但已有 server.mjs（无法判断是否改过）
  write(target, 'src/server.mjs', 'unknown origin');

  const plan = computePlan({ target, pkgManifest: loadManifest(pkg), prevManifest: null });
  assert.equal(plan.add.length, 1);
  assert.equal(plan.conflict.length, 1);
  assert.equal(plan.overwrite.length, 0);

  const forced = computePlan({ target, pkgManifest: loadManifest(pkg), prevManifest: null, assumePristine: true });
  assert.equal(forced.overwrite.length, 0);
  assert.equal(forced.conflict.length, 1);

  const result = await quietly(() => upgrade({ target, packageDir: pkg, backupDir: tmpdir('bk'), skipSelftest: true }));
  assert.equal(result.ok, false);
  assert.equal(fs.readFileSync(path.join(target, 'src/server.mjs'), 'utf8'), 'unknown origin');
});

test('state.json 由脚本写入版本与时间，且保留原有字段', async () => {
  const pkg = tmpdir('pkg');
  const target = tmpdir('target');
  makeManifest(pkg, '2.5.0', { 'src/server.mjs': 'v2' });
  makeManifest(target, '1.0.0', { 'src/server.mjs': 'v1' });
  write(target, 'state.json', JSON.stringify({ completedSteps: ['a', 'b'], tier: 'standard' }));

  const result = await quietly(() => upgrade({ target, packageDir: pkg, backupDir: tmpdir('bk'), skipSelftest: true }));
  assert.equal(result.ok, true);

  const state = JSON.parse(fs.readFileSync(path.join(target, 'state.json'), 'utf8'));
  assert.equal(state.workbenchVersion, '2.5.0');
  assert.equal(state.workbenchPreviousVersion, '1.0.0');
  assert.match(String(state.workbenchUpgradedAt), /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(state.completedSteps, ['a', 'b']);
  assert.equal(state.tier, 'standard');
});

test('W371 P1-2 + P2：自检注入隔离 WB_USER_DIR 且通过 WB_UPGRADE_CONFLICT_PATHS 豁免冲突文件静态断言（真实失败仍回滚）', async () => {
  const pkg = tmpdir('w371-pkg');
  const target = tmpdir('w371-target');
  const bk = tmpdir('w371-bk');

  const staticCheckTest = `
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

test('自检必须注入临时空 WB_USER_DIR，且绝不读到目标目录真实 user/workbench.json', () => {
  assert.ok(process.env.WB_USER_DIR, '必须注入 WB_USER_DIR');
  assert.notEqual(path.resolve(process.env.WB_USER_DIR), path.resolve('user'));
  assert.equal(fs.existsSync(path.join(process.env.WB_USER_DIR, 'workbench.json')), false);
});

test('冲突文件走 WB_UPGRADE_CONFLICT_PATHS 豁免静态文案断言，非冲突文件仍严格校验', () => {
  const conflicts = new Set(JSON.parse(process.env.WB_UPGRADE_CONFLICT_PATHS || '[]'));
  assert.equal(conflicts.has('public/components/help.js'), true);
  if (!conflicts.has('public/components/help.js')) {
    const txt = fs.readFileSync('public/components/help.js', 'utf8');
    assert.match(txt, /台账删行保护/);
  }
  assert.match(fs.readFileSync('src/core.mjs', 'utf8'), /v2-core/);
});
`;

  makeManifest(pkg, '2.0.1', {
    'src/core.mjs': 'export const VER = "v2-core";\n',
    'public/components/help.js': 'export const HELP = "台账删行保护";\n',
    'test/selftest-guard.test.mjs': staticCheckTest,
  });
  makeManifest(target, '2.0.0', {
    'src/core.mjs': 'export const VER = "v1-core";\n',
    'public/components/help.js': 'export const HELP = "old-copy";\n',
  });
  // 模拟学员真实 user/workbench.json（connectors: {}）与手改过的 help.js
  write(target, 'user/workbench.json', JSON.stringify({ publishDetect: { enabled: false, connectors: {} } }, null, 2));
  write(target, 'public/components/help.js', 'export const HELP = "old-copy"; /* user-tweak */\n');

  const result = await quietly(() => upgrade({ target, packageDir: pkg, backupDir: bk }));
  assert.equal(result.ok, false, `冲突不得报通过，实得：${JSON.stringify(result)}`);
  assert.equal(result.counts.overwrite, 1);
  assert.equal(result.counts.conflict, 1);
  assert.equal(result.counts.add, 1);
  assert.match(fs.readFileSync(path.join(target, 'public/components/help.js'), 'utf8'), /user-tweak/, '学员改过的 help.js 必须原样保留');
  assert.match(
    fs.readFileSync(path.join(target, '.upgrade/conflicts/public/components/help.js'), 'utf8'),
    /台账删行保护/,
    '新版 help.js 必须写入 conflicts'
  );
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(target, 'user/workbench.json'), 'utf8')),
    { publishDetect: { enabled: false, connectors: {} } },
    '学员真实 user/workbench.json 绝不能被改动'
  );
});
