# 25 · 视频导演编排与质量门禁（`director-cut-studio`，可选 A 类）

> **可选声明**：`director-cut-studio`（导演级视频工坊）是 **A 类可选技能**，**不装完全不影响多 Bot 底座、知识库与工作台的日常使用**；当你开始做知识口播或产品宣传视频时启用它，用来统一导演编排与质量把关。
> **来源与许可**：独立公开仓 [OldBulls/director-cut-studio](https://github.com/OldBulls/director-cut-studio)（**MIT**，`Copyright (c) 2026 OldBulls`），纯文本技能加零依赖 Node 脚本，不含第三方代码、媒体、字体或商业渲染器。

## 一、它解决什么问题（五大核心能力）

面向口播与实机宣传片，它不替代底层渲染器，而是充当**导演编排与硬门禁中枢**，覆盖从开题到待审草稿的关键卡点：

1. **只读环境探测**：开工前先摸清 Node、Python、FFmpeg、浏览器与本机已装协作技能，默认走 `$0` 纯本机保底，不静默联网装大包。
2. **诚实项目状态机**：固定推进 `brief → breakdown → plan → keyframes → render → audio_qa → draft_ready`，严格区分「脚本通过（`technical_passed`）」与「人工拍板（`human_approved`）」，止步于 `draft_ready`，**绝不代点公开发布**。
3. **参考片拆解合规校验**：校验参考视频拆解的词级锚点、节奏结构和原创改编方案（`adapt_plan`），避免直接搬运原片素材或复刻受限片段。
4. **组件 Top-3 许可选型门禁**：强制核查口播段落 100% 覆盖，其中 `parametric-code` 段必须按观众可见动作登记至少 3 个候选与具体取舍理由，其余 5 类非参数化真源路由（`real_capture`、`official_evidence`、`sourced_chart`、`real_footage`、`optional_gen_media`）豁免候选数量要求但仍须写清 `visible_action` 并通过关键帧验真；同时拦截无授权纯大字 PPT 退化、校验商用许可白名单（拦 `PolyForm-NC` / `CC-BY-NC` / `GPL` / 未清权项）及整期去重上限。
5. **真实关键帧与接缝验真**：规划段中帧与段间切点抽帧清单，用真实文案与实机素材出帧后校验图片魔数头与 SHA-256 指纹，防止用概念生图或旧图冒充。

---

## 二、五大内置脚本与统一退出码

所有脚本仅依赖 Node.js `>= 22.19` 内置模块（`<dcs>` 为本机已装的 `director-cut-studio` 目录）：

| 脚本 | 核心职责与常用子命令 |
|---|---|
| `scripts/env-probe.mjs` | 只读探测本机运行环境、FFmpeg、Python 语音兼容度与协作技能（`--json`） |
| `scripts/project-ctl.mjs` | 项目初始化（`init`）、显式锁定四层风格（`lock-style`）、按证据推进状态（`advance`）、交付前隐私边界自检（`verify-boundary`） |
| `scripts/ref-breakdown.mjs` | 参考片拆解模板生成（`init`）、原创改编合规校验（`validate`）、导出审阅版 Markdown（`export-md`） |
| `scripts/component-gate.mjs` | 分镜规划（`check --stage plan`）与真实关键帧阶段（`check --stage keyframes`）的选型、去重与许可硬门禁 |
| `scripts/keyframe-manifest.mjs` | 关键帧与接缝抽帧计划（`plan --include-seams`）、魔数头与 SHA-256 校验（`verify`）、可选 FFmpeg 审片网格图（`sheet`） |

**统一退出码**：`0` = 门禁通过；`1` = 门禁拦截（需按返回项整改）；`2` = 参数或 JSON 格式非法；`3` = 缺少可选外部工具（例如未装 `ffmpeg` 时无法生成网格图）。

---

## 三、何时用 Express 档 vs Flagship 档

| 档位 | 适用片型 | 门禁与人工拍板节奏 |
|---|---|---|
| **Express 快产档** | `60–90s` 日更竖屏口播、观点快评、痛点拆解 | 全部底线门禁照常执行；文稿已锁且明确要求「直接出片」时可直达 `draft_ready`，否则在 `keyframes` 集中审图确认 1 次 |
| **Flagship 精品档** | `2–8min` 深度横屏实机演示、产品发布片、待沉淀模板母片 | 强制两道人工拍板：① 文稿与 L1–L4 风格锁确认；② 边听母钟原声切片边审真实关键帧与接缝，高风险镜头先做动态试片 |

> **母钟铁律**：未拿到真实录音/配音与词级时间轴前，最高只做到 `keyframes` 静态审看，严禁按估算语速硬渲整片；支持将高表现定制镜头脱敏参数化后沉淀为本地可复用模板。

---

## 四、与周边视频/音频技能的分工

下列协作技能均为**按需可选**（未装不阻塞 `director-cut-studio` 自身门禁）：

- **`watch` / `yt-dlp-watch`**（配本机 `yt-dlp`）：提取参考片字幕、音频、元数据与观察帧 → 送 `ref-breakdown.mjs` 校验原创改编方案。
- **`kelip-edit`**（A 类 MIT）：负责口播词级挂靠帧、呼吸停顿与画面提前量，产出 `plan.json` / `plan.md`。
- **`video-shotcraft`**（A 类 Apache-2.0）：提供产品宣传片镜头配方卡与真实页面运镜参考。
- **`hyperframes`**（C 类自装，Apache-2.0） / **`remotion`**（B 类自装，商用规模须按原协议购授权）：负责把同一份导演板与风格 Tokens 逐帧渲染成 MP4（轻量 HTML/CSS 优先 `hyperframes`，复杂多轨/3D 选 `remotion`）。
- **`earshot`**（可选听审）：成片输出后做逐句监听、无偏发音复查与响度/混音复核（干净配音或安静录音严禁默认走人声分轨，防止损伤齿音）。

---

## 五、安装方式与角色挂载（对齐 `references/16`）

- **新装（A 类自动安装）**：已登记在 `SKILL.lock`（MIT，锁定 commit 与 `tarballSha256`），随阶段 3 全量命令自动拉取并过隔离区静态扫描，落盘到 `~/.agents/skills/director-cut-studio/`（Windows：`%USERPROFILE%\.agents\skills\director-cut-studio\`）：
  ```bash
  node <技能目录>/scripts/install-skills.mjs --all
  # 或仅单装这一个技能：
  node <技能目录>/scripts/install-skills.mjs --only director-cut-studio
  ```
- **2.0.x 老用户升级**：运行 `node <技能目录>/scripts/update.mjs check --json` 与 `upgrade-audit.mjs` 时会自动检出新增 A 类技能并提示一键补装。
- **角色协同（按 `references/16-skill-attachment-matrix.md`）**：属本机全局发现技能（无需逐 Bot 调 `attach_capability`）。**主用 `🎬视频剪辑`**，按环节协同 **`🎨视觉设计`**（皮肤、版式与产品页面镜头）、**`📝爆款文案`**（锁稿与双轨文本）、**`💡增长策划`**（选题与对标拆解）与 **`📚知识管家`**（参考资料归档）。

---

## 六、明确边界（绝不越界）

1. **最高交付到本地成片与待审草稿（`draft_ready`）**：全程不提供、也不触发任何平台的自动公开发布，最终审片与点击发布一律归你本人。
2. **不内置渲染引擎与第三方素材**：本技能只管导演编排、四层轻量结构/皮肤规格与质量门禁，不打包 FFmpeg / Chrome / Remotion / 付费音效或第三方品牌素材。
3. **付费与安全硬闸**：任何会产生第三方 API 扣费的生成动作，未获你明确预算授权前一律阻断；实机录屏上屏前须通扫凭证、密钥与私有路径并物理裁切或实心遮罩。
