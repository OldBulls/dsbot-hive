const VIDEO_MODE_TIMEOUT_MS = 180_000;
import fs from 'node:fs';
import http from 'node:http';
import { WbError } from '../../http/errors.mjs';
import { nowMs } from '../../lib/time.mjs';

export class HttpKbAdapter {
  constructor(cfg = {}, logger = null, { platform = process.platform } = {}) {
    this.mode = 'http';
    this.cfg = cfg;
    this.logger = logger;
    this._platform = platform;
    this._consecutiveFailures = 0;
    this._circuitOpenUntil = 0;
    this._healthCache = null;
    this._healthCacheAt = 0;
  }

  _baseUrl() {
    return String(this.cfg?.kb?.base_url || this.cfg?.adapters?.kb?.http?.baseUrl || '').trim().replace(/\/+$/, '');
  }

  _tokenFile() {
    return String(this.cfg?.kb?.token_file || this.cfg?.adapters?.kb?.http?.tokenFile || '').trim();
  }

  _timeoutMs() {
    return Number(this.cfg?.kb?.timeout_ms || this.cfg?.adapters?.kb?.http?.timeoutMs || 5000);
  }

  _defaultProjectScopes() {
    const raw = this.cfg?.projectScope || this.cfg?.kb?.project_scope;
    if (Array.isArray(raw) && raw.length > 0) return raw.map((s) => String(s || '').trim()).filter(Boolean);
    if (typeof raw === 'string' && raw.trim()) return [raw.trim()];
    return ['default'];
  }

  available() {
    return Boolean(this._baseUrl());
  }

  _readToken() {
    const tokenFile = this._tokenFile();
    if (!tokenFile || !fs.existsSync(tokenFile)) {
      throw new WbError('KB_TOKEN_MISSING', 503, 'Knowledge base client token file not found');
    }
    if (this._platform !== 'win32') {
      const st = fs.statSync(tokenFile);
      const mode = st.mode & 0o777;
      if (mode !== 0o600) {
        throw new WbError(
          'KB_TOKEN_PERMS_INVALID',
          503,
          `Knowledge base token file permissions must be 0600 (got 0${mode.toString(8)})`
        );
      }
    }
    const tok = fs.readFileSync(tokenFile, 'utf8').trim();
    if (!tok) {
      throw new WbError('KB_TOKEN_MISSING', 503, 'Knowledge base client token file is empty');
    }
    return tok;
  }

  _assertCircuitClosed() {
    const now = nowMs();
    if (now < this._circuitOpenUntil) {
      throw new WbError('KB_OFFLINE', 503, 'Knowledge base circuit breaker is open');
    }
  }

  _recordTransportFailure() {
    this._consecutiveFailures += 1;
    if (this._consecutiveFailures >= 3) {
      this._circuitOpenUntil = nowMs() + 30000;
    }
  }

  _recordSuccess() {
    this._consecutiveFailures = 0;
    this._circuitOpenUntil = 0;
  }

  resetCircuit() {
    this._consecutiveFailures = 0;
    this._circuitOpenUntil = 0;
  }

