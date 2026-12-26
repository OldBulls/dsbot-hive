import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  parseAndValidateCli,
  runImage,
  runProbe,
  runSetup,
  runVideo,
  runWarm,
} from '../portrait-matting.mjs';
import {
  MODELS_LOCK_PATH,
  VENV_LOCK_PATH,
  acquireSetupLock,
  assertSafePrivateTree,
  ensureAndVerifyPrivatePath,
  ensureMattingVenv,
  probeMediaTools,
  releaseSetupLock,
  validateProxyEnv,
  validateSafePath,
} from '../lib/matting/env-and-venv.mjs';
import {
  downloadModelWithMirrors,
  importLocalModelFile,
  loadModelsLock,
  validateModelsLock,
} from '../lib/matting/model-store.mjs';
import {
  probeVideoStream,
  verifyRgbaPngOutput,
  verifyVideoOutput,
  writeMattePairMeta,
} from '../lib/matting/ffmpeg-chromakey.mjs';
import {
  PORTRAIT_MATTING_STATUS_ZH,
  formatPortraitMattingStatusZh,
} from '../upgrade-audit.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const CLI = path.join(ROOT, 'scripts', 'portrait-matting.mjs');

const ALL_29_ERROR_CODES = Object.freeze([
  'MATTING_BAD_ARGS',
  'MATTING_UNKNOWN_FLAG',
  'MATTING_UNSAFE_PATH',
  'MATTING_SAME_IN_OUT',
  'MATTING_FFMPEG_MISSING',
  'MATTING_FFPROBE_MISSING',
  'MATTING_FFMPEG_UNSUPPORTED',
  'MATTING_CONSENT_REQUIRED',
  'MATTING_NOT_INSTALLED',
  'MATTING_LOCK_UNPINNED',
  'MATTING_PYTHON_INCOMPATIBLE',
  'MATTING_HARDWARE_INSUFFICIENT',
  'MATTING_UNSAFE_HOME_DIR',
  'MATTING_VENV_BUILD_FAILED',
  'MATTING_DOWNLOAD_FAILED',
  'MATTING_MODEL_FILE_MISSING',
  'MATTING_MODEL_SHA_MISMATCH',
  'MATTING_WARM_SELF_CHECK_FAILED',
  'MATTING_PROVIDER_UNAVAILABLE',
  'MATTING_INPUT_NOT_FOUND',
  'MATTING_INPUT_INVALID_MEDIA',
  'MATTING_INPUT_TOO_LARGE',
  'MATTING_OUTPUT_EXISTS',
  'MATTING_TIMEOUT',
  'MATTING_INFERENCE_FAILED',
  'MATTING_FFMPEG_ENCODE_FAILED',
  'MATTING_OUTPUT_VERIFY_FAILED',
  'MATTING_PROXY_UNSAFE',
  'MATTING_CONCURRENT_LOCK',
]);

const HIT_CODES = new Set();

function assertErrorCode(fnOrRes, expectedCode, expectedExit) {
  let errOrRes = fnOrRes;
  if (typeof fnOrRes === 'function') {
    try {
      errOrRes = fnOrRes();
      assert.fail(`期望抛出 ${expectedCode}，但正常返回：${JSON.stringify(errOrRes)}`);
    } catch (err) {
      if (err?.code === 'ERR_ASSERTION') throw err;
      errOrRes = err;
    }
  }
  assert.equal(errOrRes.code, expectedCode, `期望错误码 ${expectedCode}，实际 ${errOrRes?.code} (${errOrRes?.message || errOrRes?.error})`);
  if (expectedExit !== undefined) {
    assert.equal(errOrRes.exitCode, expectedExit, `期望退出码 ${expectedExit}，实际 ${errOrRes?.exitCode}`);
  }
  HIT_CODES.add(expectedCode);
}

async function assertAsyncErrorCode(promiseFn, expectedCode, expectedExit) {
  try {
    const res = await promiseFn();
    assert.fail(`期望异步抛出 ${expectedCode}，但正常返回：${JSON.stringify(res)}`);
  } catch (err) {
    if (err?.code === 'ERR_ASSERTION') throw err;
    assertErrorCode(err, expectedCode, expectedExit);
  }
}

function requireHostFfmpeg51() {
  const mt = probeMediaTools();
  assert.equal(
    mt.ffmpeg && mt.ffprobe && mt.ffmpegMeetsMin51 &&
    mt.codecs.vp9AlphaEncoder && mt.codecs.vp9AlphaDecoder &&
    mt.codecs.h264Encoder && mt.codecs.proresEncoder && mt.codecs.opusEncoder,
    true,
    `轨道 1 严禁静默 skip：运行环境必须具备 FFmpeg >= 5.1 与 5 项核心编解码器，实测=${JSON.stringify(mt)}`,
  );
  return mt;
}

function makeTinyPngBuffer({ width = 16, height = 16, colorType = 6 } = {}) {
  // 最小合法 PNG（用 zlib 动态造合法 8-bit RGB 或 RGBA PNG）
  const mt = probeMediaTools();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-png-'));
  try {
    const out = path.join(tmp, 't.png');
    const pixFmt = colorType === 6 ? 'rgba' : 'rgb24';
    execFileSync(mt.ffmpegBin, [
      '-nostdin', '-v', 'error', '-y',
      '-f', 'lavfi', '-i', `color=c=white:s=${width}x${height}:d=0.04`,
      '-frames:v', '1', '-pix_fmt', pixFmt, out,
    ], { windowsHide: true });
    return fs.readFileSync(out);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function findHostAnyPython() {
  for (const cand of ['python3', 'python']) {
    const r = spawnSync(cand, ['-c', 'import sys;print(sys.executable)'], { encoding: 'utf8', windowsHide: true });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
  }
  assert.fail('运行环境必须具备标准库 Python 以执行管道桩测试');
}

function makeSyntheticGreenScreenVideo(ffmpegBin, outPath, { width = 160, height = 120, fps = 24, duration = 0.5 } = {}) {
  execFileSync(ffmpegBin, [
    '-nostdin', '-v', 'error', '-y',
    '-f', 'lavfi', '-i', `color=c=0x00b140:s=${width}x${height}:r=${fps}:d=${duration}`,
    '-f', 'lavfi', '-i', `color=c=0xffffff:s=${Math.floor(width / 2)}x${Math.floor(height / 2)}:r=${fps}:d=${duration}`,
    '-f', 'lavfi', '-t', String(duration), '-i', 'sine=frequency=440:sample_rate=48000',
    '-filter_complex', `[0:v][1:v]overlay=${Math.floor(width / 4)}:${Math.floor(height / 4)}:shortest=1[v]`,
    '-map', '[v]', '-map', '2:a',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18',
    '-c:a', 'aac', '-b:a', '96k', '-shortest',
    outPath,
  ], { windowsHide: true, timeout: 30000 });
}

test('PM-A01: 洁净空环境 probe 纯只读零写入且恒退 0', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-a01-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const nonexistentHome = path.join(tmp, 'never-created-home');

  const res = runProbe({
    home: nonexistentHome,
    python: '__NONE__',
    ffmpegBin: '__NONE__',
    ffprobeBin: '__NONE__',
  });
  assert.equal(res.ok, true);
  assert.equal(res.exitCode, 0);
  assert.equal(res.optional, true);
  assert.equal(res.readOnly, true);
  assert.equal(res.status, 'prereq_missing');
  assert.equal(fs.existsSync(nonexistentHome), false, 'probe 绝不能创建 home 目录');
  assert.equal(res.modelCatalog.length, 2);
  const modnet = res.modelCatalog.find((m) => m.id === 'modnet');
  const biref = res.modelCatalog.find((m) => m.id === 'birefnet-lite');
  assert.equal(modnet.sizeMiB, 24.69);
  assert.equal(modnet.sizeBytes, 25888640);
  assert.equal(modnet.spdxLicense, 'Apache-2.0');
  assert.equal(biref.sizeMiB, 109.23);
  assert.equal(biref.sizeBytes, 114538221);
  assert.equal(biref.spdxLicense, 'MIT');
});

test('PM-A02: probe 识别 FFmpeg >= 5.1 编解码能力与 4.4.2 降级状态', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-a02-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const mt = requireHostFfmpeg51();
  const resOk = runProbe({
    home: path.join(tmp, 'h1'),
    python: '__NONE__',
    ffmpegBin: mt.ffmpegBin,
    ffprobeBin: mt.ffprobeBin,
  });
  assert.equal(resOk.exitCode, 0);
  assert.equal(resOk.mediaTools.ffmpegMeetsMin51, true);
  assert.equal(resOk.mediaTools.codecs.vp9AlphaEncoder, true);
  assert.equal(resOk.mediaTools.codecs.vp9AlphaDecoder, true);
  assert.equal(resOk.mediaTools.codecs.h264Encoder, true);
  assert.equal(resOk.mediaTools.codecs.proresEncoder, true);
  assert.equal(resOk.mediaTools.codecs.opusEncoder, true);
  assert.equal(resOk.status, 'chromakey_only');

  const oldExec = (bin, args) => {
    if (args.includes('-version')) {
      return bin.includes('ffprobe') ? 'ffprobe version 4.4.2\n' : 'ffmpeg version 4.4.2\nlibavutil 56. 70.100\n';
    }
    if (args.includes('-encoders')) return ' libvpx-vp9 libx264 prores_ks libopus ';
    if (args.includes('-decoders')) return ' libvpx-vp9 ';
    return '';
  };
  const resOld = runProbe({
    home: path.join(tmp, 'h2'),
    python: '__NONE__',
    ffmpegBin: '/mock/ffmpeg',
    ffprobeBin: '/mock/ffprobe',
    execFileSyncFn: oldExec,
  });
  assert.equal(resOld.exitCode, 0);
  assert.equal(resOld.mediaTools.ffmpegMeetsMin51, false);
  assert.equal(resOld.status, 'prereq_missing');
});

