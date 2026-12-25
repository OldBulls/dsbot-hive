/**
 * dsbot-hive 2.17.0: 外置可选人像抠像 —— warm/image 执行器与双 FFmpeg + Python 流式视频管线
 * （零落盘 PNG、0:<vIdx> 避让 attached_pic、-fps_mode passthrough、背压字节帧计数 + WORKER_SUMMARY 三重守恒）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import {
  EXIT_GATE_FAIL,
  WORKER_SCRIPT_PATH,
  assertNotSamePhysicalFile,
  buildSafeChildEnv,
  makeMattingError,
  validateSafePath,
} from './env-and-venv.mjs';
import {
  buildMattePairMetaPath,
  inspectLocalImageMeta,
  probeVideoStream,
  verifyRgbaPngOutput,
  verifyVideoOutput,
  writeMattePairMeta,
} from './ffmpeg-chromakey.mjs';
import { sha256FileStreamSync } from './model-store.mjs';

export function assertProviderAllowedForHost(provider, modelId, { platform = process.platform } = {}) {
  if (provider === 'auto' || provider === 'cpu') return;
  if (provider === 'coreml') {
    if (platform !== 'darwin' || modelId !== 'modnet') {
      throw makeMattingError(
        'MATTING_PROVIDER_UNAVAILABLE',
        `--provider coreml 仅支持 macOS 上的 modnet 模型（当前 platform=${platform}, model=${modelId}）`,
        EXIT_GATE_FAIL,
      );
    }
    return;
  }
  if (provider === 'dml') {
    if (platform !== 'win32' || modelId !== 'modnet') {
      throw makeMattingError(
        'MATTING_PROVIDER_UNAVAILABLE',
        `--provider dml 仅支持 Windows 上的 modnet 模型（当前 platform=${platform}, model=${modelId}）`,
        EXIT_GATE_FAIL,
      );
    }
    return;
  }
  throw makeMattingError('MATTING_PROVIDER_UNAVAILABLE', `未知执行提供器：${provider}`, EXIT_GATE_FAIL);
}

/**
 * 解析 Python worker stderr 末行结构化回执：WORKER_SUMMARY {"readFrames":N,"writtenFrames":N,...}
 */
export function parseWorkerSummary(stderrText) {
  const lines = String(stderrText || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].startsWith('WORKER_SUMMARY ')) {
      try {
        const obj = JSON.parse(lines[i].slice('WORKER_SUMMARY '.length));
        if (
          obj &&
          typeof obj === 'object' &&
          Number.isInteger(obj.readFrames) &&
          Number.isInteger(obj.writtenFrames) &&
          obj.readFrames >= 0 &&
          obj.writtenFrames >= 0
        ) {
          return obj;
        }
      } catch { /* invalid json */ }
      return null;
    }
  }
  return null;
}

export function runWarmWorker({
  pythonBin,
  workerScript = WORKER_SCRIPT_PATH,
  modelSpec,
  modelPath,
  provider = 'auto',
  timeoutMs = 120000,
  env = process.env,
  mattingHome = '',
  platform = process.platform,
  execFileSyncFn = execFileSync,
} = {}) {
  assertProviderAllowedForHost(provider, modelSpec.id, { platform });
  const childEnv = buildSafeChildEnv(env, { online: false, mattingHome, platform });
  let raw;
  try {
    raw = execFileSyncFn(
      pythonBin,
      ['-I', '-B', workerScript, 'warm', '--model-id', modelSpec.id, '--model-path', modelPath, '--provider', provider],
      { encoding: 'utf8', shell: false, windowsHide: true, timeout: timeoutMs, maxBuffer: 8 * 1024 * 1024, env: childEnv },
    );
  } catch (err) {
    const errText = `${err?.stderr || ''}\n${err?.message || ''}`;
    if (err?.code === 'ETIMEDOUT' || err?.signal === 'SIGTERM' || err?.signal === 'SIGKILL') {
      throw makeMattingError('MATTING_TIMEOUT', `模型 ${modelSpec.id} 预热超时（>${timeoutMs}ms）`, EXIT_GATE_FAIL);
    }
    if (errText.includes('MATTING_PROVIDER_UNAVAILABLE')) {
      throw makeMattingError('MATTING_PROVIDER_UNAVAILABLE', `执行提供器 ${provider} 不可用：${errText.trim()}`, EXIT_GATE_FAIL);
    }
    throw makeMattingError('MATTING_WARM_SELF_CHECK_FAILED', `模型 ${modelSpec.id} 加载或真推理自检失败：${errText.trim()}`, EXIT_GATE_FAIL);
  }
  try {
    const parsed = JSON.parse(String(raw || '').trim());
    if (!parsed || parsed.ok !== true) throw new Error('ok !== true');
    return parsed;
  } catch (err) {
    throw makeMattingError('MATTING_WARM_SELF_CHECK_FAILED', `模型 ${modelSpec.id} 自检输出格式非法：${err.message}`, EXIT_GATE_FAIL);
  }
}

