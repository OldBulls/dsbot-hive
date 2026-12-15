#!/usr/bin/env node
/**
 * dsbot-hive 2.0 按阶段预检脚本（scripts/preflight.mjs · §4.1 / §5.1 / §18.1）
 *
 * 用法：
 *   node scripts/preflight.mjs --stage <0..7> [--dest <目录>] [--state-file <路径>] [--json]
 *
 * 硬规则：
 * - 按阶段返回最小字段集，每次现探不缓存（过度工程 4）；
 * - 阶段 1–7 先做前置链校验，未完成前置阶段即返回 blocking: [E-STAGE-ORDER] 并退出 1（P1-6）；
 * - 阶段 0 的 E-MODEL-NONE 降为 warning，不阻断（P1-7）；
 * - Linux 准确识别 musl（Alpine 等）并报 E-LIBC-MUSL（P2-10）；
 * - 严禁包含任何 NAS / 外置硬盘 / 网络共享挂载检查项或相关告警（v11 §18.1）。
 */
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  compareSemverFull,
  detectDsBotRuntimeStatus,
  detectDshHostVersion,
  detectDualSkillCopies,
  detectPluginCompatibility,
  findDshProfilePackageDirs,
  getDsBotLegacyRoots,
  getDshCandidateRoots,
  recommendWorkDir,
  satisfiesSemverRange,
  validateInstallDest,
} from './lib/paths.mjs';

export { detectDsBotRuntimeStatus, detectPluginCompatibility, satisfiesSemverRange };

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const SKILL_ROOT = path.resolve(__dirname, '..');

const DS_BOT_BASELINE = '0.4.12';
const NODE_MIN_MAJOR = 22;
const NODE_MIN_MINOR = 19;

const MODEL_ENV_KEYS = ['DEEPSEEK_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY'];
const MODEL_CLI_BINS = ['claude', 'codex', 'gemini', 'agy', 'opencode'];

// 阶段前置依赖表（§4）
export const STAGE_PREREQ_TABLE = Object.freeze({
  0: { required: [], allowSkipped: [] },
  1: { required: ['s0-probe'], allowSkipped: [] },
  2: { required: ['s1-install'], allowSkipped: [] },
  3: { required: ['s2-workbench'], allowSkipped: [] },
  4: { required: ['s3-deps'], allowSkipped: [] },
  5: { required: ['s2-workbench', 's3-deps'], allowSkipped: ['s4-xpan'] },
  6: { required: ['s5-team'], allowSkipped: ['s4-xpan'] },
  7: { required: ['s6-verify'], allowSkipped: ['s4-xpan'] },
});

const LEGACY_STEP_MAP = Object.freeze({
  probe: 's0-probe',
  'host-ready': 's1-install',
  'skills-installed': 's3-deps',
  'bot-roster': 's5-team',
});

function parseSemver(str) {
  const m = String(str || '').match(/(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/);
  if (!m) return null;
  return { raw: m[0], major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), prerelease: m[4] || '' };
}

function cmpSemver(a, b) {
  return compareSemverFull(parseSemver(a)?.raw || a, parseSemver(b)?.raw || b);
}

function cmpMajorMinor(verA, verB) {
  const [a1 = 0, a2 = 0] = String(verA || '').split('.').map((x) => Number.parseInt(x, 10) || 0);
  const [b1 = 0, b2 = 0] = String(verB || '').split('.').map((x) => Number.parseInt(x, 10) || 0);
  if (a1 !== b1) return a1 - b1;
  return a2 - b2;
}

