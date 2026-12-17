#!/usr/bin/env node
/**
 * dsbot-hive: Node 统一探测、增量升级差异引擎（P0→P5）与 Nonce 作业验真脚本
 * 安全边界：只读探测，绝不读取 $DSH_SECRET_*，绝不修改运行中宿主目录或 state.json；输出自动加盐哈希脱敏家目录。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { probeOptionalTranscription } from './lib/paths.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SKILL_ROOT = path.resolve(__dirname, '..');
const HOME = os.homedir();
const HOME_HASH = crypto.createHash('sha256').update(`dsbot-hive-v1:${HOME}`).digest('hex').slice(0, 12);

const REQUIRED_VAULT_DIRS = [
  '00_Inbox',
  '10_Wiki',
  '20_Projects',
  '30_Sources',
  '90_System',
  '95_Deprecated',
  'assets',
];

function sanitizePath(p) {
  if (!p) return '';
  if (HOME && p.startsWith(HOME)) {
    const prefix = process.platform === 'win32' ? '%USERPROFILE%' : '~';
    return prefix + p.slice(HOME.length);
  }
  return p;
}

function sha256Str(str) {
  return crypto.createHash('sha256').update(String(str), 'utf8').digest('hex');
}

function sha256File(filePath) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return '';
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function runCmd(bin, args = [], timeoutMs = 4000) {
  try {
    return execFileSync(bin, args, {
      encoding: 'utf8',
      timeout: timeoutMs,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  } catch (err) {
    if (err && typeof err.stdout === 'string' && err.stdout.trim()) {
      return err.stdout.trim();
    }
    return '';
  }
}

function runCmdExitZero(bin, args = [], timeoutMs = 4000) {
  try {
    execFileSync(bin, args, { timeout: timeoutMs, stdio: ['ignore', 'ignore', 'ignore'] });
    return true;
  } catch {
    return false;
  }
}

function isSyncDangerZone(targetPath) {
  return /(Library\/Mobile Documents|OneDrive|Dropbox|Nutstore|坚果云|iCloudDrive)/i.test(targetPath);
}

function parseSemver(str) {
  const m = String(str || '').match(/(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?/);
  if (!m) return null;
  return { raw: m[0], major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

function cmpSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;
  if (pa.major !== pb.major) return pa.major - pb.major;
  if (pa.minor !== pb.minor) return pa.minor - pb.minor;
  if (pa.patch !== pb.patch) return pa.patch - pb.patch;
  return pa.raw === pb.raw ? 0 : (pa.raw < pb.raw ? -1 : 1);
}

function detectObsidianCli() {
  const candidates = process.platform === 'win32'
    ? ['Obsidian.com']
    : ['obsidian', '/Applications/Obsidian.app/Contents/MacOS/obsidian'];
  for (const bin of candidates) {
    const out = runCmd(bin, ['version']);
    const ver = parseSemver(out);
    if (ver) {
      return { installed: true, version: ver.raw };
    }
  }
  return { installed: false, version: '' };
}

function detectDsBotVersion() {
  const dshRoot = process.env.DSH_HOME ? path.resolve(process.env.DSH_HOME) : path.join(HOME, '.dsh');
  const dsBotLegacy = process.env.DS_BOT_HOME ? path.resolve(process.env.DS_BOT_HOME) : path.join(HOME, '.ds-bot');
  const pkgPaths = [
    path.join(dshRoot, 'profiles', 'desktop', 'node_modules', 'ds-bot', 'package.json'),
    path.join(dshRoot, 'profiles', 'web', 'node_modules', 'ds-bot', 'package.json'),
    path.join(HOME, '.dsh', 'profiles', 'desktop', 'node_modules', 'ds-bot', 'package.json'),
    path.join(HOME, '.dsh', 'profiles', 'web', 'node_modules', 'ds-bot', 'package.json'),
    path.join(dsBotLegacy, 'node_modules', 'ds-bot', 'package.json'),
  ];
  for (const p of [...new Set(pkgPaths)]) {
    if (fs.existsSync(p)) {
      try {
        const pkg = JSON.parse(fs.readFileSync(p, 'utf8'));
        if (pkg.version) return { installed: true, version: pkg.version, route: p.includes('.ds-bot') ? 'A' : 'B' };
      } catch { /* ignore */ }
    }
  }
  return { installed: false, version: '', route: null };
}

