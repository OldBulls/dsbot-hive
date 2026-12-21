import { describeCodeZh, PLATFORM_LABELS } from './zh-codes.mjs';
import { wbFaultBizKey, wbFaultTier } from './attention.mjs';
import { syncFamilies } from './rules-loader.mjs';

function formatHHMM(ms) {
  if (!ms) return '24 小时';
  const d = new Date(Number(ms) + 8 * 3600 * 1000);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Pure fault aggregation engine (§1.2, 13 rules).
 * Input: {
 *   now,
 *   kbState: 'ok'|'degraded'|'offline',
 *   kbCode: string|null,
 *   syncPlatforms: Record<string, object> | null,
 *   openAlertsCount: number,
 *   deadLetterCount: number,
 *   outboxFailedCount: number,
 *   outboxOldestPendingAt: number|null,
 *   outboxPendingCount: number,
 *   redPendingWorksCount: number,
 *   lastLedgerImportAt: number|null,
 * }
 */
export function evaluateFaults(snap) {
  const now = Number(snap.now || Date.now());
  const faults = [];

  const push = (id, level, message_zh, target, action_label_zh = '去修复', meta = {}) => {
    const item = {
      id,
      level, // 'red' | 'orange'
      message_zh,
      target,
      action_label_zh,
      ...meta,
    };
    item.tier = wbFaultTier(item);
    item.biz_key = wbFaultBizKey(item);
    faults.push(item);
  };

  // 1. KB_OFFLINE / 2. KB_NO_TOKEN
  if (snap.kbCode === 'KB_TOKEN_MISSING' || snap.kbCode === 'KB_TOKEN_PERMS_INVALID') {
    push(
      'KB_NO_TOKEN',
      'orange',
      '工作台还没拿到知识库通行证，灵感池和运维卡片暂不可用',
      '#/ops#card-kb',
      '去查看'
    );
  } else if (snap.kbState === 'offline') {
    push(
      'KB_OFFLINE',
      'red',
      '知识库连不上。其他功能照常用，转选题会自动排队补发',
      '#/ops#card-kb',
      '去查看'
    );
  }

  // 3-8. Sync platform rules (only for enabled platforms; disabled platforms are never faults)
  const platforms = snap.syncPlatforms || {};
  for (const plat of syncFamilies()) {
    const p = platforms[plat];
    if (!p || !p.enabled) continue;
    const pName = PLATFORM_LABELS[plat] || plat;
    const brk = p.breaker || {};
    const lastRuns = Array.isArray(p.last_runs) ? p.last_runs : [];
    const latestRun = lastRuns[0] || null;
    const latestSched = lastRuns.find((r) => r.trigger === 'schedule') || null;
    const isRiskBreaker =
      brk.state === 'open' && (brk.reason_code === 'SYNC_CAPTCHA' || brk.reason_code === 'SYNC_RISK_CODE');
    const isLoginLost =
      (latestRun && latestRun.error_code === 'SYNC_LOGIN_LOST') || brk.reason_code === 'SYNC_LOGIN_LOST';

    // 3. SYNC_NOT_LOGGED_IN
    if (!p.login_ok_at) {
      push(
        `SYNC_NOT_LOGGED_IN:${plat}`,
        'red',
        `${pName}尚未关联 ego-lite 登录态，今晚的收藏同步不会运行`,
        `#/ops#card-sync-${plat}`,
        '复用 ego-lite 登录',
        { rule_id: 'SYNC_NOT_LOGGED_IN', platform: plat }
      );
    }

    // 4. SYNC_LOGIN_LOST
    if (isLoginLost) {
      push(
        `SYNC_LOGIN_LOST:${plat}`,
        'red',
        `${pName}在 ego-lite 里的登录态失效了，需要续签登录`,
        `#/ops#card-sync-${plat}`,
        '去 ego-lite 续签',
        { rule_id: 'SYNC_LOGIN_LOST', platform: plat }
      );
    }

    // 5. SYNC_BREAKER_RISK
    if (isRiskBreaker) {
      push(
        `SYNC_BREAKER_RISK:${plat}`,
        'red',
        `${pName}触发了平台安全验证，已自动暂停 24 小时，${formatHHMM(brk.open_until)} 后恢复（期间不要重复登录或试跑）`,
        `#/ops#card-sync-${plat}`,
        '查看倒计时',
        { rule_id: 'SYNC_BREAKER_RISK', platform: plat, open_until: brk.open_until }
      );
    } else if (brk.state === 'open') {
      // 6. SYNC_BREAKER_OTHER
      push(
        `SYNC_BREAKER_OTHER:${plat}`,
        'orange',
        `${pName}同步连续出错已暂停，可在通道卡片里解除`,
        `#/ops#card-sync-${plat}`,
        '去解除暂停',
        { rule_id: 'SYNC_BREAKER_OTHER', platform: plat }
      );
    }

    // 7. SYNC_LAST_FAILED
    if (latestSched && (latestSched.status === 'failed' || latestSched.status === 'partial')) {
      const reasonZh = latestSched.error_code ? describeCodeZh(latestSched.error_code) : '运行未完成';
      push(
        `SYNC_LAST_FAILED:${plat}`,
        'orange',
        `${pName}昨晚同步没跑完：${reasonZh}`,
        `#/ops#card-sync-${plat}`,
        '去查看',
        { rule_id: 'SYNC_LAST_FAILED', platform: plat }
      );
    }

    // 8. SYNC_STALE (>36h since last_success_at on enabled & active platform)
    if (p.active && p.last_success_at && now - Number(p.last_success_at) > 36 * 3600 * 1000) {
      push(
        `SYNC_STALE:${plat}`,
        'orange',
        `${pName}已经超过 36 小时没有成功同步`,
        `#/ops#card-sync-${plat}`,
        '去检查',
        { rule_id: 'SYNC_STALE', platform: plat }
      );
    }
  }

  // 9-10. KB_ALERTS & KB_DEAD_LETTER (merge same-source failure notices to avoid double-alert noise)
  const openAlerts = Number(snap.openAlertsCount || 0);
  const deadLetters = Number(snap.deadLetterCount || 0);
  if (deadLetters > 0 && openAlerts > 0) {
    push(
      'KB_DEAD_LETTER',
      'orange',
      `有 ${deadLetters} 条内容入库失败（含 ${openAlerts} 条待处理提醒），瞬时失败将自动重试`,
      '#/ops#card-jobs',
      '去查看',
      { count: deadLetters, open_alerts: openAlerts }
    );
  } else if (deadLetters > 0) {
    push(
      'KB_DEAD_LETTER',
      'orange',
      `有 ${deadLetters} 条内容入库失败，可一键重试`,
      '#/ops#card-jobs',
      '去重试',
      { count: deadLetters }
    );
  } else if (openAlerts > 0) {
    push(
      'KB_ALERTS',
      'orange',
      `知识库有 ${openAlerts} 条待处理提醒`,
      '#/ops#card-alerts',
      '去处理',
      { count: openAlerts }
    );
  }

  // 11. OUTBOX_STUCK
  const outboxFailed = Number(snap.outboxFailedCount || 0);
  const outboxPending = Number(snap.outboxPendingCount || 0);
  const oldestPending = snap.outboxOldestPendingAt ? Number(snap.outboxOldestPendingAt) : null;
  const pendingStuck = oldestPending !== null && now - oldestPending > 30 * 60 * 1000;
  if (outboxFailed > 0 || pendingStuck) {
    const stuckCount = outboxFailed + (pendingStuck ? outboxPending : 0);
    push(
      'OUTBOX_STUCK',
      'orange',
      `有 ${stuckCount} 条回写知识库的操作还没成功`,
      '#/ops#card-outbox',
      '立即重试全部',
      { count: stuckCount }
    );
  }

  // 12. WORKS_RED_PENDING
  const redWorks = Number(snap.redPendingWorksCount || 0);
  if (redWorks > 0) {
    push(
      'WORKS_RED_PENDING',
      'orange',
      `${redWorks} 条待发作品还有合规红灯`,
      '#/works?level=red',
      '去修红灯',
      { count: redWorks }
    );
  }

  // 13. IMPORT_STALE (>26h since last successful ledger import, only when at least one import exists or older than 26h)
  if (snap.lastLedgerImportAt && now - Number(snap.lastLedgerImportAt) > 26 * 3600 * 1000) {
    push(
      'IMPORT_STALE',
      'orange',
      '台账超过一天没同步进工作台',
      '#/overview',
      '刷新台账'
    );
  }

  // 14-16. M2.2 Video understanding dependency & backend rules (§4.1)
  const vm = snap.videoMode || null;
  if (vm && typeof vm === 'object') {
    const modeChecks = Array.isArray(vm.mode_checks) ? vm.mode_checks : [];
    const baseBroken = modeChecks.some((c) => c && c.ok === false);
    if (baseBroken) {
      push(
        'VIDEO_BASE_DEPS',
        'red',
        '视频的基础提取组件出了问题，新视频只能入库文字信息',
        '#/ops#card-video',
        '重新检测',
        { repair_action: 'recheck' }
      );
    }

    const backends = Array.isArray(vm.backends) ? vm.backends : [];
    const activeBackend = backends.find((b) => b && b.id === vm.backend_id) || null;
    const isDeepMode = vm.mode === 'hybrid_watch' || vm.mode === 'full_video_ai';
    const breakerOpen = vm.backend_breaker && vm.backend_breaker.state === 'open';
    const isActiveUninstalled = Boolean(
      activeBackend && (activeBackend.status === 'uninstalled' || activeBackend.installed === false)
    );
    // M2.3: uninstalled & cold-window orange NEVER trigger VIDEO_BACKEND_DOWN
    if (isDeepMode && ((activeBackend && activeBackend.status === 'red') || breakerOpen)) {
      push(
        'VIDEO_BACKEND_DOWN',
        'orange',
        '深度看片用的模型连不上，已暂停深看（视频照常入库）',
        '#/ops#card-video',
        '切回免梯子方案'
      );
    } else if (isDeepMode && isActiveUninstalled) {
      push(
        'VIDEO_BACKEND_UNINSTALLED',
        'orange',
        '当前深看模型未在本机安装或当前系统暂未开放，请切回可用模型',
        '#/ops#card-video',
        '去切换模型'
      );
    }
    // M2.5: remove permanent VIDEO_PROXY_BACKEND noise; proxy label lives on #card-video,
    // and real outages/breakers surface via VIDEO_BACKEND_DOWN above.
  }

  // 17-19. Scheduled task heartbeat watchdog alerts (generic, zero hardcoded slugs)
  const hbAlerts = Array.isArray(snap.heartbeats?.alerts)
    ? snap.heartbeats.alerts
    : Array.isArray(snap.heartbeats)
      ? snap.heartbeats.filter((h) => h && h.alert_level && h.alert_level !== 'green')
      : [];
  for (const hb of hbAlerts) {
    if (!hb || !hb.slug) continue;
    if (hb.state === 'stale') {
      push(
        `HEARTBEAT_STALE:${hb.slug}`,
        'orange',
        hb.message_zh || `定时任务「${hb.display_name || hb.slug}」心跳已超时未更新`,
        '#/ops#card-heartbeats',
        '查看心跳状态',
        { rule_id: 'HEARTBEAT_STALE', slug: hb.slug, owner: hb.owner || '', short_title_zh: '定时任务心跳超时' }
      );
    } else if (hb.state === 'never_reported') {
      push(
        `HEARTBEAT_NEVER_REPORTED:${hb.slug}`,
        'orange',
        hb.message_zh || `定时任务「${hb.display_name || hb.slug}」从未上报成功心跳`,
        '#/ops#card-heartbeats',
        '检查定时任务',
        { rule_id: 'HEARTBEAT_NEVER_REPORTED', slug: hb.slug, owner: hb.owner || '', short_title_zh: '定时任务从未上报' }
      );
    } else if (hb.state === 'error') {
      push(
        `HEARTBEAT_ERROR:${hb.slug}`,
        'orange',
        hb.message_zh || `定时任务「${hb.display_name || hb.slug}」最近一次上报异常`,
        '#/ops#card-heartbeats',
        '查看失败详情',
        { rule_id: 'HEARTBEAT_ERROR', slug: hb.slug, owner: hb.owner || '', short_title_zh: '定时任务执行异常' }
      );
    }
  }

  // Sort: red first, preserve rule table order within same severity
  const reds = faults.filter((f) => f.level === 'red');
  const oranges = faults.filter((f) => f.level === 'orange');
  const sorted = [...reds, ...oranges];

  let lamp = 'green';
  let lamp_text = '一切正常';
  if (reds.length > 0) {
    lamp = 'red';
    lamp_text = `${reds.length} 处故障`;
  } else if (oranges.length > 0) {
    lamp = 'orange';
    lamp_text = `${oranges.length} 处需注意`;
  }

  return {
    lamp,
    lamp_text,
    red_count: reds.length,
    orange_count: oranges.length,
    faults: sorted,
    checked_at: now,
  };
}
