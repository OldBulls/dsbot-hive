#!/usr/bin/env node
/**
 * 2.0 工作台安装器（scripts/install-workbench.mjs · §4.3 / P0-3 / P0-4 / P1-10 / P1-13）
 *
 * 仅保留状态查询与历史实现，写入请按 README.md#hive-start 首屏原句核验。
 *   node scripts/install-workbench.mjs --status --target <工作台目录> [--json]
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import {
  escapeXml,
  quoteSystemd,
  recommendWorkDir,
  resolveCurrentUid,
  validateInstallDest,
} from './lib/paths.mjs';
import { detectEgoLite } from './preflight.mjs';
import { normalizeSecretName, resolveSecretsDir, writeSecretFile } from './secret.mjs';

export { recommendWorkDir, validateInstallDest };

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const stopped = '旧工作台入口拒绝写入。请按 README.md#hive-start 首屏原句及 references/20-update-prompt.md 核验，保持原状。';
function rejectWrite() { throw new Error(stopped); }
async function rejectAsyncWrite() { rejectWrite(); }

// 公开写接口在参数解构前停止。旧实现仅留作历史迁移参考。
export {
  rejectWrite as installAutostart, rejectWrite as configurePublishDetect,
  rejectWrite as disableWorkbenchAutostart,
  rejectAsyncWrite as installWorkbench, rejectAsyncWrite as refreshWorkbenchDeps,
  rejectAsyncWrite as enableWorkbenchAutostart, rejectAsyncWrite as bindKbVault,
};

export const SKILL_ROOT = path.resolve(__dirname, '..');
const DEFAULT_TEMPLATE_DIR = path.join(SKILL_ROOT, 'templates', 'workbench-shell');
const AUTOSTART_TMPL_DIR = path.join(SKILL_ROOT, 'templates', 'autostart');

const SKIP_COPY_NAMES = new Set([
  '.git',
  '.DS_Store',
  '.demo-dist',
  '.upgrade',
  'node_modules',
  'user',
  'launchd',
  'state.json',
  'config.json',
  'workbench.sqlite',
  'workbench.sqlite-wal',
  'workbench.sqlite-shm',
]);

export const DEFAULT_BOT_NAMES = Object.freeze([
  'shiyi',
  'chief',
  'architect',
  'developer',
  'auditor',
  'social_ops',
  'qa_growth',
  'copywriter',
  'visual',
  'video',
  'growth',
  'kb_steward',
]);

const PLATFORM_LABELS_ZH = Object.freeze({
  douyin: '抖音',
  bilibili: 'B站',
  xiaohongshu: '小红书',
  xhs_note: '小红书',
  channels: '视频号',
  wechat_mp: '公众号',
  zhihu: '知乎',
});

const ALLOWED_DEEP_PLATFORMS = new Set(['zhihu', 'douyin', 'xiaohongshu', 'channels', 'wechat_mp']);

function getHomeDir() {
  return process.env.HOME || process.env.USERPROFILE || os.homedir();
}

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function randomKey(prefix = 'wb_', bytes = 24) {
  return `${prefix}${crypto.randomBytes(bytes).toString('base64url')}`;
}

function readJsonSafe(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function writeJsonAtomic(file, obj, mode = null) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', mode ? { encoding: 'utf8', mode } : 'utf8');
  if (mode && process.platform !== 'win32') {
    try { fs.chmodSync(tmp, mode); } catch { /* ignore */ }
  }
  fs.renameSync(tmp, file);
}

