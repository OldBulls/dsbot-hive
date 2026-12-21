import {createHash} from 'node:crypto';
import {spawnSync as runAuditCli} from 'node:child_process';
/**
 * W322 回归测试：官方/个人经验安全整合（playbook-merge.mjs）+ 老版本升级体检（upgrade-audit.mjs）
 */
import test from 'node:test';
import { polishLinks } from '../lib/bundled-polish.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { MANAGED_INDEX_MARKER, mergePlaybooks } from '../playbook-merge.mjs';
import { runUpgradeAudit } from '../upgrade-audit.mjs';
import { parsePorcelain, runSelfUpdate } from '../update.mjs';
import { initKbVault } from '../init-kb-vault.mjs';
import { installFromRepo, buildCatalog, loadLock } from '../install-skills.mjs';
import { detectPluginCompatibility } from '../lib/paths.mjs';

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

function syncFixtureCoreManifest(wbDir) {
  const release=path.join(wbDir,'..','release');
  fs.mkdirSync(release,{recursive:true});
  for(const name of ['scripts','templates','references','SKILL.md','SKILL.lock','versions.manifest.json'])
    fs.cpSync(path.join(REPO_ROOT,name),path.join(release,name),{recursive:true});
  const tpl=path.join(release,'templates','workbench-shell');
  const file=path.join(tpl,'core-manifest.json');
  const data=JSON.parse(fs.readFileSync(file));
  data.version='2.0.0';
  for(const f of data.files){
    const bytes=fs.readFileSync(path.join(tpl,f.path));
    f.sha256=createHash('sha256').update(bytes).digest('hex');
    writeFile(path.join(wbDir,f.path),bytes);
  }
  fs.writeFileSync(file,JSON.stringify(data));
  fs.copyFileSync(file,path.join(wbDir,'core-manifest.json'));
  const installed=path.join(wbDir,'.workbench/installed.json');
  writeFile(installed,JSON.stringify({...JSON.parse(fs.readFileSync(installed)),components:{core:{coreManifestSha256:createHash('sha256').update(fs.readFileSync(file)).digest('hex')}}}));
  return release;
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
    assert.match(byId(auditBefore, 'workbench').fix, /update\.mjs.*flow --json/);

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
    assert.deepEqual(
      mainBotCheck.evidence.expectedSections.map((s) => s.name),
      ['1️⃣人知识库', '2️⃣研发小组', '3️⃣内容小组']
    );
    const secItem = (mainBotCheck.evidence.items || []).find((i) => String(i.item || '').includes('分组'));
    assert.ok(secItem, 'mainBotVerification 必须包含分组对齐核对项');
    assert.match(secItem.criteria, /1️⃣人知识库.*2️⃣研发小组.*3️⃣内容小组/);
    assert.match(secItem.criteria, /5 人核心团队仅建第 1、2 组：1️⃣人知识库 与 2️⃣研发小组，不建空的第 3 组 3️⃣内容小组/);
    assert.equal(secItem.criteria.includes('2️⃣内容小组'), false);
    assert.equal(secItem.criteria.includes('3️⃣研发小组'), false);
    assert.doesNotMatch(
      JSON.stringify(mainBotCheck.evidence.items),
      /\b(?:core5|full11)\b/i,
      'upgrade-audit 输出文案不得向学员露出 core5 / full11'
    );

    // 确认只读：playbookDir 仍不存在，未改盘
    assert.equal(fs.existsSync(playbookDir), false);

    // 无回执的旧样本先模拟本人另存，禁止 force 覆盖。
    fs.renameSync(path.join(skillsDir,'better-notes'),path.join(fakeHome,'原有技能'));
    // 2. 按体检修复命令逐项补齐：补齐全部 A 类技能、移走误装项、升工作台至 v2、初始化 KB 并回绑、跑 playbook-merge、补齐 state.json
    const catalog = buildCatalog(loadLock(path.join(REPO_ROOT, 'SKILL.lock')));
    for (const e of catalog.filter((x) => x.installable)) {
      const src=path.join(fakeHome,'来源',e.skill);
      writeFile(path.join(src,'SKILL.md'), `# ${e.skill}\n测试样本\n`);
      assert.equal(installFromRepo(e,src,{dir:skillsDir,force:true}).ok,true,e.skill);
    }
    fs.rmSync(path.join(skillsDir, 'obsidian-headless'), { recursive: true, force: true });

    writeFile(path.join(wbDir, '.workbench', 'installed.json'), JSON.stringify({ schema: 2, workbenchVersion: '2.0.0' }));
    const release=syncFixtureCoreManifest(wbDir);
    writeFile(
      path.join(wbDir, 'user', 'workbench.json'),
      JSON.stringify({ schema: 2, listen: { host: '127.0.0.1', port: 8799 }, adapters: { kb: { mode: 'none', vaultDir: '' } }, depsRefreshedAt: '2026-12-15T00:00:00Z' })
    );
    await initKbVault({ vaultDir, bindWorkbenchDir: wbDir, stateFile, homeDir: fakeHome, restart: false, skillRoot: REPO_ROOT });
    mergePlaybooks({ skillDir: release, localDir: playbookDir, backupDir: path.join(fakeHome, '.dsbot-hive', 'backups') });

    const validSha = 'a'.repeat(64);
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
        installedComponents: {
          botRosterEvidenceSha256: validSha,
          s6VerifySha256: validSha,
          s7FirstRunSha256: validSha,
        },
        completedSteps: ['s0-probe', 's1-install', 's2-workbench', 's3-deps', 's5-team', 's6-verify', 's7-first-run'],
        skippedSteps: ['s4-xpan'],
      })
    );

    assert.ok(polishLinks({root: REPO_ROOT, home: fakeHome, env: {DSH_HOME: fakeDsh}, apply: true}).ok);
    const auditAfter = await runUpgradeAudit({
      skillDir: release,
      homeDir: fakeHome,
      env: { DSH_HOME: fakeDsh },
      stateFile,
      playbookLocalDir: playbookDir,
      isPidAlive: (pid) => pid === process.pid,
    });
    assert.equal(auditAfter.ok, false, `待主助手核验不能通过，实际摘要：${JSON.stringify(auditAfter.summary)}`);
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
      skillDir: release,
      homeDir: fakeHome,
      env: { DSH_HOME: fakeDsh },
      stateFile: corruptState,
      playbookLocalDir: playbookDir,
      isPidAlive: (pid) => pid === process.pid,
    });
    assert.equal(byId(auditCorrupt, 'stateStages').status, 'misconfigured');

    const helpOut = execFileSync(process.execPath, [path.join(REPO_ROOT, 'scripts', 'upgrade-audit.mjs'), '--help'], { encoding: 'utf8' });
    assert.match(helpOut, /upgrade-audit\.mjs/);
    const auditCliEnv = { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome, DSH_HOME: fakeDsh };
    delete auditCliEnv.DSH_PROFILE;
    const cli=runAuditCli(process.execPath,[path.join(REPO_ROOT,'scripts','upgrade-audit.mjs'),'--json','--state-file',stateFile,'--playbook-dir',playbookDir],{env:auditCliEnv,encoding:'utf8'});
    assert.equal(cli.status,1);
    const cliJson=JSON.parse(cli.stdout);
    assert.equal(cliJson.readOnly, true);
    assert.equal(cliJson.ok, false);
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
  // 按实文本行计，末尾换行不计一行
  assert.ok(s08.replace(/\r?\n$/, '').split(/\r?\n/).length <= 150, '08-incremental-upgrade.md 不得超过 150 行上限');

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

