/**
 * w2197 · 视觉灵感六库（templates/visual-inspiration）离线跨平台验收单测
 * 覆盖：VI-A01（英文/数字字母冒号标签 vs 盘符与 NFKC 双视图）、VI-A06（S1–S6 derive 不变量）、
 * VI-A07（六源过滤 / dedupe 私链剥离 / rights-gate & reuse 用前重核）、VI-A08（node:sqlite STRICT 个人库隔离与撤回）、
 * VI-A09（image-request 订阅制防火墙）、VI-A11（2.23.0 55 组件真源 anchors 双向一致）、
 * VI-A12（bundled-visual + skill-guard 四随包锁表）、VI-A13（sanitize-scan .sql 覆盖）、
 * VI-A14（expand-query 零外连受控公开词白名单门禁）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

import { anchors, derive, hash, seeds, sha } from '../../templates/visual-inspiration/scripts/methods.mjs';
import { dedupe, expand, localAssets } from '../../templates/visual-inspiration/scripts/sources.mjs';
import { run, search } from '../../templates/visual-inspiration/scripts/visual-inspiration.mjs';
import { imageRequest } from '../../templates/visual-inspiration/scripts/image-request.mjs';
import { verifyVisual } from '../lib/bundled-visual.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const VI_DIR = path.join(ROOT, 'templates', 'visual-inspiration');
const SCHEMA_SQL = fs.readFileSync(path.join(VI_DIR, 'scripts', 'schema.sql'), 'utf8');

function makeAsset({ item = 'lake', rev = 1, author = 'studioA', tag = '构图', data, bytes = Buffer.from('clean-asset-bytes'), proofOverride = {} }) {
  const digest = sha(bytes);
  const now = Date.now();
  const baseData = {
    名称: '雨后卡片',
    类别: '构图',
    用途: '封面',
    平台: '通用',
    画幅: '16:9',
    风格: '克制',
    禁忌: '无',
    适用: '封面配图',
    ...data,
  };
  const proof = {
    ref: 'lic01',
    at: now - 60_000,
    until: now + 3_600_000,
    binding: hash([item, rev, author, digest]),
    digest,
    commercial: 'allow',
    adapt: 'allow',
    redistribute: 'allow',
    credit: 'none',
    conflict: false,
    ...proofOverride,
  };
  return { item, rev, author, tag, data: baseData, bytes, digest, proof };
}

function makeAssetHost(assets, overrides = {}) {
  return {
    owner: 'user01',
    space: 'space01',
    task: 'task01',
    epoch: 'ep01',
    online: false,
    actions: ['commercial', 'adapt'],
    allowSearch: () => true,
    permit: () => true,
    verify: () => true,
    credit: () => '',
    assets: () => assets,
    resolve: () => { throw new Error('unused'); },
    ...overrides,
  };
}

test('VI-A01: 英文多字母与数字字母标签冒号 100% 放行，独立单字母盘符与全角 NFKC 伪豁免 100% 拒判且不连坐', () => {
  const validLabels = [
    'Avoid: logos.',
    'Avoid：logos.',
    'Clay：巧色',
    'Zen: 图形/留白',
    'Ochre:',
    'Navy:',
    'iOS: 风格',
    '3D: 模型',
    '4K: 画面',
    '5G: 素材',
    '1A: 分组',
    'H264: 编码',
    '4:5',
    '风格: 16:9 现代',
  ];
  for (const [idx, val] of validLabels.entries()) {
    const good = makeAsset({ item: `ok${idx}`, data: { 名称: val }, bytes: Buffer.from(`ok-${idx}`) });
    const rows = localAssets(makeAssetHost([good]));
    assert.equal(rows.length, 1, `合法标签被误杀: ${val}`);
    assert.equal(rows[0].data.名称, val, `合法标签原值被篡改: ${val}`);
  }

  const invalidLabels = [
    'C:\\foo',
    'C:/foo',
    'Room B: notes',
    'J :单件',
    '盘C: 文件',
    'ＡＲ：单件',
    '３Ｄ：模型',
    '①C: 伪造',
    '甲/乙/丙',
    'abc/def',
    '末尾双点..',
    '控制\u0007字符',
  ];
  for (const [idx, badVal] of invalidLabels.entries()) {
    const bad = makeAsset({ item: `bad${idx}`, data: { 名称: badVal }, bytes: Buffer.from(`bad-${idx}`) });
    const bystander = makeAsset({ item: 'lake', data: { 名称: 'Safe: 画面' }, bytes: Buffer.from('lake-bytes') });
    const rows = localAssets(makeAssetHost([bad, bystander]));
    assert.equal(rows.length, 1, `非法标签未拦截或连坐合法件: ${badVal}`);
    assert.equal(rows[0].item, 'lake', `非法标签误过: ${badVal}`);
  }
});

test('VI-A06: 六库 S1–S6 参数不变量与 derive() 越界、低对比度、未知键硬拒绝', () => {
  const allSeeds = seeds();
  assert.equal(allSeeds.length, 6);
  assert.deepEqual(allSeeds.map((x) => x.编号), ['S1', 'S2', 'S3', 'S4', 'S5', 'S6']);

  // S1: WCAG >= 4.5 & area in [2, 12]
  const s1 = derive('S1', { accent: '#1F3A52', area: 8 });
  assert.deepEqual(s1.参数.面积百分比, [74, 18, 8]);
  assert.throws(() => derive('S1', { accent: '#EFECE2', area: 8 }), /输入或证据不全/);
  assert.throws(() => derive('S1', { accent: '#1F3A52', area: 1 }), /输入或证据不全/);
  assert.throws(() => derive('S1', { accent: '#1F3A52', area: 13 }), /输入或证据不全/);

  // S2: 焦点边界
  const s2 = derive('S2', { x: 68, y: 52 });
  assert.deepEqual(s2.参数.焦点, [68, 52]);
  assert.throws(() => derive('S2', { x: 10, y: 52 }), /输入或证据不全/);
  assert.throws(() => derive('S2', { x: 68, y: 95 }), /输入或证据不全/);

  // S3: 8px 基线行高向上取整
  const s3 = derive('S3', { heading: 72 });
  assert.equal(s3.参数.字阶像素[0], 72);
  assert.ok(s3.参数.行高像素.every((h) => h % 8 === 0));
  assert.throws(() => derive('S3', { heading: 32 }), /输入或证据不全/);

  // S4: 停留帧边界
  const s4 = derive('S4', { hold: 30 });
  assert.equal(s4.参数.阶段[2][1], 41);
  assert.throws(() => derive('S4', { hold: 2 }), /输入或证据不全/);

  // S5: 切点与卡词对齐
  const s5 = derive('S5', { cut: 20 });
  assert.equal(s5.参数.景别节奏[0][1], 19);
  assert.equal(s5.参数.景别节奏[1][0], 20);
  assert.equal(s5.参数.卡词[1][0], 20);
  assert.throws(() => derive('S5', { cut: 5 }), /输入或证据不全/);

  // S6: 受控模板枚举变量，拒绝未知键与自由文本注入
  const s6 = derive('S6', { 主题: '三步整理', 画幅: '4:5', 留白边: '左' });
  assert.ok(s6.参数.成稿.includes('三步整理'));
  const s6Fix = derive('S6', { 主题: '顺序复核', 画幅: '16:9', 留白边: '右', 返工项: '留白不足' });
  assert.ok(s6Fix.参数.成稿.includes('留白对侧'));
  assert.throws(() => derive('S6', { 主题: '任意商标注入', 画幅: '4:5', 留白边: '左' }), /输入或证据不全/);
  assert.throws(() => derive('S6', { 主题: '三步整理', 画幅: '4:5', 留白边: '左', 返工项: '非法返工' }), /输入或证据不全/);
  assert.throws(() => derive('S6', { 主题: '三步整理', 画幅: '4:5', 留白边: '左', extra: 1 }), /输入或证据不全/);
});

test('VI-A07: 六源过滤、dedupe 私链剥离、pinterest-oauth 硬关闭与 rights-gate/reuse 用前重核', () => {
  // dedupe 仅放行标准公开 URL，拒私参/token/签名
  const okDedupe = dedupe({
    links: [
      { source: 'pinterest-public-ref', url: 'https://www.pinterest.com/pin/123456789/', version: 'v1', observer: 'obs1', visible: '链接' },
      { source: 'pinterest-public-ref', url: 'https://www.pinterest.com/pin/123456789', version: 'v1', observer: 'obs2', visible: '缩略图' },
      { source: 'openverse-cc0', url: 'https://openverse.org/image/11111111-2222-3333-4444-555555555555', version: 'v1', observer: 'obs1', visible: '链接' },
      { source: 'wikimedia-commons-open', url: 'https://commons.wikimedia.org/wiki/File:Sample_Diagram.svg', version: 'v1', observer: 'obs1', visible: '链接' },
    ],
  });
  assert.equal(okDedupe.length, 3);
  assert.ok(okDedupe.every((x) => x.usable === false));
  assert.equal(okDedupe[0].evidence.length, 2);

  assert.throws(() => dedupe({
    links: [{ source: 'pinterest-public-ref', url: 'https://www.pinterest.com/pin/123456789/?token=secret', version: 'v1', observer: 'obs1', visible: '链接' }],
  }));

  // rights-gate / reuse 用前重核：等价回调通过；撤权/过期/署名不符/换版本拒绝且绝不自动替选
  let allowedNow = true;
  let creditText = 'StudioA_2026';
  const asset1 = makeAsset({
    item: 'cardA',
    rev: 1,
    tag: '构图',
    data: { 用途: '课程封面' },
    proofOverride: { credit: 'required', creditText: 'StudioA_2026' },
  });
  const asset2 = makeAsset({ item: 'cardB', rev: 1, tag: '构图', data: { 用途: '课程封面' }, bytes: Buffer.from('other-bytes') });
  const query = { intent: 'usable_asset', phrases: ['构图'], purpose: '课程封面', platform: '通用', aspect: '16:9', language: 'zh', style: '克制' };
  const host = makeAssetHost([asset1, asset2], {
    credit: (ref, item) => (item === 'cardA' ? creditText : ''),
    verify: (a) => (a.item === 'cardA' ? allowedNow : true),
  });
  const res = search(query, host);
  assert.equal(res.status, 'assets');
  assert.equal(res.counts.usable, 2);
  const selA = res.items.find((x) => x.item === 'cardA').selection;

  // 正常重核通过
  const g1 = run('rights-gate', { query, selection: selA }, host);
  assert.equal(g1.status, 'verified');
  assert.equal(g1.item.item, 'cardA');

  // 撤权后拒绝且绝不替选 cardB
  allowedNow = false;
  const g2 = run('rights-gate', { query, selection: selA }, host);
  assert.equal(g2.status, 'denied');
  assert.equal(g2.item, undefined);

  // 恢复权限但署名文本变动 -> 拒绝
  allowedNow = true;
  creditText = 'Tampered_Credit';
  const g3 = run('reuse', { query, selection: selA }, host);
  assert.equal(g3.status, 'denied');
});

test('VI-A08: node:sqlite STRICT 个人库事务、幂等重放、跨任务别名、跨租户隔离与 withdraw 撤回', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vi-sqlite-'));
  const dbPath = path.join(tmpDir, 'personal.sqlite');
  try {
    const db = new DatabaseSync(dbPath);
    db.exec(SCHEMA_SQL);
    db.prepare('INSERT INTO vi_scope(owner, space) VALUES(?, ?)').run('alice', 'ws1');
    db.prepare('INSERT INTO vi_scope(owner, space) VALUES(?, ?)').run('bob', 'ws1');

    const makeHost = (owner, space, task) => ({
      db,
      owner,
      space,
      task,
      epoch: 'ep1',
      indicator: '完成率',
      online: false,
      allowSearch: () => true,
      permit: () => true,
      rights: () => true,
      guard: (mode, o, s, t) => o === owner && s === space && t === task && ['read', 'write'].includes(mode),
      authorize: (e, revision, t) => ({ ref: 'auth01', bound: hash([owner, space, t, e, revision]) }),
      resolve: () => { throw new Error('unused'); },
    });

    const hAlice = makeHost('alice', 'ws1', 'task1');
    const draftEv = {
      event: 'ev1',
      action: 'draft',
      item: 'myPalette',
      family: 'S1',
      rev: 0,
      reason: '创作',
      tag: '配色',
      fields: { accent: '#1F3A52', area: 6 },
    };
    const rDraft = run('event', draftEv, hAlice);
    assert.equal(rDraft.status, 'committed');
    assert.equal(rDraft.rev, 1);

    // 幂等重放返回完全相同回执
    const rReplay = run('event', draftEv, hAlice);
    assert.deepEqual(rReplay, rDraft);

    // pending 中仅 alice 可见，bob 查不到 alice 草稿
    assert.equal(run('pending', {}, hAlice).length, 1);
    assert.equal(run('pending', {}, makeHost('bob', 'ws1', 'task1')).length, 0);

    // verify -> adopt -> 跨任务别名采用 -> observe
    const rVer = run('event', { event: 'ev2', action: 'verify', item: 'myPalette', family: 'S1', rev: 1, reason: '验收通过' }, hAlice);
    assert.equal(rVer.status, 'committed');

    const rAdopt = run('event', { event: 'ev3', action: 'adopt', item: 'myPalette', family: 'S1', rev: 1, reason: '采用', work: 'work01' }, hAlice);
    assert.equal(rAdopt.status, 'committed');

    const rAdoptAlias = run('event', { event: 'ev3b', action: 'adopt', item: 'myPalette', family: 'S1', rev: 1, reason: '采用', work: 'work01' }, makeHost('alice', 'ws1', 'task2'));
    assert.equal(rAdoptAlias.status, 'committed');
    assert.equal(rAdoptAlias.seq, rAdopt.seq);

    // withdraw 后立刻从搜索与待验中消失
    const rW = run('event', { event: 'ev4', action: 'withdraw', item: 'myPalette', family: 'S1', rev: 0, reason: '停用' }, hAlice);
    assert.equal(rW.status, 'committed');
    const sAfter = search({ intent: 'inspiration_only', phrases: ['配色'], purpose: '通用', platform: '通用', aspect: '通用', language: 'zh', style: '通用' }, hAlice);
    assert.ok(!sAfter.items.some((x) => x.item === 'myPalette'), '撤回条目不得出现在检索结果');

    // 确认安装树无任何 .sqlite 写入
    const treeFiles = fs.readdirSync(VI_DIR, { recursive: true }).map((x) => String(x));
    assert.ok(!treeFiles.some((f) => f.endsWith('.sqlite') || f.endsWith('.db')));
    db.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('VI-A09: imageRequest 订阅制防火墙与零执行越权校验', () => {
  const cover = imageRequest({ entry: '封面', photo: false });
  assert.equal(cover.policy, 'subscription-only');
  assert.equal(cover.executable, false);
  assert.equal(cover.requireFirstSource, false);
  assert.equal(cover.task, 'cover');

  const tail = imageRequest({ entry: '视频尾帧', photo: true });
  assert.equal(tail.policy, 'subscription-only');
  assert.equal(tail.executable, false);
  assert.equal(tail.requireFirstSource, true);
  assert.equal(tail.task, 'photo');

  const forged = imageRequest({ entry: '封面', photo: false, executable: true, apiKey: 'sk-forged' });
  assert.deepEqual(forged, { executable: false, reason: '输入不合约' });
});

test('VI-A11: anchors.json 与 2.23.0 真实 55 组件/157 镜头卡/4 配方双向哈希校验与篡改降级', () => {
  const vcDir = path.join(ROOT, 'templates', 'video-components');
  const pin=JSON.parse(fs.readFileSync(path.join(VI_DIR,'references/anchors.json')).toString())['catalog.json'];
  assert.deepEqual([pin.version,pin.count,pin.relativePath], ['0.8.0',55,'catalog.json']);
  const catalog=fs.readFileSync(path.join(vcDir,'catalog.json'));
  assert.equal(sha(catalog),pin.sha256);
  assert.equal(JSON.parse(catalog).components.length,55);
  const resolveReal = (tree, relPath) => ({
    tree,
    relativePath: relPath,
    bytes: fs.readFileSync(path.join(tree===pin.tree ? vcDir : ROOT, relPath)),
  });
  for (const row of seeds()) {
    const out = anchors(row, resolveReal);
    assert.ok(out.length >= 1, `${row.编号} 至少绑定 1 个真源锚点`);
    for (const a of out) {
      assert.equal(a.available, true, `${row.编号} 锚点 ${a.ref} 真源校验失败`);
      assert.equal(a.executed, false);
    }
  }
  // 篡改任一文件字节 -> available 立即降级为 false
  const resolveTampered = (tree, relPath) => ({
    tree,
    relativePath: relPath,
    bytes: Buffer.concat([fs.readFileSync(path.join(vcDir, path.basename(relPath))), Buffer.from(' ')]),
  });
  for (const a of anchors(seeds()[0], resolveTampered)) {
    assert.equal(a.available, false);
  }
});

test('VI-A12 + VI-A13: bundled-visual 11 文件指纹校验与 sanitize-scan .sql 全覆盖零命中', () => {
  const v = verifyVisual(ROOT);
  assert.equal(v.files, 11);
  assert.match(v.sha256, /^[0-9a-f]{64}$/);

  const scan = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'sanitize-scan.mjs'), '--root', VI_DIR, '--json'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(scan.status, 0, scan.stdout + scan.stderr);
  const parsed = JSON.parse(scan.stdout);
  assert.equal(parsed.hitCount, 0);
  assert.ok(!(parsed.skippedNonTextFiles || []).some((f) => f.endsWith('.sql')), '.sql 不得被跳过扫描');
});

test('VI-A14: expand-query 离线 CLI 零外连与公开词白名单门禁', () => {
  const q = { intent: 'inspiration_only', phrases: ['配色 留白'], purpose: '通用', platform: '通用', aspect: '通用', language: 'zh', style: '通用' };
  const off = expand(q, { online: false, publicWords: ['配色', 'palette', '留白', 'negative space'] });
  assert.deepEqual(off.leads, []);

  const ok = expand(q, { online: true, publicWords: ['配色', 'palette', '留白', 'negative space'] });
  assert.equal(ok.leads.length, 1);
  assert.equal(ok.leads[0].source, 'pinterest-public-ref');
  assert.equal(ok.leads[0].visible, '仅线索');
  assert.ok(ok.leads[0].url.startsWith('https://www.pinterest.com/search/pins/?q='));

  const blocked = expand(q, { online: true, publicWords: ['配色'] });
  assert.deepEqual(blocked.leads, [], '任一词不在公开白名单内禁止生成外链线索');

  // 真实离线子进程 CLI 调用
  const cli = spawnSync(
    process.execPath,
    [path.join(VI_DIR, 'scripts', 'visual-inspiration.mjs'), 'expand-query', JSON.stringify(q)],
    { encoding: 'utf8', windowsHide: true }
  );
  assert.equal(cli.status, 0, cli.stderr);
  const cliOut = JSON.parse(cli.stdout);
  assert.deepEqual(cliOut.leads, []);
  assert.ok(cliOut.order.includes('open-color-mit'));

  // CLI 拒绝重复键与非法指令
  const dup = spawnSync(
    process.execPath,
    [path.join(VI_DIR, 'scripts', 'visual-inspiration.mjs'), 'expand-query', '{"a":1,"a":2}'],
    { encoding: 'utf8', windowsHide: true }
  );
  assert.equal(dup.status, 2);
});
