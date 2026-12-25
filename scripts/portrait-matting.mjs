#!/usr/bin/env node
/**
 * dsbot-hive 2.17.0: 外置可选人像抠像主 CLI（零随包权重、零静默联网、100% 商用合规）
 *
 * 子命令：
 *   probe   纯只读零写入环境、FFmpeg >= 5.1 编解码器与模型清单探测（恒退 0）
 *   setup   经用户显式 --yes 授权后创建私密 Python venv 并下载/导入校验权重
 *   warm    纯离线私密权限复核与内存合成样本真推理预热
 *   video   口播视频流式人像抠像（绿幕零模型 chromakey / MODNet 流式防抖）
 *   image   静态图片高精度人像抠像（BiRefNet_lite / MODNet，免 ffmpeg）
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { privateStatus } from './lib/private-fs.mjs';
import {
  EXIT_BAD_ARGS,
  EXIT_FFMPEG_MISSING,
  EXIT_GATE_FAIL,
  EXIT_OK,
  MODELS_LOCK_PATH,
  VENV_LOCK_PATH,
  WORKER_SCRIPT_PATH,
  acquireSetupLock,
  assertSafePrivateTree,
  defaultMattingHome,
  ensureAndVerifyPrivatePath,
  ensureMattingVenv,
  findCompatiblePython,
  inspectInstalledVenv,
  makeMattingError,
  probeHardware,
  probeMediaTools,
  releaseSetupLock,
  validateSafePath,
} from './lib/matting/env-and-venv.mjs';
import {
  MIRROR_KEYS,
  downloadModelWithMirrors,
  importLocalModelFile,
  inspectModelStatus,
  loadModelsLock,
} from './lib/matting/model-store.mjs';
import {
  assertFfmpegSupportsFormat,
  normalizeKeyColor,
  probeVideoStream,
  runChromakeyVideo,
} from './lib/matting/ffmpeg-chromakey.mjs';
import {
  runImageMatting,
  runModnetVideoPipeline,
  runWarmWorker,
} from './lib/matting/runner.mjs';

export const PROBE_ALLOWED_FLAGS = new Set(['home', 'python', 'ffmpeg-bin', 'ffprobe-bin', 'json', 'help', 'h']);
export const SETUP_ALLOWED_FLAGS = new Set(['yes', 'models', 'mirror', 'model-file', 'pip-index', 'python', 'home', 'timeout-ms', 'force', 'json', 'help', 'h']);
export const WARM_ALLOWED_FLAGS = new Set(['models', 'provider', 'home', 'timeout-ms', 'json', 'help', 'h']);
export const VIDEO_ALLOWED_FLAGS = new Set([
  'input', 'out', 'engine', 'format', 'key-color', 'key-mode', 'similarity', 'blend',
  'no-despill', 'infer-size', 'temporal-ema', 'guided-radius', 'provider',
  'max-duration-sec', 'timeout-ms', 'home', 'ffmpeg-bin', 'ffprobe-bin', 'overwrite', 'json', 'help', 'h',
]);
export const IMAGE_ALLOWED_FLAGS = new Set([
  'input', 'out', 'mask-out', 'model', 'infer-size', 'guided-radius', 'provider',
  'timeout-ms', 'home', 'overwrite', 'json', 'help', 'h',
]);

const SUBCOMMAND_FLAGS = {
  probe: { allowed: PROBE_ALLOWED_FLAGS, bools: new Set(['json', 'help', 'h']) },
  setup: { allowed: SETUP_ALLOWED_FLAGS, bools: new Set(['yes', 'force', 'json', 'help', 'h']) },
  warm: { allowed: WARM_ALLOWED_FLAGS, bools: new Set(['json', 'help', 'h']) },
  video: { allowed: VIDEO_ALLOWED_FLAGS, bools: new Set(['no-despill', 'overwrite', 'json', 'help', 'h']) },
  image: { allowed: IMAGE_ALLOWED_FLAGS, bools: new Set(['overwrite', 'json', 'help', 'h']) },
};

function parsePositiveInt(val, name, defaultVal, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (val === undefined || val === null || val === '') return defaultVal;
  const s = String(val).trim();
  if (!/^\d+$/.test(s)) {
    throw makeMattingError('MATTING_BAD_ARGS', `参数 --${name} 必须为整数（实际：${val}）`, EXIT_BAD_ARGS);
  }
  const n = Number(s);
  if (!Number.isSafeInteger(n) || n < min || n > max) {
    throw makeMattingError('MATTING_BAD_ARGS', `参数 --${name} 超出范围 [${min}, ${max}]（实际：${val}）`, EXIT_BAD_ARGS);
  }
  return n;
}

function parseRangeNumber(val, name, defaultVal, { min = -Infinity, max = Infinity, exclusiveMin = false } = {}) {
  if (val === undefined || val === null || val === '') return defaultVal;
  const n = Number(val);
  if (!Number.isFinite(n) || (exclusiveMin ? n <= min : n < min) || n > max) {
    throw makeMattingError('MATTING_BAD_ARGS', `参数 --${name} 非法或越界（实际：${val}）`, EXIT_BAD_ARGS);
  }
  return n;
}

export function parseAndValidateCli(argv) {
  const sub = argv[0];
  if (!sub || sub === '--help' || sub === '-h') {
    return { action: 'help', flags: { help: true } };
  }
  const spec = SUBCOMMAND_FLAGS[sub];
  if (!spec) {
    throw makeMattingError('MATTING_BAD_ARGS', `未知子命令 "${sub}"，允许：probe | setup | warm | video | image`, EXIT_BAD_ARGS);
  }

  const rest = argv.slice(1);
  // 先扫描未知参数，确保无取值未知 --flag 也精确返回 MATTING_UNKNOWN_FLAG
  for (const tok of rest) {
    if (tok === '--') break;
    if (tok.startsWith('--') && tok.length > 2) {
      const eq = tok.indexOf('=');
      const name = eq === -1 ? tok.slice(2) : tok.slice(2, eq);
      if (!spec.allowed.has(name)) {
        throw makeMattingError('MATTING_UNKNOWN_FLAG', `子命令 ${sub} 不支持参数 --${name}`, EXIT_BAD_ARGS);
      }
    } else if (tok === '-h') {
      continue;
    } else if (tok.startsWith('-')) {
      throw makeMattingError('MATTING_UNKNOWN_FLAG', `子命令 ${sub} 不支持短参数 ${tok}`, EXIT_BAD_ARGS);
    }
  }

  const flags = {};
  for (let i = 0; i < rest.length; i++) {
    const tok = rest[i];
    if (tok === '-h' || tok === '--help') {
      flags.help = true;
      continue;
    }
    if (!tok.startsWith('--')) {
      throw makeMattingError('MATTING_BAD_ARGS', `子命令 ${sub} 不接受裸位置参数 "${tok}"`, EXIT_BAD_ARGS);
    }
    const eq = tok.indexOf('=');
    if (eq !== -1) {
      const name = tok.slice(2, eq);
      const val = tok.slice(eq + 1);
      flags[name] = spec.bools.has(name) ? (val === 'true' || val === '1') : val;
    } else {
      const name = tok.slice(2);
      if (spec.bools.has(name)) {
        flags[name] = true;
      } else {
        if (i + 1 >= rest.length || rest[i + 1].startsWith('--')) {
          throw makeMattingError('MATTING_BAD_ARGS', `参数 --${name} 缺少取值`, EXIT_BAD_ARGS);
        }
        flags[name] = rest[++i];
      }
    }
  }
  return { action: sub, flags };
}

function buildModelCatalog(lockDoc, mattingHome, { fsMod = fs, verifySha = false } = {}) {
  return Object.values(lockDoc.models).map((m) => {
    const st = inspectModelStatus(mattingHome, m, { fsMod, verifySha });
    return {
      id: m.id,
      displayName: m.displayName,
      purpose: m.purpose,
      sizeMiB: m.file.sizeMiB,
      sizeMB: m.file.sizeMB,
      sizeBytes: m.file.sizeBytes,
      spdxLicense: m.license.spdx,
      commercialUse: true,
      minRamGiB: m.hardwareMin.ramGiB,
      minDiskGiB: m.hardwareMin.diskGiB,
      fixedInputSize: m.inputSpec?.fixedInputSize ?? null,
      installed: st.installed && !st.sizeMismatch,
      sha256Verified: st.sha256Verified,
    };
  });
}

/**
 * 1) probe —— 100% 纯只读零写入探测，恒退 0。
 */
