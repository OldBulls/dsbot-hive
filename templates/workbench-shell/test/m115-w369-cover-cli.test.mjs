import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadCoverSpecs, REPO_ROOT } from '../src/lib/rules-loader.mjs';
import {
  buildChromeCandidates,
  buildChromeMissingGuide,
  detectChromeBinary,
  isIcuDataFile,
  renderHtmlToPngWithChrome,
  requireChromeBinary,
} from '../src/adapters/media/headless-chrome.mjs';
import {
  resolveSafeCoverImagePath,
  resolveSafeCoverOutputPath,
  validateSafeFilename,
} from '../src/lib/cover-paths.mjs';
import {
  appendCoverUsageRecord,
  computeCoverTierStats,
  loadCoverUsage,
} from '../src/lib/cover-usage-store.mjs';
import {
  getCoverStats,
  listCoverSpecs,
  loadCoverRegistry,
  recordCoverUsage,
  renderCover,
  resolveCoverSpec,
  resolveStyleTemplateMatch,
  selectCoverTemplate,
  STARTER_REGISTRY_PATH,
  todayDateStr,
  validateDateStr,
} from '../src/lib/cover-engine.mjs';

const WB_CLI = path.join(REPO_ROOT, 'bin', 'wb.mjs');
const SPECS = loadCoverSpecs({ repoRoot: REPO_ROOT });

// 常规测试不查找或调用任何浏览器。发行只接受明确的独立专项命令。
if (process.argv.length > 2 && (process.argv.length !== 3 || process.argv[2] !== '--real-render')) {
  throw new Error('发行专项请使用 --real-render');
}
const realShell = process.argv[2] === '--real-render' ? requireChromeBinary().path : null;
let verifiedShots = 0;

// 仅模拟进程边界，仍要求有真实的 PNG 数据块、尺寸、终止块和校验和。
function mockPng(w, h) {
  function chunk(type, bytes) {
    const packet = Buffer.alloc(12 + bytes.length);
    packet.writeUInt32BE(bytes.length);
    packet.write(type, 4);
    bytes.copy(packet, 8);
    packet.writeUInt32BE(crc32(packet.subarray(4, -4)), packet.length - 4);
    return packet;
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w);
  header.writeUInt32BE(h,4);
  header[8] = 8;
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a','hex'), chunk('IHDR', header),
    chunk('IDAT',deflateSync(Buffer.alloc((w+1)*h))), chunk('IEND',Buffer.alloc(0)),
  ]);
}

function mockRender(bin, args) {
  assert.equal(bin, '');
  const shot = args.find(a => a.startsWith('--screenshot=')).slice('--screenshot='.length);
  const size = args.find(a => a.startsWith('--window-size=')).slice('--window-size='.length);
  fs.writeFileSync(shot,mockPng(...size.split(',').map(Number)));
}

