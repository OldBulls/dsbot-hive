# 42 · 高审美动效与交互参考网站手册（按需查阅）

> 面向 `🎨视觉设计` 与网页制作场景。按「先定版式 → 再看动效 → 最后选组件与微交互」查站，配合 `finesse-brief` 与 `finesse-ui` 摆脱廉价 AI 模板感。本分册为可选参考，不安装外部付费服务也能独立用 `finesse-ui` 原创实现。

## 一、6 站速查与商用许可红绿灯

| 顺序 | 阶段 | 网站与实测网址 | 免费 / 付费 | 商用与再分发红绿灯 |
|---:|---|---|---|---|
| 1 | 找版式灵感 | **Recent** · `https://recent.design/` | 免费浏览 | 🟡 第三方作品归原作者版权，**仅学构图配色，禁搬原图原片** |
| 2 | 找动效参考 | **Landing.love** · `https://www.landing.love/` | 免费浏览 | 🟡 全页录屏与区块切片归原作者版权，**仅拆节奏，禁搬录屏** |
| 3 | 3D 视觉焦点 | **Thrine**（Beta）· `https://thrine.app/` | Beta 免费 | 🟡 导出静图/MP4 可商用（原文未要求署名）；原预设禁提取；**禁生产用在线 Embed** |
| 4 | 动态背景/动效 | **React Bits** · `https://reactbits.dev/` | 240+ 开源组件+5 工具 / Pro 付费 | 🔴 **非纯 MIT（MIT + Commons Clause v1.0）**：自有网站/成片可用需留声明；**严禁将源码或工具导出打包进公开组件库/模板包** |
| 5 | 骨架组件/图标 | **21st.dev** · `https://21st.dev/` | Starter $0（2 次解锁/天）/ Professional $15/编辑/月（年付 $10/月） | 🔴 演示页/截图/GIF 归平台独立版权，禁抓取与 AI 训练；组件多作者须逐项核协议；转发须带原链（底层 CLI/SDK 另见 GitHub 开源协议） |
| 6 | 微交互与音效 | **Bencho** · `https://bencho.dev/` | 免费 44 块+30 音效 / Pro `€79/年` | 🟢/🔴 **双轨**：公开仓免费块与合成音效为 **MIT**（不含品牌名/Logo/配图，保留 `THIRD_PARTY.md`）；Pro 块与音效可商用免署名但**禁转包、禁共享账号与 MCP Key** |

> **统一底线**：往公开仓库、教学模板或复用组件库沉淀效果时，**只借鉴版式比例、缓动曲线与交互状态机，代码必须纯 MIT/Apache-2.0/CC0 或 100% 独立原创编写**。

## 二、按 `finesse-brief` → `finesse-ui` 流程查站

| 当前步骤 | 优先查哪个站 | 要提取什么信息 | 严守边界 |
|---|---|---|---|
| `finesse-brief` 定视觉方向 / `finesse-ui` §0 Brand Read | **Recent**（`/websites`、`/og-images`） | 留白密度、非对称网格比例、低饱和中性底色与单一强调色 | 不照搬原品牌元素；英文窄排版转中文须放宽行高至 `1.55–1.7` |
| `finesse-ui` `motion.md` 规划四拍节拍表 | **Landing.love**（`Sections` 区块切片） | 单区块入场方式、滚动触发阈值、缓动曲线与停顿拍数 | 按 R1→R6 从轻到重选路由；全页最多 4 拍、重引擎最多 1 处 |
| `finesse-ui` `brand` 首屏视觉焦点或软件封面 | **Thrine** / **React Bits**（仅学语法或自有产物） | 单枚磨砂金属/玻璃 3D 静帧，或低饱和慢速微粒/极光底纹 | `product` 管理后台与工作台**严禁**堆砌 3D 炫技与全屏粒子 |
| `finesse-ui` `product-ui` / `ai-console` 模块选型 | **21st.dev**（浏览结构 + `/icons` 语义查图标名，**仅查询、不点复制**） | AI 输入框、定价卡、命令面板结构；查出 `Lucide`/`Tabler`/`Phosphor`/`Hugeicons`/`Remix`/`Heroicons`/`line-md` 图标名后回原开源库引入 | 仅查询、不点复制，不耗免费解锁额度做批量搬运，不截平台演示图商用 |
| `finesse-ui` `interaction-motion` / `component-scope` 打磨手感 | **Bencho**（免费 MIT 44 块在线试玩） | 拖拽阻尼、越界回弹、滑动确认、数字滚动与堆叠提示的物理手感 | 仅动画 `transform`/`opacity`；UI 音效优先用纯 CC0 来源（如 `sfxmint`）或 MIT 合成配方 |

