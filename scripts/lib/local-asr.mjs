import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const engines = ['faster-whisper', 'whisperx', 'whisper'];
export const defaultModel = 'large-v3';
export const models = [defaultModel, 'small'];
const distributions = ['faster-whisper', 'whisperx', 'openai-whisper'];
const worker = fileURLToPath(new URL('./local-asr.py', import.meta.url));
const home = os.homedir();
const data = path.join(home, '.dsbot-hive', 'transcription');
const venv = path.join(data, 'venv');
const absolute = (p) => (p && path.isAbsolute(p) ? p : undefined);
const cache = absolute(process.env.XDG_CACHE_HOME) || path.join(home, '.cache');
const hub =
  absolute(process.env.HF_HUB_CACHE) ||
  absolute(process.env.HUGGINGFACE_HUB_CACHE) ||
  path.join(absolute(process.env.HF_HOME) || path.join(cache, 'huggingface'), 'hub');
const pt = path.join(cache, 'whisper');
const dirs = (process.env.PATH || '').split(path.delimiter).filter(absolute);
if (process.platform === 'darwin') {
  for (const d of [
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/opt/homebrew/opt/python@3.12/bin',
    '/usr/local/opt/python@3.12/bin',
  ])
    if (!dirs.includes(d)) dirs.push(d);
}
const win = process.platform === 'win32';
function file(p) {
  try {
    return fs.statSync(p, { throwIfNoEntry: false })?.isFile() === true;
  } catch {
    return false;
  }
}
export function interpreter(root, windows = win) {
  return windows ? path.win32.join(root, 'Scripts', 'python.exe') : path.posix.join(root, 'bin', 'python');
}

// No shell, no dotenv, no inherited service credentials or arbitrary Python paths.
export function childEnv(env, online = false) {
  const keep = [
    'HOME',
    'USERPROFILE',
    'APPDATA',
    'LOCALAPPDATA',
    'SYSTEMROOT',
    'WINDIR',
    'TMP',
    'TEMP',
    'TMPDIR',
    'LANG',
    'LC_ALL',
    'PROGRAMDATA',
    'PROGRAMFILES',
    'XDG_CACHE_HOME',
    'HF_HOME',
    'TORCH_HOME',
  ];
  const out = Object.fromEntries(Object.entries(env).filter(([k]) => keep.includes(k.toUpperCase())));
  if (online) {
    for (const k of ['SSL_CERT_FILE', 'REQUESTS_CA_BUNDLE']) if (absolute(env[k]) && file(env[k])) out[k] = env[k];
    for (const k of ['HTTP_PROXY', 'HTTPS_PROXY']) {
      if (!env[k]) continue;
      const proxy = new URL(env[k]);
      if (
        !['http:', 'https:'].includes(proxy.protocol) ||
        proxy.username ||
        proxy.password ||
        proxy.pathname !== '/' ||
        proxy.search ||
        proxy.hash
      )
        throw new Error('unsupported proxy');
      out[k] = proxy.origin;
    }
  }
  return {
    ...out,
    PATH: dirs.join(path.delimiter),
    HF_HUB_CACHE: hub,
    ASR_PT_CACHE: pt,
    HF_HUB_DISABLE_TELEMETRY: '1',
    HF_HUB_DISABLE_IMPLICIT_TOKEN: '1',
    PYANNOTE_METRICS_ENABLED: '0',
    HF_HUB_OFFLINE: online ? '0' : '1',
    TRANSFORMERS_OFFLINE: online ? '0' : '1',
    PYTHONUTF8: '1',
    PYTHONDONTWRITEBYTECODE: '1',
    PIP_NO_INPUT: '1',
    PIP_DISABLE_PIP_VERSION_CHECK: '1',
  };
}

function invokeRaw(bin, args, timeout = 4000, online = false, ffmpeg = '') {
  const result = spawnSync(bin, args, {
    cwd: home,
    windowsHide: true,
    timeout,
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
    env: { ...childEnv(process.env, online), ASR_FFMPEG: ffmpeg },
  });
  return {
    ok: result.status === 0 && !result.error,
    status: result.status,
    stdout: String(result.stdout || '').trim(),
    stderr: String(result.stderr || '').trim(),
    error: result.error || null,
  };
}

