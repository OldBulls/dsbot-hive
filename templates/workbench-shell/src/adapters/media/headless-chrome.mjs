import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { crc32 } from 'node:zlib';

// 仅限本地离线排版。日常登录、网页截图和交互验收优先使用 ego-lite。
// 不试运行候选，不查询 PATH，不扫描桌面应用，不用个人浏览器资料目录。
const ENV_KEYS = ['WB_CHROME_PATH', 'CHROME_PATH', 'CHROMIUM_PATH', 'PUPPETEER_EXECUTABLE_PATH'];
const shellName = (platform) => platform === 'win32' ? 'chrome-headless-shell.exe' : 'chrome-headless-shell';

export function buildChromeCandidates({
  explicitPath = '', env = process.env, platform = process.platform, homeDir = os.homedir(),
  arch = process.arch, readDir = fs.readdirSync,
} = {}) {
  const envKey = ENV_KEYS.find((k) => env[k]);
  const selected = explicitPath || (envKey && env[envKey]);
  // 明确指定的路径为唯一选择。找不到、文件损坏时也不能改用其他候选。
  if (selected) return { envCandidates: [selected], osCandidates: [] };
  const p = platform === 'win32' ? path.win32 : path.posix;
  const cache = platform === 'darwin' ? p.join(homeDir, 'Library', 'Caches')
    : platform === 'win32' ? env.LOCALAPPDATA || p.join(homeDir, 'AppData', 'Local')
      : env.XDG_CACHE_HOME || p.join(homeDir, '.cache');
  const root = env.PLAYWRIGHT_BROWSERS_PATH || p.join(cache, 'ms-playwright');
  const dir = {
    darwin: arch === 'arm64' ? 'chrome-headless-shell-mac-arm64' : 'chrome-headless-shell-mac-x64',
    linux: 'chrome-headless-shell-linux64',
    win32: 'chrome-headless-shell-win64',
  }[platform];
  const osCandidates = [];
  if (dir && p.isAbsolute(root)) {
    try {
      const version = readDir(root).filter((s) => /^chromium_headless_shell-\d+$/.test(s))
        .sort((a, b) => Number(b.split('-').pop()) - Number(a.split('-').pop()))[0];
      if (version) osCandidates.push(p.join(root, version, dir, shellName(platform)));
    } catch (err) {
      if (!['ENOENT','ENOTDIR','EACCES','EPERM'].includes(err.code)) throw err;
    }
  }
  return { envCandidates: [], osCandidates };
}

export function buildChromeMissingGuide(platform = process.platform) {
  const label = { darwin: 'macOS', linux: 'Linux', win32: 'Windows' }[platform] || platform;
  return label + ' 缺少可用的独立无头渲染器。请从可信来源准备完整的 chrome-headless-shell 包，'
    + '用 WB_CHROME_PATH 或 --chrome 指定 ' + shellName(platform)
    + ' 的绝对路径。不会启动或回退到桌面浏览器。';
}

// 只读文件头、索引和指定片段。长度来自待检文件，不能按未校验的长度分配内存。
function inspectFile(file, check) {
  if (!fs.lstatSync(file).isFile()) return false;
  const fd = fs.openSync(file, 'r');
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || !Number.isSafeInteger(stat.size)) return false;
    function read(offset, length) {
      if (length < 0 || length > 1024 * 1024 || offset + length > stat.size) throw new RangeError('文件结构越界');
      const data = Buffer.alloc(length);
      if (fs.readSync(fd, data, 0, length, offset) !== length) throw new Error('文件读取不完整');
      return data;
    }
    return check(read, stat.size);
  } finally { fs.closeSync(fd); }
}

const u64 = (data, pos) => Number(data.readBigUInt64LE(pos));

