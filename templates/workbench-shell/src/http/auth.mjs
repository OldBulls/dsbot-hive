import { randomToken, sha256Hex, timingSafeEqualHex } from '../lib/hash.mjs';
import { nowMs } from '../lib/time.mjs';
import { WbError } from './errors.mjs';

const WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS_PER_IP = 10;
const GLOBAL_LOCK_FAILS = 20;
const GLOBAL_LOCK_MS = 15 * 60 * 1000;

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = v;
  }
  return out;
}

export class AuthManager {
  constructor(db, cfg, audit) {
    this.db = db;
    this.cfg = cfg;
    this.audit = audit;
    this._ipAttempts = new Map();
    this._consecutiveFails = 0;
    this._globalLockUntil = 0;
  }

  _checkLoginRateLimit(ip, traceId) {
    const now = nowMs();
    if (now < this._globalLockUntil) {
      this.audit.record({
        traceId,
        action: 'auth_login',
        result: 'denied',
        code: 'RATE_LIMITED',
        detail: { reason: 'global_lock' },
      });
      throw new WbError('RATE_LIMITED', 429, 'Login temporarily locked due to repeated failures');
    }
    const list = (this._ipAttempts.get(ip) || []).filter((ts) => now - ts < WINDOW_MS);
    this._ipAttempts.set(ip, list);
    if (list.length >= MAX_ATTEMPTS_PER_IP) {
      this.audit.record({
        traceId,
        action: 'auth_login',
        result: 'denied',
        code: 'RATE_LIMITED',
        detail: { reason: 'ip_window' },
      });
      throw new WbError('RATE_LIMITED', 429, 'Too many login attempts; try again later');
    }
  }

  _recordLoginFail(ip, traceId, reason) {
    const now = nowMs();
    const list = (this._ipAttempts.get(ip) || []).filter((ts) => now - ts < WINDOW_MS);
    list.push(now);
    this._ipAttempts.set(ip, list);
    this._consecutiveFails += 1;
    if (this._consecutiveFails >= GLOBAL_LOCK_FAILS) {
      this._globalLockUntil = nowMs() + GLOBAL_LOCK_MS;
      this._consecutiveFails = 0;
      this.audit.record({
        traceId,
        action: 'auth_global_lock',
        result: 'denied',
        code: 'RATE_LIMITED',
        detail: { lock_minutes: 15 },
      });
    } else {
      this.audit.record({
        traceId,
        action: 'auth_login',
        result: 'denied',
        code: 'UNAUTHORIZED',
        detail: { reason },
      });
    }
  }

