// 2.14.0 · B 组核心测试：v1→v2 迁移 / A3b 2.13.0 写回自愈 / hybrid / 编译锁 / 私密隔离 / MCP
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import * as K from '../lib/kb-index.mjs';
import * as V from '../lib/kb-vector.mjs';
import * as C from '../kb-compile.mjs';
import * as PR from '../lib/kb-private.mjs';
import * as E from '../lib/kb-embed.mjs';
import {createKbServer} from '../lib/kb-http.mjs';
import {mcpHandle} from '../kb-mcp.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const FIX213 = path.join(HERE, 'fixtures', 'kb-2130', 'kb-index.mjs');

const mk = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kb2140-')));
const w = (root, rel, text) => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), {recursive: true}); fs.writeFileSync(p, text); };
function vault() {
  const v = mk();
  w(v, '10_Wiki/a.md', '---\ntitle: 知识库检索设计\ndoc_type: concept\nvalue_score: 4\n---\n# 知识库检索设计\n\n本地知识库使用 SQLite FTS5 做全文检索。\n');
  w(v, '10_Wiki/b.md', '---\ntitle: 向量检索方案\ndoc_type: concept\n---\n# 向量检索方案\n\nsqlite-vec 做向量检索，bge-small 嵌入。\n');
  w(v, '20_Projects/c.md', '---\ntitle: 项目文档\n---\n# 项目\n\n项目里提到知识库检索与 MCP。\n');
  w(v, '10_Wiki/priv.md', '---\ntitle: 私密笔记\nsensitivity: private\n---\n# 私密\n\n秘密内容。\n');
  return v;
}
function fakeVec(text, dim = 512) {
  const a = new Float32Array(dim); let h = 2166136261 >>> 0;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  let x = h || 1;
  for (let i = 0; i < dim; i++) { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; a[i] = (x / 4294967296) * 2 - 1; }
  let n = 0; for (const t of a) n += t * t; n = Math.sqrt(n) || 1;
  for (let i = 0; i < dim; i++) a[i] /= n;
  return a;
}
const fakeEmbedBatch = async (texts) => texts.map((t) => fakeVec(t));

test('A2 fail-open: 无扩展（KB_VEC_DISABLE）→ index/search/status 正常且 vector.mode=fts', () => {
  const v = vault(); const st = mk();
  const old = process.env.KB_VEC_DISABLE; process.env.KB_VEC_DISABLE = '1';
  try {
    const r = K.indexVault({vault: v, stateDir: st});
    assert.equal(r.ok, true);
    const s = K.statusIndex({stateDir: st});
    assert.equal(s.vector.mode, 'fts'); assert.equal(s.vector.extension, 'none');
    const q = K.searchIndex({stateDir: st, query: '知识库检索'});
    assert.equal(q.mode, 'fts'); assert.ok(q.total >= 1);
    assert.equal(K.verifyIndex(st).ok, true);
  } finally { if (old === undefined) delete process.env.KB_VEC_DISABLE; else process.env.KB_VEC_DISABLE = old; }
});

test('A2 fail-open: 扩展加载抛错（KB_VEC_EXT_ONLY 指向坏文件）→ 仍走 FTS，不抛 5xx', () => {
  const v = vault(); const st = mk();
  const bad = path.join(mk(), 'vec0.bin'); fs.writeFileSync(bad, 'not a dylib');
  const old1 = process.env.KB_VEC_EXT_ONLY, old2 = process.env.KB_VEC_EXT;
  process.env.KB_VEC_EXT_ONLY = '1'; process.env.KB_VEC_EXT = bad;
  try {
    assert.equal(K.indexVault({vault: v, stateDir: st}).ok, true);
    const s = K.statusIndex({stateDir: st});
    assert.equal(s.vector.mode, 'fts');
    assert.ok(K.searchIndex({stateDir: st, query: '知识库'}).total >= 1);
  } finally {
    if (old1 === undefined) delete process.env.KB_VEC_EXT_ONLY; else process.env.KB_VEC_EXT_ONLY = old1;
    if (old2 === undefined) delete process.env.KB_VEC_EXT; else process.env.KB_VEC_EXT = old2;
  }
});

