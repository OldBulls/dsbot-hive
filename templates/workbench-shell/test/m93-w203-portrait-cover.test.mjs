import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import { applyMigrations } from '../src/db.mjs';
import { importLedger } from '../src/importers/ledger.mjs';
import { runComplianceCheck } from '../src/rules/engine.mjs';

import {
  registerPlatformsConfig,
  coverArClassOfPlatform,
  heroCoverPathOfWork,
  heroCoverArClassOfWork,
  heroCoverTierClassOfWork,
} from '../public/components/platforms.js';
import { readAllFrontendJs, readAllFrontendCss, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLATFORMS_DEFAULT = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'rules/platforms.default.json'), 'utf8')
);
registerPlatformsConfig({ platforms: PLATFORMS_DEFAULT });

// 最小有效 1x1 PNG（仅用于占位资产路径校验与合规验证隔离）
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

test('W203-1 migration 0009 is idempotent, defaults legacy works to NULL, and ledger import leaves cover_portrait_path intact', async () => {
  const env = await createTestEnv();
  try {
    const { app, tmpDir, cfg } = env;
    const db = app.ctx.db;

    const cols = db.prepare('PRAGMA table_info(works)').all().map((c) => c.name);
    assert.ok(cols.includes('cover_portrait_path'), 'works 表必须存在 cover_portrait_path 列');

    const mig3 = db.prepare('SELECT version, name, checksum FROM schema_migrations WHERE version = 3').get();
    assert.ok(mig3 && mig3.name === '0003_content_core.sql');

    // 幂等重复迁移不得报错，且既有迁移记录完整无篡改、数量不变
    const migCountBefore = Number(db.prepare('SELECT COUNT(*) AS c FROM schema_migrations').get().c);
    assert.equal(migCountBefore, 5, '2.0 公开迁移链应包含 0001–0005 共 5 条迁移');
    assert.doesNotThrow(() => applyMigrations(db));
    const migCountAfter = Number(db.prepare('SELECT COUNT(*) AS c FROM schema_migrations').get().c);
    assert.equal(migCountAfter, migCountBefore);

    // 准备合法资产目录
    const assetRoot = path.join(tmpDir, 'assets');
    const posterDir = path.join(assetRoot, '视觉海报');
    fs.mkdirSync(posterDir, { recursive: true });
    fs.writeFileSync(path.join(posterDir, 'mp-portrait.png'), TINY_PNG);
    cfg.asset_root = assetRoot;

    // 台账导入不强制要求 cover_portrait_path，默认 NULL
    const ledgerPath = path.join(tmpDir, 'ledger.md');
    const makeLedger = (note) =>
      [
        '# 发布台账',
        '',
        '| 日期 | 平台 | 变现线 | 标题 | 本地素材路径 | 状态 | 备注 |',
        '|---|---|---|---|---|---|---|',
        `| 2026-12-14 | 微信公众号 | B端 | 公众号双封面导入测试文章 |  | 草稿就绪 | ${note} |`,
        '',
      ].join('\n');
    fs.writeFileSync(ledgerPath, makeLedger('首导'), 'utf8');
    importLedger(db, cfg, { sourcePath: ledgerPath });

    const created = db.prepare("SELECT id, cover_portrait_path FROM works WHERE platform = 'wechat_mp'").get();
    assert.equal(created.cover_portrait_path, null, '台账导入新作品 cover_portrait_path 应默认为 NULL');

    // 手动写入竖版封面后重导台账，不得把 cover_portrait_path 抹掉
    db.prepare('UPDATE works SET cover_portrait_path = ? WHERE id = ?').run('视觉海报/mp-portrait.png', created.id);
    fs.writeFileSync(ledgerPath, makeLedger('二导更新备注'), 'utf8');
    importLedger(db, cfg, { sourcePath: ledgerPath });
    const afterReimport = db.prepare('SELECT cover_portrait_path FROM works WHERE id = ?').get(created.id);
    assert.equal(afterReimport.cover_portrait_path, '视觉海报/mp-portrait.png', '重导台账不得抹掉已设置的竖版封面');
  } finally {
    await env.cleanup();
  }
});