function invoke(bin, args, timeout = 4000, online = false, ffmpeg = '') {
  const res = invokeRaw(bin, args, timeout, online, ffmpeg);
  return res.ok ? res.stdout : null;
}

const metadata = `
import sys,json,importlib.metadata as m
def version(d):
 try: return m.version(d)
 except m.PackageNotFoundError: return None
print(json.dumps([sys.executable,sys.version.split()[0],sys.maxsize>2**32,[version(d) for d in sys.argv[1:]]]))
`;
function discover(python) {
  const found = [],
    seen = new Set();
  const inspect = (source, bin, args = []) => {
    if (!bin || seen.has(bin + args.join()) || /[\\/]WindowsApps[\\/]/i.test(bin) || !file(bin)) return;
    seen.add(bin + args.join());
    try {
      // Safe path (-P) keeps user site packages visible without adding cwd.
      const raw = invoke(bin, [...args, '-B', '-P', '-c', metadata, ...distributions]);
      const [exe, version, bits64, versions] = JSON.parse(raw);
      if (!absolute(exe) || !/^\d+\.\d+\.\d+$/.test(version) || !Array.isArray(versions)) return;
      if (found.some((p) => p.exe === exe)) return;
      found.push({
        source,
        exe,
        version,
        compatible: bits64 === true && /^3\.1[12]\./.test(version),
        packages: Object.fromEntries(
          engines.flatMap((e, i) =>
            versions[i] ? [[e, /^[\d.]+$/.test(versions[i]) ? versions[i] : '已安装']] : [],
          ),
        ),
      });
    } catch {
      /* Missing, old or broken interpreters are never selected. */
    }
  };
  if (python) {
    inspect('指定', python);
    return found;
  }
  inspect('底座', interpreter(venv));
  for (const root of new Set([cache, path.join(home, '.cache')])) {
    inspect('watch', interpreter(path.join(root, 'watch', 'whisperx-venv')));
  }
  for (const root of [process.env.VIRTUAL_ENV, process.env.CONDA_PREFIX].filter(absolute))
    inspect('当前环境', interpreter(root));
  for (const dir of new Set(dirs)) {
    if (win) for (const arg of ['-3.12', '-3.11']) inspect('系统', path.join(dir, 'py.exe'), [arg]);
    for (const cmd of ['python3.12', 'python3.11', 'python3', 'python'])
      inspect('系统', path.join(dir, win ? cmd + '.exe' : cmd));
  }
  return found;
}

export function cacheStatus(hubDir, ptDir, name) {
  const repo = path.join(hubDir, 'models--Systran--faster-whisper-' + name);
  const ref = path.join(repo, 'refs', 'main');
  let rev = '';
  if (file(ref) && fs.statSync(ref).size <= 100) rev = fs.readFileSync(ref, 'utf8').trim();
  const snapshot = path.join(repo, 'snapshots', rev);
  // Reject empty files, interrupted downloads and placeholder caches before importing a model.
  const substantial = (p) =>
    file(p) && fs.statSync(p).size >= (name === defaultModel ? 2_000_000_000 : 300_000_000);
  const jsonFile = (fname) => {
    const p = path.join(snapshot, fname);
    if (!file(p) || fs.statSync(p).size > 16 * 1024 * 1024) return false;
    try {
      const value = JSON.parse(fs.readFileSync(p, 'utf8'));
      return !!value && typeof value === 'object' && Object.keys(value).length > 0;
    } catch {
      return false;
    }
  };
  const ct2 =
    /^[a-f0-9]{40}$/.test(rev) &&
    substantial(path.join(snapshot, 'model.bin')) &&
    ['tokenizer.json', 'config.json'].every(jsonFile);
  return { 'faster-whisper': ct2, whisperx: ct2, whisper: substantial(path.join(ptDir, name + '.pt')) };
}
function free(dir) {
  while (!fs.existsSync(dir) && dir !== path.dirname(dir)) dir = path.dirname(dir);
  try {
    const s = fs.statfsSync(dir);
    return Math.floor(((s.bavail * s.bsize) / 2 ** 30) * 10) / 10;
  } catch {
    return null;
  }
}

