---
name: dsbot-hive
description: 个人 AI 团队与知识库底座搭建向导（dsbot-hive）。当用户想从零安装 DeepSeek Harness / DS Bot、搭建「多 Bot 协作 + Obsidian 知识库 + 网页剪藏 + 本机按需备份（可选加密与异地副本）/手机远程/开机自启」底座、做 1.0→2.0 增量升级、排查多版本 Node/Python/CLI 环境、装 Skill 与插件、或了解知识库目录用法时触发。适配 Windows / macOS / Linux 与任意高低能力模型/Agent。
---

# 个人 AI 团队与知识库底座搭建向导（2.0 唯一主线 · 2.23.0）

## 何时用

随包编排器位于已核底座的 templates/skill-orchestrator。纯问询直接答，混合请求保留动作。只找当前步骤，核对来源后单件加载。同会话原文仍在且版本未变才复用。外部依赖缺失、撤挂、停用或归属不明时停在对应步骤，不自动补写。首次取件无需编排器。已验安装由助手按需读该目录的 SKILL.md，再按分册 32 执行。

- 用户说「帮我搭一套 AI 助手 / 想有自己的知识库 / 装个 AI 团队」。
- 用户环境混乱，需要先体检再决定装什么，或要做 1.0 → 2.0 / 2.0.x 增量升级。
- 用户问「我的知识库怎么分类 / 某个目录干什么用」。

## 第零步 · 安装、续装、升级共用入口

> 请从官方 GitHub 仓库 https://github.com/OldBulls/dsbot-hive 读取最新稳定版和校验信息并自行核对，自动为我安装、续装、升级或补齐 DS Bot 蜂群。保留我的数据、修改和删停选择，需要确认或授权时再问我。

仅按 [官方版本清单执行卡](references/20-update-prompt.md) 处理。助手从官方 GitHub 仓库读取最新稳定版的版本清单与校验信息并自行核对；缺失或不符即停止，不运行旧升级器，不启动服务，不回退。学员不用选包、找路径、执行命令或切换提示词。更换助手仍从相同原句进入。

经验证的文件安装只是一个阶段。交接后核对原号、实际目标、已完成步骤和主动删停，再按 [接续顺序](references/18-install-v2-stages.md) 补首个未完成项。以下分册只在相应阶段按需查阅，不得绕过官方版本清单。

旧版诊断仅用于核对后的只读核对，`node scripts/update.mjs flow --json` 不提供写入许可。
- 初装或续装走 `references/18-install-v2-stages.md` 首缺阶段。裸 Agent 最多执行 0–1（18a），切换按 02。主 Bot 从首缺阶段原地继续（18a、18b）。已有工作台不重装，先查团队和任务再补缺，不重问已拒绝项。
- 增量与复核按 08、20。按 next 说明逐项计数和恢复方法，缺少本轮本人确认则停在预演。每步复跑，只有 ok、completed 同真、status 为 complete 且退出 0 才能报完成。

## 唯一安装顺序（2.0 铁律，严禁提前或倒挂）

1. **离线底座**：只按官方仓库的版本清单核验，苹果芯片、Node 26.13.0、Python 3.11 与系统编译器。
2. **阶段 0–1（`s0-probe` → `s1-install`）**：探环境（含双副本检查 `W-SKILL-DUAL`）、确认模型来源、选定总工作目录（`~/ai-team` / `D:\ai-team`）、进 DS Bot 主 Bot 并配好 4 项基础信息。
3. **阶段 2（`s2-workbench`）**：通过管理器确认工作台实际运行与业务复读，不自动启用任务。
4. **阶段 3（`s3-deps`）**：按需核实软件与授权安装的技能（Git / Obsidian / ego-lite / FFmpeg / yt-dlp / `install-skills.mjs --all`），核对 Python 版本（完整验收必需，本地 OCR 与转写另验）。按分册 18 先读 `vaultPath`、`privateVaultPath`、`noPrivateVault` 和工作台绑定，保留自定义路径与拒绝选择。用 `scripts/init-kb-vault.mjs` **仅补缺失的 7+1 骨架与模板，回读绑定，增强服务另验**，引导用户完成 Obsidian 与 ego-lite 首启并讲清 7 目录用法。
5. **阶段 4（`s4-xpan`，唯一可跳过）**：XPAN MCP（严格按 `04g` + `04l` 红框图文：明文页只点「仅复制密钥」、管理页先发 URL、再安全卡片收纯 `xpan_mcp_...` 密钥）。
6. **阶段 5–6（`s5-team` → `s6-verify`）**：按「5 人核心团队 / 11 人完整团队」建 Bot 团队（全员 `work_dir` = 总工作目录，按真实路径 `设置 → Team（团队） → Bots → 具体 Bot` 手动设「完全权限」）→ 跑 14 项验收。
7. **阶段 7（`s7-first-run`，全部后置项放最后）**：手机远程（可选 `04d`）→ **经同意且已安装时用 ego-lite 打开启用的平台让用户扫码登录并自动获取账号 ID**（严禁让用户自己找 ID）→ 可选发布自动检测（默认跳过）→ 建首个项目群 → **最后按 `22` 配日常定时任务**（安装全程严禁调 `schedule_create` 建进度汇报类临时定时任务）。

