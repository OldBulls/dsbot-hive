import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { privateMode, ensurePrivateDir, ensureStateFilesStrict, hardenPrivate, privateStatus } from '../lib/private-fs.mjs';

const mk = () => fs.mkdtempSync(path.join(os.tmpdir(), 'private-fs-'));

test('privateMode 按平台返回 posix/acl', () => {
  assert.equal(privateMode(), process.platform === 'win32' ? 'acl' : 'posix');
});

test('POSIX 私有目录/文件校验与硬化', { skip: process.platform === 'win32' }, () => {
  const dir = mk();
  const file = path.join(dir, 'token');
  fs.writeFileSync(file, 'x', { mode: 0o644 });
  try { fs.chmodSync(file, 0o644); } catch {}
  const before = privateStatus([file]);
  assert.equal(before.mode, 'posix');
  assert.equal(before.ok, false);
  assert.equal(hardenPrivate(file), true);
  const after = privateStatus([file]);
  assert.equal(after.ok, true);
  assert.equal(after.files[0].path, file);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  const ensured = ensurePrivateDir(dir, ['token']);
  assert.equal(ensured.ok, true);
  assert.equal(ensured.mode, 'posix');
  assert.equal(ensureStateFilesStrict(dir).ok, null);
  assert.equal(ensureStateFilesStrict(dir).mode, 'n/a');
  assert.deepEqual(ensureStateFilesStrict(dir).files, []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('KB_PRIVATE_FS_PROBE=0：win32 读状态为 null、写严格证据失败', { skip: process.platform === 'win32' }, () => {
  const desc = Object.getOwnPropertyDescriptor(process, 'platform');
  const old = process.env.KB_PRIVATE_FS_PROBE;
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
  process.env.KB_PRIVATE_FS_PROBE = '0';
  try {
    const st = privateStatus(['/unused']);
    assert.equal(st.ok, null); assert.equal(st.mode, 'acl'); assert.equal(st.warning, 'KB_PERMS_UNVERIFIED');
    assert.equal(ensureStateFilesStrict('/unused').ok, false);
  } finally {
    if (old === undefined) delete process.env.KB_PRIVATE_FS_PROBE; else process.env.KB_PRIVATE_FS_PROBE = old;
    Object.defineProperty(process, 'platform', desc);
  }
});
