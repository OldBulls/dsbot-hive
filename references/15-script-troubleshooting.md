# 15 · 脚本报错排错协议（给学员与 Agent 的话术和流程）

> 适用：本 Skill 里所有 `.sh` / `.ps1` / `.mjs` 脚本，以及文档里让你敲的命令。
> 目标不是“解释报错”，而是**修到能跑通**。

## 一、学员报错时，先做这一件事

**把完整报错复制出来**（或整屏截图），不要只说「报错了」「跑不了」。

让学员贴这三样，缺一不可：

1. 敲的**完整命令**（含参数，秘密值用 `***` 代替）；
2. **第一行到最后一行**报错原文（不要只截最后一句，前几行往往才是原因）；
3. 系统：`macOS / Windows / Linux`。

> 禁止让学员自己猜原因、自己改脚本、自己删文件来「试试看」。

## 二、Agent 拿到报错后的分流

按下表判断属于哪一类，然后走第三节对应的三段式。**一次只处理一类**，不要混着改。

| 报错里常见字样 | 所属类型 | 一句话判断 |
|---|---|---|
| `command not found`、`不是内部或外部命令`、`无法将...识别为` | 缺依赖 | 工具没装或没进 PATH |
| `Unknown command`、`launchctl`/`systemctl` 互不认识、`不支持此系统` | 平台不支持 | 这条命令是别的系统的 |
| `Permission denied`、`EACCES`、`需要管理员`、`拒绝访问` | 权限不足 | 权限位 / 提权 / 文件被占用 |
| 路径超长、乱码、`No such file` 但文件明明在 | 路径含中文或空格 | 引号或路径本身有问题 |
| `Unsupported engine`、`requires Node`、`>= 22` | 版本过低 | 运行时版本不够 |
| `ETIMEDOUT`、`ENOTFOUND`、`getaddrinfo`、`Could not resolve`、代理/证书 | 网络 | 连不上或解析失败 |

## 三、六类错误的三段式处理

### 1) 缺依赖

- **先自检**：`node -v`、`git --version`（Windows 必须实测输出版本号，拦截注册表残留僵尸项）、`restic version`（Windows 用 `pwsh -Command "node -v"`）
- **修复**：
  - Node（需 ≥ 22.19）：macOS `brew install node@22`；Windows `winget install OpenJS.NodeJS.LTS`；Linux `nvm install 22`
  - git：macOS `xcode-select --install`；Windows `winget install Git.Git`；Linux `sudo apt install git`
  - restic（可选，只影响加密备份）：macOS `brew install restic`；Windows `winget install restic.restic`；Linux `sudo apt install restic`
- **重新执行**：装完**重开终端**再跑原命令（PATH 要重新加载）

### 2) 平台不支持

- **先自检**：确认系统；`uname -s`（macOS/Linux）或 `$PSVersionTable.OS`（Windows）
- **修复**：换等价脚本，不要硬跑：
  - 环境探测：macOS/Linux `bash scripts/probe.sh`；Windows `pwsh -File scripts/probe.ps1`；三端通用 `node scripts/probe.mjs`
  - 状态管理：macOS/Linux `bash scripts/state-ctl.sh`；Windows `pwsh -File scripts/state-ctl.ps1`
  - 健康巡检 / 状态备份 / 开机自启：`dsh-health-check.sh`、`dsh-state-backup.sh` 适用于 macOS / Linux POSIX 环境；工作台自启请直接用 `install-workbench.mjs --enable-autostart / --disable-autostart`（macOS `launchd`、Linux `systemd --user` `templates/autostart/linux-systemd-user.service.tmpl`、Windows `wscript.exe` 无黑框 `windows-start-workbench.vbs.tmpl` + `windows-scheduled-task.xml.tmpl`）
- **重新执行**：用对应系统的命令重跑；文档里的 `./xxx.sh` 一律改成 `bash scripts/xxx.sh`

### 3) 权限不足

- **先自检**：`ls -l <文件>` 看是否有 `x`；Windows 看是否被占用/需要管理员
- **修复**：
  - 脚本**不要靠可执行位**：一律 `bash scripts/xxx.sh` / `node scripts/xxx.mjs` 调用
  - 数据目录权限：`chmod 700 ~/.dsh`（macOS/Linux）
  - 需要管理员时**由学员自己**在系统弹窗确认，Agent 不代替提权
- **重新执行**：仍失败就贴完整报错，进入第 4 步

### 4) 路径含中文或空格

- **先自检**：`pwd`；路径里是否有中文、空格、`（）`
- **修复**：
  - 命令里给路径**加引号**：`--dir "D:\我的 资料\skills"`、`cd "$HOME/我的 资料"`
  - 仍然失败就换纯英文短路径（例 `D:\dev\skills`），再改回配置
- **重新执行**：确认新路径下能 `ls` / `dir` 看到文件再跑

### 5) 版本过低

- **先自检**：`node -v`（必须 ≥ 22.19）、`dsh --version`
- **修复**：升级 Node 后重开终端；`dsh` 用官方方式升级，不要手工替换文件
- **重新执行**：先跑 `node scripts/probe.mjs` 确认版本门禁通过

### 6) 网络

- **先自检**：`curl -I https://github.com`（Windows：`Invoke-WebRequest -Method Head https://github.com`）
- **修复**：换网络 / 关掉代理再试 / 稍后重试；公司网需走代理时，让学员自己配好 `HTTPS_PROXY`
- **重新执行**：仍失败就把报错原文贴回，不要重复试超过 3 次

## 四、修不好时的最后一步：环境快照

让学员执行（三端通用）：

```bash
node scripts/collect-env.mjs
# 或写到文件再发
node scripts/collect-env.mjs --out env.txt
```

把**整段输出**粘回来。它包含系统版本、Node/npm/pnpm/dsh/git/restic 是否可用、关键目录是否存在、运维日志里的最近报错；**不含任何密钥值**（密钥类变量只显示「已设置/未设置」）。

拿到快照后，Agent 直接定位到缺失项，跳过无意义的来回询问。

## 五、Agent 的行为准则（必须遵守）

1. **循环到成功为止**：每轮只改一处，改完让学员重跑，再判断。
2. **每轮只说一句**：「现在卡在 X，下一步做 Y」，不要长篇解释、不要重复上一轮的话。
3. **不要求学员反复贴同一段报错**：同一段报错贴过一次就记住，后续只问「这次结果是什么」。
4. **不猜**：报错没看懂就让学员跑自检命令或环境快照，不要凭感觉改脚本。
5. **改完要验**：让学员跑 `node scripts/probe.mjs` 或对应脚本的 `--dry-run` 确认真的好了。

## 六、明确禁止

- 不要为了绕过报错去**改系统设置**（关 SIP、改安全策略、改注册表策略）。
- 不要建议**关闭杀毒软件 / 防火墙**。
- 不要**在聊天里索要密钥、令牌、密码**；需要用户录入新密钥时走安全卡片（`request_secret`）由学员自己填，多 Bot / 本地 CLI 共用时统一落到本机 `0600` 通用密钥文件 `~/.dsbot-hive/secrets/<NAME>` 并通过 `scripts/secret.mjs` 读取（见 `references/17-playbook/dsbot/env-and-secrets.md`）。
- 不要让学员执行来源不明的 `curl | bash`。
- 不要在未确认的情况下删除数据目录或 `~/.dsh`。
