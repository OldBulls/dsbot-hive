/**
 * 2.15.0 自研递归复制原语（R9 §5）：复制计划 + 后置校验，代替 fs.cpSync。
 * 只用 node:fs；无第三方依赖。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const slash = (p) => p.split(path.sep).join('/');
const ex = (rel, exclude) => exclude.some((e) => rel === e || rel.startsWith(e.replace(/\/+$/, '') + '/'));

function entryLine(e) { return `${e.rel}\0${e.type}\0${e.size}\n`; }
export function treeDigest(entries) {
  return sha(entries.slice().sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0)).map(entryLine).join(''));
}

function fail(code, msg, details) {
  const e = new Error(msg); e.code = code; if (details) e.details = details;
  return e;
}

export function scanTree(dir, { exclude = [] } = {}) {
  const entries = []; let bytes = 0;
  const rec = (d, rel) => {
    for (const name of fs.readdirSync(d).sort()) {
      const rr = rel ? rel + '/' + name : name;
      if (ex(rr, exclude)) continue;
      const st = fs.lstatSync(path.join(d, name));
      if (st.isSymbolicLink()) {
        const t = fs.readlinkSync(path.join(d, name));
        entries.push({ rel: rr, type: 'link', size: Buffer.byteLength(t) });
      } else if (st.isDirectory()) {
        entries.push({ rel: rr, type: 'dir', size: 0 });
        rec(path.join(d, name), rr);
      } else if (st.isFile()) {
        entries.push({ rel: rr, type: 'file', size: st.size });
        bytes += st.size;
      }
    }
  };
  rec(dir, '');
  return { digest: treeDigest(entries), files: entries.filter((e) => e.type === 'file').length,
    dirs: entries.filter((e) => e.type === 'dir').length, links: entries.filter((e) => e.type === 'link').length,
    bytes, entries };
}

export function copyTree(src, dest, { links = 'verbatim', verify = 'size-tree', exclude = [], onWarn = null } = {}) {
  const plan = [], warnings = [], dereferenced = [];
  let files = 0, dirs = 0, bytes = 0, linkCount = 0;
  const warn = (w) => { warnings.push(w); if (typeof onWarn === 'function') try { onWarn(w); } catch {} };
  const preExists = fs.existsSync(dest);
  const destWasEmpty = !preExists || fs.readdirSync(dest).length === 0;

  const applyMode = (s, d) => { try { fs.chmodSync(d, fs.statSync(s).mode & 0o777); } catch {} };

  const deref = (s, d, rel, ancestors) => {
    const real = fs.realpathSync(s);
    if (ancestors.has(real)) { warn('COPY_LINK_CYCLE:' + rel); return false; }
    const st = fs.statSync(real);
    if (st.isDirectory()) {
      fs.mkdirSync(d, { recursive: true });
      plan.push({ rel, type: 'dir', size: 0 }); dirs++;
      const next = new Set(ancestors); next.add(real);
      for (const name of fs.readdirSync(real).sort()) {
        const rr = rel + '/' + name; if (ex(rr, exclude)) continue;
        copyRec(path.join(real, name), path.join(d, name), rr, true, next);
      }
      return true;
    }
    if (st.isFile()) {
      fs.mkdirSync(path.dirname(d), { recursive: true });
      fs.copyFileSync(real, d); applyMode(real, d);
      plan.push({ rel, type: 'file', size: st.size }); files++; bytes += st.size; return true;
    }
    warn('COPY_UNSUPPORTED:' + rel); return false;
  };

  const copyRec = (s, d, rel, viaDeref = false, ancestors = new Set()) => {
    const st = fs.lstatSync(s);
    if (st.isSymbolicLink() && !viaDeref) {
      if (links === 'error') throw fail('COPY_LINK_REJECTED', '拒绝链接: ' + rel, [rel]);
      if (links === 'verbatim') {
        try {
          const raw = fs.readlinkSync(s);
          fs.mkdirSync(path.dirname(d), { recursive: true });
          try { fs.unlinkSync(d); } catch {}
          fs.symlinkSync(raw, d, process.platform === 'win32' ? (fs.statSync(s).isDirectory() ? 'junction' : 'file') : undefined);
          plan.push({ rel, type: 'link', size: Buffer.byteLength(raw) }); linkCount++;
          return;
        } catch (e) {
          if (e && (e.code === 'EPERM' || e.code === 'EACCES')) {
            dereferenced.push(rel); warn('COPY_LINK_DEREFERENCED:' + rel);
            deref(s, d, rel, ancestors); return;
          }
          throw e;
        }
      }
      dereferenced.push(rel); warn('COPY_LINK_DEREFERENCED:' + rel);
      deref(s, d, rel, ancestors); return;
    }
    if (st.isDirectory()) {
      fs.mkdirSync(d, { recursive: true });
      plan.push({ rel, type: 'dir', size: 0 }); dirs++;
      for (const name of fs.readdirSync(s).sort()) {
        const rr = rel + '/' + name; if (ex(rr, exclude)) continue;
        copyRec(path.join(s, name), path.join(d, name), rr, viaDeref);
      }
      try { fs.chmodSync(d, st.mode & 0o777); } catch {}
      return;
    }
    if (st.isFile()) {
      fs.mkdirSync(path.dirname(d), { recursive: true });
      fs.copyFileSync(s, d); applyMode(s, d);
      plan.push({ rel, type: 'file', size: st.size }); files++; bytes += st.size; return;
    }
    warn('COPY_UNSUPPORTED:' + rel);
  };

  // 预扫 src，得到 plan 与目录/文件. 复制与计划同一次遍历（exclude 不入计划）。
  for (const name of fs.readdirSync(src).sort()) {
    const rr = name; if (ex(rr, exclude)) continue;
    copyRec(path.join(src, name), path.join(dest, name), rr);
  }

  const planDigest = treeDigest(plan);
  let destDigest = planDigest, verified = 'subset', diff = [];
  if (verify !== 'none') {
    const destEntries = [];
    const rec = (d, rel) => {
      for (const name of fs.readdirSync(d).sort()) {
        const rr = rel ? rel + '/' + name : name; const p = path.join(d, name);
        const st = fs.lstatSync(p);
        if (st.isSymbolicLink()) destEntries.push({ rel: rr, type: 'link', size: Buffer.byteLength(fs.readlinkSync(p)) });
        else if (st.isDirectory()) { destEntries.push({ rel: rr, type: 'dir', size: 0 }); rec(p, rr); }
        else if (st.isFile()) destEntries.push({ rel: rr, type: 'file', size: st.size });
      }
    };
    rec(dest, '');
    const map = new Map(destEntries.map((e) => [e.rel, e]));
    for (const e of plan) {
      const a = map.get(e.rel);
      if (!a || a.type !== e.type || (e.type !== 'dir' && a.size !== e.size)) diff.push({ rel: e.rel, expected: e, actual: a || null });
    }
    if (diff.length) throw fail('COPY_INCOMPLETE', '复制未完整: ' + diff.slice(0, 5).map((d) => d.rel).join(', '), diff.slice(0, 5));
    if (verify === 'content') {
      for (const e of plan) {
        if (e.type === 'file') {
          const h1 = sha(fs.readFileSync(path.join(src, e.rel))), h2 = sha(fs.readFileSync(path.join(dest, e.rel)));
          if (h1 !== h2) throw fail('COPY_INCOMPLETE', '内容不一致: ' + e.rel, [{ rel: e.rel }]);
        } else if (e.type === 'link') {
          if (fs.readlinkSync(path.join(src, e.rel)) !== fs.readlinkSync(path.join(dest, e.rel)))
            throw fail('COPY_INCOMPLETE', '链接不一致: ' + e.rel, [{ rel: e.rel }]);
        }
      }
    }
    destDigest = treeDigest(destEntries.filter((e) => !ex(e.rel, exclude)));
    if (destWasEmpty) {
      if (destDigest !== planDigest) throw fail('COPY_INCOMPLETE', '目标摘要与计划不一致', [{ expected: planDigest, actual: destDigest }]);
      verified = 'exact';
    }
  } else { destDigest = ''; verified = 'subset'; }

  return { ok: true, files, dirs, bytes, links: linkCount, dereferenced: dereferenced.length,
    planDigest, destDigest, verified, warnings, dereferencedList: dereferenced };
}

export const BACKUP_MANIFEST = '.hive-backup-tree.json';

export function writeBackupManifest(dest, info, createdAt = new Date().toISOString()) {
  const man = { schema: 1, createdAt, planDigest: info.planDigest, files: info.files, dirs: info.dirs,
    bytes: info.bytes, links: info.links, dereferenced: info.dereferenced || 0 };
  fs.writeFileSync(path.join(dest, BACKUP_MANIFEST), JSON.stringify(man));
  return man;
}

export function verifyBackup(backupDir) {
  const mf = path.join(backupDir, BACKUP_MANIFEST);
  if (!fs.existsSync(mf)) throw fail('BACKUP_TREE_MISSING', '备份缺少 .hive-backup-tree.json（旧备份不宣称完整）');
  const man = JSON.parse(fs.readFileSync(mf, 'utf8'));
  const s = scanTree(backupDir, { exclude: [BACKUP_MANIFEST] });
  if (s.digest !== man.planDigest || s.files !== man.files || s.bytes !== man.bytes) {
    throw fail('BACKUP_INTEGRITY', '备份完整性校验失败', { expected: man.planDigest, actual: s.digest });
  }
  return { ok: true, manifest: man, scan: s };
}
