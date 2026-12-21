# 01 · 环境探测与模型分级

安装本地助手后可选运行 `node scripts/local-cli-sandbox.mjs --probe`。先展示目录和权限，问一次是否同意，仅明确同意才写入，拒绝就跳过。见[分册 36](36-local-cli-sandbox-readonly.md)。

## 一、先跑探测，别先装东西

三形态脚本，**按本机有什么用什么**（都零依赖，不需要预先装任何东西）：

| 形态 | 用在 | 怎么跑 |
|---|---|---|
| `probe.sh` | macOS / Linux | `bash scripts/probe.sh` |
| `collect-env.mjs` | macOS / Linux / Windows | `node scripts/collect-env.mjs`（报错时整段粘给 Agent，不含密钥） |
| `probe.ps1` | Windows | `powershell -ExecutionPolicy Bypass -File .\scripts\probe.ps1`（**单次 Bypass，绝不改系统全局执行策略**） |
| `probe.mjs` | 有 Node 的机器兜底 | `node scripts/probe.mjs` |

**probe 未全绿，不许进入下一步。** 报告要脱敏：不含用户名、不写完整家目录、不外发。

## 二、Windows 先看分区：全程避开系统盘

1. `probe.ps1` 会列出所有本地分区与剩余空间（`C:` / `D:` / `E:` …）。
2. 只要存在空间充足的非系统盘 → 知识库、Python 虚拟环境、npm/uv 缓存、模型缓存**全部装到非系统盘**（例：`D:\MyAIKB`）。
3. 只有单分区机器才落 C 盘，并提示控制体积。

> 一句话给学员：**安装时把默认的 `C:\...` 改成 `D:\...`，别全塞系统盘，否则日后 C 盘爆红卡顿。**

## 三、地毯式扫描（绝不只查默认 PATH）

很多工具装在非默认目录、只是没进 PATH，盲目重装会造成冲突。扫描范围：

