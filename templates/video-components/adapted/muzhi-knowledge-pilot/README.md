# P0-1 · 1080×1920 竖屏知识科普三件套（`adapted/muzhi-knowledge-pilot`）

基于 `vendor/muzhi-knowledge-pilot` 改造的 **9:16 竖屏（1080×1920）** 高频口播三件套，直接绑定 `director-cut-studio` 全部 4 套去品牌皮肤 Tokens，内置 `20:9` 全面屏安全区与 `≤ 14` 字单行中文字幕硬校验。

## 一、包含组件与输入契约

| 组件 | 适用镜头 | 核心必填 Props | 可选 Props |
| --- | --- | --- | --- |
| `LayeredQuestionCard1080` | 开场痛点拆问题（3 层克制视差） | `eyebrow`, `title`, `lead`, `prompts`（1–3 条） | `skinId`（默认 `warm-editorial`）, `subtitle`（≤14 字）, `safeBottomPx`（≥380）, `strictSubtitle`, `frame` |
| `TimelineProgress1080` | 3 步流程/阶段垂直推进 | `eyebrow`, `title`, `steps`（1–3 步 `{index,title,detail}`） | `skinId`, `footerNote`, `subtitle`（≤14 字）, `safeBottomPx`, `strictSubtitle`, `frame` |
| `ConditionComparison1080` | 双栏条件对照 + 24 点离散分群 | `eyebrow`, `title`, `left`, `right`, `evidenceLine` | `skinId`, `dividerLabel`, `diagramCaption`, `subtitle`（≤14 字）, `safeBottomPx`, `strictSubtitle`, `frame` |
| `KnowledgePilotKit` | 三段串联（540 帧 @ 30fps） | `question`, `timeline`, `comparison` | `skinId`, `safeBottomPx`, `shotDurationFrames`（默认 180） |

## 二、运行依赖

- 宿主工程需安装：`react`（`>=18`）、`remotion`（`^4.0.0`）；
- 本目录内不含 `node_modules`、图片、音频或受限字体；`src/layout.ts` 与 `src/theme.ts` 为纯 TypeScript 逻辑，无 Remotion 运行时依赖。

## 三、最小使用示例

```tsx
import { Composition } from 'remotion';
import { LayeredQuestionCard1080 } from './adapted/muzhi-knowledge-pilot/src/LayeredQuestionCard1080';

export const VerticalQuestionShot = () => (
  <Composition
    id="QuestionShot-1080x1920"
    component={LayeredQuestionCard1080}
    width={1080}
    height={1920}
    fps={30}
    durationInFrames={180}
    defaultProps={{
      skinId: 'alert-ledger',
      eyebrow: '第一步 · 先拆口径',
      title: '同样做视频，成本差在哪？',
      lead: '把模糊感受拆成三条可核对的判断条件。',
      prompts: ['是不是同一画幅？', '有没有真机证据？', '许可允不允许商用？'],
      subtitle: '先把三个判断条件拆清楚',
      safeBottomPx: 400,
    }}
  />
);
```

## 四、许可与署名

- **许可证**：`MIT`（原样保留上游 [LICENSE](./LICENSE) 与 [NOTICE](./NOTICE)）；
- **版权署名**：`Copyright (c) 2026 牧之远见（JasperMZ-Zcy）`，并保留对 `video-shotcraft`（`Apache-2.0`，`Copyright 2026 Wei Yihao`）动效机制的参考署名；
- **Remotion 提醒**：超过 3 人营利组织使用 Remotion 渲染商用成片需另购官方授权。

## 五、改动摘要与当前验证程度

- **主要改动**：见 [SOURCE.md](./SOURCE.md)（720×1280 → 1080×1920、4 套皮肤绑定、20:9 安全区底栏 ≥380px、单行字幕 ≤14 字门禁、去硬编码示例标签）。
- **验证程度**：见 `adapted/VERIFICATION.md`（已通过纯逻辑 `node --test` 单测与宿主 `tsc --noEmit` 静态类型检查；未在库内安装依赖做 Remotion MP4 实际出片渲染）。
