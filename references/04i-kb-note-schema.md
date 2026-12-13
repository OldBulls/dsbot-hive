## 一、为什么要有 schema

知识库不是「一堆 Markdown」，而是**能被脚本读写的结构化数据**。做法就一条：每篇笔记头部带同一套 frontmatter 字段，目录与模板按 `doc_type` 分。这样检索、图谱、总览表、回流全都能自动化，不用人肉整理。

字段写错或缺失，后果是：表格列空、图谱断边、回流失败，而且**不会报错**——所以宁可按模板复制，不要手写。

## 二、类型与目录对照

| doc_type | 放哪里 | 一句话 |
|---|---|---|
| `concept` | `10_Wiki/Concepts/` | 讲清「什么是 X」 |
| `entity` | `10_Wiki/Entities/` | 人 / 产品 / 项目 / 平台 |
| `digest` | `10_Wiki/Digests/` | 每天或每批的消化卡 |
| `source` | `30_Sources/<平台>/` | 原文、视频、文章等原始来源 |
| `project` | `20_Projects/<项目>/` | 项目内文档 |

四类模板在 `templates/vault-skeleton/90_System/Templates/`：`wiki-concept.md`、`wiki-entity.md`、`digest.md`、`source.md`。

## 三、字段清单（照抄，别删）

| 字段 | 取值 | 作用 |
|---|---|---|
| `id` | 唯一串（引擎生成） | 幂等去重的锚 |
| `doc_type` | 见上表 | 决定目录与总览分组 |
| `schema_version` | 目前 `1` | 以后升级字段时据此迁移 |
| `title` | 笔记标题 | 与文件名可不同，图谱用文件名 |
| `aliases` | 列表 | 别名，检索命中 |
| `captured_at` / `updated_at` | ISO 时间（带时区） | 时间线、排序 |
| `published_at` | ISO 或 `null` | 来源的发布时间 |
| `entities` / `topics` | 列表 | 图谱连线、主题筛选 |
| `project_scope` | 列表，默认 `global` | 多项目隔离 |
| `sensitivity` | `internal` / `private` | 私密库与出网判定 |
| `source_platform` / `source_url` | 平台与原始链接 | 出处可追溯 |
| `status` | `raw` / `compiled` / `verified` | 总览表「状态」列 |
| `value_score` | 1–5 | 总览表「价值」列，高价值筛选 |
| `summary` | 一两句 | 列表预览，不写长 |
| `converted_to_topic` | 布尔 | 素材是否已转选题 |
| `duplicate_of` | id 或 `null` | 去重留痕 |

## 四、写作约定（决定这套东西好不好用）

1. **一段一结论**：每段第一句就是结论，后面才是依据。
2. **出处必须带定位**：`[[来源笔记]] L98：「原句」`——行号 + 原句，方便回查，也让图谱的边是真实引用。
3. **双链只连两种**：来源（`30_Sources`）与相关概念/实体；不要把所有词都加链接，图谱会变毛球。
4. **`status` 只升不降**：`raw → compiled → verified`；要推翻就新建一条并在旧条 `status` 说明。
5. **删东西先看有没有 git**：有 git 可删（能恢复）；没有只能移到 `95_Deprecated/`。

## 五、模板怎么用

1. Obsidian → 设置 → 模板 → 模板文件夹填 `90_System/Templates`；
2. 新建笔记 → 命令面板搜「插入模板」→ 选对应模板；
3. 把 `{{占位}}` 换成真实值，`id` 可留空让引擎补；
4. 放对目录（模板第三行有注释说明）。

> 模板里的 `{{占位}}` 是给人和 Agent 看的，不要留在正式笔记里——总览表不会过滤它们，会原样显示。

## 六、和总览表的关系

`知识库总览.base` 读的就是这些字段（详见 `04h`）：`doc_type` 决定分组、`status` 与 `value_score` 决定列值。字段缺失时那一格是空的，不报错——所以定稿前用总览表扫一眼，空列往往就是漏填。

## 七、本步验收清单

- [ ] 四类模板都在 `90_System/Templates/`
- [ ] 新建一条 concept，frontmatter 字段齐全、`doc_type: concept`
- [ ] 打开总览表，这条出现在「百科」组，状态与价值列有值
- [ ] 正文里写一个 `[[来源笔记]] L1：「…」` 的双链，反向链接面板能看到