export function runImageMatting({
  pythonBin,
  workerScript = WORKER_SCRIPT_PATH,
  modelSpec,
  modelPath,
  inputPath,
  outPath,
  maskOutPath = '',
  inferSize = 1024,
  guidedRadius = 4,
  provider = 'auto',
  timeoutMs = 120000,
  overwrite = false,
  env = process.env,
  mattingHome = '',
  fsMod = fs,
  platform = process.platform,
  execFileSyncFn = execFileSync,
} = {}) {
  const started = performance.now();
  validateSafePath(inputPath, { platform, label: '输入图片' });
  validateSafePath(outPath, { platform, label: '输出图片' });
  assertNotSamePhysicalFile(inputPath, outPath, { platform, fsMod });
  if (maskOutPath) {
    validateSafePath(maskOutPath, { platform, label: '遮罩输出路径' });
    assertNotSamePhysicalFile(inputPath, maskOutPath, { platform, fsMod });
    assertNotSamePhysicalFile(outPath, maskOutPath, { platform, fsMod });
  }
  assertProviderAllowedForHost(provider, modelSpec.id, { platform });

  const absOut = path.resolve(outPath);
  const absMask = maskOutPath ? path.resolve(maskOutPath) : '';
  if (!overwrite) {
    if (fsMod.existsSync(absOut)) {
      throw makeMattingError('MATTING_OUTPUT_EXISTS', `输出文件已存在（未传 --overwrite）：${absOut}`, EXIT_GATE_FAIL);
    }
    if (absMask && fsMod.existsSync(absMask)) {
      throw makeMattingError('MATTING_OUTPUT_EXISTS', `遮罩文件已存在（未传 --overwrite）：${absMask}`, EXIT_GATE_FAIL);
    }
  }

  const imgMeta = inspectLocalImageMeta(inputPath, { fsMod, platform });
  fsMod.mkdirSync(path.dirname(absOut), { recursive: true });
  if (absMask) fsMod.mkdirSync(path.dirname(absMask), { recursive: true });

  const tmpOut = path.join(path.dirname(absOut), `.${path.basename(absOut, '.png')}.part.${process.pid}.png`);
  const tmpMask = absMask ? path.join(path.dirname(absMask), `.${path.basename(absMask, '.png')}.part.${process.pid}.png`) : '';

  const args = [
    '-I', '-B', workerScript, 'image',
    '--model-id', modelSpec.id,
    '--model-path', modelPath,
    '--input', imgMeta.absIn,
    '--out', tmpOut,
    '--infer-size', String(inferSize),
    '--guided-radius', String(guidedRadius),
    '--provider', provider,
  ];
  if (tmpMask) args.push('--mask-out', tmpMask);

  const childEnv = buildSafeChildEnv(env, { online: false, mattingHome, platform });
  try {
    let raw;
    try {
      raw = execFileSyncFn(pythonBin, args, {
        encoding: 'utf8',
        shell: false,
        windowsHide: true,
        timeout: timeoutMs,
        maxBuffer: 8 * 1024 * 1024,
        env: childEnv,
      });
    } catch (err) {
      const errText = `${err?.stderr || ''}\n${err?.message || ''}`;
      if (err?.code === 'ETIMEDOUT' || err?.signal === 'SIGTERM' || err?.signal === 'SIGKILL') {
        throw makeMattingError('MATTING_TIMEOUT', `静态图片抠像超时（>${timeoutMs}ms）`, EXIT_GATE_FAIL);
      }
      if (errText.includes('MATTING_PROVIDER_UNAVAILABLE')) {
        throw makeMattingError('MATTING_PROVIDER_UNAVAILABLE', errText.trim(), EXIT_GATE_FAIL);
      }
      throw makeMattingError('MATTING_INFERENCE_FAILED', `静态图片推理失败：${errText.trim()}`, EXIT_GATE_FAIL);
    }

    let workerOut;
    try {
      workerOut = JSON.parse(String(raw || '').trim());
    } catch (err) {
      throw makeMattingError('MATTING_INFERENCE_FAILED', `图片推理返回非合法 JSON：${err.message}`, EXIT_GATE_FAIL);
    }

    const verifiedPng = verifyRgbaPngOutput(tmpOut, { expectedWidth: imgMeta.width, expectedHeight: imgMeta.height, fsMod });
    let maskSha256 = null;
    if (tmpMask) {
      const mLst = fsMod.lstatSync(tmpMask, { throwIfNoEntry: false });
      if (!mLst || !mLst.isFile() || mLst.size < 33) {
        throw makeMattingError('MATTING_OUTPUT_VERIFY_FAILED', `输出遮罩 PNG 缺失或损坏：${tmpMask}`, EXIT_GATE_FAIL);
      }
      maskSha256 = sha256FileStreamSync(tmpMask, fsMod).sha256;
    }

    fsMod.renameSync(tmpOut, absOut);
    if (tmpMask) fsMod.renameSync(tmpMask, absMask);

    return {
      ok: true,
      action: 'image',
      model: modelSpec.id,
      activeProvider: workerOut.activeProvider || 'CPUExecutionProvider',
      input: { path: imgMeta.absIn, width: imgMeta.width, height: imgMeta.height },
      output: {
        path: absOut,
        sizeBytes: verifiedPng.sizeBytes,
        sha256: verifiedPng.sha256,
        width: verifiedPng.width,
        height: verifiedPng.height,
        colorType: 'RGBA',
        maskPath: absMask || null,
        maskSha256,
      },
      params: { inferSize, guidedRadius },
      elapsedMs: Math.round(performance.now() - started),
      warnings: [],
      guidance: `已完成静态图片人像抠像（${modelSpec.id}），输出 8-bit RGBA PNG。`,
    };
  } catch (err) {
    try { fsMod.unlinkSync(tmpOut); } catch { /* ignore */ }
    if (tmpMask) { try { fsMod.unlinkSync(tmpMask); } catch { /* ignore */ } }
    throw err;
  }
}

