function readConnectorConfig(cfg) {
  return (
    cfg?.publishDetect?.connectors?.douyin ||
    cfg?.publish_detect?.connectors?.douyin ||
    {}
  );
}

export const douyinConnector = {
  id: 'douyin',
  variants: ['douyin'],
  channelType: 'deep',
  supportsLight: false,
  supportsDeep: true,
  allowedHosts: [],

  normalizeUrl(raw) {
    const s = String(raw || '').trim();
    return s || null;
  },

  /** 从知识库 external_id（dy_<awemeId>）拼回视频链接；拼不出返回 null。 */
  sourceUrlFromExternalId(externalId) {
    const id = String(externalId || '').trim().replace(/^dy_/i, '');
    return /^\d{10,}$/.test(id) ? `https://www.douyin.com/video/${id}` : null;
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
    url: 'https://creator.douyin.com/creator-micro/content/manage',
    hints: ['/aweme/list', '/work_list', '/media/aweme/list'],
    parseBranchSource: `
      if (plat === 'douyin' && j) {
        const arr = j.aweme_list || j.item_info_list || j?.data?.item_info_list || j?.data?.aweme_list || [];
        for (const it of arr) {
          const id = String(it?.aweme_id || it?.item_id || '').trim();
          const title = String(it?.desc || it?.title || it?.item_title || '').trim();
          const ts = parseTimeMs(it?.create_time || it?.publish_time);
          if (id && ts) {
            found.push({ platform: 'douyin', title, url: 'https://www.douyin.com/video/' + id, platform_ref: id, published_at: ts });
          }
        }
      }
    `,
  },
};

export default douyinConnector;
