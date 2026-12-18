# 21 · 灵感池防污染与选题准入门禁

> 适用：知识库 → 灵感池 → 自动转选题 → 派单 这条流水线。核心是「别让自家文档灌满灵感池，别让不能变现的选题占排期」。

## 一、双层过滤，缺一不可

**真实事故（2026-12）**：内部 wiki 词条、项目文档、消化卡、工作台回灌的复盘混进了灵感池——182 条待选里 143 条（78.6%）是内部文档。真实外部灵感被 `limit=50` 的分页挤出前 50，还误把一篇内部复盘转成了当天选题。

两条教训：

1. **单点补丁必漏入口**：当时只在 `auto-pick` 里排除了 `wiki_` 前缀，漏掉了列表接口 `/api/kb/inspirations` 与知识库源头 `/api/v1/inspirations`。
2. **源头不筛，分页全歪**：消费端过滤改不了 total / 游标 / 排序，被挤出去的外部灵感仍然进不了前 50。

所以：**源头隔离 + 消费端统一函数**，两层都要。

## 二、源头隔离（数据接口层）

只放行外部采集：`doc_type = 'source'` 或等价字段。排除：

| 判据 | 例子 |
|---|---|
| ID 前缀 | `wiki_` `prj_` `dig_` `digest_` |
| 文档类型 | wiki / project / digest / lifelog |
| 目录前缀 | `10_Wiki/` `20_Projects/` `workbench-notes/` |
| 工作台回灌 | `manual_note` 来源，或 `manual` 且 `source_url` 为空 |
| 内部复盘标题 | `复盘｜` / `复盘|`，且仅限 manual 或无来源 URL 的记录 |

**两条硬要求**：

- 条件写在同一个 `base_where` 里，**游标分页与非游标查询共用同一份**；排序要有全序键（分数、时间、id），否则翻页会重复或漏。
- 不能把外部博主标题里带「复盘」的灵感误杀。**「复盘」前缀只对 manual + 无 source_url 的记录生效**，外部平台采集一律放行。

## 三、消费端统一函数（所有入口必须同一个）

```js
isInternalDoc(item, cfg)   // 判定内部文档；三个入口都调它
```

- 入口 = **列表**（cursor + offset 两套）、**自动精选 auto-pick**、**每日补位 gap-fill**。一个都不许漏。
- 函数按「ID 前缀 → doc_type → 路径前缀 → 复盘标题前缀 → manual 无 source_url」的顺序判。
- 上游 SQL 与下游函数的判据要**同一份**，别一边多一条、一边少一条（上游挡了、下游也认得）。
- 入口可达性测试：往池里灌内部文档，断言 **列表看不到 + auto-pick 选不到 + gap-fill 补不到**。只测 auto-pick 不算过。

## 四、选题准入门禁（通用版）

唯一准入提问：**看完这条内容的观众，下一步为什么会想到或用上我们的东西？**

| 档 | 判定 | 准入 |
|---|---|---|
| A · 直连 | 标题/摘要/标签命中「变现锚点」词表 | 自动选题主推，占周排期 ≥80% |
| B · 桥接 | 工具/科普，但能自然接到你的业务 | ≤20%，**必须写死桥接句和落点**，人工把关 |
| C · 纯工具资讯 | 一个锚点都不命中 | **0 准入** |

执行顺序（谁也别跳）：

1. **周排期优先**：当周周排期里写好的主题直接落库，auto-pick 不得给这些平台再塞别的。
2. **平台冻结窗硬拦截**：停发期平台不转、不派。
3. **auto-pick 只补缺口**：必须先过「变现锚点」硬门槛，词表来自配置、不写死在代码里。
4. **无合格候选 → 返回 0 条，属正常**：宁缺毋滥，不硬凑、不降门槛、不空重试。报「今日无合格候选（无变现锚点）」。

## 五、配置位（别写死业务词）

放 `user/workbench.json` 的 `inspirationGate`（模板见 `templates/inspiration-gates.example.json`）：

| 配置 | 说明 |
|---|---|
| `internalDocIdPrefixes` `internalDocTypes` `internalRelPathPrefixes` | 内部文档三套判据 |
| `retro_file_prefix` | 内部复盘标题前缀（默认 `复盘`） |
| `admission.anchorKeywords` | 你的业务「变现锚点」词表 |
| `admission.weeklyPlanSource` | 周排期文件路径（真源） |
| `admission.platformFreezeWindows` | 平台冻结窗（平台 + 起止 + 原因） |
| `admission.tierAQuota` / `tierBQuota` | A 档 ≥0.8、B 档 ≤0.2 |
| `admission.onNoCandidate` | 无候选的出口：`report`（默认） |

## 六、回归测试清单（逐条勾）

- [ ] 灌 wiki / prj / digest / 内部复盘 → 列表 0 命中
- [ ] 同一批 → auto-pick 0 条、gap-fill 0 条
- [ ] 外部博主标题带「复盘」→ 仍留在池里（不误杀）
- [ ] 合法 manual 且带 `source_url` → 仍留在池里
- [ ] cursor 与 offset 分页结果集合一致、总数 exact
- [ ] 锚点全不命中 → eligible 0 / picked 0，返回「无合格候选」不报错
- [ ] 冻结窗内平台 → 不转、不派
- [ ] 周排期已写的平台 → 不被 auto-pick 覆盖
- [ ] 加新入口时，测试必须一起加（入口可达性）

选题锚点的上游证据、对标准入见[分册 37](37-demand-calibration-and-benchmark-gate.md)，低频按需。
