# P0-2 · 四大语义动作原语皮肤封装件（`adapted/muzhi-semantic-actions`）

直接包裹上游未改动的全部 4 个 React 语义原语（`RowCanvasTransfer`、`FocusHandoff`、`PolarContourMorph`、`CountParticleFill`），补齐 `director-cut-studio` 4 套皮肤卡片壳、横竖屏 `20:9` 安全区自动排布、单行中文字幕门禁（竖屏 `≤14` / 横屏 `≤20` 字）与参数化输入契约。

## 一、包含组件与输入契约

| 组件 | 对应上游原语 | 核心必填 Props | 可选 Props |
| --- | --- | --- | --- |
| `ListToCanvasFlow` | `RowCanvasTransfer.tsx` | `frame`, `listTitle`, `items`（1–5 条 `{id, label, detailBody, badge?}`） | `orientation`（`landscape` / `vertical`）, `skinId`, `activeIndex`, `departStartFrame`, `flightDurationFrames`, `safeBottomPx` |
| `FocusHandoffStage` | `FocusHandoff.tsx` | `frame`, `from`（`{id, title, summary?, visual?}`）, `to`（同左） | `orientation`, `skinId`, `fromHoldFrames`（默认 30）, `handoffFrames`（默认 24）, `minReadingHoldFrames`（默认 28）, `safeBottomPx` |
| `PolarContourMorphStage` | `PolarContourMorph.tsx` | `frame`, `title`, `fromLabel`, `toLabel`, 且提供 `(fromScores & toScores)` 或 `(fromRadii & toRadii)` | `eyebrow`, `axisLabels`, `sampleCount`（默认 64）, `caption`, `orientation`, `skinId`, `morphStartFrame`, `morphDurationFrames`, `readingHoldFrames`, `safeBottomPx`, `subtitle` |
| `CountParticleFillStage` | `CountParticleFill.tsx` | `frame`, `title`, `columns`（1–5 列可被 `particleValue` 整除）, `particleValue`, `unit`, `basis`, `dataStatus`（`'measured' \| 'illustrative'`） | `eyebrow`, `layout`（`'classic' \| 'unit-columns'`）, `sourcePath`, `sourceSha256`, `orientation`, `skinId`, `fallStartFrame`, `fallDurationFrames`, `readingHoldFrames`, `safeBottomPx`, `subtitle` |

## 二、运行依赖

- 4 个 `.tsx` 组件均仅依赖 `react`（`>=18`），**不强制依赖 Remotion**（可直接接入 Remotion `useCurrentFrame()` 或任意 React 逐帧驱动器）；
- `src/layout.ts` 为纯 TypeScript 几何/时序计算与校验模块，零运行时依赖。

## 三、最小使用示例

```tsx
import { useCurrentFrame } from 'remotion';
import { PolarContourMorphStage } from './adapted/muzhi-semantic-actions/src/PolarContourMorphStage';
import { CountParticleFillStage } from './adapted/muzhi-semantic-actions/src/CountParticleFillStage';

export const CapabilityMorphShot = () => {
  const frame = useCurrentFrame();
  return (
    <PolarContourMorphStage
      frame={frame}
      orientation="landscape"
      skinId="obsidian-terminal"
      title="人工剪辑 vs 组件化工作流能力轮廓"
      fromLabel="手工逐帧拼装"
      toLabel="组件库 + 门禁闭环"
      axisLabels={['节奏稳定', '字幕合规', '素材清权', '换肤速度', '复用率', '返工控制']}
      fromScores={[0.42, 0.38, 0.35, 0.25, 0.3, 0.36]}
      toScores={[0.88, 0.96, 0.94, 0.92, 0.89, 0.91]}
      subtitle="六个维度同步拉齐到可复检标准"
    />
  );
};

export const StudentLedgerParticles = () => {
  const frame = useCurrentFrame();
  return (
    <CountParticleFillStage
      frame={frame}
      orientation="landscape"
      skinId="alert-ledger"
      layout="unit-columns"
      title="三类常见交付形态的月度隐性耗时"
      basis="单位：每粒代表 2 小时团队返工耗时"
      particleValue={2}
      unit="小时"
      dataStatus="illustrative"
      columns={[
        { id: 'raw', label: '纯手工重剪', value: 22 },
        { id: 'semi', label: '零散模板拼接', value: 12 },
        { id: 'lib', label: '组件库闭环', value: 4 },
      ]}
      subtitle="每颗颗粒都严格对应真实单位"
    />
  );
};
```

## 四、许可与署名

- **许可证**：`MIT`（原样保留 [LICENSE](./LICENSE) 与 [NOTICE](./NOTICE)）；
- **版权署名**：`Copyright (c) 2026 牧之远见（JasperMZ-Zcy）`。

## 五、改动摘要与验证程度

- **改动说明**：见 [SOURCE.md](./SOURCE.md)。
- **验证程度**：见 `adapted/VERIFICATION.md`（纯逻辑布局/校验器单测、严格 `tsc --noEmit` 与隔离 Remotion 工程真实 PNG/MP4 渲染结果均在 `adapted/VERIFICATION.md` 逐项如实记录）。
