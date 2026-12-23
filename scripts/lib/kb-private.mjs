// 2.14.0 · 私密库隔离（三层）：assertPrivateVault 精确 realpath + 独立 stateDir + 独立 token。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {isInside, KbPathError} from './kb-path.mjs';

export function privateStateDir(explicit = null) {
  return explicit || process.env.KB_PRIVATE_STATE || path.join(os.homedir(), '.dsbot-hive', 'kb-private');
}
export function privateTokenFile(explicitState = null, explicitToken = null) {
  if (explicitToken) return explicitToken;
  return path.join(privateStateDir(explicitState), 'token');
}

// 只接受 state.privateVaultPath 的**精确 realpath**（lstat 真实目录非链接）；且与 public vault 互不包含。
export function assertPrivateVault(vaultPath, state) {
  const pv = state && (state.privateVaultPath || state.private_vault_path);
  if (!pv || typeof pv !== 'string') throw new KbPathError('KB_PRIVATE_NOT_CONFIGURED', '未配置 privateVaultPath，拒绝');
  if (!vaultPath || !path.isAbsolute(vaultPath)) throw new KbPathError('KB_PRIVATE_VAULT_INVALID', 'privateVault 必须绝对路径');
  let st; try { st = fs.lstatSync(vaultPath); } catch { throw new KbPathError('KB_PRIVATE_VAULT_MISSING', 'privateVault 不存在：' + vaultPath); }
  if (st.isSymbolicLink() || !st.isDirectory()) throw new KbPathError('KB_PRIVATE_VAULT_INVALID', 'privateVault 必须是真实目录（非符号链接）');
  const real = fs.realpathSync(vaultPath);
  let privReal; try { privReal = fs.realpathSync(pv); } catch { throw new KbPathError('KB_PRIVATE_VAULT_MISSING', 'privateVaultPath 不存在'); }
  if (real !== privReal) throw new KbPathError('KB_PRIVATE_VAULT_MISMATCH', '只接受 state.privateVaultPath 的精确 realpath');
  const pub = state.vaultPath || state.vault_path;
  if (pub) { try { const pr = fs.realpathSync(pub); if (isInside(real, pr) || isInside(pr, real)) throw new KbPathError('KB_PRIVATE_VAULT_OVERLAP', '私密库与 public vault 互不包含'); } catch (e) { if (e instanceof KbPathError) throw e; } }
  return real;
}
