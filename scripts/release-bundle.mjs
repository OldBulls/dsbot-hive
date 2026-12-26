#!/usr/bin/env node
/**
 * dsbot-hive: 发版前 6 道自动门禁与打包脚本
 * 用法：
 *   node scripts/release-bundle.mjs --check                  仅跑 6 道门禁，绝不改写 dist/
 *   node scripts/release-bundle.mjs --sync-from <dir>        从本机工作台同步通用小资产并校验
 *   node scripts/release-bundle.mjs                          跑完 6 道门禁后打包 dist/dsbot-hive-v<ver>.tar.gz + .sha256
 */
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import {checkRenderChain,requireReleaseRender,testEnv} from './lib/render-policy.mjs';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const WORKBENCH_SHELL_DIR = path.join(REPO_ROOT, 'templates', 'workbench-shell');
const WORKBENCH_DEMO_DIR = path.join(REPO_ROOT, 'templates', 'workbench-demo');

const MAX_REF_LINES = 150;
const FORBIDDEN_BUNDLE_EXTS = new Set(['.zip', '.crx', '.dmg', '.xpi']);
const INTERNAL_BANNED_REGEXES = [
  { id: 'internal-brand-1', regex: new RegExp('\\b' + ['Con', 'cat'].join('') + '\\b') },
  { id: 'internal-plugin-1', regex: new RegExp(['dsh-cost-', 'meter'].join(''), 'i') },
];

function parseArgs(argv) {
  const opts = { checkOnly: false, syncFrom: '' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--check') opts.checkOnly = true;
    else if (argv[i] === '--sync-from') opts.syncFrom = path.resolve(argv[++i] || '');
  }
  return opts;
}

function syncFromWorkbench(srcRoot) {
  if (!srcRoot || !fs.existsSync(srcRoot)) {
    throw new Error(`--sync-from 源目录不存在：${srcRoot}`);
  }
  const syncPairs = [
    ['public/icons/chevron-down.svg', 'public/icons/chevron-down.svg'],
  ];
  const synced = [];
  for (const [relSrc, relDst] of syncPairs) {
    const absSrc = path.join(srcRoot, relSrc);
    const absDst = path.join(WORKBENCH_SHELL_DIR, relDst);
    if (!fs.existsSync(absSrc)) continue;
    const raw = fs.readFileSync(absSrc, 'utf8');
    if (/https?:\/\//i.test(raw) || /<script/i.test(raw)) {
      throw new Error(`同步资产包含禁用外链或脚本：${relSrc}`);
    }
    fs.mkdirSync(path.dirname(absDst), { recursive: true });
    fs.writeFileSync(absDst, raw, 'utf8');
    synced.push(relDst);
  }
  return synced;
}

// 门禁 1：所有 references/*.md 行数 <= 150
function checkRefLineLimits() {
  const refDir = path.join(REPO_ROOT, 'references');
  const files = fs
    .readdirSync(refDir)
    .filter((f) => f.endsWith('.md'))
    .sort();
  const details = [];
  const overLimit = [];
  for (const name of files) {
    const content = fs.readFileSync(path.join(refDir, name), 'utf8');
    const lines = content === '' ? 0 : content.replace(/\r?\n$/, '').split(/\r?\n/).length;
    details.push({ file: name, lines });
    if (lines > MAX_REF_LINES) {
      overLimit.push({ file: name, lines, limit: MAX_REF_LINES });
    }
  }
  return {
    ok: overLimit.length === 0 && files.length > 0,
    totalRefs: files.length,
    maxAllowed: MAX_REF_LINES,
    overLimit,
  };
}

