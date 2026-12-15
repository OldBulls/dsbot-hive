/**
 * 全 CLI 通用密钥文件约定（scripts/secret.mjs + install-workbench.mjs 集成）单元测试
 *
 * 覆盖：
 * - set（stdin 写入 0700/0600，拒绝 argv 传明文、stdout 绝不回显明文）
 * - get（文件读取、--no-newline、DSH_SECRET_ 环境变量优先于文件、路径穿越与非法名拦截）
 * - POSIX 权限保护（0644 等权限过宽文件在 get / run 时一律拒绝，且报错不泄露明文）
 * - list（文本与 --json 仅列名称与状态/来源，绝不泄露任何密钥值）
 * - path 与 DSBOT_HIVE_SECRETS_DIR 目录覆盖
 * - run（同时注入 <NAME> 与 DSH_SECRET_<NAME>、支持 --name 定向注入、透传 0 与非 0 退出码）
 * - install-workbench.mjs 自动落盘 WORKBENCH_BOT_TOKEN（0600，sha256 对齐 config.json，config.json 零明文）
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  getSecret,
  getSecretFilePath,
  listSecrets,
  normalizeSecretName,
  resolveSecretsDir,
  tightenWindowsAcl,
  writeSecretFile,
} from '../secret.mjs';
import { findFreePortInRange, installWorkbench } from '../install-workbench.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const SECRET_CLI = path.join(REPO_ROOT, 'scripts', 'secret.mjs');

function runSecretCli(args, { input = undefined, env = {} } = {}) {
  const cleanEnv = { ...process.env };
  for (const k of Object.keys(cleanEnv)) {
    if (k.startsWith('DSH_SECRET_') || k === 'DSBOT_HIVE_SECRETS_DIR') delete cleanEnv[k];
  }
  const mergedEnv = { ...cleanEnv, ...env };
  const res = spawnSync(process.execPath, [SECRET_CLI, ...args], {
    input,
    env: mergedEnv,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  return {
    exitCode: typeof res.status === 'number' ? res.status : 1,
    stdout: String(res.stdout || ''),
    stderr: String(res.stderr || ''),
  };
}

test('secret.mjs: set/get/path 基础闭环、0700/0600 权限与拒绝 argv 明文', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-secret-basic-'));
  try {
    const secretsDir = path.join(tmp, 'custom-secrets');
    const env = { HOME: tmp, DSBOT_HIVE_SECRETS_DIR: secretsDir };
    const secretVal = 'tok_demo_alpha_99887766';

    // path 命令遵循 DSBOT_HIVE_SECRETS_DIR 覆盖
    const pRes = runSecretCli(['path', 'DEMO_API_TOKEN'], { env });
    assert.equal(pRes.exitCode, 0);
    assert.equal(pRes.stdout.trim(), path.join(secretsDir, 'DEMO_API_TOKEN'));

    // 禁止通过 argv 传入明文
    const argvBad = runSecretCli(['set', 'DEMO_API_TOKEN', secretVal], { env });
    assert.notEqual(argvBad.exitCode, 0);
    assert.match(argvBad.stderr, /禁止通过命令行参数传入密钥值/);
    assert.equal(fs.existsSync(path.join(secretsDir, 'DEMO_API_TOKEN')), false);

    // 仅通过 stdin 写入，stdout 绝不回显明文
    const setRes = runSecretCli(['set', 'DEMO_API_TOKEN'], { input: `${secretVal}\n`, env });
    assert.equal(setRes.exitCode, 0, setRes.stderr);
    assert.ok(!setRes.stdout.includes(secretVal), 'set 输出不得包含密钥明文');
    assert.ok(!setRes.stderr.includes(secretVal), 'set stderr 不得包含密钥明文');

    const filePath = path.join(secretsDir, 'DEMO_API_TOKEN');
    assert.ok(fs.existsSync(filePath));
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(secretsDir).mode & 0o777, 0o700, '密钥目录权限必须为 0700');
      assert.equal(fs.statSync(filePath).mode & 0o777, 0o600, '密钥文件权限必须为 0600');
    }

    // get 读取纯值（含 --no-newline 与自动兼容去掉 DSH_SECRET_ 前缀）
    const getRes = runSecretCli(['get', 'DEMO_API_TOKEN'], { env });
    assert.equal(getRes.exitCode, 0);
    assert.equal(getRes.stdout, `${secretVal}\n`);

    const getRaw = runSecretCli(['get', 'DSH_SECRET_DEMO_API_TOKEN', '--no-newline'], { env });
    assert.equal(getRaw.exitCode, 0);
    assert.equal(getRaw.stdout, secretVal);

    // 非法名称 / 路径穿越拦截
    for (const badName of ['../etc/passwd', 'a/b', 'lower_case', '123_NUM', '']) {
      assert.throws(() => normalizeSecretName(badName), (e) => e.code === 'E-SECRET-NAME');
      const badCli = runSecretCli(['get', badName], { env });
      assert.notEqual(badCli.exitCode, 0);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('secret.mjs: 环境变量 DSH_SECRET_<NAME> 优先于密钥文件，且默认走 $HOME/.dsbot-hive/secrets', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-secret-prio-'));
  try {
    const defaultDir = resolveSecretsDir({ homeDir: tmp, env: { HOME: tmp } });
    assert.equal(defaultDir, path.join(tmp, '.dsbot-hive', 'secrets'));

    writeSecretFile('SERVICE_KEY', 'from_file_value_111', { homeDir: tmp, env: { HOME: tmp } });
    assert.equal(getSecretFilePath('SERVICE_KEY', { homeDir: tmp, env: { HOME: tmp } }), path.join(defaultDir, 'SERVICE_KEY'));

    // 无 env 时读文件
    const fromFile = runSecretCli(['get', 'SERVICE_KEY', '--no-newline'], { env: { HOME: tmp } });
    assert.equal(fromFile.exitCode, 0);
    assert.equal(fromFile.stdout, 'from_file_value_111');

    // 有 DSH_SECRET_SERVICE_KEY 时优先 env
    const fromEnv = runSecretCli(['get', 'SERVICE_KEY', '--no-newline'], {
      env: { HOME: tmp, DSH_SECRET_SERVICE_KEY: 'from_env_value_222' },
    });
    assert.equal(fromEnv.exitCode, 0);
    assert.equal(fromEnv.stdout, 'from_env_value_222');

    // API 直接验证 source 字段
    const apiEnv = getSecret('SERVICE_KEY', { homeDir: tmp, env: { HOME: tmp, DSH_SECRET_SERVICE_KEY: 'from_env_value_222' } });
    assert.equal(apiEnv.source, 'env');
    const apiFile = getSecret('SERVICE_KEY', { homeDir: tmp, env: { HOME: tmp } });
    assert.equal(apiFile.source, 'file');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('secret.mjs: POSIX 权限过宽（0644）拒绝读取且绝不泄露明文；list 只报状态绝不打印值', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-secret-perms-'));
  try {
    const secretsDir = path.join(tmp, 'secrets');
    const env = { HOME: tmp, DSBOT_HIVE_SECRETS_DIR: secretsDir };
    const sensitiveVal = 'super_sensitive_payload_88776655';

    writeSecretFile('GOOD_KEY', 'good_val_12345', { secretsDir });
    const badPath = path.join(secretsDir, 'LOOSE_KEY');
    fs.writeFileSync(badPath, `${sensitiveVal}\n`, 'utf8');

    if (process.platform !== 'win32') {
      fs.chmodSync(badPath, 0o644);

      const getLoose = runSecretCli(['get', 'LOOSE_KEY'], { env });
      assert.notEqual(getLoose.exitCode, 0, '权限为 0644 的密钥文件必须拒绝读取');
      assert.match(getLoose.stderr, /chmod 600/);
      assert.ok(!getLoose.stdout.includes(sensitiveVal));
      assert.ok(!getLoose.stderr.includes(sensitiveVal));

      const runLoose = runSecretCli(['run', '--name', 'LOOSE_KEY', '--', process.execPath, '-e', 'process.exit(0)'], { env });
      assert.notEqual(runLoose.exitCode, 0, 'run 遇到权限过宽文件也必须拒绝');
      assert.ok(!runLoose.stderr.includes(sensitiveVal));
    }

    // list 文本与 JSON：只展示状态与来源，绝不包含任何密钥值
    const listText = runSecretCli(['list', 'GOOD_KEY', 'MISSING_KEY'], {
      env: { ...env, DSH_SECRET_ENV_ONLY: 'env_only_secret_99999' },
    });
    assert.equal(listText.exitCode, 0);
    assert.ok(listText.stdout.includes('GOOD_KEY'));
    assert.ok(listText.stdout.includes('MISSING_KEY'));
    assert.ok(listText.stdout.includes('ENV_ONLY'));
    assert.ok(!listText.stdout.includes('good_val_12345'));
    assert.ok(!listText.stdout.includes('env_only_secret_99999'));
    assert.ok(!listText.stdout.includes(sensitiveVal));

    const listJson = runSecretCli(['list', 'GOOD_KEY', 'MISSING_KEY', '--json'], {
      env: { ...env, DSH_SECRET_ENV_ONLY: 'env_only_secret_99999' },
    });
    assert.equal(listJson.exitCode, 0);
    assert.ok(!listJson.stdout.includes('good_val_12345'));
    assert.ok(!listJson.stdout.includes('env_only_secret_99999'));
    assert.ok(!listJson.stdout.includes(sensitiveVal));
    const parsed = JSON.parse(listJson.stdout);
    const byName = Object.fromEntries(parsed.items.map((it) => [it.name, it]));
    assert.equal(byName.GOOD_KEY.status, 'set');
    assert.equal(byName.GOOD_KEY.source, 'file');
    assert.equal(byName.MISSING_KEY.status, 'unset');
    assert.equal(byName.ENV_ONLY.status, 'set');
    assert.equal(byName.ENV_ONLY.source, 'env');
    if (process.platform !== 'win32') {
      assert.equal(byName.LOOSE_KEY.status, 'unsafe_perms');
    }

    // API listSecrets 校验
    const apiList = listSecrets({ secretsDir, env: { HOME: tmp } });
    assert.ok(apiList.count >= 2);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('secret.mjs: run 同时注入 <NAME> 与 DSH_SECRET_<NAME> 并透传退出码', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-secret-run-'));
  try {
    const secretsDir = path.join(tmp, 'secrets');
    const env = { HOME: tmp, DSBOT_HIVE_SECRETS_DIR: secretsDir };
    writeSecretFile('WORKBENCH_BOT_TOKEN', 'wbb_file_token_abc', { secretsDir });
    writeSecretFile('SECOND_TOKEN', 'sec_file_token_xyz', { secretsDir });

    // 1. 默认全量注入，验证 <NAME> 与 DSH_SECRET_<NAME> 均到位
    const probeScript =
      'console.log(JSON.stringify({ a: process.env.WORKBENCH_BOT_TOKEN, b: process.env.DSH_SECRET_WORKBENCH_BOT_TOKEN, c: process.env.SECOND_TOKEN, d: process.env.DSH_SECRET_SECOND_TOKEN }))';
    const r1 = runSecretCli(['run', '--', process.execPath, '-e', probeScript], { env });
    assert.equal(r1.exitCode, 0, r1.stderr);
    const data1 = JSON.parse(r1.stdout.trim());
    assert.equal(data1.a, 'wbb_file_token_abc');
    assert.equal(data1.b, 'wbb_file_token_abc');
    assert.equal(data1.c, 'sec_file_token_xyz');
    assert.equal(data1.d, 'sec_file_token_xyz');

    // 2. 环境变量覆盖文件 + --name 定向注入
    const r2 = runSecretCli(
      ['run', '--name', 'WORKBENCH_BOT_TOKEN', '--', process.execPath, '-e', probeScript],
      { env: { ...env, DSH_SECRET_WORKBENCH_BOT_TOKEN: 'wbb_env_override_999' } }
    );
    assert.equal(r2.exitCode, 0, r2.stderr);
    const data2 = JSON.parse(r2.stdout.trim());
    assert.equal(data2.a, 'wbb_env_override_999');
    assert.equal(data2.b, 'wbb_env_override_999');
    assert.equal(data2.c, undefined);

    // 3. 精确透传子进程非 0 退出码
    const r3 = runSecretCli(['run', '--', process.execPath, '-e', 'process.exit(42)'], { env });
    assert.equal(r3.exitCode, 42);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('secret.mjs: 拒绝符号链接（含悬空软链）与目录，list 明确报 invalid_type 且绝不出现 undefined', () => {
  if (process.platform === 'win32') return;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-secret-symlink-'));
  try {
    const secretsDir = path.join(tmp, 'secrets');
    fs.mkdirSync(secretsDir, { recursive: true, mode: 0o700 });
    const env = { HOME: tmp, DSBOT_HIVE_SECRETS_DIR: secretsDir };

    // 指向普通文件的软链（不能通过软链读出目标内容）
    const outsideTarget = path.join(tmp, 'outside.txt');
    const decoyVal = 'outside_secret_should_never_leak_7766';
    fs.writeFileSync(outsideTarget, `${decoyVal}\n`, { mode: 0o600 });
    fs.symlinkSync(outsideTarget, path.join(secretsDir, 'SYM_TOKEN'));

    // 悬空软链
    fs.symlinkSync(path.join(tmp, 'does-not-exist'), path.join(secretsDir, 'DANGLING_TOKEN'));

    // 目录伪装密钥文件
    fs.mkdirSync(path.join(secretsDir, 'DIR_TOKEN'), { mode: 0o700 });

    for (const badKey of ['SYM_TOKEN', 'DANGLING_TOKEN', 'DIR_TOKEN']) {
      const g = runSecretCli(['get', badKey], { env });
      assert.notEqual(g.exitCode, 0, `${badKey} 必须被 get 拒绝`);
      assert.match(g.stderr, /拒绝符号链接或目录/);
      assert.ok(!g.stdout.includes(decoyVal));
      assert.ok(!g.stderr.includes(decoyVal));

      const r = runSecretCli(['run', '--name', badKey, '--', process.execPath, '-e', 'process.exit(0)'], { env });
      assert.notEqual(r.exitCode, 0, `${badKey} 必须被 run 拒绝`);
    }

    const listText = runSecretCli(['list'], { env });
    assert.equal(listText.exitCode, 0);
    assert.ok(!listText.stdout.includes('undefined'), `list 输出不得含 undefined：\n${listText.stdout}`);
    assert.match(listText.stdout, /SYM_TOKEN\t非法类型（拒绝符号链接或目录/);
    assert.match(listText.stdout, /DANGLING_TOKEN\t非法类型（拒绝符号链接或目录/);
    assert.match(listText.stdout, /DIR_TOKEN\t非法类型（拒绝符号链接或目录/);

    const listJson = runSecretCli(['list', '--json'], { env });
    assert.equal(listJson.exitCode, 0);
    const parsed = JSON.parse(listJson.stdout);
    const byName = Object.fromEntries(parsed.items.map((it) => [it.name, it]));
    for (const badKey of ['SYM_TOKEN', 'DANGLING_TOKEN', 'DIR_TOKEN']) {
      assert.equal(byName[badKey].status, 'invalid_type');
      assert.equal(byName[badKey].permsOk, false);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('secret.mjs: Windows 写入调用 icacls 收紧当前用户 ACL，icacls 不可用时安全降级为 default-acl', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-secret-winacl-'));
  try {
    const secretsDir = path.join(tmp, 'secrets');
    const calls = [];
    const okRunner = (bin, args) => {
      calls.push({ bin, args });
      return { status: 0, error: null };
    };
    const rOk = writeSecretFile('WIN_TOKEN', 'win_val_123', {
      secretsDir,
      platform: 'win32',
      env: { USERNAME: 'Alice', USERDOMAIN: 'WORKSTATION' },
      icaclsRunner: okRunner,
    });
    assert.equal(rOk.mode, 'acl');
    assert.equal(calls.length, 2);
    assert.equal(calls[0].bin, 'icacls');
    assert.ok(calls[0].args.includes('/inheritance:r'));
    assert.ok(calls[0].args.includes('WORKSTATION\\Alice:(OI)(CI)(F)'));
    assert.ok(calls[1].args.includes('WORKSTATION\\Alice:(F)'));

    const failAcl = tightenWindowsAcl(path.join(secretsDir, 'WIN_TOKEN'), {
      env: { USERNAME: 'Alice' },
      icaclsRunner: () => ({ status: 1, error: null }),
    });
    assert.equal(failAcl.applied, false);

    const rFallback = writeSecretFile('WIN_TOKEN_2', 'win_val_456', {
      secretsDir,
      platform: 'win32',
      env: { USERNAME: 'Alice' },
      icaclsRunner: () => ({ status: 1, error: null }),
    });
    assert.equal(rFallback.mode, 'default-acl');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('install-workbench.mjs 集成：自动落盘 0600 通用密钥文件、默认 --json/文本绝不泄漏明文凭据、显式 --show-credentials 与 --bot-token-name 生效', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-secret-install-'));
  try {
    const port1 = await findFreePortInRange(18700, 18799);
    const port2 = await findFreePortInRange(port1 + 1, 18899);
    const port3 = await findFreePortInRange(port2 + 1, 18999);

    const wbDir = path.join(tmp, 'wb');
    const customSecretsDir = path.join(tmp, 'my-secrets');
    const prevOverride = process.env.DSBOT_HIVE_SECRETS_DIR;
    process.env.DSBOT_HIVE_SECRETS_DIR = customSecretsDir;
    let res;
    try {
      res = await installWorkbench({
        dest: wbDir,
        brand: '密钥集成测试',
        port: port1,
        noStart: true,
        homeDir: tmp,
      });
    } finally {
      if (prevOverride === undefined) delete process.env.DSBOT_HIVE_SECRETS_DIR;
      else process.env.DSBOT_HIVE_SECRETS_DIR = prevOverride;
    }

    assert.equal(res.ok, true);
    // P1-2：默认返回值绝不携带明文 credentials
    assert.equal(res.credentials, undefined, '默认 installWorkbench 返回值不得包含明文 credentials');
    assert.equal(res.botTokenSecret?.name, 'WORKBENCH_BOT_TOKEN');
    assert.equal(res.botTokenSecret?.filePath, path.join(customSecretsDir, 'WORKBENCH_BOT_TOKEN'));
    assert.ok(fs.existsSync(res.botTokenSecret.filePath));
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(customSecretsDir).mode & 0o777, 0o700);
      assert.equal(fs.statSync(res.botTokenSecret.filePath).mode & 0o777, 0o600);
    }

    // 通过 secret.mjs get 读回来的令牌与 config.json 的 bot_sha256 匹配，且默认返回值序列化不含明文
    const readBack = runSecretCli(['get', 'WORKBENCH_BOT_TOKEN', '--no-newline'], {
      env: { HOME: tmp, DSBOT_HIVE_SECRETS_DIR: customSecretsDir },
    });
    assert.equal(readBack.exitCode, 0);
    const botToken = readBack.stdout;
    assert.ok(botToken.startsWith('wbb_'));
    assert.ok(!JSON.stringify(res).includes(botToken), '默认返回对象序列化后不得包含 botKey 明文');

    const cfgRaw = fs.readFileSync(path.join(wbDir, 'config.json'), 'utf8');
    assert.ok(!cfgRaw.includes(botToken), 'config.json 严禁出现明文 botKey');
    const cfg = JSON.parse(cfgRaw);
    const expectedSha = crypto.createHash('sha256').update(botToken).digest('hex');
    assert.equal(cfg.keys.bot_sha256, expectedSha);

    // 验证 CLI 默认 --json 输出脱敏：无 credentials、无 wbb_/wba_/wbr_ 明文，但保留 botTokenSecret.filePath 等
    const wbJsonDir = path.join(tmp, 'wb-json');
    const jsonSecretsDir = path.join(tmp, 'json-secrets');
    const cliJson = spawnSync(
      process.execPath,
      [
        path.join(REPO_ROOT, 'scripts', 'install-workbench.mjs'),
        '--dest',
        wbJsonDir,
        '--port',
        String(port2),
        '--no-start',
        '--json',
      ],
      {
        env: { ...process.env, HOME: tmp, DSBOT_HIVE_SECRETS_DIR: jsonSecretsDir },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    assert.equal(cliJson.status, 0, cliJson.stderr);
    const jsonToken = fs.readFileSync(path.join(jsonSecretsDir, 'WORKBENCH_BOT_TOKEN'), 'utf8').trim();
    assert.ok(jsonToken.startsWith('wbb_'));
    assert.ok(!cliJson.stdout.includes(jsonToken), '默认 --json stdout 绝不能泄露 botKey 明文');
    assert.ok(!/\bwba_[0-9a-f]+\b/.test(cliJson.stdout), '默认 --json stdout 绝不能泄露 adminKey 明文');
    assert.ok(!/\bwbr_[0-9a-f]+\b/.test(cliJson.stdout), '默认 --json stdout 绝不能泄露 readonlyKey 明文');
    const parsedJson = JSON.parse(cliJson.stdout);
    assert.equal(parsedJson.credentials, undefined);
    assert.equal(parsedJson.botTokenSecret?.filePath, path.join(jsonSecretsDir, 'WORKBENCH_BOT_TOKEN'));
    assert.equal(parsedJson.ok, true);

    // 验证显式 --show-credentials 与 --bot-token-name（多工作台独立密钥名）
    const wbShowDir = path.join(tmp, 'wb-show');
    const cliShow = spawnSync(
      process.execPath,
      [
        path.join(REPO_ROOT, 'scripts', 'install-workbench.mjs'),
        '--dest',
        wbShowDir,
        '--port',
        String(port3),
        '--no-start',
        '--bot-token-name',
        'WORKBENCH_BOT_TOKEN_SECOND',
        '--show-credentials',
        '--json',
      ],
      {
        env: { ...process.env, HOME: tmp, DSBOT_HIVE_SECRETS_DIR: jsonSecretsDir },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    assert.equal(cliShow.status, 0, cliShow.stderr);
    const parsedShow = JSON.parse(cliShow.stdout);
    assert.ok(parsedShow.credentials?.adminKey?.startsWith('wba_'));
    assert.ok(parsedShow.credentials?.readonlyKey?.startsWith('wbr_'));
    assert.ok(parsedShow.credentials?.botKey?.startsWith('wbb_'));
    assert.equal(parsedShow.botTokenSecret?.name, 'WORKBENCH_BOT_TOKEN_SECOND');
    const secondToken = fs.readFileSync(path.join(jsonSecretsDir, 'WORKBENCH_BOT_TOKEN_SECOND'), 'utf8').trim();
    assert.equal(secondToken, parsedShow.credentials.botKey);
    // 第一个工作台的 WORKBENCH_BOT_TOKEN 未被覆盖
    assert.equal(fs.readFileSync(path.join(jsonSecretsDir, 'WORKBENCH_BOT_TOKEN'), 'utf8').trim(), jsonToken);

    // 验证 CLI 默认非 JSON 文本输出不含明文令牌
    const port4 = await findFreePortInRange(port3 + 1, 19099);
    const wbCliDir = path.join(tmp, 'wb-cli');
    const cliSecretsDir = path.join(tmp, 'cli-secrets');
    const cliRun = spawnSync(
      process.execPath,
      [
        path.join(REPO_ROOT, 'scripts', 'install-workbench.mjs'),
        '--dest',
        wbCliDir,
        '--port',
        String(port4),
        '--no-start',
      ],
      {
        env: { ...process.env, HOME: tmp, DSBOT_HIVE_SECRETS_DIR: cliSecretsDir },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    assert.equal(cliRun.status, 0, cliRun.stderr);
    assert.match(cliRun.stdout, /Bot 令牌已写入通用密钥文件/);
    assert.match(cliRun.stdout, /scripts\/secret\.mjs get WORKBENCH_BOT_TOKEN/);
    const cliToken = fs.readFileSync(path.join(cliSecretsDir, 'WORKBENCH_BOT_TOKEN'), 'utf8').trim();
    assert.ok(cliToken.startsWith('wbb_'));
    assert.ok(!cliRun.stdout.includes(cliToken), '安装器 CLI 非 JSON 输出绝不能泄露原始 botKey 明文');
    assert.ok(!/\bwba_[0-9a-f]+\b/.test(cliRun.stdout), '安装器 CLI 非 JSON 输出绝不能泄露 adminKey 明文');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
