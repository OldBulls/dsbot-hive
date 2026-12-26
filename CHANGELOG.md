# CHANGELOG

本文件记录 `dsbot-hive` 的版本演进。版本号遵循 SemVer；每条必须写明「课次 ↔ 版本」兼容性，避免升级打断在读学员。

## 2.23.0 学员候选 · 兼容第 1 期全部 2.x 进度

- 增加[剪辑手账](references/46-ai-edit-brief-handbook.md)及实战经验，按需查阅 58 篇顶层分册。
- 修复日历与知识库复检状态回显，减少日常序数词误报。拆分技能安装条件和禁用清单，保留个人停用决定。
- 组件目录 0.8.0 正式登记四项原创原语，展厅可选 55 项组件和 157 张镜头卡。同步视觉灵感锚点及导演工具 v0.7.2。旧项目选用透视项时须提供独立口播时间线原件，否则请改选非透视项。

## 2.22.2 学员候选 · 兼容全部 2.x 进度（第 1 期）

[分册 25](references/25-director-cut-studio.md) 末尾补充两句剪辑交接提示和一个按帧复验的返工示例。按需查阅，原有流程、必填项和数据结构不变。

## 2.22.1 学员候选 · 兼容全部 2.x 进度（第 1 期）

全量代码对抗审计安全加固补丁版（`w2221`），一次闭合 P0 1 / P1 7 / P2 3 共 11 项可复现边界缺陷，全仓顶层参考分册维持 `57` 篇、能力数维持 `104`：
- **五平台收口与工作台母版防绕过（P0-1 / P1-5 / P1-6 / P1-7 / P2-3）**：修复 `templates/workbench-shell/src/api/bot.mjs` `POST /api/bot/works` 命中存量仅作选题来源平台（如历史 `zhihu_article`/`zhihu_answer`）时允许同 `ext_key` 换平台或推进状态的绕过，统一返 `400 SOURCE_ONLY_PLATFORM` 且库内原行零改动；加固 `src/rules/risk-review.mjs` 双侧来源平台校验；升级 `src/lib/wechat-format-check.mjs` 支持全量十六进制/十进制 HTML 实体安全解码（拦截越界码点防 `RangeError`）、全 Unicode `Cf` 不可见字符剥离、`WECHAT_NO_EXT_LINK` 无引号/单引号/空白 `href` 识别、空正文强制 fail（`WECHAT_HTML_UNSAFE`）、以及配图占位符与 `<p>` 块严格对齐（拦截 `<div>[图片N]</div>`）。
- **三处路径守卫祖先软链写穿封堵（P1-1）**：加固 `scripts/lib/draft-export/{probe,builder}.mjs`、`scripts/lib/subtitles/{ffmpeg-burn,exporters}.mjs`、`scripts/bilingual-subtitles.mjs` 与 `scripts/lib/local-asr.mjs`，改用「向上解析最深已存在祖先 `realpathSync` + 全祖先链用户符号链接检测 + 技能目录双向防写穿」，在放行合法 `./` 与 `../` 相对路径的同时彻底拦截多级未建子目录的软链写穿。
- **草稿导出防误删与路径穿越加固（P1-2 / P2-1）**：加固 `scripts/lib/draft-export/builder.mjs` `--overwrite` 外源保护，要求 `draft_export_manifest.json` 含完整结构签名（`schemaVersion`/`generator`/`target`/`draft_name`/`draft_id`/`exported_at`）、全量通过 `validateDraftDir` 核心 JSON 与媒体哈希核验，且目录下零未登记外源子文件，伪造 44B 清单或混入外源文件硬拒 `DE_FOREIGN_DRAFT_PROTECTED` 且原文件零改动；加固 `scripts/lib/draft-export/validator.mjs` 拦截 `media_assets.rel_path` 与 `native_chapters.path` 任何 `..`/反斜杠/绝对路径/软链逃逸。
- **双语字幕导出保护与 IR 数值硬校验（P1-3 / P2-2）**：修复 `scripts/lib/subtitles/exporters.mjs` 未传 `--overwrite` 时误删历史 `.bilingual.srt` 的缺陷（改报 `SUB_OUTPUT_EXISTS` 零删除，仅显式 `--overwrite` 时清理）；加固 `scripts/lib/subtitles/ir-builder.mjs` `validateBilingualIrForExport` 强制校验 `canvas`/`layout` 数值合法性与 `spoken_track`/`translation_track` 全量 cue 时间戳非负、有限、`start_s < end_s` 及单调不重叠。
- **视觉参考逗号后撤回修复（P1-4）**：修复 `templates/skill-orchestrator/scripts/visual-stage.mjs` 对「…，算了不找了」「…，算了」「…，取消吧」「…，就当我没说」「…，不用找了」「…，别找了」等逗号后撤回表达的漏判（统一 `skipped: true` / `skipKind: action` 不路由 `visual-inspiration`），并保持 `598/598` 封存历史对抗向量 100% 零偏差；同步刷新 `SKILL.lock`、`scripts/lib/bundled-router.mjs`、`templates/workbench-shell/core-manifest.json`、`scripts/upgrade-inventory.json` 与 `scripts/update.mjs` 封印。
schema 2 不升；index.sqlite user_version 2 不变；`upgrade_from` 增 2.22.0；本版不投放预览。

## 2.22.0 学员候选 · 兼容全部 2.x 进度（第 1 期）

新增外置按需可选能力「轻量化跨平台剪映 / CapCut 草稿导出（`draft-export`，`w2220`）」，全仓顶层参考分册对齐至 `57` 篇，能力数升至 `104`：
- **纯 Node.js 零第三方依赖 5 模块 MIT 实现**：新增 `scripts/draft-export.mjs`（`probe` / `build` / `validate` 三子命令与 18/18 `DE_*` 错误码）与 `scripts/lib/draft-export/{probe,media-probe,builder,validator}.mjs`，零 npm/Python 依赖、零联网、正常路径零大模型调用，全链路无害忽略 macOS 系统扩展属性（零 `xattr` 调用），跨平台支持 `./` 与 `../` 相对路径并拦截 URL/UNC/ADS/符号链接/Windows 保留设备名。
- **单向正向明文草稿生成与外源草稿保护**：绝不反读或解密客户端保存的加密草稿（`DE_ENCRYPTED_DRAFT_UNSUPPORTED`），从零正向双写同构 `draft_content.json` + `draft_info.json` 与 `draft_meta_info.json`、`draft_export_manifest.json`；默认导出独立便携草稿包（`--out-dir`，`Resources/media/` 内容哈希去重拷贝 + 便携路径占位符，零宿主机隐私路径泄露）；显式 `--install-to-drafts` 新建独立子目录；`--overwrite` 仅放行携带本工具 `draft_export_manifest.json` 的导出目录，硬拒覆盖用户原生草稿（`DE_FOREIGN_DRAFT_PROTECTED`）。
- **微秒排轴与 `bilingual-captions-v1` 双语零漂移无缝衔接**：主视频轨左闭右开微秒无缝拼接、独立口播音轨与 BGM（自动裁齐主轴/可选循环 + `audio_fades` 淡入淡出）、`bilingual-captions-v1` 原声与译文物理双文字轨与安全区归一化 `transform.y` 映射（`config.maintrack_adsorb: false`，反向复算 `baseline_cues_sha256` 强制 `0ms` 零漂移）、单行禁换行、`native-chapters.json` 严格旁件输出（零画内进度条）。
- **分册、清单、双轨实测与三端 CI**：新增 `references/45-jianying-draft-export.md`（≤120 行）、离线单测 `scripts/test/draft-export.test.mjs`（`DE-A01`–`DE-A15`，纳入 `core-tests.txt` `35` 文件三端 CI 基线）与本机真机验收脚本 `scripts/test/draft-export-e2e.mjs`；同步更新 `SKILL.md`、四语 `README*.md`、`references/25`、`versions.manifest.json`（`opsTooling.draftExport`）、`scripts/hive-check.mjs`（`104` 能力）、`scripts/upgrade-audit.mjs`、`scripts/incremental-verify.mjs`（`w2220-draft-export-suite` + 独立分流 `w2220-draft-export-e2e`）、`scripts/upgrade-inventory.json` 与 `scripts/update.mjs` 封印。
schema 2 不升；index.sqlite user_version 2 不变；`upgrade_from` 增 2.21.0；本版不投放预览。

## 2.21.0 学员候选 · 兼容全部 2.x 进度（第 1 期）

合入「五平台草稿分发收口 + 公众号自研格式检查与可追溯来源登记（`w2198`）」，全仓顶层参考分册对齐至 `56` 篇：
- **五平台草稿分发收口（读写分离）**：升级工作台母版 `templates/workbench-shell/`（`rules/platforms.default.json`、`src/lib/rules-loader.mjs`、`src/rules/risk-review.mjs`、`src/api/{kb,works,bot}.mjs`、`bin/wb.mjs`、`public/{index.html,components/platforms.js,views/overview.js}`）——知乎在平台规则层显式标记 `sourceOnly: true` / `distributionEnabled: false`，全面阻断建题/建稿/状态推进/回填上线/自动排单与 Bot 派单（返回 `400 SOURCE_ONLY_PLATFORM`），同时保留历史台账只读查询、蓝海题池与 `review-archive`/`cancel-idea` 合规收口通道；知乎来源灵感可跨平台转入五平台创作；前端全面消除固定「六平台 / `/6`」硬编码。
- **学员端知乎 7 天封禁风控警示与分册收口**：重写 `references/04k-zhihu-anti-ai-rules.md` 与 `references/17-playbook/platforms/zhihu.md`，置顶高危风控红线警示（明确告知即便仅用 AI 润色再手动上传仍极易触发折叠或账号 7 天禁言/封禁，知乎仅作选题来源，如需发知乎须由本人全程独立手写并手动上传）；同步收口 `references/{04j,24,31,34,37}`、`references/17-playbook/workbench/content-production-loop.md`、`SKILL.md` 与四语 `README*.md`。
- **公众号自研确定性格式检查与来源登记（100% MIT 洁净室零依赖）**：在 `templates/workbench-shell/src/lib/` 新增纯 Node.js 标准库双引擎 `wechat-format-check.mjs`（5 大组 12 条 `WECHAT_*` 规则：去知乎化、首条 `2.35:1` ≥900×383 / 次条 `1:1` ≥500×500 二进制头尺寸解析、安全标签与全行内样式、禁正文 `<h1>`、禁 Markdown 残留、手机端短段与段末语气标点保真、配图占位符 1:1 匹配、禁外链与利诱极限词）与 `wechat-source-registry.mjs`（6 条 `SRC_*` 规则：Schema 严格校验、跨平台 `CRLF/LF` 规范化 `html_sha256` 与 `markdown_sha256` 双向闭环校验、内部母稿去平台化确认、敏感级别授权、待核占位及隐私密钥拦截），接入 `wb.mjs wechat <check|source|preflight>` CLI 与 `works prefill-check` 联锁，补齐 100% 中文标签（`rules/labels.default.json`、`zh-codes.mjs`、`i18n.js`），新增操作分册 `references/44-wechat-format-and-source-gate.md`（≤120 行）。
- **测试、清单与跨平台 CI**：更新 `templates/workbench-shell/core-manifest.json`、新增母版 `test/m124-w2198-five-platforms-and-wechat.test.mjs` 与底座 `scripts/test/w2198-wechat-and-five-platforms.test.mjs`，纳入 `scripts/test/xplat/core-tests.txt`（`34` 文件三系统 CI 基线），同步更新 `scripts/upgrade-audit.mjs`、`scripts/incremental-verify.mjs`、`scripts/upgrade-inventory.json` 与 `scripts/update.mjs` 封印。
schema 2 不升；index.sqlite user_version 2 不变；`upgrade_from` 增 2.20.0；本版不投放预览。

## 2.20.0 学员候选 · 兼容全部 2.x 进度（第 1 期）

合入「6 个高审美动效网站沉淀（`w2196`）」与「视觉灵感六库 `visual-inspiration`（`w2197`）」，全仓顶层参考分册对齐至 `55` 篇，能力数升至 `103`：
- **高审美动效参考分册（`w2196`）**：新增 `references/42-motion-design-references.md`（57 行，分场景选站路由、绿/黄/红商用许可红绿灯、与 `finesse-ui` 实现路线映射及 `/icons` 仅查图标名不点复制边界），在 `SKILL.md` 路由表与 `templates/bot-roster.json` `🎨视觉设计` 角色段各加 1 句按需指引，零捆绑外部源码/截图/Cookie。
- **随包 MIT 视觉灵感六库（`w2197`）**：新增 `templates/visual-inspiration/` 11 个纯文本零依赖文件（S1 配色 / S2 构图 / S3 排版 / S4 动效 / S5 镜头 / S6 提示词原创种子、`derive()` 参数不变量、6 大来源适配器、逐件核权 `rights()`、`sources.mjs` 字母数字冒号标签放行 `3D:/4K:/5G:` 同时严格拦单字母盘符与全角伪豁免、刷新 `anchors.json` 至 `2.19.0` 51 组件真源指纹、`image-request.mjs` 订阅制防火墙、安装树外 `node:sqlite` `STRICT` 个人库 `schema.sql`）及操作分册 `references/43-visual-inspiration.md`。
- **随包编排器非侵入式视觉阶段接入**：新增 `templates/skill-orchestrator/scripts/visual-stage.mjs`（四层确定性意图/极性/对称交付物分类器，实跑 `W1116`–`W1408` 6 套封存向量 `598/598` 零偏差、深冻结零突变），保持 `templates/skill-orchestrator/SKILL.md`（`1,990B <= 2,000B`）、`dispatch.mjs`、`DEFAULT_CHAINS`（`14/144/229`）与 `41` 条冻结 `FIXTURES` 零回归；在 `skill-router.mjs` 接入标题引文/工具禁令预提取与剩余原任务回落，在 `templates/skill-orchestrator/references/{web,poster,director,talk}.md` 补按需说明。
- **供应链、脱敏与门禁升级**：新增 `scripts/lib/bundled-visual.mjs`，`SKILL.lock.bundledSkills` 扩至 `4` 项（含 `skill-orchestrator` `22` 文件与 `visual-inspiration` `11` 文件）并同步更新 `scripts/lib/bundled-router.mjs`、`scripts/lib/upgrade-coverage.mjs`、`scripts/skill-guard.mjs`、`scripts/install-skills.mjs`、`scripts/upgrade-audit.mjs`、`scripts/hive-check.mjs`（`103` 能力）与 `scripts/incremental-verify.mjs`（新增 `w2197-visual-inspiration-suite`）；`scripts/sanitize-scan.mjs` `TEXT_EXTS` 新增 `.sql` 后缀全量扫描（`0` 命中）；新增跨平台离线单测 `scripts/test/visual-inspiration.test.mjs` 与 `scripts/test/visual-stage.test.mjs` 并纳入 `scripts/test/xplat/core-tests.txt`（`33` 文件基线）与 `.github/workflows/w2150-xplat.yml`。
schema 2 不升；index.sqlite user_version 2 不变；`upgrade_from` 增 2.19.0；本版不投放预览。

## 2.19.0 学员候选 · 兼容全部 2.x 进度（第 1 期）

新增 5 枚 100% 洁净室原创 MIT 双栈（HyperFrames + Remotion）视频组件原语与双栈适配器，视频组件目录升级至 `v0.7.0`（51 组件 + 157 镜头卡）：
- 新增 `templates/video-components/original/primitives/` 7 份纯文本零依赖 `.mjs` 文件（保持 `stage.mjs` 逐字节零改动）：`blind-slot-reveal-matrix.mjs`（盲盒空槽·挂词模糊揭晓矩阵）、`strike-to-rulebook-ledger.mjs`（误区划线·动态收纳规范手册）、`wallclock-milestone-sprint.mjs`（真实壁钟·跨午夜里程碑总耗时冲刺轨）、`detour-vs-direct-path-stage.mjs`（绕行旧路径 vs 直线捷径空间对照台，零外部耦合）、`synced-excerpt-metric-plaque.mjs`（文献微倾划词·荧光笔刷联动滚数铭牌，强制 `sourceCitation` 数据诚实门禁）、`remotion-adapter.mjs`（HyperFrames + Remotion 双栈零外部导入适配器）与 `tests/primitives-v2190.test.mjs`；`templates/video-components/` 纯净文件数由 `400` 升至 `407`。
- 升级 `templates/video-components/catalog.json` 至 `v0.7.0`（`51` 组件：`38 MIT + 13 Apache-2.0`，`39` 项文件级 SHA-256 + `4` 项共享 helper SHA-256，全量 `51/51` 10 键 `recommendProfile`），同步更新 `sequence-recipes.json`、离线展厅 `showcase/index.html`（`55` 项 / `208` 唯一 ID / `76` 预览不变 / 100% 简体中文标签）与组件库文档。
- 升级 `scripts/build-shot-index.mjs`（导出 `HIVE_CATALOG_51_PRESET` 与 `LOCAL_CATALOG_51_PRESET` 双端显式预设、支持 `--catalog-preset <hive-51|local-51>`、多源去重 `sharedHelperSha256` 校验与 `original/primitives/` CSS 3D 扫描）、`scripts/release-bundle.mjs`（门禁 4 更新至 `51/39/4/157`）、`scripts/upgrade-audit.mjs`（`REQUIRED_SKILL_FILES` 补齐 7 文件、`videoFlywheelSync` 升级至 `0.7.0/51/157`）、`scripts/incremental-verify.mjs`（新增 `w2195-video-components-suite` 与独立分流 `w2195-video-components-render`）及轨道 2 真机断网无头渲染脚本 `scripts/test/video-components-v2190-render.mjs`。
- 同步升级 `SKILL.lock` 中 `director-cut-studio` 至正式版 `v0.7.1`（`89381ff7`，白名单新增 `dsbot-hive-video-components-51` 并保留 `12/42/46` 向后兼容）及 `scripts/lib/bundled-router.mjs` 锁表哈希、`PM-A21` / `BS-A19` 联锁断言；`scripts/test/xplat/core-tests.txt` 纳入 `video-flywheel-sync.test.mjs`（31 文件基线），同步更新 `versions.manifest.json`（`videoComponents: 2.8.0`）、`SKILL.md`、`references/{25,27,28}`、四语 `README*.md`、`scripts/upgrade-inventory.json`（`102` 能力 / `1,113` 文件）与 `scripts/update.mjs` 封印。
schema 2 不升；index.sqlite user_version 2 不变；`upgrade_from` 增 2.18.0；本版不投放预览。

