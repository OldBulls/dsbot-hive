/**
 * Phase 1 视频组件只读推荐与深看飞轮同步回归测试（scripts/test/video-flywheel-sync.test.mjs）
 *
 * - 验证 42 组件 catalog.json (v0.5.0) + 157 镜头卡 shot-cards-index.json + overrides + sequence-recipes 完整性；
 * - 验证 build-shot-index.mjs --verify 双向 3D (35/122)、时长 (148/4/5) 与 14 overrides 全部通过；
 * - 验证 versions.manifest.json (2.3.0) / package.json (2.3.0) / references/28 (<=150 行、零 Phase 2 承诺)；
 * - 验证 upgrade-audit.mjs checkVideoFlywheelAssetSync() 哈希匹配通过与篡改失配报警；
 * - 在私有源仓中执行隔离临时副本的真实非 dry-run build-public.mjs 投影，并对落盘 304 文件执行 sanitize-scan.mjs 断言 0 命中。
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
  extractOwnRecipeBody,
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

test('video-flywheel-sync: 42 v0.5.0 + 157 索引 + 14 overrides + sequence-recipes + versions 2.3.0 + 分册 28 合规', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'versions.manifest.json'), 'utf8'));
  assert.equal(pkg.version, '2.3.0');
  assert.equal(manifest.skillVersion, '2.3.0');
  assert.equal(manifest.templateVersions?.videoComponents, '2.3.0');

  const cat = JSON.parse(fs.readFileSync(path.join(VC_DIR, 'catalog.json'), 'utf8'));
  assert.equal(cat.version, '0.5.0');
  assert.equal(cat.components.length, 42);

  // 42×10 键 recommendProfile + 唯一 transition + 3D/three 不变量 + Apache 署名自动门禁
  const catRes = verifyCatalog42({ vcDir: VC_DIR });
  assert.equal(catRes.ok, true, JSON.stringify(catRes.errors));
  assert.equal(catRes.componentCount, 42);
  assert.deepEqual(catRes.transitionIds, ['clean-chapter-divider']);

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

  // sequence-recipes.json 引用的 ID 均存在于 42+157 中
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
  assert.ok(countActualLines(skillMd) <= 85, `SKILL.md 超出 85 行上限`);
  assert.ok(skillMd.includes('references/28-video-flywheel-and-ab-roll-guide.md'));
  for (const readme of ['README.md', 'README.en.md', 'README.ja.md', 'README.ko.md']) {
    const content = fs.readFileSync(path.join(REPO_ROOT, readme), 'utf8');
    assert.ok(content.includes('references/28-video-flywheel-and-ab-roll-guide.md'), `${readme} 缺少分册 28 链接`);
  }
});

test('video-flywheel-sync: verifyCatalog42 拦截 recommendProfile 退化、非法 transition 与 3D 约束破坏', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hive-vf-cat42-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const srcCat = JSON.parse(fs.readFileSync(path.join(VC_DIR, 'catalog.json'), 'utf8'));

  // 1) 删除某条 recommendProfile 必填键 -> 失败
  const missingKey = structuredClone(srcCat);
  delete missingKey.components[0].recommendProfile.readabilityAndAudioContract;
  const p1 = path.join(tmp, 'cat-missing-key.json');
  fs.writeFileSync(p1, JSON.stringify(missingKey), 'utf8');
  const r1 = verifyCatalog42({ catalogPath: p1 });
  assert.equal(r1.ok, false);
  assert.ok(r1.errors.some((e) => e.includes('readabilityAndAudioContract')));

  // 2) 非 clean-chapter-divider 标为 transition -> 失败
  const badRole = structuredClone(srcCat);
  const nonDivider = badRole.components.find((c) => c.id !== 'clean-chapter-divider');
  nonDivider.recommendProfile.componentRole = 'transition';
  const p2 = path.join(tmp, 'cat-bad-role.json');
  fs.writeFileSync(p2, JSON.stringify(badRole), 'utf8');
  const r2 = verifyCatalog42({ catalogPath: p2 });
  assert.equal(r2.ok, false);
  assert.ok(r2.errors.some((e) => e.includes('componentRole must be "segment-scene"')));

  // 3) requires3dPerspective=true 却混入 hyperframes -> 失败
  const bad3d = structuredClone(srcCat);
  const c3d = bad3d.components.find((c) => c.recommendProfile.engineRequirements.requires3dPerspective);
  c3d.recommendProfile.engineRequirements.engines = ['remotion', 'hyperframes'];
  const p3 = path.join(tmp, 'cat-bad-3d.json');
  fs.writeFileSync(p3, JSON.stringify(bad3d), 'utf8');
  const r3 = verifyCatalog42({ catalogPath: p3 });
  assert.equal(r3.ok, false);
  assert.ok(r3.errors.some((e) => e.includes('requires3dPerspective=true demands engines')));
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

test('video-flywheel-sync: 隔离真实投影（非 dry-run）与 304 文件 sanitize-scan 零命中', (t) => {
  const buildPublicPath = path.join(REPO_ROOT, 'scripts', 'build-public.mjs');
  const isPrivateSource = fs.existsSync(path.join(REPO_ROOT, 'sync.manifest.json')) && fs.existsSync(buildPublicPath);

  if (!isPrivateSource) {
    // 在公开仓直接核验落盘 304 文件与 sanitize-scan
    const vcFiles = walkFiles(VC_DIR);
    assert.equal(vcFiles.length, 304, `公开仓 templates/video-components 应精确为 304 文件，实际 ${vcFiles.length}`);
    assert.ok(fs.existsSync(path.join(VC_DIR, '_inventory', 'summary.json')));
    const scan = spawnSync(process.execPath, [SANITIZE_SCRIPT, '--root', VC_DIR, '--json'], {
      encoding: 'utf8',
      windowsHide: true,
    });
    assert.equal(scan.status, 0, scan.stdout + scan.stderr);
    return;
  }

  // 在私有源仓：克隆一份隔离临时公开仓 + 隔离备份 baseline，执行真实非 dry-run 投影并复扫 304 文件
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
  assert.equal(projectedVcFiles.length, 304, `真实投影后 templates/video-components 应为 304 文件，实际 ${projectedVcFiles.length}`);
  assert.ok(fs.existsSync(path.join(projectedVcDir, '_inventory', 'summary.json')), '必须保留 _inventory/summary.json');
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

  // 对落盘 304 文件独立再跑一次 sanitize-scan
  const scanRes = spawnSync(process.execPath, [SANITIZE_SCRIPT, '--root', projectedVcDir, '--json'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(scanRes.status, 0, `304 文件 sanitize-scan 失败：\n${scanRes.stdout}\n${scanRes.stderr}`);
  const parsedScan = JSON.parse(scanRes.stdout);
  assert.equal(parsedScan.hitCount, 0, `304 文件脱敏扫描必须 0 命中，实际：${JSON.stringify(parsedScan)}`);
});
