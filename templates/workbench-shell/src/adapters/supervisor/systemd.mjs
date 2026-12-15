import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export class SystemdSupervisorAdapter {
  constructor(cfg = {}) {
    this.mode = 'systemd';
    this._defaultService = String(cfg?.adapters?.supervisor?.serviceName || '').trim();
  }

  available() {
    return process.platform === 'linux';
  }

  async restart(serviceName = '') {
    const unit = String(serviceName || this._defaultService || '').trim();
    if (process.platform !== 'linux') {
      return { ok: false, skipped: 'not_linux' };
    }
    if (!unit) {
      return { ok: false, skipped: 'no_service_name' };
    }
    try {
      await execFileAsync('systemctl', ['--user', 'restart', unit], { timeout: 15000 });
      return { ok: true, target: unit };
    } catch (err) {
      return { ok: false, target: unit, error: String(err?.message || err) };
    }
  }
}
