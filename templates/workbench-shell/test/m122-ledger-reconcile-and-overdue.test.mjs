import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import {
  exportLedger,
  importLedger,
  mapPlatform,
  readLedgerReconcileState,
} from '../src/importers/ledger.mjs';
import {
  evaluateWorkLedgerMatch,
  extractLedgerEntries,
  matchWorkAgainstLedgerEntries,
} from '../src/importers/ledger-reconcile.mjs';
import { isOverdueWork } from '../src/api/overview.mjs';
import { runDailySettlement } from '../src/lib/publish-detect.mjs';
import { formatReconcileSuggestionMeta, overdueDaysOfWork } from '../public/components/format.js';
import { partitionWorksBuckets } from '../public/views/works.js';
import { AutoSyncWorker, computeSourceFingerprints, writeAutoSyncState } from '../src/lib/auto-sync.mjs';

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

test('W406-1: 正向基线（并入次条转已发 / 无保护空占位有替代才作废 / 明确取消作废 / 在产与历史保护）与幂等性', async () => {
  const env = await createTestEnv();
  try {
    const { tmpDir, cfg, app, port, keys } = env;
    const db = app.ctx.db;
    const now = Date.now();
    const today = '2026-12-16';

    const ins = db.prepare(
      `INSERT INTO works(
        id, ext_key, platform, line, title, status, status_raw, plan_date, published_at,
        url, notes_raw, compliance_level, review_archived, dispatched_at, dispatched_to,
        version, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'green', 0, ?, ?, ?, ?, ?, ?)`
    );

    // 夹具 A：前日长文单篇草稿（被并入次日双图文次条并发布）
    const mergedId = 'wk_01M9W406000000000000000A1';
    ins.run(
      mergedId,
      'sched-2026-12-15-wechat-mp',
      'wechat_mp',
      'B',
      '示例选题甲：多渠道排期与同步标准操作演示',
      'awaiting_publish',
      '待人工发布',
      '2026-12-15',
      null,
      null,
      '原备注：12-15 草稿箱已预填',
      now,
      'copywriter',
      5,
      'bot_editor',
      now - 86400_000,
      now - 3600_000
    );

    // 夹具 B1：前日未派单 v1 无成稿空占位 + 同槽位有已发布替代 → 允许自动作废
    const replacedPlaceholderId = 'wk_01M9W406000000000000000B1';
    ins.run(
      replacedPlaceholderId,
      'sched-2026-12-15-channels',
      'channels',
      'B',
      '示例旧占位：周排期初稿占位乙',
      'drafting',
      '',
      '2026-12-15',
      null,
      null,
      '初始占位',
      null,
      null,
      1,
      'growth',
      now - 86400_000,
      now - 3600_000
    );

    // 夹具 B2：前日未派单 v1 无成稿空占位 + 作品带明确取消标记 → 允许自动作废
    const canceledPlaceholderId = 'wk_01M9W406000000000000000B2';
    ins.run(
      canceledPlaceholderId,
      'sched-2026-12-15-xhs-cancel',
      'xhs_note',
      'C',
      '示例旧占位：临时放弃选题丙',
      'drafting',
      '已取消',
      '2026-12-15',
      null,
      null,
      '运营确认取消发布',
      null,
      null,
      1,
      'growth',
      now - 86400_000,
      now - 3600_000
    );

    // 夹具 C1：前日仍在台账里的 drafting 稿 → 保留且计逾期
    const inLedgerDraftId = 'wk_01M9W406000000000000000C1';
    ins.run(
      inLedgerDraftId,
      'sched-2026-12-15-douyin-rework',
      'douyin',
      'B',
      '示例选题丁：音频重录后二次复检流程',
      'drafting',
      '制作中',
      '2026-12-15',
      null,
      null,
      '重做中',
      now,
      'video',
      3,
      'growth',
      now - 86400_000,
      now - 3600_000
    );

    // 夹具 C2/C3：当日与明日尚未入账在产稿 → 绝不误伤
    const todayDraftId = 'wk_01M9W406000000000000000C2';
    ins.run(
      todayDraftId,
      'sched-2026-12-16-bilibili',
      'bilibili',
      'C',
      '示例选题戊：当日早班在产示范视频',
      'drafting',
      '',
      '2026-12-16',
      null,
      null,
      '',
      now,
      'video',
      4,
      'growth',
      now - 3600_000,
      now - 1800_000
    );

    const futureId = 'wk_01M9W406000000000000000C3';
    ins.run(
      futureId,
      'sched-2026-12-17-xhs-note',
      'xhs_note',
      'C',
      '示例选题己：次日待排图文示范稿',
      'drafting',
      '',
      '2026-12-17',
      null,
      null,
      '',
      now,
      'copywriter',
      2,
      'growth',
      now - 1800_000,
      now - 1800_000
    );

    // 夹具 D：已上线历史作品 → 纹丝不动
    const liveHistUpdatedAt = now - 7200_000;
    const liveHistId = 'wk_01M9W406000000000000000D1';
    ins.run(
      liveHistId,
      'sched-2026-12-15-xhs-video',
      'xhs_video',
      'C',
      '示例历史稿：已发布示范条目庚',
      'published',
      '已发布（自动确认）',
      '2026-12-15',
      now - 43200_000,
      'https://www.xiaohongshu.com/explore/sample_hist_001',
      '历史已发布备注不动',
      now,
      'video',
      6,
      'bot_editor',
      now - 86400_000,
      liveHistUpdatedAt
    );

    const ledgerPath = path.join(tmpDir, 'content-ledger.md');
    fs.writeFileSync(
      ledgerPath,
      makeLedgerMd([
        '| 2026-12-15 | 微信视频号 | C端+B端 | 示例替代稿：同槽位已发布新视频 | - | 已发布 | `2026-12-15 18:23` 发布 |',
        '| 2026-12-15 | 抖音 | B端 | 示例选题丁：音频重录后二次复检流程 | - | 制作中（重做音频） | 12-16 复审中 |',
        '| 2026-12-16 | 微信公众号 | C端+B端 | 头条：示例主推文章：团队流程复用笔记 / 次条：示例选题甲：多渠道排期与同步标准操作演示 | - | 已发布 | 正式链接：头条 `https://mp.weixin.qq.com/s/SAMPLE_HEAD_01`（`2026-12-16 11:36` 发表·原创）、次条 `https://mp.weixin.qq.com/s/SAMPLE_SUB_02`（`2026-12-16 11:36` 发表·原创） |',
        '| 2026-12-16 | B站 | C端+B端 | 示例同日他稿：另一批次待发布视频 | - | 草稿就绪，待你点发布 | 验真完成 |',
        '| 2026-12-15 | 知乎 | - | 本周无额外排期说明 | - | 无需补稿 | 信息性说明行不得阻断对账 |',
      ]),
      'utf8'
    );

    // dryRun：预告准确但零写入
    const dry = importLedger(db, cfg, { sourcePath: ledgerPath, dryRun: true, todayStr: today });
    assert.equal(dry.parse_failed, false);
    assert.equal(dry.reconcile.updated, 1);
    assert.deepEqual(dry.reconcile.updated_ids, [mergedId]);
    assert.equal(dry.reconcile.voided, 2);
    assert.deepEqual(dry.reconcile.voided_ids.sort(), [replacedPlaceholderId, canceledPlaceholderId].sort());
    assert.equal(db.prepare('SELECT status FROM works WHERE id = ?').get(mergedId).status, 'awaiting_publish');
    assert.equal(db.prepare('SELECT review_archived FROM works WHERE id = ?').get(replacedPlaceholderId).review_archived, 0);
    assert.equal(readLedgerReconcileState(db), null);

    // 正式导入 + 自动对账
    const r1 = importLedger(db, cfg, { sourcePath: ledgerPath, todayStr: today });
    assert.equal(r1.parse_failed, false);
    assert.equal(r1.reconcile.updated, 1);
    assert.equal(r1.reconcile.voided, 2);

    const rowA = db.prepare('SELECT * FROM works WHERE id = ?').get(mergedId);
    assert.equal(rowA.status, 'published');
    assert.equal(rowA.url, 'https://mp.weixin.qq.com/s/SAMPLE_SUB_02');
    assert.equal(rowA.published_at, Date.parse('2026-12-16T11:36:00+08:00'));
    assert.ok(rowA.notes_raw.includes('原备注：12-15 草稿箱已预填'));
    assert.equal(isOverdueWork(rowA, today), false);

    const rowB1 = db.prepare('SELECT * FROM works WHERE id = ?').get(replacedPlaceholderId);
    assert.equal(rowB1.review_archived, 1);
    assert.match(rowB1.review_note, /同槽位已有已发布替代记录/);

    const rowB2 = db.prepare('SELECT * FROM works WHERE id = ?').get(canceledPlaceholderId);
    assert.equal(rowB2.review_archived, 1);
    assert.match(rowB2.review_note, /存在明确取消\/替换标记/);

    const rowC1 = db.prepare('SELECT * FROM works WHERE id = ?').get(inLedgerDraftId);
    assert.equal(rowC1.review_archived, 0);
    assert.equal(isOverdueWork(rowC1, today), true);

    const rowC2 = db.prepare('SELECT * FROM works WHERE id = ?').get(todayDraftId);
    const rowC3 = db.prepare('SELECT * FROM works WHERE id = ?').get(futureId);
    assert.equal(rowC2.review_archived, 0);
    assert.equal(rowC3.review_archived, 0);

    const rowD = db.prepare('SELECT * FROM works WHERE id = ?').get(liveHistId);
    assert.equal(rowD.updated_at, liveHistUpdatedAt);
    assert.equal(rowD.url, 'https://www.xiaohongshu.com/explore/sample_hist_001');

    // API 与前端分桶验证
    const admin = await loginRole(port, keys.adminKey);
    const worksRes = await httpRequest({
      port,
      method: 'GET',
      path: '/api/works?limit=100&include_archived=1',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(worksRes.status, 200);
    const part = partitionWorksBuckets(worksRes.json.items, today);
    assert.equal(part.overdueItems.some((w) => w.id === mergedId || w.id === replacedPlaceholderId), false);
    assert.equal(part.overdueItems.some((w) => w.id === inLedgerDraftId), true);

    const autoRes = await httpRequest({
      port,
      method: 'GET',
      path: '/api/ops/automation',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(autoRes.status, 200);
    assert.equal(autoRes.json.ledger_reconcile.updated, 1);
    assert.equal(autoRes.json.ledger_reconcile.voided, 2);
    assert.equal(autoRes.json.ledger_reconcile.reconcile_date, today);

    // 二次导入严格幂等
    const notesAfterFirst = rowA.notes_raw;
    const r2 = importLedger(db, cfg, { sourcePath: ledgerPath, todayStr: today });
    assert.equal(r2.reconcile.updated, 0);
    assert.equal(r2.reconcile.voided, 0);
    assert.equal(db.prepare('SELECT notes_raw FROM works WHERE id = ?').get(mergedId).notes_raw, notesAfterFirst);

    // 导出不复活已作废占位、不重复输出已并入次条的记录
    const exp = exportLedger(db, cfg, { writeSource: false, sourcePath: ledgerPath });
    const exportedText = fs.readFileSync(exp.path, 'utf8');
    assert.equal(exportedText.includes('示例旧占位：周排期初稿占位乙'), false);
    assert.equal((exportedText.match(/示例选题甲：多渠道排期与同步标准操作演示/g) || []).length, 1);
  } finally {
    await env.cleanup();
  }
});

test('W406-2 (P0-1): 缺行本身不作废 + 在产硬保护（awaiting_publish/素材/已派单/version>1）即使有替代也不作废 + 开关可禁用作废', async () => {
  const env = await createTestEnv();
  try {
    const { tmpDir, cfg, app } = env;
    const db = app.ctx.db;
    const now = Date.now();
    const today = '2026-12-16';

    const ins = db.prepare(
      `INSERT INTO works(
        id, ext_key, platform, line, title, status, plan_date,
        video_path, copy_path, dispatched_at, dispatched_to,
        version, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, 'B', ?, ?, '2026-12-15', ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    // 1) 真实在产 bot 稿：awaiting_publish + 视频/文案素材 + 已派单 + version=5，同平台无替代
    const activeNoRepId = 'wk_01M9W40600000000000000P01';
    ins.run(
      activeNoRepId,
      'sched-2026-12-15-channels-real',
      'channels',
      '示例在产稿一：无替代视频成片',
      'awaiting_publish',
      '视频成片/demo-real-01.mp4',
      '文案稿/demo-real-01.md',
      now,
      'video',
      5,
      'video',
      now - 86400_000,
      now - 3600_000
    );

    // 2) 真实在产 bot 稿：已派单 + version=4，即使同槽位存在已发布替代也绝不自动作废
    const activeWithRepId = 'wk_01M9W40600000000000000P02';
    ins.run(
      activeWithRepId,
      'sched-2026-12-15-douyin-real',
      'douyin',
      '示例在产稿二：同槽位有替代但已派单',
      'drafting',
      null,
      '文案稿/demo-real-02.md',
      now,
      'video',
      4,
      'growth',
      now - 86400_000,
      now - 3600_000
    );

    // 3) 未派单 v1 空占位，但同槽位无任何已发布替代且无取消标记 → 缺行本身不作废
    const unreplacedPlaceholderId = 'wk_01M9W40600000000000000P03';
    ins.run(
      unreplacedPlaceholderId,
      'sched-2026-12-15-bili-empty',
      'bilibili',
      '示例空占位三：无替代不应作废',
      'drafting',
      null,
      null,
      null,
      null,
      1,
      'growth',
      now - 86400_000,
      now - 3600_000
    );

    // 4) 未派单 v1 空占位，且同槽位（douyin 12-15）有已发布替代 → 仅此条可作废
    const eligiblePlaceholderId = 'wk_01M9W40600000000000000P04';
    ins.run(
      eligiblePlaceholderId,
      'sched-2026-12-15-douyin-empty',
      'douyin',
      '示例空占位四：有替代可作废',
      'drafting',
      null,
      null,
      null,
      null,
      1,
      'growth',
      now - 86400_000,
      now - 3600_000
    );

    const ledgerPath = path.join(tmpDir, 'ledger-p01.md');
    fs.writeFileSync(
      ledgerPath,
      makeLedgerMd([
        '| 2026-12-15 | 抖音 | B端 | 示例已发替代稿：同槽位实际发布作品 | - | 已发布 | `2026-12-15 19:00` 发布 |',
        '| 2026-12-16 | 知乎 | B端 | 示例无关当日行：测试上下文锚点 | - | 草稿就绪 | 正常 |',
      ]),
      'utf8'
    );

    // 先验证配置开关 reconcile.autoVoid=false 时全部不作废（只报缺账）
    const disabledRes = importLedger(db, { ...cfg, reconcile: { autoVoid: false } }, {
      sourcePath: ledgerPath,
      dryRun: true,
      todayStr: today,
    });
    assert.equal(disabledRes.reconcile.voided, 0);
    assert.equal(disabledRes.reconcile.void_blocked, true);
    assert.equal(disabledRes.reconcile.void_blocked_reason, 'config_disabled');

    // 正常启用对账后：只有 eligiblePlaceholderId 被作废，其余 3 条全部保留且标记 ledger_missing=true
    const res = importLedger(db, cfg, { sourcePath: ledgerPath, todayStr: today });
    assert.deepEqual(res.reconcile.voided_ids, [eligiblePlaceholderId]);
    assert.equal(res.reconcile.voided, 1);

    for (const id of [activeNoRepId, activeWithRepId, unreplacedPlaceholderId]) {
      const row = db.prepare('SELECT review_archived, ledger_cells_json FROM works WHERE id = ?').get(id);
      assert.equal(row.review_archived, 0, `${id} 严禁被自动作废`);
      const cells = JSON.parse(row.ledger_cells_json || '{}');
      assert.equal(cells.ledger_missing, true, `${id} 应标记 ledger_missing=true 提示待核缺账`);
      const voidAudit = db
        .prepare("SELECT 1 FROM audit_logs WHERE action = 'auto_reconcile_works' AND target_id = ? AND detail_json LIKE '%voided_missing%'")
        .get(id);
      assert.equal(voidAudit, undefined, `${id} 不得出现 voided_missing 审计`);
    }

    const voidedRow = db.prepare('SELECT review_archived FROM works WHERE id = ?').get(eligiblePlaceholderId);
    assert.equal(voidedRow.review_archived, 1);
  } finally {
    await env.cleanup();
  }
});

test('W406-3 (P0-2): 台账存在错平台/坏日期/空标题/损坏 UTF-8 编码时失败关闭，零作废零归档并明确告警', async () => {
  const env = await createTestEnv();
  try {
    const { tmpDir, cfg, app } = env;
    const db = app.ctx.db;
    const now = Date.now();
    const today = '2026-12-16';

    // 预置两条无保护空占位（一条非 ledger，一条 ledger 导入）—— 若不失败关闭，同槽位已发布替代或删行会立刻把它们作废/归档
    const botPlaceholderId = 'wk_01M9W40600000000000000P21';
    db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, version, created_by, created_at, updated_at)
       VALUES (?, 'sched-2026-12-15-xhs-p02', 'xhs_note', 'C', '示例待核稿：错行时不得误作废', 'drafting', '2026-12-15', 1, 'growth', ?, ?)`
    ).run(botPlaceholderId, now, now);

    const ledgerPath = path.join(tmpDir, 'ledger-p02.md');
    fs.writeFileSync(
      ledgerPath,
      makeLedgerMd([
        '| 2026-12-15 | 抖音 | B端 | 示例历史台账占位：坏行时不得走孤儿归档 | - | 待制作 | 初始 |',
      ]),
      'utf8'
    );
    const seedImp = importLedger(db, cfg, { sourcePath: ledgerPath, todayStr: '2026-12-15' });
    const ledgerPlaceholderId = seedImp.created_ids[0];

    const badCases = [
      {
        name: '错平台名',
        kind: 'unmapped_platform',
        rows: [
          '| 2026-12-15 | 小红书图文（错平台名） | C端 | 示例待核稿：错行时不得误作废 | - | 待制作 | 错写平台 |',
          '| 2026-12-15 | 小红书（图文） | C端 | 示例同槽位已发布行 | - | 已发布 | `2026-12-15 18:00` 发布 |',
        ],
      },
      {
        name: '非法日历日期',
        kind: 'invalid_date',
        rows: [
          '| 2026-02-30 | 小红书（图文） | C端 | 示例待核稿：错行时不得误作废 | - | 待制作 | 非法日期 |',
          '| 2026-12-15 | 小红书（图文） | C端 | 示例同槽位已发布行 | - | 已发布 | `2026-12-15 18:00` 发布 |',
        ],
      },
      {
        name: '空标题坏行',
        kind: 'empty_title',
        rows: [
          '| 2026-12-15 | 小红书（图文） | C端 |   | - | 待制作 | 漏写标题 |',
          '| 2026-12-15 | 小红书（图文） | C端 | 示例同槽位已发布行 | - | 已发布 | `2026-12-15 18:00` 发布 |',
        ],
      },
    ];

    for (const c of badCases) {
      fs.writeFileSync(ledgerPath, makeLedgerMd(c.rows), 'utf8');
      const rep = importLedger(db, cfg, { sourcePath: ledgerPath, todayStr: today });
      assert.equal(rep.parse_failed, true, `${c.name} 必须标记 parse_failed=true`);
      assert.ok(rep.parse_errors.some((e) => e.kind === c.kind), `${c.name} 必须上报 ${c.kind}`);
      assert.equal(rep.reconcile.voided, 0, `${c.name} 禁止自动作废`);
      assert.equal(rep.reconcile.void_blocked, true);
      assert.equal(rep.reconcile.void_blocked_reason, 'parse_errors');
      assert.equal(rep.archived, 0, `${c.name} 禁止 W328 旧占位归档`);
      assert.ok(
        rep.warnings.some((w) => /台账解析失败\s+\d+\s+行，本次跳过自动作废/.test(w.detail)),
        `${c.name} 必须返回明确告警`
      );
      assert.equal(db.prepare('SELECT review_archived FROM works WHERE id = ?').get(botPlaceholderId).review_archived, 0);
      assert.equal(db.prepare('SELECT review_archived FROM works WHERE id = ?').get(ledgerPlaceholderId).review_archived, 0);
    }

    // 4) 损坏 UTF-8 / GBK 非法字节序列 → 失败关闭，零导入零作废
    const badBytes = Buffer.concat([Buffer.from('# 台账\n', 'utf8'), Buffer.from([0x80, 0xfe, 0xff, 0xc0, 0xaf])]);
    fs.writeFileSync(ledgerPath, badBytes);
    const encRep = importLedger(db, cfg, { sourcePath: ledgerPath, todayStr: today });
    assert.equal(encRep.parse_failed, true);
    assert.equal(encRep.parse_errors[0].kind, 'encoding_error');
    assert.equal(encRep.reconcile.void_blocked, true);
    assert.equal(encRep.reconcile.void_blocked_reason, 'encoding_error');
    assert.equal(encRep.reconcile.voided, 0);
    assert.equal(encRep.created, 0);
    assert.equal(db.prepare('SELECT review_archived FROM works WHERE id = ?').get(botPlaceholderId).review_archived, 0);
  } finally {
    await env.cleanup();
  }
});

test('W406-4 (P0-3): 日更/连载标题、历史前推(dayDiff<0)、纯模糊匹配、多候选歧义与一对一冲突均不得自动标 published', async () => {
  const env = await createTestEnv();
  try {
    const { tmpDir, cfg, app } = env;
    const db = app.ctx.db;
    const now = Date.now();
    const today = '2026-12-17';

    const ins = db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, version, created_by, created_at, updated_at)
       VALUES (?, ?, ?, 'C', ?, 'drafting', ?, 2, 'growth', ?, ?)`
    );

    // 反例 1：不同日期的日更系列标题（AI 早报 12-15 vs 台账 AI 早报 12-16）
    const seriesDateId = 'wk_01M9W40600000000000000P31';
    ins.run(seriesDateId, 'sched-series-1215', 'douyin', 'AI 早报 12-15', '2026-12-15', now, now);

    // 反例 2：同名连载前推（计划 12-17，台账 12-16 已发布 → dayDiff = -1）
    const futureSeriesId = 'wk_01M9W40600000000000000P32';
    ins.run(futureSeriesId, 'sched-series-1217', 'douyin', '每日复盘：示例工具一周实测', '2026-12-17', now, now);

    // 反例 3：纯模糊相似标题（无素材指纹、无 platform_ref）→ 只能产出建议，不得自动转已发
    const fuzzyOnlyId = 'wk_01M9W40600000000000000P33';
    ins.run(fuzzyOnlyId, 'sched-fuzzy-1216', 'bilibili', '示例主题：多平台协同看板实践指南', '2026-12-16', now, now);

    // 反例 4：同日多候选歧义（台账有 2 条同日同平台精确/强候选，禁止自动选边）
    const ambiguousId = 'wk_01M9W40600000000000000P34';
    ins.run(ambiguousId, 'sched-ambig-1216', 'xhs_note', '示例歧义稿：工作流模板演示', '2026-12-16', now, now);

    // 反例 5：一对一防重领（两条待发稿同名，台账只有 1 条已发布 → 最多匹配 1 条，绝不两条同时领同一条）
    const dupOneId = 'wk_01M9W40600000000000000P35';
    const dupTwoId = 'wk_01M9W40600000000000000P36';
    ins.run(dupOneId, 'sched-dup-1', 'zhihu_article', '示例单次发布稿：唯一认领验证', '2026-12-16', now, now);
    ins.run(dupTwoId, 'sched-dup-2', 'zhihu_article', '示例单次发布稿：唯一认领验证', '2026-12-16', now, now);

    const ledgerPath = path.join(tmpDir, 'ledger-p03.md');
    fs.writeFileSync(
      ledgerPath,
      makeLedgerMd([
        '| 2026-12-16 | 抖音 | C端 | AI 早报 12-16 | - | 已发布 | 正式链接：`https://www.douyin.com/video/740000000002`（`2026-12-16 09:00` 发布） |',
        '| 2026-12-16 | 抖音 | C端 | 每日复盘：示例工具一周实测 | - | 已发布 | 正式链接：`https://www.douyin.com/video/740000000003`（`2026-12-16 18:00` 发布） |',
        '| 2026-12-16 | B站 | C端 | 示例主题：多平台协同看板实操教程版 | - | 已发布 | 正式链接：`https://www.bilibili.com/video/BV1SAMPLE001`（`2026-12-16 12:00` 发布） |',
        '| 2026-12-16 | 小红书（图文） | C端 | 头条：示例歧义稿：工作流模板演示 / 次条：示例歧义稿：工作流模板演示 | - | 已发布 | 头条：`https://www.xiaohongshu.com/explore/ambig01` 次条：`https://www.xiaohongshu.com/explore/ambig02` |',
        '| 2026-12-16 | 知乎 | B端 | 示例单次发布稿：唯一认领验证 | - | 已发布 | 正式链接：`https://zhuanlan.zhihu.com/p/99000001`（`2026-12-16 15:00` 发布） |',
      ]),
      'utf8'
    );

    const rep = importLedger(db, cfg, { sourcePath: ledgerPath, todayStr: today });

    // 验证反例 1–4 均未变成 published，且未写入他人链接
    for (const [id, label] of [
      [seriesDateId, '不同日期早报'],
      [futureSeriesId, '未来稿 dayDiff<0'],
      [fuzzyOnlyId, '纯模糊相似'],
      [ambiguousId, '多候选歧义'],
    ]) {
      const row = db.prepare('SELECT status, url, ledger_cells_json FROM works WHERE id = ?').get(id);
      assert.equal(row.status, 'drafting', `${label} 不得自动改为 published`);
      assert.equal(row.url, null, `${label} 不得写入他人链接`);
    }

    // 纯模糊与多候选应留下待确认建议，供界面显示「疑似已发」
    const fuzzyCells = JSON.parse(db.prepare('SELECT ledger_cells_json FROM works WHERE id = ?').get(fuzzyOnlyId).ledger_cells_json);
    assert.ok(fuzzyCells.reconcile_suggestion, '纯模糊匹配应产出 reconcile_suggestion 待确认建议');
    const ambigCells = JSON.parse(db.prepare('SELECT ledger_cells_json FROM works WHERE id = ?').get(ambiguousId).ledger_cells_json);
    assert.equal(ambigCells.reconcile_suggestion?.kind, 'ambiguous', '多候选冲突应产出 ambiguous 建议');

    // 验证一对一认领：两条同名待发稿中仅 1 条被标 published，另一条保持 drafting
    const d1 = db.prepare('SELECT status FROM works WHERE id = ?').get(dupOneId);
    const d2 = db.prepare('SELECT status FROM works WHERE id = ?').get(dupTwoId);
    const pubCnt = [d1, d2].filter((r) => r.status === 'published').length;
    assert.equal(pubCnt, 1, '同一条台账已发布记录最多只能匹配 1 条待发作品');
    assert.equal(rep.reconcile.updated, 1);

    // 单元测试 matchWorkAgainstLedgerEntries 直接校验 dayDiff<0 与日期冲突均返回 null
    const samplePubRow = {
      extKey: 'ledger:test',
      planDate: '2026-12-16',
      platform: 'douyin',
      title: 'AI 早报 12-16',
      status: 'published',
      url: 'https://www.douyin.com/video/740000000002',
      entries: extractLedgerEntries({ title: 'AI 早报 12-16', notesRaw: '', planDate: '2026-12-16', url: null }),
    };
    assert.equal(
      matchWorkAgainstLedgerEntries({ platform: 'douyin', plan_date: '2026-12-15', title: 'AI 早报 12-15' }, [samplePubRow]),
      null
    );
    assert.equal(
      matchWorkAgainstLedgerEntries({ platform: 'douyin', plan_date: '2026-12-17', title: 'AI 早报 12-16' }, [samplePubRow]),
      null
    );
  } finally {
    await env.cleanup();
  }
});