// Mach-O 既有单架构包也有通用包。按切片边界检查加载命令、实际文件段和入口。
function checkMachO(read, size) {
  const cpu = { arm64: 0x0100000c, x64: 0x01000007 }[process.arch];
  const header = read(0, 8);
  const magic = header.readUInt32BE(0);
  let base = 0, limit = size;
  if (magic === 0xcafebabe || magic === 0xcafebabf) {
    const stride = magic === 0xcafebabe ? 20 : 32;
    const count = header.readUInt32BE(4);
    if (!count || count > 32) return false;
    const table = read(8, count * stride);
    const field = i => stride === 20 ? table.readUInt32BE(i) : Number(table.readBigUInt64BE(i));
    for (let i = 0; i < table.length; i += stride) {
      const off = field(i + 8), len = field(i + (stride === 20 ? 12 : 16));
      if (off < 8 + table.length || len < 32 || off + len > size) return false;
      if (table.readUInt32BE(i) === cpu) { base = off; limit = len; }
    }
    if (!base) return false;
  }
  const h = read(base, 32);
  if (h.readUInt32LE(0) !== 0xfeedfacf || h.readUInt32LE(4) !== cpu || h.readUInt32LE(12) !== 2) return false;
  const count = h.readUInt32LE(16), bytes = h.readUInt32LE(20);
  if (!count || count * 8 > bytes || 32 + bytes > limit) return false;
  const commands = read(base + 32, bytes);
  let p = 0, entry = 0, textEnd = 0;
  for (let i = 0; i < count; i++) {
    const cmd = commands.readUInt32LE(p), len = commands.readUInt32LE(p + 4);
    if (len < 8 || len % 8 || p + len > bytes) return false;
    if (cmd === 0x19) { // LC_SEGMENT_64
      if (len < 72 || 72 + 80 * commands.readUInt32LE(p + 64) !== len) return false;
      const off = u64(commands, p + 40), n = u64(commands, p + 48);
      if (off + n > limit) return false;
      if (!off && (commands.readUInt32LE(p + 60) & 4)) textEnd = n;
    } else if (cmd === 0x80000028) { // LC_MAIN
      if (len !== 24) return false;
      entry = u64(commands, p + 8);
    }
    p += len;
  }
  return p === bytes && entry >= 32 + bytes && entry < textEnd && read(base + entry, 8).some(Boolean);
}

function checkElf(read, size) {
  const h = read(0, 64);
  const machine = { x64: 62, arm64: 183 }[process.arch];
  if (h.toString('hex', 0, 7) !== '7f454c46020101' || ![2, 3].includes(h.readUInt16LE(16))
      || h.readUInt16LE(18) !== machine || h.readUInt32LE(20) !== 1
      || h.readUInt16LE(52) !== 64 || h.readUInt16LE(54) !== 56) return false;
  const entry = u64(h, 24), ph = u64(h, 32), sh = u64(h, 40);
  const sections = h.readUInt16LE(60);
  if (!entry || ph < 64 || Boolean(sh) !== Boolean(sections)
      || (sh && (h.readUInt16LE(58) !== 64 || sh + sections * 64 > size))) return false;
  const table = read(ph, h.readUInt16LE(56) * 56);
  let code = 0;
  for (let i = 0; i < table.length; i += 56) {
    const off = u64(table, i + 8), addr = u64(table, i + 16), n = u64(table, i + 32);
    if (n && off + n > size) return false;
    if (table.readUInt32LE(i) === 1 && (table.readUInt32LE(i + 4) & 1)
        && entry >= addr && entry - addr < n) code = off + (entry - addr);
  }
  return code >= 64 && read(code, 8).some(Boolean);
}