export function minDiskForTier(large = true, diskTier = 'cold_download') {
  if (diskTier === 'ready_offline') return 0.5;
  if (diskTier === 'model_cached_venv_needed') return 1.5;
  return large ? 8 : 5;
}

export function hardware({ platform, arch, cores, ram, disk }, large = true, diskTier = 'cold_download') {
  const issues = [],
    minRam = large ? 16 : 8,
    minDisk = minDiskForTier(large, diskTier);
  if (!['darwin', 'win32', 'linux'].includes(platform) || !['arm64', 'x64'].includes(arch))
    issues.push('需要受支持的 64 位系统和处理器');
  if (!(cores >= 2)) issues.push('需要至少 2 个逻辑核');
  if (!(ram >= minRam)) issues.push('需要内存至少 ' + minRam + ' GiB');
  if (!Number.isFinite(disk)) issues.push('无法确认可用磁盘空间');
  else if (disk < minDisk) issues.push('需要可用磁盘至少 ' + minDisk + ' GiB');
  return issues;
}

export function decide(machine, environments, cached, ffmpeg, engine = 'auto', model = defaultModel) {
  const compatible = environments.filter((p) => p.compatible);
  const choices = (engine === 'auto' ? engines : [engine]).flatMap((e) =>
    compatible.filter((p) => p.packages[e]).map((p) => ({ engine: e, python: p, cached: !!cached[e] })),
  );
  choices.sort((a, b) => Number(b.cached) - Number(a.cached));
  const fallbackEngine = engine === 'auto' ? 'faster-whisper' : engine;
  const selected = choices[0] || {
    engine: fallbackEngine,
    python: compatible[0],
    cached: !!cached[fallbackEngine],
  };
  const installed = Boolean(selected.python?.packages[selected.engine]);
  const modelCached = Boolean(cached[selected.engine]);
  const diskTier =
    installed && modelCached
      ? 'ready_offline'
      : !installed && modelCached
        ? 'model_cached_venv_needed'
        : 'cold_download';

  const issues = hardware(machine, model === 'large-v3', diskTier);
  if (!compatible.length) issues.push('请安装 64 位 Python 3.11 或 3.12，或指定已有解释器');
  if (!ffmpeg) issues.push('请安装 FFmpeg 并确认 ffmpeg -version 可用');
  if (!installed && selected.engine === 'whisperx') {
    issues.push('当前环境未安装可选旧引擎 whisperx；请改用默认 --engine faster-whisper（或 --engine auto）直接运行');
  } else if (!installed && selected.engine !== 'faster-whisper') {
    issues.push('指定引擎未安装，请改用自动选择或指定已有环境');
  }
  const eligible = !issues.length;
  return {
    selected,
    choices,
    issues,
    eligible,
    installed,
    diskTier,
    readyToTry: eligible && installed && !!selected.cached,
  };
}