test('A3 v1→v2 迁移 + 2.13.0 只读回读 v2 库', async () => {
  const v = vault(); const st = mk();
  const kb2130 = await import('file://' + FIX213);
  const r1 = kb2130.indexVault({vault: v, stateDir: st});
  assert.equal(r1.ok, true);
  assert.equal(K.getUserVersion ? null : null, null); // noop
  const o = K.openIndex(st, {readOnly: true}); const uv = o.db.prepare('PRAGMA user_version').get().user_version; o.db.close();
  assert.equal(Number(uv), 1, '2.13.0 建的是 v1');
  K.indexVault({vault: v, stateDir: st}); // 2.14.0 打开升级 → user_version 2
  const o2 = K.openIndex(st, {readOnly: true});
  assert.equal(Number(o2.db.prepare('PRAGMA user_version').get().user_version), 2);
  assert.equal(o2.db.prepare("SELECT value FROM meta WHERE key='engine_version'").get().value, '2.14.0');
  o2.db.close();
  assert.equal(K.verifyIndex(st).ok, true);
  // 2.13.0 只读回读 v2 库
  const oldV = kb2130.verifyIndex(st); assert.equal(oldV.ok, true);
  const oldS = kb2130.searchIndex({stateDir: st, query: '知识库'}); assert.ok(oldS.total >= 1);
});

test('A3b 2.13.0 写回 2.14.0 索引 → 自动降 fts;compile 重建 → hybrid;0 MISATTACHED', async () => {
  const v = vault(); const st = mk();
  K.indexVault({vault: v, stateDir: st});
  let r = await C.runCompile({stateDir: st, embedBatch: fakeEmbedBatch});
  assert.equal(r.ok, true);
  assert.equal(K.statusIndex({stateDir: st}).vector.mode, 'hybrid');
  // 2.13.0 真 indexVault 写回：先删 1 篇 → index；再增 1 篇 → index（chunk_id 复用）
  const kb2130 = await import('file://' + FIX213);
  fs.unlinkSync(path.join(v, '10_Wiki/b.md'));
  kb2130.indexVault({vault: v, stateDir: st});
  w(v, '10_Wiki/d.md', '---\ntitle: 新笔记\n---\n# 新笔记\n\n新增的向量检索知识库内容。\n');
  kb2130.indexVault({vault: v, stateDir: st});
  const s1 = K.statusIndex({stateDir: st});
  assert.equal(s1.vector.mode, 'fts'); assert.equal(s1.vector.needsRebuild, true);
  const s2 = K.searchIndex({stateDir: st, query: '知识库', qvec: fakeVec('知识库')});
  assert.equal(s2.mode, 'fts', '降级后 --vector auto 只走 FTS（无错配）');
  // compile 重建 → hybrid
  r = await C.runCompile({stateDir: st, embedBatch: fakeEmbedBatch});
  assert.equal(r.ok, true);
  assert.equal(K.statusIndex({stateDir: st}).vector.mode, 'hybrid');
  const o = K.openIndex(st, {readOnly: true}); const db = o.db;
  const mis = db.prepare(`SELECT COUNT(*) c FROM vec_chunks v JOIN chunks c ON c.chunk_id=v.chunk_id
    JOIN files f ON f.path=c.path WHERE NOT (v.path=c.path AND v.sha256=f.sha256)`).get().c;
  db.close();
  assert.equal(mis, 0, '0 条 MISATTACHED');
  assert.equal(K.verifyIndex(st).ok, true);
});

