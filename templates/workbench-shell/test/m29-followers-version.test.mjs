import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import { addDays, todayShanghai } from '../src/lib/time.mjs';

import { readAllFrontendCss } from './helpers/frontend-sources.mjs';
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('M2.9: POST /api/metrics/followers enforces auth, CSRF, Origin, Bot whitelist, and input validation', async () => {
  const env = await createTestEnv();
  try {
    const admin = await loginRole(env.port, env.keys.adminKey);
    const ro = await loginRole(env.port, env.keys.readonlyKey);
    const today = todayShanghai();

    // 1. Unauthenticated -> 401
    const rUnauth = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/metrics/followers',
      body: { items: [{ platform: 'douyin', snapshot_date: today, total_followers: 100 }] },
    });
    assert.equal(rUnauth.status, 401);

    // 2. Readonly -> 403
    const rRo = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/metrics/followers',
      headers: { Cookie: ro.cookie, 'X-CSRF-Token': ro.csrf },
      body: { items: [{ platform: 'douyin', snapshot_date: today, total_followers: 100 }] },
    });
    assert.equal(rRo.status, 403);

    // 3. Admin missing CSRF -> 403
    const rNoCsrf = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/metrics/followers',
      headers: { Cookie: admin.cookie },
      body: { items: [{ platform: 'douyin', snapshot_date: today, total_followers: 100 }] },
    });
    assert.equal(rNoCsrf.status, 403);

    // 4. Bad Origin -> 403
    const rBadOrigin = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/metrics/followers',
      headers: {
        Cookie: admin.cookie,
        'X-CSRF-Token': admin.csrf,
        Origin: 'https://evil.example.com',
      },
      body: { items: [{ platform: 'douyin', snapshot_date: today, total_followers: 100 }] },
    });
    assert.equal(rBadOrigin.status, 403);

    // 5. Unknown bot name -> 403
    const rBadBot = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/metrics/followers',
      headers: {
        Authorization: `Bearer ${env.keys.botKey}`,
        'X-Bot-Name': 'evil-bot',
      },
      body: { items: [{ platform: 'douyin', snapshot_date: today, total_followers: 100 }] },
    });
    assert.equal(rBadBot.status, 403);

    // 6. Invalid platform / negative count -> 400
    const rBadPlat = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/metrics/followers',
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
      body: { items: [{ platform: 'tiktok', snapshot_date: today, total_followers: 100 }] },
    });
    assert.equal(rBadPlat.status, 400);

    const rNeg = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/metrics/followers',
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
      body: { items: [{ platform: 'douyin', snapshot_date: today, total_followers: -5 }] },
    });
    assert.equal(rNeg.status, 400);

    // Confirm zero rows written on rejected attempts
    const count0 = env.app.ctx.db.prepare('SELECT COUNT(*) AS c FROM platform_follower_snapshots').get().c;
    assert.equal(Number(count0), 0);

    // 7. Admin upsert succeeds (with NULL unfollowed preserved, NEVER faked as 0)
    const yesterday = addDays(today, -1);
    const twoDaysAgo = addDays(today, -2);
    const rAdminOk = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/metrics/followers',
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
      body: {
        items: [
          { platform: 'douyin', snapshot_date: yesterday, total_followers: 1200, new_followers: 15, net_change: 12 },
          { platform: 'wechat_mp', snapshot_date: yesterday, total_followers: 850, new_followers: 20, unfollowed: 3 },
          { platform: 'wechat_mp', snapshot_date: twoDaysAgo, total_followers: 833, new_followers: 10, unfollowed: 0 },
        ],
      },
    });
    assert.equal(rAdminOk.status, 200);
    assert.equal(rAdminOk.json.upserted, 3);

    // 8. Bot Bearer upsert succeeds & idempotently updates UNIQUE(platform, snapshot_date)
    const botName = env.cfg.bot_names[0];
    const rBotOk = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/metrics/followers',
      headers: {
        Authorization: `Bearer ${env.keys.botKey}`,
        'X-Bot-Name': botName,
      },
      body: {
        items: [
          { platform: 'douyin', snapshot_date: yesterday, total_followers: 1210, new_followers: 18, net_change: 14 },
          { platform: 'bilibili', snapshot_date: today, total_followers: 420, new_followers: 5 },
        ],
      },
    });
    assert.equal(rBotOk.status, 200);

    // 9. Verify GET /api/overview followers aggregation & NULL vs 0 semantics
    const rOv = await httpRequest({
      port: env.port,
      method: 'GET',
      path: '/api/overview',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(rOv.status, 200);
    const f = rOv.json.followers;
    assert.ok(f && f.summary && Array.isArray(f.by_platform));
    assert.equal(f.by_platform.length, 6);
    assert.equal(f.summary.has_data, true);
    assert.equal(f.summary.platforms_with_data, 3);
    assert.equal(f.summary.total_followers, 1210 + 850 + 420);
    assert.equal(f.summary.yesterday_new, 18 + 20);
    assert.equal(f.summary.yesterday_unfollowed, 3);
    assert.equal(f.summary.yesterday_net, 14 + 17);

    const dy = f.by_platform.find((x) => x.platform === 'douyin');
    assert.equal(dy.total_followers, 1210);
    assert.equal(dy.unfollowed_supported, false);
    assert.equal(dy.yesterday.unfollowed, null);
    assert.equal(dy.yesterday.net_change, 14);

    const wx = f.by_platform.find((x) => x.platform === 'wechat_mp');
    assert.equal(wx.total_followers, 850);
    assert.equal(wx.unfollowed_supported, true);
    assert.equal(wx.yesterday.unfollowed, 3);
    assert.equal(wx.yesterday.net_change, 17);
    assert.equal(wx.last_7d.new_followers, 30);
    assert.equal(wx.last_7d.unfollowed, 3);
    assert.equal(wx.last_7d.net_change, 27);

    const xhs = f.by_platform.find((x) => x.platform === 'xiaohongshu');
    assert.equal(xhs.has_data, false);
    assert.equal(xhs.total_followers, null);
  } finally {
    await env.cleanup();
  }
});

