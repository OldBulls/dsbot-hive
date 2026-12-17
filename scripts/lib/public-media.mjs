import fs from 'node:fs';
import path from 'node:path';

// Pass only unauthenticated network settings to the public downloader.
export function publicNetwork(env) {
  const result = {};
  for (const key of [
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'ALL_PROXY',
    'NO_PROXY',
    'SSL_CERT_FILE',
    'REQUESTS_CA_BUNDLE',
  ]) {
    const value = env[key.toLowerCase()] || env[key];
    if (!value) continue;
    if (key === 'NO_PROXY') {
      if (!/^[\w.,:*/\[\] -]+$/.test(value)) return null;
      result[key] = value;
    } else if (key.endsWith('_PROXY')) {
      let url;
      try {
        url = new URL(value);
      } catch {
        return null;
      }
      if (
        !['http:', 'https:', 'socks5:', 'socks5h:'].includes(url.protocol) ||
        !url.hostname ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        !['', '/'].includes(url.pathname)
      )
        return null;
      result[key] = url.protocol + '//' + url.host;
    } else {
      if (!path.isAbsolute(value) || /^[\\/]{2}/.test(value)) return null;
      try {
        if (!fs.statSync(value).isFile()) return null;
      } catch {
        return null;
      }
      result[key] = value;
    }
  }
  return result;
}

export function routes(target, media) {
  const publicFirst = ['哔哩哔哩', 'YouTube', 'unknown'].includes(target.platform);
  const publicFallback = ['小红书', '微博'].includes(target.platform);
  const open = media === 'auto' ? ['subtitle', 'audio'] : [media];
  if (!target.id) return target.platform === 'unknown' ? [] : ['ego'];
  if (publicFirst) return [...open, 'ego'];
  return publicFallback ? ['ego', ...open] : ['ego'];
}

export function validCaption(file) {
  const s = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!s?.isFile() || s.nlink !== 1 || !s.size || s.size > 5 * 1024 ** 2) return false;
  const data = fs
    .readFileSync(file, 'utf8')
    .replace(/^\uFEFF/, '')
    .replaceAll('\r', '');
  if (/\0|<html|<!doctype|<script|\uFFFD/i.test(data)) return false;
  if (/\.vtt$/i.test(file) && !/^WEBVTT(?:\s|$)/.test(data)) return false;
  const seconds = (time) =>
    time
      .replace(',', '.')
      .split(':')
      .reduce((n, k) => 60 * n + Number(k), 0);
  return data.split(/\n[ \t]*\n/).some((cue) => {
    const m = cue.match(
      /^(?:[^\n]*\n)?((?:\d{2,}:)?[0-5]\d:[0-5]\d[.,]\d{3})[ \t]+-->[ \t]+((?:\d{2,}:)?[0-5]\d:[0-5]\d[.,]\d{3})[^\n]*\n([\s\S]+)$/,
    );
    return !!m && seconds(m[1]) < seconds(m[2]) && !!m[3].replace(/<[^>]*>/g, '').trim();
  });
}

// Open, single-work URLs only. Never pass private navigation parameters to another program.
export function publicMedia(target, kind, dir, call) {
  const u = new URL(target.url);
  if (target.platform === '小红书') u.search = '';
  const template = path.join(dir.replaceAll('%', '%%'), 'source.%(ext)s');
  const args = [
    '--ignore-config',
    '--no-plugin-dirs',
    '--no-js-runtimes',
    '--no-cache-dir',
    '--quiet',
    '--no-playlist',
    '--no-progress',
    '--no-overwrites',
    '--no-mtime',
    '--max-filesize',
    '150M',
    '--match-filter',
    '!is_live & duration <=? 1800',
    '--socket-timeout',
    '12',
    '--retries',
    '0',
    '--fragment-retries',
    '0',
    '--abort-on-unavailable-fragments',
    '--print',
    'before_dl:%(.{title,uploader,duration})j',
    '--no-simulate',
    '-o',
    template,
    '--batch-file',
    '-',
  ];
  if (kind === 'subtitle')
    args.push(
      '--skip-download',
      '--write-subs',
      '--write-auto-subs',
      '--sub-langs',
      'zh-Hans,zh,zh-CN,ai-zh,zh-Hant,en,en-orig',
      '--sub-format',
      'vtt/srt',
    );
  else args.push('-f', kind === 'audio' ? 'bestaudio/best' : 'best[ext=mp4]/best');
  const r = call(args, u.href + '\n');
  if (!r) return { code: 'unavailable' };
  if (
    /HTTP Error (?:401|403|429)|forbidden|captcha|sign in|login required|private video|permission denied|登录后|验证码|无权限/i.test(
      r.stderr,
    )
  )
    return { code: 'restricted' };
  if (r.status !== 0 || r.error) return { code: 'unavailable' };
  let meta = {};
  try {
    meta = JSON.parse(r.stdout.trim()) || {};
  } catch {}
  const duration = Number(meta.duration);
  if (duration > 1800) return { code: 'invalid' };
  const info = { title: meta.title, author: meta.uploader, duration: duration > 0 ? duration : null };
  const names = fs.readdirSync(dir);
  if (kind === 'subtitle') {
    for (const lang of ['zh-Hans', 'zh', 'zh-CN', 'ai-zh', 'zh-Hant', 'en', 'en-orig']) {
      const name = names.find((n) => n === 'source.' + lang + '.vtt' || n === 'source.' + lang + '.srt');
      if (name && validCaption(path.join(dir, name)))
        return { ...info, code: 'caption', input: path.join(dir, name) };
    }
    return { code: 'noMedia' };
  }
  const files = names.filter((n) => /^source\.(m4a|webm|mp4|aac|mp3|ogg|opus|flac|mkv|wav)$/i.test(n));
  return files.length === 1 ? { ...info, code: 'saved', input: path.join(dir, files[0]) } : { code: 'noMedia' };
}
