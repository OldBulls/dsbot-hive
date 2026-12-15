# 00 · 部署路线分叉（路线 A / 路线 B）

> **`<技能目录>` 定义（二选一，严禁并存）**：① 文件系统方式为 `~/.agents/skills/dsbot-hive`（Windows：`%USERPROFILE%\.agents\skills\dsbot-hive`）；② DSH 插件方式为 `preflight --stage 1 --json` / 交接卡片里的 `skill.dir`（即 `<DSH_HOME>/profiles/<profile>/node_modules/dsbot-hive`）。已通过 DSH 插件安装切勿再复制到 `~/.agents/skills/`（文件系统 `rank=500` 会覆盖插件 `rank=600`）。

## 一、先做一次选择（只问一句）

> **「你愿意装命令行工具、以后在终端里敲命令吗？」**

- 不愿意、或不确定 → **路线 A**
- 愿意，且本机已有命令行环境（或 Linux 无桌面环境）→ **路线 B**

锁定后写进 `state.json` 的 `deploymentMode`，**后续步骤按此分叉，不再回头改**。

## 二、两条路线对照

| 项 | 路线 A · 桌面独立安装包 | 路线 B · 命令行 + 插件 |
|---|---|---|
| 适合谁 | 无编程基础、只想立刻能用（支持官方手机 App 远程） | 已装命令行工具、Linux 无桌面或深度自动化 |
| 要不要装 Node | **不用**（安装包自带运行时） | **要**：Node **≥ 22.19** + pnpm |
| 怎么启动 | 双击应用图标，打开即主界面 | 终端里起服务，再开网页或手机端 |
| 数据目录 | `~/.ds-bot`（Windows：`%USERPROFILE%\.ds-bot`） | `~/.dsh`（Windows：`%USERPROFILE%\.dsh`） |
| 会话衔接 | 装完直接跟默认主 Bot 说话，全程一个会话 | 装完给一句「唤醒口令」，在会话里读进度续跑 |
| 手机远程 | **官方 DS Bot 手机 App（Phone link 扫码即用）** | 同左（官方 DS Bot 手机 App 扫码） |

### 三大系统的版本门槛与芯片兼容矩阵（先过这道闸）

**探测到的版本不在门槛内，先升级系统，不要硬装。** 判定结果写进 `state.json` 的 `osGate`。

| 系统 | 硬门槛（不满足＝红灯，停止安装） | 推荐 | 说明 |
|---|---|---|---|
| **Windows** | Windows 10 **64 位 Build ≥ 19041** 或 Windows 11 **64 位** | Win10 **22H2（19045）** / Win11 | Win7 / Win8 / 32 位 / Build < 19041 → **红灯**，先升级到 Windows 11 再回来 |
| **macOS** | **macOS 13.5 Ventura** | **macOS 14 Sonoma+** | 低于 13.5 → 先升级；升级不了的老 Intel 机器见下方降级 |
| **Linux** | 64 位 `x86_64` / `arm64`；**glibc ≥ 2.28 且内核 ≥ 4.18** | Ubuntu 22.04+ / Debian 12 / Fedora 38+（glibc ≥ 2.34） | 低于门槛 → 红灯，先换系统或升发行版 |

**芯片与自动分流规则**

| 平台 / 芯片 | 支持程度 | 自动分流 |
|---|---|---|
| Windows 10 22H2 64 位 | 绿灯完整支持 | 路线 A / B 均可；**温和提醒**：Win10 已结束常规支持，硬件达标建议抽空升 Win11 |
| Windows 11 64 位 | 绿灯完整支持 | 路线 A（推荐）/ B |
| macOS **Apple Silicon（M1–M6，`arm64`）** | 满血 | 路线 A / B 都可，本地 MLX 类模型工具可用 |
| macOS **Intel（`x86_64`）** | 部分支持 | **自动引导走路线 B（命令行 + 插件）**；**跳过 MLX 本地模型工具**（仅 Apple Silicon 可用）；硬件封顶的老机器降级为**纯 Obsidian Tier 0** |
| Linux `x86_64` / `arm64` 且达门槛 | 支持 | **无原生桌面安装包 → 自动走路线 B（命令行 + 插件）**；`ego-lite` 暂无 Linux 版 → 降级 **Chrome / Edge / Chromium + Obsidian Web Clipper**；桌面自动化**优先 X11**（Wayland 下部分自动化不可靠） |

- 分流结论要**当场告诉用户**，并说清「为什么这样分」（例：Intel Mac 拿不到 Apple Silicon 专有的本地模型能力）。
- 用户拒绝升级系统时：不强行安装，改为**纯 Obsidian Tier 0 降级方案**（只做知识库，不装运行时），并明确告知能力受限。

## 三、🔴 大字警告：两轨不互通，禁止混用

- 两套数据根**物理隔离**：`~/.ds-bot` 与 `~/.dsh` 各管各的，Bot、记忆、群与工作目录都不共享。
- 想换路线 = **导入一次**，不是两个都装来回切。来回切会造成「我的 Bot 去哪了」「记忆全没了」的错觉，实际是看错了目录。
- 同一条路线上也不要装两份同一产品：会抢端口与 `state.lock`，表现是网页打不开或会话互相顶掉。

## 四、路线 A 执行要点

