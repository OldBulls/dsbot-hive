# `adapted/_shared/` — 共享皮肤令牌与安全区/字幕硬约束工具

本目录为组件库第一方原创基础层（`MIT`，`Copyright (c) 2026 OldBulls`），零外部 npm 依赖，供 `adapted/` 下各适配候选统一复用，避免各子目录重复维护皮肤色板或安全区常量。

## 文件说明

- `skins.ts`：内置同步自 `director-cut-studio/assets/skins/*.tokens.json` 的 4 套去品牌视觉皮肤（`alert-ledger`、`clean-product-glass`、`obsidian-terminal`、`warm-editorial`），全部仅引用系统字体或 `SIL OFL 1.1` 开源字体名（零受限商业字体），提供 `resolveSkinTokens(skinId, overrides?)`。
- `safety.ts`：
  - `SAFE_ZONES`：竖屏 `1080×1920`（20:9 全面屏与平台交互避让：顶 `≥130px`、底 `≥380px`、右交互带 `≥120px`）与横屏 `1920×1080` 安全区计算；
  - `normalizeSingleLineSubtitle(text, orientation, options)`：去尾标点、禁换行孤字、硬校验竖屏 `≤14` 字 / 横屏 `≤20` 字；
  - `clamp`、`smoothstep`、`easeOutCubic`、`lerp`：零依赖确定性插值函数。
