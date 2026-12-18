<div align="center">
  <img src="docs/images/banner.svg" alt="dsbot-hive · DS Bot 蜂群" width="100%">
</div>

<p align="center">
  <b>简体中文</b> · <a href="README.en.md">English</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a>
</p>

<p align="center">
  <a href="#在-deepseek-harness-里使用从这里开始"><img alt="Quick Start" src="https://img.shields.io/badge/%E5%BF%AB%E9%80%9F%E5%BC%80%E5%A7%8B-3%20%E6%AD%A5-5663DC?style=flat-square"></a>
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-14161A?style=flat-square"></a>
  <a href="https://github.com/Fei-Craft/DS-Bot"><img alt="DS Bot" src="https://img.shields.io/badge/DS%20Bot-%E2%89%A5%200.4.12-D45044?style=flat-square"></a>
  <img alt="Node" src="https://img.shields.io/badge/Node-%E2%89%A5%2022.19-4B5563?style=flat-square">
  <img alt="Platform" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-6E7681?style=flat-square">
</p>

<p align="center">
  <b>给 DeepSeek Harness + DS Bot 装一支 AI 团队</b><br>
  <sub>多 Bot 分工 · 知识库 · 工作台 · 自动备份与巡检，一条提示词配完</sub>
</p>

---

## 🚀 一句话安装（复制给 Agent 就行）

把下面这句直接发给你的 AI——DeepSeek Harness、Claude Code、Codex、agy 都可以：

> **帮我装（或升级）AI 团队底座：把 https://github.com/OldBulls/dsbot-hive 装进你的技能目录，然后按它的 README / SKILL.md 带我一步步配置——先检查环境（如果我已经装过旧版，走增量升级，别重装），再问我要哪些能力，最后把多 Bot 团队建起来。**

它会自动完成：装 Skill → 查 DS Bot 版本（低于 0.4.12 先带你升级）→ 问你要哪些可选能力 → 建 Bot 和群 → 给你验收清单 → 告诉你现在能干什么。

