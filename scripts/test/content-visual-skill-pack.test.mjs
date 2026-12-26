import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildCatalog, planInstall, planRestrictedInstall } from '../install-skills.mjs';

const read = (name) => fs.readFileSync(new URL('../../' + name, import.meta.url), 'utf8');
const lock = JSON.parse(read('SKILL.lock'));
const catalog = buildCatalog(lock);
const images = ['baoyu-cover-image', 'baoyu-article-illustrator', 'baoyu-infographic', 'baoyu-xhs-images'];
const automatic = [...images, 'copy-editing'];
const restricted = ['dbs-resonate', 'dbs-title-cover-intro', 'dbs-content-risk-check', 'dbs-wechat-html', 'dbs-script-flow'];
const chapter = 'references/30-content-visual-skill-pack.md';

test('内容与配图的两个自动安装来源锁定完整，营销改编版仍手动安装', () => {
  const all = planInstall(catalog, { all: true });
  const sources = new Map(lock.sources.map((s) => [s.id, s]));
  assert.equal(sources.size, lock.summary.sourcesTotal);
  assert.equal(lock.summary.optionalSources, lock.sources.filter((s) => !s.groups.includes('core-required')).length);
  assert.equal(lock.summary.restrictedNoBundle, 1);
  for (const [id, names] of [['baoyu-skills', images], ['marketingskills', ['copy-editing']]]) {
    const source = sources.get(id);
    assert.equal(source.license.spdx, 'MIT');
    assert.equal(source.install.sourceSubPath, 'skills/');
    assert.match(source.pinnedCommitSha, /^[a-f0-9]{40}$/);
    assert.match(source.tarballSha256, /^[a-f0-9]{64}$/);
    assert.deepEqual(source.skills.map((s) => s.name).sort(), [...names].sort());
    for (const name of names) assert.ok(all.picked.some((e) => e.skill === name && e.sourceId === id));
  }
  assert.equal(sources.get('marketing-copy-psychology').install.autoInstall, false);
  assert.equal(sources.get('marketing-copy-psychology').install.derivative, true);
});

test('受限技能不能混入自动安装，按名称授权仅选择指定项', () => {
  const plan = planInstall(catalog, { only: [...automatic, ...restricted] });
  assert.deepEqual(plan.picked.map((e) => e.skill).sort(), [...automatic].sort());
  assert.deepEqual(plan.rejected.map((e) => e.skill).sort(), [...restricted].sort());
  const source = lock.sources.find((s) => s.id === 'dbskill');
  assert.equal(source.install.distributionAllowed, false);
  assert.equal(source.license.verdict, 'RESTRICTED-NO-BUNDLE');
  for (const name of restricted) {
    const { picked } = planRestrictedInstall(catalog, [name]);
    assert.deepEqual(picked.map((e) => e.skill), [name]);
    assert.equal(picked[0].commit, source.pinnedCommitSha);
  }
});

test('分册 30、四语入口及四个角色覆盖十项技能，数字核实规则可见', () => {
  const guide = read(chapter);
  assert.ok(guide.trimEnd().split('\n').length <= 150);
  assert.match(guide, /2\.2\.5.*可核实来源/);
  assert.ok(guide.includes('[NEED: verified'));
  for (const name of [...automatic, ...restricted]) assert.ok(guide.includes(name), name);
  for (const file of ['SKILL.md', 'README.md', 'README.en.md', 'README.ja.md', 'README.ko.md']) {
    assert.ok(read(file).includes(chapter), file);
  }
  const roles = JSON.parse(read('templates/bot-roster.json')).tiers.flatMap((t) => t.bots);
  const expected = {
    'growth-strategy': ['dbs-resonate', 'dbs-title-cover-intro'],
    copywriter: ['dbs-resonate', 'copy-editing', 'zh-draft-polish', 'dbs-content-risk-check', 'dbs-wechat-html'],
    visual: ['dbs-title-cover-intro', ...images],
    video: ['dbs-script-flow'],
  };
  const video = roles.find(bot => bot.id === 'video');
  assert.match(video.instructions, /按需用 kelip-edit.*词级时间戳.*帧号/);
  assert.ok(!video.skills.includes('kelip-edit'), '按需工具不自动挂载');
  for (const [id, names] of Object.entries(expected)) {
    const skills = roles.find((bot) => bot.id === id).skills;
    for (const name of names) assert.ok(skills.includes(name), id + ' ' + name);
  }
});

