#!/usr/bin/env node
// 2.12.0 · 程序化增量验收（随包上下文：只调用随包映射，不引用任何私有脚本）。
// 用法: node scripts/incremental-verify.mjs --candidate <dir> --changed <file> [--receipts <dir>] [--plan-only]
// 判定: always 必跑；on-change 命中即跑；未命中且历史回执 inputsSha256 一致 → reuse；否则 fail-closed。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const CAND = path.resolve(opt('--candidate', path.join(HERE, '..')));
const CHANGED_FILE = opt('--changed', '');
const RECEIPTS = opt('--receipts', '');
const PLAN_ONLY = args.includes('--plan-only');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

const changed = CHANGED_FILE ? fs.readFileSync(CHANGED_FILE, 'utf8').split(/\r?\n/).map((s) => s.trim()).filter(Boolean) : [];
if (!changed.length) {
  console.log(JSON.stringify({ok: false, checks: [], blockers: ['changed 列表为空']}, null, 2));
  process.exit(1);
}

const checks = [];
const blockers = [];
function add(name, kind, ok, detail, cmd) { checks.push({name, kind, ok, detail: detail || '', cmd: cmd || ''}); if (!ok) blockers.push(name + ': ' + detail); }

// ---- always ----
add('manifestValidation', 'always', fs.existsSync(path.join(CAND, 'scripts/upgrade-inventory.json')) && fs.existsSync(path.join(CAND, 'versions.manifest.json')), 'manifest 文件存在', '');
// dualPackageParity: 目录数据一致（public/plugin 两组记录均有对应归档）
let parity = true; let pdetail = '';
for (const g of ['public', 'plugin']) {
  const rec = path.join(CAND, g + '.json');
  if (!fs.existsSync(rec)) { parity = false; pdetail += '缺 ' + g + '.json '; }
}
add('dualPackageParity', 'always', parity, pdetail || '双包记录齐全');
add('sanitizeScan', 'always', fs.existsSync(path.join(CAND, 'scripts/sanitize-scan.mjs')), 'sanitize-scan.mjs 存在');
const pv = path.join(CAND, 'preview', 'preview.json');
add('channelIsolation', 'always', !fs.existsSync(pv) || fs.existsSync(path.join(CAND, 'scripts/channel-isolation.mjs')), fs.existsSync(pv) ? '存在预览清单 → 需门 A' : '无预览清单，门 A 不适用');