test('W203-2 API create/update/detail/list supports cover_portrait_path with path guard and keeps compliance rules unaffected', async () => {
  const env = await createTestEnv();
  try {
    const { app, port, tmpDir, cfg, keys } = env;
    const assetRoot = path.join(tmpDir, 'assets');
    const posterDir = path.join(assetRoot, '视觉海报');
    fs.mkdirSync(posterDir, { recursive: true });
    fs.writeFileSync(path.join(posterDir, 'wx-wide.png'), TINY_PNG);
    fs.writeFileSync(path.join(posterDir, 'wx-portrait.png'), TINY_PNG);
    fs.writeFileSync(path.join(posterDir, 'wx-portrait-v2.png'), TINY_PNG);
    cfg.asset_root = assetRoot;

    const admin = await loginRole(port, keys.adminKey);
    assert.equal(admin.status, 200);

    // 1. Bot 创建作品写入横版 + 竖版双封面
    const botCreate = await httpRequest({
      port,
      method: 'POST',
      path: '/api/bot/works',
      headers: {
        Authorization: `Bearer ${keys.botKey}`,
        'X-Bot-Name': 'shiyi',
        'Idempotency-Key': 'w203_create_dual_cover_01',
      },
      body: {
        ext_key: 'ext:w203_wx_dual',
        platform: 'wechat_mp',
        line: 'B',
        title: '公众号双封面测试作品',
        status: 'drafting', // 改封面发生在送审前，待发布状态禁止改动受审材料。
        plan_date: '2026-12-14',
        cover_path: '视觉海报/wx-wide.png',
        cover_portrait_path: '视觉海报/wx-portrait.png',
      },
    });
    assert.equal(botCreate.status, 201);
    const workId = botCreate.json.work.id;
    assert.equal(botCreate.json.work.cover_path, '视觉海报/wx-wide.png');
    assert.equal(botCreate.json.work.cover_portrait_path, '视觉海报/wx-portrait.png');

    // 2. 列表与详情均返回 cover_portrait_path
    const listRes = await httpRequest({
      port,
      method: 'GET',
      path: '/api/works?platform=wechat_mp',
      headers: { Cookie: admin.cookie },
    });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.json.items[0].cover_portrait_path, '视觉海报/wx-portrait.png');

    const detailRes = await httpRequest({
      port,
      method: 'GET',
      path: `/api/works/${workId}`,
      headers: { Cookie: admin.cookie },
    });
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.json.work.cover_portrait_path, '视觉海报/wx-portrait.png');

    // 3. UI PATCH 可更新 cover_portrait_path，且阻止路径穿越
    const badPatch = await httpRequest({
      port,
      method: 'PATCH',
      path: `/api/works/${workId}`,
      headers: {
        Origin: `http://127.0.0.1:${port}`,
        Cookie: admin.cookie,
        'X-CSRF-Token': admin.csrf,
        'If-Match': `"${detailRes.json.work.version}"`,
      },
      body: { cover_portrait_path: '../etc/passwd' },
    });
    assert.ok(badPatch.status === 400 || badPatch.status === 403, '非法路径必须被拦截');

    const goodPatch = await httpRequest({
      port,
      method: 'PATCH',
      path: `/api/works/${workId}`,
      headers: {
        Origin: `http://127.0.0.1:${port}`,
        Cookie: admin.cookie,
        'X-CSRF-Token': admin.csrf,
        'If-Match': `"${detailRes.json.work.version}"`,
      },
      body: { cover_portrait_path: '视觉海报/wx-portrait-v2.png' },
    });
    assert.equal(goodPatch.status, 200);
    assert.equal(goodPatch.json.work.cover_portrait_path, '视觉海报/wx-portrait-v2.png');

    // 4. PATCH 传 null 可清空回落
    const clearPatch = await httpRequest({
      port,
      method: 'PATCH',
      path: `/api/works/${workId}`,
      headers: {
        Origin: `http://127.0.0.1:${port}`,
        Cookie: admin.cookie,
        'X-CSRF-Token': admin.csrf,
        'If-Match': `"${goodPatch.json.work.version}"`,
      },
      body: { cover_portrait_path: null },
    });
    assert.equal(clearPatch.status, 200);
    assert.equal(clearPatch.json.work.cover_portrait_path, null);

    // 5. 合规检查不受 cover_portrait_path 存在与否影响
    const row = app.ctx.db.prepare('SELECT * FROM works WHERE id = ?').get(workId);
    const c1 = await runComplianceCheck({ ...row, cover_portrait_path: null }, cfg);
    const c2 = await runComplianceCheck({ ...row, cover_portrait_path: '视觉海报/wx-portrait.png' }, cfg);
    assert.equal(c1.level, c2.level);
    assert.deepEqual(c1.result.hits, c2.result.hits);
  } finally {
    await env.cleanup();
  }
});