export function runProbe({
  home = '',
  python = '',
  ffmpegBin = '',
  ffprobeBin = '',
  modelsLockPath = MODELS_LOCK_PATH,
  env = process.env,
  platform = process.platform,
  fsMod = fs,
  osMod = os,
  execFileSyncFn = execFileSync,
  privateStatusFn = privateStatus,
} = {}) {
  const homeDir = home ? path.resolve(home) : defaultMattingHome(env);
  let lockDoc = null;
  try {
    lockDoc = loadModelsLock({ lockPath: modelsLockPath, fsMod });
  } catch {
    try { lockDoc = JSON.parse(fsMod.readFileSync(modelsLockPath, 'utf8')); } catch { lockDoc = { models: {} }; }
  }

  const machine = probeHardware(homeDir, { fsMod, osMod });
  const py = findCompatiblePython({ explicitPython: python, env, platform, fsMod, execFileSyncFn });
  const mt = probeMediaTools({ ffmpegBin, ffprobeBin, env, platform, fsMod, execFileSyncFn });
  const venv = inspectInstalledVenv(homeDir, { fsMod, platform, env, execFileSyncFn });
  const modelCatalog = Object.keys(lockDoc.models || {}).length > 0
    ? buildModelCatalog(lockDoc, homeDir, { fsMod, verifySha: false })
    : [];

  let privatePermOk = null;
  if (fsMod.existsSync(homeDir)) {
    const ps = privateStatusFn([homeDir]);
    privatePermOk = ps ? ps.ok === true : false;
  }

  const anyModelInstalled = modelCatalog.some((m) => m.installed);
  const missingVideoReasons = [];
  if (!mt.ffmpeg) missingVideoReasons.push('缺少 ffmpeg');
  if (!mt.ffprobe) missingVideoReasons.push('缺少 ffprobe');
  if (mt.ffmpeg && !mt.ffmpegMeetsMin51) missingVideoReasons.push(`ffmpeg 版本 ${mt.ffmpegVersion || '未知'} 低于 5.1`);
  if (mt.ffmpeg && (!mt.codecs.vp9AlphaEncoder || !mt.codecs.vp9AlphaDecoder)) missingVideoReasons.push('缺少 libvpx-vp9 编解码器');
  if (mt.ffmpeg && !mt.codecs.h264Encoder) missingVideoReasons.push('缺少 libx264 编码器');
  if (mt.ffmpeg && !mt.codecs.proresEncoder) missingVideoReasons.push('缺少 prores_ks 编码器');
  if (mt.ffmpeg && !mt.codecs.opusEncoder) missingVideoReasons.push('缺少 libopus 编码器');
  const imageReady = Boolean(venv.ready && anyModelInstalled);
  const chromakeyReady = Boolean(mt.ffmpeg && mt.ffprobe && mt.ffmpegMeetsMin51 && mt.codecs.vp9AlphaEncoder && mt.codecs.vp9AlphaDecoder);
  const videoReady = missingVideoReasons.length === 0;

  let status;
  let recommendedAction;
  let guidance;
  if (imageReady && videoReady) {
    status = 'ready';
    recommendedAction = 'ready_to_run';
    guidance = '独立私密人像抠像环境、模型与 FFmpeg >= 5.1（含全部必需编解码器）均已就绪，可直接运行 video / image / warm。';
  } else if (imageReady && !videoReady) {
    status = 'partial';
    recommendedAction = 'install_ffmpeg_5_1';
    guidance = `独立私密 AI 环境与模型已就绪，可直接运行静态图 image / warm；但视频能力未就绪（${missingVideoReasons.join('；')}），暂不可运行 video。`;
  } else if (py.compatible64Bit311Or312 && machine.ramGiB >= 4) {
    status = 'not_installed';
    recommendedAction = 'run_setup_after_consent';
    guidance = `本机满足安装条件（Python ${py.version}，内存 ${machine.ramGiB} GiB）。${chromakeyReady ? '绿幕可直接 --engine chromakey 零下载出片；' : ''}实景 AI 抠像需向用户展示模型体积（MODNet 24.69 MiB / BiRefNet-Lite 109.23 MiB，固定 1024×1024 需 >=8 GiB 内存 + 依赖约 120 MB）并获明确同意后执行 setup --yes。`;
  } else if (chromakeyReady) {
    status = 'chromakey_only';
    recommendedAction = 'use_chromakey_or_install_python312';
    guidance = '当前未发现 64 位 Python 3.11/3.12 或内存不足 4 GiB，但 FFmpeg >= 5.1 与 VP9 透明编解码就绪：可直接用 --engine chromakey 做绿幕视频抠像，或安装 64 位 Python 3.12 后执行 setup --yes 启用实景 AI 抠像。';
  } else {
    status = 'prereq_missing';
    recommendedAction = 'install_ffmpeg_5_1_or_python312';
    guidance = '未装独立 AI 环境且本机缺少 FFmpeg >= 5.1 或必需编解码器（不影响底座主流程）；如需抠像请安装 FFmpeg >= 5.1 与 64 位 Python 3.11/3.12。';
  }

  return {
    ok: true,
    exitCode: EXIT_OK,
    action: 'probe',
    optional: true,
    readOnly: true,
    status,
    imageReady,
    videoReady,
    missingVideoReasons,
    homeDir,
    privatePermOk,
    machine,
    python: {
      found: py.found,
      version: py.version,
      compatible64Bit311Or312: py.compatible64Bit311Or312,
      source: py.source,
    },
    mediaTools: {
      ffmpeg: mt.ffmpeg,
      ffprobe: mt.ffprobe,
      ffmpegVersion: mt.ffmpegVersion,
      ffmpegMeetsMin51: mt.ffmpegMeetsMin51,
      codecs: mt.codecs,
    },
    venv: {
      ready: venv.ready,
      versions: venv.versions,
    },
    modelCatalog,
    recommendedAction,
    guidance,
  };
}

