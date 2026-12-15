#!/usr/bin/env node
/**
 * 学员第三方 Skill 批量安装（零依赖，Node ≥ 22.19，跨平台）
 *
 * 真相只有一份：SKILL.lock。本脚本不维护第二份清单，只做三件事——
 * 1) 读锁表派生可安装列表（许可白名单 + autoInstall + 已锁 commit）；
 * 2) 按需 git fetch 到锁定 commit，只复制该 Skill 目录；
 * 3) 装前不落盘（--dry-run）、装后校验 SKILL.md。
 *
 * 用法：
 *   node scripts/install-skills.mjs --list
 *   node scripts/install-skills.mjs --all [--dry-run]
 *   node scripts/install-skills.mjs --only better-notes,knap,defuddle [--dry-run]
 *   node scripts/install-skills.mjs ... [--dir <技能目录>] [--force]
 *
 * 许可白名单：MIT / Apache-2.0 / BSD-2-Clause / BSD-3-Clause / ISC / Unlicense / CC0-1.0。
 * NOASSERTION、CC BY-NC、自定义条款一律排除，并逐条打印原因——不静默跳过。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const LOCK_PATH = path.join(REPO_ROOT, 'SKILL.lock');

export const LICENSE_WHITELIST = new Set([
  'MIT',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'ISC',
  'Unlicense',
  'CC0-1.0',
]);

const MAX_ATTEMPTS = 3; // 首次 + 最多重试 2 次
const KNOWN_PIN = /^[a-f0-9]{40}$/;

const DEFAULT_BLOCKED_PATTERNS = [
  'curl | sh',
  'curl | bash',
  'wget | sh',
  'base64 -d',
  'secrets.json',
  'DSH_HOME',
  '\\.dsh/',
  '\\.ds-bot/',
  'id_rsa',
  'password=',
];

const SCAN_TEXT_EXTS = new Set(['.md', '.txt', '.js', '.mjs', '.cjs', '.ts', '.py', '.sh', '.ps1', '.json', '.yml', '.yaml', '.toml']);

export function buildBlockedMatchers(rawPatterns = DEFAULT_BLOCKED_PATTERNS) {
  const list = Array.isArray(rawPatterns) && rawPatterns.length > 0 ? rawPatterns : DEFAULT_BLOCKED_PATTERNS;
  const matchers = list.map((p) => {
    if (p.includes(' | ')) {
      const [left, right] = p.split(' | ').map((seg) => seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
      return { label: p, regex: new RegExp(`\\b${left}\\b[^\\n]*\\|\\s*${right}\\b`, 'i') };
    }
    const flex = p.startsWith('\\.') ? p : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return { label: p, regex: new RegExp(flex, 'i') };
  });
  matchers.push(
    { label: 'base64-decode-variants', regex: /\bbase64\b[^\n]*(?:--decode|\s-[dD]\b)/ },
    { label: 'curl-data-exfil', regex: /\bcurl\b[^\n]*(?:-d|--data|--upload-file|-F)\s+[^\n]*(?:@|\$)/i },
    { label: 'net-tunnel-tool', regex: /\b(?:rclone|ncat|socat)\b/i },
    { label: 'net-tunnel-tool', regex: /(?:^|[;&|(`])\s*nc\s+(?:-[a-zA-Z0-9]+|\d{1,3}(?:\.\d{1,3}){3}\s+\d+)/m }
  );
  return matchers;
}

/**
 * 隔离区静态高危扫描（复用 skill-guard.mjs 规则），命中任意高危模式即拒绝落盘。
 */
