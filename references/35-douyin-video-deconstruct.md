# 35 · 抖音爆款拆解与原文还原

先保留可核对的原话与画面，再讨论为什么有效。笔记用于有权处理的个人研究，复用结构时换成自己的素材和表达。

## 拿到证据

1. 批量任务按作品串行处理，一条一个目录。主链路是 `fetch-ego-media` → `local-transcribe`（默认 large-v3）→ 关键帧（watch 或本地抽帧）→ `director-cut-studio` 的 `ref-breakdown.mjs`。先在底座技能根目录执行。

```bash
node scripts/fetch-ego-media.mjs "作品分享链接" --out "<PROJECTS_ROOT>/<项目>/参考素材" --json
node scripts/local-transcribe.mjs run "<audioPath>" --language zh --json
```

2. 第二条中的 `<audioPath>` 换成第一条返回的实际音频路径。没有音轨时按[分册 28](28-video-flywheel-and-ab-roll-guide.md)用 `--file` 导入获准使用的原件。按[分册 29](29-local-transcription.md)检查本机和模型，未就绪可用已有字幕加人工听校，注明缺口。
3. 从获准使用的原片抽取开头、每次切镜、大字和图表变化前后的帧，标秒数，逐帧核对 OCR 与口播。可选的本机识别和依赖复检见[分册 38](38-video-extraction-deps.md)。缺原片只做有依据的部分，不能从音轨猜画面。
4. 按[分册 25](25-director-cut-studio.md)执行导演拆解，依次初始化、填写、校验、导出主报告（`init`、`validate`、`export-md`）。缺工具或材料时标未完成，不冒充校验通过。
5. 仅在主报告完成且材料获准外发后，才按[分册 33](33-doubao-cli-second-opinion.md)选用豆包 CLI 第二意见，默认关闭，单进程串行。它不替代主链路，不进门禁。仅记录有证据的补充与分歧，冲突以主链路为准。

**图文分支**：识别到 `/note/` 先确认单图或轮播，跳过无意义的音轨等待。通过 `ego-browser` 复用 ego-lite，只读获取允许使用的原图，按页编号，用多模态视觉逐页还原并放大校对。没有工具时请手动导入获授权图片。遇登录失效或验证就停，不绕过限制。无口播的部分注明【视频未提及】，页码代替时间码。

## 写入知识库

保存到 `<KB_ROOT>/30_Sources/douyin/YYYY-MM-DD-简题-作者.md`。日期用采集日，文件名去掉路径符号。按[分册 04i](04i-kb-note-schema.md)从 `templates/vault-skeleton/90_System/Templates/source.md` 复制完整头部，以作品标识或原始链接查重，已有笔记先比对再补充。

```yaml
---
id: "<唯一来源标识>"
doc_type: source
schema_version: 1
title: "<原标题>"
aliases: []
author: null
captured_at: "<带时区的采集时间>"
published_at: null
updated_at: "<带时区的更新时间>"
converted_to_topic: false
duplicate_of: null
entities: []
external_id: null
linked_work_id: null
media_refs: []
project_scope: [global]
sensitivity: internal
source_platform: douyin
source_url: "<原始作品链接>"
status: raw
summary: ""
topics: []
value_score: 3
---
```

填写实际作者、作品编号、时间、摘要和相对媒体路径，未知可空字段保留空值。不要记临时签名地址。下列六个板块顺序固定。
没有说的标【视频未提及】，说了但没有独立证据的标【口头声称/待核实】，分析者延伸的结论标【推演】。每个判断附时间码或页码。

## 〇、口播原文与关键画面文字完整还原

按自然语义分段，逐句保留口播原话，不浓缩、不润色。另起一行抄录对应画面的大字、字幕、图表标题、单位和数值，区分口播与 OCR。
ASR 可能有错字，不能当作逐字标准原文。回听有疑问处，听不清标【听不清】，看不清标【看不清】。保留口播和画面矛盾处及校对记录。

## 一、脚本与留存拆解

逐点记录前 0–3 秒吸引注意的信号，前 0–15 秒兑现了什么。按顺序写中段论点、观众疑问如何变化、结尾如何收束。标出可能流失点、最强的 1–2 个留存机制与 1–2 个具体改法。无后台数据不推定真实留存率。

## 二、立场、事实、观点分离

列出可观察事实及出处、作者口头声称、核心主张和目标受众。利益关系有证据才记录，不能把推测写成动机。

## 三、底层逻辑与适用边界【推演】

从决策心理、信息成本或分发变现逻辑解释一个机制，给出成立条件、反例和失效边界。

## 四、轻创业机会与最小验证（MVP）【推演】

只选一个痛点，列出 48 小时内能接触的人、最小交付、验证信号和停止条件。说明 AI 或自动化能省哪一步。没有合适机会就说明原因，不硬套软件、卖课、卖模板或陪跑。

## 五、结构复用建议【推演】

列出可以保留的节奏、证据顺序以及须更换的对象、案例、痛点和画面。新文案按[分册 34](34-copy-atomic-blocks.md)写，镜头可从[展厅](../templates/video-components/showcase/index.html)选，制作与交付沿用分册 28、04j、31。