/**
 * 双 FFmpeg + Python 流式视频管线：
 * - 解码端 -map 0:<vIdx> -fps_mode passthrough 输出 rgb24；
 * - Python worker 逐帧推理并向 stdout 输出 gray8，收尾在 stderr 打印 WORKER_SUMMARY；
 * - Node 背压转发至封装端并统计精确字节帧数 emittedAlphaFrames，三重核验守恒；
 * - 封装端用 [0:<vIdx>][1:v:0]alphamerge + -fps_mode passthrough 写出三格式并做 verifyVideoOutput。
 */
export async function runModnetVideoPipeline({
  ffmpegBin,
  ffprobeBin,
  pythonBin,
  workerScript = WORKER_SCRIPT_PATH,
  workerArgsOverride = null,
  modelSpec,
  modelPath,
  inputPath,
  outPath,
  format = 'webm-alpha',
  inferSize = 512,
  temporalEma = 0.65,
  guidedRadius = 4,
  provider = 'auto',
  maxDurationSec = 300,
  timeoutMs = 1200000,
  overwrite = false,
  env = process.env,
  mattingHome = '',
  fsMod = fs,
  platform = process.platform,
  spawnFn = spawn,
  execFileSyncFn = execFileSync,
} = {}) {
  const started = performance.now();
  validateSafePath(inputPath, { platform, label: '输入视频' });
  validateSafePath(outPath, { platform, label: '输出视频' });
  assertNotSamePhysicalFile(inputPath, outPath, { platform, fsMod });
  assertProviderAllowedForHost(provider, modelSpec?.id || 'modnet', { platform });

  const absOut = path.resolve(outPath);
  const metaPathTarget = format === 'matte-pair' ? buildMattePairMetaPath(absOut) : null;
  if (!overwrite) {
    if (fsMod.existsSync(absOut)) {
      throw makeMattingError('MATTING_OUTPUT_EXISTS', `输出文件已存在（未传 --overwrite）：${absOut}`, EXIT_GATE_FAIL);
    }
    if (metaPathTarget && fsMod.existsSync(metaPathTarget)) {
      throw makeMattingError('MATTING_OUTPUT_EXISTS', `伴生元数据已存在（未传 --overwrite）：${metaPathTarget}`, EXIT_GATE_FAIL);
    }
  }

  const inputInfo = probeVideoStream(ffprobeBin, inputPath, {
    maxDurationSec,
    timeoutMs: Math.min(timeoutMs, 30000),
    fsMod,
    platform,
    execFileSyncFn,
  });

  const outDir = path.dirname(absOut);
  fsMod.mkdirSync(outDir, { recursive: true });
  const ext = path.extname(absOut);
  const base = path.basename(absOut, ext);
  const tmpOut = path.join(outDir, `.${base}.part.${process.pid}${ext}`);

  const vIdx = inputInfo.streamIndex;
  const outW = inputInfo.width;
  const outH = inputInfo.height;
  const alphaFrameBytes = outW * outH;
  const childEnv = buildSafeChildEnv(env, { online: false, mattingHome, platform });

  const decArgs = [
    '-nostdin', '-protocol_whitelist', 'file,pipe', '-v', 'error',
    '-i', inputInfo.absIn,
    '-map', `0:${vIdx}`,
    '-fps_mode', 'passthrough',
  ];
  if (inputInfo.needsEvenScale) {
    decArgs.push('-vf', `scale=${outW}:${outH}`);
  }
  decArgs.push('-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1');

  const pyArgs = Array.isArray(workerArgsOverride)
    ? workerArgsOverride
    : [
        '-I', '-B', workerScript, 'video',
        '--model-id', modelSpec?.id || 'modnet',
        '--model-path', modelPath,
        '--width', String(outW),
        '--height', String(outH),
        '--infer-size', String(inferSize),
        '--temporal-ema', String(temporalEma),
        '--guided-radius', String(guidedRadius),
        '--provider', provider,
      ];

  const encScalePrefix = inputInfo.needsEvenScale ? `scale=${outW}:${outH},` : '';
  const encArgs = [
    '-nostdin', '-protocol_whitelist', 'file,pipe', '-v', 'error', '-y',
    '-i', inputInfo.absIn,
    '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${outW}x${outH}`, '-r', inputInfo.avgFpsStr, '-i', 'pipe:0',
  ];
  if (format === 'webm-alpha') {
    encArgs.push(
      '-filter_complex', `[0:${vIdx}]${encScalePrefix}format=rgba[fg];[fg][1:v:0]alphamerge,format=yuva420p[v]`,
      '-map', '[v]',
    );
    if (inputInfo.hasAudio) encArgs.push('-map', '0:a?', '-c:a', 'libopus', '-b:a', '128k');
    else encArgs.push('-an');
    encArgs.push('-fps_mode', 'passthrough', '-c:v', 'libvpx-vp9', '-crf', '24', '-b:v', '0', '-row-mt', '1', '-auto-alt-ref', '0', tmpOut);
  } else if (format === 'matte-pair') {
    encArgs.push(
      '-filter_complex', `[0:${vIdx}]${encScalePrefix}format=rgba[fg];[fg][1:v:0]alphamerge,alphaextract,format=yuvj420p[m]`,
      '-map', '[m]', '-an',
      '-fps_mode', 'passthrough', '-c:v', 'libx264', '-crf', '16', '-color_range', 'pc', '-movflags', '+faststart', tmpOut,
    );
  } else {
    encArgs.push(
      '-filter_complex', `[0:${vIdx}]${encScalePrefix}format=rgba[fg];[fg][1:v:0]alphamerge,format=yuva444p10le[v]`,
      '-map', '[v]',
    );
    if (inputInfo.hasAudio) encArgs.push('-map', '0:a?', '-c:a', 'pcm_s16le');
    else encArgs.push('-an');
    encArgs.push('-fps_mode', 'passthrough', '-c:v', 'prores_ks', '-profile:v', '4', tmpOut);
  }

  let alphaBytesTotal = 0;
  let decStderr = '';
  let pyStderr = '';
  let encStderr = '';
  let timedOut = false;

  try {
    const pipelineResult = await new Promise((resolve, reject) => {
      const dec = spawnFn(ffmpegBin, decArgs, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, shell: false });
      const worker = spawnFn(pythonBin, pyArgs, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: false, env: childEnv });
      const enc = spawnFn(ffmpegBin, encArgs, { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true, shell: false });

      const killAll = () => {
        for (const p of [dec, worker, enc]) {
          try { if (p && !p.killed) p.kill('SIGKILL'); } catch { /* ignore */ }
        }
      };

      const timer = setTimeout(() => {
        timedOut = true;
        killAll();
      }, timeoutMs);

      dec.stderr.on('data', (c) => { decStderr += c.toString('utf8'); });
      worker.stderr.on('data', (c) => { pyStderr += c.toString('utf8'); });
      enc.stderr.on('data', (c) => { encStderr += c.toString('utf8'); });

      // 防止早退管道 EPIPE 抛未捕获异常
      worker.stdin.on('error', () => {});
      enc.stdin.on('error', () => {});
      dec.stdout.on('error', () => {});
      worker.stdout.on('error', () => {});

      dec.stdout.pipe(worker.stdin);

      // Node 背压中继 + 精确字节计数
      worker.stdout.on('data', (chunk) => {
        alphaBytesTotal += chunk.length;
        if (!enc.stdin.destroyed && !enc.stdin.writableEnded) {
          const ok = enc.stdin.write(chunk);
          if (!ok) {
            worker.stdout.pause();
            enc.stdin.once('drain', () => {
              if (!worker.stdout.destroyed) worker.stdout.resume();
            });
          }
        }
      });
      worker.stdout.on('end', () => {
        if (!enc.stdin.destroyed && !enc.stdin.writableEnded) enc.stdin.end();
      });

      const statuses = { dec: null, worker: null, enc: null };
      let spawnErr = null;
      const checkDone = () => {
        if (statuses.dec === null || statuses.worker === null || statuses.enc === null) return;
        clearTimeout(timer);
        if (spawnErr) return reject(spawnErr);
        resolve(statuses);
      };

      const onClose = (key) => (code, signal) => {
        statuses[key] = { code, signal };
        if (code !== 0 && !timedOut) {
          // 任一阶段异常退出，尽快结束其余阻塞进程
          if (key === 'worker' && !enc.stdin.destroyed && !enc.stdin.writableEnded) enc.stdin.end();
        }
        checkDone();
      };
      const onError = (key) => (err) => {
        spawnErr = spawnErr || err;
        statuses[key] = { code: -1, signal: null };
        killAll();
        checkDone();
      };

      dec.on('close', onClose('dec'));
      worker.on('close', onClose('worker'));
      enc.on('close', onClose('enc'));
      dec.on('error', onError('dec'));
      worker.on('error', onError('worker'));
      enc.on('error', onError('enc'));
    });

    if (timedOut) {
      throw makeMattingError('MATTING_TIMEOUT', `视频流式抠像超过超时上限（>${timeoutMs}ms）`, EXIT_GATE_FAIL);
    }
    if (pipelineResult.worker.code !== 0) {
      if (pyStderr.includes('MATTING_PROVIDER_UNAVAILABLE')) {
        throw makeMattingError('MATTING_PROVIDER_UNAVAILABLE', pyStderr.trim(), EXIT_GATE_FAIL);
      }
      throw makeMattingError('MATTING_INFERENCE_FAILED', `Python 推理子进程异常退出（code=${pipelineResult.worker.code}）：${pyStderr.trim()}`, EXIT_GATE_FAIL);
    }
    if (pipelineResult.dec.code !== 0) {
      throw makeMattingError('MATTING_FFMPEG_ENCODE_FAILED', `FFmpeg 解码子进程失败（code=${pipelineResult.dec.code}）：${decStderr.trim()}`, EXIT_GATE_FAIL);
    }

    // 先做三重帧数守恒核验（若 worker 吐出半帧截断或缺失 WORKER_SUMMARY 会直接连带导致 enc 报错，须优先归因 MATTING_INFERENCE_FAILED）
    if (alphaBytesTotal <= 0 || alphaBytesTotal % alphaFrameBytes !== 0) {
      throw makeMattingError(
        'MATTING_INFERENCE_FAILED',
        `Alpha 字节流非整帧对齐（总计 ${alphaBytesTotal} 字节，单帧 ${alphaFrameBytes} 字节）`,
        EXIT_GATE_FAIL,
      );
    }
    const emittedAlphaFrames = alphaBytesTotal / alphaFrameBytes;
    const summary = parseWorkerSummary(pyStderr);
    if (!summary || summary.readFrames !== summary.writtenFrames || summary.writtenFrames !== emittedAlphaFrames) {
      throw makeMattingError(
        'MATTING_INFERENCE_FAILED',
        `WORKER_SUMMARY 帧计数回执缺失或失配（node=${emittedAlphaFrames}, summary=${JSON.stringify(summary)}）`,
        EXIT_GATE_FAIL,
      );
    }
    if (pipelineResult.enc.code !== 0) {
      throw makeMattingError('MATTING_FFMPEG_ENCODE_FAILED', `FFmpeg 封装子进程失败（code=${pipelineResult.enc.code}）：${encStderr.trim()}`, EXIT_GATE_FAIL);
    }
    const processedFrames = emittedAlphaFrames;
    if (inputInfo.nbFrames !== null && Math.abs(processedFrames - inputInfo.nbFrames) > 1) {
      throw makeMattingError(
        'MATTING_OUTPUT_VERIFY_FAILED',
        `流式实处理帧数 ${processedFrames} 与源流 nb_frames=${inputInfo.nbFrames} 偏差超过 ±1`,
        EXIT_GATE_FAIL,
      );
    }

    const verified = verifyVideoOutput({
      ffmpegBin,
      ffprobeBin,
      videoPath: tmpOut,
      format,
      expectedFrames: processedFrames,
      maxFrameDelta: 1,
      outW,
      outH,
      timeoutMs: Math.min(timeoutMs, 60000),
      fsMod,
      execFileSyncFn,
    });

    fsMod.renameSync(tmpOut, absOut);

    let metaPath = null;
    if (format === 'matte-pair') {
      const { sha256: sourceSha256 } = sha256FileStreamSync(inputInfo.absIn, fsMod);
      metaPath = writeMattePairMeta({
        outPath: absOut,
        inputInfo,
        sourceSha256,
        verifiedOut: verified,
        engine: 'modnet',
        licenseNotice: modelSpec?.license?.copyrightNotice || 'Copyright (c) ZHKKKe/MODNet authors. Licensed under Apache-2.0.',
        fsMod,
      });
    }

    return {
      ok: true,
      action: 'video',
      engine: 'modnet',
      format,
      activeProvider: summary.activeProvider || 'CPUExecutionProvider',
      input: {
        path: inputInfo.absIn,
        streamIndex: inputInfo.streamIndex,
        width: inputInfo.width,
        height: inputInfo.height,
        fpsRational: inputInfo.fpsRational,
        isVfr: inputInfo.isVfr,
        durationSec: inputInfo.durationSec,
        hasAudio: inputInfo.hasAudio,
        rotationApplied: inputInfo.rotationApplied,
      },
      output: {
        path: absOut,
        metaPath,
        sizeBytes: verified.sizeBytes,
        sha256: verified.sha256,
        codecName: verified.codecName,
        profile: verified.profile,
        pixFmt: verified.pixFmt,
        colorRange: verified.colorRange,
        hasAlpha: verified.hasAlpha,
        alphaModeTag: verified.alphaModeTag,
        expectedFrames: processedFrames,
        frameCount: verified.frameCount,
      },
      params: { inferSize, temporalEma, guidedRadius },
      elapsedMs: Math.round(performance.now() - started),
      warnings: [],
      guidance: `已完成 MODNet 流式人像抠像（${format}），共 ${verified.frameCount} 帧（切镜重置 ${summary.sceneCuts || 0} 次）。`,
    };
  } catch (err) {
    try { fsMod.unlinkSync(tmpOut); } catch { /* ignore */ }
    throw err;
  }
}
