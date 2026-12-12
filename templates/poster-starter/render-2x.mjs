#!/usr/bin/env node
/**
 * 极简封面/卡片 2 倍高清无头渲染脚本（零硬编码个人路径）
 * 用法：
 *   node render-2x.mjs --input card-3x4.html --output out-card.png --width 1080 --height 1440
 *   node render-2x.mjs --input cover-16x9.html --output out-cover.png --width 1920 --height 1080
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

function parseArgs(argv) {
  const opts = {
    input: 'card-3x4.html',
    output: 'output-2x.png',
    width: 1080,
    height: 1440,
    scale: 2,
    chrome: process.env.CHROME_BIN || '',
  };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--input') opts.input = argv[++i] || opts.input;
    else if (k === '--output') opts.output = argv[++i] || opts.output;
    else if (k === '--width') opts.width = Number(argv[++i] || opts.width);
    else if (k === '--height') opts.height = Number(argv[++i] || opts.height);
    else if (k === '--scale') opts.scale = Number(argv[++i] || opts.scale);
    else if (k === '--chrome') opts.chrome = argv[++i] || opts.chrome;
  }
  return opts;
}

function detectChromeBinary(explicitBin) {
  if (explicitBin && fs.existsSync(explicitBin)) return explicitBin;
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }
  return '';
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

  const chromeBin = detectChromeBinary(opts.chrome);
  if (!chromeBin) {
    console.error('未检测到本机 Chrome/Edge/Chromium，请通过 --chrome <路径> 或环境变量 CHROME_BIN 指定。');
    process.exit(1);
  }

  fs.mkdirSync(path.dirname(outputAbs), { recursive: true });
  const fileUrl = pathToFileURL(inputAbs).href;
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    `--window-size=${opts.width},${opts.height}`,
    `--force-device-scale-factor=${opts.scale}`,
    `--screenshot=${outputAbs}`,
    fileUrl,
  ];

  const proc = spawnSync(chromeBin, args, { encoding: 'utf8' });
  if (proc.status !== 0 || !fs.existsSync(outputAbs)) {
    console.error('无头渲染失败：', proc.stderr || proc.stdout || `exit ${proc.status}`);
    process.exit(1);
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
