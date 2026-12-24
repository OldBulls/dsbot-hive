// 2.13.0 · kb-engine 核心测试（A1–A6、A10）：索引/增量/检索/降级/隐私/路径安全/消化卡。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {indexVault, searchIndex, statusIndex, verifyIndex, digestCandidates, writeProposals, getDoc, listInspirations} from '../lib/kb-index.mjs';
import {safeRelPath, safeSlug, assertVault} from '../lib/kb-path.mjs';
import {privateStatus} from '../lib/private-fs.mjs';

function mk() { return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kb-'))); }
function w(root, rel, text) { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), {recursive: true}); fs.writeFileSync(p, text); }

function makeVault() {
  const v = mk();
  w(v, '10_Wiki/concept-a.md', '---\ntitle: 知识库索引设计\ndoc_type: concept\nvalue_score: 4\ntopics: [知识库, 检索]\n---\n# 知识库索引设计\n\n本地知识库使用 SQLite FTS5 做全文检索。\n');
  w(v, '10_Wiki/private.md', '---\ntitle: 私密笔记\ndoc_type: concept\nsensitivity: private\n---\n# 私密\n\n秘密内容不应该被索引。\n');
  w(v, '20_Projects/proj.md', '---\ntitle: 项目文档\n---\n# 项目\n\n项目里提到知识库检索。\n');
  w(v, '30_Sources/source-a.md', '---\ntitle: 外部文章\ndoc_type: source\nvalue_score: 5\nsource_url: https://example.com/a\nexternal_id: ext-1\ncaptured_at: 2026-12-20\n---\n# 外部文章\n\n这是来源摘要。\n');
  w(v, '95_Deprecated/old.md', '---\ntitle: 旧\n---\n# 旧\n\n废弃。\n');
  w(v, '10_Wiki/_Proposed/prop.md', '---\ntitle: 提案\n---\n# 提案\n\n提案区。\n');
  w(v, '00_Inbox/inbox-a.md', '---\ntitle: 收件箱候选\ndoc_type: source\nstatus: raw\nvalue_score: 4\nsource_url: https://example.com/inbox\nexternal_id: ext-inbox\ncaptured_at: 2026-12-21\nsummary: 一句话摘要\ntopics: [知识库]\n---\n# 收件箱候选\n\n候选正文。\n');
  w(v, '00_Inbox/inbox-private.md', '---\ntitle: 私密候选\ndoc_type: source\nvalue_score: 5\nsensitivity: private\n---\n# 私密候选\n\n不该出现。\n');
  w(v, '00_Inbox/inbox-low.md', '---\ntitle: 低分\ndoc_type: source\nvalue_score: 1\n---\n# 低分\n\n低价值。\n');
  return v;
}

test('A1: index 只索引默认范围（排 private/排除区），权限 0600/0700', () => {
  const v = makeVault(); const st = mk();
  const r = indexVault({vault: v, stateDir: st});
  assert.equal(r.ok, true); assert.equal(r.fts5, true); assert.equal(r.mode, 'fts');
  if (process.platform === 'win32') assert.ok(r.strict && typeof r.strict.ok === 'boolean' && r.strict.mode === 'acl');
  else assert.deepEqual(r.strict, {ok: null, mode: 'n/a', files: []});
  const stt = statusIndex({stateDir: st, vault: v, perms: true});
  assert.equal(stt.index.files, 3, '应只有 concept-a/proj/source-a 三件');
  assert.equal(stt.permsOk, true, JSON.stringify(stt.permsFiles) + ' ' + JSON.stringify(stt.warnings));
  assert.equal(stt.permsMode, process.platform === 'win32' ? 'acl' : 'posix');
  const dstt = statusIndex({stateDir: st, vault: v});
  assert.equal(dstt.permsChecked, false); assert.equal(dstt.permsOk, null); assert.equal(dstt.permsMode, 'n/a');
  if (process.platform === 'win32') {
    const ps = privateStatus([path.join(st, 'index.sqlite'), st]);
    assert.equal(ps.ok, true, JSON.stringify(ps.files));
  } else {
    for (const f of ['index.sqlite', 'index.sqlite-wal', 'index.sqlite-shm']) {
      const p = path.join(st, f); if (fs.existsSync(p)) assert.equal(fs.statSync(p).mode & 0o777, 0o600, f);
    }
    assert.equal(fs.statSync(st).mode & 0o777, 0o700);
  }
  const s = searchIndex({stateDir: st, query: '私密'});
  assert.equal(s.hits.length, 0, 'private 文件不入索引');
  fs.rmSync(v, {recursive: true, force: true}); fs.rmSync(st, {recursive: true, force: true});
});

