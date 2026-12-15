import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { nowMs } from '../../../lib/time.mjs';

// 仅下列真错误码或 5xx/网络异常才允许在 deep.enabled && 配额允许时降级 ego-lite（§11.3 P0-2）
const FALLBACK_ERRCODES = new Set([40164, 40001, 40014, 42001, 45009]);

function readConnectorConfig(cfg) {
  return (
    cfg?.publishDetect?.connectors?.wechat_mp ||
    cfg?.publish_detect?.connectors?.wechat_mp ||
    {}
  );
}

export function getWechatPublishMode(cfg) {
  const conn = readConnectorConfig(cfg);
  const raw = String(conn.publishMode || 'freepublish').trim().toLowerCase();
  return raw === 'masssend' ? 'masssend' : 'freepublish';
}

export function splitWechatMultiTitles(raw) {
  const text = String(raw || '').trim();
  if (!text) return [];
  const hasMarker = /(?:^|[\s/｜|])(?:头条|次条|三条|四条)\s*[：:]/.test(text);
  if (!hasMarker) return [text];
  const parts = text
    .split(/\s*(?:\/|｜|\|)\s*(?=(?:头条|次条|三条|四条)\s*[：:])/)
    .map((p) => p.replace(/^(?:头条|次条|三条|四条)\s*[：:]\s*/, '').trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [text];
}

function readSingleSecretFile(filePath, platform) {
  if (!filePath || !fs.existsSync(filePath)) return { missing: true };
  try {
    const lst = fs.lstatSync(filePath);
    if (!lst.isFile() || lst.isSymbolicLink()) return { error: 'wechat_secret_read_failed' };
    if (platform !== 'win32' && (lst.mode & 0o077) !== 0) {
      return { error: 'wechat_secret_perms_invalid' };
    }
    const val = fs.readFileSync(filePath, 'utf8').trim();
    return val ? { value: val } : { missing: true };
  } catch {
    return { error: 'wechat_secret_read_failed' };
  }
}

export function readWechatMpCredentials(cfg, { platform = process.platform, secretsDir = null } = {}) {
  const conn = readConnectorConfig(cfg);
  const secretNames =
    Array.isArray(conn.secretNames) && conn.secretNames.length >= 2
      ? conn.secretNames
      : ['WECHAT_MP_APPID', 'WECHAT_MP_APPSECRET'];

  const readEnvSecret = (name) =>
    String(process.env[`DSH_SECRET_${name}`] || process.env[name] || '').trim();

  const envAppId = readEnvSecret(secretNames[0]);
  const envSecret = readEnvSecret(secretNames[1]);
  if (envAppId && envSecret) {
    return { appid: envAppId, secret: envSecret, source: 'env' };
  }

  // 全 CLI 通用密钥文件目录（仅在显式启用公众号检测或显式指定 secretsDir 时读取，避免零配置默认启动误启通道）
  const explicitSecretsDir = String(
    secretsDir || conn.secretsDir || cfg?.publish_detect?.secrets_dir || ''
  ).trim();
  const shouldReadUniversalSecrets = Boolean(conn.enabled || explicitSecretsDir);
  const resolvedSecretsDir =
    explicitSecretsDir ||
    String(process.env.DSBOT_HIVE_SECRETS_DIR || '').trim() ||
    path.join(os.homedir(), '.dsbot-hive', 'secrets');
  if (shouldReadUniversalSecrets && resolvedSecretsDir && fs.existsSync(resolvedSecretsDir)) {
    const fId = readSingleSecretFile(path.join(resolvedSecretsDir, secretNames[0]), platform);
    const fSec = readSingleSecretFile(path.join(resolvedSecretsDir, secretNames[1]), platform);
    if (fId.error) return { error: fId.error };
    if (fSec.error) return { error: fSec.error };
    if (fId.value && fSec.value) {
      return { appid: fId.value, secret: fSec.value, source: 'secret_file' };
    }
  }

  const secretPath =
    String(cfg?.publish_detect?.wechat_secret_file || conn.secretFile || '').trim() ||
    (cfg?.home_dir ? path.join(cfg.home_dir, 'secrets', 'wechat_mp.json') : '');
  if (!secretPath || !fs.existsSync(secretPath)) {
    return null;
  }
  try {
    const st = fs.statSync(secretPath);
    if (platform !== 'win32' && (st.mode & 0o777) !== 0o600) {
      return { error: 'wechat_secret_perms_invalid' };
    }
    const parsed = JSON.parse(fs.readFileSync(secretPath, 'utf8'));
    const appid = String(parsed?.appid || '').trim();
    const secret = String(parsed?.secret || parsed?.appsecret || '').trim();
    if (!appid || !secret) return null;
    return { appid, secret, source: 'file' };
  } catch {
    return { error: 'wechat_secret_read_failed' };
  }
}

function normalizeWechatUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (s.startsWith('http://mp.weixin.qq.com/')) {
    return `https://${s.slice('http://'.length)}`;
  }
  return s;
}

