# 长期视频组件与镜头机制总库

[打开离线效果展厅](showcase/index.html) · [选择单用法](../../references/28-video-flywheel-and-ab-roll-guide.md)。329 个核心文件之外，展厅另含页面、摘要清单、69 张图片和 7 段视频（共 407 文件）。演示画面不作为成片素材。

新增原语在 `original/primitives/`（含 4 枚随机制卡配套原语与 5 枚 `v0.7.0` 双栈纯代码原语及 `remotion-adapter.mjs`），产品推荐目录升级为 **`v0.7.0`（51 项：38 MIT + 13 Apache-2.0）**。

> **学员版随包分发说明（`dsbot-hive` `templates/video-components/`）**：本目录已随技能包完整内置全部 `MIT` / `Apache-2.0` 商业合规纯文本核心资产（`original/` 16 机制卡 + `original/neo-editorial-flow/` 4 个自编 MIT 通用组件［已完成单测、严格 `tsc`、`9:16` + `16:9` 实渲并经 W453 独立对抗审计通过转正为 `ready-render-verified`］+ `original/primitives/` 5 个双栈纯代码原语及 `remotion-adapter.mjs`［零依赖、HyperFrames + Remotion 双栈，已完成 16:9/9:16 实渲、末态 `+36f` 像素恒等与 4x 放大验收］、`adapted/` 6 大件族 12 个真机渲染验真组件、`vendor/video-shotcraft/{assets,references,template}` 124 卡与核心源码、`vendor/muzhi-shotcraft/` 33 唯一增量卡、`vendor/muzhi-semantic-actions/`、`vendor/muzhi-knowledge-pilot/`、`catalog.json`（`v0.7.0`，51 条）、`shot-cards-index.json`（157 卡）、`shot-cards-overrides.json`、`sequence-recipes.json`、`_inventory/summary.json`、`INVENTORY.md`、`ADAPTATION-QUEUE.md` 及全部原始 `LICENSE`/`NOTICE`/`SOURCE.md`）。为控制发包体量并隔离示例品牌，**本随包版跳过** `vendor/video-shotcraft/demos/`（231 份参考源码，约 3.0 MB；需要时运行 `node <技能目录>/scripts/install-skills.mjs --only video-shotcraft` 按需获取上游仓库）及 `_inventory/` 其余 7 份逐仓库原始调研 JSON（约 612 KB，总览见 `INVENTORY.md` 与 `_inventory/summary.json`）；`OrenCut` / `FredTalk` / `Hypit` / `UVR6` 因许可或预烘焙形态阻断零文件入库。

本目录是面向知识口播与产品宣传片长期积累的**商业合规**视频组件与镜头配方总库。入库资产严格限定为自研 `MIT` 资产及许可证清晰允许带署名商用的上游纯源码/配方卡（`Apache-2.0` / `MIT`），彻底隔离未清权快照、预烘焙死视频、受限商业字体与 Copyleft 传染素材。

> 全量跨仓库逐项盘点见 **[`INVENTORY.md`](./INVENTORY.md)**（中文总览）与 **[`_inventory/summary.json`](./_inventory/summary.json)**（7 大来源全量机器可读 JSON）；可用性分级、已完成适配成果与 231 份 ShotCraft Demo 分诊见 **[`ADAPTATION-QUEUE.md`](./ADAPTATION-QUEUE.md)**；真实渲染验真记录见 **[`adapted/VERIFICATION.md`](./adapted/VERIFICATION.md)**。

## 1. 目录结构

