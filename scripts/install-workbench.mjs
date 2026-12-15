#!/usr/bin/env node
/**
 * 2.0 工作台安装器（scripts/install-workbench.mjs · §4.3 / P0-3 / P0-4 / P1-10 / P1-13）
 *
 * 用法：
 *   node scripts/install-workbench.mjs --dest <目录> --brand "<名称>" [--platforms ...]
 *        [--port 8788] [--kb-vault <目录>] [--no-start] [--autostart] [--service-name <id>]
 *        [--autostart-dir <目录>] [--no-load-autostart] [--json]
 *        [--migrate-from <1.x 工作台目录>] [--accept-system-drive] [--template-dir <模板目录>]
 *   node scripts/install-workbench.mjs --refresh-deps --target <工作台目录> [--no-restart] [--json]
 *   node scripts/install-workbench.mjs --status --target <工作台目录> [--json]
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  escapeXml,
  quoteSystemd,
  recommendWorkDir,
  resolveCurrentUid,
  validateInstallDest,
} from './lib/paths.mjs';
import { detectEgoLite } from './preflight.mjs';

export { recommendWorkDir, validateInstallDest };

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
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
  'bin',
  'launchd',
  'state.json',
  'config.json',
  'workbench.sqlite',
  'workbench.sqlite-wal',
  'workbench.sqlite-shm',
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
  return quoteSystemd(str).slice(1, -1);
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
 * 渲染三端自启模板（macOS launchd plist 做 XML 转义；Linux systemd 做双引号转义；Windows 生成 .cmd + .xml）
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
  const effectiveLogDir =
    logDir ||
    (platform === 'win32'
      ? path.win32.join(homeDir, '.dsbot-hive', 'logs', serviceId)
      : path.join(homeDir, '.dsbot-hive', 'logs', serviceId));

  if (platform === 'darwin') {
    const tmpl = fs.readFileSync(path.join(AUTOSTART_TMPL_DIR, 'macos-launchagent.plist.tmpl'), 'utf8');
    // ProgramArguments 中 /bin/sh -c 内的双引号字符串先做 shell 转义再整体 XML 转义
    const content = replacePlaceholders(tmpl, {
      APP_ID: escapeXml(serviceId),
      APP_NAME: escapeXml(appName),
      WORKDIR: escapeXml(escapeShellDoubleQuoted(resolvedDest)),
      NODE_BIN: escapeXml(escapeShellDoubleQuoted(nodeBin)),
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

  // Windows: .cmd wrapper + scheduled task XML
  const cmdTmpl = fs.readFileSync(path.join(AUTOSTART_TMPL_DIR, 'windows-start-workbench.cmd.tmpl'), 'utf8');
  const xmlTmpl = fs.readFileSync(path.join(AUTOSTART_TMPL_DIR, 'windows-scheduled-task.xml.tmpl'), 'utf8');
  const cmdContent = replacePlaceholders(cmdTmpl, {
    WORKDIR: resolvedDest,
    NODE_BIN: nodeBin,
    DEP_PATH: effectiveDepPath,
    PORT: String(port),
    ALLOWED_HOSTS: allowedHosts,
  });
  const xmlContent = replacePlaceholders(xmlTmpl, {
    APP_ID: escapeXml(serviceId),
    APP_NAME: escapeXml(appName),
    WORKDIR: escapeXml(resolvedDest),
    NODE_BIN: escapeXml(nodeBin),
    DEP_PATH: escapeXml(effectiveDepPath),
    PORT: escapeXml(String(port)),
    WINDOWS_USER: escapeXml(windowsUser),
  });
  return {
    platform: 'win32',
    appId: serviceId,
    depPath: effectiveDepPath,
    logDir: effectiveLogDir,
    files: [
      { kind: 'cmd', content: cmdContent },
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

export function installAutostart({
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
  if (platform === 'win32') {
    wrapperPath = path.join(dir, 'start-workbench.cmd');
    const cmdObj = rendered.files.find((f) => f.kind === 'cmd');
    const xmlObj = rendered.files.find((f) => f.kind === 'xml');
    fs.writeFileSync(wrapperPath, cmdObj.content, 'utf8');
    fs.writeFileSync(targetFile, xmlObj.content, 'utf16le');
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
    logDir: rendered.logDir,
    port: effectivePort,
    depPath,
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(wbMetaDir, 'autostart.json'), JSON.stringify(meta, null, 2) + '\n', 'utf8');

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
    fs.writeFileSync(userCfgPath, JSON.stringify(nextCfg, null, 2) + '\n', 'utf8');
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
        // plist 已声明 RunAtLoad=true，bootstrap 即刻拉起；避免立刻 kickstart -k 触发 ThrottleInterval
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

function isPortFree(port, host = '127.0.0.1') {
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

function httpStatus(port, urlPath, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: urlPath, method: 'GET', headers: { Host: `127.0.0.1:${port}` } },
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

export async function installWorkbench({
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
  templateDir = process.env.WB_TEMPLATE_DIR || DEFAULT_TEMPLATE_DIR,
  originalArgs = [],
  homeDir = getHomeDir(),
} = {}) {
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

  const chosenPort = Number.isInteger(port) && port > 0 ? port : await findFreePortInRange(8788, 8799);
  const deps = probeLocalDeps({ homeDir });
  const skillMeta = readSkillMeta();
  const wbVersion = resolveTemplateVersion(srcTemplate);
  const nowIso = new Date().toISOString();
  const effectiveServiceName = serviceName || defaultServiceName(process.platform);

  // 1. 复制模板骨架（不带私有层、不带旧数据）
  copyTemplateTree(srcTemplate, destDir);

  // 2. 生成 user/workbench.json（schema 2）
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
    depsRefreshedAt: deps.probedAt,
  };
  fs.writeFileSync(path.join(userDir, 'workbench.json'), JSON.stringify(userConfig, null, 2) + '\n', 'utf8');

  // 3. 仅非 --migrate-from 时生成新 config.json（0600，只存 sha256）；迁移模式交由 A3b 字段级迁移产出
  let credentials = null;
  let loginUrl = '';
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
    loginUrl = `http://127.0.0.1:${chosenPort}/?key=${adminKey}`;
  }

  // 4. 写 .workbench/installed.json（唯一版本基准，§7.1）
  const wbMetaDir = path.join(destDir, '.workbench');
  fs.mkdirSync(wbMetaDir, { recursive: true });
  const manifestPath = path.join(destDir, 'core-manifest.json');
  const coreManifestSha256 = fs.existsSync(manifestPath) ? sha256Hex(fs.readFileSync(manifestPath)) : null;

  const installed = {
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
  fs.writeFileSync(path.join(wbMetaDir, 'installed.json'), JSON.stringify(installed, null, 2) + '\n', 'utf8');

  // 5. 若非 --no-start，做一次服务启动验真（验 / 与 /api/health 返回 200）
  let smoke = null;
  if (!noStart && fs.existsSync(path.join(destDir, 'src', 'server.mjs'))) {
    const child = spawn(process.execPath, ['src/server.mjs'], {
      cwd: destDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        WB_HOME: destDir,
        WORKBENCH_HOME: destDir,
        PORT: String(chosenPort),
        WB_TEST_PORT: String(chosenPort),
        HOST: '127.0.0.1',
      },
    });
    let up = false;
    for (let i = 0; i < 40; i += 1) {
      if ((await httpStatus(chosenPort, '/api/health')) === 200) {
        up = true;
        break;
      }
      if (child.exitCode !== null) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    const homeStatus = up ? await httpStatus(chosenPort, '/') : 0;
    const healthStatus = up ? await httpStatus(chosenPort, '/api/health') : 0;
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 150));
    if (child.exitCode === null) child.kill('SIGKILL');
    smoke = { ok: up && homeStatus === 200 && healthStatus === 200, homeStatus, healthStatus, port: chosenPort };
    if (!smoke.ok) {
      throw new Error(`工作台启动冒烟失败（首页 ${homeStatus} / 健康检查 ${healthStatus}）`);
    }
  }

  // 6. 可选开机自启（§4.3 第 7 步：注入 DEP_PATH + 入口文件存在性守卫）
  let autostartResult = null;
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
    credentials,
    loginUrl,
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
 * §4.3 第 8 步（P0-4）：重探 ffprobe / ego-browser 写入 user/workbench.json，
 * 若已配置开机自启则重写 DEP_PATH 并重启服务，输出中文能力摘要。
 */
