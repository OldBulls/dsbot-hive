import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';

test('M3-G1 security boundaries: Host, Origin, Content-Type, 2MiB limit, P1-2 ticket, roles, CSRF, assets', async () => {
  const env = await createTestEnv();
  try {
    const { port, keys, app, cfg } = env;

    // 1. Host spoofing -> 403
    const badHost = await httpRequest({ port, path: '/api/overview', headers: { Host: 'evil.com:8791' } });
    assert.equal(badHost.status, 403);
    assert.equal(badHost.json.error.code, 'HOST_FORBIDDEN');

    // 2. Cross-site Sec-Fetch-Site -> 403
    const badSfs = await httpRequest({ port, path: '/api/overview', headers: { 'Sec-Fetch-Site': 'cross-site' } });
    assert.equal(badSfs.status, 403);
    assert.equal(badSfs.json.error.code, 'ORIGIN_FORBIDDEN');

    // 3. Bad Origin on POST -> 403
    const badOrigin = await httpRequest({
      port,
      method: 'POST',
      path: '/api/auth/login',
      headers: { Origin: 'http://evil.com' },
      body: { key: 'x' },
    });
    assert.equal(badOrigin.status, 403);
    assert.equal(badOrigin.json.error.code, 'ORIGIN_FORBIDDEN');

    // 4. Wrong Content-Type -> 415
    const badCt = await httpRequest({
      port,
      method: 'POST',
      path: '/api/auth/login',
      headers: { 'Content-Type': 'text/plain' },
      body: '{"key":"x"}',
    });
    assert.equal(badCt.status, 415);
    assert.equal(badCt.json.error.code, 'UNSUPPORTED_MEDIA_TYPE');

    // 5. Body > 2 MiB (header check + streaming check) -> 413
    const tooBigHeader = await httpRequest({
      port,
      method: 'POST',
      path: '/api/auth/login',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': String(2 * 1024 * 1024 + 1),
      },
    });
    assert.equal(tooBigHeader.status, 413);
    assert.equal(tooBigHeader.json.error.code, 'BODY_TOO_LARGE');

    // 6. P1-2: Long-term admin_key in ?key= MUST be rejected (303 -> /#/login, no Set-Cookie)
    const badUrlLogin = await httpRequest({
      port,
      path: `/?key=${encodeURIComponent(keys.adminKey)}`,
    });
    assert.equal(badUrlLogin.status, 303);
    assert.equal(badUrlLogin.headers.location, '/#/login');
    assert.equal(badUrlLogin.headers['set-cookie'], undefined);

    // 7. P1-2: One-time login ticket lt_... works ONCE and fails on replay
    const { ticket } = app.ctx.auth.issueLoginTicket('admin');
    const okTicket = await httpRequest({
      port,
      path: `/?key=${encodeURIComponent(ticket)}`,
    });
    assert.equal(okTicket.status, 303);
    assert.equal(okTicket.headers.location, '/');
    assert.ok(okTicket.headers['set-cookie']?.[0]?.includes('HttpOnly'));
    assert.ok(okTicket.headers['set-cookie']?.[0]?.includes('SameSite=Lax'));

    const replayTicket = await httpRequest({
      port,
      path: `/?key=${encodeURIComponent(ticket)}`,
    });
    assert.equal(replayTicket.status, 303);
    assert.equal(replayTicket.headers.location, '/#/login');
    assert.equal(replayTicket.headers['set-cookie'], undefined);

    // 7b. P2-1: 12 consecutive successful logins MUST NOT be rate-limited
    for (let i = 0; i < 12; i += 1) {
      const ok = await loginRole(port, keys.adminKey);
      assert.equal(ok.status, 200);
    }

    // 8. Role isolation & CSRF
    const admin = await loginRole(port, keys.adminKey);
    const readonly = await loginRole(port, keys.readonlyKey);
    assert.equal(admin.role, 'admin');
    assert.equal(readonly.role, 'readonly');

    // Readonly can GET overview, cannot PATCH
    const roOv = await httpRequest({ port, path: '/api/overview', headers: { Cookie: readonly.cookie } });
    assert.equal(roOv.status, 200);
    const roPatch = await httpRequest({
      port,
      method: 'PATCH',
      path: '/api/works/nonexistent',
      headers: { Cookie: readonly.cookie, 'X-CSRF-Token': readonly.csrf },
      body: { title: 'nope' },
    });
    assert.equal(roPatch.status, 403);
    assert.equal(roPatch.json.error.code, 'READONLY');

    // Admin write without CSRF -> 403 CSRF_INVALID
    const noCsrf = await httpRequest({
      port,
      method: 'POST',
      path: '/api/works/nonexistent/check',
      headers: { Cookie: admin.cookie },
      body: {},
    });
    assert.equal(noCsrf.status, 403);
    assert.equal(noCsrf.json.error.code, 'CSRF_INVALID');

    // Bot token rejected on browser-only route; cookie rejected on bot route; unknown X-Bot-Name -> 403
    const botOnBrowser = await httpRequest({
      port,
      path: '/api/leads',
      headers: { Authorization: `Bearer ${keys.botKey}` },
    });
    assert.equal(botOnBrowser.status, 401);

    const cookieOnBot = await httpRequest({
      port,
      method: 'POST',
      path: '/api/bot/works',
      headers: { Cookie: admin.cookie, 'Idempotency-Key': '12345678' },
      body: {},
    });
    assert.equal(cookieOnBot.status, 401);

    const badBotName = await httpRequest({
      port,
      method: 'POST',
      path: '/api/bot/works',
      headers: {
        Authorization: `Bearer ${keys.botKey}`,
        'X-Bot-Name': 'unknown_bot',
        'Idempotency-Key': '12345678',
      },
      body: {},
    });
    assert.equal(badBotName.status, 403);
    assert.equal(badBotName.json.error.code, 'BOT_FORBIDDEN');

    // 9. Readonly redacts phone & wechat in /api/leads
    const botLead = await httpRequest({
      port,
      method: 'POST',
      path: '/api/bot/leads',
      headers: {
        Authorization: `Bearer ${keys.botKey}`,
        'X-Bot-Name': 'social_ops',
        'Idempotency-Key': 'lead_redact_001',
      },
      body: {
        ext_key: 'lead:test:1',
        platform: 'douyin',
        kind: 'comment',
        intent: 'anti_piracy',
        intent_score: 90,
        author_display: '测试用户',
        content: '我电话13812345678，微信：abc_12345，想咨询防盗',
        suggested_reply: '私信你发一份防盗方案清单',
      },
    });
    assert.equal(botLead.status, 201);

    const roLeads = await httpRequest({ port, path: '/api/leads', headers: { Cookie: readonly.cookie } });
    assert.equal(roLeads.status, 200);
    assert.equal(roLeads.json.items[0].content.includes('13812345678'), false);
    assert.equal(roLeads.json.items[0].content.includes('abc_12345'), false);

    // 10. Asset path traversal (raw .. and encoded %2e%2e -> 400 INVALID_PATH), disallowed dir/ext/symlink -> 403, .html -> text/plain
    const travRaw = await httpRequest({
      port,
      path: `/api/assets/${encodeURIComponent('文案稿')}/../../etc/passwd`,
      headers: { Cookie: admin.cookie },
    });
    assert.equal(travRaw.status, 400);
    assert.equal(travRaw.json.error.code, 'INVALID_PATH');

    const trav1 = await httpRequest({
      port,
      path: `/api/assets/${encodeURIComponent('文案稿')}/..%2F..%2Fetc%2Fpasswd`,
      headers: { Cookie: admin.cookie },
    });
    assert.equal(trav1.status, 400);
    assert.equal(trav1.json.error.code, 'INVALID_PATH');

    const badDir = await httpRequest({
      port,
      path: `/api/assets/${encodeURIComponent('发布台账')}/content-ledger.md`,
      headers: { Cookie: admin.cookie },
    });
    assert.equal(badDir.status, 403);

    // Check symlink escape
    const tmpAssetRoot = path.join(env.tmpDir, 'assets');
    fs.mkdirSync(path.join(tmpAssetRoot, '文案稿'), { recursive: true });
    fs.writeFileSync(path.join(tmpAssetRoot, '文案稿', 'test.html'), '<script>alert(1)</script>');
    fs.writeFileSync(path.join(tmpAssetRoot, '文案稿', 'bad.sh'), '#!/bin/sh');
    const outsideFile = path.join(env.tmpDir, 'secret.txt');
    fs.writeFileSync(outsideFile, 'TOP_SECRET');
    fs.symlinkSync(outsideFile, path.join(tmpAssetRoot, '文案稿', 'escape.txt'));
    cfg.asset_root = tmpAssetRoot;

    const htmlAsset = await httpRequest({
      port,
      path: `/api/assets/${encodeURIComponent('文案稿')}/test.html`,
      headers: { Cookie: admin.cookie },
    });
    assert.equal(htmlAsset.status, 200);
    assert.ok(htmlAsset.headers['content-type'].startsWith('text/plain'));

    const shAsset = await httpRequest({
      port,
      path: `/api/assets/${encodeURIComponent('文案稿')}/bad.sh`,
      headers: { Cookie: admin.cookie },
    });
    assert.equal(shAsset.status, 403);

    const symAsset = await httpRequest({
      port,
      path: `/api/assets/${encodeURIComponent('文案稿')}/escape.txt`,
      headers: { Cookie: admin.cookie },
    });
    assert.equal(symAsset.status, 403);

    // 11. Zero plaintext secrets in app.log and audit_logs
    const logPath = path.join(cfg.logs_dir, 'app.log');
    const logText = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
    const auditRows = JSON.stringify(app.ctx.db.prepare('SELECT * FROM audit_logs').all());
    for (const secret of [keys.adminKey, keys.readonlyKey, keys.botKey, ticket, keys.kbToken]) {
      assert.equal(logText.includes(secret), false, 'Plaintext secret leaked to app.log');
      assert.equal(auditRows.includes(secret), false, 'Plaintext secret leaked to audit_logs');
    }
  } finally {
    await env.cleanup();
  }
});
