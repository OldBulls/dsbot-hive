# 18 · 2.0 安装引导（唯一主线 · 阶段 0–7 路由表与细则）

首装先走原句核对与受管底座事务，编排器随同一清单落件。助手调用 install-skills.mjs --only skill-orchestrator 只复核，禁止补写。

> 蜂群只用[首屏原句](../README.md#hive-start)和[官方版本清单执行卡](20-update-prompt.md)。未按官方版本清单核对前停止。下文阶段操作仅供核对后查阅。 `node scripts/update.mjs flow --json` 仅供核对后只读诊断。 必需依赖与绑定先行，账号与任务另行授权。
> 所有阶段先跑 `node <技能目录>/scripts/preflight.mjs --stage <N> --json`，结束必跑带完整参数的 `state-ctl.mjs verify-and-advance --step <id>`。全程单机闭环，绝不把 NAS 或外置盘作前提；老版本用户升级走 `references/20-update-prompt.md`（含 `playbook-merge.mjs` 经验整合与 `upgrade-audit.mjs` 补装补引导体检）。

## 阶段路由表与前置链

| 阶段 | id | 执行者 | 前置要求 | 本阶段只读 |
|---|---|---|---|---|
| 0 探测 | `s0-probe` | 裸 Agent（或主 Bot 原地补跑） | 无 | `18a-prompt-stage1.md` |
| 1 装宿主与交接 | `s1-install` | 裸 Agent（或主 Bot 原地补跑） | `s0-probe` | `02`、本篇 1a 节 |
| 2 装工作台与自启 | `s2-workbench` | DS Bot 主 Bot | `s1-install` | 本篇第 2 节 |
| 3 装依赖 + 技能 + Obsidian 建库回绑 | `s3-deps` | DS Bot 主 Bot | `s2-workbench` | 本篇第 3 节、`04b`、`05`、`16` |
| 4 XPAN MCP（可选） | `s4-xpan` | DS Bot 主 Bot | `s3-deps` | `04g`、`04l` |
| 5 建 Bot 团队（5 人核心团队 / 11 人完整团队） | `s5-team` | DS Bot 主 Bot | `s2`、`s3`、`s4`（完成或跳过） | `14`、`16` |
| 6 验收（14 项） | `s6-verify` | DS Bot 主 Bot | `s5`、`s4`（完成或跳过） | 本篇第 6 节 |
| 7 收尾：手机远程 / 扫码登录取 ID / 检测 / 首群 / 定时任务 | `s7-first-run` | DS Bot 主 Bot | `s6`、`s4`（完成或跳过） | 本篇第 7 节、`04d`、`12`、`22` |

- 阶段仅 `s4-xpan` 允许跳过（`state-ctl.mjs skip --step s4-xpan`），其余阶段跳步报 `E-STAGE-ORDER`。独立可选项 obsidian-cli、cold-backup 按 `verify-and-advance --allow-skip-optional true` 记入 skippedOptionalSteps，受限技能和可选依赖按既有选择处理，不重复问、不阻塞。
- 主 Bot 可原地补阶段 0–1，先查进度和实盘。有产物无进度先定位，只有确认全新才初始化。裸 Agent 最多到阶段 1，按 02 交接。每次重查 list_bots、已有群和 schedule_list，仅获准后补缺。
- **三词路径统一**：**总工作目录**（`<总工作目录>`，如 `~/ai-team` / `D:\ai-team`，赋给全部 Bot 的 `work_dir`）、**工作台目录**（`<工作台目录>`，取已核实的 `state.workbenchDir`，仅确认全新时默认 `<总工作目录>/workbench`）、**项目工作区**（`<总工作目录>/projects/<项目名>`）。

## 第 1a 节 · 阶段 0/1 环境闸门（Git 实测 + npm 全局目录 + 双副本检查）

- `preflight --stage 0 --json` 实测 `git --version`（拦截 Windows 僵尸注册表 `E-GIT-MISSING`）、探测 `DSH_HOME`/`DS_BOT_HOME`/`%APPDATA%`/`profiles/desktop`，并检测双副本并存（`W-SKILL-DUAL`：文件系统 `rank=500` 会覆盖插件 `rank=600`，按提示清理其一）。`<技能目录>` 为 `~/.agents/skills/dsbot-hive` 或 DSH 插件目录 `<DSH_HOME>/profiles/<profile>/node_modules/dsbot-hive`（以 `preflight --stage 1 --json` 的 `skill.dir` 为准，`state-ctl.mjs` 也支持 `--skill-dir <路径>` 显式指定）。
- **`ds-bot` 安装/更新后动态生效检测（不预设免重启，也不一刀切强退）**：运行 `node <技能目录>/scripts/preflight.mjs --check-dsbot-runtime --json` 与 `--check-plugin-compat --json`（均内嵌于 `state-ctl.mjs verify-and-advance --step s1-install`），依据 `dsh.profile.bundles` 启用态、`bot/state.lock` 存活 PID + `pidStart` 内核身份、`bot/update.json` 待重载标记与 `bot/state.json.lastSeenVersion` 版本比对（以及可选 `--dsbot-tools-ready`）输出两分支：① `active_ready`（`needsRestart: false`）→ 直接继续下一阶段，**无需退出托盘、无需重启**（若 `authStatus=unverified` 且界面提示登录再按提示操作，API Key / 会员 CLI 可忽略）；② `restart_required` / `not_installed` → 阻断推进并提示安装或完全退出（Windows 必须右键右下角系统托盘图标点「退出 DeepSeek Harness」，勿只点 `×`）重开 DSH 后复测至 `active_ready`。
- Windows `prefixOnSystemDrive` / `prefixHasNonAscii` 或 macOS/Linux `EACCES` 时，先说明改什么/为什么/怎么撤销并获同意再改（`state-ctl.mjs record-env-change`）：Windows `npm config set prefix "D:\dev\npm-global"` + `cache "D:\dev\cache\npm"` 并加用户 `Path`；macOS/Linux 设 `~/.npm-global`。

## 第 2 节 · 装工作台与无黑框开机自启（本阶段不问发布检测、不问手机远程）

1. 已有工作台先核验，故障先修复，不重装。**仅确认新建时每次问一项**：工作台名称（默认「我的工作台」）、启用平台（多选）、是否开启开机自启（默认推荐开）。
   工作台须走独立受管预演。当前缺绑定审批，保留原状，不直接安装。
   - 工作台安装、自启变更和知识库回绑均须按[首屏原句](../README.md#hive-start)和[官方版本清单执行卡](20-update-prompt.md)核验，缺少可信审批时保持原状。
     - 查询：`node <技能目录>/scripts/install-workbench.mjs --status --target "<工作台目录>"`
   - Windows 自启采用 `wscript.exe //B //Nologo start-workbench.vbs` → `cmd.exe /d /c start-workbench.cmd` + `node --no-warnings` 日志重定向，**无黑框弹窗、不触发 AutoRun**。
   - **全 CLI 通用密钥文件**：自动写 `~/.dsbot-hive/secrets/WORKBENCH_BOT_TOKEN`（`0600`），默认 `--json`/文本零明文输出。
   - **安全卸载**：`node <技能目录>/scripts/uninstall-workbench.mjs --target "<工作台目录>" --yes`（注销自启 → 停服 → 改名保数据 → 清 `workbenchDir`）。

## 第 3 节 · 装依赖 + 技能 + Obsidian 知识库初始化与回绑

> **执行纪律**：① **先确认 Git 可用再装本机技能**；② Windows 双盘机统一装到非系统盘（如 `winget install --location "D:\tools\<包名>" --silent`）；③ **每完成 1–2 个大项发一行简短进度，严禁用 `schedule_create` 建进度汇报定时任务**。

| 依赖 | 检测 | macOS | Windows（非 C 盘传 `--location`） | Linux | 跳过影响 |
|---|---|---|---|---|---|
| Git | `git --version` | `xcode-select --install` | `winget install -e --id Git.Git --location D:\tools\Git` | `apt/dnf install git` | 无法拉取本机技能 |
| Python | `python3 --version` | 64 位 3.11 或 3.12 优先 | `py -3.11 --version` 或核对实际解释器 | 同 macOS | 笔记文件可先用，完整验收保留待核。本地 OCR、转写另验 |
| Obsidian | 应用 / CLI | `brew install --cask obsidian` | `winget install -e --id Obsidian.Obsidian --location D:\tools\Obsidian` | `.deb`/AppImage | 降级纯文件读写 |
| Obsidian CLI | `obsidian version` | Obsidian 设置 → 通用开启 | 同左（`Obsidian.com`） | 同左 | 知识管家无 CLI 查询 |
| ego-lite | `ego-browser --version` | 官网 `.dmg`（`/Applications/ego lite.app`） | `winget install -e --id CitroLabs.EgoLite --location D:\tools\EgoLite` + 首启引导 | 暂不支持（走 `manual`） | 无法自动登录取 ID/深查 |
| FFmpeg | `ffprobe -version` | `brew install ffmpeg` | `winget install -e --id Gyan.FFmpeg --location D:\tools\FFmpeg` | `apt/dnf install ffmpeg` | 视频规格检查黄灯 |
| yt-dlp | `yt-dlp --version` | `brew install yt-dlp` | `winget install -e --id yt-dlp.yt-dlp --location D:\tools\yt-dlp` | `pipx install yt-dlp` | 无字幕/竞品抽取 |
| 随包编排 | skillOrchestrator 体检 | 随受管底座一次落件，缺件保留现场 | 同左 | 同左 | 外部依赖单列，未挂载不代办 |
| 随包中文审校 | `upgrade-audit.mjs --json` 中的 `zhDraftPolish` | 新装或升级缺实体或链接时执行 `node <技能目录>/scripts/install-skills.mjs --only zh-draft-polish` | 同左 | 同左 | 见[分册 30](30-content-visual-skill-pack.md)，冲突不覆盖 |
| 本机技能 | `install-skills.mjs --list` | `node <技能目录>/scripts/install-skills.mjs --all` | 同左（先确保 Git 可用） | 同左 | 对应 Bot 能力降级 |
| 受限可选 Skill（按需授权） | `install-skills.mjs --list` | 装完 A 类后主动告知 `dbskill` 许可与主用 Bot；用户明确同意后运行 `node <技能目录>/scripts/install-skills.mjs --install-restricted <名或来源> --user-authorized` | 同左（仅装本机，绝不随包分发） | 同左 | **不打包 ≠ 不推荐：这些可选 Skill 需经你明确授权并安装后，才能体验完整功能（与作者本机一致）；不装不影响底座搭建与日常使用。** |
| `restic`（可选） | `restic version` | `brew install restic` | `winget install -e --id restic.restic --location D:\tools\restic` | `apt/dnf install restic` | 按 04c 分范围备份 |

**必做收尾三连（缺一不可）**：
1. **先读原选择，按需补库。** 读取 `DSBOT_HIVE_STATE_FILE` 指向的进度文件（默认 `~/.dsbot-hive/state.json`），核对 `vaultPath`、`privateVaultPath`、`noPrivateVault`。逐目标比对 `user/workbench.json` 的 `adapters.kb.mode`、`adapters.kb.vaultDir` 与旧字段 `kb.mode`、`kb.vault_dir`。路径用已核实的绝对路径，私密库独立存放，工作台只绑定主库。
   - 续装时记录缺失、原路径不可达、选择冲突、使用其他引擎或多目标绑定不同，先停下核实。仅新装可经确认选默认主库 `<总工作目录>/kb`。未记录私密库选择时先问，不能默认同意。已完整则跳过写入。
   - 先按 04c 备份。以下仅补知识库骨架，按原选择执行一条，禁止 `--force`。工作台绑定另行核验。
   - 已确认使用默认私密库 `<实际主库>_Private` 时才可省略私密库参数。
   `node "<技能目录>/scripts/init-kb-vault.mjs" --vault "<实际主库>" --state-file "<实际进度文件>" --json`
   - 已选自定义私密库时，主库与私密库都沿用登记的实际路径。
   `node "<技能目录>/scripts/init-kb-vault.mjs" --vault "<实际主库>" --private-vault "<实际私密库>" --state-file "<实际进度文件>" --json`
   - 已拒绝私密库（`noPrivateVault=true`），保留原主库，禁止新建或删除私密库。
   `node "<技能目录>/scripts/init-kb-vault.mjs" --vault "<实际主库>" --no-private --state-file "<实际进度文件>" --json`
   - 核对 `stateUpdated` 及进度文件中的路径和选择。检查 7+1 骨架、协议、模板与已选私密库。回读工作台配置，获准刷新后再核验实际读写。任何一项缺证都保留待核。
2. **仅对选装项引导首启与模板导入**：① 打开 Obsidian 选择 `<实际主库>` 作仓库 → 设置 → 通用开启 CLI → 确认新建笔记落 `00_Inbox` → 按 `04b` 讲一遍七大目录用法；② 已装 `ego-lite` 则引导首次启动，未装时推荐[官网](https://lite.ego.app/)并提供手动步骤，不自动启动桌面浏览器；③ 在浏览器 Web Clipper 扩展导入 `90_System/Templates/web-clipper-default.json`。
3. **工作台依赖刷新**：按[首屏原句](../README.md#hive-start)和[官方版本清单执行卡](20-update-prompt.md)核验，缺少可信审批时保持原状。缺少刷新记录不得推进。
   独立备份可选 `~/.dsbot-hive/backups/`（Windows `<总工作目录>\backups\`），按 04c 分项验证，宿主备份不代表笔记可恢复，不追问 NAS/外置盘。

## 第 6 节 · 阶段 6 验收清单（14 项）

| # | 检查项 | 证据（跨平台命令） |
|---|---|---|
| 1 | DS Bot 版本 **≥ `0.4.12`** | 设置 → `About DS Bot（关于 DS Bot）` 或 `preflight --stage 0 --json` |
| 2 | 技能目录存在且无双副本冲突，`runtime/python` 有实测版本凭据，缺失时不得完成升级 | 实际解释器 `--version` 输出及 `node <技能目录>/scripts/preflight.mjs --stage 1 --json`（核对 `skill.dir` 与 `dualCopy=false`） |
| 3 | `state.json` 记录 `s0`–`s5` 已完成（`s4` 完成或跳过） | `node <技能目录>/scripts/state-ctl.mjs read` |
| 4 | 工作台 `GET /api/health` 200，`installed.json.schema === 2` | 接口输出与文件 |
| 5 | 浏览器打开工作台，导航全中文无英文枚举 | 截图核验 |
| 6 | **核对骨架、协议、模板与已选私密库。工作台需 `kb.mode !== 'none'`，再验证绑定路径与实际读写** | `install-workbench.mjs --status --target "<工作台目录>"` 与 `<实际主库>/00. 顶层：索引与导航.md` |
| 7 | 全部 Bot 在列（5 人核心团队 ≥5 / 11 人完整团队 ≥11）、工作区均为 `<总工作目录>`、已按职责核对权限，且角色 Bot 分组与自上而下顺序符合 `bot-roster.json`（`1️⃣人知识库` → `2️⃣研发小组` → `3️⃣内容小组`，主助理不分组，5 人核心团队只建第 1、2 组、无空的第 3 组 `3️⃣内容小组`） | `list_bots` + 用户确认 |
| 8 | 必需的 Node ≥ 22.19、Git 已实测，Obsidian/ego-lite/FFmpeg/yt-dlp 按需验证并登记未启用项 | 命令输出 |
| 9 | XPAN 会员列出授权目录，或非会员已登记跳过 | 工具返回 / `state.json` |
| 10 | 工作台目录运行跨平台单测 `npm test` 全绿（**勿用单引号通配**） | 命令输出 |
| 11 | 若启用开机自启：停手动进程经自启拉起（Windows 无黑框），`/api/system/capabilities` 正常 | 接口 JSON |
| 12 | 卸载演练（仅测试环境跑，真实学员跳过）：`uninstall-workbench.mjs --yes` | 命令输出 |
| 13 | 按 04c 在新目录演练恢复，逐项核对主库、私密库、进度、工作台。宿主脚本只验证宿主 | 列已恢复、未选及失败项，漏验不得标完成 |
| 14 | 全程未残留临时/进度汇报类定时任务 | `schedule_list` 输出确认干净 |

## 第 7 节 · 最后阶段（严格按序：手机远程 → 扫码登录取 ID → 可选检测 → 首群 → 定时任务）

1. **手机远程（现问现配）**：问要不要在手机上随时连 AI 团队；要就按 `references/04d-mobile-remote-access.md` 走官方 DS Bot 手机 App（Phone link 扫码配对）。
2. **账号与工作台配置**：经同意后仅核对已启用平台的账号，保留已有设置。
3. **发布检测与监控**：默认跳过。用户要求更改时，按[首屏原句](../README.md#hive-start)和[官方版本清单执行卡](20-update-prompt.md)核验，缺少可信审批时保持原状。
4. **建首个项目群**：按目标拉对应 Bot（自媒体：增长/文案/视觉/剪辑/社媒；知乎仅限选题；公众号：文案/视觉/增长/社媒；知识库：知识管家；写代码：架构/研发/审计；设计：视觉/研发/文案），设 ASCII 项目工作区 `<总工作目录>/projects/<项目名>`，群公告套 `templates/group-charter-template.md`。
5. **最后创建日常定时任务并初始化本地经验索引（`references/22-scheduled-task-templates.md`）**：前面全部就绪后按 `22` 查重，仅创建本人同意且尚缺的任务（统一 `schedule_create` + `target="this_session"` + `schedule_list` 验真；先问模板 C 周日 20:00 经验扫描，再按是否启用内容平台建模板 A/B，**未启用内容平台时不建内容定时任务**；模板 D 仅作者侧跳过）；运行一次 `node <技能目录>/scripts/playbook-merge.mjs --json` 初始化 `~/.dsbot-hive/playbook-local/_official/` 与总索引（个人区留空即可）；最后跑 `state-ctl.mjs verify-and-advance --step s7-first-run --group-name "<项目群名>"`。
