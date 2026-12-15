# 22 · 2.0 定时任务铁律与可复制模板

> 适用：阶段 7 首次实战收尾或随时新增/重建自动化定时任务。所有模板使用 DS Bot 原生普通定时任务 `schedule_create`（**非**零 Token `schedule_script`），完全权限下可直接执行；路径统一用 `<工作目录>` 占位，若你未安装工作台或未启用内容平台，模板 A / B 直接跳过。

## 一、建任务铁律（建前必看）

1. **必须写死 `target=this_session`**：在对应承接 Bot 的会话里调用 `schedule_create`，显式指定 `target="this_session"`，确保触发时落回正确上下文与工作区。
2. **建完立刻 `schedule_list` 回读验真**：逐条核对 `rrule`、时区、归属 Bot 与 `status` 为启用；没回读不算建好。
3. **换段或切引擎后立刻重建**：执行 `/new-part` 翻新会话段或切换底层模型引擎后，绑定旧会话的任务会失效——换段后的第一件事就是跑 `schedule_list` 核对并重建。
4. **同一时段只建一次**：先查 `schedule_list` 确认无重复项再创建，防止双倍触发。
5. **静默原则**：无待办或无差异时只回 `[PASS]`，不刷屏；真正失败时明确报因，严禁静默吞错。

---

## 模板 A · 每日 09:30 自动转选题（挂 `💡增长策划`）

- **适用**：已安装工作台并启用内容平台（未装工作台请跳过）。
- **参数**：`rrule="FREQ=DAILY;BYHOUR=9;BYMINUTE=30"`，`target="this_session"`，归属 `💡增长策划`。

```text
执行每日 09:30 自动转选题（目标日期：明天 YYYY-MM-DD），严格按以下顺序：
1. 读取 <工作目录>/workbench/user/workbench.json 中的 inspirationGate 配置：
   - 周排期优先：先读 admission.weeklyPlanSource 当周排期，已定题的平台直接按排期落库，不得覆盖。
   - 平台冻结窗硬拦截：检查 admission.platformFreezeWindows，处于冻结窗内的平台一律跳过，不转也不派。
2. 若你的工作台提供灵感精选命令或接口（如 node <工作目录>/workbench/bin/wb.mjs inspiration auto-pick --plan-date <明天 YYYY-MM-DD>，或对应 HTTP 接口并通过 node ~/.agents/skills/dsbot-hive/scripts/secret.mjs 读取 WORKBENCH_BOT_TOKEN），仅对明天仍有缺口的平台从选题弹药库转选题；若没有该工作台接口则直接说明并跳过。
3. 选题准入硬门槛（见 references/21-inspiration-pool-gates.md）：候选必须命中 admission.anchorKeywords 变现锚点词表，且不得包含内部文档或复盘记录；若没有合格候选，允许返回 0 条，直接报「今日无合格候选（无变现锚点）」并结束，绝不降门槛硬凑，也不空重试。
4. 若弹药库有合格候选但调用报错，自动重试 2 次（每次间隔 2 分钟）；连续 3 次失败则汇报失败原因与关键报错摘要，严禁静默。
5. 转出成功后写入握手标记 <工作目录>/workbench/.workbench/state/kb_convert-YYYY-MM-DD.json（格式：{"date":"<今天>","ok":true,"count":<条数>,"workIds":["<ID>"],"at":"<ISO8601时间>"}），然后输出 2 行以内摘要。
```

---

## 模板 B · 每日 09:45 自动派单（挂主助理）

- **适用**：已安装工作台并启用内容平台（未装工作台请跳过）。
- **参数**：`rrule="FREQ=DAILY;BYHOUR=9;BYMINUTE=45"`，`target="this_session"`，归属主助理。

