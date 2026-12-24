import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as Emb from '../lib/kb-embed.mjs';

const mk = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'w2150-d-')));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

async function withEnv(env, fn) {
  const old = {};
  for (const k of Object.keys(env)) { old[k] = process.env[k]; if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; }
  try { return await fn(); }
  finally { for (const k of Object.keys(env)) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } }
}

test('D-P2-1: venv-lock 五平台精确版本与未知平台回退', () => {
  const lock = Emb.readVenvLock();
  assert.equal(lock.schema, 1);
  assert.deepEqual(Object.keys(lock.platforms).sort(), ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'win32-x64']);
  assert.equal(Emb.venvSpec('linux', 'x64').versions.onnxruntime, '1.32.0');
  assert.equal(Emb.venvSpec('darwin', 'x64').versions.onnxruntime, '1.23.2');
  assert.equal(Emb.venvSpec('win32', 'x64').pinned, true);
  const fallback = Emb.venvSpec('freebsd', 'x64');
  assert.equal(fallback.pinned, false);
  assert.equal(fallback.venvUnpinned, true);
  assert.equal(fallback.warning, 'KB_EMBED_PIP_UNPINNED');
  assert.match(fallback.pipSpecs.join(' '), /onnxruntime>=1\.23,<1\.33/);
});

test('D-P2-4: --file 按 manifest.path 或 basename 找文件；缺件文案列两种路径', async () => {
  const mkModel = (homeDir, src, layout) => {
    const body = 'onnx-model-bytes'; const tok = '{"tok":1}';
    if (layout === 'nested') {
      fs.mkdirSync(path.join(src, 'onnx'), { recursive: true });
      fs.writeFileSync(path.join(src, 'onnx/model.onnx'), body);
    } else if (layout === 'flat') fs.writeFileSync(path.join(src, 'model.onnx'), body);
    if (layout !== 'missing') fs.writeFileSync(path.join(src, 'tokenizer.json'), tok);
    const mf = path.join(homeDir, 'manifest.json');
    fs.writeFileSync(mf, JSON.stringify({ name: 'bge-small-zh-v1.5', dim: 512, files: {
      'model.onnx': { sha256: sha(body), path: 'onnx/model.onnx' },
      'tokenizer.json': { sha256: sha(tok), path: 'tokenizer.json' },
    } }));
    return mf;
  };
  for (const layout of ['nested', 'flat']) {
    const homeDir = mk(); const src = mk(); const mf = mkModel(homeDir, src, layout);
    const mod = await withEnv({ KB_EMBED_HOME: homeDir, KB_EMBED_MANIFEST: mf }, async () =>
      import('../lib/kb-embed.mjs?dgroup=' + mk()));
    const r = await withEnv({ KB_EMBED_HOME: homeDir, KB_EMBED_MANIFEST: mf }, async () =>
      mod.modelInstall({ file: src, withVenv: false }));
    assert.equal(r.ok, true, `${layout}: ${JSON.stringify(r)}`);
    assert.equal(r.downloaded, 2);
  }
  const homeDir = mk(); const src = mk(); const mf = mkModel(homeDir, src, 'missing');
  const mod = await withEnv({ KB_EMBED_HOME: homeDir, KB_EMBED_MANIFEST: mf }, async () =>
    import('../lib/kb-embed.mjs?dgroup=' + mk()));
  const r = await withEnv({ KB_EMBED_HOME: homeDir, KB_EMBED_MANIFEST: mf }, async () =>
    mod.modelInstall({ file: src, withVenv: false }));
  assert.equal(r.ok, false); assert.equal(r.reason, 'KB_EMBED_FILE_MISSING');
  assert.deepEqual(r.expectedPaths, ['onnx/model.onnx', 'model.onnx']);
  assert.match(r.message, /onnx\/model\.onnx/); assert.match(r.message, /model\.onnx/);
});