// 门禁 2：全量脱敏扫描（hitCount === 0）
function checkSanitizeScan() {
  const scanScript = path.join(REPO_ROOT, 'scripts', 'sanitize-scan.mjs');
  const proc = spawnSync(process.execPath, [scanScript, '--root', REPO_ROOT], {
    encoding: 'utf8',
  });
  let parsed = null;
  try {
    parsed = JSON.parse(proc.stdout || '{}');
  } catch {
    return { ok: false, error: `sanitize-scan 输出非 JSON：${proc.stderr || proc.stdout}` };
  }
  const skipped = parsed.skippedNonTextFiles || [];
  const pngNotes = skipped.filter((f) => f.endsWith('.png'));
  const mediaNotes = skipped.filter((f) => /\.(png|gif|jpe?g|webp|mp4|mov)$/i.test(f));
  return {
    ok: proc.status === 0 && parsed.hitCount === 0,
    filesScanned: parsed.filesScanned || 0,
    hitCount: parsed.hitCount ?? -1,
    findings: parsed.findings || [],
    skippedNonTextFiles: skipped,
    pngNote:
      pngNotes.length > 0
        ? `跳过 ${pngNotes.length} 份 PNG（若为脚本纯几何生成、无文字无元数据，可视为安全）`
        : '无 PNG 跳过文件',
    // 截图与录屏无法被文本扫描覆盖：必须列出来提醒人工目视确认，禁止让 hitCount: 0 造成“全绿”错觉
    mediaNeedsHumanReview: mediaNotes,
    mediaReviewWarning:
      mediaNotes.length > 0
        ? `⚠️ 有 ${mediaNotes.length} 份图片/录屏未被自动扫描（文本脱敏对其无效）：交付前必须人工逐张/逐帧确认——无真实姓名、无真实运营数据、无内部模块名、无密钥与路径；确认后在提交说明里注明。`
        : '无图片/录屏需要人工复核',
  };
}

function countBareHoverInCss(cssText) {
  // 去除 CSS 注释
  const cleaned = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0;
  let hoverMediaDepths = [];
  let buf = '';
  let bareHoverCount = 0;
  let scopedHoverCount = 0;
  const bareSelectors = [];

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === '{') {
      const header = buf.trim();
      buf = '';
      const isHoverMedia =
        /^@media\b/i.test(header) &&
        /hover\s*:\s*hover/i.test(header);
      if (isHoverMedia) {
        hoverMediaDepths.push(depth);
      } else if (/:hover\b/i.test(header)) {
        if (hoverMediaDepths.length > 0) {
          scopedHoverCount++;
        } else {
          bareHoverCount++;
          bareSelectors.push(header.slice(0, 80));
        }
      }
      depth++;
    } else if (ch === '}') {
      buf = '';
      depth = Math.max(0, depth - 1);
      while (hoverMediaDepths.length > 0 && hoverMediaDepths[hoverMediaDepths.length - 1] >= depth) {
        hoverMediaDepths.pop();
      }
    } else if (ch === ';') {
      buf = '';
    } else {
      buf += ch;
    }
  }
  return { bareHoverCount, scopedHoverCount, bareSelectors };
}

