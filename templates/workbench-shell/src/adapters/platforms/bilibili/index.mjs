import { nowMs } from '../../../lib/time.mjs';

export const BILI_MID_KV_KEY = 'publish_detect_bili_mid';

const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function readKv(db, key) {
  try {
    const row = db.prepare('SELECT value_json FROM workbench_kv WHERE key = ?').get(key);
    return row && row.value_json ? JSON.parse(String(row.value_json)) : null;
  } catch {
    return null;
  }
}

function writeKv(db, key, value) {
  const ts = nowMs();
  db.prepare(
    `INSERT INTO workbench_kv(key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).run(key, JSON.stringify(value), ts);
}

function readConnectorConfig(cfg) {
  return (
    cfg?.publishDetect?.connectors?.bilibili ||
    cfg?.publish_detect?.connectors?.bilibili ||
    {}
  );
}

function readConfiguredMid(cfg) {
  const conn = readConnectorConfig(cfg);
  const raw = String(conn.mid || cfg?.publish_detect?.bilibili_mid || '').trim();
  return /^\d{1,20}$/.test(raw) ? raw : '';
}

function findHistoricalBvid(db) {
  if (!db) return null;
  try {
    const rows = db
      .prepare(
        "SELECT platform_ref, url FROM works WHERE platform = 'bilibili' AND (platform_ref IS NOT NULL OR url IS NOT NULL) ORDER BY updated_at DESC LIMIT 5"
      )
      .all();
    for (const r of rows) {
      const m1 = /BV[0-9A-Za-z]{10}/.exec(String(r.platform_ref || ''));
      const m2 = /BV[0-9A-Za-z]{10}/.exec(String(r.url || ''));
      const bvid = m1?.[0] || m2?.[0] || null;
      if (bvid) return bvid;
    }
  } catch {
    // ignore
  }
  return null;
}

export async function resolveBilibiliMid(db, cfg, { fetchFn } = {}) {
  const configured = readConfiguredMid(cfg);
  if (configured) return configured;

  const cached = db ? readKv(db, BILI_MID_KV_KEY) : null;
  if (cached && /^\d{1,20}$/.test(String(cached.mid || ''))) {
    return String(cached.mid);
  }

  const bvid = findHistoricalBvid(db);
  if (!bvid || typeof fetchFn !== 'function') return null;

  try {
    const res = await fetchFn(`https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`, {
      method: 'GET',
      headers: { 'User-Agent': BROWSER_UA, Referer: 'https://www.bilibili.com/' },
    });
    if (!res.ok) return null;
    const json = await res.json();
    const mid = json?.data?.owner?.mid ? String(json.data.owner.mid) : '';
    if (/^\d{1,20}$/.test(mid)) {
      if (db) {
        writeKv(db, BILI_MID_KV_KEY, {
          mid,
          owner_name: String(json?.data?.owner?.name || '').slice(0, 64),
          resolved_from_bvid: bvid,
          resolved_at: nowMs(),
        });
      }
      return mid;
    }
  } catch {
    // 静默降级
  }
  return null;
}

export async function detectBilibiliHttp(db, cfg, { fetchFn } = {}) {
  const startedAt = Date.now();
  const mid = await resolveBilibiliMid(db, cfg, { fetchFn });
  if (!mid) {
    return {
      ok: true,
      status: 'no_mid',
      skipped: 'no_mid',
      items: [],
      duration_ms: Date.now() - startedAt,
    };
  }

  try {
    const cardRes = await fetchFn(`https://api.bilibili.com/x/web-interface/card?mid=${encodeURIComponent(mid)}`, {
      method: 'GET',
      headers: { 'User-Agent': BROWSER_UA, Referer: 'https://www.bilibili.com/' },
    });
    let archiveCount = null;
    if (cardRes.ok) {
      const cardJson = await cardRes.json();
      if (cardJson?.code === 0 && typeof cardJson?.data?.archive_count === 'number') {
        archiveCount = cardJson.data.archive_count;
      }
    }

    const listUrl =
      `https://api.bilibili.com/x/v2/medialist/resource/list?type=1&biz_id=${encodeURIComponent(mid)}` +
      '&ps=10&direction=false&desc=true&with_current=true';
    const listRes = await fetchFn(listUrl, {
      method: 'GET',
      headers: { 'User-Agent': BROWSER_UA, Referer: `https://space.bilibili.com/${mid}/video` },
    });
    if (!listRes.ok) {
      return {
        ok: false,
        status: 'degraded',
        degraded: true,
        error: `bilibili_http_${listRes.status}`,
        mid,
        archive_count: archiveCount,
        items: [],
        duration_ms: Date.now() - startedAt,
      };
    }
    const listJson = await listRes.json();
    if (listJson?.code !== 0) {
      return {
        ok: false,
        status: 'degraded',
        degraded: true,
        error: `bilibili_code_${listJson?.code}`,
        mid,
        archive_count: archiveCount,
        items: [],
        duration_ms: Date.now() - startedAt,
      };
    }
    const rawList = Array.isArray(listJson?.data?.media_list) ? listJson.data.media_list : [];
    const items = rawList
      .map((it) => {
        const bvid = String(it?.bv_id || it?.bvid || '').trim();
        const pubSec = Number(it?.pubtime || it?.ctime || 0);
        if (!bvid || !Number.isFinite(pubSec) || pubSec <= 0) return null;
        return {
          platform: 'bilibili',
          title: String(it?.title || '').trim(),
          url: `https://www.bilibili.com/video/${bvid}/`,
          platform_ref: bvid,
          published_at: Math.trunc(pubSec * 1000),
        };
      })
      .filter(Boolean);

    return {
      ok: true,
      status: items.length > 0 ? 'ok' : 'ok_no_items',
      mid,
      archive_count: archiveCount,
      items,
      duration_ms: Date.now() - startedAt,
    };
  } catch (err) {
    return {
      ok: false,
      status: 'degraded',
      degraded: true,
      error: String(err?.message || err).slice(0, 160),
      mid,
      items: [],
      duration_ms: Date.now() - startedAt,
    };
  }
}

export const bilibiliConnector = {
  id: 'bilibili',
  variants: ['bilibili'],
  channelType: 'light',
  supportsLight: true,
  supportsDeep: false,
  allowedHosts: ['api.bilibili.com'],

  normalizeUrl(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    if (s.startsWith('http://www.bilibili.com/')) {
      return `https://${s.slice('http://'.length)}`;
    }
    return s;
  },

  normalizeTitle(raw) {
    return String(raw || '');
  },

  splitTitles(raw) {
    const text = String(raw || '').trim();
    return text ? [text] : [];
  },

  strongIdMatch() {
    return false;
  },

  isConfigured(db, cfg) {
    if (readConfiguredMid(cfg)) return { enabled: true, status: 'ok' };
    const cached = db ? readKv(db, BILI_MID_KV_KEY) : null;
    if (cached && /^\d{1,20}$/.test(String(cached.mid || ''))) {
      return { enabled: true, status: 'ok' };
    }
    if (findHistoricalBvid(db)) {
      return { enabled: true, status: 'ok' };
    }
    return { enabled: false, status: 'no_mid' };
  },

  fetchLight: detectBilibiliHttp,
};

export default bilibiliConnector;
