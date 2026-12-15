import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BIZ_KEY_RULES, buildAttention, WB_FAULT_TIERS } from '../src/lib/attention.mjs';
import { evaluateFaults } from '../src/lib/faults.mjs';

import { readAllFrontendJs, readAllFrontendCss } from './helpers/frontend-sources.mjs';
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test('attention strictly separates human vs auto tiers, dedups cross-source KB-first, and excludes yellow', () => {
  const now = 1797000000000;
  const kbOpenAlerts = [
    {
      id: 101,
      code: 'SYNC_LOGIN_LOST',
      tier: 'human',
      severity: 'error',
      title_zh: '平台登录已失效',
      action_zh: '请重新扫码登录',
      cta: 'rescan_login',
      visibility: 'public',
      context: { platform: 'douyin' },
      occurrences: 2,
      created_at: now - 60000,
      last_seen_at: now - 10000,
    },
    {
      id: 102,
      code: 'SYNC_NETWORK',
      tier: 'auto',
      severity: 'warn',
      title_zh: '采集网络波动',
      action_zh: '下一轮自动重试',
      visibility: 'public',
      context: { platform: 'bilibili' },
      occurrences: 3,
      created_at: now - 120000,
      last_seen_at: now - 5000,
      next_check_at: now + 300000,
    },
  ];
  const wbFaults = [
    // Duplicate of KB SYNC_LOGIN_LOST:douyin -> MUST be deduped (KB wins)
    {
      id: 'SYNC_LOGIN_LOST:douyin',
      rule_id: 'SYNC_LOGIN_LOST',
      platform: 'douyin',
      level: 'red',
      message_zh: '抖音登录失效',
      target: '#/ops#card-sync-douyin',
    },
    // Distinct auto fault
    {
      id: 'OUTBOX_STUCK',
      level: 'orange',
      message_zh: '有 1 条回写知识库的操作还没成功',
      target: '#/ops#card-outbox',
    },
  ];

  // Yellow works MUST NOT enter human or auto
  const redPendingWorks = [
    { id: 'w1', title: '红灯稿件', platform: 'douyin', status: 'draft_ready', compliance_level: 'red' },
    { id: 'w2', title: '黄灯稿件', platform: 'bilibili', status: 'draft_ready', compliance_level: 'yellow' },
  ];
  const draftReadyWorks = [
    { id: 'w3', title: '绿灯草稿', platform: 'xiaohongshu', status: 'draft_ready', compliance_level: 'green' },
  ];

  // Round 1 (redCheckFailedRounds=0): red work stays in auto, NOT human
  const att1 = buildAttention({
    kbOpenAlerts,
    kbResolved24h: [{ id: 88, code: 'COMPILER_TIMEOUT', title_zh: '编译超时', acked_at: now - 30000 }],
    kbSummary: { auto_resolved_24h: 2 },
    wbFaults,
    redPendingWorks,
    draftReadyWorks,
    redCheckFailedRounds: 0,
    now,
  });

  // human = KB SYNC_LOGIN_LOST:douyin (deduped against WB) + draftReadyWorks = 2
  assert.equal(att1.badge, 2);
  assert.equal(att1.human.length, 2);
  assert.equal(att1.human.filter((x) => x.biz_key === 'sync:login:douyin').length, 1);
  assert.equal(att1.human.find((x) => x.biz_key === 'sync:login:douyin').source, 'kb');
  // auto = KB SYNC_NETWORK + WB OUTBOX_STUCK + red work (round 0) = 3
  assert.equal(att1.auto.length, 3);
  assert.ok(att1.auto.some((x) => x.code === 'WORKS_RED_PENDING'));
  assert.equal(att1.resolved_24h_count, 2);

  // Round 2 (redCheckFailedRounds=2): red work escalates to human!
  const att2 = buildAttention({
    kbOpenAlerts: [],
    wbFaults: [],
    redPendingWorks,
    draftReadyWorks: [],
    redCheckFailedRounds: 2,
    now,
  });
  assert.equal(att2.badge, 1);
  assert.equal(att2.human[0].code, 'WORKS_RED_PENDING');
  assert.equal(att2.human[0].escalated, true);
  assert.equal(att2.auto.length, 0);
});

