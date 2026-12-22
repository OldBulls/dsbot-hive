#!/usr/bin/env node
/**
 * dsbot-hive: ~/.dsbot-hive/state.json 唯一受控写入脚本（2.0 升级版）
 * 安全边界：AI 只读 state.json，所有写入必须经本脚本白名单校验、敏感信息递归拦截、
 * 前置步骤顺序校验与客观验真通过后落盘（0600 权限原子写）。
 *
 * 兼容 1.x 旧 7 步与 2.0 新 8 阶段（s0-probe .. s7-first-run），新增：
 * - skip --step s4-xpan（仅允许跳过 s4-xpan，其他阶段一律拒绝，P1-6）
 * - envChanges[]（记录 §4.2a 环境初始化改动，方便撤销）
 * - lastError（记录 §6.1 最近一次脱敏失败摘要）
 * - workbenchDir / extraWorkbenchDirs[] / options（2.0 工作台指针与可选项）
 * - migrate（自动把 1.x 旧完成步骤映射到 2.0 阶段 id）
 */
import {normalizeCompletedSteps,LEGACY_STEP_MAP} from './lib/paths.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  detectDsBotRuntimeStatus,
  detectDualSkillCopies,
  detectPluginCompatibility,
  findDshProfilePackageDirs,
  getDsBotLegacyRoots,
  getDshCandidateRoots,
} from './lib/paths.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SKILL_ROOT = path.resolve(__dirname, '..');

function getHomeDir() {
  return process.env.HOME || process.env.USERPROFILE || os.homedir();
}

function getExpectedHomeHash(homeDir = getHomeDir()) {
  return crypto.createHash('sha256').update(`dsbot-hive-v1:${homeDir}`).digest('hex').slice(0, 12);
}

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

// 步骤顺序与前置依赖（同时兼容 1.x 旧 7 步与 2.0 新 8 阶段）
export const STEP_PREREQS = Object.freeze({
  // 1.x legacy steps
  probe: [],
  'host-ready': ['probe'],
  'vault-init': ['probe'],
  'obsidian-cli': ['vault-init'],
  'skills-installed': ['host-ready'],
  'bot-roster': ['host-ready'],
  'cold-backup': ['probe', 'vault-init'],
  // 2.0 v2 stages (§4)
  's0-probe': [],
  's1-install': ['s0-probe'],
  's2-workbench': ['s1-install'],
  's3-deps': ['s2-workbench'],
  's4-xpan': ['s3-deps'],
  's5-team': ['s2-workbench', 's3-deps'],
  's6-verify': ['s5-team'],
  's7-first-run': ['s6-verify'],
});

// 阶段 5/6/7 要求 s4-xpan 必须已完成或已跳过
const STEP_ALLOW_SKIPPED_PREREQS = Object.freeze({
  's5-team': ['s4-xpan'],
  's6-verify': ['s4-xpan'],
  's7-first-run': ['s4-xpan'],
});

const OPTIONAL_STEPS = new Set(['obsidian-cli', 'cold-backup']);
export const SKIPPABLE_V2_STEPS = new Set(['s4-xpan']);

export const LEGACY_TO_V2_STEP_MAP = LEGACY_STEP_MAP;

