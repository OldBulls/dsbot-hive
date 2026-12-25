# 适配组件验证记录（`adapted/VERIFICATION.md`）

- **验证日期**：`2026-12-16`
- **验证环境**：macOS arm64，Node.js `v26.13.0`（原生 TypeScript 执行）+ FFmpeg/FFprobe `9.1` + 库外隔离 QA 工程（`library-render-qa-20261216`，复用本机已装依赖树：`remotion@4.0.484`、`@remotion/cli@4.0.484`、`@remotion/bundler@4.0.484`、`@remotion/renderer@4.0.484`、`@remotion/three@4.0.484`、`@react-three/fiber@9.6.1`、`three@0.185.1`、`react@19.2.7`、`typescript@~5.9.0` + `chrome-headless-shell` ANGLE WebGL）。
- **组件库纯文本承诺**：组件库目录继续保持**零 `node_modules`**、**零二进制媒体/截图/音频/字体**、**零软链**、**零修改上游 `vendor/`**；全部真实渲染产物、接触表、命令日志与详细报告均保存在库外目录 `视频成片/2026-12-16-组件库真实渲染验证/`（全量 6 族 13 张静帧 + 7 段动态 MP4）与 `视频成片/2026-12-16-InkPress生产验证/`（P0-3 Ink Press `production` 模式真实素材 12 张静帧 + 36.224s 成片与 CC0 音效验真）。真实工作台界面与个人姓名截图仅存于上述库外 QA/生产证据目录，绝不入组件库。

---

## 一、全量适配件族可用性与真实渲染验证矩阵

| 适配件族 | 目录 | 许可（严守原协议） | 纯逻辑 `node --test` | 严格 `tsc --noEmit` | 真实 PNG 静帧审图 | 真实 3–3.5s MP4 动态验证（含帧差 MAD） | 当前真实可用状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **共享底座** | `adapted/_shared/` | `MIT`（OldBulls） | **通过**（4 套皮肤、20:9 安全区、≤14/≤20 字单行字幕） | **通过**（0 error） | 经全部 6 族渲染间接覆验 | 不适用（纯 TS） | **已验真，可直接引入** |
| **P0-1 竖屏知识科普三件套** | `adapted/muzhi-knowledge-pilot/` | `MIT`（牧之远见）+ ShotCraft `Apache-2.0` 署名 | **通过**（1080×1920 安全区、3 层视差、动态时间轴、24 点分群、≤14 字字幕） | **通过**（0 error） | **通过**（3/3 张：`01` / `02` / `03`，修复 `ConditionComparison1080` 证据条与字幕重叠及「对照」行对齐后复渲通过） | **通过**（`clip-01` 1080×1920, 3.56s, 105f, 749.4KB, MAD=9.62） | **已通过真实渲染与视觉审帧，可直接出片** |
| **P0-2 四大语义原语皮肤封装** | `adapted/muzhi-semantic-actions/` | `MIT`（牧之远见） | **通过**（`ListToCanvasFlow`、`FocusHandoffStage`、新增 `PolarContourMorphStage` 与 `CountParticleFillStage` 全部上游不变量与安全区） | **通过**（0 error） | **通过**（4/4 张：`04` / `05` / `06` / `07`，经作用域 SVG CSS 覆盖上游硬编码白色 `<rect>` 后复渲通过，深色皮肤零白框） | **通过**（`clip-02` 3.05s 复渲通过；`clip-03` 3.05s MAD=4.37） | **全部 4 个上游原语均已完成封装并真实渲染通过** |
| **P0-4 实机推近与凭证裁切** | `adapted/shotcraft-x-muzhi-capture/` | **`Apache-2.0`**（Wei Yihao）+ `MIT`（牧之远见） | **通过**（布局 CSS `zoom` 居中恒等式、逆缩放光标、`scrollBrake`、`safeRangeSec` 物理钳位与非法拦截） | **通过**（0 error） | **通过**（`08a` 真实 `2880×1800` 2x 工作台截图按真实 `mediaWidth=2880/mediaHeight=1800`、`zoom: 0.67→0.96→1.0` 原生 1:1 像素密度推近 + 聚光框 + 光标；`08b` 真实 1080p 录屏 `safeRangeSec:[1,5]` + 实心脱敏框 + 点击涟漪） | **通过**（`clip-04` 1920×1080, 3.05s, 90f, 2034.9KB, MAD=114.30） | **截图与视频双模式均经真实工作台素材渲染验真** |
| **P0-5 数字暴击与合规字幕** | `adapted/video-shotcraft-hud/` | **`Apache-2.0`**（Wei Yihao） | **通过**（等宽滚轮、≥1.0s 停读预算、56px 竖屏 ≤14 / 横屏 ≤20 主字幕、22px 角标） | **通过**（0 error） | **通过**（`09` 1080×1920 `21,000 元/年` + 红胶囊 + 安全区单行字幕） | **通过**（`clip-05` 1080×1920, 3.05s, 90f, 323.1KB, MAD=2.99） | **已通过真实渲染与视觉审帧，可直接出片** |
| **P0-3 Ink Press 生产骨架** | `adapted/video-shotcraft-ink-press/` | **`Apache-2.0`**（Wei Yihao） | **通过**（中性配置、10 段自动重排、*强调词*、`production` 缺失素材硬拦截、品牌泄漏拦截） | **通过**（0 error） | **占位模式通过**（`10a/10b`）；**production 模式真实渲染通过**（真实工作台 2x 整页 ×4 + 4x hero + `live-layout.json` + 6 个 CC0 音效素材［5 种入片，`tick` 未用］；开场用 layout 坐标弹出 4x hero，片尾为真实品牌卡） | **通过**（占位 3.05s 片段；production 完整 **36.224s @ 1920×1080/30fps、1085 帧** 已成片，含 5 种 CC0 音效入轨） | **production 与 placeholder 均已验证（证据见 `视频成片/2026-12-16-InkPress生产验证/`）；中段为真实全页截图+轻微推近，未全量移植原版 2.5D live 场景动画** |
| **P1 3D 桌面接触影舞台（新增）** | `adapted/video-shotcraft-3d/` | **`Apache-2.0`**（Wei Yihao） | **通过**（3D 相机关键帧、按秒采样的低频漂移、3 套横竖屏预设运镜、卡片比例与 4 套灯光） | **通过**（0 error，含 `three` / `@react-three/fiber` / `@remotion/three`） | **通过**（`11` 1920×1080 双张真实 2x 工作台截图 Three.js `FlatPanel` 贴图 + 接触影；已补齐卸载/换图 `delayRender` 句柄清理并复渲通过） | **通过**（`clip-07` 1920×1080, 3.00s, 90f, 3752.0KB, 复渲通过） | **已在 macOS arm64 ANGLE WebGL 真实 3D 渲染通过（可选 3D Peer 依赖）** |

