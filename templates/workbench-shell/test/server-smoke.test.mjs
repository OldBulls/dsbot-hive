/**
 * 母版实机冒烟：真起一个服务，验证静态、接口、304、路径穿越与登录闭环。
 * 用内存库，不落任何真实文件，跑完即销毁。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import http from 'node:http';
import { createWorkbenchServer } from '../src/server.mjs';

const TMP_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-smoke-home-'));
process.env.WORKBENCH_HOME = TMP_HOME;

test('实时冒烟：接口、静态、304、路径穿越、登录与写保护', async (t) => {
  const app = createWorkbenchServer({ port: 0, dbPath: ':memory:', startTimers: false });
  const info = await app.start();
  t.after(async () => {
    await app.stop();
    fs.rmSync(TMP_HOME, { recursive: true, force: true });
  });

  const base = `http://127.0.0.1:${info.port}`;
  const get = (p, headers = {}) => fetch(base + p, { headers });

  const index = await get('/');
  assert.equal(index.status, 200);
  assert.match(String(index.headers.get('cache-control')), /no-cache/);
  const etag = index.headers.get('etag');
  assert.match(String(etag), /^"[a-f0-9]{16}"$/);

  const notModified = await get('/', { 'If-None-Match': String(etag) });
  assert.equal(notModified.status, 304);

  for (const p of ['/tokens.css', '/app.css', '/shell.js', '/components/index.js', '/manifest.webmanifest', '/sw.js', '/icons/chevron-down.svg']) {
    const res = await get(p);
    assert.equal(res.status, 200, `${p} 应为 200`);
  }

  const modules = await get('/api/modules');
  assert.equal(modules.status, 200);
  const modJson = await modules.json();
  assert.equal(modJson.ok, true);
  assert.ok(Array.isArray(modJson.modules));
  assert.ok(modJson.modules.some((m) => m.id === 'example-module'));
  assert.equal(modJson.baseTabs.length, 4);

  const health = await get('/api/health');
  assert.equal(health.status, 200);
  const healthJson = await health.json();
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.status, '正常');

  const traversal = await get('/icons/..%2f..%2fpackage.json');
  assert.equal(traversal.status, 404);

  const unknown = await get('/api/not-exists');
  assert.equal(unknown.status, 404);
  const unknownJson = await unknown.json();
  assert.equal(unknownJson.error.code, 'NOT_FOUND');
  assert.match(unknownJson.error.message, /未找到接口/);

  const badHostStatus = await new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port: info.port, path: '/', method: 'GET', headers: { Host: 'evil.example' } },
      (res) => {
        res.resume();
        resolve(res.statusCode);
      }
    );
    req.on('error', reject);
    req.end();
  });
  assert.equal(badHostStatus, 403);

  const login = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: base },
    body: JSON.stringify({ key: 'no-such-key' }),
  });
  assert.ok([401, 503].includes(login.status), `未配置密钥时应拒绝，实测 ${login.status}`);
});
