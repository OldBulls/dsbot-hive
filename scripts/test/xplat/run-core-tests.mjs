#!/usr/bin/env node
// W2150 · 跨平台核心测试：逐文件收集结果，写出含 headSha 的 xplat-result.json。
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
const listPath = process.env.XPLAT_CORE_LIST || path.join(here, 'core-tests.txt');
const list = fs.readFileSync(listPath, 'utf8').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
const results = [];
let failed = 0;
for (const f of list) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, ['--test', '--test-concurrency=1', path.join('scripts/test', f)], {
    cwd: root, stdio: 'inherit', timeout: 900000,
  });
  const ok = r.status === 0;
  if (!ok) failed++;
  results.push({file: f, ok, status: r.status, signal: r.signal || null, durationMs: Date.now() - t0});
}
const out = {
  headSha: process.env.GITHUB_SHA || null,
  runId: process.env.GITHUB_RUN_ID || null,
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  results,
};
const outPath = process.env.XPLAT_RESULT || path.join(root, 'xplat-result.json');
fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify({runner: 'core-tests', files: list.length, failed, headSha: out.headSha, result: outPath}));
process.exit(failed === 0 ? 0 : 1);
