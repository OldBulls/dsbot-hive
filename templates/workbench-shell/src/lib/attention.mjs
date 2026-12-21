// Two-tier Attention Center aggregator (§3.5 & §3.6)
// Strictly separates:
// - human: must-act blockers for the human operator (drives nav badge & top coral lamp)
// - auto:  AI / system self-healing & background tasks (NEVER drives badge or red/coral alerts)
// - yellow compliance reminders are NEVER emitted here.

import { describeCodeZh, PLATFORM_LABELS } from './zh-codes.mjs';

export const BIZ_KEY_RULES = {
  // KB alert codes -> canonical biz_key
  kb: {
    SYNC_LOGIN_LOST: (ctx) => `sync:login:${ctx?.platform || 'all'}`,
    SYNC_LOGIN_REQUIRED: (ctx) => `sync:login:${ctx?.platform || 'all'}`,
    SYNC_CAPTCHA: (ctx) => `sync:risk:${ctx?.platform || 'all'}`,
    SYNC_RISK_CODE: (ctx) => `sync:risk:${ctx?.platform || 'all'}`,
    SYNC_BREAKER_OPEN: (ctx) => `sync:breaker:${ctx?.platform || 'all'}`,
    SYNC_NETWORK: (ctx) => `sync:net:${ctx?.platform || 'all'}`,
    SYNC_PARSE_ERROR: (ctx) => `sync:parse:${ctx?.platform || 'all'}`,
    SYNC_DAILY_CAP: (ctx) => `sync:cap:${ctx?.platform || 'all'}`,
    SYNC_GRAY_GATE_BLOCKED: (ctx) => `sync:gray:${ctx?.platform || 'all'}`,
    DEAD_LETTER: (ctx) => (ctx?.job_id ? `kb:job:${ctx.job_id}` : 'kb:dead_letter'),
    VIDEO_BACKEND_BREAKER_OPEN: () => 'video:backend_down',
    DEEP_WATCH_FAILED: (ctx) => `video:dw:${ctx?.doc_id || 'any'}`,
    YTDLP_NOT_INSTALLED: () => 'media:ytdlp_missing',
    YTDLP_VERSION_TOO_OLD: () => 'media:ytdlp_old',
    MEDIA_EGO_REQUIRED: (ctx) => `media:ego:${ctx?.platform || 'any'}`,
    MEDIA_LOGIN_REQUIRED: (ctx) => `media:login:${ctx?.platform || 'any'}`,
    MEDIA_PROXY_REQUIRED: (ctx) => `media:proxy:${ctx?.host || 'overseas'}`,
  },
  // Workbench fault rule_id / id -> canonical biz_key (matches KB where overlapping)
  wb: {
    KB_OFFLINE: () => 'wb:kb_offline',
    KB_NO_TOKEN: () => 'wb:kb_no_token',
    SYNC_NOT_LOGGED_IN: (f) => `sync:login:${f.platform || 'all'}`,
    SYNC_LOGIN_LOST: (f) => `sync:login:${f.platform || 'all'}`,
    SYNC_BREAKER_RISK: (f) => `sync:risk:${f.platform || 'all'}`,
    SYNC_BREAKER_OTHER: (f) => `sync:breaker:${f.platform || 'all'}`,
    SYNC_LAST_FAILED: (f) => `sync:last_failed:${f.platform || 'all'}`,
    SYNC_STALE: (f) => `sync:stale:${f.platform || 'all'}`,
    KB_DEAD_LETTER: () => 'kb:dead_letter',
    KB_ALERTS: () => 'kb:alerts_summary',
    OUTBOX_STUCK: () => 'wb:outbox_stuck',
    WORKS_RED_PENDING: () => 'wb:works_red_pending',
    IMPORT_STALE: () => 'wb:import_stale',
    VIDEO_BASE_DEPS: () => 'video:base_deps',
    VIDEO_BACKEND_DOWN: () => 'video:backend_down',
    VIDEO_BACKEND_UNINSTALLED: () => 'video:backend_uninstalled',
    HEARTBEAT_STALE: (f) => `hb:stale:${f.slug || 'any'}`,
    HEARTBEAT_NEVER_REPORTED: (f) => `hb:missing:${f.slug || 'any'}`,
    HEARTBEAT_ERROR: (f) => `hb:error:${f.slug || 'any'}`,
  },
};

