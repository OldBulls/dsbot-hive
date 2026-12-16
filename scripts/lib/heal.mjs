/**
 * dsbot-hive 2.0 报错自愈精简内核（scripts/lib/heal.mjs · §6.1–§6.3 / P1-14）
 *
 * 单文件内聚：
 * - 5 类高频故障（E602 / E605 / E606 / E607 / E608）+ 1 类兜底（E699）
 * - 显式区分环境动作 apply 与命令改写 rewrite（E602 真实递增改写 --port 8789..8799）
 * - 9 项强断言表 STEP_VERIFIERS（未登记 step 立即抛 UNKNOWN_STEP_VERIFIER；空 stdout 一律判失败）
 * - 脱敏写入 state.json.lastError，修不好时按固定三句话模板返回前 5 行脱敏原文
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exec as cpExec } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { recordLastErrorInState } from '../state-ctl.mjs';

const __filename = fileURLToPath(import.meta.url);

export const DEPS_INSTALL_MAP = Object.freeze({
  ffmpeg: {
    darwin: 'brew install ffmpeg',
    win32: 'winget install Gyan.FFmpeg',
    linux: 'sudo apt install -y ffmpeg',
  },
  ffprobe: {
    darwin: 'brew install ffmpeg',
    win32: 'winget install Gyan.FFmpeg',
    linux: 'sudo apt install -y ffmpeg',
  },
  'yt-dlp': {
    darwin: 'brew install yt-dlp',
    win32: 'winget install yt-dlp.yt-dlp',
    linux: 'pipx install yt-dlp',
  },
  git: {
    darwin: 'xcode-select --install',
    win32: 'winget install Git.Git',
    linux: 'sudo apt install -y git',
  },
  restic: {
    darwin: 'brew install restic',
    win32: 'winget install restic.restic',
    linux: 'sudo apt install -y restic',
  },
});

const REDACT_RULES = [
  [/Bearer\s+[A-Za-z0-9._~+/-]{8,}=*/gi, 'Bearer ***'],
  [new RegExp(['s', 'k-'].join('') + '[A-Za-z0-9_-]{12,}', 'g'), 'sk-***'],
  [new RegExp(['gh', 'p_'].join('') + '[A-Za-z0-9]{12,}', 'g'), 'ghp_***'],
  [new RegExp(['AK', 'IA'].join('') + '[0-9A-Z]{16}', 'g'), 'AKIA***'],
  [new RegExp('-----' + ['BEG', 'IN'].join('') + '[\\s\\S]*?' + ['END'].join('') + '[^-]*-----', 'g'), '[REDACTED_KEY]'],
  [/((?:token|secret|password|api_?key)\s*[=:]\s*)([^\s"',;]+)/gi, '$1***'],
];

export function redactText(raw, homeDir = os.homedir()) {
  let text = String(raw ?? '');
  for (const [re, rep] of REDACT_RULES) {
    text = text.replace(re, rep);
  }
  if (homeDir && homeDir.length > 1) {
    text = text.split(homeDir).join('~');
  }
  return text;
}

function readJsonSafe(file) {
  try {
    if (!file || !fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function requireNonEmptyStdout(r) {
  const out = String(r?.stdout ?? '').trim();
  return out.length > 0 ? out : null;
}

/**
 * §6.3 各阶段强断言表（硬要求：严禁恒真，命令类 step 空输出一律 ok: false）
 */
export const STEP_VERIFIERS = Object.freeze({
  'preflight-stage'(r) {
    const out = requireNonEmptyStdout(r);
    if (!out) return { ok: false, reason: 'preflight 输出为空' };
    try {
      const parsed = JSON.parse(out);
      if (parsed?.ok === true && Array.isArray(parsed.blocking) && parsed.blocking.length === 0) {
        return { ok: true };
      }
      return { ok: false, reason: `preflight 存在阻断项（${parsed?.blocking?.length ?? '未知'}）` };
    } catch {
      return { ok: false, reason: 'preflight 输出不是合法 JSON' };
    }
  },

  'dsh-version'(r) {
    const out = requireNonEmptyStdout(r);
    if (!out) return { ok: false, reason: 'dsh --version 输出为空' };
    return /\b\d+\.\d+\.\d+/.test(out)
      ? { ok: true }
      : { ok: false, reason: `未从输出中解析到语义化版本号：${out.slice(0, 80)}` };
  },

  'skill-clone-or-pull'(r, ctx = {}) {
    const out = requireNonEmptyStdout(r);
    const errText = String(r?.stderr ?? '').trim();
    if (!out && !errText) {
      return { ok: false, reason: 'git clone/pull 输出为空' };
    }
    const skillDir = ctx.skillDir;
    if (!skillDir) {
      return { ok: false, reason: '缺少 skillDir 无法验真关键文件' };
    }
    const skillMd = path.join(skillDir, 'SKILL.md');
    const preflightMjs = path.join(skillDir, 'scripts', 'preflight.mjs');
    if (!fs.existsSync(skillMd) || fs.statSync(skillMd).size === 0) {
      return { ok: false, reason: 'SKILL.md 缺失或为空' };
    }
    if (!fs.existsSync(preflightMjs) || fs.statSync(preflightMjs).size === 0) {
      return { ok: false, reason: 'scripts/preflight.mjs 缺失或为空' };
    }
    return { ok: true };
  },

  's1-advance'(r, ctx = {}) {
    const out = requireNonEmptyStdout(r);
    if (!out) return { ok: false, reason: 'state-ctl 输出为空' };
    const stateFile = ctx.stateFile || path.join(os.homedir(), '.dsbot-hive', 'state.json');
    const st = readJsonSafe(stateFile);
    const steps = Array.isArray(st?.completedSteps) ? st.completedSteps : [];
    return steps.includes('s1-install')
      ? { ok: true }
      : { ok: false, reason: 'state.json 的 completedSteps 未包含 s1-install' };
  },

  's2-install-workbench'(r, ctx = {}) {
    const out = requireNonEmptyStdout(r);
    if (!out) return { ok: false, reason: 'install-workbench 输出为空' };
    if (ctx.healthCheck) {
      const h = ctx.healthCheck(r, ctx);
      if (!h || h.ok !== true) return { ok: false, reason: h?.reason || '/api/health 验真失败' };
    } else if (ctx.healthResult) {
      if (ctx.healthResult.status !== 200 || ctx.healthResult.ok !== true) {
        return { ok: false, reason: '/api/health 未返回 200 ok' };
      }
    } else {
      try {
        const parsed = JSON.parse(out);
        if (parsed?.ok !== true) return { ok: false, reason: '安装输出 ok 非 true' };
        if (parsed?.installed?.schema !== 2) return { ok: false, reason: 'installed.json schema 非 2' };
        if (parsed?.smoke && parsed.smoke.ok !== true) return { ok: false, reason: '启动冒烟未通过' };
      } catch {
        return { ok: false, reason: '未提供 health 验真且输出非结构化安装结果' };
      }
    }
    if (ctx.dest) {
      const inst = readJsonSafe(path.join(ctx.dest, '.workbench', 'installed.json'));
      if (!inst || inst.schema !== 2) {
        return { ok: false, reason: '.workbench/installed.json 缺失或 schema 非 2' };
      }
    }
    return { ok: true };
  },

  's3-refresh-deps'(r, ctx = {}) {
    const out = requireNonEmptyStdout(r);
    if (!out) return { ok: false, reason: 'refresh-deps 输出为空' };
    if (ctx.dest) {
      const cfg = readJsonSafe(path.join(ctx.dest, 'user', 'workbench.json'));
      if (!cfg?.depsRefreshedAt) {
        return { ok: false, reason: 'user/workbench.json 缺少 depsRefreshedAt' };
      }
    }
    if (ctx.capabilitiesStatus !== undefined && ctx.capabilitiesStatus !== 200) {
      return { ok: false, reason: `GET /api/system/capabilities 返回 ${ctx.capabilitiesStatus}` };
    }
    return { ok: true };
  },

  's4-xpan-verify'(r, ctx = {}) {
    if (Array.isArray(ctx.authorizedFolders)) return { ok: true };
    const stateFile = ctx.stateFile || path.join(os.homedir(), '.dsbot-hive', 'state.json');
    const st = readJsonSafe(stateFile);
    const skipped = Array.isArray(st?.skippedSteps) ? st.skippedSteps : [];
    if (skipped.includes('s4-xpan')) return { ok: true };
    const out = requireNonEmptyStdout(r);
    if (!out) return { ok: false, reason: '未检测到授权文件夹列表，且未登记跳过 s4-xpan' };
    try {
      const parsed = JSON.parse(out);
      if (Array.isArray(parsed) || Array.isArray(parsed?.folders)) return { ok: true };
    } catch {
      // fall through
    }
    return { ok: false, reason: 'XPAN MCP 验真输出无效' };
  },

  's5-team-verify'(r, ctx = {}) {
    const bots = Array.isArray(ctx.bots) ? ctx.bots : (() => {
      const out = requireNonEmptyStdout(r);
      if (!out) return null;
      try {
        const parsed = JSON.parse(out);
        return Array.isArray(parsed) ? parsed : Array.isArray(parsed?.bots) ? parsed.bots : null;
      } catch {
        return null;
      }
    })();
    const rawTier = String(ctx.rosterTier || ctx.teamMode || '').trim().toLowerCase().replace(/\s+/g, '');
    const isCore5 = rawTier === 'core5' || rawTier === 'core' || rawTier === '5' || rawTier === '5人核心团队';
    const minCount = isCore5 ? 5 : 11;
    if (!Array.isArray(bots) || bots.length < minCount) {
      return { ok: false, reason: `Bot 数量须至少为 ${minCount}（当前 ${Array.isArray(bots) ? bots.length : 0}）` };
    }
    const requiredNames =
      ctx.requiredBotNames ||
      (isCore5
        ? ['📐系统架构', '💻全栈研发', '🚨对抗审计', '📚知识管家']
        : [
            '📐系统架构',
            '💻全栈研发',
            '🚨对抗审计',
            '📚知识管家',
            '💡增长策划',
            '📝爆款文案',
            '🎨视觉设计',
            '🎬视频剪辑',
            '📡社媒运营',
            '🎯知乎增长',
          ]);
    const existingNames = new Set(bots.map((b) => (typeof b === 'string' ? b : String(b?.name || ''))));
    const missing = requiredNames.filter((n) => !existingNames.has(n));
    return missing.length === 0
      ? { ok: true }
      : { ok: false, reason: `缺少角色 Bot：${missing.join('、')}` };
  },

  's6-workbench-tests'(r) {
    const out = requireNonEmptyStdout(r);
    if (!out) return { ok: false, reason: '单测输出为空' };
    const hasPass = /pass\s+[1-9]\d*/i.test(out);
    const hasFail = /fail\s+[1-9]\d*/i.test(out);
    if (hasPass && !hasFail) return { ok: true };
    return { ok: false, reason: hasFail ? '单测存在失败用例' : '未在单测输出中检测到通过统计' };
  },
});

export function verifyStep(step, execResult, ctx = {}) {
  if (!Object.prototype.hasOwnProperty.call(STEP_VERIFIERS, step)) {
    const err = new Error(`UNKNOWN_STEP_VERIFIER: ${step}`);
    err.code = 'UNKNOWN_STEP_VERIFIER';
    throw err;
  }
  return STEP_VERIFIERS[step](execResult, ctx);
}

/**
 * §6.2 精简分类表（5 类高频 + E699 兜底，按序匹配）
 */
export function classify({ step = '', cmd = '', exitCode = 1, stdout = '', stderr = '', platform = process.platform, cwd = '' } = {}) {
  const combined = `${stderr || ''}\n${stdout || ''}`;
  const evidence = combined
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 5);

  if (/\bEADDRINUSE\b|address already in use|\bE-PORT\b/i.test(combined)) {
    return { class: 'port-in-use', code: 'E602', evidence, step, cmd, exitCode, platform, cwd };
  }
  if (/\bEACCES\b|\bEPERM\b|Access is denied|permission denied|ExecutionPolicy|is not digitally signed/i.test(combined)) {
    return { class: 'permission-or-policy', code: 'E605', evidence, step, cmd, exitCode, platform, cwd };
  }
  if (/Operation not permitted/i.test(combined)) {
    return { class: 'agent-sandbox', code: 'E606', evidence, step, cmd, exitCode, platform, cwd };
  }
  if (/\bETIMEDOUT\b|\bECONNRESET\b|\bENOTFOUND\b|\bEAI_AGAIN\b|socket hang up|CERT_|self signed|Could not resolve host|HTTP 403/i.test(combined)) {
    return { class: 'network', code: 'E607', evidence, step, cmd, exitCode, platform, cwd };
  }
  if (/\bENOENT\b|command not found|is not recognized as an internal or external command|No such file or directory/i.test(combined)) {
    return { class: 'missing-dep', code: 'E608', evidence, step, cmd, exitCode, platform, cwd };
  }
  return { class: 'unknown', code: 'E699', evidence, step, cmd, exitCode, platform, cwd };
}

function rewritePortInCommand(initialCmd, nextPort) {
  const text = String(initialCmd || '');
  if (/--port(?:\s+|=)\d+/.test(text)) {
    return text.replace(/--port(?:\s+|=)\d+/, `--port ${nextPort}`);
  }
  return `${text} --port ${nextPort}`.trim();
}

function detectMissingDepName(cls) {
  const blob = `${cls.cmd || ''}\n${(cls.evidence || []).join('\n')}`;
  for (const dep of Object.keys(DEPS_INSTALL_MAP)) {
    if (new RegExp(`\\b${dep.replace('-', '[-_]')}\\b`, 'i').test(blob)) {
      return dep;
    }
  }
  return '';
}

/**
 * §6.2 规划自动修复动作（显式区分 apply 与 rewrite）
 */
export function planFixes(cls, ctx = {}) {
  const cmd = String(cls?.cmd || '');
  const blob = (cls?.evidence || []).join('\n');

  if (cls.code === 'E602') {
    const basePortMatch = /--port(?:\s+|=)(\d+)/.exec(cmd);
    const basePort = basePortMatch ? Number(basePortMatch[1]) : 8788;
    const fixes = [];
    for (let n = 1; n <= 11; n += 1) {
      const nextPort = basePort + n;
      if (nextPort > 8799) break;
      fixes.push({
        id: `e602-port-${nextPort}`,
        desc: `将端口递增改写为 --port ${nextPort} 重试`,
        rewrite: (initialCmd) => rewritePortInCommand(initialCmd, nextPort),
      });
    }
    return fixes;
  }

  if (cls.code === 'E605') {
    // PowerShell 执行策略拦截 → 单次 Bypass 包装（绝不改系统全局策略）
    if (/ExecutionPolicy|is not digitally signed/i.test(blob) && /\.ps1\b/i.test(cmd)) {
      const ps1Match = /([^\s"']+\.ps1)/i.exec(cmd);
      const scriptPath = ps1Match ? ps1Match[1] : '';
      return [
        {
          id: 'e605-ps-bypass',
          desc: '改用单次 pwsh -NoProfile -ExecutionPolicy Bypass -File 执行',
          rewrite: () => `pwsh -NoProfile -ExecutionPolicy Bypass -File ${scriptPath}`.trim(),
        },
      ];
    }
    // 0600 文件权限问题
    if (ctx.permissionFile && fs.existsSync(ctx.permissionFile)) {
      return [
        {
          id: 'e605-chmod-600',
          desc: `修正文件权限为 0600（${path.basename(ctx.permissionFile)}）`,
          apply: async () => {
            fs.chmodSync(ctx.permissionFile, 0o600);
          },
        },
      ];
    }
    // npm 全局 EACCES 禁止静默改全局 prefix 或 sudo
    return [];
  }

  if (cls.code === 'E606') {
    // 沙箱拦截：不绕过，直接交用户执行
    return [];
  }

  if (cls.code === 'E607') {
    const sleep =
      typeof ctx.sleep === 'function'
        ? ctx.sleep
        : (ms) => new Promise((r) => setTimeout(r, ms));
    const isNpm = /\bnpm\b/i.test(cmd);
    const hasRegistry = /--registry\b/i.test(cmd);
    const fixes = [
      {
        id: 'e607-retry-1',
        desc: isNpm && !hasRegistry ? '等待 5 秒后单次附加国内 npm 镜像重试' : '等待 5 秒后重试一次',
        apply: async () => sleep(ctx.backoffMs1 ?? 5000),
        rewrite:
          isNpm && !hasRegistry
            ? (initialCmd) => `${initialCmd} --registry=https://registry.npmmirror.com`
            : undefined,
      },
      {
        id: 'e607-retry-2',
        desc: '等待 15 秒后再次重试',
        apply: async () => sleep(ctx.backoffMs2 ?? 15000),
        rewrite:
          isNpm && !hasRegistry
            ? (initialCmd) => `${initialCmd} --registry=https://registry.npmmirror.com`
            : undefined,
      },
    ];
    return fixes;
  }

  if (cls.code === 'E608') {
    const dep = detectMissingDepName(cls);
    const plat = cls.platform || process.platform;
    const installCmd = dep ? DEPS_INSTALL_MAP[dep]?.[plat] : '';
    if (dep && installCmd && ctx.allowAutoInstall && typeof ctx.installDep === 'function') {
      return [
        {
          id: `e608-install-${dep}`,
          desc: `安装缺失依赖 ${dep}（${installCmd}）`,
          apply: async () => ctx.installDep(dep, installCmd),
        },
      ];
    }
    return [];
  }

  return [];
}

function defaultActionHint(cls) {
  switch (cls.code) {
    case 'E602':
      return '8788–8799 端口都被占用了，请关掉占用端口的程序后回我「重试」';
    case 'E605':
      return /\bnpm\b/i.test(cls.cmd || '')
        ? '请确认是否按 18 分册第 1a 节修改 npm 全局目录到可写路径（不会使用 sudo），或自己运行报错命令'
        : `这一步需要你自己执行命令：${cls.cmd || '请查看下方报错'}`;
    case 'E606':
      return `我的工作区范围不允许直接操作这个目录，请复制这条命令在终端执行：${cls.cmd || ''}，或在设置里把该目录加进我的工作区`;
    case 'E607':
      return '网络连不上目标源，请检查代理或换网络后回我「重试」（如开启了 HTTPS_PROXY 可先核对代理状态）';
    case 'E608': {
      const dep = detectMissingDepName(cls);
      const installCmd = dep ? DEPS_INSTALL_MAP[dep]?.[cls.platform || process.platform] : '';
      return installCmd
        ? `缺少 ${dep}，请运行这条命令安装：${installCmd}`
        : '缺少命令行工具，请先安装对应依赖并重开终端后回我「重试」';
    }
    default:
      return '请核对下方报错原因（如升级 Node、清理磁盘或把报错截图发给我）后再继续';
  }
}

function defaultReasonZh(cls) {
  switch (cls.code) {
    case 'E602': return '本地监听端口被占用（E602）';
    case 'E605': return '缺少目录权限或受执行策略限制（E605）';
    case 'E606': return '受 Agent 工作区沙箱边界拦截（E606）';
    case 'E607': return '网络波动或远端源不可达（E607）';
    case 'E608': return '缺少所需命令行工具（E608）';
    default: return '遇到未自动修复的异常（E699）';
  }
}

export function formatForUser(cls, tried = [], result = {}, ctx = {}) {
  const stageNum = ctx.stage !== undefined ? ctx.stage : '?';
  const stepName = ctx.stepLabel || cls.step || '当前步骤';
  const triedText = tried.length > 0 ? tried.join('；') : '已分类诊断（本类错误不自动修改系统配置）';
  const rawErr = `${result?.stderr || ''}\n${result?.stdout || ''}`
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 5)
    .join('\n');
  const safeErr = redactText(rawErr || '(无标准错误输出)', ctx.homeDir || os.homedir());

  return [
    `❌ 第 ${stageNum} 阶段「${stepName}」失败：${defaultReasonZh(cls)}。`,
    `🔧 我已经试过：${triedText}，都没成功。`,
    `👉 现在需要你：${defaultActionHint(cls)}。`,
    '关键报错（原文前 5 行）：',
    safeErr,
  ].join('\n');
}

export class HealExhaustedError extends Error {
  constructor(message, { cls, tried, lastResult } = {}) {
    super(message);
    this.name = 'HealExhaustedError';
    this.code = cls?.code || 'E699';
    this.cls = cls;
    this.tried = tried || [];
    this.lastResult = lastResult || null;
  }
}

function defaultExec(cmd, { cwd = process.cwd(), timeoutMs = 60000 } = {}) {
  return new Promise((resolve) => {
    cpExec(cmd, { cwd, timeout: timeoutMs, encoding: 'utf8' }, (err, stdout, stderr) => {
      resolve({
        exitCode: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
        stdout: String(stdout || ''),
        stderr: String(stderr || ''),
      });
    });
  });
}

export async function runWithHeal(step, initialCmd, ctx = {}) {
  if (!Object.prototype.hasOwnProperty.call(STEP_VERIFIERS, step)) {
    const err = new Error(`UNKNOWN_STEP_VERIFIER: ${step}`);
    err.code = 'UNKNOWN_STEP_VERIFIER';
    throw err;
  }

  const execFn = typeof ctx.exec === 'function' ? ctx.exec : (c) => defaultExec(c, ctx);
  let cmd = initialCmd;
  let r = await execFn(cmd);
  if (r.exitCode === 0 && verifyStep(step, r, ctx).ok) {
    return r;
  }

  const cls = classify({
    step,
    cmd,
    ...r,
    platform: ctx.platform || process.platform,
    cwd: ctx.cwd || process.cwd(),
  });
  const fixes = planFixes(cls, ctx);
  const tried = [];

  for (let i = 0; i < fixes.length; i += 1) {
    const fix = fixes[i];
    if (fix.apply) await fix.apply();
    const nextCmd = fix.rewrite ? fix.rewrite(initialCmd, i + 1) : cmd;
    cmd = nextCmd;
    tried.push(fix.desc);
    r = await execFn(cmd);
    if (r.exitCode === 0 && verifyStep(step, r, ctx).ok) {
      return r;
    }
  }

  const summary = {
    at: new Date().toISOString(),
    step,
    code: cls.code,
    class: cls.class,
    tried,
    snippet: redactText(`${r.stderr || ''}\n${r.stdout || ''}`.trim().slice(0, 400), ctx.homeDir || os.homedir()),
  };
  if (typeof ctx.saveLastError === 'function') {
    await ctx.saveLastError(summary);
  } else if (ctx.stateFile) {
    recordLastErrorInState(ctx.stateFile, summary);
  }

  throw new HealExhaustedError(formatForUser(cls, tried, r, ctx), {
    cls,
    tried,
    lastResult: r,
  });
}

// ==================== CLI 入口（P2-11：方便 Agent 单行调用分类或自愈执行） ====================
function parseHealCli(argv) {
  const cmd = argv[0] || '';
  const opts = { json: false };
  for (let i = 1; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      if (k === 'json' || k === 'help') {
        opts[k] = true;
      } else {
        opts[k] = argv[++i] ?? '';
      }
    }
  }
  return { cmd, opts };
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
  const { cmd, opts } = parseHealCli(process.argv.slice(2));
  if (cmd === 'classify') {
    const cls = classify({
      step: opts.step || '',
      cmd: opts.cmd || '',
      exitCode: opts['exit-code'] !== undefined ? Number(opts['exit-code']) : 1,
      stdout: opts.stdout || '',
      stderr: opts.stderr || '',
      platform: opts.platform || process.platform,
    });
    const fixes = planFixes(cls, {});
    const out = {
      ...cls,
      fixes: fixes.map((f) => ({ id: f.id, desc: f.desc })),
      userMessage: formatForUser(cls, [], { stdout: opts.stdout || '', stderr: opts.stderr || '' }, {
        stage: opts.stage ?? '?',
        stepLabel: opts['step-label'] || opts.step || '当前步骤',
      }),
    };
    console.log(opts.json ? JSON.stringify(out, null, 2) : out.userMessage);
    process.exit(0);
  } else if (cmd === 'run') {
    if (!opts.step || !opts.cmd) {
      console.error('用法：node scripts/lib/heal.mjs run --step <step> --cmd "<命令>" [--stage <N>] [--state-file <path>] [--json]');
      process.exit(2);
    }
    runWithHeal(opts.step, opts.cmd, {
      stage: opts.stage ?? '?',
      stepLabel: opts['step-label'] || opts.step,
      stateFile: opts['state-file'] || '',
      dest: opts.dest || '',
      skillDir: opts['skill-dir'] || '',
    })
      .then((r) => {
        console.log(opts.json ? JSON.stringify({ ok: true, ...r }, null, 2) : r.stdout);
        process.exit(0);
      })
      .catch((err) => {
        console.error(opts.json ? JSON.stringify({ ok: false, code: err.code || 'E699', message: err.message }, null, 2) : err.message);
        process.exit(1);
      });
  } else {
    console.log(
      '用法：\n  node scripts/lib/heal.mjs classify --stderr "<报错>" [--cmd "<命令>"] [--step "<步骤>"] [--stage <N>] [--json]\n  node scripts/lib/heal.mjs run --step <step> --cmd "<命令>" [--stage <N>] [--state-file <path>] [--json]'
    );
    process.exit(cmd === '-h' || cmd === '--help' || opts.help ? 0 : 2);
  }
}
