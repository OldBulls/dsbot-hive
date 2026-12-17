# 28 · 视频组件只读推荐、产品七拍 A/B-Roll 与参考片深看飞轮（可选）

> **适用范围**：本分册配套 `dsbot-hive 2.4.0` 与 `director-cut-studio` Phase 1 能力（**可选**，不启用不影响多 Bot 底座、知识库与工作台日常使用）。全程零第三方 npm 依赖、零候选代码执行、零自动公开发布。

---

## 一、官方合规视频资产全貌（`templates/video-components/`）

随 `dsbot-hive 2.4.0` 同步下发至 `<技能目录>/templates/video-components/`（共 **316** 个纯文本文件，零二进制媒体、零私有明细，保留 `_inventory/summary.json`）：

1. **`catalog.json`（`v0.6.0`，46 条组件：33 MIT + 13 Apache-2.0，含 `original/neo-editorial-flow/` 4 个原创 MIT 组件）**：全部补齐统一 10 键 `recommendProfile`（仅 `clean-chapter-divider` 为 `transition`，其余 45 条为 `segment-scene`；3D 透视组件锁定 `engines: ["remotion"]` 与 `hostPipPolicy: "force_hidden_dense"`）。
2. **`shot-cards-index.json`（157 张 Apache-2.0 镜头卡，124 + 33）**：由 `scripts/build-shot-index.mjs` 按三层确定性流水线生成（10 类基线矩阵 → 时长三分支 `148/4/5` 与本卡配方章节 3D 判定 `35` 真 3D / `122` 平面 → `shot-cards-overrides.json` 14 条显式覆写），统一保留 `Copyright 2026 Wei Yihao` 署名；其中 4 张 `rhythm` 总纲卡标为 `sequence-grammar`。
3. **`sequence-recipes.json`**：面向产品口播与实机宣传的多镜节奏串镜配方参考，所有引用 ID 均取自已清权 46 + 157 库。

校验本机 157 卡索引完整性（零写盘只读验证）：

```bash
node <技能目录>/scripts/build-shot-index.mjs --verify
```

---

## 二、产品口播七拍 A/B-Roll 与确定性只读推荐

面向任意软件、效率工具或服务宣传片，统一按「**产品简报 → 分镜需求单 → 只读推荐 → 七步门禁**」闭环执行（`<dcs>` 为本机已装的 `director-cut-studio` 目录，`<vc>` 为 `<技能目录>/templates/video-components`）：

1. **填通用产品简报（8 个必填块，0 品牌绑定）**：复制 `<dcs>/templates/product-brief.generic.json` 填写产品定位、受众场景、带核验口径的痛点成本（无口径数字报 `UNVERIFIED_NUMERIC_CLAIM`）、1–3 项替代方案死穴、1–3 项带磁盘 SHA-256 或官方条款的实证 `proof`、核心差异与低门槛行动（`hold_min_sec >= 1.2`）。
2. **生成分镜需求单（`build-brief`）**：传入产品简报与词级时间轴 JSON——段数 `>= 7` 走七拍单调 DP（`pain_hook → status_quo_cost → alternatives_fail → capability_turn → live_proof → why_this_differentiator → cta`）；`4–6` 段映射核心四拍；`< 4` 段直接退 `2`。当 `item_count >= 4` 或每秒字数 `> 7.5` 时自动标 `high_text_density: true`。
3. **只读 Top-3 推荐（`recommend`）**：对 46 + 157 官方资产先验 Canonical JSON SHA-256 白名单，再经五道硬过滤（`H0` 拦无证据 B-roll、`H1` 7 项商用许可、`H2` 折叠替代项与同角色匹配、`H3` 引擎匹配且高密文本段硬拦 3D 并锁 `pip_state: "hidden"`、`H4` 时长与素材槽位）与五维打分，输出确定性 Top-3 草稿并原样保留官方 `license` 与 Apache-2.0 署名。
4. **双模式门禁与状态机联动**：
   - **产品口播（默认 `--mode product-ab-roll`）**：强制校验官方 46 目录 + 157 索引哈希、`--product-brief`、`1 Claim = 1 Proof` 磁盘真文件与哈希、词锚 `trigger_word`、三层文字零复读、连续 B-roll `<= 3` 段 / `<= 18s`、许可 1:1 等值与 Apache 署名防剥离；
   - **纯知识口播（`--mode legacy-knowledge`）**：可使用内置 12 机制目录或官方 46 目录，同时启用四重防伪装反查（含产品字段或 `product-brief.json` 的项目严禁走纯知识模式）；
   - `project-ctl.mjs advance --to plan|keyframes` 直接联动 `keyframe-manifest.mjs verify` 与 `component-gate.mjs`，任一失败零写盘。

```bash
node <dcs>/scripts/component-recommender.mjs build-brief \
  --product-brief <proj>/product-brief.json \
  --script-timeline <proj>/script-timeline.json \
  --out <proj>/storyboard-brief.json --json

node <dcs>/scripts/component-recommender.mjs recommend \
  --brief <proj>/storyboard-brief.json \
  --catalog <vc>/catalog.json \
  --shot-index <vc>/shot-cards-index.json \
  --emit-manifest-draft <proj>/storyboard-manifest.json --json

node <dcs>/scripts/component-gate.mjs check \
  --manifest <proj>/storyboard-manifest.json \
  --product-brief <proj>/product-brief.json \
  --catalog <vc>/catalog.json \
  --shot-index <vc>/shot-cards-index.json \
  --stage plan --json
```

---

## 三、参考片深看飞轮（L0 离线拆片 + 14 维审美笔记）

收藏夹或参考视频拆解统一通过 `<dcs>/scripts/flywheel-digest.mjs` 执行（零内置 HTTP 客户端，支持 `obsidian-folder` 默认扫描 `30_Sources/`、`exported-kb-json` 离线过滤内部文档及 `direct-input` 本地样片/公开链接）：

- **安全与配额底线**：阶段 A 首跳 URL/DNS 预检 + 阶段 B 落地媒体直链复核（拦截私网/环回/CGNAT/`::ffff:` 映射地址）；单文件 `<= 150 MiB`、时长 `<= 30 分钟`、临时目录 `<= 300 MiB`、抽帧 `<= 48` 张（宽 `<= 1024px`）；无 Shell 子进程执行，临时帧在系统临时目录阅后即焚，锁死 `rights.media_reused = false`。
- **结构化沉淀**：产出通过 `ref-breakdown.mjs validate` 校验的 14 维 `craft_anatomy` 拆解 JSON，以及带原子硬链锁、`event_id` 与 `crc32` 的纯文字桥段账本（`pattern-inbox.jsonl`）。

```bash
node <dcs>/scripts/flywheel-digest.mjs \
  --source-adapter direct-input \
  --file <sample.mp4> \
  --out-dir <proj>/fw-out --json
```

---

## 四、双端升级体检与 Phase 1 边界说明

- **版本同步体检**：升级 `dsbot-hive` 或 `director-cut-studio` 后运行 `node <技能目录>/scripts/upgrade-audit.mjs --json`，其中的 `videoFlywheelSync` 检查项会只读核对 46 目录 / 157 索引的 Canonical JSON SHA-256 是否与本机已装 `director-cut-studio` 白名单一致，并给出精确更新命令。
- **明确边界**：本阶段仅提供基于官方已清权 46 + 157 静态资产的只读推荐、离线深看拆解与静态分镜门禁；不包含 AI 自动编写新组件代码、扩展外部目录或 `custom-authored` 直通，最高交付仍止步本地待审草稿（`draft_ready`），绝不代点公开发布。