test('W331-1 (P1-1): update.mjs 中文路径含空格在 core.quotePath=true 下 backup-reset / stash / merge-md 三出口全部成功救援与备份', () => {
  // 1. parsePorcelain 单测：-z 格式（含中文、空格、重命名 R）与带引号八进制转义格式均准确解码
  const zOut = '?? references/17-playbook/平台 限流复盘.md\0R  references/17-playbook/新 名字.md\0references/17-playbook/旧 名字.md\0';
  assert.deepEqual(
    parsePorcelain(zOut).map((e) => ({ status: e.status, path: e.path })),
    [
      { status: '??', path: 'references/17-playbook/平台 限流复盘.md' },
      { status: 'R ', path: 'references/17-playbook/新 名字.md' },
    ]
  );
  // UTF-8 八进制转义：\345\271\263\345\217\260 = "平台"
  const quotedOut = '?? "references/17-playbook/\\345\\271\\263\\345\\217\\260 \\351\\231\\220\\346\\265\\201.md"\n';
  assert.equal(parsePorcelain(quotedOut)[0].path, 'references/17-playbook/平台 限流.md');

  // 2. 真实临时 git 仓库复现：开启 core.quotePath=true，逐一测 backup-reset / stash / merge-md（无冲突 + 冲突回退）
  const makeGitFixture = (tmpRoot, label) => {
    const dir = path.join(tmpRoot, label);
    const bareRemote = path.join(dir, 'remote.git');
    const seedDir = path.join(dir, 'seed');
    const localSkill = path.join(dir, 'local-skill');
    execFileSync('git', ['init', '--bare', '-b', 'main', bareRemote], { stdio: 'ignore' });
    execFileSync('git', ['clone', bareRemote, seedDir], { stdio: 'ignore' });
    execFileSync('git', ['-C', seedDir, 'config', 'user.email', 'test@example.com']);
    execFileSync('git', ['-C', seedDir, 'config', 'user.name', 'Tester']);
    writeFile(path.join(seedDir, 'versions.manifest.json'), JSON.stringify({ skillVersion: '2.0.0' }));
    writeFile(path.join(seedDir, 'references', '17-playbook', 'README.md'), '# 经验库 v2.0.0\n');
    writeFile(path.join(seedDir, 'references', '17-playbook', '平台 规则.md'), '# 官方中文规则 v2.0.0\n初始行\n');
    execFileSync('git', ['-C', seedDir, 'add', '-A']);
    execFileSync('git', ['-C', seedDir, 'commit', '-m', 'init v2.0.0'], { stdio: 'ignore' });
    execFileSync('git', ['-C', seedDir, 'push', '-u', 'origin', 'main'], { stdio: 'ignore' });

    execFileSync('git', ['clone', bareRemote, localSkill], { stdio: 'ignore' });
    execFileSync('git', ['-C', localSkill, 'config', 'user.email', 'test@example.com']);
    execFileSync('git', ['-C', localSkill, 'config', 'user.name', 'Tester']);
    // 显式开启 core.quotePath=true 复现默认 Git 中文转义行为
    execFileSync('git', ['-C', localSkill, 'config', 'core.quotePath', 'true']);

    // 上游更新 README（不冲突）或同时改中文规则（可选冲突）
    return { bareRemote, seedDir, localSkill, backupDir: path.join(dir, 'backups'), playbookLocalDir: path.join(dir, 'playbook-local') };
  };

  const tmp = makeTemp('w331-p1-1-');
  try {
    // 2a. backup-reset：未跟踪中文含空格文件 + 中文子目录 + 修改已跟踪中文文件
    {
      const fx = makeGitFixture(tmp, 'backup-reset');
      writeFile(path.join(fx.seedDir, 'versions.manifest.json'), JSON.stringify({ skillVersion: '2.0.1' }));
      execFileSync('git', ['-C', fx.seedDir, 'add', '-A']);
      execFileSync('git', ['-C', fx.seedDir, 'commit', '-m', 'v2.0.1'], { stdio: 'ignore' });
      execFileSync('git', ['-C', fx.seedDir, 'push', 'origin', 'main'], { stdio: 'ignore' });

      const newCnContent = '# 我的中文经验（含空格）\n绝不能丢失\n';
      const modCnContent = '# 官方中文规则 v2.0.0\n+ 我的本地补充\n';
      writeFile(path.join(fx.localSkill, 'references', '17-playbook', '个人 笔记', '平台 限流复盘.md'), newCnContent);
      writeFile(path.join(fx.localSkill, 'references', '17-playbook', '平台 规则.md'), modCnContent);

      const res = runSelfUpdate({
        skillDir: fx.localSkill,
        onDirty: 'backup-reset',
        backupDir: fx.backupDir,
        playbookLocalDir: fx.playbookLocalDir,
      });
      assert.equal(res.ok, true);
      assert.equal(res.mode, 'backup-reset');
      assert.equal(res.backedUpFiles.length, 2, `两份中文路径改动均应备份，实际：${JSON.stringify(res.backedUpFiles)}`);
      assert.equal(res.rescuedPlaybooks.length, 2, '两份中文路径改动均应救援到 playbook-local');
      assert.equal(
        fs.readFileSync(path.join(fx.playbookLocalDir, '_rescued-from-skill', '个人 笔记', '平台 限流复盘.md'), 'utf8'),
        newCnContent
      );
      assert.equal(
        fs.readFileSync(path.join(fx.playbookLocalDir, '_rescued-from-skill', '平台 规则.md'), 'utf8'),
        modCnContent
      );
      assert.equal(
        fs.readFileSync(path.join(res.backupPath, 'files', 'references', '17-playbook', '个人 笔记', '平台 限流复盘.md'), 'utf8'),
        newCnContent
      );
      assert.equal(
        fs.existsSync(path.join(fx.localSkill, 'references', '17-playbook', '个人 笔记')),
        false,
        'reset 后未跟踪中文子目录应清理干净'
      );
    }

    // 2b. stash 分支：stash 前同样必须先救援中文经验文件
    {
      const fx = makeGitFixture(tmp, 'stash');
      writeFile(path.join(fx.seedDir, 'versions.manifest.json'), JSON.stringify({ skillVersion: '2.0.1' }));
      execFileSync('git', ['-C', fx.seedDir, 'add', '-A']);
      execFileSync('git', ['-C', fx.seedDir, 'commit', '-m', 'v2.0.1'], { stdio: 'ignore' });
      execFileSync('git', ['-C', fx.seedDir, 'push', 'origin', 'main'], { stdio: 'ignore' });

      const stashNote = '# stash 模式中文经验\n操作前先救援\n';
      writeFile(path.join(fx.localSkill, 'references', '17-playbook', '小红书 笔记复盘.md'), stashNote);

      const res = runSelfUpdate({
        skillDir: fx.localSkill,
        onDirty: 'stash',
        backupDir: fx.backupDir,
        playbookLocalDir: fx.playbookLocalDir,
      });
      assert.equal(res.ok, true);
      assert.equal(res.mode, 'stash');
      assert.equal(res.rescuedPlaybooks.length, 1, 'stash 分支操作前必须先救援 17-playbook 个人经验');
      assert.equal(
        fs.readFileSync(path.join(fx.playbookLocalDir, '_rescued-from-skill', '小红书 笔记复盘.md'), 'utf8'),
        stashNote
      );
    }

    // 2c. merge-md 分支（无冲突 & 冲突回退）：操作前先救援且冲突回退时不重复拷贝
    {
      const fx = makeGitFixture(tmp, 'merge-md-clean');
      writeFile(path.join(fx.seedDir, 'references', '17-playbook', 'README.md'), '# 经验库 v2.0.1\n上游新段落\n');
      execFileSync('git', ['-C', fx.seedDir, 'add', '-A']);
      execFileSync('git', ['-C', fx.seedDir, 'commit', '-m', 'v2.0.1 readme'], { stdio: 'ignore' });
      execFileSync('git', ['-C', fx.seedDir, 'push', 'origin', 'main'], { stdio: 'ignore' });

      const mergeNote = '# merge-md 中文个人经验\n无冲突也要先救援\n';
      const mergeSrc = path.join(fx.localSkill, 'references', '17-playbook', '个人 笔记', '抖音 复盘记录.md');
      writeFile(mergeSrc, mergeNote);

      const res = runSelfUpdate({
        skillDir: fx.localSkill,
        onDirty: 'merge-md',
        backupDir: fx.backupDir,
        playbookLocalDir: fx.playbookLocalDir,
      });
      assert.equal(res.ok, true);
      assert.equal(res.mode, 'merge-md');
      assert.equal(res.rescuedPlaybooks.length, 1);
      assert.deepEqual(res.cleanedRescuedPlaybooks, ['references/17-playbook/个人 笔记/抖音 复盘记录.md']);
      assert.equal(
        fs.readFileSync(path.join(fx.playbookLocalDir, '_rescued-from-skill', '个人 笔记', '抖音 复盘记录.md'), 'utf8'),
        mergeNote,
        'playbook-local 必须保留完整救援副本'
      );
      assert.equal(fs.existsSync(mergeSrc), false, 'A5：merge-md 无冲突完成后技能目录不得再残留已被救援的未跟踪个人文件');
      assert.equal(
        fs.existsSync(path.join(fx.localSkill, 'references', '17-playbook', '个人 笔记')),
        false,
        '空中文子目录也应清理干净'
      );
      const statusAfterMerge = execFileSync('git', ['-C', fx.localSkill, 'status', '--porcelain'], { encoding: 'utf8' }).trim();
      assert.equal(statusAfterMerge, '', 'merge-md 清理已救援未跟踪个人文件后技能目录应保持干净');
    }
    {
      const fx = makeGitFixture(tmp, 'merge-md-conflict');
      writeFile(path.join(fx.seedDir, 'references', '17-playbook', '平台 规则.md'), '# 官方中文规则 v2.0.1\n上游冲突修改\n');
      execFileSync('git', ['-C', fx.seedDir, 'add', '-A']);
      execFileSync('git', ['-C', fx.seedDir, 'commit', '-m', 'v2.0.1 conflict'], { stdio: 'ignore' });
      execFileSync('git', ['-C', fx.seedDir, 'push', 'origin', 'main'], { stdio: 'ignore' });

      const localConflict = '# 官方中文规则 v2.0.0\n本地冲突修改\n';
      writeFile(path.join(fx.localSkill, 'references', '17-playbook', '平台 规则.md'), localConflict);

      const res = runSelfUpdate({
        skillDir: fx.localSkill,
        onDirty: 'merge-md',
        backupDir: fx.backupDir,
        playbookLocalDir: fx.playbookLocalDir,
      });
      assert.equal(res.ok, true);
      assert.equal(res.mode, 'merge-md-fallback-backup-reset');
      assert.equal(res.mergeConflict, true);
      assert.equal(res.rescuedPlaybooks.length, 1, '冲突回退不应重复救援生成两份');
      assert.equal(
        fs.readFileSync(path.join(fx.playbookLocalDir, '_rescued-from-skill', '平台 规则.md'), 'utf8'),
        localConflict
      );
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('W331-2 (P2-1 / P2-2 / P2-3): upgrade-audit 补齐 s1/s4-s7 假完成与 needsGuide 语义、自定义私密库路径、DSH_PROFILE 不存在强阻断', async () => {
  const tmp = makeTemp('w331-p2-audit-');
  try {
    const fakeHome = path.join(tmp, 'home');
    const fakeDsh = path.join(tmp, 'dsh');
    const workDir = path.join(tmp, 'ai-team');
    const wbDir = path.join(workDir, 'workbench');
    const vaultDir = path.join(workDir, 'kb');
    const customPrivateVault = path.join(tmp, 'my-secret-vault');
    const stateFile = path.join(fakeHome, '.dsbot-hive', 'state.json');
    const playbookDir = path.join(fakeHome, '.dsbot-hive', 'playbook-local');
    const skillsDir = path.join(fakeHome, '.agents', 'skills');

    // 准备全部 A 类技能、2.0 工作台、playbook-merge 与自定义路径私密库
    const catalog = buildCatalog(loadLock(path.join(REPO_ROOT, 'SKILL.lock')));
    for (const e of catalog.filter((x) => x.installable)) {
      const src=path.join(fakeHome,'来源',e.skill);
      writeFile(path.join(src,'SKILL.md'), `# ${e.skill}\n测试样本\n`);
      assert.equal(installFromRepo(e,src,{dir:skillsDir,force:true}).ok,true,e.skill);
    }
    writeFile(path.join(wbDir, '.workbench', 'installed.json'), JSON.stringify({ schema: 2, workbenchVersion: '2.0.0' }));
    const release=syncFixtureCoreManifest(wbDir);
    writeFile(
      path.join(wbDir, 'user', 'workbench.json'),
      JSON.stringify({ schema: 2, listen: { host: '127.0.0.1', port: 8799 }, adapters: { kb: { mode: 'none', vaultDir: '' } }, depsRefreshedAt: '2026-12-15T00:00:00Z' })
    );
    writeFile(stateFile, JSON.stringify({ skillVersion: '2.0.0', deploymentMode: 'desktop', os: process.platform, tier: 'tier1', workDir, workbenchDir: wbDir, vaultPath: '', completedSteps: [] }));
    await initKbVault({
      vaultDir,
      privateVaultDir: customPrivateVault,
      bindWorkbenchDir: wbDir,
      stateFile,
      homeDir: fakeHome,
      restart: false,
      skillRoot: REPO_ROOT,
    });
    mergePlaybooks({ skillDir: release, localDir: playbookDir, backupDir: path.join(fakeHome, '.dsbot-hive', 'backups') });

    // 验证 initKbVault 已把自定义 privateVaultPath 持久化到 state.json
    const stAfterInit = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert.equal(stAfterInit.privateVaultPath, customPrivateVault);
    assert.equal(fs.existsSync(`${vaultDir}_Private`), false, '未创建默认 _Private，只有自定义私密库');

    // DSH 仅存在 web profile（且里面故意放一个旧版 ds-bot@0.3.10 用于测 P2-3）
    const webProf = path.join(fakeDsh, 'profiles', 'web');
    writeFile(path.join(fakeDsh, 'dsh-runtimes', 'dsh-primary-runtime', 'runtime.json'), JSON.stringify({ desktopVersion: '0.3.0-rc.2' }));
    writeFile(
      path.join(webProf, 'package.json'),
      JSON.stringify({ dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', 'ds-bot'] } }, dependencies: { 'ds-bot': '0.3.10' } })
    );
    writeFile(path.join(webProf, 'node_modules', 'ds-bot', 'package.json'), JSON.stringify({ name: 'ds-bot', version: '0.3.10' }));

    // 1. P2-3：DSH_PROFILE 指向不存在的 desktop → 必须直接阻断 E-DSH-PROFILE-NOT-FOUND，且回退检查真实存在的 web 旧插件也阻断
    const badProfCompat = detectPluginCompatibility({
      platform: process.platform,
      homeDir: fakeHome,
      env: { DSH_HOME: fakeDsh, DSH_PROFILE: 'nonexistent-prof' },
    });
    assert.equal(badProfCompat.ok, false, 'DSH_PROFILE 指向不存在的 profile 绝不可返回 ok: true');
    assert.ok(
      badProfCompat.blocking.some((b) => b.code === 'E-DSH-PROFILE-NOT-FOUND'),
      `必须给出 E-DSH-PROFILE-NOT-FOUND 阻断码，实际：${JSON.stringify(badProfCompat.blocking)}`
    );
    assert.ok(
      badProfCompat.blocking.some((b) => b.code === 'E-DSBOT-LEGACY-MIX' && b.profile === 'web'),
      '回退核查真实存在的 web profile 时旧版 ds-bot 也必须作为阻断项暴露，而非全部降级成 warning'
    );

    // 修正 web profile 为兼容 0.4.13 + 运行态正常
    writeFile(
      path.join(webProf, 'package.json'),
      JSON.stringify({ dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', 'ds-bot'] } }, dependencies: { 'ds-bot': '0.4.13' } })
    );
    writeFile(path.join(webProf, 'node_modules', 'ds-bot', 'package.json'), JSON.stringify({ name: 'ds-bot', version: '0.4.13' }));
    writeFile(path.join(fakeDsh, 'bot', 'state.lock'), JSON.stringify({ pid: process.pid, token: 'tok', since: Date.now() }));
    writeFile(path.join(fakeDsh, 'bot', 'state.json'), JSON.stringify({ lastSeenVersion: '0.4.13', mainBotIds: ['chief'] }));

    // 即使真实 web 正常，DSH_PROFILE 指向不存在的 profile 仍须阻断 E-DSH-PROFILE-NOT-FOUND
    const badProfOnly = detectPluginCompatibility({
      platform: process.platform,
      homeDir: fakeHome,
      env: { DSH_HOME: fakeDsh, DSH_PROFILE: 'ghost-profile' },
    });
    assert.equal(badProfOnly.ok, false);
    assert.equal(badProfOnly.blocking[0].code, 'E-DSH-PROFILE-NOT-FOUND');

    // 2. P2-1：手工伪造 s1/s4/s5/s6/s7 完成但无客观证据（同时 s1 因 ghost-profile 阻断异常）→ 全部进入 falseCompletions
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
        privateVaultPath: customPrivateVault,
        teamMode: 'core5',
        installedComponents: {},
        completedSteps: ['s0-probe', 's1-install', 's2-workbench', 's3-deps', 's4-xpan', 's5-team', 's6-verify', 's7-first-run'],
      })
    );
    const fakeAudit = await runUpgradeAudit({
      skillDir: release,
      homeDir: fakeHome,
      env: { DSH_HOME: fakeDsh, DSH_PROFILE: 'ghost-profile' },
      stateFile,
      playbookLocalDir: playbookDir,
      isPidAlive: (pid) => pid === process.pid,
    });
    assert.equal(fakeAudit.ok, false);
    // P2-2：自定义私密库必须判定 ok，不误报缺 <vault>_Private
    const kbCheck = fakeAudit.checks.find((c) => c.id === 'knowledgeBase');
    assert.equal(kbCheck.status, 'ok', `自定义私密库不应误报缺失：${kbCheck.detail}`);
    assert.equal(kbCheck.evidence.privateVaultDir, customPrivateVault);
    assert.equal(kbCheck.evidence.privateVaultIsDefaultConvention, false);

    // P2-1：s1-install / s4-xpan / s5-team / s6-verify / s7-first-run 均应被检出假完成
    const fcSteps = fakeAudit.checks.find((c) => c.id === 'stateStages').evidence.falseCompletions.map((f) => f.step);
    for (const st of ['s1-install', 's4-xpan', 's5-team', 's6-verify', 's7-first-run']) {
      assert.ok(fcSteps.includes(st), `必须检出 ${st} 假完成，实际：${JSON.stringify(fcSteps)}`);
    }

    // 3. P2-1：当 missing=0、misconfigured=0 但仍有未完成阶段（needsGuide=1）时，audit.ok 必须为 false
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
        privateVaultPath: customPrivateVault,
        teamMode: 'core5',
        completedSteps: ['s0-probe', 's1-install', 's2-workbench', 's3-deps'],
        skippedSteps: ['s4-xpan'],
      })
    );
    assert.ok(polishLinks({root: REPO_ROOT, home: fakeHome, env: {DSH_HOME: fakeDsh}, apply: true}).ok);
    const guideAudit = await runUpgradeAudit({
      skillDir: release,
      homeDir: fakeHome,
      env: { DSH_HOME: fakeDsh },
      stateFile,
      playbookLocalDir: playbookDir,
      isPidAlive: (pid) => pid === process.pid,
    });
    assert.equal(guideAudit.summary.missing, 0);
    assert.equal(guideAudit.summary.misconfigured, 0);
    assert.equal(guideAudit.summary.needsGuide, 1);
    assert.equal(guideAudit.ok, false, '存在 needsGuide（待补引导阶段）时 audit.ok 必须为 false');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('W340-1 (A2): state-ctl init 保留已有 privateVaultPath 与 noPrivateVault 字段，重跑后 upgrade-audit 不误报', async () => {
  const tmp = makeTemp('w340-state-init-');
  try {
    const fakeHome = path.join(tmp, 'home');
    const fakeDsh = path.join(tmp, 'dsh');
    const workDir = path.join(tmp, 'ai-team');
    const wbDir = path.join(workDir, 'workbench');
    const vaultDir = path.join(workDir, 'kb');
    const customPrivate = path.join(tmp, 'custom-private-vault');
    const stateFile = path.join(fakeHome, '.dsbot-hive', 'state.json');
    const stateNoPriv = path.join(fakeHome, '.dsbot-hive', 'state-nopriv.json');
    const playbookDir = path.join(fakeHome, '.dsbot-hive', 'playbook-local');
    const stateCtlScript = path.join(REPO_ROOT, 'scripts', 'state-ctl.mjs');

    // 1. 构造含自定义 privateVaultPath 的 state.json 并重跑 state-ctl init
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
        privateVaultPath: customPrivate,
        completedSteps: ['s0-probe'],
      })
    );
    const cliEnv = { ...process.env, HOME: fakeHome, USERPROFILE: fakeHome, DSH_HOME: fakeDsh };
    delete cliEnv.DSH_PROFILE;
    const initOut1 = JSON.parse(
      execFileSync(process.execPath, [stateCtlScript, 'init', '--state-file', stateFile], {
        env: cliEnv,
        encoding: 'utf8',
      })
    );
    assert.equal(initOut1.ok, true);
    assert.equal(initOut1.state.privateVaultPath, customPrivate, '重跑 state-ctl init 必须保留 privateVaultPath');
    assert.equal(JSON.parse(fs.readFileSync(stateFile, 'utf8')).privateVaultPath, customPrivate);

    // 2. 构造含 noPrivateVault: true 的 state.json 并重跑 state-ctl init
    writeFile(
      stateNoPriv,
      JSON.stringify({
        skillVersion: '2.0.0',
        deploymentMode: 'desktop',
        os: process.platform,
        tier: 'tier1',
        workDir,
        vaultPath: vaultDir,
        noPrivateVault: true,
        completedSteps: [],
      })
    );
    const initOut2 = JSON.parse(
      execFileSync(process.execPath, [stateCtlScript, 'init', '--state-file', stateNoPriv], {
        env: cliEnv,
        encoding: 'utf8',
      })
    );
    assert.equal(initOut2.ok, true);
    assert.equal(initOut2.state.noPrivateVault, true, '重跑 state-ctl init 必须保留 noPrivateVault');

    // 3. 初始化自定义私密库后重跑 state-ctl init，再跑 upgrade-audit 确认知识库项不误报缺 <vault>_Private
    writeFile(path.join(wbDir, '.workbench', 'installed.json'), JSON.stringify({ schema: 2, workbenchVersion: '2.0.0' }));
    const release=syncFixtureCoreManifest(wbDir);
    writeFile(
      path.join(wbDir, 'user', 'workbench.json'),
      JSON.stringify({ schema: 2, listen: { host: '127.0.0.1', port: 8799 }, adapters: { kb: { mode: 'none', vaultDir: '' } }, depsRefreshedAt: '2026-12-15T00:00:00Z' })
    );
    await initKbVault({
      vaultDir,
      privateVaultDir: customPrivate,
      bindWorkbenchDir: wbDir,
      stateFile,
      homeDir: fakeHome,
      restart: false,
      skillRoot: REPO_ROOT,
    });
    // 再次重跑 state-ctl init 模拟老用户重初始化
    execFileSync(process.execPath, [stateCtlScript, 'init', '--state-file', stateFile], { env: cliEnv, encoding: 'utf8' });
    const auditAfterInit = await runUpgradeAudit({
      skillDir: REPO_ROOT,
      homeDir: fakeHome,
      env: { DSH_HOME: fakeDsh },
      stateFile,
      playbookLocalDir: playbookDir,
    });
    const kbCheck = auditAfterInit.checks.find((c) => c.id === 'knowledgeBase');
    assert.equal(kbCheck.status, 'ok', `state-ctl init 重跑后自定义私密库不应被误报缺失：${kbCheck.detail}`);
    assert.equal(kbCheck.evidence.privateVaultDir, customPrivate);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
