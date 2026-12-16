# 22 · 2.0 定时任务铁律与跨平台可复制模板

> 适用：阶段 7 **最后一步**（所有 Bot 建好、依赖/知识库/技能装齐、账号登录就绪后才配置）或随时重建日常定时任务。全部使用 DS Bot 原生普通定时任务 `schedule_create`（**非**零 Token `schedule_script`），完全权限下可直接执行；**安装过程中严禁创建任何「每 5 分钟汇报进度」等临时定时任务**。
> **路径占位（建任务时替换为本机实际路径）**：`<工作目录>` 即你的总工作目录（如 `~/ai-team` / `D:\ai-team`）；`<技能目录>` 分两种安装方式二选一——① 文件系统方式为 `~/.agents/skills/dsbot-hive`（Windows：`%USERPROFILE%\.agents\skills\dsbot-hive`）；② DSH 插件方式为 `preflight --stage 1 --json` 或交接卡片里的 `skill.dir`（即 `<DSH_HOME>/profiles/<profile>/node_modules/dsbot-hive`）。

## 一、建任务铁律（建前必看）

1. **必须写死 `target="this_session"`，归属谁就由谁建**：主助理要把任务挂到其他 Bot（如 `💡增长策划`）名下，先用 `delegate_work` 派给对方，**让对方在自己会话里调用 `schedule_create(target="this_session")`**。
2. **`rrule` 必须两行（`DTSTART` + 换行 + `RRULE`）**：第一行 `DTSTART;TZID=Asia/Shanghai:<YYYYMMDDTHHMMSS>`、换行 `\n`、第二行 `RRULE:...`，**严禁只传裸 `FREQ=...`**。
3. **建完立刻 `schedule_list` 回读验真**：逐条核对两行 `rrule`、归属 Bot 与启用状态。
4. **换段 `/new-part` 与切引擎后的正确核对口径（DS Bot `0.4.12+`）**：`0.4.12+` 下正常 `/new-part` 换段时，定时任务会随会话自动延续，只需跑一次 `schedule_list` 确认状态仍在 `enabled` 即可，不必盲目删建；只有删除重建了 Bot、跨 profile 迁移或切运行引擎导致任务消失时，才需要重建。
5. **跨平台执行铁律（macOS / Windows / Linux 通用）**：**严禁在模板里写 Bash 专属语法**（如 `TOKEN="$(...)"`、`xargs`、`curl -s -H` 在 Windows PowerShell / CMD 下会报错）；统一优先调用工作台跨平台 CLI `node <总工作目录>/workbench/bin/wb.mjs ...`（零 curl、零 token 拼接）。
6. **如需调用工作台 HTTP Bot API**：必须同时带两个请求头 `Authorization: Bearer <token>`（经 `node <技能目录>/scripts/secret.mjs run -- <cmd>` 注入 `$WORKBENCH_BOT_TOKEN`）与 `X-Bot-Name: <workbenchBotName>`（**缺此头必 403**）。角色 `workbenchBotName` 对照表（与 `templates/bot-roster.json` 及工作台白名单一致）：

| 角色 | `X-Bot-Name` 合法值 | 角色 | `X-Bot-Name` 合法值 |
|---|---|---|---|
| 主助理（`chief`） | `chief`（兼容 `shiyi`） | 💡增长策划 | `growth` |
| 📐系统架构 | `architect` | 📝爆款文案 | `copywriter` |
| 💻全栈研发 | `developer` | 🎨视觉设计 | `visual` |
| 🚨对抗审计 | `auditor` | 🎬视频剪辑 | `video` |
| 📚知识管家 | `kb_steward` | 📡社媒运营 / 🎯问答增长 | `social_ops` / `qa_growth` |

---

## 模板 A · 每日 09:30 自动转选题（挂 `💡增长策划`）

- **适用**：已安装 2.0 工作台（含 `bin/wb.mjs`）并启用内容平台（未装则跳过）。
- **建法**：由主助理 `delegate_work` 给 `💡增长策划`，让它在自己会话里以 `target="this_session"` 调用 `schedule_create`：

```rrule
DTSTART;TZID=Asia/Shanghai:20261216T093000
RRULE:FREQ=DAILY;BYHOUR=9;BYMINUTE=30
```