test('A4 hybrid: RRF 公式与字段 / --vector off 恒 fts', async () => {
  const v = vault(); const st = mk();
  K.indexVault({vault: v, stateDir: st});
  assert.equal((await C.runCompile({stateDir: st, embedBatch: fakeEmbedBatch})).ok, true);
  const qvec = fakeVec('知识库检索');
  const h = K.searchIndex({stateDir: st, query: '知识库检索', limit: 5, qvec});
  assert.equal(h.mode, 'hybrid'); assert.ok(h.total >= 1);
  for (const x of h.hits) {
    const ef = x.fts_rank ? 0.6 / (60 + x.fts_rank) : 0;
    const ev = x.vec_rank ? 0.4 / (60 + x.vec_rank) : 0;
    assert.ok(Math.abs((ef + ev) - x.hybrid_score) < 1e-6, 'hybrid_score 符合 §6.7 公式');
  }
  for (let i = 1; i < h.hits.length; i++) assert.ok(h.hits[i - 1].hybrid_score >= h.hits[i].hybrid_score);
  const off = K.searchIndex({stateDir: st, query: '知识库检索', limit: 5, vector: 'off', qvec});
  assert.equal(off.mode, 'fts');
  const noq = K.searchIndex({stateDir: st, query: '知识库检索', limit: 5});
  assert.equal(noq.mode, 'fts');
});

test('A5 pending 口径 + compile.lock 互斥/心跳/stale 接管', async () => {
  const v = vault(); const st = mk();
  K.indexVault({vault: v, stateDir: st});
  const o = K.openIndex(st); const p0 = K.pendingCount(o.db); o.db.close();
  assert.equal(p0, K.statusIndex({stateDir: st}).index.chunks, '未编译时 pending=chunks');
  const l1 = C.acquireCompileLock(st);
  assert.equal(l1.ok, true);
  assert.equal(C.acquireCompileLock(st).ok, false);
  assert.equal(C.acquireCompileLock(st).reason, 'KB_COMPILE_BUSY');
  assert.equal(C.heartbeatCompileLock(st, l1.token), true);
  C.releaseCompileLock(st, l1.token);
  assert.equal(fs.existsSync(C.lockPath(st)), false, 'token 匹配才 unlink');
  // 伪造 dead pid → stale → 接管
  fs.writeFileSync(C.lockPath(st), JSON.stringify({pid: 99999999, startedAt: Date.now(), heartbeatAt: Date.now(), token: 'x'}));
  assert.equal(C.isStale(C.readLock(st)), true);
  assert.equal(C.acquireCompileLock(st).ok, true);
  C.releaseCompileLock(st, C.readLock(st).token);
  await C.runCompile({stateDir: st, embedBatch: fakeEmbedBatch});
  assert.equal(K.statusIndex({stateDir: st}).queue.pending, 0);
  // .stale.* 留 3
  for (let i = 0; i < 5; i++) fs.writeFileSync(path.join(st, 'compile.lock.stale.' + (1000 + i)), 'x');
  C.pruneStale(st, 3);
  assert.equal(fs.readdirSync(st).filter((n) => n.startsWith('compile.lock.stale.')).length, 3);
});

test('A5b 崩溃回收：持锁进程被 SIGKILL → 下次 compile 可接管', async () => {
  const st = mk();
  const child = (await import('node:child_process')).spawn(process.execPath, ['-e',
    `import('file://' + ${JSON.stringify(path.join(ROOT, 'scripts', 'kb-compile.mjs'))}).then(m=>{const r=m.acquireCompileLock(${JSON.stringify(st)}); console.log(r.ok?'LOCKED':'NO'); setTimeout(()=>{},60000);})`], {stdio: ['ignore', 'pipe', 'ignore']});
  await new Promise((res) => child.stdout.once('data', d => res(String(d))));
  assert.equal(C.readLock(st) !== null, true);
  child.kill('SIGKILL');
  await new Promise((r) => setTimeout(r, 200));
  const got = C.acquireCompileLock(st);
  assert.equal(got.ok, true, 'pid 已死 → stale 接管');
  C.releaseCompileLock(st, got.token);
});

