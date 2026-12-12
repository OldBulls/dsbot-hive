# 05 · 技能与插件清单（锁链 + 许可边界）

## 一、铁律：锁表之外，一律不装

任何第三方技能/插件，必须先在 `SKILL.lock` 里登记并锁定**精确 commit**，才允许安装。

- 只认 `pinnedCommitSha`，**禁止**跟 `main` / `latest` / 分支名。
- 安装前校验 `tarballSha256`，不一致立即中止。
- **锁表外的一律不装**，包括「看起来很有用的」。要装就先进锁表、过审查。
- 每季度人工复审一次，升级锁表须重新实查 SHA 并更新审计日期。

## 二、隔离区静态扫描（辅助减速带，不是安全主闸）

🔴 **先把定位说清（红队修正）**：静态扫描只是**辅助减速带**，它靠关键词匹配，绕过方式很多（字符串拼接、混淆、编码、延迟执行），**绝不能当作安全保证**。

**真正的安全主闸是这两条，缺一不可：**

1. **`SKILL.lock` 人工审计锁表**：精确 `commit SHA` + `tarball sha256` 双向锁定，SHA 由 `git ls-remote` 实查、许可由人工实读 LICENSE 确认。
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

安装（先过隔离区扫描）：
```bash
git clone --depth 1 https://github.com/obsidianmd/obsidian-skills /tmp/obs-verify
# 核对 /tmp/obs-verify 的 commit 与 SKILL.lock 一致后，复制 plugins/obsidian/skills/* 到 ~/.agents/skills/
```

### 2. better-notes（MIT，项目文档治理，零运行时）

上游：`YTruman/better-notes`（MIT，锁 commit 见 `SKILL.lock`），纯 Markdown 规范，**不需要 Node、不需要任何依赖**。

- **用途**：给项目建目录、给文档编号与起名、判断哪篇该当总览哪篇当细节；**长文档拆分防截断**；让 AI 按需只读一节而不是整篇灌进上下文。
- **什么时候用**：开新项目、整理旧项目、把长文或对话拆成项目文档、接手别人留下的项目。
- **安装**：解包后整目录复制到 `~/.agents/skills/better-notes/`（含 `REFERENCE.md` 命名词表）。

### 3. 产品内置技能（随宿主发布，无需锁表）

文档查询、插件开发、维护诊断、问题上报等随安装包发布，版本跟宿主走。

## 四、选装（optional · 许可清晰 · 可自动安装）

| 技能 | 许可 | 用途 | 备注 |
|---|---|---|---|
| `video-shotcraft` | Apache-2.0 | 用真实页面与镜头卡做产品宣传片、音效对齐 | 商用可打包，**须保留 LICENSE / NOTICE 与版权声明** |
| `finesse-brief` | **MIT** | 把一句话需求变成可施工的工作台规格 | `optional-dev`，做网页/后台前用 |
| `finesse-ui` | **MIT** | 高完成度 Web / 移动端 / 后台界面 | `optional-dev`，复制时保留 LICENSE |
| `marketing-copy-psychology` | **MIT**（改编自上游） | 软文转化与营销心理学结构 | `optional-growth`，**须保留上游 MIT 声明与改编说明** |
| `yt-dlp`（可选 CLI） | **Unlicense** | 提取 B站/YouTube 等千站视频字幕、纯音频与元数据 | 需 Python 3.11+；`uv tool install yt-dlp`（或 `brew`/`winget`）；优先 `--skip-download --write-auto-subs` 抽字幕，大视频禁塞热层知识库 |
| `restic`（可选 CLI） | **BSD-2-Clause** | 加密增量冷备份、快照保留与恢复演练 | 非自动安装；三端包管理器装；口令必须走系统密钥库，禁止写进脚本 |
| `watch` / `yt-dlp-watch` | **MIT** | 视频抽帧、字幕/音频/元数据提取，配合拉片 | 需 `ffmpeg` + `yt-dlp`；大视频禁塞知识库热层 |
| `skill-orchestrator` / `kelip-edit` | **MIT** | 任务意图路由编排（本项目自研）/ 口播剪辑决策（**第三方开源库，非本项目原创**） | 前者装完先跑 `skill-audit.mjs`；后者产出 `plan.json` |
| `hyperframes` | **Apache-2.0** | 用 HTML/CSS/JS 确定性逐帧渲染视频 | 需 headless Chrome + FFmpeg；**须保留 LICENSE / NOTICE** |
| `obsidian-clipper`（浏览器扩展） | **MIT** | 网页正文剪藏进知识库 | **不打包**，只给应用商店链接与离线包 sha256 校验；装前核对哈希 |

> **不在产线链路上（不必装）**：作者另有独立工具 `koubo-lab`（口播工坊，**MIT**，https://github.com/OldBulls/koubo-lab）——「不用视频模型也能出片」的备选，**不是默认出片链路**（日常走 `kelip-edit` 出计划 + `hyperframes`/`remotion` 渲染），不装不影响任何功能。
> **免费硬边界**：学员版只收「免费可用 + MIT / Apache-2.0 / BSD / ISC / Unlicense / CC0」。凡需付费购买或订阅的（付费同步 `ob`、付费 CLI、付费 API 类工具）**一律不进学员清单**，只留本机自用。
> **可选增值（不捆绑）**：XPAN MCP 由本项目作者自研并运营，属可选增值服务，不装也可用全部免费功能 → 见 `references/04g-xpan-mcp-setup.md`。

