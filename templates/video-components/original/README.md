# 自研原创视频组件与机制沉淀区（`original/`）

新增原语在 `original/primitives/`（4 枚随 16 张机制卡镜像配套 + 5 枚 `v0.7.0` 双栈纯代码原语及 `remotion-adapter.mjs`），产品推荐目录升级为 **`v0.7.0` 共 51 项**。

本目录用于索引并沉淀团队 100% 洁净室原创（`MIT` 许可、零第三方受限素材）的参数化视频机制与纯代码原语。

## 1. 目录边界、单一事实源与单向只读镜像约定

> 本目录含 16 张静音机制卡镜像、9 个原创原语（4 个机制卡配套原语 + 5 个 `v0.7.0` 双栈原语）、共享布局 `stage.mjs`、双栈适配器 `remotion-adapter.mjs` 与 MIT 许可。另含独立的 neo-editorial-flow 组件。

为避免技能仓库与长期组件库双头维护产生分叉，首批自研机制与参考原语以已安装的正式技能 `director-cut-studio` 为**唯一编辑真源**：

- **正式技能真源资产分布**（位于已安装的正式技能目录 `director-cut-studio/assets/`）：
  - 16 条参数化静音动效机制目录：`assets/mechanisms/catalog.json`（含 `metric-ledger-roll`、`dual-state-compare`、`list-to-canvas-flow`、`interface-spotlight-focus`、`multi-doc-stream-hub`、`step-checklist-tick`、`terminal-command-trace`、`verdict-pill-banner`、`evidence-quote-card`、`milestone-ladder-track`、`clean-chapter-divider`、`capture-zoom-cursor-cue`、`bento-map-hub-navigator`、`persistent-stepper-workspace`、`hook-wall-claim-proof-opener`、`human-auto-workload-ledger`）→ **已单向镜像到本目录**
  - 6 个原语中，原滚数、双态对比随导演技能提供，其余 4 个原语及共用模块位于 `original/primitives/`。
  - 5 套叙事结构蓝图：`assets/structures/*.json`（含通用产品 7 拍 `product-value-ab-roll.json`）→ **驻留技能真源（不在 `original/` 内）**
  - 4 套去品牌视觉皮肤 Tokens：`assets/skins/*.tokens.json` → **驻留技能真源（不在 `original/` 内）**
- **本目录只读镜像**：`director-cut-studio-mechanisms.mirror.json`（与正式技能 `assets/mechanisms/catalog.json` 一致，SHA-256：`7687cd0245ae48547fc7a2eec8c7fbbf12c342079452c554dd86b44aac55f045`）仅作为本地组件库总表检索快照，**请勿直接手改镜像文件**；修改机制定义时请先更新已安装正式技能目录中的 `director-cut-studio/assets/mechanisms/catalog.json`，再单向同步至此。

## 2. 重点成片新镜头反哺沉淀规范

当日常某期视频新写的定制镜头验证表现优异、拟升格为长期复用组件时：
1. 剥离当期业务专有名词、个人姓名、真实价格与私有截图，改为类型化 `inputs` 参数与 `skinTokens` 皮肤变量；
2. 将脱敏后的 `.tsx` / `.mjs` 纯文本源码放入本目录子文件夹（如 `original/scenes/<mechanism-id>/`），**严禁放入预烘焙 MP4、图片、字体或音效二进制**；
3. 在组件库根目录 `catalog.json` 登记 `license: "MIT"` 与 `provenance`（`origin: "cleanroom-authored"`，`containsThirdPartyMedia: false`），跑通 `director-cut-studio/scripts/component-gate.mjs` 校验。

## 五、四张机制卡调用契约

每张卡从同名 `original/primitives/*.mjs` 导入下列函数。先传 `computeXState({...inputs,frame,fps})`，再传 `renderXMarkup(inputs,skinTokens,state)` 得到可挂载的静音标记。后者以帧号和帧率复算几何，避免插入外部标记。帧号默认 0，帧率默认 30。皮肤传对应的本机令牌对象，传空对象时使用内置配色。每张卡的 `inputs` 含类型、上限及默认值，未列默认值的可选文案省略即不展示，必填项无替代值。示例图路径只用于说明，调用方提供合规本地图片。

