#!/usr/bin/env node
import { parseArgs } from 'node:util';

const usage = [
  'node scripts/video-deps.mjs [probe|recheck] [--json]',
  'node scripts/video-deps.mjs ocr probe|warm [--json]',
  'node scripts/video-deps.mjs ocr setup --yes [--json]',
  'node scripts/video-deps.mjs ocr run "图片.png" ... [--json]',
  '体检与复检只读。仅明确同意联网下载后使用 ocr setup --yes。详见分册 38。',
].join('\n');
const args = process.argv.slice(2);
async function main() {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true, options: {
      json: { type: 'boolean' }, yes: { type: 'boolean' }, help: { type: 'boolean' },
    },
  });
  if (values.help) return { ok: true, guidance: usage };
  const { checkVideo, ocr } = await import('./lib/video-deps.mjs');
  const [command = 'probe', action = 'probe', ...images] = positionals;
  if (['probe', 'recheck'].includes(command) && positionals.length <= 1 && !values.yes)
    return checkVideo(command);
  if (command !== 'ocr' || !['probe', 'setup', 'run', 'warm'].includes(action) ||
      (values.yes && action !== 'setup') || (action === 'run' ? !images.length || images.length > 16 : images.length))
    return { ok: false, status: 'arguments', guidance: usage };
  return { action, ...ocr(action, images, values.yes) };
}

let result;
try { result = await main(); }
catch { result = { ok: false, status: 'error', guidance: '请检查参数、本机环境和技能文件完整性。\n' + usage }; }
if (args.includes('--json')) console.log(JSON.stringify(result));
else if (result.checks) {
  const names = { ffmpeg: 'FFmpeg', ffprobe: '媒体探测', transcription: '本地转写', ocr: '画面文字识别（可选）' };
  for (const [id, check] of Object.entries(result.checks))
    console.log(names[id] + ' · ' + check.guidance);
} else {
  console.log((result.index ? '第 ' + result.index + ' 张 · ' : '') + result.guidance);
  for (const image of result.images || [])
    console.log('第 ' + image.index + ' 张\n' + (image.lines.join('\n') || '未识别到文字'));
}
if (!result.ok) process.exitCode = 1;
