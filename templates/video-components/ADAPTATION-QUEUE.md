# 跨仓库组件可用性分级与适配任务队列（`ADAPTATION-QUEUE.md`）

本文档结合全量盘点结果（见 [`INVENTORY.md`](./INVENTORY.md) 与 [`_inventory/`](./_inventory/summary.json)），对七大来源（`director-cut-studio` 自研、`video-shotcraft`、`牧之远见·视频创作工作室`、`OrenCut`、`FredTalk`、`Hypit`、`Ultimate Vocal Remover 6`）做明确的工程可用性分级、已完成适配成果与最终分诊边界，划清**「现在可直接用（含已验真适配件） / 业务出片时替换真实素材 / 参考源码（不计入待适配队列） / 许可或形态阻断」**四条硬边界。

---

## 一、第一档：现在可以直接用（已入库且经验证，商业许可清晰）

| 组件 / 资产集 | 库内相对路径 | 许可证与署名要求 | 依赖前提与最小使用方式 |
| --- | --- | --- | --- |
| **自研 16 静音机制卡镜像 + 4 个原创 MIT 动效组件 + 5 个双栈纯原语 + 正式技能真源（5 结构 / 4 皮肤 / 2 `.mjs` 原语）** | `original/director-cut-studio-mechanisms.mirror.json`（16 机制卡镜像）+ `original/neo-editorial-flow/`（4 个自编 MIT 通用 Remotion 组件，12 文件，已通过库外实渲与 W453 独立对抗审计并转正为 `ready-render-verified`）+ `original/primitives/`（9 个原创双栈 `.mjs` 原语 + `stage.mjs` + `remotion-adapter.mjs`，其中新增 5 个 `v0.7.0` 双栈原语已完成双画幅 4x 放大视觉验收）；其余 5 结构 / 4 皮肤 / 2 原语驻留于已安装的正式技能目录 `director-cut-studio/assets/` | `MIT`（`Copyright (c) 2026 OldBulls`，可对内商用及向学员包分发） | **零外部依赖（Remotion 适配件需 `react + remotion`）**。`director-cut-studio` 的 `component-gate.mjs --catalog catalog.json` 直接检索 51 条目录；`original/primitives/*.mjs` 可直接 `import` 生成确定性 HTML 帧，配合 `HyperFrames` 或 `remotion-adapter.mjs` 在 `Remotion` 即开即用 |
| **工程化皮肤适配组件库（6 大件族 · 12 个成品组件，已通过真实渲染与审帧）** | [`adapted/`](./adapted/VERIFICATION.md)（P0-1 / P0-2 全四件 / P0-4 / P0-5 / P1 3D 与 P0-3 production 真实素材完整成片均真实渲染通过） | 严格分目录保留原协议（`MIT` / **`Apache-2.0`** / 双许可，绝不改标） | 统一绑定 4 套 `director-cut-studio` 皮肤与 20:9 安全区 / 单行中文字幕门禁；P0-2 仅需 `react`，其余 2D 件需 `react + remotion`，P1 3D 舞台额外可选 `three + @react-three/fiber + @remotion/three` |
| **ShotCraft 全量 157 张镜头配方卡**（`video-shotcraft@a05b9b1` 124 张 + `muzhi-shotcraft` 去重唯一增量 33 张） | `vendor/video-shotcraft/references/shots/`（124 张）+ `vendor/muzhi-shotcraft/cards/`（33 张） | `Apache-2.0`（保留 `LICENSE` 与 `Copyright 2026 Wei Yihao`） | **零代码依赖**。分镜选型期直接查卡，按卡片参数表与「已知坑」指导 `Remotion` 或 `HyperFrames` 场景编码 |
| **ShotCraft 5 个 2D/2.5D 核心 Remotion 组件 + 4 个纯函数 helpers**（`PageCam`、`ClipCard`、`DigitRoll`、`FlashCut`、`VerticalTicker` + `motion/rand/shake/test`） | `vendor/video-shotcraft/assets/lib/` | `Apache-2.0`（保留 `LICENSE` 与 `Copyright 2026 Wei Yihao`） | **依赖 `Remotion 4.x + React 19`**。原始底座组件已可直引，皮肤化增强版见 `adapted/` |
| **牧之远见 3 个纯 TS 几何/坐标函数**（`SceneCoordinate.ts`、`ChartGeometry.ts`、`PathArc.ts`） | `vendor/muzhi-semantic-actions/src/` | `MIT`（保留 `Copyright (c) 2026 牧之远见（JasperMZ-Zcy）`） | **零运行时依赖（`catalog.json` 标为 `ready-pure-logic`）**。纯逻辑/几何计算函数可在 Remotion、HyperFrames 或任意 JS/TS 渲染器中**直接 `import` 复用**；绑定皮肤封装示例见 `adapted/shotcraft-x-muzhi-capture/` |

