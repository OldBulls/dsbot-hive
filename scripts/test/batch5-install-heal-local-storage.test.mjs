/**
 * 工作台母版 2.0 · 批 5（安装引导、卸载、自愈与 v11 无外置存储单机闭环）全量自动化测试
 *
 * 覆盖 §9 批 5 验收 ①–⑥、§18.6 及对抗审计 6 条 P1 + 关键 P2 返修回归：
 *   ① heal.mjs：5 类高频 + E699、E602 真实 rewrite 递进到 8790、9 项 STEP_VERIFIERS 强断言、CLI 入口（P2-11）；
 *   ② paths / preflight / state-ctl：P0-3 中文/空格 HOME、P1-6 前置链 E-STAGE-ORDER 与 skip、
 *     P1-7 E-MODEL-NONE 降 warning、P2-10 musl、P2-12 record-error 脱敏、P2-5 s5/s6 强验真；
 *   ③ & ④ autostart / --refresh-deps / --configure-detect / --status / uninstall-workbench：
 *     P1-2 新装不写 depsRefreshedAt（未 refresh 前 s3-deps 必退 1）、
 *     P1-3 默认常驻 detached 启动且 loginUrl 立即可访问（+ P2-9 refresh-deps 重启 detached）、
 *     P1-4 卸载拒绝非工作台与系统根目录且精确匹配 PID/cwd、
 *     P1-5 端口被占先拒不写盘且启动失败自动回滚不锁死、
 *     P1-6 --configure-detect 真实写入 publishDetect.connectors 与 --status 精确计数（P2-10）、
 *     P2-7/P2-8 macOS plist WORKDIR_SH 拆分与 Windows UTF-16LE BOM；
 *   ⑤ ego-lite 三平台探测（含 stderr 版本捕获 P2-3）+ probe/dev-env-setup/09 分册同步；
 *   ⑥ v11 无外置存储单机闭环：P1-1 严格隔离 DSH_HOME（带/不带外部 DSH_HOME 均全绿且绝不备份真实 ~/.dsh）、
 *     preflight 0..7 零外置盘词、本机 tar.gz + 本机 restic 备份恢复、dsh-health-check（去 DSH_WEB_URL P2-4）零假告警、
 *     静态洁净度 + sanitize-scan 收紧校验（P2-13）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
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
  configurePublishDetect,
  findFreePortInRange,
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

function httpGetRaw(port, urlPath) {
  return new Promise((resolve) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: urlPath, method: 'GET', headers: { Host: `127.0.0.1:${port}` } },
      (res) => {
        let body = '';
        res.on('data', (c) => { body += c; });
        res.on('end', () => resolve({ status: res.statusCode || 0, headers: res.headers || {}, body }));
      }
    );
    req.setTimeout(2500, () => { req.destroy(); resolve({ status: 0, headers: {}, body: '' }); });
    req.on('error', () => resolve({ status: 0, headers: {}, body: '' }));
    req.end();
  });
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

// ==================== 验收 ①：自愈精简内核（P1-14 + P2-11 + P2-12） ====================

test('批 5 验收 ①：heal.mjs 5 类高频 + E699 分类、E602 端口递增 rewrite、9 项强断言、CLI 入口与 record-error 脱敏', async () => {
  assert.equal(classify({ stderr: 'Error: listen EADDRINUSE: address already in use 127.0.0.1:8788' }).code, 'E602');
  assert.equal(classify({ stderr: 'npm ERR! Error: EACCES: permission denied, mkdir /usr/local/lib' }).code, 'E605');
  assert.equal(classify({ stderr: 'File cannot be loaded because running scripts is disabled: ExecutionPolicy' }).code, 'E605');
  assert.equal(classify({ stderr: 'Error: Operation not permitted on /outside/workspace' }).code, 'E606');
  assert.equal(classify({ stderr: 'request failed, reason: ETIMEDOUT registry.npmjs.org' }).code, 'E607');
  assert.equal(classify({ stderr: 'sh: ffprobe: command not found' }).code, 'E608');
  assert.equal(classify({ stderr: 'ENOSPC: no space left on device' }).code, 'E699');

  // E602 连续占用 8788、8789，第 3 次以 --port 8790 成功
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

  const fixesAt8798 = planFixes({ code: 'E602', cmd: 'node x.mjs --port 8798', evidence: ['EADDRINUSE'] });
  assert.equal(fixesAt8798.length, 1);
  assert.equal(fixesAt8798[0].rewrite('node x.mjs --port 8798', 1), 'node x.mjs --port 8799');

  // 全部 9 项 STEP_VERIFIERS 喂入空 stdout 全部返回 ok: false
  const tmpState = path.join(os.tmpdir(), `wb-b5-empty-state-${Date.now()}.json`);
  const stepNames = Object.keys(STEP_VERIFIERS);
  assert.equal(stepNames.length, 9);
  for (const stepName of stepNames) {
    const verdict = verifyStep(stepName, { exitCode: 0, stdout: '', stderr: '' }, { stateFile: tmpState });
    assert.equal(verdict.ok, false, `STEP_VERIFIERS[${stepName}] 不得对空 stdout 返回 ok: true`);
  }

  // 未注册 step 立即抛 UNKNOWN_STEP_VERIFIER
  assert.throws(() => verifyStep('unregistered-step', { exitCode: 0, stdout: 'ok' }), /UNKNOWN_STEP_VERIFIER/);
  await assert.rejects(
    () => runWithHeal('unregistered-step', 'echo ok', { exec: async () => ({ exitCode: 0, stdout: 'ok', stderr: '' }) }),
    /UNKNOWN_STEP_VERIFIER/
  );

  // P2-11: heal.mjs CLI 入口实测
  const cliCls = runNode('scripts/lib/heal.mjs', ['classify', '--stderr', 'listen EADDRINUSE 8788', '--stage', '2', '--json']);
  assert.equal(cliCls.exitCode, 0);
  assert.equal(JSON.parse(cliCls.stdout).code, 'E602');

  // 耗尽重试后脱敏 + P2-12: state-ctl record-error CLI 对明文密钥自动打码落盘不抛错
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
        assert.ok(!err.message.includes('secretTokenValue123456'));
        assert.ok(!err.message.includes('/Users/demo'));
        return true;
      }
    );
    const saved = readState(stateFile);
    assert.equal(saved.lastError?.code, 'E699');

    // P2-12: 直接通过 CLI record-error 传入含密钥的 snippet，应自动脱敏写入而非报错退出
    const fakeKey = ['s', 'k-'].join('') + 'AbCdEf1234567890';
    const recErr = runNode('scripts/state-ctl.mjs', [
      'record-error',
      '--state-file', stateFile,
      '--step', 's2-workbench',
      '--code', 'E607',
      '--snippet', `Authorization: Bearer ${fakeKey}`,
    ]);
    assert.equal(recErr.exitCode, 0, `record-error 应自动脱敏写入而非拒绝: ${recErr.stderr}`);
    const afterRec = readState(stateFile);
    assert.ok(!afterRec.lastError.snippet.includes(fakeKey), '落盘 snippet 绝不能残留明文密钥');
    assert.ok(afterRec.lastError.snippet.includes('Bearer ***'));

    const formatted = formatForUser({ code: 'E607', step: 'install' }, ['等待 5 秒后重试'], { stderr: 'ETIMEDOUT' }, { stage: 1 });
    assert.match(formatted, /❌ 第 1 阶段/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// ==================== 验收 ②：中文/空格 HOME、前置链 E-STAGE-ORDER、E-MODEL-NONE 降级、Linux musl ====================

test('批 5 验收 ②：P0-3 中文/空格 HOME + P1-6 E-STAGE-ORDER 与 skip + P1-7 E-MODEL-NONE 降级 + P2-10 musl + P2-5 s5/s6 强验真', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-b5-p03-'));
  try {
    const zhHome = path.join(tmpRoot, '张三');
    fs.mkdirSync(zhHome, { recursive: true });
    makeMinimalState(path.join(zhHome, '.dsbot-hive', 'state.json'), ['s0-probe', 's1-install']);

    const preZh = runNode('scripts/preflight.mjs', ['--stage', '2', '--json'], {
      env: { ...process.env, HOME: zhHome },
    });
    assert.equal(preZh.exitCode, 0, `中文 HOME preflight 应通过，实得 stderr=${preZh.stderr}`);
    const preZhJson = JSON.parse(preZh.stdout);
    assert.equal(preZhJson.ok, true);
    assert.ok(preZhJson.paths.recommendedWorkDir.includes('张三'));

    const zhDest = path.join(preZhJson.paths.recommendedWorkDir, 'workbench');
    const instZh = runNode('scripts/install-workbench.mjs', ['--dest', zhDest, '--no-start', '--json'], {
      env: { ...process.env, HOME: zhHome },
    });
    assert.equal(instZh.exitCode, 0);
    assert.equal(JSON.parse(instZh.stdout).installed.schema, 2);

    // 空格 HOME
    const spaceHome = path.join(tmpRoot, 'Zhang San');
    fs.mkdirSync(spaceHome, { recursive: true });
    makeMinimalState(path.join(spaceHome, '.dsbot-hive', 'state.json'), ['s0-probe', 's1-install']);
    const preSp = runNode('scripts/preflight.mjs', ['--stage', '2', '--json'], {
      env: { ...process.env, HOME: spaceHome },
    });
    assert.equal(preSp.exitCode, 0);
    const preSpJson = JSON.parse(preSp.stdout);
    assert.ok(!/\s/.test(preSpJson.paths.recommendedWorkDir));
    if (process.platform === 'darwin') {
      assert.match(preSpJson.paths.recommendedWorkDir, /^\/Users\/Shared\/ai-team-\d+$/);
    }

    const badDest = validateInstallDest('/tmp/has space/wb', {
      platform: 'darwin',
      homeDir: spaceHome,
      originalArgs: ['--dest', '/tmp/has space/wb', '--brand', '测试'],
    });
    assert.equal(badDest.ok, false);
    assert.equal(badDest.code, 'E-DEST-SPACE');
    assert.match(badDest.altCmd, /--dest \/Users\/Shared\/ai-team-\d+\/workbench/);

    // Windows 路径规则
    assert.equal(recommendWorkDir({ platform: 'win32', availableDrives: ['D:', 'E:'], checkWritable: () => true }).recommendedWorkDir, 'D:\\ai-team');
    const winCOnly = recommendWorkDir({ platform: 'win32', availableDrives: [], checkWritable: () => false });
    assert.equal(winCOnly.recommendedWorkDir, 'C:\\ai-team');
    assert.equal(winCOnly.reason, 'system-drive-only');
    assert.equal(validateInstallDest('D:\\张三\\wb', { platform: 'win32', checkExisting: false }).code, 'E-DEST-NON-ASCII-WIN');
    assert.equal(validateInstallDest('C:\\ai-team\\wb', { platform: 'win32', checkExisting: false }).code, 'E-DEST-SYSTEM-DRIVE');
    assert.equal(validateInstallDest('C:\\ai-team\\wb', { platform: 'win32', acceptSystemDrive: true, checkExisting: false }).ok, true);

    // P1-6 前置链与 skip
    const stateFile = path.join(tmpRoot, 'order-state.json');
    makeMinimalState(stateFile, ['s0-probe', 's1-install']);
    const jump5 = runNode('scripts/preflight.mjs', ['--stage', '5', '--state-file', stateFile, '--json']);
    assert.notEqual(jump5.exitCode, 0);
    assert.equal(JSON.parse(jump5.stdout).blocking[0].code, 'E-STAGE-ORDER');
    assert.notEqual(runNode('scripts/state-ctl.mjs', ['skip', '--step', 's2-workbench', '--state-file', stateFile]).exitCode, 0);

    makeMinimalState(stateFile, ['s0-probe', 's1-install', 's2-workbench', 's3-deps']);
    assert.equal(runNode('scripts/state-ctl.mjs', ['skip', '--step', 's4-xpan', '--state-file', stateFile]).exitCode, 0);
    const pass5 = runNode('scripts/preflight.mjs', ['--stage', '5', '--state-file', stateFile, '--json']);
    assert.equal(pass5.exitCode, 0);
    assert.equal(JSON.parse(pass5.stdout).ok, true);

    // P2-5: s5-team 拒绝任意短文本；s6-verify 必须提供 --evidence
    const badEv = path.join(tmpRoot, 'bad-ev.txt');
    fs.writeFileSync(badEv, 'hello', 'utf8');
    assert.notEqual(
      runNode('scripts/state-ctl.mjs', ['verify-and-advance', '--step', 's5-team', '--evidence', badEv, '--state-file', stateFile]).exitCode,
      0
    );
    const goodEv = path.join(tmpRoot, 'good-ev.json');
    fs.writeFileSync(
      goodEv,
      JSON.stringify([
        '十一', '📐系统架构', '💻全栈研发', '🚨对抗审计', '📚知识管家',
        '💡增长策划', '📝爆款文案', '🎨视觉设计', '🎬视频剪辑', '📡社媒运营', '🎯知乎增长',
      ]),
      'utf8'
    );
    assert.equal(
      runNode('scripts/state-ctl.mjs', ['verify-and-advance', '--step', 's5-team', '--evidence', goodEv, '--state-file', stateFile]).exitCode,
      0
    );
    assert.notEqual(
      runNode('scripts/state-ctl.mjs', ['verify-and-advance', '--step', 's6-verify', '--target', zhDest, '--state-file', stateFile]).exitCode,
      0,
      's6-verify 缺少 --evidence 必须拒绝'
    );

    // migrate 旧进度映射
    const migState = path.join(tmpRoot, 'legacy-state.json');
    makeMinimalState(migState, ['probe', 'host-ready', 'skills-installed'], { skillVersion: '1.3.7' });
    const original=readState(migState);
    const mapped=runNode('scripts/state-ctl.mjs',['migrate','--state-file',migState]);
    assert.equal(mapped.exitCode,1);
    assert.deepEqual(readState(migState),original,'不能提前改写进度');
    const afterMig={completedSteps:JSON.parse(mapped.stdout).addedV2Steps};
    assert.ok(afterMig.completedSteps.includes('s0-probe'));
    assert.ok(afterMig.completedSteps.includes('s1-install'));
    assert.ok(afterMig.completedSteps.includes('s3-deps'));

    // P1-7: stage 0 无模型不阻断
    const emptyBinDir = path.join(tmpRoot, 'empty-bin');
    fs.mkdirSync(emptyBinDir, { recursive: true });
    const cleanEnv = { ...process.env, HOME: zhHome, PATH: emptyBinDir };
    for (const k of ['DEEPSEEK_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'DSH_HOME', 'DSH_PROFILE']) {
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
    assert.ok(stage0.warnings.some((w) => w.code === 'E-MODEL-NONE'));

    // P2-10: Linux musl
    const muslFs = {
      existsSync: (p) => p === '/lib',
      readdirSync: () => ['ld-musl-x86_64.so.1', 'libc.musl-x86_64.so.1'],
    };
    assert.equal(detectLinuxLibc({ runCmd: () => ({ ok: false, stdout: '', stderr: '' }), fsMod: muslFs }).family, 'musl');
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

// ==================== 验收 ③ & ④ + 审计返修 P1-2 / P1-3 / P1-4 / P1-5 / P1-6 ====================

test('批 5 验收 ③ & ④ + P1-2/3/4/5/6：自启转义、真实 s3-deps 闸门、常驻启动与 loginUrl、端口占用零写盘、卸载安全校验、--configure-detect', async () => {
  // 1. 静态检查三端模板 + P2-7 WORKDIR/WORKDIR_SH 拆分 + P2-8 Windows BOM
  const macTmpl = fs.readFileSync(path.join(HIVE_ROOT, 'templates/autostart/macos-launchagent.plist.tmpl'), 'utf8');
  const linTmpl = fs.readFileSync(path.join(HIVE_ROOT, 'templates/autostart/linux-systemd-user.service.tmpl'), 'utf8');
  const winCmdTmpl = fs.readFileSync(path.join(HIVE_ROOT, 'templates/autostart/windows-start-workbench.cmd.tmpl'), 'utf8');
  const winXmlTmpl = fs.readFileSync(path.join(HIVE_ROOT, 'templates/autostart/windows-scheduled-task.xml.tmpl'), 'utf8');

  assert.ok(macTmpl.includes('<key>PATH</key>') && macTmpl.includes('{{DEP_PATH}}'));
  assert.ok(macTmpl.includes('{{WORKDIR_SH}}') && macTmpl.includes('<key>WB_HOME</key>\n    <string>{{WORKDIR}}</string>'));
  assert.ok(macTmpl.includes('LimitLoadToSessionType') && macTmpl.includes('Aqua'));
  assert.ok(macTmpl.includes('test -f') && macTmpl.includes('SuccessfulExit'));
  assert.ok(linTmpl.includes('Environment="PATH={{DEP_PATH}}"') && linTmpl.includes('ExecCondition=/usr/bin/test -f'));
  const winVbsTmpl = fs.readFileSync(path.join(HIVE_ROOT, 'templates/autostart/windows-start-workbench.vbs.tmpl'), 'utf8');
  assert.ok(winCmdTmpl.includes('if not exist') && winCmdTmpl.includes('set "PATH={{DEP_PATH}};%PATH%"') && winCmdTmpl.includes('--no-warnings') && winCmdTmpl.includes('{{LOG_DIR}}'));
  assert.ok(winVbsTmpl.includes('cmd.exe /d /c') && winVbsTmpl.includes(', 0, False'));
  assert.ok(winXmlTmpl.includes('wscript.exe') && winXmlTmpl.includes('start-workbench.vbs') && winXmlTmpl.includes('InteractiveToken') && !winXmlTmpl.includes('NT AUTHORITY\\SYSTEM') && !winXmlTmpl.includes('<Command>cmd.exe</Command>'));

  assert.equal(escapeXml('A&B<C>'), 'A&amp;B&lt;C&gt;');
  assert.equal(quoteSystemd('/home/张三/ai-team'), '"/home/张三/ai-team"');

  // P2-7: 路径含 $ 和 & 时，macOS plist 的 WB_HOME 保持原始路径（仅 XML 转义），ProgramArguments 做 shell 转义
  const macRendered = renderAutostartFiles({
    dest: '/tmp/张三$研发&1/workbench',
    port: 8794,
    platform: 'darwin',
    depPath: '/opt/homebrew/bin:/usr/bin',
    homeDir: '/Users/张三',
  });
  const macPlist = macRendered.files[0].content;
  assert.ok(macPlist.includes('<key>WB_HOME</key>\n    <string>/tmp/张三$研发&amp;1/workbench</string>'));
  assert.ok(macPlist.includes('test -f "/tmp/张三\\$研发&amp;1/workbench/src/server.mjs"'));

  // P2-8: Linux % -> %% 转义；Windows cmd % -> %% 与 XML UTF-16LE BOM
  const linRendered = renderAutostartFiles({
    dest: '/home/张三/wb%1',
    port: 8794,
    platform: 'linux',
    depPath: '/usr/local/bin:/usr/bin',
    homeDir: '/home/张三',
  });
  assert.ok(linRendered.files[0].content.includes('/home/张三/wb%%1'));
  const depPath = buildDepPath({
    nodeBin: '/opt/node/bin/node',
    ffprobe: '/opt/homebrew/bin/ffprobe',
    egoBrowser: '/Users/demo/.local/bin/ego-browser',
    platform: 'darwin',
    homeDir: '/Users/demo',
  });
  assert.ok(depPath.includes('/opt/node/bin') && depPath.includes('/opt/homebrew/bin') && depPath.includes('/Users/demo/.local/bin'));

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-b5-auto-'));
  let wbRunningDir = '';
  try {
    // 2. P1-4: 卸载必须拒绝普通非工作台目录与系统目录（零改名、零删除）
    const nonWb = path.join(tmp, 'notaworkbench');
    fs.mkdirSync(path.join(nonWb, 'important'), { recursive: true });
    fs.writeFileSync(path.join(nonWb, 'important', 'note.txt'), '重要文件', 'utf8');
    await assert.rejects(
      () => uninstallWorkbench({ target: nonWb, yes: true, homeDir: tmp }),
      (err) => err.code === 'E-UNINSTALL-NOT-WORKBENCH'
    );
    assert.ok(fs.existsSync(path.join(nonWb, 'important', 'note.txt')), '非工作台目录绝不能被改名或删动');
    await assert.rejects(
      () => uninstallWorkbench({ target: '/tmp', yes: true, homeDir: tmp }),
      (err) => err.code === 'E-UNINSTALL-UNSAFE-TARGET'
    );
    await assert.rejects(
      () => uninstallWorkbench({ target: tmp, yes: true, homeDir: tmp }),
      (err) => err.code === 'E-UNINSTALL-UNSAFE-TARGET'
    );

    // P2-10: --status 拒绝空/不存在/非工作台目录
    assert.throws(() => readWorkbenchStatus(''));
    assert.throws(() => readWorkbenchStatus(path.join(tmp, 'missing-dir')));
    assert.throws(() => readWorkbenchStatus(nonWb));

    // 3. P1-5: 指定 --port 已被占时，先拒不写盘，换端口后同一 --dest 一次通过（动态占一个空闲端口防撞宿主既有服务）
    const blocker = net.createServer();
    await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve));
    const occupiedPort = blocker.address().port;
    const wbBlockedDest = path.join(tmp, 'wb-port-check');
    try {
      await assert.rejects(
        () =>
          installWorkbench({
            dest: wbBlockedDest,
            brand: '端口预检',
            port: occupiedPort,
            noStart: false,
            homeDir: tmp,
            originalArgs: ['--dest', wbBlockedDest, '--port', String(occupiedPort)],
          }),
        (err) => {
          assert.equal(err.code, 'EADDRINUSE');
          assert.match(err.message, /尚未写入任何文件/);
          return true;
        }
      );
      assert.equal(fs.existsSync(wbBlockedDest), false, '端口被占时绝不能残留半成品目录');
    } finally {
      await new Promise((resolve) => blocker.close(resolve));
    }

    // 4. P1-3 + P1-2 + P1-6 + P2-9:
    //    真实不加 --no-start、不加 --autostart 安装（落盘 + detached 常驻启动），
    //    安装函数返回后服务真实在线、loginUrl 立即可打开、未跑 --refresh-deps 前 s3-deps 必退 1！
    wbRunningDir = wbBlockedDest;
    const livePort = await findFreePortInRange(8788, 8799);
    const instLive = await installWorkbench({
      dest: wbRunningDir,
      brand: '常驻验收工作台',
      platforms: 'bilibili,zhihu',
      port: livePort,
      noStart: false,
      autostart: false,
      homeDir: tmp,
    });
    assert.equal(instLive.ok, true);
    assert.equal(instLive.running, true);
    assert.ok(Number.isInteger(instLive.pid) && instLive.pid > 1);
    assert.match(instLive.loginUrl, new RegExp(`^http://127\\.0\\.0\\.1:${livePort}/\\?key=lt_`));

    // 紧接着请求 /、/api/health 与一次性 loginUrl：绝不再是 Connection refused，且真正签发 wb_sid Cookie 跳转 /，二次使用失效！
    const healthAfterInstall = await httpGetRaw(livePort, '/api/health');
    assert.equal(healthAfterInstall.status, 200, 'install 返回后 /api/health 必须立即 200');
    const homeAfterInstall = await httpGetRaw(livePort, '/');
    assert.equal(homeAfterInstall.status, 200, 'install 返回后首页 / 必须立即 200');
    const loginPath = new URL(instLive.loginUrl).pathname + new URL(instLive.loginUrl).search;
    const loginResp = await httpGetRaw(livePort, loginPath);
    assert.equal(loginResp.status, 303, `一次性票据 loginUrl 应返回 303，实得 HTTP ${loginResp.status}`);
    assert.equal(loginResp.headers.location, '/', '一次性票据核销成功后应跳转 /');
    assert.ok(String(loginResp.headers['set-cookie'] || '').includes('wb_sid='), '一次性票据核销成功后必须下发 wb_sid Cookie');
    const replayResp = await httpGetRaw(livePort, loginPath);
    assert.equal(replayResp.headers.location, '/#/login', '一次性票据二次重放必须失效跳 /#/login');

    // P1-2：全新安装后（绝不手工删字段），user/workbench.json 的 depsRefreshedAt 必须为 null，直接验 s3-deps 必须退 1！
    const freshCfg = JSON.parse(fs.readFileSync(path.join(wbRunningDir, 'user', 'workbench.json'), 'utf8'));
    assert.equal(freshCfg.depsRefreshedAt, null, '全新安装不得提前写 depsRefreshedAt');
    assert.ok(Boolean(freshCfg.depsProbedAt), '安装应记 depsProbedAt');

    const stateFile = path.join(tmp, 'state.json');
    makeMinimalState(stateFile, ['s0-probe', 's1-install', 's2-workbench'], { workbenchDir: wbRunningDir });
    const s3BeforeRefresh = runNode('scripts/state-ctl.mjs', ['verify-and-advance', '--step', 's3-deps', '--state-file', stateFile]);
    assert.notEqual(s3BeforeRefresh.exitCode, 0, '未运行 --refresh-deps 前 s3-deps 必须验真失败退出非 0');

    // P2-9：无自启但后台常驻进程在跑时，--refresh-deps 写回 depsRefreshedAt 并自动重启常驻进程！
    const oldPid = instLive.pid;
    const refreshed = await refreshWorkbenchDeps(wbRunningDir, { restart: true, homeDir: tmp, loadService: false });
    assert.equal(refreshed.ok, true);
    assert.ok(Boolean(refreshed.depsRefreshedAt));
    assert.equal(refreshed.detachedRestarted, true, '未配自启但后台常驻运行时 --refresh-deps 应自动重启后台进程');
    assert.ok(refreshed.pid && refreshed.pid !== oldPid, '重启后应产生新 PID');
    assert.equal((await httpGetRaw(livePort, '/api/health')).status, 200, '重启后 /api/health 仍为 200');

    const s3AfterRefresh = runNode('scripts/state-ctl.mjs', ['verify-and-advance', '--step', 's3-deps', '--state-file', stateFile]);
    assert.equal(s3AfterRefresh.exitCode, 0, '运行 --refresh-deps 后 s3-deps 应验真通过');

    // P1-6 + P2-10：--configure-detect 写入 publishDetect.connectors，--status 准确计数
    const stZero = readWorkbenchStatus(wbRunningDir, { homeDir: tmp });
    assert.equal(stZero.enabledPlatforms.length, 0);
    assert.ok(stZero.lines.some((l) => l.includes('可检测 0 个平台')));

    const cfgRes = configurePublishDetect(wbRunningDir, {
      bilibiliMid: '3546601234',
      enableWechatMp: true,
      enableDeep: 'zhihu,douyin',
      homeDir: tmp,
    });
    assert.equal(cfgRes.ok, true);
    assert.equal(cfgRes.publishDetect.connectors.bilibili.mid, '3546601234');
    assert.equal(cfgRes.publishDetect.deep.enabled, true);
    assert.equal(cfgRes.status.enabledPlatforms.length, 4);
    assert.ok(cfgRes.status.lines.some((l) => l.includes('可检测 4 个平台（B站、公众号、知乎、抖音）')));

    // 禁用全部后，即使 bilibili.mid 仍在 JSON 中，--status 也必须报 0 个平台（P2-10）
    const disRes = configurePublishDetect(wbRunningDir, {
      disableDetect: 'bilibili,wechat_mp,zhihu,douyin',
      homeDir: tmp,
    });
    assert.equal(disRes.status.enabledPlatforms.length, 0);
    assert.equal(disRes.publishDetect.deep.enabled, false);

    // P2-8: 验证 Windows 自启生成 UTF-16LE BOM
    const winFakeAuto = path.join(tmp, 'win-auto');
    const winAutoRes = installAutostart({
      target: wbRunningDir,
      port: livePort,
      appId: 'ai-workbench-win-test',
      platform: 'win32',
      homeDir: tmp,
      autostartDir: winFakeAuto,
      loadService: false,
    });
    const xmlBuf = fs.readFileSync(winAutoRes.filePath);
    assert.equal(xmlBuf[0], 0xff, 'Windows 任务计划 XML 须带 UTF-16LE BOM');
    assert.equal(xmlBuf[1], 0xfe, 'Windows 任务计划 XML 须带 UTF-16LE BOM');
    if (process.platform !== 'win32') {
      assert.equal(
        winAutoRes.logDir.includes('\\'),
        false,
        `POSIX 宿主传 POSIX homeDir 模拟 win32 时 logDir 不应含反斜杠以免污染 cwd：${winAutoRes.logDir}`
      );
      assert.ok(winAutoRes.logDir.startsWith(tmp), `logDir 应落在临时目录内：${winAutoRes.logDir}`);
    }
    fs.unlinkSync(path.join(wbRunningDir, '.workbench', 'autostart.json'));

    // 5. 卸载常驻工作台：停掉 detached 进程、释放 8798、改名保留数据、清空 state.json.workbenchDir
    const unRes = await uninstallWorkbench({
      target: wbRunningDir,
      yes: true,
      serviceName: `com.local.ai-workbench-unit-${Date.now()}`,
      autostartDir: path.join(tmp, 'empty-agents'),
      stateFile,
      homeDir: tmp,
    });
    wbRunningDir = '';
    assert.equal(unRes.ok, true);
    assert.equal(unRes.portReleased, true, '卸载后常驻进程必须停止且 8798 端口释放');
    assert.equal((await httpGetRaw(livePort, '/api/health')).status, 0);
    assert.ok(fs.existsSync(path.join(unRes.renamedPath, 'user', 'workbench.json')));
    assert.equal(readState(stateFile).workbenchDir, '');
    assert.match(unRes.manualDeleteHint, /如需彻底删除，请你自己执行：/);
  } finally {
    if (wbRunningDir && fs.existsSync(wbRunningDir)) {
      await uninstallWorkbench({ target: wbRunningDir, yes: true, homeDir: tmp }).catch(() => {});
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ==================== 验收 ⑤：ego-lite 三平台探测（含 stderr 版本捕获 P2-3）+ Windows npm prefix ====================

test('批 5 验收 ⑤：ego-lite 三平台探测（含 stderr 版本捕获 P2-3）与 Windows npm prefix / 09 分册同步（P7）', () => {
  const lin = detectEgoLite({ platform: 'linux' });
  assert.equal(lin.supported, false);
  assert.equal(lin.installed, false);

  // P2-3：ego-browser --version 输出到 stderr 时，version 必须被正确捕获（不再为空）
  const macCliStderr = detectEgoLite({
    platform: 'darwin',
    homeDir: '/Users/demo',
    runCmd: (bin, args) => {
      if (bin === 'which' && args[0] === 'ego-browser') return { ok: true, stdout: '/Users/demo/.local/bin/ego-browser', stderr: '' };
      if (bin === '/Users/demo/.local/bin/ego-browser') return { ok: true, stdout: '', stderr: '0.6.4.33\n' };
      return { ok: false, stdout: '', stderr: '' };
    },
    fsMod: { existsSync: (p) => p === '/Users/demo/.local/bin/ego-browser' },
  });
  assert.equal(macCliStderr.installed, true);
  assert.equal(macCliStderr.via, 'cli');
  assert.equal(macCliStderr.version, '0.6.4.33');

  // 若本机已装真实 ego-browser，实测真实版本非空
  if (process.platform === 'darwin' && fs.existsSync(path.join(os.homedir(), '.local', 'bin', 'ego-browser'))) {
    const realEgo = detectEgoLite();
    assert.equal(realEgo.installed, true);
    assert.ok(realEgo.version.length > 0, `本机 ego-browser 版本号不应为空，实得 "${realEgo.version}"`);
  }

  const macApp = detectEgoLite({
    platform: 'darwin',
    homeDir: '/Users/demo',
    runCmd: () => ({ ok: false, stdout: '', stderr: '' }),
    fsMod: {
      existsSync: (p) => p === '/Applications/ego lite.app' || p === '/Applications/ego lite.app/Contents/Info.plist',
      readFileSync: () => '<key>CFBundleShortVersionString</key><string>1.2.3</string>',
    },
  });
  assert.equal(macApp.via, 'app');
  assert.equal(macApp.version, '1.2.3');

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
  assert.equal(winWg.via, 'winget');

  const probeSh = fs.readFileSync(path.join(HIVE_ROOT, 'scripts/probe.sh'), 'utf8');
  assert.ok(probeSh.includes('ego-browser') && probeSh.includes('/Applications/ego lite.app'));
  assert.ok(!probeSh.includes('ego-lite.app') && !probeSh.includes('Ego Lite.app'));

  const probePs1 = fs.readFileSync(path.join(HIVE_ROOT, 'scripts/probe.ps1'), 'utf8');
  assert.ok(probePs1.includes('ego-browser') && probePs1.includes('CitroLabs.EgoLite'));
  assert.ok(!probePs1.includes('ego-lite.exe'));

  const devSetup = fs.readFileSync(path.join(HIVE_ROOT, 'scripts/dev-env-setup.ps1'), 'utf8');
  assert.ok(devSetup.includes('config set prefix') && devSetup.includes('GetEnvironmentVariable("Path", "User")') && devSetup.includes('npm config delete prefix'));

  const ops09 = fs.readFileSync(path.join(HIVE_ROOT, 'references/09-windows-linux-ops-guide.md'), 'utf8');
  assert.ok(ops09.includes('npm config set prefix') && ops09.includes('dsh.cmd') && ops09.includes('npm config delete prefix'));
});

// ==================== 验收 ⑥：v11 无外置存储单机闭环 + P1-1 严格隔离 DSH_HOME + P2-4/P2-13 ====================

test('批 5 验收 ⑥（含 P1-1）：严格隔离 DSH_HOME + preflight 0..7 零外置盘词 + 本机 tar.gz 与 restic 演练 + 洁净度与 sanitize 收紧', async () => {
  const forbiddenPreflightRe = /(?:^|[^a-zA-Z])(?:nas|smb|nfs)(?:$|[^a-zA-Z])|external[_-]?drive|removable|webdav|cold[_-]?backup|外接盘|外置盘|外置存储/i;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-b5-local-'));
  try {
    const fullState = path.join(tmp, 'full-state.json');
    makeMinimalState(fullState, ['s0-probe', 's1-install', 's2-workbench', 's3-deps', 's5-team', 's6-verify'], {
      skippedSteps: ['s4-xpan'],
    });
    const isolatedStageEnv = { ...process.env, HOME: tmp };
    delete isolatedStageEnv.DSH_HOME;
    delete isolatedStageEnv.DSH_PROFILE;
    for (let s = 0; s <= 7; s += 1) {
      const out = await runPreflight({
        stage: s,
        stateFile: fullState,
        homeDir: tmp,
        env: isolatedStageEnv,
        checkNetwork: async () => ({ npm: true, github: true, outbound: true }),
      });
      const serialized = JSON.stringify(out);
      assert.equal(forbiddenPreflightRe.test(serialized), false, `preflight --stage ${s} 不得出现外置存储词`);
    }

    // P1-1：无论外部 process.env.DSH_HOME 是否有值，测试必须显式将 DSH_HOME 隔离到 fakeDsh，绝不触碰真实 ~/.dsh！
    const fakeHome = path.join(tmp, 'solo-home');
    const fakeDsh = path.join(fakeHome, '.dsh');
    const fakeBackupLog = path.join(fakeHome, '.local', 'state', 'dsh-ops', 'state-backup.log');
    fs.mkdirSync(path.join(fakeDsh, 'bot', 'workspace'), { recursive: true });
    fs.writeFileSync(path.join(fakeDsh, 'config.json'), '{"hello":"solo-user"}\n', 'utf8');
    fs.writeFileSync(path.join(fakeDsh, 'bot', 'workspace', 'memory.md'), '# 本机记忆测试\n一切都在本机\n', 'utf8');

    const noResticEnv = {
      HOME: fakeHome,
      DSH_HOME: fakeDsh,
      OPS_LOG: fakeBackupLog,
      BACKUP_LOG: fakeBackupLog,
      HEALTH_URL: '',
      PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    };
    assert.equal(noResticEnv.DSH_HOME, fakeDsh);

    // 2a. 新装未开启定时备份、无备份日志 → 退出 0 且无 health-alert.txt
    const hcBefore = runBash('scripts/dsh-health-check.sh', { env: noResticEnv });
    assert.equal(hcBefore.exitCode, 0);
    assert.equal(fs.existsSync(path.join(fakeDsh, 'bot', 'workspace', 'health-alert.txt')), false);

    // 2b. 不设 BACKUP_DEST / RESTIC_REPO / SMB_URL 直接跑 dsh-state-backup.sh
    const bkRes = runBash('scripts/dsh-state-backup.sh', { env: noResticEnv });
    assert.equal(bkRes.exitCode, 0);

    const backupRoot = path.join(fakeHome, '.dsbot-hive', 'backups');
    assert.ok(fs.existsSync(backupRoot));
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(backupRoot).mode & 0o777, 0o700);
    }
    const tarDir = path.join(backupRoot, 'dsh-state-backup');
    const archives = fs.readdirSync(tarDir).filter((f) => f.endsWith('.tar.gz'));
    assert.equal(archives.length, 1);
    const archivePath = path.join(tarDir, archives[0]);
    if (process.platform !== 'win32') {
      assert.equal(fs.statSync(archivePath).mode & 0o777, 0o600);
    }

    const restoreDir = path.join(tmp, 'restore-tar');
    fs.mkdirSync(restoreDir, { recursive: true });
    execFileSync('tar', ['-xzf', archivePath, '-C', restoreDir]);
    assert.equal(fs.readFileSync(path.join(restoreDir, '.dsh', 'config.json'), 'utf8'), '{"hello":"solo-user"}\n');
    assert.ok(fs.readFileSync(path.join(restoreDir, '.dsh', 'bot', 'workspace', 'memory.md'), 'utf8').includes('一切都在本机'));

    // 2c. 嵌套 BACKUP_DEST 防自包含递归
    const nestedBk = path.join(fakeDsh, 'nested-backups');
    assert.equal(runBash('scripts/dsh-state-backup.sh', { env: { ...noResticEnv, BACKUP_DEST: nestedBk } }).exitCode, 0);
    const nestedTar = fs.readdirSync(path.join(nestedBk, 'dsh-state-backup')).find((f) => f.endsWith('.tar.gz'));
    const tarListing = execFileSync('tar', ['-tzf', path.join(nestedBk, 'dsh-state-backup', nestedTar)], { encoding: 'utf8' });
    assert.ok(!tarListing.includes('nested-backups'));

    // 2d. 刚备份完跑健康巡检 → 退出 0 且无告警
    assert.equal(runBash('scripts/dsh-health-check.sh', { env: noResticEnv }).exitCode, 0);
    assert.equal(fs.existsSync(path.join(fakeDsh, 'bot', 'workspace', 'health-alert.txt')), false);

    // 3. P1-1 修复：本机目录 restic 演练显式隔离 DSH_HOME=fakeDsh，不继承真实 ~/.dsh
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
        DSH_HOME: fakeDsh,
        OPS_LOG: fakeBackupLog,
        BACKUP_LOG: fakeBackupLog,
        HEALTH_URL: '',
        BACKUP_DEST: backupRoot,
        RESTIC_REPO: resticRepo,
        RESTIC_PWCMD: pwCmd,
      };
      assert.equal(resticEnv.DSH_HOME, fakeDsh, 'resticEnv 必须显式隔离 DSH_HOME');
      execFileSync(resticBin, ['init', '--repo', resticRepo, '--password-command', pwCmd], { env: resticEnv, stdio: 'pipe' });
      assert.equal(runBash('scripts/dsh-state-backup.sh', { env: resticEnv }).exitCode, 0);
      const snaps = JSON.parse(
        execFileSync(resticBin, ['snapshots', '--repo', resticRepo, '--password-command', pwCmd, '--json'], {
          env: resticEnv,
          encoding: 'utf8',
        })
      );
      assert.ok(snaps.length >= 1);
      assert.deepEqual(snaps[0].paths, [fakeDsh], 'restic 快照源路径必须是隔离的 fakeDsh，绝不能是真实 ~/.dsh');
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
        fs.readFileSync(path.join(fakeDsh, 'bot', 'workspace', 'memory.md'), 'utf8')
      );
    }

    // 4. 静态洁净度 + P2-4 无 DSH_WEB_URL + P2-13 sanitize-scan 收紧校验
    const healthSh = fs.readFileSync(path.join(HIVE_ROOT, 'scripts/dsh-health-check.sh'), 'utf8');
    assert.equal(/DSH_WEB_URL/.test(healthSh), false, 'dsh-health-check.sh 不得残留 DSH_WEB_URL');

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

    // P2-13: sanitize-scan 放行 /Users/Shared/ai-team-501，但必须拦截其它共享子路径
    const scanTmp = path.join(tmp, 'sanitize-check');
    fs.mkdirSync(scanTmp, { recursive: true });
    fs.writeFileSync(path.join(scanTmp, 'ok.md'), '推荐目录：/Users/Shared/ai-team-501\n', 'utf8');
    assert.equal(runNode('scripts/sanitize-scan.mjs', ['--root', scanTmp]).exitCode, 0);
    fs.writeFileSync(path.join(scanTmp, 'leak.md'), ['泄露：/', 'Users/Shared/secretperson\n'].join(''), 'utf8');
    assert.equal(runNode('scripts/sanitize-scan.mjs', ['--root', scanTmp]).exitCode, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