test('W406-5 (P1-1): 手工/受保护缺账稿不隐藏逾期，API/前端/午夜结算三处口径一致，补回台账后自动恢复在账', async () => {
  const env = await createTestEnv();
  try {
    const { tmpDir, cfg, app, port, keys } = env;
    const db = app.ctx.db;
    const now = Date.now();
    const today = '2026-12-16';

    // 1) 前后端逾期函数口径一致：in_ledger=false / ledger_missing=true 的未归档作品依然计逾期
    assert.equal(
      overdueDaysOfWork({ status: 'drafting', plan_date: '2026-12-15', review_archived: false, in_ledger: false, ledger_missing: true }, today),
      1
    );
    assert.equal(
      isOverdueWork({ status: 'drafting', plan_date: '2026-12-15', review_archived: 0, ledger_cells_json: JSON.stringify({ in_ledger: false, ledger_missing: true }) }, today),
      true
    );

    // 2) 手工/admin 过往稿 + 无替代受保护 ledger 稿
    const manualId = 'wk_01M9W4060000000000000P11A';
    db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, version, created_by, created_at, updated_at)
       VALUES (?, 'manual:sample-task', 'douyin', 'B', '示例手工稿：不在台账也要见逾期', 'drafting', '2026-12-15', 1, 'admin', ?, ?)`
    ).run(manualId, now, now);

    const ledgerPath = path.join(tmpDir, 'ledger-p11.md');
    fs.writeFileSync(
      ledgerPath,
      makeLedgerMd([
        '| 2026-12-15 | B站 | B端 | 示例受保护台账稿：有修改无替代 | - | 草稿就绪 | 原始 |',
      ]),
      'utf8'
    );
    const seed = importLedger(db, cfg, { sourcePath: ledgerPath, todayStr: '2026-12-15' });
    const protectedLedgerId = seed.created_ids[0];
    db.prepare('UPDATE works SET version = 2 WHERE id = ?').run(protectedLedgerId);

    // 新台账不含这两条（仅有 12-16 另一行）
    fs.writeFileSync(
      ledgerPath,
      makeLedgerMd([
        '| 2026-12-16 | 知乎 | B端 | 示例今日锚点稿 | - | 草稿就绪 | 正常 |',
      ]),
      'utf8'
    );
    const imp1 = importLedger(db, cfg, { sourcePath: ledgerPath, todayStr: today });
    assert.equal(imp1.reconcile.voided, 0);
    assert.equal(imp1.reconcile.ledger_missing, 2);
    assert.ok(imp1.reconcile.ledger_missing_ids.includes(manualId));
    assert.ok(imp1.reconcile.ledger_missing_ids.includes(protectedLedgerId));

    // 校验 3 处口径一致：isOverdueWork / API + partitionWorksBuckets / runDailySettlement
    const mRow = db.prepare('SELECT * FROM works WHERE id = ?').get(manualId);
    const pRow = db.prepare('SELECT * FROM works WHERE id = ?').get(protectedLedgerId);
    assert.equal(isOverdueWork(mRow, today), true);
    assert.equal(isOverdueWork(pRow, today), true);

    const admin = await loginRole(port, keys.adminKey);
    const worksRes = await httpRequest({
      port,
      method: 'GET',
      path: '/api/works?limit=100&include_archived=1',
      headers: { Cookie: admin.cookie },
    });
    const mApi = worksRes.json.items.find((x) => x.id === manualId);
    const pApi = worksRes.json.items.find((x) => x.id === protectedLedgerId);
    assert.equal(mApi.ledger_missing, true);
    assert.equal(mApi.reconcile_voided, false);
    assert.equal(pApi.ledger_missing, true);

    const buckets = partitionWorksBuckets(worksRes.json.items, today);
    assert.equal(buckets.overdueItems.some((w) => w.id === manualId), true);
    assert.equal(buckets.overdueItems.some((w) => w.id === protectedLedgerId), true);

    const settle = runDailySettlement(app.ctx, { targetDate: '2026-12-15', now: Date.parse('2026-12-16T00:05:00+08:00') });
    assert.equal(settle.total_planned, 2, '午夜结算不得隐藏未归档缺账稿');
    assert.equal(settle.ledger_missing_count, 2);
    assert.equal(settle.unsettled_works.every((u) => u.ledger_missing === true), true);

    // 补回台账后自动清除 ledger_missing 恢复在账
    fs.writeFileSync(
      ledgerPath,
      makeLedgerMd([
        '| 2026-12-15 | 抖音 | B端 | 示例手工稿：不在台账也要见逾期 | - | 待制作 | 已补录 |',
        '| 2026-12-15 | B站 | B端 | 示例受保护台账稿：有修改无替代 | - | 草稿就绪 | 已补录 |',
      ]),
      'utf8'
    );
    importLedger(db, cfg, { sourcePath: ledgerPath, todayStr: today });
    const mAfter = JSON.parse(db.prepare('SELECT ledger_cells_json FROM works WHERE id = ?').get(manualId).ledger_cells_json || '{}');
    const pAfter = JSON.parse(db.prepare('SELECT ledger_cells_json FROM works WHERE id = ?').get(protectedLedgerId).ledger_cells_json || '{}');
    assert.equal(Boolean(mAfter.ledger_missing), false, '补回台账后手工稿应恢复在账');
    assert.equal(Boolean(pAfter.ledger_missing), false, '补回台账后受保护台账稿应恢复在账');
  } finally {
    await env.cleanup();
  }
});

test('W406-6 (P1-2): 旧单篇先经台账导入带 raw_cells、再并入次条发布：导出只出现 1 次且再导入不复活旧行', async () => {
  const env = await createTestEnv();
  try {
    const { tmpDir, cfg, app } = env;
    const db = app.ctx.db;
    const ledgerPath = path.join(tmpDir, 'ledger-p12.md');

    // 第 1 步：12-15 单篇经台账导入（产生带 raw_cells 的 ledger 行）
    fs.writeFileSync(
      ledgerPath,
      makeLedgerMd([
        '| 2026-12-15 | 微信公众号 | B端 | 示例单篇原稿：合并导出防重验证 | - | 草稿就绪 | 12-15 草稿 |',
      ]),
      'utf8'
    );
    const imp1 = importLedger(db, cfg, { sourcePath: ledgerPath, todayStr: '2026-12-15' });
    const origId = imp1.created_ids[0];
    const origBefore = db.prepare('SELECT ledger_cells_json FROM works WHERE id = ?').get(origId);
    assert.ok(Array.isArray(JSON.parse(origBefore.ledger_cells_json).raw_cells), '确认原行带有 raw_cells');

    // 第 2 步：12-16 改为双图文已发布行（次条合并了原单篇）
    fs.writeFileSync(
      ledgerPath,
      makeLedgerMd([
        '| 2026-12-16 | 微信公众号 | B端 | 头条：示例主推文章：双图文头条占位 / 次条：示例单篇原稿：合并导出防重验证 | - | 已发布 | 头条：`https://mp.weixin.qq.com/s/MERGE_HEAD_01` 次条：`https://mp.weixin.qq.com/s/MERGE_SUB_02`（`2026-12-16 11:30` 发布） |',
      ]),
      'utf8'
    );
    const imp2 = importLedger(db, cfg, { sourcePath: ledgerPath, todayStr: '2026-12-16' });
    assert.deepEqual(imp2.reconcile.updated_ids, [origId]);

    // 导出后全文只出现 1 次旧标题，且无 2026-12-15 旧行
    const exp = exportLedger(db, cfg, { writeSource: false, sourcePath: ledgerPath });
    const md = fs.readFileSync(exp.path, 'utf8');
    assert.equal((md.match(/示例单篇原稿：合并导出防重验证/g) || []).length, 1, '合并旧单篇导出时绝不得重复输出');
    assert.equal(md.includes('| 2026-12-15 |'), false, '导出全文不得残留 12-15 旧单篇行');

    // 用导出结果再次导入：不复活旧行，也不新建重复记录
    const imp3 = importLedger(db, cfg, { sourcePath: exp.path, todayStr: '2026-12-16' });
    assert.equal(imp3.created, 0);
    assert.equal(imp3.reconcile.updated, 0);
  } finally {
    await env.cleanup();
  }
});

