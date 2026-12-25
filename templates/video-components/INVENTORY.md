# 长期视频组件库 · 全量跨仓库盘点与许可清单（`INVENTORY.md`）

新增原语在 `original/primitives/`（含 4 枚随机制卡配套原语与 5 枚 `v0.7.0` 双栈纯代码原语及 `remotion-adapter.mjs`），产品推荐目录升级为 `v0.7.0` 共 **51 项**（`38 MIT + 13 Apache-2.0`）。

> 盘点日期：`2026-12-16` ｜ 机器可读全量明细见 [`_inventory/`](./_inventory/summary.json)（共 8 份 JSON，均直接从各仓库实际文件与目录索引生成，无估算数字）。

## 一、结论先行：七大来源全量清点总表

| 来源仓库 / 资产区 | 核查 Commit | 许可证结论 | 盘点条目 / 文件规模 | 本库实际入库情况 | 核心处置结论 | 明细 JSON |
| --- | --- | --- | --- | --- | --- | --- |
| **自有原创** | 导演技能 0.7.1 + 底座 2.19.0 | MIT（OldBulls） | 40 项（含 4 个 `neo-editorial-flow` 与 5 个 `v0.7.0` 双栈原语） | 16 张卡、5 套结构、4 套皮肤、11 个原语与双栈适配器 | 公共模块 `stage.mjs` / `remotion-adapter.mjs` 由共享 helper SHA-256 锁定 | `_inventory/summary.json` |
| **video-shotcraft** | `a05b9b1` | `Apache-2.0`（Wei Yihao） | **409 份纯文本源码/配方**（124 镜头卡 + 7 lib 组件 + 5 helpers + 231 demo 参考源码 + 11 参考文档 + 31 份 Ink Press 模板文本含 22 `src/**`）；另排 89 份媒体/锁文件 | **已全量导入纯文本（409 份 + 4 份许可/署名）**，零二进制媒体 | 镜头卡与 5 个 2D 组件**直接可用**；`Caption`/`FlatPanel`/`camera` 与 Ink Press 骨架均已在 `adapted/` 完成封装与真实渲染验真（Ink Press 占位与生产模式均已在库外完成真实素材成片验证，证据见 `视频成片/2026-12-16-InkPress生产验证/`，后续业务复用时替换目标产品真实素材）；**231 份 `demos/` 定性为参考源码，不再作为待适配库组件计数**（示例品牌仅作参考，使用前必须替换，不得当可直接上线成品） | [`video-shotcraft.json`](./_inventory/video-shotcraft.json) |
| **muzhi-video-studio（牧之远见）** | `03d0800` | `MIT`（自研）+ `Apache-2.0`（转引 ShotCraft） | **7 语义原语**（3 `.ts` 纯逻辑函数 + 4 `.tsx` React 原语）+ **157 张 ShotCraft 配方卡**（与 `a05b9b1` 124 卡重叠，**33 张唯一增量**）+ **8 份 knowledge-pilot 竖屏模板源码**；另含 4 skills / 38 scripts / 41 流程文档 / 12 媒体文件 | **已导入 3 块**：`vendor/muzhi-semantic-actions/`（7 原语）+ `vendor/muzhi-shotcraft/`（33 唯一增量卡）+ `vendor/muzhi-knowledge-pilot/`（8 竖屏模板源码） | 33 增量卡**直接可读选型**；3 个 `.ts` 纯逻辑/几何函数**可直接复用**；全部 4 个 `.tsx` 原语与 8 份竖屏模板源码均已在 `adapted/` 完成 4 套皮肤封装与库外真实渲染验真；124 重叠卡不重复入库 | [`muzhi-video-studio.json`](./_inventory/muzhi-video-studio.json) |
| **OrenCut** | `1d0a291` | 混装（`MIT` + `Apache-2.0` + `MPL-2.0` + `PolyForm-NC`） | **51 个组件**（50 `mode:"clip"` + 1 `mode:"counter"`） | **零文件入库（0）** | **12 项**(#38–#49)已从 video-shotcraft 原源收录；**33 项**(#01–#33)为预烘焙死视频/底片；**3 项**(#34–#36)仅参考；**3 项**(#37/#50/#51)许可/原片阻断 | [`orencut.json`](./_inventory/orencut.json) |
| **FredTalk** | `61064de` | `MIT`（仅第一方工具/模板）+ 未清权快照 / 受限字体 / `GPL-3.0` 音效 | **432 个视觉库条目**（403 components / 10 clips / 19 remakes）+ 4 组第一方 MIT 模板/规范 | **零文件入库（0）** | 432 项全部**不导入-许可**（`rights-inventory.json` `publicReleaseCleared:false`）；第一方 MIT 模板已逐组评估（见第六节） | [`fredtalk.json`](./_inventory/fredtalk.json) |
| **Hypit** | `11ddf34` | `Modified Apache-2.0`（含 1(a)/(b)/(c) 限制） | **90 个包** + 7 示例文件 + 13 篇指南 | **零文件入库（0）** | 全部**不导入-许可**（禁多租户、禁商业产品/收费课程包再分发、禁去 LOGO），仅作架构思想参考 | [`hypit.json`](./_inventory/hypit.json) |
| **Ultimate Vocal Remover 6** | `d0b7d2a` | `MIT` 外壳 + `GPL-3.0/2.0+` 依赖 + 未清权/NC 模型 + 商标禁用 | **14 项 Audio Tools** + **20 个网络架构目录**（目录共 158 个可下载模型） | **零文件入库（0）** | **不导入-领域不符与许可限制**（音频工具非视觉组件，仅作外部可选旁路工具） | [`uvr6.json`](./_inventory/uvr6.json) |

> **状态口径定义**：`已导入`（库内可直接读取/选型或最小依赖调用）、`已导入-需适配`（库内已有合规源码，须按产品/皮肤/截图/分辨率适配后出片；注：通用组件适配已在 `adapted/` 清零）、`参考源码(不计入待适配队列)`（产品/镜头特定参考场景实现与 demo 脚手架，供查阅吸收写法，不作为待适配通用库组件计数）、`已导入-上游已收录(不重复导入)`（已在更干净原源入库，避免双份分叉）、`待按需评估(MIT可合法导入)`（许可清晰但暂未入库）、`仅参考`（只吸收方法/结构，不搬源码）、`不导入-预烘焙`（死 MP4 压死底图非参数化源码）、`不导入-许可`（许可证或清权阻断，不可直接改用）、`不导入-领域不符与许可限制`（非视频视觉组件且含许可约束）。

---

## 二、自有原创资产（共 35 项）

- **许可与署名**：`MIT`，`Copyright (c) 2026 OldBulls`，100% 洁净室原创，零第三方依赖与媒体，可直接用于商业出片与学员 2.0 分发。
- **目录分布说明** 镜像 16 张机制卡，随包分发 4 个新增编译原语和公共模块。另有 4 个原创组件见 original/neo-editorial-flow/。
- **L1 叙事结构（5 套）**：`conflict-ledger-60s`（冲突账单反杀 60 秒）、`live-proof-walkthrough-3m`（深度实机验真 3 分钟）、`myth-vs-truth-split`（误区拆穿双态对照）、`tier-benchmark-rank`（多维横评排位榜） — 状态：`驻留正式技能目录(不在original/内-随时可用)`。，含 `product-value-ab-roll`。
- **L3 视觉皮肤 Tokens（4 套）**：`alert-ledger`（高反差账单预警）、`clean-product-glass`（通透产品磨砂）、`obsidian-terminal`（曜石极客终端）、`warm-editorial`（温润纪实卡片） — 状态：`驻留正式技能目录(不在original/内-随时可用)`（适配同步副本另见 `adapted/_shared/skins.ts`）。
- **L2 原语** 共 6 个，原有滚数与对比，新增 `bento-map-hub-navigator`、`persistent-stepper-workspace`、`hook-wall-claim-proof-opener`、`human-auto-workload-ledger`。
- **L2 静音机制卡（16 条，已单向镜像至 `original/director-cut-studio-mechanisms.mirror.json`）**：

| 机制 ID | 名称 | 分组 | 模式 | 状态 |
| --- | --- | --- | --- | --- |
| `metric-ledger-roll` | 账单滚数差额卡 | 数字滚数与账单 | `parametric-code` | 已导入 |
| `dual-state-compare` | 双态并排对比板 | 双态反差对比 | `parametric-code` | 已导入 |
| `list-to-canvas-flow` | 列表展开为画布 | 列表展开与画布移交 | `parametric-code` | 已导入 |
| `interface-spotlight-focus` | 真实界面聚光推近 | 真实界面聚光推近 | `parametric-code` | 已导入 |
| `multi-doc-stream-hub` | 多源资料汇流中枢 | 多资料流汇聚 | `parametric-code` | 已导入 |
| `step-checklist-tick` | 步骤清单逐条勾选 | 步骤清单打勾 | `parametric-code` | 已导入 |
| `terminal-command-trace` | 终端指令实机回显 | 终端与代码指令输入 | `parametric-code` | 已导入 |
| `verdict-pill-banner` | 结论胶囊条 | 结论胶囊收束 | `parametric-code` | 已导入 |
| `evidence-quote-card` | 证据引用卡片 | 证据出处引用卡 | `parametric-code` | 已导入 |
| `milestone-ladder-track` | 阶梯演进时间轨 | 时间轴与阶梯演进 | `parametric-code` | 已导入 |
| `clean-chapter-divider` | 纯净章节转场卡 | 章节转场卡 | `parametric-code` | 已导入 |
| `capture-zoom-cursor-cue` | 录屏局部推近与光标提示 | 录屏局部放大与光标演出 | `parametric-code` | 已导入 |
| `bento-map-hub-navigator` | 网格目录地图·回航勾选导航器 | 列表展开与画布移交 | `parametric-code` | 已导入 |
| `persistent-stepper-workspace` | 顶栏常驻工序条·同舞台证据切换台 | 步骤清单打勾 | `parametric-code` | 已导入 |
| `hook-wall-claim-proof-opener` | 证物墙·原位翻牌双证开场 | 结论胶囊收束 | `parametric-code` | 已导入 |
| `human-auto-workload-ledger` | 人机分工与耗时压缩账本 | 数字滚数与账单 | `parametric-code` | 已导入 |

- **自编 MIT 双栈纯代码原语（5 个，驻留 `original/primitives/`，新增 7 个纯文本 `.mjs` 文件含 `remotion-adapter.mjs` 与 `tests/primitives-v2190.test.mjs`，零依赖、支持 HyperFrames 原生 ESM 与 Remotion 双栈，已完成 16:9/9:16 真渲染、末态 `+36f` 像素恒等、4 皮肤交叉与 4x 放大视觉验收）**：

| 组件 ID | 组件名 | 分组 | 模式 | 状态 |
| --- | --- | --- | --- | --- |
| `blind-slot-reveal-matrix` | 盲盒空槽·挂词模糊揭晓矩阵（`BlindSlotRevealMatrix`） | 清单对比与逐项揭晓 | `parametric-code` | `ready-render-verified`（双栈 4x 放大验真） |
| `strike-to-rulebook-ledger` | 误区划线·动态收纳规范手册（`StrikeToRulebookLedger`） | 清单对比与逐项揭晓 | `parametric-code` | `ready-render-verified`（双栈 4x 放大验真） |
| `wallclock-milestone-sprint` | 真实壁钟·跨午夜里程碑总耗时冲刺轨（`WallclockMilestoneSprint`） | 时间轴与阶梯演进 | `parametric-code` | `ready-render-verified`（双栈 4x 放大验真） |
| `detour-vs-direct-path-stage` | 绕行旧路径 vs 直线捷径空间对照台（`DetourVsDirectPathStage`） | 双态反差对比 | `parametric-code` | `ready-render-verified`（双栈 4x 放大验真） |
| `synced-excerpt-metric-plaque` | 文献微倾划词·荧光笔刷联动滚数铭牌（`SyncedExcerptMetricPlaque`） | 证据出处引用卡 | `parametric-code` | `ready-render-verified`（双栈 4x 放大验真） |

- **自编 MIT 通用 Remotion 动效组件（4 个，驻留 `original/neo-editorial-flow/`，共 12 个纯文本文件；已完成 `9:16` 与 `16:9` 真实渲染、严格 `tsc`、单测及共享 helper SHA-256 校验，并经 W453 独立对抗审计三次复审通过后正式转正为 `ready-render-verified`）**：

| 组件 ID | 组件名 | 分组 | 模式 | 状态 |
| --- | --- | --- | --- | --- |
| `original-p1-card-wall-backdrop` | 透视慢滚多卡背景墙（`CardWallBackdrop`） | 空间背景与舞台衬底 | `remotion-component` | `ready-render-verified`（W453 审计通过转正） |
| `original-p1-node-converge-flow` | 多源节点汇流拓扑图（`NodeConvergeFlow`） | 多资料流汇聚 | `remotion-component` | `ready-render-verified`（W453 审计通过转正） |
| `original-p1-big-number-highlight` | 色块大数字高亮卡（`BigNumberHighlight`） | 数字滚数与账单 | `remotion-component` | `ready-render-verified`（W453 审计通过转正） |
| `original-p1-step-pill-progress` | 安全区步骤胶囊指示器（`StepPillProgress`） | 时间轴与阶梯演进 | `remotion-component` | `ready-render-verified`（W453 审计通过转正） |

---

## 三、`video-shotcraft` 全量清点（Commit `a05b9b1` · `Apache-2.0` · `Copyright 2026 Wei Yihao`）

### 3.1 分类汇总

| 模块 | 数量 | 库内路径 | 状态 | 使用前提与说明 |
| --- | ---: | --- | --- | --- |
| **10 类镜头配方卡**（`references/shots/`） | **124 张** | `vendor/video-shotcraft/references/shots/` | `已导入` | 纯文本编排参数与避坑手册，Remotion / HyperFrames 通用；全量 124 ID 见下表及 [`_inventory/video-shotcraft.json`](./_inventory/video-shotcraft.json) |
| **核心 `assets/lib/` 组件与 helpers** | **12 份**（7 组件 + 5 helpers） | `vendor/video-shotcraft/assets/lib/` | 9 `已导入` / 3 `已在 adapted/ 完成封装验真` | `PageCam`/`ClipCard`/`DigitRoll`/`FlashCut`/`VerticalTicker` + `motion/rand/shake/test` 在 Remotion 工程中直接可用；`FlatPanel`/`helpers/camera`（`adapted/video-shotcraft-3d/`）与 `Caption`（`adapted/video-shotcraft-hud/`）均已封装并真实渲染验真 |
| **参考实现源码（`demos/**`）** | **231 份文本**（已剔除 49 份媒体） | `vendor/video-shotcraft/demos/` | **`参考源码(不计入待适配队列)`** | 最终分诊：152 份 10 类特定镜头参考场景 + 71 份 `_legacy` 历史参考 + 6 份 `_fixtures`（`Motion/Polish/Look` 可按需直引，`PageCam2D` 已被 `ProductCaptureCam` 取代，`Brand/Fixtures` 含示例品牌）+ 2 份元数据；**定性为参考源码，不再作为待适配库组件计数**（示例品牌仅作参考，使用前必须替换，不得当可直接上线成品，且不得删除原 Apache-2.0 许可与署名注释；4 个高速运镜 demo 另需 `@remotion/motion-blur`） |
| **编排/审美/节拍/声音参考文档** | **11 份** | `vendor/video-shotcraft/references/` | `已导入` | 含 `aesthetic-rules.md`、`pipeline.md`、`music-beat-sync.md`、`sound-design.md`、`sequences/promo-energy-arc.md` 等 |
| **Ink Press 成片模板源码（本次补齐）** | **31 份文本**（**22 `src/**`** + 9 配置/文档） | `vendor/video-shotcraft/template/` | `已导入-需适配` | 完整导入 `src/**` 22 个 `.tsx/.ts/.json` + `TEMPLATE.md`/`THEMES.md`/`package.json`/`remotion.config.ts`/`tsconfig.json`/`build-palette-assets.cjs`/`themes/ui.cjs`；**物理排除整个 `template/public/` 39 份媒体音频与 `package-lock.json`**；需装 Remotion/React 并按 `TEMPLATE.md` 换图 |
| **非视觉组件/重工程目录**（`gallery/`, `workbench/`, `jianying-export/`, `publish/`, `assets/audio,brand,readme/`） | 6 组模块 | 不入库 | `不导入` / `仅参考` | 含预览 MP4、品牌 SVG、BGM 与独立整站应用；`assets/scripts/capture-template.mjs` 可按需参考采集思路 |

### 3.2 124 张镜头卡按 10 类全量清单（全部 `已导入`）

| 类别 | 数量 | 全部镜头卡 ID（对应 `vendor/video-shotcraft/references/shots/<类别>/<id>.md`） |
| --- | ---: | --- |
| `camera` | 10 | `basic-3d-scene`、`crash-zoom-punch`、`cursor-flyover`、`depth-layer-moves`、`graze-face-tour`、`overhead-camera-moves`、`space-camera-moves`、`steep-tilt-glide`、`tension-camera-moves`、`terminal-3d` |
| `data` | 5 | `before-after-slider-scrub`、`chart-live-moves`、`gauge-readout-moves`、`scroll-brake-moves`、`timeline-travel` |
| `effects` | 15 | `assemble-then-type-flyin`、`aurora-bloom-bg-flip`、`brand-frame-snap`、`fui-hud-moves`、`glow-flyline-moves`、`icon-performance-moves`、`impact-feedback`、`light-play-moves`、`radial-ripple-phone-chips`、`riso-print-hits`、`scan-bracket-sweep`、`scanline-annotate-focus`、`scanline-assemble-flyin`、`slam-entrance-moves`、`spotlight-sweep-moves` |
| `interaction` | 11 | `autolayout-gap-dial`、`canvas-materialize-moves`、`chip-grid-single-select-blackout`、`collab-cursor-moves`、`glass-pill-dictation-typing`、`hashtag-to-pill-materialize`、`picker-carousel-feature-cycle`、`segmented-thumb-hero`、`theme-switch-moves`、`type-and-filter`、`voice-waveform-live` |
| `opening` | 11 | `brand-ink-open`、`crane-rise-reveal`、`dataviz-landscape-open`、`fracture`、`icon-field-colorize`、`letterspace-materialize`、`magician-card-flourish`、`orbit-ring-title-open`、`spotlight-hero-card`、`stroke-segment-build`、`text-as-mask` |
| `outro` | 6 | `grain-dissolve`、`logo-shrink-wordmark-lockup`、`neon-triple-marquee`、`outro-group-photo-launch`、`ui-strip-away-outro`、`ui-to-brand-morph` |
| `rhythm` | 8 | `beat-cut-moves`、`beat-step-list-theme-cycle`、`panel-grid-moves`、`quad-split-parallel-scenes`、`rhythm-interrupt-moves`、`sakuga-timing-shift`、`speed-ramp-freeze`、`trailer-grammar-moves` |
| `transition` | 15 | `bottom-push-stack-wipe`、`card-flip-reveal`、`card-flock-tumble`、`circle-match-iris`、`gradient-transition`、`line-carry-transition`、`mosaic-reframe`、`page-turn-transitions`、`print-texture-transitions`、`shot-transitions`、`tear-streak-transitions`、`transition-hidden-cut`、`transition-travel`、`white-flash-logo-simplify-cut`、`wipe-transitions` |
| `typography` | 22 | `blur-slide`、`brace-expand`、`countdown-arc-scatter`、`document-typewriter-reveal`、`flying-words`、`glitch-cycle`、`gradient-word-sweep`、`lead-word-zoom-assemble`、`marker-underline-title`、`outline-word-fill`、`paper-title-card`、`pill-chip-slot-cycle-handled`、`pill-slot-cycle`、`text-column-converge`、`title-demote-to-label`、`type-assembly-moves`、`type-entrance-moves`、`type-rhythm-sync`、`typewriter-moves`、`vertical-word-roll-blur-cycle`、`word-relay-filmstrip`、`word-relay-geometry` |
| `ui-entrance` | 21 | `avatar-bracket-carousel`、`bezier-source-converge-merge`、`card-stack`、`carousel-3d`、`cloner-depth-echo`、`deck-deal-flyin`、`doc-park-left-pill-deal`、`draw-svg-trace`、`element-body-moves`、`integration-hub-map`、`list-reveal`、`list-stack-press`、`neon-frame-forerun`、`neon-frame-orbit-drop`、`page-waterfall-wall`、`product-card-progressive-assemble`、`radial-wave`、`research-card-stack-scroll`、`row-embed`、`value-stagger-gradient`、`wall-reveal-moves` |

### 3.3 `assets/lib/`（7 组件 + 5 helpers）与本次补齐的 `template/`（22 `src/**` + 9 配置/文档）

| 文件路径 | 类型 | 状态 | 说明 |
| --- | --- | --- | --- |
| `assets/lib/Caption.tsx` | 组件 | `已导入（适配版已验真）` | 原始默认 22px 仅作角标；56px/22px 双模式合规字幕封装件见 `adapted/video-shotcraft-hud/`（已真实渲染通过） |
| `assets/lib/ClipCard.tsx` | 组件 | `已导入` | Remotion 4 + React 19 工程可直接调用 |
| `assets/lib/DigitRoll.tsx` | 组件 | `已导入` | Remotion 4 + React 19 工程可直接调用（4 皮肤增强版见 `adapted/video-shotcraft-hud/`） |
| `assets/lib/FlashCut.tsx` | 组件 | `已导入` | Remotion 4 + React 19 工程可直接调用 |
| `assets/lib/FlatPanel.tsx` | 组件 | `已导入（适配版已验真）` | 可选 Peer 依赖 `three / @react-three/fiber / @remotion/three`；参数化 3D 舞台封装见 `adapted/video-shotcraft-3d/`（已真实 3D 渲染通过） |
| `assets/lib/PageCam.tsx` | 组件 | `已导入` | Remotion 4 + React 19 工程可直接调用（实机推近 + `safeRangeSec` 融合增强版见 `adapted/shotcraft-x-muzhi-capture/`） |
| `assets/lib/VerticalTicker.tsx` | 组件 | `已导入` | Remotion 4 + React 19 工程可直接调用 |
| `assets/lib/helpers/__tests__/helpers.test.ts` | Helper | `已导入` | 纯 TS/TSX 辅助函数（含测试文件） |
| `assets/lib/helpers/camera.tsx` | Helper | `已导入（适配版已验真）` | 可选 Peer 依赖 `three / @react-three/fiber / @remotion/three`；无副作用确定性 3D 相机封装见 `adapted/video-shotcraft-3d/` |
| `assets/lib/helpers/motion.ts` | Helper | `已导入` | 纯 TS/TSX 辅助函数（含测试文件） |
| `assets/lib/helpers/rand.ts` | Helper | `已导入` | 纯 TS/TSX 辅助函数（含测试文件） |
| `assets/lib/helpers/shake.ts` | Helper | `已导入` | 纯 TS/TSX 辅助函数（含测试文件） |

- **Ink Press 模板 `template/src/**`（22 份，全部 `已导入-需适配`）**：`template/src/Root.tsx`、`template/src/aifl/Caption.tsx`、`template/src/aifl/DigitRoll.tsx`、`template/src/aifl/FlashCut.tsx`、`template/src/aifl/Main.tsx`、`template/src/aifl/PaperTitleCard.tsx`、`template/src/aifl/live-layout.json`、`template/src/aifl/live/PageCam.tsx`、`template/src/aifl/live/SceneDetail.tsx`、`template/src/aifl/live/SceneFlyIn.tsx`、`template/src/aifl/live/SceneOpen.tsx`、`template/src/aifl/live/SceneOutroLive.tsx`、`template/src/aifl/live/ScenePapers.tsx`、`template/src/aifl/live/SceneWbr.tsx`、`template/src/index.ts`、`template/src/themes/ThemedFilm.tsx`、`template/src/themes/manifest.tsx`、`template/src/themes/palette-assets.json`、`template/src/themes/palette-assets.ts`、`template/src/themes/palettes.json`、`template/src/themes/visual-theme.tsx`、`template/src/workbench.ts`。
- **Ink Press 模板配置与说明（9 份，全部 `已导入-需适配`）**：`template/.gitignore`、`template/TEMPLATE.md`、`template/THEMES.md`、`template/package.json`、`template/remotion.config.ts`、`template/scripts/build-palette-assets.cjs`、`template/themes/.gitignore`、`template/themes/ui.cjs`、`template/tsconfig.json`。
- **Ink Press 排除项（40 份，物理零导入）**：`template/public/textures/live/*.png`（27 张示例产品截图）、`template/public/audio/*.mp3`（11 个历史音效）、`template/public/audio/ATTRIBUTION.md`（1 份）与 `template/package-lock.json`（1 份锁文件）。

---

## 四、`muzhi-video-studio`（牧之远见）全量清点（Commit `03d0800` · 根 `MIT` + 转引 `Apache-2.0`）

### 4.1 资产分区与去重结论

| 模块 | 数量 | 许可证 | 库内落点 | 状态 | 详细说明 |
| --- | ---: | --- | --- | --- | --- |
| **`assets/semantic-actions/src/`** | **7 份源码**（4 `.tsx` + 3 `.ts`） | `MIT`（牧之远见） | `vendor/muzhi-semantic-actions/src/` | 3 `.ts` `已导入(纯函数可直接复用)` / 4 `.tsx` `已导入（全四件已在 adapted/ 完成皮肤封装与真实渲染验真）` | `SceneCoordinate`、`ChartGeometry`、`PathArc` 为零依赖纯逻辑/几何函数（`catalog` `ready-pure-logic`），可直接复用；`RowCanvasTransfer`、`FocusHandoff`、`PolarContourMorph`、`CountParticleFill` 全部 4 个 React 原语均已在 `adapted/muzhi-semantic-actions/` 完成皮肤封装并真实渲染通过 |
| **`assets/shotcraft/full-cards/`（157 张全卡对比 `a05b9b1` 124 卡）** | **124 重叠 + 33 唯一增量** | `Apache-2.0`（`Copyright 2026 Wei Yihao`，原源 `video-shotcraft@5f047c7`） | 33 唯一增量 → **`vendor/muzhi-shotcraft/cards/`**（本次补齐） | 124 `已导入-上游已收录(不重复导入)` / **33 `已导入`** | 牧之仓完整保留 `LICENSE`、逐卡 `upstream_blob_sha1` 与 `PUBLIC-REUSE-RECORD.json`（`public_export_eligible:true`）；去重后仅导入 33 张 `a05b9b1` 缺失的唯一 Apache-2.0 纯文本配方卡，零重复入库 |
| **`assets/shotcraft/cards/`（精选 6 卡）与 `asset-records/`（6 记录）** | 6 卡 + 6 记录 | `Apache-2.0` / `MIT` | 不重复导入（唯一增量卡 `ring-diagram-annotation-reveal.md` 已纳入上行 33 卡） | `已导入-上游已收录(不重复导入)` | 6 卡中 5 卡已存在于 `vendor/video-shotcraft/references/shots/`，第 6 卡已归入 `vendor/muzhi-shotcraft/cards/data/` |
| **`assets/shotcraft/templates/knowledge-pilot/`（本次补齐）** | **8 份源码** + `PUBLIC-REUSE-RECORD.json` | `MIT`（保留对 ShotCraft Apache-2.0 机制署名） | **`vendor/muzhi-knowledge-pilot/`**（本次补齐） | `已导入（1080×1920 适配版已在 adapted/ 真实渲染验真）` | 牧之原创 9:16 竖屏中文知识科普 Remotion 3 段模板（`LayeredQuestionCard`、`TimelineProgress`、`ConditionComparison`），`public_export_eligible:true`，零二进制/零受限字体（`sans-serif`）；1080×1920 皮肤化成品见 `adapted/muzhi-knowledge-pilot/` |
| **`assets/shotcraft/` 内部索引与研究笔记**（`catalog.json`、`full-index.json`、`pinned-code-study.json`） | 3 份 | `MIT` / 元数据 | 不直接入库（已抽提 33 增量索引至 `vendor/muzhi-shotcraft/incremental-index.json`） | `仅参考` | 含牧之内部流程规则与未钉死外链预览笔记，不作为组件混入 |
| **非视觉组件 / 媒体文件**（`skills/` 4、`scripts/` 38、`vendor/editorial-magazine-explainer-producer/` 41、`assets/examples/` 6、`style-boards/` 1、`docs/assets/showcase/` 11） | 101 项 | `MIT` / 展示样图 | 不入库 | `不导入-非视觉组件` / `不导入-二进制媒体` / `仅参考` | 属于工作流 Skill、Python 校验脚本、JSON 流程契约、11 行占位示例及静态 PNG/MP4 展示样片，非长期视频视觉组件 |

### 4.2 本次补齐导入的 33 张唯一增量 Apache-2.0 镜头配方卡（`vendor/muzhi-shotcraft/cards/`）

| 类别 | 数量 | 唯一增量镜头卡 ID（原源 `video-shotcraft@5f047c7`，Apache-2.0） |
| --- | ---: | --- |
| `data` | 8 | `avatar-grid-radial-build-colorize`、`counter-confetti`、`cycle-glass-node-morph`、`hatch-depth`、`odometer-digit-roll`、`particle-celebrate-hits`、`particle-sand-fill`、`ring-diagram-annotation-reveal` |
| `effects` | 2 | `dashboard-glow-highlight-pill`、`line-boil` |
| `interaction` | 4 | `ai-stream-response`、`chip-lift-to-user-pill`、`command-palette-summon`、`input-trigger-moves` |
| `outro` | 1 | `edit-hook-moves` |
| `rhythm` | 3 | `montage-rhythm-moves`、`smear-multiples`、`spectrum-morph-ui` |
| `transition` | 4 | `bubble-swarm-takeover`、`color-block-step-wipe`、`cube-navigation`、`paper-plane-messenger` |
| `typography` | 4 | `cel-flash-stomp`、`scramble`、`split-flap-title`、`typing-code-block` |
| `ui-entrance` | 7 | `floating-glossy-label-pills`、`morph-from-primitive`、`paper-craft-moves`、`platform-hinge-rise`、`runway-ground-skim`、`skeleton-reveal`、`svg-shape-morph` |

---

## 五、`OrenCut` 51 个组件逐条核查表（Commit `1d0a291` · 全部零入库）

- **整体盘点**：共 **51 项**（`mode:"clip"` **50 项** + `mode:"counter"` **1 项** [#27]）；结论分布：**`不导入-预烘焙` 33 项**、**`已导入-上游已收录(不重复导入)` 12 项**（#38–#49 源自 `video-shotcraft` Apache-2.0）、**`仅参考` 3 项**（#34–#36）、**`不导入-许可` 3 项**（#37/#50 未授权抖音原片，#51 TalkCraft `PolyForm Noncommercial 1.0.0` 严禁商用）。

| ID | 名称 | 分组 | Mode | 预烘焙 | 仓内源码 | 来源与许可核查 | 结论 | 理由与库内等价替代 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `01` | 斜向缩略图墙、标题逐字落下，标题移到左侧让出图表 | 缩略图墙与选中卡移动 | `clip` | 是 | 13 文件 | FredTalk 原场景衍生（NOTICE 声明 MIT FredTalk）+ Studio 预烘焙 MP4；MIT（场景代码）/ 第三方素材未清权（assets.json 含 GTA VI、PS5、Genie 3、Microsoft、Google 等占位） | `不导入-预烘焙` | mode:"clip" 预烘焙死视频仅支持叠标题；源场景强依赖第三方品牌素材与特定旧期文案，不可直接通用化。等价参考：vendor/video-shotcraft/assets/lib/VerticalTicker.tsx |
| `02` | 双墙切入，右侧计数跟着长满 | 缩略图墙与选中卡移动 | `clip` | 是 | 12 文件 | FredTalk 原场景衍生（NOTICE 声明 MIT FredTalk）+ Studio 预烘焙 MP4；MIT（场景代码）/ 第三方素材未清权（assets.json 含 GTA VI、PS5、Genie 3、Microsoft、Google 等占位） | `不导入-预烘焙` | mode:"clip" 预烘焙死视频仅支持叠标题；源场景强依赖第三方品牌素材与特定旧期文案，不可直接通用化。等价参考：vendor/video-shotcraft/assets/lib/VerticalTicker.tsx |
| `03` | 画面缩到右下，回到 3×3 卡墙 | 缩略图墙与选中卡移动 | `clip` | 是 | 14 文件 | FredTalk 原场景衍生（NOTICE 声明 MIT FredTalk）+ Studio 预烘焙 MP4；MIT（场景代码）/ 第三方素材未清权（assets.json 含 GTA VI、PS5、Genie 3、Microsoft、Google 等占位） | `不导入-预烘焙` | mode:"clip" 预烘焙死视频仅支持叠标题；源场景强依赖第三方品牌素材与特定旧期文案，不可直接通用化。等价参考：vendor/video-shotcraft/assets/lib/VerticalTicker.tsx |
| `04` | 倒序快闪后落成宽首卡＋3×3，首卡接入正片 | 缩略图墙与选中卡移动 | `clip` | 是 | 35 文件 | FredTalk 原场景衍生（NOTICE 声明 MIT FredTalk）+ Studio 预烘焙 MP4；MIT（场景代码）/ 第三方素材未清权（assets.json 含 GTA VI、PS5、Genie 3、Microsoft、Google 等占位） | `不导入-预烘焙` | mode:"clip" 预烘焙死视频仅支持叠标题；源场景强依赖第三方品牌素材与特定旧期文案，不可直接通用化。等价参考：vendor/video-shotcraft/assets/lib/VerticalTicker.tsx |
| `05` | 黑栏推进、紫色大章节号落下、白页标题揭示 | 章节落版与双行大字 | `clip` | 是 | 8 文件 | FredTalk 原场景衍生（NOTICE 声明 MIT FredTalk）+ Studio 预烘焙 MP4；MIT（场景代码）/ 第三方素材未清权（assets.json 含 GTA VI、PS5、Genie 3、Microsoft、Google 等占位） | `不导入-预烘焙` | mode:"clip" 预烘焙死视频仅支持叠标题；源场景强依赖第三方品牌素材与特定旧期文案，不可直接通用化。等价参考：original/clean-chapter-divider + original/verdict-pill-banner |
| `06` | 片尾金字提问，CTA 定格后退光 | 章节落版与双行大字 | `clip` | 是 | 10 文件 | FredTalk 原场景衍生（NOTICE 声明 MIT FredTalk）+ Studio 预烘焙 MP4；MIT（场景代码）/ 第三方素材未清权（assets.json 含 GTA VI、PS5、Genie 3、Microsoft、Google 等占位） | `不导入-预烘焙` | mode:"clip" 预烘焙死视频仅支持叠标题；源场景强依赖第三方品牌素材与特定旧期文案，不可直接通用化。等价参考：original/clean-chapter-divider + original/verdict-pill-banner |
| `07` | 白字先出，金字再出，交给片尾问答 | 章节落版与双行大字 | `clip` | 是 | 8 文件 | FredTalk 原场景衍生（NOTICE 声明 MIT FredTalk）+ Studio 预烘焙 MP4；MIT（场景代码）/ 第三方素材未清权（assets.json 含 GTA VI、PS5、Genie 3、Microsoft、Google 等占位） | `不导入-预烘焙` | mode:"clip" 预烘焙死视频仅支持叠标题；源场景强依赖第三方品牌素材与特定旧期文案，不可直接通用化。等价参考：original/clean-chapter-divider + original/verdict-pill-banner |
| `08` | 暗底画板与时间轴大数字快速滚动 | 滚数、环形进度与图表 | `clip` | 是 | 11 文件 | FredTalk 原场景衍生（NOTICE 声明 MIT FredTalk）+ Studio 预烘焙 MP4；MIT（场景代码）/ 第三方素材未清权（assets.json 含 GTA VI、PS5、Genie 3、Microsoft、Google 等占位） | `不导入-预烘焙` | mode:"clip" 预烘焙死视频仅支持叠标题；源场景强依赖第三方品牌素材与特定旧期文案，不可直接通用化。等价参考：original/metric-ledger-roll + vendor/video-shotcraft/assets/lib/DigitRoll.tsx |
| `09` | 金额滚数与三段轨道依次填满 | 滚数、环形进度与图表 | `clip` | 是 | 10 文件 | FredTalk 原场景衍生（NOTICE 声明 MIT FredTalk）+ Studio 预烘焙 MP4；MIT（场景代码）/ 第三方素材未清权（assets.json 含 GTA VI、PS5、Genie 3、Microsoft、Google 等占位） | `不导入-预烘焙` | mode:"clip" 预烘焙死视频仅支持叠标题；源场景强依赖第三方品牌素材与特定旧期文案，不可直接通用化。等价参考：original/metric-ledger-roll + vendor/video-shotcraft/assets/lib/DigitRoll.tsx |
| `10` | 账单滚入、左移，右侧接结论 | 滚数、环形进度与图表 | `clip` | 是 | 10 文件 | FredTalk 原场景衍生（NOTICE 声明 MIT FredTalk）+ Studio 预烘焙 MP4；MIT（场景代码）/ 第三方素材未清权（assets.json 含 GTA VI、PS5、Genie 3、Microsoft、Google 等占位） | `不导入-预烘焙` | mode:"clip" 预烘焙死视频仅支持叠标题；源场景强依赖第三方品牌素材与特定旧期文案，不可直接通用化。等价参考：original/metric-ledger-roll + vendor/video-shotcraft/assets/lib/DigitRoll.tsx |
| `11` | 紫色进度环随右侧数字滚动 | 滚数、环形进度与图表 | `clip` | 是 | 无（0） | OrenCut 历史预烘焙片段（src/scenes/<id> 无源码，仅 previews/<id>.mp4 与 Release ZIP）；仓库根 MIT（无源码文件，仅预烘焙成品 MP4；底层第三方画面与字体按原许可自担） | `不导入-预烘焙` | mode:"clip" 纯预烘焙成品视频且仓内无对应 TSX 源码，底层图表/界面/文案已压死在视频像素里无法参数化修改。等价参考：original/metric-ledger-roll + vendor/muzhi-semantic-actions/src/ChartGeometry.ts |
| `12` | 先出黑色基准条，再出紫色对照条和旁注 | 滚数、环形进度与图表 | `clip` | 是 | 无（0） | OrenCut 历史预烘焙片段（src/scenes/<id> 无源码，仅 previews/<id>.mp4 与 Release ZIP）；仓库根 MIT（无源码文件，仅预烘焙成品 MP4；底层第三方画面与字体按原许可自担） | `不导入-预烘焙` | mode:"clip" 纯预烘焙成品视频且仓内无对应 TSX 源码，底层图表/界面/文案已压死在视频像素里无法参数化修改。等价参考：original/metric-ledger-roll + vendor/muzhi-semantic-actions/src/ChartGeometry.ts |
| `13` | 左折线逐段绘制，右侧四条价格依次点亮 | 滚数、环形进度与图表 | `clip` | 是 | 无（0） | OrenCut 历史预烘焙片段（src/scenes/<id> 无源码，仅 previews/<id>.mp4 与 Release ZIP）；仓库根 MIT（无源码文件，仅预烘焙成品 MP4；底层第三方画面与字体按原许可自担） | `不导入-预烘焙` | mode:"clip" 纯预烘焙成品视频且仓内无对应 TSX 源码，底层图表/界面/文案已压死在视频像素里无法参数化修改。等价参考：original/metric-ledger-roll + vendor/muzhi-semantic-actions/src/ChartGeometry.ts |
| `14` | 黑金面板内蓝红双横条先后伸长 | 滚数、环形进度与图表 | `clip` | 是 | 无（0） | OrenCut 历史预烘焙片段（src/scenes/<id> 无源码，仅 previews/<id>.mp4 与 Release ZIP）；仓库根 MIT（无源码文件，仅预烘焙成品 MP4；底层第三方画面与字体按原许可自担） | `不导入-预烘焙` | mode:"clip" 纯预烘焙成品视频且仓内无对应 TSX 源码，底层图表/界面/文案已压死在视频像素里无法参数化修改。等价参考：original/metric-ledger-roll + vendor/muzhi-semantic-actions/src/ChartGeometry.ts |
| `15` | 七柱横排，末柱跳升、滚数并亮金签 | 滚数、环形进度与图表 | `clip` | 是 | 无（0） | OrenCut 历史预烘焙片段（src/scenes/<id> 无源码，仅 previews/<id>.mp4 与 Release ZIP）；仓库根 MIT（无源码文件，仅预烘焙成品 MP4；底层第三方画面与字体按原许可自担） | `不导入-预烘焙` | mode:"clip" 纯预烘焙成品视频且仓内无对应 TSX 源码，底层图表/界面/文案已压死在视频像素里无法参数化修改。等价参考：original/metric-ledger-roll + vendor/muzhi-semantic-actions/src/ChartGeometry.ts |
| `16` | 蓝金横条榜，榜首单独增长和滚数 | 滚数、环形进度与图表 | `clip` | 是 | 无（0） | OrenCut 历史预烘焙片段（src/scenes/<id> 无源码，仅 previews/<id>.mp4 与 Release ZIP）；仓库根 MIT（无源码文件，仅预烘焙成品 MP4；底层第三方画面与字体按原许可自担） | `不导入-预烘焙` | mode:"clip" 纯预烘焙成品视频且仓内无对应 TSX 源码，底层图表/界面/文案已压死在视频像素里无法参数化修改。等价参考：original/metric-ledger-roll + vendor/muzhi-semantic-actions/src/ChartGeometry.ts |
| `17` | 全屏素材缩成左窗，右侧浮层入场，两层一起下移 | 素材缩窗、文件聚焦与空间定位 | `clip` | 是 | 无（0） | OrenCut 历史预烘焙片段（src/scenes/<id> 无源码，仅 previews/<id>.mp4 与 Release ZIP）；仓库根 MIT（无源码文件，仅预烘焙成品 MP4；底层第三方画面与字体按原许可自担） | `不导入-预烘焙` | mode:"clip" 纯预烘焙成品视频且仓内无对应 TSX 源码，底层图表/界面/文案已压死在视频像素里无法参数化修改。等价参考：vendor/video-shotcraft/references/shots/ 对应镜头卡 |
| `18` | 模糊文件渐清、黄色横框扫出证据 | 素材缩窗、文件聚焦与空间定位 | `clip` | 是 | 无（0） | OrenCut 历史预烘焙片段（src/scenes/<id> 无源码，仅 previews/<id>.mp4 与 Release ZIP）；仓库根 MIT（无源码文件，仅预烘焙成品 MP4；底层第三方画面与字体按原许可自担） | `不导入-预烘焙` | mode:"clip" 纯预烘焙成品视频且仓内无对应 TSX 源码，底层图表/界面/文案已压死在视频像素里无法参数化修改。等价参考：vendor/video-shotcraft/references/shots/ 对应镜头卡 |
| `19` | 地图固定，楼层与 L3 金签逐层定位 | 素材缩窗、文件聚焦与空间定位 | `clip` | 是 | 无（0） | OrenCut 历史预烘焙片段（src/scenes/<id> 无源码，仅 previews/<id>.mp4 与 Release ZIP）；仓库根 MIT（无源码文件，仅预烘焙成品 MP4；底层第三方画面与字体按原许可自担） | `不导入-预烘焙` | mode:"clip" 纯预烘焙成品视频且仓内无对应 TSX 源码，底层图表/界面/文案已压死在视频像素里无法参数化修改。等价参考：vendor/video-shotcraft/references/shots/ 对应镜头卡 |
| `20` | 四行受众先列出，单行贴边，示例随焦点换 | 列表、引文与投票逐项揭示 | `clip` | 是 | 无（0） | OrenCut 历史预烘焙片段（src/scenes/<id> 无源码，仅 previews/<id>.mp4 与 Release ZIP）；仓库根 MIT（无源码文件，仅预烘焙成品 MP4；底层第三方画面与字体按原许可自担） | `不导入-预烘焙` | mode:"clip" 纯预烘焙成品视频且仓内无对应 TSX 源码，底层图表/界面/文案已压死在视频像素里无法参数化修改。等价参考：original/step-checklist-tick + original/evidence-quote-card |
| `21` | 黑金引文板先入，两行引文按拍揭示 | 列表、引文与投票逐项揭示 | `clip` | 是 | 无（0） | OrenCut 历史预烘焙片段（src/scenes/<id> 无源码，仅 previews/<id>.mp4 与 Release ZIP）；仓库根 MIT（无源码文件，仅预烘焙成品 MP4；底层第三方画面与字体按原许可自担） | `不导入-预烘焙` | mode:"clip" 纯预烘焙成品视频且仓内无对应 TSX 源码，底层图表/界面/文案已压死在视频像素里无法参数化修改。等价参考：original/step-checklist-tick + original/evidence-quote-card |
| `22` | 十张投票卡交错滑入两列五行 | 列表、引文与投票逐项揭示 | `clip` | 是 | 无（0） | OrenCut 历史预烘焙片段（src/scenes/<id> 无源码，仅 previews/<id>.mp4 与 Release ZIP）；仓库根 MIT（无源码文件，仅预烘焙成品 MP4；底层第三方画面与字体按原许可自担） | `不导入-预烘焙` | mode:"clip" 纯预烘焙成品视频且仓内无对应 TSX 源码，底层图表/界面/文案已压死在视频像素里无法参数化修改。等价参考：original/step-checklist-tick + original/evidence-quote-card |
| `23` | 斜向缩略图墙分排滑动，标题逐字落下 | 缩略图墙与选中卡移动 | `clip` | 是 | 无（0） | OrenCut 历史预烘焙片段（src/scenes/<id> 无源码，仅 previews/<id>.mp4 与 Release ZIP）；仓库根 MIT（无源码文件，仅预烘焙成品 MP4；底层第三方画面与字体按原许可自担） | `不导入-预烘焙` | mode:"clip" 纯预烘焙成品视频且仓内无对应 TSX 源码，底层图表/界面/文案已压死在视频像素里无法参数化修改。等价参考：vendor/video-shotcraft/references/shots/ 对应镜头卡 |
| `24` | 白底黑胶囊上移，双卡入场后翻面 | 章节落版与双行大字 | `clip` | 是 | 无（0） | OrenCut 历史预烘焙片段（src/scenes/<id> 无源码，仅 previews/<id>.mp4 与 Release ZIP）；仓库根 MIT（无源码文件，仅预烘焙成品 MP4；底层第三方画面与字体按原许可自担） | `不导入-预烘焙` | mode:"clip" 纯预烘焙成品视频且仓内无对应 TSX 源码，底层图表/界面/文案已压死在视频像素里无法参数化修改。等价参考：vendor/video-shotcraft/references/shots/ 对应镜头卡 |
| `25` | 判断大字分拍切换，划线让出紫色结论 | 章节落版与双行大字 | `clip` | 是 | 无（0） | OrenCut 历史预烘焙片段（src/scenes/<id> 无源码，仅 previews/<id>.mp4 与 Release ZIP）；仓库根 MIT（无源码文件，仅预烘焙成品 MP4；底层第三方画面与字体按原许可自担） | `不导入-预烘焙` | mode:"clip" 纯预烘焙成品视频且仓内无对应 TSX 源码，底层图表/界面/文案已压死在视频像素里无法参数化修改。等价参考：vendor/video-shotcraft/references/shots/ 对应镜头卡 |
| `26` | 竖屏画面固定，红色新闻条贴边揭示 | 素材缩窗、文件聚焦与空间定位 | `clip` | 是 | 无（0） | OrenCut 历史预烘焙片段（src/scenes/<id> 无源码，仅 previews/<id>.mp4 与 Release ZIP）；仓库根 MIT（无源码文件，仅预烘焙成品 MP4；底层第三方画面与字体按原许可自担） | `不导入-预烘焙` | mode:"clip" 纯预烘焙成品视频且仓内无对应 TSX 源码，底层图表/界面/文案已压死在视频像素里无法参数化修改。等价参考：vendor/video-shotcraft/references/shots/ 对应镜头卡 |
| `27` | 竖屏蓝白斜体大数字滚到 1000，黄签补入 | 滚数、环形进度与图表 | `counter` | 是 | 无（0） | OrenCut 自制 Canvas 滚数层（studio-assets/renderer.js）+ 预烘焙底片 27-clean.mp4 + mediabunny.js；MIT（renderer.js）+ MPL-2.0（mediabunny.js）+ 预烘焙视频底片 | `不导入-预烘焙` | 虽为唯一 mode:"counter" 代码绘数字，但底层仍叠加在预烘焙 MP4（27-clean.mp4）之上并绑定 MPL-2.0 浏览器编码器；我方已有纯代码等价实现。等价参考：original/metric-ledger-roll（零依赖）+ vendor/video-shotcraft/assets/lib/DigitRoll.tsx |
| `28` | 竖屏双数字滚动，六格角色卡依次亮起 | 列表、引文与投票逐项揭示 | `clip` | 是 | 无（0） | OrenCut 历史预烘焙片段（src/scenes/<id> 无源码，仅 previews/<id>.mp4 与 Release ZIP）；仓库根 MIT（无源码文件，仅预烘焙成品 MP4；底层第三方画面与字体按原许可自担） | `不导入-预烘焙` | mode:"clip" 纯预烘焙成品视频且仓内无对应 TSX 源码，底层图表/界面/文案已压死在视频像素里无法参数化修改。等价参考：original/step-checklist-tick + original/evidence-quote-card |
| `29` | 竖屏流程卡依次打勾，红章落下 | 列表、引文与投票逐项揭示 | `clip` | 是 | 无（0） | OrenCut 历史预烘焙片段（src/scenes/<id> 无源码，仅 previews/<id>.mp4 与 Release ZIP）；仓库根 MIT（无源码文件，仅预烘焙成品 MP4；底层第三方画面与字体按原许可自担） | `不导入-预烘焙` | mode:"clip" 纯预烘焙成品视频且仓内无对应 TSX 源码，底层图表/界面/文案已压死在视频像素里无法参数化修改。等价参考：original/step-checklist-tick + original/evidence-quote-card |
| `30` | 黑金 Skill 名牌，六枚工序标签逐项点亮 | 章节落版与双行大字 | `clip` | 是 | 无（0） | OrenCut 历史预烘焙片段（src/scenes/<id> 无源码，仅 previews/<id>.mp4 与 Release ZIP）；仓库根 MIT（无源码文件，仅预烘焙成品 MP4；底层第三方画面与字体按原许可自担） | `不导入-预烘焙` | mode:"clip" 纯预烘焙成品视频且仓内无对应 TSX 源码，底层图表/界面/文案已压死在视频像素里无法参数化修改。等价参考：vendor/video-shotcraft/references/shots/ 对应镜头卡 |
| `31` | 奶金额三列独立翻滚，美元单位后入场 | 滚数、环形进度与图表 | `clip` | 是 | 无（0） | OrenCut 历史预烘焙片段（src/scenes/<id> 无源码，仅 previews/<id>.mp4 与 Release ZIP）；仓库根 MIT（无源码文件，仅预烘焙成品 MP4；底层第三方画面与字体按原许可自担） | `不导入-预烘焙` | mode:"clip" 纯预烘焙成品视频且仓内无对应 TSX 源码，底层图表/界面/文案已压死在视频像素里无法参数化修改。等价参考：original/metric-ledger-roll + vendor/muzhi-semantic-actions/src/ChartGeometry.ts |
| `32` | 标签矩阵散开，中央问号渐显 | 素材缩窗、文件聚焦与空间定位 | `clip` | 是 | 无（0） | OrenCut 历史预烘焙片段（src/scenes/<id> 无源码，仅 previews/<id>.mp4 与 Release ZIP）；仓库根 MIT（无源码文件，仅预烘焙成品 MP4；底层第三方画面与字体按原许可自担） | `不导入-预烘焙` | mode:"clip" 纯预烘焙成品视频且仓内无对应 TSX 源码，底层图表/界面/文案已压死在视频像素里无法参数化修改。等价参考：vendor/video-shotcraft/references/shots/ 对应镜头卡 |
| `33` | 工具地图镜头拉远，一楼随讲解点亮 | 素材缩窗、文件聚焦与空间定位 | `clip` | 是 | 无（0） | OrenCut 历史预烘焙片段（src/scenes/<id> 无源码，仅 previews/<id>.mp4 与 Release ZIP）；仓库根 MIT（无源码文件，仅预烘焙成品 MP4；底层第三方画面与字体按原许可自担） | `不导入-预烘焙` | mode:"clip" 纯预烘焙成品视频且仓内无对应 TSX 源码，底层图表/界面/文案已压死在视频像素里无法参数化修改。等价参考：vendor/video-shotcraft/references/shots/ 对应镜头卡 |
| `34` | 数据墙扫入 · 章卡放大回口播 | 缩略图墙与选中卡移动 | `clip` | 是 | 6 文件 | OrenCut MIT Remotion 源码（ChartWall.tsx，依赖真人样片与数据墙）+ Studio 预烘焙预览；MIT（OrenCut 代码）；视觉编排参照第三方博主作品（审慎版权边界） | `仅参考` | catalog 交付态为 mode:"clip" 预烘焙；仓内虽有 Remotion 源码但属参照他人视频画面复刻（#34 依赖真人样片、#35/#36 复刻外部汇报图表编排），为严守洁净室边界不直接搬运，按思路自研更稳。等价参考：可结合 vendor/muzhi-semantic-actions/src/ChartGeometry.ts 与我方皮肤原创重写 |
| `35` | 金色卡片计时翻牌，20 张图表收成四组 | 滚数、环形进度与图表 | `clip` | 是 | 5 文件 | OrenCut MIT Remotion 源码（ChartCards.tsx，注明 Reference-based vector thumbnails）+ Studio 预烘焙预览；MIT（OrenCut 代码）；视觉编排参照第三方博主作品（审慎版权边界） | `仅参考` | catalog 交付态为 mode:"clip" 预烘焙；仓内虽有 Remotion 源码但属参照他人视频画面复刻（#34 依赖真人样片、#35/#36 复刻外部汇报图表编排），为严守洁净室边界不直接搬运，按思路自研更稳。等价参考：可结合 vendor/muzhi-semantic-actions/src/ChartGeometry.ts 与我方皮肤原创重写 |
| `36` | 黑金数据图 · 走势微图、子弹目标图、哑铃差距图 | 滚数、环形进度与图表 | `clip` | 是 | 4 文件 | OrenCut MIT Remotion 源码（复刻外部视频《20张打工人年终汇报必用数据图》1:07–1:20 编排）+ Studio 预烘焙预览；MIT（OrenCut 代码）；视觉编排参照第三方博主作品（审慎版权边界） | `仅参考` | catalog 交付态为 mode:"clip" 预烘焙；仓内虽有 Remotion 源码但属参照他人视频画面复刻（#34 依赖真人样片、#35/#36 复刻外部汇报图表编排），为严守洁净室边界不直接搬运，按思路自研更稳。等价参考：可结合 vendor/muzhi-semantic-actions/src/ChartGeometry.ts 与我方皮肤原创重写 |
| `37` | 视觉素材图鉴｜开场（原片素材版） | 缩略图墙与选中卡移动 | `clip` | 是 | 6 文件 | 抖音外部作品 7708581319843794191 原片素材版（4.633–11s）；原片画面/混音未获公开商用授权（README 明确提示“发布前需取得相关授权”） | `不导入-许可` | 直接使用或深度绑定未清权外部原片片段、原片过渡残影与 AI 人物静图，不符合商用组件库清权与零媒体要求。等价参考：original/interface-spotlight-focus + original/capture-zoom-cursor-cue（使用自有脱敏素材） |
| `38` | 环形卡片画廊 | 缩略图墙与选中卡移动 | `clip` | 是 | 10 文件 | Vincentwei1021/video-shotcraft（ui-entrance/carousel-3d.md）；Apache-2.0（Copyright 2026 Wei Yihao） | `已导入-上游已收录(不重复导入)` | OrenCut 侧包装为 mode:"clip" 预烘焙预览；其纯源码原源（ui-entrance/carousel-3d.md 与 demos/ui-entrance/carousel-3d/）已完整干净地从 video-shotcraft@a05b9b1 导入本库 vendor/video-shotcraft/，无需经由 OrenCut 二次导入。等价参考：vendor/video-shotcraft/references/shots/ui-entrance/carousel-3d.md + vendor/video-shotcraft/demos/ui-entrance/carousel-3d/ |
| `39` | 加速发牌飞入 | 缩略图墙与选中卡移动 | `clip` | 是 | 11 文件 | Vincentwei1021/video-shotcraft（ui-entrance/deck-deal-flyin.md）；Apache-2.0（Copyright 2026 Wei Yihao） | `已导入-上游已收录(不重复导入)` | OrenCut 侧包装为 mode:"clip" 预烘焙预览；其纯源码原源（ui-entrance/deck-deal-flyin.md 与 demos/ui-entrance/deck-deal-flyin/）已完整干净地从 video-shotcraft@a05b9b1 导入本库 vendor/video-shotcraft/，无需经由 OrenCut 二次导入。等价参考：vendor/video-shotcraft/references/shots/ui-entrance/deck-deal-flyin.md + vendor/video-shotcraft/demos/ui-entrance/deck-deal-flyin/ |
| `40` | 三层视差滑轨 | 素材缩窗、文件聚焦与空间定位 | `clip` | 是 | 11 文件 | Vincentwei1021/video-shotcraft（camera/depth-layer-moves.md）；Apache-2.0（Copyright 2026 Wei Yihao） | `已导入-上游已收录(不重复导入)` | OrenCut 侧包装为 mode:"clip" 预烘焙预览；其纯源码原源（camera/depth-layer-moves.md 与 demos/camera/depth-layer-moves/）已完整干净地从 video-shotcraft@a05b9b1 导入本库 vendor/video-shotcraft/，无需经由 OrenCut 二次导入。等价参考：vendor/video-shotcraft/references/shots/camera/depth-layer-moves.md + vendor/video-shotcraft/demos/camera/depth-layer-moves/ |
| `41` | 贴面巡游与文字落位 | 列表、引文与投票逐项揭示 | `clip` | 是 | 9 文件 | Vincentwei1021/video-shotcraft（camera/graze-face-tour.md）；Apache-2.0（Copyright 2026 Wei Yihao） | `已导入-上游已收录(不重复导入)` | OrenCut 侧包装为 mode:"clip" 预烘焙预览；其纯源码原源（camera/graze-face-tour.md 与 demos/camera/graze-face-tour/）已完整干净地从 video-shotcraft@a05b9b1 导入本库 vendor/video-shotcraft/，无需经由 OrenCut 二次导入。等价参考：vendor/video-shotcraft/references/shots/camera/graze-face-tour.md + vendor/video-shotcraft/demos/camera/graze-face-tour/ |
| `42` | 印刷质感转场 · 墨渗揭示 | 纸墨质感与转场 | `clip` | 是 | 10 文件 | Vincentwei1021/video-shotcraft（transition/print-texture-transitions.md）；Apache-2.0（Copyright 2026 Wei Yihao） | `已导入-上游已收录(不重复导入)` | OrenCut 侧包装为 mode:"clip" 预烘焙预览；其纯源码原源（transition/print-texture-transitions.md 与 demos/transition/print-texture-transitions/）已完整干净地从 video-shotcraft@a05b9b1 导入本库 vendor/video-shotcraft/，无需经由 OrenCut 二次导入。等价参考：vendor/video-shotcraft/references/shots/transition/print-texture-transitions.md + vendor/video-shotcraft/demos/transition/print-texture-transitions/ |
| `43` | 同心波纹手机与浮动标签 | 素材缩窗、文件聚焦与空间定位 | `clip` | 是 | 10 文件 | Vincentwei1021/video-shotcraft（interaction/radial-ripple-phone-chips.md）；Apache-2.0（Copyright 2026 Wei Yihao） | `已导入-上游已收录(不重复导入)` | OrenCut 侧包装为 mode:"clip" 预烘焙预览；其纯源码原源（interaction/radial-ripple-phone-chips.md 与 demos/interaction/radial-ripple-phone-chips/）已从 video-shotcraft@a05b9b1 导入本库 vendor/video-shotcraft/，无需经由 OrenCut 二次导入。等价参考：vendor/video-shotcraft/references/shots/interaction/radial-ripple-phone-chips.md + vendor/video-shotcraft/demos/interaction/radial-ripple-phone-chips/ |
| `44` | 列表行坠落嵌入 | 列表、引文与投票逐项揭示 | `clip` | 是 | 10 文件 | Vincentwei1021/video-shotcraft（ui-entrance/row-embed.md）；Apache-2.0（Copyright 2026 Wei Yihao） | `已导入-上游已收录(不重复导入)` | OrenCut 侧包装为 mode:"clip" 预烘焙预览；其纯源码原源（ui-entrance/row-embed.md 与 demos/ui-entrance/row-embed/）已完整干净地从 video-shotcraft@a05b9b1 导入本库 vendor/video-shotcraft/，无需经由 OrenCut 二次导入。等价参考：vendor/video-shotcraft/references/shots/ui-entrance/row-embed.md + vendor/video-shotcraft/demos/ui-entrance/row-embed/ |
| `45` | 玻璃胶囊听写 | 光标、打字与输入反馈 | `clip` | 是 | 10 文件 | Vincentwei1021/video-shotcraft（interaction/glass-pill-dictation-typing.md）；Apache-2.0（Copyright 2026 Wei Yihao） | `已导入-上游已收录(不重复导入)` | OrenCut 侧包装为 mode:"clip" 预烘焙预览；其纯源码原源（interaction/glass-pill-dictation-typing.md 与 demos/interaction/glass-pill-dictation-typing/）已完整干净地从 video-shotcraft@a05b9b1 导入本库 vendor/video-shotcraft/，无需经由 OrenCut 二次导入。等价参考：vendor/video-shotcraft/references/shots/interaction/glass-pill-dictation-typing.md + vendor/video-shotcraft/demos/interaction/glass-pill-dictation-typing/ |
| `46` | 碎片聚合与飞散 | 碎片、拼贴与品牌揭示 | `clip` | 是 | 10 文件 | Vincentwei1021/video-shotcraft（effects/fracture.md）；Apache-2.0（Copyright 2026 Wei Yihao） | `已导入-上游已收录(不重复导入)` | OrenCut 侧包装为 mode:"clip" 预烘焙预览；其纯源码原源（effects/fracture.md 与 demos/effects/fracture/）已从 video-shotcraft@a05b9b1 导入本库 vendor/video-shotcraft/，无需经由 OrenCut 二次导入。等价参考：vendor/video-shotcraft/references/shots/effects/fracture.md + vendor/video-shotcraft/demos/effects/fracture/ |
| `47` | 3D 空间化运镜 · 爆炸分解 | 素材缩窗、文件聚焦与空间定位 | `clip` | 是 | 10 文件 | Vincentwei1021/video-shotcraft（camera/space-camera-moves.md）；Apache-2.0（Copyright 2026 Wei Yihao） | `已导入-上游已收录(不重复导入)` | OrenCut 侧包装为 mode:"clip" 预烘焙预览；其纯源码原源（camera/space-camera-moves.md 与 demos/camera/space-camera-moves/）已完整干净地从 video-shotcraft@a05b9b1 导入本库 vendor/video-shotcraft/，无需经由 OrenCut 二次导入。等价参考：vendor/video-shotcraft/references/shots/camera/space-camera-moves.md + vendor/video-shotcraft/demos/camera/space-camera-moves/ |
| `48` | 剧场聚光 · 主角卡片 | 缩略图墙与选中卡移动 | `clip` | 是 | 11 文件 | Vincentwei1021/video-shotcraft（opening/spotlight-hero-card.md）；Apache-2.0（Copyright 2026 Wei Yihao） | `已导入-上游已收录(不重复导入)` | OrenCut 侧包装为 mode:"clip" 预烘焙预览；其纯源码原源（opening/spotlight-hero-card.md 与 demos/opening/spotlight-hero-card/）已完整干净地从 video-shotcraft@a05b9b1 导入本库 vendor/video-shotcraft/，无需经由 OrenCut 二次导入。等价参考：vendor/video-shotcraft/references/shots/opening/spotlight-hero-card.md + vendor/video-shotcraft/demos/opening/spotlight-hero-card/ |
| `49` | 百叶窗翻页 · 12 叶错峰 | 纸墨质感与转场 | `clip` | 是 | 10 文件 | Vincentwei1021/video-shotcraft（transition/wipe-transitions.md）；Apache-2.0（Copyright 2026 Wei Yihao） | `已导入-上游已收录(不重复导入)` | OrenCut 侧包装为 mode:"clip" 预烘焙预览；其纯源码原源（transition/wipe-transitions.md 与 demos/transition/wipe-transitions/）已完整干净地从 video-shotcraft@a05b9b1 导入本库 vendor/video-shotcraft/，无需经由 OrenCut 二次导入。等价参考：vendor/video-shotcraft/references/shots/transition/wipe-transitions.md + vendor/video-shotcraft/demos/transition/wipe-transitions/ |
| `50` | 说服力仪表 · 人物缩窗与数据墙 | 滚数、环形进度与图表 | `clip` | 是 | 8 文件 | 抖音外部作品 7708581319843794191 原片素材版（00:29.733–00:34.600 + AI 人物静图）；原片画面/混音未获公开商用授权（README 明确提示“发布前需取得相关授权”） | `不导入-许可` | 直接使用或深度绑定未清权外部原片片段、原片过渡残影与 AI 人物静图，不符合商用组件库清权与零媒体要求。等价参考：original/interface-spotlight-focus + original/capture-zoom-cursor-cue（使用自有脱敏素材） |
| `51` | 对比双分屏（滑动揭示） | 分屏、画中画与对比 | `clip` | 是 | 8 文件 | Vincentwei1021/video-talkcraft（split-compare-slider）；PolyForm Noncommercial 1.0.0（严禁商用） | `不导入-许可` | 上游 TALKCRAFT-LICENSE.txt 为 PolyForm Noncommercial 1.0.0 非商用协议，严禁用于商业产品/课程/自媒体商业变现项目。等价参考：original/dual-state-compare（MIT 自研）+ vendor/video-shotcraft/references/shots/data/before-after-slider-scrub.md（Apache-2.0 配方思路） |

---

## 六、`FredTalk` 全量清点与第一方 MIT 评估（Commit `61064de` · 全部零入库）

### 6.1 432 个视觉库条目全量汇总（全部 `不导入-许可`，逐项 JSON 见 [`_inventory/fredtalk.json`](./_inventory/fredtalk.json)）

- **权利清查证据（`docs/rights-inventory.json`，日期 `2026-10-04`）**：
  1. 顶层标志明确为 **`publicReleaseCleared: false`**；
  2. **72 个 `components/projects/*` 源码快照目录**标为 `authorization: "not-established"`；
  3. **21763 个参考媒体对象**标为 `authorization: "not-established"`；
  4. **捆绑受限字体**：library/fonts/ 共 5 族 8 文件（约 53 MiB），含 MiSans（小米协议禁单独再分发）与锐字真言体（RuiZi，禁单独提取分发）；另含开源得意黑/霞鹜文楷/Source Code Pro；
  5. **传染性音效**：NMC01 快门音效来自 TextMatchCut（上游 LICENSE 为 GPL-3.0 与 README 的 MIT 描述冲突）；
  6. **会员鉴权与口播绑定**：432 项中 **189 项**标注 `access: "members"` 需会员鉴权，且大部分源码强绑定原期口播/cue/频道角标，不属于“改改参数就能商用”的干净组件，**结论为不导入（不可直接修改，仅可吸收镜头思路按我方洁净架构原创重写）**。

| 维度 | 分布明细（合计 = 432） | 处置结论 |
| --- | --- | --- |
| **按 `kind`** | `components`: **403** ｜ `clips`: **10** ｜ `remakes`: **19** | 全部 `不导入-许可` |
| **按 `category`** | 讲解段落: **234** ｜ 内容交接: **54** ｜ 录屏与视频入场: **42** ｜ 录屏聚焦: **43** ｜ 数值与图表: **19** ｜ 图片与作品: **40** | 全部 `不导入-许可` |
| **按 `access`** | `members`: **189** ｜ `public`: **32** ｜ `unspecified`: **211** | 全部 `不导入-许可` |
| **按 `catalogStatus`** | `keep`: **432** | 全部 `不导入-许可` |
| **按 `origin`（16 个批次）** | FredTalk 组件库(174)、112–125 期成片场景(47)、第二轮组件 42 条(42)、第三轮精选组件（40条）(40)、历史组件返修版(32)、章节动画与内容过渡 20 条(20)、Fred 新做组件 16 条(16)、新增精选组件(14)、章节过渡第二批(9)、录屏与界面操作(8)、第102期精选(7)、第109期精选(6)、第二轮返修 5 条(5)、3D录屏运镜(5)、交互组件组(4)、第三轮补充精选组件(2)、新闻关键词快闪(1) | 全部 `不导入-许可` |

### 6.2 `docs/license-scope.md`（2026-10-13）覆盖的 FredTalk 第一方 MIT 代码/模板核查评估

| 候选组 | 涉及文件 | 许可状态 | 含受限字体/媒体 | 评估结论 | 详细理由 |
| --- | --- | --- | --- | --- | --- |
| **FullscreenVideoWindow + component-adaptation helpers** | `skills/fred-remotion-output/templates/components/FullscreenVideoWindow.tsx`<br>`skills/fred-remotion-output/templates/components/fullscreen-video-window-geometry.ts`<br>`skills/fred-remotion-output/templates/components/component-adaptation.ts` | MIT（docs/license-scope.md 2026-10-13 明确覆盖第一方可复用模板） | 否 | `待按需评估(MIT可合法导入-暂不导入)` | 零受限字体与零媒体，可合法按 MIT 导入。其中 FullscreenVideoWindow 为 40 行 16:9 播放壳（含 data-fred-component 属性，我方已有 ClipCard.tsx 等价件）；component-adaptation.ts（101 行纯 TS 文本布局/划线框/媒体连续时间映射函数）具一定工程参考价值，本轮先登记评估、暂不导入以避免引入冗余依赖。 |
| **component-kit（theme.ts / ui.tsx / component.template.tsx）** | `skills/fred-remotion-output/templates/component-kit/src/kit/theme.ts`<br>`skills/fred-remotion-output/templates/component-kit/src/kit/ui.tsx`<br>`skills/fred-remotion-output/templates/component-kit/component.template.tsx` | MIT（代码本身），但硬编码受限字体加载与 FredTalk 频道角标 | 是（硬编码路径） | `仅参考(不导入)` | ui.tsx 硬编码加载 fonts/MiSans-*.otf、fonts/RuiZi.ttf 与 brand/dark.png，theme.ts 绑定 FredTalk 紫色体系与字体族名；缓动函数（settle/quintic/cueAt）思想值得借鉴，但源码不宜直接入库。 |
| **episode-skeleton（SmileySubtitle.tsx / shell.tsx / episode-kit / handoff.ts）** | `skills/fred-remotion-output/templates/episode-skeleton/src/lib/SmileySubtitle.tsx`<br>`skills/fred-remotion-output/templates/episode-skeleton/src/lib/shell.tsx`<br>`skills/fred-remotion-output/templates/episode-skeleton/src/components/handoff.ts` | MIT（第一方骨架） | 是（硬编码路径） | `仅参考(不导入)` | 高度耦合 FredTalk 整期管线（Insert109 固定过渡、brand/light.png 角标、timing.json 结构），仅作跨段交接常量（handoff.ts）工程思路参考。 |
| **body-text-motion-effects 规格目录（22 条正文动效规范）** | `skills/body-text-motion-effects/references/effects-registry.json`<br>`skills/body-text-motion-effects/references/effects-guide.md` | MIT（规范文档） | 否 | `仅参考(不导入-无组件源码)` | 登记了 22 种正文卡片排布/弹入规格，但仓库未随附 assets/demo-deck/src/App.tsx 实现代码与截图，属纯文案规范而非可运行组件。 |

---

## 七、`Hypit` 90 个包与文档清单（Commit `11ddf34` · 全部 `不导入-许可`）

- **许可阻断依据（`LICENSE` Modified Apache License 2.0，© 2026 Hypit.AI）**：
  - **第 1(a) 条（Multi-tenant service）**：Multi-tenant service：未经书面授权禁止运营多租户或 SaaS 服务（组织外 ≥2 独立工作区即构成多租户，无论是否收费）。
  - **第 1(b) 条（Commercial redistribution）**：Commercial redistribution：未经书面授权禁止出售、收费许可或随任何商业获利产品/应用/课程教学包向第三方提供源码或衍生作品。
  - **第 1(c) 条（LOGO and copyright information）**：LOGO and copyright information：禁止移除或修改 CLI、运行报告、清单及衍生用户界面中的 Hypit 名称、LOGO 与版权信息。
- **处置结论**：零字节复制（包含代码、`.svml`/`.svs`/`.svrun` 示例与文档），仅列出全部 **90 个包名与角色**作架构参考（完整 JSON 见 [`_inventory/hypit.json`](./_inventory/hypit.json)）。

| 角色分组 | 包数量 | 包含包名（`@hypit/*`，全部 `不导入-许可`） |
| --- | ---: | --- |
| 内核/运行时/存储与凭据基础设施 | **22** | `@hypit/admission`、`@hypit/atomic-file`、`@hypit/blob`、`@hypit/credential-store-env`、`@hypit/credential-store-local`、`@hypit/endpoint`、`@hypit/executor`、`@hypit/facet`、`@hypit/generation`、`@hypit/image-operations`、`@hypit/kernel`、`@hypit/loader`、`@hypit/media`、`@hypit/media-local`、`@hypit/media-operations`、`@hypit/protocol`、`@hypit/result`、`@hypit/run`、`@hypit/runtime`、`@hypit/runtime-local`、`@hypit/source`、`@hypit/video` |
| 轨道/视觉呈现与字幕组件包 | **14** | `@hypit/audio-track`、`@hypit/caption`、`@hypit/caption-fine`、`@hypit/comment-sticker`、`@hypit/depth-stack`、`@hypit/html-document`、`@hypit/html-program`、`@hypit/html-video`、`@hypit/interview-emoji-reveal`、`@hypit/narrative-caption`、`@hypit/spatial`、`@hypit/text`、`@hypit/text-fine`、`@hypit/visual-track` |
| 叙事编排/时间轴/DSL编译层 | **19** | `@hypit/author`、`@hypit/bach`、`@hypit/compiler`、`@hypit/composition`、`@hypit/film`、`@hypit/markup`、`@hypit/narrative`、`@hypit/narrative-speech-alignment`、`@hypit/narrative-temporal`、`@hypit/producer`、`@hypit/ranking`、`@hypit/recipe`、`@hypit/region-evidence`、`@hypit/script`、`@hypit/speech-estimate`、`@hypit/speech-evidence`、`@hypit/temporal`、`@hypit/timeline`、`@hypit/timeline-author` |
| 外部模型/媒体提供方适配层 | **30** | `@hypit/browser-capture`、`@hypit/elevenlabs-speech`、`@hypit/fishaudio-speech`、`@hypit/fontsource`、`@hypit/gpt-image`、`@hypit/gpt-image-kits`、`@hypit/grok-imagine`、`@hypit/happywan`、`@hypit/mimo-speech`、`@hypit/minimax-h3`、`@hypit/nano-banana`、`@hypit/noiz-audio`、`@hypit/pixverse`、`@hypit/provider-beatapi`、`@hypit/provider-hiapi`、`@hypit/provider-html-local`、`@hypit/provider-hypihub`、`@hypit/provider-image-opencv-local`、`@hypit/provider-monid`、`@hypit/provider-pollo`、`@hypit/provider-sume`、`@hypit/provider-tokendance`、`@hypit/provider-whisperx-local`、`@hypit/seedance`、`@hypit/seedance-kits`、`@hypit/seedream`、`@hypit/volcengine-matting`、`@hypit/wan`、`@hypit/whisperx`、`@hypit/yt-dlp` |
| CLI/工作台/工程管理层 | **5** | `@hypit/cli`、`@hypit/project`、`@hypit/studio`、`@hypit/studio-companion`、`@hypit/workspace` |

- **示例与指南文档（均受同协议约束，零复制）**：`skills/hypit/references/production/examples/`（7 份：`detail.svrun`、`direction.svs`、`look.svs`、`material.svrun`、`production.svml`、`production.svrun`、`visuals.ts`）；`docs/guide/`（13 篇：`agents.md`、`author-packages.md`、`component-anatomy.md`、`conventions.md`、`develop.md`、`packages.md`、`providers.md`、`runtime.md`、`service-partners.md`、`skill.md`、`studio-companion-architecture.md`、`studio-temporal-windows.md`、`testing.md`）。

---

## 八、`Ultimate Vocal Remover 6` 清点（Commit `d0b7d2a` · 全部 `不导入-领域不符与许可限制`）

- **核心原因**：① 属于音频人声分离与音频修复工具，**并非视频视觉模板/组件**；② `LICENSE` 明确 MIT 仅覆盖 `uvr6` 外壳代码，且**官方禁止第三方借用 UVR 名称与 Logo**；③ 依赖含 **`matchering`（`GPL-3.0`）** 与 **`Rubber Band`（`GPL-2.0+`）**；④ 模型目录共 **158 个可下载模型**，其中 **105 个无许可声明 + 23 个空许可字段 = 128 个未清权**，另有 **5 个 `CC BY-NC*` 禁商模型**（含 MuScriptor）与 **3 个 `GPL-3.0`**；⑤ 官方安装包仅支持 Windows。仅按 `director-cut-studio/references/04-audio-and-stems.md` 与 `05-optional-upstream-tools.md` 作为外部可选旁路说明。

### 8.1 14 项 Audio Tools 清单（源自 `docs/AUDIO_TOOLS.md`）

| # | 工具名 | 代码模块 | 功用 | 许可/依赖边界 | 状态 |
| ---: | --- | --- | --- | --- | --- |
| 1 | **Manual Ensemble** | `uvr6/tools/manual_ensemble.py + batch_ensemble.py` | 合并多组已分离音轨（含批量集成） | 纯音频处理，非视觉组件 | `不导入-领域不符与许可限制` |
| 2 | **Time Stretch** | `uvr6/tools/time_pitch.py` | 变速不变调 | 依赖 Rubber Band（GPL-2.0+） | `不导入-领域不符与许可限制` |
| 3 | **Change Pitch** | `uvr6/tools/time_pitch.py` | 变调（可选变速） | 依赖 Rubber Band（GPL-2.0+） | `不导入-领域不符与许可限制` |
| 4 | **Align Inputs** | `uvr6/tools/align.py` | 双轨时间对齐并求相位差（反相提人声） | 纯音频工具 | `不导入-领域不符与许可限制` |
| 5 | **Key & Tempo Match** | `uvr6/tools/key_tempo_tool.py` | 对齐两首音频的调性与速度 | 依赖 Rubber Band（GPL-2.0+） | `不导入-领域不符与许可限制` |
| 6 | **AutoMashup** | `uvr6/tools/automashup_tool.py` | 多歌混搭重混 | 纯音乐工具，不适用知识口播 | `不导入-领域不符与许可限制` |
| 7 | **Matchering** | `uvr6/tools/matchering_tool.py` | 参照母带响度与频响自动母带处理 | 依赖 matchering（GPL-3.0 强传染） | `不导入-领域不符与许可限制` |
| 8 | **Apollo Restore** | `uvr6/tools/apollo_restore.py` | 修复低码率 MP3 有损压缩损伤 | 需外部下载模型（上游未明示商用许可） | `不导入-领域不符与许可限制` |
| 9 | **Phase Swapper** | `uvr6/tools/phase_swap.py` | 复制参考音轨相位到目标音轨 | 纯音频信号处理 | `不导入-领域不符与许可限制` |
| 10 | **Separate Voices (MedleyVox)** | `uvr6/tools/medleyvox_separate.py` | 分离同一录音中的双人歌声 | 需 MedleyVox 模型（上游未明示商用许可） | `不导入-领域不符与许可限制` |
| 11 | **Upscale Audio (UniverSR)** | `uvr6/tools/universr_upscale.py` | 重建截断的高频频段 | 代码 MIT，需独立下载模型权重 | `不导入-领域不符与许可限制` |
| 12 | **Denoise Recording (Historical)** | `uvr6/tools/historical_denoise.py` | 去除老唱片底噪/爆裂声/低频隆隆声 | 需历史降噪模型（上游未明示商用许可） | `不导入-领域不符与许可限制` |
| 13 | **Upscale Audio (AudioSR)** | `uvr6/tools/audiosr_upscale.py` | 大模型高频音频超分重建 | 需 AudioSR 模型（上游未明示商用许可） | `不导入-领域不符与许可限制` |
| 14 | **Audio to MIDI** | `uvr6/tools/audio_to_midi.py` | 音频/分轨转 MIDI 乐谱 | MuScriptor 权重为 CC BY-NC 4.0 严禁商用 | `不导入-领域不符与许可限制` |

### 8.2 20 个网络架构目录（`uvr6/archs/`）与 158 个模型许可分布

| 架构目录 | 许可说明（源自 `THIRD_PARTY_NOTICES.md`） | 状态 |
| --- | --- | --- |
| `apollo` | 代码见上游页（未明示宽松商用许可）；模型独立许可 | `不导入-领域不符与许可限制` |
| `audiosr` | 代码见上游页（未明示宽松商用许可）；模型独立许可 | `不导入-领域不符与许可限制` |
| `bandit` | Apache-2.0（代码）；模型独立许可 | `不导入-领域不符与许可限制` |
| `bandit_v2` | Apache-2.0（代码）；模型独立许可 | `不导入-领域不符与许可限制` |
| `demucs` | MIT（Meta Demucs 代码）；模型独立许可 | `不导入-领域不符与许可限制` |
| `dynamic_band_splitting` | Apache-2.0（DBS-BSRNN 代码）；模型独立许可 | `不导入-领域不符与许可限制` |
| `historical_denoiser` | 代码见上游页（未明示宽松商用许可）；模型独立许可 | `不导入-领域不符与许可限制` |
| `mdx_net` | MIT（KUIELab MDX-Net 代码）；模型独立许可 | `不导入-领域不符与许可限制` |
| `medleyvox` | 代码见上游页（未明示宽松商用许可）；模型独立许可 | `不导入-领域不符与许可限制` |
| `muscriptor` | MIT（代码），但模型权重明确为 CC BY-NC 4.0 严禁商用 | `不导入-领域不符与许可限制` |
| `phantomsplit` | UVR6 集成变体；模型独立许可 | `不导入-领域不符与许可限制` |
| `roformer` | MIT（BS-RoFormer / Mel-Band RoFormer 推理代码）；社区权重多未声明许可 | `不导入-领域不符与许可限制` |
| `roformer_official` | MIT 参考实现；社区权重各自许可 | `不导入-领域不符与许可限制` |
| `scnet` | 代码见上游页（未明示宽松商用许可）；模型独立许可 | `不导入-领域不符与许可限制` |
| `scnet_roformer` | 混合架构代码；社区权重各自许可 | `不导入-领域不符与许可限制` |
| `sub_roformer` | MIT（SubRoformer 代码）；模型独立许可 | `不导入-领域不符与许可限制` |
| `universr` | MIT（UniverSR 代码）；模型独立许可 | `不导入-领域不符与许可限制` |
| `variants` | 多模型变体适配层；模型独立许可 | `不导入-领域不符与许可限制` |
| `vit_mel_roformer` | 代码见上游页（未明示宽松商用许可）；模型独立许可 | `不导入-领域不符与许可限制` |
| `vr_network` | MIT（tsurumeso vocal-remover 代码）；社区权重多未声明许可 | `不导入-领域不符与许可限制` |

- **158 个目录模型许可统计**（`uvr6/data/model_catalog.json`）：`unspecified`: **105** ｜ `empty-object`: **23** ｜ `MIT`: **16** ｜ `CC BY-NC-SA 4.0`: **4** ｜ `CC BY 4.0`: **4** ｜ `GPL-3.0`: **3** ｜ `Apache-2.0`: **2** ｜ `CC BY-NC 4.0`: **1**。

---

## 九、待核实项与合规边界备忘

1. **FredTalk 第一方 MIT 纯函数（`component-adaptation.ts` / `FullscreenVideoWindow.tsx`）**：许可清晰（2026-10-13 MIT 授权）、无受限字体/媒体，但本轮为保持组件库克制避免引入冗余封装暂未导入，已标注 `待按需评估(MIT可合法导入-暂不导入)`；若后续复杂长片需要“精确字形排版 + 高亮画刷框计算 + 跨段媒体时间连续映射”，可随时合规导入 `component-adaptation.ts`（保留 FredTalk MIT 声明）。
2. **OrenCut `#34–#36` 源码版权审慎边界**：虽处于 MIT 仓库内且有 Remotion 代码，但 README 与代码注释注明参照第三方视频博主编排或依赖真人样片，为避免视觉抄袭争议本轮一律归为 `仅参考`，不搬运代码。
3. **Remotion 商业渲染授权提醒**：库内 `vendor/video-shotcraft/`、`vendor/muzhi-knowledge-pilot/` 与 `vendor/muzhi-semantic-actions/`（`.tsx` 部分）在渲染成片时依赖 Remotion；个人及 `≤ 3` 人团队可按 Remotion 免费条款使用，**超过 3 人的营利组织须另购 Remotion Company License**，或改用零 React 依赖的 `HyperFrames`（Apache-2.0）+ `original/` 路线。
