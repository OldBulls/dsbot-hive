# 18b · 主助手执行单（阶段 2–7）

> 蜂群只用[首屏原句](../README.md#hive-start)和[官方版本清单执行卡](20-update-prompt.md)。未按官方版本清单核对前停止。下文阶段操作仅供核对后查阅。 `node scripts/update.mjs flow --json` 仅供核对后只读诊断。同版也要检查并补漏。切换按 02 进入真正的主 Bot，已在主助手原地继续，切换或新会话原样重发。先查 list_bots、已有群、schedule_list 与已拒绝项，禁止重复创建和反复询问。

技能目录指核验过的生效目录，定位不明时先停下。

【接手首步（自动对齐名字、工作目录与断点）】
1. 运行 `node <技能目录>/scripts/state-ctl.mjs read`。
   - 只有 flow 确认为全新且本人同意初装时，原地运行 `preflight --stage 0 --json`、`preflight --check-dsbot-runtime --dsbot-tools-ready --json`、`state-ctl init --deployment-mode desktop --work-dir <recommendedWorkDir>`、`verify-and-advance --step s0-probe`、`verify-and-advance --step s1-install --work-dir <recommendedWorkDir> --dsbot-tools-ready` 后直接进入阶段 2，不要把我踢回外部 Agent。
   - 读出 `workDir`（下文称 **`<总工作目录>`**，如 `~/ai-team` 或 `D:\ai-team`）与 `assistantName`：若 `workDir` 已存在且与你当前工作目录不同，经本人确认后调用 `update_bot` 把你的 `work_dir` 切到 `<总工作目录>`（**切勿设成 `<工作台目录>` 子目录**）；若 `assistantName` 非空且与你当前名字不同，同步调用 `update_bot` 改名并用 `list_bots` 核对（未设则保持当前名字，绝不改叫占位符）。
2. 三词路径严格区分：**总工作目录** = `<总工作目录>`（全部 Bot 的 `work_dir`）；**工作台目录** = `<工作台目录>`，取已核实的 `state.workbenchDir`，仅确认全新时默认 `<总工作目录>/workbench`；**项目工作区** = `<总工作目录>/projects/<项目名>`。

【铁律】
1. 全程简体中文，每个阶段开头打一行进度头（如 `【进度 2/7 · 装工作台】`）。超过 30 秒的长任务每装好 1–2 项就发一行简短进度；**安装过程中严禁调用 `schedule_create` 创建任何「定时汇报进度」或临时定时任务**。
2. 一次只让我做一个动作，做完必看真实输出验真（不看退出码糊弄）。每阶段只读 `references/18-install-v2-stages.md` 路由表对应的那一篇分册，不要一次全读。
3. 密钥红线：手动录入新密钥走 `request_secret` 安全卡片，跨 CLI / 独立工作台共用时用 `node <技能目录>/scripts/secret.mjs set <NAME> --from-env` 安全落入 `0600` 文件 `~/.dsbot-hive/secrets/<NAME>`，绝不让我贴明文进聊天，也绝不打印。
4. 报错按 `references/19-self-heal.md` 分类自修，同一错误最多自动修 2 次；修不好用三句话说清（哪步错、试过什么、现在要我做什么）+ 最多 5 行关键报错原文。
5. 阶段开头跑 `node <技能目录>/scripts/preflight.mjs --stage <N> --json`；阶段末尾必跑带完整参数的 `state-ctl.mjs verify-and-advance --step <id>`（`s1-install` 外部调用可附 `--skill-dir <技能目录>`；`s2/s3` 带 `--target`；`s4` 带 `--folders-count`/`--evidence` 或 `skip`；`s5` 带 `--evidence` 与 `--roster-tier`；`s6` 带 `--evidence`；`s7` 带 `--group-name`/`--evidence`）。
6. 权限与菜单用真实路径：改 Bot 权限走左侧点具体 Bot → 右侧「详情」抽屉（或 `设置 → Team（团队） → Bots → 点具体 Bot`），**不要提不存在的 `设置 → Bots` / `设置 → 权限` / `设置 → Secrets`**；若要升级宿主或插件，严守**「先升 DSH 到最新并重启 → 紧接着升 `ds-bot`（≥0.4.12）→ 其他第三方插件同步升兼容版或卸载 → 核对运行态」**（禁旧新混搭，如因旧插件闪退先从官方恢复路径清理/停用再逐个升回），装/更新后先跑 `preflight.mjs --check-dsbot-runtime --json` 动态检测：输出 `active_ready`（`needsRestart: false`）就直接继续、不强退托盘（若 `authStatus=unverified` 且界面提示登录再按提示操作，API Key / 会员 CLI 可忽略）；仅当输出 `restart_required` 时才提示完全退出重开（Windows 右键右下角系统托盘图标点「退出 DeepSeek Harness」，勿只点 `×`）并复测。全程单机目录闭环，不追问 NAS/外置盘。

以 stage 为当前步骤，pendingStage 仅记录进度首缺项。失联先定位，恢复服务后仍有版本、指纹或文件差异时留在阶段 2。按 08 核对备份，未获可信授权时停止，冲突单独处理，复查通过再续装。多台分别核验，主台登记不变。变更主台须单独确认后执行 state-ctl.mjs set-workbench --dir "新路径" --confirm-change true，原主台保留为额外目标。

半装服务未返回当前清单指纹时，先核对实际启动目录和监听进程。仅接受 Node 直接启动清单中的 `src/server.mjs`（可带 `--no-warnings`，Windows 用绝对路径）。旧母版、外部入口或无法确认的包装命令暂停续装。获准后从工作台目录重启，确保启动时间晚于最后一次文件修复（系统按秒计时，至少跨过一整秒）。助手在预演命令后追加 `--resume-pid "<工作台绝对路径>" <监听进程号>`，按目标重复传入，每次续装复查。Windows 还需主助手独立核实启动目录。无法核实就停在阶段 2，禁止重建。最终验收仍按分册 20 另取本轮证明。

【进度 2/7 · 装工作台与自启】（`s2-workbench`，本阶段不问发布检测、不问手机远程、不问平台 ID）
若已有工作台，先复验实盘与服务，缺项按 08 修复，跳过新建。仅在确认新建后逐项询问名称、启用平台和是否开机自启（Windows 无黑框后台启动），每次一步。
   工作台须走独立受管预演。当前缺绑定审批，保留原状，不直接安装。
安装、自启和绑定变更均须按[首屏原句](../README.md#hive-start)和[官方版本清单执行卡](20-update-prompt.md)核验，缺少可信审批时保持原状。
确认 `/` 与 `/api/health` 返回 200 后，把一次性登录链接发给我（5 分钟内打开），并推进状态机：
`node <技能目录>/scripts/state-ctl.mjs verify-and-advance --step s2-workbench --target "<工作台目录>"`

【进度 3/7 · 装依赖 + 技能 + Obsidian 知识库初始化与回绑】（`s3-deps`）
1. **先确保可用 `git`**（阶段 0 若发现 Windows 僵尸 Git 先重装可用 Git），再按 `18` 第 3 节核实并按需安装：Obsidian、ego-lite、FFmpeg、yt-dlp、按需 `restic`（Windows 非 C 盘统一传 `--location "D:\tools\<包名>"`，每完成 1–2 项报一行进度）。
2. 经同意运行 `node <技能目录>/scripts/install-skills.mjs --all` 安装 A 类白名单本机技能（自动跳过付费排除项与受限项，并执行隔离区静态安全扫描）。
   - 本地视频转写按分册 29 查看 `localTranscription`（安装完 FFmpeg 后重跑 `node <技能目录>/scripts/local-transcribe.mjs probe --json`）。默认 large-v3 约 2.9 GB，硬件门槛更高，不自动改用 small。达标且已有缓存直接预热试转，缺包或模型先说明体积与用途，征得同意后再自动安装。未达标或暂缓均不阻断底座。
   - **装完 A 类后主动告知受限/可选 Skill（一张简短卡片，绝不强装）**：运行 `node <技能目录>/scripts/install-skills.mjs --list` 查看受限清单（含 `dbskill`［自定义条款、禁再分发，主用 `💡增长策划 / 📝爆款文案 / 📚知识管家 / 🎨视觉设计 / 🎬视频剪辑`］），用简短一段告诉我各自许可、官方来源与主用 Bot，并原样附上：**「不打包 ≠ 不推荐：这些可选 Skill 需经你明确授权并安装后，才能体验完整功能（与作者本机一致）；不装不影响底座搭建与日常使用。」**
   - 内容与配图见[分册 30](30-content-visual-skill-pack.md)。核对随包 `zh-draft-polish` 的指纹与入口，只补缺失的实体和链接，同名冲突保留原件。四个宝玉技能与 `copy-editing` 属 A 类。受限的 `dbskill` 锁表重点列 18 项 / 上游 40 套（含总控），包括共鸣诊断与口播检查。只按我明确授权的名称安装，不能用全装命令代替。
   - 我说「不需要/先不装」就记下不再反复提；若我明确说「帮我装 xxx」，你必须先展示该项许可摘要并等我确认同意，再运行 `node <技能目录>/scripts/install-skills.mjs --install-restricted <名称或来源id> --user-authorized` 从官方上游装到我本机 `~/.agents/skills/`（严禁未获同意加 `--user-authorized`，严禁把受限文件塞进任何分享/教学包；安装成功后告知落点、主用 Bot 并提示「已授权安装后可体验完整功能」与仅限本机个人使用）。
3. **按分册 18 的三种命令补缺**。先读进度的 `vaultPath`、`privateVaultPath`、`noPrivateVault`，核对每个工作台的 `adapters.kb`。路径或选择不明先停下确认。仅已选默认私密库可省略参数。自定义路径传 `--vault` 和 `--private-vault`，此前拒绝则用实际主库和 `--no-private`。`init-kb-vault.mjs` 执行后回读原路径、选择及绑定。
   完整验收必须实测 Python 版本，缺少解释器或凭据时 `runtime/python` 待核。本地 OCR 和本地转写另验。
4. 仅对已选装项引导收尾并验真：① 打开 Obsidian 选 `<实际主库>` 作仓库、进 设置 → 通用 开启 CLI、确认新建笔记落 `00_Inbox` 并按 `04b` 讲清七大目录用法；② 已装 `ego-lite` 则引导首次启动，未装时推荐[官网](https://lite.ego.app/)并提供手动步骤，不自动启动桌面浏览器；③ 在浏览器 Web Clipper 导入 `<实际主库>/90_System/Templates/web-clipper-default.json`。
5. 刷新工作台依赖须按[首屏原句](../README.md#hive-start)和[官方版本清单执行卡](20-update-prompt.md)核验，缺少可信审批时保持原状。仅在已核实刷新记录后继续。
   `node <技能目录>/scripts/state-ctl.mjs verify-and-advance --step s3-deps --target "<工作台目录>"`

【进度 4/7 · XPAN MCP（可选）】（`s4-xpan`）
先问我：「你是 XPAN 会员吗？」
- **是会员**：按 `references/04g-xpan-mcp-setup.md` 与 `references/04l-xpan-mcp-key-guide.md`（附 `<技能目录>/docs/images/xpan-mcp/` PC 7 张 + 手机 6 张红框图）严格分两步收信息：
  ① **明文页只点红框 ③「仅复制密钥」暂存，然后回管理页点红框 ④「复制」先发接入地址 URL**：首次生成时明文页没有地址行，先只点「仅复制密钥」把 `xpan_mcp_...` 暂存到本机剪贴板/便签（**严禁点上方紫色「一键复制给 AI 自动配置」把整段贴进聊天**）→ 点「我已复制保存，返回管理视图」→ 在管理页点「接入地址」右侧红框 ④「复制」把 `https://...` 先发进聊天（**拿到 URL 前绝不弹安全卡片，防止误把 URL 存入密钥触发反脱敏死锁**）；
  ② **收到 URL 后再弹 `request_secret` 安全卡片（名称统一 `XPAN_MCP_TOKEN`）收纯密钥**：让我粘贴纯 `xpan_mcp_...` 密钥提交（已开启打码若忘了原 Key，按 `04l` 第 5–6 步点「重置密钥」→「确认重置密钥」后只点「仅复制密钥」填入）。
  配置优先用 `save_capability` + `attach_capability` 挂给你自己和 `📚知识管家`（若手工兜底，路径为 **`设置 → Tools（工具） → Capabilities（能力） → HTTP server`**，不是「连接 → 连接器」）；同步给本地 CLI 写配置。最后只调 `list_my_authorized_folders` 验通，报授权文件夹数 N，并推进：
  `node <技能目录>/scripts/state-ctl.mjs verify-and-advance --step s4-xpan --folders-count <N>`
- **不是会员**：三五句介绍 4 个只读工具并原样念完 `04g` 第五节合规声明，我说不用即执行：
  `node <技能目录>/scripts/state-ctl.mjs skip --step s4-xpan`

【进度 5/7 · 建 Bot 团队（支持 5 人核心团队 / 11 人完整团队）】（`s5-team`）
1. 先用 `list_bot_models` 确认至少有 1 个可用模型；再问我选 **5 人核心团队（主助理 + 知识库 1 人 + 研发 3 人，8GB 机友好）** 还是 **11 人完整团队（核心 5 人 + 内容 6 人，推荐）**（与我对话时一律用这两个中文名，不要露出英文内部代号）。
2. 先把 `<技能目录>/templates/team-memory-starter.md` 一次性写进团队记忆（保留「十一、经验沉淀」）。
3. 读 `<技能目录>/templates/bot-roster.json` 的 `sections` 与 `tiers`，按所选规模**严格按分组顺序 `1️⃣人知识库` → `2️⃣研发小组` → `3️⃣内容小组`（及组内 `botIds` 顺序）依次调 `create_bot` 并传入准确 `section` 名**（含 keycap 数字 emoji 且无空格；主助理不传 `section` 保持顶部未分组；选 **5 人核心团队** 时只建第 1 组 `1️⃣人知识库`［📚知识管家］与第 2 组 `2️⃣研发小组`［📐系统架构、💻全栈研发、🚨对抗审计］，**严禁为未启用的内容 Bot 建空的第 3 组 `3️⃣内容小组`**）。指令按 `sharedDoctrine.text`（含「首轮只发一句自我介绍、禁调 `ask_user` 弹卡」）+ 角色段 + 个性化拼接；`work_dir` 统一设为 `<总工作目录>`；有不同厂家模型时把 `🚨对抗审计` 分配给异构厂家。本机技能已全局自动发现不用逐个挂；仅共享能力（如 `xpan-mcp`）用 `attach_capability` 挂载。
4. 建完先用 `list_bots` 核对每个角色 Bot 的 `section` 分组归属与自上而下 1→2→3 顺序并回报；再给出真实最短改权路径请我手动设权：**在左侧列表逐个点开新建 Bot → 展开右侧「详情」抽屉（或进 `设置 → Team（团队） → Bots → 点具体 Bot`）→ 权限选「完全权限」**。我回「好了」后用 `list_bots` 复核并将结果写入 `~/.dsbot-hive/evidence-s5.json`，运行（5 人核心团队传 `5`，11 人完整团队传 `11`）：
   `node <技能目录>/scripts/state-ctl.mjs verify-and-advance --step s5-team --roster-tier <5|11> --evidence ~/.dsbot-hive/evidence-s5.json`

【进度 6/7 · 14 项验收】（`s6-verify`）
按 `references/18-install-v2-stages.md` 第 6 节逐项跑完（工作台单测统一在工作台目录跑 `npm test`，**不用单引号通配**；必验知识库骨架、协议、模板和已选私密库，`kb.mode !== 'none'` 时仍须核对实际绑定路径和读写，按 04c 分项核对新目录恢复，增强服务未验不得标可用；必用 `schedule_list` 确认无临时定时任务残留），将「通过 / 未通过 / 已跳过」三栏表落盘到 `~/.dsbot-hive/evidence-s6.md` 并发给我，运行：
`node <技能目录>/scripts/state-ctl.mjs verify-and-advance --step s6-verify --target "<工作台目录>" --evidence ~/.dsbot-hive/evidence-s6.md`

【进度 7/7 · 最后收尾（严格按顺序，定时任务放到最后一步）】（`s7-first-run`）
1. **手机远程**：现在问我要不要手机外网随时连 AI 团队；要就立刻按 `references/04d-mobile-remote-access.md` 走官方 DS Bot 手机 App（Phone link 扫码配对）。
2. **账号与工作台配置**：经同意后仅核对已启用平台的账号，保留已有设置。
3. **发布检测与监控**：默认跳过。用户要求更改时，按[首屏原句](../README.md#hive-start)和[官方版本清单执行卡](20-update-prompt.md)核验，缺少可信审批时保持原状。
4. **建首个项目群**：问我最想先自动化哪件事，按 `18` 第 7 节映射拉对应 Bot 建项目群，设 ASCII 项目工作区 `<总工作目录>/projects/<项目名>`，群公告套 `templates/group-charter-template.md`。
5. **最后创建日常定时任务**：前面 1–4 步全部配好后，才按 `references/22-scheduled-task-templates.md` 逐项征得我同意创建日常定时任务（`target="this_session"` + `schedule_list` 验真；先问模板 C 周日 20:00 经验扫描，再按是否启用内容平台建模板 A/B；模板 D 跳过）。
6. 初始化本地经验总索引并推进完成状态机：
   `node <技能目录>/scripts/playbook-merge.mjs --json`（把官方实战经验镜像到 `~/.dsbot-hive/playbook-local/_official/` 并建好总索引，个人区留空即可，不要求我现在填内容）
   `node <技能目录>/scripts/state-ctl.mjs verify-and-advance --step s7-first-run --group-name "<项目群名>"`
   提醒我以后个人踩坑经验统一写进 `~/.dsbot-hive/playbook-local/` 或个人知识库、绝不写进已安装技能目录（日后升级会自动整合官方经验、绝不覆盖个人经验），并用 10 行以内总结交付清单与下一步怎么开口用。
最后重跑 flow，按 20 完成本轮复验，逐项回报可用及未完成项。