## 2.18.0 学员候选 · 兼容全部 2.x 进度（第 1 期）

新增外置按需可选能力「英文识别与中英双语字幕」：
- 升级本地转写（`scripts/local-transcribe.mjs` + `scripts/lib/local-asr.{mjs,py}`）：将 100% MIT 的 `faster-whisper` 置为首选默认引擎（新建独立私密 venv 仅装纯二进制轮子 `faster-whisper==1.2.1`，同时无感复用既有 `watch` 环境与缓存）；新增 `--language zh|en|auto`（`auto` 启用 `multilingual=True` 适配中英混说）、`--word-timestamps`、固定 `task="transcribe"` 与原子 `--out <asr.json>`（3 位小数秒级时间戳 + `seg_0001`）；引入三级磁盘门槛（已缓存 `0.5 GiB` / 仅缺 venv `1.5 GiB` / 冷下载 `8|5 GiB`），保留默认 `large-v3` 不自动降级；`whisperx` 旧回退分支完整捕获 `(ImportError, PermissionError, OSError, RuntimeError)` 并在非 0 退出时解析 `ASR_ERROR=` 返回精确中文引导。
- 新增纯 Node.js 零第三方依赖确定性双语字幕工具链（`scripts/bilingual-subtitles.mjs` + `scripts/lib/subtitles/{splitter,ir-builder,exporters,ffmpeg-burn}.mjs` 共 5 模块，18/18 `SUB_*` 错误码）：支持 `probe-fonts`（经 `fc-list`/物理磁盘实测字体与 `ffmpeg >= 5.1` `libass`）、`compile`（子句 `${rawId}_a/_b` + `parent_id` 派生、冻结单轨 `spoken.ir.json` 直通继承、中英混说原子分词禁劈词、孤字双向重平衡、去行尾标点、超长零静默截断）、`export`（`.zh.srt`/`.en.srt`/`.bilingual.srt`/`.ass` 含 `WrapStyle: 2` 与安全区/`.remotion.json`/`native-chapters.json`）与 `burn`（同盘临时 `stageDir` + `cwd` 纯 ASCII `ass=filename=captions.ass` 免转义跨平台烧录与帧数/音轨/`faststart` 复核）。
- 同步升级 `SKILL.lock` 中 `director-cut-studio` 至正式版 `v0.7.0`（`0f3972df`，新增 `bilingual-captions-v1.schema.json` 与 `video-qc` 双语门禁）及 `scripts/lib/bundled-router.mjs` 锁表哈希；新增参考分册 `references/41-bilingual-subtitles.md`、离线单测 `scripts/test/bilingual-subtitles.test.mjs`（30 文件基线，18/18 错误码）与本机真机验收脚本 `scripts/test/bilingual-subtitles-e2e.mjs`；更新 `SKILL.md`（53 篇）、`references/{25,29,38}`、四语 `README*.md`、`versions.manifest.json`（`opsTooling.bilingualSubtitles`）、`scripts/hive-check.mjs`（102 能力）、`scripts/upgrade-audit.mjs`、`scripts/incremental-verify.mjs`（`w2180-subtitles-suite` + 独立分流 `w2180-subtitles-e2e`）及 `.github/workflows/w2150-xplat.yml`（Ubuntu 装 `fonts-noto-cjk` 并三端硬验 `libass`）。
schema 2 不升；index.sqlite user_version 2 不变；`upgrade_from` 增 2.17.0；本版不投放预览。

## 2.17.0 学员候选 · 兼容全部 2.x 进度（第 1 期）

新增外置按需可选能力「人像抠像」（`scripts/portrait-matting.mjs` + `scripts/lib/matting/{env-and-venv.mjs,model-store.mjs,ffmpeg-chromakey.mjs,runner.mjs,matting_worker.py}` 共 6 个零随包权重模块，100% 商用合规 Apache-2.0 / MIT，硬禁非商/GPL 权重）：提供纯只读零写入 `probe`（恒退 `0`，含 `ffmpeg >= 5.1` 及 5 项编解码器探测）、强制 `--yes` 授权的独立私密 `setup`（`~/.dsbot-hive/portrait-matting/`、`0700/0600` ACL 复核、64 位 Python `3.11/3.12`、5 平台 `venv-lock.json` 与分站独立 40 位 `revision` + 全文件 SHA-256 的 `models.lock.json`、支持 `hf-mirror`/`modelscope`/`huggingface` 自动回退与 `--model-file` 离线导入）、纯离线 `warm`、双 `ffmpeg` 流式口播视频抠像 `video`（绿幕 `chromakey`/`colorkey` 零下载直出或 `MODNet` 流式防抖，支持 `0:<vIdx>` 排除 `attached_pic`、`-fps_mode passthrough` 保 VFR 帧数、`WORKER_SUMMARY` 三重帧守恒与 `webm-alpha`/`matte-pair(yuvj420p+pc)`/`prores4444(10/12le)` 实测验真）以及免 `ffmpeg` 静态封面抠像 `image`（`BiRefNet-Lite` FP16 / `MODNet`，输出 8-bit `RGBA PNG`）。
同步升级 `SKILL.lock` 中 `director-cut-studio` 至正式版 `v0.6.0`（`477f25f8`，含轻量纯 Node.js `video-qc` 与 11 项 `approval_binding`）；新增参考分册 `references/40-portrait-matting.md`、离线轨道单测 `scripts/test/portrait-matting.test.mjs`（29 文件基线，29/29 错误码）与本机授权真模型验收脚本 `scripts/test/portrait-matting-e2e.mjs`；更新 `SKILL.md`（52 篇）、`references/25`、`references/38`、`versions.manifest.json`（`opsTooling.portraitMatting`）、`scripts/hive-check.mjs`（101 能力）、`scripts/upgrade-audit.mjs`、`scripts/incremental-verify.mjs`（`w2170-matting-suite`）及 `.github/workflows/w2150-xplat.yml`（三端 `xplat-core` 接入 `Ensure FFmpeg >= 5.1` 硬门禁并同步校验两份 `venv-lock.json`）。
schema 2 不升；index.sqlite user_version 2 不变；`upgrade_from` 增 2.16.0；本版不投放预览。

## 2.16.0 学员候选 · 兼容全部 2.x 进度（第 1 期）

新增可选进阶能力「Google Flow 按需空镜/B-roll」（`scripts/flow-media.mjs` + `scripts/lib/flow/` 16 个零依赖模块，跨 macOS / Windows / Linux）：提供纯只读零副作用探测 `probe`（未装 `ego-lite` 或未开通账号绝不阻断底座主流程）、只读 `doctor`、机器过滤 30 类代码可做项的 `jobs build`、每日免费额度优先与四级降档阶梯 `plan`、点前 UI 报价核对 `preflight`、绑定 `planDigest`/`snapshotId` 的审批闸门 `approve`、默认 dry-run + 崩溃恢复 + append-only 账本的 `run`、8 帧全分辨率 + 3–4× 局部放大裁剪硬门禁 `qc`、原声强制静音 `render-guard`、运行时护栏（域名白名单/危险词拦截/用户让路）与零硬编码通用脱敏（失败立即删原图抛 `FLOW_REDACT_FAILED`）。
新增面向小白学员的参考分册 `references/39-google-flow-optional-broll.md` 与实战经验库 `references/17-playbook/platforms/google-flow.md`（沉淀 ProseMirror 富文本输入、媒体瓦片就绪判据、冷加载轮询、脱敏失败删原图与 QC 裁剪门禁等踩坑解法）；同步更新 `references/25-director-cut-studio.md`、`SKILL.md` 路由表（51 篇）、`versions.manifest.json`（`opsTooling.flowMedia`）、`scripts/upgrade-audit.mjs` 文件完整性清单、`scripts/hive-check.mjs`（100 能力）、`scripts/incremental-verify.mjs`（`w2160-flow-suite`）与跨平台核心测试 `scripts/test/flow-media.test.mjs`（28 文件基线，含 80 项 Flow 验收单测）。
schema 2 不升；index.sqlite user_version 2 不变；`upgrade_from` 增 2.15.0；本版不投放预览。

## 2.15.0 学员候选 · 兼容全部 2.x 进度（第 1 期）

Windows 私有 ACL 与复制原语加固（A 组）：channel.json / 升级订单 / proofs / kb 状态目录改为受保护 DACL（SE_DACL_PROTECTED + 单条当前用户 ACE，目录 OICI）；`private_dir_ok` / `private_ok_existing` / `harden_dir` / `harden_file` / `write_exclusive` / `--ensure-private-dir [files…] [--strict-files]` / `--harden-private` / `--check-private`；2.14.0 存量无 OICI 目录首次写自动硬修。`hive.py safe()` 的 Windows 口径（短名/盘符/ADS/尾点/设备名），`local-cli-sandbox` 短名与 `~` 平台化。
新增 `scripts/lib/copy-tree.mjs`：复制计划 + 后置校验（`verified:'exact'|'subset'`，`COPY_INCOMPLETE` / `COPY_LINK_REJECTED` / `COPY_LINK_DEREFERENCED`）；`install-skills` / `upgrade-workbench` 备份回滚 / `update.mjs` / `playbook-merge` 全量替换 `fs.cpSync`；备份写 `.hive-backup-tree.json`，`verifyBackup` 复核，回滚显式排除清单。
知识库状态目录 ACL 取证：`kb index` JSON 增 `strict`（第二段在建表与 meta 初始化后、连接仍打开时取证；`index.sqlite` / `index.sqlite-wal` / `index.sqlite-shm` 三全名）；`status` / `private status` / HTTP `/health` 传 `perms:true`，`/search` 与默认 `statusIndex` 不探 ACL（`permsChecked:false`）；`createKbServer({embedder})` 注入缝；`VERSION='2.15.0'`。
测试平台化（B 组）：`render-policy.testEnv` win32 回填 SystemRoot 等；`channel-core` Python 片段 UTF-8 与 PYTHON3 回落；`kb-engine-http` token 断言走 `privateStatus`；`upgrade-workbench` 拆 5a/5b。
2.14.0 遗留 7 条 P2：`assets/kb-embed/venv-lock.json` 五平台钉版本 + 未知平台回落；`ensureVenv` import 自检并重建一次；pip `--timeout 30 --retries 2` + 每源 180s 换源记 `pipSource`；`model install --file` 按 manifest.path 或 basename；HTTP 假 embedder 两例；`xplat-result.json` 含 `headSha`；`ext install --mirror cn` 的 gh-proxy 说明与 JSON `mirror` 字段。
新增 `scripts/test/private-acl.test.mjs`、`scripts/test/copy-tree.test.mjs`、`scripts/test/w2150-d-group.test.mjs`、`scripts/test/xplat/`（26 文件基线 + `upgrade-selftest-win.mjs` + `upgrade-create-win.mjs`）与 `.github/workflows/w2150-xplat.yml`（三系统核心 + win-a15 workflow_call + win-perms + win-upgrade + venv-lock + gate）。
schema 2 不升；index.sqlite user_version 2 不变；`upgrade_from` 增 2.14.0；本版不投放预览。

## 2.14.0 学员候选 · 兼容全部 2.x 进度（第 1 期）

Windows 五缺陷必修（win_native.handle 4 处 flags 错位、hive.ps1 py -0p 正则、hive.py -I 管道中文、lock_home ACL/POSIX 位、_sid_allowed 认 OWNER RIGHTS）+ 静态守卫与 Windows CI。
知识库 Tier 2 扩展：sqlite-vec 0.1.9 精确向量检索（512d，随包平台资产，缺件 fail-open 回 FTS5）+ bge-small-zh-v1.5 ONNX 本地嵌入（model install 按需）+ 编译子进程与 compile.lock 崩溃回收 + 私密库检索（独立 stateDir/token/assertPrivateVault 三层隔离）+ stdio 知识库 MCP（kb_search/kb_get_doc）+ 查询嵌入 worker + RRF hybrid 排序 + 2.13.0 写回自愈（v1→v2 只加表、三重校验、needsRebuild 降级重编）。
schema 2 不升 3；index.sqlite user_version 1→2（只加表加 meta）；缺扩展/缺模型一律 fail-open。

## 2.13.0 学员候选 · 兼容全部 2.x 进度（第 1 期）

知识库引擎 Tier 2 最小闭环：SQLite FTS5 全文索引（node:sqlite）+ kb-engine CLI（status/index/search/digest-candidates/serve/verify）+ 本机回环只读 HTTP（/health /search /docs/:id /inspirations）+ 每日消化卡候选（只写 10_Wiki/_Proposed/）。降级：无 FTS5 → LIKE scan；无模型仍可用。默认只索引主库，private 双向隔离，WAL 伴随文件 0600。

## 2.12.0 学员候选 · 兼容全部 2.x 进度（第 1 期）

正式版 / 预览版双通道：stable.json 增可选 channels.preview 与 previewFrom 白名单；独立 preview/preview.json 与 objects/preview/；本地 ~/.dsbot-hive/channel.json（缺失一律 stable）；新增 hive.py channel status/join/leave（含 --recover）。
版本全序（预览 2.13.0-preview.1 < 2.13.0）；清单路径与 pin 参数化；订单按通道作用域；退出预览按兼容正式版三向落位。
隔离实证前置门禁 channel-isolation.mjs（门 A 前段/后段）、程序化增量验收 incremental-verify.mjs、数据库结构水位门禁 channel-db-check.mjs。

## 2.11.0 学员候选 · 兼容全部 2.x 进度（第 1 期）

技能编排瘦身提速：skill-router 14 条链 144 个 strong 词、长词优先三档改判（strong 唯一最长链 → A 并按现行 switch 取首技能；同长并列 → B 候选 ≤3；无 strong 才 weak 关键词命中 → B 候选；无链命中 → discoverSkills 兜底），候选 5→3，删 DOMAIN_SIGNAL 兜底，B 档 hook 列可选技能链。
编排提示词单一事实源：一条链必调、最多 1 个复核、诊断不代改只写在 templates/skill-orchestrator/SKILL.md（≤2000 字节），根 SKILL.md 与 references/30、32 改链接；小额直做只进 SKILL.md，dispatch 的 O-2 四段式与 needs 未改。
知识库自动恢复重启复位：上一进程 failed 且 attempts≥max 重启后复位（24h 最多 3 次、健康重启不消耗额度、恢复 ok 清空 boot_resets），run_id 落库；缺 serviceName 不再一步到 failed。

## 2.10.1 学员候选 · 兼容原课次

安装确认窗在窗口失焦或应用失活后不再取消：可先处理别的窗口，再回来点「仅确认本次安装」；仍保留取消按钮、300 秒超时、窗口关闭与锁屏/休眠的取消，点击时的 isActive/isKeyWindow 校验保留。

## 2.10.0 学员候选 · 兼容原课次

桌面演示保留作者已授权公开的私有工作台界面、署名和真实运营数据。第三方条目已换成自拟示例，这些条目在画面底边的残字已移除，示例与保留的数据无对应关系。画幅、帧数与课次兼容性不变。

新增随包编排程序及独立完整性体检。保留旧进度与删停选择，不推断外部能力已装齐。kelip-edit 归档待核，禁止安装。

## 兼容矩阵

