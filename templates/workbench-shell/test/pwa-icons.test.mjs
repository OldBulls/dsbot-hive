import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

test('PWA manifest.webmanifest and 5 app icons serve 200 with exact MIME (logged out & logged in) and block traversal', async () => {
  const env = await createTestEnv();
  try {
    const { port, keys } = env;

    // 1. Unauthenticated GET /manifest.webmanifest -> 200 + application/manifest+json
    const mf = await httpRequest({ port, path: '/manifest.webmanifest' });
    assert.equal(mf.status, 200);
    assert.equal(mf.headers['content-type'], 'application/manifest+json; charset=utf-8');
    const expectedName = env.cfg.brand?.subtitle || env.cfg.brand?.name || '内容增长驾驶舱';
    const expectedShortName = env.cfg.brand?.name || '我的工作台';
    assert.equal(mf.json.name, expectedName);
    assert.equal(mf.json.short_name, expectedShortName);
    assert.equal(mf.json.display, 'standalone');
    assert.equal(mf.json.start_url, '/');
    assert.equal(mf.json.scope, '/');
    assert.equal(mf.json.background_color, '#faf7f2');
    assert.equal(mf.json.theme_color, '#faf7f2');
    assert.equal(mf.json.lang, 'zh-CN');
    assert.equal(mf.json.icons.length, 3);

    // 2. All 5 icons accessible unauthenticated with exact MIME & valid file magic
    const iconChecks = [
      { path: '/icons/favicon.svg', mime: 'image/svg+xml', isPng: false },
      { path: '/icons/apple-touch-icon.png', mime: 'image/png', isPng: true },
      { path: '/icons/icon-192.png', mime: 'image/png', isPng: true },
      { path: '/icons/icon-512.png', mime: 'image/png', isPng: true },
      { path: '/icons/icon-maskable-512.png', mime: 'image/png', isPng: true },
    ];
    for (const ic of iconChecks) {
      const res = await httpRequest({ port, path: ic.path });
      assert.equal(res.status, 200, `${ic.path} should return 200`);
      assert.equal(res.headers['content-type'], ic.mime, `${ic.path} MIME mismatch`);
      assert.ok(res.buf.length > 100, `${ic.path} should not be empty`);
      if (ic.isPng) {
        assert.equal(res.buf.subarray(0, 8).equals(PNG_MAGIC), true, `${ic.path} must be valid PNG`);
      } else {
        assert.ok(res.text.includes('<svg'), `${ic.path} must contain <svg`);
      }
    }

    // 3. Also works when authenticated
    const admin = await loginRole(port, keys.adminKey);
    const mfAuthed = await httpRequest({
      port,
      path: '/manifest.webmanifest',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(mfAuthed.status, 200);
    const iconAuthed = await httpRequest({
      port,
      path: '/icons/icon-512.png',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(iconAuthed.status, 200);

    // 4. index.html links manifest + icons cleanly without external URLs
    const idx = await httpRequest({ port, path: '/' });
    assert.equal(idx.status, 200);
    assert.ok(idx.text.includes('href="/manifest.webmanifest"'));
    assert.ok(idx.text.includes('href="/icons/favicon.svg"'));
    assert.ok(idx.text.includes('href="/icons/icon-192.png"'));
    assert.ok(idx.text.includes('href="/icons/apple-touch-icon.png"'));

    // 5. Service Worker /sw.js serves 200 with no-cache, strict CSP worker-src, and icon-only cache allowlist
    const sw = await httpRequest({ port, path: '/sw.js' });
    assert.equal(sw.status, 200);
    assert.equal(sw.headers['content-type'], 'application/javascript; charset=utf-8');
    assert.equal(sw.headers['cache-control'], 'no-cache');
    assert.ok(String(sw.headers['content-security-policy'] || '').includes("worker-src 'self'"));
    assert.ok(sw.text.includes("CACHE_NAME = 'wb-icons-v1'"));
    assert.ok(sw.text.includes('ICON_SET.has(url.pathname)'));
    assert.equal(sw.text.includes('/api/'), false, 'sw.js must never cache /api/ routes');
    assert.equal(sw.text.includes('index.html'), false, 'sw.js must never cache index.html');
    assert.equal(sw.text.includes('app.js'), false, 'sw.js must never cache app.js');

    const swAuthed = await httpRequest({
      port,
      path: '/sw.js',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(swAuthed.status, 200);

    // 6. Path traversal and unknown files rejected with 404
    const badPaths = [
      '/icons/..',
      '/icons/../index.html',
      '/icons/%2e%2e/index.html',
      '/icons/../../package.json',
      '/icons/does-not-exist.png',
    ];
    for (const bp of badPaths) {
      const r = await httpRequest({ port, path: bp });
      assert.ok(r.status === 404 || r.status === 403, `${bp} should be rejected (got ${r.status})`);
    }
  } finally {
    await env.cleanup();
  }
});

test('Android PWA launcher cross-site top-level GET / navigation allowed; all other cross-site requests stay 403', async () => {
  const env = await createTestEnv();
  try {
    const { port, keys } = env;
    const admin = await loginRole(port, keys.adminKey);

    // Allowed: Android launcher launching installed PWA (GET / and GET /index.html with navigate+document, empty query)
    for (const okPath of ['/', '/index.html']) {
      const res = await httpRequest({
        port,
        path: okPath,
        headers: {
          Referer: 'android-app://com.bbk.launcher2/',
          'Sec-Fetch-Site': 'cross-site',
          'Sec-Fetch-Mode': 'navigate',
          'Sec-Fetch-Dest': 'document',
          Cookie: admin.cookie,
        },
      });
      assert.equal(res.status, 200, `Top-level PWA launch ${okPath} must return 200`);
    }

    // Blocked 1: GET /api/overview even with spoofed navigate+document
    const blkApi = await httpRequest({
      port,
      path: '/api/overview',
      headers: {
        'Sec-Fetch-Site': 'cross-site',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Dest': 'document',
        Cookie: admin.cookie,
      },
    });
    assert.equal(blkApi.status, 403);
    assert.equal(blkApi.json.error.code, 'ORIGIN_FORBIDDEN');

    // Blocked 2: GET /?key=lt_dummy (non-empty query forbidden on cross-site nav)
    const blkQuery = await httpRequest({
      port,
      path: '/?key=lt_dummy',
      headers: {
        'Sec-Fetch-Site': 'cross-site',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Dest': 'document',
      },
    });
    assert.equal(blkQuery.status, 403);
    assert.equal(blkQuery.json.error.code, 'ORIGIN_FORBIDDEN');

    // Blocked 3: GET / with cross-site iframe or cors mode
    for (const hdr of [
      { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'iframe' },
      { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'cors', 'Sec-Fetch-Dest': 'document' },
      { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'no-cors', 'Sec-Fetch-Dest': 'empty' },
    ]) {
      const r = await httpRequest({ port, path: '/', headers: hdr });
      assert.equal(r.status, 403);
      assert.equal(r.json.error.code, 'ORIGIN_FORBIDDEN');
    }

    // Blocked 4: POST / and POST /api/auth/login with cross-site
    for (const postPath of ['/', '/api/auth/login']) {
      const r = await httpRequest({
        port,
        method: 'POST',
        path: postPath,
        headers: {
          'Sec-Fetch-Site': 'cross-site',
          'Sec-Fetch-Mode': 'navigate',
          'Sec-Fetch-Dest': 'document',
        },
        body: { key: 'x' },
      });
      assert.equal(r.status, 403);
      assert.equal(r.json.error.code, 'ORIGIN_FORBIDDEN');
    }
  } finally {
    await env.cleanup();
  }
});

test('Static HTML/JS/CSS/manifest emit Cache-Control: no-cache + strong ETag and answer 304 on matching If-None-Match', async () => {
  const env = await createTestEnv();
  try {
    const { port } = env;
    for (const reqPath of ['/', '/index.html', '/shell.js', '/tokens.css', '/app.css', '/mobile.css', '/manifest.webmanifest', '/sw.js']) {
      const first = await httpRequest({ port, path: reqPath });
      assert.equal(first.status, 200, `${reqPath} should return 200`);
      assert.equal(first.headers['cache-control'], 'no-cache', `${reqPath} must send Cache-Control: no-cache`);
      const etag = String(first.headers.etag || '');
      assert.match(etag, /^"[0-9a-f]{16}"$/, `${reqPath} must emit 16-hex quoted strong ETag`);

      const hit304 = await httpRequest({
        port,
        path: reqPath,
        headers: { 'If-None-Match': etag },
      });
      assert.equal(hit304.status, 304, `${reqPath} matching If-None-Match must return 304`);
      assert.equal(hit304.buf.length, 0, `${reqPath} 304 must have empty body`);
      assert.equal(hit304.headers.etag, etag);
      assert.equal(hit304.headers['cache-control'], 'no-cache');

      const miss200 = await httpRequest({
        port,
        path: reqPath,
        headers: { 'If-None-Match': '"0000000000000000"' },
      });
      assert.equal(miss200.status, 200, `${reqPath} stale If-None-Match must return 200`);
    }
  } finally {
    await env.cleanup();
  }
});