const visualGuide = 'references/04j-platform-visual-specs.md';
const draftGuide = 'references/31-draft-prefill-and-verify.md';
const workflow = 'references/17-playbook/workbench/content-production-loop.md';

test('六平台发布尺寸按平台核对，工作台交付清单与分册 04j 一致', () => {
  const sizes = {
    '知乎': ['1200×675', '1080×608', '1080×810', '15%', '回答无独立封面槽'],
    '小红书': ['3:4', '1080×1440', '1242×1660'],
    '抖音': ['1080×1440', '900×1200', '1200×900', '60%–70%', '1080×1920', '3:4', '4:3'],
    'B 站': ['1920×1080', '中央 4:3', '右下角禁放字'],
    '微信视频号': ['1080×1260', '6:7', '1080×608'],
    '微信公众号': ['900×383', '500×500', '2.35:1', '1:1'],
  };
  for (const file of [visualGuide, workflow]) {
    const rows = read(file).split('\n');
    for (const [platform, required] of Object.entries(sizes)) {
      const row = rows.find((line) => line.startsWith('| ' + platform + ' |'));
      for (const value of required) assert.ok(row?.includes(value), [file, platform, value].join(' '));
    }
  }
});

test('草稿验真覆盖五平台并置顶知乎 7 天封禁风控边界，保留人工发布和逐图刷新核验条件', () => {
  const draft = read(draftGuide);
  for (const platform of ['小红书', '抖音', 'B 站', '微信视频号', '微信公众号']) {
    assert.ok(draft.includes('### ' + platform + '\n'), platform);
  }
  assert.ok(draft.includes('### 知乎（默认不走草稿预填 · 风控边界说明）'), '知乎风控边界小节缺失');
  assert.ok(draft.includes('7 天禁言/封禁') && draft.includes('本人全程独立手写'), '分册 31 须含知乎 7 天封禁警示与本人手写说明');
  for (const rule of ['绝不代点最终发布', '登录失效', '地理位置一律不显示', '刷新验真',
    '数量等于预期', 'naturalWidth > 0', 'OCR', 'native-chapters.json', '00:00',
    '禁止拿账号首页总数', '严禁自动群发', '只有确认已发布后', 'wb.mjs wechat preflight']) {
    assert.ok(draft.includes(rule), rule);
  }
  // FPW-A06: 04k 与 17-playbook/platforms/zhihu.md 必须含 7 天封禁警示且零指导 Bot 写稿/预填知乎语句
  const antiAi = read('references/04k-zhihu-anti-ai-rules.md');
  const zhPlaybook = read('references/17-playbook/platforms/zhihu.md');
  for (const [name, txt] of [['04k', antiAi], ['zhihu playbook', zhPlaybook]]) {
    assert.ok(txt.includes('7 天禁言/封禁'), name + ' 缺少 7 天封禁警示');
    assert.ok(txt.includes('本人') && txt.includes('手写'), name + ' 缺少本人手写边界说明');
    assert.equal(txt.includes('🎯知乎增长` 写稿前'), false, name + ' 不得再指导知乎增长写稿');
    assert.equal(txt.includes('📡社媒运营` 预填草稿前'), false, name + ' 不得再指导社媒运营预填知乎草稿');
  }
  assert.ok(read('references/44-wechat-format-and-source-gate.md').trimEnd().split('\n').length <= 120);
});

test('四语说明和路由均可找到验图、草稿、公众号格式门禁和技能协作规范，实际分册数和篇幅符合要求', () => {
  const dir = new URL('../../references/', import.meta.url);
  const chapters = fs.readdirSync(dir).filter((file) => file.endsWith('.md'));
  assert.equal(chapters.length, 58);
  assert.ok(read('SKILL.md').includes(chapters.length + ' 篇分册'));
  for (const file of chapters) assert.ok(read('references/' + file).trimEnd().split('\n').length <= 150, file);
  assert.ok(read('references/45-jianying-draft-export.md').trimEnd().split('\n').length <= 120);
  for (const file of ['SKILL.md', 'README.md', 'README.en.md', 'README.ja.md', 'README.ko.md']) {
    const entry = read(file);
    for (const guide of [visualGuide, draftGuide, 'references/32-skill-collaboration-and-selection.md', 'references/44-wechat-format-and-source-gate.md', 'references/45-jianying-draft-export.md']) {
      assert.ok(entry.includes(guide), file + ' ' + guide);
    }
  }
});