test('A2: 增量幂等（改 1 增 1 删 1），重跑 added=0 updated=0', () => {
  const v = makeVault(); const st = mk();
  indexVault({vault: v, stateDir: st});
  w(v, '10_Wiki/new.md', '---\ntitle: 新笔记\n---\n# 新\n\n新增内容。\n');
  fs.writeFileSync(path.join(v, '20_Projects/proj.md'), '---\ntitle: 项目文档\n---\n# 项目\n\n改过的项目知识库检索。\n');
  fs.rmSync(path.join(v, '30_Sources/source-a.md'));
  const r2 = indexVault({vault: v, stateDir: st});
  assert.equal(r2.added, 1); assert.equal(r2.updated, 1); assert.equal(r2.removed, 1);
  const r3 = indexVault({vault: v, stateDir: st});
  assert.equal(r3.added, 0); assert.equal(r3.updated, 0); assert.equal(r3.removed, 0);
  fs.rmSync(v, {recursive: true, force: true}); fs.rmSync(st, {recursive: true, force: true});
});

test('A3: FTS5 中文命中 / limit / <3 字 scan / heading 短词 / % 转义 / 特殊字符不抛', () => {
  const v = makeVault(); const st = mk();
  indexVault({vault: v, stateDir: st});
  const s = searchIndex({stateDir: st, query: '知识库索引', limit: 10});
  assert.ok(s.hits.length >= 1 && s.mode === 'fts');
  assert.ok(s.hits[0].snippet.includes('「') || s.hits[0].snippet.length > 0);
  const s2 = searchIndex({stateDir: st, query: '知识库', limit: 1});
  assert.equal(s2.hits.length, 1);
  const short = searchIndex({stateDir: st, query: '知识'});
  assert.equal(short.mode, 'scan'); assert.ok(short.hits.length >= 1);
  const pct = searchIndex({stateDir: st, query: '%'});
  assert.equal(pct.hits.length, 0, '% 必须转义，不应匹配全库');
  const odd = searchIndex({stateDir: st, query: '知识库 "quote" OR ('});
  assert.ok(odd.hits.length >= 0);
  fs.rmSync(v, {recursive: true, force: true}); fs.rmSync(st, {recursive: true, force: true});
});

test('A4: 强制 scan 降级（KB_ENGINE_FORCE_SCAN=1）仍可检索，status fts5=false', () => {
  const v = makeVault(); const st = mk();
  const old = process.env.KB_ENGINE_FORCE_SCAN; process.env.KB_ENGINE_FORCE_SCAN = '1';
  try {
    const r = indexVault({vault: v, stateDir: st});
    assert.equal(r.fts5, false); assert.equal(r.mode, 'scan');
    const s = searchIndex({stateDir: st, query: '知识库索引'});
    assert.equal(s.mode, 'scan'); assert.ok(s.hits.length >= 1);
    const stt = statusIndex({stateDir: st, vault: v});
    assert.equal(stt.fts5, false);
  } finally { if (old === undefined) delete process.env.KB_ENGINE_FORCE_SCAN; else process.env.KB_ENGINE_FORCE_SCAN = old; }
  fs.rmSync(v, {recursive: true, force: true}); fs.rmSync(st, {recursive: true, force: true});
});