test('W406-7 (P1-4 & P2-3): 多图文共享素材指纹绝不写入头条链接，单篇素材指纹正例通过，子条缺链留空并告警', async () => {
  const env = await createTestEnv();
  try {
    const { tmpDir, cfg, app } = env;
    const db = app.ctx.db;
    const now = Date.now();
    const today = '2026-12-16';

    fs.mkdirSync(path.join(cfg.asset_root, '文案稿'), { recursive: true });
    fs.writeFileSync(path.join(cfg.asset_root, '文案稿', 'shared-multi.md'), '# 示例共享文稿\n', 'utf8');
    fs.writeFileSync(path.join(cfg.asset_root, '文案稿', 'single-fp.md'), '# 示例单篇文稿\n', 'utf8');
    fs.writeFileSync(path.join(cfg.asset_root, '文案稿', 'missing-url.md'), '# 示例缺链文稿\n', 'utf8');

    const ins = db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, copy_path, version, created_by, created_at, updated_at)
       VALUES (?, ?, ?, 'B', ?, 'awaiting_publish', '2026-12-15', ?, 2, 'bot_editor', ?, ?)`
    );

    // 1) 多图文 + 共享素材 + 次条标题微调 → 必须命中次条 SUB_02，绝不得写头条 HEAD_01
    const subTweakedId = 'wk_01M9W4060000000000000P14A';
    ins.run(subTweakedId, 'sched-p14-sub', 'wechat_mp', '示例副条主题：团队协作手册（修订版）', '文案稿/shared-multi.md', now, now);

    // 2) 多图文 + 共享素材 + 标题无法归属任一子条 → 拒绝自动转已发，绝不得写头条链接
    const unattributedId = 'wk_01M9W4060000000000000P14B';
    ins.run(unattributedId, 'sched-p14-amb', 'wechat_mp', '完全无关的待定标题占位', '文案稿/shared-multi.md', now, now);

    // 3) 单篇行素材指纹正例（标题改写但共享唯一文案路径）→ 正确转已发
    const singleFpId = 'wk_01M9W4060000000000000P14C';
    ins.run(singleFpId, 'sched-p14-single', 'zhihu_article', '示例单篇原拟题：旧标题版本', '文案稿/single-fp.md', now, now);

    // 4) 多图文子条缺少显式次条链接（P2-3）→ 留空 url 并产生告警，绝不借用头条链接或头条时间
    const missingSubUrlId = 'wk_01M9W4060000000000000P23A';
    ins.run(missingSubUrlId, 'sched-p23-nourl', 'wechat_mp', '示例次条缺链稿：独立校验样本', '文案稿/missing-url.md', now, now);

    const ledgerPath = path.join(tmpDir, 'ledger-p14.md');
    fs.writeFileSync(
      ledgerPath,
      makeLedgerMd([
        '| 2026-12-16 | 微信公众号 | B端 | 头条：示例头条主题：全新方向思考 / 次条：示例副条主题：团队协作手册 | `文案稿/shared-multi.md` | 已发布 | 正式链接：头条：`https://mp.weixin.qq.com/s/HEAD_ARTICLE_01`（`2026-12-16 09:00` 发表）、次条：`https://mp.weixin.qq.com/s/SUB_ARTICLE_02`（`2026-12-16 11:36` 发表） |',
        '| 2026-12-16 | 知乎 | B端 | 示例单篇终稿：发布后改名版本 | `文案稿/single-fp.md` | 已发布 | 正式链接：`https://zhuanlan.zhihu.com/p/88000001`（`2026-12-16 14:00` 发布） |',
        '| 2026-12-16 | 微信公众号 | B端 | 头条：示例仅有头条链接 / 次条：示例次条缺链稿：独立校验样本 | `文案稿/missing-url.md` | 已发布 | 正式链接：头条：`https://mp.weixin.qq.com/s/ONLY_HEAD_URL`（`2026-12-16 10:00` 发表） |',
      ]),
      'utf8'
    );

    const rep = importLedger(db, cfg, { sourcePath: ledgerPath, todayStr: today });

    // 验证 1：次条微调命中次条而非头条
    const rSub = db.prepare('SELECT status, status_raw, url, published_at FROM works WHERE id = ?').get(subTweakedId);
    assert.equal(rSub.status, 'published');
    assert.equal(rSub.url, 'https://mp.weixin.qq.com/s/SUB_ARTICLE_02', '多图文共享素材命中次条时严禁写入头条链接');
    assert.equal(rSub.published_at, Date.parse('2026-12-16T11:36:00+08:00'));
    assert.match(rSub.status_raw, /次条/);

    // 验证 2：无法归属任一子条时不自动转已发，不写头条链接
    const rAmb = db.prepare('SELECT status, url FROM works WHERE id = ?').get(unattributedId);
    assert.equal(rAmb.status, 'awaiting_publish');
    assert.equal(rAmb.url, null);

    // 验证 3：单篇素材指纹正例通过
    const rSingle = db.prepare('SELECT status, url FROM works WHERE id = ?').get(singleFpId);
    assert.equal(rSingle.status, 'published');
    assert.equal(rSingle.url, 'https://zhuanlan.zhihu.com/p/88000001');

    // 验证 4：子条缺链/缺独立时间时绝不回退头条链接或头条时间，并记录告警
    const rNoUrl = db.prepare('SELECT status, url, published_at, ledger_cells_json FROM works WHERE id = ?').get(missingSubUrlId);
    assert.equal(rNoUrl.status, 'published');
    assert.equal(rNoUrl.url, null, '子条缺独立链接时不得回退头条链接');
    assert.notEqual(rNoUrl.published_at, Date.parse('2026-12-16T10:00:00+08:00'), '备注存在分标签发布时间时不得把头条时间写给缺时间次条');
    assert.equal(rNoUrl.published_at, Date.parse('2026-12-16T00:00:00+08:00'), '缺独立发布时间按当日 00:00 占位并标明 unknown');
    assert.equal(JSON.parse(rNoUrl.ledger_cells_json || '{}').published_at_unknown, true);
    assert.ok(rep.warnings.some((w) => w.detail.includes('缺少独立链接')), '子条缺链应产出告警');
    assert.ok(rep.warnings.some((w) => w.detail.includes('缺少独立发布时间')), '子条缺独立时间应产出告警');
  } finally {
    await env.cleanup();
  }
});