test('PM-A03: 未传 --yes 调 setup 拦截 MATTING_CONSENT_REQUIRED 且零写盘', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-a03-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const home = path.join(tmp, 'home-no-yes');
  const res = await runSetup({ yes: false, models: 'modnet', home });
  assertErrorCode(res, 'MATTING_CONSENT_REQUIRED', 1);
  assert.equal(fs.existsSync(home), false);
});

test('PM-A04: 未安装跑 warm / video(auto) / image(auto) 均报 MATTING_NOT_INSTALLED', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-a04-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const emptyHome = path.join(tmp, 'empty-home');
  const mt = requireHostFfmpeg51();
  const sampleMp4 = path.join(tmp, 'in.mp4');
  makeSyntheticGreenScreenVideo(mt.ffmpegBin, sampleMp4, { duration: 0.25 });
  const samplePng = path.join(tmp, 'in.png');
  fs.writeFileSync(samplePng, makeTinyPngBuffer());

  assertErrorCode(() => runWarm({ home: emptyHome }), 'MATTING_NOT_INSTALLED', 1);
  await assertAsyncErrorCode(
    () => runVideo({ input: sampleMp4, out: path.join(tmp, 'out.webm'), engine: 'auto', home: emptyHome }),
    'MATTING_NOT_INSTALLED',
    1,
  );
  assertErrorCode(
    () => runImage({ input: samplePng, out: path.join(tmp, 'out.png'), model: 'auto', home: emptyHome }),
    'MATTING_NOT_INSTALLED',
    1,
  );
});

test('PM-A05: 锁表 >=2 非 null 分站独立 revision 契约与未回填/黑名单拦截', () => {
  // ① 随包真实 models.lock.json 通过校验
  const realLock = loadModelsLock({ lockPath: MODELS_LOCK_PATH });
  assert.ok(realLock.models.modnet && realLock.models['birefnet-lite']);

  // ② 单站置 null（保留 2 个合法非 null 镜像）合法通过
  const twoMirrors = structuredClone(realLock);
  twoMirrors.models.modnet.mirrors['hf-mirror'] = null;
  assert.ok(validateModelsLock(twoMirrors));

  // ③ <2 非 null 镜像 / 占位符 / 含 rmbg 黑名单 / 同源 HF revision 不一致 → MATTING_LOCK_UNPINNED
  const onlyOne = structuredClone(realLock);
  onlyOne.models.modnet.mirrors['hf-mirror'] = null;
  onlyOne.models.modnet.mirrors.modelscope = null;
  assertErrorCode(() => validateModelsLock(onlyOne), 'MATTING_LOCK_UNPINNED', 1);

  const unpinned = structuredClone(realLock);
  unpinned.models.modnet.file.sha256 = '0'.repeat(64);
  assertErrorCode(() => validateModelsLock(unpinned), 'MATTING_LOCK_UNPINNED', 1);

  const blocked = structuredClone(realLock);
  blocked.models.modnet.displayName = 'briaai RMBG-1.4';
  assertErrorCode(() => validateModelsLock(blocked), 'MATTING_LOCK_UNPINNED', 1);

  const hfMismatch = structuredClone(realLock);
  hfMismatch.models.modnet.mirrors.huggingface.revision = '1'.repeat(40);
  hfMismatch.models.modnet.mirrors.huggingface.url = `https://huggingface.co/Xenova/modnet/resolve/${'1'.repeat(40)}/onnx/model.onnx`;
  assertErrorCode(() => validateModelsLock(hfMismatch), 'MATTING_LOCK_UNPINNED', 1);
});

test('PM-A06: CLI 参数错误、未知 Flag、同物理文件保护与输出已存在拦截', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-a06-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const mt = requireHostFfmpeg51();

  assertErrorCode(() => parseAndValidateCli(['unknown-cmd']), 'MATTING_BAD_ARGS', 2);
  assertErrorCode(() => parseAndValidateCli(['probe', '--unknown-flag']), 'MATTING_UNKNOWN_FLAG', 2);

  // CLI 实测未知无取值 Flag
  const rCli = spawnSync(process.execPath, [CLI, 'probe', '--unknown-flag', '--json'], { encoding: 'utf8', windowsHide: true });
  assert.equal(rCli.status, 2);
  assertErrorCode({ ...JSON.parse(rCli.stdout), exitCode: rCli.status }, 'MATTING_UNKNOWN_FLAG', 2);

  // --models all 配单文件 --model-file 报 MATTING_BAD_ARGS
  const singleFile = path.join(tmp, 'one.onnx');
  fs.writeFileSync(singleFile, 'stub');
  await assertAsyncErrorCode(
    () => runSetup({ yes: true, models: 'all', modelFile: singleFile, home: path.join(tmp, 'h') }),
    'MATTING_BAD_ARGS',
    2,
  );

  // 同物理文件保护 MATTING_SAME_IN_OUT
  const sameWebm = path.join(tmp, 'same.webm');
  makeSyntheticGreenScreenVideo(mt.ffmpegBin, path.join(tmp, 'src.mp4'), { duration: 0.2 });
  fs.copyFileSync(path.join(tmp, 'src.mp4'), sameWebm);
  await assertAsyncErrorCode(
    () => runVideo({ input: sameWebm, out: sameWebm, engine: 'chromakey', format: 'webm-alpha' }),
    'MATTING_SAME_IN_OUT',
    2,
  );

  // 输出已存在未传 --overwrite → MATTING_OUTPUT_EXISTS
  const existingOut = path.join(tmp, 'exists.webm');
  fs.writeFileSync(existingOut, 'already');
  await assertAsyncErrorCode(
    () => runVideo({ input: path.join(tmp, 'src.mp4'), out: existingOut, engine: 'chromakey', format: 'webm-alpha' }),
    'MATTING_OUTPUT_EXISTS',
    1,
  );
});

