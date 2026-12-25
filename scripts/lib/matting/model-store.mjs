/**
 * dsbot-hive 2.17.0: 外置可选人像抠像 —— 分站独立 revision 锁表校验、多镜像自动回退 HTTPS 下载
 * （重定向非私网守卫 + sizeBytes*1.05 限流熔断 + 全文件 SHA-256 原子落盘）与 --model-file 离线导入。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import {
  EXIT_GATE_FAIL,
  MODELS_LOCK_PATH,
  assertSafePrivateTree,
  ensureAndVerifyPrivatePath,
  makeMattingError,
  validateProxyEnv,
  validateSafePath,
} from './env-and-venv.mjs';
import { privateStatus } from '../private-fs.mjs';

export const MIRROR_KEYS = Object.freeze(['hf-mirror', 'modelscope', 'huggingface']);
const MIRROR_HOST_PREFIXES = Object.freeze({
  'hf-mirror': 'https://hf-mirror.com/',
  modelscope: 'https://www.modelscope.cn/models/',
  huggingface: 'https://huggingface.co/',
});
const HEX40_RE = /^[0-9a-f]{40}$/;
const HEX64_RE = /^[0-9a-f]{64}$/;
const ZERO64_RE = /^0{64}$/;
const HARD_BLOCKED_PATTERNS = ['rmbg', 'bria', 'rvm', 'robustvideomatting', 'sghm', 'dinov3'];

export function sha256FileStreamSync(absPath, fsMod = fs) {
  const hash = crypto.createHash('sha256');
  const fd = fsMod.openSync(absPath, 'r');
  try {
    const buf = Buffer.alloc(65536);
    let pos = 0;
    while (true) {
      const n = fsMod.readSync(fd, buf, 0, buf.length, pos);
      if (n <= 0) break;
      hash.update(n === buf.length ? buf : buf.subarray(0, n));
      pos += n;
    }
    return { sha256: hash.digest('hex'), sizeBytes: pos };
  } finally {
    try { fsMod.closeSync(fd); } catch { /* ignore */ }
  }
}

/**
 * 校验 models.lock.json 分站独立 revision（>=2 非 null 镜像）+ 共享 file.{sizeBytes, sha256} + 禁入黑名单。
 */
