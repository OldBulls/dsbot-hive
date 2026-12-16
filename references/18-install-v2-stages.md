# 18 · 2.0 安装引导（唯一主线 · 阶段 0–7 路由表与细则）

> **唯一安装顺序**：先宿主（DeepSeek Harness 桌面版 + Node ≥ 22.19 + 可用 Git）→ 装 `dsbot-hive`（文件系统或 DSH 插件二选一）→ 装 `ds-bot` 插件 → 进 DS Bot 主 Bot → 阶段 0–7（**依赖/技能/Obsidian 骨架与工作台回绑先全部装齐，账号扫码登录、手机远程、发布自动检测与所有 Bot 定时任务全部放到最后阶段 7**）。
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

- 仅 `s4-xpan` 允许跳过：`node <技能目录>/scripts/state-ctl.mjs skip --step s4-xpan`。其余跳步被 `preflight` 以 `E-STAGE-ORDER` 拦下。
- **已在 DS Bot 主 Bot 内直接起步的合流**：若已在 DS Bot 主 Bot 对话中但 `~/.dsbot-hive/state.json` 未初始化，主 Bot 直接原地运行 `state-ctl init` → `s0-probe` → `s1-install` 后无缝进入阶段 2，无需退回裸 Agent。
- **三词路径统一**：**总工作目录**（`<总工作目录>`，如 `~/ai-team` / `D:\ai-team`，赋给全部 Bot 的 `work_dir`）、**工作台目录**（`<总工作目录>/workbench`）、**项目工作区**（`<总工作目录>/projects/<项目名>`）。

## 第 1a 节 · 阶段 0/1 环境闸门（Git 实测 + npm 全局目录 + 双副本检查）

- `preflight --stage 0 --json` 实测 `git --version`（拦截 Windows 僵尸注册表 `E-GIT-MISSING`）、探测 `DSH_HOME`/`DS_BOT_HOME`/`%APPDATA%`/`profiles/desktop`，并检测双副本并存（`W-SKILL-DUAL`：文件系统 `rank=500` 会覆盖插件 `rank=600`，按提示清理其一）。`<技能目录>` 为 `~/.agents/skills/dsbot-hive` 或 DSH 插件目录 `<DSH_HOME>/profiles/<profile>/node_modules/dsbot-hive`（以 `preflight --stage 1 --json` 的 `skill.dir` 为准，`state-ctl.mjs` 也支持 `--skill-dir <路径>` 显式指定）。
- **`ds-bot` 安装/更新后动态生效检测（不预设免重启，也不一刀切强退）**：运行 `node <技能目录>/scripts/preflight.mjs --check-dsbot-runtime --json` 与 `--check-plugin-compat --json`（均内嵌于 `state-ctl.mjs verify-and-advance --step s1-install`），依据 `dsh.profile.bundles` 启用态、`bot/state.lock` 存活 PID + `pidStart` 内核身份、`bot/update.json` 待重载标记与 `bot/state.json.lastSeenVersion` 版本比对（以及可选 `--dsbot-tools-ready`）输出两分支：① `active_ready`（`needsRestart: false`）→ 直接继续下一阶段，**无需退出托盘、无需重启**（若 `authStatus=unverified` 且界面提示登录再按提示操作，API Key / 会员 CLI 可忽略）；② `restart_required` / `not_installed` → 阻断推进并提示安装或完全退出（Windows 必须右键右下角系统托盘图标点「退出 DeepSeek Harness」，勿只点 `×`）重开 DSH 后复测至 `active_ready`。
- Windows `prefixOnSystemDrive` / `prefixHasNonAscii` 或 macOS/Linux `EACCES` 时，先说明改什么/为什么/怎么撤销并获同意再改（`state-ctl.mjs record-env-change`）：Windows `npm config set prefix "D:\dev\npm-global"` + `cache "D:\dev\cache\npm"` 并加用户 `Path`；macOS/Linux 设 `~/.npm-global`。

