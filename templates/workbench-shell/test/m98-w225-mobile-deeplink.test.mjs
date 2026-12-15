import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { isHttpOrHttpsUrl } from '../public/components/format.js';
import { readAllFrontendJs, readAllFrontendCss, readFrontendFile, countNonTokenBareColorLines } from './helpers/frontend-sources.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP_JS = readAllFrontendJs();
const APP_CSS = readAllFrontendCss();
const PLATFORMS_DEFAULT = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'rules/platforms.default.json'), 'utf8')
);

const UA_SAMPLES = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  ipad: 'Mozilla/5.0 (iPad; CPU OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  harmonyNextArkWeb: 'Mozilla/5.0 (Phone; OpenHarmony 5.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Safari/537.36 ArkWeb/4.1.6.1 Mobile HuaweiBrowser/5.0.4.303',
  harmonyNextBare: 'Mozilla/5.0 (Phone; HarmonyOS 5.0; HUAWEI Mate 70) AppleWebKit/537.36 (KHTML, like Gecko) Mobile Safari/537.36',
  harmonyCompat: 'Mozilla/5.0 (Linux; Android 12; HarmonyOS; ALN-AL00; HMSCore 6.13.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 HuaweiBrowser/14.0 Mobile Safari/537.36',
  desktopMac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
};

function createDeeplinkHarness({ userAgent = UA_SAMPLES.iphone, isMobile = true } = {}) {
  const platformsSrc = readFrontendFile('components/platforms.js')
    .replace(/^import\s[^\n]*$/gm, '')
    .replace(/^export\s+(async\s+function|function|const|let)\s/gm, '$1 ');

  const navigations = [];
  const openedWindows = [];
  const toasts = [];
  const dialogs = [];
  const docListeners = new Map();
  const winListeners = new Map();
  const timers = [];
  let nextTimerId = 1;

  const doc = {
    visibilityState: 'visible',
    body: {
      appendChild(node) {
        dialogs.push(node);
      },
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      docListeners.get(type)?.delete(fn);
    },
    dispatchVisibility(state) {
      this.visibilityState = state;
      for (const fn of [...(docListeners.get('visibilitychange') || [])]) fn();
    },
  };

  const win = {
    location: {
      _href: 'https://127.0.0.1:8788/#/works',
      get href() {
        return this._href;
      },
      set href(v) {
        this._href = String(v);
        navigations.push(String(v));
      },
    },
    matchMedia() {
      return { matches: isMobile };
    },
    open(u, target, features) {
      openedWindows.push({ url: u, target, features });
    },
    addEventListener(type, fn, opts) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add({ fn, once: Boolean(opts?.once) });
    },
    removeEventListener(type, fn) {
      const set = winListeners.get(type);
      if (!set) return;
      for (const item of [...set]) {
        if (item.fn === fn) set.delete(item);
      }
    },
    dispatchPageHide() {
      const set = winListeners.get('pagehide');
      if (!set) return;
      for (const item of [...set]) {
        if (item.once) set.delete(item);
        item.fn();
      }
    },
    setTimeout(fn, delay) {
      const id = nextTimerId++;
      timers.push({ id, fn, delay, cleared: false });
      return id;
    },
    clearTimeout(id) {
      const t = timers.find((x) => x.id === id);
      if (t) t.cleared = true;
    },
  };

  function el(tag, attrs = {}, children = []) {
    const node = {
      tag,
      attrs: { ...attrs },
      text: attrs.text || '',
      children: Array.isArray(children) ? children : [children],
      listeners: {},
      appendChild(c) {
        this.children.push(c);
      },
      addEventListener(ev, fn) {
        this.listeners[ev] = fn;
      },
      click() {
        if (typeof this.attrs.onClick === 'function') return this.attrs.onClick();
        return undefined;
      },
    };
    return node;
  }

  const sandbox = {
    navigator: {
      userAgent,
      clipboard: {
        async writeText() {},
      },
    },
    window: win,
    document: doc,
    el,
    showToast(msg) {
      toasts.push(String(msg));
    },
    openModalDialog() {},
    closeDialogWithAnimation() {},
    setCoverProfiles() {},
    coverTierOfRatio(r) {
      return r < 0.95 ? 'portrait' : r < 1.6 ? 'square' : 'landscape';
    },
    svgEl(tag, attrs = {}) {
      return el(tag, attrs);
    },
    isHttpOrHttpsUrl,
    encodeURIComponent,
    PLATFORMS_DEFAULT,
  };

  vm.runInNewContext(
    `${platformsSrc}
registerPlatformsConfig({ platforms: PLATFORMS_DEFAULT });
globalThis.__w225 = {
  detectMobileOs,
  buildAndroidIntentUrl,
  resolveDeepLinkPlan,
  platformFromUrl,
  openExternalLink,
  openExternalGuide,
  tryDeepLink,
  tryDeepLinkChain,
};`,
    sandbox
  );

  function flushNextTimer() {
    const next = timers.find((t) => !t.cleared && !t.fired);
    if (!next) return false;
    next.fired = true;
    next.fn();
    return true;
  }

  return {
    api: sandbox.__w225,
    doc,
    win,
    navigations,
    openedWindows,
    toasts,
    dialogs,
    timers,
    flushNextTimer,
  };
}