test('PM-A07: Windows / POSIX 路径安全拦截与跳过 ffmpeg.cmd', () => {
  for (const bad of [
    ['https://example.com/a.mp4', 'darwin'],
    ['\\\\server\\share\\a.mp4', 'win32'],
    ['C:\\work\\a.mp4:zone', 'win32'],
    ['C:\\work\\NUL.png', 'win32'],
    ['C:\\work\\out.png.', 'win32'],
    ['C:\\work\\a\x00b.mp4', 'darwin'],
  ]) {
    assertErrorCode(() => validateSafePath(bad[0], { platform: bad[1] }), 'MATTING_UNSAFE_PATH', 2);
  }
  let cmdCalled = false;
  const mtWin = probeMediaTools({
    ffmpegBin: 'C:\\tools\\ffmpeg.cmd',
    ffprobeBin: 'C:\\tools\\ffprobe.bat',
    platform: 'win32',
    execFileSyncFn: () => { cmdCalled = true; return 'ffmpeg version 7.0'; },
  });
  assert.equal(cmdCalled, false);
  assert.equal(mtWin.ffmpeg, false);
  assert.equal(mtWin.ffprobe, false);
});

test('PM-A08: Python 3.15 拦截与内存门槛硬检查', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-a08-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  // ① Python 3.15 → MATTING_PYTHON_INCOMPATIBLE
  const execPy315 = () => JSON.stringify(['/opt/homebrew/bin/python3.15', '3.15.0', true]);
  assertErrorCode(
    () => ensureMattingVenv({ mattingHome: path.join(tmp, 'h1'), explicitPython: '/opt/homebrew/bin/python3.15', execFileSyncFn: execPy315 }),
    'MATTING_PYTHON_INCOMPATIBLE',
    1,
  );

  // ② RAM 2 GiB 跑 setup → MATTING_HARDWARE_INSUFFICIENT
  const lowOs = { cpus: () => [1, 2], totalmem: () => 2 * (1024 ** 3) };
  await assertAsyncErrorCode(
    () => runSetup({ yes: true, models: 'modnet', home: path.join(tmp, 'h2'), osMod: lowOs }),
    'MATTING_HARDWARE_INSUFFICIENT',
    1,
  );

  // ③ RAM 6 GiB 下 birefnet-lite 显式 --infer-size 1024 → MATTING_HARDWARE_INSUFFICIENT
  const sixOs = { cpus: () => [1, 2], totalmem: () => 6 * (1024 ** 3) };
  const samplePng = path.join(tmp, 'in.png');
  fs.writeFileSync(samplePng, makeTinyPngBuffer());
  assertErrorCode(
    () => runImage({
      input: samplePng,
      out: path.join(tmp, 'out.png'),
      model: 'birefnet-lite',
      inferSize: '1024',
      pythonBinOverride: '/mock/py',
      modelPathOverride: '/mock/bi.onnx',
      osMod: sixOs,
    }),
    'MATTING_HARDWARE_INSUFFICIENT',
    1,
  );
});

test('PM-A09: 逐级软链守卫、privateStatus 权限强制复核与并发安装锁', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-a09-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  // ① 非受管 venv → MATTING_UNSAFE_HOME_DIR
  const h1 = path.join(tmp, 'h-unmanaged');
  fs.mkdirSync(path.join(h1, 'venv'), { recursive: true, mode: 0o700 });
  assertErrorCode(() => assertSafePrivateTree(h1), 'MATTING_UNSAFE_HOME_DIR', 1);

  // 软链路径 → MATTING_UNSAFE_HOME_DIR
  if (process.platform !== 'win32') {
    const realTarget = path.join(tmp, 'real-dir');
    fs.mkdirSync(realTarget, { mode: 0o700 });
    const symHome = path.join(tmp, 'sym-home');
    fs.symlinkSync(realTarget, symHome);
    assertErrorCode(() => assertSafePrivateTree(symHome), 'MATTING_UNSAFE_HOME_DIR', 1);
  }

  // ② chmod 失败（模拟权限停留在 0755）或 privateStatus.ok === false → MATTING_UNSAFE_HOME_DIR
  const h2 = path.join(tmp, 'h-badperm');
  fs.mkdirSync(h2, { mode: 0o755 });
  const fakeFsNoChmod = new Proxy(fs, {
    get(target, prop) {
      if (prop === 'chmodSync') return () => { throw new Error('EPERM'); };
      const v = target[prop];
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
  if (process.platform !== 'win32') {
    assertErrorCode(() => ensureAndVerifyPrivatePath(h2, { isDir: true, fsMod: fakeFsNoChmod }), 'MATTING_UNSAFE_HOME_DIR', 1);
  }
  assertErrorCode(
    () => ensureAndVerifyPrivatePath(h2, { isDir: true, privateStatusFn: () => ({ ok: false, warning: 'MOCK_FAIL' }) }),
    'MATTING_UNSAFE_HOME_DIR',
    1,
  );

  // ③ 正常加固后 privateStatus 通过
  const h3 = path.join(tmp, 'h-good');
  assert.equal(ensureAndVerifyPrivatePath(h3, { isDir: true }), true);

  // ④ 并发安装锁 → MATTING_CONCURRENT_LOCK
  const lk = acquireSetupLock(h3);
  try {
    assertErrorCode(() => acquireSetupLock(h3), 'MATTING_CONCURRENT_LOCK', 1);
  } finally {
    releaseSetupLock(lk);
  }
});

test('PM-A10: 代理凭据安全拦截与 venv 构建失败', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-a10-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  assertErrorCode(() => validateProxyEnv({ HTTPS_PROXY: 'http://user:pass@127.0.0.1:8080' }), 'MATTING_PROXY_UNSAFE', 1);

  const h = path.join(tmp, 'h-venv-fail');
  const mockPy = process.platform === 'win32' ? 'C:\\mock\\python3.12.exe' : '/mock/python3.12';
  const mockExecFail = (bin, args) => {
    if (args.includes('-c')) return JSON.stringify([mockPy, '3.12.3', true]);
    if (args.includes('venv')) throw new Error('venv failed');
    return '';
  };
  assertErrorCode(
    () => ensureMattingVenv({ mattingHome: h, explicitPython: mockPy, execFileSyncFn: mockExecFail }),
    'MATTING_VENV_BUILD_FAILED',
    1,
  );
});

test('PM-A11: 本地模拟镜像下载：主站 503 自动回退次站 + SHA 校验 + 限流熔断 + 非法重定向守卫', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-a11-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const payload = Buffer.alloc(1_048_576, 0x42);
  const sha = crypto.createHash('sha256').update(payload).digest('hex');
  const fakeSpec = {
    id: 'modnet',
    file: { filename: 'modnet.onnx', sizeBytes: payload.length, sha256: sha },
  };

  const mockHttpGet = (parsedUrl, _opts, cb) => {
    const req = new EventEmitter();
    req.destroy = () => {};
    queueMicrotask(() => {
      const res = new PassThrough();
      res.headers = {};
      if (parsedUrl.pathname === '/503') {
        res.statusCode = 503;
        cb(res);
        res.end('busy');
      } else if (parsedUrl.pathname === '/ok') {
        res.statusCode = 200;
        cb(res);
        res.end(payload);
      } else if (parsedUrl.pathname === '/bad-sha') {
        res.statusCode = 200;
        const b = Buffer.from(payload);
        b[0] ^= 0xff;
        cb(res);
        res.end(b);
      } else if (parsedUrl.pathname === '/oversize') {
        res.statusCode = 200;
        cb(res);
        res.end(Buffer.alloc(Math.ceil(payload.length * 1.15), 0x41));
      } else if (parsedUrl.pathname === '/redir-http') {
        res.statusCode = 302;
        res.headers.location = 'http://evil.example.com/a.onnx';
        cb(res);
        res.end();
      } else {
        res.statusCode = 404;
        cb(res);
        res.end();
      }
    });
    return req;
  };
  const base = 'https://mirror.example.org';

  // ① 主站 503 自动回退次站 200 + 精确 SHA 落盘
  const h1 = path.join(tmp, 'h1');
  const dlOk = await downloadModelWithMirrors({
    mattingHome: h1,
    modelSpec: fakeSpec,
    retriesPerMirror: 1,
    httpGetFn: mockHttpGet,
    mirrorOrderOverride: [
      { mirror: 'hf-mirror', url: `${base}/503`, revision: 'a'.repeat(40) },
      { mirror: 'modelscope', url: `${base}/ok`, revision: 'b'.repeat(40) },
    ],
  });
  assert.equal(dlOk.ok, true);
  assert.equal(dlOk.mirror, 'modelscope');
  assert.equal(dlOk.sha256, sha);

  // ② 改 1 字节 → MATTING_MODEL_SHA_MISMATCH 且清理 .part
  const h2 = path.join(tmp, 'h2');
  await assertAsyncErrorCode(
    () => downloadModelWithMirrors({
      mattingHome: h2,
      modelSpec: fakeSpec,
      retriesPerMirror: 1,
      httpGetFn: mockHttpGet,
      mirrorOrderOverride: [{ mirror: 'modelscope', url: `${base}/bad-sha`, revision: 'b'.repeat(40) }],
    }),
    'MATTING_MODEL_SHA_MISMATCH',
    1,
  );
  assert.equal(fs.readdirSync(path.join(h2, 'models')).length, 0);

  // ③ 超限流熔断 (sizeBytes * 1.05) + 重定向至 http:// → MATTING_DOWNLOAD_FAILED
  const h3 = path.join(tmp, 'h3');
  await assertAsyncErrorCode(
    () => downloadModelWithMirrors({
      mattingHome: h3,
      modelSpec: fakeSpec,
      retriesPerMirror: 1,
      httpGetFn: mockHttpGet,
      mirrorOrderOverride: [{ mirror: 'modelscope', url: `${base}/oversize`, revision: 'b'.repeat(40) }],
    }),
    'MATTING_DOWNLOAD_FAILED',
    1,
  );
  await assertAsyncErrorCode(
    () => downloadModelWithMirrors({
      mattingHome: h3,
      modelSpec: fakeSpec,
      retriesPerMirror: 1,
      httpGetFn: mockHttpGet,
      mirrorOrderOverride: [{ mirror: 'modelscope', url: `${base}/redir-http`, revision: 'b'.repeat(40) }],
    }),
    'MATTING_DOWNLOAD_FAILED',
    1,
  );
});