function readPrevDraftTotal(db) {
  if (!db) return null;
  try {
    const row = db.prepare("SELECT json FROM snapshots WHERE kind = 'wechat_mp_status'").get();
    if (!row?.json) return null;
    const snap = JSON.parse(String(row.json));
    return Number.isFinite(Number(snap?.draft_total)) ? Number(snap.draft_total) : null;
  } catch {
    return null;
  }
}

export async function detectWechatMpHttp(db, cfg, { fetchFn, tokenCache = null, now = nowMs() } = {}) {
  const startedAt = Date.now();
  const publishMode = getWechatPublishMode(cfg);
  if (publishMode === 'masssend') {
    return {
      ok: true,
      status: 'publish_flow_unsupported',
      skipped: 'publish_flow_unsupported',
      fallbackEligible: false,
      items: [],
      duration_ms: Date.now() - startedAt,
    };
  }

  const creds = readWechatMpCredentials(cfg);
  if (!creds) {
    return {
      ok: true,
      status: 'no_credentials',
      skipped: 'no_credentials',
      fallbackEligible: false,
      items: [],
      duration_ms: Date.now() - startedAt,
    };
  }
  if (creds.error) {
    return {
      ok: false,
      status: 'degraded',
      degraded: true,
      error: creds.error,
      fallbackEligible: false,
      items: [],
      duration_ms: Date.now() - startedAt,
    };
  }

  try {
    let accessToken = '';
    if (tokenCache && tokenCache.token && Number(tokenCache.expiresAt || 0) > now + 300_000) {
      accessToken = tokenCache.token;
    } else {
      const tokRes = await fetchFn('https://api.weixin.qq.com/cgi-bin/stable_token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({
          grant_type: 'client_credential',
          appid: creds.appid,
          secret: creds.secret,
          force_refresh: false,
        }),
      });
      const tokJson = await tokRes.json().catch(() => ({}));
      if (!tokJson?.access_token) {
        const errCode = Number(tokJson?.errcode || 0);
        const isHttp5xx = Number(tokRes?.status || 0) >= 500;
        const fallbackEligible = FALLBACK_ERRCODES.has(errCode) || isHttp5xx;
        return {
          ok: false,
          status: 'degraded',
          degraded: true,
          error: `wechat_token_err_${tokJson?.errcode || tokRes.status}`,
          errcode: errCode || tokRes.status,
          fallbackEligible,
          items: [],
          duration_ms: Date.now() - startedAt,
        };
      }
      accessToken = String(tokJson.access_token);
      if (tokenCache) {
        tokenCache.token = accessToken;
        tokenCache.expiresAt = now + Number(tokJson.expires_in || 7200) * 1000;
      }
    }

    const qToken = encodeURIComponent(accessToken);
    const [pubRes, draftRes] = await Promise.all([
      fetchFn(`https://api.weixin.qq.com/cgi-bin/freepublish/batchget?access_token=${qToken}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ offset: 0, count: 10, no_content: 1 }),
      }),
      fetchFn(`https://api.weixin.qq.com/cgi-bin/draft/batchget?access_token=${qToken}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ offset: 0, count: 10, no_content: 1 }),
      }),
    ]);

    if (Number(pubRes?.status || 200) >= 500) {
      return {
        ok: false,
        status: 'degraded',
        degraded: true,
        error: `wechat_pub_http_${pubRes.status}`,
        errcode: pubRes.status,
        fallbackEligible: true,
        items: [],
        duration_ms: Date.now() - startedAt,
      };
    }

    const pubJson = await pubRes.json();
    const draftJson = await draftRes.json().catch(() => ({}));
    if (pubJson?.errcode && Number(pubJson.errcode) !== 0) {
      const errCode = Number(pubJson.errcode);
      if (tokenCache && [40001, 40014, 42001].includes(errCode)) {
        tokenCache.token = '';
        tokenCache.expiresAt = 0;
      }
      return {
        ok: false,
        status: 'degraded',
        degraded: true,
        error: `wechat_pub_err_${pubJson.errcode}`,
        errcode: errCode,
        fallbackEligible: FALLBACK_ERRCODES.has(errCode),
        items: [],
        duration_ms: Date.now() - startedAt,
      };
    }

    const rawItems = Array.isArray(pubJson?.item) ? pubJson.item : [];
    const items = [];
    for (const it of rawItems) {
      const news = Array.isArray(it?.content?.news_item) ? it.content.news_item : [];
      if (news.length === 0) continue;
      const updateSec = Number(it?.update_time || 0);
      if (!Number.isFinite(updateSec) || updateSec <= 0) continue;
      const titles = news.map((a) => String(a?.title || '').trim()).filter(Boolean);
      const urls = news.map((a) => normalizeWechatUrl(a?.url)).filter(Boolean);
      items.push({
        platform: 'wechat_mp',
        title: titles[0] || '',
        sub_titles: titles,
        url: urls[0] || null,
        sub_urls: urls,
        platform_ref: String(it?.article_id || '').trim() || null,
        published_at: Math.trunc(updateSec * 1000),
      });
    }

    const prevDraftTotal = readPrevDraftTotal(db);
    const curDraftTotal = Number(draftJson?.total_count ?? 0);

    try {
      const snap = {
        draft_total: curDraftTotal,
        published_total: Number(pubJson?.total_count ?? items.length),
        checked_at: now,
      };
      db.prepare(
        `INSERT INTO snapshots(kind, json, updated_by, updated_at)
         VALUES ('wechat_mp_status', ?, 'publish-detect', ?)
         ON CONFLICT(kind) DO UPDATE SET json=excluded.json, updated_by=excluded.updated_by, updated_at=excluded.updated_at`
      ).run(JSON.stringify(snap), now);
    } catch {
      // ignore snapshot failure
    }

    // §11.3 P0-2：errcode === 0 且空列表属于正常无新发表稿（ok_no_items），严禁降级到 ego-lite
    if (items.length === 0) {
      const hintZh =
        prevDraftTotal !== null && curDraftTotal < prevDraftTotal
          ? '你是否使用了群发？可在运维页切为群发模式'
          : undefined;
      return {
        ok: true,
        status: 'ok_no_items',
        fallbackEligible: false,
        draft_total: curDraftTotal,
        published_total: Number(pubJson?.total_count ?? 0),
        ...(hintZh ? { hint_zh: hintZh } : {}),
        items: [],
        duration_ms: Date.now() - startedAt,
      };
    }

    return {
      ok: true,
      status: 'ok',
      fallbackEligible: false,
      draft_total: curDraftTotal,
      published_total: Number(pubJson?.total_count ?? items.length),
      items,
      duration_ms: Date.now() - startedAt,
    };
  } catch (err) {
    // 网络超时或连接异常属于白名单错误，允许受配额闸门约束降级
    return {
      ok: false,
      status: 'degraded',
      degraded: true,
      error: String(err?.message || err).slice(0, 160),
      fallbackEligible: true,
      items: [],
      duration_ms: Date.now() - startedAt,
    };
  }
}