---

## 二、第二档：已完成适配交付总表（全部通用可适配候选已清零，均通过真实渲染验真）

> **2026-12-16 适配清零 + 2026-12-17/2026-12-26 原创组件扩容结论**：原计划的全部 P0-1 ~ P0-5 以及剩余可适配项（P0-2 其余 2 个语义原语 `PolarContourMorph` / `CountParticleFill`、P1 3D 舞台 `FlatPanel + camera + shake`）已**全部在 [`adapted/`](./adapted/VERIFICATION.md) 完成源码封装、单测、严格 `tsc` 与库外隔离 Remotion+Three.js 真实渲染验真（13 张 PNG + 7 段 MP4）**，2026-12-16 交付时登记为 42 条（含 12 条 `adapted/` 组件）；2026-12-17 新增 `original/neo-editorial-flow/` 4 条原创 MIT 组件（经 W453 独立对抗审计三次复审通过正式转正为 `ready-render-verified`）升级至 `v0.6.0`（46 条）；2026-12-26 新增 `original/primitives/` 5 条双栈原创 MIT 原语（`blind-slot-reveal-matrix`、`strike-to-rulebook-ledger`、`wallclock-milestone-sprint`、`detour-vs-direct-path-stage`、`synced-excerpt-metric-plaque` + `remotion-adapter.mjs`，全部完成单测、断网无头真渲染、末态 `+36f` 像素恒等与 4x 放大视觉核验）后，根目录 `catalog.json` 升级至 **`v0.7.0`（共 51 条）**。**通用可适配组件队列已清零**；P0-3 Ink Press production 亦已用真实 2x/4x 截图、`live-layout.json` 与 CC0 音效完成 36.224s 完整成片验证（中段真实全页截图 + 轻微推近，未全量移植原版 2.5D live 动画；真实素材按业务替换）。