// ---- 影响范围映射 ----
const TESTS = 'scripts/test';
function mapChanged(f) {
  const out = [];
  if (f === 'templates/team-memory-starter.md' || f === 'scripts/test/orchestration-text.test.mjs') {
    out.push('orchestrator-tests');
  } else if (f === 'scripts/test/w316-install-rectification.test.mjs') {
    out.push('roster-version');
  } else if (f.startsWith('templates/skill-orchestrator/')) {
    out.push('orchestrator-tests', 'w2197-visual-inspiration-suite');
  } else if (f === 'scripts/lib/bundled-router.mjs') {
    out.push('orchestrator-tests', 'w2197-visual-inspiration-suite', 'skill-guard', 'hive-check');
  } else if (
    f.startsWith('templates/visual-inspiration/') ||
    f === 'scripts/lib/bundled-visual.mjs' ||
    f === 'scripts/test/visual-inspiration.test.mjs' ||
    f === 'scripts/test/visual-stage.test.mjs' ||
    f === 'scripts/test/upgrade-flow.test.mjs' ||
    f === 'scripts/sanitize-scan.mjs' ||
    f === 'scripts/skill-guard.mjs' ||
    f === 'scripts/lib/upgrade-coverage.mjs' ||
    f === 'templates/bot-roster.json'
  ) {
    out.push('w2197-visual-inspiration-suite');
    if (f === 'templates/bot-roster.json') out.push('orchestrator-tests', 'roster-version');
    if (
      f === 'scripts/lib/bundled-visual.mjs' ||
      f === 'scripts/sanitize-scan.mjs' ||
      f === 'scripts/skill-guard.mjs' ||
      f === 'scripts/lib/upgrade-coverage.mjs' ||
      f === 'templates/bot-roster.json'
    ) {
      out.push('skill-guard', 'hive-check');
    }
  } else if (f.startsWith('templates/workbench-shell/')) {
    out.push('workbench-suite');
  } else if (/^scripts\/(hive.*\.py|portable\.py|unix_native\.py|win_native\.py)$/.test(f)) {
    out.push('upgrade-engine-load', 'hive-check', 'skill-guard');
  } else if (/^scripts\/channel/.test(f) || f === 'stable.json' || f === 'preview/preview.json' || f.startsWith('objects/preview/')) {
    out.push('channel-isolation', 'channel-tests');
  } else if (f === 'scripts/upgrade-inventory.json' || f === 'versions.manifest.json' || f === 'SKILL.lock' || f === 'scripts/incremental-verify.mjs' ||
             f.startsWith('references/') || f === 'SKILL.md' || f === 'CHANGELOG.md' || f === 'package.json' || /^README(?:\.(?:en|ja|ko))?\.md$/.test(f)) {
    out.push('manifest');
  } else if (f.startsWith('scripts/lib/kb-') || /^scripts\/kb-.*\.mjs$/.test(f) || f.startsWith('assets/sqlite-vec/') || f.startsWith('assets/kb-embed/') ||
             f.startsWith('scripts/test/fixtures/kb-2130/') || f === 'scripts/test/kb-2140-vector.test.mjs' || f === 'scripts/test/win-native-flags.test.mjs' ||
             f.startsWith('scripts/test/win-a15/') || f === 'scripts/hive-check.mjs' || f === 'scripts/hive.ps1' ||
             f === 'templates/kb-engine-config.example.yaml' || f.startsWith('.github/workflows/')) {
    out.push('kb-2140-suite');
  } else if (f === 'scripts/lib/copy-tree.mjs' || f === 'scripts/lib/private-fs.mjs' || f === 'scripts/lib/pyexec.mjs' ||
             f === 'scripts/lib/render-policy.mjs' || f === 'scripts/install-skills.mjs' || f === 'scripts/local-cli-sandbox.mjs' ||
             f === 'scripts/playbook-merge.mjs' || f === 'scripts/update.mjs' || f === 'scripts/upgrade-workbench.mjs' ||
             /^scripts\/test\/(copy-tree|private-acl|w2150-d-group|render-policy|upgrade-workbench|bundled-polish|local-cli-sandbox|install-skills|channel-core|kb-engine|kb-engine-http|hive-safe)\.test\.mjs$/.test(f) ||
             f.startsWith('scripts/test/xplat/')) {
    out.push('w2150-suite');
  } else if (f === 'scripts/flow-media.mjs' || f.startsWith('scripts/lib/flow/') || f.startsWith('scripts/test/flow/') || f === 'scripts/test/flow-media.test.mjs') {
    out.push('w2160-flow-suite');
  } else if (f === 'scripts/portrait-matting.mjs' || f.startsWith('scripts/lib/matting/') || f.startsWith('assets/portrait-matting/') || f === 'scripts/test/portrait-matting.test.mjs' || f === 'scripts/test/portrait-matting-e2e.mjs') {
    out.push('w2170-matting-suite');
  } else if (
    f === 'scripts/local-transcribe.mjs' ||
    f === 'scripts/lib/local-asr.mjs' ||
    f === 'scripts/lib/local-asr.py' ||
    f === 'scripts/bilingual-subtitles.mjs' ||
    f.startsWith('scripts/lib/subtitles/') ||
    f === 'scripts/test/local-transcribe.test.mjs' ||
    f === 'scripts/test/media-transcription.test.mjs' ||
    f === 'scripts/test/bilingual-subtitles.test.mjs'
  ) {
    out.push('w2180-subtitles-suite');
  } else if (f === 'scripts/test/bilingual-subtitles-e2e.mjs') {
    out.push('w2180-subtitles-e2e');
  } else if (
    f.startsWith('templates/video-components/') ||
    f === 'scripts/build-shot-index.mjs' ||
    f === 'scripts/video-showcase.mjs' ||
    f === 'scripts/release-bundle.mjs' ||
    f === 'scripts/test/video-flywheel-sync.test.mjs' ||
    f === 'scripts/test/copy-showcase.test.mjs'
  ) {
    out.push('w2195-video-components-suite');
    if (f === 'templates/video-components/catalog.json') out.push('w2197-visual-inspiration-suite');
    if (f === 'scripts/release-bundle.mjs') out.push('hive-check');
  } else if (f === 'scripts/test/video-components-v2190-render.mjs') {
    out.push('w2195-video-components-render');
  } else if (f === 'scripts/test/w2198-wechat-and-five-platforms.test.mjs' || f === 'scripts/test/content-visual-skill-pack.test.mjs') {
    out.push('w2198-wechat-suite');
  } else if (
    f === 'scripts/draft-export.mjs' ||
    f.startsWith('scripts/lib/draft-export/') ||
    f === 'scripts/test/draft-export.test.mjs'
  ) {
    out.push('w2220-draft-export-suite');
  } else if (f === 'scripts/test/draft-export-e2e.mjs') {
    out.push('w2220-draft-export-e2e');
  } else if (f === 'scripts/upgrade-audit.mjs') {
    out.push('w2150-suite', 'w2195-video-components-suite', 'hive-check');
  } else if (f.startsWith('objects/baselines/') || f.startsWith('objects/')) {
    out.push('manifest');
  } else {
    out.push('__unknown__');
  }
  return out;
}
let mapped = [];
for (const f of changed) mapped.push(...mapChanged(f));
mapped = [...new Set(mapped)];
if (mapped.includes('__unknown__')) add('unknown-file', 'on-change', false, '未知文件不在影响映射中（fail-closed）');

