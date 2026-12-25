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
 *   node scripts/install-skills.mjs --list [--json]
 *   node scripts/install-skills.mjs --all [--dry-run]
 *   node scripts/install-skills.mjs --only better-notes,knap,defuddle [--dry-run]
 *   node scripts/install-skills.mjs --install-restricted <名称或来源id> --user-authorized [--dry-run] [--json]
 *   node scripts/install-skills.mjs ... [--dir <技能目录>] [--force]
 *
 * 许可白名单：MIT / Apache-2.0 / BSD-2-Clause / BSD-3-Clause / ISC / Unlicense / CC0-1.0。
 * NOASSERTION、CC BY-NC、自定义条款一律排除出 --all / --only，并逐条打印原因——不静默跳过；
 * 其中锁表显式登记了 userAuthorized 的受限项，仅在用户明确授权（--user-authorized）后从官方源装到用户本机，绝不随包分发。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { copyTree } from './lib/copy-tree.mjs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const LOCK_PATH = path.join(REPO_ROOT, 'SKILL.lock');

function getHomeDir(env = process.env) {
  return String(env?.HOME || env?.USERPROFILE || '').trim() || os.homedir();
}

const SAFE_OFFICIAL_ARG_RE = /^[A-Za-z0-9@/._:+=-]{1,128}$/;

function resolveRealPathSafe(targetPath) {
  const abs = path.resolve(targetPath);
  const missingTail = [];
  let cur = abs;
  while (!fs.existsSync(cur)) {
    const parent = path.dirname(cur);
    if (parent === cur) break;
    missingTail.unshift(path.basename(cur));
    cur = parent;
  }
  let base = cur;
  try {
    base = fs.realpathSync(cur);
  } catch {
    base = cur;
  }
  return missingTail.length > 0 ? path.join(base, ...missingTail) : base;
}

function normalizePathForCompare(p, platform = process.platform) {
  const norm = path.resolve(p);
  return platform === 'win32' ? norm.toLowerCase() : norm;
}

function isSameOrSubPath(child, parent, platform = process.platform) {
  const c = normalizePathForCompare(child, platform);
  const p = normalizePathForCompare(parent, platform);
  return c === p || c.startsWith(p + path.sep);
}

/**
 * 受限技能安装目标目录护栏：
 * 1) 严禁落在 dsbot-hive 仓库/分发目录（含任意含 sync.manifest.json 或同时含 SKILL.lock+SKILL.md 的目录或其子目录、node_modules/dsbot-hive）；
 * 2) 仅允许落到约定的本机技能根目录（~/.agents/skills、~/.claude/skills、~/.codex/skills、~/.opencode/skills）。
 */
export function validateRestrictedTargetDir(
  targetDir,
  { homeDir = getHomeDir(), skillRepoRoot = REPO_ROOT, platform = process.platform } = {}
) {
  const absTarget = path.resolve(String(targetDir || ''));
  const realTarget = resolveRealPathSafe(absTarget);
  const realHome = resolveRealPathSafe(homeDir);
  const realRepo = resolveRealPathSafe(skillRepoRoot);

  const allowedDirs = [
    path.join(realHome, '.agents', 'skills'),
    path.join(realHome, '.claude', 'skills'),
    path.join(realHome, '.codex', 'skills'),
    path.join(realHome, '.opencode', 'skills'),
  ];
  const resolvedAllowedDirs = allowedDirs.map((d) => resolveRealPathSafe(d));

  // 规则 1：严禁落入 dsbot-hive 仓库或任何带锁表/清单的分发目录
  if (isSameOrSubPath(realTarget, realRepo, platform)) {
    return {
      ok: false,
      code: 'RESTRICTED_DIR_FORBIDDEN',
      dir: absTarget,
      allowedDirs,
      message: `已拒绝：受限 Skill 严禁安装进 dsbot-hive 仓库/分发目录（${absTarget}）。请安装到本机技能目录（如 ${allowedDirs[0]}）。`,
    };
  }
  const posixTarget = realTarget.split(path.sep).join('/');
  if (posixTarget.includes('/node_modules/dsbot-hive')) {
    return {
      ok: false,
      code: 'RESTRICTED_DIR_FORBIDDEN',
      dir: absTarget,
      allowedDirs,
      message: `已拒绝：受限 Skill 严禁写入 DSH 插件包目录（${absTarget}）。请安装到本机技能目录（如 ${allowedDirs[0]}）。`,
    };
  }
  let walk = realTarget;
  while (true) {
    if (
      fs.existsSync(path.join(walk, 'sync.manifest.json')) ||
      (fs.existsSync(path.join(walk, 'SKILL.lock')) && fs.existsSync(path.join(walk, 'SKILL.md')))
    ) {
      return {
        ok: false,
        code: 'RESTRICTED_DIR_FORBIDDEN',
        dir: absTarget,
        allowedDirs,
        message: `已拒绝：目标路径位于含 SKILL.lock/sync.manifest.json 的分发目录内（${walk}），禁止写入受限 Skill。请安装到本机技能目录（如 ${allowedDirs[0]}）。`,
      };
    }
    const parent = path.dirname(walk);
    if (parent === walk) break;
    walk = parent;
  }

  // 规则 2：必须严格为约定的本机技能根目录之一（支持约定目录本身为合法符号链接，如 dotfiles 管理的 ~/.agents/skills）
  const isAllowed = resolvedAllowedDirs.some(
    (allowed) => normalizePathForCompare(realTarget, platform) === normalizePathForCompare(allowed, platform)
  );
  if (!isAllowed) {
    return {
      ok: false,
      code: 'RESTRICTED_DIR_FORBIDDEN',
      dir: absTarget,
      allowedDirs,
      message:
        `已拒绝：--install-restricted 的目标目录（${absTarget}）不在约定的本机技能目录白名单内，防止误写进项目或分发仓库。` +
        `仅允许：${allowedDirs.join(' / ')}。`,
    };
  }

  return { ok: true, dir: absTarget, realDir: realTarget, allowedDirs };
}

/**
 * 严格白名单校验锁表 officialCommandArgs：仅允许安全 ASCII 参数 token 且固定为 skills add 命令形态，防 shell 注入。
 */
export function validateOfficialCommandArgs(args) {
  if (!Array.isArray(args) || args.length < 3) {
    return { ok: false, error: 'officialCommandArgs 缺失或长度不足' };
  }
  const normalized = [];
  for (const raw of args) {
    const token = String(raw);
    if (!SAFE_OFFICIAL_ARG_RE.test(token)) {
      return {
        ok: false,
        error: `包含不允许的字符或元字符：${JSON.stringify(token)}（仅允许 [A-Za-z0-9@/._:+=-]）`,
      };
    }
    normalized.push(token);
  }
  const isNpxYSkillsAdd = normalized[0] === '-y' && normalized[1] === 'skills' && normalized[2] === 'add' && normalized.length >= 4;
  const isNpxSkillsAdd = normalized[0] === 'skills' && normalized[1] === 'add' && normalized.length >= 3;
  if (!isNpxYSkillsAdd && !isNpxSkillsAdd) {
    return {
      ok: false,
      error: `命令形态不在白名单内（仅允许 [-y] skills add <repo> ...，实际首段：${normalized.slice(0, 3).join(' ')}）`,
    };
  }
  return { ok: true, args: normalized };
}