test('A5: 路径安全 —— 私密库双向重叠拒、符号链接跳过、safeRelPath/slug', () => {
  const v = makeVault(); const st = mk();
  const priv = path.join(v, 'private-vault'); fs.mkdirSync(priv);
  assert.throws(() => assertVault(priv, {privateVaultPath: v}), /KB_VAULT_OVERLAPS_PRIVATE|重叠/);
  assert.throws(() => assertVault(v, {privateVaultPath: priv}), /KB_VAULT_OVERLAPS_PRIVATE|重叠/);
  fs.symlinkSync(path.join(v, '10_Wiki/concept-a.md'), path.join(v, '10_Wiki/link.md'));
  const r = indexVault({vault: v, stateDir: st});
  assert.ok(r.warnings.some((x) => x.reason === 'symlink'));
  assert.equal(statusIndex({stateDir: st, vault: v}).index.files, 3);
  assert.throws(() => safeRelPath('../etc/passwd'));
  assert.throws(() => safeRelPath('C:/Windows/x'));
  assert.throws(() => safeRelPath('a\\b'));
  assert.equal(safeRelPath('10_Wiki/a.md'), '10_Wiki/a.md');
  const slug = safeSlug('../../恶意/标题\\0');
  assert.match(slug, /^[\p{Script=Han}a-z0-9-]{1,60}$/u);
  assert.ok(!slug.includes('/') && !slug.includes('\\'));
  fs.rmSync(v, {recursive: true, force: true}); fs.rmSync(st, {recursive: true, force: true});
});

test('A6: digest-candidates 只读/排 private/排序；write-proposals 只写 _Proposed 且排他', () => {
  const v = makeVault(); const st = mk();
  const c = digestCandidates({vault: v, date: '2026-12-23', limit: 10});
  assert.equal(c.candidates.length, 1);
  assert.equal(c.candidates[0].path, '00_Inbox/inbox-a.md');
  assert.equal(c.candidates[0].value_score, 4);
  assert.ok(!JSON.stringify(c).includes('inbox-private'));
  assert.ok(!fs.existsSync(path.join(v, '10_Wiki/Digests')));
  const wr = writeProposals({vault: v, date: '2026-12-23', limit: 3});
  assert.equal(wr.written.length, 1);
  assert.ok(wr.written[0].startsWith('10_Wiki/_Proposed/digest-2026-12-23-'));
  const txt = fs.readFileSync(path.join(v, wr.written[0]), 'utf8');
  assert.ok(txt.includes('doc_type: digest'));
  assert.ok(!fs.existsSync(path.join(v, '10_Wiki/Digests')));
  const wr2 = writeProposals({vault: v, date: '2026-12-23', limit: 3});
  assert.equal(wr2.written.length, 0);
  assert.ok(wr2.skipped.length >= 1);
  fs.rmSync(v, {recursive: true, force: true}); fs.rmSync(st, {recursive: true, force: true});
});

test('A10: 中文文件名与反斜杠拒绝（跨平台路径基础）', () => {
  const v = mk();
  w(v, '10_Wiki/中文 文件.md', '---\ntitle: 中文\n---\n# 中文\n\n中文路径内容。\n');
  const st = mk();
  const r = indexVault({vault: v, stateDir: st});
  assert.equal(r.ok, true);
  const s = searchIndex({stateDir: st, query: '中文路径'});
  assert.ok(s.hits.some((h) => h.path.includes('中文')));
  assert.throws(() => safeRelPath('10_Wiki\\x.md'));
  assert.ok(verifyIndex(st).ok);
  fs.rmSync(v, {recursive: true, force: true}); fs.rmSync(st, {recursive: true, force: true});
});

