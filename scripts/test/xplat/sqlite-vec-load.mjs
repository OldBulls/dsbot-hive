#!/usr/bin/env node
// W1844 · 跨平台 sqlite-vec 资产加载验证：用 assets/sqlite-vec/<platform>/ 的二进制 loadExtension 成功 + vec0 建表可查。
import {DatabaseSync} from 'node:sqlite';
import {platformKey, extFileName, resolveExtFile, loadVec} from '../../lib/kb-vector.mjs';

const pk = platformKey();
const out = {platform: pk, nodePlatform: process.platform, arch: process.arch, extFile: extFileName(), ok: false};
try {
  const r = resolveExtFile();
  out.asset = r ? {file: r.file, sha256: r.sha256, size: r.size, verified: r.verified} : null;
  if (!r) throw new Error('KB_VEC_EXT_UNAVAILABLE: 未找到 ' + pk + ' 的随包 sqlite-vec 资产');

  const db = new DatabaseSync(':memory:', {allowExtension: true});
  const lv = loadVec(db);
  out.loadVec = lv;
  if (!lv.ok) throw new Error('loadVec failed: ' + JSON.stringify(lv));

  out.vecVersion = db.prepare('SELECT vec_version() v').get().v;
  db.exec('CREATE VIRTUAL TABLE vec0_probe USING vec0(embedding float[4] distance_metric=cosine)');
  const mk = (a) => Buffer.from(new Float32Array(a).buffer);
  db.prepare('INSERT INTO vec0_probe(rowid, embedding) VALUES (?, ?)').run(BigInt(1), mk([1, 0, 0, 0]));
  db.prepare('INSERT INTO vec0_probe(rowid, embedding) VALUES (?, ?)').run(BigInt(2), mk([0, 1, 0, 0]));
  db.prepare('INSERT INTO vec0_probe(rowid, embedding) VALUES (?, ?)').run(BigInt(3), mk([0, 0, 1, 0]));
  const rows = db.prepare('SELECT rowid, distance FROM vec0_probe WHERE embedding MATCH ? AND k = 3').all(mk([1, 0, 0, 0]));
  out.rows = rows.map((x) => ({rowid: Number(x.rowid), distance: Number(x.distance)}));
  out.ok = rows.length === 3 && Number(rows[0].rowid) === 1 && Number(rows[0].distance) < 1e-6 && Number(rows[1].rowid) !== 1;
  db.close();
  console.log(JSON.stringify(out));
  process.exit(out.ok ? 0 : 1);
} catch (e) {
  out.error = String((e && e.message) || e).slice(0, 300);
  console.log(JSON.stringify(out));
  process.exit(1);
}