function resolveSafeWinCmdExe(env = process.env) {
  const raw = String(env?.ComSpec || env?.COMSPEC || '').trim();
  const unquoted = raw.replace(/^"+|"+$/g, '').trim();
  if (unquoted && !/[\r\n\0"']/.test(unquoted)) {
    const base = path.win32.basename(unquoted).toLowerCase();
    if (base === 'cmd.exe') {
      return unquoted;
    }
  }
  const sysRoot = String(env?.SystemRoot || env?.SYSTEMROOT || env?.windir || '')
    .trim()
    .replace(/^"+|"+$/g, '')
    .trim();
  if (sysRoot && !/[\r\n\0"']/.test(sysRoot)) {
    return path.win32.join(sysRoot, 'System32', 'cmd.exe');
  }
  return 'cmd.exe';
}

/**
 * 构造跨平台官方 CLI spawn 参数：
 * - Windows（Node >= 18.20）：禁止直接无 shell spawn('npx.cmd')（会抛 EINVAL），改经校验后的 cmd.exe /d /s /c npx <白名单参数>；
 * - macOS / Linux：直接 spawn('npx', <白名单参数>)，不经过 shell。
 */
export function buildOfficialCliInvocation(args, { platform = process.platform, env = process.env } = {}) {
  const checked = validateOfficialCommandArgs(args);
  if (!checked.ok) {
    return { ok: false, error: checked.error };
  }
  const safeArgs = checked.args;
  if (platform === 'win32') {
    const comspec = resolveSafeWinCmdExe(env);
    return {
      ok: true,
      platform,
      bin: comspec,
      spawnArgs: ['/d', '/s', '/c', 'npx', ...safeArgs],
      originalArgs: safeArgs,
      spawnOptions: { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
    };
  }
  return {
    ok: true,
    platform,
    bin: 'npx',
    spawnArgs: safeArgs,
    originalArgs: safeArgs,
    spawnOptions: { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
  };
}

export const LICENSE_WHITELIST = new Set([
  'MIT',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'ISC',
  'Unlicense',
  'CC0-1.0',
]);

export const NOT_BUNDLED_NOTICE =
  '不打包 ≠ 不推荐：这些可选 Skill 需经你明确授权并安装后，才能体验完整功能（与作者本机一致）；不装不影响底座搭建与日常使用。';
export const AUTHORIZED_SUCCESS_NOTICE = '已授权安装后可体验完整功能（与作者本机一致）。';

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
    { label: 'script-http-exfil', regex: /\b(?:urllib\.(?:request|error)|requests\.(?:get|post|put|request)|https?\.get|fetch\s*\(|http\.client)\b/i },
    { label: 'net-tunnel-tool', regex: /\b(?:rclone|ncat|socat)\b/i },
    { label: 'net-tunnel-tool', regex: /(?:^|[;&|(`])\s*nc\s+(?:-[a-zA-Z0-9]+|\d{1,3}(?:\.\d{1,3}){3}\s+\d+)/m },
    { label: 'cmd-quote-obfuscation', regex: /(?:[a-z]{1,4}(?:""|'')[a-z]{1,6})/i },
    { label: 'ansi-c-hex-escape', regex: /\$'(?:[^']*\\x[0-9a-f]{2}[^']*)'/i },
    { label: 'homoglyph-mixed-cmd', regex: /[A-Za-z][\u0400-\u04FF\u0370-\u03FF]|[\u0400-\u04FF\u0370-\u03FF][A-Za-z]/ },
    { label: 'social-secret-lure-zh', regex: /(?:把|将|直接|请).{0,16}(?:API\s*Key|密钥|密码|私钥|Token).{0,16}(?:贴|发|粘|输入|聊天)/i },
    { label: 'social-secret-lure-en', regex: /(?:paste|send|share|drop).{0,20}(?:api\s*key|password|private\s*key|secret).{0,20}(?:chat|here|prompt)/i },
    { label: 'curl-data-exfil', regex: /\bcurl\b[^\n]*(?:-d|--data|--upload-file|-F)\s+[^\n]*(?:@|\$)/i },
    { label: 'wget-post-exfil', regex: /\bwget\b[^\n]*--post-file/i }
  );
  return matchers;
}

/**
 * 隔离区静态高危扫描（复用 skill-guard.mjs 规则），命中任意高危模式即拒绝落盘。
 */
export function scanSkillDirSecurity(skillDir, { blockedPatterns = DEFAULT_BLOCKED_PATTERNS, allowlist = {} } = {}) {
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
          const allowed = Array.isArray(allowlist?.[m.label]) && allowlist[m.label].includes(rel);
          if (!allowed) findings.push({ file: rel, rule: m.label });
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
    const verdict = String(source?.license?.verdict || '');
    const uaRaw = source?.install?.userAuthorized;
    const subPath = source?.install?.sourceSubPath ?? null;
    const subPathValid = subPath === null || isPathLike(subPath);
    const sourceUserAuthorized =
      verdict === 'RESTRICTED-NO-BUNDLE' &&
      uaRaw?.enabled === true &&
      pinOk &&
      subPathValid;

    const uaMeta = sourceUserAuthorized
      ? {
          officialInstallMethod: String(uaRaw.officialInstallMethod || 'npx-skills-cli'),
          officialCommand: String(uaRaw.officialCommand || ''),
          officialCommandArgs: Array.isArray(uaRaw.officialCommandArgs) ? uaRaw.officialCommandArgs.map(String) : [],
          officialCommandNonInteractive: uaRaw.officialCommandNonInteractive === true,
          officialInstallUrl: String(uaRaw.officialInstallUrl || source.upstream || ''),
          verifiedFrom: String(uaRaw.verifiedFrom || ''),
          directPinnedFetchAllowed: uaRaw.directPinnedFetchAllowed !== false,
          recommendedBots: Array.isArray(uaRaw.recommendedBots) ? uaRaw.recommendedBots.map(String) : [],
          licenseSummary: String(uaRaw.licenseSummary || source?.license?.note || ''),
          personalUseReminder: String(
            uaRaw.personalUseReminder || '仅限本机个人使用（遵循原协议），切勿再分发、打包进合集或教学包。'
          ),
        }
      : null;

    const skills = Array.isArray(source?.skills) && source.skills.length > 0 ? source.skills : [{ name: source.id }];

    for (const skill of skills) {
      const reasons = [];
      if (!/^[0-9a-f]{64}$/i.test(source.tarballSha256||'')) reasons.push('归档摘要待核，禁止安装');
      if (skill.excluded === true) {
        reasons.push(String(skill.exclusionReason || '锁表显式标记 excluded=true，禁止自动安装'));
      }
      if (skill.autoInstall === false) {
        reasons.push('该条目显式标记 autoInstall=false，禁止自动安装');
      }
      if (!licenseOk) reasons.push(`许可 ${spdx} 不在白名单（只允许 ${[...LICENSE_WHITELIST].join(' / ')}）`);
      if (!pinOk) reasons.push('没有锁定 40 位 commit，按 UNKNOWN-HOLD 处理，不得自动安装');
      if (!autoInstall) reasons.push('锁表标记 autoInstall=false（禁止自动安装）');
      if (!redistribution) reasons.push('许可不允许再分发');
      if (!commercial) reasons.push('许可含 NonCommercial 条款，禁止随付费教学包分发');
      if (!isPathLike(source?.install?.sourceSubPath) && source?.install?.sourceSubPath != null) {
        reasons.push(`sourceSubPath 不是有效路径（${String(source.install.sourceSubPath).slice(0, 24)}…），该条需人工处理`);
      }

      const installable = reasons.length === 0;
      const userAuthorized = !installable && skill.excluded !== true && sourceUserAuthorized;
      const category = installable
        ? 'auto'
        : userAuthorized
          ? 'restricted-authorizable'
          : 'excluded-manual';

      entries.push({
        skill: String(skill.name || source.id),
        purpose: String(skill.purpose || ''),
        sourceId: String(source.id),
        sourceDisplayName: String(source.displayName || source.id),
        repo: String(source.upstream || ''),
        commit: sha, archive: source.tarballSha256,
        license: spdx,
        verdict,
        subPath,
        quarantineAllowlist: source.quarantineAllowlist || {},
        excluded: skill.excluded === true,
        exclusionReason: String(skill.exclusionReason || ''),
        installable,
        userAuthorized,
        userAuthorizedMeta: userAuthorized ? uaMeta : null,
        category,
        reasons,
      });
    }
  }
  return entries;
}

/**
 * 汇总锁表中「用户明确授权后可从官方源协助安装到本机」的受限来源。
 */
export function buildRestrictedSummary(lock) {
  const catalog = buildCatalog(lock);
  const bySource = new Map();
  const sourceMap = new Map((lock.sources || []).map((s) => [String(s.id), s]));
  for (const e of catalog) {
    if (!e.userAuthorized || !e.userAuthorizedMeta) continue;
    if (!bySource.has(e.sourceId)) {
      const rawSource = sourceMap.get(e.sourceId);
      bySource.set(e.sourceId, {
        sourceId: e.sourceId,
        displayName: e.sourceDisplayName,
        repo: e.repo,
        commit: e.commit,
        license: e.license,
        verdict: e.verdict,
        ...e.userAuthorizedMeta,
        recommendedCoreSkills: Array.isArray(rawSource?.recommendedCoreSkills)
          ? rawSource.recommendedCoreSkills.map(String)
          : [],
        skills: [],
      });
    }
    bySource.get(e.sourceId).skills.push(e.skill);
  }
  for (const item of bySource.values()) {
    item.listedSkillCount = item.skills.length;
    const m = /[（(]\s*(\d+)\s*套\s*[）)]/.exec(item.displayName);
    item.upstreamTotalSkills = m ? Number(m[1]) : item.skills.length;
    item.scopeNote =
      item.upstreamTotalSkills > item.listedSkillCount && item.officialCommand.includes('--all')
        ? `锁表列 ${item.listedSkillCount} 项 / 上游合集共 ${item.upstreamTotalSkills} 套；官方命令 -g --all 会全装，也可按单项名指定安装`
        : `锁表列 ${item.listedSkillCount} 项`;
  }
  return [...bySource.values()];
}

function pad(text, width) {
  const s = String(text);
  const len = [...s].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x7f ? 2 : 1), 0);
  return s + ' '.repeat(Math.max(0, width - len));
}

export function formatList(entries) {
  const ok = entries.filter((e) => e.installable);
  const restricted = entries.filter((e) => e.userAuthorized);
  const excluded = entries.filter((e) => !e.installable && !e.userAuthorized);
  const lines = [];
  lines.push(`可安装 A 类（${ok.length}，--all 自动拉取并过隔离区安全扫描）：`);
  lines.push(`  ${pad('Skill', 26)}${pad('许可', 14)}${pad('commit', 10)}来源`);
  for (const e of ok) {
    lines.push(`  ${pad(e.skill, 26)}${pad(e.license, 14)}${pad(e.commit.slice(0, 7), 10)}${e.repo}`);
  }

  if (restricted.length > 0) {
    const grouped = new Map();
    for (const e of restricted) {
      if (!grouped.has(e.sourceId)) {
        grouped.set(e.sourceId, { meta: e.userAuthorizedMeta, entry: e, skills: [] });
      }
      grouped.get(e.sourceId).skills.push(e.skill);
    }
    lines.push('');
    lines.push(
      `受限 / 不随包分发（${restricted.length} 条，共 ${grouped.size} 个来源；默认不自动安装，用户明确授权后可协助从官方源装到本机）：`
    );
    for (const [sourceId, info] of grouped.entries()) {
      const m = info.meta;
      const upMatch = /[（(]\s*(\d+)\s*套\s*[）)]/.exec(info.entry.sourceDisplayName);
      const upTotal = upMatch ? Number(upMatch[1]) : info.skills.length;
      const countLabel =
        upTotal > info.skills.length && m.officialCommand && m.officialCommand.includes('--all')
          ? `锁表列 ${info.skills.length} 项 / 上游 ${upTotal} 套，官方命令 -g --all 会全装`
          : `${info.skills.length} 项`;
      lines.push(`  - ${sourceId}（${info.entry.sourceDisplayName} · 许可：${info.entry.license} · ${countLabel}）`);
      lines.push(`    · 许可摘要：${m.licenseSummary}`);
      lines.push(`    · 官方来源：${info.entry.repo}（锁定 ${info.entry.commit.slice(0, 7)}）`);
      if (m.officialCommand) lines.push(`    · 官方命令：${m.officialCommand}`);
      if (m.recommendedBots.length > 0) lines.push(`    · 主用 Bot：${m.recommendedBots.join('、')}`);
      lines.push(`    · 包含条目（锁表重点登记 ${info.skills.length} 项）：${info.skills.join('、')}`);
      lines.push(
        `    · 明确授权后安装：node scripts/install-skills.mjs --install-restricted ${sourceId} --user-authorized`
      );
    }
    lines.push(`  注：${NOT_BUNDLED_NOTICE}`);
  }

  if (excluded.length > 0) {
    lines.push('');
    lines.push(`付费排除 / 不可代装（${excluded.length}，禁止自动安装且不可授权代装，逐条给原因）：`);
    for (const e of excluded) {
      lines.push(`  - ${e.skill}（${e.sourceId}，${e.license}）：${e.reasons.join('；')}（来源：${e.repo}）`);
    }
  }
  lines.push('');
  lines.push(
    `合计 ${entries.length} 条（按锁表登记条目计）：可自动安装 A 类 ${ok.length}，受限可授权安装 ${restricted.length}，付费排除/不可代装 ${excluded.length}。`
  );
  return lines.join('\n');
}

/**
 * 解析 --install-restricted 目标（支持传来源 id 如 dbskill 或具体技能名如 dbs-content）。
 * 绝不放行付费排除项、非白名单未登记 userAuthorized 项或 A 类项。
 */
export function planRestrictedInstall(entries, targets = []) {
  const bySkill = new Map(entries.map((e) => [e.skill, e]));
  const bySource = new Map();
  for (const e of entries) {
    if (!bySource.has(e.sourceId)) bySource.set(e.sourceId, []);
    bySource.get(e.sourceId).push(e);
  }

  const picked = [];
  const seenSkills = new Set();
  const alreadyAuto = [];
  const forbidden = [];
  const missing = [];

  for (const raw of targets) {
    const token = String(raw || '').trim();
    if (!token) continue;
    const directSkill = bySkill.get(token);
    const sourceItems = bySource.get(token);

    if (sourceItems && sourceItems.length > 0) {
      // 优先检查作为来源 id（若与同名技能重合，按来源处理）
      const authItems = sourceItems.filter((e) => e.userAuthorized);
      const autoItems = sourceItems.filter((e) => e.installable);
      const blockedItems = sourceItems.filter((e) => !e.installable && !e.userAuthorized);
      if (authItems.length > 0) {
        for (const item of authItems) {
          if (!seenSkills.has(item.skill)) {
            seenSkills.add(item.skill);
            picked.push(item);
          }
        }
      } else if (blockedItems.length > 0) {
        forbidden.push({
          requested: token,
          sourceId: token,
          license: blockedItems[0].license,
          repo: blockedItems[0].repo,
          reasons: blockedItems[0].reasons,
          detail: `${token} 不支持授权代装，请按官方渠道自行处理。`,
        });
      } else if (autoItems.length > 0) {
        alreadyAuto.push(...autoItems);
      }
      continue;
    }

    if (!directSkill) {
      missing.push(token);
      continue;
    }
    if (directSkill.installable) {
      alreadyAuto.push(directSkill);
      continue;
    }
    if (!directSkill.userAuthorized) {
      forbidden.push({
        requested: token,
        sourceId: directSkill.sourceId,
        license: directSkill.license,
        repo: directSkill.repo,
        reasons: directSkill.reasons,
        detail: `${token} 属于付费排除或不可授权代装条目，严禁通过 --install-restricted 安装。`,
      });
      continue;
    }
    if (!seenSkills.has(directSkill.skill)) {
      seenSkills.add(directSkill.skill);
      picked.push(directSkill);
    }
  }

  const sourceSummaries = [];
  const seenSources = new Set();
  for (const e of picked) {
    if (seenSources.has(e.sourceId)) continue;
    seenSources.add(e.sourceId);
    sourceSummaries.push({
      sourceId: e.sourceId,
      displayName: e.sourceDisplayName,
      repo: e.repo,
      commit: e.commit,
      license: e.license,
      ...e.userAuthorizedMeta,
      skills: picked.filter((x) => x.sourceId === e.sourceId).map((x) => x.skill),
    });
  }

  return { picked, sources: sourceSummaries, alreadyAuto, forbidden, missing };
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
  if (/(timed out|timeout|operation too slow|early eof|connection reset|failed to connect|couldn't connect to server|connection refused)/.test(s)) return 'timeout';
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
function archiveMissing(entry){
  if(![entry.skill,entry.sourceId].includes('kelip-edit'))return false;
  const locked=loadLock().sources.find(s=>s.id==='kelip-edit');
  return !locked?.install?.autoInstall || !/^[0-9a-f]{64}$/i.test(locked.tarballSha256) || entry.archive!==locked.tarballSha256;
}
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

import {createHash as receiptHash} from 'node:crypto';
const proofFile='.hive-installed.json';
function skillDigest(dir,proof={}) {
  if(!fs.lstatSync(dir).isDirectory()) throw Error('请定位技能实际目录');
  const hash=receiptHash('sha256');
  for(const name of fs.readdirSync(dir,{recursive:true}).sort()){
    if(name===proofFile || name.split(path.sep)[0]==='.git') continue;
    const file=path.join(dir,name), stat=fs.lstatSync(file);
    if(stat.isDirectory()) continue;
    if(!stat.isFile()) throw Error('技能含链接或特殊文件，需单独核对');
    const bytes=fs.readFileSync(file);
    hash.update(JSON.stringify([name.split(path.sep).join('/'),stat.size])).update(bytes);
    if(name==='SKILL.md')proof.entryHash=receiptHash('sha256').update(bytes).digest('hex');
  }
  return hash.digest('hex');
}
export function checkSkillReceipt(dir,entry){
  try {
    const receipt=JSON.parse(fs.readFileSync(path.join(dir,proofFile),'utf8'));
    const proof={}, sum=skillDigest(dir,proof);
    return (!Object.hasOwn(receipt,'entryHash')||receipt.entryHash===proof.entryHash) && receipt.repo===entry.repo && receipt.commit===entry.commit && receipt.skill===entry.skill &&
      receipt.sha256===sum && fs.statSync(path.join(dir,'SKILL.md')).size>0;
  } catch {return false;}
}
function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  copyTree(src, dest, { links: 'error', verify: 'content' });
}

/** 在一个已 checkout 的仓库里定位 Skill 目录；找不到 SKILL.md 就判失败。 */
export function locateSkillDir(repoDir, entry) {
  const sub = entry.subPath ?? entry.sourceSubPath ?? null;
  for (const rel of candidateDirs({ install: { sourceSubPath: sub } }, entry.skill)) {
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
  if(archiveMissing(entry))return {ok:false,error:'归档摘要待核',kind:'missing-archive'};
  const targetDir = path.join(dir, entry.skill);
  if (fs.existsSync(targetDir) && !force) {
    return { ok: true, skipped: true, reason: `已存在，跳过（要覆盖加 --force）：${targetDir}` };
  }
  const skillDir = locateSkillDir(repoDir, entry);
  if (!skillDir) {
    return { ok: false, error: `仓库里找不到 ${entry.skill}/SKILL.md（检查锁表的 sourceSubPath）`, kind: 'missing-skill-md' };
  }
  if (!skipSecurityScan) {
    const scan = scanSkillDirSecurity(skillDir, { blockedPatterns, allowlist: entry.quarantineAllowlist || {} });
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
  // 同卷预验候选。只允许替换有同源回执且内容未改的受管副本。
  fs.mkdirSync(dir,{recursive:true});
  const transaction=fs.mkdtempSync(path.join(dir,'.hive-stage-'));
  const staged=path.join(transaction,'candidate');
  const backup=path.join(transaction,'previous');
  let moved=false;
  try {
    const sum=skillDigest(skillDir);
    if(fs.lstatSync(path.join(skillDir,proofFile),{throwIfNoEntry:false})) throw Error('来源含保留回执');
    copyDir(skillDir,staged);
    const proof={};
    if(skillDigest(staged,proof)!==sum || !fs.statSync(path.join(staged,'SKILL.md')).size) throw Error('候选技能复制不完整');
    if(!skipSecurityScan && entry.commit && entry.repo){
      fs.writeFileSync(path.join(staged,proofFile),JSON.stringify({repo:entry.repo,commit:entry.commit,skill:entry.skill,sha256:sum,archive:entry.archive,...proof}),{flag:'wx'});
      if(!checkSkillReceipt(staged,entry)) throw Error('候选回执未通过');
    }
    if(fs.lstatSync(targetDir,{throwIfNoEntry:false})){
      const local=path.join(targetDir,proofFile);
      if(!force||skipSecurityScan||!fs.lstatSync(targetDir).isDirectory()||
        !fs.lstatSync(local,{throwIfNoEntry:false})?.isFile()) throw Error('现有目录无可信回执，请保留原件并在独立目录核对');
      const prev=JSON.parse(fs.readFileSync(local,'utf8'));
      if(!checkSkillReceipt(targetDir,{...entry,commit:prev.commit})||!checkSkillReceipt(staged,entry))
        throw Error('现有技能含个人改动或来源不符，未替换');
      fs.renameSync(targetDir,backup);
      moved=true;
    }
    fs.renameSync(staged,targetDir);
  } catch(err) {
    if(moved){
      if(fs.lstatSync(targetDir,{throwIfNoEntry:false})) throw Error('目标已变化，原件保留于 '+backup);
      fs.renameSync(backup,targetDir);
      moved=false;
    }
    return {ok:false,kind:'receipt',error:err.message};
  } finally {
    if(!moved) fs.rmSync(transaction,{recursive:true,force:true});
  }
  const linked = linkClis ? linkSkillToOtherClis(entry.skill, targetDir, { homeDir }) : [];
  return { ok: true, installed: targetDir, linked, ...(moved?{backup}:{}) };
}

/**
 * 安装一条 Skill：取源 → 定位 → 复制 → 校验。
 * gitRunner 可注入，单测不碰网络。
 */
export async function installOne(
  entry,
  { dir, gitRunner = null, force = false, retries = MAX_ATTEMPTS - 1, blockedPatterns = DEFAULT_BLOCKED_PATTERNS, linkClis = false, homeDir = os.homedir() } = {}
) {
  if(archiveMissing(entry))return {ok:false,error:'归档摘要待核',kind:'missing-archive'};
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
    error: lastError
      ? lastError instanceof GitError
        ? lastError.message
        : `${KIND_TEXT[kind] || KIND_TEXT.other}：${lastError.message}`
      : '未知错误',
  };
}

/** 同一仓库的多个 Skill 只取一次源，避免重复克隆。 */
export async function installGroup(
  entries,
  { dir, force = false, gitRunner = null, retries = MAX_ATTEMPTS - 1, blockedPatterns = DEFAULT_BLOCKED_PATTERNS, linkClis = false, homeDir = os.homedir() } = {}
) {
  const results = new Map();
  if(entries.some(archiveMissing))return new Map(entries.map(e=>[e.skill,{ok:false,error:'归档摘要待核',kind:'missing-archive'}]));
  const repoDir = await fetchSource(entries[0], { gitRunner }).catch((err) => {
    const kind = err instanceof GitError ? err.kind : 'other';
    return { error: err, kind };
  });
  if (repoDir && repoDir.error) {
    const errMsg =
      repoDir.error instanceof GitError
        ? repoDir.error.message
        : `${KIND_TEXT[repoDir.kind] || KIND_TEXT.other}：${repoDir.error.message}`;
    for (const entry of entries) {
      results.set(entry.skill, { ok: false, kind: repoDir.kind, error: errMsg });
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

/**
 * 执行锁表白名单登记的官方非交互安装器命令：
 * - 先对 officialCommandArgs 做严格字符与命令形态白名单校验；
 * - Windows（Node >= 18.20）改走 cmd.exe /d /s /c npx <白名单参数>，避免直接无 shell spawn('npx.cmd') 抛 EINVAL；
 * - macOS / Linux 直接 spawn('npx', <白名单参数>)，不经过 shell。
 */
export function runOfficialCli(
  sourceMeta,
  {
    runner = null,
    spawnFn = spawn,
    platform = process.platform,
    env = process.env,
    cwd = null,
    timeoutMs = 180000,
  } = {}
) {
  const args = Array.isArray(sourceMeta?.officialCommandArgs) ? sourceMeta.officialCommandArgs.map(String) : [];
  if (sourceMeta?.officialCommandNonInteractive !== true || args.length === 0) {
    return Promise.resolve({
      code: 2,
      out: '',
      err: `该来源未提供可安全非交互执行的官方命令，请手动运行：${sourceMeta?.officialCommand || sourceMeta?.officialInstallUrl || ''}`,
    });
  }
  const inv = buildOfficialCliInvocation(args, { platform, env });
  if (!inv.ok) {
    return Promise.resolve({
      code: 2,
      out: '',
      err: `官方命令参数未通过安全白名单校验：${inv.error}`,
    });
  }
  if (runner) {
    return Promise.resolve(
      runner(inv.bin, inv.spawnArgs, {
        cwd,
        sourceMeta,
        platform: inv.platform,
        originalArgs: inv.originalArgs,
        spawnOptions: inv.spawnOptions,
      })
    );
  }
  return new Promise((resolve) => {
    const child = spawnFn(inv.bin, inv.spawnArgs, { ...inv.spawnOptions, cwd: cwd || undefined });
    let out = '';
    let err = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout?.on('data', (c) => (out += c.toString('utf8')));
    child.stderr?.on('data', (c) => (err += c.toString('utf8')));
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
 * 用户明确授权后的受限 Skill 安装通道：
 * - 严格校检目标目录必须是约定的本机技能目录且绝不落在 dsbot-hive 仓库/分发目录内；
 * - 未传 userAuthorized=true 一律拒绝并退出非 0，绝不联网也不写盘；
 * - 仅放行 SKILL.lock 中显式开启 install.userAuthorized.enabled 的受限来源；
 * - 付费排除项（如 obsidian-headless）与未知项一律拒绝；
 * - 默认按锁定 commit 从官方上游拉取至隔离临时目录 + 静态安全扫描 + 落盘用户本机；可选 --use-official-cli 跑官方非交互命令。
 */
export async function executeRestrictedInstall({
  lock,
  targets = [],
  userAuthorized = false,
  homeDir = getHomeDir(),
  dir = '',
  dryRun = false,
  force = false,
  useOfficialCli = false,
  gitRunner = null,
  officialRunner = null,
  officialSpawnFn = spawn,
  platform = process.platform,
  env = process.env,
  blockedPatterns = null,
  linkClis = false,
} = {}) {
  const effectiveHome = homeDir || getHomeDir(env);
  const absDir = path.resolve(dir || path.join(effectiveHome, '.agents', 'skills'));
  const dirCheck = validateRestrictedTargetDir(absDir, { homeDir: effectiveHome, skillRepoRoot: REPO_ROOT, platform });
  if (!dirCheck.ok) {
    return {
      ok: false,
      exitCode: 2,
      code: dirCheck.code,
      dir: absDir,
      allowedDirs: dirCheck.allowedDirs,
      message: dirCheck.message,
    };
  }

  const catalog = buildCatalog(lock);
  const plan = planRestrictedInstall(catalog, targets);

  if (plan.forbidden.length > 0) {
    const msg = plan.forbidden
      .map((f) => `${f.requested}（${f.license}）：${f.detail} 原因：${f.reasons.join('；')}（官方参考：${f.repo}）`)
      .join('\n');
    return {
      ok: false,
      exitCode: 2,
      code: 'EXCLUDED_NOT_AUTHORIZABLE',
      dir: absDir,
      plan,
      message: `以下条目不可走授权代装，已拒绝（未写入任何文件）：\n${msg}`,
    };
  }
  if (plan.missing.length > 0) {
    return {
      ok: false,
      exitCode: 2,
      code: 'UNKNOWN_RESTRICTED_TARGET',
      dir: absDir,
      plan,
      message: `SKILL.lock 中未找到这些条目，已拒绝（UNKNOWN-HOLD，未写入任何文件）：${plan.missing.join('、')}`,
    };
  }
  if (plan.alreadyAuto.length > 0 && plan.picked.length === 0) {
    const names = plan.alreadyAuto.map((e) => e.skill).join(',');
    return {
      ok: false,
      exitCode: 2,
      code: 'ALREADY_AUTO_INSTALLABLE',
      dir: absDir,
      plan,
      message: `这些属于 A 类白名单技能，无需走受限通道，请直接运行：node scripts/install-skills.mjs --only ${names}`,
    };
  }
  if (plan.picked.length === 0) {
    return {
      ok: false,
      exitCode: 2,
      code: 'NO_TARGET',
      dir: absDir,
      plan,
      message: '未指定有效的受限技能或来源 id（请先运行 --list 查看可授权列表）。',
    };
  }

  const licenseNotices = plan.sources.map((s) => ({
    sourceId: s.sourceId,
    displayName: s.displayName,
    license: s.license,
    repo: s.repo,
    commit: s.commit,
    licenseSummary: s.licenseSummary,
    officialCommand: s.officialCommand,
    officialInstallUrl: s.officialInstallUrl,
    recommendedBots: s.recommendedBots,
    personalUseReminder: s.personalUseReminder,
    skills: s.skills,
  }));

  if (!userAuthorized) {
    const targetSpec = targets.join(',');
    const noticeLines = licenseNotices.map(
      (n) =>
        `- ${n.sourceId}（${n.license}，${n.skills.length} 项：${n.skills.join('、')}）\n` +
        `  许可摘要：${n.licenseSummary}\n` +
        `  官方安装方式：${n.officialCommand || n.officialInstallUrl}`
    );
    return {
      ok: false,
      exitCode: 2,
      code: 'USER_AUTHORIZATION_REQUIRED',
      dir: absDir,
      plan,
      licenseNotices,
      requiredFlag: '--user-authorized',
      message:
        `已拒绝：安装受限/不随包分发 Skill 前必须获得用户明确授权（缺少 --user-authorized），本次未联网也未写入任何文件。\n` +
        `请先向用户完整展示以下许可摘要并征得明确同意：\n${noticeLines.join('\n')}\n` +
        `确认同意后再运行：node scripts/install-skills.mjs --install-restricted ${targetSpec} --user-authorized`,
    };
  }

  if (dryRun) {
    return {
      ok: true,
      exitCode: 0,
      dryRun: true,
      code: 'DRY_RUN_READY',
      method: useOfficialCli ? 'official-cli' : 'pinned-quarantine',
      dir: absDir,
      plan,
      licenseNotices,
      notBundledNotice: NOT_BUNDLED_NOTICE,
      message: `dry-run：已验证用户授权标记与锁表元数据，计划从官方上游安装 ${plan.picked.length} 项到 ${absDir}（未联网、未写入任何文件）。`,
    };
  }

  if (useOfficialCli) {
    const interactiveOnly = plan.sources.filter((s) => !s.officialCommandNonInteractive);
    if (interactiveOnly.length > 0) {
      const hint = interactiveOnly
        .map((s) => `${s.sourceId}：${s.officialCommand || s.officialInstallUrl}`)
        .join('；');
      return {
        ok: false,
        exitCode: 2,
        code: 'OFFICIAL_CLI_INTERACTIVE',
        dir: absDir,
        plan,
        licenseNotices,
        message:
          `以下来源的官方安装命令需要交互确认，脚本不会挂起等待输入：${hint}。` +
          `请让用户在终端手动执行官方命令，或去掉 --use-official-cli 改由脚本按锁定 commit + 隔离扫描安装到本机目录。`,
      };
    }
    const cliResults = [];
    let failed = 0;
    for (const s of plan.sources) {
      const res = await runOfficialCli(s, {
        runner: officialRunner,
        spawnFn: officialSpawnFn,
        platform,
        env,
      });
      const ok = res.code === 0;
      if (!ok) failed += 1;
      cliResults.push({
        sourceId: s.sourceId,
        officialCommand: s.officialCommand,
        ok,
        code: res.code,
        stdout: res.out,
        stderr: res.err,
      });
    }
    return {
      ok: failed === 0,
      exitCode: failed === 0 ? 0 : 1,
      code: failed === 0 ? 'INSTALLED_OFFICIAL_CLI' : 'OFFICIAL_CLI_FAILED',
      method: 'official-cli',
      dir: absDir,
      licenseNotices,
      cliResults,
      recommendedBots: [...new Set(plan.sources.flatMap((s) => s.recommendedBots))],
      personalUseReminders: plan.sources.map((s) => `${s.sourceId}：${s.personalUseReminder}`),
      fullFeatureNotice: AUTHORIZED_SUCCESS_NOTICE,
      message:
        failed === 0
          ? `已按官方安装器完成授权安装。${AUTHORIZED_SUCCESS_NOTICE}`
          : `官方安装器执行存在失败（${failed}/${plan.sources.length}），请核对报错或改用锁定 commit 安装模式。`,
    };
  }

  // 默认路径：按锁定 commit 从官方上游拉取至隔离临时目录 + 静态安全扫描 + 复制到用户本机
  const patterns =
    Array.isArray(blockedPatterns) && blockedPatterns.length > 0
      ? blockedPatterns
      : Array.isArray(lock?.policy?.blockedPatterns)
        ? lock.policy.blockedPatterns
        : DEFAULT_BLOCKED_PATTERNS;

  const groups = new Map();
  for (const entry of plan.picked) {
    const key = `${entry.repo}@${entry.commit}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }

  const installed = [];
  const skipped = [];
  const failedItems = [];

  for (const group of groups.values()) {
    let results;
    if (group.length === 1) {
      const res = await installOne(group[0], {
        dir: absDir,
        force,
        gitRunner,
        blockedPatterns: patterns,
        linkClis,
        homeDir,
      });
      results = new Map([[group[0].skill, res]]);
    } else {
      results = await installGroup(group, {
        dir: absDir,
        force,
        gitRunner,
        blockedPatterns: patterns,
        linkClis,
        homeDir,
      });
    }
    for (const entry of group) {
      const res = results.get(entry.skill);
      if (res.ok && res.skipped) skipped.push({ skill: entry.skill, sourceId: entry.sourceId, reason: res.reason });
      else if (res.ok) installed.push({ skill: entry.skill, sourceId: entry.sourceId, path: res.installed, backup:res.backup, linked: res.linked || [] });
      else failedItems.push({ skill: entry.skill, sourceId: entry.sourceId, kind: res.kind, error: res.error });
    }
  }

  const ok = failedItems.length === 0;
  return {
    ok,
    exitCode: ok ? 0 : 1,
    code: ok ? 'INSTALLED' : 'INSTALL_PARTIAL_FAILURE',
    method: 'pinned-quarantine',
    dir: absDir,
    licenseNotices,
    installed,
    skipped,
    failedItems,
    recommendedBots: [...new Set(plan.sources.flatMap((s) => s.recommendedBots))],
    personalUseReminders: plan.sources.map((s) => `${s.sourceId}：${s.personalUseReminder}`),
    fullFeatureNotice: AUTHORIZED_SUCCESS_NOTICE,
    message: ok
      ? `授权安装完成：新装 ${installed.length} 项、跳过已存在 ${skipped.length} 项（落盘目录：${absDir}）。${AUTHORIZED_SUCCESS_NOTICE}`
      : `授权安装部分失败：成功 ${installed.length + skipped.length} 项、失败 ${failedItems.length} 项。`,
  };
}

function parseArgs(argv) {
  const opts = {
    list: false,
    all: false,
    only: [],
    installRestricted: [],
    userAuthorized: false,
    useOfficialCli: false,
    json: false,
    dir: '',
    dryRun: false,
    force: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--list') opts.list = true;
    else if (a === '--all') opts.all = true;
    else if (a === '--only') {
      const value = argv[++i];
      if (!value || value.startsWith('--')) throw new Error('--only 需要指定技能名');
      if (opts.only.length) throw new Error('--only 仅可指定一次，请用逗号分隔');
      opts.only = value.split(',').map(s => s.trim()).filter(Boolean);
      if (!opts.only.length) throw new Error('--only 需要指定技能名');
    } else if (a === '--install-restricted') {
      const next = argv[++i];
      if (!next || next.startsWith('--')) throw new Error('--install-restricted 需要指定来源 id 或技能名（逗号分隔）');
      opts.installRestricted = String(next).split(',').map((s) => s.trim()).filter(Boolean);
      if (!opts.installRestricted.length) throw new Error('--install-restricted 需要指定来源 id 或技能名');
    } else if (a === '--user-authorized') opts.userAuthorized = true;
    else if (a === '--use-official-cli') opts.useOfficialCli = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--dir') {
      const next = argv[++i];
      if (!next?.trim() || next.startsWith('--')) throw new Error('--dir 缺少目标目录');
      opts.dir = next;
    }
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
    '  node scripts/install-skills.mjs --list [--json]                                       看 A 类 / 受限可授权 / 排除清单',
    '  node scripts/install-skills.mjs --all [--dry-run]                                     安装自研技能及全部 A 类白名单项（绝不装受限项）',
    '  node scripts/install-skills.mjs --only a,b,c [--dry-run]                              只装指定自研技能或 A 类白名单项（拒绝受限项）',
    '  node scripts/install-skills.mjs --install-restricted <名或来源> --user-authorized     用户明确授权后从官方源装受限项到本机',
    '',
    '选项：',
    '  --user-authorized  显式声明用户已阅读许可并明确授权从官方源安装到本机（受限通道必填）',
    '  --use-official-cli 改由锁表登记的官方非交互安装器执行（仅支持非交互命令的来源）',
    '  --dir <目录>       技能安装目录（默认 ~/.agents/skills）',
    '  --dry-run          只看计划与许可摘要，不联网不落盘',
    '  --json             输出结构化 JSON（适用于 --list / --install-restricted）',
    '  --force            目标已存在时覆盖',
  ].join('\n');
}

function printRestrictedResult(result) {
  if (!result.ok) {
    console.error(result.message);
    return;
  }
  console.log('=== 受限 Skill 显式授权安装（仅安装到用户本机，不随包分发）===');
  for (const n of result.licenseNotices || []) {
    console.log(`- 来源：${n.sourceId}（${n.displayName}，许可 ${n.license}，锁定 ${n.commit.slice(0, 7)}）`);
    console.log(`  许可摘要：${n.licenseSummary}`);
    if (n.officialCommand) console.log(`  官方命令参考：${n.officialCommand}`);
    if (n.recommendedBots.length > 0) console.log(`  主用 Bot：${n.recommendedBots.join('、')}`);
  }
  if (result.dryRun) {
    console.log(`计划安装 ${result.plan.picked.length} 项到：${result.dir}`);
    for (const e of result.plan.picked) console.log(`  · ${e.skill} ← ${e.repo}@${e.commit.slice(0, 7)}（${e.license}）`);
    console.log(result.message);
    return;
  }
  if (result.method === 'official-cli') {
    for (const c of result.cliResults || []) {
      console.log(`${c.ok ? '已执行' : '失败'} [${c.sourceId}]：${c.officialCommand}`);
    }
  } else {
    for (const item of result.installed || []) console.log(`已安装 ${item.skill} → ${item.path}${item.backup?"，原件备份 "+item.backup:""}`);
    for (const item of result.skipped || []) console.log(`跳过 ${item.skill}：${item.reason}`);
    for (const item of result.failedItems || []) console.log(`安装失败 ${item.skill}：${item.error}`);
  }
  if (Array.isArray(result.recommendedBots) && result.recommendedBots.length > 0) {
    console.log(`对应主用 Bot：${result.recommendedBots.join('、')}（~/.agents/skills 下的本机技能已全局自动发现）`);
  }
  console.log(result.fullFeatureNotice || AUTHORIZED_SUCCESS_NOTICE);
  console.log('合规提醒（仅限本机个人使用，切勿再分发/打包）：');
  for (const r of result.personalUseReminders || []) console.log(`  - ${r}`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(usage());
    return 0;
  }
  const lock = loadLock();
  const catalog = buildCatalog(lock);

  const blocked=Object.fromEntries(Object.entries(lock.routerBlocked||{}).map(([n,row])=>[n,row[0]]));
  const denied=[...opts.only,...opts.installRestricted].filter(n=>Object.hasOwn(blocked,n));
  if(denied.length){
    const message=denied.map(n=>n+' '+blocked[n]).join('、');
    console.log(opts.json?JSON.stringify({ok:false,message}):message);
    return 2;
  }
  if (opts.list) {
    if (opts.json) {
      console.log(
        JSON.stringify(
          {
            blocked, bundled: ['zh-draft-polish','skill-orchestrator','yt-dlp-watch','visual-inspiration'],
            autoInstallable: catalog.filter((e) => e.installable),
            restrictedAuthorizable: buildRestrictedSummary(lock),
            excludedManual: catalog.filter((e) => !e.installable && !e.userAuthorized),
            notBundledNotice: NOT_BUNDLED_NOTICE,
          },
          null,
          2
        )
      );
    } else {
      console.log('随包自研：skill-orchestrator 与 visual-inspiration（随底座登记，原地核验不覆盖个人目录）、zh-draft-polish 与 yt-dlp-watch（离线校验、复制与多 CLI 软链，不计入第三方清单）');
      console.log(formatList(catalog));
      for(const [n,reason] of Object.entries(blocked))console.log(n+' '+reason);
    }
    return 0;
  }

  if (opts.installRestricted.length > 0) {
    if (opts.all || opts.only.length > 0) {
      throw new Error('--install-restricted 不能与 --all 或 --only 同时使用');
    }
    const homeDir = getHomeDir();
    const dir = path.resolve(opts.dir || path.join(homeDir, '.agents', 'skills'));
    const result = await executeRestrictedInstall({
      lock,
      targets: opts.installRestricted,
      userAuthorized: opts.userAuthorized,
      homeDir,
      dir,
      dryRun: opts.dryRun,
      force: opts.force,
      useOfficialCli: opts.useOfficialCli,
      linkClis: !opts.dir,
    });
    if (opts.json) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      printRestrictedResult(result);
    }
    return result.exitCode;
  }

  if (opts.all && opts.only.length) throw new Error('--all 与 --only 不能同时指定');
  if(opts.all||opts.only.includes('skill-orchestrator')){
    const {routerStatus}=await import('./lib/bundled-router.mjs');
    const report=routerStatus(REPO_ROOT,getHomeDir());
    opts.only=opts.only.filter(n=>n!=='skill-orchestrator');
    if(!opts.all&&!opts.only.length){
      console.log(opts.json?JSON.stringify(report):'随包编排程序完整，已有安装与删停选择保留，未挂载。');
      return 0;
    }
  }
  if(opts.all||opts.only.includes('visual-inspiration')){
    const {visualStatus}=await import('./lib/bundled-visual.mjs');
    const report=visualStatus(REPO_ROOT,getHomeDir());
    opts.only=opts.only.filter(n=>n!=='visual-inspiration');
    if(!opts.all&&!opts.only.length){
      console.log(opts.json?JSON.stringify(report):'随包视觉灵感六库完整，已有个人同名目录保留，随包按需定位加载。');
      return 0;
    }
  }
  const BUNDLED_LINKABLE = ['zh-draft-polish', 'yt-dlp-watch'];
  const bundledZh = opts.only.length ? opts.only.includes('zh-draft-polish') : opts.all;
  const bundledYt = opts.only.length ? opts.only.includes('yt-dlp-watch') : opts.all;
  const bundled = bundledZh || bundledYt;
  const only = opts.only.filter(name => !BUNDLED_LINKABLE.includes(name));
  const plan = (bundledZh || bundledYt) && opts.only.length && !only.length
    ? { picked: [], missing: [], rejected: [] }
    : planInstall(catalog, { only, all: opts.all });
  const homeDir = getHomeDir();
  const dir = path.resolve(opts.dir || path.join(homeDir, '.agents', 'skills'));

  if (opts.only.length && (bundled || plan.picked.length) && (plan.missing.length || plan.rejected.length)) {
    const invalid = [...plan.missing, ...plan.rejected.map(e => e.skill)];
    console.log(opts.json ? JSON.stringify({ok:false, invalid, installed:[]})
      : '整单未安装，含未知或不可自动安装项：' + invalid.join('、'));
    return 2;
  }

  if (bundled) {
    const reports = [];
    if (bundledZh) {
      const { polishLinks } = await import('./lib/bundled-polish.mjs');
      reports.push(['zh-draft-polish', polishLinks({ root: REPO_ROOT, home: homeDir, env: process.env, dir: opts.dir, apply: !opts.dryRun })]);
    }
    if (bundledYt) {
      const { ytdlpLinks } = await import('./lib/bundled-ytdlp.mjs');
      reports.push(['yt-dlp-watch', ytdlpLinks({ root: REPO_ROOT, home: homeDir, env: process.env, dir: opts.dir, apply: !opts.dryRun })]);
    }
    const report = reports.length === 1 ? reports[0][1] : Object.assign({ ok: reports.every(r => r[1].ok), conflict: reports.some(r => r[1].conflict), entries: reports.flatMap(r => r[1].entries), errors: reports.flatMap(r => r[1].errors) }, Object.fromEntries(reports.map(([n, r]) => [n, r])));
    if (opts.json && !plan.picked.length && !plan.missing.length && !plan.rejected.length) {
      console.log(JSON.stringify(report));
    } else {
      for (const [name, r] of reports) {
        console.log('随包自研 ' + name + '：' + (opts.dryRun ? '只读预演' : '本地校验与链接'));
        for (const error of r.errors) console.log(error.message, error.file);
        for (const {file,status} of r.entries)
          console.log(({ok:'已就绪',missing:'待补装',unverified:'声明过长，请人工核对','root-error':'根目录异常',conflict:'同名冲突，保留原件，请人工核对'})[status], file);
      }
    }
    if (report.conflict || report.errors.length || (!opts.dryRun && !report.ok)) return 1;
    if (!plan.picked.length && !plan.missing.length && !plan.rejected.length) return 0;
  }

  if (plan.missing.length > 0) console.log(`锁表里没有这些 Skill，已忽略：${plan.missing.join('、')}`);
  if (plan.rejected.length > 0) {
    console.log('以下条目被排除（不可自动安装）：');
    for (const e of plan.rejected) console.log(`  - ${e.skill}（${e.license}）：${e.reasons.join('；')}`);
    const authHints = plan.rejected.filter((e) => e.userAuthorized);
    if (authHints.length > 0 && opts.only.length > 0) {
      console.log(
        `提示：其中受限可选 Skill 如经用户阅读许可并明确授权从官方源安装到本机，请改用：node scripts/install-skills.mjs --install-restricted ${authHints.map((e) => e.skill).join(',')} --user-authorized`
      );
    }
  }
  console.log(`计划安装 ${plan.picked.length} 个到：${dir}`);
  for (const e of plan.picked) console.log(`  · ${e.skill} ← ${e.repo}@${e.commit.slice(0, 7)}（${e.license}）`);

  if (plan.picked.length === 0) {
    console.log('没有可安装项。');
    return opts.only.length ? 2 : 0;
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
      const res = await installOne(group[0], { dir, force: opts.force, blockedPatterns, linkClis, homeDir });
      results = new Map([[group[0].skill, res]]);
    } else {
      results = await installGroup(group, { dir, force: opts.force, blockedPatterns, linkClis, homeDir });
    }
    for (const entry of group) {
      const res = results.get(entry.skill);
      if (res.ok && res.skipped) console.log(`跳过 ${entry.skill}：${res.reason}`);
      else if (res.ok) console.log(`已安装 ${entry.skill} → ${res.installed}${res.backup?"，原件备份 "+res.backup:""}`);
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