test('W225-1: detectMobileOs classifies iOS, HarmonyOS NEXT (ArkWeb/OpenHarmony), Android (+ HarmonyOS compat), and other', () => {
  const { api } = createDeeplinkHarness();
  assert.equal(api.detectMobileOs(UA_SAMPLES.iphone), 'ios');
  assert.equal(api.detectMobileOs(UA_SAMPLES.ipad), 'ios');
  assert.equal(api.detectMobileOs(UA_SAMPLES.android), 'android');
  assert.equal(api.detectMobileOs(UA_SAMPLES.harmonyCompat), 'android', '鸿蒙 2/3/4 兼容版含 Android 应走 intent');
  assert.equal(api.detectMobileOs(UA_SAMPLES.harmonyNextArkWeb), 'harmony_next', '鸿蒙 NEXT（OpenHarmony/ArkWeb）必须判为 harmony_next');
  assert.equal(api.detectMobileOs(UA_SAMPLES.harmonyNextBare), 'harmony_next', '纯 HarmonyOS 无 Android 必须判为 harmony_next');
  assert.equal(api.detectMobileOs(UA_SAMPLES.desktopMac), 'other');
});

test('W225-2: iOS, HarmonyOS NEXT, and Android produce exact verified schemes / intent URIs for all 6 platforms', () => {
  const { api } = createDeeplinkHarness();

  const cases = [
    ['douyin', 'https://creator.douyin.com/creator-micro/content/manage', 'snssdk1128://', 'snssdk1128', 'com.ss.android.ugc.aweme'],
    ['xiaohongshu', 'https://creator.xiaohongshu.com/new/note-manager', 'xhsdiscover://', 'xhsdiscover', 'com.xingin.xhs'],
    ['bilibili', 'https://member.bilibili.com/platform/upload-manager/article', 'bilibili://', 'bilibili', 'tv.danmaku.bili'],
    ['zhihu', 'https://www.zhihu.com/creator/manage/creation/all', 'zhihu://', 'zhihu', 'com.zhihu.android'],
    ['channels', 'https://channels.weixin.qq.com/platform/post/list', 'weixin://', 'weixin', 'com.tencent.mm'],
  ];

  for (const [plat, url, scheme, androidScheme, pkg] of cases) {
    // iOS: scheme
    const iosPlan = api.resolveDeepLinkPlan(plat, url, UA_SAMPLES.iphone);
    assert.equal(iosPlan.os, 'ios');
    assert.equal(iosPlan.steps.length, 1);
    assert.equal(iosPlan.steps[0].target, scheme, `iOS ${plat} scheme`);

    // HarmonyOS NEXT: MUST use scheme (NEVER intent://)
    const hmPlan = api.resolveDeepLinkPlan(plat, url, UA_SAMPLES.harmonyNextArkWeb);
    assert.equal(hmPlan.os, 'harmony_next');
    assert.equal(hmPlan.steps[0].target, scheme, `HarmonyOS NEXT ${plat} must use scheme`);
    assert.equal(hmPlan.steps[0].target.startsWith('intent://'), false);
    assert.equal(hmPlan.fallbackUrl?.includes('apps.apple.com'), false, '鸿蒙不得回落到苹果 App Store');

    // Android & HarmonyOS compat: MUST use intent:// with exact verified package + browser_fallback_url
    for (const ua of [UA_SAMPLES.android, UA_SAMPLES.harmonyCompat]) {
      const adPlan = api.resolveDeepLinkPlan(plat, url, ua);
      assert.equal(adPlan.os, 'android');
      assert.equal(
        adPlan.steps[0].target,
        `intent://#Intent;scheme=${androidScheme};package=${pkg};S.browser_fallback_url=${encodeURIComponent(url)};end`
      );
      assert.equal(adPlan.fallbackUrl?.includes('apps.apple.com'), false, 'Android 不得回落到苹果 App Store');
    }
  }

  // 公众号三段落链目标校验（iOS / HarmonyOS NEXT / Android）
  const mpUrl = 'https://mp.weixin.qq.com/';
  for (const [label, ua, expectedOs] of [
    ['iOS', UA_SAMPLES.iphone, 'ios'],
    ['HarmonyOS NEXT', UA_SAMPLES.harmonyNextArkWeb, 'harmony_next'],
  ]) {
    const mpPlan = api.resolveDeepLinkPlan('wechat_mp', mpUrl, ua);
    assert.equal(mpPlan.os, expectedOs);
    assert.equal(mpPlan.steps.length, 2, `${label} wechat_mp must have 2 app steps + web fallback`);
    assert.equal(mpPlan.steps[0].target, 'wx50a3272e1669f0c0://');
    assert.equal(mpPlan.steps[1].target, 'weixin://');
    assert.equal(mpPlan.fallbackUrl, mpUrl);
  }

  const mpAndroid = api.resolveDeepLinkPlan('wechat_mp', mpUrl, UA_SAMPLES.android);
  assert.equal(mpAndroid.os, 'android');
  assert.equal(mpAndroid.steps.length, 2);
  assert.equal(
    mpAndroid.steps[0].target,
    'intent://#Intent;action=android.intent.action.MAIN;category=android.intent.category.LAUNCHER;package=com.tencent.mp;end',
    'Android 第一跳公众号助手不应带 browser_fallback_url，避免跳过微信'
  );
  assert.equal(
    mpAndroid.steps[1].target,
    `intent://#Intent;scheme=weixin;package=com.tencent.mm;S.browser_fallback_url=${encodeURIComponent(mpUrl)};end`
  );
  assert.equal(mpAndroid.fallbackUrl, mpUrl);
});

