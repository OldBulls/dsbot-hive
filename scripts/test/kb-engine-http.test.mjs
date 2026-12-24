// 2.13.0 · kb-engine HTTP 测试（A7/A8）：回环只读 /health /search /docs/:id /inspirations + HttpKbAdapter 对测。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {indexVault, statusIndex} from '../lib/kb-index.mjs';
import {startKbServer, createKbServer} from '../lib/kb-http.mjs';
import {HttpKbAdapter} from '../../templates/workbench-shell/src/adapters/kb/http.mjs';
import {privateStatus} from '../lib/private-fs.mjs';
import {runCompile} from '../kb-compile.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
function mk() { return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kbh-'))); }
function w(root, rel, text) { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), {recursive: true}); fs.writeFileSync(p, text); }

function setup() {
  const v = mk(); const st = mk();
  w(v, '10_Wiki/a.md', '---\ntitle: 知识库检索设计\ndoc_type: concept\nvalue_score: 4\n---\n# 知识库检索设计\n\n本地 SQLite FTS5 全文检索。\n');
  w(v, '00_Inbox/i.md', '---\ntitle: 灵感\nvalue_score: 5\nsource_url: https://example.com/i\n---\n# 灵感\n\n候选。\n');
  indexVault({vault: v, stateDir: st});
  return {v, st};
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

test('A7/A8: HttpKbAdapter health/search/getDoc/inspirations 全通；ETag 与 content_sha256 一致', async () => {
  const {v, st} = setup();
  const srv = await startKbServer({stateDir: st, vault: v, port: 0, host: '127.0.0.1'});
  try {
    const ps = privateStatus([srv.tokenFile]);
    assert.equal(ps.ok, true);
    if (process.platform !== 'win32') assert.equal(fs.statSync(srv.tokenFile).mode & 0o777, 0o600);
    const cfg = {adapters: {kb: {http: {baseUrl: `http://127.0.0.1:${srv.port}`, tokenFile: srv.tokenFile, timeoutMs: 5000}}}};
    const ad = new HttpKbAdapter(cfg);
    const h = await ad.health({force: true});
    assert.equal(h.state, 'ok');
    const s = await ad.search({q: '知识库检索', limit: 5});
    assert.equal(s.status, 200);
    assert.ok(Array.isArray(s.data.items) && s.data.items.length >= 1);
    assert.match(s.data.items[0].doc_id, /^obs_[0-9a-f]{16}$/);
    const d = await ad.getDoc(s.data.items[0].doc_id);
    assert.equal(d.status, 200);
    assert.equal(d.data.content_sha256, s.data.items[0].sha256);
    assert.ok(d.data.body_markdown.includes('SQLite FTS5'));
    assert.ok(d.data.frontmatter && typeof d.data.frontmatter === 'object');
    assert.equal(d.data.doc_id, s.data.items[0].doc_id);
    assert.ok(d.data.rel_path);
    assert.equal(d.headers.etag, '"' + d.data.content_sha256 + '"');
    const insp = await ad.inspirations({limit: 10});
    assert.equal(insp.status, 200);
    assert.ok(Array.isArray(insp.data.items) && insp.data.items.length >= 1);
    assert.equal(insp.data.next_cursor, null);
    assert.equal(insp.data.items[0].title, '灵感');
  } finally { srv.server.close(); fs.rmSync(v, {recursive: true, force: true}); fs.rmSync(st, {recursive: true, force: true}); }
});

test('A7: 401 无 token / 错 token；未知 404 KB_UNSUPPORTED；穿越拒绝；非回环拒绝', async () => {
  const {v, st} = setup();
  const srv = await startKbServer({stateDir: st, vault: v, port: 0, host: '127.0.0.1'});
  const base = `http://127.0.0.1:${srv.port}`;
  const token = fs.readFileSync(srv.tokenFile, 'utf8').trim();
  try {
    let r = await fetch(base + '/health');
    assert.equal(r.status, 401);
    r = await fetch(base + '/health', {headers: {Authorization: 'Bearer wrong'}});
    assert.equal(r.status, 401);
    r = await fetch(base + '/health', {headers: {Authorization: 'Bearer ' + token}});
    assert.equal(r.status, 200);
    r = await fetch(base + '/nope', {headers: {Authorization: 'Bearer ' + token}});
    assert.equal(r.status, 404);
    const j = await r.json();
    assert.equal(j.error.code, 'KB_UNSUPPORTED');
    r = await fetch(base + '/docs/' + encodeURIComponent('../etc/passwd'), {headers: {Authorization: 'Bearer ' + token}});
    assert.ok([400, 404].includes(r.status));
    assert.throws(() => createKbServer({stateDir: st, vault: v, host: '0.0.0.0'}), /KB_HTTP_BAD_HOST/);
  } finally { srv.server.close(); fs.rmSync(v, {recursive: true, force: true}); fs.rmSync(st, {recursive: true, force: true}); }
});

test('A7 负例: state 的 privateVaultPath 与 vault 重叠 → createKbServer 直接拒（不开服务）', () => {
  const {v, st} = setup();
  try {
    assert.throws(() => createKbServer({stateDir: st, vault: v, state: {privateVaultPath: v}, host: '127.0.0.1'}), /KB_VAULT_OVERLAPS_PRIVATE|重叠/);
  } finally { fs.rmSync(v, {recursive: true, force: true}); fs.rmSync(st, {recursive: true, force: true}); }
});

test('A7 负例: CLI serve --vault <私密库> 被拒（KB_VAULT_OVERLAPS_PRIVATE），不建 token', () => {
  const {v, st} = setup();
  const home = mk();
  fs.mkdirSync(path.join(home, '.dsbot-hive'), {recursive: true});
  fs.writeFileSync(path.join(home, '.dsbot-hive', 'state.json'), JSON.stringify({vaultPath: v, privateVaultPath: v}));
  const root = path.resolve(HERE, '../..');
  const r = spawnSync(process.execPath, ['scripts/kb-engine.mjs', 'serve', '--vault', v, '--state', st, '--port', '0'], {cwd: root, env: {...process.env, HOME: home, USERPROFILE: home}, encoding: 'utf8', timeout: 20000});
  try {
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout + r.stderr, /KB_VAULT_OVERLAPS_PRIVATE/);
    assert.ok(!fs.existsSync(path.join(st, 'token')), '被拒时不得创建 token');
  } finally { fs.rmSync(v, {recursive: true, force: true}); fs.rmSync(st, {recursive: true, force: true}); fs.rmSync(home, {recursive: true, force: true}); }
});