function locateExecutable(name, extraCandidates = []) {
  for (const c of extraCandidates) {
    if (c && fs.existsSync(c)) return c;
  }
  try {
    const cmd = process.platform === 'win32' ? 'where.exe' : 'which';
    const out = execFileSync(cmd, [name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const first = out.split(/\r?\n/)[0]?.trim();
    if (first && fs.existsSync(first)) return first;
  } catch {
    // ignore
  }
  return '';
}

export function probeLocalDeps({ platform = process.platform, homeDir = getHomeDir(), env = process.env } = {}) {
  const ffprobe = locateExecutable('ffprobe', [
    '/opt/homebrew/bin/ffprobe',
    '/usr/local/bin/ffprobe',
    '/usr/bin/ffprobe',
  ]);
  const ego = detectEgoLite({ platform, homeDir, env });
  const git = locateExecutable('git', [
    '/opt/homebrew/bin/git',
    '/usr/local/bin/git',
    '/usr/bin/git',
  ]);
  return {
    ffprobe,
    egoBrowser: ego.bin || '',
    egoLite: ego,
    git,
    probedAt: new Date().toISOString(),
  };
}

/**
 * §4.3 第 7 步（P0-4）：拼装写死的绝对路径 DEP_PATH，确保守护进程能找到 node / ffprobe / ego-browser / git
 */
export function buildDepPath({
  nodeBin = process.execPath,
  ffprobe = '',
  egoBrowser = '',
  git = '',
  platform = process.platform,
  homeDir = getHomeDir(),
} = {}) {
  const dirs = [];
  const pushDir = (d) => {
    const clean = String(d || '').trim();
    if (clean && !dirs.includes(clean)) dirs.push(clean);
  };

  for (const bin of [nodeBin, ffprobe, egoBrowser, git]) {
    if (bin && path.isAbsolute(bin)) {
      pushDir(path.dirname(bin));
    }
  }

  if (platform === 'win32') {
    if (homeDir) pushDir(path.win32.join(homeDir, '.local', 'bin'));
    const envPath = String(process.env.PATH || process.env.Path || '');
    for (const seg of envPath.split(';')) pushDir(seg);
    return dirs.join(';');
  }

  if (platform === 'darwin') {
    pushDir('/opt/homebrew/bin');
    pushDir('/usr/local/bin');
  } else {
    pushDir('/usr/local/bin');
  }
  if (homeDir) pushDir(path.posix.join(homeDir, '.local', 'bin'));
  for (const sysDir of ['/usr/bin', '/bin', '/usr/sbin', '/sbin']) {
    pushDir(sysDir);
  }
  return dirs.join(':');
}

function escapeShellDoubleQuoted(str) {
  return String(str ?? '').replace(/(["\\$`])/g, '\\$1');
}

function escapeSystemdInner(str) {
  return quoteSystemd(str).slice(1, -1).replace(/%/g, '%%');
}

function escapeCmdValue(str) {
  return String(str ?? '').replace(/%/g, '%%');
}

export function defaultServiceName(platform = process.platform) {
  return platform === 'darwin' ? 'com.local.ai-workbench' : 'ai-workbench';
}

export function resolveAutostartPath({
  platform = process.platform,
  appId = defaultServiceName(platform),
  homeDir = getHomeDir(),
  autostartDir = process.env.WB_AUTOSTART_DIR || '',
  dest = '',
} = {}) {
  if (platform === 'darwin') {
    const dir = autostartDir || path.join(homeDir, 'Library', 'LaunchAgents');
    return path.join(dir, `${appId}.plist`);
  }
  if (platform === 'linux') {
    const dir = autostartDir || path.join(homeDir, '.config', 'systemd', 'user');
    return path.join(dir, `${appId}.service`);
  }
  const baseDir = autostartDir || dest || path.join(homeDir, '.dsbot-hive', 'autostart');
  return path.join(baseDir, 'autostart-task.xml');
}

function replacePlaceholders(template, vars) {
  let out = template;
  for (const [k, v] of Object.entries(vars)) {
    out = out.split(`{{${k}}}`).join(String(v ?? ''));
  }
  return out;
}

/**
 * 渲染三端自启模板：
 * - macOS plist：拆分 WORKDIR_SH/NODE_BIN_SH（shell + XML 转义）与 WORKDIR（仅 XML 转义，避免污染 WB_HOME）
 * - Linux systemd：双引号 + % -> %% 转义
 * - Windows：.cmd 包装（% -> %% 转义）+ UTF-16LE（带 BOM）计划任务 XML
 */
export function renderAutostartFiles({
  dest,
  port = 8788,
  appId = '',
  appName = 'AI 团队工作台',
  platform = process.platform,
  nodeBin = process.execPath,
  depPath = '',
  homeDir = getHomeDir(),
  logDir = '',
  windowsUser = process.env.USERNAME || 'User',
} = {}) {
  const resolvedDest = platform === 'win32' ? String(dest) : path.resolve(dest);
  const serviceId = appId || defaultServiceName(platform);
  const effectiveDepPath = depPath || buildDepPath({ nodeBin, platform, homeDir });
  const allowedHosts = `127.0.0.1,localhost,127.0.0.1:${port},localhost:${port}`;
  const isWinHomeDir = /^[A-Za-z]:[\\/]/.test(String(homeDir || '')) || String(homeDir || '').includes('\\');
  const effectiveLogDir =
    logDir ||
    (platform === 'win32' && isWinHomeDir
      ? path.win32.join(homeDir, '.dsbot-hive', 'logs', serviceId)
      : path.join(homeDir, '.dsbot-hive', 'logs', serviceId));

  if (platform === 'darwin') {
    const tmpl = fs.readFileSync(path.join(AUTOSTART_TMPL_DIR, 'macos-launchagent.plist.tmpl'), 'utf8');
    const content = replacePlaceholders(tmpl, {
      APP_ID: escapeXml(serviceId),
      APP_NAME: escapeXml(appName),
      WORKDIR: escapeXml(resolvedDest),
      WORKDIR_SH: escapeXml(escapeShellDoubleQuoted(resolvedDest)),
      NODE_BIN: escapeXml(nodeBin),
      NODE_BIN_SH: escapeXml(escapeShellDoubleQuoted(nodeBin)),
      HOME_DIR: escapeXml(homeDir),
      DEP_PATH: escapeXml(effectiveDepPath),
      PORT: escapeXml(String(port)),
      ALLOWED_HOSTS: escapeXml(allowedHosts),
      LOG_DIR: escapeXml(effectiveLogDir),
    });
    return {
      platform,
      appId: serviceId,
      depPath: effectiveDepPath,
      logDir: effectiveLogDir,
      files: [{ kind: 'plist', content }],
    };
  }

  if (platform === 'linux') {
    const tmpl = fs.readFileSync(path.join(AUTOSTART_TMPL_DIR, 'linux-systemd-user.service.tmpl'), 'utf8');
    const content = replacePlaceholders(tmpl, {
      APP_ID: escapeSystemdInner(serviceId),
      APP_NAME: escapeSystemdInner(appName),
      WORKDIR: escapeSystemdInner(resolvedDest),
      NODE_BIN: escapeSystemdInner(nodeBin),
      DEP_PATH: escapeSystemdInner(effectiveDepPath),
      PORT: String(port),
      ALLOWED_HOSTS: escapeSystemdInner(allowedHosts),
      LOG_DIR: escapeSystemdInner(effectiveLogDir),
    });
    return {
      platform,
      appId: serviceId,
      depPath: effectiveDepPath,
      logDir: effectiveLogDir,
      files: [{ kind: 'systemd', content }],
    };
  }

  // Windows: .cmd wrapper + silent .vbs launcher + scheduled task XML
  const cmdTmpl = fs.readFileSync(path.join(AUTOSTART_TMPL_DIR, 'windows-start-workbench.cmd.tmpl'), 'utf8');
  const vbsTmpl = fs.readFileSync(path.join(AUTOSTART_TMPL_DIR, 'windows-start-workbench.vbs.tmpl'), 'utf8');
  const xmlTmpl = fs.readFileSync(path.join(AUTOSTART_TMPL_DIR, 'windows-scheduled-task.xml.tmpl'), 'utf8');
  const cmdContent = replacePlaceholders(cmdTmpl, {
    WORKDIR: escapeCmdValue(resolvedDest),
    NODE_BIN: escapeCmdValue(nodeBin),
    DEP_PATH: escapeCmdValue(effectiveDepPath),
    PORT: String(port),
    ALLOWED_HOSTS: escapeCmdValue(allowedHosts),
    LOG_DIR: escapeCmdValue(effectiveLogDir),
  });
  const vbsContent = replacePlaceholders(vbsTmpl, {
    WORKDIR: resolvedDest,
  });
  const xmlContent = replacePlaceholders(xmlTmpl, {
    APP_ID: escapeXml(serviceId),
    APP_NAME: escapeXml(appName),
    WORKDIR: escapeXml(resolvedDest),
    NODE_BIN: escapeXml(nodeBin),
    DEP_PATH: escapeXml(effectiveDepPath),
    PORT: escapeXml(String(port)),
    WINDOWS_USER: escapeXml(windowsUser),
    LOG_DIR: escapeXml(effectiveLogDir),
  });
  return {
    platform: 'win32',
    appId: serviceId,
    depPath: effectiveDepPath,
    logDir: effectiveLogDir,
    files: [
      { kind: 'cmd', content: cmdContent },
      { kind: 'vbs', content: vbsContent },
      { kind: 'xml', content: xmlContent },
    ],
  };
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

function installAutostart({
  target,
  port = null,
  appId = '',
  appName = '',
  platform = process.platform,
  homeDir = getHomeDir(),
  autostartDir = process.env.WB_AUTOSTART_DIR || '',
  loadService = true,
  deps = null,
  logDir = '',
} = {}) {
  const rawDir = path.resolve(target);
  const dir = fs.existsSync(rawDir) ? fs.realpathSync(rawDir) : rawDir;
  const userCfgPath = path.join(dir, 'user', 'workbench.json');
  const userCfg = readJsonSafe(userCfgPath) || {};
  const effectivePort = Number(port || userCfg?.listen?.port || 8788);
  const serviceId = appId || userCfg?.adapters?.supervisor?.serviceName || defaultServiceName(platform);
  const brandName = appName || userCfg?.brand?.name || 'AI 团队工作台';
  const localDeps = deps || probeLocalDeps({ platform, homeDir });
  const depPath = buildDepPath({
    nodeBin: process.execPath,
    ffprobe: localDeps.ffprobe,
    egoBrowser: localDeps.egoBrowser,
    git: localDeps.git,
    platform,
    homeDir,
  });

  const rendered = renderAutostartFiles({
    dest: dir,
    port: effectivePort,
    appId: serviceId,
    appName: brandName,
    platform,
    nodeBin: process.execPath,
    depPath,
    homeDir,
    logDir,
  });

  fs.mkdirSync(rendered.logDir, { recursive: true });
  const targetFile = resolveAutostartPath({ platform, appId: serviceId, homeDir, autostartDir, dest: dir });
  fs.mkdirSync(path.dirname(targetFile), { recursive: true });

  let wrapperPath = '';
  let launcherPath = '';
  if (platform === 'win32') {
    wrapperPath = path.join(dir, 'start-workbench.cmd');
    launcherPath = path.join(dir, 'start-workbench.vbs');
    const cmdObj = rendered.files.find((f) => f.kind === 'cmd');
    const vbsObj = rendered.files.find((f) => f.kind === 'vbs');
    const xmlObj = rendered.files.find((f) => f.kind === 'xml');
    fs.writeFileSync(wrapperPath, cmdObj.content, 'utf8');
    if (vbsObj) fs.writeFileSync(launcherPath, vbsObj.content, 'utf8');
    // UTF-16LE with BOM，确保 Windows schtasks /xml 正常识别编码
    fs.writeFileSync(targetFile, '\uFEFF' + xmlObj.content, 'utf16le');
  } else {
    fs.writeFileSync(targetFile, rendered.files[0].content, 'utf8');
  }

  // 记录到 .workbench/autostart.json 与 user/workbench.json
  const wbMetaDir = path.join(dir, '.workbench');
  fs.mkdirSync(wbMetaDir, { recursive: true });
  const meta = {
    appId: serviceId,
    platform,
    filePath: targetFile,
    wrapperPath,
    launcherPath,
    logDir: rendered.logDir,
    port: effectivePort,
    depPath,
    updatedAt: new Date().toISOString(),
  };
  writeJsonAtomic(path.join(wbMetaDir, 'autostart.json'), meta);

  if (fs.existsSync(userCfgPath)) {
    const nextCfg = {
      ...userCfg,
      adapters: {
        ...(userCfg.adapters || {}),
        supervisor: {
          ...((userCfg.adapters && userCfg.adapters.supervisor) || {}),
          mode: platform === 'darwin' ? 'launchd' : platform === 'win32' ? 'schtasks' : 'systemd',
          serviceName: serviceId,
        },
      },
    };
    writeJsonAtomic(userCfgPath, nextCfg);
  }

  let loaded = false;
  let loadDetail = '';
  if (loadService) {
    if (platform === 'darwin') {
      const uid = resolveCurrentUid();
      const domain = `gui/${uid}`;
      const serviceTarget = `${domain}/${serviceId}`;
      runQuiet('launchctl', ['bootout', serviceTarget]);
      // macOS bootout 异步清理服务句柄，等待最多 2.5 秒确认已卸载再 bootstrap，避免 5: I/O error
      const waitUntil = Date.now() + 2500;
      while (Date.now() < waitUntil) {
        const chk = runQuiet('launchctl', ['print', serviceTarget]);
        if (!chk.ok) break;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 120);
      }
      const boot = runQuiet('launchctl', ['bootstrap', domain, targetFile]);
      if (boot.ok) {
        loaded = true;
        loadDetail = `launchctl bootstrap (${serviceTarget})`;
      } else {
        const kick = runQuiet('launchctl', ['kickstart', '-k', serviceTarget]);
        loaded = kick.ok;
        loadDetail = loaded
          ? `launchctl kickstart -k (${serviceTarget})`
          : `${boot.stderr} ${kick.stderr}`.trim();
      }
    } else if (platform === 'linux') {
      runQuiet('systemctl', ['--user', 'daemon-reload']);
      const en = runQuiet('systemctl', ['--user', 'enable', '--now', `${serviceId}.service`]);
      loaded = en.ok;
      loadDetail = loaded ? `systemctl --user enable --now ${serviceId}.service` : en.stderr;
    } else if (platform === 'win32') {
      const cr = runQuiet('schtasks', ['/create', '/tn', serviceId, '/xml', targetFile, '/f']);
      const run = cr.ok ? runQuiet('schtasks', ['/run', '/tn', serviceId]) : { ok: false, stderr: cr.stderr };
      loaded = cr.ok && run.ok;
      loadDetail = loaded ? `schtasks /create & /run ${serviceId}` : `${cr.stderr} ${run.stderr}`.trim();
    }
  }

  return {
    ok: true,
    ...meta,
    loaded,
    loadDetail,
  };
}

export function isPortFree(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.listen(port, host, () => {
      srv.close(() => resolve(true));
    });
  });
}

export async function findFreePortInRange(start = 8788, end = 8799) {
  for (let p = start; p <= end; p += 1) {
    if (await isPortFree(p)) return p;
  }
  const err = new Error(`端口 ${start}–${end} 全部被占用`);
  err.code = 'E-PORT';
  throw err;
}

function httpStatus(port, urlPath, timeoutMs = 1500, extraHeaders = {}) {
  return new Promise((resolve) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: urlPath,
        method: 'GET',
        headers: { Host: `127.0.0.1:${port}`, ...extraHeaders },
      },
      (res) => {
        res.resume();
        resolve(res.statusCode || 0);
      }
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolve(0);
    });
    req.on('error', () => resolve(0));
    req.end();
  });
}

