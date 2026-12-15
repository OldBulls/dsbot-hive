# 16 · 技能与能力挂载矩阵（对齐真实 `SKILL.lock`）

## 一、这张表解决什么

学员常问两件事：**「这个能力我该装什么」**和**「装完给哪个 Bot 主用」**。先分清三类（与 `SKILL.lock` 严格一致）：

- **A 类（真自动安装）**：`SKILL.lock` 已锁定公开 MIT / Apache-2.0 仓库与 commit，`node <技能目录>/scripts/install-skills.mjs --all` 一条命令自动拉取并过隔离区静态安全扫描；
- **B 类（不打包、按需自装）**：许可禁止再分发、上游为合集仓或需自有账号/桌面安装，**你自己去官方渠道获取**；
- **C 类（按需 / 无公开上游）**：作者自研或特定场景工具，**不装完全不影响底座与建队**。

## 二、按能力找 Skill（A 类全部在 `SKILL.lock` 可一键安装）

| 你想要的能力 | 该装什么 | 类别 | 主用 Bot |
|---|---|---|---|
| 管知识库（双链、Bases、Canvas、命令行） | Obsidian 官方技能包（**6 套自动装**：`obsidian-markdown` / `obsidian-bases` / `json-canvas` / `obsidian-cli` / `defuddle` / `knap`；`obsidian-headless` 因付费订阅已排除） | **A** | 📚知识管家 |
| 长文档分册治理 | `better-notes` | **A** | 📚知识管家 |
| 高质感界面 / 工作台 / H5 | `finesse-brief` + `finesse-ui` | **A + A** | 🎨视觉设计、💻全栈研发 |
| 产品宣传片、镜头卡与音效对齐 | `video-shotcraft` | **A** | 🎨视觉设计 |
| 口播剪辑决策（切点、画面提前量、plan.json） | `kelip-edit`（第三方 MIT，须署名） | **A** | 🎬视频剪辑 |
| 网页剪藏进知识库 | `obsidian-clipper`（浏览器扩展） | **B** | 📚知识管家（浏览器侧） |
| 操控浏览器、复用登录态做扫码取 ID / 采集 / 预填 | `ego-browser`（ego-lite） | **B** | 📡社媒运营、🎯知乎增长 |
| SEO / 营销心理学结构 | `marketing-copy-psychology`（合集仓，`SKILL.lock` 标 `autoInstall: false`） | **B** | 📝爆款文案、💡增长策划 |
| 去 AI 味、人味改写 | `lieflat-less-ai-tone`（CC BY-NC，禁商用分发） | **B** | 📝爆款文案 |
| 代码逐帧渲染视频（React / HTML） | `remotion`（B，商用按原协议）/ `hyperframes`（C，自装） | **B / C** | 🎬视频剪辑 |
| 视频抽帧与字幕拆解 | 直接用本机 `yt-dlp` + `ffmpeg`（已随阶段 3 装好）；`watch` / `yt-dlp-watch` 无公开上游，列为 **C 类可选** | **C** | 📚知识管家、📝爆款文案 |
| 音效素材 / 音频听审 / 音效设计 | `sfxmint`（免费 CC0 API）/ `earshot` / `sound-effects` | **B** | 🎬视频剪辑 |
| 工程纪律 / 软件逆向 / 多会话容量治理 | `engineering-discipline` / `reverse-engineer-anything` / `session-resource-governor` | **C** | 💻全栈研发 / 按需 |

## 三、B / C 类怎么装（全部不阻塞底座搭建）

