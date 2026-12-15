export class NoneSupervisorAdapter {
  constructor() {
    this.mode = 'none';
  }

  available() {
    return false;
  }

  async restart() {
    return { ok: false, skipped: 'supervisor_none' };
  }
}