export const WB_FAULT_TIERS = {
  KB_OFFLINE: 'human',
  KB_NO_TOKEN: 'human',
  SYNC_NOT_LOGGED_IN: 'human',
  SYNC_LOGIN_LOST: 'human',
  SYNC_BREAKER_RISK: 'human',
  SYNC_BREAKER_OTHER: 'auto',
  SYNC_LAST_FAILED: 'auto',
  SYNC_STALE: 'auto',
  KB_DEAD_LETTER: 'auto',
  KB_ALERTS: 'auto',
  OUTBOX_STUCK: 'auto',
  WORKS_RED_PENDING: 'auto',
  IMPORT_STALE: 'auto',
  VIDEO_BASE_DEPS: 'human',
  VIDEO_BACKEND_DOWN: 'auto',
  VIDEO_BACKEND_UNINSTALLED: 'human',
  HEARTBEAT_STALE: 'human',
  HEARTBEAT_NEVER_REPORTED: 'human',
  HEARTBEAT_ERROR: 'human',
};

const CTA_TARGET_MAP = {
  rescan_login: { target: '#/ops#card-sync', label_zh: '去续签登录' },
  open_ego_lite: { target: '#/ops#card-sync', label_zh: '去检查通道' },
  open_settings: { target: '#/ops#card-kb', label_zh: '去查看配置' },
  open_ops: { target: '#/ops', label_zh: '去运维页查看' },
  copy_ytdlp_install: { target: '#/ops#card-media-ingest', label_zh: '查看安装命令' },
  open_ingest_card: { target: '#/ops#card-media-ingest', label_zh: '去一键入库' },
};

export function kbAlertBizKey(alert) {
  const code = String(alert?.code || '');
  const ctx = alert?.context && typeof alert.context === 'object' ? alert.context : {};
  const fn = BIZ_KEY_RULES.kb[code];
  if (fn) return fn(ctx);
  if (alert?.dedup_key) return `kb:${alert.dedup_key}`;
  return `kb:${code}:${alert?.id ?? ''}`;
}

export function wbFaultBizKey(fault) {
  const rule = String(fault?.rule_id || fault?.id || '').split(':')[0];
  const fn = BIZ_KEY_RULES.wb[rule];
  if (fn) return fn(fault);
  return `wb:${fault?.id || rule}`;
}

export function wbFaultTier(fault) {
  if (fault?.tier === 'human' || fault?.tier === 'auto') return fault.tier;
  const rule = String(fault?.rule_id || fault?.id || '').split(':')[0];
  return WB_FAULT_TIERS[rule] || 'auto';
}

function shortTitleForAttentionCode(code, platName = '') {
  switch (String(code || '')) {
    case 'KB_OFFLINE':
      return '知识库服务离线';
    case 'KB_NO_TOKEN':
      return '知识库通行证缺失';
    case 'SYNC_NOT_LOGGED_IN':
    case 'SYNC_LOGIN_LOST':
    case 'SYNC_LOGIN_REQUIRED':
      return platName ? `${platName}登录失效` : '平台登录态失效';
    case 'SYNC_CAPTCHA':
    case 'SYNC_RISK_CODE':
    case 'SYNC_BREAKER_RISK':
      return platName ? `${platName}触发风控` : '平台触发风控暂停';
    case 'VIDEO_BASE_DEPS':
      return '视频组件待修复';
    case 'VIDEO_BACKEND_UNINSTALLED':
      return '视觉模型未安装';
    case 'YTDLP_NOT_INSTALLED':
      return '缺少 yt-dlp 工具';
    case 'YTDLP_VERSION_TOO_OLD':
      return 'yt-dlp 需要升级';
    case 'MEDIA_EGO_REQUIRED':
      return '需先打开 ego-lite';
    case 'MEDIA_LOGIN_REQUIRED':
      return platName ? `${platName}需先登录` : '内容需先登录原平台';
    case 'MEDIA_PROXY_REQUIRED':
      return '境外站点需开代理';
    case 'HEARTBEAT_STALE':
      return '定时任务心跳超时';
    case 'HEARTBEAT_NEVER_REPORTED':
      return '定时任务从未上报';
    case 'HEARTBEAT_ERROR':
      return '定时任务执行异常';
    default:
      return '';
  }
}

