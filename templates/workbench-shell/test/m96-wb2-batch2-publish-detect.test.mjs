import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import {
  DEFAULT_LIGHT_SLOTS,
  PublishDetectScheduler,
  acquirePublishDetectLease,
  applyMatchedPublications,
  bigramDice,
  buildEgoDeepDetectScript,
  defaultWhitelistedFetch,
  detectDeepViaEgo,
  isPlatformBreakerOpen,
  matchRemoteWorksToLocal,
  normalizeDetectTitle,
  releasePublishDetectLease,
  runDailySettlement,
} from '../src/lib/publish-detect.mjs';
import { runComplianceCheck } from '../src/rules/engine.mjs';
import { RULE_LABELS } from '../src/lib/zh-codes.mjs';
import { buildAttention } from '../src/lib/attention.mjs';
import { todayShanghai } from '../src/lib/time.mjs';
import { ulid } from '../src/lib/ulid.mjs';

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

function makeJsonResp(obj, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return obj;
    },
    async text() {
      return JSON.stringify(obj);
    },
  };
}

function makeWechatSecret(tmpDir) {
  const secDir = path.join(tmpDir, 'secrets');
  fs.mkdirSync(secDir, { recursive: true, mode: 0o700 });
  const secFile = path.join(secDir, 'wechat_mp.json');
  fs.writeFileSync(secFile, JSON.stringify({ appid: 'wx_test_appid', secret: 'wx_test_secret' }), { mode: 0o600 });
  fs.chmodSync(secFile, 0o600);
  return secFile;
}

// ============ §11.11 #1：严格两轮匹配 + 防误绑 + 一键撤销 ============
test('§11.11 #1: two-round matching (L1-L3, L3 gap >= 0.15, L4 default OFF vs ON) & POST /api/works/:id/undo-auto-publish', async () => {
  const today = '2026-12-14';
  const now = Date.parse('2026-12-14T20:00:00+08:00');

  // 1) L1 (2例), L2 (2例), L3 (2例), 以及近似双稿 L3 领先 < 0.15 放弃
  const candidates = [
    { id: 'l1_a', platform: 'zhihu_answer', title: '问题一', zhihu_question_id: '10001', plan_date: today },
    { id: 'l1_b', platform: 'bilibili', title: '旧标题', platform_ref: 'BV1TestRef001', plan_date: today },
    { id: 'l2_a', platform: 'douyin', title: '【实测】AI工具整理百G资料效率翻倍', plan_date: today },
    { id: 'l2_b', platform: 'wechat_mp', title: '教培机构交付防盗实操指南完整复盘', plan_date: today },
    { id: 'l3_a', platform: 'xhs_note', title: '我用本地知识库把三百份行业报告整理完的实操笔记', plan_date: today },
    { id: 'l3_b', platform: 'channels', title: '卖课防盗省下八成云端流量费的方案复盘', plan_date: today },
    // 近似双稿：与远端标题几乎同等接近，差值 < 0.15 必须放弃
    { id: 'dup_1', platform: 'douyin', title: '企业内部知识库搭建入门实战教程第一期', plan_date: today },
    { id: 'dup_2', platform: 'douyin', title: '企业内部知识库搭建入门实战教程第二期', plan_date: today },
  ];
  const remotes = [
    { platform: 'zhihu_answer', title: '完全不同的标题A', question_id: '10001', platform_ref: 'ans1', url: 'https://www.zhihu.com/question/10001/answer/ans1', published_at: now - 300_000 },
    { platform: 'bilibili', title: '改了标题的B站视频', platform_ref: 'BV1TestRef001', url: 'https://www.bilibili.com/video/BV1TestRef001/', published_at: now - 300_000 },
    { platform: 'douyin', title: 'AI工具整理百G资料效率翻倍 #效率神器', platform_ref: 'dy1', url: 'https://www.douyin.com/video/dy1', published_at: now - 300_000 },
    { platform: 'wechat_mp', title: '教培机构交付防盗实操指南', platform_ref: 'wx1', url: 'https://mp.weixin.qq.com/s/wx1', published_at: now - 300_000 },
    { platform: 'xhs_note', title: '本地知识库把三百份行业报告整理完实操记录', platform_ref: 'xhs1', url: 'https://www.xiaohongshu.com/explore/xhs1', published_at: now - 300_000 },
    { platform: 'channels', title: '卖课防盗省八成云端流量费真实方案复盘', platform_ref: 'ch1', url: null, published_at: now - 300_000 },
    { platform: 'douyin', title: '企业内部知识库搭建入门实战教程合集', platform_ref: 'dy_dup', url: 'https://www.douyin.com/video/dy_dup', published_at: now - 300_000 },
  ];

  const rBase = matchRemoteWorksToLocal(remotes, candidates, { todayStr: today, now });
  const byId = new Map(rBase.matched.map((m) => [m.work.id, m]));
  assert.equal(byId.get('l1_a')?.level, 'L1_ID');
  assert.equal(byId.get('l1_b')?.level, 'L1_ID');
  assert.equal(byId.get('l2_a')?.level, 'L2_EXACT');
  assert.equal(byId.get('l2_b')?.level, 'L2_CONTAINS');
  assert.equal(byId.get('l3_a')?.level, 'L3_DICE');
  assert.equal(byId.get('l3_b')?.level, 'L3_DICE');
  assert.equal(byId.has('dup_1'), false, '近似双稿 L3 差值不足 0.15 必须放弃');
  assert.equal(byId.has('dup_2'), false, '近似双稿 L3 差值不足 0.15 必须放弃');

  // 2) 单日 1 条待发稿 + 1 条无关生活动态（Dice 约 0.35）：默认 l4Fallback=false 不匹配
  const workTitle = '今天整理电脑资料实操教程';
  const lifeTitle = '今天整理电脑桌面喝咖啡打卡';
  const diceVal = bigramDice(normalizeDetectTitle(workTitle), normalizeDetectTitle(lifeTitle));
  assert.ok(diceVal >= 0.3 && diceVal < 0.65, `预期 Dice 在 [0.30, 0.65)，实测 ${diceVal}`);

  const singleCand = [{ id: 'w_xhs_1', platform: 'xhs_note', title: workTitle, plan_date: today }];
  const singleRem = [{ platform: 'xhs_note', title: lifeTitle, platform_ref: 'xhs_life', url: 'https://www.xiaohongshu.com/explore/xhs_life', published_at: now - 60_000 }];

  const defaultOff = matchRemoteWorksToLocal(singleRem, singleCand, { todayStr: today, now });
  assert.equal(defaultOff.matched.length, 0, '默认 l4Fallback=false 不得误绑生活动态');
  assert.equal(defaultOff.unmatchedRemote.length, 1);

  // 3) 开启 l4Fallback=true：两轮先消费高置信 L2，第二轮只在剩余集合上判定单日唯一
  const twoCands = [
    { id: 'w_xhs_hi', platform: 'xhs_note', title: '高置信完全一致标题测试稿', plan_date: today },
    { id: 'w_xhs_lo', platform: 'xhs_note', title: workTitle, plan_date: today },
  ];
  const twoRems = [
    { platform: 'xhs_note', title: '高置信完全一致标题测试稿', platform_ref: 'xhs_hi', url: 'https://www.xiaohongshu.com/explore/xhs_hi', published_at: now - 120_000 },
    { platform: 'xhs_note', title: lifeTitle, platform_ref: 'xhs_lo', url: 'https://www.xiaohongshu.com/explore/xhs_lo', published_at: now - 60_000 },
  ];
  const l4On = matchRemoteWorksToLocal(twoRems, twoCands, { todayStr: today, now, l4Fallback: true });
  const l4ById = new Map(l4On.matched.map((m) => [m.work.id, m]));
  assert.equal(l4ById.get('w_xhs_hi')?.level, 'L2_EXACT');
  assert.equal(l4ById.get('w_xhs_lo')?.level, 'L4_SINGLE_DAY');

  // 4) 落库 + POST /api/works/:id/undo-auto-publish 完整回归
  const env = await createTestEnv();
  try {
    const { app, port, keys } = env;
    const admin = await loginRole(port, keys.adminKey);
    const readonly = await loginRole(port, keys.readonlyKey);

    app.ctx.db
      .prepare(
        `INSERT INTO works(id, ext_key, platform, line, title, status, status_raw, plan_date, compliance_level, version, created_by, created_at, updated_at)
         VALUES ('wk_undo_01', 'ext:undo_01', 'xhs_note', 'C', ?, 'awaiting_publish', '草稿就绪', ?, 'green', 1, 'test', ?, ?)`
      )
      .run(workTitle, today, now, now);

    // 默认 l4Fallback=false 下不回填，仅记 publish_detect_unmatched
    const unmatchedApplied = applyMatchedPublications(app.ctx.db, app.ctx.cfg, defaultOff.matched, defaultOff.unmatchedRemote, {
      audit: app.ctx.audit,
      now,
    });
    assert.equal(unmatchedApplied.length, 0);
    assert.equal(app.ctx.db.prepare('SELECT status FROM works WHERE id = ?').get('wk_undo_01').status, 'awaiting_publish');
    const umAudit = app.ctx.db.prepare("SELECT * FROM audit_logs WHERE action = 'publish_detect_unmatched'").get();
    assert.ok(umAudit);

    // 模拟自动确认上线
    const matchedOnce = applyMatchedPublications(
      app.ctx.db,
      app.ctx.cfg,
      [{ work: { id: 'wk_undo_01', platform: 'xhs_note', title: workTitle }, remote: singleRem[0], level: 'L4_SINGLE_DAY', score: diceVal }],
      [],
      { audit: app.ctx.audit, now }
    );
    assert.equal(matchedOnce.length, 1);
    const pubRow = app.ctx.db.prepare('SELECT * FROM works WHERE id = ?').get('wk_undo_01');
    assert.equal(pubRow.status, 'published');
    assert.equal(pubRow.url, 'https://www.xiaohongshu.com/explore/xhs_life');

    // 鉴权守卫：未登录 401，只读 403，无 CSRF 403
    assert.equal((await httpRequest({ port, method: 'POST', path: '/api/works/wk_undo_01/undo-auto-publish', body: {} })).status, 401);
    assert.equal(
      (await httpRequest({ port, method: 'POST', path: '/api/works/wk_undo_01/undo-auto-publish', headers: { Cookie: readonly.cookie, 'X-CSRF-Token': readonly.csrf }, body: {} })).status,
      403
    );
    assert.equal(
      (await httpRequest({ port, method: 'POST', path: '/api/works/wk_undo_01/undo-auto-publish', headers: { Cookie: admin.cookie }, body: {} })).status,
      403
    );

    // 管理员一键撤销
    const undoRes = await httpRequest({
      port,
      method: 'POST',
      path: '/api/works/wk_undo_01/undo-auto-publish',
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
      body: {},
    });
    assert.equal(undoRes.status, 200);
    assert.equal(undoRes.json.ok, true);
    assert.equal(undoRes.json.work.status, 'awaiting_publish');
    assert.equal(undoRes.json.work.url, null);
    assert.equal(undoRes.json.work.published_at, null);

    const undoAudit = app.ctx.db.prepare("SELECT * FROM audit_logs WHERE action = 'undo_by_user' AND target_id = 'wk_undo_01'").get();
    assert.ok(undoAudit, '撤销必须记录 undo_by_user 审计');
    const suppressMark = app.ctx.db.prepare("SELECT * FROM workbench_kv WHERE key = 'pa_mark:wk_undo_01:undo_suppressed'").get();
    assert.ok(suppressMark, '撤销后必须停用后续里程碑取样');

    // 再次撤销同一作品应返回 409
    const undoAgain = await httpRequest({
      port,
      method: 'POST',
      path: '/api/works/wk_undo_01/undo-auto-publish',
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
      body: {},
    });
    assert.equal(undoAgain.status, 409);
  } finally {
    await env.cleanup();
  }
});