```text
执行每日 09:45 选题自动派单与防漏自补，严格按以下顺序：
1. 前置校验明日储备：检查 <工作目录>/workbench/.workbench/state/kb_convert-YYYY-MM-DD.json（及工作台明日待制作作品）是否存在今日新转出的有效选题；若缺失且工作台提供自动精选命令/接口，由你当场按模板 A 的冻结窗与变现锚点硬门槛自己补跑一次并补写标记；补跑后仍无合格候选则报「明日无合格储备，请补充弹药库或手动定题」并结束。
2. 若你的工作台提供生产队列接口，通过 node ~/.agents/skills/dsbot-hive/scripts/secret.mjs 读取 WORKBENCH_BOT_TOKEN，请求 GET /api/works/production-queue?undispatched=1（单轮最多取 10 条）；若没有该工作台接口则提示跳过；若返回 0 条未派选题，直接回复 [PASS] 结束。
3. 先调用 list_bots 确认当前在场的 Bot 名单，再按队列返回的 suggested_assignee（或工作台配置里的平台→内容 Bot 映射）逐条检查：
   - 目标内容 Bot 存在：调用 delegate_work 派单（写清作品 ID、标题、平台、计划日期，并注明「接单先推进 drafting、成稿推进 ready、严禁自动点发布」），派单成功立即调用 POST /api/works/:id/dispatch（请求体 {"to":"<Bot名>"}）写入已派标记；
   - 目标内容 Bot 不存在：跳过且不调 dispatch、不中断其余条目，末尾用一句话汇总提醒用户手动认领。
4. 同一条作品只派一次，已标记 dispatched 或非 idea 状态的作品一律跳过。
```

---

## 模板 C · 每周日 20:00 经验沉淀扫描（挂主助理）

- **适用**：所有学员通用（强烈建议开启）。
- **参数**：`rrule="FREQ=WEEKLY;BYDAY=SU;BYHOUR=20;BYMINUTE=0"`，`target="this_session"`，归属主助理。

```text
执行每周日 20:00 经验沉淀扫描（参考 ~/.agents/skills/dsbot-hive/references/17-playbook/UPDATE-PROCESS.md 第二层）：
1. 回顾近 7 天活跃群聊与私聊中的排障记录、工具坑点与流程复盘。
2. 严守三要素准入：只收录同时具备「问题现象 + 根因定位 + 已验证解法」且有实测证据的条目；闲聊、猜测或未经验证的方案一律跳过。
3. 将合格条目彻底脱敏（零密钥、零用户名路径、零私密数据）写入个人经验目录 ~/.dsbot-hive/playbook-local/（维护者仓内可写 references/17-playbook/ 对应分类并同步索引），严禁直接改动已安装的技能目录。
4. 若本周无新增合格经验，直接回复 [PASS]；有新增则用 3 行以内列出标题与文件路径。
```

---

## 模板 D · 每周日 20:30 同步差异周检（挂主助理，维护者可选）

- **适用**：同时维护私有源仓与公开版的作者/维护者（**普通学员可直接跳过**）。
- **参数**：`rrule="FREQ=WEEKLY;BYDAY=SU;BYHOUR=20;BYMINUTE=30"`，`target="this_session"`，归属主助理。

```text
执行每周日 20:30 三层同步差异周检（仅维护公开版时启用，否则跳过）：
1. 定时任务双向对账：调用 schedule_list 获取当前实跑定时任务，与 <源仓目录>/sync/schedules.manifest.json 按 id/标题/rrule 双向核对，统计「在跑未登记」与「已登记但失效或时间漂移」总数 M。
2. 代码提交差异：读取上次公开同步锚点 commit，统计公开白名单路径新增提交数 N（纯私有路径不计入）。
3. 经验文档增量：统计上次同步以来 references/17-playbook/ 新增或更新的经验文档篇数 K。
4. 汇报规则：若 N=0 且 M=0 且 K=0，直接回复 [PASS]；只要任一项大于 0，输出单行摘要：
   本周待同步：代码 N 提交 / 定时任务 M 个 / 经验 K 篇
   并在下一行列出存在差异的具体定时任务标题（如有），不自动执行推送或发版。
```