function checkPe(read, size) {
  const dos = read(0, 64);
  const pe = dos.readUInt32LE(60);
  if (dos.readUInt16LE(0) !== 0x5a4d || pe < 64) return false;
  const h = read(pe, 24);
  const machine = { x64: 0x8664, arm64: 0xaa64, ia32: 0x14c }[process.arch];
  const count = h.readUInt16LE(6), bytes = h.readUInt16LE(20);
  if (h.readUInt32LE(0) !== 0x4550 || h.readUInt16LE(4) !== machine
      || (h.readUInt16LE(22) & 0x2002) !== 2 || !count || count > 96) return false;
  const opt = read(pe + 24, bytes), dirs = process.arch === 'ia32' ? 96 : 112;
  if (bytes < dirs || opt.readUInt16LE(0) !== (dirs === 96 ? 0x10b : 0x20b)) return false;
  const entry = opt.readUInt32LE(16), dirCount = opt.readUInt32LE(dirs - 4);
  if (!entry || dirs + dirCount * 8 > bytes) return false;
  // 证书目录使用文件偏移，可能在最后一个节之后。
  if (dirCount > 4 && opt.readUInt32LE(dirs + 32) + opt.readUInt32LE(dirs + 36) > size) return false;
  const table = read(pe + 24 + bytes, 40 * count);
  let code = 0;
  for (let i = 0; i < table.length; i += 40) {
    const addr = table.readUInt32LE(i + 12), n = table.readUInt32LE(i + 16), off = table.readUInt32LE(i + 20);
    if (n && off + n > size) return false;
    if ((table.readUInt32LE(i + 36) & 0x20000000) && entry >= addr && entry - addr < n) {
      code = off + (entry - addr);
    }
  }
  return code >= pe + 24 + bytes + table.length && read(code, 8).some(Boolean);
}

// 单独提供只读资源体检，普通回归可在没有渲染器时直接校验数据包。
export function isIcuDataFile(file) {
  try { return inspectFile(file, checkIcu); }
  catch { return false; }
}

// 公共头与各子项都有独立的 UDataInfo。校验小端包的平台字段，版本可因数据类型而异。
function validIcuHeader(h, span) {
  const length = h.readUInt16LE(0);
  return length >= 24 && length % 16 === 0 && length < span
    && h.readUInt16LE(2) === 0x27da && h.readUInt16LE(4) === 20 && h.readUInt16LE(6) === 0
    && h[8] === 0 && h[9] === 0 && h[10] === 2 && h[11] === 0
    && h.readUInt32LE(12) !== 0 && h.readUInt32LE(16) !== 0;
}

// 目录相邻数据偏移限定每一项，不能让损坏项借用下一项的空间。尾部至多为对齐填充。
function validIcuBody(format, header, index, span) {
  const fits = bytes => bytes <= span && span - bytes < 16;
  if (format === 'ResB') {
    // 根资源占一个字，随后是索引。索引长度放在低字节，高位可含共享字符串信息。
    if (span < 24) return false;
    const count = index[4], keys = index.readUInt32LE(8);
    const resources = index.readUInt32LE(12), words = index.readUInt32LE(16);
    if (count < 5 || 1 + count > keys || keys > resources || resources > words || !fits(words * 4)) return false;
    if (count >= 7) {
      const units = index.readUInt32LE(28);
      if (units < keys || units > resources) return false;
    }
  } else if (format === 'Brk ' || format === 'Cfu ') {
    // 断词规则与易混字符表在内部头中重复记录格式版本，并按字节声明总长。
    const magic = format === 'Brk ' ? 0xb1a0 : 0x3845fdef;
    if (index.readUInt32LE(0) !== magic || index.readUInt32LE(4) !== header.readUInt32LE(16)
        || index.readUInt32LE(8) < 12 || !fits(index.readUInt32LE(8))) return false;
  } else if (format === 'Dict' || format === 'Nrm2') {
    // 词典、规范化数据的首组索引依次表示各段偏移及总字节数。
    if (span < 32) return false;
    let offset = index.readUInt32LE(0);
    if (offset < 32 || offset % 4) return false;
    const fields = format === 'Dict' ? 4 : 8;
    for (let i = 1; i < fields; i++) {
      const next = index.readUInt32LE(i * 4);
      if (next < offset) return false;
      offset = next;
    }
    if (!fits(offset)) return false;
  } else if (format === 'cnvt') {
    const infoSize = index.readUInt32LE(0);
    if (infoSize < 4 || infoSize >= span) return false;
  }
  return true;
}

