import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultConfig, loadConfig, resolveHomeDir, DEFAULT_BOT_NAMES } from '../src/config.mjs';
import { openDb } from '../src/db.mjs';
import { createApp } from '../src/server.mjs';
import { randomToken, sha256Hex } from '../src/lib/hash.mjs';
import { todayShanghai } from '../src/lib/time.mjs';
import { resolveExecutable } from '../src/adapters/bin-resolver.mjs';
import { createAdapters, probeCapabilities } from '../src/adapters/index.mjs';
import { HttpKbAdapter } from '../src/adapters/kb/http.mjs';
import { readWechatMpCredentials } from '../src/adapters/platforms/wechat_mp/index.mjs';
import { loadPlatformsConfig } from '../src/lib/rules-loader.mjs';
import { httpRequest, loginRole } from './helpers.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('§1.4 bin-resolver 4-step resolution distinguishes config / path / not_reachable / not_installed', () => {
  const dirConfig = fs.mkdtempSync(path.join(os.tmpdir(), 'wb2-cfg-'));
  const dirPath = fs.mkdtempSync(path.join(os.tmpdir(), 'wb2-path-'));
  const dirCommon = fs.mkdtempSync(path.join(os.tmpdir(), 'wb2-common-'));
  const dirEmpty = fs.mkdtempSync(path.join(os.tmpdir(), 'wb2-empty-'));
  try {
    const ext = process.platform === 'win32' ? '.cmd' : '';
    const binCfg = path.join(dirConfig, `my-tool${ext}`);
    const binPath = path.join(dirPath, `my-tool${ext}`);
    const binCommon = path.join(dirCommon, `my-tool${ext}`);
    for (const f of [binCfg, binPath, binCommon]) {
      fs.writeFileSync(f, process.platform === 'win32' ? '@echo off\r\nexit /b 0\r\n' : '#!/bin/sh\nexit 0\n', { mode: 0o755 });
      if (process.platform !== 'win32') fs.chmodSync(f, 0o755);
    }

    // Step 1: configured absolute path wins
    const r1 = resolveExecutable('my-tool', binCfg, {
      platform: process.platform,
      envPath: dirPath,
      commonDirs: [dirCommon],
    });
    assert.equal(r1.ok, true);
    assert.equal(r1.source, 'config');
    assert.equal(r1.path, binCfg);

    // Step 2: PATH fallback
    const r2 = resolveExecutable('my-tool', '', {
      platform: process.platform,
      envPath: dirPath,
      commonDirs: [dirCommon],
    });
    assert.equal(r2.ok, true);
    assert.equal(r2.source, 'path');
    assert.equal(r2.path, binPath);

    // Step 3: common dir -> not_reachable (NEVER auto-adopt)
    const r3 = resolveExecutable('my-tool', '', {
      platform: process.platform,
      envPath: dirEmpty,
      commonDirs: [dirCommon],
    });
    assert.equal(r3.ok, false);
    assert.equal(r3.status, 'not_reachable');
    assert.equal(r3.path, null);
    assert.equal(r3.detectedPath, binCommon);

    // Step 4: nowhere -> not_installed
    const r4 = resolveExecutable('nonexistent-tool-xyz', '', {
      platform: process.platform,
      envPath: dirEmpty,
      commonDirs: [dirCommon],
    });
    assert.equal(r4.ok, false);
    assert.equal(r4.status, 'not_installed');
    assert.equal(r4.path, null);
  } finally {
    fs.rmSync(dirConfig, { recursive: true, force: true });
    fs.rmSync(dirPath, { recursive: true, force: true });
    fs.rmSync(dirCommon, { recursive: true, force: true });
    fs.rmSync(dirEmpty, { recursive: true, force: true });
  }
});

