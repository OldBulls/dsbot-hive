import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { openDb } from '../src/db.mjs';
import { REPO_ROOT } from '../src/lib/rules-loader.mjs';
import {
  DEFAULT_HEARTBEAT_THRESHOLD_HOURS,
  evaluateHeartbeats,
  markHeartbeat,
  normalizeHeartbeatSlug,
  removeHeartbeat,
  sanitizeHeartbeatText,
} from '../src/lib/heartbeats.mjs';
import { evaluateFaults } from '../src/lib/faults.mjs';
import { BIZ_KEY_RULES, buildAttention, WB_FAULT_TIERS } from '../src/lib/attention.mjs';
import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import { readFrontendFile } from './helpers/frontend-sources.mjs';

const WB_CLI = path.join(REPO_ROOT, 'bin', 'wb.mjs');
const HOUR_MS = 3_600_000;

function makeTmp(prefix = 'wb-hb-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function runWbCli(args, envExtra = {}) {
  const emptyUser = envExtra.WB_USER_DIR || makeTmp('wb-hb-empty-user-');
  const shouldClean = !envExtra.WB_USER_DIR;
  try {
    return spawnSync(process.execPath, [WB_CLI, ...args], {
      encoding: 'utf8',
      env: {
        ...process.env,
        WB_USER_DIR: emptyUser,
        WB_HEARTBEAT_THRESHOLD_HOURS: '',
        ...envExtra,
      },
      timeout: 30000,
    });
  } finally {
    if (shouldClean) fs.rmSync(emptyUser, { recursive: true, force: true });
  }
}

function spawnWbCliAsync(args, envExtra = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [WB_CLI, ...args], {
      env: {
        ...process.env,
        WB_HEARTBEAT_THRESHOLD_HOURS: '',
        ...envExtra,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', reject);
    child.on('close', (code) => resolve({ status: code, stdout, stderr }));
  });
}

test('W370-1: 26h boundary (within 26h ok, >26h stale), never_reported vs error distinction, and recovery clears alert', () => {
  const db = openDb(':memory:');
  try {
    const t0 = Date.parse('2026-12-16T00:00:00Z');
    const cfg = {
      heartbeats: {
        defaultThresholdHours: DEFAULT_HEARTBEAT_THRESHOLD_HOURS,
        tasks: [
          { slug: 'daily-snapshot', label: '每日快照同步', owner: 'ops_bot', thresholdHours: 26 },
          { slug: 'never-ran-job', label: '未首跑巡检', owner: 'qa_bot', thresholdHours: 26 },
        ],
      },
    };

    // 1) 初始均从未上报：区分 never_reported，明确中文告警
    const initEval = evaluateHeartbeats(db, cfg, { now: t0 });
    assert.equal(initEval.ok, false);
    assert.equal(initEval.counts.never_reported, 2);
    assert.equal(initEval.counts.stale, 0);
    assert.equal(initEval.lamp, 'orange');
    for (const item of initEval.items) {
      assert.equal(item.state, 'never_reported');
      assert.equal(item.state_zh, '从未上报');
      assert.match(item.message_zh, /从未上报成功心跳/);
      assert.equal(/never_reported|stale/.test(item.message_zh), false, '中文告警不得裸露英文枚举');
    }

    // 2) 上报 daily-snapshot 成功：26 小时整以内不告警
    markHeartbeat(db, {
      slug: 'daily-snapshot',
      owner: 'ops_bot',
      label: '每日快照同步',
      taskId: 'sched-001',
      status: 'ok',
      note: '同步完成',
      now: t0,
    });
    const at25h = evaluateHeartbeats(db, cfg, { slugFilter: 'daily-snapshot', now: t0 + 25 * HOUR_MS });
    assert.equal(at25h.ok, true);
    assert.equal(at25h.items[0].state, 'ok');
    assert.equal(at25h.items[0].state_zh, '运行正常');
    assert.equal(at25h.items[0].alert_level, 'green');

    const atExact26h = evaluateHeartbeats(db, cfg, { slugFilter: 'daily-snapshot', now: t0 + 26 * HOUR_MS });
    assert.equal(atExact26h.ok, true, '恰好 26 小时整仍在阈值内不告警');

    // 3) 超过 26 小时 → 变为 stale 超时未更新
    const at27h = evaluateHeartbeats(db, cfg, { slugFilter: 'daily-snapshot', now: t0 + 27 * HOUR_MS });
    assert.equal(at27h.ok, false);
    assert.equal(at27h.counts.stale, 1);
    assert.equal(at27h.items[0].state, 'stale');
    assert.equal(at27h.items[0].state_zh, '超时未更新');
    assert.equal(at27h.items[0].alert_level, 'orange');
    assert.equal(at27h.items[0].overdue_hours, 1);
    assert.match(at27h.items[0].message_zh, /超过 26 小时未更新心跳/);

    // 4) 上报一次 error：保留原 last_ok_at，立即告警最近执行异常
    markHeartbeat(db, {
      slug: 'daily-snapshot',
      owner: 'ops_bot',
      status: 'error',
      note: '上游超时',
      now: t0 + 27.5 * HOUR_MS,
    });
    const atErr = evaluateHeartbeats(db, cfg, { slugFilter: 'daily-snapshot', now: t0 + 27.6 * HOUR_MS });
    assert.equal(atErr.ok, false);
    assert.equal(atErr.items[0].state, 'error');
    assert.equal(atErr.items[0].state_zh, '最近执行异常');
    assert.equal(atErr.items[0].last_ok_at, t0, '失败上报不得覆写上次成功时间 last_ok_at');
    assert.equal(atErr.items[0].consecutive_errors, 1);

    // 5) 恢复上报 ok：自动解除超时与失败告警，重置 consecutive_errors
    markHeartbeat(db, {
      slug: 'daily-snapshot',
      owner: 'ops_bot',
      status: 'ok',
      note: '已恢复正常',
      now: t0 + 28 * HOUR_MS,
    });
    const recovered = evaluateHeartbeats(db, cfg, { slugFilter: 'daily-snapshot', now: t0 + 28.5 * HOUR_MS });
    assert.equal(recovered.ok, true);
    assert.equal(recovered.alert_count, 0);
    assert.equal(recovered.items[0].state, 'ok');
    assert.equal(recovered.items[0].consecutive_errors, 0);
    assert.equal(recovered.items[0].last_ok_at, t0 + 28 * HOUR_MS);
  } finally {
    db.close();
  }
});

