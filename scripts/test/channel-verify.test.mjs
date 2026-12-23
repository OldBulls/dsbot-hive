// 2.12.0 · channel-db-check（A7 结构/迁移水位）+ incremental-verify（A6 增量映射、fail-closed）+ post-publish 模拟。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');

test('A7: channel-db-check structure-gate 输出三项布尔，字段集不同→writableRollbackBlocked', () => {
  const r = spawnSync('node', [path.join(ROOT, 'scripts/channel-db-check.mjs'), '--mode', 'structure-gate', '--root', ROOT], {encoding: 'utf8'});
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const o = JSON.parse(r.stdout);
  assert.equal(typeof o.structureGatePass, 'boolean');
  assert.equal(typeof o.migrationWatermarkOk, 'boolean');
  assert.equal(typeof o.writableRollbackBlocked, 'boolean');
  assert.equal(o.structureGatePass, true);
  assert.equal(o.migrationWatermarkOk, true);
  assert.equal(o.writableRollbackBlocked, false);
  // 旧水位（少一个迁移）→ 字段集不同 → 阻断写入式回退
  const r2 = spawnSync('node', [path.join(ROOT, 'scripts/channel-db-check.mjs'), '--mode', 'structure-gate', '--root', ROOT, '--formal-watermark', '3'], {encoding: 'utf8'});
  const o2 = JSON.parse(r2.stdout);
  assert.equal(o2.writableRollbackBlocked, true, '较早的正式版本字段集不同 → block');
  assert.ok(!/已证明.*互读互写/.test(r.stdout), '措辞不得声称真实两代互读互写');
});

test('A6: incremental-verify 影响映射 —— 编排器只触发编排器测试；通道只触发随包 isolation+channel 测试（不引用私有 promote）', () => {
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'inc-'));
  const f1 = path.join(td, 'c1.txt');
  fs.writeFileSync(f1, 'templates/skill-orchestrator/scripts/skill-router.mjs\n');
  let r = spawnSync('node', [path.join(ROOT, 'scripts/incremental-verify.mjs'), '--candidate', ROOT, '--changed', f1, '--plan-only'], {encoding: 'utf8'});
  let o = JSON.parse(r.stdout);
  assert.ok(o.mapped.includes('orchestrator-tests'));
  assert.ok(!o.mapped.includes('workbench-suite'));
  assert.ok(!JSON.stringify(o).includes('channel-promote'));

  const f2 = path.join(td, 'c2.txt');
  fs.writeFileSync(f2, 'scripts/channel.py\n');
  r = spawnSync('node', [path.join(ROOT, 'scripts/incremental-verify.mjs'), '--candidate', ROOT, '--changed', f2, '--plan-only'], {encoding: 'utf8'});
  o = JSON.parse(r.stdout);
  assert.ok(o.mapped.includes('channel-isolation') && o.mapped.includes('channel-tests'));
  assert.ok(!JSON.stringify(o).includes('channel-promote'));

  // 未知文件 → fail-closed
  const f3 = path.join(td, 'c3.txt');
  fs.writeFileSync(f3, 'weird/unknown.bin\n');
  r = spawnSync('node', [path.join(ROOT, 'scripts/incremental-verify.mjs'), '--candidate', ROOT, '--changed', f3, '--plan-only'], {encoding: 'utf8'});
  o = JSON.parse(r.stdout);
  assert.equal(o.ok, false);
  assert.ok(o.blockers.some((b) => b.includes('unknown-file')));
  fs.rmSync(td, {recursive: true, force: true});
});

test('A3: post-publish 模拟回读（stable artifacts 零预览对象）', () => {
  const td = fs.mkdtempSync(path.join(os.tmpdir(), 'pp-'));
  const stable = {schema: 2, channel: 'stable', version: '2.12.0', source: 'https://github.com/OldBulls/dsbot-hive',
    artifacts: {[('a'.repeat(64))]: ['26.13.0', 'public', 'b'.repeat(64), 'c'.repeat(64), 'd'.repeat(64)]}, previewFrom: []};
  fs.writeFileSync(path.join(td, 'stable.json'), JSON.stringify(stable));
  fs.mkdirSync(path.join(td, 'objects', 'preview'), {recursive: true});
  fs.copyFileSync(path.join(ROOT, 'scripts/channel-isolation.mjs'), path.join(td, 'channel-isolation.mjs'));
  const r = spawnSync('node', [path.join(td, 'channel-isolation.mjs'), '--root', td, '--post-publish'], {encoding: 'utf8'});
  const o = JSON.parse(r.stdout);
  assert.equal(o.ok, true, r.stdout);
  assert.equal(o.simulated, true);
  fs.rmSync(td, {recursive: true, force: true});
});
