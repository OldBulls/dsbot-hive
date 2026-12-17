#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { cliCommand } from './probe-image-gen.mjs';
import { routes, publicMedia, validCaption, publicNetwork } from './lib/public-media.mjs';
import { resolveShare, identify, roundSource, safeText } from './lib/ego-media-page.mjs';

const tips = {
  network:
    '请检查公开下载工具使用的代理和本地证书配置。需要认证代理时请由管理员配置或直接导入已授权文件，不要发送凭据。',
  usage: '请提供一条支持的作品分享链接或用 --file 指定已获授权的本地文件。用 --help 查看用法。',
  tools: '请先按阶段 3 安装 FFmpeg 并确认 ffmpeg、ffprobe 都能执行。',
  missing:
    '请启动 ego-lite 并检查 ego-browser。如未安装，可从 https://lite.ego.app/ 获取，也可用 --file 导入已有文件。',
  browser: '未完成页面操作。请检查 ego-lite 连接并在原页面确认状态，必要时用 --file 导入官方导出文件。',
  login: '请在 ego-lite 中自行登录后再试，不要发送登录信息。',
  verify: '请在 ego-lite 中自行完成页面验证后再试。无法验证时停止。',
  restricted: '页面未提供明确的下载许可或访问受限。请使用平台允许的导出功能，或用 --file 导入有权使用的素材。',
  wrongPage: '未打开对应作品。请提供作品详情页链接。',
  noPlayer: '未找到唯一可见的视频，请在 ego-lite 打开单条视频详情页后重试。',
  noMedia: '未找到可确认归属的独立音视频，可能只有分段播放。请使用平台提供的导出功能。',
  transfer: '下载失败或只收到部分数据，请检查网络或改用平台导出文件。',
  invalid: '文件缺失、过大或无法完整解码，请检查下载结果。单文件上限 150 MiB、30 分钟。',
  noTrack: '素材中没有所需的有效音轨或画面，请换用包含对应轨道的授权文件。',
  storage: '请检查本地文件、输出目录权限及可用空间。',
  cleanup: '临时目录未能完全清理，请检查本次输出目录内的临时文件。',
};
const limit = 150 * 1024 ** 2;
function executable(name) {
  const dirs = (process.env.PATH || '').split(path.delimiter).filter((d) => path.isAbsolute(d));
  dirs.push(path.join(os.homedir(), '.local', 'bin'));
  if (process.platform === 'darwin') dirs.push('/opt/homebrew/bin', '/usr/local/bin');
  for (const d of dirs) {
    const suffixes = process.platform !== 'win32' ? [''] : name === 'ego-browser' ? ['.exe', '.cmd'] : ['.exe'];
    for (const suffix of suffixes) {
      const bin = path.join(d, name + suffix);
      if (fs.statSync(bin, { throwIfNoEntry: false })?.isFile()) return bin;
    }
  }
}
function invoke(bin, args, input, timeout = 120000, { network, raw } = {}) {
  const cmd = cliCommand(bin, args);
  if (!cmd) return null;
  const [exe, argv, windowsVerbatimArguments] = cmd;
  const env = { ...network };
  for (const k of [
    'PATH',
    'HOME',
    'USERPROFILE',
    'LOCALAPPDATA',
    'APPDATA',
    'SystemRoot',
    'ComSpec',
    'PATHEXT',
    'TMPDIR',
    'TEMP',
    'TMP',
    'LANG',
    'XDG_CONFIG_HOME',
    'XDG_RUNTIME_DIR',
    'DISPLAY',
    'WAYLAND_DISPLAY',
  ])
    if (process.env[k]) env[k] = process.env[k];
  const r = spawnSync(exe, argv, {
    env,
    windowsHide: true,
    windowsVerbatimArguments,
    input,
    timeout,
    encoding: 'utf8',
    maxBuffer: 1024 * 1024,
    stdio: ['pipe', 'pipe', input ? 'pipe' : 'ignore'],
  });
  if (raw) return r;
  if (r.status !== 0 || r.error) return null;
  // Some ego-browser versions route console.log to stderr. Never relay the raw streams.
  return input ? [r.stdout, r.stderr].join('\n') : r.stdout;
}

export function runBrowser(cfg, call = invoke, bin = executable('ego-browser')) {
  if (!bin) return { code: 'missing' };
  const name = '视频素材-' + randomUUID(),
    marker = randomUUID() + ':';
  const output = call(bin, ['nodejs'], roundSource(cfg, name, marker));
  const item = output?.split(/\r?\n/).find((line) => line.startsWith(marker));
  if (!item) return { code: 'browser' };
  let result;
  try {
    result = JSON.parse(item.slice(marker.length));
  } catch {
    return { code: 'browser' };
  }
  if (!['login', 'verify', 'browser'].includes(result.code)) {
    const finish = 'const task=await useTaskSpace(' + JSON.stringify(name) + ');await task.finish({keep:[]});';
    if (call(bin, ['nodejs'], finish, 15000) === null) result.tabWarning = true;
  }
  return result;
}