## 第 2 节 · 装工作台与无黑框开机自启（本阶段不问发布检测、不问手机远程）

1. **一张卡片一次问清三件事**：工作台名称（默认「我的工作台」）、启用平台（多选）、是否开启开机自启（默认推荐开）。随后直接运行：
   `node <技能目录>/scripts/install-workbench.mjs --dest <总工作目录>/workbench --brand "<名称>" --platforms <逗号平台> [--autostart]`
   - 若装完后再开/关自启，直接调独立 CLI，**严禁手写脚本**：
     - 开启：`node <技能目录>/scripts/install-workbench.mjs --enable-autostart --target <总工作目录>/workbench`
     - 关闭：`node <技能目录>/scripts/install-workbench.mjs --disable-autostart --target <总工作目录>/workbench`
     - 查询：`node <技能目录>/scripts/install-workbench.mjs --status --target <总工作目录>/workbench`
   - Windows 自启采用 `wscript.exe //B //Nologo start-workbench.vbs` → `cmd.exe /d /c start-workbench.cmd` + `node --no-warnings` 日志重定向，**无黑框弹窗、不触发 AutoRun**。
   - **全 CLI 通用密钥文件**：自动写 `~/.dsbot-hive/secrets/WORKBENCH_BOT_TOKEN`（`0600`），默认 `--json`/文本零明文输出。
   - **安全卸载**：`node <技能目录>/scripts/uninstall-workbench.mjs --target <工作台目录> --yes`（注销自启 → 停服 → 改名保数据 → 清 `workbenchDir`）。

## 第 3 节 · 装依赖 + 技能 + Obsidian 知识库初始化与回绑

> **执行纪律**：① **先确认 Git 可用再装本机技能**；② Windows 双盘机统一装到非系统盘（如 `winget install --location "D:\tools\<包名>" --silent`）；③ **每完成 1–2 个大项发一行简短进度，严禁用 `schedule_create` 建进度汇报定时任务**。

| 依赖 | 检测 | macOS | Windows（非 C 盘传 `--location`） | Linux | 跳过影响 |
|---|---|---|---|---|---|
| Git | `git --version` | `xcode-select --install` | `winget install -e --id Git.Git --location D:\tools\Git` | `apt/dnf install git` | 无法拉取本机技能 |
| Obsidian | 应用 / CLI | `brew install --cask obsidian` | `winget install -e --id Obsidian.Obsidian --location D:\tools\Obsidian` | `.deb`/AppImage | 降级纯文件读写 |
| Obsidian CLI | `obsidian version` | Obsidian 设置 → 通用开启 | 同左（`Obsidian.com`） | 同左 | 知识管家无 CLI 查询 |
| ego-lite | `ego-browser --version` | 官网 `.dmg`（`/Applications/ego lite.app`） | `winget install -e --id CitroLabs.EgoLite --location D:\tools\EgoLite` + 首启引导 | 暂不支持（走 `manual`） | 无法自动登录取 ID/深查 |
| FFmpeg | `ffprobe -version` | `brew install ffmpeg` | `winget install -e --id Gyan.FFmpeg --location D:\tools\FFmpeg` | `apt/dnf install ffmpeg` | 视频规格检查黄灯 |
| yt-dlp | `yt-dlp --version` | `brew install yt-dlp` | `winget install -e --id yt-dlp.yt-dlp --location D:\tools\yt-dlp` | `pipx install yt-dlp` | 无字幕/竞品抽取 |
| 本机技能 | `install-skills.mjs --list` | `node <技能目录>/scripts/install-skills.mjs --all` | 同左（先确保 Git 可用） | 同左 | 对应 Bot 能力降级 |
| 受限可选 Skill（按需授权） | `install-skills.mjs --list` | 装完 A 类后主动告知 `dbskill` / `lieflat-less-ai-tone` 许可与主用 Bot；用户明确同意后运行 `node <技能目录>/scripts/install-skills.mjs --install-restricted <名或来源> --user-authorized` | 同左（仅装本机，绝不随包分发） | 同左 | **不打包 ≠ 不推荐：这些可选 Skill 需经你明确授权并安装后，才能体验完整功能（与作者本机一致）；不装不影响底座搭建与日常使用。** |
| `restic`（可选） | `restic version` | `brew install restic` | `winget install -e --id restic.restic --location D:\tools\restic` | `apt/dnf install restic` | 自动走本机 tar/zip 兜底 |