function selectModelIds(rawModels) {
  const v = String(rawModels || 'modnet').trim();
  if (v === 'modnet') return ['modnet'];
  if (v === 'birefnet-lite') return ['birefnet-lite'];
  if (v === 'all') return ['modnet', 'birefnet-lite'];
  throw makeMattingError('MATTING_BAD_ARGS', `非法 --models "${rawModels}"，仅允许 modnet | birefnet-lite | all`, EXIT_BAD_ARGS);
}

/**
 * 2) setup —— 须显式 --yes 才建私密目录、建 venv 并下载/离线导入校验权重。
 */
export async function runSetup({
  yes = false,
  models = 'modnet',
  mirror = 'hf-mirror',
  modelFile = '',
  pipIndex = '',
  python = '',
  home = '',
  timeoutMs = 900000,
  force = false,
  modelsLockPath = MODELS_LOCK_PATH,
  venvLockPath = VENV_LOCK_PATH,
  workerScript = WORKER_SCRIPT_PATH,
  env = process.env,
  platform = process.platform,
  arch = process.arch,
  fsMod = fs,
  osMod = os,
  execFileSyncFn = execFileSync,
  privateStatusFn = privateStatus,
  mirrorOrderOverride = null,
  allowLocalTestHttp = false,
  skipWarm = false,
} = {}) {
  const modelIds = selectModelIds(models);
  if (!MIRROR_KEYS.includes(mirror)) {
    throw makeMattingError('MATTING_BAD_ARGS', `非法 --mirror "${mirror}"，仅允许 ${MIRROR_KEYS.join(' | ')}`, EXIT_BAD_ARGS);
  }
  const normTimeout = parsePositiveInt(timeoutMs, 'timeout-ms', 900000, { min: 1000, max: 3600000 });
  if (pipIndex) {
    let u;
    try { u = new URL(pipIndex); } catch {
      throw makeMattingError('MATTING_BAD_ARGS', `非法 --pip-index URL：${pipIndex}`, EXIT_BAD_ARGS);
    }
    if (u.protocol !== 'https:' || u.username || u.password) {
      throw makeMattingError('MATTING_BAD_ARGS', `--pip-index 必须为无凭据 https:// 地址：${pipIndex}`, EXIT_BAD_ARGS);
    }
  }

  const homeDir = home ? path.resolve(home) : defaultMattingHome(env);
  if (home) validateSafePath(home, { platform, label: '私密目录' });

  // 未传 --yes：零写盘、零联网，返回待确认清单
  if (!yes) {
    let catalog = [];
    try {
      const lock = loadModelsLock({ lockPath: modelsLockPath, fsMod });
      catalog = buildModelCatalog(lock, homeDir, { fsMod, verifySha: false }).filter((c) => modelIds.includes(c.id));
    } catch { /* ignore */ }
    return {
      ok: false,
      exitCode: EXIT_GATE_FAIL,
      code: 'MATTING_CONSENT_REQUIRED',
      action: 'setup',
      homeDir,
      requestedModels: modelIds,
      modelCatalog: catalog,
      error: '本次未执行安装与下载。请先向用户告知待下载模型体积与商用许可，获明确同意后附带 --yes 重新运行 setup。',
    };
  }

  // 校验锁表（未回填/含黑名单立即拒）
  const lockDoc = loadModelsLock({ lockPath: modelsLockPath, fsMod });

  // 校验离线 --model-file 与 --models 组合
  if (modelFile) {
    validateSafePath(modelFile, { platform, label: '离线权重路径' });
    if (modelIds.length > 1) {
      const absMf = path.resolve(modelFile);
      const lst = fsMod.lstatSync(absMf, { throwIfNoEntry: false });
      if (lst && lst.isFile()) {
        throw makeMattingError('MATTING_BAD_ARGS', '--models all 进行离线导入时 --model-file 必须传入包含两款权重的目录，不能传单文件', EXIT_BAD_ARGS);
      }
    }
  }

  // 硬件门槛校验（birefnet-lite 为固定 1024×1024 静态输入，硬门槛 >= 8 GiB RAM；modnet >= 4 GiB RAM）
  const hw = probeHardware(homeDir, { fsMod, osMod });
  const reqRam = Math.max(...modelIds.map((id) => lockDoc.models[id].hardwareMin.ramGiB));
  const reqDisk = Math.max(...modelIds.map((id) => lockDoc.models[id].hardwareMin.diskGiB));
  if (hw.ramGiB < reqRam || (hw.freeDiskGiB !== null && hw.freeDiskGiB < reqDisk)) {
    throw makeMattingError(
      'MATTING_HARDWARE_INSUFFICIENT',
      `硬件低于最低门槛（当前 RAM ${hw.ramGiB} GiB / 磁盘 ${hw.freeDiskGiB} GiB，要求 RAM >= ${reqRam} GiB 且磁盘 >= ${reqDisk} GiB）`,
      EXIT_GATE_FAIL,
    );
  }

  // 前置逐级软链守卫 + 私密目录创建与权限复核 + 并发安装锁
  assertSafePrivateTree(homeDir, { fsMod, platform });
  ensureAndVerifyPrivatePath(homeDir, { isDir: true, fsMod, platform, privateStatusFn });
  const lockFile = acquireSetupLock(homeDir, { fsMod, platform });

  try {
    const venvRes = ensureMattingVenv({
      mattingHome: homeDir,
      explicitPython: python,
      pipIndex,
      timeoutMs: normTimeout,
      force,
      lockPath: venvLockPath,
      env,
      platform,
      arch,
      fsMod,
      execFileSyncFn,
      privateStatusFn,
    });

    const installedModels = [];
    for (const id of modelIds) {
      const spec = lockDoc.models[id];
      const existing = inspectModelStatus(homeDir, spec, { fsMod, verifySha: true });
      if (existing.installed && existing.sha256Verified && !force) {
        installedModels.push({ modelId: id, source: 'cached', modelPath: existing.modelPath, sha256: spec.file.sha256 });
        continue;
      }
      if (modelFile) {
        const imp = importLocalModelFile({
          mattingHome: homeDir,
          modelSpec: spec,
          localSource: modelFile,
          fsMod,
          platform,
          privateStatusFn,
        });
        installedModels.push(imp);
      } else {
        const dl = await downloadModelWithMirrors({
          mattingHome: homeDir,
          modelSpec: spec,
          preferredMirror: mirror,
          env,
          fsMod,
          platform,
          privateStatusFn,
          mirrorOrderOverride,
          allowLocalTestHttp,
        });
        installedModels.push(dl);
      }
    }

    const warmResults = [];
    if (!skipWarm) {
      for (const item of installedModels) {
        const spec = lockDoc.models[item.modelId];
        const w = runWarmWorker({
          pythonBin: venvRes.pythonBin,
          workerScript,
          modelSpec: spec,
          modelPath: item.modelPath,
          provider: 'auto',
          timeoutMs: Math.min(normTimeout, 120000),
          env,
          mattingHome: homeDir,
          platform,
          execFileSyncFn,
        });
        warmResults.push(w);
      }
    }

    return {
      ok: true,
      exitCode: EXIT_OK,
      action: 'setup',
      homeDir,
      venv: { ready: true, reused: venvRes.reused, versions: venvRes.versions },
      models: installedModels,
      warm: warmResults,
      guidance: `已完成私密人像抠像环境与权重校验安装（${modelIds.join(', ')}）。`,
    };
  } finally {
    releaseSetupLock(lockFile, { fsMod });
  }
}

