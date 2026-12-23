// 2.13.0 · 知识库路径与符号链接安全（全局不变量 8 条，所有接触 vault 的入口共用）。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export class KbPathError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

export function isInside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel));
}

// §4.1 第 1–2 条：vault 根必须是绝对路径、真实目录非链接；与私密库双向隔离。
export function assertVault(vaultPath, state = null) {
  if (!vaultPath || !path.isAbsolute(vaultPath)) throw new KbPathError('KB_VAULT_INVALID', 'vault 必须是绝对路径');
  let st;
  try { st = fs.lstatSync(vaultPath); } catch { throw new KbPathError('KB_VAULT_MISSING', 'vault 不存在：' + vaultPath); }
  if (st.isSymbolicLink() || !st.isDirectory()) throw new KbPathError('KB_VAULT_INVALID', 'vault 必须是真实目录（非符号链接）');
  const vaultReal = fs.realpathSync(vaultPath);
  const pv = state && (state.privateVaultPath || state.private_vault_path);
  if (pv && typeof pv === 'string') {
    try {
      const pst = fs.lstatSync(pv);
      if (pst.isDirectory() || pst.isSymbolicLink()) {
        const privateReal = fs.realpathSync(pv);
        if (isInside(vaultReal, privateReal) || isInside(privateReal, vaultReal)) {
          throw new KbPathError('KB_VAULT_OVERLAPS_PRIVATE', 'vault 与私密库重叠（双向拒绝）');
        }
      }
    } catch (e) {
      if (e instanceof KbPathError) throw e;
    }
  }
  return vaultReal;
}

// §4.1 第 5 条：相对路径规范（posix、无 ..、无绝对、无盘符、无 \0）
export function safeRelPath(rel) {
  if (typeof rel !== 'string' || !rel) throw new KbPathError('KB_BAD_PATH', '空路径');
  if (rel.includes('\0')) throw new KbPathError('KB_BAD_PATH', '含 NUL');
  if (rel.includes('\\')) throw new KbPathError('KB_BAD_PATH', '含反斜杠');
  if (rel.startsWith('/') || /^[A-Za-z]:/.test(rel)) throw new KbPathError('KB_BAD_PATH', '绝对路径或盘符');
  const parts = rel.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..')) throw new KbPathError('KB_BAD_PATH', '含非法段');
  return parts.join('/');
}

// §4.1 第 7 条：slug 消毒
export function safeSlug(title, fallbackSeed = '') {
  let s = String(title || '').normalize('NFKC').toLowerCase()
    .replace(/[^\p{Script=Han}a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  if (!s) s = crypto.createHash('sha256').update(String(fallbackSeed || '')).digest('hex').slice(0, 12);
  s = s.slice(0, 60);
  if (!/^[\p{Script=Han}a-z0-9-]{1,60}$/u.test(s)) s = crypto.createHash('sha256').update(String(fallbackSeed || title || '')).digest('hex').slice(0, 12);
  return s;
}

// §4.1 第 7 条：在 dir 内排他新建（wx + O_NOFOLLOW）。成功返回 true，已存在返回 false。
export function openExclusiveNoFollow(dirReal, name, data) {
  if (typeof name !== 'string' || !name || name.includes('/') || name.includes('\\') || name.includes('\0') || name === '.' || name === '..') {
    throw new KbPathError('KB_BAD_NAME', '文件名非法');
  }
  const target = path.resolve(dirReal, name);
  if (!isInside(target, dirReal) || target === dirReal) throw new KbPathError('KB_BAD_PATH', '目标越出目录');
  const st = fs.lstatSync(dirReal);
  if (st.isSymbolicLink() || !st.isDirectory()) throw new KbPathError('KB_BAD_PATH', '目标目录必须是真实目录');
  const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW || 0);
  let fd;
  try { fd = fs.openSync(target, flags, 0o600); } catch (e) {
    if (e.code === 'EEXIST') return false;
    throw e;
  }
  try { fs.writeFileSync(fd, data); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  return true;
}

const INCLUDE_PREFIXES = ['10_Wiki/', '20_Projects/', '30_Sources/'];
const EXCLUDE_PREFIXES = ['.obsidian/', '.git/', 'assets/', '95_Deprecated/', '90_System/'];

export function defaultIndexable(rel, includeInbox, {allowProposed = false} = {}) {
  // _Proposed 默认排除（不入索引）；digest 去重扫描用 allowProposed 显式放开。
  if (rel.startsWith('10_Wiki/_Proposed/')) return !!allowProposed;
  if (EXCLUDE_PREFIXES.some((p) => rel === p.slice(0, -1) || rel.startsWith(p))) return false;
  if (rel.startsWith('00_Inbox/')) return !!includeInbox;
  return INCLUDE_PREFIXES.some((p) => rel.startsWith(p));
}

// §4.1 第 3–4 条：遍历不跟符号链接；只收 isFile() && nlink===1；realpath 必须在 vault 内；只收 Markdown。
export function listVaultFiles(vaultReal, {includeInbox = false, filter = null, allowProposed = false} = {}) {
  const files = [];
  const warnings = [];
  const stack = [''];
  while (stack.length) {
    const rel = stack.pop();
    const dir = rel ? path.join(vaultReal, rel) : vaultReal;
    let ents;
    try { ents = fs.readdirSync(dir, {withFileTypes: true}); } catch { continue; }
    for (const ent of ents) {
      const childRel = rel ? rel + '/' + ent.name : ent.name;
      const full = path.join(vaultReal, childRel);
      let st;
      try { st = fs.lstatSync(full); } catch { warnings.push({path: childRel, reason: 'lstat'}); continue; }
      if (st.isSymbolicLink()) { warnings.push({path: childRel, reason: 'symlink'}); continue; }
      if (st.isDirectory()) {
        if (ent.name === '.git' || ent.name === '.obsidian' || ent.name === 'node_modules') continue;
        stack.push(childRel);
        continue;
      }
      if (!st.isFile() || st.nlink !== 1) { warnings.push({path: childRel, reason: 'not-regular'}); continue; }
      if (!/\.md$/i.test(ent.name)) continue; // vault 是 Markdown：图片/JSON/二进制等一律不收
      if (!defaultIndexable(childRel, includeInbox, {allowProposed})) continue;
      if (filter && !filter(childRel)) continue;
      let real;
      try { real = fs.realpathSync(full); } catch { warnings.push({path: childRel, reason: 'realpath'}); continue; }
      if (!isInside(real, vaultReal)) { warnings.push({path: childRel, reason: 'realpath-outside'}); continue; }
      files.push(childRel);
    }
  }
  files.sort();
  return {files, warnings};
}

export function obsDocId(rel) {
  return 'obs_' + crypto.createHash('sha256').update(rel).digest('hex').slice(0, 16);
}