> 推荐使用 2.0 两段式引导提示词（内置环境预检、报错自愈与交接卡片）：直接打开并复制 [`references/18a-prompt-stage1.md`](references/18a-prompt-stage1.md) 发给你的 Agent。不想用提示词？往下看[给 AI Agent 的说明](#给-ai-agent-的说明读完你就能帮用户装好)或[在 DeepSeek Harness 里使用](#在-deepseek-harness-里使用从这里开始)（手动步骤）。

---

**dsbot-hive** 是一个面向 DeepSeek Harness + [DS Bot](https://github.com/Fei-Craft/DS-Bot) 的**团队搭建向导**。

它不是又一个聊天机器人，而是把「一个人 + 一堆 AI 助手」组织成「一支有分工、有纪律、能互相审稿的团队」的完整方案。

| 你会得到 | 说明 |
|---|---|
| 🐝 **一支团队** | 主助理 + 架构 / 研发 / 审计 / 知识库 + 6 位内容角色，各管一摊 |
| 🧠 **一个知识库** | Obsidian 主库 + 私密库，网页剪藏、本机自动备份（可选加密与异地副本）、恢复演练 |
| 🖥 **一个工作台** | 桌面与手机共用，4 固定底座 + 热插拔业务模块，可装成 App |
| 🛠 **一套自动化** | 无黑框开机自启、阶段 7 定时任务、本机状态备份与健康巡检 |

---

## 给 AI Agent 的说明（读完你就能帮用户装好）

> 这一节是写给**读这个 README 的 AI** 的。用户可能只是把仓库地址丢给你，你要主动把这个底座装起来。

**你的任务**：按顺序把底座装好，过程中只在「需要用户决定」的地方停一下。

**第零步（先分叉）**：先看 `~/.dsbot-hive/state.json` 和 `<工作台目录>/.workbench/installed.json` —— **已有就说明装过，别从零重装**：改走增量升级 `node scripts/update.mjs check --json`（见 `references/20-update-prompt.md` / `references/08-incremental-upgrade.md`，升级时会自动通过 `playbook-merge.mjs` 安全整合官方与个人经验绝不覆盖，并通过 `upgrade-audit.mjs` 做老版本补装与补引导体检）；都没有才按下面 1–7 首次安装。

**执行顺序（与 2.0 唯一主线 `references/18-install-v2-stages.md` 一致）**

1. **先问模型来源（别跳过）**：本 Skill 不含任何模型额度，每个 Bot 都得绑一个能用的模型。先确认用户手上有没有 **API Key**（DeepSeek / OpenAI / Claude / Gemini 等）或 **已订阅的 AI 会员 CLI**（Claude Code / Codex / Gemini CLI 这类）。两样都没有，先把「要去买或订阅」讲清楚，**别继续装**——装完 Bot 也回不了话。
2. **跑阶段 0 预检**：运行 `node <技能目录>/scripts/preflight.mjs --stage 0 --json`，核实 Node ≥ 22.19、**真实可用 Git（`git --version`）**、宿主与 `ds-bot`（≥ `0.4.12`）状态，并检查是否存在双副本冲突（`W-SKILL-DUAL`）。
3. **按唯一顺序装底座**：① 装宿主（DeepSeek Harness 桌面版 + 本机 Node ≥ 22.19 + Git）→ ② 装 `dsbot-hive`（文件系统或 DSH 插件索引**二选一勿并存**）→ ③ 在 DSH 图形界面装 `ds-bot` 插件，装完/更新后先运行 `node <技能目录>/scripts/preflight.mjs --check-dsbot-runtime --json` **动态检测运行态**（返回 `active_ready` 则直接继续、无需退出托盘或重启；仅返回 `restart_required` 时才提示完全退出——Windows 右键右下角托盘图标点「退出 DeepSeek Harness」，勿只点 `×`——再重开复测）→ ④ 进 DS Bot 主 Bot 走 `references/18-install-v2-stages.md` 阶段 2–7。
4. **严格按序后置**：阶段 2 装工作台与无黑框自启 → 阶段 3 装齐软件/技能并用 `scripts/init-kb-vault.mjs --bind-workbench` **一键铺齐 Obsidian 7+1 骨架与私密库并回绑工作台** → 阶段 4 可选 XPAN MCP（按 `04g`+`04l` 明文页只点「仅复制密钥」、管理页先发 URL 再安全卡片收密钥）→ 阶段 5–6 建 Bot 团队（5 人核心团队 / 11 人完整团队）与 14 项验收 → **阶段 7 最后再配手机远程、由 Bot 用 ego-lite 扫码登录自动获取平台 ID、可选发布检测、建首个项目群与按 `22` 建日常定时任务**。
5. **严禁中途建临时定时任务**：安装过程中只发简短进度消息，**严禁调用 `schedule_create` 建任何进度汇报定时任务**；严禁在 ego-lite 装好前向用户索要平台账号 ID。

**禁止事项**

- 不自动装任何**付费/需订阅**的工具；
- 安装过程绝不调用 `schedule_create` 建进度汇报类临时定时任务；
- 不替用户点「发布」按钮，只把草稿备好；
- 改用户已有文件前先读一遍，删改前确认绝对路径；
- 未获授权不把用户的私密目录、密钥或内部业务信息写进任何公网内容。

**装了什么能力（按需挑，别全装；A 类随 `--all` 自动安装，B/C 类按需自装不阻塞建队）**

| 装了这个 | 你的 Bot 就多出这个能力 | 主要给谁用 |
|---|---|---|
| `kelip-edit`（A 类 MIT） | **会做剪辑决策**：哪句该切、配什么画面、画面提前几帧（出 plan.json + plan.md） | 🎬视频剪辑 |
| `obsidian-skills` 6 套自动装（A 类 MIT，`obsidian-headless` 付费已排除） | **会管知识库**：双链、Bases 视图、Canvas、命令行、网页正文提取与模板化（含 `defuddle` / `knap`） | 📚知识管家 |
| `better-notes`（A 类 MIT） | **会整理长文档**：项目建目录、编号分册、防截断 | 📚知识管家 |
| `finesse-brief` / `finesse-ui`（A 类 MIT） | **会做高质感界面**：工作台、后台、H5 的规格与视觉 | 🎨视觉设计 / 💻全栈研发 |
| `video-shotcraft`（A 类 Apache-2.0） | **做产品宣传片**：真实页面录屏 + 镜头卡 + 音效对齐 | 🎨视觉设计 |
| `director-cut-studio`（A 类 MIT） | **会做视频导演与质量门禁**：参考片拆解、导演板、关键帧验真与组件选型（见 `references/25`） | 🎬视频剪辑 |
| `ego-browser` / `obsidian-clipper`（B 类自装） | **操控已登录浏览器（自动扫码取 ID / 预填）** + 浏览器一键剪藏 | 📡社媒运营 / 📚知识管家 |
| `remotion`（B 类） / `hyperframes`（C 类自装） | **代码逐帧渲染成片**（React / HTML 路线，按原协议自装） | 🎬视频剪辑 |
| `yt-dlp` + `ffmpeg`（阶段 3 装） / `watch` 系列（C 类可选） | **能抽字幕与拆竞品结构**（`watch` / `yt-dlp-watch` 无公开锁表上游，缺省不阻塞） | 📚知识管家 / 📝文案 |
| `restic`（可选 CLI） | **本机自动备份（可选加密与异地副本）**：增量快照、保留策略、恢复演练 | 运维 |

**不装会怎样**：底座、多 Bot 协作、知识库框架、工作台、备份脚本**照样能用**；上面这些只是让对应角色的 Bot 从「会写文字」升级成「会出片、会看图、会管库」。

---

## 目录

- [🚀 一句话安装](#-一句话安装复制给-agent-就行)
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

> 一句话：这个 Skill 本身就是一堆 Markdown 加脚本，放进技能目录 DSH 就能读到；**「多 Bot 协作」的能力来自 DS Bot 插件**，没装它也能用知识库和工作台那部分。

> **开工前要准备的一件事：模型。** 本 Skill 不含任何模型额度，每个 Bot 都必须绑一个能用的模型来源——自备**厂商 API Key**（DeepSeek / OpenAI / Claude / Gemini 等），或自备**已订阅的 AI 会员 CLI**（Claude Code / Codex / Gemini CLI 这类）。二选一，都得自己开通，本 Skill 不提供免费额度。

### 第 1 步 · 先装宿主底座与运行前提（DeepSeek Harness + Node + Git）

**只有一条路：DeepSeek Harness 是官方底座，DS Bot 是它的插件。** 请按这个顺序准备宿主（别下载老旧的 DS Bot 独立客户端）：

1. **安装官方 DeepSeek Harness 桌面版（推荐 90%+ 用户）**：前往官方下载页 [https://www.deepseek.com/harness/](https://www.deepseek.com/harness/) 获取桌面安装包（官方直链：[macOS Apple 芯片 `.dmg`](https://download.deepseek.com/desktop/dsh-latest-macos-arm64.dmg) · [macOS Intel `.dmg`](https://download.deepseek.com/desktop/dsh-latest-macos-x64.dmg) · [Windows 64 位 `.exe`](https://download.deepseek.com/desktop/dsh-latest-windows-x64.exe)；Windows 建议装在**非 C 盘**，如 `D:\tools\`）；
   - *仅 Linux 无桌面或纯终端用户*可选 CLI 版：`npm i -g @deepseek-ai/dsh`。桌面版与 CLI 版**二选一勿混装**。
2. **备齐本机运行前提（桌面版同样必需，用于工作台、技能拉取与自检脚本）**：
   - **Node.js ≥ 22.19**（`node -v` 核实）；
   - **可用 Git**（务必实测 `git --version` 打印真实版本号，Windows 可拦截僵尸注册表项）。

**系统门槛**（不满足先升级系统，别硬装）：Windows 10 **64 位 Build ≥ 19041** 或 Win11；macOS **≥ 13.5 Ventura**；Linux 需 64 位。Win7/8 与 32 位系统一律不支持。

### 第 2 步 · 装 `dsbot-hive` 技能（两种方式二选一，严禁并存）

**方式一：文件系统安装（`git clone` 或解压 ZIP 到技能目录）**

```bash
git clone https://github.com/OldBulls/dsbot-hive.git
cp -R dsbot-hive ~/.agents/skills/dsbot-hive
# Windows（PowerShell）：复制到 %USERPROFILE%\.agents\skills\dsbot-hive\
```

（不装 git 也可直接下载仓库 ZIP 解压整目录到 `~/.agents/skills/dsbot-hive/`。）

**方式二：在 DeepSeek Harness 插件 → 发现 → 添加索引源（兼容 DSH ≥ 0.3.0-rc.2）**

1. 打开 DeepSeek Harness → 左侧 **插件**（若当前已在 DS Bot 界面，先点左下角 **`⚙ → 经典 Agent 模式`** 即可回到 DSH 原生插件页）→ **实验性插件** → 打开 **自定义插件索引** 开关；
2. 切到 **发现** 标签页 → 点击 **添加索引源** → 填入索引 URL：
   ```text
   https://oldbulls.github.io/dsbot-hive/plugin-index/index.json
   ```
3. 找到 **dsbot-hive 个人 AI 团队底座**，点击 **安装**（核对确认框中的来源仓库与提交 SHA）。装完先在新对话问「列出你已安装的 skill」动态确认是否已生效；已生效则直接继续、无需重启，未生效再完全退出（Windows 需右键右下角系统托盘图标点「退出 DeepSeek Harness」，勿只点 `×`）并重开 DeepSeek Harness。
4. **仅 CLI / Linux 版等价命令**（桌面版不向 PATH 注册 `dsh`，请用上面图形界面；锁定提交 SHA 见 `docs/plugin-index/index.json`）：
   ```bash
   dsh plugin --profile <你的 profile> add git+https://github.com/OldBulls/dsbot-hive.git#<commit-sha>
   ```

> ⚠️ **方式一与方式二请二选一**：装插件后，走 2.0 两段式提示词时 `<技能目录>` 即对应 profile 的 `<DSH_HOME>/profiles/<profile>/node_modules/dsbot-hive`（DSH 自动暴露为 Skill Base directory），**不要**再 `git clone` 到 `~/.agents/skills/dsbot-hive`——若两处同时存在，文件系统版本（`rank=500`）会覆盖插件内置版本（`rank=600`），导致后续通过插件升级后仍读到旧版。

**确认装上了**：新开一个对话，问一句「列出你已安装的 skill」，列表里能看到 `dsbot-hive` 就对了。

### 第 3 步 · 安装或核对 DS Bot 插件（基线 ≥ `0.4.12`）

#### 情况 A：还没装 `ds-bot` → 在 DeepSeek Harness 图形界面点 3 下即可

1. 打开 DeepSeek Harness，点左侧「插件」（若已在 DS Bot 内，先点左下角 **`⚙ → 经典 Agent 模式`**）：

   <img src="docs/images/dsh-plugin-menu.png" width="300" alt="DSH 左侧的插件入口（红框处）">

2. 点右上角「+ 添加插件」（若后续需要卸载，点「已安装插件」里对应插件进去即可看到卸载按钮）：

   <img src="docs/images/dsh-plugin-page.png" width="760" alt="插件页右上角的添加插件按钮（红框处）">

3. 输入框填 `ds-bot`，安装源选「中国大陆镜像源」，点「安装」（弹窗确认默认 `plugin_manager` 权限时点允许即可）：

   <img src="docs/images/dsh-plugin-add-dialog.png" width="620" alt="添加插件弹窗，输入 ds-bot 后点安装">

   *（注：桌面版**无需**在终端敲 `dsh plugin`；仅 CLI / Linux 版可在终端跑 `dsh plugin --profile web add ds-bot@0.4.12`。安装或更新完后**不要预设免重启也不要一刀切强退**，先按下方动态检测确认客户端当前是否需要重启。）*

   **装完/升级后动态检测是否需要重启**：
   ```bash
   node <技能目录>/scripts/preflight.mjs --check-dsbot-runtime --json
   ```
   - 输出 **`status: "active_ready"`**（`needsRestart: false, needsRelogin: false`）→ `ds-bot` 已在当前宿主激活且无需重新登录，**无需退出托盘、无需重启 DeepSeek Harness，直接进入第 4 步**；
   - 输出 **`status: "restart_required"`**（`needsRestart: true`，未热加载激活或存在待重载更新/版本滞后）→ **完全退出并重开 DeepSeek Harness**（Windows 必须右键任务栏右下角**系统托盘小鲸鱼图标点「退出 DeepSeek Harness」**，只点窗口右上角 `×` 只会最小化到后台），重开后再跑一次上面命令确认变为 `active_ready`。

#### 情况 B：已经装了 `ds-bot` → 核对版本与升级顺序铁律（低于 `0.4.12` 或混搭旧插件必先处理）

> ⚠️ **升级顺序铁律（真实闪退教训，严禁颠倒）**：**先把 DeepSeek Harness 升到最新并重启 → 紧接着把 `ds-bot` 插件升到兼容的最新版（当前 `0.4.13`，至少 `>= 0.4.12`）→ 把其他第三方插件（`dshmarket`、`dsh-growth-workbench` 等）一并升到与当前 DSH 兼容的版本或卸载 → 核对 host / 插件版本与运行态**。不要在旧 DSH 上先装新版插件，也不要把新 DSH 配旧插件长期混搭（尤其 `ds-bot 0.3.x` 这类无 `engines.dsh`、peer 全 `*` 的旧版不会被自动跳过，加载进新 DSH 可能在原生模块初始化时闪退）。升级 DSH 后如果首次启动因旧插件闪退，先从官方恢复路径清理/停用旧插件，再进插件页逐个升回最新版。

1. 打开 DS Bot 的 **设置 → `About DS Bot（关于 DS Bot）`**，并运行 `node <技能目录>/scripts/preflight.mjs --check-plugin-compat --json` 核对无旧插件混搭；
2. **版本 ≥ `0.4.12` 且无不兼容插件** → 不用动，直接进第 4 步；
3. **版本低于 `0.4.12` 或检出不兼容旧插件** → 严格按上方顺序先升 DSH，再点 Bot 列表顶部最左边的小云朵一键升级 `ds-bot`（或切回 `⚙ → 经典 Agent 模式 → 插件` 同步更新/卸载其他旧插件；仅 CLI 版可用 `dsh plugin --profile <你的 profile> add ds-bot@0.4.13`）：

<img src="docs/images/dsbot-update-cloud.png" width="300" alt="DS Bot 列表顶部的云朵升级图标（红框处）">

4. **升级完成后同样运行上面的动态检测**（`preflight.mjs --check-dsbot-runtime --json` 与 `--check-plugin-compat --json`）：若返回 `active_ready` 且无需重新登录、兼容检查通过则直接继续；若返回 `restart_required`（如存在待重载升级标记或运行态版本滞后），再**完全退出并重新打开 DeepSeek Harness**（Windows 右键右下角系统托盘图标点「退出 DeepSeek Harness」，勿只点 `×`）后复测确认生效。

### 第 4 步 · 进入主 Bot 并启动 2.0 七阶段安装引导

打开 DeepSeek Harness，能看到 DS Bot 界面就是接通了。**如果你看到的是 DeepSeek Harness 主界面**，点左下角的「返回 DS Bot」就能进到 Bot 列表：

<img src="docs/images/dsbot-return-button.png" width="760" alt="DeepSeek Harness 左下角的「返回 DS Bot」按钮（红框处）">

进到 Bot 列表后，最上面那个带星标的小鲸鱼就是主 Bot（副标题 `Main Bot`）。可按自己喜好改名（如「小助」「十一」），后面的安装引导都由它带队：

<img src="docs/images/dsbot-main-bot.png" width="330" alt="DS Bot 列表里最上面的主 Bot（小鲸鱼头像）">

进入主 Bot 对话框后，直接把 [`references/18a-prompt-stage1.md`](references/18a-prompt-stage1.md)（或已在主 Bot 内直接发 [`references/18b-prompt-stage2.md`](references/18b-prompt-stage2.md) / 说「帮我搭一套 AI 团队底座」）发给它。它会严格按 2.0 七阶段顺序带你完成：工作台与无黑框自启 → 软件/技能与一键 Obsidian 7+1 建库回绑 → 可选 XPAN MCP → 多 Bot 建队与验收 → **最后统一配手机远程、ego-lite 扫码登录自动获取平台 ID、可选发布检测、首群与日常定时任务**。

### 手机端远程（可选）

想随时随地用手机打开你的 AI 团队？**用 DS Bot 官方手机 App（Phone link）**：走官方加密中继（`wss://relay.dsbot.app/v1/link`），电脑只出网、不开端口、也不用 SSH 隧道。

1. **下载官方 App（Android beta，约 59 MB，暂未提供 iOS 版）**：[DS-Bot-0.4.12-alpha.1-android.apk](https://github.com/Fei-Craft/DS-Bot/releases/download/v0.4.12-alpha.1/DS-Bot-0.4.12-alpha.1-android.apk)
2. **电脑端生成配对码**：打开 DS Bot 的「**设置 → 连接 → 手机**」，打开「**手机访问**」→ 点「**配对手机**」→ 点「**显示二维码**」（一次性码，几分钟失效，请勿发到公开聊天）。
3. **扫码即用**：用手机上的 DS Bot App 扫一次这个码，以后就会自动连接；前提只需电脑上的 DS Bot 桌面版开着且能连外网。

> 完整操作与安全提醒见 [`references/04d-mobile-remote-access.md`](references/04d-mobile-remote-access.md)。

### 用其他 Agent 怎么办（Claude Code / Codex / agy / OpenCode）

本 Skill 包含文档、脚本与离线预览，**不绑定 DSH**，放进对应技能目录即可：

| Agent | 放到哪 |
|---|---|
| Antigravity（`agy`） | `~/.agents/skills/dsbot-hive/`（原生扫描这个目录） |
| Claude Code | `~/.claude/skills/dsbot-hive/` 或项目内 `.claude/skills/` |
| Codex CLI | `~/.codex/skills/dsbot-hive/` |
| OpenCode / 其他支持 `SKILL.md` 的 Agent | 它自己的技能目录 |

**能力差异要说清楚**：这些 Agent 没有 `create_bot` / `create_group` 这类工具，**建不了 Bot**。但 Skill 会按 `references/14` 输出一份手工清单，你在 DS Bot 界面照着点就行；知识库、工作台、备份、脚本这些**照样能用**。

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

<p align="center"><sub>上面两段录屏演示：顶部入口切换 → 页内上下滑动看数据与待推进事项 → 今日作战台 / 内容与把关 / 发稿排期 / 选题弹药库 / 知乎与线索 / 通道与运维</sub></p>
<p align="center"><sub>手机端：同一份文件，五档设备自适应，可加桌面图标</sub></p>

<p align="center"><sub>注：以上截图与录屏取自作者的私有工作台实例，含真实运营数据与作者署名，已由本人授权公开；它是基于 <code>templates/workbench-shell/</code> 定制的一例，不代表模板的默认外观。</sub></p>

> 仓库里有**一套源码 + 一个静态演示产物**，别拿错：
>
> - **`templates/workbench-demo/`** —— 静态演示版：双击 `index.html` 就能看（无需 Node、无需起服务），六个入口可点、卡片/分页/说明气泡都是真组件，**数据全是示例**；
> - **`templates/workbench-shell/`** —— 完整全栈母版（上图就是它），需要 **Node ≥ 22.19** 与 `npm start`，带本地 SQLite、会话与 CSRF、PWA 图标、零业务缓存 `sw.js`、静态路由三重防穿越。
>
> 已经装过旧版工作台？别整目录覆盖：
> ```bash
> node scripts/upgrade-workbench.mjs --target <工作台目录> --package <新版目录> --dry-run   # 先看计划
> node scripts/upgrade-workbench.mjs --target <工作台目录> --package <新版目录>             # 真升级
> ```
> 它只覆盖通用层（基础设施、token、组件），**业务层与数据一行不动**：改过的文件跳过并放到 `.upgrade/conflicts/`，旧版独有的文件移到 `.upgrade/removed/`（不删），自检失败自动回滚。回滚命令在输出第一段就打印，形如 `cp -R "<备份目录>/." "<工作台目录>/"`。
>
> **一种情况要你亲自判断**：如果工作台是**很早期装的、没有 `core-manifest.json`**，脚本拿不到指纹，默认只会「加新文件」而不敢覆盖旧文件（dry-run 会显示大量「跳过」）。确认自己**没改过通用层**后，才加 `--assume-pristine` 让它覆盖；只要动过组件或基础设施，就别加，让脚本把新版放进 `.upgrade/conflicts/` 由你比对。

---

## 它包含什么

| 模块 | 内容 |
|---|---|
| **多 Bot 团队** | 5 位核心底座（架构 / 研发 / 审计 / 知识库 / 主助理）+ 6 位内容增长角色，含各自的模型槽位、权限建议与行为指令 |
| **群协作** | 一群一个项目、群公告作战地图、群记忆、Bot 之间互相派活与收工 |
| **知识库** | Obsidian 主库 + 私密库 + 七目录规范、网页剪藏、本机自动备份（可选加密与异地副本）、恢复演练 |
| **工作台** | 零依赖单文件工作台（桌面与移动共用），4 个固定底座 + 热插拔业务模块 + PWA；含发布自动检测（发完点一下自动确认上线）、横竖双封面、选题派单队列、多平台粉丝增长看板与跨平台 CLI 快照导入（见 [`references/26-follower-snapshot-guide.md`](references/26-follower-snapshot-guide.md)，登录后按需启用） |
| **自动化** | 无黑框开机自启、阶段 7 定时任务、工作台 `wb.mjs heartbeat` 心跳看门狗（26 小时超期告警与恢复核销）、本机状态备份与健康巡检；启用内容平台后可配每日 09:30 转选题 → 09:45 自动派单 |
| **实战经验库** | `references/17-playbook/`：六平台限流与折叠、知识库踩坑、DS Bot 权限与换段、内容生产闭环的真实经验；每周自动扫描沉淀，随发版更新，学员升级即继承 |
| **增量升级** | 版本落后时按文件指纹只更新通用层，学员改过的文件与业务代码不动，失败自动回滚 |
| **质量门禁** | 独立审计流程、发版前自检清单、UI 视觉验收规范 |
| **自录克隆音色（可选）** | 自己录 10–15 秒参考音并在本机配置克隆音色用于口播配音，详见 [`references/23-voice-cloning-optional-guide.md`](references/23-voice-cloning-optional-guide.md)（可选进阶；不装不影响底座与日常使用） |
| **封面模板库（可选）** | 围绕自己的产品与品牌建 3–5 套封面母版，内置跨平台 `wb.mjs cover` 引擎支持 90/10 默认分流、动态轮换、无头渲染与高表现重点稿沉淀，详见 [`references/24-cover-template-library-guide.md`](references/24-cover-template-library-guide.md)（可选进阶；不随包提供任何作者模板或示例图） |
| **多平台视频素材（2.6.0）** | 把获准使用的作品链接交给 [`scripts/fetch-ego-media.mjs`](scripts/fetch-ego-media.mjs)，按平台提取字幕或音频。支持本地导入，详见[分册 28](references/28-video-flywheel-and-ab-roll-guide.md)。 |
| **本地转写（可选）** | 用 [`scripts/local-transcribe.mjs`](scripts/local-transcribe.mjs) 探测环境，再把音频转为带时间戳的文字。默认 `large-v3`（约 2.9 GB），下载前需授权。配置与试转见[分册 29](references/29-local-transcription.md)。 |
| **内容与配图技能（2.7.0）** | 五项文案审校与配图技能可自动安装，另五项需授权。改稿、封面与口播示例见[分册 30](references/30-content-visual-skill-pack.md)。 |
| **六平台草稿验真（2.7.0）** | 按[分册 04j](references/04j-platform-visual-specs.md)准备专属封面，按[分册 31](references/31-draft-prefill-and-verify.md)保存草稿、刷新核对图文。由你本人最终审核并发布。 |
| **同类技能怎么选（2.7.0）** | [分册 32](references/32-skill-collaboration-and-selection.md)用公众号稿件示范分工。只让一个主技能改稿，最多一个技能复核，验收未通过就退回修改。 |
| **豆包 CLI 第二意见（2.8.0）** | [分册 33](references/33-doubao-cli-second-opinion.md)介绍扫码、备图和复核。参考片拆完再按需使用，默认关闭，不参与门禁。 |
| 创作与选镜（2.9.0）| [积木写作](references/34-copy-atomic-blocks.md)、[抖音原文还原](references/35-douyin-video-deconstruct.md)与[离线展厅](templates/video-components/showcase/index.html)，可手选 46 个组件和 157 张镜头卡或交给 AI 推荐。 |
| 本地助手只读授权 | [`local-cli-sandbox.mjs --probe`](references/36-local-cli-sandbox-readonly.md) |
| 需求校准、对标准入与增长复盘（低频按需） | [分册 37 与三份模板](references/37-demand-calibration-and-benchmark-gate.md) |
| 视频提取依赖体检（2.9.1，按需） | [分册 38 · 离线复检与可选画面文字识别](references/38-video-extraction-deps.md) |
| **视频出片门禁、只读推荐与深看飞轮（可选）** | 内置 `video-render-audio-qa` 出片硬门禁 SOP（[`references/27-video-render-audio-qa.md`](references/27-video-render-audio-qa.md)）、产品七拍 A/B-Roll 只读推荐与 L0 离线深看飞轮指南（[`references/28-video-flywheel-and-ab-roll-guide.md`](references/28-video-flywheel-and-ab-roll-guide.md)）及商业合规纯文本组件库 `templates/video-components/`（46 条 `v0.6.0` 组件 + 157 张 Apache-2.0 镜头卡索引，配 `director-cut-studio` 联动） |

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
├── references/               # 50 篇分册（每篇 ≤150 行，防长文截断）
├── templates/                # 工作台母版、知识库骨架、Bot 花名册、定时任务配方、合规视频组件库
├── scripts/                  # 环境探测、备份、巡检、发版门禁、生图能力探测
├── docs/images/              # README 配图
└── CHANGELOG.md              # 版本演进与兼容说明
```

---

## 第三方依赖与许可

本仓库**不包含**下列项目的代码，它们由你自行安装，各自遵守其原协议。

### 运行时必需

| 项目 | 用途 | 许可 |
|---|---|---|
| DeepSeek Harness | 基础运行环境（桌面端 / CLI） | 以官方发布为准 |
| [DS Bot](https://github.com/Fei-Craft/DS-Bot) ≥ **0.4.12** | 多 Bot 协作插件（基线 0.4.12） | 以官方仓库为准 |
| Node.js ≥ 22.19 | 脚本与工作台运行时 | MIT |
| Python 3.11 / 3.12 | 知识库工具链 | PSF |
| `obsidian-cli` 1.15.1 | 命令行操作 Obsidian | 随 Obsidian 提供 |

### 推荐搭配的技能 / 工具（选装）

| 项目 | 用途 | 许可 | 上游 |
|---|---|---|---|
| `obsidian-skills`（6 套自动装，`obsidian-headless` 因付费订阅已排除） | Obsidian 笔记、Bases、Canvas、CLI、正文提取与模板 | **MIT** | `obsidianmd/obsidian-skills` |
| `kelip-edit` | 口播 / 知识视频剪辑决策 | **MIT** | `skJack/kelip-edit` |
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
| `restic`（可选 CLI） | 本机自动备份（可选加密与异地副本） | **BSD-2-Clause** | `restic/restic` |

### 明确不打包（受限可选 Skill 经明确授权可从官方源协助装到本机）

本仓库**不包含**下列任何代码，`--all` / `--only` 也不会自动装：

- **付费 / 订阅类工具**：付费云同步与发布服务（如 `obsidian-headless`）、付费 CLI、按量计费 API 等——需要时请自行按官方方式开通并遵守其条款（不可授权代装）；
- **许可不允许再分发的技能**：`lieflat-less-ai-tone`（**CC BY-NC 4.0**，非商用须署名 `shiujan`；官方：`npx skills add larashero3-dotcom/lieflat-less-ai-tone`）与 `dbskill`（自定义条款，禁止再分发/打包；官方：`npx -y skills add dontbesilent2025/dbskill -g --all`）——本项目绝不打包、不转售；你在阅读许可并明确授权后，可由主 Bot 运行 `node <技能目录>/scripts/install-skills.mjs --install-restricted <名称或来源id> --user-authorized` 直接从官方上游装到你本机（详见 `references/16-skill-attachment-matrix.md`）。

> **不打包 ≠ 不推荐：这些可选 Skill 需经你明确授权并安装后，才能体验完整功能（与作者本机一致）；不装不影响底座搭建与日常使用。**

---

## XPAN MCP（可选增值服务）

> **它是本项目作者自己开发并运营的服务，不是第三方产品。**
> 本 Skill 的**其余功能全部免费**，不捆绑任何付费项；XPAN MCP 只是可选项，**不装也能把整套底座跑通**。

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

不需要。本 Skill 本身免费，全部功能不收费。模型可以走本地 CLI 或你自己的 API 额度；XPAN MCP 是可选项。
</details>

<details>
<summary><b>需要准备 NAS 或移动硬盘吗？</b></summary>

不需要。知识库、工作台和自动备份默认全部保存在本机目录里，一台普通电脑就能完整运行并做恢复演练；以后手头有了移动硬盘或网络存储，改一行路径就能多加一份异地副本。
</details>

<details>
<summary><b>Windows 能用吗？</b></summary>

能。脚本提供 `.ps1` 版本，工作台与知识库方案跨平台。注意路径避开 C 盘、别用中文目录。
</details>

<details>
<summary><b>为什么我装完和作者的机器功能不一样？</b></summary>

作者机器上还装了一些**不能随包分发**的技能（许可禁止再分发，或依赖私有工具）。**不打包 ≠ 不推荐：这些可选 Skill 需经你明确授权并安装后，才能体验完整功能（与作者本机一致）；不装不影响底座搭建与日常使用。**

本 Skill 对所有使用者功能一致，**不存在「付费版解锁」**。其中 `dbskill`、`lieflat-less-ai-tone` 可在阶段 3 或随时让主 Bot 说明许可并经你明确授权后，通过 `install-skills.mjs --install-restricted <名或来源> --user-authorized` 直接从官方上游装到你本机；其余按对应技能的官方渠道自行安装即可；真正影响成片输出的只有 `ffmpeg`、`yt-dlp`，以及你选的渲染路线（`hyperframes` 或 `remotion`）。
</details>

<details>
<summary><b>会不会把项目改乱？</b></summary>

所有脚本默认只读探测；写操作前先备份；删除类动作一律先确认。团队铁律里写明「删改前先读、移动前确认绝对路径」。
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
