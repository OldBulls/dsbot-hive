#!/usr/bin/env node
/**
 * dsbot-hive: 零依赖跨平台生图能力探测脚本（Node >= 22.19）
 *
 * 能力分级规则（Tier L0 - L3）：
 * - L0（无生图能力）：未检测到任何生图 API 环境变量、订阅内置 CLI、本地生图服务或本地图像模型。
 * - L1（入门级）：仅检测到本地轻量/小参数图像模型、仅有 ComfyUI/WebUI 安装痕迹但服务未启动，
 *   或仅配置基础免费额度型 Token（如 HUGGINGFACE_TOKEN）。
 * - L2（主力级）：检测到至少一个主流生图 API Key（GEMINI/GOOGLE/OPENAI/DASHSCOPE/ARK/
 *   REPLICATE/STABILITY/FAL/AZURE_OPENAI），或检测到订阅内置 CLI（agy 内置 image-generator / 已登录且开启图像特性的 Codex），
 *   或本地生图服务端口（ComfyUI :8188 / A1111-Forge :7860）处于 open 状态。
 * - L3（旗舰高阶）：满足以下任一条件即升为 L3：
 *   0) 有订阅内置 image-generator（如 agy）：可通过「高质量 prompt + 分步生成 + 换角度重抽」达到封面级高档，质量档不按来源一刀切；
 *   1) 本地 Ollama 明确检测到高质量/大参数图像模型（如 flux / sd3.5 / sdxl / qwen-image / hunyuan）；
 *   2) 环境变量显式声明 Pro 级高质量生图模型（IMAGE_GEN_MODEL / GEMINI_IMAGE_MODEL / OPENAI_IMAGE_MODEL
 *      命中 pro / imagen-3 / imagen-4 / gpt-image-1 / flux-pro / wanx2 等关键词）；
 *   3) 本地生图服务已运行（:8188 或 :7860 open）且同时具备主流云端 API 或订阅内置 CLI 双轨能力。
 *
 * 安全红线：
 * - 脚本自身不写文件、不主动调用外部接口。第三方命令可能自行维护日志或缓存。
 * - 环境变量仅判断是否非空存在，绝不打印或返回任何密钥值或长度；
 * - 不返回命令原文、模型列表或安装路径。分级只估算上限，出图前须自检。
 */
import childProcess from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const HOME = os.homedir();
const IS_WIN = process.platform === 'win32';
const PORT_TIMEOUT_MS = 1500;

const API_ENV_SPECS = [
  { name: 'GEMINI_API_KEY', label: 'Google Gemini API', tier: 'mainstream' },
  { name: 'GOOGLE_API_KEY', label: 'Google AI API', tier: 'mainstream' },
  { name: 'OPENAI_API_KEY', label: 'OpenAI Images API', tier: 'mainstream' },
  { name: 'DASHSCOPE_API_KEY', label: '阿里云百炼 / 通义万相 API', tier: 'mainstream' },
  { name: 'ARK_API_KEY', label: '火山方舟 / 即梦 Seedream API', tier: 'mainstream' },
  { name: 'REPLICATE_API_TOKEN', label: 'Replicate API', tier: 'mainstream' },
  { name: 'STABILITY_API_KEY', label: 'Stability AI API', tier: 'mainstream' },
  { name: 'FAL_KEY', label: 'fal.ai 图像 API', tier: 'mainstream' },
  { name: 'HUGGINGFACE_TOKEN', label: 'Hugging Face Inference Token', tier: 'free-basic' },
  { name: 'HF_TOKEN', label: 'Hugging Face', tier: 'free-basic' },
  { name: 'AZURE_OPENAI_API_KEY', label: 'Azure OpenAI API', tier: 'mainstream' },
];

const LOCAL_PORTS = [
  { name: 'ComfyUI', host: '127.0.0.1', port: 8188, role: 'local-webui' },
  { name: 'A1111/Forge', host: '127.0.0.1', port: 7860, role: 'local-webui' },
  { name: 'Ollama', host: '127.0.0.1', port: 11434, role: 'local-ollama' },
];

