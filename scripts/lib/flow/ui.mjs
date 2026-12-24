/**
 * flow/ui — ego-browser 只读 / 生成 UI 驱动（设计 R7 §4.3 / §6.7）
 *
 * 每个方法 = 一个 `ego-browser nodejs` 轮次（同一个 task space 的 page 状态跨轮保留）。
 * 所有脚本都先读 input JSON、写 output JSON；CLI 只读 output 文件，不解析 stdout。
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { FlowError } from './errors.mjs';
import { isoNow, paths, readConfig } from './store.mjs';
import { ALLOWED_HOSTS_FALLBACK, DANGER_RE_SOURCE } from './guard.mjs';

const EGO_TIMEOUT_MS = 120000;

function resolveBin(name) {
  const bin = String(name || process.env.FLOW_EGO_BIN || 'ego-browser').trim() || 'ego-browser';
  const hasSep = /[\\/]/.test(bin) || path.isAbsolute(bin);
  if (hasSep) {
    if (!fs.existsSync(bin)) {
      throw new FlowError('FLOW_UNAVAILABLE', `本机没有 ego-browser（路径不存在：${bin}）`);
    }
    if (process.platform !== 'win32' || /\.exe$/i.test(bin)) return { cmd: bin, shell: false };
    return { cmd: bin, shell: true };
  }
  const resolved = commandExists(bin);
  if (!resolved) {
    throw new FlowError('FLOW_UNAVAILABLE', '本机没有 ego-browser（ego-lite）');
  }
  if (process.platform !== 'win32' || /\.exe$/i.test(resolved)) return { cmd: resolved, shell: false };
  return { cmd: resolved, shell: true };
}

function commandExists(name) {
  const whichCmd = process.platform === 'win32' ? 'where' : 'which';
  const r = spawnSync(whichCmd, [name], { encoding: 'utf8', timeout: 5000 });
  if (r.status === 0 && (r.stdout || '').trim()) {
    return (r.stdout || '').trim().split(/\r?\n/)[0].trim();
  }
  return null;
}

/** 纯只读、零副作用环境探测：不启动浏览器、不写文件、未开通不阻断主流程 */
export function probeFlowEnvironment(home) {
  const egoPath = commandExists('ego-browser');
  const ffmpegPath = commandExists('ffmpeg');
  const ffprobePath = commandExists('ffprobe');
  const p = paths(home);
  const hasConfig = fs.existsSync(p.config);
  const hasCapabilities = fs.existsSync(p.capabilities);
  let caps = null;
  if (hasCapabilities) {
    try { caps = JSON.parse(fs.readFileSync(p.capabilities, 'utf8')); } catch { caps = null; }
  }
  const available = Boolean(egoPath && ffmpegPath && ffprobePath);
  return {
    ok: true,
    optional: true,
    available,
    platform: process.platform,
    home,
    tools: {
      egoBrowser: { installed: Boolean(egoPath), path: egoPath },
      ffmpeg: { installed: Boolean(ffmpegPath), path: ffmpegPath },
      ffprobe: { installed: Boolean(ffprobePath), path: ffprobePath },
    },
    state: {
      hasConfig,
      hasCapabilities,
      loggedIn: caps ? Boolean(caps.loggedIn) : null,
      planTier: caps?.planTier || null,
    },
    hint: available
      ? '环境就绪。Google Flow 为按需可选能力，首次使用前请运行 flow-media.mjs doctor 核对登录与额度。'
      : 'Google Flow 为按需可选能力（未装 ego-lite/ffmpeg 或未开通账号绝不阻断底座与纯本地视频制作）。',
  };
}

/**
 * 通过 stdin 向 `ego-browser nodejs` 管道送入脚本（官方支持最高 64 MiB）。
 * 命令行仅含 `ego-browser nodejs`，彻底规避 Windows cmd.exe 8,191 字符上限与 `%VAR%` 展开风险。
 */
export function runEgoScript(script, { timeoutMs = EGO_TIMEOUT_MS, egoBin = null } = {}) {
  const { cmd, shell } = resolveBin(egoBin || 'ego-browser');
  const payload = String(script ?? '');
  const opts = { input: payload, encoding: 'utf8', shell, timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024 };
  const r = shell
    ? spawnSync(`${/\s/.test(cmd) && !/^".*"$/.test(cmd) ? `"${cmd}"` : cmd} nodejs`, [], opts)
    : spawnSync(cmd, ['nodejs'], opts);
  if (
    (r.error && r.error.code === 'ENOENT') ||
    (process.platform === 'win32' && (r.status === 9009 || /is not recognized as an internal or external command|不是内部或外部命令/.test(String(r.stderr || ''))))
  ) {
    throw new FlowError('FLOW_UNAVAILABLE', '本机没有 ego-browser（ego-lite）');
  }
  return r;
}

function readOut(outPath) {
  if (!fs.existsSync(outPath)) return null;
  try { return JSON.parse(fs.readFileSync(outPath, 'utf8')); } catch { return null; }
}

