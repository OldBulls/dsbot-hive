# P0-4 · 高清实机推近与凭证安全裁切通用件（`adapted/shotcraft-x-muzhi-capture`）

合并 `video-shotcraft/PageCam` 的**布局级 CSS `zoom` 锐利渲染**与 `muzhi/SceneCoordinate` 的**光标逆缩放 + 滚动制动**，并内建 **`safeRangeSec` 录屏凭证物理裁切**与不透明遮罩，一站式解决产品实机演示“小字糊、光标变巨、滚屏拖沓、泄露凭证”四大痛点。

## 一、输入契约（`ProductCaptureCamProps`）

| Prop | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `mediaType` | `'screenshot' \| 'video'` | 是 | `screenshot` 传 2x 产品截图；`video` 传实机录屏 MP4 |
| `src` | `string` | 是 | `staticFile()` 相对路径（本库不附带任何截图/视频文件） |
| `mediaWidth` / `mediaHeight` | `number` | 是 | 源画面 CSS 逻辑宽高（例如 `1920` × `2600` 或 `1920` × `1080`） |
| `safeRangeSec` | `[number, number]` | `video` 时必填 | 经 1fps 凭证扫屏确认的安全起止秒数 `[startSec, endSec]`；组件在物理帧级钳位 `startFrom/endAt`，绝不采样区间外帧 |
| `keys` | `CaptureCamKey[]` | 是 | 镜头关键帧序列 `{frame, cx, cy, zoom, rotX?, rotY?, rotZ?, persp?}`（`zoom` 推荐 `1.6–2.4`） |
| `scrollBrake` | `ScrollBrake` | 否 | 可选纵向滚屏制动配置（调用 `SceneCoordinate.scrollBrakeAt`，校验滚动时长 `≤ 2.0s`） |
| `cursor` | `CaptureCursorSpec` | 否 | 页面坐标光标点与屏幕期望尺寸 `desiredScreenSizePx`（默认 `44px`，自动除以当前 `zoom` 保持屏幕等大） |
| `redactionBoxes` | `RedactionBox[]` | 否 | 页面坐标系下的不透明实心遮罩矩形列表（禁模糊，防敏感状态栏泄露） |
| `focusHighlight` | `FocusHighlightSpec` | 否 | 页面坐标系下的焦点框与皮肤说明签 |
| `orientation` / `skinId` | `'landscape' \| 'vertical'` / `SkinId` | 否 | 默认 `landscape` + `clean-product-glass` |

## 二、运行依赖

- `ProductCaptureCam.tsx` 依赖：`react`（`>=18`）、`remotion`（`^4.0.0`）；
- `capture-math.ts` 零 React/Remotion 依赖，可在纯 Node.js / HyperFrames 中直接复用坐标、逆缩放、滚动制动与 `safeRangeSec` 校验函数。

## 三、最小使用示例

```tsx
import { ProductCaptureCam } from './adapted/shotcraft-x-muzhi-capture/src/ProductCaptureCam';

export const CleanDemoZoom = () => (
  <ProductCaptureCam
    mediaType="video"
    src="captures/demo-clean.mp4"
    mediaWidth={1920}
    mediaHeight={1080}
    mediaDurationSec={18}
    safeRangeSec={[4.2, 11.8]}
    skinId="obsidian-terminal"
    keys={[
      { frame: 0, cx: 960, cy: 540, zoom: 1.0 },
      { frame: 18, cx: 1120, cy: 410, zoom: 2.0, rotX: 4, rotY: -8 },
      { frame: 90, cx: 1120, cy: 410, zoom: 2.0, rotX: 4, rotY: -8 },
    ]}
    cursor={{ x: 1140, y: 420, desiredScreenSizePx: 44, clickAtFrame: 32 }}
    redactionBoxes={[{ x: 1580, y: 12, width: 320, height: 48, label: '已脱敏' }]}
    focusHighlight={{ x: 920, y: 320, width: 420, height: 180, callout: '权限独立开关' }}
  />
);
```

## 四、许可与署名

- **许可证**：组合衍生品按 **`Apache-2.0`** 分发（保留 [LICENSE-APACHE-2.0](./LICENSE-APACHE-2.0)），并保留 `SceneCoordinate.ts` 原始 **`MIT`** 许可（[LICENSE-MIT](./LICENSE-MIT)）与双署名 [NOTICE](./NOTICE)。**严禁移除 Apache-2.0 或改标纯 MIT。**

## 五、改动摘要与验证程度

- **改动说明**：见 [SOURCE.md](./SOURCE.md)。
- **验证程度**：见 `adapted/VERIFICATION.md`（布局 CSS `zoom` 坐标、光标逆缩放恒定性、滚动制动、`safeRangeSec` 物理钳位与越界拦截、推近/滚动时长红线均已通过 `node --test` 单测，全 `.tsx` 通过宿主 `tsc --noEmit` 类型检查；未在库内执行 Remotion 视频渲染）。