export function inspectLocal({ python, engine = 'auto', model = defaultModel } = {}) {
  const environments = discover(python);
  const ffmpeg = dirs
    .map((d) => path.join(d, win ? 'ffmpeg.exe' : 'ffmpeg'))
    .find((bin) => file(bin) && invoke(bin, ['-version'])?.startsWith('ffmpeg version'));
  const caches = Object.fromEntries(models.map((m) => [m, cacheStatus(hub, pt, m)]));
  const machine = {
    platform: process.platform,
    arch: process.arch,
    cores: os.cpus().length,
    ram: Math.floor((os.totalmem() / 2 ** 30) * 10) / 10,
    disk: free(data),
  };
  const plan = decide(machine, environments, caches[model], ffmpeg, engine, model);
  const cacheDisk = free(plan.selected.engine === 'whisper' ? pt : hub);
  machine.disk = cacheDisk === null || machine.disk === null ? null : Math.min(cacheDisk, machine.disk);
  const final = decide(machine, environments, caches[model], ffmpeg, engine, model);
  const { eligible, installed, issues, readyToTry, selected, diskTier } = final;
  const detail =
    model === defaultModel
      ? '默认 large-v3 模型约 2.9 GB，硬件门槛更高，需至少 16 GiB 内存和 8 GiB 可用磁盘（已有缓存仅需 0.5 GiB）。'
      : '本次使用可选的 small。';
  const guidance =
    detail +
    (!eligible
      ? '默认关闭。' + issues.join('。') + '。可继续用字幕、抽帧或手工听审。'
      : readyToTry
        ? '已发现缓存，默认按需启用（首选 MIT faster-whisper），请用短片实测。'
        : '等待授权。' +
          (installed ? '复用已有环境并预热模型。' : '创建独立环境并安装 MIT faster-whisper，依赖需另占空间。') +
          (model === 'small' ? '首次完整下载约 1.5 GB，部分平台更多。' : '') +
          '见分册 29。');
  const report = {
    machine,
    ffmpeg: !!ffmpeg,
    python: environments.map(({ exe, ...safe }) => safe),
    caches,
    model,
    engine: selected.engine,
    source: selected.python?.source || null,
    diskTier,
    eligible,
    installed,
    readyToTry,
    issues,
    guidance,
    nextAction: !eligible ? 'skip' : readyToTry ? 'try-offline' : 'ask',
  };
  return { report, plan: final, ffmpeg };
}
export function probeLocal() {
  try {
    return inspectLocal().report;
  } catch {
    return {
      eligible: false,
      readyToTry: false,
      guidance: '探测失败，默认关闭。请检查用户目录和缓存读取权限，见分册 29。',
    };
  }
}

function privateDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { mode: 0o700 });
  if (!fs.lstatSync(dir).isDirectory()) throw new Error('unsafe directory');
}
function prepare() {
  privateDir(path.dirname(data));
  privateDir(data);
}
export function installSteps(platform, src, root) {
  const dest = interpreter(root, platform === 'win32');
  const pip = ['-I', '-m', 'pip', '--isolated', 'install', '--no-input', '--no-cache-dir', '--only-binary=:all:'];
  return [
    [src, ['-I', '-m', 'venv', root]],
    [dest, [...pip, 'faster-whisper==1.2.1']],
  ];
}

function install(python) {
  prepare();
  const marker = path.join(venv, '.hive-managed');
  if (!fs.existsSync(venv)) {
    privateDir(venv);
    fs.writeFileSync(marker, '1', { flag: 'wx', mode: 0o600 });
  }
  if (!fs.lstatSync(venv).isDirectory() || !fs.lstatSync(marker).isFile()) return null;
  for (const [bin, args] of installSteps(process.platform, python.exe, venv)) {
    if (invoke(bin, args, 1200000, true) === null) return null;
  }
  return { source: '底座', exe: interpreter(venv) };
}

export function mapAsrErrorToGuidance(asrError, engine) {
  const kind = String(asrError?.kind || '');
  if (engine === 'whisperx') {
    if (kind === 'ImportError' || kind === 'ModuleNotFoundError') {
      return '当前环境未安装可选旧引擎 whisperx；请改用默认 --engine faster-whisper（或 --engine auto）直接运行。';
    }
    if (kind === 'FileNotFoundError' || kind === 'OSError' || kind === 'PermissionError') {
      return 'whisperx 本地分段资源缺失或离线受限（推理期严禁联网下载）；请改用默认 --engine faster-whisper（或 --engine auto）离线运行。';
    }
  }
  if (kind === 'ImportError' || kind === 'ModuleNotFoundError') {
    return `当前环境未安装 ${engine} 依赖；请改用默认 --engine faster-whisper（或 --engine auto）直接运行。`;
  }
  if (kind === 'PermissionError') {
    return '离线推理阶段严禁联网下载；请确认模型与依赖已完整缓存在本机后重试。';
  }
  return null;
}