// ============ §11.11 #2：公众号空列表零降级 + masssend + 全天 25 槽 40164 配额闸门 ============
test('§11.11 #2: wechat_mp empty list 0 ego calls over 25 slots, masssend 0 HTTP/0 ego, 40164 capped at 4/day (<=3 before 22:00)', async () => {
  const env = await createTestEnv();
  try {
    const { app, tmpDir } = env;
    const secFile = makeWechatSecret(tmpDir);
    app.ctx.cfg.publish_detect.wechat_secret_file = secFile;
    app.ctx.cfg.publishDetect.connectors.wechat_mp.secretFile = secFile;

    const dateStr = '2026-12-14';
    const baseMs = Date.parse(`${dateStr}T10:00:00+08:00`);
    app.ctx.db
      .prepare(
        `INSERT INTO works(id, ext_key, platform, line, title, status, status_raw, plan_date, compliance_level, version, created_by, created_at, updated_at)
         VALUES ('wk_mp_p02', 'ext:mp_p02', 'wechat_mp', 'B', '测试公众号空列表不降级', 'awaiting_publish', '草稿就绪', ?, 'green', 1, 'test', ?, ?)`
      )
      .run(dateStr, baseMs, baseMs);

    // ① freepublish 返回 { item: [], errcode: 0 }，deep.enabled=true 跑满全天 25 槽 → egoCalls === 0
    for (const deepOn of [true, false]) {
      app.ctx.cfg.publishDetect.deep.enabled = deepOn;
      app.ctx.cfg.publishDetect.connectors.wechat_mp.publishMode = 'freepublish';
      app.ctx.db.prepare("DELETE FROM workbench_kv WHERE key LIKE 'publish_detect%'").run();

      let egoCalls = 0;
      const sched = new PublishDetectScheduler(app.ctx, {
        fetchFn: async (u) => {
          if (String(u).includes('/cgi-bin/stable_token')) return makeJsonResp({ access_token: 'tok_empty', expires_in: 7200 });
          return makeJsonResp({ errcode: 0, total_count: 0, item: [] });
        },
        egoRunner: async () => {
          egoCalls += 1;
          return { ok: true, exitCode: 0, stdout: 'WB_EGO_RESULT_JSON:{"ok":true,"items":[],"channels":{}}\n', stderr: '' };
        },
        egoRunningCheck: async () => true,
      });

      for (const hhmm of DEFAULT_LIGHT_SLOTS) {
        const ts = Date.parse(`${dateStr}T${hhmm}:00+08:00`);
        const r = await sched.runDetectRound({ mode: 'light', trigger: 'schedule', now: ts });
        assert.equal(r.channels.wechat_mp.status, 'ok_no_items');
      }
      assert.equal(egoCalls, 0, `deep.enabled=${deepOn} 时空列表跑 25 槽 ego 调用必须恒为 0`);
    }

    // ② publishMode="masssend" → 0 HTTP、0 ego、status === publish_flow_unsupported
    app.ctx.cfg.publishDetect.connectors.wechat_mp.publishMode = 'masssend';
    app.ctx.cfg.publishDetect.deep.enabled = true;
    let massHttpCalls = 0;
    let massEgoCalls = 0;
    const schedMass = new PublishDetectScheduler(app.ctx, {
      fetchFn: async () => {
        massHttpCalls += 1;
        return makeJsonResp({ errcode: 0, item: [] });
      },
      egoRunner: async () => {
        massEgoCalls += 1;
        return { ok: true, exitCode: 0, stdout: '', stderr: '' };
      },
      egoRunningCheck: async () => true,
    });
    const massRes = await schedMass.runDetectRound({ mode: 'both', now: Date.parse(`${dateStr}T14:30:00+08:00`) });
    assert.equal(massHttpCalls, 0);
    assert.equal(massEgoCalls, 0);
    assert.equal(massRes.channels.wechat_mp.status, 'publish_flow_unsupported');

    // ③ 40164 连续跑全天 25 个轻查槽 + 2 次手动 confirm-live → 22:00 前最多 3 次，22:00 后第 4 次，全天 === 4
    app.ctx.cfg.publishDetect.connectors.wechat_mp.publishMode = 'freepublish';
    app.ctx.cfg.publishDetect.deep.enabled = true;
    app.ctx.db.prepare("DELETE FROM workbench_kv WHERE key LIKE 'publish_detect%'").run();

    let egoCalls40164 = 0;
    let egoCallsBefore22 = 0;
    const sched40164 = new PublishDetectScheduler(app.ctx, {
      fetchFn: async () => makeJsonResp({ errcode: 40164, errmsg: 'invalid ip not in whitelist' }),
      egoRunner: async () => {
        egoCalls40164 += 1;
        return {
          ok: true,
          exitCode: 0,
          stdout: '',
          stderr: 'WB_EGO_RESULT_JSON:{"ok":true,"channels":{"wechat_mp":{"status":"ok","count":0}},"items":[]}\n',
        };
      },
      egoRunningCheck: async () => true,
    });

    for (const hhmm of DEFAULT_LIGHT_SLOTS) {
      const ts = Date.parse(`${dateStr}T${hhmm}:00+08:00`);
      const res = await sched40164.runDetectRound({ mode: 'light', trigger: 'schedule', now: ts });
      if (hhmm < '22:00') {
        egoCallsBefore22 = egoCalls40164;
        if (hhmm >= '13:30') {
          assert.equal(res.channels.wechat_mp.status, 'deep_quota_exhausted');
          assert.equal(res.channels.wechat_mp.reason, 'reserved_for_night_slot');
        }
      } else if (hhmm > '22:00') {
        assert.equal(res.channels.wechat_mp.status, 'deep_quota_exhausted');
        assert.equal(res.channels.wechat_mp.reason, 'daily_max_reached');
      }
    }
    // 再叠加 2 次手动 confirm-live（一次 19:00 之前已被保底拦，这里再测 21:00 与 23:50）
    const m1 = await sched40164.runNow({ now: Date.parse(`${dateStr}T21:00:00+08:00`) });
    const m2 = await sched40164.runNow({ now: Date.parse(`${dateStr}T23:50:00+08:00`) });
    assert.equal(m1.channels.wechat_mp.status, 'deep_quota_exhausted');
    assert.equal(m2.channels.wechat_mp.status, 'deep_quota_exhausted');
    assert.equal(egoCallsBefore22, 3, '22:00 前最多降级 3 次');
    assert.equal(egoCalls40164, 4, '全天 ego-browser 总调用必须严格等于 4');
  } finally {
    await env.cleanup();
  }
});

