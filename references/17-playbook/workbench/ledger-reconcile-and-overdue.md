# 工作台待发与台账自动对账：消除孤儿逾期与次条失联

> **谁读**：主助理、社媒运营、全栈研发，以及所有启用了「周排期 + 发布台账」双入口的创作者。
> **适用前提**：工作台同时接收「排期 / Bot API 写入」与「发布台账导入（`ledger:*`）」两条来源。

---

## 一、踩坑症状与两大根因

| 现象 | 真实状态 | 根因 |
|---|---|---|
| 前一日单篇草稿在「待发」里显示 **待人工发布 · 逾期 1 天** | 已并入次日多图文作为**次条**并正式发表 | 台账该行标题为 `头条：… / 次条：…` 且日期为次日，旧逻辑只按整行标题哈希（`ext_key`）匹配，旧单篇永远得不到回写 |
| 历史未派单空占位滞留在「待发」里天天递增逾期 | 当天临时换题，同槽位已发布替代稿或明确取消 | 旧孤儿清理仅识别无替代的 `ledger:` 删行，未把同槽位替代/取消证据与在产保护分层处理 |
| 同日同平台已有排期/Bot 在产稿，补录台账后待发列表出现**两条同题重复稿** | 排期/Bot 稿（非 `ledger:` 键）与台账补录行（`ledger:` 键）实为同一作品 | 旧导入只按 `ext_key` 精确查库，未把未发布台账行归并到同槽位已有主作品 |

---

## 二、导入层去重归并（先归并，再对账）

台账导入遇到**未发布**行（`drafting`/`ready`/`awaiting_publish`/`scheduled`）且无解析失败时，按以下严格强证据规则查找同平台 + 同 `plan_date` 的未归档未发布非台账主作品（`findCanonicalWorkForLedgerRow`）：

- **仅两类强证据允许自动合并**：① 规范化精确标题相等（长度 `≥ 4` 且无连载/日期令牌冲突；2–3 字短标题如「周报」不单凭标题合并，须叠加成片路径）；② 共享成片/章节强素材（`video_path` 或 `native_chapters_path`）**且**叠加「最低标题相关性（Dice ≥ 0.45 或连续公共子串 ≥ 6 且占比 ≥ 40%）」或「已派单同业务线槽位」。唯一命中时原地合并入主作品并记录 `linked_ledger_ext_key`，保留 `id`/`ext_key`/`desc_text`/派单/`native_chapters_path`/既有素材与重复侧真实未解析素材，仅正向推进状态、幂等合并 `notes_raw` 与 `status_raw`/`raw_cells`，写审计 `ledger_merge_canonical_work`。
- **弱证据与多候选绝不自动误并**：仅共享 `cover_path` 或 `copy_path` 且不同题、纯标题高相似/包含（如「实测」vs「实战」「加长版」）、或未派单且无关标题的共享视频，一律**不自动合并**（仅写入 `merge_suggestions` 待人工确认或返回 `none`）；多候选强命中记 `merge_ambiguous` 并告警；已上线历史（`published`/`restricted`）绝不参与归并。
- **既有重复行收敛与一次性审计合并**：若此前因坏行等原因已建出未归档未发布 `ledger:*` 重复行，坏行修复后的正常导入会自动反查并归并至唯一主作品；历史已存重复对也可通过 `mergeDuplicateWorkIntoCanonical` 事务合并（默认强制校验 `ledger:*` + 同题/强成片并拒绝改指已合并记录，显式 `force: true` 须给足理由；全字段迁移 `metric_samples` 含 `favorites`/`shares` 及确定性冲突合并，并同步迁移 `qa_questions`/`kb_outbox`/`leads` 外键、零空 `catch` 吞错；写 `merged_into_work_id` 跳转指针与双侧 `merge_duplicate_work` 审计，后续再导入自动跳转且导出仅出现 1 次）。

---

## 三、自动对账规则（`auto_reconcile_works`）

每次台账导入（手动刷新、后台 5 分钟变更检测、CLI `wb.mjs import ledger`）及**跨零点自动巡检**后，工作台在 SQLite `BEGIN IMMEDIATE` 事务（嵌套时自动走 `SAVEPOINT` + `SQLITE_BUSY` 重试）内对所有 `status IN ('drafting','ready','awaiting_publish','scheduled')` 且 `review_archived = 0` 的待发作品执行一次**幂等、失败关闭**对账：

