import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fetchMedia, runBrowser } from '../fetch-ego-media.mjs';
import { cliCommand } from '../probe-image-gen.mjs';
import { publicMedia, routes, publicNetwork } from '../lib/public-media.mjs';
import {
  resolveShare,
  safeText,
  identify,
  selectMedia,
  fetchInPage,
  roundSource,
} from '../lib/ego-media-page.mjs';

const link = 'https://www.douyin.com/video/123456';
const marker = 'PRIVATE_TEST_MARKER';
const audio = 'https://v.douyinvod.com/media-audio/test.mp4?x=' + marker;
const video = 'https://v.douyinvod.com/media-video/test.mp4';
const target = identify(link);
const view = {
  players: 1,
  downloadAllowed: true,
  items: [{ url: video }, { url: audio }, { url: audio }],
  duration: 6,
  title: '学习笔记',
  author: '老师',
};
const cfg = { ...target, file: '测试 目录/接收文件', media: 'audio' };
const page = (overrides = {}) => ({
  goto: async () => {},
  url: async () => link,
  waitForFunction: async () => true,
  evaluate: async () => view,
  fetch: async () => ({ ok: true, status: 200 }),
  ...overrides,
});
function temp(t) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'media-test-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  return out;
}

test('分享口令、短链与多平台详情页，去除跟踪参数', () => {
  assert.deepEqual(identify('复制 ' + link + '?x=' + marker + ' 到浏览器'), target);
  assert.equal(identify('https://v.douyin.com/Ab12_/').platform, '抖音');
  assert.equal(identify('https://www.xiaohongshu.com/explore/abc12').platform, '小红书');
  assert.equal(identify('https://www.bilibili.com/video/BVabc').platform, '哔哩哔哩');
  assert.equal(
    identify('https://www.youtube.com/watch?v=01234567890&x=1').url,
    'https://www.youtube.com/watch?v=01234567890',
  );
  for (const bad of [
    'file:///tmp/demo',
    link + ' ' + link,
    'https://www.douyin.com.other.invalid/video/123',
    'https://name@www.douyin.com/video/1',
    'https://www.douyin.com/',
  ])
    assert.equal(identify(bad), null);
});

test('音频优先去重，视频可供提取音轨，拒绝混用不同作品', () => {
  const pick = (v, type = 'audio') => selectMedia(v, target.mediaHosts, type);
  assert.deepEqual(pick(view), { type: 'audio', url: audio });
  assert.equal(pick(view, 'video').url, video);
  assert.equal(pick({ ...view, items: [{ url: video }] }).type, 'video');
  assert.equal(pick({ ...view, items: [{ url: audio }] }, 'video'), null);
  for (const changes of [
    { players: 2 },
    { blocked: 'login' },
    { downloadAllowed: false },
    { items: [] },
    { items: [{ url: video }, { url: video + '?other=1' }] },
    { items: [{ url: 'https://other.invalid/media-audio/test.mp4' }] },
  ])
    assert.equal(pick({ ...view, ...changes }), null);
});

test('使用页面内保存并仅传递显示字段，不回传原始地址', async () => {
  let seen = false;
  const receipt = await fetchInPage(
    page({
      fetch: async (url, options) => {
        seen = url === audio && options.saveAs === cfg.file && options.timeout > 0;
        return { ok: true, status: 200, headers: { 'content-length': '9' }, url };
      },
    }),
    cfg,
  );
  assert.ok(seen);
  assert.equal(receipt.code, 'saved');
  assert.equal(receipt.expected, 9);
  assert.ok(!JSON.stringify(receipt).includes(marker));
});

test('遇到登录、验证、限制、无视频或错误跳转停止下载', async () => {
  let calls = 0;
  for (const [changes, code] of [
    [{ blocked: 'login' }, 'login'],
    [{ blocked: 'verify' }, 'verify'],
    [{ downloadAllowed: false }, 'restricted'],
    [{ players: 0 }, 'noPlayer'],
    [{ items: [] }, 'noMedia'],
    [{ duration: 1801 }, 'invalid'],
  ]) {
    const r = await fetchInPage(
      page({
        fetch: async () => {
          calls++;
        },
        evaluate: async () => ({ ...view, ...changes }),
      }),
      cfg,
    );
    assert.equal(r.code, code);
  }
  for (const url of ['https://other.invalid/', link + '1']) {
    assert.equal(
      (
        await fetchInPage(
          page({
            url: async () => url,
            fetch: async () => {
              calls++;
            },
          }),
          cfg,
        )
      ).code,
      'wrongPage',
    );
  }
  assert.equal(calls, 0);
});