```text
视频组件库/
├── README.md                              # 总库说明、联动用法与准入治理规范
├── INVENTORY.md                           # 七大来源全量清点中文总览（含 157 卡 / 51 OrenCut / 432 FredTalk / 90 Hypit / UVR6）
├── ADAPTATION-QUEUE.md                    # 四档可用性分级、已完成适配成果、231 demos 最终分诊与许可阻断说明
├── catalog.json                           # 统一组件索引（v0.7.0，51 条可门禁组件，含 5 条双栈 MIT 原语 + 4 条自编 MIT 组件 + 12 条 adapted 适配件，兼容 component-gate.mjs）
├── _inventory/                            # 机器可读全量盘点 JSON（按来源拆分 + summary.json，共 8 份）
├── adapted/                               # 全量 6 大件族（12 个成品适配组件），严守原许可与署名，全部已做库外真实渲染验真
│   ├── VERIFICATION.md                    # 纯逻辑单测、严格 tsc、库外 Remotion+Three.js 13 PNG + 7 MP4 真实渲染与审帧修复记录
│   ├── _shared/                           # 4 套 director-cut-studio 皮肤 Tokens、20:9 安全区与单行字幕校验（MIT）
│   ├── muzhi-knowledge-pilot/             # [P0-1] 1080×1920 竖屏三件套 + 4 套皮肤 + ≤14 字字幕（MIT + ShotCraft 署名）
│   ├── muzhi-semantic-actions/            # [P0-2] 全部 4 个语义原语皮肤封装：ListToCanvasFlow / FocusHandoffStage / PolarContourMorphStage / CountParticleFillStage（MIT）
│   ├── shotcraft-x-muzhi-capture/         # [P0-4] ProductCaptureCam 实机推近 + 逆缩放光标 + 滚动制动 + safeRangeSec（Apache-2.0 + MIT）
│   ├── video-shotcraft-hud/               # [P0-5] MetricDigitHero + SafeSubtitleBar（56px/22px 双模式，Apache-2.0）
│   ├── video-shotcraft-ink-press/         # [P0-3] Ink Press 参数化骨架 + 中性占位（Apache-2.0；production 真实素材完整成片已验真）
│   ├── video-shotcraft-3d/                # [P1] DeskCardStage3D（FlatPanel + 3D 相机 + 手持微漂移，Apache-2.0，可选 Three.js Peer 依赖）
│   └── tests/adapted.test.mjs             # 纯 Node.js 单元测试与合规门禁
├── original/                              # 16 张自研静音机制卡单向镜像 + 4 个自编 MIT 通用 Remotion 组件（original/neo-editorial-flow/）
│   ├── README.md
│   ├── director-cut-studio-mechanisms.mirror.json
│   └── neo-editorial-flow/                # 4 个自编 MIT 通用组件（CardWallBackdrop / NodeConvergeFlow / BigNumberHighlight / StepPillProgress）+ 纯中性双画幅示例与单测
└── vendor/                                # 经许可核验的外部开源纯源码与配方文档（保留原始 LICENSE 与署名，绝不修改上游源码）
    ├── video-shotcraft/                   # Apache-2.0（Commit a05b9b1）：124 镜头卡 + 12 lib 源码 + 231 参考 demo + 11 参考 + 31 Ink Press 模板文本
    │   ├── LICENSE
    │   ├── README-LICENSE-NOTES.md
    │   ├── SOURCE.md
    │   ├── assets/lib/                    # 7 个核心 TSX 组件 + 5 个 helpers/测试文件
    │   ├── demos/                         # 231 份纯文本参考源码（参考源码，不再作为待适配库组件计数；含示例品牌，使用前须替换）
    │   ├── references/                    # 10 类 124 张镜头卡 + ATTRIBUTION.md + 11 篇审美/节拍/声音规范
    │   └── template/                      # Ink Press 模板 31 份纯源码文本（22 src/** + 9 配置/文档；物理不含 public/ 媒体；示例品牌须替换）
    ├── muzhi-shotcraft/                   # Apache-2.0（原源 video-shotcraft@5f047c7，经由 muzhi@03d0800）：去重后 33 张唯一增量镜头卡
    │   ├── LICENSE
    │   ├── PUBLIC-REUSE-RECORD.json
    │   ├── SOURCE.md
    │   ├── incremental-index.json
    │   └── cards/                         # 8 个类别共 33 张 a05b9b1 缺失的唯一增量纯文本镜头配方卡
    ├── muzhi-knowledge-pilot/             # MIT（Commit 03d0800，保留 ShotCraft Apache-2.0 机制署名）：9:16 竖屏知识科普 Remotion 模板
    │   ├── LICENSE
    │   ├── PUBLIC-REUSE-RECORD.json
    │   ├── SOURCE.md
    │   ├── render-sample.mjs
    │   └── src/                           # 7 个纯源码文件（LayeredQuestionCard / TimelineProgress / ConditionComparison 等）
    └── muzhi-semantic-actions/            # MIT（Commit 03d0800）：7 个参数化几何与关系动效源码原语
        ├── LICENSE
        ├── PUBLIC-REUSE-RECORD.json
        ├── asset-record.json
        ├── SOURCE.md
        └── src/                           # 4 个 React 语义状态原语 .tsx + 3 个零依赖纯几何 .ts
```