| 函数组 | 约定 |
|---|---|
| `computeBentoMapState / renderBentoMapMarkup` | 4–8 个节点。分组若给出则必须无重叠且覆盖所有节点。索引从零起，完成数组最后一项是本次回航对象，当前项不能已完成。概览落章后停留至少 42 帧，复盘从 `freezeFrom30` 起保持至少 36 帧。 |
| `computeStepperState / renderStepperMarkup` | 4–7 步。首个触发秒数为 0，相邻至少 1.2 秒。自动模式用整段时钟，手动指定当前工序时用本次切换的局部帧号。证物槽按步骤编号映射本地图片，可挂预渲染波形、录屏帧或质检图。省略整组则只展示工序名。仅在流程镜头内使用。 |
| `computeHookWallState / renderHookWallMarkup` | 6–24 张自有图。双证必须提供证物，未传拍平时刻则保持斜墙。数字须连单位传入。 |
| `computeWorkloadState / renderWorkloadMarkup` | 全天模式按人工分钟数除以 1440 显示时长占比，12 像素标记独立于比例。自动轨仅用于覆盖全天的管线。压缩模式接收 4–7 行与显式新旧用时，不推算或补写业务数字。并发 1–8 层，静止窗从 `freezeFrom30` 起至少 36 帧。 |

竖屏 1080×1920，核心区横向 116–924，地图纵向 220–1440，底部至少留 380 像素。横屏 1920×1080，关键文案避开右下角 420×220。无内置音乐、字幕或播放进度条。按每秒 30 帧标记的停顿时长由宿主排片保留。纯文本原创 MIT，署名见primitives/LICENSE。

## 六、五枚双栈纯代码原语（`v0.7.0`）与 `remotion-adapter.mjs`

| 组件 ID | 入口文件 | 导出函数 | 核心机制与边界 |
|---|---|---|---|
| `blind-slot-reveal-matrix` | `primitives/blind-slot-reveal-matrix.mjs` | `computeBlindSlotMatrixState` / `renderBlindSlotMatrixMarkup` | 3–5 盲盒槽，每槽间隔 `>=0.9s`，10 帧高斯模糊消散显影 + 焦点描边交棒 |
| `strike-to-rulebook-ledger` | `primitives/strike-to-rulebook-ledger.mjs` | `computeStrikeRulebookState` / `renderStrikeRulebookMarkup` | 2–4 误区横划 + 防重叠退位 + 右侧/下方手册收纳与计数跳字 |
| `wallclock-milestone-sprint` | `primitives/wallclock-milestone-sprint.mjs` | `computeWallclockSprintState` / `renderWallclockSprintMarkup` | 4–6 节点真实壁钟跨午夜解缠算差值 + 矢量微卡 + 总耗时方括号 |
| `detour-vs-direct-path-stage` | `primitives/detour-vs-direct-path-stage.mjs` | `computeDetourDirectState` / `renderDetourDirectMarkup` | 2–4 中转绕行曲线原位 25% 压暗对照 + 12 帧主色直达箭线（零外部耦合） |
| `synced-excerpt-metric-plaque` | `primitives/synced-excerpt-metric-plaque.mjs` | `computeSyncedExcerptState` / `renderSyncedExcerptMarkup` | 必填 `sourceCitation` 诚实门禁 + 跨行荧光笔刷擦亮 + 等宽读数牌同步滚数 |

- **双栈挂载（`original/primitives/remotion-adapter.mjs`）**：
  - **HyperFrames**：`mountHyperFramesPrimitive(el, 'blind-slot-reveal-matrix', inputs, skin)` 返回 `{ renderAtFrame(f), renderAtSec(s), freezeFrom30 }`；
  - **Remotion**：`bindRemotionPrimitives({ createElement, useCurrentFrame, useVideoConfig })` 注入宿主 React/Remotion 钩子，零外部包硬编码，自动按 `width/height` 推导 `16:9` / `9:16`。
