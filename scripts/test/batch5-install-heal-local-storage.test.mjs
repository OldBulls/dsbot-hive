/**
 * 工作台母版 2.0 · 批 5（安装引导、卸载、自愈与 v11 无外置存储单机闭环）全量自动化测试
 *
 * 覆盖 §9 批 5 验收 ①–⑥ 与 §18.6：
 *   ① heal.mjs：5 类高频 + E699 分类、E602 连续占 8788/8789 真实 rewrite 到 8790、
 *     全部 9 项 STEP_VERIFIERS 对空 stdout 判失败、未注册 step 抛 UNKNOWN_STEP_VERIFIER；
 *   ② paths / preflight / state-ctl：HOME=/tmp/张三 与含空格 HOME 通过 preflight + install-workbench（P0-3）；
 *     未完成前置跑 --stage 5 报 E-STAGE-ORDER（P1-6）；skip 仅对 s4-xpan 开放；
 *     阶段 0 无模型环境 E-MODEL-NONE 降 warning 不阻断（P1-7）；Linux musl 报 E-LIBC-MUSL（P2-10）；
 *   ③ & ④ autostart / --refresh-deps / --status / uninstall-workbench（P0-4 + P1-13）：
 *     三端模板含 PATH 与入口文件存在性守卫、XML / systemd 转义、--refresh-deps 更新配置与自启 PATH、
 *     uninstall-workbench 注销自启 / 停服放端口 / 目录改名 -removed-<ts> 保数据 / 清 state.json.workbenchDir；
 *   ⑤ ego-lite 三平台探测（P5）+ probe.sh / probe.ps1 / dev-env-setup.ps1 / 09 分册同步核验（P7）；
 *   ⑥ v11 无外置存储单机闭环全链路：preflight 0..7 零外置盘词、无 restic 无 BACKUP_DEST 本机 tar.gz 备份与解压恢复、
 *     防自包含递归、dsh-health-check 零假告警、本机目录 restic 加密备份恢复演练、静态洁净度与零 dsh web 断言。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  classify,
  formatForUser,
  HealExhaustedError,
  planFixes,
  runWithHeal,
  STEP_VERIFIERS,
  verifyStep,
} from '../lib/heal.mjs';
import { escapeXml, quoteSystemd, recommendWorkDir, validateInstallDest } from '../lib/paths.mjs';
import { detectEgoLite, detectLinuxLibc, runPreflight } from '../preflight.mjs';
import {
  buildDepPath,
  installAutostart,
  installWorkbench,
  readWorkbenchStatus,
  refreshWorkbenchDeps,
  renderAutostartFiles,
} from '../install-workbench.mjs';
import { uninstallWorkbench } from '../uninstall-workbench.mjs';
import { readState, writeStateAtomic } from '../state-ctl.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HIVE_ROOT = path.resolve(__dirname, '..', '..');

function runNode(scriptRel, args = [], { env = process.env, cwd = HIVE_ROOT } = {}) {
  try {
    const stdout = execFileSync(process.execPath, [path.join(HIVE_ROOT, scriptRel), ...args], {
      cwd,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { exitCode: 0, stdout, stderr: '' };
  } catch (err) {
    return {
      exitCode: typeof err?.status === 'number' ? err.status : 1,
      stdout: String(err?.stdout || ''),
      stderr: String(err?.stderr || ''),
    };
  }
}

function runBash(scriptRel, { env = process.env, cwd = HIVE_ROOT } = {}) {
  try {
    const stdout = execFileSync('bash', [path.join(HIVE_ROOT, scriptRel)], {
      cwd,
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { exitCode: 0, stdout, stderr: '' };
  } catch (err) {
    return {
      exitCode: typeof err?.status === 'number' ? err.status : 1,
      stdout: String(err?.stdout || ''),
      stderr: String(err?.stderr || ''),
    };
  }
}

function makeMinimalState(stateFile, completedSteps = [], extra = {}) {
  writeStateAtomic(stateFile, {
    skillVersion: '2.0.0',
    deploymentMode: 'desktop',
    os: process.platform === 'win32' || process.platform === 'darwin' ? process.platform : 'linux',
    tier: 'tier0',
    vaultName: '',
    vaultPath: '',
    installedComponents: {},
    completedSteps,
    ...extra,
  });
}

// ==================== 验收 ①：自愈精简内核（P1-14） ====================

test('批 5 验收 ①：heal.mjs 5 类高频 + E699 分类、E602 端口递增 rewrite、9 项强断言防恒真、未注册 step 抛错', async () => {
  // 1. 分类覆盖 5 类高频 + E699
  assert.equal(classify({ stderr: 'Error: listen EADDRINUSE: address already in use 127.0.0.1:8788' }).code, 'E602');
  assert.equal(classify({ stderr: 'npm ERR! Error: EACCES: permission denied, mkdir /usr/local/lib' }).code, 'E605');
  assert.equal(classify({ stderr: 'File cannot be loaded because running scripts is disabled: ExecutionPolicy' }).code, 'E605');
  assert.equal(classify({ stderr: 'Error: Operation not permitted on /outside/workspace' }).code, 'E606');
  assert.equal(classify({ stderr: 'request failed, reason: ETIMEDOUT registry.npmjs.org' }).code, 'E607');
  assert.equal(classify({ stderr: 'sh: ffprobe: command not found' }).code, 'E608');
  assert.equal(classify({ stderr: 'ENOSPC: no space left on device' }).code, 'E699');

  // 2. E602 连续占用 8788、8789，第 3 次以 --port 8790 成功，且不越界到 8800
  const calls = [];
  const res = await runWithHeal('s2-install-workbench', 'node scripts/install-workbench.mjs --dest /tmp/wb --port 8788', {
    exec: async (cmd) => {
      calls.push(cmd);
      if (cmd.includes('--port 8788') || cmd.includes('--port 8789')) {
        return { exitCode: 1, stdout: '', stderr: 'Error: listen EADDRINUSE 127.0.0.1' };
      }
      return {
        exitCode: 0,
        stdout: JSON.stringify({ ok: true, installed: { schema: 2 }, smoke: { ok: true } }),
        stderr: '',
      };
    },
  });
  assert.equal(res.exitCode, 0);
  assert.deepEqual(calls, [
    'node scripts/install-workbench.mjs --dest /tmp/wb --port 8788',
    'node scripts/install-workbench.mjs --dest /tmp/wb --port 8789',
    'node scripts/install-workbench.mjs --dest /tmp/wb --port 8790',
  ]);

  // 端口递增绝不越界到 8800
  const fixesAt8798 = planFixes({ code: 'E602', cmd: 'node x.mjs --port 8798', evidence: ['EADDRINUSE'] });
  assert.equal(fixesAt8798.length, 1);
  assert.equal(fixesAt8798[0].rewrite('node x.mjs --port 8798', 1), 'node x.mjs --port 8799');

  // 3. 全部 9 项 STEP_VERIFIERS 喂入 { exitCode: 0, stdout: "" } 全部返回 ok: false
  const tmpState = path.join(os.tmpdir(), `wb-b5-empty-state-${Date.now()}.json`);
  const stepNames = Object.keys(STEP_VERIFIERS);
  assert.equal(stepNames.length, 9);
  for (const stepName of stepNames) {
    const verdict = verifyStep(stepName, { exitCode: 0, stdout: '', stderr: '' }, { stateFile: tmpState });
    assert.equal(verdict.ok, false, `STEP_VERIFIERS[${stepName}] 不得对空 stdout 返回 ok: true`);
  }

  // 4. 未注册 step 立即抛 UNKNOWN_STEP_VERIFIER
  assert.throws(() => verifyStep('unregistered-step', { exitCode: 0, stdout: 'ok' }), /UNKNOWN_STEP_VERIFIER/);
  await assert.rejects(
    () => runWithHeal('unregistered-step', 'echo ok', { exec: async () => ({ exitCode: 0, stdout: 'ok', stderr: '' }) }),
    /UNKNOWN_STEP_VERIFIER/
  );

  // 5. 耗尽重试后输出三句话模板、脱敏并写入 state.json.lastError
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-b5-heal-'));
  try {
    const stateFile = path.join(tmpDir, 'state.json');
    makeMinimalState(stateFile, ['s0-probe']);
    await assert.rejects(
      () =>
        runWithHeal('dsh-version', 'dsh --version', {
          stage: 1,
          stepLabel: '检查 DSH 版本',
          stateFile,
          homeDir: '/Users/demo',
          exec: async () => ({
            exitCode: 1,
            stdout: '',
            stderr: 'Error: failed at /Users/demo/.dsh with Bearer secretTokenValue123456',
          }),
        }),
      (err) => {
        assert.ok(err instanceof HealExhaustedError);
        assert.match(err.message, /^❌ 第 1 阶段「检查 DSH 版本」失败：/);
        assert.match(err.message, /🔧 我已经试过：/);
        assert.match(err.message, /👉 现在需要你：/);
        assert.ok(!err.message.includes('secretTokenValue123456'), '报错摘要必须脱敏');
        assert.ok(!err.message.includes('/Users/demo'), 'HOME 路径必须替换为 ~');
        return true;
      }
    );
    const saved = readState(stateFile);
    assert.equal(saved.lastError?.code, 'E699');
    assert.ok(!String(saved.lastError?.snippet || '').includes('secretTokenValue123456'));

    const formatted = formatForUser({ code: 'E607', step: 'install' }, ['等待 5 秒后重试'], { stderr: 'ETIMEDOUT' }, { stage: 1 });
    assert.match(formatted, /❌ 第 1 阶段/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// ==================== 验收 ②：中文/空格 HOME、前置链 E-STAGE-ORDER、E-MODEL-NONE 降级、Linux musl ====================

test('批 5 验收 ②：P0-3 中文/空格 HOME + P1-6 E-STAGE-ORDER 与 skip + P1-7 E-MODEL-NONE 降级 + P2-10 musl', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-b5-p03-'));
  try {
    // 1. P0-3: 中文 HOME (/tmp/.../张三) 跑 preflight --stage 2 + install-workbench --no-start
    const zhHome = path.join(tmpRoot, '张三');
    fs.mkdirSync(zhHome, { recursive: true });
    makeMinimalState(path.join(zhHome, '.dsbot-hive', 'state.json'), ['s0-probe', 's1-install']);

    const preZh = runNode('scripts/preflight.mjs', ['--stage', '2', '--json'], {
      env: { ...process.env, HOME: zhHome },
    });
    assert.equal(preZh.exitCode, 0, `中文 HOME preflight 应通过，实得 stderr=${preZh.stderr} stdout=${preZh.stdout}`);
    const preZhJson = JSON.parse(preZh.stdout);
    assert.equal(preZhJson.ok, true);
    assert.equal(preZhJson.blocking.length, 0);
    assert.ok(preZhJson.paths.recommendedWorkDir.includes('张三'));

    const zhDest = path.join(preZhJson.paths.recommendedWorkDir, 'workbench');
    const instZh = runNode('scripts/install-workbench.mjs', ['--dest', zhDest, '--no-start', '--json'], {
      env: { ...process.env, HOME: zhHome },
    });
    assert.equal(instZh.exitCode, 0, `中文 HOME 安装应通过，实得 stderr=${instZh.stderr}`);
    const instZhJson = JSON.parse(instZh.stdout);
    assert.equal(instZhJson.ok, true);
    assert.equal(instZhJson.installed.schema, 2);

    // 2. P0-3: 含空格 HOME 跑 preflight --stage 2，macOS 下落到 /Users/Shared/ai-team-<uid>
    const spaceHome = path.join(tmpRoot, 'Zhang San');
    fs.mkdirSync(spaceHome, { recursive: true });
    makeMinimalState(path.join(spaceHome, '.dsbot-hive', 'state.json'), ['s0-probe', 's1-install']);
    const preSp = runNode('scripts/preflight.mjs', ['--stage', '2', '--json'], {
      env: { ...process.env, HOME: spaceHome },
    });
    assert.equal(preSp.exitCode, 0, `空格 HOME preflight 应自动回落无空格目录，实得 ${preSp.stdout}`);
    const preSpJson = JSON.parse(preSp.stdout);
    assert.ok(!/\s/.test(preSpJson.paths.recommendedWorkDir), '推荐工作目录绝不能含空格');
    if (process.platform === 'darwin') {
      assert.match(preSpJson.paths.recommendedWorkDir, /^\/Users\/Shared\/ai-team-\d+$/);
    }

    // 空格 --dest 必须拒绝并给出含 recommendedWorkDir 与替代命令的三行报错
    const badDest = validateInstallDest('/tmp/has space/wb', {
      platform: 'darwin',
      homeDir: spaceHome,
      originalArgs: ['--dest', '/tmp/has space/wb', '--brand', '测试'],
    });
    assert.equal(badDest.ok, false);
    assert.equal(badDest.code, 'E-DEST-SPACE');
    assert.ok(!/\s/.test(badDest.recommendedWorkDir));
    assert.match(badDest.altCmd, /--dest \/Users\/Shared\/ai-team-\d+\/workbench/);

    // Windows 路径规则验证（D 盘优先、单 C 盘 reason=system-drive-only、拒中文/C 盘）
    const winD = recommendWorkDir({ platform: 'win32', availableDrives: ['D:', 'E:'], checkWritable: () => true });
    assert.equal(winD.recommendedWorkDir, 'D:\\ai-team');
    const winCOnly = recommendWorkDir({ platform: 'win32', availableDrives: [], checkWritable: () => false });
    assert.equal(winCOnly.recommendedWorkDir, 'C:\\ai-team');
    assert.equal(winCOnly.reason, 'system-drive-only');
    assert.equal(validateInstallDest('D:\\张三\\wb', { platform: 'win32', checkExisting: false }).code, 'E-DEST-NON-ASCII-WIN');
    assert.equal(validateInstallDest('C:\\ai-team\\wb', { platform: 'win32', checkExisting: false }).code, 'E-DEST-SYSTEM-DRIVE');
    assert.equal(
      validateInstallDest('C:\\ai-team\\wb', { platform: 'win32', acceptSystemDrive: true, checkExisting: false }).ok,
      true
    );

    // 3. P1-6: 未完成 s2/s3 直接跑 --stage 5 必须退出非 0 且报 E-STAGE-ORDER
    const stateFile = path.join(tmpRoot, 'order-state.json');
    makeMinimalState(stateFile, ['s0-probe', 's1-install']);
    const jump5 = runNode('scripts/preflight.mjs', ['--stage', '5', '--state-file', stateFile, '--json']);
    assert.notEqual(jump5.exitCode, 0);
    const jump5Json = JSON.parse(jump5.stdout);
    assert.equal(jump5Json.blocking[0].code, 'E-STAGE-ORDER');

    // skip 仅对 s4-xpan 开放；对 s2-workbench 必须拒绝
    const skipBad = runNode('scripts/state-ctl.mjs', ['skip', '--step', 's2-workbench', '--state-file', stateFile]);
    assert.notEqual(skipBad.exitCode, 0);

    // 补齐 s2-workbench 与 s3-deps 并 skip s4-xpan 后再跑 --stage 5 应通过
    makeMinimalState(stateFile, ['s0-probe', 's1-install', 's2-workbench', 's3-deps']);
    const skipOk = runNode('scripts/state-ctl.mjs', ['skip', '--step', 's4-xpan', '--state-file', stateFile]);
    assert.equal(skipOk.exitCode, 0);
    const pass5 = runNode('scripts/preflight.mjs', ['--stage', '5', '--state-file', stateFile, '--json']);
    assert.equal(pass5.exitCode, 0);
    assert.equal(JSON.parse(pass5.stdout).ok, true);

    // state-ctl migrate 应把 1.x 旧步骤映射补齐到 v2 阶段 id
    const migState = path.join(tmpRoot, 'legacy-state.json');
    makeMinimalState(migState, ['probe', 'host-ready', 'skills-installed'], { skillVersion: '1.3.7' });
    const migRes = runNode('scripts/state-ctl.mjs', ['migrate', '--state-file', migState]);
    assert.equal(migRes.exitCode, 0);
    const afterMig = readState(migState);
    assert.ok(afterMig.completedSteps.includes('s0-probe'));
    assert.ok(afterMig.completedSteps.includes('s1-install'));
    assert.ok(afterMig.completedSteps.includes('s3-deps'));

    // 4. P1-7: 清空 4 个 *_API_KEY 且 PATH 无 AI CLI，stage 0 仍退出 0 且 E-MODEL-NONE 在 warnings 不在 blocking
    const emptyBinDir = path.join(tmpRoot, 'empty-bin');
    fs.mkdirSync(emptyBinDir, { recursive: true });
    const cleanEnv = { ...process.env, HOME: zhHome, PATH: emptyBinDir };
    for (const k of ['DEEPSEEK_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY']) {
      delete cleanEnv[k];
    }
    const stage0 = await runPreflight({
      stage: 0,
      homeDir: zhHome,
      env: cleanEnv,
      runCmd: (bin) => {
        if (bin === 'sw_vers') return { ok: true, stdout: '15.2', stderr: '' };
        if (bin === 'git') return { ok: true, stdout: 'git version 2.45.0', stderr: '' };
        return { ok: false, stdout: '', stderr: '' };
      },
    });
    assert.equal(stage0.ok, true);
    assert.equal(stage0.blocking.length, 0);
    assert.equal(stage0.modelSources.none, true);
    assert.ok(stage0.warnings.some((w) => w.code === 'E-MODEL-NONE'));

    // 5. P2-10: Linux musl（Alpine）明确报 E-LIBC-MUSL，不报命令不存在
    const muslFs = {
      existsSync: (p) => p === '/lib',
      readdirSync: () => ['ld-musl-x86_64.so.1', 'libc.musl-x86_64.so.1'],
    };
    const libc = detectLinuxLibc({
      runCmd: () => ({ ok: false, stdout: '', stderr: 'not found' }),
      fsMod: muslFs,
    });
    assert.equal(libc.family, 'musl');
    const stage0Musl = await runPreflight({
      stage: 0,
      platform: 'linux',
      arch: 'x64',
      homeDir: '/home/demo',
      env: cleanEnv,
      runCmd: () => ({ ok: false, stdout: '', stderr: '' }),
      fsMod: muslFs,
    });
    assert.equal(stage0Musl.ok, false);
    assert.ok(stage0Musl.blocking.some((b) => b.code === 'E-LIBC-MUSL'));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

// ==================== 验收 ③ & ④：自启模板、--refresh-deps、--status 与 uninstall-workbench ====================

test('批 5 验收 ③ & ④：三端自启模板 PATH + 入口守卫 + 转义 + --refresh-deps + --status + uninstall-workbench', async () => {
  // 1. 静态检查三端模板都含 PATH 与入口存在性守卫
  const macTmpl = fs.readFileSync(path.join(HIVE_ROOT, 'templates/autostart/macos-launchagent.plist.tmpl'), 'utf8');
  const linTmpl = fs.readFileSync(path.join(HIVE_ROOT, 'templates/autostart/linux-systemd-user.service.tmpl'), 'utf8');
  const winCmdTmpl = fs.readFileSync(path.join(HIVE_ROOT, 'templates/autostart/windows-start-workbench.cmd.tmpl'), 'utf8');
  const winXmlTmpl = fs.readFileSync(path.join(HIVE_ROOT, 'templates/autostart/windows-scheduled-task.xml.tmpl'), 'utf8');

  assert.ok(macTmpl.includes('<key>PATH</key>') && macTmpl.includes('{{DEP_PATH}}'));
  assert.ok(macTmpl.includes('LimitLoadToSessionType') && macTmpl.includes('Aqua'));
  assert.ok(macTmpl.includes('test -f') && macTmpl.includes('SuccessfulExit'));

  assert.ok(linTmpl.includes('Environment="PATH={{DEP_PATH}}"'));
  assert.ok(linTmpl.includes('ExecCondition=/usr/bin/test -f'));

  assert.ok(winCmdTmpl.includes('if not exist') && winCmdTmpl.includes('set "PATH={{DEP_PATH}};%PATH%"'));
  assert.ok(winXmlTmpl.includes('start-workbench.cmd') && winXmlTmpl.includes('InteractiveToken') && !winXmlTmpl.includes('NT AUTHORITY\\SYSTEM'));

  // 2. 转义测试（中文 + XML 特殊字符 &）
  assert.equal(escapeXml('A&B<C>'), 'A&amp;B&lt;C&gt;');
  assert.equal(quoteSystemd('/home/张三/ai-team'), '"/home/张三/ai-team"');

  const macRendered = renderAutostartFiles({
    dest: '/tmp/张三&研发/workbench',
    port: 8794,
    platform: 'darwin',
    depPath: '/opt/homebrew/bin:/usr/bin',
    homeDir: '/Users/张三',
  });
  assert.ok(macRendered.files[0].content.includes('/tmp/张三&amp;研发/workbench'));
  assert.ok(macRendered.files[0].content.includes('/opt/homebrew/bin:/usr/bin'));

  const linRendered = renderAutostartFiles({
    dest: '/home/张三/workbench',
    port: 8794,
    platform: 'linux',
    depPath: '/usr/local/bin:/usr/bin',
    homeDir: '/home/张三',
  });
  assert.ok(linRendered.files[0].content.includes('ExecStart="'));
  assert.ok(linRendered.files[0].content.includes('Environment="PATH=/usr/local/bin:/usr/bin"'));

  const depPath = buildDepPath({
    nodeBin: '/opt/node/bin/node',
    ffprobe: '/opt/homebrew/bin/ffprobe',
    egoBrowser: '/Users/demo/.local/bin/ego-browser',
    platform: 'darwin',
    homeDir: '/Users/demo',
  });
  assert.ok(depPath.includes('/opt/node/bin'));
  assert.ok(depPath.includes('/opt/homebrew/bin'));
  assert.ok(depPath.includes('/Users/demo/.local/bin'));

  // 3. 完整安装 → --status → --refresh-deps（含重写自启 PATH）→ state-ctl s3-deps → uninstall-workbench
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-b5-auto-'));
  try {
    const fakeAutoDir = path.join(tmp, 'launch-agents');
    const stateFile = path.join(tmp, 'state.json');
    const wbDir = path.join(tmp, 'workbench');
    const testServiceId = `com.local.ai-workbench-unit-${Date.now()}`;

    const installed = await installWorkbench({
      dest: wbDir,
      brand: '测试工作台',
      platforms: 'bilibili,zhihu',
      port: 8796,
      noStart: true,
      autostart: false,
      homeDir: tmp,
    });
    assert.equal(installed.ok, true);
    assert.match(installed.loginUrl, /^http:\/\/127\.0\.0\.1:8796\/\?key=wba_/);

    // 默认 --status：0 个平台可检测、开机自启未配置
    const stBefore = readWorkbenchStatus(wbDir, { homeDir: tmp, autostartDir: fakeAutoDir });
    assert.equal(stBefore.enabledPlatforms.length, 0);
    assert.equal(stBefore.autostartConfigured, false);
    assert.ok(stBefore.lines.some((l) => l.includes('可检测 0 个平台')));
    assert.ok(stBefore.lines.some((l) => l.includes('开机自启：未配置')));

    // 写入自启文件（不注册系统 launchd，纯文件层验证）
    const autoRes = installAutostart({
      target: wbDir,
      port: 8796,
      appId: testServiceId,
      homeDir: tmp,
      autostartDir: fakeAutoDir,
      loadService: false,
    });
    assert.ok(fs.existsSync(autoRes.filePath));
    const plistText = fs.readFileSync(autoRes.filePath, 'utf8');
    assert.ok(plistText.includes('<key>PATH</key>'));
    assert.ok(plistText.includes('test -f'));

    const stAfterAuto = readWorkbenchStatus(wbDir, { homeDir: tmp, autostartDir: fakeAutoDir });
    assert.equal(stAfterAuto.autostartConfigured, true);
    assert.ok(stAfterAuto.lines.some((l) => l.includes('开机自启：已配置')));

    // 删掉 depsRefreshedAt 验证 s3-deps 会被 state-ctl 拒绝，跑完 --refresh-deps 后通过
    const uCfgPath = path.join(wbDir, 'user', 'workbench.json');
    const uCfg = JSON.parse(fs.readFileSync(uCfgPath, 'utf8'));
    delete uCfg.depsRefreshedAt;
    fs.writeFileSync(uCfgPath, JSON.stringify(uCfg, null, 2));

    makeMinimalState(stateFile, ['s0-probe', 's1-install', 's2-workbench'], { workbenchDir: wbDir });
    const s3Fail = runNode('scripts/state-ctl.mjs', ['verify-and-advance', '--step', 's3-deps', '--state-file', stateFile]);
    assert.notEqual(s3Fail.exitCode, 0);

    const refreshed = refreshWorkbenchDeps(wbDir, {
      restart: false,
      homeDir: tmp,
      autostartDir: fakeAutoDir,
      loadService: false,
    });
    assert.equal(refreshed.ok, true);
    assert.equal(refreshed.autostartUpdated, true);
    assert.ok(refreshed.summaryLines[0].startsWith('媒体规格检查：'));

    const s3Pass = runNode('scripts/state-ctl.mjs', ['verify-and-advance', '--step', 's3-deps', '--state-file', stateFile]);
    assert.equal(s3Pass.exitCode, 0);

    // 4. 起一个模拟工作台监听进程在 8796，跑 uninstall-workbench --yes 验证停服 + 放端口 + 删自启 + 改名保数据 + 清 workbenchDir
    const dummyServerPath = path.join(wbDir, 'src', 'server.mjs');
    fs.mkdirSync(path.dirname(dummyServerPath), { recursive: true });
    fs.writeFileSync(
      dummyServerPath,
      `import http from 'node:http';
       const s = http.createServer((req, res) => { res.end('ok'); });
       s.listen(8796, '127.0.0.1', () => console.log('READY'));
       process.on('SIGTERM', () => s.close(() => process.exit(0)));\n`,
      'utf8'
    );
    const child = spawn(process.execPath, [dummyServerPath], { cwd: wbDir, stdio: ['ignore', 'pipe', 'pipe'] });
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 2500);
      child.stdout.on('data', (chunk) => {
        if (String(chunk).includes('READY')) {
          clearTimeout(timer);
          resolve();
        }
      });
    });

    const unRes = await uninstallWorkbench({
      target: wbDir,
      yes: true,
      serviceName: testServiceId,
      autostartDir: fakeAutoDir,
      stateFile,
      homeDir: tmp,
    });
    assert.equal(unRes.ok, true);
    assert.equal(unRes.autostartRemoved, true);
    assert.equal(fs.existsSync(autoRes.filePath), false, '自启文件必须已删除');
    assert.equal(unRes.portReleased, true, '监听端口必须已释放');
    assert.equal(fs.existsSync(wbDir), false, '原路径应已改名');
    assert.ok(fs.existsSync(unRes.renamedPath), '改名后的 -removed-<ts> 目录必须保留');
    assert.ok(fs.existsSync(path.join(unRes.renamedPath, 'user', 'workbench.json')), '用户配置必须完整保留');
    assert.equal(readState(stateFile).workbenchDir, '', 'state.json.workbenchDir 必须已清空');
    assert.match(unRes.manualDeleteHint, /如需彻底删除，请你自己执行：/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ==================== 验收 ⑤：ego-lite 三平台探测 + Windows npm prefix 同步 ====================

test('批 5 验收 ⑤：ego-lite 三平台探测规格（P5）与 Windows npm prefix / 09 分册同步（P7）', () => {
  // Linux 固定 unsupported
  const lin = detectEgoLite({ platform: 'linux' });
  assert.equal(lin.supported, false);
  assert.equal(lin.installed, false);

  // macOS: app bundle 命中（/Applications/ego lite.app）
  const macApp = detectEgoLite({
    platform: 'darwin',
    homeDir: '/Users/demo',
    runCmd: () => ({ ok: false, stdout: '', stderr: '' }),
    fsMod: {
      existsSync: (p) => p === '/Applications/ego lite.app' || p === '/Applications/ego lite.app/Contents/Info.plist',
      readFileSync: () => '<key>CFBundleShortVersionString</key><string>1.2.3</string>',
    },
  });
  assert.equal(macApp.supported, true);
  assert.equal(macApp.installed, true);
  assert.equal(macApp.via, 'app');
  assert.equal(macApp.version, '1.2.3');

  // Windows: winget 命中 CitroLabs.EgoLite
  const winWg = detectEgoLite({
    platform: 'win32',
    runCmd: (bin, args) => {
      if (bin === 'winget' && args.includes('CitroLabs.EgoLite')) {
        return { ok: true, stdout: 'ego lite  CitroLabs.EgoLite  0.9.1', stderr: '' };
      }
      return { ok: false, stdout: '', stderr: '' };
    },
    fsMod: { existsSync: () => false },
  });
  assert.equal(winWg.supported, true);
  assert.equal(winWg.installed, true);
  assert.equal(winWg.via, 'winget');

  // 核验 probe.sh / probe.ps1 已废除旧判据并启用新规格
  const probeSh = fs.readFileSync(path.join(HIVE_ROOT, 'scripts/probe.sh'), 'utf8');
  assert.ok(probeSh.includes('ego-browser') && probeSh.includes('/Applications/ego lite.app'));
  assert.ok(!probeSh.includes('ego-lite.app') && !probeSh.includes('Ego Lite.app'));

  const probePs1 = fs.readFileSync(path.join(HIVE_ROOT, 'scripts/probe.ps1'), 'utf8');
  assert.ok(probePs1.includes('ego-browser') && probePs1.includes('CitroLabs.EgoLite'));
  assert.ok(!probePs1.includes('ego-lite.exe'));

  // 核验 dev-env-setup.ps1 与 09 分册补齐 npm prefix 和用户级 Path
  const devSetup = fs.readFileSync(path.join(HIVE_ROOT, 'scripts/dev-env-setup.ps1'), 'utf8');
  assert.ok(devSetup.includes('config set prefix') && devSetup.includes("GetEnvironmentVariable(\"Path\", \"User\")"));
  assert.ok(devSetup.includes('npm config delete prefix'));

  const ops09 = fs.readFileSync(path.join(HIVE_ROOT, 'references/09-windows-linux-ops-guide.md'), 'utf8');
  assert.ok(ops09.includes('npm config set prefix') && ops09.includes('dsh.cmd') && ops09.includes('npm config delete prefix'));
});

// ==================== 验收 ⑥：v11 无外置存储单机闭环全链路（§18.6） ====================

test('批 5 验收 ⑥：preflight 0..7 零外置盘词 + 无 restic 本机备份恢复 + 本机 restic 演练 + 健康巡检 + 静态洁净度', async () => {
  // 1. 遍历 preflight --stage 0..7 --json，断言对 NAS/外置存储相关词零命中（避开 homeHasNonAscii 里的 nAs 子串误匹配）
  const forbiddenPreflightRe = /(?:^|[^a-zA-Z])(?:nas|smb|nfs)(?:$|[^a-zA-Z])|external[_-]?drive|removable|webdav|cold[_-]?backup|外接盘|外置盘|外置存储/i;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-b5-local-'));
  try {
    const fullState = path.join(tmp, 'full-state.json');
    makeMinimalState(fullState, ['s0-probe', 's1-install', 's2-workbench', 's3-deps', 's5-team', 's6-verify'], {
      skippedSteps: ['s4-xpan'],
    });
    for (let s = 0; s <= 7; s += 1) {
      const out = await runPreflight({
        stage: s,
        stateFile: fullState,
        homeDir: tmp,
        checkNetwork: async () => ({ npm: true, github: true, outbound: true }),
      });
      const serialized = JSON.stringify(out);
      assert.equal(forbiddenPreflightRe.test(serialized), false, `preflight --stage ${s} 不得出现外置存储词：${serialized}`);
    }

    // 2. 无外置存储 + 无 restic 纯单机安装、备份与恢复全链路
    const fakeHome = path.join(tmp, 'solo-home');
    const fakeDsh = path.join(fakeHome, '.dsh');
    fs.mkdirSync(path.join(fakeDsh, 'bot', 'workspace'), { recursive: true });
    fs.writeFileSync(path.join(fakeDsh, 'config.json'), '{"hello":"solo-user"}\n', 'utf8');
    fs.writeFileSync(path.join(fakeDsh, 'bot', 'workspace', 'memory.md'), '# 本机记忆测试\n一切都在本机\n', 'utf8');

    // 构造不含 restic 的最小 PATH（确保不命中 /opt/homebrew/bin/restic）
    const noResticEnv = {
      HOME: fakeHome,
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    };

    // 2a. 新装未开启定时备份、无备份日志时跑 dsh-health-check.sh → 退出 0 且无 health-alert.txt
    const hcBefore = runBash('scripts/dsh-health-check.sh', { env: noResticEnv });
    assert.equal(hcBefore.exitCode, 0, `未开定时备份健康巡检应退出 0，实得 stderr=${hcBefore.stderr}`);
    assert.equal(fs.existsSync(path.join(fakeDsh, 'bot', 'workspace', 'health-alert.txt')), false);

    // 2b. 不设 BACKUP_DEST / RESTIC_REPO / SMB_URL 直接跑 dsh-state-backup.sh
    const bkRes = runBash('scripts/dsh-state-backup.sh', { env: noResticEnv });
    assert.equal(bkRes.exitCode, 0, `无参本机 tar.gz 备份应退出 0，实得 stderr=${bkRes.stderr}`);

    const backupRoot = path.join(fakeHome, '.dsbot-hive', 'backups');
    assert.ok(fs.existsSync(backupRoot));
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(backupRoot).mode & 0o777, 0o700, '本机备份根权限应为 0700');
    }
    const tarDir = path.join(backupRoot, 'dsh-state-backup');
    const archives = fs.readdirSync(tarDir).filter((f) => f.endsWith('.tar.gz'));
    assert.equal(archives.length, 1);
    const archivePath = path.join(tarDir, archives[0]);
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(archivePath).mode & 0o777, 0o600, 'tar.gz 归档权限应为 0600');
    }

    // 解压核对可读且无递归 backups/
    const restoreDir = path.join(tmp, 'restore-tar');
    fs.mkdirSync(restoreDir, { recursive: true });
    execFileSync('tar', ['-xzf', archivePath, '-C', restoreDir]);
    assert.equal(fs.readFileSync(path.join(restoreDir, '.dsh', 'config.json'), 'utf8'), '{"hello":"solo-user"}\n');
    assert.ok(fs.readFileSync(path.join(restoreDir, '.dsh', 'bot', 'workspace', 'memory.md'), 'utf8').includes('一切都在本机'));

    // 2c. 防自包含递归验证：即使 BACKUP_DEST 指向 DSH_HOME 子目录也不递归打包自身
    const nestedBk = path.join(fakeDsh, 'nested-backups');
    const nestedRes = runBash('scripts/dsh-state-backup.sh', {
      env: { ...noResticEnv, BACKUP_DEST: nestedBk },
    });
    assert.equal(nestedRes.exitCode, 0);
    const nestedTar = fs.readdirSync(path.join(nestedBk, 'dsh-state-backup')).find((f) => f.endsWith('.tar.gz'));
    const tarListing = execFileSync('tar', ['-tzf', path.join(nestedBk, 'dsh-state-backup', nestedTar)], { encoding: 'utf8' });
    assert.ok(!tarListing.includes('nested-backups'), '归档内部不得包含备份目录自身');

    // 2d. 刚完成一次本机备份后跑 dsh-health-check.sh → 退出 0 且无 health-alert.txt
    const hcAfter = runBash('scripts/dsh-health-check.sh', { env: noResticEnv });
    assert.equal(hcAfter.exitCode, 0);
    assert.equal(fs.existsSync(path.join(fakeDsh, 'bot', 'workspace', 'health-alert.txt')), false);

    // 3. 无外置存储 + 本机目录 restic 加密备份与恢复演练（主机已装 restic 时必跑）
    let resticBin = '';
    for (const cand of ['/opt/homebrew/bin/restic', '/usr/local/bin/restic', '/usr/bin/restic']) {
      if (fs.existsSync(cand)) {
        resticBin = cand;
        break;
      }
    }
    if (resticBin) {
      const resticRepo = path.join(backupRoot, 'restic-repo');
      const pwCmd = 'echo test-local-restic-passphrase';
      const resticEnv = {
        ...process.env,
        HOME: fakeHome,
        BACKUP_DEST: backupRoot,
        RESTIC_REPO: resticRepo,
        RESTIC_PWCMD: pwCmd,
      };
      execFileSync(resticBin, ['init', '--repo', resticRepo, '--password-command', pwCmd], { env: resticEnv, stdio: 'pipe' });
      const rBk = runBash('scripts/dsh-state-backup.sh', { env: resticEnv });
      assert.equal(rBk.exitCode, 0, '本机目录 restic 备份应退出 0');
      const snaps = execFileSync(resticBin, ['snapshots', '--repo', resticRepo, '--password-command', pwCmd, '--json'], {
        env: resticEnv,
        encoding: 'utf8',
      });
      assert.ok(JSON.parse(snaps).length >= 1, 'restic 应至少生成 1 个快照');
      const resticRestoreDir = path.join(tmp, 'restore-restic');
      fs.mkdirSync(resticRestoreDir, { recursive: true });
      execFileSync(
        resticBin,
        ['restore', 'latest', '--target', resticRestoreDir, '--repo', resticRepo, '--password-command', pwCmd],
        { env: resticEnv, stdio: 'pipe' }
      );
      const restoredMem = path.join(resticRestoreDir, fakeDsh.replace(/^\//, ''), 'bot', 'workspace', 'memory.md');
      assert.equal(
        fs.readFileSync(restoredMem, 'utf8'),
        fs.readFileSync(path.join(fakeDsh, 'bot', 'workspace', 'memory.md'), 'utf8'),
        'restic 还原文件内容必须与源目录逐字节一致'
      );
    }

    // 4. 文档与脚本静态洁净度核验（§18.6 #4）
    const scanFiles = [
      'references/04b-obsidian-dirs-and-clipper.md',
      'references/04c-kb-tiers-and-cold-backup.md',
      'references/18-install-v2-stages.md',
      'references/18a-prompt-stage1.md',
      'references/18b-prompt-stage2.md',
      'references/19-self-heal.md',
      'references/20-update-prompt.md',
      'README.md',
      'README.en.md',
      'README.ja.md',
      'README.ko.md',
      'SKILL.md',
      'templates/vault-skeleton/00. 顶层：索引与导航.md',
      'templates/vault-skeleton/.gitignore',
      'templates/private-vault-skeleton/00. 顶层：私密库索引.md',
      'scripts/dsh-state-backup.sh',
      'scripts/dsh-health-check.sh',
    ];
    const forbiddenLegacyRe = /未设置 BACKUP_DEST.*跳过|\\\\NAS\\|缺一样都算没做防灾|要不要外接盘/;
    const b64 = (s) => Buffer.from(s, 'base64').toString('utf8');
    const forbiddenBrandRe = new RegExp(
      [
        '群晖', 'Synology', '威联通', 'QNAP', '极空间', '绿联NAS', '铁威马',
        b64('5oeS54yr5b6u5pyN'),
        'Obsidian Sync', 'iCloud', 'OneDrive', 'Dropbox', '坚果云', 'Nutstore',
      ].join('|'),
      'i'
    );
    const forbiddenDshWebRe = /dsh web|dsh-web|dshweb/i;

    for (const rel of scanFiles) {
      const content = fs.readFileSync(path.join(HIVE_ROOT, rel), 'utf8');
      assert.equal(forbiddenLegacyRe.test(content), false, `${rel} 命中旧版强制外置存储禁句`);
      assert.equal(forbiddenBrandRe.test(content), false, `${rel} 命中具体存储或商业网盘品牌词`);
      if (rel.endsWith('.md')) {
        assert.equal(forbiddenDshWebRe.test(content), false, `${rel} 不得重新引入 dsh web`);
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