function detectGhCli() {
  const out = runCmd('gh', ['--version']);
  const ver = parseSemver(out)?.raw || '';
  if (!ver) return { installed: false, version: '', authenticated: false };
  const authenticated = runCmdExitZero('gh', ['auth', 'status']);
  return { installed: true, version: ver, authenticated };
}

function cmpMajorMinor(verA, verB) {
  const [a1 = 0, a2 = 0] = String(verA || '').split('.').map((x) => Number.parseInt(x, 10) || 0);
  const [b1 = 0, b2 = 0] = String(verB || '').split('.').map((x) => Number.parseInt(x, 10) || 0);
  if (a1 !== b1) return a1 - b1;
  return a2 - b2;
}

function detectOsCompatibility() {
  const plat = process.platform;
  const arch = process.arch;
  const kernelVersion = os.release();
  const advisories = [];

  if (plat === 'darwin') {
    const osVersion = runCmd('sw_vers', ['-productVersion']);
    const osBuild = runCmd('sw_vers', ['-buildVersion']);
    if (osVersion && cmpMajorMinor(osVersion, '13.5') < 0) {
      advisories.push('macOS 版本低于 13.5，建议升级至 macOS 13.5+；当前仅支持 Tier 0 纯 Obsidian 底座');
      return {
        status: 'blocked', arch, osVersion, osBuild, glibcVersion: '', kernelVersion,
        recommendedRoute: 'tier0-only', skipMlx: true, egoLiteSupported: false, advisories,
      };
    }
    if (arch === 'x64') {
      advisories.push('Intel Mac (x64) 不支持本地 Apple Silicon MLX，推荐插件路线并跳过 MLX');
      return {
        status: 'supported-with-advisory', arch, osVersion, osBuild, glibcVersion: '', kernelVersion,
        recommendedRoute: 'plugin', skipMlx: true, egoLiteSupported: true, advisories,
      };
    }
    return {
      status: 'supported', arch, osVersion, osBuild, glibcVersion: '', kernelVersion,
      recommendedRoute: 'desktop', skipMlx: false, egoLiteSupported: true, advisories,
    };
  }

  if (plat === 'win32') {
    const parts = kernelVersion.split('.');
    const build = Number.parseInt(parts[2] || '0', 10) || 0;
    const is32 = arch === 'ia32' || arch === 'arm';
    if (is32 || build < 19041) {
      advisories.push(`检测到 32 位或过旧 Windows 版本（Build ${build} < 19041），请升级到 Windows 11 64 位；当前仅支持 Tier 0 纯 Obsidian 底座`);
      return {
        status: 'blocked', arch, osVersion: kernelVersion, osBuild: String(build), glibcVersion: '', kernelVersion,
        recommendedRoute: 'tier0-only', skipMlx: true, egoLiteSupported: false, advisories,
      };
    }
    if (build < 22000) {
      advisories.push(`当前为 Windows 10（Build ${build}），可用但 Win10 已结束常规支持，建议升级至 Windows 11 64 位`);
      return {
        status: 'supported-with-advisory', arch, osVersion: kernelVersion, osBuild: String(build), glibcVersion: '', kernelVersion,
        recommendedRoute: 'desktop', skipMlx: true, egoLiteSupported: true, advisories,
      };
    }
    return {
      status: 'supported', arch, osVersion: kernelVersion, osBuild: String(build), glibcVersion: '', kernelVersion,
      recommendedRoute: 'desktop', skipMlx: true, egoLiteSupported: true, advisories,
    };
  }

  // Linux
  const is32 = arch === 'ia32' || arch === 'arm';
  const lddOut = runCmd('ldd', ['--version']);
  const glibcMatch = lddOut.match(/(\d+\.\d+)/);
  const glibcVersion = glibcMatch ? glibcMatch[1] : '';
  const kernelMm = (kernelVersion.match(/^(\d+\.\d+)/) || [])[1] || '0.0';
  if (is32 || (glibcVersion && cmpMajorMinor(glibcVersion, '2.28') < 0) || cmpMajorMinor(kernelMm, '4.18') < 0) {
    advisories.push(`Linux 环境不满足最低门槛（arch=${arch}, glibc=${glibcVersion || 'unknown'}, kernel=${kernelVersion}）`);
    return {
      status: 'blocked', arch, osVersion: kernelVersion, osBuild: '', glibcVersion, kernelVersion,
      recommendedRoute: 'tier0-only', skipMlx: true, egoLiteSupported: false, advisories,
    };
  }
  let status = 'supported';
  if (process.env.WAYLAND_DISPLAY) {
    status = 'supported-with-advisory';
    advisories.push('检测到 Wayland 会话，部分桌面剪贴板/浏览器自动化需兼容配置');
  } else if (!process.env.DISPLAY) {
    status = 'supported-with-advisory';
    advisories.push('检测到无桌面环境（无 DISPLAY/WAYLAND_DISPLAY），GUI 工具与 Obsidian CLI 需降级纯文件读写');
  }
  return {
    status, arch, osVersion: kernelVersion, osBuild: '', glibcVersion, kernelVersion,
    recommendedRoute: 'plugin', skipMlx: true, egoLiteSupported: false, advisories,
  };
}