test('W406-8 (P2-1 / P2-4 / P2-5 & 跨日兜底): 顺延改期归档旧占位、空台账不空转、嵌套事务与跨日自动触发', async () => {
  const env = await createTestEnv();
  try {
    const { tmpDir, cfg, app } = env;
    const db = app.ctx.db;
    const now = Date.now();
    const ledgerPath = path.join(tmpDir, 'ledger-p2.md');

    // 1) P2-1：12-15 无保护台账占位行顺延改期到 12-16（未发布）→ 旧 12-15 行自动归档，仅留 12-16 一条在产
    fs.writeFileSync(
      ledgerPath,
      makeLedgerMd([
        '| 2026-12-15 | 抖音 | B端 | 示例顺延稿：次日改期防重复验证 | - | 待制作 | 原排期 |',
      ]),
      'utf8'
    );
    const imp1 = importLedger(db, cfg, { sourcePath: ledgerPath, todayStr: '2026-12-15' });
    const oldId = imp1.created_ids[0];

    fs.writeFileSync(
      ledgerPath,
      makeLedgerMd([
        '| 2026-12-16 | 抖音 | B端 | 示例顺延稿：次日改期防重复验证 | - | 待制作 | 顺延到 12-16 |',
      ]),
      'utf8'
    );
    const imp2 = importLedger(db, cfg, { sourcePath: ledgerPath, todayStr: '2026-12-16' });
    assert.deepEqual(imp2.reconcile.rescheduled_ids, [oldId]);
    const oldRow = db.prepare('SELECT review_archived, review_note FROM works WHERE id = ?').get(oldId);
    assert.equal(oldRow.review_archived, 1);
    assert.match(oldRow.review_note, /顺延改期至 2026-12-16/);
    const activeSameTitle = db
      .prepare("SELECT id, plan_date FROM works WHERE title = '示例顺延稿：次日改期防重复验证' AND review_archived = 0")
      .all();
    assert.equal(activeSameTitle.length, 1);
    assert.equal(activeSameTitle[0].plan_date, '2026-12-16');

    // 2) P2-5：外层已开事务时 SAVEPOINT 兜底正常运行
    db.exec('BEGIN');
    try {
      const nestedRep = importLedger(db, cfg, { sourcePath: ledgerPath, todayStr: '2026-12-16' });
      assert.equal(nestedRep.parse_failed, false);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    // 3) P2-4：纯说明行/空有效行台账也会写入 ledger_reconcile_last，AutoSyncWorker 不会每 5 分钟空转
    const emptyLedgerPath = path.join(tmpDir, 'ledger-empty-notes.md');
    fs.writeFileSync(
      emptyLedgerPath,
      makeLedgerMd([
        '| 2026-12-16 | 微信视频号 | - | 本周暂无新排期说明 | - | 无需补稿 | 仅说明行 |',
      ]),
      'utf8'
    );
    const emptyRep = importLedger(db, cfg, { sourcePath: emptyLedgerPath, todayStr: '2026-12-16' });
    assert.equal(emptyRep.reconcile.empty_ledger, true);
    const recState = readLedgerReconcileState(db);
    assert.ok(recState, '空有效行台账也必须写入 ledger_reconcile_last');
    assert.equal(recState.empty_ledger, true);
    assert.equal(recState.reconcile_date, '2026-12-16');

    cfg.sources.ledger = emptyLedgerPath;
    writeAutoSyncState(db, {
      fingerprints: computeSourceFingerprints(cfg),
      last_checked_at: now - 60_000,
      last_synced_at: now - 60_000,
      last_synced_targets: ['ledger'],
      last_summary_zh: '',
      last_error: '',
    });
    // 若 reconcile_date 已是今日，不应重复触发空转导入
    db.prepare(`UPDATE workbench_kv SET value_json = ? WHERE key = 'ledger_reconcile_last'`).run(
      JSON.stringify({ ...recState, reconcile_date: new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10) })
    );
    const worker = new AutoSyncWorker(app.ctx);
    const noSpin = await worker.syncIfChanged();
    assert.equal(noSpin.synced_targets.includes('ledger'), false, '空有效行台账当日已落账，不得每轮空转');

    // 4) 跨日兜底：台账指纹未变但 reconcile_date 是昨日 → 自动触发对账
    cfg.sources.ledger = ledgerPath;
    writeAutoSyncState(db, {
      fingerprints: computeSourceFingerprints(cfg),
      last_checked_at: now - 3600_000,
      last_synced_at: now - 3600_000,
      last_synced_targets: ['ledger'],
      last_summary_zh: '',
      last_error: '',
    });
    db.prepare(`UPDATE workbench_kv SET value_json = ? WHERE key = 'ledger_reconcile_last'`).run(
      JSON.stringify({ ran_at: now - 86400_000, reconcile_date: '2026-12-15', checked: 1, updated: 0, voided: 0 })
    );
    const crossDay = await worker.syncIfChanged();
    assert.equal(crossDay.synced_targets.includes('ledger'), true, '跨日后即使台账文件未修改也应自动触发一次对账');

    // 快速校验 evaluateWorkLedgerMatch 对不含有效候选的输入返回空结果
    const emptyEval = evaluateWorkLedgerMatch(null, []);
    assert.equal(emptyEval.autoEligible, false);
  } finally {
    await env.cleanup();
  }
});

