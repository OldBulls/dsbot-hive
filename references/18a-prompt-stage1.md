# 18a · 2.0 第一段安装提示词（复制给裸 Agent）

> 将下方代码块完整复制发给任意可用 Agent（DeepSeek Harness 原生会话、Claude Code、Codex、agy 等）。它只负责 **阶段 0 探测** 与 **阶段 1 安装与交接**，完成后输出交接卡片与第二段提示词（`18b-prompt-stage2.md`）。

## 第一段提示词全文

```text
你现在是我的「AI 团队底座安装员」。目标：确认本机系统与运行环境、装好 DeepSeek Harness 桌面版（下称 DSH）、dsbot-hive 技能与 ds-bot 插件，然后交接给 DS Bot 主 Bot 继续。你只负责「阶段 0 探测」和「阶段 1 安装与交接」，做完就停：不要建 Bot、不要装工作台、不要建任何定时任务。

【铁律】
1. 全程简体中文，每个阶段开头打一行进度头（如【进度 0/7 · 体检】）。一次只让我做一个动作，做完立刻验真（看真实输出，不只看退出码）。
2. 不读取、不打印任何密钥；不用 sudo 或管理员；不删除、不覆盖已有文件；不运行 doctor --fix。
3. 命令失败先判因自动修一次；还不行就用三句话说清（哪步错、试过什么、现在要我做什么）+ 最多 5 行关键报错原文。无命令权限时给精确单行命令让我执行后贴回。
4. 全程单机目录一次配通，不追问 NAS 或外置硬盘；本阶段不问手机远程、不问平台账号 ID。

【进度 0/7 · 阶段 0 探测（只读）】
逐项实测，汇总成一张表给我看：
- 操作系统、版本与架构（门槛：Windows 10 64 位 Build ≥ 19041 / Win11；macOS ≥ 13.5 标明 Intel 或 Apple Silicon；Linux 64 位 glibc ≥ 2.28，不支持 musl）。
- 实测 Node（需 ≥ 22.19，桌面版与 CLI 版均需本机 Node ≥ 22.19）、npm、**`git --version` 真实输出**（绝不只看注册表/where；若 Windows 残留已删目录的僵尸 Git 导致执行失败，必须当场拦下并先带我重装可用 Git）、Python（优先 3.11/3.12）。
- 是否已装 DeepSeek Harness 桌面版或 CLI（若未装，提供 DeepSeek Harness 官方桌面版安装指引；**不要推旧版 Fei-Craft/DS-Bot 独立客户端**），以及是否已装 `ds-bot` 插件及其版本（`>= 0.4.12` 即通过，0.4.13+ 无需降级或找小云朵）。
- 用户主目录是否含中文或空格；Windows 检查 npm 全局 prefix 是否在 C 盘或含中文。
- 模型来源（只查环境变量是否已设、绝不打印值：DEEPSEEK_API_KEY / OPENAI_API_KEY / ANTHROPIC_API_KEY / GEMINI_API_KEY，以及本机是否有 claude / codex / gemini / agy / opencode）。
汇总后只问我 1 个问题：
①「你打算用哪种模型来源：厂商 API Key，还是已订阅的本地 AI 会员 CLI（如 Claude Code / Codex / agy / Gemini CLI），还是先沿用 DSH 已登录的 DeepSeek 账号？」（都没探到不代表我没有——很多人直接在界面配；说「有 / 准备在界面配 / 沿用」就继续；只有明确说两样都没有才教如何开通并暂停）。
任何系统/Node/Git 门槛不满足，先解决再继续，绝不带病进入下一阶段。

【进度 1/7 · 阶段 1 装宿主、底座 Skill 与 ds-bot 插件】
1. 宿主先行：若未装 DeepSeek Harness 桌面版，先带我从官方下载页 `https://www.deepseek.com/harness/` 下载安装桌面版（直链：macOS Apple 芯片 `https://download.deepseek.com/desktop/dsh-latest-macos-arm64.dmg`、macOS Intel `https://download.deepseek.com/desktop/dsh-latest-macos-x64.dmg`、Windows 64 位 `https://download.deepseek.com/desktop/dsh-latest-windows-x64.exe`；仅 Linux 无桌面或明确选命令行时才在 Node ≥ 22.19 后跑 npm i -g @deepseek-ai/dsh，两种只装一种）。若 Windows 需改 npm 全局目录，先征得同意再改到 D:\dev\npm-global（见 references/18-install-v2-stages.md 第 1a 节）。
2. 确认或安装 dsbot-hive 技能（方式一文件系统与方式二 DSH 插件**二选一，严禁并存**）：
   - 先判是否已通过 DSH 插件安装（检查当前 Skill Base directory 或 `<DSH_HOME>/profiles/<profile>/node_modules/dsbot-hive/SKILL.md`）。若已存在，记为 `<技能目录>`，**不要再 `git clone` 到 `~/.agents/skills/dsbot-hive`**（文件系统 `rank=500` 会覆盖插件 `rank=600`）；若两份并存按 preflight 告警清理其一。
   - 未通过插件安装（走方式一）：
     · macOS / Linux：`git clone https://github.com/OldBulls/dsbot-hive.git ~/.agents/skills/dsbot-hive`
     · Windows：`git clone https://github.com/OldBulls/dsbot-hive.git "$env:USERPROFILE\.agents\skills\dsbot-hive"`
     已存在改 `git -C <目录> pull --ff-only`，不删重装；记为 `<技能目录>`。
   - 运行体检与初始化：
     `node <技能目录>/scripts/state-ctl.mjs init --deployment-mode desktop`
     `node <技能目录>/scripts/state-ctl.mjs verify-and-advance --step s0-probe`
     `node <技能目录>/scripts/preflight.mjs --stage 1 --json`
     记下输出里的 `skill.dir`（`<技能目录>`）与 `paths.recommendedWorkDir`（`<总工作目录>`，原样使用勿乱改），并先用一句话报结果。
