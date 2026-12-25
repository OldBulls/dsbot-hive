# 16 · 技能与能力挂载矩阵（对齐真实 `SKILL.lock`）

仅对已发现的客户端提供挂载建议，先核同名、实际持有人、个人选择与撤挂。缺条件追加能力时保持待核。

## 一、这张表解决什么

同一职责下列出的技能供你选择。按[分册 32](32-skill-collaboration-and-selection.md)确定一个主技能和最多一个复核技能，避免重复改写。

学员常问两件事：**「这个能力我该装什么」**和**「装完给哪个 Bot 主用」**。先分清三类（与 `SKILL.lock` 严格一致）：

- **A 类（真自动安装）**：`SKILL.lock` 已锁定公开 MIT / Apache-2.0 仓库与 commit，`node <技能目录>/scripts/install-skills.mjs --all` 一条命令自动拉取并过隔离区静态安全扫描；
- **B 类（不打包、按需授权/官方自装）**：许可禁止再分发、上游为合集仓或需自有账号/桌面安装。其中 `dbskill` 在你阅读许可并明确授权后，可由主 Bot 经 `node <技能目录>/scripts/install-skills.mjs --install-restricted <名或来源> --user-authorized` 从官方上游协助装到你本机（绝不随包分发）；其余付费排除/桌面产品按官方指引自装；
- **C 类（按需 / 无公开上游）**：作者自研或特定场景工具，**不装完全不影响底座与建队**。

> **不打包 ≠ 不推荐：这些可选 Skill 需经你明确授权并安装后，才能体验完整功能（与作者本机一致）；不装不影响底座搭建与日常使用。**

## 二、按能力找 Skill（A 类全部在 `SKILL.lock` 可一键安装）

| 你想要的能力 | 该装什么 | 类别 | 主用 Bot |
|---|---|---|---|
| 管知识库（双链、Bases、Canvas、命令行） | Obsidian 官方技能包（**6 套自动装**：`obsidian-markdown` / `obsidian-bases` / `json-canvas` / `obsidian-cli` / `defuddle` / `knap`；`obsidian-headless` 因付费订阅已排除） | **A** | 📚知识管家 |
| 长文档分册治理 | `better-notes` | **A** | 📚知识管家 |
| 中文成稿主改和保真复测 | `zh-draft-polish` | 随包自研 | 📝爆款文案 |
| 前级编辑参考，核对具体数字的来源 | `copy-editing`（原版 2.2.5） | **A** | 📝爆款文案 |
| 封面、正文插图、信息图、小红书套图 | `baoyu-cover-image` / `baoyu-article-illustrator` / `baoyu-infographic` / `baoyu-xhs-images`（生图先按分册 13 选路） | **A** | 🎨视觉设计 |
| 高质感界面 / 工作台 / H5 | `finesse-brief` + `finesse-ui` | **A + A** | 🎨视觉设计、💻全栈研发 |
| 产品宣传片、镜头卡与音效对齐 | `video-shotcraft` | **A** | 🎨视觉设计 |
| 口播剪辑决策 | kelip-edit（第三方 MIT） | **A** | 🎬视频剪辑 |
| 视频抽帧、字幕与转写 | watch（claude-video v0.3.2，第三方 MIT） | **A** | 🎬视频剪辑（协同 📚知识管家） |
| yt-dlp 字幕、音频与元数据提取 | yt-dlp-watch（自研 MIT，随包） | **随包** | 📚知识管家、🎬视频剪辑 |
| 视频导演编排与质量门禁（参考片拆解、导演板、组件许可选型与真实关键帧验真） | `director-cut-studio`（独立公开仓 MIT，见 `references/25`） | **A** | 🎬视频剪辑（协同 🎨视觉设计、📝爆款文案、💡增长策划、📚知识管家） |
| 视频出片音频与安全区硬门禁（可选 SOP；采纳后须全量执行：声线基线不改参、无偏盲转、100% 逐句监听表、20:9 安全区与单行字幕） | `video-render-audio-qa` SOP（本项目自研，内置于 `references/27`，无随包校验脚本由 Bot 按契约临时生成实跑；默认走 `ffmpeg ebur128` + 本人耳机听审兜底，不依赖可选 `earshot`；配套 `templates/video-components/` 合规组件库） | **内置** | 🎬视频剪辑（协同 📝爆款文案、🎨视觉设计、📡社媒运营） |
| 网页剪藏进知识库 | `obsidian-clipper`（浏览器扩展） | **B** | 📚知识管家（浏览器侧） |
| 操控浏览器、复用登录态做扫码取 ID / 采集 / [预填与验真](31-draft-prefill-and-verify.md) | `ego-browser`（ego-lite） | **B** | 📡社媒运营、🎯知乎增长 |
| SEO / 营销心理学结构 | `marketing-copy-psychology`（合集仓，`SKILL.lock` 标 `autoInstall: false`） | **B** | 📝爆款文案、💡增长策划 |
| 商业诊断、内容方法论与选题/合规工具箱 | `dbskill`（自定义条款 NOASSERTION，禁再分发；**可明确授权后由主 Bot 从官方源协助安装**） | **B** | 💡增长策划、📝爆款文案、📚知识管家 |
| 共鸣、标题、风险、排版、口播衔接 | `dbs-resonate`、`dbs-title-cover-intro`、`dbs-content-risk-check`、`dbs-wechat-html`、`dbs-script-flow`（仅在明确授权后按项安装，见[分册 30](30-content-visual-skill-pack.md)） | **B** | 💡增长策划、📝爆款文案、🎨视觉设计、🎬视频剪辑 |
| 代码逐帧渲染视频（React / HTML） | `remotion`（B，商用按原协议）/ `hyperframes`（C，自装） | **B / C** | 🎬视频剪辑 |
| 音效素材 / 音频听审 / 音效设计 | `sfxmint`（免费 CC0 API）/ `earshot`（可选外部工具，不随包、不锁表、无公开许可；未装时分册 27 走 `ffmpeg` + 人工听审兜底）/ `sound-effects` | **B** | 🎬视频剪辑 |
| 工程纪律 / 软件逆向 / 多会话容量治理 | `engineering-discipline` / `session-resource-governor` | **C** | 💻全栈研发 / 按需 |