test('W408-9: 完整接纳归一化 ledgerAliases（含知乎专栏）使自动对账正常放行，同时未知平台/坏日期/空标题继续失败关闭', async () => {
  const env = await createTestEnv();
  try {
    const { tmpDir, cfg, app } = env;
    const db = app.ctx.db;
    const now = Date.now();
    const today = '2026-12-16';

    // 1) 平台别名归一化单测：接纳完整 ledgerAliases（含全角/空格/大小写），拒绝真正未知平台
    assert.equal(mapPlatform('知乎专栏'), 'zhihu_article');
    assert.equal(mapPlatform('知乎文章'), 'zhihu_article');
    assert.equal(mapPlatform('知乎母文'), 'zhihu_article');
    assert.equal(mapPlatform(' ZHIHU_ARTICLE '), 'zhihu_article');
    assert.equal(mapPlatform('知乎回答（D18）'), 'zhihu_answer');
    assert.equal(mapPlatform('小红书图文'), 'xhs_note');
    assert.equal(mapPlatform('小红书(图文)'), 'xhs_note');
    assert.equal(mapPlatform('小红书（图文）'), 'xhs_note');
    assert.equal(mapPlatform('公众号'), 'wechat_mp');
    assert.equal(mapPlatform('视频号'), 'channels');
    assert.equal(mapPlatform('b 站'), 'bilibili');
    assert.equal(mapPlatform('未知平台'), null);
    assert.equal(mapPlatform('小红书图文（错平台名）'), null);
    assert.equal(mapPlatform('知乎专栏（错写后缀）'), null);

    // 2) 合法「知乎专栏」行导入：parse_errors=0、void_blocked=false，同槽位无保护空占位正常触发正向证据作废
    const placeholderId = 'wk_01M9W408000000000000000A1';
    const matchTargetId = 'wk_01M9W408000000000000000A2';
    db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, version, created_by, created_at, updated_at)
       VALUES (?, 'sched-w408-old-placeholder', 'zhihu_article', 'B', '示例旧占位：知乎专栏同槽位旧稿', 'drafting', '2026-12-15', 1, 'growth', ?, ?)`
    ).run(placeholderId, now - 86400_000, now - 3600_000);
    db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, version, created_by, created_at, updated_at)
       VALUES (?, 'sched-w408-match-target', 'zhihu_article', 'B', '示例专栏文章：多渠道复盘示范稿', 'awaiting_publish', '2026-12-15', 2, 'bot_editor', ?, ?)`
    ).run(matchTargetId, now - 86400_000, now - 3600_000);

    const ledgerPath = path.join(tmpDir, 'ledger-w408.md');
    fs.writeFileSync(
      ledgerPath,
      makeLedgerMd([
        '| 2026-12-15 | 知乎专栏 | B端 | 示例专栏文章：多渠道复盘示范稿 | - | 已发布 | 正式链接：`https://zhuanlan.zhihu.com/p/77000001`（`2026-12-15 18:00` 发布） |',
        '| 2026-12-16 | 知乎专栏 | B端 | 示例专栏新稿：当日待发示范 | - | 草稿就绪 | 正常 |',
      ]),
      'utf8'
    );

    const okRep = importLedger(db, cfg, { sourcePath: ledgerPath, todayStr: today });
    assert.equal(okRep.parse_failed, false, '合法知乎专栏行不得触发 parse_failed');
    assert.equal(okRep.parse_errors.length, 0, '合法知乎专栏行 parse_errors 必须为 0');
    assert.equal(okRep.reconcile.void_blocked, false, '全行合法时自动对账必须正常放行（void_blocked=false）');
    assert.deepEqual(okRep.reconcile.updated_ids, [matchTargetId], '知乎专栏行应正确匹配并回写已发布');
    assert.deepEqual(okRep.reconcile.voided_ids, [placeholderId], '同槽位已有已发布替代时无保护空占位应正常作废');
    assert.equal(db.prepare('SELECT status, url FROM works WHERE id = ?').get(matchTargetId).status, 'published');
    assert.equal(db.prepare('SELECT review_archived FROM works WHERE id = ?').get(placeholderId).review_archived, 1);

    // 3) 再插入一条新无保护空占位，逐一验证：未知平台名 / 坏日期 / 空标题 均继续失败关闭阻断作废
    const guardPlaceholderId = 'wk_01M9W408000000000000000B1';
    db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, version, created_by, created_at, updated_at)
       VALUES (?, 'sched-w408-guard', 'zhihu_article', 'B', '示例保护验证占位：坏行时不得作废', 'drafting', '2026-12-15', 1, 'growth', ?, ?)`
    ).run(guardPlaceholderId, now - 86400_000, now - 3600_000);

    const failCases = [
      {
        label: '未知平台名',
        kind: 'unmapped_platform',
        badRow: '| 2026-12-16 | 未知平台名称 | B端 | 示例未知平台行 | - | 待制作 | 应拦截 |',
      },
      {
        label: '坏日期',
        kind: 'invalid_date',
        badRow: '| 2026-02-30 | 知乎专栏 | B端 | 示例坏日期行 | - | 待制作 | 应拦截 |',
      },
      {
        label: '空标题',
        kind: 'empty_title',
        badRow: '| 2026-12-16 | 知乎专栏 | B端 |   | - | 待制作 | 应拦截 |',
      },
    ];

    for (const fc of failCases) {
      fs.writeFileSync(
        ledgerPath,
        makeLedgerMd([
          '| 2026-12-15 | 知乎专栏 | B端 | 示例专栏文章：多渠道复盘示范稿 | - | 已发布 | 正式链接：`https://zhuanlan.zhihu.com/p/77000001`（`2026-12-15 18:00` 发布） |',
          fc.badRow,
        ]),
        'utf8'
      );
      const badRep = importLedger(db, cfg, { sourcePath: ledgerPath, todayStr: today });
      assert.equal(badRep.parse_failed, true, `${fc.label} 必须触发 parse_failed`);
      assert.ok(badRep.parse_errors.some((e) => e.kind === fc.kind), `${fc.label} 必须记录 ${fc.kind}`);
      assert.equal(badRep.reconcile.void_blocked, true, `${fc.label} 必须触发 void_blocked=true`);
      assert.equal(badRep.reconcile.voided, 0, `${fc.label} 禁止作废任何作品`);
      assert.equal(db.prepare('SELECT review_archived FROM works WHERE id = ?').get(guardPlaceholderId).review_archived, 0);
    }
  } finally {
    await env.cleanup();
  }
});

