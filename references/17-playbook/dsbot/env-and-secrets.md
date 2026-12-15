# 全 CLI 通用密钥文件与 DS Bot 运行时环境差异

> 依据：2026-12-15 实测，同一条密钥在不同 Bot / CLI 宿主下通过 `$DSH_SECRET_*` 环境变量注入表现不一致。**结论：不要依赖宿主自动注入环境变量，统一以本机通用密钥文件为主路径。**
> **下文 `<技能目录>` 定义（二选一）**：① 文件系统方式为 `~/.agents/skills/dsbot-hive`（Windows：`%USERPROFILE%\.agents\skills\dsbot-hive`）；② DSH 插件方式为 `preflight --stage 1 --json` 或交接卡片里的 `skill.dir`（即 `<DSH_HOME>/profiles/<profile>/node_modules/dsbot-hive`）。

---

## 一、为什么不能只靠 `$DSH_SECRET_*`

| Bot / 会话 | 运行宿主 | `$DSH_SECRET_<KEY_NAME>` | 调用工作台接口 |
|---|---|---|---|
| 十一 | 云端 API | ✅ 可用 | 200 |
| 💡增长策划 | 切到本地 CLI / Antigravity 后 | ❌ **未注入** | 401 `Missing Bearer token` |

`list_secrets` 里能看到密钥，**不等于**当前终端或本地 CLI 子进程能拿到 `$DSH_SECRET_*`。切换运行引擎、换本地 CLI（Claude Code / Codex / Gemini CLI / Antigravity / OpenCode）、宿主重启或新开段，都可能导致环境变量丢失。

---

## 二、主路径：全 CLI 通用密钥文件

任何 Agent CLI、脚本与定时任务统一读同一份本机权限文件，不再受宿主注入差异影响：

- **路径约定**：
  - macOS / Linux：`~/.dsbot-hive/secrets/<KEY_NAME>`（目录 `0700`，文件 `0600`）
  - Windows：`%USERPROFILE%\.dsbot-hive\secrets\<KEY_NAME>`（写入时自动调用 `icacls` 禁用继承并仅授予当前用户完全控制权限；若环境受限无法调用 `icacls`，则沿用 `%USERPROFILE%` 默认用户 ACL）
  - 可用环境变量 `DSBOT_HIVE_SECRETS_DIR` 覆盖目录（测试或多隔离环境）
- **命名规则**：`<KEY_NAME>` = 环境变量去掉 `DSH_SECRET_` 前缀（如 `DSH_SECRET_WORKBENCH_BOT_TOKEN` ↔ `WORKBENCH_BOT_TOKEN`），仅允许大写字母、数字与下划线；**一个密钥一个文件，内容即纯 UTF-8 密钥值（无引号）**。
- **多工作台说明**：默认一个密钥文件对应一个工作台（`WORKBENCH_BOT_TOKEN`），重复新装第二个工作台会覆盖同名文件；如确需同机并存多个工作台，请在安装时传 `--bot-token-name WORKBENCH_BOT_TOKEN_<别名>` 指定独立密钥名，或用 `DSBOT_HIVE_SECRETS_DIR` 隔离目录。
- **配套工具**：`scripts/secret.mjs`（Node 22+ 零依赖、跨平台）：
  - **查找优先级**：`DSH_SECRET_<NAME>` 环境变量 → 通用密钥文件；
  - **权限与类型策略（POSIX）**：`set` 自动创建 `0700` 目录与 `0600` 文件；`get` / `run` 使用 `O_NOFOLLOW` 原子打开，遇到符号链接/目录（`E-SECRET-TYPE`）或权限过宽（组或其他用户有任意读写执行位，如 `0644`）**直接拒绝读取并退出非 0**，提示执行 `chmod 600 "<路径>"`。

### 任何 CLI 怎么读写

