#!/usr/bin/env node
// 只做本地决策。所有输出均从固定词表组装，不回显模型名、运行日志或环境变量值。
import { probeImageGen } from './probe-image-gen.mjs';

const vendors = [
  ['azure', '微软云图像接口', /^azure(?:[-_ ]?openai)?\b|^微软云/i, ['AZURE_OPENAI_API_KEY']],
  ['gemini', '谷歌图像接口', /^(?:google|gemini)\b|^谷歌/i, ['GEMINI_API_KEY', 'GOOGLE_API_KEY']],
  ['openai', 'OpenAI 图像接口', /^(?:openai|codex|gpt|o[134])\b/i, ['OPENAI_API_KEY']],
  ['alibaba', '阿里百炼／通义万相', /^(?:alibaba|aliyun|dashscope|qwen|wanx)(?=\b|\d)|^(?:通义|百炼|阿里|万相|千问)/i, ['DASHSCOPE_API_KEY']],
  ['volc', '火山方舟／即梦', /^(?:volcengine|ark|doubao|seedream|jimeng)\b|^(?:火山|方舟|即梦|豆包)/i, ['ARK_API_KEY']],
  ['replicate', 'Replicate 图像接口', /^replicate\b/i, ['REPLICATE_API_TOKEN']],
  ['stability', 'Stability 图像接口', /^(?:stability|stable[- ]diffusion|sdxl)\b/i, ['STABILITY_API_KEY']],
  ['fal', 'fal 图像接口', /^fal\b/i, ['FAL_KEY']],
  ['hf', 'Hugging Face 图像接口', /^(?:hugging[ -]?face|hf)\b/i, ['HUGGINGFACE_TOKEN', 'HF_TOKEN']],
];

export function modelVendor(name) {
  if (typeof name !== 'string') return null;
  // 多模型宿主不代表厂商。按后续模型段识别，保留明确的服务商（如 Azure OpenAI）。
  const normalized = name.trim().replaceAll('_', '-')
    .replace(/\bhugging\s+face\b/ig, 'hugging-face')
    .replace(/\bstable\s+diffusion\b/ig, 'stable-diffusion');
  const parts = normalized.split(/[\/:\s]+/);
  for (const [index, part] of parts.entries()) {
    if (index < parts.length - 1 && /^(?:local-)?codex-cli$/i.test(part)) continue;
    const key = part.replace(/^local-/i, '');
    const vendor = vendors.find(([, , pattern]) => pattern.test(key));
    if (vendor) return vendor[0];
  }
  return null;
}

const tasks = {
  cover: '封面用高档，先做底图，再排中文标题并放大核字。',
  photo: '写实照片优先检查光线、材质和人物细节。',
  general: '普通配图先用中档，批量前先做低档草图。',
};
const codeStep = '按目标尺寸用 HTML/CSS 或 SVG 排版截图，也可复制 templates/poster-starter/ 模板后渲染。';

function describeChoice(first, vendor) {
  if (!first) return '未确认可用的智能生图来源，改用代码生图。';
  if (first.agentConfirmed) return '助手自检已确认可调用「' + first.label + '」，请先核对使用范围和费用。';
  if (first.id === 'agy') return '已检测到 Gemini 订阅工具，权益待确认。若不可用，请按备选顺序检查。';
  if (first.id === 'codex') return '已检测到 Codex 命令行登录且图像特性开启。';
  if (vendor && vendor === first.provider) return '已检测到当前模型所属厂商的图像接口配置。';
  if (first.provider === 'gemini') return '检测到 Gemini 图像接口配置，优先核对该通道。';
  if (first.provider === 'openai') return '未发现可用的 Gemini 通道，可核对 OpenAI 图像接口。';
  return '当前模型没有匹配的生图通道，改用其他已检测到的来源。';
}

