/**
 * flow/sources — <project>/flow/sources.json 与命名（设计 R7 §4.5 / §4.6 / A3 / A4 / A18）
 */
import fs from 'node:fs';
import path from 'node:path';
import { sha256File } from './canonical.mjs';
import { isoNow, projectFile, projectFlowDir, readJson, writeJson } from './store.mjs';

export const REQUIRED_ASSET_FIELDS = [
  'id', 'file', 'sha256', 'source', 'model', 'prompt', 'credits', 'license',
  'aiGenerated', 'outputIndex', 'attempt', 'usable',
];

export function sourcesPath(home, project) {
  return projectFile(home, project, 'sources.json');
}

export function readSources(home, project) {
  return readJson(sourcesPath(home, project)) || { schemaVersion: 1, updatedAt: isoNow(), assets: [] };
}

export function writeSources(home, project, doc) {
  doc.updatedAt = isoNow();
  writeJson(sourcesPath(home, project), doc);
  return doc;
}

export function assetIdFromFile(file) {
  return path.basename(file, path.extname(file));
}

export function fileNameOf({ date, slug, modelToken, resolution, durationS, nn, ext = 'mp4' }) {
  return `flow_${date}_${slug}_${modelToken}_${resolution}_${durationS}s_${String(nn).padStart(2, '0')}.${ext}`;
}

/** 扫描 flow/ 目录里同 (date,slug,modelToken,res,dur) 前缀的最大 nn */
export function maxSeqInDir(dir, prefix) {
  let max = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const f of fs.readdirSync(dir)) {
    if (!f.startsWith(prefix)) continue;
    const m = f.slice(prefix.length).match(/^(\d{2})\.([A-Za-z0-9]+)$/);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max;
}

export function nextSeq({ home, project, date, slug, modelToken, resolution, durationS }) {
  const dir = projectFlowDir(home, project);
  const prefix = `flow_${date}_${slug}_${modelToken}_${resolution}_${durationS}s_`;
  return maxSeqInDir(dir, prefix) + 1;
}

export function findAssetByKey(sources, { jobId, attempt, outputIndex }) {
  return (sources.assets || []).find(
    (a) => a.jobId === jobId && Number(a.attempt) === Number(attempt) && Number(a.outputIndex) === Number(outputIndex),
  ) || null;
}

export function validateAsset(asset) {
  const missing = REQUIRED_ASSET_FIELDS.filter((k) => asset[k] === undefined || asset[k] === null || asset[k] === '');
  const errs = [];
  if (missing.length) errs.push(`缺必填字段：${missing.join(', ')}`);
  if (asset.source !== 'google-flow') errs.push(`source 必须是 google-flow（当前 ${asset.source}）`);
  if (asset.license !== 'google-flow-output') errs.push(`license 必须是 google-flow-output（当前 ${asset.license}）`);
  if (asset.aiGenerated !== true) errs.push('aiGenerated 必须为 true');
  if (asset.audio !== 'muted') errs.push('audio 必须为 muted');
  if (!/^[0-9a-f]{64}$/.test(String(asset.sha256 || ''))) errs.push('sha256 非法');
  if (typeof asset.usable !== 'boolean') errs.push('usable 必须是布尔');
  return errs;
}

/** 校验 (jobId, attempt, outputIndex) 唯一（同键已存在且是同一 id → ok） */
export function assertUniqueKey(sources, asset) {
  const same = findAssetByKey(sources, asset);
  if (same && same.id !== asset.id) {
    throw new Error(`(jobId,attempt,outputIndex) 冲突：${asset.jobId}#${asset.attempt}#${asset.outputIndex} 已有 ${same.id}`);
  }
  return same;
}

export function fileShaMatches(absPath, sha) {
  if (!fs.existsSync(absPath)) return false;
  return sha256File(absPath).toLowerCase() === String(sha).toLowerCase();
}