test('失败、拒绝和部分响应均不可当成成品，拒绝后不换轨重试', async () => {
  for (const status of [401, 403, 429, 206, 500, 0]) {
    let calls = 0;
    const r = await fetchInPage(
      page({
        fetch: async () => {
          calls++;
          if (!status) throw Error(marker);
          return { status, ok: status === 206 };
        },
      }),
      cfg,
    );
    assert.equal(calls, 1);
    assert.ok(['restricted', 'transfer', 'browser'].includes(r.code));
    assert.ok(!JSON.stringify(r).includes(marker));
  }
});

test('在隔离脚本中运行嵌入式入口，中文路径与引号原样传给浏览器', async () => {
  const logs = [];
  const file = "D:\\课程 1\\片段'一.bin";
  let saved;
  const p = page({
    fetch: async (_, o) => {
      saved = o.saveAs;
      return { ok: true, status: 200 };
    },
  });
  const script = roundSource({ ...cfg, file }, '素材', 'result:');
  await vm.runInNewContext('(async()=>{' + script + '})()', {
    URL,
    console: { log: (line) => logs.push(line) },
    createTaskSpace: async () => ({ page: () => p }),
  });
  assert.equal(saved, file);
  assert.equal(logs.length, 1);
  assert.ok(!logs.join('').includes(marker));
  assert.equal(JSON.parse(logs[0].slice(7)).code, 'saved');
});

test('命令不可用或未返回预期结果，隐藏子进程原始输出', () => {
  assert.equal(runBrowser(cfg, () => marker, '').code, 'missing');
  assert.deepEqual(
    runBrowser(cfg, () => marker, 'mock'),
    { code: 'browser' },
  );
});

test('结果私有且只留下一个文件，缺失或敏感标题与作者不披露', (t) => {
  const out = temp(t);
  let mode;
  const r = fetchMedia(
    { out, link },
    ({ file }) => {
      fs.writeFileSync(file, 'demo');
      return { code: 'saved', expected: 4, title: audio, author: 'token=' + marker };
    },
    (file, dest) => {
      mode = fs.statSync(file).mode & 0o777;
      fs.copyFileSync(file, dest);
      return { code: 'ok', bytes: 4, duration: 6, hasAudio: true };
    },
  );
  assert.equal(r.ok, true);
  assert.equal(r.bytes, fs.statSync(r.file).size);
  assert.equal(r.title, null);
  assert.equal(r.author, null);
  assert.ok(!JSON.stringify(r).includes(marker));
  assert.deepEqual(fs.readdirSync(path.dirname(r.file)), ['audio.wav']);
  if (process.platform !== 'win32') {
    assert.equal(mode, 0o600);
    assert.equal(fs.statSync(r.file).mode & 0o777, 0o600);
    assert.equal(fs.statSync(path.dirname(r.file)).mode & 0o777, 0o700);
  }
});

test('没有落盘、长度不符、受限、媒体无效、执行异常均清理本次目录', (t) => {
  const out = temp(t);
  fs.writeFileSync(path.join(out, 'keep'), 'ok');
  for (const code of ['empty', 'short', 'login', 'verify', 'restricted', 'saved', 'error']) {
    const r = fetchMedia(
      { out, link },
      ({ file }) => {
        if (code !== 'empty') fs.writeFileSync(file, 'partial');
        if (code === 'error') throw Error(marker);
        return {
          code: ['empty', 'short'].includes(code) ? 'saved' : code,
          expected: code === 'short' ? 100 : null,
        };
      },
      () => ({ code: 'invalid' }),
    );
    assert.equal(r.ok, false);
    assert.equal(r.file, null);
    assert.ok(!JSON.stringify(r).includes(marker));
    assert.deepEqual(fs.readdirSync(out), ['keep']);
  }
});

