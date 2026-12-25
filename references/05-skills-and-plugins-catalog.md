# 05 · 技能与插件清单（锁链 + 许可边界）

## 一、铁律：锁表之外，一律不装
任何第三方技能/插件，必须先在 `SKILL.lock` 里登记并锁定**精确 commit**，才允许安装。同类技能先按[分册 32](32-skill-collaboration-and-selection.md)选用，无需全部安装。

- 只认 `pinnedCommitSha`，**禁止**跟 `main` / `latest` / 分支名。
- 安装前校验 `tarballSha256`，不一致立即中止。
- **锁表外的一律不装**，包括「看起来很有用的」。要装就先进锁表、过审查。
- 每季度人工复审一次，升级锁表须重新实查 SHA 并更新审计日期。

## 二、隔离区静态扫描（辅助减速带，不是安全主闸）
🔴 **先把定位说清（红队修正）**：静态扫描只是**辅助减速带**，它靠关键词匹配，绕过方式很多（字符串拼接、混淆、编码、延迟执行），**绝不能当作安全保证**。

**真正的安全主闸是这两条，缺一不可：**

1. **`SKILL.lock` 人工审计锁表**：精确 `commit SHA` + `tarball sha256` 双向锁定，SHA 以官方仓库提交和归档标识核对、许可由人工实读 LICENSE 确认。
2. **非白名单扩展名拒收**：只收 `.md` / `.json` / `.js` / `.mjs` / `.sh` / `.ps1` / `.py` / `.txt` / 图片等已知类型；出现 `.exe` / `.dll` / `.so` / `.dylib` / `.bat` / `.scr` / `.jar` / `.bin` / 无后缀可执行文件 → **一律拒收，不进候选**。

流程固定四步：

1. 下载压缩包 → 落 **quarantine 临时目录**（不是目标目录）。
2. 校验 `sha256` 与 `SKILL.lock` 一致。
3. 静态扫描（减速带），命中任一条即**丢弃并报告**：
   - `curl | sh`、`curl | bash`、`wget | sh`（远程脚本直执）
   - `base64 -d`（藏命令）
   - `secrets.json`、`id_rsa`、`password=`（偷凭据）
   - `DSH_HOME`、`state.json`、`.dsh/`、`.ds-bot/`（摸运行环境）
   - 任何非常规外发请求（把本地内容传到陌生域名）
4. 扫描通过 → 才整目录复制到 `~/.agents/skills/<name>/`；扫描通过**不代表安全**，只代表「没命中已知模式」。

## 三、必装（core-required · 许可清晰 · 可自动安装）
### 1. Obsidian 官方技能包（MIT，7 套）

上游：`obsidianmd/obsidian-skills`（MIT，锁 commit 见 `SKILL.lock`）

| 技能 | 用途 | 额外依赖 |
|---|---|---|
| `obsidian-markdown` | Obsidian 风味 Markdown（双链/嵌入/callout/属性） | 无 |
| `obsidian-cli` | 命令行读写检索笔记、属性、任务 | Obsidian 自带命令行 |
| `obsidian-bases` | 生成 `.base` 数据库视图与公式 | 核心插件 Bases |
| `json-canvas` | 生成 `.canvas` 思维导图/流程图 | 无 |
| `defuddle` | 网页抽干净 Markdown | Node ≥ 20 + `defuddle` |
| `knap` | 模板 + 数据批量生成笔记（**Tier 1 必装基础项**） | Node ≥ 20 + `knap` |
| `obsidian-headless` | 命令行跑同步/发布 | ❌ **PAID-EXCLUDED**：需付费 Sync/Publish 订阅，**不进学员自动安装** |

只核对锁定来源、提交和归档，授权后逐项取已核子目录，保留许可与署名。禁止整仓复制，排除付费同步项。

### 2. better-notes（MIT，项目文档治理，零运行时）