test('W411-10 (P0-1 补全 + 5 条 Bot 保护回归 + P2-3 取消正则收紧): ready/封面/assets_json/章节稿有替代也不作废，普通备注含替换不误作废', async () => {
  const env = await createTestEnv();
  try {
    const { tmpDir, cfg, app } = env;
    const db = app.ctx.db;
    const now = Date.now();
    const today = '2026-12-16';

    const ins = db.prepare(
      `INSERT INTO works(
        id, ext_key, platform, line, title, status, status_raw, plan_date,
        cover_path, cover_portrait_path, assets_json, native_chapters_path,
        notes_raw, dispatched_at, dispatched_to, version, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, 'B', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'growth', ?, ?)`
    );

    // 同槽位（2026-12-15 douyin）五类必须硬保护的真实待发/带素材稿（即使同槽位已有已发布替代也绝不作废）
    const readyId = 'wk_01M9W411000000000000000R1';
    ins.run(readyId, 'sched-w411-ready', 'douyin', '示例就绪稿：ready状态受保护', 'ready', '', '2026-12-15', null, null, '[]', null, '', null, null, 1, now, now);

    const coverOnlyId = 'wk_01M9W411000000000000000R2';
    ins.run(coverOnlyId, 'sched-w411-cover', 'douyin', '示例封面稿：仅cover_path受保护', 'drafting', '', '2026-12-15', '视觉海报/sample-cover.png', null, '[]', null, '', null, null, 1, now, now);

    const portraitCoverId = 'wk_01M9W411000000000000000R3';
    ins.run(portraitCoverId, 'sched-w411-pcover', 'douyin', '示例竖封面稿：仅cover_portrait_path受保护', 'drafting', '', '2026-12-15', null, '视觉海报/sample-cover-3x4.png', '[]', null, '', null, null, 1, now, now);

    const assetsJsonId = 'wk_01M9W411000000000000000R4';
    ins.run(assetsJsonId, 'sched-w411-assets', 'douyin', '示例附件稿：仅assets_json受保护', 'drafting', '', '2026-12-15', null, null, '["视觉海报/sample-card1.png"]', null, '', null, null, 1, now, now);

    const chaptersId = 'wk_01M9W411000000000000000R5';
    ins.run(chaptersId, 'sched-w411-chapters', 'douyin', '示例章节稿：仅native_chapters_path受保护', 'drafting', '', '2026-12-15', null, null, '[]', '章节/sample-chapters.json', '', null, null, 1, now, now);

    // 真实无保护空占位（drafting/v1/无任何素材/未派单）同槽位有已发布替代 → 仍应正常作废
    const realEmptyPlaceholderId = 'wk_01M9W411000000000000000E1';
    ins.run(realEmptyPlaceholderId, 'sched-w411-empty', 'douyin', '示例真占位：无素材未派单可作废', 'drafting', '', '2026-12-15', null, null, '[]', null, '', null, null, 1, now, now);

    // P2-3：普通自由备注含「封面已替换为 v2」「旧模板已替换」但无槽位替代 → 绝不得当成取消证据误作废
    const freeNotePlaceholderId = 'wk_01M9W411000000000000000N1';
    ins.run(freeNotePlaceholderId, 'sched-w411-note', 'bilibili', '示例自由备注稿：封面替换字样不得误判取消', 'drafting', '', '2026-12-15', null, null, '[]', null, '封面已替换为 v2，旧模板已替换，待补文案', null, null, 1, now, now);

    // P2-3 正例：结构化取消标记 [取消] → 允许对无保护空占位作废
    const structuredCancelId = 'wk_01M9W411000000000000000N2';
    ins.run(structuredCancelId, 'sched-w411-cancel', 'bilibili', '示例结构化取消占位：带显式取消标记', 'drafting', '', '2026-12-15', null, null, '[]', null, '[取消] 运营确认放弃本期', null, null, 1, now, now);

    // 生产等价 5 条在产 bot 稿回归（12-16 两条 + 12-17 三条，跨 12-17/12-18 零误作废）
    const bot5Ids = [
      ['wk_01M9W411000000000000BOT1', 'bilibili', 'drafting', '2026-12-16', 4],
      ['wk_01M9W411000000000000BOT2', 'douyin', 'drafting', '2026-12-16', 4],
      ['wk_01M9W411000000000000BOT3', 'channels', 'awaiting_publish', '2026-12-17', 7],
      ['wk_01M9W411000000000000BOT4', 'wechat_mp', 'drafting', '2026-12-17', 4],
      ['wk_01M9W411000000000000BOT5', 'xhs_note', 'drafting', '2026-12-17', 3],
    ];
    for (const [bid, plat, st, pd, ver] of bot5Ids) {
      ins.run(bid, `sched-${bid}`, plat, `示例在产Bot稿：${bid}`, st, '', pd, null, null, '[]', null, '', now, 'video', ver, now, now);
    }

    const ledgerPath = path.join(tmpDir, 'ledger-w411-p0.md');
    fs.writeFileSync(
      ledgerPath,
      makeLedgerMd([
        '| 2026-12-15 | 抖音 | B端 | 示例已发替代稿：覆盖12-15抖音槽位 | - | 已发布 | `2026-12-15 19:00` 发布 |',
        '| 2026-12-16 | 知乎专栏 | B端 | 示例今日正常行 | - | 草稿就绪 | 正常 |',
      ]),
      'utf8'
    );

    const rep = importLedger(db, cfg, { sourcePath: ledgerPath, todayStr: today });
    assert.equal(rep.parse_failed, false);
    assert.equal(rep.reconcile.void_blocked, false);
    assert.deepEqual(rep.reconcile.voided_ids.sort(), [realEmptyPlaceholderId, structuredCancelId].sort());

    for (const pid of [readyId, coverOnlyId, portraitCoverId, assetsJsonId, chaptersId, freeNotePlaceholderId]) {
      const row = db.prepare('SELECT review_archived, ledger_cells_json FROM works WHERE id = ?').get(pid);
      assert.equal(row.review_archived, 0, `${pid} 不得被自动作废`);
      assert.equal(JSON.parse(row.ledger_cells_json || '{}').ledger_missing, true, `${pid} 应标待核缺账`);
      const voidAudit = db
        .prepare("SELECT 1 FROM audit_logs WHERE action = 'auto_reconcile_works' AND target_id = ? AND detail_json LIKE '%voided_missing%'")
        .get(pid);
      assert.equal(voidAudit, undefined, `${pid} 不得出现 voided_missing 审计`);
    }

    // 跨到 2026-12-18：5 条在产 bot 稿即使全部过计划日也零误作废，全部转 ledger_missing 提示
    const repAfterMidnight = importLedger(db, cfg, { sourcePath: ledgerPath, todayStr: '2026-12-18' });
    assert.equal(repAfterMidnight.reconcile.voided, 0);
    for (const [bid] of bot5Ids) {
      const row = db.prepare('SELECT review_archived, ledger_cells_json FROM works WHERE id = ?').get(bid);
      assert.equal(row.review_archived, 0, `${bid} 跨零点后严禁被自动作废`);
      assert.equal(JSON.parse(row.ledger_cells_json || '{}').ledger_missing, true);
    }
  } finally {
    await env.cleanup();
  }
});

