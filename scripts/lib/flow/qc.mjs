/**
 * flow/qc — 全分辨率 8 帧 + 场景帧 + 3–4× 裁剪 + contact 只定位（设计 R7 §4.7 / A19）
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { sha256File } from './canonical.mjs';
import { FlowError } from './errors.mjs';
import { isoNow, projectFile, projectFlowDir, readJson, writeJson } from './store.mjs';
import { readSources, writeSources } from './sources.mjs';

export const FRAME_PERCENTS = [5, 17, 30, 42, 55, 68, 80, 95];

export function ffprobeJson(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffprobe 失败：${r.stderr || r.error}`);
  return JSON.parse(r.stdout);
}

export function parseFps(rate) {
  if (!rate) return null;
  const [a, b] = String(rate).split('/').map(Number);
  if (!Number.isFinite(a)) return null;
  if (b === undefined || !Number.isFinite(b) || b === 0) return a;
  return Math.round((a / b) * 1000) / 1000;
}

/** ffprobe 实测（不猜）→ {width,height,fps,durationS,hasAudio,bytes,ext,codec} */
export function probeMedia(file) {
  const j = ffprobeJson(file);
  const v = (j.streams || []).find((s) => s.codec_type === 'video');
  if (!v) throw new Error('ffprobe: 没有视频流');
  const a = (j.streams || []).find((s) => s.codec_type === 'audio');
  const st = fs.statSync(file);
  return {
    width: Number(v.width),
    height: Number(v.height),
    fps: parseFps(v.avg_frame_rate || v.r_frame_rate),
    durationS: Number(j.format?.duration ?? v.duration ?? 0),
    hasAudio: Boolean(a),
    bytes: st.size,
    ext: path.extname(file).replace('.', '').toLowerCase(),
    videoCodec: v.codec_name || null,
    audioCodec: a?.codec_name || null,
  };
}

