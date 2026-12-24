import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {copyTree, scanTree, verifyBackup, writeBackupManifest} from '../lib/copy-tree.mjs';
const mk = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ct-'));
test('copyTree 新目录 exact + digest', () => {
  const r=mk(); const s=path.join(r,'s'), d=path.join(r,'d');
  fs.mkdirSync(path.join(s,'sub'),{recursive:true});
  fs.writeFileSync(path.join(s,'a.txt'),'hello'); fs.writeFileSync(path.join(s,'sub','b.txt'),'world');
  const out=copyTree(s,d);
  assert.equal(out.ok,true); assert.equal(out.verified,'exact'); assert.equal(out.files,2); assert.equal(out.planDigest,out.destDigest);
  assert.equal(scanTree(d).digest,out.planDigest);
  fs.rmSync(r,{recursive:true,force:true});
});
test('copyTree exclude 不入 plan；并入保留额外文件', () => {
  const r=mk(); const s=path.join(r,'s'), d=path.join(r,'d');
  fs.mkdirSync(s); fs.writeFileSync(path.join(s,'a.txt'),'1'); fs.writeFileSync(path.join(s,'skip.txt'),'2');
  fs.mkdirSync(d); fs.writeFileSync(path.join(d,'extra.txt'),'x');
  const out=copyTree(s,d,{exclude:['skip.txt'],verify:'content'});
  assert.equal(out.files,1); assert.equal(out.verified,'subset'); assert.ok(fs.existsSync(path.join(d,'extra.txt')));
  assert.ok(!fs.existsSync(path.join(d,'skip.txt')));
  fs.rmSync(r,{recursive:true,force:true});
});
test('verifyBackup 排除清单自身、缺清单 BACKUP_TREE_MISSING', () => {
  const r=mk(); const s=path.join(r,'s'), d=path.join(r,'d');
  fs.mkdirSync(s); fs.writeFileSync(path.join(s,'a.txt'),'1');
  const out=copyTree(s,d); writeBackupManifest(d,out);
  assert.equal(verifyBackup(d).ok,true);
  writeBackupManifest(d,out); assert.equal(verifyBackup(d).ok,true);
  fs.rmSync(path.join(d,'.hive-backup-tree.json'));
  assert.throws(()=>verifyBackup(d), /BACKUP_TREE_MISSING|旧备份/);
  fs.rmSync(r,{recursive:true,force:true});
});

test('静态守卫：产品 scripts 不含 cpSync/fs.cp 复制调用', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const hits = [];
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, {withFileTypes: true})) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) { if (ent.name !== 'test') walk(p); continue; }
      if (!ent.name.endsWith('.mjs') || p.endsWith(path.join('lib', 'copy-tree.mjs'))) continue;
      const src = fs.readFileSync(p, 'utf8');
      if (/\bcpSync\s*\(|\bfs\.cp\s*\(/.test(src)) hits.push(path.relative(root, p));
    }
  };
  walk(path.join(root, 'scripts'));
  assert.deepEqual(hits, []);
});