const ICU_FORMATS = new Map([
  ['res', 'ResB'], ['brk', 'Brk '], ['cfu', 'Cfu '], ['dict', 'Dict'], ['cnv', 'cnvt'], ['nrm', 'Nrm2'],
  ['spp', 'SPRP'],
]);

// .icu 只是共用后缀。去掉包名后按完整成员路径识别，不能按文件名或类型集合放行。
const ICU_MEMBER_FORMATS = new Map([
  ['cnvalias.icu', 'CvAl'], ['coll/ucadata.icu', 'UCol'], ['uemoji.icu', 'Emoj'], ['ulayout.icu', 'Layo'],
  ['unames.icu', 'unam'], ['pnames.icu', 'pnam'], ['ubidi.icu', 'BiDi'], ['ucase.icu', 'cAsE'], ['uprops.icu', 'UPro'],
]);

function icuMemberFormat(member) {
  const dot = member.lastIndexOf('.');
  if (dot <= member.lastIndexOf('/') + 1) return null;
  const ext = member.slice(dot + 1);
  return ext === 'icu' ? ICU_MEMBER_FORMATS.get(member) : ICU_FORMATS.get(ext);
}

// 目录偏移相对于公共头之后，数据项按 16 字节对齐。只在本次检查内复用顺序读取窗口。
function checkIcu(read, size) {
  const h = read(0, 24), start = h.readUInt16LE(0);
  if (size % 16 || !validIcuHeader(h, size) || h.toString('latin1', 12, 16) !== 'CmnD' || h[16] !== 1) return false;
  const count = read(start, 4).readUInt32LE(0);
  if (!count) return false;
  const table = read(start + 4, count * 8);
  const first = table.readUInt32LE(4), namesStart = 4 + table.length;
  if (first <= namesStart || start + first >= size) return false;
  const names = read(start + namesStart, first - namesStart);
  let window, base;
  function slice(pos, length) {
    if (!window || pos + length > base + window.length) {
      base = pos;
      window = read(base, Math.min(8192, size - base));
    }
    return window.subarray(pos - base, pos - base + length);
  }
  let previous = '', nameEnd = -1, prefix = '';
  for (let i = 0; i < table.length; i += 8) {
    const namePos = table.readUInt32LE(i) - namesStart;
    if (namePos <= nameEnd || !names[namePos] || (namePos && names[namePos - 1] !== 0)) return false;
    nameEnd = names.indexOf(0, namePos);
    if (nameEnd < 0) return false;
    const name = names.toString('latin1', namePos, nameEnd);
    if (name <= previous) return false;
    previous = name;
    // 允许不同包名和裁剪包。一个目录必须有统一的包前缀，拒绝空路径段和路径别名。
    if (/[^\x21-\x7e]|[\\:]/.test(name) || /(?:^|\/)\.{0,2}(?:\/|$)/.test(name)) return false;
    if (!prefix) prefix = name.slice(0, name.indexOf('/') + 1);
    if (!prefix || !name.startsWith(prefix)) return false;
    const expected = icuMemberFormat(name.slice(prefix.length));
    if (!expected) return false;

    const pos = start + table.readUInt32LE(i + 4);
    const end = i + 8 < table.length ? start + table.readUInt32LE(i + 12) : size;
    if (pos % 16 || end % 16 || end > size || end - pos <= 24) return false;
    const item = slice(pos, 24);
    if (!validIcuHeader(item, end - pos)) return false;
    // latin1 一字节对应一个字符，保留高位、空字节和格式标识中的有效空格。
    const format = item.toString('latin1', 12, 16);
    if (format !== expected) return false;
    const body = pos + item.readUInt16LE(0), span = end - body;
    if (!validIcuBody(format, item, slice(body, Math.min(32, span)), span)) return false;
  }
  return true;
}