| Skill 版本 | 对应课次 | 兼容旧进度 | 说明 |
|---|---|---|---|
| 1.0.0 | 第 1 期 | — | 首个可用版本 |
| 1.1.0 | 第 1 期（同课次） | ✅ 兼容 1.0.0 进度 | 对齐 `ds-bot 0.4.10` + 工作台骨架 + 前端铁律 |
| 1.1.1 | 第 1 期（同课次） | ✅ 兼容 1.1.0 进度 | 基线对齐 `ds-bot 0.4.11`；补按角色的权限默认推荐 |
| 1.2.0 | 第 1 期（同课次） | ✅ 兼容 1.1.x 进度 | 补底座自身防灾：团队状态备份 + 每日体检 + 每周上游演进 |
| 1.3.0 | 第 1 期（同课次） | ✅ 兼容 1.2.x 进度 | 新增团队批量搭建执行手册（自动建 / 手工清单 + 验收） |
| 1.3.2 | 第 1 期（同课次） | ✅ 兼容 1.3.x 进度 | 知识库总览 Bases 视图 + 看门狗四坑 + 出片链路口径 |
| 1.3.3 | 第 1 期（同课次） | ✅ 兼容 1.3.x 进度 | 知识库笔记 schema 与四类模板；工作台 GIF 按新 UI 重录 |
| 1.3.4 | 第 1 期（同课次） | ✅ 兼容 1.3.x 进度 | Bot 名单两层化：共享铁律 + 11 角色段 + 个人化占位 |
| 1.3.5 | 第 1 期（同课次） | ✅ 兼容 1.3.x 进度 | 上游演进检查改为作者侧维护；学员靠增量升级继承 |
| 1.3.6 | 第 1 期（同课次） | ✅ 兼容 1.3.x 进度 | koubo-lab 全面停用，出片链路统一 kelip-edit + hyperframes/remotion |
| 1.3.7 | 第 1 期（同课次） | ✅ 兼容 1.3.x 进度 | 工作台演示 GIF 按新 UI 重录；英文版 README 修复整段重复 |
| 1.3.8 | 第 1 期（同课次） | ✅ 兼容 1.3.x 进度 | 新增知乎去 AI 化与防折叠规范分册（`04k`，只加规则不改接口） |
| 2.0.0 | 第 1 期（2.0 大版本） | ✅ 兼容 1.3.x 进度（自动迁移） | 2.0 七阶段引导 / 报错自愈 / 无外置存储单机闭环 / 通用密钥文件 / 灵感池门禁 / 建队与定时任务模板 / 2.0 工作台母版与离线静态演示 |
| 2.1.0 | 第 1 期（2.1 小版本） | ✅ 兼容 2.0.x 进度 | 新增 A 类可选技能 `director-cut-studio`（独立 MIT 公开仓）与分册 25；锁表 A 类 11→12、总 30→31、分册 36→37 |
| 2.2.0 | 第 1 期（2.2 小版本） | ✅ 兼容 2.1.x / 2.0.x 进度 | 新增封面模板引擎 CLI（90/10 分流）、定时任务心跳看门狗、多平台粉丝快照通用 CLI 与分册 26、小红书反「推广其他平台」经验分册及老用户增量升级热修；分册 37→38 |
| 2.2.1 | 第 1 期（2.2 补丁版） | ✅ 兼容 2.2.0 / 2.1.x / 2.0.x 进度 | 新增视频出片硬门禁 SOP 分册 27（`video-render-audio-qa`）、商业合规视频组件库模板（`templates/video-components/`）及 `director-cut-studio` Express 直出授权口径同步；分册 38→39 |
| 2.2.2 | 第 1 期（2.2 补丁版） | ✅ 兼容 2.2.1 / 2.2.0 / 2.1.x / 2.0.x 进度 | 对齐 DS Bot 侧栏分组新顺序与名称（`1️⃣人知识库` → `2️⃣研发小组` → `3️⃣内容小组`，`core5` 仅前两组无空组），同步花名册（`3.0.1`）、新装/升级文档、只读体检与回归测试；分册仍 39 |
| 2.2.3 | 第 1 期（2.2 补丁版） | ✅ 兼容 2.2.2 / 2.2.1 / 2.2.0 / 2.1.x / 2.0.x 进度 | 学员可见文档与 CLI 输出全面清除 `core5` / `full11` 英文代号，统一改用中文术语「5 人核心团队」与「11 人完整团队」并兼容 `--roster-tier 5|11`；分册仍 39 |
| 2.2.4 | 第 1 期（2.2 补丁版） | ✅ 兼容 2.2.3 / 2.2.2 / 2.2.1 / 2.2.0 / 2.1.x / 2.0.x 进度 | 工作台新增台账自动对账机制（`auto_reconcile_works`：无歧义强证据转已发、`[0, +14]` 窗口防连载串台、在产硬保护与正向证据作废、解析坏行失败关闭、`待核缺账` 显式提示不隐藏逾期、合并旧单篇防重复导出）及实战经验分册 `workbench/ledger-reconcile-and-overdue.md`；分册仍 39 |
| 2.2.5 | 第 1 期（2.2 补丁版） | ✅ 兼容 2.2.4 / 2.2.3 / 2.2.2 / 2.2.1 / 2.2.0 / 2.1.x / 2.0.x 进度 | 工作台台账导入新增强证据去重归并（`findCanonicalWorkForLedgerRow` 防排期/台账同题双份、弱证据仅建议不误并、修坏行后自动收敛既有 `ledger:*` 重复行）与一次性审计合并（`mergeDuplicateWorkIntoCanonical` 含全字段 `metric_samples` 与 `qa_questions`/`kb_outbox`/`leads` 外键迁移），同步清除公开仓 7 份旧文件中的 8 处真实业务标题残留（52 标题扫描 0 命中）；分册仍 39 |
| 2.3.0 | 第 1 期（2.3 小版本） | ✅ 兼容 2.2.x / 2.1.x / 2.0.x 进度 | Phase 1 视频组件只读推荐与参考片深看飞轮：`templates/video-components/catalog.json` 升 `0.5.0`（42 条补齐 10 键 `recommendProfile`）、新增 `scripts/build-shot-index.mjs` 与 157 张镜头卡索引 `shot-cards-index.json` / `shot-cards-overrides.json` / `sequence-recipes.json`（公开组件库 301→304 文件，保留 `_inventory/summary.json`）、新增分册 28 与双端哈希只读体检（`upgrade-audit.mjs`）；分册 39→40 |
| 2.4.0 | 第 1 期（2.4 小版本） | ✅ 兼容 2.3.x / 2.2.x / 2.1.x / 2.0.x 进度 | 官方视频组件库新增 4 个自编 MIT 通用 Remotion 动效组件（`original/neo-editorial-flow/`：`CardWallBackdrop` / `NodeConvergeFlow` / `BigNumberHighlight` / `StepPillProgress`，配 9:16 & 16:9 纯中性示例与单测）：`catalog.json` 升 `0.6.0`（42→46 条：33 MIT + 13 Apache-2.0，全量 10 键 `recommendProfile` 与 34 项文件 SHA-256 校验）、公开组件库 304→316 文件、157 张镜头卡不变，同步双端哈希白名单（配 `director-cut-studio v0.3.0`）；分册仍 40 |
| 2.5.0 | 第 1 期（2.5 小版本） | ✅ 兼容 2.0.x 至 2.4.x 进度 | 新增通用生图路由与代码配图兜底 |
| 2.6.0 | 第 1 期（2.6 小版本） | ✅ 兼容 2.0.x 至 2.5.x 进度 | 新增多平台授权素材获取与本地视频转写，分册增至 41 |
| 2.6.1 | 第 1 期（2.6 补丁版） | 兼容全部 2.x 进度 | 16 张静音机制卡与四个新增原语随包校验 |
| 2.7.0 | 第 1 期（2.7 小版本） | ✅ 基于 2.6.1，兼容 2.0.x 至 2.6.x 进度 | 新增内容与配图技能包、六平台草稿验真流程及同类技能协作规范，分册增至 44 |
| 2.7.1 | 第 1 期（2.7 补丁版） | 兼容全部 2.x 进度 | 三维桌面卡片平滑运镜与依赖校验 |
| 2.8.0 | 第 1 期（同课次） | 兼容全部 2.x 进度 | 参考片拆解后可选豆包 CLI 第二意见 |
| 2.9.0 | 第 1 期（同课次） | 兼容全部 2.x 进度 | 写作积木、抖音原文还原、离线展厅、本地只读设置与三级审计 |
| 2.9.1 | 第 1 期（同课次） | 兼容全部 2.x 进度 | 视频提取依赖离线复检与可选 OCR |
| 2.10.0 | 第 1 期（同课次） | 兼容全部 2.x 进度 | 统一升级、随包中文审校、排版核对与后台渲染隔离 |
| 2.10.1 | 第 1 期（同课次） | 兼容全部 2.x 进度 | 安装确认窗失焦/应用失活不再取消，仍保留取消、300 秒超时、关窗与锁屏/休眠取消 |

## [2.10.1] - 2026-12-22

- 安装确认窗：窗口失焦或应用失活不再取消（用户可能先点别的窗口再回来）；保留「取消」按钮、300 秒超时、窗口关闭、锁屏/休眠的取消，点击时的 isActive/isKeyWindow 校验保留。

## [2.10.0] - 2026-12-19

安装与接续只按[官方版本清单执行卡](references/20-update-prompt.md)办理。下列历史条目仅记录当时的行为，旧路径在此包停用。


- 本地笔记按投递键防覆盖，按完整列表分页，长文末尾变化参与检索与刷新。系统模板不进灵感池，跳过重试不报成功。
- 分开核对知识库骨架、工作台绑定和经验镜像。新增按指定来源备份与还原核验，宿主备份仅覆盖宿主目录。

- 统一入口处理新装、续装、跨版升级和同版本补漏。出现多个生效来源时停止写入并提示核对。
- 后台渲染禁用桌面浏览器回退。工作台普通测试使用模拟，发行验包和生成插件索引须单独通过隔离真渲染。生成索引前逐文件核对目标提交，在该提交的隔离副本完成 12 张实图验收。
- 自研 `zh-draft-polish` 随包离线校验。插件直接发现，文件安装与升级只补缺失的实体和链接，同名冲突保留原件。
- 个人和商用稿执行同一套保真复测。每篇只设一个主改，按拟改项修订并复测，未通过或证据不足时不报通过。
- 完整句按语气保留段末标点，列表与引用也要核对。排版后和保存草稿刷新后各对照一次定稿。
- 精简受限授权清单，保留用户自行安装的技能和个性化内容。角色模板更新至 3.6.0。

## [2.9.1] - 2026-12-18

- 新增分册 38，全套共 50 篇。按需运行 `node scripts/video-deps.mjs recheck --json`，重新探测 FFmpeg、ffprobe、本地转写及可选 OCR。
- 画面文字识别使用独立环境，下载前须授权。支持本地图片、样本预热和冷启动等待，无需修改原视频流程或定时任务。

## [2.9.0] - 2026-12-18

- 分册 36 增加本地助手只读权限探测、预演与备份。仅经明确授权追加目录读取，不扩大网络或写入权限。
- 角色模板 3.5.0 要求 P0/P1/P2 全部为零才通过，任何问题均退回原作者修改并复审。
- 展厅拒绝异常主机和跨源请求，示例编号独立。补齐展厅与豆包偏好工具登记、体检和常见安装目录探测。
- 新增分册 34、35、37，全套共 49 篇。写前按需读取四份知识库笔记，母稿自动修订、复测后再适配六平台。只补缺失模板，保留个人笔记。
- 分册 37 提供需求加权归因、对标账号准入和增长漏斗复盘三份模板。按需读取工作台或自有台账，不改变日更流程。
- 抖音拆解先还原口播和画面文字，分开记录证据与推演。豆包 CLI 第二意见保持默认关闭。升级体检提示安装状态，首次拆解可选择单次、持续启用或不再询问。
- 展厅提供手选和自由创作两种选择单。原目录仍为 46 个组件和 157 张镜头卡，新增 76 份经摘要核对的预览，不改变导演门禁。

## [2.8.0] - 2026-12-18

- 新增分册 33，共 45 篇。按同一份逐字稿和关键帧接触表复核参考片，附六节提示词与回看原片的方法。豆包 CLI 默认关闭，不自动安装，不进入质量门禁。
- 增加可选的本机扫码换码页，保留手工登录。只有确认材料可外发后才执行分析。
- 兼容第 1 期全部 2.x 进度，保留 2.7.1 视频组件和 3.4.0 角色模板。

## [2.7.1] - 2026-12-18

- 修复 `DeskCardStage3D` 的高频抖动。按合成帧率计算低频漂移，保留分数帧转折点，拒绝无效帧号。每秒 24、30、60 帧同一时刻的相机姿态一致。
- 视频模板升至 2.7.1。锁定相机入口和六份依赖，发布前逐项校验。保留 46 项推荐目录、157 张镜头卡、16 张机制镜像及原许可。
- 导演技能远端锁维持原值。旧版导演技能可能拒绝新目录，需配合已登记新指纹的导演技能使用。本次不包含实拍画面、审计材料或渲染日志。

## [2.7.0] - 2026-12-18

- 基于 2.6.1，保留 16 张静音机制卡、四个新增原语和随包文件校验。视频组件版本维持 2.6.1。
- 分册 30 介绍文案、封面与口播三条用法。四个宝玉配图技能和原版 `copy-editing` 可自动安装，A 类共 17 项。审校 2.2.5 要求核实具体数字，缺依据时先留待核实标记。
- 分册 04j 区分六平台发布封面、正文配图和工作台预设，补充抖音双槽与安全区。工作台代码和预设不变。
- 新增分册 31。只保存草稿，刷新后逐张验图并核对全文。本人发布后再回填正式链接。
- 新增分册 32，将同类技能的分工与取舍写入角色共用指令。每条链必调 1–4 个技能，最多 1 个复核。分册 30 同步改为只选一个主改。
- `dbskill` 锁定 4.5.0，含总控共 40 个目录。锁表增列 `dbs-resonate` 和 `dbs-script-flow`，共 18 项，仍须明确授权且不得打包。
- 角色模板 3.4.0 为增长、文案、视觉、视频角色补充主用技能。原有营销改编条目、安装白名单与授权流程保持不变。

## [2.6.1] - 2026-12-18

- 新增回航地图、工序证物台、证物墙翻牌和人机耗时账本。随包下发编译模块、共用布局与 MIT 许可，镜像扩大至 16 张。
- 锁表新增本地文件指纹，构建和打包校验镜像与编译文件。导演技能远端锁不变，产品目录 46 项及镜头索引 157 张不变。

## [2.6.0] - 2026-12-18

- 体检、升级检查和升级复核增加只读本地转写报告。优先复用已有环境与缓存，配置不足可继续使用字幕和抽帧。
- 新增 `scripts/local-transcribe.mjs` 和分册 29。经同意可安装独立的 WhisperX 环境并预热 large-v3，生成分段时间戳和逐字稿。默认模型约 2.9 GB，至少需要 16 GiB 内存和 8 GiB 可用磁盘，small 仅供显式选择。
- 分册 28 新增 `scripts/fetch-ego-media.mjs`。根据平台优先获取字幕或音频，支持本地导入。仅处理获准作品，不读取或导出登录信息。有效的 `audioPath` 可直接交给分册 29 转写，字幕和转写不能代替画面审查。
- 角色模板 3.3.0 为知识库策展、文案和视频制作角色合并素材与转写指令，视觉角色增加授权视频入口。不改变既有工作台和第三方技能锁表，无需安装 watch。

## [2.5.0] - 2026-12-18

- 生图前可先检查 Codex 图像特性与登录状态。保留原有探测字段，密钥只检查是否配置。
- 新增 `scripts/imagegen-route.mjs`，结合当前模型、助手自检、订阅、接口与本地工具推荐通道。未找到可用来源时引导制作代码配图。
- 分册 13 和视觉设计角色模板同步更新。沿用原有进度，无需重装，不自动切换模型或试生成图片。

## [2.4.0] - 2026-12-17

### 新增与增强（官方视频组件库入库 4 个自编 MIT 通用动效组件）

- **官方合规视频组件库升级（`templates/video-components/`，模板版本 `2.3.0 → 2.4.0`，公开文件 `304 → 316`）**：
  - 新增 `original/neo-editorial-flow/`（12 个纯文本文件，零二进制媒体，MIT `Copyright (c) 2026 OldBulls`）：收录 `CardWallBackdrop`（透视慢滚多卡背景墙，CSS 3D 透视锁 `requires3dPerspective: true` / `force_hidden_dense`）、`NodeConvergeFlow`（2–8 源节点三次贝塞尔汇流拓扑图）、`BigNumberHighlight`（色块大数字高亮卡，含 `hero` / `compact` 与口径小字栏）、`StepPillProgress`（安全区 2–6 步离散流程胶囊条，严禁贴顶黑框章节条），并随附 4 套去品牌皮肤、纯数学布局模块、`9:16` 与 `16:9`「多源日志观测网关」纯中性示例及 `node --test` 单测；
  - `catalog.json` 升至 `v0.6.0`（42 → **46** 条：33 MIT + 13 Apache-2.0），4 条新组件均按官方 10 键 `recommendProfile` 契约、磁盘 SHA-256 及 `9:16` + `16:9` 真实渲染验真口径登记（`157` 张 Apache-2.0 镜头卡索引与 `sequence-recipes.json` 保持不变）；
  - `scripts/build-shot-index.mjs`（`verifyCatalog` / `--verify-catalog`）、`scripts/build-public.mjs`（断言 `6g` 验 316 文件与 46×10 键 + 34 项组件文件与 2 项共享 helper SHA-256）、`scripts/release-bundle.mjs`（门禁 4）、`scripts/upgrade-audit.mjs`（`checkVideoFlywheelAssetSync`）及 `scripts/test/video-flywheel-sync.test.mjs` 全面升级至 `v0.6.0` / 46 组件并接入 `original/neo-editorial-flow/tests/components.test.mjs` 与 `adapted/tests/adapted.test.mjs` 自动回归；
  - 配套 `director-cut-studio v0.3.0` 官方白名单新增 `dsbot-hive-video-components-46`（同时保留 `v0.5.0` 42 目录兼容项），Phase 1 静态资产与手动审片边界保持不变。

### 兼容

- 不新增破坏性数据库迁移；`workbenchShell` / `workbenchDemo` 模板版本保持 `2.0.0`，`templateVersions.videoComponents` 升至 `2.4.0`，顶层 `references/*.md` 分册数保持 `40`，完全兼容 `2.3.0` 及所有 2.x 旧进度。

## [2.3.0] - 2026-12-16

### 新增与增强（Phase 1 视频组件只读推荐、产品七拍 A/B-Roll 与参考片深看飞轮同步）

- **官方合规视频组件库升级（`templates/video-components/`，模板版本 `2.2.1 → 2.3.0`，公开文件 `301 → 304`）**：
  - `catalog.json` 升至 `v0.5.0`：42 条组件（29 MIT + 13 Apache-2.0）全部补齐统一 10 键 `recommendProfile`（仅 `clean-chapter-divider` 为 `transition`，其余 41 条为 `segment-scene`；3D 透视组件锁定 `engines: ["remotion"]` 与 `hostPipPolicy: "force_hidden_dense"`）；
  - 新增 `scripts/build-shot-index.mjs`、`templates/video-components/shot-cards-overrides.json`（14 条受控覆写）、`templates/video-components/shot-cards-index.json`（157 张 Apache-2.0 镜头卡确定性索引：本卡配方章节 `extractOwnRecipeBody` 3D 判定精确 `35` 真 3D / `122` 平面 + 18 张 3D slug 保底 + `148/4/5` 三分支时长解析 + 常量署名 `Copyright 2026 Wei Yihao` + 4 张 `sequence-grammar`）与 `templates/video-components/sequence-recipes.json`；
  - 保留公开 `_inventory/summary.json`，私有 `sync.manifest.json` 增补 7 条私有盘点文件与 22 条二进制/候选过滤规则，`scripts/build-public.mjs` 新增断言 `6g` 验证 304 文件与 42+157 资产完整性。
- **学员指引、双端哈希体检与回归测试**：
  - 新增分册 `references/28-video-flywheel-and-ab-roll-guide.md`（≤150 行），同步更新 `references/25-director-cut-studio.md`、`SKILL.md` 与四语 `README*.md`（分册计数 `39 → 40`）；
  - `scripts/upgrade-audit.mjs` 新增只读 `checkVideoFlywheelAssetSync()` 检查项，核对 42 目录 / 157 索引 Canonical JSON SHA-256 与本机已装 `director-cut-studio` 白名单一致性；
  - 新增 `scripts/test/video-flywheel-sync.test.mjs` 验证隔离真实投影、304 文件脱敏扫描与双端哈希同步检测；新增 `.gitattributes` 锁定 JSON/MJS/MD 为 LF 换行。
