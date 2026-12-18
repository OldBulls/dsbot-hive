import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { childEnv, interpreter, probeLocal } from './local-asr.mjs';
import { localBins } from './local-cli-paths.mjs';

const worker = fileURLToPath(new URL('./video-ocr.py', import.meta.url));
const label = 'rapidocr-onnxruntime==1.4.4';
const messages = {
  ready: '画面文字识别可用。',
  consent: '本次未执行安装。请先确认下载识别库、运行依赖和随包模型，授权后再运行 node scripts/video-deps.mjs ocr setup --yes。',
  missing: '未安装可选 OCR。需要时查看分册 38，经同意再安装，不影响已有字幕和画面审看。',
  uv: '请先安装 uv 并重新打开终端。',
  python: '需要本机已有的 64 位 Python 3.11 或 3.12，不会代装解释器。',
  directory: '无法安全使用专用目录。请检查权限，保留原目录并按分册 38 排查。',
  install: '安装未完成。请检查网络、证书、空间及平台有无兼容的二进制包，见分册 38。',
  environment: '识别环境不可用。请核对解释器、运行库和包版本，见分册 38。',
  timeout: '首次加载或识别超时。请减少图片并单独预热后复检，不能据此判断未安装。',
  model: '模型加载或推理失败。请检查模型文件和可用内存，再单独预热。',
  sample: '识别样本未通过。请核对运行库及模型，暂用人工审看。',
  image: '图片不可读、格式不支持或过大。请用本地 PNG、JPEG 或 WebP，每张最多 2500 万像素。',
  output: '识别结果过大，请分批处理或裁小图片。',
};
function report(status, extra = {}) {
  return { ok: status === 'ready', status, guidance: messages[status], ...extra };
}
function invoke(bin, args, timeout, env) {
  return spawnSync(bin, args, {
    cwd: os.homedir(), encoding: 'utf8', windowsHide: true, timeout,
    killSignal: 'SIGKILL', maxBuffer: 8 * 1024 * 1024, env,
  });
}
function isLocal(file) {
  return path.isAbsolute(file) && !/^[\\/]{2}/.test(file);
}
function command(name) {
  return localBins()(name).find(({ file }) =>
    isLocal(file) && (process.platform !== 'win32' || /\.exe$/i.test(file)))?.file;
}

export function sample(python, files, run = invoke) {
  const timeoutMs = 60_000 + 15_000 * Math.max(1, files.length);
  const start = performance.now();
  // Set before the runtime is imported, including on its first cold start.
  const env = { ...childEnv(process.env), ORT_DISABLE_TELEMETRY: '1', OPENCV_OPENCL_RUNTIME: 'disabled' };
  const proc = run(python, ['-I', '-B', '-X', 'utf8', worker, ...files], timeoutMs, env);
  const result = (status, extra) => report(status, {
    timeoutMs, elapsedMs: Math.round(performance.now() - start), ...extra,
  });
  if (proc.error?.code === 'ETIMEDOUT') return result('timeout');
  if (proc.error?.code === 'ENOBUFS') return result('output');
  if (proc.error || proc.status !== 0) return result('environment');
  try {
    const { status, images, index } = JSON.parse(proc.stdout);
    if (status === 'ready' && !files.length) return result(status);
    if (status === 'ready' && Array.isArray(images) && images.length === files.length &&
        images.every((v, i) => v.index === i + 1 && Array.isArray(v.lines) && v.lines.every(s => typeof s === 'string')))
      return result(status, { images });
    if (status === 'image') return result(status, { index });
    if (['environment', 'python', 'model', 'missing', 'sample'].includes(status)) return result(status);
  } catch { /* Do not echo arbitrary process output. */ }
  return result('environment');
}

