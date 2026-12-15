import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import { selectHeroWorks } from '../src/api/overview.mjs';
import { importLedger } from '../src/importers/ledger.mjs';
import { AutoSyncWorker } from '../src/lib/auto-sync.mjs';

function makeWork(overrides = {}) {
  return {
    id: overrides.id || 'wk_01ARZ3NDEKTSV4RRFFQ69G5FAV',
    platform: overrides.platform || 'douyin',
    status: overrides.status || 'published',
    compliance_level: overrides.compliance_level || 'green',
    plan_date: overrides.plan_date || '2026-12-10',
    scheduled_at: overrides.scheduled_at ?? null,
    updated_at: overrides.updated_at ?? 1000,
    cover_path: overrides.cover_path ?? '视觉海报/test.jpg',
    review_archived: overrides.review_archived ?? 0,
  };
}

test('M2.8 Hero Top-4 always prioritizes unpublished/scheduled works over published works and puts archived last', () => {
  const works = [
    makeWork({ id: 'pub_1', platform: 'douyin', status: 'published', updated_at: 9000 }),
    makeWork({ id: 'pub_2', platform: 'bilibili', status: 'published', updated_at: 8500 }),
    makeWork({ id: 'pub_3', platform: 'channels', status: 'published', updated_at: 8000 }),
    makeWork({ id: 'pub_4', platform: 'xhs_note', status: 'published', updated_at: 7500 }),
    makeWork({ id: 'arch_red', platform: 'xhs_video', status: 'published', compliance_level: 'red', review_archived: 1, updated_at: 9999 }),
    makeWork({ id: 'sched_wx', platform: 'wechat_mp', status: 'scheduled', scheduled_at: 1796968800000, updated_at: 1000 }),
    makeWork({ id: 'draft_red', platform: 'zhihu_article', status: 'ready', compliance_level: 'red', updated_at: 500 }),
  ];

  const top4 = selectHeroWorks(works, 4, '2026-12-10');
  assert.deepEqual(
    top4.map((w) => w.id),
    ['draft_red', 'sched_wx', 'pub_1', 'pub_2']
  );
  assert.equal(top4.some((w) => w.id === 'arch_red'), false);
});