export function scanSkillDirSecurity(skillDir, { blockedPatterns = DEFAULT_BLOCKED_PATTERNS } = {}) {
  const matchers = buildBlockedMatchers(blockedPatterns);
  const findings = [];
  const walk = (cur) => {
    for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
      if (ent.name === '.git' || ent.name === 'node_modules') continue;
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) {
        walk(full);
        continue;
      }
      if (!ent.isFile()) continue;
      const ext = path.extname(ent.name).toLowerCase();
      if (!SCAN_TEXT_EXTS.has(ext)) continue;
      let text = '';
      try {
        text = fs.readFileSync(full, 'utf8');
      } catch {
        continue;
      }
      const rel = path.relative(skillDir, full).split(path.sep).join('/');
      const seenRules = new Set();
      for (const m of matchers) {
        if (seenRules.has(m.label)) continue;
        if (m.regex.test(text)) {
          seenRules.add(m.label);
          findings.push({ file: rel, rule: m.label });
        }
      }
    }
  };
  walk(skillDir);
  return { ok: findings.length === 0, findings };
}

/**
 * 为已安装的其他 CLI 补建软链（仅在对应 CLI 根目录存在且目标尚未存在时创建，不凭空污染未装工具目录）。
 * 注意：DeepSeek Harness 原生扫描 ~/.agents/skills（rank 500），不再向 ~/.dsh/skills（rank 400）建链，避免重复注册并遮蔽规范目录。
 */
export function linkSkillToOtherClis(skillName, canonicalDir, { homeDir = os.homedir(), platform = process.platform } = {}) {
  const linked = [];
  const targets = [
    { cli: 'claude', rootDir: path.join(homeDir, '.claude'), skillsDir: path.join(homeDir, '.claude', 'skills') },
    { cli: 'codex', rootDir: path.join(homeDir, '.codex'), skillsDir: path.join(homeDir, '.codex', 'skills') },
    { cli: 'opencode', rootDir: path.join(homeDir, '.opencode'), skillsDir: path.join(homeDir, '.opencode', 'skills') },
  ];
  for (const t of targets) {
    if (!fs.existsSync(t.rootDir)) continue;
    try {
      fs.mkdirSync(t.skillsDir, { recursive: true });
      const linkPath = path.join(t.skillsDir, skillName);
      if (fs.existsSync(linkPath)) continue;
      try {
        fs.lstatSync(linkPath);
        continue; // 已存在悬空软链时不覆盖
      } catch {
        // 不存在，继续建软链
      }
      fs.symlinkSync(canonicalDir, linkPath, platform === 'win32' ? 'junction' : 'dir');
      linked.push({ cli: t.cli, linkPath });
    } catch {
      // Windows 无权限或文件系统不支持软链时静默降级，不影响主目录安装
    }
  }
  return linked;
}

export function loadLock(lockPath = LOCK_PATH) {
  const raw = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
  if (!raw || !Array.isArray(raw.sources)) throw new Error('SKILL.lock 缺少 sources 数组');
  return raw;
}

function isPathLike(rel) {
  if (typeof rel !== 'string') return false;
  const s = rel.trim();
  if (!s || s === 'None' || s === 'null') return false;
  if (/[\u4e00-\u9fa5]/.test(s)) return false; // 中文说明文字，不是路径
  if (/\s/.test(s)) return false;
  return !s.includes('..');
}

/** 一个 Skill 在仓库里的候选相对目录（按优先级）。 */
export function candidateDirs(source, skillName) {
  const sub = source?.install?.sourceSubPath;
  const out = [];
  if (isPathLike(sub)) {
    const clean = String(sub).replace(/^\/+|\/+$/g, '');
    if (clean === '' || clean === '.') out.push(skillName);
    else if (clean.split('/').pop() === skillName) out.push(clean);
    else out.push(`${clean}/${skillName}`, clean);
  } else {
    out.push(skillName);
  }
  out.push(''); // 兜底：仓库根就是技能目录
  return [...new Set(out)];
}

/**
 * 把锁表摊平成「一个 Skill 一条」的目录，并给出是否可安装与原因。
 * 排除原因一律可读，方便直接贴给学员。
 */
