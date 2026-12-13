# 10 · 纯 HTML / CSS / JS 前端硬铁律（含移动端）

> 适用：任何网页、工作台、看板、H5。**先查官方文档，再写代码**——这条能省掉一半返工。
> 配套产物：`templates/workbench-demo/`（静态演示，双击即看）+ `templates/workbench-shell/`（同一套源码的全栈母版，含通用组件层）。

## 一、动手前必做的三件事

1. **确认需求边界**：谁看、在哪看（手机/电脑/都看）、要几张卡、哪些是固定底座。
2. **查一次官方文档**（见第四节对照表），确认属性名与兼容性，不凭记忆猜。
3. **先出静态骨架**（结构 + 中文占位），跑通再上数据与动效。

## 二、结构规范

| 规范 | 要求 |
|---|---|
| 一份 HTML 适配两端 | 不写两套页面，用媒体查询与流式布局适配；禁止「手机版另做一份」 |
| 样式与脚本外链 | 全部进 `app.css` / `app.js`；**禁止内联 `style` 属性**（难维护、难换主题） |
| 固定底座 + 热插拔业务 | 4 个固定（总览/知识库/团队与定时/运维）+ `.workbench/modules/<id>.json` 动态增删 |
| 状态值中文 | 后端英文枚举（`ok`/`pending`/`fail` 等）**必须映射成中文**再渲染 |
| 语义与可访问性 | 标签用 `role="tab"` + `aria-selected`；主内容可 `Tab` 到达；有跳转链接 |

## 三、样式与动效铁律

1. **圆角缩放不变尖**：`transform-origin: center`，圆角统一走变量，缩放幅度 ≤1.02。
2. **动画只用 `transform` / `opacity`**：不动的属性别做动画（`width`/`top` 会掉帧）。
3. **尊重系统设置**：`@media (prefers-reduced-motion: reduce)` 里关掉动画与平滑滚动。
4. **滚动联动优先官方 API**：`ScrollTimeline` / `ViewTimeline`，不要手写 `scroll` 事件 + `requestAnimationFrame` 造轮子。
5. **横滑必配吸附**：`scroll-snap-type: x proximity` + `scroll-snap-align: start`，并隐藏滚动条。
6. **不引第三方 UI 库**：骨架零依赖，需要什么自己写二十行，别为了一个按钮拉一个包。

## 四、查文档对照表（先查再做）

| 要做什么 | 查哪里 | 关键点 |
|---|---|---|
| 滚动驱动动画 | MDN `ScrollTimeline` / `ViewTimeline`；Chrome 官方 scroll-driven animations | 是否需 `animation-timeline` 降级 |
| 横滑停靠与事件 | MDN `scroll-snap-type`、`scroll-snap-align`、`scrollsnapchange` | 事件名与浏览器支持 |
| 圆角/缩放发虚发尖 | MDN `transform-origin`、`border-radius`、`will-change` | 是否触发合成层 |
| 移动端键盘顶布局 | MDN `viewport`、`env(safe-area-inset-*)`、`interactive-widget` | 刘海与键盘避让 |
| 触摸与滑动阻尼 | MDN Pointer Events、`touch-action`、`overscroll-behavior` | 别和页面滚动打架 |
| 深色模式 | MDN `prefers-color-scheme` + CSS 变量 | 变量集中在一处 |
| 可访问性 | MDN ARIA 作者实践（tab / dialog / live region） | 键盘与读屏 |

> 查完再写，写错再查的成本是「查一次」的三倍。

## 五、移动端专项

| 项 | 规范 |
|---|---|
| 输入框字号 | **≥16px**，否则 iOS 聚焦整页放大 |
| 可点区域 | **≥44×44px**（用 `min-height`，别只靠 padding 撑） |
| 顶栏标签 | 横向 `overflow-x:auto` + `scroll-snap` + 隐藏滚动条，**不换行不挤压** |
| 安全区 | 底部操作区留 `padding-bottom: env(safe-area-inset-bottom)` |
| 表格 | 窄屏改卡片列表，不要横向硬撑到溢出 |
| 长文本 | `overflow-wrap: anywhere`，防止长英文/链接撑破布局 |
| 点击延迟 | 加 `touch-action: manipulation` 去掉 300ms 延迟 |

## 六、验收清单

- [ ] 手机与电脑各打开一次，均无横向溢出、无文字截断
- [ ] 输入框聚焦时页面**没有**被放大
- [ ] 状态标签全是中文，页面搜不到裸露的英文枚举
- [ ] 没有任何内联 `style`
- [ ] 系统开「减少动态效果」后动画停掉
- [ ] 键盘 `Tab` 能走完主要操作，焦点可见
- [ ] 断网/接口 404 时页面不白屏，有中文兜底文案
- [ ] 写代码前确实查过对应官方文档（能说出关键 API 名）