test('A6 私密隔离：assertPrivateVault 精确 realpath / private index 不走 assertVault / 不跳 private 字段', () => {
  const v = vault(); const pv = mk();
  w(pv, '10_Wiki/x.md', '---\ntitle: 私密库笔记\nsensitivity: private\nvalue_score: 5\n---\n# 私密库笔记\n\n私密库自有内容。\n');
  w(pv, '10_Wiki/y.md', '---\ntitle: 普通\n---\n# 普通\n\n普通内容。\n');
  const st = {vaultPath: v, privateVaultPath: pv};
  assert.equal(PR.assertPrivateVault(pv, st), fs.realpathSync(pv));
  assert.throws(() => PR.assertPrivateVault(v, st), /KB_PRIVATE_VAULT_MISMATCH|精确/);
  assert.throws(() => PR.assertPrivateVault(pv, {}), (e) => e.code === 'KB_PRIVATE_NOT_CONFIGURED');
  const pst = mk();
  const pr = K.indexVault({vault: pv, stateDir: pst, state: st, mode: 'private'});
  assert.equal(pr.ok, true);
  assert.equal(K.statusIndex({stateDir: pst}).index.files, 2, 'private 模式不跳过 sensitivity:private 笔记');
  const o = K.openIndex(pst, {readOnly: true});
  assert.equal(o.db.prepare("SELECT value FROM meta WHERE key='private'").get().value, '1');
  o.db.close();
  assert.ok(K.searchIndex({stateDir: pst, query: '私密库'}).total >= 1);
  // public 仍跳过 private
  const pubst = mk();
  K.indexVault({vault: v, stateDir: pubst, state: st});
  assert.ok(K.searchIndex({stateDir: pubst, query: '秘密'}).total === 0);
  // private stateDir/token 与 public 不同
  assert.notEqual(PR.privateStateDir(), pst);
});

test('A7 MCP：initialize/tools/list 仅 2 个 public 工具；tools/call 通', () => {
  const v = vault(); const st = mk();
  K.indexVault({vault: v, stateDir: st});
  const ini = mcpHandle({id: 1, method: 'initialize', params: {}}, {stateDir: st, vault: v});
  assert.equal(ini.result.serverInfo.name, 'dsbot-hive-kb');
  assert.equal(ini.result.serverInfo.version, '2.14.0');
  const tl = mcpHandle({id: 2, method: 'tools/list'}, {stateDir: st, vault: v});
  assert.deepEqual(tl.result.tools.map((t) => t.name), ['kb_search', 'kb_get_doc']);
  const c1 = mcpHandle({id: 3, method: 'tools/call', params: {name: 'kb_search', arguments: {query: '知识库', limit: 3}}}, {stateDir: st, vault: v});
  const items = JSON.parse(c1.result.content[0].text).items;
  assert.ok(items.length >= 1);
  const c2 = mcpHandle({id: 4, method: 'tools/call', params: {name: 'kb_get_doc', arguments: {id: items[0].doc_id}}}, {stateDir: st, vault: v});
  assert.ok(JSON.parse(c2.result.content[0].text).body_markdown.length > 0);
});

// ===== W1840 返工新增（P1-1 / P1-2 / P2 覆盖）=====

function writeFakeEmbedWorker() {
  const f = path.join(mk(), 'fake-embed-worker.cjs');
  fs.writeFileSync(f, `
let n = 0;
const rl = require('node:readline').createInterface({input: process.stdin});
rl.on('line', (line) => {
  const m = JSON.parse(line); const mode = process.argv[2] || 'ok';
  if (mode === 'silent') return;
  const reply = () => { n++; process.stdout.write(JSON.stringify({id: m.id, ok: true, dim: 3, values: [n, 0, 0]}) + '\\n'); };
  if (mode === 'slow') setTimeout(reply, 120); else reply();
});
`);
  return f;
}