上游：`YTruman/better-notes`（MIT，锁 commit 见 `SKILL.lock`），纯 Markdown 规范，**不需要 Node、不需要任何依赖**。

- **用途**：给项目建目录、给文档编号与起名、判断哪篇该当总览哪篇当细节；**长文档拆分防截断**；让 AI 按需只读一节而不是整篇灌进上下文。
- **什么时候用**：开新项目、整理旧项目、把长文或对话拆成项目文档、接手别人留下的项目。
- **安装**：解包后整目录复制到 `~/.agents/skills/better-notes/`（含 `REFERENCE.md` 命名词表）。

- **产品内置技能（随宿主发布，无需锁表）**：文档查询、插件开发、维护诊断、问题上报等随安装包发布，版本跟宿主走。

## 四、选装（optional · 许可清晰 · 可自动安装）
| 技能 | 许可 | 用途 | 备注 |
|---|---|---|---|
| `video-shotcraft` | Apache-2.0 | 用真实页面与镜头卡做产品宣传片、音效对齐 | 商用可打包，**须保留 LICENSE / NOTICE 与版权声明** |
| `director-cut-studio` | **MIT** | 视频导演编排、参考片拆解、组件许可选型与真实关键帧门禁（见 `references/25`） | MIT 纯文本可商用打包，保留 LICENSE |
| `video-render-audio-qa`（内置 SOP） | **MIT**（本项目自研） | 口播/知识视频出片可选硬门禁（声线基线不改参、无偏盲转、100% 逐句监听表、20:9 安全区与单行字幕，见 `references/27`） | 内置规范无随包脚本（由 Bot 按契约临时生成实跑）；默认走 `ffmpeg` + 人工听审兜底，不依赖可选 `earshot`；随包附合规组件库 |
| `finesse-brief` | **MIT** | 把一句话需求变成可施工的工作台规格 | A 类，按需用于网页/后台 |
| `finesse-ui` | **MIT** | 高完成度 Web / 移动端 / 后台界面 | A 类，保留 LICENSE |
| `marketing-copy-psychology` | **MIT**（改编自上游，B 类手动安装） | 软文转化与营销心理学结构 | `optional-growth`，**须保留上游 MIT 声明与改编说明** |
| `zh-draft-polish` | 自研随包 | 中文成稿主改与复测 | 见[分册 30](30-content-visual-skill-pack.md)，同名目录或断链保留并报冲突 |
| `copy-editing`、`baoyu-cover-image`、`baoyu-article-illustrator`、`baoyu-infographic`、`baoyu-xhs-images` | MIT | 编辑参考、封面、插图、信息图、套图 | A 类自动安装，实际生图须有可用通道，见[分册 30](30-content-visual-skill-pack.md)。上传后按[分册 31](31-draft-prefill-and-verify.md)刷新验真 |
| `yt-dlp`（可选 CLI） | **Unlicense** | 提取 B站/YouTube 等千站视频字幕、纯音频与元数据 | 需 Python 3.11+；`uv tool install yt-dlp`（或 `brew`/`winget`）；优先 `--skip-download --write-auto-subs` 抽字幕，大视频禁塞热层知识库 |
| `restic`（可选 CLI） | **BSD-2-Clause** | 加密增量冷备份、快照保留与恢复演练 | 非自动安装；三端包管理器装；口令必须走系统密钥库，禁止写进脚本 |
| skill-orchestrator | MIT | 随底座受管登记，按需读取 | 不预装、不建链，分别核程序和外部依赖 |
| kelip-edit | 第三方 MIT | 口播计划 | 上游锁表自动安装（锁定提交 5e45fbb0，归档摘要已核） |
| watch | 第三方 MIT | 视频抽帧、字幕与转写 | 上游锁表自动安装（claude-video v0.3.2，白名单仅放行 scripts/gemini.py 与 scripts/whisper.py） |
| yt-dlp-watch | 自研 MIT | yt-dlp 字幕/音频/元数据联动 | 随包，离线校验摘要后安装与建链 |
| `hyperframes` | **Apache-2.0** | 用 HTML/CSS/JS 确定性逐帧渲染视频 | 需独立无头渲染器与 FFmpeg，禁止回退桌面浏览器；**须保留 LICENSE / NOTICE** |
| `obsidian-clipper`（浏览器扩展） | **MIT** | 网页正文剪藏进知识库 | **不打包**，只给应用商店链接与离线包 sha256 校验；装前核对哈希 |