```text
执行每日 09:30 自动转选题（目标排期：明天 YYYY-MM-DD），严格按以下顺序：
1. 读取 <总工作目录>/workbench/user/workbench.json 中的 inspirationGate 配置：
   - 周排期优先：先读 admission.weeklyPlanSource 当周排期，已定题的平台直接按排期落库，不得覆盖。
   - 平台冻结窗硬拦截：检查 admission.platformFreezeWindows，处于冻结窗内的平台一律跳过，不转也不派。
2. 转前余量确认：先查选题弹药库可用待转候选数；若可用候选为 0，直接报「选题库空，今日未转出选题，请补充弹药库」并立即结束，不空跑重试。
3. 优先执行跨平台本地 CLI 转选题（macOS/Windows/Linux 通用）：
   node "<总工作目录>/workbench/bin/wb.mjs" inspiration auto-pick --plan-date <明天 YYYY-MM-DD>
   （若走 HTTP 接口，经 `node "<技能目录>/scripts/secret.mjs" run -- <node/fetch命令>` 注入 WORKBENCH_BOT_TOKEN，并同时带 `Authorization: Bearer` 与 `X-Bot-Name: growth`）；仅对明天仍有缺口的平台转选题。
4. 选题准入硬门槛（见 <技能目录>/references/21-inspiration-pool-gates.md）：候选必须命中 admission.anchorKeywords 变现锚点且排除内部文档/复盘；均未命中允许返回 0 条，直接报「今日无合格候选（无变现锚点）」并结束，绝不降门槛硬凑。
5. 若弹药库有合格候选但调用报错，自动重试 2 次（每次间隔 2 分钟）；连续 3 次失败则汇报关键报错摘要，严禁静默。
6. 转出成功后写入握手标记 <总工作目录>/workbench/.workbench/state/kb_convert-YYYY-MM-DD.json（格式：{"date":"<今天>","ok":true,"count":<条数>,"workIds":["<ID>"],"at":"<ISO8601时间>"}），并输出 2 行以内摘要。
```

---

## 模板 B · 每日 09:45 自动派单（挂主助理）

- **适用**：已安装 2.0 工作台（含 `bin/wb.mjs works queue / dispatch`）并启用内容平台（未装则跳过）。
- **建法**：主助理在自己私聊会话里以 `target="this_session"` 调用 `schedule_create`：

```rrule
DTSTART;TZID=Asia/Shanghai:20261216T094500
RRULE:FREQ=DAILY;BYHOUR=9;BYMINUTE=45
```

```text
执行每日 09:45 选题自动派单与防漏自补（统一对齐「明天」储备），严格按以下顺序：
1. 前置校验明日储备：检查 <总工作目录>/workbench/.workbench/state/kb_convert-YYYY-MM-DD.json 及工作台明天（YYYY-MM-DD）待制作作品是否存在今日新转出的有效选题；若缺失，主助理当场按模板 A 的冻结窗与变现锚点硬门槛补跑一次 `node "<总工作目录>/workbench/bin/wb.mjs" inspiration auto-pick --plan-date <明天 YYYY-MM-DD>` 并补写标记；补跑后仍无作品则报「选题库无货，需手动补选题」并结束。
2. 查询未派单队列（三系统通用纯 Node CLI，无需 curl/xargs）：
   node "<总工作目录>/workbench/bin/wb.mjs" works queue --undispatched --limit 10
   （上限可按 user/workbench.json 的 dispatch.maxPerRun 调整；若需 HTTP 备选则用 `node "<技能目录>/scripts/secret.mjs" run` 注入 WORKBENCH_BOT_TOKEN 并带 `X-Bot-Name: chief` 调 `GET /api/works/production-queue?undispatched=1` 与 `POST /api/works/:id/dispatch`）；若返回 0 条未派选题，直接回复 [PASS] 结束。
3. 先调用 list_bots 确认在场 Bot 名单，再按队列返回的 suggested_assignee（或 user/workbench.json 映射）逐条检查：
   - 目标内容 Bot 存在：调用 delegate_work 派单（写清作品 ID、标题、平台、计划日期，注明「接单推进 drafting、成稿推进 ready、严禁自动点发布」），派单成功立即执行打标命令：
     node "<总工作目录>/workbench/bin/wb.mjs" works dispatch <作品ID> --to "<目标Bot名>" --by chief
   - 目标内容 Bot 不存在：跳过且不打标、不中断其余条目，末尾一句话提醒用户手动认领。
4. 同一条作品只派一次，已标记 dispatched 或非 idea 状态的作品一律跳过。
```

