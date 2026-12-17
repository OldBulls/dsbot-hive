# P1 · 3D 桌面接触影卡片舞台（`adapted/video-shotcraft-3d`）

基于 `vendor/video-shotcraft/assets/lib/FlatPanel.tsx` 与 `helpers/camera.tsx` 封装的可复用 3D 桌面卡片运镜舞台，支持真实 2x 产品界面截图贴图、多卡摆放、3 套横竖屏预设运镜、4 套 `director-cut-studio` 皮肤灯光与单行中文字幕叠加。

## 一、包含组件与输入契约

| 导出 | 作用 | 核心 Props / 参数 |
| --- | --- | --- |
| `DeskCardStage3D` | `<ThreeCanvas>` 3D 桌面卡片舞台 | `cards`（`DeskCardSpec[]`：`id`, `textureSrc?`, `aspectRatio?`, `width?`, `position?`, `yaw?`）, `cameraPreset?`（`'hero-glide' \| 'overhead-drop' \| 'graze-orbit'`）, `keyframes?`, `shake?`, `skinId?`, `orientation?`, `eyebrow?`, `title?`, `subtitle?` |
| `evaluateCameraRig3D` | 纯 TS 3D 相机关键帧 + 手持微漂移插值 | `{ keyframes, frame, fps?, shake?, easing? }` → `{ pos, look, fov, segmentIndex, segmentProgress }` |
| `buildPresetCameraKeyframes` | 横/竖屏 3D 预设运镜生成器 | `(preset, durationFrames, orientation)` → `CamKeyframe3D[]` |
| `resolveStage3DLighting` | 4 套皮肤对应 3D 背景/桌面/灯光参数 | `(skinId)` → `Stage3DLighting` |

舞台从合成读取实际帧率，默认 `shake=0.012`，设为 0 关闭漂移。单独调用相机函数时请传正数 `fps`（省略按 30 计算），并按实际帧率换算关键帧。`frame` 须为有限数，允许分数帧。漂移由秒数确定，支持跳帧和乱序渲染。

## 二、可选 Peer 依赖说明

本组件属于 **3D 增强件**，纯 2D 工程无需安装；仅在引入 `DeskCardStage3D.tsx` 时需要以下依赖（`src/stage3d-math.ts` 为纯 TS 零依赖）：

- **必装运行时依赖**：`react`（`>=18`）、`remotion`（`>=4.0`）
- **可选 3D Peer 依赖**：`three`（`>=0.160`）、`@types/three`、`@react-three/fiber`（`>=8` 或 React 19 对应 `9.x`）、`@remotion/three`（与 `remotion` 同版本）
- **无头渲染提示**：在无 GPU 的无头 Chromium 环境（如 CI/部分服务器）渲染 WebGL 须启用 `--gl=angle` 或 `--gl=swangle`（SwiftShader）；若宿主环境禁用 WebGL，请回退使用 2.5D CSS 透视件 `adapted/shotcraft-x-muzhi-capture/ProductCaptureCam`。

## 三、最小使用示例

```tsx
import { DeskCardStage3D } from './adapted/video-shotcraft-3d/src/DeskCardStage3D';

export const Workbench3DHero = () => (
  <DeskCardStage3D
    skinId="warm-editorial"
    orientation="landscape"
    cameraPreset="hero-glide"
    eyebrow="3D 界面斜角环绕"
    title="真实工作台 2x 截图立体呈现"
    subtitle="立体接触影让核心界面更聚焦"
    cards={[
      {
        id: 'main-card',
        textureSrc: 'captures/pc-01-overview-1440x900.png',
        aspectRatio: 16 / 10,
        width: 3.3,
        position: [0, 0.02, 0],
        yaw: -0.06,
      },
    ]}
  />
);
```

## 四、许可与署名

- **许可证**：严格保留 **`Apache-2.0`**（见 [LICENSE](./LICENSE) 与 [NOTICE](./NOTICE)），**未改标 MIT**；
- **上游署名**：`Copyright 2026 Wei Yihao`（`Vincentwei1021/video-shotcraft@a05b9b1`）；
- **渲染引擎商业边界**：调用 Remotion 渲染时，个人及 `≤ 3` 人团队可免费使用，超过 3 人的营利组织须遵守 Remotion Company License。

## 五、改动摘要与验证程度

- **改动说明**：见 [SOURCE.md](./SOURCE.md)。
- **验证程度**：见 `adapted/VERIFICATION.md`（含纯逻辑单测、严格 `tsc --noEmit` 及隔离 Remotion+Three.js QA 工程真实 3D 静帧渲染结果）。
