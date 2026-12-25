# 28 · 视频组件只读推荐、产品七拍 A/B-Roll 与参考片深看飞轮（可选）

> **适用范围**：本分册配套 `dsbot-hive 2.4.0` 与 `director-cut-studio` Phase 1 能力（**可选**，不启用不影响多 Bot 底座、知识库与工作台日常使用）。全程零第三方 npm 依赖、零候选代码执行、零自动公开发布。

---

## 一、官方合规视频资产全貌（`templates/video-components/`）

随 `dsbot-hive 2.19.0` 同步下发至 `<技能目录>/templates/video-components/`（共 **329** 个核心文件，另有展厅页面、清单和 76 份预览共 407 文件、零私有明细，保留 `_inventory/summary.json`）：

1. **`catalog.json`（`v0.7.0`，51 条组件：38 MIT + 13 Apache-2.0，含 `original/neo-editorial-flow/` 4 个原创 MIT 组件与 `original/primitives/` 5 个双栈纯代码原语及 `remotion-adapter.mjs`）**：全部补齐统一 10 键 `recommendProfile`（仅 `clean-chapter-divider` 为 `transition`，其余 50 条为 `segment-scene`；3D 透视组件锁定 `engines: ["remotion"]` 与 `hostPipPolicy: "force_hidden_dense"`）。
2. **`shot-cards-index.json`（157 张 Apache-2.0 镜头卡，124 + 33）**：由 `scripts/build-shot-index.mjs` 按三层确定性流水线生成（10 类基线矩阵 → 时长三分支 `148/4/5` 与本卡配方章节 3D 判定 `35` 真 3D / `122` 平面 → `shot-cards-overrides.json` 14 条显式覆写），统一保留 `Copyright 2026 Wei Yihao` 署名；其中 4 张 `rhythm` 总纲卡标为 `sequence-grammar`。
3. **`sequence-recipes.json`**：面向产品口播与实机宣传的多镜节奏串镜配方参考，所有引用 ID 均取自已清权 51 + 157 库。

### 可选展厅与选择单

直接打开随包的 `templates/video-components/showcase/index.html`，或在底座根目录用 Node 22 及以上运行 `node scripts/video-showcase.mjs`。助手可用 `open_browser` 打开输出的本机地址。服务只读，仅监听 `127.0.0.1`，按 Ctrl+C 关闭。
默认随机端口。想跨次保留勾选可加 `--port 43126` 并用同一浏览器和地址。选择保存在该来源的本地存储，禁用存储时仅本页有效。预览无需联网，双画幅示例只供参考。
在组件或镜头卡页筛选、勾选，点“已选”核对。点“生成我的选择单”可写备注、复制或下载 JSON，再将内容或文件交给助手。也可不勾选，点“让 AI 自由创作”。
助手读取 `schemaVersion: 1`。`mode: "manual"` 时按 `catalog.json` 的 `id` 校验 `components`，按镜头卡索引的 `canonicalId` 校验 `shotIds`。至少选一项，遇未知编号先提示重新选择。`notes` 仅作创作偏好。
`mode: "auto"` 时忽略所有勾选，沿用现有推荐。交 `director-cut-studio` 核对适用性与许可，交 `kelip-edit` 对齐口播时码和切点。选择单不能跳过导演或出片门禁。

校验本机 157 卡索引完整性（零写盘只读验证）：

```bash
node <技能目录>/scripts/build-shot-index.mjs --verify
```

---

## 二、产品口播七拍 A/B-Roll 与确定性只读推荐

面向任意软件、效率工具或服务宣传片，统一按「**产品简报 → 分镜需求单 → 只读推荐 → 七步门禁**」闭环执行（`<dcs>` 为本机已装的 `director-cut-studio` 目录，`<vc>` 为 `<技能目录>/templates/video-components`）：