export function refreshWorkbenchDeps(
  target,
  {
    restart = true,
    platform = process.platform,
    homeDir = getHomeDir(),
    autostartDir = process.env.WB_AUTOSTART_DIR || '',
    loadService = true,
  } = {}
) {
  const rawDir = path.resolve(target);
  const dir = fs.existsSync(rawDir) ? fs.realpathSync(rawDir) : rawDir;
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
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  fs.writeFileSync(cfgPath, JSON.stringify(next, null, 2) + '\n', 'utf8');

  let autostartUpdated = false;
  let autostartResult = null;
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
  }

  const ffprobeOk = Boolean(deps.ffprobe && fs.existsSync(deps.ffprobe));
  const summaryLines = [
    `媒体规格检查：${ffprobeOk ? `可用（${deps.ffprobe}）` : '不可用（未安装 ffprobe）'}`,
    `ego-browser：${deps.egoBrowser ? `已识别（${deps.egoBrowser}）` : deps.egoLite?.installed ? `已装应用（via=${deps.egoLite.via}，需完成首启后命令行才进 PATH）` : '未安装'}`,
    `开机自启 PATH：${autostartUpdated ? `已重写并${restart && loadService ? '尝试重启服务' : '跳过重启'}` : '未配置自启（已跳过）'}`,
  ];

  return {
    ok: true,
    target: dir,
    deps,
    configPath: cfgPath,
    autostartUpdated,
    autostart: autostartResult,
    summaryLines,
  };
}