  _createSession(role, { secure = false } = {}) {
    const sid = randomToken(32);
    const sidSha = sha256Hex(sid);
    const csrf = randomToken(32);
    const now = nowMs();
    const ttlMs = (this.cfg.session_ttl_sec || 604800) * 1000;
    this.db
      .prepare(
        `INSERT INTO sessions(sid_sha256, role, csrf_token, created_at, expires_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(sidSha, role, csrf, now, now + ttlMs, now);
    const cookie =
      `wb_sid=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(ttlMs / 1000)}` +
      (secure ? '; Secure' : '');
    return { sid, sidSha, role, csrf, cookie };
  }

  loginWithKey(rawKey, ip, traceId, { secure = false } = {}) {
    this._checkLoginRateLimit(ip, traceId);
    if (typeof rawKey !== 'string' || rawKey.length < 8) {
      this._recordLoginFail(ip, traceId, 'empty_key');
      throw new WbError('UNAUTHORIZED', 401, 'Invalid key');
    }
    const candidateSha = sha256Hex(rawKey);
    let role = null;
    if (timingSafeEqualHex(candidateSha, this.cfg.keys.admin_sha256)) {
      role = 'admin';
    } else if (timingSafeEqualHex(candidateSha, this.cfg.keys.readonly_sha256)) {
      role = 'readonly';
    }
    if (!role) {
      this._recordLoginFail(ip, traceId, 'bad_key');
      throw new WbError('UNAUTHORIZED', 401, 'Invalid key');
    }
    this._consecutiveFails = 0;
    const sess = this._createSession(role, { secure });
    this.audit.record({
      traceId,
      actorRole: role,
      actorLabel: sess.sidSha.slice(0, 8),
      action: 'auth_login',
      result: 'ok',
    });
    return sess;
  }

  issueLoginTicket(role, ttlMs = 300000) {
    if (role !== 'admin' && role !== 'readonly') {
      throw new WbError('INVALID_REQUEST', 400, 'role must be admin or readonly');
    }
    const clampedTtl = Math.max(1000, Math.min(300000, ttlMs));
    const ticket = `lt_${randomToken(24)}`;
    const ticketSha = sha256Hex(ticket);
    const now = nowMs();
    this.db
      .prepare(
        `INSERT INTO login_tickets(ticket_sha256, role, created_at, expires_at, used_at)
         VALUES (?, ?, ?, ?, NULL)`
      )
      .run(ticketSha, role, now, now + clampedTtl);
    return { ticket, role, expires_at: now + clampedTtl };
  }

  redeemLoginTicket(rawTicket, ip, traceId, { secure = false } = {}) {
    this._checkLoginRateLimit(ip, traceId);
    // P1-2: Reject long-term keys or non-ticket strings on ?key= immediately!
    if (typeof rawTicket !== 'string' || !rawTicket.startsWith('lt_')) {
      this._recordLoginFail(ip, traceId, 'non_ticket_in_url');
      return null;
    }
    const sha = sha256Hex(rawTicket);
    const now = nowMs();
    const row = this.db
      .prepare(
        `UPDATE login_tickets
            SET used_at = ?
          WHERE ticket_sha256 = ? AND used_at IS NULL AND expires_at > ?
          RETURNING role`
      )
      .get(now, sha, now);
    if (!row) {
      this._recordLoginFail(ip, traceId, 'invalid_or_used_ticket');
      return null;
    }
    this._consecutiveFails = 0;
    const sess = this._createSession(String(row.role), { secure });
    this.audit.record({
      traceId,
      actorRole: sess.role,
      actorLabel: sess.sidSha.slice(0, 8),
      action: 'auth_ticket_login',
      result: 'ok',
    });
    return sess;
  }

  authenticateSession(req) {
    // Reject Authorization header on non-bot routes (prevents bot_key reuse on browser routes)
    if (req.headers.authorization) {
      throw new WbError('UNAUTHORIZED', 401, 'Bearer token is not accepted on browser API routes');
    }
    const cookies = parseCookies(req.headers.cookie);
    const sid = cookies.wb_sid;
    if (!sid) {
      throw new WbError('UNAUTHORIZED', 401, 'Authentication required');
    }
    const sidSha = sha256Hex(sid);
    const now = nowMs();
    const row = this.db
      .prepare('SELECT sid_sha256, role, csrf_token, expires_at FROM sessions WHERE sid_sha256 = ?')
      .get(sidSha);
    if (!row || Number(row.expires_at) <= now) {
      throw new WbError('UNAUTHORIZED', 401, 'Session expired or invalid');
    }
    this.db.prepare('UPDATE sessions SET last_seen_at = ? WHERE sid_sha256 = ?').run(now, sidSha);
    return {
      role: String(row.role),
      sidSha,
      actorLabel: sidSha.slice(0, 8),
      csrfToken: String(row.csrf_token),
    };
  }

  requireBrowserAuth(req, { requireAdmin = false } = {}) {
    const session = this.authenticateSession(req);
    const method = (req.method || 'GET').toUpperCase();
    const isWrite = method !== 'GET' && method !== 'HEAD';
    if (session.role === 'readonly' && (requireAdmin || isWrite)) {
      throw new WbError('READONLY', 403, 'Readonly session cannot perform write operations');
    }
    if (requireAdmin && session.role !== 'admin') {
      throw new WbError('FORBIDDEN', 403, 'Admin role required');
    }
    if (isWrite) {
      const csrfHeader = String(req.headers['x-csrf-token'] || '');
      if (!csrfHeader || !timingSafeEqualHex(csrfHeader, session.csrfToken)) {
        throw new WbError('CSRF_INVALID', 403, 'Invalid or missing X-CSRF-Token');
      }
    }
    return session;
  }

  requireBotAuth(req) {
    if (req.headers.cookie && parseCookies(req.headers.cookie).wb_sid) {
      throw new WbError('UNAUTHORIZED', 401, 'Cookie auth is not accepted on /api/bot/*');
    }
    const auth = String(req.headers.authorization || '');
    if (!auth.startsWith('Bearer ')) {
      throw new WbError('UNAUTHORIZED', 401, 'Missing Bearer token');
    }
    const token = auth.slice(7).trim();
    if (!timingSafeEqualHex(sha256Hex(token), this.cfg.keys.bot_sha256)) {
      throw new WbError('UNAUTHORIZED', 401, 'Invalid bot token');
    }
    const botName = String(req.headers['x-bot-name'] || '').trim();
    if (!botName || !(this.cfg.bot_names || []).includes(botName)) {
      throw new WbError('BOT_FORBIDDEN', 403, `Unknown or disallowed X-Bot-Name: ${botName}`);
    }
    return {
      role: 'bot',
      actorLabel: botName,
      botName,
    };
  }

  logout(sidSha, { secure = false } = {}) {
    this.db.prepare('DELETE FROM sessions WHERE sid_sha256 = ?').run(sidSha);
    return 'wb_sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' + (secure ? '; Secure' : '');
  }

  cleanupExpired() {
    const now = nowMs();
    this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
    this.db.prepare('DELETE FROM login_tickets WHERE expires_at <= ?').run(now);
    this.db.prepare('DELETE FROM idempotency_keys WHERE expires_at <= ?').run(now);
  }
}