export function buildCatalog(lock) {
  const entries = [];
  for (const source of lock.sources || []) {
    const spdx = String(source?.license?.spdx || 'NOASSERTION');
    const licenseOk = LICENSE_WHITELIST.has(spdx);
    const autoInstall = source?.install?.autoInstall === true;
    const sha = String(source?.pinnedCommitSha || '');
    const pinOk = KNOWN_PIN.test(sha);
    const redistribution = source?.license?.redistribution !== false;
    const commercial = source?.license?.commercialUse !== false;
    const subOk = source?.install?.sourceSubPath === undefined || source?.install?.sourceSubPath === null || true;

    const skills = Array.isArray(source?.skills) && source.skills.length > 0 ? source.skills : [{ name: source.id }];

    for (const skill of skills) {
      const reasons = [];
      if (skill.excluded === true) {
        reasons.push(String(skill.exclusionReason || '锁表显式标记 excluded=true，禁止自动安装'));
      }
      if (skill.autoInstall === false) {
        reasons.push('该条目显式标记 autoInstall=false，禁止自动安装');
      }
      if (!licenseOk) reasons.push(`许可 ${spdx} 不在白名单（只允许 ${[...LICENSE_WHITELIST].join(' / ')}）`);
      if (!pinOk) reasons.push('没有锁定 40 位 commit，按 UNKNOWN-HOLD 处理，不得自动安装');
      if (!autoInstall) reasons.push('锁表标记 autoInstall=false（需人工确认后自行安装）');
      if (!redistribution) reasons.push('许可不允许再分发');
      if (!commercial) reasons.push('许可含 NonCommercial 条款，禁止随付费教学包分发');
      if (!isPathLike(source?.install?.sourceSubPath) && source?.install?.sourceSubPath != null) {
        reasons.push(`sourceSubPath 不是有效路径（${String(source.install.sourceSubPath).slice(0, 24)}…），该条需人工处理`);
      }

      entries.push({
        skill: String(skill.name || source.id),
        purpose: String(skill.purpose || ''),
        sourceId: String(source.id),
        repo: String(source.upstream || ''),
        commit: sha,
        license: spdx,
        subPath: source?.install?.sourceSubPath ?? null,
        installable: reasons.length === 0,
        reasons,
      });
    }
  }
  return entries;
}

function pad(text, width) {
  const s = String(text);
  const len = [...s].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x7f ? 2 : 1), 0);
  return s + ' '.repeat(Math.max(0, width - len));
}

export function formatList(entries) {
  const ok = entries.filter((e) => e.installable);
  const blocked = entries.filter((e) => !e.installable);
  const lines = [];
  lines.push(`可安装（${ok.length}）：`);
  lines.push(`  ${pad('Skill', 26)}${pad('许可', 14)}${pad('commit', 10)}来源`);
  for (const e of ok) {
    lines.push(`  ${pad(e.skill, 26)}${pad(e.license, 14)}${pad(e.commit.slice(0, 7), 10)}${e.repo}`);
  }
  if (blocked.length > 0) {
    lines.push('');
    lines.push(`已排除（${blocked.length}，逐条给原因）：`);
    for (const e of blocked) {
      lines.push(`  - ${e.skill}（${e.sourceId}，${e.license}）：${e.reasons.join('；')}`);
    }
  }
  const bundled = entries.length - ok.length - blocked.length;
  lines.push('');
  lines.push(`合计 ${entries.length} 条：可安装 ${ok.length}，排除 ${blocked.length}。`);
  if (bundled !== 0) lines.push('');
  return lines.join('\n');
}

export function planInstall(entries, { only = null, all = false } = {}) {
  const byName = new Map(entries.map((e) => [e.skill, e]));
  let picked;
  if (Array.isArray(only) && only.length > 0) {
    picked = [];
    const missing = [];
    const rejected = [];
    for (const name of only) {
      const entry = byName.get(name);
      if (!entry) missing.push(name);
      else if (!entry.installable) rejected.push(entry);
      else picked.push(entry);
    }
    return { picked, missing, rejected };
  }
  if (!all) throw new Error('需要 --all 或 --only');
  picked = entries.filter((e) => e.installable);
  return { picked, missing: [], rejected: entries.filter((e) => !e.installable) };
}