/** 公共脚本头：读 input、建/取 task space、page、写 out */
const PRELUDE = `
const fs = await import('node:fs');
const input = JSON.parse(fs.readFileSync(INPUT_PATH, 'utf8'));
const out = { ok: false };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const guard = input.guard || { allowedHosts: [], dangerRe: '(upgrade|subscribe|share|delete)' };
function unsafeText(t) {
  return new RegExp(guard.dangerRe, 'i').test(String(t || '').replace(/\\s+/g, ' '));
}
function assertSafe(t) {
  if (unsafeText(t)) {
    const e = new Error('命中危险点击词：' + String(t).slice(0, 80));
    e.code = 'FLOW_UI_MISMATCH';
    throw e;
  }
}
function assertHost(u) {
  let h = '';
  try { h = new URL(String(u)).hostname.toLowerCase(); } catch (e) { h = ''; }
  const ok = h && (guard.allowedHosts || []).some((a) => h === String(a).toLowerCase() || h.endsWith('.' + String(a).toLowerCase()));
  if (!ok) {
    const e = new Error('域名不在白名单：' + (h || String(u)));
    e.code = 'FLOW_UNAVAILABLE';
    throw e;
  }
}
function assertControl() {
  const own = task && task.ownership;
  if (own && own !== 'agent') {
    const e = new Error('用户正在操作浏览器（ownership=' + own + '），自动让路');
    e.code = 'FLOW_BUSY';
    throw e;
  }
}
async function clickLabel(label) {
  let info = null;
  for (let i = 0; i < 24; i += 1) {
    info = await page.evaluate((l) => {
      const els = [...document.querySelectorAll('button,[role=button]')];
      const el = els.find((e) => (e.getAttribute('aria-label') || '') === l);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (r.width < 1) return null;
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), text: (el.getAttribute('aria-label') || '') + ' ' + (el.innerText || '') };
    }, label);
    if (info) break;
    await sleep(500);
  }
  if (!info) {
    const e = new Error('找不到可见控件：' + label + '（等待 12s）');
    e.code = 'FLOW_UI_MISMATCH';
    throw e;
  }
  assertSafe(info.text);
  await page.mouse.click(info.x, info.y, { label: 'click ' + label });
}
async function assertSafePoint(x, y) {
  const txt = await page.evaluate((pt) => {
    const el = document.elementFromPoint(pt.x, pt.y);
    if (!el) return '';
    const near = el.closest && el.closest('[aria-label]');
    return [
      el.getAttribute && el.getAttribute('aria-label'),
      el.getAttribute && el.getAttribute('title'),
      (el.innerText || '').slice(0, 80),
      near && near.getAttribute ? near.getAttribute('aria-label') : '',
    ].filter(Boolean).join(' ');
  }, { x, y });
  assertSafe(txt);
}
async function gotoSafe(url) {
  try {
    await page.goto(url);
  } catch (e) {
    let wantOrigin = '';
    let curOrigin = '';
    try { wantOrigin = new URL(String(url)).origin; } catch (e2) { wantOrigin = ''; }
    try { curOrigin = new URL(String(await page.url())).origin; } catch (e2) { curOrigin = ''; }
    if (!wantOrigin || wantOrigin !== curOrigin) throw e;
    out.gotoRetry = Number(out.gotoRetry || 0) + 1;
    await sleep(1500);
  }
}
async function waitFirstProject(maxTries = 24) {
  for (let i = 0; i < maxTries; i += 1) {
    const u = String(await page.url());
    if (u.includes('accounts.google.com')) return null;
    const proj = await page.evaluate(() => {
      const a = document.querySelector('a[aria-label^="Open project:"]');
      return a ? a.getAttribute('href') : null;
    });
    if (proj) return proj;
    await sleep(500);
  }
  return null;
}
let task;
try {
  task = await useTaskSpace(input.space);
} catch (e) {
  task = await createTaskSpace(input.space);
}
assertControl();
const page = task.page('p1');
`;

const POSTLUDE = `
try {
  out.__accountLabels = await page.evaluate(() => {
    const outLabels = [];
    const tierRe = /^(Ultra|Pro|Standard|Plus|Free)$/i;
    const leaves = [...document.querySelectorAll('*')].filter((e) => e.children.length === 0);
    for (const el of leaves) {
      const txt = (el.innerText || '').trim();
      if (!tierRe.test(txt)) continue;
      const box = el.closest && (el.closest('button,a,[role=button]') || el.parentElement);
      if (!box) continue;
      const lines = String(box.innerText || '').split(/\\n+/).map((s) => s.trim()).filter(Boolean);
      for (const line of lines) {
        if (tierRe.test(line)) continue;
        if (/^(settings|delete|add|tools|chats|all media|home|credits)$/i.test(line)) continue;
        if (line.length >= 2 && line.length <= 48) outLabels.push(line);
      }
    }
    return [...new Set(outLabels)].slice(0, 6);
  });
} catch (e) { /* 动态账号标签读取失败不影响主流程 */ }
if (!out.ok) {
  try {
    if (input.evidenceDir) {
      out.screenshot = await page.screenshot({ path: String(input.evidenceDir) + '/fail-' + Date.now() + '.png' });
    }
  } catch (e) { /* 截图失败不掩盖原错误 */ }
}
fs.writeFileSync(OUTPUT_PATH, JSON.stringify(out));
`;

export function wrapBody(body) {
  return [
    'const INPUT_PATH = ' + JSON.stringify('__INPUT__') + ';',
    'const OUTPUT_PATH = ' + JSON.stringify('__OUTPUT__') + ';',
    PRELUDE,
    'try {',
    body,
    '} catch (e) {',
    '  out.ok = false;',
    '  out.error = String((e && e.stack) || e);',
    '  out.errorName = e && e.name;',
    '  out.errorMessage = e && e.message;',
    '}',
    POSTLUDE,
  ].join('\n');
}

const REDACT_RULES = [
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[邮箱]'],
  [/(\n)([^\n|]{1,40})(\n(?:Ultra|Pro|Standard|Plus|Free)\n(?:delete|settings_2))/gi, '$1[账号]$3'],
  [/(\|\s*)([^|\n]{1,40}?)(\s+\|\s*(?:Ultra|Pro|Standard|Plus|Free)\s*\|\s*(?:delete|settings_2))/gi, '$1[账号]$3'],
];

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildExtraRedactRules(extraNames = []) {
  const rules = [];
  const seen = new Set();
  for (const raw of extraNames || []) {
    const name = String(raw || '').trim();
    if (!name || name.length < 2) continue;
    const candidates = [name];
    const parts = name.split(/\s+/).filter((p) => p.length >= 2);
    if (parts.length >= 2) {
      candidates.push(`${parts[0]} ${parts[1][0]}…`, `${parts[0]} ${parts[1][0]}...`);
      for (const p of parts) {
        if (p.length >= 3) candidates.push(p);
      }
    }
    for (const c of candidates) {
      const k = c.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      const esc = escapeRegExp(c);
      rules.push([new RegExp(/^[A-Za-z0-9]+$/.test(c) ? `\\b${esc}\\b` : esc, 'gi'), '[账号]']);
    }
  }
  return rules;
}