test('W370-2: idempotent run-id dedup, secret redaction, strict slug validation, and remove', () => {
  const db = openDb(':memory:');
  try {
    const t0 = Date.parse('2026-12-16T01:00:00Z');
    const fakeApiKey = ['sk', 'abcdefghij1234567890'].join('-');
    const r1 = markHeartbeat(db, {
      slug: 'Daily_Sync.01',
      owner: 'worker_bot',
      status: 'ok',
      note: `Bearer secret_token_1234567890 ${fakeApiKey} ok`,
      runId: 'run-20261216-01',
      now: t0,
    });
    assert.equal(r1.idempotent, false);
    assert.equal(r1.record.slug, 'daily_sync.01');
    assert.equal(r1.record.report_count, 1);
    assert.equal(r1.record.note.includes('secret_token'), false, '敏感凭据必须脱敏');
    assert.equal(r1.record.note.includes('sk-abc'), false, 'API Key 必须脱敏');
    assert.match(r1.record.note, /\[已脱敏\]/);

    // 相同 runId + 相同 status 幂等重放不累加 report_count
    const r2 = markHeartbeat(db, {
      slug: 'daily_sync.01',
      owner: 'worker_bot',
      status: 'ok',
      runId: 'run-20261216-01',
      now: t0 + 5000,
    });
    assert.equal(r2.idempotent, true);
    assert.equal(r2.record.report_count, 1);

    // 非法 slug 拦截（路径穿越/斜杠/空）
    assert.throws(() => normalizeHeartbeatSlug('../etc/passwd'), /不合法/);
    assert.throws(() => normalizeHeartbeatSlug('a/b'), /不合法/);
    assert.throws(() => normalizeHeartbeatSlug('a\\b'), /不合法/);
    assert.throws(() => normalizeHeartbeatSlug(''), /不能为空/);
    assert.equal(sanitizeHeartbeatText('ok\x00line\nnext').includes('\x00'), false);

    // 删除记录
    const del = removeHeartbeat(db, 'daily_sync.01');
    assert.equal(del.removed, true);
    assert.equal(evaluateHeartbeats(db, null, { now: t0 }).items.length, 0);
  } finally {
    db.close();
  }
});