test('§1.4 / §11.11 #8: zero-user default startup opens all 6 views, shows Chinese empty states, and reports 0 detectable platforms', async () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'wb2-zero-user-home-'));
  const missingUserDir = path.join(tmpHome, 'no-such-user-dir');
  fs.chmodSync(tmpHome, 0o700);
  for (const sub of ['logs', 'exports', 'backups']) {
    fs.mkdirSync(path.join(tmpHome, sub), { recursive: true, mode: 0o700 });
  }

  const adminKey = `wba_${randomToken(24)}`;
  const readonlyKey = `wbr_${randomToken(24)}`;
  const botKey = `wbb_${randomToken(24)}`;

  const cfgObj = defaultConfig(
    {
      admin_sha256: sha256Hex(adminKey),
      readonly_sha256: sha256Hex(readonlyKey),
      bot_sha256: sha256Hex(botKey),
    },
    { userDir: missingUserDir }
  );
  const cfgPath = path.join(tmpHome, 'config.json');
  fs.writeFileSync(cfgPath, JSON.stringify(cfgObj, null, 2), { mode: 0o600 });
  fs.chmodSync(cfgPath, 0o600);

  const prevPort = process.env.WB_TEST_PORT;
  const prevUserDir = process.env.WB_USER_DIR;
  process.env.WB_TEST_PORT = '0';
  process.env.WB_USER_DIR = missingUserDir;
  let app = null;

  try {
    const cfg = loadConfig(tmpHome, { userDir: missingUserDir });
    assert.equal(cfg.has_user_config, false);
    assert.equal(cfg.brand.name, '我的工作台');
    assert.equal(cfg.publishDetect.deep.enabled, false);
    assert.equal(cfg.publishDetect.match.l4Fallback, false);

    app = createApp(cfg, { startTimers: false });
    const { port } = await app.listen(0);

    // 1) /api/health & /api/config/public & /api/system/capabilities 零报错
    const hRes = await httpRequest({ port, method: 'GET', path: '/api/health' });
    assert.equal(hRes.status, 200);
    assert.equal(hRes.json.ok, true);

    const pubCfg = await httpRequest({ port, method: 'GET', path: '/api/config/public' });
    assert.equal(pubCfg.status, 200);
    assert.equal(pubCfg.json.brand.name, '我的工作台');
    assert.equal(pubCfg.json.brand.greetingName, '');

    const capRes = await httpRequest({ port, method: 'GET', path: '/api/system/capabilities' });
    assert.equal(capRes.status, 200);
    assert.equal(capRes.json.publishDetectChannels, 0, '无 user/ 默认启动可检测平台数必须为 0');
    assert.equal(capRes.json.session, 'manual');
    assert.equal(capRes.json.videoAi, 'none');

    // 2) 登录管理员后，全部 6 个业务页面 + 外部依赖接口全部 200 且中文空状态
    const admin = await loginRole(port, adminKey);
    assert.equal(admin.status, 200);

    const endpoints = [
      '/',
      '/api/overview',
      '/api/works',
      '/api/calendar',
      '/api/kb/inspirations',
      '/api/qa/questions',
      '/api/leads',
      '/api/ops/automation',
      '/api/ops/sync',
      '/api/ops/video-mode',
      '/api/ops/attention',
      '/api/ops/faults',
      '/api/system/health',
      '/api/works/live-detect-status',
    ];
    for (const ep of endpoints) {
      const r = await httpRequest({ port, method: 'GET', path: ep, headers: { Cookie: admin.cookie } });
      assert.equal(r.status, 200, `${ep} 在无 user/ 启动时必须返回 200（实际 ${r.status}）`);
    }

    // 外部依赖接口中文空状态检查
    const inspRes = await httpRequest({ port, method: 'GET', path: '/api/kb/inspirations', headers: { Cookie: admin.cookie } });
    assert.equal(Array.isArray(inspRes.json.items), true);
    assert.equal(inspRes.json.items.length, 0);

    const syncRes = await httpRequest({ port, method: 'GET', path: '/api/ops/sync', headers: { Cookie: admin.cookie } });
    assert.equal(syncRes.json.mode, 'manual');
    assert.ok(String(syncRes.json.message_zh || '').length > 0, '手动会话模式必须返回中文空状态说明');

    const vidRes = await httpRequest({ port, method: 'GET', path: '/api/ops/video-mode', headers: { Cookie: admin.cookie } });
    assert.equal(vidRes.json.available, false);
    assert.equal(vidRes.json.mode, 'none');
    assert.ok(String(vidRes.json.message_zh || '').length > 0, '未启用视频能力必须返回中文空状态说明');

    const liveSt = await httpRequest({ port, method: 'GET', path: '/api/works/live-detect-status', headers: { Cookie: admin.cookie } });
    assert.equal(liveSt.json.enabledChannelCount, 0, '默认零配置下 enabledChannelCount 必须为 0');
    for (const [fam, info] of Object.entries(liveSt.json.last_channels || {})) {
      assert.ok(
        info.status_label_zh && /[\u4e00-\u9fa5]/.test(info.status_label_zh),
        `平台 ${fam} 必须提供中文 status_label_zh（实得 ${JSON.stringify(info)}）`
      );
    }

    // 3) 零出站请求测试：对空库跑一轮发布检测，0 请求且无错
    const round = await app.ctx.publishDetect.runDetectRound({ mode: 'both' });
    assert.equal(round.ok, true);
    assert.equal(round.skipped, 'no_pending_works');
  } finally {
    if (app) await app.close();
    if (prevPort === undefined) delete process.env.WB_TEST_PORT;
    else process.env.WB_TEST_PORT = prevPort;
    if (prevUserDir === undefined) delete process.env.WB_USER_DIR;
    else process.env.WB_USER_DIR = prevUserDir;
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('adapters factory gracefully degrades obsidian-local/none KB and probeCapabilities reports adapter states', async () => {
  const tmpVault = fs.mkdtempSync(path.join(os.tmpdir(), 'wb2-vault-'));
  try {
    fs.writeFileSync(path.join(tmpVault, 'sample-note.md'), '# 示例选题笔记\n\n这是本地 Markdown 笔记内容。\n', 'utf8');

    const adaptersLocal = createAdapters({
      adapters: {
        kb: { mode: 'obsidian-local', vaultDir: tmpVault },
        session: { mode: 'manual' },
        mediaProbe: { ffprobe: '' },
        videoAi: { mode: 'none' },
        supervisor: { mode: 'none' },
      },
      kb: { mode: 'obsidian-local', vault_dir: tmpVault },
    });
    assert.equal(adaptersLocal.kb.available(), true);
    const list = await adaptersLocal.kb.inspirations();
    assert.equal(list.data.items.length, 1);
    assert.equal(list.data.items[0].title, '示例选题笔记');

    const caps = await probeCapabilities(
      { adapters: { kb: { mode: 'obsidian-local' }, session: { mode: 'manual' }, videoAi: { mode: 'none' }, supervisor: { mode: 'none' } } },
      { adapters: adaptersLocal, resolveOpts: { envPath: '/nonexistent', commonDirs: ['/nonexistent'] } }
    );
    assert.equal(caps.kb, 'obsidian-local');
    assert.equal(caps.kbAvailable, true);
    assert.equal(caps.mediaProbe, false);
    assert.equal(caps.mediaProbeReason, 'not_installed');
    assert.equal(caps.egoBrowserReason, 'not_installed');
    assert.equal(caps.publishDetectChannels, 0);
  } finally {
    fs.rmSync(tmpVault, { recursive: true, force: true });
  }
});

test('P2-2: platforms.overrides merges custom platforms, patches existing families, disables removed ones, and flows to /api/config/public', async () => {
  const tmpUser = fs.mkdtempSync(path.join(os.tmpdir(), 'wb2-plat-ov-'));
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'wb2-plat-home-'));
  const prevUserDir = process.env.WB_USER_DIR;
  const prevPort = process.env.WB_TEST_PORT;
  let app = null;
  try {
    fs.chmodSync(tmpHome, 0o700);
    for (const sub of ['logs', 'exports', 'backups']) {
      fs.mkdirSync(path.join(tmpHome, sub), { recursive: true, mode: 0o700 });
    }
    fs.writeFileSync(
      path.join(tmpUser, 'workbench.json'),
      JSON.stringify(
        {
          schemaVersion: 2,
          platforms: {
            use: ['douyin', 'podcast_custom'],
            overrides: {
              douyin: { label: '自定义短视频', defaultAssignee: '自建剪辑师' },
              podcast_custom: { label: '小宇宙播客', creatorUrl: 'https://podcaster.xiaoyuzhoufm.com/', isVideo: false },
              bilibili: { disabled: true },
            },
          },
        },
        null,
        2
      ),
      'utf8'
    );

    const compiled = loadPlatformsConfig({ userDir: tmpUser });
    assert.equal(compiled.familiesById.get('douyin')?.label, '自定义短视频');
    assert.equal(compiled.familiesById.get('douyin')?.defaultAssignee, '自建剪辑师');
    assert.equal(compiled.familiesById.get('podcast_custom')?.label, '小宇宙播客');
    assert.ok(compiled.variantsById.has('podcast_custom'));
    assert.equal(compiled.familiesById.has('bilibili'), false);

    // 端到端走 /api/config/public 验证真实下发
    const adminKey = `wba_ov_${randomToken(24)}`;
    const roKey = `wbr_ov_${randomToken(24)}`;
    const botKey = `wbb_ov_${randomToken(24)}`;
    const cfgObj = defaultConfig(
      {
        admin_sha256: sha256Hex(adminKey),
        readonly_sha256: sha256Hex(roKey),
        bot_sha256: sha256Hex(botKey),
      },
      { userDir: tmpUser }
    );
    const cfgPath = path.join(tmpHome, 'config.json');
    fs.writeFileSync(cfgPath, JSON.stringify(cfgObj, null, 2), { mode: 0o600 });
    fs.chmodSync(cfgPath, 0o600);

    process.env.WB_USER_DIR = tmpUser;
    process.env.WB_TEST_PORT = '0';
    const loadedCfg = loadConfig(tmpHome);
    loadedCfg.home_dir = tmpHome;
    loadedCfg.db_path = path.join(tmpHome, 'workbench.sqlite');
    loadedCfg.logs_dir = path.join(tmpHome, 'logs');
    loadedCfg.exports_dir = path.join(tmpHome, 'exports');
    loadedCfg.backups_dir = path.join(tmpHome, 'backups');
    app = createApp(loadedCfg, { startTimers: false });
    const addr = await app.listen(0);
    const port = addr.port;

    const pub = await httpRequest({ port, method: 'GET', path: '/api/config/public' });
    assert.equal(pub.status, 200);
    assert.deepEqual(pub.json.platforms.use, ['douyin', 'podcast_custom']);
    const famMap = new Map(pub.json.platforms.families.map((f) => [f.id, f]));
    assert.equal(famMap.get('douyin')?.label, '自定义短视频');
    assert.equal(famMap.get('podcast_custom')?.label, '小宇宙播客');
    assert.equal(famMap.has('bilibili'), false);
  } finally {
    if (app) await app.close();
    if (prevPort === undefined) delete process.env.WB_TEST_PORT;
    else process.env.WB_TEST_PORT = prevPort;
    if (prevUserDir === undefined) delete process.env.WB_USER_DIR;
    else process.env.WB_USER_DIR = prevUserDir;
    fs.rmSync(tmpUser, { recursive: true, force: true });
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('loadConfig falls back to DEFAULT_BOT_NAMES when config.json omits bot_names and resolveHomeDir reads user homeDir', async () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'wb2-botnames-home-'));
  const tmpUser = fs.mkdtempSync(path.join(os.tmpdir(), 'wb2-botnames-user-'));
  for (const sub of ['logs', 'exports', 'backups']) {
    fs.mkdirSync(path.join(tmpHome, sub), { recursive: true, mode: 0o700 });
  }
  const prevPort = process.env.WB_TEST_PORT;
  const prevWbHome = process.env.WB_HOME;
  const prevWorkHome = process.env.WORKBENCH_HOME;
  const prevUserDir = process.env.WB_USER_DIR;
  let app = null;

  try {
    fs.writeFileSync(
      path.join(tmpUser, 'workbench.json'),
      JSON.stringify({ schema: 2, homeDir: tmpHome }, null, 2),
      'utf8'
    );
    delete process.env.WB_HOME;
    delete process.env.WORKBENCH_HOME;
    assert.equal(resolveHomeDir({ userDir: tmpUser }), path.resolve(tmpHome));

    const adminKey = `wba_min_${randomToken(24)}`;
    const roKey = `wbr_min_${randomToken(24)}`;
    const botKey = `wbb_min_${randomToken(24)}`;
    // 模拟未写入 bot_names 的精简 config.json
    const minimalCfg = {
      version: 2,
      schema: 2,
      listen: { host: '127.0.0.1', port: 0 },
      allowed_hosts: ['127.0.0.1', 'localhost'],
      keys: {
        admin_sha256: sha256Hex(adminKey),
        readonly_sha256: sha256Hex(roKey),
        bot_sha256: sha256Hex(botKey),
      },
      session_ttl_sec: 604800,
    };
    const cfgPath = path.join(tmpHome, 'config.json');
    fs.writeFileSync(cfgPath, JSON.stringify(minimalCfg, null, 2), { mode: 0o600 });
    fs.chmodSync(cfgPath, 0o600);

    process.env.WB_TEST_PORT = '0';
    process.env.WB_USER_DIR = tmpUser;
    const loaded = loadConfig(tmpHome, { userDir: tmpUser });
    assert.deepEqual(loaded.bot_names, [...DEFAULT_BOT_NAMES]);

    app = createApp(loaded, { startTimers: false });
    const { port } = await app.listen(0);

    const okRes = await httpRequest({
      port,
      method: 'GET',
      path: '/api/works/production-queue?undispatched=1',
      headers: {
        Authorization: `Bearer ${botKey}`,
        'X-Bot-Name': 'growth',
      },
    });
    assert.equal(okRes.status, 200);

    const noNameRes = await httpRequest({
      port,
      method: 'GET',
      path: '/api/works/production-queue?undispatched=1',
      headers: {
        Authorization: `Bearer ${botKey}`,
      },
    });
    assert.equal(noNameRes.status, 403);
  } finally {
    if (app) await app.close();
    if (prevPort === undefined) delete process.env.WB_TEST_PORT;
    else process.env.WB_TEST_PORT = prevPort;
    if (prevWbHome === undefined) delete process.env.WB_HOME;
    else process.env.WB_HOME = prevWbHome;
    if (prevWorkHome === undefined) delete process.env.WORKBENCH_HOME;
    else process.env.WORKBENCH_HOME = prevWorkHome;
    if (prevUserDir === undefined) delete process.env.WB_USER_DIR;
    else process.env.WB_USER_DIR = prevUserDir;
    fs.rmSync(tmpHome, { recursive: true, force: true });
    fs.rmSync(tmpUser, { recursive: true, force: true });
  }
});

