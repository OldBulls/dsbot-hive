# 自研原创视频组件与机制沉淀区（`original/`）

本目录用于索引并沉淀团队 100% 洁净室原创（`MIT` 许可、零第三方受限素材）的参数化视频机制与纯代码原语。

## 1. 目录边界、单一事实源与单向只读镜像约定

> **目录内容边界**：`original/` 目录存放两类自编 `MIT` 纯文本资产：① **12 张参数化静音动效机制卡单向只读镜像**（`director-cut-studio-mechanisms.mirror.json`）；② **`original/neo-editorial-flow/`（12 个纯文本文件，4 个通用 Remotion 动效组件：`CardWallBackdrop` / `NodeConvergeFlow` / `BigNumberHighlight` / `StepPillProgress`，零二进制媒体、配 9:16 & 16:9 纯中性示例与单测，已通过库外实渲与 W453 独立对抗审计三次复审并正式转正为 `ready-render-verified`）**。其余 5 套叙事结构、4 套视觉皮肤 Tokens 与 2 个 `.mjs` 原语驻留于已安装的正式技能目录 `director-cut-studio/assets/`。

为避免技能仓库与长期组件库双头维护产生分叉，首批自研机制与参考原语以已安装的正式技能 `director-cut-studio` 为**唯一编辑真源**：

- **正式技能真源资产分布**（位于已安装的正式技能目录 `director-cut-studio/assets/`）：
  - 12 条参数化静音动效机制目录：`assets/mechanisms/catalog.json`（含 `metric-ledger-roll`、`dual-state-compare`、`list-to-canvas-flow`、`interface-spotlight-focus`、`multi-doc-stream-hub`、`step-checklist-tick`、`terminal-command-trace`、`verdict-pill-banner`、`evidence-quote-card`、`milestone-ladder-track`、`clean-chapter-divider`、`capture-zoom-cursor-cue`）→ **已单向镜像到本目录**
  - 2 个零依赖纯代码字符串参考原语：`assets/primitives/metric-ledger-roll.mjs`、`assets/primitives/dual-state-compare.mjs` → **驻留技能真源（不在 `original/` 内）**
  - 5 套叙事结构蓝图：`assets/structures/*.json`（含通用产品 7 拍 `product-value-ab-roll.json`）→ **驻留技能真源（不在 `original/` 内）**
  - 4 套去品牌视觉皮肤 Tokens：`assets/skins/*.tokens.json` → **驻留技能真源（不在 `original/` 内）**
- **本目录只读镜像**：`director-cut-studio-mechanisms.mirror.json`（与正式技能 `assets/mechanisms/catalog.json` 一致，SHA-256：`7ab7fb12b5f6bbdc030a542eb8320c70e781735b7d45a65dcc0c35b9472551d2`）仅作为本地组件库总表检索快照，**请勿直接手改镜像文件**；修改机制定义时请先更新已安装正式技能目录中的 `director-cut-studio/assets/mechanisms/catalog.json`，再单向同步至此。

## 2. 重点成片新镜头反哺沉淀规范

当日常某期视频新写的定制镜头验证表现优异、拟升格为长期复用组件时：
1. 剥离当期业务专有名词、个人姓名、真实价格与私有截图，改为类型化 `inputs` 参数与 `skinTokens` 皮肤变量；
2. 将脱敏后的 `.tsx` / `.mjs` 纯文本源码放入本目录子文件夹（如 `original/scenes/<mechanism-id>/`），**严禁放入预烘焙 MP4、图片、字体或音效二进制**；
3. 在组件库根目录 `catalog.json` 登记 `license: "MIT"` 与 `provenance`（`origin: "cleanroom-authored"`，`containsThirdPartyMedia: false`），跑通 `director-cut-studio/scripts/component-gate.mjs` 校验。