| 编号 | 适配产出路径与组件 | 上游源码 | 许可 | 真实渲染状态 | 标准化输入 → 输出 |
| --- | --- | --- | --- | --- | --- |
| **P0-1** | [`adapted/muzhi-knowledge-pilot/`](./adapted/muzhi-knowledge-pilot/README.md)<br>`LayeredQuestionCard1080` / `TimelineProgress1080` / `ConditionComparison1080` / `KnowledgePilotKit` | `vendor/muzhi-knowledge-pilot/src/*` | `MIT` + ShotCraft `Apache-2.0` 署名 | **真实渲染通过**<br>（3 PNG + 3.56s MP4；审帧修清证据条/字幕重叠与「对照」行对齐） | **输入**：`{ skinId, eyebrow, title, prompts/steps/left/right, subtitle?, safeBottomPx? }`<br>**输出**：1080×1920 竖屏知识科普三件套（20:9 底栏 ≥380px + ≤14 字单行字幕） |
| **P0-2** | [`adapted/muzhi-semantic-actions/`](./adapted/muzhi-semantic-actions/README.md)<br>`ListToCanvasFlow` / `FocusHandoffStage` / **`PolarContourMorphStage`** / **`CountParticleFillStage`** | `vendor/muzhi-semantic-actions/src/*`（全部 4 个 `.tsx` 原语原样包裹） | `MIT` | **真实渲染通过**<br>（4 PNG + 2 段 3.05s MP4；审帧经作用域 SVG CSS 彻底消除深色皮肤上游 8px 白色外框） | **输入**：横/竖屏安全区与 4 皮肤配置 + 各原语语义参数（含 64 采样极坐标与严格整除单位颗粒）<br>**输出**：零 Remotion 强依赖的 4 套完整 React 皮肤舞台组件 |
| **P0-4** | [`adapted/shotcraft-x-muzhi-capture/`](./adapted/shotcraft-x-muzhi-capture/README.md)<br>`ProductCaptureCam` | `PageCam.tsx` + `SceneCoordinate.ts` | **`Apache-2.0`** + `MIT` | **真实渲染通过**<br>（真实 2x 截图 + 真实 1080p 录屏 `safeRangeSec` 双模式 PNG 与 3.05s MP4） | **输入**：`{ mediaType, src, mediaWidth, mediaHeight, safeRangeSec?, keys[], scrollBrake?, cursor?, redactionBoxes?, focusHighlight? }`<br>**输出**：布局级 CSS `zoom` 无糊字实机推近 + 逆缩放光标 + 凭证硬裁切与实心遮罩 |
| **P0-5** | [`adapted/video-shotcraft-hud/`](./adapted/video-shotcraft-hud/README.md)<br>`MetricDigitHero` + `SafeSubtitleBar` | `DigitRoll.tsx` + `Caption.tsx` | **`Apache-2.0`** | **真实渲染通过**<br>（1080×1920 PNG + 3.05s MP4） | **输入**：`{ headline, value, unit?, deltaBadge?, skinId }` / `{ text, durationFrames, mode, orientation, skinId }`<br>**输出**：等宽数字暴击卡 + 56px 主字幕 / 22px 角标双模式合规字幕层 |
| **P0-3** | [`adapted/video-shotcraft-ink-press/`](./adapted/video-shotcraft-ink-press/README.md)<br>`ParameterizedInkPressPromo` + `NeutralPlaceholderStage` | `vendor/video-shotcraft/template/src/aifl/*` | **`Apache-2.0`** | **production 与 placeholder 均真实渲染通过**<br>（真实工作台 2x 整页 ×4 + 4x hero + `live-layout.json` + 6 个 CC0 音效素材［5 种入片，`tick` 未用］；1920×1080 / 30fps / 36.224s；含真实品牌收束卡） | **输入**：`InkPressPromoConfig` + 可选 `layout`（真实 2x/4x 截图 + `live-layout.json` + CC0 SFX）<br>**输出**：1920×1080 参数化 10 段宣传成片；中段真实整页轻微推近 + 开场 4x hero 坐标弹出 + 真实片尾，未全量移植原版 2.5D live 场景动画 |
| **P1（新增）** | [`adapted/video-shotcraft-3d/`](./adapted/video-shotcraft-3d/README.md)<br>`DeskCardStage3D` + `stage3d-math.ts` | `FlatPanel.tsx` + `helpers/camera.tsx` + `helpers/shake.ts` | **`Apache-2.0`** | **真实 3D 渲染通过**<br>（双张真实 2x 截图 PNG + 3.05s 3D MP4；审帧修清首帧 `delayRender` 贴图竞态） | **输入**：`{ cards[], cameraPreset?, keyframes?, shake?, skinId?, orientation?, subtitle? }`（可选 Peer 依赖 `three/@react-three/fiber/@remotion/three`）<br>**输出**：带径向接触影与无副作用手持微漂移的 3D 桌面卡片舞台 |

---

