# 00 · 宿主形态对照、系统门槛与状态机口令

> 蜂群只用[首屏原句](../README.md#hive-start)和[官方版本清单执行卡](20-update-prompt.md)。未按官方版本清单核对前停止。下文阶段操作仅供核对后查阅。 `node scripts/update.mjs flow --json` 仅供核对后只读诊断。

技能目录指经核验的本地生效目录。

## 一、2.0 统一宿主架构（不再区分「免 Node 独立包」）

2.0 安装主线统一为 **DeepSeek Harness（宿主）+ `ds-bot` 插件 + 本机 Node ≥ 22.19 + 可用 Git**；差别仅在宿主形态：

| 项 | 桌面版（推荐，90%+ 学员） | CLI 命令行版（Linux 无桌面 / 纯终端） |
|---|---|---|
| 安装方式 | 官方下载页 `https://www.deepseek.com/harness/`（直链：macOS Apple 芯片 `https://download.deepseek.com/desktop/dsh-latest-macos-arm64.dmg`、macOS Intel `https://download.deepseek.com/desktop/dsh-latest-macos-x64.dmg`、Windows 64 位 `https://download.deepseek.com/desktop/dsh-latest-windows-x64.exe`；Windows 建议装非 C 盘） | `npm i -g @deepseek-ai/dsh`（需 Node ≥ 22.19） |
| Node / Git 要求 | **仍需本机 Node ≥ 22.19 + 可用 Git**（工作台、技能安装与自检脚本必需） | **必需**：Node ≥ 22.19 + pnpm + 可用 Git |
| 数据目录 | `~/.dsh/profiles/desktop`（Windows 亦受 `DSH_HOME` / `%APPDATA%` 影响） | `~/.dsh/profiles/web`（或指定 `--profile`） |
| 装 `ds-bot` 插件 | **只在图形界面插件页点击安装**（桌面版通常不向 PATH 注册 `dsh` 命令） | `dsh plugin --profile <name> add ds-bot@0.4.12` 或界面 |
| 手机远程 | **官方 DS Bot 手机 App（Phone link 扫码即用）** | 同左 |

> **存量兼容说明**：早期独立客户端的数据根在 `~/.ds-bot`（Windows：`%USERPROFILE%\.ds-bot`），与 `~/.dsh` **物理隔离、互不共享**。新装一律用官方 DeepSeek Harness + `ds-bot` 插件；若机器上已有旧 `~/.ds-bot`，`preflight` 会如实识别并按存量迁移处理，**严禁两个都装来回切**（否则会出现「Bot 和记忆消失」的错觉）。

## 二、三大系统门槛与芯片自动分流（先过这道闸）

| 系统 | 硬门槛（不满足＝红灯，停止安装） | 推荐 | 自动分流说明 |
|---|---|---|---|
| **Windows** | Windows 10 **64 位 Build ≥ 19041** 或 Windows 11 **64 位** | Win10 **22H2** / Win11 | Win7/8 与 32 位红灯；双盘机软件/工作区放非 C 盘（如 `D:\ai-team`）；`git --version` 必实测防僵尸注册表 |
| **macOS** | **macOS 13.5 Ventura** | **macOS 14 Sonoma+** | Apple Silicon 满血；Intel（`x86_64`）跳过 MLX 本地模型，老机器可降级纯 Obsidian Tier 0 |
| **Linux** | 64 位 `x86_64` / `arm64`；**glibc ≥ 2.28 且内核 ≥ 4.18** | Ubuntu 22.04+ / Debian 12 | 无桌面版 → 自动走 CLI 版；`ego-lite` 暂无 Linux 版 → 降级常规浏览器 + Web Clipper |

- 用户拒绝升级不达标系统时，不硬装运行时，降级为纯 Obsidian Tier 0 知识库方案并讲清能力边界。

## 三、独立离线制品

| 动作 | 怎么做 |
|---|---|
| 安装 | 由助手按分册 20 核验。 |
| 校验 | 运行 `node <技能目录>/scripts/preflight.mjs --stage 1 --json`，核对 `skill.dir` 存在且 `dualCopy=false`（目录下须含 `SKILL.md`、`SKILL.lock`、`references/`、`templates/`） |
| 升级 | 只查原号，未具备条件时留旧。 |
| 卸载 | 保留个人资产与业务库，先核实恢复路径。 |

## 四、验收清单（阶段 0–1 结束必须全为「是」）

- [ ] `node -v` ≥ 22.19 且 `git --version` 真实输出版本号（非 Windows 僵尸项）
- [ ] DeepSeek Harness 与 `ds-bot` 插件（**≥ `0.4.12`**）可正常对话
- [ ] `<技能目录>/SKILL.md` 存在且无双副本冲突（以 `preflight --stage 1 --json` 的 `skill.dir` 为准）
- [ ] `~/.dsbot-hive/state.json` 已生成（`0600`），且数据目录不在云同步盘里
- [ ] Windows 非系统盘路径已就绪（如 `D:\ai-team`），未把多个宿主混装抢端口

## 五、常见岔子速查

| 现象 | 先查这里 |
|---|---|
| Windows 桌面版敲 `dsh` 报找不到命令 | 正常现象！桌面版自带嵌入式运行时，不向 PATH 注册 `dsh`，装插件只在桌面界面点 |
| 装完说 Bot 和记忆消失了 | 检查是否同时装了旧 `~/.ds-bot` 与 `~/.dsh`，或换了不同 profile |
| 出现重复副本 | 保持原状，核实已登记路径与实际加载版本 |
| 网页打不开或 `state.lock` 报错 | 是否同时开了桌面版与命令行版，二选一关闭另一个 |

## 六、状态机唯一写入口令（`scripts/state-ctl.mjs` / `.sh` / `.ps1`）

**AI 只读 `state.json`，写入只走脚本。** 三端同一套参数（`.sh` / `.ps1` 为包装壳）。

| 子命令 | 作用 | 常用参数 |
|---|---|---|
| `read` | 读当前状态（日常只读） | `[--state-file <路径>]` |
| `init` | 建 `state.json`（已存在保留旧值） | `--deployment-mode desktop\|plugin` `--os darwin\|win32\|linux` `--tier tier0..3` `[--work-dir <路径>] [--assistant-name <名>]` |
| `verify-and-advance` | 客观验真并推进阶段 | `--step <阶段id>` + 条件参数（`--skill-dir`、`--target`、`--evidence`、`--roster-tier 5\|11`、`--group-name`） |
| `skip` | 跳过允许跳过的阶段（2.0 仅 `s4-xpan`） | `--step s4-xpan [--reason <说明>]` |
| `record-env-change` | 登记 npm prefix/cache 等环境变更 | `--key <项> --before <旧> --after <新> --undo <撤销命令>` |
| `migrate` | 仅预览旧状态映射，完成版本由统一入口验收后写入 | `--target-version 2.0.0` |

**2.0 七阶段前置链（跳步将被 `E-STAGE-ORDER` 拦下）**：
`s0-probe` → `s1-install`（`--skill-dir` 可选，`--work-dir` 自动预建）→ `s2-workbench`（`--target`）→ `s3-deps`（`--target`，须已核实依赖刷新记录）→ `s4-xpan`（可 `skip`）→ `s5-team`（`--evidence <list_bots 回执文件>` + `--roster-tier 5\|11`，5 人核心团队传 `5`、11 人完整团队传 `11`）→ `s6-verify`（`--target` + `--evidence`）→ `s7-first-run`（`--group-name`）。

> 兼容 1.x 旧步名：`probe`、`host-ready`、`vault-init`、`obsidian-cli`、`skills-installed`、`bot-roster`、`cold-backup`（仍可由 `state-ctl` 识别与迁移）。返回 `verified: false` 时严禁宣称完成，按 `detail` 修完重跑。