// ============ §11.11 #3：深查隔离 taskSpace 零抢焦点（正常 / 超时 / 抛错） ============
test('§11.11 #3: deep script isolates in ego.taskSpace, zero focus calls, and calls task.finish({keep:[]}) on ok/timeout/error', async () => {
  const script = buildEgoDeepDetectScript(['douyin', 'zhihu', 'wechat_mp'], 'wb-pubdetect-test01');
  assert.equal(/\b(activate|bringToFront|focus)\b/.test(script), false, '深查脚本严禁出现抢焦点调用');
  assert.ok(script.includes('ego.taskSpace(SPACE_NAME)'));
  assert.ok(script.includes('await task.finish({ keep: [] })'));

  for (const scenario of ['ok', 'timeout', 'throw']) {
    let spaceCalledWith = null;
    let focusCalls = 0;
    let finishCalls = 0;
    let finishArg = null;
    const logs = [];

    let eventRound = 0;
    const mockPage = {
      activate() { focusCalls += 1; },
      bringToFront() { focusCalls += 1; },
      focus() { focusCalls += 1; },
      async cdp(method) {
        if (scenario === 'throw') throw new Error('simulated_cdp_crash');
        if (method === 'Network.getResponseBody') {
          return { body: JSON.stringify({ aweme_list: [] }), base64Encoded: false };
        }
        return {};
      },
      async events() {
        eventRound += 1;
        if (scenario === 'ok' && eventRound === 3) {
          return [
            {
              method: 'Network.responseReceived',
              params: {
                requestId: 'req_1',
                response: { url: 'https://creator.douyin.com/web/api/media/aweme/list', status: 200, mimeType: 'application/json' },
              },
            },
            { method: 'Network.loadingFinished', params: { requestId: 'req_1' } },
          ];
        }
        return [];
      },
      async goto() {
        if (scenario === 'timeout') throw new Error('Timeout 20000ms exceeded');
      },
      async url() { return 'https://creator.douyin.com/creator-micro/content/manage'; },
      async evaluate() { return ''; },
      async waitForTimeout() {},
    };

    const mockEgo = {
      async taskSpace(name) {
        spaceCalledWith = name;
        return {
          page() { return mockPage; },
          async finish(opts) {
            finishCalls += 1;
            finishArg = opts;
          },
        };
      },
    };

    const mockConsole = {
      log(msg) { logs.push(String(msg)); },
    };

    const runner = new AsyncFunction('ego', 'taskSpace', 'console', buildEgoDeepDetectScript(['douyin'], 'wb-pubdetect-iso'));
    await runner(mockEgo, mockEgo.taskSpace, mockConsole);

    assert.equal(spaceCalledWith, 'wb-pubdetect-iso', `${scenario}: 必须调用 ego.taskSpace("wb-pubdetect-...")`);
    assert.equal(focusCalls, 0, `${scenario}: 抢焦点方法调用次数必须为 0`);
    assert.equal(finishCalls, 1, `${scenario}: task.finish 必须精确调用 1 次`);
    assert.deepEqual(finishArg, { keep: [] }, `${scenario}: task.finish 必须传 { keep: [] }`);
    assert.ok(logs.some((l) => l.startsWith('WB_EGO_RESULT_JSON:')), `${scenario}: 必须输出 JSON 标记行`);
  }
});

