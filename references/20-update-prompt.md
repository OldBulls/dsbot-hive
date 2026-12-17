# 20 · 2.0 升级提示词与更新指引

> 适用场景：已安装 1.x 工作台要平滑升到 2.0，或已是 2.0.x 要拉取最新技能与工作台增量更新。入口统一：`scripts/update.mjs`（一个脚本覆盖技能自更新、1.x→2.0 迁移路径 A、2.0.x 增量路径 B）。

## 一、升级提示词全文（直接发给主 Bot）

```text
帮我升级 dsbot-hive 技能和本地工作台，按 references/20-update-prompt.md 执行：

1. 先保护可能误放在技能目录里的个人经验，再更新技能本身：
   - **升级前先防丢个人经验**：若以前曾把个人踩坑文档误写进 `<技能目录>/references/17-playbook/`：
     · 文件系统（git）模式：`update.mjs self --on-dirty backup-reset` 会在重置前自动把 `references/17-playbook/` 中的本地新增/改动救援复制到 `~/.dsbot-hive/playbook-local/_rescued-from-skill/`；
     · DSH 插件模式（无 git）：**点击更新插件前，主 Bot 必须先检查 `<技能目录>/references/17-playbook/` 是否有用户自建文档，若有先复制到 `~/.dsbot-hive/playbook-local/` 再让用户更新**。
   - 运行 `node <技能目录>/scripts/update.mjs self`。
   - 如果输出提示 pluginManaged: true（说明当前是经 DeepSeek Harness 插件安装的 dsbot-hive），不要手动复制 ZIP 覆盖 node_modules：请切回 DSH 原生界面（左下角 ⚙ → 经典 Agent 模式 → 左侧「插件」→ 已安装插件 → dsbot-hive）更新；更新完先跑 `preflight.mjs --check-dsbot-runtime --json` 动态检测，若返回 `restart_required` 或插件未刷到新版，再完全退出（Windows 需右键右下角系统托盘图标点「退出 DeepSeek Harness」，切勿只点 ×）并重开 DeepSeek Harness 后复测。
   - 如果提示文件系统技能目录有本地改动，不要卡死：把三条出口（① backup-reset 备份到 ~/.dsbot-hive/backups/skill-<时间>/ 并救援 17-playbook 改动后重置［推荐］；② stash 暂存后拉取；③ 仅改动 .md 时的 merge-md 三方合并）用选择卡发给我，等我选完再继续。
   - 更新完后重新起子进程跑下一步，确保用新版脚本判定。
2. 跑只读检查：node <技能目录>/scripts/update.mjs check --json。
   - **先看 `pluginCompatibility` 字段**：若 `ok: false`（检测到旧版 `ds-bot < 0.4.12` 或不兼容的第三方插件与新 DSH 混搭），**立刻停下并按升级顺序铁律处理**：先把 DeepSeek Harness 升到最新并重启 → 紧接着把 `ds-bot` 升到兼容最新版（当前 `0.4.13`，至少 `>= 0.4.12`）→ 其他第三方插件（`dshmarket`、`dsh-growth-workbench` 等）升到兼容版本或卸载 → 核对版本与运行态后再继续。
   - 把检查结果翻译成一张中文清单发给我：当前技能与工作台版本、走哪条路径（1.x→2.0 架构迁移 / 2.0.x 增量更新 / 已是最新）、有没有残留的 -v2 目录或未完成切换标记、预计动哪些文件或表。
   - 等我回复确认后，再执行 apply。
3. 执行升级：node <技能目录>/scripts/update.mjs apply --target <工作台目录> --yes。
   - 严禁删除我的旧数据、严禁跳过备份、严禁降级版本。
   - 如果存在 .upgrade/conflicts/ 冲突文件，逐个用中文说明差异让我决定保留或采纳新版。
4. 同步 Bot 分组与位置（只调整分组归属，不破坏已有团队）：
   - 读取新版 `<技能目录>/templates/bot-roster.json` 的 `sections` 布局，调用 `list_bots` 按 `name` / `roleLabel` 匹配我现有的角色 Bot（**严禁改名、严禁新建、严禁删除、严禁改指令、严禁碰我自建的专属 Bot；主助理跳过不设分组**）。
   - 严格按 `1️⃣人知识库`（📚知识管家）→ `2️⃣研发小组`（📐系统架构、💻全栈研发、🚨对抗审计）→ `3️⃣内容小组`（💡增长策划、📝爆款文案、🎨视觉设计、🎬视频剪辑、📡社媒运营、🎯知乎增长）的 **1→2→3 顺序**与组内顺序，逐个调用 `update_bot(bot="<现有 Bot 名>", section="<准确分组名>")`（含 keycap 数字 emoji 且无空格；5 人核心团队仅有第 1、2 组，严禁为未安装的内容角色建空的第 3 组 `3️⃣内容小组`）；找不到的角色直接跳过并在回报里列出。
   - 完成后再用 `list_bots` 核对全部角色 Bot 的 `section` 与顺序：若侧栏分组顺序还不是 1→2→3，提示我在 DS Bot 侧栏分组菜单点「上移分组 / 下移分组」（`Move section up/down`）或拖动分组调整为 1→2→3；若留有旧的自建空分组，提示我可自行在分组菜单点「解散分组」或改名（**严禁由 Bot 强删**）。
5. 安全整合官方经验与个人经验（绝不覆盖/删除用户已沉淀经验）：
   - 先跑只读预演 `node <技能目录>/scripts/playbook-merge.mjs --dry-run --json`；若有官方新增/更新，先一句话告诉我本次会同步哪些官方经验，再运行 `node <技能目录>/scripts/playbook-merge.mjs --json`（自动备份 `~/.dsbot-hive/playbook-local/` 到 `~/.dsbot-hive/backups/playbook-<时间>/`，官方经验刷新至受管 `_official/` 并更新整合索引 `INDEX.md`，绝不改写或删除我根目录下的个人经验）。
   - 若结果中的 `topicOverlaps` 提示官方新经验与我的个人笔记属**同一主题**，由你做非破坏性语义整合：**完整保留我的原文，不删除不覆盖**，仅将官方补充作为单独小节或链接追加并标注来源与版本；若有冲突保留双方并在回报里点出让我拍板。
   - 汇报：「官方新增 X 条 / 更新 Y 条已安全并入，你原有的 Z 篇个人经验完整保留」。
6. 老版本升级后「补装 + 补引导」体检（1.x→2.0 与 2.0.x 增量两条路径都必须执行）：
   - 运行只读体检 `node <技能目录>/scripts/upgrade-audit.mjs --json`（如工作台在自定义路径附 `--target <工作台目录>`），逐项核对真实落盘（技能完整性、A 类依赖技能与历史误装排除项、工作台代数与健康、知识库 7+1 骨架/私密库/模板与工作台绑定、经验整合、s0–s7 真实产物一致性、运行态与插件兼容）。老 2.0 用户若此前曾用 `--folders-count` 完成 `s4-xpan`（旧版 `state.json` 未写入证据摘要），体检会要求复验一次 `s4-xpan`（非会员可直接 `skip`），属正常引导。
   - 本地视频转写按分册 29 查看 `localTranscription`（安装完 FFmpeg 后重跑 `node <技能目录>/scripts/local-transcribe.mjs probe --json`）。默认 large-v3 约 2.9 GB，硬件门槛更高，不自动改用 small。达标且已有缓存直接预热试转，缺包或模型先说明体积与用途，征得同意后再自动安装。未达标或暂缓均不阻断底座。
   - **不得只贴报告不处理**：① 能自动补的立刻补齐（缺 A 类技能跑 `install-skills.mjs --only ...`；缺知识库骨架/模板跑 `init-kb-vault.mjs --vault ... --bind-workbench ...` 非破坏性补齐；工作台未绑定跑 `install-workbench.mjs --bind-kb-vault`；经验未整合跑 `playbook-merge.mjs`；Bot 缺失或分组未对齐按第 4 步 `update_bot` 补齐）；② 需我配合/确认的项（Bot 权限、模型、扫码登录、手机远程、平台检测、定时任务、历史误装排除技能移除、旧版引导缺陷等）逐项分步引导补齐，只补缺的、绝不重做已正确的部分；③ 体检报告中的**受限可选 Skill**（`dbskill`、`lieflat-less-ai-tone`）列为可选项、**未装不算缺失**——向我简要提示「**不打包 ≠ 不推荐：这些可选 Skill 需经你明确授权并安装后，才能体验完整功能（与作者本机一致）；不装不影响底座搭建与日常使用。**」，只有在我明确说要装并确认许可摘要后，才运行 `node <技能目录>/scripts/install-skills.mjs --install-restricted <名或来源> --user-authorized` 从官方上游装到我本机（装完提示「已授权安装后可体验完整功能」与仅限本机使用）。
   - 内容与配图见[分册 30](30-content-visual-skill-pack.md)。四个宝玉技能与 `copy-editing` 属 A 类。受限的 `dbskill` 锁表重点列 18 项 / 上游 40 套（含总控），包括共鸣诊断与口播检查。只按我明确授权的名称安装，不能用全装命令代替。
   - 补装与补引导全部通过后，若 `update.mjs check --json` 提示 `stateCtl.needMigrate: true`（或 `state.json` 记录版本落后于当前技能版本），执行收尾命令 `node <技能目录>/scripts/state-ctl.mjs migrate` 将 `state.json.skillVersion` 刷新至当前版本，并再跑一次 `upgrade-audit.mjs --json` 确认零缺失、零版本滞后。
   - 结束后确认工作台首页与 `/api/health` 返回 200、旧账号仍可登录、单测全绿，汇报补装项数、补引导项数、报告路径与回滚命令，最后一行明确写：**`升级体检完成`**。
```

