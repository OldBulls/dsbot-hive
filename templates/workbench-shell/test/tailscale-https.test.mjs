import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defaultConfig, loadConfig, validateAllowedHost } from '../src/config.mjs';
import { sha256Hex } from '../src/lib/hash.mjs';
import { createTestEnv, httpRequest } from './helpers.mjs';

test('Tailscale HTTPS proxy: strict allowed_hosts config validation rejects wildcards/schemes/paths/whitespace', () => {
  assert.equal(validateAllowedHost('127.0.0.1:8788'), '127.0.0.1:8788');
  assert.equal(validateAllowedHost('localhost:8788'), 'localhost:8788');
  assert.equal(validateAllowedHost('localhost'), 'localhost');
  assert.equal(validateAllowedHost('127.0.0.1'), '127.0.0.1');
  assert.equal(validateAllowedHost('Mac-Mini.Tail12345.ts.net'), 'mac-mini.tail12345.ts.net');
  assert.equal(validateAllowedHost('mac-mini.tail12345.ts.net:8443'), 'mac-mini.tail12345.ts.net:8443');

  const badEntries = [
    '*',
    '*.ts.net',
    'mac.*.ts.net',
    'https://mac.tail12345.ts.net',
    'http://127.0.0.1:8788',
    'mac.tail12345.ts.net/api',
    'mac.tail12345.ts.net?a=1',
    'mac.tail12345.ts.net#x',
    ' mac.tail12345.ts.net',
    'mac.tail12345.ts.net ',
    'mac.tail12345.ts.net evil.com',
    'user@mac.tail12345.ts.net',
    '0.0.0.0:8791',
    'mac.tail12345.ts.net:0',
    'mac.tail12345.ts.net:99999',
    '',
    123,
  ];
  for (const bad of badEntries) {
    assert.throws(
      () => validateAllowedHost(bad),
      (err) => err?.code === 'CONFIG_INVALID',
      `Expected CONFIG_INVALID for ${JSON.stringify(bad)}`
    );
  }

  // loadConfig rejects wildcard in config.json with CONFIG_INVALID
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-cfg-'));
  try {
    const cfgObj = defaultConfig({
      admin_sha256: sha256Hex('wba_test_12345678'),
      readonly_sha256: sha256Hex('wbr_test_12345678'),
      bot_sha256: sha256Hex('wbb_test_12345678'),
    });
    cfgObj.allowed_hosts.push('*.ts.net');
    const cfgPath = path.join(tmpDir, 'config.json');
    fs.writeFileSync(cfgPath, JSON.stringify(cfgObj), { mode: 0o600 });
    fs.chmodSync(cfgPath, 0o600);
    assert.throws(
      () => loadConfig(tmpDir),
      (err) => err?.code === 'CONFIG_INVALID'
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Tailscale HTTPS proxy: default rejects external host; whitelisted exact host enforces https Origin & Secure cookies', async () => {
  const tsHost = 'mac-mini.tail9a8b7.ts.net';
  const env = await createTestEnv();
  try {
    const { port, keys, app, cfg } = env;

    // 1. Default config rejects external Tailscale host -> 403 HOST_FORBIDDEN
    const defReject = await httpRequest({
      port,
      path: '/api/overview',
      headers: { Host: tsHost, 'X-Forwarded-Proto': 'https' },
    });
    assert.equal(defReject.status, 403);
    assert.equal(defReject.json.error.code, 'HOST_FORBIDDEN');

    // 2. Loopback login keeps cookie WITHOUT Secure (even if X-Forwarded-Proto: https is forged)
    const loopLogin = await httpRequest({
      port,
      method: 'POST',
      path: '/api/auth/login',
      headers: {
        Host: `127.0.0.1:${port}`,
        Origin: `http://127.0.0.1:${port}`,
        'X-Forwarded-Proto': 'https',
      },
      body: { key: keys.adminKey },
    });
    assert.equal(loopLogin.status, 200);
    const loopCookie = loopLogin.headers['set-cookie']?.[0] || '';
    assert.ok(loopCookie.includes('HttpOnly'));
    assert.equal(loopCookie.includes('; Secure'), false);

    // Loopback rejects https:// Origin
    const loopHttpsOrigin = await httpRequest({
      port,
      method: 'POST',
      path: '/api/auth/login',
      headers: {
        Host: `127.0.0.1:${port}`,
        Origin: `https://127.0.0.1:${port}`,
      },
      body: { key: keys.adminKey },
    });
    assert.equal(loopHttpsOrigin.status, 403);
    assert.equal(loopHttpsOrigin.json.error.code, 'ORIGIN_FORBIDDEN');

    // 3. Add exact Tailscale host to allowed_hosts
    cfg.allowed_hosts.push(validateAllowedHost(tsHost));

    // 3a. Non-loopback host rejects plaintext http:// Origin downgrade -> 403 ORIGIN_FORBIDDEN
    const httpDowngrade = await httpRequest({
      port,
      method: 'POST',
      path: '/api/auth/login',
      headers: {
        Host: tsHost,
        Origin: `http://${tsHost}`,
        'X-Forwarded-Proto': 'https',
      },
      body: { key: keys.adminKey },
    });
    assert.equal(httpDowngrade.status, 403);
    assert.equal(httpDowngrade.json.error.code, 'ORIGIN_FORBIDDEN');

    // 3b. Cross-host Origin (loopback Origin against Tailscale Host) rejected
    const crossHostOrigin = await httpRequest({
      port,
      method: 'POST',
      path: '/api/auth/login',
      headers: {
        Host: tsHost,
        Origin: `http://127.0.0.1:${port}`,
        'X-Forwarded-Proto': 'https',
      },
      body: { key: keys.adminKey },
    });
    assert.equal(crossHostOrigin.status, 403);
    assert.equal(crossHostOrigin.json.error.code, 'ORIGIN_FORBIDDEN');

    // 3c. Non-loopback host allows https:// Origin and emits ; Secure cookie under x-forwarded-proto: https
    const tsLogin = await httpRequest({
      port,
      method: 'POST',
      path: '/api/auth/login',
      headers: {
        Host: tsHost,
        Origin: `https://${tsHost}`,
        'X-Forwarded-Proto': 'https',
      },
      body: { key: keys.adminKey },
    });
    assert.equal(tsLogin.status, 200);
    const tsSetCookie = tsLogin.headers['set-cookie']?.[0] || '';
    assert.ok(tsSetCookie.includes('HttpOnly'));
    assert.ok(tsSetCookie.includes('SameSite=Lax'));
    assert.ok(tsSetCookie.includes('; Secure'));

    // 3d. Authenticated GET & POST logout over Tailscale HTTPS also carries ; Secure on clear-cookie
    const tsCookiePair = tsSetCookie.split(';')[0];
    const tsCsrf = tsLogin.json.csrf_token;
    const tsMe = await httpRequest({
      port,
      path: '/api/auth/me',
      headers: {
        Host: tsHost,
        'X-Forwarded-Proto': 'https',
        Cookie: tsCookiePair,
      },
    });
    assert.equal(tsMe.status, 200);
    assert.equal(tsMe.json.role, 'admin');

    const tsLogout = await httpRequest({
      port,
      method: 'POST',
      path: '/api/auth/logout',
      headers: {
        Host: tsHost,
        Origin: `https://${tsHost}`,
        'X-Forwarded-Proto': 'https',
        Cookie: tsCookiePair,
        'X-CSRF-Token': tsCsrf,
      },
      body: {},
    });
    assert.equal(tsLogout.status, 200);
    const clearCookie = tsLogout.headers['set-cookie']?.[0] || '';
    assert.ok(clearCookie.includes('Max-Age=0'));
    assert.ok(clearCookie.includes('; Secure'));

    // 3e. One-time login ticket redemption over Tailscale HTTPS also attaches ; Secure
    const { ticket } = app.ctx.auth.issueLoginTicket('admin');
    const tsTicket = await httpRequest({
      port,
      path: `/?key=${encodeURIComponent(ticket)}`,
      headers: {
        Host: tsHost,
        'X-Forwarded-Proto': 'https',
      },
    });
    assert.equal(tsTicket.status, 303);
    assert.equal(tsTicket.headers.location, '/');
    const ticketCookie = tsTicket.headers['set-cookie']?.[0] || '';
    assert.ok(ticketCookie.includes('; Secure'));
  } finally {
    await env.cleanup();
  }
});
