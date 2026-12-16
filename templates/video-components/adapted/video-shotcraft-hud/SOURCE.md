# 来源与改动说明（`adapted/video-shotcraft-hud` · P0-5）

- **上游来源**：`vendor/video-shotcraft/assets/lib/{DigitRoll.tsx, Caption.tsx}`（`Vincentwei1021/video-shotcraft`，Commit `a05b9b1`）
- **原许可证与署名**：`Apache-2.0`，`Copyright 2026 Wei Yihao`
- **本目录许可**：严格延续 **`Apache-2.0`**（原样保留上游 `LICENSE` 与 `NOTICE`，每份改写文件头部按 Apache-2.0 第 4(b) 条标注改动说明），**绝不改标 MIT**。

## 逐文件改动清单

1. **新增 `src/hud-math.ts`**：
   - 抽离 `DigitRoll` 的逐位里程表滚轮位移计算 `computeDigitRollColumns()` 与 `checkMetricHoldBudget()`（校验滚数落定后保留 `≥ 1.0s` 稳定阅读窗，自动检测中文单位与差额胶囊语义色）；
   - 实现 `computeSafeSubtitleLayout()`：统一驱动 `SafeSubtitleBar` 的 `badge`（22px 信息条）与 `subtitle`（56px 主字幕）双模式，并在主字幕模式下强制执行 `竖屏 ≤ 14 字 / 横屏 ≤ 20 字`、去尾标点、禁换行孤字与竖屏 `20:9` 底栏 `≥ 380px` 安全区约束。
2. **新增 `src/MetricDigitHero.tsx`**（衍生自 `DigitRoll.tsx`）：
   - 保留原逐位滚过一整条数字带（`0-9` 重复带）+ `tabular-nums` 等宽防抖核心；
   - 接入 4 套皮肤 Tokens（优先 `alert-ledger` / `obsidian-terminal`），补齐主标题 `headline`、中文单位后缀 `unit`、落定后点亮的差额胶囊 `deltaBadge`（支持 `danger` / `safe` / `accent` 语义态）与口径脚注 `footnote`。
3. **新增 `src/SafeSubtitleBar.tsx`**（衍生自 `Caption.tsx`）：
   - 保留原 8 帧淡入淡出与轻推微动效；
   - 新增 `mode: 'subtitle' | 'badge'`：默认 `subtitle` 56px 高对比主字幕条（匹配审美准则 Q11 与 `director-cut-studio` 单行红线），可选 `badge` 22px 信息条兼容上游角标风格；
   - 绑定 4 套皮肤 Tokens 与横竖屏自动安全底距。