export const WECHAT_DEEP_HELPER_SOURCE = `
function unescapeHtmlEntities(raw) {
  return String(raw || '')
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#39;/g, "'");
}

function normalizeMpUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (s.startsWith('http://mp.weixin.qq.com/')) return 'https://' + s.slice('http://'.length);
  return s;
}

function parseWechatPublishList(publishPage) {
  const list = Array.isArray(publishPage?.publish_list) ? publishPage.publish_list : null;
  if (!list) return null;
  const items = [];
  for (const entry of list) {
    let info = null;
    if (typeof entry?.publish_info === 'string') {
      try {
        info = JSON.parse(entry.publish_info);
      } catch {
        try {
          info = JSON.parse(unescapeHtmlEntities(entry.publish_info));
        } catch {
          info = null;
        }
      }
    } else if (entry?.publish_info && typeof entry.publish_info === 'object') {
      info = entry.publish_info;
    }
    if (!info) continue;
    const appmsgs = Array.isArray(info.appmsgex) ? info.appmsgex : [];
    if (appmsgs.length === 0) continue;
    const titles = appmsgs.map((a) => String(a?.title || '').trim()).filter(Boolean);
    const urls = appmsgs.map((a) => normalizeMpUrl(a?.link)).filter(Boolean);
    const first = appmsgs[0] || {};
    const ts = parseTimeMs(info?.sent_info?.time || first?.update_time || first?.create_time);
    if (titles.length === 0 || !ts) continue;
    items.push({
      platform: 'wechat_mp',
      title: titles[0],
      sub_titles: titles,
      url: urls[0] || null,
      sub_urls: urls,
      platform_ref: String(first?.appmsgid || info?.msgid || '').trim() || null,
      published_at: ts,
    });
  }
  return { total_count: Number(publishPage?.total_count ?? items.length), items };
}
`;

