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

## 更新机制

每次发新版 Skill，这个目录跟着一起更新。学员更新 Skill 就自动拿到新经验，不用单独学。

更新来源：

- 自己真实踩坑后的复盘
- 平台规则变更
- 工具版本升级带来的新问题
- 知识库同步与修复过程中遇到的问题

## 当前收录

<!-- PLAYBOOK-INDEX:START -->
| 文件 | 内容 |
|---|---|
| [platforms/zhihu.md](platforms/zhihu.md) | 知乎账号级折叠识别、五类二次扣分动作、14 天养号、发稿节奏、验收闸门 |
| [platforms/channels.md](platforms/channels.md) | 视频号单条数据采集：首页总数≠单条、必须进详情页读六项、三级兜底 |
| [dsbot/permissions.md](dsbot/permissions.md) | 权限四档实际行为、完全权限不是自动同意、宿主级动作被拒、create_bot 改不了权限 |
| [dsbot/env-and-secrets.md](dsbot/env-and-secrets.md) | 全 CLI 通用密钥文件（`~/.dsbot-hive/secrets/`）与 `scripts/secret.mjs`，消除 `$DSH_SECRET_*` 宿主注入差异 |
| [dsbot/sessions-and-schedules.md](dsbot/sessions-and-schedules.md) | /new-part 让定时任务失效、切引擎更狠、群聊过长卡死 |
| [knowledge-base/kb-pitfalls.md](knowledge-base/kb-pitfalls.md) | 知识库踩坑：长文截断、token 0600、掉线兜底、多版本归档、冷热分层 |
| [workbench/content-production-loop.md](workbench/content-production-loop.md) | 内容生产闭环：写稿→出图→合规→待发，封面不能漏 |
| [workbench/inspiration-pool-pollution.md](workbench/inspiration-pool-pollution.md) | 灵感池被内部文档灌满（2026-12） |
| [UPDATE-PROCESS.md](UPDATE-PROCESS.md) | 三层沉淀机制：当场留痕、每周扫描、发版固化 |
<!-- PLAYBOOK-INDEX:END -->