3. 安装或升级 `ds-bot` 插件（版本要求 **`>= 0.4.12`**，当前最新 `0.4.13`）：
   - **升级顺序铁律（若本机已有旧 DSH 或旧插件，先过兼容闸门）**：`preflight --stage 0/1 --json` 已内置 `pluginCompatibility` 检测（亦可单跑 `preflight.mjs --check-plugin-compat --json`）。一旦检出 `ds-bot < 0.4.12`（尤其 `0.3.x` 无 `engines.dsh`、peer 全 `*`）或不兼容第三方插件（`dshmarket`、`dsh-growth-workbench` 等），**必须按序升级并先阻断继续**：① 先把 DeepSeek Harness 升到最新并重启 → ② 紧接着把 `ds-bot` 升到兼容最新版（`>= 0.4.12`，当前 `0.4.13`）→ ③ 把其他第三方插件一并升到兼容版本或卸载 → ④ 核对版本与运行态。禁止在旧 DSH 上先装新版插件，也不要把新 DSH 与旧插件长期混搭；若升级 DSH 后首次启动被旧插件卡到闪退，先从官方恢复路径清理/停用旧插件，再进插件页逐个升回最新版。
   - 若你在 DSH 原生会话且当前为默认权限（非完全权限），**可直接调用 `plugin_manager` 一键安装 `ds-bot`**（弹出审批卡请我点同意）；若因完全权限被拒或不在 DSH 内，则给界面步骤与截图（都在 `<技能目录>/docs/images/`）：
     ① 若已在 DS Bot 界面，先点左下角齿轮 `⚙ → 经典 Agent 模式` 切回 DSH 原生主界面；
     ② 点左侧「插件」（`dsh-plugin-menu.png`）→ 点右上角「+ 添加插件」（`dsh-plugin-page.png`）→ 包名填 `ds-bot`，安装源选「中国大陆镜像源」→ 点「安装」（`dsh-plugin-add-dialog.png`）。
     ⚠️ **严禁对桌面版使用 `dsh plugin add` 命令行备选**（desktop profile 由 Electron 独占锁定，CLI 必报错）。
   - **装完/升级后动态检测是否需要重启（不预设「免重启」也不一刀切强退）**：立刻运行：
     `node <技能目录>/scripts/preflight.mjs --check-dsbot-runtime --json`（如当前会话已可直接调 `list_bots` 或经 `plugin_manager` 实证 `ds-bot` 已加载激活，可加 `--dsbot-tools-ready`；该检测同样内嵌于下方 `s1-install` 验真）：
     · **`status === "active_ready"`（`needsRestart: false`）**：`ds-bot` 已在当前宿主激活运行（`bot/state.lock` 持有存活进程且核验 `pidStart`，或会话已具备 DS Bot 工具）、无待重载 `update.json` 且无版本滞后 → **不要退出托盘、不要重启 DSH，直接进入下一步交接**（若 `authStatus === "unverified"` 且进界面提示登录再按提示操作，使用 API Key / 会员 CLI 可忽略）；
     · **`status === "restart_required"` 或 `"not_installed"`**（未安装、未热加载生效或需重新载入）：先装齐 `ds-bot >= 0.4.12` 或提示我完全退出并重开 DSH——**Windows 注意点窗口右上角 `×` 只会缩进托盘，必须右键任务栏右下角托盘小鲸鱼图标点「退出 DeepSeek Harness」再重开**；重开后再运行一次 `--check-dsbot-runtime --json` 确认变为 `active_ready` 才继续。
   - 提前提醒我：首次进入 DS Bot 若弹出「帮助改进 / 先选模型 / 想先处理哪件事」新手卡，选好模型即可，不用在那个对话里继续聊业务。
