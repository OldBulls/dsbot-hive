/**
 * 升级脚本的冒烟自检通路：目标项目真能起服务时，自检应通过并完成升级。
 * 用一个几十行的最小 http 服务代替真实工作台，避免依赖外部环境。
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { upgrade } from '../upgrade-workbench.mjs';

// 这里的最小项目不含渲染器，显式路径透传由完整母版及升级入口用例验证。
test.beforeEach(t => {
  const previous = process.env.WB_CHROME_PATH;
  delete process.env.WB_CHROME_PATH;
  t.after(() => { if (previous !== undefined) process.env.WB_CHROME_PATH = previous; });
});

function sha(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function write(root, rel, content) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
}

function makeManifest(root, version, entries) {
  const files = Object.entries(entries).map(([rel, content]) => {
    write(root, rel, content);
    const buf = Buffer.from(content, 'utf8');
    return { path: rel, sha256: sha(buf), bytes: buf.length };
  });
  fs.writeFileSync(
    path.join(root, 'core-manifest.json'),
    JSON.stringify({ schema: 1, version, files }, null, 2)
  );
}

const MINI_SERVER = `import http from 'node:http';
const port = Number(process.env.PORT || process.env.WB_TEST_PORT || 0);
http
  .createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('ok');
  })
  .listen(port, '127.0.0.1');
`;

test('自检通路：目标服务能起来时升级完成，并写入 state.json', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'upgrade-smoke-'));
  const pkg = path.join(base, 'pkg');
  const target = path.join(base, 'target');
  const backupDir = path.join(base, 'backups');
  fs.mkdirSync(pkg, { recursive: true });
  fs.mkdirSync(target, { recursive: true });

  makeManifest(pkg, '2.0.0', { 'src/server.mjs': MINI_SERVER, 'public/tokens.css': ':root{}' });
  makeManifest(target, '1.0.0', {});

  const log = console.log;
  console.log = () => {};
  let result;
  try {
    result = await upgrade({ target, packageDir: pkg, backupDir });
  } finally {
    console.log = log;
  }

  assert.equal(result.ok, true);
  assert.ok(fs.existsSync(path.join(target, 'src/server.mjs')));
  const state = JSON.parse(fs.readFileSync(path.join(target, 'state.json'), 'utf8'));
  assert.equal(state.workbenchVersion, '2.0.0');
  assert.ok(fs.existsSync(path.join(target, 'core-manifest.json')));
});