test('W370-3: multi-process concurrent writes and cross-platform CLI paths (spaces & Chinese dirs)', async () => {
  const baseTmp = makeTmp('wb-hb-中文 目录-');
  const emptyUser = path.join(baseTmp, 'empty-user');
  fs.mkdirSync(emptyUser, { recursive: true });
  const dbPath = path.join(baseTmp, '子目录 数据', 'workbench.sqlite');

  try {
    const commonEnv = { WB_USER_DIR: emptyUser, WB_HOME: baseTmp };
    // 先建库以触发一次初始迁移，再同时并发 12 个子进程（8 个唯一 slug + 4 个同 slug 并发更新）
    const initDb = openDb(dbPath);
    initDb.close();

    const jobs = [];
    for (let i = 1; i <= 8; i += 1) {
      jobs.push(
        spawnWbCliAsync(
          [
            'heartbeat', 'mark',
            '--db', dbPath,
            '--slug', `job-${i}`,
            '--owner', `bot_${i}`,
            '--label', `定时任务${i}`,
            '--task-id', `sched_${i}`,
            '--status', 'ok',
            '--note', `第 ${i} 号并发上报`,
          ],
          commonEnv
        )
      );
    }
    for (let j = 1; j <= 4; j += 1) {
      jobs.push(
        spawnWbCliAsync(
          [
            'heartbeat', 'mark',
            '--db', dbPath,
            '--slug', 'shared-hot-job',
            '--owner', 'ops_bot',
            '--status', 'ok',
            '--run-id', `hot-run-${j}`,
          ],
          commonEnv
        )
      );
    }

    const results = await Promise.all(jobs);
    for (const r of results) {
      assert.equal(r.status, 0, `concurrent heartbeat mark failed: ${r.stderr}`);
      assert.equal(JSON.parse(r.stdout).ok, true);
    }

    // check --expect 带未上报任务 + --fail-on-alert 返回非 0
    const chkFail = runWbCli(
      ['heartbeat', 'check', '--db', dbPath, '--expect', 'job-1,missing-job:26', '--fail-on-alert', '--json'],
      commonEnv
    );
    assert.equal(chkFail.status, 1);
    const failJson = JSON.parse(chkFail.stdout);
    assert.equal(failJson.counts.total, 10); // 8 + shared-hot-job + missing-job
    assert.equal(failJson.counts.never_reported, 1);
    assert.equal(failJson.alerts[0].slug, 'missing-job');

    // list 校验 shared-hot-job 4 次写入无丢失
    const listRes = runWbCli(['heartbeat', 'list', '--db', dbPath, '--slug', 'shared-hot-job', '--json'], commonEnv);
    assert.equal(listRes.status, 0, listRes.stderr);
    const listJson = JSON.parse(listRes.stdout);
    assert.equal(listJson.items.length, 1);
    assert.equal(listJson.items[0].report_count, 4);
  } finally {
    fs.rmSync(baseTmp, { recursive: true, force: true });
  }
});

