/**
 * W382（2.2.0 发布清关门禁）：
 * - P1-1：references/24 与真实 wb.mjs cover（styles / cover-usage.sqlite / 全子命令 / 旧格式兼容）契约一致
 * - P1-2 & P2-13：版本 2.2.0 对齐、CHANGELOG.md 拆出 2.2.0 且 2.1.0 还原为仅 director-cut-studio 历史口径
 * - P2-5：SKILL.md 与四语 README 同步记录 wb.mjs cover 与 wb.mjs heartbeat
 * - P2-11：references/24 与 references/26 纳入 ≤150 行、零硬编码技能路径与零私有字面量门禁
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');

function readRepo(rel) {
  return fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
}

function countActualLines(text) {
  // 按实文本行计，末尾换行不计一行
  return text.replace(/\r?\n$/, '').split(/\r?\n/).length;
}

test('W382-G1 (P1-1 & P2-11): references/24 与 references/26 严守 ≤150 行、契约完整、零硬编码技能路径与零私有信息', () => {
  const _b64 = (s) => Buffer.from(s, 'base64').toString('utf8');
  const privateRe = new RegExp(
    `(${_b64('emFpaHVpbG91')}|${_b64('Y2hlbmd6aGVu')}|${_b64('56iL6Ie7')}|8790|8791|\\b${_b64('eHBhbg==')}\\b|\\/Users\\/[A-Za-z0-9_.-]+)`,
    'i'
  );
  const hardcodedSkillPathRe = /~\/\.agents\/skills\/dsbot-hive\/(scripts|references|templates)/;

  // 1) references/24-cover-template-library-guide.md
  const g24 = readRepo('references/24-cover-template-library-guide.md');
  const g24Lines = countActualLines(g24);
  assert.ok(g24Lines <= 150, `references/24 超出 150 行红线（当前 ${g24Lines} 行）`);
  assert.equal(privateRe.test(g24), false, 'references/24 不得包含作者私有字面量或路径');
  assert.equal(hardcodedSkillPathRe.test(g24), false, 'references/24 不得写死 ~/.agents/skills/dsbot-hive/ 子路径');
  assert.match(g24, /"styles":\s*\[/, 'references/24 注册表示例须使用真实 styles 结构');
  assert.match(g24, /cover-usage\.sqlite/, 'references/24 须写明默认 cover-usage.sqlite 存储');
  assert.match(g24, /templates.*usage-log\.json/s, 'references/24 须注明向后兼容旧版 templates 与 usage-log.json');
  assert.match(g24, /90\/10/, 'references/24 须说明 90/10 默认分流');
  assert.match(g24, /--tier flagship/, 'references/24 须说明旗舰档参数且绝不自动付费生图');
  assert.match(g24, /<技能目录>\/references\/24-cover-template-library-guide\.md/);
  for (const sub of ['doctor', 'specs', 'list', 'select', 'render', 'record', 'stats']) {
    assert.ok(
      g24.includes(`wb.mjs" cover ${sub}`),
      `references/24 缺少 wb.mjs cover ${sub} 命令示例`
    );
  }

  // 2) references/26-follower-snapshot-guide.md
  const g26 = readRepo('references/26-follower-snapshot-guide.md');
  const g26Lines = countActualLines(g26);
  assert.ok(g26Lines <= 150, `references/26 超出 150 行红线（当前 ${g26Lines} 行）`);
  assert.equal(privateRe.test(g26), false, 'references/26 不得包含作者私有字面量或路径');
  assert.equal(hardcodedSkillPathRe.test(g26), false, 'references/26 不得写死 ~/.agents/skills/dsbot-hive/ 子路径');
  assert.match(g26, /ego-lite/);
  assert.match(g26, /<技能目录>\/references\/26-follower-snapshot-guide\.md/);
  for (const sub of ['platforms', 'import', 'record', 'overview']) {
    assert.ok(
      g26.includes(`wb.mjs" followers ${sub}`),
      `references/26 缺少 wb.mjs followers ${sub} 命令示例`
    );
  }

  // 3) references/17-playbook/platforms/xiaohongshu.md 行数与隐私红线（原 2.1.1 并入 2.2.0）
  const xhsPlaybook = readRepo('references/17-playbook/platforms/xiaohongshu.md');
  const xhsLines = countActualLines(xhsPlaybook);
  assert.ok(xhsLines <= 150, `references/17-playbook/platforms/xiaohongshu.md 超出 150 行红线（当前 ${xhsLines} 行）`);
  assert.equal(privateRe.test(xhsPlaybook), false, 'xiaohongshu.md 不得包含作者私有字面量或路径');
  assert.equal(hardcodedSkillPathRe.test(xhsPlaybook), false, 'xiaohongshu.md 不得写死 ~/.agents/skills/dsbot-hive/ 子路径');
  assert.ok(readRepo('references/17-playbook/README.md').includes('platforms/xiaohongshu.md'));

  // 4) SKILL.md 路由行数红线（≤85 行）与入口同步
  const skillMd = readRepo('SKILL.md');
  const skillLines = countActualLines(skillMd);
  assert.ok(skillLines <= 85, `SKILL.md 超出 85 行红线（当前 ${skillLines} 行）`);
  assert.ok(skillMd.includes('wb.mjs cover'), 'SKILL.md 须体现 wb.mjs cover');
  assert.ok(skillMd.includes('wb.mjs heartbeat'), 'SKILL.md 须体现 wb.mjs heartbeat');
  assert.ok(skillMd.includes('references/26-follower-snapshot-guide.md'), 'SKILL.md 须包含分册 26 路由');
  assert.ok(skillMd.includes('references/17-playbook/platforms/xiaohongshu.md'), 'SKILL.md 须包含小红书经验分册路由');
});

test('W382-G2 (P1-2 & P2-5 & P2-13): 版本 2.2.0 对齐、CHANGELOG 2.2.0 与 2.1.0 清晰分离、四语 README 同步', () => {
  const pkg = JSON.parse(readRepo('package.json'));
  const manifest = JSON.parse(readRepo('versions.manifest.json'));
  assert.equal(pkg.version, '2.10.1');
  assert.equal(manifest.skillVersion, '2.10.1');
  assert.equal(manifest.templateVersions?.workbenchShell, '2.0.0');

  const changelog = readRepo('CHANGELOG.md');
  assert.match(changelog, /^\| 2\.1\.0 \|.*分册 36→37 \|$/m, '兼容矩阵 2.1.0 行须还原为历史 36→37 口径');
  assert.match(changelog, /^\| 2\.2\.0 \|.*分册 37→38 \|$/m, '兼容矩阵须新增 2.2.0 行（分册 37→38）');

  const idx22 = changelog.indexOf('## [2.2.0] - 2026-12-16');
  const idx21 = changelog.indexOf('## [2.1.0] - 2026-12-16');
  const idx20 = changelog.indexOf('## [2.0.0] - 2026-12-15');
  assert.ok(idx22 >= 0 && idx21 > idx22 && idx20 > idx21, 'CHANGELOG 节顺序须为 2.2.0 → 2.1.0 → 2.0.0');

  const sec22 = changelog.slice(idx22, idx21);
  const sec21 = changelog.slice(idx21, idx20);

  // 2.2.0 必须包含全部 5 批能力：封面 CLI、心跳看门狗、粉丝快照、小红书经验分册（原 2.1.1 并入）、升级热修
  assert.ok(sec22.includes('wb.mjs cover'), 'CHANGELOG 2.2.0 须记录 wb.mjs cover');
  assert.ok(sec22.includes('wb.mjs heartbeat'), 'CHANGELOG 2.2.0 须记录 wb.mjs heartbeat');
  assert.ok(sec22.includes('26-follower-snapshot-guide.md'), 'CHANGELOG 2.2.0 须记录分册 26 与粉丝快照通用 CLI');
  assert.ok(sec22.includes('platforms/xiaohongshu.md'), 'CHANGELOG 2.2.0 须记录并入的小红书经验分册');
  assert.ok(sec22.includes('manifest-sha-missing'), 'CHANGELOG 2.2.0 须记录增量升级热修');

  // 严禁残留 2.1.1 节或矩阵行
  assert.equal(/^## \[2\.1\.1\]/m.test(changelog), false, 'CHANGELOG 不得包含 ## [2.1.1] 节');
  assert.equal(/^\| 2\.1\.1 \|/m.test(changelog), false, 'CHANGELOG 兼容矩阵不得包含 2.1.1 行');

  // 2.1.0 必须保持历史纯粹，不得混入 2.2.0 的分册 26
  assert.equal(sec21.includes('26-follower-snapshot-guide.md'), false, 'CHANGELOG 2.1.0 不得混入 2.2.0 的分册 26');
  assert.ok(sec21.includes('37 篇分册计数'), 'CHANGELOG 2.1.0 须保持 37 篇分册计数历史原文');

  // 四语 README 均须包含 wb.mjs cover、wb.mjs heartbeat 与 50 篇分册
  for (const rel of ['README.md', 'README.en.md', 'README.ja.md', 'README.ko.md']) {
    const text = readRepo(rel);
    assert.ok(text.includes('wb.mjs cover'), `${rel} 缺少 wb.mjs cover 说明`);
    assert.ok(text.includes('wb.mjs heartbeat'), `${rel} 缺少 wb.mjs heartbeat 说明`);
    assert.ok(text.includes('references/26-follower-snapshot-guide.md'), `${rel} 缺少分册 26 链接`);
    assert.match(text, /50\s*(篇|chapters|分冊|개)/, `${rel} 分册计数须为 50`);
  }
});

test('W406-G3 (2.2.4 专属发布门禁): 台账自动对账分册 ≤150 行、索引、标签、CHANGELOG 与公开测试脱敏守卫', () => {
  const _b64 = (s) => Buffer.from(s, 'base64').toString('utf8');
  const privateRe = new RegExp(
    `(${_b64('emFpaHVpbG91')}|${_b64('Y2hlbmd6aGVu')}|${_b64('56iL6Ie7')}|8790|8791|\\b${_b64('eHBhbg==')}\\b|\\/Users\\/[A-Za-z0-9_.-]+)`,
    'i'
  );
  const hardcodedSkillPathRe = /~\/\.agents\/skills\/dsbot-hive\/(scripts|references|templates)/;

  // 1) 实战经验分册存在、≤150 行、零私有信息、口径与代码对齐且已登记索引
  const pbRel = 'references/17-playbook/workbench/ledger-reconcile-and-overdue.md';
  assert.ok(fs.existsSync(path.join(REPO_ROOT, pbRel)), `缺少 ${pbRel}`);
  const pb = readRepo(pbRel);
  const pbLines = countActualLines(pb);
  assert.ok(pbLines <= 150, `${pbRel} 超出 150 行红线（当前 ${pbLines} 行）`);
  assert.equal(privateRe.test(pb), false, `${pbRel} 不得包含私有路径或敏感词`);
  assert.equal(hardcodedSkillPathRe.test(pb), false, `${pbRel} 不得写死 ~/.agents/skills/dsbot-hive/`);
  assert.ok(pb.includes('[0, +14]'), `${pbRel} 须与代码对齐 [0, +14] 发布窗口`);
  assert.ok(pb.includes('ledger_missing'), `${pbRel} 须说明 ledger_missing 缺账提示口径`);
  assert.ok(pb.includes('reconciled_merged'), `${pbRel} 须说明合并旧单篇防重复导出`);
  assert.ok(
    readRepo('references/17-playbook/README.md').includes('workbench/ledger-reconcile-and-overdue.md'),
    'references/17-playbook/README.md 须索引 ledger-reconcile-and-overdue.md'
  );

  // 2) CHANGELOG 2.2.4 明确记录对账规则与 workbench-demo/app.js 同步携带项
  const changelog = readRepo('CHANGELOG.md');
  const idx224 = changelog.indexOf('## [2.2.4] - 2026-12-16');
  const idx223 = changelog.indexOf('## [2.2.3] - 2026-12-16');
  assert.ok(idx224 >= 0 && idx223 > idx224, 'CHANGELOG 须含 ## [2.2.4] 节且位于 2.2.3 之前');
  const sec224 = changelog.slice(idx224, idx223);
  assert.ok(sec224.includes('auto_reconcile_works'), 'CHANGELOG 2.2.4 须记录 auto_reconcile_works');
  assert.ok(sec224.includes('templates/workbench-demo/app.js'), 'CHANGELOG 2.2.4 须说明 workbench-demo/app.js 同步');
  assert.ok(sec224.includes('HEARTBEAT_STALE'), 'CHANGELOG 2.2.4 须说明 workbench-demo 补齐的心跳文案同步');

  // 3) 离线演示 app.js 包含 auto_reconcile_works 与更新后的对账说明
  const demoAppJs = readRepo('templates/workbench-demo/app.js');
  assert.ok(demoAppJs.includes("auto_reconcile_works: '台账自动对账'"), 'workbench-demo/app.js 缺少 auto_reconcile_works 标签');
  assert.ok(demoAppJs.includes('待核缺账'), 'workbench-demo/app.js 须同步更新后的台账对账说明');

  // 4) 核查工作台母版源码（公开仓直接查 templates/workbench-shell；私有源仓回退查 build.local.json 的 WB_INSTANCE_DIR）
  let wbRoot = path.join(REPO_ROOT, 'templates', 'workbench-shell');
  if (!fs.existsSync(path.join(wbRoot, 'test', 'm122-ledger-reconcile-and-overdue.test.mjs'))) {
    const localCfgPath = path.join(REPO_ROOT, 'build.local.json');
    if (fs.existsSync(localCfgPath)) {
      const localCfg = JSON.parse(fs.readFileSync(localCfgPath, 'utf8'));
      if (localCfg?.WB_INSTANCE_DIR) wbRoot = String(localCfg.WB_INSTANCE_DIR);
    }
  }
  const zhCodesPath = path.join(wbRoot, 'src', 'lib', 'zh-codes.mjs');
  const i18nPath = path.join(wbRoot, 'public', 'components', 'i18n.js');
  const m122Path = path.join(wbRoot, 'test', 'm122-ledger-reconcile-and-overdue.test.mjs');
  assert.ok(fs.existsSync(zhCodesPath) && fs.existsSync(i18nPath), '缺少工作台 zh-codes.mjs / i18n.js');
  assert.ok(fs.readFileSync(zhCodesPath, 'utf8').includes('auto_reconcile_works'), 'zh-codes.mjs 缺少 auto_reconcile_works');
  assert.ok(fs.readFileSync(i18nPath, 'utf8').includes('auto_reconcile_works'), 'i18n.js 缺少 auto_reconcile_works');
  assert.ok(fs.existsSync(m122Path), '工作台包缺少 test/m122-ledger-reconcile-and-overdue.test.mjs');

  const m122Text = fs.readFileSync(m122Path, 'utf8');
  assert.equal(privateRe.test(m122Text), false, 'm122 测试夹具不得包含私有路径或敏感词');
  // 防止已审计拦截的生产业务标题回流（base64 编码防本文件自触发）
  const forbiddenFixtureTokens = [
    _b64('NTAwIOWtpueRmOe9keivvuS6pOS7mOi0puWNleaLhuinow=='),
    _b64('54as5aSc5YGaIDMg5Liq5pyI55qE6LWE5paZ6K++'),
    _b64('5Yir5YaN6YCA5Liq5Lyg572R6aG1IEFJIOS6hg=='),
    _b64('6ICD6K+BIDgwRyDorLLkuYk='),
  ];
  for (const tok of forbiddenFixtureTokens) {
    assert.equal(m122Text.includes(tok), false, 'm122 测试夹具不得残留真实生产选题标题');
  }
});

test('W422-G4 (2.2.5 专属发布门禁): 台账导入强证据去重归并、完整迁移、经验索引同步、演示标签与 7 份旧文件脱敏防回流', () => {
  const _b64 = (s) => Buffer.from(s, 'base64').toString('utf8');

  // 1) CHANGELOG 2.2.5 节与矩阵对齐
  const changelog = readRepo('CHANGELOG.md');
  assert.match(changelog, /^\| 2\.2\.5 \|.*分册仍 39 \|$/m, 'CHANGELOG 兼容矩阵须包含 2.2.5 行');
  const idx225 = changelog.indexOf('## [2.2.5] - 2026-12-16');
  const idx224 = changelog.indexOf('## [2.2.4] - 2026-12-16');
  assert.ok(idx225 >= 0 && idx224 > idx225, 'CHANGELOG 须含 ## [2.2.5] 节且位于 2.2.4 之前');
  const sec225 = changelog.slice(idx225, idx224);
  for (const key of [
    'findCanonicalWorkForLedgerRow',
    'mergeDuplicateWorkIntoCanonical',
    'ledger_merge_canonical_work',
    'merge_duplicate_work',
    'templates/workbench-demo/app.js',
  ]) {
    assert.ok(sec225.includes(key), `CHANGELOG 2.2.5 缺少 ${key}`);
  }

  // 2) 实战经验分册与 README 索引同步
  const pb = readRepo('references/17-playbook/workbench/ledger-reconcile-and-overdue.md');
  assert.ok(countActualLines(pb) <= 150, 'ledger-reconcile-and-overdue.md 不得超过 150 行');
  for (const term of ['findCanonicalWorkForLedgerRow', 'mergeDuplicateWorkIntoCanonical', 'merge_suggestions', 'favorites', 'kb_outbox', '短标题']) {
    assert.ok(pb.includes(term), `ledger-reconcile-and-overdue.md 缺少 ${term}`);
  }
  const pbReadme = readRepo('references/17-playbook/README.md');
  assert.ok(
    pbReadme.includes('导入层去重归并（先归并，再对账）'),
    'references/17-playbook/README.md 须与公开投影同步包含导入层去重归并索引'
  );

  // 3) 离线演示 app.js 与工作台源码同步新增两条审计标签
  const demoAppJs = readRepo('templates/workbench-demo/app.js');
  assert.ok(demoAppJs.includes("ledger_merge_canonical_work: '台账合并关联已有作品'"), 'demo app.js 缺少 ledger_merge_canonical_work');
  assert.ok(demoAppJs.includes("merge_duplicate_work: '合并重复待发作品'"), 'demo app.js 缺少 merge_duplicate_work');

  let wbRoot = path.join(REPO_ROOT, 'templates', 'workbench-shell');
  if (!fs.existsSync(path.join(wbRoot, 'src', 'importers', 'ledger.mjs'))) {
    const localCfgPath = path.join(REPO_ROOT, 'build.local.json');
    if (fs.existsSync(localCfgPath)) {
      const localCfg = JSON.parse(fs.readFileSync(localCfgPath, 'utf8'));
      if (localCfg?.WB_INSTANCE_DIR) wbRoot = String(localCfg.WB_INSTANCE_DIR);
    }
  }
  for (const rel of ['src/lib/zh-codes.mjs', 'public/components/i18n.js']) {
    const txt = fs.readFileSync(path.join(wbRoot, rel), 'utf8');
    assert.ok(txt.includes('ledger_merge_canonical_work'), `${rel} 缺少 ledger_merge_canonical_work`);
    assert.ok(txt.includes('merge_duplicate_work'), `${rel} 缺少 merge_duplicate_work`);
  }

  // 4) 7 份已清理旧文件防回流守卫（base64 编码，确保零业务标题）
  const cleanedForbidden = [
    _b64('5ZukIDMwMEcg6LWE5paZ5om+5LiN5Yiw77yf6K6pIEFJIOabv+aIkee/u+ecn+eIvQ=='),
    _b64('MOWfuuehgO+8jOaVmeS9oOKAnOW8r+mBk+i2hei9puKAneWBmuWHuueUteW9seaEn0FJ6KeG6aKR77yB77yB'),
    _b64('NTAwIOWtpueRmOe9keivvuS6pOS7mOi0puWNleaLhuinow=='),
    _b64('5LiA5Lq6566h5YWt5Liq5rig6YGT5LiN6Z2g5q275omb'),
    _b64('6Iqx5Yeg5LiH5Lmw5pat572R5qCh5YC85LiN5YC877yf'),
    _b64('5pys5pyIR2l0SHVi5Lmd5aSn5paw56We57qn6aG555uu'),
    _b64('MzAwR+i1hOaWmeWIq+WGjeS6uuiCiee/u+S6hu+8geeUqE1DUOWFjeS4i+i9veebtOivu1BERg=='),
    _b64('MzAw6aG1UERG5Yir5YaN5ouW6L+b572R6aG1QUnkuobvvIzlhY3kuIvovb0z56eS5qCH6aG156CB'),
  ];
  const checkedPaths = [
    path.join(REPO_ROOT, 'references/17-playbook/platforms/xiaohongshu.md'),
    path.join(wbRoot, 'test/m114-w254-insp-shallow-detail.test.mjs'),
    path.join(wbRoot, 'test/m116-w256-compliance-fix.test.mjs'),
    path.join(wbRoot, 'test/m117-w328-ledger-orphan-and-archive-stats.test.mjs'),
    path.join(wbRoot, 'test/m36-12mp4-ux.test.mjs'),
    path.join(wbRoot, 'test/m87-w180-pipeline-closure.test.mjs'),
    path.join(wbRoot, 'test/publish-detect-and-window.test.mjs'),
  ];
  for (const p of checkedPaths) {
    assert.ok(fs.existsSync(p), `缺少检查文件：${p}`);
    const content = fs.readFileSync(p, 'utf8');
    for (const tok of cleanedForbidden) {
      assert.equal(content.includes(tok), false, `${path.basename(p)} 不得残留已清零的生产业务标题`);
    }
  }
});