> **免费硬边界**：学员版只收「免费可用 + MIT / Apache-2.0 / BSD / ISC / Unlicense / CC0」。凡需付费购买或订阅的（付费同步 `ob`、付费 CLI、付费 API 类工具）**一律不进学员清单**，只留本机自用。
> **可选增值（不捆绑）**：XPAN MCP 由本项目作者自研并运营，属可选增值服务，不装也可用全部免费功能 → 见 `references/04g-xpan-mcp-setup.md`。

## 五、🔴 不打包清单（只给链接或引导自行安装）
以下技能/工具**不随学员包分发**，只给来源与用法引导，各自遵守原协议。判断依据：许可禁止再分发、需密钥、依赖未开源的私有工具、或属专业级不面向零基础学员。

| 名称 | 许可 / 性质 | 不打包原因 |
|---|---|---|
| `dbskill`（锁表重点列 18 项 / 上游 40 套，含总控） | 自定义条款（保留所有权利） | 明确禁止再分发、打包进合集/课程、收费提供与发布修改版 |
| `ego-browser` | 第三方产品 ego-lite | 无 LICENSE 声明，只给官网 https://lite.ego.app/ 引导 |
| `remotion` | 非标准开源 | 商用规模超限需购买授权，禁止随意再分发 |
| `earshot` / `sound-effects` / `engineering-discipline` | 无 LICENSE 声明 | 不随包、不锁表、未明示授权视为保留权利，仅可自行了解；其中 `earshot` 为可选外部工具，未装时分册 27 走 `ffmpeg ebur128` + 本人耳机听审兜底，绝不阻塞交付 |
| `sfxmint` | 第三方**免费 CC0 音效素材库**（https://sfxmint.com，非音乐生成、不做人声） | 按描述检索音效并返回可热链的 MP3/WAV；无密钥每日 20 查 5 下，注册后 100 查 20 下；走 API 不适合打包，需时自行接入 |
| `session-resource-governor` | 作者自研（改编自智码） | 面向多会话并发构建治理，学员单项目场景用不到 |

> **不打包 ≠ 不推荐：这些可选 Skill 需经你明确授权并安装后，才能体验完整功能（与作者本机一致）；不装不影响底座搭建与日常使用。**
>
> 学员包里只放「链接 + 说明」，绝不夹带这些项目的任何文件；其中 `dbskill` 可在用户阅读许可并明确同意后，由主 Bot 运行 `node <技能目录>/scripts/install-skills.mjs --install-restricted <名或来源> --user-authorized` 直接从官方上游装到用户本机（`--all`/`--only` 仍拒绝；付费排除与无公开上游项仅给官方指引）。来源与主用 Bot 见 `references/16-skill-attachment-matrix.md`。

## 六、国内网络兜底
| 场景 | 做法 |
|---|---|
| npm 慢/超时 | `npm config set registry https://registry.npmmirror.com`，安装时再加 `--registry=` |
| GitHub 拉不动 | 用镜像加速下载压缩包，**但 sha256 必须与锁表一致**（镜像只加速传输，不改变内容） |
| 浏览器扩展商店打不开 | 用官方 Releases 离线包 + 「加载解压缩的扩展」；**核对发布方公布的 sha256** |
| 离线包分发 | 发布方提供压缩包 + 公布哈希；学员本地算 `shasum -a 256` 或 `certutil -hashfile <文件> SHA256` 核对 |

> 离线包只允许放**有明确商用许可**的内容（MIT / Apache-2.0 等）。禁止把 `RESTRICTED-NO-BUNDLE` 的东西塞进离线包。

