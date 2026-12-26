<div align="center">
  <img src="docs/images/banner.svg" alt="dsbot-hive · DS Bot 蜂群" width="100%">
</div>

<p align="center">
  <b>简体中文</b> · <a href="README.en.md">English</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a>
</p>

<p align="center">
  <a href="#hive-start"><img alt="Quick Start" src="https://img.shields.io/badge/%E5%BC%80%E5%A7%8B-%E5%AE%89%E8%A3%85%E4%B8%8E%E5%8D%87%E7%BA%A7-5663DC"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-14161A?style=flat-square"></a>
  <a href="https://github.com/Fei-Craft/DS-Bot"><img alt="DS Bot" src="https://img.shields.io/badge/DS%20Bot-%E2%89%A5%200.4.12-D45044?style=flat-square"></a>
  <img alt="Node" src="https://img.shields.io/badge/Node-%E2%89%A5%2022.19-4B5563?style=flat-square">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-6E7681?style=flat-square">
</p>

<p align="center">
  <b>给 DeepSeek Harness + DS Bot 装一支 AI 团队</b><br>
  <sub>多助手分工 · 知识库 · 工作台 · 备份与恢复验证</sub>
</p>

---
<a id="hive-start"></a>
## 🚀 一句话安装、续装与升级

把下面整段原样发给助手。初装、断点续装、升级、同版补漏和换会话，都用这一段。

<!-- hive-entry -->
> 请从官方 GitHub 仓库 https://github.com/OldBulls/dsbot-hive 读取最新稳定版和校验信息并自行核对，自动为我安装、续装、升级或补齐 DS Bot 蜂群。保留我的数据、修改和删停选择，需要确认或授权时再问我。

[SKILL.md](SKILL.md) · [20](references/20-update-prompt.md)

**版本与校验信息由官方仓库的发布流程自动生成；助手读取后自行核对，核对不通过就停下并保留原状。**

已在主助手就原地继续，无需重发。只有切换助手或新开会话时，才原样重发上面这段。进入主助手时点「返回 DS Bot」，选顶部带星标的主 Bot。