test('W203-3 Hero prefers portrait ar-3x4 when cover_portrait_path is set, falls back to platform default otherwise, and keeps CSS/style invariants', () => {
  const appJs = readAllFrontendJs();
  const appCss = readAllFrontendCss();

  // 1. 平台规格配置中公众号封面比例仍为 ar-235x1，且直接验证 components/platforms.js 导出函数
  const mpFam = PLATFORMS_DEFAULT.families.find((f) => f.id === 'wechat_mp');
  assert.equal(mpFam?.coverAr, 'ar-235x1');
  assert.equal(coverArClassOfPlatform('wechat_mp'), 'ar-235x1');

  // 有竖版封面：公众号切 ar-3x4 + is-portrait-cover，优先加载竖版图
  const wxDual = { platform: 'wechat_mp', cover_path: '视觉海报/wide.png', cover_portrait_path: '视觉海报/portrait.png' };
  assert.equal(heroCoverPathOfWork(wxDual), '视觉海报/portrait.png');
  assert.equal(heroCoverArClassOfWork(wxDual), 'ar-3x4');
  assert.equal(heroCoverTierClassOfWork(wxDual), 'is-portrait-cover');

  // 无竖版封面：公众号回落 ar-235x1 + is-landscape-cover
  const wxWideOnly = { platform: 'wechat_mp', cover_path: '视觉海报/wide.png', cover_portrait_path: null };
  assert.equal(heroCoverPathOfWork(wxWideOnly), '视觉海报/wide.png');
  assert.equal(heroCoverArClassOfWork(wxWideOnly), 'ar-235x1');
  assert.equal(heroCoverTierClassOfWork(wxWideOnly), 'is-landscape-cover');

  // 其他平台无竖版时全部保持既有默认
  for (const [plat, ar, tier] of [
    ['douyin', 'ar-3x4', 'is-portrait-cover'],
    ['xhs_note', 'ar-3x4', 'is-portrait-cover'],
    ['channels', 'ar-6x7', 'is-portrait-cover'],
    ['bilibili', 'ar-16x9', 'is-landscape-cover'],
    ['zhihu_article', 'ar-16x9', 'is-landscape-cover'],
  ]) {
    const w = { platform: plat, cover_path: '视觉海报/c.png', cover_portrait_path: null };
    assert.equal(heroCoverArClassOfWork(w), ar);
    assert.equal(heroCoverTierClassOfWork(w), tier);
  }

  // 3. 复用现有 .is-portrait-cover.ar-3x4 与 view-transition，零内联 style，除 tokens.css 外裸色守恒 <= 17
  assert.ok(appCss.includes('.px-hero-stage .cv.is-portrait-cover.ar-3x4'));
  assert.ok(appCss.includes('view-transition-name: hero-cover;'));
  assert.equal(/\bstyle\s*:|\.style\./.test(appJs), false);

  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
