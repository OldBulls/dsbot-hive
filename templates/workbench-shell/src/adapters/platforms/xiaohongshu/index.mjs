function readConnectorConfig(cfg) {
  return (
    cfg?.publishDetect?.connectors?.xiaohongshu ||
    cfg?.publish_detect?.connectors?.xiaohongshu ||
    {}
  );
}

export const xiaohongshuConnector = {
  id: 'xiaohongshu',
  variants: ['xhs_note', 'xhs_video'],
  channelType: 'deep',
  supportsLight: false,
  supportsDeep: true,
  allowedHosts: [],

  normalizeUrl(raw) {
    const s = String(raw || '').trim();
    return s || null;
  },

  /** 从知识库 external_id（xhs_<noteId>）拼回原帖链接；拼不出返回 null。 */
  sourceUrlFromExternalId(externalId) {
    const id = String(externalId || '').trim().replace(/^xhs_/i, '');
    return /^[0-9a-f]{24}$/i.test(id) ? `https://www.xiaohongshu.com/explore/${id}` : null;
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
    url: 'https://creator.xiaohongshu.com/new/note-manager',
    hints: ['/note/user/posted', '/creator/note/'],
    parseBranchSource: `
      if (plat === 'xiaohongshu' && j) {
        const arr = j?.data?.notes || j?.notes || [];
        for (const it of arr) {
          const id = String(it?.id || it?.note_id || '').trim();
          const title = String(it?.display_title || it?.title || '').trim();
          const ts = parseTimeMs(it?.time || it?.create_time || it?.publish_time);
          const noteType = String(it?.type || '').toLowerCase();
          const subPlat = noteType === 'video' ? 'xhs_video' : noteType === 'normal' ? 'xhs_note' : 'xiaohongshu';
          if (id && ts) {
            found.push({ platform: subPlat, title, url: 'https://www.xiaohongshu.com/explore/' + id, platform_ref: id, published_at: ts });
          }
        }
      }
    `,
  },
};

export default xiaohongshuConnector;