## 2. 来源、许可证与可用状态摘要

| 分区 | 许可证与原始署名 | 核心内容与实测数量 | 可用状态分级 |
| --- | --- | --- | --- |
| `adapted/`（6 大件族 · 12 个适配组件） | 严格保留上游原许可（`MIT` / **`Apache-2.0`** / 双署名，绝不改标） | P0-1（3 件）+ P0-2（4 件全覆盖）+ P0-4（实机推近）+ P0-5（数字+字幕）+ P0-3（Ink Press 骨架）+ P1（3D 舞台）+ 共享底座 + 单测与 `VERIFICATION.md` | **已通过库外真实渲染与视觉审帧**（13 张 PNG + 7 段 MP4）；P0-3 `production` 真实素材完整成片亦已通过（库外生产工程：真实 2x/4x 截图 + `live-layout.json` + CC0 音效） |
| `original/` + 正式技能真源 | `MIT`（`Copyright (c) 2026 OldBulls`） | `original/` 含 **16 张 L2 静音机制卡单向镜像 + `original/neo-editorial-flow/` 4 个自编通用 Remotion 动效组件 + `original/primitives/` 9 个原创原语与 `remotion-adapter.mjs`**（含 5 个 `v0.7.0` 双栈 MIT 原语与双画幅单测）；5 套 L1 叙事结构、4 套 L3 皮肤与 2 个 `.mjs` 原语驻留于正式技能目录 `director-cut-studio/assets/` | **12 机制卡可直接用；4 个 `neo-editorial-flow` 组件与 5 个 `v0.7.0` 双栈原语均已完成单测、实渲与独立验收，正式为 `ready-render-verified`** |
| `vendor/video-shotcraft/` | `Apache-2.0`（`Copyright 2026 Wei Yihao`） | 124 张镜头卡、12 份 `assets/lib/`（7 组件 + 5 helpers）、231 份 `demos/` 参考源码、11 篇参考文档、31 份 `template/`（Ink Press 22 `src/**` + 9 配置文档） | 124 卡 + 5 个 2D 组件**可直接用**；`FlatPanel`/`camera`/`Caption` 均已在 `adapted/` 完成封装验真；`template/` 已有参数化骨架 `adapted/video-shotcraft-ink-press/`；**231 份 `demos/` 定性为参考源码，不再作为待适配库组件计数**（`demos/` 与 `template/` 示例品牌仅作参考，使用前必须替换，不得当可直接上线成品，且不得删除原 Apache-2.0 许可与署名注释） |
| `vendor/muzhi-shotcraft/` | `Apache-2.0`（`Copyright 2026 Wei Yihao`，经 `muzhi@03d0800`） | 与 `a05b9b1` 124 卡去重后的 **33 张唯一增量镜头配方卡** + `incremental-index.json`（合计本库拥有 **157 张** Apache-2.0 镜头卡） | **现在可直接查卡选型**（`ready-spec` 纯文本配方，落地需编码实现） |
| `vendor/muzhi-knowledge-pilot/` | `MIT`（`Copyright (c) 2026 牧之远见`，保留 Apache-2.0 机制署名） | 8 份 9:16 竖屏知识科普 Remotion 纯源码（原始 720×1280 源件） | 1080×1920 皮肤化成品版已完成并真实渲染验真（见 `adapted/muzhi-knowledge-pilot/`） |
| `vendor/muzhi-semantic-actions/` | `MIT`（`Copyright (c) 2026 牧之远见`） | 4 个 `.tsx` 关系状态原语 + 3 个 `.ts` 纯几何/坐标计算模块 | 3 个 `.ts` **纯逻辑/几何函数现在可直接复用**（`catalog` 标为 `ready-pure-logic`，零运行时依赖）；全部 4 个 `.tsx` 原语的皮肤化封装均已完成并真实渲染验真（见 `adapted/muzhi-semantic-actions/`） |
| 排除仓库（物理零文件入库） | 受限、未清权或混杂协议 | `OrenCut`（51 项）、`FredTalk`（432 项视觉库快照）、`Hypit`（90 包）、`UVR6`（14 工具 / 20 架构 / 158 模型） | **严禁搬运入库**，仅吸收方法论或按外部独立工具指引使用（详见 `INVENTORY.md` 与 `ADAPTATION-QUEUE.md`） |