1. **填通用产品简报（8 个必填块，0 品牌绑定）**：复制 `<dcs>/templates/product-brief.generic.json` 填写产品定位、受众场景、带核验口径的痛点成本（无口径数字报 `UNVERIFIED_NUMERIC_CLAIM`）、1–3 项替代方案死穴、1–3 项带磁盘 SHA-256 或官方条款的实证 `proof`、核心差异与低门槛行动（`hold_min_sec >= 1.2`）。
2. **生成分镜需求单（`build-brief`）**：传入产品简报与词级时间轴 JSON——段数 `>= 7` 走七拍单调 DP（`pain_hook → status_quo_cost → alternatives_fail → capability_turn → live_proof → why_this_differentiator → cta`）；`4–6` 段映射核心四拍；`< 4` 段直接退 `2`。当 `item_count >= 4` 或每秒字数 `> 7.5` 时自动标 `high_text_density: true`。
3. **只读 Top-3 推荐（`recommend`）**：对 51 + 157 官方资产先验 Canonical JSON SHA-256 白名单，再经五道硬过滤（`H0` 拦无证据 B-roll、`H1` 7 项商用许可、`H2` 折叠替代项与同角色匹配、`H3` 引擎匹配且高密文本段硬拦 3D 并锁 `pip_state: "hidden"`、`H4` 时长与素材槽位）与五维打分，输出确定性 Top-3 草稿并原样保留官方 `license` 与 Apache-2.0 署名。
4. **双模式门禁与状态机联动**：
   - **产品口播（默认 `--mode product-ab-roll`）**：强制校验官方 51 目录 + 157 索引哈希、`--product-brief`、`1 Claim = 1 Proof` 磁盘真文件与哈希、词锚 `trigger_word`、三层文字零复读、连续 B-roll `<= 3` 段 / `<= 18s`、许可 1:1 等值与 Apache 署名防剥离；
   - **纯知识口播（`--mode legacy-knowledge`）**：可使用内置 16 机制目录或官方 51 目录，同时启用四重防伪装反查（含产品字段或 `product-brief.json` 的项目严禁走纯知识模式）；
   - `project-ctl.mjs advance --to plan|keyframes` 直接联动 `keyframe-manifest.mjs verify` 与 `component-gate.mjs`，任一失败零写盘。

```bash
node <dcs>/scripts/component-recommender.mjs build-brief \
  --product-brief <proj>/product-brief.json \
  --script-timeline <proj>/script-timeline.json \
  --out <proj>/storyboard-brief.json --json

node <dcs>/scripts/component-recommender.mjs recommend \
  --brief <proj>/storyboard-brief.json \
  --catalog <vc>/catalog.json \
  --shot-index <vc>/shot-cards-index.json \
  --emit-manifest-draft <proj>/storyboard-manifest.json --json

node <dcs>/scripts/component-gate.mjs check \
  --manifest <proj>/storyboard-manifest.json \
  --product-brief <proj>/product-brief.json \
  --catalog <vc>/catalog.json \
  --shot-index <vc>/shot-cards-index.json \
  --stage plan --json
```

---

## 三、参考片深看飞轮（L0 离线拆片 + 14 维审美笔记）

### 先取得自己有权使用的参考素材

把一条作品分享链接交给助手，仅处理有权下载和分析的内容。需要登录的平台先在 ego-lite 中自行登录。无需调整开关、重启或导出登录信息。助手在技能根目录运行，分享口令里只放一个链接。

```bash
node scripts/fetch-ego-media.mjs "作品分享链接" --out "参考素材" --json
node scripts/fetch-ego-media.mjs "视频详情页链接" --media audio --json
node scripts/fetch-ego-media.mjs "视频详情页链接" --media video --json
node scripts/fetch-ego-media.mjs --file "已获授权的原片.mp4" --json
node scripts/fetch-ego-media.mjs --file "已有字幕.srt" --json
```

| 平台 | 默认优先顺序 | 无结果时 |
|---|---|---|
| 哔哩哔哩、YouTube | 用 yt-dlp 取公开中英文字幕，再尝试音轨 | 尝试 ego-lite 作品页 |
| 抖音 | ego-lite 作品页的独立音频，其次从允许下载的视频提取音轨 | 导入官方导出文件，不调用抖音提取器 |
| 小红书、微博 | ego-lite 作品页取音频 | 无可用资源时尝试 yt-dlp 公开字幕、音频 |
| 快手、公众号、视频号 | ego-lite 单条作品页取音频 | 无视频、仅应用内播放时导入原件 |
| 其他平台 | 已适配的 Vimeo 公开视频走字幕、音频、页面 | 未识别的域名返回 unknown，不打开陌生网址，用 --file 导入 |

