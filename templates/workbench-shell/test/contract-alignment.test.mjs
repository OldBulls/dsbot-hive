/**
 * W115 · 合规契约对拍（实例 ↔ 母版）
 *
 * 同一组「标题 + 正文 + 平台」分别过两边引擎，锁定 level 与 hits[].rule。
 * 两边定位不同，所以不一致的用例进白名单并写明原因；任何一侧悄悄改动都会让本测试变红。
 *
 * 母版路径默认取同级的 ../dsbot-hive/templates/workbench-shell，
 * 可用环境变量 WB_TPL_WORKBENCH 覆盖；找不到就跳过（避免在别的机器上误报）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runComplianceCheck } from '../src/rules/engine.mjs';

const TPL_ROOT = process.env.WB_TPL_WORKBENCH
  ? path.resolve(process.env.WB_TPL_WORKBENCH)
  : path.resolve(process.cwd(), '..', 'dsbot-hive', 'templates', 'workbench-shell');
const TPL_ENGINE = path.join(TPL_ROOT, 'src', 'rules', 'engine.mjs');
const hasTemplate = fs.existsSync(TPL_ENGINE);

// 每个用例记录「期望值」：level 一致就断言相等；不一致必须在 whitelist 里写原因。
const CASES = [
  {
    name: '干净文本',
    title: '一条普通的经验分享',
    body: '讲了三个具体做法，没有联系方式。',
    instLevel: 'green',
    instRules: [],
    tplLevel: 'green',
    tplRules: [],
  },
  {
    name: '微信号',
    title: '一条普通经验',
    body: '想要资料加微信：abc12345',
    instLevel: 'red',
    instRules: ['CONTACT_REDLINE'],
    tplLevel: 'red',
    tplRules: ['contact-wechat-id'],
    whitelist: {
      rules: '语义等价、命名空间不同：实例用清单码 CONTACT_REDLINE（资产+文本合并判定），母版用词表 id contact-wechat-id。',
    },
  },
  {
    name: '二维码',
    title: '一条普通经验',
    body: '文末有二维码',
    instLevel: 'red',
    instRules: ['CONTACT_REDLINE'],
    tplLevel: 'red',
    tplRules: ['qr-code'],
    whitelist: {
      rules: '同上：实例把二维码归入 CONTACT_REDLINE，母版单独一条 qr-code。',
    },
  },
  {
    name: '站外链接',
    title: '一条普通经验',
    body: '详见 https://example.com/x',
    instLevel: 'red',
    instRules: ['CONTACT_REDLINE'],
    tplLevel: 'red',
    tplRules: ['external-link'],
    whitelist: {
      rules: '实例按「是否在允许域名白名单」判外链，母版不设白名单，规则名也不同。',
    },
  },
  {
    name: '诱导互动',
    title: '一条普通经验',
    body: '私信我领资料',
    instLevel: 'green',
    instRules: [],
    tplLevel: 'yellow',
    tplRules: ['induce-interaction'],
    whitelist: {
      level: '口径不同：实例的诱导词表只收「关注/点赞/转发」这类强诱导，「私信我」不在表内；母版把它算黄灯提醒。',
      rules: '因此实例无命中、母版命中 induce-interaction。',
    },
  },
  {
    name: '极限词',
    title: '一条普通经验',
    body: '这是全网第一的方法',
    instLevel: 'red',
    instRules: ['AD_REDLINE', 'AD_WARNING'],
    beforeGrading: {level:'green',rules:[]},
    tplLevel: 'yellow',
    tplRules: ['extreme-words'],
    whitelist: {
      level: '分级词库将高危宣传语判红，旧母版只提醒。',
      rules: '实例分别记录高危与边缘用语，旧母版只记录 extreme-words。',
    },
  },
  {
    name: '报价',
    title: '一条普通经验',
    body: '原价 199 元',
    instLevel: 'green',
    instRules: [],
    tplLevel: 'yellow',
    tplRules: ['price-quote'],
    whitelist: {
      level: '业务口径：实例只在「己方品牌词 + 价格」同时出现时判红（行业反差数字允许），母版对报价一律黄灯提醒。',
      rules: '因此实例无命中、母版命中 price-quote。',
    },
  },
  {
    name: '平台名',
    title: '一条普通经验',
    body: '也可以去知乎看',
    instLevel: 'green',
    instRules: [],
    tplLevel: 'yellow',
    tplRules: ['platform-names'],
    whitelist: {
      level: '业务口径：实例本身是六平台工作台，正文提平台名是常态；母版对通用学员默认提示「可能被判推广其他平台」。',
      rules: '因此实例无命中、母版命中 platform-names。',
    },
  },
];

test('合规契约：实例与母版对同一输入的 level / hits[].rule 保持一致（2.0 同源全等，1.x 差异项已白名单）', { skip: !hasTemplate && '未找到母版仓库，跳过对拍' }, async () => {
  const tplModule = await import(TPL_ENGINE);
  const isV2Unified = typeof tplModule.runComplianceCheck === 'function';
  const tmpAssets = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-contract-assets-'));
  const cfg = { asset_root: tmpAssets, ffprobe: '/usr/bin/false' };

  try {
    if (isV2Unified) {
      for (const c of CASES) {
        const work = {
          platform: 'zhihu_answer',
          title: c.title,
          desc_text: c.body,
          assets_json: '[]',
          assets_unresolved_json: '[]',
        };
        const inst = await runComplianceCheck(work, cfg);
        const tpl = await tplModule.runComplianceCheck(work, cfg);
        const instRules = inst.hits.map((h) => h.rule).sort();
        const tplRules = tpl.hits.map((h) => h.rule).sort();

        assert.equal(inst.level, c.instLevel, `${c.name}：实例 level 变了`);
        // 2.8 及更早的已装母版尚无分级引擎，单独锁定旧输出；同版本仍严格对拍。
        const old = typeof tplModule.scanTerms !== "function" && c.beforeGrading;
        assert.equal(tpl.level, old ? old.level : inst.level, `${c.name}：2.0 母版与实例 level 必须完全一致`);
        assert.deepEqual(instRules, [...c.instRules].sort(), `${c.name}：实例命中规则变了`);
        assert.deepEqual(tplRules, old ? old.rules : instRules, `${c.name}：2.0 母版与实例命中规则必须完全一致`);
        assert.equal(typeof inst.checkedAt, 'number');
        assert.equal(typeof tpl.checkedAt, 'number');
        for (const h of [...inst.hits, ...tpl.hits]) {
          assert.deepEqual(Object.keys(h).sort(), ['level', 'line', 'rule', 'text', 'why']);
        }
      }
      return;
    }

    const tplEngine = tplModule.createEngine({ lexicon: tplModule.loadLexicon({ rootDir: TPL_ROOT }) });
    const mismatchLevels = [];
    const mismatchRules = [];

    for (const c of CASES) {
      const inst = await runComplianceCheck(
        {
          platform: 'zhihu_answer',
          title: c.title,
          desc_text: c.body,
          assets_json: '[]',
          assets_unresolved_json: '[]',
        },
        cfg
      );
      const tpl = tplEngine.check({ title: c.title, body: c.body, platform: 'zhihu_answer' });

      const instRules = inst.hits.map((h) => h.rule).sort();
      const tplRules = tpl.hits.map((h) => h.rule).sort();

      assert.equal(inst.level, c.instLevel, `${c.name}：实例 level 变了`);
      assert.equal(tpl.level, c.tplLevel, `${c.name}：母版 level 变了`);
      assert.deepEqual(instRules, [...c.instRules].sort(), `${c.name}：实例命中规则变了`);
      assert.deepEqual(tplRules, [...c.tplRules].sort(), `${c.name}：母版命中规则变了`);

      if (inst.level !== tpl.level) {
        assert.ok(c.whitelist?.level, `${c.name}：level 不一致但没写白名单原因`);
        mismatchLevels.push(c.name);
      }
      if (JSON.stringify(instRules) !== JSON.stringify(tplRules)) {
        assert.ok(c.whitelist?.rules, `${c.name}：命中规则不一致但没写白名单原因`);
        mismatchRules.push(c.name);
      }

      assert.equal(typeof inst.checkedAt, 'number');
      assert.ok(Array.isArray(inst.hits));
      for (const h of inst.hits) {
        assert.deepEqual(Object.keys(h).sort(), ['level', 'line', 'rule', 'text', 'why']);
      }
      assert.equal(typeof tpl.checkedAt, 'number');
      assert.ok(Array.isArray(tpl.hits));
      for (const h of tpl.hits) {
        for (const key of ['rule', 'line', 'text', 'why']) assert.ok(key in h, `母版命中缺字段 ${key}`);
      }
    }

    assert.deepEqual(mismatchLevels, ['诱导互动', '极限词', '报价', '平台名']);
    assert.deepEqual(mismatchRules, ['微信号', '二维码', '站外链接', '诱导互动', '极限词', '报价', '平台名']);
  } finally {
    fs.rmSync(tmpAssets, { recursive: true, force: true });
  }
});

test('自动化配置契约：实例读 automation.* 新名字，旧名字仍兼容', { skip: !hasTemplate && '未找到母版仓库，跳过对拍' }, async () => {
  const inst = await import('../src/lib/published-automation.mjs');
  const v2AutoPath = path.join(TPL_ROOT, 'src', 'lib', 'published-automation.mjs');
  const sampleCfg = {
    automation: { sampleMilestones: [24, 72], retroAtHours: 72, yellowDowngradeHours: 48, staleSkipDays: 7, tickCron: 'every-minute', leaseTtlSec: 90 },
  };
  const instCfg = inst.readAutomationConfig(sampleCfg);

  let tplCfg;
  if (fs.existsSync(v2AutoPath)) {
    const tplAuto = await import(v2AutoPath);
    tplCfg = tplAuto.readAutomationConfig(sampleCfg);
  } else {
    const { normalizeAutomationConfig } = await import(path.join(TPL_ROOT, 'src', 'lib', 'automation.mjs'));
    tplCfg = normalizeAutomationConfig(sampleCfg.automation);
  }

  for (const key of ['retroAtHours', 'yellowDowngradeHours', 'staleSkipDays', 'tickCron', 'leaseTtlSec']) {
    assert.equal(instCfg[key], tplCfg[key], `配置项 ${key} 两边不一致`);
  }
  assert.deepEqual(instCfg.sampleMilestones, tplCfg.sampleMilestones);

  // 旧名字兼容：published_automation.* 仍能读到
  const legacy = inst.readAutomationConfig({ published_automation: { yellowDowngradeHours: 30, staleSkipDays: 5 } });
  assert.equal(legacy.yellowDowngradeHours, 30);
  assert.equal(legacy.staleSkipDays, 5);
});