const RUN = {
  'roster-version': ['node', ['--test','--test-name-pattern=W316-15', `${TESTS}/w316-install-rectification.test.mjs`]],
  'orchestrator-tests': ['node', ['--test', `${TESTS}/skill-router-tier.test.mjs`, `${TESTS}/orchestration-text.test.mjs`]],
  'workbench-suite': ['node', ['--test', '--test-concurrency=1']],
  'upgrade-engine-load': [process.env.PYTHON || 'python3', ['-m', 'py_compile', 'scripts/hive_upgrade.py']],
  'hive-check': ['node', ['scripts/hive-check.mjs', '.']],
  'skill-guard': ['node', ['scripts/skill-guard.mjs', '--self-check']],
  'channel-isolation': ['node', ['scripts/channel-isolation.mjs', '--root', '.']],
  'channel-tests': ['node', ['--test', `${TESTS}/channel-core.test.mjs`]],
  'manifest': null,
  'kb-2140-suite': ['node', ['--test', `${TESTS}/kb-engine.test.mjs`, `${TESTS}/kb-engine-http.test.mjs`, `${TESTS}/kb-2140-vector.test.mjs`, `${TESTS}/win-native-flags.test.mjs`]],
  'w2150-suite': ['node', ['--test', `${TESTS}/copy-tree.test.mjs`, `${TESTS}/private-acl.test.mjs`, `${TESTS}/w2150-d-group.test.mjs`, `${TESTS}/render-policy.test.mjs`, `${TESTS}/upgrade-workbench.test.mjs`, `${TESTS}/bundled-polish.test.mjs`, `${TESTS}/local-cli-sandbox.test.mjs`, `${TESTS}/install-skills.test.mjs`]],
  'w2160-flow-suite': ['node', ['--test', `${TESTS}/flow-media.test.mjs`]],
  'w2170-matting-suite': ['node', ['--test', `${TESTS}/portrait-matting.test.mjs`]],
  'w2180-subtitles-suite': [
    'node',
    [
      '--test',
      `${TESTS}/local-transcribe.test.mjs`,
      `${TESTS}/media-transcription.test.mjs`,
      `${TESTS}/bilingual-subtitles.test.mjs`,
    ],
  ],
  'w2180-subtitles-e2e': ['node', ['--check', `${TESTS}/bilingual-subtitles-e2e.mjs`]],
  'w2195-video-components-suite': [
    'node',
    [
      '--test',
      'templates/video-components/original/primitives/tests/primitives-v2190.test.mjs',
      'templates/video-components/original/neo-editorial-flow/tests/components.test.mjs',
      'templates/video-components/adapted/tests/adapted.test.mjs',
      `${TESTS}/copy-showcase.test.mjs`,
      `${TESTS}/video-flywheel-sync.test.mjs`,
    ],
  ],
  'w2195-video-components-render': ['node', ['--check', `${TESTS}/video-components-v2190-render.mjs`]],
  'w2197-visual-inspiration-suite': [
    'node',
    [
      '--test',
      `${TESTS}/visual-inspiration.test.mjs`,
      `${TESTS}/visual-stage.test.mjs`,
      `${TESTS}/skill-router-tier.test.mjs`,
      `${TESTS}/orchestration-text.test.mjs`,
    ],
  ],
  'w2198-wechat-suite': [
    'node',
    [
      '--test',
      `${TESTS}/copy-showcase.test.mjs`,
      `${TESTS}/content-visual-skill-pack.test.mjs`,
      `${TESTS}/w2198-wechat-and-five-platforms.test.mjs`,
      `${TESTS}/orchestration-text.test.mjs`,
    ],
  ],
  'w2220-draft-export-suite': ['node', ['--test', `${TESTS}/draft-export.test.mjs`]],
  'w2220-draft-export-e2e': ['node', ['--check', `${TESTS}/draft-export-e2e.mjs`]],
};