function runFfmpeg(args) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg 失败：${(r.stderr || '').slice(0, 500)}`);
}

export function qcPaths(home, project, assetId) {
  const flowDir = projectFlowDir(home, project);
  const qcDir = path.join(flowDir, 'qc');
  const idDir = path.join(qcDir, assetId);
  return {
    qcDir,
    json: path.join(qcDir, `${assetId}.json`),
    contact: path.join(qcDir, `${assetId}.contact.jpg`),
    framesDir: path.join(idDir, 'frames'),
    cropsDir: path.join(idDir, 'crops'),
  };
}

/** 抽帧：8 个均匀时间点（全分辨率，不缩放）+ 场景切换帧 + contact.jpg（只定位） */
export function extractFrames(home, project, asset) {
  const flowDir = projectFlowDir(home, project);
  const abs = path.join(flowDir, asset.file);
  const qp = qcPaths(home, project, asset.id);
  fs.mkdirSync(qp.framesDir, { recursive: true });
  fs.mkdirSync(qp.cropsDir, { recursive: true });

  const info = probeMedia(abs);
  const dur = info.durationS;
  const frames = [];
  for (let i = 0; i < FRAME_PERCENTS.length; i += 1) {
    const t = Math.max(0, Math.min(Math.max(dur - 0.05, 0), (dur * FRAME_PERCENTS[i]) / 100));
    const out = path.join(qp.framesDir, `f${String(i + 1).padStart(2, '0')}.png`);
    runFfmpeg(['-ss', t.toFixed(3), '-i', abs, '-frames:v', '1', out]);
    if (fs.existsSync(out)) frames.push(out);
  }

  // 场景切换帧（select gt(scene,0.3)）
  const sceneDir = qp.framesDir;
  const before = new Set(fs.readdirSync(sceneDir));
  try {
    runFfmpeg(['-i', abs, '-vf', "select='gt(scene,0.3)',scale=iw:ih", '-vsync', 'vfr', path.join(sceneDir, 'scene_%02d.png')]);
  } catch { /* 场景帧是加分项，不阻塞 */ }
  const sceneFrames = fs.readdirSync(sceneDir).filter((f) => f.startsWith('scene_')).sort().map((f) => path.join(sceneDir, f));

  // contact.jpg：8 格缩略图（只定位，不作结论）
  const contactTmp = path.join(qp.qcDir, `${asset.id}.contact.tmp.jpg`);
  try {
    const inputs = frames.slice(0, 8).flatMap((f) => ['-i', f]);
    if (inputs.length) {
      const filter = frames.slice(0, 8).map((_, i) => `[${i}:v]scale=320:-1[s${i}]`).join(';') + ';' +
        frames.slice(0, 8).map((_, i) => `[s${i}]`).join('') + `xstack=inputs=${Math.min(frames.length, 8)}:layout=` +
        frames.slice(0, 8).map((_, i) => `${(i % 4) * 320}_${Math.floor(i / 4) * 180}`).join('|') + ':fill=black[out]';
      // xstack 需要每个输入尺寸一致；缩略图 320 宽，高按 -1 可能不是 180 → 用 pad
      const filter2 = frames.slice(0, 8).map((_, i) => `[${i}:v]scale=320:180:force_original_aspect_ratio=decrease,pad=320:180:(ow-iw)/2:(oh-ih)/2[s${i}]`).join(';') + ';' +
        frames.slice(0, 8).map((_, i) => `[s${i}]`).join('') + `xstack=inputs=${Math.min(frames.length, 8)}:layout=` +
        frames.slice(0, 8).map((_, i) => `${(i % 4) * 320}_${Math.floor(i / 4) * 180}`).join('|') + ':fill=black[out]';
      runFfmpeg([...inputs, '-filter_complex', filter2, '-map', '[out]', '-frames:v', '1', contactTmp]);
      if (fs.existsSync(contactTmp)) fs.renameSync(contactTmp, qp.contact);
    }
  } catch { /* contact 可选 */ }

  return { info, frames, sceneFrames, contact: fs.existsSync(qp.contact) ? qp.contact : null };
}

function pngDimensions(file) {
  const buf = fs.readFileSync(file);
  if (buf.length < 24) return { width: 0, height: 0 };
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function normalizeFrameName(frame) {
  const s = String(frame || 'f01.png').trim();
  if (!s) return 'f01.png';
  return s.endsWith('.png') ? s : `${s}.png`;
}

/** 解析裁剪规格：'auto' 或 '<frame>:<x>,<y>,<w>,<h>[:<scale>]' 或对象 */
export function parseCropSpec(spec, { width = 640, height = 360 } = {}) {
  if (!spec) throw new FlowError('FLOW_ARGS', '裁剪参数不能为空');
  if (typeof spec === 'object') return spec;
  const s = String(spec).trim();
  if (s.toLowerCase() === 'auto') {
    const w = Math.max(40, Math.round(width / 4));
    const h = Math.max(40, Math.round(height / 4));
    const x = Math.max(0, Math.round((width - w) / 2));
    const y = Math.max(0, Math.round((height - h) / 2));
    return { frame: 'f01.png', x, y, w, h, scale: 3 };
  }
  const parts = s.split(':');
  if (parts.length < 2 || parts.length > 3) {
    throw new FlowError('FLOW_ARGS', `非法 --crop 格式：${s}（应为 auto 或 f01:x,y,w,h[:3|4]）`);
  }
  const frame = normalizeFrameName(parts[0]);
  const coords = parts[1].split(',').map(Number);
  if (coords.length !== 4 || coords.some((n) => !Number.isFinite(n))) {
    throw new FlowError('FLOW_ARGS', `非法 --crop 坐标：${parts[1]}（应为 x,y,w,h）`);
  }
  const scale = parts[2] !== undefined ? Number(parts[2]) : 3;
  return { frame, x: coords[0], y: coords[1], w: coords[2], h: coords[3], scale };
}

/** 3–4× 放大裁剪（可疑区）：支持任意帧 f01..f08/scene，并写回 qc/<id>.json 的 rec.crops */
export function cropRegion(home, project, assetId, { frame = 'f01.png', name = null, x, y, w, h, scale = 3 } = {}) {
  const flowDir = projectFlowDir(home, project);
  const qp = qcPaths(home, project, assetId);
  const frameName = normalizeFrameName(frame);
  const src = path.join(qp.framesDir, frameName);
  if (!fs.existsSync(src)) throw new FlowError('FLOW_QC_INCOMPLETE', `先跑 flow qc 抽帧：${src} 不存在`);
  const sc = Number(scale);
  if (!Number.isFinite(sc) || sc < 3 || sc > 4) {
    throw new FlowError('FLOW_ARGS', `裁剪放大倍数 scale 必须在 3–4 之间（当前 ${scale}）`);
  }
  const dim = pngDimensions(src);
  const cw = Math.max(1, Math.min(Math.round(Number(w)), dim.width || Math.round(Number(w))));
  const ch = Math.max(1, Math.min(Math.round(Number(h)), dim.height || Math.round(Number(h))));
  const cx = Math.max(0, Math.min(Math.round(Number(x)), Math.max(0, (dim.width || cw) - cw)));
  const cy = Math.max(0, Math.min(Math.round(Number(y)), Math.max(0, (dim.height || ch) - ch)));
  if (!Number.isFinite(cw) || !Number.isFinite(ch) || cw <= 0 || ch <= 0) {
    throw new FlowError('FLOW_ARGS', `非法裁剪尺寸：w=${w}, h=${h}`);
  }

  let rec = readJson(qp.json);
  if (!rec) {
    throw new FlowError('FLOW_QC_INCOMPLETE', `找不到 QC 记录 ${qp.json}，请先跑 flow qc 抽帧`);
  }
  rec.crops = Array.isArray(rec.crops) ? rec.crops : [];
  fs.mkdirSync(qp.cropsDir, { recursive: true });
  const cropName = name || `c${String(rec.crops.length + 1).padStart(2, '0')}`;
  const out = path.join(qp.cropsDir, `${cropName}.png`);
  runFfmpeg(['-i', src, '-vf', `crop=${cw}:${ch}:${cx}:${cy},scale=iw*${sc}:ih*${sc}:flags=neighbor`, out]);
  if (!fs.existsSync(out)) throw new FlowError('FLOW_QC_INCOMPLETE', `裁剪输出未生成：${out}`);

  const outDim = pngDimensions(out);
  const rel = path.relative(flowDir, out).split(path.sep).join('/');
  const entry = {
    file: rel,
    frame: frameName,
    x: cx,
    y: cy,
    w: cw,
    h: ch,
    scale: sc,
    width: outDim.width,
    height: outDim.height,
    createdAt: isoNow(),
  };
  const existingIdx = rec.crops.findIndex((c) => (typeof c === 'string' ? c : c.file) === rel);
  if (existingIdx >= 0) rec.crops[existingIdx] = entry;
  else rec.crops.push(entry);
  rec.cropsChecked = rec.crops.length;
  rec.updatedAt = isoNow();
  writeJson(qp.json, rec);
  return { ...entry, absPath: out, cropsChecked: rec.cropsChecked };
}

/**
 * flow qc 主入口。
 *  - 无 verdict 且无 crop：抽帧 + 写 qc/<id>.json（verdict pending，usable 保持 false）
 *  - 带 crop：执行 3–4× 局部放大裁剪并写入 rec.crops / cropsChecked
 *  - 有 verdict：校验 ≥8 帧全分辨率 + ≥1 张 3–4× 裁剪（pass 必检），更新 qc + sources.usable
 */
export function runQc({ home, project, assetId = null, verdict = null, reviewedBy = null, notes = '', framesChecked = null, cropsChecked = null, crop = null }) {
  const flowDir = projectFlowDir(home, project);
  const sources = readSources(home, project);
  const targets = (sources.assets || []).filter((a) => (assetId ? a.id === assetId : true));
  if (assetId && targets.length === 0) throw new FlowError('FLOW_ASSET_NOT_FOUND', `sources.json 没有 asset：${assetId}`);
  if (targets.length === 0) throw new FlowError('FLOW_ASSET_NOT_FOUND', 'sources.json 没有任何 asset');

  const cropSpecs = crop == null
    ? []
    : (Array.isArray(crop) ? crop : String(crop).split(';').map((s) => s.trim()).filter(Boolean));

  const out = [];
  for (const asset of targets) {
    const abs = path.join(flowDir, asset.file);
    const qp = qcPaths(home, project, asset.id);
    let rec = readJson(qp.json);
    if (!rec) rec = { assetId: asset.id, method: 'full-res', createdAt: isoNow(), frames: [], crops: [], verdict: 'pending' };

    if (!verdict && cropSpecs.length === 0) {
      if (!fs.existsSync(abs)) throw new FlowError('FLOW_QC_INCOMPLETE', `素材文件不存在：${abs}`);
      const { info, frames, sceneFrames, contact } = extractFrames(home, project, asset);
      rec.technical = {
        ...info,
        sha256: sha256File(abs),
        sha256Ok: sha256File(abs) === asset.sha256,
        ok: sha256File(abs) === asset.sha256 && info.bytes > 0,
      };
      rec.frames = frames.map((f) => path.relative(flowDir, f).split(path.sep).join('/'));
      rec.sceneFrames = sceneFrames.map((f) => path.relative(flowDir, f).split(path.sep).join('/'));
      rec.contact = contact ? path.relative(flowDir, contact).split(path.sep).join('/') : null;
      rec.framesChecked = frames.length;
      rec.cropsChecked = (rec.crops || []).length;
      rec.verdict = rec.verdict || 'pending';
      rec.updatedAt = isoNow();
      writeJson(qp.json, rec);
      out.push({ assetId: asset.id, qc: qp.json, verdict: rec.verdict, frames: rec.frames.length, sceneFrames: rec.sceneFrames.length, cropsChecked: rec.cropsChecked, contact: rec.contact });
      continue;
    }

    if (cropSpecs.length > 0) {
      const f01 = path.join(qp.framesDir, 'f01.png');
      if (!fs.existsSync(f01)) {
        throw new FlowError('FLOW_QC_INCOMPLETE', `先跑 flow qc 抽帧后再做 3–4× 裁剪：${f01} 不存在`);
      }
      const baseDim = pngDimensions(f01);
      const createdCrops = [];
      for (const sp of cropSpecs) {
        const parsed = parseCropSpec(sp, baseDim);
        createdCrops.push(cropRegion(home, project, asset.id, parsed));
      }
      rec = readJson(qp.json);
      if (!verdict) {
        out.push({
          assetId: asset.id,
          qc: qp.json,
          verdict: rec.verdict,
          cropsChecked: rec.cropsChecked,
          crops: createdCrops.map((c) => ({ file: c.file, frame: c.frame, scale: c.scale, width: c.width, height: c.height })),
        });
        continue;
      }
    }

    // 设置 verdict
    if (!['pass', 'reject', 'borderline'].includes(verdict)) throw new FlowError('FLOW_ARGS', `--verdict 只能是 pass|reject|borderline（当前 ${verdict}）`);
    if (verdict === 'pass' && (rec.framesChecked || 0) < 8) {
      throw new FlowError('FLOW_QC_INCOMPLETE', '只凭 contact 不得 pass：必须先抽 ≥8 张全分辨率帧（flow qc 无 verdict 先跑）');
    }
    const existingCrops = (rec.crops || []).filter((c) => {
      const rel = typeof c === 'string' ? c : c?.file;
      return rel && fs.existsSync(path.join(flowDir, rel));
    });
    const effectiveCrops = cropsChecked != null
      ? Math.min(Number(cropsChecked), existingCrops.length)
      : existingCrops.length;
    if (verdict === 'pass' && effectiveCrops < 1) {
      throw new FlowError('FLOW_QC_INCOMPLETE', '未做 3–4× 局部放大裁剪不得 pass（cropsChecked=0）：请先跑 flow qc --project <P> --asset <ID> --crop auto（或 --crop f01:x,y,w,h:3）并看图核验');
    }
    rec.verdict = verdict;
    rec.reviewedAt = isoNow();
    rec.reviewedBy = reviewedBy || 'user';
    rec.notes = notes || rec.notes || '';
    if (framesChecked != null) rec.framesChecked = Number(framesChecked);
    rec.cropsChecked = effectiveCrops;
    rec.updatedAt = isoNow();
    writeJson(qp.json, rec);

    asset.qc = { verdict, reviewedAt: rec.reviewedAt, reviewedBy: rec.reviewedBy };
    asset.usable = verdict === 'pass';
    out.push({ assetId: asset.id, verdict, usable: asset.usable, framesChecked: rec.framesChecked, cropsChecked: rec.cropsChecked });
  }
  if (verdict) writeSources(home, project, sources);
  return out;
}
