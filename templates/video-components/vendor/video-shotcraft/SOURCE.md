# 来源与合规归档记录（`vendor/video-shotcraft`）

- **上游仓库**：`https://github.com/Vincentwei1021/video-shotcraft`
- **导入提交（Commit）**：`a05b9b1`（完整哈希：`a05b9b1bd88404db8608b97ee55fb20e5b506db2`）
- **导入日期**：`2026-12-16`
- **许可证**：`Apache-2.0`（保留上游根目录原始 `LICENSE` 与 `references/shots/ATTRIBUTION.md`）
- **版权署名**：`Copyright 2026 Wei Yihao`

## 1. 本次导入清单（纯文本代码与文档）

1. **许可与研究溯源声明**：
   - `LICENSE`（Apache License 2.0 原文）
   - `README-LICENSE-NOTES.md`（上游 README 许可与致谢段落摘录）
   - `references/shots/ATTRIBUTION.md`（上游镜头卡研究批次溯源说明，原样保留）
2. **10 大类别共 124 张镜头配方卡**（位于 `references/shots/<category>/*.md`，连同 `ATTRIBUTION.md` 共 `125` 份 Markdown）：
  - `camera/`：10 张
  - `data/`：5 张
  - `effects/`：15 张
  - `interaction/`：11 张
  - `opening/`：11 张
  - `outro/`：6 张
  - `rhythm/`：8 张
  - `transition/`：15 张
  - `typography/`：22 张
  - `ui-entrance/`：21 张
3. **可复用基础 Remotion/React 组件库（`assets/lib/**`，共 `12` 个纯文本源码文件）**：
   - 7 个核心 `.tsx` 组件：`PageCam.tsx`、`ClipCard.tsx`、`DigitRoll.tsx`、`FlashCut.tsx`、`Caption.tsx`、`FlatPanel.tsx`、`VerticalTicker.tsx`
   - `helpers/` 确定性伪随机、相机震动/运动与辅助纯函数
4. **镜头卡参考实现源码（`demos/**`，共 `231` 个 `.tsx/.ts/.json/.md` 纯文本文件）**：
   - 含各镜头调校后的帧级参数源码与 `demos/_fixtures/` 共享舞台辅助件；**注意源码仍保留 ShotCraft 示例品牌（`Brand.tsx` / `Fixtures.tsx`）与演示文案，示例品牌仅作参考，使用前必须替换，不得当可直接上线成品**（且不得删除原 Apache-2.0 许可与署名注释）
5. **编排、审美与声音参考文档（`references/*.md` 及 `references/sequences/*.md`，共 `11` 份 Markdown）**
6. **Ink Press 成片模板纯源码文本（`template/**`，2026-12-16 补齐导入，共 `31` 个纯文本文件）**：
   - `template/src/**` 全部 **22 个** `.tsx/.ts/.json` 核心源码文件（`Root.tsx`、`index.ts`、`workbench.ts`、`aifl/{Caption,DigitRoll,FlashCut,Main,PaperTitleCard}.tsx`、`aifl/live-layout.json`、`aifl/live/{PageCam,SceneDetail,SceneFlyIn,SceneOpen,SceneOutroLive,ScenePapers,SceneWbr}.tsx`、`themes/{ThemedFilm,manifest,visual-theme}.tsx`、`themes/{palette-assets.json,palette-assets.ts,palettes.json}`）
   - `template/` 根部及主题构建辅助文本 **9 个文件**（`TEMPLATE.md`、`THEMES.md`、`package.json`、`remotion.config.ts`、`tsconfig.json`、`.gitignore`、`scripts/build-palette-assets.cjs`、`themes/ui.cjs`、`themes/.gitignore`）

## 2. 明确排除清单（物理零导入）

- **全部非文本与媒体二进制**：已排除所有图片/纹理（如 `demos/_textures/*.png`、`assets/readme/**`、`assets/brand/*.svg`、二维码图，其中仅 `demos/` 下就排除了 `49` 个非白名单媒体/其他文件）、动态预览视频（`gallery/media/*.mp4`）、背景音乐（`assets/audio/bgm/*`）、历史模板音频与字体文件。
- **`template/` 内排除项（共 `40` 个文件）**：已物理排除整个 `template/public/` 下 **39 个文件**（`textures/live/*.png` 27 张示例产品截图、`audio/*.mp3` 11 个历史音频、`audio/ATTRIBUTION.md`）以及 `template/package-lock.json` 锁文件（1 个）；媒体不随库分发。
- **重工程与外发模块**：未导入 `gallery/`、`workbench/`、`jianying-export/`、`publish/`、`node_modules/` 与 `.git/`。

## 3. 工程运行与商业使用注意事项

1. **不可作为零依赖脚本直接裸跑**：`assets/lib/**`、`demos/**` 与 `template/**` 需拷入已配置 `Remotion (^4.0.484)` + `React 19` 的视频工程中运行（`template/` 落地需执行 `npm install`）；其中 `FlatPanel.tsx`、`helpers/camera.*` 及 3D 类 demo 额外依赖 `three`、`@react-three/fiber`、`@remotion/three`，另有 4 个高速运动 demo 依赖 `@remotion/motion-blur`。
2. **自备真实产品截图与示例品牌必须替换**：`demos/` 与 `template/` 中保留的 ShotCraft / AIFL 示例品牌与演示文案**仅作参考，使用前必须替换，不得当可直接上线成品**（替换演示品牌时**不得删除原 Apache-2.0 许可与版权署名注释**）。凡引用 `staticFile('textures/live/...')` 或 `staticFile('audio/...')` 的镜头均无随库媒体，使用前须按 `template/TEMPLATE.md` 采集目标产品的 2x/4x 真实脱敏截图与 `layout.json`、按需替换为 CC0/合规音效，并将 `demos/_fixtures/Brand.tsx`、`Fixtures.tsx` 或 `template/src/aifl/Main.tsx` 中的示例品牌文案替换为目标产品信息。
3. **Apache-2.0 与 Remotion 双重许可遵守**：分发衍生源码或组件时须保留本目录 `LICENSE`、`Copyright 2026 Wei Yihao` 署名及修改说明；使用 Remotion 渲染商业成片时，若团队规模超过 3 人，须自行确认并遵守 Remotion 官方商业授权条款。
