import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveFlowHome, ensureFlowHome, DEFAULT_CONFIG } from '../lib/flow/store.mjs';
import { probeFlowEnvironment, runEgoScript, createUiDriver, wrapBody, UI_BODIES } from '../lib/flow/ui.mjs';
import { hasFfmpeg } from './flow/helpers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const CLI = path.join(ROOT, 'scripts', 'flow-media.mjs');
const FLOW_TEST_DIR = path.join(HERE, 'flow');

/** 创建跨平台假 ego-browser（Windows 走 .cmd 实测 cmd.exe + shell:true；POSIX 走可执行脚本） */
function makeFakeEgoBin(baseDir, runnerSource) {
  const binDir = path.join(baseDir, 'fake ego dir');
  fs.mkdirSync(binDir, { recursive: true });
  const runnerPath = path.join(binDir, 'runner.mjs');
  fs.writeFileSync(runnerPath, runnerSource, 'utf8');
  if (process.platform === 'win32') {
    const cmdPath = path.join(binDir, 'ego-browser.cmd');
    fs.writeFileSync(cmdPath, `@echo off\r\n"${process.execPath}" "${runnerPath}" %*\r\n`, 'utf8');
    return cmdPath;
  }
  const shPath = path.join(binDir, 'ego-browser');
  fs.writeFileSync(shPath, `#!/bin/sh\nexec "${process.execPath}" "${runnerPath}" "$@"\n`, 'utf8');
  fs.chmodSync(shPath, 0o755);
  return shPath;
}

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

