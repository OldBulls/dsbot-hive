# 11 · 折叠屏 / 平板 / PWA 适配指南

> 适用：任何要做成「手机桌面级」的网页、工作台、H5。**一份代码跑五档设备**，不写多套页面。
> 前置：`references/10-frontend-html-mobile-rules.md`（基础响应式与动效铁律）。

## 一、五步编排链（顺序别乱）

| 步 | 做什么 | 用谁 |
|---|---|---|
| 1 | **定结构**：谁看、几块内容、首屏放什么 | `finesse-brief` |
| 2 | **做视觉**：排版、配色、组件样式 | `finesse-ui` + 视觉设计 |
| 3 | **五档适配**：直板 / 折叠外屏 / 折叠内屏 / 平板 / 横屏矮屏 | 本文件第三节 |
| 4 | **PWA 化**：5 份图标 + `manifest.webmanifest` + 极简 `sw.js` | 本文件第四节 |
| 5 | **全量开图验收**：五形态逐档截图，一屏一屏看 | 本文件第五节 |

## 二、先决条件（贴进 `<head>`）

```html
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
```

- `viewport-fit=cover` 是刘海屏/折叠屏全屏的前提，不加必然在安全区露出黑边。
- 安全区：底部操作条 `padding-bottom: env(safe-area-inset-bottom)`；侧边 `env(safe-area-inset-left/right)`。
- 触屏输入框**一律 ≥16px**，否则 iOS 聚焦整页放大。
- 悬停效果必须隔离：`@media (hover: hover) and (pointer: fine) { ... }`，否则触屏点一下会“粘住”悬停态。

## 三、五档设备适配

| 档 | 宽度区间 | 关键做法 |
|---|---|---|
| **1 直板 / 窄外屏** | `344–375px` | 单列；Bento 用 `2×2`；标题 19–20px；按钮满宽 |
| **2 大直板 / 宽折叠外屏** | `390–475px` | 保持单列，但可 `2×2` 或 `2×3` Bento；卡片间距 12px |
| **3 书本折叠内屏 / 竖平板** | `680–840px` **且** `pointer: coarse` | 触屏字阶**线性**放大（不要跳变）；两列 Bento；侧边导航变纵向 |
| **4 横向宽折叠 / 矮屏** | `841–960px` **且** `max-height: 699px` | **压缩首屏**：减 padding、图表降高、隐藏次要说明，保证一屏可见核心 |
| **5 大平板横屏 / PC** | `> 960px` | 桌面分治：左侧导航 + 右侧内容，最大宽度收口（如 1120px）居中 |

```css
/* 档 3：触屏字阶线性放大，避免断点处跳字 */
@media (min-width: 680px) and (max-width: 840px) and (pointer: coarse) {
  html { font-size: clamp(16px, 1.9vw, 18px); }
}
/* 档 4：矮屏压首屏 */
@media (min-width: 841px) and (max-width: 960px) and (max-height: 699px) {
  .main { padding-block: 10px; }
  .card-value { font-size: 22px; }
}
```

- 断点用**内容断点**（布局开始挤的时候），别死背设备型号。
- 每加一档都要重新看一遍首屏：**信息密度可以变，信息层级不许乱**。

## 四、原生桌面图标与全屏 PWA

### 1. 准备 5 份图标（都放在站点根，文件名固定）

| 文件 | 尺寸 | 用途 |
|---|---|---|
| `icon-192.png` | 192×192 | Android/Chrome 桌面图标（**Maskable，内容占中央 66%/80% 安全圆**） |
| `icon-512.png` | 512×512 | 启动画面与安装横幅 |
| `apple-touch-icon.png` | 180×180 | iOS 添加到主屏幕（**满底，不要透明边**） |
| `favicon-32.png` | 32×32 | 浏览器标签页 |
| `favicon.svg` | 矢量 | 高清屏标签页与书签 |

- iOS 的 180 图标**必须满底正方形**，透明边会被填成黑底。
- Android 的 Maskable 图标**四周留白**，否则被系统裁成异形时缺角。

### 2. `manifest.webmanifest`

```json
{
  "name": "我的工作台",
  "short_name": "工作台",
  "start_url": "/",
  "scope": "/",
  "display": "standalone",
  "background_color": "#ffffff",
  "theme_color": "#2f6fed",
  "icons": [
    { "src": "icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any maskable" },
    { "src": "icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any maskable" }
  ]
}
```

### 3. 极简 `sw.js`（**只缓存 5 个图标，别的都不碰**）

```js
const ICONS = ['/icon-192.png', '/icon-512.png', '/apple-touch-icon.png', '/favicon-32.png', '/favicon.svg'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open('icons-v1').then((c) => c.addAll(ICONS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (ev) => {
  const url = new URL(ev.request.url);
  if (ev.request.method !== 'GET' || url.origin !== location.origin) return;
  if (ICONS.includes(url.pathname)) {
    ev.respondWith(caches.match(ev.request).then((r) => r || fetch(ev.request)));
  }
});
```

🔴 **严禁缓存**：HTML 页面、任何接口响应、Cookie、登录态。缓存住页面 = 用户永远看到旧版；缓存接口 = 数据串台。

### 4. 三重防穿越红线

1. **`Cache-Control: no-cache`**（HTML 必须），让浏览器每次回源校验。
2. **`ETag`**：未变更返回 `304`，既省流量又不给你旧内容。
3. **静态路由白名单**：服务端只允许访问约定的静态路径，**拒绝 `..` 与编码穿越**（`%2e%2e%2f`），非白名单一律 404。

### 5. Android Chrome 安装路径（照这个念）

**右上角 `⋮` → 安装并创建快捷方式 → 安装**。
- 旧版 Chrome 菜单里叫「添加到主屏幕」，功能一样。
- 装了 `manifest` 才会出现「安装」而不是「添加到主屏幕」；不出现就先检查 manifest 与 `display: standalone`。

## 五、全量开图验收（不过不许交付）

五形态各截一次，**逐张打开看**，不许只看一张就说“没问题”：

| 形态 | 视口 | 看什么 |
|---|---|---|
| 直板 | 375×812 | 首屏信息完整、无横向滚动 |
| 窄外屏 | 344×800 | 文字不挤、按钮不被切 |
| 折叠内屏 | 768×1024 + 触屏 | 字阶不跳、两列不塌 |
| 横向矮屏 | 900×640 | 核心一屏可见、无被压扁的卡片 |
| 桌面 | 1440×900 | 内容居中收口、两侧留白对称 |

- 每张都检查：**无英文枚举裸奔、无内联 `style`、无 16px 以下输入框、安全区没吃内容**。
- 截图存进项目目录留档，交付时一起给，别只口头说“看过”。
- 配套完整模板：`templates/workbench-shell/`（已内置五档适配、5 份中性几何图标、零业务缓存 `sw.js` 与静态路由三重防穿越）。