export const WECHAT_DEEP_INSPECT_SOURCE = `
  async function inspectWechatMp() {
    await page.goto('https://mp.weixin.qq.com/', { waitUntil: 'domcontentloaded', timeout: 20000 });
    let token = '';
    let curUrl = '';
    const waitEnd = Date.now() + 5000;
    while (Date.now() < waitEnd) {
      curUrl = await page.url();
      const tm = /[?&]token=(\\d+)/.exec(curUrl);
      if (tm) {
        token = tm[1];
        break;
      }
      await page.waitForTimeout(300);
    }
    const homeBody = await page.evaluate(() => (document.body ? String(document.body.innerText || '').slice(0, 1200) : ''));
    if (CAPTCHA_RE.test(curUrl) || CAPTCHA_RE.test(homeBody)) {
      return { status: 'risk_blocked', reason: 'captcha_detected', items: [] };
    }
    if (!token) {
      if (LOGIN_RE.test(curUrl) || /扫码登录|账号登录|请重新登录|微信扫一扫|使用账号登录|立即注册/.test(homeBody)) {
        return { status: 'login_lost', items: [] };
      }
      return { status: 'selector_stale', reason: 'mp_home_token_missing', items: [] };
    }

    const apiRes = await page.evaluate(async (tok) => {
      try {
        const u =
          '/cgi-bin/appmsgpublish?sub=list&search_field=null&begin=0&count=10&query=&type=101_1&free_publish_type=1&sub_action=list_ex&token=' +
          encodeURIComponent(tok) +
          '&lang=zh_CN&f=json&ajax=1';
        const r = await globalThis['fetch'](u, { credentials: 'include' });
        const text = await r.text();
        let json = null;
        try { json = JSON.parse(text); } catch {}
        return { http_status: r.status, json };
      } catch (e) {
        return { http_status: 0, error: String(e?.message || e) };
      }
    }, token);

    if (apiRes && [412, 461, 471].includes(apiRes.http_status)) {
      return { status: 'risk_blocked', http_status: apiRes.http_status, items: [] };
    }
    const retCode = Number(apiRes?.json?.base_resp?.ret ?? -1);
    if (retCode === 200003 || retCode === 200040) {
      return { status: 'login_lost', items: [] };
    }
    if (retCode === 200013) {
      return { status: 'risk_blocked', reason: 'wechat_freq_limit', items: [] };
    }
    if (apiRes?.http_status === 200 && retCode === 0 && apiRes?.json?.publish_page !== undefined) {
      let pubPage = apiRes.json.publish_page;
      if (typeof pubPage === 'string') {
        try { pubPage = JSON.parse(pubPage); } catch { pubPage = null; }
      }
      const parsed = parseWechatPublishList(pubPage);
      if (parsed && (parsed.total_count === 0 || parsed.items.length > 0)) {
        return { status: 'ok', count: parsed.items.length, total_count: parsed.total_count, items: parsed.items };
      }
    }

    const listUrl =
      'https://mp.weixin.qq.com/cgi-bin/appmsgpublish?sub=list&begin=0&count=10&token=' +
      encodeURIComponent(token) +
      '&lang=zh_CN';
    await page.goto(listUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForTimeout(2500);
    const afterUrl = await page.url();
    const listProbe = await page.evaluate(() => {
      const bodyText = document.body ? String(document.body.innerText || '').slice(0, 1500) : '';
      let scriptRaw = null;
      const scripts = [...document.querySelectorAll('script')];
      for (const sc of scripts) {
        const txt = sc.textContent || '';
        const mNoEnc = /publish_page_noencode\\s*=\\s*(\\{[\\s\\S]*?\\});/.exec(txt);
        if (mNoEnc) { scriptRaw = mNoEnc[1]; break; }
        const mEnc = /publish_page\\s*=\\s*(\\{[\\s\\S]*?\\});/.exec(txt);
        if (mEnc) { scriptRaw = mEnc[1]; break; }
      }
      const domLinks = [...document.querySelectorAll('a[href*="mp.weixin.qq.com/s"]')]
        .map((a) => ({ title: String(a.innerText || a.textContent || '').trim(), url: String(a.href || '').trim() }))
        .filter((x) => x.title && x.url)
        .slice(0, 10);
      return { bodyText, scriptRaw, domLinks };
    });

    if (CAPTCHA_RE.test(afterUrl) || CAPTCHA_RE.test(listProbe.bodyText)) {
      return { status: 'risk_blocked', reason: 'captcha_detected', items: [] };
    }
    if (LOGIN_RE.test(afterUrl) || /请重新登录|扫码登录|账号登录/.test(listProbe.bodyText)) {
      return { status: 'login_lost', items: [] };
    }
    if (listProbe.scriptRaw) {
      let pubPage = null;
      try { pubPage = JSON.parse(listProbe.scriptRaw); } catch {}
      const parsed = parseWechatPublishList(pubPage);
      if (parsed && (parsed.total_count === 0 || parsed.items.length > 0)) {
        return { status: 'ok', count: parsed.items.length, total_count: parsed.total_count, items: parsed.items };
      }
    }
    return {
      status: 'selector_stale',
      reason: 'wechat_publish_list_schema_changed',
      items: [],
    };
  }
`;