## 三、231 份 ShotCraft `demos/**` 最终分诊结论（参考源码，不再作为待适配库组件计数）

经逐目录复核 `vendor/video-shotcraft/demos/`（共 **231 份** 纯文本源码，已剔除 49 份演示截图二进制），最终分诊定性如下——**全部 231 份均为产品/镜头特定参考实现或 Demo 辅助脚手架，而非需要逐个改写进 `adapted/` 的通用库组件，正式移出待适配组件队列，不再计入未完成适配数**：

| 分区 | 文件数 | 真实定位与处置结论 | 使用方式与合规提醒 |
| --- | ---: | --- | --- |
| **10 类镜头参考实现**（`camera` 14 / `data` 9 / `effects` 23 / `interaction` 13 / `opening` 10 / `outro` 7 / `rhythm` 8 / `transition` 18 / `typography` 25 / `ui-entrance` 25） | **152** | **参考源码（不计入待适配组件）**。每个 demo 绑定特定样片构图、具体卡片尺寸与演示场景脚本，对应 124 张镜头卡的参考写法 | 分镜选定某张镜头卡时，按卡查阅对应 demo 源码吸收构图/缓动写法，并在当期视频工程中换入真实截图与我方皮肤；**4 个高速运镜 demo 另需 `@remotion/motion-blur`** |
| **历史归档参考（`_legacy/`）** | **71** | **历史参考源码（不计入待适配组件）**。上游迭代留存的旧版镜头实现 | 仅作历史对照与检索备查，不作为库组件改造目标 |
| **Demo 公共脚手架（`_fixtures/`）** | **6** | **参考脚手架（不计入待适配组件）**：① `Brand.tsx` 与 `Fixtures.tsx` 含 ShotCraft 示例品牌与英文假仪表板（**严禁直接用于成片**）；② `PageCam2D.tsx` 已被我方 `adapted/shotcraft-x-muzhi-capture/ProductCaptureCam` 完整覆盖升级；③ `Motion.tsx`、`Polish.tsx`、`Look.tsx` 为无媒体 Apache-2.0 缓动/颗粒/扫光/舞台辅助，可按需在参考 demo 时直接引用 | 引用时保留原 `Apache-2.0`（`Copyright 2026 Wei Yihao`）许可声明；**`Brand.tsx` / `Fixtures.tsx` 示例品牌仅作参考，使用前必须替换，不得当可直接上线成品** |
| **目录说明与示例布局（`README.md` + `_textures/live-layout.json`）** | **2** | **参考元数据（不计入待适配组件）** | 供查阅读取 demo 坐标约定 |

> **一句话口径**：`vendor/video-shotcraft/demos/`（231 份）= **Apache-2.0 洁净参考源码库（参考源码，不再作为待适配库组件计数）**；库内通用可复用组件已全部沉淀至 `original/` + `adapted/`（12 个真实渲染验证组件）+ `vendor/*/assets/lib/` / `src/*.ts`。

---

## 四、第四档：许可与形态阻断项（严禁搬运或“改改就用”，仅可按思路原创重写）

> **核心原则**：以下四类资产**不是「改改品牌/配色就能用」的适配项**，而是存在明确的**许可证法律阻断、未清权素材/字体传染，或本身为不可编辑预烘焙死视频/非视觉音频工具**。本库严格保持物理零文件入库；若看中某条动效创意，只能抽象为纯文字节奏/结构思想，用我方第一、二档洁净组件从零原创实现。