---

## 二、真实渲染审帧捕获并修复的 3 个真缺陷

1. **`ConditionComparison1080.tsx`（重叠与错位）**：初渲发现底部证据条与开启的竖屏单行字幕重叠，且「对照」标签落到第二行；已显式绑定 `gridRow: 1` 并在含字幕时自动抬升 `evidenceBottom`，复渲零遮挡。
2. **`ListToCanvasFlow.tsx`（深色皮肤透白底与上游 8px 白色外框）**：初渲发现暗色皮肤下非激活卡片整体 `opacity: 0.45` 会透出上游 `RowCanvasTransfer` 白色包裹层，且上游 `<rect fill="#FFFFFF">` 仍留有 8px 白色外框；先改为仅弱化内部文字/徽章透明度，并在不修改 `vendor/` 前提下通过组件作用域 `<style>` 覆盖上游 SVG `g[data-object-id] > rect` 的 `fill` 表现属性（激活卡取 `skin.surface`、非激活卡取 `skin.surfaceElevated`），复渲 `04-p0-2-list-to-canvas-flow.png` 与 `clip-02` 后深色皮肤彻底消除 8px 白色外框。
3. **`DeskCardStage3D.tsx`（3D 贴图首帧白板与卸载/换图句柄清理）**：初渲发现 `continueRender(handle)` 在 Three.js 贴图材质尚未提交并绘制进 WebGL 前提前释放，导致两张 3D 卡片白板；已改为 `new Image()` 解码后绑定 `THREE.Texture`，经 `key` 重建材质并等待两次 `requestAnimationFrame` + `gl.render` 后再释放 `delayRender`，同时补齐卸载与切换 `textureSrc` 时的幂等 `releaseHandle` cleanup（避免在 `onload` 后、两帧 rAF 前卸载导致渲染句柄泄漏），复渲真实 2x 截图贴图与 3s MP4 锐利稳定。