export function readWorkbenchStatus(
  target,
  { platform = process.platform, homeDir = getHomeDir(), autostartDir = process.env.WB_AUTOSTART_DIR || '' } = {}
) {
  const rawDir = path.resolve(target);
  const dir = fs.existsSync(rawDir) ? fs.realpathSync(rawDir) : rawDir;
  const cfg = readJsonSafe(path.join(dir, 'user', 'workbench.json')) || {};
  const ffprobePath = cfg?.adapters?.mediaProbe?.ffprobe || '';
  const ffprobeOk = Boolean(ffprobePath && fs.existsSync(ffprobePath));
  let mediaProbeLine;
  if (ffprobeOk) {
    mediaProbeLine = '媒体规格检查：可用';
  } else {
    const hostFfprobe = probeLocalDeps({ platform, homeDir }).ffprobe;
    mediaProbeLine = hostFfprobe
      ? '媒体规格检查：不可用（已安装但工作台看不到，请运行 --refresh-deps）'
      : '媒体规格检查：不可用（未安装）';
  }

  const connectors = cfg?.publishDetect?.connectors || {};
  const enabledPlatforms = Object.entries(connectors)
    .filter(([, v]) => v && (v.enabled === true || v.deepEnabled === true || v.mid))
    .map(([k]) => k);
  const enabledLabels = enabledPlatforms.map((id) => PLATFORM_LABELS_ZH[id] || id);

  const existingAuto = findExistingAutostartMeta(dir, { platform, homeDir, autostartDir });
  const autostartConfigured = Boolean(existingAuto);

  const lines = [
    mediaProbeLine,
    `发布自动检测：可检测 ${enabledPlatforms.length} 个平台${enabledLabels.length ? `（${enabledLabels.join('、')}）` : ''}`,
    `开机自启：${autostartConfigured ? `已配置（${existingAuto.appId}）` : '未配置'}`,
  ];
  return {
    ok: true,
    target: dir,
    ffprobeOk,
    enabledPlatforms,
    autostartConfigured,
    autostart: existingAuto,
    lines,
  };
}

function parseArgs(argv) {
  const opts = {
    dest: '',
    target: '',
    brand: '我的工作台',
    platforms: '',
    port: null,
    kbVault: '',
    noStart: false,
    autostart: false,
    serviceName: '',
    autostartDir: process.env.WB_AUTOSTART_DIR || '',
    loadAutostart: true,
    restart: true,
    json: false,
    migrateFrom: '',
    acceptSystemDrive: false,
    refreshDeps: false,
    status: false,
    templateDir: process.env.WB_TEMPLATE_DIR || DEFAULT_TEMPLATE_DIR,
    originalArgs: [...argv],
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--dest') opts.dest = argv[++i] || '';
    else if (a === '--target') opts.target = argv[++i] || '';
    else if (a === '--brand') opts.brand = argv[++i] || '我的工作台';
    else if (a === '--platforms') opts.platforms = argv[++i] || '';
    else if (a === '--port') opts.port = Number(argv[++i]);
    else if (a === '--kb-vault') opts.kbVault = argv[++i] || '';
    else if (a === '--no-start') opts.noStart = true;
    else if (a === '--autostart') opts.autostart = true;
    else if (a === '--service-name') opts.serviceName = argv[++i] || '';
    else if (a === '--autostart-dir') opts.autostartDir = argv[++i] || '';
    else if (a === '--no-load-autostart') opts.loadAutostart = false;
    else if (a === '--no-restart') opts.restart = false;
    else if (a === '--json') opts.json = true;
    else if (a === '--migrate-from') opts.migrateFrom = argv[++i] || '';
    else if (a === '--accept-system-drive') opts.acceptSystemDrive = true;
    else if (a === '--refresh-deps') opts.refreshDeps = true;
    else if (a === '--status') opts.status = true;
    else if (a === '--template-dir') opts.templateDir = argv[++i] || opts.templateDir;
    else throw new Error(`未知参数：${a}`);
  }
  return opts;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  const opts = parseArgs(process.argv.slice(2));
  (async () => {
    if (opts.status) {
      const res = readWorkbenchStatus(opts.target || opts.dest, { autostartDir: opts.autostartDir });
      console.log(opts.json ? JSON.stringify(res, null, 2) : res.lines.join('\n'));
      return;
    }
    if (opts.refreshDeps) {
      const res = refreshWorkbenchDeps(opts.target || opts.dest, {
        restart: opts.restart,
        autostartDir: opts.autostartDir,
        loadService: opts.loadAutostart,
      });
      console.log(opts.json ? JSON.stringify(res, null, 2) : res.summaryLines.join('\n'));
      return;
    }
    const res = await installWorkbench(opts);
    if (opts.json) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(`工作台安装完成：${res.dest}（版本 ${res.workbenchVersion}，端口 ${res.port}）`);
      if (res.loginUrl) {
        console.log(`一次性登录链接（10 分钟内有效，请尽快打开）：${res.loginUrl}`);
      }
      if (res.autostart) {
        console.log(`开机自启已配置：${res.autostart.appId}（${res.autostart.filePath}）`);
      }
    }
  })().catch((err) => {
    console.error(err?.message || err);
    process.exit(1);
  });
}