export function validateModelsLock(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc) || doc.schema !== 1 || !doc.models || typeof doc.models !== 'object') {
    throw makeMattingError('MATTING_LOCK_UNPINNED', 'models.lock.json 结构非法或缺失 models 字段', EXIT_GATE_FAIL);
  }
  const blocked = [...new Set([
    ...HARD_BLOCKED_PATTERNS,
    ...(Array.isArray(doc.blockedModelPatterns) ? doc.blockedModelPatterns.map((s) => String(s).toLowerCase()) : []),
  ])];

  const modelEntries = Object.entries(doc.models);
  if (modelEntries.length === 0) {
    throw makeMattingError('MATTING_LOCK_UNPINNED', 'models.lock.json 不得为空', EXIT_GATE_FAIL);
  }

  for (const [id, m] of modelEntries) {
    if (!m || typeof m !== 'object' || m.id !== id) {
      throw makeMattingError('MATTING_LOCK_UNPINNED', `模型条目 ${id} 缺失或 id 不匹配`, EXIT_GATE_FAIL);
    }
    const scanText = `${id} ${m.displayName || ''} ${m.upstreamRepo || ''} ${m.file?.filename || ''} ${m.file?.remotePath || ''}`.toLowerCase();
    for (const bad of blocked) {
      if (scanText.includes(bad)) {
        throw makeMattingError('MATTING_LOCK_UNPINNED', `模型 ${id} 命中商用禁入黑名单关键字 "${bad}"`, EXIT_GATE_FAIL);
      }
    }
    if (!m.license || m.license.commercialUse !== true || !['Apache-2.0', 'MIT', 'BSD-3-Clause'].includes(m.license.spdx)) {
      throw makeMattingError('MATTING_LOCK_UNPINNED', `模型 ${id} 许可证未通过商用白名单校验`, EXIT_GATE_FAIL);
    }
    const f = m.file;
    if (
      !f || typeof f.filename !== 'string' || !f.filename ||
      !Number.isInteger(f.sizeBytes) || f.sizeBytes < 1_000_000 ||
      typeof f.sha256 !== 'string' || !HEX64_RE.test(f.sha256) || ZERO64_RE.test(f.sha256)
    ) {
      throw makeMattingError('MATTING_LOCK_UNPINNED', `模型 ${id} 的 file.sizeBytes 或 64 位 sha256 未完成真实回填`, EXIT_GATE_FAIL);
    }
    const mirrors = m.mirrors;
    if (!mirrors || typeof mirrors !== 'object' || Array.isArray(mirrors)) {
      throw makeMattingError('MATTING_LOCK_UNPINNED', `模型 ${id} 缺少 mirrors 配置`, EXIT_GATE_FAIL);
    }
    const actualKeys = Object.keys(mirrors).sort();
    const expectedKeys = [...MIRROR_KEYS].sort();
    if (actualKeys.length !== expectedKeys.length || actualKeys.some((k, i) => k !== expectedKeys[i])) {
      throw makeMattingError('MATTING_LOCK_UNPINNED', `模型 ${id} mirrors 键集合必须精确为 ${MIRROR_KEYS.join('/')}`, EXIT_GATE_FAIL);
    }

    let nonNullCount = 0;
    for (const mk of MIRROR_KEYS) {
      const entry = mirrors[mk];
      if (entry === null) continue;
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        throw makeMattingError('MATTING_LOCK_UNPINNED', `模型 ${id} 镜像 ${mk} 必须为 null 或 {revision,url}`, EXIT_GATE_FAIL);
      }
      if (typeof entry.revision !== 'string' || !HEX40_RE.test(entry.revision)) {
        throw makeMattingError('MATTING_LOCK_UNPINNED', `模型 ${id} 镜像 ${mk} 的 40 位 revision 未回填或非法`, EXIT_GATE_FAIL);
      }
      const prefix = MIRROR_HOST_PREFIXES[mk];
      if (
        typeof entry.url !== 'string' ||
        !entry.url.startsWith(prefix) ||
        !entry.url.includes(`/resolve/${entry.revision}/`) ||
        /\/resolve\/(?:main|master)\//.test(entry.url)
      ) {
        throw makeMattingError(
          'MATTING_LOCK_UNPINNED',
          `模型 ${id} 镜像 ${mk} URL 必须以 ${prefix} 开头并嵌入不可变 /resolve/${entry.revision}/`,
          EXIT_GATE_FAIL,
        );
      }
      nonNullCount += 1;
    }

    if (nonNullCount < 2) {
      throw makeMattingError(
        'MATTING_LOCK_UNPINNED',
        `模型 ${id} 可用非 null 镜像源数量为 ${nonNullCount}，要求至少 >= 2`,
        EXIT_GATE_FAIL,
      );
    }
    if (mirrors['hf-mirror'] !== null && mirrors.huggingface !== null) {
      if (mirrors['hf-mirror'].revision !== mirrors.huggingface.revision) {
        throw makeMattingError(
          'MATTING_LOCK_UNPINNED',
          `模型 ${id} 同源镜像 hf-mirror 与 huggingface 的 revision 必须一致`,
          EXIT_GATE_FAIL,
        );
      }
    }
  }
  return doc;
}

export function loadModelsLock({ lockPath = MODELS_LOCK_PATH, fsMod = fs } = {}) {
  let doc;
  try {
    doc = JSON.parse(fsMod.readFileSync(lockPath, 'utf8'));
  } catch (err) {
    throw makeMattingError('MATTING_LOCK_UNPINNED', `无法读取或解析 models.lock.json：${err.message}`, EXIT_GATE_FAIL);
  }
  return validateModelsLock(doc);
}

/**
 * 检查本地已落盘权重状态（支持只读 quick size 检查与完整 SHA-256 核验）。
 */
export function inspectModelStatus(mattingHome, modelSpec, { fsMod = fs, verifySha = false } = {}) {
  const modelPath = path.join(mattingHome, 'models', modelSpec.file.filename);
  const lst = fsMod.lstatSync(modelPath, { throwIfNoEntry: false });
  if (!lst || lst.isSymbolicLink() || !lst.isFile()) {
    return { installed: false, sha256Verified: false, modelPath };
  }
  if (lst.size !== modelSpec.file.sizeBytes) {
    return { installed: true, sha256Verified: false, modelPath, sizeMismatch: true };
  }
  if (!verifySha) {
    return { installed: true, sha256Verified: false, modelPath };
  }
  const { sha256, sizeBytes } = sha256FileStreamSync(modelPath, fsMod);
  const ok = sizeBytes === modelSpec.file.sizeBytes && sha256 === modelSpec.file.sha256;
  return { installed: true, sha256Verified: ok, modelPath, actualSha256: sha256 };
}