test('P1-1 QueryEmbedder: 假 worker 成功→Float32Array；同文本命中 LRU 不再请求；超时→null', async () => {
  const fw = writeFakeEmbedWorker();
  const e = new E.QueryEmbedder({timeoutMs: 1000, workerCmd: [process.execPath, fw, 'ok']});
  try {
    const v = await e.query('知识库 检索');
    assert.ok(v instanceof Float32Array); assert.equal(v.length, 3); assert.deepEqual(Array.from(v), [1, 0, 0]);
    const v2 = await e.query('  知识库   检索 ');
    assert.deepEqual(Array.from(v2), [1, 0, 0], 'LRU 命中（假 worker 计数没增）');
    assert.equal(e.cache.size, 1);
    const man = E.readEmbedManifest(); const msha = man && man.files && man.files['model.onnx'] ? man.files['model.onnx'].sha256 : '';
    assert.equal(e._cacheKey('Hello  WORLD'), crypto.createHash('sha256').update('hello world\0' + msha).digest('hex'), 'LRU key = sha256(normalized + NUL + modelSha)');
  } finally { e.close(); }
  const e2 = new E.QueryEmbedder({timeoutMs: 200, workerCmd: [process.execPath, fw, 'silent']});
  e2.coldStarted = true;
  const t0 = Date.now(); const v = await e2.query('超时查询');
  assert.equal(v, null); const dt = Date.now() - t0;
  assert.ok(dt >= 150 && dt < 3000, '超时返回 null（' + dt + 'ms）');
  assert.equal(e2.pending.size, 0, '超时后 pending 清理');
  e2.close();
});

test('P1-1 QueryEmbedder: 并发≤2 队列 8 满 → KB_QUERY_EMBED_BUSY；coldStarted 收到回复才置 true', async () => {
  const fw = writeFakeEmbedWorker();
  const e = new E.QueryEmbedder({timeoutMs: 2000, maxInflight: 1, maxQueue: 1, workerCmd: [process.execPath, fw, 'slow']});
  const p1 = e.query('q1'); const p2 = e.query('q2');
  let busy = null; try { await e.query('q3'); } catch (err) { busy = err.code; }
  assert.equal(busy, 'KB_QUERY_EMBED_BUSY');
  await Promise.all([p1, p2]);
  assert.equal(e.coldStarted, true);
  e.close();
});

test('P1-2 model install: --file 成功 / SHA 不符拒 / 空 manifest 拒 / manifest 标志不虚报', async () => {
  const home = mk(); const src = mk();
  const body = 'fake-bge-model-bytes';
  fs.writeFileSync(path.join(src, 'model.onnx'), body); fs.writeFileSync(path.join(src, 'tokenizer.json'), '{"t":1}');
  const mf = path.join(mk(), 'm.json');
  const good = {name: 'bge-small-zh-v1.5', dim: 512, license: 'Apache-2.0', files: {
    'model.onnx': {sha256: crypto.createHash('sha256').update(body).digest('hex')},
    'tokenizer.json': {sha256: crypto.createHash('sha256').update('{"t":1}').digest('hex')}}};
  const oldHome = process.env.KB_EMBED_HOME, oldMan = process.env.KB_EMBED_MANIFEST;
  try {
    fs.writeFileSync(mf, JSON.stringify(good));
    process.env.KB_EMBED_HOME = home; process.env.KB_EMBED_MANIFEST = mf;
    const Em = await import('../lib/kb-embed.mjs?kbembed=' + Math.random().toString(36).slice(2));
    const r = await Em.modelInstall({file: src, withVenv: false});
    assert.equal(r.ok, true); assert.equal(r.mirror, 'local'); assert.equal(r.bytes, body.length + 7);
    assert.ok(fs.existsSync(path.join(home, 'models', 'bge-small-zh-v1.5', 'model.onnx')));
    const s = Em.embedStatus(); assert.equal(s.modelInstalled, true); assert.equal(s.manifest, true); assert.equal(s.vectorMode, 'fts');
    const bad = JSON.parse(JSON.stringify(good)); bad.files['model.onnx'].sha256 = '0'.repeat(64);
    fs.writeFileSync(mf, JSON.stringify(bad));
    const r2 = await Em.modelInstall({file: src, withVenv: false, force: true});
    assert.equal(r2.ok, false); assert.equal(r2.reason, 'KB_EMBED_SHA_MISMATCH');
    fs.writeFileSync(mf, JSON.stringify({name: 'bge-small-zh-v1.5', files: {}}));
    const r3 = await Em.modelInstall({file: src, withVenv: false});
    assert.equal(r3.reason, 'KB_EMBED_MANIFEST_MISSING');
    assert.equal(Em.embedStatus().manifest, false);
  } finally {
    if (oldHome === undefined) delete process.env.KB_EMBED_HOME; else process.env.KB_EMBED_HOME = oldHome;
    if (oldMan === undefined) delete process.env.KB_EMBED_MANIFEST; else process.env.KB_EMBED_MANIFEST = oldMan;
  }
});