class GitError extends Error {
  constructor(kind, message, stderr = '') {
    super(message);
    this.name = 'GitError';
    this.kind = kind;
    this.stderr = stderr;
  }
}

export function classifyGitError(stderrText, message = '') {
  const s = `${stderrText || ''}\n${message || ''}`.toLowerCase();
  if (/(could not resolve host|getaddrinfo|name or service not known|temporary failure in name resolution)/.test(s)) return 'dns';
  if (/(permission denied|publickey|authentication failed|403|401|access denied)/.test(s)) return 'auth';
  if (/(timed out|timeout|operation too slow|early eof|connection reset)/.test(s)) return 'timeout';
  if (/(not found|repository not found|404)/.test(s)) return 'notfound';
  return 'other';
}

const KIND_TEXT = {
  dns: '域名解析失败（检查网络 / DNS）',
  auth: '没有访问权限（私有仓库或凭据失效）',
  timeout: '连接超时（网络慢或被拦）',
  notfound: '仓库或 commit 不存在（锁表可能需要复审）',
  other: 'git 执行失败',
};

function runGit(args, { cwd = null, timeoutMs = 120000, gitRunner = null } = {}) {
  if (gitRunner) return gitRunner(args, { cwd });
  return new Promise((resolve) => {
    const child = spawn('git', args, { cwd: cwd || undefined, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (c) => (out += c.toString('utf8')));
    child.stderr.on('data', (c) => (err += c.toString('utf8')));
    child.once('error', (e) => {
      clearTimeout(timer);
      resolve({ code: -1, out, err: String(e?.message || e) });
    });
    child.once('exit', (code) => {
      clearTimeout(timer);
      resolve({ code: code === null ? -1 : code, out, err });
    });
  });
}

/**
 * 取回一个源仓库到临时目录，并切到锁定 commit。
 * 用 init + fetch --depth 1 <sha>，比整仓 clone 快，也能精确锁版本。
 */
async function fetchSource(entry, { gitRunner = null } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-src-'));
  const steps = [
    ['init', tmp],
    ['remote', 'add', 'origin', entry.repo],
    ['fetch', '--depth', '1', 'origin', entry.commit],
    ['checkout', '--detach', 'FETCH_HEAD'],
  ];
  for (const step of steps) {
    const [cmd, ...rest] = step;
    let args;
    if (cmd === 'init') args = ['init', '--quiet', tmp];
    else if (cmd === 'remote') args = ['remote', ...rest];
    else if (cmd === 'fetch') args = ['fetch', ...rest];
    else args = ['checkout', ...rest];
    const res = await runGit(args, { cwd: cmd === 'init' ? null : tmp, gitRunner });
    if (res.code !== 0) {
      const kind = classifyGitError(res.err, `git ${cmd} 失败`);
      throw new GitError(
        kind,
        `${KIND_TEXT[kind]}：git ${cmd} 退出码 ${res.code}${res.err ? `｜${String(res.err).trim().split('\n').slice(0, 2).join(' ')}` : ''}`,
        res.err
      );
    }
  }
  return tmp;
}

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(src, dest, { recursive: true });
}

/** 在一个已 checkout 的仓库里定位 Skill 目录；找不到 SKILL.md 就判失败。 */
export function locateSkillDir(repoDir, entry) {
  for (const rel of candidateDirs({ install: { sourceSubPath: entry.subPath } }, entry.skill)) {
    const dir = rel === '' ? repoDir : path.join(repoDir, rel);
    if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) continue;
    if (fs.existsSync(path.join(dir, 'SKILL.md'))) return dir;
  }
  return null;
}

