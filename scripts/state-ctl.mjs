#!/usr/bin/env node
/**
 * dsbot-hive: ~/.dsbot-hive/state.json 唯一受控写入脚本
 * 安全边界：AI 只读 state.json，所有写入必须经本脚本白名单校验、敏感信息递归拦截、前置步骤顺序校验与客观验真通过后落盘（0600 权限）。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SKILL_ROOT = path.resolve(__dirname, '..');
const HOME = os.homedir();
const EXPECTED_HOME_HASH = crypto.createHash('sha256').update(`dsbot-hive-v1:${HOME}`).digest('hex').slice(0, 12);

const ALLOWED_OS = new Set(['darwin', 'win32', 'linux']);
const ALLOWED_MODES = new Set(['desktop', 'plugin']);
const ALLOWED_TIERS = new Set(['tier0', 'tier1', 'tier2', 'tier3']);
const SEMVER_RE = /^\d+\.\d+\.\d+(-[a-z0-9.]+)?$/;
const VAULT_NAME_RE = /^[A-Za-z][A-Za-z0-9_-]{1,31}$/;
const REQUIRED_VAULT_DIRS = ['00_Inbox', '10_Wiki', '20_Projects', '30_Sources', '90_System', '95_Deprecated', 'assets'];

const SENSITIVE_KEY_RE = /(token|secret|password|passwd|apikey|api_key|private_key|credential)/i;
const SENSITIVE_VAL_PATTERNS = [
  new RegExp(['s', 'k-'].join('') + '[A-Za-z0-9_-]{6,}'),
  new RegExp(['gh', 'p_'].join('') + '[A-Za-z0-9]{10,}'),
  new RegExp(['github_', 'pat_'].join('') + '[A-Za-z0-9_]{10,}'),
  new RegExp(['AK', 'IA'].join('') + '[0-9A-Z]{16}'),
  new RegExp('-----' + ['BEG', 'IN '].join('')),
];

// 允许存放 64 位 sha256 摘要的显式白名单键名
const SHA256_KEY_RE = /sha256$/i;

// 步骤顺序与前置依赖
const STEP_PREREQS = {
  probe: [],
  'host-ready': ['probe'],
  'vault-init': ['probe'],
  'obsidian-cli': ['vault-init'],
  'skills-installed': ['host-ready'],
  'bot-roster': ['host-ready'],
  'cold-backup': ['probe', 'vault-init'],
};
const OPTIONAL_STEPS = new Set(['obsidian-cli', 'cold-backup']);

function loadManifestVersion() {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(SKILL_ROOT, 'versions.manifest.json'), 'utf8'));
    return m.skillVersion || '1.0.0';
  } catch {
    return '1.0.0';
  }
}

function isSyncDangerZone(p) {
  return /(Library\/Mobile Documents|OneDrive|Dropbox|Nutstore|坚果云|iCloudDrive)/i.test(String(p || ''));
}

function shannonEntropy(str) {
  const freq = new Map();
  for (const ch of str) freq.set(ch, (freq.get(ch) || 0) + 1);
  let ent = 0;
  for (const count of freq.values()) {
    const p = count / str.length;
    ent -= p * Math.log2(p);
  }
  return ent;
}

function isHighEntropySecret(val, keyName) {
  if (typeof val !== 'string') return false;
  if (SHA256_KEY_RE.test(keyName || '') && /^[0-9a-f]{64}$/i.test(val)) return false;
  if (val.includes('/') || val.includes('\\') || val.includes(' ')) return false;
  if (val.length >= 32 && /^[A-Za-z0-9+/=_-]+$/.test(val) && shannonEntropy(val) >= 4.2) {
    return true;
  }
  return false;
}

function assertNoSensitiveData(node, pathTrail = '$', parentKey = '') {
  if (node === null || node === undefined) return;
  if (typeof node === 'string') {
    for (const pat of SENSITIVE_VAL_PATTERNS) {
      if (pat.test(node)) {
        throw new Error(`Refused to store sensitive value pattern at ${pathTrail}`);
      }
    }
    if (isHighEntropySecret(node, parentKey)) {
      throw new Error(`Refused to store high-entropy secret string at ${pathTrail}`);
    }
    return;
  }
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      assertNoSensitiveData(node[i], `${pathTrail}[${i}]`, parentKey);
    }
    return;
  }
  if (typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        throw new Error(`Refused to store sensitive key "${k}" at ${pathTrail}.${k}`);
      }
      assertNoSensitiveData(v, `${pathTrail}.${k}`, k);
    }
  }
}

function validateAndSanitizeState(obj) {
  const skillVersion = String(obj.skillVersion ?? '');
  if (!SEMVER_RE.test(skillVersion)) {
    throw new Error(`Invalid skillVersion (must match SemVer): ${skillVersion}`);
  }
  const deploymentMode = String(obj.deploymentMode ?? '');
  if (!ALLOWED_MODES.has(deploymentMode)) {
    throw new Error(`Invalid deploymentMode (allowed: desktop | plugin): ${deploymentMode}`);
  }
  const osVal = String(obj.os ?? '');
  if (!ALLOWED_OS.has(osVal)) {
    throw new Error(`Invalid os (allowed: darwin | win32 | linux): ${osVal}`);
  }
  const tier = String(obj.tier ?? '');
  if (!ALLOWED_TIERS.has(tier)) {
    throw new Error(`Invalid tier (allowed: tier0 | tier1 | tier2 | tier3): ${tier}`);
  }
  const vaultName = String(obj.vaultName ?? '');
  if (vaultName && !VAULT_NAME_RE.test(vaultName)) {
    throw new Error(`Invalid vaultName (must match ${VAULT_NAME_RE}): ${vaultName}`);
  }
  const vaultPath = String(obj.vaultPath ?? '');
  const installedComponents =
    typeof obj.installedComponents === 'object' && obj.installedComponents !== null && !Array.isArray(obj.installedComponents)
      ? obj.installedComponents
      : {};
  const completedSteps = Array.isArray(obj.completedSteps) ? [...new Set(obj.completedSteps.map(String))] : [];
  const skippedOptionalSteps = Array.isArray(obj.skippedOptionalSteps) ? [...new Set(obj.skippedOptionalSteps.map(String))] : [];

  const clean = {
    skillVersion,
    deploymentMode,
    os: osVal,
    tier,
    vaultName,
    vaultPath,
    installedComponents,
    completedSteps,
    ...(skippedOptionalSteps.length > 0 ? { skippedOptionalSteps } : {}),
    updatedAt: new Date().toISOString(),
  };

  assertNoSensitiveData(clean);
  return clean;
}

function writeStateAtomic(stateFile, data) {
  const validated = validateAndSanitizeState(data);
  const dir = path.dirname(stateFile);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = `${stateFile}.tmp.${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(validated, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, stateFile);
  if (process.platform !== 'win32') {
    try { fs.chmodSync(stateFile, 0o600); } catch { /* ignore */ }
  }
  return validated;
}

