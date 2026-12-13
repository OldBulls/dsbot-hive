/**
 * 自动化三段单测：幂等、租约、stale、复盘卡（含数据待补）、黄灯降噪、时区日界、只读面板。
 * 全部用内存库，零外部依赖。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { openDb } from '../src/db.mjs';
import {
  AutomationEngine,
  acquireLease,
  buildRetroCard,
  normalizeAutomationConfig,
  readLease,
  releaseLease,
  stageKey,
} from '../src/lib/automation.mjs';
import { TableAutomationSource } from '../src/lib/automation-source.mjs';
import { automationRoutes } from '../src/routes/automation.mjs';

const HOUR = 3600 * 1000;

function makeCtx(overrides = {}) {
  const db = openDb(':memory:');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-'));
  const cfg = {
    home_dir: dir,
    automation: normalizeAutomationConfig({ retroDir: path.join(dir, 'digests'), ...overrides }),
  };
  return { db, cfg, dir };
}

let seq = 0;
function insertItem(db, { publishedAt, level = 'green', observe = '', title = '示例条目' }) {
  seq += 1;
  const id = `item-${seq}`;
  const now = Date.now();
  db.prepare(
    `INSERT INTO automation_items(id, title, platform, published_at, compliance_level, observe_state, url, copy_path, cover_path, created_at, updated_at)
     VALUES (?, ?, '', ?, ?, ?, '', '', '', ?, ?)`
  ).run(id, title, publishedAt, level, observe, now, now);
  return id;
}

/** 让「最新指标」可控：默认无数据，hasData 时给一组数字。 */
class StubSource extends TableAutomationSource {
  constructor(db, { hasData = false } = {}) {
    super(db);
    this.hasData = hasData;
  }

  latestMetrics() {
    return this.hasData
      ? { hasData: true, views: 1200, likes: 80, comments: 12, favorites: 30, shares: 6 }
      : { hasData: false, views: null, likes: null, comments: null, favorites: null, shares: null };
  }
}

function engineOf(db, cfg, source, sink = null) {
  return new AutomationEngine({ db, cfg, source, sink });
}

test('取样幂等：连跑两次只写一条样本、只留一个完成标记', async () => {
  const { db, cfg } = makeCtx();
  const publishedAt = 1_700_000_000_000;
  const id = insertItem(db, { publishedAt });
  const engine = engineOf(db, cfg, new StubSource(db, { hasData: true }));
  const now = publishedAt + 25 * HOUR;

  const first = await engine.tick({ now });
  const second = await engine.tick({ now: now + 60_000 });

  assert.equal(first.counts.sampled, 1);
  assert.equal(second.counts.sampled, 0, '第二轮不应重复取样');
  const rows = db.prepare('SELECT * FROM automation_samples WHERE item_id = ?').all(id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].stage, stageKey('sample', 24));
  assert.equal(rows[0].has_data, 1);
  assert.equal(Number(rows[0].views), 1200);
});

test('无数据也要落记录：写「无数据可取样」样本，不伪造数字', async () => {
  const { db, cfg } = makeCtx();
  const publishedAt = 1_700_000_000_000;
  const id = insertItem(db, { publishedAt });
  const engine = engineOf(db, cfg, new StubSource(db, { hasData: false }));
  const res = await engine.tick({ now: publishedAt + 25 * HOUR });

  assert.equal(res.counts.noData, 1);
  const row = db.prepare('SELECT * FROM automation_samples WHERE item_id = ?').get(id);
  assert.equal(row.has_data, 0);
  assert.match(String(row.note), /无数据可取样/);
  assert.equal(row.views, null);
});

test('租约锁：不同持有者不能同时跑，过期后可接管', async () => {
  const { db } = makeCtx();
  const now = 1_700_000_000_000;
  assert.equal(acquireLease(db, { owner: 'tick', ttlMs: 90_000, now }), true);
  assert.equal(acquireLease(db, { owner: 'cli', ttlMs: 90_000, now: now + 30_000 }), false, '租约未过期应互斥');
  assert.equal(acquireLease(db, { owner: 'tick', ttlMs: 90_000, now: now + 30_000 }), true, '同一持有者可续租');
  assert.equal(acquireLease(db, { owner: 'cli', ttlMs: 90_000, now: now + 120_000 }), true, '过期后应可接管');
  assert.equal(readLease(db, now + 120_000).owner, 'cli');
  releaseLease(db);
  assert.equal(readLease(db, now + 120_000).held, false);
});

