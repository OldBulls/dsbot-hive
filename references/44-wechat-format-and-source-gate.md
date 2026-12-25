# 44 · 公众号发布前格式检查与来源登记（`wb.mjs wechat`）

> **零依赖 MIT 洁净室程序**：纯 Node.js 标准库实现，不依赖任何外部排版技能提示词，正常路径 **0 大模型调用、0 网络请求**，跨 macOS / Linux / Windows 确定一致。

## 一、解决什么问题

微信公众号草稿推送前最容易带病入箱的五类事故：跨平台搬稿残留知乎语体或链接、头条 `2.35:1` 与次条 `1:1` 封面混用、HTML 缺行内样式或正文多出 `<h1>` 双标题、手机端巨段或吞掉段末语气标点、配图占位符与传入图片失配、以及稿件缺少可追溯来源登记单。

工作台内置双引擎与跨平台命令行子命令族 **`bin/wb.mjs wechat <check|source|preflight>`**，把上述检查全部下沉为本地确定性门禁，并与 `works prefill-check` 联锁。

## 二、五大组 12 条格式与合规规则（`wb.mjs wechat check`）

| 检查组 | 规则代码 | 级别 | 判定要点 |
| --- | --- | :---: | --- |
| **G1 去知乎化** | `WECHAT_DE_ZHIHU` | 阻断 | 标题、摘要、母稿、HTML 正文及标签属性零知乎平台词、域名与语体（如「谢邀」「题主」「点个赞同」） |
| **G2 封面与标题** | `WECHAT_COVER_SPEC` | 阻断 | 二进制头解析 PNG/JPEG/WebP/GIF：首条 `headline` 须 `2.35:1`（`±1.8%`）且 `>= 900×383`；次条 `sub` 须 `1:1`（`±1.8%`）且 `>= 500×500`，`<= 10MB` |
| **G2 封面与标题** | `WECHAT_TITLE_DIGEST` | 阻断/告警 | 标题非空且 `<= 64` 字；摘要 `> 120` 字阻断，`55–120` 字告警（建议 `<= 54` 字防手机截断） |
| **G3 样式与结构** | `WECHAT_HTML_UNSAFE` | 阻断 | 禁 `<script>`、`<iframe>`、`<form>`、`<object>`、`<embed>`、`<svg>`、事件属性 `on*=` 与 `javascript:` |
| **G3 样式与结构** | `WECHAT_HTML_INLINE_STYLE` | 阻断/告警 | 禁 `<style>`、外链 CSS、`position:fixed`；`<body>` 可见块级标签均须自带 `style="..."` |
| **G3 样式与结构** | `WECHAT_DOUBLE_H1` | 阻断 | 禁 `<body>` 内出现 `<h1>`（防与公众号标题栏重复；仅显式 `--allow-body-h1` 豁免） |
| **G3 样式与结构** | `WECHAT_MD_RESIDUAL` | 阻断 | 非代码块正文禁残留行首 `###`、成对 `**...**`、裸图片/链接语法或围栏反引号 |
| **G4 短段与标点** | `WECHAT_MOBILE_SHORT_PARA` | 阻断/告警 | 单段 `> 220` 字阻断；`141–220` 字、均段 `> 110` 字或连续 `> 6` 纯文本段告警 |
| **G4 短段与标点** | `WECHAT_PARA_PUNCTUATION` | 阻断/告警 | `>= 15` 字普通段末缺语气标点 `>= 2` 处阻断；传 `--source-md` 时吞掉母稿问号/感叹号/省略号直接阻断 |
| **G5 配图与红线** | `WECHAT_IMAGE_INTEGRITY` | 阻断 | 禁空 `src` / 坏图 / 外部防盗链图；`pre-push` 阶段 `[图片 N]` 占位符须与 `--images` 严格 1:1 匹配；`final-html` 阶段零占位残留 |
| **G5 配图与红线** | `WECHAT_NO_EXT_LINK` | 阻断 | 默认正文零外部超链接与裸网址（仅 `--allow-mp-internal-link` 放行公众号站内链接） |
| **G5 配图与红线** | `WECHAT_INDUCE_AND_LIMITS` | 阻断/告警 | 复用工作台词库拦截利诱转发、极限词、联系方式、二维码与己方报价红线 |

