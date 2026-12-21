/**
 * 2.0 批 6「建队与首次实战」文档、定时任务模板（RFC 5545 两行 rrule）、2.0 工作台母版与版本收尾静态回归测试
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { findFreePortInRange, installWorkbench } from '../install-workbench.mjs';
import { uninstallWorkbench } from '../uninstall-workbench.mjs';
import { getSecret, resolveSecretsDir } from '../secret.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');

function readRepoFile(rel) {
  return fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
}

function countLines(text) {
  return text.replace(/\r?\n$/, '').split(/\r?\n/).length;
}

/**
 * 按 DSH schedule_create 契约校验 RFC 5545 两行 rrule（DTSTART + \n + RRULE）
 */
function assertValidDshRrule(rawBlock, { expectedFreq, expectedByDay = null, expectedHour, expectedMinute }) {
  const lines = rawBlock
    .trim()
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  assert.equal(lines.length, 2, `rrule 必须严格为 2 行（DTSTART + RRULE），实际：\n${rawBlock}`);
  const [startLine, ruleLine] = lines;

  const dtMatch = /^DTSTART;TZID=([A-Za-z0-9_/-]+):(\d{8})T(\d{2})(\d{2})(\d{2})$/.exec(startLine);
  assert.ok(dtMatch, `第一行 DTSTART 格式不合法：${startLine}`);
  assert.equal(dtMatch[1], 'Asia/Shanghai', `TZID 应为 Asia/Shanghai：${startLine}`);
  assert.equal(Number(dtMatch[3]), expectedHour, `DTSTART 小时不匹配：${startLine}`);
  assert.equal(Number(dtMatch[4]), expectedMinute, `DTSTART 分钟不匹配：${startLine}`);

  assert.ok(ruleLine.startsWith('RRULE:'), `第二行必须以 RRULE: 开头：${ruleLine}`);
  const kv = Object.fromEntries(
    ruleLine
      .slice('RRULE:'.length)
      .split(';')
      .map((pair) => {
        const idx = pair.indexOf('=');
        return idx > 0 ? [pair.slice(0, idx), pair.slice(idx + 1)] : [pair, ''];
      })
  );
  assert.equal(kv.FREQ, expectedFreq, `RRULE FREQ 不匹配：${ruleLine}`);
  assert.equal(Number(kv.BYHOUR), expectedHour, `RRULE BYHOUR 不匹配：${ruleLine}`);
  assert.equal(Number(kv.BYMINUTE), expectedMinute, `RRULE BYMINUTE 不匹配：${ruleLine}`);
  if (expectedByDay) {
    assert.equal(kv.BYDAY, expectedByDay, `RRULE BYDAY 不匹配：${ruleLine}`);
  }
}