  async _request(method, relPath, { body = null, headers = {}, requireAuth = true, timeoutMs = null } = {}) {
    this._assertCircuitClosed();
    const baseUrl = this._baseUrl();
    if (!baseUrl) {
      throw new WbError('KB_NOT_CONFIGURED', 503, 'Knowledge base HTTP baseUrl is not configured');
    }
    const fullUrl = new URL(`${baseUrl}${relPath.startsWith('/') ? relPath : '/' + relPath}`);
    if (fullUrl.protocol !== 'http:' || (fullUrl.hostname !== '127.0.0.1' && fullUrl.hostname !== 'localhost')) {
      throw new WbError('KB_URL_FORBIDDEN', 500, 'Knowledge base URL must be loopback HTTP');
    }

    const reqHeaders = {
      Accept: 'application/json',
      ...headers,
    };
    if (requireAuth) {
      const tok = this._readToken();
      reqHeaders.Authorization = `Bearer ${tok}`;
    }

    let payload = null;
    if (body !== null && body !== undefined) {
      payload = Buffer.from(JSON.stringify(body), 'utf8');
      reqHeaders['Content-Type'] = 'application/json; charset=utf-8';
      reqHeaders['Content-Length'] = String(payload.length);
    }

    const reqTimeoutMs = Number(timeoutMs || this._timeoutMs());

    return new Promise((resolve, reject) => {
      const req = http.request(
        {
          hostname: fullUrl.hostname,
          port: Number(fullUrl.port) || 80,
          path: `${fullUrl.pathname}${fullUrl.search}`,
          method,
          headers: reqHeaders,
          timeout: reqTimeoutMs,
        },
        (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            this._recordSuccess();
            const rawText = Buffer.concat(chunks).toString('utf8');
            let json = null;
            try {
              json = rawText ? JSON.parse(rawText) : null;
            } catch {
              json = { raw: rawText.slice(0, 500) };
            }
            resolve({
              status: res.statusCode || 500,
              headers: res.headers || {},
              data: json,
            });
          });
        }
      );

      req.on('timeout', () => {
        req.destroy(new Error('ETIMEDOUT'));
      });

      req.on('error', (err) => {
        this._recordTransportFailure();
        reject(new WbError('KB_OFFLINE', 503, `Knowledge base unreachable: ${err.code || err.message}`));
      });

      if (payload) req.write(payload);
      req.end();
    });
  }

  async health({ force = false } = {}) {
    const now = nowMs();
    if (!force && this._healthCache && now - this._healthCacheAt < 10000) {
      return this._healthCache;
    }
    if (!this._baseUrl()) {
      const summary = {
        state: 'unconfigured',
        mode: 'http',
        code: 'KB_NOT_CONFIGURED',
        message_zh: '未配置知识库服务地址',
        checked_at: now,
      };
      this._healthCache = summary;
      this._healthCacheAt = now;
      return summary;
    }
    let hasToken = true;
    let tokenErrCode = null;
    try {
      this._readToken();
    } catch (err) {
      hasToken = false;
      tokenErrCode = err instanceof WbError ? err.code : 'KB_TOKEN_MISSING';
    }
    try {
      const res = await this._request('GET', '/health', { requireAuth: hasToken });
      const data = res.data || {};
      const summary = {
        state: res.status === 200 && (data.status === 'ok' || data.status === 'degraded') ? data.status : 'degraded',
        mode: 'http',
        code: tokenErrCode,
        version: data.version || null,
        nas: data.nas ?? null,
        queue: data.queue || null,
        open_alerts: data.open_alerts ?? 0,
        sync: data.sync || null,
        checked_at: now,
      };
      this._healthCache = summary;
      this._healthCacheAt = now;
      return summary;
    } catch (err) {
      const summary = {
        state: 'offline',
        mode: 'http',
        code: tokenErrCode || (err instanceof WbError ? err.code : 'KB_OFFLINE'),
        checked_at: now,
      };
      this._healthCache = summary;
      this._healthCacheAt = now;
      return summary;
    }
  }

  async inspirations({ limit = 50, cursor = null, projectScope = null } = {}) {
    let scopeList;
    if (projectScope) {
      scopeList = Array.isArray(projectScope)
        ? projectScope
        : String(projectScope)
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
    } else {
      scopeList = [...this._defaultProjectScopes(), 'global'];
    }
    const scope =
      [...new Set(scopeList.map((s) => String(s || '').trim()).filter(Boolean))].join(',') || 'default,global';
    const qs = new URLSearchParams();
    qs.set('project_scope', scope);
    qs.set('limit', String(Math.max(1, Math.min(50, Number(limit) || 50))));
    if (cursor) qs.set('cursor', String(cursor));
    return this._request('GET', `/inspirations?${qs.toString()}`);
  }

  async search({ q, limit = 10, projectScope = null } = {}) {
    const scopes = projectScope
      ? Array.isArray(projectScope)
        ? projectScope
        : [projectScope]
      : this._defaultProjectScopes();
    return this._request('POST', '/search', {
      body: {
        query: String(q || '').trim(),
        limit: Math.max(1, Math.min(50, Number(limit) || 10)),
        project_scope: scopes,
      },
    });
  }

  async getDoc(docId) {
    return this._request('GET', `/docs/${encodeURIComponent(docId)}`);
  }

  async patchWorkflow(docId, body, { ifMatch = null, idempotencyKey = null } = {}) {
    const headers = {};
    if (ifMatch) headers['If-Match'] = String(ifMatch);
    if (idempotencyKey) headers['Idempotency-Key'] = String(idempotencyKey);
    return this._request('PATCH', `/docs/${encodeURIComponent(docId)}/workflow`, {
      body,
      headers,
    });
  }

  async ingest(body, { idempotencyKey = null } = {}) {
    const headers = {};
    if (idempotencyKey) headers['Idempotency-Key'] = String(idempotencyKey);
    return this._request('POST', '/ingest', {
      body,
      headers,
    });
  }

  async syncStatus() {
    return this._request('GET', '/sync/status');
  }

  async loginStart(platform, { idempotencyKey = null, allowFallback = false } = {}) {
    const headers = idempotencyKey ? { 'Idempotency-Key': String(idempotencyKey) } : {};
    return this._request('POST', `/sync/login/${encodeURIComponent(platform)}/start`, {
      body: allowFallback ? { allow_fallback: true } : {},
      headers,
      timeoutMs: 30000,
    });
  }

  async openExternalUrl(url) {
    return this._request('POST', '/sync/open-url', {
      body: { url },
      timeoutMs: 10000,
    });
  }

  async loginStatus(platform) {
    return this._request('GET', `/sync/login/${encodeURIComponent(platform)}/status`);
  }

  async loginVerify(platform, { idempotencyKey = null } = {}) {
    const headers = idempotencyKey ? { 'Idempotency-Key': String(idempotencyKey) } : {};
    return this._request('POST', `/sync/login/${encodeURIComponent(platform)}/verify`, {
      body: {},
      headers,
      timeoutMs: 30000,
    });
  }

  async loginCancel(platform, { idempotencyKey = null } = {}) {
    const headers = idempotencyKey ? { 'Idempotency-Key': String(idempotencyKey) } : {};
    return this._request('POST', `/sync/login/${encodeURIComponent(platform)}/cancel`, {
      body: {},
      headers,
      timeoutMs: 15000,
    });
  }

  async breakerReset(platform, { idempotencyKey = null } = {}) {
    const headers = idempotencyKey ? { 'Idempotency-Key': String(idempotencyKey) } : {};
    return this._request('POST', `/sync/breaker/${encodeURIComponent(platform)}/reset`, {
      body: {},
      headers,
    });
  }

  async syncDryRun(platform, { idempotencyKey = null } = {}) {
    const headers = idempotencyKey ? { 'Idempotency-Key': String(idempotencyKey) } : {};
    return this._request('POST', '/sync/trigger', {
      body: { scope: 'platform', platform, dry_run: true },
      headers,
      timeoutMs: 60000,
    });
  }

  async listAlerts({ state = 'open', tier = null, sinceMs = null, limit = 50, cursor = null } = {}) {
    const qs = new URLSearchParams();
    qs.set('state', state);
    if (tier) qs.set('tier', String(tier));
    if (sinceMs !== null && sinceMs !== undefined) qs.set('since_ms', String(sinceMs));
    qs.set('limit', String(Math.max(1, Math.min(50, Number(limit) || 50))));
    if (cursor) qs.set('cursor', String(cursor));
    return this._request('GET', `/alerts?${qs.toString()}`);
  }

  async ackAlert(alertId, { idempotencyKey = null } = {}) {
    const headers = idempotencyKey ? { 'Idempotency-Key': String(idempotencyKey) } : {};
    return this._request('POST', `/alerts/${encodeURIComponent(String(alertId))}/ack`, {
      body: {},
      headers,
    });
  }

  async ackAllAlerts({ idempotencyKey = null } = {}) {
    const headers = idempotencyKey ? { 'Idempotency-Key': String(idempotencyKey) } : {};
    return this._request('POST', '/alerts/ack-all', {
      body: {},
      headers,
    });
  }

  async listJobs({ state = 'DEAD_LETTER', limit = 50 } = {}) {
    return this.listPublicJobs({ state, limit });
  }

  async listPublicJobs({ state = 'DEAD_LETTER', limit = 50 } = {}) {
    const qs = new URLSearchParams();
    qs.set('scope', 'public_all');
    if (state) qs.set('state', state);
    qs.set('limit', String(Math.max(1, Math.min(50, Number(limit) || 50))));
    return this._request('GET', `/ingest/jobs?${qs.toString()}`);
  }

  async replayJob(jobId, { idempotencyKey = null } = {}) {
    const headers = idempotencyKey ? { 'Idempotency-Key': String(idempotencyKey) } : {};
    return this._request('POST', `/ingest/jobs/${encodeURIComponent(jobId)}/replay`, {
      body: {},
      headers,
    });
  }

  async videoMode() {
    return this._request('GET', '/video-mode', { timeoutMs: VIDEO_MODE_TIMEOUT_MS });
  }

  async switchVideoMode(body, { idempotencyKey = null } = {}) {
    const headers = idempotencyKey ? { 'Idempotency-Key': String(idempotencyKey) } : {};
    return this._request('POST', '/video-mode', {
      body,
      headers,
      timeoutMs: VIDEO_MODE_TIMEOUT_MS,
    });
  }

  async repairVideoMode(body, { idempotencyKey = null } = {}) {
    const headers = idempotencyKey ? { 'Idempotency-Key': String(idempotencyKey) } : {};
    return this._request('POST', '/video-mode/repair', {
      body,
      headers,
      timeoutMs: VIDEO_MODE_TIMEOUT_MS,
    });
  }

  async requestDeepWatch(docId, { idempotencyKey = null } = {}) {
    const headers = idempotencyKey ? { 'Idempotency-Key': String(idempotencyKey) } : {};
    return this._request('POST', `/media/deep-watch/${encodeURIComponent(docId)}`, {
      body: {},
      headers,
      timeoutMs: 15000,
    });
  }

  async requestDeepWatchByUrl(urlText, { autoIngest = false, idempotencyKey = null } = {}) {
    const headers = idempotencyKey ? { 'Idempotency-Key': String(idempotencyKey) } : {};
    return this._request('POST', '/media/deep-watch-url', {
      body: { url_text: String(urlText || ''), auto_ingest: Boolean(autoIngest) },
      headers,
      timeoutMs: 25000,
    });
  }

  async requestMediaIngestUrl({ urlText, wantDeepWatch = false, projectScope = ['global'], idempotencyKey = null } = {}) {
    const headers = idempotencyKey ? { 'Idempotency-Key': String(idempotencyKey) } : {};
    return this._request('POST', '/media/ingest-url', {
      body: {
        url_text: String(urlText || ''),
        want_deep_watch: Boolean(wantDeepWatch),
        project_scope: Array.isArray(projectScope) ? projectScope : ['global'],
      },
      headers,
      timeoutMs: 25000,
    });
  }

  async listMediaUrlJobs({ limit = 10 } = {}) {
    const qs = new URLSearchParams();
    qs.set('scope', 'public_all');
    qs.set('limit', String(Math.max(1, Math.min(50, Number(limit) || 20))));
    return this._request('GET', `/ingest/jobs?${qs.toString()}`);
  }
}
