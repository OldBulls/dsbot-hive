# P0-3 · Ink Press 横屏产品宣传片参数化结构骨架（`adapted/video-shotcraft-ink-press`）

对 `vendor/video-shotcraft/template/`（Ink Press 36.2s 纸墨宣传片）完成第一轮**去品牌、去硬编码、输入契约化与中性线框占位改造**（严格保留 `Apache-2.0` 许可与 `Copyright 2026 Wei Yihao` 署名）。

> **诚实边界说明**：本目录仅包含可替换输入的参数化结构源码与中性线框占位，**不包含任何产品截图、示例品牌 Logo 或 MP3 音效**。正式出片前必须在独立视频工程中安装依赖，并按 `vendor/video-shotcraft/template/TEMPLATE.md` 采集并填入目标产品的真实 2x/4x 脱敏截图与 `live-layout.json`。

## 一、输入契约（`InkPressPromoConfig`）

详见 [`src/promo-config.ts`](./src/promo-config.ts) 与中性示例 [`src/example-neutral-config.json`](./src/example-neutral-config.json)：
- `mode`: `'placeholder'`（线框结构验证）或 `'production'`（正式出片，校验强制要求填齐 `mediaSlots` 全部真实截图与 `layoutJson`）
- `skinId`: 4 套 `director-cut-studio` 皮肤之一（默认 `warm-editorial`）
- `brand`: `{ name, kicker, tagline }`（须由使用者填入自有产品名）
- `shotDurations`: 可选覆写 10 段镜头帧数，由 `buildInkPressTimeline()` 自动平移后续所有 `from` 与 `FlashCut` 切点
- `titleCards`: 4 张呼吸位字卡（支持 `*强调词*` 标记，第 2 张支持数字子标）
- `captions`: 绑定到镜头相对偏移的横屏单行中文字幕表（强制 `≤ 20` 字、去尾标点、禁换行）
- `mediaSlots`: 6 项真实截图与坐标清单路径（`projectsFull`、`detailFull`、`papersFull`、`wbrFull`、`heroCard4x`、`layoutJson`）
- `audio`: `{ sfxEnabled, bgmEnabled, sfxCues, bgmSrc? }`（默认全部关闭，支持双版交付）
- 可选组件 prop `layout?: InkPressLayoutData`：传入 `live-layout.json` 中的 `{ pageW, viewportH, hero: { x, y, w, h } }` 后，production 开场会把 `heroCard4x` 按真实页面坐标做弹出聚光；不传则退化为静态整页。

## 二、运行依赖

- `ParameterizedInkPressPromo.tsx` 依赖：`react`（`>=18`）、`remotion`（`^4.0.0`）；
- `src/promo-config.ts` 零 React/Remotion 依赖，可在纯 Node.js 中完成配置校验、时间线自动重排与字幕字数门禁。

## 三、最小使用示例

```tsx
import { Composition } from 'remotion';
import neutralConfig from './adapted/video-shotcraft-ink-press/src/example-neutral-config.json';
import { buildInkPressTimeline, type InkPressPromoConfig } from './adapted/video-shotcraft-ink-press/src/promo-config';
import { ParameterizedInkPressPromo } from './adapted/video-shotcraft-ink-press/src/ParameterizedInkPressPromo';

const config = neutralConfig as InkPressPromoConfig;
const timeline = buildInkPressTimeline(config);

export const InkPressRoot = () => (
  <Composition
    id="InkPressParameterized"
    component={ParameterizedInkPressPromo}
    width={1920}
    height={1080}
    fps={30}
    durationInFrames={timeline.totalFrames}
    defaultProps={{ config }}
  />
);
```

## 四、许可与署名

- **许可证**：**`Apache-2.0`**（原样保留 [LICENSE](./LICENSE) 与 [NOTICE](./NOTICE)，**不得改标 MIT**）；
- **版权署名**：`Copyright 2026 Wei Yihao`；改动明细见 [SOURCE.md](./SOURCE.md)。

## 五、当前验证程度

- **已验证**：`promo-config.ts` 的时间线自动重排、`*强调词*` 解析、`production` 模式缺失截图硬拦截、横屏 `≤ 20` 字字幕校验与 `example-neutral-config.json` 合法性均已通过 `node --test` 单测；全部 `.tsx` 文件通过宿主 `tsc --noEmit` 静态类型检查。
- **placeholder 模式**：已真实渲染通过（中性线框占位与字卡；真实 3.05s 跨段 MP4 验证）。
- **production 模式（2026-12-16）**：已用真实工作台 2x 整页截图、4x 独立 hero 卡、`live-layout.json` 与 6 个 CC0 音效素材（其中 `whoosh/impact/click/pop/riser` 5 种实际入片，`tick` 未用）完整渲染出 **1920×1080、30fps、1085 帧、36.224s** 成片；开场使用真实 4x hero 弹出（坐标由 layout 驱动），中段为真实全页截图轻微推近，片尾为真实品牌收束卡，无占位线框。真实素材与成片按要求留在库外生产证据目录（`视频成片/2026-12-16-InkPress生产验证/`），不进入本纯文本库。
- **保真度边界**：上游 `SceneOpen / SceneFlyIn / SceneDetail / ScenePapers / SceneWbr / SceneOutroLive` 的复杂 2.5D 实时动画未全量移植到参数化骨架；production 成片为“真实素材 + 参数化结构 + 轻微镜头运动 + 字卡/闪切/字幕/CC0 音效”的完整验证，不声称逐帧复刻原版动画。
- **未验证**：Windows 真机与无 GPU 容器未实测；本模式仍需宿主 Remotion 工程渲染。