export function parseWorkerOutput(stdout, engine, wordTimestamps = false) {
  const lines = String(stdout || '').split(/\r?\n/);
  const errLine = lines.findLast((s) => s.startsWith('ASR_ERROR='));
  if (errLine) {
    try {
      const parsedErr = JSON.parse(errLine.slice('ASR_ERROR='.length));
      return {
        ok: false,
        asrError: parsedErr,
        guidance: mapAsrErrorToGuidance(parsedErr, engine),
      };
    } catch {
      return { ok: false, asrError: { kind: 'UnknownError', message: '' }, guidance: null };
    }
  }
  const payloadLine = lines.findLast((s) => s.startsWith('ASR_RESULT='));
  if (!payloadLine) return null;
  try {
    const parsed = JSON.parse(payloadLine.slice('ASR_RESULT='.length));
    const rows = Array.isArray(parsed) ? parsed : parsed?.segments;
    const detectedLanguage = Array.isArray(parsed) ? null : (parsed?.detectedLanguage ?? null);
    const languageProbability = Array.isArray(parsed) ? null : (parsed?.languageProbability ?? null);
    if (
      !Array.isArray(rows) ||
      !rows.every(
        (s) =>
          Number.isFinite(s.start) &&
          s.start >= 0 &&
          Number.isFinite(s.end) &&
          s.end > s.start &&
          s.end <= 1800.001 &&
          typeof s.text === 'string' &&
          s.text.trim(),
      )
    )
      return null;

    const segments = rows.map((row, idx) => {
      const start = Math.round(Number(row.start) * 1000) / 1000;
      const end = Math.round(Number(row.end) * 1000) / 1000;
      const text = row.text.trim();
      if (!wordTimestamps) {
        return { start, end, text };
      }
      const rawWords = Array.isArray(row.words) ? row.words : [];
      const words = rawWords
        .filter((w) => w && typeof w.w === 'string' && w.w.trim() && Number.isFinite(w.start) && Number.isFinite(w.end))
        .map((w) => {
          const ws = Math.round(Math.max(0, Number(w.start)) * 1000) / 1000;
          const we = Math.round(Math.max(ws, Number(w.end)) * 1000) / 1000;
          const item = { w: w.w.trim(), start: ws, end: we };
          if (typeof w.probability === 'number' && Number.isFinite(w.probability)) {
            item.probability = Math.round(Math.max(0, Math.min(1, w.probability)) * 10000) / 10000;
          }
          return item;
        });
      return {
        id: typeof row.id === 'string' && row.id.trim() ? row.id.trim() : `seg_${String(idx + 1).padStart(4, '0')}`,
        start,
        end,
        text,
        words,
      };
    });
    return { ok: true, segments, detectedLanguage, languageProbability };
  } catch {
    return null;
  }
}

export function recognize(choice, opts, ffmpeg, action, workerOverride = worker) {
  const args = [
    '-B',
    '-P',
    workerOverride,
    choice.engine,
    opts.model,
    opts.language,
    action,
    opts.wordTimestamps ? '1' : '0',
  ];
  if (action === 'run') args.push(path.resolve(opts.input));
  const raw = invokeRaw(choice.python.exe, args, 3600000, action === 'download', ffmpeg);
  // 即使子进程非 0 退出，也必须先解析 stdout 中的 ASR_ERROR= 以给出精确受控中文 guidance
  const parsed = parseWorkerOutput(raw.stdout, choice.engine, Boolean(opts.wordTimestamps));
  if (parsed && parsed.ok === false) {
    return parsed;
  }
  if (!raw.ok || !parsed) return null;
  return parsed;
}

const WIN_RESERVED_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const DARWIN_SYSTEM_SYMLINKS = new Set(['/tmp', '/var', '/etc']);

function resolveRealThroughExistingAncestor(absPath, platform = process.platform) {
  const resolved = path.resolve(absPath);
  const parsedRoot = path.parse(resolved).root;
  const tail = [];
  let cur = resolved;
  while (true) {
    const st = fs.lstatSync(cur, { throwIfNoEntry: false });
    if (st) break;
    const parent = path.dirname(cur);
    if (parent === cur) break;
    tail.unshift(path.basename(cur));
    cur = parent;
  }
  let check = cur;
  while (check && check !== parsedRoot) {
    const st = fs.lstatSync(check, { throwIfNoEntry: false });
    if (st && st.isSymbolicLink()) {
      const isMacSysLink = platform === 'darwin' && DARWIN_SYSTEM_SYMLINKS.has(check);
      if (!isMacSysLink) {
        return { symlinkAncestor: check, realPath: null };
      }
    }
    const parent = path.dirname(check);
    if (parent === check) break;
    check = parent;
  }
  let realBase = cur;
  try {
    realBase = fs.realpathSync(cur);
  } catch {
    realBase = cur;
  }
  return {
    symlinkAncestor: null,
    realPath: tail.length > 0 ? path.join(realBase, ...tail) : realBase,
  };
}

