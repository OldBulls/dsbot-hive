function readConnectorConfig(cfg) {
  return (
    cfg?.publishDetect?.connectors?.channels ||
    cfg?.publish_detect?.connectors?.channels ||
    {}
  );
}

export const channelsConnector = {
  id: 'channels',
  variants: ['channels'],
  channelType: 'deep',
  supportsLight: false,
  supportsDeep: true,
  allowedHosts: [],

  normalizeUrl(raw) {
    const s = String(raw || '').trim();
    return s || null;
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

  deepAllowed(cfg) {
    const conn = readConnectorConfig(cfg);
    return conn.deepEnabled === true;
  },

  isConfigured(_db, cfg, { deepGlobalOn = false, egoOk = false, egoStatus = 'not_installed', platform = process.platform } = {}) {
    if (platform === 'linux') return { enabled: false, status: 'unsupported_os' };
    if (!deepGlobalOn || !this.deepAllowed(cfg)) return { enabled: false, status: 'disabled' };
    if (!egoOk) {
      return { enabled: false, status: egoStatus === 'not_reachable' ? 'ego_not_reachable' : 'ego_not_installed' };
    }
    return { enabled: true, status: 'ok' };
  },

  deepPlan: {
    url: 'https://channels.weixin.qq.com/platform/post/list',
    hints: ['/post/post_list'],
    parseBranchSource: `
      if (plat === 'channels' && j) {
        const arr = j?.data?.list || j?.list || [];
        for (const it of arr) {
          const id = String(it?.objectId || it?.exportId || '').trim();
          const title = String(it?.desc?.shortTitle || it?.shortTitle || it?.desc?.description || '').trim();
          const ts = parseTimeMs(it?.createTime || it?.create_time);
          if ((id || title) && ts) {
            found.push({ platform: 'channels', title, short_title: String(it?.desc?.shortTitle || '').trim() || null, url: null, platform_ref: id || null, published_at: ts });
          }
        }
      }
    `,
  },
};

export default channelsConnector;
