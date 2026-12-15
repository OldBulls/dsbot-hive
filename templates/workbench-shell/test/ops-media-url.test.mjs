import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/server.mjs';
import { defaultConfig } from '../src/config.mjs';
import { sha256Hex } from '../src/lib/hash.mjs';

function httpReq(port, method, reqPath, { headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body !== null ? JSON.stringify(body) : null;
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path: reqPath,
        headers: {
          Host: `127.0.0.1:${port}`,
          ...(payload !== null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let data = null;
          try {
            data = JSON.parse(text);
          } catch {
            data = text;
          }
          resolve({ status: res.statusCode, headers: res.headers, data });
        });
      }
    );
    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

async function startFakeKb() {
  const calls = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const bodyStr = Buffer.concat(chunks).toString('utf8');
      let body = null;
      try {
        body = bodyStr ? JSON.parse(bodyStr) : null;
      } catch {
        body = bodyStr;
      }
      calls.push({ method: req.method, url: req.url, body });

      if (req.url === '/api/v1/health') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'ok', version: '0.3.0', nas: true, open_alerts: 1, queue: { QUEUED: 1, DEAD_LETTER: 0 } }));
        return;
      }
      if (req.url === '/api/v1/sync/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ platforms: {}, ego_lite: { installed: true, running: true, state: 'running' }, yt_dlp: { installed: true, version: '2026.12.06', too_old: false } }));
        return;
      }
      if (req.url.startsWith('/api/v1/alerts')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        const isResolved = req.url.includes('state=resolved');
        res.end(
          JSON.stringify({
            items: isResolved
              ? [{ id: 9, code: 'SYNC_NETWORK', title_zh: '网络波动', resolved_by: 'auto_detect', acked_at: Date.now() - 1000 }]
              : [{ id: 10, code: 'SYNC_NETWORK', tier: 'auto', severity: 'warn', title_zh: '采集网络波动', visibility: 'public', context: { platform: 'bilibili' }, created_at: Date.now() - 5000, last_seen_at: Date.now() - 1000 }],
            open_count: 1,
            summary: { human_open: 0, auto_open: 1, auto_resolved_24h: 1 },
          })
        );
        return;
      }
      if (req.url.startsWith('/api/v1/ingest/jobs')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        if (req.url.includes('state=DEAD_LETTER')) {
          res.end(JSON.stringify({ items: [] }));
          return;
        }
        res.end(
          JSON.stringify({
            items: [
              { job_id: 'job_01M9K500000000000000000001', kind: 'batch_item', origin: 'media_url', platform: 'youtube', state: 'QUEUED', title_or_url: 'https://www.youtube.com/watch?v=abc', media_tier: 1, updated_at: Date.now() },
              { job_id: 'job_01M9K500000000000000000002', kind: 'web_url', origin: 'web', platform: 'web', state: 'INDEXED', title: '普通网页', updated_at: Date.now() },
            ],
          })
        );
        return;
      }
      if (req.url === '/api/v1/video-mode') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ mode: 'offline_ocr', mode_checks: [], backends: [] }));
        return;
      }
      if (req.url === '/api/v1/media/ingest-url' && req.method === 'POST') {
        const isDup = String(body?.url_text || '').includes('dup');
        res.writeHead(isDup ? 200 : 202, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify(
            isDup
              ? { status: 'duplicate', doc_id: 'src_yt_existing', platform: 'youtube' }
              : { status: 'queued', job_id: 'job_01M9K500000000000000000099', platform: 'youtube' }
          )
        );
        return;
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'not found' } }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { server, port: server.address().port, calls };
}