- **明确边界**：本版严格限定为 Phase 1 纯只读检索、离线深看拆解与静态分镜门禁，不含候选代码生成、扩展外部目录或自动公开发布。

### 兼容

- 不新增破坏性数据库迁移；`workbenchShell` / `workbenchDemo` 模板版本保持 `2.0.0`，`templateVersions.videoComponents` 升至 `2.3.0`，顶层 `references/*.md` 分册数 `39 → 40`，完全兼容 `2.2.5` 及所有 2.x 旧进度。

## [2.2.5] - 2026-12-16

### 修复与增强（台账导入去重归并、完整外键/指标迁移与学员包全仓零业务标题清零）

- **导入层强证据去重归并（`src/importers/ledger.mjs`：`findCanonicalWorkForLedgerRow`）**：
  - 台账导入遇到**未发布**行且无解析失败时，先在同平台 + 同 `plan_date` 的未归档未发布非台账主作品（周排期 `w3-*` / 手工稿）中仅按两类强证据查找唯一主作品：① 规范化精确标题相等（长度 `≥ 4`、无连载/日期冲突；2–3 字短标题需叠加成片路径）；② 共享成片/章节强素材（`video_path` 或 `native_chapters_path`）且叠加「最低标题相关性（Dice ≥ 0.45 或最长公共子串 ≥ 6 且占比 ≥ 40%）」或「已派单同业务线槽位」；
  - **弱证据绝不自动误并**：仅共享 `cover_path`/`copy_path` 且不同题、纯标题高相似/包含（如「实测」vs「实战」「加长版」）、未派单无关标题的共享视频，一律不自动合并（仅记入 `report.merge_suggestions` 待人工确认或返回 `none`）；多候选强命中记 `merge_ambiguous` 并告警；已上线历史（`published`/`restricted`）绝不参与归并；
  - **原地合并保主稿 + 既有 `ledger:*` 重复行自动收敛**：唯一命中时保留主作品 `id`、`ext_key`、`desc_text`、`version`、派单、`native_chapters_path`、既有素材与重复侧真实未解析素材（`assets_unresolved_json`），仅正向推进状态、幂等合并 `notes_raw` 与 `status_raw`/`raw_cells`，记录 `linked_ledger_ext_key` 与 `ledger_merge_canonical_work` 审计；此前因坏行等原因已落库的未归档未发布 `ledger:*` 行，在坏行修复后的正常导入时自动反查并归并入唯一主作品。
- **一次性审计合并与完整外键/指标迁移（`mergeDuplicateWorkIntoCanonical`）**：
  - 默认强护栏：要求重复侧为 `ledger:*` 且同题/强成片一致（否则拒绝 `409`，确需人工强制合并须显式 `force: true` 并提供 ≥ 4 字 `reason`）；严禁合并已上线重复项；严禁把已合并归档记录改指到另一主作品（`409`）；
  - 全字段/全外键原子迁移（零空 `catch` 吞错，异常整笔回滚）：按 `PRAGMA table_info(metric_samples)` 动态迁移全部指标列（完整保留 `favorites`、`shares`、`completion_rate`、`bounce_2s_rate`、`extra_json`），同 `sampled_at` 冲突按「空值补齐 + `created_at` 较新优先（相等保主稿）」确定性合并并清理重复侧旧样本；同步迁移 `qa_questions.answer_work_id`、`kb_outbox.work_id`、`leads.work_id` 外键，双侧写 `merge_duplicate_work` 审计并写入 `merged_into_work_id` 跳转指针确保后续导入严格幂等、导出仅出现 1 次。
- **中文字典、离线演示包与经验库同步**：
  - `src/lib/zh-codes.mjs`、`public/components/i18n.js` 与 `templates/workbench-demo/app.js` 同步新增 `ledger_merge_canonical_work`（`台账合并关联已有作品`）与 `merge_duplicate_work`（`合并重复待发作品`）；
  - 更新 `references/17-playbook/workbench/ledger-reconcile-and-overdue.md` 并对齐私有/公开 `references/17-playbook/README.md` 索引。
- **学员包全仓零业务标题清零与防回归门禁**：
  - 将公开仓 7 份既有旧文件（`references/17-playbook/platforms/xiaohongshu.md` 与 `test/m36`、`m87`、`m114`、`m116`、`m117`、`publish-detect-and-window`）中残留的 8 处生产业务标题全部替换为中性合成标题（对全量生产标题精确扫描达 **0 命中**），新增 `W422-14`、`W422-15` 与 `W422-G4` 发布门禁防止回流。

### 兼容

- 不新增破坏性数据库迁移，沿用既有表结构与 `ledger_cells_json`；`workbenchShell` / `workbenchDemo` 模板版本保持 `2.0.0`（核心清单哈希变化由 `scripts/update.mjs` 自动识别增量升级）；顶层 `references/*.md` 分册数仍为 39 篇，完全兼容 `2.2.4` 及所有 2.x 旧进度。

## [2.2.4] - 2026-12-16

### 修复与增强（工作台台账自动对账与防孤儿逾期）

- **台账导入自动对账（`src/importers/ledger-reconcile.mjs`、`src/importers/ledger.mjs`、`src/importers/run-import.mjs`、`src/lib/auto-sync.mjs`）**：
  - 每次台账导入与跨零点自动巡检后，在 SQLite `BEGIN IMMEDIATE` 写事务（嵌套自动 `SAVEPOINT` + `SQLITE_BUSY` 重试）内对 `status IN ('drafting','ready','awaiting_publish','scheduled')` 且 `review_archived = 0` 的待发作品执行幂等、失败关闭对账，写入 `audit_logs`（`action = 'auto_reconcile_works'`）并持久化状态至 `workbench_kv`（`ledger_reconcile_last`，空/纯说明行台账亦落账防止空转）；
  - **无歧义强证据转已发布**：已发布匹配严格限定 `dayDiff ∈ [0, +14]`（台账发布日不早于计划日，杜绝未来稿被历史行预支），排除日期/序号/连载词冲突，仅接受 `platform_ref`、无连载冲突精确标题/次条精确标题、单条素材指纹、或能唯一归属单个子条的多图文素材指纹，并强制一对一认领与多候选歧义拒绝；多图文子条缺独立链接或分标签时间时一律留空/按当日 `00:00` 占位并清空历史误填旧跨条目 URL/时间，绝不回退头条链接；纯模糊、多候选与改期建议仅写入 `reconcile_suggestion`，界面与详情抽屉按类型展示「疑似已发 / 疑似改期 / 多候选歧义」及候选与原因待人工确认；
  - **在产硬保护与正向证据作废**：`ready`、`awaiting_publish`、`scheduled`、带任一成稿/封面/章节/附件素材（`video_path`/`copy_path`/`wechat_html_path`/`cover_path`/`cover_portrait_path`/`native_chapters_path`/非空 `assets_json`）、已派单（`dispatched_at`/`dispatched_to`）、`version > 1`、`overridden` 及 `manual:`/`admin` 作品一律禁止自动作废；仅当 `plan_date < today`、无在产保护且具备正向证据（同槽位已发布替代或结构化取消标记，不对自由备注做「已替换」子串匹配）时才软归档留痕，缺行本身绝不作废；支持配置 `"reconcile": { "autoVoid": false }` 仅报告不作废；历史无保护台账占位若同题顺延至更晚日期则自动归档旧日重复项；
  - **解析坏行与编码异常失败关闭**：`mapPlatform` 完整接纳经 NFKC/去空白/大小写归一化后的 `ledgerAliases`（如「知乎专栏」「小红书图文」「公众号」等），并对 `ledgerPrefixAliases` 强制校验受控问答/序号后缀（如 `（D12）`/`（第N题）`/`question/…`，拒绝「知乎回答（错平台名）」「知乎回答合集」等非法后缀）；区分信息性说明行与真实解析失败行（未知平台名、非法日历日期如 `2026-02-30`、有日期/平台却空标题、或非法 UTF-8 字节），任一解析失败立即阻断自动作废与旧占位归档并明确告警；
  - **合并导出防重**：`renderLedgerMarkdown` 跳过所有 `reconciled_merged === true` 的旧单篇（无论原行是否带 `raw_cells`）并按行去重，防止旧单篇在导出与再导入时重复复活。
- **统一透明逾期口径与界面展示**：
  - `serializeWork` 暴露 `ledger_missing`、`reconcile_voided`、`reconcile_suggestion` 与 `in_ledger`；过往受保护/无正向证据缺账稿不再隐藏逾期，前后端（`isOverdueWork` / `overdueDaysOfWork`）与午夜结算（`runDailySettlement`）保持一致口径并新增 `ledger_missing_count` 披露；
  - 「内容与把关」海报墙与台账表为缺账/模糊候选展示「待核缺账」「疑似已发」胶囊、留档页区分「对账作废」；`GET /api/ops/automation` 与「自动化调度」面板展示 `检查 / 转已发 / 作废 / 待核缺账`（含 `疑似已发` / `作废暂停`）；
  - 同步更新 `zh-codes.mjs`、`i18n.js`、`help.js` 及离线静态演示 `templates/workbench-demo/app.js`（本次重建 `workbench-demo/app.js` 同步补齐了 2.2.0 心跳看门狗的 `HEARTBEAT_STALE`/`HEARTBEAT_NEVER_REPORTED`/`HEARTBEAT_ERROR` 与 `heartbeat_mark`/`heartbeat_remove` 中文文案及 2.2.4 `auto_reconcile_works` 与对账说明）；
  - 新增 `test/m122-ledger-reconcile-and-overdue.test.mjs`（全部采用纯虚构通用示例标题，零生产业务数据），完整覆盖 P0/P1/P2 正反例。
- **实战经验库沉淀**：新增 `references/17-playbook/workbench/ledger-reconcile-and-overdue.md` 并同步 `references/17-playbook/README.md` 索引，老用户增量升级后可通过 `scripts/playbook-merge.mjs` 无覆盖整合。

### 兼容

- 不新增破坏性数据库迁移，沿用既有 `review_archived` / `review_note` / `ledger_cells_json` / `workbench_kv` 字段；`workbenchShell` / `workbenchDemo` 模板版本号保持 `2.0.0`（核心清单哈希变化由 `scripts/update.mjs` 自动识别增量升级）；顶层 `references/*.md` 分册数仍为 39 篇，完全兼容 `2.2.3` 及所有 2.x 旧进度。

## [2.2.3] - 2026-12-16

### 变更（建队规模术语全面中文化）

- **学员可见文档零英文内部代号**：将 `SKILL.md`、四语 `README*.md`、`references/00-deployment-fork.md`、`08-incremental-upgrade.md`、`14-team-bootstrap-execution.md`、`16-skill-attachment-matrix.md`、`18-install-v2-stages.md`、`18b-prompt-stage2.md`、`20-update-prompt.md` 与 `templates/bot-roster.json` 面向人类的说明中全部 `core5` / `full11` 替换为统一中文术语——**「5 人核心团队」**（主助理 + 知识库 1 人 + 研发 3 人，只建第 1、2 组，严禁建空的第 3 组 `3️⃣内容小组`）与**「11 人完整团队」**（核心 5 人 + 内容 6 人，全建三组）；英文版 `README.en.md` 同步改为自然英文 `5-member core team / 11-member full team`。
- **脚本输出与参数兼容**：`scripts/state-ctl.mjs`、`scripts/lib/heal.mjs` 与 `scripts/upgrade-audit.mjs` 的 CLI 输出与修复建议全面改为「5 人核心团队 / 11 人完整团队」及 `--roster-tier 5|11`，同时内部 JSON 字段（`state.json.teamMode`、`bot-roster.json.sections[].tiers`）与旧参数值继续向下兼容，不破坏既有进度。
- **回归测试加固**：更新 `w316`、`w322`、`w323` 与版本门禁测试，新增全量学员可见文档与 `upgrade-audit.mjs` / `state-ctl.mjs` 输出文案严禁露出 `core5` / `full11` 的防回归断言。

### 兼容

- 纯文档、CLI 输出文案与参数别名优化，不改 `SKILL.lock`、工作台模板（`2.0.0`）、视频组件库模板（`2.2.1`）、花名册结构（`3.0.1`）与分册数（仍 39 篇）；完全兼容 `2.2.2` 及所有 2.x 旧进度。

## [2.2.2] - 2026-12-16

### 变更（DS Bot 侧栏分组顺序与名称对齐）

- **花名册 `templates/bot-roster.json`（`rosterVersion` `3.0.0` → `3.0.1`，同步 `versions.manifest.json` `botRosterVersion: 3.0.1`）**：将 `sections` 顺序与名称统一对齐为 **`1️⃣人知识库`**（1 位：`📚知识管家`）→ **`2️⃣研发小组`**（3 位：`📐系统架构`、`💻全栈研发`、`🚨对抗审计`）→ **`3️⃣内容小组`**（6 位：`💡增长策划`、`📝爆款文案`、`🎨视觉设计`、`🎬视频剪辑`、`📡社媒运营`、`🎯知乎增长`），主助理不分组；`core5` 档位仅建第 1、2 组（`1️⃣人知识库` 与 `2️⃣研发小组`），严禁建空的 `3️⃣内容小组`，`full11` 再追加第 3 组。
- **新装与升级文档同步**：同步更新 `references/14-team-bootstrap-execution.md`、`references/18-install-v2-stages.md`、`references/18b-prompt-stage2.md`、`references/20-update-prompt.md` 与 `references/08-incremental-upgrade.md`，清零旧分组名 `2️⃣内容小组` / `3️⃣研发小组`。
- **只读体检与回归测试**：更新 `scripts/upgrade-audit.mjs` 的分组兜底顺序与 `core5` 文案，增强 `scripts/test/w316-install-rectification.test.mjs` 与 `scripts/test/w322-playbook-and-audit.test.mjs` 对新顺序、`core5` 无空组及旧串清零的回归断言。

### 兼容

- 纯花名册分组布局、文档与测试对齐更新，不改 `SKILL.lock`、工作台模板（`workbenchShell` / `workbenchDemo` 保持 `2.0.0`）、视频组件库模板（`videoComponents` 保持 `2.2.1`）与分册数量（仍 39 篇）；完全兼容 `2.2.1` / `2.2.0` / `2.1.x` / `2.0.x` 旧进度，老用户升级后按 `references/20-update-prompt.md` 第 4 步同步分组即可。

## [2.2.1] - 2026-12-16

### 新增（视频出片硬门禁 SOP 分册 27 + 合规视频组件库模板）

- **新增内置出片硬门禁分册 `references/27-video-render-audio-qa.md`（分册 38 → 39）**：将本项目自研 `video-render-audio-qa` 可选 SOP（不采纳不受约束，采纳后全量执行）通用化并去私有化后随 `dsbot-hive` 同步下发（本版不随包分发校验脚本，由 Bot 按契约在项目临时目录现写并实跑脚本、随交付物留档命令与原始输出，并补齐前置环境与缺失降级及诚实标注底线），完整覆盖：① 声线生产基线不改参（明确 `A0` 采样参数仅限本地克隆音色，真人实录/其他 TTS 锁各自基线）与 `display_text`/`tts_text` 严格双轨隔离；② 时间戳对齐与 `initial_prompt=None` 无偏发音盲转强制分离（含拉丁词独立英文切片校验与拦截后三选一闭环）；③ 100% 逐句四项监听与响度/真峰值实测双路径等价交付（默认走 `ffmpeg ebur128` 实测 `-14.6 LUFS / ≤ -4.0 dBTP` + 创作者本人耳机逐句听审，不产生/不伪造 `p_real` 且不阻塞交付；已装可选外部工具 `earshot` 时可用其测 `measure/realness`），全环境强制附《逐句监听结果表》（缺表严禁上传草稿箱）；④ 20:9 全面屏安全区 DOM 校验、100% 单行零孤字字幕与纯净原生章节规范；同步挂入 `SKILL.md`、`references/25-director-cut-studio.md`、`references/16-skill-attachment-matrix.md`、`references/05-skills-and-plugins-catalog.md` 与四语 `README*.md`。
- **新增商业合规视频组件库模板 `templates/video-components/`（约 2.3 MB 纯文本，零二进制媒体，经 `sync.manifest.json` `hive:templates/**` 白名单投影）**：
  - **已打包内容（100% `MIT` / `Apache-2.0`，完整保留原 `LICENSE` / `NOTICE` / `ATTRIBUTION.md` / `SOURCE.md`）**：`catalog.json`（42 条兼容 `director-cut-studio` `component-gate.mjs --catalog` 的组件索引）、`original/`（12 张自研 MIT 静音机制卡镜像）、`adapted/`（6 大件族 12 个已完成单测与库外真实渲染验真的成品组件 + 4 皮肤与 20:9 安全区底座 + `tests/adapted.test.mjs` 10/10 通过）、`vendor/muzhi-semantic-actions/`（MIT，7 语义原语）、`vendor/muzhi-knowledge-pilot/`（MIT + ShotCraft Apache-2.0 署名，8 份竖屏科普源码）、`vendor/muzhi-shotcraft/`（Apache-2.0，33 张唯一增量镜头配方卡）、`vendor/video-shotcraft/{LICENSE,README-LICENSE-NOTES.md,SOURCE.md,assets/,references/,template/}`（Apache-2.0，124 张镜头配方卡 + 11 篇规范 + 7 组件 5 helpers + 31 份 Ink Press 纯文本源码），以及 `README.md`、`INVENTORY.md`、`ADAPTATION-QUEUE.md`、`_inventory/summary.json`。
  - **跳过不打包内容与原因**：① `vendor/video-shotcraft/demos/`（231 份参考源码，约 3.0 MB，占原库体积 52%）：原库已定性为 `reference-only-non-library` 且含示例品牌，学员按需通过已入锁表的 A 类技能 `node <技能目录>/scripts/install-skills.mjs --only video-shotcraft` 从上游仓库自行获取；② `_inventory/` 其余 7 份逐仓库原始调研 JSON（约 612 KB）：仅保留 8 KB `summary.json` 与中文总览 `INVENTORY.md` 控体积；③ `OrenCut`（51 项）、`FredTalk`（432 项）、`Hypit`（90 包）、`Ultimate Vocal Remover 6`（14 工具 / 158 模型）：因 `Modified Apache-2.0` / `PolyForm-NC` / `GPL-3.0` / `MPL-2.0` / 未清权商业字体或预烘焙死视频限制，**严禁打包，零文件入库**（仅留合规说明与洁净替代指引）。
