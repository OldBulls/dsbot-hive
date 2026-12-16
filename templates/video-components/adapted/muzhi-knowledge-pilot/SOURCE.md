# 来源与改动说明（`adapted/muzhi-knowledge-pilot` · P0-1）

- **上游来源**：`vendor/muzhi-knowledge-pilot/`（原源 `https://github.com/JasperMZ-Zcy/muzhi-video-studio.git`，Commit `03d0800513237f4a5ca40302ca5cb1218adf4024`）
- **原许可证**：`MIT`（`Copyright (c) 2026 牧之远见（JasperMZ-Zcy）`），并保留上游对 `video-shotcraft`（`Apache-2.0`，`Copyright 2026 Wei Yihao`）动效机制的署名。
- **本目录许可**：延续上游 `MIT` 并保留完整 `LICENSE` 与 `NOTICE`，不改标其他许可。

## 逐文件改动清单

1. **新增 `src/layout.ts`**：
   - 将原 `720×1280` 预览坐标规范升级为 `1080×1920`（精确 `1.5×` 坐标与字号映射），同时为底部留足 `20:9` 全面屏与平台交互安全区（`top: 140px`，`bottom >= 380px` 默认 `400px`，`left: 72px`，`right: 120px`）；
   - 接入 `adapted/_shared/safety.ts` 单行中文字幕校验（去尾标点、禁换行、硬限 `≤ 14` 字）；
   - 抽离三组件的确定性帧态计算函数，使全部布局与约束可在纯 Node.js 中直接单测。
2. **新增 `src/theme.ts`**：
   - 替代原 `PAPER_INK_THEME` 单一静态暖纸配色，直接绑定 `director-cut-studio` 全部 4 套皮肤 Tokens（`alert-ledger`、`clean-product-glass`、`obsidian-terminal`、`warm-editorial`），支持深浅背景自动切换网格纹理与对比度；零受限商业字体。
3. **改造 `src/LayeredQuestionCard1080.tsx`**（源自 `LayeredQuestionCard.tsx`）：
   - 移除硬编码演示角标 `demoLabel` 强制占位，全面参数化；
   - 升级至 `1080×1920` 与 4 套皮肤绑定；三层视差前景与提示卡严格落在 `20:9` 安全区内；新增可选单行底字幕（`≤ 14` 字硬校验）。
4. **改造 `src/TimelineProgress1080.tsx`**（源自 `TimelineProgress.tsx`）：
   - 将硬编码底语“顺序推进，不把结论抢在证据前面”改为可选参数 `footerNote`；
   - 升级至 `1080×1920` 与 4 套皮肤绑定；三阶段间距按安全区可用高度动态计算，避免挤出底栏安全区。
5. **改造 `src/ConditionComparison1080.tsx`**（源自 `ConditionComparison.tsx`）：
   - 将硬编码“对照 / 对照笔记 · 非数据”改为可配置参数（保留默认诚实标识）；
   - 24 颗分群点 SVG 与底部证据条按 `1080×1920` 与 `safeBottomPx >= 380` 自适应布局，避免被抖音/视频号底栏遮挡。
6. **新增 `src/KnowledgePilotKit.tsx`**：
   - 提供三件套 1080×1920 @ 30fps（540 帧 / 18 秒）可参数化串联入口，无硬编码示例业务内容，全部经 props 传入。
