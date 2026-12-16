# 来源与改动说明（`adapted/muzhi-semantic-actions` · P0-2 全四件语义原语封装）

- **上游来源**：`vendor/muzhi-semantic-actions/src/{RowCanvasTransfer.tsx, FocusHandoff.tsx, PolarContourMorph.tsx, CountParticleFill.tsx}`（原源 `https://github.com/JasperMZ-Zcy/muzhi-video-studio.git`，Commit `03d0800513237f4a5ca40302ca5cb1218adf4024`）
- **原许可证**：`MIT`（`Copyright (c) 2026 牧之远见（JasperMZ-Zcy）`）
- **本目录许可**：延续上游 `MIT` 并保留完整 `LICENSE` 与 `NOTICE`，不改标其他许可。

## 逐文件改动清单

1. **未修改上游原语**：全部 4 个封装件直接通过相对路径导入 `vendor/muzhi-semantic-actions/src/{RowCanvasTransfer,FocusHandoff,PolarContourMorph,CountParticleFill}.tsx`，保持上游单对象连续迁移、焦点交棒、极坐标轮廓形变与单位颗粒筑柱算法及约束校验器原样不变。
2. **新增/扩展 `src/layout.ts`**：
   - `buildListToCanvasPlan()`：根据横屏（`1920×1080`）或竖屏（`1080×1920`，避开 `20:9` 底部 `≥380px` 安全区）自动生成列表槽位 `source` 与展开画布 `target` 矩形，以及满足上游 `validateRowCanvasTransfer` 硬约束的 `checkAt / departAt / arriveAt` 帧序；
   - `buildFocusHandoffPlan()`：生成满足 `validateFocusHandoff` 与 `≥ 0.85s` 停读窗口的焦点交棒时间点；
   - `buildStarContourRadii()` + `buildPolarContourPlan()`：将 3–16 维归一化得分平滑重采样为 16–256 点正半径星形轮廓（或等比安全缩放原始半径），自动计算满足 `validatePolarContourMorph` 画布包含约束与 `readUntil >= morphEnd + 12` 停读约束的横竖屏舞台布局；
   - `buildCountParticlePlan()`：校验可整除单位颗粒、总量 `≤ 200`、`unit-columns` 单列 `≤ 12` 粒、`measured` 模式相对路径与 64 位 SHA-256 及 `readUntil >= fallEnd + 15` 停读窗，并限定 SVG 区域严格位于安全底线之上。
3. **新增 `src/ListToCanvasFlow.tsx`**：封装 `RowCanvasTransfer`，绑定 4 套皮肤 Tokens 与标题/详情卡片壳。
4. **新增 `src/FocusHandoffStage.tsx`**：封装 `FocusHandoff`，提供皮肤底板与有序焦点交棒舞台。
5. **新增 `src/PolarContourMorphStage.tsx`**：封装 `PolarContourMorph`，增加 4 套皮肤舞台、参考同心环与轴标签、起点/目标状态切换面板、形变进度条与可选单行中文字幕（竖屏 `≤14` / 横屏 `≤20`）。
6. **新增 `src/CountParticleFillStage.tsx`**：封装 `CountParticleFill`，增加 4 套皮肤外框、实测/示意来源徽章、按皮肤自动赋色柱列与可选单行中文字幕。