test('W316: win32 skips POSIX 0600 checks in config/kb-http/wechat_mp while POSIX enforces 0600, and wechat_mp reads universal secret files', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb2-win32-perms-'));
  const prevAppId = process.env.WECHAT_MP_APPID;
  const prevAppSecret = process.env.WECHAT_MP_APPSECRET;
  const prevDshAppId = process.env.DSH_SECRET_WECHAT_MP_APPID;
  const prevDshAppSecret = process.env.DSH_SECRET_WECHAT_MP_APPSECRET;
  delete process.env.WECHAT_MP_APPID;
  delete process.env.WECHAT_MP_APPSECRET;
  delete process.env.DSH_SECRET_WECHAT_MP_APPID;
  delete process.env.DSH_SECRET_WECHAT_MP_APPSECRET;

  try {
    const cfgObj = defaultConfig({
      admin_sha256: sha256Hex('wba_win32_test'),
      readonly_sha256: sha256Hex('wbr_win32_test'),
      bot_sha256: sha256Hex('wbb_win32_test'),
    });
    const cfgPath = path.join(tmpDir, 'config.json');
    fs.writeFileSync(cfgPath, JSON.stringify(cfgObj, null, 2), { mode: 0o644 });
    if (process.platform !== 'win32') fs.chmodSync(cfgPath, 0o644);

    // 1. config.json: win32 放行 0644（模拟 Windows 0666），POSIX 严格拒绝
    const winCfg = loadConfig(tmpDir, { platform: 'win32', userDir: path.join(tmpDir, 'no-user') });
    assert.ok(winCfg.version === 1 || winCfg.version === 2);
    if (process.platform !== 'win32') {
      assert.throws(() => loadConfig(tmpDir, { platform: 'darwin', userDir: path.join(tmpDir, 'no-user') }), /CONFIG_PERMS_INVALID|0600/);
    }

    // 2. kb/http.mjs: win32 放行 0644 tokenFile，POSIX 严格拒绝
    const kbTok = path.join(tmpDir, 'kb.token');
    fs.writeFileSync(kbTok, 'ckb_win32_token_demo\n', { mode: 0o644 });
    if (process.platform !== 'win32') fs.chmodSync(kbTok, 0o644);
    const kbWin = new HttpKbAdapter({ kb: { base_url: 'http://127.0.0.1:19999', token_file: kbTok } }, null, { platform: 'win32' });
    assert.equal(kbWin._readToken(), 'ckb_win32_token_demo');
    if (process.platform !== 'win32') {
      const kbPosix = new HttpKbAdapter({ kb: { base_url: 'http://127.0.0.1:19999', token_file: kbTok } }, null, { platform: 'darwin' });
      assert.throws(() => kbPosix._readToken(), /0600/);
    }

    // 3. wechat_mp/index.mjs: win32 放行 0644 json，POSIX 拒绝；并支持读取全 CLI 通用密钥文件目录
    const wxJson = path.join(tmpDir, 'wechat_mp.json');
    fs.writeFileSync(wxJson, JSON.stringify({ appid: 'wx_demo_id', secret: 'wx_demo_sec' }), { mode: 0o644 });
    if (process.platform !== 'win32') fs.chmodSync(wxJson, 0o644);
    const emptySecDir = path.join(tmpDir, 'empty-secrets');
    fs.mkdirSync(emptySecDir, { recursive: true });

    const wxWin = readWechatMpCredentials(
      { publish_detect: { wechat_secret_file: wxJson, secrets_dir: emptySecDir } },
      { platform: 'win32' }
    );
    assert.equal(wxWin.appid, 'wx_demo_id');
    assert.equal(wxWin.source, 'file');
    if (process.platform !== 'win32') {
      const wxPosix = readWechatMpCredentials(
        { publish_detect: { wechat_secret_file: wxJson, secrets_dir: emptySecDir } },
        { platform: 'darwin' }
      );
      assert.equal(wxPosix.error, 'wechat_secret_perms_invalid');
    }

    // 4. 通用密钥目录读取 WECHAT_MP_APPID + WECHAT_MP_APPSECRET
    const hiveSecDir = path.join(tmpDir, 'hive-secrets');
    fs.mkdirSync(hiveSecDir, { recursive: true, mode: 0o700 });
    const fId = path.join(hiveSecDir, 'WECHAT_MP_APPID');
    const fSec = path.join(hiveSecDir, 'WECHAT_MP_APPSECRET');
    fs.writeFileSync(fId, 'wx_hive_id\n', { mode: 0o600 });
    fs.writeFileSync(fSec, 'wx_hive_sec\n', { mode: 0o600 });
    if (process.platform !== 'win32') {
      fs.chmodSync(fId, 0o600);
      fs.chmodSync(fSec, 0o600);
    }
    const wxHive = readWechatMpCredentials({ publish_detect: { secrets_dir: hiveSecDir } });
    assert.equal(wxHive.appid, 'wx_hive_id');
    assert.equal(wxHive.secret, 'wx_hive_sec');
    assert.equal(wxHive.source, 'secret_file');
  } finally {
    if (prevAppId !== undefined) process.env.WECHAT_MP_APPID = prevAppId;
    if (prevAppSecret !== undefined) process.env.WECHAT_MP_APPSECRET = prevAppSecret;
    if (prevDshAppId !== undefined) process.env.DSH_SECRET_WECHAT_MP_APPID = prevDshAppId;
    if (prevDshAppSecret !== undefined) process.env.DSH_SECRET_WECHAT_MP_APPSECRET = prevDshAppSecret;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('W316: bin/wb.mjs works queue --undispatched and works dispatch work cross-platform and idempotently', () => {
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'wb2-cli-works-'));
  const tmpUser = fs.mkdtempSync(path.join(os.tmpdir(), 'wb2-cli-works-user-'));
  try {
    for (const sub of ['logs', 'exports', 'backups']) {
      fs.mkdirSync(path.join(tmpHome, sub), { recursive: true, mode: 0o700 });
    }
    const cfgObj = defaultConfig({
      admin_sha256: sha256Hex('wba_cli'),
      readonly_sha256: sha256Hex('wbr_cli'),
      bot_sha256: sha256Hex('wbb_cli'),
    });
    const cfgPath = path.join(tmpHome, 'config.json');
    fs.writeFileSync(cfgPath, JSON.stringify(cfgObj, null, 2), { mode: 0o600 });
    if (process.platform !== 'win32') fs.chmodSync(cfgPath, 0o600);

    const db = openDb(path.join(tmpHome, 'workbench.sqlite'));
    const today = todayShanghai();
    const now = Date.now();
    db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, compliance_level, version, created_by, created_at, updated_at)
       VALUES ('wk_cli_1', 'ext:cli1', 'douyin', 'C', '跨平台队列选题1', 'idea', ?, 'green', 1, 'test', ?, ?)`
    ).run(today, now, now);
    db.close();

    const env = { ...process.env, WB_HOME: tmpHome, WB_USER_DIR: tmpUser };
    const wbCli = path.join(REPO_ROOT, 'bin', 'wb.mjs');

    const q1 = JSON.parse(
      execFileSync(process.execPath, [wbCli, 'works', 'queue', '--undispatched', '--limit', '5'], { env, encoding: 'utf8' })
    );
    assert.equal(q1.total, 1);
    assert.equal(q1.items[0].id, 'wk_cli_1');
    assert.equal(q1.items[0].dispatched, false);

    const d1 = JSON.parse(
      execFileSync(process.execPath, [wbCli, 'works', 'dispatch', 'wk_cli_1', '--to', '视频剪辑'], { env, encoding: 'utf8' })
    );
    assert.equal(d1.ok, true);
    assert.equal(d1.dispatched, true);
    assert.equal(d1.already_dispatched, false);
    assert.equal(d1.dispatched_to, '视频剪辑');

    // 幂等重复派单不覆盖
    const d2 = JSON.parse(
      execFileSync(process.execPath, [wbCli, 'works', 'dispatch', 'wk_cli_1', '--to', '其他Bot'], { env, encoding: 'utf8' })
    );
    assert.equal(d2.ok, true);
    assert.equal(d2.already_dispatched, true);
    assert.equal(d2.dispatched_to, '视频剪辑');

    const q2 = JSON.parse(
      execFileSync(process.execPath, [wbCli, 'works', 'queue', '--undispatched'], { env, encoding: 'utf8' })
    );
    assert.equal(q2.total, 0);
  } finally {
    fs.rmSync(tmpHome, { recursive: true, force: true });
    fs.rmSync(tmpUser, { recursive: true, force: true });
  }
});