const IMAGE_MODEL_RE =
  /(?:^|\/)(flux|sdxl|sd3(?:\.5)?|stable[-_]?diffusion|z-image|kolors|hunyuan[-_]?dit|qwen[-_]?image|janus|imagen|pixart|dreamshaper|playground|kandinsky|auraflow|omnigen)(?=$|[-_.:0-9])/i;

const HIGH_END_LOCAL_MODEL_RE = /(flux|sd3\.5|sdxl|qwen[-_]?image|hunyuan|omnigen|auraflow)/i;

const PRO_MODEL_HINT_RE =
  /(pro|imagen[-_]?[34]|gpt[-_]?image[-_]?1|flux[-_]?pro|flux[-_]?1\.1|seedream[-_]?3|wanx2|ultra)/i;

// 命令参数均由本文件固定，不接收模型名或用户输入。
export function cliCommand(bin, args, windows = IS_WIN) {
  if (!windows || !/\.cmd$/i.test(bin)) return [bin, args, false];
  if (/[%!"^&|<>\r\n]/.test(bin) || args.some(x => !/^[a-z-]+$/.test(x))) return null;
  return ['cmd.exe', ['/d', '/v:off', '/s', '/c', '""' + bin + '" ' + args.join(' ') + '"'], true];
}

// 只向命令传递本地运行与配置目录所需变量，图像接口密钥留在父进程。
function localCliEnv() {
  const env = { OLLAMA_HOST: '127.0.0.1:11434', NO_PROXY: '*', no_proxy: '*', NO_COLOR: '1', CI: '1' };
  for (const name of ['PATH', 'HOME', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'SystemRoot',
    'ComSpec', 'PATHEXT', 'TMPDIR', 'TEMP', 'TMP', 'CODEX_HOME', 'XDG_CONFIG_HOME', 'LANG']) {
    if (process.env[name]) env[name] = process.env[name];
  }
  return env;
}

function runCli(candidates, args, timeout = 2500) {
  let last = { ok: false };
  for (const bin of candidates) {
    const command = cliCommand(bin, args);
    if (!command) continue;
    const [exe, argv, windowsVerbatimArguments] = command;
    try {
      const res = childProcess.spawnSync(exe, argv, {
        encoding: 'utf8', timeout, killSignal: 'SIGKILL', maxBuffer: 256 * 1024,
        windowsHide: true, windowsVerbatimArguments, stdio: ['ignore', 'pipe', 'pipe'],
        env: localCliEnv(),
      });
      last = { ok: !res.error && res.status === 0, bin,
        output: res.stdout || '', diagnostic: res.stderr || '' };
      if (last.ok) return last;
    } catch { /* 当前候选不可执行，继续检查下一个路径 */ }
  }
  return last;
}

export function probeCodex(run = runCli) {
  const result = { installed: false, imageGeneration: null, loggedIn: null, available: false };
  try {
    const cli = run(buildCliCandidates('codex'), ['--version']);
    if (!cli.ok) return result;
    result.installed = true;
    const bins = [cli.bin];
    const flags = run(bins, ['features', 'list']);
    const match = flags.ok && flags.output.match(/^image_generation[ \t]+[\w -]+?[ \t]+(true|false)[ \t]*\r?$/m);
    if (match) result.imageGeneration = match[1] === 'true';
    const login = run(bins, ['login', 'status']);
    const status = [login.output, login.diagnostic].join('\n');
    if (/^Not logged in\b/im.test(status)) result.loggedIn = false;
    else if (login.ok && /^Logged in\b/im.test(status)) result.loggedIn = true;
    result.available = result.imageGeneration === true && result.loggedIn === true;
  } catch { /* 旧版、超时或无法识别的结果均保留未知状态 */ }
  return result;
}

function buildCliCandidates(name) {
  if (!IS_WIN) {
    const dirs = [...(process.env.PATH || '').split(path.delimiter), path.join(HOME, '.local', 'bin'),
      '/opt/homebrew/bin', '/usr/local/bin'];
    return [...new Set(dirs.filter(path.isAbsolute).map(dir => path.join(dir, name)))].filter(fs.existsSync);
  }
  const local = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
  const dirs = [...(process.env.PATH || '').split(path.delimiter),
    path.join(HOME, '.local', 'bin'), path.join(local, 'Programs', name)];
  return [...new Set(dirs.map(dir => dir.replace(/^"|"$/g, '')).filter(path.isAbsolute))]
    .flatMap(dir => ['.exe', '.cmd'].map(ext => path.join(dir, name + ext))).filter(fs.existsSync);
}

function probeEnvVars() {
  const providers = [];
  let hasMainstreamApi = false;
  let hasFreeBasicApi = false;

  for (const spec of API_ENV_SPECS) {
    const val = process.env[spec.name];
    const available = typeof val === 'string' && val.trim().length > 0;
    if (available) {
      if (spec.tier === 'mainstream') hasMainstreamApi = true;
      else hasFreeBasicApi = true;
    }
    providers.push({
      kind: 'api',
      name: spec.name,
      available,
      note: available ? `${spec.label}：已配置（仅检测存在性，不输出值）` : `${spec.label}：未配置`,
    });
  }

  // 检测可选的非敏感模型名环境变量是否明确指向 Pro 级生图模型
  const modelHintVars = ['IMAGE_GEN_MODEL', 'GEMINI_IMAGE_MODEL', 'OPENAI_IMAGE_MODEL'];
  let explicitProModel = false;
  for (const key of modelHintVars) {
    const v = String(process.env[key] || '').trim();
    if (v && PRO_MODEL_HINT_RE.test(v)) {
      explicitProModel = true;
    }
  }

  return { providers, hasMainstreamApi, hasFreeBasicApi, explicitProModel };
}

function probeComfyTraces() {
  const localAppData = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
  const candidatePaths = [
    path.join(HOME, 'ComfyUI'),
    path.join(HOME, 'Documents', 'ComfyUI'),
    path.join(HOME, 'Desktop', 'ComfyUI'),
    path.join(HOME, 'ai', 'ComfyUI'),
    path.join(HOME, '.comfy'),
    path.join(HOME, 'stable-diffusion-webui'),
    path.join(HOME, 'stable-diffusion-webui-forge'),
    path.join(HOME, 'Forge'),
    path.join(HOME, 'Applications', 'ComfyUI.app'),
    '/Applications/ComfyUI.app',
    path.join(localAppData, 'Programs', '@comfyorgcomfyui-electron', 'ComfyUI.exe'),
    path.join(localAppData, 'Programs', 'ComfyUI'),
  ];

  const found = [];
  for (const p of candidatePaths) {
    try {
      if (fs.existsSync(p)) {
        found.push(p);
      }
    } catch {
      // 忽略无权限路径
    }
  }

  // 轻量检测 comfy CLI 是否存在（不遍历全盘）
  const comfyCli = runCli(buildCliCandidates('comfy'), ['--version'], 1500);
  if (comfyCli.ok) {
    found.push('comfy');
  }

  return [...new Set(found)];
}

function probeLocalClis(codex) {
  const providers = [];
  let hasAgy = false;
  let agyVersion = '';
  let hasGeminiCli = false;
  let ollamaImageModels = [];
  let ollamaHighEndModels = [];
  let hasComfyTrace = false;

  // 1. agy CLI（订阅候选，仍需确认权益）
  const agyRes = runCli(buildCliCandidates('agy'), ['--version'], 2500);
  if (agyRes.ok) {
    hasAgy = true;
    agyVersion = agyRes.output.match(/^(?:agy\s+)?v?(\d{1,4}\.\d{1,4}\.\d{1,4})\s*$/i)?.[1] || '';
  }
  providers.push({
    kind: 'cli',
    name: 'agy',
    available: hasAgy,
    note: hasAgy
      ? `已检测到 agy CLI（版本 ${agyVersion || '未知'}），生图前建议确认已为最新版（落后可执行 agy update）`
      : '未检测到 agy CLI',
  });
  providers.push({
    kind: 'agent-tool',
    name: 'agy-image-generator',
    available: hasAgy,
    verified: false,
    note: hasAgy
      ? '检测到订阅内置 image-generator 候选，须核实权益（质量分档由提示词约定：默认中档，封面高档，草图低档）'
      : '未检测到 agy 订阅环境，内置 image-generator 不可用',
  });

  // 2. gemini CLI
  const geminiRes = runCli(buildCliCandidates('gemini'), ['--version'], 2500);
  hasGeminiCli = geminiRes.ok;
  providers.push({
    kind: 'cli',
    name: 'gemini',
    available: hasGeminiCli,
    note: hasGeminiCli
      ? '已检测到 gemini CLI，须另行确认生图工具'
      : '未检测到 gemini CLI',
  });

  providers.push(
    { kind: 'cli', name: 'codex', available: codex.installed,
      note: codex.installed ? '检测到命令行工具' : '未检测到可运行的命令行工具' },
    { kind: 'agent-tool', name: 'codex-image-generation', available: codex.available,
      note: '图像特性' + (codex.imageGeneration === null ? '未知' : codex.imageGeneration ? '已开启' : '已关闭')
        + '，登录状态' + (codex.loggedIn === null ? '未知' : codex.loggedIn ? '已登录' : '未登录') }
  );

  // 3. ollama CLI + ollama list 检查是否存在图像模型
  const ollamaCandidates = buildCliCandidates('ollama');
  const ollamaVer = runCli(ollamaCandidates, ['--version'], 2000);
  let ollamaNote = '未检测到 ollama CLI';
  if (ollamaVer.ok) {
    const listRes = runCli(ollamaCandidates, ['list'], 2500);
    if (listRes.ok && listRes.output) {
      const lines = listRes.output.split(/\r?\n/).slice(1);
      for (const line of lines) {
        const modelName = line.trim().split(/\s+/)[0] || '';
        if (modelName && IMAGE_MODEL_RE.test(modelName)) {
          ollamaImageModels.push(modelName);
          if (HIGH_END_LOCAL_MODEL_RE.test(modelName)) {
            ollamaHighEndModels.push(modelName);
          }
        }
      }
      ollamaNote =
        ollamaImageModels.length > 0
          ? `已安装 ollama，检测到 ${ollamaImageModels.length} 个图像模型`
          : '已安装 ollama，但 ollama list 中暂未检测到图像生成模型';
    } else {
      ollamaNote = '已安装 ollama，但当前服务未运行或无法读取模型列表';
    }
  }
  providers.push({
    kind: 'cli',
    name: 'ollama',
    available: ollamaImageModels.length > 0,
    note: ollamaNote,
  });

  // 4. ComfyUI / WebUI 本地常见安装痕迹
  const traces = probeComfyTraces();
  hasComfyTrace = traces.length > 0;
  providers.push({
    kind: 'cli',
    name: 'comfyui-local-trace',
    available: hasComfyTrace,
    note: hasComfyTrace
      ? `检测到本地生图工具安装痕迹`
      : '常见路径未检测到 ComfyUI / A1111 / Forge 安装痕迹',
  });

  return {
    providers,
    hasAgy,
    agyVersion,
    hasGeminiCli,
    hasCodex: codex.available,
    ollamaImageModels,
    ollamaHighEndModels,
    hasComfyTrace,
  };
}

function checkTcpPort(host, port, timeoutMs = PORT_TIMEOUT_MS) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const done = (state) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(state);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done('open'));
    socket.once('timeout', () => done('closed'));
    socket.once('error', () => done('closed'));
    socket.connect(port, host);
  });
}