1. 短链自动升级到 HTTPS，按识别出的目标平台选路。支持常见的分享短链，最多检查四跳。无法识别时请在浏览器中打开单条作品，改发详情页链接。不要公开带参数的链接。
2. 默认自动选择。指定 --media audio 跳过字幕。指定 --media video 同时保存视频和音频，分轨素材用独立音频文件。页面模式要求当前作品卡片明确允许下载，且能确认媒体属于该播放器。仅有分段流、无法确认归属或存在多播放器时，请使用平台提供的导出功能。
3. 登录、验证或明确拒绝时停止，不换通道绕过。按 nextStep 操作，必要时由本人在 ego-lite 完成验证。没有浏览器时可从 https://lite.ego.app/ 安装，或使用已有文件。按分册 05 核对 yt-dlp，按阶段 3 安装 FFmpeg 并确认 ffmpeg 和 ffprobe 均可执行。只用字幕无需 FFmpeg，无需安装 watch。
4. 仅当 ok 为真且 audioPath 或 subtitlePath 至少一项指向已校验文件时继续。另有 platform、method、status、title、author、duration（秒）、videoPath。缺失或疑似敏感的显示字段留空。file 和 bytes 对应主要输出，失败时路径为空，退出码为 1。整份结果只在本机使用。
5. 支持单个音视频文件不超过 150 MiB、30 分钟，字幕为 5 MiB 以内带时间轴的 VTT 或 SRT。结果另存到 --out 下的新目录，省略时存系统临时目录。中间文件用完即删。按 lifecycle 清理结果，不删除原件。类 Unix 系统目录权限 0700、文件 0600，Windows 请使用个人目录。
6. 公开下载工具可沿用无账号密码的代理及本地证书设置。短链解析和浏览器使用各自的网络设置。需要认证代理时请由管理员配置，或用 --file 导入授权文件，不要在对话里发送凭据。
7. 有字幕就先检查正文和时间轴。需要转写时，先按分册 29 探测并确认环境可用。仅在 `ok=true` 且 `audioPath` 有值时，把该路径作为独立参数传给 `scripts/local-transcribe.mjs`。只有字幕时直接核对 `subtitlePath`，如需听审，另用 `--media audio` 取音频。环境未就绪时保留音频，不自动下载或切换模型。

```bash
node scripts/local-transcribe.mjs run "返回的音频文件路径" --json
```

### 拆解与留档

首次进入参考片拆解先按分册 33 查询本地偏好，未设置时只问一次是否启用。完成主报告后，可选第二意见见[分册 33](33-doubao-cli-second-opinion.md)。豆包 CLI 默认关闭，须先确认材料可外发，不参与门禁。
抖音原文还原与六板块拆解见[分册 35](35-douyin-video-deconstruct.md)。可用[离线展厅](../templates/video-components/showcase/index.html)选镜，选择单用法见分册 28。

本地样片缺字幕时，按分册 29 生成带时间戳的逐字稿辅助定位，再按以下流程抽帧、检查关键画面。逐字稿不能代替视觉审查。

收藏夹或参考视频拆解统一通过 `<dcs>/scripts/flywheel-digest.mjs` 执行（零内置 HTTP 客户端，支持 `obsidian-folder` 默认扫描 `30_Sources/`、`exported-kb-json` 离线过滤内部文档及 `direct-input` 本地样片/公开链接）：

- **安全与配额底线**：阶段 A 首跳 URL/DNS 预检 + 阶段 B 落地媒体直链复核（拦截私网/环回/CGNAT/`::ffff:` 映射地址）；单文件 `<= 150 MiB`、时长 `<= 30 分钟`、临时目录 `<= 300 MiB`、抽帧 `<= 48` 张（宽 `<= 1024px`）；无 Shell 子进程执行，临时帧在系统临时目录阅后即焚，锁死 `rights.media_reused = false`。
- **结构化沉淀**：产出通过 `ref-breakdown.mjs validate` 校验的 14 维 `craft_anatomy` 拆解 JSON，以及带原子硬链锁、`event_id` 与 `crc32` 的纯文字桥段账本（`pattern-inbox.jsonl`）。

```bash
node <dcs>/scripts/flywheel-digest.mjs \
  --source-adapter direct-input \
  --file <sample.mp4> \
  --out-dir <proj>/fw-out --json
```

---

## 四、双端升级体检与 Phase 1 边界说明

- **版本同步体检**：升级 `dsbot-hive` 或 `director-cut-studio` 后运行 `node <技能目录>/scripts/upgrade-audit.mjs --json`，其中的 `videoFlywheelSync` 检查项会只读核对 51 目录 / 157 索引的 Canonical JSON SHA-256 是否与本机已装 `director-cut-studio` 白名单一致，并给出精确更新命令。
- **明确边界**：本阶段仅提供基于官方已清权 51 + 157 静态资产的只读推荐、离线深看拆解与静态分镜门禁；不包含 AI 自动编写新组件代码、扩展外部目录或 `custom-authored` 直通，最高交付仍止步本地待审草稿（`draft_ready`），绝不代点公开发布。

随包的 `templates/video-components/original/` 提供 16 张机制卡镜像和 `primitives/` 下的 4 个新原语与共享布局。回航地图、工序证物台、证物墙翻牌、人机耗时账本的示例与输入见同目录说明和镜像。先运行 `node scripts/build-shot-index.mjs --verify --verify-catalog` 核对随包文件。仅支持 12 张卡的旧版导演技能可直接调用这些编译模块，正式选型门禁需使用已登记 16 卡指纹的导演技能，不得自行修改白名单。随包视觉灵感六库 `anchors.json` 与本分册 51 组件 / 157 镜头卡真源保持双向哈希锁定（详见[分册 43](43-visual-inspiration.md)）。