## 二、命令行速查

```bash
# 1. 更新技能本身（脏工作区支持 backup-reset | stash | merge-md 三出口）
node <技能目录>/scripts/update.mjs self [--on-dirty backup-reset|stash|merge-md]

# 2. 只读检测技能、全部工作台与 state.json 迁移需求
node <技能目录>/scripts/update.mjs check [--target <工作台目录>] [--json]

# 3. 执行升级（支持 --dry-run 预演）
node <技能目录>/scripts/update.mjs apply --target <工作台目录> [--yes] [--dry-run]

# 4. 安全整合官方经验与个人经验（--dry-run 预演 / 默认落盘并先备份）
node <技能目录>/scripts/playbook-merge.mjs [--dry-run] [--json]

# 5. 老版本升级后「补装 + 补引导」只读体检
node <技能目录>/scripts/upgrade-audit.mjs [--target <工作台目录>] [--json]

# 6. 升级体检全部通过后刷新 state.json 版本基线（消除旧版本滞后提示）
node <技能目录>/scripts/state-ctl.mjs migrate

# 7. 可选：用户阅读许可并明确授权后，从官方上游安装受限 Skill 到本机（绝不随包分发）
node <技能目录>/scripts/install-skills.mjs --install-restricted <名或来源> --user-authorized [--dry-run]
```