test('同类技能的主改、复核和否决权在分册与角色共用指令中一致', () => {
  const guide = read('references/32-skill-collaboration-and-selection.md');
  const doctrine = JSON.parse(read('templates/bot-roster.json')).sharedDoctrine.text;
  assert.match(guide, /一个主技能/);
  assert.match(guide, /templates\/skill-orchestrator\/SKILL\.md.*单源规则/);
  const rules = read('templates/skill-orchestrator/SKILL.md');
  for (const text of [guide + '\n' + rules, doctrine]) {
    for (const rule of ['一个主技能', '必调 1–4 个技能', '最多 1 个复核', '诊断不代改', '改写不自审', '闸门有否决权']) {
      assert.ok(text.includes(rule), rule);
    }
  }
  for (const choice of ['诊断型', '改写或生成型', '适配或交付型', '闸门或验收型', '串联取长',
    '主辅互证', '按交付物互斥', '四选一', ...images, '不默认用 API Key 计费', '不进学员包']) {
    assert.ok(guide.includes(choice), choice);
  }
  for (const file of ['05-skills-and-plugins-catalog', '16-skill-attachment-matrix',
    '30-content-visual-skill-pack', '31-draft-prefill-and-verify']) {
    assert.ok(read('references/' + file + '.md').includes('(32-skill-collaboration-and-selection.md)'), file);
  }
});

test('公众号打磨示例只选一个主改，闸门通过后才排版', () => {
  const example = read(chapter).split('### 文案打磨')[1].split('### 封面与配图')[0];
  const chain = example.split('\n').find((line) => line.includes('→')).split('→')
    .map((item) => item.trim().replaceAll('`', ''));
  assert.deepEqual(chain, ['dbs-resonate', 'zh-draft-polish', 'dbs-content-risk-check', 'dbs-wechat-html']);
  assert.match(example, /个人稿和商用稿都只设一个主改/);
  assert.match(example, /保真复测.*34-copy-atomic-blocks/);
});

test('母稿和公众号草稿都要核对段末标点，排版和刷新各核对一次', () => {
  for (const file of [draftGuide, 'references/34-copy-atomic-blocks.md']) {
    const text = read(file);
    assert.match(text, /完整句按语气保留段末标点.*列表、引用/);
    assert.match(text, /标题、图位、短语不强加标点/);
    assert.match(text, /排版后与保存草稿刷新后.*逐段对照定稿，不能忽略标点/);
  }
});

test('剪辑手账的四段、十一组术语、六看与实战入口可双向查阅',()=>{
  const root=new URL('../../references/', import.meta.url);
  const guide='46-ai-edit-brief-handbook.md';
  const text=read('references/'+guide);
  const parts=text.split(/^## /m);
  assert.equal(parts.length,4);
  assert.equal(parts[1].match(/^\d+\. /gm).length,4);
  assert.equal(parts[2].match(/^\|/gm).length-2,11);
  assert.equal(parts[3].match(/^\d+\. /gm).length,6);
  assert.ok(read('references/25-director-cut-studio.md').includes(']('+guide+')'));
  assert.ok(text.includes('](25-director-cut-studio.md)'));
  for(const doc of ['SKILL.md','README.md','README.ja.md','README.ko.md','README.en.md']){
    const md=read(doc);
    assert.ok(md.includes('references/'+guide));
    assert.match(md,/^(?:## 路由表（共 58 篇分册|├── references\/\s+# 58(?: |개))/m);
  }
  const index=read('references/17-playbook/README.md');
  for(const md of ['platforms/douyin.md','knowledge-base/kb-pitfalls.md','dsbot/sessions-and-schedules.md']){
    assert.ok(index.includes(']('+md+')'));
    assert.ok(read('references/17-playbook/'+md).includes('](../README.md)'));
  }
  for(const file of [guide,'17-playbook/README.md','17-playbook/platforms/douyin.md']){
    for(const [,rel] of read('references/'+file).matchAll(/\]\(([^)]+\.md)\)/g)){
      const target=new URL(rel,new URL(file,root));
      assert.ok(target.href.startsWith(root.href) && fs.statSync(target).isFile(),rel);
    }
  }
});
