# 新纪实通用动效组件组（`original/neo-editorial-flow`）

本目录收录 **4 个自编 `MIT` 通用 React / Remotion 静音参数化动效组件**（`Copyright (c) 2026 OldBulls`），零第三方二进制媒体、零私有路径、零特定业务词与受限商业字体，全部同时适配 `9:16`（`1080×1920`）与 `16:9`（`1920×1080`）双画幅与 4 套官方皮肤 Tokens。

## 1. 组件清单与官方 Catalog 契约

| 组件名 | 官方 Catalog ID | `componentRole` | 3D 透视 / 引擎 | 推荐时长与节拍 | 素材依赖 |
| --- | --- | --- | --- | --- | --- |
| `CardWallBackdrop` | `original-p1-card-wall-backdrop` | `segment-scene` | CSS 3D 透视（`requires3dPerspective: true`，`remotion`，`force_hidden_dense`） | `2.0–12.0s`（典型 `5.5s`）：`pain_hook` / `status_quo_cost` / `why_this_differentiator` / `cta` | 零外部素材（内置 6 张中性线框卡；可选仅限本地 `staticFile` / 位图 base64 `data:image/(png\|jpeg\|webp\|gif\|avif)` / 本机 `blob:`，彻底拒绝 `http(s)` 与全部 `data:image/svg+xml`） |
| `NodeConvergeFlow` | `original-p1-node-converge-flow` | `segment-scene` | 2D SVG（`requires3dPerspective: false`，`remotion`，`force_hidden_dense`） | `2.8–10.0s`（典型 `5.5s`）：`capability_turn` / `why_this_differentiator` / `live_proof` | 零外部素材（纯 SVG 三次贝塞尔 + 2–8 个来源节点） |
| `BigNumberHighlight` | `original-p1-big-number-highlight` | `segment-scene` | 2D（`requires3dPerspective: false`，`remotion`，`allow_corner`） | `2.2–10.0s`（典型 `4.8s`）：`pain_hook` / `status_quo_cost` / `live_proof` / `cta` | 零外部素材（内置滚数、弹簧盖章与口径/免责小字栏） |
| `StepPillProgress` | `original-p1-step-pill-progress` | `segment-scene` | 2D（`requires3dPerspective: false`，`remotion`，`allow_corner`） | `3.0–30.0s`（典型 `12.0s`）：`pain_hook` / `capability_turn` / `live_proof` / `cta` | 零外部素材（支持 2–6 个离散流程步骤） |

## 2. 核心 Props 速览

- **`CardWallBackdrop`**：`items?`、`aspect?: '9:16' | '16:9'`、`skinId?`、`columns?: 2..6`、`speedPxPerFrame?`、`direction?: 'alternating' | 'up' | 'down' | 'left' | 'right'`、`blurPx?`、`veilOpacity?`（默认 `0.86`）、`freezeAtFrame?`（片尾静帧零运动锁定）。
- **`NodeConvergeFlow`**：`nodes`（必填，2–8 个节点）、`hub`（必填，中央中枢）、`startFrame?`、`staggerFrames?`、`lineDurationFrames?`、`inlineStage?`、`freezeAtFrame?`。
- **`BigNumberHighlight`**：`value`、`fromValue?`、`decimals?`、`prefix?`、`suffix?`、`unit`、`label`、`eyebrow?`、`subLabel?`、`methodologyNote?`、`disclaimerTag?`、`variant?: 'hero' | 'compact'`、`freezeAtFrame?`。
- **`StepPillProgress`**：`steps`（必填，2–6 步）、`activeStepIndex?`、`aspect?`、`safeBox?`、`freezeAtFrame?`。

## 3. 使用边界与合规红线

1. **严禁伪装播放器进度条或贴顶黑框章节栏**：`StepPillProgress` 强制校验安全区顶距（`9:16` `top >= 130px`、`16:9` `top >= 56px`），仅展示离散流程步骤；平台章节必须继续通过 `native-chapters.json` 输出。
2. **离线素材与隐私合规（严禁远程 HTTP(S) 与一切 `data:image/svg+xml`）**：向 `CardWallBackdrop` 传入图片插槽 `src` 时**仅允许本地 `staticFile()` 相对路径、经魔数头校验的位图 base64 `data:image/(png|jpeg|webp|gif|avif);base64,...` 或本机源 `blob:` URI**，运行时通过 `resolveCardWallImageSource()` 彻底拒绝一切 `http://`、`https://`、`//` 远程地址、任意编码/大小写形态的 `data:image/svg+xml`（防止 SVG 内嵌远程/主动内容，矢量卡片请改用 `renderContent`）、`file:`、`data:text/*`、控制字符、远端 `blob:` 与路径穿越；且须仅使用创作者自有真实产品截图或自有封面，严禁塞入参考视频画面、第三方受版权保护界面或真人肖像。
3. **口径诚实透明**：凡涉及估算或基准指标，须通过 `BigNumberHighlight` 的 `methodologyNote` 与 `disclaimerTag` 显式标明口径（`value` 与 `fromValue` 均强制有限数值校验）。
4. **纯文本入库、审验口径与渲染授权**：本目录物理零二进制媒体与 `node_modules`；仓内 `node --test tests/components.test.mjs` 负责无 DOM 依赖的纯数学、安全区、远程 URL 与 SVG 拦截、AVIF 品牌魔数校验、Catalog 契约、4 组件与共享 helper（`flow-math.ts` / `tokens.ts`）磁盘 SHA-256 及卫生校验，完整 React/Remotion DOM 与 `9:16`/`16:9` 实机渲染验真在库外 QA 工程执行；4 条组件已于 2026-12-17 经 W453 独立对抗审计三次复审通过并正式转正为 `ready-render-verified`。运行 Remotion 渲染时，个人及 `≤ 3` 人团队可按免费条款使用，超过 3 人的营利组织须按 Remotion 官方条款获取商业授权。

## 4. 目录结构与本地验证

```text
original/neo-editorial-flow/
├── LICENSE                             # MIT License (Copyright (c) 2026 OldBulls)
├── README.md                           # 本组件组说明与契约
├── src/
│   ├── tokens.ts                       # 4 套去品牌皮肤 Tokens 与 9:16 / 16:9 安全区
│   ├── flow-math.ts                    # 零 DOM 依赖纯数学布局、贝塞尔曲线、滚数与安全区校验
│   ├── CardWallBackdrop.tsx            # 透视慢滚多卡背景墙
│   ├── NodeConvergeFlow.tsx            # 多源节点汇流拓扑图
│   ├── BigNumberHighlight.tsx          # 色块大数字高亮卡（hero / compact）
│   ├── StepPillProgress.tsx            # 安全区离散步骤胶囊指示器
│   └── index.ts                        # 统一导出入口
├── examples/
│   ├── NeutralShowcaseDemo.tsx         # 9:16 与 16:9 双画幅「多源日志观测网关」纯中性示例
│   └── neutral-showcase-entry.ts       # Remotion registerRoot 入口
└── tests/
    └── components.test.mjs             # Node 原生单测、Catalog SHA-256 与合规卫生门禁
```

运行本组件组单元测试（Node.js `>=22.19`，无需 `npm install`）：

```bash
node --test tests/components.test.mjs
```