## 三、两条升级路径一览

| 路径 | 触发条件 | 核心保障 |
|---|---|---|
| **路径 A：1.x → 2.0** | 无 `.workbench/installed.json` 或 `schema === 1` | ① 先完整备份目录与 `VACUUM INTO` 数据库到 `~/.dsbot-hive/backups/`；② 残留 `-v2` 自动改名 `-v2-stale-<ts>` 不卡死；③ 字段级迁移 `config.json`（保留旧管理员/Bot 认证哈希、权限 `0600`）；④ 保留 `sessions` 与业务数据并幂等迁移 `automation_* → works`；⑤ 写 `.workbench-switch-<ts>.json` 原子切换，中断可自动恢复 |
| **路径 B：2.0.x 增量** | `installed.json.schema === 2` 且有新版本 | 复用 `scripts/upgrade-workbench.mjs` 三方 sha256 判定：本地未改的覆盖、本地改过的进 `.upgrade/conflicts/`、仅读写 `.workbench/installed.json`（残留旧 `state.json` 自动归档为 `state.json.1x-bak`）、跑迁移与全量单测，失败自动回滚 |

## 四、重要约定

- **版本基准单轨化**：2.0 工作台版本只认 `<工作台目录>/.workbench/installed.json`，且强制校对整数 `schema`（绝不降级；若工作台代数高于当前技能，先跑 `update.mjs self`）。
- **个人经验别写进技能目录**：自己的踩坑记录请写在 `~/.dsbot-hive/playbook-local/` 或个人知识库里，保持技能目录干净，日后升级一路绿灯。
- **升级顺序铁律与闪退恢复**：如涉及宿主或插件升级，必须严格按顺序——**先把 DeepSeek Harness 升到最新并重启 → 紧接着把 `ds-bot` 升到兼容的最新版（当前 `0.4.13`，至少 `>= 0.4.12`）→ 其他第三方插件（`dshmarket`、`dsh-growth-workbench` 等）一并升到兼容版本或卸载 → 运行 `preflight.mjs --check-plugin-compat --json` 与 `--check-dsbot-runtime --json` 核对版本与运行态**。禁止在旧 DSH 上先装新版插件，也不要把新 DSH 与旧插件长期混搭（可能被跳过或闪退）；升级 DSH 后若首次启动因旧插件闪退，先从官方恢复路径清理/停用旧插件，再进插件页逐个升回最新版。
- **插件更新后动态检测**：如同时更新了 `ds-bot` 或 `dsbot-hive` 插件，先运行 `node <技能目录>/scripts/preflight.mjs --check-dsbot-runtime --json` 核对当前运行态：输出 `active_ready` 且无需重新登录则可直接继续；输出 `restart_required`（存在待重载标记或版本滞后）时再**完全退出（Windows 必须右键右下角系统托盘图标点「退出 DeepSeek Harness」，勿只点窗口右上角 ×）并重新打开 DeepSeek Harness** 后复测；切勿手工解压 ZIP 覆盖 `node_modules/dsbot-hive`。