test('ops media-url ingest, recent filter, and two-tier attention endpoint guards & forwarding', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-media-url-'));
  const fakeKb = await startFakeKb();
  const tokFile = path.join(dir, 'kb.token');
  fs.writeFileSync(tokFile, 'tok_test_1234567890\n', { mode: 0o600 });

  const adminKey = 'admin_test_key_media_url';
  const roKey = 'ro_test_key_media_url';
  const cfg = defaultConfig({
    admin_sha256: sha256Hex(adminKey),
    readonly_sha256: sha256Hex(roKey),
    bot_sha256: sha256Hex('bot_key_123'),
  });
  cfg.home_dir = dir;
  cfg.db_path = path.join(dir, 'wb.sqlite');
  cfg.logs_dir = path.join(dir, 'logs');
  cfg.exports_dir = path.join(dir, 'exports');
  cfg.listen.port = 0;
  cfg.workspace_root = dir;
  cfg.kb.base_url = `http://127.0.0.1:${fakeKb.port}/api/v1`;
  cfg.kb.token_file = tokFile;
  cfg.kb.timeout_ms = 3000;
  cfg.adapters = {
    ...(cfg.adapters || {}),
    kb: { mode: 'http', http: { baseUrl: cfg.kb.base_url, tokenFile: tokFile, timeoutMs: 3000 } },
    session: { mode: 'kb-engine' },
    videoAi: { mode: 'kb-engine' },
  };

  const app = createApp(cfg, { startTimers: false });
  const { port } = await app.listen(0);
  try {
    const loginAdmin = await httpReq(port, 'POST', '/api/auth/login', {
      headers: { Origin: `http://127.0.0.1:${port}` },
      body: { key: adminKey },
    });
    const adminCookie = loginAdmin.headers['set-cookie'][0].split(';')[0];
    const adminH = {
      Cookie: adminCookie,
      Origin: `http://127.0.0.1:${port}`,
      'X-CSRF-Token': loginAdmin.data.csrf_token,
    };

    const loginRo = await httpReq(port, 'POST', '/api/auth/login', {
      headers: { Origin: `http://127.0.0.1:${port}` },
      body: { key: roKey },
    });
    const roCookie = loginRo.headers['set-cookie'][0].split(';')[0];
    const roH = {
      Cookie: roCookie,
      Origin: `http://127.0.0.1:${port}`,
      'X-CSRF-Token': loginRo.data.csrf_token,
    };

    // 1. Readonly -> 403, missing CSRF -> 403
    assert.equal(
      (await httpReq(port, 'POST', '/api/ops/ingest/media-url', { headers: roH, body: { url_text: 'https://www.youtube.com/watch?v=12345678901' } })).status,
      403
    );
    assert.equal(
      (await httpReq(port, 'POST', '/api/ops/ingest/media-url', { headers: { Cookie: adminCookie, Origin: `http://127.0.0.1:${port}` }, body: { url_text: 'https://www.youtube.com/watch?v=12345678901' } })).status,
      403
    );

    // 2. Local SSRF blocked with 0 upstream calls
    const beforeCalls = fakeKb.calls.length;
    assert.equal(
      (await httpReq(port, 'POST', '/api/ops/ingest/media-url', { headers: adminH, body: { url_text: 'http://127.0.0.1:8790/secret' } })).status,
      400
    );
    assert.equal(
      (await httpReq(port, 'POST', '/api/ops/ingest/media-url', { headers: adminH, body: { url_text: 'https://user:pass@www.youtube.com/watch?v=abc' } })).status,
      400
    );
    assert.equal(fakeKb.calls.length, beforeCalls);

    // 3. Valid YouTube URL -> 202 queued; duplicate URL -> 200 duplicate
    const rQueue = await httpReq(port, 'POST', '/api/ops/ingest/media-url', {
      headers: adminH,
      body: { url_text: '看看这个 https://www.youtube.com/watch?v=dQw4w9WgXcQ', want_deep_watch: true },
    });
    assert.equal(rQueue.status, 202);
    assert.equal(rQueue.data.platform, 'youtube');

    const rDup = await httpReq(port, 'POST', '/api/ops/ingest/media-url', {
      headers: adminH,
      body: { url_text: 'https://www.youtube.com/watch?v=dup12345678' },
    });
    assert.equal(rDup.status, 200);
    assert.equal(rDup.data.status, 'duplicate');

    // 4. Recent filters only media_url origin jobs
    const rRecent = await httpReq(port, 'GET', '/api/ops/ingest/media-url/recent', { headers: { Cookie: adminCookie } });
    assert.equal(rRecent.status, 200);
    assert.equal(rRecent.data.items.length, 1);
    assert.equal(rRecent.data.items[0].origin, 'media_url');

    // 5. GET /api/ops/attention returns badge=0 (only auto alert exists!) + auto_count=1 + resolved_24h_count=1
    const rAtt = await httpReq(port, 'GET', '/api/ops/attention', { headers: { Cookie: adminCookie } });
    assert.equal(rAtt.status, 200);
    assert.equal(rAtt.data.badge, 0);
    assert.equal(rAtt.data.auto_count, 1);
    assert.equal(rAtt.data.resolved_24h_count, 1);
    assert.equal(rAtt.data.lamp, 'green');
  } finally {
    await app.close();
    fakeKb.server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
