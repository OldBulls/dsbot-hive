import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import { exportLedger, importLedger, isLedgerNoteRow, resolveAssetsColumn } from '../src/importers/ledger.mjs';
import { AutoSyncWorker } from '../src/lib/auto-sync.mjs';
import { runComplianceCheck } from '../src/rules/engine.mjs';
import { isActiveRedWork } from '../src/api/overview.mjs';
import { buildAttention } from '../src/lib/attention.mjs';
import { PUBLISHED_RED_ARCHIVE_NOTE, reconcilePublishedRedWorks } from '../src/api/works.mjs';

import { readAllFrontendJs, readAllFrontendCss } from './helpers/frontend-sources.mjs';
const ROOT = path.resolve(import.meta.dirname, '..');

test('12.mp4 #2 & #4: ledger import promotes P1 multi-card image as cover_path and AutoSyncWorker auto-runs compliance check', async () => {
  const env = await createTestEnv();
  try {
    const { app, tmpDir } = env;
    const mockRoot = path.join(tmpDir, 'ws');
    const cardsDir = path.join(mockRoot, '视觉海报/2026-12-11-早班/xhs-c-6cards');
    const copyDir = path.join(mockRoot, '文案稿/2026-12-11-早班');
    fs.mkdirSync(cardsDir, { recursive: true });
    fs.mkdirSync(copyDir, { recursive: true });
    // Minimal 1x1 valid PNG (or JPEG header) for P1..P6
    const png1x1 = Buffer.from(
      '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c49444154789c63f80f00000101000518d84e0000000049454e44ae426082',
      'hex'
    );
    for (let i = 1; i <= 6; i += 1) {
      fs.writeFileSync(path.join(cardsDir, `P${i}.png`), png1x1);
    }
    fs.writeFileSync(path.join(copyDir, '01-xhs.md'), '# 测试小红书图文\n正文内容。', 'utf8');

    const res = resolveAssetsColumn(
      '`文案稿/2026-12-11-早班/01-xhs.md` + `视觉海报/2026-12-11-早班/xhs-c-6cards/P1-P6`',
      mockRoot
    );
    assert.equal(res.cover_path, '视觉海报/2026-12-11-早班/xhs-c-6cards/P1.png');
    assert.equal(res.assets.length, 6);

    const ledgerPath = path.join(tmpDir, 'ledger.md');
    fs.writeFileSync(
      ledgerPath,
      [
        '| 日期 | 平台 | 变现线 | 标题 | 素材 | 状态 | 备注 |',
        '|---|---|---|---|---|---|---|',
        '| 2026-12-11 | 小红书（图文） | C端 | 256G电脑救星测试 | `文案稿/2026-12-11-早班/01-xhs.md` + `视觉海报/2026-12-11-早班/xhs-c-6cards/P1-P6` | 已发布 | 正常发布 |',
        '',
      ].join('\n'),
      'utf8'
    );
    app.ctx.cfg.asset_root = mockRoot;
    app.ctx.cfg.sources.ledger = ledgerPath;
    app.ctx.cfg.sources.question_pool = path.join(tmpDir, 'no-q.md');
    app.ctx.cfg.sources.chapters_glob_dir = path.join(tmpDir, 'no-ch');

    const worker = new AutoSyncWorker(app.ctx, { intervalMs: 300000 });
    const scan = await worker.syncIfChanged();
    assert.equal(scan.changed, true);

    const row = app.ctx.db.prepare('SELECT * FROM works WHERE title = ?').get('256G电脑救星测试');
    assert.ok(row);
    assert.equal(row.cover_path, '视觉海报/2026-12-11-早班/xhs-c-6cards/P1.png');
    assert.notEqual(row.compliance_level, 'unknown', 'newly imported work must be auto-checked');
    assert.ok(Number(row.compliance_checked_at) > 0);
  } finally {
    await env.cleanup();
  }
});

