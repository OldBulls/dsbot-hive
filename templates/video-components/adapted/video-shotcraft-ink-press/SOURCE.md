# 来源与改动说明（`adapted/video-shotcraft-ink-press` · P0-3）

- **上游来源**：`vendor/video-shotcraft/template/src/aifl/{Main.tsx, PaperTitleCard.tsx}` 与 `template/src/Root.tsx`（`Vincentwei1021/video-shotcraft`，Commit `a05b9b1`）
- **原许可证与署名**：`Apache-2.0`，`Copyright 2026 Wei Yihao`
- **本目录许可**：严格延续 **`Apache-2.0`**（保留上游 `LICENSE` 与 `NOTICE`，每份改写文件头部按 Apache-2.0 第 4(b) 条标注改动说明），**绝不改标 MIT**。

## 本轮施工边界（严格遵守）

本轮只做**可替换输入的结构改造与中性线框占位示例**，**不伪造任何产品截图、品牌 Logo 或假 UI**，亦不复制上游 `template/public/` 的 27 张 PNG 或 11 个 MP3。

## 逐文件改动清单

1. **新增 `src/promo-config.ts`**（改造自 `Main.tsx` 中的 `AIFL_SHOTS` / `TITLE_CARDS` / `CAPTIONS` / `SFX` / `parseWords`）：
   - 彻底剥离硬编码的 `"AI Foundation Lab"`、`"TEAM RESEARCH CONSOLE"`、英文宣传句与指向缺失文件的 `audio/*.mp3` 数组；
   - 定义强类型 `InkPressPromoConfig` 输入契约（`mode: 'placeholder' | 'production'`、`skinId`、`brand`、`shotDurations`、`titleCards`、`captions`、`mediaSlots`、`audio`）；
   - 实现 `buildInkPressTimeline()`：任一镜头时长变更时自动重排全片 10 段 `from` 绝对帧号、总帧数与 4 处 `FlashCut` 切点，避免人工手算错位；
   - 实现 `validateInkPressConfig()`：校验全部横屏中文字幕 `≤ 20` 字无换行、开/尾字标 hold 帧预算，并在 `mode === 'production'` 时强制阻断缺失真实截图槽位或 `layoutJson` 的配置。
2. **新增 `src/example-neutral-config.json`**：
   - 100% 中性占位示例 JSON，仅演示数据结构与 10 段能量弧线，无上游品牌与真实产品素材路径。
3. **新增 `src/NeutralPlaceholderStage.tsx`**：
   - 在 `mode: 'placeholder'` 下绘制透明诚实的工程线框占位板（显式标注该镜头对应的目标槽位文件与 `TEMPLATE.md` 替换清单），绝不冒充真实产品界面截图。
4. **新增 `src/ParameterizedInkPressPromo.tsx`**：
   - 串联 10 段能量弧线、4 张可换肤 `*强调词*` 字卡、`SafeSubtitleBar`（横屏 `≤ 20` 字单行字幕）、`FlashCut`（直接复用未改动的 `vendor/video-shotcraft/assets/lib/FlashCut.tsx`），并支持按 `audio.sfxEnabled` / `audio.bgmEnabled` 双版出片（带 BGM / 纯 SFX）。

## 后续改动（2026-12-16 · production 真实素材验证）

- 在 `src/ParameterizedInkPressPromo.tsx` 增加 production 可视实现：
  - 新增可选 `layout?: InkPressLayoutData` prop，用 `live-layout.json` 中的真实 `hero` 坐标驱动 `heroCard4x` 在开场弹出落位；
  - `ProductionScreenshotSlot` 增加轻微推近（`≤3.5%`），保留真实全页截图；
  - 新增真实 `ProductionOutro` 收束卡（真实 hero 卡 + `brand.name/kicker/tagline`），production 模式不再输出占位线框；
- 新增真实素材生产工程验证（工作台 2x 整页截图、4x hero、真实 DOM 布局快照、6 个 CC0 音效）与 36.224s/1920×1080/30fps 成片；真实素材与成片保留在库外生产工程，**不进入本纯文本库**。
- 既有 placeholder 模式与保护不变；上游 Apache-2.0 许可与版权声明继续保留。