test('M2.8 review-archive auth/CSRF/Bot guards, pending-red isolation, and ledger re-import preservation', async () => {
  const env = await createTestEnv();
  try {
    const { port, keys, app, tmpDir } = env;
    const admin = await loginRole(port, keys.adminKey);
    const readonly = await loginRole(port, keys.readonlyKey);

    // Prepare a temp ledger with 2 works: 1 published red (xhs_video), 1 scheduled yellow (wechat_mp)
    const ledgerPath = path.join(tmpDir, 'content-ledger.md');
    const makeLedgerText = (extraNote = '19 观看') => [
      '# 内容发布台账',
      '',
      '| 日期 | 平台 | 变现线 | 标题 | 素材 | 状态 | 备注 |',
      '|---|---|---|---|---|---|---|',
      `| 2026-12-10 | 小红书（视频） | B端防盗交付 | 测试小红书视频 |  | 已发布 | ${extraNote} |`,
      `| 2026-12-10 | 微信公众号 | B端防盗交付 | 测试定时公众号文章 |  | 定时发表（明天 14:00） | 待定时发表 |`,
      '',
    ].join('\n');
    fs.writeFileSync(ledgerPath, makeLedgerText(), 'utf8');
    app.ctx.cfg.sources.ledger = ledgerPath;

    const imp1 = importLedger(app.ctx.db, app.ctx.cfg, { sourcePath: ledgerPath });
    assert.equal(imp1.created, 2);

    const xhsRow = app.ctx.db.prepare("SELECT * FROM works WHERE platform = 'xhs_video'").get();
    const wxRow = app.ctx.db.prepare("SELECT * FROM works WHERE platform = 'wechat_mp'").get();
    assert.ok(xhsRow && wxRow);

    // Mark xhs_video as published + red, wechat_mp as scheduled + yellow
    app.ctx.db.prepare("UPDATE works SET compliance_level = 'red' WHERE id = ?").run(xhsRow.id);
    app.ctx.db.prepare("UPDATE works SET compliance_level = 'yellow' WHERE id = ?").run(wxRow.id);

    // Overview: published red work MUST NOT count in active compliance_red; scheduled wechat_mp MUST be Hero #1
    const ov1 = await httpRequest({ port, path: '/api/overview', headers: { Cookie: admin.cookie } });
    assert.equal(ov1.status, 200);
    assert.equal(ov1.json.totals.compliance_red, 0);
    assert.equal(ov1.json.hero_work_ids[0], wxRow.id);

    // 1. Auth guards on POST /api/works/:id/review-archive
    const noAuth = await httpRequest({
      port,
      method: 'POST',
      path: `/api/works/${xhsRow.id}/review-archive`,
      body: { archived: true },
    });
    assert.equal(noAuth.status, 401);

    const roDeny = await httpRequest({
      port,
      method: 'POST',
      path: `/api/works/${xhsRow.id}/review-archive`,
      headers: { Cookie: readonly.cookie, 'X-CSRF-Token': readonly.csrf },
      body: { archived: true },
    });
    assert.equal(roDeny.status, 403);

    const noCsrf = await httpRequest({
      port,
      method: 'POST',
      path: `/api/works/${xhsRow.id}/review-archive`,
      headers: { Cookie: admin.cookie },
      body: { archived: true },
    });
    assert.equal(noCsrf.status, 403);
    assert.equal(noCsrf.json.error.code, 'CSRF_INVALID');

    const badOrigin = await httpRequest({
      port,
      method: 'POST',
      path: `/api/works/${xhsRow.id}/review-archive`,
      headers: {
        Cookie: admin.cookie,
        'X-CSRF-Token': admin.csrf,
        Origin: 'https://evil.example.com',
      },
      body: { archived: true },
    });
    assert.equal(badOrigin.status, 403);
    assert.equal(badOrigin.json.error.code, 'ORIGIN_FORBIDDEN');

    const badState = await httpRequest({
      port,
      method: 'POST',
      path: `/api/works/${xhsRow.id}/review-archive`,
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
      body: { archived: true, edit_window_state: 'hacked_state' },
    });
    assert.equal(badState.status, 400);

    // 2. Valid Admin archive
    const archOk = await httpRequest({
      port,
      method: 'POST',
      path: `/api/works/${xhsRow.id}/review-archive`,
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
      body: {
        archived: true,
        note: '平台已发布过审，留作复盘参考',
        edit_window_state: 'published_locked',
      },
    });
    assert.equal(archOk.status, 200);
    assert.equal(archOk.json.work.review_archived, true);
    assert.equal(archOk.json.work.review_note, '平台已发布过审，留作复盘参考');
    assert.equal(archOk.json.work.edit_window_state, 'published_locked');
    assert.ok(archOk.json.work.review_archived_at > 0);

    // 3. Re-importing modified ledger MUST NOT overwrite review_archived / review_note / review_archived_at / edit_window_state
    fs.writeFileSync(ledgerPath, makeLedgerText('42 观看 3 点赞'), 'utf8');
    const imp2 = importLedger(app.ctx.db, app.ctx.cfg, { sourcePath: ledgerPath });
    assert.equal(imp2.updated, 1);

    const afterImport = app.ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(xhsRow.id);
    assert.equal(Number(afterImport.review_archived), 1);
    assert.equal(afterImport.review_note, '平台已发布过审，留作复盘参考');
    assert.equal(afterImport.edit_window_state, 'published_locked');
    assert.equal(Number(afterImport.review_archived_at), archOk.json.work.review_archived_at);

    // 4. Valid Bot auth can unarchive / re-archive; unknown bot name rejected
    const badBot = await httpRequest({
      port,
      method: 'POST',
      path: `/api/works/${xhsRow.id}/review-archive`,
      headers: { Authorization: `Bearer ${keys.botKey}`, 'X-Bot-Name': 'unknown_bot' },
      body: { archived: false },
    });
    assert.equal(badBot.status, 403);

    const botUnarchive = await httpRequest({
      port,
      method: 'POST',
      path: `/api/works/${xhsRow.id}/review-archive`,
      headers: { Authorization: `Bearer ${keys.botKey}`, 'X-Bot-Name': 'shiyi' },
      body: { archived: false },
    });
    assert.equal(botUnarchive.status, 200);
    assert.equal(botUnarchive.json.work.review_archived, false);

    // 5. Unpublished red work triggers WORKS_RED_PENDING unless archived
    app.ctx.db.prepare("UPDATE works SET compliance_level = 'red' WHERE id = ?").run(wxRow.id);
    const faultsRed = await httpRequest({ port, path: '/api/ops/faults?force=1', headers: { Cookie: admin.cookie } });
    assert.equal(faultsRed.status, 200);
    assert.ok(faultsRed.json.faults.some((f) => f.id === 'WORKS_RED_PENDING'));

    const botArchiveWx = await httpRequest({
      port,
      method: 'POST',
      path: `/api/works/${wxRow.id}/review-archive`,
      headers: { Authorization: `Bearer ${keys.botKey}`, 'X-Bot-Name': 'social_ops' },
      body: { archived: true, note: '手动归档测试', edit_window_state: 'expired' },
    });
    assert.equal(botArchiveWx.status, 200);

    const faultsAfter = await httpRequest({ port, path: '/api/ops/faults?force=1', headers: { Cookie: admin.cookie } });
    assert.equal(faultsAfter.status, 200);
    assert.equal(faultsAfter.json.faults.some((f) => f.id === 'WORKS_RED_PENDING'), false);
  } finally {
    await env.cleanup();
  }
});

