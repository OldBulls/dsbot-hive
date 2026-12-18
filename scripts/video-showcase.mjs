#!/usr/bin/env node
/** 本机只读展厅。启动时只载入核验过的媒体，运行时不把请求路径传给文件系统。 */
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(import.meta.url);
const root = resolve(dirname(script), '../templates/video-components/showcase');
function load(name) {
  const file = join(root, name);
  if (realpathSync(file) !== join(realpathSync(root), name)) throw Error('不支持链接文件');
  return readFileSync(file);
}

function loadShowcase() {
  const index = load('index.html');
  const files = new Map([['/', index], ['/index.html', index]]);
  const assets = JSON.parse(load('assets.json'));
  if (Object.keys(assets).length !== 76) throw Error('展厅清单不完整');
  for (const [name, hash] of Object.entries(assets)) {
    if (!/^assets\/(adapted|p0)\/[\w.-]+\.(png|mp4)$/.test(name)) throw Error('预览文件名无效');
    const data = load(name);
    if (createHash('sha256').update(data).digest('hex') !== hash) throw Error('预览校验失败 ' + name);
    files.set('/' + name, data);
  }

  return files;
}

export function createShowcaseServer() {
  const files = loadShowcase();
  return createServer((req, res) => {
    const fail = code => res.writeHead(code).end();
    if (req.headers.host !== '127.0.0.1:' + req.socket.localPort) return fail(403);
    if (req.headers.origin !== undefined && req.headers.origin !== 'http://' + req.headers.host) return fail(403);
    if (!['GET', 'HEAD'].includes(req.method)) return fail(405);
    const key = req.url.split('?')[0];
    const data = files.get(key);
    if (!data) return fail(404);
    const type = key.endsWith('.mp4') ? 'video/mp4' : key.endsWith('.png') ? 'image/png' : 'text/html; charset=utf-8';
    res.setHeader('Content-Type', type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Accept-Ranges', 'bytes');
    let start = 0, end = data.length - 1;
    if (req.headers.range !== undefined) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
      if (match && (match[1] || match[2])) {
        start = match[1] ? Number(match[1]) : Math.max(0, data.length - Number(match[2]));
        if (match[1] && match[2]) end = Math.min(end, Number(match[2]));
      } else start = data.length;
      if (start > end) {
        res.setHeader('Content-Range', 'bytes */' + data.length);
        return fail(416);
      }
      res.statusCode = 206;
      res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + data.length);
    }
    res.setHeader('Content-Length', end - start + 1);
    res.end(req.method === 'HEAD' ? undefined : data.subarray(start, end + 1));
  });
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(script)) {
  const args = process.argv.slice(2);
  const help = '用法：node scripts/video-showcase.mjs [--port 端口]，默认随机端口。--check 只核对预览。只读，按 Ctrl+C 退出。';
  if (args.includes('--help')) console.log(help);
  else if (args.length === 1 && args[0] === '--check') {
    loadShowcase();
    console.log('展厅页面与 76 份预览校验通过');
  } else if (args.length && (args.length !== 2 || args[0] !== '--port' || !/^\d+$/.test(args[1]) || +args[1] > 65535)) {
    console.error(help);
    process.exitCode = 2;
  } else {
    const server = createShowcaseServer();
    server.on('error', err => { console.error('展厅启动失败', err.code); process.exitCode = 1; });
    server.listen(Number(args[1] || 0), '127.0.0.1', () => {
      console.log('视频组件库 · 效果展厅 http://127.0.0.1:' + server.address().port + '/');
    });
  }
}
