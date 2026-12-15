export class KbEngineVideoAiAdapter {
  constructor(kbOrGetter) {
    this.mode = 'kb-engine';
    this._getKb = typeof kbOrGetter === 'function' ? kbOrGetter : () => kbOrGetter;
  }

  _kb() {
    return this._getKb();
  }

  available() {
    const kb = this._kb();
    return Boolean(kb && typeof kb.videoMode === 'function' && (kb.available ? kb.available() : true));
  }

  async getMode() {
    return this._kb().videoMode();
  }

  async switchMode(body, opts) {
    return this._kb().switchVideoMode(body, opts);
  }

  async repair(body, opts) {
    return this._kb().repairVideoMode(body, opts);
  }

  async ingestUrl(params) {
    return this._kb().requestMediaIngestUrl(params);
  }

  async deepWatch(docId, opts) {
    return this._kb().requestDeepWatch(docId, opts);
  }

  async deepWatchByUrl(urlText, opts) {
    return this._kb().requestDeepWatchByUrl(urlText, opts);
  }

  async listMediaUrlJobs(opts) {
    return this._kb().listMediaUrlJobs(opts);
  }
}