## 三、B / C 类怎么装（全部不阻塞底座搭建）

| Skill / 工具 | 从哪拿 / 官方命令 | 主用 Bot 与授权说明 |
|---|---|---|
| `dbskill`（锁表重点列 18 项 / 上游 40 套，含总控） | https://github.com/dontbesilent2025/dbskill ｜上游全装命令（仅限明确同意整套时）：`npx -y skills add dontbesilent2025/dbskill -g --all` | **主用**：💡增长策划、📝爆款文案、📚知识管家、🎨视觉设计、🎬视频剪辑。**自定义条款（禁再分发/打包）**：**可明确授权后由主 Bot 协助从官方源安装**（`node <技能目录>/scripts/install-skills.mjs --install-restricted dbskill --user-authorized` 或指定 `dbs-content` 等单项；支持 `--use-official-cli`），仅限本机个人/自有业务使用 |
| `ego-browser`（ego-lite） | https://lite.ego.app/ 或 `winget install -e --id CitroLabs.EgoLite` | 首次运行完成引导后 `ego-browser --version` 有输出即通；阶段 7 自动扫码取 ID 依赖它（不走授权代装） |
| `obsidian-clipper` | 浏览器扩展商店搜 Obsidian Web Clipper | 阶段 3 导入 `90_System/Templates/web-clipper-default.json` 即可用 |
| `marketing-copy-psychology` | 上游 `coreyhaines31/marketingskills`（MIT 合集仓） | `SKILL.lock` 已标 `autoInstall: false`，按需单选所需子目录自行参考 |
| `remotion` | `remotion-dev/remotion` | 个人免费，商业规模按原协议购买授权（仅官方渠道自装） |
| `hyperframes` | 未锁定，不随 `--all` 自动拉取 | 缺省不影响建队；日常看片/抽字幕直接用经设备实测可用的 `yt-dlp` + `ffmpeg` |
| `sfxmint` / `earshot` / `sound-effects` | `sfxmint` 走官网 API；`earshot` / `sound-effects` 无公开许可与锁表上游，仅可自行了解 | 均不随包、不走授权代装；未装 `earshot` 时 `references/27` 默认走 `ffmpeg ebur128` + 本人耳机听审兜底，绝不阻塞交付 |

