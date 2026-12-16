import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import { isUpgradeConflictPath, readFrontendFile } from './helpers/frontend-sources.mjs';
import { exportLedger, importLedger, isSafeLedgerOrphanCandidate } from '../src/importers/ledger.mjs';
import { checkContactRedline, stripDraftEditorialNotes } from '../src/rules/engine.mjs';
import { isVisibleOnSchedule as calIsVisibleOnSchedule } from '../src/api/calendar.mjs';
import { isVisibleOnSchedule as fmtIsVisibleOnSchedule } from '../public/components/format.js';
import { HELP_COPY } from '../public/components/help.js';
import { familyOf } from '../public/components/platforms.js';
import { buildOverviewSchedule } from '../public/views/overview.js';
import { partitionWorksBuckets } from '../public/views/works.js';

function makeLedgerMd(rows) {
  return [
    '# 内容发布台账',
    '',
    '## 二、全平台发布与草稿台账',
    '',
    '| 日期 | 平台 | 变现线 | 标题 | 本地素材路径 | 状态 | 备注 |',
    '|---|---|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

test('W328-1: 旧标题导入 → 改标题/改素材再导入：稳定身份原地重键，不留红灯孤儿且不计逾期', async () => {
  const env = await createTestEnv();
  try {
    const { tmpDir, cfg, app } = env;
    const db = app.ctx.db;
    fs.mkdirSync(path.join(cfg.asset_root, '视觉海报'), { recursive: true });
    fs.writeFileSync(path.join(cfg.asset_root, '视觉海报', 'shared-cover.jpg'), PNG_1X1);

    const ledgerPath = path.join(tmpDir, 'ledger-rekey.md');
    fs.writeFileSync(
      ledgerPath,
      makeLedgerMd([
        '| 2026-12-15 | 微信视频号 | C端 | 旧长标题超过十六字导致合规红灯的临时占位标题 | `视觉海报/shared-cover.jpg` + `视频成片/missing-old.mp4` | 待扫码登录后补预填 | 首次预填失败 |',
      ]),
      'utf8'
    );

    const r1 = importLedger(db, cfg, { sourcePath: ledgerPath });
    assert.equal(r1.created, 1);
    const origId = r1.created_ids[0];
    // 模拟旧记录曾判红灯
    db.prepare("UPDATE works SET compliance_level = 'red', compliance_json = '{\"status\":\"not_ready\"}' WHERE id = ?").run(origId);

    // 同一条内容改短标题并发布（共享封面，且同行序）
    fs.writeFileSync(
      ledgerPath,
      makeLedgerMd([
        '| 2026-12-15 | 微信视频号 | C端 | 示例短片：多平台同步排期实操 | `视觉海报/shared-cover.jpg` | 已发布 | `2026-12-15 18:23` 发布 |',
      ]),
      'utf8'
    );

    // 先跑 dryRun：零写盘但能预告 rekey
    const dry = importLedger(db, cfg, { sourcePath: ledgerPath, dryRun: true });
    assert.equal(dry.created, 0);
    assert.equal(dry.updated, 1);
    assert.deepEqual(dry.rekeyed_ids, [origId]);
    assert.equal(dry.archived, 0);
    const stillOld = db.prepare('SELECT title, status FROM works WHERE id = ?').get(origId);
    assert.equal(stillOld.status, 'drafting', 'dryRun 不得修改数据库');

    // 正式导入：原地重键，不产生第二条孤儿，合规结果清空待重检
    const r2 = importLedger(db, cfg, { sourcePath: ledgerPath });
    assert.equal(r2.created, 0);
    assert.equal(r2.updated, 1);
    assert.deepEqual(r2.rekeyed_ids, [origId]);
    assert.equal(r2.archived, 0);

    const allRows = db.prepare('SELECT id, title, status, compliance_level, review_archived FROM works').all();
    assert.equal(allRows.length, 1, '原地重键后全库仍只有 1 条记录，无孤儿占位');
    assert.equal(allRows[0].id, origId);
    assert.equal(allRows[0].title, '示例短片：多平台同步排期实操');
    assert.equal(allRows[0].status, 'published');
    assert.equal(allRows[0].compliance_level, 'unchecked', '重键后清空过期红灯，交由自动合规重检');

    // 导出与新台账逐字节一致
    const exp = exportLedger(db, cfg, { writeSource: false, sourcePath: ledgerPath });
    assert.equal(fs.readFileSync(exp.path, 'utf8'), fs.readFileSync(ledgerPath, 'utf8'));
  } finally {
    await env.cleanup();
  }
});

test('W328-2: 台账删行或同日多行并存：孤儿占位自动软归档不计逾期，同平台同日多条真实作品不被误清，dryRun 零写', async () => {
  const env = await createTestEnv();
  try {
    const { tmpDir, cfg, app } = env;
    const db = app.ctx.db;
    const ledgerPath = path.join(tmpDir, 'ledger-orphan.md');

    // 同平台同日两条真实作品 + 另一平台一条作品
    fs.writeFileSync(
      ledgerPath,
      makeLedgerMd([
        '| 2026-12-15 | 抖音 | B端 | 同日真实作品甲 | - | 草稿就绪 | 备注甲 |',
        '| 2026-12-15 | 抖音 | C端 | 同日真实作品乙 | - | 待补素材 | 备注乙 |',
        '| 2026-12-15 | B站 | B端 | 另一平台作品丙 | - | 已发布 | `2026-12-15 18:00` 发布 |',
      ]),
      'utf8'
    );
    const r1 = importLedger(db, cfg, { sourcePath: ledgerPath });
    assert.equal(r1.created, 3);
    const [idA, idB, idC] = r1.created_ids;

    // 再次导入相同台账：同平台同日两条真实作品并存，0 归档
    const rSame = importLedger(db, cfg, { sourcePath: ledgerPath });
    assert.equal(rSame.archived, 0);
    assert.equal(rSame.cleaned, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM works WHERE review_archived = 0').get().c, 3);

    // 仅从台账移除「同日真实作品乙」（未发布、未派单、未改写），保留甲和丙
    fs.writeFileSync(
      ledgerPath,
      makeLedgerMd([
        '| 2026-12-15 | 抖音 | B端 | 同日真实作品甲 | - | 草稿就绪 | 备注甲 |',
        '| 2026-12-15 | B站 | B端 | 另一平台作品丙 | - | 已发布 | `2026-12-15 18:00` 发布 |',
      ]),
      'utf8'
    );

    // dryRun：预告归档 idB，但数据库零写入
    const dry = importLedger(db, cfg, { sourcePath: ledgerPath, dryRun: true });
    assert.equal(dry.archived, 1);
    assert.equal(dry.cleaned, 1);
    assert.deepEqual(dry.archived_ids, [idB]);
    assert.equal(db.prepare('SELECT review_archived FROM works WHERE id = ?').get(idB).review_archived, 0);

    // 正式导入：仅 idB 被软归档并写审计，idA/idC 完好；导出不含已归档的 idB
    const r2 = importLedger(db, cfg, { sourcePath: ledgerPath });
    assert.equal(r2.archived, 1);
    assert.equal(r2.cleaned, 1);
    assert.deepEqual(r2.archived_ids, [idB]);

    const rowA = db.prepare('SELECT review_archived FROM works WHERE id = ?').get(idA);
    const rowB = db.prepare('SELECT review_archived, review_note, review_archived_at FROM works WHERE id = ?').get(idB);
    const rowC = db.prepare('SELECT review_archived FROM works WHERE id = ?').get(idC);
    assert.equal(rowA.review_archived, 0, '同平台同日另一条真实作品不得被误清');
    assert.equal(rowC.review_archived, 0);
    assert.equal(rowB.review_archived, 1, '已从台账移除的旧占位应自动软归档');
    assert.ok(rowB.review_archived_at > 0);
    assert.match(rowB.review_note, new RegExp(idA));

    const audit = db.prepare("SELECT * FROM audit_logs WHERE action = 'work_orphan_auto_archive' AND target_id = ?").get(idB);
    assert.ok(audit, '孤儿自动归档必须留审计');

    const exp = exportLedger(db, cfg, { writeSource: false, sourcePath: ledgerPath });
    assert.equal(fs.readFileSync(exp.path, 'utf8'), fs.readFileSync(ledgerPath, 'utf8'), '导出不得复活已归档旧占位');
  } finally {
    await env.cleanup();
  }
});

test('W328-3: 安全护栏：已发布/已派单/人工改写/手动新建记录即使不在台账中也绝不被归档或删除', async () => {
  const env = await createTestEnv();
  try {
    const { tmpDir, cfg, app } = env;
    const db = app.ctx.db;
    const ledgerPath = path.join(tmpDir, 'ledger-guard.md');

    fs.writeFileSync(
      ledgerPath,
      makeLedgerMd([
        '| 2026-12-15 | 抖音 | B端 | 已发布受保护作品 | - | 已发布 | `2026-12-15 12:00` 发布 |',
        '| 2026-12-15 | B站 | B端 | 已派单受保护作品 | - | 待制作 | 待拍 |',
        '| 2026-12-15 | 小红书（图文） | C端 | 人工改写受保护作品 | - | 待制作 | 初稿 |',
        '| 2026-12-15 | 微信视频号 | C端 | 留存锚点作品 | - | 草稿就绪 | 保留 |',
      ]),
      'utf8'
    );
    const r1 = importLedger(db, cfg, { sourcePath: ledgerPath });
    const [pubId, dispId, editedId, keepId] = r1.created_ids;

    // 分别标记派单与人工改写（version=2），并额外手动新建一条非 import 作品
    db.prepare("UPDATE works SET dispatched_at = ?, dispatched_to = 'writer' WHERE id = ?").run(Date.now(), dispId);
    db.prepare('UPDATE works SET version = 2 WHERE id = ?').run(editedId);
    const manualId = 'wk_01M9W3280000000000000000M1';
    db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, version, created_by, created_at, updated_at)
       VALUES (?, 'manual:w328', 'douyin', 'B', '手动新建作品', 'drafting', '2026-12-15', 1, 'admin', ?, ?)`
    ).run(manualId, Date.now(), Date.now());

    // 新台账只保留 keepId 一行
    fs.writeFileSync(
      ledgerPath,
      makeLedgerMd([
        '| 2026-12-15 | 微信视频号 | C端 | 留存锚点作品 | - | 草稿就绪 | 保留 |',
      ]),
      'utf8'
    );
    const r2 = importLedger(db, cfg, { sourcePath: ledgerPath });
    assert.equal(r2.archived, 0, '受保护记录一条都不能被自动归档');
    assert.ok(r2.orphan_skipped_ids.includes(pubId));
    assert.ok(r2.orphan_skipped_ids.includes(dispId));
    assert.ok(r2.orphan_skipped_ids.includes(editedId));

    for (const id of [pubId, dispId, editedId, manualId, keepId]) {
      const row = db.prepare('SELECT id, review_archived FROM works WHERE id = ?').get(id);
      assert.ok(row, `${id} 不得被删除`);
      assert.equal(row.review_archived, 0, `${id} 不得被误归档`);
    }
  } finally {
    await env.cleanup();
  }
});

test('W328-4: 前台与后端全视图统计排除已归档旧占位（红灯/逾期/全部/平台待发/排期），留档页仍保留查看', async () => {
  const env = await createTestEnv();
  try {
    const { port, keys, app } = env;
    const db = app.ctx.db;
    const now = Date.now();

    // 构造：1 条未发布已归档旧红灯占位（2026-12-15）、1 条已发布已归档历史作品（2026-12-15）、1 条活跃待发（2026-12-15）
    db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, published_at, compliance_level, review_archived, review_note, review_archived_at, version, created_by, created_at, updated_at)
       VALUES
       ('wk_01M9W3280000000000000000O1', 'ledger:orphan1', 'channels', 'C', '已归档旧红灯逾期占位', 'drafting', '2026-12-15', NULL, 'red', 1, '旧占位归档', ?, 1, 'import', ?, ?),
       ('wk_01M9W3280000000000000000P1', 'ledger:pubarch', 'channels', 'B', '历史已上线复盘留档', 'published', '2026-12-15', ?, 'red', 1, '历史上线留档', ?, 1, 'import', ?, ?),
       ('wk_01M9W3280000000000000000A1', 'ledger:active1', 'channels', 'C', '当前真实待发作品', 'drafting', '2026-12-15', NULL, 'green', 0, '', NULL, 1, 'import', ?, ?)`
    ).run(now, now, now, now, now, now, now, now, now);

    // 1. 直接测前端纯逻辑 partitionWorksBuckets
    const allWorks = db.prepare('SELECT * FROM works').all().map((r) => ({ ...r, review_archived: r.review_archived === 1 }));
    const part = partitionWorksBuckets(allWorks, '2026-12-16');
    assert.equal(part.buckets.red.length, 0, '已归档旧红灯绝不进待修红灯');
    assert.equal(part.overdueItems.map((w) => w.id).includes('wk_01M9W3280000000000000000O1'), false, '已归档旧占位绝不进逾期筛选');
    assert.deepEqual(part.overdueItems.map((w) => w.id), ['wk_01M9W3280000000000000000A1']);
    assert.deepEqual(part.buckets.all.map((w) => w.id), ['wk_01M9W3280000000000000000A1'], '「全部」只展示常规未归档作品');
    assert.equal(part.buckets.review_archive.length, 2, '「复盘留档」完整保留两条已归档记录供查看');

    // 2. 测后端 /api/overview 平台卡与全局红灯计数
    const admin = await loginRole(port, keys.adminKey);
    const ov = await httpRequest({ port, method: 'GET', path: '/api/overview', headers: { Cookie: admin.cookie } });
    assert.equal(ov.status, 200);
    assert.equal(ov.json.totals.compliance_red, 0);
    assert.equal(ov.json.totals.review_archived, 2);
    const chCard = ov.json.platforms.find((p) => p.platform === 'channels');
    assert.equal(chCard.published, 1, '已发布归档记录仍计入已上线');
    assert.equal(chCard.drafting, 1, '已归档旧占位绝不计入平台制作中/待发');
    assert.equal(chCard.total, 2, '平台总数排除未上线已归档旧占位（1 已上线 + 1 活跃待发）');
    assert.equal(chCard.fail_count, 0);

    // 3. 测后端 /api/calendar：排除未发布已归档旧占位，保留已发布历史记录与活跃作品
    const cal = await httpRequest({
      port,
      method: 'GET',
      path: '/api/calendar?view=day&date=2026-12-15',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(cal.status, 200);
    const calIds = cal.json.items.map((w) => w.id);
    assert.equal(calIds.includes('wk_01M9W3280000000000000000O1'), false, '排期页不得展示未发布已归档旧占位');
    assert.equal(calIds.includes('wk_01M9W3280000000000000000P1'), true, '排期页保留已发布历史记录');
    assert.equal(calIds.includes('wk_01M9W3280000000000000000A1'), true, '排期页保留活跃作品');

    // 4. 静态源码护栏确认 overview.js / works.js / calendar.js 均显式检查 !w.review_archived
    const ovJs = readFrontendFile('views/overview.js');
    const wkJs = readFrontendFile('views/works.js');
    const calJs = readFrontendFile('views/calendar.js');
    assert.match(ovJs, /!w\.review_archived\s*&&\s*overdueDaysOfWork/);
    assert.match(wkJs, /!w\.review_archived\s*&&\s*overdueDaysOfWork/);
    assert.match(calJs, /canReschedule\s*=\s*isAdmin\s*&&\s*!isPub\s*&&\s*!w\.review_archived/);
  } finally {
    await env.cleanup();
  }
});

test('W328-5: CONTACT_REDLINE 排除否定式自检提醒（无二维码/零二维码），不放过真实联系方式与引流词', () => {
  const sampleScript = [
    '# 口播脚本',
    '## 二、给视觉的 6:7 视频号专属封面 Brief',
    '画面零地址栏、零二维码、零售价。',
    '## 三、实机分镜与口播逐字稿',
    '| 时段 | 画面 | 口播 |',
    '|---|---|---|',
    '| 00:52 | 温和浮出公众号搜寻名称（无二维码、无联系方式、无利诱词） | 搜公众号主页就能翻到。 |',
  ].join('\n');

  const stripped = stripDraftEditorialNotes(sampleScript);
  assert.equal(stripped.includes('6:7 视频号专属封面 Brief'), false, '封面 Brief 内部节应被剥离');
  assert.equal(checkContactRedline(stripped, 'channels').status, 'pass', '分镜表里的「无二维码」否定提醒不得误判红灯');

  // 同一段文本同时含否定提醒与真实违规词时，必须仍判 fail
  const mixed = '画面无二维码提示，但请在评论区扫码加我微领取资料';
  const mixedRes = checkContactRedline(mixed, 'channels');
  assert.equal(mixedRes.status, 'fail', '真实引流词必须被拦截');
  assert.match(mixedRes.detail, /加我微/);

  // 真实二维码/私信领取仍必须拦截
  assert.equal(checkContactRedline('文末扫码识别二维码领模板', 'channels').status, 'fail');
  assert.equal(checkContactRedline('评论区私信领取完整资料', 'channels').status, 'fail');
});

test('W334-1 (P1): overview 4 日排期篇数/平台色点/移动端今日排期与 calendar 共用过滤口径且逐日一致', async () => {
  // 1. 强校验前后端共用同一排期过滤函数实例
  assert.strictEqual(calIsVisibleOnSchedule, fmtIsVisibleOnSchedule, 'calendar.mjs 与 format.js 必须共用同一 isVisibleOnSchedule 函数');
  assert.equal(fmtIsVisibleOnSchedule({ review_archived: true, status: 'drafting' }), false);
  assert.equal(fmtIsVisibleOnSchedule({ review_archived: 1, status: 'idea' }), false);
  assert.equal(fmtIsVisibleOnSchedule({ review_archived: true, status: 'published' }), true);
  assert.equal(fmtIsVisibleOnSchedule({ review_archived: 1, status: 'restricted' }), true);
  assert.equal(fmtIsVisibleOnSchedule({ review_archived: false, status: 'drafting' }), true);

  const env = await createTestEnv();
  try {
    const { port, keys, app } = env;
    const db = app.ctx.db;
    const now = Date.now();
    const ins = db.prepare(
      `INSERT INTO works(
        id, ext_key, platform, line, title, status, plan_date, published_at,
        compliance_level, review_archived, review_note, review_archived_at,
        version, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, 'C', ?, ?, ?, ?, ?, ?, ?, ?, 1, 'import', ?, ?)`
    );

    // 2026-12-13：2 条活跃/已发布（douyin/zhihu）+ 2 条已归档 idea（bilibili/xhs_note，归档不应进入排期篇数与色点）
    ins.run('wk_01M9W334000000000000013A1', 'ledger:13a1', 'douyin', '12-13 活跃发布1', 'published', '2026-12-13', now, 'green', 0, '', null, now, now);
    ins.run('wk_01M9W334000000000000013A2', 'ledger:13a2', 'zhihu_article', '12-13 活跃发布2', 'published', '2026-12-13', now, 'green', 0, '', null, now, now);
    ins.run('wk_01M9W334000000000000013I1', 'ledger:13i1', 'bilibili', '12-13 已归档选题1', 'idea', '2026-12-13', null, 'green', 1, '取消选题', now, now, now);
    ins.run('wk_01M9W334000000000000013I2', 'ledger:13i2', 'xhs_note', '12-13 已归档选题2', 'idea', '2026-12-13', null, 'green', 1, '取消选题', now, now, now);

    // 2026-12-15：1 条活跃已发（channels）+ 1 条已上线历史留档（douyin，应保留！）+ 1 条与线上 wk_01M9WJK3WZZCSQ931ZSDMD8VGR 同形态归档旧占位（wechat_mp，应排除！）
    ins.run('wk_01M9W334000000000000015A1', 'ledger:15a1', 'channels', '12-15 真实视频号', 'published', '2026-12-15', now, 'green', 0, '', null, now, now);
    ins.run('wk_01M9W334000000000000015P1', 'ledger:15p1', 'douyin', '12-15 历史已上线留档', 'published', '2026-12-15', now, 'red', 1, '历史上线留档', now, now, now);
    ins.run('wk_01M9W334000000000000015O1', 'ledger:15o1', 'wechat_mp', '12-15 归档旧红灯占位', 'drafting', '2026-12-15', null, 'red', 1, '旧台账重复占位', now, now, now);

    // 2026-12-16（今日）：1 条活跃待发（xhs_note）+ 1 条今日归档旧占位（bilibili）+ 1 条今日归档 idea（wechat_mp）
    ins.run('wk_01M9W334000000000000016A1', 'ledger:16a1', 'xhs_note', '12-16 今日活跃小红书', 'awaiting_publish', '2026-12-16', null, 'green', 0, '', null, now, now);
    ins.run('wk_01M9W334000000000000016O1', 'ledger:16o1', 'bilibili', '12-16 今日归档占位', 'drafting', '2026-12-16', null, 'red', 1, '旧占位', now, now, now);
    ins.run('wk_01M9W334000000000000016I1', 'ledger:16i1', 'wechat_mp', '12-16 今日归档选题', 'idea', '2026-12-16', null, 'green', 1, '取消选题', now, now, now);

    const admin = await loginRole(port, keys.adminKey);

    // 走真实接口取 overview 所用 /api/works?limit=50&include_archived=1，以及 /api/calendar
    const worksRes = await httpRequest({
      port,
      method: 'GET',
      path: '/api/works?limit=50&include_archived=1',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(worksRes.status, 200);
    assert.equal(worksRes.json.items.length, 10, '含归档参数时应拿到全部 10 条供总览按排期口径过滤');

    const sched = buildOverviewSchedule(worksRes.json.items, '2026-12-16');

    // 逐日与后端 /api/calendar?view=day 对拍：篇数、条目集合、平台色点全部一致
    for (const [ds, expectedIds, excludedPlats] of [
      ['2026-12-13', ['wk_01M9W334000000000000013A1', 'wk_01M9W334000000000000013A2'], ['bilibili', 'xhs_note']],
      ['2026-12-15', ['wk_01M9W334000000000000015A1', 'wk_01M9W334000000000000015P1'], ['wechat_mp']],
      ['2026-12-16', ['wk_01M9W334000000000000016A1'], ['bilibili', 'wechat_mp']],
    ]) {
      const calRes = await httpRequest({
        port,
        method: 'GET',
        path: `/api/calendar?view=day&date=${ds}`,
        headers: { Cookie: admin.cookie },
      });
      assert.equal(calRes.status, 200);
      const calIds = calRes.json.items.map((w) => w.id).sort();
      const calPlats = [...new Set(calRes.json.items.map((w) => familyOf(w.platform)))].sort();
      const ovDay = sched.days.find((d) => d.date === ds);
      assert.ok(ovDay, `总览 4 日排期应包含 ${ds}`);
      const ovIds = ovDay.list.map((w) => w.id).sort();

      assert.deepEqual(ovIds, calIds, `${ds} 总览排期条目必须与 calendar 完全一致`);
      assert.deepEqual(ovIds, [...expectedIds].sort(), `${ds} 应排除归档旧占位与归档 idea、保留已上线历史留档`);
      assert.equal(ovDay.count, calRes.json.items.length, `${ds} 总览篇数必须等于 calendar`);
      assert.deepEqual([...ovDay.allUniqPlats].sort(), calPlats, `${ds} 移动端平台色点必须与 calendar 一致`);
      assert.deepEqual([...ovDay.desktopDots].sort(), calPlats, `${ds} 桌面端平台色点必须与 calendar 一致`);
      for (const badPlat of excludedPlats) {
        assert.equal(ovDay.allUniqPlats.includes(familyOf(badPlat)), false, `${ds} 色点不得包含已归档占位平台 ${badPlat}`);
      }
    }

    // 移动端今日排期列表（驱动「今日已排 N 篇」）只算 1 篇，不含今日归档占位/idea
    assert.equal(sched.todayList.length, 1);
    assert.equal(sched.todayEmpty, false);
    assert.equal(sched.todayList[0].id, 'wk_01M9W334000000000000016A1');

    // 今日若仅有未发布归档记录，移动端今日应判为空档
    const onlyArchivedToday = buildOverviewSchedule(
      [
        { id: 'arch_today_1', platform: 'bilibili', status: 'drafting', plan_date: '2026-12-16', review_archived: true },
        { id: 'arch_today_2', platform: 'wechat_mp', status: 'idea', plan_date: '2026-12-16', review_archived: true },
      ],
      '2026-12-16'
    );
    assert.equal(onlyArchivedToday.todayList.length, 0);
    assert.equal(onlyArchivedToday.todayEmpty, true);
  } finally {
    await env.cleanup();
  }
});

test('W334-2 (P2-1): checkContactRedline 扩展至短句内否定语义，同时严拦真实导流与对抗混合句', () => {
  // 正例：同一短句内的否定提醒必须 pass
  const shouldPass = [
    '无二维码、零二维码、严禁加我微',
    '禁止在封面出现二维码',
    '画面里不要出现二维码',
    '封面中严禁放任何二维码，画面保持干净',
    '请勿在画面里留微信号',
    '结尾不要引导私信领取',
    '画面禁止出现地址栏、二维码',
    '严禁在封面加我微',
    '脚本里不能带微信号，也不能展示二维码',
    '请去掉二维码后再导出',
  ];
  for (const s of shouldPass) {
    assert.equal(checkContactRedline(s, 'channels').status, 'pass', `否定提醒应放行：${s}`);
  }

  // 反例：真实联系方式/导流词、混合句、转折句、营销话术绕过必须 fail
  const shouldFail = [
    '文末扫码识别二维码领模板',
    '评论区私信领取完整资料',
    '无二维码加我微',
    '无二维码可直接私信领取',
    '禁止在封面出现二维码，但正文请加我微领取',
    '禁止在封面出现二维码但是可以加我微',
    '画面里不要出现二维码，扫码加我V进群',
    '不带联系方式，扫码加我V',
    '没有二维码，私信领取',
    '免费领取请扫二维码',
    '零基础也能加我微领取教程',
    '无门槛私信领取资料包',
    '不要犹豫扫二维码进群',
    '避免错过私信领取福利',
  ];
  for (const s of shouldFail) {
    assert.equal(checkContactRedline(s, 'channels').status, 'fail', `真实导流/混合句必须拦截：${s}`);
  }
});

test('W334-3 (P2-2): stripDraftEditorialNotes 精确剥离内部视觉/封面 Brief，不误剥正文含「视觉…Brief」小节', () => {
  const md = [
    '## 一、视觉配图 Brief',
    '内部交付提醒：禁止二维码。',
    '## 二、给视觉的 6:7 视频号专属封面 Brief',
    '内部封面说明：无二维码、零售价。',
    '## 三、视觉风格与口播 Brief 定稿',
    '这是面向读者的正文小节，如果误写扫码识别二维码领资料必须被拦截。',
    '## 四、视觉表达如何做好 Brief 沟通',
    '这段正文介绍如何写清晰的需求说明，也必须完整保留参与合规扫描。',
  ].join('\n');

  const stripped = stripDraftEditorialNotes(md);
  assert.equal(stripped.includes('视觉配图 Brief'), false, '内部「视觉配图 Brief」节应剥离');
  assert.equal(stripped.includes('6:7 视频号专属封面 Brief'), false, '内部「封面 Brief」节应剥离');
  assert.equal(stripped.includes('视觉风格与口播 Brief 定稿'), true, '正文小节「视觉风格与口播 Brief 定稿」绝不得被误剥');
  assert.equal(stripped.includes('视觉表达如何做好 Brief 沟通'), true, '正文小节「视觉表达如何做好 Brief 沟通」绝不得被误剥');
  assert.equal(checkContactRedline(stripped, 'channels').status, 'fail', '被保留的正文小节中的真实违规词必须被红线检出');
});

test('W334-4 (P2-4): GET /api/works 默认排除已归档记录（含 level=red / compliance_level=red），显式 include_archived 才放行', async () => {
  const env = await createTestEnv();
  try {
    const { port, keys, app } = env;
    const db = app.ctx.db;
    const now = Date.now();
    db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, published_at, compliance_level, review_archived, review_note, review_archived_at, version, created_by, created_at, updated_at)
       VALUES
       ('wk_01M9W334API00000000000R1', 'ledger:api_red_active', 'douyin', 'C', '活跃待修红灯', 'drafting', '2026-12-16', NULL, 'red', 0, '', NULL, 1, 'import', ?, ?),
       ('wk_01M9W334API00000000000R2', 'ledger:api_red_arch', 'channels', 'C', '已归档旧占位红灯', 'drafting', '2026-12-15', NULL, 'red', 1, '旧占位归档', ?, 1, 'import', ?, ?),
       ('wk_01M9W334API00000000000G1', 'ledger:api_grn_arch', 'bilibili', 'B', '已归档历史绿灯', 'published', '2026-12-14', ?, 'green', 1, '历史留档', ?, 1, 'import', ?, ?)`
    ).run(now, now, now, now, now, now, now, now, now);

    const admin = await loginRole(port, keys.adminKey);
    const botHeaders = { Authorization: `Bearer ${keys.botKey}`, 'X-Bot-Name': env.cfg.bot_names[0] };

    // 1. 默认 GET /api/works 排除已归档
    const defRes = await httpRequest({ port, method: 'GET', path: '/api/works', headers: { Cookie: admin.cookie } });
    assert.equal(defRes.status, 200);
    assert.equal(defRes.json.include_archived, false);
    assert.deepEqual(defRes.json.items.map((w) => w.id), ['wk_01M9W334API00000000000R1']);
    assert.equal(defRes.json.total, 1);

    // 2. ?level=red 与 ?compliance_level=red（浏览器态 & Bot 态）均绝不返回已归档红灯
    for (const qPath of ['/api/works?level=red', '/api/works?compliance_level=red']) {
      const rBrowser = await httpRequest({ port, method: 'GET', path: qPath, headers: { Cookie: admin.cookie } });
      assert.equal(rBrowser.status, 200);
      assert.deepEqual(rBrowser.json.items.map((w) => w.id), ['wk_01M9W334API00000000000R1'], `${qPath} 不得捞出已归档红灯`);

      const rBot = await httpRequest({ port, method: 'GET', path: qPath, headers: botHeaders });
      assert.equal(rBot.status, 200);
      assert.deepEqual(rBot.json.items.map((w) => w.id), ['wk_01M9W334API00000000000R1'], `Bot 调 ${qPath} 不得捞出已归档红灯`);
    }

    // 3. 显式 include_archived=1 / includeArchived=1 才返回全部
    const inc1 = await httpRequest({ port, method: 'GET', path: '/api/works?level=red&include_archived=1', headers: { Cookie: admin.cookie } });
    assert.equal(inc1.status, 200);
    assert.equal(inc1.json.include_archived, true);
    assert.equal(inc1.json.items.length, 2);

    const incCamel = await httpRequest({ port, method: 'GET', path: '/api/works?includeArchived=1', headers: { Cookie: admin.cookie } });
    assert.equal(incCamel.status, 200);
    assert.equal(incCamel.json.items.length, 3);

    // 4. include_archived=only 仅看已归档；非法值 400
    const onlyArch = await httpRequest({ port, method: 'GET', path: '/api/works?include_archived=only', headers: { Cookie: admin.cookie } });
    assert.equal(onlyArch.status, 200);
    assert.equal(onlyArch.json.items.length, 2);
    assert.ok(onlyArch.json.items.every((w) => w.review_archived === true));

    const badVal = await httpRequest({ port, method: 'GET', path: '/api/works?include_archived=bogus', headers: { Cookie: admin.cookie } });
    assert.equal(badVal.status, 400);
  } finally {
    await env.cleanup();
  }
});

test('W334-5 (P2-3): isSafeLedgerOrphanCandidate 校验占位特征防误归档真实待发作品 + 显式选项 + help 文案锁定', async () => {
  const env = await createTestEnv();
  try {
    const { tmpDir, cfg, app } = env;
    const db = app.ctx.db;
    const copyAbs = path.join(cfg.asset_root, '文案稿', 'real-draft.md');
    fs.mkdirSync(path.dirname(copyAbs), { recursive: true });
    fs.writeFileSync(copyAbs, '# 真实已写好的文案\n', 'utf8');

    const ledgerPath = path.join(tmpDir, 'ledger-placeholder-guard.md');
    fs.writeFileSync(
      ledgerPath,
      makeLedgerMd([
        '| 2026-12-15 | 抖音 | B端 | 真实草稿就绪待发作品 | - | 草稿就绪 | 勿误归档 |',
        '| 2026-12-15 | B站 | C端 | 真实已设定时作品 | - | 定时发表 2026-12-15 20:00 | 勿误归档 |',
        '| 2026-12-15 | 小红书（图文） | C端 | 已有文案成稿作品 | `文案稿/real-draft.md` | 待补素材 | 已有成稿 |',
        '| 2026-12-15 | 微信视频号 | C端 | 真正空占位待清记录 | - | 待补素材 | 仅占位 |',
        '| 2026-12-15 | 微信公众号 | B端 | 留存锚点记录 | - | 已发布 | `2026-12-15 12:00` 发布 |',
      ]),
      'utf8'
    );
    const r1 = importLedger(db, cfg, { sourcePath: ledgerPath });
    const [readyId, awaitId, withCopyId, emptyPlaceholderId, anchorId] = r1.created_ids;

    // 验证 isSafeLedgerOrphanCandidate 对真实待发/已成稿的精确拒因
    assert.equal(isSafeLedgerOrphanCandidate(db, db.prepare('SELECT * FROM works WHERE id = ?').get(readyId)).reason, 'active_ready_or_scheduled');
    assert.equal(isSafeLedgerOrphanCandidate(db, db.prepare('SELECT * FROM works WHERE id = ?').get(awaitId)).reason, 'active_ready_or_scheduled');
    assert.equal(isSafeLedgerOrphanCandidate(db, db.prepare('SELECT * FROM works WHERE id = ?').get(withCopyId)).reason, 'has_produced_assets');
    assert.equal(isSafeLedgerOrphanCandidate(db, db.prepare('SELECT * FROM works WHERE id = ?').get(emptyPlaceholderId)).eligible, true);

    // 模拟台账删掉前 4 行只保留 anchorId：默认导入只软归档真正的空占位，3 条真实待发/已成稿全部保留
    fs.writeFileSync(
      ledgerPath,
      makeLedgerMd(['| 2026-12-15 | 微信公众号 | B端 | 留存锚点记录 | - | 已发布 | `2026-12-15 12:00` 发布 |']),
      'utf8'
    );
    const rDefault = importLedger(db, cfg, { sourcePath: ledgerPath });
    assert.deepEqual(rDefault.archived_ids, [emptyPlaceholderId], '默认仅软归档无成稿素材的草稿/选题空占位');
    for (const protectedId of [readyId, awaitId, withCopyId]) {
      assert.ok(rDefault.orphan_skipped_ids.includes(protectedId), `${protectedId} 必须跳过归档`);
      assert.equal(db.prepare('SELECT review_archived FROM works WHERE id = ?').get(protectedId).review_archived, 0);
    }
    assert.equal(db.prepare('SELECT review_archived FROM works WHERE id = ?').get(anchorId).review_archived, 0);

    // 显式传 archiveNonPlaceholder: true 时才放开归档未派单未改写的非占位删行
    const rExplicit = importLedger(db, cfg, { sourcePath: ledgerPath, archiveNonPlaceholder: true });
    assert.deepEqual([...rExplicit.archived_ids].sort(), [readyId, awaitId, withCopyId].sort());

    // help 文案锁定：明确说明台账删行保护与占位软归档规则（若用户在增量升级中手改了 help.js 进 conflicts 则豁免静态文案断言）
    if (!isUpgradeConflictPath('public/components/help.js')) {
      const kpiHelpText = HELP_COPY.worksKpis.sections.map((s) => s.join(' ')).join('\n');
      const archHelpText = HELP_COPY.reviewArchive.sections.map((s) => s.join(' ')).join('\n');
      assert.match(kpiHelpText, /台账删行保护/);
      assert.match(kpiHelpText, /不会自动归档/);
      assert.match(archHelpText, /无正文\/视频素材|无成稿/);
    }
  } finally {
    await env.cleanup();
  }
});

test('W334-6 (隔离): createTestEnv 默认 asset_root 严格位于 os.tmpdir() 且绝不继承真实项目素材目录', async () => {
  const env = await createTestEnv();
  try {
    const realTmp = fs.realpathSync(os.tmpdir());
    const realAssetRoot = fs.realpathSync(env.cfg.asset_root);
    assert.ok(
      realAssetRoot === realTmp || realAssetRoot.startsWith(realTmp + path.sep),
      `测试 asset_root 必须位于系统临时目录内，实得：${realAssetRoot}（tmpdir=${realTmp}）`
    );
    assert.equal(env.cfg.sources.ledger, '', '默认测试环境不得继承真实台账路径');
    assert.equal(env.cfg.sources.question_pool, '', '默认测试环境不得继承真实问题池路径');

    // 显式传 assetRoot 选项时允许覆写
    const customDir = path.join(env.tmpDir, 'custom-assets');
    fs.mkdirSync(customDir, { recursive: true });
    const envCustom = await createTestEnv({ assetRoot: customDir });
    try {
      assert.equal(fs.realpathSync(envCustom.cfg.asset_root), fs.realpathSync(customDir));
    } finally {
      await envCustom.cleanup();
    }
  } finally {
    await env.cleanup();
  }
});