## 三、可追溯来源登记与双向哈希校验（`wb.mjs wechat source`）

1. **伴生存放，严禁入公开库**：每篇公众号稿件在**本地私密稿件目录**维护 `<slug>.sources.json`（`schema_version: 1`，未知字段硬拒），包含 `article_slot`、`title`、`html_sha256`、`markdown_sha256`、`creation_mode`、`origin_mother`、`sources[]`、`registered_at`。
2. **跨平台规范化哈希**：`canonicalTextSha256` 统一剥离 UTF-8 BOM 并将 `CRLF/CR` 归一化为 `LF` 后算 SHA-256，确保 Windows 与 macOS/Linux 下哈希 100% 一致。
3. **6 条确定性校验**：
   - `SRC_SCHEMA_INVALID`：缺必填字段、含未知字段、非法枚举或日期格式；
   - `SRC_HASH_MISMATCH`：**双向闭环**——核对 `html_sha256`、标题与槽位；若传入 `--source-md` 或登记单声明了非 `null` 的 `markdown_sha256`，必须核对母稿字节严格一致（漏传 `--source-md` 或改动任一字节均阻断）；
   - `SRC_MOTHER_DEPLATFORM_REQUIRED`：`creation_mode = "internal_mother_rewritten"` 须显式确认 `origin_mother.de_platformed_confirmed: true`；
   - `SRC_SENSITIVITY_BLOCKED`：仅放行 `public` 或带 `>= 6` 字授权说明的 `internal_authorized`；
   - `SRC_FACT_OR_PRIVACY_VIOLATION`：正文残留 `[NEED: verified ...]` 阻断；带单位统计数字且 `verified_facts` 为空记告警（`--strict-facts` 升级阻断）；
   - `SRC_PRIVACY_LEAK`：登记单内含本机用户路径、手机号、微信号或密钥前缀（`wba_`/`wbb_`/`ckb_`/`DSH_SECRET_`）直接阻断。

## 四、常用命令与工作台联锁

```bash
# 1. 单篇格式与配图检查
node "<工作台目录>/bin/wb.mjs" wechat check \
  --html "<稿件目录>/article.html" --cover "<稿件目录>/cover-900x383.png" \
  --slot headline --title "文章标题" --source-md "<稿件目录>/article.md" \
  --images "<稿件目录>/fig1.png,<稿件目录>/fig2.png" --stage pre-push --json

# 2. 来源登记校验与写入工作台作品索引（联动 works prefill-check）
node "<工作台目录>/bin/wb.mjs" wechat source register \
  --file "<稿件目录>/article.sources.json" --html "<稿件目录>/article.html" \
  --source-md "<稿件目录>/article.md" --title "文章标题" --work "<workId>" --json

# 3. 推草稿箱前全量预检（单篇或 --multi-json 多图文；退出 0 放行，1 阻断，2 缺参）
node "<工作台目录>/bin/wb.mjs" wechat preflight \
  --html "<稿件目录>/article.html" --cover "<稿件目录>/cover-900x383.png" \
  --sources "<稿件目录>/article.sources.json" --source-md "<稿件目录>/article.md" \
  --title "文章标题" --images "<稿件目录>/fig1.png,<稿件目录>/fig2.png" --json
```

> 关联工作台 `work_id` 后，`works prefill-check` 会自动重算磁盘 HTML 与关联 `copy_path` Markdown 母稿哈希；任一文件修改 1 字节未重新登记，`draft_allowed` 自动翻为 `false`。
