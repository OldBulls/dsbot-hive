# 24 · 封面模板库、动态选型与重点稿沉淀指南（可选进阶）

> **可选声明**：本分册为**完全可选**的内容视觉进阶机制，**不启用完全不影响底座搭建、多 Bot 协作、知识库与工作台的日常使用**。
> **零内置素材声明**：本底座**不随包提供**任何作者项目的封面模板、示例成图、截图或品牌素材；请由你和自己的 Bot 围绕你的产品、品牌调性与受众现场建立专属模板库（未自建前工作台仅提供中立通用启动骨架供调试）。

## 一、这套机制解决什么问题

1. **避免封面风格单一疲劳**：长期只用同一套排版，账号主页与信息流容易显得机械、点击下滑。
2. **避免重点稿每次重画却无法复用**：花精力打磨出的高转化封面，如果只是一张扁平成图，下次换个选题还得从零开始。

---

## 二、模板库结构与 `styles` 注册表（兼容旧版 `templates`）

- **控制母版数量**：建议维护 **3–5 套**气质差异明显的风格母版，每套由「固定版式骨架」+「可变槽位（写明 `maxChars` 与是否必填）」组成。
- **通用目录结构**（以 `<总工作目录>/cover-templates/` 为例，可在工作台 `user/workbench.json` 的 `cover.registryPath` / `cover.usagePath` / `cover.outputRoot` 外置配置）：
  ```text
  <总工作目录>/cover-templates/
  ├── registry.json            # 模板注册表（唯一真源，推荐 styles 结构）
  ├── cover-usage.sqlite       # 默认使用记录库（也可指定 .json，格式 { version: 2, records: [] }）
  ├── assets/                  # 可复用自有底纹、图形壳、脱敏产品截图
  └── styles/<style-id>/       # 各套母版 HTML（按平台比例分版式，支持 {{slot}} 变量替换）
  ```
- **推荐 `registry.json` 最小示例（与 `wb.mjs cover` 引擎一致）**：
  ```json
  {
    "version": "1.0.0",
    "styles": [
      {
        "id": "editorial-card",
        "name": "观点大字卡",
        "mood": "warm-editorial",
        "moodLabel": "暖纸克制",
        "density": "medium",
        "topicTags": ["方法论", "观点拆解", "踩坑复盘"],
        "audiences": ["c", "b"],
        "status": "active",
        "version": "1.0.0",
        "platforms": {
          "xiaohongshu": { "width": 1080, "height": 1440, "template": "styles/editorial-card/xhs-3x4.html" },
          "zhihu": { "width": 1080, "height": 608, "template": "styles/editorial-card/zhihu-16x9.html" },
          "wechat_mp": { "width": 900, "height": 383, "template": "styles/editorial-card/wechat-235x1.html" }
        },
        "slotSchema": {
          "eyebrow": { "maxChars": 8, "required": false },
          "titleLine1": { "maxChars": 14, "required": true },
          "subtitle": { "maxChars": 24, "required": false }
        }
      }
    ]
  }
  ```
- **向后兼容说明**：若你已按早期草案建立了 `templates` 数组（`size: "1080x1440"`、`tags`、`tone`、`slots`）或旧版 `usage-log.json`（顶层数组、`{ entries: [] }` 或 `{}`），`wb.mjs cover` 会自动兼容读取，无需强制重写即可跑通完整流程。

---

## 三、跨平台 CLI 引擎与 90/10 分流（`wb.mjs cover`）

工作台内置零外部依赖的跨平台命令行引擎 `bin/wb.mjs cover`，覆盖五平台日常草稿分发与历史兼容规格（12 项预设）、动态轮换、无头浏览器直出与并发安全入账（macOS / Windows / Linux 通用）：

```bash
# 1. 环境体检（检查独立无头渲染器、注册表与存储状态）
node "<总工作目录>/workbench/bin/wb.mjs" cover doctor

# 2. 查看在用平台标准规格 / 列出当前模板库风格
node "<总工作目录>/workbench/bin/wb.mjs" cover specs
node "<总工作目录>/workbench/bin/wb.mjs" cover list

# 3. 动态选型（默认 routine 常规走模板；旗舰稿传 --tier flagship 或 --key，不可与 --tier routine 同传）
node "<总工作目录>/workbench/bin/wb.mjs" cover select \
  --platform xiaohongshu --tags "方法论,效率"

# 4. 无头浏览器渲染 PNG（--vars 传变量 JSON 文件路径；自动校验 IHDR 像素尺寸与路径安全）
node "<总工作目录>/workbench/bin/wb.mjs" cover render \
  --style editorial-card --platform xiaohongshu \
  --vars "<工作目录>/vars.json" --out "<输出目录>/cover.png"

# 5. 记录选用（SQLite 事务 / JSON 独占锁并发安全，支持 routine 与 flagship）并查看 90/10 统计
node "<总工作目录>/workbench/bin/wb.mjs" cover record \
  --platform xiaohongshu --template editorial-card --work-id "<作品ID>"
node "<总工作目录>/workbench/bin/wb.mjs" cover stats --days 30
```