/**
 * 3) warm —— 纯离线私密权限复核 + SHA-256 核验 + 内存合成样本真推理。
 */
export function runWarm({
  models = '',
  provider = 'auto',
  home = '',
  timeoutMs = 120000,
  modelsLockPath = MODELS_LOCK_PATH,
  workerScript = WORKER_SCRIPT_PATH,
  env = process.env,
  platform = process.platform,
  fsMod = fs,
  execFileSyncFn = execFileSync,
  privateStatusFn = privateStatus,
} = {}) {
  if (!['auto', 'cpu', 'coreml', 'dml'].includes(provider)) {
    throw makeMattingError('MATTING_BAD_ARGS', `非法 --provider "${provider}"`, EXIT_BAD_ARGS);
  }
  const normTimeout = parsePositiveInt(timeoutMs, 'timeout-ms', 120000, { min: 1000, max: 600000 });
  const homeDir = home ? path.resolve(home) : defaultMattingHome(env);
  if (home) validateSafePath(home, { platform, label: '私密目录' });

  const lockDoc = loadModelsLock({ lockPath: modelsLockPath, fsMod });
  if (!fsMod.existsSync(homeDir)) {
    throw makeMattingError('MATTING_NOT_INSTALLED', `未安装独立人像抠像环境：${homeDir}`, EXIT_GATE_FAIL);
  }
  assertSafePrivateTree(homeDir, { fsMod, platform });
  ensureAndVerifyPrivatePath(homeDir, { isDir: true, fsMod, platform, privateStatusFn });

  const venv = inspectInstalledVenv(homeDir, { fsMod, platform, env, execFileSyncFn });
  if (!venv.ready || !venv.pythonBin) {
    throw makeMattingError('MATTING_NOT_INSTALLED', '独立 Python 虚拟环境尚未就绪，请先授权执行 setup --yes', EXIT_GATE_FAIL);
  }

  let targetIds;
  if (models) {
    targetIds = selectModelIds(models);
  } else {
    targetIds = Object.keys(lockDoc.models).filter((id) => inspectModelStatus(homeDir, lockDoc.models[id], { fsMod, verifySha: false }).installed);
    if (targetIds.length === 0) {
      throw makeMattingError('MATTING_NOT_INSTALLED', '尚未安装任何抠像模型权重，请先授权执行 setup --yes', EXIT_GATE_FAIL);
    }
  }

  const warmed = [];
  for (const id of targetIds) {
    const spec = lockDoc.models[id];
    const st = inspectModelStatus(homeDir, spec, { fsMod, verifySha: true });
    if (!st.installed) {
      throw makeMattingError('MATTING_NOT_INSTALLED', `模型 ${id} 尚未安装，请先执行 setup --yes --models ${id}`, EXIT_GATE_FAIL);
    }
    if (!st.sha256Verified) {
      throw makeMattingError('MATTING_MODEL_SHA_MISMATCH', `本地权重 ${id} 字节或 SHA-256 校验失败，拒绝加载`, EXIT_GATE_FAIL);
    }
    const w = runWarmWorker({
      pythonBin: venv.pythonBin,
      workerScript,
      modelSpec: spec,
      modelPath: st.modelPath,
      provider,
      timeoutMs: normTimeout,
      env,
      mattingHome: homeDir,
      platform,
      execFileSyncFn,
    });
    warmed.push(w);
  }

  return {
    ok: true,
    exitCode: EXIT_OK,
    action: 'warm',
    homeDir,
    models: warmed,
    guidance: `已完成 ${targetIds.join(', ')} 离线预热与自检。`,
  };
}