/** UI 输出文本脱敏：通用邮箱 + Flow 侧栏账号区结构 + 运行时动态抽取/配置的账号标签 */
export function redactText(text, extraNames = []) {
  let s = String(text ?? '');
  for (const [re, rep] of REDACT_RULES) s = s.replace(re, rep);
  for (const [re, rep] of buildExtraRedactRules(extraNames)) s = s.replace(re, rep);
  return s;
}

function redactDeep(v, extraNames = []) {
  if (typeof v === 'string') return redactText(v, extraNames);
  if (Array.isArray(v)) return v.map((x) => redactDeep(x, extraNames));
  if (v && typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v)) o[k] = redactDeep(v[k], extraNames);
    return o;
  }
  return v;
}

/** 证据截图脱敏：左侧账号栏整条涂黑 + 右上账号头像涂黑；失败必须删原图并抛错，禁止保留未脱敏截图 */
export function redactEvidence(pngPath, { ffmpegBin = 'ffmpeg' } = {}) {
  if (!pngPath || !fs.existsSync(pngPath)) return;
  const tmp = pngPath.replace(/\.png$/i, '.redacted.png');
  const vf = 'drawbox=x=0:y=0:w=300:h=ih:color=black:t=fill,drawbox=x=iw-220:y=0:w=220:h=120:color=black:t=fill';
  const cleanup = () => {
    try { if (fs.existsSync(tmp)) fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
    try { if (fs.existsSync(pngPath)) fs.rmSync(pngPath, { force: true }); } catch { /* ignore */ }
  };
  let r;
  try {
    r = spawnSync(ffmpegBin, ['-hide_banner', '-loglevel', 'error', '-y', '-i', pngPath, '-vf', vf, tmp], { encoding: 'utf8' });
  } catch (err) {
    cleanup();
    throw new FlowError('FLOW_REDACT_FAILED', `证据截图脱敏执行失败（已删除原图）：${err.message || err}`);
  }
  if (r.error || r.status !== 0 || !fs.existsSync(tmp) || fs.statSync(tmp).size === 0) {
    const detail = (r.error && r.error.message) || (r.stderr || '').trim() || `exit=${r.status}`;
    cleanup();
    throw new FlowError('FLOW_REDACT_FAILED', `证据截图脱敏失败（已删除未脱敏原图）：${detail}`);
  }
  fs.renameSync(tmp, pngPath);
}

function invoke(home, tag, body, input, { timeoutMs = EGO_TIMEOUT_MS, egoBin = null } = {}) {
  const dir = paths(home).runs;
  fs.mkdirSync(dir, { recursive: true });
  const stamp = `${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const inPath = path.join(dir, `ui-${tag}-${stamp}.in.json`);
  const outPath = path.join(dir, `ui-${tag}-${stamp}.out.json`);
  const cfg = readConfig(home);
  const allowedHosts = (cfg.ui && Array.isArray(cfg.ui.allowedHosts) && cfg.ui.allowedHosts.length) ? cfg.ui.allowedHosts : ALLOWED_HOSTS_FALLBACK;
  const fullInput = { ...input, guard: { allowedHosts, dangerRe: DANGER_RE_SOURCE } };
  fs.writeFileSync(inPath, JSON.stringify(fullInput, null, 2));
  let script = wrapBody(body);
  script = script
    .replace('"__INPUT__"', () => JSON.stringify(inPath))
    .replace('"__OUTPUT__"', () => JSON.stringify(outPath));
  if (process.env.FLOW_UI_DUMP) fs.writeFileSync(path.join(dir, `ui-${tag}-${stamp}.script.js`), script);
  const r = runEgoScript(script, { timeoutMs, egoBin });
  const rawOut = readOut(outPath);
  const dynamicNames = [
    ...(Array.isArray(rawOut?.__accountLabels) ? rawOut.__accountLabels : []),
    ...(Array.isArray(cfg?.ui?.redactNames) ? cfg.ui.redactNames : []),
  ];
  if (rawOut && '__accountLabels' in rawOut) delete rawOut.__accountLabels;
  const out = rawOut ? redactDeep(rawOut, dynamicNames) : null;
  if (out && rawOut) fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
  if (out && out.screenshot) redactEvidence(out.screenshot);
  if (out && out.gridScreenshot) redactEvidence(out.gridScreenshot);
  if (!out) {
    throw new FlowError('FLOW_UI_MISMATCH', `ego-browser 轮次 ${tag} 没有输出（exit=${r.status}）：${String(r.stderr || '').slice(-500)}`);
  }
  if (!out.ok) {
    const tails = [String(r.stdout || '').slice(-600), String(r.stderr || '').slice(-600)].filter(Boolean).join(' | ');
    throw new FlowError(out.code || 'FLOW_UI_MISMATCH', `${tag} 失败：${out.error || out.message || '(no error)'}${tails ? ' ｜ ego: ' + tails : ''}`.slice(0, 2000));
  }
  return out;
}

/** 余额读取脚本（只读）：project 页 Settings → total/reset/tier → one.google.com → daily */
const BODY_READ_BALANCE = `
await gotoSafe('https://flow.google.com/');
await sleep(1500);
let u = await page.url();
assertHost(u);
if (u.includes('accounts.google.com')) { out.ok = true; out.loggedIn = false; out.code = 'FLOW_LOGIN_REQUIRED'; } else {
  const proj = await waitFirstProject(24);
  if (!proj) { out.ok = true; out.loggedIn = true; out.noProject = true; }
  else {
    await gotoSafe('https://flow.google.com' + proj);
    await sleep(2000);
    assertHost(await page.url());
    out.planTier = await page.evaluate(() => {
      const all = [...document.querySelectorAll('*')].filter((e) => e.children.length === 0);
      const hit = all.find((e) => /^(Ultra|Pro|Standard|Plus|Free)$/i.test((e.innerText || '').trim()));
      return hit ? hit.innerText.trim().toLowerCase() : null;
    });
    await clickLabel('Settings');
    await sleep(800);
    let dlg = '';
    for (let i = 0; i < 16; i += 1) {
      dlg = await page.evaluate(() => document.querySelector('[role=dialog]') ? document.querySelector('[role=dialog]').innerText : document.body.innerText);
      if (/([\\d,]+)\\s+Google Flow credits/.test(String(dlg))) break;
      await sleep(500);
    }
    out.settingsText = String(dlg).slice(0, 2000);
    const mTotal = String(dlg).match(/([\\d,]+)\\s+Google Flow credits/);
    out.total = mTotal ? Number(mTotal[1].replace(/,/g, '')) : null;
    const mReset = String(dlg).match(/Resets\\s+([A-Za-z]{3,9})\\s+(\\d{1,2})\\s+at\\s+(\\d{1,2}):(\\d{2})\\s*(AM|PM)/i);
    out.resetRaw = mReset ? mReset[0] : null;
    if (mReset) {
      const mon = { jan:0,feb:1,mar:2,apr:3,may:4,jun:5,jul:6,aug:7,sep:8,oct:9,nov:10,dec:11 }[mReset[1].slice(0,3).toLowerCase()];
      let hh = Number(mReset[3]) % 12; if (/pm/i.test(mReset[5])) hh += 12;
      const now = new Date();
      let y = now.getFullYear();
      let d = new Date(y, mon, Number(mReset[2]), hh, Number(mReset[4]), 0);
      if (d.getTime() < now.getTime() - 86400000) { y += 1; d = new Date(y, mon, Number(mReset[2]), hh, Number(mReset[4]), 0); }
      const pad = (n) => String(n).padStart(2, '0');
      out.monthlyResetAt = d.getFullYear() + '-' + pad(d.getMonth()+1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':00+08:00';
    }
    out.switches = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[role=switch][aria-label]')].map((e) => [e.getAttribute('aria-label'), e.getAttribute('aria-checked') === 'true'])));
    await page.keyboard.press('Escape');
    await sleep(300);
    await gotoSafe('https://one.google.com/ai/activity?utm_source=flow&utm_medium=web&utm_campaign=flow_ai_credits_page');
    await sleep(2000);
    assertHost(await page.url());
    let act = '';
    for (let i = 0; i < 20; i += 1) {
      act = await page.evaluate(() => document.body.innerText.slice(0, 3000));
      if (/([\\d,]+)\\s+daily Flow credits remaining/.test(String(act))) break;
      await sleep(500);
    }
    out.activityText = String(act).slice(0, 2000);
    const md = String(act).match(/([\\d,]+)\\s+daily Flow credits remaining/);
    out.dailyRemaining = md ? Number(md[1].replace(/,/g, '')) : null;
    const mt = String(act).match(/([\\d,]+)\\s+Google Flow credits/);
    if (out.total == null && mt) out.total = Number(mt[1].replace(/,/g, ''));
    out.ok = true;
  }
}
`;

/** doctor 的 model 列表读取：在 project 页开 composer → /video → Settings → Select model family */
const BODY_MODELS = `
// 从 flow.google.com 首页取第一个项目（doctor 只读，不新建项目）
await gotoSafe('https://flow.google.com/');
await sleep(1200);
assertHost(await page.url());
const proj = await waitFirstProject(24);
if (!proj) { out.ok = true; out.models = []; out.noProject = true; }
else {
  await gotoSafe('https://flow.google.com' + proj);
  await sleep(2000);
  assertHost(await page.url());
  await page.evaluate(() => { const tb = [...document.querySelectorAll('[role=textbox]')].pop(); if (tb) { tb.focus(); tb.click(); } });
  await page.keyboard.type('/');
  await sleep(900);
  const opt = await page.evaluate(() => { const o = [...document.querySelectorAll('button[role=option]')].find((x) => (x.innerText || '').includes('/video')); if (!o) return null; const r = o.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), text: (o.innerText || '').trim() }; });
  if (opt) { assertSafe(opt.text); await page.mouse.click(opt.x, opt.y, { label: 'pick /video' }); }
  if (!opt) { out.ok = false; out.code = 'FLOW_UI_MISMATCH'; out.error = 'slash 菜单没有 /video 选项'; }
  else {
    await sleep(1200);
    await clickLabel('Settings trigger');
    await sleep(600);
    await clickLabel('Select model family');
    await sleep(500);
    out.models = await page.evaluate(() => [...document.querySelectorAll('[role=menuitem]')].map((e) => (e.innerText || '').trim()).filter(Boolean));
    await page.keyboard.press('Escape');
    await sleep(300);
    await gotoSafe('https://flow.google.com' + proj);
    await sleep(800);
    assertHost(await page.url());
    out.ok = true;
  }
}
`;

export function balanceFromUiReadout(out, now = new Date()) {
  if (out.loggedIn === false) throw new FlowError('FLOW_LOGIN_REQUIRED', 'Google Flow 未登录（accounts.google.com）');
  if (out.total == null) throw new FlowError('FLOW_BALANCE_UNREADABLE', '读不出 Google Flow credits（Settings 文案对不上）');
  if (out.dailyRemaining == null) throw new FlowError('FLOW_BALANCE_UNREADABLE', '读不出 daily Flow credits remaining（one.google.com/ai/activity 文案对不上）');
  if (!out.monthlyResetAt) throw new FlowError('FLOW_BALANCE_UNREADABLE', '读不出 Resets ... 月度重置时间');
  const total = Number(out.total);
  const daily = Number(out.dailyRemaining);
  return {
    capturedAt: isoNow(now),
    total,
    dailyRemaining: daily,
    monthlyRemaining: Math.max(0, total - daily),
    monthlyResetAt: out.monthlyResetAt,
    planTier: out.planTier || 'ultra',
    evidence: out.evidence || null,
    settings: out.switches || null,
  };
}

/** 真实 UI 驱动工厂 */
export function createUiDriver({ home, config, egoBin = null, log = () => {} }) {
  const allowedHosts = new Set(config?.ui?.allowedHosts || []);
  const callOpts = (timeoutMs) => ({ timeoutMs, egoBin });
  return {
    async doctor() {
      const b = invoke(home, 'balance', BODY_READ_BALANCE, { space: 'flow-doctor' }, callOpts(EGO_TIMEOUT_MS));
      const bal = balanceFromUiReadout(b);
      const m = invoke(home, 'models', BODY_MODELS, { space: 'flow-doctor' }, callOpts(EGO_TIMEOUT_MS));
      return {
        capturedAt: bal.capturedAt,
        loggedIn: true,
        planTier: bal.planTier,
        models: m.models || [],
        total: bal.total,
        dailyRemaining: bal.dailyRemaining,
        monthlyRemaining: bal.monthlyRemaining,
        monthlyResetAt: bal.monthlyResetAt,
        settings: {
          visibleWatermarking: Boolean(b.switches?.['Visible watermarking']),
          helpImproveFlow: Boolean(b.switches?.['Help improve Flow']),
          returnSilentVideos: Boolean(b.switches?.['Return silent videos']),
        },
        evidence: null,
      };
    },

    async readBalance() {
      const b = invoke(home, 'balance', BODY_READ_BALANCE, { space: 'flow-doctor' }, callOpts(EGO_TIMEOUT_MS));
      return balanceFromUiReadout(b);
    },

    async preflightQuotes({ plan }) {
      const jobs = plan.jobs.filter((j) => j.decision === 'ok').map((j) => ({ jobId: j.jobId, choice: j.choice, prompt: j.prompt || '' }));
      const input = { space: 'flow-doctor', jobs };
      const out = invoke(home, 'preflight', BODY_PREFLIGHT, input, callOpts(300000));
      return { items: out.items || [], models: out.models || [] };
    },

    async prepare(ctx) { return invoke(home, 'prepare', BODY_PREPARE, prepareInput(ctx), callOpts(240000)); },
    async clickGenerate(ctx) { return invoke(home, 'click', BODY_CLICK, { space: ctx.space, evidenceDir: ctx.evidenceDir }, callOpts(120000)); },
    async waitMedia(ctx) { return invoke(home, 'wait', BODY_WAIT, { space: ctx.space, expectedCount: ctx.expectedCount, maxWaitMs: ctx.maxWaitMs || 600000, hardStopMs: ctx.hardStopMs || 240000, evidenceDir: ctx.evidenceDir, projectId: ctx.projectId || null }, callOpts((ctx.maxWaitMs || 600000) + 120000)); },
    async downloadMedia(ctx) {
      const out = invoke(home, 'download', BODY_DOWNLOAD, { space: ctx.space, expectedCount: ctx.count, destPaths: ctx.destPaths, requireExact: false, evidenceDir: ctx.evidenceDir, projectId: ctx.projectId || null }, callOpts(600000));
      return out.files || [];
    },
    async recoverPending(ctx) {
      const destPaths = ctx.destPaths || [];
      const out = invoke(home, 'download', BODY_DOWNLOAD, { space: ctx.space, expectedCount: ctx.expectedCount, destPaths, requireExact: true, evidenceDir: ctx.evidenceDir, projectId: ctx.projectId || null }, callOpts(600000));
      return { count: out.count, items: out.files || [], mismatch: Boolean(out.mismatch) };
    },
    async close({ space } = {}) {
      if (!space) return;
      try { invoke(home, 'close', BODY_CLOSE, { space }, callOpts(60000)); } catch { /* 关不掉不影响结果 */ }
    },
  };
}

function prepareInput(ctx) {
  return {
    space: ctx.space,
    projectId: ctx.projectId || null,
    choice: ctx.job.choice,
    prompt: ctx.jobDoc.prompt,
    jobId: ctx.job.jobId,
    attempt: ctx.job.attempt,
    evidenceDir: ctx.evidenceDir || null,
  };
}

const BODY_PREFLIGHT = `
const U = 'https://flow.google.com';
async function clickRadio(txt) {
  const info = await page.evaluate((t) => {
    const rs = [...document.querySelectorAll('[role=radio]')];
    const b = rs.find((x) => (x.innerText || '').replace(/\\s+/g, ' ').trim().includes(t));
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), text: (b.innerText || '').replace(/\\s+/g, ' ').trim() };
  }, txt);
  if (!info) return false;
  assertSafe(info.text);
  await page.mouse.click(info.x, info.y, { label: 'radio ' + txt });
  return true;
}
async function selectModel(label) {
  const cur = await page.evaluate(() => {
    const b = document.querySelector('button[aria-label="Select model family"]');
    return b ? (b.innerText || '').trim() : '';
  });
  if (cur.includes(label)) return true;
  await clickLabel('Select model family');
  await sleep(500);
  const info = await page.evaluate((l) => {
    const m = [...document.querySelectorAll('[role=menuitem]')].find((x) => (x.innerText || '').includes(l));
    if (!m) return null;
    const r = m.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), text: (m.innerText || '').trim() };
  }, label);
  if (!info) return false;
  assertSafe(info.text);
  await page.mouse.click(info.x, info.y, { label: 'model ' + label });
  await sleep(500);
  return true;
}
async function setDuration(c) {
  if (c.model === 'omni-1.2-flash') {
    const v = String(Number(c.durationS) - 3);
    await page.evaluate((val) => {
      const inp = document.querySelector('input[aria-label="Length"]');
      if (!inp) return false;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(inp, val);
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }, v);
    await sleep(450);
  } else {
    await clickRadio(String(c.durationS) + 's');
    await sleep(350);
  }
}
async function readQuote() {
  return await page.evaluate(() => {
    const t = document.body.innerText || '';
    const m = t.match(/Generating will use\\s+([\\d,]+)\\s+credits?/i);
    return m ? { text: m[0], credits: Number(m[1].replace(/,/g, '')) } : null;
  });
}
out.stage = 'goto-home';
await gotoSafe(U + '/');
await sleep(1500);
assertHost(await page.url());
out.stage = 'home-loaded';
if ((await page.url()).includes('accounts.google.com')) {
  out.ok = false; out.code = 'FLOW_LOGIN_REQUIRED'; out.error = 'Google Flow 未登录';
} else {
  const proj = await waitFirstProject(24);
  if (!proj) { out.ok = false; out.code = 'FLOW_UI_MISMATCH'; out.error = '没有可用的 Flow 项目页（preflight 只读，不新建项目）'; }
  else {
    const projUrl = proj.startsWith('http') ? proj : U + proj;
    await gotoSafe(projUrl);
    await sleep(2500);
    assertHost(await page.url());
    const tb = await page.evaluate(() => { const t = [...document.querySelectorAll('[role=textbox]')].pop(); if (!t) return false; t.focus(); t.click(); return true; });
    if (!tb) { out.ok = false; out.code = 'FLOW_UI_MISMATCH'; out.error = '找不到 prompt 输入框'; }
    else {
      await page.keyboard.type('/');
      await sleep(900);
      const opt = await page.evaluate(() => { const o = [...document.querySelectorAll('button[role=option]')].find((x) => (x.innerText || '').includes('/video')); if (!o) return null; const r = o.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), text: (o.innerText || '').trim() }; });
      if (opt) { assertSafe(opt.text); await page.mouse.click(opt.x, opt.y, { label: 'pick /video' }); }
      if (!opt) { out.ok = false; out.code = 'FLOW_UI_MISMATCH'; out.error = 'slash 菜单没有 /video'; }
      else {
        await sleep(1200);
        await clickLabel('Settings trigger');
        await sleep(700);
        await clickLabel('Select model family');
        await sleep(500);
        out.models = await page.evaluate(() => [...document.querySelectorAll('[role=menuitem]')].map((e) => (e.innerText || '').trim()).filter(Boolean));
        await page.keyboard.press('Escape');
        await sleep(350);
        out.items = [];
        for (const j of input.jobs) {
          const c = j.choice;
          await clickRadio(c.aspect === '9:16' ? '9:16' : '16:9');
          await sleep(300);
          await selectModel(c.model === 'veo-3.1-lite' ? 'Veo 3.1 - Lite' : 'Omni 1.2 Flash');
          await sleep(450);
          if (c.model !== 'veo-3.1-lite') { await clickRadio(c.resolution); await sleep(300); }
          await setDuration(c);
          await clickRadio('x' + c.count);
          await sleep(550);
          const q = await readQuote();
          out.items.push({ jobId: j.jobId, text: q ? q.text : '', credits: q ? q.credits : null });
        }
        await gotoSafe(projUrl);
        await sleep(900);
        out.ok = true;
      }
    }
  }
}
`;
const BODY_PREPARE = `
const U = 'https://flow.google.com';
async function clickRadio(txt) {
  const info = await page.evaluate((t) => {
    const rs = [...document.querySelectorAll('[role=radio]')];
    const b = rs.find((x) => (x.innerText || '').replace(/\\s+/g, ' ').trim().includes(t));
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), text: (b.innerText || '').replace(/\\s+/g, ' ').trim() };
  }, txt);
  if (!info) return false;
  assertSafe(info.text);
  await page.mouse.click(info.x, info.y, { label: 'radio ' + txt });
  return true;
}
async function selectModel(label) {
  const cur = await page.evaluate(() => {
    const b = document.querySelector('button[aria-label="Select model family"]');
    return b ? (b.innerText || '').trim() : '';
  });
  if (cur.includes(label)) return true;
  await clickLabel('Select model family');
  await sleep(500);
  const info = await page.evaluate((l) => {
    const m = [...document.querySelectorAll('[role=menuitem]')].find((x) => (x.innerText || '').includes(l));
    if (!m) return null;
    const r = m.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), text: (m.innerText || '').trim() };
  }, label);
  if (!info) return false;
  assertSafe(info.text);
  await page.mouse.click(info.x, info.y, { label: 'model ' + label });
  await sleep(500);
  return true;
}
async function setDuration(c) {
  if (c.model === 'omni-1.2-flash') {
    const v = String(Number(c.durationS) - 3);
    await page.evaluate((val) => {
      const inp = document.querySelector('input[aria-label="Length"]');
      if (!inp) return false;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(inp, val);
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      inp.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }, v);
    await sleep(450);
  } else {
    await clickRadio(String(c.durationS) + 's');
    await sleep(350);
  }
}
async function readQuote() {
  return await page.evaluate(() => {
    const t = document.body.innerText || '';
    const m = t.match(/Generating will use\\s+([\\d,]+)\\s+credits?/i);
    return m ? { text: m[0], credits: Number(m[1].replace(/,/g, '')) } : null;
  });
}
out.stage = 'goto-home';
await gotoSafe(U + '/');
await sleep(1500);
assertHost(await page.url());
out.stage = 'home-loaded';
if ((await page.url()).includes('accounts.google.com')) {
  out.ok = false; out.code = 'FLOW_LOGIN_REQUIRED'; out.error = 'Google Flow 未登录';
} else {
  let projectId = input.projectId || null;
  let created = false;
  if (!projectId) {
    let np = null;
    for (let i = 0; i < 24; i += 1) {
      np = await page.evaluate(() => {
        const b = [...document.querySelectorAll('button')].find((x) => /New project/i.test((x.innerText || '').replace(/\\s+/g, ' ')));
        if (!b) return null;
        const r = b.getBoundingClientRect();
        if (r.width < 1) return null;
        return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), text: (b.innerText || '').replace(/\\s+/g, ' ').trim() };
      });
      if (np) break;
      await sleep(500);
    }
    if (np) { assertSafe(np.text); await page.mouse.click(np.x, np.y, { label: 'new project' }); }
    const clicked = Boolean(np);
    if (!clicked) { out.ok = false; out.code = 'FLOW_UI_MISMATCH'; out.error = '找不到 New project 按钮'; }
    else {
      out.stage = 'new-project-clicked';
      for (let i = 0; i < 40; i += 1) {
        await sleep(500);
        const m = (await page.url()).match(/\\/project\\/([0-9a-f-]{8,})/i);
        if (m) { projectId = m[1]; break; }
      }
      created = Boolean(projectId);
      await sleep(2500);
    }
  } else {
    await gotoSafe(U + '/project/' + projectId);
    await sleep(2500);
    assertHost(await page.url());
  }
  if (!out.error) {
    if (!projectId) { out.ok = false; out.code = 'FLOW_UI_MISMATCH'; out.error = '新项目 URL 里没有 projectId'; }
    else {
      out.stage = 'project-open';
      out.projectId = projectId;
      out.created = created;
      out.projectName = await page.title();
      const tb = await page.evaluate(() => { const t = [...document.querySelectorAll('[role=textbox]')].pop(); if (!t) return false; t.focus(); t.click(); return true; });
      if (!tb) { out.ok = false; out.code = 'FLOW_UI_MISMATCH'; out.error = '找不到 prompt 输入框'; }
      else {
        out.stage = 'composer-open';
        await page.keyboard.type('/');
        await sleep(900);
        const opt = await page.evaluate(() => { const o = [...document.querySelectorAll('button[role=option]')].find((x) => (x.innerText || '').includes('/video')); if (!o) return null; const r = o.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), text: (o.innerText || '').trim() }; });
        if (opt) { assertSafe(opt.text); await page.mouse.click(opt.x, opt.y, { label: 'pick /video' }); }
        if (!opt) { out.ok = false; out.code = 'FLOW_UI_MISMATCH'; out.error = 'slash 菜单没有 /video'; }
        else {
          out.stage = 'direct-video';
          await sleep(1200);
          try {
            const box = await page.evaluate(() => {
              const el = [...document.querySelectorAll('[role=textbox]')].find((e) => (e.getAttribute('aria-label') || '').includes('Describe'));
              if (!el) return null;
              const r = el.getBoundingClientRect();
              return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
            });
            if (!box) throw new Error('找不到 Describe the video 输入框');
            await assertSafePoint(box.x, box.y);
            await page.mouse.click(box.x, box.y, { label: 'focus video prompt' });
            await sleep(300);
            await page.keyboard.type(input.prompt);
            await sleep(600);
            out.promptTyped = await page.evaluate(() => {
              const el = [...document.querySelectorAll('[role=textbox]')].find((e) => (e.getAttribute('aria-label') || '').includes('Describe'));
              return el ? (el.innerText || '').trim() : null;
            });
            if (!out.promptTyped) throw new Error('prompt 没写进输入框');
          } catch (e) { out.fillError = String(e).slice(0, 300); }
          if (out.fillError) { out.ok = false; out.code = 'FLOW_UI_MISMATCH'; out.error = 'prompt 填写失败：' + out.fillError; }
          else {
          await sleep(500);
          out.stage = 'prompt-filled';
          await clickLabel('Settings trigger');
          await sleep(700);
          out.stage = 'settings-open';
          const c = input.choice;
          await clickRadio(c.aspect === '9:16' ? '9:16' : '16:9');
          await sleep(300);
          await selectModel(c.model === 'veo-3.1-lite' ? 'Veo 3.1 - Lite' : 'Omni 1.2 Flash');
          await sleep(450);
          if (c.model !== 'veo-3.1-lite') { await clickRadio(c.resolution); await sleep(300); }
          await setDuration(c);
          await clickRadio('x' + c.count);
          await sleep(600);
          const q = await readQuote();
          out.stage = 'quote-read';
          out.quoteText = q ? q.text : null;
          out.quoteCredits = q ? q.credits : null;
          out.mediaBefore = { count: created ? 0 : null };
          out.ok = true;
          }
        }
      }
    }
  }
}
`;

const BODY_CLICK = `
assertControl();
assertHost(await page.url());
await page.keyboard.press('Escape');
await sleep(500);
await clickLabel('Start generation');
const clicked = true;
out.clicked = clicked;
await sleep(5000);
out.text = String(await page.evaluate(() => document.body.innerText)).slice(0, 2000);
out.ok = clicked;
`;

const BODY_WAIT = `
assertControl();
assertHost(await page.url());
const gridUrl = input.projectId ? 'https://flow.google.com/project/' + input.projectId : String(await page.url()).split('?')[0];
assertHost(gridUrl);
await gotoSafe(gridUrl);
await sleep(3000);
assertHost(await page.url());
const maxWaitMs = Number(input.maxWaitMs || 600000);
const hardStopMs = Number(input.hardStopMs || 240000);
const start = Date.now();
let count = 0;
out.polls = [];
let lastSig = '';
let lastReloadAt = start;
while (Date.now() - start < maxWaitMs) {
  assertControl();
  assertHost(await page.url());
  const info = await page.evaluate(() => {
    const t = document.body.innerText || '';
    const mediaish = [...document.querySelectorAll('[data-testid], [aria-label], [class]')]
      .map((e) => ({ tag: e.tagName, testid: e.getAttribute('data-testid'), label: e.getAttribute('aria-label'), cls: String(e.className || '').slice(0, 100), text: (e.innerText || '').trim().slice(0, 60) }))
      .filter((x) => /media|card|video|result|download|generat/i.test((x.testid || '') + (x.label || '') + (x.cls || '')))
      .slice(0, 120);
    const tileEls = [...document.querySelectorAll('FLOW-GRID-TILE-CONTAINER')];
    const readyTiles = tileEls.filter((el) => {
      const hasDl = Boolean(el.querySelector('button[aria-label="Download"]'));
      const txt = (el.innerText || '').trim();
      const pctMatch = txt.match(/(\\d{1,3})%/);
      const inProgress = Boolean(pctMatch && Number(pctMatch[1]) < 100);
      return hasDl && !inProgress;
    }).length;
    return { text: t, url: location.href, mediaish, videos: document.querySelectorAll('video').length, imgs: document.querySelectorAll('img').length, tiles: tileEls.length, readyTiles };
  });
  const sig = info.readyTiles + '/' + info.tiles + '/' + info.videos + '/' + info.imgs + '/' + info.text.length;
  out.polls.push({ t: Date.now() - start, videos: info.videos, imgs: info.imgs, tiles: info.tiles, readyTiles: info.readyTiles, sig, tail: info.text.slice(-400).replace(/\\n+/g, ' | ') });
  if (out.polls.length > 60) out.polls.shift();
  out.dom = info.mediaish;
  count = info.readyTiles;
  if (info.readyTiles >= Number(input.expectedCount || 1)) break;
  const failMatch = (info.text.match(/Something went wrong[^\\n]*/i) || [])[0];
  if (failMatch) { out.failed = true; out.reason = failMatch; break; }
  if (Date.now() - start > hardStopMs) break;
  if (!info.tiles && Date.now() - lastReloadAt >= 30000) {
    lastReloadAt = Date.now();
    try { await gotoSafe(gridUrl); await sleep(1500); assertHost(await page.url()); } catch (e2) { /* 继续轮询 */ }
  }
  if (sig !== lastSig) lastSig = sig;
  await sleep(8000);
}
out.count = count;
out.text = String(await page.evaluate(() => document.body.innerText)).slice(0, 3000);
out.ok = true;
`;

const BODY_CLOSE = `
try { await task.finish({ keep: [] }); out.ok = true; } catch (e) { out.ok = true; out.note = String(e).slice(0, 200); }
`;

const BODY_DOWNLOAD = `
const expected = Number(input.expectedCount || 1);
const destPaths = input.destPaths || [];
const requireExact = input.requireExact === true;
async function tileInfo() {
  return await page.evaluate(() => [...document.querySelectorAll('FLOW-GRID-TILE-CONTAINER')].map((t, i) => {
    const r = t.getBoundingClientRect();
    return { i, label: t.getAttribute('aria-label'), x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
  }));
}
async function btnInfo(i) {
  return await page.evaluate((idx) => {
    const t = document.querySelectorAll('FLOW-GRID-TILE-CONTAINER')[idx];
    if (!t) return null;
    const b = t.querySelector('button[aria-label="Download"]');
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), visible: r.width > 0 };
  }, i);
}
assertControl();
assertHost(await page.url());
const gridUrl = input.projectId ? 'https://flow.google.com/project/' + input.projectId : String(await page.url()).split('?')[0];
assertHost(gridUrl);
await gotoSafe(gridUrl);
await sleep(3000);
assertHost(await page.url());
if (input.evidenceDir) {
  try {
    const shotPath = String(input.evidenceDir) + '/grid-' + Date.now() + '.png';
    await page.screenshot({ path: shotPath });
    out.gridScreenshot = shotPath;
  } catch (e) { /* 截图失败不影响下载 */ }
}
let tiles = await tileInfo();
out.tileCount = tiles.length;
out.count = tiles.length;
if (requireExact && tiles.length !== expected) {
  out.ok = true;
  out.count = tiles.length;
  out.mismatch = true;
  out.files = [];
} else {
  if (tiles.length < expected) {
    out.ok = false; out.code = 'FLOW_UI_MISMATCH'; out.error = '媒体瓦片数 ' + tiles.length + ' < 期望 ' + expected;
  } else {
    out.files = [];
    for (let i = 0; i < expected; i += 1) {
      const t = tiles[i];
      let b = null;
      for (let tries = 0; tries < 6; tries += 1) {
        await page.mouse.move(t.x, t.y, { label: 'hover clip ' + (i + 1) });
        await sleep(500);
        b = await btnInfo(i);
        if (b && b.visible) break;
      }
      if (!b || !b.visible) { out.ok = false; out.code = 'FLOW_UI_MISMATCH'; out.error = '第 ' + (i + 1) + ' 个瓦片没有 Download 按钮'; break; }
      await assertSafePoint(b.x, b.y);
      const dlPromise = page.waitForEvent('download', { timeout: 180000 });
      await page.mouse.click(b.x, b.y, { label: 'download clip ' + (i + 1) });
      const dl = await dlPromise;
      const dest = destPaths[i];
      await dl.saveAs(dest);
      out.files.push({ outputIndex: i + 1, path: dest, projectId: input.projectId || null, suggestedFilename: dl.suggestedFilename(), url: String(dl.url()).slice(0, 160) });
      await sleep(600);
    }
    if (out.files.length === expected) out.ok = true;
  }
}
`;

export const UI_BODIES = Object.freeze({
  readBalance: BODY_READ_BALANCE,
  models: BODY_MODELS,
  preflight: BODY_PREFLIGHT,
  prepare: BODY_PREPARE,
  click: BODY_CLICK,
  wait: BODY_WAIT,
  close: BODY_CLOSE,
  download: BODY_DOWNLOAD,
});
