#!/usr/bin/env node
/**
 * dsbot-hive 2.0 工作台卸载脚本（scripts/uninstall-workbench.mjs · §4.3a / P1-13 / P1-4）
 *
 * 原则：先校验目标确实是工作台目录（绝不误动普通目录或系统根目录），只停服务、只移除开机自启、绝不删除用户数据。
 * 顺序：
 *   0. 安全校验：拒绝根目录/系统目录/家目录，并校验工作台标记（.workbench/installed.json 或 user/workbench.json+src/server.mjs 或 core-manifest.json+src/server.mjs）
 *   1. 注销并删除自启（macOS launchctl bootout + 删 plist；Linux systemctl --user disable --now + 删 unit + daemon-reload；Windows schtasks /delete）
 *   2. 停止该工作台对应的常驻进程（精确匹配 .workbench/server.pid 或 server.mjs 路径/cwd，绝不误杀同名目录前缀进程）并确认端口释放
 *   3. 将目录改名为 <目录>-removed-<ts>（不删），并清空 ~/.dsbot-hive/state.json 的 workbenchDir
 *   4. 输出一行「如需彻底删除，请你自己执行：…」命令（脚本与 Bot 绝不代执行）
 */
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveCurrentUid } from './lib/paths.mjs';
import { defaultServiceName, resolveAutostartPath } from './install-workbench.mjs';
import { clearWorkbenchDirInState } from './state-ctl.mjs';

const __filename = fileURLToPath(import.meta.url);

function getHomeDir() {
  return process.env.HOME || process.env.USERPROFILE || os.homedir();
}

function readJsonSafe(file) {
  try {
    if (!file || !fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function formatTs(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function runQuiet(bin, args = []) {
  try {
    const out = execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 8000 });
    return { ok: true, stdout: String(out || '').trim(), stderr: '' };
  } catch (err) {
    return {
      ok: false,
      stdout: typeof err?.stdout === 'string' ? err.stdout.trim() : '',
      stderr: typeof err?.stderr === 'string' ? err.stderr.trim() : String(err?.message || ''),
    };
  }
}

function isPortFree(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.listen(port, host, () => srv.close(() => resolve(true)));
  });
}

async function waitPortFree(port, timeoutMs = 4000) {
  if (!port || !Number.isInteger(port)) return true;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isPortFree(port)) return true;
    await new Promise((r) => setTimeout(r, 150));
  }
  return isPortFree(port);
}

/**
 * P1-4：卸载安全校验——拒绝危险根/系统目录，且必须命中真实工作台标记
 */
export function assertSafeWorkbenchTarget(resolvedTarget, homeDir = getHomeDir()) {
  if (!fs.existsSync(resolvedTarget) || !fs.statSync(resolvedTarget).isDirectory()) {
    const err = new Error(`目标工作台目录不存在或不是目录：${resolvedTarget}`);
    err.code = 'E-UNINSTALL-NOT-FOUND';
    throw err;
  }

  const realTarget = fs.realpathSync(resolvedTarget);
  const realHome = fs.existsSync(homeDir) ? fs.realpathSync(homeDir) : path.resolve(homeDir);
  const realOsHome = fs.existsSync(os.homedir()) ? fs.realpathSync(os.homedir()) : path.resolve(os.homedir());

  const forbiddenExact = new Set([
    '/',
    '/Users',
    path.posix.join('/', 'Users', 'Shared'),
    '/home',
    '/tmp',
    '/private/tmp',
    '/Applications',
    '/System',
    '/Library',
    '/usr',
    '/var',
    '/opt',
    '/etc',
    '/bin',
    '/sbin',
    realHome,
    realOsHome,
  ]);

  if (
    forbiddenExact.has(resolvedTarget) ||
    forbiddenExact.has(realTarget) ||
    /^[A-Za-z]:\\?$/.test(resolvedTarget) ||
    /^[A-Za-z]:\\(?:Users|Windows|Program Files(?: \(x86\))?)$/i.test(resolvedTarget)
  ) {
    const err = new Error(`拒绝卸载系统根目录或用户主目录（安全红线）：${resolvedTarget}`);
    err.code = 'E-UNINSTALL-UNSAFE-TARGET';
    throw err;
  }

  const hasInstalledJson = (() => {
    const p = path.join(realTarget, '.workbench', 'installed.json');
    const obj = readJsonSafe(p);
    return Boolean(obj && typeof obj === 'object' && !Array.isArray(obj));
  })();
  const hasServer = fs.existsSync(path.join(realTarget, 'src', 'server.mjs'));
  const hasUserConfig = Boolean(readJsonSafe(path.join(realTarget, 'user', 'workbench.json')));
  const hasCoreManifest = Boolean(readJsonSafe(path.join(realTarget, 'core-manifest.json')));

  if (!hasInstalledJson && !(hasUserConfig && hasServer) && !(hasCoreManifest && hasServer)) {
    const err = new Error(
      `目标目录不是已识别的工作台目录（缺少 .workbench/installed.json 或 user/workbench.json + src/server.mjs），拒绝卸载：${resolvedTarget}`
    );
    err.code = 'E-UNINSTALL-NOT-WORKBENCH';
    throw err;
  }
  return realTarget;
}