function defaultRunCmd(bin, args = [], timeoutMs = 4000, env = process.env) {
  try {
    const res = spawnSync(bin, args, {
      encoding: 'utf8',
      timeout: timeoutMs,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const stdout = String(res.stdout || '').trim();
    const stderr = String(res.stderr || '').trim();
    const ok = !res.error && res.status === 0;
    return { ok, stdout, stderr };
  } catch (err) {
    return {
      ok: false,
      stdout: typeof err?.stdout === 'string' ? err.stdout.trim() : '',
      stderr: typeof err?.stderr === 'string' ? err.stderr.trim() : '',
    };
  }
}

function locateBin(name, { platform = process.platform, env = process.env, runCmd = defaultRunCmd, extraPaths = [] } = {}) {
  const finder = platform === 'win32' ? 'where.exe' : 'which';
  const r = runCmd(finder, [name], 3000, env);
  if (r.ok && r.stdout) {
    const first = r.stdout.split(/\r?\n/)[0]?.trim();
    if (first) return first;
  }
  for (const p of extraPaths) {
    if (p && fs.existsSync(p)) return p;
  }
  return '';
}

function readJsonSafe(file) {
  try {
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function normalizeCompletedSteps(state) {
  const completed = new Set();
  const skipped = new Set();
  for (const s of Array.isArray(state?.completedSteps) ? state.completedSteps : []) {
    const val = String(s);
    completed.add(val);
    if (LEGACY_STEP_MAP[val]) completed.add(LEGACY_STEP_MAP[val]);
  }
  for (const s of Array.isArray(state?.skippedSteps) ? state.skippedSteps : []) {
    skipped.add(String(s));
  }
  for (const s of Array.isArray(state?.skippedOptionalSteps) ? state.skippedOptionalSteps : []) {
    skipped.add(String(s));
  }
  return { completed, skipped };
}

export function checkStagePrereqs(stage, state) {
  const spec = STAGE_PREREQ_TABLE[stage];
  if (!spec) return [];
  const { completed, skipped } = normalizeCompletedSteps(state);
  const missing = [];
  for (const reqStep of spec.required) {
    if (!completed.has(reqStep)) missing.push(reqStep);
  }
  for (const optStep of spec.allowSkipped) {
    if (!completed.has(optStep) && !skipped.has(optStep)) {
      missing.push(`${optStep}（完成或运行 state-ctl.mjs skip --step ${optStep} 跳过）`);
    }
  }
  if (missing.length === 0) return [];
  return [
    {
      code: 'E-STAGE-ORDER',
      msg: `请先完成前置阶段：${missing.join('、')}（完成后运行 state-ctl.mjs verify-and-advance --step <阶段 id>）`,
      missing,
    },
  ];
}

/**
 * §5.1 P2-10: Linux glibc / musl 检测（Alpine 等无 getconf / GNU ldd 也不报命令不存在）
 */
export function detectLinuxLibc({ runCmd = defaultRunCmd, fsMod = fs } = {}) {
  const gc = runCmd('getconf', ['GNU_LIBC_VERSION'], 2500);
  if (gc.ok && gc.stdout) {
    const m = gc.stdout.match(/glibc\s+(\d+\.\d+)/i) || gc.stdout.match(/(\d+\.\d+)/);
    if (m) return { family: 'glibc', version: m[1], raw: gc.stdout };
  }

  // 检查 /lib/ld-musl-*.so.1
  try {
    if (fsMod.existsSync('/lib')) {
      const ents = fsMod.readdirSync('/lib');
      if (ents.some((n) => /^ld-musl-.*\.so\.1$/.test(n))) {
        return { family: 'musl', version: '', raw: '/lib/ld-musl-*.so.1' };
      }
    }
  } catch {
    // ignore
  }

  const ldd = runCmd('ldd', ['--version'], 2500);
  const combined = `${ldd.stdout}\n${ldd.stderr}`.trim();
  if (/musl/i.test(combined)) {
    const mv = combined.match(/Version\s+(\d+\.\d+(?:\.\d+)?)/i);
    return { family: 'musl', version: mv ? mv[1] : '', raw: combined.split(/\r?\n/)[0] || 'musl' };
  }
  const gv = combined.match(/(\d+\.\d+)/);
  if (gv) return { family: 'glibc', version: gv[1], raw: combined.split(/\r?\n/)[0] || '' };
  return { family: 'unknown', version: '', raw: '' };
}

/**
 * §4.1 P5: ego-lite 跨平台探测规格
 */
export function detectEgoLite({
  platform = process.platform,
  homeDir = os.homedir(),
  env = process.env,
  runCmd = defaultRunCmd,
  fsMod = fs,
} = {}) {
  if (platform === 'linux') {
    return { supported: false, installed: false, via: null, version: '', bin: '' };
  }

  if (platform === 'darwin') {
    const bin = locateBin('ego-browser', {
      platform,
      env,
      runCmd,
      extraPaths: [
        path.join(homeDir, '.local', 'bin', 'ego-browser'),
        '/opt/homebrew/bin/ego-browser',
        '/usr/local/bin/ego-browser',
      ],
    });
    if (bin && fsMod.existsSync(bin)) {
      const vr = runCmd(bin, ['--version'], 3000, env);
      const firstLine = (vr.stdout || vr.stderr || '').split(/\r?\n/)[0]?.trim() || '';
      return { supported: true, installed: true, via: 'cli', version: firstLine, bin };
    }
    const appDir = '/Applications/ego lite.app';
    const runningVerFile = path.join(homeDir, '.local', 'share', 'ego', 'lite_running_version');
    if (fsMod.existsSync(appDir) || fsMod.existsSync(runningVerFile)) {
      let ver = '';
      if (fsMod.existsSync(runningVerFile)) {
        try {
          ver = fsMod.readFileSync(runningVerFile, 'utf8').trim().split(/\r?\n/)[0] || '';
        } catch {
          // ignore
        }
      }
      if (!ver && fsMod.existsSync(path.join(appDir, 'Contents', 'Info.plist'))) {
        try {
          const plist = fsMod.readFileSync(path.join(appDir, 'Contents', 'Info.plist'), 'utf8');
          const m = /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/.exec(plist);
          if (m) ver = m[1].trim();
        } catch {
          // ignore
        }
      }
      return { supported: true, installed: true, via: 'app', version: ver, bin: '' };
    }
    return { supported: true, installed: false, via: null, version: '', bin: '' };
  }

  // Windows
  const bin = locateBin('ego-browser', { platform, env, runCmd });
  if (bin) {
    const vr = runCmd(bin, ['--version'], 3000, env);
    const firstLine = (vr.stdout || vr.stderr || '').split(/\r?\n/)[0]?.trim() || '';
    return { supported: true, installed: true, via: 'cli', version: firstLine, bin };
  }
  const exePath = 'C:\\Program Files\\Citro Labs\\ego lite\\Application\\ego.exe';
  if (fsMod.existsSync(exePath)) {
    return { supported: true, installed: true, via: 'app', version: '', bin: exePath };
  }
  const wg = runCmd('winget', ['list', '--id', 'CitroLabs.EgoLite'], 5000, env);
  if (wg.ok && /CitroLabs\.EgoLite/i.test(wg.stdout)) {
    return { supported: true, installed: true, via: 'winget', version: '', bin: '' };
  }
  return { supported: true, installed: false, via: null, version: '', bin: '' };
}

function detectOsInfo({ platform = process.platform, arch = process.arch, runCmd = defaultRunCmd, fsMod = fs } = {}) {
  const blocking = [];
  const warnings = [];
  let release = os.release();
  let build = 0;

  if (platform === 'darwin') {
    const vr = runCmd('sw_vers', ['-productVersion']);
    if (vr.ok && vr.stdout) release = vr.stdout;
    if (release && cmpMajorMinor(release, '13.5') < 0) {
      blocking.push({ code: 'E-VER-OS', msg: `macOS 版本 ${release} 低于最低门槛 13.5，请先升级系统` });
    }
  } else if (platform === 'win32') {
    const parts = String(release).split('.');
    build = Number.parseInt(parts[2] || '0', 10) || 0;
    const is32 = arch === 'ia32' || arch === 'arm';
    if (is32 || build < 19041) {
      blocking.push({ code: 'E-VER-OS', msg: `Windows 版本不满足最低门槛（需 64 位 Build >= 19041，当前 ${arch} Build ${build}）` });
    }
  } else if (platform === 'linux') {
    const is32 = arch === 'ia32' || arch === 'arm';
    if (is32) {
      blocking.push({ code: 'E-VER-OS', msg: `Linux 架构 ${arch} 不支持，需 64 位 x64/arm64` });
    }
    const libc = detectLinuxLibc({ runCmd, fsMod });
    if (libc.family === 'musl') {
      blocking.push({
        code: 'E-LIBC-MUSL',
        msg: '当前为 musl 系统如 Alpine，暂不支持，请换 Ubuntu / Debian / Fedora / Arch 等 glibc >= 2.28 发行版',
      });
    } else if (libc.family === 'glibc' && libc.version && cmpMajorMinor(libc.version, '2.28') < 0) {
      blocking.push({
        code: 'E-VER-OS',
        msg: `Linux glibc 版本 ${libc.version} 低于最低门槛 2.28，请升级发行版`,
      });
    }
  }

  return { osInfo: { platform, release, build, arch }, blocking, warnings };
}

function detectDshAndDsBot({ platform = process.platform, homeDir = os.homedir(), env = process.env, runCmd = defaultRunCmd, fsMod = fs } = {}) {
  const dshVer = detectDshHostVersion({ platform, homeDir, env, fsMod, runCmd });
  const dshRoots = getDshCandidateRoots({ platform, homeDir, env });
  const legacyRoots = getDsBotLegacyRoots({ platform, homeDir, env });

  const joinP = (...parts) => (platform === 'win32' ? path.win32.join(...parts) : path.join(...parts));
  const hasDesktopApp =
    (platform === 'darwin' && fsMod.existsSync('/Applications/DeepSeek Harness.app')) ||
    dshRoots.some(
      (r) =>
        fsMod.existsSync(joinP(r, 'profiles', 'desktop')) ||
        (platform === 'win32' && fsMod.existsSync(r))
    ) ||
    legacyRoots.some((r) => fsMod.existsSync(r));

  const dsh = {
    installed: Boolean(dshVer || hasDesktopApp),
    version: dshVer,
    mode: hasDesktopApp ? 'desktop' : dshVer ? 'cli' : null,
    roots: dshRoots.filter((r) => fsMod.existsSync(r)),
  };

  const pkgCandidates = [];
  const pushCand = (p) => {
    if (p && !pkgCandidates.includes(p)) pkgCandidates.push(p);
  };
  for (const dir of findDshProfilePackageDirs({
    packageName: 'ds-bot',
    platform,
    homeDir,
    env,
    fsMod,
    checkComplete: (d) => fsMod.existsSync(joinP(d, 'package.json')),
  })) {
    pushCand(joinP(dir, 'package.json'));
  }
  for (const r of dshRoots) {
    pushCand(joinP(r, 'profiles', 'desktop', 'node_modules', 'ds-bot', 'package.json'));
    pushCand(joinP(r, 'profiles', 'web', 'node_modules', 'ds-bot', 'package.json'));
  }
  for (const r of legacyRoots) {
    pushCand(joinP(r, 'node_modules', 'ds-bot', 'package.json'));
  }

  let dsBot = { installed: false, version: '', match: false };
  for (const p of pkgCandidates) {
    if (fsMod.existsSync(p)) {
      const pkg = readJsonSafe(p);
      if (pkg?.version) {
        const cmp = cmpSemver(pkg.version, DS_BOT_BASELINE);
        dsBot = { installed: true, version: String(pkg.version), match: cmp !== null && cmp >= 0 };
        break;
      }
    }
  }

  return { dsh, dsBot };
}

function probeTcpReachable(host, port = 443, timeoutMs = 2500) {
  return new Promise((resolve) => {
    const sock = net.connect({ host, port });
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      sock.destroy();
      resolve(ok);
    };
    sock.setTimeout(timeoutMs, () => finish(false));
    sock.once('connect', () => finish(true));
    sock.once('error', () => finish(false));
  });
}

function isPortFree(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.listen(port, host, () => srv.close(() => resolve(true)));
  });
}

function getDiskFreeGB(targetDir) {
  try {
    const dir = fs.existsSync(targetDir) ? targetDir : os.homedir();
    const st = fs.statfsSync(dir);
    return Math.round(((Number(st.bavail) * Number(st.bsize)) / 1024 ** 3) * 10) / 10;
  } catch {
    return null;
  }
}

function detectPkgManager({ platform = process.platform, env = process.env, runCmd = defaultRunCmd } = {}) {
  if (platform === 'darwin') {
    const bin = locateBin('brew', { platform, env, runCmd, extraPaths: ['/opt/homebrew/bin/brew', '/usr/local/bin/brew'] });
    return { name: 'brew', ok: Boolean(bin) };
  }
  if (platform === 'win32') {
    const bin = locateBin('winget', { platform, env, runCmd });
    return { name: 'winget', ok: Boolean(bin) };
  }
  for (const pm of ['apt', 'dnf', 'pacman']) {
    const bin = locateBin(pm, { platform, env, runCmd });
    if (bin) return { name: pm, ok: true };
  }
  return { name: 'unknown', ok: false };
}

function detectFfprobe({ platform = process.platform, env = process.env, runCmd = defaultRunCmd } = {}) {
  const bin = locateBin('ffprobe', {
    platform,
    env,
    runCmd,
    extraPaths: platform === 'darwin' ? ['/opt/homebrew/bin/ffprobe', '/usr/local/bin/ffprobe', '/usr/bin/ffprobe'] : ['/usr/bin/ffprobe', '/usr/local/bin/ffprobe'],
  });
  if (!bin) return { bin: '', version: '' };
  const vr = runCmd(bin, ['-version'], 3000, env);
  const first = (vr.stdout || '').split(/\r?\n/)[0]?.trim() || '';
  return { bin, version: first };
}

export async function runPreflight({
  stage = 0,
  dest = '',
  acceptSystemDrive = false,
  stateFile = '',
  homeDir = process.env.HOME || os.homedir(),
  platform = process.platform,
  arch = process.arch,
  env = process.env,
  nodeVersion = process.version.replace(/^v/, ''),
  runCmd = defaultRunCmd,
  checkNetwork = null,
  checkFreePorts = null,
  availableDrives = null,
  checkWritable = null,
  fsMod = fs,
} = {}) {
  const stageNum = Number(stage);
  if (!Number.isInteger(stageNum) || stageNum < 0 || stageNum > 7) {
    throw new Error(`非法 --stage 值：${stage}（仅允许 0..7）`);
  }

  const resolvedStateFile =
    stateFile || env.DSBOT_HIVE_STATE_FILE || path.join(homeDir, '.dsbot-hive', 'state.json');
  const state = readJsonSafe(resolvedStateFile);

  const blocking = [];
  const warnings = [];

  if (stageNum >= 1) {
    blocking.push(...checkStagePrereqs(stageNum, state));
  }

  const parsedNode = parseSemver(nodeVersion);
  const nodeOk = Boolean(
    parsedNode &&
      (parsedNode.major > NODE_MIN_MAJOR ||
        (parsedNode.major === NODE_MIN_MAJOR && parsedNode.minor >= NODE_MIN_MINOR))
  );

  if (stageNum === 0) {
    const osRes = detectOsInfo({ platform, arch, runCmd, fsMod });
    blocking.push(...osRes.blocking);
    warnings.push(...osRes.warnings);

    if (!nodeOk) {
      blocking.push({ code: 'E-VER-NODE', msg: `Node 版本 ${nodeVersion} 低于要求（需 >= 22.19）` });
    }

    const gitRes = runCmd('git', ['--version'], 3000, env);
    const gitVer = gitRes.ok ? parseSemver(gitRes.stdout)?.raw || gitRes.stdout : '';
    const gitOk = Boolean(gitRes.ok && gitVer);
    if (!gitOk) {
      blocking.push({
        code: 'E-GIT-MISSING',
        msg: '未检测到可用 git（git --version 执行失败，Windows 常见于已删除目录的残留僵尸注册表）。请先安装或重装 Git（如 Windows 用 winget install --id Git.Git -e --location D:\\tools\\Git；macOS 用 xcode-select --install）并重开终端确认 git --version 输出版本号',
      });
    }
    const { dsh, dsBot } = detectDshAndDsBot({ platform, homeDir, env, runCmd, fsMod });
    const dsBotRuntime = detectDsBotRuntimeStatus({ platform, homeDir, env, fsMod, runCmd });
    const pluginCompatibility = detectPluginCompatibility({
      platform,
      homeDir,
      env,
      fsMod,
      runCmd,
      dshVersion: dsh?.version || '',
    });
    if (!pluginCompatibility.ok) {
      blocking.push(...pluginCompatibility.blocking);
    }
    if (Array.isArray(pluginCompatibility.warnings) && pluginCompatibility.warnings.length > 0) {
      warnings.push(...pluginCompatibility.warnings);
    }
    const skillCopies = detectDualSkillCopies({ platform, homeDir, env, fsMod });
    if (skillCopies.hasDualCopy) {
      warnings.push({ code: 'W-SKILL-DUAL', msg: skillCopies.cleanupHint });
    }
    if (dsBotRuntime.status === 'restart_required') {
      warnings.push({
        code: 'W-DSBOT-RESTART-REQUIRED',
        msg: `${dsBotRuntime.reasons.join('；')}。${dsBotRuntime.nextAction}`,
      });
    }

    const envSet = MODEL_ENV_KEYS.filter((k) => String(env[k] ?? '').trim() !== '');
    const clis = MODEL_CLI_BINS.filter((bin) => Boolean(locateBin(bin, { platform, env, runCmd })));
    const none = envSet.length === 0 && clis.length === 0;
    if (none) {
      warnings.push({
        code: 'E-MODEL-NONE',
        msg: '没在环境变量和命令行里检测到模型来源；如果你已经（或准备）在 设置 → Models → Providers（API Key）或 Local agents（会员 CLI）里配，继续即可',
      });
    }

    const homeHasNonAscii = /[^\x00-\x7f]/.test(homeDir);
    const homeHasSpace = /\s/.test(homeDir);

    const out = {
      stage: 0,
      ok: blocking.length === 0,
      os: osRes.osInfo,
      node: { version: nodeVersion, ok: nodeOk },
      git: { version: gitVer, ok: gitOk },
      dsh,
      dsBot,
      dsBotRuntime,
      pluginCompatibility,
      skillCopies,
      paths: { homeHasNonAscii, homeHasSpace },
      modelSources: { envSet, clis, none },
      blocking,
      warnings,
    };

    if (platform === 'win32') {
      const npmRes = runCmd('npm', ['config', 'get', 'prefix'], 3000, env);
      const prefix = npmRes.ok ? npmRes.stdout.split(/\r?\n/)[0]?.trim() || '' : '';
      out.npm = {
        prefix,
        prefixOnSystemDrive: /^[cC]:[\\/]/.test(prefix),
        prefixHasNonAscii: /[^\x00-\x7f]/.test(prefix),
      };
    }

    return out;
  }

  if (stageNum === 1) {
    const netCheck =
      typeof checkNetwork === 'function'
        ? await checkNetwork()
        : {
            npm: await probeTcpReachable('registry.npmmirror.com', 443),
            github: await probeTcpReachable('github.com', 443),
          };
    const freeGB = getDiskFreeGB(homeDir);
    if (freeGB !== null && freeGB < 2) {
      blocking.push({ code: 'E-DISK-LOW', msg: `可用磁盘空间仅 ${freeGB} GB（低于 2 GB 最低要求）` });
    }
    const manifest = readJsonSafe(path.join(SKILL_ROOT, 'versions.manifest.json')) || {};
    const rec = recommendWorkDir({ platform, homeDir, availableDrives, checkWritable });
    if (rec.blocking) blocking.push(rec.blocking);
    for (const w of rec.warnings) warnings.push({ code: 'W-PATH', msg: w });
    const skillCopies = detectDualSkillCopies({ platform, homeDir, env, fsMod });
    if (skillCopies.hasDualCopy) {
      warnings.push({ code: 'W-SKILL-DUAL', msg: skillCopies.cleanupHint });
    }
    const dsBotRuntime = detectDsBotRuntimeStatus({ platform, homeDir, env, fsMod, runCmd });
    if (dsBotRuntime.status === 'restart_required') {
      warnings.push({
        code: 'W-DSBOT-RESTART-REQUIRED',
        msg: `${dsBotRuntime.reasons.join('；')}。${dsBotRuntime.nextAction}`,
      });
    }
    const pluginCompatibility = detectPluginCompatibility({ platform, homeDir, env, fsMod, runCmd });
    if (!pluginCompatibility.ok) {
      blocking.push(...pluginCompatibility.blocking);
    }
    if (Array.isArray(pluginCompatibility.warnings) && pluginCompatibility.warnings.length > 0) {
      warnings.push(...pluginCompatibility.warnings);
    }

    return {
      stage: 1,
      ok: blocking.length === 0,
      network: { npm: Boolean(netCheck.npm), github: Boolean(netCheck.github) },
      disk: { freeGB },
      skill: {
        dir: SKILL_ROOT,
        version: String(manifest.skillVersion || '2.0.0'),
        dualCopy: skillCopies.hasDualCopy,
        activeDir: skillCopies.activeDir,
      },
      dsBotRuntime,
      pluginCompatibility,
      paths: { recommendedWorkDir: rec.recommendedWorkDir, reason: rec.reason },
      blocking,
      warnings,
    };
  }

  if (stageNum === 2) {
    if (!nodeOk) {
      blocking.push({ code: 'E-VER-NODE', msg: `Node 版本 ${nodeVersion} 低于要求（需 >= 22.19）` });
    }
    let freePorts;
    if (typeof checkFreePorts === 'function') {
      freePorts = await checkFreePorts();
    } else {
      freePorts = [];
      for (let p = 8788; p <= 8799; p += 1) {
        if (await isPortFree(p)) freePorts.push(p);
      }
    }
    if (!freePorts.length) {
      blocking.push({ code: 'E-PORT', msg: '8788–8799 端口全部被占用，请释放至少一个端口' });
    }

    const rec = recommendWorkDir({ platform, homeDir, availableDrives, checkWritable });
    if (rec.blocking) blocking.push(rec.blocking);
    for (const w of rec.warnings) warnings.push({ code: 'W-PATH', msg: w });

    const pathsOut = { recommendedWorkDir: rec.recommendedWorkDir, reason: rec.reason };
    if (dest) {
      const destRes = validateInstallDest(dest, {
        platform,
        acceptSystemDrive,
        homeDir,
        availableDrives,
        checkWritable,
      });
      pathsOut.destOk = destRes.ok;
      pathsOut.destProblem = destRes.ok ? null : destRes.reason;
      if (!destRes.ok) {
        blocking.push({ code: destRes.code || 'E-PATH', msg: destRes.reason });
      }
      for (const w of destRes.warnings || []) warnings.push({ code: 'W-PATH', msg: w });
    }

    return {
      stage: 2,
      ok: blocking.length === 0,
      node: { version: nodeVersion, ok: nodeOk },
      ports: { free: freePorts },
      paths: pathsOut,
      blocking,
      warnings,
    };
  }

  if (stageNum === 3) {
    const pkgManager = detectPkgManager({ platform, env, runCmd });
    const egoLite = detectEgoLite({ platform, homeDir, env, runCmd, fsMod });
    const ffprobe = detectFfprobe({ platform, env, runCmd });
    const out = {
      stage: 3,
      ok: blocking.length === 0,
      pkgManager,
      egoLite,
      ffprobe,
      blocking,
      warnings,
    };
    if (platform === 'linux') {
      const libc = detectLinuxLibc({ runCmd, fsMod });
      out.linux = { libc: libc.family === 'glibc' && libc.version ? `glibc ${libc.version}` : libc.family };
      if (libc.family === 'musl') {
        blocking.push({
          code: 'E-LIBC-MUSL',
          msg: '当前为 musl 系统如 Alpine，暂不支持，请换 Ubuntu / Debian / Fedora / Arch 等 glibc >= 2.28 发行版',
        });
        out.ok = false;
      }
    }
    return out;
  }

  if (stageNum === 4) {
    let outboundOk = false;
    if (typeof checkNetwork === 'function') {
      const netRes = (await checkNetwork()) || {};
      outboundOk = Boolean(Object.values(netRes).some((v) => v === true));
    } else {
      outboundOk = await probeTcpReachable('github.com', 443);
    }
    return {
      stage: 4,
      ok: blocking.length === 0,
      network: { xpan: outboundOk },
      blocking,
      warnings,
    };
  }

  // Stages 5, 6, 7: prereq chain check only
  return {
    stage: stageNum,
    ok: blocking.length === 0,
    blocking,
    warnings,
  };
}

function parseCliArgs(argv) {
  const opts = {
    stage: 0,
    dest: '',
    acceptSystemDrive: false,
    stateFile: '',
    json: false,
    checkDsBotRuntime: false,
    checkPluginCompat: false,
    dsBotToolsReady: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--stage') opts.stage = Number(argv[++i]);
    else if (a === '--dest') opts.dest = argv[++i] || '';
    else if (a === '--accept-system-drive') opts.acceptSystemDrive = true;
    else if (a === '--state-file') opts.stateFile = argv[++i] || '';
    else if (a === '--check-dsbot-runtime') opts.checkDsBotRuntime = true;
    else if (a === '--check-plugin-compat') opts.checkPluginCompat = true;
    else if (a === '--dsbot-tools-ready') opts.dsBotToolsReady = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error(`未知参数：${a}`);
  }
  return opts;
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
  (async () => {
    const opts = parseCliArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(
        '用法：\n' +
          '  node scripts/preflight.mjs --stage <0..7> [--dest <目录>] [--state-file <路径>] [--json]\n' +
          '  node scripts/preflight.mjs --check-dsbot-runtime [--dsbot-tools-ready] [--json]\n' +
          '  node scripts/preflight.mjs --check-plugin-compat [--json]'
      );
      process.exit(0);
    }
    if (opts.checkPluginCompat) {
      const compat = detectPluginCompatibility({
        homeDir: process.env.HOME || process.env.USERPROFILE || os.homedir(),
        platform: process.platform,
        env: process.env,
      });
      if (opts.json) {
        console.log(JSON.stringify(compat, null, 2));
      } else {
        console.log(`插件兼容性检测（DSH ${compat.dshVersion || 'unknown'}，激活 profile=${compat.activeProfile || 'default'}）：${compat.ok ? '通过' : '阻断'}`);
        for (const b of compat.blocking) console.log(`  [阻断 ${b.code}] ${b.msg}`);
        for (const w of compat.warnings || []) console.log(`  [提示 ${w.code}] ${w.msg}`);
      }
      process.exit(compat.ok ? 0 : 1);
    }
    if (opts.checkDsBotRuntime) {
      const rt = detectDsBotRuntimeStatus({
        homeDir: process.env.HOME || process.env.USERPROFILE || os.homedir(),
        platform: process.platform,
        env: process.env,
        dsBotToolsReady: opts.dsBotToolsReady,
      });
      if (opts.json) {
        console.log(JSON.stringify(rt, null, 2));
      } else {
        console.log(`DS Bot 运行态动态检测：${rt.status}（needsRestart=${rt.needsRestart}, needsRelogin=${rt.needsRelogin}）`);
        for (const r of rt.reasons) console.log(`  · 依据：${r}`);
        console.log(`  · 下一步：${rt.nextAction}`);
      }
      process.exit(rt.ok ? 0 : 1);
    }
    const res = await runPreflight(opts);
    if (opts.json) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(`阶段 ${res.stage} 预检：${res.ok ? '通过' : '阻断'}`);
      for (const b of res.blocking) console.log(`  [阻断 ${b.code}] ${b.msg}`);
      for (const w of res.warnings) console.log(`  [提示 ${w.code}] ${w.msg}`);
    }
    process.exit(res.ok ? 0 : 1);
  })().catch((err) => {
    console.error(err?.message || err);
    process.exit(1);
  });
}