test('W370-4: integrates cleanly with faults.mjs, attention.mjs, /api/system/health, /api/ops/heartbeats, /api/bot/heartbeats, and legacy 1.x DB upgrade', async () => {
  // 1) 验证 faults + attention 规则登记与 tier/biz_key 完整性
  const t0 = Date.parse('2026-12-16T00:00:00Z');
  const fakeHb = {
    alerts: [
      { slug: 'job-stale', display_name: '日更抓取', owner: 'ops', state: 'stale', alert_level: 'orange', message_zh: '超时告警文案' },
      { slug: 'job-missing', display_name: '首跑任务', owner: 'qa', state: 'never_reported', alert_level: 'orange', message_zh: '从未上报文案' },
      { slug: 'job-err', display_name: '异常任务', owner: 'dev', state: 'error', alert_level: 'orange', message_zh: '执行异常文案' },
    ],
  };
  const fSnap = evaluateFaults({ now: t0, kbState: 'ok', heartbeats: fakeHb });
  assert.equal(fSnap.lamp, 'orange');
  assert.equal(fSnap.orange_count, 3);
  for (const f of fSnap.faults) {
    const rule = String(f.rule_id || f.id).split(':')[0];
    assert.ok(rule in WB_FAULT_TIERS, `${rule} must exist in WB_FAULT_TIERS`);
    assert.ok(rule in BIZ_KEY_RULES.wb, `${rule} must exist in BIZ_KEY_RULES.wb`);
    assert.equal(f.tier, 'human');
    assert.equal(f.target, '#/ops#card-heartbeats');
  }
  const att = buildAttention({ wbFaults: fSnap.faults, now: t0 });
  assert.equal(att.badge, 3);
  assert.equal(att.human.length, 3);

  // 2) 真实 HTTP 服务端闭环：Bot 上报 + 幂等重放 + 系统健康 / 运维接口 / 告警自动核销
  const env = await createTestEnv();
  try {
    const { port, keys, app } = env;
    const admin = await loginRole(port, keys.adminKey);
    const botHeaders = {
      Authorization: `Bearer ${keys.botKey}`,
      'X-Bot-Name': 'social_ops',
    };

    // 注入一条期待监控的任务到运行时配置（模拟用户外置配置 heartbeats.tasks）
    app.ctx.cfg.heartbeats = {
      defaultThresholdHours: 26,
      tasks: [{ slug: 'daily-digest', label: '每日数据汇总', owner: 'social_ops', thresholdHours: 26 }],
    };

    // 未上报前：/api/system/health、/api/ops/heartbeats、/api/ops/faults、/api/ops/attention 均亮黄牌/待处理
    const sysBefore = await httpRequest({ port, path: '/api/system/health', headers: { Cookie: admin.cookie } });
    assert.equal(sysBefore.status, 200);
    assert.equal(sysBefore.json.heartbeats.alert_count, 1);
    assert.equal(sysBefore.json.heartbeats.items[0].state, 'never_reported');

    const opsFaultsBefore = await httpRequest({ port, path: '/api/ops/faults?force=1', headers: { Cookie: admin.cookie } });
    assert.equal(opsFaultsBefore.status, 200);
    assert.ok(opsFaultsBefore.json.faults.some((f) => f.id === 'HEARTBEAT_NEVER_REPORTED:daily-digest'));

    const opsAttBefore = await httpRequest({ port, path: '/api/ops/attention?force=1', headers: { Cookie: admin.cookie } });
    assert.equal(opsAttBefore.status, 200);
    assert.ok(opsAttBefore.json.human.some((h) => h.code === 'HEARTBEAT_NEVER_REPORTED'));

    // Bot 通过 POST /api/bot/heartbeats 上报成功心跳（含 Idempotency-Key 幂等验证）
    const post1 = await httpRequest({
      port,
      method: 'POST',
      path: '/api/bot/heartbeats',
      headers: { ...botHeaders, 'Idempotency-Key': 'hb-idem-key-0001' },
      body: { slug: 'daily-digest', label: '每日数据汇总', task_id: 'sched-digest', status: 'ok', note: '完成同步' },
    });
    assert.equal(post1.status, 200);
    assert.equal(post1.json.ok, true);
    assert.equal(post1.json.item.state, 'ok');

    const postReplay = await httpRequest({
      port,
      method: 'POST',
      path: '/api/bot/heartbeats',
      headers: { ...botHeaders, 'Idempotency-Key': 'hb-idem-key-0001' },
      body: { slug: 'daily-digest', label: '每日数据汇总', task_id: 'sched-digest', status: 'ok', note: '完成同步' },
    });
    assert.equal(postReplay.status, 200);
    assert.equal(postReplay.json.record.report_count, 1, '相同 Idempotency-Key 重放不得重复累加');

    // 上报成功后：/api/ops/heartbeats、/api/bot/heartbeats 与 /api/ops/faults 立即解除黄牌告警
    const opsHbAfter = await httpRequest({ port, path: '/api/ops/heartbeats', headers: { Cookie: admin.cookie } });
    assert.equal(opsHbAfter.status, 200);
    assert.equal(opsHbAfter.json.ok, true);
    assert.equal(opsHbAfter.json.alert_count, 0);

    const botHbAfter = await httpRequest({ port, path: '/api/bot/heartbeats', headers: botHeaders });
    assert.equal(botHbAfter.status, 200);
    assert.equal(botHbAfter.json.ok, true);

    const opsFaultsAfter = await httpRequest({ port, path: '/api/ops/faults?force=1', headers: { Cookie: admin.cookie } });
    assert.equal(opsFaultsAfter.status, 200);
    assert.equal(
      opsFaultsAfter.json.faults.some((f) => String(f.id).startsWith('HEARTBEAT_')),
      false,
      '心跳恢复后告警必须自动解除'
    );
  } finally {
    await env.cleanup();
  }

  // 3) 兼容 1.x 老库升级（0001/0002 → 0001–0005）：不破坏迁移链，升级后可直接读写心跳
  const migTmp = makeTmp('wb-hb-1x-upgrade-');
  try {
    const migSrc = path.join(REPO_ROOT, 'src', 'migrations');
    const v1Migs = path.join(migTmp, 'v1-migs');
    fs.mkdirSync(v1Migs, { recursive: true });
    fs.copyFileSync(path.join(migSrc, '0001_base.sql'), path.join(v1Migs, '0001_base.sql'));
    fs.copyFileSync(path.join(migSrc, '0002_automation.sql'), path.join(v1Migs, '0002_automation.sql'));

    const legacyDbPath = path.join(migTmp, 'legacy.sqlite');
    const db1 = openDb(legacyDbPath, { migrationsDir: v1Migs });
    markHeartbeat(db1, { slug: 'pre-upgrade-job', owner: 'ops', status: 'ok', now: t0 });
    db1.close();

    const db2 = openDb(legacyDbPath, { migrationsDir: migSrc });
    try {
      const ev = evaluateHeartbeats(db2, null, { now: t0 + HOUR_MS });
      assert.equal(ev.ok, true);
      assert.equal(ev.items.length, 1);
      assert.equal(ev.items[0].slug, 'pre-upgrade-job');
    } finally {
      db2.close();
    }
  } finally {
    fs.rmSync(migTmp, { recursive: true, force: true });
  }
});