## 四、2.0 分清两件事：本机技能 vs DS Bot 共享能力（别混）

| 类型 | 放哪 / 怎么配 | 是否要逐个挂给 Bot | 例子 |
|---|---|---|---|
| **本机技能（Skills）** | 其他技能装进全局目录 `~/.agents/skills/<名字>/`（Windows：`%USERPROFILE%\.agents\skills\<名字>\`），目录内须有 `SKILL.md`。安装、续装、升级或补齐 `dsbot-hive` 时，只发[首屏原句](../README.md#hive-start)，由助手按[官方版本清单执行卡](20-update-prompt.md)核验 | **不需要逐个挂**——由目标助手核实能否发现和加载；上表「主用 Bot」指该技能由谁优先触发（按当前任务选择需要的技能） | `dsbot-hive`、`better-notes`、Obsidian 6 套 |
| **DS Bot 共享能力（Capabilities）** | 在 DS Bot 里经 `save_capability` 注册远程 MCP | **需要按需 `attach_capability`** 挂给指定 Bot | 远程 MCP（如 `xpan-mcp`，挂主助理与 `📚知识管家`） |

**装完验收两步**：① 核对对应技能的 `SKILL.md` 存在（第三方本机技能位于 `~/.agents/skills/<名字>/SKILL.md`；旧版 `dsbot-hive` 已通过插件安装时位于 `<技能目录>/SKILL.md`，以 `preflight --stage 1 --json` 的 `skill.dir` 为准）；② 让主用 Bot 说一句会触发的话，能自动发现并调起即生效。

### 权限人工点选清单（与阶段 5 / `14` / `18b` 口径一致）

DS Bot 不允许任何 Bot 修改权限，新建 Bot 也不会继承主 Bot 权限。新 Bot 建完后须由用户手动点选——真实路径：**设置 → Team（团队） → Bots → 具体 Bot → 权限**（或打开该 Bot 对话页 → 右上角「**详情**」抽屉 → 权限）→ 按职责选择最小必要权限：
- **5 人核心团队（主助理 + 知识库 1 人 + 研发 3 人，共 5 位按需授权）**：主助理 + `📚知识管家`、`📐系统架构`、`💻全栈研发`、`🚨对抗审计`；
- **11 人完整团队（核心 5 人 + 内容 6 人，共 11 位按需授权）**：在 5 人核心团队基础上再加 `💡增长策划`、`📝爆款文案`、`🎨视觉设计`、`🎬视频剪辑`、`📡社媒运营`、`🎯知乎增长`。

## 五、验收

- [ ] A 类：`node <技能目录>/scripts/install-skills.mjs --all` 跑完（通过隔离区静态安全扫描），第三方技能在 `~/.agents/skills/<名字>/SKILL.md` 与底座在 `<技能目录>/SKILL.md` 均存在（且 `obsidian-headless` 未被误装）
- [ ] B 类：阶段 3 已装好 `ego-browser`（ego-lite）与 `obsidian-clipper`（自媒体必备）
- [ ] 共享能力（远程 MCP）仅按需 `attach_capability` 挂给对应 Bot，未与本机技能混淆
- [ ] 新建 Bot 已由用户按真实路径按职责确认权限


defuddle / knap / finesse-brief / finesse-ui / director-cut-studio — 来源已锁，空机待装。以下仅 reverse-engineer-anything 不可用，禁止安装或挂载。

- watch — 上游锁表自动安装（MIT，v0.3.2 提交 03ceb42f）；已审白名单仅放行 scripts/gemini.py 与 scripts/whisper.py
- yt-dlp-watch — 随包自研（MIT），离线校验摘要后复制并建链
- visual-inspiration — 随包自研（MIT，11 件），按需经编排器原地验真加载，不覆盖个人同名目录（详见[分册 43](43-visual-inspiration.md)）
- kelip-edit — 上游锁表自动安装（MIT，提交 5e45fbb0，归档摘要已核）
- reverse-engineer-anything — 不可用，禁止安装或挂载。无再分发许可

watch 上游 bradautomates/claude-video 的 skills/watch，0.3.2，Bradley Bonanno 版权所有。外部工具与模型许可另核。