test('PM-A12: --model-file 离线导入校验（正例 / 缺失与 .. / 伪造哈希）', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-a12-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const payload = Buffer.alloc(1_048_576, 0x55);
  const sha = crypto.createHash('sha256').update(payload).digest('hex');
  const spec = { id: 'modnet', file: { filename: 'modnet.onnx', sizeBytes: payload.length, sha256: sha } };

  const goodFile = path.join(tmp, 'modnet.onnx');
  fs.writeFileSync(goodFile, payload);
  const h = path.join(tmp, 'home');
  const ok = importLocalModelFile({ mattingHome: h, modelSpec: spec, localSource: goodFile });
  assert.equal(ok.ok, true);
  assert.equal(ok.sha256, sha);

  assertErrorCode(
    () => importLocalModelFile({ mattingHome: h, modelSpec: spec, localSource: path.join(tmp, 'nonexistent.onnx') }),
    'MATTING_MODEL_FILE_MISSING',
    1,
  );
  assertErrorCode(
    () => importLocalModelFile({ mattingHome: h, modelSpec: spec, localSource: '../escape.onnx' }),
    'MATTING_MODEL_FILE_MISSING',
    1,
  );

  const fakeFile = path.join(tmp, 'fake.onnx');
  fs.writeFileSync(fakeFile, Buffer.alloc(1_048_576, 0x99));
  assertErrorCode(
    () => importLocalModelFile({ mattingHome: h, modelSpec: spec, localSource: fakeFile }),
    'MATTING_MODEL_SHA_MISMATCH',
    1,
  );
});

test('PM-A13: warm 自检失败与 Provider 不可用硬拦截', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-a13-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const home = path.join(tmp, 'h');
  ensureAndVerifyPrivatePath(home, { isDir: true });
  const venvDir = path.join(home, 'venv');
  const binDir = process.platform === 'win32' ? path.join(venvDir, 'Scripts') : path.join(venvDir, 'bin');
  fs.mkdirSync(binDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(venvDir, '.hive-managed'), '{}\n');
  fs.writeFileSync(path.join(binDir, process.platform === 'win32' ? 'python.exe' : 'python'), '#!/bin/sh\n');
  const modelsDir = path.join(home, 'models');
  fs.mkdirSync(modelsDir, { mode: 0o700 });

  // 造测试用 lock 文件与匹配小权重（1 MiB）
  const wBuf = Buffer.alloc(1_048_576, 0x33);
  const wSha = crypto.createHash('sha256').update(wBuf).digest('hex');
  fs.writeFileSync(path.join(modelsDir, 'modnet.onnx'), wBuf);
  const realLock = loadModelsLock();
  realLock.models.modnet.file.sizeBytes = wBuf.length;
  realLock.models.modnet.file.sha256 = wSha;
  const testLockPath = path.join(tmp, 'models.lock.json');
  fs.writeFileSync(testLockPath, JSON.stringify(realLock));

  const mockExecBadWarm = (bin, args) => {
    if (args.includes('-c')) return JSON.stringify({ onnxruntime: '1.23.2', numpy: '2.4.6', pillow: '11.3.0' });
    throw new Error('NaN tensor in self check');
  };
  assertErrorCode(
    () => runWarm({ home, models: 'modnet', modelsLockPath: testLockPath, execFileSyncFn: mockExecBadWarm }),
    'MATTING_WARM_SELF_CHECK_FAILED',
    1,
  );

  // 不支持的硬件加速 Provider（macOS 请求 dml，非 macOS 请求 coreml）→ MATTING_PROVIDER_UNAVAILABLE
  const badProvider = process.platform === 'darwin' ? 'dml' : 'coreml';
  assertErrorCode(
    () => runWarm({ home, models: 'modnet', provider: badProvider, modelsLockPath: testLockPath, execFileSyncFn: mockExecBadWarm }),
    'MATTING_PROVIDER_UNAVAILABLE',
    1,
  );
});

test('PM-A14: video 缺 ffmpeg/ffprobe、版本 <5.1 或缺编解码器退 3，且 image 免 ffmpeg', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-a14-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const dummyMp4 = path.join(tmp, 'a.mp4');
  fs.writeFileSync(dummyMp4, 'stub');

  await assertAsyncErrorCode(
    () => runVideo({ input: dummyMp4, out: path.join(tmp, 'o.webm'), engine: 'chromakey', ffmpegBin: '__NONE__', ffprobeBin: '__NONE__' }),
    'MATTING_FFMPEG_MISSING',
    3,
  );
  await assertAsyncErrorCode(
    () => runVideo({ input: dummyMp4, out: path.join(tmp, 'o.webm'), engine: 'chromakey', ffprobeBin: '__NONE__' }),
    'MATTING_FFPROBE_MISSING',
    3,
  );
  const oldExec = (bin, args) => {
    if (args.includes('-version')) return bin.includes('ffprobe') ? 'ffprobe version 4.4.2\n' : 'ffmpeg version 4.4.2\nlibavutil 56. 70.100\n';
    if (args.includes('-encoders')) return ' libvpx-vp9 libx264 ';
    if (args.includes('-decoders')) return ' libvpx-vp9 ';
    return '';
  };
  const mockFf = process.platform === 'win32' ? 'C:\\mock\\ffmpeg.exe' : '/mock/ffmpeg';
  const mockFp = process.platform === 'win32' ? 'C:\\mock\\ffprobe.exe' : '/mock/ffprobe';
  await assertAsyncErrorCode(
    () => runVideo({ input: dummyMp4, out: path.join(tmp, 'o.webm'), engine: 'chromakey', ffmpegBin: mockFf, ffprobeBin: mockFp, execFileSyncFn: oldExec }),
    'MATTING_FFMPEG_UNSUPPORTED',
    3,
  );

  // image 不依赖 ffmpeg（用桩 worker 输出合法 8-bit RGBA PNG）
  const inPng = path.join(tmp, 'in.png');
  const rgbaBuf = makeTinyPngBuffer({ width: 16, height: 16, colorType: 6 });
  fs.writeFileSync(inPng, rgbaBuf);
  const outPng = path.join(tmp, 'out.png');
  const mockImgWorker = (_py, args) => {
    const outIdx = args.indexOf('--out');
    fs.writeFileSync(args[outIdx + 1], rgbaBuf);
    return JSON.stringify({ ok: true, modelId: 'modnet', activeProvider: 'CPUExecutionProvider', width: 16, height: 16 });
  };
  const imgRes = runImage({
    input: inPng,
    out: outPng,
    model: 'modnet',
    pythonBinOverride: '/mock/py',
    modelPathOverride: '/mock/modnet.onnx',
    execFileSyncFn: mockImgWorker,
  });
  assert.equal(imgRes.ok, true);
  assert.equal(imgRes.exitCode, 0);
  assert.equal(imgRes.output.colorType, 'RGBA');
});

