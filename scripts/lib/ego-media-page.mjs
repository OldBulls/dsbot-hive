// These functions also run inside ego-browser's embedded Node runtime.
// Only the final disposition and display fields cross the process boundary.
export function safeText(value) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > 180 ||
    /[\x00-\x1f\x7f\\/?#=%&@]|[a-z][a-z0-9+.-]*:|cookie|bearer|token|session|签名|密钥|[a-z0-9_-]{24,}/i.test(
      value,
    )
  )
    return null;
  return value.trim();
}

export function identify(input) {
  if (typeof input !== 'string' || input.length > 4096) return null;
  const shares = input.match(/https?:\/\/[^\s<>"'，。！？、）】]+/gi);
  if (shares?.length !== 1) return null;
  let u;
  try {
    u = new URL(shares[0].replace(/[),.!;；]+$/, ''));
  } catch {
    return null;
  }
  if (u.protocol === 'http:') u.protocol = 'https:';
  if (u.username || u.password || u.port || u.protocol !== 'https:') return null;
  const host = u.hostname;
  const routes = [
    [
      '抖音',
      ['www.douyin.com', 'douyin.com', 'm.douyin.com', 'www.iesdouyin.com'],
      /^\/(?:share\/)?video\/(\d+)\/?$/,
      ['douyin.com', 'douyinvod.com'],
    ],
    ['抖音', ['v.douyin.com'], /^\/[a-zA-Z0-9_-]+\/?$/, []],
    [
      '小红书',
      ['www.xiaohongshu.com', 'xiaohongshu.com'],
      /^\/(?:explore|discovery\/item)\/([a-zA-Z0-9]+)\/?$/,
      ['xiaohongshu.com', 'xhscdn.com'],
    ],
    ['小红书', ['xhslink.com', 'www.xhslink.com'], /^\/(?:[a-zA-Z]\/)?[a-zA-Z0-9_-]+\/?$/, []],
    [
      '哔哩哔哩',
      ['www.bilibili.com', 'm.bilibili.com', 'bilibili.com'],
      /^\/video\/((?:BV|av)[a-zA-Z0-9]+)\/?$/,
      ['bilibili.com', 'bilivideo.com'],
    ],
    ['哔哩哔哩', ['b23.tv'], /^\/[a-zA-Z0-9_-]+\/?$/, []],
    [
      'YouTube',
      ['www.youtube.com', 'm.youtube.com', 'youtube.com'],
      /^\/(?:shorts\/|watch\?v=)([\w-]{11})\/?$/,
      ['youtube.com', 'googlevideo.com'],
    ],
    ['YouTube', ['youtu.be'], /^\/([\w-]{11})\/?$/, ['youtube.com', 'googlevideo.com']],
    [
      '快手',
      ['www.kuaishou.com', 'kuaishou.com', 'm.kuaishou.com'],
      /^\/(?:short-video|photo)\/([\w-]+)\/?$/,
      ['kuaishou.com', 'kwaicdn.com', 'gifshow.com'],
    ],
    ['快手', ['v.kuaishou.com'], /^\/[\w-]+\/?$/, []],
    [
      '微博',
      ['weibo.com', 'www.weibo.com', 'm.weibo.cn'],
      /^\/(?:\d+|detail|status)\/([\w-]+)\/?$/,
      ['weibocdn.com', 'weibo.com', 'sinaimg.cn'],
    ],
    [
      '微博',
      ['weibo.com', 'www.weibo.com', 'video.weibo.com'],
      /^\/(?:tv\/show|show)\/(\d+:\d+)\/?$/,
      ['weibocdn.com', 'weibo.com'],
    ],
    ['公众号', ['mp.weixin.qq.com'], /^\/s\/([\w-]+)\/?$/, ['qq.com', 'qpic.cn']],
    [
      '视频号',
      ['channels.weixin.qq.com'],
      /^\/(?:web\/pages\/feed|web\/video|video)\/([\w-]+)\/?$/,
      ['qq.com', 'qpic.cn'],
    ],
    ['视频号', ['weixin.qq.com'], /^\/sph\/[\w-]+\/?$/, []],
    ['unknown', ['vimeo.com', 'www.vimeo.com'], /^\/(\d+)\/?$/, ['vimeo.com', 'vimeocdn.com']],
    ['unknown', ['t.cn'], /^\/[\w-]+\/?$/, []],
  ];
  if (host === 'channels.weixin.qq.com' && /^\/web\/pages\/feed\/?$/.test(u.pathname)) {
    const id = u.searchParams.get('exportkey') || u.searchParams.get('id');
    if (id && id.length <= 1024)
      return { platform: '视频号', url: u.origin + u.pathname + u.search, id, mediaHosts: ['qq.com', 'qpic.cn'] };
  }
  if (
    host === 'mp.weixin.qq.com' &&
    u.pathname === '/s' &&
    ['__biz', 'mid', 'idx', 'sn'].every((k) => u.searchParams.get(k))
  ) {
    const params = new URLSearchParams();
    for (const k of ['__biz', 'mid', 'idx', 'sn']) params.set(k, u.searchParams.get(k));
    return {
      platform: '公众号',
      url: u.origin + '/s?' + params,
      id: params.toString(),
      mediaHosts: ['qq.com', 'qpic.cn'],
    };
  }
  const route = u.pathname === '/watch' ? '/watch?v=' + u.searchParams.get('v') : u.pathname;
  for (const [platform, hosts, re, mediaHosts] of routes) {
    const hit = hosts.includes(host) && re.exec(route);
    if (hit) {
      let url = u.origin + route,
        id = hit[1] || null;
      if (host === 'youtu.be') url = 'https://www.youtube.com/watch?v=' + id;
      if (platform === '小红书' && id) {
        const params = new URLSearchParams();
        for (const name of ['xsec_token', 'xsec_source'])
          if (u.searchParams.has(name)) params.set(name, u.searchParams.get(name));
        if (params.size) url += '?' + params;
      }
      const part = u.searchParams.get('p');
      if (platform === '哔哩哔哩' && id && part && part !== '1') {
        if (!/^[1-9]\d{0,4}$/.test(part)) return null;
        url += '?p=' + part;
        id += ':' + part;
      }
      return { platform, url, id, mediaHosts };
    }
  }
  return null;
}

// Only follow recognised short links. A browser can handle same-platform script redirects.
export async function resolveShare(input, request = fetch) {
  let current = identify(input);
  const seen = new Set();
  while (current && !current.id) {
    if (seen.has(current.url) || seen.size >= 4) return null;
    seen.add(current.url);
    let res;
    try {
      res = await request(current.url, {
        method: 'HEAD',
        redirect: 'manual',
        credentials: 'omit',
        signal: AbortSignal.timeout(5000),
      });
    } catch {
      return current;
    }
    if ([401, 403, 429].includes(res.status)) return { ...current, blocked: true };
    if (![301, 302, 303, 307, 308].includes(res.status)) return current;
    const location = res.headers.get('location');
    if (!location) return null;
    let next;
    try {
      next = identify(new URL(location, current.url).href);
    } catch {
      return null;
    }
    if (!next || (current.platform !== 'unknown' && next.platform !== current.platform)) return null;
    current = next;
  }
  return current;
}

export function selectMedia(view, allowed, preferred) {
  if (view.blocked || !view.downloadAllowed || view.players !== 1) return null;
  const byType = { audio: new Set(), video: new Set() };
  for (const entry of view.items) {
    let u;
    try {
      u = new URL(entry.url);
    } catch {
      continue;
    }
    if (
      u.protocol !== 'https:' ||
      u.username ||
      u.password ||
      u.port ||
      !allowed.some((d) => u.hostname === d || u.hostname.endsWith('.' + d))
    )
      continue;
    u.hash = '';
    const hint =
      u.pathname +
      ' ' +
      u.searchParams.get('mime_type') +
      ' ' +
      u.searchParams.get('mime') +
      ' ' +
      (u.search.match(/media-(?:audio|video)\b/i)?.[0] || '');
    const type =
      entry.type ||
      (/media-audio|audio[_\/]|\.(?:m4a|mp3|aac)\b/i.test(hint)
        ? 'audio'
        : /media-video|video[_\/]|\.mp4\b/i.test(hint)
          ? 'video'
          : null);
    if (type !== 'audio' && type !== 'video') continue;
    byType[type].add(u.href);
  }
  // A download button may lead to a landing page. Only try the bound player
  // when there were no usable links, never to resolve competing downloads.
  if (!byType.audio.size && !byType.video.size && view.playerItems?.length) {
    return selectMedia({ ...view, items: view.playerItems, playerItems: [] }, allowed, preferred);
  }
  for (const type of preferred === 'audio' ? ['audio', 'video'] : ['video']) {
    if (byType[type].size === 1) return { type, url: [...byType[type]][0] };
  }
  return null;
}

// Read the current video only. Do not treat background preloads as the current work.
export function readView() {
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const css = getComputedStyle(el);
    return (
      r.width > 0 &&
      r.height > 0 &&
      r.top < innerHeight &&
      r.left < innerWidth &&
      r.bottom > 0 &&
      r.right > 0 &&
      css.visibility !== 'hidden' &&
      css.opacity !== '0'
    );
  };
  const text = document.body?.innerText || '';
  const blocked = /验证码|安全验证|请完成验证|拖动滑块|verify you are human|captcha/i.test(text)
    ? 'verify'
    : /登录后(?:查看|播放|观看|下载)|请先登录|扫码登录|sign in to (?:watch|continue)/i.test(text)
      ? 'login'
      : /禁止下载|不允许下载|无法下载|暂无权限|内容不可用|作品已删除|仅自己可见|访问受限|video unavailable/i.test(
            text,
          )
        ? 'restricted'
        : null;
  const videos = [...document.querySelectorAll('video')].filter(visible);
  const player = videos[0];
  if (blocked || videos.length !== 1) return { blocked, players: videos.length, items: [] };
  const scope =
    'article,[role=article],[data-e2e=feed-active-video],[data-video-id],[data-aweme-id],[data-note-id],figure';
  const area = player.closest(scope);
  if (!area || area.querySelectorAll('video').length !== 1)
    return { players: 1, downloadAllowed: false, items: [] };
  const workId =
    area.getAttribute('data-aweme-id') || area.getAttribute('data-video-id') || area.getAttribute('data-note-id');
  const actions = [...area.querySelectorAll('button,a,[role=button]')].filter((el) => {
    const controls = el.getAttribute('aria-controls');
    const label = (el.getAttribute('aria-label') || el.innerText || '').trim();
    return (
      el.closest(scope) === area &&
      visible(el) &&
      (!controls || controls === player.id) &&
      !el.matches(':disabled,[aria-disabled=true]') &&
      (/^(?:下载视频|保存视频|下载作品|保存到本地|download video|download audio|下载音频)$/i.test(label) ||
        (controls && /^(?:下载|保存|download)$/i.test(label)))
    );
  });
  const downloadAllowed = !!actions.length && !player.controlsList?.contains('nodownload') && !player.mediaKeys;
  const items = [],
    playerItems = [];
  if (downloadAllowed) {
    for (const el of actions) {
      if (el.matches('a[download][href]') && el.href?.startsWith('https://')) items.push({ url: el.href });
    }
    if (player.currentSrc?.startsWith('https://')) playerItems.push({ url: player.currentSrc, type: 'video' });
    if (player.currentSrc?.startsWith('blob:') && workId) {
      for (const e of performance.getEntriesByType('resource')) {
        if (!/media-(audio|video)\b/i.test(e.name)) continue;
        let resource;
        try {
          resource = new URL(e.name);
        } catch {
          continue;
        }
        const ids = ['aweme_id', 'item_id', 'note_id', 'video_id'].flatMap((k) => resource.searchParams.getAll(k));
        if (ids.length && ids.every((id) => id === workId)) playerItems.push({ url: e.name });
      }
    }
  }
  const author = [...area.querySelectorAll('[rel=author],[data-e2e=video-author-name]')].find(visible);
  return {
    blocked,
    workId,
    players: 1,
    downloadAllowed,
    items,
    playerItems,
    title: document.title,
    author: author?.innerText || null,
    duration: player.duration,
  };
}

