import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runPythonJson } from './pyexec.mjs';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WIN_NATIVE = path.resolve(HERE, '..', 'win_native.py');
const isWin = () => process.platform === 'win32';
const probeDisabled = () => process.env.KB_PRIVATE_FS_PROBE === '0';
export function privateMode() { return isWin() ? 'acl' : 'posix'; }

export function ensurePrivateDir(dir, files = [], { strictFiles = false } = {}) {
  if (!isWin()) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    try { fs.chmodSync(dir, 0o700); } catch {}
    for (const f of files) { const p = path.isAbsolute(f) ? f : path.join(dir, f); try { if (fs.existsSync(p)) fs.chmodSync(p, 0o600); } catch {} }
    return { ok: true, mode: 'posix', files: [] };
  }
  if (probeDisabled()) return { ok: false, mode: 'acl', files: [], reason: 'KB_PERMS_UNVERIFIED' };
  // 与 R9 §4.1 的 CLI 口径一致：先列全名，最后 --strict-files；绝不传 -wal/-shm 裸后缀。
  const args = ['--ensure-private-dir', dir, ...files, ...(strictFiles ? ['--strict-files'] : [])];
  const r = runPythonJson([WIN_NATIVE, ...args], { timeout: 5000 });
  const out = r.data && typeof r.data === 'object' ? r.data : { ok: false, reason: r.reason };
  if (!out || typeof out !== 'object') return { ok: false, mode: 'acl', files: [], reason: 'PRIVATE_FS_BAD_JSON' };
  return { ok: out.ok === true, mode: 'acl', files: Array.isArray(out.paths) ? out.paths : [], reason: out.reason || r.reason || null };
}

export function ensureStateFilesStrict(dir, { base = 'index.sqlite', extra = [] } = {}) {
  if (!isWin()) return { ok: null, mode: 'n/a', files: [] };
  if (probeDisabled()) return { ok: false, mode: 'acl', files: [], reason: 'KB_PERMS_UNVERIFIED' };
  const names = [base, base + '-wal', base + '-shm', ...extra.map((p) => path.isAbsolute(p) ? p : path.join(dir, p))];
  const r = ensurePrivateDir(dir, names, { strictFiles: true });
  const files = (r.files || []).filter((x) => names.includes(x.name) || names.includes(x.path));
  return { ok: r.ok === true, mode: 'acl', files, reason: r.reason || null };
}

export function hardenPrivate(p) {
  if (!isWin()) { try { fs.chmodSync(p, fs.statSync(p).isDirectory() ? 0o700 : 0o600); } catch {} return true; }
  if (probeDisabled()) return false;
  const r = runPythonJson([WIN_NATIVE, '--harden-private', p], { timeout: 5000 });
  return r.ok === true;
}

export function privateStatus(paths) {
  if (!isWin()) {
    const files = paths.map((p) => {
      try { const st = fs.statSync(p); const want = st.isDirectory() ? 0o700 : 0o600; const mode = st.mode & 0o777;
        return { path: p, ok: mode === want, detail: mode.toString(8), aclFingerprint: '' }; }
      catch (e) { return { path: p, ok: false, detail: 'missing', aclFingerprint: '' }; }
    });
    return { ok: files.every((x) => x.ok), mode: 'posix', files };
  }
  if (probeDisabled()) return { ok: null, mode: 'acl', files: [], warning: 'KB_PERMS_UNVERIFIED' };
  // 同步 spawnSync：不存在同进程并发探测，每次真测（无 TTL 缓存）。
  const r = runPythonJson([WIN_NATIVE, '--check-private', ...paths], { timeout: 5000 });
  if (!r.data || typeof r.data !== 'object') return { ok: null, mode: 'acl', files: [], warning: 'KB_PERMS_UNVERIFIED', detail: r.reason };
  const d = r.data;
  const fsx = Array.isArray(d.files) ? d.files : (Array.isArray(d.paths) ? d.paths : []);
  const ok = d.ok === true ? true : (d.ok === false ? false : null);
  return { ok, mode: 'acl',
    files: fsx.map((x) => ({ path: x.path, ok: x.ok === true, detail: x.reason || '', aclFingerprint: x.aclFingerprint || '' })),
    warning: ok === null ? 'KB_PERMS_UNVERIFIED' : undefined };
}
