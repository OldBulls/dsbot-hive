import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.mjs';
import { addDays, todayShanghai } from '../src/lib/time.mjs';
import * as followersApi from '../src/api/followers.mjs';
import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WB_BIN = path.join(REPO_ROOT, 'bin', 'wb.mjs');

function makeTmp(prefix = 'wb-w372-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function runWbCli(args, envExtra = {}, input = undefined) {
  return spawnSync(process.execPath, [WB_BIN, ...args], {
    cwd: REPO_ROOT,
    env: { ...process.env, ...envExtra },
    encoding: 'utf8',
    input,
    timeout: 15000,
  });
}

test('W372-1: wb followers platforms follows rules/platforms.default.json and user platforms.overrides', () => {
  const tmp = makeTmp('wb-w372-plats-');
  const emptyUser = path.join(tmp, 'empty-user');
  const customUser = path.join(tmp, 'custom-user');
  fs.mkdirSync(emptyUser, { recursive: true });
  fs.mkdirSync(customUser, { recursive: true });
  fs.writeFileSync(
    path.join(customUser, 'workbench.json'),
    JSON.stringify({
      schema: 2,
      platforms: {
        overrides: {
          channels: { disabled: true },
          podcast_demo: { label: '播客示例', followerSupported: true },
        },
      },
    }),
    'utf8'
  );

  try {
    const rDefault = runWbCli(['followers', 'platforms'], { WB_USER_DIR: emptyUser, WB_HOME: tmp });
    assert.equal(rDefault.status, 0, rDefault.stderr);
    const jDef = JSON.parse(rDefault.stdout);
    assert.equal(jDef.ok, true);
    assert.equal(jDef.count, 6);
    const ids = jDef.platforms.map((p) => p.id).sort();
    assert.deepEqual(ids, ['bilibili', 'channels', 'douyin', 'wechat_mp', 'xiaohongshu', 'zhihu']);

    // 验证自定义 user/workbench.json 覆盖生效：禁用的平台被剔除，新增平台被识别
    const rCustom = runWbCli(['followers', 'platforms'], { WB_USER_DIR: customUser, WB_HOME: tmp });
    assert.equal(rCustom.status, 0, rCustom.stderr);
    const jCus = JSON.parse(rCustom.stdout);
    assert.equal(jCus.platforms.some((p) => p.id === 'channels'), false);
    assert.equal(jCus.platforms.some((p) => p.id === 'podcast_demo'), true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('W372-2: wb followers import supports UTF-8 BOM, spaces/Chinese paths, Asia/Shanghai default date, idempotent upsert, and zero token exposure', () => {
  const tmp = makeTmp('wb-w372-中文 目录-');
  const emptyUser = path.join(tmp, 'user dir');
  fs.mkdirSync(emptyUser, { recursive: true });
  const dbPath = path.join(tmp, '数据 仓库', 'workbench.sqlite');
  const jsonPath = path.join(tmp, '粉丝 快照', 'batch-1.json');
  fs.mkdirSync(path.dirname(jsonPath), { recursive: true });

  // 2026-12-15T16:30:00Z 在 UTC 是 12-15，在东八区 Asia/Shanghai 是 2026-12-16 00:30
  const shanghaiMidnightMs = Date.parse('2026-12-15T16:30:00Z');
  const expectedShanghaiDate = '2026-12-16';
  const yesterday = addDays(expectedShanghaiDate, -1);

  const fakeEnvToken = ['wbb', 'secret_should_never_leak_123456'].join('_');
  const commonEnv = {
    WB_USER_DIR: emptyUser,
    WB_HOME: tmp,
    WORKBENCH_BOT_TOKEN: fakeEnvToken,
  };

  try {
    // 1) 写入带 UTF-8 BOM 的 JSON 文件（模拟 Windows PowerShell Out-File）
    const payload1 = {
      items: [
        { platform: 'douyin', total_followers: 1500, new_followers: 20 },
        { platform: 'wechat_mp', snapshot_date: yesterday, total_followers: 820, new_followers: 15, unfollowed: 4 },
        { platform: 'zhihu', total_followers: 0 },
      ],
    };
    fs.writeFileSync(jsonPath, '\uFEFF' + JSON.stringify(payload1, null, 2), 'utf8');

    const r1 = runWbCli(
      ['followers', 'import', '--file', jsonPath, '--by', 'social_ops', '--now-ms', String(shanghaiMidnightMs), '--db', dbPath],
      commonEnv
    );
    assert.equal(r1.status, 0, r1.stderr);
    // 绝不泄露任何 token / Authorization 字段
    assert.equal(r1.stdout.includes(fakeEnvToken), false);
    assert.equal(r1.stderr.includes(fakeEnvToken), false);
    assert.equal(/\b(wba_|wbr_|wbb_|Bearer\s)/i.test(r1.stdout + r1.stderr), false);

    const out1 = JSON.parse(r1.stdout);
    assert.equal(out1.ok, true);
    assert.equal(out1.upserted, 3);
    assert.equal(out1.snapshot_date_default, expectedShanghaiDate);
    assert.equal(out1.followers.summary.platforms_with_data, 3);
    assert.equal(out1.followers.summary.total_followers, 1500 + 820 + 0);

    const dy1 = out1.followers.by_platform.find((x) => x.platform === 'douyin');
    assert.equal(dy1.latest_date, expectedShanghaiDate);
    assert.equal(dy1.total_followers, 1500);
    assert.equal(dy1.unfollowed_supported, false, '未提供取关数不得伪造 0');

    const wx1 = out1.followers.by_platform.find((x) => x.platform === 'wechat_mp');
    assert.equal(wx1.latest_date, yesterday);
    assert.equal(wx1.yesterday.new_followers, 15);
    assert.equal(wx1.yesterday.unfollowed, 4);
    assert.equal(wx1.yesterday.net_change, 11, '同时有新增与取关时自动计算净增');

    const zh1 = out1.followers.by_platform.find((x) => x.platform === 'zhihu');
    assert.equal(zh1.has_data, true);
    assert.equal(zh1.total_followers, 0, '总粉丝为 0 必须合法落库');

    // 2) 幂等重跑更新同一 (platform, snapshot_date)，行数不膨胀，值按最新覆盖
    const payload2 = [
      { platform: 'douyin', snapshot_date: expectedShanghaiDate, total_followers: 1525, new_followers: 25, net_change: 22 },
    ];
    const r2 = runWbCli(
      ['followers', 'import', '--file', '-', '--now-ms', String(shanghaiMidnightMs), '--db', dbPath],
      commonEnv,
      JSON.stringify(payload2)
    );
    assert.equal(r2.status, 0, r2.stderr);
    const out2 = JSON.parse(r2.stdout);
    assert.equal(out2.upserted, 1);
    assert.equal(out2.followers.by_platform.find((x) => x.platform === 'douyin').total_followers, 1525);

    const db = openDb(dbPath);
    try {
      const rowCount = db.prepare('SELECT COUNT(*) AS c FROM platform_follower_snapshots').get().c;
      assert.equal(Number(rowCount), 3, '重复导入同平台同日期应做幂等 upsert，不产生重复行');
      const dyRow = db
        .prepare('SELECT * FROM platform_follower_snapshots WHERE platform = ? AND snapshot_date = ?')
        .get('douyin', expectedShanghaiDate);
      assert.equal(dyRow.total_followers, 1525);
      assert.equal(dyRow.unfollowed, null, '缺失字段必须存为 SQL NULL');
      assert.equal(dyRow.net_change, 22);
    } finally {
      db.close();
    }

    // 3) 单平台 CLI record 支持负净增 + 只读 overview 回查验真
    const rRec = runWbCli(
      [
        'followers', 'record',
        '--platform', 'bilibili',
        '--total', '410',
        '--new', '2',
        '--net', '-3',
        '--date', yesterday,
        '--db', dbPath,
      ],
      commonEnv
    );
    assert.equal(rRec.status, 0, rRec.stderr);

    const rOv = runWbCli(['followers', 'overview', '--date', expectedShanghaiDate, '--db', dbPath], commonEnv);
    assert.equal(rOv.status, 0, rOv.stderr);
    const ov = JSON.parse(rOv.stdout);
    assert.equal(ov.ok, true);
    assert.equal(ov.followers.summary.platforms_with_data, 4);
    assert.equal(ov.followers.summary.total_followers, 1525 + 820 + 0 + 410);
    const bili = ov.followers.by_platform.find((x) => x.platform === 'bilibili');
    assert.equal(bili.yesterday.new_followers, 2);
    assert.equal(bili.yesterday.unfollowed, null);
    assert.equal(bili.yesterday.net_change, -3);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('W372-3: wb followers import strictly rejects invalid platform, negative/non-int/boolean counts, bad dates, and in-batch duplicate conflicts without partial writes', () => {
  const tmp = makeTmp('wb-w372-bad-');
  const emptyUser = path.join(tmp, 'empty-user');
  fs.mkdirSync(emptyUser, { recursive: true });
  const dbPath = path.join(tmp, 'workbench.sqlite');
  const commonEnv = { WB_USER_DIR: emptyUser, WB_HOME: tmp };

  const badPayloads = [
    { name: 'unsupported platform', data: { items: [{ platform: 'tiktok', total_followers: 100 }] }, re: /不支持的平台/ },
    { name: 'missing total', data: { items: [{ platform: 'douyin', new_followers: 5 }] }, re: /total_followers/ },
    { name: 'negative total', data: { items: [{ platform: 'douyin', total_followers: -1 }] }, re: /非负整数/ },
    { name: 'negative new_followers', data: { items: [{ platform: 'douyin', total_followers: 10, new_followers: -2 }] }, re: /非负整数/ },
    { name: 'negative unfollowed', data: { items: [{ platform: 'douyin', total_followers: 10, unfollowed: -1 }] }, re: /非负整数/ },
    { name: 'float total', data: { items: [{ platform: 'douyin', total_followers: 12.5 }] }, re: /非负整数/ },
    { name: 'boolean total', data: { items: [{ platform: 'douyin', total_followers: true }] }, re: /非负整数/ },
    { name: 'invalid calendar date', data: { items: [{ platform: 'douyin', snapshot_date: '2026-02-30', total_followers: 10 }] }, re: /YYYY-MM-DD/ },
    {
      name: 'in-batch duplicate conflict',
      data: {
        items: [
          { platform: 'xiaohongshu', snapshot_date: '2026-12-16', total_followers: 300 },
          { platform: 'xiaohongshu', snapshot_date: '2026-12-16', total_followers: 305 },
        ],
      },
      re: /重复的平台与日期/,
    },
    {
      name: 'valid first item + invalid second item must write 0 rows',
      data: {
        items: [
          { platform: 'zhihu', snapshot_date: '2026-12-16', total_followers: 500 },
          { platform: 'douyin', snapshot_date: '2026-12-16', total_followers: -10 },
        ],
      },
      re: /非负整数/,
    },
    { name: 'empty array', data: { items: [] }, re: /1 到 60/ },
  ];

  try {
    for (const tc of badPayloads) {
      const fPath = path.join(tmp, `${tc.name.replace(/[^a-z0-9]+/gi, '_')}.json`);
      fs.writeFileSync(fPath, JSON.stringify(tc.data), 'utf8');
      const r = runWbCli(['followers', 'import', '--file', fPath, '--db', dbPath], commonEnv);
      assert.notEqual(r.status, 0, `Expected rejection for ${tc.name}, got exit 0`);
      assert.match(r.stderr, tc.re, `Unexpected stderr for ${tc.name}: ${r.stderr}`);
    }

    // 缺失文件 & 损坏 JSON 也必须报错
    const rMissing = runWbCli(['followers', 'import', '--file', path.join(tmp, 'nope.json'), '--db', dbPath], commonEnv);
    assert.notEqual(rMissing.status, 0);
    const badJsonPath = path.join(tmp, 'broken.json');
    fs.writeFileSync(badJsonPath, '{not json', 'utf8');
    const rBroken = runWbCli(['followers', 'import', '--file', badJsonPath, '--db', dbPath], commonEnv);
    assert.notEqual(rBroken.status, 0);

    // 校验整轮非法尝试后库内仍为 0 行（零脏写）
    const db = openDb(dbPath);
    try {
      const count = db.prepare('SELECT COUNT(*) AS c FROM platform_follower_snapshots').get().c;
      assert.equal(Number(count), 0, '非法批次必须全部回滚/阻断，不得写入半截数据');
    } finally {
      db.close();
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('W372-4: CLI import -> GET /api/overview dashboard round-trip on isolated temp DB, plus API parity on duplicate conflicts', async () => {
  const env = await createTestEnv();
  const tmp = makeTmp('wb-w372-e2e-');
  const emptyUser = path.join(tmp, 'empty-user');
  fs.mkdirSync(emptyUser, { recursive: true });
  try {
    const admin = await loginRole(env.port, env.keys.adminKey);
    const today = todayShanghai();
    const yesterday = addDays(today, -1);

    // 1) 通过 CLI 向隔离测试库导入（无需 token）
    const snapFile = path.join(tmp, 'snapshot.json');
    fs.writeFileSync(
      snapFile,
      JSON.stringify({
        items: [
          { platform: 'xiaohongshu', snapshot_date: yesterday, total_followers: 640, new_followers: 12 },
          { platform: 'channels', snapshot_date: today, total_followers: 280 },
        ],
      }),
      'utf8'
    );

    const rCli = runWbCli(
      ['followers', 'import', '--file', snapFile, '--by', 'social_ops', '--db', env.cfg.db_path],
      { WB_USER_DIR: emptyUser, WB_HOME: env.cfg.home_dir }
    );
    assert.equal(rCli.status, 0, rCli.stderr);

    // 2) 通过工作台现有只读看板接口 GET /api/overview 回查，与 CLI overview 一致
    const rOv = await httpRequest({
      port: env.port,
      method: 'GET',
      path: '/api/overview',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(rOv.status, 200);
    const f = rOv.json.followers;
    assert.equal(f.summary.has_data, true);
    assert.equal(f.summary.platforms_with_data, 2);
    assert.equal(f.summary.total_followers, 640 + 280);
    assert.equal(f.summary.yesterday_new, 12);
    assert.equal(f.summary.yesterday_unfollowed, null);

    const xhs = f.by_platform.find((p) => p.platform === 'xiaohongshu');
    assert.equal(xhs.total_followers, 640);
    assert.equal(xhs.yesterday.new_followers, 12);
    assert.equal(xhs.yesterday.unfollowed, null);

    const ch = f.by_platform.find((p) => p.platform === 'channels');
    assert.equal(ch.total_followers, 280);
    assert.equal(ch.latest_date, today);

    // 3) HTTP API 与 CLI 口径一致：同批重复 (platform, snapshot_date) 必须返回 400
    const botName = env.cfg.bot_names[0];
    const rDupApi = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/metrics/followers',
      headers: { Authorization: `Bearer ${env.keys.botKey}`, 'X-Bot-Name': botName },
      body: {
        items: [
          { platform: 'douyin', snapshot_date: today, total_followers: 100 },
          { platform: 'douyin', snapshot_date: today, total_followers: 120 },
        ],
      },
    });
    assert.equal(rDupApi.status, 400);

    // P2-10: 确认死代码 FOLLOWER_PLATFORMS 已从 src/api/followers.mjs 移除
    assert.equal('FOLLOWER_PLATFORMS' in followersApi, false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    await env.cleanup();
  }
});