| Skill / 工具 | 从哪拿 | 注意 |
|---|---|---|
| `ego-browser`（ego-lite） | https://lite.ego.app/ 或 `winget install -e --id CitroLabs.EgoLite` | 首次运行完成引导后 `ego-browser --version` 有输出即通；阶段 7 自动扫码取 ID 依赖它 |
| `obsidian-clipper` | 浏览器扩展商店搜 Obsidian Web Clipper | 阶段 3 导入 `90_System/Templates/web-clipper-default.json` 即可用 |
| `marketing-copy-psychology` | 上游 `coreyhaines31/marketingskills`（MIT 合集仓） | `SKILL.lock` 已标 `autoInstall: false`，按需单选所需子目录 |
| `lieflat-less-ai-tone` | 作者发布页自行获取 | **CC BY-NC 4.0**：非商用、要署名，禁止打包进付费课程 |
| `remotion` | `remotion-dev/remotion` | 个人免费，商业规模按原协议购买授权 |
| `watch` / `yt-dlp-watch` / `hyperframes` | 无公开锁表上游，不随 `--all` 自动拉取 | 缺省不影响建队；日常看片/抽字幕直接用阶段 3 装好的 `yt-dlp` + `ffmpeg` |
| `sfxmint` / `earshot` / `sound-effects` / `dbskill` | 各自官方渠道 | 遵守各自原许可（`dbskill` 明确禁再分发） |

## 四、2.0 分清两件事：本机技能 vs DS Bot 共享能力（别混）

| 类型 | 放哪 / 怎么配 | 是否要逐个挂给 Bot | 例子 |
|---|---|---|---|
| **本机技能（Skills）** | 装进全局目录 `~/.agents/skills/<名字>/`（Windows：`%USERPROFILE%\.agents\skills\<名字>\`），目录内须有 `SKILL.md`（其中 `dsbot-hive` 亦可通过 DSH 插件索引安装，二选一勿重复） | **不需要逐个挂**——所有 Bot 全局自动发现；上表「主用 Bot」指该技能由谁优先触发（单角色聚焦 3–6 个） | `dsbot-hive`、`kelip-edit`、`better-notes`、Obsidian 6 套 |
| **DS Bot 共享能力（Capabilities）** | 在 DS Bot 里经 `save_capability` 注册远程 MCP | **需要按需 `attach_capability`** 挂给指定 Bot | 远程 MCP（如 `xpan-mcp`，挂主助理与 `📚知识管家`） |

**装完验收两步**：① 核对对应技能的 `SKILL.md` 存在（第三方本机技能位于 `~/.agents/skills/<名字>/SKILL.md`；`dsbot-hive` 走 DSH 插件时位于 `<技能目录>/SKILL.md`，以 `preflight --stage 1 --json` 的 `skill.dir` 为准）；② 让主用 Bot 说一句会触发的话，能自动发现并调起即生效。

### 权限人工点选清单（与阶段 5 / `14` / `18b` 口径一致）

DS Bot 不允许任何 Bot 修改权限，新建 Bot 也不会继承主 Bot 权限。新 Bot 建完后须由用户手动点选——真实路径：**设置 → Team（团队） → Bots → 具体 Bot → 权限**（或打开该 Bot 对话页 → 右上角「**详情**」抽屉 → 权限）→ 全部选「**完全权限**」：
`💻全栈研发`、`🚨对抗审计`、`📐系统架构`、`📚知识管家`、`💡增长策划`、`📝爆款文案`、`🎨视觉设计`、`🎬视频剪辑`、`📡社媒运营`、`🎯知乎增长`（含主助理共 11 位全「完全权限」，只读/只审边界靠指令约束）。

## 五、验收

- [ ] A 类：`node <技能目录>/scripts/install-skills.mjs --all` 跑完（通过隔离区静态安全扫描），第三方技能在 `~/.agents/skills/<名字>/SKILL.md` 与底座在 `<技能目录>/SKILL.md` 均存在（且 `obsidian-headless` 未被误装）
- [ ] B 类：阶段 3 已装好 `ego-browser`（ego-lite）与 `obsidian-clipper`（自媒体必备）
- [ ] 共享能力（远程 MCP）仅按需 `attach_capability` 挂给对应 Bot，未与本机技能混淆
- [ ] 新建 Bot 已由用户按真实路径全部手动设为「完全权限」