export function routeImage(report, options) {
  const { assignedModel, task: requestedTask, agentTools } = options ?? {};
  const model = typeof assignedModel === 'string' ? assignedModel.trim() : '';
  const task = typeof requestedTask === 'string' && Object.hasOwn(tasks, requestedTask) ? requestedTask : 'general';
  const tools = new Set(Array.isArray(agentTools) ? agentTools : []);
  const providers = Array.isArray(report?.providers) ? report.providers : [];
  const ports = Array.isArray(report?.ports) ? report.ports : [];
  const vendor = modelVendor(model);
  const channels = [];
  const has = (kind, name) => providers.some(p =>
    p?.kind === kind && p.name === name && p.available === true);
  function add(id, label, provider, kind, next) {
    channels.push({ id, label, provider, kind, agentConfirmed: kind === 'agent-tool', next });
  }
  if (tools.has('gemini')) add('gemini-tool', 'Gemini 内置生图', 'gemini', 'agent-tool', '调用已自检的 Gemini 生图工具。');
  if (tools.has('codex')) add('codex-tool', 'Codex 内置生图', 'openai', 'agent-tool', '调用已自检的图像生成工具。');
  if (has('agent-tool', 'agy-image-generator')) {
    add('agy', 'Gemini 订阅候选', 'gemini', 'subscription-cli', '用 agy --version 核对版本，再确认订阅权益和内置生图工具。');
  }
  const c = report?.codex;
  if (c?.installed === true && c.imageGeneration === true && c.loggedIn === true && c.available === true) {
    add('codex', 'Codex 命令行生图', 'openai', 'cli', '在已登录的 Codex 中确认当前会话开放 image_generation。');
  }
  for (const [provider, label, , names] of vendors) {
    const name = names.find(n => has('api', n));
    if (name) add(provider + '-api', label, provider, 'api-key',
      '已检测到 ' + name + '，请核对图像模型、接口地址、权限与费用。仅通过安全配置使用密钥。');
  }
  if (tools.has('mcp')) add('mcp', '助手图像工具', null, 'agent-tool', '使用已自检的图像工具，先确认数据去向。');
  for (const [id, label] of [['comfy', 'ComfyUI'], ['a1111', 'A1111/Forge']]) {
    if (ports.some(p => p?.name === label && p.state === 'open')) {
      add(id, label, null, 'local-service', '仅检测到端口开放，请确认服务身份、工作流和模型。');
    }
  }
  if (has('cli', 'ollama')) add('ollama', '本地 Ollama 图像模型', null, 'local-service', '核对本地图像模型是否支持生成及当前硬件要求。');

  // 当前原生工具优先，其次是助手明确确认的工具。订阅线索、接口配置均不能充当自检。
  function priority(ch) {
    const native = ch.id === 'gemini-tool' || ch.id === 'codex-tool';
    if (vendor === ch.provider && (native ||
      (ch.id === 'codex' && /\bcodex\b/i.test(model.replaceAll('_', '-'))))) return 0;
    if (native) return 1;
    if (ch.provider === 'gemini') return 2;
    if (ch.provider === 'openai') return 3;
    if (vendor && vendor === ch.provider) return 4;
    return 5;
  }
  channels.sort((a, b) => priority(a) - priority(b));
  const first = channels[0];
  const rank = first ? priority(first) : 6;
  const reason = describeChoice(first, vendor);
  let switchGuidance = '';
  if (rank === 2 || rank === 3) {
    if (vendor !== first.provider) {
      switchGuidance = (rank === 2 ? '建议优先把视觉设计 Bot 切到 Gemini 模型。' : '其次可选 Codex 模型。')
        + '也可先按脚本建议调用该通道，不必现在切换。';
    } else if (first.kind === 'api-key') {
      switchGuidance = '当前厂商匹配，请先确认原生工具，接口可单独使用。';
    }
  }
  if (!first) switchGuidance = '优先检查已有订阅、助手工具或本地工作流，无需先购买服务。';
  // 本机估计与助手自检是两份证据，不把本机质量上限当作已验证的出图效果。
  const qualityCeiling = ['none', 'low', 'medium', 'high'].includes(report?.qualityCeiling)
    ? report.qualityCeiling : null;
  const qualityTarget = !first ? '代码排版' : task === 'cover' ? '高档' : '中档';
  const warnings = [];
  if (!model) warnings.push('未读取到视觉 Bot 当前模型，以下为通用建议。');
  if (!report || report.failed) warnings.push('本机探测未完成，仅参考助手自检。');
  if (c?.installed && !c.available) warnings.push('Codex 图像特性或登录状态未确认，已跳过该命令行通道。');
  if (first) warnings.push('尚未试生成图片，配置和端口不保证权限或额度。测试生图前先问用户。');
  return { task, vendor, qualityCeiling, qualityTarget, channels, recommended: first?.id ?? 'code', reason, switchGuidance,
    fallback: first ? [...channels.slice(1).map(ch => ch.id), 'code'] : [],
    fallbackToCode: !first, warnings, steps: first
      ? [first.next, '先征得用户同意，再试一张并打开文件验收。失败时依次检查备选，换来源前重新确认。', tasks[task], '全部不可用时，' + codeStep]
      : [codeStep, '检查导出尺寸和文字清晰度。'] };
}

const usage = '用法：node scripts/imagegen-route.mjs [--assigned-model "当前模型"] [--task cover|photo|general] [--agent-tool gemini|codex|mcp] [--json]';
async function main(args) {
  const opts = { agentTools: [] };
  let json = false;
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (flag === '--help' || flag === '-h') return console.log(usage);
    if (flag === '--json') { json = true; continue; }
    const value = args[++i];
    if (flag === '--assigned-model' && value && !value.startsWith('--')) opts.assignedModel = value;
    else if (flag === '--task' && Object.hasOwn(tasks, value)) opts.task = value;
    else if (flag === '--agent-tool' && ['gemini', 'codex', 'mcp'].includes(value)) opts.agentTools.push(value);
    else { process.exitCode = 2; return console.error(usage); }
  }
  const r = routeImage(await probeImageGen().catch(() => ({ failed: true })), opts);
  if (json) return console.log(JSON.stringify(r, null, 2));
  const labels = r.channels.map(c => c.label);
  console.log([...r.warnings, '候选通道：' + (labels.join('、') || '无'),
    '本机估计上限：' + ({ none: '未检测到', low: '低档', medium: '中档', high: '高档' }[r.qualityCeiling] ?? '未知')
      + '。本次目标：' + r.qualityTarget,
    '建议：' + (labels[0] ?? '代码生图') + '。' + r.reason, r.switchGuidance,
    labels.length && '备选顺序：' + [...labels.slice(1), '代码生图'].join(' → '),
    ...r.steps].filter(Boolean).join('\n'));
}

if (import.meta.main) await main(process.argv.slice(2));