// Chromium PAK v4/v5，末尾哨兵的偏移必须等于实际文件长度，别名必须指向有效项。
function checkPak(read, size) {
  const h = read(0, 12), version = h.readUInt32LE(0);
  if (![4, 5].includes(version) || h[version === 5 ? 4 : 8] > 2) return false;
  const start = version === 5 ? 12 : 9;
  const count = version === 5 ? h.readUInt16LE(8) : h.readUInt32LE(4);
  const aliases = version === 5 ? h.readUInt16LE(10) : 0;
  if (!count || count + aliases > 65535) return false;
  const table = read(start, (count + 1) * 6 + aliases * 4);
  const first = start + table.length;
  if (first >= size || table.readUInt32LE(2) !== first) return false;
  let last = first;
  for (let i = 0; i <= count * 6; i += 6) {
    const offset = table.readUInt32LE(i + 2);
    if (offset < last || offset > size) return false;
    if (i && i < count * 6 && table.readUInt16LE(i) <= table.readUInt16LE(i - 6)) return false;
    last = offset;
  }
  for (let i = (count + 1) * 6; i < table.length; i += 4) {
    if (table.readUInt16LE(i + 2) >= count) return false;
  }
  return last === size && table.readUInt16LE(count * 6) === 0 && read(first, Math.min(128, size - first)).some(Boolean);
}

// 三项独立检查只用于辨认安装形态，不能代替来源、签名核验或发行专项。
function inspectShell(file, platform) {
  if (platform !== process.platform || typeof file !== 'string' || !path.isAbsolute(file)) return null;
  const allowed = (s) => path.basename(s) === shellName(platform)
    && !/(?:^|[\\/])[^\\/]+\.app[\\/]/i.test(s);
  if (!allowed(file) || (platform === 'win32' && !/^[a-z]:[\\/]/i.test(file))) return null;
  try {
    const real = fs.realpathSync.native(file);
    if (!allowed(real)) return null;
    fs.accessSync(real, fs.constants.X_OK);
    const dir = path.dirname(real);
    const check = { darwin: checkMachO, linux: checkElf, win32: checkPe }[platform];
    if (!check || !inspectFile(real, check)
        || !isIcuDataFile(path.join(dir, 'icudtl.dat'))
        || !inspectFile(path.join(dir, 'headless_lib_data.pak'), checkPak)) return null;
    return real;
  } catch {
    return null;
  }
}

export function detectChromeBinary(options = {}) {
  const platform = options.platform || process.platform;
  const {envCandidates, osCandidates} = buildChromeCandidates(options);
  const file = envCandidates[0] || osCandidates[0];
  const resolved = file && inspectShell(file, platform);
  return {
    found: Boolean(resolved), path: resolved || null, platform,
    source: resolved ? (options.explicitPath ? 'arg' : envCandidates.length ? 'env' : 'cache') : null,
    checkedCount: file ? 1 : 0,
    installGuide: resolved ? null : buildChromeMissingGuide(platform),
  };
}

export function requireChromeBinary(options = {}) {
  const result = detectChromeBinary(options);
  if (!result.found) {
    throw Object.assign(new Error(result.installGuide), {
      code: 'CHROME_NOT_FOUND', platform: result.platform, installGuide: result.installGuide,
    });
  }
  return result;
}

const DEFAULT_CHROME_RENDER_TIMEOUT_MS = 30000;