function detectLongDocs(checkDocsDir = '') {
  const candidates = [
    path.join(HOME, '.claude', 'CLAUDE.md'),
    path.join(HOME, '.dsh', 'MEMORY.md'),
  ];
  if (checkDocsDir && fs.existsSync(checkDocsDir) && fs.statSync(checkDocsDir).isDirectory()) {
    for (const name of ['CLAUDE.md', 'AGENTS.md', 'GEMINI.md', 'MEMORY.md']) {
      candidates.push(path.join(checkDocsDir, name));
    }
  }
  const seen = new Set();
  const warnings = [];
  for (const filePath of candidates) {
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) continue;
    const real = fs.realpathSync(filePath);
    if (seen.has(real)) continue;
    seen.add(real);
    const content = fs.readFileSync(real, 'utf8');
    const chars = content.length;
    const trimmed = content.endsWith('\n') ? content.slice(0, -1) : content;
    const lines = content.length === 0 ? 0 : trimmed.split(/\r?\n/).length;
    if (chars > 12000 || lines > 400) {
      warnings.push({
        path: sanitizePath(real),
        chars,
        lines,
        suggestion: '超过 12,000 字符或 400 行，建议按 better-notes 拆分为主索引 + 分册防上下文截断',
      });
    }
  }
  return warnings;
}