test('A5 负例: 私密库双向隔离覆盖 listInspirations/getDoc（state 必须传入）', () => {
  const v = makeVault(); const st = mk();
  indexVault({vault: v, stateDir: st});
  const state = {privateVaultPath: v};
  assert.throws(() => listInspirations({vault: v, limit: 10, state}), /KB_VAULT_OVERLAPS_PRIVATE|重叠/);
  assert.throws(() => getDoc(st, '10_Wiki/concept-a.md', {vault: v, state}), /KB_VAULT_OVERLAPS_PRIVATE|重叠/);
  // 私密库在 vault 子目录 → 同样拒
  const sub = path.join(v, 'private-vault'); fs.mkdirSync(sub);
  assert.throws(() => listInspirations({vault: v, limit: 10, state: {privateVaultPath: sub}}), /KB_VAULT_OVERLAPS_PRIVATE|重叠/);
  fs.rmSync(v, {recursive: true, force: true}); fs.rmSync(st, {recursive: true, force: true});
});

test('A6 负例: 已有 Digest 同 source_url → digestCandidates 不列、writeProposals 不写', () => {
  const v = makeVault();
  w(v, '10_Wiki/Digests/digest-2026-12-01-外部文章.md', '---\ntitle: 已有消化卡\ndoc_type: digest\nsource_url: https://example.com/inbox\n---\n# 已有\n\n已消化。\n');
  const c = digestCandidates({vault: v, date: '2026-12-23', limit: 10});
  assert.equal(c.candidates.length, 0, '已有 Digest 同 source_url 不得再列为候选');
  assert.equal(c.deduped.length, 1);
  const wr = writeProposals({vault: v, date: '2026-12-23', limit: 3});
  assert.equal(wr.written.length, 0);
  assert.equal(wr.deduped, 1);
  const propDir = path.join(v, '10_Wiki/_Proposed');
  assert.ok(!fs.existsSync(propDir) || fs.readdirSync(propDir).filter((n) => n.startsWith('digest-')).length === 0);
  fs.rmSync(v, {recursive: true, force: true});
});

test('P2: listVaultFiles 只收 .md；scanWikiNotes 与 index 同边界（nlink/realpath）', () => {
  const v = makeVault(); const st = mk();
  w(v, '10_Wiki/pic.png', 'not markdown');
  w(v, '10_Wiki/data.json', '{"a":1}');
  w(v, '30_Sources/raw.txt', 'plain text');
  const r = indexVault({vault: v, stateDir: st});
  assert.equal(statusIndex({stateDir: st, vault: v}).index.files, 3, '只索引 .md');
  assert.ok(r.warnings.length >= 0);
  // 硬链接（nlink=2）放进 Digests：去重扫描必须跳过，不能把它当已有 Digest
  w(v, '10_Wiki/Digests/digest-old.md', '---\ntitle: 旧\ndoc_type: digest\nsource_url: https://example.com/inbox\n---\n# 旧\n');
  fs.linkSync(path.join(v, '10_Wiki/Digests/digest-old.md'), path.join(v, '10_Wiki/Digests/digest-hard.md'));
  const c = digestCandidates({vault: v, date: '2026-12-23', limit: 10});
  assert.equal(c.candidates.length, 1, 'nlink!==1 的硬链接不得进入去重集合');
  fs.rmSync(v, {recursive: true, force: true}); fs.rmSync(st, {recursive: true, force: true});
});

test('P2: 无索引 statusIndex/verifyIndex 为 false；fts5=1 但 chunks_fts 缺失 → 非 ok', async () => {
  const v = makeVault(); const st = mk();
  assert.equal(statusIndex({stateDir: st, vault: v}).ok, false, '无索引不得 ok:true');
  assert.equal(verifyIndex(st).ok, false);
  indexVault({vault: v, stateDir: st});
  assert.equal(statusIndex({stateDir: st, vault: v}).ok, true);
  assert.equal(verifyIndex(st).ok, true);
  const {DatabaseSync} = await import('node:sqlite');
  const db = new DatabaseSync(path.join(st, 'index.sqlite'));
  db.exec('DROP TABLE chunks_fts');
  db.close();
  assert.equal(verifyIndex(st).ok, false, 'fts5=1 但 chunks_fts 缺失必须 false');
  assert.equal(statusIndex({stateDir: st, vault: v}).ok, false);
  fs.rmSync(v, {recursive: true, force: true}); fs.rmSync(st, {recursive: true, force: true});
});