---

## 三、已执行验证命令与实测结果

1. **纯逻辑与合规单测**：
   ```bash
   node --test "adapted/tests/adapted.test.mjs"
   ```
   - 覆盖 `_shared`、P0-1、P0-2（全部 4 语义原语）、P0-4、P0-5、P0-3、P1（3D 相机/灯光/无副作用漂移）以及全目录许可/零媒体/零软链/零私有路径/零受限字体合规门禁（结果见当次运行记录）。
2. **严格 TypeScript / React / Remotion / Three.js 静态类型检查**：
   - 在库外隔离 QA 工程执行 `tsc --noEmit`（`strict: true`），覆盖全部 `adapted/**/*.ts`、`adapted/**/*.tsx` 及 QA 合成入口 → **退出码 `0`，0 errors**。
3. **隔离 Remotion 真实渲染与 `ffprobe`/帧差动态核验**：
   - 在库外 QA 工程运行 `node scripts/render-all.mjs` → **13/13 张 PNG 静帧全部通过**、**7/7 段 H.264 MP4（3.05–3.56s）全部通过**且 `ffprobe` 与帧差 MAD（2.99–114.30）均证实真实动态，同时生成 4×4 `contact-sheet.png` 与 `REPORT.md`。
4. **选型门禁与脱敏联调**：
   - `director-cut-studio/scripts/component-gate.mjs check --stage plan --catalog catalog.json` → 2026-12-16 验收时加载 42 条组件通过；2026-12-17 `catalog.json` 扩容至 `v0.6.0` **46 条**（新增 `original/neo-editorial-flow/` 4 条）后，全部 12 条 `adapted/` 组件及 `adapted/tests/adapted.test.mjs` 仍全量通过；2026-12-26 `catalog.json` 扩容至 `v0.7.0` **51 条**（新增 `original/primitives/` 5 条双栈 MIT 原语 + `remotion-adapter.mjs`）后，全部 12 条 `adapted/` 组件、`adapted/tests/adapted.test.mjs`、`original/neo-editorial-flow/tests/components.test.mjs` 与 `original/primitives/tests/primitives-v2190.test.mjs` 回归全绿；
   - `dsbot-hive/scripts/sanitize-scan.mjs --root "视频组件库"` → `hitCount: 0`。

---

## 四、剩余边界与未覆盖项（如实披露，绝不虚报）

1. **P0-3 Ink Press production 模式的保真度边界**：真实素材完整成片验证已通过（真实 2x 全页截图、4x hero 卡、`live-layout.json`、6 个 CC0 音效素材［其中 `whoosh/impact/click/pop/riser` 5 种入片，`tick` 未用］），但原版 `SceneOpen/SceneFlyIn/SceneDetail/ScenePapers/SceneWbr/SceneOutroLive` 的复杂 2.5D live 动画未全量移植；当前生产模式是真实截图 + 轻微推近 + 4x hero 弹出 + 字卡/闪切/字幕/音效的简化成片，不是原版动画逐帧复刻。成片与真实素材（含真实工作台界面/个人姓名）仅保留在库外证据目录，绝不入本纯文本库。
2. **Windows 真机与无 GPU Linux 容器环境未实测**：本轮实测在 macOS arm64 + ANGLE WebGL 完成；3D 舞台在无硬件 GPU 的无头容器需切换 `--gl=swangle`（SwiftShader）或降级选用 2.5D `ProductCaptureCam`。
3. **Remotion 商业渲染授权边界**：本库 React/TSX 组件使用 Remotion 渲染时，个人及 `≤ 3` 人团队可免费使用，超过 3 人的营利组织须按 Remotion Company License 购置授权。

## 2026-12-18 · 三维桌面卡片运镜回归

在每秒 24、30、60 帧下核对横竖三套相机预设的 19 个共同时刻，并用静止机位检查十秒漂移范围、速度变化与方向反转。补测非法帧号、分数帧、入口与六份依赖。运行 `node --test adapted/tests/adapted.test.mjs` 复验。

每秒 30 帧、1920×1080、90 帧实渲验证通过。全画面灰度帧差变化量均方根从 0.958 降至 0.374，5.4 赫兹幅值降低 86.6%。保留原 Apache-2.0 许可与署名。样片和审计日志不随包分发。
