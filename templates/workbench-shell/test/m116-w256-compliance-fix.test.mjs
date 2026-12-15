import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { createTestEnv, httpRequest, loginRole } from './helpers.mjs';
import { runComplianceCheck } from '../src/rules/engine.mjs';
import { readFrontendFile } from './helpers/frontend-sources.mjs';

const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

function seedWechatAssets(assetRoot) {
  const dir = path.join(assetRoot, '视觉海报');
  fs.mkdirSync(dir, { recursive: true });
  ['fig1.png', 'fig2.png', 'fig3.png', 'fig4.png'].forEach((n) => fs.writeFileSync(path.join(dir, n), PNG_1X1));
  const htmlRel = '文案稿/wx-placeholder.html';
  fs.mkdirSync(path.join(assetRoot, '文案稿'), { recursive: true });
  fs.writeFileSync(
    path.join(assetRoot, htmlRel),
    '<html><body><p>[图片 1：第一张]</p><p>[图片 2：第二张]</p><p>[图片 3：第三张]</p><p>[图片 4：第四张]</p></body></html>'
  );
  return { htmlRel, assets: ['视觉海报/fig1.png', '视觉海报/fig2.png', '视觉海报/fig3.png', '视觉海报/fig4.png'] };
}

test('W256-1: 公众号占位规则：草稿已推送(platform_ref 有值) → pass；没推 → 仍 warn', async () => {
  const env = await createTestEnv();
  try {
    const assetRoot = path.join(env.tmpDir, 'mock_assets');
    const { htmlRel, assets } = seedWechatAssets(assetRoot);
    const cfg = { ...env.cfg, asset_root: assetRoot };

    const baseWork = {
      platform: 'wechat_mp',
      title: '500 学员网课交付账单拆解：不买断网校、不装加密壳，把流量费砍掉八成还管住搬空',
      wechat_html_path: htmlRel,
      assets_json: JSON.stringify(assets),
    };

    const pushed = await runComplianceCheck({ ...baseWork, platform_ref: 'appmsgid:100000188' }, cfg);
    const pushedItem = pushed.result.checklist.find((c) => c.item === 'WECHAT_IMG_PLACEHOLDER');
    assert.equal(pushedItem.status, 'pass', '草稿已推送且占位图都匹配本地配图 → 应判通过');
    assert.ok(pushedItem.detail.includes('appmsgid:100000188'), 'detail 应带上草稿编号');

    const notPushed = await runComplianceCheck({ ...baseWork, platform_ref: '' }, cfg);
    const notPushedItem = notPushed.result.checklist.find((c) => c.item === 'WECHAT_IMG_PLACEHOLDER');
    assert.equal(notPushedItem.status, 'warn', '还没推草稿时仍是黄灯提醒');
  } finally {
    await env.cleanup();
  }
});

test('W256-2: POST /api/works/:id/fix-compliance 重跑合规，草稿已推送的占位项转通过', async () => {
  const env = await createTestEnv();
  try {
    const assetRoot = env.cfg.asset_root;
    const { htmlRel, assets } = seedWechatAssets(assetRoot);
    const db = env.app.ctx.db;
    const wid = '01M9W256' + '0'.repeat(16) + 'B1';
    const now = Date.now();
    db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, wechat_html_path,
          assets_json, platform_ref, compliance_level, version, created_by, created_at, updated_at)
       VALUES (?, ?, 'wechat_mp', 'B', ?, 'awaiting_publish', '2026-12-15', ?, ?, 'appmsgid:100000188', 'yellow', 1, 'admin', ?, ?)`
    ).run(
      wid,
      'ext:' + wid,
      '500 学员网课交付账单拆解：不买断网校、不装加密壳，把流量费砍掉八成还管住搬空',
      htmlRel,
      JSON.stringify(assets),
      now,
      now
    );

    const admin = await loginRole(env.port, env.keys.adminKey);
    const res = await httpRequest({
      port: env.port,
      method: 'POST',
      path: `/api/works/${wid}/fix-compliance`,
      headers: { Cookie: admin.cookie, 'X-CSRF-Token': admin.csrf },
      body: {},
    });
    assert.equal(res.status, 200);
    const item = res.json.compliance.checklist.find((c) => c.item === 'WECHAT_IMG_PLACEHOLDER');
    assert.equal(item.status, 'pass');
    assert.ok(Array.isArray(res.json.remaining));
    const row = db.prepare('SELECT compliance_level, compliance_json FROM works WHERE id = ?').get(wid);
    const stored = JSON.parse(row.compliance_json).checklist.find((c) => c.item === 'WECHAT_IMG_PLACEHOLDER');
    assert.equal(stored.status, 'pass', '修复结果要写回 works.compliance_json');
    const audit = db.prepare("SELECT * FROM audit_logs WHERE action = 'work_compliance_fix' AND target_id = ?").get(wid);
    assert.ok(audit, '修复动作要写审计');
  } finally {
    await env.cleanup();
  }
});

test('W256-3: 详情页合规清单区有「修复红黄灯」按钮并调 fix-compliance 接口', () => {
  const js = readFrontendFile('views/work-sheet.js');
  assert.ok(js.includes('修复红黄灯'), '详情页需有修复红黄灯按钮');
  assert.ok(js.includes('/fix-compliance'), '按钮需调用 /api/works/:id/fix-compliance');
});

test('W256-4: Bot PATCH 写入 platform_ref 后会立刻自动重跑合规（占位项自动转通过）', async () => {
  const env = await createTestEnv();
  try {
    const assetRoot = env.cfg.asset_root;
    const { htmlRel, assets } = seedWechatAssets(assetRoot);
    const db = env.app.ctx.db;
    const wid = '01M9W256' + '0'.repeat(16) + 'B2';
    const now = Date.now();
    db.prepare(
      `INSERT INTO works(id, ext_key, platform, line, title, status, plan_date, wechat_html_path,
          assets_json, compliance_level, version, created_by, created_at, updated_at)
       VALUES (?, ?, 'wechat_mp', 'B', ?, 'awaiting_publish', '2026-12-15', ?, ?, 'yellow', 1, 'admin', ?, ?)`
    ).run(
      wid,
      'ext:' + wid,
      '500 学员网课交付账单拆解：不买断网校、不装加密壳，把流量费砍掉八成还管住搬空',
      htmlRel,
      JSON.stringify(assets),
      now,
      now
    );

    const res = await httpRequest({
      port: env.port,
      method: 'PATCH',
      path: `/api/bot/works/${wid}`,
      headers: {
        Authorization: `Bearer ${env.keys.botKey}`,
        'X-Bot-Name': env.cfg.bot_names[0],
        'If-Match': '"1"',
        'Idempotency-Key': 'w256-bot-patch-0001',
      },
      body: { platform_ref: 'appmsgid:100000188' },
    });
    assert.equal(res.status, 200);
    const row = db.prepare('SELECT compliance_json FROM works WHERE id = ?').get(wid);
    const item = JSON.parse(row.compliance_json).checklist.find((c) => c.item === 'WECHAT_IMG_PLACEHOLDER');
    assert.equal(item.status, 'pass', 'bot PATCH 之后合规要自动重跑，占位项应转 pass');
  } finally {
    await env.cleanup();
  }
});
