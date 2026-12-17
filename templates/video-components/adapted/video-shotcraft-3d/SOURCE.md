# 来源与改动说明（`adapted/video-shotcraft-3d` · P1 3D 桌面卡片舞台）

- **上游来源**：
  - `vendor/video-shotcraft/assets/lib/FlatPanel.tsx`
  - `vendor/video-shotcraft/assets/lib/helpers/camera.tsx`
  - `vendor/video-shotcraft/assets/lib/helpers/shake.ts`
  - `vendor/video-shotcraft/assets/lib/helpers/motion.ts`
  - 原源仓库：`https://github.com/Vincentwei1021/video-shotcraft`，Commit `a05b9b1bd88404db8608b97ee55fb20e5b506db2`
- **原许可证与署名**：`Apache-2.0`（`Copyright 2026 Wei Yihao`）。
- **本目录许可**：严格延续 **`Apache-2.0`**（保留完整 [LICENSE](./LICENSE) 与 [NOTICE](./NOTICE)），**绝不改标为 MIT**。

## 逐文件改动清单

1. **未修改上游源码**：直接导入未改动的 `vendor/video-shotcraft/assets/lib/FlatPanel.tsx`。`helpers/shake.ts` 仅留作改造来源，现已解除运行时依赖。
2. **新增 `src/stage3d-math.ts`（零 WebGL 纯 TypeScript）**：
   - 2026-12-18 将手持漂移改为按秒采样的 0.18–0.41 赫兹正弦叠加，视点跟随系数为 0.25。非有限帧号在入口拒绝。保留 `helpers/camera.tsx` 的关键帧插值语义，预设中点保留分数帧。使用无副作用纯函数 `evaluateCameraRig3D()`（修正上游 `useFrame` 中直接原地累加 `pos.x += dx` 可能导致的重复抖动风险）；
   - 新增 `validateCameraKeyframes3D()`、`computeDeskCardDimensions()`、横竖屏 3 套预设运镜 `buildPresetCameraKeyframes()`（`hero-glide` / `overhead-drop` / `graze-orbit`）与 4 套 `director-cut-studio` 皮肤三维灯光色板 `resolveStage3DLighting()`。
3. **新增 `src/DeskCardStage3D.tsx`**：
   - 在 Remotion `<ThreeCanvas preserveDrawingBuffer>` 中包裹上游 `FlatPanel`，支持传入真实 2x 截图 `textureSrc`（走 `delayRender` + `new Image()` 解码构图后绑定 `THREE.Texture` 并经两帧 `requestAnimationFrame` + `gl.render` 提交，含卸载与换图时的确定性句柄释放清理，零空帧竞态），或在无图验证时生成中性无品牌 `CanvasTexture` 夹具卡面；
   - 支持多张 3D 卡片同台摆放、安全区顶部标题叠层与 `SafeSubtitleBar` 单行中文字幕叠层。
