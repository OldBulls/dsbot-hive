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
  assert.equal(pkg.version, '2.2.0');
  assert.equal(manifest.skillVersion, '2.2.0');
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

  // 四语 README 均须包含 wb.mjs cover、wb.mjs heartbeat 与 38 篇分册
  for (const rel of ['README.md', 'README.en.md', 'README.ja.md', 'README.ko.md']) {
    const text = readRepo(rel);
    assert.ok(text.includes('wb.mjs cover'), `${rel} 缺少 wb.mjs cover 说明`);
    assert.ok(text.includes('wb.mjs heartbeat'), `${rel} 缺少 wb.mjs heartbeat 说明`);
    assert.ok(text.includes('references/26-follower-snapshot-guide.md'), `${rel} 缺少分册 26 链接`);
    assert.match(text, /38\s*(篇|chapters|分冊|개)/, `${rel} 分册计数须为 38`);
  }
});
