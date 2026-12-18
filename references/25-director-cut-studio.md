# 25 · 视频导演编排与质量门禁（`director-cut-studio`，可选 A 类）

> **可选声明**：`director-cut-studio`（导演级视频工坊）是 **A 类可选技能**，**不装完全不影响多 Bot 底座、知识库与工作台的日常使用**；当你开始做知识口播或产品宣传视频时启用它，用来统一导演编排与质量把关。
> **来源与许可**：独立公开仓 [OldBulls/director-cut-studio](https://github.com/OldBulls/director-cut-studio)（**MIT**，`Copyright (c) 2026 OldBulls`），纯文本技能加零依赖 Node 脚本，不含第三方代码、媒体、字体或商业渲染器。

## 一、它解决什么问题（五大核心能力）

面向口播与实机宣传片，它不替代底层渲染器，而是充当**导演编排与硬门禁中枢**，覆盖从开题到待审草稿的关键卡点：

1. **只读环境探测**：开工前先摸清 Node、Python、FFmpeg、浏览器与本机已装协作技能，默认走 `$0` 纯本机保底，不静默联网装大包。
2. **诚实项目状态机**：固定推进 `brief → breakdown → plan → keyframes → render → audio_qa → draft_ready`，严格分离 `technical_passed`（脚本技术校验通过）、`human_approved`（人工审看批准）与 `delivery_ready`（真实人工终审后才可交付手动发布；未获 `draft_ready --human-approved` 前恒为 `false`），止步于 `draft_ready`，**绝不代点公开发布**。
3. **参考片拆解合规校验**：校验参考视频拆解的词级锚点、节奏结构和原创改编方案（`adapt_plan`），避免直接搬运原片素材或复刻受限片段。
   首次进入参考片拆解先按分册 33 查询本地偏好，未设置时只问一次是否启用。完成主报告后，可选第二意见见[分册 33](33-doubao-cli-second-opinion.md)。豆包 CLI 默认关闭，须先确认材料可外发，不参与门禁。
   抖音原文还原与六板块拆解见[分册 35](35-douyin-video-deconstruct.md)。可用[离线展厅](../templates/video-components/showcase/index.html)选镜，选择单用法见分册 28。
4. **组件 Top-3 许可选型门禁**：强制核查口播段落 100% 覆盖，其中 `parametric-code` 段必须按观众可见动作登记至少 3 个候选与具体取舍理由，其余 5 类非参数化真源路由（`real_capture`、`official_evidence`、`sourced_chart`、`real_footage`、`optional_gen_media`）豁免候选数量要求但仍须写清 `visible_action` 并通过关键帧验真；同时拦截无授权纯大字 PPT 退化、校验商用许可白名单（拦 `PolyForm-NC` / `CC-BY-NC` / `GPL` / 未清权项）及整期去重上限。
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
| `scripts/component-recommender.mjs` | 由产品简报与词级时间轴生成分镜需求单（`build-brief`），基于官方 46 + 157 资产执行确定性 Top-3 只读推荐（`recommend`） |
| `scripts/component-gate.mjs` | 七步硬门禁（必填官方 `--catalog` 哈希白名单；默认 `--mode product-ab-roll` 验简报/磁盘证据/许可等值与 Apache 署名；纯知识口播传 `--mode legacy-knowledge`；全局关闭 `custom-authored`） |
| `scripts/keyframe-manifest.mjs` | 关键帧与接缝抽帧计划（`plan --include-seams`）、魔数头与 SHA-256 校验（`verify`）、可选 FFmpeg 审片网格图（`sheet`） |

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
- **`hyperframes`**（C 类自装，Apache-2.0） / **`remotion`**（B 类自装，商用规模须按原协议购授权）：负责把同一份导演板与风格 Tokens 逐帧渲染成 MP4（轻量 HTML/CSS 优先 `hyperframes`，复杂多轨/3D 选 `remotion`）。
- **`video-render-audio-qa` SOP**（见 `references/27-video-render-audio-qa.md`，内置按需可选门禁；采纳后须全量执行）：覆盖声线生产基线不改参、无偏盲转（`initial_prompt=None`）、100% 逐句四项监听与响度/真峰值实测并附《逐句监听结果表》（默认走 `ffmpeg ebur128` + 本人耳机逐句听审兜底，`earshot` 为可选外部工具、不随包/不锁表/无公开许可，未装绝不阻塞交付；缺表严禁上传草稿箱），以及 20:9 安全区 DOM 与单行字幕校验（本版不随包分发脚本，由 Bot 按分册 27 契约在项目临时目录生成脚本实跑并留档；干净配音或安静录音严禁默认走人声分轨，防止损伤齿音）。

### 配套商业合规视频组件库（`templates/video-components/`）

- 随 `dsbot-hive 2.9.0` 安装与增量升级同步下发至 `<技能目录>/templates/video-components/`（**322** 个核心文件，另有展厅页面、清单和 76 份预览、零私有明细，完整保留原 `MIT` / `Apache-2.0` `LICENSE`、`NOTICE`、`SOURCE.md` 与 `_inventory/summary.json`），内置 **`catalog.json`（`v0.6.0`，46 条均含 10 键 `recommendProfile`，含 `original/neo-editorial-flow/` 4 个原创 MIT 组件）+ `shot-cards-index.json`（157 张 Apache-2.0 镜头卡确定性索引）+ `shot-cards-overrides.json` + `sequence-recipes.json`**。
- **部署与联动**：详见 `references/28-video-flywheel-and-ab-roll-guide.md`。产品口播走默认 `product-ab-roll` 模式（传入官方 46 目录 + 157 索引 + `--product-brief`）；纯知识口播显式传 `--mode legacy-knowledge` 与内置 16 目录或官方 46 目录。
- **体量与许可边界**：体量较大的 231 份 `video-shotcraft` 参考 `demos/` 与 7 份私有盘点明细未随公开包打包；`OrenCut` / `FredTalk` / `Hypit` / `UVR6` 因许可或预烘焙形态阻断严禁入库（详见组件库内 `README.md` 与 `INVENTORY.md`）。

---

## 五、安装方式与角色挂载（对齐 `references/16`）

- **新装（A 类自动安装）**：已登记在 `SKILL.lock`（MIT，锁定 commit 与 `tarballSha256`），随阶段 3 全量命令自动拉取并过隔离区静态扫描，落盘到 `~/.agents/skills/director-cut-studio/`（Windows：`%USERPROFILE%\.agents\skills\director-cut-studio\`）：
  ```bash
  node <技能目录>/scripts/install-skills.mjs --all
  # 或仅单装这一个技能：
  node <技能目录>/scripts/install-skills.mjs --only director-cut-studio
  ```
- **2.0.x 老用户升级**：运行 `node <技能目录>/scripts/update.mjs check --json` 与 `upgrade-audit.mjs` 时会自动检出新增 A 类技能并提示一键补装。
- **角色协同（按 `references/16-skill-attachment-matrix.md`）**：属本机全局发现技能（无需逐 Bot 调 `attach_capability`）。**主用 `🎬视频剪辑`**，按环节协同 **`🎨视觉设计`**（皮肤、版式与产品页面镜头）、**`📝爆款文案`**（锁稿与双轨文本）、**`💡增长策划`**（选题与对标拆解）与 **`📚知识管家`**（参考资料归档）。

---

## 六、明确边界（绝不越界）

1. **最高交付到本地成片与待审草稿（`draft_ready`）**：全程不提供、也不触发任何平台的自动公开发布，最终审片与点击发布一律归你本人。
2. **不内置渲染引擎与第三方素材**：本技能只管导演编排、四层轻量结构/皮肤规格与质量门禁，不打包 FFmpeg / Chrome / Remotion / 付费音效或第三方品牌素材。
3. **付费与安全硬闸**：任何会产生第三方 API 扣费的生成动作，未获你明确预算授权前一律阻断；实机录屏上屏前须通扫凭证、密钥与私有路径并物理裁切或实心遮罩。

随包的 `templates/video-components/original/` 提供 16 张机制卡镜像和 `primitives/` 下的 4 个新原语与共享布局。回航地图、工序证物台、证物墙翻牌、人机耗时账本的示例与输入见同目录说明和镜像。先运行 `node scripts/build-shot-index.mjs --verify --verify-catalog` 核对随包文件。仅支持 12 张卡的旧版导演技能可直接调用这些编译模块，正式选型门禁需使用已登记 16 卡指纹的导演技能，不得自行修改白名单。

---

## 附录 A · 给视频剪辑 Agent 派活与审片（可选，跨技能）

> 适用：把选好的素材交给视频剪辑 Agent（或团队剪辑 Bot）时怎么写指令、怎么审片。只补 `kelip-edit` 与 `director-cut-studio` 之间的表达层，不新增脚本或门禁。
> 来源：2026-12-18 公开教程《驯服视频 Agent》作者 wquguru（<https://yoyo.wqu.guru/article/part1>，原帖 <https://x.com/wquguru/status/2133864947432271876>）。作者自测、未独立复现，原文为 Renoise 推广软文。

**结论（作者 6 组 × 3 指令自测）**：把规矩列满的清单式指令与一句大白话打平（3:3）；「先讲感觉 → 说清结构 → 只点 2–3 个关键技法 → 允许舍弃素材」的意图式指令 6 组里 5 组更好。例外：轴线方向、保持原速这类可逐条核验的硬约束，用清单更稳。→ **创作判断写意图，客观红线列清单**。

**派活四段式**：① 规格与基调（时长、画幅、3 个感觉词）；② 结构（开场/中段/高潮/收尾 + 时间顺序铁律）；③ 关键技法只挑 2–3 个；④ 写「素材可以取舍，同一动作只留最好的一条」，轴线/原速等硬约束另列短清单。

| 术语 | 对 Agent 这样说 | 审片看哪里 |
|---|---|---|
| 建立镜头 / 景别 | 第一镜用全景交代空间，再按 全景→中景→特写 递进 | 前 2 秒能否看出在哪；相邻两镜是否同景别硬撞 |
| 省略 / 硬切 | 走向窗边用省略，剪掉中间几步；只用硬切 | 省掉的动作能否脑补；有没偷加转场 |
| 动作匹配 / 遮挡转场 | 转身做到一半就切到下一套；手掌贴满镜头那一帧切走 | 动作有无重复或漏一截；遮挡是否遮严 |
| 按节拍剪 | 换装落鼓点；鼓点和动作打架先保动作连贯 | 与鼓点差几帧；别为卡点切碎动作 |
| 轴线 / 视线匹配 | 侧面跟拍行进方向要一致；她看右，下一个人看左 | 行进方向有没调头；眼神接不接得上 |
| 连戏 | 墨镜、包、头发干湿，切点前后要对上 | 道具衣服干湿发有无穿帮 |
| 插入特写 / 蒙太奇 | 按压喷头时插特写；颈侧发丝薄雾剪一组短镜头 | 特写是否在动作时出现 |
| 声画同步 / 拟音 | 拔盖、喷雾声对准画面那一刻，喷雾前压低配乐 | 音效有没抢拍；配乐是否铺满 |
| 变速曲线 / 插帧 | 触水瞬间降到 40–50%，水花散开恢复原速 | 慢放区有无拖影、果冻伪影 |
| A-roll / B-roll | 聊穿搭就盖换装画面，盖住同机位跳切，人声不断 | B-roll 是否对上那句话 |
| take / 粗剪精剪 / 余量 | 每句从三个 take 里挑最自然一条；删口误留换气 | 停顿是否被剪光听着像念稿 |

**审片六看**：① 时间顺序穿帮（湿发→干发、出水→入水）；② 切点（动作重复/漏截/遮挡没遮严）；③ 空间（方向翻边、同一只脚落地两次）；④ 声音（音效抢拍、配乐铺满、换气被剪光）；⑤ 口播（B-roll 是否对题、跳切是否盖住、前 3 秒钩子、结尾拖长）；⑥ 画质（慢放拖影、曝光肤色不齐）。

**边界**：原文素材包仅限个人学习，禁转载/商用；不搬运素材与原文，仅原创转述其方法。作者自测仅 6 组、每条一次抽卡，未验证，不写成硬性规则或评分。