function loadManifestVersion() {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(SKILL_ROOT, 'versions.manifest.json'), 'utf8'));
    return m.skillVersion || '2.0.0';
  } catch {
    return '2.0.0';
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

export function assertNoSensitiveData(node, pathTrail = '$', parentKey = '') {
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

export function validateAndSanitizeState(obj) {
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
  const privateVaultPath = String(obj.privateVaultPath ?? '').trim();
  const noPrivateVault = obj.noPrivateVault === true;
  const workDir = String(obj.workDir ?? '');
  const assistantName = String(obj.assistantName ?? '').trim().slice(0, 32);
  const rawTeamMode = String(obj.teamMode ?? '').trim().toLowerCase().replace(/\s+/g, '');
  const teamMode =
    rawTeamMode === 'core5' || rawTeamMode === 'core' || rawTeamMode === '5' || rawTeamMode === '5人核心团队'
      ? 'core5'
      : rawTeamMode === 'full11' || rawTeamMode === 'full' || rawTeamMode === '11' || rawTeamMode === '11人完整团队'
        ? 'full11'
        : '';
  const workbenchDir = String(obj.workbenchDir ?? '');
  const extraWorkbenchDirs = Array.isArray(obj.extraWorkbenchDirs)
    ? [...new Set(obj.extraWorkbenchDirs.map((x) => String(x || '').trim()).filter(Boolean))]
    : [];
  const installedComponents =
    typeof obj.installedComponents === 'object' && obj.installedComponents !== null && !Array.isArray(obj.installedComponents)
      ? obj.installedComponents
      : {};
  const completedSteps = Array.isArray(obj.completedSteps) ? [...new Set(obj.completedSteps.map(String))] : [];
  const skippedOptionalSteps = Array.isArray(obj.skippedOptionalSteps) ? [...new Set(obj.skippedOptionalSteps.map(String))] : [];
  const skippedSteps = Array.isArray(obj.skippedSteps) ? [...new Set(obj.skippedSteps.map(String))] : [];
  const options =
    typeof obj.options === 'object' && obj.options !== null && !Array.isArray(obj.options)
      ? obj.options
      : undefined;
  const envChanges = Array.isArray(obj.envChanges)
    ? obj.envChanges.map((item) => ({
        at: String(item?.at || new Date().toISOString()),
        kind: String(item?.kind || 'env'),
        detail: String(item?.detail || ''),
        undo: String(item?.undo || ''),
      }))
    : undefined;
  const lastError =
    obj.lastError && typeof obj.lastError === 'object' && !Array.isArray(obj.lastError)
      ? {
          at: String(obj.lastError.at || new Date().toISOString()),
          step: String(obj.lastError.step || ''),
          code: String(obj.lastError.code || 'E699'),
          class: String(obj.lastError.class || 'unknown'),
          tried: Array.isArray(obj.lastError.tried) ? obj.lastError.tried.map(String) : [],
          snippet: String(obj.lastError.snippet || '').slice(0, 500),
        }
      : obj.lastError === null
        ? null
        : undefined;

  const clean = {
    skillVersion,
    deploymentMode,
    os: osVal,
    tier,
    vaultName,
    vaultPath,
    ...(privateVaultPath ? { privateVaultPath } : {}),
    ...(noPrivateVault ? { noPrivateVault: true } : {}),
    ...(workDir ? { workDir } : {}),
    ...(assistantName ? { assistantName } : {}),
    ...(teamMode ? { teamMode } : {}),
    ...(workbenchDir !== '' || Object.prototype.hasOwnProperty.call(obj, 'workbenchDir') ? { workbenchDir } : {}),
    ...(extraWorkbenchDirs.length > 0 ? { extraWorkbenchDirs } : {}),
    ...(options ? { options } : {}),
    installedComponents,
    completedSteps,
    ...(skippedSteps.length > 0 ? { skippedSteps } : {}),
    ...(skippedOptionalSteps.length > 0 ? { skippedOptionalSteps } : {}),
    ...(envChanges && envChanges.length > 0 ? { envChanges } : {}),
    ...(lastError !== undefined ? { lastError } : {}),
    updatedAt: new Date().toISOString(),
  };

  assertNoSensitiveData(clean);
  return clean;
}

export function writeStateAtomic(stateFile, data) {
  const validated = validateAndSanitizeState(data);
  const dir = path.dirname(stateFile);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = `${stateFile}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(validated, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, stateFile);
  if (process.platform !== 'win32') {
    try { fs.chmodSync(stateFile, 0o600); } catch { /* ignore */ }
  }
  return validated;
}

export function readState(stateFile) {
  if (!fs.existsSync(stateFile)) return null;
  const parsed = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  assertNoSensitiveData(parsed);
  return parsed;
}

export function defaultBaseState() {
  return {
    skillVersion: loadManifestVersion(),
    deploymentMode: 'desktop',
    os: ALLOWED_OS.has(process.platform) ? process.platform : 'linux',
    tier: 'tier0',
    vaultName: '',
    vaultPath: '',
    workbenchDir: '',
    installedComponents: {},
    completedSteps: [],
  };
}

export function clearWorkbenchDirInState(stateFile, expectedDir = '') {
  const existing = readState(stateFile);
  if (!existing) return { updated: false, reason: 'state_not_found' };
  const currentDir = String(existing.workbenchDir || '');
  if (!currentDir) return { updated: false, reason: 'already_empty' };
  if (expectedDir) {
    const normCur = path.resolve(currentDir);
    const normExp = path.resolve(expectedDir);
    if (normCur !== normExp) {
      return { updated: false, reason: 'dir_mismatch', currentDir };
    }
  }
  existing.workbenchDir = '';
  const saved = writeStateAtomic(stateFile, existing);
  return { updated: true, state: saved };
}

function redactErrorSnippet(raw, homeDir = getHomeDir()) {
  let text = String(raw ?? '');
  const patterns = [
    [/Bearer\s+[A-Za-z0-9._~+/-]{8,}=*/gi, 'Bearer ***'],
    [new RegExp(['s', 'k-'].join('') + '[A-Za-z0-9_-]{6,}', 'g'), 'sk-***'],
    [new RegExp(['gh', 'p_'].join('') + '[A-Za-z0-9]{10,}', 'g'), 'ghp_***'],
    [new RegExp(['github_', 'pat_'].join('') + '[A-Za-z0-9_]{10,}', 'g'), 'github_pat_***'],
    [new RegExp(['AK', 'IA'].join('') + '[0-9A-Z]{16}', 'g'), 'AKIA***'],
    [new RegExp('-----' + ['BEG', 'IN'].join('') + '[\\s\\S]*?' + ['END'].join('') + '[^-]*-----', 'g'), '[REDACTED_KEY]'],
    [/((?:token|secret|password|passwd|api_?key)\s*[=:]\s*)([^\s"',;]+)/gi, '$1***'],
  ];
  for (const [re, rep] of patterns) {
    text = text.replace(re, rep);
  }
  // 兜底打码无路径分隔符的高熵随机串（避免被 assertNoSensitiveData 拒绝落盘）
  text = text.replace(/\b[A-Za-z0-9+/=_-]{32,}\b/g, (tok) => (shannonEntropy(tok) >= 4.2 ? '[REDACTED_TOKEN]' : tok));
  if (homeDir && homeDir.length > 1) {
    text = text.split(homeDir).join('~');
  }
  return text.slice(0, 500);
}

export function recordLastErrorInState(stateFile, summary) {
  const existing = readState(stateFile) || defaultBaseState();
  existing.lastError = {
    at: summary?.at || new Date().toISOString(),
    step: String(summary?.step || ''),
    code: String(summary?.code || 'E699'),
    class: String(summary?.class || 'unknown'),
    tried: Array.isArray(summary?.tried) ? summary.tried.map((t) => redactErrorSnippet(t)) : [],
    snippet: redactErrorSnippet(summary?.snippet || ''),
  };
  return writeStateAtomic(stateFile, existing);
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

function readJsonSafe(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function isCompleteSkillDir(dir) {
  if (!dir) return false;
  return (
    fs.existsSync(path.join(dir, 'SKILL.md')) &&
    fs.existsSync(path.join(dir, 'scripts', 'preflight.mjs'))
  );
}

function findDshPluginSkillDirs(homeDir, env = process.env) {
  return findDshProfilePackageDirs({
    packageName: 'dsbot-hive',
    platform: process.platform,
    homeDir,
    env,
    checkComplete: (cand) => isCompleteSkillDir(cand),
  });
}

/**
 * 统一解析 dsbot-hive 技能目录（兼容文件系统安装与 DSH 插件安装）：
 * 1. 显式 --skill-dir：严格校验该路径，不隐式回落
 * 2. 未指定时：优先使用当前正在执行的脚本自身所在技能根（SKILL_ROOT），
 *    再回落探测 DSH profile 的 node_modules/dsbot-hive 与 ~/.agents/skills/dsbot-hive
 */
export function resolveSkillDir({
  explicitSkillDir = undefined,
  homeDir = getHomeDir(),
  env = process.env,
  scriptSkillRoot = SKILL_ROOT,
} = {}) {
  if (explicitSkillDir !== undefined && explicitSkillDir !== null) {
    const trimmed = String(explicitSkillDir).trim();
    if (!trimmed) {
      return {
        ok: false,
        dir: '',
        source: 'flag',
        checked: [],
        shadowWarning: '',
        emptyFlag: true,
      };
    }
    const resolved = path.resolve(trimmed);
    return {
      ok: isCompleteSkillDir(resolved),
      dir: resolved,
      source: 'flag',
      checked: [resolved],
      shadowWarning: '',
    };
  }

  const checked = [];
  const fsDefaultDir = detectDualSkillCopies({homeDir, env}).fsDir;
  const selfDir = scriptSkillRoot ? path.resolve(scriptSkillRoot) : '';

  if (selfDir) {
    checked.push(selfDir);
    if (isCompleteSkillDir(selfDir)) {
      const normalizedSelf = selfDir.split(path.sep).join('/');
      const isSelfPlugin = normalizedSelf.includes('/node_modules/dsbot-hive');
      const shadowWarning =
        isSelfPlugin &&
        path.resolve(fsDefaultDir) !== selfDir &&
        fs.existsSync(path.join(fsDefaultDir, 'SKILL.md'))
          ? `检测到同时存在文件系统副本 ${fsDefaultDir}（rank=500），其优先级高于插件目录（rank=600），建议按二选一移除其一`
          : '';
      return {
        ok: true,
        dir: selfDir,
        source: isSelfPlugin ? 'self-plugin' : 'self',
        checked,
        shadowWarning,
      };
    }
  }

  for (const pluginDir of findDshPluginSkillDirs(homeDir, env)) {
    checked.push(pluginDir);
    return {
      ok: true,
      dir: pluginDir,
      source: 'dsh-plugin',
      checked,
      shadowWarning: fs.existsSync(path.join(fsDefaultDir, 'SKILL.md'))
        ? `检测到同时存在文件系统副本 ${fsDefaultDir}（rank=500），其优先级高于插件目录（rank=600），建议按二选一移除其一`
        : '',
    };
  }

  checked.push(fsDefaultDir);
  if (isCompleteSkillDir(fsDefaultDir)) {
    return {
      ok: true,
      dir: fsDefaultDir,
      source: 'filesystem',
      checked,
      shadowWarning: '',
    };
  }

  return {
    ok: false,
    dir: selfDir || fsDefaultDir,
    source: 'none',
    checked,
    shadowWarning: '',
  };
}

export function verifyStepObjective(step, state, opts = {}) {
  const requested=opts.target||opts['workbench-dir'];
  if(['s2-workbench','s3-deps','s6-verify'].includes(step) && requested && state.workbenchDir &&
     path.relative(path.resolve(state.workbenchDir),path.resolve(requested))!==''){
    return {ok:false,detail:'请使用已登记的主工作台。变更须单独确认并使用 set-workbench --dir 新路径 --confirm-change true'};
  }
  const HOME = getHomeDir();
  const EXPECTED_HOME_HASH = getExpectedHomeHash(HOME);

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

    case 's0-probe': {
      if (opts.report) {
        const rep = readJsonSafe(opts.report);
        if (!rep) return { ok: false, detail: `s0-probe 报告文件缺失或非合法 JSON: ${opts.report}` };
        if (rep.stage === 0 && rep.ok === true) {
          return { ok: true, detail: 'preflight --stage 0 报告校验通过', patchComponents: { s0ReportSha256: sha256File(opts.report) } };
        }
        const repHomeHash = rep?.system?.homeHash || rep?.homeHash || '';
        if (repHomeHash && repHomeHash === EXPECTED_HOME_HASH) {
          return { ok: true, detail: `probe 报告校验通过（homeHash=${repHomeHash}）`, patchComponents: { s0ReportSha256: sha256File(opts.report) } };
        }
        return { ok: false, detail: 's0-probe 报告未通过校验（需 preflight stage 0 ok=true 或本机有效 probe 报告）' };
      }
      const m = /^(\d+)\.(\d+)/.exec(process.versions.node);
      const major = m ? Number(m[1]) : 0;
      const minor = m ? Number(m[2]) : 0;
      if (major < 22 || (major === 22 && minor < 19)) {
        return { ok: false, detail: `Node 版本 ${process.versions.node} 低于 22.19 门槛` };
      }
      if (process.platform === 'darwin') {
        const ver = runCmdQuiet('sw_vers', ['-productVersion']);
        const [maj = 0, min = 0] = ver.split('.').map((x) => Number.parseInt(x, 10) || 0);
        if (ver && (maj < 13 || (maj === 13 && min < 5))) {
          return { ok: false, detail: `macOS 版本 ${ver} 低于 13.5 门槛` };
        }
      } else if (process.platform === 'win32') {
        const parts = os.release().split('.');
        const build = Number.parseInt(parts[2] || '0', 10) || 0;
        if (build < 19041) {
          return { ok: false, detail: `Windows Build ${build} 低于 19041 门槛` };
        }
      } else if (process.platform === 'linux') {
        if (process.arch === 'ia32' || process.arch === 'arm') {
          return { ok: false, detail: `Linux 架构 ${process.arch} 不支持` };
        }
        const libc = runCmdQuiet('getconf', ['GNU_LIBC_VERSION']);
        const ldd = runCmdQuiet('ldd', ['--version']);
        if (/musl/i.test(ldd) || (fs.existsSync('/lib') && fs.readdirSync('/lib').some((n) => /^ld-musl-/.test(n)))) {
          return { ok: false, detail: '当前为 musl 系统（如 Alpine），暂不支持' };
        }
        const gm = /(\d+)\.(\d+)/.exec(libc);
        if (gm && (Number(gm[1]) < 2 || (Number(gm[1]) === 2 && Number(gm[2]) < 28))) {
          return { ok: false, detail: `Linux glibc ${gm[0]} 低于 2.28 门槛` };
        }
      }
      return { ok: true, detail: `阶段 0 环境门槛校验通过（Node ${process.versions.node}，OS ${process.platform}）` };
    }

    case 's1-install': {
      const hasExplicitSkillDir = Object.prototype.hasOwnProperty.call(opts, 'skill-dir');
      const skillRes = resolveSkillDir({
        explicitSkillDir: hasExplicitSkillDir ? opts['skill-dir'] : undefined,
        homeDir: HOME,
        env: process.env,
        scriptSkillRoot: opts._scriptSkillRoot !== undefined ? opts._scriptSkillRoot : SKILL_ROOT,
      });
      if (!skillRes.ok) {
        if (skillRes.emptyFlag) {
          return {
            ok: false,
            detail: '--skill-dir 参数不能为空，请传入包含 SKILL.md 与 scripts/preflight.mjs 的完整技能目录路径',
          };
        }
        return {
          ok: false,
          detail: `未检测到完整技能目录（缺少 SKILL.md 或 scripts/preflight.mjs；已检查：${skillRes.checked.join('、')}；可用 --skill-dir <目录> 指定）`,
        };
      }
      const dshRoots = getDshCandidateRoots({ platform: process.platform, homeDir: HOME, env: process.env });
      const legacyRoots = getDsBotLegacyRoots({ platform: process.platform, homeDir: HOME, env: process.env });
      const hasHost =
        dshRoots.some((r) => fs.existsSync(r)) ||
        legacyRoots.some((r) => fs.existsSync(r)) ||
        (process.platform === 'darwin' && fs.existsSync('/Applications/DeepSeek Harness.app')) ||
        /\d+\.\d+\.\d+/.test(runCmdQuiet('dsh', ['--version']));
      if (!hasHost) {
        return { ok: false, detail: '未检测到 DeepSeek Harness 宿主目录或可执行文件' };
      }
      // 先查升级顺序与插件兼容性闸门（与 02-dsbot-setup-and-upgrade.md 一致，防新 DSH 混搭旧插件闪退）
      const pluginCompat = detectPluginCompatibility({
        platform: process.platform,
        homeDir: HOME,
        env: process.env,
        ...(opts.profile ? { activeProfile: opts.profile } : {}),
      });
      if (!pluginCompat.ok) {
        const msgs = pluginCompat.blocking.map((b) => `[${b.code}] ${b.msg}`).join('；');
        return {
          ok: false,
          detail: `插件兼容性校验未通过：${msgs}`,
        };
      }
      // 动态检测 ds-bot 插件真实运行态：仅 active_ready 放行，not_installed / version_too_old / restart_required 一律阻断
      const dsBotRuntime = detectDsBotRuntimeStatus({
        platform: process.platform,
        homeDir: HOME,
        env: process.env,
        dsBotToolsReady: Boolean(opts['dsbot-tools-ready']),
        ...(typeof opts._isPidAlive === 'function' ? { isPidAlive: opts._isPidAlive } : {}),
        ...(typeof opts._getPidStart === 'function' ? { getPidStart: opts._getPidStart } : {}),
      });
      if (dsBotRuntime.status !== 'active_ready') {
        return {
          ok: false,
          detail: `DS Bot 运行态校验未通过（status=${dsBotRuntime.status}）：${dsBotRuntime.reasons.join('；')}。${dsBotRuntime.nextAction}`,
        };
      }
      // 阶段 1 若传入 --work-dir 或 state.workDir，提前建好推荐总工作目录，交接后由主 Bot 自动切 work_dir
      const reqWorkDir = String(opts['work-dir'] || state?.workDir || '').trim();
      const patchState = {};
      if (reqWorkDir) {
        const resolvedWorkDir = path.resolve(reqWorkDir);
        fs.mkdirSync(resolvedWorkDir, { recursive: true });
        patchState.workDir = resolvedWorkDir;
      }
      const patchComponents = {
        dsBotRuntimeStatus: 'active_ready',
        dsBotNeedsRestart: false,
        dsBotAuthStatus: dsBotRuntime.authStatus || 'unverified',
      };
      if (dsBotRuntime.installedVersion) {
        patchComponents.dsBotVersion = dsBotRuntime.installedVersion;
      }
      const authSummary =
        dsBotRuntime.authStatus === 'detected'
          ? '无需重启，已检测到本地登录状态'
          : '无需重启（未检测到本地凭据文件，如界面提示登录或用 API Key 可按提示处理）';
      const runtimeSummary = `；DS Bot 运行态=active_ready（版本=${dsBotRuntime.installedVersion || 'session-verified'}，${authSummary}）`;
      const dual = detectDualSkillCopies({ platform: process.platform, homeDir: HOME, env: process.env });
      const warnMsg = skillRes.shadowWarning || (dual.hasDualCopy ? dual.cleanupHint : '');
      const note = warnMsg ? `（提示：${warnMsg}）` : '';
      return {
        ok: true,
        detail: `技能目录（${skillRes.dir}，来源=${skillRes.source}）与 DeepSeek Harness 宿主校验通过${runtimeSummary}${note}`,
        ...(Object.keys(patchState).length > 0 ? { patchState } : {}),
        ...(Object.keys(patchComponents).length > 0 ? { patchComponents } : {}),
      };
    }

    case 's2-workbench': {
      const targetDir = path.resolve(opts.target || opts['workbench-dir'] || state.workbenchDir || '');
      if (!opts.target && !opts['workbench-dir'] && !state.workbenchDir) {
        return { ok: false, detail: 's2-workbench 必须提供 --target <工作台目录> 或 state.workbenchDir' };
      }
      // 2.10.2 工作台登记（orders + proofs）：工作台原号已「已提交」即推进阶段（不再依赖 .workbench/installed.json）
      try {
        const hiveDir = path.join(HOME, '.dsbot-hive');
        const ordersDir = path.join(hiveDir, 'orders');
        let wbRow = null;
        if (fs.existsSync(ordersDir)) {
          for (const name of fs.readdirSync(ordersDir)) {
            if (!name.endsWith('.json')) continue;
            const obj = JSON.parse(fs.readFileSync(path.join(ordersDir, name), 'utf8'));
            for (const r of (Array.isArray(obj) ? obj : [obj])) {
              if (r && r['类型'] === '工作台' && ['已提交', '完成'].includes(r['子状态']) &&
                  path.resolve(String(r['目标'] || '')) === path.resolve(targetDir)) wbRow = r;
            }
          }
        }
        if (wbRow && fs.existsSync(path.join(hiveDir, 'proofs', wbRow['原号'] + '-workbench.json'))) {
          return { ok: true, detail: `工作台已提交（工作台原号 ${wbRow['原号']}）`, patchState: { workbenchDir: targetDir } };
        }
      } catch { /* fall through to legacy checks */ }
      const inst = readJsonSafe(path.join(targetDir, '.workbench', 'installed.json'));
      if (!inst || inst.schema !== 2) {
        return { ok: false, detail: `${targetDir}/.workbench/installed.json 缺失或 schema 非 2` };
      }
      const userCfg = readJsonSafe(path.join(targetDir, 'user', 'workbench.json'));
      if (!userCfg) {
        return { ok: false, detail: `${targetDir}/user/workbench.json 缺失或格式无效` };
      }
      return {
        ok: true,
        detail: `工作台已就绪（${targetDir}，schema=2，版本=${inst.workbenchVersion || '2.0.0'}）`,
        patchState: { workbenchDir: targetDir },
      };
    }

    case 's3-deps': {
      const targetDir = opts.target || opts['workbench-dir'] || state.workbenchDir || '';
      if (!targetDir) {
        return { ok: false, detail: 's3-deps 必须提供 --target <工作台目录> 或已登记 state.workbenchDir' };
      }
      const resolved = path.resolve(targetDir);
      const userCfg = readJsonSafe(path.join(resolved, 'user', 'workbench.json'));
      if (!userCfg || !String(userCfg.depsRefreshedAt || '').trim()) {
        return {
          ok: false,
          detail: '未检测到 user/workbench.json 中的 depsRefreshedAt，请按 README.md#hive-start 首屏原句核验，保留原状',
        };
      }
      return { ok: true, detail: `依赖路径已刷新（depsRefreshedAt=${userCfg.depsRefreshedAt}）` };
    }

    case 's4-xpan': {
      if (opts.evidence) {
        if (!fs.existsSync(opts.evidence) || fs.statSync(opts.evidence).size === 0) {
          return { ok: false, detail: `s4-xpan 证据文件不存在或为空：${opts.evidence}` };
        }
        return { ok: true, detail: 'XPAN MCP 连通证据校验通过', patchComponents: { s4EvidenceSha256: sha256File(opts.evidence) } };
      }
      if (opts['folders-count'] !== undefined && /^\d+$/.test(String(opts['folders-count']))) {
        return {
          ok: true,
          detail: `XPAN MCP 连通通过（授权文件夹 ${opts['folders-count']} 个）`,
          patchComponents: { xpanFoldersCount: Number(opts['folders-count']) },
        };
      }
      return { ok: false, detail: 's4-xpan 须提供 --evidence <回执文件> 或 --folders-count <数量>；非会员请运行 state-ctl.mjs skip --step s4-xpan' };
    }

    case 's5-team': {
      const evidencePath = opts.evidence;
      if (!evidencePath || !fs.existsSync(evidencePath) || fs.statSync(evidencePath).size === 0) {
        return { ok: false, detail: 's5-team 必须提供非空 --evidence <list_bots 回执文件>' };
      }
      const rawTier = String(opts['roster-tier'] || opts['team-mode'] || state?.teamMode || 'full11')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, '');
      const isCore5 = rawTier === 'core5' || rawTier === 'core' || rawTier === '5' || rawTier === '5人核心团队';
      const effectiveTier = isCore5 ? 'core5' : 'full11';
      const tierLabel = isCore5 ? '5 人核心团队' : '11 人完整团队';
      const minCount = isCore5 ? 5 : 11;
      const REQUIRED_ROLES = isCore5
        ? ['系统架构', '全栈研发', '对抗审计', '知识管家']
        : [
            '系统架构', '全栈研发', '对抗审计', '知识管家', '增长策划',
            '爆款文案', '视觉设计', '视频剪辑', '社媒运营', '知乎增长',
          ];
      const raw = fs.readFileSync(evidencePath, 'utf8').trim();
      try {
        const parsed = JSON.parse(raw);
        const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.bots) ? parsed.bots : null;
        if (!list || list.length < minCount) {
          return {
            ok: false,
            detail: `list_bots 回执中 Bot 数量为 ${list ? list.length : 0}（${tierLabel}要求至少 ${minCount} 个）`,
          };
        }
        const names = list.map((b) => (typeof b === 'string' ? b : String(b?.name || ''))).join(' ');
        const missing = REQUIRED_ROLES.filter((r) => !names.includes(r));
        if (missing.length > 0) {
          return { ok: false, detail: `list_bots 回执缺少花名册角色：${missing.join('、')}` };
        }
      } catch {
        const missing = REQUIRED_ROLES.filter((r) => !raw.includes(r));
        if (missing.length > 0) {
          return {
            ok: false,
            detail: `纯文本回执未覆盖${tierLabel}必需角色（缺少：${missing.join('、')}）`,
          };
        }
      }
      const digest = sha256File(evidencePath);
      return {
        ok: true,
        detail: `${tierLabel}（≥${minCount} 个 Bot）建队证据校验通过（sha256=${digest.slice(0, 12)}）`,
        patchComponents: { botRosterEvidenceSha256: digest },
        patchState: { teamMode: effectiveTier },
      };
    }

    case 's6-verify': {
      if (!opts.evidence || !fs.existsSync(opts.evidence) || fs.statSync(opts.evidence).size === 0) {
        return { ok: false, detail: 's6-verify 必须提供非空 --evidence <阶段 6 验收三栏表报告文件>' };
      }
      const targetDir = opts.target || state.workbenchDir || '';
      if (targetDir) {
        const inst = readJsonSafe(path.join(path.resolve(targetDir), '.workbench', 'installed.json'));
        if (!inst || inst.schema !== 2) {
          return { ok: false, detail: `s6-verify 校验工作台失败：${targetDir}/.workbench/installed.json 缺失或 schema 非 2` };
        }
      }
      return { ok: true, detail: '阶段 6 验收报告与工作台基准校验通过', patchComponents: { s6VerifySha256: sha256File(opts.evidence) } };
    }

    case 's7-first-run': {
      if (opts.evidence && fs.existsSync(opts.evidence) && fs.statSync(opts.evidence).size > 0) {
        return { ok: true, detail: '阶段 7 首次实战回执校验通过', patchComponents: { s7FirstRunSha256: sha256File(opts.evidence) } };
      }
      if (opts['group-name'] && String(opts['group-name']).trim()) {
        const gName = String(opts['group-name']).trim();
        return {
          ok: true,
          detail: `阶段 7 首次实战群已建（${gName}）`,
          patchComponents: { s7GroupName: gName },
        };
      }
      return { ok: false, detail: 's7-first-run 须提供 --evidence <回执文件> 或 --group-name <项目群名>' };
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
        return { ok: false, detail: 'vaultPath 位于同步盘禁区，拒绝推进' };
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
      const hasExplicitSkillDir = Object.prototype.hasOwnProperty.call(opts, 'skill-dir');
      const skillRes = resolveSkillDir({
        explicitSkillDir: hasExplicitSkillDir ? opts['skill-dir'] : undefined,
        homeDir: HOME,
        env: process.env,
        scriptSkillRoot: opts._scriptSkillRoot !== undefined ? opts._scriptSkillRoot : SKILL_ROOT,
      });
      if (!skillRes.ok) {
        if (skillRes.emptyFlag) {
          return {
            ok: false,
            detail: '--skill-dir 参数不能为空，请传入包含 SKILL.md 与 scripts/preflight.mjs 的完整技能目录路径',
          };
        }
        return {
          ok: false,
          detail: `未检测到完整 dsbot-hive 技能目录（已检查：${skillRes.checked.join('、')}；可用 --skill-dir <目录> 指定）`,
        };
      }
      const note = skillRes.shadowWarning ? `（提示：${skillRes.shadowWarning}）` : '';
      return { ok: true, detail: `dsbot-hive Skill 已就绪（${skillRes.dir}，来源=${skillRes.source}）${note}` };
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
        return { ok: false, detail: '未检测到 restic 可执行文件' };
      }
      return { ok: true, detail: out.split('\n')[0] };
    }

    default:
      return { ok: false, detail: `未知步骤名: ${step}` };
  }
}

async function runCli() {
  const args = process.argv.slice(2);
  const cmd = args[0] || '';
  const opts = {};
  const VALUE_FLAGS = new Set([
    'skill-dir',
    'state-file',
    'step',
    'target',
    'workbench-dir',
    'report',
    'evidence',
    'vault-path',
    'vault-name',
    'private-vault',
    'private-vault-path',
    'work-dir',
    'assistant-name',
    'team-mode',
    'roster-tier',
    'folders-count',
    'group-name',
    'dir',
    'target-version',
    'components-json',
    'deployment-mode',
    'mode',
    'skill-version',
    'os',
    'tier',
    'mobile-remote',
    'kind',
    'detail',
    'undo',
    'code',
    'class',
    'tried',
    'snippet',
    'profile',
  ]);
  for (let i = 1; i < args.length; i++) {
    if (args[i].startsWith('--')) {
      const raw = args[i].slice(2);
      const eqIdx = raw.indexOf('=');
      if (eqIdx > 0) {
        opts[raw.slice(0, eqIdx)] = raw.slice(eqIdx + 1);
      } else {
        const key = raw;
        const nextArg = args[i + 1];
        if (nextArg !== undefined && !nextArg.startsWith('--')) {
          opts[key] = args[++i];
        } else {
          opts[key] = VALUE_FLAGS.has(key) ? '' : 'true';
        }
      }
    }
  }

  const HOME = getHomeDir();
  const stateFile = opts['state-file'] || process.env.DSBOT_HIVE_STATE_FILE || path.join(HOME, '.dsbot-hive', 'state.json');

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
      const nextOptions = { ...(existing?.options || {}) };
      if (opts['mobile-remote'] !== undefined) {
        nextOptions.mobileRemote = opts['mobile-remote'] === 'true' || opts['mobile-remote'] === '1';
      }
      const hasExplicitPrivate =
        Object.prototype.hasOwnProperty.call(opts, 'private-vault') ||
        Object.prototype.hasOwnProperty.call(opts, 'private-vault-path');
      const explicitPrivate = opts['private-vault'] ?? opts['private-vault-path'];
      const nextNoPrivate =
        opts['no-private'] === 'true'
          ? true
          : hasExplicitPrivate && String(explicitPrivate || '').trim()
            ? false
            : existing?.noPrivateVault === true;
      const nextPrivateVaultPath = nextNoPrivate
        ? ''
        : hasExplicitPrivate
          ? String(explicitPrivate || '').trim()
          : String(existing?.privateVaultPath || '').trim();
      const next = {
        skillVersion: existing?.skillVersion ?? opts['skill-version'] ?? loadManifestVersion(),
        deploymentMode: opts['deployment-mode'] ?? opts.mode ?? existing?.deploymentMode ?? 'desktop',
        os: opts.os ?? existing?.os ?? (ALLOWED_OS.has(process.platform) ? process.platform : 'linux'),
        tier: opts.tier ?? existing?.tier ?? 'tier0',
        vaultName: opts['vault-name'] ?? existing?.vaultName ?? '',
        vaultPath: opts['vault-path'] ?? existing?.vaultPath ?? '',
        ...(nextPrivateVaultPath ? { privateVaultPath: nextPrivateVaultPath } : {}),
        ...(nextNoPrivate ? { noPrivateVault: true } : {}),
        workDir: opts['work-dir'] ?? existing?.workDir ?? '',
        assistantName: opts['assistant-name'] ?? existing?.assistantName ?? '',
        teamMode: opts['team-mode'] ?? opts['roster-tier'] ?? existing?.teamMode ?? '',
        workbenchDir: existing?.workbenchDir || opts['workbench-dir'] || '',
        extraWorkbenchDirs: existing?.extraWorkbenchDirs || [],
        options: Object.keys(nextOptions).length > 0 ? nextOptions : existing?.options,
        installedComponents: { ...(existing?.installedComponents || {}), ...extraComponents },
        completedSteps: existing?.completedSteps || [],
        skippedSteps: existing?.skippedSteps || [],
        skippedOptionalSteps: existing?.skippedOptionalSteps || [],
        envChanges: existing?.envChanges || [],
        ...(existing?.lastError !== undefined ? { lastError: existing.lastError } : {}),
      };
      const saved = writeStateAtomic(stateFile, next);
      console.log(JSON.stringify({ ok: true, action: 'init', state: saved }, null, 2));
    } else if (cmd === 'skip') {
      const step = opts.step;
      if (!step) {
        console.error(JSON.stringify({ ok: false, error: '缺少 --step 参数（仅允许 --step s4-xpan）' }));
        process.exit(2);
      }
      if (!SKIPPABLE_V2_STEPS.has(step)) {
        console.error(JSON.stringify({
          ok: false,
          step,
          error: `步骤 ${step} 禁止跳过（仅允许跳过：${[...SKIPPABLE_V2_STEPS].join(', ')}）`,
        }));
        process.exit(1);
      }
      const existing = readState(stateFile);
      if (!existing) {
        console.error(JSON.stringify({ ok: false, error: 'state.json 不存在，请先运行 state-ctl init' }));
        process.exit(1);
      }
      existing.skippedSteps = [...new Set([...(existing.skippedSteps || []), step])];
      const saved = writeStateAtomic(stateFile, existing);
      console.log(JSON.stringify({ ok: true, action: 'skip', step, state: saved }, null, 2));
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
      // 顺序前置断言：必需前置步骤未完成一律拒绝（兼容旧步骤映射）
      const {completed:completedSet,skipped:skippedSet}=normalizeCompletedSteps(existing);
      const v2Decline=opts['allow-skip-optional']==='true' && OPTIONAL_STEPS.has(step) &&
        ['s0-probe','s1-install','s2-workbench','s3-deps'].every(id=>completedSet.has(id));
      const missingPrereqs = v2Decline ? [] : STEP_PREREQS[step].filter((p) => !completedSet.has(p));
      const allowSkipped = STEP_ALLOW_SKIPPED_PREREQS[step] || [];
      for (const optP of allowSkipped) {
        if (!completedSet.has(optP) && !skippedSet.has(optP)) {
          missingPrereqs.push(`${optP}(完成或跳过)`);
        }
      }
      if (missingPrereqs.length > 0) {
        console.error(JSON.stringify({
          ok: false,
          step,
          error: `顺序前置校验失败：请先完成前置步骤 [${missingPrereqs.join(', ')}]`,
        }));
        process.exit(1);
      }

      if (opts['allow-skip-optional'] === 'true') {
        if (!OPTIONAL_STEPS.has(step) && !SKIPPABLE_V2_STEPS.has(step)) {
          console.error(JSON.stringify({ ok: false, step, error: `步骤 ${step} 不是可选步，禁止跳过` }));
          process.exit(1);
        }
        if (SKIPPABLE_V2_STEPS.has(step)) {
          existing.skippedSteps = [...new Set([...(existing.skippedSteps || []), step])];
        } else {
          existing.skippedOptionalSteps = [...new Set([...(existing.skippedOptionalSteps || []), step])];
        }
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
      if (check.patchState) {
        Object.assign(existing, check.patchState);
      }
      const saved = writeStateAtomic(stateFile, existing);
      console.log(JSON.stringify({ ok: true, step, verified: true, detail: check.detail, state: saved }, null, 2));
    } else if (cmd === 'record-env-change') {
      const existing = readState(stateFile) || defaultBaseState();
      const entry = {
        at: new Date().toISOString(),
        kind: opts.kind || 'env',
        detail: opts.detail || '',
        undo: opts.undo || '',
      };
      existing.envChanges = [...(existing.envChanges || []), entry];
      const saved = writeStateAtomic(stateFile, existing);
      console.log(JSON.stringify({ ok: true, action: 'record-env-change', entry, state: saved }, null, 2));
    } else if (cmd === 'record-error') {
      const saved = recordLastErrorInState(stateFile, {
        step: opts.step || '',
        code: opts.code || 'E699',
        class: opts.class || 'unknown',
        tried: opts.tried ? String(opts.tried).split('|').filter(Boolean) : [],
        snippet: opts.snippet || '',
      });
      console.log(JSON.stringify({ ok: true, action: 'record-error', state: saved }, null, 2));
    } else if (cmd === 'set-workbench') {
      if (!opts.dir) {
        console.error(JSON.stringify({ ok: false, error: '缺少 --dir 参数' }));
        process.exit(2);
      }
      const existing = readState(stateFile) || defaultBaseState();
      const {discoverTargets,separate}=await import('./lib/upgrade-disk.mjs');
      const {core,regular,hashAt}=await import('./lib/upgrade-coverage.mjs');
      const target=path.resolve(opts.dir);
      const dirs=discoverTargets({state:existing,targets:[target],homeDir:HOME});
      separate([...dirs,path.resolve(stateFile),SKILL_ROOT,path.join(HOME,'.dsbot-hive','backups')]);
      const {findPendingSwitchFiles}=await import('./update.mjs');
      const ports=new Set();
      for(const dir of dirs){
        if(hashAt(dir,'.workbench/upgrade-pending.json')||findPendingSwitchFiles(dir).length)
          throw Error('工作台有未恢复事务，请先恢复后再登记');
        const port=Number(readJsonSafe(regular(dir,'user/workbench.json'))?.listen?.port||
          readJsonSafe(regular(dir,'config.json'))?.listen?.port);
        if(!Number.isInteger(port)||port<1||port>65535||ports.has(port))
          throw Error('工作台端口未知或重复，保留原登记');
        ports.add(port);
      }
      const installed=readJsonSafe(regular(target,'.workbench/installed.json'));
      const cfg=readJsonSafe(regular(target,'user/workbench.json'));
      if(installed?.schema!==2||!SEMVER_RE.test(installed.workbenchVersion)||
        !cfg||typeof cfg!=='object'||Array.isArray(cfg)||!Number.isInteger(cfg.listen?.port)||
        cfg.listen.port<1||cfg.listen.port>65535||core(target,false)?.version!==installed.workbenchVersion||
        !hashAt(target,'src/server.mjs')||!core(target,false).files.some(f=>f.path==='src/server.mjs'&&hashAt(target,f.path)===f.sha256)||
        installed.components?.core?.coreManifestSha256!==hashAt(target,'core-manifest.json')){
        throw Error('新主台安装记录、清单或配置无法核实，保留原登记');
      }
      if(existing.workbenchDir && path.relative(existing.workbenchDir,target)!==''){
        if(opts['confirm-change']!=='true') throw Error('变更已登记主工作台须单独确认 --confirm-change true');
        existing.extraWorkbenchDirs=[...new Set([...(existing.extraWorkbenchDirs||[]),existing.workbenchDir])].filter(d=>path.relative(d,target)!=='');
      }
      existing.workbenchDir = target;
      const saved = writeStateAtomic(stateFile, existing);
      console.log(JSON.stringify({ ok: true, action: 'set-workbench', state: saved }, null, 2));
    } else if (cmd === 'clear-workbench') {
      const res = clearWorkbenchDirInState(stateFile, opts.dir || '');
      console.log(JSON.stringify({ ok: true, action: 'clear-workbench', ...res }, null, 2));
    } else if (cmd === 'migrate') {
      const existing = readState(stateFile);
      if (!existing) {
        console.error(JSON.stringify({ ok: false, error: 'state.json 不存在，无法执行增量迁移' }));
        process.exit(1);
      }
      const targetVer = opts['target-version'] || loadManifestVersion();
      const prevVer = existing.skillVersion;
      const mappedSteps = new Set(existing.completedSteps || []);
      const addedV2Steps = [];
      for (const oldStep of existing.completedSteps || []) {
        const mapped = LEGACY_TO_V2_STEP_MAP[oldStep];
        if (mapped && !mappedSteps.has(mapped)) {
          mappedSteps.add(mapped);
          addedV2Steps.push(mapped);
        }
      }
      existing.completedSteps = [...mappedSteps];
      console.log(JSON.stringify({ok:false,completed:false,action:'preview',from:prevVer,to:targetVer,addedV2Steps,next:'node scripts/update.mjs flow --json'}));
      process.exitCode=1;
    } else {
      console.log(
        'Usage: state-ctl.mjs <read|init|verify-and-advance|skip|migrate|record-env-change|record-error|set-workbench|clear-workbench> [--state-file <path>] [--step <step>] [--skill-dir <path>]'
      );
      process.exit(cmd === '-h' || cmd === '--help' ? 0 : 2);
    }
  } catch (err) {
    console.error(JSON.stringify({ ok: false, error: err.message }));
    process.exit(1);
  }
}

function isDirectCliEntry(filePath) {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(filePath);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(filePath);
  }
}

if (isDirectCliEntry(__filename)) {
  runCli();
}