- **macOS**：`/opt/homebrew/bin`、`/usr/local/bin`、`~/.nvm`、`~/.fnm`、`~/.volta/bin`、`~/.pyenv`、`~/.local/bin`、`~/.cargo/bin`、`~/miniconda3`、`~/anaconda3`、`/Applications/*.app/Contents/MacOS/`
- **Windows**：当前 PATH + 注册表已安装程序项 + 各分区常见目录 + `%LOCALAPPDATA%\Programs\`、`%APPDATA%\npm\`、`%USERPROFILE%\.nvm\`、`%USERPROFILE%\scoop\shims\`、`%USERPROFILE%\.local\bin\`、`%USERPROFILE%\.cargo\bin`、`miniconda3 / anaconda3`
- **Linux**：`/usr/local/bin`、`~/.nvm`、`~/.fnm`、`~/.local/bin`、`~/.cargo/bin`、`/snap/bin`、Flatpak / AppImage 常见目录

**先复用再安装**：扫到「已装但没进 PATH」→ 加 PATH 或直接绑定真实路径；确认没装或版本过低，才装（macOS 走 Homebrew / uv / `~/.local`；Windows 优先 `winget` 静默装到非系统盘）。

## 四、必查清单

| 项 | 检查命令 | 要求 |
|---|---|---|
| Node.js | `node -v` | **22.19+ LTS 或 24 LTS 优先** |
| npm / pnpm | `npm -v` / `pnpm -v` | 有输出；路线 B 必须 pnpm |
| Git | `git --version` | 有输出（macOS 须确认 Xcode CLT 真装了，防空壳弹窗） |
| Python | `python3 --version` | **3.11 / 3.12 优先**，完整验收必核，缺证时 `runtime/python` 待核 |
| uv | `uv --version` | 有则用，无则按需装 |
| SQLite | `sqlite3 --version` | 实测 FTS5 可用（见下） |
| Obsidian / CLI | `obsidian version` | 见 `04a` |
| restic | `restic version` | 仅 Tier 3 需要 |
| VC++ 运行库 | Windows 必需 | 缺则触发安装 |

### probe 输出字段契约（按真实脚本输出，禁止臆造键名）

> 取值来源：实跑 `bash scripts/probe.sh` 与 `node scripts/probe.mjs --probe` 核对。**弱模型照本表取值，表外键名一律视为不存在，不要凭空臆造**。

**三端通用（`probe.sh` / `probe.ps1` 结构一致）**

| 字段 | 类型 | 含义 |
|---|---|---|
| `mode` | string | 固定 `"probe"` |
| `timestampUtc` | string | ISO 时间戳 |
| `system.os` | string | `darwin` / `win32` / `linux`（**`probe.ps1` 固定输出 `windows`**） |
| `system.arch` | string | `arm64` / `x64` |
| `system.memoryGb` | number | 物理内存总量（GB） |
| `system.homeHash` | string | 家目录 12 位哈希（脱敏，不含真实路径） |
| `osCompatibility.status` | string | `supported` / `supported-with-advisory` / `blocked`，配合 `00` 的兼容矩阵 |
| `osCompatibility.recommendedRoute` | string | `desktop`（路线 A）/ `plugin`（路线 B） |
| `osCompatibility.skipMlx` | boolean | `true` = Intel Mac，跳过 MLX 本地模型 |
| `osCompatibility.egoLiteSupported` | boolean | `ego-lite` 是否可用（Linux 为 `false`） |
| `osCompatibility.advisories` | string[] | 提示条目（如 Win10 22H2 的温和提醒） |
| `osCompatibility.osVersion` / `osBuild` / `kernelVersion` / `glibcVersion` | string | 版本判定用（Linux 看 `glibcVersion`） |
| `longDocsWarnings` | array | `[{path, lines, chars, suggestion}]`，入口文件过长告警 |
| `runtimes.node` | array | `[{path, version, isDefault, meetsPluginMin, isLtsRecommended}]`，**全部版本**，不是单值 |
| `runtimes.python` | array | `[{path, version, isDefault, isRecommended, isAvoid}]` |
| `runtimes.git` | object | `{installed, version}`（macOS 另有 `xcodeClt`） |
| `runtimes.pnpm` / `uv` | object | `{installed, version}` |
| `runtimes.sqlite3` | object | `{version, fts5Trigram}`，`fts5Trigram` 是**实测布尔值** |
| `tools.obsidianCli` | object | `{installed, version}`（Windows 另有 `binary`） |
| `tools.restic` / `defuddle` / `knap` | object | `{installed, version}` |
| `tools.gh` | object | `{installed, version, authenticated}`（登录态字段名是 `authenticated`） |
| `host.dsh` | object | `{installed, version}` |
| `host.routeADataDir` / `routeBDataDir` | boolean | 数据根是否存在（判两条路线用） |
| `host.enginesJsDetected` | boolean | 是否找到内置引擎表（动态扫 CLI 用） |
| `agentClis` | array | `[{name, path}]`，已装本地 CLI |
| `syncDangerZones` | array | `[{name, path}]`，命中同步盘即告警 |

**Windows 专属（仅 `probe.ps1`）**

| 字段 | 类型 | 含义 |
|---|---|---|
| `system.hasNonAsciiUsername` | boolean | 中文用户名（触发避坑引导） |
| `system.drives` | array | 各分区容量，用于避 C 盘决策 |
| `system.recommendedNonCDrive` | string \| null | 推荐落盘的分区（如 `D:`） |
| `runtimes.pwsh` | object | `{installed}`，`-File` 单次执行判断 |
| `tools.obsidianCli.binary` | string | `Obsidian.com` 实际路径 |

**`probe.mjs` 差异（兜底形态，键名不同，别混用）**

- 组件信息在 `components.*`（`node` / `python` / `dsh` / `dsBot` / `obsidianCli` / `defuddle` / `knap` / `restic` / `gh`），每项是**扁平对象**（`{installed, version}`，`gh` 另有 `authenticated`）。
- **没有** `runtimes` / `tools` / `agentClis` / `syncDangerZones` / `host.enginesJsDetected` / `system.homeDiskFreeGb`。
- **多一个** `installedSkills`：`string[]`，`~/.agents/skills/` 下的技能名列表。


SQLite 能力实测（别盲猜默认可用）：
```bash
sqlite3 :memory: "create virtual table t using fts5(x); insert into t values('中文测试'); select count(*) from t;"
```
能返回 `1` 才算 FTS5 可用；`trigram` 分词需 `tokenize='trigram'` 再测一次。

## 五、多版本运行时铁律（专治玄学 Bug）

1. **全量枚举**：同时列出本机所有版本与真实路径（如 Node 22 / 24 / 26 并存、Python 3.9 / 3.11 / 3.15 并存），并标明 **PATH 默认命中的是哪一个**。
2. **稳态基线**：
   - Node：**22.19+ 或 24 LTS**。检测到 25/26 等尝鲜版或 ≤20 → 主动提醒兼容风险并引导切换。
   - Python：**3.11 / 3.12**。明确警示别用系统 3.14/3.15 跑 AI 工具链。
3. **项目级隔离，不改全局**：
   - Python：`uv venv --python 3.12` + `uv.lock`，一个项目一个环境。
   - Node：装前先读目标 `package.json` 的 `engines.node`（或 `.nvmrc` / `.node-version`），用 `nvm` / `fnm` / `volta` 或显式路径绑版本。
4. **写进排障手册**：任何安装/编译/报错，**第一步先核实际执行的二进制路径与版本号**（`which -a node`、`where node`）。

## 六、要扫的本地 Agent CLI（24 款 + 生态）

**动态优先**：本机已装本产品时，读它内置的 `local-agents/engines.js`（或调用模型列表接口）同步官方新增引擎，别写死清单。

- **国内直连**：`codebuddy` / `codebuddy-code`、`qodercli` / `qoder`、`qoderclicn` / `qodercn` / `qoder-cn`、`qwen`、`kimi`、`glm-acp-agent`、`mcode`、`iflow`
- **国际/开源直连**：`claude`、`codex`、`agy`、`gemini`、`cursor-agent`、`opencode`、`copilot`、`devin`、`cline`、`kilo` / `kilocode`、`goose`、`grok`、`kiro-cli`、`droid`、`auggie`、`vibe-acp`、`junie`
- **非原生但常见**：Trae、豆包（火山方舟 API）、Comate、扣子、百炼、硅基流动、OpenRouter、New-API 等 OpenAI 兼容网关；本地 **Ollama / LM Studio**
  → 给出对应接入路径（`设置 → 模型 → 提供商` 或自定义本地 CLI 接入），别强行当原生 CLI 用。

## 七、8 GB 内存 5 Bot 精简档

- 5 位核心 Bot 常驻但**不并发跑重活**：同一时刻只让一个 Bot 执行命令。
- 知识库检索默认**纯 FTS5、关掉向量模型**（零 ONNX 常驻）。
- 视频渲染、语音合成等重任务当天单独跑，跑完释放。
- **诚实说明**：8 GB 档的「内存/CPU 占用表」**待 3 人灰度实测后回填**，本版**不做「零卡顿」硬承诺**；上面前三条是经验性约束，不是实测结论。
- 灰度时必须记录：内存峰值、CPU、是否触发交换，写进验收表后再对外承诺性能。

## 八、四槽位模型映射（含单模型降级）

| 槽位 | 职责 | 选型偏好 | 单模型怎么降级 |
|---|---|---|---|
| 主控架构 | 出方案、拆任务、定验收 | 推理最强的一档 | 同一模型 + 强化提示「先出方案再动手」 |
| 主力执行 | 跑命令、写代码改文件 | 额度足、可直连 | 同上，合并为一 |
| 异构红队 | 独立审查挑 P0/P1/P2（三项全零才通过） | **与上面不同厂家** | 同一模型 + 对抗式提示 + 强制原文复述 |
| 高频轻量 | 日常问答、整理、短文案 | 便宜或本地小模型 | 共用执行位，限制单次上下文长度 |

**只有一个模型也能跑通**：降级不是失败，是默认路径之一，但必须在报告里写明「已降级，红队强度降低」。