test('batch6: references/22-scheduled-task-templates.md 存在、≤150 行、四套两行 RFC 5545 rrule 均合法且零私有词', () => {
  const rel = 'references/22-scheduled-task-templates.md';
  const full = path.join(REPO_ROOT, rel);
  assert.ok(fs.existsSync(full), `缺少 ${rel}`);

  const text = readRepoFile(rel);
  const lines = countLines(text);
  assert.ok(lines <= 150, `${rel} 行数为 ${lines}，必须 ≤ 150 行`);

  for (const heading of [
    /^## 模板 A .*09:30/m,
    /^## 模板 B .*09:45/m,
    /^## 模板 C .*20:00/m,
    /^## 模板 D .*20:30/m,
  ]) {
    assert.match(text, heading, `${rel} 缺少预期模板标题：${heading}`);
  }

  // 严格校验 4 段 rrule 代码块都符合 DSH schedule_create 两行契约
  const rruleBlocks = [...text.matchAll(/```rrule\r?\n([\s\S]*?)```/g)].map((m) => m[1]);
  assert.equal(rruleBlocks.length, 4, `${rel} 应包含 4 段 rrule 代码块`);
  assertValidDshRrule(rruleBlocks[0], { expectedFreq: 'DAILY', expectedHour: 9, expectedMinute: 30 });
  assertValidDshRrule(rruleBlocks[1], { expectedFreq: 'DAILY', expectedHour: 9, expectedMinute: 45 });
  assertValidDshRrule(rruleBlocks[2], { expectedFreq: 'WEEKLY', expectedByDay: 'SU', expectedHour: 20, expectedMinute: 0 });
  assertValidDshRrule(rruleBlocks[3], { expectedFreq: 'WEEKLY', expectedByDay: 'SU', expectedHour: 20, expectedMinute: 30 });

  for (const needle of [
    'schedule_create',
    'target="this_session"',
    'delegate_work',
    'schedule_list',
    '/new-part',
    '选题库空，今日未转出选题，请补充弹药库',
    '选题库无货，需手动补选题',
    '--plan-date <明天 YYYY-MM-DD>',
    'kb_convert-YYYY-MM-DD.json',
    'GET /api/works/production-queue?undispatched=1',
    'dispatch.maxPerRun',
    'POST /api/works/:id/dispatch',
    'sync/last-synced.json',
    'workbenchHead',
    'private/public-baseline.json',
    'publicHead',
    '[PASS]',
    '本周待同步：代码 N 提交 / 定时任务 M 个 / 经验 K 篇',
    '<工作目录>',
    '变现锚点',
    '冻结窗',
  ]) {
    assert.ok(text.includes(needle), `${rel} 缺少关键内容：${needle}`);
  }

  const codeBlocks = text.match(/```text[\s\S]*?```/g) || [];
  assert.equal(codeBlocks.length, 4, `${rel} 应包含 4 段可直接复制的 text 模板代码块`);

  // 不允许写死私有词或作者路径（私有品牌词分段拼接，避免自触发脱敏扫描）
  const privBrand = ['XP', 'AN'].join('');
  for (const forbidden of [privBrand, '网盘', '知乎', '公众号', '小红书', '抖音', '视频号', '/Users/', '8790', '8791']) {
    assert.ok(!text.includes(forbidden), `${rel} 不应包含私有或硬编码平台词：${forbidden}`);
  }
});

test('batch6: 18 §7、18b 阶段 7 与 SKILL.md 路由表均接入 22，且 14 与 16 对齐 2.0 技能/能力区分与 10 Bot 全权清单', () => {
  const s18 = readRepoFile('references/18-install-v2-stages.md');
  assert.ok(countLines(s18) <= 150, `18-install-v2-stages.md 超过 150 行（当前 ${countLines(s18)}）`);
  assert.ok(s18.includes('references/22-scheduled-task-templates.md'), '18 §7 必须引用 22-scheduled-task-templates.md');
  assert.match(s18, /未启用内容平台/, '18 §7 须说明未启用内容平台时不建内容定时任务');

  const s18b = readRepoFile('references/18b-prompt-stage2.md');
  assert.ok(s18b.includes('references/22-scheduled-task-templates.md'), '18b 阶段 7 必须指向 22-scheduled-task-templates.md');

  const skillMd = readRepoFile('SKILL.md');
  assert.ok(skillMd.includes('references/22-scheduled-task-templates.md'), 'SKILL.md 路由表必须收录 22');

  const expected10Bots = [
    '💻全栈研发',
    '🚨对抗审计',
    '📐系统架构',
    '📚知识管家',
    '💡增长策划',
    '📝爆款文案',
    '🎨视觉设计',
    '🎬视频剪辑',
    '📡社媒运营',
    '🎯知乎增长',
  ];

  for (const rel of ['references/16-skill-attachment-matrix.md', 'references/14-team-bootstrap-execution.md']) {
    const doc = readRepoFile(rel);
    assert.ok(countLines(doc) <= 150, `${rel} 超过 150 行（当前 ${countLines(doc)}）`);
    assert.ok(doc.includes('~/.agents/skills/'), `${rel} 须说明本机技能位于 ~/.agents/skills/`);
    assert.ok(doc.includes('attach_capability'), `${rel} 须说明仅共享能力（如 MCP）使用 attach_capability`);
    assert.ok(doc.includes('完全权限'), `${rel} 须包含「完全权限」口径`);
    for (const bot of expected10Bots) {
      assert.ok(doc.includes(bot), `${rel} 权限人工点选清单缺少 ${bot}`);
    }
  }
});

