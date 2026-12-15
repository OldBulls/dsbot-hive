import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createTestEnv, httpRequest } from './helpers.mjs';
import { exportLedger, importLedger } from '../src/importers/ledger.mjs';
import { importQuestionPool } from '../src/importers/question-pool.mjs';
import { importChapters } from '../src/importers/chapters.mjs';

test('M3-G4 zero-fake-data import idempotency, byte-for-byte export, CAS guard, and /api/bot/* writes', async () => {
  const env = await createTestEnv();
  try {
    const { tmpDir, cfg, app, port, keys } = env;

    // Copy real ledger & question-pool to temp dir so we never touch real files;
    // when running in public-only template (no author user/ paths), synthesize minimal valid fixtures.
    const ledgerCopy = path.join(tmpDir, 'content-ledger.md');
    const poolCopy = path.join(tmpDir, 'question-pool.md');
    const hasRealSources = Boolean(
      cfg.sources?.ledger &&
        cfg.sources?.question_pool &&
        fs.existsSync(cfg.sources.ledger) &&
        fs.existsSync(cfg.sources.question_pool)
    );
    if (hasRealSources) {
      fs.copyFileSync(cfg.sources.ledger, ledgerCopy);
      fs.copyFileSync(cfg.sources.question_pool, poolCopy);
    } else {
      fs.writeFileSync(
        ledgerCopy,
        [
          '# 内容发布台账',
          '',
          '## 二、全量作品台账',
          '',
          '| 日期 | 平台 | 变现线 | 标题 | 状态 | 备注 |',
          '|---|---|---|---|---|---|',
          '| 2026-12-12 | 抖音 | B端 | 合成测试作品一 | 草稿就绪 | - |',
          '| 2026-12-13 | 知乎文章 | C端 | 合成测试作品二 | 选题中 | - |',
          '',
        ].join('\n'),
        'utf8'
      );
      fs.writeFileSync(
        poolCopy,
        [
          '# 知乎问题池',
          '',
          '## 第 1 轮精选',
          '',
          '| 问题标题 | 链接 | 关注者/浏览/回答 | 关键词 | 变现线 | 状态 |',
          '|---|---|---|---|---|---|',
          '| 测试主池问题一 | https://www.zhihu.com/question/600001001 | 120 / 50000 / 8 | AI | B端 | 待写 |',
          '| 测试主池问题二 | https://www.zhihu.com/question/600001002 | 90 / 32000 / 5 | 知识库 | C端 | 待写 |',
          '',
        ].join('\n'),
        'utf8'
      );
    }
    const origBytes = fs.readFileSync(ledgerCopy);

    // Run import 3 times -> idempotent
    let r1, r2, r3;
    for (let i = 0; i < 3; i++) {
      r1 = importLedger(app.ctx.db, cfg, { sourcePath: ledgerCopy });
      r2 = importQuestionPool(app.ctx.db, cfg, { sourcePath: poolCopy });
      r3 = importChapters(app.ctx.db, cfg);
    }

    const worksCount = Number(app.ctx.db.prepare('SELECT COUNT(*) AS c FROM works').get().c);
    // P2-5 assertion: works == table2_rows + table1_unmerged AND table1_merged == 2
    assert.equal(worksCount, r1.table2_rows + r1.table1_unmerged);
    if (hasRealSources) {
      assert.equal(r1.table1_merged, 2);
    }

    const mainQ = Number(app.ctx.db.prepare("SELECT COUNT(*) AS c FROM qa_questions WHERE pool='main'").get().c);
    assert.equal(mainQ, r2.main);
    if (hasRealSources) {
      assert.ok(mainQ >= 15, `Expected at least 15 real main questions, got ${mainQ}`);
      assert.ok(r3.updated >= 1 || r3.matched >= 1);
    } else {
      assert.ok(mainQ >= 2, `Expected synthetic main questions imported, got ${mainQ}`);
    }

    // P2-3: Byte-for-byte identical export
    const exp = exportLedger(app.ctx.db, cfg, { writeSource: false, sourcePath: ledgerCopy });
    const exportedBytes = fs.readFileSync(exp.path);
    assert.equal(Buffer.compare(origBytes, exportedBytes), 0, 'Exported ledger must be byte-for-byte identical');

    // --write-source CAS guard: modify ledgerCopy after import -> must throw CONFLICT
    fs.appendFileSync(ledgerCopy, '\n<!-- external edit -->\n');
    assert.throws(
      () => exportLedger(app.ctx.db, cfg, { writeSource: true, sourcePath: ledgerCopy }),
      (err) => err.code === 'CONFLICT'
    );

    // /api/bot/* endpoints + 24h idempotency & 422 payload conflict
    const botHdrs = (idemKey) => ({
      Authorization: `Bearer ${keys.botKey}`,
      'X-Bot-Name': 'social_ops',
      'Idempotency-Key': idemKey,
    });

    const w1 = await httpRequest({
      port,
      method: 'POST',
      path: '/api/bot/works',
      headers: botHdrs('bot_work_idem_001'),
      body: {
        ext_key: 'bot:test:work1',
        platform: 'douyin',
        line: 'B',
        title: 'Bot 自动写入测试作品',
        status: 'drafting',
        plan_date: '2026-12-12',
      },
    });
    assert.equal(w1.status, 201);
    const workId = w1.json.work.id;

    // Replay same key + same payload -> exact replay
    const w1Replay = await httpRequest({
      port,
      method: 'POST',
      path: '/api/bot/works',
      headers: botHdrs('bot_work_idem_001'),
      body: {
        ext_key: 'bot:test:work1',
        platform: 'douyin',
        line: 'B',
        title: 'Bot 自动写入测试作品',
        status: 'drafting',
        plan_date: '2026-12-12',
      },
    });
    assert.equal(w1Replay.status, 201);
    assert.equal(w1Replay.json.work.id, workId);

    // Same key + different payload -> 422
    const w1Conflict = await httpRequest({
      port,
      method: 'POST',
      path: '/api/bot/works',
      headers: botHdrs('bot_work_idem_001'),
      body: {
        ext_key: 'bot:test:work1',
        platform: 'douyin',
        line: 'B',
        title: '改了标题',
        status: 'drafting',
      },
    });
    assert.equal(w1Conflict.status, 422);
    assert.equal(w1Conflict.json.error.code, 'IDEMPOTENCY_CONFLICT');

    // PATCH work with If-Match
    const p1 = await httpRequest({
      port,
      method: 'PATCH',
      path: `/api/bot/works/${workId}`,
      headers: { ...botHdrs('bot_patch_001'), 'If-Match': `"${w1.json.work.version}"` },
      body: { status: 'ready' },
    });
    assert.equal(p1.status, 200);
    assert.equal(p1.json.work.status, 'ready');

    // POST metrics
    const m1 = await httpRequest({
      port,
      method: 'POST',
      path: '/api/bot/metrics',
      headers: botHdrs('bot_metric_001'),
      body: { work_id: workId, views: 1200, likes: 45, favorites: 12, comments: 5 },
    });
    assert.equal(m1.status, 201);

    // PUT snapshot
    const s1 = await httpRequest({
      port,
      method: 'PUT',
      path: '/api/bot/snapshots/wechat_mp_status',
      headers: botHdrs('bot_snap_001'),
      body: { draft_count: 2, last_checked: '2026-12-10T22:00:00+08:00' },
    });
    assert.equal(s1.status, 200);
  } finally {
    await env.cleanup();
  }
});