// ============ §11.11 #4 & #5：休眠补跑 + 00:05 结算三分类互斥（slot_missed / unmatched_remote / overdue） ============
test('§11.11 #4 & #5: startup 23:59 catchup, slot_missed on no evening slots, and mutually exclusive 3-way settlement (C3)', async () => {
  const env = await createTestEnv();
  try {
    const { app } = env;
    app.ctx.cfg.publishDetect.deep.enabled = true;
    app.ctx.cfg.publishDetect.connectors.douyin = { ...(app.ctx.cfg.publishDetect.connectors.douyin || {}), deepEnabled: true };
    app.ctx.cfg.publishDetect.connectors.zhihu = { ...(app.ctx.cfg.publishDetect.connectors.zhihu || {}), deepEnabled: true };
    app.ctx.cfg.publishDetect.connectors.xiaohongshu = { ...(app.ctx.cfg.publishDetect.connectors.xiaohongshu || {}), deepEnabled: true };
    const yesterday = '2026-12-14';
    const settleNow = Date.parse('2026-12-15T00:05:00+08:00');
    const yMs = Date.parse(`${yesterday}T10:00:00+08:00`);

    // 1) 冻结时钟在 23:59 启动服务且当日 ran_deep_slots 为空 → 立即触发补跑
    app.ctx.db
      .prepare(
        `INSERT INTO works(id, ext_key, platform, line, title, status, status_raw, plan_date, compliance_level, version, created_by, created_at, updated_at)
         VALUES ('wk_catchup_dy', 'ext:catchup_dy', 'douyin', 'C', '2359休眠唤醒补跑视频', 'awaiting_publish', '草稿就绪', ?, 'green', 1, 'test', ?, ?)`
      )
      .run(yesterday, yMs, yMs);

    let catchupEgoCalls = 0;
    const schedCatchup = new PublishDetectScheduler(app.ctx, {
      egoRunner: async () => {
        catchupEgoCalls += 1;
        return {
          ok: true,
          exitCode: 0,
          stdout: 'WB_EGO_RESULT_JSON:{"ok":true,"channels":{"douyin":{"status":"ok","count":0}},"items":[]}\n',
          stderr: '',
        };
      },
      egoRunningCheck: async () => true,
    });
    const t2359 = await schedCatchup.tick(new Date(`${yesterday}T23:59:00+08:00`));
    assert.equal(t2359.ran, true, '23:59 启动且当日未跑过槽应立即补跑');
    assert.equal(t2359.catchup, true);
    assert.equal(catchupEgoCalls, 1);
    const stAfterCatchup = schedCatchup.getStatus();
    assert.ok(Array.isArray(stAfterCatchup.ran_deep_slots[yesterday]) && stAfterCatchup.ran_deep_slots[yesterday].length >= 1);

    // 2) 清空晚间槽位（仅保留白天 14:30），跑 00:05 结算 → slot_missed，overdueCount === 0
    app.ctx.db
      .prepare(
        `INSERT INTO workbench_kv(key, value_json, updated_at) VALUES ('publish_detect_state', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
      )
      .run(
        JSON.stringify({
          ran_light_slots: { [yesterday]: [{ slot: '14:30', at: yMs }] },
          ran_deep_slots: { [yesterday]: [{ slot: '14:30', at: yMs }] },
        }),
        settleNow
      );

    const sMissed = runDailySettlement(app.ctx, { targetDate: yesterday, now: settleNow });
    assert.equal(sMissed.overdueCount, 0);
    assert.equal(sMissed.slotMissedCount, 1);
    assert.equal(sMissed.slot_missed_works[0].id, 'wk_catchup_dy');
    assert.equal(sMissed.slot_missed_works[0].category, 'slot_missed');
    assert.ok(sMissed.slot_missed_works[0].category_label_zh.includes('通道未检出'));

    // 3) §11.11 #5 (C3)：混合三类同批结算（改标题未匹配 Dice≈0.50 + 真未发 + 未跑槽平台）
    const origTitle = '本地知识库免下载直读PDF与PPT全套实战教程';
    const renamedTitle = '本地知识库免下载直读PDF和PPT完全避坑指南';
    const d50 = bigramDice(normalizeDetectTitle(origTitle), normalizeDetectTitle(renamedTitle));
    assert.ok(d50 >= 0.4 && d50 < 0.65, `预期改标题 Dice 在 [0.40, 0.65)，实测 ${d50}`);

    // 准备 3 条昨日未发作品：
    // - wk_c3_xhs: 小红书（晚间深查槽已覆盖，且远端改标题产生 publish_detect_unmatched → unmatched_remote）
    // - wk_c3_zh:  知乎（晚间深查槽已覆盖，无 unmatched 审计 → overdue）
    // - wk_c3_bili: B站（轻查晚间槽未覆盖 → slot_missed）
    app.ctx.db.prepare('DELETE FROM works').run();
    app.ctx.db.prepare("DELETE FROM audit_logs WHERE action = 'publish_detect_unmatched'").run();
    const insW = app.ctx.db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, status_raw, plan_date, compliance_level, version, created_by, created_at, updated_at)
       VALUES (?, ?, ?, 'C', ?, 'awaiting_publish', '草稿就绪', ?, 'green', 1, 'test', ?, ?)`
    );
    insW.run('wk_c3_xhs', 'ext:c3_xhs', 'xhs_note', origTitle, yesterday, yMs, yMs);
    insW.run('wk_c3_zh', 'ext:c3_zh', 'zhihu_article', '真正没发布的知乎文章', yesterday, yMs, yMs);
    insW.run('wk_c3_bili', 'ext:c3_bili', 'bilibili', '轻查槽未跑的B站视频', yesterday, yMs, yMs);

    // 跑一次默认 l4Fallback=false 的匹配并写入 publish_detect_unmatched 审计
    const remRenamed = [
      {
        platform: 'xhs_note',
        title: renamedTitle,
        platform_ref: 'xhs_renamed_01',
        url: 'https://www.xiaohongshu.com/explore/xhs_renamed_01',
        published_at: Date.parse(`${yesterday}T21:10:00+08:00`),
      },
    ];
    const localXhs = [app.ctx.db.prepare("SELECT * FROM works WHERE id = 'wk_c3_xhs'").get()];
    const mRes = matchRemoteWorksToLocal(remRenamed, localXhs, {
      todayStr: yesterday,
      now: Date.parse(`${yesterday}T21:30:00+08:00`),
      l4Fallback: false,
    });
    assert.equal(mRes.matched.length, 0);
    assert.equal(mRes.unmatchedRemote.length, 1);
    applyMatchedPublications(app.ctx.db, app.ctx.cfg, mRes.matched, mRes.unmatchedRemote, {
      audit: app.ctx.audit,
      now: Date.parse(`${yesterday}T21:30:00+08:00`),
    });

    // 深查 21:30/23:40 槽已覆盖，轻查晚间槽故意缺席
    app.ctx.db
      .prepare(
        `INSERT INTO workbench_kv(key, value_json, updated_at) VALUES ('publish_detect_state', ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
      )
      .run(
        JSON.stringify({
          ran_light_slots: { [yesterday]: [{ slot: '18:00', at: yMs }] },
          ran_deep_slots: { [yesterday]: [{ slot: '21:30', at: yMs }, { slot: '23:40', at: yMs }] },
        }),
        settleNow
      );

    // 先测单独只有 wk_c3_xhs 时的 overdueCount === 0
    app.ctx.db.prepare("UPDATE works SET review_archived = 1 WHERE id IN ('wk_c3_zh', 'wk_c3_bili')").run();
    const sOnlyUnmatched = runDailySettlement(app.ctx, { targetDate: yesterday, now: settleNow });
    assert.equal(sOnlyUnmatched.overdueCount, 0);
    assert.equal(sOnlyUnmatched.unmatchedRemoteCount, 1);
    assert.equal(sOnlyUnmatched.unmatched_remote_works[0].category, 'unmatched_remote');
    assert.equal(sOnlyUnmatched.unmatched_remote_works[0].category_label_zh, '远端有稿但没匹配上');

    // 再恢复全部 3 条，断言三分类严格互斥且总数 === 3
    app.ctx.db.prepare("UPDATE works SET review_archived = 0 WHERE id IN ('wk_c3_zh', 'wk_c3_bili')").run();
    const sMix = runDailySettlement(app.ctx, { targetDate: yesterday, now: settleNow });
    assert.equal(sMix.overdueCount, 1);
    assert.equal(sMix.unmatchedRemoteCount, 1);
    assert.equal(sMix.slotMissedCount, 1);
    assert.equal(sMix.overdue_works[0].id, 'wk_c3_zh');
    assert.equal(sMix.unmatched_remote_works[0].id, 'wk_c3_xhs');
    assert.equal(sMix.slot_missed_works[0].id, 'wk_c3_bili');
    const allIds = new Set([
      ...sMix.overdue_works.map((x) => x.id),
      ...sMix.unmatched_remote_works.map((x) => x.id),
      ...sMix.slot_missed_works.map((x) => x.id),
    ]);
    assert.equal(allIds.size, 3, '三分类必须严格互斥且覆盖全部未发作品');
    const diskJson = JSON.parse(fs.readFileSync(sMix.file_path, 'utf8'));
    assert.equal(diskJson.unmatched_remote_count, 1);
    assert.equal(diskJson.slot_missed_count, 1);
    assert.equal(diskJson.overdue_count, 1);
  } finally {
    await env.cleanup();
  }
});

// ============ §11.11 #6, #7, #9：可达性区分、降级熔断、出站白名单 ============
test('§11.11 #6/#7/#9: ego_not_reachable vs ego_not_installed, no_mid/breakers/selector_stale, and outbound host whitelist', async () => {
  // #9 出站白名单
  await assert.rejects(() => defaultWhitelistedFetch('https://evil.example.com/api'), /Blocked outbound host/);
  await assert.rejects(() => defaultWhitelistedFetch('http://api.bilibili.com/x/web-interface/card?mid=1'), /Blocked outbound host/);
  await assert.rejects(() => defaultWhitelistedFetch('https://www.zhihu.com/api/v4/me'), /Blocked outbound host/);

  const env = await createTestEnv();
  const fakeCommonDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb2-fake-bin-'));
  try {
    const { app } = env;
    const fakeEgo = path.join(fakeCommonDir, process.platform === 'win32' ? 'ego-browser.cmd' : 'ego-browser');
    const emptyPathDir = path.join(fakeCommonDir, 'empty-path');
    fs.mkdirSync(emptyPathDir, { recursive: true });
    fs.writeFileSync(fakeEgo, process.platform === 'win32' ? '@echo ok\r\n' : '#!/bin/sh\necho ok\n', { mode: 0o755 });
    if (process.platform !== 'win32') fs.chmodSync(fakeEgo, 0o755);

    // #6：PATH 仅有空目录，egoBrowserBin 置空，假常见目录存在 ego-browser → ego_not_reachable
    app.ctx.cfg.publishDetect.deep.egoBrowserBin = '';
    app.ctx.cfg.publish_detect.ego_browser_bin = '';
    const notReachable = await detectDeepViaEgo(app.ctx.db, app.ctx.cfg, ['douyin'], {
      resolveOpts: { platform: process.platform, envPath: emptyPathDir, commonDirs: [fakeCommonDir] },
      egoRunningCheck: async () => true,
      egoRunner: async () => ({ ok: true, stdout: '', stderr: '' }),
    });
    assert.equal(notReachable.skipped, 'ego_not_reachable');
    assert.equal(notReachable.channels.douyin.status, 'ego_not_reachable');

    // 假常见目录也没有 → ego_not_installed
    const notInstalled = await detectDeepViaEgo(app.ctx.db, app.ctx.cfg, ['douyin'], {
      resolveOpts: { platform: process.platform, envPath: emptyPathDir, commonDirs: [path.join(fakeCommonDir, 'empty')] },
      egoRunningCheck: async () => true,
      egoRunner: async () => ({ ok: true, stdout: '', stderr: '' }),
    });
    assert.equal(notInstalled.skipped, 'ego_not_installed');

    // 填入 egoBrowserBin 绝对路径 → 可用并执行 egoRunner
    app.ctx.cfg.publishDetect.deep.egoBrowserBin = fakeEgo;
    let called = false;
    const reachable = await detectDeepViaEgo(app.ctx.db, app.ctx.cfg, ['douyin'], {
      resolveOpts: { platform: process.platform, envPath: emptyPathDir, commonDirs: [fakeCommonDir] },
      egoRunningCheck: async () => true,
      egoRunner: async (bin) => {
        called = true;
        assert.equal(bin, fakeEgo);
        return { ok: true, stdout: 'WB_EGO_RESULT_JSON:{"ok":true,"channels":{"douyin":{"status":"ok","count":0}},"items":[]}\n', stderr: '' };
      },
    });
    assert.equal(called, true);
    assert.equal(reachable.channels.douyin.status, 'ok');

    // #7：无 mid 且零历史 B站作品 → no_mid；无凭证且 deep 关闭 → no_credentials
    const today = todayShanghai();
    const now = Date.now();
    app.ctx.cfg.publishDetect.deep.enabled = false;
    app.ctx.cfg.publishDetect.connectors.bilibili.mid = '';
    app.ctx.db
      .prepare(
        `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, compliance_level, version, created_by, created_at, updated_at)
         VALUES ('wk_nomid', 'ext:nomid', 'bilibili', 'C', '无mid测试', 'ready', ?, 'green', 1, 'test', ?, ?),
                ('wk_nocred', 'ext:nocred', 'wechat_mp', 'B', '无凭据测试', 'ready', ?, 'green', 1, 'test', ?, ?)`
      )
      .run(today, now, now, today, now, now);

    const sched = new PublishDetectScheduler(app.ctx, {
      fetchFn: async () => { throw new Error('should not call HTTP'); },
    });
    const res = await sched.runDetectRound({ mode: 'light', now });
    assert.equal(res.channels.bilibili.status, 'no_mid');
    assert.equal(res.channels.wechat_mp.status, 'no_credentials');
  } finally {
    fs.rmSync(fakeCommonDir, { recursive: true, force: true });
    await env.cleanup();
  }
});

// ============ §11.11 #10：租约互斥 + 21:50 保底拦截 + 23:40 末班执行 + 22:10 解锁 ============
test('§11.11 #10: lease conflict message, 21:50 reserved_for_night_slot blocks fallback & manual while preserving 23:40, and 22:10 unlocks', async () => {
  const env = await createTestEnv();
  try {
    const { app, tmpDir } = env;
    const secFile = makeWechatSecret(tmpDir);
    app.ctx.cfg.publish_detect.wechat_secret_file = secFile;
    app.ctx.cfg.publishDetect.connectors.wechat_mp.secretFile = secFile;
    app.ctx.cfg.publishDetect.deep.enabled = true;

    const d = '2026-12-14';
    const baseMs = Date.parse(`${d}T10:00:00+08:00`);
    const ins = app.ctx.db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, status_raw, plan_date, compliance_level, version, created_by, created_at, updated_at)
       VALUES (?, ?, ?, 'C', ?, 'awaiting_publish', '草稿就绪', ?, 'green', 1, 'test', ?, ?)`
    );
    ins.run('wk_q_dy', 'ext:q_dy', 'douyin', '配额闸门抖音稿', d, baseMs, baseMs);
    ins.run('wk_q_mp', 'ext:q_mp', 'wechat_mp', '配额闸门公众号稿', d, baseMs, baseMs);

    let egoCalls = 0;
    const sched = new PublishDetectScheduler(app.ctx, {
      fetchFn: async () => makeJsonResp({ errcode: 40164, errmsg: 'invalid ip' }),
      egoRunner: async () => {
        egoCalls += 1;
        return {
          ok: true,
          exitCode: 0,
          stdout: 'WB_EGO_RESULT_JSON:{"ok":true,"channels":{"douyin":{"status":"ok","count":0},"wechat_mp":{"status":"ok","count":0}},"items":[]}\n',
          stderr: '',
        };
      },
      egoRunningCheck: async () => true,
    });

    // 租约冲突返回中文提示且不重入
    assert.equal(acquirePublishDetectLease(app.ctx.db, { owner: 'busy_job', now: baseMs }), true);
    const held = await sched.runNow({ now: baseMs });
    assert.equal(held.skipped, 'lease_held');
    assert.equal(held.summary_zh, '正在检测中，请稍候片刻再试');
    releasePublishDetectLease(app.ctx.db);

    // 跑完 14:30 / 18:30 / 21:30 三个深查槽（已用 3/4）
    for (const hhmm of ['14:30', '18:30', '21:30']) {
      const r = await sched.runDetectRound({ mode: 'deep', trigger: 'schedule', now: Date.parse(`${d}T${hhmm}:00+08:00`) });
      assert.equal(r.ok, true);
    }
    assert.equal(egoCalls, 3);

    // 21:50 触发公众号 40164 轻查自动降级 → 被保底闸门拦下
    const fb2150 = await sched.runDetectRound({ mode: 'light', trigger: 'schedule', now: Date.parse(`${d}T21:50:00+08:00`) });
    assert.equal(fb2150.channels.wechat_mp.status, 'deep_quota_exhausted');
    assert.equal(fb2150.channels.wechat_mp.reason, 'reserved_for_night_slot');
    assert.equal(egoCalls, 3, '21:50 自动降级不得消耗末班保底配额');

    // 21:50 手动 confirm-live → 同样被保底闸门拦下
    const man2150 = await sched.runNow({ now: Date.parse(`${d}T21:50:30+08:00`) });
    assert.equal(man2150.deep_quota_exhausted.reason, 'reserved_for_night_slot');
    assert.equal(egoCalls, 3, '21:50 手动确认不得消耗末班保底配额');

    // 23:40 末班定时深查槽 → 成功拿到第 4 次并执行
    const slot2340 = await sched.runDetectRound({ mode: 'deep', trigger: 'schedule', now: Date.parse(`${d}T23:40:00+08:00`) });
    assert.equal(slot2340.deep_quota_exhausted, undefined);
    assert.equal(egoCalls, 4, '23:40 末班槽必须获得第 4 次保底配额并执行');

    // 场景 B：22:10（当日已用 3/4）→ 保底锁已放开，手动 confirm-live 第 4 次正常执行
    const d2 = '2026-12-15';
    const d2Ms = Date.parse(`${d2}T10:00:00+08:00`);
    app.ctx.db.prepare('UPDATE works SET plan_date = ?').run(d2);
    egoCalls = 0;
    for (const hhmm of ['14:30', '18:30', '21:30']) {
      await sched.runDetectRound({ mode: 'deep', trigger: 'schedule', now: Date.parse(`${d2}T${hhmm}:00+08:00`) });
    }
    assert.equal(egoCalls, 3);
    const man2210 = await sched.runNow({ now: Date.parse(`${d2}T22:10:00+08:00`) });
    assert.equal(man2210.deep_quota_exhausted, undefined);
    assert.equal(egoCalls, 4, '22:00 后保底锁放开，22:10 手动确认可消耗第 4 次');
  } finally {
    await env.cleanup();
  }
});

