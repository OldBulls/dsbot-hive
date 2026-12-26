/**
 * Phase 1 视频组件只读推荐与深看飞轮同步回归测试（scripts/test/video-flywheel-sync.test.mjs）
 *
 * - 验证 46 组件 catalog.json (v0.6.0，含 original/neo-editorial-flow 4 自编 MIT 组件) + 157 镜头卡 shot-cards-index.json + overrides + sequence-recipes 完整性；
 * - 验证 build-shot-index.mjs --verify 双向 3D (35/122)、时长 (148/4/5) 与 14 overrides 全部通过；
 * - 验证 versions.manifest.json (2.10.1) / package.json (2.10.1) / references/28 (<=150 行、零 Phase 2 承诺)；
 * - 验证 upgrade-audit.mjs checkVideoFlywheelAssetSync() 哈希匹配通过与篡改失配报警；
 * - 在私有源仓中执行隔离临时副本的真实非 dry-run build-public.mjs 投影，并对落盘 400 文件执行 sanitize-scan.mjs 断言 0 命中。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  OWN_RECIPE_3D_TOKEN_RE,
  KNOWN_3D_SLUGS,
  HIVE_CATALOG_51_PRESET,
  HIVE_CATALOG_55_PRESET,
  LOCAL_CATALOG_51_PRESET,
  extractOwnRecipeBody,
  verifyCatalog,
  verifyCatalog42,
  verifyShotCardsIndex,
} from '../build-shot-index.mjs';
import { checkVideoFlywheelAssetSync } from '../upgrade-audit.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const VC_DIR = path.join(REPO_ROOT, 'templates', 'video-components');
const SANITIZE_SCRIPT = path.join(REPO_ROOT, 'scripts', 'sanitize-scan.mjs');

function walkFiles(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkFiles(full));
    else if (ent.isFile()) out.push(full);
  }
  return out;
}

function countActualLines(text) {
  return String(text || '').replace(/\r?\n$/, '').split(/\r?\n/).length;
}

test('video-flywheel-sync: 55 v0.8.0 + 157 索引 + 14 overrides + sequence-recipes + versions 2.23.0 + 分册 28 + 三套组件单测合规', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'versions.manifest.json'), 'utf8'));
  assert.equal(pkg.version, '2.23.0');
  assert.equal(manifest.skillVersion, '2.23.0');
  assert.equal(manifest.templateVersions?.videoComponents, '2.23.0');

  const cat = JSON.parse(fs.readFileSync(path.join(VC_DIR, 'catalog.json'), 'utf8'));
  assert.equal(cat.version, '0.8.0');
  assert.equal(cat.components.length, 55);

  // 55×10 键 recommendProfile + 43 项组件文件 SHA-256 + 4 项共享 helper SHA-256 + 唯一 transition + 3D/three/CSS-perspective 不变量 + Apache 署名自动门禁
  const catRes = verifyCatalog({ vcDir: VC_DIR, ...HIVE_CATALOG_55_PRESET });
  assert.equal(catRes.ok, true, JSON.stringify(catRes.errors));
  assert.equal(catRes.componentCount, 55);
  assert.equal(catRes.shaVerifiedCount, 43);
  assert.equal(catRes.helperShaVerifiedCount, 4);
  assert.deepEqual(catRes.transitionIds, ['clean-chapter-divider']);

  // 运行 original/primitives、original/neo-editorial-flow 与 adapted 三套组件单测
  const primTestRes = spawnSync(
    process.execPath,
    ['--test', path.join(VC_DIR, 'original', 'primitives', 'tests', 'primitives-v2190.test.mjs')],
    { encoding: 'utf8', windowsHide: true }
  );
  assert.equal(primTestRes.status, 0, primTestRes.stdout + primTestRes.stderr);
  const origTestRes = spawnSync(
    process.execPath,
    ['--test', path.join(VC_DIR, 'original', 'neo-editorial-flow', 'tests', 'components.test.mjs')],
    { encoding: 'utf8', windowsHide: true }
  );
  assert.equal(origTestRes.status, 0, origTestRes.stdout + origTestRes.stderr);
  const adaptedTestRes = spawnSync(
    process.execPath,
    ['--test', path.join(VC_DIR, 'adapted', 'tests', 'adapted.test.mjs')],
    { encoding: 'utf8', windowsHide: true }
  );
  assert.equal(adaptedTestRes.status, 0, adaptedTestRes.stdout + adaptedTestRes.stderr);

  const vres = verifyShotCardsIndex({ vcDir: VC_DIR });
  assert.equal(vres.ok, true, JSON.stringify(vres.errors));
  assert.equal(vres.itemCount, 157);
  assert.equal(vres.true3dCount, 35);
  assert.equal(vres.false3dCount, 122);
  assert.deepEqual(vres.branchCounts, { seconds: 148, frames: 4, fallback: 5 });

  // 验证共享 extractOwnRecipeBody() 对 157 卡逐卡判定与落盘索引 100% 一致（35 true / 122 false）
  const idx = JSON.parse(fs.readFileSync(path.join(VC_DIR, 'shot-cards-index.json'), 'utf8'));
  let sharedTrue3d = 0;
  let sharedFalse3d = 0;
  for (const item of idx.items) {
    const md = fs.readFileSync(path.join(VC_DIR, item.cardPath), 'utf8');
    const exp3d =
      item.slug.split('-').includes('3d') ||
      KNOWN_3D_SLUGS.has(item.slug) ||
      OWN_RECIPE_3D_TOKEN_RE.test(extractOwnRecipeBody(md));
    assert.equal(item.recommendProfile.engineRequirements.requires3dPerspective, exp3d, `3D drift on ${item.canonicalId}`);
    if (exp3d) sharedTrue3d += 1;
    else sharedFalse3d += 1;
  }
  assert.equal(sharedTrue3d, 35);
  assert.equal(sharedFalse3d, 122);

  // sequence-recipes.json 引用的 ID 均存在于 55+157 中
  const validIds = new Set([
    ...cat.components.map((c) => c.id),
    ...idx.items.map((x) => x.canonicalId),
  ]);
  const recipes = JSON.parse(fs.readFileSync(path.join(VC_DIR, 'sequence-recipes.json'), 'utf8'));
  assert.ok(Array.isArray(recipes.recipes) && recipes.recipes.length >= 4);
  for (const r of recipes.recipes) {
    assert.ok(validIds.has(r.grammarCardId), `Invalid grammarCardId ${r.grammarCardId}`);
    for (const b of r.beats) {
      for (const pid of b.preferredIds) {
        assert.ok(validIds.has(pid), `Invalid preferredId ${pid}`);
      }
    }
  }

  // 分册 28 行数 <= 150、零 Phase 2 承诺、已接入 SKILL.md 与四语 README
  const ref28 = fs.readFileSync(path.join(REPO_ROOT, 'references', '28-video-flywheel-and-ab-roll-guide.md'), 'utf8');
  assert.ok(countActualLines(ref28) <= 150, `references/28 超出 150 行上限`);
  for (const bannedPhase2 of ['component-author.mjs', 'sandbox-runner.mjs', 'dcs-verifierd', 'SIGNING-KEYS', 'ready-render-verified']) {
    assert.equal(ref28.includes(bannedPhase2), false, `references/28 禁止宣称 Phase 2 项 ${bannedPhase2}`);
  }
  const skillMd = fs.readFileSync(path.join(REPO_ROOT, 'SKILL.md'), 'utf8');
  assert.ok(countActualLines(skillMd) <= 100, `SKILL.md 超出 100 行上限`);
  assert.ok(skillMd.includes('references/28-video-flywheel-and-ab-roll-guide.md'));
  for (const readme of ['README.md', 'README.en.md', 'README.ja.md', 'README.ko.md']) {
    const content = fs.readFileSync(path.join(REPO_ROOT, readme), 'utf8');
    assert.ok(content.includes('references/28-video-flywheel-and-ab-roll-guide.md'), `${readme} 缺少分册 28 链接`);
  }
});

test('video-flywheel-sync: verifyCatalog 拦截 recommendProfile 退化、非法 transition、缺 SHA-256 与 3D 约束破坏', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-vf-cat42-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const srcCat = JSON.parse(fs.readFileSync(path.join(VC_DIR, 'catalog.json'), 'utf8'));

  // 1) 删除某条 recommendProfile 必填键 -> 失败
  const missingKey = structuredClone(srcCat);
  delete missingKey.components[0].recommendProfile.readabilityAndAudioContract;
  const p1 = path.join(tmp, 'cat-missing-key.json');
  fs.writeFileSync(p1, JSON.stringify(missingKey), 'utf8');
  const r1 = verifyCatalog({ vcDir: VC_DIR, catalogPath: p1 });
  assert.equal(r1.ok, false);
  assert.ok(r1.errors.some((e) => e.includes('readabilityAndAudioContract')));

  // 2) 非 clean-chapter-divider 标为 transition -> 失败
  const badRole = structuredClone(srcCat);
  const nonDivider = badRole.components.find((c) => c.id !== 'clean-chapter-divider');
  nonDivider.recommendProfile.componentRole = 'transition';
  const p2 = path.join(tmp, 'cat-bad-role.json');
  fs.writeFileSync(p2, JSON.stringify(badRole), 'utf8');
  const r2 = verifyCatalog({ vcDir: VC_DIR, catalogPath: p2 });
  assert.equal(r2.ok, false);
  assert.ok(r2.errors.some((e) => e.includes('componentRole must be "segment-scene"')));

  // 3) requires3dPerspective=true 却混入 hyperframes -> 失败
  const bad3d = structuredClone(srcCat);
  const c3d = bad3d.components.find((c) => c.recommendProfile.engineRequirements.requires3dPerspective);
  c3d.recommendProfile.engineRequirements.engines = ['remotion', 'hyperframes'];
  const p3 = path.join(tmp, 'cat-bad-3d.json');
  fs.writeFileSync(p3, JSON.stringify(bad3d), 'utf8');
  const r3 = verifyCatalog({ vcDir: VC_DIR, catalogPath: p3 });
  assert.equal(r3.ok, false);
  assert.ok(r3.errors.some((e) => e.includes('requires3dPerspective=true demands engines')));

  // 4) CardWallBackdrop 含 CSS 3D 透视但把 requires3dPerspective 改成 false -> 失败
  const badCss3d = structuredClone(srcCat);
  const cw = badCss3d.components.find((c) => c.id === 'original-p1-card-wall-backdrop');
  cw.recommendProfile.engineRequirements.requires3dPerspective = false;
  const p4 = path.join(tmp, 'cat-bad-css3d.json');
  fs.writeFileSync(p4, JSON.stringify(badCss3d), 'utf8');
  const r4 = verifyCatalog({ vcDir: VC_DIR, catalogPath: p4 });
  assert.equal(r4.ok, false);
  assert.ok(r4.errors.some((e) => e.includes('CSS-perspective')));

  // 5) 删掉 file-backed 新组件 sha256 -> 硬拦截（不得以 ok=true 放过）
  const missingShaNew = structuredClone(srcCat);
  delete missingShaNew.components.find((c) => c.id === 'original-p1-card-wall-backdrop').sha256;
  const p5 = path.join(tmp, 'cat-missing-sha-new.json');
  fs.writeFileSync(p5, JSON.stringify(missingShaNew), 'utf8');
  const r5 = verifyCatalog({ vcDir: VC_DIR, catalogPath: p5 });
  assert.equal(r5.ok, false);
  assert.ok(r5.errors.some((e) => e.includes('missing valid 64-hex sha256')));
  assert.ok(r5.errors.some((e) => e.includes('Expected 43 verified file-backed sha256')));

  // 6) 删掉任一已有 file-backed 条目 sha256 -> 硬拦截
  const missingShaAdapted = structuredClone(srcCat);
  const adaptedEntry = missingShaAdapted.components.find((c) => c.sourcePath?.startsWith('adapted/'));
  delete adaptedEntry.sha256;
  const p6 = path.join(tmp, 'cat-missing-sha-adapted.json');
  fs.writeFileSync(p6, JSON.stringify(missingShaAdapted), 'utf8');
  const r6 = verifyCatalog({ vcDir: VC_DIR, catalogPath: p6 });
  assert.equal(r6.ok, false);
  assert.ok(r6.errors.some((e) => e.includes('missing valid 64-hex sha256')));

  // 7) 篡改或删除共享安全 helper（flow-math.ts）的 sharedHelperSha256 -> 硬拦截
  const badHelperSha = structuredClone(srcCat);
  badHelperSha.sources['original-neo-editorial-flow'].sharedHelperSha256['original/neo-editorial-flow/src/flow-math.ts'] =
    '0'.repeat(64);
  const p7 = path.join(tmp, 'cat-bad-helper-sha.json');
  fs.writeFileSync(p7, JSON.stringify(badHelperSha), 'utf8');
  const r7 = verifyCatalog({ vcDir: VC_DIR, catalogPath: p7 });
  assert.equal(r7.ok, false);
  assert.ok(r7.errors.some((e) => e.includes('shared helper sha256 mismatch')));

  const missingHelperSha = structuredClone(srcCat);
  delete missingHelperSha.sources['original-neo-editorial-flow'].sharedHelperSha256['original/neo-editorial-flow/src/flow-math.ts'];
  const p8 = path.join(tmp, 'cat-missing-helper-sha.json');
  fs.writeFileSync(p8, JSON.stringify(missingHelperSha), 'utf8');
  const r8 = verifyCatalog({ vcDir: VC_DIR, catalogPath: p8 });
  assert.equal(r8.ok, false);
  assert.ok(r8.errors.some((e) => e.includes('missing required helper')));

  // 8) VC-A09 双源 helper 负例：缺失 original-cleanroom-primitives、缺 remotion-adapter.mjs、改 helper SHA、非法 preset
  const missingPrimSrc = structuredClone(srcCat);
  delete missingPrimSrc.sources['original-cleanroom-primitives'];
  const p9 = path.join(tmp, 'cat-missing-prim-src.json');
  fs.writeFileSync(p9, JSON.stringify(missingPrimSrc), 'utf8');
  const r9 = verifyCatalog({ vcDir: VC_DIR, catalogPath: p9 });
  assert.equal(r9.ok, false);
  assert.ok(r9.errors.some((e) => e.includes('original-cleanroom-primitives')));

  const missingAdapterHelper = structuredClone(srcCat);
  delete missingAdapterHelper.sources['original-cleanroom-primitives'].sharedHelperSha256['original/primitives/remotion-adapter.mjs'];
  const p10 = path.join(tmp, 'cat-missing-adapter-helper.json');
  fs.writeFileSync(p10, JSON.stringify(missingAdapterHelper), 'utf8');
  const r10 = verifyCatalog({ vcDir: VC_DIR, catalogPath: p10 });
  assert.equal(r10.ok, false);
  assert.ok(r10.errors.some((e) => e.includes('remotion-adapter.mjs')));

  const badAdapterSha = structuredClone(srcCat);
  badAdapterSha.sources['original-cleanroom-primitives'].sharedHelperSha256['original/primitives/remotion-adapter.mjs'] = 'f'.repeat(64);
  const p11 = path.join(tmp, 'cat-bad-adapter-sha.json');
  fs.writeFileSync(p11, JSON.stringify(badAdapterSha), 'utf8');
  const r11 = verifyCatalog({ vcDir: VC_DIR, catalogPath: p11 });
  assert.equal(r11.ok, false);
  assert.ok(r11.errors.some((e) => e.includes('shared helper sha256 mismatch on original/primitives/remotion-adapter.mjs')));

  const badPreset = verifyCatalog({ vcDir: VC_DIR, preset: 'non-existent-preset' });
  assert.equal(badPreset.ok, false);
  assert.ok(badPreset.errors.some((e) => e.includes('Unknown verifyCatalog preset')));
  assert.equal(LOCAL_CATALOG_51_PRESET.expectedVersion, '0.5.0');
  assert.equal(LOCAL_CATALOG_51_PRESET.expectedHelperCount, 2);
  assert.equal(verifyCatalog42, verifyCatalog);
  assert.deepEqual([HIVE_CATALOG_51_PRESET.expectedCount, HIVE_CATALOG_51_PRESET.expectedVersion,
    HIVE_CATALOG_51_PRESET.expectedHelperCount], [51, '0.7.0', 4]);
  assert.equal(verifyCatalog({vcDir: VC_DIR, preset:'hive-55'}).true3dCount,6);
  for (const preset of ['local-51','hive-51']) assert.equal(verifyCatalog({vcDir: VC_DIR, preset}).ok,false);
  const mutations = [
    c => { c.components.at(-1).id = 'unregistered'; },
    c => { c.components.at(-1).id = c.components[0].id; },
    c => { c.components.at(-1).sha256 = 'f'.repeat(64); },
    c => { delete c.components.at(-1).recommendProfile.engineRequirements; },
    c => { c.components.find(x=>x.id==='hook-wall-claim-proof-opener').recommendProfile.engineRequirements.requires3dPerspective=false; },
  ];
  for (const [i,mutate] of mutations.entries()) {
    const c=structuredClone(srcCat);
    mutate(c);
    const file=path.join(tmp,'negative-'+i+'.json');
    fs.writeFileSync(file,JSON.stringify(c));
    assert.equal(verifyCatalog({vcDir:VC_DIR,catalogPath:file,preset:'hive-55'}).ok,false,'negative-'+i);
  }
});

test('video-flywheel-sync: checkVideoFlywheelAssetSync 精准核验双端哈希一致与失配拦截', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-vf-audit-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  // 1) 未安装 DCS 时返回 ok
  const noDcs = checkVideoFlywheelAssetSync({ skillDir: REPO_ROOT, homeDir: tmp });
  assert.equal(noDcs.status, 'ok');
  assert.equal(noDcs.evidence.dcsInstalled, false);

  // 2) 安装了匹配的 DCS 白名单 -> ok + syncedWithDcs=true
  const fakeDcs = path.join(tmp, '.agents', 'skills', 'director-cut-studio');
  fs.mkdirSync(path.join(fakeDcs, 'assets'), { recursive: true });
  fs.mkdirSync(path.join(fakeDcs, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(fakeDcs, 'SKILL.md'), '# dcs\n', 'utf8');
  fs.writeFileSync(path.join(fakeDcs, 'scripts', 'component-gate.mjs'), '// gate\n', 'utf8');
  fs.writeFileSync(
    path.join(fakeDcs, 'assets', 'official-catalog-hashes.json'),
    JSON.stringify({
      schemaVersion: 1,
      trustedCatalogs: [{ id: 'c42', canonicalSha256: noDcs.evidence.catalogSha256 }],
      trustedShotIndexes: [{ id: 's157', canonicalSha256: noDcs.evidence.shotIndexSha256 }],
    }),
    'utf8'
  );
  const synced = checkVideoFlywheelAssetSync({ skillDir: REPO_ROOT, homeDir: tmp });
  assert.equal(synced.status, 'ok', JSON.stringify(synced));
  assert.equal(synced.evidence.syncedWithDcs, true);

  // 3) 篡改白名单哈希 -> misconfigured + DCS_HASH_SYNC_MISMATCH
  fs.writeFileSync(
    path.join(fakeDcs, 'assets', 'official-catalog-hashes.json'),
    JSON.stringify({
      schemaVersion: 1,
      trustedCatalogs: [{ id: 'c42', canonicalSha256: '0'.repeat(64) }],
      trustedShotIndexes: [{ id: 's157', canonicalSha256: noDcs.evidence.shotIndexSha256 }],
    }),
    'utf8'
  );
  const mismatched = checkVideoFlywheelAssetSync({ skillDir: REPO_ROOT, homeDir: tmp });
  assert.equal(mismatched.status, 'misconfigured');
  assert.equal(mismatched.evidence.code, 'DCS_HASH_SYNC_MISMATCH');

  // 4) 旧版 DCS 缺少白名单文件但有 component-gate.mjs -> misconfigured + DCS_OUTDATED_MISSING_HASH_WHITELIST
  fs.rmSync(path.join(fakeDcs, 'assets', 'official-catalog-hashes.json'));
  const outdated = checkVideoFlywheelAssetSync({ skillDir: REPO_ROOT, homeDir: tmp });
  assert.equal(outdated.status, 'misconfigured');
  assert.equal(outdated.evidence.code, 'DCS_OUTDATED_MISSING_HASH_WHITELIST');
});

test('video-flywheel-sync: 隔离真实投影（非 dry-run）与 407 文件 sanitize-scan 零命中', (t) => {
  const buildPublicPath = path.join(REPO_ROOT, 'scripts', 'build-public.mjs');
  const isPrivateSource = fs.existsSync(path.join(REPO_ROOT, 'sync.manifest.json')) && fs.existsSync(buildPublicPath);

  if (!isPrivateSource) {
    // 在公开仓直接核验落盘 407 文件与 sanitize-scan
    const vcFiles = walkFiles(VC_DIR);
    assert.equal(vcFiles.length, 407, `公开仓 templates/video-components 应精确为 407 文件，实际 ${vcFiles.length}`);
    assert.ok(fs.existsSync(path.join(VC_DIR, '_inventory', 'summary.json')));
    assert.ok(fs.existsSync(path.join(VC_DIR, 'original', 'neo-editorial-flow', 'LICENSE')));
    const scan = spawnSync(process.execPath, [SANITIZE_SCRIPT, '--root', VC_DIR, '--json'], {
      encoding: 'utf8',
      windowsHide: true,
    });
    assert.equal(scan.status, 0, scan.stdout + scan.stderr);
    return;
  }

  // 在私有源仓：克隆一份隔离临时公开仓 + 隔离备份 baseline，执行真实非 dry-run 投影并复扫 400 文件
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-vf-proj-'));
  const baselinePath = path.join(REPO_ROOT, 'private', 'public-baseline.json');
  const baselineBackup = fs.existsSync(baselinePath) ? fs.readFileSync(baselinePath) : null;
  t.after(() => {
    if (baselineBackup !== null) {
      fs.writeFileSync(baselinePath, baselineBackup);
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const buildLocalPath = path.join(REPO_ROOT, 'build.local.json');
  const buildLocal = fs.existsSync(buildLocalPath) ? JSON.parse(fs.readFileSync(buildLocalPath, 'utf8')) : {};
  const publicRepoOrigin = buildLocal.PUBLIC_REPO_DIR || buildLocal.publicRepoDir || path.resolve(REPO_ROOT, '..', 'dsbot-hive');
  const isolatedPublicDir = path.join(tmp, 'dsbot-hive-isolated');

  const cloneRes = spawnSync('git', ['clone', '--local', publicRepoOrigin, isolatedPublicDir], {
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(cloneRes.status, 0, `git clone 失败：${cloneRes.stderr}`);

  // 真实非 dry-run 投影至隔离目录
  const projRes = spawnSync(
    process.execPath,
    [buildPublicPath, '--out', isolatedPublicDir],
    {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 180_000,
    }
  );
  assert.equal(projRes.status, 0, `build-public 真实投影失败：\n${projRes.stdout}\n${projRes.stderr}`);

  const projectedVcDir = path.join(isolatedPublicDir, 'templates', 'video-components');
  const projectedVcFiles = walkFiles(projectedVcDir);
  assert.equal(projectedVcFiles.length, 407, `真实投影后 templates/video-components 应为 407 文件，实际 ${projectedVcFiles.length}`);
  assert.ok(fs.existsSync(path.join(projectedVcDir, '_inventory', 'summary.json')), '必须保留 _inventory/summary.json');
  assert.ok(fs.existsSync(path.join(projectedVcDir, 'original', 'neo-editorial-flow', 'LICENSE')), '必须保留自编 MIT 组件 LICENSE');
  for (const privName of [
    'director-cut-studio-original.json',
    'video-shotcraft.json',
    'muzhi-video-studio.json',
    'orencut.json',
    'fredtalk.json',
    'hypit.json',
    'uvr6.json',
  ]) {
    assert.equal(fs.existsSync(path.join(projectedVcDir, '_inventory', privName)), false, `私有明细 ${privName} 不得外泄`);
  }

  // 确认私有受控验收/发布文档（private/**）绝不进入公开产物
  assert.equal(fs.existsSync(path.join(isolatedPublicDir, 'private')), false, 'private/ 目录严禁泄露至公开产物');
  assert.equal(fs.existsSync(path.join(isolatedPublicDir, 'docs', 'plans')), false, 'docs/plans/ 严禁泄露至公开产物');

  // 对落盘 400 文件独立再跑一次 sanitize-scan
  const scanRes = spawnSync(process.execPath, [SANITIZE_SCRIPT, '--root', projectedVcDir, '--json'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(scanRes.status, 0, `400 文件 sanitize-scan 失败：\n${scanRes.stdout}\n${scanRes.stderr}`);
  const parsedScan = JSON.parse(scanRes.stdout);
  assert.equal(parsedScan.hitCount, 0, `400 文件脱敏扫描必须 0 命中，实际：${JSON.stringify(parsedScan)}`);
});

test('video-flywheel-sync: 进程级反例 — 缺 sha / 改 sha / 少组件时 release-bundle 与 build-public 真实进程必退非 0', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-vf-proc-neg-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const origCatText = fs.readFileSync(path.join(VC_DIR, 'catalog.json'), 'utf8');
  const origCat = JSON.parse(origCatText);
  const mutations = [
    {
      name: 'desk-camera-math',
      expectText: '三维相机文件校验失败',
      mutateFiles(root) {
        const file = path.join(root, 'templates/video-components/adapted/video-shotcraft-3d/src/stage3d-math.ts');
        const original = fs.readFileSync(file);
        fs.appendFileSync(file, '\n// 仅改变辅助文件\n');
        return () => fs.writeFileSync(file, original);
      },
    },
    {
      name: 'missing-sha',
      expectText: 'missing valid 64-hex sha256',
      mutate: (c) => {
        delete c.components.find((x) => x.id === 'original-p1-card-wall-backdrop').sha256;
      },
    },
    {
      name: 'tampered-sha',
      expectText: 'sha256 mismatch',
      mutate: (c) => {
        c.components.find((x) => x.id === 'original-p1-node-converge-flow').sha256 = '0'.repeat(64);
      },
    },
    {
      name: 'missing-component',
      expectText: '55',
      mutate: (c) => {
        c.components.pop();
      },
    },
    {
      name: 'tampered-flow-math-helper-only',
      expectText: 'shared helper sha256 mismatch',
      mutateFiles: (rootDir) => {
        const helperPath = path.join(
          rootDir,
          'templates',
          'video-components',
          'original',
          'neo-editorial-flow',
          'src',
          'flow-math.ts',
        );
        const orig = fs.readFileSync(helperPath, 'utf8');
        fs.writeFileSync(helperPath, `${orig}\n// tampered-helper-probe\n`, 'utf8');
        return () => fs.writeFileSync(helperPath, orig, 'utf8');
      },
    },
  ];

  // 1) 真实 release-bundle.mjs --check 进程反例（公私双仓均执行）
  const rbCopy = path.join(tmp, 'rb-repo');
  fs.cpSync(REPO_ROOT, rbCopy, {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(REPO_ROOT, src).split(path.sep).join('/');
      if (!rel) return true;
      if (
        rel === '.git' ||
        rel.startsWith('.git/') ||
        rel === 'private' ||
        rel.startsWith('private/') ||
        rel === 'docs/plans' ||
        rel.startsWith('docs/plans/') ||
        rel === 'dist' ||
        rel.startsWith('dist/') ||
        rel === 'node_modules' ||
        rel.startsWith('node_modules/') ||
        rel === 'templates/video-components/vendor/video-shotcraft/demos' ||
        rel.startsWith('templates/video-components/vendor/video-shotcraft/demos/')
      ) {
        return false;
      }
      return true;
    },
  });
  const rbCatPath = path.join(rbCopy, 'templates', 'video-components', 'catalog.json');
  const rbScript = path.join(rbCopy, 'scripts', 'release-bundle.mjs');
  for (const m of mutations) {
    const mutated = structuredClone(origCat);
    if (m.mutate) m.mutate(mutated);
    fs.writeFileSync(rbCatPath, JSON.stringify(mutated, null, 2) + '\n', 'utf8');
    const restore = m.mutateFiles ? m.mutateFiles(rbCopy) : null;
    try {
      const res = spawnSync(process.execPath, [rbScript, '--check'], {
        cwd: rbCopy,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 60_000,
      });
      assert.notEqual(res.status, 0, `release-bundle --check 必须在 ${m.name} 时退非 0`);
      const combined = `${res.stdout}\n${res.stderr}`;
      assert.ok(combined.includes(m.expectText), `release-bundle (${m.name}) 输出应包含 "${m.expectText}"，实际：${combined.slice(0, 600)}`);
    } finally {
      if (restore) restore();
    }
  }

  // 2) 真实 build-public.mjs --dry-run 进程反例（仅私有源仓执行）
  const buildPublicPath = path.join(REPO_ROOT, 'scripts', 'build-public.mjs');
  const isPrivateSource = fs.existsSync(path.join(REPO_ROOT, 'sync.manifest.json')) && fs.existsSync(buildPublicPath);
  if (!isPrivateSource) return;

  const bpSrc = path.join(tmp, 'bp-src');
  fs.cpSync(REPO_ROOT, bpSrc, {
    recursive: true,
    filter: (src) => {
      const rel = path.relative(REPO_ROOT, src).split(path.sep).join('/');
      if (!rel) return true;
      if (
        rel === '.git' ||
        rel.startsWith('.git/') ||
        rel === 'docs/plans' ||
        rel.startsWith('docs/plans/') ||
        rel === 'dist' ||
        rel.startsWith('dist/') ||
        rel === 'node_modules' ||
        rel.startsWith('node_modules/') ||
        rel === 'templates/video-components/vendor/video-shotcraft/demos' ||
        rel.startsWith('templates/video-components/vendor/video-shotcraft/demos/')
      ) {
        return false;
      }
      return true;
    },
  });
  const buildLocalPath = path.join(REPO_ROOT, 'build.local.json');
  const buildLocal = fs.existsSync(buildLocalPath) ? JSON.parse(fs.readFileSync(buildLocalPath, 'utf8')) : {};
  const publicRepoOrigin = buildLocal.PUBLIC_REPO_DIR || buildLocal.publicRepoDir || path.resolve(REPO_ROOT, '..', 'dsbot-hive');
  const bpPub = path.join(tmp, 'bp-pub');
  const cloneRes = spawnSync('git', ['clone', '--local', publicRepoOrigin, bpPub], {
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(cloneRes.status, 0, `git clone 失败：${cloneRes.stderr}`);

  const bpCatPath = path.join(bpSrc, 'templates', 'video-components', 'catalog.json');
  for (const m of mutations) {
    const mutated = structuredClone(origCat);
    if (m.mutate) m.mutate(mutated);
    fs.writeFileSync(bpCatPath, JSON.stringify(mutated, null, 2) + '\n', 'utf8');
    const restore = m.mutateFiles ? m.mutateFiles(bpSrc) : null;
    try {
      const res = spawnSync(process.execPath, [buildPublicPath, '--out', bpPub, '--dry-run'], {
        cwd: bpSrc,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 180_000,
      });
      assert.equal(res.status, 4, `build-public --dry-run 必须在 ${m.name} 时以退出码 4 拦截，实际 ${res.status}：\n${res.stderr}`);
      assert.ok(
        res.stderr.includes('断言 6g 失败') && res.stderr.includes(m.expectText),
        `build-public (${m.name}) stderr 应命中 6g 与 "${m.expectText}"，实际：${res.stderr.slice(0, 600)}`,
      );
    } finally {
      if (restore) restore();
    }
  }
});

test('16 卡随包镜像和原语各自校验，单独漂移时均拦截', async t => {
  const { verifyMechanismBundle } = await import('../build-shot-index.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mechanism-check-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(path.join(VC_DIR,'original'), path.join(dir,'original'), {recursive:true});
  assert.equal(verifyMechanismBundle(dir),true);
  for(const rel of ['director-cut-studio-mechanisms.mirror.json','primitives/stage.mjs','primitives/bento-map-hub-navigator.mjs']){
    const file=path.join(dir,'original',rel), original=fs.readFileSync(file);
    fs.appendFileSync(file,' ');
    assert.throws(()=>verifyMechanismBundle(dir),/校验失败/);
    fs.writeFileSync(file,original);
  }
});
