# 18 · 2.0 安装引导（阶段 0–7 路由表与细则）

> 本篇为阶段 0–7 执行手册，按阶段按需阅读；所有阶段先跑 `node scripts/preflight.mjs --stage <N> --json`，结束再跑 `state-ctl.mjs verify-and-advance --step <id>`。**全程全本机闭环，绝不把 NAS 或外置硬盘作为前提，也不主动追问。**

## 阶段路由表与前置链

| 阶段 | id | 执行者 | 前置要求 | 本阶段只读 |
|---|---|---|---|---|
| 0 探测 | `s0-probe` | 裸 Agent | 无 | `18a-prompt-stage1.md` |
| 1 装 DSH + ds-bot | `s1-install` | 裸 Agent | `s0-probe` | `02`、（远程时）`04d`、本篇 1a 节 |
| 2 装工作台 | `s2-workbench` | 主 Bot | `s1-install` | 本篇第 2 节 |
| 3 装依赖 | `s3-deps` | 主 Bot | `s2-workbench` | 本篇第 3 节、`05`、`16` |
| 4 XPAN MCP（可选） | `s4-xpan` | 主 Bot | `s3-deps` | `04g-xpan-mcp-setup.md` |
| 5 建 11 个 Bot | `s5-team` | 主 Bot | `s2`、`s3`、`s4`（完成或跳过） | `14`、`16` |
| 6 验收 | `s6-verify` | 主 Bot | `s5`、`s4`（完成或跳过） | 本篇第 6 节 |
| 7 首次实战 | `s7-first-run` | 主 Bot | `s6`、`s4`（完成或跳过） | 本篇第 7 节、`12`、`22` |

- 仅 `s4-xpan` 允许跳过：`node scripts/state-ctl.mjs skip --step s4-xpan`。其余阶段跳步将被 `preflight` 以 `E-STAGE-ORDER` 拦下。
- 阶段 0 未探到模型来源仅报 `warnings: [E-MODEL-NONE]` 不阻断，硬校验在阶段 5 由 `list_bot_models` 实测。

## 第 1a 节 · npm 全局目录初始化（Windows 为主，须用户同意）

触发：`preflight --stage 0` 报 `prefixOnSystemDrive` / `prefixHasNonAscii`，或 macOS / Linux 执行 `npm i -g` 报 `EACCES`。说明「改什么、为什么、怎么撤销」并获同意后执行，并用 `state-ctl.mjs record-env-change` 登记（用户不同意则照常安装）：
- **Windows（无需管理员）**：`npm config set prefix "D:\dev\npm-global"`、`npm config set cache "D:\dev\cache\npm"`，将 `D:\dev\npm-global` 追加到用户级 `Path`，重开终端验 `npm config get prefix` 与 `where.exe dsh`；如 `dsh.ps1` 被执行策略拦截改用 `dsh.cmd`。撤销：`npm config delete prefix` 并从用户级 `Path` 移除。
- **macOS / Linux（仅 `EACCES`）**：`npm config set prefix ~/.npm-global`，并在 `~/.zshrc`（或 `~/.bashrc`）追加带 `# dsbot-hive:npm-prefix` 标记的 `PATH` 行。

## 第 2 节 · 装工作台、开机自启、发布检测与卸载

1. **安装与常驻启动**：`node scripts/install-workbench.mjs --dest <推荐工作目录>/workbench --brand "<名称>" --platforms <逗号平台>`。
   - 路径规则（`scripts/lib/paths.mjs`）：全平台禁空格；Windows 禁中文与 C 盘（单 C 盘确认后加 `--accept-system-drive`）；macOS / Linux 放行中文并由自启模板自动转义。被拒或 `--port` 已被占用时不会落盘任何文件，直接执行输出中的替代命令。
   - 默认不加 `--no-start` 时，安装器会以 detached 后台进程常驻启动工作台（记录 `.workbench/server.pid`）并验证 `/` 与 `/api/health` 均返回 200，输出的一次性登录链接立即可打开。阶段 2 结束验真须带 `--target`：`node scripts/state-ctl.mjs verify-and-advance --step s2-workbench --target <工作台目录>`。
   - **全 CLI 通用密钥文件**：新装生成的 Bot 令牌自动写入 `~/.dsbot-hive/secrets/WORKBENCH_BOT_TOKEN`（`0700/0600`，`config.json` 仍只存 sha256；默认 `--json` 与文本输出均不打印明文 `credentials`，仅在显式指定 `--show-credentials` 时输出一次），任何 CLI 均可用 `node scripts/secret.mjs get WORKBENCH_BOT_TOKEN` 或 `secret.mjs run -- <cmd>` 读取（同机多工作台可传 `--bot-token-name <名称>` 区分，详见 `references/17-playbook/dsbot/env-and-secrets.md`）。若因目录只读等原因写入密钥文件失败，安装器按 fail-closed 原则停止刚拉起的进程并回滚新建目录，避免留下无密钥的半成品实例。