## 五、🔴 不打包清单（只给链接或引导自行安装）

以下技能/工具**不随学员包分发**，只给来源与用法引导，各自遵守原协议。判断依据：许可禁止再分发、需密钥、依赖未开源的私有工具、或属专业级不面向零基础学员。

| 名称 | 许可 / 性质 | 不打包原因 |
|---|---|---|
| `dbskill` | 自定义条款（保留所有权利） | 明确禁止再分发、打包进合集/课程、收费提供与发布修改版 |
| `lieflat-less-ai-tone` | CC BY-NC 4.0 | 禁止商用分发，付费社群属商业用途；只能引导自行安装并署名 |
| `ego-browser` | 第三方产品 ego-lite | 无 LICENSE 声明，只给官网 https://lite.ego.app/ 引导 |
| `remotion` | 非标准开源 | 商用规模超限需购买授权，禁止随意再分发 |
| `earshot` / `sound-effects` / `engineering-discipline` / `reverse-engineer-anything` | 无 LICENSE 声明 | 未明示授权视为保留权利；只在文档提一句可自行了解 |
| `sfxmint` | 第三方**免费 CC0 音效素材库**（https://sfxmint.com，非音乐生成、不做人声） | 按描述检索音效并返回可热链的 MP3/WAV；无密钥每日 20 查 5 下，注册后 100 查 20 下；走 API 不适合打包，需时自行接入 |
| `session-resource-governor` | 作者自研（改编自智码） | 面向多会话并发构建治理，学员单项目场景用不到 |

> 学员包里只放「链接 + 说明」，不放这些项目的任何文件。**和你本地环境的差异**：上表这些是作者本机装了但**不能随包分发**的（许可或私有依赖所致），多为特定场景增强，**不影响底座搭建与日常使用**；本 Skill 功能对所有人一致、不存在付费解锁。真正影响成片的只有 `ffmpeg`、`yt-dlp`，以及你选的渲染器（`hyperframes` / `remotion`），缺什么按官方渠道自行装即可。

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

- **自动检测**：装完扫描上述目录是否存在，存在才建链，不凭空创建目录。
- **Windows 无「开发者模式」**（软链需管理员权限）：降级为**目录联接** `cmd /c mklink /J "<目标>" "<源>"`；再不行就用**副本同步**，并在 `state.json` 记录 `linkMode: junction|copy`，下次升级按同一模式覆盖。
- **macOS / Linux**：`ln -s`；`ln -sfn` 覆盖旧链，不要 `rm -rf` 目标目录。
- **与平台原生模型 Bot 的关系**：原生 API 模型 Bot 走平台的**共享能力挂载**（设置 → 连接 / 技能），装一次全体可用，不需要逐个 CLI 建链；本地 CLI 才需要软链。

### 长 `.md` 入口防截断自动优化

本地 CLI 读入口文件时有**上下文截断**风险：文件太长时，后半段直接被截掉，AI 会「没看到」后面的规则。

- **触发阈值**：扫到 `CLAUDE.md`、`AGENTS.md`、`GEMINI.md`、`MEMORY.md` 或项目总览，**超过 12,000 字符或 400 行**即告警（两者取先到者）。
- **处理动作**：主动提醒用户「这个入口文件太长，容易被本地 CLI 截断」，并**用 `better-notes` 拆**：
  - 入口文件只留 `00. 顶层：索引与导航`（目录 + 一句话说明 + 双链）
  - 细节按编号拆成 `01-` / `02-` … 分册，AI 按需单篇读取
  - 入口文件尾部保留「本文件是索引，细节见分册」提示
- **不要自动改**：只提醒 + 给方案；用户点头后再拆，拆前先备份原文件到 `95_Deprecated/` 或同目录 `.bak`。

## 七、插件（与技能分开看）

- 插件装的是**能力**（模型接入、工具、连接器），技能装的是**做事方法**；插件同样遵守「官方通道优先」：优先用产品内的插件管理界面，其次官方命令行；**不从网盘、群文件、陌生链接装插件**。装前先看它要什么权限（读文件 / 跑命令 / 联网），要全盘读写又说不清用途的不装。

## 八、本步验收清单

- [ ] 每个已装技能都能在 `SKILL.lock` 找到对应条目（commit + sha256），且隔离区扫描跑过、日志留存
- [ ] 课程包里只有「链接 + 说明」，没有任何 `RESTRICTED-NO-BUNDLE` 条目的文件被复制进技能目录或离线包
- [ ] 国内镜像只用于传输，校验哈希仍以锁表为准
- [ ] 各本地 CLI 技能目录已建软链/联接（记录 `linkMode`）、未出现多份副本；长入口文件（>12,000 字符或 >400 行）已提醒并给出 `better-notes` 拆分方案
