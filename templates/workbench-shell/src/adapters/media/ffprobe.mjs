import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { resolveExecutable } from '../bin-resolver.mjs';
import { probeImageSize, scanMp4Faststart } from './none.mjs';

const execFileAsync = promisify(execFile);

export function resolveFfprobeInfo(configuredPath = '', opts = {}) {
  return resolveExecutable('ffprobe', configuredPath, opts);
}

export function resolveEgoBrowserInfo(configuredPath = '', opts = {}) {
  const platform = opts.platform || process.platform;
  if (platform === 'linux') {
    return { ok: false, status: 'unsupported_os', path: null, detectedPath: null, source: 'none' };
  }
  return resolveExecutable('ego-browser', configuredPath, opts);
}

export async function isEgoLiteProcessRunning({ platform = process.platform } = {}) {
  try {
    if (platform === 'win32') {
      const { stdout } = await execFileAsync('tasklist', ['/FO', 'CSV', '/NH'], { timeout: 3000 });
      return String(stdout || '').toLowerCase().includes('ego-lite.exe');
    }
    if (platform === 'linux') return false;
    const { stdout } = await execFileAsync('/bin/ps', ['-eo', 'command='], { timeout: 3000 });
    for (const line of String(stdout || '').split('\n')) {
      const low = line.toLowerCase();
      if ((low.includes('ego lite.app/contents/macos/ego lite') || low.includes('ego-lite.exe')) && !low.includes('--type=')) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

export async function runEgoBrowserNodeScript(configuredBin, scriptSource, { timeoutMs = 90_000, env = {}, resolveOpts = {} } = {}) {
  const info = resolveEgoBrowserInfo(configuredBin, resolveOpts);
  if (!info.ok || !info.path) {
    const skipped =
      info.status === 'not_reachable'
        ? 'ego_not_reachable'
        : info.status === 'unsupported_os'
          ? 'ego_unsupported_os'
          : 'ego_not_installed';
    return { ok: false, skipped, detectedPath: info.detectedPath || null, stdout: '', stderr: '' };
  }

  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let killTimer = null;

    const proc = spawn(info.path, ['nodejs', '-e', String(scriptSource || '')], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, ...env },
    });

    const finish = (res) => {
      if (settled) return;
      settled = true;
      if (killTimer) clearTimeout(killTimer);
      clearTimeout(hardTimer);
      resolve(res);
    };

    const hardTimer = setTimeout(() => {
      try {
        proc.kill('SIGTERM');
      } catch {
        // ignore
      }
      killTimer = setTimeout(() => {
        try {
          proc.kill('SIGKILL');
        } catch {
          // ignore
        }
      }, 3000);
      killTimer.unref?.();
      finish({ ok: false, timedOut: true, error: 'ego_detect_timeout', stdout, stderr });
    }, Math.max(5000, Number(timeoutMs) || 90_000));
    hardTimer.unref?.();

    proc.stdout?.on('data', (chunk) => {
      if (stdout.length < 2 * 1024 * 1024) stdout += chunk.toString('utf8');
    });
    proc.stderr?.on('data', (chunk) => {
      if (stderr.length < 256 * 1024) stderr += chunk.toString('utf8');
    });
    proc.on('error', (err) => {
      finish({ ok: false, error: String(err?.message || err), stdout, stderr });
    });
    proc.on('close', (code) => {
      finish({ ok: code === 0, exitCode: code, stdout, stderr });
    });
  });
}

export class FfprobeMediaProbeAdapter {
  constructor(cfg = {}, resolveOpts = {}) {
    this.mode = 'ffprobe';
    this._configuredPath = String(cfg?.adapters?.mediaProbe?.ffprobe || cfg?.ffprobe_bin || '').trim();
    this._resolveOpts = resolveOpts;
  }

  resolve(overrideBin = null) {
    const target = overrideBin !== null && overrideBin !== undefined ? String(overrideBin || '').trim() : this._configuredPath;
    return resolveFfprobeInfo(target, this._resolveOpts);
  }

  available() {
    return this.resolve().ok;
  }

  reason() {
    return this.resolve().status;
  }

  binPath() {
    return this.resolve().path;
  }

  async probeVideo(absPath, overrideBin = null) {
    const info = this.resolve(overrideBin);
    if (!info.ok || !info.path) return null;
    try {
      const { stdout } = await execFileAsync(
        info.path,
        [
          '-v',
          'error',
          '-select_streams',
          'v:0',
          '-show_entries',
          'stream=width,height,codec_name:format=duration',
          '-of',
          'json',
          absPath,
        ],
        { timeout: 10000 }
      );
      const parsed = JSON.parse(stdout || '{}');
      const stream = Array.isArray(parsed.streams) ? parsed.streams[0] : null;
      const dur = Number(parsed.format?.duration || 0);
      if (!stream || !Number.isFinite(dur)) return null;
      return {
        width: Number(stream.width || 0),
        height: Number(stream.height || 0),
        codec: String(stream.codec_name || ''),
        duration: dur,
      };
    } catch {
      return null;
    }
  }

  probeImage(absPath) {
    return probeImageSize(absPath);
  }

  scanFaststart(absPath) {
    return scanMp4Faststart(absPath);
  }
}
