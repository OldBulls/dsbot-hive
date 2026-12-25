/**
 * dsbot-hive 2.17.0: 外置可选人像抠像 —— 轨道 2 真机授权 E2E 签收测试（PM-A18 / PM-A19 / PM-A22b）
 *
 * 运行前提：须先获用户明确授权并执行
 *   node scripts/portrait-matting.mjs setup --yes --models all --home <e2eHome> --json
 * 然后执行：
 *   HIVE_MATTING_HOME=<e2eHome> node --test scripts/test/portrait-matting-e2e.mjs
 *
 * 硬纪律：缺少真实 venv 或已校验模型权重时直接 assert.fail 退 1，绝不静默 skip 假绿！
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runImage, runProbe, runVideo, runWarm } from '../portrait-matting.mjs';
import {
  WORKER_SCRIPT_PATH,
  defaultMattingHome,
  inspectInstalledVenv,
  probeMediaTools,
} from '../lib/matting/env-and-venv.mjs';
import { inspectModelStatus, loadModelsLock } from '../lib/matting/model-store.mjs';
import { verifyRgbaPngOutput } from '../lib/matting/ffmpeg-chromakey.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MATTING_HOME = defaultMattingHome(process.env);

function requireRealMattingEnv() {
  const mt = probeMediaTools();
  assert.equal(mt.ffmpeg && mt.ffprobe && mt.ffmpegMeetsMin51, true, 'E2E 必须具备本机 FFmpeg >= 5.1');
  const venv = inspectInstalledVenv(MATTING_HOME);
  assert.equal(venv.ready, true, `E2E 禁 skip：请先授权运行 setup --yes --models all --home ${MATTING_HOME}`);
  const lock = loadModelsLock();
  for (const id of ['modnet', 'birefnet-lite']) {
    const st = inspectModelStatus(MATTING_HOME, lock.models[id], { verifySha: true });
    assert.equal(st.installed && st.sha256Verified, true, `E2E 禁 skip：模型 ${id} 未安装或 SHA-256 校验未通过`);
  }
  return { mt, venv };
}

test('PM-A18: numpy 算子数学验证 + 真实 MODNet ONNX 视频流式抠像（54 帧 VFR + 60 帧 CFR）', async (t) => {
  const { mt, venv } = requireRealMattingEnv();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-e2e-a18-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  // 1) 纯 numpy 算子数学实测：静止微噪方差降 >=50%、位移区 beta->0、切镜 >0.22 重置、32 倍数对齐
  const pyCheck = `
import json, sys
import numpy as np
sys.path.insert(0, ${JSON.stringify(path.dirname(WORKER_SCRIPT_PATH))})
import matting_worker as mw

assert mw.align_dims_32(1080, 1920, 512, 896) == (512, 896)
rng = np.random.default_rng(42)
base = np.full((64, 64), 0.7, dtype=np.float32)
luma = np.full((64, 64), 0.5, dtype=np.float32)
raw_seq, sm_seq = [], []
pa, pl = None, None
for _ in range(20):
    a = np.clip(base + rng.normal(0, 0.015, (64, 64)).astype(np.float32), 0.0, 1.0)
    raw_seq.append(a)
    pa, cut = mw.adaptive_ema_step(a, luma, pa, pl, 0.65)
    assert not cut
    pl = luma
    sm_seq.append(pa)
var_raw = float(np.var(np.stack(raw_seq[5:], axis=0), axis=0).mean())
var_sm = float(np.var(np.stack(sm_seq[5:], axis=0), axis=0).mean())
assert var_sm <= var_raw * 0.5, f"EMA 方差下降不足: raw={var_raw}, sm={var_sm}"

# 高运动区 beta -> 0 无残影
moved = np.full((64, 64), 0.0, dtype=np.float32)
moved[:, 32:] = 1.0
sm_move, _ = mw.adaptive_ema_step(moved, luma, np.zeros((64, 64), dtype=np.float32), luma, 0.65)
assert float(sm_move[:, 32:].mean()) > 0.99, "高运动区未放行新前景"

# 切镜 (>0.22 亮度跳变) 立即重置
bright = np.full((64, 64), 0.9, dtype=np.float32)
sm_cut, is_cut = mw.adaptive_ema_step(moved, bright, np.ones((64, 64), dtype=np.float32), np.zeros((64, 64), dtype=np.float32), 0.65)
assert is_cut and np.allclose(sm_cut, moved), "切镜未重置 EMA"

# Fast Guided Filter 上采样回原尺寸且值域合法（含 radius=4 与 radius=0 零弃用警告）
gf = mw.fast_guided_filter(luma, moved, np.full((128, 128), 0.5, dtype=np.float32), radius=4)
assert gf.shape == (128, 128) and float(gf.min()) >= 0.0 and float(gf.max()) <= 1.0
gf0 = mw.fast_guided_filter(luma, moved, np.full((128, 128), 0.5, dtype=np.float32), radius=0)
assert gf0.shape == (128, 128) and float(gf0.min()) >= 0.0 and float(gf0.max()) <= 1.0
print(json.dumps({"ok": True, "varRaw": var_raw, "varSm": var_sm}))
`;
  const opOut = JSON.parse(execFileSync(venv.pythonBin, ['-I', '-B', '-W', 'error::DeprecationWarning', '-c', pyCheck], { encoding: 'utf8', windowsHide: true }));
  assert.equal(opOut.ok, true);

  // 2) warm 真推理自检
  const wRes = runWarm({ home: MATTING_HOME, models: 'all' });
  assert.equal(wRes.ok, true);

  // 3) 真实 MODNet 跑 60 帧 CFR（含音轨）与 54 帧 VFR
  const cfrMp4 = path.join(tmp, 'cfr60.mp4');
  execFileSync(mt.ffmpegBin, [
    '-nostdin', '-v', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=0x1e293b:s=320x240:r=30:d=2',
    '-f', 'lavfi', '-i', 'color=c=0xf5cba7:s=100x160:r=30:d=2',
    '-f', 'lavfi', '-t', '2', '-i', 'sine=frequency=440:sample_rate=48000',
    '-filter_complex', '[0:v][1:v]overlay=110:50:shortest=1[v]',
    '-map', '[v]', '-map', '2:a',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest',
    cfrMp4,
  ], { windowsHide: true });

  const cfrOut = path.join(tmp, 'cfr60-alpha.webm');
  const rCfr = await runVideo({ input: cfrMp4, out: cfrOut, engine: 'modnet', format: 'webm-alpha', home: MATTING_HOME });
  assert.equal(rCfr.ok, true);
  assert.equal(rCfr.output.codecName, 'vp9');
  assert.equal(rCfr.output.alphaModeTag, '1');
  assert.equal(rCfr.output.frameCount, rCfr.output.expectedFrames);

  const p30 = path.join(tmp, 'p30.mp4');
  const p24 = path.join(tmp, 'p24.mp4');
  const vfrMp4 = path.join(tmp, 'vfr54.mp4');
  execFileSync(mt.ffmpegBin, ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x223344:s=256x256:r=30:d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-video_track_timescale', '12000', p30], { windowsHide: true });
  execFileSync(mt.ffmpegBin, ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x334455:s=256x256:r=24:d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-video_track_timescale', '12000', p24], { windowsHide: true });
  const cList = path.join(tmp, 'c.txt');
  fs.writeFileSync(cList, `file '${p30}'\nfile '${p24}'\n`);
  execFileSync(mt.ffmpegBin, ['-nostdin', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', cList, '-c', 'copy', vfrMp4], { windowsHide: true });

  const vfrOut = path.join(tmp, 'vfr54-alpha.webm');
  const rVfr = await runVideo({ input: vfrMp4, out: vfrOut, engine: 'modnet', format: 'webm-alpha', home: MATTING_HOME });
  assert.equal(rVfr.ok, true);
  assert.equal(rVfr.output.expectedFrames, 54);
  assert.equal(rVfr.output.frameCount, 54);
});

test('PM-A19: 真实 BiRefNet_lite FP16 与 MODNet 静态图片抠像（RGBA PNG + mask.png）', (t) => {
  const { venv } = requireRealMattingEnv();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-e2e-a19-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  // 用 Pillow 合成含清晰人像剪影的测试图（避免外部图片依赖）
  const sampleImg = path.join(tmp, 'portrait.png');
  const genPy = `
from PIL import Image, ImageDraw
im = Image.new("RGB", (384, 512), (25, 45, 70))
d = ImageDraw.Draw(im)
d.ellipse((128, 70, 256, 210), fill=(235, 195, 165))
d.rounded_rectangle((84, 215, 300, 512), radius=48, fill=(210, 80, 60))
im.save(${JSON.stringify(sampleImg)}, format="PNG")
`;
  execFileSync(venv.pythonBin, ['-I', '-B', '-c', genPy], { windowsHide: true });

  // ① BiRefNet-Lite 1024 档
  const outBi = path.join(tmp, 'subject-bi.png');
  const rBi = runImage({ input: sampleImg, out: outBi, model: 'birefnet-lite', inferSize: '1024', home: MATTING_HOME });
  assert.equal(rBi.ok, true);
  assert.equal(rBi.model, 'birefnet-lite');
  verifyRgbaPngOutput(outBi, { expectedWidth: 384, expectedHeight: 512 });

  // ② MODNet 图片档（带 --guided-radius 0 验证无 Pillow DeprecationWarning）
  const outMo = path.join(tmp, 'subject-mo.png');
  const rMo = runImage({ input: sampleImg, out: outMo, model: 'modnet', guidedRadius: 0, home: MATTING_HOME });
  assert.equal(rMo.ok, true);
  assert.equal(rMo.model, 'modnet');
  verifyRgbaPngOutput(outMo, { expectedWidth: 384, expectedHeight: 512 });

  // ②b birefnet-lite 静态 1024 模型拒绝 --infer-size 512（worker 与 CLI 双层必拒，不静默升 1024）
  assert.throws(
    () => runImage({ input: sampleImg, out: path.join(tmp, 'bad-bi-512.png'), model: 'birefnet-lite', inferSize: '512', home: MATTING_HOME }),
    (err) => err && err.code === 'MATTING_BAD_ARGS',
  );
  assert.throws(
    () => execFileSync(venv.pythonBin, [
      '-I', '-B', '-W', 'error::DeprecationWarning', WORKER_SCRIPT_PATH, 'image',
      '--model-id', 'birefnet-lite',
      '--model-path', path.join(MATTING_HOME, 'models', 'birefnet_lite_fp16.onnx'),
      '--input', sampleImg,
      '--out', path.join(tmp, 'bad-worker-512.png'),
      '--infer-size', '512',
    ], { encoding: 'utf8', windowsHide: true }),
    /MATTING_BAD_ARGS/,
  );

  // ③ auto + --mask-out
  const outAuto = path.join(tmp, 'subject-auto.png');
  const outMask = path.join(tmp, 'mask-auto.png');
  const rAuto = runImage({ input: sampleImg, out: outAuto, maskOut: outMask, model: 'auto', home: MATTING_HOME });
  assert.equal(rAuto.ok, true);
  assert.ok(rAuto.output.maskPath && fs.existsSync(outMask));
  verifyRgbaPngOutput(outAuto, { expectedWidth: 384, expectedHeight: 512 });

  const pr = runProbe({ home: MATTING_HOME });
  assert.equal(pr.status, 'ready');
});
