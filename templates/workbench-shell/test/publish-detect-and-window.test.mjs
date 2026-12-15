import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import { ALLOWED_TRANSITIONS, assertTransition } from '../src/lib/state-machine.mjs';
import { importLedger } from '../src/importers/ledger.mjs';
import { readEditWindowDays } from '../src/config.mjs';
import {
  PUBLISHED_RED_ARCHIVE_NOTE,
  autoArchivePublishedRedWork,
  reconcilePublishedRedWorks,
} from '../src/api/works.mjs';
import {
  DEEP_PLATFORM_FAMILIES,
  PublishDetectScheduler,
  acquirePublishDetectLease,
  buildEgoDeepDetectScript,
  isPlatformBreakerOpen,
  matchRemoteWorksToLocal,
  normalizeDetectTitle,
  releasePublishDetectLease,
  runDailySettlement,
  splitWechatMultiTitles,
} from '../src/lib/publish-detect.mjs';
import { todayShanghai } from '../src/lib/time.mjs';

import { readAllFrontendJs, readAllFrontendCss, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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

test('W197-1 state-machine allows ready->published and published/restricted->ready/awaiting_publish while blocking illegal jumps', () => {
  assert.doesNotThrow(() => assertTransition('ready', 'published'));
  assert.doesNotThrow(() => assertTransition('awaiting_publish', 'published'));
  assert.doesNotThrow(() => assertTransition('scheduled', 'published'));
  assert.doesNotThrow(() => assertTransition('published', 'ready'));
  assert.doesNotThrow(() => assertTransition('published', 'awaiting_publish'));
  assert.doesNotThrow(() => assertTransition('published', 'restricted'));
  assert.doesNotThrow(() => assertTransition('restricted', 'ready'));
  assert.doesNotThrow(() => assertTransition('restricted', 'awaiting_publish'));
  assert.ok(ALLOWED_TRANSITIONS.ready.has('published'));
  assert.ok(ALLOWED_TRANSITIONS.published.has('ready'));

  assert.throws(() => assertTransition('idea', 'published'), (err) => err.code === 'INVALID_TRANSITION' && err.status === 409);
  assert.throws(() => assertTransition('drafting', 'published'), (err) => err.code === 'INVALID_TRANSITION' && err.status === 409);
});

test('W197-2 ledger re-import one-way protection: published works never downgrade and status_raw + exact published_at stay intact', async () => {
  const env = await createTestEnv();
  try {
    const { app, tmpDir, cfg } = env;
    const ledgerPath = path.join(tmpDir, 'old-ledger.md');
    const makeLedger = (statusText, noteText) =>
      [
        '# 发布台账',
        '',
        '| 日期 | 平台 | 变现线 | 标题 | 本地素材路径 | 状态 | 备注 |',
        '|---|---|---|---|---|---|---|',
        `| 2026-12-14 | B站 | C端 | 300G资料别再人肉翻了！用MCP免下载直读PDF和PPT实机演示 |  | ${statusText} | ${noteText} |`,
        '',
      ].join('\n');

    fs.writeFileSync(ledgerPath, makeLedger('草稿就绪', '预填完成'), 'utf8');
    const r1 = importLedger(app.ctx.db, cfg, { sourcePath: ledgerPath });
    assert.equal(r1.created, 1);

    const row = app.ctx.db.prepare("SELECT * FROM works WHERE platform = 'bilibili'").get();
    assert.equal(row.status, 'awaiting_publish');

    // 模拟自动回填（故意不改 ledger_cells_json.overridden，验证仅靠单向保护就能防回滚）
    const exactPubAt = Date.parse('2026-12-14T19:51:12+08:00');
    app.ctx.db
      .prepare(
        `UPDATE works
            SET status = 'published',
                status_raw = '已发布（自动确认）',
                published_at = ?,
                url = 'https://www.bilibili.com/video/BV1L6ywzfE5z/',
                platform_ref = 'BV1L6ywzfE5z'
          WHERE id = ?`
      )
      .run(exactPubAt, row.id);

    // 用旧台账（仍是「草稿就绪」但备注变化）重导
    fs.writeFileSync(ledgerPath, makeLedger('草稿就绪', '预填完成·补充说明'), 'utf8');
    importLedger(app.ctx.db, cfg, { sourcePath: ledgerPath });

    const after = app.ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(row.id);
    assert.equal(after.status, 'published', '已发布作品绝不能被旧台账降级回 awaiting_publish');
    assert.equal(after.status_raw, '已发布（自动确认）', '已有 status_raw 不得被旧台账覆写');
    assert.equal(Number(after.published_at), exactPubAt, '精确 published_at 不得丢失');
    const cells = JSON.parse(after.ledger_cells_json);
    assert.ok(cells.overridden.includes('status'), '单向保护应顺带将 status 记入 overridden');

    // 即使台账之后改成无精确时刻的「已发布」，也不能用 00:00 覆盖已有的精确秒级 published_at
    fs.writeFileSync(ledgerPath, makeLedger('已发布', '已上线'), 'utf8');
    importLedger(app.ctx.db, cfg, { sourcePath: ledgerPath });
    const after2 = app.ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(row.id);
    assert.equal(Number(after2.published_at), exactPubAt, '台账无具体时刻时不得覆盖精确 published_at');
  } finally {
    await env.cleanup();
  }
});

test('W197-3 3-day edit window: freshly published red enters editable without archiving; 4-day-old red expires and archives', async () => {
  const env = await createTestEnv();
  try {
    const { app } = env;
    assert.equal(readEditWindowDays(app.ctx.cfg), 3, '默认二次编辑窗口必须为 3 天');
    assert.equal(readEditWindowDays({ edit_window_days: 5 }), 5, '配置项 edit_window_days 应生效');

    const now = Date.parse('2026-12-14T21:00:00+08:00');
    const ins = app.ctx.db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, compliance_level, plan_date, published_at, version, created_by, created_at, updated_at)
       VALUES (?, ?, 'xhs_video', 'B', ?, 'published', 'red', '2026-12-14', ?, 1, 'test', ?, ?)`
    );
    ins.run('wk_edit_win_01', 'ext:edit_win_01', '刚上线红灯测试视频', now - 2 * 3600 * 1000, now, now);

    // 1. 上线 2 小时（窗口内）：不归档、置 editable
    const archived1 = autoArchivePublishedRedWork(app.ctx.db, 'wk_edit_win_01', {
      audit: app.ctx.audit,
      cfg: app.ctx.cfg,
      now,
    });
    assert.equal(archived1, false);
    const w1 = app.ctx.db.prepare('SELECT * FROM works WHERE id = ?').get('wk_edit_win_01');
    assert.equal(Number(w1.review_archived), 0);
    assert.equal(w1.edit_window_state, 'editable');

    const openAudit = app.ctx.db
      .prepare("SELECT * FROM audit_logs WHERE action = 'work_edit_window_open' AND target_id = 'wk_edit_win_01'")
      .get();
    assert.ok(openAudit, '首次进入可编辑窗口应记审计');

    // 2. 把 published_at 改成 4 天前 → reconcile 自动转 expired 并归档留档
    const fourDaysAgo = now - 4 * 24 * 3600 * 1000;
    app.ctx.db.prepare('UPDATE works SET published_at = ? WHERE id = ?').run(fourDaysAgo, 'wk_edit_win_01');

    const rec = reconcilePublishedRedWorks(app.ctx.db, {
      audit: app.ctx.audit,
      cfg: app.ctx.cfg,
      now,
    });
    assert.equal(rec.archived, 1);
    const w2 = app.ctx.db.prepare('SELECT * FROM works WHERE id = ?').get('wk_edit_win_01');
    assert.equal(Number(w2.review_archived), 1);
    assert.equal(w2.edit_window_state, 'expired');
    assert.equal(w2.review_note, PUBLISHED_RED_ARCHIVE_NOTE);
    assert.ok(w2.review_note.includes('二次编辑窗口'), '归档备注必须说明二次编辑窗口到期');
  } finally {
    await env.cleanup();
  }
});

test('W197-4 matching algorithm handles L1 question_id, L2 normalized/multi-entry WeChat, L3 Dice, L4 single-day, and rejects unrelated', () => {
  const now = Date.parse('2026-12-14T21:00:00+08:00');
  const today = '2026-12-14';

  assert.equal(
    normalizeDetectTitle('如何用 AI 工具辅助备课？（`question/620456112`）', 'zhihu_answer'),
    '如何用ai工具辅助备课'
  );
  assert.equal(
    normalizeDetectTitle('【实测】300页PDF别拖网页AI #AI工具 #效率', 'douyin'),
    '300页pdf别拖网页ai'
  );
  assert.deepEqual(splitWechatMultiTitles('头条：教培交付踩坑 / 次条：256G资料整理'), [
    '教培交付踩坑',
    '256G资料整理',
  ]);

  const candidates = [
    {
      id: 'w_zh',
      platform: 'zhihu_answer',
      title: '如何用 AI 工具来辅助老师备课？（`question/620456112`）',
      zhihu_question_id: '620456112',
      plan_date: today,
    },
    {
      id: 'w_wx',
      platform: 'wechat_mp',
      title: '头条：199的课上线三天被9.9倒卖复盘 / 次条：256G电脑囤满资料避坑清单',
      plan_date: today,
    },
    {
      id: 'w_dy',
      platform: 'douyin',
      title: '300页PDF别再拖进网页AI了，免下载3秒标页码',
      plan_date: today,
    },
    {
      id: 'w_ch',
      platform: 'channels',
      title: '完整标题',
      short_title: '卖课防盗省八成流量费',
      plan_date: today,
    },
  ];

  const remotes = [
    {
      platform: 'zhihu_answer',
      title: '完全不同的前端展示标题',
      question_id: '620456112',
      platform_ref: '211600001',
      url: 'https://www.zhihu.com/question/620456112/answer/211600001',
      published_at: now - 3600 * 1000,
    },
    {
      platform: 'wechat_mp',
      title: '199的课上线三天被9.9倒卖复盘',
      sub_titles: ['199的课上线三天被9.9倒卖复盘', '256G电脑囤满资料避坑清单'],
      url: 'http://mp.weixin.qq.com/s/testMulti01',
      platform_ref: 'art_001',
      published_at: now - 1800 * 1000,
    },
    {
      platform: 'douyin',
      title: '300页PDF别拖进网页AI了，免下载3秒直标页码 #AI神器 #效率',
      url: 'https://www.douyin.com/video/74480011223344',
      platform_ref: '74480011223344',
      published_at: now - 900 * 1000,
    },
    {
      platform: 'channels',
      title: '今天随手拍晚霞风景完全无关',
      url: null,
      platform_ref: 'obj_unrelated',
      published_at: now - 600 * 1000,
    },
  ];

  const { matched, unmatchedRemote } = matchRemoteWorksToLocal(remotes, candidates, { todayStr: today, now });
  const byId = new Map(matched.map((m) => [m.work.id, m]));
  assert.equal(byId.get('w_zh')?.level, 'L1_ID');
  assert.equal(byId.get('w_wx')?.level, 'L2_EXACT');
  assert.ok(['L2_EXACT', 'L2_CONTAINS', 'L3_DICE'].includes(byId.get('w_dy')?.level));
  assert.equal(byId.has('w_ch'), false, '完全无关的作品不得触发 L4 误匹配');
  assert.equal(unmatchedRemote.length, 1);
  assert.equal(unmatchedRemote[0].platform_ref, 'obj_unrelated');
});

test('W197-5 PublishDetectScheduler light/deep/short-circuit/breaker/lease/settlement & POST /api/works/confirm-live', async () => {
  const env = await createTestEnv();
  try {
    const { port, keys, app, tmpDir } = env;
    const admin = await loginRole(port, keys.adminKey);
    const readonly = await loginRole(port, keys.readonlyKey);
    const today = todayShanghai();
    const now = Date.now();

    // 准备微信 0600 凭据文件（测试用假凭据）
    const secDir = path.join(tmpDir, 'secrets');
    fs.mkdirSync(secDir, { recursive: true, mode: 0o700 });
    const secFile = path.join(secDir, 'wechat_mp.json');
    fs.writeFileSync(secFile, JSON.stringify({ appid: 'wx_test_id', secret: 'wx_test_sec' }), { mode: 0o600 });
    fs.chmodSync(secFile, 0o600);
    app.ctx.cfg.publish_detect.wechat_secret_file = secFile;
    app.ctx.cfg.publishDetect.deep.enabled = true;
    app.ctx.cfg.publishDetect.connectors.bilibili = {
      ...(app.ctx.cfg.publishDetect.connectors.bilibili || {}),
      enabled: true,
      mid: 3546570437954171,
    };
    app.ctx.cfg.publishDetect.connectors.wechat_mp = {
      ...(app.ctx.cfg.publishDetect.connectors.wechat_mp || {}),
      enabled: true,
      deepEnabled: true,
      secretFile: secFile,
    };
    for (const fam of ['zhihu', 'douyin', 'xiaohongshu', 'channels']) {
      app.ctx.cfg.publishDetect.connectors[fam] = {
        ...(app.ctx.cfg.publishDetect.connectors[fam] || {}),
        deepEnabled: true,
      };
    }

    // 1. 短路裁剪：库中无待发稿时应 0 HTTP、0 ego 调用
    let httpCalls = 0;
    let egoCalls = 0;
    const biliRealPubSec = Math.floor((now - 3600 * 1000) / 1000);
    const wxRealPubSec = Math.floor((now - 1800 * 1000) / 1000);
    const zhRealPubMs = now - 1200 * 1000;

    const mockFetch = async (url) => {
      httpCalls += 1;
      const u = String(url);
      if (u.includes('/x/web-interface/view')) {
        return makeJsonResp({ code: 0, data: { owner: { mid: 3546570437954171, name: '测试UP' } } });
      }
      if (u.includes('/x/web-interface/card')) {
        return makeJsonResp({ code: 0, data: { archive_count: 4 } });
      }
      if (u.includes('/x/v2/medialist/resource/list')) {
        return makeJsonResp({
          code: 0,
          data: {
            media_list: [
              {
                bv_id: 'BV1NewToday88',
                title: '今日新发B站实测视频',
                pubtime: biliRealPubSec,
              },
              {
                bv_id: 'BV1Unmatched9',
                title: '临时随手发测试花絮',
                pubtime: biliRealPubSec - 60,
              },
            ],
          },
        });
      }
      if (u.includes('/cgi-bin/stable_token')) {
        return makeJsonResp({ access_token: 'mock_wx_token', expires_in: 7200 });
      }
      if (u.includes('/cgi-bin/freepublish/batchget')) {
        return makeJsonResp({
          total_count: 1,
          item: [
            {
              article_id: 'wx_art_today_01',
              update_time: wxRealPubSec,
              content: {
                news_item: [
                  {
                    title: '今日公众号实测头条文章',
                    url: 'http://mp.weixin.qq.com/s/mockWxLive01',
                  },
                ],
              },
            },
          ],
        });
      }
      if (u.includes('/cgi-bin/draft/batchget')) {
        return makeJsonResp({ total_count: 0, item: [] });
      }
      return makeJsonResp({ error: 'unexpected' }, 404);
    };

    const mockEgoRunner = async () => {
      egoCalls += 1;
      const payload = {
        ok: true,
        channels: {
          zhihu: { status: 'ok', count: 1 },
          channels: { status: 'login_lost' },
          douyin: { status: 'risk_blocked', reason: 'captcha_detected' },
        },
        items: [
          {
            platform: 'zhihu_answer',
            title: '知乎回答新发标题',
            question_id: '620456112',
            platform_ref: '211998877',
            url: 'https://www.zhihu.com/question/620456112/answer/211998877',
            published_at: zhRealPubMs,
          },
        ],
      };
      return { ok: true, exitCode: 0, stdout: `WB_EGO_RESULT_JSON:${JSON.stringify(payload)}\n`, stderr: '' };
    };

    const sched = new PublishDetectScheduler(app.ctx, {
      fetchFn: mockFetch,
      egoRunner: mockEgoRunner,
      egoRunningCheck: async () => true,
    });
    app.ctx.publishDetect = sched;

    const emptyRound = await sched.runDetectRound({ mode: 'both', now });
    assert.equal(emptyRound.skipped, 'no_pending_works');
    assert.equal(httpCalls, 0, '无待发稿必须 0 HTTP 短路');
    assert.equal(egoCalls, 0, '无待发稿必须 0 ego 启动');

    // 2. 插入 1 条历史 B站已发作品（供反查 mid）+ 今日 5 条待发稿（B站 ready、公众号 awaiting_publish、知乎 awaiting_publish、抖音 scheduled、视频号 awaiting_publish）
    const ins = app.ctx.db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, status_raw, plan_date, scheduled_at, published_at, url, platform_ref, qa_question_id, compliance_level, version, created_by, created_at, updated_at)
       VALUES (?, ?, ?, 'C', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'test', ?, ?)`
    );
    ins.run(
      'wk_bili_old', 'ext:bili_old', 'bilibili', '历史旧视频', 'published', '已发布', '2026-12-10',
      null, now - 4 * 86400_000, 'https://www.bilibili.com/video/BV1dLCLz8Eh3/', 'BV1dLCLz8Eh3', null, 'green', now, now
    );
    ins.run(
      'wk_bili_today', 'ext:bili_today', 'bilibili', '今日新发B站实测视频', 'ready', '草稿就绪', today,
      null, null, null, null, null, 'red', now, now
    );
    ins.run(
      'wk_wx_today', 'ext:wx_today', 'wechat_mp', '今日公众号实测头条文章', 'awaiting_publish', '草稿就绪', today,
      null, null, null, null, null, 'green', now, now
    );
    ins.run(
      'wk_zh_today', 'ext:zh_today', 'zhihu_answer', '如何备课？（question/620456112）', 'awaiting_publish', '草稿就绪', today,
      null, null, null, null, '620456112', 'green', now, now
    );
    ins.run(
      'wk_dy_today', 'ext:dy_today', 'douyin', '今日尚未发布的抖音视频', 'scheduled', '定时待发', today,
      now + 3600_000, null, null, null, null, 'green', now, now
    );
    ins.run(
      'wk_ch_today', 'ext:ch_today', 'channels', '今日视频号掉登测试稿', 'awaiting_publish', '草稿就绪', today,
      null, null, null, null, null, 'green', now, now
    );

    // 3. 按钮 A 接口鉴权/CSRF 守卫
    const noAuth = await httpRequest({ port, method: 'POST', path: '/api/works/confirm-live', body: {} });
    assert.equal(noAuth.status, 401);
    const roRes = await httpRequest({
      port,
      method: 'POST',
      path: '/api/works/confirm-live',
      headers: { Cookie: readonly.cookie, 'X-CSRF-Token': readonly.csrf },
      body: {},
    });
    assert.equal(roRes.status, 403);
    const noCsrf = await httpRequest({
      port,
      method: 'POST',
      path: '/api/works/confirm-live',
      headers: { Cookie: admin.cookie },
      body: {},
    });
    assert.equal(noCsrf.status, 403);

    // 4. 管理员触发按钮 A：确认回填 B站 + 公众号 + 知乎，视频号掉登与抖音风控静默降级不阻断
    const okRes = await httpRequest({
      port,
      method: 'POST',
      path: '/api/works/confirm-live',
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
      body: {},
    });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.json.confirmed, 3);
    assert.equal(okRes.json.remaining, 2);
    assert.equal(okRes.json.summary_zh, '已确认 3 篇 · 还有 2 篇没查到');

    // 验证 B站：ready -> published、published_at 严格等于平台 pubtime * 1000、且红灯进入 editable 不归档
    const bRow = app.ctx.db.prepare('SELECT * FROM works WHERE id = ?').get('wk_bili_today');
    assert.equal(bRow.status, 'published');
    assert.equal(bRow.url, 'https://www.bilibili.com/video/BV1NewToday88/');
    assert.equal(Number(bRow.published_at), biliRealPubSec * 1000, 'published_at 必须严格等于平台真实发布时间');
    assert.equal(bRow.status_raw, '已发布（自动确认）');
    assert.equal(Number(bRow.review_archived), 0, '刚上线红灯在 3 天编辑窗内不应归档');
    assert.equal(bRow.edit_window_state, 'editable');

    // 验证公众号：http:// 自动规范为 https://、published_at 等于 update_time * 1000
    const wxRow = app.ctx.db.prepare('SELECT * FROM works WHERE id = ?').get('wk_wx_today');
    assert.equal(wxRow.status, 'published');
    assert.equal(wxRow.url, 'https://mp.weixin.qq.com/s/mockWxLive01');
    assert.equal(Number(wxRow.published_at), wxRealPubSec * 1000);

    // 验证知乎回答回填 + 抖音 24h 熔断生效 + 未匹配 B站花絮静默记 audit_logs
    const zhRow = app.ctx.db.prepare('SELECT * FROM works WHERE id = ?').get('wk_zh_today');
    assert.equal(zhRow.status, 'published');
    assert.equal(zhRow.url, 'https://www.zhihu.com/question/620456112/answer/211998877');
    assert.equal(isPlatformBreakerOpen(app.ctx.db, 'douyin', now + 1000), true, '抖音风控必须触发 24h 熔断');
    const unmatchedAudit = app.ctx.db
      .prepare("SELECT * FROM audit_logs WHERE action = 'publish_detect_unmatched'")
      .get();
    assert.ok(unmatchedAudit, '未匹配作品必须静默写入 audit_logs');

    // 5. 租约互斥验证
    assert.equal(acquirePublishDetectLease(app.ctx.db, { owner: 'other', now }), true);
    const heldRes = await sched.runDetectRound({ mode: 'light', now });
    assert.equal(heldRes.skipped, 'lease_held');
    releasePublishDetectLease(app.ctx.db);

    // 6. 00:05 午夜结算：剩余未发的抖音与视频号落盘 daily-settlement.json（0600 权限）
    const settle = runDailySettlement(app.ctx, { targetDate: today, now });
    assert.equal(settle.date, today);
    assert.equal(settle.published_count, 3);
    assert.equal(settle.overdue_count, 2);
    assert.ok(settle.file_path && fs.existsSync(settle.file_path));
    if (process.platform !== 'win32') {
      const stMode = fs.statSync(settle.file_path).mode & 0o777;
      assert.equal(stMode, 0o600, 'daily-settlement.json 权限必须为 0600');
    }
    const settleJson = JSON.parse(fs.readFileSync(settle.file_path, 'utf8'));
    assert.equal(settleJson.overdue_count, 2);

    // 7. 调度器上海时区槽位触发验证（00:05 结算 + 同槽位幂等不重复跑）
    const settleAt = new Date('2026-12-15T00:05:00+08:00');
    const t1 = await sched.tick(settleAt);
    assert.equal(t1.ran, true);
    assert.ok(t1.settlement);
    const t2 = await sched.tick(settleAt);
    assert.equal(t2.ran, false, '同日 00:05 槽位不得重复结算');

    // 8. ego 深查脚本必然包含 task.finish 清场保证，不留常驻浏览器
    const scriptText = buildEgoDeepDetectScript(['zhihu', 'douyin'], 'wb-test-space');
    assert.ok(scriptText.includes('await task.finish({ keep: [] })'), 'ego 深查脚本必须在 finally 清场');
  } finally {
    await env.cleanup();
  }
});