2. **开机自启（可选）**：询问用户是否开启开机自启；同意则追加 `--autostart`（服务名 `com.local.ai-workbench` / `ai-workbench`），自动写入含绝对 `DEP_PATH` 与入口文件存在性守卫的自启配置（macOS `launchd Aqua` / Linux `systemd --user` / Windows 任务计划包装脚本）。
3. **发布自动检测**：不配则无法自动检测；使用 `node scripts/install-workbench.mjs --configure-detect --target <工作台目录> [--bilibili-mid <UID>] [--enable-wechat-mp] [--enable-deep zhihu,douyin,xiaohongshu,channels]` 将配置写入 `user/workbench.json`（公众号 AppID/AppSecret 只存 DS Bot 安全保险箱 `WECHAT_MP_APPID`/`WECHAT_MP_APPSECRET`，绝不进明文 JSON；并说明「群发方式不覆盖自动检测」）。配完运行 `--status --target <工作台目录>` 报可检测平台数（该配置由 2.0 工作台内核消费，1.x 外壳升级到 2.0 内核后自动接管）。
4. **卸载（安全保数据）**：`node scripts/uninstall-workbench.mjs --target <工作台目录> --yes` — 先校验目标确为工作台目录（拒绝根目录与普通目录）→ 注销自启 → 停服务放端口 → 目录改名 `<目录>-removed-<ts>` 不删数据 → 清空 `state.json.workbenchDir`。

## 第 3 节 · 依赖表与刷新

每项先给界面/官网步骤，再提供包管理器代装；DSH 插件一律走插件页界面（装完或更新后**完全退出并重开 DeepSeek Harness**，绝不调用 `plugin_manager`）。

| 依赖 | 检测 | macOS | Windows | Linux | 跳过影响 |
|---|---|---|---|---|---|
| Obsidian | 应用 / CLI | `brew install --cask obsidian` | `winget install Obsidian.Obsidian` | `.deb` 或 AppImage（Ubuntu 24.04 加 `--no-sandbox`） | 降级纯文件读写 |
| Obsidian CLI | `obsidian version` | 应用设置 → 通用开启 | 同左（用 `Obsidian.com`） | 同左 | 知识管家无 CLI 查询 |
| ego-lite | `ego-browser --version` / 应用目录 | 官网 `.dmg`（`/Applications/ego lite.app`） | `winget install -e --id CitroLabs.EgoLite` + 首启引导 | 暂不支持（走 `manual`） | 登录态走 `manual` |
| FFmpeg | `ffprobe -version` | `brew install ffmpeg` | `winget install Gyan.FFmpeg` | `apt/dnf/pacman install ffmpeg` | 视频规格检查黄灯 |
| yt-dlp | `yt-dlp --version` | `brew install yt-dlp` | `winget install yt-dlp.yt-dlp` | `pipx install yt-dlp` | 无字幕/竞品抽取 |
| Remotion | 按需 | 首个视频项目内 `npx create-video@latest` | 同左 | 同左 | 改走 `hyperframes` |
| 本机技能 | `install-skills.mjs --list` | `node scripts/install-skills.mjs --only ...` | 同左 | 同左 | 对应 Bot 能力降级 |
| `restic`（纯可选） | `restic version` | `brew install restic` | `winget install restic.restic` | `apt/dnf/pacman install restic` | 自动走本机 `tar.gz/.zip` 兜底，无需外置盘 |

依赖处理完**必跑**：`node scripts/install-workbench.mjs --refresh-deps --target <工作台目录>`（回写绝对路径与 `depsRefreshedAt`、重写自启 `DEP_PATH` 并重启服务），否则 `s3-deps` 验真不通过。

### 本机备份定心丸口径（§18.4）

> 没有 NAS 或外置硬盘完全没问题，先在本机跑起来就行。你的知识库、工作台和自动备份默认全都保存在这台电脑本机目录里，防误删、防改乱和恢复演练在单机上就能完整跑通；以后哪天手头有了移动硬盘或网络存储，改一行路径就能多加一份异地副本。