function normalizeKbAlert(a) {
  const tier = a?.tier === 'human' ? 'human' : 'auto';
  const code = String(a?.code || '');
  const ctaMeta = a?.cta && CTA_TARGET_MAP[a.cta] ? CTA_TARGET_MAP[a.cta] : null;
  const plat = a?.context?.platform;
  const platName = plat ? PLATFORM_LABELS[plat] || plat : '';
  const titleBase = a?.title_zh || describeCodeZh(code);
  const title_zh = platName && !titleBase.includes(platName) ? `${platName}：${titleBase}` : titleBase;
  const short_title_zh = a?.short_title_zh || shortTitleForAttentionCode(code, platName) || undefined;
  const action_zh =
    a?.action_zh ||
    (tier === 'auto'
      ? 'AI / 系统正在自动跟进，恢复后自动核销，无需操作'
      : '请点进去确认并处理，处理完成后系统会自动核销');
  const target =
    ctaMeta?.target === '#/ops#card-sync' && plat
      ? `#/ops#card-sync-${plat}`
      : ctaMeta?.target || '#/ops#card-alerts';

  return {
    id: `kb:${a.id}`,
    source: 'kb',
    biz_key: kbAlertBizKey(a),
    tier,
    code,
    severity: a.severity || 'warn',
    title_zh,
    ...(short_title_zh ? { short_title_zh } : {}),
    detail_zh: a.visibility === 'public' ? a.message || '' : '涉及私密库内容，仅终端可查看明细',
    action_zh,
    cta: tier === 'human' ? a.cta || 'open_ops' : null,
    cta_label_zh: tier === 'human' ? ctaMeta?.label_zh || '去处理' : null,
    target,
    occurrences: Number(a.occurrences || 1),
    escalated: Boolean(a.escalated),
    created_at: Number(a.created_at || 0),
    last_seen_at: Number(a.last_seen_at || a.created_at || 0),
    next_check_at: a.next_check_at ? Number(a.next_check_at) : null,
    visibility: a.visibility || 'public',
  };
}

function normalizeWbFault(f) {
  const tier = wbFaultTier(f);
  const rule = String(f?.rule_id || f?.id || '').split(':')[0];
  const plat = f?.platform;
  const platName = plat ? PLATFORM_LABELS[plat] || plat : '';
  const short_title_zh = f?.short_title_zh || shortTitleForAttentionCode(rule, platName) || undefined;
  return {
    id: `wb:${f.id}`,
    source: 'wb',
    biz_key: wbFaultBizKey(f),
    tier,
    code: rule,
    severity: f.level === 'red' ? 'error' : 'warn',
    title_zh: f.message_zh || describeCodeZh(rule),
    ...(short_title_zh ? { short_title_zh } : {}),
    detail_zh: '',
    action_zh:
      tier === 'auto'
        ? '系统自动处理，无需操作'
        : '需你亲自确认或操作，完成后系统自动核销',
    cta: tier === 'human' ? 'open_target' : null,
    cta_label_zh: tier === 'human' ? f.action_label_zh || '去处理' : null,
    target: f.target || '#/ops',
    ...(f.id === 'VIDEO_BASE_DEPS' && f.repair_action === 'recheck' ? { repair_action: 'recheck' } : {}),
    occurrences: 1,
    escalated: false,
    created_at: Number(f.checked_at || Date.now()),
    last_seen_at: Number(f.checked_at || Date.now()),
    next_check_at: null,
    visibility: 'public',
  };
}

/**
 * Build unified two-tier attention payload from KB alerts, WB faults, and local work states.
 */