function collectProbe(checkDocsDir = '') {
  const dshRaw = runCmd('dsh', ['--version']);
  const dshVer = parseSemver(dshRaw)?.raw || dshRaw;
  const dsBot = detectDsBotVersion();
  const obsCli = detectObsidianCli();
  const defuddleVer = parseSemver(runCmd('defuddle', ['--version']))?.raw || '';
  const knapVer = parseSemver(runCmd('knap', ['--version']))?.raw || '';
  const resticVer = parseSemver(runCmd('restic', ['version']))?.raw || '';
  const gh = detectGhCli();
  const pyOut = runCmd(process.platform === 'win32' ? 'python' : 'python3', ['--version']);
  const pyVer = parseSemver(pyOut)?.raw || '';
  const nodeVer = process.version.replace(/^v/, '');

  const agentsSkillsDir = path.join(HOME, '.agents', 'skills');
  const installedSkills = fs.existsSync(agentsSkillsDir)
    ? fs.readdirSync(agentsSkillsDir).filter((n) => !n.startsWith('.'))
    : [];

  return {
    mode: 'probe',
    localTranscription: probeOptionalTranscription(),
    timestampUtc: new Date().toISOString(),
    system: {
      os: process.platform,
      arch: process.arch,
      memoryGb: Math.round((os.totalmem() / 1024 / 1024 / 1024) * 10) / 10,
      homeHash: HOME_HASH,
    },
    osCompatibility: detectOsCompatibility(),
    longDocsWarnings: detectLongDocs(checkDocsDir),
    components: {
      node: { installed: true, version: nodeVer },
      python: { installed: Boolean(pyVer), version: pyVer },
      dsh: { installed: Boolean(dshVer), version: dshVer },
      dsBot,
      obsidianCli: obsCli,
      defuddle: { installed: Boolean(defuddleVer), version: defuddleVer },
      knap: { installed: Boolean(knapVer), version: knapVer },
      restic: { installed: Boolean(resticVer), version: resticVer },
      gh,
    },
    host: {
      routeADataDir: fs.existsSync(path.join(HOME, '.ds-bot')),
      routeBDataDir: fs.existsSync(path.join(HOME, '.dsh')),
    },
    installedSkills,
  };
}