test('W370-5: Ops UI mounts #card-heartbeats card and generic heartbeat files contain zero private literals or hardcoded slugs', () => {
  const opsIndex = readFrontendFile('views/ops/index.js');
  const opsTodo = readFrontendFile('views/ops/todo.js');
  assert.match(opsIndex, /'card-heartbeats':\s*'engine'/);
  assert.match(opsIndex, /buildHeartbeatsCard/);
  assert.match(opsTodo, /export function buildHeartbeatsCard/);
  assert.match(opsTodo, /定时任务心跳看门狗/);
  assert.match(opsTodo, /chip-yellow/);

  const _b64 = (s) => Buffer.from(s, 'base64').toString('utf8');
  const privPorts = `${'879' + '0'}|${'879' + '1'}`;
  const privateRe = new RegExp(
    `(${_b64('emFpaHVpbG91')}|${_b64('Y2hlbmd6aGVu')}|${_b64('56iL6Ie7')}|\\b${_b64('eHBhbg==')}\\b|${privPorts}|followers-snapshot|00:00\\s*粉丝快照)`,
    'i'
  );
  for (const rel of [
    'src/lib/heartbeats.mjs',
    'src/lib/faults.mjs',
    'src/lib/attention.mjs',
    'public/views/ops/todo.js',
    'public/views/ops/index.js',
    'rules/workbench.default.json',
    'bin/wb.mjs',
  ]) {
    const content = fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
    assert.equal(privateRe.test(content), false, `Generic file ${rel} must not contain private literals or hardcoded task slugs`);
  }
});