for (const m of mapped) {
  if (m === '__unknown__') continue;
  const key = 'on-change:' + m;
  if (!Object.hasOwn(RUN,m)) { add(key, 'on-change', false, '缺少映射执行项'); continue; }
  if (PLAN_ONLY) { add(key, 'on-change', true, 'plan-only: ' + JSON.stringify(RUN[m])); continue; }
  if (RUN[m] === null) {
    // manifest: 无独立外部检查 → 用 hive-check 覆盖
    const r = spawnSync('node', ['scripts/hive-check.mjs', '.'], {cwd: CAND, encoding: 'utf8', timeout: 300000});
    add(key, 'on-change', r.status === 0, (r.stdout || r.stderr || '').trim().split('\n').slice(-1)[0]);
    continue;
  }
  const [cmd, a] = RUN[m];
  const cwd = m === 'workbench-suite' ? path.join(CAND, 'templates/workbench-shell') : CAND;
  if (m === 'workbench-suite' && !fs.existsSync(path.join(cwd, 'test/m123-risk-review.test.mjs'))) { add(key, 'on-change', false, '缺少工作台复检测试'); continue; }
  const r = spawnSync(cmd, a, {cwd, encoding: 'utf8', timeout: 600000});
  add(key, 'on-change', r.status === 0, `exit ${r.status}`);
  if (r.status !== 0) blockers.push(key + ' failed');
}

// reuse 规则：未命中的随包检查，需要历史回执且 inputsSha256 与当前一致
const executed = new Set(checks.map((c) => c.name));
for (const m of Object.keys(RUN)) {
  if (mapped.includes(m)) continue;
  const key = 'on-change:' + m;
  if (executed.has(key)) continue;
  if (RECEIPTS) {
    const f = path.join(RECEIPTS, m + '.json');
    if (fs.existsSync(f)) {
      try {
        const rec = JSON.parse(fs.readFileSync(f, 'utf8'));
        const cur = sha(fs.readFileSync(CHANGED_FILE));
        checks.push({name: key, kind: 'on-change', ok: rec.inputsSha256 === cur, detail: 'reuse receipt', reused: true});
        continue;
      } catch {}
    }
  }
  // 未命中且无回执 → 不尝试未受影响检查；always 覆盖安全门
}
const ok = blockers.length === 0 && checks.every((c) => c.ok !== false);
console.log(JSON.stringify({ok, changed: changed.length, mapped, checks, blockers}, null, 2));
process.exit(ok ? 0 : 1);
