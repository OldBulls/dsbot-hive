# 25 · 视频导演编排与质量门禁（`director-cut-studio`，可选 A 类）

> 蜂群只用[首屏原句](../README.md#hive-start)和[官方版本清单执行卡](20-update-prompt.md)。未按官方版本清单核对前停止。下文阶段操作仅供核对后查阅。

> **可选声明**：`director-cut-studio`（导演级视频工坊）是 **A 类可选技能**，**不装完全不影响多 Bot 底座、知识库与工作台的日常使用**；当你开始做知识口播或产品宣传视频时启用它，用来统一导演编排与质量把关。
> **来源与许可**：独立公开仓 [OldBulls/director-cut-studio](https://github.com/OldBulls/director-cut-studio)（**MIT**，`Copyright (c) 2026 OldBulls`），纯文本技能加零依赖 Node 脚本，不含第三方代码、媒体、字体或商业渲染器。

## 一、它解决什么问题（五大核心能力）

面向口播与实机宣传片，它不替代底层渲染器，而是充当**导演编排与硬门禁中枢**，覆盖从开题到待审草稿的关键卡点：

1. **只读环境探测**：开工前先摸清 Node、Python、FFmpeg、浏览器与本机已装协作技能，默认走 `$0` 纯本机保底，不静默联网装大包。
2. **诚实项目状态机**：固定推进 `brief → breakdown → plan → keyframes → render → audio_qa → draft_ready`，严格分离 `technical_passed`（脚本技术校验通过）、`human_approved`（人工审看批准）与 `delivery_ready`（真实人工终审后才可交付手动发布；未获 `draft_ready --human-approved` 前恒为 `false`），止步于 `draft_ready`，**绝不代点公开发布**。
3. **参考片拆解合规校验**：校验参考视频拆解的词级锚点、节奏结构和原创改编方案（`adapt_plan`），避免直接搬运原片素材或复刻受限片段。
   首次进入参考片拆解先按分册 33 查询本地偏好，未设置时只问一次是否启用。完成主报告后，可选第二意见见[分册 33](33-doubao-cli-second-opinion.md)。豆包 CLI 默认关闭，须先确认材料可外发，不参与门禁。
   抖音原文还原与六板块拆解见[分册 35](35-douyin-video-deconstruct.md)。可用[离线展厅](../templates/video-components/showcase/index.html)选镜，选择单用法见分册 28。
4. **组件 Top-3 许可选型门禁**：强制核查口播段落 100% 覆盖，其中 `parametric-code` 段必须按观众可见动作登记至少 3 个候选与具体取舍理由，其余 5 类非参数化真源路由（`real_capture`、`official_evidence`、`sourced_chart`、`real_footage`、`optional_gen_media`）豁免候选数量要求但仍须写清 `visible_action` 并通过关键帧验真；其中 `optional_gen_media` 需匹配允许该路由的 `beat_id` 并通过 13 项 Flow 授权/素材/SHA/静音真校验（见[分册 39](39-google-flow-optional-broll.md)）；同时拦截无授权纯大字 PPT 退化、校验商用许可白名单（拦 `PolyForm-NC` / `CC-BY-NC` / `GPL` / 未清权项）及整期去重上限。
5. **真实关键帧与接缝验真**：规划段中帧与段间切点抽帧清单，用真实文案与实机素材出帧后校验图片魔数头与 SHA-256 指纹，防止用概念生图或旧图冒充。

---

## 二、内置脚本与统一退出码

所有脚本仅依赖 Node.js `>= 22.19` 内置模块（`<dcs>` 为本机已装的 `director-cut-studio` 目录）：

| 脚本 | 核心职责与常用子命令 |
|---|---|
| `scripts/env-probe.mjs` | 只读探测本机运行环境、FFmpeg、Python 语音兼容度、飞轮 L0/L1 就绪态与协作技能（`--json`） |
| `scripts/project-ctl.mjs` | 项目初始化（`init`，含 `--content-kind` / `--product-brief`）、显式风格锁（`lock-style`）、Express 直出授权（`authorize-direct`）、直调门禁的状态推进（`advance`）与交付前边界自检（`verify-boundary`） |
| `scripts/ref-breakdown.mjs` | 参考片拆解模板生成（`init`）、含 14 维 `craft_anatomy` 的合规校验（`validate`）、导出审阅版 Markdown（`export-md`） |
| `scripts/flywheel-digest.mjs` | 零内置 HTTP 调用的三源离线深看拆片（`obsidian-folder / exported-kb-json / direct-input`），配阶段 A/B 地址守卫与 `150MiB/30min/300MiB` 硬配额 |
| `scripts/component-recommender.mjs` | 由产品简报与词级时间轴生成分镜需求单（`build-brief`），基于官方 55 + 157 资产执行确定性 Top-3 只读推荐（`recommend`） |
| `scripts/component-gate.mjs` | 七步硬门禁（必填官方 `--catalog` 哈希白名单；默认 `--mode product-ab-roll` 验简报/磁盘证据/许可等值与 Apache 署名；纯知识口播传 `--mode legacy-knowledge`；全局关闭 `custom-authored`） |
| `scripts/keyframe-manifest.mjs` | 关键帧与接缝抽帧计划（`plan --include-seams`）、魔数头与 SHA-256 校验（`verify`）、可选 FFmpeg 审片网格图（`sheet`） |
| `scripts/video-qc.mjs` | 成片音画与单/双语字幕硬质检（`inspect` / `verify` / `validate-reason` / `check-rules`），支撑 `render`/`audio_qa`/`draft_ready` 强门禁、11 项人工审批指纹锁与双语 `0ms` 零漂移/安全区校验（`v0.6.0` 新增、`v0.7.0` 升级双语） |

**统一退出码**：`0` = 门禁通过；`1` = 门禁拦截（需按返回项整改）；`2` = 参数或 JSON 格式非法；`3` = 缺少可选外部工具（例如未装 `ffmpeg` 时无法生成网格图）。

---

## 三、何时用 Express 档 vs Flagship 档

| 档位 | 适用片型 | 门禁与人工拍板节奏 |
|---|---|---|
| **Express 快产档** | `60–90s` 日更竖屏口播、观点快评、痛点拆解 | 全部底线门禁照常执行；默认在 `keyframes` 人工审图 1 次 + `draft_ready` 终审。仅当文稿已锁且本人明确要求「直接出片」时，才可显式授权走直出技术推进（见下方说明），不伪造 `human_approved` |
| **Flagship 精品档** | `2–8min` 深度横屏实机演示、产品发布片、待沉淀模板母片 | 强制两道人工拍板（**一律拒绝直出授权**，含防 JSON 篡改校验）：① 文稿与 L1–L4 风格锁确认；② 边听母钟原声切片边审真实关键帧与接缝，高风险镜头先做动态试片 |

- **Express 显式直出授权（`express_direct_auth`，默认关闭）**：
  - 仅限 `tier=express` 项目；须先运行 `node <dcs>/scripts/project-ctl.mjs authorize-direct --dir <proj> --script-locked --direct-note "<用户明确要求直接出片的指令依据>" --json`（或在 `advance` 中显式附带 `--express-direct --script-locked --direct-note "<用户指令>"`）写入可审计授权记录；
  - 授权后仅允许在 `keyframes.technical_passed === true` 时跳过关键帧人工停顿，依序跑完 `render → audio_qa → draft_ready` 全部技术与 `verify-boundary` 隐私门禁（绝不跳过证据/渲染/音频/隐私检查，且各阶段 `human_approved` 保持真实 `false`）；
  - **终审底线**：直出抵达 `draft_ready` 时 **`delivery_ready` 仍为 `false`**；必须待本人完整审看成片与音画后显式执行 `advance --to draft_ready --human-approved`，`delivery_ready` 方置为 `true`（同时如实保留 `keyframes.human_approved === false`）。

> **母钟铁律**：未拿到真实录音/配音与词级时间轴前，最高只做到 `keyframes` 静态审看，严禁按估算语速硬渲整片；Phase 1 所有门禁与推荐仅消费经官方 Canonical JSON SHA-256 白名单验真的静态资产（不含候选代码生成或外部扩展目录）。

---

## 四、与周边视频/音频技能的分工

下列协作技能均为**按需可选**（未装不阻塞 `director-cut-studio` 自身门禁）：

- **`watch` / `yt-dlp-watch`**（配本机 `yt-dlp`）：提取参考片字幕、音频、元数据与观察帧 → 送 `ref-breakdown.mjs` 校验原创改编方案。
- **`kelip-edit`**（A 类 MIT）：负责口播词级挂靠帧、呼吸停顿与画面提前量，产出 `plan.json` / `plan.md`。
- **`video-shotcraft`**（A 类 Apache-2.0）：提供产品宣传片镜头配方卡与真实页面运镜参考。
- **外置可选人像抠像**（见 `references/40-portrait-matting.md`，`dsbot-hive 2.17.0` 新增）：绿幕直出或 `MODNet` / `BiRefNet-Lite` 本地商用合规透明抠像；产物归属 `real_footage`（非 AI 生成画面），与 `hyperframes` / `remotion` 无缝叠层。
- **外置可选英文识别与双语字幕**（见 `references/41-bilingual-subtitles.md`，`dsbot-hive 2.18.0` 新增）：MIT `faster-whisper` 词级转写 + 确定性 `bilingual-subtitles.mjs` 编译/导出/免转义烧录，直通 `director-cut-studio v0.7.0` `video-qc` 双语门禁。
- **外置可选剪映 / CapCut 草稿导出**（见 `references/45-jianying-draft-export.md`，`dsbot-hive 2.22.0` 新增）：纯标准库 `scripts/draft-export.mjs` 直接消费成片/口播/BGM、`bilingual-captions-v1` 双语 IR 与 `native-chapters.json`，正向导出可精修明文草稿包（原声时钟 0ms 零漂移、外源草稿防误删保护）。
- **`hyperframes`**（C 类自装，Apache-2.0） / **`remotion`**（B 类自装，商用规模须按原协议购授权）：负责把同一份导演板与风格 Tokens 逐帧渲染成 MP4（轻量 HTML/CSS 优先 `hyperframes`，复杂多轨/3D 选 `remotion`）。
- **`video-render-audio-qa` SOP**（见 `references/27-video-render-audio-qa.md`，内置按需可选门禁；采纳后须全量执行）：覆盖声线生产基线不改参、无偏盲转（`initial_prompt=None`）、100% 逐句四项监听与响度/真峰值实测并附《逐句监听结果表》（默认走 `ffmpeg ebur128` + 本人耳机逐句听审兜底，`earshot` 为可选外部工具、不随包/不锁表/无公开许可，未装绝不阻塞交付；缺表严禁上传草稿箱），以及 20:9 安全区 DOM 与单行字幕校验（本版不随包分发脚本，由 Bot 按分册 27 契约在项目临时目录生成脚本实跑并留档；干净配音或安静录音严禁默认走人声分轨，防止损伤齿音）。

### 配套商业合规视频组件库（`templates/video-components/`）

- 随 `dsbot-hive 2.23.0` 安装与增量升级同步下发至 `<技能目录>/templates/video-components/`（**329** 个核心文件，另有展厅页面、清单和 76 份预览共 407 文件、零私有明细，完整保留原 `MIT` / `Apache-2.0` `LICENSE`、`NOTICE`、`SOURCE.md` 与 `_inventory/summary.json`），内置 **`catalog.json`（`v0.8.0`，55 条均含 10 键 `recommendProfile`，含 `original/neo-editorial-flow/` 4 个原创 MIT 组件与 `original/primitives/` 9 个原语（8 个双栈、1 个仅 Remotion）及 `remotion-adapter.mjs`）+ `shot-cards-index.json`（157 张 Apache-2.0 镜头卡确定性索引）+ `shot-cards-overrides.json` + `sequence-recipes.json`**。
- **部署与联动**：详见 `references/28-video-flywheel-and-ab-roll-guide.md`。产品口播走默认 `product-ab-roll` 模式（传入官方 55 目录 + 157 索引 + `--product-brief`，兼容 51/46/42 旧目录）；纯知识口播显式传 `--mode legacy-knowledge` 与内置 12 目录或官方 55 目录（配套 `director-cut-studio v0.7.2`）。
- **体量与许可边界**：体量较大的 231 份 `video-shotcraft` 参考 `demos/` 与 7 份私有盘点明细未随公开包打包；`OrenCut` / `FredTalk` / `Hypit` / `UVR6` 因许可或预烘焙形态阻断严禁入库（详见组件库内 `README.md` 与 `INVENTORY.md`）。

---

## 五、安装方式与角色挂载（对齐 `references/16`）

- **新装（A 类自动安装）**：已登记在 `SKILL.lock`（MIT，锁定 commit 与 `tarballSha256`），随阶段 3 全量命令自动拉取并过隔离区静态扫描，落盘到 `~/.agents/skills/director-cut-studio/`（Windows：`%USERPROFILE%\.agents\skills\director-cut-studio\`）：
  ```bash
  node <技能目录>/scripts/install-skills.mjs --all
  # 或仅单装这一个技能：
  node <技能目录>/scripts/install-skills.mjs --only director-cut-studio
  ```
- 老用户补齐先按[官方版本清单执行卡](20-update-prompt.md)核验，再核对新增技能。
- **角色协同（按 `references/16-skill-attachment-matrix.md`）**：属本机全局发现技能（无需逐 Bot 调 `attach_capability`）。**主用 `🎬视频剪辑`**，按环节协同 **`🎨视觉设计`**（皮肤、版式与产品页面镜头）、**`📝爆款文案`**（锁稿与双轨文本）、**`💡增长策划`**（选题与对标拆解）与 **`📚知识管家`**（参考资料归档）。

---

## 六、明确边界（绝不越界）

1. **最高交付到本地成片与待审草稿（`draft_ready`）**：全程不提供、也不触发任何平台的自动公开发布，最终审片与点击发布一律归你本人。
2. **不内置渲染引擎与第三方素材**：本技能只管导演编排、四层轻量结构/皮肤规格与质量门禁，不打包 FFmpeg / Chrome / Remotion / 付费音效或第三方品牌素材。
3. **付费与安全硬闸**：任何会产生第三方 API 扣费的生成动作，未获你明确预算授权前一律阻断；实机录屏上屏前须通扫凭证、密钥与私有路径并物理裁切或实心遮罩。

导演内置 12 张机制卡，底座镜像 16 张。回航地图、常驻工序条、证物墙翻牌和人机耗时账本已计入 55 项正式目录，不重复计数。先运行 `node scripts/build-shot-index.mjs --verify --verify-catalog`。证物墙仅支持非高密文字段的 Remotion。选用任何透视项须保留独立口播原件 `script-timeline.json`，计划和关键帧均核对时间与密度。视觉灵感锚点与 55 组件和 157 镜头卡同步，见[分册 43](43-visual-inspiration.md)。

派活先说观众看完要明白什么，再写先后顺序、可舍素材和不能改的内容。审片停在关键词上，检查画面能否证明这句话，返工写清位置、只改哪一层、保留什么和复验点。

例：第 90 帧讲库存，画面却是订单页。只换成库存栏特写，原声不断。第 120 帧核对库存数可读，讲订单时再切页。

需要完整派活模板、术语或审片六看时，查[分册 46 · 剪辑手账](46-ai-edit-brief-handbook.md)。