function runUpgradeDiff(stateFile) {
  const manifest = JSON.parse(fs.readFileSync(path.join(SKILL_ROOT, 'versions.manifest.json'), 'utf8'));
  const skillLock = JSON.parse(fs.readFileSync(path.join(SKILL_ROOT, 'SKILL.lock'), 'utf8'));
  const roster = JSON.parse(fs.readFileSync(path.join(SKILL_ROOT, 'templates', 'bot-roster.json'), 'utf8'));
  const probe = collectProbe();

  const resolvedStateFile = stateFile || path.join(HOME, '.dsbot-hive', 'state.json');
  let state = null;
  if (fs.existsSync(resolvedStateFile)) {
    try {
      state = JSON.parse(fs.readFileSync(resolvedStateFile, 'utf8'));
    } catch { /* ignore */ }
  }

  const diffs = [];
  const pushDiff = (priority, component, current, target, action, note = '') => {
    diffs.push({ priority, component, current: current || '未安装', target, action, note });
  };

  const compTargets = manifest.components || {};
  for (const key of ['dsh', 'dsBot']) {
    const cur = probe.components[key]?.version || '';
    const tgt = compTargets[key]?.verified || '';
    if (!cur) {
      pushDiff('P1', key, '', tgt, 'install', '核心宿主组件缺失');
    } else if (tgt && cmpSemver(cur, tgt) !== null && cmpSemver(cur, tgt) < 0) {
      pushDiff('P1', key, cur, tgt, 'upgrade', '建议先外部备份再升级');
    }
  }
  const nodeMin = compTargets.node?.minForPlugin || '22.19.0';
  if (cmpSemver(probe.components.node.version, nodeMin) < 0) {
    pushDiff('P1', 'node', probe.components.node.version, compTargets.node?.recommended || '22.19+ LTS', 'upgrade', '低于插件最低版本要求');
  }
  const pyMm = (probe.components.python.version || '').split('.').slice(0, 2).join('.');
  if (compTargets.python?.avoid?.includes(pyMm)) {
    pushDiff('P1', 'python', probe.components.python.version, compTargets.python?.recommended || '3.11 / 3.12', 'warn-isolate', '命中避坑版本，项目请用 uv venv --python 3.12 隔离');
  }

  const curSkillVer = state?.skillVersion || '';
  if (!curSkillVer) {
    pushDiff('P2', 'dsbot-hive', '', manifest.skillVersion, 'init', '首次初始化或尚未生成 state.json');
  } else if (curSkillVer !== manifest.skillVersion) {
    pushDiff('P2', 'dsbot-hive', curSkillVer, manifest.skillVersion, 'migrate', '运行 state-ctl migrate 增量迁移不丢旧进度');
  }

  const installedSet = new Set(probe.installedSkills);
  for (const src of skillLock.sources || []) {
    if (!src.install?.autoInstall || src.license?.verdict === 'RESTRICTED-NO-BUNDLE') continue;
    for (const sk of src.skills || []) {
      if (sk.group === 'core-required' && !installedSet.has(sk.name)) {
        pushDiff('P3', `skill:${sk.name}`, '', `${src.id}@${src.pinnedCommitSha.slice(0, 8)}`, 'install-via-skill-guard', '经 skill-guard 隔离扫描后安装');
      }
    }
  }
  for (const key of ['obsidianCli', 'defuddle', 'knap', 'restic']) {
    const cur = probe.components[key]?.version || '';
    const tgt = compTargets[key]?.verified || '';
    const optional = Boolean(compTargets[key]?.optional);
    if (!cur && !optional) {
      pushDiff('P3', key, '', tgt, 'install', '核心工具缺失');
    } else if (cur && tgt && cmpSemver(cur, tgt) !== null && cmpSemver(cur, tgt) < 0) {
      pushDiff('P3', key, cur, tgt, 'upgrade', optional ? '可选工具可按需升级' : '建议升级至验证基线');
    }
  }

  const curRosterVer = state?.installedComponents?.botRosterVersion || '';
  if (curRosterVer !== roster.rosterVersion) {
    pushDiff('P4', 'bot-roster', curRosterVer || '未记录', roster.rosterVersion, 'reconcile', '保留用户已有与自建 Bot，仅增量补齐缺失角色');
  }

  if (diffs.some((d) => d.priority === 'P1' && d.action === 'upgrade')) {
    diffs.unshift({
      priority: 'P0',
      component: 'host-backup-gate',
      current: '待备份',
      target: '外部备份完成',
      action: 'backup-before-upgrade',
      note: '升级宿主前必须先备份至 <DSH_HOME> 之外并由用户确认',
    });
  }

  const orderRank = { P0: 0, P1: 1, P2: 2, P3: 3, P4: 4, P5: 5 };
  diffs.sort((a, b) => (orderRank[a.priority] ?? 9) - (orderRank[b.priority] ?? 9));

  const summaryLines = diffs.length === 0
    ? ['✅ 本机组件与当前基线完全一致，无需增量升级。']
    : [
        `📋 增量升级差异清单（目标基线 Skill v${manifest.skillVersion}，共 ${diffs.length} 项）：`,
        ...diffs.map((d) => `- [${d.priority}] ${d.component}：${d.current} → ${d.target}（${d.action}${d.note ? '；' + d.note : ''}）`),
      ];

  return {
    mode: 'upgrade-diff',
    localTranscription: probe.localTranscription,
    timestampUtc: new Date().toISOString(),
    homeHash: HOME_HASH,
    targetSkillVersion: manifest.skillVersion,
    currentSkillVersion: curSkillVer || null,
    upgradeOrder: manifest.upgradeOrder,
    diffCount: diffs.length,
    diffs,
    summaryZh: summaryLines.join('\n'),
  };
}