- **同步 `director-cut-studio` Express 直出显式授权与诚实交付边界（W374）**：同步更新 `references/25-director-cut-studio.md`，明确 `project-ctl.mjs` 的 `technical_passed` / `human_approved` / `delivery_ready` 三态分离、`authorize-direct --script-locked --direct-note`（或 `advance --express-direct`）可审计直出授权规则、Flagship 档一律拒绝直出（含防 JSON 篡改校验），以及直出抵达 `draft_ready` 后 `delivery_ready` 仍保持 `false`、必须经本人完整审看后显式执行 `--human-approved` 方可交付手动发布的铁律；独立公开仓 `OldBulls/director-cut-studio` 已同步推送 commit `ba410831698411a6ca09a6bbf015c4d4c0184ac5` 并按实测 GitHub codeload tarball 刷新 `SKILL.lock` 校验和（`44c04183debb17b4e17e7056a9012d3643c8af3d9999f8ba9efe06087ac19e69`）。

### 兼容

- 纯文档与新增独立模板目录（`templateVersions.videoComponents = 2.2.1`），不改任何既有脚本接口、状态字段与工作台模板（`workbenchShell` / `workbenchDemo` 保持 `2.0.0`），已同步更新 `SKILL.lock` 中 `director-cut-studio` 锁定提交（`ba41083`）与实测 codeload SHA-256；完全兼容 `2.2.0` / `2.1.x` / `2.0.x` 旧进度，增量升级后即获分册 27、`templates/video-components/` 与最新 `director-cut-studio` 口径。

## [2.2.0] - 2026-12-16

### 新增与修复（封面 CLI、心跳看门狗、粉丝快照通用化与增量升级热修）

- **统一封面模板引擎 CLI（`wb.mjs cover`）与 90/10 分流**：工作台 `bin/wb.mjs` 新增跨平台命令行入口 `cover <specs|list|select|render|record|stats|doctor>`，覆盖六平台 12 项封面规格、90/10 默认分流（常规走模板轮换，旗舰 `--tier flagship` / `--key` 仅返回定制指引且绝不自动触发付费生图，`--key` 与 `--tier routine` 冲突显式报错，90/10 仅建议不设硬配额）、SQLite 事务与 JSON 独占锁并发安全记录、严格公历校验与东八区默认日期、无头 Chrome 隔离临时 profile 与超时控制、跨平台安装指引及输出路径越界防护；同步更新 `references/24-cover-template-library-guide.md` 至真实 `styles` / `records` / `cover-usage.sqlite` 契约并向后兼容旧版 `templates` 与 `usage-log.json`。
- **通用定时任务心跳看门狗（`wb.mjs heartbeat`）**：工作台 `bin/wb.mjs` 新增 `heartbeat <mark|check|list|remove>`（`check` / `list` 默认输出人类可读中文摘要，`--json` 输出机器可读 JSON），配套 `/api/bot/heartbeats`、`/api/ops/heartbeats` 与运维页 `#card-heartbeats` 卡片，支持外置配置 `heartbeats.tasks`（含 `enabled: false` 停用过滤抑制历史超期告警）、26 小时超期告警、失败保留 `last_ok_at`、恢复自动解除告警、`BEGIN IMMEDIATE` 忙锁重试与凭据脱敏。
- **新增通用多平台粉丝快照采集能力与分册 `references/26-follower-snapshot-guide.md`（分册 37 → 38）**：工作台 `bin/wb.mjs` 新增跨平台零 Token 命令行入口 `followers <import|record|overview|platforms>`（与 `POST /api/metrics/followers` 共用 `src/api/followers.mjs` 唯一校验真源：严格按 `followerFamilies` 规则校验平台、总粉丝必填非负整数、新增/取关/净增缺省留空不伪造 0、默认东八区日期、幂等 upsert 并拒绝同批重复冲突）；新增 `references/26-follower-snapshot-guide.md` 说明 ego-lite 登录后采集、CLI 落库与回读验真、掉登录异常处理与按需自建定时任务模板，`references/22-scheduled-task-templates.md` 增加可选扩展入口（不预建定时任务、不含作者账号与数字），并同步 `SKILL.md`、四语 `README*.md` 与 `templates/bot-roster.json` 中 `📡社媒运营` 通用职责说明。
- **实战经验库新增小红书反「推广其他平台」违规与发前排查分册 `references/17-playbook/platforms/xiaohongshu.md`（原 2.1.1 补丁并入本版）**：沉淀 2026-12-10 小红书笔记发布 1 分钟即触发机审限流的真实教训，覆盖平台红线（限流不删帖、累计三次可能封号）、官方 5 条「推广其他平台」判定细则与「文本违规」提示、文本层 + 图片/视频画面 OCR 双层自查清单，以及「动笔前 → 成稿后 → 出图/剪片后 → 预填草稿前」四步前置排查流程；同步挂入 `references/17-playbook/README.md` 与 `SKILL.md` 实战经验库路由（增量同步后运行 `scripts/playbook-merge.mjs` 即可整合进 `~/.dsbot-hive/playbook-local/`，绝不覆盖个人经验）。
- **老版本工作台增量升级与状态迁移热修**：修复 `scripts/update.mjs` 的 `decide()`，在版本号相等时通过 `core-manifest.json` 哈希兜底识别核心变更（`manifest-sha-changed`）与缺失清单（`manifest-sha-missing`），防止早期 `2.0.0` 老实例被误判 `up-to-date` 漏升；`checkUpdates()` 读取 `DSBOT_HIVE_STATE_FILE` 并对缺失、落后或非法 `skillVersion` 统一输出 `stateCtl.needMigrate: true` 与 `state-ctl.mjs migrate` 收尾提示（同步写入 `references/20-update-prompt.md`）；`bin/wb.mjs` 统一暴露损坏或权限异常 `config.json` 错误，杜绝静默回退默认库。

### 兼容

- 完全兼容 `2.1.x` 与 `2.0.x` 既有底座与工作台进度，不触碰历史 `v2.0.0` / `v2.1.0` 标签；`package.json` 与 `versions.manifest.json` 的 `skillVersion` 升至 `2.2.0`（工作台模板 `workbenchShell` / `workbenchDemo` 保持 `2.0.0`，同版本号核心清单变化由 `update.mjs` 自动识别增量更新）。

## [2.1.0] - 2026-12-16

### 新增（A 类可选技能 `director-cut-studio` 与分册 25）

