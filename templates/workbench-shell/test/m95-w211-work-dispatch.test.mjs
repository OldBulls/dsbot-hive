import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import { applyMigrations } from '../src/db.mjs';
import { todayShanghai, nowMs } from '../src/lib/time.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

test('M95 #W211: migration 0010 adds dispatched_at / dispatched_to idempotently with NULL default', async () => {
  const env = await createTestEnv();
  try {
    const db = env.app.ctx.db;
    const cols = db.prepare('PRAGMA table_info(works)').all().map((c) => c.name);
    assert.ok(cols.includes('dispatched_at'), 'works 表应包含 dispatched_at 列');
    assert.ok(cols.includes('dispatched_to'), 'works 表应包含 dispatched_to 列');

    const migrations = db
      .prepare('SELECT version, name FROM schema_migrations ORDER BY version ASC')
      .all();
    assert.ok(
      migrations.some((m) => Number(m.version) === 3 && m.name === '0003_content_core.sql'),
      'schema_migrations 应记录 0003_content_core.sql（含 dispatched_at / dispatched_to）'
    );

    // 幂等重复执行迁移不得报错且数量不变、既有 0001-0005 校验和完好
    const beforeCount = migrations.length;
    assert.doesNotThrow(() => applyMigrations(db));
    const afterCount = Number(db.prepare('SELECT COUNT(*) AS c FROM schema_migrations').get().c);
    assert.equal(afterCount, beforeCount);

    // 既有老数据写入不指定派单字段时默认 NULL
    const now = nowMs();
    db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, version, created_by, created_at, updated_at)
       VALUES (?, ?, ?, 'B', ?, 'idea', ?, 1, 'admin', ?, ?)`
    ).run('01M9W211000000000000000001', 'ext:w211_mig_1', 'zhihu_article', '老数据选题', todayShanghai(), now, now);
    const row = db
      .prepare('SELECT dispatched_at, dispatched_to FROM works WHERE id = ?')
      .get('01M9W211000000000000000001');
    assert.equal(row.dispatched_at, null);
    assert.equal(row.dispatched_to, null);
  } finally {
    await env.cleanup();
  }
});

test('M95 #W211: POST /api/works/:id/dispatch dual auth, idempotency, status gate, undispatched queue & PATCH clear', async () => {
  const env = await createTestEnv();
  try {
    const db = env.app.ctx.db;
    const today = todayShanghai();
    const now = nowMs();
    const botName = env.cfg.bot_names[0];
    const botHeaders = {
      Authorization: `Bearer ${env.keys.botKey}`,
      'X-Bot-Name': botName,
    };

    const ins = db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, short_title, status, plan_date, published_at, review_archived, version, created_by, created_at, updated_at)
       VALUES (?, ?, ?, 'B', ?, ?, ?, ?, ?, 0, 1, 'admin', ?, ?)`
    );
    const id1 = '01M9S2SGGRY8EGAV83BBHT457T';
    const id2 = '01M9S2SHDZF41QWBFFTAVH1EYE';
    const id3 = '01M9W211000000000000000003';
    const idDrafting = '01M9W211000000000000000004';
    const idPublished = '01M9W211000000000000000005';

    ins.run(id1, 'ext:w211_1', 'xhs_note', '小红书真实结构选题1', '选题1', 'idea', today, null, now, now);
    ins.run(id2, 'ext:w211_2', 'zhihu_article', '知乎真实结构选题2', '选题2', 'idea', today, null, now + 1, now + 1);
    ins.run(id3, 'ext:w211_3', 'douyin', '抖音未派选题3', '选题3', 'idea', today, null, now + 2, now + 2);
    ins.run(idDrafting, 'ext:w211_4', 'zhihu_article', '已在撰稿的稿子', '撰稿中', 'drafting', today, null, now + 3, now + 3);
    ins.run(idPublished, 'ext:w211_5', 'bilibili', '已发布稿子', '已发布', 'published', today, now, now + 4, now + 4);

    // 1. 鉴权校验：无凭证 401、只读 403、缺少 CSRF 403
    const rUnauth = await httpRequest({
      port: env.port,
      method: 'POST',
      path: `/api/works/${id1}/dispatch`,
      body: { to: '🎯知乎增长' },
    });
    assert.equal(rUnauth.status, 401);

    const ro = await loginRole(env.port, env.keys.readonlyKey);
    const rRo = await httpRequest({
      port: env.port,
      method: 'POST',
      path: `/api/works/${id1}/dispatch`,
      headers: { Cookie: ro.cookie, 'X-CSRF-Token': ro.csrf },
      body: { to: '🎯知乎增长' },
    });
    assert.equal(rRo.status, 403);

    const admin = await loginRole(env.port, env.keys.adminKey);
    const rNoCsrf = await httpRequest({
      port: env.port,
      method: 'POST',
      path: `/api/works/${id1}/dispatch`,
      headers: { Cookie: admin.cookie },
      body: { to: '🎯知乎增长' },
    });
    assert.equal(rNoCsrf.status, 403);

    // 2. 入参校验：空 to 400、不存在 id 404
    const rBadTo = await httpRequest({
      port: env.port,
      method: 'POST',
      path: `/api/works/${id1}/dispatch`,
      headers: botHeaders,
      body: { to: '   ' },
    });
    assert.equal(rBadTo.status, 400);

    const rNotFound = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/works/01M9W211000000000000000099/dispatch',
      headers: botHeaders,
      body: { to: '🎯知乎增长' },
    });
    assert.equal(rNotFound.status, 404);

    // 3. 初始 production-queue 3 条均未派单
    const q0 = await httpRequest({
      port: env.port,
      path: '/api/works/production-queue',
      headers: botHeaders,
    });
    assert.equal(q0.status, 200);
    assert.equal(q0.json.total, 3);
    for (const item of q0.json.items) {
      assert.equal(item.dispatched, false);
      assert.equal(item.dispatched_at, null);
      assert.equal(item.dispatched_to, null);
    }

    // 4. Bot Bearer 派第 1 条给 🎯知乎增长 -> 200
    const d1 = await httpRequest({
      port: env.port,
      method: 'POST',
      path: `/api/works/${id1}/dispatch`,
      headers: botHeaders,
      body: { to: '🎯知乎增长' },
    });
    assert.equal(d1.status, 200);
    assert.equal(d1.json.dispatched, true);
    assert.equal(d1.json.already_dispatched, false);
    assert.equal(d1.json.dispatched_to, '🎯知乎增长');
    assert.ok(Number(d1.json.dispatched_at) > 0);
    assert.equal(d1.json.work.dispatched_to, '🎯知乎增长');
    assert.equal(d1.json.work.dispatched_at, d1.json.dispatched_at);
    assert.equal(d1.json.work.status, 'idea', '派单不改变作品状态');

    // 浏览器管理员 Cookie+CSRF 派第 2 条给 🎯知乎增长 -> 200
    const d2 = await httpRequest({
      port: env.port,
      method: 'POST',
      path: `/api/works/${id2}/dispatch`,
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
      body: { to: '🎯知乎增长' },
    });
    assert.equal(d2.status, 200);
    assert.equal(d2.json.dispatched, true);
    assert.equal(d2.json.already_dispatched, false);
    assert.equal(d2.json.dispatched_to, '🎯知乎增长');

    // 验证审计记录 work_dispatched 与 actor_label
    const auditBeforeDup = db
      .prepare("SELECT actor_role, actor_label, target_id, detail_json FROM audit_logs WHERE action = 'work_dispatched' ORDER BY id ASC")
      .all();
    assert.equal(auditBeforeDup.length, 2);
    assert.equal(auditBeforeDup[0].actor_role, 'bot');
    assert.equal(auditBeforeDup[0].actor_label, botName);
    assert.equal(auditBeforeDup[0].target_id, id1);
    assert.equal(auditBeforeDup[1].actor_role, 'admin');
    assert.equal(auditBeforeDup[1].target_id, id2);

    // 5. 重复派同一条给另一目标 -> 200 幂等、不覆盖原派单人、不重复写审计
    const d1Dup = await httpRequest({
      port: env.port,
      method: 'POST',
      path: `/api/works/${id1}/dispatch`,
      headers: botHeaders,
      body: { to: '📝爆款文案' },
    });
    assert.equal(d1Dup.status, 200);
    assert.equal(d1Dup.json.dispatched, true);
    assert.equal(d1Dup.json.already_dispatched, true);
    assert.equal(d1Dup.json.dispatched_to, '🎯知乎增长', '重复派单不得覆盖原 dispatched_to');
    assert.equal(d1Dup.json.dispatched_at, d1.json.dispatched_at, '重复派单不得改写原 dispatched_at');

    const auditAfterDup = db
      .prepare("SELECT COUNT(*) AS c FROM audit_logs WHERE action = 'work_dispatched' AND target_id = ?")
      .get(id1);
    assert.equal(Number(auditAfterDup.c), 1, '重复派单不得重复写入审计日志');

    // 6. GET /api/works/production-queue 与 ?undispatched=1 过滤
    const qAll = await httpRequest({
      port: env.port,
      path: '/api/works/production-queue',
      headers: botHeaders,
    });
    assert.equal(qAll.status, 200);
    assert.equal(qAll.json.total, 3);
    const byId = new Map(qAll.json.items.map((x) => [x.id, x]));
    assert.equal(byId.get(id1).dispatched, true);
    assert.equal(byId.get(id1).dispatched_to, '🎯知乎增长');
    assert.equal(byId.get(id2).dispatched, true);
    assert.equal(byId.get(id3).dispatched, false);
    assert.equal(byId.get(id3).dispatched_to, null);

    const qUndisp = await httpRequest({
      port: env.port,
      path: '/api/works/production-queue?undispatched=1',
      headers: botHeaders,
    });
    assert.equal(qUndisp.status, 200);
    assert.equal(qUndisp.json.total, 1);
    assert.equal(qUndisp.json.items[0].id, id3);
    assert.equal(qUndisp.json.items[0].dispatched, false);
    assert.equal(Object.keys(qUndisp.json.by_platform).length, 1);
    assert.equal(qUndisp.json.by_platform.douyin[0].id, id3);

    // 7. 状态门槛：drafting / published 派单返回 409 并附中文原因
    const rDrafting = await httpRequest({
      port: env.port,
      method: 'POST',
      path: `/api/works/${idDrafting}/dispatch`,
      headers: botHeaders,
      body: { to: '🎯知乎增长' },
    });
    assert.equal(rDrafting.status, 409);
    assert.match(rDrafting.json?.error?.message || '', /idea|选题|撰稿/);

    const rPub = await httpRequest({
      port: env.port,
      method: 'POST',
      path: `/api/works/${idPublished}/dispatch`,
      headers: botHeaders,
      body: { to: '🎯知乎增长' },
    });
    assert.equal(rPub.status, 409);

    // 8. PATCH /api/works/:id 传 dispatched_at: null 同时清空 dispatched_to
    const g2 = await httpRequest({
      port: env.port,
      path: `/api/works/${id2}`,
      headers: { Cookie: admin.cookie },
    });
    const rBadPatch = await httpRequest({
      port: env.port,
      method: 'PATCH',
      path: `/api/works/${id2}`,
      headers: {
        Cookie: admin.cookie,
        'X-CSRF-Token': admin.csrf,
        'If-Match': g2.headers.etag,
      },
      body: { dispatched_at: 123456 },
    });
    assert.equal(rBadPatch.status, 400, 'PATCH dispatched_at 非 null 应拒绝');

    const rClear = await httpRequest({
      port: env.port,
      method: 'PATCH',
      path: `/api/works/${id2}`,
      headers: {
        Cookie: admin.cookie,
        'X-CSRF-Token': admin.csrf,
        'If-Match': g2.headers.etag,
      },
      body: { dispatched_at: null },
    });
    assert.equal(rClear.status, 200);
    assert.equal(rClear.json.work.dispatched_at, null);
    assert.equal(rClear.json.work.dispatched_to, null);

    // 撤回后回到 ?undispatched=1 队列
    const qAfterClear = await httpRequest({
      port: env.port,
      path: '/api/works/production-queue?undispatched=1',
      headers: botHeaders,
    });
    assert.equal(qAfterClear.status, 200);
    assert.equal(qAfterClear.json.total, 2);
    assert.ok(qAfterClear.json.items.some((x) => x.id === id2));

    // 9. 内容 Bot 接单后走现有 PATCH /api/bot/works/:id 将 status 推到 drafting，派单记录保留且不再可重复派单
    const rToDrafting = await httpRequest({
      port: env.port,
      method: 'PATCH',
      path: `/api/bot/works/${id1}`,
      headers: {
        ...botHeaders,
        'If-Match': d1.headers.etag,
        'Idempotency-Key': 'w211-idea-to-drafting-001',
      },
      body: { status: 'drafting' },
    });
    assert.equal(rToDrafting.status, 200);
    assert.equal(rToDrafting.json.work.status, 'drafting');
    assert.equal(rToDrafting.json.work.dispatched_to, '🎯知乎增长');

    const rAfterDrafting = await httpRequest({
      port: env.port,
      method: 'POST',
      path: `/api/works/${id1}/dispatch`,
      headers: botHeaders,
      body: { to: '📝爆款文案' },
    });
    assert.equal(rAfterDrafting.status, 409);

    // 10. zh-codes.mjs 与 public/components/i18n.js 逐字节一致且含 work_dispatched
    const zhCodes = fs.readFileSync(path.join(ROOT, 'src/lib/zh-codes.mjs'), 'utf8');
    const i18nJs = fs.readFileSync(path.join(ROOT, 'public/components/i18n.js'), 'utf8');
    assert.equal(zhCodes, i18nJs);
    assert.ok(zhCodes.includes("work_dispatched: '派单给内容 Bot'"));
  } finally {
    await env.cleanup();
  }
});
