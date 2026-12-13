/**
 * 通用底座基础设施单测：守卫 / 鉴权 / 迁移 / 路由
 * 只用 node:test 与内置 fetch，零第三方依赖。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { openDb } from '../src/db.mjs';
import { WbError } from '../src/http/errors.mjs';
import { checkRequestGuards, readJsonBody } from '../src/http/guard.mjs';
import { AuthManager } from '../src/http/auth.mjs';
import { AuditLogger } from '../src/lib/audit.mjs';
import { sha256Hex } from '../src/lib/hash.mjs';
import { compileRoutes } from '../src/http/router.mjs';
import { pagerModel } from '../public/components/pager.js';
import { coverTierOfRatio, coverRatioOf, setCoverProfiles } from '../public/components/cover.js';

function fakeReq({ method = 'GET', host = '127.0.0.1:8788', headers = {}, url = '/' } = {}) {
  return { method, url, headers: { host, ...headers }, socket: { remoteAddress: '127.0.0.1' } };
}

const CFG = { allowed_hosts: ['127.0.0.1:8788'] };

test('守卫：Host 不在白名单直接拒绝', () => {
  assert.throws(() => checkRequestGuards(fakeReq({ host: 'evil.example:8788' }), CFG), (err) => {
    assert.equal(err.code, 'HOST_FORBIDDEN');
    assert.equal(err.status, 403);
    return true;
  });
});

test('守卫：写请求必须 JSON 且 Origin 必须同源', () => {
  assert.throws(
    () => checkRequestGuards(fakeReq({ method: 'POST', headers: { 'content-type': 'text/plain' } }), CFG),
    (err) => err.code === 'UNSUPPORTED_MEDIA_TYPE'
  );
  assert.throws(
    () =>
      checkRequestGuards(
        fakeReq({ method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' } }),
        CFG
      ),
    (err) => err.code === 'ORIGIN_FORBIDDEN'
  );
  assert.doesNotThrow(() =>
    checkRequestGuards(
      fakeReq({ method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://127.0.0.1:8788' } }),
      CFG
    )
  );
});

test('守卫：跨站顶层文档导航放行，带查询参数则拦', () => {
  const nav = { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' };
  assert.doesNotThrow(() => checkRequestGuards(fakeReq({ headers: nav, url: '/' }), CFG));
  assert.throws(
    () => checkRequestGuards(fakeReq({ headers: nav, url: '/?key=abc' }), CFG),
    (err) => err.code === 'ORIGIN_FORBIDDEN'
  );
});

test('守卫：请求体超上限直接 413', () => {
  assert.throws(
    () => checkRequestGuards(fakeReq({ method: 'POST', headers: { 'content-type': 'application/json', 'content-length': String(3 * 1024 * 1024) } }), CFG),
    (err) => err.code === 'BODY_TOO_LARGE'
  );
});

test('守卫：非法 JSON 体报中文错误', async () => {
  const req = new (await import('node:stream')).PassThrough();
  req.headers = {};
  const p = readJsonBody(req);
  req.end('{oops');
  await assert.rejects(p, (err) => err instanceof WbError && err.message.includes('解析失败'));
});

function makeCtx() {
  const db = openDb(':memory:');
  const cfg = {
    allowed_hosts: ['127.0.0.1:8788'],
    session_ttl_sec: 3600,
    keys: {
      admin_sha256: sha256Hex('admin-key-0001'),
      readonly_sha256: sha256Hex('read-key-0001'),
    },
    bot_names: ['demo_bot'],
    bot_sha256: sha256Hex('bot-token-0001'),
  };
  const audit = new AuditLogger(db, null);
  return { db, cfg, audit, auth: new AuthManager(db, cfg, audit) };
}

test('鉴权：未配置密钥时拒绝登录而不是放行', () => {
  const db = openDb(':memory:');
  const auth = new AuthManager(db, { keys: {}, session_ttl_sec: 3600 }, new AuditLogger(db, null));
  assert.throws(
    () => auth.loginWithKey('whatever-key', '127.0.0.1', 't1'),
    (err) => err.code === 'AUTH_NOT_CONFIGURED' && err.status === 503
  );
});

test('鉴权：正确密钥登录成功，错误密钥 401 并写审计', () => {
  const { db, auth, audit } = makeCtx();
  const sess = auth.loginWithKey('admin-key-0001', '127.0.0.1', 'trace-1');
  assert.equal(sess.role, 'admin');
  assert.match(sess.cookie, /HttpOnly/);
  assert.throws(() => auth.loginWithKey('wrong-key-0001', '127.0.0.1', 'trace-2'), (err) => err.code === 'UNAUTHORIZED');
  const denied = db.prepare("SELECT COUNT(*) AS c FROM audit_logs WHERE result='denied'").get();
  assert.ok(Number(denied.c) >= 1);
  assert.ok(audit.recent(5).length >= 1);
});

test('鉴权：只读账号不能写，写操作缺 CSRF 头被拒', () => {
  const { auth } = makeCtx();
  const ro = auth.loginWithKey('read-key-0001', '127.0.0.1', 'trace-3');
  assert.equal(ro.role, 'readonly');
  const cookie = `wb_sid=${ro.sid}`;
  assert.throws(
    () => auth.requireBrowserAuth(fakeReq({ method: 'POST', headers: { cookie } })),
    (err) => err.code === 'READONLY'
  );
  const admin = auth.loginWithKey('admin-key-0001', '127.0.0.1', 'trace-4');
  const adminCookie = `wb_sid=${admin.sid}`;
  assert.throws(
    () => auth.requireBrowserAuth(fakeReq({ method: 'POST', headers: { cookie: adminCookie } })),
    (err) => err.code === 'CSRF_INVALID'
  );
  const ok = auth.requireBrowserAuth(
    fakeReq({ method: 'POST', headers: { cookie: adminCookie, 'x-csrf-token': admin.csrf } })
  );
  assert.equal(ok.role, 'admin');
});

test('鉴权：一次性票据只能用一次，长期密钥不能走 query', () => {
  const { auth } = makeCtx();
  const { ticket } = auth.issueLoginTicket('readonly', 60000);
  const first = auth.redeemLoginTicket(ticket, '127.0.0.1', 'trace-5');
  assert.equal(first.role, 'readonly');
  const second = auth.redeemLoginTicket(ticket, '127.0.0.1', 'trace-6');
  assert.equal(second, null);
  assert.equal(auth.redeemLoginTicket('admin-key-0001', '127.0.0.1', 'trace-7'), null);
});

test('机器客户端：缺 Bearer / 错令牌 / 未登记名称都拒绝，未配置则 503', () => {
  const { auth, cfg } = makeCtx();
  cfg.keys.bot_sha256 = cfg.bot_sha256;
  assert.throws(() => auth.requireBotAuth(fakeReq({})), (err) => err.code === 'UNAUTHORIZED');
  assert.throws(
    () => auth.requireBotAuth(fakeReq({ headers: { authorization: 'Bearer nope', 'x-bot-name': 'demo_bot' } })),
    (err) => err.code === 'UNAUTHORIZED'
  );
  assert.throws(
    () => auth.requireBotAuth(fakeReq({ headers: { authorization: 'Bearer bot-token-0001', 'x-bot-name': 'unknown_bot' } })),
    (err) => err.code === 'BOT_FORBIDDEN'
  );
  const ok = auth.requireBotAuth(
    fakeReq({ headers: { authorization: 'Bearer bot-token-0001', 'x-bot-name': 'demo_bot' } })
  );
  assert.equal(ok.role, 'bot');

  const db2 = openDb(':memory:');
  const auth2 = new AuthManager(db2, { keys: {}, session_ttl_sec: 3600 }, new AuditLogger(db2, null));
  assert.throws(
    () => auth2.requireBotAuth(fakeReq({ headers: { authorization: 'Bearer x', 'x-bot-name': 'demo_bot' } })),
    (err) => err.code === 'BOT_AUTH_DISABLED'
  );
});

test('迁移：重复打开同一库幂等；迁移文件被改动立刻报错', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-mig-'));
  const dbPath = path.join(dir, 't.sqlite');
  const migrationsDir = path.join(dir, 'migrations');
  fs.mkdirSync(migrationsDir);
  fs.copyFileSync(path.join(process.cwd(), 'src/migrations/0001_base.sql'), path.join(migrationsDir, '0001_base.sql'));

  const db1 = openDb(dbPath, { migrationsDir });
  db1.close();
  const db2 = openDb(dbPath, { migrationsDir });
  const rows = db2.prepare('SELECT COUNT(*) AS c FROM schema_migrations').get();
  assert.equal(Number(rows.c), 1);
  db2.close();

  fs.appendFileSync(path.join(migrationsDir, '0001_base.sql'), '\n-- tampered\n');
  assert.throws(() => openDb(dbPath, { migrationsDir }), (err) => err.code === 'MIGRATION_TAMPERED');
});

test('路由：命名参数解码、通配段保留原始形式', () => {
  const routes = compileRoutes([
    { method: 'GET', pattern: '/api/items/:id', handler: () => {} },
    { method: 'GET', pattern: '/api/files/:dir/*', handler: () => {} },
  ]);
  const a = routes[0].regex.exec('/api/items/%E4%B8%AD%E6%96%87');
  assert.equal(decodeURIComponent(a.groups.id), '中文');
  const b = routes[1].regex.exec('/api/files/a/b%2Fc.png');
  assert.equal(b.groups.dir, 'a');
  assert.equal(b.groups.rest, 'b%2Fc.png');
});

test('分页模型：1 页隐藏、边界禁用、页码钳制', () => {
  assert.equal(pagerModel({ total: 8, page: 1, pageSize: 10 }).visible, false);
  assert.equal(pagerModel({ total: 0, page: 1, pageSize: 10 }).visible, false);

  const first = pagerModel({ total: 42, page: 1, pageSize: 10 });
  assert.equal(first.pages, 5);
  assert.equal(first.canPrev, false);
  assert.equal(first.canNext, true);

  const last = pagerModel({ total: 42, page: 5, pageSize: 10 });
  assert.equal(last.canNext, false);
  assert.equal(last.to, 42);

  const clamped = pagerModel({ total: 42, page: 99, pageSize: 10 });
  assert.equal(clamped.page, 5);
});

test('封面分档：竖 / 方 / 横三档阈值与平台默认比例', () => {
  assert.equal(coverTierOfRatio(9 / 16), 'portrait');
  assert.equal(coverTierOfRatio(1), 'square');
  assert.equal(coverTierOfRatio(16 / 9), 'landscape');
  assert.equal(coverTierOfRatio(0), 'landscape');
  assert.equal(coverRatioOf('douyin'), 9 / 16);
  assert.equal(coverRatioOf('未登记平台'), 16 / 9);
  setCoverProfiles({ douyin: { ratio: 1 } });
  assert.equal(coverRatioOf('douyin'), 1);
  setCoverProfiles({});
});