test('PM-A15: 输入缺失、损坏/仅封面流媒体与超配额拦截', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-a15-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const mt = requireHostFfmpeg51();

  await assertAsyncErrorCode(
    () => runVideo({ input: path.join(tmp, 'missing.mp4'), out: path.join(tmp, 'o.webm'), engine: 'chromakey' }),
    'MATTING_INPUT_NOT_FOUND',
    1,
  );

  const corrupt = path.join(tmp, 'corrupt.mp4');
  fs.writeFileSync(corrupt, 'not a video file');
  await assertAsyncErrorCode(
    () => runVideo({ input: corrupt, out: path.join(tmp, 'o.webm'), engine: 'chromakey' }),
    'MATTING_INPUT_INVALID_MEDIA',
    1,
  );

  // 仅含 attached_pic=1 无主视频流 → MATTING_INPUT_INVALID_MEDIA
  assertErrorCode(
    () => probeVideoStream('/mock/ffprobe', corrupt, {
      execFileSyncFn: () => JSON.stringify({
        format: { duration: '5.0' },
        streams: [{ index: 0, codec_type: 'video', width: 128, height: 128, disposition: { attached_pic: 1 } }],
      }),
    }),
    'MATTING_INPUT_INVALID_MEDIA',
    1,
  );

  // 超 --max-duration-sec → MATTING_INPUT_TOO_LARGE
  const shortMp4 = path.join(tmp, 'short.mp4');
  makeSyntheticGreenScreenVideo(mt.ffmpegBin, shortMp4, { duration: 1.0 });
  await assertAsyncErrorCode(
    () => runVideo({ input: shortMp4, out: path.join(tmp, 'o.webm'), engine: 'chromakey', maxDurationSec: 0.5 }),
    'MATTING_INPUT_TOO_LARGE',
    1,
  );
});

test('PM-A16: 零模型绿幕视频抠像三格式实测正例（webm-alpha / matte-pair yuvj420p+pc / prores4444 10/12le）', async (t) => {
  const mt = requireHostFfmpeg51();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-a16-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const srcMp4 = path.join(tmp, 'green.mp4');
  makeSyntheticGreenScreenVideo(mt.ffmpegBin, srcMp4, { width: 160, height: 120, fps: 24, duration: 0.5 });

  // ① webm-alpha（不传 --key-color，默认 0x00b140）
  const outWebm = path.join(tmp, 'out.webm');
  const rWebm = await runVideo({ input: srcMp4, out: outWebm, engine: 'chromakey', format: 'webm-alpha' });
  assert.equal(rWebm.ok, true);
  assert.equal(rWebm.output.codecName, 'vp9');
  assert.equal(rWebm.output.alphaModeTag, '1');
  const webmAlpha = execFileSync(mt.ffmpegBin, [
    '-nostdin', '-v', 'error', '-c:v', 'libvpx-vp9', '-i', outWebm,
    '-vf', 'alphaextract,format=gray', '-frames:v', '1', '-f', 'rawvideo', 'pipe:1',
  ], { windowsHide: true });
  assert.ok(webmAlpha[5 * 160 + 5] < 5, `webm 绿底 Alpha 应 <5，实测 ${webmAlpha[5 * 160 + 5]}`);
  assert.ok(webmAlpha[60 * 160 + 80] > 250, `webm 前景 Alpha 应 >250，实测 ${webmAlpha[60 * 160 + 80]}`);

  // ② matte-pair（全范围 yuvj420p + color_range=pc + .meta.json）
  const outMatte = path.join(tmp, 'out.matte.mp4');
  const rMatte = await runVideo({ input: srcMp4, out: outMatte, engine: 'chromakey', format: 'matte-pair' });
  assert.equal(rMatte.ok, true);
  assert.equal(rMatte.output.codecName, 'h264');
  assert.equal(rMatte.output.pixFmt, 'yuvj420p');
  assert.equal(rMatte.output.colorRange, 'pc');
  assert.ok(rMatte.output.metaPath && fs.existsSync(rMatte.output.metaPath));
  const metaJson = JSON.parse(fs.readFileSync(rMatte.output.metaPath, 'utf8'));
  assert.equal(metaJson.matteVideo.pixFmt, 'yuvj420p');
  assert.equal(metaJson.matteVideo.colorRange, 'pc');
  const matteGray = execFileSync(mt.ffmpegBin, [
    '-nostdin', '-v', 'error', '-i', outMatte,
    '-vf', 'format=gray', '-frames:v', '1', '-f', 'rawvideo', 'pipe:1',
  ], { windowsHide: true });
  assert.ok(matteGray[5 * 160 + 5] < 5, `matte-pair 绿底应 <5，实测 ${matteGray[5 * 160 + 5]}`);
  assert.ok(matteGray[60 * 160 + 80] > 250, `matte-pair 前景应 >250，实测 ${matteGray[60 * 160 + 80]}`);

  // ③ prores4444（profile 含 4444 + yuva444p10/12le + alphaextract）
  const outMov = path.join(tmp, 'out.mov');
  const rMov = await runVideo({ input: srcMp4, out: outMov, engine: 'chromakey', format: 'prores4444' });
  assert.equal(rMov.ok, true);
  assert.equal(rMov.output.codecName, 'prores');
  assert.ok(String(rMov.output.profile).includes('4444'));
  assert.match(rMov.output.pixFmt, /^yuva444p(10|12)le$/);
  const movAlpha = execFileSync(mt.ffmpegBin, [
    '-nostdin', '-v', 'error', '-i', outMov,
    '-vf', 'alphaextract,format=gray', '-frames:v', '1', '-f', 'rawvideo', 'pipe:1',
  ], { windowsHide: true });
  assert.ok(movAlpha[5 * 160 + 5] < 5, `prores4444 绿底应 <5，实测 ${movAlpha[5 * 160 + 5]}`);
  assert.ok(movAlpha[60 * 160 + 80] > 250, `prores4444 前景应 >250，实测 ${movAlpha[60 * 160 + 80]}`);
});

