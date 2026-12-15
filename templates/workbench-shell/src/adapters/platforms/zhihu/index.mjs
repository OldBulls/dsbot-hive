import { resolveQaTableName } from '../../../lib/rules-loader.mjs';

function readConnectorConfig(cfg) {
  return (
    cfg?.publishDetect?.connectors?.zhihu ||
    cfg?.publish_detect?.connectors?.zhihu ||
    {}
  );
}

export const zhihuConnector = {
  id: 'zhihu',
  variants: ['zhihu_article', 'zhihu_answer'],
  channelType: 'deep',
  supportsLight: false,
  supportsDeep: true,
  allowedHosts: [],

  normalizeUrl(raw) {
    const s = String(raw || '').trim();
    if (!s) return null;
    if (s.startsWith('http://www.zhihu.com/') || s.startsWith('http://zhuanlan.zhihu.com/')) {
      return `https://${s.slice('http://'.length)}`;
    }
    return s;
  },

  normalizeTitle(raw, variant = '') {
    let s = String(raw || '');
    if (variant === 'zhihu_answer' || variant === 'zhihu' || /question\/\d+/.test(s)) {
      s = s.replace(/[（(]\s*`?question\/\d+`?\s*[)）]/gi, '');
    }
    return s;
  },

  splitTitles(raw) {
    const text = String(raw || '').trim();
    return text ? [text] : [];
  },

  strongIdMatch(work, remote) {
    const qid = work?.qa_question_id || work?.zhihu_question_id;
    return Boolean(
      work?.platform === 'zhihu_answer' &&
        qid &&
        remote?.question_id &&
        String(remote.question_id) === String(qid)
    );
  },

  onWorkPublished(db, row, now) {
    const qid = row?.qa_question_id || row?.zhihu_question_id;
    if (row?.platform === 'zhihu_answer' && qid) {
      const qaTable = resolveQaTableName(db);
      db.prepare(
        `UPDATE ${qaTable}
            SET answer_work_id = ?,
                status = 'answered',
                updated_at = ?
          WHERE question_id = ?`
      ).run(row.id, now, qid);
    }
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
    url: 'https://www.zhihu.com/creator/manage/creation/all',
    hints: ['/creators/creations/', '/api/v4/creators/'],
    parseBranchSource: `
      if (plat === 'zhihu' && j && Array.isArray(j.data)) {
        for (const row of j.data) {
          const d = row?.data || row || {};
          const type = String(d.type || row?.type || '').toLowerCase();
          const isAns = type === 'answer';
          const isArt = type === 'article';
          if (!isAns && !isArt) continue;
          const id = String(d.id || '').trim();
          const qid = d?.question?.id ? String(d.question.id) : null;
          const title = String(d.title || d?.question?.title || '').trim();
          const ts = parseTimeMs(d.created_time || d.created || d.updated_time);
          const itemUrl = isAns && qid && id
            ? 'https://www.zhihu.com/question/' + qid + '/answer/' + id
            : isArt && id
              ? 'https://zhuanlan.zhihu.com/p/' + id
              : null;
          if (title && ts) {
            found.push({ platform: isAns ? 'zhihu_answer' : 'zhihu_article', title, url: itemUrl, platform_ref: id || null, question_id: qid, published_at: ts });
          }
        }
      }
    `,
  },
};

export default zhihuConnector;