/**
 * 4) video —— 口播视频流式人像抠像（chromakey 零模型 / modnet 流式防抖）。
 */
export async function runVideo({
  input = '',
  out = '',
  engine = 'auto',
  format = 'webm-alpha',
  keyColor = '',
  keyMode = 'chromakey',
  similarity = 0.15,
  blend = 0.08,
  noDespill = false,
  inferSize = 512,
  temporalEma = 0.65,
  guidedRadius = 4,
  provider = 'auto',
  maxDurationSec = 300,
  timeoutMs = undefined,
  home = '',
  ffmpegBin = '',
  ffprobeBin = '',
  overwrite = false,
  modelsLockPath = MODELS_LOCK_PATH,
  workerScript = WORKER_SCRIPT_PATH,
  workerArgsOverride = null,
  env = process.env,
  platform = process.platform,
  fsMod = fs,
  spawnFn = spawn,
  execFileSyncFn = execFileSync,
  privateStatusFn = privateStatus,
} = {}) {
  if (!input || !out) {
    throw makeMattingError('MATTING_BAD_ARGS', 'video 子命令必须提供 --input 与 --out', EXIT_BAD_ARGS);
  }
  if (!['auto', 'modnet', 'chromakey'].includes(engine)) {
    throw makeMattingError('MATTING_BAD_ARGS', `非法 --engine "${engine}"，仅允许 auto | modnet | chromakey`, EXIT_BAD_ARGS);
  }
  if (!['webm-alpha', 'matte-pair', 'prores4444'].includes(format)) {
    throw makeMattingError('MATTING_BAD_ARGS', `非法 --format "${format}"，仅允许 webm-alpha | matte-pair | prores4444`, EXIT_BAD_ARGS);
  }
  if (!['chromakey', 'colorkey'].includes(keyMode)) {
    throw makeMattingError('MATTING_BAD_ARGS', `非法 --key-mode "${keyMode}"`, EXIT_BAD_ARGS);
  }
  if (!['auto', 'cpu', 'coreml', 'dml'].includes(provider)) {
    throw makeMattingError('MATTING_BAD_ARGS', `非法 --provider "${provider}"`, EXIT_BAD_ARGS);
  }

  const expectedExt = format === 'webm-alpha' ? '.webm' : (format === 'matte-pair' ? '.mp4' : '.mov');
  if (!out.toLowerCase().endsWith(expectedExt)) {
    throw makeMattingError('MATTING_BAD_ARGS', `--format ${format} 要求输出文件以 ${expectedExt} 结尾（实际：${out}）`, EXIT_BAD_ARGS);
  }

  const normSim = parseRangeNumber(similarity, 'similarity', 0.15, { min: 0, max: 1.0, exclusiveMin: true });
  const normBlend = parseRangeNumber(blend, 'blend', 0.08, { min: 0, max: 1.0 });
  const normInferSize = parsePositiveInt(inferSize, 'infer-size', 512, { min: 256, max: 1024 });
  const normEma = parseRangeNumber(temporalEma, 'temporal-ema', 0.65, { min: 0, max: 0.90 });
  const normRadius = parsePositiveInt(guidedRadius, 'guided-radius', 4, { min: 0, max: 16 });
  const normMaxDur = parseRangeNumber(maxDurationSec, 'max-duration-sec', 300, { min: 0, max: 1800, exclusiveMin: true });
  const autoTimeout = Math.max(1_200_000, Math.ceil(normMaxDur * 4000 * (normInferSize > 512 ? (normInferSize / 512) ** 2 : 1)));
  const normTimeout = timeoutMs !== undefined && timeoutMs !== ''
    ? parsePositiveInt(timeoutMs, 'timeout-ms', autoTimeout, { min: 1, max: 7200000 })
    : autoTimeout;

  // 引擎解析：未传 --key-color 时 auto => modnet（绝不静默退化绿幕）；显式传 --key-color 时 auto => chromakey
  const effEngine = engine === 'auto' ? (keyColor ? 'chromakey' : 'modnet') : engine;
  const effKeyColor = keyColor ? normalizeKeyColor(keyColor) : '0x00b140';

  // 前置 FFmpeg >= 5.1 与编解码器核验
  const mt = probeMediaTools({ ffmpegBin, ffprobeBin, env, platform, fsMod, execFileSyncFn });
  assertFfmpegSupportsFormat(mt, { format, hasAudio: false });

  // 探测源流以确认 hasAudio（并检查 libopus）
  const preProbe = probeVideoStream(mt.ffprobeBin, input, { maxDurationSec: normMaxDur, timeoutMs: Math.min(normTimeout, 30000), fsMod, platform, execFileSyncFn });
  if (preProbe.hasAudio) {
    assertFfmpegSupportsFormat(mt, { format, hasAudio: true });
  }

  if (effEngine === 'chromakey') {
    const res = runChromakeyVideo({
      ffmpegBin: mt.ffmpegBin,
      ffprobeBin: mt.ffprobeBin,
      inputPath: input,
      outPath: out,
      format,
      keyColor: effKeyColor,
      keyMode,
      similarity: normSim,
      blend: normBlend,
      noDespill,
      maxDurationSec: normMaxDur,
      timeoutMs: normTimeout,
      overwrite,
      fsMod,
      platform,
      execFileSyncFn,
    });
    return { ...res, exitCode: EXIT_OK };
  }

  // modnet 引擎（若传入 workerArgsOverride 用于离线测试桩则直接走管道）
  let pythonBin;
  let modelSpec = null;
  let modelPath = '';
  const homeDir = home ? path.resolve(home) : defaultMattingHome(env);

  if (Array.isArray(workerArgsOverride)) {
    pythonBin = env.HIVE_TEST_PYTHON_BIN || 'python3';
  } else {
    if (home) validateSafePath(home, { platform, label: '私密目录' });
    const lockDoc = loadModelsLock({ lockPath: modelsLockPath, fsMod });
    modelSpec = lockDoc.models.modnet;
    if (!fsMod.existsSync(homeDir)) {
      throw makeMattingError('MATTING_NOT_INSTALLED', '尚未安装 MODNet 独立私密环境，请先向用户告知体积并授权执行 setup --yes --models modnet', EXIT_GATE_FAIL);
    }
    assertSafePrivateTree(homeDir, { fsMod, platform });
    ensureAndVerifyPrivatePath(homeDir, { isDir: true, fsMod, platform, privateStatusFn });
    const venv = inspectInstalledVenv(homeDir, { fsMod, platform, env, execFileSyncFn });
    if (!venv.ready || !venv.pythonBin) {
      throw makeMattingError('MATTING_NOT_INSTALLED', '独立 Python 虚拟环境未就绪，请先授权执行 setup --yes', EXIT_GATE_FAIL);
    }
    const mSt = inspectModelStatus(homeDir, modelSpec, { fsMod, verifySha: true });
    if (!mSt.installed) {
      throw makeMattingError('MATTING_NOT_INSTALLED', '未安装 modnet 权重，请先授权执行 setup --yes --models modnet', EXIT_GATE_FAIL);
    }
    if (!mSt.sha256Verified) {
      throw makeMattingError('MATTING_MODEL_SHA_MISMATCH', '本地 modnet.onnx 校验失败，拒绝运行', EXIT_GATE_FAIL);
    }
    pythonBin = venv.pythonBin;
    modelPath = mSt.modelPath;
  }

  const res = await runModnetVideoPipeline({
    ffmpegBin: mt.ffmpegBin,
    ffprobeBin: mt.ffprobeBin,
    pythonBin,
    workerScript,
    workerArgsOverride,
    modelSpec,
    modelPath,
    inputPath: input,
    outPath: out,
    format,
    inferSize: normInferSize,
    temporalEma: normEma,
    guidedRadius: normRadius,
    provider,
    maxDurationSec: normMaxDur,
    timeoutMs: normTimeout,
    overwrite,
    env,
    mattingHome: homeDir,
    fsMod,
    platform,
    spawnFn,
    execFileSyncFn,
  });
  return { ...res, exitCode: EXIT_OK };
}

