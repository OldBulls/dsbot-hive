#!/usr/bin/env node
/**
 * dsbot-hive 2.0 全 CLI 通用密钥文件工具（scripts/secret.mjs）
 *
 * 约定：
 * - 密钥目录：~/.dsbot-hive/secrets/（Windows：%USERPROFILE%\.dsbot-hive\secrets\），可用 DSBOT_HIVE_SECRETS_DIR 覆盖
 * - 文件命名：<KEY_NAME>（即环境变量去掉 DSH_SECRET_ 前缀，如 WORKBENCH_BOT_TOKEN），一个密钥一个文件，UTF-8 纯文本无引号
 * - 查找优先级：DSH_SECRET_<NAME> 环境变量 → 通用密钥文件
 * - POSIX 权限：set 自动建 0700 目录与 0600 文件；get / run 遇到权限过宽（组/其他用户有任意权限）一律拒绝读取并提示 chmod 600
 * - 安全红线：set 严禁通过 argv 传值（仅支持 stdin）；list 与报错信息绝不打印密钥明文
 *
 * 用法：
 *   node scripts/secret.mjs get <NAME> [--no-newline]
 *   printf '%s' "$VAL" | node scripts/secret.mjs set <NAME>
 *   node scripts/secret.mjs list [<NAME>...] [--json]
 *   node scripts/secret.mjs path <NAME>
 *   node scripts/secret.mjs run [--name <NAME>...] -- <cmd...>
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const SECRET_NAME_RE = /^[A-Z][A-Z0-9_]{0,63}$/;
const ENV_PREFIX = 'DSH_SECRET_';

function getHomeDir(env = process.env) {
  return env.HOME || env.USERPROFILE || os.homedir();
}

export function normalizeSecretName(raw) {
  const trimmed = String(raw ?? '').trim();
  const stripped = trimmed.startsWith(ENV_PREFIX) ? trimmed.slice(ENV_PREFIX.length) : trimmed;
  if (!SECRET_NAME_RE.test(stripped)) {
    const err = new Error(
      `非法密钥名：${JSON.stringify(trimmed)}（仅允许大写字母开头、含大写字母/数字/下划线、长度 1–64，如 WORKBENCH_BOT_TOKEN）`
    );
    err.code = 'E-SECRET-NAME';
    throw err;
  }
  return stripped;
}

export function resolveSecretsDir({ secretsDir = '', homeDir = '', env = process.env } = {}) {
  const explicit = String(secretsDir || env.DSBOT_HIVE_SECRETS_DIR || '').trim();
  if (explicit) return path.resolve(explicit);
  const home = homeDir || getHomeDir(env);
  return path.join(home, '.dsbot-hive', 'secrets');
}

export function getSecretFilePath(rawName, opts = {}) {
  const name = normalizeSecretName(rawName);
  const dir = resolveSecretsDir(opts);
  const full = path.join(dir, name);
  if (path.dirname(full) !== dir) {
    const err = new Error('非法密钥路径');
    err.code = 'E-SECRET-NAME';
    throw err;
  }
  return full;
}

function makeSecretTypeError(filePath) {
  const err = new Error(`密钥路径必须是普通文件（拒绝符号链接或目录）：${filePath}`);
  err.code = 'E-SECRET-TYPE';
  return err;
}

function makeSecretPermsError(filePath, modeOctal) {
  const err = new Error(
    `拒绝读取权限过宽的密钥文件（当前 ${modeOctal}，要求 0600）：${filePath}\n请先执行：chmod 600 "${filePath}"`
  );
  err.code = 'E-SECRET-PERMS';
  err.modeOctal = modeOctal;
  return err;
}

export function tightenWindowsAcl(targetPath, { isDir = false, env = process.env, icaclsRunner = null } = {}) {
  let rawUser = String(env.USERNAME || '').trim();
  if (!rawUser) {
    try {
      rawUser = String(os.userInfo().username || '').trim();
    } catch {
      rawUser = '';
    }
  }
  const rawDomain = String(env.USERDOMAIN || '').trim();
  const principal = rawDomain && rawUser ? `${rawDomain}\\${rawUser}` : rawUser;
  if (!principal) {
    return { applied: false, principal: '', reason: 'missing_principal' };
  }
  const grantSpec = `${principal}:${isDir ? '(OI)(CI)(F)' : '(F)'}`;
  const args = [targetPath, '/inheritance:r', '/grant:r', grantSpec];
  try {
    const res = icaclsRunner
      ? icaclsRunner('icacls', args)
      : spawnSync('icacls', args, { stdio: 'ignore', windowsHide: true, shell: false });
    const applied = Boolean(res && !res.error && res.status === 0);
    return { applied, principal, status: res?.status ?? null };
  } catch {
    return { applied: false, principal, reason: 'spawn_error' };
  }
}

function readSafeSecretFile(filePath, platform = process.platform) {
  if (platform === 'win32') {
    let st;
    try {
      st = fs.lstatSync(filePath);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        const nf = new Error(`密钥文件不存在：${filePath}`);
        nf.code = 'E-SECRET-NOT-FOUND';
        throw nf;
      }
      throw err;
    }
    if (st.isSymbolicLink() || !st.isFile()) {
      throw makeSecretTypeError(filePath);
    }
    return { text: fs.readFileSync(filePath, 'utf8'), modeOctal: null };
  }

  const openFlags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0);
  let fd;
  try {
    fd = fs.openSync(filePath, openFlags);
  } catch (err) {
    if (err && (err.code === 'ELOOP' || err.code === 'EISDIR')) {
      throw makeSecretTypeError(filePath);
    }
    if (err && err.code === 'ENOENT') {
      const nf = new Error(`密钥文件不存在：${filePath}`);
      nf.code = 'E-SECRET-NOT-FOUND';
      throw nf;
    }
    throw err;
  }

  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile()) {
      throw makeSecretTypeError(filePath);
    }
    const mode = st.mode & 0o777;
    const modeOctal = mode.toString(8).padStart(4, '0');
    if ((mode & 0o077) !== 0) {
      throw makeSecretPermsError(filePath, modeOctal);
    }
    const text = fs.readFileSync(fd, 'utf8');
    return { text, modeOctal };
  } finally {
    try {
      fs.closeSync(fd);
    } catch {
      // ignore close errors
    }
  }
}

function stripTrailingNewlines(raw) {
  return String(raw ?? '').replace(/[\r\n]+$/, '');
}

export function writeSecretFile(
  rawName,
  rawValue,
  { secretsDir = '', homeDir = '', env = process.env, platform = process.platform, icaclsRunner = null } = {}
) {
  const name = normalizeSecretName(rawName);
  const value = stripTrailingNewlines(rawValue);
  if (!value.trim()) {
    const err = new Error(`拒绝写入空密钥：${name}`);
    err.code = 'E-SECRET-EMPTY';
    throw err;
  }
  const dir = resolveSecretsDir({ secretsDir, homeDir, env });
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (platform === 'win32') {
    tightenWindowsAcl(dir, { isDir: true, env, icaclsRunner });
  } else {
    try {
      fs.chmodSync(dir, 0o700);
    } catch {
      // ignore on filesystems without POSIX chmod
    }
  }
  const filePath = path.join(dir, name);
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpPath, value + '\n', { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
  let modeLabel = '0600';
  if (platform === 'win32') {
    const fileAcl = tightenWindowsAcl(filePath, { isDir: false, env, icaclsRunner });
    modeLabel = fileAcl.applied ? 'acl' : 'default-acl';
  } else {
    try {
      fs.chmodSync(filePath, 0o600);
    } catch {
      // ignore
    }
  }
  return { ok: true, name, filePath, mode: modeLabel };
}

export function getSecret(rawName, { secretsDir = '', homeDir = '', env = process.env, platform = process.platform } = {}) {
  const name = normalizeSecretName(rawName);
  const envKey = `${ENV_PREFIX}${name}`;
  const filePath = getSecretFilePath(name, { secretsDir, homeDir, env });

  const envVal = env[envKey];
  if (typeof envVal === 'string' && envVal.trim().length > 0) {
    return { name, value: stripTrailingNewlines(envVal), source: 'env', filePath };
  }

  let rawText;
  try {
    rawText = readSafeSecretFile(filePath, platform).text;
  } catch (err) {
    if (err && err.code === 'E-SECRET-NOT-FOUND') {
      const nf = new Error(
        `未找到密钥 ${name}：环境变量 ${envKey} 未设置，且密钥文件不存在（${filePath}）`
      );
      nf.code = 'E-SECRET-NOT-FOUND';
      throw nf;
    }
    throw err;
  }

  const content = stripTrailingNewlines(rawText);
  if (!content.trim()) {
    const err = new Error(`密钥文件内容为空：${name}（${filePath}）`);
    err.code = 'E-SECRET-EMPTY';
    throw err;
  }
  return { name, value: content, source: 'file', filePath };
}

export function listSecrets({ names = [], secretsDir = '', homeDir = '', env = process.env, platform = process.platform } = {}) {
  const dir = resolveSecretsDir({ secretsDir, homeDir, env });
  const keySet = new Set();

  for (const n of names) {
    keySet.add(normalizeSecretName(n));
  }

  for (const [k, v] of Object.entries(env)) {
    if (k.startsWith(ENV_PREFIX) && typeof v === 'string' && v.trim().length > 0) {
      const candidate = k.slice(ENV_PREFIX.length);
      if (SECRET_NAME_RE.test(candidate)) keySet.add(candidate);
    }
  }

  if (fs.existsSync(dir)) {
    try {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        if (ent.name.startsWith('.') || ent.name.includes('.tmp.')) continue;
        if (SECRET_NAME_RE.test(ent.name)) keySet.add(ent.name);
      }
    } catch {
      // ignore unreadable dir
    }
  }

  const items = [];
  for (const name of [...keySet].sort()) {
    const envKey = `${ENV_PREFIX}${name}`;
    const inEnv = typeof env[envKey] === 'string' && env[envKey].trim().length > 0;
    const filePath = path.join(dir, name);
    let fileExists = false;
    try {
      fs.lstatSync(filePath);
      fileExists = true;
    } catch {
      fileExists = false;
    }
    let inFile = false;
    let permsOk = null;
    let modeOctal = null;
    let fileIssue = null;
    if (fileExists) {
      try {
        const read = readSafeSecretFile(filePath, platform);
        permsOk = true;
        modeOctal = read.modeOctal;
        inFile = stripTrailingNewlines(read.text).trim().length > 0;
      } catch (err) {
        permsOk = false;
        if (err && err.code === 'E-SECRET-TYPE') {
          fileIssue = 'invalid_type';
        } else if (err && err.code === 'E-SECRET-PERMS') {
          fileIssue = 'unsafe_perms';
          modeOctal = err.modeOctal || null;
        } else {
          fileIssue = 'unreadable';
        }
      }
    }
    const source = inEnv && inFile ? 'env+file' : inEnv ? 'env' : inFile ? 'file' : 'none';
    const status = inEnv || inFile ? 'set' : fileIssue || 'unset';
    items.push({
      name,
      status,
      source,
      inEnv,
      inFile,
      permsOk,
      ...(modeOctal ? { mode: modeOctal } : {}),
      filePath,
    });
  }

  return { secretsDir: dir, count: items.length, items };
}

export function buildInjectedEnv({ names = [], secretsDir = '', homeDir = '', env = process.env, platform = process.platform } = {}) {
  const childEnv = { ...env };
  const dir = resolveSecretsDir({ secretsDir, homeDir, env });
  const targetNames = new Set();

  if (names.length > 0) {
    for (const n of names) targetNames.add(normalizeSecretName(n));
  } else {
    if (fs.existsSync(dir)) {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        if (ent.name.startsWith('.') || ent.name.includes('.tmp.')) continue;
        if (SECRET_NAME_RE.test(ent.name)) targetNames.add(ent.name);
      }
    }
    for (const [k, v] of Object.entries(env)) {
      if (k.startsWith(ENV_PREFIX) && typeof v === 'string' && v.trim().length > 0) {
        const candidate = k.slice(ENV_PREFIX.length);
        if (SECRET_NAME_RE.test(candidate)) targetNames.add(candidate);
      }
    }
  }

  const injectedNames = [];
  for (const name of [...targetNames].sort()) {
    const resolved = getSecret(name, { secretsDir, homeDir, env, platform });
    childEnv[name] = resolved.value;
    childEnv[`${ENV_PREFIX}${name}`] = resolved.value;
    injectedNames.push(name);
  }
  return { env: childEnv, injectedNames };
}

export function runWithSecrets(cmdArgs, opts = {}) {
  if (!Array.isArray(cmdArgs) || cmdArgs.length === 0) {
    const err = new Error('缺少要执行的子命令（用法：node scripts/secret.mjs run [--name <NAME>...] -- <cmd...>）');
    err.code = 'E-SECRET-CMD';
    throw err;
  }
  const { env: childEnv, injectedNames } = buildInjectedEnv(opts);
  const res = spawnSync(cmdArgs[0], cmdArgs.slice(1), {
    stdio: opts.stdio || 'inherit',
    env: childEnv,
    cwd: opts.cwd || process.cwd(),
    shell: false,
  });
  if (res.error) {
    const err = new Error(`子进程启动失败（${cmdArgs[0]}）：${res.error.code || res.error.message}`);
    err.code = res.error.code || 'E-SPAWN';
    throw err;
  }
  const exitCode = typeof res.status === 'number' ? res.status : 1;
  return { exitCode, signal: res.signal || null, injectedNames };
}

async function readAllStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

function printUsage() {
  console.log(
    [
      '用法（全 CLI 通用密钥文件工具，默认目录 ~/.dsbot-hive/secrets/）：',
      '  node scripts/secret.mjs get <NAME> [--no-newline]',
      '  printf \'%s\' "$VAL" | node scripts/secret.mjs set <NAME> [--stdin]',
      '  node scripts/secret.mjs set <NAME> --from-env [ENV_VAR]',
      '  node scripts/secret.mjs list [<NAME>...] [--json]',
      '  node scripts/secret.mjs path <NAME>',
      '  node scripts/secret.mjs run [--name <NAME>...] -- <cmd...>',
    ].join('\n')
  );
}

async function mainCli() {
  const argv = process.argv.slice(2);
  const sub = argv[0] || '';
  if (!sub || sub === '-h' || sub === '--help') {
    printUsage();
    process.exit(sub ? 0 : 2);
  }

  if (sub === 'get') {
    let name = '';
    let noNewline = false;
    for (let i = 1; i < argv.length; i += 1) {
      const a = argv[i];
      if (a === '--no-newline' || a === '-n') noNewline = true;
      else if (!name) name = a;
      else throw new Error(`未知参数：${a}`);
    }
    if (!name) throw new Error('用法：node scripts/secret.mjs get <NAME>');
    const res = getSecret(name);
    process.stdout.write(noNewline ? res.value : `${res.value}\n`);
    return;
  }

  if (sub === 'set') {
    const rest = argv.slice(1);
    if (rest.length === 0) {
      throw new Error('用法：printf \'%s\' "$VAL" | node scripts/secret.mjs set <NAME> [--stdin] 或 node scripts/secret.mjs set <NAME> --from-env [ENV_VAR]');
    }
    let name = '';
    let fromEnv = false;
    let envVarName = '';
    let explicitStdin = false;
    for (let i = 0; i < rest.length; i += 1) {
      const a = rest[i];
      if (a === '--stdin') {
        explicitStdin = true;
      } else if (a === '--from-env') {
        fromEnv = true;
        const next = rest[i + 1];
        if (next && !next.startsWith('--')) {
          envVarName = rest[++i];
        }
      } else if (a.startsWith('--from-env=')) {
        fromEnv = true;
        envVarName = a.slice('--from-env='.length);
      } else if (a.startsWith('--')) {
        throw new Error(`未知参数：${a}`);
      } else if (!name) {
        name = a;
      } else {
        throw new Error('安全红线：禁止通过命令行参数传入密钥值，请通过标准输入管道（--stdin）或环境变量桥接（--from-env）传入');
      }
    }
    if (!name) throw new Error('用法：node scripts/secret.mjs set <NAME> [--stdin | --from-env [ENV_VAR]]');
    let valueToWrite = '';
    if (fromEnv) {
      const normName = normalizeSecretName(name);
      const candidates = envVarName
        ? [envVarName]
        : [`DSH_SECRET_${normName}`, normName];
      for (const k of candidates) {
        const v = String(process.env[k] || '').trim();
        if (v) {
          valueToWrite = v;
          break;
        }
      }
      if (!valueToWrite) {
        throw new Error(`环境变量 ${candidates.join(' / ')} 未设置或为空，无法写入通用密钥文件`);
      }
    } else {
      valueToWrite = await readAllStdin();
    }
    const res = writeSecretFile(name, valueToWrite);
    console.log(`已写入密钥 ${res.name}（路径：${res.filePath}，权限：${res.mode}${fromEnv ? '，来源：from-env' : explicitStdin ? '，来源：stdin' : ''}）`);
    return;
  }

  if (sub === 'path') {
    const name = argv[1] || '';
    if (!name) throw new Error('用法：node scripts/secret.mjs path <NAME>');
    console.log(getSecretFilePath(name));
    return;
  }

  if (sub === 'list') {
    let asJson = false;
    const names = [];
    for (let i = 1; i < argv.length; i += 1) {
      const a = argv[i];
      if (a === '--json') asJson = true;
      else if (a.startsWith('--')) throw new Error(`未知参数：${a}`);
      else names.push(a);
    }
    const res = listSecrets({ names });
    if (asJson) {
      console.log(JSON.stringify(res, null, 2));
      return;
    }
    if (res.items.length === 0) {
      console.log(`暂无密钥（目录：${res.secretsDir}）`);
      return;
    }
    for (const item of res.items) {
      const stateZh =
        item.status === 'set'
          ? `已设（来源：${item.source}）`
          : item.status === 'invalid_type'
            ? '非法类型（拒绝符号链接或目录，请替换为普通 0600 文件）'
            : item.status === 'unsafe_perms'
              ? `权限过宽（${item.mode || '未知'}，请 chmod 600）`
              : item.status === 'unreadable'
                ? '无法读取（请检查文件权限）'
                : '未设';
      console.log(`${item.name}\t${stateZh}`);
    }
    return;
  }

  if (sub === 'run') {
    const sepIdx = argv.indexOf('--');
    const flagPart = sepIdx >= 0 ? argv.slice(1, sepIdx) : argv.slice(1);
    const cmdPart = sepIdx >= 0 ? argv.slice(sepIdx + 1) : [];
    const names = [];
    for (let i = 0; i < flagPart.length; i += 1) {
      const a = flagPart[i];
      if (a === '--name' || a === '-n') {
        const val = flagPart[++i] || '';
        for (const p of val.split(',').map((s) => s.trim()).filter(Boolean)) names.push(p);
      } else {
        throw new Error(`未知参数：${a}（子命令前请加 -- 分隔）`);
      }
    }
    const res = runWithSecrets(cmdPart, { names });
    process.exit(res.exitCode);
  }

  throw new Error(`未知子命令：${sub}`);
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(__filename);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(__filename);
  }
})();
if (isMain) {
  mainCli().catch((err) => {
    console.error(err?.message || '密钥命令执行失败');
    process.exit(1);
  });
}
