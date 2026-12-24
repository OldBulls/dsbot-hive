import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sha256File } from '../../lib/flow/canonical.mjs';
import { runQc, cropRegion, probeMedia } from '../../lib/flow/qc.mjs';
import { readSources, writeSources } from '../../lib/flow/sources.mjs';
import { newHome, makeVideo, PROJECT, runCli } from './helpers.mjs';

function pngSize(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

function seedAsset(home, { w = 320, h = 180, dur = 2 } = {}) {
  const flowDir = path.join(path.dirname(home), PROJECT, 'flow');
  fs.mkdirSync(flowDir, { recursive: true });
  const file = 'flow_20261224_rainy-crosswalk_test_720p_8s_01.mp4';
  const abs = path.join(flowDir, file);
  makeVideo(abs, { w, h, dur });
  const info = probeMedia(abs);
  const asset = {
    id: file.replace(/\.mp4$/, ''), file, sha256: sha256File(abs), bytes: info.bytes,
    source: 'google-flow', jobId: 'e030', attempt: 1, outputIndex: 1, approvalId: 'fa_x',
    audio: 'muted', usable: false, qc: { verdict: 'pending', reviewedAt: null, reviewedBy: null },
  };
  writeSources(home, PROJECT, { schemaVersion: 1, updatedAt: new Date().toISOString(), assets: [asset] });
  return { asset, abs };
}

test('A19 flow qc：≥8 帧全分辨率（不缩放）+ 场景帧 + contact；method=full-res', (t) => {
  const { home } = newHome();
  const { asset } = seedAsset(home);
  const out = runQc({ home, project: PROJECT, assetId: asset.id });
  assert.equal(out.length, 1);
  assert.equal(out[0].frames, 8);
  const qcDir = path.join(path.dirname(home), PROJECT, 'flow', 'qc');
  const rec = JSON.parse(fs.readFileSync(path.join(qcDir, `${asset.id}.json`), 'utf8'));
  assert.equal(rec.method, 'full-res');
  assert.equal(rec.framesChecked, 8);
  assert.equal(rec.verdict, 'pending');
  assert.ok(rec.contact);
  for (const f of rec.frames) {
    const abs = path.join(path.dirname(home), PROJECT, 'flow', f);
    assert.ok(fs.existsSync(abs), abs);
    const s = pngSize(abs);
    assert.equal(s.w, 320);
    assert.equal(s.h, 180);
  }
  assert.equal(readSources(home, PROJECT).assets[0].usable, false);
});

test('A19 只凭 contact 不得 pass：没抽帧直接 --verdict pass → FLOW_QC_INCOMPLETE', () => {
  const { home } = newHome();
  const { asset } = seedAsset(home);
  assert.throws(() => runQc({ home, project: PROJECT, assetId: asset.id, verdict: 'pass' }), (e) => e.code === 'FLOW_QC_INCOMPLETE');
});

test('A19 3–4× 裁剪门禁：抽完 8 帧但 cropsChecked=0 时 --verdict pass 必拒 FLOW_QC_INCOMPLETE', () => {
  const { home } = newHome();
  const { asset } = seedAsset(home);
  runQc({ home, project: PROJECT, assetId: asset.id });
  assert.throws(
    () => runQc({ home, project: PROJECT, assetId: asset.id, verdict: 'pass', reviewedBy: 'tester' }),
    (e) => e.code === 'FLOW_QC_INCOMPLETE',
  );
  // 即使硬传 cropsChecked=1 但磁盘无真实裁剪图，依然拒绝
  assert.throws(
    () => runQc({ home, project: PROJECT, assetId: asset.id, verdict: 'pass', cropsChecked: 1, reviewedBy: 'tester' }),
    (e) => e.code === 'FLOW_QC_INCOMPLETE',
  );
  assert.equal(readSources(home, PROJECT).assets[0].usable, false);
});

test('A19 3–4× 局部放大裁剪正例（支持任意帧 f04 + CLI --crop）→ 写回 rec.crops 后 pass 生效', () => {
  const { home } = newHome();
  const { asset } = seedAsset(home);
  runQc({ home, project: PROJECT, assetId: asset.id });

  // 函数直调：支持非 f01 帧（f04.png）与 4× 放大，并写回 rec.crops
  const c1 = cropRegion(home, PROJECT, asset.id, { frame: 'f04', x: 80, y: 40, w: 80, h: 45, scale: 4 });
  assert.equal(c1.frame, 'f04.png');
  assert.equal(c1.scale, 4);
  assert.equal(c1.width, 320);
  assert.equal(c1.height, 180);
  assert.equal(c1.cropsChecked, 1);
  assert.ok(fs.existsSync(c1.absPath));
  assert.deepEqual(pngSize(c1.absPath), { w: 320, h: 180 });

  // CLI 入口：--crop auto 追加第二张 3× 裁剪
  const cliCrop = runCli(home, ['qc', '--project', PROJECT, '--asset', asset.id, '--crop', 'auto']);
  assert.equal(cliCrop.status, 0, cliCrop.stderr);
  assert.equal(cliCrop.json.results[0].cropsChecked, 2);

  const qcJsonPath = path.join(path.dirname(home), PROJECT, 'flow', 'qc', `${asset.id}.json`);
  const recBefore = JSON.parse(fs.readFileSync(qcJsonPath, 'utf8'));
  assert.equal(recBefore.crops.length, 2);
  assert.equal(recBefore.cropsChecked, 2);

  runQc({ home, project: PROJECT, assetId: asset.id, verdict: 'pass', reviewedBy: 'tester', notes: '8 帧 + 2 处 3–4× 裁剪确认无畸变' });
  assert.equal(readSources(home, PROJECT).assets[0].usable, true);
  assert.equal(readSources(home, PROJECT).assets[0].qc.verdict, 'pass');
});

test('A19 负例（乱码字 / 畸形手）：verdict reject 无需裁剪即可直接拒绝，usable:false 且 CLI 退出码 9', () => {
  const { home } = newHome();
  const { asset } = seedAsset(home);
  runQc({ home, project: PROJECT, assetId: asset.id });
  runQc({ home, project: PROJECT, assetId: asset.id, verdict: 'reject', reviewedBy: 'tester', notes: '画面有乱码字与畸形手' });
  assert.equal(readSources(home, PROJECT).assets[0].usable, false);

  const r = runCli(home, ['qc', '--project', PROJECT, '--asset', asset.id, '--verdict', 'reject', '--notes', '畸形手负例']);
  assert.equal(r.status, 9, r.stderr);
  assert.equal(readSources(home, PROJECT).assets[0].usable, false);
});
