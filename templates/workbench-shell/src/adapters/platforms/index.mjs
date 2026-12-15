import { bilibiliConnector, detectBilibiliHttp, resolveBilibiliMid } from './bilibili/index.mjs';
import {
  wechatMpConnector,
  detectWechatMpHttp,
  getWechatPublishMode,
  readWechatMpCredentials,
  splitWechatMultiTitles,
} from './wechat_mp/index.mjs';
import { zhihuConnector } from './zhihu/index.mjs';
import { douyinConnector } from './douyin/index.mjs';
import { xiaohongshuConnector } from './xiaohongshu/index.mjs';
import { channelsConnector } from './channels/index.mjs';

export {
  bilibiliConnector,
  wechatMpConnector,
  zhihuConnector,
  douyinConnector,
  xiaohongshuConnector,
  channelsConnector,
  resolveBilibiliMid,
  detectBilibiliHttp,
  readWechatMpCredentials,
  detectWechatMpHttp,
  getWechatPublishMode,
  splitWechatMultiTitles,
};

const ALL_CONNECTORS = Object.freeze([
  bilibiliConnector,
  wechatMpConnector,
  zhihuConnector,
  douyinConnector,
  xiaohongshuConnector,
  channelsConnector,
]);

const BY_ID = new Map();
const BY_VARIANT = new Map();

for (const conn of ALL_CONNECTORS) {
  BY_ID.set(conn.id, conn);
  for (const v of conn.variants || [conn.id]) {
    BY_VARIANT.set(v, conn);
  }
}

// 深查支持的平台家族顺序（与既有约定一致）
export const DEEP_CONNECTOR_IDS = Object.freeze(
  ['zhihu', 'douyin', 'xiaohongshu', 'channels', 'wechat_mp'].filter((id) => BY_ID.get(id)?.supportsDeep)
);

/** 用平台连接器把知识库 external_id 拼回原文链接（不支持该平台返回 null）。 */
export function sourceUrlFromExternalId(platform, externalId) {
  const conn = getConnector(platform);
  if (!conn || typeof conn.sourceUrlFromExternalId !== 'function') return null;
  return conn.sourceUrlFromExternalId(externalId) || null;
}

export function getAllConnectors() {
  return ALL_CONNECTORS;
}

export function getConnector(familyOrVariant) {
  const key = String(familyOrVariant || '').trim();
  return BY_ID.get(key) || BY_VARIANT.get(key) || null;
}

export function getLightConnectors() {
  return ALL_CONNECTORS.filter((c) => c.supportsLight);
}

export function getDeepConnectors() {
  return ALL_CONNECTORS.filter((c) => c.supportsDeep);
}

export function collectAllowedOutboundHosts() {
  const hosts = new Set();
  for (const conn of ALL_CONNECTORS) {
    for (const h of conn.allowedHosts || []) {
      hosts.add(String(h).toLowerCase());
    }
  }
  return Object.freeze(hosts);
}

export function normalizePlatformUrl(raw) {
  let s = String(raw || '').trim();
  if (!s) return null;
  for (const conn of ALL_CONNECTORS) {
    if (typeof conn.normalizeUrl === 'function') {
      const next = conn.normalizeUrl(s);
      if (next && next !== s) return next;
    }
  }
  return s;
}

export function normalizePlatformTitlePrefix(raw, platform = '') {
  let s = String(raw || '').normalize('NFKC').trim();
  if (!s) return '';
  const conn = getConnector(platform);
  if (conn && typeof conn.normalizeTitle === 'function') {
    s = conn.normalizeTitle(s, platform);
  } else {
    for (const c of ALL_CONNECTORS) {
      if (typeof c.normalizeTitle === 'function') {
        s = c.normalizeTitle(s, platform);
      }
    }
  }
  return s;
}

export function splitPlatformTitles(raw, platform = '') {
  const conn = getConnector(platform);
  if (conn && typeof conn.splitTitles === 'function') {
    return conn.splitTitles(raw);
  }
  const text = String(raw || '').trim();
  return text ? [text] : [];
}