test('PM-A17: VFR 54 帧 -fps_mode passthrough、stream 0 attached_pic 避让、WORKER_SUMMARY 守恒与 rotation 90', async (t) => {
  const mt = requireHostFfmpeg51();
  const pyBin = findHostAnyPython();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-a17-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  // 纯标准库 Python 流式桩（0 第三方依赖）
  const stubWorker = path.join(tmp, 'stub_worker.py');
  fs.writeFileSync(stubWorker, [
    'import json, sys',
    'w, h = int(sys.argv[1]), int(sys.argv[2])',
    'fb = w * h * 3',
    'alpha_frame = bytes([200]) * (w * h)',
    'n = 0',
    'while True:',
    '    buf = bytearray()',
    '    while len(buf) < fb:',
    '        ch = sys.stdin.buffer.read(fb - len(buf))',
    '        if not ch: break',
    '        buf.extend(ch)',
    '    if not buf: break',
    '    if len(buf) != fb: sys.exit(2)',
    '    n += 1',
    '    sys.stdout.buffer.write(alpha_frame)',
    'sys.stdout.buffer.flush()',
    'sys.stderr.write("WORKER_SUMMARY " + json.dumps({"readFrames": n, "writtenFrames": n, "sceneCuts": 0, "activeProvider": "StubProvider"}) + "\\n")',
    'sys.stderr.flush()',
  ].join('\n'));

  // ① VFR 54 帧样片（30fps 1s = 30 帧 + 24fps 1s = 24 帧，r_frame_rate=120/1）
  const p30 = path.join(tmp, 'p30.mp4');
  const p24 = path.join(tmp, 'p24.mp4');
  const vfrMp4 = path.join(tmp, 'vfr54.mp4');
  execFileSync(mt.ffmpegBin, ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=64x64:r=30:d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-video_track_timescale', '12000', p30], { windowsHide: true });
  execFileSync(mt.ffmpegBin, ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=64x64:r=24:d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-video_track_timescale', '12000', p24], { windowsHide: true });
  const concatList = path.join(tmp, 'concat.txt');
  fs.writeFileSync(concatList, `file '${p30}'\nfile '${p24}'\n`);
  execFileSync(mt.ffmpegBin, ['-nostdin', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', concatList, '-c', 'copy', vfrMp4], { windowsHide: true });

  const outVfr = path.join(tmp, 'vfr-out.webm');
  const rVfr = await runVideo({
    input: vfrMp4,
    out: outVfr,
    engine: 'modnet',
    format: 'webm-alpha',
    env: { ...process.env, HIVE_TEST_PYTHON_BIN: pyBin },
    workerArgsOverride: [stubWorker, '64', '64'],
  });
  assert.equal(rVfr.ok, true);
  assert.equal(rVfr.output.expectedFrames, 54);
  assert.equal(rVfr.output.frameCount, 54);
  assert.equal(fs.readdirSync(tmp).filter((f) => f.endsWith('.png')).length, 0, '流式管线绝不落盘 PNG 帧');

  // ② 多流样片（stream 0=audio, stream 1=64x64 10 帧主视频, stream 2=128x128 attached_pic）+ stream 0=attached_pic 单元测试
  const coverJpg = path.join(tmp, 'cover.jpg');
  const main10 = path.join(tmp, 'main10.mp4');
  const multiMp4 = path.join(tmp, 'multi_stream1_attached.mp4');
  execFileSync(mt.ffmpegBin, ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=yellow:s=128x128:d=0.1', '-frames:v', '1', coverJpg], { windowsHide: true });
  execFileSync(mt.ffmpegBin, ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x00b140:s=64x64:r=20:d=0.5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', main10], { windowsHide: true });
  execFileSync(mt.ffmpegBin, [
    '-nostdin', '-v', 'error', '-y',
    '-f', 'lavfi', '-t', '0.5', '-i', 'sine=frequency=440:sample_rate=48000',
    '-i', main10, '-i', coverJpg,
    '-map', '0:a', '-map', '1:v', '-map', '2:v',
    '-c:a', 'aac', '-c:v:0', 'copy', '-c:v:1', 'mjpeg', '-disposition:v:1', 'attached_pic',
    multiMp4,
  ], { windowsHide: true });

  const outMulti = path.join(tmp, 'multi-out.webm');
  const rMulti = await runVideo({
    input: multiMp4,
    out: outMulti,
    engine: 'modnet',
    format: 'webm-alpha',
    env: { ...process.env, HIVE_TEST_PYTHON_BIN: pyBin },
    workerArgsOverride: [stubWorker, '64', '64'],
  });
  assert.equal(rMulti.ok, true);
  assert.equal(rMulti.input.streamIndex, 1, '必须精确选中非 0 主视频流 stream 1（而非硬编码 0:v:0）');
  assert.equal(rMulti.input.width, 64);
  assert.equal(rMulti.input.height, 64);
  assert.equal(rMulti.output.frameCount, 10);

  // 额外显式断言 stream 0 为 attached_pic=1、stream 1 为主视频时跳过 stream 0 选 stream 1
  const apFirstProbe = probeVideoStream('/mock/ffprobe', multiMp4, {
    execFileSyncFn: () => JSON.stringify({
      format: { duration: '0.5' },
      streams: [
        { index: 0, codec_type: 'video', codec_name: 'mjpeg', width: 128, height: 128, avg_frame_rate: '1/1', r_frame_rate: '1/1', duration: '0.5', nb_frames: '1', disposition: { attached_pic: 1 } },
        { index: 1, codec_type: 'video', codec_name: 'h264', width: 64, height: 64, avg_frame_rate: '20/1', r_frame_rate: '20/1', duration: '0.5', nb_frames: '10', disposition: { attached_pic: 0 } },
      ],
    }),
  });
  assert.equal(apFirstProbe.streamIndex, 1);
  assert.equal(apFirstProbe.width, 64);
  assert.equal(apFirstProbe.height, 64);

  // ③ rotation: 90 竖屏宽高翻转对齐（先生成源片，再用输入级 -display_rotation 90 -c copy 写入真实 Display Matrix side_data）
  const rotRaw = path.join(tmp, 'rot-raw.mp4');
  const rotMp4 = path.join(tmp, 'rot90.mp4');
  execFileSync(mt.ffmpegBin, [
    '-nostdin', '-v', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=0x00b140:s=96x64:r=20:d=0.25',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    rotRaw,
  ], { windowsHide: true });
  execFileSync(mt.ffmpegBin, [
    '-nostdin', '-v', 'error', '-y',
    '-display_rotation', '90', '-i', rotRaw,
    '-c', 'copy',
    rotMp4,
  ], { windowsHide: true });
  const rotProbe = probeVideoStream(mt.ffprobeBin, rotMp4);
  assert.equal(Math.abs(Math.round(rotProbe.rotationApplied)) % 180, 90);
  assert.equal(rotProbe.width, 64);
  assert.equal(rotProbe.height, 96);
});

test('PM-A20: 推理截断/缺回执、编码失败、三格式伪输出负例与超时清理', async (t) => {
  const mt = requireHostFfmpeg51();
  const pyBin = findHostAnyPython();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-a20-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const src = path.join(tmp, 'src.mp4');
  makeSyntheticGreenScreenVideo(mt.ffmpegBin, src, { width: 64, height: 64, fps: 20, duration: 0.25 });

  // ① 半帧截断与缺 WORKER_SUMMARY → MATTING_INFERENCE_FAILED
  const halfWorker = path.join(tmp, 'half.py');
  fs.writeFileSync(halfWorker, 'import sys\nsys.stdin.buffer.read()\nsys.stdout.buffer.write(b"\\x80"*100)\nsys.stdout.buffer.flush()\n');
  await assertAsyncErrorCode(
    () => runVideo({
      input: src, out: path.join(tmp, 'h.webm'), engine: 'modnet', format: 'webm-alpha',
      env: { ...process.env, HIVE_TEST_PYTHON_BIN: pyBin }, workerArgsOverride: [halfWorker],
    }),
    'MATTING_INFERENCE_FAILED',
    1,
  );

  const noSumWorker = path.join(tmp, 'nosum.py');
  fs.writeFileSync(noSumWorker, 'import sys\nd=sys.stdin.buffer.read()\nn=len(d)//(64*64*3)\nsys.stdout.buffer.write(b"\\x80"*(n*64*64))\nsys.stdout.buffer.flush()\n');
  await assertAsyncErrorCode(
    () => runVideo({
      input: src, out: path.join(tmp, 'ns.webm'), engine: 'modnet', format: 'webm-alpha',
      env: { ...process.env, HIVE_TEST_PYTHON_BIN: pyBin }, workerArgsOverride: [noSumWorker],
    }),
    'MATTING_INFERENCE_FAILED',
    1,
  );

  // ② 编码失败 → MATTING_FFMPEG_ENCODE_FAILED
  await assertAsyncErrorCode(
    () => runVideo({
      input: src, out: path.join(tmp, 'encfail.webm'), engine: 'chromakey', format: 'webm-alpha',
      ffmpegBin: mt.ffmpegBin, ffprobeBin: mt.ffprobeBin,
      execFileSyncFn: (bin, args) => {
        if (args.includes('-version')) return 'ffmpeg version 7.0\n';
        if (args.includes('-encoders') || args.includes('-decoders')) return ' libvpx-vp9 libx264 prores_ks libopus ';
        if (args.includes('-show_streams')) {
          return JSON.stringify({ format: { duration: '0.25' }, streams: [{ index: 0, codec_type: 'video', width: 64, height: 64, avg_frame_rate: '20/1', r_frame_rate: '20/1', duration: '0.25', nb_frames: '5' }] });
        }
        throw new Error('simulated ffmpeg encode failure');
      },
    }),
    'MATTING_FFMPEG_ENCODE_FAILED',
    1,
  );

  // ③ 四类伪输出负例（普通无 alpha_mode WebM / ProRes 422 / TV-range yuv420p MP4 / 非 RGBA PNG）→ MATTING_OUTPUT_VERIFY_FAILED
  const plainWebm = path.join(tmp, 'plain.webm');
  execFileSync(mt.ffmpegBin, ['-nostdin', '-v', 'error', '-y', '-i', src, '-an', '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuv420p', plainWebm], { windowsHide: true });
  assertErrorCode(
    () => verifyVideoOutput({ ffmpegBin: mt.ffmpegBin, ffprobeBin: mt.ffprobeBin, videoPath: plainWebm, format: 'webm-alpha', expectedFrames: 5, outW: 64, outH: 64 }),
    'MATTING_OUTPUT_VERIFY_FAILED',
    1,
  );

  const prores422 = path.join(tmp, 'p422.mov');
  execFileSync(mt.ffmpegBin, ['-nostdin', '-v', 'error', '-y', '-i', src, '-an', '-c:v', 'prores_ks', '-profile:v', '2', '-pix_fmt', 'yuv422p10le', prores422], { windowsHide: true });
  assertErrorCode(
    () => verifyVideoOutput({ ffmpegBin: mt.ffmpegBin, ffprobeBin: mt.ffprobeBin, videoPath: prores422, format: 'prores4444', expectedFrames: 5, outW: 64, outH: 64 }),
    'MATTING_OUTPUT_VERIFY_FAILED',
    1,
  );

  const tvMp4 = path.join(tmp, 'tv.mp4');
  execFileSync(mt.ffmpegBin, ['-nostdin', '-v', 'error', '-y', '-i', src, '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-color_range', 'tv', tvMp4], { windowsHide: true });
  assertErrorCode(
    () => verifyVideoOutput({ ffmpegBin: mt.ffmpegBin, ffprobeBin: mt.ffprobeBin, videoPath: tvMp4, format: 'matte-pair', expectedFrames: 5, outW: 64, outH: 64 }),
    'MATTING_OUTPUT_VERIFY_FAILED',
    1,
  );

  const rgbPng = path.join(tmp, 'rgb.png');
  fs.writeFileSync(rgbPng, makeTinyPngBuffer({ width: 16, height: 16, colorType: 2 }));
  assertErrorCode(() => verifyRgbaPngOutput(rgbPng, { expectedWidth: 16, expectedHeight: 16 }), 'MATTING_OUTPUT_VERIFY_FAILED', 1);

  // ④ 超时清理（零 .part 残片）→ MATTING_TIMEOUT
  const slowWorker = path.join(tmp, 'slow.py');
  fs.writeFileSync(slowWorker, 'import time\ntime.sleep(5)\n');
  await assertAsyncErrorCode(
    () => runVideo({
      input: src, out: path.join(tmp, 'to.webm'), engine: 'modnet', format: 'webm-alpha',
      timeoutMs: 80, env: { ...process.env, HIVE_TEST_PYTHON_BIN: pyBin }, workerArgsOverride: [slowWorker],
    }),
    'MATTING_TIMEOUT',
    1,
  );
  assert.equal(fs.readdirSync(tmp).filter((f) => f.includes('.part.')).length, 0, '超时后不得残留 .part 临时文件');
});

test('PM-A21: SKILL.lock 锁定 director-cut-studio v0.7.2 与 skill-guard 自检通过', () => {
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'SKILL.lock'), 'utf8'));
  const dcs = lock.sources.find((s) => s.id === 'director-cut-studio');
  assert.ok(dcs);
  assert.equal(dcs.pinnedCommitSha, '71c9dbe014631704bb4707e113d1d7a4451ba4b4');
  assert.equal(dcs.tarballSha256, '5744805023e9b248e80160342bc60c89a6cdbf8cb4bbb732cb808b468d81beb1');

  const rGuard = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'skill-guard.mjs'), '--self-check'], { encoding: 'utf8', cwd: ROOT, windowsHide: true });
  assert.equal(rGuard.status, 0, rGuard.stderr || rGuard.stdout);
});

