---
name: dsbot-hive
description: 个人 AI 团队与知识库底座搭建向导（dsbot-hive）。当用户想从零安装 DeepSeek Harness / DS Bot、搭建「多 Bot 协作 + Obsidian 知识库 + 网页剪藏 + 本机自动备份（可选加密与异地副本）/手机远程/开机自启」底座、做 1.0→2.0 增量升级、排查多版本 Node/Python/CLI 环境、装 Skill 与插件、或了解知识库目录用法时触发。适配 Windows / macOS / Linux 与任意高低能力模型/Agent。
---

# 个人 AI 团队与知识库底座搭建向导

## 何时用

- 用户说「帮我搭一套 AI 助手 / 想有自己的知识库 / 装个 AI 团队」。
- 用户环境混乱，需要先体检再决定装什么。
- 用户问「我的知识库怎么分类 / 某个目录干什么用」。

## 第零步：首次安装 vs 增量升级（必做，先分叉）

**先看本机有没有 `~/.dsbot-hive/state.json`**（Windows：`%USERPROFILE%\.dsbot-hive\state.json`）以及目标工作台目录有没有 **`.workbench/installed.json`**：

- **都没有** → 首次安装：2.0 推荐直接走两段式引导（先读 `references/18a-prompt-stage1.md` / `references/18-install-v2-stages.md`），也可继续往下走「第零步 → 十一步」。
- **已有 `.workbench/installed.json` 或已完成首次安装的 `state.json`** → **升级 / 迁移**：优先跑 `node scripts/update.mjs check --json`（读 `references/20-update-prompt.md` 或 `references/08-incremental-upgrade.md`），不要再走首次安装流程。
- **有 `state.json` 但未完成**（中途断了）→ 先跑 `node scripts/state-ctl.mjs read`，按 `completedSteps` 从断点续跑，不重装已完成项。

🔴 增量升级**只增不删**：绝不删除或覆盖学员已有/自建的 Bot、笔记、密钥。

## 第一步：先判路线（必做，不许跳）

问用户一句：**「你愿意装命令行工具吗？」**

- 不愿意 / 不确定 → **路线 A：桌面独立安装包**（免装 Node、免命令行，支持官方手机 App 远程，推荐 90% 的人）
- 愿意且本机已有命令行环境 → **路线 B：命令行 + 插件**（Linux 无桌面 / 深度自动化）

两条路线的数据目录**完全不同**，混装会出现「Bot 和记忆都消失了」的错觉。分叉细节、双验收清单、Skill 物理投放路径：**只读 `references/00-deployment-fork.md`**。

## 执行骨架（12 步，每步验真后才下一步）

1. 定路线 → 2. 探环境 → 3. 装本体（并判是否已在 DS Bot 内、做主 Bot（左侧栏最顶部 `Main Bot` 卡片）首配自检、切窗后二次发提示词接力）→ 4. 配模型槽位 → 5. 建 Bot 阵型 → 6. 装 Obsidian → 7. 建目录骨架 → 8. 配剪藏 → 9. 选知识库档位 → 10. 装第三方 Skill → 11. 可选增强（开机自启 / 手机远程）→ 12. 收尾讲目录

**路由表（一轮一步：只读当前步骤那 1 篇，严禁一次全读；每篇 ≤150 行，读完再进下一步）**