## 路由表（共 58 篇分册，每篇 ≤150 行）

一轮一步，只读当前步骤需要的分册。

| 场景 / 阶段 | 只读这一份 | 说明 |
|---|---|---|
| 2.0 唯一主线 | `references/18-install-v2-stages.md`；`18a-prompt-stage1.md`；`18b-prompt-stage2.md` | 阶段 0–7 路由表、前置链、助手执行单与同句交接卡片（单机闭环） |
| 宿主对照 / 门禁 | `references/00-deployment-fork.md`；`references/01-env-and-model-tiering.md` | 桌面版 vs CLI 版宿主对照、三系统门槛、`<技能目录>` 与 `state-ctl` |
| Win / Linux 专项 | `references/09-windows-linux-ops-guide.md` | Windows 避 C 盘 / 托盘退出 / 非 ASCII 路径、Linux 包选型 |
| DS Bot 首配 / 菜单 | `references/02-dsbot-setup-and-upgrade.md` | 主 Bot 4 项自检、真实导航词、从 DS Bot 切回 DSH 插件页、权限接力 |
| 建队 / 蓝图 | `references/14-team-bootstrap-execution.md`；`references/03-multi-bot-blueprint.md` | 5 人核心团队 / 11 人完整团队建队、`work_dir` 与权限清单、群公告与记忆分层 |
| 知识库 / 剪藏 / 备份 | `references/04a-obsidian-install-and-cli.md`；`04b-obsidian-dirs-and-clipper.md`；`04c-kb-tiers-and-cold-backup.md` | 装 Obsidian/CLI、配合 `scripts/init-kb-vault.mjs` 建 7+1 库与讲目录、本机按需备份 |
| 知识库总览与规范 | `references/04h-bases-knowledge-overview.md`；`references/04i-kb-note-schema.md` | Obsidian Bases 总览视图、frontmatter 与四类笔记模板 |
| XPAN MCP（可选） | `references/04g-xpan-mcp-setup.md`；`references/04l-xpan-mcp-key-guide.md` | 严格「先 URL 后安全卡片」接入 + PC/手机 13 张红框图文申请重置指引 |
| 技能清单与挂载 | `references/05-skills-and-plugins-catalog.md`；`references/16-skill-attachment-matrix.md` | `SKILL.lock` 锁表、隔离区安全扫描、本机技能 vs DS Bot 共享能力 |
| 手机远程 / 工作台 | `references/04d-mobile-remote-access.md`；`references/06-workbench-extension-slot.md` | 官方 DS Bot 手机 App（Phone link）、2.0 工作台母版与只读契约 |
| 定时任务 / 开箱 | `references/22-scheduled-task-templates.md`；`references/12-quickstart-playbook-and-prompts.md` | 阶段 7 四套跨平台定时任务模板、工作台 `wb.mjs heartbeat` 心跳看门狗与开箱提示词 |
| 创作专项规范 | `references/04j-platform-visual-specs.md`；`13-image-generation-capability.md`；`04k-zhihu-anti-ai-rules.md`；`21-inspiration-pool-gates.md` | 先用 `scripts/probe-image-gen.mjs` 探测，再按分册 13 用 `scripts/imagegen-route.mjs` 选通道。五平台视觉规格、知乎 AI 风控警示与手写参考、灵感池防污染与准入门禁 |
| 自录音色（可选） | `references/23-voice-cloning-optional-guide.md` | 自己录参考音并配置本地克隆音色（可选进阶；不装不影响底座与日常使用） |
| 封面模板库（可选） | `references/24-cover-template-library-guide.md` | 围绕自有品牌建封面模板库，经 `wb.mjs cover` 按 90/10 分流与轮换动态选型渲染及重点稿沉淀（可选；零内置作者素材） |
| 视频导演编排与质量门禁（可选） | `references/25-director-cut-studio.md` | 参考片拆解、导演板与关键帧验真、导演内置 12 张机制卡、随包镜像 16 张、双模式组件门禁（配 `templates/video-components/` 55+157 官方白名单组件库）与直调状态机（可选；最高到本地待审草稿，不代发布） |
| 剪辑交接与审片返工（按需） | `references/46-ai-edit-brief-handbook.md` | 派活、解释术语或返工时查四段交接、11 组术语与审片六看 |
| 多平台粉丝快照采集（可选） | `references/26-follower-snapshot-guide.md` | 登录后用 ego-lite 采集多平台真实粉丝数，经工作台跨平台 CLI 写入「粉丝增长」看板（不预建定时任务、零 Token 暴露） |
| 视频出片音频与安全区门禁（可选） | `references/27-video-render-audio-qa.md` | 内置可选 SOP（采纳即全量执行，无随包脚本由 Bot 按契约生成临时脚本实跑留档）：声线基线不改参、无偏盲转、100% 逐句监听表（`earshot` 可选、未装走 `ffmpeg` + 人工听审兜底）、20:9 安全区与单行字幕、原生章节及组件库用法 |
| 产品七拍 A/B-Roll 与视频深看飞轮（可选） | `references/28-video-flywheel-and-ab-roll-guide.md` | 授权参考片先用 `scripts/fetch-ego-media.mjs` 按平台取字幕或音频，需画面加 --media video。55 组件（`v0.8.0`）+ 157 镜头卡索引只读 Top-3 推荐、产品简报与七拍 A/B-Roll 证据门禁、`flywheel-digest` L0 离线深看拆片与双端哈希同步体检 |
| 本地转写、视频依赖体检（低频按需） | `references/29-local-transcription.md`、`references/38-video-extraction-deps.md` | 默认 large-v3，下载先授权，不自动降级。OCR 可选 |
| Google Flow 按需空镜/B-roll（可选进阶） | `references/39-google-flow-optional-broll.md` | 只读 `probe`/`doctor`、每日免费额度优先与降档、审批闸门、全分辨率+3–4× 裁剪 QC 与原声静音；未开通不阻断主流程 |
| 人像抠像（外置可选，商用合规） | `references/40-portrait-matting.md` | 绿幕 FFmpeg 零下载直出，或经明确授权安装私密 ONNX 环境（MODNet 视频防抖 / BiRefNet-Lite 封面，Apache-2.0 / MIT）；未装不阻断主流程 |
| 英文识别与双语字幕（外置可选，零依赖） | `references/41-bilingual-subtitles.md` | MIT `faster-whisper` 词级英文/混说本地转写 + 确定性中英双语断行、多格式导出、跨平台免转义烧录与 `video-qc v0.7.0` 零漂移门禁；未装不阻断主流程 |
| 网页动效与反模板视觉参考（按需） | `references/42-motion-design-references.md` | 6 个高审美动效站分场景选站路由、商用许可红绿灯与 `finesse-ui` 实现映射（`/icons` 仅查图标名、不点复制） |
| 视觉灵感六库与核权检索（随包按需） | `references/43-visual-inspiration.md` | 随包 MIT `visual-inspiration`（配色/构图/排版/动效/镜头/提示词六库），离线原创推导、受控公开线索与 `node:sqlite` 安装树外个人库；纯改稿或明确跳过时不触发 |
| 公众号格式检查与来源登记（随包本地门禁） | `references/44-wechat-format-and-source-gate.md` | 工作台纯标准库 `wb.mjs wechat check\|source\|preflight`：5 大组 12 条格式/去知乎化/封面/短段/标点/配图规则 + 来源登记双向哈希与 `prefill-check` 联锁 |
| 剪映 / CapCut 草稿导出（外置可选，零依赖） | `references/45-jianying-draft-export.md` | 纯 Node 标准库 `scripts/draft-export.mjs`（`probe\|build\|validate`）：正向导出剪映 12.0+ / CapCut 明文草稿包（视频+口播+BGM+双语双文字轨 0ms 零漂移+自包含媒体+外源保护） |
| 中文成稿、配图与口播 | `references/30-content-visual-skill-pack.md` | zh-draft-polish 单独主改，纯排版不改稿。生图先读分册 13 |
| 五平台草稿预填与刷新验真 | `references/31-draft-prefill-and-verify.md` | 默认覆盖五平台（知乎仅作选题来源，严防 7 天封禁风险）。按分册 04j 备图，只存草稿，刷新后逐张验图并核对全文与位置，本人发布后再回填正式链接 |
| 同类技能协作与取舍 | `references/32-skill-collaboration-and-selection.md` | 见分册 32：分工角色、协作方法与按交付物互斥 |
| 参考片拆解后的豆包 CLI 第二意见 | `references/33-doubao-cli-second-opinion.md` | 首次进入拆解先查偏好，未设置先询问。默认关闭，材料获准外发后才使用。只核对补充和分歧，不进入门禁 |
| 原子积木文案引擎 | `references/34-copy-atomic-blocks.md` | 自动修稿复测，默认在适配前暂停一次 |
| 抖音拆解、原文还原与展厅选镜 | `references/35-douyin-video-deconstruct.md` | 先还原口播和画面，再分离事实与推演。选镜见分册 28 |
| 本地助手装好后读不到知识库、项目或技能 | `references/36-local-cli-sandbox-readonly.md` | 可选运行 `node scripts/local-cli-sandbox.mjs --probe`，展示预演清单后问一次，可拒绝。仅明确同意后添加只读规则 |
| 需求校准、对标准入与增长复盘（低频按需） | `references/37-demand-calibration-and-benchmark-gate.md` | 沿用已有线索和指标，按需选用三份模板 |
| 前端与项目前检 | `references/10-frontend-html-mobile-rules.md`；`11-mobile-foldable-and-pwa-guide.md`；`04f-github-and-workspace-permissions.md` | H5/PWA 布局红线、五形态审图、Git/GitHub 与工作目录规范 |
| 报错自愈 / 升级 | `references/19-self-heal.md`；`15-script-troubleshooting.md`；`20-update-prompt.md`；`08-incremental-upgrade.md`；`07-error-codes-and-evolution.md` | 5 类高频自愈、六类脚本排障、1.x→2.0 与 2.0.x 增量升级 |
| 实战经验库 | `references/17-playbook/README.md`；`references/17-playbook/platforms/xiaohongshu.md` | 平台红线（小红书反「推广其他平台」违规自查、知乎养号、视频号采集）、知识库与 DS Bot 运行时差异（`dsbot/env-and-secrets.md`、`sessions-and-schedules.md`） |