test('all faults.mjs rules carry explicit tier and biz_key mapping', () => {
  const snap = evaluateFaults({
    now: Date.now(),
    kbState: 'offline',
    syncPlatforms: {
      douyin: {
        enabled: true,
        active: true,
        login_ok_at: null,
        last_success_at: Date.now() - 48 * 3600 * 1000,
        breaker: { state: 'open', reason_code: 'SYNC_CAPTCHA', open_until: Date.now() + 3600000 },
        last_runs: [{ trigger: 'schedule', status: 'failed', error_code: 'SYNC_LOGIN_LOST' }],
      },
    },
    outboxFailedCount: 1,
    redPendingWorksCount: 1,
    lastLedgerImportAt: Date.now() - 30 * 3600 * 1000,
  });
  assert.ok(snap.faults.length >= 5);
  for (const f of snap.faults) {
    assert.ok(f.tier === 'human' || f.tier === 'auto', `Missing tier on ${f.id}`);
    assert.ok(typeof f.biz_key === 'string' && f.biz_key.length > 0, `Missing biz_key on ${f.id}`);
    const rule = String(f.rule_id || f.id).split(':')[0];
    assert.ok(rule in WB_FAULT_TIERS, `Rule ${rule} missing from WB_FAULT_TIERS`);
    assert.ok(rule in BIZ_KEY_RULES.wb, `Rule ${rule} missing from BIZ_KEY_RULES.wb`);
  }
});

test('W199: attention short_title_zh deduplicates count, keeps title_zh, and pulse banner enforces AA contrast + <=360px 2-line fallback', () => {
  const att = buildAttention({
    draftReadyWorks: [
      { id: 'w1', title: '草稿示例', platform: 'douyin', status: 'awaiting_publish', compliance_level: 'green' },
    ],
    now: 1797000000000,
  });
  assert.equal(att.human.length, 1);
  const readyItem = att.human[0];
  assert.equal(readyItem.code, 'WORKS_READY_PUBLISH');
  assert.equal(readyItem.title_zh, '1 条草稿已就绪，等你最终确认发布', '原 title_zh 必须原样保留给提醒中心列表与详情');
  assert.equal(readyItem.short_title_zh, '草稿就绪，待确认发布', 'short_title_zh 必须去重数量词');

  const bannerNoSpace = `${att.human.length}项待处理·${readyItem.short_title_zh}`;
  assert.ok(bannerNoSpace.length <= 18, `拼接后长度必须 ≤ 18 字，实际 ${bannerNoSpace.length} 字：${bannerNoSpace}`);

  const appJs = readAllFrontendJs();
  const appCss = readAllFrontendCss();
  assert.ok(appJs.includes('attHuman[0].short_title_zh || attHuman[0].title_zh'), '前端必须优先取 short_title_zh 并回退 title_zh');
  assert.ok(appCss.includes('--pulse-crit-bg: #fdf4f2;'), '柔和红底色必须在 :root 令牌里定义');
  assert.ok(appCss.includes('background: var(--pulse-crit-bg);'), '.m-pulse-banner.is-crit 必须使用 :root 令牌');
  assert.ok(appCss.includes('@media (max-width: 360px)'), '极端窄屏 ≤360px 必须提供主副两行结构');

  // WCAG 2.1 AA 对比度验证：--crit (#a2392f) 与 --t3 (#756b62) 在 --pulse-crit-bg (#fdf4f2) 上均 ≥ 4.5:1
  const relLum = (hex) => {
    const [r, g, b] = [0, 2, 4]
      .map((i) => parseInt(hex.slice(1 + i, 3 + i), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (fg, bg) => {
    const l1 = relLum(fg);
    const l2 = relLum(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  assert.ok(contrast('#a2392f', '#fdf4f2') >= 4.5, '主文案 --crit 在 --pulse-crit-bg 上对比度必须 ≥ 4.5:1');
  assert.ok(contrast('#756b62', '#fdf4f2') >= 4.5, '副说明 --t3 在 --pulse-crit-bg 上对比度必须 ≥ 4.5:1');
});