1. 下载官方桌面安装包（**Windows 装到非 C 盘**，见 `01-env-and-model-tiering.md`）。
2. 首次启动后确认主界面能正常对话，即算本体装好。
3. Skill 投放（**与 DSH 插件方式二选一，已装插件勿再复制**）：未走插件时，将整份 `dsbot-hive/` 放到 macOS/Linux `~/.agents/skills/dsbot-hive/` 或 Windows `%USERPROFILE%\.agents\skills\dsbot-hive\`；已走 DSH 插件索引安装则直接用插件目录作 `<技能目录>`。
4. 回到主 Bot 会话，说一句「按 dsbot-hive 继续」，它会读 `state.json` 接着往下走。

## 五、路线 B 执行要点

1. 先验 Node 与 pnpm（不达标先按 `01` 装，别硬装插件）：
   ```bash
   node -v && pnpm -v
   ```
2. 装最新版 `ds-bot` 插件（任选其一，**用官方通道**）：
   ```text
   dsh plugin add ds-bot
   ```
   或在产品内置的插件管理界面里搜索 `ds-bot` 安装。
3. 装完启动，拿到「主 Bot 唤醒口令」，在会话里粘贴即续跑。
4. Skill 投放与路线 A 相同：方式一（文件系统 `~/.agents/skills/dsbot-hive/`）或方式二（DSH 插件索引，见 README）**二选一**，已装插件切勿再复制。

## 六、Skill 投放、升级、卸载

| 动作 | 怎么做 |
|---|---|
| 安装 | **二选一勿并存**：方式一（文件系统）整目录复制到 `~/.agents/skills/dsbot-hive/`（须含 `references/`、`templates/`、`SKILL.lock`）；方式二（DSH 插件）经插件索引安装（见 README），已装插件勿再复制 |
| 校验 | `<技能目录>` 内有 `SKILL.md`、`SKILL.lock`、`references/`（≥11 篇）、`templates/`（≥5 项）才算完整 |
| 升级 | 方式一走 `update.mjs self` 或备份后整目录覆盖；方式二在 DSH 插件页升级；均按 `CHANGELOG.md` 迁移 |
| 卸载 | 方式一删 `dsbot-hive/`（勿动 `~/.agents/skills/` 其他技能）；方式二在 DSH 插件页卸载；均不动知识库 |

## 七、双验收清单（本步结束必须全部为「是」）

**通用**
- [ ] 能正常打开主界面并对话成功
- [ ] `<技能目录>/SKILL.md` 存在（文件系统或 DSH 插件目录二选一，可用 `preflight --stage 1 --json` 核对 `skill.dir`）
- [ ] `state.json` 已生成（0600）且 `deploymentMode` 与选择一致

**路线 A 专属**
- [ ] 安装路径不在系统盘（Windows）或已明确提示系统盘风险
- [ ] 数据目录 `~/.ds-bot` 存在且可读写

**路线 B 专属**
- [ ] `node -v` ≥ 22.19 且 `pnpm -v` 有输出
- [ ] `ds-bot` 插件已装且版本可查
- [ ] 数据目录 `~/.dsh` 存在且可读写

## 八、常见岔子

| 现象 | 先查这里 |
|---|---|
| 安装时默认路径在 C 盘 | 见 `01` 的「避开系统盘」一节 |
| 装完说 Bot 没了 | 是不是换了路线看错数据根（A=`~/.ds-bot` / B=`~/.dsh`） |
| 插件装不上、报版本错 | `node -v`，看 `01` 的版本隔离铁律 |
| 网页打不开、端口被占 | 是否同时开了桌面端与命令行版，二选一 |

## 九、状态机唯一写入口令（`scripts/state-ctl.mjs` / `.sh` / `.ps1`）

**AI 只读 `state.json`，写入只走这个脚本。** 三端同一套参数（`.sh` / `.ps1` 是包装壳）。

| 子命令 | 作用 | 必填参数 |
|---|---|---|
| `read` | 读当前状态（AI 日常只用这个） | 无（可加 `--state-file`） |
| `init` | 建 `state.json`（已存在则保留旧值） | `--deployment-mode` `--os` `--tier` |
| `verify-and-advance` | 客观验真并推进某一步 | `--step` + 下表条件必填 |
| `migrate` | 版本迁移 | `--target-version`（默认取 manifest） |

**参数合法值**：`--os` = `darwin` \| `win32` \| `linux`；`--deployment-mode` = `desktop` \| `plugin`；`--tier` = `tier0`\|`tier1`\|`tier2`\|`tier3`；`--report`（文件）**仅 `probe` 步必填**；`--evidence`（脱敏 Bot 名单文件）**仅 `bot-roster` 步必填**；`--allow-skip-optional true` **只对 `obsidian-cli` / `cold-backup` 有效**；`--vault-name` / `--vault-path` 用于 `vault-init`。

**7 个步骤与前置顺序（前置未完成一律拒绝推进）**

| 步 | 前置 | 备注 |
|---|---|---|
| `probe` | — | 首步，必须带 `--report` |
| `host-ready` | `probe` | 宿主可用 |
| `vault-init` | `probe` | 可带 `--vault-name` / `--vault-path` |
| `obsidian-cli` | `vault-init` | **可选步**，无 CLI 可跳过 |
| `skills-installed` | `host-ready` | 技能落地（自动识别 `<技能目录>`，外部调用可附 `--skill-dir`） |
| `bot-roster` | `host-ready` | 必须带 `--evidence` |
| `cold-backup` | `probe` + `vault-init` | **可选步**，无外接盘可跳过 |

```bash
node scripts/state-ctl.mjs init --deployment-mode plugin --os linux --tier tier0
bash scripts/probe.sh > /tmp/probe.json
node scripts/state-ctl.mjs verify-and-advance --step probe --report /tmp/probe.json
node scripts/state-ctl.mjs verify-and-advance --step obsidian-cli --allow-skip-optional true
node scripts/state-ctl.mjs migrate --target-version 2.0.0
```

- 跳过可选步会记进 `skippedOptionalSteps`，**不是静默放弃**，要在报告里念给学员听。
- 返回 `verified:false` 时**不许说「已完成」**，按 `detail` 修完再跑。
