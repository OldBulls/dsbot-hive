import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export class LaunchdSupervisorAdapter {
  constructor(cfg = {}) {
    this.mode = 'launchd';
    this._defaultService = String(cfg?.adapters?.supervisor?.serviceName || '').trim();
  }

  available() {
    return process.platform === 'darwin' && typeof process.getuid === 'function';
  }

  async restart(serviceName = '') {
    const label = String(serviceName || this._defaultService || '').trim();
    const uid = typeof process.getuid === 'function' ? process.getuid() : null;
    if (process.platform !== 'darwin' || uid === null) {
      return { ok: false, skipped: 'not_macos' };
    }
    if (!label) {
      return { ok: false, skipped: 'no_service_name' };
    }
    const target = `gui/${uid}/${label}`;
    try {
      await execFileAsync('launchctl', ['kickstart', '-k', target], { timeout: 15000 });
      return { ok: true, target };
    } catch (err) {
      return { ok: false, target, error: String(err?.message || err) };
    }
  }
}
