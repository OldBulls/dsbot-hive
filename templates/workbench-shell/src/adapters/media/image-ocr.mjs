import { execFile } from 'node:child_process';
import { stat, realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const source = fileURLToPath(new URL('./vision.swift', import.meta.url));
const unavailable = Object.freeze({ available: false });
const cache = new Map();
let queue = Promise.resolve();

// 串行限制本地识别进程数，同一版本图片并发请求共享同一份结果。原文只保留在进程内。
export async function ocrImage(file) {
  if (process.platform !== 'darwin') return unavailable;
  try {
    const abs = await realpath(file);
    const info = await stat(abs);
    if (!info.isFile()) return unavailable;
    const key = JSON.stringify([abs, info.mtimeMs, info.size, info.ctimeMs]);
    if (cache.has(key)) return { ...await cache.get(key), cached: true };
    const pending = queue.then(async () => {
      try {
        const { stdout } = await run('/usr/bin/swift', [source, abs], { timeout: 30000, maxBuffer: 1024 * 1024 });
        return { available: true, text: stdout.trim(), cached: false };
      } catch {
        cache.delete(key);
        return unavailable;
      }
    });
    queue = pending.then(() => {});
    cache.set(key, pending);
    if (cache.size > 512) cache.delete(cache.keys().next().value);
    return await pending;
  } catch {
    return unavailable;
  }
}