export const wechatMpConnector = {
  id: 'wechat_mp',
  variants: ['wechat_mp'],
  channelType: 'light_with_deep_fallback',
  supportsLight: true,
  supportsDeep: true,
  allowedHosts: ['api.weixin.qq.com'],

  normalizeUrl: normalizeWechatUrl,

  normalizeTitle(raw) {
    return String(raw || '');
  },

  splitTitles: splitWechatMultiTitles,

  strongIdMatch() {
    return false;
  },

  deepAllowed(cfg) {
    const conn = readConnectorConfig(cfg);
    if (getWechatPublishMode(cfg) === 'masssend') return false;
    return conn.deepEnabled !== false;
  },

  isConfigured(db, cfg, { deepGlobalOn = false, egoOk = false, platform = process.platform } = {}) {
    if (getWechatPublishMode(cfg) === 'masssend') {
      return { enabled: false, status: 'publish_flow_unsupported' };
    }
    const creds = readWechatMpCredentials(cfg);
    if (creds && !creds.error) {
      return { enabled: true, status: 'ok' };
    }
    const conn = readConnectorConfig(cfg);
    if (deepGlobalOn && conn.deepEnabled === true && egoOk && platform !== 'linux') {
      return { enabled: true, status: 'ok' };
    }
    return { enabled: false, status: creds?.error ? 'degraded' : 'no_credentials' };
  },

  fetchLight: detectWechatMpHttp,

  deepCustom: {
    helperSource: WECHAT_DEEP_HELPER_SOURCE,
    inspectFnName: 'inspectWechatMp',
    inspectSource: WECHAT_DEEP_INSPECT_SOURCE,
  },
};

export default wechatMpConnector;