function cmdMatchesWorkbench(cmdLine, targetDir, realTarget, pid) {
  const exact1 = path.join(path.resolve(targetDir), 'src', 'server.mjs');
  const exact2 = path.join(realTarget, 'src', 'server.mjs');
  const tokens = String(cmdLine || '').split(/\s+/).filter(Boolean);
  if (tokens.some((tok) => tok === exact1 || tok === exact2 || tok === `"${exact1}"` || tok === `"${exact2}"`)) {
    return true;
  }
  // 若以相对路径 src/server.mjs 启动，精确比对进程 cwd === realTarget（杜绝 /workbench 命中 /workbench2）
  if (tokens.some((tok) => tok === 'src/server.mjs' || tok === './src/server.mjs')) {
    const cwdOut = runQuiet('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn']);
    const cwdLine = cwdOut.stdout.split(/\r?\n/).find((l) => l.startsWith('n'));
    if (cwdLine && cwdLine.slice(1) === realTarget) {
      return true;
    }
  }
  return false;
}

function findMatchingPortPids(port, targetDir, realTarget) {
  const matched = new Set();

  // 1) 优先核对 .workbench/server.pid（若存活且确属当前工作台）
  const pidMeta = readJsonSafe(path.join(realTarget, '.workbench', 'server.pid'));
  const recordedPid = Number(pidMeta?.pid || 0);
  if (Number.isInteger(recordedPid) && recordedPid > 1 && recordedPid !== process.pid) {
    try {
      process.kill(recordedPid, 0);
      if (process.platform === 'win32') {
        matched.add(recordedPid);
      } else {
        const ps = runQuiet('ps', ['-p', String(recordedPid), '-o', 'command=']);
        if (cmdMatchesWorkbench(ps.stdout || '', targetDir, realTarget, recordedPid)) {
          matched.add(recordedPid);
        }
      }
    } catch {
      // already exited
    }
  }

  // 2) 扫描监听该端口的进程并精确校验路径/cwd
  if (process.platform !== 'win32' && port) {
    const res = runQuiet('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fp']);
    if (res.ok && res.stdout) {
      const pids = res.stdout
        .split(/\r?\n/)
        .filter((l) => l.startsWith('p'))
        .map((l) => Number.parseInt(l.slice(1), 10))
        .filter((n) => Number.isInteger(n) && n > 1 && n !== process.pid);
      for (const pid of pids) {
        const ps = runQuiet('ps', ['-p', String(pid), '-o', 'command=']);
        if (cmdMatchesWorkbench(ps.stdout || '', targetDir, realTarget, pid)) {
          matched.add(pid);
        }
      }
    }
  }

  return [...matched];
}

