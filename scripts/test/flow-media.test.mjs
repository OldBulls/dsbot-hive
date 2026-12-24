import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveFlowHome } from '../lib/flow/store.mjs';
import { probeFlowEnvironment } from '../lib/flow/ui.mjs';
import { hasFfmpeg } from './flow/helpers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const CLI = path.join(ROOT, 'scripts', 'flow-media.mjs');
const FLOW_TEST_DIR = path.join(HERE, 'flow');

test('flow-media probe：纯只读探测不写磁盘、不打开浏览器、未开通不阻断（exit 0）', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-flow-probe-'));
  const targetHome = path.join(tmp, '_flow');
  try {
    const res = spawnSync(process.execPath, [CLI, 'probe', '--home', targetHome, '--json'], {
      encoding: 'utf8',
      timeout: 15000,
    });
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const json = JSON.parse(res.stdout);
    assert.equal(json.ok, true);
    assert.equal(json.optional, true);
    assert.equal(typeof json.available, 'boolean');
    assert.equal(json.home, path.resolve(targetHome));
    assert.equal(fs.existsSync(targetHome), false, 'probe 不得创建 _flow 目录或任何文件');
    const direct = probeFlowEnvironment(targetHome);
    assert.equal(direct.ok, true);
    assert.equal(direct.optional, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('flow-media resolveFlowHome：默认指向调用工作目录而非只读技能目录', () => {
  const prevHome = process.env.FLOW_HOME;
  const prevRoot = process.env.FLOW_PROJECTS_ROOT;
  delete process.env.FLOW_HOME;
  delete process.env.FLOW_PROJECTS_ROOT;
  try {
    const fakeCwd = path.join(os.tmpdir(), 'hive-student-workspace');
    const resolved = resolveFlowHome(null, fakeCwd);
    assert.equal(resolved, path.join(path.resolve(fakeCwd), '_flow'));
    assert.equal(resolved.startsWith(path.join(ROOT, 'scripts')), false);
  } finally {
    if (prevHome !== undefined) process.env.FLOW_HOME = prevHome;
    if (prevRoot !== undefined) process.env.FLOW_PROJECTS_ROOT = prevRoot;
  }
});

test('flow-media 全套子测试（无 ffmpeg 环境下仅跳过需合成 MP4 的子文件）', () => {
  const all = fs.readdirSync(FLOW_TEST_DIR).filter((f) => f.endsWith('.test.mjs')).sort();
  const ffmpegNeeded = new Set([
    'a05_run_lifecycle.test.mjs',
    'a08_ledger_guard.test.mjs',
    'a18_count_recovery.test.mjs',
    'a19_qc.test.mjs',
    'a23_e2e.test.mjs',
  ]);
  const ffmpegOk = hasFfmpeg();
  const runFiles = all.filter((f) => ffmpegOk || !ffmpegNeeded.has(f)).map((f) => path.join(FLOW_TEST_DIR, f));
  assert.ok(runFiles.length >= 7);
  const childEnv = { ...process.env };
  delete childEnv.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...runFiles], {
    cwd: ROOT,
    env: childEnv,
    encoding: 'utf8',
    timeout: 180000,
  });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /fail 0/);
  assert.match(r.stdout, /tests \d+/);
});
