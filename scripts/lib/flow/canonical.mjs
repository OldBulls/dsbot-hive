/**
 * flow/canonical — Canonical JSON（与 director-cut-studio/scripts/lib/official-assets.mjs 的
 * canonicalizeJsonValue 同实现：Object.keys().sort() 为 UTF-16 码元序 + JSON.stringify）。
 * 设计 R7 §5.4 / §7 A31。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';

export function canonicalizeJsonValue(value) {
  if (Array.isArray(value)) {
    return value.map(canonicalizeJsonValue);
  }
  if (value && typeof value === 'object') {
    const sorted = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) {
        sorted[key] = canonicalizeJsonValue(value[key]);
      }
    }
    return sorted;
  }
  return value;
}

export function canonicalJsonString(obj) {
  return JSON.stringify(canonicalizeJsonValue(obj));
}

export function sha256Hex(input) {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function sha256Canonical(obj) {
  return sha256Hex(canonicalJsonString(obj));
}

/** digest 字段一律 `sha256:<64 hex>`；snapshotId 是 64 hex（设计 §5.4） */
export function digestOf(obj) {
  return `sha256:${sha256Canonical(obj)}`;
}

export function sha256File(filePath) {
  const h = crypto.createHash('sha256');
  h.update(fs.readFileSync(filePath));
  return h.digest('hex');
}

export function sha256Text(text) {
  return sha256Hex(String(text ?? ''));
}