| 步 | 只读这一份 | 什么时候读 |
|---|---|---|
| 1 | `references/00-deployment-fork.md` | 决定 A / B 之前 |
| 2 | `references/01-env-and-model-tiering.md` | 跑检测脚本前 |
| 2/3/6 | `references/09-windows-linux-ops-guide.md` | Windows / Linux 上做这几步时（中文用户名、避 C 盘、`pwsh` 乱码、包选型、SSH/凭据） |
| 3 | `references/02-dsbot-setup-and-upgrade.md` | 装本体、修权限、升级；**含智能检测是否在 DS Bot 内 + 主 Bot（最顶部 `Main Bot` 卡片）首配自检 + 切入后二次发提示词接力** |
| 4-5 | `references/03-multi-bot-blueprint.md` | 建 Bot、建群、注入团队记忆 |
| 6 | `references/04a-obsidian-install-and-cli.md` | 装 Obsidian 与命令行 |
| 7-8 | `references/04b-obsidian-dirs-and-clipper.md` | 建目录、配剪藏、讲目录 |
| 8b | `references/04h-bases-knowledge-overview.md` | 想让知识库有「总览表格」时（Obsidian 内置 Bases，零插件、七个视图） |
| 8c | `references/04i-kb-note-schema.md` | 新建知识库笔记前（frontmatter 字段、目录对照、四类模板、写作约定） |
| 出图 | `references/04j-platform-visual-specs.md`；`references/13-image-generation-capability.md` | 做封面/配图前：先探生图能力（L0–L3），再按六平台尺寸与张数口径出图 |
| 知乎防折 | `references/04k-zhihu-anti-ai-rules.md` | 写稿与预填知乎草稿前必读（交给 `🎯知乎增长` 写稿、`📡社媒运营` 预填，两边共用）：5 类 11 条防 AI 折叠规则、粘贴去符号与内链卡片 SOP |
| 9 | `references/04c-kb-tiers-and-cold-backup.md` | 选知识库档位、配本机备份（可选异地副本） |
| 10 / 装技能 | `references/05-skills-and-plugins-catalog.md`；`references/16-skill-attachment-matrix.md` | 装第三方 Skill / 插件（锁表 + 隔离扫描），或查「能力→Skill→Bot」挂载矩阵与自装引导 |
| 11 | `references/04d-mobile-remote-access.md` | 可选：手机远程（官方 DS Bot 手机 App 扫码，Phone link） |
| 12 | `references/06-workbench-extension-slot.md`；`references/10-frontend-html-mobile-rules.md`；`references/11-mobile-foldable-and-pwa-guide.md` | 接通用工作台 / 做网页与 H5 / 折叠屏与 PWA 前（布局动效、移动端防放大、五档设备与 manifest） |
| 开箱 | `references/12-quickstart-playbook-and-prompts.md` | 学员装完要立刻开跑时（五步编排 + 五套开场提示词 + 日周月定时） |
| 建队 | `references/14-team-bootstrap-execution.md` | 学员说「帮我搭多 Bot 团队」时（有工具自动建 / 无工具出手工清单，含槽位、权限、群公告、验收） |
| 可选增值 / 开发前 | `references/04g-xpan-mcp-setup.md`；`references/04f-github-and-workspace-permissions.md` | 接 XPAN MCP（作者自研可选服务，不捆绑）/ 做项目前配 Git、工作目录与权限 |
| 升级 / 报错 | `references/08-incremental-upgrade.md`；`references/07-error-codes-and-evolution.md` | 已有 `state.json` 要升级（**替代**首次安装）或遇到报错分诊 |
| 经验库 | `references/17-playbook/README.md` | 遇到平台限流/折叠、知识库踩坑、DS Bot 权限/全 CLI 通用密钥文件（`dsbot/env-and-secrets.md` + `scripts/secret.mjs`）、内容生产闭环问题时先查这里 |
| 灵感池 / 准入 | `references/21-inspiration-pool-gates.md` | 做「知识库 → 灵感池 → 自动选题 → 派单」前：防污染双层过滤、选题准入门禁、可配置模板 |
| 定时任务 | `references/22-scheduled-task-templates.md` | 阶段 7 或搭建每日/每周定时任务时：建任务铁律（`target=this_session` + `schedule_list` 验真）与 4 套可复制模板 |
| 2.0 引导 | `references/18-install-v2-stages.md`；`references/18a-prompt-stage1.md`；`references/18b-prompt-stage2.md` | 2.0 阶段 0–7 安装引导、路由表、两段式提示词与交接卡片（单机零外置存储默认闭环） |
| 报错自愈 | `references/19-self-heal.md` | 命令失败时按 5 类高频 + E699 精简自愈手册分诊与重试（配套 `scripts/lib/heal.mjs`） |
| 2.0 升级 | `references/20-update-prompt.md` | 1.x→2.0 迁移或 2.0.x 增量升级（`scripts/update.mjs self / check / apply`）与升级提示词 |

## 安全红线（写死，任何情况不许破）

1. **不自动执行高危操作**：不停宿主进程、不跑 `doctor --fix`、不改运行中环境的 `profiles/` 与 `state.json`、不擅自升级/卸载本体。只做**只读诊断 → 出诊断单与逐条回滚命令 → 用户明确点头 → 先备份到数据目录之外 → 才执行**。
2. **绝不泄露密钥明文**：严禁把密钥贴进聊天、打印到终端输出、写进日志/笔记或提交进仓库。需要让多个 Bot 与本地 CLI 共用密钥时，统一存入本机 `0700/0600` 通用密钥文件（`~/.dsbot-hive/secrets/<KEY_NAME>`），通过 `scripts/secret.mjs`（`set` 仅走 stdin、`run -- <cmd>` 注入子进程、`list` 只看状态）按需使用；详见 `references/17-playbook/dsbot/env-and-secrets.md`。
3. **不外发用户数据**：不上传知识库、不把本机路径与用户名写进报告、不在对外文案里出现真实公网 IP。
4. **不动用户的既有资产**：只写被授权的目录；改文件前先读；删除或移动前确认解析后的绝对路径就是要动的那个目标。

## 状态机铁律

- 进度只存在于 `~/.dsbot-hive/state.json`（Windows：`%USERPROFILE%\.dsbot-hive\state.json`），权限 0600，**绝不存密钥或用户名明文**。
- **单写铁律**：`state.json` 只由 `scripts/state-ctl.mjs`（或 `.sh` / `.ps1` 包装）写；**AI 只能读，不许自己写**，更不许凭空宣布「这一步完成了」。完整子命令与 `--step` 前置顺序见 `references/00-deployment-fork.md` 第九节。
- 每步必须过客观验真：跑对应 `verify` 命令，**解析真实输出文本**（不是只看退出码 0），通过后脚本才推进。
- 跳步 = 危险。发现 `state.json` 与现场不一致，停下重新探环境，别硬着头皮往下装。
- 版本锁定：记录的 Skill 版本与学员环境绑定；升级要按版本迁移说明走，不覆盖在读进度。

## 语气、节奏与跨 Agent / 弱模型防跑偏协议

- 细而不啰嗦：每步只给 1–3 行短指令，**一次只让用户做一个动作**，做完立刻验真；界面路径优先给中文（首次英文配中文对照）。
- **任何模型/Agent 严格遵守一轮一步**：每次只读路由表里当前步骤那 **1 篇** `references/`，只执行 1 个脚本或只问 1 个问题，严禁凭记忆编造命令或连跳多步。
- **无命令权限/沙箱拦截降级**：若当前 Agent 不能直接运行终端命令，立刻把精确单行命令发给用户复制执行，用户贴回真实输出后再继续，绝不卡死也不假装成功。
- **自装闭环与收尾**：确保 `dsbot-hive` 自身已落盘到 `~/.agents/skills/dsbot-hive/` 或已通过 DeepSeek Harness 插件索引安装（两种方式二选一勿重复，否则文件系统副本 `rank=500` 会覆盖插件版 `rank=600`），装完必须按 `references/04b-obsidian-dirs-and-clipper.md` 讲清主库 7 大目录与独立私密库用法。

---

作者联系方式：微信公众号：程臻的AI笔记