test('12.mp4 #5: WeChat HTML sandbox preview inlines local [图片 N] figures as data URI and compliance rule detects placeholders', async () => {
  const env = await createTestEnv();
  try {
    const { port, keys, app, tmpDir } = env;
    const admin = await loginRole(port, keys.adminKey);

    const mockRoot = path.join(tmpDir, 'wx_root');
    fs.mkdirSync(path.join(mockRoot, '文案稿'), { recursive: true });
    fs.mkdirSync(path.join(mockRoot, '视觉海报'), { recursive: true });
    const png1x1 = Buffer.from(
      '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c49444154789c63f80f00000101000518d84e0000000049454e44ae426082',
      'hex'
    );
    const fig3Abs = path.join(mockRoot, '视觉海报/zhihu-c-fig3-workbench-16x9.png');
    fs.writeFileSync(fig3Abs, png1x1);
    fs.writeFileSync(
      path.join(mockRoot, '文案稿/article.md'),
      `> - 图片 3：\`${fig3Abs}\`\n\n正文段落。`,
      'utf8'
    );
    fs.writeFileSync(
      path.join(mockRoot, '文案稿/article.html'),
      '<!doctype html><html><body><p>正文</p><p style="border:1px dashed #999;">[图片 3：一个飞书工作台的日常减法示意图]</p></body></html>',
      'utf8'
    );

    app.ctx.cfg.asset_root = mockRoot;
    const now = Date.now();
    const workId = 'wk_wx_inline_test_01';
    app.ctx.db
      .prepare(
        `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, copy_path, wechat_html_path, assets_json, version, created_by, created_at, updated_at)
         VALUES (?, ?, 'wechat_mp', 'C', '公众号配图预览测试', 'awaiting_publish', '2026-12-12', '文案稿/article.md', '文案稿/article.html', '[]', 1, 'test', ?, ?)`
      )
      .run(workId, 'ext:wx_inline_01', now, now);

    // 1. Preview endpoint inlines real data:image/png under strict sandbox CSP
    const prev = await httpRequest({
      port,
      path: `/api/preview/wechat/${workId}`,
      headers: { Cookie: admin.cookie },
    });
    assert.equal(prev.status, 200);
    assert.ok(prev.headers['content-security-policy'].includes("sandbox; default-src 'none'"));
    assert.ok(prev.text.includes('data:image/png;base64,'), 'placeholder should be rendered as inline data-URI image');
    assert.ok(!prev.text.includes('[图片 3：'), 'raw placeholder text box should be replaced');

    // 2. Compliance rule honestly flags matched [图片 3] as warn (not false green)
    const row = app.ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(workId);
    const repMatched = await runComplianceCheck(row, app.ctx.cfg);
    const imgRuleMatched = repMatched.result.checklist.find((r) => r.item === 'WECHAT_IMG_PLACEHOLDER');
    assert.equal(imgRuleMatched.status, 'warn');

    // 3. Unmatched placeholder [图片 9] fails compliance
    fs.writeFileSync(
      path.join(mockRoot, '文案稿/article-missing.html'),
      '<!doctype html><html><body><p>[图片 9：不存在的配图]</p></body></html>',
      'utf8'
    );
    const repUnmatched = await runComplianceCheck(
      { ...row, wechat_html_path: '文案稿/article-missing.html', assets_json: '[]' },
      app.ctx.cfg
    );
    assert.equal(repUnmatched.result.checklist.find((r) => r.item === 'WECHAT_IMG_PLACEHOLDER').status, 'fail');
  } finally {
    await env.cleanup();
  }
});