function readState(stateFile) {
  if (!fs.existsSync(stateFile)) return null;
  const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  assertNoSensitiveData(parsed);
  return parsed;
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function runCmdQuiet(bin, args = []) {
  try {
    return execFileSync(bin, args, { encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (err) {
    return typeof err?.stdout === 'string' ? err.stdout.trim() : '';
  }
}

function verifyStepObjective(step, state, opts) {
  switch (step) {
    case 'probe': {
      const reportPath = opts.report;
      if (!reportPath) {
        return { ok: false, detail: 'probe 步骤必须提供 --report <probe-json-path> 客观报告文件' };
      }
      if (!fs.existsSync(reportPath) || !fs.statSync(reportPath).isFile()) {
        return { ok: false, detail: `probe 报告文件不存在: ${reportPath}` };
      }
      let report;
      try {
        report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
      } catch {
        return { ok: false, detail: 'probe 报告不是合法 JSON' };
      }
      const repHomeHash = report?.system?.homeHash || report?.homeHash || '';
      if (repHomeHash !== EXPECTED_HOME_HASH) {
        return { ok: false, detail: `probe 报告 homeHash 不匹配（期望 ${EXPECTED_HOME_HASH}，实得 ${repHomeHash || '空'}）` };
      }
      const ts = Date.parse(report?.timestampUtc || '');
      if (Number.isNaN(ts)) {
        return { ok: false, detail: 'probe 报告缺少合法 timestampUtc' };
      }
      const ageMs = Math.abs(Date.now() - ts);
      if (ageMs > 24 * 60 * 60 * 1000) {
        return { ok: false, detail: 'probe 报告时间戳超过 24 小时，请重新运行 probe 脚本' };
      }
      return { ok: true, detail: `probe 报告校验通过（homeHash=${repHomeHash}）`, patchComponents: { probeReportSha256: sha256File(reportPath) } };
    }
    case 'host-ready': {
      const hasA = fs.existsSync(path.join(HOME, '.ds-bot'));
      const hasB = fs.existsSync(path.join(HOME, '.dsh'));
      if (state.deploymentMode === 'desktop' && !hasA && !hasB) {
        return { ok: false, detail: '未检测到 ~/.ds-bot（desktop 路线）或 ~/.dsh 宿主数据目录' };
      }
      if (state.deploymentMode === 'plugin' && !hasB) {
        return { ok: false, detail: '未检测到 ~/.dsh（plugin 路线）数据目录' };
      }
      return { ok: true, detail: `hostDataReady(routeA=${hasA}, routeB=${hasB})` };
    }
    case 'vault-init': {
      const vp = state.vaultPath;
      if (!vp || !fs.existsSync(vp) || !fs.statSync(vp).isDirectory()) {
        return { ok: false, detail: 'vaultPath 不存在或不是目录' };
      }
      const realVp = fs.realpathSync(vp);
      if (isSyncDangerZone(realVp)) {
        return { ok: false, detail: 'vaultPath 位于同步盘禁区（iCloud/OneDrive/Dropbox/坚果云），拒绝推进' };
      }
      const missing = REQUIRED_VAULT_DIRS.filter((d) => !fs.existsSync(path.join(realVp, d)));
      if (missing.length > 0) {
        return { ok: false, detail: `Vault 缺少必需目录: ${missing.join(', ')}` };
      }
      if (fs.readdirSync(realVp).some((n) => n.toLowerCase() === 'clippings')) {
        return { ok: false, detail: '检测到 Clippings/clippings 目录，请先合并至 00_Inbox/ 并清理' };
      }
      if (!fs.existsSync(path.join(realVp, '00. 顶层：索引与导航.md'))) {
        return { ok: false, detail: '缺少核心索引文件 00. 顶层：索引与导航.md' };
      }
      if (!fs.existsSync(path.join(realVp, '.gitignore'))) {
        return { ok: false, detail: '缺少 .gitignore 文件' };
      }
      return { ok: true, detail: 'Vault 7+1 结构、.gitignore 与同步盘禁区校验通过' };
    }
    case 'obsidian-cli': {
      const bins = process.platform === 'win32'
        ? ['Obsidian.com']
        : ['obsidian', '/Applications/Obsidian.app/Contents/MacOS/obsidian'];
      for (const b of bins) {
        const out = runCmdQuiet(b, ['version']);
        if (/\d+\.\d+\.\d+/.test(out)) {
          return { ok: true, detail: `obsidian version stdout: ${out.split('\n')[0]}` };
        }
      }
      return { ok: false, detail: '未从 obsidian version stdout 解析到有效版本号（不可只看 exit 0）' };
    }
    case 'skills-installed': {
      const target = path.join(HOME, '.agents', 'skills', 'dsbot-hive', 'SKILL.md');
      if (!fs.existsSync(target)) {
        return { ok: false, detail: '未检测到 ~/.agents/skills/dsbot-hive/SKILL.md' };
      }
      return { ok: true, detail: 'dsbot-hive Skill 已物理落盘' };
    }
    case 'bot-roster': {
      const evidencePath = opts.evidence;
      if (!evidencePath) {
        return { ok: false, detail: 'bot-roster 步骤必须提供 --evidence <file>（list_bots 脱敏回执文件）' };
      }
      if (!fs.existsSync(evidencePath) || !fs.statSync(evidencePath).isFile()) {
        return { ok: false, detail: `evidence 文件不存在: ${evidencePath}` };
      }
      const stat = fs.statSync(evidencePath);
      if (stat.size === 0) {
        return { ok: false, detail: 'evidence 文件为空，拒绝通过' };
      }
      const digest = sha256File(evidencePath);
      return { ok: true, detail: `bot-roster 证据校验通过（sha256=${digest.slice(0, 12)}）`, patchComponents: { botRosterEvidenceSha256: digest } };
    }
    case 'cold-backup': {
      const out = runCmdQuiet('restic', ['version']);
      if (!/restic\s+\d+\.\d+/i.test(out)) {
        return { ok: false, detail: '未检测到 restic 可执行文件（Tier 3 冷备前置）' };
      }
      return { ok: true, detail: out.split('\n')[0] };
    }
    default:
      return { ok: false, detail: `未知步骤名: ${step}` };
  }
}

// ==================== CLI 解析 ====================
const args = process.argv.slice(2);
const cmd = args[0] || '';
const opts = {};
for (let i = 1; i < args.length; i++) {
  if (args[i].startsWith('--')) {
    const key = args[i].slice(2);
    const val = args[i + 1] && !args[i + 1].startsWith('--') ? args[++i] : 'true';
    opts[key] = val;
  }
}

const stateFile = opts['state-file'] || path.join(HOME, '.dsbot-hive', 'state.json');

try {
  if (cmd === 'read') {
    const st = readState(stateFile);
    if (!st) {
      console.log(JSON.stringify({ exists: false, stateFile }, null, 2));
      process.exit(0);
    }
    console.log(JSON.stringify({ exists: true, state: st }, null, 2));
  } else if (cmd === 'init') {
    const existing = readState(stateFile);
    let extraComponents = {};
    if (opts['components-json']) {
      extraComponents = JSON.parse(opts['components-json']);
    }
    const next = {
      skillVersion: opts['skill-version'] ?? existing?.skillVersion ?? loadManifestVersion(),
      deploymentMode: opts['deployment-mode'] ?? opts.mode ?? existing?.deploymentMode ?? 'desktop',
      os: opts.os ?? existing?.os ?? (ALLOWED_OS.has(process.platform) ? process.platform : 'linux'),
      tier: opts.tier ?? existing?.tier ?? 'tier0',
      vaultName: opts['vault-name'] ?? existing?.vaultName ?? '',
      vaultPath: opts['vault-path'] ?? existing?.vaultPath ?? '',
      installedComponents: { ...(existing?.installedComponents || {}), ...extraComponents },
      completedSteps: existing?.completedSteps || [],
      skippedOptionalSteps: existing?.skippedOptionalSteps || [],
    };
    const saved = writeStateAtomic(stateFile, next);
    console.log(JSON.stringify({ ok: true, action: 'init', state: saved }, null, 2));
  } else if (cmd === 'verify-and-advance') {
    const step = opts.step;
    if (!step || !Object.prototype.hasOwnProperty.call(STEP_PREREQS, step)) {
      console.error(JSON.stringify({ ok: false, error: `Invalid or missing --step (allowed: ${Object.keys(STEP_PREREQS).join(', ')})` }));
      process.exit(2);
    }
    const existing = readState(stateFile);
    if (!existing) {
      console.error(JSON.stringify({ ok: false, error: 'state.json 不存在，请先运行 state-ctl init' }));
      process.exit(1);
    }
    // 顺序前置断言：必需前置步骤未完成一律拒绝
    const completedSet = new Set(existing.completedSteps || []);
    const missingPrereqs = STEP_PREREQS[step].filter((p) => !completedSet.has(p));
    if (missingPrereqs.length > 0) {
      console.error(JSON.stringify({
        ok: false,
        step,
        error: `顺序前置校验失败：请先完成前置步骤 [${missingPrereqs.join(', ')}]`,
      }));
      process.exit(1);
    }

    if (opts['allow-skip-optional'] === 'true') {
      if (!OPTIONAL_STEPS.has(step)) {
        console.error(JSON.stringify({ ok: false, step, error: `步骤 ${step} 不是可选步，禁止跳过` }));
        process.exit(1);
      }
      existing.skippedOptionalSteps = [...new Set([...(existing.skippedOptionalSteps || []), step])];
      const saved = writeStateAtomic(stateFile, existing);
      console.log(JSON.stringify({ ok: true, step, skippedOptional: true, state: saved }, null, 2));
      process.exit(0);
    }

    if (opts['vault-path']) existing.vaultPath = opts['vault-path'];
    if (opts['vault-name']) existing.vaultName = opts['vault-name'];
    const check = verifyStepObjective(step, existing, opts);
    if (!check.ok) {
      console.log(JSON.stringify({ ok: false, step, verified: false, detail: check.detail }, null, 2));
      process.exit(1);
    }
    if (!existing.completedSteps.includes(step)) {
      existing.completedSteps.push(step);
    }
    if (check.patchComponents) {
      existing.installedComponents = { ...(existing.installedComponents || {}), ...check.patchComponents };
    }
    const saved = writeStateAtomic(stateFile, existing);
    console.log(JSON.stringify({ ok: true, step, verified: true, detail: check.detail, state: saved }, null, 2));
  } else if (cmd === 'migrate') {
    const existing = readState(stateFile);
    if (!existing) {
      console.error(JSON.stringify({ ok: false, error: 'state.json 不存在，无法执行增量迁移' }));
      process.exit(1);
    }
    const targetVer = opts['target-version'] || loadManifestVersion();
    const prevVer = existing.skillVersion;
    existing.skillVersion = targetVer;
    existing.installedComponents = {
      ...(existing.installedComponents || {}),
      migratedFrom: prevVer,
    };
    const saved = writeStateAtomic(stateFile, existing);
    console.log(JSON.stringify({ ok: true, action: 'migrate', from: prevVer, to: targetVer, state: saved }, null, 2));
  } else {
    console.log('Usage: state-ctl.mjs <read|init|verify-and-advance|migrate> [--state-file <path>] [--step <step>] [--report <file>] [--evidence <file>] [--allow-skip-optional] [--deployment-mode desktop|plugin] [--os darwin|win32|linux] [--tier tier0..tier3] [--skill-version <semver>]');
    process.exit(cmd === '-h' || cmd === '--help' ? 0 : 2);
  }
} catch (err) {
  console.error(JSON.stringify({ ok: false, error: err.message }));
  process.exit(1);
}