test('双跑互斥：tick 拿不到租约时直接返回 lease_held，不写任何东西', async () => {
  const { db, cfg } = makeCtx();
  const publishedAt = 1_700_000_000_000;
  insertItem(db, { publishedAt });
  acquireLease(db, { owner: 'another-process', ttlMs: 90_000, now: Date.now() });
  const engine = engineOf(db, cfg, new StubSource(db, { hasData: true }));
  const res = await engine.tick({ now: publishedAt + 25 * HOUR });
  assert.equal(res.skipped, 'lease_held');
  assert.equal(res.counts.scanned, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM automation_samples').get().c, 0);
});

test('过期跳过：超过 staleSkipDays 的取样点标 skipped_stale，不补数据', async () => {
  const { db, cfg } = makeCtx({ staleSkipDays: 7 });
  const publishedAt = 1_700_000_000_000;
  const id = insertItem(db, { publishedAt });
  const engine = engineOf(db, cfg, new StubSource(db, { hasData: true }));
  const res = await engine.tick({ now: publishedAt + 10 * 24 * HOUR });

  assert.equal(res.counts.staleSkipped, 2, '24h 与 72h 都应标过期');
  assert.equal(res.counts.sampled, 0);
  const marks = db
    .prepare("SELECT stage, status FROM automation_marks WHERE item_id = ? AND stage LIKE 'sample_%' ORDER BY stage")
    .all(id);
  assert.deepEqual(
    marks.map((m) => `${m.stage}:${m.status}`),
    ['sample_24h:skipped_stale', 'sample_72h:skipped_stale']
  );
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM automation_samples WHERE item_id = ?').get(id).c, 0);
});

test('复盘卡：有数据生成正式卡，没数据生成「数据待补」raw 卡', async () => {
  const withData = makeCtx();
  const p1 = 1_700_000_000_000;
  insertItem(withData.db, { publishedAt: p1, title: '示例长文' });
  const e1 = engineOf(withData.db, withData.cfg, new StubSource(withData.db, { hasData: true }));
  const r1 = await e1.tick({ now: p1 + 73 * HOUR });
  assert.equal(r1.counts.retroDone, 1);
  const files1 = fs.readdirSync(path.join(withData.dir, 'digests'));
  assert.equal(files1.length, 1);
  const content1 = fs.readFileSync(path.join(withData.dir, 'digests', files1[0]), 'utf8');
  assert.match(content1, /status: published/);
  assert.match(content1, /24h：播放\/阅读 1200/);
  assert.match(content1, /doc_type: digest/);

  const noData = makeCtx();
  insertItem(noData.db, { publishedAt: p1, title: '示例短文' });
  const e2 = engineOf(noData.db, noData.cfg, new StubSource(noData.db, { hasData: false }));
  const r2 = await e2.tick({ now: p1 + 73 * HOUR });
  assert.equal(r2.counts.retroPending, 1);
  const files2 = fs.readdirSync(path.join(noData.dir, 'digests'));
  const content2 = fs.readFileSync(path.join(noData.dir, 'digests', files2[0]), 'utf8');
  assert.match(content2, /status: raw/);
  assert.match(content2, /数据待补/);
});

test('复盘卡补数据：下一轮取到数据后同一张卡被补齐', async () => {
  const { db, cfg, dir } = makeCtx();
  const p1 = 1_700_000_000_000;
  const id = insertItem(db, { publishedAt: p1, title: '示例条目' });
  const source = new StubSource(db, { hasData: false });
  const engine = engineOf(db, cfg, source);

  await engine.tick({ now: p1 + 73 * HOUR });
  const mark1 = db.prepare("SELECT * FROM automation_marks WHERE item_id = ? AND stage = 'retro_card'").get(id);
  assert.equal(mark1.status, 'done');
  assert.match(mark1.detail_json, /"pending_data":true/);

  // 手动把标记改回可重试，模拟「数据到齐后重跑」
  db.prepare("UPDATE automation_marks SET status = 'failed' WHERE item_id = ? AND stage = 'retro_card'").run(id);
  source.hasData = true;
  const res = await engine.tick({ now: p1 + 80 * HOUR });
  assert.equal(res.counts.retroRetried, 1);
  const files = fs.readdirSync(path.join(dir, 'digests'));
  const content = fs.readFileSync(path.join(dir, 'digests', files[0]), 'utf8');
  assert.match(content, /status: published/);
});

test('黄灯降噪：满配置小时数后降级为观察中，不重复降级', async () => {
  const { db, cfg } = makeCtx({ yellowDowngradeHours: 48 });
  const p1 = 1_700_000_000_000;
  const id = insertItem(db, { publishedAt: p1, level: 'yellow' });
  const engine = engineOf(db, cfg, new StubSource(db, { hasData: false }));

  const before = await engine.tick({ now: p1 + 47 * HOUR });
  assert.equal(before.counts.downgraded, 0);
  assert.equal(db.prepare('SELECT observe_state FROM automation_items WHERE id = ?').get(id).observe_state, '');

  const after = await engine.tick({ now: p1 + 49 * HOUR });
  assert.equal(after.counts.downgraded, 1);
  assert.equal(db.prepare('SELECT observe_state FROM automation_items WHERE id = ?').get(id).observe_state, 'observed');

  const again = await engine.tick({ now: p1 + 60 * HOUR });
  assert.equal(again.counts.downgraded, 0, '已降级的不应重复计数');
});

test('阈值配置化：改 sampleMilestones / retroAtHours 立即改变行为', async () => {
  const { db, cfg } = makeCtx({ sampleMilestones: [1], retroAtHours: 2 });
  const p1 = 1_700_000_000_000;
  insertItem(db, { publishedAt: p1 });
  const engine = engineOf(db, cfg, new StubSource(db, { hasData: true }));
  const res = await engine.tick({ now: p1 + 3 * HOUR });
  assert.equal(res.counts.sampled, 1);
  assert.equal(res.counts.retroDone, 1);
  const stages = db.prepare('SELECT stage FROM automation_samples').all().map((r) => r.stage);
  assert.deepEqual(stages, ['sample_1h']);
});

test('时区日界：复盘卡文件名按 Asia/Shanghai 的日期，不用 UTC', () => {
  const config = normalizeAutomationConfig({});
  const item = { id: 'x', title: '标题', platform: 'zhihu', publishedAt: Date.UTC(2026, 2, 1, 2, 0) };

  // 2026-03-01T15:30Z = 上海 2026-03-01 23:30 → 应落在 03-01
  const a = buildRetroCard(item, [], { config, now: Date.UTC(2026, 2, 1, 15, 30), pending: true });
  assert.match(a.relPath, /^20260301-/);

  // 2026-03-01T16:30Z = 上海 2026-03-02 00:30 → 应落在 03-02
  const b = buildRetroCard(item, [], { config, now: Date.UTC(2026, 2, 1, 16, 30), pending: true });
  assert.match(b.relPath, /^20260302-/);
});

test('面板只读：只有 GET summary，没有任何写路由', () => {
  assert.ok(Array.isArray(automationRoutes));
  assert.ok(automationRoutes.length >= 1);
  for (const route of automationRoutes) {
    assert.equal(route.method, 'GET', `${route.pattern} 不允许写方法`);
    assert.match(route.pattern, /^\/api\/automation\//);
  }
});

test('面板数据：下次 tick、上次计数、队列与最近执行都能取到', async () => {
  const { db, cfg } = makeCtx();
  const p1 = 1_700_000_000_000;
  insertItem(db, { publishedAt: p1 });
  const engine = engineOf(db, cfg, new StubSource(db, { hasData: true }));
  await engine.tick({ now: p1 + 25 * HOUR });

  const summary = engine.summary([
    { startedAt: p1, ok: true, message: '自动巡检 1 条：取样 1' },
  ]);
  assert.equal(summary.enabled, true);
  assert.equal(summary.lastCounts.sampled, 1);
  assert.ok(summary.nextTickAt > summary.lastRunAt);
  assert.equal(summary.queuePending, 0);
  assert.equal(summary.recentRuns.length, 1);
  assert.equal(summary.thresholds.retroAtHours, 72);
  assert.deepEqual(summary.milestones, [24, 72]);
});

test('投递失败进入补发队列，下一轮重试成功后清账', async () => {
  const { db, cfg } = makeCtx();
  const p1 = 1_700_000_000_000;
  const id = insertItem(db, { publishedAt: p1 });
  let attempts = 0;
  const sink = {
    async deliver() {
      attempts += 1;
      if (attempts === 1) throw new Error('知识库暂不可达');
      return { via: 'sink' };
    },
  };
  const engine = engineOf(db, cfg, new StubSource(db, { hasData: true }), sink);

  const first = await engine.tick({ now: p1 + 73 * HOUR });
  assert.equal(first.counts.failed, 1);
  assert.equal(engine.summary().queuePending, 1);

  const second = await engine.tick({ now: p1 + 74 * HOUR });
  assert.equal(second.counts.retroRetried, 1);
  assert.equal(engine.summary().queuePending, 0);
  const mark = db.prepare("SELECT status FROM automation_marks WHERE item_id = ? AND stage = 'retro_card'").get(id);
  assert.equal(mark.status, 'done');
  assert.equal(attempts, 2);
});

test('停用开关：enabled=false 时 tick 直接跳过', async () => {
  const { db, cfg } = makeCtx({ enabled: false });
  insertItem(db, { publishedAt: 1_700_000_000_000 });
  const engine = engineOf(db, cfg, new StubSource(db, { hasData: true }));
  const res = await engine.tick({ now: 1_700_000_000_000 + 100 * HOUR });
  assert.equal(res.skipped, 'disabled');
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM automation_samples').get().c, 0);
});