## 3. 与 `director-cut-studio` 门禁及检索的联动方式

1. **直接作为 `--catalog` 传入选型门禁**：
   根目录 `catalog.json`（`v0.7.0`）的 `components[]`（共 **51 条**：12 条自研机制 + **4 个 `original/neo-editorial-flow/` 自编通用 Remotion 组件** + **5 个 `original/primitives/` 双栈 MIT 原语** + 7 个 ShotCraft lib 组件 + 1 个 Ink Press 原始模板 + 7 个牧之语义原语 + 3 个牧之竖屏原始组件 + **12 个 `adapted/` 工程适配件**）直接兼容 `director-cut-studio`：
   ```bash
   node <director-cut-studio-dir>/scripts/component-gate.mjs check \
     --manifest <project-dir>/storyboard-manifest.json \
     --stage plan \
     --catalog <组件库根目录>/catalog.json --json
   ```
2. **检索全量 157 张 Apache-2.0 镜头配方卡**：
   ```bash
   find vendor/video-shotcraft/references/shots vendor/muzhi-shotcraft/cards -mindepth 2 -maxdepth 2 -name '*.md' | sort
   ```
   选中某张镜头卡后，同时阅读卡片全文（含「已知坑」）及对应 `vendor/video-shotcraft/demos/`（**参考源码，不作为待适配库组件计数**）或 `vendor/video-shotcraft/template/` 参考源码；**注意 `demos/` 与 `template/` 仍保留 ShotCraft 演示文案与示例品牌，示例品牌仅作参考，使用前必须替换，不得当可直接上线成品**（替换时不得删除原 Apache-2.0 许可与署名注释），须在当期视频工程中替换为目标产品真实脱敏截图、合法实拍/录屏与当期 `skins/*.tokens.json` 配色。

## 4. 新增组件入库流程与版权合规铁律

- **新增准入四步（未经复核不得直接塞入）**：
  1. **查清来源与完整依赖链**：确认系团队洁净室自研，或上游逐文件明确属于 `MIT` / `Apache-2.0` / `BSD` 等允许商用再分发协议；
  2. **剥离一切非文本与私有信息**：物理剔除 `.mp4/.png/.jpg/.webp/.gif/.wav/.mp3/.ttf/.otf/.woff*`、`node_modules/`、符号链接、个人路径、业务密钥与第三方品牌商标；
  3. **保留完整法律文件**：外部导入必须在 `vendor/<name>/` 下保留未删改的原始 `LICENSE`、`NOTICE/ATTRIBUTION` 及记录精确 commit 与包含/排除清单的 `SOURCE.md`（Apache-2.0 文件若做修改须在文件头显式声明改动说明）；
  4. **主助理复核登记**：同步更新 `catalog.json`、`INVENTORY.md` 与 `_inventory/`，跑通 `component-gate.mjs`、单测、严格 `tsc` 与文本合规自检后方可入库。
- **渲染引擎商业边界提醒**：本库中的 React/TSX 组件在渲染成片时若调用 **Remotion**，个人与 `≤ 3` 人团队可按免费条款使用，**超过 3 人的营利组织须按 Remotion 官方规定获取商业授权**；若需要零 React 商业授权渲染，优先选用 `HyperFrames`（Apache-2.0）+ `original/` + 纯 TS 几何函数路线。