async function waitServiceReady(port, { timeoutMs = 8000, child = null } = {}) {
  const deadline = Date.now() + timeoutMs;
  let up = false;
  while (Date.now() < deadline) {
    if ((await httpStatus(port, '/api/health')) === 200) {
      up = true;
      break;
    }
    if (child && child.exitCode !== null) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  const homeStatus = up ? await httpStatus(port, '/') : 0;
  const healthStatus = up ? await httpStatus(port, '/api/health') : 0;
  return { ok: up && homeStatus === 200 && healthStatus === 200, homeStatus, healthStatus, port };
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function isPidRunningWorkbench(pid, targetDir) {
  if (!isPidAlive(pid)) return false;
  if (process.platform === 'win32') return true;
  const realTarget = fs.existsSync(targetDir) ? fs.realpathSync(targetDir) : path.resolve(targetDir);
  const ps = runQuiet('ps', ['-p', String(pid), '-o', 'command=']);
  const cmd = ps.stdout || '';
  const exactAbs1 = path.join(path.resolve(targetDir), 'src', 'server.mjs');
  const exactAbs2 = path.join(realTarget, 'src', 'server.mjs');
  if (cmd.includes(exactAbs1) || cmd.includes(exactAbs2)) return true;
  if (/\bsrc\/server\.mjs\b/.test(cmd)) {
    const cwdOut = runQuiet('lsof', ['-a', '-p', String(pid), '-d', 'cwd', '-Fn']);
    const cwdLine = cwdOut.stdout.split(/\r?\n/).find((l) => l.startsWith('n'));
    if (cwdLine && cwdLine.slice(1) === realTarget) return true;
  }
  return false;
}

/**
 * 常驻拉起本地工作台（detached 后台进程，写 .workbench/server.pid，验真 / 与 /api/health 返回 200）
 */
async function startDetachedWorkbench(destDir, port, { depPath = '', homeDir = getHomeDir() } = {}) {
  const realDest = fs.existsSync(destDir) ? fs.realpathSync(destDir) : path.resolve(destDir);
  const serverScript = path.join(realDest, 'src', 'server.mjs');
  if (!fs.existsSync(serverScript)) {
    return { ok: false, homeStatus: 0, healthStatus: 0, port, pid: null, reason: '缺少 src/server.mjs' };
  }
  const wbMetaDir = path.join(realDest, '.workbench');
  fs.mkdirSync(wbMetaDir, { recursive: true });
  const logFile = path.join(wbMetaDir, 'server.log');
  const logFd = fs.openSync(logFile, 'a');
  let child;
  try {
    child = spawn(process.execPath, ['--no-warnings', serverScript], {
      cwd: realDest,
      detached: true,
      windowsHide: true,
      stdio: ['ignore', logFd, logFd],
      env: {
        ...process.env,
        ...(depPath ? { PATH: depPath } : {}),
        HOME: homeDir,
        WB_HOME: realDest,
        WORKBENCH_HOME: realDest,
        PORT: String(port),
        WB_TEST_PORT: String(port),
        HOST: '127.0.0.1',
      },
    });
  } finally {
    fs.closeSync(logFd);
  }

  const smoke = await waitServiceReady(port, { timeoutMs: 8000, child });
  if (!smoke.ok) {
    try {
      if (child.pid && isPidAlive(child.pid)) process.kill(child.pid, 'SIGTERM');
      await new Promise((r) => setTimeout(r, 150));
      if (child.pid && isPidAlive(child.pid)) process.kill(child.pid, 'SIGKILL');
    } catch {
      // ignore
    }
    return { ...smoke, pid: null, logFile };
  }

  child.unref();
  const pidInfo = {
    pid: child.pid,
    port,
    serverScript,
    logFile,
    startedAt: new Date().toISOString(),
  };
  writeJsonAtomic(path.join(wbMetaDir, 'server.pid'), pidInfo);
  return { ...smoke, pid: child.pid, logFile, detached: true };
}

function issueOneTimeLoginTicket(destDir, ttlMs = 300000) {
  const dbPath = path.join(destDir, 'workbench.sqlite');
  if (!fs.existsSync(dbPath)) return '';
  let db;
  try {
    db = new DatabaseSync(dbPath);
    const hasTable = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='login_tickets'")
      .get();
    if (!hasTable) return '';
    // 遵循 0001_base.sql CHECK (expires_at - created_at BETWEEN 1000 AND 300000)
    const clampedTtl = Math.max(1000, Math.min(300000, ttlMs));
    const ticket = `lt_${crypto.randomBytes(24).toString('base64url')}`;
    const ticketSha = sha256Hex(ticket);
    const now = Date.now();
    db.prepare(
      'INSERT INTO login_tickets(ticket_sha256, role, created_at, expires_at, used_at) VALUES (?, ?, ?, ?, NULL)'
    ).run(ticketSha, 'admin', now, now + clampedTtl);
    return ticket;
  } catch {
    return '';
  } finally {
    try { db?.close(); } catch { /* ignore */ }
  }
}

function copyTemplateTree(srcRoot, destRoot) {
  const walk = (srcDir, destDir, relBase = '') => {
    fs.mkdirSync(destDir, { recursive: true });
    for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {
      const name = ent.name;
      const rel = relBase ? `${relBase}/${name}` : name;
      if (SKIP_COPY_NAMES.has(name) && relBase === '') continue;
      if (rel === 'src/private' || rel.startsWith('src/private/')) continue;
      if (name.startsWith('acceptance-report-') || name.startsWith('test-fixtures-')) continue;
      const srcPath = path.join(srcDir, name);
      const destPath = path.join(destDir, name);
      if (ent.isDirectory()) {
        walk(srcPath, destPath, rel);
      } else if (ent.isFile()) {
        fs.copyFileSync(srcPath, destPath);
      }
    }
  };
  walk(srcRoot, destRoot);
}

function readSkillMeta() {
  const m = readJsonSafe(path.join(SKILL_ROOT, 'versions.manifest.json')) || {};
  return {
    skillVersion: String(m.skillVersion || '2.0.0'),
    schema: Number.isInteger(m?.workbenchSchema?.current) ? m.workbenchSchema.current : 2,
  };
}

function resolveTemplateVersion(templateDir) {
  const manifest = readJsonSafe(path.join(templateDir, 'core-manifest.json'));
  if (manifest?.version) return String(manifest.version);
  const pkg = readJsonSafe(path.join(templateDir, 'package.json'));
  if (pkg?.version) return String(pkg.version);
  return '2.0.0';
}

function buildPortAltCmd(originalArgs, nextPort) {
  const out = ['node', 'scripts/install-workbench.mjs'];
  let replaced = false;
  for (let i = 0; i < originalArgs.length; i += 1) {
    if (originalArgs[i] === '--port' && i + 1 < originalArgs.length) {
      out.push('--port', String(nextPort));
      replaced = true;
      i += 1;
    } else {
      out.push(originalArgs[i]);
    }
  }
  if (!replaced) out.push('--port', String(nextPort));
  return out.join(' ');
}

function rollbackDestDir(destDir, existedBefore) {
  try {
    if (!fs.existsSync(destDir)) return;
    if (!existedBefore) {
      fs.rmSync(destDir, { recursive: true, force: true });
    } else {
      for (const ent of fs.readdirSync(destDir)) {
        if (ent === '.DS_Store') continue;
        fs.rmSync(path.join(destDir, ent), { recursive: true, force: true });
      }
    }
  } catch {
    // ignore cleanup errors
  }
}

async function installWorkbench({
  dest,
  brand = '我的工作台',
  platforms = [],
  port = null,
  kbVault = '',
  noStart = false,
  autostart = false,
  serviceName = '',
  autostartDir = process.env.WB_AUTOSTART_DIR || '',
  loadAutostart = true,
  migrateFrom = '',
  acceptSystemDrive = false,
  showCredentials = false,
  botTokenName = 'WORKBENCH_BOT_TOKEN',
  templateDir = process.env.WB_TEMPLATE_DIR || DEFAULT_TEMPLATE_DIR,
  originalArgs = [],
  homeDir = getHomeDir(),
} = {}) {
  const effectiveBotTokenName = normalizeSecretName(botTokenName || 'WORKBENCH_BOT_TOKEN');
  const check = validateInstallDest(dest, { acceptSystemDrive, homeDir, originalArgs });
  if (!check.ok) {
    const err = new Error([check.reason, `recommendedWorkDir: ${check.recommendedWorkDir}`, check.altCmd].join('\n'));
    err.code = check.code;
    err.validation = check;
    throw err;
  }

  const srcTemplate = path.resolve(templateDir);
  if (!fs.existsSync(srcTemplate)) {
    throw new Error(`工作台模板目录不存在：${srcTemplate}`);
  }

  const destDir = check.dest;
  const existedBefore = fs.existsSync(destDir);

  // P1-5：落盘前先校验指定端口是否空闲（非迁移且会占用端口时），占用则零写入并给出可直接复制的替代命令
  let chosenPort;
  if (Number.isInteger(port) && port > 0) {
    if (!migrateFrom && (!noStart || autostart)) {
      const free = await isPortFree(port);
      if (!free) {
        let suggestedPort = null;
        try {
          suggestedPort = await findFreePortInRange(8788, 8799);
        } catch {
          suggestedPort = null;
        }
        const altLine = suggestedPort
          ? `建议改用空闲端口 ${suggestedPort}，可直接执行：${buildPortAltCmd(originalArgs, suggestedPort)}`
          : '8788–8799 端口均已被占用，请释放一个端口后重试';
        const err = new Error(
          `端口 ${port} 已被占用（EADDRINUSE / E-PORT），尚未写入任何文件，可直接换端口重试。\n${altLine}`
        );
        err.code = 'EADDRINUSE';
        err.port = port;
        err.suggestedPort = suggestedPort;
        throw err;
      }
    }
    chosenPort = port;
  } else {
    chosenPort = await findFreePortInRange(8788, 8799);
  }

  const deps = probeLocalDeps({ homeDir });
  const skillMeta = readSkillMeta();
  const wbVersion = resolveTemplateVersion(srcTemplate);
  const nowIso = new Date().toISOString();
  const effectiveServiceName = serviceName || defaultServiceName(process.platform);

  // §4.1 P0-3：若落在 /Users/Shared/ai-team-<uid>，创建后立即 chmod 700
  if (process.platform === 'darwin' && /^\/Users\/Shared\/ai-team-\d+(?:\/|$)/.test(destDir)) {
    const sharedRoot = destDir.match(/^(\/Users\/Shared\/ai-team-\d+)/)[1];
    fs.mkdirSync(sharedRoot, { recursive: true, mode: 0o700 });
    try {
      fs.chmodSync(sharedRoot, 0o700);
    } catch {
      // ignore
    }
  }

  let credentials = null;
  let botTokenSecret = null;
  let loginUrl = '';
  let installed = null;
  let smoke = null;
  let autostartResult = null;

  try {
    // 1. 复制模板骨架（不带私有层、不带旧数据）
    copyTemplateTree(srcTemplate, destDir);

    // 2. 生成 user/workbench.json（schema 2）
    // P1-2：安装时只记 depsProbedAt，不写 depsRefreshedAt（置 null），必须等阶段 3 运行 --refresh-deps 才写入，保证 s3-deps 闸门真实生效
    const userDir = path.join(destDir, 'user');
    fs.mkdirSync(userDir, { recursive: true });
    const platList = Array.isArray(platforms)
      ? platforms.map((s) => String(s).trim()).filter(Boolean)
      : String(platforms || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

    const userConfig = {
      schema: 2,
      homeDir: destDir,
      brand: { name: String(brand || '我的工作台'), subtitle: '个人与团队协作工作台' },
      listen: { host: '127.0.0.1', port: chosenPort },
      platforms: { use: platList, overrides: {} },
      adapters: {
        kb: { mode: kbVault ? 'obsidian-local' : 'none', vaultDir: kbVault ? path.resolve(kbVault) : '' },
        session: { mode: 'manual' },
        mediaProbe: { ffprobe: deps.ffprobe },
        videoAi: { mode: 'none' },
        supervisor: { mode: 'auto', serviceName: effectiveServiceName },
      },
      publishDetect: {
        enabled: true,
        deep: {
          enabled: false,
          egoBrowserBin: deps.egoBrowser,
          maxDailyRuns: 4,
          reserveNightSlot: { count: 1, hour: '22:00' },
        },
        match: { l4Fallback: false },
        editWindowDays: 3,
        connectors: {},
      },
      depsProbedAt: deps.probedAt,
      depsRefreshedAt: null,
    };
    writeJsonAtomic(path.join(userDir, 'workbench.json'), userConfig);

    // 3. 仅非 --migrate-from 时生成新 config.json（0600，只存 sha256）；迁移模式交由 A3b 字段级迁移产出
    if (!migrateFrom) {
      const adminKey = randomKey('wba_');
      const readonlyKey = randomKey('wbr_');
      const botKey = randomKey('wbb_');
      const cfgObj = {
        version: 2,
        schema: 2,
        listen: { host: '127.0.0.1', port: chosenPort },
        allowed_hosts: ['127.0.0.1', 'localhost', `127.0.0.1:${chosenPort}`, `localhost:${chosenPort}`],
        keys: {
          admin_sha256: sha256Hex(adminKey),
          readonly_sha256: sha256Hex(readonlyKey),
          bot_sha256: sha256Hex(botKey),
        },
        bot_names: [...DEFAULT_BOT_NAMES],
        session_ttl_sec: 604800,
      };
      const cfgPath = path.join(destDir, 'config.json');
      fs.writeFileSync(cfgPath, JSON.stringify(cfgObj, null, 2) + '\n', 'utf8');
      try {
        fs.chmodSync(cfgPath, 0o600);
      } catch {
        // ignore on filesystems without POSIX mode
      }
      credentials = { adminKey, readonlyKey, botKey };
      loginUrl = `http://127.0.0.1:${chosenPort}/#/login`;
    }

    // 4. 写 .workbench/installed.json（唯一版本基准，§7.1）
    const wbMetaDir = path.join(destDir, '.workbench');
    fs.mkdirSync(wbMetaDir, { recursive: true });
    const manifestPath = path.join(destDir, 'core-manifest.json');
    const coreManifestSha256 = fs.existsSync(manifestPath) ? sha256Hex(fs.readFileSync(manifestPath)) : null;

    installed = {
      schema: 2,
      workbenchVersion: wbVersion,
      skillVersion: skillMeta.skillVersion,
      installedAt: nowIso,
      updatedAt: nowIso,
      installMode: migrateFrom ? 'migrated-from-1.x' : 'fresh',
      migratedFrom: migrateFrom ? { fromDir: path.resolve(migrateFrom), at: nowIso, report: null } : null,
      components: {
        core: { version: wbVersion, coreManifestSha256 },
        db: { chain: 'v2', lastMigration: '0005_leads_qa', path: 'workbench.sqlite' },
        views: {
          overview: wbVersion,
          works: wbVersion,
          calendar: wbVersion,
          inspirations: wbVersion,
          qa: wbVersion,
          ops: wbVersion,
        },
        adapters: {
          kb: userConfig.adapters.kb.mode,
          session: userConfig.adapters.session.mode,
          mediaProbe: deps.ffprobe ? 'ffprobe' : 'none',
          videoAi: 'none',
          supervisor: process.platform === 'darwin' ? 'launchd' : process.platform === 'win32' ? 'task-scheduler' : 'systemd',
        },
        modules: [],
        userConfigSchema: 2,
      },
      history: [
        {
          at: nowIso,
          from: null,
          to: wbVersion,
          path: migrateFrom ? 'migrate-1x-to-2' : 'fresh',
          result: 'ok',
          report: null,
        },
      ],
    };
    writeJsonAtomic(path.join(wbMetaDir, 'installed.json'), installed);

    // 5. 启动服务（P1-3）：
    //    - 开启 --autostart：由系统自启（launchd/systemd/schtasks）接管拉起，并在 !noStart && loadAutostart 时等待 /api/health 200
    //    - 未开启 --autostart 且未指定 --no-start：以 detached 后台进程常驻启动并记录 .workbench/server.pid，返回时服务真正活着、loginUrl 立即可打开
    const depPath = buildDepPath({
      nodeBin: process.execPath,
      ffprobe: deps.ffprobe,
      egoBrowser: deps.egoBrowser,
      git: deps.git,
      homeDir,
    });

    if (autostart) {
      autostartResult = installAutostart({
        target: destDir,
        port: chosenPort,
        appId: effectiveServiceName,
        appName: String(brand || '我的工作台'),
        homeDir,
        autostartDir,
        loadService: loadAutostart,
        deps,
      });
      if (!noStart && loadAutostart && fs.existsSync(path.join(destDir, 'src', 'server.mjs'))) {
        smoke = await waitServiceReady(chosenPort, { timeoutMs: 10000 });
        if (!smoke.ok) {
          throw new Error(`工作台自启拉起验真失败（首页 ${smoke.homeStatus} / 健康检查 ${smoke.healthStatus}）`);
        }
      }
    } else if (!noStart && fs.existsSync(path.join(destDir, 'src', 'server.mjs'))) {
      smoke = await startDetachedWorkbench(destDir, chosenPort, { depPath, homeDir });
      if (!smoke.ok) {
        throw new Error(`工作台启动验真失败（首页 ${smoke.homeStatus} / 健康检查 ${smoke.healthStatus}，日志：${smoke.logFile || '无'}）`);
      }
    }

    // 2.0 真实工作台额外验真 Bot 鉴权路由（防 config.json 缺 bot_names 导致 Bot API 全 403）
    if (!migrateFrom && smoke?.ok && credentials?.botKey && fs.existsSync(path.join(destDir, 'src', 'api', 'works.mjs'))) {
      const botApiStatus = await httpStatus(chosenPort, '/api/works/production-queue?undispatched=1', 2500, {
        Authorization: `Bearer ${credentials.botKey}`,
        'X-Bot-Name': 'growth',
      });
      smoke = { ...smoke, botApiStatus };
      if (botApiStatus !== 200) {
        throw new Error(`工作台 Bot 接口冒烟失败（GET /api/works/production-queue 返回 ${botApiStatus}，预期 200）`);
      }
    }

    // 安装与启动验真均通过后，再将 wbb_ Bot 令牌写入全 CLI 通用密钥文件（0700/0600），避免失败回滚误覆写旧令牌
    if (credentials) {
      const secretsDir = resolveSecretsDir({ homeDir });
      botTokenSecret = writeSecretFile(effectiveBotTokenName, credentials.botKey, { secretsDir });
    }

    // 签发真正的一次性 lt_ 登录票据（5 分钟有效，满足 0001_base.sql CHECK 约束，不把长期 adminKey 放进 URL）
    if (!migrateFrom && smoke?.ok) {
      const ticket = issueOneTimeLoginTicket(destDir, 300000);
      if (ticket) {
        loginUrl = `http://127.0.0.1:${chosenPort}/?key=${ticket}`;
      }
    }
  } catch (err) {
    // Fail-closed 回滚：若本次安装已拉起后台进程，先停进程释放端口，再清理新建目录（确保不留孤儿进程与半成品）
    if (smoke?.pid) {
      try {
        process.kill(smoke.pid, 'SIGTERM');
      } catch {
        // ignore if already exited
      }
    }
    rollbackDestDir(destDir, existedBefore);
    throw err;
  }

  return {
    ok: true,
    dest: destDir,
    port: chosenPort,
    workbenchVersion: wbVersion,
    warnings: check.warnings,
    deps,
    installed,
    configCreated: !migrateFrom,
    ...(showCredentials && credentials ? { credentials } : {}),
    botTokenSecret,
    loginUrl,
    running: Boolean(smoke?.ok),
    pid: smoke?.pid ?? null,
    smoke,
    autostart: autostartResult,
  };
}

function findExistingAutostartMeta(dir, { platform = process.platform, homeDir = getHomeDir(), autostartDir = process.env.WB_AUTOSTART_DIR || '' } = {}) {
  const metaPath = path.join(dir, '.workbench', 'autostart.json');
  const meta = readJsonSafe(metaPath);
  if (meta?.filePath && fs.existsSync(meta.filePath)) {
    return meta;
  }
  const userCfg = readJsonSafe(path.join(dir, 'user', 'workbench.json')) || {};
  const appId = meta?.appId || userCfg?.adapters?.supervisor?.serviceName || defaultServiceName(platform);
  const defaultPath = resolveAutostartPath({ platform, appId, homeDir, autostartDir, dest: dir });
  if (fs.existsSync(defaultPath)) {
    return {
      appId,
      platform,
      filePath: defaultPath,
      port: userCfg?.listen?.port || 8788,
      logDir: meta?.logDir || '',
    };
  }
  return null;
}

/**
 * §4.3 第 8 步（P0-4 + P1-2 + P2-9）：重探 ffprobe / ego-browser 写回 user/workbench.json（含 depsRefreshedAt），
 * 若已配自启则重写 DEP_PATH 并经自启重启；未配自启但后台常驻进程在跑时自动以新 DEP_PATH 重启后台进程。
 */
async function refreshWorkbenchDeps(
  target,
  {
    restart = true,
    platform = process.platform,
    homeDir = getHomeDir(),
    autostartDir = process.env.WB_AUTOSTART_DIR || '',
    loadService = true,
  } = {}
) {
  if (!target || !String(target).trim()) {
    throw new Error('缺少必需参数 --target <工作台目录>');
  }
  const rawDir = path.resolve(target);
  const dir = fs.existsSync(rawDir) ? fs.realpathSync(rawDir) : rawDir;
  if (!fs.existsSync(dir)) {
    throw new Error(`工作台目录不存在：${dir}`);
  }
  const cfgPath = path.join(dir, 'user', 'workbench.json');
  const current = readJsonSafe(cfgPath) || { schema: 2 };
  const deps = probeLocalDeps({ platform, homeDir });
  const next = {
    ...current,
    adapters: {
      ...(current.adapters || {}),
      mediaProbe: { ...((current.adapters && current.adapters.mediaProbe) || {}), ffprobe: deps.ffprobe },
    },
    publishDetect: {
      ...(current.publishDetect || {}),
      deep: {
        ...((current.publishDetect && current.publishDetect.deep) || {}),
        egoBrowserBin: deps.egoBrowser,
      },
    },
    depsRefreshedAt: deps.probedAt,
  };
  writeJsonAtomic(cfgPath, next);

  let autostartUpdated = false;
  let autostartResult = null;
  let detachedRestarted = false;
  let newPid = null;
  let restartStatusLine = '未运行后台服务（已写回配置，启动工作台后生效）';

  const existingAuto = findExistingAutostartMeta(dir, { platform, homeDir, autostartDir });
  if (existingAuto) {
    autostartResult = installAutostart({
      target: dir,
      port: next?.listen?.port || existingAuto.port || 8788,
      appId: existingAuto.appId,
      appName: next?.brand?.name || 'AI 团队工作台',
      platform,
      homeDir,
      autostartDir: path.dirname(existingAuto.filePath),
      loadService: restart && loadService,
      deps,
      logDir: existingAuto.logDir || '',
    });
    autostartUpdated = true;
    restartStatusLine = `开机自启 PATH 已重写并${restart && loadService ? '重载服务' : '跳过重启'}`;
  } else if (restart) {
    // P2-9：未配自启但 .workbench/server.pid 指向当前工作台的常驻进程在跑 → 优雅重启并注入新 DEP_PATH
    const pidFile = path.join(dir, '.workbench', 'server.pid');
    const pidMeta = readJsonSafe(pidFile);
    const oldPid = Number(pidMeta?.pid || 0);
    const runPort = Number(pidMeta?.port || next?.listen?.port || 8788);
    if (oldPid && isPidRunningWorkbench(oldPid, dir)) {
      try {
        process.kill(oldPid, 'SIGTERM');
      } catch {
        // ignore
      }
      const deadline = Date.now() + 3000;
      while (Date.now() < deadline && !(await isPortFree(runPort))) {
        await new Promise((r) => setTimeout(r, 150));
      }
      const depPath = buildDepPath({
        nodeBin: process.execPath,
        ffprobe: deps.ffprobe,
        egoBrowser: deps.egoBrowser,
        git: deps.git,
        platform,
        homeDir,
      });
      const restarted = await startDetachedWorkbench(dir, runPort, { depPath, homeDir });
      if (restarted.ok) {
        detachedRestarted = true;
        newPid = restarted.pid;
        restartStatusLine = `后台常驻工作台已用新 PATH 重启（PID ${newPid}，端口 ${runPort}）`;
      } else {
        restartStatusLine = `已写回配置，但后台重启未就绪（端口 ${runPort}），请手动重启工作台`;
      }
    }
  }

  const ffprobeOk = Boolean(deps.ffprobe && fs.existsSync(deps.ffprobe));
  const summaryLines = [
    `媒体规格检查：${ffprobeOk ? `可用（${deps.ffprobe}）` : '不可用（未安装 ffprobe）'}`,
    `ego-browser：${deps.egoBrowser ? `已识别（${deps.egoBrowser}${deps.egoLite?.version ? `，v${deps.egoLite.version}` : ''}）` : deps.egoLite?.installed ? `已装应用（via=${deps.egoLite.via}，需完成首启后命令行才进 PATH）` : '未安装'}`,
    `服务刷新：${restartStatusLine}`,
  ];

  return {
    ok: true,
    target: dir,
    deps,
    configPath: cfgPath,
    depsRefreshedAt: next.depsRefreshedAt,
    autostartUpdated,
    autostart: autostartResult,
    detachedRestarted,
    pid: newPid,
    summaryLines,
  };
}

/**
 * P1-6：写入发布自动检测配置（user/workbench.json 的 publishDetect.connectors 与 deep.enabled），
 * 绝不写入任何明文密钥（公众号凭据只放 DS Bot 安全保险箱）。
 */
function configurePublishDetect(
  target,
  {
    bilibiliMid = '',
    enableWechatMp = false,
    wechatMpMode = 'freepublish',
    enableDeep = [],
    disableDetect = [],
    platform = process.platform,
    homeDir = getHomeDir(),
    autostartDir = process.env.WB_AUTOSTART_DIR || '',
  } = {}
) {
  if (!target || !String(target).trim()) {
    throw new Error('缺少必需参数 --target <工作台目录>');
  }
  const rawDir = path.resolve(target);
  const dir = fs.existsSync(rawDir) ? fs.realpathSync(rawDir) : rawDir;
  const cfgPath = path.join(dir, 'user', 'workbench.json');
  if (!fs.existsSync(cfgPath)) {
    throw new Error(`未找到工作台配置文件：${cfgPath}`);
  }
  const current = readJsonSafe(cfgPath);
  if (!current || typeof current !== 'object') {
    throw new Error(`工作台配置文件格式无效：${cfgPath}`);
  }

  const pd = current.publishDetect && typeof current.publishDetect === 'object' ? { ...current.publishDetect } : { enabled: true };
  const deep = pd.deep && typeof pd.deep === 'object' ? { ...pd.deep } : { enabled: false, maxDailyRuns: 4 };
  const connectors = pd.connectors && typeof pd.connectors === 'object' ? { ...pd.connectors } : {};

  if (bilibiliMid) {
    const cleanMid = String(bilibiliMid).trim();
    if (!/^\d{1,20}$/.test(cleanMid)) {
      throw new Error(`B站主页数字 ID（--bilibili-mid）格式非法：${cleanMid}`);
    }
    connectors.bilibili = { ...(connectors.bilibili || {}), enabled: true, mid: cleanMid };
  }

  if (enableWechatMp) {
    const mode = wechatMpMode === 'masssend' ? 'masssend' : 'freepublish';
    connectors.wechat_mp = {
      ...(connectors.wechat_mp || {}),
      enabled: true,
      publishMode: mode,
      credentialsViaSecretVault: ['WECHAT_MP_APPID', 'WECHAT_MP_APPSECRET'],
    };
  }

  const deepList = (Array.isArray(enableDeep) ? enableDeep : String(enableDeep || '').split(','))
    .map((s) => s.trim())
    .filter(Boolean);
  for (const plat of deepList) {
    if (!ALLOWED_DEEP_PLATFORMS.has(plat)) {
      throw new Error(`不支持深查配置的平台：${plat}（允许：${[...ALLOWED_DEEP_PLATFORMS].join(', ')}）`);
    }
    connectors[plat] = { ...(connectors[plat] || {}), enabled: true, deepEnabled: true };
    deep.enabled = true;
  }

  const disableList = (Array.isArray(disableDetect) ? disableDetect : String(disableDetect || '').split(','))
    .map((s) => s.trim())
    .filter(Boolean);
  for (const plat of disableList) {
    connectors[plat] = { ...(connectors[plat] || {}), enabled: false, deepEnabled: false };
  }
  if (!Object.values(connectors).some((v) => v && v.deepEnabled === true)) {
    deep.enabled = false;
  }

  const next = {
    ...current,
    publishDetect: {
      ...pd,
      enabled: true,
      deep,
      connectors,
    },
  };
  writeJsonAtomic(cfgPath, next);

  const status = readWorkbenchStatus(dir, { platform, homeDir, autostartDir });
  return {
    ok: true,
    target: dir,
    configPath: cfgPath,
    publishDetect: next.publishDetect,
    status,
  };
}

export function readWorkbenchStatus(
  target,
  { platform = process.platform, homeDir = getHomeDir(), autostartDir = process.env.WB_AUTOSTART_DIR || '' } = {}
) {
  if (!target || !String(target).trim()) {
    throw new Error('缺少必需参数 --target <工作台目录>');
  }
  const rawDir = path.resolve(target);
  const dir = fs.existsSync(rawDir) ? fs.realpathSync(rawDir) : rawDir;
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw new Error(`工作台目录不存在：${dir}`);
  }
  const cfgPath = path.join(dir, 'user', 'workbench.json');
  const instPath = path.join(dir, '.workbench', 'installed.json');
  if (!fs.existsSync(cfgPath) && !fs.existsSync(instPath)) {
    throw new Error(`目录不是有效工作台（缺少 user/workbench.json 与 .workbench/installed.json）：${dir}`);
  }

  const cfg = readJsonSafe(cfgPath) || {};
  const ffprobePath = cfg?.adapters?.mediaProbe?.ffprobe || '';
  const ffprobeOk = Boolean(ffprobePath && fs.existsSync(ffprobePath));
  let mediaProbeLine;
  if (ffprobeOk) {
    mediaProbeLine = '媒体规格检查：可用';
  } else {
    const hostFfprobe = probeLocalDeps({ platform, homeDir }).ffprobe;
    mediaProbeLine = hostFfprobe
      ? '媒体规格检查：不可用（已安装但工作台看不到，请按 README.md#hive-start 首屏原句核验）'
      : '媒体规格检查：不可用（未安装）';
  }

  // P2-10：严格以 enabled === true || deepEnabled === true 判为已启用（不把禁用状态的旧 mid 计入）
  const connectors = cfg?.publishDetect?.connectors || {};
  const enabledPlatforms = Object.entries(connectors)
    .filter(([, v]) => v && (v.enabled === true || v.deepEnabled === true))
    .map(([k]) => k);
  const enabledLabels = enabledPlatforms.map((id) => PLATFORM_LABELS_ZH[id] || id);

  const existingAuto = findExistingAutostartMeta(dir, { platform, homeDir, autostartDir });
  const autostartConfigured = Boolean(existingAuto);
  const kbMode = String(cfg?.adapters?.kb?.mode || cfg?.kb?.mode || 'none');
  const kbVaultDir = String(cfg?.adapters?.kb?.vaultDir || cfg?.kb?.vault_dir || '');

  const lines = [
    mediaProbeLine,
    `发布自动检测：可检测 ${enabledPlatforms.length} 个平台${enabledLabels.length ? `（${enabledLabels.join('、')}）` : ''}`,
    `开机自启：${autostartConfigured ? `已配置（${existingAuto.appId}）` : '未配置'}`,
    `知识库绑定：${kbMode !== 'none' && kbVaultDir ? `${kbMode}（${kbVaultDir}）` : '未绑定（mode=none）'}`,
  ];
  return {
    ok: true,
    target: dir,
    ffprobeOk,
    enabledPlatforms,
    autostartConfigured,
    autostart: existingAuto,
    kb: { mode: kbMode, vaultDir: kbVaultDir },
    lines,
  };
}

/**
 * 独立启用已安装工作台的开机自启（支持 --enable-autostart --target <目录>）：
 * 若已有手动 detached 进程占位，先平滑停止再交由系统自启拉起。
 */
async function enableWorkbenchAutostart(
  target,
  {
    port = null,
    appId = '',
    platform = process.platform,
    homeDir = getHomeDir(),
    autostartDir = process.env.WB_AUTOSTART_DIR || '',
    loadService = true,
  } = {}
) {
  if (!target || !String(target).trim()) {
    throw new Error('缺少必需参数 --target <工作台目录>');
  }
  const rawDir = path.resolve(target);
  const dir = fs.existsSync(rawDir) ? fs.realpathSync(rawDir) : rawDir;
  if (!fs.existsSync(path.join(dir, 'src', 'server.mjs'))) {
    throw new Error(`目标目录不是有效工作台（缺少 src/server.mjs）：${dir}`);
  }
  const pidFile = path.join(dir, '.workbench', 'server.pid');
  const pidMeta = readJsonSafe(pidFile);
  if (loadService && pidMeta?.pid && isPidRunningWorkbench(Number(pidMeta.pid), dir)) {
    try {
      process.kill(Number(pidMeta.pid), 'SIGTERM');
      const runPort = Number(port || pidMeta.port || 8788);
      const deadline = Date.now() + 3000;
      while (Date.now() < deadline && !(await isPortFree(runPort))) {
        await new Promise((r) => setTimeout(r, 150));
      }
    } catch {
      // ignore
    }
  }
  const autostart = installAutostart({
    target: dir,
    port,
    appId,
    platform,
    homeDir,
    autostartDir,
    loadService,
  });
  return {
    ok: true,
    action: 'enable-autostart',
    target: dir,
    autostart,
    status: readWorkbenchStatus(dir, { platform, homeDir, autostartDir }),
  };
}

/**
 * 关闭已安装工作台的开机自启（--disable-autostart --target <目录>），不删任何业务数据。
 */
function disableWorkbenchAutostart(
  target,
  {
    appId = '',
    platform = process.platform,
    homeDir = getHomeDir(),
    autostartDir = process.env.WB_AUTOSTART_DIR || '',
    unloadService = true,
  } = {}
) {
  if (!target || !String(target).trim()) {
    throw new Error('缺少必需参数 --target <工作台目录>');
  }
  const rawDir = path.resolve(target);
  const dir = fs.existsSync(rawDir) ? fs.realpathSync(rawDir) : rawDir;
  const existing = findExistingAutostartMeta(dir, { platform, homeDir, autostartDir });
  const serviceId = appId || existing?.appId || defaultServiceName(platform);
  if (unloadService) {
    if (platform === 'darwin') {
      runQuiet('launchctl', ['bootout', `gui/${resolveCurrentUid()}/${serviceId}`]);
    } else if (platform === 'linux') {
      runQuiet('systemctl', ['--user', 'disable', '--now', `${serviceId}.service`]);
    } else if (platform === 'win32') {
      runQuiet('schtasks', ['/end', '/tn', serviceId]);
      runQuiet('schtasks', ['/delete', '/tn', serviceId, '/f']);
    }
  }
  const filesToRemove = [
    existing?.filePath,
    existing?.wrapperPath,
    existing?.launcherPath,
    path.join(dir, '.workbench', 'autostart.json'),
  ].filter(Boolean);
  for (const f of filesToRemove) {
    try {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    } catch {
      // ignore
    }
  }
  const cfgPath = path.join(dir, 'user', 'workbench.json');
  const current = readJsonSafe(cfgPath);
  if (current && typeof current === 'object') {
    const next = {
      ...current,
      adapters: {
        ...(current.adapters || {}),
        supervisor: { ...((current.adapters && current.adapters.supervisor) || {}), mode: 'none' },
      },
    };
    writeJsonAtomic(cfgPath, next);
  }
  return {
    ok: true,
    action: 'disable-autostart',
    target: dir,
    appId: serviceId,
    removed: filesToRemove.length,
    status: readWorkbenchStatus(dir, { platform, homeDir, autostartDir }),
  };
}

/**
 * 把 Obsidian 知识库目录回绑到已安装工作台（--bind-kb-vault <路径> --target <目录>），
 * 同步写入 user/workbench.json（adapters.kb + kb）与可选的 ~/.dsbot-hive/state.json（vaultPath）。
 */
async function bindKbVault(
  target,
  vaultDir,
  {
    platform = process.platform,
    homeDir = getHomeDir(),
    autostartDir = process.env.WB_AUTOSTART_DIR || '',
    stateFile = '',
    restart = true,
  } = {}
) {
  if (!target || !String(target).trim()) {
    throw new Error('缺少必需参数 --target <工作台目录>');
  }
  if (!vaultDir || !String(vaultDir).trim()) {
    throw new Error('缺少必需参数 --bind-kb-vault <知识库目录>');
  }
  const rawTarget = path.resolve(target);
  const dir = fs.existsSync(rawTarget) ? fs.realpathSync(rawTarget) : rawTarget;
  const resolvedVault = fs.existsSync(path.resolve(vaultDir))
    ? fs.realpathSync(path.resolve(vaultDir))
    : path.resolve(vaultDir);
  if (!fs.existsSync(resolvedVault) || !fs.statSync(resolvedVault).isDirectory()) {
    throw new Error(`知识库目录不存在或不是目录：${resolvedVault}`);
  }
  const cfgPath = path.join(dir, 'user', 'workbench.json');
  const current = readJsonSafe(cfgPath);
  if (!current || typeof current !== 'object') {
    throw new Error(`未找到有效工作台配置：${cfgPath}`);
  }
  const next = {
    ...current,
    adapters: {
      ...(current.adapters || {}),
      kb: {
        ...((current.adapters && current.adapters.kb) || {}),
        mode: 'obsidian-local',
        vaultDir: resolvedVault,
      },
    },
    kb: {
      ...(current.kb || {}),
      mode: 'obsidian-local',
      vault_dir: resolvedVault,
    },
  };
  writeJsonAtomic(cfgPath, next);

  // 同步回写 state.json.vaultPath（仅当 state.json 已存在时，保 0600 原子写）
  const resolvedStateFile =
    stateFile || process.env.DSBOT_HIVE_STATE_FILE || path.join(homeDir, '.dsbot-hive', 'state.json');
  let stateUpdated = false;
  const st = readJsonSafe(resolvedStateFile);
  if (st && typeof st === 'object') {
    st.vaultPath = resolvedVault;
    if (!st.vaultName) st.vaultName = path.basename(resolvedVault).replace(/[^A-Za-z0-9_-]/g, '') || 'kb';
    st.updatedAt = new Date().toISOString();
    writeJsonAtomic(resolvedStateFile, st, 0o600);
    stateUpdated = true;
  }

  let restarted = false;
  if (restart) {
    const pidFile = path.join(dir, '.workbench', 'server.pid');
    const pidMeta = readJsonSafe(pidFile);
    if (pidMeta?.pid && isPidRunningWorkbench(Number(pidMeta.pid), dir)) {
      const runPort = Number(pidMeta.port || next?.listen?.port || 8788);
      try {
        process.kill(Number(pidMeta.pid), 'SIGTERM');
      } catch { /* ignore */ }
      const deadline = Date.now() + 3000;
      while (Date.now() < deadline && !(await isPortFree(runPort))) {
        await new Promise((r) => setTimeout(r, 150));
      }
      const res = await startDetachedWorkbench(dir, runPort, { homeDir });
      restarted = res.ok;
    }
  }

  return {
    ok: true,
    action: 'bind-kb-vault',
    target: dir,
    vaultDir: resolvedVault,
    mode: 'obsidian-local',
    stateUpdated,
    restarted,
    status: readWorkbenchStatus(dir, { platform, homeDir, autostartDir }),
  };
}

// ---- 2.10.2 阶段二 --complete 放行与文件白名单（缺口3，设计 3.2）----
// 执行前核对 ~/.dsbot-hive/orders/ 与 proofs/ 中该 <工作台原号> 已「已提交」且目标目录实体身份一致；
// 放行后仅允许新建白名单路径，严禁创建、覆盖或修改任何 templates/workbench-shell/ 模板件。
const COMPLETE_WHITELIST_EXACT = new Set([
  'config.json', 'state.json', 'workbench.sqlite', 'workbench.sqlite-wal', 'workbench.sqlite-shm',
]);
export function isCompleteWhitelist(rel) {
  const p = String(rel).split(path.sep).join('/').replace(/^\.\//, '');
  if (COMPLETE_WHITELIST_EXACT.has(p)) return true;
  if (p.startsWith('user/') || p.startsWith('node_modules/') || p.startsWith('launchd/')) return true;
  if (/(^|\/)(start-workbench\.(vbs|cmd|sh|plist|desktop|service)|[^/]+\.(plist|desktop|service))$/.test(p)) return true;
  return false;
}
export function workbenchTemplateManifest() {
  const root = path.join(SKILL_ROOT, 'templates', 'workbench-shell');
  const out = new Map();
  (function walk(d) {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) walk(p);
      else if (ent.isFile()) out.set(path.relative(root, p).split(path.sep).join('/'), sha256Hex(fs.readFileSync(p)));
    }
  })(root);
  return out;
}
export function verifyCompleteOrder(order, target, homeDir = getHomeDir()) {
  if (!/^[0-9a-f]{64}$/.test(String(order || ''))) return { ok: false, reason: '工作台原号格式不符' };
  const hive = path.join(homeDir, '.dsbot-hive');
  let row = null;
  try {
    for (const name of fs.readdirSync(path.join(hive, 'orders'))) {
      if (!name.endsWith('.json')) continue;
      const obj = JSON.parse(fs.readFileSync(path.join(hive, 'orders', name), 'utf8'));
      for (const r of (Array.isArray(obj) ? obj : [obj])) if (r && r['原号'] === order) row = r;
    }
  } catch { return { ok: false, reason: '订单登记不可读' }; }
  if (!row) return { ok: false, reason: '未找到工作台登记' };
  if (row['类型'] !== '工作台') return { ok: false, reason: '登记类型不是工作台' };
  if (!['已提交', '完成'].includes(row['子状态'])) return { ok: false, reason: '工作台登记未提交' };
  if (path.resolve(String(row['目标'] || '')) !== path.resolve(String(target || ''))) return { ok: false, reason: '目标与登记不符' };
  let proof;
  try { proof = JSON.parse(fs.readFileSync(path.join(hive, 'proofs', order + '-workbench.json'), 'utf8')); }
  catch { return { ok: false, reason: '提交证明缺失或不可读' }; }
  if (proof['工作台原号'] !== order) return { ok: false, reason: '证明原号不符' };
  if (path.resolve(String(proof['目标'] || '')) !== path.resolve(String(target || ''))) return { ok: false, reason: '证明目标不符' };
  let st;
  try { st = fs.statSync(target); } catch { return { ok: false, reason: '目标不存在' }; }
  const ent = Array.isArray(proof['实体']) ? proof['实体'] : [];
  if (!st.isDirectory() || Number(ent[0]) !== Number(st.dev) || Number(ent[1]) !== Number(st.ino)) return { ok: false, reason: '目标目录实体身份不符' };
  return { ok: true, row, proof };
}
export function verifyCompleteTemplates(target) {
  const manifest = workbenchTemplateManifest();
  for (const [rel, sha] of manifest) {
    const p = path.join(target, rel);
    if (!fs.existsSync(p) || !fs.statSync(p).isFile()) return { ok: false, reason: '模板件缺失：' + rel };
    if (sha256Hex(fs.readFileSync(p)) !== sha) return { ok: false, reason: '模板件被改：' + rel };
  }
  return { ok: true, count: manifest.size };
}
export function writeCompleteFile(target, rel, data) {
  const norm = String(rel).split(path.sep).join('/').replace(/^\.\//, '');
  if (workbenchTemplateManifest().has(norm)) throw new Error('严禁创建、覆盖或修改模板件：' + norm);
  if (!isCompleteWhitelist(norm)) throw new Error('不在 --complete 白名单：' + norm);
  const p = path.join(target, norm);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, data, { flag: 'wx', mode: 0o600 });
  return p;
}
function completeWorkbench(target, order, { name = '我的工作台', platforms = [], port = null, homeDir = getHomeDir() } = {}) {
  const v = verifyCompleteOrder(order, target, homeDir);
  if (!v.ok) throw new Error('工作台补全未获放行：' + v.reason);
  const t = verifyCompleteTemplates(target);
  if (!t.ok) throw new Error('目标与模板清单不符：' + t.reason);
  const created = [];
  const userCfgPath = path.join(target, 'user', 'workbench.json');
  if (!fs.existsSync(userCfgPath)) {
    writeCompleteFile(target, 'user/workbench.json', JSON.stringify({
      schema: 2, homeDir: path.resolve(target), brand: { name: String(name || '我的工作台'), subtitle: '个人与团队协作工作台' },
      listen: { host: '127.0.0.1', port: Number.isInteger(port) ? port : 8788 },
      platforms: { use: platforms, overrides: {} },
    }, null, 2) + '\n');
    created.push('user/workbench.json');
  }
  for (const [rel, body] of [['config.json', '{}\n'], ['state.json', '{}\n']]) {
    if (!fs.existsSync(path.join(target, rel))) { writeCompleteFile(target, rel, body); created.push(rel); }
  }
  return { ok: true, action: 'complete', target: path.resolve(target), order, created, templateCount: t.count };
}
function completeCli(argv) {
  let target = '', order = '', name = '我的工作台', platforms = '', port = null, asJson = false;
  for (let i = 0; i < argv.length; i += 1) {
    const f = argv[i];
    if (f === '--complete') target = argv[++i] || '';
    else if (f === '--order') order = argv[++i] || '';
    else if (f === '--name') name = argv[++i] || name;
    else if (f === '--platforms') platforms = argv[++i] || '';
    else if (f === '--port') port = Number(argv[++i]);
    else if (f === '--json') asJson = true;
    else rejectWrite();
  }
  if (!target || !order) rejectWrite();
  const res = completeWorkbench(target, order, {
    name, platforms: String(platforms).split(',').map((x) => x.trim()).filter(Boolean), port,
  });
  return asJson ? JSON.stringify(res) : `已完成工作台补全（${res.target}）`;
}
function query(argv) {
  if (argv.includes('--complete')) return completeCli(argv);
  let target, dest, autostartDir, status = false, json = false;
  if (argv.length === 1 && ['--help', '-h'].includes(argv[0])) {
    return 'node scripts/install-workbench.mjs --status --target <工作台目录> [--json]\n' + stopped;
  }
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === '--status') status = true;
    else if (flag === '--json') json = true;
    else if (['--target', '--dest', '--autostart-dir'].includes(flag)) {
      const value = argv[++i];
      if (!value || value.startsWith('-')) rejectWrite();
      if (flag === '--target') target = value;
      else if (flag === '--dest') dest = value;
      else autostartDir = value;
    } else rejectWrite();
  }
  if (!status) rejectWrite();
  const result = readWorkbenchStatus(target || dest, { autostartDir });
  return json ? JSON.stringify(result, null, 2) : result.lines.join('\n');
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
  try {
    console.log(query(process.argv.slice(2)));
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