test('W225-3: wechat_mp 3-step fallback chain executes with progress toasts and aborts immediately when app opens', () => {
  const mpUrl = 'https://mp.weixin.qq.com/';

  // 1) 全程未装 App（iOS）：公众号助手 -> 2s -> 微信 -> 2s -> 网页
  const h1 = createDeeplinkHarness({ userAgent: UA_SAMPLES.iphone });
  const p1 = h1.api.resolveDeepLinkPlan('wechat_mp', mpUrl, UA_SAMPLES.iphone);
  h1.api.tryDeepLinkChain(p1.steps, p1.fallbackUrl);

  assert.deepEqual(h1.navigations, ['wx50a3272e1669f0c0://']);
  assert.ok(h1.toasts[0].includes('公众号助手'), '第一步必须给「公众号助手」进度反馈');
  assert.equal(h1.timers[0].delay, 2000);
  assert.equal(h1.openedWindows.length, 0);

  // 2s 超时 → 推进到微信
  h1.flushNextTimer();
  assert.deepEqual(h1.navigations, ['wx50a3272e1669f0c0://', 'weixin://']);
  assert.ok(h1.toasts[1].includes('微信'), '第二步必须给「微信」进度反馈');
  assert.equal(h1.openedWindows.length, 0);

  // 再 2s 超时 → 回落打开网页
  h1.flushNextTimer();
  assert.equal(h1.openedWindows.length, 1);
  assert.equal(h1.openedWindows[0].url, mpUrl);

  // 2) HarmonyOS NEXT 下三段落链完全一致
  const hHm = createDeeplinkHarness({ userAgent: UA_SAMPLES.harmonyNextArkWeb });
  const pHm = hHm.api.resolveDeepLinkPlan('wechat_mp', mpUrl, UA_SAMPLES.harmonyNextArkWeb);
  hHm.api.tryDeepLinkChain(pHm.steps, pHm.fallbackUrl);
  hHm.flushNextTimer();
  hHm.flushNextTimer();
  assert.deepEqual(hHm.navigations, ['wx50a3272e1669f0c0://', 'weixin://']);
  assert.equal(hHm.openedWindows[0].url, mpUrl);

  // 3) Android 下三段落链：com.tencent.mp intent -> 2s -> com.tencent.mm intent -> 2s -> 网页
  const hAd = createDeeplinkHarness({ userAgent: UA_SAMPLES.android });
  const pAd = hAd.api.resolveDeepLinkPlan('wechat_mp', mpUrl, UA_SAMPLES.android);
  hAd.api.tryDeepLinkChain(pAd.steps, pAd.fallbackUrl);
  hAd.flushNextTimer();
  hAd.flushNextTimer();
  assert.equal(hAd.navigations.length, 2);
  assert.ok(hAd.navigations[0].includes('package=com.tencent.mp'));
  assert.ok(hAd.navigations[1].includes('package=com.tencent.mm'));
  assert.equal(hAd.openedWindows[0].url, mpUrl);

  // 4) 第一步成功唤起（触发 visibilitychange hidden）→ 立即停止，不跳微信、不开网页
  const hOk1 = createDeeplinkHarness({ userAgent: UA_SAMPLES.iphone });
  const pOk1 = hOk1.api.resolveDeepLinkPlan('wechat_mp', mpUrl, UA_SAMPLES.iphone);
  hOk1.api.tryDeepLinkChain(pOk1.steps, pOk1.fallbackUrl);
  hOk1.doc.dispatchVisibility('hidden');
  hOk1.flushNextTimer();
  assert.deepEqual(hOk1.navigations, ['wx50a3272e1669f0c0://']);
  assert.equal(hOk1.openedWindows.length, 0);

  // 5) 第二步成功唤起（触发 pagehide）→ 立即停止，不开网页
  const hOk2 = createDeeplinkHarness({ userAgent: UA_SAMPLES.iphone });
  const pOk2 = hOk2.api.resolveDeepLinkPlan('wechat_mp', mpUrl, UA_SAMPLES.iphone);
  hOk2.api.tryDeepLinkChain(pOk2.steps, pOk2.fallbackUrl);
  hOk2.flushNextTimer();
  hOk2.win.dispatchPageHide();
  hOk2.flushNextTimer();
  assert.deepEqual(hOk2.navigations, ['wx50a3272e1669f0c0://', 'weixin://']);
  assert.equal(hOk2.openedWindows.length, 0);
});