test('W197-6 frontend contract: button A, editable red-window UI, zero inline styles, and zero new bare colors', () => {
  const appJs = readAllFrontendJs();
  const appCss = readAllFrontendCss();

  assert.ok(appJs.includes("text: '今天发完了，去确认'"), '前端必须包含「今天发完了，去确认」按钮');
  assert.ok(appJs.includes("apiFetch('/api/works/confirm-live'"), '按钮必须调用 /api/works/confirm-live');
  assert.ok(appJs.includes('withBusyButton(ev.currentTarget, \'确认中…\'') || appJs.includes("withBusyButton(e.currentTarget, '确认中…'"), '按钮必须走 withBusyButton 忙碌防双击');
  assert.ok(appJs.includes('已确认 ${confirmed} 篇 · 还有 ${remaining} 篇没查到'), '结果行文案格式必须对齐');
  assert.ok(appJs.includes("text: '可二次编辑'"), '窗口内红灯必须展示「可二次编辑」chip');
  assert.ok(appJs.includes('可二次编辑（上线 3 天窗口内）'), '详情弹层必须提示窗口内可去平台修改');

  assert.equal(/\bstyle\s*:|\.style\./.test(appJs), false, 'app.js 严禁内联 style');
  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});

test('W198-1 wechat_mp HTTP 40164/40001 fallback to ego-lite, logs fallback audit, parses stderr output, and backfills work', async () => {
  const env = await createTestEnv();
  try {
    const { app, tmpDir } = env;
    const now = Date.now();
    const today = todayShanghai(now);
    const wxRealPubMs = now - 15 * 60 * 1000;

    // 写入 0600 公众号凭据文件，确保先走 HTTP 通道
    const secDir = path.join(tmpDir, 'secrets');
    fs.mkdirSync(secDir, { recursive: true, mode: 0o700 });
    const secFile = path.join(secDir, 'wechat_mp.json');
    fs.writeFileSync(secFile, JSON.stringify({ appid: 'wx_test_40164', secret: 'sec_test_40164' }), { mode: 0o600 });
    app.ctx.cfg.publish_detect.wechat_secret_file = secFile;
    app.ctx.cfg.publishDetect.deep.enabled = true;
    app.ctx.cfg.publishDetect.connectors.wechat_mp = {
      ...(app.ctx.cfg.publishDetect.connectors.wechat_mp || {}),
      enabled: true,
      deepEnabled: true,
      secretFile: secFile,
    };

    app.ctx.db
      .prepare(
        `INSERT INTO works(id, ext_key, platform, line, title, status, status_raw, plan_date, compliance_level, version, created_by, created_at, updated_at)
         VALUES ('wk_wx_fb_1', 'ext:wx_fb_1', 'wechat_mp', 'B', ?, 'awaiting_publish', '草稿就绪', ?, 'green', 1, 'test', ?, ?)`
      )
      .run('头条：降级测试头条文章 / 次条：降级测试次条清单', today, now, now);

    // 场景 A：HTTP 返回 40164 IP 白名单拦截，自动降级到 ego-lite（且模拟真实 ego-browser 把输出打在 stderr）
    let httpAttempts = 0;
    let egoTargetsCaptured = null;
    const mockFetch40164 = async () => {
      httpAttempts += 1;
      return makeJsonResp({ errcode: 40164, errmsg: 'invalid ip 203.0.113.59, not in whitelist' });
    };
    const mockEgoStderr = async (_bin, scriptSource) => {
      const m = /const TARGETS = (\[[^\]]+\]);/.exec(scriptSource);
      egoTargetsCaptured = m ? JSON.parse(m[1]) : [];
      const payload = {
        ok: true,
        channels: { wechat_mp: { status: 'ok', count: 1, total_count: 13 } },
        items: [
          {
            platform: 'wechat_mp',
            title: '降级测试头条文章',
            sub_titles: ['降级测试头条文章', '降级测试次条清单'],
            url: 'https://mp.weixin.qq.com/s/MockFallback01',
            platform_ref: '2247483828',
            published_at: wxRealPubMs,
          },
        ],
      };
      return { ok: true, exitCode: 0, stdout: '', stderr: `WB_EGO_RESULT_JSON:${JSON.stringify(payload)}\n` };
    };

    const sched = new PublishDetectScheduler(app.ctx, {
      fetchFn: mockFetch40164,
      egoRunner: mockEgoStderr,
      egoRunningCheck: async () => true,
    });

    const round1 = await sched.runDetectRound({ mode: 'both', now });
    assert.equal(round1.ok, true);
    assert.equal(httpAttempts, 1, '有凭据时应先尝试 HTTP');
    assert.deepEqual(egoTargetsCaptured, ['wechat_mp'], 'HTTP 40164 后应自动降级到 ego-lite 查 wechat_mp');
    assert.equal(round1.confirmed, 1);
    assert.equal(round1.channels.wechat_mp.channel, 'ego_lite');
    assert.equal(round1.channels.wechat_mp.fallback_from_http, 'wechat_token_err_40164');

    const row = app.ctx.db.prepare('SELECT * FROM works WHERE id = ?').get('wk_wx_fb_1');
    assert.equal(row.status, 'published');
    assert.equal(row.url, 'https://mp.weixin.qq.com/s/MockFallback01');
    assert.equal(Number(row.published_at), wxRealPubMs);
    assert.equal(row.status_raw, '已发布（自动确认）');

    const fbAudit = app.ctx.db
      .prepare("SELECT * FROM audit_logs WHERE action = 'publish_detect_http_fallback' AND target_id = 'wechat_mp'")
      .get();
    assert.ok(fbAudit, 'HTTP 失败降级必须记录 publish_detect_http_fallback 审计事件');

    // 场景 B：HTTP 返回 40001 token 失效也自动降级且清空缓存 token
    app.ctx.db
      .prepare(
        `INSERT INTO works(id, ext_key, platform, line, title, status, status_raw, plan_date, compliance_level, version, created_by, created_at, updated_at)
         VALUES ('wk_wx_fb_2', 'ext:wx_fb_2', 'wechat_mp', 'C', '40001降级验证文章', 'ready', '草稿就绪', ?, 'green', 1, 'test', ?, ?)`
      )
      .run(today, now, now);

    const mockFetch40001 = async (url) => {
      if (String(url).includes('/cgi-bin/stable_token')) {
        return makeJsonResp({ access_token: 'expired_tok', expires_in: 7200 });
      }
      return makeJsonResp({ errcode: 40001, errmsg: 'invalid credential' });
    };
    const mockEgo40001 = async () => ({
      ok: true,
      exitCode: 0,
      stdout: '',
      stderr: `WB_EGO_RESULT_JSON:${JSON.stringify({
        ok: true,
        channels: { wechat_mp: { status: 'ok', count: 1 } },
        items: [
          {
            platform: 'wechat_mp',
            title: '40001降级验证文章',
            sub_titles: ['40001降级验证文章'],
            url: 'https://mp.weixin.qq.com/s/MockFallback40001',
            platform_ref: '2247483999',
            published_at: wxRealPubMs,
          },
        ],
      })}\n`,
    });

    const sched40001 = new PublishDetectScheduler(app.ctx, {
      fetchFn: mockFetch40001,
      egoRunner: mockEgo40001,
      egoRunningCheck: async () => true,
    });
    const round2 = await sched40001.runDetectRound({ mode: 'deep', now });
    assert.equal(round2.ok, true);
    assert.equal(round2.confirmed, 1);
    assert.equal(round2.channels.wechat_mp.fallback_from_http, 'wechat_pub_err_40001');
    assert.equal(sched40001._tokenCache.token, '', '40001 必须清空失效 tokenCache');
  } finally {
    await env.cleanup();
  }
});

