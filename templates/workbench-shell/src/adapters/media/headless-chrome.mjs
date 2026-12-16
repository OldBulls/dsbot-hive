import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const ENV_CHROME_KEYS = Object.freeze([
  'WB_CHROME_PATH',
  'CHROME_PATH',
  'CHROMIUM_PATH',
  'PUPPETEER_EXECUTABLE_PATH',
]);

function uniqueNonEmpty(list) {
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const clean = String(item || '').trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

export function buildChromeCandidates({
  explicitPath = '',
  env = process.env,
  platform = process.platform,
  homeDir = os.homedir(),
} = {}) {
  const envCandidates = [];
  if (explicitPath) envCandidates.push(explicitPath);
  for (const k of ENV_CHROME_KEYS) {
    if (env && env[k]) envCandidates.push(env[k]);
  }

  const osCandidates = [];
  if (platform === 'darwin') {
    osCandidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'
    );
    if (homeDir) {
      osCandidates.push(
        path.join(homeDir, 'Applications', 'Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome'),
        path.join(homeDir, 'Applications', 'Chromium.app', 'Contents', 'MacOS', 'Chromium')
      );
    }
  } else if (platform === 'win32') {
    const pf = env?.PROGRAMFILES || env?.ProgramFiles || 'C:\\Program Files';
    const pf86 = env?.['PROGRAMFILES(X86)'] || env?.['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const localApp = env?.LOCALAPPDATA || (homeDir ? path.win32.join(homeDir, 'AppData', 'Local') : '');
    const roots = uniqueNonEmpty([pf, pf86, localApp]);
    const relPaths = [
      'Google\\Chrome\\Application\\chrome.exe',
      'Chromium\\Application\\chrome.exe',
      'Microsoft\\Edge\\Application\\msedge.exe',
      'BraveSoftware\\Brave-Browser\\Application\\brave.exe',
    ];
    for (const root of roots) {
      for (const rel of relPaths) {
        osCandidates.push(path.win32.join(root, rel));
      }
    }
  } else {
    osCandidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/local/bin/chromium',
      '/snap/bin/chromium',
      '/usr/bin/microsoft-edge',
      '/usr/bin/brave-browser'
    );
  }

  return {
    envCandidates: uniqueNonEmpty(envCandidates),
    osCandidates: uniqueNonEmpty(osCandidates),
  };
}

function lookupPathCommands({ platform = process.platform, runSpawn = spawnSync, existsSync = fs.existsSync } = {}) {
  const cmdNames =
    platform === 'win32'
      ? ['chrome.exe', 'msedge.exe', 'chromium.exe']
      : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'];
  const locator = platform === 'win32' ? 'where' : 'which';

  for (const name of cmdNames) {
    try {
      const res = runSpawn(locator, [name], { encoding: 'utf8', timeout: 3000 });
      if (res && res.status === 0 && res.stdout) {
        const firstLine = String(res.stdout)
          .split(/\r?\n/)
          .map((s) => s.trim())
          .find(Boolean);
        if (firstLine && existsSync(firstLine)) {
          return { path: firstLine, source: `PATH:${name}` };
        }
      }
    } catch {
      // ignore missing locator command
    }
  }
  return null;
}

export function buildChromeMissingGuide(platform = process.platform) {
  if (platform === 'darwin') {
    return [
      '未检测到本机无头渲染所需的 Chrome / Chromium / Edge 浏览器。',
      'macOS 安装方式（任选其一）：',
      '  1) 前往 https://www.google.com/chrome/ 下载安装 Google Chrome 到 /Applications；',
      '  2) 或使用 Homebrew：brew install --cask google-chrome（或 brew install --cask chromium）；',
      '  3) 若已安装到自定义位置，请设置环境变量：export WB_CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"（也支持 CHROME_PATH 或命令行 --chrome <路径>）。',
    ].join('\n');
  }
  if (platform === 'win32') {
    return [
      '未检测到本机无头渲染所需的 Chrome / Edge / Chromium 浏览器。',
      'Windows 安装与配置方式（任选其一）：',
      '  1) 安装 Google Chrome（https://www.google.com/chrome/）或直接使用系统自带 Microsoft Edge；',
      '  2) 或使用 winget：winget install Google.Chrome；',
      '  3) 若安装在自定义目录，请设置环境变量：$env:WB_CHROME_PATH="C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"（也支持 CHROME_PATH 或命令行 --chrome <路径>）。',
    ].join('\n');
  }
  return [
    '未检测到本机无头渲染所需的 Chrome / Chromium 浏览器。',
    'Linux 安装与配置方式（任选其一）：',
    '  1) Debian / Ubuntu：sudo apt-get update && sudo apt-get install -y chromium（或 chromium-browser / google-chrome-stable）；',
    '  2) RHEL / Fedora：sudo dnf install -y chromium；',
    '  3) 若安装在自定义目录，请设置环境变量：export WB_CHROME_PATH="/usr/bin/chromium"（也支持 CHROME_PATH 或命令行 --chrome <路径>）。',
  ].join('\n');
}