test('D-P2-2: 假 venv 缺 import 时删除并按平台锁重建一次', { skip: process.platform === 'win32' }, async () => {
  const homeDir = mk(); const mod = await withEnv({ KB_EMBED_HOME: homeDir }, async () =>
    import('../lib/kb-embed.mjs?dgroup=rebuild-' + mk()));
  const broken = path.join(homeDir, 'venv/bin/python');
  fs.mkdirSync(path.dirname(broken), { recursive: true });
  fs.writeFileSync(broken, '#!/bin/sh\nexit 1\n'); fs.chmodSync(broken, 0o755);
  fs.writeFileSync(path.join(homeDir, 'venv/.hive-managed'), JSON.stringify({ schema: 1, platform: Emb.venvLockKey() }));
  const base = path.join(homeDir, 'fake-python');
  fs.writeFileSync(base, [
    '#!/bin/sh',
    'if [ "$2" = "--version" ]; then echo "Python 3.12.0"; exit 0; fi',
    'if [ "$2" = "-m" ] && [ "$3" = "venv" ]; then',
    '  dir="$4"; mkdir -p "$dir/bin";',
    "  printf '%s\\n' '#!/bin/sh' 'if [ \"$4\" = \"-c\" ]; then printf \"%s\\\\n\" \"{\\\"onnxruntime\\\":\\\"1.23.2\\\",\\\"tokenizers\\\":\\\"0.21.4\\\",\\\"numpy\\\":\\\"2.4.6\\\"}\"; exit 0; fi' 'exit 0' > \"$dir/bin/python\";",
    '  chmod +x "$dir/bin/python"; exit 0;',
    'fi',
    'exit 0',
  ].join('\n'));
  fs.chmodSync(base, 0o755);
  const r = await withEnv({ KB_EMBED_PYTHON: base, KB_EMBED_PIP_INDEX: undefined }, async () => mod.ensureVenv({ timeoutMs: 30000 }));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.created, true);
  assert.equal(r.pipSource, 'https://mirrors.aliyun.com/pypi/simple');
  assert.equal(r.venvUnpinned, false);
  assert.equal(r.versions.tokenizers, '0.21.4');
  const s = mod.embedStatus();
  assert.equal(s.venvReady, true); assert.equal(s.pipSource, 'https://mirrors.aliyun.com/pypi/simple');
  assert.equal(s.versions.numpy, '2.4.6'); assert.equal(s.venvUnpinned, false);
});

test('D-P2-3: pip 单源超时后换源并记录 pipSource', { skip: process.platform === 'win32' }, async () => {
  const homeDir = mk(); const mod = await withEnv({ KB_EMBED_HOME: homeDir }, async () =>
    import('../lib/kb-embed.mjs?dgroup=timeout-' + mk()));
  const base = path.join(homeDir, 'fake-python');
  fs.writeFileSync(base, `#!/bin/sh
if [ "$2" = "--version" ]; then echo "Python 3.12.0"; exit 0; fi
if [ "$2" = "-m" ] && [ "$3" = "venv" ]; then
  dir="$4"; mkdir -p "$dir/bin"
  cat > "$dir/bin/python" <<'PY'
#!/bin/sh
prev=""; idx=""
for a in "$@"; do if [ "$prev" = "--index-url" ]; then idx="$a"; fi; prev="$a"; done
if [ "$4" = "-c" ]; then printf '%s\\n' '{"onnxruntime":"1.32.0","tokenizers":"0.21.4","numpy":"2.4.6"}'; exit 0; fi
case "$idx" in *aliyun*) sleep 2; exit 1;; *pypi.org*) exit 0;; *) exit 1;; esac
PY
  chmod +x "$dir/bin/python"; exit 0
fi
exit 0
`);
  fs.chmodSync(base, 0o755);
  const t0 = Date.now();
  const r = await withEnv({ KB_EMBED_PYTHON: base, KB_EMBED_PIP_INDEX: undefined }, async () => mod.ensureVenv({ sourceTimeoutMs: 250, timeoutMs: 30000 }));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.pipSource, 'https://pypi.org/simple');
  assert.ok(Date.now() - t0 < 5000, '单源超时后应立即换源');
});

test('D-P2-7: --help 含 ext install 的第三方镜像说明', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const r = spawnSync(process.execPath, ['scripts/kb-engine.mjs', '--help'], { cwd: root, encoding: 'utf8', timeout: 20000, env: { ...process.env, HOME: mk() } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /gh-proxy\.com/); assert.match(r.stdout, /3 次重试/); assert.match(r.stdout, /github 直连/);
});

test('D-P2-6: run-core-tests 写出含 headSha 的结果 JSON，退出码按失败数', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const dir = mk();
  const listPath = path.join(dir, 'list.txt'); const outPath = path.join(dir, 'xplat-result.json');
  fs.writeFileSync(listPath, 'copy-tree.test.mjs\n');
  const r = spawnSync(process.execPath, ['scripts/test/xplat/run-core-tests.mjs'], { cwd: root, encoding: 'utf8', timeout: 60000,
    env: { ...process.env, XPLAT_CORE_LIST: listPath, XPLAT_RESULT: outPath, GITHUB_SHA: 'a'.repeat(40), GITHUB_RUN_ID: '12345' } });
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(fs.readFileSync(outPath, 'utf8'));
  assert.equal(j.headSha, 'a'.repeat(40)); assert.equal(j.runId, '12345');
  assert.equal(j.platform, process.platform); assert.equal(j.arch, process.arch); assert.equal(j.node, process.version);
  assert.equal(j.results.length, 1); assert.equal(j.results[0].file, 'copy-tree.test.mjs'); assert.equal(j.results[0].ok, true);
});