function makeTempDir(prefix = 'wb-cover-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeSynthetic4StyleRegistry(tmpDir) {
  const stylesDir = path.join(tmpDir, 'templates');
  const writeTpl = (rel, w, h) => {
    const abs = path.join(stylesDir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(
      abs,
      `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" /><meta name="viewport" content="width=${w}, initial-scale=1" />` +
        `<style>*{box-sizing:border-box;margin:0;padding:0}html,body{width:${w}px;height:${h}px;overflow:hidden;background:#10141d;color:#fff;font-family:sans-serif}` +
        `.box{width:${w}px;height:${h}px;display:flex;flex-direction:column;justify-content:center;padding:48px}</style></head>` +
        `<body><div class="box"><h1>{{titleLine1}}</h1><p>{{subtitle}}</p></div></body></html>`,
      'utf8'
    );
    return path.join('templates', rel).split(path.sep).join('/');
  };

  const styles = [
    {
      id: 'style-01-tech',
      name: '科技终端风',
      mood: 'dark-tech',
      moodLabel: '深色科技',
      density: 'high',
      topicTags: ['ai-tool', 'automation', 'mcp'],
      audiences: ['c', 'b'],
      status: 'active',
    },
    {
      id: 'style-02-poster',
      name: '撞色大字风',
      mood: 'bold-editorial',
      moodLabel: '强撞色',
      density: 'medium-high',
      fatigueGuard: { maxRecent14d: 2, penalty: 8 },
      topicTags: ['opinion', 'pitfall', 'efficiency'],
      audiences: ['c', 'b'],
      status: 'active',
    },
    {
      id: 'style-03-blueprint',
      name: '工程蓝图风',
      mood: 'blueprint-craft',
      moodLabel: '工程蓝图',
      density: 'medium',
      topicTags: ['sop', 'tutorial', 'architecture'],
      audiences: ['c', 'b'],
      status: 'active',
    },
    {
      id: 'style-04-editorial',
      name: '暖纸双端风',
      mood: 'warm-editorial',
      moodLabel: '暖纸编辑',
      density: 'medium',
      topicTags: ['workbench', 'dual-device', 'demo', 'efficiency'],
      audiences: ['c', 'b'],
      status: 'active',
    },
  ].map((s) => ({
    ...s,
    platforms: {
      xhs: { width: 1242, height: 1660, template: writeTpl(`${s.id}/p-3x4.html`, 1242, 1660) },
      zhihu: { width: 1920, height: 1080, template: writeTpl(`${s.id}/p-16x9.html`, 1920, 1080) },
      wechat: { width: 900, height: 383, template: writeTpl(`${s.id}/p-235x1.html`, 900, 383) },
    },
  }));

  const regPath = path.join(tmpDir, 'registry.json');
  fs.writeFileSync(regPath, JSON.stringify({ version: '1.0.0', styles }, null, 2), 'utf8');
  return { regPath, registry: loadCoverRegistry(regPath) };
}

function runWbCli(args, envExtra = {}) {
  const emptyUserDir = envExtra.WB_USER_DIR || makeTempDir('wb-cover-empty-user-');
  const shouldCleanUser = !envExtra.WB_USER_DIR;
  try {
    return spawnSync(process.execPath, [WB_CLI, ...args], {
      encoding: 'utf8',
      env: {
        ...process.env,
        WB_USER_DIR: emptyUserDir,
        WB_COVER_REGISTRY: '',
        WB_COVER_USAGE: '',
        WB_COVER_OUTPUT_ROOT: '',
        ...envExtra,
      },
      timeout: 30000,
    });
  } finally {
    if (shouldCleanUser) fs.rmSync(emptyUserDir, { recursive: true, force: true });
  }
}

function spawnWbCliAsync(args, envExtra = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [WB_CLI, ...args], {
      env: {
        ...process.env,
        WB_COVER_REGISTRY: '',
        WB_COVER_USAGE: '',
        WB_COVER_OUTPUT_ROOT: '',
        ...envExtra,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', reject);
    child.on('close', (code) => resolve({ status: code, stdout, stderr }));
  });
}

test('W369-1: covers all 6 platforms and all 14 cover specs with exact pixel dimensions and aliases', () => {
  const all = listCoverSpecs(SPECS);
  assert.equal(all.length, 14, 'should expose exactly 14 specs across 6 platforms');

  const expected = [
    ['xiaohongshu', 'portrait', 1080, 1440, '3:4'],
    ['zhihu', 'landscape', 1080, 608, '16:9'],
    ['zhihu', 'card', 1080, 810, '4:3'],
    ['channels', 'portrait', 1080, 1260, '6:7'],
    ['channels', 'landscape', 1920, 1080, '16:9'],
    ['douyin', 'portrait', 1080, 1440, '3:4'],
    ['douyin', 'landscape', 1200, 900, '4:3'],
    ['douyin', 'legacy_9x16', 1080, 1920, '9:16'],
    ['douyin', 'legacy_16x9', 1920, 1080, '16:9'],
    ['bilibili', 'landscape', 1920, 1080, '16:9'],
    ['bilibili', 'portrait', 1080, 1920, '9:16'],
    ['wechat_mp', 'headline', 900, 383, '2.35:1'],
    ['wechat_mp', 'secondary', 900, 900, '1:1'],
    ['wechat_mp', 'workbench_portrait', 1080, 1440, '3:4'],
  ];

  for (const [plat, variant, w, h, aspect] of expected) {
    const resolved = resolveCoverSpec(plat, variant, SPECS);
    assert.equal(resolved.specKey, `${plat}:${variant}`);
    assert.equal(resolved.width, w);
    assert.equal(resolved.height, h);
    assert.equal(resolved.aspect, aspect);
  }

  // 验证中英文与旧短别名映射
  assert.equal(resolveCoverSpec('xhs', '', SPECS).specKey, 'xiaohongshu:portrait');
  assert.equal(resolveCoverSpec('小红书', '', SPECS).width, 1080);
  assert.equal(resolveCoverSpec('知乎', '4:3', SPECS).specKey, 'zhihu:card');
  assert.equal(resolveCoverSpec('zhihu_4x3', '', SPECS).height, 810);
  assert.equal(resolveCoverSpec('视频号', '', SPECS).specKey, 'channels:portrait');
  assert.equal(resolveCoverSpec('视频号', '横版', SPECS).specKey, 'channels:landscape');
  assert.equal(resolveCoverSpec('douyin', '', SPECS).aspect, '3:4');
  assert.equal(resolveCoverSpec('抖音', '4:3', SPECS).specKey, 'douyin:landscape');
  assert.equal(resolveCoverSpec('抖音', '16:9', SPECS).specKey, 'douyin:legacy_16x9');
  assert.equal(resolveCoverSpec('B站', '竖屏', SPECS).specKey, 'bilibili:portrait');
  assert.equal(resolveCoverSpec('wechat', '', SPECS).specKey, 'wechat_mp:headline');
  assert.equal(resolveCoverSpec('公众号', '周日次条', SPECS).specKey, 'wechat_mp:secondary');
  assert.equal(resolveCoverSpec('微信公众号', '工作台竖版', SPECS).specKey, 'wechat_mp:workbench_portrait');

  assert.throws(() => resolveCoverSpec('nonexistent_plat', '', SPECS), /不支持的平台/);
  assert.throws(() => resolveCoverSpec('zhihu', 'invalid_variant', SPECS), /不支持规格变体/);
});

test('W369-2: adaptation modes & needs_visual_review flags across existing native vs adapted specs and starter registry', () => {
  const tmpDir = makeTempDir();
  try {
    const { registry } = makeSynthetic4StyleRegistry(tmpDir);
    const s = registry.styles[0];

    const check = (plat, variant, expectedMode, expectedReview, expectedW, expectedH, opts = {}) => {
      const spec = resolveCoverSpec(plat, variant, SPECS);
      const m = resolveStyleTemplateMatch(s, spec, { baseDir: registry._baseDir, ...opts });
      assert.ok(m, `expected match for ${spec.specKey}`);
      assert.equal(m.adaptationMode, expectedMode, `${spec.specKey} mode`);
      assert.equal(m.needsVisualReview, expectedReview, `${spec.specKey} visual review flag`);
      assert.equal(m.targetWidth, expectedW, `${spec.specKey} width`);
      assert.equal(m.targetHeight, expectedH, `${spec.specKey} height`);
    };

    check('wechat_mp', 'headline', 'native', false, 900, 383);
    check('xiaohongshu', 'portrait', 'aspect-scaled', true, 1080, 1440);
    check('xiaohongshu', 'portrait', 'native-legacy', false, 1242, 1660, { legacySize: true });
    check('zhihu', 'landscape', 'aspect-scaled', true, 1080, 608);
    check('zhihu', 'card', 'generic-adaptive', true, 1080, 810);
    check('channels', 'portrait', 'generic-adaptive', true, 1080, 1260);
    check('channels', 'landscape', 'cross-platform-reuse', true, 1920, 1080);
    check('douyin', 'portrait', 'generic-adaptive', true, 1080, 1440);
    check('douyin', 'landscape', 'generic-adaptive', true, 1200, 900);
    check('douyin', 'legacy_16x9', 'cross-platform-reuse', true, 1920, 1080);
    check('bilibili', 'landscape', 'cross-platform-reuse', true, 1920, 1080);
    check('bilibili', 'portrait', 'generic-adaptive', true, 1080, 1920);
    check('wechat_mp', 'secondary', 'generic-adaptive', true, 900, 900);
    check('wechat_mp', 'workbench_portrait', 'cross-platform-reuse', true, 1080, 1440);

    // 通用启动模板应原生支持全部 12 项规格并全部标出 needs_visual_review=true
    const starterReg = loadCoverRegistry(STARTER_REGISTRY_PATH);
    assert.equal(starterReg.starter, true);
    for (const sp of listCoverSpecs(SPECS)) {
      const sel = selectCoverTemplate({
        registry: starterReg,
        usage: { version: 2, records: [] },
        specsConfig: SPECS,
        platform: sp.platformFamily,
        variant: sp.variant,
        date: '2026-12-16',
      });
      assert.equal(sel.use_template, true);
      assert.equal(sel.adaptation_mode, 'generic-adaptive');
      assert.equal(sel.needs_visual_review, true);
      assert.equal(sel.dimensions.width, sp.width);
      assert.equal(sel.dimensions.height, sp.height);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('W369-3: template selection rotation, mood avoidance, fatigue guard, degradation, and legacy alias history', () => {
  const tmpDir = makeTempDir();
  try {
    const { registry } = makeSynthetic4StyleRegistry(tmpDir);
    const sqliteUsage = path.join(tmpDir, 'cover-usage.sqlite');

    // 连续 4 篇轮换覆盖全部 4 套风格
    const seen = [];
    for (let i = 0; i < 4; i += 1) {
      const usage = loadCoverUsage(sqliteUsage);
      const day = `2026-12-1${i + 1}`;
      const sel = selectCoverTemplate({
        registry,
        usage,
        specsConfig: SPECS,
        platform: 'xiaohongshu',
        tags: ['效率'],
        date: day,
      });
      assert.equal(sel.degraded, false);
      assert.ok(!seen.includes(sel.template_id), `day ${day} repeated ${sel.template_id}`);
      seen.push(sel.template_id);

      const rec = recordCoverUsage({
        registry,
        usagePath: sqliteUsage,
        specsConfig: SPECS,
        platform: 'xhs',
        templateId: sel.template_id,
        date: day,
        workId: `wk_rot_${i + 1}`,
      });
      assert.equal(rec.recorded, true);
    }
    assert.equal(new Set(seen).size, 4);

    // 旗舰档记录（template_id=null）不应破坏 routine 轮换历史
    const flagRec = recordCoverUsage({
      registry,
      usagePath: sqliteUsage,
      specsConfig: SPECS,
      platform: 'xiaohongshu',
      tier: 'flagship',
      date: '2026-12-15',
      workId: 'wk_flag_1',
      title: '旗舰首发',
    });
    assert.equal(flagRec.recorded, true);
    assert.equal(flagRec.record.template_id, null);

    // 02 疲劳降权（同时验证旧短平台名 'wechat' 历史兼容 'wechat_mp'）
    const fatigueHistory = {
      version: 2,
      records: [
        { platform: 'wechat', template_id: 'style-02-poster', date: '2026-12-05' },
        { platform: 'wechat', template_id: 'style-02-poster', date: '2026-12-08' },
        { platform: 'wechat', template_id: 'style-01-tech', date: '2026-12-10' },
      ],
    };
    const selWechat = selectCoverTemplate({
      registry,
      usage: fatigueHistory,
      specsConfig: SPECS,
      platform: 'wechat_mp',
      tags: ['efficiency'],
      date: '2026-12-16',
    });
    assert.notEqual(selWechat.template_id, 'style-02-poster');
    assert.equal(selWechat.template_id, 'style-04-editorial');

    // 同 mood 受控降级
    const miniReg = structuredClone(registry);
    miniReg.styles = miniReg.styles.slice(0, 2);
    miniReg.styles[1].mood = miniReg.styles[0].mood;
    const degSel = selectCoverTemplate({
      registry: miniReg,
      usage: {
        version: 2,
        records: [{ platform: 'zhihu', template_id: miniReg.styles[0].id, mood: miniReg.styles[0].mood, date: '2026-12-15' }],
      },
      specsConfig: SPECS,
      platform: 'zhihu',
      date: '2026-12-16',
    });
    assert.equal(degSel.template_id, miniReg.styles[1].id);
    assert.equal(degSel.degraded, true);
    assert.match(degSel.degrade_reason, /相同氛围/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('W369-4: 90/10 default routine vs flagship routing, never auto-triggers paid gen, and stats are advisory-only', () => {
  const tmpDir = makeTempDir();
  try {
    const { registry } = makeSynthetic4StyleRegistry(tmpDir);
    const usagePath = path.join(tmpDir, 'usage.sqlite');

    // 默认 routine 走模板
    const routineSel = selectCoverTemplate({
      registry,
      usage: { version: 2, records: [] },
      specsConfig: SPECS,
      platform: 'zhihu',
      date: '2026-12-16',
    });
    assert.equal(routineSel.tier, 'routine');
    assert.equal(routineSel.use_template, true);
    assert.equal(routineSel.auto_triggered_generation, false);

    // --tier flagship 与 --key 均拦截模板且严禁自动调用付费生图
    for (const opts of [{ tier: 'flagship' }, { isKey: true }]) {
      const fSel = selectCoverTemplate({
        registry,
        usage: { version: 2, records: [] },
        specsConfig: SPECS,
        platform: 'wechat_mp',
        variant: 'headline',
        date: '2026-12-16',
        ...opts,
      });
      assert.equal(fSel.use_template, false);
      assert.equal(fSel.tier, 'flagship');
      assert.equal(fSel.mode, 'flagship-custom');
      assert.equal(fSel.auto_triggered_generation, false);
      assert.equal(fSel.budget_authorization_required, true);
      assert.equal(fSel.policy.advisory_only, true);
      assert.equal(fSel.policy.hard_quota_enforced, false);
      assert.equal(fSel.policy.allow_auto_paid_generation, false);
    }

    // renderCover 在 flagship 下不调用 execChrome 也不触发外部生图
    let chromeCalled = false;
    const fRender = renderCover({
      registry,
      specsConfig: SPECS,
      styleId: 'style-01-tech',
      platform: 'wechat_mp',
      tier: 'flagship',
      outTarget: path.join(tmpDir, 'should-not-exist.png'),
      execChrome: () => { chromeCalled = true; },
    });
    assert.equal(chromeCalled, false);
    assert.equal(fRender.rendered, false);
    assert.equal(fRender.auto_triggered_generation, false);
    assert.equal(fRender.budget_authorization_required, true);
    assert.equal(fs.existsSync(path.join(tmpDir, 'should-not-exist.png')), false);

    // 写入 9 routine + 1 flagship → 90.0% / 10.0%
    for (let i = 1; i <= 9; i += 1) {
      recordCoverUsage({
        registry,
        usagePath,
        specsConfig: SPECS,
        platform: 'xiaohongshu',
        templateId: registry.styles[(i - 1) % 4].id,
        tier: 'routine',
        date: `2026-12-${String(i).padStart(2, '0')}`,
        workId: `wk_r_${i}`,
      });
    }
    recordCoverUsage({
      registry,
      usagePath,
      specsConfig: SPECS,
      platform: 'wechat_mp',
      tier: 'flagship',
      date: '2026-12-10',
      workId: 'wk_f_1',
    });

    const stats90 = getCoverStats({ usagePath, specsConfig: SPECS });
    assert.equal(stats90.total, 10);
    assert.equal(stats90.routine_count, 9);
    assert.equal(stats90.flagship_count, 1);
    assert.equal(stats90.routine_pct, 90);
    assert.equal(stats90.flagship_pct, 10);
    assert.equal(stats90.deviation_from_target.routine_pct_delta, 0);
    assert.equal(stats90.target_ratio.advisory_only, true);
    assert.equal(stats90.target_ratio.hard_quota_enforced, false);

    // 超过 10% flagship 时依然允许继续记录与选模（非硬配额）
    const extraFlag = recordCoverUsage({
      registry,
      usagePath,
      specsConfig: SPECS,
      platform: 'douyin',
      tier: 'flagship',
      date: '2026-12-11',
      workId: 'wk_f_2',
    });
    assert.equal(extraFlag.recorded, true);
    const statsAfter = getCoverStats({ usagePath, specsConfig: SPECS });
    assert.equal(statsAfter.flagship_count, 2);
    assert.ok(statsAfter.flagship_pct > 10);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('W369-5: multi-process concurrent writes stay lossless and idempotent on both SQLite and JSON stores', async () => {
  const tmpDir = makeTempDir();
  const emptyUserDir = path.join(tmpDir, 'empty-user');
  fs.mkdirSync(emptyUserDir, { recursive: true });

  try {
    const { regPath } = makeSynthetic4StyleRegistry(tmpDir);
    const sqlitePath = path.join(tmpDir, 'concurrent.sqlite');
    const jsonPath = path.join(tmpDir, 'concurrent.json');
    const commonEnv = { WB_USER_DIR: emptyUserDir, WB_HOME: tmpDir };

    // 1) SQLite 12 并发子进程（10 个唯一 work-id + 2 个重复 work-id）
    const sqliteJobs = [];
    for (let i = 1; i <= 10; i += 1) {
      const styleId = i % 2 === 0 ? 'style-01-tech' : 'style-04-editorial';
      sqliteJobs.push(
        spawnWbCliAsync(
          [
            'cover', 'record',
            '--registry', regPath,
            '--usage', sqlitePath,
            '--platform', i % 3 === 0 ? 'douyin' : 'xiaohongshu',
            '--template', styleId,
            '--date', '2026-12-16',
            '--work-id', `wk_sql_${i}`,
            '--title', `SQLite并发${i}`,
          ],
          commonEnv
        )
      );
    }
    // 加 2 个故意并发重复写入
    sqliteJobs.push(
      spawnWbCliAsync(
        [
          'cover', 'record',
          '--registry', regPath,
          '--usage', sqlitePath,
          '--platform', 'xiaohongshu',
          '--template', 'style-04-editorial',
          '--date', '2026-12-16',
          '--work-id', 'wk_sql_1',
        ],
        commonEnv
      ),
      spawnWbCliAsync(
        [
          'cover', 'record',
          '--registry', regPath,
          '--usage', sqlitePath,
          '--platform', 'xiaohongshu',
          '--template', 'style-01-tech',
          '--date', '2026-12-16',
          '--work-id', 'wk_sql_2',
        ],
        commonEnv
      )
    );

    const sqliteResults = await Promise.all(sqliteJobs);
    for (const r of sqliteResults) {
      assert.equal(r.status, 0, `sqlite child failed: ${r.stderr}`);
      const parsed = JSON.parse(r.stdout);
      assert.equal(parsed.ok, true);
    }
    const loadedSqlite = loadCoverUsage(sqlitePath);
    assert.equal(loadedSqlite.backend, 'sqlite');
    assert.equal(loadedSqlite.records.length, 10, 'SQLite must keep all 10 unique records without loss or dup');

    // 2) JSON 独占锁 10 并发子进程（8 个唯一 + 2 个重复）
    const jsonJobs = [];
    for (let i = 1; i <= 8; i += 1) {
      jsonJobs.push(
        spawnWbCliAsync(
          [
            'cover', 'record',
            '--registry', regPath,
            '--usage', jsonPath,
            '--platform', 'zhihu',
            '--template', 'style-03-blueprint',
            '--date', '2026-12-16',
            '--work-id', `wk_json_${i}`,
          ],
          commonEnv
        )
      );
    }
    jsonJobs.push(
      spawnWbCliAsync(
        [
          'cover', 'record',
          '--registry', regPath,
          '--usage', jsonPath,
          '--platform', 'zhihu',
          '--template', 'style-03-blueprint',
          '--date', '2026-12-16',
          '--work-id', 'wk_json_1',
        ],
        commonEnv
      ),
      spawnWbCliAsync(
        [
          'cover', 'record',
          '--registry', regPath,
          '--usage', jsonPath,
          '--platform', 'zhihu',
          '--template', 'style-03-blueprint',
          '--date', '2026-12-16',
          '--work-id', 'wk_json_2',
        ],
        commonEnv
      )
    );

    const jsonResults = await Promise.all(jsonJobs);
    for (const r of jsonResults) {
      assert.equal(r.status, 0, `json child failed: ${r.stderr}`);
      assert.equal(JSON.parse(r.stdout).ok, true);
    }
    const loadedJson = loadCoverUsage(jsonPath);
    assert.equal(loadedJson.backend, 'json');
    assert.equal(loadedJson.records.length, 8, 'JSON lock must keep all 8 unique records without loss or dup');
    assert.equal(fs.existsSync(`${jsonPath}.lock`), false, 'lockfile must be cleaned up');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('W369-6: 仅枚举独立无头包，三平台使用绝对路径，无通用桌面回退', () => {
  for (const [platform, label, pkg] of [
    ['darwin','macOS','chrome-headless-shell-mac-arm64'],
    ['win32','Windows','chrome-headless-shell-win64'],
    ['linux','Linux','chrome-headless-shell-linux64'],
  ]) {
    const p = platform === 'win32' ? path.win32 : path.posix;
    const homeDir = p.resolve(platform==='win32' ? 'C:/Space Demo' : '/Space Demo');
    const exe = platform==='win32' ? 'chrome-headless-shell.exe' : 'chrome-headless-shell';
    const cache = { darwin:'Library/Caches',win32:'AppData/Local',linux:'.cache' }[platform];
    const options = {platform, env:{}, homeDir, arch:'arm64',
      readDir: () => ['chromium-999', 'chromium_headless_shell-99','chromium_headless_shell-101']};
    const full=p.join(homeDir,cache,'ms-playwright','chromium_headless_shell-101',pkg,exe);
    assert.deepEqual(buildChromeCandidates(options), {envCandidates:[], osCandidates:[full]});
    const viaEnv = {...options, env:{WB_CHROME_PATH:full},readDir:()=>assert.fail('显式路径不得再搜其他目录')};
    assert.deepEqual(buildChromeCandidates(viaEnv), {envCandidates:[full], osCandidates:[]});
    const bad = p.join(homeDir,'Not Installed','chrome.exe');
    assert.deepEqual(buildChromeCandidates({...viaEnv,explicitPath:bad}),{envCandidates:[bad],osCandidates:[]});
    const missing=detectChromeBinary({...options,readDir:()=>[]});
    assert.equal(missing.found,false);
    assert.match(missing.installGuide,/WB_CHROME_PATH/);
    assert.ok(missing.installGuide.includes(label) && missing.installGuide.includes(exe));
    assert.equal(buildChromeMissingGuide(platform),missing.installGuide);
    assert.throws(()=>requireChromeBinary({...options,explicitPath:bad}),
      e=>e.code==='CHROME_NOT_FOUND' && e.message.includes(label));
  }
});

test('离线渲染拒绝桌面、相对路径、脚本、错误链接和失联文件，CLI 与库共用检查', () => {
  const dir=makeTempDir('render 路径 ');
  try {
    const name=process.platform==='win32' ? 'chrome-headless-shell.exe' : 'chrome-headless-shell';
    const fake=path.join(dir,name);
    const desktop=path.join(dir,process.platform==='win32'?'chrome.exe':'Google Chrome');
    fs.writeFileSync(desktop,'not a browser',{mode:0o755});
    const marker=path.join(dir,'must-not-run');
    fs.writeFileSync(fake,'#!/bin/sh\ntouch "' + marker + '"\n',{mode:0o755});
    for (const item of ['icudtl.dat','headless_lib_data.pak']) fs.writeFileSync(path.join(dir,item),'stub');
    const paths=[desktop, fake, dir, './'+name, path.join(dir,'missing',name)];
    if (process.platform!=='win32') {
      const other = path.join(dir,'alias');
      fs.mkdirSync(other);
      const alias=path.join(other,name);
      fs.symlinkSync(desktop,alias);
      paths.push(alias);
    }
    for (const bad of paths) {
      const options={ explicitPath:bad, env:{WB_CHROME_PATH:realShell || fake},
        readDir:()=>assert.fail('不得回退') };
      assert.equal(detectChromeBinary(options).found,false);
      assert.throws(()=>renderHtmlToPngWithChrome({
        chromeBin:bad, execFn:()=>assert.fail('不得执行'), outPath:path.join(dir,'no.png'),
      }), {code:'CHROME_NOT_FOUND'});
    }
    for(const key of ['WB_CHROME_PATH','CHROME_PATH','CHROMIUM_PATH','PUPPETEER_EXECUTABLE_PATH']) {
      assert.equal(detectChromeBinary({env:{[key]:desktop},readDir:()=>assert.fail('错误配置不得回退')}).found,false);
    }
    const cli=runWbCli(['cover','doctor','--chrome',desktop]);
    assert.equal(cli.status,1,cli.stderr);
    assert.equal(JSON.parse(cli.stdout).chrome.found,false);
    for(const flags of [['--chrome'],['--chrome',''],['--chrome='+desktop],['--chrome',desktop,'--chrome',fake]]) {
      assert.notEqual(runWbCli(['cover','doctor',...flags]).status,0);
    }
    assert.equal(fs.existsSync(marker),false);
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});

// 只模拟公共数据包的目录、头和资源束索引，不需要渲染器。
function makeIcuFixture(entries) {
  const names = entries.map(([name]) => name + '\0');
  const start = 32, table = start + 4, namesStart = table + 8 * names.length;
  const first = Math.ceil((namesStart + names.join('').length) / 16) * 16;
  const pack = Buffer.alloc(first + names.length * 96);
  function header(pos, len, format, version) {
    pack.writeUInt16LE(len, pos);
    pack.writeUInt16LE(0x27da, pos + 2);
    pack.writeUInt16LE(20, pos + 4);
    pack[pos + 10] = 2;
    pack.write(format, pos + 12, 4, 'latin1');
    pack[pos + 16] = version;
  }
  header(0, start, 'CmnD', 1);
  pack.writeUInt32LE(names.length, start);
  let namePos = namesStart;
  const offsets = names.map((name, i) => {
    const pos = first + i * 96;
    pack.writeUInt32LE(namePos - start, table + i * 8);
    pack.writeUInt32LE(pos - start, table + i * 8 + 4);
    namePos += pack.write(name, namePos);
    const len = i % 2 ? 32 : 48;
    const format = entries[i][1];
    header(pos, len, format, format === 'ResB' ? 2 : 1);
    if (format === 'ResB') {
      const words = (96 - len) / 4;
      [0x20000000, 7, 8, words, words, 0, 0, 9].forEach((value, j) =>
        pack.writeUInt32LE(value, pos + len + 4 * j));
    }
    return pos;
  });
  return { pack, offsets };
}

test('离线预检逐项核验 ICU 数据头，资源束不得越入相邻项，原路径恢复后可重新识别', () => {
  const dir = makeTempDir('资源预检 ');
  const file = path.join(dir, 'icudtl.dat');
  try {
    const { pack, offsets } = makeIcuFixture(['a', 'b', 'c', 'd', 'e'].map(s => ['demo/' + s + '.res', 'ResB']));
    function verify(bytes, expected, why) {
      fs.writeFileSync(file, bytes);
      assert.equal(isIcuDataFile(file), expected, why);
    }
    verify(pack, true, '完整包');
    for (const pos of offsets) {
      const broken = Buffer.from(pack);
      broken[pos + 2] ^= 1;
      verify(broken, false, '单个条目的魔数损坏');
    }
    const mid = offsets[Math.floor(offsets.length / 2)];
    const body = mid + pack.readUInt16LE(mid);
    for (const [offset, value, why] of [
      [mid, 96, '头部占满本条目'], [mid + 4, 8, '元数据长度损坏'],
      [mid + 8, 1, '大小端不一致'], [mid + 9, 1, '字符集不一致'],
      [mid + 10, 4, '字符宽度不一致'], [mid + 12, 0, '资源类型损坏'],
      [body + 4, 32, '索引过长'], [body + 8, 1, '键区侵入索引'],
      [body + 16, 13, '总长度侵入下一项'], [body + 28, 13, '字符区越界'],
    ]) {
      const broken = Buffer.from(pack);
      broken[offset] = value;
      verify(broken, false, why);
    }
    verify(pack, true, '原路径恢复');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('离线预检按成员完整路径匹配 ICU 的四字节类型，拒绝错配和不明确的目录', () => {
  const dir = makeTempDir('资源类型 ');
  const file = path.join(dir, 'icudtl.dat');
  try {
    const entries = [
      ['cnvalias.icu', 'CvAl'], ['coll/ucadata.icu', 'UCol'],
      ['uemoji.icu', 'Emoj'], ['ulayout.icu', 'Layo'],
    ];
    function verify(items, expected, why) {
      fs.writeFileSync(file, makeIcuFixture(items).pack);
      assert.equal(isIcuDataFile(file), expected, why);
    }
    const full = entries.map(([name, tag]) => ['sample/' + name, tag]);
    verify(full, true, '完整目录');
    for (const [name, tag] of full) {
      const probe = value => verify([[name, value]], false, name + ' 类型错配');
      for (let i = 0; i < 4; i++) {
        for (const byte of [0, 0x58, tag.charCodeAt(i) ^ 0x80]) {
          probe(tag.slice(0, i) + String.fromCharCode(byte) + tag.slice(i + 1));
        }
      }
      probe('\0\0\0\0');
      for (const [, other] of entries) if (other !== tag) probe(other);
      verify([[name, tag]], true, '单成员裁剪包恢复');
    }
    for (const name of [
      'sample/unknown.icu', 'sample/ucadata.icu', 'sample/other/ucadata.icu',
      'sample/other/coll/ucadata.icu', 'sample/coll/ucadata.ICU', 'sample/coll/ucadata.xyz',
      'sample/coll/ucadata', 'sample/coll//ucadata.icu', 'sample/coll/../coll/ucadata.icu',
      'sample/coll\\ucadata.icu', 'sample/coll/ucadata.icu ', '/coll/ucadata.icu',
    ]) verify([[name, 'UCol']], false, name);
    verify([['a/uemoji.icu', 'Emoj'], ['b/ulayout.icu', 'Layo']], false, '不同包名');
    verify([['sample/unknown.icu', 'ZZZZ']], false, '未知成员与未知类型');
    verify([['sample/unknown.bin', 'ResB']], false, '未知扩展名不可继承已知类型');
    for (const prefix of ['icudt72l/', 'icudt105l/', 'custom-data/']) {
      const extra = [
        ['pnames.icu', 'pnam'], ['profile.spp', 'SPRP'], ['ubidi.icu', 'BiDi'],
        ['ucase.icu', 'cAsE'], ['unames.icu', 'unam'], ['uprops.icu', 'UPro'],
      ];
      verify(extra.map(([name, tag]) => [prefix + name, tag]), true, '兼容扩展成员和不同包前缀');
    }
    verify(full, true, '原路径恢复');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('选择阶段拒绝仅含原生魔数的程序和非空资源占位，体检与渲染不回退', () => {
  const dir = makeTempDir('独立 预检 ');
  const name = process.platform === 'win32' ? 'chrome-headless-shell.exe' : 'chrome-headless-shell';
  const bin = path.join(dir, name);
  const resources = ['icudtl.dat', 'headless_lib_data.pak'];
  function rejected(reason) {
    const cli = runWbCli(['cover', 'doctor', '--chrome', bin], { WB_CHROME_PATH: realShell || bin });
    assert.equal(cli.status, 1, reason + cli.stderr);
    const { ok, chrome } = JSON.parse(cli.stdout);
    assert.deepEqual([ok, chrome.found, chrome.path, chrome.source, chrome.checkedCount],
      [false, false, null, null, 1], reason);
    assert.throws(() => renderHtmlToPngWithChrome({
      chromeBin: bin, outPath: path.join(dir, 'no.png'), execFn: () => assert.fail('不得调用渲染进程'),
    }), { code: 'CHROME_NOT_FOUND' });
  }
  try {
    const magic = { darwin: 'cffaedfe', linux: '7f454c46', win32: '4d5a9000' }[process.platform] || '00000000';
    fs.writeFileSync(bin, Buffer.from(magic, 'hex'), { mode: 0o755 });
    for (const file of resources) fs.writeFileSync(path.join(dir, file), 'stub');
    rejected('四字节文件与两份非空占位');

    // 仅在显式专项中逐项替换真实包副本，其他项保持完整。副本只作静态探测。
    if (realShell) {
      function restore(file) {
        const target = path.join(dir, file);
        fs.copyFileSync(path.join(path.dirname(realShell), file), target);
        fs.chmodSync(target, file === name ? 0o700 : 0o600);
      }
      const valid = () => assert.equal(requireChromeBinary({ explicitPath: bin }).path, fs.realpathSync.native(bin));
      for (const file of resources) restore(file);
      rejected('仅程序截断');
      restore(name);
      valid();
      fs.truncateSync(bin, 4096);
      rejected('仅保留程序前 4096 字节');
      restore(name);
      valid();
      for (const file of resources) {
        const target = path.join(dir, file);
        const length = fs.statSync(target).size;
        fs.writeFileSync(target, 'stub');
        rejected(file + ' 单独占位');
        restore(file);
        fs.truncateSync(target, length - 1);
        rejected(file + ' 末字节缺失');
        fs.truncateSync(target, 32);
        fs.truncateSync(target, length);
        rejected(file + ' 保留头部及长度但清空索引');
        restore(file);
        valid();
      }
      // 根据真实目录动态定位中间条目，仅改临时副本的一个字节，禁止对副本试跑。
      const icu = path.join(dir, 'icudtl.dat');
      const typeOffsets = new Map();
      const fd = fs.openSync(icu, 'r+');
      try {
        const word = Buffer.alloc(4);
        function at(pos) {
          assert.equal(fs.readSync(fd, word, 0, 4, pos), 4);
          return word.readUInt32LE(0);
        }
        const start = at(0) & 0xffff;
        const count = at(start);
        const item = i => start + at(start + 4 + i * 8 + 4);
        // 只选实际存在的类型，兼容不同裁剪包。记录四字节标识的最后一个字节。
        for (let i = 0; i < count; i++) {
          const type = item(i) + 12;
          at(type);
          const tag = word.toString('latin1');
          if (['CvAl', 'UCol', 'Emoj', 'Layo'].includes(tag)) typeOffsets.set(tag, type + 3);
        }
        const pos = item(Math.floor(count / 2)) + 2;
        assert.equal(at(pos) & 0xffff, 0x27da);
        word[0] ^= 1;
        assert.equal(fs.writeSync(fd, word, 0, 1, pos), 1);
      } finally { fs.closeSync(fd); }
      rejected('仅中间条目的数据头损坏');
      restore('icudtl.dat');
      valid();
      for (const [tag, pos] of typeOffsets) {
        const copy = fs.openSync(icu, 'r+');
        try { assert.equal(fs.writeSync(copy, Buffer.alloc(1), 0, 1, pos), 1); }
        finally { fs.closeSync(copy); }
        rejected(tag + ' 类型末字节清零');
        restore('icudtl.dat');
        valid();
      }
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('离线渲染失败只调用一次，临时半图、旧图和不合格 PNG 不得充当结果', () => {
  const dir=makeTempDir('render 临时 ');
  try {
    const html=path.join(dir,'a b.html'), out=path.join(dir,'a b.png');
    fs.writeFileSync(html,'<!doctype html>');
    const saved=mockPng(8,6);
    fs.writeFileSync(out,saved);
    for (const mode of ['no-output','throw','timeout','bad-size','truncated','crc']) {
      let tries=0, profile;
      assert.throws(()=>renderHtmlToPngWithChrome({
        htmlPath:html,outPath:out,width:8,height:6,execFn:(bin,args,opts)=>{
          tries++;
          assert.equal(bin,'');
          assert.equal(opts.shell,false);
          assert.equal(opts.env.HOME,opts.cwd);
          profile=opts.cwd;
          assert.ok(args.includes('--user-data-dir='+profile));
          assert.ok(!args.includes('--no-sandbox'));
          assert.ok(args.at(-1).includes('a%20b.html'));
          const dest=args.find(a=>a.startsWith('--screenshot=')).slice(13);
          assert.notEqual(dest,out);
          if (mode==='no-output') return;
          const buf=Buffer.from(saved);
          if (mode==='crc') buf[30]^=1;
          fs.writeFileSync(dest,mode==='bad-size'?mockPng(9,6):mode==='truncated'?buf.subarray(0,32):buf);
          if (mode==='timeout') throw Object.assign(new Error('timeout'),{code:'ETIMEDOUT'});
          if (mode==='throw') throw new Error('render failed');
        }
      }),e=>e.code!=='ERR_ASSERTION' && (mode!=='timeout'||e.code==='CHROME_RENDER_TIMEOUT'));
      assert.equal(tries,1);
      assert.ok(profile && !fs.existsSync(profile));
      assert.deepEqual(fs.readFileSync(out),saved);
      assert.deepEqual(fs.readdirSync(dir).sort(),['a b.html','a b.png']);
    }
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});

test('W369-7: output path validation blocks traversal, out-of-root escape, symlink escape, reserved names, and non-PNG', () => {
  const tmpDir = makeTempDir();
  const rootDir = path.join(tmpDir, 'allowed');
  const outsideDir = path.join(tmpDir, 'outside');
  fs.mkdirSync(rootDir, { recursive: true });
  fs.mkdirSync(outsideDir, { recursive: true });

  try {
    // 正常目录与 PNG 文件通过
    const okDir = resolveSafeCoverOutputPath({
      outTarget: rootDir,
      defaultFilename: 'xiaohongshu-portrait-01.png',
      allowedRoot: rootDir,
    });
    assert.equal(okDir.absPath, path.join(rootDir, 'xiaohongshu-portrait-01.png'));

    const okFile = resolveSafeCoverOutputPath({
      outTarget: path.join(rootDir, 'sub', 'demo-cover.png'),
      allowedRoot: rootDir,
    });
    assert.equal(okFile.filename, 'demo-cover.png');

    // 目录穿越拒绝
    assert.throws(
      () => resolveSafeCoverOutputPath({ outTarget: '../escape.png', allowedRoot: rootDir }),
      /上级穿越段/
    );
    assert.throws(
      () => resolveSafeCoverOutputPath({ outTarget: path.join(rootDir, 'a', '..', '..', 'escape.png'), allowedRoot: rootDir }),
      /上级穿越段|越界/
    );

    // 绝对路径越界拒绝
    assert.throws(
      () => resolveSafeCoverOutputPath({ outTarget: path.join(outsideDir, 'leak.png'), allowedRoot: rootDir }),
      /输出路径越界/
    );

    // 符号链接逃逸拒绝
    const symDir = path.join(rootDir, 'link-out');
    fs.symlinkSync(outsideDir, symDir);
    assert.throws(
      () => resolveSafeCoverOutputPath({ outTarget: path.join(symDir, 'escaped.png'), allowedRoot: rootDir }),
      /输出路径越界|符号链接逃逸/
    );

    // 非法文件名、保留名、控制字符、非 PNG 后缀拒绝
    assert.throws(() => resolveSafeCoverOutputPath({ outTarget: path.join(rootDir, 'cover.jpg'), allowedRoot: rootDir }), /仅允许 \.png/);
    assert.throws(() => resolveSafeCoverOutputPath({ outTarget: path.join(rootDir, 'CON.png'), allowedRoot: rootDir }), /保留名称/);
    assert.throws(() => resolveSafeCoverOutputPath({ outTarget: path.join(rootDir, 'bad\x00.png'), allowedRoot: rootDir }), /非法控制字符/);
    assert.throws(() => validateSafeFilename('bad:file?.png'), /非法字符/);

    // 图片路径越界拒绝
    const outsideImg = path.join(outsideDir, 'pic.png');
    fs.writeFileSync(outsideImg, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    assert.throws(
      () => resolveSafeCoverImagePath(outsideImg, { allowedRoot: rootDir }),
      /图片素材路径越界/
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('W369-8: wb cover CLI subcommands and real/verified headless rendering across all aspect ratios', () => {
  const tmpDir = makeTempDir();
  const emptyUserDir = path.join(tmpDir, 'empty-user');
  fs.mkdirSync(emptyUserDir, { recursive: true });

  try {
    const env = { WB_USER_DIR: emptyUserDir, WB_HOME: tmpDir };

    // wb cover specs
    const specsRes = runWbCli(['cover', 'specs'], env);
    assert.equal(specsRes.status, 0, specsRes.stderr);
    const specsJson = JSON.parse(specsRes.stdout);
    assert.equal(specsJson.ok, true);
    assert.equal(specsJson.count, 14);

    // wb cover list (uses neutral starter registry)
    const listRes = runWbCli(['cover', 'list'], env);
    assert.equal(listRes.status, 0, listRes.stderr);
    const listJson = JSON.parse(listRes.stdout);
    assert.equal(listJson.ok, true);
    assert.equal(listJson.starter, true);
    assert.ok(listJson.style_count >= 2);

    // wb cover select (flagship)
    const flagRes = runWbCli(['cover', 'select', '--platform', 'wechat_mp', '--tier', 'flagship'], env);
    assert.equal(flagRes.status, 0, flagRes.stderr);
    const flagJson = JSON.parse(flagRes.stdout);
    assert.equal(flagJson.use_template, false);
    assert.equal(flagJson.auto_triggered_generation, false);

    // 真实无头 Chrome 渲染验证（覆盖原生、等比缩放、跨平台复用、参数化通用自适应共 10 个代表规格/全部 7 种比例）
    const { registry } = makeSynthetic4StyleRegistry(tmpDir);
    const outDir = path.join(tmpDir, 'renders');
    fs.mkdirSync(outDir, { recursive: true });

    const renderCases = [
      ['wechat_mp', 'headline', 900, 383, 'native', false],
      ['xiaohongshu', 'portrait', 1080, 1440, 'aspect-scaled', true],
      ['zhihu', 'landscape', 1080, 608, 'aspect-scaled', true],
      ['zhihu', 'card', 1080, 810, 'generic-adaptive', true],
      ['channels', 'portrait', 1080, 1260, 'generic-adaptive', true],
      ['douyin', 'portrait', 1080, 1440, 'generic-adaptive', true],
      ['douyin', 'landscape', 1200, 900, 'generic-adaptive', true],
      ['bilibili', 'landscape', 1920, 1080, 'cross-platform-reuse', true],
      ['wechat_mp', 'secondary', 900, 900, 'generic-adaptive', true],
      ['wechat_mp', 'workbench_portrait', 1080, 1440, 'cross-platform-reuse', true],
    ];

    const varsObj = {
      eyebrow: '测试栏目',
      statusPill: '模板直出',
      titleLine1: '统一封面引擎验证',
      titleLine2Plain: '全平台',
      titleLine2Highlight: '精确尺寸',
      subtitle: '覆盖六平台十四项规格与自适应版式',
      point1: '原生模板直接复用',
      point2: '缺规格参数化通用版式补齐',
      point3: '发布前标注视觉走查提醒',
    };

    assert.equal(renderCases.length, 10);
    for (const [plat, variant, expW, expH, expMode, expReview] of renderCases) {
      const res = renderCover({
        registry, specsConfig: SPECS,
        ...(realShell ? {chromeBin: realShell} : {execChrome: mockRender}),
        styleId: 'style-01-tech', platform: plat, variant, varsObj,
        outTarget: outDir, allowedOutputRoot: outDir,
      });
      assert.equal(res.ok, true);
      assert.equal(res.rendered, true);
      assert.equal(res.width, expW, `${plat}:${variant} PNG IHDR width`);
      assert.equal(res.height, expH, `${plat}:${variant} PNG IHDR height`);
      assert.equal(res.adaptation_mode, expMode);
      assert.equal(res.needs_visual_review, expReview);
      assert.ok(fs.existsSync(res.output));
      if (realShell) {
        assert.ok(res.bytes > 1000);
        verifiedShots++;
      }
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('W369-9: public/private boundary - cover engine, rules, starter template, and CLI contain zero private literals', () => {
  const _b64 = (s) => Buffer.from(s, 'base64').toString('utf8');
  const privateRe = new RegExp(
    `(${_b64('emFpaHVpbG91')}|${_b64('Y2hlbmd6aGVu')}|${_b64('56iL6Ie7')}|\\b${_b64('eHBhbg==')}\\b|8790|8791|\\/Users\\/[A-Za-z0-9_.-]+)`,
    'i'
  );
  const platformRe = /(douyin|bilibili|xiaohongshu|xhs_|wechat_mp|zhihu_)/i;

  const publicFiles = [
    path.join(REPO_ROOT, 'rules', 'cover-specs.default.json'),
    path.join(REPO_ROOT, 'rules', 'cover-starter', 'registry.json'),
    path.join(REPO_ROOT, 'rules', 'cover-starter', 'templates', 'adaptive', 'generic.html'),
    path.join(REPO_ROOT, 'src', 'adapters', 'media', 'headless-chrome.mjs'),
    path.join(REPO_ROOT, 'src', 'lib', 'cover-paths.mjs'),
    path.join(REPO_ROOT, 'src', 'lib', 'cover-usage-store.mjs'),
    path.join(REPO_ROOT, 'src', 'lib', 'cover-engine.mjs'),
    path.join(REPO_ROOT, 'bin', 'wb.mjs'),
  ];

  for (const abs of publicFiles) {
    const text = fs.readFileSync(abs, 'utf8');
    const rel = path.relative(REPO_ROOT, abs);
    assert.equal(privateRe.test(text), false, `Found private literal in public file: ${rel}`);
    if (rel.startsWith(`src${path.sep}`)) {
      assert.equal(platformRe.test(text), false, `Found platform literal in src file: ${rel}`);
    }
  }
});

test('W382-1 (P1-1): both legacy templates+usage-log.json and new styles+sqlite support full list -> select -> render -> record -> stats', () => {
  const tmpDir = makeTempDir('wb-w382-compat-');
  const emptyUserDir = path.join(tmpDir, 'empty-user');
  fs.mkdirSync(emptyUserDir, { recursive: true });
  const env = { WB_USER_DIR: emptyUserDir, WB_HOME: tmpDir };

  try {
    // (A) 按旧版 references/24 的 templates + usage-log.json 建最小库
    const legacyDir = path.join(tmpDir, 'legacy-lib');
    fs.mkdirSync(path.join(legacyDir, 'templates'), { recursive: true });
    const legacyTplRel = 'templates/xhs-clean-v1.html';
    fs.writeFileSync(
      path.join(legacyDir, legacyTplRel),
      '<!doctype html><html><body style="margin:0;width:1080px;height:1440px;background:#111;color:#fff"><h1>{{titleLine1}}</h1><p>{{subtitle}}</p></body></html>',
      'utf8'
    );
    const legacyRegPath = path.join(legacyDir, 'registry.json');
    fs.writeFileSync(
      legacyRegPath,
      '\uFEFF' +
        JSON.stringify(
          {
            version: 1,
            templates: [
              {
                id: 'xhs-clean-v1',
                name: '旧版清冷卡片风',
                platform: 'xiaohongshu',
                size: '1080x1440',
                tags: ['效率', '工具'],
                tone: 'tech',
                slots: ['titleLine1', 'subtitle'],
                template: legacyTplRel,
                status: 'active',
                version: '1.0',
              },
              {
                id: 'xhs-warm-v1',
                name: '旧版暖纸卡片风',
                platform: 'xiaohongshu',
                size: '1080x1440',
                tags: ['复盘', '清单'],
                tone: 'warm',
                slots: ['titleLine1', 'subtitle'],
                template: legacyTplRel,
                status: 'active',
                version: '1.0',
              },
            ],
          },
          null,
          2
        ),
      'utf8'
    );

    // 验证三种旧 usage-log.json 形态（空对象 {}、entries 数组、顶层数组 []）
    const legacyEmptyUsage = path.join(legacyDir, 'usage-empty.json');
    fs.writeFileSync(legacyEmptyUsage, '{}', 'utf8');
    assert.deepEqual(loadCoverUsage(legacyEmptyUsage).records, []);

    const legacyEntriesUsage = path.join(legacyDir, 'usage-entries.json');
    fs.writeFileSync(
      legacyEntriesUsage,
      JSON.stringify({
        entries: [
          { platform: 'xhs', template: 'xhs-clean-v1', date: '2026-12-10', work_id: 'wk_legacy_0' },
        ],
      }),
      'utf8'
    );
    assert.equal(loadCoverUsage(legacyEntriesUsage).records.length, 1);
    assert.equal(loadCoverUsage(legacyEntriesUsage).records[0].template_id, 'xhs-clean-v1');

    const legacyArrayUsage = path.join(legacyDir, 'usage-log.json');
    fs.writeFileSync(
      legacyArrayUsage,
      '\uFEFF' + JSON.stringify([{ platform: 'xiaohongshu', templateId: 'xhs-clean-v1', date: '2026-12-12', workId: 'wk_arr_1' }]),
      'utf8'
    );

    // CLI 全流程：list -> select -> render -> record -> stats
    const legacyList = runWbCli(['cover', 'list', '--registry', legacyRegPath], env);
    assert.equal(legacyList.status, 0, legacyList.stderr);
    const legacyListJson = JSON.parse(legacyList.stdout);
    assert.equal(legacyListJson.ok, true);
    assert.equal(legacyListJson.style_count, 2);

    const legacySel = runWbCli(
      [
        'cover', 'select',
        '--registry', legacyRegPath,
        '--usage', legacyArrayUsage,
        '--platform', 'xiaohongshu',
        '--tags', '效率,复盘',
        '--date', '2026-12-16',
      ],
      env
    );
    assert.equal(legacySel.status, 0, legacySel.stderr);
    const legacySelJson = JSON.parse(legacySel.stdout);
    assert.equal(legacySelJson.ok, true);
    assert.equal(legacySelJson.use_template, true);
    assert.equal(legacySelJson.template_id, 'xhs-warm-v1', '旧历史刚用过 xhs-clean-v1，应轮换选 xhs-warm-v1');

    const varsPath = path.join(legacyDir, 'vars.json');
    fs.writeFileSync(varsPath, JSON.stringify({ titleLine1: '旧格式兼容测试', subtitle: '全链路实测' }), 'utf8');
    const legacyOutDir = path.join(legacyDir, 'out');
    fs.mkdirSync(legacyOutDir, { recursive: true });
    if (realShell) {
      assert.equal(verifiedShots, 10, '前序真实渲染未通过，终止后续拉起');
      const legacyRender = runWbCli(
        [
          'cover', 'render', '--chrome', realShell,
          '--registry', legacyRegPath,
          '--style', legacySelJson.template_id,
          '--platform', 'xiaohongshu',
          '--vars', varsPath,
          '--out', path.join(legacyOutDir, 'legacy.png'),
          '--output-root', legacyOutDir,
        ],
        env
      );
      assert.equal(legacyRender.status, 0, legacyRender.stderr);
      const legacyRenderJson = JSON.parse(legacyRender.stdout);
      assert.equal(legacyRenderJson.ok, true);
      assert.equal(legacyRenderJson.width, 1080);
      assert.equal(legacyRenderJson.height, 1440);
      assert.ok(fs.existsSync(legacyRenderJson.output));
      assert.ok(legacyRenderJson.bytes > 1000);
      verifiedShots++;
    } else {
      const regObj = loadCoverRegistry(legacyRegPath);
      const r = renderCover({
        registry: regObj,
        specsConfig: SPECS,
        styleId: legacySelJson.template_id,
        platform: 'xiaohongshu',
        varsObj: { titleLine1: '旧格式兼容测试', subtitle: '全链路实测' },
        outTarget: path.join(legacyOutDir, 'legacy.png'),
        allowedOutputRoot: legacyOutDir,
        execChrome: mockRender,
      });
      assert.equal(r.ok, true);
      assert.equal(r.width, 1080);
    }

    const legacyRec = runWbCli(
      [
        'cover', 'record',
        '--registry', legacyRegPath,
        '--usage', legacyArrayUsage,
        '--platform', 'xiaohongshu',
        '--template', legacySelJson.template_id,
        '--date', '2026-12-16',
        '--work-id', 'wk_legacy_2',
      ],
      env
    );
    assert.equal(legacyRec.status, 0, legacyRec.stderr);
    assert.equal(JSON.parse(legacyRec.stdout).recorded, true);

    const legacyStats = runWbCli(
      ['cover', 'stats', '--usage', legacyArrayUsage, '--date', '2026-12-16'],
      env
    );
    assert.equal(legacyStats.status, 0, legacyStats.stderr);
    const legacyStatsJson = JSON.parse(legacyStats.stdout);
    assert.equal(legacyStatsJson.ok, true);
    assert.equal(legacyStatsJson.total, 2);
    assert.equal(legacyStatsJson.routine_count, 2);

    // (B) 新版 styles + cover-usage.sqlite 全流程：list -> select -> render -> record -> stats
    const newDir = path.join(tmpDir, 'new-lib');
    fs.mkdirSync(newDir, { recursive: true });
    const { regPath: newRegPath } = makeSynthetic4StyleRegistry(newDir);
    const newUsageSqlite = path.join(newDir, 'cover-usage.sqlite');
    const newOutDir = path.join(newDir, 'out');
    fs.mkdirSync(newOutDir, { recursive: true });

    const newList = runWbCli(['cover', 'list', '--registry', newRegPath], env);
    assert.equal(newList.status, 0, newList.stderr);
    assert.equal(JSON.parse(newList.stdout).style_count, 4);

    const newSel = runWbCli(
      [
        'cover', 'select',
        '--registry', newRegPath,
        '--usage', newUsageSqlite,
        '--platform', 'zhihu',
        '--tags', 'sop,architecture',
        '--date', '2026-12-16',
      ],
      env
    );
    assert.equal(newSel.status, 0, newSel.stderr);
    const newSelJson = JSON.parse(newSel.stdout);
    assert.equal(newSelJson.ok, true);
    assert.equal(newSelJson.template_id, 'style-03-blueprint');

    if (realShell) {
      const newRender = runWbCli(
        [
          'cover', 'render', '--chrome', realShell,
          '--registry', newRegPath,
          '--style', newSelJson.template_id,
          '--platform', 'zhihu',
          '--vars', varsPath,
          '--out', path.join(newOutDir, 'new.png'),
          '--output-root', newOutDir,
        ],
        env
      );
      assert.equal(newRender.status, 0, newRender.stderr);
      const newRenderJson = JSON.parse(newRender.stdout);
      assert.equal(newRenderJson.width, 1080);
      assert.equal(newRenderJson.height, 608);
      assert.equal(newRenderJson.ok, true);
      assert.ok(fs.existsSync(newRenderJson.output));
      assert.ok(newRenderJson.bytes > 1000);
      verifiedShots++;
    } else {
      const result = renderCover({
        registry: loadCoverRegistry(newRegPath), specsConfig: SPECS, styleId: newSelJson.template_id,
        platform: 'zhihu', varsObj: {titleLine1: '样式兼容测试', subtitle: '全链路实测'},
        outTarget: path.join(newOutDir,'new.png'), allowedOutputRoot: newOutDir, execChrome: mockRender,
      });
      assert.equal(result.width,1080);
      assert.equal(result.height,608);
    }

    const newRec = runWbCli(
      [
        'cover', 'record',
        '--registry', newRegPath,
        '--usage', newUsageSqlite,
        '--platform', 'zhihu',
        '--template', newSelJson.template_id,
        '--date', '2026-12-16',
        '--work-id', 'wk_new_1',
      ],
      env
    );
    assert.equal(newRec.status, 0, newRec.stderr);
    assert.equal(JSON.parse(newRec.stdout).recorded, true);

    const newStats = runWbCli(
      ['cover', 'stats', '--usage', newUsageSqlite, '--date', '2026-12-16'],
      env
    );
    assert.equal(newStats.status, 0, newStats.stderr);
    const newStatsJson = JSON.parse(newStats.stdout);
    assert.equal(newStatsJson.total, 1);
    assert.equal(newStatsJson.backend, 'sqlite');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('W382-2 (P2-1/2/3/4): strict calendar dates, Asia/Shanghai default date, --key/--tier conflict, help wording, and Chrome timeout/profile isolation', () => {
  const tmpDir = makeTempDir('wb-w382-p2-');
  const emptyUserDir = path.join(tmpDir, 'empty-user');
  fs.mkdirSync(emptyUserDir, { recursive: true });
  const env = { WB_USER_DIR: emptyUserDir, WB_HOME: tmpDir };

  try {
    // P2-1: 严格公历日期校验（拒绝 2026-02-30、2026-13-01）
    assert.throws(() => validateDateStr('2026-02-30'), /无效日期/);
    assert.throws(() => validateDateStr('2026-13-01'), /无效日期/);
    assert.equal(validateDateStr('2024-02-29'), '2024-02-29');

    const { regPath, registry } = makeSynthetic4StyleRegistry(tmpDir);
    const usagePath = path.join(tmpDir, 'usage.sqlite');

    for (const subCmd of [
      ['cover', 'select', '--registry', regPath, '--platform', 'zhihu', '--date', '2026-02-30'],
      ['cover', 'record', '--registry', regPath, '--usage', usagePath, '--platform', 'zhihu', '--template', 'style-01-tech', '--date', '2026-02-30'],
      ['cover', 'stats', '--usage', usagePath, '--date', '2026-02-30'],
    ]) {
      const r = runWbCli(subCmd, env);
      assert.notEqual(r.status, 0, `${subCmd.join(' ')} must reject 2026-02-30`);
      assert.match(r.stderr, /无效日期/);
    }

    // P2-2: 默认日期按 Asia/Shanghai（2026-12-15T16:30:00Z = 北京 2026-12-16 00:30）
    assert.equal(todayDateStr(Date.parse('2026-12-15T16:30:00Z')), '2026-12-16');
    assert.equal(todayDateStr(Date.parse('2026-12-15T15:59:59Z')), '2026-12-15');

    // P2-3: --key 与 --tier routine 显式冲突报错，且 help 写明 --vars <变量JSON文件路径>
    assert.throws(
      () => selectCoverTemplate({ registry, usage: { version: 2, records: [] }, specsConfig: SPECS, platform: 'zhihu', tier: 'routine', isKey: true, date: '2026-12-16' }),
      /参数冲突/
    );
    const conflictCli = runWbCli(
      ['cover', 'select', '--registry', regPath, '--platform', 'zhihu', '--tier', 'routine', '--key'],
      env
    );
    assert.notEqual(conflictCli.status, 0);
    assert.match(conflictCli.stderr, /参数冲突/);

    const helpCli = runWbCli(['cover', '--help'], env);
    assert.equal(helpCli.status, 0);
    const helpText = `${helpCli.stdout}\n${helpCli.stderr}`;
    assert.match(helpText, /--vars <变量JSON文件路径>/);
    assert.equal(helpText.includes('--vars <json>'), false);

    // P2-4: headless Chrome 传 timeout 与隔离 --user-data-dir，并在 finally 清理（成功与失败两条路径）
    let seenProfileDir = null;
    let seenTimeout = null;
    let existedDuringCall = false;
    const htmlStub = path.join(tmpDir, 'stub.html');
    fs.writeFileSync(htmlStub, '<html><body>ok</body></html>', 'utf8');
    renderHtmlToPngWithChrome({
      htmlPath: htmlStub,
      outPath: path.join(tmpDir, 'out.png'),
      width: 900,
      height: 383,
      timeoutMs: 12345,
      execFn: (_bin, args, opts) => {
        mockRender(_bin,args);
        seenTimeout = opts.timeout;
        const ud = args.find((a) => a.startsWith('--user-data-dir='));
        assert.ok(ud, 'must pass isolated --user-data-dir');
        seenProfileDir = ud.slice('--user-data-dir='.length);
        existedDuringCall = fs.existsSync(seenProfileDir);
      },
    });
    assert.equal(seenTimeout, 12345);
    assert.equal(existedDuringCall, true);
    assert.equal(fs.existsSync(seenProfileDir), false, 'temporary Chrome profile dir must be cleaned up');

    // 超时错误转义为 CHROME_RENDER_TIMEOUT 并同样清理临时 profile 目录
    let timeoutProfileDir = null;
    assert.throws(
      () =>
        renderHtmlToPngWithChrome({
            htmlPath: htmlStub,
          outPath: path.join(tmpDir, 'out-timeout.png'),
          width: 900,
          height: 383,
          timeoutMs: 500,
          execFn: (_bin, args) => {
            timeoutProfileDir = args.find((a) => a.startsWith('--user-data-dir=')).slice('--user-data-dir='.length);
            const e = new Error('timed out');
            e.code = 'ETIMEDOUT';
            throw e;
          },
        }),
      (err) => err.code === 'CHROME_RENDER_TIMEOUT' && /WB_CHROME_TIMEOUT_MS/.test(err.message)
    );
    assert.ok(timeoutProfileDir);
    assert.equal(fs.existsSync(timeoutProfileDir), false, 'temporary Chrome profile dir must be cleaned up on timeout');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

if (realShell) {
  test('发行专项逐张核实十种尺寸及两条命令行渲染', () => {
    assert.equal(verifiedShots, 12);
    console.log('WB_REAL_RENDER_OK 12/12');
  });
}