test('W225-4: zhihu opens guide on mobile (with App/copy/web options), stays direct on PC, and iOS shows Safari hint', () => {
  const zhUrl = 'https://www.zhihu.com/creator/manage/creation/all';

  // PC 端：直接新开网页，不弹引导面板
  const hPc = createDeeplinkHarness({ userAgent: UA_SAMPLES.desktopMac, isMobile: false });
  hPc.api.openExternalLink(zhUrl, 'zhihu');
  assert.equal(hPc.dialogs.length, 0, 'PC 端严禁弹引导面板');
  assert.equal(hPc.openedWindows.length, 1);
  assert.equal(hPc.openedWindows[0].url, zhUrl);

  // 移动端 iOS：弹引导面板，含 Safari 提示，含「在 知乎 App 里打开 / 复制链接 / 仍然打开网页」
  const hMob = createDeeplinkHarness({ userAgent: UA_SAMPLES.iphone, isMobile: true });
  hMob.api.openExternalLink(zhUrl, 'zhihu');
  assert.equal(hMob.dialogs.length, 1, '移动端点击知乎必须弹引导面板');
  const body = hMob.dialogs[0].children[0];
  const subNode = body.children.find((n) => n.attrs.class === 'ext-guide-sub');
  assert.ok(subNode && subNode.text.includes('Safari') && subNode.text.includes('无法打开'), 'iOS 必须提示 Safari 系统弹窗');

  const opts = body.children.filter((n) => n.attrs.class === 'ext-guide-opt');
  assert.equal(opts.length, 3, '引导面板必须保留 App 直达 + 复制链接 + 仍然打开网页 三项');
  assert.equal(opts[0].children[0].text, '在 知乎 App 里打开');
  assert.equal(opts[1].children[0].text, '复制链接，发到电脑上打开');
  assert.equal(opts[2].children[0].text, '仍然打开网页');

  // 点第一项走 zhihu://
  opts[0].click();
  assert.deepEqual(hMob.navigations, ['zhihu://']);
  // 超时后回落到原知乎网页
  hMob.flushNextTimer();
  assert.equal(hMob.openedWindows[0].url, zhUrl);
});

test('W225-5: static invariants preserved (zero inline style, zero innerHTML, bare color count unchanged at 17)', () => {
  assert.equal(/\binnerHTML\b|\bouterHTML\b|\binsertAdjacentHTML\b/.test(APP_JS), false);
  assert.equal(/\bstyle\s*:|\.style\./.test(APP_JS), false);
  assert.equal(APP_JS.includes('订阅号助手'), false, '必须统一写「公众号助手」');

  // tokens.css 允许定义令牌，其他文件复用变量（除 tokens.css 外裸色值行数 <= 17）
  const bareCount = countNonTokenBareColorLines();
  assert.ok(bareCount <= 17, `除 tokens.css 外裸色值行数不得超过 17（实际 ${bareCount}）`);
});