async function probeLocalPorts() {
  const results = await Promise.all(
    LOCAL_PORTS.map(async (item) => {
      const state = await checkTcpPort(item.host, item.port, PORT_TIMEOUT_MS);
      return { ...item, state };
    })
  );

  const providers = results.map((r) => ({
    kind: 'local-service',
    name: `${r.name} (${r.host}:${r.port})`,
    available: r.state === 'open',
    note: `端口 ${r.host}:${r.port} 状态：${r.state}`,
  }));

  const hasOpenWebui = results.some((r) => r.role === 'local-webui' && r.state === 'open');
  const ollamaPortOpen = results.some((r) => r.role === 'local-ollama' && r.state === 'open');

  return {
    ports: results.map(({ name, host, port, state }) => ({ name, host, port, state })),
    providers,
    hasOpenWebui,
    ollamaPortOpen,
  };
}

function classifyTier({ envProbe, cliProbe, portProbe }) {
  const hasMainstreamOrCli =
    envProbe.hasMainstreamApi || cliProbe.hasAgy || cliProbe.hasCodex;
  const hasLocalHighEnd = cliProbe.ollamaHighEndModels.length > 0;
  const hasAnyLocalImage =
    cliProbe.ollamaImageModels.length > 0 || portProbe.hasOpenWebui || cliProbe.hasComfyTrace;

  let tier = 'L0';
  let tierLabel = '无生图能力';
  let tierReason = '未检测到可用的生图 API Key、订阅内置 CLI 或本地生图服务';

  if (
    cliProbe.hasAgy ||
    hasLocalHighEnd ||
    (envProbe.explicitProModel && hasMainstreamOrCli) ||
    (portProbe.hasOpenWebui && hasMainstreamOrCli)
  ) {
    tier = 'L3';
    tierLabel = '高阶旗舰级生图能力';
    tierReason = cliProbe.hasAgy
      ? `检测到订阅内置 image-generator 候选，须核实权益（agy ${cliProbe.agyVersion || '未知'}）：通过高质量 prompt + 分步生成（先底图再叠字）+ 借自带多次校验换角度重抽，可达封面级高档，无需额外接 API`
      : hasLocalHighEnd
        ? `检测到本地大参数/高质量图像模型`
        : envProbe.explicitProModel
          ? '已配置主流通道且显式指定 Pro 级高质量图像模型'
          : '同时具备本地生图服务（open）与主流云端/订阅内置通道双轨高配';
  } else if (hasMainstreamOrCli || portProbe.hasOpenWebui) {
    tier = 'L2';
    tierLabel = '主力可用级生图能力';
    const hits = [];
    if (cliProbe.hasAgy) hits.push(`agy 订阅内置 image-generator（v${cliProbe.agyVersion || '未知'}）`);
    if (cliProbe.hasCodex) hits.push('Codex 图像特性开启且已登录');
    if (envProbe.hasMainstreamApi) hits.push('主流云端生图 API 环境变量');
    if (portProbe.hasOpenWebui) hits.push('本地生图服务已运行');
    tierReason = `已检测到候选：${hits.join(' + ')}`;
  } else if (hasAnyLocalImage || envProbe.hasFreeBasicApi) {
    tier = 'L1';
    tierLabel = '入门级生图能力';
    tierReason = envProbe.hasFreeBasicApi
      ? '仅检测到 Hugging Face 接口配置，须核实模型权限'
      : cliProbe.ollamaImageModels.length > 0
        ? `仅检测到本地轻量图像模型`
        : '仅检测到本地 ComfyUI/WebUI 安装痕迹，但对应本地服务端口尚未启动';
  }

  // 这台机器最高能到哪一档（不是「你买了什么」的标签）
  const qualityCeiling = tier === 'L3' ? 'high' : tier === 'L2' ? 'medium' : tier === 'L1' ? 'low' : 'none';

  const recommended =
    tier === 'L3' || tier === 'L2'
      ? {
          defaultQuality: '中（常规配图快速直出，平衡速度与观感）',
          upgradeForCover: '高（封面、首图、含精准中文大字或对外发布的重点配图；必要时重抽择优）',
          sketchQuality: '低（批量创意试版或构图探索，先定版再升档精出）',
          sameSourceUpgrade:
            '升档优先同源，别动辄要求接 API：订阅内置→强化 prompt + 分步生成 + 换角度重抽；API→换同家 Pro 档模型；本地服务→加步数与分辨率。',
        }
      : {
          defaultQuality: '优先 HTML/CSS 模板卡片配图，或先确认已有通道',
          upgradeForCover: '建议先确认已有订阅或本地 ComfyUI 后再出高精度封面',
          sketchQuality: '文字版结构草图或使用 templates/poster-starter/ 快速出图',
        };

  const guidance = [];
  if (tier === 'L0' || tier === 'L1') {
    guidance.push(
      '优先检查已有订阅与当前助手的生图工具，使用前确认权限和额度。',
      '如已有本地工作流，可启动 ComfyUI 并确认模型已加载。',
      '暂时没有生图工具时，可用 templates/poster-starter/ 模板排版截图。'
    );
  } else {
    if (cliProbe.hasAgy) {
      guidance.push(
        `检测到 agy 候选（${cliProbe.agyVersion || '已安装'}），请先核实订阅内置生图权益与版本。批量前若发现版本落后，提醒用户更新。`
      );
    }
    guidance.push(
      '质量分档约定：日常正文配图默认用「中」档提速；封面、首图、需要精准中文大字或对外发布的重点图升级用「高」档；多方向试稿先用「低」档出草图。',
      '若需纯文字清单、数据卡片或绝对可控排版，仍可配合 templates/poster-starter/ 用 HTML/CSS 2x 渲染，比纯 AI 生图更稳更快。'
    );
  }

  return { tier, tierLabel, tierReason, qualityCeiling, recommended, guidance };
}

