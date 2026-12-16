# 来源与合规归档记录（`vendor/muzhi-shotcraft`）

- **中转来源仓库**：`https://github.com/JasperMZ-Zcy/muzhi-video-studio.git`
- **中转提交（Commit）**：`03d0800`（完整哈希：`03d0800513237f4a5ca40302ca5cb1218adf4024`）
- **原源仓库与提交**：`https://github.com/Vincentwei1021/video-shotcraft` @ `5f047c7cfe10d6616fe59160a750fcfaea510b2e`
- **导入日期**：`2026-12-16`
- **许可证**：`Apache-2.0`（原样保留完整 `LICENSE` 与原始版权署名）
- **原始版权署名**：`Copyright 2026 Wei Yihao`

## 1. 去重结果与本次导入清单（共 37 个纯文本文件）

牧之仓 `plugins/muzhi-video-studio/assets/shotcraft/full-cards/` 共收录了来自 `video-shotcraft@5f047c7` 的 **157 张** Apache-2.0 纯文本镜头配方卡。与本库已导入的 `vendor/video-shotcraft/references/shots/`（`video-shotcraft@a05b9b1`，**124 张**）逐路径比对后：

- **124 张重叠卡**：已在 `vendor/video-shotcraft/references/shots/` 存在（不再重复入库，避免双份分叉）；
- **33 张唯一增量卡**：仅存在于 `5f047c7` 批次、不在 `a05b9b1` 中，全部具备完整 Apache-2.0 许可、逐卡 `upstream_blob_sha1` 溯源与 `PUBLIC-REUSE-RECORD.json` 公开分发审批（`public_export_eligible: true`），已按原分类结构干净导入本目录 `cards/`：
  - `data/`（8 张）：`avatar-grid-radial-build-colorize.md`、`counter-confetti.md`、`cycle-glass-node-morph.md`、`hatch-depth.md`、`odometer-digit-roll.md`、`particle-celebrate-hits.md`、`particle-sand-fill.md`、`ring-diagram-annotation-reveal.md`
  - `effects/`（2 张）：`dashboard-glow-highlight-pill.md`、`line-boil.md`
  - `interaction/`（4 张）：`ai-stream-response.md`、`chip-lift-to-user-pill.md`、`command-palette-summon.md`、`input-trigger-moves.md`
  - `outro/`（1 张）：`edit-hook-moves.md`
  - `rhythm/`（3 张）：`montage-rhythm-moves.md`、`smear-multiples.md`、`spectrum-morph-ui.md`
  - `transition/`（4 张）：`bubble-swarm-takeover.md`、`color-block-step-wipe.md`、`cube-navigation.md`、`paper-plane-messenger.md`
  - `typography/`（4 张）：`cel-flash-stomp.md`、`scramble.md`、`split-flap-title.md`、`typing-code-block.md`
  - `ui-entrance/`（7 张）：`floating-glossy-label-pills.md`、`morph-from-primitive.md`、`paper-craft-moves.md`、`platform-hinge-rise.md`、`runway-ground-skim.md`、`skeleton-reveal.md`、`svg-shape-morph.md`

- **随附许可与索引文件（4 份）**：
  - `LICENSE`（Apache-2.0 原文与 `Copyright 2026 Wei Yihao`）
  - `PUBLIC-REUSE-RECORD.json`（牧之仓公开源码复用审核记录）
  - `incremental-index.json`（上述 33 张唯一增量卡的机器可读索引，保留每卡上游路径、`upstream_blob_sha1` 与本地 `sha256`）
  - `SOURCE.md`（本文件）

## 2. 明确排除清单（物理零导入）

- **124 张重叠卡**：避免与 `vendor/video-shotcraft/references/shots/` 重复。
- **`cards/` 精选 6 张与 `asset-records/` 6 份记录**：其中 5 张已存在于 `vendor/video-shotcraft/references/shots/`，唯一未重叠的 `ring-diagram-annotation-reveal.md` 已纳入本目录 `cards/data/`。
- **`pinned-code-study.json`、`catalog.json`、`full-index.json`（含未钉死外链预览观察备注）**：属于牧之内部研究/选型笔记，不作为通用视觉组件直接混入。
- **零二进制媒体**：不包含任何 MP4 预览、截图、音频或字体文件。

## 3. 使用边界

- 本目录 33 张卡为**纯文本动效配方与参数手册**（`ready-spec`），不自带 `.tsx` 演示源码，落地时须在项目工程中按卡片参数与「已知坑」结合我方皮肤 Tokens 与真实脱敏内容自行实现，并遵守 Apache-2.0 署名要求。
