# 19 · 报错自愈精简手册（5 类高频 + E699）

> 配套单文件内核：`scripts/lib/heal.mjs`。只覆盖安装阶段最高频的 5 类故障 + 1 类兜底，杜绝静默改系统全局配置与「只看 exit 0 假成功」。

## 一、四步闭环

1. **执行与强断言**：命令不仅须 `exitCode === 0`，还必须通过 `STEP_VERIFIERS[step]` 实测断言（未注册的 step 直接抛 `UNKNOWN_STEP_VERIFIER`；空 stdout 一律判定失败）。
2. **分类（`classify`）**：按下方 6 行表顺序匹配 stderr/stdout。
3. **修复并重试（`planFixes`）**：显式区分环境动作 `apply()` 与命令改写 `rewrite(initialCmd, attempt)`；除端口递增外每类最多自动重试 2 次。
4. **留痕与升级汇报**：修不好时脱敏写入 `~/.dsbot-hive/state.json` 的 `lastError`（密钥打码、`$HOME` 替换为 `~`），按下方三句话模板交给用户。

## 二、精简分类表

| 序 | 类别 | 错误码 | 匹配特征（不区分大小写） | 自动处理（`apply` / `rewrite`） | 修不好时怎么说 |
|---|---|---|---|---|---|
| 1 | 端口占用 | `E602` | `EADDRINUSE`、`address already in use`、`E-PORT` | `rewrite` 真实改写 `--port` 为 `8789..8799`（最多 11 次，超过 `8799` 即停） | 「8788–8799 端口都被占用了，请关掉占用端口的程序后回我『重试』」 |
| 2 | 权限 / 执行策略 | `E605` | `EACCES`、`EPERM`、`Access is denied`、`permission denied`、`ExecutionPolicy`、`is not digitally signed` | npm 全局 `EACCES` **绝不自动改**（征得同意后按 18 分册 1a 节处理）；`.ps1` 执行策略 `rewrite` 为单次 `pwsh -NoProfile -ExecutionPolicy Bypass -File`；文件权限不合规 `apply` `chmod 600` | 「这一步需要你自己执行下面这条命令」 |
| 3 | Agent 沙箱拦截 | `E606` | `Operation not permitted`（目标在当前工作区外） | **不绕过**：改用宿主工具或发精确单行命令让用户终端执行 | 「我的工作区范围不允许直接操作这个目录，请复制这条命令执行，或在设置里把该目录加进我的工作区」 |
| 4 | 网络抖动 / 源不可达 | `E607` | `ETIMEDOUT`、`ECONNRESET`、`ENOTFOUND`、`EAI_AGAIN`、`socket hang up`、`CERT_`、`self signed`、`Could not resolve host`、`HTTP 403` | `apply` 退避等待（5s → 15s）；`npm` 命令 `rewrite` 单次追加 `--registry=https://registry.npmmirror.com`（不改全局配置）；`git clone` 失败给 ZIP 备选 | 「网络连不上目标源，请检查代理或换网络后回我『重试』」 |
| 5 | 缺命令行依赖 | `E608` | `ENOENT`、`command not found`、`is not recognized as an internal or external command`、`No such file or directory`（缺 `ffmpeg/ffprobe/yt-dlp/git`） | 查内置 `DEPS_INSTALL_MAP`，**经用户同意后**再 `apply` 安装（Windows 装完提示重开终端） | 「缺少 ××，请运行这条命令安装」 |
| 6 | 其余全部（锁冲突/版本/磁盘/未知） | `E699` | 以上均不命中（含 `state.lock`、`ENOSPC`、`EBADENGINE`） | **不自动修复**，直接按三句话模板透传前 5 行脱敏原文 | 给出针对性动作（关掉重复的 DeepSeek Harness 实例、升级 Node、清理磁盘或贴报错截图） |

## 三、9 项阶段强断言表（`STEP_VERIFIERS`）

| `step` 标识 | 强断言条件（`exitCode === 0` 之外） |
|---|---|
| `preflight-stage` | `stdout` 非空、合法 JSON、`ok === true` 且 `blocking.length === 0` |
| `dsh-version` | `stdout` 含语义化版本号 `/\b\d+\.\d+\.\d+/` |
| `skill-clone-or-pull` | 输出非空且 `<技能目录>/SKILL.md` 与 `scripts/preflight.mjs` 存在且字节数 `> 0` |
| `s1-advance` | `stdout` 非空且 `state.json.completedSteps` 含 `"s1-install"` |
| `s2-install-workbench` | `stdout` 非空、`/api/health` 返回 200 且 `.workbench/installed.json` 的 `schema === 2` |
| `s3-refresh-deps` | `stdout` 非空、`user/workbench.json` 含非空 `depsRefreshedAt` 且 `/api/system/capabilities` 为 200 |
| `s4-xpan-verify` | `list_my_authorized_folders` 返回数组，或 `state.json.skippedSteps` 含 `"s4-xpan"` |
| `s5-team-verify` | `list_bots` 返回 11 个 Bot 且 10 个花名册角色全在列 |
| `s6-workbench-tests` | `stdout` 含 `/pass\s+[1-9]\d*/i` 且不含 `/fail\s+[1-9]\d*/i` |

## 四、三句话汇报模板（`formatForUser`）

```text
❌ 第 {阶段号} 阶段「{步骤名}」失败：{一句话人话原因}。
🔧 我已经试过：{修复 1}；{修复 2}，都没成功。
👉 现在需要你：{一个具体动作，最好是单行命令或一次界面点击}。
关键报错（原文前 5 行）：
{stderr 摘要，已脱敏}
```

## 五、单行 CLI 调用与安全红线

```bash
# 仅分类并输出三句话汇报（不改任何文件）
node <技能目录>/scripts/lib/heal.mjs classify --stderr "<报错文本>" --cmd "<失败命令>" --stage 2 --json
# 带强断言与自动重试执行（失败自动脱敏记入 state.json.lastError）
node <技能目录>/scripts/lib/heal.mjs run --step s2-install-workbench --cmd "<命令>" --stage 2 --json
```

- **严禁**：`sudo`、`rm -rf` 用户目录、强杀无关进程、静默修改全局 npm / git / shell rc 配置。
- **分工**：修改 npm 全局前缀或用户 `PATH` 属于**环境初始化**（见 `references/18-install-v2-stages.md` 第 1a 节），不算自愈动作；任何阶段遇到都必须先征求用户同意再执行，并记入 `state.json.envChanges[]`。
