# 来源与合规归档记录（`vendor/muzhi-knowledge-pilot`）

- **上游仓库**：`https://github.com/JasperMZ-Zcy/muzhi-video-studio.git`
- **导入提交（Commit）**：`03d0800`（完整哈希：`03d0800513237f4a5ca40302ca5cb1218adf4024`）
- **上游相对路径**：`plugins/muzhi-video-studio/assets/shotcraft/templates/knowledge-pilot/`
- **导入日期**：`2026-12-16`
- **许可证**：`MIT`（原样保留上游根目录 `LICENSE`，不作重许可；组件源码注释保留对 `video-shotcraft`（Apache-2.0）动效机制的参考署名）
- **版权署名**：`Copyright (c) 2026 牧之远见（JasperMZ-Zcy）`

## 1. 本次导入清单（共 11 个纯文本文件，零二进制媒体）

- `LICENSE`（上游 MIT 许可原文）
- `PUBLIC-REUSE-RECORD.json`（上游公开复用确权记录：`asset_id: editorial-knowledge-pilot-components-public-v1`，`public_export_eligible: true`）
- `SOURCE.md`（本文件）
- `render-sample.mjs`（调用宿主已有 `@remotion/cli` 的最小渲染入口脚本）
- `src/` 下 7 个 9:16 竖屏知识科普 Remotion 纯源码文件：
  1. `src/LayeredQuestionCard.tsx` — 三层温和视差问题拆解卡（灵感源自 `MultiplaneReal`，全原生 DOM 排版与无受限字体）
  2. `src/TimelineProgress.tsx` — 竖屏三阶段垂直推进时间轴（灵感源自 `TimelineTravel`，适配 9:16 阅读光标与停读）
  3. `src/ConditionComparison.tsx` — 双栏条件对照与 24 点离散分群示意（灵感源自 `UnitDotSwarmRegroupV2`，带“非数据”诚实标识）
  4. `src/ShotcraftPilot.tsx` — 三段串联组合示例（540 帧 / 18 秒 @ 30fps）
  5. `src/Root.tsx` — Remotion Composition 注册入口（`ShotcraftPilot-9x16`，720×1280）
  6. `src/index.tsx` — Remotion `registerRoot` 入口
  7. `src/theme.ts` — 暖纸墨琥珀配色令牌（`fontFamily: "sans-serif"`，零受限字体绑定）

## 2. 排除范围与工程适配边界

- **明确排除**：未导入任何渲染视频、关键帧截图、音频、字体、项目回执（`receipt.json`）或历史 SHA 记录。
- **使用前提（需适配后用于正式出片）**：
  1. 需要宿主工程已安装 `react` 与 `remotion`（`render-sample.mjs` 通过 `--runtime` 或 `REMOTION_RUNTIME` 复用宿主 `@remotion/cli`）；
  2. 默认分辨率为 `720×1280` 预览尺寸且内含通用中文示例文案，用于正式竖屏口播成片时需升级至 `1080×1920`（等比放大坐标/字号）、替换本期已核实的真实文案，并按需接入我方 4 套 `skins/*.tokens.json` 与 20:9 安全区规范。
