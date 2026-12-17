import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import childProcess, { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { modelVendor, routeImage } from '../imagegen-route.mjs';
import { cliCommand, probeCodex } from '../probe-image-gen.mjs';

const api = name => ({ kind: 'api', name, available: true });
const agy = { kind: 'agent-tool', name: 'agy-image-generator', available: true };
const codex = { installed: true, imageGeneration: true, loggedIn: true, available: true };
const both = { providers: [agy], codex };
const marker = '模拟值不可回显';
const route = (report, assignedModel = 'DeepSeek', agentTools = []) =>
  routeImage(report, { assignedModel, agentTools });

test('仅有 Gemini 与仅有 Codex 时分别提示切换，可先不切', () => {
  for (const [report, id, tip] of [[{ providers: [agy] }, 'agy', /建议优先把视觉设计 Bot 切到 Gemini 模型/],
    [{ codex }, 'codex', /其次可选 Codex 模型/]]) {
    const r = route(report);
    assert.equal(r.recommended, id);
    assert.match(r.switchGuidance, tip);
    assert.match(r.switchGuidance, /不必现在切换/);
    assert.deepEqual(r.fallback, ['code']);
    assert.equal(r.fallbackToCode, false);
  }
});

test('两种订阅并存时优先当前原生通道，否则优先 Gemini，任务只改变制作建议', () => {
  for (const task of ['cover', 'photo', 'general']) {
    const r = routeImage(both, { assignedModel: 'DeepSeek', task });
    assert.equal(r.recommended, 'agy');
    assert.deepEqual(r.fallback, ['codex', 'code']);
  }
  assert.equal(route(both, 'codex-cli').recommended, 'codex');
  assert.equal(route(both, 'gemini-pro').switchGuidance, '');
  assert.equal(route(both, 'GPT-5', ['codex']).recommended, 'codex-tool');
  assert.equal(route({ codex }, 'Gemini', ['gemini']).recommended, 'gemini-tool');
});

test('接口存在不能反推当前模型，非原生接口不抢占优先通道', () => {
  const report = { providers: [api('OPENAI_API_KEY'), api('GOOGLE_API_KEY'), api('GEMINI_API_KEY')] };
  const r = route(report, 'Codex');
  assert.equal(r.recommended, 'gemini-api');
  assert.deepEqual(r.fallback, ['openai-api', 'code']);
  assert.equal(route(report).vendor, null);
  assert.equal(route({ providers: [api('OPENAI_API_KEY')] }, 'Qwen').recommended, 'openai-api');
  assert.match(route(report, '').warnings.join(''), /未读取到视觉 Bot 当前模型/);
});

test('模型厂商映射及同厂商接口优先于其他接口，微软云与 OpenAI 独立', () => {
  for (const [name, provider, key] of [
    ['阿里百炼', 'alibaba', 'DASHSCOPE_API_KEY'], ['Qwen3', 'alibaba', 'DASHSCOPE_API_KEY'],
    ['火山方舟', 'volc', 'ARK_API_KEY'], ['即梦', 'volc', 'ARK_API_KEY'],
    ['Replicate/model', 'replicate', 'REPLICATE_API_TOKEN'], ['Stability AI', 'stability', 'STABILITY_API_KEY'],
    ['fal.ai', 'fal', 'FAL_KEY'], ['Azure OpenAI/gpt', 'azure', 'AZURE_OPENAI_API_KEY'],
    ['HuggingFace', 'hf', 'HUGGINGFACE_TOKEN'], ['hf/test', 'hf', 'HF_TOKEN'],
  ]) {
    assert.equal(modelVendor(name), provider);
    const r = route({ providers: [api('DASHSCOPE_API_KEY'), api('ARK_API_KEY'), api(key)] }, name);
    assert.equal(r.recommended, provider + '-api');
    assert.equal(r.switchGuidance, '');
  }
  assert.equal(modelVendor('google/gemini-pro'), 'gemini');
  assert.equal(modelVendor('openai/gpt-5'), 'openai');
  assert.equal(modelVendor('false-image'), null);
});

test('其他来源与助手自检可用，端口或安装痕迹不代表有图像模型', () => {
  assert.equal(route({}, 'DeepSeek', ['mcp']).recommended, 'mcp');
  assert.equal(route({ providers: [api('FAL_KEY')] }).recommended, 'fal-api');
  for (const [name, id] of [['ComfyUI', 'comfy'], ['A1111/Forge', 'a1111']]) {
    assert.equal(route({ ports: [{ name, state: 'open' }] }).recommended, id);
  }
  assert.equal(route({ providers: [{ kind: 'cli', name: 'ollama', available: true }] }).recommended, 'ollama');
  for (const report of [{}, { failed: true }, { ports: [{ name: 'Ollama', state: 'open' }] },
    { providers: ['comfyui-local-trace', 'gemini', 'codex'].map(name => ({ name, kind: 'cli', available: true })) },
    { codex: { ...codex, imageGeneration: false } }, { codex: { ...codex, loggedIn: null } }]) {
    const r = route(report, 'custom-image');
    assert.equal(r.fallbackToCode, true);
    assert.equal(r.recommended, 'code');
    assert.match(r.steps.join(''), /poster-starter/);
  }
});

test('Codex 从同一命令读取开关及登录状态，兼容标准错误输出，探测失败不误报', () => {
  const run = (flags, diagnostic, ok = true) => probeCodex((bins, args) => {
    if (args[0] === '--version') return { ok: true, bin: 'codex' };
    if (args[0] === 'features') return { ok: true, output: flags };
    return { ok, diagnostic };
  });
  const flags = 'other stable false\r\nimage_generation   stable    true\r\n';
  const login = 'Logged in using ' + marker;
  const result = run(flags, login);
  assert.deepEqual(result, codex);
  assert.equal(run('image_generation stable false', login).imageGeneration, false);
  assert.equal(run('no_image_generation stable true', login).available, false);
  assert.equal(run(flags, 'Not logged in', false).loggedIn, false);
  assert.equal(run(flags, login, false).available, false);
  assert.equal(run(flags, 'unknown').available, false);
  assert.equal(probeCodex(() => { throw new Error(marker); }).available, false);
  assert.equal(probeCodex(() => ({ ok: false })).installed, false);
  assert.ok(!JSON.stringify(route({ codex: result }, marker)).includes(marker));
});

test('Windows 命令包装兼容空格与中文，拒绝拼接命令', () => {
  const bin = 'C:\\工具 目录\\codex.cmd';
  const args = ['login', 'status'];
  const [exe, argv] = cliCommand(bin, args, true);
  assert.equal(exe, 'cmd.exe');
  assert.equal(argv.at(-1), '""' + bin + '" login status"');
  assert.equal(cliCommand(bin, ['a&b'], true), null);
  assert.deepEqual(cliCommand('codex.exe', args, true), ['codex.exe', args, false]);
});

test('命令行探测旧字段兼容，配置值和未知参数不回显', () => {
  function run(script, ...args) {
    const res = spawnSync(process.execPath, [fileURLToPath(new URL('../' + script + '.mjs', import.meta.url)), ...args], {
      encoding: 'utf8', env: { ...process.env, DASHSCOPE_API_KEY: marker }, timeout: 60000,
    });
    assert.ok(![res.stdout, res.stderr].join('').includes(marker));
    return res;
  }
  const report = JSON.parse(run('probe-image-gen', '--json').stdout);
  for (const name of ['platform', 'nodeVersion', 'checkedAt', 'providers', 'ports', 'tier',
    'tierLabel', 'tierReason', 'qualityCeiling', 'recommended', 'guidance', 'codex']) assert.ok(name in report);
  assert.deepEqual(report.guided, report.guidance);
  assert.ok(report.providers.some(p => p.name === 'DASHSCOPE_API_KEY' && p.available));
  const r = JSON.parse(run('imagegen-route', '--json', '--assigned-model', marker).stdout);
  assert.ok(r.channels.some(ch => ch.id === 'alibaba-api'));
  assert.equal(run('imagegen-route', '--task', marker).status, 2);
});

test('带宿主前缀的模型保留原生优先权，已知外层厂商优先', () => {
  const report = { providers: [api('GEMINI_API_KEY')], codex };
  for (const name of ['local-codex-cli/gpt-5', 'local_codex_cli:gpt', 'host codex chat']) {
    const r = route(report, name);
    assert.equal(r.vendor, 'openai');
    assert.equal(r.recommended, 'codex');
    assert.equal(r.switchGuidance, '');
    assert.deepEqual(r.fallback, ['gemini-api', 'code']);
  }
  for (const name of ['local-antigravity/gemini-pro', 'opencode-go/gemini-4', 'host:gemini']) {
    const r = route(both, name);
    assert.equal(r.vendor, 'gemini');
    assert.equal(r.recommended, 'agy');
    assert.match(r.reason, /权益待确认/);
    assert.equal(r.switchGuidance, '');
    assert.equal(r.channels[0].agentConfirmed, false);
  }
  assert.equal(modelVendor('local-azure/OpenAI/gpt'), 'azure');
  assert.equal(modelVendor('gateway/Hugging Face/model'), 'hf');
  assert.equal(modelVendor('gateway/Stable Diffusion'), 'stability');
  assert.equal(modelVendor('host/unknown-image'), null);
});

test('自检确认的原生工具排在待确认来源之前，同值去重，当前已可用时不提示换模型', () => {
  const report = { codex, providers: [agy, api('GOOGLE_API_KEY')] };
  for (const name of ['codex', 'gemini']) {
    for (const model of ['DeepSeek', 'host/deepseek', '']) {
      const r = route(report, model, [name, name, 'mcp', 'mcp']);
      assert.equal(r.recommended, name + '-tool');
      assert.match(r.reason, /助手自检已确认/);
      assert.equal(r.channels[0].agentConfirmed, true);
      assert.equal(r.switchGuidance, '');
      assert.deepEqual(r.fallback, ['agy', 'gemini-api', 'codex', 'mcp', 'code']);
    }
  }
  const agents = ['gemini', 'codex'];
  assert.equal(route(report, 'local-codex-cli/gpt', agents).recommended, 'codex-tool');
  assert.equal(route(report, 'local-antigravity/gemini', agents).recommended, 'gemini-tool');
  assert.equal(route(report, 'local-codex-cli/gpt', ['gemini']).recommended, 'codex');
  assert.equal(route(report, 'local-antigravity/gemini', ['codex']).recommended, 'codex-tool');
});

test('接口同厂不提示切换，独立报告本机估计和本次目标', () => {
  for (const model of ['gpt-5', 'gpt-image-1', 'host/openai:gpt']) {
    const r = routeImage({ providers: [api('OPENAI_API_KEY')], qualityCeiling: 'medium' },
      { assignedModel: model, task: 'cover' });
    assert.match(r.switchGuidance, /当前厂商匹配/);
    assert.doesNotMatch(r.switchGuidance, /切到|可选 Codex/);
    assert.equal(r.qualityCeiling, 'medium');
    assert.equal(r.qualityTarget, '高档');
  }
  assert.equal(routeImage({}).qualityTarget, '代码排版');
});

test('直接调用时忽略畸形输入、无效任务和未确认工具', () => {
  const r = routeImage({ providers: [null], ports: {}, qualityCeiling: marker },
    { agentTools: null, task: marker, assignedModel: {} });
  assert.equal(r.task, 'general');
  assert.equal(r.fallbackToCode, true);
  assert.ok(r.steps.every(Boolean));
  assert.ok(!JSON.stringify(r).includes(marker));
  assert.equal(routeImage(null, null).recommended, 'code');
  assert.equal(routeImage({}, { agentTools: 'codex' }).recommended, 'code');
  assert.ok(routeImage(both, { task: '__proto__' }).steps.every(Boolean));
});

test('首个命令损坏后使用第二个命令，登录和特性检查仍使用同一路径', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'route-cli-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dirs = ['坏 命令', '好 命令'].map(name => path.join(root, name));
  const bins = dirs.map(dir => {
    fs.mkdirSync(dir);
    const bin = path.join(dir, process.platform === 'win32' ? 'codex.exe' : 'codex');
    fs.writeFileSync(bin, '');
    return bin;
  });
  // 不执行临时文件，不依赖系统负载、真实登录态或命令启动耗时。
  const calls = [];
  t.mock.method(childProcess, 'spawnSync', (bin, args, options) => {
    calls.push([bin, ...args]);
    assert.equal(options.env.OPENAI_API_KEY, undefined);
    assert.equal(options.env.DASHSCOPE_API_KEY, undefined);
    if (bin !== bins[1]) return { status: 1 };
    if (args[0] === 'features') return { status: 0, stdout: 'image_generation stable true' };
    if (args[0] === 'login') return { status: 0, stderr: 'Logged in using mock' };
    return { status: 0, stdout: 'codex' };
  });
  const previous = process.env.PATH;
  try {
    process.env.PATH = dirs.join(path.delimiter);
    assert.deepEqual(probeCodex(), codex);
  } finally {
    if (previous === undefined) delete process.env.PATH;
    else process.env.PATH = previous;
  }
  assert.deepEqual(calls, [
    [bins[0], '--version'], [bins[1], '--version'],
    [bins[1], 'features', 'list'], [bins[1], 'login', 'status'],
  ]);
});

test('多模型宿主不能替代模型厂商，未知模型不声称接口同厂', () => {
  const googleOnly = { providers: [api('GEMINI_API_KEY')] };
  for (const name of ['local-antigravity/claude-opus', 'local-antigravity/deepseek-v4',
    'antigravity:unknown', 'agy model', 'local_codex_cli/other-image']) {
    const r = route(googleOnly, name);
    assert.equal(r.vendor, null);
    assert.equal(r.recommended, 'gemini-api');
    assert.doesNotMatch(r.reason, /当前模型所属厂商/);
    assert.match(r.switchGuidance, /切到 Gemini/);
  }
  assert.equal(modelVendor('local-antigravity/gemini-pro'), 'gemini');
  assert.equal(modelVendor('local-antigravity/gpt-5'), 'openai');
  assert.equal(modelVendor('local-antigravity/qwen3'), 'alibaba');
  assert.equal(modelVendor('local-codex-cli/gpt-5'), 'openai');
  assert.equal(route(both, 'local-codex-cli/deepseek').recommended, 'agy');
  assert.equal(route(both, 'local-antigravity/claude', ['gemini', 'codex']).recommended, 'gemini-tool');
});