---

## 模板 C · 每周日 20:00 经验沉淀扫描（挂主助理）

- **适用**：所有学员通用（强烈建议在最后阶段开启）。
- **建法**：主助理在自己私聊会话里以 `target="this_session"` 调用 `schedule_create`：

```rrule
DTSTART;TZID=Asia/Shanghai:20261220T200000
RRULE:FREQ=WEEKLY;BYDAY=SU;BYHOUR=20;BYMINUTE=0
```

```text
执行每周日 20:00 经验沉淀扫描（参考 <技能目录>/references/17-playbook/UPDATE-PROCESS.md 第二层）：
1. 回顾近 7 天活跃群聊与私聊中的排障记录、工具坑点与流程复盘。
2. 严守三要素准入：只收录同时具备「问题现象 + 根因定位 + 已验证解法」且有实测证据的条目；闲聊、猜测或未经验证的方案一律跳过。
3. 将合格条目彻底脱敏（零密钥、零用户名路径、零私密数据）写入个人经验目录 `~/.dsbot-hive/playbook-local/`（或个人知识库；维护者仓内可写 `references/17-playbook/` 对应分类并同步索引），**严禁直接改动已安装的技能目录**；官方新经验在升级时经 `scripts/playbook-merge.mjs` 自动整合进本地索引，绝不覆盖你的个人经验。
4. 若本周无新增合格经验，直接回复 [PASS]；有新增则用 3 行以内列出标题与文件路径。
```

---

## 模板 D · 每周日 20:30 同步差异周检（挂主助理，维护者可选）

- **适用**：同时维护私有源仓与公开版的作者/维护者（**普通学员直接跳过**）。
- **建法**：主助理在自己私聊会话里以 `target="this_session"` 调用 `schedule_create`（在清单中标 `public: false`）：

```rrule
DTSTART;TZID=Asia/Shanghai:20261220T203000
RRULE:FREQ=WEEKLY;BYDAY=SU;BYHOUR=20;BYMINUTE=30
```

```text
执行每周日 20:30 三层同步差异周检（仅维护公开版时启用，否则跳过）：
1. 定时任务双向对账：调用 schedule_list 获取当前实跑定时任务，与 <私有源仓>/sync/schedules.manifest.json 按 id/标题/rrule 双向核对，统计「在跑未登记」与「已登记但失效或时间漂移」总数 M。
2. 代码提交差异：读取 <私有源仓>/sync/last-synced.json 的 workbenchHead 与 <私有源仓>/private/public-baseline.json 的 publicHead，统计公开白名单路径新增提交数 N（纯私有路径不计入）。
3. 经验文档增量：统计自上述同步锚点以来 references/17-playbook/ 新增或更新的经验文档篇数 K。
4. 汇报规则：若 N=0 且 M=0 且 K=0，直接回复 [PASS]；任一项大于 0 则输出单行摘要：
   本周待同步：代码 N 提交 / 定时任务 M 个 / 经验 K 篇
   并在下一行列出存在差异的具体定时任务标题（如有），不自动执行推送或发版。
```

---

## 可选扩展入口 · 每日粉丝快照（不预建，登录后按需启用）

- **适用**：已装 `ego-lite` 并登录自有内容平台账号、且启用 2.0 工作台的学员（**安装阶段不预建、不写死执行时间与账号**，不启不影响底座）。
- **建法**：完成平台登录后，按需让主助理或 `📡社媒运营` 在自己私聊会话中以 `target="this_session"` 创建一次（执行时间可自选，未用平台直接跳过）。
- **执行口径**：抓真实总粉丝数（增量字段有则填、无则留空，严禁编造），通过跨平台纯 Node CLI `node "<总工作目录>/workbench/bin/wb.mjs" followers import --file <json>` 写入本地工作台并 `followers overview` 回读验真；成功后只写本地工作台，掉登录或抓取失败只报异常平台、不中断其余平台。
- **完整指南、两行 `rrule` 与可复制提示词**：统一见 `<技能目录>/references/26-follower-snapshot-guide.md`。