function isSameOrInsideDir(dirPath, candidatePath, platform = process.platform) {
  const norm = (p) => (platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  const a = norm(dirPath);
  const b = norm(candidatePath);
  if (a === b) return true;
  const rel = path.relative(a, b);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

export function assertSafeOutPath(outPath, inputPath) {
  if (!outPath || typeof outPath !== 'string') throw new Error('bad out');
  if (/^(?:[a-z]+:\/\/|[\\/]{2})/i.test(outPath)) throw new Error('unsafe url/unc');
  if (/[\x00-\x1f\x7f]/.test(outPath)) throw new Error('control char');
  const norm = outPath.replace(/\\/g, '/');
  const parts = norm.split('/').filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    const seg = parts[i];
    if (i === 0 && /^[A-Za-z]:$/.test(seg)) continue;
    if (seg === '.' || seg === '..') continue;
    if (seg.includes(':') || /[. ]$/.test(seg) || WIN_RESERVED_RE.test(seg)) throw new Error('unsafe segment');
  }
  const absOut = path.resolve(outPath);
  const absIn = path.resolve(inputPath);
  const inReal = fs.realpathSync(absIn);
  // 向上扫描最深已存在祖先直至根，封死任意层级符号链接目录写穿禁区
  const anc = resolveRealThroughExistingAncestor(absOut);
  if (anc.symlinkAncestor) throw new Error('unsafe out: symlink ancestor');
  const realOut = anc.realPath || absOut;
  const stOut = fs.lstatSync(absOut, { throwIfNoEntry: false });
  if (stOut && (stOut.isSymbolicLink() || stOut.isDirectory())) throw new Error('unsafe out target');
  const normCmp = (p) => (process.platform === 'win32' ? p.toLowerCase() : p);
  if (normCmp(realOut) === normCmp(inReal)) throw new Error('same in out');
  const skillRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const realSkill = resolveRealThroughExistingAncestor(skillRoot).realPath || skillRoot;
  if (isSameOrInsideDir(realSkill, realOut)) throw new Error('unsafe out: inside skill root');
  const parent = path.dirname(absOut);
  if (!fs.lstatSync(parent, { throwIfNoEntry: false })) fs.mkdirSync(parent, { recursive: true });
  return absOut;
}

function writeOutAtomic(absOut, payload) {
  const dir = path.dirname(absOut);
  const tmp = path.join(dir, `.asr-out-${process.pid}-${crypto.randomBytes(4).toString('hex')}.tmp`);
  try {
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, absOut);
  } catch (e) {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      /* ignore */
    }
    throw e;
  }
}