test('A7: 无索引 → /health degraded；建索引后 ok', async () => {
  const v = mk(); const st = mk();
  w(v, '10_Wiki/a.md', '---\ntitle: 知识库检索设计\n---\n# 设计\n\n正文内容。\n');
  const srv = await startKbServer({stateDir: st, vault: v, port: 0, host: '127.0.0.1'});
  const token = fs.readFileSync(srv.tokenFile, 'utf8').trim();
  const base = `http://127.0.0.1:${srv.port}`;
  try {
    let r = await fetch(base + '/health', {headers: {Authorization: 'Bearer ' + token}});
    let j = await r.json();
    assert.equal(r.status, 200); assert.equal(j.status, 'degraded');
    indexVault({vault: v, stateDir: st});
    r = await fetch(base + '/health', {headers: {Authorization: 'Bearer ' + token}});
    j = await r.json();
    assert.equal(j.status, 'ok');
  } finally { srv.server.close(); fs.rmSync(v, {recursive: true, force: true}); fs.rmSync(st, {recursive: true, force: true}); }
});

test('D-P2: HTTP /search 可注入假 embedder；512d 得 hybrid，返回 null 回 fts', async () => {
  const {v, st} = setup();
  assert.equal((await runCompile({stateDir: st, embedBatch: async (texts) => texts.map((t) => fakeVec(t))})).ok, true);
  assert.equal(statusIndex({stateDir: st}).vector.mode, 'hybrid');
  const srv = await startKbServer({stateDir: st, vault: v, port: 0, host: '127.0.0.1',
    embedder: {query: async () => fakeVec('知识库检索')}});
  const token = fs.readFileSync(srv.tokenFile, 'utf8').trim();
  try {
    let r = await fetch(`http://127.0.0.1:${srv.port}/search`, {method: 'POST',
      headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'}, body: JSON.stringify({query: '知识库检索', limit: 5})});
    let j = await r.json();
    assert.equal(r.status, 200); assert.equal(j.mode, 'hybrid'); assert.ok(j.items.length >= 1);
    assert.ok(j.items.every((x) => 'fts_rank' in x && 'vec_rank' in x && 'hybrid_score' in x));
  } finally { srv.server.close(); }
  const srv2 = await startKbServer({stateDir: st, vault: v, port: 0, host: '127.0.0.1', embedder: {query: async () => null}});
  const token2 = fs.readFileSync(srv2.tokenFile, 'utf8').trim();
  try {
    const r = await fetch(`http://127.0.0.1:${srv2.port}/search`, {method: 'POST',
      headers: {Authorization: 'Bearer ' + token2, 'Content-Type': 'application/json'}, body: JSON.stringify({query: '知识库检索', limit: 5})});
    const j = await r.json();
    assert.equal(r.status, 200); assert.equal(j.mode, 'fts'); assert.ok(j.items.length >= 1);
  } finally {
    srv2.server.close();
    fs.rmSync(v, {recursive: true, force: true}); fs.rmSync(st, {recursive: true, force: true});
  }
});