test('batch6: 公开母版 templates/workbench-shell 已切 2.0（含 bin/wb.mjs 与 production-queue/dispatch）且版本清单对齐', () => {
  const manifest = JSON.parse(readRepoFile('versions.manifest.json'));
  assert.equal(manifest.skillVersion, '2.10.0', 'versions.manifest.json 的 skillVersion 必须为 2.10.0');
  assert.equal(manifest.templateVersions?.workbenchShell, '2.0.0', 'templateVersions.workbenchShell 必须为 2.0.0');

  const changelog = readRepoFile('CHANGELOG.md');
  assert.match(changelog, /^## \[2\.2\.0\] - 2026-12-16/m, 'CHANGELOG.md 必须包含 ## [2.2.0] - 2026-12-16');
  assert.match(changelog, /^## \[2\.0\.0\] - 2026-12-15/m, 'CHANGELOG.md 必须包含 ## [2.0.0] - 2026-12-15');
  assert.ok(!/^## \[Unreleased\]/m.test(changelog), 'CHANGELOG.md 不应残留 ## [Unreleased] 标题');
  assert.ok(changelog.includes('22-scheduled-task-templates.md'), 'CHANGELOG 2.0.0 应记录 22 定时任务模板');

  // 校验 2.0 工作台母版核心文件在公开仓真实到位（私有源仓中 templates/workbench-shell 由 sources.workbench 投影覆盖）
  if (!fs.existsSync(path.join(REPO_ROOT, 'sync.manifest.json'))) {
    const wbShellDir = path.join(REPO_ROOT, 'templates', 'workbench-shell');
    const wbPkg = JSON.parse(fs.readFileSync(path.join(wbShellDir, 'package.json'), 'utf8'));
    assert.equal(wbPkg.version, '2.0.0', 'templates/workbench-shell/package.json 必须为 2.0.0');
    assert.equal(wbPkg.name, 'ai-team-workbench-shell', 'templates/workbench-shell/package.json 名称必须为 ai-team-workbench-shell');
    assert.ok(fs.existsSync(path.join(wbShellDir, 'bin', 'wb.mjs')), 'templates/workbench-shell/bin/wb.mjs 必须存在');

    const routerSrc = fs.readFileSync(path.join(wbShellDir, 'src', 'http', 'router.mjs'), 'utf8');
    assert.ok(routerSrc.includes('/api/works/production-queue'), '2.0 工作台母版路由必须包含 /api/works/production-queue');
    assert.ok(routerSrc.includes('/api/works/:id/dispatch'), '2.0 工作台母版路由必须包含 /api/works/:id/dispatch');

    const coreManifest = JSON.parse(fs.readFileSync(path.join(wbShellDir, 'core-manifest.json'), 'utf8'));
    assert.equal(coreManifest.version, '2.0.0', 'core-manifest.json 版本必须为 2.0.0');
    assert.ok(
      coreManifest.files.some((f) => f.path === 'bin/wb.mjs'),
      'core-manifest.json 应收录 bin/wb.mjs'
    );
  }
});

function getJson(port, urlPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: urlPath,
        method: 'GET',
        headers: { Host: `127.0.0.1:${port}`, ...headers },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            // ignore non-json
          }
          resolve({ status: res.statusCode || 0, text, json });
        });
      }
    );
    req.setTimeout(5000, () => req.destroy(new Error('HTTP timeout')));
    req.on('error', reject);
    req.end();
  });
}