[给 AI Agent 的说明](#给-ai-agent-的说明读完你就能帮用户装好) · [在 DeepSeek Harness 里使用](#在-deepseek-harness-里使用从这里开始) · [18a](references/18a-prompt-stage1.md) · [18b](references/18b-prompt-stage2.md) · [20](references/20-update-prompt.md) · [升级、补漏与验收](#hive-verify)

---

**dsbot-hive** 是一个面向 DeepSeek Harness + [DS Bot](https://github.com/Fei-Craft/DS-Bot) 的**团队搭建向导**。

它不是又一个聊天机器人，而是把「一个人 + 一堆 AI 助手」组织成「一支有分工、有纪律、能互相审稿的团队」的完整方案。

| 你会得到 | 说明 |
|---|---|
| 🐝 **一支团队** | 主助理 + 架构 / 研发 / 审计 / 知识库 + 6 位内容角色，各管一摊 |
| 🧠 **一个知识库** | Obsidian 主库 + 可选私密库，网页剪藏、本机按需备份（可选加密与异地副本）、恢复演练 |
| 🖥 **一个工作台** | 桌面与手机共用，4 固定底座 + 热插拔业务模块，可装成 App |
| 🛠 **一套自动化** | 无黑框开机自启、阶段 7 定时任务、本机状态备份与健康巡检 |

本地笔记模式支持手动检索和写入。同标题的不同作品分开保存，重复投递不覆盖个人改动。自动采集、视频理解和引擎任务重试需要另行配置并验证；未启用时保持待办。

---

## 给 AI Agent 的说明（读完你就能帮用户装好）

> 按官方 GitHub 仓库的版本清单与校验信息自行核对。核对不通过即停止，保留原状。

先确定目前缺哪一步。下面的安装步骤供助手查阅，学员只需[首屏原句](#hive-start)。

按官方 GitHub 仓库的版本清单与校验信息自行核对。核对不通过即停止，保留原状。 `node scripts/update.mjs flow --json` · [20](references/20-update-prompt.md) · macOS arm64 · Node 26.13.0 · Python 3.11 · /usr/bin/cc

**初装时按需查阅**

1. **先问模型来源（别跳过）**：本 Skill 不含任何模型额度，每个 Bot 都得绑一个能用的模型。先确认用户手上有没有 **API Key**（DeepSeek / OpenAI / Claude / Gemini 等）或 **已订阅的 AI 会员 CLI**（Claude Code / Codex / Gemini CLI 这类）。两样都没有，先把「要去买或订阅」讲清楚，**别继续装**——装完 Bot 也回不了话。
2. **跑阶段 0 预检**：运行 `node <技能目录>/scripts/preflight.mjs --stage 0 --json`，核实 Node ≥ 22.19、**真实可用 Git（`git --version`）**、宿主与 `ds-bot`（≥ `0.4.12`）状态，并检查是否存在双副本冲突（`W-SKILL-DUAL`）。
3. 按官方 GitHub 仓库的版本清单与校验信息自行核对。核对不通过即停止，保留原状。
4. 阶段 2 安装工作台。阶段 3 核对依赖，按授权补齐技能与知识库并验证绑定。阶段 4 的 XPAN MCP 可跳过。阶段 5–6 建队并逐项验收。阶段 7 再核对群组、平台登录、手机远程和定时任务，启用前先征得同意。
5. **严禁中途建临时定时任务**：安装过程中只发简短进度消息，**严禁调用 `schedule_create` 建任何进度汇报定时任务**；严禁在 ego-lite 装好前向用户索要平台账号 ID。

**禁止事项**

- 不自动装任何**付费/需订阅**的工具；
- 安装过程绝不调用 `schedule_create` 建进度汇报类临时定时任务；
- 不替用户点「发布」按钮，只把草稿备好；
- 改用户已有文件前先读一遍，删改前确认绝对路径；
- 未获授权不把用户的私密目录、密钥或内部业务信息写进任何公网内容。

**技能和工具怎样获得**

先用 `node scripts/install-skills.mjs --list` 查看清单。获准后 `--all` 安装 A 类并核验随包技能。B/C 类按许可单独处理。 [05](references/05-skills-and-plugins-catalog.md) · [16](references/16-skill-attachment-matrix.md)

| 技能或工具 | 用途与边界 | 类别或说明 |
|---|---|---|
| `zh-draft-polish` | 随包核验。中文成稿只由它主改，复测后逐句核读。 | [30](references/30-content-visual-skill-pack.md) |
| `copy-editing` · `baoyu-cover-image` · `baoyu-article-illustrator` · `baoyu-infographic` · `baoyu-xhs-images` | 编辑建议、封面、插图、信息图和套图。生图通道另验。 | A |
| `obsidian-markdown` · `obsidian-bases` · `obsidian-cli` · `json-canvas` · `defuddle` · `knap` · `better-notes` | 整理笔记、视图、画布与网页正文。应用与 CLI 另验。 | A |
| `finesse-brief` · `finesse-ui` | 界面规划与设计 | A |
| `video-shotcraft` · `director-cut-studio` | 剪辑决策、分镜与镜头核验 | A |
| `dbskill` | 受限技能按名称授权。未装时保留人工终检。 | B |
| `ego-browser` · `obsidian-clipper` · `remotion` · `hyperframes` | 浏览器、剪藏与视频工具按需另配。缺少 ego-lite 时手动核对。 | B/C |
| `ffmpeg` · `ffprobe` · `yt-dlp` · `restic` | 按用途验证视频处理、提取和加密备份。 | [38](references/38-video-extraction-deps.md) · [04c](references/04c-kb-tiers-and-cold-backup.md) |

---

## 目录

- [🚀 一句话安装、续装与升级](#hive-start)
- [给 AI Agent 的说明](#给-ai-agent-的说明读完你就能帮用户装好)
- [在 DeepSeek Harness 里使用](#在-deepseek-harness-里使用从这里开始)
- [它解决什么问题](#它解决什么问题)
- [30 秒看懂](#30-秒看懂)
- [工作台长什么样](#工作台长什么样)
- [它包含什么](#它包含什么)
- [目录结构](#目录结构)
- [第三方依赖与许可](#第三方依赖与许可)
- [XPAN MCP（可选增值服务）](#xpan-mcp可选增值服务)
- [常见问题](#常见问题)
- [联系我](#联系我)

---

## 在 DeepSeek Harness 里使用（从这里开始）

> 按官方 GitHub 仓库的版本清单与校验信息自行核对。核对不通过即停止，保留原状。

> **开工前要准备的一件事：模型。** 本 Skill 不含任何模型额度，每个 Bot 都必须绑一个能用的模型来源——自备**厂商 API Key**（DeepSeek / OpenAI / Claude / Gemini 等），或自备**已订阅的 AI 会员 CLI**（Claude Code / Codex / Gemini CLI 这类）。二选一，都得自己开通，本 Skill 不提供免费额度。

### 第 1 步 · 先装宿主底座与运行前提（DeepSeek Harness + Node + Git）

多助手协作需要 DeepSeek Harness 和它的 DS Bot 插件。已有安装先核对来源和版本。

1. **安装官方 DeepSeek Harness 桌面版（推荐 90%+ 用户）**：前往官方下载页 [https://www.deepseek.com/harness/](https://www.deepseek.com/harness/) 获取桌面安装包（官方直链：[macOS Apple 芯片 `.dmg`](https://download.deepseek.com/desktop/dsh-latest-macos-arm64.dmg) · [macOS Intel `.dmg`](https://download.deepseek.com/desktop/dsh-latest-macos-x64.dmg) · [Windows 64 位 `.exe`](https://download.deepseek.com/desktop/dsh-latest-windows-x64.exe)；Windows 建议装在**非 C 盘**，如 `D:\tools\`）；
   - *仅 Linux 无桌面或纯终端用户*可选 CLI 版：`npm i -g @deepseek-ai/dsh`。桌面版与 CLI 版**二选一勿混装**。
2. **备齐本机运行前提（桌面版同样必需，用于工作台、技能拉取与自检脚本）**：
   - **Node.js ≥ 22.19**（`node -v` 核实）；
   - **可用 Git**（务必实测 `git --version` 打印真实版本号，Windows 可拦截僵尸注册表项）。

基础笔记可先用。完整验收须回读 Python 版本（建议 64 位 3.11 或 3.12），缺少解释器或证据时 `runtime/python` 保留待核，不能宣布升级完成。

续装先核对进度和工作台绑定。沿用原主库与自定义私密库路径，已拒绝私密库就继续跳过。记录冲突时先停下确认，按[分册 18](references/18-install-v2-stages.md)补缺。

**系统门槛**（不满足先升级系统，别硬装）：Windows 10 **64 位 Build ≥ 19041** 或 Win11；macOS **≥ 13.5 Ventura**；Linux 需 64 位。Win7/8 与 32 位系统一律不支持。

### 2 · 按官方 GitHub 仓库的版本清单与校验信息自行核对。核对不通过即停止，保留原状。

[20](references/20-update-prompt.md)

### 第 3 步 · 安装或核对 DS Bot 插件（基线 ≥ `0.4.12`）

#### 情况 A：还没装 `ds-bot` → 在 DeepSeek Harness 图形界面点 3 下即可

1. 打开 DeepSeek Harness，点左侧「插件」（若已在 DS Bot 内，先点左下角 **`⚙ → 经典 Agent 模式`**）：

   <img src="docs/images/dsh-plugin-menu.png" width="300" alt="操作示意，初次安装时点左侧「插件」。">

2. 点右上角「+ 添加插件」（若后续需要卸载，点「已安装插件」里对应插件进去即可看到卸载按钮）：

   <img src="docs/images/dsh-plugin-page.png" width="760" alt="操作示意，在插件页右上角点「+ 添加插件」。">

3. 输入框填 `ds-bot`，安装源按当地可用来源选择（图中为地区示例），点「安装」（弹窗确认默认 `plugin_manager` 权限时点允许即可）：

   <img src="docs/images/dsh-plugin-add-dialog.png" width="620" alt="操作示意，输入 ds-bot，安装源按当地可用来源选择（图中为地区示例），再点「安装」。">

   *（注：桌面版**无需**在终端敲 `dsh plugin`；仅 CLI / Linux 版可在终端跑 `dsh plugin --profile web add ds-bot@0.4.12`。安装或更新完后**不要预设免重启也不要一刀切强退**，先按下方动态检测确认客户端当前是否需要重启。）*

   **装完/升级后动态检测是否需要重启**：
   ```bash
   node <技能目录>/scripts/preflight.mjs --check-dsbot-runtime --json
   ```
   - 输出 **`status: "active_ready"`**（`needsRestart: false, needsRelogin: false`）→ `ds-bot` 已在当前宿主激活且无需重新登录，**无需退出托盘、无需重启 DeepSeek Harness，直接进入第 4 步**；
   - 输出 **`status: "restart_required"`**（`needsRestart: true`，未热加载激活或存在待重载更新/版本滞后）→ **完全退出并重开 DeepSeek Harness**（Windows 必须右键任务栏右下角**系统托盘小鲸鱼图标点「退出 DeepSeek Harness」**，只点窗口右上角 `×` 只会最小化到后台），重开后再跑一次上面命令确认变为 `active_ready`。

#### 情况 B：已经装了 `ds-bot` → 核对版本与升级顺序铁律（低于 `0.4.12` 或混搭旧插件必先处理）

> ⚠️ **升级顺序铁律（真实闪退教训，严禁颠倒）**：**先把 DeepSeek Harness 升到最新并重启 → 紧接着把 `ds-bot` 插件升到兼容的最新版（版本示例 `0.4.13`，至少 `>= 0.4.12`）→ 把其他第三方插件（`dshmarket`、`dsh-growth-workbench` 等）一并升到与当前 DSH 兼容的版本或卸载 → 核对 host / 插件版本与运行态**。不要在旧 DSH 上先装新版插件，也不要把新 DSH 配旧插件长期混搭（尤其 `ds-bot 0.3.x` 这类无 `engines.dsh`、peer 全 `*` 的旧版不会被自动跳过，加载进新 DSH 可能在原生模块初始化时闪退）。升级 DSH 后如果首次启动因旧插件闪退，先从官方恢复路径清理/停用旧插件，再进插件页逐个升回最新版。

1. 打开 DS Bot 的 **设置 → `About DS Bot（关于 DS Bot）`**，并运行 `node <技能目录>/scripts/preflight.mjs --check-plugin-compat --json` 核对无旧插件混搭；
2. **版本 ≥ `0.4.12` 且无不兼容插件** → 不用动，直接进第 4 步；
3. **版本低于 `0.4.12` 或检出不兼容旧插件** → 严格按上方顺序先升 DSH，再点 Bot 列表顶部最左边的小云朵一键升级 `ds-bot`（或切回 `⚙ → 经典 Agent 模式 → 插件` 同步更新/卸载其他旧插件；仅 CLI 版可用 `dsh plugin --profile <你的 profile> add ds-bot@0.4.13`）：

<img src="docs/images/dsbot-update-cloud.png" width="300" alt="操作示意，需要升级时，先升级并重启 DeepSeek Harness，再点助手列表顶部的云朵升级 ds-bot，随后更新其他插件并核对版本与运行状态。">

4. **升级完成后同样运行上面的动态检测**（`preflight.mjs --check-dsbot-runtime --json` 与 `--check-plugin-compat --json`）：若返回 `active_ready` 且无需重新登录、兼容检查通过则直接继续；若返回 `restart_required`（如存在待重载升级标记或运行态版本滞后），再**完全退出并重新打开 DeepSeek Harness**（Windows 右键右下角系统托盘图标点「退出 DeepSeek Harness」，勿只点 `×`）后复测确认生效。

### 第 4 步 · 主助手从首个未完成项继续

已在主助手就继续当前会话。仅在需要切换时，按下图进入主助手。

<img src="docs/images/dsbot-return-button.png" width="760" alt="操作示意，需要切换时，点左下角「返回 DS Bot」。">

选择列表顶部带星标的主助手（Main Bot）。名称可以自定义，认准星标即可。

<img src="docs/images/dsbot-main-bot.png" width="330" alt="操作示意，选列表顶部带星标的主助手。名称可以自定义，切换后原样重发首屏提示词。">

切换后原样重发[首屏提示词](#hive-start)。18a、18b 是助手的执行单，学员无需另写指令。

### 手机端远程（可选）

想随时随地用手机打开你的 AI 团队？**用 DS Bot 官方手机 App（Phone link）**：走官方加密中继（`wss://relay.dsbot.app/v1/link`），电脑只出网、不开端口、也不用 SSH 隧道。

1. **下载官方 App（Android beta，约 59 MB，暂未提供 iOS 版）**：[DS-Bot-0.4.12-alpha.1-android.apk](https://github.com/Fei-Craft/DS-Bot/releases/download/v0.4.12-alpha.1/DS-Bot-0.4.12-alpha.1-android.apk)
2. **电脑端生成配对码**：打开 DS Bot 的「**设置 → 连接 → 手机**」，打开「**手机访问**」→ 点「**配对手机**」→ 点「**显示二维码**」（一次性码，几分钟失效，请勿发到公开聊天）。
3. 用手机端 DS Bot 扫码，保持电脑联网、DeepSeek Harness 运行且 DS Bot 插件已激活。以手机实际收到回复为准。

> 完整操作与安全提醒见 [`references/04d-mobile-remote-access.md`](references/04d-mobile-remote-access.md)。

### 用其他 Agent 怎么办（Claude Code / Codex / agy / OpenCode）

以下是可选的发现位置。先查现有副本，多个客户端共用一份实体。使用插件版时不要再复制文件版。

| Agent | 放到哪 |
|---|---|
| Antigravity（`agy`） | `~/.agents/skills/dsbot-hive/`（原生扫描这个目录） |
| Claude Code | `~/.claude/skills/dsbot-hive/` 或项目内 `.claude/skills/` |
| Codex CLI | `~/.codex/skills/dsbot-hive/` |
| OpenCode / 其他支持 `SKILL.md` 的 Agent | 它自己的技能目录 |

没有建队工具时，按[分册 14](references/14-team-bootstrap-execution.md)在 DS Bot 里手动完成当前一步。无法操作电脑时，助手一次只教一步，等你提供实际结果后再继续。未验证的团队或权限保持待核。

<a id="hive-verify"></a>

### 升级、补漏与验收

1. 按官方 GitHub 仓库的版本清单与校验信息自行核对。核对不通过即停止，保留原状。 `node scripts/update.mjs flow --json` · [20](references/20-update-prompt.md)
2. **分开备份。** 工作台更新先在目标目录外备份。写入失败后检查 `recovery.json`，有后续改动就停下对照，禁止整目录回盖。宿主状态备份不含独立笔记库。按 [04c](references/04c-kb-tiers-and-cold-backup.md) 选定范围，私密库单独授权，停写后备份并恢复到新目录核对。
3. **按能力验收。** 分别核对团队权限、实际端口与健康响应、笔记检索、恢复结果及已启用任务。基础库手动读写，增强引擎需另验真实服务。跳过重试不算入队，已入队也不算完成。更新后复跑，只有退出码 0、`ok=true`、`completed=true` 且 `status=complete` 才算完成。列出可用、选装未启用、待核和阻断项。

[08](references/08-incremental-upgrade.md) · [20](references/20-update-prompt.md)

---

## 它解决什么问题

一个人用 AI，常见的三个瓶颈：

| 瓶颈 | 表现 | dsbot-hive 的做法 |
|---|---|---|
| **没有分工** | 一个对话框里什么活都干，越聊越乱 | 按角色建多个 Bot：架构、研发、审计、知识库、文案、视觉……各管一摊 |
| **没有记忆** | 每次都要重新交代背景 | 团队记忆 + 群公告 + 知识库，长期沉淀 |
| **没有质检** | AI 自说自话，出错没人拦 | 红队审计 Bot 独立复审，重要方案必须过关才能交付 |

---

## 30 秒看懂

```
你（主助理）
  ├─ 📐 系统架构 ── 出方案、定验收
  ├─ 💻 全栈研发 ── 照图施工、跑测试
  ├─ 🚨 对抗审计 ── 独立红队，专挑 P0/P1/P2
  ├─ 📚 知识管家 ── 知识库采集、编译、体检
  └─ 内容组：💡增长策划 / 📝爆款文案 / 🎨视觉设计 / 🎬视频剪辑 / 📡社媒运营 / 🎯知乎增长
```

每个群 = 一个项目 = 一套独立记忆。A 群聊的东西 B 群看不到，天然隔离多项目并行。

---

## 工作台长什么样

下面是**作者自己项目里正在跑的真实工作台**（基于 `templates/workbench-shell/` 定制）：

<div align="center">
  <img src="docs/images/workbench-desktop.gif" alt="桌面端工作台演示" width="92%">
</div>

<div align="center">
  <img src="docs/images/workbench-tour.gif" alt="移动端工作台滚动演示" width="320">
</div>

<p align="center"><sub>桌面演示依次展示今日作战台、内容与把关、发稿排期、选题弹药库、知乎与线索、通道与运维。手机端演示页内滚动。</sub></p>
<p align="center"><sub>桌面演示中的第三方条目已换成自拟示例，这些条目在画面底边的残字已移除。保留的运营数据与示例内容无对应关系。</sub></p>
<p align="center"><sub>手机端：同一份文件，五档设备自适应，可加桌面图标</sub></p>

<p align="center"><sub>注：以上截图与录屏取自作者的私有工作台实例，含真实运营数据与作者署名，已由本人授权公开；它是基于 <code>templates/workbench-shell/</code> 定制的一例，不代表模板的默认外观。</sub></p>

> 仓库里有**一套源码 + 一个静态演示产物**，别拿错：
>
> - **`templates/workbench-demo/`** —— 静态演示版：双击 `index.html` 就能看（无需 Node、无需起服务），六个入口可点、卡片/分页/说明气泡都是真组件，**数据全是示例**；
> - **`templates/workbench-shell/`** —— 完整全栈母版（上图就是它），需要 **Node ≥ 22.19** 与 `npm start`，带本地 SQLite、会话与 CSRF、PWA 图标、零业务缓存 `sw.js`、静态路由三重防穿越。
>
> 旧工作台也发首屏原句。助手先运行 `node scripts/update.mjs flow --json`。逐项预演，确认后备份再更新。无可靠基线时保留同名改动，按[分册 08](references/08-incremental-upgrade.md)对照候选与备份。

---

## 它包含什么

| 模块 | 内容 |
|---|---|
| **多 Bot 团队** | 5 位核心底座（架构 / 研发 / 审计 / 知识库 / 主助理）+ 6 位内容增长角色，含各自的模型槽位、权限建议与行为指令 |
| **群协作** | 一群一个项目、群公告作战地图、群记忆、Bot 之间互相派活与收工 |
| **知识库** | Obsidian 主库 + 可选私密库 + 七目录规范、网页剪藏、本机按需备份（可选加密与异地副本）、恢复演练 |
| **工作台** | 桌面和手机共用工作台。账号连接后按需启用发布检测及[粉丝快照导入](references/26-follower-snapshot-guide.md)。 |
| **自动化** | 核对自启配置，在工作台目录运行 `node bin/wb.mjs heartbeat check --json`，对照已启用任务检查心跳与告警。按[分册 22](references/22-scheduled-task-templates.md)查重，由本人决定任务与时间。 |
| **实战经验库** | 更新时核对官方镜像和索引，保留个人经验。 |
| 同版补漏与增量升级 | [升级、补漏与验收](#hive-verify) |
| **质量门禁** | 独立审计流程、发版前自检清单、UI 视觉验收规范 |
| **自录克隆音色（可选）** | 自己录 10–15 秒参考音并在本机配置克隆音色用于口播配音，详见 [`references/23-voice-cloning-optional-guide.md`](references/23-voice-cloning-optional-guide.md)（可选进阶；不装不影响底座与日常使用） |
| **封面模板库（可选）** | 围绕自己的产品与品牌建 3–5 套封面母版，内置跨平台 `wb.mjs cover` 引擎支持 90/10 默认分流、动态轮换、无头渲染与高表现重点稿沉淀，详见 [`references/24-cover-template-library-guide.md`](references/24-cover-template-library-guide.md)（可选进阶；不随包提供任何作者模板或示例图） |
| **多平台视频素材（2.6.0）** | 把获准使用的作品链接交给 [`scripts/fetch-ego-media.mjs`](scripts/fetch-ego-media.mjs)，按平台提取字幕或音频。支持本地导入，详见[分册 28](references/28-video-flywheel-and-ab-roll-guide.md)。 |
| **本地转写（可选）** | 用 [`scripts/local-transcribe.mjs`](scripts/local-transcribe.mjs) 探测环境，再把音频转为带时间戳的文字。默认 `large-v3`（约 2.9 GB），下载前需授权。配置与试转见[分册 29](references/29-local-transcription.md)。 |
| **内容与配图技能（2.7.0）** | 五项文案审校与配图技能可自动安装，另五项需授权。改稿、封面与口播示例见[分册 30](references/30-content-visual-skill-pack.md)。 |
| **六平台草稿验真（2.7.0）** | 按[分册 04j](references/04j-platform-visual-specs.md)准备专属封面，按[分册 31](references/31-draft-prefill-and-verify.md)保存草稿、刷新核对图文。由你本人最终审核并发布。 |
| **同类技能怎么选（2.7.0）** | [分册 32](references/32-skill-collaboration-and-selection.md)用公众号稿件示范分工。只让一个主技能改稿，最多一个技能复核，验收未通过就退回修改。 |
| **豆包 CLI 第二意见（2.8.0）** | [分册 33](references/33-doubao-cli-second-opinion.md)介绍扫码、备图和复核。参考片拆完再按需使用，默认关闭，不参与门禁。 |
| 创作与选镜（2.9.0 / 2.23.0）| [积木写作](references/34-copy-atomic-blocks.md)、[抖音原文还原](references/35-douyin-video-deconstruct.md)与[离线展厅](templates/video-components/showcase/index.html)，可手选 55 个组件和 157 张镜头卡或交给 AI 推荐。 |
| 本地助手只读授权 | [`local-cli-sandbox.mjs --probe`](references/36-local-cli-sandbox-readonly.md) |
| 需求校准、对标准入与增长复盘（低频按需） | [分册 37 与三份模板](references/37-demand-calibration-and-benchmark-gate.md) |
| 视频提取依赖体检（2.9.1，按需） | [分册 38 · 离线复检与可选画面文字识别](references/38-video-extraction-deps.md) |
| 中文成稿审校 (2.10.0) | [`zh-draft-polish`](references/30-content-visual-skill-pack.md) · 单独主改，自动比对后核读语义，纯排版不改稿 |
| **视频出片门禁、只读推荐与深看飞轮（可选）** | 内置 `video-render-audio-qa` 出片硬门禁 SOP（[`references/27-video-render-audio-qa.md`](references/27-video-render-audio-qa.md)）、产品七拍 A/B-Roll 只读推荐与 L0 离线深看飞轮指南（[`references/28-video-flywheel-and-ab-roll-guide.md`](references/28-video-flywheel-and-ab-roll-guide.md)）及商业合规纯文本组件库 `templates/video-components/`（55 条 `v0.8.0` 组件：42 MIT + 13 Apache-2.0，含 9 个原语（8 个双栈、1 个仅 Remotion）与 `remotion-adapter.mjs` + 157 张 Apache-2.0 镜头卡索引，配 `director-cut-studio v0.7.2` 联动） |
| **英文识别与中英双语字幕（2.18.0，可选）** | MIT `faster-whisper` 本地词级英文/混说转写（[`references/29-local-transcription.md`](references/29-local-transcription.md)）+ 纯 Node 零依赖确定性双语断行、多格式导出与免转义 FFmpeg ASS 烧录（[`references/41-bilingual-subtitles.md`](references/41-bilingual-subtitles.md)） |
| **高审美动效参考与视觉灵感六库（2.20.0，随包按需）** | 6 个动效网站选站与许可红绿灯手册（[`references/42-motion-design-references.md`](references/42-motion-design-references.md)）+ 随包 MIT 视觉灵感六库 `templates/visual-inspiration/`（配色/构图/排版/动效/镜头/提示词原创推导、逐件核权与安装树外 `node:sqlite` 个人库，[`references/43-visual-inspiration.md`](references/43-visual-inspiration.md)） |
| **五平台草稿收口与公众号自研检查/来源登记（2.21.0）** | 默认收口至五平台草稿分发（知乎仅作选题来源并置顶 7 天封禁风控警示，[`references/04k-zhihu-anti-ai-rules.md`](references/04k-zhihu-anti-ai-rules.md)）+ 工作台零依赖 MIT `wb.mjs wechat check\|source\|preflight`（5 大组 12 条格式规则 + 来源登记双向哈希校验与 `prefill-check` 联锁，[`references/44-wechat-format-and-source-gate.md`](references/44-wechat-format-and-source-gate.md)） |
| **剪映 / CapCut 明文草稿导出（2.22.0，外置可选）** | 纯 Node 标准库零依赖 MIT `scripts/draft-export.mjs`（`probe\|build\|validate`）：正向生成剪映 12.0+ / CapCut 可编辑明文草稿包（视频/口播/BGM 裁齐、双语双文字轨 0ms 零漂移、`Resources/media/` 自包含去重拷贝、外源草稿防误删保护，[`references/45-jianying-draft-export.md`](references/45-jianying-draft-export.md)） |
| **[剪辑交接](references/25-director-cut-studio.md) (2.22.2)** | 分册 25 末尾附两句交接提示和一个返工示例。  [剪辑手账](references/46-ai-edit-brief-handbook.md) (2.23.0) |

<details>
<summary><b>展开：几条踩坑换来的规矩</b></summary>

- 权限档位只有「替我审批」才会弹卡；「完全权限」下宿主级动作（建定时脚本、装卸插件）会被**直接拒绝**，不是自动同意；
- 本地 Agent CLI 的图像模型不对外暴露，只能靠「保持 CLI 最新」间接保证；
- 同名多版本的文档，旧版必须**移出工作目录**归档，光在文件头写「已被取代」没用——AI 常读不到那行；
- 群聊跑久了会慢，发一句 `/new-part` 翻新会话段，群记忆不丢。

</details>

---

## 目录结构

```
dsbot-hive/
├── SKILL.md                  # 入口：路由表，按场景加载对应分册
├── references/               # 58 篇分册（每篇 ≤150 行，防长文截断）
├── templates/                # 工作台母版、知识库骨架、Bot 花名册、定时任务配方、合规视频组件库
├── scripts/                  # 环境探测、备份、巡检、发版门禁、生图能力探测
├── docs/images/              # README 配图
└── CHANGELOG.md              # 版本演进与兼容说明
```

---

## 第三方依赖与许可

本仓库**不包含**下列项目的代码，它们由你自行安装，各自遵守其原协议。

### 运行前提与按需依赖

| 项目 | 用途 | 许可 |
|---|---|---|
| DeepSeek Harness | 基础运行环境（桌面端 / CLI） | 以官方发布为准 |
| [DS Bot](https://github.com/Fei-Craft/DS-Bot) ≥ **0.4.12** | 多 Bot 协作插件（基线 0.4.12） | 以官方仓库为准 |
| Node.js ≥ 22.19 | 脚本与工作台运行时 | MIT |
| Git | `git --version` | GPL-2.0 |
| Python 3.11 / 3.12 | 完整验收须核实解释器。本地 OCR 与本地转写另需各自依赖 | PSF |
| Obsidian CLI | 按需启用，另验命令可用 | Obsidian |

### 推荐搭配的技能 / 工具（选装）

| 项目 | 用途 | 许可 | 上游 |
|---|---|---|---|
| `obsidian-skills`（6 套自动装，`obsidian-headless` 因付费订阅已排除） | Obsidian 笔记、Bases、Canvas、CLI、正文提取与模板 | **MIT** | `obsidianmd/obsidian-skills` |
| `kelip-edit` | 口播 / 知识视频剪辑决策（上游锁表自动安装） | **MIT** | `skJack/kelip-edit` |
| `watch` | 视频抽帧、字幕与转写（claude-video 的 `skills/watch`，上游锁表自动安装） | **MIT** | `bradautomates/claude-video` |
| `yt-dlp-watch` | 联动 yt-dlp 提取字幕、音频与元数据（随包自研） | **MIT** | 随包 `templates/yt-dlp-watch/` |
| `better-notes` | 项目文档分册治理 | **MIT** | `YTruman/better-notes` |
| `knap` | 数据转 Markdown 模板 | **MIT** | 随 `obsidian-skills` 分发（同名独立仓库 `obsidianmd/knap` 亦存在） |
| `defuddle` | 网页正文提取 | **MIT** | 随 `obsidian-skills` 分发（同名独立仓库 `kepano/defuddle` 亦存在） |
| `obsidian-clipper` | 网页剪藏插件 | **MIT** | `obsidianmd/obsidian-clipper` |
| `finesse-brief` | 把一句话需求变成可施工的工作台规格 | **MIT** | `mouse-lin/finesse-brief` |
| `finesse-ui` | 高完成度 Web / 移动端 / 后台界面 | **MIT** | `mouse-lin/finesse-skill` |
| `video-shotcraft` | 产品宣传片与音效对齐 | **Apache-2.0** | 见上游仓库（须保留 LICENSE / NOTICE） |
| `director-cut-studio` | 视频导演编排、参考片拆解与关键帧门禁 | **MIT** | `OldBulls/director-cut-studio` |
| `marketing-copy-psychology` | 软文转化与营销心理学结构 | **MIT**（改编自上游） | `coreyhaines31/marketingskills` |
| `yt-dlp` | 视频字幕、音频与元数据提取 | **Unlicense** | `yt-dlp/yt-dlp` |
| `restic`（可选 CLI） | 本机按需备份（可选加密与异地副本） | **BSD-2-Clause** | `restic/restic` |

### 明确不打包（受限可选 Skill 经明确授权可从官方源协助装到本机）

本仓库**不包含**下列任何代码，`--all` / `--only` 也不会自动装：

- **付费 / 订阅类工具**：付费云同步与发布服务（如 `obsidian-headless`）、付费 CLI、按量计费 API 等——需要时请自行按官方方式开通并遵守其条款（不可授权代装）；
阅读许可后，明确授权的名称才可从官方来源装到本机。 `node <技能目录>/scripts/install-skills.mjs --install-restricted <名称或来源id> --user-authorized` · [dbskill](references/16-skill-attachment-matrix.md)

> **不打包 ≠ 不推荐：这些可选 Skill 需经你明确授权并安装后，才能体验完整功能（与作者本机一致）；不装不影响底座搭建与日常使用。**

---

## XPAN MCP（可选增值服务）

> **它是本项目作者自己开发并运营的服务，不是第三方产品。**
> XPAN MCP 可选。底座不要求购买订阅，模型和外部服务的费用另行核对。

它提供一个只读的远程 MCP 接口，能在你被授权的范围内：

- 检索群共享资料库里的文件与正文；
- **免下载**直接读 PDF / DOCX / PPTX / XLSX / EPUB 的目录、段落与定向摘录；
- 列出你被授权的目录范围。

四个工具全部**只读**（不能改、不能删、不能上传），单文档有 24 小时版权保护额度，离开授权群即断权。

<details>
<summary><b>来源与合规声明</b></summary>

- 检索到的资源来自**第三方公开网盘社群**（运营方付费加入的资料群），**不是本服务自建的会员群**；这些群的群主与成员均与运营方无关，运营方**不参与上传、整理与维护**；
- 服务只提供搜索与读取接口（类似索引），**不存储任何原始文件**，也不对外公开内容；
- 资源的增删与更新由各第三方社群的群主自行决定，**本服务无法控制其内容**；
- 若相关内容涉及版权问题，权利人可通过项目作者的微信公众号 **`程臻的AI笔记`** 反馈，核实后**立即下架删除**；
- 使用者应自行确认所查资料的使用范围，仅限个人学习参考。

</details>

详细接入步骤见 [`references/04g-xpan-mcp-setup.md`](references/04g-xpan-mcp-setup.md)，PC + 手机红框图文申请与重置指引见 [`references/04l-xpan-mcp-key-guide.md`](references/04l-xpan-mcp-key-guide.md)。

---

## 常见问题

<details>
<summary><b>必须用 DS Bot 吗？</b></summary>

核心体验（多 Bot、群协作、互相派活）依赖 DS Bot。没有它也能用知识库、工作台、备份那部分，但团队协作会退化成手工清单。
</details>

<details>
<summary><b>一定要花钱吗？</b></summary>

底座本身免费。模型额度、订阅、外部服务和按量调用由你选择，启用前先确认费用。
</details>

<details>
<summary><b>需要准备 NAS 或移动硬盘吗？</b></summary>

不需要。备份可以保存在本机受保护的独立目录。宿主状态与知识库分开核验，使用 [04c](references/04c-kb-tiers-and-cold-backup.md) 的 `vault-backup.mjs` 明确选择主库、私密库、进度和工作台，恢复到新目录并比对。没有选择的项目不在备份中。
</details>

<details>
<summary><b>Windows 能用吗？</b></summary>

可以。在 PowerShell 里运行同一条 Node 命令，路径含空格时加引号。
</details>

<details>
<summary><b>为什么我装完和作者的机器功能不一样？</b></summary>

作者机器上还装了一些**不能随包分发**的技能（许可禁止再分发，或依赖私有工具）。**不打包 ≠ 不推荐：这些可选 Skill 需经你明确授权并安装后，才能体验完整功能（与作者本机一致）；不装不影响底座搭建与日常使用。**

本 Skill 对所有使用者功能一致，**不存在「付费版解锁」**。其中 `dbskill` 可在阶段 3 或随时让主 Bot 说明许可并经你明确授权后，通过 `install-skills.mjs --install-restricted <名或来源> --user-authorized` 直接从官方上游装到你本机；其余按对应技能的官方渠道自行安装即可；真正影响成片输出的只有 `ffmpeg`、`yt-dlp`，以及你选的渲染路线（`hyperframes` 或 `remotion`）。
</details>

<details>
<summary><b>会不会把项目改乱？</b></summary>

统一入口先只读预演。确认目标、备份和冲突后才授权写入。 [升级、补漏与验收](#hive-verify)
</details>

---

## 联系我

- **微信公众号**：`程臻的AI笔记`

使用中卡住了、想要什么功能、发现文档写错了，都可以在公众号私信我。涉及 XPAN MCP 资料库的版权问题（下架申请），也走这里，核实后立即处理。

---

## 许可

本仓库自身内容采用 **MIT** 许可，可自由使用、修改、再分发，保留版权声明即可。

第三方项目按其各自协议授权，见上文清单。

---

## 致谢

这套东西是踩了很多坑长出来的：多版本 Node 打架、本地 CLI 模型 ID 对不上、插件审批被拒、知识库长文被截断、备份没做恢复演练……每一条都写进了分册里，希望后来的人少走一段。

如果它对你有用，欢迎点个 ⭐ 或提 Issue 说说你卡在哪。


defuddle / knap / finesse-brief / finesse-ui / director-cut-studio — 来源已锁，空机待装。以下仅 reverse-engineer-anything 不可用，禁止安装或挂载。

- watch — 上游锁表自动安装（MIT，锁定 v0.3.2 提交 03ceb42f）；已审文件级白名单仅放行 scripts/gemini.py 与 scripts/whisper.py
- yt-dlp-watch — 随包自研（MIT），离线校验摘要后复制并建链
- kelip-edit — 上游锁表自动安装（MIT，锁定提交 5e45fbb0，归档摘要已核）
- reverse-engineer-anything — 不可用，禁止安装或挂载。无再分发许可