test('PM-R2-01 (P1-1): birefnet-lite 固定 1024 拒 512 显式参数 + 低内存 <8 GiB 防 OOM 与 auto 路由至 modnet', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-r2-p1-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const home = path.join(tmp, 'h');
  ensureAndVerifyPrivatePath(home, { isDir: true });
  const venvDir = path.join(home, 'venv');
  const binDir = process.platform === 'win32' ? path.join(venvDir, 'Scripts') : path.join(venvDir, 'bin');
  fs.mkdirSync(binDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(venvDir, '.hive-managed'), '{}\n');
  fs.writeFileSync(path.join(binDir, process.platform === 'win32' ? 'python.exe' : 'python'), '#!/bin/sh\n');
  const modelsDir = path.join(home, 'models');
  fs.mkdirSync(modelsDir, { mode: 0o700 });

  const biBuf = Buffer.alloc(1_048_576, 0x21);
  const moBuf = Buffer.alloc(1_048_576, 0x22);
  fs.writeFileSync(path.join(modelsDir, 'birefnet_lite_fp16.onnx'), biBuf);
  fs.writeFileSync(path.join(modelsDir, 'modnet.onnx'), moBuf);
  const testLock = loadModelsLock();
  assert.equal(testLock.models['birefnet-lite'].inputSpec.fixedInputSize, 1024);
  assert.equal(testLock.models['birefnet-lite'].hardwareMin.ramGiB, 8);
  assert.equal(testLock.models['birefnet-lite'].hardwareMin.ramGiB512, undefined);
  testLock.models['birefnet-lite'].file.sizeBytes = biBuf.length;
  testLock.models['birefnet-lite'].file.sha256 = crypto.createHash('sha256').update(biBuf).digest('hex');
  testLock.models.modnet.file.sizeBytes = moBuf.length;
  testLock.models.modnet.file.sha256 = crypto.createHash('sha256').update(moBuf).digest('hex');
  const lockPath = path.join(tmp, 'models.lock.json');
  fs.writeFileSync(lockPath, JSON.stringify(testLock));

  const inPng = path.join(tmp, 'in.png');
  const rgbaBuf = makeTinyPngBuffer({ width: 16, height: 16, colorType: 6 });
  fs.writeFileSync(inPng, rgbaBuf);
  const lowRamOs = { cpus: () => os.cpus(), totalmem: () => 6 * (1024 ** 3) };
  const highRamOs = { cpus: () => os.cpus(), totalmem: () => 16 * (1024 ** 3) };

  const seenCalls = [];
  const mockExec = (_bin, args) => {
    if (args.includes('-c')) return JSON.stringify({ onnxruntime: '1.23.2', numpy: '2.4.6', pillow: '11.3.0' });
    const mid = args[args.indexOf('--model-id') + 1];
    const sz = Number(args[args.indexOf('--infer-size') + 1]);
    seenCalls.push({ mid, sz });
    fs.writeFileSync(args[args.indexOf('--out') + 1], rgbaBuf);
    return JSON.stringify({ ok: true, modelId: mid, activeProvider: 'CPUExecutionProvider', width: 16, height: 16, inferWidth: sz, inferHeight: sz });
  };

  // ① 显式指定 birefnet-lite + --infer-size 512 必须直接报 MATTING_BAD_ARGS（绝不静默覆盖成 1024）
  assertErrorCode(
    () => runImage({ input: inPng, out: path.join(tmp, 'bad512.png'), model: 'birefnet-lite', inferSize: '512', home, modelsLockPath: lockPath, osMod: highRamOs, execFileSyncFn: mockExec }),
    'MATTING_BAD_ARGS',
    2,
  );

  // ② 低内存 (6 GiB < 8 GiB) 强选 birefnet-lite（含 --infer-size auto）必须报 MATTING_HARDWARE_INSUFFICIENT
  assertErrorCode(
    () => runImage({ input: inPng, out: path.join(tmp, 'oom.png'), model: 'birefnet-lite', inferSize: 'auto', home, modelsLockPath: lockPath, osMod: lowRamOs, execFileSyncFn: mockExec }),
    'MATTING_HARDWARE_INSUFFICIENT',
    1,
  );

  // ③ 低内存 (6 GiB < 8 GiB) + --model auto 自动路由到 modnet (512)，绝不触发 1024 OOM
  const rLowAuto = runImage({
    input: inPng, out: path.join(tmp, 'low-auto.png'), model: 'auto', inferSize: 'auto',
    home, modelsLockPath: lockPath, osMod: lowRamOs, execFileSyncFn: mockExec,
  });
  assert.equal(rLowAuto.ok, true);
  assert.equal(rLowAuto.model, 'modnet');
  assert.equal(rLowAuto.params.inferSize, 512);
  assert.deepEqual(seenCalls.at(-1), { mid: 'modnet', sz: 512 });

  // ④ 高内存 (16 GiB) + --model auto 自动选用 birefnet-lite (1024)
  const rHighAuto = runImage({
    input: inPng, out: path.join(tmp, 'high-auto.png'), model: 'auto', inferSize: 'auto',
    home, modelsLockPath: lockPath, osMod: highRamOs, execFileSyncFn: mockExec,
  });
  assert.equal(rHighAuto.ok, true);
  assert.equal(rHighAuto.model, 'birefnet-lite');
  assert.equal(rHighAuto.params.inferSize, 1024);
  assert.deepEqual(seenCalls.at(-1), { mid: 'birefnet-lite', sz: 1024 });

  // ⑤ 仅装 birefnet-lite（无 modnet）且低内存 < 8 GiB 时，--model auto 报 MATTING_HARDWARE_INSUFFICIENT
  fs.unlinkSync(path.join(modelsDir, 'modnet.onnx'));
  assertErrorCode(
    () => runImage({ input: inPng, out: path.join(tmp, 'only-bi-low.png'), model: 'auto', inferSize: 'auto', home, modelsLockPath: lockPath, osMod: lowRamOs, execFileSyncFn: mockExec }),
    'MATTING_HARDWARE_INSUFFICIENT',
    1,
  );
});