- **90/10 建议分流与费用护栏**：常规日常稿（约 90%）默认走模板直出（`--tier routine`）；重大首发或高转化重点稿（约 10%）传 `--tier flagship` 或 `--key`，CLI 仅返回人工/视觉定制指引，**严禁自动触发任何付费生图 API**；`stats` 中的 90/10 比例仅作建议性参考，不设硬配额拦截。
- 网页操作、截图与常规验收优先用 ego-lite。离线批量渲染先核对临时用户目录、无登录态和凭据隔离能力。无法确认时只用可信的独立无头程序，禁止后台启动或回退到系统浏览器。
- 缺少独立渲染器时可用 `select`、`record`、`stats` 并手工出图。普通回归使用模拟，不能证明真实出图成功。发行人员须在公开投影副本设置 `WB_CHROME_PATH` 指向可信 `chrome-headless-shell` 的绝对路径，运行 `node scripts/release-bundle.mjs --check`。
- 发行验包与写入插件索引各自重跑真渲染，核验十种规格和两条命令行出图。未验、失败或跳过均不得放行。学员安装和升级无需为此安装浏览器。

---

## 四、平台尺寸、适配与动态选择规则

1. **先核对模板，再核对发布槽。** `wb.mjs cover specs` 列出在用平台与历史兼容的 12 项本地模板预设（知乎尺寸仅限本人独立手写参考）。发布尺寸与安全区见[分册 04j](04j-platform-visual-specs.md)。比例不一致时要重排换行、主视觉与安全区，**严禁把单张图硬裁套用全部平台**。遇到 `needs_visual_review: true` 必须人工目检。
2. **动态选型顺序**：先过滤 `status: "active"` 且支持目标平台的风格 → 同平台近期（默认 2–3 篇）避开重复 `id` 且相邻不撞同 `mood` → 命中疲劳上限（`fatigueGuard`）降权 → 按 `topicTags` / `audiences` / `density` 匹配度与近期使用更少者排序；无可用模板时必须明确报错，绝不静默硬套。
3. **数据驱动迭代**：按月或季度结合已发布作品真实点击/完读/互动数据，淘汰低效母版（置为 `deprecated`）并补入新方向。

---

## 五、重点稿封面 → 模板沉淀与职责验收

> **关键认知**：一张扁平的 AI 成图**无法一键变成模板**；可沉淀的是背后的**版式骨架、色板、字阶、图形容器与截图槽**。高度依赖专属人物插画或一次性构图的封面只沉淀色板与字阶，不强做成通用模板。

1. **七步入库流程**：`分层制作` → `拆层（背景/图形壳/文字/截图槽）` → `参数化（抽 {{slot}} 变量与 maxChars）` → `换新选题试渲染（wb.mjs cover render）` → `放大细看 + 手机缩略图双检` → `版权与合规扫描` → `写入 registry.json 入池`。
2. **资产与版权边界**：仅放自有底纹、通用图形框与脱敏自有截图；**严禁把他人素材、带水印原图或未授权字体/图片放入模板库**。
3. **职责分工**：视觉 Bot（或用户）维护模板结构、CSS、槽位约束与版本；写稿/排期 Bot **只填变量 JSON 调用 `wb.mjs cover`，严禁擅自改版式或突破字数上限**。发布前必查缩略图可读性、零溢出裁切、零违禁词与零隐私泄露。

---

## 六、一键复制给主 Bot 的启动提示词

```text
我想按 <技能目录>/references/24-cover-template-library-guide.md 搭建一套只属于我自己的封面模板库并接入 wb.mjs cover 动态选型（本底座不含作者的模板或示例图，请全部围绕我的业务现建）：
1. 先跑 wb.mjs cover doctor 检查本机无头渲染环境，并问清我的产品方向、主要平台、核心受众与 3–5 类常见内容主题；
2. 不要一口气建大库：先按我的调性给出 3 套差异化风格方向与样张让我确认（若我回“你直接定”，由你按规则拍板并简述理由）；
3. 确认后在我的工作目录下按 styles 注册表结构建立 registry.json、各平台 HTML 母版与 cover-usage.sqlite，并在工作台 user/workbench.json 绑定 cover.registryPath；
4. 后续日常稿默认走 wb.mjs cover select / render / record（90/10 常规直出与轮换防撞车）；重点稿走 --tier flagship 视觉定制（绝不自动调付费生图），发完表现突出再按七步流程沉淀入库。
```
