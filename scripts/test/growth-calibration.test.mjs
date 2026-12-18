import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runUpgradeAudit } from '../upgrade-audit.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const guide = 'references/37-demand-calibration-and-benchmark-gate.md';
const templates = ['README', '需求加权归因模板', '对标账号商业闭环准入卡', '增长漏斗分段复盘模板']
  .map(name => 'templates/growth-calibration/' + name + '.md');
const files = [guide, ...templates];
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function contains(file, terms) {
  const text = read(file);
  for (const term of terms) assert.ok(text.includes(term), file + ' 缺少 ' + term);
}

test('分册 37 从四语导航、技能路由和分册 21 可达，三份模板与说明的链接可解析', () => {
  contains('SKILL.md', ['需求校准、对标准入与增长复盘（低频按需）', guide]);
  for (const file of ['README.md', 'README.en.md', 'README.ja.md', 'README.ko.md']) {
    contains(file, ['](' + guide + ')']);
  }
  contains('references/21-inspiration-pool-gates.md', ['](' + path.basename(guide) + ')', '低频按需']);
  for (const file of templates) {
    assert.match(read(file).split('\n').slice(0, 4).join('\n'), /示例为虚构/);
    contains(guide, ['](../' + file + ')']);
  }
  for (const file of templates.slice(1)) contains(templates[0], ['](' + path.basename(file) + ')']);
  for (const file of files) {
    for (const [, target] of read(file).matchAll(/\]\(([^)]+)\)/g)) {
      const dest = path.resolve(root, path.dirname(file), target);
      assert.ok(dest.startsWith(root) && fs.statSync(dest).isFile(), file + ' → ' + target);
    }
  }
});

test('需求、准入、母稿和复盘保留证据与分段比较口径', () => {
  contains(guide, ['需求加权归因', '对标账号商业闭环准入卡', '母本十倍压强', '增长漏斗分段复盘', '不要照搬',
    'leads', 'work_id', 'kind', 'intent_score', 'status', 'converted', 'replied', 'escalated', 'new',
    '高频问题 Top10', '付费痛点原话', '伪需求预警', '可做选题', '样本不足', '私密库', '不取消日更',
    '静音', 'metric_samples', '同平台', '最近 30 条', '中位数', '严格低于 P25', '未采集',
    'views', 'likes', 'comments', 'favorites', 'shares', 'completion_rate', '1 − bounce_2s_rate']);
  const stages = read('references/34-copy-atomic-blocks.md').match(/^## STAGE .+$/gm);
  assert.equal(stages.length, 3);
  contains(guide, stages.map(line => line.slice(3)));
  for (const file of templates.slice(1)) contains(file, ['来源', '日期', '权重口径']);
  contains(templates[1], ['线索编号', 'work_id', '去重频次', '加权分']);
  contains(templates[2], ['候选是否过五闸', '同条件可复现', '持续变现信号', '变现骨架', '我方单点占优', '合规']);
  for (const file of [guide, templates[2]]) {
    contains(file, ['受众', '开篇', '论证', '画面', '承接', '交付'].map(name => '| ' + name + ' |'));
  }
  contains(templates[3], ['本期', '中位', 'P25', '是否低于', '下一步', '未采集', '两秒留存率']);
});

test('升级体检精确报告分册 37 和四个模板目录文件缺失', async t => {
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'growth-calibration-'));
  t.after(() => fs.rmSync(homeDir, { recursive: true, force: true }));
  const missing = new Set(files.map(file => path.join(root, file)));
  const report = await runUpgradeAudit({
    skillDir: root, homeDir, env: { DSH_HOME: path.join(homeDir, '.dsh') },
    fsMod: { ...fs, existsSync: name => !missing.has(name) && fs.existsSync(name) },
  });
  const integrity = report.checks.find(check => check.id === 'skillIntegrity');
  assert.equal(integrity.status, 'missing');
  assert.deepEqual(integrity.evidence.missingSkillFiles.sort(), [...files].sort());
});