test('P1-2 model install --mirror: 本地 HTTP 桩服务器真下载 + SHA 校验落盘 / 不符拒', async () => {
  const home = mk(); const body = 'mirror-model-bytes';
  const mf = path.join(mk(), 'm.json');
  const srv = http.createServer((req, res) => {
    if (req.url === '/onnx/model.onnx') { res.writeHead(200); res.end(body); }
    else if (req.url === '/tokenizer.json') { res.writeHead(200); res.end('{"tok":1}'); }
    else { res.writeHead(404); res.end(); }
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const man = {name: 'bge-small-zh-v1.5', dim: 512, license: 'Apache-2.0', files: {
    'model.onnx': {sha256: crypto.createHash('sha256').update(body).digest('hex'), urls: {'hf-mirror': `http://127.0.0.1:${port}/onnx/model.onnx`}},
    'tokenizer.json': {sha256: crypto.createHash('sha256').update('{"tok":1}').digest('hex'), urls: {'hf-mirror': `http://127.0.0.1:${port}/tokenizer.json`}}}};
  fs.writeFileSync(mf, JSON.stringify(man));
  const oldHome = process.env.KB_EMBED_HOME, oldMan = process.env.KB_EMBED_MANIFEST;
  try {
    process.env.KB_EMBED_HOME = home; process.env.KB_EMBED_MANIFEST = mf;
    const Em = await import('../lib/kb-embed.mjs?kbembed=' + Math.random().toString(36).slice(2));
    const r = await Em.modelInstall({mirror: 'hf-mirror', withVenv: false, timeoutMs: 5000});
    assert.equal(r.ok, true); assert.equal(r.downloaded, 2); assert.equal(r.mirror, 'hf-mirror');
    assert.ok(fs.existsSync(path.join(home, 'models', 'bge-small-zh-v1.5', 'model.onnx')));
    const bad = JSON.parse(JSON.stringify(man)); bad.files['model.onnx'].sha256 = '1'.repeat(64);
    const mf2 = path.join(mk(), 'm2.json'); fs.writeFileSync(mf2, JSON.stringify(bad));
    process.env.KB_EMBED_MANIFEST = mf2;
    const r2 = await Em.modelInstall({mirror: 'hf-mirror', withVenv: false, timeoutMs: 5000, force: true});
    assert.equal(r2.ok, false); assert.equal(r2.reason, 'KB_EMBED_SHA_MISMATCH');
  } finally {
    srv.close();
    if (oldHome === undefined) delete process.env.KB_EMBED_HOME; else process.env.KB_EMBED_HOME = oldHome;
    if (oldMan === undefined) delete process.env.KB_EMBED_MANIFEST; else process.env.KB_EMBED_MANIFEST = oldMan;
  }
});

test('P2-5 compile.lock 损坏不死锁：坏 JSON → 当 stale 接管', () => {
  const st = mk();
  fs.writeFileSync(C.lockPath(st), '{bad json');
  const got = C.acquireCompileLock(st);
  assert.equal(got.ok, true); assert.equal(got.corrupt, true);
  C.releaseCompileLock(st, got.token);
});

test('P1-2/P2 「无模型」注入：runCompile(embedBatch:null) 与 CLI compile → KB_VECTOR_UNAVAILABLE 退出 0', () => {
  const v = vault(); const st = mk();
  K.indexVault({vault: v, stateDir: st});
  return (async () => {
    const r0 = await C.runCompile({stateDir: st, embedBatch: null});
    assert.equal(r0.ok, false); assert.equal(r0.reason, 'KB_VECTOR_UNAVAILABLE'); assert.ok(r0.pending >= 1);
    const emptyHome = path.join(mk(), 'noembed');
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'kb-engine.mjs'), 'compile', '--state', st],
      {encoding: 'utf8', cwd: ROOT, env: {...process.env, KB_EMBED_HOME: emptyHome}, timeout: 60000});
    assert.equal(r.status, 0, '退出 0');
    const j = JSON.parse(r.stdout);
    assert.equal(j.ok, false); assert.equal(j.reason, 'KB_VECTOR_UNAVAILABLE');
    assert.equal(K.statusIndex({stateDir: st}).vector.mode, 'fts');
  })();
});

