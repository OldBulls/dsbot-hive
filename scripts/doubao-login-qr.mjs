#!/usr/bin/env node
// 只显示官方命令临时生成的本机图片。登录和账号验证全部交给豆包 CLI。
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';

const help = '用法：node scripts/doubao-login-qr.mjs\n先安装豆包 CLI。只在本机打开显示的地址，用手机豆包扫码。约 60 秒换码，最多 10 次。按 Ctrl+C 停止。请勿转发页面或二维码。';
if (process.argv.length > 2) {
  console.log(help);
  process.exit(['--help', '-h'].includes(process.argv[2]) ? 0 : 2);
}

const page = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>豆包扫码登录</title>
<style>body{margin:10vh auto;text-align:center;font:16px/1.7 system-ui;color:#17263c}
h1{font-size:24px}p{color:#496078}img{width:min(75vw,320px);image-rendering:pixelated}</style>
<h1>请用手机豆包扫码确认</h1><img hidden alt="本机登录二维码">
<p role="status">正在准备二维码…</p><small>请勿转发二维码或本页地址</small>
<script>
const img=document.querySelector('img'), tip=document.querySelector('p');
async function poll(){
  try {
    const r=await fetch('status',{cache:'no-store'});
    if(!r.ok) throw Error();
    const s=await r.json();
    if(s.done){
      document.querySelector('h1').textContent=s.ok?'登录成功 ✓':'未能确认登录';
      tip.textContent=s.ok?'可以关闭本页。':'请回到终端，按提示手工登录。';
      img.remove();return;
    }
    if(s.ready){
      if(img.dataset.n!==String(s.n)){img.src='image/'+s.n;img.dataset.n=s.n}
      img.hidden=false;
      tip.textContent='第 '+s.n+' 张，约 '+s.left+' 秒后换码';
    }else{img.hidden=true;tip.textContent='正在准备或验证，请稍候…'}
    setTimeout(poll,1000);
  }catch{img.remove();tip.textContent='本机服务已结束。请回到终端核对登录状态。'}
}
poll();
</script></html>`;

const root = '/' + randomUUID() + '/';
let host, current, timer, retry, png, expires = 0, n = 0, done = false, ok = false;
const server = createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'");
  const site = req.headers['sec-fetch-site'];
  if (req.method !== 'GET' || req.headers.host !== host ||
      (site && !['none', 'same-origin'].includes(site)) ||
      (req.headers.origin && req.headers.origin !== 'http://' + host)) return res.writeHead(403).end();
  const left = Math.ceil((expires - Date.now()) / 1000);
  const ready = !!png && left > 0 && !done;
  if (req.url === root) return res.writeHead(200, {'Content-Type':'text/html; charset=utf-8'}).end(page);
  if (req.url === root+'status') return res.writeHead(200, {'Content-Type':'application/json'}).end(JSON.stringify({done,ok,n,ready,left:ready?left:0}));
  if (ready && req.url === root+'image/'+n) return res.writeHead(200, {'Content-Type':'image/png'}).end(png);
  res.writeHead(404).end();
});

function finish(success, immediate = false) {
  if (done) return;
  done = true;
  ok = success;
  png = undefined;
  clearTimeout(timer);
  clearTimeout(retry);
  stop(current);
  process.exitCode = success ? 0 : 1;
  console.log(success ? '登录成功 ✓' : '未能确认登录。请手工运行 doubao login --qr=png 并用 doubao auth status --verify 核实。');
  setTimeout(() => { server.close(); server.closeAllConnections(); }, immediate ? 0 : 5000);
}

// Windows 的 npm 入口是 .cmd。直接用 Node 启动官方入口，避免拼接命令行。
function launch(args) {
  const opts = { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true };
  if (process.platform !== 'win32') return spawn('doubao', args, opts);
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!path.isAbsolute(dir)) continue;
    const entry = path.join(dir, 'node_modules', '@bytedance', 'doubao-cli', 'scripts', 'run.cjs');
    if (fs.existsSync(entry)) return spawn(process.execPath, [entry,...args], opts);
  }
  throw Error();
}

function stop(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32' && child.pid) {
    const taskkill = path.join(process.env.SystemRoot, 'System32', 'taskkill.exe');
    spawn(taskkill, ['/pid', String(child.pid), '/T', '/F'], {windowsHide:true,stdio:'ignore'})
      .on('error', () => child.kill());
  } else child.kill();
}

function readImage(file) {
  if (!path.isAbsolute(file) || !/\.png$/i.test(file)) throw Error();
  const base = fs.realpathSync(os.tmpdir()) + path.sep;
  const real = fs.realpathSync(file);
  const st = fs.lstatSync(file);
  if (!real.startsWith(base) || !st.isFile() || st.size > 1024*1024 ||
      (process.getuid && st.uid !== process.getuid())) throw Error();
  const data = fs.readFileSync(real);
  if (data.subarray(0,8).toString('hex') !== '89504e470d0a1a0a') throw Error();
  return data;
}

function run(verify = false) {
  if (done) return;
  let child;
  try {
    child = launch(verify ? ['auth','status','--verify'] : ['login','--qr=png']);
  } catch { return finish(false); }
  current = child;
  let received = false, verified = false;
  const lines = createInterface({input:child.stdout});
  child.once('error', () => finish(false));
  timer = setTimeout(() => finish(false), 30000);
  lines.on('line', line => {
    if (verify && line.includes('登录成功，账号已通过验证')) verified = true;
    if (done || verify || received || !line.startsWith('QR_IMAGE=')) return;
    try { png = readImage(line.slice(9).trim()); }
    catch { return finish(false); }
    received = true;
    ++n;
    expires = Date.now() + 60000;
    clearTimeout(timer);
    timer = setTimeout(() => {
      png = undefined;
      stop(child);
      timer = setTimeout(() => finish(false), 5000);
    },60000);
  });
  child.once('close', code => {
    clearTimeout(timer);
    current = png = undefined;
    if (done) return;
    if (verify) return finish(code === 0 && verified);
    if (code === 0) return run(true);
    if (!received || n >= 10) return finish(false);
    retry = setTimeout(() => run(), 1000);
  });
}

process.once('SIGINT', () => finish(false,true));
process.once('SIGTERM', () => finish(false,true));
server.once('error', () => finish(false,true));
server.listen(0,'127.0.0.1', () => {
  host = '127.0.0.1:' + server.address().port;
  console.log('仅在本机打开，请勿转发。按 Ctrl+C 停止。\nhttp://' + host + root);
  run();
});