function runVerify(nonce, vaultPath, minNotes = 1, proofPrefix = '') {
  if (!nonce || !vaultPath) {
    return { ok: false, error: '--verify requires --nonce <nonce> and --vault <path>' };
  }
  const abs = path.resolve(vaultPath);
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) {
    return { ok: false, nonce, error: 'vault directory not found' };
  }
  const realVault = fs.realpathSync(abs);
  const vaultName = path.basename(realVault);
  const inSync = isSyncDangerZone(realVault);
  const missingDirs = REQUIRED_VAULT_DIRS.filter((d) => !fs.existsSync(path.join(realVault, d)));
  const topEntries = fs.readdirSync(realVault);
  const hasClippings = topEntries.some((n) => n.toLowerCase() === 'clippings');
  const indexSha = sha256File(path.join(realVault, '00. 顶层：索引与导航.md'));
  const gitignoreSha = sha256File(path.join(realVault, '.gitignore'));

  // 全量递归计数 .md（排除 .obsidian / .git / node_modules，三端口径完全统一）
  let mdCount = 0;
  function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name === '.git' || ent.name === '.obsidian' || ent.name === 'node_modules') continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile() && ent.name.toLowerCase().endsWith('.md')) mdCount++;
    }
  }
  walk(realVault);

  const noteCount = indexSha && mdCount > 0 ? mdCount - 1 : mdCount;
  const receiptDigest = sha256Str(`${nonce}|${HOME_HASH}|${indexSha}|${gitignoreSha}|${noteCount}`);

  const proofFiles = [];
  if (proofPrefix) {
    const sysDir = path.join(realVault, '90_System');
    if (fs.existsSync(sysDir) && fs.statSync(sysDir).isDirectory()) {
      for (const ent of fs.readdirSync(sysDir, { withFileTypes: true })) {
        if (ent.isFile() && ent.name.startsWith(proofPrefix)) {
          proofFiles.push({ filename: ent.name, sha256: sha256File(path.join(sysDir, ent.name)) });
        }
      }
    }
  }

  const proofMissing = Boolean(proofPrefix) && proofFiles.length === 0;
  const errors = [];
  if (missingDirs.length > 0) errors.push('missing_required_dirs');
  if (inSync) errors.push('in_sync_danger_zone');
  if (hasClippings) errors.push('forbidden_clippings_dir');
  if (!indexSha) errors.push('missing_index_file');
  if (!gitignoreSha) errors.push('missing_gitignore');
  if (noteCount < minNotes) errors.push('insufficient_notes');
  if (proofMissing) errors.push('proof_files_missing');

  const ok = errors.length === 0;

  return {
    mode: 'verify',
    ok,
    errors,
    nonce,
    receiptDigest,
    timestampUtc: new Date().toISOString(),
    homeHash: HOME_HASH,
    vault: {
      name: vaultName,
      pathSanitized: sanitizePath(realVault),
      inSyncDangerZone: inSync,
      requiredDirsPresent: REQUIRED_VAULT_DIRS.length - missingDirs.length,
      missingDirs,
      hasForbiddenClippingsDir: hasClippings,
      markdownFileCount: mdCount,
      noteCount,
      minNotesRequired: minNotes,
      coreFileSha256: {
        '00. 顶层：索引与导航.md': indexSha,
        '.gitignore': gitignoreSha,
      },
      proofFiles,
    },
  };
}

// ==================== CLI 入口 ====================
const args = process.argv.slice(2);
let mode = 'probe';
let nonce = '';
let vault = '';
let stateFile = '';
let minNotes = 1;
let proofPrefix = '';
let checkDocsDir = '';

for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--probe') mode = 'probe';
  else if (a === '--upgrade-diff') mode = 'upgrade-diff';
  else if (a === '--verify') mode = 'verify';
  else if (a === '--nonce') nonce = args[++i] || '';
  else if (a === '--vault') vault = args[++i] || '';
  else if (a === '--state-file') stateFile = args[++i] || '';
  else if (a === '--min-notes') minNotes = Math.max(0, Number.parseInt(args[++i] || '1', 10) || 0);
  else if (a === '--proof-prefix') proofPrefix = args[++i] || '';
  else if (a === '--check-docs') checkDocsDir = args[++i] || '';
  else if (a === '-h' || a === '--help') {
    console.log('Usage: probe.mjs [--probe [--check-docs <dir>]] | [--upgrade-diff [--state-file <path>]] | [--verify --nonce <nonce> --vault <path> [--min-notes <N>] [--proof-prefix <prefix>]]');
    process.exit(0);
  }
}

if (mode === 'probe') {
  console.log(JSON.stringify(collectProbe(checkDocsDir), null, 2));
} else if (mode === 'upgrade-diff') {
  console.log(JSON.stringify(runUpgradeDiff(stateFile), null, 2));
} else if (mode === 'verify') {
  const res = runVerify(nonce, vault, minNotes, proofPrefix);
  console.log(JSON.stringify(res, null, 2));
  if (!res.ok) process.exit(1);
}