默认本机落点为 `~/.dsbot-hive/backups/`（Windows `<工作目录>\backups\`）；**只有用户主动提起外置盘或 NAS 时**，才按 `references/04c-kb-tiers-and-cold-backup.md` 第 5B 节引导异地副本，全程零品牌词。

## 第 6 节 · 阶段 6 验收清单（13 项）

| # | 检查项 | 证据 |
|---|---|---|
| 1 | DS Bot 版本 ≥ `0.4.12` | 设置 → 关于或 `preflight --stage 0 --json` |
| 2 | 技能目录存在且 `SKILL.md` 可读（文件系统或 DSH 插件目录二选一） | `node <技能目录>/scripts/preflight.mjs --stage 1 --json`（输出实际 `skill.dir`；DSH 插件方式在 `<DSH_HOME>/profiles/<profile>/node_modules/dsbot-hive` 或 DSH Skill Base directory，外部单独跑 `state-ctl` 可传 `--skill-dir <技能目录>`） |
| 3 | `state.json` 记录 `s0`–`s5` 已完成（`s4` 完成或跳过） | `state-ctl.mjs read` |
| 4 | 工作台 `GET /api/health` 返回 200，`installed.json.schema === 2` | 接口输出与文件 |
| 5 | 浏览器打开工作台，导航全中文无英文枚举 | 截图核验 |
| 6 | 同 Wi-Fi 下手机可打开工作台 | 用户确认 |
| 7 | 11 个 Bot 全部在列、工作区一致，10 个新 Bot 已手动设为「完全权限」 | `list_bots` + 用户确认/截图 |
| 8 | 选装依赖可输出版本号，跳过项已登记 | 命令输出 |
| 9 | XPAN 会员列出授权目录，或非会员已登记跳过 | 工具返回 / `state.json` |
| 10 | 工作台目录运行 `node --test --test-concurrency=1 'test/*.test.mjs'` 全绿 | 命令输出 |
| 11 | 若启用开机自启：停手动进程仅经自启拉起，`/api/system/capabilities` 正常识别已装工具 | 接口 JSON |
| 12 | 卸载演练（仅测试环境跑，真实学员跳过）：`uninstall-workbench.mjs --yes` 停服、清自启、改名保数据 | 命令与端口输出 |
| 13 | 无外置存储本机备份演练：无参跑 `dsh-state-backup.sh`（或 Windows 本机打包）并临时解压核对可读 | 备份与还原输出 |

## 第 7 节 · 首次实战与定时任务

| 用户目标 | 拉进群的 Bot | 群名示例 | 第一条需求示例 |
|---|---|---|---|
| 自媒体（短视频/小红书/抖音） | 💡增长策划、📝爆款文案、🎨视觉设计、🎬视频剪辑、📡社媒运营 | 自媒体增长 | 「定 3 个选题方向，各出 1 条脚本和封面」 |
| 知乎 / 长文 | 🎯知乎增长、📝爆款文案、🎨视觉设计、💡增长策划 | 知乎长文 | 「找 3 道值得答的问题，选 1 道写草稿」 |
| 公众号 | 📝爆款文案、🎨视觉设计、💡增长策划、📡社媒运营 | 公众号 | 「写一篇 1500 字推文并配 3 张图存草稿」 |
| 知识库整理 | 📚知识管家（可选 📝爆款文案） | 知识库整理 | 「把收件箱剪藏分好类，出一份本周消化卡」 |
| 写代码 / 做工具 | 📐系统架构、💻全栈研发、🚨对抗审计 | `<项目名>` | 「我想做一个 ××，先出方案，审过再开工」 |
| 设计 / 网页 | 🎨视觉设计、💻全栈研发、📝爆款文案 | 设计 | 「给工作台总览页做一版视觉升级方案」 |

建群设 ASCII 项目目录 `<工作目录>/projects/<项目名>`，套用 `templates/group-charter-template.md`（保留【硬规则】第 7 条「解决新坑必须当场留痕」）。

### 阶段 7 收尾：按顺序创建定时任务（照抄 `references/22-scheduled-task-templates.md`）

统一使用 `schedule_create`（`target="this_session"`），建完立刻调 `schedule_list` 核对 `rrule` 与状态（换段 `/new-part` 或切模型引擎后需重建）：

1. **先建每周日 20:00 经验沉淀扫描**（`22` 模板 C，所有学员通用）：征得同意后建在主助理名下；
2. **再看是否启用了内容平台并装好工作台**：
   - **未启用内容平台** → 不建 09:30 / 09:45 内容生产任务，直接收尾；
   - **已启用内容平台** → 按顺序建好 **每日 09:30 转选题**（`22` 模板 A，挂 `💡增长策划`，含周排期优先/冻结窗/变现锚点/重试与标记）与 **每日 09:45 自动派单**（`22` 模板 B，挂主助理，含自补与防重），并告知随时可停用；
3. **模板 D（每周日 20:30 同步差异周检）**：仅维护公开版的作者侧启用，普通学员默认跳过；
4. 提醒个人经验放 `~/.dsbot-hive/playbook-local/`，勿改技能目录内文件。
