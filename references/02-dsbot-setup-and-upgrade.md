# 02 · 本体安装、真实界面路径与权限接力

> 蜂群只用[首屏原句](../README.md#hive-start)和[官方版本清单执行卡](20-update-prompt.md)。未按官方版本清单核对前停止。下文阶段操作仅供核对后查阅。 `node scripts/update.mjs flow --json` 仅供核对后只读诊断。

## 一、安装与生效口径（桌面版优先）

- **DeepSeek Harness 桌面版（推荐）**：前往官方下载页 `https://www.deepseek.com/harness/` 下载桌面安装包（直链：macOS Apple 芯片 `https://download.deepseek.com/desktop/dsh-latest-macos-arm64.dmg`、macOS Intel `https://download.deepseek.com/desktop/dsh-latest-macos-x64.dmg`、Windows 64 位 `https://download.deepseek.com/desktop/dsh-latest-windows-x64.exe`；Windows 装到**非 C 盘**，同时备齐本机 Node ≥ 22.19 与可用 Git）→ 打开后在左侧「插件」页点「+ 添加插件」搜 `ds-bot` 安装（**无需敲 `dsh plugin` 命令**，桌面版不向 PATH 注册 `dsh`）。
- **DeepSeek Harness CLI 版（Linux 无桌面 / 纯终端）**：`npm i -g @deepseek-ai/dsh` → `dsh plugin --profile <name> add ds-bot@0.4.12`。
- **升级顺序铁律（防旧插件混搭闪退）**：**先把 DeepSeek Harness 升到最新并重启 → 紧接着把 `ds-bot` 插件升到兼容的最新版（版本示例 `0.4.13`，至少 `>= 0.4.12`）→ 把其他第三方插件（`dshmarket`、`dsh-growth-workbench` 等）一并升到与当前 DSH 兼容的版本或卸载 → 核对 host/插件版本与运行态**。禁止在旧 DSH 上先装新版插件，也不要把新 DSH 与旧插件（尤其 `ds-bot 0.3.x` 这类无 `engines.dsh`、peer 全 `*` 不会被自动跳过的旧版）长期混搭，两者都可能被跳过或在原生模块初始化阶段闪退。升级 DSH 后如果首次启动因旧插件闪退，先从官方恢复路径清理/停用旧插件，再进插件页逐个升回最新版。
- **生效动态检测（不预设免重启，也不一刀切强退）**：安装或更新 `ds-bot` 插件后，运行 `node <技能目录>/scripts/preflight.mjs --check-dsbot-runtime --json` 与 `preflight.mjs --check-plugin-compat --json`（均内嵌于阶段 1 预检与 `state-ctl.mjs verify-and-advance --step s1-install`）：
  - 若 `pluginCompatibility` 报当前激活 profile 旧插件不兼容或旧 `ds-bot < 0.4.12`（`E-DSBOT-LEGACY-MIX` / `E-PLUGIN-INCOMPATIBLE`，消息均标明 `profile=<名>`；其他未激活 profile 仅作 `W-*` 提示不误阻断）→ 按上面升级顺序先处理，禁止带病继续；
  - 若 `dsBotRuntime` 返回 `active_ready`（`needsRestart: false`）→ 已在当前宿主激活（已核验存活锁与 `pidStart`），**直接继续下一步，不要退出托盘、不要重启 DeepSeek Harness**（`authStatus=detected` 时无需重新登录；若 `authStatus=unverified` 且界面提示登录再按提示完成，使用 API Key / 本地会员 CLI 可忽略）；
  - 若返回 `restart_required`（未热加载激活或存在待重载升级/版本滞后）→ **完全退出并重开 DeepSeek Harness**（Windows 必须右键任务栏右下角**系统托盘小鲸鱼图标点「退出 DeepSeek Harness」**，只点窗口右上角 `×` 会最小化到托盘），重开后再测一次确认变为 `active_ready`。

## 二、切入 DS Bot、主 Bot 4 项首配与续跑接力

### A. 判断当前入口（看工具表是否有 `list_bots` / `create_bot`）

- **裸 Agent** 最多执行阶段 0–1，验真落盘后按 18a 交接。已完成的阶段不重复跑。
- **已在主 Bot** 按 flow 的首缺阶段原地补 0–1 或继续 2–7。先做主 Bot 4 项自检。无工具仅给当前动作，不推断成功。

### B. 认准主 Bot 并配好 4 项基础信息（一次只做一项）

1. **怎么进 DS Bot**：在 DeepSeek Harness 主界面点左下角「**返回 DS Bot**」进入 Bot 列表。
2. **怎么从 DS Bot 切回 DSH 原生插件页**：在 DS Bot 界面点左下角 **`⚙ → 经典 Agent 模式`**，即可回到含左侧「插件」入口的 DeepSeek Harness 原生界面。
3. **认准主 Bot**：左侧栏**排在最顶部、副标题写着 `Main Bot`（中文「主 Bot」）的小鲸鱼卡片**。

| 序号 | 配什么 | 真实界面路径与说明 |
|---|---|---|
| ① | 昵称与角色 | 点进主 Bot → 右上角「**详情**」抽屉（或 **设置 → Team（团队） → Bots → 主 Bot**），可按自己喜好改名（如「小助」「管家」，**不强迫改名**） |
| ② | 模型 / 本地智能体 | 走 API Key：`设置 → 模型 → 提供商`（`Settings → Models → Providers`）；走本机会员 CLI：`设置 → 模型 → 本地智能体`（`Settings → Models → Local agents`），并在主 Bot 模型处选 `Local agent` |
| ③ | 总工作目录 | 选纯英文非系统盘目录（macOS/Linux：`~/ai-team`；Windows：`D:\ai-team`），**勿挂整个 `C:\` 或 `/`** |
| ④ | 权限档位 | **必须由用户本人点选**：`设置 → Team（团队） → Bots → 具体 Bot → 权限`（或打开该 Bot → 右上角「**详情**」抽屉 → 权限），建议切「**完全权限**」减少弹窗 |

### C. 跨会话接力

按上表切换后发送对应语言 README 首屏同一句。重跑 `node scripts/update.mjs flow --json` 读本机进度，助手按需读 [18b](18b-prompt-stage2.md)。只有实际缺项才补，不重建已有团队、工作台或定时任务。

## 三、真实菜单导航中英对照（禁止编造菜单名）

| 要做什么 | 真实中文路径 | 英文对照 |
|---|---|---|
| 填 API Key 模型 | 设置 → 模型 → 提供商 | Settings → Models → Providers |
| 绑本机会员 CLI | 设置 → 模型 → 本地智能体（+ Bot 选 `Local agent`） | Settings → Models → Local agents |
| 改任意 Bot 权限/目录 | 设置 → Team（团队） → Bots → 具体 Bot（或 Bot 页右上角「详情」抽屉） | Settings → Team → Bots → `<Bot>` |
| 看 DS Bot 版本号 | 设置 → **About DS Bot（关于 DS Bot）** | Settings → About DS Bot |
| 手机扫码远程 | 设置 → 连接 → 手机 → 开启「手机访问」→「配对手机」→「显示二维码」 | Settings → Connections → Mobile |
| 切回 DSH 插件页 | 左下角 `⚙ → 经典 Agent 模式` → 左侧「插件」 | `⚙ → Classic Agent Mode` → Plugins |

> 版本升级后若菜单略有调整，让用户**截图确认**，严禁猜不存在的菜单项（例如不存在 `设置 → 权限 / 安全` 或 `设置 → Secrets`）。

### `0.4.12` 基线要点（最低要求 ≥ `0.4.12`）

- `0.4.10+`：原生支持本地 CLI 多账号自动切换与按「基础模型 + 思考强度」分档直选、右侧内置预览本地网页。
- `0.4.12`（强制基线）：修复从 `0.4.9` 及更早升级后的群聊历史重复重放与崩溃恢复丢图；正常 `/new-part` 换段时定时任务会自动延续（用 `schedule_list` 核对即可，见 `17-playbook/dsbot/sessions-and-schedules.md`）。

## 四、权限优先接力

小白 80% 的卡点不是不会操作，是系统/应用权限没放开。原则：**先开权限，再继续自动执行**。

| 平台 | 缺权限表现 | 引导话术（照读） |
|---|---|---|
| macOS | 读写目录被拒、屏幕/辅助功能受限 | 「打开 系统设置 → 隐私与安全性 → 完全磁盘访问权限，勾选 DeepSeek Harness，回我『开好了』。」 |
| Windows | UAC 弹窗、写目录被拒 | 「系统会弹管理员确认框，点『是』即可，点完回我『开好了』。」 |
| 通用 | 产品内审批卡片 | 「点卡片上的允许/同意，回我『开好了』。」 |

## 五、密钥安全边界（写死）

1. **录入**：新密钥/密码一律在**主 Bot 私聊的安全卡片（`request_secret`）**里录入，严禁贴进聊天记录。
2. **多 Bot / 本地 CLI 共用（2.0 主路径）**：不要裸依赖 `$DSH_SECRET_*`（本地 Agent CLI 子进程常收不到）；统一落盘本机 `0700/0600` 通用密钥文件 `~/.dsbot-hive/secrets/<NAME>`（Windows：`%USERPROFILE%\.dsbot-hive\secrets\<NAME>`），通过 `node <技能目录>/scripts/secret.mjs set <NAME> --from-env` / `run -- <cmd>` 使用（详见 `references/17-playbook/dsbot/env-and-secrets.md`）。工作台 `WORKBENCH_BOT_TOKEN` 由安装器自动写入。
3. 任何时候严禁打印、写日志、进 argv 或回显密钥明文。

## 六、故障处理四步与禁止自动执行清单

**固定四步**：① 只读诊断（读版本号、日志尾、只读检查）→ ② 出诊断单（含逐条修复与回滚命令）→ ③ 等用户明确点头 → ④ 先备份到 `~/.dsbot-hive/backups/` 再修复。

**🔴 绝对禁止未确认自动执行**：停宿主进程、跑 `doctor --fix` / `--force`、改运行中 `profiles/` 与 `state.json`、卸载/降级/覆盖本体、清空日志或把数据目录移入云同步盘。

## 七、本步验收清单

- [ ] 主 Bot 能正常对话，DS Bot 版本 ≥ `0.4.12`（`About DS Bot` 实测）
- [ ] 主 Bot 昵称/模型/总工作目录（`~/ai-team` 或 `D:\ai-team`）/权限 4 项已确认
- [ ] `state.json` 已记录环境与阶段进度，数据目录不在云同步盘里
- [ ] 用户清楚「新密钥走安全卡片 + 通用密钥文件，绝不贴聊天」及禁止自动执行清单