/**
 * 5) image —— 静态图片人像抠像（免 ffmpeg）。
 */
export function runImage({
  input = '',
  out = '',
  maskOut = '',
  model = 'auto',
  inferSize = 'auto',
  guidedRadius = 4,
  provider = 'auto',
  timeoutMs = 120000,
  home = '',
  overwrite = false,
  modelsLockPath = MODELS_LOCK_PATH,
  workerScript = WORKER_SCRIPT_PATH,
  pythonBinOverride = '',
  modelPathOverride = '',
  env = process.env,
  platform = process.platform,
  fsMod = fs,
  osMod = os,
  execFileSyncFn = execFileSync,
  privateStatusFn = privateStatus,
} = {}) {
  if (!input || !out) {
    throw makeMattingError('MATTING_BAD_ARGS', 'image 子命令必须提供 --input 与 --out', EXIT_BAD_ARGS);
  }
  if (!out.toLowerCase().endsWith('.png')) {
    throw makeMattingError('MATTING_BAD_ARGS', `image 输出必须以 .png 结尾（实际：${out}）`, EXIT_BAD_ARGS);
  }
  if (maskOut && !maskOut.toLowerCase().endsWith('.png')) {
    throw makeMattingError('MATTING_BAD_ARGS', `--mask-out 必须以 .png 结尾（实际：${maskOut}）`, EXIT_BAD_ARGS);
  }
  if (!['auto', 'birefnet-lite', 'modnet'].includes(model)) {
    throw makeMattingError('MATTING_BAD_ARGS', `非法 --model "${model}"，仅允许 auto | birefnet-lite | modnet`, EXIT_BAD_ARGS);
  }
  if (!['auto', '512', '1024', 512, 1024].includes(inferSize)) {
    throw makeMattingError('MATTING_BAD_ARGS', `非法 --infer-size "${inferSize}"，仅允许 auto | 512 | 1024`, EXIT_BAD_ARGS);
  }
  if (!['auto', 'cpu', 'coreml', 'dml'].includes(provider)) {
    throw makeMattingError('MATTING_BAD_ARGS', `非法 --provider "${provider}"`, EXIT_BAD_ARGS);
  }
  const normRadius = parsePositiveInt(guidedRadius, 'guided-radius', 4, { min: 0, max: 16 });
  const normTimeout = parsePositiveInt(timeoutMs, 'timeout-ms', 120000, { min: 1, max: 600000 });

  const homeDir = home ? path.resolve(home) : defaultMattingHome(env);
  const lockDoc = loadModelsLock({ lockPath: modelsLockPath, fsMod });
  const hw = probeHardware(homeDir, { fsMod, osMod });

  let chosenId = model;
  let pythonBin = pythonBinOverride;
  let modelPath = modelPathOverride;

  if (!pythonBinOverride) {
    if (home) validateSafePath(home, { platform, label: '私密目录' });
    if (!fsMod.existsSync(homeDir)) {
      throw makeMattingError('MATTING_NOT_INSTALLED', '尚未安装独立私密人像抠像环境，请先授权执行 setup --yes', EXIT_GATE_FAIL);
    }
    assertSafePrivateTree(homeDir, { fsMod, platform });
    ensureAndVerifyPrivatePath(homeDir, { isDir: true, fsMod, platform, privateStatusFn });
    const venv = inspectInstalledVenv(homeDir, { fsMod, platform, env, execFileSyncFn });
    if (!venv.ready || !venv.pythonBin) {
      throw makeMattingError('MATTING_NOT_INSTALLED', '独立 Python 虚拟环境未就绪，请先授权执行 setup --yes', EXIT_GATE_FAIL);
    }
    pythonBin = venv.pythonBin;

    if (chosenId === 'auto') {
      const biMinRam = lockDoc.models['birefnet-lite'].hardwareMin.ramGiB || 8;
      const biSt = inspectModelStatus(homeDir, lockDoc.models['birefnet-lite'], { fsMod, verifySha: false });
      const moSt = inspectModelStatus(homeDir, lockDoc.models.modnet, { fsMod, verifySha: false });
      if (biSt.installed && hw.ramGiB >= biMinRam && (inferSize === 'auto' || Number(inferSize) === 1024)) {
        chosenId = 'birefnet-lite';
      } else if (moSt.installed) {
        chosenId = 'modnet';
      } else if (biSt.installed && hw.ramGiB < biMinRam) {
        throw makeMattingError(
          'MATTING_HARDWARE_INSUFFICIENT',
          `birefnet-lite 为固定 1024×1024 静态输入模型，需要至少 ${biMinRam} GiB 内存（当前 ${hw.ramGiB} GiB）；低内存机器请安装并使用 --model modnet`,
          EXIT_GATE_FAIL,
        );
      } else if (biSt.installed) {
        chosenId = 'birefnet-lite';
      } else {
        throw makeMattingError('MATTING_NOT_INSTALLED', '未安装任何图片抠像权重，请先授权执行 setup --yes --models birefnet-lite', EXIT_GATE_FAIL);
      }
    }

    const mSt = inspectModelStatus(homeDir, lockDoc.models[chosenId], { fsMod, verifySha: true });
    if (!mSt.installed) {
      throw makeMattingError('MATTING_NOT_INSTALLED', `未安装 ${chosenId} 权重，请先授权执行 setup --yes --models ${chosenId}`, EXIT_GATE_FAIL);
    }
    if (!mSt.sha256Verified) {
      throw makeMattingError('MATTING_MODEL_SHA_MISMATCH', `本地权重 ${chosenId} 校验失败，拒绝加载`, EXIT_GATE_FAIL);
    }
    modelPath = mSt.modelPath;
  } else if (chosenId === 'auto') {
    chosenId = 'modnet';
  }

  const modelSpec = lockDoc.models[chosenId];
  const fixedInputSize = modelSpec.inputSpec?.fixedInputSize ?? null;
  let resolvedInferSize;
  if (fixedInputSize !== null) {
    if (inferSize !== 'auto' && Number(inferSize) !== fixedInputSize) {
      throw makeMattingError(
        'MATTING_BAD_ARGS',
        `${chosenId} 为固定 ${fixedInputSize}×${fixedInputSize} 静态输入模型，仅允许 --infer-size auto 或 ${fixedInputSize}（低内存或 512 档请改用 --model modnet）`,
        EXIT_BAD_ARGS,
      );
    }
    if (hw.ramGiB < (modelSpec.hardwareMin.ramGiB || 8)) {
      throw makeMattingError(
        'MATTING_HARDWARE_INSUFFICIENT',
        `${chosenId} 为固定 ${fixedInputSize}×${fixedInputSize} 静态输入，需要至少 ${modelSpec.hardwareMin.ramGiB} GiB 内存（当前 ${hw.ramGiB} GiB），请改用 --model modnet`,
        EXIT_GATE_FAIL,
      );
    }
    resolvedInferSize = fixedInputSize;
  } else if (inferSize === 'auto') {
    resolvedInferSize = modelSpec.inputSpec?.defaultInferSize || 512;
  } else {
    resolvedInferSize = Number(inferSize);
  }

  const res = runImageMatting({
    pythonBin,
    workerScript,
    modelSpec,
    modelPath,
    inputPath: input,
    outPath: out,
    maskOutPath: maskOut,
    inferSize: resolvedInferSize,
    guidedRadius: normRadius,
    provider,
    timeoutMs: normTimeout,
    overwrite,
    env,
    mattingHome: homeDir,
    fsMod,
    platform,
    execFileSyncFn,
  });
  return { ...res, exitCode: EXIT_OK };
}

