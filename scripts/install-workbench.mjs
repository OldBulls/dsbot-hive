#!/usr/bin/env node
/**
 * 2.0 工作台安装器（scripts/install-workbench.mjs · §4.3）
 *
 * 用法：
 *   node scripts/install-workbench.mjs --dest <目录> --brand "<名称>" [--platforms ...]
 *        [--port 8788] [--kb-vault <目录>] [--no-start] [--json]
 *        [--migrate-from <1.x 工作台目录>] [--accept-system-drive] [--template-dir <模板目录>]
 *   node scripts/install-workbench.mjs --refresh-deps --target <工作台目录> [--json]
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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SKILL_ROOT = path.resolve(__dirname, '..');
const DEFAULT_TEMPLATE_DIR = path.join(SKILL_ROOT, 'templates', 'workbench-shell');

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

function isDirEmpty(dir) {
  if (!fs.existsSync(dir)) return true;
  const entries = fs.readdirSync(dir).filter((name) => name !== '.DS_Store');
  return entries.length === 0;
}

export function recommendWorkDir({ platform = process.platform, homeDir = os.homedir() } = {}) {
  const hasSpace = /\s/.test(homeDir);
  const hasNonAscii = /[^\x00-\x7f]/.test(homeDir);
  if (platform === 'win32') {
    if (!hasSpace && !hasNonAscii && !/^[cC]:/.test(homeDir)) return path.join(homeDir, 'ai-team');
    return 'D:\\ai-team';
  }
  if (!hasSpace) return path.join(homeDir, 'ai-team');
  return '/opt/ai-team';
}

export function validateInstallDest(
  dest,
  { platform = process.platform, acceptSystemDrive = false, homeDir = os.homedir(), originalArgs = [] } = {}
) {
  const warnings = [];
  const raw = String(dest || '').trim();
  const recommendedWorkDir = recommendWorkDir({ platform, homeDir });
  const suggestedDest = platform === 'win32' ? `${recommendedWorkDir}\\workbench` : path.join(recommendedWorkDir, 'workbench');
  const buildAltCmd = () => {
    const out = ['node', 'scripts/install-workbench.mjs'];
    let replaced = false;
    for (let i = 0; i < originalArgs.length; i += 1) {
      if (originalArgs[i] === '--dest' && i + 1 < originalArgs.length) {
        out.push('--dest', suggestedDest);
        replaced = true;
        i += 1;
      } else {
        out.push(originalArgs[i]);
      }
    }
    if (!replaced) out.push('--dest', suggestedDest);
    return out.join(' ');
  };

  if (!raw) {
    return { ok: false, code: 'E-DEST-EMPTY', reason: '未指定安装目录 --dest', recommendedWorkDir, altCmd: buildAltCmd() };
  }
  if (/\s/.test(raw)) {
    return { ok: false, code: 'E-DEST-SPACE', reason: '安装路径不能包含空格', recommendedWorkDir, altCmd: buildAltCmd() };
  }
  const hasNonAscii = /[^\x00-\x7f]/.test(raw);
  if (hasNonAscii) {
    if (platform === 'win32') {
      return {
        ok: false,
        code: 'E-DEST-NON-ASCII-WIN',
        reason: 'Windows 安装路径不能包含中文或非 ASCII 字符',
        recommendedWorkDir,
        altCmd: buildAltCmd(),
      };
    }
    warnings.push('安装路径含非 ASCII 字符，macOS / Linux 已放行，如遇个别工具兼容问题可迁至纯英文目录');
  }
  if (platform === 'win32' && /^[cC]:[\\/]/.test(raw) && !acceptSystemDrive) {
    return {
      ok: false,
      code: 'E-DEST-SYSTEM-DRIVE',
      reason: '默认不建议安装在 Windows 系统盘（C 盘），若确需安装请追加 --accept-system-drive',
      recommendedWorkDir,
      altCmd: buildAltCmd(),
    };
  }
  const resolved = path.resolve(raw);
  if (fs.existsSync(resolved) && !isDirEmpty(resolved)) {
    return {
      ok: false,
      code: 'E-DEST-NOT-EMPTY',
      reason: `目标目录已存在且非空：${resolved}`,
      recommendedWorkDir,
      altCmd: buildAltCmd(),
    };
  }
  return { ok: true, dest: resolved, warnings, recommendedWorkDir };
}

function locateExecutable(name, extraCandidates = []) {
  const candidates = [];
  for (const c of extraCandidates) {
    if (c && fs.existsSync(c)) return c;
  }
  try {
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    const out = execFileSync(cmd, [name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const first = out.split(/\r?\n/)[0]?.trim();
    if (first && fs.existsSync(first)) return first;
  } catch {
    // ignore
  }
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return '';
}

export function probeLocalDeps() {
  const home = os.homedir();
  const ffprobe = locateExecutable('ffprobe', [
    '/opt/homebrew/bin/ffprobe',
    '/usr/local/bin/ffprobe',
    '/usr/bin/ffprobe',
  ]);
  const egoBrowser = locateExecutable('ego-browser', [
    path.join(home, '.local', 'bin', 'ego-browser'),
    '/usr/local/bin/ego-browser',
  ]);
  return {
    ffprobe,
    egoBrowser,
    probedAt: new Date().toISOString(),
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
  migrateFrom = '',
  acceptSystemDrive = false,
  templateDir = process.env.WB_TEMPLATE_DIR || DEFAULT_TEMPLATE_DIR,
  originalArgs = [],
} = {}) {
  const check = validateInstallDest(dest, { acceptSystemDrive, originalArgs });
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
  const chosenPort = Number.isInteger(port) && port > 0 ? port : await findFreePortInRange(8788, 8799);
  const deps = probeLocalDeps();
  const skillMeta = readSkillMeta();
  const wbVersion = resolveTemplateVersion(srcTemplate);
  const nowIso = new Date().toISOString();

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
      supervisor: { mode: 'auto', serviceName: process.platform === 'darwin' ? 'com.local.ai-workbench' : 'ai-workbench' },
    },
    publishDetect: {
      enabled: true,
      deep: {
        enabled: Boolean(deps.egoBrowser),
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
    smoke,
  };
}

export function refreshWorkbenchDeps(target) {
  const dir = path.resolve(target);
  const cfgPath = path.join(dir, 'user', 'workbench.json');
  const current = readJsonSafe(cfgPath) || { schema: 2 };
  const deps = probeLocalDeps();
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
  return { ok: true, target: dir, deps, configPath: cfgPath };
}

export function readWorkbenchStatus(target) {
  const dir = path.resolve(target);
  const cfg = readJsonSafe(path.join(dir, 'user', 'workbench.json')) || {};
  const ffprobePath = cfg?.adapters?.mediaProbe?.ffprobe || '';
  const ffprobeOk = Boolean(ffprobePath && fs.existsSync(ffprobePath));
  const connectors = cfg?.publishDetect?.connectors || {};
  const enabledPlatforms = Object.entries(connectors)
    .filter(([, v]) => v && (v.enabled === true || v.deepEnabled === true || v.mid))
    .map(([k]) => k);
  const lines = [
    `媒体规格检查：${ffprobeOk ? '可用' : '不可用（未安装或工作台看不到）'}`,
    `发布自动检测：可检测 ${enabledPlatforms.length} 个平台${enabledPlatforms.length ? `（${enabledPlatforms.join('、')}）` : ''}`,
    '开机自启：未配置',
  ];
  return { ok: true, target: dir, ffprobeOk, enabledPlatforms, lines };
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

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = parseArgs(process.argv.slice(2));
  (async () => {
    if (opts.status) {
      const res = readWorkbenchStatus(opts.target || opts.dest);
      console.log(opts.json ? JSON.stringify(res, null, 2) : res.lines.join('\n'));
      return;
    }
    if (opts.refreshDeps) {
      const res = refreshWorkbenchDeps(opts.target || opts.dest);
      console.log(opts.json ? JSON.stringify(res, null, 2) : `已刷新依赖路径：ffprobe=${res.deps.ffprobe || '未找到'} ego-browser=${res.deps.egoBrowser || '未找到'}`);
      return;
    }
    const res = await installWorkbench(opts);
    if (opts.json) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(`工作台安装完成：${res.dest}（版本 ${res.workbenchVersion}，端口 ${res.port}）`);
      if (res.credentials) console.log(`管理员一次性密钥（仅打印一次）：${res.credentials.adminKey}`);
    }
  })().catch((err) => {
    console.error(err?.message || err);
    process.exit(1);
  });
}