// 门禁 3：templates/workbench-shell/ 与 templates/workbench-demo/ 前端红线检查
function checkWorkbenchRedlines() {
  const issues = [];
  const checkExts = new Set(['.html', '.css', '.js', '.mjs', '.svg', '.webmanifest', '.json']);
  let filesChecked = 0;
  let bareHoverTotal = 0;
  let scopedHoverTotal = 0;

  function walk(dir, rootDir = WORKBENCH_SHELL_DIR) {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.name === 'node_modules' || ent.name === '.DS_Store') continue;
      const full = path.join(dir, ent.name);
      const rel = path.relative(rootDir, full);
      if (ent.isDirectory()) {
        walk(full, rootDir);
      } else if (ent.isFile()) {
        const ext = path.extname(ent.name).toLowerCase();
        if (FORBIDDEN_BUNDLE_EXTS.has(ext)) {
          issues.push({ file: rel, rule: 'forbidden-binary', detail: `禁止打包扩展二进制：${ext}` });
          continue;
        }
        if (!checkExts.has(ext)) continue;
        filesChecked++;
        const text = fs.readFileSync(full, 'utf8');
        const isPublic = rel.startsWith(`public${path.sep}`) || rel.startsWith('public/');
        const isFrontendAsset = isPublic || rootDir === WORKBENCH_DEMO_DIR;

        if (isFrontendAsset && /\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b/.test(text)) {
          issues.push({ file: rel, rule: 'no-innerHTML', detail: '命中禁用 DOM HTML 字符串写入 API' });
        }
        if (isFrontendAsset && /\.style\./.test(text)) {
          issues.push({ file: rel, rule: 'no-dot-style', detail: '命中禁用 .style. 写入' });
        }
        if (isFrontendAsset && (ext === '.html' || ext === '.js' || ext === '.mjs')) {
          if (/\bstyle\s*=/.test(text)) {
            issues.push({ file: rel, rule: 'no-inline-style', detail: '命中静态 style= 属性' });
          }
        }
        if (isFrontendAsset && ext !== '.svg' && /https?:\/\//i.test(text)) {
          issues.push({ file: rel, rule: 'no-external-cdn', detail: '前端资产命中外部 URL' });
        }
        for (const banned of INTERNAL_BANNED_REGEXES) {
          if (banned.regex.test(text)) {
            issues.push({ file: rel, rule: 'no-internal-term', detail: `命中内部禁用词 (${banned.id})` });
          }
        }
        if (ext === '.css') {
          const hoverRes = countBareHoverInCss(text);
          bareHoverTotal += hoverRes.bareHoverCount;
          scopedHoverTotal += hoverRes.scopedHoverCount;
          if (hoverRes.bareHoverCount > 0) {
            issues.push({
              file: rel,
              rule: 'no-bare-hover',
              detail: `发现 ${hoverRes.bareHoverCount} 条顶层裸露 :hover（${hoverRes.bareSelectors.join(', ')}）`,
            });
          }
        }
      }
    }
  }

  if (!fs.existsSync(WORKBENCH_SHELL_DIR)) {
    issues.push({ file: 'templates/workbench-shell', rule: 'missing-dir', detail: '缺少母版目录' });
  } else {
    walk(WORKBENCH_SHELL_DIR);
  }
  if (!fs.existsSync(WORKBENCH_DEMO_DIR)) {
    issues.push({ file: 'templates/workbench-demo', rule: 'missing-dir', detail: '缺少静态演示目录' });
  } else {
    walk(WORKBENCH_DEMO_DIR, WORKBENCH_DEMO_DIR);
  }

  return {
    ok: issues.length === 0 && filesChecked > 0,
    filesChecked,
    bareHover: bareHoverTotal,
    scopedHover: scopedHoverTotal,
    issues,
  };
}