| 上游来源 | 阻断数量与规模 | 为什么不可改用（法律与工程阻断依据） | 我方合规替代路线 |
| --- | --- | --- | --- |
| **FredTalk 视觉库快照** | **432 项**（403 components / 10 clips / 19 remakes；另含 4 组第一方 MIT 模板已单独评估） | `docs/rights-inventory.json` 明确标为 `publicReleaseCleared: false`，74 个 `components/projects/*` 源码快照与 21,763 个参考媒体均标为 `authorization: not-established`；189 项锁会员鉴权；内含 `NMC01` `GPL-3.0` 快门音效，以及明文禁止单独再分发的 `MiSans`、`RuiZi` 商业字体。根 MIT 不覆盖这些快照/字体/音效。 | 门禁与审看思想已由 `director-cut-studio` 跨平台重写；字体仅引系统字体或 `SIL OFL 1.1` 开源字体；若未来需要纯 TS 排版/时间映射 helper，仅考虑其 MIT-cleared 的 `component-adaptation.ts`（详见 `INVENTORY.md` 第六节）。 |
| **Hypit 全仓包与示例** | **90 个包** + 7 示例 + 13 指南 | 全仓（含源码与文档）采用 **Modified Apache-2.0**：第 1(a) 条禁止多租户/SaaS（组织外 ≥2 工作区即违约）、第 1(b) 条禁止随任何商业获利产品或收费课程教学包再分发源码/衍生品、第 1(c) 条禁止移除 CLI/报告/界面的官方名称与 LOGO。 | 零字节复制；已在 `director-cut-studio` 中以全新 MIT 架构独立实现「双轨脚本词锚定、状态机产物锁、付费预算前置授权」方法论。 |
| **OrenCut 预烘焙与混装组件** | **51 项**（50 个 `mode:"clip"` + 1 个 `#27` 预烘焙底片 `mode:"counter"`） | ① `#01–#33` 为预烘焙死 MP4（其中 22 项仓内根本无源码、`#01–#10` 依赖未清权第三方媒体占位、`#27` 叠加在预烘焙 MP4 底片上且绑定 `MPL-2.0` 编码器）；② `#37/#50` 直接使用未授权抖音原片；③ `#51` 为 **`PolyForm Noncommercial 1.0.0` 严禁商用**；④ `#38–#49`（12 项）源自 `video-shotcraft`，本库已从更干净的原源完整导入；⑤ `#34–#36` 参照外部博主编排，列为仅参考。 | 拒绝预烘焙死视频贴黑框；12 项 ShotCraft 镜头直接用本库 `vendor/video-shotcraft/`；滚数用 `original/metric-ledger-roll` + `adapted/video-shotcraft-hud/MetricDigitHero`；对比滑杆用 `original/dual-state-compare` + `before-after-slider-scrub.md`。 |
| **Ultimate Vocal Remover 6** | **14 项 Audio Tools** + **20 个网络架构**（158 目录模型） | 属于音频分离与修复工具而非视频视觉组件；官方明文禁止借用 UVR 名称与 Logo；核心依赖含 `matchering`（`GPL-3.0`）与 `Rubber Band`（`GPL-2.0+`）；158 个目录模型中 128 个未清权、5 个为 `CC BY-NC*` 禁商、3 个为 `GPL-3.0`；官方安装包仅支持 Windows。 | 干净 TTS 与安静录音强制直通零分轨；确需抢救嘈杂录音或拆参考片伴奏时，按 `director-cut-studio/references/04` 与 `05` 在外部独立环境按需使用纯 MIT 命令行分离工具并核验模型许可。 |

---

## 五、商用渲染引擎许可备忘

- 本库中凡标注依赖 `Remotion` 的组件（`vendor/video-shotcraft/`、`vendor/muzhi-knowledge-pilot/`、`adapted/` 中基于 Remotion 的组件），按 Remotion 官方条款：个人与 `≤ 3` 人小型团队可免费使用，**超过 3 人的营利组织必须购买 Remotion Company License**。
- 若项目团队超 3 人且希望零商业渲染授权费，优先基于 `original/` + `vendor/muzhi-semantic-actions/src/*.ts` 纯函数 + `adapted/muzhi-semantic-actions/`（仅依赖 React）+ `157 张 Apache-2.0 镜头配方卡` 在 `HyperFrames`（Apache-2.0，纯 HTML/CSS/JS）中落地实现。