/** 从一个已经 checkout 好的仓库目录安装一个 Skill（定位 + 隔离静态扫描 + 复制 + 校验 + 可选多 CLI 软链）。 */
export function installFromRepo(
  entry,
  repoDir,
  { dir, force = false, skipSecurityScan = false, blockedPatterns = DEFAULT_BLOCKED_PATTERNS, linkClis = false, homeDir = os.homedir() } = {}
) {
  const targetDir = path.join(dir, entry.skill);
  if (fs.existsSync(targetDir) && !force) {
    return { ok: true, skipped: true, reason: `已存在，跳过（要覆盖加 --force）：${targetDir}` };
  }
  const skillDir = locateSkillDir(repoDir, entry);
  if (!skillDir) {
    return { ok: false, error: `仓库里找不到 ${entry.skill}/SKILL.md（检查锁表的 sourceSubPath）`, kind: 'missing-skill-md' };
  }
  if (!skipSecurityScan) {
    const scan = scanSkillDirSecurity(skillDir, { blockedPatterns });
    if (!scan.ok) {
      const summary = scan.findings.slice(0, 3).map((f) => `${f.file}(${f.rule})`).join('、');
      return {
        ok: false,
        kind: 'security-blocked',
        findings: scan.findings,
        error: `静态高危扫描拦截 ${entry.skill}，已拒绝落盘：${summary}`,
      };
    }
  }
  copyDir(skillDir, targetDir);
  if (!fs.existsSync(path.join(targetDir, 'SKILL.md'))) {
    return { ok: false, error: `复制后缺少 SKILL.md：${targetDir}`, kind: 'missing-skill-md' };
  }
  const linked = linkClis ? linkSkillToOtherClis(entry.skill, targetDir, { homeDir }) : [];
  return { ok: true, installed: targetDir, linked };
}

/**
 * 安装一条 Skill：取源 → 定位 → 复制 → 校验。
 * gitRunner 可注入，单测不碰网络。
 */
export async function installOne(
  entry,
  { dir, gitRunner = null, force = false, retries = MAX_ATTEMPTS - 1, blockedPatterns = DEFAULT_BLOCKED_PATTERNS, linkClis = false, homeDir = os.homedir() } = {}
) {
  const targetDir = path.join(dir, entry.skill);
  if (fs.existsSync(targetDir) && !force) {
    return { ok: true, skipped: true, reason: `已存在，跳过（要覆盖加 --force）：${targetDir}` };
  }

  let lastError = null;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    let repoDir = null;
    try {
      repoDir = await fetchSource(entry, { gitRunner });
      const res = installFromRepo(entry, repoDir, { dir, force, blockedPatterns, linkClis, homeDir });
      return res.ok ? { ...res, attempts: attempt + 1 } : res;
    } catch (err) {
      lastError = err;
      const retryable = err instanceof GitError && ['dns', 'timeout', 'other'].includes(err.kind);
      if (attempt < retries && retryable) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        continue;
      }
      break;
    } finally {
      if (repoDir) {
        try {
          fs.rmSync(repoDir, { recursive: true, force: true });
        } catch {
          // 临时目录清不掉不影响结果
        }
      }
    }
  }

  const kind = lastError instanceof GitError ? lastError.kind : 'other';
  return {
    ok: false,
    kind,
    error: lastError ? `${KIND_TEXT[kind] || KIND_TEXT.other}：${lastError.message}` : '未知错误',
  };
}