export function matchConnectorStrongId(work, remote) {
  const conn = getConnector(work?.platform);
  if (conn && typeof conn.strongIdMatch === 'function' && conn.strongIdMatch(work, remote)) {
    return true;
  }
  return false;
}

export function notifyConnectorWorkPublished(db, row, now) {
  const conn = getConnector(row?.platform);
  if (conn && typeof conn.onWorkPublished === 'function') {
    conn.onWorkPublished(db, row, now);
  }
}

export function countEnabledConnectors(db, cfg, { deepGlobalOn = false, egoOk = false, egoStatus = 'not_installed', platform = process.platform } = {}) {
  let count = 0;
  const details = {};
  for (const conn of ALL_CONNECTORS) {
    const info = conn.isConfigured(db, cfg, { deepGlobalOn, egoOk, egoStatus, platform });
    details[conn.id] = info;
    if (info.enabled) count += 1;
  }
  return { count, details };
}

/**
 * 组装 ego-browser 短命隔离 taskSpace 深查脚本（§11.3 P1-11）：
 * - 强制独立隔离空间 wb-pubdetect-<ts>
 * - 全程零前台抢占调用
 * - try...finally 保证 task.finish({ keep: [] }) 零残留
 */
export function buildEgoDeepDetectScriptForPlatforms(platforms, spaceName) {
  const targets = Array.isArray(platforms) ? platforms : [];
  const targetsJson = JSON.stringify(targets);
  const spaceJson = JSON.stringify(spaceName);

  const customHelpers = [];
  const customInspects = [];
  const customDispatchCases = [];
  const planMap = {};
  const parseBranches = [];

  for (const conn of ALL_CONNECTORS) {
    if (!conn.supportsDeep) continue;
    if (conn.deepCustom) {
      if (conn.deepCustom.helperSource) customHelpers.push(conn.deepCustom.helperSource);
      if (conn.deepCustom.inspectSource) customInspects.push(conn.deepCustom.inspectSource);
      customDispatchCases.push(`
      if (plat === ${JSON.stringify(conn.id)}) {
        const customRes = await ${conn.deepCustom.inspectFnName}();
        const { items: customItems, ...customMeta } = customRes;
        out.channels[${JSON.stringify(conn.id)}] = customMeta;
        if (Array.isArray(customItems) && customItems.length > 0) {
          out.items.push(...customItems);
        }
        continue;
      }
      `);
    } else if (conn.deepPlan) {
      planMap[conn.id] = { url: conn.deepPlan.url, hints: conn.deepPlan.hints };
      if (conn.deepPlan.parseBranchSource) {
        parseBranches.push(conn.deepPlan.parseBranchSource);
      }
    }
  }

  return `
const TARGETS = ${targetsJson};
const SPACE_NAME = ${spaceJson};
const CAPTCHA_RE = /验证码|安全验证|滑块|拖动|请完成验证|unhuman|captcha|verify/i;
const LOGIN_RE = /\\/login|\\/signin|passport\\.|扫码登录|微信扫码/i;

function parseTimeMs(val) {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
    return val < 1e12 ? Math.trunc(val * 1000) : Math.trunc(val);
  }
  const s = String(val || '').trim();
  if (!s) return null;
  if (/^\\d{10}$/.test(s)) return Number(s) * 1000;
  if (/^\\d{13}$/.test(s)) return Number(s);
  const normalized = s.replace(/年|月/g, '-').replace(/日/g, ' ').replace(/\\s+/g, ' ').trim();
  const iso = normalized.replace(' ', 'T');
  const ts = Date.parse(/(?:Z|[+-]\\d{2}:?\\d{2})$/.test(iso) ? iso : iso + '+08:00');
  return Number.isNaN(ts) ? null : ts;
}
${customHelpers.join('\n')}
const out = { ok: true, items: [], channels: {} };
let task = null;
try {
  task = typeof ego !== 'undefined' && ego && typeof ego.taskSpace === 'function'
    ? await ego.taskSpace(SPACE_NAME)
    : await taskSpace(SPACE_NAME);
  const page = task.page('p1');
  await page.cdp('Network.enable', { maxTotalBufferSize: 30000000, maxResourceBufferSize: 8000000 });
  await page.events();

  const reqMeta = new Map();
  const captured = [];

  async function drain(urlHint) {
    let evs = [];
    try { evs = (await page.events()) || []; } catch { return; }
    for (const e of evs) {
      if (!e || typeof e !== 'object') continue;
      if (e.method === 'Network.responseReceived') {
        const p = e.params || {};
        const r = p.response || {};
        if (p.requestId && r.url) {
          reqMeta.set(p.requestId, { url: String(r.url), status: Number(r.status || 200), mime: String(r.mimeType || '') });
        }
      } else if (e.method === 'Network.loadingFinished') {
        const p = e.params || {};
        const meta = reqMeta.get(p.requestId);
        if (!meta) continue;
        reqMeta.delete(p.requestId);
        const hitHint = urlHint && meta.url.includes(urlHint);
        if (!hitHint && !meta.mime.toLowerCase().includes('json')) continue;
        if (meta.status === 204 || meta.status === 304) continue;
        try {
          const bodyRes = await page.cdp('Network.getResponseBody', { requestId: p.requestId });
          if (!bodyRes || typeof bodyRes.body !== 'string') continue;
          const raw = bodyRes.base64Encoded ? Buffer.from(bodyRes.body, 'base64').toString('utf8') : bodyRes.body;
          captured.push({ url: meta.url, status: meta.status, json: JSON.parse(raw) });
        } catch {}
      }
    }
  }

  async function waitHit(hints, timeoutMs = 10000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      for (const h of hints) await drain(h);
      for (let i = 0; i < captured.length; i += 1) {
        if (hints.some((h) => captured[i].url.includes(h))) {
          return captured.splice(i, 1)[0];
        }
      }
      await page.waitForTimeout(300);
    }
    return null;
  }
${customInspects.join('\n')}
  const PLAN = ${JSON.stringify(planMap)};

  for (let idx = 0; idx < TARGETS.length; idx += 1) {
    const plat = TARGETS[idx];
    if (idx > 0) await page.waitForTimeout(2500);
    reqMeta.clear();
    captured.length = 0;
    try {
${customDispatchCases.join('\n')}
      const spec = PLAN[plat];
      if (!spec) continue;
      await page.events();
      await page.goto(spec.url, { waitUntil: 'domcontentloaded', timeout: 20000 });
      const hit = await waitHit(spec.hints, 9000);
      const curUrl = await page.url();
      const bodyText = await page.evaluate(() => (document.body ? String(document.body.innerText || '').slice(0, 1200) : ''));

      if (hit && [412, 461, 471].includes(hit.status)) {
        out.channels[plat] = { status: 'risk_blocked', http_status: hit.status };
        continue;
      }
      if (CAPTCHA_RE.test(curUrl) || CAPTCHA_RE.test(bodyText)) {
        out.channels[plat] = { status: 'risk_blocked', reason: 'captcha_detected' };
        continue;
      }
      if (LOGIN_RE.test(curUrl) || (!hit && /请先登录|扫码登录|立即登录/.test(bodyText))) {
        out.channels[plat] = { status: 'login_lost' };
        continue;
      }
      if (!hit || !hit.json) {
        out.channels[plat] = { status: 'selector_stale', reason: 'expected_api_not_captured' };
        continue;
      }

      const found = [];
      const j = hit?.json || null;
${parseBranches.join('\n')}
      out.channels[plat] = { status: 'ok', count: found.length };
      out.items.push(...found);
    } catch (err) {
      out.channels[plat] = { status: 'error', error: String(err?.message || err).slice(0, 120) };
    }
  }
} catch (err) {
  out.ok = false;
  out.error = String(err?.message || err).slice(0, 160);
} finally {
  if (task) {
    try { await task.finish({ keep: [] }); } catch {}
  }
}
console.log('WB_EGO_RESULT_JSON:' + JSON.stringify(out));
`;
}