## 交付验收

重要设计、开发、架构文档和每项功能完成后，单独委派全局「对抗审计」独立复核。逐项列出 P0 必须修、P1 应该改、P2 建议改的证据和数量。P0/P1/P2 全部为零且关键验收有证据才判通过。任何一级有问题都退回原作者修改，再由独立审计复审。未通过不得交付或上线。

## 安全红线与状态机铁律（写死，任何情况不许破）

1. **不自动执行高危操作**：不停宿主进程、不跑 `doctor --fix`、不改运行中 `profiles/` 与 `state.json`、不擅自升级/卸载本体；只做「只读诊断 → 出诊断单与回滚命令 → 用户点头 → 外部备份 → 再执行」。
2. **绝不泄露密钥明文**：新密钥一律经安全卡片（`request_secret`）录入；多 Bot/本地 CLI 共用统一落 `~/.dsbot-hive/secrets/<NAME>`（`0700/0600`），通过 `scripts/secret.mjs`（`--stdin` / `--from-env` / `run`）使用，绝不进聊天、日志、argv 或仓库。
3. **不外发用户数据、不动既有资产**：只写授权目录；改前先读；删移前核对解析后的绝对路径；安装过程绝不建临时定时任务。
4. **单写与客观验真**：`~/.dsbot-hive/state.json`（`0600`）只由 `scripts/state-ctl.mjs` 写，AI 只读不手写；每步先跑 `preflight --stage <N> --json`，结束必跑带完整参数的 `state-ctl verify-and-advance` 才推进。
5. 每次只让用户执行一个动作，发现多个副本时保持现状并核实来源。

---

作者联系方式：微信公众号：程臻的AI笔记