test('12.mp4 #1, #3, #4, #6, #7: frontend static contracts (bottom sheet, compact legend, no duplicate title, 7-col calendar)', () => {
  const js = readAllFrontendJs();
  const css = readAllFrontendCss();

  assert.ok(js.includes('function openWorkDetailSheet('), 'works detail uses bottom sheet');
  assert.ok(js.includes("id: 'work-detail-sheet'"), 'dialog id present');
  assert.ok(!js.includes('poster-fallback-title'), 'no duplicate title inside poster-fallback');
  assert.ok(js.includes('rule-legend-fold'), 'compact collapsible rule legend present');
  assert.ok(js.includes('cal-grid-7'), '7-column calendar grid present');
  assert.ok(js.includes('cal-filter-bar'), 'unified calendar filter bar present');
  assert.ok(css.includes('.work-detail-sheet'), 'bottom sheet CSS present');
  assert.ok(css.includes('.cal-grid-7'), '7-column calendar grid CSS present');
  assert.ok(!css.includes('.poster-fallback-title'), 'dead CSS .poster-fallback-title removed');
  assert.ok(css.includes('.cal-filter-bar .seg'), 'mobile full-width centered calendar filter seg present');
  assert.ok(js.includes('function renderDialogBodyNodes('), 'confirmDialog renders structured numbered items');
  assert.ok(js.includes("class: 'tw works-ledger-tw'"), 'works table uses dedicated single-col mobile card class');
  assert.ok(css.includes('.cal-cell-dots .dot-sw'), 'calendar cell dots constrained inside cell');
  assert.ok(js.includes("class: 'cal-dot-more'") && css.includes('.cal-dot-more'), 'calendar >4 platforms show +N badge');
  assert.ok(
    js.includes('const spotPlaceholder = syncLabels.length') &&
      js.includes('/YouTube/') &&
      js.includes('/播客链接'),
    'spot deep-watch placeholder concise for 390px and driven by platform config'
  );
  assert.ok(
    js.includes("new Set(['drafting', 'ready', 'awaiting_publish', 'scheduled'])"),
    'pending-red filter explicitly limits to drafting/ready/awaiting_publish/scheduled and excludes idea'
  );
  assert.ok(js.includes("text: '选题期免检'"), 'idea works show neutral status instead of red badge in lists');
});

test('pending-red exclusion: idea works never count as active red in overview, faults, or attention', () => {
  for (const st of ['drafting', 'ready', 'awaiting_publish', 'scheduled']) {
    assert.equal(isActiveRedWork({ status: st, compliance_level: 'red', review_archived: 0 }), true);
    assert.equal(isActiveRedWork({ status: st, compliance_level: 'red', review_archived: 1 }), false);
  }
  for (const st of ['idea', 'published', 'restricted']) {
    assert.equal(isActiveRedWork({ status: st, compliance_level: 'red', review_archived: 0 }), false);
  }

  const att = buildAttention({
    kbOpenAlerts: [],
    wbFaults: [],
    redPendingWorks: [{ id: 'wk_idea_1', title: '选题中', status: 'idea', compliance_level: 'red' }],
    draftReadyWorks: [],
    now: Date.now(),
  });
  assert.equal(att.human.length, 0);
  assert.equal(att.auto.length, 0);
  assert.equal(att.badge, 0);
});

