export class KbEngineSessionAdapter {
  constructor(kbOrGetter) {
    this.mode = 'kb-engine';
    this._getKb = typeof kbOrGetter === 'function' ? kbOrGetter : () => kbOrGetter;
  }

  _kb() {
    return this._getKb();
  }

  available() {
    const kb = this._kb();
    return Boolean(kb && typeof kb.syncStatus === 'function' && (kb.available ? kb.available() : true));
  }

  async syncStatus() {
    return this._kb().syncStatus();
  }

  async status(platform) {
    return this._kb().loginStatus(platform);
  }

  async startLogin(platform, opts) {
    return this._kb().loginStart(platform, opts);
  }

  async verifyLogin(platform, opts) {
    return this._kb().loginVerify(platform, opts);
  }

  async cancelLogin(platform, opts) {
    return this._kb().loginCancel(platform, opts);
  }

  async dryRun(platform, opts) {
    return this._kb().syncDryRun(platform, opts);
  }

  async resetBreaker(platform, opts) {
    return this._kb().breakerReset(platform, opts);
  }
}