### 全本地 Agent / CLI 统一发现

**统一投放位置只有一个**：`~/.agents/skills/<name>/`（Windows：`%USERPROFILE%\.agents\skills\<name>\`）。其余的都是**指向它的软链**，绝不复制多份，避免版本漂移。

| 本机 CLI | 期望技能目录 | 做法 |
|---|---|---|
| `claude` | `~/.claude/skills/` | 软链到 `~/.agents/skills/<name>` |
| `codex` | `~/.codex/skills/` | 同上 |
| 平台本体 | `~/.dsh/skills/` | 同上 |
| `opencode` | `~/.opencode/skills/` | 同上 |
| 其他（按需） | 各自 `skills/` 目录 | 先确认目录存在再建链 |

- **自动检测**：装完扫上述目录，存在才建链，不凭空创建目录。
- **Windows 无开发者模式**：降级为目录联接 `mklink /J`，失败时先核对目录权限，自研包不要另建副本。
- **macOS / Linux**：仅在目标不存在时补链，已有目录或失效链接由本人核对，禁止覆盖。
- **原生 API 模型 Bot** 走平台共享能力挂载（设置 → 连接 / 技能），装一次全体可用，不用逐 CLI 建链。

### 长 `.md` 入口防截断自动优化

本地 CLI 读入口文件时有**上下文截断**风险：文件太长时，后半段直接被截掉，AI 会「没看到」后面的规则。

- **触发阈值**：扫到 `CLAUDE.md`、`AGENTS.md`、`GEMINI.md`、`MEMORY.md` 或项目总览，**超过 12,000 字符或 400 行**即告警（两者取先到者）。
- **处理动作**：提醒用户「入口太长会被 CLI 截断」，并**用 `better-notes` 拆**：入口只留 `00. 顶层：索引与导航`（目录+一句话+双链），细节按 `01-` / `02-` 分册，尾部留一句「细节见分册」。
- **不要自动改**：只提醒 + 给方案；用户点头后再拆，拆前备份到 `95_Deprecated/` 或 `.bak`。

## 七、插件（与技能分开看）
- 插件装的是**能力**（模型接入、工具、连接器），技能装的是**做事方法**；插件同样遵守「官方通道优先」：优先用产品内的插件管理界面，其次官方命令行；**不从网盘、群文件、陌生链接装插件**。装前先看它要什么权限（读文件 / 跑命令 / 联网），要全盘读写又说不清用途的不装。

## 八、本步验收清单
- [ ] 每个已装技能都能在 `SKILL.lock` 找到条目（commit + sha256），隔离区扫描跑过并留日志
- [ ] 课程包只有「链接 + 说明」，`RESTRICTED-NO-BUNDLE` 条目一个文件都没被复制
- [ ] 国内镜像只用于传输，哈希仍以锁表为准
- [ ] 仅对已选择且获准的客户端核对软链/联接（记 `linkMode`）；长入口文件已提醒并给拆分方案


defuddle / knap / finesse-brief / finesse-ui / director-cut-studio — 来源已锁，空机待装。以下仅 reverse-engineer-anything 不可用，禁止安装或挂载。

- watch — 上游锁表自动安装（MIT，v0.3.2 提交 03ceb42f）；已审白名单仅放行 scripts/gemini.py 与 scripts/whisper.py
- yt-dlp-watch — 随包自研（MIT），离线校验摘要后复制并建链；visual-inspiration — 随包自研（MIT，11 件），原地核验不覆盖个人同名目录（见分册 43）
- kelip-edit — 上游锁表自动安装（MIT，提交 5e45fbb0，归档摘要已核）
- reverse-engineer-anything — 不可用，禁止安装或挂载。无再分发许可

watch 上游 bradautomates/claude-video 的 skills/watch，0.3.2，Bradley Bonanno 版权所有。外部工具与模型许可另核。