export function detectChromeBinary({
  explicitPath = '',
  env = process.env,
  platform = process.platform,
  homeDir = os.homedir(),
  existsSync = fs.existsSync,
  runSpawn = spawnSync,
  skipPathLookup = false,
} = {}) {
  const { envCandidates, osCandidates } = buildChromeCandidates({
    explicitPath,
    env,
    platform,
    homeDir,
  });

  for (const candidate of envCandidates) {
    if (existsSync(candidate)) {
      return {
        found: true,
        path: candidate,
        source: candidate === explicitPath ? 'arg' : 'env',
        platform,
        checkedCount: envCandidates.length,
        installGuide: null,
      };
    }
  }

  for (const candidate of osCandidates) {
    if (existsSync(candidate)) {
      return {
        found: true,
        path: candidate,
        source: 'standard-path',
        platform,
        checkedCount: envCandidates.length + osCandidates.length,
        installGuide: null,
      };
    }
  }

  if (!skipPathLookup) {
    const viaPath = lookupPathCommands({ platform, runSpawn, existsSync });
    if (viaPath) {
      return {
        found: true,
        path: viaPath.path,
        source: viaPath.source,
        platform,
        checkedCount: envCandidates.length + osCandidates.length,
        installGuide: null,
      };
    }
  }

  return {
    found: false,
    path: null,
    source: null,
    platform,
    checkedCount: envCandidates.length + osCandidates.length,
    installGuide: buildChromeMissingGuide(platform),
  };
}

export function requireChromeBinary(options = {}) {
  const res = detectChromeBinary(options);
  if (!res.found) {
    const err = new Error(res.installGuide);
    err.code = 'CHROME_NOT_FOUND';
    err.platform = res.platform;
    err.installGuide = res.installGuide;
    throw err;
  }
  return res;
}

const DEFAULT_CHROME_RENDER_TIMEOUT_MS = 30000;

export function renderHtmlToPngWithChrome({
  chromeBin,
  htmlPath,
  outPath,
  width,
  height,
  virtualTimeBudgetMs = 2000,
  timeoutMs = Number(process.env.WB_CHROME_TIMEOUT_MS || DEFAULT_CHROME_RENDER_TIMEOUT_MS),
  execFn = execFileSync,
} = {}) {
  const bin = chromeBin || requireChromeBinary().path;
  const effectiveTimeout = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) > 0
    ? Math.trunc(Number(timeoutMs))
    : DEFAULT_CHROME_RENDER_TIMEOUT_MS;
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-chrome-profile-'));
  try {
    execFn(
      bin,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--hide-scrollbars',
        '--no-first-run',
        '--no-default-browser-check',
        '--force-device-scale-factor=1',
        `--user-data-dir=${profileDir}`,
        `--window-size=${width},${height}`,
        `--virtual-time-budget=${virtualTimeBudgetMs}`,
        `--screenshot=${outPath}`,
        pathToFileURL(htmlPath).href,
      ],
      { stdio: 'pipe', timeout: effectiveTimeout }
    );
  } catch (err) {
    if (err?.code === 'ETIMEDOUT' || err?.killed) {
      const timeoutErr = new Error(
        `无头浏览器封面渲染超时（>${effectiveTimeout}ms），请检查系统资源或调大 WB_CHROME_TIMEOUT_MS`
      );
      timeoutErr.code = 'CHROME_RENDER_TIMEOUT';
      throw timeoutErr;
    }
    throw err;
  } finally {
    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
    } catch {
      // ignore temp profile cleanup errors
    }
  }
}