test('PM-R2-02 (P2-2 & P2-3): probe 缺 FFmpeg 报 partial（不谎称 ready）+ upgrade-audit 5 枚举全对齐无死分支', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-r2-p2-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const home = path.join(tmp, 'h');
  ensureAndVerifyPrivatePath(home, { isDir: true });
  const venvDir = path.join(home, 'venv');
  const binDir = process.platform === 'win32' ? path.join(venvDir, 'Scripts') : path.join(venvDir, 'bin');
  fs.mkdirSync(binDir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(venvDir, '.hive-managed'), '{}\n');
  fs.writeFileSync(path.join(binDir, process.platform === 'win32' ? 'python.exe' : 'python'), '#!/bin/sh\n');
  const modelsDir = path.join(home, 'models');
  fs.mkdirSync(modelsDir, { mode: 0o700 });
  const moBuf = Buffer.alloc(1_048_576, 0x22);
  fs.writeFileSync(path.join(modelsDir, 'modnet.onnx'), moBuf);
  const testLock = loadModelsLock();
  testLock.models.modnet.file.sizeBytes = moBuf.length;
  testLock.models.modnet.file.sha256 = crypto.createHash('sha256').update(moBuf).digest('hex');
  const lockPath = path.join(tmp, 'models.lock.json');
  fs.writeFileSync(lockPath, JSON.stringify(testLock));

  const mockVenvExec = (_bin, args) => {
    if (args.includes('-c')) return JSON.stringify({ onnxruntime: '1.23.2', numpy: '2.4.6', pillow: '11.3.0' });
    return '';
  };

  // venv + 模型就绪，但无 ffmpeg/ffprobe → 必须报 status="partial", imageReady=true, videoReady=false
  const pNoFf = runProbe({
    home,
    ffmpegBin: '__NONE__',
    ffprobeBin: '__NONE__',
    modelsLockPath: lockPath,
    execFileSyncFn: mockVenvExec,
  });
  assert.equal(pNoFf.status, 'partial');
  assert.equal(pNoFf.imageReady, true);
  assert.equal(pNoFf.videoReady, false);
  assert.ok(pNoFf.missingVideoReasons.length >= 2);
  assert.match(pNoFf.guidance, /暂不可运行 video/);

  // upgrade-audit 中文映射严格对齐 5 个真实 runProbe 枚举，无死分支
  const expectedKeys = ['ready', 'partial', 'chromakey_only', 'not_installed', 'prereq_missing'];
  assert.deepEqual(Object.keys(PORTRAIT_MATTING_STATUS_ZH).sort(), [...expectedKeys].sort());
  for (const k of expectedKeys) {
    const label = formatPortraitMattingStatusZh(k);
    assert.ok(typeof label === 'string' && label.length >= 2 && !/^[a-z_]+$/i.test(label), `状态 ${k} 须有中文标签`);
  }
  assert.equal(formatPortraitMattingStatusZh('partial'), '部分就绪（仅静态图）');
});

test('PM-R2-03 (P2-1 & P2-4): matting_worker.py 零弃用 Pillow mode= 参数 + writeMattePairMeta 源帧数与输出帧数分列', (t) => {
  // P2-1 静态守卫：matting_worker.py 中不得残留 Image.fromarray(..., mode=...)
  const workerSrc = fs.readFileSync(path.join(ROOT, 'scripts', 'lib', 'matting', 'matting_worker.py'), 'utf8');
  assert.doesNotMatch(workerSrc, /Image\.fromarray\([^)]*mode\s*=/);

  // P2-4：sourceVideo.frameCount 必须取 inputInfo.probedFrames，matteVideo.frameCount 取 verifiedOut.frameCount
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-r2-p4-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const outMp4 = path.join(tmp, 'out-matte.mp4');
  const metaPath = writeMattePairMeta({
    outPath: outMp4,
    inputInfo: {
      absIn: path.join(tmp, 'src.mp4'),
      streamIndex: 0,
      width: 1920,
      height: 1080,
      fpsRational: [30, 1],
      durationSec: 4.0,
      probedFrames: 120,
    },
    sourceSha256: 'a'.repeat(64),
    verifiedOut: {
      sha256: 'b'.repeat(64),
      sizeBytes: 12345,
      codecName: 'h264',
      pixFmt: 'yuvj420p',
      colorRange: 'pc',
      frameCount: 119,
    },
    engine: 'modnet',
    licenseNotice: 'Apache-2.0',
  });
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  assert.equal(meta.sourceVideo.frameCount, 120, 'sourceVideo.frameCount 必须等于源片 probedFrames');
  assert.equal(meta.matteVideo.frameCount, 119, 'matteVideo.frameCount 必须等于输出 verifiedOut.frameCount');
});

test('PM-META: §3.3 全部 29 个错误码 100% 逐码实测断言覆盖核验', () => {
  const missing = ALL_29_ERROR_CODES.filter((c) => !HIT_CODES.has(c));
  assert.equal(ALL_29_ERROR_CODES.length, 29);
  assert.deepEqual(missing, [], `以下错误码未被显式断言覆盖：${missing.join(', ')}`);
});