test('P2-4/P2-10 private search 同形（searchIndex 增 mode 参数，经 assertPrivateVault）', () => {
  const v = vault(); const pv = mk();
  w(pv, '10_Wiki/p.md', '---\ntitle: 私密库\n---\n# 私密库\n\n私密库自有内容。\n');
  const state = {vaultPath: v, privateVaultPath: pv};
  const pst = mk();
  K.indexVault({vault: pv, stateDir: pst, state, mode: 'private'});
  const r = K.searchIndex({stateDir: pst, query: '私密库', mode: 'private', vault: pv, state});
  assert.ok(r.total >= 1);
  assert.throws(() => K.searchIndex({stateDir: pst, query: 'x', mode: 'private', vault: v, state}), (e) => !!e.code);
  const src = fs.readFileSync(path.join(ROOT, 'scripts', 'kb-engine.mjs'), 'utf8');
  assert.ok(!/private[\s\S]{0,2000}vector:\s*'off'/.test(src), 'private search 不再硬编码 vector:off');
});

test('P2-3 private serve 不注册 /inspirations（404 KB_UNSUPPORTED）', async () => {
  const v = vault(); const pv = mk();
  w(pv, '10_Wiki/p.md', '---\ntitle: 私密库\n---\n# 私密库\n\n私密内容。\n');
  const state = {vaultPath: v, privateVaultPath: pv};
  const pst = mk();
  K.indexVault({vault: pv, stateDir: pst, state, mode: 'private'});
  const {server, tokenFile} = createKbServer({stateDir: pst, vault: pv, state, host: '127.0.0.1', port: 0, mode: 'private'});
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  const port = server.address().port;
  const tok = fs.readFileSync(tokenFile, 'utf8').trim();
  try {
    const h = await fetch(`http://127.0.0.1:${port}/health`, {headers: {authorization: 'Bearer ' + tok}});
    assert.equal(h.status, 200);
    const r = await fetch(`http://127.0.0.1:${port}/inspirations`, {headers: {authorization: 'Bearer ' + tok}});
    assert.equal(r.status, 404);
    const j = await r.json(); assert.equal(j.error.code, 'KB_UNSUPPORTED');
  } finally { await new Promise((res) => server.close(res)); }
});

test('P2-7 ext install 镜像 URL 映射（github|cn）', () => {
  assert.equal(V.extAssetName('darwin-arm64'), 'sqlite-vec-0.1.9-loadable-macos-aarch64.tar.gz');
  assert.ok(V.extMirrorUrl('github').startsWith('https://github.com/asg017/sqlite-vec/releases/download/v0.1.9/'));
  assert.ok(V.extMirrorUrl('cn').includes('gh-proxy.com'));
  assert.equal(V.extMirrorUrl('nope'), null);
});