test('flow-media runEgoScript：≥13,500 字符脚本走 stdin 管道，跨平台（含 Windows cmd.exe）不超限且不展开 %VAR%', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-flow-ego-stdin-'));
  try {
    // 校验所有内嵌脚本均不含 REPL 控制指令 .cell / .end
    for (const [name, body] of Object.entries(UI_BODIES)) {
      const full = wrapBody(body);
      assert.equal(/^\s*\.(cell|end)\b/m.test(full), false, `${name} 不得含 REPL 指令`);
    }

    const runner = `
import crypto from 'node:crypto';
import fs from 'node:fs';
const argv = process.argv.slice(2);
const stdin = fs.readFileSync(0, 'utf8');
process.stdout.write(JSON.stringify({
  argv,
  len: stdin.length,
  sha256: crypto.createHash('sha256').update(stdin, 'utf8').digest('hex'),
  hasLiteralPctPath: stdin.includes('%PATH%'),
  hasLiteralPctComspec: stdin.includes('%COMSPEC%'),
  hasDoubleQuote: stdin.includes('\\"quoted\\"'),
  hasSingleQuote: stdin.includes("'single'"),
}));
`;
    const fakeBin = makeFakeEgoBin(tmp, runner);
    const prepareWrapped = wrapBody(UI_BODIES.prepare);
    const marker = '\n// literal check: %PATH% %COMSPEC% "quoted" \'single\' 100%\n';
    const padding = '// ' + 'FLOW_STDIN_XPLAT_CHECK_'.repeat(80) + '\n';
    const longScript = prepareWrapped + marker + padding;
    assert.ok(longScript.length >= 13500, `测试脚本长度应 >= 13500（实际 ${longScript.length}）`);

    const r = runEgoScript(longScript, { egoBin: fakeBin, timeoutMs: 30000 });
    assert.equal(r.status, 0, `exit=${r.status} stderr=${r.stderr}`);
    const parsed = JSON.parse(r.stdout);
    assert.deepEqual(parsed.argv, ['nodejs'], '命令行参数必须仅为 ["nodejs"]，严禁把脚本塞进 -e');
    assert.equal(parsed.len, longScript.length);
    assert.equal(parsed.sha256, crypto.createHash('sha256').update(longScript, 'utf8').digest('hex'));
    assert.equal(parsed.hasLiteralPctPath, true);
    assert.equal(parsed.hasLiteralPctComspec, true);
    assert.equal(parsed.hasDoubleQuote, true);
    assert.equal(parsed.hasSingleQuote, true);

    // 缺失二进制（显式路径 + 裸命令名）→ 均抛 FLOW_UNAVAILABLE
    assert.throws(
      () => runEgoScript('console.log(1)', { egoBin: path.join(tmp, 'no-such-ego-bin-99999') }),
      (err) => err && err.code === 'FLOW_UNAVAILABLE',
    );
    assert.throws(
      () => runEgoScript('console.log(1)', { egoBin: 'no-such-ego-browser-cmd-99999' }),
      (err) => err && err.code === 'FLOW_UNAVAILABLE',
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('flow-media createUiDriver：doctor / preflightQuotes / prepare 真实长脚本（8k–12k+）跨平台端到端走通', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-flow-driver-'));
  try {
    const home = path.join(tmp, '_flow');
    ensureFlowHome(home);
    const runner = `
import fs from 'node:fs';
const argv = process.argv.slice(2);
if (argv.length !== 1 || argv[0] !== 'nodejs') {
  process.stderr.write('unexpected argv: ' + JSON.stringify(argv));
  process.exit(2);
}
const script = fs.readFileSync(0, 'utf8');
const inM = script.match(/const INPUT_PATH = ("(?:\\\\.|[^"\\\\])*");/);
const outM = script.match(/const OUTPUT_PATH = ("(?:\\\\.|[^"\\\\])*");/);
if (!inM || !outM) {
  process.stderr.write('missing INPUT_PATH or OUTPUT_PATH');
  process.exit(3);
}
const inPath = JSON.parse(inM[1]);
const outPath = JSON.parse(outM[1]);
const input = JSON.parse(fs.readFileSync(inPath, 'utf8'));
let out = { ok: true, scriptLen: script.length };
if (inPath.includes('ui-balance-')) {
  out = {
    ok: true,
    scriptLen: script.length,
    loggedIn: true,
    total: 5050,
    dailyRemaining: 50,
    monthlyResetAt: '2027-01-17T22:10:00+08:00',
    planTier: 'ultra',
    switches: { 'Visible watermarking': false, 'Help improve Flow': true, 'Return silent videos': false },
  };
} else if (inPath.includes('ui-models-')) {
  out = { ok: true, scriptLen: script.length, models: ['Omni 1.2 Flash', 'Veo 3.1 - Lite'] };
} else if (inPath.includes('ui-preflight-')) {
  out = {
    ok: true,
    scriptLen: script.length,
    models: ['Omni 1.2 Flash', 'Veo 3.1 - Lite'],
    items: (input.jobs || []).map((j) => ({ jobId: j.jobId, ok: true, quoteCredits: 3, resolution: '360p', durationS: 3 })),
  };
} else if (inPath.includes('ui-prepare-')) {
  out = {
    ok: true,
    scriptLen: script.length,
    projectId: 'proj-xplat-001',
    quoteCredits: 3,
    ready: true,
  };
}
fs.writeFileSync(outPath, JSON.stringify(out), 'utf8');
`;
    const fakeBin = makeFakeEgoBin(tmp, runner);
    const driver = createUiDriver({ home, config: DEFAULT_CONFIG, egoBin: fakeBin });

    const doc = await driver.doctor();
    assert.equal(doc.loggedIn, true);
    assert.equal(doc.total, 5050);
    assert.equal(doc.dailyRemaining, 50);
    assert.deepEqual(doc.models, ['Omni 1.2 Flash', 'Veo 3.1 - Lite']);

    const pf = await driver.preflightQuotes({
      plan: {
        jobs: [{ jobId: 'e01', decision: 'ok', choice: { model: 'omni-1.2-flash', resolution: '360p', durationS: 3, count: 1 }, prompt: 'rainy street' }],
      },
    });
    assert.equal(pf.items.length, 1);
    assert.equal(pf.items[0].quoteCredits, 3);

    const prep = await driver.prepare({
      space: 'flow-test-space',
      projectId: null,
      job: { jobId: 'e01', attempt: 1, choice: { model: 'omni-1.2-flash', resolution: '360p', durationS: 3, count: 1 } },
      jobDoc: { prompt: 'A quiet raindrop hitting glass at dusk, slow macro.' },
    });
    assert.equal(prep.ok, true);
    assert.equal(prep.projectId, 'proj-xplat-001');
    assert.ok(prep.scriptLen >= 12000, `BODY_PREPARE 包装后应 >= 12000 字符（实际 ${prep.scriptLen}）`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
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