function checkFile(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  return stat?.isFile() && stat.nlink === 1 && stat.size > 0 && stat.size <= limit ? stat.size : 0;
}
function probe(bin, file) {
  const raw = invoke(
    bin,
    [
      '-v',
      'error',
      '-protocol_whitelist',
      'file',
      '-format_whitelist',
      'mov,matroska,webm,mp3,wav,aac,flac,ogg',
      '-show_entries',
      'stream=codec_type,duration:stream_disposition=attached_pic:format=duration',
      '-of',
      'json',
      file,
    ],
    undefined,
    20000,
  );
  try {
    const info = JSON.parse(raw);
    const seconds = Number(info.format.duration);
    if (!(seconds > 0 && seconds <= 1800)) return null;
    return {
      seconds,
      audio: info.streams.some((s) => s.codec_type === 'audio'),
      video: info.streams.some((s) => s.codec_type === 'video' && !s.disposition?.attached_pic),
    };
  } catch {
    return null;
  }
}
function render(input, dest, media, tools, expectedSeconds) {
  const before = probe(tools.probe, input);
  if (!before) return { code: 'invalid' };
  if (!before[media]) return { code: 'noTrack' };
  const args = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-xerror',
    '-nostdin',
    '-n',
    '-protocol_whitelist',
    'file',
    '-format_whitelist',
    'mov,matroska,webm,mp3,wav,aac,flac,ogg',
    '-i',
    input,
    '-map_metadata',
    '-1',
    '-map_chapters',
    '-1',
  ];
  if (media === 'audio') args.push('-map', '0:a:0', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le');
  else args.push('-map', '0:V:0', '-map', '0:a:0?', '-c', 'copy');
  const saved = invoke(tools.convert, [...args, '-fs', String(limit), dest]);
  const bytes = checkFile(dest);
  if (saved === null || !bytes || bytes >= limit) return { code: 'invalid' };
  const after = probe(tools.probe, dest);
  if (
    !after?.[media] ||
    Math.abs(after.seconds - before.seconds) > 1 ||
    (expectedSeconds > 0 && Math.abs(after.seconds - expectedSeconds) > 1)
  )
    return { code: 'transfer' };
  return { code: 'ok', bytes, duration: after.seconds, hasAudio: after.audio };
}

function download(target, kind, stage) {
  const bin = executable('yt-dlp');
  if (!bin) return { code: 'unavailable' };
  const network = publicNetwork(process.env);
  if (!network) return { code: 'network' };
  return publicMedia(target, kind, stage, (args, input) =>
    invoke(bin, args, input, 120000, { network, raw: true }),
  );
}