export function isPrivateOrLoopbackHost(hostname) {
  const h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local')) return true;
  if (net.isIPv4(h)) {
    const parts = h.split('.').map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  if (net.isIPv6(h)) {
    if (h === '::1' || h === '::' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80:')) return true;
    if (h.startsWith('::ffff:')) return isPrivateOrLoopbackHost(h.slice(7));
    return false;
  }
  return false;
}

export function assertSafeDownloadUrl(urlStr, { allowLocalTestHttp = false } = {}) {
  let u;
  try { u = new URL(urlStr); } catch {
    throw makeMattingError('MATTING_DOWNLOAD_FAILED', `非法下载地址：${urlStr}`, EXIT_GATE_FAIL);
  }
  if (allowLocalTestHttp && (u.protocol === 'http:' || u.protocol === 'https:') && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) {
    return u;
  }
  if (u.protocol !== 'https:') {
    throw makeMattingError('MATTING_DOWNLOAD_FAILED', `下载与重定向仅允许 https://（实际：${u.protocol}）`, EXIT_GATE_FAIL);
  }
  if (isPrivateOrLoopbackHost(u.hostname)) {
    throw makeMattingError('MATTING_DOWNLOAD_FAILED', `禁止下载或重定向至私网/环回地址：${u.hostname}`, EXIT_GATE_FAIL);
  }
  return u;
}

/**
 * 离线导入 --model-file（单文件或目录），同强度强制校验 sizeBytes 与全文件 SHA-256。
 */
export function importLocalModelFile({
  mattingHome,
  modelSpec,
  localSource,
  fsMod = fs,
  platform = process.platform,
  privateStatusFn = privateStatus,
} = {}) {
  validateSafePath(localSource, { platform, label: '离线权重路径' });
  if (/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(localSource)) {
    throw makeMattingError('MATTING_MODEL_FILE_MISSING', `离线权重路径禁止包含 .. 越界片段：${localSource}`, EXIT_GATE_FAIL);
  }
  const absSrc = path.resolve(localSource);
  const srcLst = fsMod.lstatSync(absSrc, { throwIfNoEntry: false });
  if (!srcLst || srcLst.isSymbolicLink()) {
    throw makeMattingError('MATTING_MODEL_FILE_MISSING', `离线权重路径不存在或为符号链接：${absSrc}`, EXIT_GATE_FAIL);
  }

  let fileToCopy = absSrc;
  if (srcLst.isDirectory()) {
    fileToCopy = path.join(absSrc, modelSpec.file.filename);
    const subLst = fsMod.lstatSync(fileToCopy, { throwIfNoEntry: false });
    if (!subLst || subLst.isSymbolicLink() || !subLst.isFile()) {
      throw makeMattingError('MATTING_MODEL_FILE_MISSING', `目录中缺失标准权重文件 ${modelSpec.file.filename}：${fileToCopy}`, EXIT_GATE_FAIL);
    }
  } else if (!srcLst.isFile()) {
    throw makeMattingError('MATTING_MODEL_FILE_MISSING', `离线权重非普通文件：${absSrc}`, EXIT_GATE_FAIL);
  }

  assertSafePrivateTree(mattingHome, { extraRelPaths: ['models', `models/${modelSpec.file.filename}`], fsMod, platform });
  const modelsDir = path.join(mattingHome, 'models');
  ensureAndVerifyPrivatePath(modelsDir, { isDir: true, fsMod, platform, privateStatusFn });

  const finalPath = path.join(modelsDir, modelSpec.file.filename);
  const partPath = path.join(modelsDir, `.${modelSpec.file.filename}.part.${process.pid}`);
  try {
    fsMod.copyFileSync(fileToCopy, partPath);
    const { sha256, sizeBytes } = sha256FileStreamSync(partPath, fsMod);
    if (sizeBytes !== modelSpec.file.sizeBytes || sha256 !== modelSpec.file.sha256) {
      throw makeMattingError(
        'MATTING_MODEL_SHA_MISMATCH',
        `离线权重 ${modelSpec.id} 校验失败（期望 ${modelSpec.file.sizeBytes}B/${modelSpec.file.sha256.slice(0, 12)}，实际 ${sizeBytes}B/${sha256.slice(0, 12)}）`,
        EXIT_GATE_FAIL,
      );
    }
    fsMod.renameSync(partPath, finalPath);
    ensureAndVerifyPrivatePath(finalPath, { isDir: false, fsMod, platform, privateStatusFn });
    return { ok: true, modelId: modelSpec.id, modelPath: finalPath, source: 'local-import', sizeBytes, sha256 };
  } catch (err) {
    try { fsMod.unlinkSync(partPath); } catch { /* ignore */ }
    throw err;
  }
}

function downloadOnce({ url, partPath, maxBytes, idleTimeoutMs, fsMod, allowLocalTestHttp, httpGetFn = null }) {
  return new Promise((resolve, reject) => {
    const visitedRedirects = new Set();
    let activeReq = null;
    let settled = false;
    const finishErr = (err) => {
      if (settled) return;
      settled = true;
      if (activeReq) { try { activeReq.destroy(); } catch { /* ignore */ } }
      reject(err);
    };

    const doRequest = (curUrl, redirectDepth) => {
      if (redirectDepth > 5) {
        return finishErr(makeMattingError('MATTING_DOWNLOAD_FAILED', '重定向次数超过上限（5）', EXIT_GATE_FAIL));
      }
      let parsed;
      try {
        parsed = assertSafeDownloadUrl(curUrl, { allowLocalTestHttp });
      } catch (e) {
        return finishErr(e);
      }
      const getFn = httpGetFn || ((u, opts, cb) => (u.protocol === 'http:' ? http.get(u, opts, cb) : https.get(u, opts, cb)));
      activeReq = getFn(parsed, { timeout: idleTimeoutMs, headers: { 'User-Agent': 'dsbot-hive-portrait-matting/2.17.0' } }, (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          let nextUrl;
          try { nextUrl = new URL(res.headers.location, parsed).toString(); } catch {
            return finishErr(makeMattingError('MATTING_DOWNLOAD_FAILED', '非法重定向目标', EXIT_GATE_FAIL));
          }
          if (visitedRedirects.has(nextUrl)) {
            return finishErr(makeMattingError('MATTING_DOWNLOAD_FAILED', '检测到重定向环路', EXIT_GATE_FAIL));
          }
          visitedRedirects.add(nextUrl);
          return doRequest(nextUrl, redirectDepth + 1);
        }
        if (status !== 200) {
          res.resume();
          return finishErr(makeMattingError('MATTING_DOWNLOAD_FAILED', `镜像返回 HTTP ${status}`, EXIT_GATE_FAIL));
        }

        const out = fsMod.createWriteStream(partPath, { mode: 0o600 });
        const hash = crypto.createHash('sha256');
        let received = 0;

        const failStream = (err) => {
          try { res.destroy(); } catch { /* ignore */ }
          try { out.destroy(); } catch { /* ignore */ }
          finishErr(err);
        };

        res.on('data', (chunk) => {
          received += chunk.length;
          if (received > maxBytes) {
            return failStream(
              makeMattingError('MATTING_DOWNLOAD_FAILED', `下载字节 ${received} 超出锁表限流熔断上限 ${maxBytes}`, EXIT_GATE_FAIL),
            );
          }
          hash.update(chunk);
          if (!out.write(chunk)) {
            res.pause();
            out.once('drain', () => res.resume());
          }
        });
        res.on('error', (err) => failStream(makeMattingError('MATTING_DOWNLOAD_FAILED', `网络流中断：${err.message}`, EXIT_GATE_FAIL)));
        out.on('error', (err) => failStream(makeMattingError('MATTING_DOWNLOAD_FAILED', `写入临时权重失败：${err.message}`, EXIT_GATE_FAIL)));
        res.on('end', () => {
          out.end(() => {
            if (settled) return;
            settled = true;
            resolve({ sizeBytes: received, sha256: hash.digest('hex') });
          });
        });
      });

      activeReq.on('timeout', () => {
        finishErr(makeMattingError('MATTING_DOWNLOAD_FAILED', `下载连接或空闲超时（>${idleTimeoutMs}ms）`, EXIT_GATE_FAIL));
      });
      activeReq.on('error', (err) => {
        finishErr(makeMattingError('MATTING_DOWNLOAD_FAILED', `请求失败：${err.message}`, EXIT_GATE_FAIL));
      });
    };

    doRequest(url, 0);
  });
}

/**
 * 按 [所选 mirror (非 null), ...其余非 null 镜像] 顺序自动回退下载并校验精确 sizeBytes 与 SHA-256。
 */
export async function downloadModelWithMirrors({
  mattingHome,
  modelSpec,
  preferredMirror = 'hf-mirror',
  env = process.env,
  idleTimeoutMs = 30000,
  retriesPerMirror = 2,
  fsMod = fs,
  platform = process.platform,
  privateStatusFn = privateStatus,
  mirrorOrderOverride = null,
  allowLocalTestHttp = false,
  httpGetFn = null,
} = {}) {
  validateProxyEnv(env);
  assertSafePrivateTree(mattingHome, { extraRelPaths: ['models', `models/${modelSpec.file.filename}`], fsMod, platform });
  const modelsDir = path.join(mattingHome, 'models');
  ensureAndVerifyPrivatePath(modelsDir, { isDir: true, fsMod, platform, privateStatusFn });

  const candidates = [];
  if (Array.isArray(mirrorOrderOverride)) {
    for (const item of mirrorOrderOverride) candidates.push(item);
  } else {
    const order = [preferredMirror, ...MIRROR_KEYS.filter((k) => k !== preferredMirror)];
    for (const mk of order) {
      const entry = modelSpec.mirrors?.[mk];
      if (entry && entry.url) candidates.push({ mirror: mk, url: entry.url, revision: entry.revision });
    }
  }
  if (candidates.length === 0) {
    throw makeMattingError('MATTING_LOCK_UNPINNED', `模型 ${modelSpec.id} 无可用镜像地址`, EXIT_GATE_FAIL);
  }

  const finalPath = path.join(modelsDir, modelSpec.file.filename);
  const partPath = path.join(modelsDir, `.${modelSpec.file.filename}.part.${process.pid}`);
  const maxBytes = Math.ceil(modelSpec.file.sizeBytes * 1.05);
  let lastError = null;

  for (const cand of candidates) {
    for (let attempt = 1; attempt <= retriesPerMirror; attempt++) {
      try { fsMod.unlinkSync(partPath); } catch { /* ignore */ }
      try {
        const dl = await downloadOnce({
          url: cand.url,
          partPath,
          maxBytes,
          idleTimeoutMs,
          fsMod,
          allowLocalTestHttp,
          httpGetFn,
        });
        if (dl.sizeBytes !== modelSpec.file.sizeBytes || dl.sha256 !== modelSpec.file.sha256) {
          try { fsMod.unlinkSync(partPath); } catch { /* ignore */ }
          throw makeMattingError(
            'MATTING_MODEL_SHA_MISMATCH',
            `镜像 ${cand.mirror} 下载的 ${modelSpec.id} 校验失败（期望 ${modelSpec.file.sizeBytes}B/${modelSpec.file.sha256.slice(0, 12)}，实际 ${dl.sizeBytes}B/${dl.sha256.slice(0, 12)}）`,
            EXIT_GATE_FAIL,
          );
        }
        fsMod.renameSync(partPath, finalPath);
        ensureAndVerifyPrivatePath(finalPath, { isDir: false, fsMod, platform, privateStatusFn });
        return {
          ok: true,
          modelId: modelSpec.id,
          modelPath: finalPath,
          mirror: cand.mirror,
          revision: cand.revision || null,
          sizeBytes: dl.sizeBytes,
          sha256: dl.sha256,
        };
      } catch (err) {
        try { fsMod.unlinkSync(partPath); } catch { /* ignore */ }
        lastError = err;
        // 若已明确 SHA 不匹配，直接立即报错，避免掩盖篡改风险
        if (err?.code === 'MATTING_MODEL_SHA_MISMATCH') throw err;
      }
    }
  }

  throw lastError || makeMattingError('MATTING_DOWNLOAD_FAILED', `模型 ${modelSpec.id} 所有镜像下载失败`, EXIT_GATE_FAIL);
}