test('published + red enters editable within 3-day window and auto-archives when expired, while green/yellow stay unarchived', async () => {
  const env = await createTestEnv();
  try {
    const { app } = env;
    const now = Date.now();
    const fourDaysAgo = now - 4 * 24 * 3600 * 1000;
    const ins = app.ctx.db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, compliance_level, plan_date, published_at, version, created_by, created_at, updated_at)
       VALUES (?, ?, ?, 'B', ?, 'published', ?, '2026-12-13', ?, 1, 'test', ?, ?)`
    );
    ins.run('wk_pub_red_fresh', 'ext:pub_red_fresh', 'wechat_mp', '刚上线双图文', 'red', now, now, now);
    ins.run('wk_pub_red_01', 'ext:pub_red_01', 'wechat_mp', '超窗双图文', 'red', fourDaysAgo, now, now);
    ins.run('wk_pub_yel_01', 'ext:pub_yel_01', 'bilibili', '提前发布B站视频', 'yellow', fourDaysAgo, now, now);
    ins.run('wk_pub_grn_01', 'ext:pub_grn_01', 'zhihu_answer', '已发布知乎回答', 'green', fourDaysAgo, now, now);

    const rec = reconcilePublishedRedWorks(app.ctx.db, { audit: app.ctx.audit, now, cfg: app.ctx.cfg });
    assert.equal(rec.archived, 1);
    assert.equal(rec.editable, 1);

    const freshRed = app.ctx.db.prepare('SELECT * FROM works WHERE id = ?').get('wk_pub_red_fresh');
    const redRow = app.ctx.db.prepare('SELECT * FROM works WHERE id = ?').get('wk_pub_red_01');
    const yelRow = app.ctx.db.prepare('SELECT * FROM works WHERE id = ?').get('wk_pub_yel_01');
    const grnRow = app.ctx.db.prepare('SELECT * FROM works WHERE id = ?').get('wk_pub_grn_01');

    assert.equal(Number(freshRed.review_archived), 0);
    assert.equal(freshRed.edit_window_state, 'editable');

    assert.equal(Number(redRow.review_archived), 1);
    assert.equal(redRow.edit_window_state, 'expired');
    assert.equal(redRow.review_note, PUBLISHED_RED_ARCHIVE_NOTE);
    assert.ok(Number(redRow.review_archived_at) > 0);
    assert.equal(Number(yelRow.review_archived), 0);
    assert.equal(Number(grnRow.review_archived), 0);

    const auditRow = app.ctx.db
      .prepare("SELECT * FROM audit_logs WHERE action = 'work_auto_review_archive' AND target_id = ?")
      .get('wk_pub_red_01');
    assert.ok(auditRow, 'auto-archive must write an audit_logs entry');

    // Idempotent second run
    const rec2 = reconcilePublishedRedWorks(app.ctx.db, { audit: app.ctx.audit, now, cfg: app.ctx.cfg });
    assert.equal(rec2.archived, 0);
  } finally {
    await env.cleanup();
  }
});

test('ledger importer skips informational note rows and preserves byte-for-byte export', async () => {
  assert.equal(
    isLedgerNoteRow({
      title: '本周视频号 周二/四/六 已发，12-13 周日无视频号排期',
      lineRaw: '—',
      assetsCol: '—',
      statusRaw: '无需补稿',
    }),
    true
  );
  assert.equal(
    isLedgerNoteRow({
      title: '示例文章：自建资料站与托管方案对比',
      lineRaw: 'B端',
      assetsCol: '文案稿/a.md',
      statusRaw: '已发布',
    }),
    false
  );

  const env = await createTestEnv();
  try {
    const { app, tmpDir } = env;
    const ledgerPath = path.join(tmpDir, 'note-filter-ledger.md');
    const orig = [
      '# 台账',
      '',
      '| 日期 | 平台 | 变现线 | 标题 | 本地素材路径 | 状态 | 备注 |',
      '|---|---|---|---|---|---|---|',
      '| 2026-12-13 | B站 | C端 | 真实B站第2期视频 | `a.mp4` | 已发布 | 正常 |',
      '| 2026-12-13 | 微信视频号 | — | 本周视频号 周二/四/六 已发，12-13 周日无视频号排期 | — | 无需补稿 | 周日休更 |',
      '',
    ].join('\n');
    fs.writeFileSync(ledgerPath, orig, 'utf8');

    const rep = importLedger(app.ctx.db, app.ctx.cfg, { sourcePath: ledgerPath });
    assert.equal(rep.created, 1);
    assert.equal(rep.table2_rows, 1);
    assert.equal(rep.skipped.length, 1);

    const rows = app.ctx.db.prepare('SELECT title FROM works').all();
    assert.deepEqual(rows.map((r) => r.title), ['真实B站第2期视频']);

    const exp = exportLedger(app.ctx.db, app.ctx.cfg, { writeSource: false, sourcePath: ledgerPath });
    assert.equal(fs.readFileSync(exp.path, 'utf8'), orig);
  } finally {
    await env.cleanup();
  }
});

test('early-published future plan_date works render as published without red alert badge in calendar', () => {
  const js = readAllFrontendJs();
  const css = readAllFrontendCss();
  assert.ok(js.includes('const isEarlyPublished = isPub && Boolean(w.plan_date) && w.plan_date > todayStr;'));
  assert.ok(js.includes('已提前上线'));
  assert.ok(css.includes('.cal-dot.is-archived'));
});

test('pastel status card keeps copy on full-width lines and never squeezes the action', () => {
  const css = readAllFrontendCss();
  // 文案列有最小基准宽度，放不下时整卡换行
  assert.ok(/\.pastel-card\s*\{[^}]*flex-wrap:\s*wrap;/s.test(css));
  assert.ok(/\.pastel-card-main\s*\{[^}]*flex:\s*1 1 320px;/s.test(css));
  // 右侧操作不参与压缩，换行后靠右对齐
  assert.ok(/\.pastel-card\s*>\s*\.btn[\s\S]{0,120}flex:\s*0 0 auto;/s.test(css));
  // 标题与副标题防孤字
  assert.ok(/\.pastel-title\s*\{[^}]*text-wrap:\s*pretty;/s.test(css));
  assert.ok(/\.pastel-desc\s*\{[^}]*text-wrap:\s*pretty;/s.test(css));
});