test('非法选项不回显，脚本无登录信息接口', () => {
  const script = fileURLToPath(new URL('../fetch-ego-media.mjs', import.meta.url));
  const r = spawnSync(process.execPath, [script, link, '--media', marker], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.equal(JSON.parse(r.stdout).ok, false);
  assert.ok(!(r.stdout + r.stderr).includes(marker));
  for (const file of [
    script,
    new URL('../lib/ego-media-page.mjs', import.meta.url),
    new URL('../lib/public-media.mjs', import.meta.url),
  ])
    assert.doesNotMatch(
      fs.readFileSync(file, 'utf8'),
      /\.cdp\(|document\.cookie|--cookies|localStorage|sessionStorage/,
    );
});

test('页面观察只使用已允许下载的单个播放器，遇登录或禁用即停止', async () => {
  const el = {
    getBoundingClientRect: () => ({ width: 20, height: 20, left: 0, right: 20, top: 0, bottom: 20 }),
    matches: () => false,
    closest: () => null,
    getAttribute: () => null,
    innerText: '下载视频',
  };
  const player = { ...el, currentSrc: 'blob:example', duration: 6 };
  const doc = {
    body: { innerText: '下载视频' },
    title: '示例',
    querySelectorAll: (s) => (s === 'video' ? [player] : s.startsWith('button') ? [el] : []),
  };
  let requested = 0;
  const world = {
    document: doc,
    innerWidth: 300,
    innerHeight: 300,
    getComputedStyle: () => ({}),
    performance: { getEntriesByType: () => [{ name: video }, { name: audio }, { name: audio }] },
  };
  const p = page({
    evaluate: async (fn) => vm.runInNewContext('(' + fn.toString() + ')()', world),
    fetch: async (url) => {
      requested++;
      return { ok: url === audio + '&aweme_id=123456' || url === video, status: 200 };
    },
  });
  assert.equal((await fetchInPage(p, cfg)).code, 'restricted');
  const area = { ...doc, getAttribute: (k) => (k === 'data-aweme-id' ? '123456' : null) };
  player.closest = () => area;
  el.closest = () => doc;
  assert.equal((await fetchInPage(p, cfg)).code, 'restricted');
  el.closest = () => area;
  el.getAttribute = (k) => (k === 'aria-controls' ? 'other' : null);
  assert.equal((await fetchInPage(p, cfg)).code, 'restricted');
  el.getAttribute = () => null;
  assert.equal((await fetchInPage(p, cfg)).code, 'noMedia');
  world.URL = URL;
  world.performance.getEntriesByType = () => [{ name: audio + '&aweme_id=321' }];
  assert.equal((await fetchInPage(p, cfg)).code, 'noMedia');
  world.performance.getEntriesByType = () => [
    { name: audio + '&aweme_id=321' },
    { name: audio + '&aweme_id=123456' },
  ];
  assert.equal((await fetchInPage(p, cfg)).code, 'saved');
  el.matches = (s) => s.startsWith('a[download]');
  el.href = 'blob:unused';
  player.currentSrc = video;
  assert.equal((await fetchInPage(p, cfg)).code, 'saved');
  el.href = 'https://www.douyin.com/download?aweme_id=123456';
  assert.equal((await fetchInPage(p, cfg)).code, 'saved');
  player.currentSrc = 'blob:example';
  assert.equal((await fetchInPage(p, cfg)).code, 'saved');
  player.controlsList = { contains: () => true };
  assert.equal((await fetchInPage(p, cfg)).code, 'restricted');
  doc.body.innerText = '请先登录';
  assert.equal((await fetchInPage(p, cfg)).code, 'login');
  assert.equal(requested, 4);
});

test('命令行桥接只认本次回执，兼容不同输出流并完成收尾', () => {
  let calls = 0;
  const result = runBrowser(
    cfg,
    (_, args, input) => {
      calls++;
      if (calls === 2) return '';
      const token = input.match(/console\.log\("([^"]+)"/)?.[1];
      return marker + '\n' + token + '{"code":"saved"}\n' + marker;
    },
    'fake',
  );
  assert.deepEqual(result, { code: 'saved' });
  assert.equal(calls, 2);
});

const yt = 'https://youtu.be/01234567890';
const bili = 'https://www.bilibili.com/video/BVabc';
const xhs = 'https://www.xiaohongshu.com/explore/abc?xsec_token=' + marker;
const cue = 'WEBVTT\n\n00:00.000 --> 00:01.000\n你好\n';
const convert = (src, dest) => {
  fs.copyFileSync(src, dest);
  return { code: 'ok', duration: 6, hasAudio: true };
};
const saved = ({ file }) => {
  fs.writeFileSync(file, 'demo');
  return { code: 'saved', duration: 6 };
};

test('识别八个平台、公开兜底与分集编号，导航保留必要参数', () => {
  for (const [url, name] of [
    [link, '抖音'],
    [xhs, '小红书'],
    [yt, 'YouTube'],
    [bili, '哔哩哔哩'],
    ['https://www.kuaishou.com/short-video/abc', '快手'],
    ['https://v.kuaishou.com/abc', '快手'],
    ['https://weibo.com/123/a3', '微博'],
    ['https://m.weibo.cn/detail/123', '微博'],
    ['https://mp.weixin.qq.com/s/abc', '公众号'],
    ['https://mp.weixin.qq.com/s?__biz=ab&mid=1&idx=2&sn=x', '公众号'],
    ['https://channels.weixin.qq.com/web/pages/feed?exportkey=abc', '视频号'],
    ['https://weixin.qq.com/sph/123', '视频号'],
    ['https://vimeo.com/123', 'unknown'],
  ])
    assert.equal(identify(url).platform, name);
  assert.equal(identify(xhs).url, xhs);
  assert.equal(identify('转发 http://xhslink.com/a/abc。').url, 'https://xhslink.com/a/abc');
  assert.equal(identify(bili + '?p=2&x=1').url, bili + '?p=2');
  assert.equal(identify(yt).url, 'https://www.youtube.com/watch?v=01234567890');
  assert.equal(safeText('javascript:alert(1)'), null);
  assert.deepEqual(routes(identify(link), 'auto'), ['ego']);
  assert.deepEqual(routes(identify(xhs), 'auto'), ['ego', 'subtitle', 'audio']);
});

test('手动校验短链跳转，不访问站外或循环目标，拒绝后不重试', async () => {
  const short = 'https://b23.tv/test';
  const redirect = (location) => async (_, opts) => {
    assert.equal(opts.redirect, 'manual');
    assert.equal(opts.credentials, 'omit');
    return new Response(null, { status: 302, headers: { location } });
  };
  assert.deepEqual(await resolveShare(short, redirect(bili)), identify(bili));
  assert.deepEqual(await resolveShare('http://t.cn/abc', redirect(yt)), identify(yt));
  assert.deepEqual(await resolveShare('http://xhslink.com/a/abc', redirect(xhs)), identify(xhs));
  for (const url of ['https://example.org/1', link, short])
    assert.equal(await resolveShare(short, redirect(url)), null);
  assert.equal((await resolveShare(short, async () => ({ status: 403 }))).blocked, true);
  assert.equal(
    (
      await resolveShare(short, async () => {
        throw Error(marker);
      })
    ).url,
    short,
  );
});

test('公开作品优先使用有效字幕，只有字幕时也可验收，清理次选与临时文件', (t) => {
  const out = temp(t);
  for (const link of [bili, yt, 'https://vimeo.com/123']) {
    const calls = [];
    const result = fetchMedia(
      { link, out },
      () => assert.fail(),
      convert,
      (target, kind, stage) =>
        publicMedia(target, kind, stage, (args, input) => {
          calls.push(kind);
          assert.equal(input, target.url + '\n');
          for (const flag of ['--ignore-config', '--no-plugin-dirs', '--skip-download', '--write-subs'])
            assert.ok(args.includes(flag));
          fs.writeFileSync(path.join(stage, 'source.zh.vtt'), cue);
          fs.writeFileSync(path.join(stage, 'source.en.srt'), 'other');
          return {
            status: 0,
            stdout: JSON.stringify({ title: '课程', uploader: audio, duration: 6 }),
            stderr: marker,
          };
        }),
    );
    assert.deepEqual(calls, ['subtitle']);
    assert.equal(result.status, 'ok');
    assert.equal(result.method, 'yt-dlp-subtitle');
    assert.equal(result.title, '课程');
    assert.equal(result.author, null);
    assert.equal(result.audioPath, null);
    assert.equal(fs.readFileSync(result.subtitlePath, 'utf8'), cue);
    assert.deepEqual(fs.readdirSync(path.dirname(result.subtitlePath)), ['subtitle.vtt']);
    if (process.platform !== 'win32') assert.equal(fs.statSync(result.subtitlePath).mode & 0o777, 0o600);
    assert.ok(!JSON.stringify(result).includes(marker));
  }
});

test('无字幕、空时间轴或伪字幕转音频，指定音频跳过字幕', (t) => {
  const out = temp(t);
  for (const body of [
    null,
    'WEBVTT\n',
    '<html>错误',
    cue.replace('01.000', '00.000'),
    cue.replace('你好', ' '),
    'force',
  ]) {
    const calls = [];
    const r = fetchMedia(
      { link: yt, out, media: body === 'force' ? 'audio' : 'auto' },
      () => assert.fail(),
      convert,
      (target, kind, stage) =>
        publicMedia(target, kind, stage, () => {
          calls.push(kind);
          if (kind === 'subtitle' && body) fs.writeFileSync(path.join(stage, 'source.zh.vtt'), body);
          if (kind === 'audio') fs.writeFileSync(path.join(stage, 'source.webm'), 'media');
          return { status: 0, stdout: '{}', stderr: '' };
        }),
    );
    assert.deepEqual(calls, body === 'force' ? ['audio'] : ['subtitle', 'audio']);
    assert.equal(r.method, 'yt-dlp-audio');
    assert.equal(r.audioPath, r.file);
    assert.ok(fs.existsSync(r.audioPath));
    assert.equal(r.subtitlePath, null);
  }
});

test('公开路径不可用才用页面，小红书先用页面，再用无私参的公开路径', (t) => {
  const out = temp(t);
  for (const link of [xhs, yt]) {
    const calls = [];
    const r = fetchMedia(
      { link, out },
      (cfg) => {
        calls.push('ego');
        return link === yt ? saved(cfg) : { code: 'noMedia' };
      },
      convert,
      (target, kind, stage) =>
        publicMedia(target, kind, stage, (_, input) => {
          calls.push(kind);
          assert.ok(!input.includes(marker));
          if (link === yt) return null;
          fs.writeFileSync(path.join(stage, 'source.zh.vtt'), cue);
          return { status: 0, stdout: '{}', stderr: '' };
        }),
    );
    assert.deepEqual(calls, link === yt ? ['subtitle', 'audio', 'ego'] : ['ego', 'subtitle']);
    assert.ok(r.ok && (r.audioPath || r.subtitlePath));
    assert.ok(!JSON.stringify(r).includes(marker));
  }
});

test('登录、限制和验证码禁止改道，失败契约稳定且无残留', (t) => {
  const out = temp(t);
  let extra = 0;
  for (const link of [xhs, yt, 'https://example.org/not-supported']) {
    const r = fetchMedia(
      { link, out },
      () => {
        if (link !== xhs) extra++;
        return { code: 'verify' };
      },
      convert,
      (target, kind, dir) => {
        if (link !== yt || kind !== 'subtitle') extra++;
        return publicMedia(target, kind, dir, () => ({ status: 1, stderr: 'HTTP Error 403 ' + marker }));
      },
    );
    assert.equal(r.ok, false);
    assert.equal(r.status, 'error');
    assert.ok(r.nextStep);
    assert.equal(r.audioPath, null);
    assert.equal(r.subtitlePath, null);
    assert.ok(!JSON.stringify(r).includes(marker));
    if (link.includes('example.org')) assert.equal(r.platform, 'unknown');
  }
  assert.equal(extra, 0);
  assert.deepEqual(fs.readdirSync(out), []);
});

test('视频也须有音频，无声或页面无资源时不能假报成功', (t) => {
  const out = temp(t);
  const r = fetchMedia({ link, out, media: 'video' }, saved, convert);
  assert.ok(fs.existsSync(r.videoPath) && fs.existsSync(r.audioPath));
  const silent = fetchMedia({ link, out, media: 'video' }, saved, () => ({ code: 'noTrack' }));
  assert.equal(silent.ok, false);
  const none = fetchMedia(
    { link: bili, out },
    () => ({ code: 'noMedia' }),
    convert,
    () => ({ code: 'unavailable' }),
  );
  assert.equal(none.ok, false);
  assert.match(none.nextStep, /独立音视频/);
  assert.deepEqual(Object.keys(r), Object.keys(none));
  assert.equal(fs.readdirSync(out).length, 1);
});

test('未知平台可导入本地字幕，保留原件，拒绝损坏内容', (t) => {
  const out = temp(t);
  const file = path.join(out, '课程.srt');
  fs.writeFileSync(file, '1\n00:00:00,000 --> 00:00:01,000\n课程\n');
  assert.ok(fetchMedia({ file, out }).subtitlePath);
  assert.ok(fs.existsSync(file));
  fs.writeFileSync(file, 'placeholder');
  assert.equal(fetchMedia({ file, out }).ok, false);
});

test('同一作品音画分轨分别保存并检查字节数，部分响应停止', async (t) => {
  const out = temp(t);
  const seen = [];
  const res = await fetchInPage(
    page({
      fetch: async (url, o) => {
        seen.push(o.saveAs);
        return { ok: true, status: 200, headers: { 'content-length': url === audio ? '8' : '4' } };
      },
    }),
    { ...cfg, media: 'video', file: 'v', audioFile: 'a' },
  );
  assert.deepEqual(seen, ['v', 'a']);
  assert.equal(res.audioExpected, 8);
  for (const bytes of [7, 8]) {
    const result = fetchMedia(
      { link, out, media: 'video' },
      ({ file, audioFile }) => {
        fs.writeFileSync(file, '1234');
        fs.writeFileSync(audioFile, Buffer.alloc(bytes));
        return res;
      },
      convert,
    );
    assert.equal(result.ok, bytes === 8);
    if (result.ok) assert.equal(fs.statSync(result.audioPath).size, 8);
  }
});

test('Windows 包装器只传固定参数，页面脚本和路径均走标准输入', () => {
  const bin = 'C:\\工具 目录\\ego-browser.cmd';
  let calls = 0;
  const r = runBrowser(
    { ...cfg, file: 'C:\\我的资料\\课程 & 练习.mp4' },
    (exe, args, stdin) => {
      calls++;
      assert.deepEqual(args, ['nodejs']);
      const [command, argv, verbatim] = cliCommand(exe, args, true);
      assert.equal(command, 'cmd.exe');
      assert.equal(verbatim, true);
      assert.equal(argv.at(-1), '""' + bin + '" nodejs"');
      if (calls === 2) {
        assert.match(stdin, /task\.finish/);
        return '';
      }
      assert.ok(stdin.includes('课程 & 练习.mp4'));
      return stdin.match(/console\.log\("([^"]+)"/)[1] + '{"code":"saved"}';
    },
    bin,
  );
  assert.equal(calls, 2);
  assert.equal(r.code, 'saved');
});

test('下载页无媒体时才使用播放器候选，保留授权、归属和歧义限制', () => {
  const fallback = { ...view, items: [{ url: 'https://www.douyin.com/download' }], playerItems: [{ url: video }] };
  const pick = (v) => selectMedia(v, target.mediaHosts, 'audio');
  assert.equal(pick(fallback).url, video);
  assert.equal(pick({ ...fallback, downloadAllowed: false }), null);
  assert.equal(pick({ ...fallback, items: [{ url: audio }, { url: audio + '&v=2' }] }), null);
  assert.equal(pick({ ...fallback, items: [{ url: audio }] }).url, audio);
  assert.equal(pick({ ...fallback, playerItems: [{ url: 'https://other.invalid/test.mp4' }] }), null);
});

test('公开下载只接收无认证代理与存在的证书，排除凭据和多余变量', (t) => {
  const out = temp(t);
  const file = path.join(out, 'cert.pem');
  fs.writeFileSync(file, 'fixture');
  const env = { HTTPS_PROXY: 'http://proxy.invalid:3128', NO_PROXY: 'localhost,127.0.0.1', SSL_CERT_FILE: file };
  assert.deepEqual(publicNetwork({ ...env, OTHER: marker }), env);
  assert.deepEqual(publicNetwork({ http_proxy: env.HTTPS_PROXY }), { HTTP_PROXY: env.HTTPS_PROXY });
  for (const bad of [
    { HTTPS_PROXY: 'http://user@proxy.invalid' },
    { HTTP_PROXY: 'https://proxy.invalid/?x=' + marker },
    { ALL_PROXY: 'file:///invalid' },
    { NO_PROXY: 'abc@def' },
    { REQUESTS_CA_BUNDLE: file + '.missing' },
  ])
    assert.equal(publicNetwork(bad), null);
});