export async function fetchInPage(page, cfg) {
  try {
    await page.goto(cfg.url);
    await page
      .waitForFunction(
        () =>
          document.querySelector('video')?.readyState >= 1 ||
          /请先登录|验证码|安全验证|扫码登录/.test(document.body?.innerText || ''),
        undefined,
        { timeout: 15000 },
      )
      .catch(() => {});
    const destination = await page.url();
    const current = identify(destination);
    if (!current && /^https:\/\/[^/]+\/(?:login|passport|signin)(?:[/?#]|$)/i.test(destination))
      return { code: 'login' };
    if (
      !current ||
      !current.mediaHosts.length ||
      current.platform !== cfg.platform ||
      (cfg.id && cfg.id !== current.id)
    )
      return { code: 'wrongPage' };
    let view = await page.evaluate(readView);
    if (
      !view.blocked &&
      view.players === 1 &&
      (!view.downloadAllowed || (!view.items.length && !view.playerItems?.length))
    ) {
      await page
        .waitForFunction(
          () =>
            !!document.querySelector('video')?.currentSrc &&
            /下载视频|下载音频|保存视频|下载作品|保存到本地|download video|download audio/i.test(
              document.body?.innerText || '',
            ),
          undefined,
          { timeout: 4500 },
        )
        .catch(() => {});
      view = await page.evaluate(readView);
    }
    if (view.blocked) return { code: view.blocked };
    if (view.workId && view.workId !== current.id) return { code: 'wrongPage' };
    if (view.players > 1) return { code: 'restricted' };
    if (view.players !== 1) return { code: 'noPlayer' };
    if (!view.downloadAllowed) return { code: 'restricted' };
    if (!Number.isFinite(view.duration) || view.duration <= 0 || view.duration > 1800) return { code: 'invalid' };
    const track = selectMedia(view, current.mediaHosts, cfg.media);
    const final = identify(await page.url());
    if (!track || final?.platform !== current.platform || final?.id !== current.id) return { code: 'noMedia' };
    async function save(url, file) {
      const res = await page.fetch(url, { saveAs: file, timeout: 60000 });
      if ([401, 403, 429].includes(res.status)) return { code: 'restricted' };
      if (!res.ok || res.status !== 200) return { code: 'transfer' };
      const length = Number(res.headers?.['content-length'] || res.headers?.['Content-Length']);
      return { code: 'saved', expected: Number.isSafeInteger(length) && length > 0 ? length : null };
    }
    const result = await save(track.url, cfg.file);
    if (result.code !== 'saved') return result;
    const companion = cfg.media === 'video' && cfg.audioFile && selectMedia(view, current.mediaHosts, 'audio');
    if (companion?.type === 'audio') {
      const now = identify(await page.url());
      if (now?.id !== current.id || now.platform !== current.platform) return { code: 'wrongPage' };
      const audio = await save(companion.url, cfg.audioFile);
      if (audio.code !== 'saved') return audio;
      result.paired = true;
      result.audioExpected = audio.expected;
    }
    return {
      ...result,
      title: safeText(view.title),
      author: safeText(view.author),
      duration: view.duration,
    };
  } catch {
    return { code: 'browser' };
  }
}

export function roundSource(cfg, name, marker) {
  const definitions = [safeText, identify, selectMedia, readView, fetchInPage]
    .map((fn) => fn.toString())
    .join('\n');
  return (
    definitions +
    '\n' +
    [
      'const task = await createTaskSpace(' + JSON.stringify(name) + ');',
      'const outcome = await fetchInPage(task.page("p1"),' + JSON.stringify(cfg) + ');',
      'if (["login","verify"].includes(outcome.code)) await task.handOff();',
      'console.log(' + JSON.stringify(marker) + ' + JSON.stringify(outcome));',
    ].join('\n')
  );
}