export async function uninstallWorkbench({
  target,
  yes = false,
  serviceName = '',
  autostartDir = process.env.WB_AUTOSTART_DIR || '',
  stateFile = '',
  platform = process.platform,
  homeDir = getHomeDir(),
} = {}) {
  if (!target) {
    throw new Error('缺少必需参数 --target <工作台目录>');
  }
  const resolvedTarget = path.resolve(target);
  const realTarget = assertSafeWorkbenchTarget(resolvedTarget, homeDir);

  const autoMeta = readJsonSafe(path.join(realTarget, '.workbench', 'autostart.json'));
  const pidMeta = readJsonSafe(path.join(realTarget, '.workbench', 'server.pid'));
  const userCfg = readJsonSafe(path.join(realTarget, 'user', 'workbench.json'));
  const cfg = readJsonSafe(path.join(realTarget, 'config.json'));

  const appId =
    serviceName ||
    autoMeta?.appId ||
    userCfg?.adapters?.supervisor?.serviceName ||
    defaultServiceName(platform);
  const port = Number(autoMeta?.port || pidMeta?.port || userCfg?.listen?.port || cfg?.listen?.port || cfg?.port || 0) || null;
  const autostartFile =
    (autoMeta?.filePath && !autostartDir ? autoMeta.filePath : '') ||
    resolveAutostartPath({ platform, appId, homeDir, autostartDir, dest: realTarget });

  const ts = formatTs();
  let renamedPath = `${resolvedTarget}-removed-${ts}`;
  let suffix = 1;
  while (fs.existsSync(renamedPath)) {
    renamedPath = `${resolvedTarget}-removed-${ts}-${suffix}`;
    suffix += 1;
  }

  const manualDeleteCmd =
    platform === 'win32'
      ? `Remove-Item -Recurse -Force "${renamedPath}"`
      : `rm -rf "${renamedPath}"`;

  if (!yes) {
    return {
      ok: true,
      dryRun: true,
      target: resolvedTarget,
      appId,
      port,
      autostartFile,
      plannedRenamedPath: renamedPath,
      manualDeleteHint: `确认执行卸载请追加 --yes（不会删除数据，仅停服务并改名为 ${renamedPath}）`,
    };
  }

  // 1. 注销并移除开机自启
  let autostartRemoved = false;
  let autostartNote = '';
  if (platform === 'darwin') {
    const uid = resolveCurrentUid();
    const domain = `gui/${uid}`;
    runQuiet('launchctl', ['bootout', `${domain}/${appId}`]);
    if (fs.existsSync(autostartFile)) {
      runQuiet('launchctl', ['bootout', domain, autostartFile]);
      fs.unlinkSync(autostartFile);
      autostartRemoved = true;
      autostartNote = `已注销 ${domain}/${appId} 并移除 ${autostartFile}`;
    } else {
      autostartNote = `已尝试注销 ${domain}/${appId}（未发现 plist 文件）`;
    }
  } else if (platform === 'linux') {
    runQuiet('systemctl', ['--user', 'disable', '--now', `${appId}.service`]);
    if (fs.existsSync(autostartFile)) {
      fs.unlinkSync(autostartFile);
      autostartRemoved = true;
    }
    runQuiet('systemctl', ['--user', 'daemon-reload']);
    autostartNote = `已注销 ${appId}.service 并刷新 systemd --user`;
  } else if (platform === 'win32') {
    const del = runQuiet('schtasks', ['/delete', '/tn', appId, '/f']);
    autostartRemoved = del.ok;
    autostartNote = del.ok ? `已注销计划任务 ${appId}` : `未发现计划任务 ${appId}（已跳过）`;
  }

  // 2. 停止仍在运行的该工作台进程（精确匹配 PID/cwd）并确认端口释放
  let portReleased = await waitPortFree(port, autostartRemoved ? 2500 : 400);
  const stoppedPids = [];
  if (!portReleased || pidMeta?.pid) {
    const pids = findMatchingPortPids(port, resolvedTarget, realTarget);
    for (const pid of pids) {
      try {
        process.kill(pid, 'SIGTERM');
        stoppedPids.push(pid);
      } catch {
        // ignore
      }
    }
    portReleased = await waitPortFree(port, 3000);
    if (!portReleased && stoppedPids.length > 0) {
      for (const pid of stoppedPids) {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          // ignore
        }
      }
      portReleased = await waitPortFree(port, 1500);
    }
  }
  const pidFile = path.join(realTarget, '.workbench', 'server.pid');
  if (fs.existsSync(pidFile)) {
    try { fs.unlinkSync(pidFile); } catch { /* ignore */ }
  }

  // 3. 将工作台目录改名保留数据（绝不删除）+ 清空 state.json.workbenchDir
  fs.renameSync(resolvedTarget, renamedPath);

  const resolvedStateFile =
    stateFile || process.env.DSBOT_HIVE_STATE_FILE || path.join(homeDir, '.dsbot-hive', 'state.json');
  const stateClear = clearWorkbenchDirInState(resolvedStateFile, resolvedTarget);

  // 4. 返回与输出人工彻底删除提示
  const manualDeleteHint = `如需彻底删除，请你自己执行：${manualDeleteCmd}`;
  return {
    ok: true,
    dryRun: false,
    target: resolvedTarget,
    renamedPath,
    appId,
    autostartRemoved,
    autostartNote,
    port,
    portReleased,
    stoppedPids,
    stateUpdated: Boolean(stateClear.updated),
    manualDeleteCmd,
    manualDeleteHint,
  };
}

function parseArgs(argv) {
  const opts = {
    target: '',
    yes: false,
    serviceName: '',
    autostartDir: process.env.WB_AUTOSTART_DIR || '',
    stateFile: '',
    json: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--target') opts.target = argv[++i] || '';
    else if (a === '--yes' || a === '-y') opts.yes = true;
    else if (a === '--service-name') opts.serviceName = argv[++i] || '';
    else if (a === '--autostart-dir') opts.autostartDir = argv[++i] || '';
    else if (a === '--state-file') opts.stateFile = argv[++i] || '';
    else if (a === '--json') opts.json = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error(`未知参数：${a}`);
  }
  return opts;
}

const isDirectCli = (() => {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(__filename);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(__filename);
  }
})();
if (isDirectCli) {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log('用法：node scripts/uninstall-workbench.mjs --target <工作台目录> --yes [--service-name <id>] [--state-file <路径>] [--json]');
    process.exit(0);
  }
  uninstallWorkbench(opts)
    .then((res) => {
      if (opts.json) {
        console.log(JSON.stringify(res, null, 2));
      } else if (res.dryRun) {
        console.log(res.manualDeleteHint);
      } else {
        console.log(`工作台已停用并卸载自启：${res.autostartNote}`);
        console.log(`原目录数据已改名保留至：${res.renamedPath}`);
        if (res.port) console.log(`端口 ${res.port} 状态：${res.portReleased ? '已释放' : '仍被其他进程占用，请手动检查'}`);
        console.log(res.manualDeleteHint);
      }
    })
    .catch((err) => {
      console.error(err?.message || err);
      process.exit(1);
    });
}