| 序号 | 匹配与判定条件 | 自动动作 | 留痕与审计 |
|---:|---|---|---|
| 1 | **直接命中本次台账行**（`ext_key` 或原地重键命中） | 标记 `in_ledger: true`，清除 `ledger_missing` 与旧待确认建议 | 正常导入记录 |
| 2 | **无歧义匹配台账「已发布」记录**（同平台 + **`[0, +14]` 天**，台账发布日不早于计划日；仅接受 `platform_ref`、不含日期/序号/连载词的精确标题或次条精确标题、单条素材指纹、或能唯一归属单个子条的多图文素材指纹） | 自动改 `status = 'published'`，精准回填对应子条 `url` 与 `published_at`（子条缺独立链接时一律留空并告警，清空历史误填旧跨条目 URL 且绝不回退头条链接；若备注含分标签时间则不借用其他标签时间并按当日 `00:00` 占位）；同一台账条目一对一认领不重复匹配 | 审计 `action = 'auto_reconcile_works'`（`kind: 'matched_published'`）；导出台账时无论原行是否带 `raw_cells`，只要 `reconciled_merged === true` 均不再重复导出旧单篇行 |
| 3 | **纯模糊匹配 / 连载冲突 / 多候选歧义** | **绝不自动改 `published`、不写他人链接**；保留原状态并写入 `reconcile_suggestion`，列表与详情抽屉按类型展示「疑似已发 / 疑似改期 / 多候选歧义」及候选明细与原因待人工确认 | 防止日更/连载不同期串台或未来稿被历史行预支 |
| 4 | **匹配台账「未发布」记录** | 普通在账稿保留并清除 `ledger_missing`；若为历史未保护 `ledger:` 空占位且同题已顺延到更晚日期（`dayDiff > 0`），自动归档旧日重复占位（`archived_rescheduled`），仅留新日期行 | 消除改期留下的双份逾期 |
| 5 | **正向证据作废**（仅当无解析错误、未禁用 `reconcile.autoVoid`、`plan_date < today`、**无在产硬保护**，且存在「同槽位已发布替代」或「结构化取消标记（`status_raw` 锚定词 / `[取消]` / `reconcile_cancel` / 同槽位休更说明行）」） | 自动软作废：`review_archived = 1`，`review_note` 写明证据与对账日期；**仅台账缺行本身或自由备注中「封面已替换」等字样绝不作废** | 移出待发/排期/逾期/午夜结算，审计 `kind: 'voided_missing'` |
| 6 | **在产硬保护与失败关闭红线** | ① `ready` / `awaiting_publish` / `scheduled`、带任一真实素材（`video_path` / `copy_path` / `wechat_html_path` / `cover_path` / `cover_portrait_path` / `native_chapters_path` / 非空 `assets_json`）、已派单（`dispatched_at`/`dispatched_to`）、`version > 1`、`overridden`、有 `url`/`platform_ref` 及 `manual:`/`admin` 稿一律不自动作废；② `plan_date >= today` 与已上线历史绝不触碰；③ 台账含未知平台/非法前缀后缀/坏日期/空标题/损坏 UTF-8 编码时立即**失败关闭**（零作废、零孤儿归档并告警） | 受保护或无正向证据的过往缺账稿保持 `review_archived = 0`，标记 `ledger_missing = true`（列表与详情抽屉显示「待核缺账」），补回台账后自动恢复在账 |

---

## 四、逾期统一口径（绝不隐藏缺账稿）

前后端（`isOverdueWork` / `overdueDaysOfWork`）与午夜未发布结算（`runDailySettlement`）共用同一透明口径：

1. `status NOT IN ('published', 'restricted')`（尚未发布）
2. `review_archived = 0`（未被归档、改期收口或正向证据作废）
3. `plan_date < today`（按东八区 `Asia/Shanghai` 日历天计算）

过往缺账的受保护在产稿与手工稿**不再用 `in_ledger = false` 隐藏逾期**，而是继续计入逾期与午夜结算 `total_planned`，同时通过 `ledger_missing = true` 与前端「待核缺账」徽章、`ledger_missing_count` 显式披露。

---

## 五、验收与排障自查

1. **看对账计数**：打开工作台「通道与运维 → 引擎 → 自动化调度」（或 `GET /api/ops/automation`），查看 `ledger_reconcile` 胶囊：`台账对账 <时间> · 检查 N · 转已发 M · 作废 K · 待核缺账 L`（存在模糊候选或解析阻断时额外显示 `疑似已发` / `作废暂停`）；空/纯说明行台账也会写入当日状态避免空转。
2. **安全预览（零写库）**：执行 `node <工作台目录>/bin/wb.mjs import ledger --dry-run`，核对 `reconcile.updated_ids`、`voided_ids`、`ledger_missing_ids` 与 `parse_errors` 无误后再正式导入；可在配置中设 `"reconcile": { "autoVoid": false }` 仅报告不作废。
3. **误判兜底**：自动作废采用软归档（`review_archived = 1`），绝不物理删库；随时可在「内容与把关 → 复盘留档」查看「对账作废」标并一键「移回列表」。
4. **格式约定**：多图文拆分依赖 `头条：… / 次条：…`（或 `第N条：`）及备注中按标签标注的独立链接；缺独立链接时会留空并告警，不会借用头条链接。