// ============ §11.11 #11：二次编辑窗口 + P2-9 远端连续 2 次缺失仅记审计 ============
test('§11.11 #11: edit window NULL safe, and 2 consecutive remote misses log edit_window_remote_missing without mutating work status', async () => {
  const env = await createTestEnv();
  try {
    const { app } = env;
    const today = todayShanghai();
    const now = Date.now();
    app.ctx.cfg.publishDetect.connectors.bilibili ??= { enabled: true };
    app.ctx.cfg.publishDetect.connectors.bilibili.mid = '12345678';

    // 插入 1 条处于 editable 窗口的 B站已发作品 + 1 条 1.x 迁移 edit_window_state=NULL 已发红灯作品 + 1 条今日待发触发轻查
    const ins = app.ctx.db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, status_raw, compliance_level, edit_window_state, review_archived, plan_date, published_at, url, platform_ref, version, created_by, created_at, updated_at)
       VALUES (?, ?, 'bilibili', 'C', ?, ?, '已发布', ?, ?, 0, ?, ?, ?, ?, 1, 'test', ?, ?)`
    );
    ins.run('wk_ed_miss', 'ext:ed_miss', '窗口内疑似下架视频', 'published', 'red', 'editable', today, now - 3600_000, 'https://www.bilibili.com/video/BV1Missing001/', 'BV1Missing001', now, now);
    ins.run('wk_v1_null', 'ext:v1_null', '1.x迁移无窗口字段作品', 'published', 'green', 'none', today, now - 5 * 86400_000, 'https://www.bilibili.com/video/BV1OldLegacy1/', 'BV1OldLegacy1', now, now);
    ins.run('wk_bili_wait', 'ext:bili_wait', '今日待发B站视频', 'awaiting_publish', 'green', 'none', today, null, null, null, now, now);

    const sched = new PublishDetectScheduler(app.ctx, {
      fetchFn: async (u) => {
        if (String(u).includes('/card')) return makeJsonResp({ code: 0, data: { archive_count: 1 } });
        return makeJsonResp({
          code: 0,
          data: {
            media_list: [
              { bv_id: 'BV1OtherLive9', title: '别的正常在架视频', pubtime: Math.floor((now - 600_000) / 1000) },
            ],
          },
        });
      },
    });

    // 第 1 次缺失：不写审计
    await sched.runDetectRound({ mode: 'light', now });
    assert.equal(
      app.ctx.db.prepare("SELECT COUNT(*) AS c FROM audit_logs WHERE action = 'edit_window_remote_missing' AND target_id = 'wk_ed_miss'").get().c,
      0
    );

    // 第 2 次连续缺失：写 edit_window_remote_missing，但作品 status/edit_window_state 保持不变
    await sched.runDetectRound({ mode: 'light', now: now + 60_000 });
    assert.equal(
      app.ctx.db.prepare("SELECT COUNT(*) AS c FROM audit_logs WHERE action = 'edit_window_remote_missing' AND target_id = 'wk_ed_miss'").get().c,
      1
    );
    const afterMiss = app.ctx.db.prepare('SELECT status, edit_window_state, review_archived FROM works WHERE id = ?').get('wk_ed_miss');
    assert.equal(afterMiss.status, 'published', '远端缺失绝不自动回退作品状态');
    assert.equal(afterMiss.edit_window_state, 'editable', '远端缺失绝不自动关闭编辑窗口');
    assert.equal(Number(afterMiss.review_archived), 0);

    const v1After = app.ctx.db.prepare('SELECT review_archived FROM works WHERE id = ?').get('wk_v1_null');
    assert.equal(Number(v1After.review_archived), 0, '1.x 迁移来的 NULL 不得被误归档');
  } finally {
    await env.cleanup();
  }
});

// ============ §14.6 派单接口单测（双条精准派单、幂等、409、双鉴权、缺角色降级） ============
test('§14.6: production-queue suggested_assignee + dispatch idempotency + 409 WORK_NOT_IN_IDEA + dual auth + missing-role degradation', async () => {
  const env = await createTestEnv();
  try {
    const { app, port, keys } = env;
    const admin = await loginRole(port, keys.adminKey);
    const today = todayShanghai();
    const now = Date.now();

    const idZh = `wk_${ulid()}`;
    const idMp = `wk_${ulid()}`;
    const idDy = `wk_${ulid()}`;
    const ins = app.ctx.db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, compliance_level, version, created_by, created_at, updated_at)
       VALUES (?, ?, ?, 'B', ?, 'idea', ?, 'green', 1, 'test', ?, ?)`
    );
    ins.run(idZh, 'ext:d_zh', 'zhihu_answer', '知乎待派选题', today, now, now);
    ins.run(idMp, 'ext:d_mp', 'wechat_mp', '公众号待派选题', today, now, now);
    ins.run(idDy, 'ext:d_dy', 'douyin', '抖音缺角色选题', today, now, now);

    // 查未派队列，断言每条带 suggested_assignee
    const botHeaders = { Authorization: `Bearer ${keys.botKey}`, 'X-Bot-Name': 'shiyi' };
    const q1 = await httpRequest({
      port,
      method: 'GET',
      path: '/api/works/production-queue?undispatched=1',
      headers: botHeaders,
    });
    assert.equal(q1.status, 200);
    const itemsMap = new Map(q1.json.items.map((x) => [x.id, x]));
    assert.equal(itemsMap.get(idZh).suggested_assignee, '🎯知乎增长');
    assert.equal(itemsMap.get(idMp).suggested_assignee, '📝爆款文案');
    assert.equal(itemsMap.get(idDy).suggested_assignee, '🎬视频剪辑');

    // 未鉴权返回 401
    const unauth = await httpRequest({ port, method: 'POST', path: `/api/works/${idZh}/dispatch`, body: { to: '🎯知乎增长' } });
    assert.equal(unauth.status, 401);

    // 模拟可用 Bot 名单缺少 🎬视频剪辑 → 只派存在的两个，抖音留在未派队列零报错
    const activeBots = new Set(['🎯知乎增长', '📝爆款文案']);
    // 1) Bot Bearer 派知乎
    assert.ok(activeBots.has(itemsMap.get(idZh).suggested_assignee));
    const dZh = await httpRequest({
      port,
      method: 'POST',
      path: `/api/works/${idZh}/dispatch`,
      headers: botHeaders,
      body: { to: '🎯知乎增长' },
    });
    assert.equal(dZh.status, 200);
    assert.equal(dZh.json.ok, true);
    assert.equal(dZh.json.alreadyDispatched, false);
    assert.equal(dZh.json.dispatched_to, '🎯知乎增长');
    const origTs = dZh.json.dispatched_at;

    // 2) Cookie + CSRF 派公众号
    assert.ok(activeBots.has(itemsMap.get(idMp).suggested_assignee));
    const dMp = await httpRequest({
      port,
      method: 'POST',
      path: `/api/works/${idMp}/dispatch`,
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
      body: { to: '📝爆款文案' },
    });
    assert.equal(dMp.status, 200);
    assert.equal(dMp.json.dispatched_to, '📝爆款文案');

    // 3) 重复派单严格幂等不覆盖
    const dZhDup = await httpRequest({
      port,
      method: 'POST',
      path: `/api/works/${idZh}/dispatch`,
      headers: botHeaders,
      body: { to: '其他Bot' },
    });
    assert.equal(dZhDup.status, 200);
    assert.equal(dZhDup.json.alreadyDispatched, true);
    assert.equal(dZhDup.json.dispatched_to, '🎯知乎增长');
    assert.equal(dZhDup.json.dispatched_at, origTs);

    // 4) 推进 drafting 后派单返回 409 WORK_NOT_IN_IDEA
    const patchRes = await httpRequest({
      port,
      method: 'PATCH',
      path: `/api/works/${idZh}`,
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf, 'If-Match': `"${dZh.json.work.version}"` },
      body: { status: 'drafting' },
    });
    assert.equal(patchRes.status, 200);
    const dDrafting = await httpRequest({
      port,
      method: 'POST',
      path: `/api/works/${idZh}/dispatch`,
      headers: botHeaders,
      body: { to: '🎯知乎增长' },
    });
    assert.equal(dDrafting.status, 409);
    assert.equal(dDrafting.json.error.code, 'WORK_NOT_IN_IDEA');

    // 5) 缺角色的抖音仍留在 ?undispatched=1
    const q2 = await httpRequest({
      port,
      method: 'GET',
      path: '/api/works/production-queue?undispatched=1',
      headers: botHeaders,
    });
    assert.equal(q2.json.items.length, 1);
    assert.equal(q2.json.items[0].id, idDy);
    assert.equal(q2.json.items[0].dispatched_at, null);
  } finally {
    await env.cleanup();
  }
});