test('W382-HB (P2-6/7/8/9): human-readable default output vs --json, disabled task suppression, removeHeartbeat busy-retry, and config error surfacing', () => {
  const tmp = makeTmp('wb-w382-hb-');
  const emptyUser = path.join(tmp, 'empty-user');
  fs.mkdirSync(emptyUser, { recursive: true });
  const dbPath = path.join(tmp, 'hb.sqlite');
  const commonEnv = { WB_USER_DIR: emptyUser, WB_HOME: tmp };

  try {
    // P2-6: check / list 默认人类可读中文摘要，--json 输出纯 JSON；help 写明 remove / enabled:false
    const helpRes = runWbCli(['heartbeat', '--help'], commonEnv);
    assert.equal(helpRes.status, 0);
    const helpText = `${helpRes.stdout}\n${helpRes.stderr}`;
    assert.match(helpText, /--json/);
    assert.match(helpText, /enabled:\s*false/);
    assert.match(helpText, /remove --slug/);

    const markRes = runWbCli(
      ['heartbeat', 'mark', '--db', dbPath, '--slug', 'daily-check', '--owner', 'ops', '--label', '日检任务', '--status', 'ok'],
      commonEnv
    );
    assert.equal(markRes.status, 0, markRes.stderr);

    const humanChk = runWbCli(['heartbeat', 'check', '--db', dbPath], commonEnv);
    assert.equal(humanChk.status, 0, humanChk.stderr);
    assert.match(humanChk.stdout, /定时任务心跳看门狗/);
    assert.match(humanChk.stdout, /日检任务/);
    assert.throws(() => JSON.parse(humanChk.stdout), 'default check output must be human-readable text, not raw JSON');

    const jsonChk = runWbCli(['heartbeat', 'check', '--db', dbPath, '--json'], commonEnv);
    assert.equal(jsonChk.status, 0, jsonChk.stderr);
    const parsedChk = JSON.parse(jsonChk.stdout);
    assert.equal(parsedChk.ok, true);
    assert.equal(parsedChk.items[0].slug, 'daily-check');

    const humanList = runWbCli(['heartbeat', 'list', '--db', dbPath], commonEnv);
    assert.equal(humanList.status, 0, humanList.stderr);
    assert.match(humanList.stdout, /日检任务/);
    assert.throws(() => JSON.parse(humanList.stdout));

    // P2-7: enabled: false 即使 SQLite 中残留超期历史心跳也不再告警
    const db = openDb(':memory:');
    try {
      const t0 = Date.parse('2026-12-10T00:00:00Z');
      markHeartbeat(db, { slug: 'retired-job', owner: 'ops', status: 'ok', now: t0 });
      markHeartbeat(db, { slug: 'active-job', owner: 'ops', status: 'ok', now: t0 + 40 * HOUR_MS });

      const cfgDisabled = {
        heartbeats: {
          defaultThresholdHours: 26,
          tasks: [
            { slug: 'retired-job', label: '已停用任务', enabled: false },
            { slug: 'active-job', label: '在用任务', enabled: true },
          ],
        },
      };
      const ev = evaluateHeartbeats(db, cfgDisabled, { now: t0 + 41 * HOUR_MS });
      assert.equal(ev.ok, true, 'enabled: false 任务即使库里有历史超期记录也不得触发告警');
      assert.equal(ev.alert_count, 0);
      assert.equal(ev.disabled_count, 1);
      assert.equal(ev.items.length, 1);
      assert.equal(ev.items[0].slug, 'active-job');
    } finally {
      db.close();
    }

    // P2-8: removeHeartbeat 在遇 SQLITE_BUSY 时自动重试并走 BEGIN IMMEDIATE
    let beginCalls = 0;
    const executedSql = [];
    const mockDb = {
      exec(sql) {
        executedSql.push(sql);
        if (sql === 'BEGIN IMMEDIATE') {
          beginCalls += 1;
          if (beginCalls <= 2) throw new Error('SQLITE_BUSY: database is locked');
        }
      },
      prepare() {
        return { run: () => ({ changes: 1 }) };
      },
    };
    const remRes = removeHeartbeat(mockDb, 'busy-slug');
    assert.equal(remRes.removed, true);
    assert.equal(beginCalls, 3, 'removeHeartbeat should retry BEGIN IMMEDIATE on SQLITE_BUSY');
    assert.ok(executedSql.includes('COMMIT'));

    // P2-9: 损坏或权限错误的 config.json 不再被 loadConfigSoft 静默吞掉
    const badHome = path.join(tmp, 'bad-config-home');
    fs.mkdirSync(badHome, { recursive: true });
    const badCfgPath = path.join(badHome, 'config.json');
    fs.writeFileSync(badCfgPath, '{broken json', { mode: 0o600 });
    const badEnv = { WB_USER_DIR: emptyUser, WB_HOME: badHome };

    for (const cmdArgs of [
      ['heartbeat', 'check'],
      ['cover', 'list'],
      ['followers', 'platforms'],
    ]) {
      const r = runWbCli(cmdArgs, badEnv);
      assert.notEqual(r.status, 0, `${cmdArgs.join(' ')} must not swallow broken config.json`);
      assert.match(r.stderr, /工作台配置加载失败|JSON/);
    }

    if (process.platform !== 'win32') {
      const badPermHome = path.join(tmp, 'bad-perm-home');
      fs.mkdirSync(badPermHome, { recursive: true });
      const badPermCfg = path.join(badPermHome, 'config.json');
      fs.writeFileSync(badPermCfg, JSON.stringify({ home_dir: badPermHome }), { mode: 0o644 });
      fs.chmodSync(badPermCfg, 0o644);
      const rPerm = runWbCli(['heartbeat', 'check'], { WB_USER_DIR: emptyUser, WB_HOME: badPermHome });
      assert.notEqual(rPerm.status, 0, 'non-0600 config.json must fail loudly on POSIX');
      assert.match(rPerm.stderr, /工作台配置加载失败|0600|权限/);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
