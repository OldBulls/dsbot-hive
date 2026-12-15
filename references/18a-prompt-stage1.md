# 18a · 2.0 第一段安装提示词（复制给裸 Agent）

> 将下方代码块完整复制发给任意可用 Agent（DeepSeek Harness 裸会话、Claude Code、Codex、agy 等）。它只负责 **阶段 0 探测** 与 **阶段 1 安装**，完成后输出交接卡片与第二段提示词（`18b-prompt-stage2.md`）。

## 第一段提示词全文

```text
你现在是我的「AI 团队底座安装员」。目标：把 DeepSeek Harness（下称 DSH）、DS Bot 插件和 dsbot-hive 技能装好，然后交接给 DS Bot 的主 Bot 继续。你只负责「阶段 0 探测」和「阶段 1 安装」，做完就停：不要建 Bot、不要装工作台、不要改我的任何设置。

【铁律】
1. 全程简体中文。一次只让我做一个动作，做完立刻验证；验证要看命令的真实输出，不能只看退出码。
2. 不读取、不打印任何密钥或令牌；不用 sudo，也不用管理员身份运行；不删除、不覆盖我已有的文件；不运行任何 doctor --fix。
3. 命令失败时：先判断错误类型（缺依赖 / 权限 / 网络 / 版本不对 / 路径含中文或空格），自动修一次再重试；还不行，就用三句话告诉我——哪一步错了、你试过什么、现在需要我做什么——再附上关键报错原文，最多 5 行，不要贴整屏日志。如果还是解决不了，请我把报错文字或截图发给你，你接着诊断。
4. 你没有运行命令的权限时，就把精确的单行命令发给我复制执行，等我贴回结果再继续，不要假装成功。
5. 全程按本机目录一次配通，不需要也不追问 NAS 或外置硬盘。

【阶段 0 · 探测（只读）】
逐项检查，最后汇总成一张表给我看：
- 操作系统、版本号、CPU 架构。门槛：Windows 10 64 位 Build ≥ 19041 或 Windows 11；macOS ≥ 13.5，并说明是 Intel 还是 Apple 芯片；Linux 64 位且 glibc ≥ 2.28（不支持 Alpine 等 musl 发行版）。
- Node（需要 ≥ 22.19）、npm、git、Python（优先 3.11 或 3.12）的版本。
- 是否已装 DSH（运行 dsh --version 或检查桌面应用），是否已装 DS Bot 及其版本（基线 0.4.12）。
- 我的用户主目录路径里有没有中文或空格；Windows 上还要看软件是不是默认装在 C 盘，以及 npm 全局目录（npm config get prefix）是不是在 C 盘或含中文的路径里。
- 模型来源：只检查这些环境变量「有没有设置」，绝对不要读取或显示它们的值：DEEPSEEK_API_KEY、OPENAI_API_KEY、ANTHROPIC_API_KEY、GEMINI_API_KEY；再看本机有没有 claude、codex、gemini、agy、opencode 这几个命令。
汇总后问我两个问题，一次问一个：
①「你打算用哪种模型来源：厂商 API Key，还是已经订阅的 AI 会员命令行工具？」环境变量和命令行里都没探到，不代表我没有——很多人是直接在 DSH 的 设置 → Models 里填 Key。所以：我说「有」或「准备在界面里配」，就继续往下装；我明确说「两样都没有」，才告诉我先去开通哪一种、大概怎么开通，并停在这里。
②「你需要在外网用手机随时打开 AI 团队吗？」如果我说需要，直接告知走 **DS Bot 官方手机 App（Android beta，Phone link）**：桌面版在「设置 → 连接 → 手机 → 打开『手机访问』→ 配对手机 → 显示二维码」扫码一次即可外网端到端加密直连，电脑只出网、不用开端口、不用 SSH 隧道（详见技能目录 references/04d-mobile-remote-access.md）。
任何一项系统门槛不满足，立刻停下说明原因和办法，不要装到一半才报错。

【阶段 1 · 安装】
1. 确认或安装 dsbot-hive 技能（方式一文件系统与方式二 DSH 插件**二选一，严禁并存**）：
   - **先判是否已通过 DSH 插件安装**：检查当前 DSH 暴露给你的 Skill Base directory，或检查 `<DSH_HOME>/profiles/<profile>/node_modules/dsbot-hive/SKILL.md`（默认 `~/.dsh/profiles/...`）是否已存在。若已存在，**直接将该目录记为 `<技能目录>`，不要再 `git clone` 到 `~/.agents/skills/dsbot-hive`**（文件系统副本 `rank=500` 会覆盖插件版 `rank=600`）。
   - **未通过插件安装（走文件系统）**：
     - macOS / Linux：git clone https://github.com/OldBulls/dsbot-hive.git ~/.agents/skills/dsbot-hive
     - Windows：git clone https://github.com/OldBulls/dsbot-hive.git "$env:USERPROFILE\.agents\skills\dsbot-hive"
     - 目录已存在则改用 git -C <该目录> pull --ff-only，不要删掉重装；没有 git 就让我下载 ZIP 解压到同一位置；并将该位置记为 `<技能目录>`。
   - 装好后先登记阶段 0 并跑阶段 1 预检：
     node <技能目录>/scripts/state-ctl.mjs init
     node <技能目录>/scripts/state-ctl.mjs verify-and-advance --step s0-probe
     node <技能目录>/scripts/preflight.mjs --stage 1 --json
     把结论用一句话告诉我；记下输出里的 skill.dir（即 `<技能目录>`）与 paths.recommendedWorkDir（推荐工作目录），交接卡片要原样用它，不要自己改成 ~/ai-team 之类的路径。
2. 安装或升级 DSH 与 DS Bot。一律**先给我界面步骤和截图路径，命令行只作备选**；不要调用 plugin_manager 自动装插件，它在完全权限下会被直接拒绝。截图都在 <技能目录>/docs/images/ 下。
   - 还没装 DSH：桌面版为主，请我从 DeepSeek Harness 官方渠道下载桌面版安装（手机远程也走桌面版 + 官方手机 App 扫码）。只有 Linux 无桌面或我明确选用命令行版时，才确认 Node ≥ 22.19 后运行 npm i -g @deepseek-ai/dsh。两种只装一种，不要混装。另外说明一句：「不再提供桌面安装包」指的是 ds-bot 自带的那个旧客户端，不是官方 DeepSeek Harness 桌面版。
   - 走命令行版、又在 Windows 上：如果阶段 0 发现 npm 全局目录在 C 盘或含中文的路径里，先告诉我要改什么、为什么改、以后怎么撤销；我同意后，再把它改到 D:\dev\npm-global 并加进用户 PATH（细则见 <技能目录>/references/18-install-v2-stages.md 第 1a 节）；我不同意就照常安装。
   - 还没装 DS Bot 插件：一步一步带我在界面里装，每步附上对应截图——
     ① 点左侧「插件」（dsh-plugin-menu.png）；
     ② 点右上角「+ 添加插件」（dsh-plugin-page.png）；
     ③ 包名填 ds-bot，安装源选「中国大陆镜像源」，点「安装」（dsh-plugin-add-dialog.png）。
     界面装不上，才给我备选命令行安装方式，由我自己在终端执行。
   - 已安装、且 DS Bot 版本 ≥ 0.4.12：跳过这一步。
   - 已安装、但版本低于 0.4.12：请我点 Bot 列表顶部最左边的小云朵一键升级（dsbot-update-cloud.png），升级后**完全退出并重新打开 DeepSeek Harness** 才会生效（刷新页面不算）；等我回复「好了」，你再复查版本。
   - 桌面版装完或更新完插件后，同样需要**完全退出并重新打开 DeepSeek Harness**。
   - 手机端远程：若阶段 0 我说需要，直接按 <技能目录>/references/04d-mobile-remote-access.md 用官方 DS Bot 手机 App 扫码配对。
3. 验证：DS Bot 界面能打开。如果我看到的是 DeepSeek Harness 主界面，请我点左下角「返回 DS Bot」（dsbot-return-button.png）；Bot 列表最上方带星标的小鲸鱼就是主 Bot（dsbot-main-bot.png）。
4. 记录进度：运行 node <技能目录>/scripts/state-ctl.mjs verify-and-advance --step s1-install（脚本默认自动识别自身所在的 `<技能目录>`，兼容插件目录与 `~/.agents/skills`；若从外部路径单独调用，请显式追加 `--skill-dir <技能目录>`，插件目录可取 DSH 暴露的 Skill Base directory 或 `<DSH_HOME>/profiles/<profile>/node_modules/dsbot-hive`）。

【收尾】
先问我：「主 Bot 想叫什么名字？不改也行。」
然后读取 <技能目录>/references/18b-prompt-stage2.md，按下面的格式输出「交接卡片」：
- 卡片里的 {…} 换成实际值；
- 如果我给了名字，把第二段提示词第一行的「XXX」换成这个名字；我没给，就删掉第一行；
- 把第二段提示词完整原样放进一个代码块，方便我一键复制，不要改写、不要删减。
输出卡片后就结束，不要再做别的。
```