test('W198-2 wechat_mp login_lost opens 24h breaker and selector_stale logs audit without blocking other platforms', async () => {
  const env = await createTestEnv();
  try {
    const { app } = env;
    app.ctx.cfg.publishDetect.deep.enabled = true;
    for (const fam of ['wechat_mp', 'zhihu', 'douyin']) {
      app.ctx.cfg.publishDetect.connectors[fam] = {
        ...(app.ctx.cfg.publishDetect.connectors[fam] || {}),
        deepEnabled: true,
      };
    }
    const now = Date.now();
    const today = todayShanghai(now);
    const zhPubMs = now - 10 * 60 * 1000;

    const ins = app.ctx.db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, status_raw, plan_date, qa_question_id, compliance_level, version, created_by, created_at, updated_at)
       VALUES (?, ?, ?, 'B', ?, 'awaiting_publish', '草稿就绪', ?, ?, 'green', 1, 'test', ?, ?)`
    );
    ins.run('wk_wx_lost', 'ext:wx_lost', 'wechat_mp', '公众号掉登测试稿', today, null, now, now);
    ins.run('wk_zh_ok', 'ext:zh_ok', 'zhihu_answer', '同轮知乎正常稿（question/777888999）', today, '777888999', now, now);

    // 1) 公众号掉登：静默跳过 + 开启 24h 熔断，且同轮知乎正常回填不受阻断
    let egoCallCount = 0;
    let lastTargets = [];
    const mockEgoLoginLost = async (_bin, scriptSource) => {
      egoCallCount += 1;
      const m = /const TARGETS = (\[[^\]]+\]);/.exec(scriptSource);
      lastTargets = m ? JSON.parse(m[1]) : [];
      return {
        ok: true,
        exitCode: 0,
        stdout: '',
        stderr: `WB_EGO_RESULT_JSON:${JSON.stringify({
          ok: true,
          channels: {
            wechat_mp: { status: 'login_lost' },
            zhihu: { status: 'ok', count: 1 },
          },
          items: [
            {
              platform: 'zhihu_answer',
              title: '同轮知乎正常稿',
              question_id: '777888999',
              platform_ref: '99887766',
              url: 'https://www.zhihu.com/question/777888999/answer/99887766',
              published_at: zhPubMs,
            },
          ],
        })}\n`,
      };
    };

    const sched = new PublishDetectScheduler(app.ctx, {
      egoRunner: mockEgoLoginLost,
      egoRunningCheck: async () => true,
    });
    const r1 = await sched.runDetectRound({ mode: 'deep', now });
    assert.equal(r1.ok, true);
    assert.equal(r1.confirmed, 1, '公众号掉登绝不能阻断同轮知乎回填');
    assert.equal(r1.channels.wechat_mp.status, 'login_lost');
    assert.equal(isPlatformBreakerOpen(app.ctx.db, 'wechat_mp', now + 1000), true, '公众号掉登必须开启 24h 熔断');

    // 2) 24h 熔断期内再次运行，不再启动 ego-lite 查 wechat_mp
    const r2 = await sched.runDetectRound({ mode: 'deep', now: now + 60_000 });
    assert.equal(r2.ok, true);
    assert.equal(egoCallCount, 1, '熔断期内不应再次拉起 ego-lite 查已熔断平台');
    assert.equal(r2.channels.wechat_mp.status, 'breaker_open');

    // 3) 熔断解除后模拟后台改版 selector_stale：写 publish_detect_selector_stale 审计且不阻断其他平台
    app.ctx.db.prepare("DELETE FROM workbench_kv WHERE key = 'publish_detect_breakers'").run();
    ins.run('wk_dy_ok', 'ext:dy_ok', 'douyin', '同轮抖音正常稿', today, null, now, now);
    const mockEgoStale = async () => ({
      ok: true,
      exitCode: 0,
      stdout: '',
      stderr: `WB_EGO_RESULT_JSON:${JSON.stringify({
        ok: true,
        channels: {
          wechat_mp: { status: 'selector_stale', reason: 'wechat_publish_list_schema_changed' },
          douyin: { status: 'ok', count: 1 },
        },
        items: [
          {
            platform: 'douyin',
            title: '同轮抖音正常稿',
            platform_ref: '73999888777',
            url: 'https://www.douyin.com/video/73999888777',
            published_at: zhPubMs,
          },
        ],
      })}\n`,
    });
    const sched2 = new PublishDetectScheduler(app.ctx, {
      egoRunner: mockEgoStale,
      egoRunningCheck: async () => true,
    });
    const r3 = await sched2.runDetectRound({ mode: 'deep', now: now + 120_000 });
    assert.equal(r3.ok, true);
    assert.equal(r3.confirmed, 1, 'selector_stale 绝不能阻断同轮抖音回填');
    assert.equal(r3.channels.wechat_mp.status, 'selector_stale');
    const staleAudit = app.ctx.db
      .prepare("SELECT * FROM audit_logs WHERE action = 'publish_detect_selector_stale' AND target_id = 'wechat_mp'")
      .get();
    assert.ok(staleAudit, '后台改版选择器失效必须记录 publish_detect_selector_stale 审计日志');
  } finally {
    await env.cleanup();
  }
});

test('W198-3 wechat_mp joins deep slots (23:40), HTTP success skips ego-lite, and deep script keeps task.finish cleanup', async () => {
  assert.ok(DEEP_PLATFORM_FAMILIES.includes('wechat_mp'), 'wechat_mp 必须纳入深查平台清单');
  const script = buildEgoDeepDetectScript(['wechat_mp'], 'wb-test-mp');
  assert.ok(script.includes('https://mp.weixin.qq.com/'));
  assert.ok(script.includes('/cgi-bin/appmsgpublish'));
  assert.ok(script.includes('await task.finish({ keep: [] })'));

  const env = await createTestEnv();
  try {
    const { app, tmpDir } = env;
    app.ctx.cfg.publishDetect.deep.enabled = true;
    app.ctx.cfg.publishDetect.connectors.wechat_mp = {
      ...(app.ctx.cfg.publishDetect.connectors.wechat_mp || {}),
      deepEnabled: true,
    };
    const slot2340 = new Date('2026-12-14T23:40:00+08:00');
    const now = slot2340.getTime();
    const today = todayShanghai(now);

    app.ctx.db
      .prepare(
        `INSERT INTO works(id, ext_key, platform, line, title, status, status_raw, plan_date, compliance_level, version, created_by, created_at, updated_at)
         VALUES ('wk_wx_2340', 'ext:wx_2340', 'wechat_mp', 'B', '2340深查槽位公众号测试稿', 'awaiting_publish', '草稿就绪', ?, 'green', 1, 'test', ?, ?)`
      )
      .run(today, now, now);

    // 1) 无 HTTP 凭据时，23:40 深查槽位自动拉起 ego-lite 查 wechat_mp
    let deepCalledForMp = false;
    const schedDeep = new PublishDetectScheduler(app.ctx, {
      egoRunner: async (_bin, src) => {
        if (src.includes('"wechat_mp"')) deepCalledForMp = true;
        return {
          ok: true,
          exitCode: 0,
          stdout: '',
          stderr: `WB_EGO_RESULT_JSON:${JSON.stringify({
            ok: true,
            channels: { wechat_mp: { status: 'ok', count: 0 } },
            items: [],
          })}\n`,
        };
      },
      egoRunningCheck: async () => true,
    });
    const tickRes = await schedDeep.tick(slot2340);
    assert.equal(tickRes.ran, true);
    assert.equal(deepCalledForMp, true, '23:40 深查槽位必须包含 wechat_mp');
    assert.ok(schedDeep.getStatus().deep_platforms.includes('wechat_mp'));

    // 2) 当 HTTP 凭据存在且官方 API 返回有效列表时，优先走 HTTP 且 0 次调用 ego-lite
    const secDir = path.join(tmpDir, 'secrets');
    fs.mkdirSync(secDir, { recursive: true, mode: 0o700 });
    const secFile = path.join(secDir, 'wechat_mp.json');
    fs.writeFileSync(secFile, JSON.stringify({ appid: 'wx_ok', secret: 'sec_ok' }), { mode: 0o600 });
    app.ctx.cfg.publish_detect.wechat_secret_file = secFile;

    let egoCallsOnHttpSuccess = 0;
    const schedHttpFirst = new PublishDetectScheduler(app.ctx, {
      fetchFn: async (u) => {
        if (String(u).includes('/cgi-bin/stable_token')) return makeJsonResp({ access_token: 'ok_tok', expires_in: 7200 });
        if (String(u).includes('/cgi-bin/freepublish/batchget')) {
          return makeJsonResp({
            total_count: 1,
            item: [
              {
                article_id: 'art_fast_01',
                update_time: Math.floor((now - 600_000) / 1000),
                content: { news_item: [{ title: '2340深查槽位公众号测试稿', url: 'https://mp.weixin.qq.com/s/FastHttp01' }] },
              },
            ],
          });
        }
        return makeJsonResp({ total_count: 0, item: [] });
      },
      egoRunner: async () => {
        egoCallsOnHttpSuccess += 1;
        return { ok: true, exitCode: 0, stdout: '', stderr: '' };
      },
      egoRunningCheck: async () => true,
    });

    const fastRes = await schedHttpFirst.runDetectRound({ mode: 'both', now });
    assert.equal(fastRes.confirmed, 1);
    assert.equal(fastRes.channels.wechat_mp.channel, 'http');
    assert.equal(egoCallsOnHttpSuccess, 0, 'HTTP 成功返回时不应再启动 ego-lite');
  } finally {
    await env.cleanup();
  }
});