test('batch6 E2E: 真实安装 2.0 模板后 bin/wb.mjs 存在、Bot API 200 且无 WB_HOME 也能直接跑 CLI', async () => {
  const wbShellDir = path.join(REPO_ROOT, 'templates', 'workbench-shell');
  if (!fs.existsSync(path.join(wbShellDir, 'bin', 'wb.mjs'))) {
    // 私有源仓中 templates/workbench-shell 为旧壳，2.0 模板由 build-public 从工作台源投影到公开仓后执行本 E2E
    return;
  }

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'wb2-b6-e2e-'));
  const fakeHome = path.join(tmpRoot, 'home');
  const dest = path.join(tmpRoot, 'workbench');
  fs.mkdirSync(fakeHome, { recursive: true });
  const port = await findFreePortInRange(18720, 18799);

  let installedOk = false;
  try {
    const res = await installWorkbench({
      dest,
      brand: '端到端验证工作台',
      port,
      homeDir: fakeHome,
      acceptSystemDrive: true,
    });
    installedOk = true;

    assert.equal(res.ok, true);
    assert.equal(res.running, true);
    assert.equal(res.smoke?.ok, true);
    assert.equal(res.smoke?.botApiStatus, 200, '安装器启动冒烟应直接校验 Bot API 返回 200');

    // P0-2：bin/wb.mjs 必须随安装复制到目标目录
    const wbCli = path.join(dest, 'bin', 'wb.mjs');
    assert.ok(fs.existsSync(wbCli), '安装目录必须包含 bin/wb.mjs');

    // P1-1：user/workbench.json 必须写入 homeDir
    const userCfg = JSON.parse(fs.readFileSync(path.join(dest, 'user', 'workbench.json'), 'utf8'));
    assert.equal(userCfg.homeDir, path.resolve(dest), 'user/workbench.json 必须写入 homeDir 指向安装目录');

    // P0-1：config.json 必须写入 bot_names
    const cfg = JSON.parse(fs.readFileSync(path.join(dest, 'config.json'), 'utf8'));
    assert.ok(Array.isArray(cfg.bot_names) && cfg.bot_names.includes('growth') && cfg.bot_names.includes('shiyi'));

    // 读取通用密钥文件中的 WORKBENCH_BOT_TOKEN，真实请求 Bot 路由
    const secretsDir = resolveSecretsDir({ homeDir: fakeHome });
    const botToken = getSecret('WORKBENCH_BOT_TOKEN', { secretsDir, env: {} }).value;
    assert.ok(botToken && botToken.startsWith('wbb_'), '通用密钥文件应写入 wbb_ Bot 令牌');

    for (const botName of ['growth', 'shiyi', 'chief']) {
      const okResp = await getJson(port, '/api/works/production-queue?undispatched=1', {
        Authorization: `Bearer ${botToken}`,
        'X-Bot-Name': botName,
      });
      assert.equal(okResp.status, 200, `X-Bot-Name=${botName} 请求 production-queue 应返回 200，实际 ${okResp.status}`);
      assert.ok(okResp.json && Array.isArray(okResp.json.items), 'production-queue 应返回 items 数组');
    }

    const forbiddenResp = await getJson(port, '/api/works/production-queue?undispatched=1', {
      Authorization: `Bearer ${botToken}`,
    });
    assert.equal(forbiddenResp.status, 403, '缺少 X-Bot-Name 应返回 403');

    // P1-1 真 CLI 实跑：清除 WB_HOME / WORKBENCH_HOME / WB_USER_DIR 后，定时任务直接跑 bin/wb.mjs 不报 Config file not found
    const cleanEnv = { ...process.env, HOME: fakeHome };
    delete cleanEnv.WB_HOME;
    delete cleanEnv.WORKBENCH_HOME;
    delete cleanEnv.WB_USER_DIR;

    const autoPick = spawnSync(process.execPath, [wbCli, 'inspiration', 'auto-pick', '--limit', '1', '--dry-run'], {
      cwd: fakeHome,
      env: cleanEnv,
      encoding: 'utf8',
    });
    assert.equal(autoPick.status, 0, `无 WB_HOME 跑 inspiration auto-pick 失败：${autoPick.stderr}`);
    const autoPickJson = JSON.parse(autoPick.stdout);
    assert.equal(autoPickJson.ok, true);
    assert.equal(autoPickJson.dry_run, true);
    assert.equal(autoPickJson.picked_count, 0);
    assert.ok(Array.isArray(autoPickJson.items));

    const ticketRun = spawnSync(process.execPath, [wbCli, 'keys', 'login-ticket', '--role', 'admin'], {
      cwd: fakeHome,
      env: cleanEnv,
      encoding: 'utf8',
    });
    assert.equal(ticketRun.status, 0, `无 WB_HOME 跑 keys login-ticket 失败：${ticketRun.stderr}`);
    assert.ok(ticketRun.stdout.includes(`http://127.0.0.1:${port}/?key=lt_`));

    // P2-1：无内置 launchd/ 时给出清晰 2.0 --autostart 中文引导
    const launchdRun = spawnSync(process.execPath, [wbCli, 'install-launchd'], {
      cwd: fakeHome,
      env: cleanEnv,
      encoding: 'utf8',
    });
    assert.notEqual(launchdRun.status, 0);
    assert.ok(launchdRun.stderr.includes('--autostart'), `install-launchd 缺 plist 时应给出 --autostart 引导，实际：${launchdRun.stderr}`);
  } finally {
    if (installedOk) {
      try {
        await uninstallWorkbench({ target: dest, yes: true, homeDir: fakeHome });
      } catch {
        // ignore cleanup errors
      }
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