**必做收尾三连（缺一不可）**：
1. **一键初始化 Obsidian 知识库 + 私密库 + 全部模板并回绑工作台**：
   `node <技能目录>/scripts/init-kb-vault.mjs --vault <总工作目录>/kb --bind-workbench <总工作目录>/workbench`
   自动铺齐 7+1 骨架（16 个二级目录与 `.gitkeep`、总览、协议/模板）、`<总工作目录>/kb_Private` 私密库、`.obsidian/{app,appearance,templates}.json`、`.obsidian/snippets/cn-folders.css`、`知识库总览.base`、`90_System/Templates/web-clipper-default.json`，并将工作台 `adapters.kb` 绑定为 `obsidian-local` 且写入 `state.json.vaultPath`。
2. **引导用户完成软件首启与模板导入**：① 打开 Obsidian 选择 `<总工作目录>/kb` 作仓库 → 设置 → 通用开启 CLI → 确认新建笔记落 `00_Inbox` → 按 `04b` 讲一遍七大目录用法；② 完成 `ego-lite` 首次启动引导；③ 在浏览器 Web Clipper 扩展导入 `90_System/Templates/web-clipper-default.json`。
3. **刷新依赖并推进**：`node <技能目录>/scripts/install-workbench.mjs --refresh-deps --target <总工作目录>/workbench`，随后运行 `state-ctl.mjs verify-and-advance --step s3-deps --target <总工作目录>/workbench`。
   本机备份默认落 `~/.dsbot-hive/backups/`（Windows `<总工作目录>\backups\`），单机即可防误删与恢复演练，不追问 NAS/外置盘。

## 第 6 节 · 阶段 6 验收清单（14 项）

| # | 检查项 | 证据（跨平台命令） |
|---|---|---|
| 1 | DS Bot 版本 **≥ `0.4.12`** | 设置 → `About DS Bot（关于 DS Bot）` 或 `preflight --stage 0 --json` |
| 2 | 技能目录存在且无双副本冲突 | `node <技能目录>/scripts/preflight.mjs --stage 1 --json`（核对 `skill.dir` 与 `dualCopy=false`） |
| 3 | `state.json` 记录 `s0`–`s5` 已完成（`s4` 完成或跳过） | `node <技能目录>/scripts/state-ctl.mjs read` |
| 4 | 工作台 `GET /api/health` 200，`installed.json.schema === 2` | 接口输出与文件 |
| 5 | 浏览器打开工作台，导航全中文无英文枚举 | 截图核验 |
| 6 | **知识库骨架完整且工作台已绑定（`kb.mode !== 'none'`）** | `install-workbench.mjs --status --target <工作台目录>` 与 `<总工作目录>/kb/00. 顶层：索引与导航.md` |
| 7 | 全部 Bot 在列（5 人核心团队 ≥5 / 11 人完整团队 ≥11）、工作区均为 `<总工作目录>`、已设「完全权限」，且角色 Bot 分组与自上而下顺序符合 `bot-roster.json`（`1️⃣人知识库` → `2️⃣研发小组` → `3️⃣内容小组`，主助理不分组，5 人核心团队只建第 1、2 组、无空的第 3 组 `3️⃣内容小组`） | `list_bots` + 用户确认 |
| 8 | 选装依赖（Git/Obsidian/ego-lite/FFmpeg/yt-dlp）版本已验，跳过项已登记 | 命令输出 |
| 9 | XPAN 会员列出授权目录，或非会员已登记跳过 | 工具返回 / `state.json` |
| 10 | 工作台目录运行跨平台单测 `npm test` 全绿（**勿用单引号通配**） | 命令输出 |
| 11 | 若启用开机自启：停手动进程经自启拉起（Windows 无黑框），`/api/system/capabilities` 正常 | 接口 JSON |
| 12 | 卸载演练（仅测试环境跑，真实学员跳过）：`uninstall-workbench.mjs --yes` | 命令输出 |
| 13 | 无外置存储本机备份演练：无参跑 `dsh-state-backup.sh`（或 Windows 本机打包）并临时解压核对 | 备份与还原输出 |
| 14 | 全程未残留临时/进度汇报类定时任务 | `schedule_list` 输出确认干净 |

## 第 7 节 · 最后阶段（严格按序：手机远程 → 扫码登录取 ID → 可选检测 → 首群 → 定时任务）

1. **手机远程（现问现配）**：问要不要在手机上随时连 AI 团队；要就按 `references/04d-mobile-remote-access.md` 走官方 DS Bot 手机 App（Phone link 扫码配对）。
2. **各平台账号扫码登录与自动写入配置**：由主 Bot 用 `ego-lite` 逐个打开用户已启用平台（B站/知乎/小红书/抖音/视频号/公众号）的创作者/个人主页让用户扫码登录；登录成功后**由 Bot 自动读取主页 UID / 账号 URL 并写入配置，严禁让用户自己去翻找 ID**：
   - **B 站**：读到空间 UID 后写入 `publishDetect.connectors.bilibili`：`node <技能目录>/scripts/install-workbench.mjs --configure-detect --target "<总工作目录>/workbench" --bilibili-mid <UID>`；
   - **知乎 / 抖音 / 小红书 / 视频号**：`ego-lite` 登录后直接复用浏览器登录态（开启深查时用 `--enable-deep zhihu,douyin,xiaohongshu,channels` 写入 `publishDetect.connectors.<平台>`），同时将读到的账号昵称与主页 URL 记入 `<总工作目录>/workbench/user/workbench.json` 的 `platforms.overrides.<平台>`（如 `{ accountName, homeUrl, accountId }`）。
3. **发布自动检测与监控（默认跳过，用户说要开才开）**：依赖与账号都已就绪后，按用户意愿逐平台用 `install-workbench.mjs --configure-detect --target "<总工作目录>/workbench"`（支持 `--bilibili-mid <UID>`、`--enable-deep <逗号平台>`、`--enable-wechat-mp`）开启；公众号 AppID/AppSecret 用 `request_secret` 录入后通过 `node <技能目录>/scripts/secret.mjs set WECHAT_MP_APPID --from-env`（与 `WECHAT_MP_APPSECRET`）落入 `0600` 通用密钥文件供独立工作台进程读取。
4. **建首个项目群**：按目标拉对应 Bot（自媒体：增长/文案/视觉/剪辑/社媒；知乎：知乎/文案/视觉/增长；公众号：文案/视觉/增长/社媒；知识库：知识管家；写代码：架构/研发/审计；设计：视觉/研发/文案），设 ASCII 项目工作区 `<总工作目录>/projects/<项目名>`，群公告套 `templates/group-charter-template.md`。
5. **最后创建日常定时任务并初始化本地经验索引（`references/22-scheduled-task-templates.md`）**：前面全部就绪后再按 `22` 建任务（统一 `schedule_create` + `target="this_session"` + `schedule_list` 验真；先问模板 C 周日 20:00 经验扫描，再按是否启用内容平台建模板 A/B，**未启用内容平台时不建内容定时任务**；模板 D 仅作者侧跳过）；运行一次 `node <技能目录>/scripts/playbook-merge.mjs --json` 初始化 `~/.dsbot-hive/playbook-local/_official/` 与总索引（个人区留空即可）；最后跑 `state-ctl.mjs verify-and-advance --step s7-first-run --group-name "<项目群名>"`。