function usageText() {
  return [
    '用法：',
    '  node scripts/portrait-matting.mjs probe [--home <dir>] [--python <absPath>] [--ffmpeg-bin <path>] [--ffprobe-bin <path>] [--json]',
    '  node scripts/portrait-matting.mjs setup --yes [--models modnet|birefnet-lite|all] [--mirror hf-mirror|modelscope|huggingface] [--model-file <path>] [--json]',
    '  node scripts/portrait-matting.mjs warm [--models modnet|birefnet-lite|all] [--provider auto|cpu|coreml|dml] [--home <dir>] [--json]',
    '  node scripts/portrait-matting.mjs video --input <in.mp4> --out <out.webm|out.mp4|out.mov> [--engine auto|modnet|chromakey] [--format webm-alpha|matte-pair|prores4444] [--json]',
    '  node scripts/portrait-matting.mjs image --input <in.png|jpg|webp> --out <out.png> [--mask-out <mask.png>] [--model auto|birefnet-lite|modnet] [--json]',
    '',
    '退出码：0=通过/probe完成，1=门禁/安全拦截，2=参数非法，3=video缺FFmpeg>=5.1或编解码器',
  ].join('\n');
}

function emit(result, asJson) {
  if (asJson) {
    process.stdout.write(JSON.stringify(result) + '\n');
  } else {
    process.stdout.write((result.guidance || result.error || JSON.stringify(result)) + '\n');
  }
}