function formatReadable(report) {
  const lines = [];
  lines.push('=== 生图能力探测报告（probe-image-gen） ===');
  lines.push(`平台：${report.platform} | Node：${report.nodeVersion} | 时间：${report.checkedAt}`);
  lines.push(`综合分级：${report.tier}（${report.tierLabel}）`);
  lines.push(`判定依据：${report.tierReason}`);
  lines.push('');

  const envAvailable = report.providers.filter((p) => p.kind === 'api' && p.available);
  const envMissing = report.providers.filter((p) => p.kind === 'api' && !p.available);
  lines.push(`1) 环境变量（已配置 ${envAvailable.length} / ${envAvailable.length + envMissing.length}，仅检测存在性）：`);
  if (envAvailable.length > 0) {
    for (const p of envAvailable) lines.push(`   [已配置] ${p.name} — ${p.note}`);
  } else {
    lines.push('   无已配置的云端生图 API 环境变量');
  }

  lines.push('');
  lines.push('2) 本地 CLI 与内置工具：');
  for (const p of report.providers.filter((x) => x.kind === 'cli' || x.kind === 'agent-tool')) {
    const tag = p.available ? '[已检测到]' : '[未检测到]';
    lines.push(`   ${tag} ${p.name}（${p.kind}）— ${p.note}`);
  }

  lines.push('');
  lines.push('3) 本地服务端口（1.5s 超时）：');
  for (const pt of report.ports) {
    lines.push(`   [${pt.state}] ${pt.name} (${pt.host}:${pt.port})`);
  }

  lines.push('');
  lines.push('4) 推荐质量分档：');
  lines.push(`   - 默认档：${report.recommended.defaultQuality}`);
  lines.push(`   - 封面升级档：${report.recommended.upgradeForCover}`);
  lines.push(`   - 草图试版档：${report.recommended.sketchQuality}`);

  lines.push('');
  lines.push('5) 行动建议：');
  report.guidance.forEach((g, idx) => {
    lines.push(`   ${idx + 1}. ${g}`);
  });

  return lines.join('\n');
}

export async function probeImageGen() {
  const codex = probeCodex();
  const envProbe = probeEnvVars();
  const cliProbe = probeLocalClis(codex);
  const portProbe = await probeLocalPorts();

  const providers = [
    ...envProbe.providers,
    ...cliProbe.providers,
    ...portProbe.providers,
  ];

  const classified = classifyTier({ envProbe, cliProbe, portProbe });
  return {
    codex,
    platform: process.platform,
    nodeVersion: process.version,
    checkedAt: new Date().toISOString(),
    providers,
    ports: portProbe.ports,
    tier: classified.tier,
    tierLabel: classified.tierLabel,
    tierReason: classified.tierReason,
    qualityCeiling: classified.qualityCeiling,
    recommended: classified.recommended,
    guidance: classified.guidance,
    guided: classified.guidance, // 兼容使用简写字段的调用方
  };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log('用法：node scripts/probe-image-gen.mjs [--json]');
    process.exit(0);
  }
  const jsonMode = args.includes('--json');

  const report = await probeImageGen();
  if (jsonMode) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatReadable(report));
  }
}

if (import.meta.main) main().catch(() => {
  console.error('探测未完成，请检查本机命令行环境。');
  process.exitCode = 1;
});