```bash
# 1. 安全写入（支持 --stdin 管道，或用 --from-env 从 $DSH_SECRET_<NAME> 桥接落盘，绝不进 argv、绝不打印明文）
printf '%s' "$NEW_TOKEN" | node <技能目录>/scripts/secret.mjs set WORKBENCH_BOT_TOKEN --stdin
# 将 DS Bot 安全卡片（request_secret）注入的公众号凭据安全落盘，供独立后台工作台进程读取：
node <技能目录>/scripts/secret.mjs set WECHAT_MP_APPID --from-env
node <技能目录>/scripts/secret.mjs set WECHAT_MP_APPSECRET --from-env

# 2. 查看状态（只列名称和已设/未设状态，绝不打印值）
node <技能目录>/scripts/secret.mjs list

# 3. 推荐：给子进程同时注入 <NAME> 与 DSH_SECRET_<NAME> 后执行（透传退出码，三系统通用）
node <技能目录>/scripts/secret.mjs run -- node -e "fetch('http://127.0.0.1:8788/api/bot/health',{headers:{Authorization:'Bearer '+process.env.WORKBENCH_BOT_TOKEN,'X-Bot-Name':'chief'}}).then(r=>r.text()).then(console.log)"

# 4. bash / zsh 直接读取（不落历史、不打印值）
curl -s -H "Authorization: Bearer $(node <技能目录>/scripts/secret.mjs get WORKBENCH_BOT_TOKEN)" -H "X-Bot-Name: chief" http://127.0.0.1:8788/api/bot/health
```

```powershell
# PowerShell（Windows）读取（将 <技能目录> 替换为本机实际路径）
$token = (node "<技能目录>\scripts\secret.mjs" get WORKBENCH_BOT_TOKEN).Trim()
# 或直接读文件：
$token = (Get-Content -Raw "$env:USERPROFILE\.dsbot-hive\secrets\WORKBENCH_BOT_TOKEN").Trim()
```

### 安全红线（绝不可破）

1. **绝不入仓**：`~/.dsbot-hive/secrets/` 位于项目仓库外，严禁复制进 Git 仓库或知识库目录。
2. **绝不发聊天 / 不进 argv**：不要把密钥明文贴进聊天记录，也不要用 `secret.mjs set NAME <明文>`（命令行参数会进 `ps` 与 shell 历史，脚本会直接拒绝）。
3. **绝不打印明文**：调试时只用 `secret.mjs list` 或 `wc -c` / `${#VAR}` 检查是否非空，严禁 `echo`、写日志或写入笔记。
4. **守住 0700 / 0600**：POSIX 系统下发现权限过宽立刻 `chmod 700 ~/.dsbot-hive/secrets && chmod 600 ~/.dsbot-hive/secrets/*`。

---

## 三、定时任务的正确写法

| 方式 | 依赖 | 推荐 |
|---|---|---|
| `node bin/wb.mjs ...`（本地 CLI） | 仅文件系统与 Node | ✅ 首选 |
| `node scripts/secret.mjs run -- curl ...`（通用密钥文件） | 通用密钥文件 + 服务在跑 | ✅ HTTP 调用首选 |
| 裸依赖 `$DSH_SECRET_*` | 依赖宿主注入（换引擎易断） | ⚠️ 不推荐单独依赖 |

---

## 四、常见报错排查

| 现象 / 错误码 | 原因 | 解法 |
|---|---|---|
| `401 Missing Bearer token` | 环境变量未注入且未走通用密钥文件 | 跑 `node scripts/secret.mjs list` 核对；改用 `secret.mjs run` 或 `secret.mjs get` |
| `拒绝读取权限过宽的密钥文件` | 密钥文件权限不是 `0600` | 按报错提示执行 `chmod 600 "<路径>"` |
| `密钥路径必须是普通文件` / `非法类型` | 目标路径是符号链接或目录 | 删除符号链接/目录后用 `secret.mjs set <NAME>` 重新写入普通 `0600` 文件 |
| `403 Unknown or disallowed X-Bot-Name` | 用了中文 Bot 名 | `X-Bot-Name` 必须传英文（如 `chief`、`growth`、`social_ops`，见 `references/22` 对照表） |
| `400 Idempotency-Key header is required` | Bot 写接口缺幂等键 | 补 `Idempotency-Key` 请求头 |
| `428 PRECONDITION_REQUIRED` | 缺 `If-Match` 版本号 | 先查当前 `version` 再带 `If-Match` |
| `401 Bearer token is not accepted on browser API routes` | 走错路由 | 浏览器路由不认 Bearer，Bot 调用改走 `/api/bot/*` |
