# 17 · 实战经验库

> 这里放的是**踩过坑之后才知道**的结论，不是通用理论。

## 为什么要有这个目录

平台规则在变、工具在变、坑也在变。光靠官方文档和通用教程，你会反复踩同样的坑。

所以每次我们真实踩到一个坑并解决，就把结论写进这里，**跟着 Skill 一起发出去**——后来的人不用再踩一遍。

## 怎么组织

| 位置 | 收什么 |
|---|---|
| `platforms/` | 各平台的审核、限流、折叠、养号、发稿节奏 |
| `knowledge-base/` | 知识库同步、修复、踩坑 |
| `workbench/` | 工作台使用与运维 |
| `dsbot/` | DS Bot 自身的运行时规则：权限档位、换段、定时任务 |

## 写作规则

1. **只写结论和动作，不写故事**——每一条要能直接照着做
2. **写清适用前提**：哪个平台、什么账号状态、什么时间点
3. **标失效风险**：平台规则会变，过期的经验要标「可能已失效，待复核」
4. **能用表格就用表格**，别写大段散文

## 更新机制与分层约定（官方只读 vs 个人沉淀）

- **官方经验（本目录，只读随版发货）**：`<技能目录>/references/17-playbook/**` 随每次 Skill 发版自动更新；**切勿把个人笔记直接写进已安装的技能目录**（否则升级会被覆盖或阻塞）。
- **个人经验（独立保留，升级永不覆盖）**：你的 Bot 日常踩坑沉淀统一写入 **`~/.dsbot-hive/playbook-local/`**（或个人 Obsidian 知识库）。
- **首次安装与升级整合**：运行 `node <技能目录>/scripts/playbook-merge.mjs --json`（支持 `--dry-run`），先整包备份个人目录，再把官方经验安全镜像到 `~/.dsbot-hive/playbook-local/_official/` 并生成总索引 `INDEX.md`（官方与个人同名主题并列展示、绝不覆盖用户原文）。

更新来源：

- 自己真实踩坑后的复盘
- 平台规则变更
- 工具版本升级带来的新问题
- 知识库同步与修复过程中遇到的问题

## 当前收录（12 篇经验，另列更新流程）

<!-- PLAYBOOK-INDEX:START -->
| 文件 | 内容 |
|---|---|
| [dsbot/env-and-secrets.md](dsbot/env-and-secrets.md) | 全 CLI 通用密钥文件与 DS Bot 运行时环境差异（为什么不能只靠 `$DSH_SECRET_*` / 主路径：全 CLI 通用密钥文件 / 定时任务的正确写法） |
| [dsbot/permissions.md](dsbot/permissions.md) | DS Bot 权限档位：实际行为与坑（四档到底差在哪 / 最大的坑：完全权限不是「自动同意」 / 各操作在完全权限下的实际结果（实测）） |
| [dsbot/sessions-and-schedules.md](dsbot/sessions-and-schedules.md) | 会话、换段、漏接与幂等补办（`/new-part` 换段与定时任务核对口径（DS Bot `0.4.12+`） / 切换运行引擎比换段更狠 / 群聊太长会卡死） |
| [knowledge-base/kb-pitfalls.md](knowledge-base/kb-pitfalls.md) | 知识库投递去重、索引与恢复验证（长文被本地 CLI 截断 / token 文件权限必须 `0600` / 服务掉线时的兜底） |
| [platforms/channels.md](platforms/channels.md) | 视频号：单条数据采集规范（最大的坑：首页总数 ≠ 单条作品数据 / 取单条数据的唯一正确方式 / 读不到时的三级兜底） |
| [platforms/douyin.md](platforms/douyin.md) | 双封面分别确认、修改后预检、重开同一草稿验收 |
| [platforms/google-flow.md](platforms/google-flow.md) | Google Flow：Web UI 自动化与取证脱敏踩坑实录（ProseMirror `fill` 失效 / 瓦片就绪判据 / 冷加载轮询 / 脱敏失败删原图 `FLOW_REDACT_FAILED` / QC 裁剪门禁） |
| [platforms/xiaohongshu.md](platforms/xiaohongshu.md) | 小红书：反「推广其他平台」违规与发前排查（平台级红线：命中即限流不删帖，三次可能封号 / 平台判定原文：5 条细则 + 文本违规提示 / 真实教训（2026-12-10）） |
| [platforms/zhihu.md](platforms/zhihu.md) | 知乎：账号级折叠与养号止损（先分清两种折叠，别搞错方向 / 止损：这五类动作会二次扣分 / 14 天养号：每天 15–20 分钟，必须本人手机手工做） |
| [workbench/content-production-loop.md](workbench/content-production-loop.md) | 内容生产闭环：写稿 → 出图 → 合规 → 待发（闭环五步，缺一不可 / 为什么不能漏 / 硬规则） |
| [workbench/inspiration-pool-pollution.md](workbench/inspiration-pool-pollution.md) | 灵感池被内部文档灌满（2026-12） |
| [workbench/ledger-reconcile-and-overdue.md](workbench/ledger-reconcile-and-overdue.md) | 工作台待发与台账自动对账：消除孤儿逾期与次条失联（踩坑症状与两大根因 / 导入层去重归并（先归并，再对账） / 自动对账规则（`auto_reconcile_works`）） |
| [UPDATE-PROCESS.md](UPDATE-PROCESS.md) | 经验库更新流程（自动化机制）：三层机制、第一层：当场留痕、第二层：每周扫描 |
<!-- PLAYBOOK-INDEX:END -->

## 按版本查能力说明

下表指向操作分册。实际故障与复现记录见上方经验目录。

|版本|按需阅读|重点核对|
|---|---|---|
|2.16|[可选补画面](../39-google-flow-optional-broll.md) · [取证经验](platforms/google-flow.md)|先查授权，证据脱敏，素材原声静音，未开通可跳过|
|2.17|[人像抠图](../40-portrait-matting.md)|保留原片，检查边缘与连续帧抖动，失败回退|
|2.18|[双语字幕](../41-bilingual-subtitles.md)|双轨共用口播时钟，单行不拆词、不留孤字，换语言复核漂移|
|2.19|[导演选型](../25-director-cut-studio.md) · [镜头选择](../28-video-flywheel-and-ab-roll-guide.md)|核对目录与导演版本组合、来源和真实关键帧|
|2.20|[动效参考](../42-motion-design-references.md) · [视觉灵感](../43-visual-inspiration.md)|先查许可，只提炼技法，锚点失效时改用原创设计|
|2.21|[公众号格式与来源](../44-wechat-format-and-source-gate.md)|标题、摘要、正文按规则解码一次，复查空白、格式符、转义和计数，非法占位符零上传，来源平台只读|
|2.22|[剪辑草稿](../45-jianying-draft-export.md) · [交接示例](../25-director-cut-studio.md)|安装前验媒体摘要，打开后验口播零漂移及脱离临时源可用性，不覆盖已有草稿|

新任务派活和审片返工可查[剪辑手账](../46-ai-edit-brief-handbook.md)。
