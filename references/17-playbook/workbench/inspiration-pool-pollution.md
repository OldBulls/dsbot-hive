# 灵感池被内部文档灌满（2026-12）

> 一句话：单点过滤必漏入口——源头不筛、列表 / auto-pick / gap-fill 三个入口共用同一个判据。

- **症状**：灵感池 182 条待选里 143 条（78.6%）是 wiki 词条 / 项目文档 / 消化卡 / 工作台回灌复盘；真实外部灵感被 `limit=50` 挤掉，还误把内部复盘转成了当天选题。
- **根因**：只在 auto-pick 排了 `wiki_` 前缀，漏了列表接口与知识库源头 SQL。
- **解法**：源头 `doc_type='source'` 过滤 + 消费端统一函数 `isInternalDoc(item, cfg)` 接入列表（cursor + offset）、auto-pick、gap-fill；上下游判据用同一份。
- **误杀红线**：外部博主标题带「复盘」的必须留；「复盘」前缀只拦 manual 无 `source_url` 的记录。
- **准入门禁**：变现锚点硬门槛（A ≥80% / B ≤20% 写死桥接句 / C 0 准入）+ 周排期优先 + 平台冻结窗；无候选返 0 属正常，宁缺毋滥。
- **配置位**：`retro_file_prefix`、锚点词表、周排期真源 → `references/21-inspiration-pool-gates.md`