function install(root, python) {
  const uv = command('uv');
  if (!uv) return report('uv');
  let env;
  try {
    env = { ...childEnv(process.env, true), UV_PYTHON_DOWNLOADS: 'never' };
  } catch { return report('install'); }
  const args = ['--no-config', '--no-python-downloads'];
  const found = invoke(uv, [...args, '--offline', 'python', 'find', '>=3.11,<3.13'], 30_000, env);
  if (found.status !== 0 || !isLocal(found.stdout.trim())) return report('python');
  const version = invoke(found.stdout.trim(), ['-I', '-B', '-S', '-c',
    'import sys; print(sys.version_info[:2] in ((3,11),(3,12)) and sys.maxsize > 2**32)'], 15_000, childEnv(process.env));
  if (version.status !== 0 || version.stdout.trim() !== 'True') return report('python');
  // Reserve a new private directory. Never let uv replace a pre-existing environment.
  try {
    fs.mkdirSync(root, { mode: 0o700 });
  } catch { return report('directory'); }
  const create = invoke(uv, [...args, '--offline', 'venv', '--python', found.stdout.trim(), root], 90_000, env);
  if (create.status !== 0 || !fs.existsSync(python)) return report('environment');
  const pip = invoke(uv, [...args, 'pip', 'install', '--python', python, '--only-binary', ':all:',
    '--default-index', 'https://pypi.org/simple', label], 900_000, env);
  if (pip.status !== 0) return report('install');
  return sample(python, []);
}

export function ocr(action, files = [], yes = false) {
  if (action === 'setup' && !yes) return report('consent');
  if (!fs.statSync(worker, { throwIfNoEntry: false })?.isFile()) return report('environment');
  const inputs = [];
  for (const [i, name] of files.entries()) {
    try {
      const file = path.resolve(name);
      if (/^(?:[\\/]{2}|[a-z]+:\/\/)/i.test(name) || !isLocal(file) ||
          !/\.(png|jpe?g|webp)$/i.test(file) || !fs.statSync(file).isFile() || !isLocal(fs.realpathSync(file)))
        return report('image', { index: i + 1 });
      inputs.push(file);
    } catch { return report('image', { index: i + 1 }); }
  }
  const base = path.join(os.homedir(), '.dsbot-hive');
  const root = path.join(base, 'video-ocr');
  const python = interpreter(root);
  try {
    for (const dir of [base, root]) {
      const info = fs.lstatSync(dir, { throwIfNoEntry: false });
      if (info && !info.isDirectory()) return report('directory');
      if (!info) {
        if (action !== 'setup') return report('missing');
        if (dir === root) return install(root, python);
        fs.mkdirSync(base, { mode: 0o700 });
      }
    }
    if (!fs.statSync(path.join(root, 'pyvenv.cfg'), { throwIfNoEntry: false })?.isFile() ||
        !fs.statSync(python, { throwIfNoEntry: false })?.isFile()) return report('environment');
    const result = sample(python, inputs);
    // A venv without the package is an incomplete installation. Never overwrite it.
    return result.status === 'missing' ? report('environment') : result;
  } catch { return report('directory'); }
}

export function checkVideo(action, { probe = probeLocal, find = command, run = invoke, recognize = ocr } = {}) {
  const asr = probe();
  const ffmpeg = !!asr.ffmpeg;
  const bin = find('ffprobe');
  const proc = bin && run(bin, ['-version'], 10_000, childEnv(process.env));
  const ffprobe = !!proc && proc.status === 0 && proc.stdout.startsWith('ffprobe version');
  const tool = (name, ok) => ({ ok, guidance: ok ? '可用。' : '未找到或无法运行。请安装完整 FFmpeg 并验证 ' + name + ' -version。' });
  const transcription = {
    ok: !!asr.readyToTry, verified: false, engine: asr.engine, model: asr.model, guidance: asr.guidance +
      (asr.readyToTry ? '' : ' 运行 node scripts/local-transcribe.mjs probe，按分册 29 处理。'),
  };
  return {
    action, ok: ffmpeg && ffprobe && transcription.ok,
    checks: { ffmpeg: tool('ffmpeg', ffmpeg), ffprobe: tool('ffprobe', ffprobe),
      transcription, ocr: { ...recognize('probe'), optional: true } },
  };
}