// 门禁 4：versions.manifest.json 合法性与模板清单校验
function checkManifestValidation() {
  const manifestPath = path.join(REPO_ROOT, 'versions.manifest.json');
  const errors = [];
  let manifest = null;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    return { ok: false, errors: [`无法解析 versions.manifest.json: ${err.message}`] };
  }

  if (!manifest.skillVersion || typeof manifest.skillVersion !== 'string') {
    errors.push('缺少合法 skillVersion');
  }
  if (!manifest.components?.dsBot?.verified) {
    errors.push('缺少 components.dsBot.verified');
  }
  const wc = manifest.webClipper;
  if (!wc) {
    errors.push('缺少 webClipper 配置');
  } else {
    for (const key of ['officialLanding', 'edgeStoreUrl', 'chromeStoreUrl']) {
      if (!String(wc[key] || '').startsWith('https://')) {
        errors.push(`webClipper.${key} 必须为 https:// 地址`);
      }
    }
    const rel = wc.offlineRelease;
    if (!rel) {
      errors.push('缺少 webClipper.offlineRelease');
    } else {
      if (!/^[a-f0-9]{64}$/.test(String(rel.sha256 || ''))) {
        errors.push('webClipper.offlineRelease.sha256 必须为 64 位小写十六进制');
      }
      if (!String(rel.downloadUrl || '').includes(String(rel.version || ''))) {
        errors.push('webClipper.offlineRelease.downloadUrl 与 version 不匹配');
      }
      if (rel.bundledInSkill !== false) {
        errors.push('webClipper.offlineRelease.bundledInSkill 必须为 false');
      }
      if (!Number.isInteger(rel.bytes) || rel.bytes <= 0) {
        errors.push('webClipper.offlineRelease.bytes 必须为正整数');
      }
    }
  }

  const requiredEngineeringTemplates = [
    ['workbenchShell', 'templates/workbench-shell/src/server.mjs'],
    ['workbenchDemo', 'templates/workbench-demo/index.html'],
    ['automationRecipes', 'templates/automation-recipes/01-daily-inbox-digest.json'],
    ['autostart', 'templates/autostart/macos-launchagent.plist.tmpl'],
    ['kbEngineConfig', 'templates/kb-engine-config.example.yaml'],
    ['posterStarter', 'templates/poster-starter/render-2x.mjs'],
    ['webClipperDefault', 'templates/web-clipper-default.json'],
    ['vaultSkeleton', 'templates/vault-skeleton'],
  ];

  if (!manifest.templateVersions || typeof manifest.templateVersions !== 'object') {
    errors.push('缺少 templateVersions');
  } else {
    for (const [k, relPath] of requiredEngineeringTemplates) {
      if (!manifest.templateVersions[k]) {
        errors.push(`templateVersions 缺少 ${k}`);
      }
      if (!fs.existsSync(path.join(REPO_ROOT, relPath))) {
        errors.push(`缺失对应模板文件或目录：${relPath}`);
      }
    }
  }

  // 校验 5 份 automation-recipes JSON 合法性
  const recipeDir = path.join(REPO_ROOT, 'templates', 'automation-recipes');
  if (fs.existsSync(recipeDir)) {
    const jsonFiles = fs.readdirSync(recipeDir).filter((f) => f.endsWith('.json'));
    if (jsonFiles.length < 5) {
      errors.push(`automation-recipes JSON 数量不足 5 份（当前 ${jsonFiles.length}）`);
    }
    for (const f of jsonFiles) {
      try {
        JSON.parse(fs.readFileSync(path.join(recipeDir, f), 'utf8'));
      } catch (e) {
        errors.push(`配方 JSON 解析失败 ${f}: ${e.message}`);
      }
    }
  }

  // 校验视频组件库 55×10 键 recommendProfile + 43 项文件 SHA-256 + 4 项共享 helper SHA-256 与 157 镜头卡索引
  const vcDir = path.join(REPO_ROOT, 'templates', 'video-components');
  const showcase = spawnSync(process.execPath, [path.join(REPO_ROOT, 'scripts', 'video-showcase.mjs'), '--check'],
    { encoding: 'utf8', windowsHide: true });
  if (showcase.status !== 0) errors.push('展厅文件或媒体摘要异常，请核对预览清单与文件。');
  const buildShotScript = path.join(REPO_ROOT, 'scripts', 'build-shot-index.mjs');
  if (fs.existsSync(path.join(vcDir, 'catalog.json')) && fs.existsSync(buildShotScript)) {
    const vcVerify = spawnSync(
      process.execPath,
      [buildShotScript, '--verify', '--verify-catalog', '--catalog-preset', 'hive-55', '--vc-dir', vcDir, '--json'],
      { encoding: 'utf8', windowsHide: true }
    );
    if (vcVerify.status !== 0) {
      errors.push(`视频组件库 55/157 校验未通过：${(vcVerify.stderr || vcVerify.stdout || '').trim()}`);
    } else {
      try {
        const vp = JSON.parse(vcVerify.stdout || '{}');
        if (
          !vp.ok ||
          vp.catalog?.version !== '0.8.0' ||
          vp.catalog?.componentCount !== 55 ||
          vp.catalog?.shaVerifiedCount !== 43 ||
          vp.catalog?.helperShaVerifiedCount !== 4 ||
          vp.itemCount !== 157
        ) {
          errors.push(
            `视频组件库硬计数校验失败（预期 55 组件 / 43 SHA / 4 共享 helper SHA / 157 镜头卡，实际 ${vp.catalog?.componentCount}/${vp.catalog?.shaVerifiedCount}/${vp.catalog?.helperShaVerifiedCount}/${vp.itemCount}）`
          );
        }
      } catch (e) {
        errors.push(`无法解析 build-shot-index --json 输出：${e.message}`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    skillVersion: manifest?.skillVersion || '',
    templateCount: Object.keys(manifest?.templateVersions || {}).length,
    errors,
  };
}

function rawHttpGet(port, reqPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method: 'GET',
        path: reqPath,
        headers: {
          Host: `127.0.0.1:${port}`,
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    req.on('error', reject);
    req.setTimeout(5000, () => {
      req.destroy(new Error(`请求超时: ${reqPath}`));
    });
    req.end();
  });
}

function pickFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

// 门禁 5：随机空闲端口启动 workbench-shell 实机冒烟测试（兼容 1.x 与 2.0）
async function checkWorkbenchSmokeTest() {
  try { checkRenderChain(WORKBENCH_SHELL_DIR,true); }
  catch (e) { return {ok:false,error:e.message}; }
  const serverEntry = path.join(WORKBENCH_SHELL_DIR, 'src', 'server.mjs');
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-release-smoke-'));
  const port = await pickFreePort();
  const child = spawn(process.execPath, [serverEntry], {
    cwd: WORKBENCH_SHELL_DIR,
    env: {
      ...testEnv(tmpHome,{}),
      HOST: '127.0.0.1',
      PORT: String(port),
      WB_TEST_PORT: String(port),
      WB_HOME: tmpHome,
      WB_ALLOW_DEFAULT_CONFIG: '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const checks = [];
  const errors = [];
  let stderrBuf = '';
  child.stderr.on('data', (chunk) => {
    stderrBuf += chunk.toString('utf8');
  });

  try {
    const deadline = Date.now() + 8000;
    let ready = false;
    while (Date.now() < deadline) {
      if (child.exitCode !== null) {
        throw new Error(`workbench-shell 提前退出 (code=${child.exitCode}): ${stderrBuf}`);
      }
      try {
        const probe = await rawHttpGet(port, '/api/health');
        if (probe.status === 200) {
          ready = true;
          break;
        }
      } catch {
        // retry
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    if (!ready) {
      throw new Error(`workbench-shell 启动超时: ${stderrBuf}`);
    }

    const rHealth = await rawHttpGet(port, '/api/health');
    const okHealth = rHealth.status === 200;
    checks.push({ path: '/api/health', status: rHealth.status, ok: okHealth });
    if (!okHealth) errors.push(`/api/health 校验失败 (${rHealth.status})`);

    const rIndex = await rawHttpGet(port, '/');
    const etag = rIndex.headers.etag || '';
    const cc = String(rIndex.headers['cache-control'] || '');
    const indexOk = rIndex.status === 200 && cc.includes('no-cache') && /^"[a-f0-9]{16,}"$/.test(etag);
    checks.push({ path: '/', status: rIndex.status, cacheControl: cc, etag, ok: indexOk });
    if (!indexOk) errors.push(`GET / 未满足 200 + no-cache + 强 ETag`);

    const r304 = await rawHttpGet(port, '/', { 'If-None-Match': etag });
    const ok304 = r304.status === 304;
    checks.push({ path: '/ (If-None-Match)', status: r304.status, ok: ok304 });
    if (!ok304) errors.push(`GET / If-None-Match 预期 304，实测 ${r304.status}`);

    const rManifest = await rawHttpGet(port, '/manifest.webmanifest');
    const okManifest =
      rManifest.status === 200 && String(rManifest.headers['content-type'] || '').includes('application/manifest+json');
    checks.push({ path: '/manifest.webmanifest', status: rManifest.status, ok: okManifest });
    if (!okManifest) errors.push(`/manifest.webmanifest 校验失败 (${rManifest.status})`);

    const rSw = await rawHttpGet(port, '/sw.js');
    const okSw =
      rSw.status === 200 && String(rSw.headers['content-type'] || '').includes('application/javascript');
    checks.push({ path: '/sw.js', status: rSw.status, ok: okSw });
    if (!okSw) errors.push(`/sw.js 校验失败 (${rSw.status})`);

    const rIcon = await rawHttpGet(port, '/icons/chevron-down.svg');
    const okIcon =
      rIcon.status === 200 && String(rIcon.headers['content-type'] || '').includes('image/svg+xml');
    checks.push({ path: '/icons/chevron-down.svg', status: rIcon.status, ok: okIcon });
    if (!okIcon) errors.push(`/icons/chevron-down.svg 校验失败 (${rIcon.status})`);

    const rPubCfg = await rawHttpGet(port, '/api/config/public');
    let pubCfgJson = null;
    try {
      pubCfgJson = JSON.parse(rPubCfg.body);
    } catch {
      pubCfgJson = null;
    }
    const okPubCfg = rPubCfg.status === 200 && pubCfgJson && typeof pubCfgJson === 'object';
    checks.push({ path: '/api/config/public', status: rPubCfg.status, ok: okPubCfg });
    if (!okPubCfg) errors.push(`/api/config/public 校验失败 (${rPubCfg.status})`);

    const rTrav = await rawHttpGet(port, '/icons/..%2f..%2fpackage.json');
    const okTrav = rTrav.status === 404 || rTrav.status === 400;
    checks.push({ path: '/icons/..%2f..%2fpackage.json', status: rTrav.status, ok: okTrav });
    if (!okTrav) errors.push(`路径穿越预期 404/400，实测 ${rTrav.status}`);
  } catch (err) {
    errors.push(String(err?.message || err));
  } finally {
    if (child.exitCode === null && !child.killed) {
      child.kill('SIGTERM');
      await new Promise((resolve) => {
        const killTimer = setTimeout(() => {
          if (child.exitCode === null) child.kill('SIGKILL');
          resolve();
        }, 2500);
        child.once('exit', () => {
          clearTimeout(killTimer);
          resolve();
        });
      });
    }
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }

  return {
    ok: errors.length === 0,
    checks,
    errors,
  };
}

function createReleaseTarball(skillVersion) {
  const distDir = path.join(REPO_ROOT, 'dist');
  fs.mkdirSync(distDir, { recursive: true });
  const archiveName = `dsbot-hive-v${skillVersion}.tar.gz`;
  const archivePath = path.join(distDir, archiveName);
  const shaPath = `${archivePath}.sha256`;

  const excludes = [
    '--exclude=./dist',
    '--exclude=./.git',
    '--exclude=./node_modules',
    '--exclude=.DS_Store',
    '--exclude=*.zip',
    '--exclude=*.crx',
    '--exclude=*.dmg',
    '--exclude=*.xpi',
  ];

  const tarProc = spawnSync('tar', ['-czf', archivePath, ...excludes, '-C', REPO_ROOT, '.'], {
    encoding: 'utf8',
  });
  if (tarProc.status !== 0) {
    throw new Error(`tar 打包失败：${tarProc.stderr || tarProc.stdout}`);
  }

  const hash = crypto.createHash('sha256').update(fs.readFileSync(archivePath)).digest('hex');
  fs.writeFileSync(shaPath, `${hash}  ${archiveName}\n`, 'utf8');
  return {
    archivePath,
    shaPath,
    sha256: hash,
    bytes: fs.statSync(archivePath).size,
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const syncedFiles = opts.syncFrom ? syncFromWorkbench(opts.syncFrom) : [];

  const gates = {
    refLineLimits: checkRefLineLimits(),
    sanitizeScan: checkSanitizeScan(),
    workbenchRedlines: checkWorkbenchRedlines(),
    manifestValidation: checkManifestValidation(),
    workbenchSmokeTest: await checkWorkbenchSmokeTest(),
  };

  try {
    // 前置检查有失败时不启动渲染，也不可能通过发行验收。
    if (Object.values(gates).some(g => !g.ok)) throw Error('前置检查失败，真实渲染未验。');
    gates.coverRender = requireReleaseRender(WORKBENCH_SHELL_DIR);
  } catch (e) {
    gates.coverRender = {ok:false, error:e.message};
  }
  const failures = Object.entries(gates)
    .filter(([, res]) => !res.ok)
    .map(([name]) => name);

  const report = {
    mode: opts.checkOnly ? 'check-only' : 'bundle',
    syncedFiles,
    gates,
    failures,
    ok: failures.length === 0,
  };

  if (!opts.checkOnly && report.ok) {
    report.bundle = createReleaseTarball(gates.manifestValidation.skillVersion);
  }

  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