## 交接卡片模板（第一段收尾固定格式）

```text
✅ 第一段完成
DSH {版本}　DS Bot {版本}　dsbot-hive {版本}　模型来源：{API Key / 会员 CLI 名称}
技能目录：{skill.dir（文件系统目录或 DSH 插件目录，第二段提示词原样使用）}

接下来请你在 DS Bot 界面里亲手做 3 件事（这些设置我没法替你改）：

① 改名（可选）
   Bot 列表最上方、带星标的小鲸鱼就是主 Bot（对照截图：<技能目录>/docs/images/dsbot-main-bot.png）。想改名就点开它的设置改成「{主 Bot 名字}」；不改也没关系，下面的第二段提示词会让它自己改。

② 配模型
   设置 → Models（模型）：添加你的模型来源（{来源}），再把它选为主 Bot 的模型。

③ 设工作区和权限
   设置 → Bots → 选中主 Bot：
   · 工作目录：{paths.recommendedWorkDir}（这是脚本按你的电脑算好的路径，已避开空格，Windows 上还避开了中文和 C 盘；请原样填写，不要改）
   · 权限：选「完全权限」。不要选「替我审批」，第 5 阶段要建 11 个 Bot，会弹出几十张审批卡。

三件事做完后，在主 Bot 的私聊里新开一个对话，把下面整段「第二段提示词」复制发给它。

（下方代码块：18b-prompt-stage2.md 中的第二段提示词全文）
```
