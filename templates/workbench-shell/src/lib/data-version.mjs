/**
 * 数据版本号（通用层）
 *
 * 页面轮询 `/api/system/version` 比对版本号，变了才重新拉数据，省流量也避免闪屏。
 * - asset_version：前端静态资源指纹，变了说明需要刷新页面；
 * - domains：按业务域分别跳变，调用方通过 bump(['xxx']) 精确通知。
 *
 * 业务域清单与「接口路径 → 业务域」的映射都由调用方注入，本文件不含任何业务名。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { nowMs } from './time.mjs';

const DEFAULT_PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'public');
export const DEFAULT_ASSET_FILES = ['index.html', 'tokens.css', 'app.css', 'shell.js'];
const ASSET_EXTENSIONS = new Set(['.js', '.css', '.html', '.webmanifest']);
const ASSET_EXCLUDE_FILES = new Set(['sw.js']);

/**
 * 递归扫描 public 目录下的全部前端静态资产（js / css / html / webmanifest，排除 sw.js），
 * 按 POSIX 相对路径字典序稳定返回，避免拆页/新增组件后遗漏资产指纹。
 */
export function scanAssetFiles(publicDir = DEFAULT_PUBLIC_DIR) {
  const out = [];
  if (!fs.existsSync(publicDir)) return out;
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name.startsWith('.')) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
        continue;
      }
      if (!ent.isFile()) continue;
      const ext = path.extname(ent.name).toLowerCase();
      if (!ASSET_EXTENSIONS.has(ext)) continue;
      const rel = path.relative(publicDir, full).split(path.sep).join('/');
      if (ASSET_EXCLUDE_FILES.has(rel)) continue;
      out.push(rel);
    }
  };
  walk(publicDir);
  out.sort();
  return out;
}

export function computeAssetVersion(publicDir = DEFAULT_PUBLIC_DIR, assetFiles = null) {
  const files = Array.isArray(assetFiles) ? assetFiles : scanAssetFiles(publicDir);
  const hash = crypto.createHash('sha256');
  for (const rel of files) {
    const full = path.join(publicDir, rel);
    hash.update(rel);
    hash.update('\0');
    try {
      hash.update(fs.readFileSync(full));
    } catch {
      hash.update('missing');
    }
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, 12);
}

export const DEFAULT_DOMAINS = ['overview'];

export class DataVersionTracker {
  constructor({ domains = DEFAULT_DOMAINS, publicDir = DEFAULT_PUBLIC_DIR, assetFiles = null } = {}) {
    this._version = 1;
    this._updatedAt = nowMs();
    this._domains = Object.fromEntries(domains.map((d) => [d, 1]));
    this._assetVersion = computeAssetVersion(publicDir, assetFiles);
  }

  bump(domains = []) {
    this._version += 1;
    this._updatedAt = nowMs();
    const list = Array.isArray(domains) ? domains : [domains];
    const all = Object.keys(this._domains);
    const targets = list.length > 0 ? list : all.length > 0 ? all : DEFAULT_DOMAINS;
    for (const d of targets) {
      if (Object.prototype.hasOwnProperty.call(this._domains, d)) this._domains[d] += 1;
      else this._domains[d] = 1;
    }
    return this.snapshot();
  }

  snapshot() {
    return {
      version: this._version,
      asset_version: this._assetVersion,
      domains: { ...this._domains },
      updated_at: this._updatedAt,
    };
  }
}

/**
 * 生成「接口路径 → 业务域」解析器。
 * rules: [{ prefix: '/api/items', domains: ['overview','items'] }, ...]，按顺序首个命中生效。
 */
export function createDomainResolver(rules = [], fallback = DEFAULT_DOMAINS) {
  return (pathname) => {
    const p = String(pathname || '');
    for (const rule of rules) {
      if (p.startsWith(rule.prefix)) return Array.isArray(rule.domains) ? rule.domains : [rule.domains];
    }
    return fallback;
  };
}

export function domainsForApiPath(pathname) {
  return createDomainResolver([])(pathname);
}
