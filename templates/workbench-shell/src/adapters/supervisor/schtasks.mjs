import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export class SchtasksSupervisorAdapter {
  constructor(cfg = {}) {
    this.mode = 'schtasks';
    this._defaultService = String(cfg?.adapters?.supervisor?.serviceName || '').trim();
  }

  available() {
    return process.platform === 'win32';
  }

  async restart(serviceName = '') {
    const taskName = String(serviceName || this._defaultService || '').trim();
    if (process.platform !== 'win32') {
      return { ok: false, skipped: 'not_windows' };
    }
    if (!taskName) {
      return { ok: false, skipped: 'no_service_name' };
    }
    try {
      await execFileAsync('schtasks', ['/Run', '/TN', taskName], { timeout: 15000 });
      return { ok: true, target: taskName };
    } catch (err) {
      return { ok: false, target: taskName, error: String(err?.message || err) };
    }
  }
}