- **独立 MIT 公开技能仓接入 `SKILL.lock`**：接入独立公开仓 [`OldBulls/director-cut-studio`](https://github.com/OldBulls/director-cut-studio)（MIT，`Copyright (c) 2026 OldBulls`，锁定 commit `08e11d2cf3beafa4752b189a27df40a35f7f0f0c` 与 `tarballSha256`），包内为纯文本技能与零依赖 Node 门禁脚本，无第三方代码、媒体、字体或运行时依赖；锁表可自动安装 A 类技能 **11 → 12**、总登记条目 **30 → 31**（`sourcesTotal` 10 / `autoInstallable` 7 / `optionalSources` 8，`generatedAt` 刷至 `2026-12-16`）。
- **新增分册 `references/25-director-cut-studio.md`（分册 36 → 37）**：面向学员介绍 `director-cut-studio` 的五大核心能力（只读环境探测、诚实状态机、参考片拆解合规校验、组件 Top-3 许可选型门禁、真实关键帧与接缝验真）、五大脚本与统一退出码、Express / Flagship 分档、与 `kelip-edit` / `video-shotcraft` / `hyperframes` / `remotion` / `earshot` / `watch` 的分工、A 类自动安装与角色协同（主用 `🎬视频剪辑`），以及最高 `draft_ready` 不自动发布、不内置渲染器的清晰边界。
- **路由与文档全链路同步**：更新 `SKILL.md` 路由表、四语 `README*.md`（能力表、许可来源表与 37 篇分册计数）、`references/05-skills-and-plugins-catalog.md` 与 `references/16-skill-attachment-matrix.md`；`package.json` 升至 `2.1.0`，`versions.manifest.json` 的 `skillVersion` 升至 `2.1.0`、`updatedAt` / `skillLockRevision` 刷至 `2026-12-16`（工作台模板 `workbenchShell` / `workbenchDemo` 保持 `2.0.0` 不变）。

### 兼容

- 完全兼容 `2.0.x` 既有底座与工作台进度，不触碰历史 `v2.0.0` 标签；`2.0.x` 老用户执行增量升级（`update.mjs check --json` + `upgrade-audit.mjs`）时会自动检测并提示补装新增的 A 类技能 `director-cut-studio`。

## [2.0.0] - 2026-12-15

> **2.0.0 总述**：完成学员 Skill 2.0 全链路升级——涵盖七阶段安装引导与两段式提示词、报错自愈与安全卸载、无外置存储单机闭环、全 CLI 通用密钥文件、灵感池防污染与选题准入门禁，以及批 6 建队口径与 4 套可复制定时任务模板。

### 新增与升级（2.0 全链路）

- **2.0 安装引导、自愈与无外置存储单机闭环**：新增 `references/18-install-v2-stages.md`、`18a-prompt-stage1.md`、`18b-prompt-stage2.md`、`19-self-heal.md`、`20-update-prompt.md` 与 `scripts/preflight.mjs`、`scripts/install-workbench.mjs`、`scripts/uninstall-workbench.mjs`、`scripts/update.mjs`、`scripts/lib/heal.mjs`、`scripts/lib/paths.mjs`；全流程默认单机落盘与本机自动备份，绝不把 NAS/外置盘作为前提。
- **全 CLI 通用密钥文件**：新增 `scripts/secret.mjs` 与 `references/17-playbook/dsbot/env-and-secrets.md`，统一以 `~/.dsbot-hive/secrets/<NAME>`（POSIX `0700/0600` + `O_NOFOLLOW`、Windows `icacls` 收紧）消除不同 Bot/CLI 间 `$DSH_SECRET_*` 注入差异；工作台安装器自动落盘 `WORKBENCH_BOT_TOKEN` 且默认 `--json`/文本零明文输出。
- **灵感池防污染与选题准入门禁**：新增 `references/21-inspiration-pool-gates.md` 与 `templates/inspiration-gates.example.json`，固化源头 SQL + 消费端统一函数双层过滤、变现锚点词表、周排期优先与平台冻结窗规范。
- **批 6 建队口径、定时任务模板与 2.0 工作台母版切入**：
  - 公开仓 `templates/workbench-shell` 正式升级为 **2.0.0**（由 `sync.manifest.json` 启用 `sources.workbench` 白名单投影构建，含拆页前端、2.0 迁移链 `0001–0005`、通用 `bin/wb.mjs`、`/api/works/production-queue`、`/api/works/:id/dispatch` 与重生成的 `core-manifest.json`）；
  - **2.0 离线静态演示（`templates/workbench-demo`）同步升级至 `2.0.0`（批 7 收尾）**：基于 2.0 母版 11 个通用组件（含 `i18n`）与最新样式（`tokens.css` / `app.css` / `mobile.css` / `demo.css` + 相对路径 `icons/chevron-down.svg`）重新生成，`templateVersions.workbenchDemo` 升至 `2.0.0`；支持 `file://` 双击零报错打开（无 `type="module"`、零外链）、6 个通用入口（含「问答与线索」）与浅色/深色主题切换，全示例数据零真实运营信息；`scripts/release-bundle.mjs` 同步适配 2.0 门禁校验；
  - **DSH 组合包（bundle）外壳与插件索引（format 1）**：根目录新增零依赖纯 ESM 组合包声明（`package.json`、`cordis.patch.yml`、`index.mjs`、`icon.svg`、`locale/{en,zh,ja,ko}.json`，兼容 `DSH >= 0.3.0-rc.2`，不设 `prepare`/`build` 脚本以免 Git 安装触发 pnpm 构建授权），通过 `ctx.skills.registerProvider` 注册 `dsbot-hive` SkillProvider（`rank=600`，`resourceBase` 指向包根目录并自动剥离 `SKILL.md` frontmatter）；新增 `docs/plugin-index/index.json`（及三系统兼容生成校验脚本 `scripts/build-plugin-index.mjs`，`--check` 同步核验 `source.commit` 在 git 历史真实存在且对应 `package.json.version` 一致），该历史版本曾支持在线插件索引；`scripts/state-ctl.mjs`（`s1-install` / `skills-installed`）与 `references/18a`/`18b`/`18`、`SKILL.md`、四语 README 同步打通 DSH 插件目录与 `--skill-dir` 参数（附 CLI 等价安装命令与二选一优先级说明），并统一用 `realpathSync` 兼容 pnpm symlink 路径下的全部 CLI 脚本入口；
  - 新增 `references/22-scheduled-task-templates.md`（符合 DSH RFC 5545 两行 `DTSTART;TZID=Asia/Shanghai:...` + `RRULE:...` 契约，含 `target="this_session"` / `delegate_work` 归属建法 / `schedule_list` 验真铁律及 09:30 转选题 / 09:45 自动派单 / 周日 20:00 经验扫描 / 周日 20:30 同步周检 4 套可复制模板）；
  - **学员安装引导全链路整改（W316）**：
    - **Windows 兼容与无黑框自启**：修复工作台 `src/config.mjs`、`src/adapters/kb/http.mjs`、`src/adapters/platforms/wechat_mp/index.mjs`、`bin/wb.mjs` 在 `win32` 下的 POSIX `0600` 误拦，公众号凭证支持显式读取 `~/.dsbot-hive/secrets/` 通用密钥文件；工作台 `bin/wb.mjs` 新增跨平台 `works queue / dispatch` 命令（`references/22` 同步改用纯 Node CLI，彻底消除 Bash `xargs`/`TOKEN="$(...)"` 在 Windows 报错）；Windows 开机自启升级为 `wscript.exe //B //Nologo start-workbench.vbs` → `cmd.exe /d /c start-workbench.cmd` + `node --no-warnings` 日志重定向，彻底消灭黑框弹窗与 AutoRun 风险，`install-workbench.mjs` 新增独立 `--enable-autostart` / `--disable-autostart` / `--bind-kb-vault` 子命令；
    - **升级顺序铁律与旧插件混搭检测（W318）**：在 `scripts/lib/paths.mjs` 新增跨平台 SemVer 预发布范围判定 `satisfiesSemverRange` 与 `detectPluginCompatibility`（接入 `preflight.mjs --stage 0/1`、`--check-plugin-compat` 与 `update.mjs check`），自动拦截 `ds-bot < 0.4.12`（尤其 `0.3.x` 无 `engines.dsh`、peer 全 `*` 不会被跳过而引发原生模块初始化崩溃的旧版：`E-DSBOT-LEGACY-MIX`）及 `engines.dsh` / `@deepseek-ai/dsh-*` peer 范围与当前 DSH 不兼容的第三方插件（如 `dsh-growth-workbench`、`dshmarket`：`E-PLUGIN-INCOMPATIBLE`）；四语 README 与 `02` / `08` / `20` / `18a` / `18b` 同步固化「先升 DSH 至最新并重启 → 紧接着升 `ds-bot` 至兼容最新版（≥0.4.12，当前 0.4.13）→ 其他第三方插件同步升兼容版或卸载 → 核对版本与运行态」铁律及启动闪退后的官方恢复指引；
    - **真实环境探测、`ds-bot` 运行态动态检测、技能锁表与安全扫描闭环**：统一 `scripts/lib/paths.mjs` 探测 `DSH_HOME` / `DS_BOT_HOME` / `%APPDATA%` / `profiles/desktop` 及双副本告警（`W-SKILL-DUAL`）；新增 `detectDsBotRuntimeStatus`（CLI 入口 `preflight.mjs --check-dsbot-runtime --json`，并内嵌于 `state-ctl.mjs verify-and-advance --step s1-install`），依据 `dsh.profile.bundles` 启用态、`bot/state.lock` 持有进程存活态、`bot/update.json` 待重载标记与 `bot/state.json.lastSeenVersion` 版本比对（加可选 `--dsbot-tools-ready`）动态判定当前客户端是否需要重启/重新登录——`active_ready` 直接继续无需退出托盘，`restart_required` 才提示完全退出（Windows 右键右下角托盘图标点「退出 DeepSeek Harness」）并重开复测；`preflight.mjs` 阶段 0 实测 `git --version` 拦截僵尸 Git（`E-GIT-MISSING`）；`SKILL.lock` 正式录入 `kelip-edit`（MIT）并将 `marketing-copy-psychology` 标 `autoInstall: false`，`install-skills.mjs` 严格拦截内层 `excluded/autoInstall:false`（挡住 `obsidian-headless`）、合入隔离区静态高危扫描与多 CLI 软链；`state-ctl.mjs` / `heal.mjs` 支持 `--roster-tier core5`（5 核心）与 `full11`；`update.mjs self` 识别 DSH 插件目录模式防误拷 ZIP；`secret.mjs set` 新增 `--stdin` / `--from-env`；
    - **一键 Obsidian 建库回绑与 XPAN MCP 图文指引**：新增 `scripts/init-kb-vault.mjs` 一键非破坏性铺齐 7+1 知识库骨架、私密库、`.obsidian/snippets/cn-folders.css`、`知识库总览.base`、`web-clipper-default.json` 并回绑工作台；并入 13 张 PC+手机假数据红框指引图至 `docs/images/xpan-mcp/` 与 `references/04l-xpan-mcp-key-guide.md`（消除原 `04h` 重号，重绘第 3 步红框精准套在「仅复制密钥」并补齐第 4 步管理页「接入地址 → 复制」红框图与内置教程警示），严格固化「明文页只点仅复制密钥 → 管理页先发 URL → 再弹 `request_secret(XPAN_MCP_TOKEN)` 收纯 `xpan_mcp_...` 密钥」；
    - **终审返修加固（W320）**：收紧 `install-skills.mjs` 与 `skill-guard.mjs` 的 `net-tunnel-tool` 规则仅匹配命令位置 `nc`，彻底消除对 `video-shotcraft` 中 `BY-NC` 许可文本的误拦并停止向 `~/.dsh/skills` 建重复软链；`state-ctl.mjs s1-install` 严拦 `ds-bot` 非 `active_ready`（含 `not_installed`）并内嵌 `detectPluginCompatibility` 门禁、补全 `VALUE_FLAGS`；统一 `detectDshHostVersion`（无 `runtime.json` 回落 `dsh --version` 且全链路保留 `-rc.N` 预发布号），`detectPluginCompatibility` 按激活 profile 分级（非激活 profile 降为 `warnings` 且消息均带 `profile=<名>`），`update.mjs apply` 复查兼容门禁；`detectDsBotRuntimeStatus` 补 `pidStart` 内核身份校验、心跳与 `authStatus`/`needsRelogin` 诚实推导；`install-workbench.mjs` 支持 `--help`；四语 README 与 `00`/`02`/`18a` 补齐经 HTTP 200 核实的 DeepSeek Harness 官方下载入口，同步修正 `00`（`--evidence`）、`14`（`core5/full11` 权限验收）、`16`（插件目录验收）与 `18`/`18b`（平台 ID 写入命令与配置字段）；
    - **横幅胶囊居中与 Bot 侧栏分组同步（W321）**：替换经浏览器实测 `dx=0/dy=0` 的中英顶部横幅 `docs/images/banner.svg` 与 `docs/images/banner-intl.svg`；`templates/bot-roster.json` 新增有序分组 `sections`（`1️⃣人知识库`［1］→ `2️⃣内容小组`［6，仅 `full11`］→ `3️⃣研发小组`［3］，主助理不分组）与各角色 `section` 字段及 `build-public.mjs` 强校验；新用户安装（`14` / `18` / `18b`）与老用户升级（`20` / `08`）全面同步按 1→2→3 顺序传 `section` 创建/更新分组、核对与侧栏手动排序指引；
    - **官方/个人经验安全整合与老版本升级体检（W322）**：新增 `scripts/playbook-merge.mjs`（先整包备份个人经验目录至 `~/.dsbot-hive/backups/playbook-<时间戳>/`，官方经验刷新至受管 `_official/` 并生成整合索引 `INDEX.md`［与用户手写 `INDEX.md` 冲突时自动切 `_index.md`］，检测并救援 `_official/` 内的用户改动，严格幂等且 `--dry-run` 零写盘；`update.mjs self` 同步救援误放在技能目录 `references/17-playbook/` 的个人笔记）；新增只读 `scripts/upgrade-audit.mjs`（对照真实磁盘核对技能完整度、A 类依赖技能与误装排除项、工作台代数/依赖刷新、知识库 7+1 骨架/私密库/模板与工作台绑定、经验整合、s0–s7 假完成与中断阶段、运行态兼容性，并输出需主 Bot 工具复核清单），全量接入 `references/20-update-prompt.md`、`08`、`17-playbook`、`18`、`18b`、`22` 与 `README.md`。
    - **受限/不打包 Skill 主动告知与显式授权安装通道（W323）**：为 `SKILL.lock` 中 `dbskill`（自定义条款 NOASSERTION，经锁定 commit README 核实官方命令 `npx -y skills add dontbesilent2025/dbskill -g --all`）补齐 `install.userAuthorized` 元数据（保持 `autoInstall: false` / `distributionAllowed: false`、`--all` / `--only` 仍拒绝）；`scripts/install-skills.mjs` 升级 `--list` 三段展示（含 `--json`）并新增 `--install-restricted <名或来源> --user-authorized`（未带 `--user-authorized` 退非 0 零写盘；拒绝 `obsidian-headless` 等付费排除项；支持锁定 commit 隔离区安全扫描装到用户本机与 `--use-official-cli` 非交互官方安装器，绝不把受限文件带入仓库或教学包）；`scripts/upgrade-audit.mjs` 将受限可选 Skill 标为可选项、未装不报缺失；`18b`/`18`/`16`/`05`/`20`/`08` 与四语 README 全量同步「不打包 ≠ 不推荐：这些可选 Skill 需经你明确授权并安装后，才能体验完整功能（与作者本机一致）；不装不影响底座搭建与日常使用。」告知与授权口径。
    - **文档顺序收敛与四语 README 修复**：全量对齐 2.0 唯一安装顺序（依赖/技能/Obsidian 骨架与工作台回绑先全部装齐，ego-lite 自动扫码取平台 ID、手机远程、可选发布检测与全部定时任务全部后置至阶段 7，安装过程严禁调用 `schedule_create` 建临时进度任务）；修正全部真实导航词（`设置 → Team（团队） → Bots → 具体 Bot`、`About DS Bot`、`⚙ → 经典 Agent 模式` 切回插件页）；修复 `README.en.md` 顶部残块与腰部重复 Banner、`docs/images/dsh-plugin-page.png` 错字（「bot」→「插件」）与四语 README `references/` 计数。
  - `18` 第 7 节、`18b`、`SKILL.md` 路由表同步接入；`14` 与 `16` 统一区分「本机技能（`~/.agents/skills/` 全局自动发现）」与「DS Bot 共享能力（`attach_capability`）」并对齐 10 个新 Bot「完全权限」人工点选清单。
  - **自录参考音与本地克隆音色可选分册（W329）**：新增 `references/23-voice-cloning-optional-guide.md`（≤150 行通用指引，零内置参考音/音色配置/模型权重），覆盖本人授权合规边界、10–15 秒干声录制与逐字稿对齐、本机音色档案结构、三系统本地零样本与云端选型差异、三句试听与展示/配音双轨文本管理、常见坑回退及主 Bot 一键引导提示词；`SKILL.md` 路由表与四语 README 同步补充可选入口并统一 35 篇分册计数（不装不影响底座与日常使用）。
  - **W325 对抗审计返修加固（W331）**：修复 `scripts/update.mjs` 在 `core.quotePath=true` 下中文/含空格路径救援与备份失效（全面改用 `git status --porcelain -z -uall` + `-c core.quotePath=false`，并将 `references/17-playbook/` 个人经验救援前置至 `backup-reset`/`stash`/`merge-md` 三出口之前统一执行）；修复 `scripts/install-skills.mjs --use-official-cli` 在 Windows（Node ≥ 18.20）直接无 shell 调用 `npx.cmd` 抛 `EINVAL` 的问题（改走 `cmd.exe /d /s /c npx <严格白名单参数>`，拒绝一切 shell 元字符）、新增 `--install-restricted --dir` 越权护栏（仅允许约定本机技能目录且严禁写入分发/技能仓库）并统一 `--list` 中 `dbskill` 锁表 16 项与上游 39 套的计数说明；完善 `scripts/upgrade-audit.mjs`（补齐 `s1-install` 与 `s4–s7` 假完成检出、`ok` 纳入 `needsGuide === 0`、支持 `state.json.privateVaultPath` / `--private-vault` 自定义私密库路径）与 `scripts/lib/paths.mjs`（`DSH_PROFILE` 指向不存在 profile 时明确输出 `E-DSH-PROFILE-NOT-FOUND` 阻断并回退检查真实 profile）；`references/16-skill-attachment-matrix.md` 补齐 `core5`（5 位）与 `full11`（11 位）权限口径。
  - **发布前收尾与 2.0 工作台母版同步（W340）**：清理测试子进程对宿主 `DSH_PROFILE` 的隐式继承（双仓在 `DSH_PROFILE=desktop` 与无变量环境均全绿）；`scripts/state-ctl.mjs init` 保留既有 `privateVaultPath` / `noPrivateVault`；`scripts/install-skills.mjs` 支持合法符号链接技能根目录并校验 Windows `ComSpec` 必须为 `cmd.exe`；`scripts/update.mjs` 在 `merge-md` 无冲突合并后清理已被安全救援至 `playbook-local` 的未跟踪个人经验残留；`references/20-update-prompt.md` 补充老 2.0 `s4-xpan` 复验引导说明；公开仓 `templates/workbench-shell` 与 `templates/workbench-demo` 同步工作台 W328/W334 修复（台账孤儿占位安全软归档与原地重键、总览与日历共用 `isVisibleOnSchedule` 排期口径、`/api/works` 默认排除已归档并支持 `include_archived`、`CONTACT_REDLINE` 短句否定语义与 `stripDraftEditorialNotes` 视觉 Brief 收紧、测试 `asset_root` 临时目录隔离及重生成的 `core-manifest.json`）。
  - **封面模板库与动态选型可选分册（W342）**：新增 `references/24-cover-template-library-guide.md`（≤150 行通用机制指引，零内置作者模板、成图或品牌素材），覆盖 3–5 套风格母版与注册表结构、多平台比例重排原则、基于标签/气质/轮换/表现数据的动态选型、重点稿封面七步沉淀入池流程、职责分工验收及一键复制给主 Bot 的启动提示词；`SKILL.md` 与四语 README 同步补充入口并更新为 36 篇分册计数。

### 变更（删除已退役的网页版宿主说明 + 插件更新需重启 + 重录工作台 GIF）

- 全局删除已退役的网页版宿主相关描述：删除 `references/04e` 分册；`references/04d-mobile-remote-access.md` 只保留官方 DS Bot 手机 App（Phone link 扫码）一条路径；`references/00-deployment-fork.md`、`references/09-windows-linux-ops-guide.md`、`SKILL.md` 路由表同步移除。
- 纠正插件更新说明：**在 DeepSeek Harness 里更新 ds-bot 插件后，必须完全退出并重新打开 DeepSeek Harness 才生效**（不是刷新页面）。
- 手机端远程统一为官方 DS Bot 手机 App（Android beta，Phone link），走官方 Relay（`wss://relay.dsbot.app/v1/link`），无需开端口、无需 SSH 隧道、无需第三方 `dsh-Go`；附官方 Android APK 下载链接。四语 README 同步。
- 按最新 UI 重录 `docs/images/workbench-desktop.gif`、`docs/images/workbench-tour.gif`。
- DSH 版本基线刷至 **0.3.0-rc.2**（2026-12-15 本机重启升级后实装）：`versions.manifest.json` 的 `components.dsh.verified/min` 与 `references/08` 版本表同步更新。
- 2026-12-15 下午再按 2.0 最新 UI 重录两条 GIF（`workbench-desktop.gif` 1200×750 / 9 帧；`workbench-tour.gif` 390×844 / 6 帧），并修正四语图注漏掉的「知乎与线索」入口、把「总览」改为「今日作战台」。
- README 四语「一句话安装」补上老用户升级口径（「如果我已经装过旧版，走增量升级，别重装」），并在「给 AI Agent 的说明」最前面加「第零步（先分叉）」：先看 `~/.dsbot-hive/state.json` 与 `<工作台目录>/.workbench/installed.json`，已有就走 `node scripts/update.mjs check --json` 增量升级，不重装。

### 兼容

- 兼容 1.3.x 已有 `state.json` 与 1.x 工作台进度：老学员按 `references/20-update-prompt.md` 运行 `node scripts/update.mjs check --json` 走增量升级与幂等迁移，绝不删除或覆盖已有 Bot、笔记与密钥。

### 验证范围（如实声明）

- **已在本机实测通过（macOS Apple Silicon + 隔离 `HOME` 自动化环境）**：
  - 公开仓库全套 `scripts/test/*.test.mjs`（Node 22 / 24 / 26 三版本矩阵全绿，含 1.3.7→2.0 迁移、自愈、无外置存储本机备份还原、全 CLI 通用密钥文件、2.0 真安装与 Bot API/CLI/卸载 E2E、`workbench-demo` 2.0 契约）；
  - 2.0 公开母版 `templates/workbench-shell` 全量单测、`sanitize-scan.mjs` 脱敏 0 命中、`release-bundle.mjs --check` 5/5 门禁、`build-public.mjs --dry-run` 0 差异，以及 Chrome Headless 直接以 `file://` 打开 `templates/workbench-demo/index.html`（桌面 1440 / 1200 与手机 390，0 JS 异常、0 控制台错误）。
- **尚未覆盖、待后续实机补验（不在本机宣称通过）**：
  - **四台全新空白环境完整走一遍**：Windows 11、macOS Intel、Ubuntu 22.04，以及零安装状态的全新空白 macOS Apple Silicon 实机尚未逐台从头完整跑通阶段 0–7（本机为已配置好的 macOS Apple Silicon，仅做了隔离 `HOME` 自动化验证）；
  - **真实账号与人工界面项**：DS Bot 界面内 10 个 Bot 手工勾选「完全权限」、真人首次建群协作、同 Wi-Fi 真手机访问局域网工作台、真实平台账号登录态与「今天发完了，去确认」自动上线检测、真实 `schedule_create` 回调及真实 `launchd`/`systemd`/`schtasks` 开机重启自启态验真，均待实机补测。
- **媒体文件例外说明**：`docs/images/workbench-desktop.gif`（1200×750）与 `docs/images/workbench-tour.gif`（390×844）录自作者私有实例，画面含作者署名「程臻」与真实运营数据，已由作者本人授权公开（四语 README 均已声明），不代表公开模板默认数据；其余 21 份 PNG 中，4 份为工作台 PWA 图标、6 份为设置/插件页指引图（其中 `dsh-plugin-page.png` 已修正底部错字）、11 份为 `docs/images/xpan-mcp/` 假数据红框指引图，文本脱敏扫描均列为 `mediaNeedsHumanReview`（共 23 份）跳过项并已明确备案。

## [1.3.8] - 2026-12-13

### 新增（知乎去 AI 化与防折叠规范）

- 新增 `references/04k-zhihu-anti-ai-rules.md`：沉淀知乎真实折叠复盘规则，面向零基础学员自包含说明——
  - 折叠后果：命中「可能包含 AI 创作内容」直接折叠，不进推荐与搜索摘要、权重清零，比不发更伤；
  - 5 类 11 条规则：`F1–F3` 格式类一票否决（`###`/`##`、`**`/行首 `- `/`>`、平均 >200 字或单段 >400 字巨段）、`S1–S3` 结构类、`C1–C2` 内容类、`E1–E2` 结尾类、`L1` 内链类；
  - 核心结论与粘贴验真步骤：本地稿件带 `###` 不是根因，问题在粘贴进知乎编辑器时未转格式；给出富文本/纯文本正确粘贴步骤与 `Ctrl+F` 搜 `#` 归零验真；
  - 正例对照（D13/D14 本地带 `###` 但线上零符号、30–36 段、平均 56–59 字未折叠）、内链卡片 SOP（点正文蓝色链接 → 浮动菜单最右「展示为卡片」、B 站先「编辑链接」改真实标题、每篇 3–4 张卡间隔 ≥2 段）与交付前自检清单。
- `SKILL.md` 路由表新增「知乎防折」一行，挂入 `references/04k-zhihu-anti-ai-rules.md` 并明确交给 `🎯知乎增长` 写稿、`📡社媒运营` 预填两边共用；同时把 `10` 与 `装技能` 合并、拆正原第 58 行错合并表格，守住 85 行上限。

### 兼容

- 只加规则文档，不改任何脚本接口、状态字段与模板源码；`templateVersions` 保持不变，完全兼容 1.3.x 旧进度，增量覆盖即可。

## [1.3.7] - 2026-12-13

### 变更（演示配图重录 + 英文版修复）

- `docs/images/workbench-desktop.gif` 重录：13 帧，展示顶部入口切换 + 页内滚动，覆盖总览 / 内容与把关 / 发稿排期 / 选题弹药库 / 通道与运维。尺寸 900×580（原 1000×644），体积 1.0 MB。
- `docs/images/workbench-tour.gif` 重录：9 帧，同一实例的手机端形态，400×800，体积 561 KB。
- 四个语言版本的图注同步改写：去掉已不存在的「点平台标签切换重点作品」，改为实际录制动作；英 / 日 / 韩三版补上动作说明句。
- `README.en.md` 修复：原文件第 272–493 行是正文前七节的完整重复（仅少了头部 banner），已删除 222 行，章节结构恢复正常。

### 兼容

- 纯文档与配图改动，不动任何模板源码、迁移与脚本；`templateVersions` 全部保持 1.3.6。
- 已装学员无需按增量升级流程处理，重新拉取即可看到新图。

## [1.3.6] - 2026-12-13

### 变更（koubo-lab 全面停用）

- 学员侧不再推荐 `koubo-lab` / `koubo-video`：作者本机已取消该技能挂载，日常产线也不用它。
- 出片链路统一为 `kelip-edit`（剪辑决策）→ `hyperframes` / `remotion`（渲染），与 `references/16` 的「能力→Skill→Bot」矩阵一致。
- `references/05` 的对应条目从「不必装」改为「已停用」，避免学员反复询问。

### 兼容

- 已装学员若装过 `koubo-lab`，留着不影响；新同学按新链路配即可。

## [1.3.5] - 2026-12-13

### 变更（上游演进检查不再下放给学员）

- 删除 `templates/automation-recipes/06-weekly-upstream-evolution.json`：**上游组件与技能的版本演进检查由作者统一维护**，学员端不再自动跑。
- 学员侧改为「跟着版本走」：作者升级并优化后，学员用增量升级脚本同步通用层即可继承（见 `references/08` 的 P5.5）。
- README 模块表把「每周上游版本演进检查」换成「增量升级」一行，避免学员误以为自己要维护上游。

### 兼容

- 已装学员若之前建过该定时任务，可自行删除；不影响任何功能。

## [1.3.4] - 2026-12-13

### 新增（Bot 名单升级为两层结构）

- `templates/bot-roster.json` 升到 **2.0.0**，新增三块：
  - `sharedDoctrine`：**11 个 Bot 共用的通用铁律**（简体中文红线、先复述再动手、验证过才说完成、不猜路径/版本/链接、改文件前先读、不可逆动作先确认、先结论后细节、不承诺做不到的事）——只写一处、全局生效；
  - `personalization`：三个待填占位（称呼、工作目录、行业），未填保持默认；
  - `composeRule`：明确最终 `instructions` = 铁律 + 角色段 + 个人化，**只粘角色段不粘铁律等于白装**。
- 11 个角色的 `instructions` 全部重写为「职责 / 边界 / 门禁 / 交付格式」四段，平均 200 字 → 约 490 字（含铁律）。
- `references/14-team-bootstrap-execution.md` 的调用模板改为三层拼装，并写明顺序不可变。

### 兼容

- roster 结构新增字段但保留旧字段语义；1.3.3 学员按新模板重建或补拼铁律即可。

## [1.3.3] - 2026-12-13

### 新增（知识库结构化模板与 schema）

- 新增 `references/04i-kb-note-schema.md`（66 行）：讲清「知识库不是一堆 Markdown，而是能被脚本读写的结构化数据」——`doc_type` 与目录对照、18 个 frontmatter 字段的作用与取值、五条写作约定（一段一结论 / 出处带行号 / 双链只连来源与概念 / status 只升不降 / 删除先看 git）、模板怎么用、与总览表的对应关系、验收清单。
- `templates/vault-skeleton/90_System/Templates/` 新增四类**通用笔记模板**：`wiki-concept.md`、`wiki-entity.md`、`digest.md`、`source.md`，均带完整 frontmatter，复制即用。
- `SKILL.md` 路由表新增 8c 一行；为守住 85 行，把 12 与 12c 两条合并。

### 变更

- `docs/images/workbench-desktop.gif`（1000×644）与 `workbench-tour.gif`（400×800）按新 UI 重录：封面分档、多条目拆分、海报墙瀑布流、说明气泡；第三方素材页只保留筛选栏，不含他人标题。

### 兼容

- 纯新增模板与文档，1.3.2 学员增量覆盖即可。

### 变更（`templates` 二合一：删 starter，加 demo）

- **停用并删除 `templates/workbench-starter/`**（旧 UI，保留会长期双维护）。历史版本仍可从 git 历史取回；四语 `README`、`references/06-workbench-extension-slot.md`、`references/10-frontend-html-mobile-rules.md` 与 `versions.manifest.json` 的模板清单已同步改指向新产物，全仓 **grep 零引用**。
- **新增 `templates/workbench-demo/`（静态演示版）**：与母版同一套 token 与组件源码，由 `build.mjs` 把 `public/components/*.js` + `src/demo-main.js` 打成单文件 `app.js`（经典脚本），因此**双击 `index.html` 即可用**（`file://` 下模块导入会被 CORS 拦，所以必须打包）。六个入口可切换、分页可翻、说明气泡可弹，**数据全为示例、零真实标题**。
- **顶部 tabbar 抽成通用组件**：`public/components/tabbar.js` 导出 `createTabBar()` 与默认六入口 `DEFAULT_TABS`（label + route + icon + 可选徽标），实例可增删改名；内置激活胶囊、横向滚动 + scroll-snap 吸附、选中项自动居中、两侧渐隐、手机端可横滑胶囊条、徽标计数为 0 时自动隐藏且不压字。
- **说明气泡问号改为紧跟标题**：新增 `renderTitleWithHelp()`，标题 `inline-block` 只占文字宽度、问号绝对定位在标题块右上角——短标题紧跟文字，长标题换行时也不会孤立成一行（**不用 flex**）。

## [未发布] · 工作台母版通用底座第 1 批

### 新增（`templates/workbench-shell` 骨架化）

- **后端基础设施**：`src/http/{errors,guard,auth,router,static}.mjs`、`src/db.mjs`、`src/lib/{hash,time,ulid,log,audit,actions,data-version}.mjs` 全部通用化——业务路由外置到 `src/routes/*.mjs` 注册表，母版只带示例；配置支持「环境变量 > config.json > 默认值」，缺配置也能启动，但未配密钥时登录入口直接拒绝（不会静默变成无鉴权可写）。
- **迁移与安全**：`src/migrations/0001_base.sql` 建 sessions / login_tickets / idempotency_keys / audit_logs / ops_actions / workbench_kv，迁移 checksum 防篡改。
- **样式 token 层**：新增 `public/tokens.css`（颜色明暗两套、圆角五档、间距九档、字号阶梯、阴影四档、动效、断点索引），`app.css` 改为只引用 `var(--token)`，不再自带 `:root` 品牌色。
- **通用组件层**：`public/components/` 下 `dom / pager / help / cover / poster / chip / toast / dialog / states` 九个组件，外加 `showcase.js` 在总览页底部渲染每个组件的最小示例；零 HTML 字符串注入、零内联样式。
- **单测**：`test/` 三组共 24 项（基础设施与鉴权、组件静态契约、实机冒烟），`npm test` 直接跑。

### 说明

- 六平台枚举、合规规则引擎、自动化三段（24h/72h 取样、复盘回流、黄灯降噪）属第 2 批，本批未搬入。
- 依赖方向单向：母版不引用任何实例业务模块（`src/server.mjs` 已加断言守护）。

## [1.3.2] - 2026-12-12

### 新增（知识库总览表 · Bases）

- 新增 `references/04h-bases-knowledge-overview.md`（**60 行**）：用 Obsidian **内置 Bases**（核心插件，**零第三方插件**）把知识库排成表格，含装法、七个视图、字段对照、三个坑与验收清单。
- 新增 `templates/obsidian-preset/知识库总览.base`：现成视图文件，复制到仓库根目录即用，按 `doc_type` 分组并提供 **总览 / 待消化 / 高价值 / 概念与实体 / 来源库 / 待确认 / 归档** 七个视图。
- `SKILL.md` 路由表新增「8b」一行；为守住 85 行，把 `11a` 与 `11b` 两条合并成一行。

### 修正

- 「群定时任务的五个坑」写进 `references/12-quickstart-playbook-and-prompts.md`：**看门狗不要建在私聊里**（Bot 用 `post_to_group` 发的话在群记录里可能被记为 `User:`，私聊看门狗会「我回复群 → 被读成用户又发话 → 叫醒私聊」无限循环，真实踩过并已删除该脚本）、必须用**消息序号水位**判断处理到哪、读不到消息不能静默装死、同一件事只叫一次、漏接后必须先回一句「已查，无事」。
- 出片链路口径改为 `kelip-edit`（出 `plan.json` / `plan.md`）→ `hyperframes` 或 `remotion` 渲染；`koubo-lab` / `koubo-video` 仅作无 Node 环境备选，**不在产线链路上、不必引导安装**，四语 README 与 `05` 分册同步移出推荐安装。

### 兼容

- 纯新增与口径修正，不改状态字段；1.3.1 学员增量覆盖即可。

## [1.3.1] - 2026-12-12

### 变更（基线升至 DS Bot 0.4.12）

- 项目尚未有人安装，**不再保留旧版本兼容**：`versions.manifest.json` 的 `dsBot` 由 `verified 0.4.11 / min 0.4.10` 收紧为 **`verified 0.4.12 / min 0.4.12`**。
- `references/02-dsbot-setup-and-upgrade.md`：标题改为「`0.4.12` 基线的能力（版本门槛 ≥ 0.4.12）」，版本表把 `0.4.11` 与 `0.4.12` 合并为一行——补上 0.4.12 的紧急修复内容（修复从 0.4.9 及更早升级后群聊历史重复重放、清理重复升级记录、崩溃恢复丢图），仍守住 150 行。
- `references/07-error-codes-and-evolution.md`：本地 CLI 模型 ID 类错误（E206）的升级建议由 `0.4.10+` 改为 **`0.4.12+`**。
- 四份 README（中 / 英 / 日 / 韩）：徽章与依赖表统一改为 **DS Bot ≥ 0.4.12**。

### 兼容

- 破坏性收紧：低于 0.4.12 的环境不再被支持。因项目尚未分发，无迁移负担。

## [1.3.0] - 2026-12-12

### 新增（团队批量搭建执行手册）

- 新增 `references/14-team-bootstrap-execution.md`（**150 行**，卡在 ≤150 红线）：把「帮学员配多 Bot」从"有清单"变成"有可执行步骤"。
  - **先分环境**：主 Bot 里有 `create_bot`/`create_group`/`update_bot` 就走自动建；在 Claude Code / Codex / agy 等外部 Agent 里**不许假装能建**，改输出手工清单让学员在 DS Bot 界面点（且一次别让他点十个）。
  - **开工四项检查**：DS Bot 版本、主 Bot 四项配置、工作目录规范、角色清单确定。
  - **建队顺序表**：核心 5 位 + 内容 6 位的名字 / 角色标签 / 模型槽位 / 权限建议 / 入群方式。
  - **调用模板与就地核对**：`instructions` 必须从 `bot-roster.json` 原样复制；每建一个立刻核对名字、Emoji、模型、状态，错一个就修，不许攒到最后。
  - **建群与群公告四段**、**模型槽位四档与单模型降级铁律**、**八项验收清单**、**五类常见卡点**。
- `SKILL.md`：路由表新增「建队」一行；为守住 85 行，把 `12` 与 `12b` 两行合并。

### 兼容

- 纯新增分册与路由；1.2.x 学员增量覆盖即可。

## [1.2.10] - 2026-12-12

### 新增（文档版本治理）

- `templates/team-memory-starter.md`「四、文件与路径规则」新增两条：
  - **同名多版本要移走，不要靠说明防误读**：新旧两版并存时，旧版禁止留在原目录只加「已被取代」说明——AI 检索常按路径排序、或只命中正文片段，读不到头部说明照样会用错旧版。应移出工作目录到 `_归档/<项目名>-旧版/`，附 README 写清被谁取代、原因、归档日期，并同步更新台账路径引用。
  - **删除要先看有没有 git**：有 git 且旧版已提交入历史（随时可恢复）时可直接删；**没有 git 的项目严禁直接删除**，只能归档。

### 兼容

- 纯规则新增，不改状态字段；1.2.9 学员增量覆盖即可。

## [1.2.9] - 2026-12-12

### 新增（生图能力探测脚本）

- 新增 `scripts/probe-image-gen.mjs`：零依赖跨平台（macOS / Linux / Windows），探测 10 类生图 API 环境变量（只判断是否设置、绝不打印值）、本地 CLI（agy / gemini / ollama / ComfyUI 痕迹）、本地服务端口（8188 / 7860 / 11434，1.5 秒超时）与订阅内置 image-generator；`--json` 与人类可读两种输出，不联网、不写文件。
- **分级判定修正**：只要探测到订阅内置 `image-generator`（如 agy）即判为 **L3**——因为它可通过「高质量 prompt + 分步生成 + 借自带多次校验换角度重抽」达到封面级高档，**不要求额外接 API**；L2 只留给上限确实有限的组合。
- 新增 `qualityCeiling` 字段（`low` / `medium` / `high` / `none`），并给 `recommended` 补 `sameSourceUpgrade`（同源提档的具体手法）。
- 本机实跑：`tier: L3`、`qualityCeiling: high`，判定依据写明「订阅内置可达高档，无需接 API」。

### 兼容

- 纯新增脚本，不改状态字段；1.2.8 学员增量覆盖即可。

## [1.2.8] - 2026-12-12

### 修正（生图质量档不从来源推断）

- 原设计把「高质量」默认绑在 API 上——订阅会员（如 Gemini 会员内置 Nano Banana）就永远出不了封面级图，这是设计缺陷。
- `references/13-image-generation-capability.md` 改为**来源 × 档位矩阵**：订阅内置（强化 prompt + 分步生成 + 借自带多次校验换角度重抽）、主流 API（换同家 Pro 档）、本地服务（加步数与分辨率）各自都能到达高档。
- 新增**三条路由规则**：①先算各来源并集最高档 ②默认走中档 ③**升档优先同源，不许动辄要求学员再接 API**。
- 明确 **L0–L3 只是并集结果的简写**，不是来源标签：「订阅内置但会做高质量 prompt 与分步生成」可以评到 L3，「接了 API 但只用免费小模型」可能只算 L1。
- 质量档规则同步改写：升高档四种情况后补「同源提档的具体手法」。

### 兼容

- 纯设计口径修正，不改状态字段；1.2.7 学员增量覆盖即可。

## [1.2.7] - 2026-12-12

### 新增（生图能力识别与引导）

- 新增 `references/13-image-generation-capability.md`（**119 行**，≤150）：因学员的模型与本地 CLI 差异极大，生图前必须先识别环境。内容含——①五种真实环境的对照表与「先探明 → 再定档 → 最后出图」的顺序铁律；②两级探测（`scripts/probe-image-gen.mjs` 探本机 + Agent 自检自身工具，脚本缺失时给手工核对清单）；③**L0–L3 四级能力模型与质量档映射**（L0 无生图改 HTML/CSS 卡片、L1 草图试版、L2 正文默认、L3 封面首图关键图）；④三条缺失引导（Gemini API 免费额度 / 本地 ComfyUI / 零成本卡片）各写「适合谁、怎么做、装完怎么验证」；⑤质量档规则与「未确认通道与版本禁止批量出图」；⑥安全红线（只本地探测、不联网不写文件、不回显密钥、测试生图必须先问用户）。
- `SKILL.md`：路由表新增「生图」一行指向该分册；同时把「升级」「报错」两行合并为一行，守住 85 行红线。

### 待补

- `scripts/probe-image-gen.mjs` 尚在开发（💻全栈研发）；分册已写明脚本缺失时的手工核对清单，学员不会因此跑空。

### 兼容

- 纯新增分册与路由，不改状态字段；1.2.6 学员增量覆盖即可。

## [1.2.6] - 2026-12-12

### 新增（视觉验收铁律）

- `templates/team-memory-starter.md`「七、UI 交付与前端铁律」新增一条：**视觉验收必须放大看细节**。整页缩略图只能判断布局与节奏，不能用来判定细节对错；对可疑区域裁剪放大 3–4 倍再确认圆角裁切、边框粗细、阴影描边、文字畸变、图标清晰度与元素对齐，发现问题和修完之后都要重新放大复核。缩略图上看不出的 1px 描边、裁切与糊字，是最常见的误判来源。

### 兼容

- 纯规则新增，不改状态字段；1.2.5 学员增量覆盖即可。

## [1.2.5] - 2026-12-12

### 修复（工作台母版真机五档验收后）

- 真机五档开图全通过（344/390/680/841×960/841×699/1440，均无横向滚动、首屏有内容、顶栏按活跃模块收口、图文无重叠溢出）。
- `templates/workbench-shell/public/app.css`：补 `@media (max-width: 679px)` 顶栏收口——`.status-group` 提到第 2 位、`.nav-wrap` 独占第二行，窄屏顶栏从 **3 行 137px 压到 2 行 85px**，回收 52px 首屏高度。
- 同段补 `.nav-wrap::after` 右缘渐隐遮罩，提示后面还有可横滑的标签，不再硬切。

### 已知待办（未做）

- 680–840px 触屏档的根字号 `clamp()` 未联动正文（多处写死 px），需成体系改 rem，改动面大，留待专门一轮处理。

### 兼容

- 纯样式调整，不改结构与数据；1.2.4 学员增量覆盖即可。

## [1.2.4] - 2026-12-12

### 修正（权限默认推荐）

- **实测发现**：「工作区内修改」给内容生产类 Bot 会频繁弹卡——它们实际要碰 CLI 缓存、浏览器 profile、共享素材与素材盘，读写面远大于群工作目录。
- `references/04f` 与 `templates/bot-roster.json`：把 `💡增长策划 / 📝爆款文案 / 🎨视觉设计 / 🎬视频剪辑 / 📡社媒运营 / 🎯知乎增长` 的推荐档位从「工作区内修改」改为 **「完全权限」**；只保留 `📐系统架构`（读代码出文档）与 `🚨对抗审计`（只审不改）用「工作区内修改」当受约束的哨兵。
- 一句话规则同步改为：要装东西、跑系统命令、跨多处目录的给完全权限（**内容生产类也算**）；只读代码与出文档的给工作区内修改；纯只读把关可用仅可查看。十个 Bot 里留两个哨兵，弹卡能少九成。

### 兼容

- 纯推荐口径修正，不改状态字段；1.2.3 学员增量覆盖即可。

## [1.2.3] - 2026-12-12

### 调整（视觉设计参与排产）

- `templates/bot-roster.json` 的 `🎨视觉设计` 角色指令新增**排产密度**：按篇幅算张数（800 字内 3 张 / 800–1500 字 4 张 / 1500–2500 字 5–6 张 / 2500 字以上 6–8 张），按文中每个 `##` 小节出图，**单批次不超过 6 张，先出 3 张样张等确认风格再批量**，避免整批返工。

### 兼容

- 纯角色指令补充，不改状态字段；1.2.2 学员增量覆盖即可。

## [1.2.2] - 2026-12-12

### 调整（配图密度按移动端阅读重定）

- `templates/team-memory-starter.md`「十、长图文配图铁律」：废弃「每 400–600 字插一张」的单一字数口径，改为**按篇幅定张数**——800 字内 3 张、800–1500 字 4 张、1500–2500 字 5–6 张、2500 字以上 6–8 张；并新增两条更好用的约束：**按 `##` 小节结论后落图**、**连续 3 屏（约 450 字，移动端一屏 120–180 字）无图必须补一张**；点明「张数下限是 3 张、不是 3 张就够」。
- `templates/bot-roster.json`：`📝爆款文案` 与 `🎯知乎增长` 的角色指令同步新口径。

### 兼容

- 纯规则调整，不改状态字段；1.2.1 学员增量覆盖即可。

## [1.2.1] - 2026-12-12

### 新增（长图文配图铁律）

- `templates/team-memory-starter.md`：新增「十、长图文配图铁律」——知乎等长图文平台文章与回答正文配图 **≥3 张**，长文每 400–600 字插一张，首图放开头 1–2 段之后（禁止第一行堆图），每张配一句点题图注，尺寸 `1080×608`（16:9）/ `1080×810`（4:3），禁其他平台水印与二维码；强调图位在写作阶段就规划好，目的是提高完读率而非凑数。
- `templates/bot-roster.json`：把该铁律写进 `📝爆款文案`、`🎯知乎增长`、`🎨视觉设计` 三个角色的 `instructions`，学员新建这三个 Bot 时天生带这条规范。

### 兼容

- 纯规则新增，不改状态字段；1.2.0 学员增量覆盖即可。

## [1.2.0] - 2026-12-12

### 新增（底座自身防灾层）

- `scripts/dsh-state-backup.sh`：**团队状态备份**。把 DSH 数据目录（默认 `~/.dsh`，含 Bot 配置、群、记忆、定时任务、Skill 状态）备份到 NAS / 外接盘；装了 `restic` 走**加密增量 + 自动保留策略**（默认 14 日 / 8 周 / 6 月），没装则降级 `tar.gz`。支持 NAS 掉线时用 `SMB_URL` 自动重挂一次；每周日自动对仓库做一次 `read-data-subset=5%` 完整性抽查，尽早发现静默损坏。
- `scripts/dsh-health-check.sh`：**每日体检**。每 30 分钟查三件事——Web 服务是否响应、备份是否超过 48 小时没更新、系统盘剩余是否低于 10%；**只在异常时弹系统通知**，并把告警写进 DSH 数据目录下的 `bot/workspace/health-alert.txt`，Bot 下次对话能直接读到。
- `templates/autostart/macos-state-backup.plist.tmpl`、`templates/autostart/macos-health-check.plist.tmpl`：macOS 的 launchd 触发器模板（备份每日 03:10、体检每 30 分钟），变量全部占位符化。
- `templates/automation-recipes/06-weekly-upstream-evolution.json`：**每周上游演进检查**配方（每周一 09:00）——比对 DSH / DS Bot / 已装 Skill / 可选 CLI 的上游版本，输出「版本差 / 实际价值 / 破坏性风险 / 建议动作」，重点标注本地 Agent CLI 模型 ID、权限映射、MCP schema 预算三类高发坑。
- `references/04c-kb-tiers-and-cold-backup.md`：新增「六之二、团队状态（DSH 数据目录）也要备份」一节，含三平台触发方式与 Windows 一行 `Compress-Archive` 方案；点明「知识库是内容资产，DSH 数据目录是团队资产，两样都要有自动备份」。
- `versions.manifest.json`：`skillVersion` → `1.2.0`，10 项模板同步 `1.2.0`；新增 `opsTooling` 段登记两个运维脚本。

### 兼容

- 纯新增能力，不改任何既有目录结构与状态字段；1.1.x 学员按增量覆盖即可，无需迁移。

## [1.1.1] - 2026-12-12

### 变更（基线同步）

- `versions.manifest.json`：`skillVersion` → `1.1.1`；`components.dsBot` → `verified 0.4.11` / **`min 0.4.10`**（`0.4.11` 无破坏性变更，老学员不必强制重装）；10 项 `templateVersions` 全部同步到 `1.1.1`。
- `references/02-dsbot-setup-and-upgrade.md`：版本能力表补 `0.4.11`——新增 ModelGo / Step 等模型提供商、本地 Agent CLI 插话立即打断、聊天本地预览链接内置浏览器打开（新增 `open_browser`）、Alpha 可直升同版本正式版、设置新增「自动技能与 `AGENTS.md` 建议」开关、自动记忆更克制、修长对话滚动闪烁 / 发图缩略图 / `[PASS]` 气泡；并把 `0.4.8` 与 `0.4.9` 合并为一行以守住 150 行红线。**同时标注：宿主重启后群聊漏自动唤醒仍未修复，需自备零 Token 定时兜底。**
- `references/04f` 与 `templates/bot-roster.json`：新增按角色的权限默认推荐（主助理 / 研发 / 知识管家 → **完全权限**；架构 / 审计 / 内容增长类 → **工作区内修改**），并写清「建零 Token 定时脚本 / 装卸插件 / 提升沙箱权限」三件宿主级动作在完全权限下**不弹卡而是直接被拒**、须临时切「替我审批」点一次同意后切回。

### 兼容

- 1.1.0 的 `state.json` 与学习进度无需迁移，按增量覆盖即可。

## [1.1.0] - 2026-12-11

### 变更

- `versions.manifest.json`：`skillVersion` → `1.1.0`；`components.dsBot` → `verified 0.4.10` / **`min 0.4.10`**（不再保留 0.4.9 兼容包袱）；`dsh 0.2.2-rc.5` 与 Node/Python 基线不变。
- `references/02-dsbot-setup-and-upgrade.md`：按官方发布说明精确标注版本能力——`0.4.8` 模型与本地 CLI 统一切换与额度查询、`0.4.9` 移除暂停确认卡与发消息自动恢复、`0.4.10` 本地 CLI 多账号额度自动切换 / 模型拉取测连通 / 定时脚本有结果再通知 / 右侧预览本地网页。
- `references/04d-mobile-remote-access.md`：补齐 `0.4.8+` 原生直连通道（Tailscale、SSH 隧道、官方远控/自建 Relay 与安卓断连修复说明）及 `0.4.10` 手机端发送文档/保存图片能力；原手动 SSH 方案降为「老办法」。
- 新增 `templates/workbench-starter/`：**桌面与移动共用同一份单文件响应式**工作台骨架（`index.html` + `app.css` + `app.js` + `README.md`），零外部依赖、零内联 `style`、状态标签纯中文、4 个固定底座槽位、移动端顶栏平滑横滑、表单 16px 防放大、业务模块 `.workbench/modules/<id>.json` 热插拔 + 后台静默同步。
- `references/06-workbench-extension-slot.md`：新增「先给你一份能直接跑的前端骨架」一节，指向 `templates/workbench-starter/`。
- 新增 `references/10-frontend-html-mobile-rules.md`：纯 HTML/CSS/JS 前端硬铁律——**写布局与动画前必须先查 MDN / Chrome 官方文档**（滚动联动、`scroll-snap`、圆角缩放、触控与防放大），含查文档对照表与移动端专项验收。
- `SKILL.md`：路由表新增 `12b → 10-frontend-html-mobile-rules.md`。
- `references/07-error-codes-and-evolution.md`：新增 `E206`（本地 Agent CLI 报 `Unknown model ID` / `LOCAL_AGENT_MODEL` / `plan model not specified`）与 `E207`（MCP 报 `not enabled` 或尾部工具消失）；**明确废弃旧版「Gemini / Antigravity 退回 CLI 默认」临时绕法**，改为 `ds-bot 0.4.10+` + CLI 最新版 → 刷新模型列表 → 按「基础模型 + 思考强度」分档直选（勿手填 `-high` 旧 ID）。`references/02-dsbot-setup-and-upgrade.md` 第 94 行同口径说明。

### 文档补回（群内沉淀合入）

- 新增 `references/11-mobile-foldable-and-pwa-guide.md`：五步编排链、五档设备适配（直板/宽外屏/折叠内屏/横向矮屏/桌面）、5 份图标 + `manifest.webmanifest` + 只缓存图标的极简 `sw.js`、三重防穿越（`no-cache` / `ETag` / 静态路由白名单）、Android Chrome 安装路径、五形态开图验收。
- 新增 `references/12-quickstart-playbook-and-prompts.md`：主 Bot 强制五步编排 + 五套可复制开场提示词（自媒体矩阵 / 选品竞品 / 学习考证 / 多项目周报 / 私域轻 CRM）+ 日周月三层定时模板 + 「私聊主 Bot vs 进项目群」日常口诀与 `/new-part` 翻新段习惯。
- `versions.manifest.json` & `references/05-skills-and-plugins-catalog.md`：新增可选免费开源音视频字幕提取 CLI `yt-dlp`（`2026.12.06`，Unlicense，要求 Python 3.11+，三端安装与低耗抽字幕红线）；同步补齐 `Unlicense / CC0` 免费许可白名单。
- `templates/team-memory-starter.md`、`templates/bot-roster.json`、`references/12-quickstart-playbook-and-prompts.md`：沉淀「借壳换芯」内容起稿前置流程（起稿前按大众痛点词用 `yt-dlp` 抽字幕拆 2–3 条高赞对标视频钩子，再承接自身真实解法，严禁照抄原稿）。
- 新增 `templates/obsidian-cn-folders.css`：目录树中文显示映射（底层英文不变），去个人化仅保留通用目录。
- 新增 `templates/private-vault-skeleton/`（私密库索引 + 6 目录）与 `templates/obsidian-preset/`（`app.json` / `appearance.json` 含 `enabledCssSnippets` / `templates.json`）。
- 新增 `templates/vault-skeleton/90_System/`：5 个笔记模板（每日复盘、项目总览分册、概念消化卡、选题与素材卡、周复盘）+ 2 份协议（AI 读写边界、长文分册）。
- `references/04b`：补目录中文显示启用步骤、Web Clipper 双轨地址与离线包 `v1.8.6` sha256、`20_Projects` 默认走 `better-notes`。
- `references/06`：补固定 4 底座 + 热插拔 + **5 种视图积木** + 活跃群 ≥3 顶栏收口 + 全量开图审图门禁。
- `templates/team-memory-starter.md`：补 UI 全量看图与 6 条减法审美硬检、五档折叠屏与 PWA 规范、`20_Projects` 默认分册三条铁律。
- `SKILL.md`：路由表挂入 `11` / `12`（保留 `10`）。
- `references/04f` 与 `templates/bot-roster.json`：新增按角色的权限默认推荐（主助理 / 研发 / 知识管家 → **完全权限**；架构 / 审计 / 内容增长类 → **工作区内修改**），并写清「建零 Token 定时脚本 / 装卸插件 / 提升沙箱权限」三件宿主级动作在完全权限下**不弹卡而是直接被拒**、须临时切「替我审批」点一次同意后切回。

### 兼容

- 老学员增量升级按 `references/08-incremental-upgrade.md` 的 P0→P5 走；`state.json` 的 `skillVersion` 由 `state-ctl.mjs` 迁移，不手改。
- `ds-bot` 低于 0.4.10 的学员：P1 步会提示升到 0.4.10（本版不承诺 0.4.9 兼容）。

## [1.0.0] - 2026-12-10

### 新增

- `SKILL.md`：双轨分叉入口、11 步执行骨架、`references/` 精确路由表、四条安全红线、状态机单写铁律。
- `references/00-deployment-fork.md`：路线 A（桌面独立包，数据根 `~/.ds-bot`）与路线 B（命令行 + 插件，Node ≥ 22.19 + pnpm，数据根 `~/.dsh`）双轨分叉；禁止混用警告；双验收清单；Skill 物理投放/升级/卸载。
- `references/01-env-and-model-tiering.md`：三形态探测（`probe.sh` / `probe.ps1` 单次 Bypass / `probe.mjs`）；Windows 多分区避 C 盘；多路径地毯式扫描与「先复用再安装」；多版本运行时隔离铁律（Node 22.19+/24 LTS、Python 3.11/3.12、SQLite FTS5 实测）；本地 Agent CLI 全量清单与动态读 `engines.js`；8 GB 5 Bot 精简档；4 槽位映射与单模型降级。
- `references/02-dsbot-setup-and-upgrade.md`：安装与中文界面路径对照；权限优先接力话术；密钥安全边界（禁读本地 CLI 的密钥变量）；只读诊断 → 诊断单 → 用户确认 → 外部备份 → 修复；固定禁止自动执行清单。
- `references/03-multi-bot-blueprint.md`：核心 5 位 + 内容增长 6 位；`[1Emoji][2字领域][2字职能]` 命名与 Windows 兼容方案；按需建群与新建 Bot 协议；团队记忆初始注入 7 条。
- `references/04a-obsidian-install-and-cli.md`：Obsidian 与 `ego-lite` 安装（避 C 盘）；英文 Vault 命名与禁中文/空格原因；禁同步盘红线；三端命令行实测差异（`Obsidian.com`、`version` 子命令、失败仍 `exit 0` 须解析输出、`>4 KB` 直写文件、Linux 降级为纯文件读写）。
- `references/04b-obsidian-dirs-and-clipper.md`：7+1 目录验收清单；多余 `Clippings/` 清理防呆；客户端中文设置路径（`00_Inbox` + `assets`）；Web Clipper 一键导入与离线包校验；**七大目录讲解口径 + 私密库 `<VaultName>_Private` 位置/打开方式/内部目录/三条安全铁律**。
- `references/04c-kb-tiers-and-cold-backup.md`：Tier 0（零 Node）→ Tier 1（Node ≥ 20 + 国内源）→ Tier 2（本地引擎预留）→ Tier 3（外接盘/NAS 加密备份）；不绑定任何 NAS 品牌；三平台 `--password-command` 凭据包装；最小恢复演练。
- `references/04d-mobile-remote-access.md`：手机端远程（官方 DS Bot 手机 App，Phone link 扫码，走官方 Relay）。
- `references/05-skills-and-plugins-catalog.md`：锁表铁律；隔离区静态扫描四步与拦截模式；必装（Obsidian 官方 7 套，MIT）；选装（Apache-2.0 条目）；**`RESTRICTED-NO-BUNDLE` 条目只给链接、禁止打包**；国内镜像与离线包 sha256 校验。
- `references/04f-github-and-workspace-permissions.md`：动手开发前的 Git / `gh` / 登录态前置检查与自动补齐；GitHub 英文官网零基础引导（翻译 + `Private` + `.gitignore`）；**平台连接器不等于本地 Agent** 的接入红线；工作目录选型与「只读 / 工作区写入 / 完全权限」三档由用户自设。
- `references/08-incremental-upgrade.md`：1.0→2.0 增量升级协议（触发条件、差异清单、P0 备份 → P5 新模块），只增不删。
- `references/09-windows-linux-ops-guide.md`：Windows（中文用户名与避 C 盘、`pwsh` 与乱码、Obsidian CLI 注册、自启保活、OpenSSH 与私钥权限）与 Linux（包管理器、包型选型避 Flatpak、`systemd --user` 保活、凭据库降级）专项。
- `better-notes`：MIT（`YTruman/better-notes`），项目编号命名与长文分册防截断，已列入 core-required。
- `versions.manifest.json`：组件基线版本表（DSH / 插件 / CLI / Node / Python 的实测与最低版本 + P0–P5 升级顺序）。
- `references/04g-xpan-mcp-setup.md`：XPAN MCP 会员标配接入（4 个只读工具、拿到个人地址与 Key、原生模型 Bot 走安全卡片 + `streamable-http` 连接器、本地 CLI 一键配置口令、`list_my_authorized_folders` 验通与 3 句上手示例、排障表）；明确「内置连接器不穿透本地 Agent CLI」。
- `SKILL.lock` 增量：新增 `finesse-brief`、`finesse-ui`、`marketing-copy-psychology`（均 MIT，实查 SHA + tarball sha256 + LICENSE 实读）；`knap` 提为 Tier 1 必装基础项；`obsidian-headless` 标 **PAID-EXCLUDED** 移出学员自动安装；`better-notes`（MIT）已锁并列为 core-required。
- 三系统最低版本与芯片兼容矩阵：Windows Build ≥ 19041（推荐 22H2）、macOS 13.5+（Apple Silicon 满血 / Intel 自动走路线 B）、Linux glibc ≥ 2.28 + 内核 ≥ 4.18，写入 `00` 与 `09`，并附自动分流规则。
- `references/06-workbench-extension-slot.md`：未来通用工作台的运行时/端口/鉴权三个槽位；知识库 HTTP 只读契约与 MCP 只读工具契约；挂载流程与「明确不做」清单。
- `references/07-error-codes-and-evolution.md`：`E1xx–E5xx` 学员自助码表；50 人售后分诊边界；教学包主轴（第 1 期固定本产品 + 底座 Skill）；作业「文本 nonce 回执 + 截图」零改表验收；3 人灰度；演进入口四项准入门禁。
- `SKILL.lock`：逐项核对上游提交、归档摘要与许可。自动安装仅开放给白名单许可，受限来源不打包。
- `templates/`：`vault-skeleton/`（16 个二级目录 + `.gitignore` + `00. 顶层：索引与导航.md`）、`web-clipper-default.json`、`bot-roster.json`、`group-charter-template.md`、`team-memory-starter.md`。
- `docs/openmaic-contract-probe.md`：课程平台真实契约摸底（课程台账、生成接口链、教学包上传、作业与打卡、发布与学员端、尚未实现项）。

### 安全

- 明确禁止：停宿主、`doctor --fix`、改运行中 `profiles/` 与 `state.json`、擅自升级/卸载。
- 明确禁止：从本地 Agent CLI 的 shell 读取 `$DSH_SECRET_*` / `$env:DSH_SECRET_*`。
- `state.json` 单写：只有校验脚本能写，AI 只读。

### 已知限制

- `scripts/`：本版**已含全部 13 个跨平台脚本**（三形态 `probe`、`dev-env-setup`、`state-ctl` 三端、`skill-guard`、`sanitize-scan`、`restic-pw` 三端），并已在本机实测；Windows / Linux 真机与 8 GB 档的实测数据将在 3 人灰度后回填。
- Linux 下 Obsidian 命令行需 v1.12.4+（注册至 `~/.local/bin/obsidian`），优先 `.deb` / AppImage、避坑 Flatpak；无桌面服务器仍走纯文件读写降级。
- 教学包的 Nonce 自动判题需要课程平台加字段，本版只用「nonce 文本 + 截图」零改表方案。

## 后续版本规划

- `1.2.0`：补 Windows / Linux 3 人灰度与 8 GB 档实测回填；接入 Tier 2 本地知识库引擎（随引擎通用版发布）。
- `2.0.0`：接入通用工作台模块（`06` 槽位落地）。

## 发版流程

1. 更新本文件 + 兼容矩阵 + `SKILL.lock`（如有新上游）。
2. 跑脱敏扫描，0 命中才继续。
3. 送独立红队逐条审查，出问题单则退回整改。
4. 通过后打 SemVer 标签；老学员按迁移说明升级，不打断在读进度。

---

作者联系方式：微信公众号：程臻的AI笔记