export function fetchMedia(
  { link, file, out, media = 'auto' },
  browser = runBrowser,
  processFile = render,
  open = download,
  target = identify(link),
) {
  const validMedia = ['auto', 'audio', 'video'].includes(media);
  const platform = file ? '本地' : target?.platform || 'unknown';
  const empty = {
    ok: false,
    status: 'error',
    platform,
    method: null,
    media: validMedia ? media : null,
    file: null,
    audioPath: null,
    subtitlePath: null,
    videoPath: null,
    bytes: 0,
    title: null,
    author: null,
    duration: null,
    hasAudio: false,
    lifecycle: null,
  };
  function fail(code) {
    const nextStep = Object.hasOwn(tips, code) ? tips[code] : tips.browser;
    return { ...empty, nextStep, guidance: nextStep };
  }
  if (!validMedia || (file ? link !== undefined : !target)) return fail('usage');
  if (target?.blocked) return fail('restricted');
  const choices = file ? ['local'] : routes(target, media);
  if (!choices.length) return fail('usage');
  let dir,
    success = false;
  try {
    const tools = { probe: executable('ffprobe'), convert: executable('ffmpeg') };
    if (file && (/^(?:[a-z]+:\/\/|[\\/]{2})/i.test(file) || !checkFile(file))) return fail('invalid');
    const base = out ? path.resolve(out) : os.tmpdir();
    fs.mkdirSync(base, { recursive: true, mode: 0o700 });
    dir = fs.mkdtempSync(path.join(base, 'ego-media-'));
    fs.chmodSync(dir, 0o700);
    const mode = media === 'video' ? 'video' : 'audio';
    let last = 'noMedia';
    for (const kind of choices) {
      const local = kind === 'local',
        ego = kind === 'ego';
      const caption = local && /\.(vtt|srt)$/i.test(file);
      if (caption && media !== 'auto') return fail('noTrack');
      if (!caption && kind !== 'subtitle' && processFile === render && (!tools.probe || !tools.convert)) {
        last = 'tools';
        continue;
      }
      const stage = fs.mkdtempSync(path.join(dir, 'work-'));
      try {
        const incoming = local ? path.resolve(file) : path.join(stage, 'incoming.bin');
        const audioFile = path.join(stage, 'companion.bin');
        const receipt = local
          ? { code: caption ? 'caption' : 'saved' }
          : ego
            ? browser({ ...target, media: mode, file: incoming, audioFile })
            : open(target, kind, stage);
        if (!['saved', 'caption'].includes(receipt.code)) {
          if (!['noMedia', 'noPlayer', 'transfer', 'missing', 'unavailable', 'browser'].includes(receipt.code))
            return fail(receipt.code);
          if (receipt.code !== 'unavailable') last = receipt.code;
          continue;
        }
        const input = receipt.input || incoming;
        const size = checkFile(input);
        if (!size || (receipt.expected && receipt.expected !== size)) {
          last = 'transfer';
          continue;
        }
        if (!local) fs.chmodSync(input, 0o600);
        const sub = receipt.code === 'caption';
        let detail = { duration: receipt.duration || null };
        const audioPath = sub ? null : path.join(dir, 'audio.wav');
        const videoPath = !sub && mode === 'video' ? path.join(dir, 'video.mp4') : null;
        const subtitlePath = sub ? path.join(dir, 'subtitle' + path.extname(input).toLowerCase()) : null;
        const dest = subtitlePath || videoPath || audioPath;
        if (sub) {
          if (!validCaption(input)) {
            last = 'invalid';
            continue;
          }
          fs.copyFileSync(input, dest, fs.constants.COPYFILE_EXCL);
        } else {
          const audio = path.join(stage, 'audio.wav');
          if (receipt.paired) {
            const bytes = checkFile(audioFile);
            if (!bytes || (receipt.audioExpected && receipt.audioExpected !== bytes)) {
              last = 'transfer';
              continue;
            }
            fs.chmodSync(audioFile, 0o600);
          }
          detail = processFile(receipt.paired ? audioFile : input, audio, 'audio', tools, receipt.duration);
          if (detail.code !== 'ok' || !checkFile(audio)) {
            last = detail.code === 'ok' ? 'invalid' : detail.code;
            continue;
          }
          if (videoPath) {
            const video = path.join(stage, 'video.mp4');
            const result = processFile(input, video, 'video', tools, receipt.duration);
            if (result.code !== 'ok' || !checkFile(video)) {
              last = result.code === 'ok' ? 'invalid' : result.code;
              continue;
            }
            fs.renameSync(video, videoPath);
          }
          fs.renameSync(audio, audioPath);
        }
        for (const name of [subtitlePath, audioPath, videoPath]) if (name) fs.chmodSync(name, 0o600);
        const nextStep = receipt.tabWarning
          ? '请手动检查并关闭本次素材标签页。'
          : sub
            ? '字幕已就绪，请核对时间轴和正文。'
            : videoPath
              ? '音频和视频已就绪，请继续抽帧核对。'
              : '音频已就绪，可交给本地转写。';
        const answer = {
          ...empty,
          ok: true,
          status: 'ok',
          method: local ? 'local' : ego ? 'ego-lite' : 'yt-dlp-' + kind,
          media: sub ? 'subtitle' : mode,
          file: dest,
          audioPath,
          subtitlePath,
          videoPath,
          bytes: checkFile(dest),
          title: safeText(receipt.title),
          author: safeText(receipt.author),
          duration: detail.duration,
          hasAudio: !!audioPath,
          lifecycle: out
            ? '保留在指定目录，使用结束后自行清理。'
            : '保留在系统临时目录供转写，可能由系统清理。用完删除本次输出。',
          nextStep,
          guidance: nextStep,
        };
        success = true;
        return answer;
      } finally {
        fs.rmSync(stage, { recursive: true, force: true });
      }
    }
    return fail(last);
  } catch {
    success = false;
    return fail('storage');
  } finally {
    if (dir && !success) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        return fail('cleanup');
      }
    }
  }
}

if (
  process.argv[1] &&
  fs.existsSync(process.argv[1]) &&
  fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  let result;
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: {
        out: { type: 'string' },
        file: { type: 'string' },
        media: { type: 'string' },
        json: { type: 'boolean' },
        help: { type: 'boolean' },
      },
    });
    if (values.help)
      console.log(
        'node scripts/fetch-ego-media.mjs "分享链接" [--out 目录] [--media auto|audio|video] [--json]，本地导入用 --file "文件" 代替链接。',
      );
    else {
      if (positionals.length > 1 || (values.file !== undefined && !values.file)) throw new Error();
      if (values.media !== undefined && !['auto', 'audio', 'video'].includes(values.media)) throw new Error();
      const link = positionals[0];
      result = fetchMedia(
        { ...values, link },
        runBrowser,
        render,
        download,
        values.file ? null : await resolveShare(link),
      );
    }
  } catch {
    result = fetchMedia({});
  }
  if (result) {
    console.log(JSON.stringify(result));
    if (!result.ok) process.exitCode = 1;
  }
}
