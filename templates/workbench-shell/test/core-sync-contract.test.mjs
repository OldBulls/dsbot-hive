/**
 * 核心基础设施契约与 core-sync 退役验证（test/core-sync-contract.test.mjs）
 *
 * 批 3 起旧单向同步门禁 core-sync.json / scripts/sync-core.mjs 已正式退役，
 * 由私有源仓 scripts/build-public.mjs 的第 0 步源完整性断言与 sync.manifest.json 取代；
 * 本文件保留对三项核心注入能力（日志脱敏、中文运维动作、业务域版本号与资产指纹）的运行时回归验证。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { INSTANCE_ASSET_FILES, INSTANCE_REDACT_RULES } from '../src/server.mjs';
import { createLogger, redactText } from '../src/lib/log.mjs';
import { computeAssetVersion, scanAssetFiles } from '../src/lib/data-version.mjs';
import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import { todayShanghai } from '../src/lib/time.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('core-sync 退役门禁：旧单向脚本 scripts/sync-core.mjs 与 core-sync.json 已清理（由 build-public 源完整性断言取代）', () => {
  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'core-sync.json')), false, 'core-sync.json 应已退役移除');
  assert.equal(fs.existsSync(path.join(REPO_ROOT, 'scripts/sync-core.mjs')), false, 'scripts/sync-core.mjs 应已退役移除');
});

test('asset_version 递归全量指纹（批 3 P1-1 + P2-3）：覆盖全部 views/components/styles，改 views 一字节指纹必变', () => {
  const publicDir = path.join(REPO_ROOT, 'public');
  const scanned = scanAssetFiles(publicDir);
  assert.ok(scanned.length >= 39, `递归扫描应覆盖全部前端资产（实际 ${scanned.length}）`);
  for (const mustHave of [
    'index.html',
    'tokens.css',
    'app.css',
    'mobile.css',
    'shell.js',
    'views/overview.js',
    'views/ops/engine.js',
    'components/api.js',
    'styles/overview.css',
  ]) {
    assert.ok(scanned.includes(mustHave), `资产指纹漏扫：${mustHave}`);
  }
  assert.equal(scanned.includes('sw.js'), false, 'sw.js 应从资产指纹排除');
  assert.deepEqual(INSTANCE_ASSET_FILES, scanned, 'server.mjs 导出清单必须与动态扫描结果一致');

  const systemSrc = fs.readFileSync(path.join(REPO_ROOT, 'src/api/system.mjs'), 'utf8');
  assert.equal(systemSrc.includes('INSTANCE_ASSET_FILES'), false, 'system.mjs 不得再重复硬编码 INSTANCE_ASSET_FILES');

  const tmpPublic = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-asset-ver-'));
  try {
    fs.cpSync(publicDir, tmpPublic, { recursive: true });
    const vBefore = computeAssetVersion(tmpPublic);
    const overviewPath = path.join(tmpPublic, 'views/overview.js');
    const orig = fs.readFileSync(overviewPath, 'utf8');
    fs.writeFileSync(overviewPath, `${orig}\n`, 'utf8');
    const vAfter = computeAssetVersion(tmpPublic);
    assert.notEqual(vAfter, vBefore, '修改 views/overview.js 仅 1 字节后 asset_version 必须变化');

    fs.writeFileSync(overviewPath, orig, 'utf8');
    assert.equal(computeAssetVersion(tmpPublic), vBefore, '还原内容后 asset_version 应恢复原值');
  } finally {
    fs.rmSync(tmpPublic, { recursive: true, force: true });
  }
});

test('核心注入能力回归：日志脱敏、中文运维动作与业务域版本号/资产指纹均正常生效', async () => {
  // 1. 日志脱敏：ckb_ 与 lt_ 均被打码
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-sync-log-'));
  const logFile = path.join(tmpDir, 'test.log');
  try {
    const logger = createLogger(logFile, { redactRules: INSTANCE_REDACT_RULES });
    logger.info('敏感测试 ckb_abcdefgh 与 lt_abcdefgh', { k1: 'ckb_12345678', k2: 'lt_87654321' });
    const written = fs.readFileSync(logFile, 'utf8');
    assert.equal(written.includes('ckb_abcdefgh'), false, '落盘日志不得残留明文 ckb_ 令牌');
    assert.equal(written.includes('lt_abcdefgh'), false, '落盘日志不得残留明文 lt_ 令牌');
    assert.equal(written.includes('ckb_12345678'), false, 'extra 中的 ckb_ 令牌也必须脱敏');
    assert.equal(written.includes('lt_87654321'), false, 'extra 中的 lt_ 令牌也必须脱敏');
    assert.ok(written.includes('ckb_***'), 'ckb_ 令牌应被打码为 ckb_***');
    assert.ok(written.includes('lt_***'), 'lt_ 令牌应被打码为 lt_***');
    const redacted = redactText('audit ckb_abcdefgh lt_abcdefgh');
    assert.ok(redacted.includes('ckb_***') && redacted.includes('lt_***'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 2. 运维动作中文 label_zh + 3. 数据版本域跳变与拆分后资产指纹
  const env = await createTestEnv();
  try {
    const admin = await loginRole(env.port, env.keys.adminKey);
    await env.app.ctx.actions.run('video_keywords_switch', { targetId: 'test', traceId: 'tr_sync_1' }, async () => ({
      message_zh: '关键词已保存',
    }));
    const row = env.app.ctx.db
      .prepare("SELECT action, label_zh FROM ops_actions WHERE action = 'video_keywords_switch' ORDER BY started_at DESC LIMIT 1")
      .get();
    assert.ok(row, 'ops_actions 应写入记录');
    assert.equal(row.label_zh, '更新重点深看关键词', 'label_zh 必须是注入的中文动作名');

    const v1 = await httpRequest({
      port: env.port,
      method: 'GET',
      path: '/api/system/version',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(v1.status, 200);
    assert.equal(v1.json.asset_version, computeAssetVersion(path.join(REPO_ROOT, 'public'), INSTANCE_ASSET_FILES));

    const writeRes = await httpRequest({
      port: env.port,
      method: 'POST',
      path: '/api/metrics/followers',
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
      body: { items: [{ platform: 'zhihu', snapshot_date: todayShanghai(), total_followers: 66 }] },
    });
    assert.equal(writeRes.status, 200);

    const v2 = await httpRequest({
      port: env.port,
      method: 'GET',
      path: '/api/system/version',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(v2.json.version, v1.json.version + 1);
    assert.equal(v2.json.domains.overview, v1.json.domains.overview + 1);
  } finally {
    await env.cleanup();
  }
});