// ============ §15.1 / §15.3 / §15.4：章节精确边界 + 零技术词 + short_title_zh + cover_portrait_path ============
test('§15.4 CHAPTERS exact boundaries (59.9s pass, 60.0s warn, null warn, channels exempt, zero tech terms) + §15.1/§15.3 APIs', async () => {
  assert.equal(RULE_LABELS.CHAPTERS, '视频章节（时间戳）');
  const tmpCh = fs.mkdtempSync(path.join(os.tmpdir(), 'wb2-ch-'));
  try {
    const dummyMp4 = path.join(tmpCh, 'demo.mp4');
    fs.writeFileSync(dummyMp4, Buffer.from('00000018667479706d703432', 'hex'));
    const baseCfg = { asset_root: tmpCh, asset_dirs: [], ffprobe: '' };
    const mkProbe = (dur) => async () => (dur === null ? null : { width: 1080, height: 1920, duration: dur });

    // 1) 59.9s 无章节 → 免检 pass
    const r59 = await runComplianceCheck(
      { id: 'w59', platform: 'douyin', line: 'C', title: '测试短视频标题足够长不会报短标题', status: 'ready', video_path: 'demo.mp4' },
      baseCfg,
      { probeVideoFn: mkProbe(59.9) }
    );
    const c59 = r59.result.checklist.find((h) => h.item === 'CHAPTERS');
    assert.equal(c59.status, 'pass');

    // 2) 60.0s 无章节 → warn 且规则中文名为「视频章节（时间戳）」
    const r60 = await runComplianceCheck(
      { id: 'w60', platform: 'douyin', line: 'C', title: '测试短视频标题足够长不会报短标题', status: 'ready', video_path: 'demo.mp4' },
      baseCfg,
      { probeVideoFn: mkProbe(60.0) }
    );
    const c60 = r60.result.checklist.find((h) => h.item === 'CHAPTERS');
    assert.equal(c60.status, 'warn');

    // 3) duration=null 无章节 → warn 不豁免
    const rNull = await runComplianceCheck(
      { id: 'wnull', platform: 'douyin', line: 'C', title: '测试短视频标题足够长不会报短标题', status: 'ready', video_path: 'demo.mp4' },
      baseCfg,
      { probeVideoFn: mkProbe(null) }
    );
    const cNull = rNull.result.checklist.find((h) => h.item === 'CHAPTERS');
    assert.equal(cNull.status, 'warn');

    // 4) 视频号（chapters.supported: false）180s 和 null 均免检
    for (const dur of [180, null]) {
      const rCh = await runComplianceCheck(
        { id: `wch_${dur}`, platform: 'channels', line: 'C', title: '视频号测试标题足够长', short_title: '六字以上的短标题', status: 'ready', video_path: 'demo.mp4' },
        baseCfg,
        { probeVideoFn: mkProbe(dur) }
      );
      const cCh = rCh.result.checklist.find((h) => h.item === 'CHAPTERS');
      assert.equal(cCh.status, 'pass', `视频号 duration=${dur} 必须免检`);
    }

    // 5) 遍历章节检查所有错误分支，严禁出现 native-chapters.json / start_seconds
    const cases = [
      { content: '{invalid json', dur: 120 },
      { content: JSON.stringify({ other: { chapters: [] } }), dur: 120 },
      { content: JSON.stringify({ douyin: { chapters: [{ start_seconds: 5, end_seconds: 30, title: '开场' }] } }), dur: 120 },
      { content: JSON.stringify({ douyin: { chapters: [{ start_seconds: 0, end_seconds: 30, title: '开场' }, { start_seconds: 20, end_seconds: 60, title: '倒退' }] } }), dur: 120 },
      { content: JSON.stringify({ douyin: { chapters: [{ start_seconds: 0, end_seconds: 30, title: '超过十二个字的超长抖音章节标题测试' }] } }), dur: 120 },
      { content: JSON.stringify({ douyin: { chapters: [{ start_seconds: 0, end_seconds: 200, title: '超时' }] } }), dur: 120 },
    ];
    const allTexts = [RULE_LABELS.CHAPTERS, c59.detail, c60.detail, cNull.detail];
    for (let i = 0; i < cases.length; i += 1) {
      const relName = `c_${i}.json`;
      fs.writeFileSync(path.join(tmpCh, relName), cases[i].content, 'utf8');
      const res = await runComplianceCheck(
        { id: `wc_${i}`, platform: 'douyin', line: 'C', title: '测试标题足够长', status: 'ready', video_path: 'demo.mp4', native_chapters_path: relName },
        baseCfg,
        { probeVideoFn: mkProbe(cases[i].dur) }
      );
      const hit = res.result.checklist.find((h) => h.item === 'CHAPTERS');
      assert.ok(hit);
      allTexts.push(hit.detail || '');
    }
    for (const txt of allTexts) {
      assert.equal(/native-chapters\.json|start_seconds/i.test(txt), false, `禁止技术词出现在用户文案中: ${txt}`);
    }
  } finally {
    fs.rmSync(tmpCh, { recursive: true, force: true });
  }

  // 6) §15.3 short_title_zh + §15.1 cover_portrait_path 接口透传
  const attn = buildAttention({
    draftReadyWorks: [{ id: 'w1', status: 'awaiting_publish', compliance_level: 'green', title: '测试就绪草稿' }],
  });
  assert.ok(attn.human.length >= 1);
  assert.equal(attn.human[0].short_title_zh, '草稿就绪，待确认发布');
  assert.ok([...`${attn.human.length}项待处理·${attn.human[0].short_title_zh}`].length <= 18);

  const env = await createTestEnv();
  try {
    const { port, keys, tmpDir, cfg } = env;
    const admin = await loginRole(port, keys.adminKey);
    const today = todayShanghai();
    const assetRoot = path.join(tmpDir, 'assets');
    const posterDir = path.join(assetRoot, '视觉海报');
    fs.mkdirSync(posterDir, { recursive: true });
    const tinyPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64'
    );
    fs.writeFileSync(path.join(posterDir, 'wechat-wide.png'), tinyPng);
    fs.writeFileSync(path.join(posterDir, 'wechat-portrait.png'), tinyPng);
    cfg.asset_root = assetRoot;

    const up = await httpRequest({
      port,
      method: 'POST',
      path: '/api/bot/works',
      headers: {
        Authorization: `Bearer ${keys.botKey}`,
        'X-Bot-Name': 'shiyi',
        'Idempotency-Key': `idem_${ulid()}`,
      },
      body: {
        ext_key: 'ext:dual_cover_1',
        platform: 'wechat_mp',
        line: 'B',
        title: '双封面接口透传验证',
        plan_date: today,
        status: 'ready',
        cover_path: '视觉海报/wechat-wide.png',
        cover_portrait_path: '视觉海报/wechat-portrait.png',
      },
    });
    assert.ok(up.status === 200 || up.status === 201);
    assert.equal(up.json.work.cover_portrait_path, '视觉海报/wechat-portrait.png');

    const listRes = await httpRequest({ port, method: 'GET', path: '/api/works', headers: { Cookie: admin.cookie } });
    assert.equal(listRes.status, 200);
    const found = listRes.json.items.find((w) => w.ext_key === 'ext:dual_cover_1');
    assert.equal(found.cover_portrait_path, '视觉海报/wechat-portrait.png');

    const detailRes = await httpRequest({
      port,
      method: 'GET',
      path: `/api/works/${up.json.work.id}`,
      headers: { Cookie: admin.cookie },
    });
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.json.work.cover_portrait_path, '视觉海报/wechat-portrait.png');

    const ovRes = await httpRequest({ port, method: 'GET', path: '/api/overview', headers: { Cookie: admin.cookie } });
    assert.equal(ovRes.status, 200);
    assert.ok((ovRes.json.hero_work_ids || []).includes(up.json.work.id), '双封面作品必须入选总览 Hero');
  } finally {
    await env.cleanup();
  }
});