## 三、站内高频检索词与提示词转译法

拿到灵感后，**不要把网站名或截图直接丢给 AI 说「照这个做」**，而是按「结构 + 色板 + 运动路由 + 降级静态」四要素转译成提示词：

1. **Recent（定调子）**
   - 检索词：`Websites` / `Interface` / `OG Images` / `Launch Videos` / `Minimal` / `Editorial` / `Bento`
   - 转译写法：「底色用低饱和暖灰/冷灰中性阶，禁用纯黑白与紫蓝霓虹，仅锁 1 个强调色进 `:root`；采用 `1.4fr : 1fr` 非对称网格与 `1px` 半透明细边，全页眉标不超过 2 处。」
2. **Landing.love（拆动效）**
   - 检索词：`Sections → Hero` / `Text Animation` / `Scroll` / `Pricing` / `FAQ` / `Minimal` / `SaaS`
   - 转译写法：「全页控制在 4 拍不同家族动效：首屏文字走 R1 `clip-path` 揭幕（`0.55s`），次屏走 R2 轻量滚动视差（≤24px），列表切换走 R3 View Transitions；所有元素先按可读终态编写并配 `prefers-reduced-motion` 静帧。」
3. **Thrine（造 3D 焦点）**
   - 检索词：`Chrome` / `Brushed Steel` / `Liquid Metal` / `Glass` / `Flow` / `Pulse`
   - 转译写法：「首屏仅放置 1 枚本地导出的轻量化 3D 静帧或循环短片（占屏 35%–45%），不接外部 Embed，弱网与降动效模式自动展示静态 `poster`。」
4. **React Bits（动态基底）**
   - 检索词：`Aurora` / `Grainient` / `SplitText` / `BlurText` / `Background Studio` / `Texture Lab`
   - 转译写法：「用纯 CSS 或轻量 Canvas 2D **独立原创实现**低对比颗粒极光背景（不拷贝原库代码），流速降至 `0.25×`，开启 `prefers-reduced-motion` 时停在首帧静态构图。」
5. **21st.dev（补模块与图标）**
   - 检索词：`AI Chats` / `Bento Grid` / `Command Menu` / `Pricing` / `/icons` 语义图标查询（仅查询、不点复制）
   - 转译写法：「基于 `shadcn/ui`（MIT）与 `lucide-react`（ISC）原创实现该模块结构，补齐默认/悬停/聚焦/加载/禁用/错误/空态/成功 8 种状态，全部色值走项目 `:root` Token。」
6. **Bencho（抠微交互）**
   - 检索词：`Card swap` / `Rolling counter` / `Toast stack` / `Pull to refresh` / `Wake slider` / `Context meter` / `Slide to confirm`
   - 转译写法：「拖拽与滑动控件按 1:1 跟手 → 越界阻尼 → 速度+位移双阈值提交/回弹实现，触屏端设置 `touch-action: none` 并消除点击灰闪；音效默认静音可控。」

## 四、5 条避坑与验收闸门

- [ ] **控制复杂度**：一页最多「1 处视觉焦点 + 2–3 处克制微交互」，绝不把 6 站效果硬堆同一页；管理后台/工作台以可读性与操作效率为先。
- [ ] **先立静止态**：关掉所有动画后页面依然完整可读，`prefers-reduced-motion: reduce` 呈现精心构图的静帧而非空白。
- [ ] **视频渲染确定性**：若将网页动效用于代码视频逐帧渲染（Remotion / HyperFrames），禁用依赖 `Date.now()` 或无种子随机数的动画，改由确定性 `frame` 驱动。
- [ ] **中文排版校对**：不套用英文极端窄字距与 `<1.0` 行高，中文正文行高保持 `1.55–1.7`，局部放大 3–4 倍复核字形、圆角裁切与细线对比度。
- [ ] **许可留痕**：使用 MIT 代码须保留版权与 `THIRD_PARTY.md` 声明；React Bits（Commons Clause）、21st 演示媒体、Bencho Pro 与灵感站原图一律不入公开模板库。