export function buildAttention({
  kbOpenAlerts = [],
  kbResolved24h = [],
  kbSummary = null,
  wbFaults = [],
  redPendingWorks = [],
  draftReadyWorks = [],
  redCheckFailedRounds = 0,
  now = Date.now(),
} = {}) {
  const byBizKey = new Map();

  // 1. KB alerts have highest truth priority
  for (const a of Array.isArray(kbOpenAlerts) ? kbOpenAlerts : []) {
    if (!a) continue;
    const item = normalizeKbAlert(a);
    const prev = byBizKey.get(item.biz_key);
    if (!prev || (prev.tier !== 'human' && item.tier === 'human')) {
      byBizKey.set(item.biz_key, item);
    }
  }

  // 2. WB faults (skip KB_ALERTS summary and WORKS_RED_PENDING since handled explicitly below;
  //    skip any fault whose biz_key is already covered by KB)
  const hasKbDeadLetter = [...byBizKey.values()].some((x) => x.code === 'DEAD_LETTER');
  for (const f of Array.isArray(wbFaults) ? wbFaults : []) {
    if (!f) continue;
    const rule = String(f.rule_id || f.id || '').split(':')[0];
    if (rule === 'KB_ALERTS' || rule === 'WORKS_RED_PENDING') continue;
    if (rule === 'KB_DEAD_LETTER' && hasKbDeadLetter) continue;
    const item = normalizeWbFault(f);
    if (!byBizKey.has(item.biz_key)) {
      byBizKey.set(item.biz_key, item);
    }
  }

  // 3. Red-light pending works:
  //    - Yellow lights NEVER enter Attention Center.
  //    - Red lights start as 'auto' (AI scheduled red-check will auto-fix);
  //      escalate to 'human' ONLY if redCheckFailedRounds >= 2.
  const redList = (Array.isArray(redPendingWorks) ? redPendingWorks : []).filter(
    (w) =>
      w &&
      w.compliance_level === 'red' &&
      w.status !== 'idea' &&
      w.status !== 'published' &&
      w.status !== 'restricted'
  );
  if (redList.length > 0) {
    const escalated = Number(redCheckFailedRounds || 0) >= 2;
    byBizKey.set('wb:works_red_pending', {
      id: 'wb:works_red_pending',
      source: 'wb',
      biz_key: 'wb:works_red_pending',
      tier: escalated ? 'human' : 'auto',
      code: 'WORKS_RED_PENDING',
      severity: escalated ? 'error' : 'warn',
      title_zh: `${redList.length} 条待发作品触发合规红灯`,
      short_title_zh: '待发作品触发合规红灯',
      detail_zh: escalated
        ? `AI 连续 ${redCheckFailedRounds} 轮自动修稿复检仍未通过，需要你确认修改`
        : 'AI 会在下次定时巡检时自动修稿并复检，无需手动处理',
      action_zh: escalated
        ? '请点进待发作品逐条查看红灯项'
        : 'AI 定时自动修稿并复检，转绿后自动核销',
      cta: escalated ? 'open_works_red' : null,
      cta_label_zh: escalated ? '去修红灯' : null,
      target: '#/works?level=red',
      occurrences: redList.length,
      escalated,
      created_at: now,
      last_seen_at: now,
      next_check_at: null,
      visibility: 'public',
    });
  }

  // 4. Draft-ready works waiting for human final publish (human-only gate per team redline)
  const readyList = (Array.isArray(draftReadyWorks) ? draftReadyWorks : []).filter(
    (w) => w && (w.status === 'draft_ready' || w.status === 'ready' || w.status === 'awaiting_publish') && w.compliance_level !== 'red'
  );
  if (readyList.length > 0) {
    byBizKey.set('wb:works_ready_publish', {
      id: 'wb:works_ready_publish',
      source: 'wb',
      biz_key: 'wb:works_ready_publish',
      tier: 'human',
      code: 'WORKS_READY_PUBLISH',
      severity: 'info',
      title_zh: `${readyList.length} 条草稿已就绪，等你最终确认发布`,
      short_title_zh: '草稿就绪，待确认发布',
      detail_zh: readyList
        .slice(0, 3)
        .map((w) => {
          const chars = Array.from(String(w.title || ''));
          const shortTitle = chars.length > 18 ? `${chars.slice(0, 18).join('')}…` : chars.join('');
          return `${PLATFORM_LABELS[w.platform] || w.platform || ''}《${shortTitle}》`;
        })
        .join('、'),
      action_zh: '内容已过检并存好草稿，最终发布由你本人点击确认',
      cta: 'open_works_ready',
      cta_label_zh: '去确认发布',
      target: '#/works?status=draft_ready',
      occurrences: readyList.length,
      escalated: false,
      created_at: now,
      last_seen_at: now,
      next_check_at: null,
      visibility: 'public',
    });
  }

  const allItems = [...byBizKey.values()];
  const human = allItems
    .filter((i) => i.tier === 'human')
    .sort((a, b) => (b.severity === 'error' ? 1 : 0) - (a.severity === 'error' ? 1 : 0) || b.last_seen_at - a.last_seen_at);
  const auto = allItems
    .filter((i) => i.tier === 'auto')
    .sort((a, b) => b.last_seen_at - a.last_seen_at);

  const nextChecks = auto
    .map((i) => i.next_check_at)
    .filter((v) => typeof v === 'number' && v > 0);
  const next_check_at = nextChecks.length > 0 ? Math.min(...nextChecks) : now + 10 * 60 * 1000;

  const resolved_24h = (Array.isArray(kbResolved24h) ? kbResolved24h : []).map((r) => ({
    id: `kb:${r.id}`,
    code: String(r.code || ''),
    title_zh: r.title_zh || describeCodeZh(r.code),
    resolved_by: r.resolved_by || 'auto_detect',
    resolve_note: r.resolve_note || '系统确认已恢复',
    acked_at: Number(r.acked_at || 0),
    occurrences: Number(r.occurrences || 1),
  }));

  const resolved_24h_count = Math.max(
    resolved_24h.length,
    Number(kbSummary?.auto_resolved_24h || 0)
  );

  return {
    badge: human.length,
    human_count: human.length,
    auto_count: auto.length,
    human,
    auto,
    resolved_24h,
    resolved_24h_count,
    next_check_at,
    checked_at: now,
  };
}