test('M2.9: GET /api/system/version requires auth and bumps monotonically on successful writes', async () => {
  const env = await createTestEnv();
  try {
    // Unauthenticated -> 401
    const rUnauth = await httpRequest({ port: env.port, method: 'GET', path: '/api/system/version' });
    assert.equal(rUnauth.status, 401);

    const admin = await loginRole(env.port, env.keys.adminKey);
    const v1 = await httpRequest({
      port: env.port,
      method: 'GET',
      path: '/api/system/version',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(v1.status, 200);
    assert.equal(typeof v1.json.version, 'number');
    assert.match(String(v1.json.asset_version || ''), /^[0-9a-f]{12}$/);
    assert.equal(typeof v1.json.domains.overview, 'number');

    // Failed write (400) must NOT bump version
    const badWrite = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/metrics/followers',
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
      body: { items: [{ platform: 'invalid', total_followers: 1 }] },
    });
    assert.equal(badWrite.status, 400);

    const vAfterBad = await httpRequest({
      port: env.port,
      method: 'GET',
      path: '/api/system/version',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(vAfterBad.json.version, v1.json.version);

    // Successful followers write bumps overview & global version
    const okWrite = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/metrics/followers',
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
      body: { items: [{ platform: 'zhihu', snapshot_date: todayShanghai(), total_followers: 55 }] },
    });
    assert.equal(okWrite.status, 200);

    const v2 = await httpRequest({
      port: env.port,
      method: 'GET',
      path: '/api/system/version',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(v2.json.version, v1.json.version + 1);
    assert.equal(v2.json.domains.overview, v1.json.domains.overview + 1);

    // Direct DataVersionTracker bump (used by AutoSyncWorker & RedCheckScheduler)
    env.app.ctx.dataVersion.bump(['works', 'calendar']);
    const v3 = await httpRequest({
      port: env.port,
      method: 'GET',
      path: '/api/system/version',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(v3.json.version, v2.json.version + 1);
    assert.equal(v3.json.domains.works, v2.json.domains.works + 1);
    assert.equal(v3.json.domains.calendar, v2.json.domains.calendar + 1);
  } finally {
    await env.cleanup();
  }
});

test('M2.9: zh-codes.mjs and public/components/i18n.js stay byte-identical and app.css has zero bare :hover rules', () => {
  const srcI18n = fs.readFileSync(path.join(REPO_ROOT, 'src/lib/zh-codes.mjs'));
  const pubI18n = fs.readFileSync(path.join(REPO_ROOT, 'public/components/i18n.js'));
  assert.equal(Buffer.compare(srcI18n, pubI18n), 0, 'src/lib/zh-codes.mjs and public/components/i18n.js must be identical');

  const css = readAllFrontendCss();
  const lines = css.split('\n');
  let hoverMediaDepth = 0;
  let braceDepth = 0;
  const mediaStarts = [];
  const bareHovers = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/@media\s*\([^)]*hover\s*:\s*hover[^)]*\)/.test(line)) {
      mediaStarts.push(braceDepth);
    }
    if (/:hover\b/.test(line) && !/@media/.test(line) && mediaStarts.length === 0) {
      bareHovers.push(`L${i + 1}: ${line.trim()}`);
    }
    for (const ch of line) {
      if (ch === '{') braceDepth += 1;
      else if (ch === '}') {
        braceDepth = Math.max(0, braceDepth - 1);
        while (mediaStarts.length > 0 && braceDepth <= mediaStarts[mediaStarts.length - 1]) {
          mediaStarts.pop();
        }
      }
    }
  }
  hoverMediaDepth = bareHovers.length;
  assert.equal(hoverMediaDepth, 0, `Found bare :hover outside @media(hover:hover): ${bareHovers.join('; ')}`);
});
