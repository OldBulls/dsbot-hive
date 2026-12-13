/**
 * 会话与鉴权（通用层）
 *
 * 三套入口，互不串用：
 * 1) 浏览器：一次性登录票据 / 长期密钥 → HttpOnly 会话 Cookie + 写操作 CSRF；
 * 2) 机器客户端：`Authorization: Bearer <bot_key>` + `X-Bot-Name` 白名单，只走 /api/bot/*；
 * 3) 只读角色：能看不能写（写请求在 requireBrowserAuth 就拦掉）。
 *
 * 密钥只存 sha256，配置里不出现明文；未配置时相关登录直接拒绝，不会静默放行。
 */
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
    out[part.slice(0, idx).trim()] = part.slice(idx + 1).trim();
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

  get keys() {
    return this.cfg?.keys || {};
  }

  _checkLoginRateLimit(ip, traceId) {
    const now = nowMs();
    if (now < this._globalLockUntil) {
      this.audit.record({ traceId, action: 'auth_login', result: 'denied', code: 'RATE_LIMITED', detail: { reason: 'global_lock' } });
      throw new WbError('RATE_LIMITED', 429, '登录连续失败已临时锁定，请稍后再试');
    }
    const list = (this._ipAttempts.get(ip) || []).filter((ts) => now - ts < WINDOW_MS);
    this._ipAttempts.set(ip, list);
    if (list.length >= MAX_ATTEMPTS_PER_IP) {
      this.audit.record({ traceId, action: 'auth_login', result: 'denied', code: 'RATE_LIMITED', detail: { reason: 'ip_window' } });
      throw new WbError('RATE_LIMITED', 429, '该地址登录尝试过多，请稍后再试');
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
      this.audit.record({ traceId, action: 'auth_global_lock', result: 'denied', code: 'RATE_LIMITED', detail: { lock_minutes: 15 } });
      return;
    }
    this.audit.record({ traceId, action: 'auth_login', result: 'denied', code: 'UNAUTHORIZED', detail: { reason } });
  }

  _createSession(role, { secure = false } = {}) {
    const sid = randomToken(32);
    const sidSha = sha256Hex(sid);
    const csrf = randomToken(32);
    const now = nowMs();
    const ttlMs = (this.cfg?.session_ttl_sec || 604800) * 1000;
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
    if (!this.keys.admin_sha256 && !this.keys.readonly_sha256) {
      throw new WbError('AUTH_NOT_CONFIGURED', 503, '尚未配置登录密钥，请先在工作台配置里生成');
    }
    this._checkLoginRateLimit(ip, traceId);
    if (typeof rawKey !== 'string' || rawKey.length < 8) {
      this._recordLoginFail(ip, traceId, 'empty_key');
      throw new WbError('UNAUTHORIZED', 401, '登录密钥不正确');
    }
    const candidateSha = sha256Hex(rawKey);
    let role = null;
    if (this.keys.admin_sha256 && timingSafeEqualHex(candidateSha, this.keys.admin_sha256)) role = 'admin';
    else if (this.keys.readonly_sha256 && timingSafeEqualHex(candidateSha, this.keys.readonly_sha256)) role = 'readonly';
    if (!role) {
      this._recordLoginFail(ip, traceId, 'bad_key');
      throw new WbError('UNAUTHORIZED', 401, '登录密钥不正确');
    }
    this._consecutiveFails = 0;
    const sess = this._createSession(role, { secure });
    this.audit.record({ traceId, actorRole: role, actorLabel: sess.sidSha.slice(0, 8), action: 'auth_login', result: 'ok' });
    return sess;
  }

  issueLoginTicket(role, ttlMs = 300000) {
    if (role !== 'admin' && role !== 'readonly') {
      throw new WbError('INVALID_REQUEST', 400, '角色只能是 admin 或 readonly');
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

  /** 一次性票据：URL 里只认 lt_ 前缀，长期密钥不允许出现在 query。 */
  redeemLoginTicket(rawTicket, ip, traceId, { secure = false } = {}) {
    this._checkLoginRateLimit(ip, traceId);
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
    this.audit.record({ traceId, actorRole: sess.role, actorLabel: sess.sidSha.slice(0, 8), action: 'auth_ticket_login', result: 'ok' });
    return sess;
  }

  authenticateSession(req) {
    if (req.headers.authorization) {
      throw new WbError('UNAUTHORIZED', 401, '浏览器接口不接受 Bearer 令牌');
    }
    const sid = parseCookies(req.headers.cookie).wb_sid;
    if (!sid) throw new WbError('UNAUTHORIZED', 401, '请先登录');
    const sidSha = sha256Hex(sid);
    const now = nowMs();
    const row = this.db
      .prepare('SELECT sid_sha256, role, csrf_token, expires_at FROM sessions WHERE sid_sha256 = ?')
      .get(sidSha);
    if (!row || Number(row.expires_at) <= now) {
      throw new WbError('UNAUTHORIZED', 401, '登录已失效，请重新登录');
    }
    this.db.prepare('UPDATE sessions SET last_seen_at = ? WHERE sid_sha256 = ?').run(now, sidSha);
    return { role: String(row.role), sidSha, actorLabel: sidSha.slice(0, 8), csrfToken: String(row.csrf_token) };
  }

  requireBrowserAuth(req, { requireAdmin = false } = {}) {
    const session = this.authenticateSession(req);
    const method = (req.method || 'GET').toUpperCase();
    const isWrite = method !== 'GET' && method !== 'HEAD';
    if (session.role === 'readonly' && (requireAdmin || isWrite)) {
      throw new WbError('READONLY', 403, '只读账号不能执行写操作');
    }
    if (requireAdmin && session.role !== 'admin') {
      throw new WbError('FORBIDDEN', 403, '该操作需要管理员角色');
    }
    if (isWrite) {
      const csrfHeader = String(req.headers['x-csrf-token'] || '');
      if (!csrfHeader || !timingSafeEqualHex(csrfHeader, session.csrfToken)) {
        throw new WbError('CSRF_INVALID', 403, 'CSRF 校验失败，请刷新页面重试');
      }
    }
    return session;
  }

  requireBotAuth(req) {
    const cfgBotSha = this.keys.bot_sha256;
    const botNames = Array.isArray(this.cfg?.bot_names) ? this.cfg.bot_names : [];
    if (!cfgBotSha) {
      throw new WbError('BOT_AUTH_DISABLED', 503, '未配置机器客户端令牌');
    }
    if (req.headers.cookie && parseCookies(req.headers.cookie).wb_sid) {
      throw new WbError('UNAUTHORIZED', 401, '机器客户端接口不接受浏览器 Cookie');
    }
    const auth = String(req.headers.authorization || '');
    if (!auth.startsWith('Bearer ')) {
      throw new WbError('UNAUTHORIZED', 401, '缺少 Bearer 令牌');
    }
    const token = auth.slice(7).trim();
    if (!timingSafeEqualHex(sha256Hex(token), cfgBotSha)) {
      throw new WbError('UNAUTHORIZED', 401, '机器客户端令牌不正确');
    }
    const botName = String(req.headers['x-bot-name'] || '').trim();
    if (!botName || !botNames.includes(botName)) {
      throw new WbError('BOT_FORBIDDEN', 403, `未登记的调用方名称：${botName}`);
    }
    return { role: 'bot', actorLabel: botName, botName };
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
