import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTestEnv } from './helpers.mjs';
import { importLedger, resolveAssetsColumn } from '../src/importers/ledger.mjs';
import { chapterBlock, chapterSource } from '../src/lib/native-chapters.mjs';
import { runComplianceCheck } from '../src/rules/engine.mjs';

function tempRoot(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-chapters-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const flat = { total_duration_sec: 69, chapters: [
  { start_sec: 0, timestamp: '00:00', title: '问题' },
  { start_sec: 32, timestamp: '00:32', title: '方法' },
] };

test('抖音主封面允许新版及旧版，保留短边和方向门禁', async t => {
  const root = tempRoot(t);
  for (const [w, h, expected] of [[1080,1440,'pass'], [1080,1920,'pass'], [900,1200,'fail'],
    [1200,900,'fail'], [1920,1080,'fail'], [1080,1080,'fail']]) {
    const header = Buffer.from('89504e470d0a1a0a0000000d494844520000000000000000', 'hex');
    header.writeUInt32BE(w, 16);
    header.writeUInt32BE(h, 20);
    fs.writeFileSync(path.join(root, 'cover.png'), header);
    const report = await runComplianceCheck({ platform:'douyin', title:'测试', cover_path:'cover.png' }, {asset_root:root});
    const ratio = report.result.checklist.find(c => c.item === 'COVER_RATIO');
    assert.equal(ratio.status, expected, ratio.detail);
    if (w === 1920) assert.match(ratio.detail, /3:4 或 9:16/);
  }
});

test('双槽封面顺序互换时主封面不变，横图继续随附', t => {
  const root = tempRoot(t);
  const names = ['douyin-cover-4x3.jpg', 'douyin-cover-3x4.jpg'];
  for (const file of names) fs.writeFileSync(path.join(root, file), '');
  for (const list of [names, [...names].reverse()]) {
    const item = resolveAssetsColumn(list.join(' + '), root, 'douyin');
    assert.equal(item.cover_path, names[1]);
    assert.deepEqual(item.assets, [names[0]]);
  }
});

test('四平台前缀映射到章节键，拒绝串平台和未知前缀，专属章节优先', t => {
  const root = tempRoot(t);
  for (const [prefix, id, key] of [['douyin','douyin','douyin'], ['xhs','xhs_video','xiaohongshu'],
    ['bilibili','bilibili','bilibili'], ['channels','channels','wechat_channels']]) {
    const file = prefix + '-native-chapters.json';
    assert.equal(chapterSource(file, id).key, key);
    assert.equal(chapterSource(file).key, key);
    assert.equal(chapterSource(file, 'xhs_note'), null);
    fs.writeFileSync(path.join(root, file), JSON.stringify(flat));
  }
  assert.equal(chapterSource('xhs-native-chapters.json', 'douyin'), null);
  assert.equal(chapterSource('other-native-chapters.json'), null);
  fs.writeFileSync(path.join(root, 'native-chapters.json'), '{}');
  const list = ['native-chapters.json','xhs-native-chapters.json','douyin-native-chapters.json'];
  for (const names of [list, [...list].reverse()]) {
    const item = resolveAssetsColumn(names.join(' + '), root, 'xhs_video');
    assert.equal(item.native_chapters_path, 'xhs-native-chapters.json');
    assert.equal(item.chapters_key, 'xiaohongshu');
  }
});

test('兼容分平台、单平台和通用时间轴，拒绝不适用平台及无效起点', async t => {
  const root = tempRoot(t);
  assert.equal(chapterBlock(flat, 'douyin', 'douyin', 'xhs-native-chapters.json'), null);
  const block = chapterBlock(flat, 'douyin', 'douyin', 'douyin-native-chapters.json');
  assert.deepEqual(block.chapters.map(c => [c.start_seconds,c.end_seconds,c.start_time]), [[0,32,'00:00'],[32,69,'00:32']]);
  const all = { ...block, platform:'universal', applicable_platforms:['douyin','xhs_video'] };
  assert.equal(chapterBlock(all,'bilibili'), null);
  assert.equal(chapterBlock(all,'xhs_video').chapters.length, 2);
  assert.equal(chapterBlock({ ...flat, platform:'channels' },'douyin'), null);
  assert.equal(chapterBlock({ bilibili:flat },'douyin','bilibili'), null);
  const work = { platform:'douyin', title:'测试', native_chapters_path:'native-chapters.json' };
  for (const [data, expected] of [[flat,'pass'], [all,'pass'], [{douyin:block},'pass'],
    [{...flat, chapters:[flat.chapters[0],{ start_sec:'无效' }]},'fail']]) {
    fs.writeFileSync(path.join(root, work.native_chapters_path), JSON.stringify(data));
    const report = await runComplianceCheck(work, {asset_root:root});
    const check = report.result.checklist.find(c => c.item === 'CHAPTERS');
    assert.equal(check.status, expected, check.detail);
  }
});

test('台账初次写入与旧草稿补录路径和键，重复导入保持幂等，跳过已发布历史', async t => {
  const env = await createTestEnv();
  t.after(() => env.cleanup());
  const { db, cfg } = env.app.ctx;
  const root = env.tmpDir;
  const file = 'douyin-native-chapters.json';
  fs.writeFileSync(path.join(root, file), JSON.stringify(flat));
  const sourcePath = path.join(root,'ledger.md');
  fs.writeFileSync(sourcePath, [
    '| 日期 | 平台 | 变现线 | 标题 | 本地素材路径 | 状态 | 备注 |',
    '|---|---|---|---|---|---|---|',
    '| 2026-12-18 | 抖音 | C端 | 测试章节补录 | ' + file + ' | 草稿就绪（待程臻点发布） | 测试 |',
    '| 2026-12-17 | 抖音 | C端 | 测试历史作品 | ' + file + ' | 已发布 | 测试 |','',
  ].join('\n'));
  const sync = () => importLedger(db, {...cfg,asset_root:root}, {sourcePath});
  assert.equal(sync().created, 2);
  const row = name => db.prepare('SELECT * FROM works WHERE title = ?').get(name);
  assert.equal(row('测试章节补录').chapters_key, 'douyin');
  db.prepare('UPDATE works SET native_chapters_path=NULL, chapters_key=NULL').run();
  const history = row('测试历史作品');
  assert.equal(sync().updated, 1);
  assert.equal(row('测试章节补录').native_chapters_path, file);
  assert.equal(row('测试章节补录').chapters_key, 'douyin');
  assert.equal(sync().updated, 0);
  assert.deepEqual(row('测试历史作品'), history);
});

test('独立章节扫描按平台和成片匹配，不覆盖专属文件及已发布行', async t => {
  const { importChapters } = await import('../src/importers/chapters.mjs');
  const env = await createTestEnv();
  t.after(() => env.cleanup());
  const { db, cfg } = env.app.ctx;
  const root = fs.realpathSync(env.tmpDir);
  const folder = path.join(root, 'video');
  fs.mkdirSync(folder);
  const config = { ...cfg, asset_root:root, sources:{ chapters_glob_dir:folder } };
  const add = db.prepare(`INSERT INTO works(id, ext_key, platform, line, title, status, published_at, plan_date, video_path, version, created_by, created_at, updated_at)
    VALUES (?, ?, ?, 'B', '模拟作品', ?, ?, '2026-12-18', 'video/shared.mp4', 1, 'test', 1, 1)`);
  add.run('past', 'ext:past', 'douyin', 'published', 1);
  add.run('other', 'ext:other', 'xhs_video', 'ready', null);
  add.run('pending', 'ext:pending', 'douyin', 'ready', null);
  const block = { ...flat, video_path:'video/shared.mp4' };
  fs.writeFileSync(path.join(folder, 'douyin-native-chapters.json'), JSON.stringify(block));
  fs.writeFileSync(path.join(folder, 'native-chapters.json'), JSON.stringify({douyin:block}));
  const read = id => db.prepare('SELECT * FROM works WHERE id = ?').get(id);
  const before = ['past','other'].map(read);
  assert.deepEqual(importChapters(db,config).updated_ids, ['pending']);
  assert.equal(read('pending').native_chapters_path, 'video/douyin-native-chapters.json');
  assert.equal(read('pending').chapters_key, 'douyin');
  assert.equal(importChapters(db,config).updated, 0);
  assert.deepEqual(['past','other'].map(read),before);
});