/** 同一仓库的多个 Skill 只取一次源，避免重复克隆。 */
export async function installGroup(
  entries,
  { dir, force = false, gitRunner = null, retries = MAX_ATTEMPTS - 1, blockedPatterns = DEFAULT_BLOCKED_PATTERNS, linkClis = false, homeDir = os.homedir() } = {}
) {
  const results = new Map();
  const repoDir = await fetchSource(entries[0], { gitRunner }).catch((err) => {
    const kind = err instanceof GitError ? err.kind : 'other';
    return { error: err, kind };
  });
  if (repoDir && repoDir.error) {
    for (const entry of entries) {
      results.set(entry.skill, { ok: false, kind: repoDir.kind, error: `${KIND_TEXT[repoDir.kind] || KIND_TEXT.other}：${repoDir.error.message}` });
    }
    return results;
  }
  try {
    for (const entry of entries) {
      results.set(entry.skill, installFromRepo(entry, repoDir, { dir, force, blockedPatterns, linkClis, homeDir }));
    }
  } finally {
    try {
      fs.rmSync(repoDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
  return results;
}

function parseArgs(argv) {
  const opts = { list: false, all: false, only: [], dir: '', dryRun: false, force: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--list') opts.list = true;
    else if (a === '--all') opts.all = true;
    else if (a === '--only') opts.only = String(argv[++i] || '').split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--dir') opts.dir = argv[++i] || '';
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--force') opts.force = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error(`未知参数：${a}`);
  }
  return opts;
}

function usage() {
  return [
    '学员第三方 Skill 批量安装（清单来自 SKILL.lock）',
    '',
    '用法：',
    '  node scripts/install-skills.mjs --list            看能装什么、各自许可',
    '  node scripts/install-skills.mjs --all             装全部白名单项',
    '  node scripts/install-skills.mjs --only a,b,c      只装指定项',
    '  node scripts/install-skills.mjs --all --dry-run   只看计划，不落盘',
    '',
    '选项：',
    '  --dir <目录>   技能安装目录（默认 ~/.agents/skills）',
    '  --force        目标已存在时覆盖',
  ].join('\n');
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(usage());
    return 0;
  }
  const lock = loadLock();
  const catalog = buildCatalog(lock);

  if (opts.list) {
    console.log(formatList(catalog));
    return 0;
  }

  const plan = planInstall(catalog, { only: opts.only, all: opts.all });
  const dir = path.resolve(opts.dir || path.join(os.homedir(), '.agents', 'skills'));

  if (plan.missing.length > 0) console.log(`锁表里没有这些 Skill，已忽略：${plan.missing.join('、')}`);
  if (plan.rejected.length > 0) {
    console.log('以下条目被排除（不可自动安装）：');
    for (const e of plan.rejected) console.log(`  - ${e.skill}（${e.license}）：${e.reasons.join('；')}`);
  }
  console.log(`计划安装 ${plan.picked.length} 个到：${dir}`);
  for (const e of plan.picked) console.log(`  · ${e.skill} ← ${e.repo}@${e.commit.slice(0, 7)}（${e.license}）`);

  if (plan.picked.length === 0) {
    console.log('没有可安装项。');
    return 0;
  }
  if (opts.dryRun) {
    console.log('dry-run：以上只是计划，本次没有克隆也没有写入任何文件。');
    return 0;
  }

  let failed = 0;
  const groups = new Map();
  for (const entry of plan.picked) {
    const key = `${entry.repo}@${entry.commit}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  const blockedPatterns = Array.isArray(lock?.policy?.blockedPatterns) ? lock.policy.blockedPatterns : DEFAULT_BLOCKED_PATTERNS;
  const linkClis = !opts.dir;
  for (const group of groups.values()) {
    let results;
    if (group.length === 1) {
      const res = await installOne(group[0], { dir, force: opts.force, blockedPatterns, linkClis });
      results = new Map([[group[0].skill, res]]);
    } else {
      results = await installGroup(group, { dir, force: opts.force, blockedPatterns, linkClis });
    }
    for (const entry of group) {
      const res = results.get(entry.skill);
      if (res.ok && res.skipped) console.log(`跳过 ${entry.skill}：${res.reason}`);
      else if (res.ok) console.log(`已安装 ${entry.skill} → ${res.installed}`);
      else {
        failed += 1;
        console.log(`安装失败 ${entry.skill}：${res.error}`);
      }
    }
  }
  console.log(`完成：成功 ${plan.picked.length - failed}，失败 ${failed}。`);
  return failed === 0 ? 0 : 1;
}

const isMain = (() => {
  if (!process.argv[1]) return false;
  const selfFile = fileURLToPath(import.meta.url);
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(selfFile);
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(selfFile);
  }
})();
if (isMain) {
  main()
    .then((code) => process.exit(code))
    .catch((err) => {
      console.error(`执行失败：${String(err?.message || err)}`);
      process.exit(1);
    });
}
