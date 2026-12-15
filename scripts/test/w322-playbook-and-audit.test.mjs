/**
 * W322 回归测试：官方/个人经验安全整合（playbook-merge.mjs）+ 老版本升级体检（upgrade-audit.mjs）
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { MANAGED_INDEX_MARKER, mergePlaybooks } from '../playbook-merge.mjs';
import { runUpgradeAudit } from '../upgrade-audit.mjs';
import { runSelfUpdate } from '../update.mjs';
import { initKbVault } from '../init-kb-vault.mjs';
import { buildCatalog, loadLock } from '../install-skills.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');

function makeTemp(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function readRepo(rel) {
  return fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
}

function writeFile(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
}

test('W322-1: playbook-merge 官方 v2.0.0→v2.0.1 整合、个人零覆盖、手写 INDEX 防冲突、备份、幂等、dry-run 与 _official 改动救援', () => {
  const tmp = makeTemp('w322-pb-merge-');
  try {
    const skillDir = path.join(tmp, 'skill');
    const localDir = path.join(tmp, 'home', '.dsbot-hive', 'playbook-local');
    const backupDir = path.join(tmp, 'home', '.dsbot-hive', 'backups');

    // 1. 构造官方 v2.0.0 经验库
    writeFile(path.join(skillDir, 'versions.manifest.json'), JSON.stringify({ skillVersion: '2.0.0' }));
    writeFile(path.join(skillDir, 'references', '17-playbook', 'platforms', 'zhihu.md'), '# 官方知乎规则 v2.0.0\n官方要点 A\n');
    writeFile(path.join(skillDir, 'references', '17-playbook', 'dsbot', 'permissions.md'), '# 官方权限规则 v2.0.0\n官方要点 B\n');
    writeFile(path.join(skillDir, 'references', '17-playbook', 'workbench', 'old-note.md'), '# 旧官方说明\n待废弃\n');

    // 2. 构造用户个人经验（含与官方同名同路径的 platforms/zhihu.md + 独立个人笔记 + 用户手写无标记 INDEX.md）
    const personalZhihuContent = '# 我的知乎踩坑记录\n绝对不能被覆盖或删除的个人原文！\n';
    const personalCustomContent = '# 我的私房工作流\n保留字节完全不变。\n';
    const handwrittenIndexContent = '# 我自己手写的目录\n绝不能被脚本覆盖！\n';
    const personalZhihuPath = path.join(localDir, 'platforms', 'zhihu.md');
    const personalCustomPath = path.join(localDir, 'my-workflow.md');
    const handwrittenIndexPath = path.join(localDir, 'INDEX.md');
    writeFile(personalZhihuPath, personalZhihuContent);
    writeFile(personalCustomPath, personalCustomContent);
    writeFile(handwrittenIndexPath, handwrittenIndexContent);

    // 3. --dry-run 严禁落盘任何文件
    const dryRes = mergePlaybooks({ skillDir, localDir, backupDir, dryRun: true });
    assert.equal(dryRes.ok, true);
    assert.equal(dryRes.dryRun, true);
    assert.equal(dryRes.changed, true);
    assert.equal(dryRes.officialAdded.length, 3);
    assert.equal(dryRes.conflictWithUserIndex, true);
    assert.equal(dryRes.indexFile, '_index.md');
    assert.equal(fs.existsSync(path.join(localDir, '_official')), false, '--dry-run 不得创建 _official');
    assert.equal(fs.existsSync(path.join(localDir, '.sync.json')), false, '--dry-run 不得写入 .sync.json');
    assert.equal(fs.existsSync(backupDir), false, '--dry-run 不得创建备份目录');

    // 4. 首次真实同步 v2.0.0：整包备份、手写 INDEX 完好、生成 _index.md 且双方并列、个人原文零改动
    const res1 = mergePlaybooks({ skillDir, localDir, backupDir });
    assert.equal(res1.ok, true);
    assert.equal(res1.changed, true);
    assert.equal(res1.idempotentNoop, false);
    assert.ok(res1.backupPath && fs.existsSync(res1.backupPath), '写入前必须整包备份用户个人目录');
    assert.equal(fs.readFileSync(path.join(res1.backupPath, 'my-workflow.md'), 'utf8'), personalCustomContent);
    assert.equal(fs.readFileSync(personalZhihuPath, 'utf8'), personalZhihuContent, '个人同名主题文件字节不得变化');
    assert.equal(fs.readFileSync(personalCustomPath, 'utf8'), personalCustomContent, '个人自建文件字节不得变化');
    assert.equal(fs.readFileSync(handwrittenIndexPath, 'utf8'), handwrittenIndexContent, '用户手写 INDEX.md 绝不得覆盖');

    const genIndexPath = path.join(localDir, '_index.md');
    assert.equal(fs.existsSync(genIndexPath), true, '与用户手写 INDEX.md 冲突时应改写 _index.md');
    const genIndexText = fs.readFileSync(genIndexPath, 'utf8');
    assert.ok(genIndexText.includes(MANAGED_INDEX_MARKER));
    assert.match(genIndexText, /_official\/platforms\/zhihu\.md/);
    assert.match(genIndexText, /platforms\/zhihu\.md/);
    assert.match(genIndexText, /my-workflow\.md/);
    assert.equal(res1.topicOverlaps.length, 1, '应检出官方与个人 platforms/zhihu.md 同主题对照');

    // 5. 重复执行严格幂等（无改动不重写、不再创建备份）
    const resIdem = mergePlaybooks({ skillDir, localDir, backupDir });
    assert.equal(resIdem.ok, true);
    assert.equal(resIdem.changed, false);
    assert.equal(resIdem.idempotentNoop, true);
    assert.equal(resIdem.backupPath, null);

    // 6. 模拟用户直接修改了 _official/dsbot/permissions.md 并在 _official/ 下放了个人文件，同时官方升到 v2.0.1（新增/更新/删除）
    const userEditedOfficial = '# 官方权限规则 v2.0.0\n用户自己在 _official 里追加的一行重要备注\n';
    const userExtraInOfficial = '# 用户误放到 _official 里的笔记\n不可丢失\n';
    writeFile(path.join(localDir, '_official', 'dsbot', 'permissions.md'), userEditedOfficial);
    writeFile(path.join(localDir, '_official', 'accidental-note.md'), userExtraInOfficial);

    writeFile(path.join(skillDir, 'versions.manifest.json'), JSON.stringify({ skillVersion: '2.0.1' }));
    writeFile(path.join(skillDir, 'references', '17-playbook', 'platforms', 'zhihu.md'), '# 官方知乎规则 v2.0.1\n官方要点 A + 新增 B\n');
    writeFile(path.join(skillDir, 'references', '17-playbook', 'platforms', 'xhs.md'), '# 官方小红书规则 v2.0.1\n新增小红书规则\n');
    fs.rmSync(path.join(skillDir, 'references', '17-playbook', 'workbench', 'old-note.md'));

    const res2 = mergePlaybooks({ skillDir, localDir, backupDir });
    assert.equal(res2.ok, true);
    assert.equal(res2.changed, true);
    assert.deepEqual(res2.officialAdded, ['platforms/xhs.md']);
    assert.deepEqual(res2.officialUpdated, ['platforms/zhihu.md']);
    assert.deepEqual(res2.officialRemoved, ['workbench/old-note.md']);
    assert.equal(res2.rescuedFiles.length, 2, '用户在 _official 内的修改与新增文件都必须先救援，不得无声覆盖');

    const rescuedPerm = res2.rescuedFiles.find((r) => r.rel === 'dsbot/permissions.md');
    const rescuedExtra = res2.rescuedFiles.find((r) => r.rel === 'accidental-note.md');
    assert.ok(rescuedPerm && fs.readFileSync(rescuedPerm.rescuedPath, 'utf8') === userEditedOfficial);
    assert.ok(rescuedExtra && fs.readFileSync(rescuedExtra.rescuedPath, 'utf8') === userExtraInOfficial);
    assert.equal(fs.existsSync(path.join(localDir, '_official', 'workbench', 'old-note.md')), false);
    assert.equal(fs.existsSync(path.join(localDir, '_official', 'platforms', 'xhs.md')), true);
    assert.equal(fs.readFileSync(personalZhihuPath, 'utf8'), personalZhihuContent, '升级后个人原文依旧一字未动');

    // 7. 无手写 INDEX.md 时的默认路径写入 INDEX.md + CLI --help 退 0
    const cleanLocal = path.join(tmp, 'clean-local');
    const resClean = mergePlaybooks({ skillDir, localDir: cleanLocal, backupDir });
    assert.equal(resClean.indexFile, 'INDEX.md');
    assert.equal(resClean.conflictWithUserIndex, false);
    assert.ok(fs.readFileSync(path.join(cleanLocal, 'INDEX.md'), 'utf8').includes(MANAGED_INDEX_MARKER));

    const helpOut = execFileSync(process.execPath, [path.join(REPO_ROOT, 'scripts', 'playbook-merge.mjs'), '--help'], { encoding: 'utf8' });
    assert.match(helpOut, /playbook-merge\.mjs/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('W322-2: update.mjs self (backup-reset) 自动救援老用户误写进技能目录 references/17-playbook/ 的个人经验', () => {
  const tmp = makeTemp('w322-skill-rescue-');
  try {
    const bareRemote = path.join(tmp, 'remote.git');
    const seedDir = path.join(tmp, 'seed');
    const localSkill = path.join(tmp, 'local-skill');
    const backupDir = path.join(tmp, 'backups');
    const playbookLocalDir = path.join(tmp, 'playbook-local');

    execFileSync('git', ['init', '--bare', '-b', 'main', bareRemote], { stdio: 'ignore' });
    execFileSync('git', ['clone', bareRemote, seedDir], { stdio: 'ignore' });
    execFileSync('git', ['-C', seedDir, 'config', 'user.email', 'test@example.com']);
    execFileSync('git', ['-C', seedDir, 'config', 'user.name', 'Tester']);
    writeFile(path.join(seedDir, 'versions.manifest.json'), JSON.stringify({ skillVersion: '2.0.0' }));
    writeFile(path.join(seedDir, 'references', '17-playbook', 'README.md'), '# 17 · 实战经验库\n');
    writeFile(path.join(seedDir, 'references', '17-playbook', 'dsbot', 'permissions.md'), '# 官方权限 v2.0.0\n');
    execFileSync('git', ['-C', seedDir, 'add', '-A']);
    execFileSync('git', ['-C', seedDir, 'commit', '-m', 'init v2.0.0'], { stdio: 'ignore' });
    execFileSync('git', ['-C', seedDir, 'push', '-u', 'origin', 'main'], { stdio: 'ignore' });

    execFileSync('git', ['clone', bareRemote, localSkill], { stdio: 'ignore' });

    // 上游发 v2.0.1
    writeFile(path.join(seedDir, 'versions.manifest.json'), JSON.stringify({ skillVersion: '2.0.1' }));
    writeFile(path.join(seedDir, 'references', '17-playbook', 'dsbot', 'permissions.md'), '# 官方权限 v2.0.1\n新官方条目\n');
    execFileSync('git', ['-C', seedDir, 'add', '-A']);
    execFileSync('git', ['-C', seedDir, 'commit', '-m', 'release v2.0.1'], { stdio: 'ignore' });
    execFileSync('git', ['-C', seedDir, 'push', 'origin', 'main'], { stdio: 'ignore' });

    // 老用户在本地技能目录 17-playbook 里直接新增和改动了个人经验
    const userNoteInSkill = '# 老用户误放在技能目录里的踩坑笔记\n绝不能在升级后丢掉\n';
    const userModInSkill = '# 官方权限 v2.0.0\n+ 我的本地补充\n';
    writeFile(path.join(localSkill, 'references', '17-playbook', 'platforms', 'my-pitfall.md'), userNoteInSkill);
    writeFile(path.join(localSkill, 'references', '17-playbook', 'dsbot', 'permissions.md'), userModInSkill);

    const updRes = runSelfUpdate({
      skillDir: localSkill,
      onDirty: 'backup-reset',
      backupDir,
      playbookLocalDir,
    });
    assert.equal(updRes.ok, true);
    assert.equal(updRes.mode, 'backup-reset');
    assert.equal(updRes.rescuedPlaybooks.length, 2, '技能目录 17-playbook 中新增和改动的两篇均须救援到 playbook-local');

    const rNew = path.join(playbookLocalDir, '_rescued-from-skill', 'platforms', 'my-pitfall.md');
    const rMod = path.join(playbookLocalDir, '_rescued-from-skill', 'dsbot', 'permissions.md');
    assert.equal(fs.readFileSync(rNew, 'utf8'), userNoteInSkill);
    assert.equal(fs.readFileSync(rMod, 'utf8'), userModInSkill);

    // 紧接着跑 playbook-merge，整合索引必须能看到救援回来的两篇个人文档
    const mergeRes = mergePlaybooks({ skillDir: localSkill, localDir: playbookLocalDir, backupDir });
    assert.equal(mergeRes.ok, true);
    const idx = fs.readFileSync(mergeRes.indexPath, 'utf8');
    assert.match(idx, /_rescued-from-skill\/platforms\/my-pitfall\.md/);
    assert.match(idx, /从技能目录救援/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('W322-3: upgrade-audit 只读体检准确检出老版本缺项/误装/假完成，修完后复检转 ok，且全程零改盘', async () => {
  const tmp = makeTemp('w322-upgrade-audit-');
  try {
    const fakeHome = path.join(tmp, 'home');
    const fakeDsh = path.join(tmp, 'dsh');
    const workDir = path.join(tmp, 'ai-team');
    const wbDir = path.join(workDir, 'workbench');
    const vaultDir = path.join(workDir, 'kb');
    const stateFile = path.join(fakeHome, '.dsbot-hive', 'state.json');
    const playbookDir = path.join(fakeHome, '.dsbot-hive', 'playbook-local');
    const skillsDir = path.join(fakeHome, '.agents', 'skills');

    // 1. 构造老版本 1.3.7 残留现场：
    //    - state 标记 s2-workbench / s3-deps 已完成，但实盘缺 A 类技能、装了被排除的 obsidian-headless、工作台仍是 1.x 且未绑 kb、KB 缺模板/私密库、未跑 playbook-merge
    writeFile(
      stateFile,
      JSON.stringify({
        skillVersion: '1.3.7',
        deploymentMode: 'desktop',
        os: process.platform,
        tier: 'tier1',
        workDir,
        workbenchDir: wbDir,
        vaultPath: vaultDir,
        teamMode: 'core5',
        completedSteps: ['probe', 'host-ready', 's2-workbench', 's3-deps'],
      })
    );
    writeFile(path.join(skillsDir, 'better-notes', 'SKILL.md'), '# better-notes\n');
    writeFile(path.join(skillsDir, 'obsidian-headless', 'SKILL.md'), '# excluded paid skill\n');

    writeFile(path.join(wbDir, 'core-manifest.json'), JSON.stringify({ version: '1.3.7' }));
    writeFile(path.join(wbDir, 'src', 'server.mjs'), '// 1.x stub\n');
    writeFile(path.join(wbDir, 'user', 'workbench.json'), JSON.stringify({ schema: 1, adapters: { kb: { mode: 'none', vaultDir: '' } } }));
    fs.mkdirSync(path.join(vaultDir, '00_Inbox'), { recursive: true });

    // DSH + ds-bot 运行态正常（聚焦老版本资产缺失检测）
    const desktopProf = path.join(fakeDsh, 'profiles', 'desktop');
    writeFile(path.join(fakeDsh, 'dsh-runtimes', 'dsh-primary-runtime', 'runtime.json'), JSON.stringify({ desktopVersion: '0.3.0-rc.2' }));
    writeFile(
      path.join(desktopProf, 'package.json'),
      JSON.stringify({ dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', 'ds-bot'] } }, dependencies: { 'ds-bot': '0.4.13' } })
    );
    writeFile(path.join(desktopProf, 'node_modules', 'ds-bot', 'package.json'), JSON.stringify({ name: 'ds-bot', version: '0.4.13' }));
    writeFile(path.join(fakeDsh, 'bot', 'state.lock'), JSON.stringify({ pid: process.pid, token: 'tok', since: Date.now() }));
    writeFile(path.join(fakeDsh, 'bot', 'state.json'), JSON.stringify({ lastSeenVersion: '0.4.13', mainBotIds: ['chief'] }));

    const auditBefore = await runUpgradeAudit({
      skillDir: REPO_ROOT,
      homeDir: fakeHome,
      env: { DSH_HOME: fakeDsh },
      stateFile,
      playbookLocalDir: playbookDir,
      isPidAlive: (pid) => pid === process.pid,
    });

    assert.equal(auditBefore.readOnly, true);
    assert.equal(auditBefore.isLegacyInstall, true);
    assert.equal(auditBefore.ok, false);

    const byId = (res, id) => res.checks.find((c) => c.id === id);
    assert.equal(byId(auditBefore, 'skillIntegrity').status, 'ok');
    assert.equal(byId(auditBefore, 'classASkills').status, 'missing');
    assert.ok(byId(auditBefore, 'classASkills').evidence.missingClassA.length >= 10);
    assert.ok(
      byId(auditBefore, 'classASkills').evidence.misinstalledExcluded.some((x) => x.skill === 'obsidian-headless'),
      '必须检出历史误装的 obsidian-headless'
    );
    assert.equal(fs.existsSync(path.join(skillsDir, 'obsidian-headless')), true, '只读体检绝不能自动删除任何目录');
    assert.match(byId(auditBefore, 'classASkills').fix, /install-skills\.mjs/);

    assert.equal(byId(auditBefore, 'workbench').status, 'misconfigured');
    assert.match(byId(auditBefore, 'workbench').fix, /update\.mjs.*apply/);

    assert.equal(byId(auditBefore, 'knowledgeBase').status, 'missing');
    assert.match(byId(auditBefore, 'knowledgeBase').fix, /init-kb-vault\.mjs/);

    assert.equal(byId(auditBefore, 'playbookIntegration').status, 'missing');
    assert.match(byId(auditBefore, 'playbookIntegration').fix, /playbook-merge\.mjs/);

    const stageCheck = byId(auditBefore, 'stateStages');
    assert.equal(stageCheck.status, 'misconfigured');
    assert.ok(stageCheck.evidence.falseCompletions.some((f) => f.step === 's2-workbench'));
    assert.ok(stageCheck.evidence.falseCompletions.some((f) => f.step === 's3-deps'));

    assert.equal(byId(auditBefore, 'runtimeAndCompat').status, 'ok');
    const mainBotCheck = byId(auditBefore, 'mainBotVerification');
    assert.equal(mainBotCheck.status, 'needsMainBot');
    assert.ok(mainBotCheck.evidence.expectedSections.some((s) => s.name === '1️⃣人知识库'));
    assert.ok(mainBotCheck.evidence.expectedSections.some((s) => s.name === '2️⃣内容小组'));
    assert.ok(mainBotCheck.evidence.expectedSections.some((s) => s.name === '3️⃣研发小组'));

    // 确认只读：playbookDir 仍不存在，未改盘
    assert.equal(fs.existsSync(playbookDir), false);

    // 2. 按体检修复命令逐项补齐：补齐全部 A 类技能、移走误装项、升工作台至 v2、初始化 KB 并回绑、跑 playbook-merge、补齐 state.json
    const catalog = buildCatalog(loadLock(path.join(REPO_ROOT, 'SKILL.lock')));
    for (const e of catalog.filter((x) => x.installable)) {
      writeFile(path.join(skillsDir, e.skill, 'SKILL.md'), `# ${e.skill}\n`);
    }
    fs.rmSync(path.join(skillsDir, 'obsidian-headless'), { recursive: true, force: true });

    writeFile(path.join(wbDir, '.workbench', 'installed.json'), JSON.stringify({ schema: 2, workbenchVersion: '2.0.0' }));
    writeFile(
      path.join(wbDir, 'user', 'workbench.json'),
      JSON.stringify({ schema: 2, listen: { host: '127.0.0.1', port: 8799 }, adapters: { kb: { mode: 'none', vaultDir: '' } }, depsRefreshedAt: '2026-12-15T00:00:00Z' })
    );
    await initKbVault({ vaultDir, bindWorkbenchDir: wbDir, stateFile, homeDir: fakeHome, restart: false, skillRoot: REPO_ROOT });
    mergePlaybooks({ skillDir: REPO_ROOT, localDir: playbookDir, backupDir: path.join(fakeHome, '.dsbot-hive', 'backups') });

    writeFile(
      stateFile,
      JSON.stringify({
        skillVersion: '2.0.0',
        deploymentMode: 'desktop',
        os: process.platform,
        tier: 'tier1',
        workDir,
        workbenchDir: wbDir,
        vaultPath: vaultDir,
        teamMode: 'core5',
        completedSteps: ['s0-probe', 's1-install', 's2-workbench', 's3-deps', 's5-team', 's6-verify', 's7-first-run'],
        skippedSteps: ['s4-xpan'],
      })
    );

    const auditAfter = await runUpgradeAudit({
      skillDir: REPO_ROOT,
      homeDir: fakeHome,
      env: { DSH_HOME: fakeDsh },
      stateFile,
      playbookLocalDir: playbookDir,
      isPidAlive: (pid) => pid === process.pid,
    });
    assert.equal(auditAfter.ok, true, `补齐后体检必须通过，实际摘要：${JSON.stringify(auditAfter.summary)}`);
    assert.equal(auditAfter.summary.missing, 0);
    assert.equal(auditAfter.summary.misconfigured, 0);
    assert.equal(auditAfter.summary.needsGuide, 0);
    assert.equal(auditAfter.summary.needsMainBot, 1);
    assert.equal(byId(auditAfter, 'classASkills').status, 'ok');
    assert.equal(byId(auditAfter, 'workbench').status, 'ok');
    assert.equal(byId(auditAfter, 'knowledgeBase').status, 'ok');
    assert.equal(byId(auditAfter, 'playbookIntegration').status, 'ok');
    assert.equal(byId(auditAfter, 'stateStages').status, 'ok');

    // 3. 损坏 state.json 优雅降级不崩 + CLI --help 与 --json
    const corruptState = path.join(tmp, 'corrupt-state.json');
    writeFile(corruptState, '{broken json');
    const auditCorrupt = await runUpgradeAudit({
      skillDir: REPO_ROOT,
      homeDir: fakeHome,
      env: { DSH_HOME: fakeDsh },
      stateFile: corruptState,
      playbookLocalDir: playbookDir,
      isPidAlive: (pid) => pid === process.pid,
    });
    assert.equal(byId(auditCorrupt, 'stateStages').status, 'misconfigured');

    const helpOut = execFileSync(process.execPath, [path.join(REPO_ROOT, 'scripts', 'upgrade-audit.mjs'), '--help'], { encoding: 'utf8' });
    assert.match(helpOut, /upgrade-audit\.mjs/);
    const cliJson = JSON.parse(
      execFileSync(
        process.execPath,
        [path.join(REPO_ROOT, 'scripts', 'upgrade-audit.mjs'), '--json', '--state-file', stateFile, '--playbook-dir', playbookDir],
        { env: { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome, DSH_HOME: fakeDsh }, encoding: 'utf8' }
      )
    );
    assert.equal(cliJson.readOnly, true);
    assert.equal(cliJson.ok, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('W322-4: 文档契约（20 / 08 接入 playbook-merge 与 upgrade-audit；17 / 18 / 18b / 22 统一个人经验落点）', () => {
  const s20 = readRepo('references/20-update-prompt.md');
  assert.match(s20, /playbook-merge\.mjs/);
  assert.match(s20, /upgrade-audit\.mjs/);
  assert.match(s20, /topicOverlaps/);
  assert.match(s20, /升级体检完成/);
  assert.match(s20, /1\.x→2\.0.*2\.0\.x/);

  const s08 = readRepo('references/08-incremental-upgrade.md');
  assert.match(s08, /playbook-merge\.mjs/);
  assert.match(s08, /upgrade-audit\.mjs/);
  assert.ok(s08.split(/\r?\n/).length <= 150, '08-incremental-upgrade.md 不得超过 150 行上限');

  for (const rel of [
    'references/17-playbook/README.md',
    'references/17-playbook/UPDATE-PROCESS.md',
    'references/18-install-v2-stages.md',
    'references/18b-prompt-stage2.md',
    'references/22-scheduled-task-templates.md',
  ]) {
    const doc = readRepo(rel);
    assert.match(doc, /~\/\.dsbot-hive\/playbook-local\//, `${rel} 必须写明个人经验目录 ~/.dsbot-hive/playbook-local/`);
    assert.match(doc, /playbook-merge\.mjs/, `${rel} 必须指向 scripts/playbook-merge.mjs 整合机制`);
  }
});
