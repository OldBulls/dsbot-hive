#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { engines, models, defaultModel, inspectLocal, execute } from './lib/local-asr.mjs';

const json = process.argv.includes('--json');
function output(result) {
  if (json) console.log(JSON.stringify(result));
  else {
    if (result.machine) {
      const { platform, arch, cores, ram, disk } = result.machine;
      console.log(
        [
          platform,
          arch,
          cores + ' 个逻辑核',
          '内存 ' + ram + ' GiB',
          '可用磁盘 ' + (disk === null ? '未知' : disk + ' GiB'),
        ].join(' · '),
      );
      console.log(
        'Python ' +
          (result.python.map((p) => p.version).join('、') || '未找到') +
          '，FFmpeg ' +
          (result.ffmpeg ? '可用' : '未找到'),
      );
      console.log(result.engine + ' / ' + result.model + (result.installed ? ' 已安装' : ' 待安装'));
    }
    if (result.verified) console.log('本次加载和转写用时 ' + result.elapsedSeconds + ' 秒');
    console.log(result.guidance);
    for (const s of result.segments || []) console.log('[' + s.start + '–' + s.end + '] ' + s.text);
  }
  if (!result.ok) process.exitCode = 1;
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      json: { type: 'boolean' },
      yes: { type: 'boolean' },
      engine: { type: 'string', default: 'auto' },
      model: { type: 'string', default: defaultModel },
      language: { type: 'string', default: 'zh' },
      'word-timestamps': { type: 'boolean', default: false },
      out: { type: 'string' },
      python: { type: 'string' },
      help: { type: 'boolean' },
    },
  });
  const [action = 'probe', input] = positionals;
  if (values.help)
    return output({
      ok: true,
      guidance:
        'node scripts/local-transcribe.mjs probe | setup [--yes] | run "本地文件" [--engine auto|faster-whisper|whisperx|whisper] [--language zh|en|auto] [--word-timestamps] [--out asr.json] [--model large-v3|small] [--python 解释器绝对路径] [--json]。默认 large-v3 约 2.9 GB，至少 16 GiB 内存、8 GiB 可用磁盘（已缓存仅需 0.5 GiB）。仅获准下载后使用 setup --yes。',
    });
  if (
    !['probe', 'setup', 'run'].includes(action) ||
    positionals.length > (action === 'run' ? 2 : 1) ||
    !['auto', ...engines].includes(values.engine) ||
    !models.includes(values.model) ||
    !['zh', 'en', 'auto'].includes(values.language) ||
    (values.out !== undefined && action !== 'run') ||
    (values.python !== undefined && !path.isAbsolute(values.python))
  )
    throw new Error();
  if (
    action === 'run' &&
    (!input ||
      /^(?:[a-z]+:\/\/|[\\/]{2})/i.test(input) ||
      !fs.statSync(input, { throwIfNoEntry: false })?.isFile())
  )
    return output({ ok: false, enabled: false, guidance: '请指定可读取的本地视频或音频文件。' });
  const opts = {
    ...values,
    wordTimestamps: Boolean(values['word-timestamps']),
    action,
    input,
  };
  const ctx = inspectLocal(opts);
  const started = performance.now();
  const result = execute(opts, ctx, { notice: (message) => console.error(message) });
  if (result.verified) result.elapsedSeconds = Math.round((performance.now() - started) / 10) / 100;
  output(result);
}
try {
  main();
} catch {
  output({
    ok: false,
    enabled: false,
    guidance: '请检查参数、文件及目录权限，运行 --help 查看用法，详见分册 29。',
  });
}