async function main(argv = process.argv.slice(2)) {
  const asJson = argv.includes('--json');
  try {
    const { action, flags } = parseAndValidateCli(argv);
    if (action === 'help' || flags.help) {
      if (asJson) emit({ ok: true, action: 'help', guidance: usageText() }, true);
      else process.stdout.write(usageText() + '\n');
      process.exit(EXIT_OK);
    }
    let res;
    if (action === 'probe') {
      res = runProbe({
        home: flags.home || '',
        python: flags.python || '',
        ffmpegBin: flags['ffmpeg-bin'] || '',
        ffprobeBin: flags['ffprobe-bin'] || '',
      });
    } else if (action === 'setup') {
      res = await runSetup({
        yes: Boolean(flags.yes),
        models: flags.models || 'modnet',
        mirror: flags.mirror || 'hf-mirror',
        modelFile: flags['model-file'] || '',
        pipIndex: flags['pip-index'] || '',
        python: flags.python || '',
        home: flags.home || '',
        timeoutMs: flags['timeout-ms'],
        force: Boolean(flags.force),
      });
    } else if (action === 'warm') {
      res = runWarm({
        models: flags.models || '',
        provider: flags.provider || 'auto',
        home: flags.home || '',
        timeoutMs: flags['timeout-ms'],
      });
    } else if (action === 'video') {
      res = await runVideo({
        input: flags.input || '',
        out: flags.out || '',
        engine: flags.engine || 'auto',
        format: flags.format || 'webm-alpha',
        keyColor: flags['key-color'] || '',
        keyMode: flags['key-mode'] || 'chromakey',
        similarity: flags.similarity,
        blend: flags.blend,
        noDespill: Boolean(flags['no-despill']),
        inferSize: flags['infer-size'],
        temporalEma: flags['temporal-ema'],
        guidedRadius: flags['guided-radius'],
        provider: flags.provider || 'auto',
        maxDurationSec: flags['max-duration-sec'],
        timeoutMs: flags['timeout-ms'],
        home: flags.home || '',
        ffmpegBin: flags['ffmpeg-bin'] || '',
        ffprobeBin: flags['ffprobe-bin'] || '',
        overwrite: Boolean(flags.overwrite),
      });
    } else if (action === 'image') {
      res = runImage({
        input: flags.input || '',
        out: flags.out || '',
        maskOut: flags['mask-out'] || '',
        model: flags.model || 'auto',
        inferSize: flags['infer-size'] || 'auto',
        guidedRadius: flags['guided-radius'],
        provider: flags.provider || 'auto',
        timeoutMs: flags['timeout-ms'],
        home: flags.home || '',
        overwrite: Boolean(flags.overwrite),
      });
    }
    emit(res, asJson);
    process.exit(res.exitCode ?? (res.ok ? EXIT_OK : EXIT_GATE_FAIL));
  } catch (err) {
    const code = err?.code || 'MATTING_BAD_ARGS';
    const exitCode = Number.isInteger(err?.exitCode) ? err.exitCode : EXIT_GATE_FAIL;
    emit({ ok: false, exitCode, code, error: err?.message || String(err) }, asJson);
    process.exit(exitCode);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  main();
}
