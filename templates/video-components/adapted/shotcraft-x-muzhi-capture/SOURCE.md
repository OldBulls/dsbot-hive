# 来源与改动说明（`adapted/shotcraft-x-muzhi-capture` · P0-4）

- **上游来源 1（布局级 CSS `zoom` 相机架构）**：`vendor/video-shotcraft/assets/lib/PageCam.tsx`（`Vincentwei1021/video-shotcraft`，Commit `a05b9b1`，`Apache-2.0`，`Copyright 2026 Wei Yihao`）
- **上游来源 2（同世界相机与滚动制动纯函数）**：`vendor/muzhi-semantic-actions/src/SceneCoordinate.ts`（`JasperMZ-Zcy/muzhi-video-studio`，Commit `03d0800`，`MIT`，`Copyright (c) 2026 牧之远见（JasperMZ-Zcy）`）
- **本目录许可**：组合衍生品遵守 **`Apache-2.0`**（保留 `LICENSE-APACHE-2.0`），并原样随附 `SceneCoordinate.ts` 的 `LICENSE-MIT` 与双署名 `NOTICE`，**严禁改标为纯 MIT**。

## 逐文件改动清单

1. **未修改上游 `SceneCoordinate.ts`**：直接通过相对路径导入 `scrollBrakeAt` 与 `validateScrollBrake`。
2. **新增 `src/capture-math.ts`**（源自 `PageCam.tsx` 布局级 CSS `zoom` 数学推导 + 组合 `SceneCoordinate.ts`）：
   - 实现 `computeLayoutZoomTransform()`：采用 CSS `zoom` 放大布局盒而非 `transform: scale()`，根治 Chromium 3D 合成层文字糊边；同时泛化视口中心为 `(vw/2, vh/2)`，同时支持 `1920×1080` 与 `1080×1920`；
   - 实现 `computeInverseScaledCursor()`：保证任意缩放倍率（`1.6x–2.4x`）下光标屏幕等效像素尺寸恒定（`innerSize = desiredScreenSizePx / zoom`），不随界面推近巨化失真；
   - 实现 `validateSafeRangeSec()` 与 `resolveSafeVideoFrames()`：**强制 `safeRangeSec: [startSec, endSec]` 凭证物理裁切**，校验起止合法性并严格钳位 `startFrom` / `endAt` 帧号，确保敏感凭证区间绝不会被取样上屏；
   - 实现 `validateCaptureMotionPacing()`：硬核对单次推近 `≤ 1.4s` 与纯页面滚动 `≤ 2.0s` 节奏红线。
3. **新增 `src/ProductCaptureCam.tsx`**（基于 `PageCam.tsx` 改造）：
   - 同时支持 `mediaType: 'screenshot'`（2x 整页截图 `<Img>`）与 `mediaType: 'video'`（安全录屏 `<OffthreadVideo>`，强制要求传 `safeRangeSec` 并静音播放）；
   - 支持不透明实心色块遮罩 `redactionBoxes[]`（禁止用高斯模糊遮敏感栏）；
   - 接入 `director-cut-studio` 4 套皮肤 Tokens 渲染焦点高亮框、逆缩放矢量光标与说明签。
