# P0-5 · 开场数字暴击与合规单行主字幕适配件（`adapted/video-shotcraft-hud`）

基于 `video-shotcraft` 的 `DigitRoll.tsx` 与 `Caption.tsx` 衍生改造（严格保留 `Apache-2.0` 许可与 `Copyright 2026 Wei Yihao` 署名），补齐 `director-cut-studio` 4 套皮肤、中文单位与差额胶囊，以及 **竖屏 `≤ 14` 字 / 横屏 `≤ 20` 字** 56px 主字幕硬约束。

## 一、包含组件与输入契约

| 组件 | 上游原源 | 核心必填 Props | 可选 Props |
| --- | --- | --- | --- |
| `MetricDigitHero` | `DigitRoll.tsx` | `headline`, `value`（如 `"21,000"`） | `unit`（如 `"元"`）, `deltaBadge`, `deltaTone`（`danger\|safe\|accent`）, `footnote`, `skinId`, `orientation`, `delayFrames`, `rollDurationFrames`, `frame` |
| `SafeSubtitleBar` | `Caption.tsx` | `text`, `durationFrames` | `mode`（`'subtitle'` 56px 默认 / `'badge'` 22px）, `orientation`（`'vertical'` ≤14 字 / `'landscape'` ≤20 字）, `skinId`, `safeBottomPx`, `strict`, `frame` |

## 二、运行依赖

- `MetricDigitHero.tsx` 与 `SafeSubtitleBar.tsx` 依赖：`react`（`>=18`）、`remotion`（`^4.0.0`）；
- `src/hud-math.ts` 零 React/Remotion 依赖，可在纯 Node.js / HyperFrames 中直接调用校验与帧计算。

## 三、最小使用示例

```tsx
import { AbsoluteFill, Sequence } from 'remotion';
import { MetricDigitHero } from './adapted/video-shotcraft-hud/src/MetricDigitHero';
import { SafeSubtitleBar } from './adapted/video-shotcraft-hud/src/SafeSubtitleBar';

export const OpeningHookShot = () => (
  <AbsoluteFill>
    <MetricDigitHero
      orientation="vertical"
      skinId="alert-ledger"
      headline="500人实战课隐性流量账"
      value="21,000"
      unit="元"
      deltaBadge="抽走 14% 流水"
      deltaTone="danger"
      footnote="按人均 60GB 高清回看流量实测"
    />
    <Sequence from={0} durationInFrames={90}>
      <SafeSubtitleBar
        orientation="vertical"
        skinId="alert-ledger"
        mode="subtitle"
        text="先算清这笔隐性流量账。"
        durationFrames={90}
      />
    </Sequence>
  </AbsoluteFill>
);
```

## 四、许可与署名

- **许可证**：**`Apache-2.0`**（原样保留上游 [LICENSE](./LICENSE) 与 [NOTICE](./NOTICE)，**不得改标 MIT**）；
- **版权署名**：`Copyright 2026 Wei Yihao`；衍生改动记录见 [SOURCE.md](./SOURCE.md)。

## 五、验证程度

- 详见 `adapted/VERIFICATION.md`（滚轮位移、落定后 `≥ 1.0s` 阅读窗、竖屏 `≤14` 字 / 横屏 `≤20` 字、去尾标点、禁换行与 `20:9` 底栏安全区均通过 `node --test` 单测，全 `.tsx` 通过宿主 `tsc --noEmit` 类型检查；未执行 Remotion MP4 渲染）。