// 不以旧文件或只有 IHDR 的截断文件充当本轮结果。
function checkPng(file, width, height) {
  if (!fs.lstatSync(file).isFile()) throw new Error('渲染产物不是普通文件');
  const png = fs.readFileSync(file);
  if (png.length < 57 || png.toString('hex',0,8) !== '89504e470d0a1a0a'
      || png.readUInt32BE(8) !== 13 || png.toString('ascii',12,16) !== 'IHDR') {
    throw new Error('产物不是有效 PNG');
  }
  if (png.readUInt32BE(16) !== width || png.readUInt32BE(20) !== height) {
    throw new Error(`PNG IHDR 尺寸校验失败，期望 ${width}×${height}`);
  }
  let data = false;
  for (let p=8; p+12<=png.length;) {
    const n=png.readUInt32BE(p), end=p+8+n, kind=png.toString('ascii',p+4,p+8);
    if (end+4 > png.length || crc32(png.subarray(p+4,end)) !== png.readUInt32BE(end)) break;
    if (kind==='IDAT' && n) data=true;
    p=end+4;
    if (kind==='IEND') {
      if (data && !n && p===png.length) return {width, height, bytes: png.length};
      break;
    }
  }
  throw new Error('PNG 数据缺失或校验失败');
}

export function renderHtmlToPngWithChrome({
  chromeBin, htmlPath, outPath, width, height, virtualTimeBudgetMs = 2000,
  timeoutMs = Number(process.env.WB_CHROME_TIMEOUT_MS || DEFAULT_CHROME_RENDER_TIMEOUT_MS),
  execFn = execFileSync,
} = {}) {
  // 测试桩无可执行文件。任何实际路径，包括库调用直接传入的路径，都必须重新校验。
  const bin = execFn !== execFileSync && !chromeBin ? '' : requireChromeBinary({explicitPath: chromeBin}).path;
  const timeout = Number.isFinite(timeoutMs) && timeoutMs >= 1
    ? Math.min(120000, Math.floor(timeoutMs)) : DEFAULT_CHROME_RENDER_TIMEOUT_MS;
  const stage = fs.mkdtempSync(path.join(path.dirname(path.resolve(outPath)), '.wb-shot-'));
  const draft = path.join(stage, 'render.png');
  try {
    runOnce(bin, htmlPath, draft, width, height, virtualTimeBudgetMs, timeout, execFn);
    const meta = checkPng(draft, width, height);
    fs.renameSync(draft, outPath);
    return meta;
  } finally {
    fs.rmSync(stage, {recursive: true, force: true, maxRetries: 3});
  }
}

function runOnce(bin, htmlPath, outPath, width, height, virtualTimeBudgetMs, timeout, execFn) {
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-chrome-profile-'));
  try {
    const env = {
      HOME: profileDir, USERPROFILE: profileDir, APPDATA: profileDir, LOCALAPPDATA: profileDir,
      TMPDIR: profileDir, TMP: profileDir, TEMP: profileDir,
      XDG_CACHE_HOME: profileDir, XDG_CONFIG_HOME: profileDir, XDG_DATA_HOME: profileDir,
    };
    for (const k of ['SystemRoot', 'WINDIR', 'LANG', 'LC_ALL', 'TZ']) {
      if (process.env[k]) env[k] = process.env[k];
    }
    execFn(bin, [
      '--headless', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
      '--disable-background-networking', '--disable-sync', '--disable-extensions',
      '--host-resolver-rules=MAP * ~NOTFOUND', '--force-device-scale-factor=1',
      ...(process.platform === 'darwin' ? ['--use-mock-keychain'] : []),
      '--user-data-dir=' + profileDir, '--window-size=' + width + ',' + height,
      '--virtual-time-budget=' + virtualTimeBudgetMs, '--screenshot=' + path.resolve(outPath),
      pathToFileURL(htmlPath).href,
    ], { cwd: profileDir, env, stdio: 'pipe', shell: false, windowsHide: true, timeout, killSignal: 'SIGKILL' });
  } catch (err) {
    if (err?.code === 'ETIMEDOUT' || err?.killed) {
      throw Object.assign(new Error('离线渲染超时（' + timeout + 'ms），请检查 WB_CHROME_TIMEOUT_MS'),
        {code: 'CHROME_RENDER_TIMEOUT'});
    }
    throw err;
  } finally {
    fs.rmSync(profileDir, {recursive: true, force: true, maxRetries: 3});
  }
}