test('M2.8 AutoSyncWorker detects mtime+size fingerprint changes idempotently and exposes status via /api/system/health', async () => {
  const env = await createTestEnv();
  try {
    const { port, keys, app, tmpDir } = env;
    const admin = await loginRole(port, keys.adminKey);

    const ledgerPath = path.join(tmpDir, 'auto-ledger.md');
    const qPath = path.join(tmpDir, 'auto-questions.md');
    fs.writeFileSync(
      ledgerPath,
      [
        '| 日期 | 平台 | 变现线 | 标题 | 素材 | 状态 | 备注 |',
        '|---|---|---|---|---|---|---|',
        '| 2026-12-11 | 抖音 | B端防盗交付 | 自动同步测试作品 |  | 草稿就绪 | 初始备注 |',
        '',
      ].join('\n'),
      'utf8'
    );
    fs.writeFileSync(qPath, '# 题池\n', 'utf8');
    app.ctx.cfg.sources.ledger = ledgerPath;
    app.ctx.cfg.sources.question_pool = qPath;
    app.ctx.cfg.sources.chapters_glob_dir = path.join(tmpDir, 'no-chapters');

    const worker = new AutoSyncWorker(app.ctx, { intervalMs: 300000 });
    app.ctx.autoSync = worker;

    // First scan detects new fingerprints and imports
    const r1 = await worker.syncIfChanged();
    assert.equal(r1.changed, true);
    assert.ok(r1.synced_targets.includes('ledger'));
    const runsAfter1 = app.ctx.db.prepare('SELECT COUNT(*) AS c FROM import_runs').get().c;
    assert.ok(runsAfter1 >= 1);

    // Second scan with no file change skips re-import cleanly
    const r2 = await worker.syncIfChanged();
    assert.equal(r2.changed, false);
    assert.deepEqual(r2.synced_targets, []);
    const runsAfter2 = app.ctx.db.prepare('SELECT COUNT(*) AS c FROM import_runs').get().c;
    assert.equal(runsAfter2, runsAfter1);

    // Modify ledger file -> third scan triggers incremental import
    fs.writeFileSync(
      ledgerPath,
      [
        '| 日期 | 平台 | 变现线 | 标题 | 素材 | 状态 | 备注 |',
        '|---|---|---|---|---|---|---|',
        '| 2026-12-11 | 抖音 | B端防盗交付 | 自动同步测试作品 |  | 已发布 | 88 播放 5 点赞 |',
        '',
      ].join('\n'),
      'utf8'
    );
    const r3 = await worker.syncIfChanged();
    assert.equal(r3.changed, true);
    assert.deepEqual(r3.synced_targets, ['ledger']);
    const workAfter = app.ctx.db.prepare("SELECT status FROM works WHERE title = '自动同步测试作品'").get();
    assert.equal(workAfter.status, 'published');

    // Verify /api/system/health exposes auto_sync status
    const sys = await httpRequest({ port, path: '/api/system/health', headers: { Cookie: admin.cookie } });
    assert.equal(sys.status, 200);
    assert.equal(sys.json.auto_sync.enabled, true);
    assert.equal(sys.json.auto_sync.interval_min, 5);
    assert.ok(sys.json.auto_sync.last_synced_at > 0);
  } finally {
    await env.cleanup();
  }
});