test('W411-11 (P1-1 前缀后缀收紧 + P2-2 清空子条旧跨条目 URL/时间 + P2-1 建议类型格式化)', async () => {
  const env = await createTestEnv();
  try {
    const { tmpDir, cfg, app } = env;
    const db = app.ctx.db;
    const now = Date.now();
    const today = '2026-12-16';

    // 1) P1-1：受控前缀后缀校验（合法问答后缀放行，未知前缀后缀一律返回 null 并触发 fail-closed）
    assert.equal(mapPlatform('知乎回答'), 'zhihu_answer');
    assert.equal(mapPlatform('知乎回答（D1）'), 'zhihu_answer');
    assert.equal(mapPlatform('知乎回答(D12)'), 'zhihu_answer');
    assert.equal(mapPlatform('知乎回答（第3题）'), 'zhihu_answer');
    assert.equal(mapPlatform('知乎回答（question/123456）'), 'zhihu_answer');
    assert.equal(mapPlatform('知乎回答 question/123456'), 'zhihu_answer');
    assert.equal(mapPlatform('知乎回答（错平台名）'), null, '未知括号后缀严禁映射为 zhihu_answer');
    assert.equal(mapPlatform('知乎回答合集'), null, '未知中文后缀严禁映射为 zhihu_answer');
    assert.equal(mapPlatform('知乎回答乱写'), null, '任意前缀拼接严禁映射为 zhihu_answer');

    const guardId = 'wk_01M9W41100000000000000P11';
    db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, version, created_by, created_at, updated_at)
       VALUES (?, 'sched-w411-p1-guard', 'douyin', 'B', '示例空占位：非法前缀后缀时不得作废', 'drafting', '2026-12-15', 1, 'growth', ?, ?)`
    ).run(guardId, now - 86400_000, now - 3600_000);

    const ledgerPath = path.join(tmpDir, 'ledger-w411-p1.md');
    for (const badPlat of ['知乎回答（错平台名）', '知乎回答合集', '知乎回答乱写']) {
      fs.writeFileSync(
        ledgerPath,
        makeLedgerMd([
          '| 2026-12-15 | 抖音 | B端 | 示例同槽位已发替代 | - | 已发布 | `2026-12-15 18:00` 发布 |',
          `| 2026-12-16 | ${badPlat} | B端 | 示例非法后缀行 | - | 待制作 | 应触发失败关闭 |`,
        ]),
        'utf8'
      );
      const badRep = importLedger(db, cfg, { sourcePath: ledgerPath, todayStr: today });
      assert.equal(badRep.parse_failed, true, `${badPlat} 必须判解析失败`);
      assert.ok(badRep.parse_errors.some((e) => e.kind === 'unmapped_platform'));
      assert.equal(badRep.reconcile.void_blocked, true, `${badPlat} 必须阻断自动作废`);
      assert.equal(badRep.reconcile.voided, 0);
      assert.equal(db.prepare('SELECT review_archived FROM works WHERE id = ?').get(guardId).review_archived, 0);
    }

    // 2) P2-2：预置历史误填了头条 URL/时间的次条稿，对账到缺独立链接/时间的次条时必须清空旧跨条目值并告警
    const staleSubId = 'wk_01M9W41100000000000000P22';
    const staleHeadUrl = 'https://mp.weixin.qq.com/s/STALE_HEAD_URL';
    const staleHeadTs = Date.parse('2026-12-16T10:00:00+08:00');
    db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, url, published_at, version, created_by, created_at, updated_at)
       VALUES (?, 'sched-w411-stale-sub', 'wechat_mp', 'B', '示例次条清旧链稿：独立验证样本', 'awaiting_publish', '2026-12-15', ?, ?, 2, 'bot_editor', ?, ?)`
    ).run(staleSubId, staleHeadUrl, staleHeadTs, now, now);

    fs.writeFileSync(
      ledgerPath,
      makeLedgerMd([
        `| 2026-12-16 | 微信公众号 | B端 | 头条：示例头条文章：仅有头条链接 / 次条：示例次条清旧链稿：独立验证样本 | - | 已发布 | 正式链接：头条：\`${staleHeadUrl}\`（\`2026-12-16 10:00\` 发表） |`,
      ]),
      'utf8'
    );
    const subRep = importLedger(db, cfg, { sourcePath: ledgerPath, todayStr: today });
    assert.deepEqual(subRep.reconcile.updated_ids, [staleSubId]);
    const subRow = db.prepare('SELECT status, url, published_at, ledger_cells_json FROM works WHERE id = ?').get(staleSubId);
    assert.equal(subRow.status, 'published');
    assert.equal(subRow.url, null, '子条缺独立链接时必须清空历史误填的旧头条 URL');
    assert.equal(subRow.published_at, Date.parse('2026-12-16T00:00:00+08:00'), '子条缺独立时间时必须清除旧头条时间并按 00:00 占位');
    assert.equal(JSON.parse(subRow.ledger_cells_json || '{}').published_at_unknown, true);
    assert.ok(subRep.warnings.some((w) => w.detail.includes('已清空旧跨条目链接')));

    // 3) P2-1：前端建议格式化区分「疑似已发」「疑似改期」「多候选歧义」并包含原因与候选详情
    const mPub = formatReconcileSuggestionMeta({
      kind: 'possible_published',
      reason: 'title_fuzzy',
      candidates: [{ plan_date: '2026-12-16', title: '示例候选一', url: 'https://example.com/1' }],
    });
    assert.equal(mPub.chipLabel, '疑似已发');
    assert.equal(mPub.chipClass, 'chip chip-info');
    assert.ok(mPub.tooltip.includes('示例候选一'));

    const mResched = formatReconcileSuggestionMeta({
      kind: 'rescheduled_candidate',
      reason: 'rescheduled_duplicate',
      candidates: [{ plan_date: '2026-12-17', title: '示例改期稿' }],
    });
    assert.equal(mResched.chipLabel, '疑似改期');
    assert.equal(mResched.chipClass, 'chip chip-yellow');
    assert.ok(mResched.tooltip.includes('2026-12-17'));

    const mAmbig = formatReconcileSuggestionMeta({
      kind: 'ambiguous',
      reason: 'ambiguous_candidates',
      candidates: [{ plan_date: '2026-12-16', title: '候选甲' }, { plan_date: '2026-12-16', title: '候选乙' }],
    });
    assert.equal(mAmbig.chipLabel, '多候选歧义');
    assert.equal(mAmbig.chipClass, 'chip chip-yellow');
    assert.equal(mAmbig.candLines.length, 2);
  } finally {
    await env.cleanup();
  }
});