export function execute(opts, context, deps = {}) {
  const { report, plan, ffmpeg } = context;
  const fail = (guidance) => ({ ...report, ok: false, enabled: false, guidance });
  if (opts.action === 'probe') return { ...report, ok: true };

  // 显式组合 --engine whisperx 与 --word-timestamps 或 --language auto → Node 层直接拦截
  if (opts.engine === 'whisperx' && (opts.wordTimestamps || opts.language === 'auto')) {
    return fail(
      'whisperx 旧回退引擎不支持 --word-timestamps 或 --language auto；请改用默认 --engine faster-whisper（或 --engine auto）。',
    );
  }

  // 当显式指定 --engine whisperx 且当前指定解释器可运行但未安装 whisperx 时，直接给出精确受控中文提示
  if (opts.engine === 'whisperx' && !plan.installed && plan.selected.python) {
    return fail('当前环境未安装可选旧引擎 whisperx；请改用默认 --engine faster-whisper（或 --engine auto）直接运行。');
  }

  if (!plan.eligible) return fail(report.guidance);
  const large = opts.model === defaultModel;
  const run = opts.action === 'run';
  if (!plan.readyToTry && (run || !opts.yes)) return fail(report.guidance + '获得下载许可后再执行 setup --yes。');

  let safeAbsOut = null;
  if (run && opts.out) {
    try {
      safeAbsOut = assertSafeOutPath(opts.out, opts.input);
    } catch {
      return fail('输出路径不合规、存在符号链接或与输入媒体相同，请更换为普通本地 JSON 文件路径。');
    }
  }

  let candidates = plan.choices.filter((c) => c.cached);
  let action = run ? 'run' : 'warm';
  if (!plan.readyToTry) {
    deps.notice?.(
      large
        ? '为本地转写准备 large-v3，模型约 2.9 GB，依赖需另占空间。'
        : '为本地转写准备 small，首次完整下载约 1.5 GB，部分平台更多。',
    );
    action = 'download';
    let choice = plan.selected;
    if (!plan.installed) {
      let python;
      try {
        python = (deps.install || install)(choice.python);
      } catch {
        /* report a controlled error below */
      }
      if (!python) return fail('安装失败。检查网络、写入权限、Python 虚拟环境组件和平台兼容性，按分册 29 重试。');
      choice = { ...choice, python };
    }
    candidates = [choice];
  }

  let lastGuidance = null;
  for (const c of candidates) {
    let recOut;
    try {
      recOut = (deps.recognize || recognize)(c, opts, ffmpeg, action);
    } catch {
      return fail('请检查网络代理、证书和写入权限，按分册 29 处理。');
    }
    if (!recOut) continue;
    if (!Array.isArray(recOut) && recOut.ok === false) {
      if (recOut.guidance) lastGuidance = recOut.guidance;
      continue;
    }
    const segments = Array.isArray(recOut) ? recOut : recOut.segments;
    const detectedLanguage = Array.isArray(recOut) ? null : (recOut.detectedLanguage ?? null);
    const languageProbability = Array.isArray(recOut) ? null : (recOut.languageProbability ?? null);
    if (!Array.isArray(segments)) continue;
    if (run && !segments.length) return fail('未识别到有效语音，请检查音轨和语言，换一段清晰口播重试。');

    if (run && safeAbsOut) {
      const outSegments = segments.map((seg, idx) => {
        const base = {
          id: typeof seg.id === 'string' && seg.id.trim() ? seg.id.trim() : `seg_${String(idx + 1).padStart(4, '0')}`,
          start: Math.round(Number(seg.start) * 1000) / 1000,
          end: Math.round(Number(seg.end) * 1000) / 1000,
          text: String(seg.text || '').trim(),
        };
        if (opts.wordTimestamps && Array.isArray(seg.words)) {
          base.words = seg.words;
        }
        return base;
      });
      const outPayload = {
        schemaVersion: 1,
        task: 'transcribe',
        translateToEn: false,
        timeUnit: 'seconds',
        engine: c.engine,
        model: opts.model,
        language: opts.language,
        detectedLanguage: detectedLanguage || (opts.language === 'auto' ? null : opts.language),
        segments: outSegments,
      };
      try {
        writeOutAtomic(safeAbsOut, outPayload);
      } catch {
        return fail('写出 --out JSON 失败，请检查目标目录写入权限。');
      }
    }

    return {
      ok: true,
      enabled: true,
      verified: run,
      engine: c.engine,
      source: c.python.source,
      model: opts.model,
      language: opts.language,
      ...(detectedLanguage ? { detectedLanguage } : {}),
      ...(languageProbability !== null && languageProbability !== undefined ? { languageProbability } : {}),
      ...(run ? { segments } : {}),
      ...(safeAbsOut ? { outPath: safeAbsOut } : {}),
      guidance:
        '本地转写已开启，' +
        c.engine +
        ' / ' +
        opts.model +
        (large ? '（模型约 2.9 GB）。' : '（首次完整安装约 1.5 GB，依平台而异）。') +
        (run ? '已识别语音，请对照原声检查错字。' : '预热成功，请用清晰短片验证。'),
    };
  }
  if (lastGuidance) return fail(lastGuidance);
  return fail(
    action === 'download'
      ? '模型预热失败。请核对网络、许可、磁盘和依赖，再按分册 29 重试。'
      : run
        ? '本地转写失败。请检查音轨、时长（上限 30 分钟）、依赖及模型缓存。'
        : '离线加载失败。请按分册 29 切换到独立缓存，获准后重新下载。',
  );
}
