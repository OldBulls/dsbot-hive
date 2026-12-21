#!/usr/bin/env node
/**
 * 极简封面/卡片 2 倍高清无头渲染脚本（零硬编码个人路径）
 * 用法：
 *   node render-2x.mjs --input card-3x4.html --output out-card.png --width 1080 --height 1440
 *   node render-2x.mjs --input cover-16x9.html --output out-cover.png --width 1920 --height 1080
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function parseArgs(argv) {
  const opts = {
    input: 'card-3x4.html',
    output: 'output-2x.png',
    width: 1080,
    height: 1440,
    scale: 2,
    chrome: process.env.WB_CHROME_PATH || '',
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--input') opts.input = argv[++i] || opts.input;
    else if (k === '--output') opts.output = argv[++i] || opts.output;
    else if (k === '--width') opts.width = Number(argv[++i] || opts.width);
    else if (k === '--height') opts.height = Number(argv[++i] || opts.height);
    else if (k === '--scale') opts.scale = Number(argv[++i] || opts.scale);
    else if (k === '--chrome') opts.chrome = argv[++i] || '';
  }
  return opts;
}

// 模板允许整体复制到独立项目，不依赖底座路径。只接受显式指定的独立无头发行物。
function standalone(executable) {
  const name = process.platform === 'win32' ? 'chrome-headless-shell.exe' : 'chrome-headless-shell';
  if (!path.isAbsolute(executable) || path.basename(executable) !== name) return;
  if (process.platform==='win32' && !/^[a-z]:[\\/]/i.test(executable)) return;
  const file = fs.realpathSync(executable);
  if (path.basename(file)!==name || /\.app[\\/]/i.test(file) || !fs.lstatSync(executable).isFile()) return;
  for (const item of ['icudtl.dat','headless_lib_data.pak']) {
    const stat=fs.lstatSync(path.join(path.dirname(file),item),{throwIfNoEntry:false});
    if (!stat?.isFile() || !stat.size) return;
  }
  const header=Buffer.alloc(4), fd=fs.openSync(file,'r');
  try { fs.readSync(fd,header,0,4,0); } finally { fs.closeSync(fd); }
  const magic=header.toString('hex');
  const native=process.platform==='darwin' ? ['cffaedfe','cafebabe','cafebabf'].includes(magic)
    : process.platform==='win32' ? magic.startsWith('4d5a') : process.platform==='linux' && magic==='7f454c46';
  if (!native) return;
  fs.accessSync(file, fs.constants.X_OK);
  return file;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const inputAbs = path.resolve(opts.input);
  const outputAbs = path.resolve(opts.output);

  if (!fs.existsSync(inputAbs)) {
    console.error(`输入模板不存在：${inputAbs}`);
    process.exit(1);
  }
  if (!Number.isFinite(opts.width) || !Number.isFinite(opts.height) || opts.width <= 0 || opts.height <= 0) {
    console.error('宽高参数必须为正整数。');
    process.exit(1);
  }

  let chromeBin;
  try { chromeBin = standalone(opts.chrome); } catch (e) { console.error(e.code); }
  if (!chromeBin) {
    console.error('仅支持独立 chrome-headless-shell，请用 --chrome 或 WB_CHROME_PATH 指定可信安装包的绝对路径。');
    process.exit(1);
  }

  fs.mkdirSync(path.dirname(outputAbs), { recursive: true });
  const fileUrl = pathToFileURL(inputAbs).href;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'poster-render-'));
  const png = path.join(home, 'result.png');
  const args = [
    '--headless', '--disable-background-networking', '--no-first-run',
    '--password-store=basic', '--use-mock-keychain',
    '--host-resolver-rules=MAP * ~NOTFOUND', '--no-proxy-server',
    '--user-data-dir=' + path.join(home, 'profile'),
    '--disable-gpu',
    '--hide-scrollbars',
    `--window-size=${opts.width},${opts.height}`,
    `--force-device-scale-factor=${opts.scale}`,
    `--screenshot=${png}`,
    fileUrl,
  ];

  try {
    const proc = spawnSync(chromeBin, args, {
      cwd: home, timeout: 60000, killSignal: 'SIGKILL', windowsHide: true,
      env: { HOME: home, USERPROFILE: home, TEMP: home, TMP: home, TMPDIR: home,
        SystemRoot: process.env.SystemRoot || '', LOCALAPPDATA:home, APPDATA:home,
        XDG_CONFIG_HOME:home, XDG_CACHE_HOME:home },
    });
    if (proc.status !== 0) throw Error('独立渲染失败，未尝试其他浏览器。');
    const data = fs.readFileSync(png);
    if (data.length < 33 || data.toString('hex',0,8) !== '89504e470d0a1a0a' ||
        data.readUInt32BE(16) !== opts.width * opts.scale ||
        data.readUInt32BE(20) !== opts.height * opts.scale) throw Error('渲染结果的格式或像素尺寸不符。');
    fs.writeFileSync(outputAbs, data);
  } finally {
    fs.rmSync(home, {recursive:true, force:true});
  }

  const sizeBytes = fs.statSync(outputAbs).size;
  console.log(
    JSON.stringify(
      {
        ok: true,
        input: path.basename(inputAbs),
        output: outputAbs,
        logicalSize: `${opts.width}x${opts.height}`,
        scale: opts.scale,
        pixelSize: `${opts.width * opts.scale}x${opts.height * opts.scale}`,
        bytes: sizeBytes,
      },
      null,
      2
    )
  );
}

main();