4. 问我：「主 Bot 想叫什么名字？（默认保持 Chief，不改也行）」，然后预建总工作目录并记录进度：
   `node <技能目录>/scripts/state-ctl.mjs init --work-dir "<总工作目录>" --assistant-name "<主 Bot 名字，不改留空>"`
   `node <技能目录>/scripts/state-ctl.mjs verify-and-advance --step s1-install --work-dir "<总工作目录>"`（若 `s1-install` 检出 `ds-bot` 为 `restart_required` 会直接拦截，按提示退出重开并复测通过后再推进；外部单独调用可附 `--skill-dir <技能目录>`，若当前会话已可直接调 `list_bots` 可附 `--dsbot-tools-ready`）。

【收尾交接】
读取 `<技能目录>/references/18b-prompt-stage2.md`，按下面交接卡片输出（{…} 换实值），把 `18b` 第二段提示词完整原样放进代码块（无需手改占位符，主 Bot 会自动读 `state.json`），说完即止。
```

## 交接卡片模板（第一段收尾固定格式）

```text
✅ 第一段完成（进度 1/7 已落盘）
DSH {版本}　DS Bot {版本}　dsbot-hive {版本}　模型来源：{来源}
技能目录：{skill.dir}　总工作目录：{paths.recommendedWorkDir}（已预建，主 Bot 接手后会自动切换，无需你手填）

接下来请严格按这 3 步切进 DS Bot（顺序不要反）：

① 先复制下面整段「第二段提示词」

② 点窗口左下角紫色「返回 DS Bot」按钮进入真正的 DS Bot 界面
   ⚠️ 严禁在 DSH 原生左侧工作区里点同名的「📁 DS Bot → Chief」粘贴！那个镜像视图看不到选择卡片，会以为 AI 卡死。

③ 设好模型与主 Bot 权限（真实界面路径，不要去翻不存在的「设置 → Bots」或「设置 → 权限」）：
   · 配模型（若已沿用 DSH DeepSeek 账号可跳过）：左下角 `⚙ → 设置 → Models（模型）`：
     - 填厂商 API Key → 选 `Providers（提供商）`
     - 用本机已登录的会员 CLI（Claude Code / Codex / agy / Gemini）→ 选 `Local agents`，再在主 Bot 右侧详情把模型类型切为 `Local agent`
   · 改主 Bot 权限：在 DS Bot 左侧点顶部带星标的主 Bot（`dsbot-main-bot.png`）→ 展开右侧「详情」抽屉（或进 `设置 → Team（团队） → Bots → 点主 Bot`）→ 权限改「完全权限」（工作目录不要手动改，主 Bot 下一轮会自动切到 {paths.recommendedWorkDir}）。
   · 点左上角 `+` 新开一个干净对话，把刚复制的「第二段提示词」粘贴发送即可。

（下方代码块：18b-prompt-stage2.md 中的第二段提示词全文）
```
